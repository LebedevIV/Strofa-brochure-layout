import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCutLineDashPattern,
  CURRENT_CUT_LINE_STYLE_VERSION,
  deleteCutLinePreset,
  getActiveDefaultCutLinePreset,
  loadCutLinePresets,
  saveCutLinePreset,
  setDefaultCutLinePreset,
} from './cutLinePresets';
import {
  getEffectiveA4CutSettings,
  resolvePageMargins,
  sanitizeImportedChapbookProject,
  sanitizePageStyle,
} from './imposition';
import { analyzePrinterEdgeSafety, computeA4SheetsLayout } from './pdfProjectArchive';
import { createEmptyChapbookProject } from '../data/defaultChapbook';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
  return store;
}

test('buildCutLineDashPattern creates dense round dots by default and scales gapPt', () => {
  const dense = buildCutLineDashPattern('dotted', 0.45, 0.9);
  assert.equal(dense.lineCap, 'round');
  assert.deepEqual(dense.dashArray, [0.05, 1.35]);

  const spaced = buildCutLineDashPattern('dotted', 0.45, 3.0);
  assert.equal(spaced.lineCap, 'round');
  assert.deepEqual(spaced.dashArray, [0.05, 3.45]);

  const dashed = buildCutLineDashPattern('dashed', 0.3, 4.2);
  assert.equal(dashed.lineCap, 'butt');
  assert.deepEqual(dashed.dashArray, [2.5, 4.2]);

  const dashDot = buildCutLineDashPattern('dash-dot', 0.3, 2.1);
  assert.equal(dashDot.lineCap, 'round');
  assert.deepEqual(dashDot.dashArray, [4.0, 2.1, 0.6, 2.1]);

  const solid = buildCutLineDashPattern('solid', 0.3, 1.5);
  assert.equal(solid.dashArray, undefined);
});

test('legacy pre-v2 dashed cut line migrates to dense dotted, while v2 explicit dashed stays dashed', () => {
  const proj = createEmptyChapbookProject('Тест', 'Автор');
  const legacySettings = {
    ...proj.settings,
    cutLineStyle: 'dashed' as const,
    cutLineStyleVersion: undefined,
  };
  const effLegacy = getEffectiveA4CutSettings(legacySettings);
  assert.equal(effLegacy.cutLineStyle, 'dotted');
  assert.equal(effLegacy.cutLineGapPt, 0.9);

  const sanitizedLegacy = sanitizeImportedChapbookProject({
    ...proj,
    settings: legacySettings,
  });
  assert.ok(sanitizedLegacy);
  assert.equal(sanitizedLegacy.settings.cutLineStyle, 'dotted');
  assert.equal(sanitizedLegacy.settings.cutLineStyleVersion, CURRENT_CUT_LINE_STYLE_VERSION);

  const explicitV2 = {
    ...proj.settings,
    cutLineStyle: 'dashed' as const,
    cutLineGapPt: 2.5,
    cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
  };
  const effExplicit = getEffectiveA4CutSettings(explicitV2);
  assert.equal(effExplicit.cutLineStyle, 'dashed');
  assert.equal(effExplicit.cutLineGapPt, 2.5);

  const sanitizedV2 = sanitizeImportedChapbookProject({
    ...proj,
    settings: explicitV2,
  });
  assert.ok(sanitizedV2);
  assert.equal(sanitizedV2.settings.cutLineStyle, 'dashed');
  assert.equal(sanitizedV2.settings.cutLineGapPt, 2.5);
});

test('resolvePageMargins inherits document defaults and highlights per-page overrides', () => {
  const proj = createEmptyChapbookProject('Поля', 'Автор');
  const page = proj.pages[0];
  const base = resolvePageMargins(page, proj.settings);
  assert.equal(base.hasAnyOverride, false);
  assert.equal(base.topMm, proj.settings.marginTopMm);

  const overriddenPage = {
    ...page,
    style: sanitizePageStyle({ marginTopMm: 18, marginOuterMm: 4, marginInnerMm: 999 }),
  };
  assert.equal(overriddenPage.style.marginInnerMm, 60);
  const res = resolvePageMargins(overriddenPage, proj.settings);
  assert.equal(res.hasAnyOverride, true);
  assert.equal(res.overridden.top, true);
  assert.equal(res.overridden.outer, true);
  assert.equal(res.overridden.bottom, false);
  assert.equal(res.topMm, 18);
  assert.equal(res.outerMm, 4);
  assert.equal(res.bottomMm, proj.settings.marginBottomMm);
});

test('analyzePrinterEdgeSafety detects rotated edges, headers, non-white backgrounds, and full-bleed', () => {
  const proj = createEmptyChapbookProject('Край', 'Автор', 1, 'local', 'Автор', 'a6-half');
  proj.settings.marginTopMm = 4;
  proj.settings.marginBottomMm = 4;
  proj.settings.marginOuterMm = 4;
  proj.settings.marginInnerMm = 6;
  proj.settings.headerText = 'Колонтитул';
  proj.settings.showPageNumbers = true;
  proj.pages[0] = {
    ...proj.pages[0],
    style: { backgroundColor: '#F5E6D3', showHeader: true },
  };
  proj.pages[1] = {
    ...proj.pages[1],
    illustration: {
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidth: 400,
      naturalHeight: 400,
      placement: 'full-bleed',
      scalePercent: 100,
      opacity: 1,
    },
  };

  const plan = computeA4SheetsLayout(
    [
      {
        sheetIndex: 1,
        widthMm: proj.settings.sheetWidthMm,
        heightMm: proj.settings.sheetHeightMm,
        trimWidthMm: proj.settings.sheetWidthMm,
        trimHeightMm: proj.settings.sheetHeightMm,
        creepOffsetMm: 0,
      },
    ],
    {
      marginMm: 0,
      gapMm: 0,
      anchor: 'bottom-left',
      anchorOffsetXMm: 0,
      anchorOffsetYMm: 0,
      layoutMode: 'strip',
      copies: 1,
      allowRotation: true,
    }
  );

  const report = analyzePrinterEdgeSafety({
    pages: proj.pages,
    settings: proj.settings,
    plan,
    printerMarginMm: 6,
    duplexFlip: 'short-edge',
  });

  assert.equal(report.hasIssues, true);
  assert.ok(report.flushEdgesCount > 0);
  assert.ok(report.issues.some((i) => i.kind === 'background'));
  assert.ok(report.issues.some((i) => i.kind === 'full-bleed'));
  assert.ok(report.issues.some((i) => i.kind === 'text-margin'));
  assert.ok(report.issues.some((i) => i.kind === 'footer'));
  assert.ok(report.recommendedMarginsMm.bottom > 6);
  assert.ok(report.recommendedMarginsMm.outer > 6);
});

test('cutLinePresets saves, applies default flag, and deletes cleanly', () => {
  installMemoryLocalStorage();
  assert.equal(loadCutLinePresets().length, 0);

  saveCutLinePreset({
    name: 'Очень плотные точки',
    style: 'dotted',
    widthPt: 0.45,
    gapPt: 0.6,
    setAsDefault: true,
  });
  const afterSave = loadCutLinePresets();
  assert.equal(afterSave.length, 1);
  assert.equal(getActiveDefaultCutLinePreset()?.name, 'Очень плотные точки');

  saveCutLinePreset({
    name: 'Редкий пунктир',
    style: 'dashed',
    widthPt: 0.35,
    gapPt: 3.5,
  });
  const two = loadCutLinePresets();
  assert.equal(two.length, 2);
  const dashedPreset = two.find((p) => p.name === 'Редкий пунктир')!;
  setDefaultCutLinePreset(dashedPreset.id);
  assert.equal(getActiveDefaultCutLinePreset()?.id, dashedPreset.id);

  deleteCutLinePreset(dashedPreset.id);
  assert.equal(getActiveDefaultCutLinePreset(), null);
  assert.equal(loadCutLinePresets().length, 1);
});
