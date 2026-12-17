import { jsPDF } from 'jspdf';
import type { ChapbookProject, PdfExportOptions } from '../types/chapbook';
import { calculateSaddleStitchImposition, computePrintGeometry } from './imposition';
import { renderChapbookPageToCanvas } from './pageRenderer';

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
  options: { cropMarks: boolean; foldMarks: boolean; sheetLabel?: string }
) {
  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.18);

  const markLen = 5;
  const offset = Math.max(1.5, bleedMm + 1);

  if (options.cropMarks) {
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
 */
export async function exportChapbookToPdf(
  project: ChapbookProject,
  options: PdfExportOptions,
  onProgress?: (progress: PdfProgress) => void
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts) {
    await document.fonts.ready;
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

    for (let i = 0; i < pages.length; i += 1) {
      const page = pages[i];
      if (i > 0) doc.addPage([pdfW, pdfH], orientation);

      onProgress?.({
        current: i + 1,
        total: pages.length,
        label: `Рендеринг полосы ${page.pageNumber} из ${pages.length} (${options.dpi} DPI)…`,
      });

      const side: 'left' | 'right' = page.pageNumber % 2 === 0 ? 'left' : 'right';
      const canvas = renderChapbookPageToCanvas(page, settings, {
        pxPerMm,
        side,
        bleedMm,
        creepShiftMm: 0,
      });

      const trimX = cropMargin + bleedMm;
      const trimY = cropMargin + bleedMm;
      const imgX = side === 'left' ? cropMargin : trimX;
      const imgW = geom.pageWidthMm + bleedMm;
      const imgH = geom.pageHeightMm + bleedMm * 2;

      doc.addImage(canvas.toDataURL('image/png'), 'PNG', imgX, cropMargin, imgW, imgH, undefined, 'FAST');

      if (options.includeCropMarks) {
        drawVectorPrintMarks(doc, trimX, trimY, geom.pageWidthMm, geom.pageHeightMm, bleedMm, {
          cropMarks: true,
          foldMarks: false,
          sheetLabel: options.includeSheetLabels ? `Page ${page.pageNumber}/${pages.length}` : undefined,
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    return doc.output('blob');
  }

  // Mode: Duplex Saddle-Stitch Imposed Print Sheets (Спуск полос)
  const geom = computePrintGeometry(settings, {
    includeBleed: options.includeBleed,
    includeCropMarks: options.includeCropMarks,
  });

  const sheets = calculateSaddleStitchImposition(settings.sheetCount, settings.creepPerSheetMm);
  const totalSides = sheets.length * 2;
  const pdfW = geom.pdfSheetWidthMm;
  const pdfH = geom.pdfSheetHeightMm;
  const orientation = pdfW >= pdfH ? 'landscape' : 'portrait';

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [pdfW, pdfH],
    compress: true,
  });

  const pageMap = new Map(pages.map((p) => [p.pageNumber, p]));
  const trimX = geom.cropMarginMm + bleedMm;
  const trimY = geom.cropMarginMm + bleedMm;

  let sideCounter = 0;

  for (const sheet of sheets) {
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
        label: `Лист ${sheet.sheetIndex}/${sheets.length} (${sideInfo.kind === 'front' ? 'лицо' : 'оборот'} · стр. ${sideInfo.leftNum} | ${sideInfo.rightNum})…`,
      });

      const leftPage = pageMap.get(sideInfo.leftNum) || pages[0];
      const rightPage = pageMap.get(sideInfo.rightNum) || pages[0];

      const leftCanvas = renderChapbookPageToCanvas(leftPage, settings, {
        pxPerMm,
        side: 'left',
        bleedMm,
        creepShiftMm: sheet.creepOffsetMm,
      });
      const rightCanvas = renderChapbookPageToCanvas(rightPage, settings, {
        pxPerMm,
        side: 'right',
        bleedMm,
        creepShiftMm: sheet.creepOffsetMm,
      });

      // Combine left + right half into one exact physical sheet canvas (including bleed)
      const spreadCanvas = document.createElement('canvas');
      spreadCanvas.width = leftCanvas.width + rightCanvas.width;
      spreadCanvas.height = Math.max(leftCanvas.height, rightCanvas.height);
      const sCtx = spreadCanvas.getContext('2d');
      if (sCtx) {
        sCtx.drawImage(leftCanvas, 0, 0);
        sCtx.drawImage(rightCanvas, leftCanvas.width, 0);
      }

      const finalCanvas = sideInfo.rotate180 ? rotateCanvas180(spreadCanvas) : spreadCanvas;
      const spreadImgW = geom.sheetWidthMm + bleedMm * 2;
      const spreadImgH = geom.sheetHeightMm + bleedMm * 2;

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

      if (options.includeCropMarks || options.includeFoldMarks) {
        drawVectorPrintMarks(doc, trimX, trimY, geom.sheetWidthMm, geom.sheetHeightMm, bleedMm, {
          cropMarks: options.includeCropMarks,
          foldMarks: options.includeFoldMarks,
          sheetLabel: options.includeSheetLabels
            ? `Sheet ${sheet.sheetIndex}/${sheets.length} ${sideInfo.kind.toUpperCase()} | pp ${sideInfo.leftNum} - ${sideInfo.rightNum} | Creep +${sheet.creepOffsetMm}mm`
            : undefined,
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return doc.output('blob');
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
