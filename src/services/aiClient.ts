import { isRunningStandaloneHtml } from '../utils/standaloneHtml';
import { getCurrentUserIdToken } from './firebase';

export interface AiQuotaInfo {
  limit: number;
  used: number;
  remaining: number;
  resetAtIso: string;
}

export interface AiStatusResponse {
  available: boolean;
  checked: boolean;
  model: string | null;
  mode: 'server-gemini' | 'unconfigured' | 'standalone' | 'offline';
  requiresAuth?: boolean;
  dailyLimit?: number | null;
  adminDailyLimit?: number | null;
}

export interface SmartSplitResult {
  segments: string[];
  summary: string;
  delimiter: string;
  quota?: AiQuotaInfo;
}

export type ServerVoiceAction =
  | { kind: 'manuscript_break'; reply: string; quota?: AiQuotaInfo }
  | { kind: 'manuscript_remove_break'; reply: string; quota?: AiQuotaInfo }
  | { kind: 'manuscript_smart_split'; reply: string; quota?: AiQuotaInfo }
  | {
      kind: 'tool';
      toolName: string;
      args: Record<string, unknown>;
      reply: string;
      quota?: AiQuotaInfo;
    }
  | { kind: 'reply'; reply: string; quota?: AiQuotaInfo };

export interface VoiceCommandContext {
  activeTab: string;
  activePageNumber: number;
  totalPages: number;
  formatId: string;
  title: string;
  author: string;
}

export type AiRequestErrorCode =
  | 'auth-required'
  | 'access-denied'
  | 'quota-exceeded'
  | 'rate-limit'
  | 'error';

export class AiRequestError extends Error {
  readonly code: AiRequestErrorCode;
  readonly status: number;
  readonly quota?: AiQuotaInfo;

  constructor(
    message: string,
    code: AiRequestErrorCode = 'error',
    status = 0,
    quota?: AiQuotaInfo
  ) {
    super(message);
    this.name = 'AiRequestError';
    this.code = code;
    this.status = status;
    this.quota = quota;
  }
}

function canCallBackendApi(): boolean {
  if (typeof window === 'undefined') return false;
  if (isRunningStandaloneHtml()) return false;
  const proto = window.location?.protocol || '';
  return proto === 'http:' || proto === 'https:';
}

interface RawAiErrorBody {
  error?: string;
  code?: AiRequestErrorCode;
  quota?: AiQuotaInfo;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  rawError?: string;
  errorCode?: AiRequestErrorCode;
  quota?: AiQuotaInfo;
}> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      return {
        ok: false,
        status: res.status,
        data: null,
        rawError: 'Серверный AI-прокси недоступен в этом окружении.',
        errorCode: 'error',
      };
    }
    const json = (await res.json()) as T & RawAiErrorBody;
    if (!res.ok) {
      const code: AiRequestErrorCode =
        json?.code === 'auth-required' ||
        json?.code === 'access-denied' ||
        json?.code === 'quota-exceeded' ||
        json?.code === 'rate-limit'
          ? json.code
          : res.status === 401
            ? 'auth-required'
            : res.status === 403
              ? 'access-denied'
              : res.status === 429
                ? 'rate-limit'
                : 'error';
      return {
        ok: false,
        status: res.status,
        data: null,
        rawError: typeof json?.error === 'string' ? json.error : `Ошибка сервера (${res.status}).`,
        errorCode: code,
        quota: json?.quota,
      };
    }
    return { ok: true, status: res.status, data: json };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        status: 408,
        data: null,
        rawError: 'Истекло время ожидания ответа AI.',
        errorCode: 'error',
      };
    }
    return {
      ok: false,
      status: 0,
      data: null,
      rawError: 'Нет связи с серверным AI-прокси.',
      errorCode: 'error',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

async function postAuthorizedAiJson<T>(
  url: string,
  payload: unknown,
  timeoutMs: number,
  fallbackError: string
): Promise<T> {
  const attempt = async (forceRefresh: boolean) => {
    const token = await getCurrentUserIdToken(forceRefresh);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return fetchJsonWithTimeout<T>(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      },
      timeoutMs
    );
  };

  let res = await attempt(false);
  // Retry once with a fresh Firebase ID token if a cached token just expired
  if (!res.ok && res.status === 401) {
    const refreshed = await getCurrentUserIdToken(true);
    if (refreshed) {
      res = await fetchJsonWithTimeout<T>(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${refreshed}`,
          },
          body: JSON.stringify(payload),
        },
        timeoutMs
      );
    }
  }

  if (!res.ok || !res.data) {
    throw new AiRequestError(
      res.rawError || fallbackError,
      res.errorCode || 'error',
      res.status,
      res.quota
    );
  }
  return res.data;
}

export async function checkServerAiStatus(): Promise<AiStatusResponse> {
  if (!canCallBackendApi()) {
    return { available: false, checked: true, model: null, mode: 'standalone' };
  }
  const res = await fetchJsonWithTimeout<{
    available?: boolean;
    model?: string | null;
    mode?: 'server-gemini' | 'unconfigured';
    requiresAuth?: boolean;
    dailyLimit?: number | null;
    adminDailyLimit?: number | null;
  }>('/api/ai/status', { method: 'GET' }, 6000);

  if (!res.ok || !res.data) {
    return { available: false, checked: true, model: null, mode: 'offline' };
  }
  return {
    available: Boolean(res.data.available),
    checked: true,
    model: res.data.model ?? null,
    mode: res.data.available ? 'server-gemini' : 'unconfigured',
    requiresAuth: Boolean(res.data.requiresAuth),
    dailyLimit: res.data.dailyLimit ?? null,
    adminDailyLimit: res.data.adminDailyLimit ?? null,
  };
}

export async function requestSmartManuscriptSplit(payload: {
  text: string;
  delimiter: string;
  formatHint?: string;
  instruction?: string;
}): Promise<SmartSplitResult> {
  if (!canCallBackendApi()) {
    throw new AiRequestError(
      'Умная AI-разбивка доступна только в серверной веб-версии.',
      'error',
      0
    );
  }
  return postAuthorizedAiJson<SmartSplitResult>(
    '/api/ai/split-manuscript',
    payload,
    35000,
    'Не удалось выполнить AI-разбивку рукописи.'
  );
}

export async function requestServerVoiceCommand(payload: {
  transcript: string;
  context: VoiceCommandContext;
}): Promise<ServerVoiceAction> {
  if (!canCallBackendApi()) {
    throw new AiRequestError(
      'Свободные AI-команды доступны только в серверной веб-версии.',
      'error',
      0
    );
  }
  return postAuthorizedAiJson<ServerVoiceAction>(
    '/api/ai/voice-command',
    payload,
    20000,
    'Не удалось обработать команду через Gemini.'
  );
}
