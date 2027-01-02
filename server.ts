import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  AiAccessCheckUnavailableError,
  AiAuthError,
  DailyQuotaTracker,
  createAiAccessChecker,
  createGoogleCertProvider,
  extractBearerToken,
  loadServerFirebaseConfig,
  parseDailyLimit,
  verifyFirebaseIdToken,
  type QuotaCheckResult,
} from './src/utils/aiServerGuard.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const GEMINI_MODEL = 'gemini-helium';
const AI_DAILY_USER_LIMIT = parseDailyLimit(process.env.AI_DAILY_USER_LIMIT, 30, 1, 5000);
const AI_ADMIN_DAILY_LIMIT = parseDailyLimit(process.env.AI_ADMIN_DAILY_LIMIT, 120, 1, 10000);

const serverFirebaseConfig = loadServerFirebaseConfig(process.env, __dirname);
const getGoogleCerts = createGoogleCertProvider();
const checkAiAccess = createAiAccessChecker();
const aiDailyQuota = new DailyQuotaTracker({
  persistFilePath: process.env.AI_QUOTA_STATE_FILE || '.data/ai-daily-quota.json',
  baseDir: __dirname,
});

interface AuthenticatedAiLocals {
  uid?: string;
  isAdmin?: boolean;
  dailyLimit?: number;
}

function getAiLocals(res: Response): AuthenticatedAiLocals {
  return res.locals as AuthenticatedAiLocals;
}

function applyQuotaHeaders(res: Response, quota: QuotaCheckResult): void {
  res.setHeader('X-AI-Quota-Limit', String(quota.limit));
  res.setHeader('X-AI-Quota-Remaining', String(quota.remaining));
  res.setHeader('X-AI-Quota-Reset', quota.resetAtIso);
}

async function requireAiAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!serverFirebaseConfig) {
    // Pure local-only self-hosted server without Firebase: keep origin + per-IP limiter active
    next();
    return;
  }

  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      code: 'auth-required',
      error: 'Чтобы использовать Gemini, войдите через Google (кнопка «Войти» в правом верхнем углу).',
    });
    return;
  }

  try {
    const identity = await verifyFirebaseIdToken(token, {
      projectId: serverFirebaseConfig.projectId,
      getCerts: getGoogleCerts,
    });
    const decision = await checkAiAccess(identity, serverFirebaseConfig, token);
    if (!decision.allowed) {
      res.status(403).json({
        code: 'access-denied',
        error:
          'Доступ к Gemini ограничен администратором. Попросите добавить ваш email в белый список (или используйте локальный разделитель и локальные команды).',
      });
      return;
    }
    const locals = getAiLocals(res);
    locals.uid = identity.uid;
    locals.isAdmin = decision.isAdmin;
    locals.dailyLimit = decision.isAdmin ? AI_ADMIN_DAILY_LIMIT : AI_DAILY_USER_LIMIT;
    next();
  } catch (err) {
    if (err instanceof AiAuthError) {
      const code =
        err.code === 'anonymous' || err.code === 'unverified-email'
          ? 'access-denied'
          : 'auth-required';
      res.status(err.status).json({ code, error: err.message });
      return;
    }
    if (err instanceof AiAccessCheckUnavailableError) {
      res.status(503).json({ code: 'error', error: err.message });
      return;
    }
    console.error('[api/ai/auth] verification error');
    res.status(401).json({
      code: 'auth-required',
      error: 'Не удалось подтвердить вход Google. Попробуйте войти снова.',
    });
  }
}

function consumeUserDailyQuota(res: Response): QuotaCheckResult | null {
  const locals = getAiLocals(res);
  if (!locals.uid || !locals.dailyLimit) return null;
  const result = aiDailyQuota.consume(locals.uid, locals.dailyLimit);
  applyQuotaHeaders(res, result);
  if (!result.allowed) {
    res.status(429).json({
      code: 'quota-exceeded',
      error: `Дневной лимит запросов к Gemini исчерпан (${result.limit}/${result.limit}). Лимит обновится в 00:00 UTC.`,
      quota: result,
    });
  }
  return result;
}

const ALLOWED_AI_TOOLS = new Set([
  'get_project_summary',
  'get_imposition_plan',
  'run_preflight',
  'update_project_meta',
  'set_format',
  'set_sheet_count',
  'update_booklet_settings',
  'update_page',
  'reset_page_style',
  'create_snapshot',
  'undo',
  'redo',
  'navigate',
  'export_file',
]);

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function sanitizeJsonValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return typeof value === 'number' && !Number.isFinite(value) ? undefined : value;
  }
  if (typeof value === 'string') return value.slice(0, 4000);
  if (Array.isArray(value)) {
    return value.slice(0, 40).map((item) => sanitizeJsonValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      const clean = sanitizeJsonValue(v, depth + 1);
      if (clean !== undefined) out[k] = clean;
    }
    return out;
  }
  return undefined;
}

function normalizeDelimiterServer(raw: unknown): string {
  if (typeof raw !== 'string') return '---';
  const cleaned = raw.replace(/[\r\n]+/g, ' ').trim().slice(0, 32);
  return cleaned || '---';
}

// Lightweight per-IP sliding-window rate limiter for AI endpoints
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 24;

function aiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : '') ||
    req.socket.remoteAddress ||
    'unknown';
  const prev = rateBuckets.get(rawIp) || [];
  const fresh = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (fresh.length >= RATE_MAX_REQUESTS) {
    res.status(429).json({
      error: 'Слишком много запросов к AI. Подождите минуту и повторите попытку.',
    });
    return;
  }
  fresh.push(now);
  rateBuckets.set(rawIp, fresh);
  // Periodic pruning to keep memory bounded
  if (rateBuckets.size > 500) {
    for (const [key, list] of rateBuckets.entries()) {
      const alive = list.filter((ts) => now - ts < RATE_WINDOW_MS);
      if (alive.length === 0) rateBuckets.delete(key);
      else rateBuckets.set(key, alive);
    }
  }
  next();
}

function sameOriginGuard(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') {
    next();
    return;
  }
  const forwardedHost = req.headers['x-forwarded-host'];
  const host =
    (typeof forwardedHost === 'string' ? forwardedHost.split(',')[0]?.trim() : '') ||
    req.headers.host ||
    '';
  try {
    const parsedOrigin = new URL(origin);
    if (host && parsedOrigin.host === host) {
      next();
      return;
    }
    res.status(403).json({ error: 'Запрос отклонён: недопустимый источник.' });
  } catch {
    res.status(403).json({ error: 'Запрос отклонён: некорректный заголовок Origin.' });
  }
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 502,
      message: 'Серверный ключ Gemini не принят. Проверьте настройку GEMINI_API_KEY в Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message: 'Превышена квота Gemini API. Попробуйте чуть позже или проверьте лимит ключа.',
    };
  }
  return {
    status: 502,
    message: 'Не удалось получить ответ от Gemini. Повторите попытку позже.',
  };
}

async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : '';
      const retryable = /503|500|overloaded|unavailable|timeout/i.test(msg);
      if (!retryable || attempt === maxRetries) throw err;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastErr;
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self), geolocation=()');
    if (IS_PROD) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader(
        'Content-Security-Policy-Report-Only',
        "default-src 'self'; script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://www.google.com https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https://*.googleusercontent.com; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.google.com; frame-src 'self' blob: https://*.firebaseapp.com https://accounts.google.com https://www.google.com; object-src 'none'; base-uri 'self'; form-action 'self'"
      );
    }
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/ai/status', (_req, res) => {
    const available = getGeminiClient() !== null;
    const requiresAuth = serverFirebaseConfig !== null;
    res.json({
      available,
      model: available ? GEMINI_MODEL : null,
      mode: available ? 'server-gemini' : 'unconfigured',
      requiresAuth,
      dailyLimit: requiresAuth ? AI_DAILY_USER_LIMIT : null,
      adminDailyLimit: requiresAuth ? AI_ADMIN_DAILY_LIMIT : null,
    });
  });

  app.post('/api/ai/split-manuscript', sameOriginGuard, aiRateLimiter, requireAiAccess, async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Серверный Gemini не настроен (отсутствует GEMINI_API_KEY в окружении сервера).',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const text = typeof body?.text === 'string' ? body.text : '';
    const trimmed = text.trim();
    if (!trimmed) {
      res.status(400).json({ error: 'Передан пустой текст рукописи.' });
      return;
    }
    if (trimmed.length > 60_000) {
      res.status(400).json({
        error: 'Текст слишком большой для одной AI-разбивки (лимит 60 000 символов).',
      });
      return;
    }

    const delimiter = normalizeDelimiterServer(body?.delimiter);
    const instruction =
      typeof body?.instruction === 'string' ? body.instruction.trim().slice(0, 400) : '';
    const formatHint =
      typeof body?.formatHint === 'string' ? body.formatHint.trim().slice(0, 120) : '';

    const quota = consumeUserDailyQuota(res);
    if (quota && !quota.allowed) return;

    const systemInstruction = [
      'Ты — опытный редактор вёрстки поэтических микрокнижек (сборников стихов) на русском языке.',
      'Задача: разбить переданную рукопись на логические страницы (стихотворение, законченная часть поэмы, эпиграф или посвящение — на отдельной странице).',
      'КРИТИЧЕСКИ ВАЖНО: сохраняй все слова, пунктуацию, регистр и переносы строк автора ДОСЛОВНО. Не переписывай, не сокращай, не добавляй свои стихи или комментарии внутрь сегментов.',
      'Удаляй старые строки-разделители страниц (---, ***, === и заданный разделитель), если они уже стоят в тексте, чтобы не создавать пустые страницы.',
      'Считай, что каждая страница должна читаться комфортно и не быть перегруженной в выбранном формате.',
      'Верни строго JSON по заданной схеме: segments (массив непустых строк — тексты страниц по порядку) и summary (1 короткое предложение на русском, как выполнена разбивка).',
    ].join('\n');

    const userPrompt = [
      formatHint ? `Формат страницы: ${formatHint}` : '',
      `Целевой разделитель страниц: ${delimiter}`,
      instruction ? `Дополнительное пожелание: ${instruction}` : '',
      '--- НАЧАЛО РУКОПИСИ ---',
      trimmed,
      '--- КОНЕЦ РУКОПИСИ ---',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const interaction = await callWithRetry(() =>
        ai.interactions.create({
          model: GEMINI_MODEL,
          system_instruction: systemInstruction,
          input: userPrompt,
          store: false,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                segments: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Ordered page texts preserving the author words verbatim.',
                },
                summary: {
                  type: 'string',
                  description: 'Short Russian summary explaining the split.',
                },
              },
              required: ['segments', 'summary'],
            },
          },
        })
      );

      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Gemini вернул пустой ответ. Попробуйте ещё раз.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as { segments?: unknown; summary?: unknown };
      const segments = Array.isArray(parsed.segments)
        ? parsed.segments
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.replace(/\r\n/g, '\n').trim())
            .filter((item) => item.length > 0)
            .slice(0, 96)
        : [];

      if (segments.length === 0) {
        res.status(502).json({ error: 'Не удалось выделить страницы из ответа Gemini.' });
        return;
      }

      const summary =
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 240)
          : `Рукопись разбита на ${segments.length} стр.`;

      res.json({ segments, summary, delimiter, ...(quota ? { quota } : {}) });
    } catch (err) {
      const mapped = mapGeminiError(err);
      console.error('[api/ai/split-manuscript] error:', mapped.status);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/voice-command', sameOriginGuard, aiRateLimiter, requireAiAccess, async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Серверный Gemini не настроен (отсутствует GEMINI_API_KEY в окружении сервера).',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const transcript =
      typeof body?.transcript === 'string' ? body.transcript.trim().slice(0, 500) : '';
    if (!transcript) {
      res.status(400).json({ error: 'Пустая голосовая команда.' });
      return;
    }

    const quota = consumeUserDailyQuota(res);
    if (quota && !quota.allowed) return;

    const rawCtx = (body?.context && typeof body.context === 'object'
      ? body.context
      : {}) as Record<string, unknown>;
    const context = {
      activeTab: typeof rawCtx.activeTab === 'string' ? rawCtx.activeTab.slice(0, 32) : 'manuscript',
      activePageNumber:
        typeof rawCtx.activePageNumber === 'number' && Number.isFinite(rawCtx.activePageNumber)
          ? Math.max(1, Math.min(100, Math.round(rawCtx.activePageNumber)))
          : 1,
      totalPages:
        typeof rawCtx.totalPages === 'number' && Number.isFinite(rawCtx.totalPages)
          ? Math.max(4, Math.min(100, Math.round(rawCtx.totalPages)))
          : 8,
      formatId: typeof rawCtx.formatId === 'string' ? rawCtx.formatId.slice(0, 32) : 'a4-half',
      title: typeof rawCtx.title === 'string' ? rawCtx.title.slice(0, 160) : '',
      author: typeof rawCtx.author === 'string' ? rawCtx.author.slice(0, 120) : '',
    };

    const systemInstruction = [
      'Ты — голосовой диспетчер команд студии вёрстки поэтических микрокнижек «Строфа».',
      'Преобразуй русскую команду пользователя строго в один JSON-объект действия:',
      '- kind="manuscript_break": вставить разрыв страницы в рукописи.',
      '- kind="manuscript_remove_break": убрать ближайший разрыв страницы в рукописи.',
      '- kind="manuscript_smart_split": выполнить умную разбивку текста рукописи на страницы.',
      '- kind="tool": вызвать один из разрешённых инструментов (toolName + JSON-строка argsJson).',
      '- kind="reply": ответить кратко на русском, если просьба не сводится к безопасному действию или нужны уточнения.',
      'Разрешённые toolName и основные поля argsJson:',
      '- navigate: { tab?: "manuscript"|"editor"|"imposition"|"preview3d"|"projects"|"help", pageNumber?: 1..100, theme?: "dark"|"light", openExportTab?: "pdf"|"docx"|"html" }',
      '- set_format: { formatId: "a4-half"(A5)|"a5-half"(A6)|"a6-half"(A7)|"a7-half"(A8)|"a8-half"(A9)|"b5-half"(B6)|"letter-half", applyRecommended?: true }',
      '- set_sheet_count: { sheetCount: 1..25 }',
      '- update_project_meta: { title?: string, author?: string }',
      '- update_booklet_settings: { fontSizePt?: 6..24, lineHeight?: 1..2.6, marginTopMm?: 2..40, marginBottomMm?: 2..40, marginOuterMm?: 2..40, marginInnerMm?: 2..40, bleedMm?: 0..10, pageAlignment?: "left"|"center"|"right", showPageNumbers?: boolean, creepMode?: "auto"|"off"|"custom", nupCutMode?: "shared-cut"|"with-bleed", nupLayoutMode?: "auto-fit"|"manual-grid", nupAnchor?: "bottom-left"|"bottom-right"|"top-left"|"top-right"|"center" }',
      '- update_page: { pageNumber: 1..100, title?: string, content?: string, styleOverrides?: object }',
      '- reset_page_style: { pageNumber: 1..100 }',
      '- run_preflight: {}',
      '- get_project_summary: {}',
      '- get_imposition_plan: {}',
      '- create_snapshot: { label: string }',
      '- undo: {}, redo: {}',
      '- export_file: { format: "smart-pdf"|"single-pages-pdf"|"print-pdf"|"docx"|"json"|"standalone-html", download?: true }',
      'Помни: пользователь называет ГОТОВЫЙ формат страницы (A5 = a4-half, A6 = a5-half, A7 = a6-half, A8 = a7-half, A9 = a8-half, B6 = b5-half).',
      'reply — всегда 1 короткое предложение на русском.',
    ].join('\n');

    try {
      const interaction = await callWithRetry(() =>
        ai.interactions.create({
          model: GEMINI_MODEL,
          system_instruction: systemInstruction,
          input: `Контекст: ${JSON.stringify(context)}\nКоманда пользователя: ${transcript}`,
          store: false,
          generation_config: { thinking_level: 'minimal' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                kind: {
                  type: 'string',
                  enum: [
                    'tool',
                    'manuscript_break',
                    'manuscript_remove_break',
                    'manuscript_smart_split',
                    'reply',
                  ],
                },
                toolName: { type: 'string' },
                argsJson: { type: 'string' },
                reply: { type: 'string' },
              },
              required: ['kind', 'reply'],
            },
          },
        })
      );

      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Gemini вернул пустой ответ.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as {
        kind?: unknown;
        toolName?: unknown;
        argsJson?: unknown;
        reply?: unknown;
      };
      const kind = typeof parsed.kind === 'string' ? parsed.kind : 'reply';
      const reply =
        typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim().slice(0, 280)
          : 'Готово.';

      if (kind === 'manuscript_break' || kind === 'manuscript_remove_break' || kind === 'manuscript_smart_split') {
        res.json({ kind, reply, ...(quota ? { quota } : {}) });
        return;
      }

      if (kind === 'tool') {
        const toolName = typeof parsed.toolName === 'string' ? parsed.toolName.trim() : '';
        if (!ALLOWED_AI_TOOLS.has(toolName)) {
          res.json({
            kind: 'reply',
            reply: 'Эта команда не входит в список разрешённых действий студии.',
            ...(quota ? { quota } : {}),
          });
          return;
        }
        let args: Record<string, unknown> = {};
        if (typeof parsed.argsJson === 'string' && parsed.argsJson.trim()) {
          if (parsed.argsJson.length > 4096) {
            res.json({
              kind: 'reply',
              reply: 'Слишком длинные параметры команды.',
              ...(quota ? { quota } : {}),
            });
            return;
          }
          try {
            const parsedArgs = JSON.parse(parsed.argsJson);
            const sanitized = sanitizeJsonValue(parsedArgs);
            if (sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)) {
              args = sanitized as Record<string, unknown>;
            }
          } catch {
            res.json({
              kind: 'reply',
              reply: 'Не удалось разобрать параметры команды.',
              ...(quota ? { quota } : {}),
            });
            return;
          }
        }
        res.json({ kind: 'tool', toolName, args, reply, ...(quota ? { quota } : {}) });
        return;
      }

      res.json({ kind: 'reply', reply, ...(quota ? { quota } : {}) });
    } catch (err) {
      const mapped = mapGeminiError(err);
      console.error('[api/ai/voice-command] error:', mapped.status);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir, { index: false }));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'API route not found' });
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 still executes transport.connect(...) unconditionally in /@vite/client
    // even when hmr: false and ws: false. Neutralize only the dead WS transport calls
    // while keeping /@vite/client intact for CSS style updates (updateStyle/removeStyle).
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* [strofa] HMR WebSocket disabled in middlewareMode */'
          )
          .replace('wsTransport.send(data);', '/* [strofa] HMR WebSocket send disabled */')
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          );
        res
          .setHeader('Cache-Control', 'no-store')
          .type('application/javascript')
          .send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[strofa] Server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('[strofa] Failed to start server:', err);
  process.exit(1);
});
