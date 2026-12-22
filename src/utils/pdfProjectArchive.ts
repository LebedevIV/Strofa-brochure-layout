import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
  type PDFPage,
} from 'pdf-lib';
import { unzlibSync } from 'fflate';
import type { ChapbookProject, PdfExportOptions } from '../types/chapbook';
import { sanitizeImportedChapbookProject } from './imposition';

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

function drawCellPrintMarks(
  page: PDFPage,
  slotXPt: number,
  slotYPt: number,
  slotWPt: number,
  slotHPt: number,
  bleedPt: number,
  rotated90: boolean,
  includeCropMarks: boolean,
  includeFoldMarks: boolean
): void {
  const trimX = slotXPt + bleedPt;
  const trimY = slotYPt + bleedPt;
  const trimW = Math.max(1, slotWPt - bleedPt * 2);
  const trimH = Math.max(1, slotHPt - bleedPt * 2);
  const cutColor = rgb(0.45, 0.45, 0.45);
  const foldColor = rgb(0.5, 0.5, 0.5);

  // Subtle dashed trim line (clean visual cut guide directly on the A4 sheet)
  if (includeCropMarks) {
    page.drawRectangle({
      x: trimX,
      y: trimY,
      width: trimW,
      height: trimH,
      borderColor: cutColor,
      borderWidth: 0.3,
      borderDashArray: [2.5, 2],
      opacity: 0,
      borderOpacity: 0.72,
    });

    // Short crisp corner ticks just outside bleed boundary
    const tick = 1.8 * MM_TO_PT;
    const gap = 0.4 * MM_TO_PT;
    const corners: Array<[number, number, number, number]> = [
      [trimX, trimY, -1, -1],
      [trimX + trimW, trimY, 1, -1],
      [trimX, trimY + trimH, -1, 1],
      [trimX + trimW, trimY + trimH, 1, 1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      page.drawLine({
        start: { x: cx + sx * (bleedPt + gap), y: cy },
        end: { x: cx + sx * (bleedPt + gap + tick), y: cy },
        thickness: 0.35,
        color: cutColor,
        opacity: 0.85,
      });
      page.drawLine({
        start: { x: cx, y: cy + sy * (bleedPt + gap) },
        end: { x: cx, y: cy + sy * (bleedPt + gap + tick) },
        thickness: 0.35,
        color: cutColor,
        opacity: 0.85,
      });
    }
  }

  // Center fold/crease marks along the booklet spine
  if (includeFoldMarks) {
    const foldLen = 2.0 * MM_TO_PT;
    const foldGap = 0.4 * MM_TO_PT;
    if (!rotated90) {
      const fx = trimX + trimW / 2;
      page.drawLine({
        start: { x: fx, y: trimY - bleedPt - foldGap },
        end: { x: fx, y: trimY - bleedPt - foldGap - foldLen },
        thickness: 0.35,
        color: foldColor,
        borderDashArray: undefined,
        opacity: 0.85,
      } as Parameters<PDFPage['drawLine']>[0]);
      page.drawLine({
        start: { x: fx, y: trimY + trimH + bleedPt + foldGap },
        end: { x: fx, y: trimY + trimH + bleedPt + foldGap + foldLen },
        thickness: 0.35,
        color: foldColor,
        opacity: 0.85,
      });
    } else {
      const fy = trimY + trimH / 2;
      page.drawLine({
        start: { x: trimX - bleedPt - foldGap, y: fy },
        end: { x: trimX - bleedPt - foldGap - foldLen, y: fy },
        thickness: 0.35,
        color: foldColor,
        opacity: 0.85,
      });
      page.drawLine({
        start: { x: trimX + trimW + bleedPt + foldGap, y: fy },
        end: { x: trimX + trimW + bleedPt + foldGap + foldLen, y: fy },
        thickness: 0.35,
        color: foldColor,
        opacity: 0.85,
      });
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
  let appliedGrid: NupGridLayout | null = null;

  if (shouldNup && srcDoc.getPageCount() >= 2) {
    const firstSize = srcDoc.getPage(0).getSize();
    const cellWMm = firstSize.width * PT_TO_MM;
    const cellHMm = firstSize.height * PT_TO_MM;
    const bleedMm = compositionMeta?.bleedMm ?? 0;

    const grid = computeNupGrid(cellWMm, cellHMm, {
      marginMm: 8,
      gapMm: 3,
      forceLandscape: true,
      allowRotation: true,
    });

    appliedGrid = grid;
    const nupDoc = await PDFDocument.create();
    const labelFont = await nupDoc.embedFont(StandardFonts.Helvetica);

    const pageCount = srcDoc.getPageCount();
    const sheetPairCount = Math.floor(pageCount / 2);
    const a4WPt = grid.sheetWidthMm * MM_TO_PT;
    const a4HPt = grid.sheetHeightMm * MM_TO_PT;
    const srcWPt = grid.cellWidthMm * MM_TO_PT;
    const srcHPt = grid.cellHeightMm * MM_TO_PT;
    const slotWPt = grid.placedWidthMm * MM_TO_PT;
    const slotHPt = grid.placedHeightMm * MM_TO_PT;
    const gapPt = grid.gapMm * MM_TO_PT;
    const offsetXPt = grid.offsetXMm * MM_TO_PT;
    const offsetYPt = grid.offsetYMm * MM_TO_PT;
    const bleedPt = bleedMm * MM_TO_PT;

    const embeddedPages = await nupDoc.embedPages(srcDoc.getPages());

    interface SheetPairSpec {
      a4Index: number;
      groupStart: number;
      groupEnd: number;
    }

    const groups: SheetPairSpec[] = [];
    for (let groupStart = 0; groupStart < sheetPairCount; groupStart += grid.perSheet) {
      groups.push({
        a4Index: groups.length + 1,
        groupStart,
        groupEnd: Math.min(sheetPairCount, groupStart + grid.perSheet),
      });
    }

    const renderGroupSide = (group: SheetPairSpec, side: 'front' | 'back') => {
      const targetPage = nupDoc.addPage([a4WPt, a4HPt]);
      const dx = side === 'back' ? shiftXPt : 0;
      const dy = side === 'back' ? shiftYPt : 0;

      for (let s = group.groupStart; s < group.groupEnd; s += 1) {
        const slotIdx = s - group.groupStart;
        const col = slotIdx % grid.cols;
        const row = Math.floor(slotIdx / grid.cols);

        const actualCol =
          side === 'back' && options.duplexFlip === 'short-edge'
            ? grid.cols - 1 - col
            : col;
        const actualRow =
          side === 'back' && options.duplexFlip === 'long-edge'
            ? grid.rows - 1 - row
            : row;

        const slotX = offsetXPt + actualCol * (slotWPt + gapPt) + dx;
        const slotY =
          a4HPt - offsetYPt - (actualRow + 1) * slotHPt - actualRow * gapPt + dy;

        const embedded = embeddedPages[side === 'front' ? s * 2 : s * 2 + 1];

        if (grid.rotated90) {
          // 90deg CCW rotation places (0,0) at bottom-right of slot [slotX+srcH, slotY]
          targetPage.drawPage(embedded, {
            x: slotX + srcHPt,
            y: slotY,
            width: srcWPt,
            height: srcHPt,
            rotate: degrees(90),
          });
        } else {
          targetPage.drawPage(embedded, {
            x: slotX,
            y: slotY,
            width: srcWPt,
            height: srcHPt,
          });
        }

        drawCellPrintMarks(
          targetPage,
          slotX,
          slotY,
          slotWPt,
          slotHPt,
          bleedPt,
          grid.rotated90,
          options.includeCropMarks,
          options.includeFoldMarks
        );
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
        const shiftInfo =
          side === 'back' && (shiftXPt !== 0 || shiftYPt !== 0)
            ? ` | dx=${clampShift(options.duplexOffsetXMm).toFixed(1)} dy=${clampShift(options.duplexOffsetYMm).toFixed(1)}mm`
            : '';
        const slug = `A4 ${grid.cols}x${grid.rows}${grid.rotated90 ? ' R90' : ''} | S${group.a4Index}/${groups.length} ${sideTag} | L:${group.groupStart + 1}-${group.groupEnd}/${sheetPairCount} | ${flipTag} | 100%${shiftInfo}`;
        targetPage.drawText(slug, {
          x: 8 * MM_TO_PT,
          y: 3.9 * MM_TO_PT,
          size: 5.5,
          font: labelFont,
          color: rgb(0.45, 0.45, 0.45),
        });
      }
    };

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
    appliedGrid
      ? `Strofa A4 (${appliedGrid.cols}x${appliedGrid.rows}${appliedGrid.rotated90 ? ' R90' : ''}) duplex chapbook`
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
