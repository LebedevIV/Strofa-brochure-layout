import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Download,
  FileText,
  FolderArchive,
  Info,
  Printer,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  ChapbookProject,
  PdfExportOptions,
  PrintSideFilter,
} from '../types/chapbook';
import {
  loadStoredDuplexPrefs,
  printPdfBlobDirectly,
  saveStoredDuplexPrefs,
} from '../utils/directPrint';
import { exportChapbookToDocx } from '../utils/docxExporter';
import {
  calculateSaddleStitchImposition,
  computePrintGeometry,
  computeSheetTrimDimensions,
  getEffectiveA4CutSettings,
} from '../utils/imposition';
import {
  exportChapbookToPdf,
  triggerBlobDownload,
  type PdfProgress,
} from '../utils/pdfExporter';
import { computeA4SheetsLayout } from '../utils/pdfProjectArchive';
import { exportPrintArchiveZip } from '../utils/zipBundleExporter';
import { runPreflightChecks } from '../utils/preflight';
import {
  exportFullAppAsStandaloneHtml,
  isRunningStandaloneHtml,
} from '../utils/standaloneHtml';
import { getDuplexPrintHintTargets } from '../utils/guidedHints';
import {
  FACTORY_DUPLEX_DEFAULTS,
  resolveDuplexDefaults,
} from '../utils/userDefaults';
import { projectHasNonWhiteBackground } from '../utils/printPaper';
import {
  DefaultSettingControl,
  type UserDefaultsController,
} from './DefaultSettingControl';
import { ContextualHelpButton } from './ContextualHelpButton';

export type ExportModalTab = 'pdf' | 'docx' | 'html';

interface PdfExportModalProps {
  project: ChapbookProject;
  hasActiveProject?: boolean;
  isDarkTheme: boolean;
  isOpen: boolean;
  initialTab?: ExportModalTab;
  guidedHintsEnabled?: boolean;
  onClose: () => void;
  onJumpToPage?: (pageNumber: number) => void;
  defaultsCtrl?: UserDefaultsController;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  project,
  hasActiveProject = true,
  isDarkTheme,
  isOpen,
  initialTab = 'pdf',
  guidedHintsEnabled = true,
  onClose,
  onJumpToPage,
  defaultsCtrl,
}) => {
  const [activeTab, setActiveTab] = useState<ExportModalTab>(
    hasActiveProject ? initialTab : 'html'
  );
  const [options, setOptions] = useState<PdfExportOptions>(() => {
    const saved = defaultsCtrl
      ? resolveDuplexDefaults(defaultsCtrl.profile)
      : { ...FACTORY_DUPLEX_DEFAULTS, ...loadStoredDuplexPrefs() };
    return {
      mode: 'duplex-imposed',
      duplexFlip: saved.duplexFlip ?? 'short-edge',
      duplexMethod: saved.duplexMethod ?? 'manual',
      duplexPageOrder: saved.duplexPageOrder ?? 'fronts-then-backs',
      reverseBackOrder: saved.reverseBackOrder ?? false,
      includeFeedMarks: saved.includeFeedMarks ?? true,
      duplexOffsetXMm: saved.duplexOffsetXMm ?? 0,
      duplexOffsetYMm: saved.duplexOffsetYMm ?? 0,
      renderEngine: 'vector',
      dpi: 300,
      includeBleed: project.settings.bleedMm > 0,
      includeCropMarks: project.settings.showCropMarks,
      includeFoldMarks: project.settings.showFoldLine,
      includeSheetLabels: true,
      embedProjectSource: true,
      nupOnA4: project.settings.sheetWidthMm <= 215,
      printWhiteBackground: (() => {
        try {
          return window.localStorage.getItem('strofa_print_white_bg_v1') === '1';
        } catch {
          return false;
        }
      })(),
    };
  });

  const [embedCurrentProject, setEmbedCurrentProject] = useState<boolean>(hasActiveProject);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<PdfProgress | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastPrintedFronts, setLastPrintedFronts] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(hasActiveProject ? initialTab : 'html');
      setEmbedCurrentProject(hasActiveProject);
      const duplex = defaultsCtrl
        ? resolveDuplexDefaults(defaultsCtrl.profile)
        : { ...FACTORY_DUPLEX_DEFAULTS, ...loadStoredDuplexPrefs() };
      setOptions((prev) => ({
        ...prev,
        ...duplex,
        includeBleed: project.settings.bleedMm > 0,
        nupOnA4: project.settings.sheetWidthMm <= 215,
      }));
      setDoneMessage(null);
      setErrorMsg(null);
      setLastPrintedFronts(false);
    }
  }, [isOpen, initialTab, hasActiveProject, project.settings.bleedMm, project.settings.sheetWidthMm, defaultsCtrl?.profile]);

  useEffect(() => {
    // Only auto-persist legacy last-used duplex prefs when modal is open and user has not pinned duplex defaults.
    if (!isOpen) return;
    if (defaultsCtrl && Object.keys(defaultsCtrl.profile.duplex).length > 0) return;
    saveStoredDuplexPrefs({
      duplexMethod: options.duplexMethod ?? 'manual',
      duplexFlip: options.duplexFlip,
      duplexPageOrder: options.duplexPageOrder ?? 'fronts-then-backs',
      reverseBackOrder: Boolean(options.reverseBackOrder),
      includeFeedMarks: options.includeFeedMarks !== false,
      duplexOffsetXMm: options.duplexOffsetXMm ?? 0,
      duplexOffsetYMm: options.duplexOffsetYMm ?? 0,
    });
  }, [
    isOpen,
    defaultsCtrl,
    options.duplexMethod,
    options.duplexFlip,
    options.duplexPageOrder,
    options.reverseBackOrder,
    options.includeFeedMarks,
    options.duplexOffsetXMm,
    options.duplexOffsetYMm,
  ]);

  const geom = useMemo(
    () =>
      computePrintGeometry(project.settings, {
        includeBleed: options.includeBleed,
        includeCropMarks: options.includeCropMarks,
      }),
    [project.settings, options.includeBleed, options.includeCropMarks]
  );

  const preflight = useMemo(
    () => runPreflightChecks(project, options),
    [project, options]
  );

  const effCut = useMemo(
    () => getEffectiveA4CutSettings(project.settings),
    [project.settings]
  );

  const hasNonWhitePaper = useMemo(
    () => projectHasNonWhiteBackground(project),
    [project]
  );

  const nupPlan = useMemo(() => {
    const sheets = calculateSaddleStitchImposition(
      project.settings.sheetCount,
      project.settings.creepPerSheetMm
    );
    const isSharedCut = effCut.cutMode === 'shared-cut';
    const baseBleedMm = options.includeBleed ? project.settings.bleedMm : 0;
    const slotBleedMm = isSharedCut ? 0 : baseBleedMm;
    const outerBleedMm = isSharedCut && effCut.sharedCutOuterBleed ? baseBleedMm : 0;
    const inputs = sheets.map((s) => {
      const trim = computeSheetTrimDimensions(project.settings, s.creepOffsetMm, effCut.creepMode);
      return {
        sheetIndex: s.sheetIndex,
        widthMm: trim.sheetWidthMm + slotBleedMm * 2,
        heightMm: trim.sheetHeightMm + slotBleedMm * 2,
        trimWidthMm: trim.sheetWidthMm,
        trimHeightMm: trim.sheetHeightMm,
        creepOffsetMm: s.creepOffsetMm,
      };
    });
    return computeA4SheetsLayout(inputs, {
      marginMm: (effCut.nupUsePrinterMarginsAsPageMargins ? 0 : effCut.printerMarginMm) + outerBleedMm,
      gapMm: effCut.effectiveGapMm,
      anchor: effCut.anchor,
      anchorOffsetXMm: effCut.anchorOffsetXMm,
      anchorOffsetYMm: effCut.anchorOffsetYMm,
      layoutMode: effCut.layoutMode,
      copies: effCut.copies,
      allowRotation: true,
    });
  }, [project.settings, options.includeBleed, effCut]);

  const nupGrid = {
    cols: nupPlan.cols,
    rows: nupPlan.rows,
    perSheet: nupPlan.perSheetMax,
    rotated90: nupPlan.rotated90,
  };

  if (!isOpen) return null;

  const isSmallForA4 = project.settings.sheetWidthMm <= 215;
  const useNupActive =
    Boolean(options.nupOnA4) && options.mode === 'duplex-imposed' && isSmallForA4;
  const a4SheetCount = useNupActive
    ? nupPlan.a4Sheets.length
    : project.settings.sheetCount;
  const pdfPagesCount =
    options.mode === 'duplex-imposed' ? a4SheetCount * 2 : project.pages.length;

  const runningStandalone = isRunningStandaloneHtml();

  const buildPdfOptionsForAction = (sideFilter: PrintSideFilter, embedSource: boolean): PdfExportOptions => ({
    ...options,
    sideFilter,
    embedProjectSource: embedSource,
    nupOnA4: useNupActive,
    nupLayoutMode: effCut.layoutMode,
    nupCopies: effCut.copies,
    cutLinesExtendToMargin: effCut.cutLinesExtendToMargin,
    nupAnchor: effCut.anchor,
    nupAnchorOffsetXMm: effCut.anchorOffsetXMm,
    nupAnchorOffsetYMm: effCut.anchorOffsetYMm,
    nupCutMode: effCut.cutMode,
    nupSharedCutInnerLine: effCut.sharedCutInnerLine,
    nupSharedCutOuterBleed: effCut.sharedCutOuterBleed,
    cutLineStyle: effCut.cutLineStyle,
    cutLineWidthPt: effCut.cutLineWidthPt,
    cutLineGapPt: effCut.cutLineGapPt,
    nupUsePrinterMarginsAsPageMargins: effCut.nupUsePrinterMarginsAsPageMargins,
  });

  const handleGeneratePdf = async () => {
    setExporting(true);
    setErrorMsg(null);
    setDoneMessage(null);
    try {
      const actionOpts = buildPdfOptionsForAction('all', options.embedProjectSource !== false);
      const blob = await exportChapbookToPdf(project, actionOpts, (p) => setProgress(p));
      const safeName = (project.title || 'chapbook')
        .toLowerCase()
        .replace(/[^a-zа-яё0-9]+/gi, '_')
        .replace(/^_|_$/g, '');
      const suffix = options.mode === 'duplex-imposed'
        ? useNupActive
          ? `a4_nup${nupGrid.perSheet}`
          : 'duplex_print'
        : 'pages';
      const engineTag = options.renderEngine === 'vector' ? 'vector' : `${options.dpi}dpi`;
      const filename = `${safeName || 'strofa'}_${suffix}_${engineTag}.pdf`;
      triggerBlobDownload(blob, filename);
      const sizeStr =
        blob.size >= 1024 * 1024
          ? `${(blob.size / (1024 * 1024)).toFixed(2)} МБ`
          : `${Math.max(1, Math.round(blob.size / 1024))} КБ`;
      setDoneMessage(
        `Файл ${filename} сформирован (${sizeStr})${actionOpts.embedProjectSource ? ' — исходник проекта встроен внутрь PDF' : ''}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось сформировать PDF.');
    } finally {
      setExporting(false);
    }
  };

  const handleGenerateZipBundle = async () => {
    setExporting(true);
    setErrorMsg(null);
    setDoneMessage(null);
    try {
      const actionOpts = buildPdfOptionsForAction('all', options.embedProjectSource !== false);
      const { blob, filename, byteSize } = await exportPrintArchiveZip(
        project,
        actionOpts,
        (p) => setProgress({ current: p.percent, total: 100, label: p.stage })
      );
      triggerBlobDownload(blob, filename);
      const sizeStr =
        byteSize >= 1024 * 1024
          ? `${(byteSize / (1024 * 1024)).toFixed(2)} МБ`
          : `${Math.max(1, Math.round(byteSize / 1024))} КБ`;
      setDoneMessage(
        `Архив ${filename} (${sizeStr}) готов: двусторонний PDF, попостраничный PDF, project.json и памятка.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось собрать ZIP-комплект.');
    } finally {
      setExporting(false);
    }
  };

  const handleDirectPrint = async (sideFilter: PrintSideFilter = 'all') => {
    setExporting(true);
    setErrorMsg(null);
    setDoneMessage(null);
    try {
      // Skip embedding project JSON when sending directly to printer spooler (faster & leaner)
      const actionOpts = buildPdfOptionsForAction(sideFilter, false);
      const blob = await exportChapbookToPdf(project, actionOpts, (p) => setProgress(p));
      const result = await printPdfBlobDirectly(blob);
      if (result.triggered) {
        if (sideFilter === 'fronts') {
          setLastPrintedFronts(true);
          setDoneMessage(
            `Лицевые стороны (${a4SheetCount} лист. A4) отправлены в диалог печати. Выставьте масштаб «100%». После печати переверните стопку по метке (▸) и нажмите «2. Все обороты».`
          );
        } else if (sideFilter === 'backs') {
          setLastPrintedFronts(false);
          setDoneMessage(
            `Оборотные стороны (${a4SheetCount} лист. A4) отправлены в диалог печати. Выставьте масштаб «100%».`
          );
        } else if (sideFilter === 'test-sheet') {
          setDoneMessage(
            'Пробный лист 1 (лицо + оборот) отправлен в диалог печати. Посмотрите его на просвет: треугольник ▸ и крестик ⊕ должны совпасть.'
          );
        } else {
          setDoneMessage(
            'Макет отправлен в системное окно печати. Обязательно выберите масштаб «100% / Реальный размер».'
          );
        }
      } else {
        // Clean fallback for browsers that block programmatic iframe printing (e.g. iOS Safari)
        const fallbackName = `strofa_print_${sideFilter}.pdf`;
        triggerBlobDownload(blob, fallbackName);
        setDoneMessage(
          `Браузер ограничил прямой запуск печати — файл ${fallbackName} сохранён. Откройте его и нажмите «Печать» в масштабе 100%.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось подготовить макет к печати.');
    } finally {
      setExporting(false);
    }
  };

  const handleGenerateDocx = async () => {
    setExporting(true);
    setErrorMsg(null);
    setDoneMessage(null);
    try {
      const blob = await exportChapbookToDocx(project);
      const safeName = (project.title || 'chapbook')
        .toLowerCase()
        .replace(/[^a-zа-яё0-9]+/gi, '_')
        .replace(/^_|_$/g, '');
      const filename = `${safeName || 'strofa'}.docx`;
      triggerBlobDownload(blob, filename);
      const sizeKb = Math.max(1, Math.round(blob.size / 1024));
      setDoneMessage(
        `Редактируемый файл ${filename} готов (${sizeKb} КБ). Можно открыть в Word, LibreOffice или Google Docs.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось сформировать .docx.');
    } finally {
      setExporting(false);
    }
  };

  const handleGenerateStandaloneHtml = async () => {
    setExporting(true);
    setErrorMsg(null);
    setDoneMessage(null);
    try {
      const { blob, filename, sizeBytes } = await exportFullAppAsStandaloneHtml(
        project,
        isDarkTheme,
        hasActiveProject ? embedCurrentProject : false
      );
      triggerBlobDownload(blob, filename);
      setDoneMessage(
        `Автономная HTML-копия «${filename}» готова (${(sizeBytes / (1024 * 1024)).toFixed(2)} МБ). Откройте файл в браузере на любом устройстве.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Не удалось сформировать автономную HTML-копию программы.'
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-export-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60"
    >
      <div className="w-full max-w-xl rounded-xl border border-[#DDD9CE] dark:border-[#27272E] bg-[#FAF9F6] dark:bg-[#131317] text-[#171717] dark:text-[#EDEDEA] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E3DA] dark:border-[#222228]">
          <div className="flex items-center gap-2.5">
            {activeTab === 'pdf' ? (
              <Printer className="w-4 h-4 text-[#C85A32]" />
            ) : activeTab === 'docx' ? (
              <FileText className="w-4 h-4 text-[#C85A32]" />
            ) : (
              <Code2 className="w-4 h-4 text-[#C85A32]" />
            )}
            <h2 id="pdf-export-title" className="text-base font-semibold">
              {activeTab === 'pdf'
                ? 'Экспорт PDF для печати'
                : activeTab === 'docx'
                  ? 'Экспорт в Word (.docx)'
                  : 'Автономная HTML-версия программы'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Закрыть окно экспорта"
            className="p-1.5 rounded-md text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs: PDF Print vs Word .docx vs Standalone HTML App */}
        {hasActiveProject && (
          <div className="px-5 pt-4">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#ECE9E0] dark:bg-[#1A1A22]">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('pdf');
                  setDoneMessage(null);
                  setErrorMsg(null);
                }}
                disabled={exporting}
                className={`py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'pdf'
                    ? 'bg-white dark:bg-[#252530] text-[#171717] dark:text-white shadow-sm'
                    : 'text-[#5C5952] dark:text-[#9A9AA8] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                PDF (печать)
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('docx');
                  setDoneMessage(null);
                  setErrorMsg(null);
                }}
                disabled={exporting}
                className={`py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'docx'
                    ? 'bg-white dark:bg-[#252530] text-[#171717] dark:text-white shadow-sm'
                    : 'text-[#5C5952] dark:text-[#9A9AA8] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                Word (.docx)
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('html');
                  setDoneMessage(null);
                  setErrorMsg(null);
                }}
                disabled={exporting}
                className={`py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'html'
                    ? 'bg-white dark:bg-[#252530] text-[#171717] dark:text-white shadow-sm'
                    : 'text-[#5C5952] dark:text-[#9A9AA8] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                HTML-копия
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[72vh] overflow-y-auto">
          {activeTab === 'pdf' ? (
            <>
              {/* Prepress Preflight Panel */}
              <div
                className={`p-3.5 rounded-lg border space-y-2.5 ${
                  preflight.errorCount > 0
                    ? 'border-[#C43E2F]/45 bg-[#C43E2F]/8'
                    : preflight.warningCount > 0
                      ? 'border-[#B4532A]/40 bg-[#B4532A]/8'
                      : 'border-[#2E7D6B]/40 bg-[#2E7D6B]/8'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {preflight.errorCount > 0 ? (
                      <AlertCircle className="w-4 h-4 text-[#C43E2F] dark:text-[#F07163] shrink-0" />
                    ) : preflight.warningCount > 0 ? (
                      <AlertTriangle className="w-4 h-4 text-[#B4532A] dark:text-[#F09A6A] shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-[#2E7D6B] dark:text-[#66C7AF] shrink-0" />
                    )}
                    <span>
                      Предпечатная проверка:{' '}
                      {preflight.errorCount === 0 && preflight.warningCount === 0
                        ? 'макет готов к печати'
                        : `${preflight.errorCount > 0 ? `${preflight.errorCount} ошиб.` : ''}${preflight.errorCount > 0 && preflight.warningCount > 0 ? ' · ' : ''}${preflight.warningCount > 0 ? `${preflight.warningCount} замеч.` : ''}`}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-[#5C5952] dark:text-[#A0A0AC]">
                    {project.pages.length} стр.
                  </span>
                </div>

                {preflight.issues.length > 0 && (
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {preflight.issues.map((issue) => (
                      <div
                        key={issue.id}
                        className="flex items-start justify-between gap-2 text-[11px] leading-snug py-1 border-t border-black/5 dark:border-white/5 first:border-none"
                      >
                        <div className="flex items-start gap-1.5 min-w-0">
                          {issue.severity === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5 text-[#C43E2F] dark:text-[#F07163] shrink-0 mt-0.5" />
                          ) : issue.severity === 'warning' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-[#B4532A] dark:text-[#F09A6A] shrink-0 mt-0.5" />
                          ) : (
                            <Info className="w-3.5 h-3.5 text-[#5C5952] dark:text-[#9A9AA6] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-[#171717] dark:text-[#F0F0F2]">
                              {issue.title}
                            </div>
                            <div className="text-[#5C5952] dark:text-[#9E9EA8]">{issue.detail}</div>
                          </div>
                        </div>
                        {issue.pageNumber && onJumpToPage && (
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToPage(issue.pageNumber!);
                              onClose();
                            }}
                            className="shrink-0 px-2 py-0.5 text-[11px] font-medium rounded border border-[#C85A32]/40 text-[#C85A32] dark:text-[#F08860] hover:bg-[#C85A32]/12 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Стр. {issue.pageNumber}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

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

              {/* PDF Rendering Engine: True Vector TTF vs High-DPI Raster */}
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                  Движок рендеринга текста
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOptions((o) => ({ ...o, renderEngine: 'vector' }))}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      options.renderEngine === 'vector'
                        ? 'border-[#C85A32] bg-[#C85A32]/10'
                        : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                    }`}
                  >
                    <div className="text-xs font-semibold">Векторный текст (TTF, кириллица)</div>
                    <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5">
                      Идеальная чёткость для типографии, поиск по тексту, файл в 10× легче
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOptions((o) => ({ ...o, renderEngine: 'raster' }))}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      options.renderEngine === 'raster'
                        ? 'border-[#C85A32] bg-[#C85A32]/10'
                        : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                    }`}
                  >
                    <div className="text-xs font-semibold">Растровый PNG (300–600 DPI)</div>
                    <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5">
                      100% совпадение с декоративными и рукописными веб-шрифтами
                    </div>
                  </button>
                </div>
              </div>

              {/* Resolution DPI (for Raster mode) */}
              {options.renderEngine === 'raster' && (
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                    Разрешение растра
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
              )}

              {/* Duplex Method, Flip Direction, Page Order & Drift Calibration */}
              {options.mode === 'duplex-imposed' && (
                <div className="p-3.5 rounded-lg border border-[#E2DFD5] dark:border-[#262630] bg-[#F4F2EC]/70 dark:bg-[#17171D] space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[#171717] dark:text-[#EDEDEA]">
                        Двусторонняя печать A4
                      </span>
                      <ContextualHelpButton helpKey="duplexPrinting" />
                      {defaultsCtrl && (
                        <DefaultSettingControl
                          compact
                          label="Двусторонняя печать A4"
                          currentValues={{
                            duplexMethod: options.duplexMethod ?? 'manual',
                            duplexFlip: options.duplexFlip,
                            duplexPageOrder: options.duplexPageOrder ?? 'fronts-then-backs',
                            reverseBackOrder: Boolean(options.reverseBackOrder),
                            includeFeedMarks: options.includeFeedMarks !== false,
                            duplexOffsetXMm: options.duplexOffsetXMm ?? 0,
                            duplexOffsetYMm: options.duplexOffsetYMm ?? 0,
                          }}
                          userValues={
                            Object.keys(defaultsCtrl.profile.duplex).length > 0
                              ? (resolveDuplexDefaults(defaultsCtrl.profile) as unknown as Record<string, unknown>)
                              : undefined
                          }
                          factoryValues={FACTORY_DUPLEX_DEFAULTS as unknown as Record<string, unknown>}
                          hasUserDefault={Object.keys(defaultsCtrl.profile.duplex).length > 0}
                          onPinCurrent={() =>
                            defaultsCtrl.onPinDuplex(
                              {
                                duplexMethod: options.duplexMethod ?? 'manual',
                                duplexFlip: options.duplexFlip,
                                duplexPageOrder: options.duplexPageOrder ?? 'fronts-then-backs',
                                reverseBackOrder: Boolean(options.reverseBackOrder),
                                includeFeedMarks: options.includeFeedMarks !== false,
                                duplexOffsetXMm: options.duplexOffsetXMm ?? 0,
                                duplexOffsetYMm: options.duplexOffsetYMm ?? 0,
                              },
                              'Двусторонняя печать A4'
                            )
                          }
                          onApplyValue={(patch) =>
                            setOptions((o) => ({ ...o, ...(patch as Partial<PdfExportOptions>) }))
                          }
                          onClearUserDefault={() =>
                            defaultsCtrl.onResetDuplex(
                              [
                                'duplexMethod',
                                'duplexFlip',
                                'duplexPageOrder',
                                'reverseBackOrder',
                                'includeFeedMarks',
                                'duplexOffsetXMm',
                                'duplexOffsetYMm',
                              ],
                              'Двусторонняя печать A4'
                            )
                          }
                        />
                      )}
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[#6B6760] dark:text-[#9A9AA6]">
                      {useNupActive
                        ? `${
                            nupPlan.layoutMode === 'repeat-columns'
                              ? `Копии в столбец ×${nupPlan.totalCopiesPrinted} (${nupGrid.perSheet} разв./лист)`
                              : nupPlan.stripMode
                                ? `1 ряд (до ${nupGrid.perSheet} разв./лист)`
                                : `${nupGrid.cols}×${nupGrid.rows} = ${nupGrid.perSheet} разв./лист`
                          }${nupGrid.rotated90 ? ' · 90°' : ''}${effCut.creepMode === 'trim-width' ? ' · Модель 2' : ''}`
                        : `${geom.sheetWidthMm.toFixed(0)}×${geom.sheetHeightMm.toFixed(0)} мм`}
                    </span>
                  </div>

                  {/* Manual vs Auto Duplex */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOptions((o) => ({
                          ...o,
                          duplexMethod: 'manual',
                          duplexPageOrder: 'fronts-then-backs',
                        }))
                      }
                      className={`px-2.5 py-2 text-xs rounded-lg border text-left cursor-pointer ${
                        (options.duplexMethod ?? 'manual') === 'manual'
                          ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                          : 'border-[#DDD9CE] dark:border-[#2B2B34]'
                      }`}
                    >
                      Ручной переворот стопки
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setOptions((o) => ({
                          ...o,
                          duplexMethod: 'auto',
                          duplexPageOrder: 'interleaved',
                        }))
                      }
                      className={`px-2.5 py-2 text-xs rounded-lg border text-left cursor-pointer ${
                        options.duplexMethod === 'auto'
                          ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                          : 'border-[#DDD9CE] dark:border-[#2B2B34]'
                      }`}
                    >
                      Автодуплекс (принтер сам)
                    </button>
                  </div>

                  {/* Flip Axis + compact visual feed-edge diagram */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-[#5C5952] dark:text-[#A4A4B0]">
                      Ось переворота листа
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setOptions((o) => ({ ...o, duplexFlip: 'short-edge' }))}
                        className={`px-2.5 py-2 text-xs rounded-lg border text-left cursor-pointer ${
                          options.duplexFlip === 'short-edge'
                            ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                            : 'border-[#DDD9CE] dark:border-[#2B2B34]'
                        }`}
                      >
                        По короткому краю (▸ справа)
                      </button>
                      <button
                        type="button"
                        onClick={() => setOptions((o) => ({ ...o, duplexFlip: 'long-edge' }))}
                        className={`px-2.5 py-2 text-xs rounded-lg border text-left cursor-pointer ${
                          options.duplexFlip === 'long-edge'
                            ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                            : 'border-[#DDD9CE] dark:border-[#2B2B34]'
                        }`}
                      >
                        По длинному краю (▲ сверху)
                      </button>
                    </div>
                  </div>

                  {/* Page Order */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-[#5C5952] dark:text-[#A4A4B0]">
                      Порядок страниц в файле / задании печати
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOptions((o) => ({ ...o, duplexPageOrder: 'fronts-then-backs' }))
                        }
                        className={`px-2.5 py-2 text-xs rounded-lg border text-left cursor-pointer ${
                          (options.duplexPageOrder ?? 'fronts-then-backs') === 'fronts-then-backs'
                            ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                            : 'border-[#DDD9CE] dark:border-[#2B2B34]'
                        }`}
                      >
                        Все лица → все обороты
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOptions((o) => ({ ...o, duplexPageOrder: 'interleaved' }))
                        }
                        className={`px-2.5 py-2 text-xs rounded-lg border text-left cursor-pointer ${
                          options.duplexPageOrder === 'interleaved'
                            ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                            : 'border-[#DDD9CE] dark:border-[#2B2B34]'
                        }`}
                      >
                        По листам (Л1, О1, Л2, О2…)
                      </button>
                    </div>

                    {(options.duplexMethod ?? 'manual') === 'manual' && (
                      <label className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[#4A4741] dark:text-[#B8B8C4] cursor-pointer">
                        <span>Обратный порядок оборотов (если листы выходят лицом вверх)</span>
                        <input
                          type="checkbox"
                          checked={Boolean(options.reverseBackOrder)}
                          onChange={(e) =>
                            setOptions((o) => ({ ...o, reverseBackOrder: e.target.checked }))
                          }
                          className="accent-[#C85A32] w-3.5 h-3.5 shrink-0"
                        />
                      </label>
                    )}
                  </div>

                  {/* Calibration dx / dy offsets */}
                  <div className="space-y-1.5 pt-2 border-t border-[#E2DFD5] dark:border-[#262630]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#5C5952] dark:text-[#A4A4B0]">
                        <span>Калибровка сдвига оборота принтера (мм)</span>
                        <ContextualHelpButton helpKey="duplexCalibration" />
                      </span>
                      {((options.duplexOffsetXMm ?? 0) !== 0 ||
                        (options.duplexOffsetYMm ?? 0) !== 0) && (
                        <button
                          type="button"
                          onClick={() =>
                            setOptions((o) => ({ ...o, duplexOffsetXMm: 0, duplexOffsetYMm: 0 }))
                          }
                          className="text-[#C85A32] hover:underline cursor-pointer"
                        >
                          Сбросить
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#131317] text-xs">
                        <span className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                          X (+вправо)
                        </span>
                        <input
                          type="number"
                          min={-5}
                          max={5}
                          step={0.2}
                          value={options.duplexOffsetXMm ?? 0}
                          onChange={(e) =>
                            setOptions((o) => ({
                              ...o,
                              duplexOffsetXMm: Math.max(
                                -5,
                                Math.min(5, Number(e.target.value) || 0)
                              ),
                            }))
                          }
                          className="w-16 text-right font-mono-tabular bg-transparent outline-none"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#131317] text-xs">
                        <span className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                          Y (+вниз)
                        </span>
                        <input
                          type="number"
                          min={-5}
                          max={5}
                          step={0.2}
                          value={options.duplexOffsetYMm ?? 0}
                          onChange={(e) =>
                            setOptions((o) => ({
                              ...o,
                              duplexOffsetYMm: Math.max(
                                -5,
                                Math.min(5, Number(e.target.value) || 0)
                              ),
                            }))
                          }
                          className="w-16 text-right font-mono-tabular bg-transparent outline-none"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Mini Registration Visual Legend + Step-by-Step Direct Print */}
                  <div className="space-y-2 pt-2 border-t border-[#E2DFD5] dark:border-[#262630]">
                    <div className="flex items-center gap-3 text-[11px] text-[#5C5952] dark:text-[#A4A4B0]">
                      <svg
                        viewBox="0 0 96 34"
                        className="w-24 h-8 shrink-0"
                        aria-hidden="true"
                      >
                        {/* Front sheet */}
                        <rect
                          x="2"
                          y="3"
                          width="40"
                          height="28"
                          rx="2"
                          fill="none"
                          stroke="currentColor"
                          strokeOpacity="0.5"
                          strokeWidth="1"
                        />
                        {options.duplexFlip === 'short-edge' ? (
                          <polygon points="36,14 40,17 36,20" fill="#C85A32" />
                        ) : (
                          <polygon points="19,9 22,5 25,9" fill="#C85A32" />
                        )}
                        <circle cx="38" cy="7" r="1.5" fill="#C85A32" />
                        <text
                          x="21"
                          y="20"
                          textAnchor="middle"
                          fontSize="7"
                          fill="currentColor"
                          opacity="0.7"
                        >
                          ЛИЦО
                        </text>
                        {/* Flip arrow */}
                        <path
                          d="M45 17 H51 M49 14 L52 17 L49 20"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1"
                          opacity="0.6"
                        />
                        {/* Back sheet */}
                        <rect
                          x="54"
                          y="3"
                          width="40"
                          height="28"
                          rx="2"
                          fill="none"
                          stroke="currentColor"
                          strokeOpacity="0.5"
                          strokeWidth="1"
                        />
                        {options.duplexFlip === 'short-edge' ? (
                          <g stroke="#2E7D6B" strokeWidth="1" fill="none">
                            <circle cx="59" cy="17" r="2.5" />
                            <line x1="55.5" y1="17" x2="62.5" y2="17" />
                            <line x1="59" y1="13.5" x2="59" y2="20.5" />
                          </g>
                        ) : (
                          <g stroke="#2E7D6B" strokeWidth="1" fill="none">
                            <circle cx="74" cy="26" r="2.5" />
                            <line x1="70.5" y1="26" x2="77.5" y2="26" />
                            <line x1="74" y1="22.5" x2="74" y2="29.5" />
                          </g>
                        )}
                        <text
                          x="75"
                          y="20"
                          textAnchor="middle"
                          fontSize="6.5"
                          fill="currentColor"
                          opacity="0.7"
                        >
                          ОБОРОТ
                        </text>
                      </svg>
                      <span className="leading-snug">
                        На лице ставится метка края <strong>{options.duplexFlip === 'short-edge' ? '▸' : '▲'}</strong> и точка угла, на обороте — ответное перекрестие <strong>⊕</strong>. На просвет они должны совпасть.
                      </span>
                    </div>

                    {(() => {
                      const printHints = getDuplexPrintHintTargets({
                        isManualDuplex: (options.duplexMethod ?? 'manual') === 'manual',
                        lastPrintedFronts,
                        enabled: guidedHintsEnabled,
                      });
                      const hlTest = printHints.includes('test-sheet');
                      const hlFronts = printHints.includes('fronts');
                      const hlBacks = printHints.includes('backs');
                      return (
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            disabled={exporting}
                            onClick={() => void handleDirectPrint('test-sheet')}
                            className={`px-2 py-1.5 text-[11px] font-medium rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#131317] hover:border-[#C85A32] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer ${
                              hlTest ? 'strofa-guide-pulse' : ''
                            }`}
                          >
                            Пробный лист 1
                          </button>
                          <button
                            type="button"
                            disabled={exporting}
                            onClick={() => void handleDirectPrint('fronts')}
                            className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer ${
                              lastPrintedFronts
                                ? 'border-[#2E7D6B] bg-[#2E7D6B]/10 text-[#236355] dark:text-[#7CD3BE]'
                                : 'border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#131317] hover:border-[#C85A32]'
                            } ${hlFronts ? 'strofa-guide-pulse' : ''}`}
                          >
                            1. Все лица ({a4SheetCount})
                          </button>
                          <button
                            type="button"
                            disabled={exporting}
                            onClick={() => void handleDirectPrint('backs')}
                            className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer ${
                              lastPrintedFronts
                                ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#A63F1E] dark:text-[#F49A74]'
                                : 'border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#131317] hover:border-[#C85A32]'
                            } ${hlBacks ? 'strofa-guide-pulse' : ''}`}
                          >
                            2. Оборот ({a4SheetCount})
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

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
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, includeCropMarks: e.target.checked }))
                    }
                    className="accent-[#C85A32] w-4 h-4"
                  />
                </label>
                {options.mode === 'duplex-imposed' && (
                  <>
                    <label className="flex items-center justify-between text-xs cursor-pointer">
                      <span>Метки линии сгиба (биговка)</span>
                      <input
                        type="checkbox"
                        checked={options.includeFoldMarks}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, includeFoldMarks: e.target.checked }))
                        }
                        className="accent-[#C85A32] w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between text-xs cursor-pointer">
                      <span>Метка края и совмещения сторон (▸ / ⊕)</span>
                      <input
                        type="checkbox"
                        checked={options.includeFeedMarks !== false}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, includeFeedMarks: e.target.checked }))
                        }
                        className="accent-[#C85A32] w-4 h-4"
                      />
                    </label>
                  </>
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

                {options.mode === 'duplex-imposed' && isSmallForA4 && (
                  <label className="flex items-start justify-between gap-3 pt-2 border-t border-[#E6E3DA] dark:border-[#222228] text-xs cursor-pointer">
                    <div className="space-y-0.5">
                      <span className="font-medium">
                        Размещать на стандартных листах A4 (
                        {nupPlan.layoutMode === 'repeat-columns'
                          ? `копии в столбец ×${nupPlan.totalCopiesPrinted}, ${nupGrid.perSheet} разв./лист`
                          : nupPlan.stripMode
                            ? `1 ряд, до ${nupGrid.perSheet} разв./лист`
                            : `${nupGrid.cols}×${nupGrid.rows} = ${nupGrid.perSheet} разв./лист`}
                        {nupGrid.rotated90 ? ', поворот 90°' : ''})
                      </span>
                      <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                        {nupGrid.perSheet >= 2
                          ? 'Чистые ячейки (обрез + вылет) с безопасным полем 8 мм и общими метками реза прямо на листе A4.'
                          : 'Разворот центрируется на листе A4 с безопасным полем 8 мм, метками реза и совмещения.'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(options.nupOnA4)}
                      onChange={(e) =>
                        setOptions((o) => ({ ...o, nupOnA4: e.target.checked }))
                      }
                      className="accent-[#C85A32] w-4 h-4 mt-0.5 shrink-0"
                    />
                  </label>
                )}

                <label className="flex items-start justify-between gap-3 pt-2 border-t border-[#E6E3DA] dark:border-[#222228] text-xs cursor-pointer">
                  <div className="space-y-0.5">
                    <span className="font-medium">
                      Белый фон при печати PDF (без тонировки)
                    </span>
                    <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                      {hasNonWhitePaper
                        ? 'В макете задан цвет бумаги — на ч/б принтере он может дать серый растр. Галочка оставит фон на экране, но выведет чистый белый PDF (светлый текст автоматически станет тёмным).'
                        : 'Сейчас фон уже белый. Если зададите оттенок бумаги для экрана, эта опция сохранит чистую печать.'}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(options.printWhiteBackground)}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setOptions((o) => ({ ...o, printWhiteBackground: next }));
                      try {
                        window.localStorage.setItem('strofa_print_white_bg_v1', next ? '1' : '0');
                      } catch {
                        // ignore storage quota errors
                      }
                    }}
                    className="accent-[#C85A32] w-4 h-4 mt-0.5 shrink-0"
                  />
                </label>

                <label className="flex items-start justify-between gap-3 pt-2 border-t border-[#E6E3DA] dark:border-[#222228] text-xs cursor-pointer">
                  <div className="space-y-0.5">
                    <span className="font-medium">
                      Встроить исходник проекта в PDF (обратное открытие)
                    </span>
                    <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                      Внутрь PDF прикрепляется файл проекта — его можно открыть обратно через «Открыть .pdf / .json». Визуальные правки в Acrobat в исходник не переносятся.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={options.embedProjectSource !== false}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, embedProjectSource: e.target.checked }))
                    }
                    className="accent-[#C85A32] w-4 h-4 mt-0.5 shrink-0"
                  />
                </label>
              </div>

              {/* Output Summary */}
              <div className="p-3 rounded-lg bg-[#F1EFE8] dark:bg-[#1A1A21] text-xs font-mono-tabular space-y-1 text-[#4A4741] dark:text-[#B8B8C4]">
                <div>
                  Размер страницы PDF:{' '}
                  {useNupActive
                    ? `297.0 × 210.0 мм (A4 альбомный, ${
                        nupPlan.layoutMode === 'repeat-columns'
                          ? `копии ×${nupPlan.totalCopiesPrinted}, `
                          : ''
                      }${nupGrid.perSheet} разв./лист${nupGrid.rotated90 ? ' · 90°' : ''})`
                    : options.mode === 'duplex-imposed'
                      ? `${geom.pdfSheetWidthMm.toFixed(1)} × ${geom.pdfSheetHeightMm.toFixed(1)} мм`
                      : `${(geom.pageWidthMm + ((options.includeBleed ? project.settings.bleedMm : 0) + (options.includeCropMarks ? 8 : 0)) * 2).toFixed(1)} × ${(geom.pageHeightMm + ((options.includeBleed ? project.settings.bleedMm : 0) + (options.includeCropMarks ? 8 : 0)) * 2).toFixed(1)} мм`}
                </div>
                <div>
                  Сторон в файле: {pdfPagesCount} ({a4SheetCount} лист.) · Сдвиг сгиба: +{geom.totalCreepMm} мм ·{' '}
                  {options.renderEngine === 'vector' ? 'Векторный TTF' : `${options.dpi} DPI PNG`}
                  {options.embedProjectSource !== false ? ' · Умный PDF' : ''}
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
            </>
          ) : activeTab === 'docx' ? (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[#3A3731] dark:text-[#D2D2DC] leading-relaxed">
                Экспорт в стандартный документ <strong>Microsoft Word / LibreOffice / Google Docs (.docx)</strong>. Подходит для литературной правки, вычитки редактором или передачи рукописи вне «Строфы».
              </p>

              <div className="p-3.5 rounded-lg bg-[#F1EFE8] dark:bg-[#1A1A21] border border-[#E2DFD5] dark:border-[#262630] space-y-2 text-xs text-[#4A4741] dark:text-[#C0C0CC]">
                <div className="flex items-center gap-2 font-semibold text-[#171717] dark:text-[#EDEDEA]">
                  <FileText className="w-4 h-4 text-[#C85A32] shrink-0" />
                  <span>Что сохраняется в файле .docx</span>
                </div>
                <ul className="space-y-1.5 pl-1">
                  <li>· Точный физический размер страницы ({geom.pageWidthMm.toFixed(geom.pageWidthMm % 1 === 0 ? 0 : 1)} × {geom.pageHeightMm.toFixed(geom.pageHeightMm % 1 === 0 ? 0 : 1)} мм) и поля</li>
                  <li>· Разрывы страниц 1-к-1 ({project.pages.length} полос), заголовки, эпиграфы и строфы стихов</li>
                  <li>· Шрифты, кегли, цвета, межстрочный интервал и выравнивание каждой полосы</li>
                  <li>· Встроенные верхние и нижние иллюстрации-виньетки</li>
                </ul>
              </div>

              <div className="p-3 rounded-lg border border-[#DDD9CE] dark:border-[#272730] bg-[#FAF9F6] dark:bg-[#16161C] text-[11px] leading-relaxed text-[#5C5952] dark:text-[#A4A4B0]">
                <strong>Ограничение формата Word:</strong> в .docx не переносятся вылет под обрез, метки реза, припуск на сгиб (creep), фоновые иллюстрации навылет и двусторонний спуск полос. После редактуры текст можно загрузить обратно в «Строфу» через «Импорт стихов (.docx)».
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs sm:text-sm text-[#3A3731] dark:text-[#D2D2DC] leading-relaxed">
                  Выгрузит <strong>точную рабочую копию всей программы «Строфа»</strong> в один автономный файл <span className="font-mono-tabular">.html</span>. Его можно запускать прямо в браузере на любом компьютере, планшете или смартфоне — без установки приложений, без сервера и без AI Studio.
                </p>
              </div>

              <div className="p-3.5 rounded-lg bg-[#F1EFE8] dark:bg-[#1A1A21] border border-[#E2DFD5] dark:border-[#262630] space-y-2 text-xs text-[#4A4741] dark:text-[#C0C0CC]">
                <div className="flex items-center gap-2 font-semibold text-[#171717] dark:text-[#EDEDEA]">
                  <Smartphone className="w-4 h-4 text-[#C85A32] shrink-0" />
                  <span>Что включено в один HTML-файл</span>
                </div>
                <ul className="space-y-1.5 pl-1">
                  <li>· Полный WYSIWYG-редактор, форматы страниц A5–A9, мастер «Новый проект», иллюстрации и история Undo/Redo</li>
                  <li>· Пакетный импорт стихов из .docx, .md и .txt с автоподбором листов</li>
                  <li>· Интерактивный 3D-предпросмотр буклета с листанием страниц</li>
                  <li>· Умный векторный PDF (со встроенным исходником проекта), N-up на A4, растр 300–600 DPI и экспорт в Word (.docx)</li>
                  <li>· Иллюстрированная справка со встроенными фото и схемами + её экспорт в PDF/HTML</li>
                  <li>· Светлая, тёмная и системная темы, мобильный интерфейс, стартовый экран и повторный экспорт в HTML</li>
                  <li>· Встроенные коннекторы для ИИ-агентов (window.strofa, WebMCP, same-origin postMessage)</li>
                </ul>
              </div>

              {hasActiveProject ? (
                <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-[#DDD9CE] dark:border-[#272730] cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold">
                      Вшить текущий сборник «{project.title}» внутрь файла
                    </div>
                    <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                      При открытии файла на телефоне или другом ПК сразу откроются ваши текущие стихи ({project.pages.length} стр.) и настройки.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={embedCurrentProject}
                    onChange={(e) => setEmbedCurrentProject(e.target.checked)}
                    className="accent-[#C85A32] w-4 h-4 mt-0.5 shrink-0"
                  />
                </label>
              ) : (
                <div className="p-3 rounded-lg border border-[#DDD9CE] dark:border-[#272730] bg-[#FAF9F6] dark:bg-[#16161C] text-[11px] leading-relaxed text-[#5C5952] dark:text-[#A4A4B0]">
                  Будет скачана чистая копия студии (<span className="font-mono-tabular">strofa_studio_offline.html</span>) без вшитого проекта — при открытии она покажет стартовый экран со списком последних проектов.
                </div>
              )}

              <div className="p-3 rounded-lg border border-[#DDD9CE] dark:border-[#272730] bg-[#FAF9F6] dark:bg-[#16161C] text-[11px] leading-relaxed text-[#4A4741] dark:text-[#B4B4C2] space-y-1.5">
                <div className="font-semibold text-[#171717] dark:text-[#EDEDEA]">
                  Запуск на смартфонах (Android и iOS)
                </div>
                <div>
                  <strong>Android:</strong> откройте скачанный <span className="font-mono-tabular">.html</span> из «Загрузок» в Chrome, Firefox или Edge — работают все функции, включая 3D, свайпы, офлайн-шрифты и PDF.
                </div>
                <div>
                  <strong>iPhone / iPad:</strong> предпросмотр в «Файлах» (QuickLook) в iOS ограничивает скрипты и скачивание PDF. Для полной офлайн-работы откройте файл через локальный просмотрщик (например, Documents by Readdle / HTML Viewer) или добавьте веб-версию на экран «Домой» в Safari.
                </div>
              </div>

              {runningStandalone && (
                <div className="text-[11px] text-[#5C5952] dark:text-[#9A9AA6]">
                  Вы уже работаете в автономной HTML-версии — программа соберёт свежую копию прямо из текущей страницы с вашими последними правками.
                </div>
              )}
            </div>
          )}

          {doneMessage && (
            <div className="flex items-start gap-2 text-xs text-[#2E7D6B] dark:text-[#5EC2A9]">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{doneMessage}</span>
            </div>
          )}

          {errorMsg && (
            <div className="text-xs text-[#C43E2F] dark:text-[#F07163]">{errorMsg}</div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-[#E6E3DA] dark:border-[#222228] bg-[#F4F2EC] dark:bg-[#101014]">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            Закрыть
          </button>

          {activeTab === 'pdf' ? (
            <>
              <button
                type="button"
                onClick={() => void handleGenerateZipBundle()}
                disabled={exporting}
                title="Скачать ZIP: двусторонний PDF + попостраничный PDF + project.json + памятка"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <FolderArchive className="w-3.5 h-3.5" />
                <span>ZIP-комплект</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDirectPrint('all')}
                disabled={exporting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#C85A32]/50 bg-[#C85A32]/10 text-[#A63F1E] dark:text-[#F49A74] hover:bg-[#C85A32]/18 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{exporting ? 'Подготовка…' : 'Печать'}</span>
              </button>
              <button
                type="button"
                onClick={handleGeneratePdf}
                disabled={exporting}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exporting ? 'Формирование…' : 'Скачать PDF'}</span>
              </button>
            </>
          ) : activeTab === 'docx' ? (
            <button
              type="button"
              onClick={handleGenerateDocx}
              disabled={exporting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{exporting ? 'Сборка .docx…' : 'Скачать редактируемый .docx'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleGenerateStandaloneHtml}
              disabled={exporting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>{exporting ? 'Подготовка HTML…' : 'Скачать HTML-версию программы'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
