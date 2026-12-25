import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { PAPER_FORMATS, type PdfExportOptions } from '../types/chapbook';
import { createEmptyChapbookProject } from '../data/defaultChapbook';
import {
  applyGeometryResize,
  computePrintGeometry,
  computeSheetTrimDimensions,
  getEffectiveA4CutSettings,
  getEffectiveCreepMode,
  getRecommendedSettingsForFormat,
  sanitizeImportedChapbookProject,
  sanitizePageStyle,
} from './imposition';
import { runPreflightChecks } from './preflight';
import {
  attachProjectAndApplyNup,
  computeA4AutoFitTarget,
  computeA4ExtendedCutGuides,
  computeA4SharedCutInnerLines,
  computeA4SheetsLayout,
  computeNupGrid,
  computeSlotEdgeExposure,
  extractProjectFromPdfBytes,
  mirrorA4SlotForBack,
} from './pdfProjectArchive';
import { exportChapbookToPdf } from './pdfExporter';
import { exportChapbookToDocxBytes } from './docxExporter';
import { extractStructuredTextFromDocx, parseBulkPoemsFromText } from './bulkImport';
import type { VectorFontBundle } from './vectorPdfFonts';

function loadNodeFonts(): VectorFontBundle {
  const dir = resolve(process.cwd(), 'src/assets/fonts');
  return {
    serifRegular: readFileSync(resolve(dir, 'LiberationSerif-Regular.ttf')).toString('base64'),
    serifBold: readFileSync(resolve(dir, 'LiberationSerif-Bold.ttf')).toString('base64'),
    serifItalic: readFileSync(resolve(dir, 'LiberationSerif-Italic.ttf')).toString('base64'),
    sansRegular: readFileSync(resolve(dir, 'LiberationSans-Regular.ttf')).toString('base64'),
    sansBold: readFileSync(resolve(dir, 'LiberationSans-Bold.ttf')).toString('base64'),
  };
}

test('PAPER_FORMATS uses page-first labels and includes ISO A8 & A9', () => {
  const a8 = PAPER_FORMATS.find((f) => f.id === 'a7-half');
  const a9 = PAPER_FORMATS.find((f) => f.id === 'a8-half');
  assert.ok(a8, 'A8 preset missing');
  assert.ok(a9, 'A9 preset missing');
  assert.match(a8.label, /Страница A8/i);
  assert.match(a9.label, /Страница A9/i);
  assert.equal(a9.sheetWidthMm, 74);
  assert.equal(a9.sheetHeightMm, 52);

  const recA9 = getRecommendedSettingsForFormat('a8-half');
  assert.equal(recA9.defaultFontSizePt, 4);

  const clampedStyle = sanitizePageStyle({ fontSizePt: 3.5, titleFontSizePt: 4.5 });
  assert.equal(clampedStyle.fontSizePt, 3.5);
  assert.equal(clampedStyle.titleFontSizePt, 4.5);
});

test('A9 geometry and preflight allow 37x52mm micro-booklet without cramped-margin error', () => {
  const a9Proj = createEmptyChapbookProject(
    'Крошечный сборник',
    'А. Автор',
    2,
    'local',
    'Автор',
    'a8-half'
  );
  a9Proj.pages[4].title = 'Миниатюра';
  a9Proj.pages[4].body = 'Тихий снег\nНа краю листа';

  const geom = computePrintGeometry(a9Proj.settings, { includeBleed: true });
  assert.equal(geom.pageWidthMm, 37);
  assert.equal(geom.pageHeightMm, 52);

  const report = runPreflightChecks(a9Proj, { renderEngine: 'vector', includeBleed: true });
  const cramped = report.issues.find((i) => i.code === 'cramped-margins');
  assert.equal(cramped, undefined, 'A9 recommended margins must not trigger cramped-margins error');
  const smallFont = report.issues.find((i) => i.code === 'small-font');
  assert.equal(smallFont, undefined, 'A9 4pt font should be acceptable for A9');
});

test('computeNupGrid maximizes A4 landscape yield with 0/90deg rotation and safe 8mm margins', () => {
  // A9 with 1.5mm bleed = 77 x 55 mm -> 3x3 = 9 spreads per A4
  const a9Grid = computeNupGrid(77, 55, { marginMm: 8, gapMm: 3, forceLandscape: true, allowRotation: true });
  assert.equal(a9Grid.orientation, 'landscape');
  assert.equal(a9Grid.perSheet, 9);
  assert.equal(a9Grid.rotated90, false);

  // A8 with 2mm bleed = 109 x 78 mm -> 2x2 = 4 spreads per A4
  const a8Grid = computeNupGrid(109, 78, { marginMm: 8, gapMm: 3, forceLandscape: true, allowRotation: true });
  assert.equal(a8Grid.orientation, 'landscape');
  assert.equal(a8Grid.perSheet, 4);

  // A7 with 2mm bleed = 152 x 109 mm -> rotated 90deg fits 2 spreads side-by-side on A4 landscape!
  const a7Grid = computeNupGrid(152, 109, { marginMm: 8, gapMm: 3, forceLandscape: true, allowRotation: true });
  assert.equal(a7Grid.orientation, 'landscape');
  assert.equal(a7Grid.perSheet, 2);
  assert.equal(a7Grid.rotated90, true);

  // A6 with 2mm bleed = 214 x 152 mm -> 1 centered spread per A4 landscape
  const a6Grid = computeNupGrid(214, 152, { marginMm: 8, gapMm: 3, forceLandscape: true, allowRotation: true });
  assert.equal(a6Grid.orientation, 'landscape');
  assert.equal(a6Grid.perSheet, 1);
});

test('attachProjectAndApplyNup supports manual duplex ordering, reverseBackOrder, sideFilter, dx/dy, and feed marks', async () => {
  const fonts = loadNodeFonts();
  // 4 sheets of A7 (rotated 2-up on A4) => 2 A4 sheets (4 total sides: F1, B1, F2, B2)
  const project = createEmptyChapbookProject('A7 тест', 'Автор', 4, 'local', 'Автор', 'a6-half');
  project.pages[0].title = 'Обложка';

  const baseOpts: PdfExportOptions = {
    mode: 'duplex-imposed',
    renderEngine: 'vector',
    duplexFlip: 'short-edge',
    duplexMethod: 'manual',
    duplexPageOrder: 'fronts-then-backs',
    reverseBackOrder: true,
    includeFeedMarks: true,
    duplexOffsetXMm: 1.2,
    duplexOffsetYMm: -0.6,
    dpi: 300,
    includeBleed: true,
    includeCropMarks: true,
    includeFoldMarks: true,
    includeSheetLabels: true,
    embedProjectSource: false,
    nupOnA4: true,
  };

  // Full split PDF: [F1, F2, B2, B1] -> 4 A4 landscape pages
  const fullBlob = await exportChapbookToPdf(project, { ...baseOpts, sideFilter: 'all' }, undefined, fonts);
  const fullDoc = await PDFDocument.load(new Uint8Array(await fullBlob.arrayBuffer()));
  assert.equal(fullDoc.getPageCount(), 4);

  // Fronts only: [F1, F2] -> 2 pages
  const frontsBlob = await exportChapbookToPdf(project, { ...baseOpts, sideFilter: 'fronts' }, undefined, fonts);
  const frontsDoc = await PDFDocument.load(new Uint8Array(await frontsBlob.arrayBuffer()));
  assert.equal(frontsDoc.getPageCount(), 2);

  // Backs only: [B2, B1] -> 2 pages
  const backsBlob = await exportChapbookToPdf(project, { ...baseOpts, sideFilter: 'backs' }, undefined, fonts);
  const backsDoc = await PDFDocument.load(new Uint8Array(await backsBlob.arrayBuffer()));
  assert.equal(backsDoc.getPageCount(), 2);

  // Test sheet 1 only: [F1, B1] -> 2 pages
  const testBlob = await exportChapbookToPdf(project, { ...baseOpts, sideFilter: 'test-sheet' }, undefined, fonts);
  const testDoc = await PDFDocument.load(new Uint8Array(await testBlob.arrayBuffer()));
  assert.equal(testDoc.getPageCount(), 2);
});

test('Smart PDF round-trip embeds and extracts full project including A9 N-up A4 imposition', async () => {
  const fonts = loadNodeFonts();
  const project = createEmptyChapbookProject(
    'Умный A9',
    'В. Тестов',
    2,
    'local',
    'В. Тестов',
    'a8-half'
  );
  project.pages[4].title = 'Первый стих';
  project.pages[4].body = 'Строка первая\nСтрока вторая';

  const options: PdfExportOptions = {
    mode: 'duplex-imposed',
    renderEngine: 'vector',
    duplexFlip: 'short-edge',
    dpi: 300,
    includeBleed: true,
    includeCropMarks: false,
    includeFoldMarks: true,
    includeSheetLabels: true,
    embedProjectSource: true,
    nupOnA4: true,
  };

  const blob = await exportChapbookToPdf(project, options, undefined, fonts);
  const bytes = new Uint8Array(await blob.arrayBuffer());

  // Verify A4 landscape N-up dimensions (2 sheets fit on 1 front + 1 back A4 sheet = 2 pages)
  const loaded = await PDFDocument.load(bytes);
  assert.equal(loaded.getPageCount(), 2);
  const pageSize = loaded.getPage(0).getSize();
  assert.ok(Math.abs((pageSize.width * 25.4) / 72 - 297) < 0.5);
  assert.ok(Math.abs((pageSize.height * 25.4) / 72 - 210) < 0.5);

  // Extract embedded project archive back
  const extracted = await extractProjectFromPdfBytes(bytes);
  assert.equal(extracted.project.title, 'Умный A9');
  assert.equal(extracted.project.settings.formatId, 'a8-half');
  assert.equal(extracted.project.pages[4].title, 'Первый стих');
  assert.equal(extracted.project.pages[4].body, 'Строка первая\nСтрока вторая');
  assert.equal(extracted.wasModifiedExternally, false);
});

test('extractProjectFromPdfBytes warns when PDF ModDate is significantly newer than export', async () => {
  const basePdf = await PDFDocument.create();
  basePdf.addPage([200, 200]);
  const raw = await basePdf.save();

  const project = createEmptyChapbookProject('Архив', 'Автор', 1);
  const smartBytes = await attachProjectAndApplyNup(raw, project, {
    mode: 'single-pages',
    renderEngine: 'vector',
    duplexFlip: 'short-edge',
    dpi: 300,
    includeBleed: false,
    includeCropMarks: false,
    includeFoldMarks: false,
    includeSheetLabels: false,
    embedProjectSource: true,
  });

  // Simulate external editor re-saving the PDF 10 minutes later
  const tampered = await PDFDocument.load(smartBytes, { updateMetadata: false });
  tampered.setModificationDate(new Date(Date.now() + 10 * 60 * 1000));
  const tamperedBytes = await tampered.save();

  const extracted = await extractProjectFromPdfBytes(tamperedBytes);
  assert.equal(extracted.wasModifiedExternally, true);
  assert.ok(extracted.warnings.length > 0);
});

test('exportChapbookToDocxBytes produces valid .docx readable by bulkImport parser', async () => {
  const project = createEmptyChapbookProject(
    'Стихи в Word',
    'А. Редактор',
    2,
    'local',
    'А. Редактор',
    'a7-half'
  );
  project.pages[4].title = 'Утренний свет';
  project.pages[4].body = 'За окном проснулся сад,\nПтицы тихо говорят.';

  const docxBytes = await exportChapbookToDocxBytes(project);
  assert.ok(docxBytes.byteLength > 1000, 'Expected non-trivial OOXML .docx buffer');

  const extractedText = extractStructuredTextFromDocx(docxBytes);
  assert.ok(extractedText.includes('Утренний свет'));
  assert.ok(extractedText.includes('За окном проснулся сад'));

  const parsedPoems = parseBulkPoemsFromText(extractedText);
  assert.ok(parsedPoems.some((p) => p.body.includes('Птицы тихо говорят')));
});

test('Model 2 trim-width creep narrows inner sheets while keeping cover full width and zero text shift', () => {
  const proj = createEmptyChapbookProject('Модель 2', 'Автор', 4, 'local', 'Автор', 'a7-half');
  // Unset creepMode now defaults to Model 2 (trim-width) with 1-row strip & 0 mm gap
  assert.equal(getEffectiveCreepMode(proj.settings), 'trim-width');
  const defCut = getEffectiveA4CutSettings(proj.settings);
  assert.equal(defCut.creepMode, 'trim-width');
  assert.equal(defCut.stripMode, true);
  assert.equal(defCut.nupGapMm, 0);

  proj.settings.creepPerSheetMm = 0.5;

  const s1 = computeSheetTrimDimensions(proj.settings, 0);
  const s4 = computeSheetTrimDimensions(proj.settings, 1.5);
  assert.equal(s1.sheetWidthMm, 105);
  assert.equal(s1.contentCreepShiftMm, 0);
  assert.equal(s1.widthReductionMm, 0);

  // Sheet 4: creep 1.5 mm per half-sheet => 3 mm narrower total spread
  assert.equal(s4.sheetWidthMm, 102);
  assert.equal(s4.pageWidthMm, 51);
  assert.equal(s4.contentCreepShiftMm, 0);
  assert.equal(s4.widthReductionMm, 3);

  // Sanitizer preserves Model 2 & custom cut-line settings safely
  const sanitized = sanitizeImportedChapbookProject({
    ...proj,
    settings: {
      ...proj.settings,
      creepMode: 'trim-width',
      cutLineStyle: 'dash-dot',
      cutLineWidthPt: 0.45,
      printerMarginMm: 10,
      nupGapMm: 0,
      nupStripMode: true,
      resizeStrategy: 'pad-margins',
    },
  });
  assert.equal(sanitized.settings.creepMode, 'trim-width');
  assert.equal(sanitized.settings.cutLineStyle, 'dash-dot');
  assert.equal(sanitized.settings.cutLineWidthPt, 0.45);
  assert.equal(sanitized.settings.printerMarginMm, 10);
  assert.equal(sanitized.settings.nupGapMm, 0);
  assert.equal(sanitized.settings.nupStripMode, true);
  assert.equal(sanitized.settings.resizeStrategy, 'pad-margins');
});

test('computeA4SheetsLayout packs variable-width Model 2 spreads flush in one row with exact duplex mirroring', () => {
  const inputs = [
    { sheetIndex: 1, widthMm: 92, heightMm: 74, trimWidthMm: 92, trimHeightMm: 74, creepOffsetMm: 0 },
    { sheetIndex: 2, widthMm: 89, heightMm: 74, trimWidthMm: 89, trimHeightMm: 74, creepOffsetMm: 1.5 },
    { sheetIndex: 3, widthMm: 86, heightMm: 74, trimWidthMm: 86, trimHeightMm: 74, creepOffsetMm: 3.0 },
  ];
  const plan = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 0,
    stripMode: true,
    allowRotation: true,
  });

  assert.equal(plan.stripMode, true);
  assert.equal(plan.rotated90, false);
  assert.equal(plan.rows, 1);
  assert.equal(plan.a4Sheets.length, 1);
  assert.equal(plan.hasAnyStepEdge, false, 'Unrotated constant-height horizontal strip must have zero staircase');

  const slots = plan.a4Sheets[0].slots;
  // Adjacent flush placement (gap = 0)
  assert.ok(Math.abs(slots[1].xMm - (slots[0].xMm + slots[0].placedWidthMm)) < 0.01);
  assert.ok(Math.abs(slots[2].xMm - (slots[1].xMm + slots[1].placedWidthMm)) < 0.01);
  // Shared top & bottom edges
  assert.equal(slots[0].yMm, slots[1].yMm);
  assert.equal(slots[1].yMm, slots[2].yMm);

  // Exact short-edge duplex mirroring around 297 mm center
  for (const slot of slots) {
    const back = mirrorA4SlotForBack(slot, plan.sheetWidthMm, plan.sheetHeightMm, 'short-edge');
    assert.ok(Math.abs(back.xMm + slot.placedWidthMm - (297 - slot.xMm)) < 0.002);
    assert.equal(back.yMm, slot.yMm);
  }
});

test('applyGeometryResize supports pad-margins (preserves text column) and reflow (preserves margins), plus A4 auto-fit', () => {
  const proj = createEmptyChapbookProject('AutoFit', 'Автор', 2, 'local', 'Автор', 'a7-half');
  const oldPageW = proj.settings.sheetWidthMm / 2;
  const oldTextW = oldPageW - proj.settings.marginInnerMm - proj.settings.marginOuterMm;
  const oldTextH = proj.settings.sheetHeightMm - proj.settings.marginTopMm - proj.settings.marginBottomMm;

  const padded = applyGeometryResize(proj.settings, 130, 90, 'pad-margins');
  const newPaddedPageW = (padded.sheetWidthMm ?? 0) / 2;
  const newPaddedTextW = newPaddedPageW - (padded.marginInnerMm ?? 0) - (padded.marginOuterMm ?? 0);
  const newPaddedTextH = (padded.sheetHeightMm ?? 0) - (padded.marginTopMm ?? 0) - (padded.marginBottomMm ?? 0);
  assert.ok(Math.abs(newPaddedTextW - oldTextW) < 0.25, 'pad-margins should keep text column width intact');
  assert.ok(Math.abs(newPaddedTextH - oldTextH) < 0.25, 'pad-margins should keep text block height intact');

  const reflowed = applyGeometryResize(proj.settings, 130, 90, 'reflow');
  assert.equal(reflowed.marginInnerMm, proj.settings.marginInnerMm);
  assert.equal(reflowed.marginOuterMm, proj.settings.marginOuterMm);
  assert.equal(reflowed.marginTopMm, proj.settings.marginTopMm);
  assert.equal(reflowed.marginBottomMm, proj.settings.marginBottomMm);

  const fitUniform = computeA4AutoFitTarget({
    baseSheetWidthMm: 105,
    baseSheetHeightMm: 74,
    bleedMm: 2,
    marginMm: 8,
    gapMm: 0,
    cols: 2,
    rows: 2,
    rotated90: false,
    mode: 'uniform',
  });
  assert.ok(fitUniform.targetSheetWidthMm > 105);
  assert.ok((fitUniform.targetSheetWidthMm + 4) * 2 <= 297 - 16 + 0.2);

  const fitY = computeA4AutoFitTarget({
    baseSheetWidthMm: 105,
    baseSheetHeightMm: 74,
    bleedMm: 2,
    marginMm: 8,
    gapMm: 0,
    cols: 2,
    rows: 2,
    rotated90: false,
    mode: 'fit-y',
  });
  assert.equal(fitY.targetSheetWidthMm, 105);
  assert.ok(fitY.targetSheetHeightMm > 74);
});

test('Model 2 strip PDF export embeds valid landscape A4 pages with custom cut-line settings', async () => {
  const fonts = loadNodeFonts();
  const project = createEmptyChapbookProject('A8 Модель 2', 'Автор', 3, 'local', 'Автор', 'a7-half');
  project.settings.creepMode = 'trim-width';
  project.settings.creepPerSheetMm = 0.6;
  project.settings.nupStripMode = true;
  project.settings.nupGapMm = 0;
  project.settings.printerMarginMm = 10;
  project.settings.cutLineStyle = 'dash-dot';
  project.settings.cutLineWidthPt = 0.45;
  project.settings.bleedMm = 0;
  project.pages[0].title = 'Обложка';

  const blob = await exportChapbookToPdf(
    project,
    {
      mode: 'duplex-imposed',
      renderEngine: 'vector',
      duplexFlip: 'short-edge',
      dpi: 300,
      includeBleed: false,
      includeCropMarks: true,
      includeFoldMarks: true,
      includeSheetLabels: true,
      nupOnA4: true,
      embedProjectSource: false,
    },
    undefined,
    fonts
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 4, '3 narrow A8 spreads -> 2 A4 landscape sheets (4 sides)');
  const sz = pdf.getPage(0).getSize();
  assert.ok(Math.abs(sz.width * (25.4 / 72) - 297) < 0.5);
  assert.ok(Math.abs(sz.height * (25.4 / 72) - 210) < 0.5);
  assert.match(pdf.getSubject() || '', /STRIP/);
});

test('repeat-columns packs identical copies per column/row with zero staircase on A9, A8, and rotated A7', () => {
  // A9 (74×52 mm), 3 sheets with Model 2 creep, 3 copies -> 3×3 = 9/A4 on 1 sheet
  const a9Inputs = [
    { sheetIndex: 1, widthMm: 74, heightMm: 52, trimWidthMm: 74, trimHeightMm: 52, creepOffsetMm: 0 },
    { sheetIndex: 2, widthMm: 72.8, heightMm: 52, trimWidthMm: 72.8, trimHeightMm: 52, creepOffsetMm: 0.6 },
    { sheetIndex: 3, widthMm: 71.6, heightMm: 52, trimWidthMm: 71.6, trimHeightMm: 52, creepOffsetMm: 1.2 },
  ];
  const a9Plan = computeA4SheetsLayout(a9Inputs, {
    marginMm: 8,
    gapMm: 0,
    layoutMode: 'repeat-columns',
    copies: 3,
    allowRotation: true,
  });
  assert.equal(a9Plan.layoutMode, 'repeat-columns');
  assert.equal(a9Plan.rotated90, false);
  assert.equal(a9Plan.cols, 3);
  assert.equal(a9Plan.rows, 3);
  assert.equal(a9Plan.perSheetMax, 9);
  assert.equal(a9Plan.a4Sheets.length, 1);
  assert.equal(a9Plan.totalCopiesPrinted, 3);
  assert.equal(a9Plan.spareCopies, 0);
  assert.equal(a9Plan.hasAnyStepEdge, false);
  // Every column contains 3 identical copies of the same sheet
  const a9Slots = a9Plan.a4Sheets[0].slots;
  assert.equal(a9Slots.length, 9);
  assert.deepEqual(a9Slots.slice(0, 3).map((s) => s.sheetIndex), [1, 1, 1]);
  assert.deepEqual(a9Slots.slice(3, 6).map((s) => s.sheetIndex), [2, 2, 2]);
  assert.deepEqual(a9Slots.slice(6, 9).map((s) => s.sheetIndex), [3, 3, 3]);
  // Duplex mirroring matches exact A4 center
  for (const slot of a9Slots) {
    const back = mirrorA4SlotForBack(slot, a9Plan.sheetWidthMm, a9Plan.sheetHeightMm, 'short-edge');
    assert.ok(Math.abs(back.xMm + slot.placedWidthMm - (297 - slot.xMm)) < 0.002);
    assert.equal(back.yMm, slot.yMm);
  }

  // A8 (105×74 mm), 2 sheets with Model 2 creep, 2 copies -> 2×2 = 4/A4 on 1 sheet
  const a8Inputs = [
    { sheetIndex: 1, widthMm: 105, heightMm: 74, trimWidthMm: 105, trimHeightMm: 74, creepOffsetMm: 0 },
    { sheetIndex: 2, widthMm: 103, heightMm: 74, trimWidthMm: 103, trimHeightMm: 74, creepOffsetMm: 1.0 },
  ];
  const a8Plan = computeA4SheetsLayout(a8Inputs, {
    marginMm: 8,
    gapMm: 0,
    layoutMode: 'repeat-columns',
    copies: 2,
    allowRotation: true,
  });
  assert.equal(a8Plan.rotated90, false);
  assert.equal(a8Plan.perSheetMax, 4);
  assert.equal(a8Plan.a4Sheets.length, 1);
  assert.equal(a8Plan.spareCopies, 0);
  assert.equal(a8Plan.hasAnyStepEdge, false);
  const a8Slots = a8Plan.a4Sheets[0].slots;
  assert.equal(a8Slots[0].xMm, a8Slots[1].xMm, 'Column 1 copies share exact X');
  assert.equal(a8Slots[0].placedWidthMm, a8Slots[1].placedWidthMm);
  assert.equal(a8Slots[2].xMm, a8Slots[3].xMm, 'Column 2 copies share exact X');
  assert.equal(a8Slots[0].yMm, a8Slots[2].yMm, 'Row 1 shares exact top Y');
  assert.equal(a8Slots[1].yMm, a8Slots[3].yMm, 'Row 2 shares exact top Y');

  // A8 (105×74 mm), 3 copies -> smart optimizer picks rotated 3×1 (2 A4, 0 spare, 0 staircase!)
  const a8Three = computeA4SheetsLayout(a8Inputs, {
    marginMm: 8,
    gapMm: 0,
    layoutMode: 'repeat-columns',
    copies: 3,
    allowRotation: true,
  });
  assert.equal(a8Three.rotated90, true);
  assert.equal(a8Three.totalCopiesPrinted, 3);
  assert.equal(a8Three.spareCopies, 0);
  assert.equal(a8Three.a4Sheets.length, 2);
  assert.equal(a8Three.hasAnyStepEdge, false);

  // Odd copy count when neither orientation divides evenly (A8, 5 copies -> 6 printed, 1 spare)
  const a8Five = computeA4SheetsLayout(a8Inputs, {
    marginMm: 8,
    gapMm: 0,
    layoutMode: 'repeat-columns',
    copies: 5,
    allowRotation: true,
  });
  assert.equal(a8Five.totalCopiesPrinted, 6);
  assert.equal(a8Five.spareCopies, 1);
  assert.equal(a8Five.hasAnyStepEdge, false);

  // A9 (74×52 mm), 2 sheets, 5 copies -> smart optimizer picks rotated 5×2 = 10/A4 (1 A4, 0 spare!)
  const a9Five = computeA4SheetsLayout(a9Inputs.slice(0, 2), {
    marginMm: 8,
    gapMm: 0,
    layoutMode: 'repeat-columns',
    copies: 5,
    allowRotation: true,
  });
  assert.equal(a9Five.rotated90, true);
  assert.equal(a9Five.cols, 5);
  assert.equal(a9Five.rows, 2);
  assert.equal(a9Five.perSheetMax, 10);
  assert.equal(a9Five.a4Sheets.length, 1);
  assert.equal(a9Five.spareCopies, 0);
  assert.equal(a9Five.hasAnyStepEdge, false);

  // A7 (148×105 mm, rotated 90° -> 105×148 mm), 2 identical copies side-by-side per A4 (zero staircase!)
  const a7Inputs = [
    { sheetIndex: 1, widthMm: 148, heightMm: 105, trimWidthMm: 148, trimHeightMm: 105, creepOffsetMm: 0 },
    { sheetIndex: 2, widthMm: 146, heightMm: 105, trimWidthMm: 146, trimHeightMm: 105, creepOffsetMm: 1.0 },
  ];
  const a7Plan = computeA4SheetsLayout(a7Inputs, {
    marginMm: 8,
    gapMm: 0,
    layoutMode: 'repeat-columns',
    copies: 2,
    allowRotation: true,
  });
  assert.equal(a7Plan.rotated90, true);
  assert.equal(a7Plan.cols, 2);
  assert.equal(a7Plan.rows, 1);
  assert.equal(a7Plan.a4Sheets.length, 2);
  assert.equal(a7Plan.spareCopies, 0);
  assert.equal(a7Plan.hasAnyStepEdge, false);
  assert.deepEqual(a7Plan.a4Sheets[0].slots.map((s) => s.sheetIndex), [1, 1]);
  assert.deepEqual(a7Plan.a4Sheets[0].slots.map((s) => s.copyIndex), [1, 2]);
  assert.deepEqual(a7Plan.a4Sheets[1].slots.map((s) => s.sheetIndex), [2, 2]);
});

test('sanitizer preserves nupLayoutMode and clamps nupCopies, and repeat-columns PDF export embeds REPEAT tag', async () => {
  const fonts = loadNodeFonts();
  const project = createEmptyChapbookProject('A8 Тираж', 'Автор', 2, 'local', 'Автор', 'a7-half');
  const sanitized = sanitizeImportedChapbookProject({
    ...project,
    settings: {
      ...project.settings,
      nupLayoutMode: 'repeat-columns',
      nupCopies: 250,
    },
  });
  assert.equal(sanitized.settings.nupLayoutMode, 'repeat-columns');
  assert.equal(sanitized.settings.nupCopies, 100);

  project.settings.creepMode = 'trim-width';
  project.settings.creepPerSheetMm = 0.5;
  project.settings.nupLayoutMode = 'repeat-columns';
  project.settings.nupCopies = 2;
  project.settings.nupGapMm = 0;
  project.settings.bleedMm = 0;
  project.pages[0].title = 'Обложка';

  const blob = await exportChapbookToPdf(
    project,
    {
      mode: 'duplex-imposed',
      renderEngine: 'vector',
      duplexFlip: 'short-edge',
      dpi: 300,
      includeBleed: false,
      includeCropMarks: true,
      includeFoldMarks: true,
      includeSheetLabels: true,
      nupOnA4: true,
      embedProjectSource: false,
    },
    undefined,
    fonts
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 2, '2 A8 sheets × 2 copies = 1 A4 landscape sheet (2 sides)');
  assert.match(pdf.getSubject() || '', /REPEATx2/);
});

test('computeA4SheetsLayout honors corner anchors, clamps offsets, and mirrors cleanly on short-edge back', () => {
  const inputs = [
    { sheetIndex: 1, widthMm: 105, heightMm: 74, trimWidthMm: 105, trimHeightMm: 74, creepOffsetMm: 0 },
    { sheetIndex: 2, widthMm: 104, heightMm: 74, trimWidthMm: 104, trimHeightMm: 74, creepOffsetMm: 0.5 },
  ];

  // Bottom-left anchor with 0,0 offset
  const bl = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 0,
    anchor: 'bottom-left',
    anchorOffsetXMm: 0,
    anchorOffsetYMm: 0,
    layoutMode: 'repeat-columns',
    copies: 2,
    allowRotation: true,
  });
  const blSheet = bl.a4Sheets[0];
  const blMinX = Math.min(...blSheet.slots.map((s) => s.xMm));
  const blMaxY = Math.max(...blSheet.slots.map((s) => s.yMm + s.placedHeightMm));
  assert.ok(Math.abs(blMinX - 8) < 0.05, `Expected left edge at margin 8mm, got ${blMinX}`);
  assert.ok(Math.abs(blMaxY - (210 - 8)) < 0.05, `Expected bottom edge at 202mm, got ${blMaxY}`);

  // Short-edge mirror flips bottom-left block strictly to bottom-right printable corner
  const backSlots = blSheet.slots.map((slot) =>
    mirrorA4SlotForBack(slot, 297, 210, 'short-edge')
  );
  const backMaxX = Math.max(...backSlots.map((p, i) => p.xMm + blSheet.slots[i].placedWidthMm));
  const backMaxY = Math.max(...backSlots.map((p, i) => p.yMm + blSheet.slots[i].placedHeightMm));
  assert.ok(Math.abs(backMaxX - (297 - 8)) < 0.05, `Expected mirrored right edge at 289mm, got ${backMaxX}`);
  assert.ok(Math.abs(backMaxY - (210 - 8)) < 0.05, `Expected mirrored bottom edge at 202mm, got ${backMaxY}`);

  // Custom offset (10, 5)
  const blOffset = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 0,
    anchor: 'bottom-left',
    anchorOffsetXMm: 10,
    anchorOffsetYMm: 5,
    layoutMode: 'repeat-columns',
    copies: 2,
    allowRotation: true,
  });
  const offSheet = blOffset.a4Sheets[0];
  const offMinX = Math.min(...offSheet.slots.map((s) => s.xMm));
  const offMaxY = Math.max(...offSheet.slots.map((s) => s.yMm + s.placedHeightMm));
  assert.ok(Math.abs(offMinX - 18) < 0.05, `Expected left edge at 18mm, got ${offMinX}`);
  assert.ok(Math.abs(offMaxY - (210 - 13)) < 0.05, `Expected bottom edge at 197mm, got ${offMaxY}`);

  // Huge offset clamps inside printable area (never exits margins)
  const blClamped = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 0,
    anchor: 'bottom-left',
    anchorOffsetXMm: 200,
    anchorOffsetYMm: 150,
    layoutMode: 'repeat-columns',
    copies: 2,
    allowRotation: true,
  });
  const clSheet = blClamped.a4Sheets[0];
  const clMaxX = Math.max(...clSheet.slots.map((s) => s.xMm + s.placedWidthMm));
  const clMinY = Math.min(...clSheet.slots.map((s) => s.yMm));
  assert.ok(Math.abs(clMaxX - (297 - 8)) < 0.05, `Clamped right edge should hit 289mm, got ${clMaxX}`);
  assert.ok(Math.abs(clMinY - 8) < 0.05, `Clamped top edge should hit 8mm, got ${clMinY}`);

  // Strip & Grid modes honor top-right anchor
  const stripTR = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 2,
    anchor: 'top-right',
    anchorOffsetXMm: 4,
    anchorOffsetYMm: 3,
    layoutMode: 'strip',
    allowRotation: true,
  });
  const stMaxX = Math.max(...stripTR.a4Sheets[0].slots.map((s) => s.xMm + s.placedWidthMm));
  const stMinY = Math.min(...stripTR.a4Sheets[0].slots.map((s) => s.yMm));
  assert.ok(Math.abs(stMaxX - (297 - 12)) < 0.05);
  assert.ok(Math.abs(stMinY - 11) < 0.05);

  const gridTR = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 2,
    anchor: 'top-right',
    anchorOffsetXMm: 0,
    anchorOffsetYMm: 0,
    layoutMode: 'grid',
    allowRotation: true,
  });
  const grMaxX = Math.max(...gridTR.a4Sheets[0].slots.map((s) => s.xMm + s.placedWidthMm));
  const grMinY = Math.min(...gridTR.a4Sheets[0].slots.map((s) => s.yMm));
  // Uniform grid cell [184..289] sits flush at 289; narrower 104mm Model 2 spread centers with 0.5mm inset
  assert.ok(Math.abs(grMaxX - (297 - 8 - 0.5)) < 0.05, `Expected 288.5, got ${grMaxX}`);
  assert.ok(Math.abs(grMinY - 8) < 0.05);

  const gridBR = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 2,
    anchor: 'bottom-right',
    anchorOffsetXMm: 0,
    anchorOffsetYMm: 0,
    layoutMode: 'grid',
    allowRotation: true,
  });
  const brMaxY = Math.max(...gridBR.a4Sheets[0].slots.map((s) => s.yMm + s.placedHeightMm));
  assert.ok(Math.abs(brMaxY - (210 - 8)) < 0.05, `Expected single occupied row bottom at 202, got ${brMaxY}`);
});

test('computeA4ExtendedCutGuides stays within printable bounds, avoids artwork, and mirrors symmetrically', () => {
  const bleedMm = 2;
  const inputs = [
    { sheetIndex: 1, widthMm: 109, heightMm: 78, trimWidthMm: 105, trimHeightMm: 74, creepOffsetMm: 0 },
    { sheetIndex: 2, widthMm: 108, heightMm: 78, trimWidthMm: 104, trimHeightMm: 74, creepOffsetMm: 0.5 },
  ];
  const plan = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 3,
    anchor: 'bottom-left',
    anchorOffsetXMm: 6,
    anchorOffsetYMm: 4,
    layoutMode: 'repeat-columns',
    copies: 2,
    allowRotation: true,
  });
  const slots = plan.a4Sheets[0].slots;

  const frontGuides = computeA4ExtendedCutGuides({
    slots,
    sheetWidthMm: 297,
    sheetHeightMm: 210,
    marginMm: 8,
    bleedMm,
    side: 'front',
    duplexFlip: 'short-edge',
  });
  const backGuides = computeA4ExtendedCutGuides({
    slots,
    sheetWidthMm: 297,
    sheetHeightMm: 210,
    marginMm: 8,
    bleedMm,
    side: 'back',
    duplexFlip: 'short-edge',
  });

  assert.ok(frontGuides.length >= 6, 'Should produce outer and interior gap cut guides');
  assert.equal(frontGuides.length, backGuides.length, 'Mirrored back should have matching guide count');

  // Every segment stays inside [8, 289] × [8, 202] and never crosses inside any slot's bleed box
  for (const seg of frontGuides) {
    assert.ok(seg.x1Mm >= 8 - 0.01 && seg.x2Mm <= 289 + 0.01, `X out of margin: ${JSON.stringify(seg)}`);
    assert.ok(seg.y1Mm >= 8 - 0.01 && seg.y2Mm <= 202 + 0.01, `Y out of margin: ${JSON.stringify(seg)}`);

    const isVert = Math.abs(seg.x1Mm - seg.x2Mm) < 0.01;
    for (const s of slots) {
      const bx1 = s.xMm;
      const by1 = s.yMm;
      const bx2 = s.xMm + s.placedWidthMm;
      const by2 = s.yMm + s.placedHeightMm;
      if (isVert) {
        if (seg.x1Mm > bx1 + 0.01 && seg.x1Mm < bx2 - 0.01) {
          const overlapsY = seg.y2Mm > by1 + 0.01 && seg.y1Mm < by2 - 0.01;
          assert.equal(overlapsY, false, `Vertical guide crossed bleed rect: ${JSON.stringify(seg)}`);
        }
      } else {
        if (seg.y1Mm > by1 + 0.01 && seg.y1Mm < by2 - 0.01) {
          const overlapsX = seg.x2Mm > bx1 + 0.01 && seg.x1Mm < bx2 - 0.01;
          assert.equal(overlapsX, false, `Horizontal guide crossed bleed rect: ${JSON.stringify(seg)}`);
        }
      }
    }
  }

  // Exact short-edge X symmetry check
  const frontSig = frontGuides
    .map((g) => `${(297 - g.x2Mm).toFixed(2)},${g.y1Mm.toFixed(2)}->${(297 - g.x1Mm).toFixed(2)},${g.y2Mm.toFixed(2)}`)
    .sort();
  const backSig = backGuides
    .map((g) => `${g.x1Mm.toFixed(2)},${g.y1Mm.toFixed(2)}->${g.x2Mm.toFixed(2)},${g.y2Mm.toFixed(2)}`)
    .sort();
  assert.deepEqual(backSig, frontSig);

  // Flush layout deduplicates shared seam X coordinates cleanly
  const flushPlan = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 0,
    anchor: 'center',
    layoutMode: 'repeat-columns',
    copies: 2,
    allowRotation: true,
  });
  const flushGuides = computeA4ExtendedCutGuides({
    slots: flushPlan.a4Sheets[0].slots,
    sheetWidthMm: 297,
    sheetHeightMm: 210,
    marginMm: 8,
    bleedMm: 0,
    side: 'front',
    duplexFlip: 'short-edge',
  });
  const uniqueKeys = new Set(
    flushGuides.map((g) => `${g.x1Mm},${g.y1Mm},${g.x2Mm},${g.y2Mm}`)
  );
  assert.equal(uniqueKeys.size, flushGuides.length, 'Flush seam guides must be deduplicated');
});

test('sanitizer clamps A4 anchor settings and PDF export records BL+offset tag', async () => {
  const fonts = loadNodeFonts();
  const project = createEmptyChapbookProject('A8 Угол', 'Автор', 2, 'local', 'Автор', 'a7-half');
  const sanitized = sanitizeImportedChapbookProject({
    ...project,
    settings: {
      ...project.settings,
      cutLinesExtendToMargin: false,
      nupAnchor: 'bottom-left',
      nupAnchorOffsetXMm: 999,
      nupAnchorOffsetYMm: -5,
    },
  });
  assert.equal(sanitized.settings.cutLinesExtendToMargin, false);
  assert.equal(sanitized.settings.nupAnchor, 'bottom-left');
  assert.equal(sanitized.settings.nupAnchorOffsetXMm, 200);
  assert.equal(sanitized.settings.nupAnchorOffsetYMm, 0);

  const effDefault = getEffectiveA4CutSettings(project.settings);
  assert.equal(effDefault.cutLinesExtendToMargin, true);
  assert.equal(effDefault.anchor, 'center');
  assert.equal(effDefault.anchorOffsetXMm, 0);
  assert.equal(effDefault.anchorOffsetYMm, 0);

  project.settings.nupLayoutMode = 'repeat-columns';
  project.settings.nupCopies = 2;
  project.settings.nupGapMm = 2;
  project.settings.nupAnchor = 'bottom-left';
  project.settings.nupAnchorOffsetXMm = 10;
  project.settings.nupAnchorOffsetYMm = 5;
  project.settings.cutLinesExtendToMargin = true;
  project.pages[0].title = 'Привязка к углу';

  const blob = await exportChapbookToPdf(
    project,
    {
      mode: 'duplex-imposed',
      renderEngine: 'vector',
      duplexFlip: 'short-edge',
      dpi: 300,
      includeBleed: true,
      includeCropMarks: true,
      includeFoldMarks: true,
      includeSheetLabels: true,
      nupOnA4: true,
      embedProjectSource: false,
    },
    undefined,
    fonts
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 2);
  assert.match(pdf.getSubject() || '', /BL\+10\/5/);
});

test('shared-cut defaults, sanitizer validation, edge exposure, and deduplicated seam lines', () => {
  const proj = createEmptyChapbookProject('Один рез', 'Автор', 2, 'local', 'Автор', 'a7-half');
  proj.settings.bleedMm = 2;
  proj.settings.nupGapMm = 4;

  // Defaults: shared-cut, inner seam lines off, outer bleed off, effective gap = 0 (saved nupGapMm untouched)
  const effDef = getEffectiveA4CutSettings(proj.settings);
  assert.equal(effDef.cutMode, 'shared-cut');
  assert.equal(effDef.sharedCutInnerLine, false);
  assert.equal(effDef.sharedCutOuterBleed, false);
  assert.equal(effDef.nupGapMm, 4);
  assert.equal(effDef.effectiveGapMm, 0);

  // Switching to with-bleed restores saved gap
  const effBleed = getEffectiveA4CutSettings({ ...proj.settings, nupCutMode: 'with-bleed' });
  assert.equal(effBleed.cutMode, 'with-bleed');
  assert.equal(effBleed.effectiveGapMm, 4);

  // Sanitizer preserves valid fields and rejects invalid nupCutMode
  const sanitizedValid = sanitizeImportedChapbookProject({
    ...proj,
    settings: {
      ...proj.settings,
      nupCutMode: 'with-bleed',
      nupSharedCutInnerLine: true,
      nupSharedCutOuterBleed: true,
    },
  });
  assert.equal(sanitizedValid.settings.nupCutMode, 'with-bleed');
  assert.equal(sanitizedValid.settings.nupSharedCutInnerLine, true);
  assert.equal(sanitizedValid.settings.nupSharedCutOuterBleed, true);

  const sanitizedInvalid = sanitizeImportedChapbookProject({
    ...proj,
    settings: {
      ...proj.settings,
      nupCutMode: 'invalid-mode' as never,
    },
  });
  assert.equal(sanitizedInvalid.settings.nupCutMode, undefined);

  // 2×2 flush grid edge exposure & deduplicated shared seam lines
  const inputs = [
    { sheetIndex: 1, widthMm: 105, heightMm: 74, trimWidthMm: 105, trimHeightMm: 74, creepOffsetMm: 0 },
    { sheetIndex: 2, widthMm: 105, heightMm: 74, trimWidthMm: 105, trimHeightMm: 74, creepOffsetMm: 0 },
  ];
  const plan = computeA4SheetsLayout(inputs, {
    marginMm: 8,
    gapMm: 0,
    layoutMode: 'repeat-columns',
    copies: 2,
    allowRotation: true,
  });
  const slots = plan.a4Sheets[0].slots;
  assert.equal(slots.length, 4);

  const trimRects = slots.map((s) => ({
    tx1: s.xMm,
    ty1: s.yMm,
    tx2: s.xMm + s.placedWidthMm,
    ty2: s.yMm + s.placedHeightMm,
  }));
  const exposures = computeSlotEdgeExposure(trimRects);
  // Top-left (col 0, row 0): touches right & bottom only
  assert.deepEqual(exposures[0], { hasLeft: false, hasRight: true, hasTop: false, hasBottom: true });
  // Bottom-left (col 0, row 1): touches right & top only
  assert.deepEqual(exposures[1], { hasLeft: false, hasRight: true, hasTop: true, hasBottom: false });
  // Top-right (col 1, row 0): touches left & bottom only
  assert.deepEqual(exposures[2], { hasLeft: true, hasRight: false, hasTop: false, hasBottom: true });
  // Bottom-right (col 1, row 1): touches left & top only
  assert.deepEqual(exposures[3], { hasLeft: true, hasRight: false, hasTop: true, hasBottom: false });

  // Deduplicated inner seam lines: 3 vertical lines + 3 horizontal lines = 6 total (never doubled)
  const innerLines = computeA4SharedCutInnerLines({
    slots,
    sheetWidthMm: 297,
    sheetHeightMm: 210,
    side: 'front',
    duplexFlip: 'short-edge',
    slotBleedMm: 0,
  });
  assert.equal(innerLines.length, 6, `Expected 6 merged unique seam segments, got ${innerLines.length}`);
  const keys = new Set(innerLines.map((l) => `${l.x1Mm},${l.y1Mm}->${l.x2Mm},${l.y2Mm}`));
  assert.equal(keys.size, 6);

  // Outer-only bleed guides stay outside exposed outer bleed perimeter (2mm) and never cross artwork
  const outerBleedMm = 2;
  const guidesWithOuter = computeA4ExtendedCutGuides({
    slots,
    sheetWidthMm: 297,
    sheetHeightMm: 210,
    marginMm: 8,
    bleedMm: 0,
    outerBleedMm,
    side: 'front',
    duplexFlip: 'short-edge',
  });
  assert.ok(guidesWithOuter.length >= 6);
  const blockMinX = Math.min(...trimRects.map((r) => r.tx1)) - outerBleedMm;
  const blockMaxX = Math.max(...trimRects.map((r) => r.tx2)) + outerBleedMm;
  const blockMinY = Math.min(...trimRects.map((r) => r.ty1)) - outerBleedMm;
  const blockMaxY = Math.max(...trimRects.map((r) => r.ty2)) + outerBleedMm;
  for (const seg of guidesWithOuter) {
    assert.ok(seg.x1Mm >= 8 - 0.01 && seg.x2Mm <= 289 + 0.01);
    assert.ok(seg.y1Mm >= 8 - 0.01 && seg.y2Mm <= 202 + 0.01);
    const isVert = Math.abs(seg.x1Mm - seg.x2Mm) < 0.01;
    if (isVert && seg.x1Mm > blockMinX + 0.01 && seg.x1Mm < blockMaxX - 0.01) {
      assert.equal(
        seg.y2Mm > blockMinY + 0.01 && seg.y1Mm < blockMaxY - 0.01,
        false,
        `Vertical guide entered outer bleed box: ${JSON.stringify(seg)}`
      );
    }
    if (!isVert && seg.y1Mm > blockMinY + 0.01 && seg.y1Mm < blockMaxY - 0.01) {
      assert.equal(
        seg.x2Mm > blockMinX + 0.01 && seg.x1Mm < blockMaxX - 0.01,
        false,
        `Horizontal guide entered outer bleed box: ${JSON.stringify(seg)}`
      );
    }
  }
});

test('shared-cut PDF exports tag 1CUT / 1CUT+OBL while keeping saved bleedMm untouched', async () => {
  const fonts = loadNodeFonts();
  const base = createEmptyChapbookProject('A8 Один рез', 'Автор', 2, 'local', 'Автор', 'a7-half');
  base.settings.bleedMm = 2;
  base.settings.nupGapMm = 3;
  base.settings.nupLayoutMode = 'repeat-columns';
  base.settings.nupCopies = 2;
  base.pages[0].title = 'Обложка';

  const baseOpts: PdfExportOptions = {
    mode: 'duplex-imposed',
    renderEngine: 'vector',
    duplexFlip: 'short-edge',
    dpi: 300,
    includeBleed: true,
    includeCropMarks: true,
    includeFoldMarks: true,
    includeSheetLabels: true,
    nupOnA4: true,
    embedProjectSource: false,
  };

  // 1. Default shared-cut (no outer bleed, no inner line) -> 1CUT tag, bleedMm preserved
  const blob1 = await exportChapbookToPdf(base, baseOpts, undefined, fonts);
  const pdf1 = await PDFDocument.load(new Uint8Array(await blob1.arrayBuffer()));
  assert.equal(pdf1.getPageCount(), 2);
  assert.match(pdf1.getSubject() || '', /\b1CUT\b/);
  assert.doesNotMatch(pdf1.getSubject() || '', /1CUT\+OBL/);
  assert.equal(base.settings.bleedMm, 2);
  assert.equal(base.settings.nupGapMm, 3);

  // 2. Shared-cut with outer-only bleed + inner seam lines -> 1CUT+OBL tag
  const blob2 = await exportChapbookToPdf(
    {
      ...base,
      settings: {
        ...base.settings,
        nupCutMode: 'shared-cut',
        nupSharedCutOuterBleed: true,
        nupSharedCutInnerLine: true,
      },
    },
    baseOpts,
    undefined,
    fonts
  );
  const pdf2 = await PDFDocument.load(new Uint8Array(await blob2.arrayBuffer()));
  assert.equal(pdf2.getPageCount(), 2);
  assert.match(pdf2.getSubject() || '', /1CUT\+OBL/);

  // 3. Explicit with-bleed mode -> no 1CUT tag
  const blob3 = await exportChapbookToPdf(
    {
      ...base,
      settings: {
        ...base.settings,
        nupCutMode: 'with-bleed',
      },
    },
    baseOpts,
    undefined,
    fonts
  );
  const pdf3 = await PDFDocument.load(new Uint8Array(await blob3.arrayBuffer()));
  assert.equal(pdf3.getPageCount(), 2);
  assert.doesNotMatch(pdf3.getSubject() || '', /1CUT/);
});


