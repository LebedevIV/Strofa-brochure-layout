import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSaddleStitchImposition,
  calculateSheetCountFromPages,
  calculateTotalPages,
  computePrintGeometry,
  getBookletSpreads,
  getPageSheetPosition,
  resizePagesForSheetCount,
  sanitizePageStyle,
} from './imposition';
import type { BookletSettings, ChapbookPage } from '../types/chapbook';

const baseSettings: BookletSettings = {
  formatId: 'a5-half',
  sheetWidthMm: 210,
  sheetHeightMm: 148,
  sheetCount: 10,
  marginTopMm: 12,
  marginBottomMm: 14,
  marginInnerMm: 12,
  marginOuterMm: 10,
  creepPerSheetMm: 0.25,
  bleedMm: 3,
  showCropMarks: true,
  showFoldLine: true,
  showPageNumbers: true,
  headerText: 'Шёпот бумаги',
  footerText: '',
  paperTint: '#FAF7F0',
  defaultFont: 'Cormorant Garamond',
  defaultFontSizePt: 10.5,
  defaultLineHeight: 1.45,
  defaultTextColor: '#1D1B18',
};

test('calculates total pages and sheet counts cleanly', () => {
  assert.equal(calculateTotalPages(10), 40);
  assert.equal(calculateTotalPages(1), 4);
  assert.equal(calculateTotalPages(30), 100); // clamped to MAX_SHEETS=25
  assert.equal(calculateSheetCountFromPages(40), 10);
  assert.equal(calculateSheetCountFromPages(37), 10);
  assert.equal(calculateSheetCountFromPages(12), 3);
});

test('10-sheet saddle-stitch imposition assigns every page 1..40 exactly once with valid parity', () => {
  const sheets = calculateSaddleStitchImposition(10, 0.25);
  assert.equal(sheets.length, 10);

  // Sheet 1 (cover sheet)
  assert.deepEqual(sheets[0].front, { leftPage: 40, rightPage: 1 });
  assert.deepEqual(sheets[0].back, { leftPage: 2, rightPage: 39 });
  assert.equal(sheets[0].creepOffsetMm, 0);
  assert.equal(sheets[0].isCenterfold, false);

  // Sheet 10 (centerfold)
  assert.deepEqual(sheets[9].front, { leftPage: 22, rightPage: 19 });
  assert.deepEqual(sheets[9].back, { leftPage: 20, rightPage: 21 });
  assert.equal(sheets[9].creepOffsetMm, 2.25);
  assert.equal(sheets[9].isCenterfold, true);

  // Check every page 1..40 appears exactly once and left is even / right is odd
  const seen = new Set<number>();
  for (const s of sheets) {
    assert.equal(s.front.leftPage % 2, 0);
    assert.equal(s.front.rightPage % 2, 1);
    assert.equal(s.back.leftPage % 2, 0);
    assert.equal(s.back.rightPage % 2, 1);
    seen.add(s.front.leftPage);
    seen.add(s.front.rightPage);
    seen.add(s.back.leftPage);
    seen.add(s.back.rightPage);
  }
  assert.equal(seen.size, 40);
  for (let p = 1; p <= 40; p += 1) {
    assert.equal(seen.has(p), true, `Missing page ${p}`);
  }
});

test('1-sheet micro-booklet (4 pages) imposition is exact', () => {
  const sheets = calculateSaddleStitchImposition(1, 0.3);
  assert.equal(sheets.length, 1);
  assert.deepEqual(sheets[0].front, { leftPage: 4, rightPage: 1 });
  assert.deepEqual(sheets[0].back, { leftPage: 2, rightPage: 3 });
  assert.equal(sheets[0].isCenterfold, true);
  assert.equal(sheets[0].creepOffsetMm, 0);
});

test('print geometry computes A5 folded to A6 with bleed and crop marks', () => {
  const geom = computePrintGeometry(baseSettings, { includeBleed: true, includeCropMarks: true });
  assert.equal(geom.pageWidthMm, 105);
  assert.equal(geom.pageHeightMm, 148);
  assert.equal(geom.totalCreepMm, 2.25);
  assert.equal(geom.pdfSheetWidthMm, 210 + (3 + 8) * 2);
  assert.equal(geom.pdfSheetHeightMm, 148 + (3 + 8) * 2);
});

test('reader spreads pair front cover, interior spreads, and back cover', () => {
  const spreads = getBookletSpreads(16);
  assert.equal(spreads.length, 9);
  assert.equal(spreads[0].leftPage, null);
  assert.equal(spreads[0].rightPage, 1);
  assert.equal(spreads[1].leftPage, 2);
  assert.equal(spreads[1].rightPage, 3);
  assert.equal(spreads[8].leftPage, 16);
  assert.equal(spreads[8].rightPage, null);
});

test('page sheet position lookup returns accurate side and creep offset', () => {
  const pos1 = getPageSheetPosition(1, 10, 0.25);
  assert.deepEqual(pos1, { sheetIndex: 1, side: 'front', half: 'right', creepOffsetMm: 0 });
  const pos20 = getPageSheetPosition(20, 10, 0.25);
  assert.deepEqual(pos20, { sheetIndex: 10, side: 'back', half: 'left', creepOffsetMm: 2.25 });
});

test('resizing sheet count preserves poems and relocates back cover when expanding', () => {
  const pages: ChapbookPage[] = Array.from({ length: 8 }, (_, i) => ({
    pageNumber: i + 1,
    kind: i === 0 || i === 7 ? 'cover' : 'poem',
    title: `Стр ${i + 1}`,
    epigraph: '',
    body: `Текст ${i + 1}`,
    footerNote: '',
    style: {},
  }));

  const expanded = resizePagesForSheetCount(pages, 4); // 16 pages
  assert.equal(expanded.length, 16);
  assert.equal(expanded[0].title, 'Стр 1');
  assert.equal(expanded[2].body, 'Текст 3');
  assert.equal(expanded[15].title, 'Стр 8');
  assert.equal(expanded[15].kind, 'cover');

  const shrunk = resizePagesForSheetCount(expanded, 2); // back to 8 pages
  assert.equal(shrunk.length, 8);
  assert.equal(shrunk[7].title, 'Стр 8');
  assert.equal(shrunk[7].kind, 'cover');
});

test('sanitizePageStyle strips undefined keys and clamps ranges', () => {
  const cleaned = sanitizePageStyle({
    fontFamily: 'Lora',
    fontSizePt: 99,
    lineHeight: 0.4,
    customHeader: undefined,
  });
  assert.equal(cleaned.fontFamily, 'Lora');
  assert.equal(cleaned.fontSizePt, 36);
  assert.equal(cleaned.lineHeight, 1.0);
  assert.equal('customHeader' in cleaned, false);
});
