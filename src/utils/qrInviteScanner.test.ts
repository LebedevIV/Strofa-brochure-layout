import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_QR_PAYLOAD_LENGTH, parseScannedQrInvite } from './qrInviteScanner.ts';

test('parseScannedQrInvite accepts valid Strofa #join and query invite links', () => {
  const hashRes = parseScannedQrInvite(
    'https://lebedeviv.github.io/Strofa-brochure-layout/#join?project=proj_abc_123&key=AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(hashRes.ok, true);
  if (hashRes.ok) {
    assert.equal(hashRes.projectId, 'proj_abc_123');
    assert.equal(hashRes.key, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  }

  const queryRes = parseScannedQrInvite('https://example.com/?project=book-42&code=ABCDE-FGHIJ');
  assert.equal(queryRes.ok, true);
  if (queryRes.ok) {
    assert.equal(queryRes.projectId, 'book-42');
    assert.equal(queryRes.key, 'ABCDEFGHIJ');
  }
});

test('parseScannedQrInvite rejects empty, phishing, malformed, and oversized QR payloads', () => {
  assert.equal(parseScannedQrInvite('   ').ok, false);
  assert.equal(parseScannedQrInvite('https://evil.example/login').ok, false);
  assert.equal(parseScannedQrInvite('javascript:alert(1)').ok, false);
  assert.equal(
    parseScannedQrInvite('https://example.com/#join?project=../etc/passwd&key=AbCdEfGhIj').ok,
    false
  );
  assert.equal(
    parseScannedQrInvite('https://example.com/#join?project=valid_id&key=ab!').ok,
    false
  );
  assert.equal(parseScannedQrInvite('x'.repeat(MAX_QR_PAYLOAD_LENGTH + 1)).ok, false);
});
