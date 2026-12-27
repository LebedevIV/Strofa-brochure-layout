import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInviteFragmentHash,
  buildInviteUrl,
  buildPublicViewFragmentHash,
  buildPublicViewUrl,
  canEditLayoutSettings,
  canEditPageDesign,
  canEditPageText,
  canManageProjectSharing,
  computeExpiresAtMs,
  formatManualCode,
  generateInviteLinkKey,
  generateManualOneTimeCode,
  generatePublicViewKey,
  isInviteActive,
  isValidInviteKeyFormat,
  normalizeInviteKey,
  parseInviteFromHashOrSearch,
  parseInviteFromUserInput,
  parsePublicViewFromHash,
  roleRank,
} from './collabRoles';
import { buildLocalQrMatrix } from './qrSvg';

test('CSPRNG invite link keys and short manual codes have expected entropy and format', () => {
  const links = new Set<string>();
  const codes = new Set<string>();
  for (let i = 0; i < 64; i += 1) {
    const lk = generateInviteLinkKey();
    assert.match(lk, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{26}$/);
    assert.equal(isValidInviteKeyFormat(lk), true);
    links.add(lk);

    const mc = generateManualOneTimeCode();
    assert.match(mc, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
    assert.equal(formatManualCode(mc), `${mc.slice(0, 5)}-${mc.slice(5)}`);
    assert.equal(normalizeInviteKey(formatManualCode(mc)), mc);
    codes.add(mc);
  }
  assert.equal(links.size, 64);
  assert.equal(codes.size, 64);
  assert.equal(isValidInviteKeyFormat('short'), false);
  assert.equal(isValidInviteKeyFormat('bad/key!'), false);
});

test('role permission matrix strictly separates viewer, editor, typesetter, and owner', () => {
  assert.equal(canEditPageText('viewer'), false);
  assert.equal(canEditPageDesign('viewer'), false);
  assert.equal(canEditLayoutSettings('viewer'), false);
  assert.equal(canManageProjectSharing('viewer'), false);

  assert.equal(canEditPageText('editor'), true);
  assert.equal(canEditPageDesign('editor'), false);
  assert.equal(canEditLayoutSettings('editor'), false);
  assert.equal(canManageProjectSharing('editor'), false);

  assert.equal(canEditPageText('typesetter'), true);
  assert.equal(canEditPageDesign('typesetter'), true);
  assert.equal(canEditLayoutSettings('typesetter'), true);
  assert.equal(canManageProjectSharing('typesetter'), false);

  assert.equal(canEditPageText('owner'), true);
  assert.equal(canEditPageDesign('owner'), true);
  assert.equal(canEditLayoutSettings('owner'), true);
  assert.equal(canManageProjectSharing('owner'), true);

  assert.ok(roleRank('viewer') < roleRank('editor'));
  assert.ok(roleRank('editor') < roleRank('typesetter'));
  assert.ok(roleRank('typesetter') < roleRank('owner'));
});

test('fragment-based invite URLs keep secret out of query string and parse legacy/pasted links', () => {
  const pid = 'chapbook_abc123_0123456789abcdef';
  const key = generateInviteLinkKey();
  const hash = buildInviteFragmentHash(pid, key);
  assert.equal(hash.startsWith('#join?project='), true);
  assert.equal(hash.includes(`&key=${key}`), true);

  const url = buildInviteUrl(pid, key, {
    origin: 'https://strofa.example',
    pathname: '/app/',
  });
  assert.equal(url, `https://strofa.example/app/#join?project=${pid}&key=${key}`);
  assert.equal(url.includes('?project='), true);
  assert.ok(url.indexOf('#') < url.indexOf('?'), 'secret must live strictly inside #fragment');

  const parsedHash = parseInviteFromHashOrSearch(hash, '');
  assert.deepEqual(parsedHash, { projectId: pid, key, source: 'hash' });

  const parsedLegacy = parseInviteFromHashOrSearch('', `?project=${pid}&code=k7m9p-x3r2w`);
  assert.deepEqual(parsedLegacy, { projectId: pid, key: 'K7M9PX3R2W', source: 'search' });

  const parsedPaste = parseInviteFromUserInput(url);
  assert.deepEqual(parsedPaste, { projectId: pid, key, source: 'hash' });
  assert.equal(parseInviteFromUserInput('not-a-link'), null);
});

test('isInviteActive enforces enabled, expiresAtMs, and maxUses boundaries', () => {
  const now = 1_000_000;
  assert.deepEqual(
    isInviteActive({ enabled: true, maxUses: 0, usedCount: 999, expiresAtMs: null }, now),
    { active: true }
  );
  assert.deepEqual(
    isInviteActive({ enabled: false, maxUses: 0, usedCount: 0, expiresAtMs: null }, now),
    { active: false, reason: 'disabled' }
  );
  assert.deepEqual(
    isInviteActive({ enabled: true, maxUses: 1, usedCount: 1, expiresAtMs: now + 5000 }, now),
    { active: false, reason: 'exhausted' }
  );
  assert.deepEqual(
    isInviteActive({ enabled: true, maxUses: 1, usedCount: 0, expiresAtMs: now }, now),
    { active: false, reason: 'expired' }
  );
  assert.equal(computeExpiresAtMs('1h', now), now + 3_600_000);
  assert.equal(computeExpiresAtMs('24h', now), now + 86_400_000);
  assert.equal(computeExpiresAtMs('never', now), null);
});

test('buildLocalQrMatrix generates non-empty deterministic SVG path entirely locally', () => {
  const url = buildInviteUrl('chapbook_test_1', generateInviteLinkKey(), {
    origin: 'https://strofa.example',
    pathname: '/',
  });
  const qr = buildLocalQrMatrix(url);
  assert.ok(qr.moduleCount >= 21);
  assert.ok(qr.pathData.startsWith('M'));
  assert.ok(qr.pathData.length > 200);
  assert.deepEqual(buildLocalQrMatrix(url), qr);
});

test('public read-only snapshot keys use 130-bit CSPRNG entropy and #view fragment parsing', () => {
  const keys = new Set<string>();
  for (let i = 0; i < 32; i += 1) {
    const k = generatePublicViewKey();
    assert.match(k, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{26}$/);
    keys.add(k);
  }
  assert.equal(keys.size, 32);

  const sampleKey = generatePublicViewKey();
  const hash = buildPublicViewFragmentHash(sampleKey);
  assert.equal(hash, `#view?key=${sampleKey}`);
  const fullUrl = buildPublicViewUrl(sampleKey, {
    origin: 'https://strofa.example',
    pathname: '/studio/',
  });
  assert.equal(fullUrl, `https://strofa.example/studio/#view?key=${sampleKey}`);
  assert.ok(fullUrl.indexOf('#') < fullUrl.indexOf('?'), 'public view key must live inside #fragment');
  assert.equal(parsePublicViewFromHash(hash), sampleKey);
  assert.equal(parsePublicViewFromHash('#view?key=short'), '');
  assert.equal(parsePublicViewFromHash('#join?project=p1&key=' + sampleKey), '');
  assert.equal(parsePublicViewFromHash('#help-cloud-snapshots'), '');
});
