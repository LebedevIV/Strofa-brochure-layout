import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findActiveManuscriptBlockIndex,
  insertPageBreakAtCursor,
  mergeManuscriptBlockWithPrevious,
  parseBulkPoemsFromText,
  parseManuscriptBlocksWithRanges,
  removePageBreakNearCursor,
  serializeProjectPoemsToManuscript,
} from './bulkImport';
import { createEmptyChapbookProject } from '../data/defaultChapbook';

test('insertPageBreakAtCursor inserts clean --- separator and moves cursor after break', () => {
  const raw = 'Первая строфа\nВторая строка\nТретья строка\nЧетвёртая строка';
  const splitAt = raw.indexOf('Третья');
  const res = insertPageBreakAtCursor(raw, splitAt, splitAt);

  assert.equal(res.nextText, 'Первая строфа\nВторая строка\n\n---\n\nТретья строка\nЧетвёртая строка');
  assert.equal(res.nextText.slice(res.nextCursor).startsWith('Третья'), true);
  assert.equal(parseBulkPoemsFromText(res.nextText).length, 2);
});

test('removePageBreakNearCursor merges neighboring blocks when cursor is on or beside ---', () => {
  const raw = 'Стих первый\n\n---\n\nСтих второй';
  const sepPos = raw.indexOf('---') + 1;
  const res = removePageBreakNearCursor(raw, sepPos);

  assert.equal(res.removed, true);
  assert.equal(res.nextText, 'Стих первый\n\nСтих второй');
  assert.equal(parseBulkPoemsFromText(res.nextText).length, 1);

  const far = removePageBreakNearCursor('Один текст без разделителей', 5);
  assert.equal(far.removed, false);
});

test('parseManuscriptBlocksWithRanges matches parseBulkPoemsFromText and tracks cursor block', () => {
  const raw = '# Стих 1\nСтрока А\n\n---\n\n# Стих 2\nСтрока Б\n\n---\n\n# Стих 3\nСтрока В';
  const blocks = parseManuscriptBlocksWithRanges(raw);
  const poems = parseBulkPoemsFromText(raw);

  assert.equal(blocks.length, poems.length);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[1].poem.title, 'Стих 2');

  const cursorInsideSecond = raw.indexOf('Строка Б') + 2;
  assert.equal(findActiveManuscriptBlockIndex(blocks, cursorInsideSecond), 1);
  assert.equal(findActiveManuscriptBlockIndex(blocks, raw.length), 2);
});

test('mergeManuscriptBlockWithPrevious joins two chosen cards cleanly', () => {
  const raw = '# Один\nА\n\n---\n\n# Два\nБ\n\n---\n\n# Три\nВ';
  const res = mergeManuscriptBlockWithPrevious(raw, 1);

  assert.equal(res.merged, true);
  const blocks = parseManuscriptBlocksWithRanges(res.nextText);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].poem.title, 'Один');
  assert.ok(blocks[0].poem.body.includes('Два'));
  assert.equal(blocks[0].poem.body.includes('# Два'), false);
  assert.equal(blocks[1].poem.title, 'Три');
});

test('serializeProjectPoemsToManuscript round-trips interior poem pages with titles, epigraphs, and dates', () => {
  const proj = createEmptyChapbookProject('Тест', 'Автор', 2, 'local', 'Автор'); // 8 pages -> pp 5..6 interior
  proj.pages[4] = {
    ...proj.pages[4],
    title: 'Утро',
    epigraph: 'Эпиграф 1',
    body: 'Строка 1\nСтрока 2',
    footerNote: '2026',
  };
  proj.pages[5] = {
    ...proj.pages[5],
    title: 'Вечер',
    epigraph: '',
    body: 'Строка 3\nСтрока 4',
    footerNote: '',
  };

  const text = serializeProjectPoemsToManuscript(proj);
  const parsed = parseBulkPoemsFromText(text);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].title, 'Утро');
  assert.equal(parsed[0].epigraph, 'Эпиграф 1');
  assert.equal(parsed[0].footerNote, '2026');
  assert.equal(parsed[1].title, 'Вечер');
});
