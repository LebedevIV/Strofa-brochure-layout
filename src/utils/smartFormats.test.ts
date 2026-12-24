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
  computeA4SheetsLayout,
  computeNupGrid,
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

