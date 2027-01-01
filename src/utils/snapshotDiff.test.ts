import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyChapbookProject } from '../data/defaultChapbook';
import { computeSnapshotDiff } from './snapshotDiff';

test('computeSnapshotDiff reports identical projects cleanly', () => {
  const base = createEmptyChapbookProject('Вечерний трамвай', 'А. Соколов', 2);
  const clone = structuredClone(base);
  const diff = computeSnapshotDiff(base, clone);
  assert.equal(diff.isIdentical, true);
  assert.equal(diff.summaryLine, 'Совпадает с текущим макетом');
  assert.equal(diff.details.length, 0);
});

test('computeSnapshotDiff summarizes format, page delta, settings, and page edits', () => {
  const current = createEmptyChapbookProject('Книга', 'Автор', 2);
  const snapshot = structuredClone(current);
  snapshot.title = 'Книга (ред. 1)';
  snapshot.settings.formatId = 'a6-half';
  snapshot.settings.paperTint = '#FFFFFF';
  snapshot.settings.defaultFont = 'Lora';
  snapshot.pages[0] = { ...snapshot.pages[0], title: 'Старая обложка' };
  snapshot.pages.push(
    { ...snapshot.pages[0], pageNumber: 9, kind: 'poem' },
    { ...snapshot.pages[0], pageNumber: 10, kind: 'poem' },
    { ...snapshot.pages[0], pageNumber: 11, kind: 'poem' },
    { ...snapshot.pages[0], pageNumber: 12, kind: 'colophon' }
  );

  const diff = computeSnapshotDiff(current, snapshot);
  assert.equal(diff.isIdentical, false);
  assert.equal(diff.titleChanged, true);
  assert.equal(diff.formatChanged, true);
  assert.equal(diff.pageDelta, 4);
  assert.deepEqual(diff.changedPageNumbers, [1]);
  assert.ok(diff.changedSettings.includes('фон бумаги'));
  assert.ok(diff.changedSettings.includes('шрифт'));
  assert.match(diff.summaryLine, /\+4 стр\./);
});
