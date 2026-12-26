import { isRunningStandaloneHtml } from '../utils/standaloneHtml';

export interface AiStatusResponse {
  available: boolean;
  checked: boolean;
  model: string | null;
  mode: 'server-gemini' | 'unconfigured' | 'standalone' | 'offline';
}

export interface SmartSplitResult {
  segments: string[];
  summary: string;
  delimiter: string;
}

export type ServerVoiceAction =
  | { kind: 'manuscript_break'; reply: string }
  | { kind: 'manuscript_remove_break'; reply: string }
  | { kind: 'manuscript_smart_split'; reply: string }
  | { kind: 'tool'; toolName: string; args: Record<string, unknown>; reply: string }
  | { kind: 'reply'; reply: string };

export interface VoiceCommandContext {
  activeTab: string;
  activePageNumber: number;
  totalPages: number;
  formatId: string;
  title: string;
  author: string;
}

function canCallBackendApi(): boolean {
  if (typeof window === 'undefined') return false;
  if (isRunningStandaloneHtml()) return false;
  const proto = window.location?.protocol || '';
  return proto === 'http:' || proto === 'https:';
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{ ok: boolean; status: number; data: T | null; rawError?: string }> {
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
      };
    }
    const json = (await res.json()) as T & { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: null,
        rawError: typeof json?.error === 'string' ? json.error : `Ошибка сервера (${res.status}).`,
      };
    }
    return { ok: true, status: res.status, data: json };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, status: 408, data: null, rawError: 'Истекло время ожидания ответа AI.' };
    }
    return { ok: false, status: 0, data: null, rawError: 'Нет связи с серверным AI-прокси.' };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkServerAiStatus(): Promise<AiStatusResponse> {
  if (!canCallBackendApi()) {
    return { available: false, checked: true, model: null, mode: 'standalone' };
  }
  const res = await fetchJsonWithTimeout<{
    available?: boolean;
    model?: string | null;
    mode?: 'server-gemini' | 'unconfigured';
  }>('/api/ai/status', { method: 'GET' }, 6000);

  if (!res.ok || !res.data) {
    return { available: false, checked: true, model: null, mode: 'offline' };
  }
  return {
    available: Boolean(res.data.available),
    checked: true,
    model: res.data.model ?? null,
    mode: res.data.available ? 'server-gemini' : 'unconfigured',
  };
}

export async function requestSmartManuscriptSplit(payload: {
  text: string;
  delimiter: string;
  formatHint?: string;
  instruction?: string;
}): Promise<SmartSplitResult> {
  if (!canCallBackendApi()) {
    throw new Error('Умная AI-разбивка доступна только в серверной веб-версии.');
  }
  const res = await fetchJsonWithTimeout<SmartSplitResult>(
    '/api/ai/split-manuscript',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    35000
  );
  if (!res.ok || !res.data) {
    throw new Error(res.rawError || 'Не удалось выполнить AI-разбивку рукописи.');
  }
  return res.data;
}

export async function requestServerVoiceCommand(payload: {
  transcript: string;
  context: VoiceCommandContext;
}): Promise<ServerVoiceAction> {
  if (!canCallBackendApi()) {
    throw new Error('Свободные AI-команды доступны только в серверной веб-версии.');
  }
  const res = await fetchJsonWithTimeout<ServerVoiceAction>(
    '/api/ai/voice-command',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    20000
  );
  if (!res.ok || !res.data) {
    throw new Error(res.rawError || 'Не удалось обработать команду через Gemini.');
  }
  return res.data;
}
