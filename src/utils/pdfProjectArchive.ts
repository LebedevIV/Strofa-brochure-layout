import {
  LineCapStyle,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  clip,
  degrees,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setLineCap,
  type PDFPage,
} from 'pdf-lib';
import { unzlibSync } from 'fflate';
import type {
  A4AnchorPosition,
  A4LayoutMode,
  ChapbookPage,
  ChapbookProject,
  CutLineStyle,
  PdfExportOptions,
} from '../types/chapbook';
import {
  calculateSaddleStitchImposition,
  computeSheetTrimDimensions,
  getEffectiveA4CutSettings,
  resolvePageMargins,
  resolvePageStyle,
  sanitizeImportedChapbookProject,
} from './imposition';
import { buildCutLineDashPattern, getDefaultCutLineGapPt } from './cutLinePresets';

export const EMBEDDED_PROJECT_FILENAME = 'strofa_project.json';
export const MM_TO_PT = 72 / 25.4;
export const PT_TO_MM = 25.4 / 72;

export const A4_LANDSCAPE_MM = { width: 297, height: 210 } as const;
export const A4_PORTRAIT_MM = { width: 210, height: 297 } as const;

export interface NupGridLayout {
  sheetWidthMm: number;
  sheetHeightMm: number;
  orientation: 'landscape' | 'portrait';
  cols: number;
  rows: number;
  perSheet: number;
  rotated90: boolean;
  cellWidthMm: number; // source spread width before rotation
  cellHeightMm: number; // source spread height before rotation
  placedWidthMm: number; // slot width on A4 after optional 90deg rotation
  placedHeightMm: number; // slot height on A4 after optional 90deg rotation
  gapMm: number;
  marginMm: number;
  offsetXMm: number;
  offsetYMm: number;
  fitsInsideMargin: boolean;
}

export interface ProjectArchiveEnvelope {
  schemaVersion: 1;
  app: 'strofa';
  exportedAtIso: string;
  pdfPageCount: number;
  project: ChapbookProject;
}

export interface ExtractedPdfProject {
  project: ChapbookProject;
  exportedAtIso: string | null;
  pdfModifiedAtIso: string | null;
  wasModifiedExternally: boolean;
  warnings: string[];
}

export interface NupCompositionMeta {
  bleedMm: number;
  trimWidthMm: number;
  trimHeightMm: number;
}

/**
 * Computes the optimal N-up grid for placing booklet spread pages onto landscape A4 (297x210 mm).
 * Evaluates both 0deg and 90deg cell rotation to maximize spreads per A4 sheet while staying inside
 * home/office printer safe margins (no borderless clipping).
 *
 * Landscape A4 keeps duplex flip axes unambiguous across printers:
 * - short-edge flip (book turn left↔right) mirrors columns (X)
 * - long-edge flip (calendar turn top↔bottom, paired with 180deg rotated back spread) mirrors rows (Y)
 */
export function computeNupGrid(
  cellWidthMm: number,
  cellHeightMm: number,
  options?: {
    marginMm?: number;
    gapMm?: number;
    forceLandscape?: boolean;
    allowRotation?: boolean;
  }
): NupGridLayout {
  const marginMm = options?.marginMm ?? 8;
  const gapMm = options?.gapMm ?? 3;
  const allowRotation = options?.allowRotation !== false;
  const safeW = Math.max(10, cellWidthMm);
  const safeH = Math.max(10, cellHeightMm);

  const buildCandidate = (
    sheetW: number,
    sheetH: number,
    orientation: 'landscape' | 'portrait',
    rotated90: boolean
  ): NupGridLayout => {
    const placedW = rotated90 ? safeH : safeW;
    const placedH = rotated90 ? safeW : safeH;
    const availW = Math.max(1, sheetW - marginMm * 2);
    const availH = Math.max(1, sheetH - marginMm * 2);
    const fitsInsideMargin = placedW <= availW + 0.05 && placedH <= availH + 0.05;
    const cols = fitsInsideMargin
      ? Math.max(1, Math.floor((availW + gapMm + 0.05) / (placedW + gapMm)))
      : 1;
    const rows = fitsInsideMargin
      ? Math.max(1, Math.floor((availH + gapMm + 0.05) / (placedH + gapMm)))
      : 1;
    const gridW = cols * placedW + (cols - 1) * gapMm;
    const gridH = rows * placedH + (rows - 1) * gapMm;
    return {
      sheetWidthMm: sheetW,
      sheetHeightMm: sheetH,
      orientation,
      cols,
      rows,
      perSheet: cols * rows,
      rotated90,
      cellWidthMm: safeW,
      cellHeightMm: safeH,
      placedWidthMm: placedW,
      placedHeightMm: placedH,
      gapMm,
      marginMm,
      offsetXMm: Math.max(0, (sheetW - gridW) / 2),
      offsetYMm: Math.max(0, (sheetH - gridH) / 2),
      fitsInsideMargin,
    };
  };

  const candidates: NupGridLayout[] = [
    buildCandidate(A4_LANDSCAPE_MM.width, A4_LANDSCAPE_MM.height, 'landscape', false),
  ];

  if (allowRotation) {
    candidates.push(
      buildCandidate(A4_LANDSCAPE_MM.width, A4_LANDSCAPE_MM.height, 'landscape', true)
    );
  }

  if (options?.forceLandscape === false) {
    candidates.push(
      buildCandidate(A4_PORTRAIT_MM.width, A4_PORTRAIT_MM.height, 'portrait', false)
    );
    if (allowRotation) {
      candidates.push(
        buildCandidate(A4_PORTRAIT_MM.width, A4_PORTRAIT_MM.height, 'portrait', true)
      );
    }
  }

  candidates.sort((a, b) => {
    if (a.fitsInsideMargin !== b.fitsInsideMargin) return a.fitsInsideMargin ? -1 : 1;
    if (a.perSheet !== b.perSheet) return b.perSheet - a.perSheet;
    // Prefer unrotated when yields tie so spreads read left-to-right on screen
    if (a.rotated90 !== b.rotated90) return a.rotated90 ? 1 : -1;
    return a.orientation === 'landscape' ? -1 : 1;
  });

  return candidates[0];
}

export interface A4SheetCellInput {
  sheetIndex: number; // 1-indexed physical sheet (1 = outermost cover)
  widthMm: number; // spread cell width including bleed (if any)
  heightMm: number; // spread cell height including bleed (if any)
  trimWidthMm: number;
  trimHeightMm: number;
  creepOffsetMm: number;
}

export interface A4PlacedSlot {
  sheetIndex: number;
  sheetArrayIndex: number; // 0-indexed into embeddedPages pairs
  copyIndex?: number; // 1-indexed copy number in repeat-columns mode
  xMm: number; // front-side left edge (origin top-left for UI / math)
  yMm: number; // front-side top edge (origin top-left for UI / math)
  placedWidthMm: number; // width on A4 after optional rotation
  placedHeightMm: number; // height on A4 after optional rotation
  srcWidthMm: number;
  srcHeightMm: number;
  trimWidthMm: number;
  trimHeightMm: number;
  creepOffsetMm: number;
  rotated90: boolean;
}

export interface A4ComposedSheet {
  a4Index: number; // 1-indexed A4 sheet
  slots: A4PlacedSlot[];
  groupWidthMm: number;
  groupHeightMm: number;
  usedAreaMm2: number;
  hasStepEdge: boolean; // true if placed cells on this A4 have unequal widths/heights along a shared outer cut
  stepDeltaMm: number;
}

export interface A4ComposedPlan {
  sheetWidthMm: number;
  sheetHeightMm: number;
  marginMm: number;
  gapMm: number;
  anchor: A4AnchorPosition;
  anchorOffsetXMm: number;
  anchorOffsetYMm: number;
  layoutMode: A4LayoutMode;
  stripMode: boolean;
  copies: number;
  totalCopiesPrinted: number;
  spareCopies: number;
  rotated90: boolean;
  cols: number;
  rows: number;
  perSheetMax: number;
  a4Sheets: A4ComposedSheet[];
  fillPercent: number; // total spread area / printable area (safe box) on sheet 1
  totalFillPercent: number; // average across all A4 sheets (sheet area = 297×210)
  unusedHorizontalMm: number; // leftover width inside safe box on widest A4 sheet
  unusedVerticalMm: number; // leftover height inside safe box on widest A4 sheet
  fitsInsideMargin: boolean;
  hasAnyStepEdge: boolean;
}

export interface A4CutGuideSegmentMm {
  x1Mm: number;
  y1Mm: number;
  x2Mm: number;
  y2Mm: number;
}

function clampMmRange(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeGroupOriginMm(
  sheetW: number,
  sheetH: number,
  marginMm: number,
  groupW: number,
  groupH: number,
  anchor: A4AnchorPosition,
  offsetXMm: number,
  offsetYMm: number
): { startX: number; startY: number } {
  const availW = sheetW - marginMm * 2;
  const availH = sheetH - marginMm * 2;
  const maxX = Math.max(marginMm, sheetW - marginMm - groupW);
  const maxY = Math.max(marginMm, sheetH - marginMm - groupH);
  const safeOffX = Math.max(0, Number.isFinite(offsetXMm) ? offsetXMm : 0);
  const safeOffY = Math.max(0, Number.isFinite(offsetYMm) ? offsetYMm : 0);

  let startX: number;
  if (anchor === 'center' || groupW > availW + 0.05) {
    startX = Math.max(0, (sheetW - groupW) / 2);
  } else if (anchor === 'top-left' || anchor === 'bottom-left') {
    startX = clampMmRange(marginMm + safeOffX, marginMm, maxX);
  } else {
    startX = clampMmRange(sheetW - marginMm - groupW - safeOffX, marginMm, maxX);
  }

  let startY: number;
  if (anchor === 'center' || groupH > availH + 0.05) {
    startY = Math.max(0, (sheetH - groupH) / 2);
  } else if (anchor === 'top-left' || anchor === 'top-right') {
    startY = clampMmRange(marginMm + safeOffY, marginMm, maxY);
  } else {
    startY = clampMmRange(sheetH - marginMm - groupH - safeOffY, marginMm, maxY);
  }

  return {
    startX: Number(startX.toFixed(3)),
    startY: Number(startY.toFixed(3)),
  };
}

/**
 * Pure deterministic layout engine for placing equal-width OR variable-width (Model 2 trim-width)
 * spreads onto landscape A4 (297×210 mm).
 * - 'repeat-columns': stacks identical copies of the same sheet in each column (or in each row when
 *   rotated 90°), eliminating staircases on BOTH X and Y axes while maximizing A4 paper fill.
 * - 'strip': spreads sit adjacent in one horizontal row (`rows = 1`) for 1-copy proof prints.
 * - 'grid': standard 2D packing for maximum 1-copy paper savings.
 * Exact front/back slot positions mirror around the A4 sheet center so even unequal-width spreads
 * align face-to-back to sub-millimeter precision.
 */
export function computeA4SheetsLayout(
  inputs: A4SheetCellInput[],
  options?: {
    marginMm?: number;
    gapMm?: number;
    anchor?: A4AnchorPosition;
    anchorOffsetXMm?: number;
    anchorOffsetYMm?: number;
    stripMode?: boolean;
    layoutMode?: A4LayoutMode;
    copies?: number;
    allowRotation?: boolean;
  }
): A4ComposedPlan {
  const sheetW = A4_LANDSCAPE_MM.width;
  const sheetH = A4_LANDSCAPE_MM.height;
  const marginMm = Math.max(0, Math.min(25, options?.marginMm ?? 8));
  const gapMm = Math.max(0, Math.min(12, options?.gapMm ?? 0));
  const anchor: A4AnchorPosition = options?.anchor ?? 'center';
  const anchorOffsetXMm = clampMmRange(
    Number.isFinite(options?.anchorOffsetXMm) ? (options?.anchorOffsetXMm as number) : 0,
    0,
    200
  );
  const anchorOffsetYMm = clampMmRange(
    Number.isFinite(options?.anchorOffsetYMm) ? (options?.anchorOffsetYMm as number) : 0,
    0,
    150
  );
  const layoutMode: A4LayoutMode =
    options?.layoutMode ?? (options?.stripMode ? 'strip' : 'grid');
  const stripMode = layoutMode === 'strip';
  const requestedCopies =
    layoutMode === 'repeat-columns'
      ? Math.max(1, Math.min(100, Math.round(options?.copies ?? 2)))
      : 1;
  const allowRotation = options?.allowRotation !== false;
  const availW = Math.max(1, sheetW - marginMm * 2);
  const availH = Math.max(1, sheetH - marginMm * 2);

  if (inputs.length === 0) {
    return {
      sheetWidthMm: sheetW,
      sheetHeightMm: sheetH,
      marginMm,
      gapMm,
      anchor,
      anchorOffsetXMm,
      anchorOffsetYMm,
      layoutMode,
      stripMode,
      copies: requestedCopies,
      totalCopiesPrinted: requestedCopies,
      spareCopies: 0,
      rotated90: false,
      cols: 1,
      rows: 1,
      perSheetMax: 1,
      a4Sheets: [],
      fillPercent: 0,
      totalFillPercent: 0,
      unusedHorizontalMm: availW,
      unusedVerticalMm: availH,
      fitsInsideMargin: true,
      hasAnyStepEdge: false,
    };
  }

  const maxW = Math.max(...inputs.map((i) => i.widthMm));
  const maxH = Math.max(...inputs.map((i) => i.heightMm));

  // Step-and-repeat mode: group identical copies of the same sheet in each column (unrotated)
  // or in each row (rotated 90°), giving completely straight cuts on both X and Y axes.
  if (layoutMode === 'repeat-columns') {
    const evalOrientation = (rot: boolean) => {
      const cw = rot ? maxH : maxW;
      const ch = rot ? maxW : maxH;
      const cols = Math.max(1, Math.floor((availW + gapMm + 0.05) / (cw + gapMm)));
      const rows = Math.max(1, Math.floor((availH + gapMm + 0.05) / (ch + gapMm)));
      const fits = cw <= availW + 0.05 && ch <= availH + 0.05;
      const groupSize = rot ? cols : rows;
      const groupsPerSheet = rot ? rows : cols;
      const groupsPerBookletSheet = Math.ceil(requestedCopies / groupSize);
      const totalCopies = groupsPerBookletSheet * groupSize;
      const spare = Math.max(0, totalCopies - requestedCopies);
      const totalA4 = Math.ceil((inputs.length * groupsPerBookletSheet) / groupsPerSheet);
      return { rot, cols, rows, fits, perSheet: cols * rows, totalA4, spare };
    };

    const optUnrot = evalOrientation(false);
    const optCandidates = allowRotation ? [optUnrot, evalOrientation(true)] : [optUnrot];
    optCandidates.sort((a, b) => {
      if (a.fits !== b.fits) return a.fits ? -1 : 1;
      if (a.totalA4 !== b.totalA4) return a.totalA4 - b.totalA4;
      if (a.spare !== b.spare) return a.spare - b.spare;
      if (a.perSheet !== b.perSheet) return b.perSheet - a.perSheet;
      return a.rot ? 1 : -1;
    });
    const best = optCandidates[0];
    const grid = {
      rotated90: best.rot,
      cols: best.cols,
      rows: best.rows,
    };
    const a4Sheets: A4ComposedSheet[] = [];

    if (!grid.rotated90) {
      const copiesPerCol = Math.max(1, grid.rows);
      const colsPerSheet = Math.ceil(requestedCopies / copiesPerCol);
      const totalCopiesPrinted = colsPerSheet * copiesPerCol;
      const spareCopies = Math.max(0, totalCopiesPrinted - requestedCopies);

      interface ColGroup {
        item: A4SheetCellInput;
        arrIdx: number;
        pw: number;
        ph: number;
        copyStart: number;
        count: number;
      }

      const columnQueue: ColGroup[] = [];
      for (let i = 0; i < inputs.length; i += 1) {
        const item = inputs[i];
        for (let c = 0; c < colsPerSheet; c += 1) {
          columnQueue.push({
            item,
            arrIdx: i,
            pw: item.widthMm,
            ph: item.heightMm,
            copyStart: c * copiesPerCol + 1,
            count: copiesPerCol,
          });
        }
      }

      let cursor = 0;
      while (cursor < columnQueue.length) {
        const batch: ColGroup[] = [];
        let groupW = 0;
        let maxColH = 0;

        while (cursor < columnQueue.length) {
          const entry = columnQueue[cursor];
          const nextW = batch.length === 0 ? entry.pw : groupW + gapMm + entry.pw;
          if (batch.length > 0 && (batch.length >= grid.cols || nextW > availW + 0.05)) {
            break;
          }
          batch.push(entry);
          groupW = nextW;
          const colH = entry.count * entry.ph + (entry.count - 1) * gapMm;
          maxColH = Math.max(maxColH, colH);
          cursor += 1;
        }

        const { startX, startY } = computeGroupOriginMm(
          sheetW,
          sheetH,
          marginMm,
          groupW,
          maxColH,
          anchor,
          anchorOffsetXMm,
          anchorOffsetYMm
        );
        const slots: A4PlacedSlot[] = [];
        let x = startX;
        let usedArea = 0;

        for (const colEntry of batch) {
          const colH = colEntry.count * colEntry.ph + (colEntry.count - 1) * gapMm;
          let y = startY + (maxColH - colH) / 2;
          for (let r = 0; r < colEntry.count; r += 1) {
            slots.push({
              sheetIndex: colEntry.item.sheetIndex,
              sheetArrayIndex: colEntry.arrIdx,
              copyIndex: colEntry.copyStart + r,
              xMm: Number(x.toFixed(3)),
              yMm: Number(y.toFixed(3)),
              placedWidthMm: Number(colEntry.pw.toFixed(3)),
              placedHeightMm: Number(colEntry.ph.toFixed(3)),
              srcWidthMm: colEntry.item.widthMm,
              srcHeightMm: colEntry.item.heightMm,
              trimWidthMm: colEntry.item.trimWidthMm,
              trimHeightMm: colEntry.item.trimHeightMm,
              creepOffsetMm: colEntry.item.creepOffsetMm,
              rotated90: false,
            });
            y += colEntry.ph + gapMm;
            usedArea += colEntry.pw * colEntry.ph;
          }
          x += colEntry.pw + gapMm;
        }

        a4Sheets.push({
          a4Index: a4Sheets.length + 1,
          slots,
          groupWidthMm: Number(groupW.toFixed(2)),
          groupHeightMm: Number(maxColH.toFixed(2)),
          usedAreaMm2: Number(usedArea.toFixed(1)),
          hasStepEdge: false,
          stepDeltaMm: 0,
        });
      }

      const firstSheet = a4Sheets[0];
      const printableArea = availW * availH;
      const perSheetMax = Math.max(...a4Sheets.map((s) => s.slots.length));
      const maxGroupW = Math.max(...a4Sheets.map((s) => s.groupWidthMm));
      const maxGroupH = Math.max(...a4Sheets.map((s) => s.groupHeightMm));
      const avgFill =
        a4Sheets.reduce((sum, s) => sum + s.usedAreaMm2 / (sheetW * sheetH), 0) /
        a4Sheets.length;

      return {
        sheetWidthMm: sheetW,
        sheetHeightMm: sheetH,
        marginMm,
        gapMm,
        anchor,
        anchorOffsetXMm,
        anchorOffsetYMm,
        layoutMode: 'repeat-columns',
        stripMode: false,
        copies: requestedCopies,
        totalCopiesPrinted,
        spareCopies,
        rotated90: false,
        cols: grid.cols,
        rows: grid.rows,
        perSheetMax,
        a4Sheets,
        fillPercent: Number(
          Math.min(100, (firstSheet.usedAreaMm2 / Math.max(1, printableArea)) * 100).toFixed(1)
        ),
        totalFillPercent: Number(Math.min(100, avgFill * 100).toFixed(1)),
        unusedHorizontalMm: Number(Math.max(0, availW - maxGroupW).toFixed(1)),
        unusedVerticalMm: Number(Math.max(0, availH - maxGroupH).toFixed(1)),
        fitsInsideMargin: maxGroupW <= availW + 0.05 && maxGroupH <= availH + 0.05,
        hasAnyStepEdge: false,
      };
    }

    // Rotated 90°: variable Model 2 spread width becomes vertical height, so repeat identical
    // copies of the same sheet horizontally within each row -> zero staircase on BOTH axes!
    const copiesPerRow = Math.max(1, grid.cols);
    const rowsPerSheet = Math.ceil(requestedCopies / copiesPerRow);
    const totalCopiesPrinted = rowsPerSheet * copiesPerRow;
    const spareCopies = Math.max(0, totalCopiesPrinted - requestedCopies);

    interface RowGroup {
      item: A4SheetCellInput;
      arrIdx: number;
      pw: number;
      ph: number;
      copyStart: number;
      count: number;
    }

    const rowQueue: RowGroup[] = [];
    for (let i = 0; i < inputs.length; i += 1) {
      const item = inputs[i];
      for (let r = 0; r < rowsPerSheet; r += 1) {
        rowQueue.push({
          item,
          arrIdx: i,
          pw: item.heightMm,
          ph: item.widthMm,
          copyStart: r * copiesPerRow + 1,
          count: copiesPerRow,
        });
      }
    }

    let cursor = 0;
    while (cursor < rowQueue.length) {
      const batch: RowGroup[] = [];
      let groupH = 0;
      let maxRowW = 0;

      while (cursor < rowQueue.length) {
        const entry = rowQueue[cursor];
        const nextH = batch.length === 0 ? entry.ph : groupH + gapMm + entry.ph;
        if (batch.length > 0 && (batch.length >= grid.rows || nextH > availH + 0.05)) {
          break;
        }
        batch.push(entry);
        groupH = nextH;
        const rowW = entry.count * entry.pw + (entry.count - 1) * gapMm;
        maxRowW = Math.max(maxRowW, rowW);
        cursor += 1;
      }

      const { startX, startY } = computeGroupOriginMm(
        sheetW,
        sheetH,
        marginMm,
        maxRowW,
        groupH,
        anchor,
        anchorOffsetXMm,
        anchorOffsetYMm
      );
      const slots: A4PlacedSlot[] = [];
      let y = startY;
      let usedArea = 0;

      for (const rowEntry of batch) {
        const rowW = rowEntry.count * rowEntry.pw + (rowEntry.count - 1) * gapMm;
        let x = startX + (maxRowW - rowW) / 2;
        for (let c = 0; c < rowEntry.count; c += 1) {
          slots.push({
            sheetIndex: rowEntry.item.sheetIndex,
            sheetArrayIndex: rowEntry.arrIdx,
            copyIndex: rowEntry.copyStart + c,
            xMm: Number(x.toFixed(3)),
            yMm: Number(y.toFixed(3)),
            placedWidthMm: Number(rowEntry.pw.toFixed(3)),
            placedHeightMm: Number(rowEntry.ph.toFixed(3)),
            srcWidthMm: rowEntry.item.widthMm,
            srcHeightMm: rowEntry.item.heightMm,
            trimWidthMm: rowEntry.item.trimWidthMm,
            trimHeightMm: rowEntry.item.trimHeightMm,
            creepOffsetMm: rowEntry.item.creepOffsetMm,
            rotated90: true,
          });
          x += rowEntry.pw + gapMm;
          usedArea += rowEntry.pw * rowEntry.ph;
        }
        y += rowEntry.ph + gapMm;
      }

      a4Sheets.push({
        a4Index: a4Sheets.length + 1,
        slots,
        groupWidthMm: Number(maxRowW.toFixed(2)),
        groupHeightMm: Number(groupH.toFixed(2)),
        usedAreaMm2: Number(usedArea.toFixed(1)),
        hasStepEdge: false,
        stepDeltaMm: 0,
      });
    }

    const firstSheet = a4Sheets[0];
    const printableArea = availW * availH;
    const perSheetMax = Math.max(...a4Sheets.map((s) => s.slots.length));
    const maxGroupW = Math.max(...a4Sheets.map((s) => s.groupWidthMm));
    const maxGroupH = Math.max(...a4Sheets.map((s) => s.groupHeightMm));
    const avgFill =
      a4Sheets.reduce((sum, s) => sum + s.usedAreaMm2 / (sheetW * sheetH), 0) /
      a4Sheets.length;

    return {
      sheetWidthMm: sheetW,
      sheetHeightMm: sheetH,
      marginMm,
      gapMm,
      anchor,
      anchorOffsetXMm,
      anchorOffsetYMm,
      layoutMode: 'repeat-columns',
      stripMode: false,
      copies: requestedCopies,
      totalCopiesPrinted,
      spareCopies,
      rotated90: true,
      cols: grid.cols,
      rows: grid.rows,
      perSheetMax,
      a4Sheets,
      fillPercent: Number(
        Math.min(100, (firstSheet.usedAreaMm2 / Math.max(1, printableArea)) * 100).toFixed(1)
      ),
      totalFillPercent: Number(Math.min(100, avgFill * 100).toFixed(1)),
      unusedHorizontalMm: Number(Math.max(0, availW - maxGroupW).toFixed(1)),
      unusedVerticalMm: Number(Math.max(0, availH - maxGroupH).toFixed(1)),
      fitsInsideMargin: maxGroupW <= availW + 0.05 && maxGroupH <= availH + 0.05,
      hasAnyStepEdge: false,
    };
  }

  // If stripMode is requested, prefer unrotated 1-row horizontal packing (zero staircase when heights match).
  if (stripMode) {
    const canFitUnrotatedSingle = maxW <= availW + 0.05 && maxH <= availH + 0.05;
    const canFitRotatedSingle = allowRotation && maxH <= availW + 0.05 && maxW <= availH + 0.05;

    // Count how many unrotated sheets fit on sheet 1 vs rotated
    const countFirstRow = (rot: boolean): number => {
      let used = 0;
      let count = 0;
      for (let i = 0; i < inputs.length; i += 1) {
        const w = rot ? inputs[i].heightMm : inputs[i].widthMm;
        const h = rot ? inputs[i].widthMm : inputs[i].heightMm;
        if (h > availH + 0.05 || w > availW + 0.05) {
          if (count === 0) return 0;
          break;
        }
        const nextUsed = count === 0 ? w : used + gapMm + w;
        if (nextUsed <= availW + 0.05) {
          used = nextUsed;
          count += 1;
        } else {
          break;
        }
      }
      return count;
    };

    const unrotCount = countFirstRow(false);
    const rotCount = allowRotation ? countFirstRow(true) : 0;

    // Prefer unrotated whenever it fits >= 2 spreads OR when rotated doesn't strictly fit more.
    // Unrotated gives zero staircase on ALL 4 sides because height is constant across Model 2 sheets!
    const rotated90 =
      unrotCount === 0 && rotCount > 0
        ? true
        : allowRotation && unrotCount === 1 && rotCount >= 2
          ? true
          : allowRotation && !canFitUnrotatedSingle && canFitRotatedSingle
            ? true
            : false;

    const a4Sheets: A4ComposedSheet[] = [];
    let cursor = 0;
    while (cursor < inputs.length) {
      const batch: Array<{ item: A4SheetCellInput; arrIdx: number; pw: number; ph: number }> = [];
      let rowW = 0;
      let rowMaxH = 0;

      while (cursor < inputs.length) {
        const item = inputs[cursor];
        const pw = rotated90 ? item.heightMm : item.widthMm;
        const ph = rotated90 ? item.widthMm : item.heightMm;
        const nextW = batch.length === 0 ? pw : rowW + gapMm + pw;
        if (batch.length > 0 && nextW > availW + 0.05) {
          break;
        }
        batch.push({ item, arrIdx: cursor, pw, ph });
        rowW = nextW;
        rowMaxH = Math.max(rowMaxH, ph);
        cursor += 1;
        if (batch.length === 1 && pw > availW + 0.05) {
          break;
        }
      }

      const { startX, startY } = computeGroupOriginMm(
        sheetW,
        sheetH,
        marginMm,
        rowW,
        rowMaxH,
        anchor,
        anchorOffsetXMm,
        anchorOffsetYMm
      );
      let x = startX;
      let usedArea = 0;
      const heights = batch.map((b) => b.ph);
      const minH = Math.min(...heights);
      const maxBh = Math.max(...heights);
      const stepDeltaMm = Number((maxBh - minH).toFixed(2));
      const hasStepEdge = stepDeltaMm > 0.05;

      const slots: A4PlacedSlot[] = batch.map((b) => {
        // Align shared bottom edge when rotated heights differ slightly (top-left Y grows downward)
        const slotY = startY + (rowMaxH - b.ph);
        const slot: A4PlacedSlot = {
          sheetIndex: b.item.sheetIndex,
          sheetArrayIndex: b.arrIdx,
          xMm: Number(x.toFixed(3)),
          yMm: Number(slotY.toFixed(3)),
          placedWidthMm: Number(b.pw.toFixed(3)),
          placedHeightMm: Number(b.ph.toFixed(3)),
          srcWidthMm: b.item.widthMm,
          srcHeightMm: b.item.heightMm,
          trimWidthMm: b.item.trimWidthMm,
          trimHeightMm: b.item.trimHeightMm,
          creepOffsetMm: b.item.creepOffsetMm,
          rotated90,
        };
        x += b.pw + gapMm;
        usedArea += b.pw * b.ph;
        return slot;
      });

      a4Sheets.push({
        a4Index: a4Sheets.length + 1,
        slots,
        groupWidthMm: Number(rowW.toFixed(2)),
        groupHeightMm: Number(rowMaxH.toFixed(2)),
        usedAreaMm2: Number(usedArea.toFixed(1)),
        hasStepEdge,
        stepDeltaMm,
      });
    }

    const firstSheet = a4Sheets[0];
    const printableArea = availW * availH;
    const perSheetMax = Math.max(...a4Sheets.map((s) => s.slots.length));
    const maxGroupW = Math.max(...a4Sheets.map((s) => s.groupWidthMm));
    const maxGroupH = Math.max(...a4Sheets.map((s) => s.groupHeightMm));
    const fitsInsideMargin = maxGroupW <= availW + 0.05 && maxGroupH <= availH + 0.05;
    const avgFill =
      a4Sheets.reduce((sum, s) => sum + s.usedAreaMm2 / (sheetW * sheetH), 0) /
      a4Sheets.length;

    return {
      sheetWidthMm: sheetW,
      sheetHeightMm: sheetH,
      marginMm,
      gapMm,
      anchor,
      anchorOffsetXMm,
      anchorOffsetYMm,
      layoutMode: 'strip',
      stripMode: true,
      copies: 1,
      totalCopiesPrinted: 1,
      spareCopies: 0,
      rotated90,
      cols: perSheetMax,
      rows: 1,
      perSheetMax,
      a4Sheets,
      fillPercent: Number(
        Math.min(100, (firstSheet.usedAreaMm2 / Math.max(1, printableArea)) * 100).toFixed(1)
      ),
      totalFillPercent: Number(Math.min(100, avgFill * 100).toFixed(1)),
      unusedHorizontalMm: Number(Math.max(0, availW - maxGroupW).toFixed(1)),
      unusedVerticalMm: Number(Math.max(0, availH - maxGroupH).toFixed(1)),
      fitsInsideMargin,
      hasAnyStepEdge: a4Sheets.some((s) => s.hasStepEdge),
    };
  }

  // Standard uniform grid mode (Model 1 or explicit grid)
  const grid = computeNupGrid(maxW, maxH, {
    marginMm,
    gapMm,
    forceLandscape: true,
    allowRotation,
  });

  const a4Sheets: A4ComposedSheet[] = [];
  for (let start = 0; start < inputs.length; start += grid.perSheet) {
    const end = Math.min(inputs.length, start + grid.perSheet);
    const batchCount = end - start;
    const usedCols = Math.min(grid.cols, batchCount);
    const usedRows = Math.ceil(batchCount / grid.cols);
    const sheetGroupW = usedCols * grid.placedWidthMm + (usedCols - 1) * grid.gapMm;
    const sheetGroupH = usedRows * grid.placedHeightMm + (usedRows - 1) * grid.gapMm;
    const { startX: gridStartX, startY: gridStartY } = computeGroupOriginMm(
      sheetW,
      sheetH,
      marginMm,
      sheetGroupW,
      sheetGroupH,
      anchor,
      anchorOffsetXMm,
      anchorOffsetYMm
    );
    const slots: A4PlacedSlot[] = [];
    let usedArea = 0;
    for (let i = start; i < end; i += 1) {
      const item = inputs[i];
      const slotIdx = i - start;
      const col = slotIdx % grid.cols;
      const row = Math.floor(slotIdx / grid.cols);
      const cellX = gridStartX + col * (grid.placedWidthMm + grid.gapMm);
      const cellY = gridStartY + row * (grid.placedHeightMm + grid.gapMm);
      const pw = grid.rotated90 ? item.heightMm : item.widthMm;
      const ph = grid.rotated90 ? item.widthMm : item.heightMm;
      // Center narrower Model 2 spread inside its uniform cell when not in strip mode
      const dxInCell = (grid.placedWidthMm - pw) / 2;
      const dyInCell = (grid.placedHeightMm - ph) / 2;
      slots.push({
        sheetIndex: item.sheetIndex,
        sheetArrayIndex: i,
        xMm: Number((cellX + dxInCell).toFixed(3)),
        yMm: Number((cellY + dyInCell).toFixed(3)),
        placedWidthMm: Number(pw.toFixed(3)),
        placedHeightMm: Number(ph.toFixed(3)),
        srcWidthMm: item.widthMm,
        srcHeightMm: item.heightMm,
        trimWidthMm: item.trimWidthMm,
        trimHeightMm: item.trimHeightMm,
        creepOffsetMm: item.creepOffsetMm,
        rotated90: grid.rotated90,
      });
      usedArea += pw * ph;
    }

    const widths = slots.map((s) => s.placedWidthMm);
    const heights = slots.map((s) => s.placedHeightMm);
    const wDelta = Math.max(...widths) - Math.min(...widths);
    const hDelta = Math.max(...heights) - Math.min(...heights);
    const stepDeltaMm = Number(Math.max(wDelta, hDelta).toFixed(2));

    a4Sheets.push({
      a4Index: a4Sheets.length + 1,
      slots,
      groupWidthMm: Number((grid.cols * grid.placedWidthMm + (grid.cols - 1) * grid.gapMm).toFixed(2)),
      groupHeightMm: Number((grid.rows * grid.placedHeightMm + (grid.rows - 1) * grid.gapMm).toFixed(2)),
      usedAreaMm2: Number(usedArea.toFixed(1)),
      hasStepEdge: stepDeltaMm > 0.05 && a4Sheets.length >= 0 && slots.length > 1 && grid.rows > 1,
      stepDeltaMm,
    });
  }

  const firstSheet = a4Sheets[0];
  const printableArea = availW * availH;
  const maxGroupW = Math.max(...a4Sheets.map((s) => s.groupWidthMm));
  const maxGroupH = Math.max(...a4Sheets.map((s) => s.groupHeightMm));
  const avgFill =
    a4Sheets.reduce((sum, s) => sum + s.usedAreaMm2 / (sheetW * sheetH), 0) /
    a4Sheets.length;

  return {
    sheetWidthMm: sheetW,
    sheetHeightMm: sheetH,
    marginMm,
    gapMm,
    anchor,
    anchorOffsetXMm,
    anchorOffsetYMm,
    layoutMode: 'grid',
    stripMode: false,
    copies: 1,
    totalCopiesPrinted: 1,
    spareCopies: 0,
    rotated90: grid.rotated90,
    cols: grid.cols,
    rows: grid.rows,
    perSheetMax: grid.perSheet,
    a4Sheets,
    fillPercent: Number(
      Math.min(100, (firstSheet.usedAreaMm2 / Math.max(1, printableArea)) * 100).toFixed(1)
    ),
    totalFillPercent: Number(Math.min(100, avgFill * 100).toFixed(1)),
    unusedHorizontalMm: Number(Math.max(0, availW - maxGroupW).toFixed(1)),
    unusedVerticalMm: Number(Math.max(0, availH - maxGroupH).toFixed(1)),
    fitsInsideMargin: grid.fitsInsideMargin,
    hasAnyStepEdge: a4Sheets.some((s) => s.hasStepEdge),
  };
}

/**
 * Mirrors a front-side placed slot around the A4 sheet center for exact duplex alignment,
 * supporting both equal-width grids and variable-width Model 2 horizontal strips.
 */
export function mirrorA4SlotForBack(
  slot: A4PlacedSlot,
  a4WidthMm: number,
  a4HeightMm: number,
  duplexFlip: 'short-edge' | 'long-edge'
): { xMm: number; yMm: number } {
  if (duplexFlip === 'short-edge') {
    return {
      xMm: Number((a4WidthMm - (slot.xMm + slot.placedWidthMm)).toFixed(3)),
      yMm: slot.yMm,
    };
  }
  return {
    xMm: slot.xMm,
    yMm: Number((a4HeightMm - (slot.yMm + slot.placedHeightMm)).toFixed(3)),
  };
}

/**
 * Computes target base (cover) spread width/height in mm to maximize area usage on landscape A4,
 * anchored to the widest spread (sheet 1, cover) so no inner sheet ever overflows safe margins.
 */
export function computeA4AutoFitTarget(params: {
  baseSheetWidthMm: number;
  baseSheetHeightMm: number;
  bleedMm: number;
  marginMm: number;
  gapMm: number;
  cols: number;
  rows: number;
  rotated90: boolean;
  mode: 'uniform' | 'fit-x' | 'fit-y';
}): { targetSheetWidthMm: number; targetSheetHeightMm: number; scalePercent: number } {
  const {
    baseSheetWidthMm,
    baseSheetHeightMm,
    bleedMm,
    marginMm,
    gapMm,
    cols,
    rows,
    rotated90,
    mode,
  } = params;

  const availW = Math.max(10, A4_LANDSCAPE_MM.width - marginMm * 2);
  const availH = Math.max(10, A4_LANDSCAPE_MM.height - marginMm * 2);
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);

  const maxPlacedW = Math.max(10, (availW - (safeCols - 1) * gapMm) / safeCols);
  const maxPlacedH = Math.max(10, (availH - (safeRows - 1) * gapMm) / safeRows);
  const maxSheetW = Math.max(45, (rotated90 ? maxPlacedH : maxPlacedW) - bleedMm * 2);
  const maxSheetH = Math.max(45, (rotated90 ? maxPlacedW : maxPlacedH) - bleedMm * 2);

  if (mode === 'fit-x') {
    const targetW = Number(Math.min(600, maxSheetW).toFixed(1));
    return {
      targetSheetWidthMm: targetW,
      targetSheetHeightMm: Number(baseSheetHeightMm.toFixed(1)),
      scalePercent: Number(((targetW / Math.max(1, baseSheetWidthMm)) * 100).toFixed(1)),
    };
  }

  if (mode === 'fit-y') {
    const targetH = Number(Math.min(600, maxSheetH).toFixed(1));
    return {
      targetSheetWidthMm: Number(baseSheetWidthMm.toFixed(1)),
      targetSheetHeightMm: targetH,
      scalePercent: Number(((targetH / Math.max(1, baseSheetHeightMm)) * 100).toFixed(1)),
    };
  }

  const ratio = Math.min(
    maxSheetW / Math.max(1, baseSheetWidthMm),
    maxSheetH / Math.max(1, baseSheetHeightMm)
  );
  const targetW = Number(Math.max(45, Math.min(600, baseSheetWidthMm * ratio)).toFixed(1));
  const targetH = Number(Math.max(45, Math.min(600, baseSheetHeightMm * ratio)).toFixed(1));
  return {
    targetSheetWidthMm: targetW,
    targetSheetHeightMm: targetH,
    scalePercent: Number((ratio * 100).toFixed(1)),
  };
}

/**
 * Draws subtle, printer-safe feed-edge & orientation marks inside the A4 margin zone (~4.5 mm from edge)
 * so manual duplex re-feeding is unmistakable AND holding Sheet 1 to the light immediately verifies
 * front/back registration accuracy (including `dx / dy` compensation).
 */
function drawDuplexFeedAndRegistrationMarks(
  page: PDFPage,
  side: 'front' | 'back',
  sheetWpt: number,
  sheetHpt: number,
  flipAxis: 'short-edge' | 'long-edge',
  shiftXPt: number,
  shiftYPt: number
): void {
  const insetPt = 4.3 * MM_TO_PT; // Safely inside 4-5mm unprintable margin on home printers
  const markColor = rgb(0.5, 0.5, 0.5);
  const accentColor = rgb(0.32, 0.32, 0.32);
  const tri = 2.0 * MM_TO_PT;

  // Apply printer drift shift only on back side so holding sheet up to light shows physical alignment
  const dx = side === 'back' ? shiftXPt : 0;
  const dy = side === 'back' ? shiftYPt : 0;

  // Corner L-brackets for instant upside-down detection (asymmetric: one corner on front, mirrored on back)
  const arm = 2.8 * MM_TO_PT;
  const drawCornerL = (cx: number, cy: number, sx: number, sy: number) => {
    page.drawLine({
      start: { x: cx, y: cy },
      end: { x: cx + sx * arm, y: cy },
      thickness: 0.45,
      color: accentColor,
      opacity: 0.85,
    });
    page.drawLine({
      start: { x: cx, y: cy },
      end: { x: cx, y: cy + sy * arm },
      thickness: 0.45,
      color: accentColor,
      opacity: 0.85,
    });
  };

  if (flipAxis === 'short-edge') {
    // Landscape A4 short-edge flip = vertical right edge axis (X mirrored)
    const cx = (side === 'front' ? sheetWpt - insetPt : insetPt) + dx;
    const cy = sheetHpt / 2 + dy;

    if (side === 'front') {
      // Subtle outward-pointing chevron on right short edge = feed/flip reference edge
      page.drawSvgPath(
        `M ${cx - tri * 0.7} ${cy - tri} L ${cx + tri * 0.7} ${cy} L ${cx - tri * 0.7} ${cy + tri} Z`,
        {
          color: accentColor,
          opacity: 0.78,
        }
      );
      // Small solid corner dot in top-right quadrant for asymmetric orientation check
      page.drawCircle({
        x: sheetWpt - insetPt,
        y: sheetHpt - insetPt,
        size: 1.0 * MM_TO_PT,
        color: accentColor,
        opacity: 0.8,
      });
      drawCornerL(sheetWpt - insetPt, sheetHpt - insetPt, -1, -1);
    } else {
      // Mirrored hollow crosshair ring on left short edge — coincides with front chevron on light check!
      page.drawCircle({
        x: cx,
        y: cy,
        size: tri * 0.65,
        borderColor: markColor,
        borderWidth: 0.45,
        opacity: 0,
        borderOpacity: 0.9,
      });
      page.drawLine({
        start: { x: cx - tri, y: cy },
        end: { x: cx + tri, y: cy },
        thickness: 0.35,
        color: markColor,
        opacity: 0.85,
      });
      page.drawLine({
        start: { x: cx, y: cy - tri },
        end: { x: cx, y: cy + tri },
        thickness: 0.35,
        color: markColor,
        opacity: 0.85,
      });
      // Mirrored corner L-bracket in top-left quadrant
      const kx = insetPt + dx;
      const ky = sheetHpt - insetPt + dy;
      page.drawCircle({
        x: kx,
        y: ky,
        size: 1.2 * MM_TO_PT,
        borderColor: markColor,
        borderWidth: 0.4,
        opacity: 0,
        borderOpacity: 0.85,
      });
      drawCornerL(kx, ky, 1, -1);
    }
  } else {
    // Landscape A4 long-edge flip = horizontal top edge axis (Y mirrored + 180deg)
    const cx = sheetWpt / 2 + dx;
    const cy = (side === 'front' ? sheetHpt - insetPt : insetPt) + dy;

    if (side === 'front') {
      page.drawSvgPath(
        `M ${cx - tri} ${cy - tri * 0.7} L ${cx} ${cy + tri * 0.7} L ${cx + tri} ${cy - tri * 0.7} Z`,
        {
          color: accentColor,
          opacity: 0.78,
        }
      );
      page.drawCircle({
        x: sheetWpt - insetPt,
        y: sheetHpt - insetPt,
        size: 1.0 * MM_TO_PT,
        color: accentColor,
        opacity: 0.8,
      });
      drawCornerL(sheetWpt - insetPt, sheetHpt - insetPt, -1, -1);
    } else {
      page.drawCircle({
        x: cx,
        y: cy,
        size: tri * 0.65,
        borderColor: markColor,
        borderWidth: 0.45,
        opacity: 0,
        borderOpacity: 0.9,
      });
      page.drawLine({
        start: { x: cx - tri, y: cy },
        end: { x: cx + tri, y: cy },
        thickness: 0.35,
        color: markColor,
        opacity: 0.85,
      });
      page.drawLine({
        start: { x: cx, y: cy - tri },
        end: { x: cx, y: cy + tri },
        thickness: 0.35,
        color: markColor,
        opacity: 0.85,
      });
      const kx = insetPt + dx;
      const ky = insetPt + dy;
      page.drawCircle({
        x: kx,
        y: ky,
        size: 1.2 * MM_TO_PT,
        borderColor: markColor,
        borderWidth: 0.4,
        opacity: 0,
        borderOpacity: 0.85,
      });
      drawCornerL(kx, ky, 1, 1);
    }
  }
}

export interface A4SlotEdgeExposure {
  hasLeft: boolean;
  hasRight: boolean;
  hasTop: boolean;
  hasBottom: boolean;
}

/**
 * Determines which trim edges of each placed slot touch a neighboring slot (internal shared seam).
 * Used to suppress internal fold ticks and to keep outer-only bleed on exposed perimeter edges.
 */
export function computeSlotEdgeExposure(
  trimRects: Array<{ tx1: number; ty1: number; tx2: number; ty2: number }>,
  touchTol = 0.18,
  minOverlap = 1.0
): A4SlotEdgeExposure[] {
  return trimRects.map((a, i) => {
    let hasLeft = false;
    let hasRight = false;
    let hasTop = false;
    let hasBottom = false;
    for (let j = 0; j < trimRects.length; j += 1) {
      if (i === j) continue;
      const b = trimRects[j];
      const overlapY = Math.min(a.ty2, b.ty2) - Math.max(a.ty1, b.ty1);
      const overlapX = Math.min(a.tx2, b.tx2) - Math.max(a.tx1, b.tx1);
      if (overlapY > minOverlap) {
        if (Math.abs(b.tx2 - a.tx1) <= touchTol) hasLeft = true;
        if (Math.abs(b.tx1 - a.tx2) <= touchTol) hasRight = true;
      }
      if (overlapX > minOverlap) {
        if (Math.abs(b.ty2 - a.ty1) <= touchTol) hasTop = true;
        if (Math.abs(b.ty1 - a.ty2) <= touchTol) hasBottom = true;
      }
    }
    return { hasLeft, hasRight, hasTop, hasBottom };
  });
}

/**
 * Computes deduplicated cut line segments along shared/trim edges in shared-cut mode so each
 * physical cut is rendered strictly once (no doubled toner density on touching seams).
 */
export function computeA4SharedCutInnerLines(params: {
  slots: A4PlacedSlot[];
  sheetWidthMm: number;
  sheetHeightMm: number;
  side: 'front' | 'back';
  duplexFlip: 'short-edge' | 'long-edge';
  slotBleedMm?: number;
}): A4CutGuideSegmentMm[] {
  const { slots, sheetWidthMm, sheetHeightMm, side, duplexFlip, slotBleedMm = 0 } = params;
  if (slots.length === 0) return [];

  const coordTol = 0.15;
  const hitTol = 0.08;
  const rects = slots.map((slot) => {
    const pos =
      side === 'back'
        ? mirrorA4SlotForBack(slot, sheetWidthMm, sheetHeightMm, duplexFlip)
        : { xMm: slot.xMm, yMm: slot.yMm };
    return {
      tx1: pos.xMm + slotBleedMm,
      ty1: pos.yMm + slotBleedMm,
      tx2: pos.xMm + slot.placedWidthMm - slotBleedMm,
      ty2: pos.yMm + slot.placedHeightMm - slotBleedMm,
    };
  });

  const dedupeCoords = (values: number[]): number[] => {
    const sorted = [...values].sort((a, b) => a - b);
    const out: number[] = [];
    for (const v of sorted) {
      if (out.length === 0 || Math.abs(v - out[out.length - 1]) > coordTol) {
        out.push(v);
      }
    }
    return out;
  };

  const mergeSpans = (spans: Array<[number, number]>): Array<[number, number]> => {
    const sorted = spans.filter(([a, b]) => b - a >= 0.4).sort((a, b) => a[0] - b[0]);
    const out: Array<[number, number]> = [];
    for (const [a, b] of sorted) {
      if (out.length === 0 || a > out[out.length - 1][1] + 0.05) {
        out.push([a, b]);
      } else {
        out[out.length - 1][1] = Math.max(out[out.length - 1][1], b);
      }
    }
    return out;
  };

  const segments: A4CutGuideSegmentMm[] = [];
  const xs = dedupeCoords(rects.flatMap((r) => [r.tx1, r.tx2]));
  const ys = dedupeCoords(rects.flatMap((r) => [r.ty1, r.ty2]));

  for (const cx of xs) {
    const spans: Array<[number, number]> = [];
    for (const r of rects) {
      if (Math.abs(r.tx1 - cx) <= hitTol || Math.abs(r.tx2 - cx) <= hitTol) {
        spans.push([r.ty1, r.ty2]);
      }
    }
    for (const [y1, y2] of mergeSpans(spans)) {
      segments.push({
        x1Mm: Number(cx.toFixed(3)),
        y1Mm: Number(y1.toFixed(3)),
        x2Mm: Number(cx.toFixed(3)),
        y2Mm: Number(y2.toFixed(3)),
      });
    }
  }

  for (const cy of ys) {
    const spans: Array<[number, number]> = [];
    for (const r of rects) {
      if (Math.abs(r.ty1 - cy) <= hitTol || Math.abs(r.ty2 - cy) <= hitTol) {
        spans.push([r.tx1, r.tx2]);
      }
    }
    for (const [x1, x2] of mergeSpans(spans)) {
      segments.push({
        x1Mm: Number(x1.toFixed(3)),
        y1Mm: Number(cy.toFixed(3)),
        x2Mm: Number(x2.toFixed(3)),
        y2Mm: Number(cy.toFixed(3)),
      });
    }
  }

  return segments;
}

/**
 * Computes deduplicated straight cut guide segments extending from each slot's trim line to the
 * A4 printable-area boundary (`marginMm`) without ever crossing any slot's artwork/bleed box.
 * Coordinates are top-down mm so both SVG preview and PDF export share identical geometry.
 */
export function computeA4ExtendedCutGuides(params: {
  slots: A4PlacedSlot[];
  sheetWidthMm: number;
  sheetHeightMm: number;
  marginMm: number;
  bleedMm: number;
  outerBleedMm?: number;
  side: 'front' | 'back';
  duplexFlip: 'short-edge' | 'long-edge';
}): A4CutGuideSegmentMm[] {
  const {
    slots,
    sheetWidthMm,
    sheetHeightMm,
    marginMm,
    bleedMm,
    outerBleedMm = 0,
    side,
    duplexFlip,
  } = params;
  if (slots.length === 0) return [];

  const safeBleed = Math.max(0, bleedMm);
  const safeOuterBleed = Math.max(0, outerBleedMm);
  const breathGap = 0.4;
  const minSegLen = 0.5;
  const coordTol = 0.15;
  const hitTol = 0.05;

  const minBoundX = Math.max(0, marginMm);
  const maxBoundX = Math.max(minBoundX, sheetWidthMm - marginMm);
  const minBoundY = Math.max(0, marginMm);
  const maxBoundY = Math.max(minBoundY, sheetHeightMm - marginMm);

  const trimRects = slots.map((slot) => {
    const pos =
      side === 'back'
        ? mirrorA4SlotForBack(slot, sheetWidthMm, sheetHeightMm, duplexFlip)
        : { xMm: slot.xMm, yMm: slot.yMm };
    return {
      tx1: pos.xMm + safeBleed,
      ty1: pos.yMm + safeBleed,
      tx2: pos.xMm + slot.placedWidthMm - safeBleed,
      ty2: pos.yMm + slot.placedHeightMm - safeBleed,
    };
  });
  const exposures = safeOuterBleed > 0 ? computeSlotEdgeExposure(trimRects) : null;

  const rects = trimRects.map((tr, idx) => {
    const exp = exposures?.[idx];
    const bx1 = safeOuterBleed > 0 ? tr.tx1 - (exp?.hasLeft ? 0 : safeOuterBleed) : tr.tx1 - safeBleed;
    const by1 = safeOuterBleed > 0 ? tr.ty1 - (exp?.hasTop ? 0 : safeOuterBleed) : tr.ty1 - safeBleed;
    const bx2 = safeOuterBleed > 0 ? tr.tx2 + (exp?.hasRight ? 0 : safeOuterBleed) : tr.tx2 + safeBleed;
    const by2 = safeOuterBleed > 0 ? tr.ty2 + (exp?.hasBottom ? 0 : safeOuterBleed) : tr.ty2 + safeBleed;
    return {
      bx1,
      by1,
      bx2,
      by2,
      tx1: tr.tx1,
      ty1: tr.ty1,
      tx2: tr.tx2,
      ty2: tr.ty2,
    };
  });

  const dedupeCoords = (values: number[]): number[] => {
    const sorted = [...values].sort((a, b) => a - b);
    const out: number[] = [];
    for (const v of sorted) {
      if (out.length === 0 || Math.abs(v - out[out.length - 1]) > coordTol) {
        out.push(v);
      }
    }
    return out;
  };

  const subtractBlocked = (
    lo: number,
    hi: number,
    blocked: Array<[number, number]>
  ): Array<[number, number]> => {
    if (hi - lo < minSegLen) return [];
    const clipped = blocked
      .map(([a, b]): [number, number] => [Math.max(lo, a), Math.min(hi, b)])
      .filter(([a, b]) => b > a)
      .sort((a, b) => a[0] - b[0]);

    const merged: Array<[number, number]> = [];
    for (const seg of clipped) {
      if (merged.length === 0 || seg[0] > merged[merged.length - 1][1]) {
        merged.push([seg[0], seg[1]]);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], seg[1]);
      }
    }

    const free: Array<[number, number]> = [];
    let cursor = lo;
    for (const [a, b] of merged) {
      if (a - cursor >= minSegLen) {
        free.push([cursor, a]);
      }
      cursor = Math.max(cursor, b);
    }
    if (hi - cursor >= minSegLen) {
      free.push([cursor, hi]);
    }
    return free;
  };

  const cutXs = dedupeCoords(rects.flatMap((r) => [r.tx1, r.tx2]));
  const cutYs = dedupeCoords(rects.flatMap((r) => [r.ty1, r.ty2]));
  const segments: A4CutGuideSegmentMm[] = [];

  for (const cx of cutXs) {
    if (cx < minBoundX - hitTol || cx > maxBoundX + hitTol) continue;
    const clampedX = Number(clampMmRange(cx, minBoundX, maxBoundX).toFixed(3));
    const blocked: Array<[number, number]> = [];
    for (const r of rects) {
      if (cx >= r.bx1 - hitTol && cx <= r.bx2 + hitTol) {
        blocked.push([r.by1 - breathGap, r.by2 + breathGap]);
      }
    }
    for (const [y1, y2] of subtractBlocked(minBoundY, maxBoundY, blocked)) {
      segments.push({
        x1Mm: clampedX,
        y1Mm: Number(y1.toFixed(3)),
        x2Mm: clampedX,
        y2Mm: Number(y2.toFixed(3)),
      });
    }
  }

  for (const cy of cutYs) {
    if (cy < minBoundY - hitTol || cy > maxBoundY + hitTol) continue;
    const clampedY = Number(clampMmRange(cy, minBoundY, maxBoundY).toFixed(3));
    const blocked: Array<[number, number]> = [];
    for (const r of rects) {
      if (cy >= r.by1 - hitTol && cy <= r.by2 + hitTol) {
        blocked.push([r.bx1 - breathGap, r.bx2 + breathGap]);
      }
    }
    for (const [x1, x2] of subtractBlocked(minBoundX, maxBoundX, blocked)) {
      segments.push({
        x1Mm: Number(x1.toFixed(3)),
        y1Mm: clampedY,
        x2Mm: Number(x2.toFixed(3)),
        y2Mm: clampedY,
      });
    }
  }

  return segments;
}

function drawCellPrintMarks(
  page: PDFPage,
  slotXPt: number,
  slotYPt: number,
  slotWPt: number,
  slotHPt: number,
  bleedPt: number,
  rotated90: boolean,
  cutLineStyle: CutLineStyle,
  cutLineWidthPt: number,
  includeFoldMarks: boolean,
  skipCornerTicks: boolean,
  options?: {
    skipRectBorder?: boolean;
    exposure?: A4SlotEdgeExposure;
    outerBleedPt?: number;
    cutLineGapPt?: number;
  }
): void {
  const trimX = slotXPt + bleedPt;
  const trimY = slotYPt + bleedPt;
  const trimW = Math.max(1, slotWPt - bleedPt * 2);
  const trimH = Math.max(1, slotHPt - bleedPt * 2);
  const cutColor = rgb(0.42, 0.42, 0.42);
  const foldColor = rgb(0.5, 0.5, 0.5);
  const safeWidth = Math.max(0.1, Math.min(1.2, cutLineWidthPt));
  const dashSpec = buildCutLineDashPattern(
    cutLineStyle,
    safeWidth,
    options?.cutLineGapPt ?? getDefaultCutLineGapPt(cutLineStyle)
  );
  const exp = options?.exposure;
  const extLeftPt = exp ? (exp.hasLeft ? 0 : (options?.outerBleedPt ?? bleedPt)) : bleedPt;
  const extRightPt = exp ? (exp.hasRight ? 0 : (options?.outerBleedPt ?? bleedPt)) : bleedPt;
  const extTopPt = exp ? (exp.hasTop ? 0 : (options?.outerBleedPt ?? bleedPt)) : bleedPt;
  const extBottomPt = exp ? (exp.hasBottom ? 0 : (options?.outerBleedPt ?? bleedPt)) : bleedPt;

  if (cutLineStyle !== 'none') {
    if (!options?.skipRectBorder && cutLineStyle !== 'corner-ticks') {
      page.pushOperators(pushGraphicsState());
      page.pushOperators(
        setLineCap(dashSpec.lineCap === 'round' ? LineCapStyle.Round : LineCapStyle.Butt)
      );
      page.drawRectangle({
        x: trimX,
        y: trimY,
        width: trimW,
        height: trimH,
        borderColor: cutColor,
        borderWidth: safeWidth,
        ...(dashSpec.dashArray ? { borderDashArray: dashSpec.dashArray } : {}),
        opacity: 0,
        borderOpacity: cutLineStyle === 'dotted' ? 0.85 : 0.78,
      });
      page.pushOperators(popGraphicsState());
    }

    // Short crisp corner ticks just outside bleed boundary (skipped when extended guides are enabled)
    if (!skipCornerTicks) {
      const tick = 1.8 * MM_TO_PT;
      const gap = 0.4 * MM_TO_PT;
      const corners: Array<[number, number, number, number, number, number, boolean, boolean]> = [
        [trimX, trimY, -1, -1, extLeftPt, extBottomPt, !exp?.hasLeft, !exp?.hasBottom],
        [trimX + trimW, trimY, 1, -1, extRightPt, extBottomPt, !exp?.hasRight, !exp?.hasBottom],
        [trimX, trimY + trimH, -1, 1, extLeftPt, extTopPt, !exp?.hasLeft, !exp?.hasTop],
        [trimX + trimW, trimY + trimH, 1, 1, extRightPt, extTopPt, !exp?.hasRight, !exp?.hasTop],
      ];
      for (const [cx, cy, sx, sy, padX, padY, showX, showY] of corners) {
        if (showX) {
          page.drawLine({
            start: { x: cx + sx * (padX + gap), y: cy },
            end: { x: cx + sx * (padX + gap + tick), y: cy },
            thickness: safeWidth,
            color: cutColor,
            opacity: 0.85,
          });
        }
        if (showY) {
          page.drawLine({
            start: { x: cx, y: cy + sy * (padY + gap) },
            end: { x: cx, y: cy + sy * (padY + gap + tick) },
            thickness: safeWidth,
            color: cutColor,
            opacity: 0.85,
          });
        }
      }
    }
  }

  // Center fold/crease marks along the booklet spine (only on exposed outer edges to avoid touching neighbors)
  if (includeFoldMarks) {
    const foldLen = 2.0 * MM_TO_PT;
    const foldGap = 0.4 * MM_TO_PT;
    if (!rotated90) {
      const fx = trimX + trimW / 2;
      if (!exp?.hasBottom) {
        page.drawLine({
          start: { x: fx, y: trimY - extBottomPt - foldGap },
          end: { x: fx, y: trimY - extBottomPt - foldGap - foldLen },
          thickness: safeWidth,
          color: foldColor,
          opacity: 0.85,
        });
      }
      if (!exp?.hasTop) {
        page.drawLine({
          start: { x: fx, y: trimY + trimH + extTopPt + foldGap },
          end: { x: fx, y: trimY + trimH + extTopPt + foldGap + foldLen },
          thickness: safeWidth,
          color: foldColor,
          opacity: 0.85,
        });
      }
    } else {
      const fy = trimY + trimH / 2;
      if (!exp?.hasLeft) {
        page.drawLine({
          start: { x: trimX - extLeftPt - foldGap, y: fy },
          end: { x: trimX - extLeftPt - foldGap - foldLen, y: fy },
          thickness: safeWidth,
          color: foldColor,
          opacity: 0.85,
        });
      }
      if (!exp?.hasRight) {
        page.drawLine({
          start: { x: trimX + trimW + extRightPt + foldGap, y: fy },
          end: { x: trimX + trimW + extRightPt + foldGap + foldLen, y: fy },
          thickness: safeWidth,
          color: foldColor,
          opacity: 0.85,
        });
      }
    }
  }
}

/**
 * Post-processes a jsPDF output buffer via pdf-lib:
 * 1) Composes duplex spreads onto true A4 sheets (N-up, with 0deg/90deg auto-rotation, shared
 *    vector trim/fold marks, subtle feed-edge & mirror registration marks, printer drift dx/dy,
 *    and flexible manual/auto duplex page ordering).
 * 2) Optionally embeds `strofa_project.json` inside the PDF (/EmbeddedFiles) for full round-trip editing.
 */
export async function attachProjectAndApplyNup(
  sourcePdfBytes: Uint8Array,
  project: ChapbookProject,
  options: PdfExportOptions,
  compositionMeta?: NupCompositionMeta
): Promise<Uint8Array> {
  const shouldNup =
    Boolean(options.nupOnA4) && options.mode === 'duplex-imposed';
  const shouldEmbed = options.embedProjectSource !== false;
  const sideFilter = options.sideFilter ?? 'all';
  const pageOrder = options.duplexPageOrder ?? 'interleaved';
  const reverseBack = Boolean(options.reverseBackOrder);
  const includeFeedMarks = options.includeFeedMarks !== false;

  const clampShift = (v: number | undefined) =>
    Math.max(-5, Math.min(5, Number.isFinite(v) ? (v as number) : 0));
  const shiftXPt = clampShift(options.duplexOffsetXMm) * MM_TO_PT;
  // User-facing Y offset: positive = down, negative = up (PDF Y grows upward, so negate)
  const shiftYPt = -clampShift(options.duplexOffsetYMm) * MM_TO_PT;

  if (!shouldNup && !shouldEmbed && sideFilter === 'all' && pageOrder === 'interleaved') {
    return sourcePdfBytes;
  }

  const srcDoc = await PDFDocument.load(sourcePdfBytes);
  let targetDoc: PDFDocument = srcDoc;
  let appliedSummary: string | null = null;

  if (shouldNup && srcDoc.getPageCount() >= 2) {
    const effCut = getEffectiveA4CutSettings(project.settings, {
      nupCutMode: options.nupCutMode,
      nupSharedCutInnerLine: options.nupSharedCutInnerLine,
      nupSharedCutOuterBleed: options.nupSharedCutOuterBleed,
      cutLineStyle: options.includeCropMarks ? options.cutLineStyle : 'none',
      cutLineWidthPt: options.cutLineWidthPt,
      cutLineGapPt: options.cutLineGapPt,
      cutLinesExtendToMargin: options.cutLinesExtendToMargin,
      printerMarginMm: options.printerMarginMm,
      nupUsePrinterMarginsAsPageMargins: options.nupUsePrinterMarginsAsPageMargins,
      nupGapMm: options.nupGapMm,
      nupAnchor: options.nupAnchor,
      nupAnchorOffsetXMm: options.nupAnchorOffsetXMm,
      nupAnchorOffsetYMm: options.nupAnchorOffsetYMm,
      nupStripMode: options.nupStripMode,
      nupLayoutMode: options.nupLayoutMode,
      nupCopies: options.nupCopies,
      creepMode: options.creepMode,
    });
    const isSharedCut = effCut.cutMode === 'shared-cut';
    const activeCutStyle: CutLineStyle = options.includeCropMarks
      ? effCut.cutLineStyle === 'none'
        ? 'dotted'
        : effCut.cutLineStyle
      : 'none';
    const extendGuides = activeCutStyle !== 'none' && effCut.cutLinesExtendToMargin;
    const bleedMm = compositionMeta?.bleedMm ?? 0;
    const outerBleedMm =
      isSharedCut && effCut.sharedCutOuterBleed && !effCut.nupUsePrinterMarginsAsPageMargins
        ? bleedMm
        : 0;
    const layoutMarginMm = effCut.nupUsePrinterMarginsAsPageMargins
      ? 0
      : effCut.printerMarginMm + outerBleedMm;

    const pageCount = srcDoc.getPageCount();
    const sheetPairCount = Math.floor(pageCount / 2);
    const impositionSheets = calculateSaddleStitchImposition(
      sheetPairCount,
      project.settings.creepPerSheetMm
    );

    const cellInputs: A4SheetCellInput[] = [];
    for (let i = 0; i < sheetPairCount; i += 1) {
      const sz = srcDoc.getPage(i * 2).getSize();
      const srcW = sz.width * PT_TO_MM;
      const srcH = sz.height * PT_TO_MM;
      const creepOffsetMm = impositionSheets[i]?.creepOffsetMm ?? 0;
      const trim = computeSheetTrimDimensions(project.settings, creepOffsetMm, effCut.creepMode);
      cellInputs.push({
        sheetIndex: i + 1,
        widthMm: isSharedCut ? trim.sheetWidthMm : srcW,
        heightMm: isSharedCut ? trim.sheetHeightMm : srcH,
        trimWidthMm: trim.sheetWidthMm,
        trimHeightMm: trim.sheetHeightMm,
        creepOffsetMm,
      });
    }

    const plan = computeA4SheetsLayout(cellInputs, {
      marginMm: layoutMarginMm,
      gapMm: effCut.effectiveGapMm,
      anchor: effCut.anchor,
      anchorOffsetXMm: effCut.anchorOffsetXMm,
      anchorOffsetYMm: effCut.anchorOffsetYMm,
      layoutMode: effCut.layoutMode,
      copies: effCut.copies,
      stripMode: effCut.stripMode,
      allowRotation: true,
    });

    const anchorCodeMap: Record<A4AnchorPosition, string> = {
      center: '',
      'top-left': 'TL',
      'top-right': 'TR',
      'bottom-left': 'BL',
      'bottom-right': 'BR',
    };
    const anchorCode = anchorCodeMap[plan.anchor];
    const anchorTag = anchorCode
      ? ` ${anchorCode}${plan.anchorOffsetXMm || plan.anchorOffsetYMm ? `+${plan.anchorOffsetXMm}/${plan.anchorOffsetYMm}` : ''}`
      : '';
    const cutTag = isSharedCut ? (outerBleedMm > 0 ? ' 1CUT+OBL' : ' 1CUT') : '';
    const layoutTag =
      plan.layoutMode === 'repeat-columns'
        ? ` REPEATx${plan.totalCopiesPrinted}`
        : plan.stripMode
          ? ' STRIP'
          : '';
    appliedSummary = `A4 ${plan.cols}x${plan.rows}${plan.rotated90 ? ' R90' : ''}${layoutTag}${cutTag}${anchorTag}`;
    const nupDoc = await PDFDocument.create();
    const labelFont = await nupDoc.embedFont(StandardFonts.Helvetica);

    const a4WPt = plan.sheetWidthMm * MM_TO_PT;
    const a4HPt = plan.sheetHeightMm * MM_TO_PT;
    const bleedPt = bleedMm * MM_TO_PT;
    const outerBleedPt = outerBleedMm * MM_TO_PT;

    const embeddedPages = await nupDoc.embedPages(srcDoc.getPages());

    const renderGroupSide = (sheetPlan: A4ComposedSheet, side: 'front' | 'back') => {
      const targetPage = nupDoc.addPage([a4WPt, a4HPt]);
      const dx = side === 'back' ? shiftXPt : 0;
      const dy = side === 'back' ? shiftYPt : 0;

      const positioned = sheetPlan.slots.map((slot) => {
        const posMm =
          side === 'back'
            ? mirrorA4SlotForBack(slot, plan.sheetWidthMm, plan.sheetHeightMm, options.duplexFlip)
            : { xMm: slot.xMm, yMm: slot.yMm };
        const insetMm = isSharedCut ? 0 : bleedMm;
        return {
          slot,
          posMm,
          tx1: posMm.xMm + insetMm,
          ty1: posMm.yMm + insetMm,
          tx2: posMm.xMm + slot.placedWidthMm - insetMm,
          ty2: posMm.yMm + slot.placedHeightMm - insetMm,
        };
      });
      const exposures = computeSlotEdgeExposure(positioned);

      for (let slotIdx = 0; slotIdx < positioned.length; slotIdx += 1) {
        const { slot, posMm } = positioned[slotIdx];
        const exp = exposures[slotIdx];

        const slotWPt = slot.placedWidthMm * MM_TO_PT;
        const slotHPt = slot.placedHeightMm * MM_TO_PT;
        const slotX = posMm.xMm * MM_TO_PT + dx;
        // Convert top-down yMm to bottom-up PDF coordinates
        const slotY = a4HPt - (posMm.yMm + slot.placedHeightMm) * MM_TO_PT + dy;

        const embedded = embeddedPages[side === 'front' ? slot.sheetArrayIndex * 2 : slot.sheetArrayIndex * 2 + 1];
        const embW = embedded.width;
        const embH = embedded.height;

        if (isSharedCut && outerBleedMm > 0) {
          // Draw flush trim slots while clipping internal seams and preserving outer perimeter bleed
          const extLPt = exp.hasLeft ? 0 : outerBleedPt;
          const extRPt = exp.hasRight ? 0 : outerBleedPt;
          const extTPt = exp.hasTop ? 0 : outerBleedPt;
          const extBPt = exp.hasBottom ? 0 : outerBleedPt;
          const srcDrawX = slotX - bleedPt;
          const srcDrawY = slotY - bleedPt;

          targetPage.pushOperators(
            pushGraphicsState(),
            rectangle(slotX - extLPt, slotY - extBPt, slotWPt + extLPt + extRPt, slotHPt + extTPt + extBPt),
            clip(),
            endPath()
          );
          if (slot.rotated90) {
            targetPage.drawPage(embedded, {
              x: srcDrawX + embH,
              y: srcDrawY,
              width: embW,
              height: embH,
              rotate: degrees(90),
            });
          } else {
            targetPage.drawPage(embedded, {
              x: srcDrawX,
              y: srcDrawY,
              width: embW,
              height: embH,
            });
          }
          targetPage.pushOperators(popGraphicsState());
        } else if (slot.rotated90) {
          // 90deg CCW rotation places (0,0) at bottom-right of slot [slotX+embH, slotY]
          targetPage.drawPage(embedded, {
            x: slotX + embH,
            y: slotY,
            width: embW,
            height: embH,
            rotate: degrees(90),
          });
        } else {
          targetPage.drawPage(embedded, {
            x: slotX,
            y: slotY,
            width: embW,
            height: embH,
          });
        }

        drawCellPrintMarks(
          targetPage,
          slotX,
          slotY,
          slotWPt,
          slotHPt,
          isSharedCut ? 0 : bleedPt,
          slot.rotated90,
          activeCutStyle,
          effCut.cutLineWidthPt,
          options.includeFoldMarks,
          extendGuides,
          {
            skipRectBorder: isSharedCut,
            exposure: isSharedCut ? exp : undefined,
            outerBleedPt: isSharedCut ? outerBleedPt : bleedPt,
            cutLineGapPt: effCut.cutLineGapPt,
          }
        );
      }

      if (isSharedCut && effCut.sharedCutInnerLine && activeCutStyle !== 'none') {
        const seamLines = computeA4SharedCutInnerLines({
          slots: sheetPlan.slots,
          sheetWidthMm: plan.sheetWidthMm,
          sheetHeightMm: plan.sheetHeightMm,
          side,
          duplexFlip: options.duplexFlip,
          slotBleedMm: 0,
        });
        const thinWidth = Math.max(0.1, Math.min(0.28, effCut.cutLineWidthPt));
        const seamSpec = buildCutLineDashPattern(activeCutStyle, thinWidth, effCut.cutLineGapPt, {
          thinSeam: true,
        });
        targetPage.pushOperators(pushGraphicsState());
        targetPage.pushOperators(
          setLineCap(seamSpec.lineCap === 'round' ? LineCapStyle.Round : LineCapStyle.Butt)
        );
        for (const seg of seamLines) {
          targetPage.drawLine({
            start: {
              x: seg.x1Mm * MM_TO_PT + dx,
              y: a4HPt - seg.y1Mm * MM_TO_PT + dy,
            },
            end: {
              x: seg.x2Mm * MM_TO_PT + dx,
              y: a4HPt - seg.y2Mm * MM_TO_PT + dy,
            },
            thickness: thinWidth,
            color: rgb(0.62, 0.62, 0.62),
            ...(seamSpec.dashArray ? { dashArray: seamSpec.dashArray } : {}),
            opacity: activeCutStyle === 'dotted' ? 0.68 : 0.55,
          });
        }
        targetPage.pushOperators(popGraphicsState());
      }

      if (extendGuides) {
        const guideMarginMm = effCut.nupUsePrinterMarginsAsPageMargins ? 0 : effCut.printerMarginMm;
        const guideSegments = computeA4ExtendedCutGuides({
          slots: sheetPlan.slots,
          sheetWidthMm: plan.sheetWidthMm,
          sheetHeightMm: plan.sheetHeightMm,
          marginMm: guideMarginMm,
          bleedMm: isSharedCut ? 0 : bleedMm,
          outerBleedMm,
          side,
          duplexFlip: options.duplexFlip,
        }).filter((seg) => {
          if (!effCut.nupUsePrinterMarginsAsPageMargins) return true;
          // Suppress guides lying flush on the factory edge of A4 (the edge itself is the cut line)
          const isHoriz = Math.abs(seg.y1Mm - seg.y2Mm) < 0.05;
          const isVert = Math.abs(seg.x1Mm - seg.x2Mm) < 0.05;
          if (isHoriz && (seg.y1Mm <= 0.15 || seg.y1Mm >= plan.sheetHeightMm - 0.15)) return false;
          if (isVert && (seg.x1Mm <= 0.15 || seg.x1Mm >= plan.sheetWidthMm - 0.15)) return false;
          return true;
        });
        const safeWidth = Math.max(0.1, Math.min(1.2, effCut.cutLineWidthPt));
        const guideSpec = buildCutLineDashPattern(activeCutStyle, safeWidth, effCut.cutLineGapPt);
        targetPage.pushOperators(pushGraphicsState());
        targetPage.pushOperators(
          setLineCap(guideSpec.lineCap === 'round' ? LineCapStyle.Round : LineCapStyle.Butt)
        );
        for (const seg of guideSegments) {
          targetPage.drawLine({
            start: {
              x: seg.x1Mm * MM_TO_PT + dx,
              y: a4HPt - seg.y1Mm * MM_TO_PT + dy,
            },
            end: {
              x: seg.x2Mm * MM_TO_PT + dx,
              y: a4HPt - seg.y2Mm * MM_TO_PT + dy,
            },
            thickness: safeWidth,
            color: rgb(0.42, 0.42, 0.42),
            ...(guideSpec.dashArray ? { dashArray: guideSpec.dashArray } : {}),
            opacity: 0.85,
          });
        }
        targetPage.pushOperators(popGraphicsState());
      }

      if (includeFeedMarks) {
        drawDuplexFeedAndRegistrationMarks(
          targetPage,
          side,
          a4WPt,
          a4HPt,
          options.duplexFlip,
          shiftXPt,
          shiftYPt
        );
      }

      if (options.includeSheetLabels) {
        const sideTag = side === 'front' ? 'FRONT' : 'BACK';
        const flipTag = options.duplexFlip === 'short-edge' ? 'SHORT-EDGE' : 'LONG-EDGE';
        const modeTag = effCut.creepMode === 'trim-width' ? 'TRIM-CREEP' : 'SHIFT-CREEP';
        const firstNum = sheetPlan.slots[0]?.sheetIndex ?? 1;
        const lastNum = sheetPlan.slots[sheetPlan.slots.length - 1]?.sheetIndex ?? firstNum;
        const shiftInfo =
          side === 'back' && (shiftXPt !== 0 || shiftYPt !== 0)
            ? ` | dx=${clampShift(options.duplexOffsetXMm).toFixed(1)} dy=${clampShift(options.duplexOffsetYMm).toFixed(1)}mm`
            : '';
        const slugLayout =
          plan.layoutMode === 'repeat-columns'
            ? `REPEATx${plan.totalCopiesPrinted}`
            : plan.stripMode
              ? 'STRIP'
              : `${plan.cols}x${plan.rows}`;
        const slug = `A4 ${slugLayout}${plan.rotated90 ? ' R90' : ''}${anchorTag} | S${sheetPlan.a4Index}/${plan.a4Sheets.length} ${sideTag} | L:${firstNum}-${lastNum}/${sheetPairCount} | ${modeTag} | ${flipTag} | 100%${shiftInfo}`;
        targetPage.drawText(slug, {
          x: Math.max(4, effCut.printerMarginMm) * MM_TO_PT,
          y: Math.max(2.5, Math.min(4.2, effCut.printerMarginMm * 0.5)) * MM_TO_PT,
          size: 5.5,
          font: labelFont,
          color: rgb(0.45, 0.45, 0.45),
        });
      }
    };

    const groups = plan.a4Sheets;
    if (sideFilter === 'test-sheet') {
      if (groups.length > 0) {
        renderGroupSide(groups[0], 'front');
        renderGroupSide(groups[0], 'back');
      }
    } else if (sideFilter === 'fronts') {
      for (const g of groups) renderGroupSide(g, 'front');
    } else if (sideFilter === 'backs') {
      const backGroups = reverseBack ? [...groups].reverse() : groups;
      for (const g of backGroups) renderGroupSide(g, 'back');
    } else if (pageOrder === 'fronts-then-backs') {
      for (const g of groups) renderGroupSide(g, 'front');
      const backGroups = reverseBack ? [...groups].reverse() : groups;
      for (const g of backGroups) renderGroupSide(g, 'back');
    } else {
      for (const g of groups) {
        renderGroupSide(g, 'front');
        renderGroupSide(g, 'back');
      }
    }

    targetDoc = nupDoc;
  } else if (
    options.mode === 'duplex-imposed' &&
    srcDoc.getPageCount() >= 2 &&
    (sideFilter !== 'all' || pageOrder !== 'interleaved' || includeFeedMarks || shiftXPt !== 0 || shiftYPt !== 0)
  ) {
    // Non-N-up duplex-imposed PDF (e.g. direct A5/A4 spreads): still honor feed marks, dx/dy, ordering & sideFilter!
    const reorderedDoc = await PDFDocument.create();
    const pairCount = Math.floor(srcDoc.getPageCount() / 2);
    const embeddedPages = await reorderedDoc.embedPages(srcDoc.getPages());

    const copySide = (pageIdx: number, side: 'front' | 'back') => {
      const srcSize = srcDoc.getPage(pageIdx).getSize();
      const targetPage = reorderedDoc.addPage([srcSize.width, srcSize.height]);
      const dx = side === 'back' ? shiftXPt : 0;
      const dy = side === 'back' ? shiftYPt : 0;
      targetPage.drawPage(embeddedPages[pageIdx], {
        x: dx,
        y: dy,
        width: srcSize.width,
        height: srcSize.height,
      });
      if (includeFeedMarks) {
        drawDuplexFeedAndRegistrationMarks(
          targetPage,
          side,
          srcSize.width,
          srcSize.height,
          options.duplexFlip,
          shiftXPt,
          shiftYPt
        );
      }
    };

    const indices = Array.from({ length: pairCount }, (_, i) => i);
    if (sideFilter === 'test-sheet') {
      copySide(0, 'front');
      copySide(1, 'back');
    } else if (sideFilter === 'fronts') {
      for (const i of indices) copySide(i * 2, 'front');
    } else if (sideFilter === 'backs') {
      const backIdx = reverseBack ? [...indices].reverse() : indices;
      for (const i of backIdx) copySide(i * 2 + 1, 'back');
    } else if (pageOrder === 'fronts-then-backs') {
      for (const i of indices) copySide(i * 2, 'front');
      const backIdx = reverseBack ? [...indices].reverse() : indices;
      for (const i of backIdx) copySide(i * 2 + 1, 'back');
    } else {
      for (const i of indices) {
        copySide(i * 2, 'front');
        copySide(i * 2 + 1, 'back');
      }
    }

    targetDoc = reorderedDoc;
  }

  const now = new Date();
  targetDoc.setTitle(project.title || 'Chapbook');
  targetDoc.setAuthor(project.author || '');
  targetDoc.setSubject(
    appliedSummary
      ? `Strofa ${appliedSummary} duplex chapbook`
      : 'Strofa poetry chapbook'
  );
  targetDoc.setCreator('Strofa Chapbook Studio');
  targetDoc.setProducer('Strofa + pdf-lib');
  targetDoc.setCreationDate(now);
  targetDoc.setModificationDate(now);

  if (shouldEmbed) {
    const envelope: ProjectArchiveEnvelope = {
      schemaVersion: 1,
      app: 'strofa',
      exportedAtIso: now.toISOString(),
      pdfPageCount: targetDoc.getPageCount(),
      project: { ...project, isCloud: false },
    };
    const jsonBytes = new TextEncoder().encode(JSON.stringify(envelope));
    await targetDoc.attach(jsonBytes, EMBEDDED_PROJECT_FILENAME, {
      mimeType: 'application/json',
      description: 'Strofa chapbook project source archive (open back in Strofa to edit)',
      creationDate: now,
      modificationDate: now,
    });
  }

  return targetDoc.save();
}

function decodePdfStringValue(val: unknown): string {
  if (val instanceof PDFString) return val.decodeText();
  if (val instanceof PDFHexString) return val.decodeText();
  return '';
}

function isFlateEncoded(dict: PDFDict): boolean {
  const filter = dict.lookup(PDFName.of('Filter'));
  if (filter instanceof PDFName) {
    return filter.asString() === '/FlateDecode';
  }
  if (filter instanceof PDFArray) {
    for (let i = 0; i < filter.size(); i += 1) {
      const item = filter.lookup(i);
      if (item instanceof PDFName && item.asString() === '/FlateDecode') return true;
    }
  }
  return false;
}

function findFileSpecInNameTree(
  node: PDFDict | undefined,
  targetName: string
): PDFDict | null {
  if (!node) return null;

  const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
  if (names) {
    for (let i = 0; i + 1 < names.size(); i += 2) {
      const key = decodePdfStringValue(names.lookup(i));
      const spec = names.lookupMaybe(i + 1, PDFDict);
      if (!spec) continue;
      const uf = decodePdfStringValue(spec.lookup(PDFName.of('UF')));
      const f = decodePdfStringValue(spec.lookup(PDFName.of('F')));
      if (
        key.toLowerCase() === targetName.toLowerCase() ||
        uf.toLowerCase() === targetName.toLowerCase() ||
        f.toLowerCase() === targetName.toLowerCase()
      ) {
        return spec;
      }
    }
  }

  const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
  if (kids) {
    for (let i = 0; i < kids.size(); i += 1) {
      const kid = kids.lookupMaybe(i, PDFDict);
      const found = findFileSpecInNameTree(kid, targetName);
      if (found) return found;
    }
  }

  return null;
}

/**
 * Extracts an embedded `strofa_project.json` source archive from a Smart PDF exported by Strofa.
 * Detects whether the PDF was modified externally (e.g. edited visually in Adobe Acrobat / Preview).
 */
export async function extractProjectFromPdfBytes(
  pdfBytes: Uint8Array
): Promise<ExtractedPdfProject> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    throw new Error('Не удалось прочитать PDF-файл: возможно, он повреждён или защищён паролем.');
  }

  const namesDict = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const embeddedFilesTree = namesDict?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  const fileSpec = findFileSpecInNameTree(embeddedFilesTree, EMBEDDED_PROJECT_FILENAME);

  if (!fileSpec) {
    throw new Error(
      'В этом PDF нет встроенного исходника проекта «Строфы» (strofa_project.json). Экспортируйте PDF с включённой опцией «Встроить исходник проекта» или откройте файл .json.'
    );
  }

  const efDict = fileSpec.lookupMaybe(PDFName.of('EF'), PDFDict);
  const streamObj =
    efDict?.lookup(PDFName.of('UF')) ?? efDict?.lookup(PDFName.of('F'));

  if (!(streamObj instanceof PDFRawStream)) {
    throw new Error('Встроенный исходник проекта в PDF имеет неподдерживаемый формат потока.');
  }

  const MAX_EMBEDDED_RAW_BYTES = 25 * 1024 * 1024;
  const MAX_EMBEDDED_JSON_BYTES = 30 * 1024 * 1024;
  const rawBytes = streamObj.getContents();
  if (rawBytes.byteLength > MAX_EMBEDDED_RAW_BYTES) {
    throw new Error('Встроенный исходник проекта в PDF превышает допустимый размер (25 МБ).');
  }
  let jsonBytes: Uint8Array = rawBytes;
  if (isFlateEncoded(streamObj.dict)) {
    try {
      jsonBytes = unzlibSync(rawBytes);
    } catch {
      throw new Error('Не удалось распаковать встроенный файл проекта из PDF.');
    }
  }
  if (jsonBytes.byteLength > MAX_EMBEDDED_JSON_BYTES) {
    throw new Error('Распакованный исходник проекта превышает допустимый размер (30 МБ).');
  }

  let parsed: unknown;
  try {
    const jsonText = new TextDecoder('utf-8').decode(jsonBytes);
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Встроенный исходник strofa_project.json повреждён и не является корректным JSON.');
  }

  let project: ChapbookProject | null = null;
  let exportedAtIso: string | null = null;

  if (
    parsed &&
    typeof parsed === 'object' &&
    'project' in parsed &&
    (parsed as ProjectArchiveEnvelope).project
  ) {
    const env = parsed as ProjectArchiveEnvelope;
    project = env.project;
    exportedAtIso = typeof env.exportedAtIso === 'string' ? env.exportedAtIso : null;
  } else if (parsed && typeof parsed === 'object' && 'settings' in parsed && 'pages' in parsed) {
    project = parsed as ChapbookProject;
  }

  if (
    !project ||
    !project.settings ||
    !Array.isArray(project.pages) ||
    project.pages.length < 4
  ) {
    throw new Error('Встроенные данные проекта внутри PDF неполны.');
  }

  const warnings: string[] = [];
  let pdfModifiedAtIso: string | null = null;
  let wasModifiedExternally = false;

  try {
    const modDate = doc.getModificationDate();
    if (modDate) {
      pdfModifiedAtIso = modDate.toISOString();
      if (exportedAtIso) {
        const expMs = Date.parse(exportedAtIso);
        const modMs = modDate.getTime();
        // Tolerance of 2 minutes to avoid false positives from clock rounding during export
        if (Number.isFinite(expMs) && modMs - expMs > 120_000) {
          wasModifiedExternally = true;
          warnings.push(
            'PDF был изменён во внешнем редакторе после экспорта. Визуальные правки в PDF не переносятся обратно в проект — восстановится исходный макет на момент экспорта.'
          );
        }
      }
    }
  } catch {
    // Missing or malformed ModDate is harmless
  }

  const sanitizedProject = sanitizeImportedChapbookProject({
    ...project,
    isCloud: false,
    updatedAtMs: Date.now(),
  });

  return {
    project: sanitizedProject,
    exportedAtIso,
    pdfModifiedAtIso,
    wasModifiedExternally,
    warnings,
  };
}

export interface PrinterEdgeSafetyIssue {
  id: string;
  pageNumber?: number;
  kind: 'text-margin' | 'header' | 'footer' | 'frame' | 'background' | 'full-bleed';
  message: string;
}

export interface PrinterEdgeSafetyReport {
  flushEdgesCount: number;
  hasIssues: boolean;
  issues: PrinterEdgeSafetyIssue[];
  recommendedMarginsMm: {
    top: number;
    bottom: number;
    inner: number;
    outer: number;
  };
}

/**
 * Checks whether any printed content (body text, header, footer, frame, non-white background, full-bleed)
 * falls inside the printer's unprintable edge band when 'usePrinterMarginsAsPageMargins' is enabled.
 * Accounts for 90° A4 rotation, front/back duplex mirroring, saddle-stitch creep, and per-page margins.
 */
export function analyzePrinterEdgeSafety(params: {
  pages: ChapbookPage[];
  settings: ChapbookProject['settings'];
  plan: A4ComposedPlan;
  printerMarginMm: number;
  duplexFlip?: 'short-edge' | 'long-edge';
}): PrinterEdgeSafetyReport {
  const { pages, settings, plan, printerMarginMm } = params;
  const safePrinter = Math.max(0, printerMarginMm);
  const issues: PrinterEdgeSafetyIssue[] = [];
  const seen = new Set<string>();
  const addIssue = (issue: PrinterEdgeSafetyIssue) => {
    if (seen.has(issue.id)) return;
    seen.add(issue.id);
    issues.push(issue);
  };

  let flushEdgesCount = 0;
  let recTop = settings.marginTopMm;
  let recBottom = settings.marginBottomMm;
  let recOuter = settings.marginOuterMm;
  const recInner = settings.marginInnerMm;

  const pageMap = new Map<number, ChapbookPage>();
  for (const p of pages) pageMap.set(p.pageNumber, p);

  const impositionSheets = calculateSaddleStitchImposition(
    settings.sheetCount,
    settings.creepPerSheetMm
  );
  const sheetByIdx = new Map(impositionSheets.map((s) => [s.sheetIndex, s]));

  const eps = 0.15;
  const isNonWhite = (hex: string) => hex.trim().toLowerCase() !== '#ffffff';

  for (const sheet of plan.a4Sheets) {
    for (const side of ['front', 'back'] as const) {
      for (const slot of sheet.slots) {
        const pos =
          side === 'front'
            ? { xMm: slot.xMm, yMm: slot.yMm }
            : mirrorA4SlotForBack(
                slot,
                plan.sheetWidthMm,
                plan.sheetHeightMm,
                params.duplexFlip ?? 'short-edge'
              );
        const distLeft = pos.xMm;
        const distRight = plan.sheetWidthMm - (pos.xMm + slot.placedWidthMm);
        const distTop = pos.yMm;
        const distBottom = plan.sheetHeightMm - (pos.yMm + slot.placedHeightMm);

        if (distLeft <= eps) flushEdgesCount += 1;
        if (distRight <= eps) flushEdgesCount += 1;
        if (distTop <= eps) flushEdgesCount += 1;
        if (distBottom <= eps) flushEdgesCount += 1;

        const imp = sheetByIdx.get(slot.sheetIndex);
        if (!imp) continue;
        const sidePages = side === 'front' ? imp.front : imp.back;
        const leftNum = sidePages.leftPage;
        const rightNum = sidePages.rightPage;
        const leftPage = pageMap.get(leftNum);
        const rightPage = pageMap.get(rightNum);

        // Map physical A4 edges -> spread edges (unrotated: top=top, bottom=bottom, left=leftOuter, right=rightOuter;
        // rotated 90° CCW: A4-top = spread-rightOuter, A4-bottom = spread-leftOuter, A4-left = spread-top, A4-right = spread-bottom)
        const edgeBindings: Array<{
          distMm: number;
          edgeLabel: string;
          spreadSide: 'top' | 'bottom' | 'left-outer' | 'right-outer';
        }> = slot.rotated90
          ? [
              { distMm: distLeft, edgeLabel: 'левый край A4', spreadSide: 'top' },
              { distMm: distRight, edgeLabel: 'правый край A4', spreadSide: 'bottom' },
              { distMm: distTop, edgeLabel: 'верхний край A4', spreadSide: 'right-outer' },
              { distMm: distBottom, edgeLabel: 'нижний край A4', spreadSide: 'left-outer' },
            ]
          : [
              { distMm: distTop, edgeLabel: 'верхний край A4', spreadSide: 'top' },
              { distMm: distBottom, edgeLabel: 'нижний край A4', spreadSide: 'bottom' },
              { distMm: distLeft, edgeLabel: 'левый край A4', spreadSide: 'left-outer' },
              { distMm: distRight, edgeLabel: 'правый край A4', spreadSide: 'right-outer' },
            ];

        for (const edge of edgeBindings) {
          if (edge.distMm >= safePrinter - eps) continue;
          const involvedPages: Array<{ pg: ChapbookPage; isLeft: boolean }> =
            edge.spreadSide === 'left-outer'
              ? leftPage
                ? [{ pg: leftPage, isLeft: true }]
                : []
              : edge.spreadSide === 'right-outer'
                ? rightPage
                  ? [{ pg: rightPage, isLeft: false }]
                  : []
                : [
                    ...(leftPage ? [{ pg: leftPage, isLeft: true }] : []),
                    ...(rightPage ? [{ pg: rightPage, isLeft: false }] : []),
                  ];

          for (const { pg } of involvedPages) {
            const st = resolvePageStyle(pg, settings);
            const m = resolvePageMargins(pg, settings);
            const creepShift = settings.creepMode === 'shift-content' ? imp.creepOffsetMm : 0;

            if (pg.illustration?.placement === 'full-bleed') {
              addIssue({
                id: `fb-${pg.pageNumber}-${edge.spreadSide}`,
                pageNumber: pg.pageNumber,
                kind: 'full-bleed',
                message: `Стр. ${pg.pageNumber}: иллюстрация навылет попадает в непечатаемое поле (${edge.edgeLabel}) — будет белая полоса.`,
              });
            } else if (isNonWhite(st.backgroundColor)) {
              addIssue({
                id: `bg-${pg.pageNumber}`,
                pageNumber: pg.pageNumber,
                kind: 'background',
                message: `Стр. ${pg.pageNumber}: цветной фон (${st.backgroundColor}) у края A4 оставит белую кайму ${safePrinter} мм.`,
              });
            }

            if (st.ornament === 'frame') {
              const insetMm = Math.min(m.outerMm, m.topMm) * 0.65;
              if (edge.distMm + insetMm < safePrinter) {
                addIssue({
                  id: `frame-${pg.pageNumber}-${edge.spreadSide}`,
                  pageNumber: pg.pageNumber,
                  kind: 'frame',
                  message: `Стр. ${pg.pageNumber}: рамка (${(edge.distMm + insetMm).toFixed(1)} мм от края) срежется при поле принтера ${safePrinter} мм.`,
                });
              }
            }

            if (edge.spreadSide === 'top') {
              if (edge.distMm + m.topMm < safePrinter) {
                const need = Number((safePrinter - edge.distMm + 0.5).toFixed(1));
                recTop = Math.max(recTop, need);
                addIssue({
                  id: `mtop-${pg.pageNumber}`,
                  pageNumber: pg.pageNumber,
                  kind: 'text-margin',
                  message: `Стр. ${pg.pageNumber}: верхнее поле (${(edge.distMm + m.topMm).toFixed(1)} мм от края) меньше поля принтера ${safePrinter} мм.`,
                });
              }
              if (st.showHeader && st.headerText.trim()) {
                const headerDist = edge.distMm + Math.max(3, m.topMm * 0.42);
                if (headerDist < safePrinter) {
                  const need = Number(((safePrinter - edge.distMm) / 0.42 + 0.5).toFixed(1));
                  recTop = Math.max(recTop, need);
                  addIssue({
                    id: `hdr-${pg.pageNumber}`,
                    pageNumber: pg.pageNumber,
                    kind: 'header',
                    message: `Стр. ${pg.pageNumber}: верхний колонтитул в ${headerDist.toFixed(1)} мм от края A4 (нужно ≥ ${safePrinter} мм).`,
                  });
                }
              }
            } else if (edge.spreadSide === 'bottom') {
              if (edge.distMm + m.bottomMm < safePrinter) {
                const need = Number((safePrinter - edge.distMm + 0.5).toFixed(1));
                recBottom = Math.max(recBottom, need);
                addIssue({
                  id: `mbot-${pg.pageNumber}`,
                  pageNumber: pg.pageNumber,
                  kind: 'text-margin',
                  message: `Стр. ${pg.pageNumber}: нижнее поле (${(edge.distMm + m.bottomMm).toFixed(1)} мм от края) меньше поля принтера ${safePrinter} мм.`,
                });
              }
              if (
                st.showPageNumber ||
                (settings.footerText.trim() && pg.kind !== 'cover' && pg.kind !== 'blank')
              ) {
                const footerDist = edge.distMm + Math.max(3.2, m.bottomMm * 0.44);
                if (footerDist < safePrinter) {
                  const need = Number(((safePrinter - edge.distMm) / 0.44 + 0.5).toFixed(1));
                  recBottom = Math.max(recBottom, need);
                  addIssue({
                    id: `ftr-${pg.pageNumber}`,
                    pageNumber: pg.pageNumber,
                    kind: 'footer',
                    message: `Стр. ${pg.pageNumber}: номер/нижний колонтитул в ${footerDist.toFixed(1)} мм от края A4 (нужно ≥ ${safePrinter} мм).`,
                  });
                }
              }
            } else {
              const effOuter = Math.max(3, m.outerMm + creepShift);
              if (edge.distMm + effOuter < safePrinter) {
                const need = Number((safePrinter - edge.distMm + 0.5).toFixed(1));
                recOuter = Math.max(recOuter, need);
                addIssue({
                  id: `mout-${pg.pageNumber}`,
                  pageNumber: pg.pageNumber,
                  kind: 'text-margin',
                  message: `Стр. ${pg.pageNumber}: внешнее поле (${(edge.distMm + effOuter).toFixed(1)} мм от края) меньше поля принтера ${safePrinter} мм.`,
                });
              }
            }
          }
        }
      }
    }
  }

  return {
    flushEdgesCount,
    hasIssues: issues.length > 0,
    issues: issues.slice(0, 12),
    recommendedMarginsMm: {
      top: Number(Math.min(60, recTop).toFixed(1)),
      bottom: Number(Math.min(60, recBottom).toFixed(1)),
      inner: Number(Math.min(60, recInner).toFixed(1)),
      outer: Number(Math.min(60, recOuter).toFixed(1)),
    },
  };
}
