import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DELETE_CONFIRM_WORD_RU,
  doesDeleteConfirmationMatch,
  getDeleteConfirmationSpec,
} from './deleteConfirm.ts';

test('getDeleteConfirmationSpec uses УДАЛИТЬ for own projects and title for foreign admin deletes', () => {
  const own = getDeleteConfirmationSpec('Тихие стихи', false);
  assert.equal(own.requiredText, DELETE_CONFIRM_WORD_RU);
  assert.equal(own.requiresProjectTitle, false);

  const foreign = getDeleteConfirmationSpec('Тихие стихи', true);
  assert.equal(foreign.requiredText, 'Тихие стихи');
  assert.equal(foreign.requiresProjectTitle, true);

  const foreignBlank = getDeleteConfirmationSpec('   ', true);
  assert.equal(foreignBlank.requiredText, DELETE_CONFIRM_WORD_RU);
  assert.equal(foreignBlank.requiresProjectTitle, false);
});

test('doesDeleteConfirmationMatch handles trimming, spaces, and case-insensitive Russian input', () => {
  const own = getDeleteConfirmationSpec('Осень', false);
  assert.equal(doesDeleteConfirmationMatch('УДАЛИТЬ', own), true);
  assert.equal(doesDeleteConfirmationMatch('  удалить  ', own), true);
  assert.equal(doesDeleteConfirmationMatch('Удали', own), false);
  assert.equal(doesDeleteConfirmationMatch('', own), false);

  const foreign = getDeleteConfirmationSpec('Осенние   стихи', true);
  assert.equal(doesDeleteConfirmationMatch('осенние стихи', foreign), true);
  assert.equal(doesDeleteConfirmationMatch('  Осенние стихи ', foreign), true);
  assert.equal(doesDeleteConfirmationMatch('УДАЛИТЬ', foreign), false);
});
