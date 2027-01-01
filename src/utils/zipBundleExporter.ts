import { strToU8, zipSync } from 'fflate';
import { PAPER_FORMATS, type ChapbookProject, type PdfExportOptions } from '../types/chapbook';
import {
  computePrintGeometry,
  computeSignaturePlan,
  getEffectiveA4CutSettings,
} from './imposition';
import { exportChapbookToPdf } from './pdfExporter';

export interface PrintArchiveBundleProgress {
  stage: string;
  percent: number;
}

export function buildPrintSpecsReadme(
  project: ChapbookProject,
  duplexOptions: PdfExportOptions
): string {
  const { settings, pages } = project;
  const formatMeta = PAPER_FORMATS.find((f) => f.id === settings.formatId);
  const geom = computePrintGeometry(settings, { includeBleed: true });
  const sigs = computeSignaturePlan(
    pages.length,
    settings.signatureSizePages,
    settings.creepPerSheetMm
  );
  const effCut = getEffectiveA4CutSettings(settings, {
    nupCutMode: duplexOptions.nupCutMode,
    nupSharedCutInnerLine: duplexOptions.nupSharedCutInnerLine,
    nupSharedCutOuterBleed: duplexOptions.nupSharedCutOuterBleed,
    cutLineStyle: duplexOptions.cutLineStyle,
    cutLineWidthPt: duplexOptions.cutLineWidthPt,
    cutLineGapPt: duplexOptions.cutLineGapPt,
    cutLinesExtendToMargin: duplexOptions.cutLinesExtendToMargin,
    printerMarginMm: duplexOptions.printerMarginMm,
    nupUsePrinterMarginsAsPageMargins: duplexOptions.nupUsePrinterMarginsAsPageMargins,
    nupGapMm: duplexOptions.nupGapMm,
    nupStripMode: duplexOptions.nupStripMode,
    nupLayoutMode: duplexOptions.nupLayoutMode,
    nupCopies: duplexOptions.nupCopies,
    nupAnchor: duplexOptions.nupAnchor,
    nupAnchorOffsetXMm: duplexOptions.nupAnchorOffsetXMm,
    nupAnchorOffsetYMm: duplexOptions.nupAnchorOffsetYMm,
    creepMode: duplexOptions.creepMode,
  });

  const lines: string[] = [
    `ПАМЯТКА ДЛЯ ПЕЧАТИ И АРХИВА — «${project.title || 'Без названия'}»`,
    `Автор: ${project.author || 'не указан'}`,
    `Сформировано: ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`,
    '',
    '1. СОСТАВ АРХИВА',
    '  - 01_duplex_print.pdf — спуск полос для двусторонней печати',
    '  - 02_single_pages.pdf — попостраничный макет для чтения/экрана',
    '  - 03_project.json — исходник проекта для повторного открытия в «Строфе»',
    '  - 04_README_ПЕЧАТЬ.txt — эта памятка',
    '',
    '2. ФОРМАТ И ОБЪЁМ',
    `  - Формат готовой страницы: ${formatMeta?.shortLabel || settings.formatId} (${geom.pageWidthMm} × ${geom.pageHeightMm} мм)`,
    `  - Развёрнутый лист: ${geom.sheetWidthMm} × ${geom.sheetHeightMm} мм`,
    `  - Всего страниц в проекте: ${pages.length}`,
    `  - Схема брошюровки: ${
      sigs.length > 1
        ? `многотетрадный блок (${sigs.length} тетр. по ${settings.signatureSizePages} стр.: ${sigs
            .map((g) => `Т${g.signatureIndex} [${g.startPage}–${g.endPage}]`)
            .join(', ')})`
        : `одна тетрадь на скобу (${settings.sheetCount} физ. лист.)`
    }`,
    '',
    '3. ПОЛЯ, ВЫЛЕТЫ И КОМПЕНСАЦИЯ СГИБА',
    `  - Поля полосы (мм): верх ${settings.marginTopMm}, низ ${settings.marginBottomMm}, корешок ${settings.marginInnerMm}, внешнее ${settings.marginOuterMm}`,
    `  - Вылет под обрез (bleed): ${settings.bleedMm} мм`,
    `  - Компенсация сгиба (creep): ${settings.creepPerSheetMm} мм/лист (режим: ${effCut.creepMode})`,
    `  - Цвет бумаги на экране: ${settings.paperTint}${duplexOptions.printWhiteBackground ? ' (в PDF заменена на белую #FFFFFF для ч/б печати)' : ''}`,
    '',
    '4. ТИПОГРАФИКА',
    `  - Основной шрифт: ${settings.defaultFont} (${settings.defaultFontSizePt} pt, интерлиньяж ${settings.defaultLineHeight})`,
    `  - Шрифт заголовков: ${settings.headingFont || settings.defaultFont}`,
    '',
    '5. ПЕЧАТЬ НА A4 И РЕЗ',
    `  - Поля принтера: ${effCut.printerMarginMm} мм${effCut.nupUsePrinterMarginsAsPageMargins ? ' (режим «Край A4 = рез»)' : ''}`,
    `  - Режим реза: ${effCut.cutMode === 'shared-cut' ? 'общий рез (встык)' : 'два реза с вылетом'}`,
    `  - Линии реза: ${effCut.cutLineStyle} (${effCut.cutLineWidthPt} pt, шаг ${effCut.cutLineGapPt} pt)`,
    `  - Поправка оборота X/Y: ${duplexOptions.duplexOffsetXMm ?? 0} / ${duplexOptions.duplexOffsetYMm ?? 0} мм`,
    `  - Двусторонняя печать: ${duplexOptions.duplexFlip === 'long-edge' ? 'по длинному краю' : 'по короткому краю'}, масштаб 100% (без подгонки!)`,
    '',
    'Подсказка: перед печатью всего тиража распечатайте 1 пробный лист и проверьте совмещение меток.',
  ];
  return lines.join('\n');
}

export function buildZipBundleBytes(files: {
  duplexPdfBytes: Uint8Array;
  singlePdfBytes: Uint8Array;
  projectJson: string;
  readmeText: string;
}): Uint8Array {
  return zipSync(
    {
      '01_duplex_print.pdf': [files.duplexPdfBytes, { level: 0 }], // PDF is already compressed
      '02_single_pages.pdf': [files.singlePdfBytes, { level: 0 }],
      '03_project.json': strToU8(files.projectJson),
      '04_README_ПЕЧАТЬ.txt': strToU8(files.readmeText),
    },
    { level: 6 }
  );
}

export async function exportPrintArchiveZip(
  project: ChapbookProject,
  duplexOptions: PdfExportOptions,
  onProgress?: (progress: PrintArchiveBundleProgress) => void
): Promise<{ blob: Blob; filename: string; byteSize: number }> {
  onProgress?.({ stage: 'Сборка двустороннего PDF…', percent: 15 });
  const duplexBlob = await exportChapbookToPdf(
    project,
    { ...duplexOptions, mode: 'duplex-imposed' },
    (p) => {
      const ratio = p.total > 0 ? p.current / p.total : 0;
      onProgress?.({
        stage: `Двусторонний PDF: ${p.label}`,
        percent: 15 + Math.round(ratio * 40),
      });
    }
  );
  const duplexPdfBytes = new Uint8Array(await duplexBlob.arrayBuffer());

  onProgress?.({ stage: 'Сборка попостраничного PDF…', percent: 60 });
  const singleBlob = await exportChapbookToPdf(
    project,
    {
      ...duplexOptions,
      mode: 'single-pages',
      nupOnA4: false,
      includeCropMarks: false,
    },
    (p) => {
      const ratio = p.total > 0 ? p.current / p.total : 0;
      onProgress?.({
        stage: `Попостраничный PDF: ${p.label}`,
        percent: 60 + Math.round(ratio * 28),
      });
    }
  );
  const singlePdfBytes = new Uint8Array(await singleBlob.arrayBuffer());

  onProgress?.({ stage: 'Упаковка ZIP-комплекта…', percent: 92 });
  const projectJson = JSON.stringify(project, null, 2);
  const readmeText = buildPrintSpecsReadme(project, duplexOptions);
  const zipped = buildZipBundleBytes({
    duplexPdfBytes,
    singlePdfBytes,
    projectJson,
    readmeText,
  });

  const safeSlug = (project.title || 'strofa-book')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const filename = `${safeSlug || 'strofa-book'}_print_kit.zip`;
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  onProgress?.({ stage: 'Готово', percent: 100 });
  return { blob, filename, byteSize: blob.size };
}
