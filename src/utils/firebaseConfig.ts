export const BYO_FIREBASE_STORAGE_KEY = 'strofa_custom_firebase_config_v1';

/**
 * Schema revision tag for `firestore.rules` displayed in BYO-Firebase setup UI.
 * Bump when changing Firestore document schema or security rule requirements.
 */
export const STROFA_FIRESTORE_RULES_VERSION = '2026-12-31';

export interface FirebaseEnvLike {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_MEASUREMENT_ID?: string;
  VITE_FIREBASE_FIRESTORE_DATABASE_ID?: string;
}

export interface FirebaseFileConfigLike {
  apiKey?: unknown;
  authDomain?: unknown;
  projectId?: unknown;
  storageBucket?: unknown;
  messagingSenderId?: unknown;
  appId?: unknown;
  measurementId?: unknown;
  firestoreDatabaseId?: unknown;
}

export interface CustomFirebaseConfigPayload {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

export type FirebaseConfigSource = 'custom' | 'env' | 'file';

export interface ResolvedFirebaseConfig extends CustomFirebaseConfigPayload {
  source: FirebaseConfigSource;
}

export interface ParseFirebaseConfigResult {
  ok: true;
  config: CustomFirebaseConfigPayload;
}

export interface ParseFirebaseConfigError {
  ok: false;
  error: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_CONFIG_KEYS = new Set([
  'apiKey',
  'authDomain',
  'projectId',
  'storageBucket',
  'messagingSenderId',
  'appId',
  'measurementId',
  'firestoreDatabaseId',
]);

export function isPlaceholderFirebaseValue(raw: unknown): boolean {
  if (typeof raw !== 'string') return true;
  const value = raw.trim();
  if (!value) return true;
  if (/^[-–—_.]+$/.test(value)) return true;
  if (/^(none|null|undefined|n\/a|na|tbd|нет)$/i.test(value)) return true;
  if (value.startsWith('<') && value.endsWith('>')) return true;
  if (/^(YOUR_|MY_|REPLACE_|TODO_|PLACEHOLDER_)/i.test(value)) return true;
  if (value.includes('your-project') || value.includes('YOUR_PROJECT')) return true;
  if (value.includes('example.com')) return true;
  return false;
}

function cleanOptionalString(raw: unknown): string | undefined {
  if (isPlaceholderFirebaseValue(raw)) return undefined;
  return String(raw).trim();
}

function normalizeHostname(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .trim();
}

function isSafeApiKey(value: string): boolean {
  return /^[A-Za-z0-9_-]{10,128}$/.test(value);
}

function isSafeProjectId(value: string): boolean {
  return /^[a-z0-9][a-z0-9-]{2,62}$/i.test(value);
}

function isSafeHostname(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9.-]{1,190}[A-Za-z0-9]$/.test(value) && !value.includes('..');
}

function isSafeDatabaseId(value: string): boolean {
  return /^[A-Za-z0-9_.-]{1,100}$/.test(value) && !value.includes('..');
}

function isSafeSenderId(value: string): boolean {
  return /^[0-9]{4,24}$/.test(value);
}

function isSafeAppId(value: string): boolean {
  return /^[0-9]+:[0-9]+:web:[A-Za-z0-9_-]+$/.test(value);
}

function buildConfig(
  raw: FirebaseFileConfigLike,
  source: FirebaseConfigSource
): ResolvedFirebaseConfig | null {
  const apiKey = cleanOptionalString(raw.apiKey);
  const projectId = cleanOptionalString(raw.projectId);
  if (!apiKey || !projectId) return null;

  const authDomainRaw = cleanOptionalString(raw.authDomain);
  const authDomain = authDomainRaw ? normalizeHostname(authDomainRaw) : `${projectId}.firebaseapp.com`;
  if (!authDomain || !isSafeHostname(authDomain)) return null;

  const config: ResolvedFirebaseConfig = {
    apiKey,
    authDomain,
    projectId,
    source,
  };

  const storageBucketRaw = cleanOptionalString(raw.storageBucket);
  if (storageBucketRaw) {
    const bucket = normalizeHostname(storageBucketRaw);
    if (isSafeHostname(bucket)) config.storageBucket = bucket;
  }

  const messagingSenderId = cleanOptionalString(raw.messagingSenderId);
  if (messagingSenderId && isSafeSenderId(messagingSenderId)) {
    config.messagingSenderId = messagingSenderId;
  }

  const appId = cleanOptionalString(raw.appId);
  if (appId && isSafeAppId(appId)) {
    config.appId = appId;
  }

  const measurementId = cleanOptionalString(raw.measurementId);
  if (measurementId && /^G-[A-Z0-9]+$/i.test(measurementId)) {
    config.measurementId = measurementId;
  }

  const firestoreDatabaseId = cleanOptionalString(raw.firestoreDatabaseId);
  if (firestoreDatabaseId && firestoreDatabaseId !== '(default)' && isSafeDatabaseId(firestoreDatabaseId)) {
    config.firestoreDatabaseId = firestoreDatabaseId;
  }

  return config;
}

/**
 * Resolves Firebase Web SDK config in priority order:
 * 1. User-supplied BYO-Firebase config stored strictly in local browser `localStorage` (client-only; server ignores it).
 * 2. Vite environment variables (`VITE_FIREBASE_*`) — for forks, GitHub Actions, Cloudflare, Vercel, local `.env`.
 * 3. Bundled `firebase-applet-config.json` — keeps the original AI Studio setup working untouched.
 * 4. `null` — clean local-only mode (IndexedDB + offline HTML/PDF/DOCX exports, zero network errors).
 */
export function resolveFirebaseConfig(
  env: FirebaseEnvLike | null | undefined,
  fallbackFile: FirebaseFileConfigLike | null | undefined,
  customConfig?: FirebaseFileConfigLike | null
): ResolvedFirebaseConfig | null {
  if (customConfig && typeof customConfig === 'object' && !Array.isArray(customConfig)) {
    const fromCustom = buildConfig(customConfig, 'custom');
    if (fromCustom && isSafeApiKey(fromCustom.apiKey) && isSafeProjectId(fromCustom.projectId)) {
      return fromCustom;
    }
  }

  if (env && typeof env === 'object') {
    const fromEnv = buildConfig(
      {
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
        appId: env.VITE_FIREBASE_APP_ID,
        measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
        firestoreDatabaseId: env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
      },
      'env'
    );
    if (fromEnv) return fromEnv;
  }

  if (fallbackFile && typeof fallbackFile === 'object') {
    const fromFile = buildConfig(fallbackFile, 'file');
    if (fromFile) return fromFile;
  }

  return null;
}

function stripCommentsAndExtractObject(rawText: string): string | null {
  const withoutComments = rawText
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .trim();

  if (!withoutComments) return null;

  const firstBrace = withoutComments.indexOf('{');
  const lastBrace = withoutComments.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  return withoutComments.slice(firstBrace, lastBrace + 1);
}

/**
 * Safely parses a Firebase Web SDK config snippet WITHOUT using `eval` or `new Function`.
 * Accepts both strict JSON and the JS snippet copied directly from Firebase Console
 * (e.g., `const firebaseConfig = { apiKey: "...", projectId: "...", };`).
 */
export function parseFirebaseConfigInput(
  rawText: string,
  databaseIdOverride?: string
): ParseFirebaseConfigResult | ParseFirebaseConfigError {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Вставьте объект firebaseConfig (JSON или фрагмент из Firebase Console).' };
  }
  if (rawText.length > 16_384) {
    return { ok: false, error: 'Текст конфигурации слишком большой (максимум 16 КБ).' };
  }

  const objText = stripCommentsAndExtractObject(rawText);
  if (!objText) {
    return {
      ok: false,
      error: 'Не найден объект в фигурных скобках { … }. Скопируйте firebaseConfig из Firebase Console.',
    };
  }

  // First try strict JSON.parse
  let rawRecord: Record<string, unknown> | null = null;
  let rejectedForbiddenKey: string | null = null;

  const parseJsonSafe = (jsonStr: string): Record<string, unknown> | null => {
    const parsed: unknown = JSON.parse(jsonStr, (key, value) => {
      if (FORBIDDEN_KEYS.has(key)) {
        rejectedForbiddenKey = key;
        return undefined;
      }
      return value;
    });
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  };

  try {
    rawRecord = parseJsonSafe(objText);
  } catch {
    // Fall back to safe key/value extraction for JS object literals (unquoted keys, single quotes, trailing commas)
    rawRecord = Object.create(null) as Record<string, unknown>;
    const body = objText.slice(1, -1);
    const pairRe = /(['"]?)([A-Za-z_$][A-Za-z0-9_$]*)\1\s*:\s*(?:"([^"\\]*)"|'([^'\\]*)')/g;
    let match: RegExpExecArray | null = null;
    let count = 0;
    while ((match = pairRe.exec(body)) !== null) {
      const key = match[2];
      const val = match[3] ?? match[4] ?? '';
      if (FORBIDDEN_KEYS.has(key)) {
        rejectedForbiddenKey = key;
        break;
      }
      if (ALLOWED_CONFIG_KEYS.has(key)) {
        rawRecord[key] = val;
        count += 1;
      }
    }
    if (count === 0 && !rejectedForbiddenKey) {
      return {
        ok: false,
        error: 'Не удалось распознать поля конфигурации. Проверьте синтаксис JSON или вставьте блок из вкладки Config в Firebase Console.',
      };
    }
  }

  if (rejectedForbiddenKey) {
    return { ok: false, error: `Обнаружен недопустимый ключ конфигурации: ${rejectedForbiddenKey}.` };
  }
  if (!rawRecord) {
    return { ok: false, error: 'Конфигурация должна быть объектом с ключами apiKey и projectId.' };
  }

  const sanitized: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(rawRecord)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return { ok: false, error: `Обнаружен недопустимый ключ конфигурации: ${key}.` };
    }
    if (ALLOWED_CONFIG_KEYS.has(key)) {
      sanitized[key] = rawRecord[key];
    }
  }

  const apiKey = cleanOptionalString(sanitized.apiKey);
  if (!apiKey || !isSafeApiKey(apiKey)) {
    return {
      ok: false,
      error: 'Укажите корректный apiKey (обычно начинается с AIzaSy…, только латиница, цифры, дефис и подчёркивание).',
    };
  }

  const projectId = cleanOptionalString(sanitized.projectId);
  if (!projectId || !isSafeProjectId(projectId)) {
    return {
      ok: false,
      error: 'Укажите корректный projectId (латиница, цифры и дефис, без пробелов и URL).',
    };
  }

  const rawAuthDomain = cleanOptionalString(sanitized.authDomain);
  const authDomain = rawAuthDomain ? normalizeHostname(rawAuthDomain) : `${projectId}.firebaseapp.com`;
  if (!isSafeHostname(authDomain)) {
    return {
      ok: false,
      error: 'Поле authDomain должно быть доменным именем (например, my-app.firebaseapp.com).',
    };
  }

  const dbOverrideRaw = databaseIdOverride !== undefined ? databaseIdOverride : sanitized.firestoreDatabaseId;
  const dbClean = cleanOptionalString(dbOverrideRaw);
  let firestoreDatabaseId: string | undefined;
  if (dbClean && dbClean !== '(default)') {
    if (!isSafeDatabaseId(dbClean)) {
      return {
        ok: false,
        error: 'Некорректное имя базы Firestore (только латиница, цифры, дефис, подчёркивание и точка).',
      };
    }
    firestoreDatabaseId = dbClean;
  }

  const payload: CustomFirebaseConfigPayload = {
    apiKey,
    authDomain,
    projectId,
  };

  const bucketRaw = cleanOptionalString(sanitized.storageBucket);
  if (bucketRaw) {
    const bucket = normalizeHostname(bucketRaw);
    if (!isSafeHostname(bucket)) {
      return { ok: false, error: 'Некорректный формат поля storageBucket.' };
    }
    payload.storageBucket = bucket;
  }

  const senderRaw = cleanOptionalString(sanitized.messagingSenderId);
  if (senderRaw) {
    if (!isSafeSenderId(senderRaw)) {
      return { ok: false, error: 'Поле messagingSenderId должно содержать только цифры.' };
    }
    payload.messagingSenderId = senderRaw;
  }

  const appIdRaw = cleanOptionalString(sanitized.appId);
  if (appIdRaw) {
    if (!isSafeAppId(appIdRaw)) {
      return { ok: false, error: 'Поле appId должно иметь формат 1:123456:web:abcdef.' };
    }
    payload.appId = appIdRaw;
  }

  const measurementRaw = cleanOptionalString(sanitized.measurementId);
  if (measurementRaw && /^G-[A-Z0-9]+$/i.test(measurementRaw)) {
    payload.measurementId = measurementRaw;
  }

  if (firestoreDatabaseId) {
    payload.firestoreDatabaseId = firestoreDatabaseId;
  }

  return { ok: true, config: payload };
}

function getSafeLocalStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    if (window.location?.protocol === 'file:') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Loads user-configured BYO-Firebase settings strictly from local browser storage.
 * Never reads Firebase config from URL query/hash parameters to prevent config phishing.
 */
export function loadCustomFirebaseConfig(storage: StorageLike | null = getSafeLocalStorage()): CustomFirebaseConfigPayload | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(BYO_FIREBASE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = parseFirebaseConfigInput(raw);
    return parsed.ok ? parsed.config : null;
  } catch {
    return null;
  }
}

export function saveCustomFirebaseConfig(
  config: CustomFirebaseConfigPayload,
  storage: StorageLike | null = getSafeLocalStorage()
): boolean {
  if (!storage) return false;
  try {
    const validated = parseFirebaseConfigInput(JSON.stringify(config));
    if (!validated.ok) return false;
    storage.setItem(BYO_FIREBASE_STORAGE_KEY, JSON.stringify(validated.config));
    return true;
  } catch {
    return false;
  }
}

export function clearCustomFirebaseConfig(storage: StorageLike | null = getSafeLocalStorage()): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(BYO_FIREBASE_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Extracts standard Firebase Web App options (excluding Strofa metadata fields).
 */
export function toFirebaseAppOptions(config: ResolvedFirebaseConfig): {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
} {
  const options: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket?: string;
    messagingSenderId?: string;
    appId?: string;
    measurementId?: string;
  } = {
    apiKey: config.apiKey,
    authDomain: config.authDomain,
    projectId: config.projectId,
  };
  if (config.storageBucket) options.storageBucket = config.storageBucket;
  if (config.messagingSenderId) options.messagingSenderId = config.messagingSenderId;
  if (config.appId) options.appId = config.appId;
  if (config.measurementId) options.measurementId = config.measurementId;
  return options;
}
