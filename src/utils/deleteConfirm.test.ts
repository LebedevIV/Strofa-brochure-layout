import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DELETE_CONFIRM_WORD_RU,
  doesDeleteConfirmationMatch,
  getCreatorDeleteConfirmationSpec,
  getDeleteConfirmationSpec,
} from './deleteConfirm.ts';
import {
  formatProjectTitleWithCreator,
  getProjectCreatorName,
  summarizeCollaboratorRoles,
} from './collabRoles.ts';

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

test('getCreatorDeleteConfirmationSpec requires exact email (case-insensitive) with safe fallback', () => {
  const spec = getCreatorDeleteConfirmationSpec('  Poet@Example.com ');
  assert.equal(spec.requiredText, 'poet@example.com');
  assert.equal(spec.requiresEmail, true);
  assert.equal(spec.requiresProjectTitle, false);
  assert.equal(doesDeleteConfirmationMatch('POET@example.com', spec), true);
  assert.equal(doesDeleteConfirmationMatch('  poet@example.com  ', spec), true);
  assert.equal(doesDeleteConfirmationMatch('УДАЛИТЬ', spec), false);
  assert.equal(doesDeleteConfirmationMatch('poet@example.ru', spec), false);

  const empty = getCreatorDeleteConfirmationSpec('   ');
  assert.equal(empty.requiredText, DELETE_CONFIRM_WORD_RU);
  assert.equal(empty.requiresEmail, false);
});

test('creator title formatting and collaborator role summary helpers work safely', () => {
  assert.equal(getProjectCreatorName('Анна', 'Ольга'), 'Анна');
  assert.equal(getProjectCreatorName('  ', 'Ольга'), 'Ольга');
  assert.equal(getProjectCreatorName('', ''), '');

  assert.equal(formatProjectTitleWithCreator('Тихие стихи', 'Анна'), 'Тихие стихи (Анна)');
  assert.equal(formatProjectTitleWithCreator('Тихие стихи', '   '), 'Тихие стихи');
  assert.equal(formatProjectTitleWithCreator('', 'Анна'), '(Анна)');

  assert.deepEqual(
    summarizeCollaboratorRoles(['viewer', 'editor', 'owner', 'viewer']),
    [
      { role: 'owner', label: 'Владелец', count: 1 },
      { role: 'editor', label: 'Редактор', count: 1 },
      { role: 'viewer', label: 'Читатель', count: 2 },
    ]
  );
});
