import React, { useMemo, useState } from 'react';
import { Check, Download, Printer, X } from 'lucide-react';
import type { ChapbookProject, PdfExportOptions } from '../types/chapbook';
import { computePrintGeometry } from '../utils/imposition';
import {
  exportChapbookToPdf,
  triggerBlobDownload,
  type PdfProgress,
} from '../utils/pdfExporter';

interface PdfExportModalProps {
  project: ChapbookProject;
  isOpen: boolean;
  onClose: () => void;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  project,
  isOpen,
  onClose,
}) => {
  const [options, setOptions] = useState<PdfExportOptions>({
    mode: 'duplex-imposed',
    duplexFlip: 'short-edge',
    dpi: 300,
    includeBleed: project.settings.bleedMm > 0,
    includeCropMarks: project.settings.showCropMarks,
    includeFoldMarks: project.settings.showFoldLine,
    includeSheetLabels: true,
  });

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<PdfProgress | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const geom = useMemo(
    () =>
      computePrintGeometry(project.settings, {
        includeBleed: options.includeBleed,
        includeCropMarks: options.includeCropMarks,
      }),
    [project.settings, options.includeBleed, options.includeCropMarks]
  );

  if (!isOpen) return null;

  const pdfPagesCount =
    options.mode === 'duplex-imposed'
      ? project.settings.sheetCount * 2
      : project.pages.length;

  const handleGenerate = async () => {
    setExporting(true);
    setErrorMsg(null);
    setDoneMessage(null);
    try {
      const blob = await exportChapbookToPdf(project, options, (p) => setProgress(p));
      const safeName = (project.title || 'chapbook')
        .toLowerCase()
        .replace(/[^a-zа-яё0-9]+/gi, '_')
        .replace(/^_|_$/g, '');
      const suffix = options.mode === 'duplex-imposed' ? 'duplex_print' : 'pages';
      const filename = `${safeName || 'strofa'}_${suffix}_${options.dpi}dpi.pdf`;
      triggerBlobDownload(blob, filename);
      setDoneMessage(`Файл ${filename} сформирован (${(blob.size / (1024 * 1024)).toFixed(2)} МБ).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось сформировать PDF.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-export-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#DDD9CE] dark:border-[#27272E] bg-[#FAF9F6] dark:bg-[#131317] text-[#171717] dark:text-[#EDEDEA] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E3DA] dark:border-[#222228]">
          <div className="flex items-center gap-2.5">
            <Printer className="w-4 h-4 text-[#C85A32]" />
            <h2 id="pdf-export-title" className="text-base font-semibold">
              Экспорт PDF для печати
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Закрыть окно экспорта PDF"
            className="p-1.5 rounded-md text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Export Mode */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
              Тип макета
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOptions((o) => ({ ...o, mode: 'duplex-imposed' }))}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  options.mode === 'duplex-imposed'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                }`}
              >
                <div className="text-xs font-semibold">Спуск полос (двусторонний)</div>
                <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5">
                  Готовый PDF для печати листов и сгиба в накидку
                </div>
              </button>

              <button
                type="button"
                onClick={() => setOptions((o) => ({ ...o, mode: 'single-pages' }))}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  options.mode === 'single-pages'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                }`}
              >
                <div className="text-xs font-semibold">Постраничный PDF</div>
                <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5">
                  Последовательные полосы 1–{project.pages.length} для чтения и сверки
                </div>
              </button>
            </div>
          </div>

          {/* Duplex Flip Direction */}
          {options.mode === 'duplex-imposed' && (
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Переворот листа при двусторонней печати
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, duplexFlip: 'short-edge' }))}
                  className={`px-3 py-2 text-xs rounded-lg border text-left cursor-pointer ${
                    options.duplexFlip === 'short-edge'
                      ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                      : 'border-[#DDD9CE] dark:border-[#27272E]'
                  }`}
                >
                  По короткому краю (стандарт)
                </button>
                <button
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, duplexFlip: 'long-edge' }))}
                  className={`px-3 py-2 text-xs rounded-lg border text-left cursor-pointer ${
                    options.duplexFlip === 'long-edge'
                      ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                      : 'border-[#DDD9CE] dark:border-[#27272E]'
                  }`}
                >
                  По длинному краю (поворот 180°)
                </button>
              </div>
            </div>
          )}

          {/* Resolution DPI */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
              Качество растрирования шрифтов
            </span>
            <div className="grid grid-cols-3 gap-2">
              {([300, 450, 600] as const).map((dpi) => (
                <button
                  key={dpi}
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, dpi }))}
                  className={`py-2 px-2 text-xs rounded-lg border font-mono-tabular cursor-pointer ${
                    options.dpi === dpi
                      ? 'border-[#C85A32] bg-[#C85A32]/10 font-semibold text-[#C85A32] dark:text-[#F08860]'
                      : 'border-[#DDD9CE] dark:border-[#27272E]'
                  }`}
                >
                  {dpi} DPI
                </button>
              ))}
            </div>
          </div>

          {/* Prepress Checkboxes */}
          <div className="space-y-2.5 pt-2 border-t border-[#E6E3DA] dark:border-[#222228]">
            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span>Вылет под обрез (+{project.settings.bleedMm} мм)</span>
              <input
                type="checkbox"
                checked={options.includeBleed}
                onChange={(e) => setOptions((o) => ({ ...o, includeBleed: e.target.checked }))}
                className="accent-[#C85A32] w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span>Векторные метки реза (кроп-марки)</span>
              <input
                type="checkbox"
                checked={options.includeCropMarks}
                onChange={(e) => setOptions((o) => ({ ...o, includeCropMarks: e.target.checked }))}
                className="accent-[#C85A32] w-4 h-4"
              />
            </label>
            {options.mode === 'duplex-imposed' && (
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Метки линии сгиба (биговка)</span>
                <input
                  type="checkbox"
                  checked={options.includeFoldMarks}
                  onChange={(e) => setOptions((o) => ({ ...o, includeFoldMarks: e.target.checked }))}
                  className="accent-[#C85A32] w-4 h-4"
                />
              </label>
            )}
            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span>Служебные подписи листов за обрезом</span>
              <input
                type="checkbox"
                checked={options.includeSheetLabels}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, includeSheetLabels: e.target.checked }))
                }
                className="accent-[#C85A32] w-4 h-4"
              />
            </label>
          </div>

          {/* Output Summary */}
          <div className="p-3 rounded-lg bg-[#F1EFE8] dark:bg-[#1A1A21] text-xs font-mono-tabular space-y-1 text-[#4A4741] dark:text-[#B8B8C4]">
            <div>
              Размер страницы PDF:{' '}
              {options.mode === 'duplex-imposed'
                ? `${geom.pdfSheetWidthMm.toFixed(1)} × ${geom.pdfSheetHeightMm.toFixed(1)} мм`
                : `${(geom.pageWidthMm + ((options.includeBleed ? project.settings.bleedMm : 0) + (options.includeCropMarks ? 8 : 0)) * 2).toFixed(1)} × ${(geom.pageHeightMm + ((options.includeBleed ? project.settings.bleedMm : 0) + (options.includeCropMarks ? 8 : 0)) * 2).toFixed(1)} мм`}
            </div>
            <div>
              Сторон в файле: {pdfPagesCount} · Сдвиг сгиба: +{geom.totalCreepMm} мм · {options.dpi} DPI
            </div>
          </div>

          {/* Progress Bar */}
          {exporting && progress && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-[#5C5952] dark:text-[#A1A1AA]">
                <span className="truncate">{progress.label}</span>
                <span className="font-mono-tabular">
                  {Math.round((progress.current / Math.max(1, progress.total)) * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#E2DFD5] dark:bg-[#26262F] overflow-hidden">
                <div
                  className="h-full bg-[#C85A32] transition-all duration-150"
                  style={{
                    width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {doneMessage && (
            <div className="flex items-center gap-2 text-xs text-[#2E7D6B] dark:text-[#5EC2A9]">
              <Check className="w-4 h-4 shrink-0" />
              <span>{doneMessage}</span>
            </div>
          )}

          {errorMsg && (
            <div className="text-xs text-[#C43E2F] dark:text-[#F07163]">{errorMsg}</div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-[#E6E3DA] dark:border-[#222228] bg-[#F4F2EC] dark:bg-[#101014]">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            Закрыть
          </button>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={exporting}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Формирование PDF…' : 'Сформировать и скачать PDF'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
