import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { createSeedChapbookProject } from '../data/defaultChapbook';
import {
  computePrintGeometry,
  getRecommendedSettingsForFormat,
  sanitizePageIllustration,
} from './imposition';
import {
  createHistoryState,
  pushHistory,
  redoHistory,
  resetHistory,
  undoHistory,
} from './historyStack';
import {
  computeContrastRatio,
  computeIllustrationDpi,
  runPreflightChecks,
} from './preflight';
import {
  applyImportedPoemsToProject,
  extractStructuredTextFromDocx,
  parseBulkPoemsFromText,
} from './bulkImport';
import { mergeCloudPagesWithLocal } from './collabMerge';
import { exportChapbookToPdf } from './pdfExporter';
import type { VectorFontBundle } from './vectorPdfFonts';

test('A7 micro-booklet formats (a6-half -> A7 page & a7-half -> A8 page) compute exact geometry and recommended presets', () => {
  const proj = createSeedChapbookProject();

  const a7PagePreset = getRecommendedSettingsForFormat('a6-half');
  const a7PageGeom = computePrintGeometry({ ...proj.settings, ...a7PagePreset });
  assert.equal(a7PageGeom.sheetWidthMm, 148);
  assert.equal(a7PageGeom.sheetHeightMm, 105);
  assert.equal(a7PageGeom.pageWidthMm, 74);
  assert.equal(a7PageGeom.pageHeightMm, 105);
  assert.ok((a7PagePreset.marginInnerMm || 0) <= 10);

  const a7SheetPreset = getRecommendedSettingsForFormat('a7-half');
  const a7SheetGeom = computePrintGeometry({ ...proj.settings, ...a7SheetPreset });
  assert.equal(a7SheetGeom.sheetWidthMm, 105);
  assert.equal(a7SheetGeom.sheetHeightMm, 74);
  assert.equal(a7SheetGeom.pageWidthMm, 52.5);
  assert.equal(a7SheetGeom.pageHeightMm, 74);
  assert.ok((a7SheetPreset.defaultFontSizePt || 10) <= 7.5);
});

test('historyStack supports push, typing coalescing, undo, redo, max depth, and reset', () => {
  let st = createHistoryState('v0');
  st = pushHistory(st, 'v1');
  st = pushHistory(st, 'v1b', { coalesce: true });
  assert.deepEqual(st.past, ['v0']);
  assert.equal(st.present, 'v1b');

  st = pushHistory(st, 'v2');
  assert.deepEqual(st.past, ['v0', 'v1b']);

  st = undoHistory(st);
  assert.equal(st.present, 'v1b');
  assert.deepEqual(st.future, ['v2']);

  st = undoHistory(st);
  assert.equal(st.present, 'v0');

  st = redoHistory(st);
  assert.equal(st.present, 'v1b');

  // Pushing new branch clears redo stack
  st = pushHistory(st, 'v3');
  assert.deepEqual(st.future, []);

  // Max depth trimming
  let bounded = createHistoryState(0);
  for (let i = 1; i <= 10; i += 1) {
    bounded = pushHistory(bounded, i, { maxDepth: 4 });
  }
  assert.equal(bounded.past.length, 4);
  assert.equal(bounded.present, 10);

  const cleared = resetHistory('fresh');
  assert.deepEqual(cleared.past, []);
  assert.deepEqual(cleared.future, []);
  assert.equal(cleared.present, 'fresh');
});

test('preflight checks catch overflow, low contrast, low DPI, missing bleed, and cramped margins', () => {
  const proj = createSeedChapbookProject();

  // Baseline seed project should be print-ready (0 errors)
  const baseline = runPreflightChecks(proj, {
    mode: 'duplex-imposed',
    renderEngine: 'vector',
    includeBleed: true,
  });
  assert.equal(baseline.errorCount, 0);
  assert.equal(baseline.isPrintReady, true);

  // Contrast ratio sanity
  assert.ok(computeContrastRatio('#1D1B18', '#FAF7F0') > 12);
  assert.ok(computeContrastRatio('#CCCCCC', '#FFFFFF') < 2);

  // Mutate project to trigger multiple preflight issues
  const broken = structuredClone(proj);
  // 1. Cramped margins on A7 sheet (keeping huge A5 margins)
  broken.settings.sheetWidthMm = 105;
  broken.settings.sheetHeightMm = 74;
  broken.settings.marginInnerMm = 20;
  broken.settings.marginOuterMm = 20;
  // 2. Low contrast + overflow + low DPI illustration on page 5
  broken.pages[4].style.textColor = '#E6E2DA';
  broken.pages[4].style.backgroundColor = '#FAF7F0';
  broken.pages[4].body = Array.from({ length: 40 }, (_, i) => `Длинная поэтическая строка номер ${i + 1}`).join('\n');
  broken.pages[4].illustration = {
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    naturalWidth: 160,
    naturalHeight: 160,
    placement: 'full-bleed',
    scalePercent: 100,
    opacity: 1,
  };
  broken.settings.bleedMm = 0;

  const dpi = computeIllustrationDpi(broken.pages[4].illustration, broken.settings);
  assert.ok(dpi.effectiveDpi < 120);
  assert.equal(dpi.quality, 'low');

  const report = runPreflightChecks(broken, {
    mode: 'duplex-imposed',
    renderEngine: 'vector',
    includeBleed: true,
  });
  const codes = new Set(report.issues.map((i) => i.code));
  assert.ok(codes.has('cramped-margins'));
  assert.ok(codes.has('low-contrast'));
  assert.ok(codes.has('missing-bleed'));
  assert.ok(codes.has('low-dpi'));
  assert.ok(codes.has('text-overflow'));
  assert.equal(report.isPrintReady, false);
});

test('bulkImport parses Markdown/TXT manuscripts and real .docx ZIP archives and auto-expands sheets', () => {
  const md = `# Первый снег
> Посвящается зиме

Белый лист и тихий ветер,
Фонари горят вдали.

*Декабрь 2025*
---
# Ночной причал

Волны бьются о гранит,
Город спит под звёздным сводом.`;

  const parsed = parseBulkPoemsFromText(md);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].title, 'Первый снег');
  assert.equal(parsed[0].epigraph, 'Посвящается зиме');
  assert.equal(parsed[0].footerNote, 'Декабрь 2025');
  assert.equal(parsed[1].title, 'Ночной причал');

  // Synthesize a valid minimal .docx archive containing word/document.xml
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Стихотворение из Word</w:t></w:r></w:p>
    <w:p><w:r><w:t>Первая строка стиха</w:t><w:br/><w:t>Вторая строка стиха</w:t></w:r></w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Второе из Word</w:t></w:r></w:p>
    <w:p><w:r><w:t>Тишина &amp; свет</w:t></w:r></w:p>
  </w:body>
</w:document>`;
  const fakeDocx = zipSync({
    'word/document.xml': strToU8(docXml),
  });
  const extracted = extractStructuredTextFromDocx(fakeDocx);
  const docxPoems = parseBulkPoemsFromText(extracted);
  assert.equal(docxPoems.length, 2);
  assert.equal(docxPoems[0].title, 'Стихотворение из Word');
  assert.match(docxPoems[0].body, /Первая строка стиха\nВторая строка стиха/);
  assert.equal(docxPoems[1].title, 'Второе из Word');
  assert.equal(docxPoems[1].body, 'Тишина & свет');

  // Apply 20 poems to a 2-sheet (8-page) project -> should auto-expand to 7 sheets (28 pages: 4 front + 20 poems + 2 back = 26 -> 28)
  const smallProj = createSeedChapbookProject();
  smallProj.settings.sheetCount = 2;
  smallProj.pages = smallProj.pages.slice(0, 8);
  const twentyPoems = Array.from({ length: 20 }, (_, i) => ({
    title: `Стих ${i + 1}`,
    epigraph: '',
    body: `Строка ${i + 1}`,
    footerNote: '',
  }));
  const applied = applyImportedPoemsToProject(smallProj, twentyPoems, 'replace-poems');
  assert.equal(applied.importedCount, 20);
  assert.equal(applied.newSheetCount, 7);
  assert.equal(applied.project.pages.length, 28);
  assert.equal(applied.project.pages[4].title, 'Стих 1');
  assert.equal(applied.project.pages[23].title, 'Стих 20');
});

test('collabMerge merges concurrent edits on different pages cleanly and flags same-page conflicts without clobbering', () => {
  const proj = createSeedChapbookProject();
  const localPages = structuredClone(proj.pages);
  const remotePages = structuredClone(proj.pages);

  // User A has unsaved edit on page 5; User B saved an edit on page 6
  localPages[4].body = 'Локальная правка на 5-й странице';
  localPages[4].updatedAtMs = 1000;
  localPages[4].updatedBy = 'uid_A';

  remotePages[5].body = 'Правка соавтора на 6-й странице';
  remotePages[5].updatedAtMs = 1500;
  remotePages[5].updatedBy = 'uid_B';

  const res1 = mergeCloudPagesWithLocal(localPages, remotePages, new Set([5]), 'uid_A');
  assert.equal(res1.conflicts.length, 0);
  assert.equal(res1.mergedPages[4].body, 'Локальная правка на 5-й странице');
  assert.equal(res1.mergedPages[5].body, 'Правка соавтора на 6-й странице');

  // Now User B ALSO edits page 5 simultaneously -> preserve local draft AND emit explicit conflict
  remotePages[4].body = 'Конфликтующая правка соавтора на 5-й';
  remotePages[4].updatedAtMs = 1800;
  remotePages[4].updatedBy = 'uid_B';

  const res2 = mergeCloudPagesWithLocal(localPages, remotePages, new Set([5]), 'uid_A');
  assert.equal(res2.conflicts.length, 1);
  assert.equal(res2.conflicts[0].pageNumber, 5);
  assert.equal(res2.mergedPages[4].body, 'Локальная правка на 5-й странице');
  assert.equal(res2.conflicts[0].remotePage.body, 'Конфликтующая правка соавтора на 5-й');
});

test('sanitizePageIllustration rejects oversized data URLs and clamps valid metadata', () => {
  assert.equal(
    sanitizePageIllustration(
      {
        dataUrl: 'x'.repeat(230000),
        naturalWidth: 800,
        naturalHeight: 600,
        placement: 'top',
        scalePercent: 70,
        opacity: 1,
      },
      220000
    ),
    null
  );
  const clean = sanitizePageIllustration({
    dataUrl: 'data:image/png;base64,abc123456789012345',
    naturalWidth: 800,
    naturalHeight: 600,
    placement: 'background',
    scalePercent: 150,
    opacity: 0.01,
  });
  assert.ok(clean);
  assert.equal(clean.scalePercent, 100);
  assert.equal(clean.opacity, 0.08);
});

test('exportChapbookToPdf generates valid compact Vector Cyrillic PDF for duplex-imposed (short & long edge) and single-pages', async () => {
  const fontsDir = path.resolve(process.cwd(), 'src/assets/fonts');
  const preloaded: VectorFontBundle = {
    serifRegular: fs.readFileSync(path.join(fontsDir, 'LiberationSerif-Regular.ttf')).toString('base64'),
    serifItalic: fs.readFileSync(path.join(fontsDir, 'LiberationSerif-Italic.ttf')).toString('base64'),
    serifBold: fs.readFileSync(path.join(fontsDir, 'LiberationSerif-Bold.ttf')).toString('base64'),
    sansRegular: fs.readFileSync(path.join(fontsDir, 'LiberationSans-Regular.ttf')).toString('base64'),
    sansBold: fs.readFileSync(path.join(fontsDir, 'LiberationSans-Bold.ttf')).toString('base64'),
  };

  const proj = createSeedChapbookProject();
  // Use 2 sheets (8 pages) on A7 micro-format to exercise both A7 + vector TTF together
  const a7 = getRecommendedSettingsForFormat('a7-half');
  proj.settings = { ...proj.settings, ...a7, sheetCount: 2 };
  proj.pages = proj.pages.slice(0, 8);

  const duplexShortBlob = await exportChapbookToPdf(
    proj,
    {
      mode: 'duplex-imposed',
      duplexFlip: 'short-edge',
      renderEngine: 'vector',
      dpi: 300,
      includeBleed: true,
      includeCropMarks: true,
      includeFoldMarks: true,
      includeSheetLabels: true,
    },
    undefined,
    preloaded
  );
  const duplexText = Buffer.from(await duplexShortBlob.arrayBuffer()).toString('latin1');
  assert.ok(duplexText.startsWith('%PDF-'));
  // Embedded TTF fonts + 4 sides should stay compact (< 1.5 MB, unlike 10+ MB raster)
  assert.ok(duplexShortBlob.size > 10_000 && duplexShortBlob.size < 1_500_000);

  const duplexLongBlob = await exportChapbookToPdf(
    proj,
    {
      mode: 'duplex-imposed',
      duplexFlip: 'long-edge',
      renderEngine: 'vector',
      dpi: 300,
      includeBleed: true,
      includeCropMarks: true,
      includeFoldMarks: true,
      includeSheetLabels: false,
    },
    undefined,
    preloaded
  );
  const longHeader = Buffer.from(await duplexLongBlob.arrayBuffer()).subarray(0, 5).toString('latin1');
  assert.equal(longHeader, '%PDF-');

  const singleBlob = await exportChapbookToPdf(
    proj,
    {
      mode: 'single-pages',
      duplexFlip: 'short-edge',
      renderEngine: 'vector',
      dpi: 300,
      includeBleed: true,
      includeCropMarks: true,
      includeFoldMarks: false,
      includeSheetLabels: true,
    },
    undefined,
    preloaded
  );
  const singleHeader = Buffer.from(await singleBlob.arrayBuffer()).subarray(0, 5).toString('latin1');
  assert.equal(singleHeader, '%PDF-');
});
