import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canDeleteChatMessage,
  formatChatRoleLabel,
  formatRecipientNames,
  generateChatMessageId,
  isMessageAddressedToUser,
  MAX_CHAT_MESSAGE_LENGTH,
  MAX_CHAT_RECIPIENTS,
  normalizeChatPageRef,
  sanitizeChatMessageText,
  sanitizeRecipientUids,
  sortChatMessagesChronological,
  validateChatDraft,
  type ProjectChatMessage,
} from './projectChat.ts';

test('validateChatDraft trims text, rejects empty and overlong messages', () => {
  assert.equal(validateChatDraft('   \n\t  ').ok, false);
  const ok = validateChatDraft('  Проверьте строфу на стр. 5\r\nСпасибо!  ');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.text, 'Проверьте строфу на стр. 5\nСпасибо!');
  }
  const tooLong = validateChatDraft('а'.repeat(MAX_CHAT_MESSAGE_LENGTH + 1));
  assert.equal(tooLong.ok, false);
  assert.equal(sanitizeChatMessageText('x'.repeat(MAX_CHAT_MESSAGE_LENGTH + 50)).length, MAX_CHAT_MESSAGE_LENGTH);
});

test('normalizeChatPageRef validates bounds cleanly', () => {
  assert.equal(normalizeChatPageRef(5, 40), 5);
  assert.equal(normalizeChatPageRef(0, 40), undefined);
  assert.equal(normalizeChatPageRef(41, 40), undefined);
  assert.equal(normalizeChatPageRef(Number.NaN, 40), undefined);
  assert.equal(normalizeChatPageRef(4.6, 40), 5);
});

test('sortChatMessagesChronological sorts ascending with deterministic ID tiebreak', () => {
  const mk = (id: string, createdAtMs: number): ProjectChatMessage => ({
    id,
    authorUid: 'u1',
    authorName: 'Автор',
    authorRole: 'owner',
    isAdminAuthor: false,
    authorColor: '#C85A32',
    text: id,
    createdAtMs,
  });
  const sorted = sortChatMessagesChronological([mk('msg_b', 200), mk('msg_c', 100), mk('msg_a', 200)]);
  assert.deepEqual(
    sorted.map((m) => m.id),
    ['msg_c', 'msg_a', 'msg_b']
  );
});

test('canDeleteChatMessage allows author, project owner, and admin only', () => {
  const msg = { authorUid: 'author_1' };
  assert.equal(canDeleteChatMessage(msg, { uid: 'author_1', isOwner: false, isAdmin: false }), true);
  assert.equal(canDeleteChatMessage(msg, { uid: 'owner_1', isOwner: true, isAdmin: false }), true);
  assert.equal(canDeleteChatMessage(msg, { uid: 'admin_1', isOwner: false, isAdmin: true }), true);
  assert.equal(canDeleteChatMessage(msg, { uid: 'other_1', isOwner: false, isAdmin: false }), false);
  assert.equal(canDeleteChatMessage(msg, { uid: null, isOwner: false, isAdmin: false }), false);
});

test('formatChatRoleLabel and generateChatMessageId behave consistently', () => {
  assert.equal(formatChatRoleLabel('admin', true), 'Администратор');
  assert.equal(formatChatRoleLabel('owner', true), 'Администратор');
  assert.equal(formatChatRoleLabel('typesetter', false), 'Верстальщик');
  assert.equal(formatChatRoleLabel('editor', false), 'Редактор');
  assert.equal(formatChatRoleLabel('viewer', false), 'Читатель');
  const id1 = generateChatMessageId();
  const id2 = generateChatMessageId();
  assert.match(id1, /^msg_[a-z0-9]+_[a-f0-9]{12}$/);
  assert.notEqual(id1, id2);
});

test('sanitizeRecipientUids deduplicates, excludes sender, filters bad IDs, and caps length', () => {
  const many = Array.from({ length: 30 }, (_, i) => `user_${i}`);
  const result = sanitizeRecipientUids(
    ['self_uid', 'u_1', 'u_1', 'bad/uid', '', 42, ...many],
    'self_uid'
  );
  assert.equal(result.includes('self_uid'), false);
  assert.equal(result.includes('bad/uid'), false);
  assert.equal(result[0], 'u_1');
  assert.equal(result.length, MAX_CHAT_RECIPIENTS);
});

test('isMessageAddressedToUser and formatRecipientNames handle self and departed members', () => {
  assert.equal(isMessageAddressedToUser({ recipientUids: undefined }, 'u_1'), false);
  assert.equal(isMessageAddressedToUser({ recipientUids: ['u_2'] }, 'u_1'), false);
  assert.equal(isMessageAddressedToUser({ recipientUids: ['u_1', 'u_2'] }, 'u_1'), true);

  const names = formatRecipientNames(
    ['u_1', 'u_2', 'u_gone'],
    [
      { uid: 'u_1', displayName: 'Анна' },
      { uid: 'u_2', displayName: 'Пётр' },
    ],
    'u_1'
  );
  assert.deepEqual(names, ['Вы', 'Пётр', 'Участник']);
});
