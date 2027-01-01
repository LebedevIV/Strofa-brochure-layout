import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  AiAccessCheckUnavailableError,
  AiAuthError,
  DailyQuotaTracker,
  createAiAccessChecker,
  extractBearerToken,
  parseCacheControlMaxAgeMs,
  parseDailyLimit,
  verifyFirebaseIdToken,
} from './aiServerGuard.ts';
import type { ResolvedFirebaseConfig } from './firebaseConfig.ts';

function generateTestRsaKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKey, privateKey };
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function signTestJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKeyPem: string
): string {
  const h = toBase64Url(JSON.stringify(header));
  const p = toBase64Url(JSON.stringify(payload));
  const data = `${h}.${p}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(data, 'utf8'), privateKeyPem);
  return `${data}.${toBase64Url(sig)}`;
}

const TEST_CONFIG: ResolvedFirebaseConfig = {
  apiKey: 'AIzaTestKeyForUnitTestsOnly00000',
  authDomain: 'strofa-test.firebaseapp.com',
  projectId: 'strofa-test',
  firestoreDatabaseId: 'ai-studio-test-db',
  source: 'env',
};

test('extractBearerToken extracts clean Bearer token and rejects malformed headers', () => {
  assert.equal(extractBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(extractBearerToken('bearer   tok_123  '), 'tok_123');
  assert.equal(extractBearerToken('Basic abc'), null);
  assert.equal(extractBearerToken('Bearer '), null);
  assert.equal(extractBearerToken(undefined), null);
});

test('parseDailyLimit and parseCacheControlMaxAgeMs clamp safely', () => {
  assert.equal(parseDailyLimit(undefined, 30), 30);
  assert.equal(parseDailyLimit('50', 30), 50);
  assert.equal(parseDailyLimit('0', 30, 1, 100), 1);
  assert.equal(parseDailyLimit('999999', 30, 1, 500), 500);
  assert.equal(parseDailyLimit('abc', 30), 30);

  assert.equal(parseCacheControlMaxAgeMs('public, max-age=3600'), 3_600_000);
  assert.equal(parseCacheControlMaxAgeMs('max-age=10'), 5 * 60 * 1000);
  assert.equal(parseCacheControlMaxAgeMs('max-age=999999'), 6 * 60 * 60 * 1000);
  assert.equal(parseCacheControlMaxAgeMs(null, 12345), 12345);
});

test('verifyFirebaseIdToken validates RS256 Google token and refreshes certs on kid rotation', async () => {
  const kp1 = generateTestRsaKeypair();
  const kp2 = generateTestRsaKeypair();
  const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
  const nowSec = Math.floor(nowMs / 1000);

  let refreshCount = 0;
  const getCerts = async (opts?: { forceRefresh?: boolean }): Promise<Record<string, string>> => {
    if (opts?.forceRefresh) {
      refreshCount += 1;
      return { kid2: kp2.publicKey };
    }
    return { kid1: kp1.publicKey };
  };

  const token = signTestJwt(
    { alg: 'RS256', kid: 'kid2' },
    {
      iss: 'https://securetoken.google.com/strofa-test',
      aud: 'strofa-test',
      sub: 'user_abc_123',
      email: 'Poet@Example.ORG',
      email_verified: true,
      iat: nowSec - 60,
      auth_time: nowSec - 120,
      exp: nowSec + 3600,
      firebase: { sign_in_provider: 'google.com' },
    },
    kp2.privateKey
  );

  const identity = await verifyFirebaseIdToken(token, {
    projectId: 'strofa-test',
    nowMs,
    getCerts,
  });

  assert.equal(refreshCount, 1);
  assert.equal(identity.uid, 'user_abc_123');
  assert.equal(identity.email, 'poet@example.org');
  assert.equal(identity.emailVerified, true);
  assert.equal(identity.isAnonymous, false);
});

test('verifyFirebaseIdToken rejects expired, wrong-aud, HS256, anonymous, and unverified tokens', async () => {
  const kp = generateTestRsaKeypair();
  const otherKp = generateTestRsaKeypair();
  const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
  const nowSec = Math.floor(nowMs / 1000);
  const getCerts = async () => ({ k1: kp.publicKey });

  const basePayload = {
    iss: 'https://securetoken.google.com/strofa-test',
    aud: 'strofa-test',
    sub: 'user_1',
    email: 'poet@example.org',
    email_verified: true,
    iat: nowSec - 30,
    exp: nowSec + 600,
    firebase: { sign_in_provider: 'google.com' },
  };

  // Expired
  await assert.rejects(
    verifyFirebaseIdToken(
      signTestJwt({ alg: 'RS256', kid: 'k1' }, { ...basePayload, exp: nowSec - 1 }, kp.privateKey),
      { projectId: 'strofa-test', nowMs, getCerts }
    ),
    (err: unknown) => err instanceof AiAuthError && err.code === 'expired'
  );

  // Wrong signature
  await assert.rejects(
    verifyFirebaseIdToken(
      signTestJwt({ alg: 'RS256', kid: 'k1' }, basePayload, otherKp.privateKey),
      { projectId: 'strofa-test', nowMs, getCerts }
    ),
    (err: unknown) => err instanceof AiAuthError && err.code === 'invalid-token'
  );

  // Wrong audience
  await assert.rejects(
    verifyFirebaseIdToken(
      signTestJwt({ alg: 'RS256', kid: 'k1' }, { ...basePayload, aud: 'other-project' }, kp.privateKey),
      { projectId: 'strofa-test', nowMs, getCerts }
    ),
    (err: unknown) => err instanceof AiAuthError && err.code === 'invalid-token'
  );

  // Algorithm downgrade (HS256)
  await assert.rejects(
    verifyFirebaseIdToken(
      signTestJwt({ alg: 'HS256', kid: 'k1' }, basePayload, kp.privateKey),
      { projectId: 'strofa-test', nowMs, getCerts }
    ),
    (err: unknown) => err instanceof AiAuthError && err.code === 'invalid-token'
  );

  // Anonymous guest
  await assert.rejects(
    verifyFirebaseIdToken(
      signTestJwt(
        { alg: 'RS256', kid: 'k1' },
        { ...basePayload, firebase: { sign_in_provider: 'anonymous' } },
        kp.privateKey
      ),
      { projectId: 'strofa-test', nowMs, getCerts }
    ),
    (err: unknown) => err instanceof AiAuthError && err.code === 'anonymous' && err.status === 403
  );

  // Unverified email
  await assert.rejects(
    verifyFirebaseIdToken(
      signTestJwt(
        { alg: 'RS256', kid: 'k1' },
        { ...basePayload, email_verified: false },
        kp.privateKey
      ),
      { projectId: 'strofa-test', nowMs, getCerts }
    ),
    (err: unknown) => err instanceof AiAuthError && err.code === 'unverified-email' && err.status === 403
  );
});

test('createAiAccessChecker enforces admin, open-mode, allowlist, restriction, caching, and fail-closed on errors', async () => {
  const identity = {
    uid: 'uid_42',
    email: 'poet@example.org',
    emailVerified: true,
    isAnonymous: false,
    expiresAtSec: 9999999999,
  };

  let calls = 0;
  let nowMs = 1_000_000;
  let responder: (url: string) => Response = () => new Response('', { status: 404 });

  const checker = createAiAccessChecker({
    cacheTtlMs: 60_000,
    now: () => nowMs,
    fetchImpl: async (input) => {
      calls += 1;
      return responder(String(input));
    },
  });

  // 1. Restricted by default (fail-closed)
  const d1 = await checker(identity, TEST_CONFIG, 'tok');
  assert.deepEqual(d1, { allowed: false, isAdmin: false, reason: 'restricted' });
  assert.equal(calls, 3);
  // Cached hit
  const d1Cached = await checker(identity, TEST_CONFIG, 'tok');
  assert.deepEqual(d1Cached, d1);
  assert.equal(calls, 3);

  // 2. Allowlisted after cache expires
  nowMs += 61_000;
  responder = (url) => {
    if (url.includes('/allowedCreators/poet%40example.org')) {
      return new Response(
        JSON.stringify({ fields: { enabled: { booleanValue: true } } }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  };
  const d2 = await checker(identity, TEST_CONFIG, 'tok');
  assert.deepEqual(d2, { allowed: true, isAdmin: false, reason: 'allowlisted' });

  // 3. Open mode
  nowMs += 61_000;
  responder = (url) => {
    if (url.includes('/appConfig/access')) {
      return new Response(
        JSON.stringify({ fields: { creationMode: { stringValue: 'open' } } }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  };
  const d3 = await checker(identity, TEST_CONFIG, 'tok');
  assert.deepEqual(d3, { allowed: true, isAdmin: false, reason: 'open-mode' });

  // 4. Admin
  nowMs += 61_000;
  responder = (url) => {
    if (url.includes('/admins/uid_42')) {
      return new Response(
        JSON.stringify({ fields: { active: { booleanValue: true } } }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  };
  const d4 = await checker(identity, TEST_CONFIG, 'tok');
  assert.deepEqual(d4, { allowed: true, isAdmin: true, reason: 'admin' });

  // 5. Upstream 500 fails closed
  nowMs += 61_000;
  responder = () => new Response('boom', { status: 500 });
  await assert.rejects(
    checker(identity, TEST_CONFIG, 'tok'),
    (err: unknown) => err instanceof AiAccessCheckUnavailableError
  );
});

test('DailyQuotaTracker enforces per-user daily limit and resets at UTC midnight', () => {
  const tracker = new DailyQuotaTracker(10);
  const day1 = Date.UTC(2026, 5, 1, 23, 55, 0);
  const day2 = Date.UTC(2026, 5, 2, 0, 5, 0);

  const q1 = tracker.consume('u1', 2, day1);
  assert.equal(q1.allowed, true);
  assert.equal(q1.used, 1);
  assert.equal(q1.remaining, 1);

  const q2 = tracker.consume('u1', 2, day1);
  assert.equal(q2.allowed, true);
  assert.equal(q2.used, 2);
  assert.equal(q2.remaining, 0);

  const q3 = tracker.consume('u1', 2, day1);
  assert.equal(q3.allowed, false);
  assert.equal(q3.remaining, 0);

  // Separate user has independent quota
  assert.equal(tracker.consume('u2', 2, day1).allowed, true);

  // Resets cleanly next UTC day
  const qNext = tracker.consume('u1', 2, day2);
  assert.equal(qNext.allowed, true);
  assert.equal(qNext.used, 1);
  assert.equal(qNext.remaining, 1);
});

test('DailyQuotaTracker persists counters across restarts inside baseDir and rejects traversal paths', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'strofa-quota-test-'));
  try {
    const nowMs = Date.now();
    const t1 = new DailyQuotaTracker({
      persistFilePath: '.data/quota.json',
      baseDir: tmpDir,
    });
    assert.equal(t1.consume('alice', 2, nowMs).used, 1);

    // Reload fresh instance — should preserve count for the same UTC day
    const t2 = new DailyQuotaTracker({
      persistFilePath: '.data/quota.json',
      baseDir: tmpDir,
    });
    assert.equal(t2.peek('alice', 2, nowMs).used, 1);
    assert.equal(t2.consume('alice', 2, nowMs).used, 2);
    assert.equal(t2.consume('alice', 2, nowMs).allowed, false);

    // Path traversal outside baseDir must be ignored safely
    const escapedPath = path.join(tmpDir, '..', 'should-not-exist-quota.json');
    const tEscape = new DailyQuotaTracker({
      persistFilePath: '../should-not-exist-quota.json',
      baseDir: tmpDir,
    });
    tEscape.consume('bob', 5, nowMs);
    assert.equal(fs.existsSync(escapedPath), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

