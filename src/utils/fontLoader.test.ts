import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPBOOK_FONTS, FONT_CATEGORIES } from '../types/chapbook';
import { isExtendedFont, projectUsesExtendedFonts } from './fontLoader';
import { resolveVectorPdfFontName } from './vectorPdfFonts';
import { sanitizeGlobalDefaults } from './userDefaults';
import { createEmptyChapbookProject } from '../data/defaultChapbook';

test('CHAPBOOK_FONTS has 48 unique verified Cyrillic fonts across 5 literary categories', () => {
  assert.equal(CHAPBOOK_FONTS.length, 48);
  const ids = new Set(CHAPBOOK_FONTS.map((f) => f.id));
  assert.equal(ids.size, 48);

  const validCats = new Set(FONT_CATEGORIES);
  for (const font of CHAPBOOK_FONTS) {
    assert.ok(validCats.has(font.category), `Invalid category for ${font.id}`);
    assert.ok(font.cssFamily.length > 0, `Missing cssFamily for ${font.id}`);
    assert.ok((font.note || '').length > 0, `Missing literary note for ${font.id}`);
    assert.match(font.id, /^[A-Za-z0-9][A-Za-z0-9 -]{0,63}$/, `Unsafe font id: ${font.id}`);
  }

  const coreCount = CHAPBOOK_FONTS.filter((f) => f.isCore).length;
  assert.equal(coreCount, 11);
});

test('isExtendedFont and projectUsesExtendedFonts distinguish core vs lazy fonts', () => {
  assert.equal(isExtendedFont('Cormorant Garamond'), false);
  assert.equal(isExtendedFont('Manrope'), false);
  assert.equal(isExtendedFont('Old Standard TT'), true);
  assert.equal(isExtendedFont('Spectral'), true);

  const base = createEmptyChapbookProject('Тест', 'Автор', 2, 'local', 'Автор', 'a5-half');
  assert.equal(projectUsesExtendedFonts(base), false);

  const withDefault = {
    ...base,
    settings: { ...base.settings, defaultFont: 'Spectral' },
  };
  assert.equal(projectUsesExtendedFonts(withDefault), true);

  const withPageFont = {
    ...base,
    pages: base.pages.map((p, idx) =>
      idx === 0 ? { ...p, style: { ...p.style, fontFamily: 'Old Standard TT' } } : p
    ),
  };
  assert.equal(projectUsesExtendedFonts(withPageFont), true);
});

test('resolveVectorPdfFontName maps all font categories to Liberation Serif/Sans cleanly', () => {
  assert.deepEqual(resolveVectorPdfFontName('Old Standard TT'), {
    pdfFont: 'BookSerif',
    preferItalicBody: false,
  });
  assert.deepEqual(resolveVectorPdfFontName('Poiret One'), {
    pdfFont: 'BookSerif',
    preferItalicBody: false,
  });
  assert.deepEqual(resolveVectorPdfFontName('Golos Text'), {
    pdfFont: 'BookSans',
    preferItalicBody: false,
  });
  assert.deepEqual(resolveVectorPdfFontName('IBM Plex Mono'), {
    pdfFont: 'BookSans',
    preferItalicBody: false,
  });
  assert.deepEqual(resolveVectorPdfFontName('Comforter'), {
    pdfFont: 'BookSerif',
    preferItalicBody: true,
  });
});

test('sanitizeGlobalDefaults accepts safe multi-word font names and rejects unsafe strings', () => {
  assert.equal(
    sanitizeGlobalDefaults({ defaultFont: 'Old Standard TT' }).defaultFont,
    'Old Standard TT'
  );
  assert.equal(
    sanitizeGlobalDefaults({ defaultFont: 'Source Sans 3' }).defaultFont,
    'Source Sans 3'
  );
  assert.equal(
    sanitizeGlobalDefaults({ defaultFont: "Arial'; alert(1)" }).defaultFont,
    undefined
  );
  assert.equal(sanitizeGlobalDefaults({ defaultFont: '   ' }).defaultFont, undefined);
});
