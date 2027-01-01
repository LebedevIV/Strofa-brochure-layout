import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  isValidCreatorEmail,
  normalizeCreatorEmail,
} from './accessControl.ts';
import {
  resolveFirebaseConfig,
  type FirebaseFileConfigLike,
  type ResolvedFirebaseConfig,
} from './firebaseConfig.ts';

export const GOOGLE_SECURE_TOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const DEFAULT_CERT_CACHE_MS = 60 * 60 * 1000; // 1h
const MIN_CERT_CACHE_MS = 5 * 60 * 1000; // 5m
const MAX_CERT_CACHE_MS = 6 * 60 * 60 * 1000; // 6h
const CERT_FORCE_REFRESH_COOLDOWN_MS = 10_000; // 10s
const ACCESS_CACHE_TTL_MS = 60_000; // 60s
const ACCESS_CACHE_MAX_ENTRIES = 500;
const UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export type AiAuthErrorCode =
  | 'missing-token'
  | 'invalid-token'
  | 'expired'
  | 'anonymous'
  | 'unverified-email';

export class AiAuthError extends Error {
  readonly code: AiAuthErrorCode;
  readonly status: number;

  constructor(code: AiAuthErrorCode, message: string, status = 401) {
    super(message);
    this.name = 'AiAuthError';
    this.code = code;
    this.status = status;
  }
}

export class AiAccessCheckUnavailableError extends Error {
  constructor(message = 'Не удалось проверить права доступа. Повторите попытку чуть позже.') {
    super(message);
    this.name = 'AiAccessCheckUnavailableError';
  }
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAnonymous: boolean;
  expiresAtSec: number;
}

export interface AiAccessDecision {
  allowed: boolean;
  isAdmin: boolean;
  reason: 'admin' | 'open-mode' | 'allowlisted' | 'restricted';
}

export interface QuotaCheckResult {
  allowed: boolean;
  limit: number;
  used: number;
  remaining: number;
  resetAtIso: string;
}

export function parseDailyLimit(
  raw: string | undefined,
  fallback: number,
  min = 1,
  max = 10_000
): number {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function extractBearerToken(authHeader: unknown): string | null {
  if (typeof authHeader !== 'string') return null;
  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
  const token = trimmed.slice(7).trim();
  if (!token || token.length > 8192) return null;
  return token;
}

function base64UrlToBuffer(segment: string): Buffer | null {
  if (!segment || !/^[A-Za-z0-9\-_]+$/.test(segment)) return null;
  const padLen = (4 - (segment.length % 4)) % 4;
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

export function decodeJwtParts(token: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signedData: string;
  signature: Buffer;
} | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const headerBuf = base64UrlToBuffer(headerB64);
  const payloadBuf = base64UrlToBuffer(payloadB64);
  const signature = base64UrlToBuffer(sigB64);
  if (!headerBuf || !payloadBuf || !signature || signature.length === 0) return null;

  try {
    const header = JSON.parse(headerBuf.toString('utf8')) as unknown;
    const payload = JSON.parse(payloadBuf.toString('utf8')) as unknown;
    if (
      !header ||
      typeof header !== 'object' ||
      Array.isArray(header) ||
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload)
    ) {
      return null;
    }
    return {
      header: header as Record<string, unknown>,
      payload: payload as Record<string, unknown>,
      signedData: `${headerB64}.${payloadB64}`,
      signature,
    };
  } catch {
    return null;
  }
}

export function parseCacheControlMaxAgeMs(
  headerValue: string | null | undefined,
  defaultMs = DEFAULT_CERT_CACHE_MS
): number {
  if (!headerValue) return defaultMs;
  const match = /max-age=(\d+)/i.exec(headerValue);
  if (!match) return defaultMs;
  const sec = Number.parseInt(match[1], 10);
  if (!Number.isFinite(sec) || sec <= 0) return defaultMs;
  return Math.min(MAX_CERT_CACHE_MS, Math.max(MIN_CERT_CACHE_MS, sec * 1000));
}

export function createGoogleCertProvider(
  fetchImpl: typeof fetch = fetch
): (options?: { forceRefresh?: boolean }) => Promise<Record<string, string>> {
  let cachedCerts: Record<string, string> | null = null;
  let expiresAtMs = 0;
  let lastFetchMs = 0;

  return async (options) => {
    const now = Date.now();
    const force = Boolean(options?.forceRefresh);
    if (cachedCerts && !force && now < expiresAtMs) {
      return cachedCerts;
    }
    if (cachedCerts && force && now - lastFetchMs < CERT_FORCE_REFRESH_COOLDOWN_MS) {
      return cachedCerts;
    }
    lastFetchMs = now;
    const res = await fetchImpl(GOOGLE_SECURE_TOKEN_CERTS_URL, {
      method: 'GET',
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      if (cachedCerts && now < expiresAtMs + MIN_CERT_CACHE_MS) {
        return cachedCerts;
      }
      throw new AiAccessCheckUnavailableError(
        'Не удалось загрузить сертификаты проверки входа Google.'
      );
    }
    const json = (await res.json()) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [kid, pem] of Object.entries(json || {})) {
      if (typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
        clean[kid] = pem;
      }
    }
    if (Object.keys(clean).length === 0) {
      throw new AiAccessCheckUnavailableError(
        'Получен пустой список сертификатов проверки входа Google.'
      );
    }
    cachedCerts = clean;
    expiresAtMs = now + parseCacheControlMaxAgeMs(res.headers.get('cache-control'));
    return clean;
  };
}

export async function verifyFirebaseIdToken(
  token: string,
  options: {
    projectId: string;
    nowMs?: number;
    getCerts: (opts?: { forceRefresh?: boolean }) => Promise<Record<string, string>>;
  }
): Promise<VerifiedFirebaseIdentity> {
  const parts = decodeJwtParts(token);
  if (!parts) {
    throw new AiAuthError('invalid-token', 'Некорректный токен авторизации.');
  }

  const { header, payload, signedData, signature } = parts;
  if (header.alg !== 'RS256') {
    throw new AiAuthError('invalid-token', 'Неподдерживаемый алгоритм токена авторизации.');
  }
  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  if (!kid) {
    throw new AiAuthError('invalid-token', 'В токене отсутствует идентификатор ключа.');
  }

  let certs = await options.getCerts({ forceRefresh: false });
  let certPem = certs[kid];
  if (!certPem) {
    certs = await options.getCerts({ forceRefresh: true });
    certPem = certs[kid];
  }
  if (!certPem) {
    throw new AiAuthError('invalid-token', 'Подпись токена не может быть проверена.');
  }

  let validSignature = false;
  try {
    validSignature = crypto.verify(
      'RSA-SHA256',
      Buffer.from(signedData, 'utf8'),
      certPem,
      signature
    );
  } catch {
    validSignature = false;
  }
  if (!validSignature) {
    throw new AiAuthError('invalid-token', 'Недействительная подпись токена авторизации.');
  }

  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  const expectedIss = `https://securetoken.google.com/${options.projectId}`;
  if (payload.iss !== expectedIss || payload.aud !== options.projectId) {
    throw new AiAuthError('invalid-token', 'Токен выдан для другого проекта.');
  }

  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : iat;
  if (!Number.isFinite(exp) || exp <= nowSec) {
    throw new AiAuthError('expired', 'Срок действия входа истёк. Обновите страницу или войдите снова.');
  }
  if (!Number.isFinite(iat) || iat > nowSec + 60) {
    throw new AiAuthError('invalid-token', 'Некорректная метка времени токена.');
  }
  if (!Number.isFinite(authTime) || authTime > nowSec + 60) {
    throw new AiAuthError('invalid-token', 'Некорректная метка времени входа.');
  }

  const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!uid || !UID_REGEX.test(uid)) {
    throw new AiAuthError('invalid-token', 'Некорректный идентификатор пользователя.');
  }

  const firebaseClaim =
    payload.firebase && typeof payload.firebase === 'object' && !Array.isArray(payload.firebase)
      ? (payload.firebase as Record<string, unknown>)
      : null;
  const signInProvider =
    typeof firebaseClaim?.sign_in_provider === 'string'
      ? firebaseClaim.sign_in_provider
      : '';
  const isAnonymous = signInProvider === 'anonymous';
  if (isAnonymous) {
    throw new AiAuthError(
      'anonymous',
      'Функции Gemini доступны только после входа через подтверждённый аккаунт Google.',
      403
    );
  }

  const emailVerified = payload.email_verified === true;
  const rawEmail = typeof payload.email === 'string' ? payload.email : '';
  const email = normalizeCreatorEmail(rawEmail);
  if (!emailVerified || !isValidCreatorEmail(email)) {
    throw new AiAuthError(
      'unverified-email',
      'Для использования Gemini нужен подтверждённый email аккаунта Google.',
      403
    );
  }

  return {
    uid,
    email,
    emailVerified,
    isAnonymous,
    expiresAtSec: exp,
  };
}

interface FirestoreRestDoc {
  fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
}

async function fetchFirestoreDoc(
  config: ResolvedFirebaseConfig,
  idToken: string,
  docPathSegments: string[],
  fetchImpl: typeof fetch
): Promise<{ exists: boolean; doc: FirestoreRestDoc | null }> {
  const dbId = config.firestoreDatabaseId || '(default)';
  const encodedPath = docPathSegments.map((s) => encodeURIComponent(s)).join('/');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${encodedPath}`;

  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${idToken}` },
    signal: AbortSignal.timeout(5000),
  });

  if (res.status === 404 || res.status === 403) {
    return { exists: false, doc: null };
  }
  if (!res.ok) {
    throw new AiAccessCheckUnavailableError(
      'Не удалось проверить белый список в базе данных. Повторите попытку чуть позже.'
    );
  }
  const doc = (await res.json()) as FirestoreRestDoc;
  return { exists: true, doc };
}

export function createAiAccessChecker(options?: {
  fetchImpl?: typeof fetch;
  cacheTtlMs?: number;
  now?: () => number;
}) {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const cacheTtlMs = options?.cacheTtlMs ?? ACCESS_CACHE_TTL_MS;
  const nowFn = options?.now ?? (() => Date.now());
  const cache = new Map<string, { decision: AiAccessDecision; expiresAtMs: number }>();

  const pruneCache = (now: number) => {
    if (cache.size <= ACCESS_CACHE_MAX_ENTRIES) return;
    for (const [k, entry] of cache.entries()) {
      if (now >= entry.expiresAtMs) cache.delete(k);
    }
    if (cache.size > ACCESS_CACHE_MAX_ENTRIES) {
      const oldestKeys = Array.from(cache.keys()).slice(0, cache.size - ACCESS_CACHE_MAX_ENTRIES);
      for (const k of oldestKeys) cache.delete(k);
    }
  };

  return async (
    identity: VerifiedFirebaseIdentity,
    config: ResolvedFirebaseConfig,
    idToken: string
  ): Promise<AiAccessDecision> => {
    const now = nowFn();
    const cacheKey = `${config.projectId}|${config.firestoreDatabaseId || '(default)'}|${identity.uid}|${identity.email}`;
    const cached = cache.get(cacheKey);
    if (cached && now < cached.expiresAtMs) {
      return cached.decision;
    }

    const remember = (decision: AiAccessDecision): AiAccessDecision => {
      cache.set(cacheKey, { decision, expiresAtMs: now + cacheTtlMs });
      pruneCache(now);
      return decision;
    };

    // 1. Admin check (/admins/{uid}) — matches firestore.rules exists + optional active=false safety
    const adminDoc = await fetchFirestoreDoc(
      config,
      idToken,
      ['admins', identity.uid],
      fetchImpl
    );
    if (adminDoc.exists && adminDoc.doc?.fields?.active?.booleanValue !== false) {
      return remember({ allowed: true, isAdmin: true, reason: 'admin' });
    }

    // 2. Global access mode (/appConfig/access) — fail-closed default is 'allowlist'
    const configDoc = await fetchFirestoreDoc(
      config,
      idToken,
      ['appConfig', 'access'],
      fetchImpl
    );
    const creationMode = configDoc.doc?.fields?.creationMode?.stringValue;
    if (configDoc.exists && creationMode === 'open') {
      return remember({ allowed: true, isAdmin: false, reason: 'open-mode' });
    }

    // 3. Creator allowlist check (/allowedCreators/{email})
    const allowDoc = await fetchFirestoreDoc(
      config,
      idToken,
      ['allowedCreators', identity.email],
      fetchImpl
    );
    if (allowDoc.exists && allowDoc.doc?.fields?.enabled?.booleanValue === true) {
      return remember({ allowed: true, isAdmin: false, reason: 'allowlisted' });
    }

    return remember({ allowed: false, isAdmin: false, reason: 'restricted' });
  };
}

export interface DailyQuotaTrackerOptions {
  maxEntries?: number;
  persistFilePath?: string | null;
  baseDir?: string;
}

function resolveConfinedQuotaPath(
  rawPath: string | null | undefined,
  baseDir?: string
): string | null {
  if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) return null;
  const resolvedBase = path.resolve(baseDir || process.cwd());
  const candidate = path.resolve(resolvedBase, rawPath.trim());
  if (!candidate.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return candidate;
}

export class DailyQuotaTracker {
  private readonly buckets = new Map<string, { dayKey: string; count: number }>();
  private readonly maxEntries: number;
  private readonly persistPath: string | null;

  constructor(maxEntriesOrOptions: number | DailyQuotaTrackerOptions = 5000) {
    if (typeof maxEntriesOrOptions === 'number') {
      this.maxEntries = maxEntriesOrOptions;
      this.persistPath = null;
    } else {
      this.maxEntries = maxEntriesOrOptions.maxEntries ?? 5000;
      this.persistPath = resolveConfinedQuotaPath(
        maxEntriesOrOptions.persistFilePath,
        maxEntriesOrOptions.baseDir
      );
    }
    this.loadFromDisk();
  }

  private getDayInfo(nowMs: number): { dayKey: string; resetAtIso: string } {
    const d = new Date(nowMs);
    const dayKey = d.toISOString().slice(0, 10);
    const nextUtcMidnight = Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate() + 1,
      0,
      0,
      0,
      0
    );
    return { dayKey, resetAtIso: new Date(nextUtcMidnight).toISOString() };
  }

  private loadFromDisk(nowMs = Date.now()): void {
    if (!this.persistPath) return;
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8')) as unknown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const currentDayKey = this.getDayInfo(nowMs).dayKey;
      const entries = Object.entries(raw as Record<string, unknown>);
      for (const [uid, value] of entries) {
        if (!UID_REGEX.test(uid)) continue;
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const rec = value as { dayKey?: unknown; count?: unknown };
        if (rec.dayKey !== currentDayKey) continue;
        if (typeof rec.count !== 'number' || !Number.isFinite(rec.count) || rec.count < 1) {
          continue;
        }
        this.buckets.set(uid, {
          dayKey: currentDayKey,
          count: Math.min(100_000, Math.floor(rec.count)),
        });
      }
    } catch {
      // Gracefully continue with empty in-memory quota state
    }
  }

  private saveToDisk(): void {
    if (!this.persistPath) return;
    try {
      const dir = path.dirname(this.persistPath);
      fs.mkdirSync(dir, { recursive: true });
      const payload: Record<string, { dayKey: string; count: number }> = {};
      for (const [uid, val] of this.buckets.entries()) {
        payload[uid] = val;
      }
      const tmpPath = `${this.persistPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmpPath, this.persistPath);
    } catch {
      // Gracefully fall back to in-memory tracking on read-only filesystems
    }
  }

  private prune(currentDayKey: string): void {
    if (this.buckets.size <= this.maxEntries) return;
    for (const [k, v] of this.buckets.entries()) {
      if (v.dayKey !== currentDayKey) this.buckets.delete(k);
    }
    if (this.buckets.size > this.maxEntries) {
      const drop = Array.from(this.buckets.keys()).slice(0, this.buckets.size - this.maxEntries);
      for (const k of drop) this.buckets.delete(k);
    }
  }

  peek(uid: string, limit: number, nowMs = Date.now()): QuotaCheckResult {
    const { dayKey, resetAtIso } = this.getDayInfo(nowMs);
    const entry = this.buckets.get(uid);
    const used = entry && entry.dayKey === dayKey ? entry.count : 0;
    const remaining = Math.max(0, limit - used);
    return { allowed: used < limit, limit, used, remaining, resetAtIso };
  }

  consume(uid: string, limit: number, nowMs = Date.now()): QuotaCheckResult {
    const { dayKey, resetAtIso } = this.getDayInfo(nowMs);
    const entry = this.buckets.get(uid);
    const prev = entry && entry.dayKey === dayKey ? entry.count : 0;
    if (prev >= limit) {
      return { allowed: false, limit, used: prev, remaining: 0, resetAtIso };
    }
    const used = prev + 1;
    this.buckets.set(uid, { dayKey, count: used });
    this.prune(dayKey);
    this.saveToDisk();
    return {
      allowed: true,
      limit,
      used,
      remaining: Math.max(0, limit - used),
      resetAtIso,
    };
  }
}

export function loadServerFirebaseConfig(
  env: Record<string, string | undefined>,
  baseDir: string
): ResolvedFirebaseConfig | null {
  let fileFallback: FirebaseFileConfigLike | null = null;
  const resolvedBase = path.resolve(baseDir);
  const candidatePath = path.resolve(resolvedBase, 'firebase-applet-config.json');
  if (candidatePath.startsWith(resolvedBase + path.sep) && fs.existsSync(candidatePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidatePath, 'utf8')) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        fileFallback = parsed as FirebaseFileConfigLike;
      }
    } catch {
      fileFallback = null;
    }
  }

  return resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: env.VITE_FIREBASE_API_KEY,
      VITE_FIREBASE_AUTH_DOMAIN: env.VITE_FIREBASE_AUTH_DOMAIN,
      VITE_FIREBASE_PROJECT_ID: env.VITE_FIREBASE_PROJECT_ID,
      VITE_FIREBASE_STORAGE_BUCKET: env.VITE_FIREBASE_STORAGE_BUCKET,
      VITE_FIREBASE_MESSAGING_SENDER_ID: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      VITE_FIREBASE_APP_ID: env.VITE_FIREBASE_APP_ID,
      VITE_FIREBASE_MEASUREMENT_ID: env.VITE_FIREBASE_MEASUREMENT_ID,
      VITE_FIREBASE_FIRESTORE_DATABASE_ID: env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
    },
    fileFallback
  );
}
