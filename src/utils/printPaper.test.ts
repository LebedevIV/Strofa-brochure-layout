import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedChapbookProject } from '../data/defaultChapbook.ts';
import {
  applyWhitePrintBackground,
  getContrastInkForBackground,
  getRelativeLuminance,
  isNonWhitePaperColor,
  projectHasNonWhiteBackground,
} from './printPaper.ts';

test('isNonWhitePaperColor detects warm beige and dark tints while treating white as white', () => {
  assert.equal(isNonWhitePaperColor('#FFFFFF'), false);
  assert.equal(isNonWhitePaperColor('#fff'), false);
  assert.equal(isNonWhitePaperColor('#FEFEFE'), false);
  assert.equal(isNonWhitePaperColor('#FAF7F0'), true);
  assert.equal(isNonWhitePaperColor('#18181B'), true);
  assert.equal(isNonWhitePaperColor(undefined), false);
});

test('getContrastInkForBackground selects legible ink for light and dark custom backgrounds', () => {
  assert.equal(getContrastInkForBackground('#FFFFFF'), '#1D1B18');
  assert.equal(getContrastInkForBackground('#FAF7F0'), '#1D1B18');
  assert.equal(getContrastInkForBackground('#18181B'), '#F2EFE8');
  assert.equal(getContrastInkForBackground('#1F2D3D'), '#F2EFE8');
  assert.ok(getRelativeLuminance('#FFFFFF') > getRelativeLuminance('#18181B'));
});

test('applyWhitePrintBackground converts non-white paper and flips light ink to dark ink without mutating source', () => {
  const demo = createSeedChapbookProject('local', 'Тест');
  demo.settings.paperTint = '#FAF7F0';
  demo.settings.defaultTextColor = '#EAE6DC';
  demo.pages[0].style = {
    ...demo.pages[0].style,
    backgroundColor: '#18181B',
    textColor: '#F4F1EA',
  };

  assert.equal(projectHasNonWhiteBackground(demo), true);

  const white = applyWhitePrintBackground(demo);
  assert.equal(white.settings.paperTint, '#FFFFFF');
  assert.equal(white.settings.defaultTextColor, '#1D1B18');
  assert.equal(white.pages[0].style?.backgroundColor, undefined);
  assert.equal(white.pages[0].style?.textColor, '#1D1B18');
  assert.equal(projectHasNonWhiteBackground(white), false);

  // Original project stays untouched
  assert.equal(demo.settings.paperTint, '#FAF7F0');
  assert.equal(demo.pages[0].style?.backgroundColor, '#18181B');
});
