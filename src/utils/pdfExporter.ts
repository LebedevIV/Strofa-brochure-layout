import { jsPDF } from 'jspdf';
import type { ChapbookProject, CutLineStyle, PdfExportOptions } from '../types/chapbook';
import {
  computePrintGeometry,
  computeSheetTrimDimensions,
  computeSignaturePlan,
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
import { buildCutLineDashPattern, getDefaultCutLineGapPt } from './cutLinePresets';
import { applyWhitePrintBackground } from './printPaper';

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
    cutLineGapPt?: number;
    sheetLabel?: string;
  }
) {
  const lineStyle: CutLineStyle = options.cropMarks
    ? options.cutLineStyle === 'none'
      ? 'dotted'
      : options.cutLineStyle ?? 'dotted'
    : 'none';
  const widthPt = options.cutLineWidthPt ?? (lineStyle === 'dotted' ? 0.45 : 0.35);
  const lineWidthMm = Math.max(0.04, Math.min(0.45, widthPt * 0.352778));
  doc.setDrawColor(65, 65, 65);
  doc.setLineWidth(lineWidthMm);

  const markLen = 5;
  const offset = Math.max(1.5, bleedMm + 1);

  if (lineStyle !== 'none') {
    if (
      lineStyle === 'dotted' ||
      lineStyle === 'dashed' ||
      lineStyle === 'dash-dot' ||
      lineStyle === 'solid'
    ) {
      const gapPt = options.cutLineGapPt ?? getDefaultCutLineGapPt(lineStyle);
      const spec = buildCutLineDashPattern(lineStyle, widthPt, gapPt);
      doc.setLineCap(spec.lineCap === 'round' ? 'round' : 'butt');
      if (spec.dashArray) {
        doc.setLineDashPattern(
          spec.dashArray.map((pt) => Number((pt * 0.352778).toFixed(3))),
          0
        );
      } else {
        doc.setLineDashPattern([], 0);
      }
      doc.rect(trimX, trimY, trimW, trimH, 'S');
      doc.setLineDashPattern([], 0);
      doc.setLineCap('butt');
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

  const effectiveProject = options.printWhiteBackground
    ? applyWhitePrintBackground(project)
    : project;
  const { settings, pages } = effectiveProject;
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
    cutLineGapPt: options.cutLineGapPt,
    cutLinesExtendToMargin: options.cutLinesExtendToMargin,
    printerMarginMm: options.printerMarginMm,
    nupUsePrinterMarginsAsPageMargins: options.nupUsePrinterMarginsAsPageMargins,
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

  const signatureGroups = computeSignaturePlan(
    pages.length,
    settings.signatureSizePages,
    settings.creepPerSheetMm
  );
  const sheets = signatureGroups.flatMap((g) => g.sheets);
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

      const makeVirtualBlank = () => ({
        pageNumber: 0,
        kind: 'blank' as const,
        title: '',
        epigraph: '',
        body: '',
        footerNote: '',
        style: {},
      });
      const leftPage = sideInfo.leftNum > 0 ? pageMap.get(sideInfo.leftNum) || makeVirtualBlank() : makeVirtualBlank();
      const rightPage = sideInfo.rightNum > 0 ? pageMap.get(sideInfo.rightNum) || makeVirtualBlank() : makeVirtualBlank();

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
          cutLineGapPt: effCut.cutLineGapPt,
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

/**
 * Generates a single A4 landscape (297×210 mm) calibration sheet with 1..15 mm
 * inset border rectangles and edge millimeter ruler ticks so users can measure
 * their printer's real unprintable hardware margins in one test print.
 */
export async function exportPrinterMarginsTestPdfBlob(
  currentMarginMm = 8
): Promise<Blob> {
  const W = 297;
  const H = 210;
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [W, H],
    compress: true,
  });

  let fonts: VectorFontBundle | null = null;
  let bodyFamily = 'helvetica';
  try {
    fonts = await loadVectorPdfFonts();
    registerVectorFontsInDoc(doc, fonts);
    bodyFamily = 'BookSans';
  } catch {
    bodyFamily = 'helvetica';
  }

  // Concentric border test frames from 1 mm to 15 mm
  for (let m = 1; m <= 15; m += 1) {
    const isCurrent = Math.abs(m - currentMarginMm) < 0.25;
    const isMajor = m % 5 === 0;
    const isEven = m % 2 === 0;

    if (isCurrent) {
      doc.setDrawColor(200, 90, 50); // Terracotta highlight for active setting
      doc.setLineWidth(0.45);
    } else if (isMajor) {
      doc.setDrawColor(35, 35, 35);
      doc.setLineWidth(0.32);
    } else if (isEven) {
      doc.setDrawColor(105, 105, 105);
      doc.setLineWidth(0.18);
    } else {
      doc.setDrawColor(165, 165, 165);
      doc.setLineWidth(0.12);
    }

    doc.rect(m, m, W - m * 2, H - m * 2, 'S');

    // Numeric mm labels on all four sides (every even/major/current ring, avoiding clutter on 1 mm)
    if (isCurrent || isMajor || m === 1 || m === 2 || m === 3 || m === 4 || m === 6 || m === 8 || m === 12) {
      doc.setFont(bodyFamily, 'normal');
      doc.setFontSize(isCurrent || isMajor ? 5.6 : 4.5);
      doc.setTextColor(isCurrent ? 184 : 70, isCurrent ? 58 : 70, isCurrent ? 20 : 70);
      const label = `${m}`;
      // Top & bottom labels (offset horizontally so they don't collide)
      const labelX = 28 + m * 14;
      doc.text(label, labelX, m + (isCurrent ? 2.1 : 1.7));
      doc.text(label, labelX, H - m - 0.6);
      // Left & right labels
      const labelY = 26 + m * 9.5;
      doc.text(label, m + 0.5, labelY);
      doc.text(label, W - m - (m >= 10 ? 2.8 : 1.7), labelY);
    }
  }

  // Center millimeter ruler crosshairs extending all the way to the 4 physical edges
  const cx = W / 2;
  const cy = H / 2;
  doc.setDrawColor(60, 60, 60);
  doc.setLineWidth(0.2);

  // Top & Bottom edge rulers (0..20 mm from physical edge)
  for (let d = 0; d <= 20; d += 1) {
    const tickLen = d % 5 === 0 ? 4.5 : 2.2;
    doc.line(cx - tickLen / 2, d, cx + tickLen / 2, d);
    doc.line(cx - tickLen / 2, H - d, cx + tickLen / 2, H - d);
    doc.line(d, cy - tickLen / 2, d, cy + tickLen / 2);
    doc.line(W - d, cy - tickLen / 2, W - d, cy + tickLen / 2);
  }
  doc.setDrawColor(140, 140, 140);
  doc.setLineWidth(0.15);
  doc.line(cx, 0, cx, 22);
  doc.line(cx, H - 22, cx, H);
  doc.line(0, cy, 22, cy);
  doc.line(W - 22, cy, W, cy);

  // Instructions block inside safe center area
  doc.setFillColor(250, 249, 246);
  doc.setDrawColor(210, 205, 192);
  doc.setLineWidth(0.3);
  doc.roundedRect(cx - 72, cy - 36, 144, 72, 3, 3, 'FD');

  doc.setTextColor(28, 26, 23);
  doc.setFont(bodyFamily, 'normal');
  doc.setFontSize(13);
  doc.text('Тест полей печати принтера (A4)', cx, cy - 22, { align: 'center' });

  doc.setFontSize(8.2);
  doc.setTextColor(75, 72, 66);
  const lines = [
    '1. Распечатайте этот лист в масштабе 100% / «Реальный размер» (без подгонки).',
    '2. Найдите ближайшую к краю ЦЕЛУЮ рамку с каждой из 4 сторон (слева, справа, сверху, снизу).',
    '3. Впишите наибольшее из четырёх значений в поле «Поля принтера (мм)» в «Строфе».',
    `Оранжевая рамка показывает текущее значение в настройках: ${Math.round(currentMarginMm * 10) / 10} мм.`,
    'Линейки по центру размечены с шагом 1 мм (длинные риски — каждые 5 мм).',
    'Совет: для режима «край A4 = рез» учитывайте самую широкую непечатаемую кромку.',
  ];
  let y = cy - 12;
  for (const line of lines) {
    doc.text(line, cx, y, { align: 'center', maxWidth: 132 });
    y += 7.2;
  }

  doc.setFontSize(7);
  doc.setTextColor(125, 120, 110);
  doc.text('Строфа · A4 альбомный 297 × 210 мм · Шаг рамок: 1 мм (1..15 мм)', cx, cy + 31, {
    align: 'center',
  });

  const rawBytes = new Uint8Array(doc.output('arraybuffer'));
  return new Blob([rawBytes as unknown as BlobPart], { type: 'application/pdf' });
}

