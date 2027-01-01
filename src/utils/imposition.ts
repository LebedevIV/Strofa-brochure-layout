import type {
  A4AnchorPosition,
  A4CutMode,
  A4LayoutMode,
  A4ResizeStrategy,
  BookletSettings,
  BookletSpread,
  ChapbookPage,
  CreepMode,
  CutLineStyle,
  ImpositionSheet,
  PageIllustration,
  PageStyleOverrides,
  PaperFormatId,
} from '../types/chapbook';
import { CHAPBOOK_FONTS, PAPER_FORMATS } from '../types/chapbook';
import {
  CURRENT_CUT_LINE_STYLE_VERSION,
  getDefaultCutLineGapPt,
  getDefaultCutLineWidthPt,
} from './cutLinePresets';

export const MIN_SHEETS = 1;
export const MAX_SHEETS = 25;

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function calculateTotalPages(sheetCount: number): number {
  const safeSheets = Math.round(clampNumber(sheetCount, MIN_SHEETS, MAX_SHEETS));
  return safeSheets * 4;
}

export function calculateSheetCountFromPages(desiredPages: number): number {
  const safePages = clampNumber(Math.ceil(desiredPages), MIN_SHEETS * 4, MAX_SHEETS * 4);
  return Math.ceil(safePages / 4);
}

export interface PrintGeometryMm {
  sheetWidthMm: number;
  sheetHeightMm: number;
  pageWidthMm: number;
  pageHeightMm: number;
  bleedMm: number;
  cropMarginMm: number;
  totalCreepMm: number;
  pdfSheetWidthMm: number;
  pdfSheetHeightMm: number;
}

export function computePrintGeometry(
  settings: BookletSettings,
  options?: { includeBleed?: boolean; includeCropMarks?: boolean }
): PrintGeometryMm {
  const sheetWidthMm = clampNumber(settings.sheetWidthMm, 45, 600);
  const sheetHeightMm = clampNumber(settings.sheetHeightMm, 45, 600);
  const pageWidthMm = sheetWidthMm / 2;
  const pageHeightMm = sheetHeightMm;
  const bleedMm = options?.includeBleed === false ? 0 : clampNumber(settings.bleedMm, 0, 15);
  const cropMarginMm = options?.includeCropMarks ? 8 : 0;
  const safeSheets = Math.round(clampNumber(settings.sheetCount, MIN_SHEETS, MAX_SHEETS));
  const totalCreepMm = Number(((safeSheets - 1) * clampNumber(settings.creepPerSheetMm, 0, 5)).toFixed(2));

  return {
    sheetWidthMm,
    sheetHeightMm,
    pageWidthMm,
    pageHeightMm,
    bleedMm,
    cropMarginMm,
    totalCreepMm,
    pdfSheetWidthMm: sheetWidthMm + (bleedMm + cropMarginMm) * 2,
    pdfSheetHeightMm: sheetHeightMm + (bleedMm + cropMarginMm) * 2,
  };
}

export interface SheetTrimDimensionsMm {
  sheetWidthMm: number;
  sheetHeightMm: number;
  pageWidthMm: number;
  pageHeightMm: number;
  /** Inward text shift applied inside the page renderer (0 in Model 2 because fore-edge is physically trimmed narrower). */
  contentCreepShiftMm: number;
  /** Total trim reduction across the spread width (2 × creepOffsetMm in Model 2, 0 in Model 1). */
  widthReductionMm: number;
}

export function getEffectiveCreepMode(settings: Pick<BookletSettings, 'creepMode'>): CreepMode {
  return settings.creepMode === 'shift-content' ? 'shift-content' : 'trim-width';
}

export function isValidCutLineStyle(value: unknown): value is CutLineStyle {
  return (
    value === 'dotted' ||
    value === 'dashed' ||
    value === 'dash-dot' ||
    value === 'solid' ||
    value === 'corner-ticks' ||
    value === 'none'
  );
}

export function isValidA4LayoutMode(value: unknown): value is A4LayoutMode {
  return value === 'repeat-columns' || value === 'strip' || value === 'grid';
}

export function isValidA4AnchorPosition(value: unknown): value is A4AnchorPosition {
  return (
    value === 'center' ||
    value === 'top-left' ||
    value === 'top-right' ||
    value === 'bottom-left' ||
    value === 'bottom-right'
  );
}

export function isValidA4CutMode(value: unknown): value is A4CutMode {
  return value === 'shared-cut' || value === 'with-bleed';
}

export interface EffectiveA4CutSettings {
  cutMode: A4CutMode;
  sharedCutInnerLine: boolean;
  sharedCutOuterBleed: boolean;
  cutLineStyle: CutLineStyle;
  cutLineWidthPt: number;
  cutLineGapPt: number;
  cutLinesExtendToMargin: boolean;
  printerMarginMm: number;
  nupUsePrinterMarginsAsPageMargins: boolean;
  nupGapMm: number; // Saved gap (used in 'with-bleed')
  effectiveGapMm: number; // 0 in 'shared-cut', nupGapMm in 'with-bleed'
  layoutMode: A4LayoutMode;
  copies: number;
  stripMode: boolean;
  anchor: A4AnchorPosition;
  anchorOffsetXMm: number;
  anchorOffsetYMm: number;
  creepMode: CreepMode;
}

export function getEffectiveA4CutSettings(
  settings: BookletSettings,
  overrides?: {
    nupCutMode?: A4CutMode;
    nupSharedCutInnerLine?: boolean;
    nupSharedCutOuterBleed?: boolean;
    cutLineStyle?: CutLineStyle;
    cutLineWidthPt?: number;
    cutLineGapPt?: number;
    cutLinesExtendToMargin?: boolean;
    printerMarginMm?: number;
    nupUsePrinterMarginsAsPageMargins?: boolean;
    nupGapMm?: number;
    nupStripMode?: boolean;
    nupLayoutMode?: A4LayoutMode;
    nupCopies?: number;
    nupAnchor?: A4AnchorPosition;
    nupAnchorOffsetXMm?: number;
    nupAnchorOffsetYMm?: number;
    creepMode?: CreepMode;
  }
): EffectiveA4CutSettings {
  const creepMode = overrides?.creepMode ?? getEffectiveCreepMode(settings);
  const rawCutMode = overrides?.nupCutMode ?? settings.nupCutMode;
  const cutMode: A4CutMode = isValidA4CutMode(rawCutMode) ? rawCutMode : 'shared-cut';
  const sharedCutInnerLine =
    overrides?.nupSharedCutInnerLine !== undefined
      ? Boolean(overrides.nupSharedCutInnerLine)
      : Boolean(settings.nupSharedCutInnerLine);
  const sharedCutOuterBleed =
    overrides?.nupSharedCutOuterBleed !== undefined
      ? Boolean(overrides.nupSharedCutOuterBleed)
      : Boolean(settings.nupSharedCutOuterBleed);
  const isLegacyStyleVersion =
    (settings.cutLineStyleVersion ?? 0) < CURRENT_CUT_LINE_STYLE_VERSION;
  const rawStyle = overrides?.cutLineStyle ?? settings.cutLineStyle;
  let cutLineStyle: CutLineStyle;
  if (isValidCutLineStyle(rawStyle)) {
    // Migrate legacy projects (pre-v2) using old 'dashed' default to dense 'dotted'
    cutLineStyle =
      overrides?.cutLineStyle === undefined && isLegacyStyleVersion && rawStyle === 'dashed'
        ? 'dotted'
        : rawStyle;
  } else {
    cutLineStyle = settings.showCropMarks ? 'dotted' : 'none';
  }
  const cutLineWidthPt = Number(
    clampNumber(
      overrides?.cutLineWidthPt ??
        settings.cutLineWidthPt ??
        getDefaultCutLineWidthPt(cutLineStyle),
      0.1,
      1.2
    ).toFixed(2)
  );
  const cutLineGapPt = Number(
    clampNumber(
      overrides?.cutLineGapPt ??
        settings.cutLineGapPt ??
        getDefaultCutLineGapPt(cutLineStyle),
      0.4,
      8
    ).toFixed(2)
  );
  const cutLinesExtendToMargin =
    overrides?.cutLinesExtendToMargin !== undefined
      ? Boolean(overrides.cutLinesExtendToMargin)
      : settings.cutLinesExtendToMargin !== undefined
        ? Boolean(settings.cutLinesExtendToMargin)
        : true;
  const printerMarginMm = Number(
    clampNumber(overrides?.printerMarginMm ?? settings.printerMarginMm ?? 8, 0, 25).toFixed(1)
  );
  const nupUsePrinterMarginsAsPageMargins =
    overrides?.nupUsePrinterMarginsAsPageMargins !== undefined
      ? Boolean(overrides.nupUsePrinterMarginsAsPageMargins)
      : Boolean(settings.nupUsePrinterMarginsAsPageMargins);
  const defaultGap = creepMode === 'trim-width' ? 0 : 3;
  const nupGapMm = Number(
    clampNumber(overrides?.nupGapMm ?? settings.nupGapMm ?? defaultGap, 0, 12).toFixed(1)
  );
  const effectiveGapMm = cutMode === 'shared-cut' ? 0 : nupGapMm;

  let layoutMode: A4LayoutMode;
  if (isValidA4LayoutMode(overrides?.nupLayoutMode)) {
    layoutMode = overrides.nupLayoutMode;
  } else if (overrides?.nupStripMode !== undefined) {
    layoutMode = overrides.nupStripMode ? 'strip' : 'grid';
  } else if (isValidA4LayoutMode(settings.nupLayoutMode)) {
    layoutMode = settings.nupLayoutMode;
  } else if (settings.nupStripMode !== undefined) {
    layoutMode = settings.nupStripMode ? 'strip' : 'grid';
  } else {
    layoutMode = creepMode === 'trim-width' ? 'strip' : 'grid';
  }

  const rawCopies = overrides?.nupCopies ?? settings.nupCopies;
  const copies =
    layoutMode === 'repeat-columns'
      ? Math.round(clampNumber(rawCopies ?? 2, 1, 100))
      : 1;

  const rawAnchor = overrides?.nupAnchor ?? settings.nupAnchor;
  const anchor: A4AnchorPosition = isValidA4AnchorPosition(rawAnchor) ? rawAnchor : 'center';
  const anchorOffsetXMm = Number(
    clampNumber(overrides?.nupAnchorOffsetXMm ?? settings.nupAnchorOffsetXMm ?? 0, 0, 200).toFixed(1)
  );
  const anchorOffsetYMm = Number(
    clampNumber(overrides?.nupAnchorOffsetYMm ?? settings.nupAnchorOffsetYMm ?? 0, 0, 150).toFixed(1)
  );

  return {
    cutMode,
    sharedCutInnerLine,
    sharedCutOuterBleed,
    cutLineStyle,
    cutLineWidthPt,
    cutLineGapPt,
    cutLinesExtendToMargin,
    printerMarginMm,
    nupUsePrinterMarginsAsPageMargins,
    nupGapMm,
    effectiveGapMm,
    layoutMode,
    copies,
    stripMode: layoutMode === 'strip',
    anchor,
    anchorOffsetXMm,
    anchorOffsetYMm,
    creepMode,
  };
}

/**
 * Computes physical sheet & page trim dimensions for a given sheet's creep offset.
 * - Model 1 ('shift-content'): uniform sheet width, text shifted inward by creepOffsetMm.
 * - Model 2 ('trim-width'): inner sheets physically narrowed by creepOffsetMm per fore-edge
 *   (2×creepOffsetMm total) so folded sheets align flush without trimming the fore-edge.
 */
export function computeSheetTrimDimensions(
  settings: BookletSettings,
  creepOffsetMm: number,
  creepModeOverride?: CreepMode
): SheetTrimDimensionsMm {
  const baseSheetW = clampNumber(settings.sheetWidthMm, 45, 600);
  const baseSheetH = clampNumber(settings.sheetHeightMm, 45, 600);
  const basePageW = baseSheetW / 2;
  const creepMode = creepModeOverride ?? getEffectiveCreepMode(settings);
  const safeCreep = clampNumber(creepOffsetMm, 0, 40);

  if (creepMode === 'trim-width' && safeCreep > 0) {
    const minPageW = Math.min(basePageW, 15);
    const maxReduction = Math.max(0, basePageW - minPageW);
    const perHalfReduction = Math.min(safeCreep, maxReduction);
    const pageWidthMm = Number((basePageW - perHalfReduction).toFixed(2));
    const sheetWidthMm = Number((pageWidthMm * 2).toFixed(2));
    return {
      sheetWidthMm,
      sheetHeightMm: baseSheetH,
      pageWidthMm,
      pageHeightMm: baseSheetH,
      contentCreepShiftMm: 0,
      widthReductionMm: Number((perHalfReduction * 2).toFixed(2)),
    };
  }

  return {
    sheetWidthMm: baseSheetW,
    sheetHeightMm: baseSheetH,
    pageWidthMm: basePageW,
    pageHeightMm: baseSheetH,
    contentCreepShiftMm: creepMode === 'trim-width' ? 0 : safeCreep,
    widthReductionMm: 0,
  };
}

/**
 * Resizes the booklet sheet geometry cleanly WITHOUT distorting fonts or illustrations.
 * - 'pad-margins': adds/removes width & height evenly in margins so the text column stays identical.
 * - 'reflow': keeps margins intact (safely clamped if shrinking) so text naturally reflows.
 */
export function applyGeometryResize(
  settings: BookletSettings,
  targetSheetWidthMm: number,
  targetSheetHeightMm: number,
  strategy: A4ResizeStrategy
): Partial<BookletSettings> {
  const newSheetW = Number(clampNumber(targetSheetWidthMm, 45, 600).toFixed(1));
  const newSheetH = Number(clampNumber(targetSheetHeightMm, 45, 600).toFixed(1));
  const oldPageW = clampNumber(settings.sheetWidthMm, 45, 600) / 2;
  const oldSheetH = clampNumber(settings.sheetHeightMm, 45, 600);
  const newPageW = newSheetW / 2;

  const deltaPageW = newPageW - oldPageW;
  const deltaH = newSheetH - oldSheetH;
  const minMargin = newPageW < 45 || newSheetH < 60 ? 2 : 3;
  const minTextW = Math.min(18, newPageW * 0.45);
  const minTextH = Math.min(20, newSheetH * 0.45);

  let marginInnerMm = settings.marginInnerMm;
  let marginOuterMm = settings.marginOuterMm;
  let marginTopMm = settings.marginTopMm;
  let marginBottomMm = settings.marginBottomMm;

  if (strategy === 'pad-margins') {
    marginInnerMm = settings.marginInnerMm + deltaPageW / 2;
    marginOuterMm = settings.marginOuterMm + deltaPageW / 2;
    marginTopMm = settings.marginTopMm + deltaH / 2;
    marginBottomMm = settings.marginBottomMm + deltaH / 2;
  }

  // Clamp margins safely so text box never collapses
  marginInnerMm = Math.max(minMargin, marginInnerMm);
  marginOuterMm = Math.max(minMargin, marginOuterMm);
  marginTopMm = Math.max(minMargin, marginTopMm);
  marginBottomMm = Math.max(minMargin, marginBottomMm);

  const maxHorizMargins = Math.max(minMargin * 2, newPageW - minTextW);
  const horizSum = marginInnerMm + marginOuterMm;
  if (horizSum > maxHorizMargins) {
    const scale = maxHorizMargins / horizSum;
    marginInnerMm *= scale;
    marginOuterMm *= scale;
  }

  const maxVertMargins = Math.max(minMargin * 2, newSheetH - minTextH);
  const vertSum = marginTopMm + marginBottomMm;
  if (vertSum > maxVertMargins) {
    const scale = maxVertMargins / vertSum;
    marginTopMm *= scale;
    marginBottomMm *= scale;
  }

  const round1 = (v: number) => Number(v.toFixed(1));
  return {
    formatId: 'custom',
    sheetWidthMm: newSheetW,
    sheetHeightMm: newSheetH,
    marginInnerMm: round1(marginInnerMm),
    marginOuterMm: round1(marginOuterMm),
    marginTopMm: round1(marginTopMm),
    marginBottomMm: round1(marginBottomMm),
    resizeStrategy: strategy,
  };
}

/**
 * Computes saddle-stitch (в накидку / скобой по сгибу) imposition for N folded sheets.
 * Sheet 1 is outermost (Front: [totalPages | 1], Back: [2 | totalPages - 1]).
 * Last sheet is innermost centerfold (Back: [totalPages/2 | totalPages/2 + 1]).
 */
export function calculateSaddleStitchImposition(
  sheetCount: number,
  creepPerSheetMm = 0
): ImpositionSheet[] {
  const safeSheets = Math.round(clampNumber(sheetCount, MIN_SHEETS, MAX_SHEETS));
  const totalPages = safeSheets * 4;
  const safeCreep = clampNumber(creepPerSheetMm, 0, 5);
  const sheets: ImpositionSheet[] = [];

  for (let k = 0; k < safeSheets; k += 1) {
    const frontLeft = totalPages - 2 * k;
    const frontRight = 2 * k + 1;
    const backLeft = 2 * k + 2;
    const backRight = totalPages - 2 * k - 1;

    sheets.push({
      sheetIndex: k + 1,
      front: {
        leftPage: frontLeft,
        rightPage: frontRight,
      },
      back: {
        leftPage: backLeft,
        rightPage: backRight,
      },
      creepOffsetMm: Number((k * safeCreep).toFixed(2)),
      isCenterfold: k === safeSheets - 1,
    });
  }

  return sheets;
}

/**
 * Computes reader spreads for WYSIWYG editing and 3D booklet flipping:
 * Spread 0: Front Cover (null | 1)
 * Spreads 1..(totalPages/2 - 1): Interior spreads (2|3, 4|5, ...)
 * Final spread: Back Cover (totalPages | null)
 */
export function getBookletSpreads(totalPages: number): BookletSpread[] {
  const safePages = Math.max(4, Math.ceil(totalPages / 4) * 4);
  const spreads: BookletSpread[] = [];

  spreads.push({
    spreadIndex: 0,
    leftPage: null,
    rightPage: 1,
    label: 'Обложка (стр. 1)',
  });

  let idx = 1;
  for (let left = 2; left < safePages; left += 2) {
    spreads.push({
      spreadIndex: idx,
      leftPage: left,
      rightPage: left + 1,
      label: `Разворот ${left}–${left + 1}`,
    });
    idx += 1;
  }

  spreads.push({
    spreadIndex: idx,
    leftPage: safePages,
    rightPage: null,
    label: `Задняя обложка (стр. ${safePages})`,
  });

  return spreads;
}

/**
 * Finds which physical sheet and side a given 1-indexed page sits on,
 * returning its creep offset and whether it is a left (verso/even) or right (recto/odd) page.
 */
export function getPageSheetPosition(
  pageNumber: number,
  sheetCount: number,
  creepPerSheetMm: number
): {
  sheetIndex: number;
  side: 'front' | 'back';
  half: 'left' | 'right';
  creepOffsetMm: number;
} | null {
  const sheets = calculateSaddleStitchImposition(sheetCount, creepPerSheetMm);
  for (const sheet of sheets) {
    if (sheet.front.leftPage === pageNumber) {
      return { sheetIndex: sheet.sheetIndex, side: 'front', half: 'left', creepOffsetMm: sheet.creepOffsetMm };
    }
    if (sheet.front.rightPage === pageNumber) {
      return { sheetIndex: sheet.sheetIndex, side: 'front', half: 'right', creepOffsetMm: sheet.creepOffsetMm };
    }
    if (sheet.back.leftPage === pageNumber) {
      return { sheetIndex: sheet.sheetIndex, side: 'back', half: 'left', creepOffsetMm: sheet.creepOffsetMm };
    }
    if (sheet.back.rightPage === pageNumber) {
      return { sheetIndex: sheet.sheetIndex, side: 'back', half: 'right', creepOffsetMm: sheet.creepOffsetMm };
    }
  }
  return null;
}

export function createBlankPage(pageNumber: number): ChapbookPage {
  return {
    pageNumber,
    kind: 'poem',
    title: '',
    epigraph: '',
    body: '',
    footerNote: '',
    style: {},
  };
}

/**
 * Resizes the page array cleanly when the user changes folded sheet count.
 * Keeps existing pages up to the new total and moves the back cover to the final page if shrinking/expanding.
 */
export function resizePagesForSheetCount(
  existingPages: ChapbookPage[],
  newSheetCount: number
): ChapbookPage[] {
  const targetCount = calculateTotalPages(newSheetCount);
  const byNumber = new Map<number, ChapbookPage>();
  for (const p of existingPages) {
    byNumber.set(p.pageNumber, p);
  }

  const oldLastPage = existingPages.length > 0 ? existingPages[existingPages.length - 1] : null;
  const oldColophon = existingPages.length > 1 ? existingPages[existingPages.length - 2] : null;

  const result: ChapbookPage[] = [];
  for (let num = 1; num <= targetCount; num += 1) {
    const found = byNumber.get(num);
    if (found) {
      result.push({ ...found, pageNumber: num });
    } else {
      result.push(createBlankPage(num));
    }
  }

  // Relocate back cover and colophon to the new final pages when resizing in either direction
  if (targetCount !== existingPages.length && oldLastPage) {
    const lastIsCoverOrColophon =
      oldLastPage.kind === 'cover' || oldLastPage.kind === 'colophon';
    if (lastIsCoverOrColophon && oldLastPage.pageNumber !== targetCount) {
      result[targetCount - 1] = { ...oldLastPage, pageNumber: targetCount };
      if (oldLastPage.pageNumber <= targetCount) {
        result[oldLastPage.pageNumber - 1] = createBlankPage(oldLastPage.pageNumber);
      }
    }
    if (
      oldColophon &&
      oldColophon.kind === 'colophon' &&
      oldColophon.pageNumber !== targetCount - 1 &&
      targetCount >= 4
    ) {
      result[targetCount - 2] = { ...oldColophon, pageNumber: targetCount - 1 };
      if (oldColophon.pageNumber <= targetCount) {
        result[oldColophon.pageNumber - 1] = createBlankPage(oldColophon.pageNumber);
      }
    }
  }

  return result;
}

export interface ResolvedPageStyle {
  fontFamily: string;
  cssFontFamily: string;
  headingFontFamily: string;
  cssHeadingFontFamily: string;
  fontSizePt: number;
  titleFontSizePt: number;
  lineHeight: number;
  align: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'center' | 'bottom';
  textColor: string;
  accentColor: string;
  backgroundColor: string;
  ornament: 'none' | 'asterism' | 'fleuron' | 'rule' | 'diamond' | 'frame';
  showPageNumber: boolean;
  showHeader: boolean;
  headerText: string;
  letterSpacingEm: number;
  dropCap: boolean;
}

export function resolveFontCssFamily(fontName: string): string {
  const found = CHAPBOOK_FONTS.find((f) => f.id === fontName || f.name === fontName);
  return found ? found.cssFamily : "'Cormorant Garamond', Georgia, serif";
}

export interface ResolvedPageMargins {
  topMm: number;
  bottomMm: number;
  innerMm: number;
  outerMm: number;
  overridden: {
    top: boolean;
    bottom: boolean;
    inner: boolean;
    outer: boolean;
  };
  hasAnyOverride: boolean;
}

/**
 * Resolves effective page margins with per-page overrides inheriting from booklet defaults.
 */
export function resolvePageMargins(
  page: Pick<ChapbookPage, 'style'>,
  settings: Pick<BookletSettings, 'marginTopMm' | 'marginBottomMm' | 'marginInnerMm' | 'marginOuterMm'>
): ResolvedPageMargins {
  const st = page.style || {};
  const hasTop = typeof st.marginTopMm === 'number' && Number.isFinite(st.marginTopMm);
  const hasBottom = typeof st.marginBottomMm === 'number' && Number.isFinite(st.marginBottomMm);
  const hasInner = typeof st.marginInnerMm === 'number' && Number.isFinite(st.marginInnerMm);
  const hasOuter = typeof st.marginOuterMm === 'number' && Number.isFinite(st.marginOuterMm);

  return {
    topMm: hasTop ? clampNumber(st.marginTopMm as number, 0, 60) : settings.marginTopMm,
    bottomMm: hasBottom ? clampNumber(st.marginBottomMm as number, 0, 60) : settings.marginBottomMm,
    innerMm: hasInner ? clampNumber(st.marginInnerMm as number, 0, 60) : settings.marginInnerMm,
    outerMm: hasOuter ? clampNumber(st.marginOuterMm as number, 0, 60) : settings.marginOuterMm,
    overridden: {
      top: hasTop,
      bottom: hasBottom,
      inner: hasInner,
      outer: hasOuter,
    },
    hasAnyOverride: hasTop || hasBottom || hasInner || hasOuter,
  };
}

export function resolvePageStyle(
  page: ChapbookPage,
  settings: BookletSettings
): ResolvedPageStyle {
  const st: PageStyleOverrides = page.style || {};
  const fontFamily = st.fontFamily || settings.defaultFont;
  const headingFontFamily = st.fontFamily || settings.headingFont || fontFamily;
  const isSpecial = page.kind === 'cover' || page.kind === 'title' || page.kind === 'blank';

  return {
    fontFamily,
    cssFontFamily: resolveFontCssFamily(fontFamily),
    headingFontFamily,
    cssHeadingFontFamily: resolveFontCssFamily(headingFontFamily),
    fontSizePt: st.fontSizePt ?? settings.defaultFontSizePt,
    titleFontSizePt: st.titleFontSizePt ?? Math.round((st.fontSizePt ?? settings.defaultFontSizePt) * 1.45),
    lineHeight: st.lineHeight ?? settings.defaultLineHeight,
    align: st.align ?? (page.kind === 'cover' || page.kind === 'title' || page.kind === 'epigraph' ? 'center' : 'left'),
    verticalAlign: st.verticalAlign ?? (page.kind === 'cover' || page.kind === 'title' || page.kind === 'epigraph' ? 'center' : 'top'),
    textColor: st.textColor || settings.defaultTextColor,
    accentColor: st.accentColor || '#B4532A',
    backgroundColor: st.backgroundColor || settings.paperTint,
    ornament: st.ornament ?? (page.kind === 'cover' ? 'frame' : page.kind === 'poem' ? 'asterism' : 'none'),
    showPageNumber: st.showPageNumber ?? (settings.showPageNumbers && !isSpecial),
    showHeader: st.showHeader ?? (!isSpecial && settings.headerText.trim().length > 0),
    headerText: st.customHeader !== undefined ? st.customHeader : settings.headerText,
    letterSpacingEm: st.letterSpacingEm ?? 0,
    dropCap: st.dropCap ?? false,
  };
}

export function getRecommendedSettingsForFormat(
  formatId: PaperFormatId
): Partial<BookletSettings> {
  const preset = PAPER_FORMATS.find((f) => f.id === formatId);
  if (!preset || formatId === 'custom') {
    return { formatId };
  }
  return {
    formatId,
    sheetWidthMm: preset.sheetWidthMm,
    sheetHeightMm: preset.sheetHeightMm,
    marginTopMm: preset.recommendedMarginsMm.top,
    marginBottomMm: preset.recommendedMarginsMm.bottom,
    marginInnerMm: preset.recommendedMarginsMm.inner,
    marginOuterMm: preset.recommendedMarginsMm.outer,
    defaultFontSizePt: preset.recommendedFontSizePt,
    bleedMm: preset.recommendedBleedMm,
  };
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const SAFE_RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 4 && value.length <= 16 && HEX_COLOR_RE.test(value);
}

export function isSafeRasterImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && SAFE_RASTER_DATA_URL_RE.test(value);
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
    return bytes;
  }
  throw new Error('Secure random generator is unavailable in this environment.');
}

/**
 * Strips prototype-pollution keys (__proto__, constructor, prototype) recursively from parsed JSON.
 */
export function stripDangerousKeys<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_JSON_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys((value as Record<string, unknown>)[key]);
  }
  return clean as T;
}

/**
 * Strips undefined keys and invalid color strings from style overrides so Firestore rules & setDoc stay strictly compliant.
 */
export function sanitizePageStyle(style: PageStyleOverrides): PageStyleOverrides {
  const clean: PageStyleOverrides = {};
  if (style.fontFamily !== undefined && typeof style.fontFamily === 'string') {
    clean.fontFamily = style.fontFamily.slice(0, 64);
  }
  if (style.fontSizePt !== undefined) clean.fontSizePt = clampNumber(style.fontSizePt, 3.5, 36);
  if (style.titleFontSizePt !== undefined) clean.titleFontSizePt = clampNumber(style.titleFontSizePt, 4.5, 48);
  if (style.lineHeight !== undefined) clean.lineHeight = clampNumber(style.lineHeight, 1.0, 3.0);
  if (style.align === 'left' || style.align === 'center' || style.align === 'right') clean.align = style.align;
  if (style.verticalAlign === 'top' || style.verticalAlign === 'center' || style.verticalAlign === 'bottom') {
    clean.verticalAlign = style.verticalAlign;
  }
  if (isValidHexColor(style.textColor)) clean.textColor = style.textColor;
  if (isValidHexColor(style.accentColor)) clean.accentColor = style.accentColor;
  if (isValidHexColor(style.backgroundColor)) clean.backgroundColor = style.backgroundColor;
  if (
    style.ornament === 'none' ||
    style.ornament === 'asterism' ||
    style.ornament === 'fleuron' ||
    style.ornament === 'rule' ||
    style.ornament === 'diamond' ||
    style.ornament === 'frame'
  ) {
    clean.ornament = style.ornament;
  }
  if (style.showPageNumber !== undefined) clean.showPageNumber = Boolean(style.showPageNumber);
  if (style.showHeader !== undefined) clean.showHeader = Boolean(style.showHeader);
  if (style.customHeader !== undefined && typeof style.customHeader === 'string') {
    clean.customHeader = style.customHeader.slice(0, 120);
  }
  if (style.letterSpacingEm !== undefined) clean.letterSpacingEm = clampNumber(style.letterSpacingEm, -0.05, 0.4);
  if (style.dropCap !== undefined) clean.dropCap = Boolean(style.dropCap);
  if (typeof style.marginTopMm === 'number' && Number.isFinite(style.marginTopMm)) {
    clean.marginTopMm = Number(clampNumber(style.marginTopMm, 0, 60).toFixed(1));
  }
  if (typeof style.marginBottomMm === 'number' && Number.isFinite(style.marginBottomMm)) {
    clean.marginBottomMm = Number(clampNumber(style.marginBottomMm, 0, 60).toFixed(1));
  }
  if (typeof style.marginInnerMm === 'number' && Number.isFinite(style.marginInnerMm)) {
    clean.marginInnerMm = Number(clampNumber(style.marginInnerMm, 0, 60).toFixed(1));
  }
  if (typeof style.marginOuterMm === 'number' && Number.isFinite(style.marginOuterMm)) {
    clean.marginOuterMm = Number(clampNumber(style.marginOuterMm, 0, 60).toFixed(1));
  }
  return clean;
}

export function sanitizePageIllustration(
  illustration: PageIllustration | null | undefined,
  maxDataUrlLen = 220000
): PageIllustration | null {
  if (!illustration || !illustration.dataUrl || typeof illustration.dataUrl !== 'string') {
    return null;
  }
  if (illustration.dataUrl.length > maxDataUrlLen) {
    return null;
  }
  if (!isSafeRasterImageDataUrl(illustration.dataUrl)) {
    return null;
  }
  const placement =
    illustration.placement === 'top' ||
    illustration.placement === 'bottom' ||
    illustration.placement === 'background' ||
    illustration.placement === 'full-bleed'
      ? illustration.placement
      : 'top';
  const clean: PageIllustration = {
    dataUrl: illustration.dataUrl,
    naturalWidth: Math.round(clampNumber(illustration.naturalWidth, 16, 12000)),
    naturalHeight: Math.round(clampNumber(illustration.naturalHeight, 16, 12000)),
    placement,
    scalePercent: Math.round(clampNumber(illustration.scalePercent, 20, 100)),
    opacity: Number(clampNumber(illustration.opacity, 0.08, 1).toFixed(2)),
  };
  if (typeof illustration.caption === 'string' && illustration.caption.trim()) {
    clean.caption = illustration.caption.trim().slice(0, 160);
  }
  return clean;
}

/**
 * Sanitizes an untrusted ChapbookProject loaded from an external .json or Smart PDF file.
 * Strips dangerous prototype keys, invalid illustration schemes, and malformed colors.
 */
export function sanitizeImportedChapbookProject<T extends {
  settings: BookletSettings;
  pages: ChapbookPage[];
}>(rawProject: T): T {
  const safe = stripDangerousKeys(rawProject);
  const safePaperTint = isValidHexColor(safe.settings.paperTint)
    ? safe.settings.paperTint
    : '#FAF7F0';
  const safeDefaultTextColor = isValidHexColor(safe.settings.defaultTextColor)
    ? safe.settings.defaultTextColor
    : '#1D1B18';

  const safePages = safe.pages.slice(0, MAX_SHEETS * 4).map((p, idx) => ({
    ...p,
    pageNumber:
      typeof p.pageNumber === 'number' && Number.isFinite(p.pageNumber)
        ? Math.round(clampNumber(p.pageNumber, 1, MAX_SHEETS * 4))
        : idx + 1,
    kind:
      p.kind === 'cover' ||
      p.kind === 'title' ||
      p.kind === 'poem' ||
      p.kind === 'epigraph' ||
      p.kind === 'colophon' ||
      p.kind === 'blank'
        ? p.kind
        : 'poem',
    title: typeof p.title === 'string' ? p.title.slice(0, 200) : '',
    epigraph: typeof p.epigraph === 'string' ? p.epigraph.slice(0, 500) : '',
    body: typeof p.body === 'string' ? p.body.slice(0, 12000) : '',
    footerNote: typeof p.footerNote === 'string' ? p.footerNote.slice(0, 200) : '',
    style: sanitizePageStyle(p.style && typeof p.style === 'object' ? p.style : {}),
    illustration: sanitizePageIllustration(p.illustration, 220000),
  }));

  const safeCreepMode: CreepMode | undefined =
    safe.settings.creepMode === 'trim-width' || safe.settings.creepMode === 'shift-content'
      ? safe.settings.creepMode
      : undefined;
  const rawCutStyle = isValidCutLineStyle(safe.settings.cutLineStyle)
    ? safe.settings.cutLineStyle
    : undefined;
  const safeStyleVersion =
    typeof safe.settings.cutLineStyleVersion === 'number' && Number.isFinite(safe.settings.cutLineStyleVersion)
      ? Math.round(clampNumber(safe.settings.cutLineStyleVersion, 1, 10))
      : undefined;
  const didMigrateLegacyDashed =
    (safeStyleVersion ?? 0) < CURRENT_CUT_LINE_STYLE_VERSION && rawCutStyle === 'dashed';
  const safeCutLineStyle: CutLineStyle | undefined = didMigrateLegacyDashed
    ? 'dotted'
    : rawCutStyle;
  const effectiveStyleVersion = didMigrateLegacyDashed
    ? CURRENT_CUT_LINE_STYLE_VERSION
    : safeStyleVersion;
  const safeResizeStrategy: A4ResizeStrategy | undefined =
    safe.settings.resizeStrategy === 'pad-margins' || safe.settings.resizeStrategy === 'reflow'
      ? safe.settings.resizeStrategy
      : undefined;

  const safeLayoutMode: A4LayoutMode | undefined = isValidA4LayoutMode(
    safe.settings.nupLayoutMode
  )
    ? safe.settings.nupLayoutMode
    : undefined;
  const safeAnchor: A4AnchorPosition | undefined = isValidA4AnchorPosition(safe.settings.nupAnchor)
    ? safe.settings.nupAnchor
    : undefined;
  const safeCutMode: A4CutMode | undefined = isValidA4CutMode(safe.settings.nupCutMode)
    ? safe.settings.nupCutMode
    : undefined;

  const { nupCutMode: _rawCutMode, ...baseSettings } = safe.settings;
  void _rawCutMode;

  return {
    ...safe,
    settings: {
      ...baseSettings,
      paperTint: safePaperTint,
      defaultTextColor: safeDefaultTextColor,
      ...(safeCreepMode ? { creepMode: safeCreepMode } : {}),
      ...(safeCutLineStyle ? { cutLineStyle: safeCutLineStyle } : {}),
      ...(effectiveStyleVersion ? { cutLineStyleVersion: effectiveStyleVersion } : {}),
      ...(typeof safe.settings.cutLineWidthPt === 'number'
        ? { cutLineWidthPt: Number(clampNumber(safe.settings.cutLineWidthPt, 0.1, 1.2).toFixed(2)) }
        : {}),
      ...(typeof safe.settings.cutLineGapPt === 'number' && Number.isFinite(safe.settings.cutLineGapPt)
        ? { cutLineGapPt: Number(clampNumber(safe.settings.cutLineGapPt, 0.4, 8).toFixed(2)) }
        : {}),
      ...(typeof safe.settings.cutLinesExtendToMargin === 'boolean'
        ? { cutLinesExtendToMargin: safe.settings.cutLinesExtendToMargin }
        : {}),
      ...(typeof safe.settings.printerMarginMm === 'number'
        ? { printerMarginMm: Number(clampNumber(safe.settings.printerMarginMm, 0, 25).toFixed(1)) }
        : {}),
      ...(typeof safe.settings.nupUsePrinterMarginsAsPageMargins === 'boolean'
        ? { nupUsePrinterMarginsAsPageMargins: safe.settings.nupUsePrinterMarginsAsPageMargins }
        : {}),
      ...(typeof safe.settings.nupGapMm === 'number'
        ? { nupGapMm: Number(clampNumber(safe.settings.nupGapMm, 0, 12).toFixed(1)) }
        : {}),
      ...(typeof safe.settings.nupStripMode === 'boolean'
        ? { nupStripMode: safe.settings.nupStripMode }
        : {}),
      ...(safeLayoutMode ? { nupLayoutMode: safeLayoutMode } : {}),
      ...(typeof safe.settings.nupCopies === 'number' && Number.isFinite(safe.settings.nupCopies)
        ? { nupCopies: Math.round(clampNumber(safe.settings.nupCopies, 1, 100)) }
        : {}),
      ...(safeAnchor ? { nupAnchor: safeAnchor } : {}),
      ...(typeof safe.settings.nupAnchorOffsetXMm === 'number' &&
      Number.isFinite(safe.settings.nupAnchorOffsetXMm)
        ? { nupAnchorOffsetXMm: Number(clampNumber(safe.settings.nupAnchorOffsetXMm, 0, 200).toFixed(1)) }
        : {}),
      ...(typeof safe.settings.nupAnchorOffsetYMm === 'number' &&
      Number.isFinite(safe.settings.nupAnchorOffsetYMm)
        ? { nupAnchorOffsetYMm: Number(clampNumber(safe.settings.nupAnchorOffsetYMm, 0, 150).toFixed(1)) }
        : {}),
      ...(safeCutMode ? { nupCutMode: safeCutMode } : {}),
      ...(typeof safe.settings.nupSharedCutInnerLine === 'boolean'
        ? { nupSharedCutInnerLine: safe.settings.nupSharedCutInnerLine }
        : {}),
      ...(typeof safe.settings.nupSharedCutOuterBleed === 'boolean'
        ? { nupSharedCutOuterBleed: safe.settings.nupSharedCutOuterBleed }
        : {}),
      ...(safeResizeStrategy ? { resizeStrategy: safeResizeStrategy } : {}),
      ...(typeof safe.settings.headingFont === 'string' &&
      safe.settings.headingFont.trim().length > 0 &&
      CHAPBOOK_FONTS.some((f) => f.id === safe.settings.headingFont?.trim())
        ? { headingFont: safe.settings.headingFont.trim() }
        : {}),
      ...(typeof safe.settings.signatureSizePages === 'number' &&
      [0, 8, 12, 16, 20, 24].includes(safe.settings.signatureSizePages)
        ? { signatureSizePages: safe.settings.signatureSizePages }
        : {}),
    },
    pages: safePages,
  };
}

export interface SignatureGroupPlan {
  signatureIndex: number; // 1-based
  startPage: number; // first real page in signature
  endPage: number; // last real page in signature
  pageCount: number; // padded multiple of 4
  sheetCount: number; // physical sheets inside this signature
  trailingBlankPages: number;
  sheets: ImpositionSheet[];
}

/**
 * Splits a booklet of 4..100 pages into multiple thread-sewn signatures
 * (e.g. 16 pp = 4 sheets each) or returns a single saddle-stitch signature when size <= 0.
 */
export function computeSignaturePlan(
  totalPages: number,
  signatureSizePages: number | undefined,
  creepPerSheetMm: number
): SignatureGroupPlan[] {
  const safeTotal = Math.max(4, totalPages);
  const validSigSize =
    signatureSizePages && [8, 12, 16, 20, 24].includes(signatureSizePages)
      ? signatureSizePages
      : 0;

  if (validSigSize === 0 || safeTotal <= validSigSize) {
    const padded = Math.ceil(safeTotal / 4) * 4;
    const sheetCount = padded / 4;
    return [
      {
        signatureIndex: 1,
        startPage: 1,
        endPage: safeTotal,
        pageCount: padded,
        sheetCount,
        trailingBlankPages: padded - safeTotal,
        sheets: calculateSaddleStitchImposition(sheetCount, creepPerSheetMm),
      },
    ];
  }

  const groups: SignatureGroupPlan[] = [];
  let cursor = 1;
  let sigIdx = 1;
  while (cursor <= safeTotal) {
    const endPage = Math.min(safeTotal, cursor + validSigSize - 1);
    const realCount = endPage - cursor + 1;
    const paddedCount = Math.ceil(realCount / 4) * 4;
    const sheetCount = paddedCount / 4;
    const localSheets = calculateSaddleStitchImposition(sheetCount, creepPerSheetMm).map((s) => {
      const mapPage = (localNum: number) => {
        const abs = cursor - 1 + localNum;
        return abs <= endPage ? abs : 0; // 0 represents virtual blank padding page
      };
      return {
        ...s,
        front: { leftPage: mapPage(s.front.leftPage), rightPage: mapPage(s.front.rightPage) },
        back: { leftPage: mapPage(s.back.leftPage), rightPage: mapPage(s.back.rightPage) },
      };
    });
    groups.push({
      signatureIndex: sigIdx,
      startPage: cursor,
      endPage,
      pageCount: paddedCount,
      sheetCount,
      trailingBlankPages: paddedCount - realCount,
      sheets: localSheets,
    });
    cursor = endPage + 1;
    sigIdx += 1;
  }
  return groups;
}

export function generateShareCode(length = 8): string {
  // 32-character alphabet => masking byte with 0x1f avoids modulo bias
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] & 0x1f];
  }
  return out;
}

export function generateProjectId(): string {
  const bytes = randomBytes(8);
  let rand = '';
  for (let i = 0; i < bytes.length; i += 1) {
    rand += bytes[i].toString(16).padStart(2, '0');
  }
  return `chapbook_${Date.now().toString(36)}_${rand}`;
}
