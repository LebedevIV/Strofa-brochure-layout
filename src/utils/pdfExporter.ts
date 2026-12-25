import { jsPDF } from 'jspdf';
import type { ChapbookProject, CutLineStyle, PdfExportOptions } from '../types/chapbook';
import {
  calculateSaddleStitchImposition,
  computePrintGeometry,
  computeSheetTrimDimensions,
  getEffectiveA4CutSettings,
} from './imposition';
import { renderChapbookPageToCanvasAsync } from './pageRenderer';
import {
  loadVectorPdfFonts,
  registerVectorFontsInDoc,
  type VectorFontBundle,
} from './vectorPdfFonts';
import { renderChapbookPageToVectorPdf } from './vectorPdfRenderer';
import { attachProjectAndApplyNup } from './pdfProjectArchive';

export interface PdfProgress {
  current: number;
  total: number;
  label: string;
}

function drawVectorPrintMarks(
  doc: jsPDF,
  trimX: number,
  trimY: number,
  trimW: number,
  trimH: number,
  bleedMm: number,
  options: {
    cropMarks: boolean;
    foldMarks: boolean;
    cutLineStyle?: CutLineStyle;
    cutLineWidthPt?: number;
    sheetLabel?: string;
  }
) {
  const lineStyle: CutLineStyle = options.cropMarks
    ? options.cutLineStyle === 'none'
      ? 'corner-ticks'
      : options.cutLineStyle ?? 'corner-ticks'
    : 'none';
  const lineWidthMm = Math.max(0.04, Math.min(0.45, (options.cutLineWidthPt ?? 0.35) * 0.352778));
  doc.setDrawColor(65, 65, 65);
  doc.setLineWidth(lineWidthMm);

  const markLen = 5;
  const offset = Math.max(1.5, bleedMm + 1);

  if (lineStyle !== 'none') {
    if (lineStyle === 'dashed' || lineStyle === 'dash-dot' || lineStyle === 'solid') {
      if (lineStyle === 'dashed') {
        doc.setLineDashPattern([1.2, 0.9], 0);
      } else if (lineStyle === 'dash-dot') {
        doc.setLineDashPattern([2.0, 0.8, 0.4, 0.8], 0);
      } else {
        doc.setLineDashPattern([], 0);
      }
      doc.rect(trimX, trimY, trimW, trimH, 'S');
      doc.setLineDashPattern([], 0);
    }

    // Top-left
    doc.line(trimX - offset - markLen, trimY, trimX - offset, trimY);
    doc.line(trimX, trimY - offset - markLen, trimX, trimY - offset);
    // Top-right
    doc.line(trimX + trimW + offset, trimY, trimX + trimW + offset + markLen, trimY);
    doc.line(trimX + trimW, trimY - offset - markLen, trimX + trimW, trimY - offset);
    // Bottom-left
    doc.line(trimX - offset - markLen, trimY + trimH, trimX - offset, trimY + trimH);
    doc.line(trimX, trimY + trimH + offset, trimX, trimY + trimH + offset + markLen);
    // Bottom-right
    doc.line(trimX + trimW + offset, trimY + trimH, trimX + trimW + offset + markLen, trimY + trimH);
    doc.line(trimX + trimW, trimY + trimH + offset, trimX + trimW, trimY + trimH + offset + markLen);
  }

  if (options.foldMarks) {
    const midX = trimX + trimW / 2;
    doc.setLineDashPattern([1.2, 1.2], 0);
    doc.line(midX, trimY - offset - markLen, midX, trimY - offset);
    doc.line(midX, trimY + trimH + offset, midX, trimY + trimH + offset + markLen);
    doc.setLineDashPattern([], 0);
  }

  if (options.sheetLabel) {
    // ASCII-safe print slug outside trim area
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(95, 95, 95);
    doc.text(options.sheetLabel, trimX + 2, trimY - offset - 1.5);
  }
}

function rotateCanvas180(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.translate(out.width, out.height);
    ctx.rotate(Math.PI);
    ctx.drawImage(source, 0, 0);
  }
  return out;
}

/**
 * Generates a print-house quality PDF (duplex saddle-stitch imposition or sequential reader PDF)
 * with exact millimeter dimensions, bleed, creep compensation, and vector crop/fold marks.
 * Supports both Vector Cyrillic TTF output (infinitely sharp, searchable, tiny file size) and
 * Raster PNG output (300/450/600 DPI exact web-font parity).
 */
export async function exportChapbookToPdf(
  project: ChapbookProject,
  options: PdfExportOptions,
  onProgress?: (progress: PdfProgress) => void,
  preloadedFonts?: VectorFontBundle
): Promise<Blob> {
  const isVector = (options.renderEngine || 'vector') === 'vector';

  if (!isVector && typeof document !== 'undefined' && document.fonts) {
    await document.fonts.ready;
  }

  let fontBundle: VectorFontBundle | null = null;
  if (isVector) {
    onProgress?.({ current: 0, total: 1, label: 'Подключение векторных кириллических шрифтов…' });
    fontBundle = await loadVectorPdfFonts(preloadedFonts);
  }

  const { settings, pages } = project;
  const pxPerMm = options.dpi / 25.4;
  const bleedMm = options.includeBleed ? settings.bleedMm : 0;

  if (options.mode === 'single-pages') {
    const geom = computePrintGeometry(settings, {
      includeBleed: options.includeBleed,
      includeCropMarks: options.includeCropMarks,
    });
    const cropMargin = options.includeCropMarks ? 8 : 0;
    const pdfW = geom.pageWidthMm + (bleedMm + cropMargin) * 2;
    const pdfH = geom.pageHeightMm + (bleedMm + cropMargin) * 2;
    const orientation = pdfW >= pdfH ? 'landscape' : 'portrait';

    const doc = new jsPDF({
      orientation,
      unit: 'mm',
      format: [pdfW, pdfH],
      compress: true,
    });

    if (isVector && fontBundle) {
      registerVectorFontsInDoc(doc, fontBundle);
    }

    for (let i = 0; i < pages.length; i += 1) {
      const page = pages[i];
      if (i > 0) doc.addPage([pdfW, pdfH], orientation);

      onProgress?.({
        current: i + 1,
        total: pages.length,
        label: isVector
          ? `Векторная полоса ${page.pageNumber} из ${pages.length}…`
          : `Рендеринг полосы ${page.pageNumber} из ${pages.length} (${options.dpi} DPI)…`,
      });

      const side: 'left' | 'right' = page.pageNumber % 2 === 0 ? 'left' : 'right';
      const trimX = cropMargin + bleedMm;
      const trimY = cropMargin + bleedMm;

      if (isVector) {
        renderChapbookPageToVectorPdf(doc, page, settings, {
          trimX,
          trimY,
          side,
          bleedMm,
          bleedAllSides: true,
          creepShiftMm: 0,
        });
      } else {
        const canvas = await renderChapbookPageToCanvasAsync(page, settings, {
          pxPerMm,
          side,
          bleedMm,
          bleedAllSides: true,
          creepShiftMm: 0,
        });
        const imgX = cropMargin;
        const imgW = geom.pageWidthMm + bleedMm * 2;
        const imgH = geom.pageHeightMm + bleedMm * 2;
        doc.addImage(
          canvas.toDataURL('image/png'),
          'PNG',
          imgX,
          cropMargin,
          imgW,
          imgH,
          undefined,
          'FAST'
        );
      }

      if (options.includeCropMarks) {
        drawVectorPrintMarks(doc, trimX, trimY, geom.pageWidthMm, geom.pageHeightMm, bleedMm, {
          cropMarks: true,
          foldMarks: false,
          sheetLabel: options.includeSheetLabels ? `Page ${page.pageNumber}/${pages.length}` : undefined,
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (options.embedProjectSource !== false) {
      onProgress?.({
        current: pages.length,
        total: pages.length,
        label: 'Встраивание исходника проекта в PDF…',
      });
    }
    const rawBytes = new Uint8Array(doc.output('arraybuffer'));
    const finalBytes = await attachProjectAndApplyNup(rawBytes, project, options);
    return new Blob([finalBytes as unknown as BlobPart], { type: 'application/pdf' });
  }

  // Mode: Duplex Saddle-Stitch Imposed Print Sheets (Спуск полос)
  // When composing onto A4 (N-up), render clean trim+bleed cells without jsPDF's outer 8mm crop halo;
  // shared cut/fold/feed marks are drawn once directly on the A4 sheet by pdf-lib for maximum yield.
  const isNupMode = Boolean(options.nupOnA4);
  const effCut = getEffectiveA4CutSettings(settings, {
    nupCutMode: options.nupCutMode,
    nupSharedCutInnerLine: options.nupSharedCutInnerLine,
    nupSharedCutOuterBleed: options.nupSharedCutOuterBleed,
    cutLineStyle: options.cutLineStyle,
    cutLineWidthPt: options.cutLineWidthPt,
    cutLinesExtendToMargin: options.cutLinesExtendToMargin,
    printerMarginMm: options.printerMarginMm,
    nupGapMm: options.nupGapMm,
    nupStripMode: options.nupStripMode,
    nupLayoutMode: options.nupLayoutMode,
    nupCopies: options.nupCopies,
    nupAnchor: options.nupAnchor,
    nupAnchorOffsetXMm: options.nupAnchorOffsetXMm,
    nupAnchorOffsetYMm: options.nupAnchorOffsetYMm,
    creepMode: options.creepMode,
  });
  // In 'shared-cut' without outer bleed, suppress bleed at source render time without altering settings.bleedMm.
  const duplexBleedMm =
    isNupMode && effCut.cutMode === 'shared-cut' && !effCut.sharedCutOuterBleed
      ? 0
      : bleedMm;
  const geom = computePrintGeometry(settings, {
    includeBleed: duplexBleedMm > 0,
    includeCropMarks: isNupMode ? false : options.includeCropMarks,
  });

  const sheets = calculateSaddleStitchImposition(settings.sheetCount, settings.creepPerSheetMm);
  const totalSides = sheets.length * 2;
  const firstSheetTrim = computeSheetTrimDimensions(
    settings,
    sheets[0]?.creepOffsetMm ?? 0,
    effCut.creepMode
  );
  const firstPdfW = firstSheetTrim.sheetWidthMm + (duplexBleedMm + geom.cropMarginMm) * 2;
  const firstPdfH = firstSheetTrim.sheetHeightMm + (duplexBleedMm + geom.cropMarginMm) * 2;
  const firstOrientation = firstPdfW >= firstPdfH ? 'landscape' : 'portrait';

  const doc = new jsPDF({
    orientation: firstOrientation,
    unit: 'mm',
    format: [firstPdfW, firstPdfH],
    compress: true,
  });

  if (isVector && fontBundle) {
    registerVectorFontsInDoc(doc, fontBundle);
  }

  const pageMap = new Map(pages.map((p) => [p.pageNumber, p]));
  const trimX = geom.cropMarginMm + duplexBleedMm;
  const trimY = geom.cropMarginMm + duplexBleedMm;

  let sideCounter = 0;

  for (const sheet of sheets) {
    const sheetTrim = computeSheetTrimDimensions(settings, sheet.creepOffsetMm, effCut.creepMode);
    const pdfW = sheetTrim.sheetWidthMm + (duplexBleedMm + geom.cropMarginMm) * 2;
    const pdfH = sheetTrim.sheetHeightMm + (duplexBleedMm + geom.cropMarginMm) * 2;
    const orientation = pdfW >= pdfH ? 'landscape' : 'portrait';
    const sides: Array<{
      kind: 'front' | 'back';
      leftNum: number;
      rightNum: number;
      rotate180: boolean;
    }> = [
      {
        kind: 'front',
        leftNum: sheet.front.leftPage,
        rightNum: sheet.front.rightPage,
        rotate180: false,
      },
      {
        kind: 'back',
        leftNum: sheet.back.leftPage,
        rightNum: sheet.back.rightPage,
        rotate180: options.duplexFlip === 'long-edge',
      },
    ];

    for (const sideInfo of sides) {
      if (sideCounter > 0) {
        doc.addPage([pdfW, pdfH], orientation);
      }
      sideCounter += 1;

      onProgress?.({
        current: sideCounter,
        total: totalSides,
        label: `${isVector ? 'Векторный лист' : 'Лист'} ${sheet.sheetIndex}/${sheets.length} (${sideInfo.kind === 'front' ? 'лицо' : 'оборот'} · стр. ${sideInfo.leftNum} | ${sideInfo.rightNum})…`,
      });

      const leftPage = pageMap.get(sideInfo.leftNum) || pages[0];
      const rightPage = pageMap.get(sideInfo.rightNum) || pages[0];

      if (isVector) {
        if (sideInfo.rotate180) {
          // Standard PDF 180-degree page rotation around sheet center for long-edge duplex
          const internalPdf = doc.internal as unknown as {
            scaleFactor: number;
            write: (cmd: string) => void;
          };
          const scale = internalPdf.scaleFactor;
          const wPt = (pdfW * scale).toFixed(4);
          const hPt = (pdfH * scale).toFixed(4);
          internalPdf.write(`q -1 0 0 -1 ${wPt} ${hPt} cm`);
        }

        renderChapbookPageToVectorPdf(doc, leftPage, settings, {
          trimX,
          trimY,
          side: 'left',
          bleedMm: duplexBleedMm,
          creepShiftMm: sheetTrim.contentCreepShiftMm,
          overridePageWidthMm: sheetTrim.pageWidthMm,
          overridePageHeightMm: sheetTrim.pageHeightMm,
        });

        renderChapbookPageToVectorPdf(doc, rightPage, settings, {
          trimX: trimX + sheetTrim.pageWidthMm,
          trimY,
          side: 'right',
          bleedMm: duplexBleedMm,
          creepShiftMm: sheetTrim.contentCreepShiftMm,
          overridePageWidthMm: sheetTrim.pageWidthMm,
          overridePageHeightMm: sheetTrim.pageHeightMm,
        });

        if (sideInfo.rotate180) {
          const internalPdf = doc.internal as unknown as { write: (cmd: string) => void };
          internalPdf.write('Q');
        }
      } else {
        const leftCanvas = await renderChapbookPageToCanvasAsync(leftPage, settings, {
          pxPerMm,
          side: 'left',
          bleedMm: duplexBleedMm,
          creepShiftMm: sheetTrim.contentCreepShiftMm,
          overridePageWidthMm: sheetTrim.pageWidthMm,
          overridePageHeightMm: sheetTrim.pageHeightMm,
        });
        const rightCanvas = await renderChapbookPageToCanvasAsync(rightPage, settings, {
          pxPerMm,
          side: 'right',
          bleedMm: duplexBleedMm,
          creepShiftMm: sheetTrim.contentCreepShiftMm,
          overridePageWidthMm: sheetTrim.pageWidthMm,
          overridePageHeightMm: sheetTrim.pageHeightMm,
        });

        const spreadCanvas = document.createElement('canvas');
        spreadCanvas.width = leftCanvas.width + rightCanvas.width;
        spreadCanvas.height = Math.max(leftCanvas.height, rightCanvas.height);
        const sCtx = spreadCanvas.getContext('2d');
        if (sCtx) {
          sCtx.drawImage(leftCanvas, 0, 0);
          sCtx.drawImage(rightCanvas, leftCanvas.width, 0);
        }

        const finalCanvas = sideInfo.rotate180 ? rotateCanvas180(spreadCanvas) : spreadCanvas;
        const spreadImgW = sheetTrim.sheetWidthMm + duplexBleedMm * 2;
        const spreadImgH = sheetTrim.sheetHeightMm + duplexBleedMm * 2;

        doc.addImage(
          finalCanvas.toDataURL('image/png'),
          'PNG',
          geom.cropMarginMm,
          geom.cropMarginMm,
          spreadImgW,
          spreadImgH,
          undefined,
          'FAST'
        );
      }

      if (!isNupMode && (options.includeCropMarks || options.includeFoldMarks)) {
        drawVectorPrintMarks(doc, trimX, trimY, sheetTrim.sheetWidthMm, sheetTrim.sheetHeightMm, duplexBleedMm, {
          cropMarks: options.includeCropMarks,
          foldMarks: options.includeFoldMarks,
          cutLineStyle: effCut.cutLineStyle,
          cutLineWidthPt: effCut.cutLineWidthPt,
          sheetLabel: options.includeSheetLabels
            ? `Sheet ${sheet.sheetIndex}/${sheets.length} ${sideInfo.kind.toUpperCase()} | pp ${sideInfo.leftNum} - ${sideInfo.rightNum} | ${effCut.creepMode === 'trim-width' ? `Trim -${sheetTrim.widthReductionMm}mm` : `Creep +${sheet.creepOffsetMm}mm`}`
            : undefined,
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (options.nupOnA4 || options.embedProjectSource !== false) {
    onProgress?.({
      current: totalSides,
      total: totalSides,
      label: options.nupOnA4
        ? 'Компоновка листов A4 и расстановка меток…'
        : 'Встраивание исходника проекта в PDF…',
    });
  }
  const rawBytes = new Uint8Array(doc.output('arraybuffer'));
  const finalBytes = await attachProjectAndApplyNup(rawBytes, project, options, {
    bleedMm: duplexBleedMm,
    trimWidthMm: geom.sheetWidthMm,
    trimHeightMm: geom.sheetHeightMm,
  });
  return new Blob([finalBytes as unknown as BlobPart], { type: 'application/pdf' });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
