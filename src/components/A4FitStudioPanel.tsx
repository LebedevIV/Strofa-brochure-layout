import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  MoveHorizontal,
  MoveVertical,
  Printer,
  RotateCcw,
  Scissors,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  A4AnchorPosition,
  A4CutMode,
  A4LayoutMode,
  A4ResizeStrategy,
  BookletSettings,
  ChapbookPage,
  CreepMode,
  CutLineStyle,
} from '../types/chapbook';
import {
  applyGeometryResize,
  calculateSaddleStitchImposition,
  clampNumber,
  computeSheetTrimDimensions,
  getEffectiveA4CutSettings,
} from '../utils/imposition';
import {
  A4_LANDSCAPE_MM,
  analyzePrinterEdgeSafety,
  computeA4AutoFitTarget,
  computeA4ExtendedCutGuides,
  computeA4SharedCutInnerLines,
  computeA4SheetsLayout,
  computeSlotEdgeExposure,
  mirrorA4SlotForBack,
  type A4SheetCellInput,
} from '../utils/pdfProjectArchive';
import {
  buildCutLineDashPattern,
  CURRENT_CUT_LINE_STYLE_VERSION,
  deleteCutLinePreset,
  getDefaultCutLineGapPt,
  getDefaultCutLineWidthPt,
  loadCutLinePresets,
  saveCutLinePreset,
  setDefaultCutLinePreset,
  type CutLinePreset,
} from '../utils/cutLinePresets';
import { exportPrinterMarginsTestPdfBlob, triggerBlobDownload } from '../utils/pdfExporter';
import { printPdfBlobDirectly } from '../utils/directPrint';
import { getEdgeAsCutHintTarget } from '../utils/guidedHints';
import { CREEP_PER_SHEET_MAX_MM } from './PrintLayoutFields';
import { FACTORY_BOOKLET_DEFAULTS } from '../utils/userDefaults';
import { ContextualHelpButton } from './ContextualHelpButton';
import {
  DefaultSettingControl,
  type UserDefaultsController,
} from './DefaultSettingControl';

interface A4FitStudioPanelProps {
  pages: ChapbookPage[];
  settings: BookletSettings;
  onUpdateSettings: (patch: Partial<BookletSettings>) => void;
  guidedHintsEnabled?: boolean;
  defaultsCtrl?: UserDefaultsController;
}

const CUT_LINE_OPTIONS: Array<{ id: CutLineStyle; label: string }> = [
  { id: 'dotted', label: 'Точки (плотные)' },
  { id: 'dashed', label: 'Пунктир' },
  { id: 'dash-dot', label: 'Штрихпунктир' },
  { id: 'solid', label: 'Сплошная' },
  { id: 'corner-ticks', label: 'Только углы' },
  { id: 'none', label: 'Нет' },
];

const PRINTER_MARGIN_PRESETS_MM = [0, 4, 6, 8] as const;

const A4_CORNER_OPTIONS: Array<{
  id: Exclude<A4AnchorPosition, 'center'>;
  glyph: string;
  label: string;
  mirrorText: string;
}> = [
  { id: 'top-left', glyph: '↖', label: 'Верх-лево', mirrorText: '↗ правый верхний угол' },
  { id: 'top-right', glyph: '↗', label: 'Верх-право', mirrorText: '↖ левый верхний угол' },
  { id: 'bottom-left', glyph: '↙', label: 'Низ-лево', mirrorText: '↘ правый нижний угол' },
  { id: 'bottom-right', glyph: '↘', label: 'Низ-право', mirrorText: '↙ левый нижний угол' },
];

export const A4FitStudioPanel: React.FC<A4FitStudioPanelProps> = ({
  pages,
  settings,
  onUpdateSettings,
  guidedHintsEnabled = true,
  defaultsCtrl,
}) => {
  const effCut = useMemo(() => getEffectiveA4CutSettings(settings), [settings]);
  const [previewSheetIdx, setPreviewSheetIdx] = useState(0);
  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');
  const [strategy, setStrategy] = useState<A4ResizeStrategy>(
    settings.resizeStrategy ?? 'reflow'
  );
  const [draftWidthMm, setDraftWidthMm] = useState<number>(settings.sheetWidthMm);
  const [draftHeightMm, setDraftHeightMm] = useState<number>(settings.sheetHeightMm);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const [cutPresets, setCutPresets] = useState<CutLinePreset[]>(() => loadCutLinePresets());
  const [presetNameInput, setPresetNameInput] = useState('');
  const [presetSaveAsDefault, setPresetSaveAsDefault] = useState(false);
  const [testingPrinterMargins, setTestingPrinterMargins] = useState(false);
  const [printerTestFeedback, setPrinterTestFeedback] = useState<string | null>(null);
  const lastCommittedRef = useRef<{ w: number; h: number }>({
    w: settings.sheetWidthMm,
    h: settings.sheetHeightMm,
  });

  // Sync draft when project settings change externally (e.g. Undo/Redo or format preset switch)
  useEffect(() => {
    const prev = lastCommittedRef.current;
    const changedExternally =
      Math.abs(prev.w - settings.sheetWidthMm) > 0.05 ||
      Math.abs(prev.h - settings.sheetHeightMm) > 0.05;
    const draftWasDirty =
      Math.abs(draftWidthMm - prev.w) > 0.05 ||
      Math.abs(draftHeightMm - prev.h) > 0.05;

    if (changedExternally && draftWasDirty) {
      setAppliedBanner(
        `Черновик масштаба обновлён под новый формат: ${settings.sheetWidthMm} × ${settings.sheetHeightMm} мм`
      );
      setTimeout(() => setAppliedBanner(null), 4000);
    }

    lastCommittedRef.current = {
      w: settings.sheetWidthMm,
      h: settings.sheetHeightMm,
    };
    setDraftWidthMm(settings.sheetWidthMm);
    setDraftHeightMm(settings.sheetHeightMm);
  }, [settings.sheetWidthMm, settings.sheetHeightMm]);

  useEffect(() => {
    if (settings.resizeStrategy) {
      setStrategy(settings.resizeStrategy);
    }
  }, [settings.resizeStrategy]);

  const previewSettings = useMemo<BookletSettings>(
    () => ({
      ...settings,
      sheetWidthMm: draftWidthMm,
      sheetHeightMm: draftHeightMm,
      resizeStrategy: strategy,
    }),
    [settings, draftWidthMm, draftHeightMm, strategy]
  );

  const sheets = useMemo(
    () => calculateSaddleStitchImposition(settings.sheetCount, settings.creepPerSheetMm),
    [settings.sheetCount, settings.creepPerSheetMm]
  );

  const bleedMm = settings.bleedMm > 0 ? settings.bleedMm : 0;
  const isSharedCut = effCut.cutMode === 'shared-cut';
  const slotBleedMm = isSharedCut ? 0 : bleedMm;
  const outerBleedMm = isSharedCut && effCut.sharedCutOuterBleed ? bleedMm : 0;

  const cellInputs = useMemo<A4SheetCellInput[]>(() => {
    return sheets.map((sheet) => {
      const trim = computeSheetTrimDimensions(
        previewSettings,
        sheet.creepOffsetMm,
        effCut.creepMode
      );
      return {
        sheetIndex: sheet.sheetIndex,
        widthMm: Number((trim.sheetWidthMm + slotBleedMm * 2).toFixed(2)),
        heightMm: Number((trim.sheetHeightMm + slotBleedMm * 2).toFixed(2)),
        trimWidthMm: trim.sheetWidthMm,
        trimHeightMm: trim.sheetHeightMm,
        creepOffsetMm: sheet.creepOffsetMm,
      };
    });
  }, [sheets, previewSettings, effCut.creepMode, slotBleedMm]);

  const effectiveLayoutMarginMm = effCut.nupUsePrinterMarginsAsPageMargins
    ? 0
    : effCut.printerMarginMm;

  const plan = useMemo(
    () =>
      computeA4SheetsLayout(cellInputs, {
        marginMm: effectiveLayoutMarginMm + outerBleedMm,
        gapMm: effCut.effectiveGapMm,
        anchor: effCut.anchor,
        anchorOffsetXMm: effCut.anchorOffsetXMm,
        anchorOffsetYMm: effCut.anchorOffsetYMm,
        layoutMode: effCut.layoutMode,
        copies: effCut.copies,
        allowRotation: true,
      }),
    [
      cellInputs,
      effectiveLayoutMarginMm,
      outerBleedMm,
      effCut.effectiveGapMm,
      effCut.anchor,
      effCut.anchorOffsetXMm,
      effCut.anchorOffsetYMm,
      effCut.layoutMode,
      effCut.copies,
    ]
  );

  const edgeSafety = useMemo(
    () =>
      effCut.nupUsePrinterMarginsAsPageMargins
        ? analyzePrinterEdgeSafety({
            pages,
            settings: previewSettings,
            plan,
            printerMarginMm: effCut.printerMarginMm,
            duplexFlip: 'short-edge',
          })
        : null,
    [effCut.nupUsePrinterMarginsAsPageMargins, effCut.printerMarginMm, pages, previewSettings, plan]
  );

  useEffect(() => {
    if (previewSheetIdx >= plan.a4Sheets.length) {
      setPreviewSheetIdx(Math.max(0, plan.a4Sheets.length - 1));
    }
  }, [plan.a4Sheets.length, previewSheetIdx]);

  const activeA4 = plan.a4Sheets[previewSheetIdx] || plan.a4Sheets[0];

  const previewPositioned = useMemo(() => {
    if (!activeA4) return [];
    const items = activeA4.slots.map((slot) => {
      const pos =
        previewSide === 'back'
          ? mirrorA4SlotForBack(slot, plan.sheetWidthMm, plan.sheetHeightMm, 'short-edge')
          : { xMm: slot.xMm, yMm: slot.yMm };
      return {
        slot,
        pos,
        tx1: pos.xMm + slotBleedMm,
        ty1: pos.yMm + slotBleedMm,
        tx2: pos.xMm + slot.placedWidthMm - slotBleedMm,
        ty2: pos.yMm + slot.placedHeightMm - slotBleedMm,
      };
    });
    const exposures = computeSlotEdgeExposure(items);
    return items.map((item, idx) => ({ ...item, exp: exposures[idx] }));
  }, [activeA4, previewSide, plan.sheetWidthMm, plan.sheetHeightMm, slotBleedMm]);

  const extendedGuides = useMemo(() => {
    if (!activeA4 || effCut.cutLineStyle === 'none' || !effCut.cutLinesExtendToMargin) {
      return [];
    }
    const raw = computeA4ExtendedCutGuides({
      slots: activeA4.slots,
      sheetWidthMm: plan.sheetWidthMm,
      sheetHeightMm: plan.sheetHeightMm,
      marginMm: effectiveLayoutMarginMm,
      bleedMm: slotBleedMm,
      outerBleedMm,
      side: previewSide,
      duplexFlip: 'short-edge',
    });
    if (!effCut.nupUsePrinterMarginsAsPageMargins) return raw;
    const eps = 0.25;
    return raw.filter((seg) => {
      const onLeft = Math.abs(seg.x1Mm) <= eps && Math.abs(seg.x2Mm) <= eps;
      const onRight =
        Math.abs(seg.x1Mm - plan.sheetWidthMm) <= eps &&
        Math.abs(seg.x2Mm - plan.sheetWidthMm) <= eps;
      const onTop = Math.abs(seg.y1Mm) <= eps && Math.abs(seg.y2Mm) <= eps;
      const onBottom =
        Math.abs(seg.y1Mm - plan.sheetHeightMm) <= eps &&
        Math.abs(seg.y2Mm - plan.sheetHeightMm) <= eps;
      return !(onLeft || onRight || onTop || onBottom);
    });
  }, [
    activeA4,
    effCut.cutLineStyle,
    effCut.cutLinesExtendToMargin,
    effCut.nupUsePrinterMarginsAsPageMargins,
    effectiveLayoutMarginMm,
    plan.sheetWidthMm,
    plan.sheetHeightMm,
    slotBleedMm,
    outerBleedMm,
    previewSide,
  ]);

  const sharedInnerLines = useMemo(
    () =>
      activeA4 &&
      isSharedCut &&
      effCut.sharedCutInnerLine &&
      effCut.cutLineStyle !== 'none'
        ? computeA4SharedCutInnerLines({
            slots: activeA4.slots,
            sheetWidthMm: plan.sheetWidthMm,
            sheetHeightMm: plan.sheetHeightMm,
            side: previewSide,
            duplexFlip: 'short-edge',
            slotBleedMm: 0,
          })
        : [],
    [
      activeA4,
      isSharedCut,
      effCut.sharedCutInnerLine,
      effCut.cutLineStyle,
      plan.sheetWidthMm,
      plan.sheetHeightMm,
      previewSide,
    ]
  );

  const activeCornerMeta = useMemo(
    () => A4_CORNER_OPTIONS.find((opt) => opt.id === effCut.anchor) ?? null,
    [effCut.anchor]
  );

  const isDirty =
    Math.abs(draftWidthMm - settings.sheetWidthMm) > 0.05 ||
    Math.abs(draftHeightMm - settings.sheetHeightMm) > 0.05;

  const uniformScalePct = useMemo(() => {
    const sx = (draftWidthMm / Math.max(1, settings.sheetWidthMm)) * 100;
    const sy = (draftHeightMm / Math.max(1, settings.sheetHeightMm)) * 100;
    return Number(((sx + sy) / 2).toFixed(1));
  }, [draftWidthMm, draftHeightMm, settings.sheetWidthMm, settings.sheetHeightMm]);

  const hasDarkOrFullBleed = useMemo(
    () =>
      pages.some(
        (p) =>
          p.illustration?.placement === 'full-bleed' ||
          (p.style?.backgroundColor && p.style.backgroundColor.toLowerCase() !== '#ffffff')
      ),
    [pages]
  );

  const handleAutoFit = (mode: 'uniform' | 'fit-x' | 'fit-y') => {
    const target = computeA4AutoFitTarget({
      baseSheetWidthMm: draftWidthMm,
      baseSheetHeightMm: draftHeightMm,
      bleedMm: slotBleedMm,
      marginMm: effectiveLayoutMarginMm + outerBleedMm,
      gapMm: effCut.effectiveGapMm,
      cols: plan.cols,
      rows: plan.rows,
      rotated90: plan.rotated90,
      mode,
    });
    setDraftWidthMm(target.targetSheetWidthMm);
    setDraftHeightMm(target.targetSheetHeightMm);
    setAppliedBanner(null);
  };

  const handleUniformScalePercent = (pct: number) => {
    const safePct = clampNumber(pct, 40, 260);
    const ratio = safePct / 100;
    const nextW = Number(clampNumber(settings.sheetWidthMm * ratio, 45, 600).toFixed(1));
    const nextH = Number(clampNumber(settings.sheetHeightMm * ratio, 45, 600).toFixed(1));
    setDraftWidthMm(nextW);
    setDraftHeightMm(nextH);
    setAppliedBanner(null);
  };

  const handleApplyGeometry = () => {
    const patch = applyGeometryResize(settings, draftWidthMm, draftHeightMm, strategy);
    if (patch.sheetWidthMm !== undefined && patch.sheetHeightMm !== undefined) {
      lastCommittedRef.current = {
        w: patch.sheetWidthMm,
        h: patch.sheetHeightMm,
      };
    }
    onUpdateSettings(patch);
    setAppliedBanner(
      `Формат обновлён: ${patch.sheetWidthMm} × ${patch.sheetHeightMm} мм (${strategy === 'pad-margins' ? 'добавление полей' : 'перевёрстка'})`
    );
    setTimeout(() => setAppliedBanner(null), 4000);
  };

  const handleResetDraft = () => {
    setDraftWidthMm(settings.sheetWidthMm);
    setDraftHeightMm(settings.sheetHeightMm);
    setAppliedBanner(null);
  };

  const handleCreepModeChange = (mode: CreepMode) => {
    if (mode === 'trim-width') {
      onUpdateSettings({
        creepMode: 'trim-width',
        nupLayoutMode: effCut.layoutMode === 'repeat-columns' ? 'repeat-columns' : 'strip',
        nupStripMode: effCut.layoutMode !== 'repeat-columns',
        nupGapMm: settings.nupGapMm === undefined ? 0 : settings.nupGapMm,
      });
    } else {
      onUpdateSettings({
        creepMode: 'shift-content',
        nupLayoutMode: effCut.layoutMode === 'repeat-columns' ? 'repeat-columns' : 'grid',
        nupStripMode: false,
      });
    }
  };

  const handleLayoutModeChange = (nextMode: A4LayoutMode) => {
    onUpdateSettings({
      nupLayoutMode: nextMode,
      nupStripMode: nextMode === 'strip',
      ...(nextMode === 'repeat-columns'
        ? { nupCopies: Math.max(2, settings.nupCopies ?? (plan.rotated90 ? 2 : 2)) }
        : {}),
    });
  };

  const ptToMm = 0.352778;
  const linePattern = buildCutLineDashPattern(
    effCut.cutLineStyle,
    effCut.cutLineWidthPt,
    effCut.cutLineGapPt
  );
  const seamPattern = buildCutLineDashPattern(
    effCut.cutLineStyle,
    effCut.cutLineWidthPt,
    effCut.cutLineGapPt,
    { thinSeam: true }
  );
  const dashAttr = linePattern.dashArray
    ? linePattern.dashArray.map((n) => (n * ptToMm * 1.45).toFixed(3)).join(' ')
    : undefined;
  const seamDashAttr = seamPattern.dashArray
    ? seamPattern.dashArray.map((n) => (n * ptToMm * 1.45).toFixed(3)).join(' ')
    : undefined;

  // Convert pt to SVG mm stroke width (slightly floored so hairlines remain visible on screen)
  const previewStrokeMm = Math.max(0.26, effCut.cutLineWidthPt * 0.62);
  const canAdjustGap =
    effCut.cutLineStyle === 'dotted' ||
    effCut.cutLineStyle === 'dashed' ||
    effCut.cutLineStyle === 'dash-dot';

  const availW = Math.max(1, A4_LANDSCAPE_MM.width - effCut.printerMarginMm * 2);
  const availH = Math.max(1, A4_LANDSCAPE_MM.height - effCut.printerMarginMm * 2);

  const handleSaveCutPreset = () => {
    const name = presetNameInput.trim();
    if (!name) return;
    const next = saveCutLinePreset({
      name,
      style: effCut.cutLineStyle,
      widthPt: effCut.cutLineWidthPt,
      gapPt: effCut.cutLineGapPt,
      setAsDefault: presetSaveAsDefault,
    });
    setCutPresets(next);
    setPresetNameInput('');
    setPresetSaveAsDefault(false);
    onUpdateSettings({ cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION });
  };

  const handleApplyCutPreset = (preset: CutLinePreset) => {
    onUpdateSettings({
      cutLineStyle: preset.style,
      cutLineWidthPt: preset.widthPt,
      cutLineGapPt: preset.gapPt,
      cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
    });
  };

  const handlePrintMarginTestSheet = async () => {
    setTestingPrinterMargins(true);
    setPrinterTestFeedback(null);
    try {
      const blob = await exportPrinterMarginsTestPdfBlob(effCut.printerMarginMm);
      const res = await printPdfBlobDirectly(blob);
      if (res.triggered) {
        setPrinterTestFeedback(
          'Тест отправлен на печать (масштаб 100%). Найдите крайнюю целую рамку (1–15 мм) и введите её значение.'
        );
      } else {
        triggerBlobDownload(blob, 'strofa_printer_margins_test.pdf');
        setPrinterTestFeedback(
          'Файл strofa_printer_margins_test.pdf скачан — распечатайте в масштабе 100%.'
        );
      }
    } catch {
      setPrinterTestFeedback('Не удалось сформировать тестовый лист полей.');
    } finally {
      setTestingPrinterMargins(false);
    }
  };

  const handleApplyRecommendedMargins = () => {
    if (!edgeSafety) return;
    onUpdateSettings({
      marginTopMm: edgeSafety.recommendedMarginsMm.top,
      marginBottomMm: edgeSafety.recommendedMarginsMm.bottom,
      marginInnerMm: edgeSafety.recommendedMarginsMm.inner,
      marginOuterMm: edgeSafety.recommendedMarginsMm.outer,
    });
  };

  return (
    <section
      aria-label="Подгон разворотов под A4 и линии реза"
      className="p-4 sm:p-6 rounded-xl border border-[#DDD9CE] dark:border-[#262630] bg-white dark:bg-[#131317] space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EAE6DC] dark:border-[#22222B]">
        <div>
          <h2 className="font-editorial text-xl sm:text-2xl font-semibold tracking-tight text-[#171717] dark:text-[#F4F4F2]">
            Подгон под лист A4 и линии реза
          </h2>
          <p className="text-xs text-[#6B6760] dark:text-[#9A9AA6] mt-0.5">
            Расчёт ведётся по самому широкому развороту (лист 1 у обложки), чтобы ни одна страница не вышла за поля принтера.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono-tabular shrink-0">
          <span className="px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2C2C36] bg-[#FAF8F3] dark:bg-[#191920] text-[#171717] dark:text-[#EDEDEA]">
            Заполнено: <strong>{plan.fillPercent}%</strong>
          </span>
          <span className="px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2C2C36] bg-[#FAF8F3] dark:bg-[#191920] text-[#5C5952] dark:text-[#A4A4B0]">
            {plan.a4Sheets.length} лист. A4
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(340px,1fr)] gap-6 items-start">
        {/* Left: True-Scale Interactive A4 SVG Blueprint */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex rounded-lg border border-[#DDD9CE] dark:border-[#2A2A34] overflow-hidden">
              <button
                type="button"
                onClick={() => setPreviewSide('front')}
                className={`px-3 py-1.5 transition-colors cursor-pointer ${
                  previewSide === 'front'
                    ? 'bg-[#C85A32] text-white font-medium'
                    : 'bg-[#FAF9F6] dark:bg-[#18181F] text-[#5C5952] dark:text-[#A0A0AC]'
                }`}
              >
                Лицо
              </button>
              <button
                type="button"
                onClick={() => setPreviewSide('back')}
                className={`px-3 py-1.5 border-l border-[#DDD9CE] dark:border-[#2A2A34] transition-colors cursor-pointer ${
                  previewSide === 'back'
                    ? 'bg-[#C85A32] text-white font-medium'
                    : 'bg-[#FAF9F6] dark:bg-[#18181F] text-[#5C5952] dark:text-[#A0A0AC]'
                }`}
              >
                Оборот (зеркало)
              </button>
            </div>

            {plan.a4Sheets.length > 1 && (
              <div className="inline-flex items-center gap-1.5 font-mono-tabular">
                <button
                  type="button"
                  onClick={() => setPreviewSheetIdx((i) => Math.max(0, i - 1))}
                  disabled={previewSheetIdx === 0}
                  aria-label="Предыдущий лист A4"
                  className="p-1 rounded border border-[#DDD9CE] dark:border-[#2A2A34] disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-1 text-[#5C5952] dark:text-[#A4A4B0]">
                  A4 {previewSheetIdx + 1} / {plan.a4Sheets.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPreviewSheetIdx((i) => Math.min(plan.a4Sheets.length - 1, i + 1))
                  }
                  disabled={previewSheetIdx >= plan.a4Sheets.length - 1}
                  aria-label="Следующий лист A4"
                  className="p-1 rounded border border-[#DDD9CE] dark:border-[#2A2A34] disabled:opacity-35 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#D4CFC2] dark:border-[#2A2A34] bg-[#ECE8DE] dark:bg-[#101015] p-3 sm:p-4">
            <svg
              viewBox={`0 0 ${A4_LANDSCAPE_MM.width} ${A4_LANDSCAPE_MM.height}`}
              role="img"
              aria-label="Схема раскладки разворотов на альбомном листе A4"
              className="w-full h-auto block shadow-sm rounded-[2px] bg-[#FFFDF8]"
            >
              <defs>
                <pattern
                  id="a4-unused-hatch"
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line x1="0" y1="0" x2="0" y2="6" stroke="#C8C2B4" strokeWidth="0.6" />
                </pattern>
              </defs>

              {/* Paper background */}
              <rect
                x="0"
                y="0"
                width={A4_LANDSCAPE_MM.width}
                height={A4_LANDSCAPE_MM.height}
                fill="#FFFFFF"
                stroke="#B8B2A3"
                strokeWidth="0.5"
              />

              {/* Non-printable printer margin zone */}
              <rect
                x="0"
                y="0"
                width={A4_LANDSCAPE_MM.width}
                height={A4_LANDSCAPE_MM.height}
                fill="url(#a4-unused-hatch)"
                opacity="0.45"
              />
              <rect
                x={effCut.printerMarginMm}
                y={effCut.printerMarginMm}
                width={availW}
                height={availH}
                fill="#FAF8F2"
                stroke="#8F9BA6"
                strokeWidth="0.4"
                strokeDasharray="2 2"
              />

              {/* Placed Spreads */}
              {previewPositioned.map(({ slot, pos, exp }, slotIdx) => {
                const tx = pos.xMm + slotBleedMm;
                const ty = pos.yMm + slotBleedMm;
                const tw = Math.max(2, slot.placedWidthMm - slotBleedMm * 2);
                const th = Math.max(2, slot.placedHeightMm - slotBleedMm * 2);
                const foldX = tx + tw / 2;
                const foldY = ty + th / 2;
                const isWidest = slot.sheetIndex === 1;
                const cornerLen = 2.6;
                const cornerGap = 0.7;
                const extL = isSharedCut ? (exp.hasLeft ? 0 : outerBleedMm) : slotBleedMm;
                const extR = isSharedCut ? (exp.hasRight ? 0 : outerBleedMm) : slotBleedMm;
                const extT = isSharedCut ? (exp.hasTop ? 0 : outerBleedMm) : slotBleedMm;
                const extB = isSharedCut ? (exp.hasBottom ? 0 : outerBleedMm) : slotBleedMm;

                return (
                  <g key={`${slot.sheetIndex}-${slot.copyIndex ?? 0}-${slotIdx}`}>
                    {/* Bleed outer fill (full around slot in 'with-bleed', outer perimeter only in 'shared-cut'+outerBleed) */}
                    {(extL > 0 || extR > 0 || extT > 0 || extB > 0) && (
                      <rect
                        x={tx - extL}
                        y={ty - extT}
                        width={tw + extL + extR}
                        height={th + extT + extB}
                        fill={isWidest ? '#C85A32' : '#7C8794'}
                        fillOpacity="0.16"
                      />
                    )}
                    {/* Trim sheet fill */}
                    <rect
                      x={tx}
                      y={ty}
                      width={tw}
                      height={th}
                      fill={isWidest ? '#FDF3EE' : '#F4F1E8'}
                      stroke={isSharedCut && !effCut.sharedCutInnerLine ? '#CFC9BA' : 'none'}
                      strokeWidth={isSharedCut && !effCut.sharedCutInnerLine ? '0.2' : undefined}
                    />

                    {/* Custom Cut Lines (per-slot only in 'with-bleed'; shared-cut uses deduplicated seam overlay) */}
                    {!isSharedCut &&
                      effCut.cutLineStyle !== 'none' &&
                      effCut.cutLineStyle !== 'corner-ticks' && (
                        <rect
                          x={tx}
                          y={ty}
                          width={tw}
                          height={th}
                          fill="none"
                          stroke="#444444"
                          strokeWidth={previewStrokeMm}
                          strokeDasharray={dashAttr}
                          strokeLinecap={linePattern.lineCap}
                        />
                      )}

                    {effCut.cutLineStyle !== 'none' && !effCut.cutLinesExtendToMargin && (
                      <g stroke="#333333" strokeWidth={previewStrokeMm}>
                        {(!isSharedCut || !exp.hasLeft) && (
                          <>
                            <line x1={tx - extL - cornerGap - cornerLen} y1={ty} x2={tx - extL - cornerGap} y2={ty} />
                            <line x1={tx - extL - cornerGap - cornerLen} y1={ty + th} x2={tx - extL - cornerGap} y2={ty + th} />
                          </>
                        )}
                        {(!isSharedCut || !exp.hasRight) && (
                          <>
                            <line x1={tx + tw + extR + cornerGap} y1={ty} x2={tx + tw + extR + cornerGap + cornerLen} y2={ty} />
                            <line x1={tx + tw + extR + cornerGap} y1={ty + th} x2={tx + tw + extR + cornerGap + cornerLen} y2={ty + th} />
                          </>
                        )}
                        {(!isSharedCut || !exp.hasTop) && (
                          <>
                            <line x1={tx} y1={ty - extT - cornerGap - cornerLen} x2={tx} y2={ty - extT - cornerGap} />
                            <line x1={tx + tw} y1={ty - extT - cornerGap - cornerLen} x2={tx + tw} y2={ty - extT - cornerGap} />
                          </>
                        )}
                        {(!isSharedCut || !exp.hasBottom) && (
                          <>
                            <line x1={tx} y1={ty + th + extB + cornerGap} x2={tx} y2={ty + th + extB + cornerGap + cornerLen} />
                            <line x1={tx + tw} y1={ty + th + extB + cornerGap} x2={tx + tw} y2={ty + th + extB + cornerGap + cornerLen} />
                          </>
                        )}
                      </g>
                    )}

                    {/* Center fold line */}
                    {!slot.rotated90 ? (
                      <line
                        x1={foldX}
                        y1={ty}
                        x2={foldX}
                        y2={ty + th}
                        stroke="#C85A32"
                        strokeWidth="0.38"
                        strokeDasharray="1.8 1.4"
                        opacity="0.75"
                      />
                    ) : (
                      <line
                        x1={tx}
                        y1={foldY}
                        x2={tx + tw}
                        y2={foldY}
                        stroke="#C85A32"
                        strokeWidth="0.38"
                        strokeDasharray="1.8 1.4"
                        opacity="0.75"
                      />
                    )}

                    {/* Sheet index & trim dimensions label */}
                    {(() => {
                      const cellFill = isWidest ? '#FDF3EE' : '#F4F1E8';
                      return (
                        <g
                          style={{ paintOrder: 'stroke' }}
                          stroke={cellFill}
                          strokeWidth="2.4"
                          strokeLinejoin="round"
                        >
                          <text
                            x={tx + tw / 2}
                            y={ty + th / 2 - (slot.copyIndex !== undefined ? 4.4 : 2.4)}
                            textAnchor="middle"
                            fontSize="5.4"
                            fontWeight="700"
                            fill={isWidest ? '#9E3E1C' : '#33312C'}
                            fontFamily="sans-serif"
                          >
                            Лист {slot.sheetIndex}
                            {isWidest ? ' ★' : ''}
                          </text>
                          {slot.copyIndex !== undefined && (
                            <text
                              x={tx + tw / 2}
                              y={ty + th / 2 + 0.8}
                              textAnchor="middle"
                              fontSize="3.8"
                              fontWeight="600"
                              fill={isWidest ? '#B4532A' : '#55524B'}
                              fontFamily="sans-serif"
                            >
                              экз. {slot.copyIndex}
                            </text>
                          )}
                          <text
                            x={tx + tw / 2}
                            y={ty + th / 2 + (slot.copyIndex !== undefined ? 5.9 : 4.2)}
                            textAnchor="middle"
                            fontSize="4.1"
                            fill="#625E55"
                            fontFamily="monospace"
                          >
                            {slot.trimWidthMm.toFixed(1)}×{slot.trimHeightMm.toFixed(0)} мм
                          </text>
                          {slot.rotated90 && (
                            <text
                              x={tx + tw / 2}
                              y={ty + th / 2 + (slot.copyIndex !== undefined ? 10.6 : 9.0)}
                              textAnchor="middle"
                              fontSize="3.4"
                              fill="#7D796F"
                              fontFamily="sans-serif"
                            >
                              поворот 90°
                            </text>
                          )}
                        </g>
                      );
                    })()}
                  </g>
                );
              })}

              {/* Optional ultra-light deduplicated seam lines inside shared-cut block */}
              {sharedInnerLines.length > 0 && (
                <g
                  stroke="#666666"
                  strokeWidth={Math.max(0.2, Math.min(0.32, effCut.cutLineWidthPt * 0.65))}
                  strokeDasharray={seamDashAttr}
                  strokeLinecap={seamPattern.lineCap}
                  opacity="0.65"
                >
                  {sharedInnerLines.map((seg, idx) => (
                    <line
                      key={idx}
                      x1={seg.x1Mm}
                      y1={seg.y1Mm}
                      x2={seg.x2Mm}
                      y2={seg.y2Mm}
                    />
                  ))}
                </g>
              )}

              {/* Extended cut guide lines reaching A4 printable boundary */}
              {extendedGuides.length > 0 && (
                <g
                  stroke="#3A3A3A"
                  strokeWidth={previewStrokeMm}
                  strokeDasharray={dashAttr}
                  strokeLinecap={linePattern.lineCap}
                  opacity="0.92"
                >
                  {extendedGuides.map((seg, idx) => (
                    <line
                      key={idx}
                      x1={seg.x1Mm}
                      y1={seg.y1Mm}
                      x2={seg.x2Mm}
                      y2={seg.y2Mm}
                    />
                  ))}
                </g>
              )}

              {/* Highlight non-printable band faintly on top when edge-as-cut mode is active */}
              {effCut.nupUsePrinterMarginsAsPageMargins && effCut.printerMarginMm > 0 && (
                <g pointerEvents="none">
                  <rect
                    x={effCut.printerMarginMm}
                    y={effCut.printerMarginMm}
                    width={availW}
                    height={availH}
                    fill="none"
                    stroke="#C85A32"
                    strokeWidth="0.45"
                    strokeDasharray="2.2 1.8"
                    opacity="0.7"
                  />
                  <rect
                    x="0.3"
                    y="0.3"
                    width={A4_LANDSCAPE_MM.width - 0.6}
                    height={A4_LANDSCAPE_MM.height - 0.6}
                    fill="none"
                    stroke="#B83A14"
                    strokeWidth="0.6"
                    opacity="0.7"
                  />
                </g>
              )}

              {/* Small orientation footer */}
              <text
                x={A4_LANDSCAPE_MM.width / 2}
                y={A4_LANDSCAPE_MM.height - 2.2}
                textAnchor="middle"
                fontSize="3.5"
                fill="#6C6A64"
                fontFamily="monospace"
              >
                A4 альбомный 297×210 мм ·{' '}
                {effCut.nupUsePrinterMarginsAsPageMargins
                  ? `край A4 = рез (непеч. ${effCut.printerMarginMm} мм)`
                  : `поле ${effCut.printerMarginMm} мм`}{' '}
                ·{' '}
                {isSharedCut
                  ? outerBleedMm > 0
                    ? `1 рез (вылет ${outerBleedMm} мм снаружи)`
                    : '1 рез (встык)'
                  : `зазор ${effCut.effectiveGapMm} мм`}{' '}
                ·{' '}
                {activeCornerMeta
                  ? `${activeCornerMeta.glyph}${effCut.anchorOffsetXMm || effCut.anchorOffsetYMm ? ` +${effCut.anchorOffsetXMm}/${effCut.anchorOffsetYMm} мм` : ''}`
                  : 'по центру'}{' '}
                · {previewSide === 'front' ? 'ЛИЦО' : 'ОБОРОТ (зеркало кор. края)'}
              </text>
            </svg>
          </div>

          {/* Readout Strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#5C5952] dark:text-[#A4A4B0]">
            <span>
              Остаток по ширине:{' '}
              <strong className="font-mono-tabular text-[#171717] dark:text-[#EDEDEA]">
                {plan.unusedHorizontalMm} мм
              </strong>
            </span>
            <span>
              Остаток по высоте:{' '}
              <strong className="font-mono-tabular text-[#171717] dark:text-[#EDEDEA]">
                {plan.unusedVerticalMm} мм
              </strong>
            </span>
            <span>
              Режим:{' '}
              <strong className="text-[#171717] dark:text-[#EDEDEA]">
                {plan.layoutMode === 'repeat-columns'
                  ? `${plan.rotated90 ? 'копии в ряд (90°)' : 'копии в столбец'} ×${plan.totalCopiesPrinted} — без лесенки`
                  : plan.stripMode
                    ? plan.hasAnyStepEdge
                      ? `1 ряд встык (шаг ${activeA4?.stepDeltaMm ?? 0} мм при 90°)`
                      : '1 ряд встык — без лесенки'
                    : `сетка ${plan.cols}×${plan.rows}`}
              </strong>
            </span>
            {plan.layoutMode === 'repeat-columns' && plan.spareCopies > 0 && (
              <span className="text-[#8F3B1B] dark:text-[#F09A7A]">
                Для ровной раскладки: {plan.totalCopiesPrinted} экз. ({plan.spareCopies} зап.)
              </span>
            )}
            {!plan.fitsInsideMargin && (
              <span className="inline-flex items-center gap-1 text-[#C43E2F] dark:text-[#F07163] font-medium">
                <AlertTriangle className="w-3.5 h-3.5" />
                Выходит за поля принтера — уменьшите размер или нажмите «Автоподгон»
              </span>
            )}
          </div>

          {isSharedCut && hasDarkOrFullBleed && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-[#C85A32]/30 bg-[#C85A32]/8 text-[11px] text-[#8F3B1B] dark:text-[#F09A7A]">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  В проекте есть цветные фоны или иллюстрации «в обрез». В режиме <strong>«Один рез»</strong> люфт принтера или ножа (0.5–1 мм) может оставить тонкую белую щель или край соседней страницы.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    nupCutMode: 'with-bleed',
                    nupGapMm: effCut.nupGapMm > 0 ? effCut.nupGapMm : 2,
                  })
                }
                className="shrink-0 px-2.5 py-1 rounded-md border border-[#C85A32] text-[#9E3E1C] dark:text-[#F09A7A] hover:bg-[#C85A32]/12 font-medium transition-colors cursor-pointer"
              >
                Переключить на рез с вылетом
              </button>
            </div>
          )}

          {!isSharedCut && effCut.effectiveGapMm === 0 && (bleedMm > 0 || hasDarkOrFullBleed) && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg border border-[#C85A32]/30 bg-[#C85A32]/8 text-[11px] text-[#8F3B1B] dark:text-[#F09A7A]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                При зазоре <strong>0 мм</strong> и цветных фонах / вылетах малейший люфт принтера или ножа (0.5–1 мм) может перенести полоску чужого цвета на соседний разворот. Для обложек «в обрез» безопаснее зазор 2–4 мм.
              </span>
            </div>
          )}
        </div>

        {/* Right: Controls */}
        <div className="space-y-4">
          {/* 1. Creep Model */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-[#2E2C28] dark:text-[#DCDCE2]">
                  Компенсация загиба (creep)
                </span>
                <ContextualHelpButton helpKey="creepMode" />
                {defaultsCtrl && (
                  <DefaultSettingControl
                    compact
                    label="Компенсация загиба"
                    currentValues={{
                      creepMode: effCut.creepMode,
                      creepPerSheetMm: settings.creepPerSheetMm,
                    }}
                    userValues={
                      defaultsCtrl.profile.global.creepMode !== undefined ||
                      defaultsCtrl.profile.global.creepPerSheetMm !== undefined
                        ? {
                            creepMode:
                              defaultsCtrl.profile.global.creepMode ??
                              FACTORY_BOOKLET_DEFAULTS.creepMode,
                            creepPerSheetMm:
                              defaultsCtrl.profile.global.creepPerSheetMm ??
                              FACTORY_BOOKLET_DEFAULTS.creepPerSheetMm,
                          }
                        : undefined
                    }
                    factoryValues={{
                      creepMode: FACTORY_BOOKLET_DEFAULTS.creepMode,
                      creepPerSheetMm: FACTORY_BOOKLET_DEFAULTS.creepPerSheetMm,
                    }}
                    hasUserDefault={
                      defaultsCtrl.profile.global.creepMode !== undefined ||
                      defaultsCtrl.profile.global.creepPerSheetMm !== undefined
                    }
                    onPinCurrent={() =>
                      defaultsCtrl.onPinGlobal(
                        {
                          creepMode: effCut.creepMode,
                          creepPerSheetMm: settings.creepPerSheetMm,
                        },
                        'Компенсация загиба'
                      )
                    }
                    onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                    onClearUserDefault={() =>
                      defaultsCtrl.onResetGlobal(
                        ['creepMode', 'creepPerSheetMm'],
                        'Компенсация загиба'
                      )
                    }
                  />
                )}
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5C5952] dark:text-[#A0A0AC] font-mono-tabular">
                <span>Сгиб/лист:</span>
                <input
                  type="number"
                  min={0}
                  max={CREEP_PER_SHEET_MAX_MM}
                  step={0.05}
                  value={settings.creepPerSheetMm}
                  onChange={(e) =>
                    onUpdateSettings({
                      creepPerSheetMm: Number(
                        clampNumber(parseFloat(e.target.value) || 0, 0, CREEP_PER_SHEET_MAX_MM).toFixed(2)
                      ),
                    })
                  }
                  className="w-16 px-1.5 py-0.5 rounded border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F] text-right"
                />
                <span>мм</span>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCreepModeChange('shift-content')}
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  effCut.creepMode === 'shift-content'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#272732]'
                }`}
              >
                <div className="text-xs font-semibold">Модель 1: сдвиг текста</div>
                <div className="text-[11px] text-[#6B6760] dark:text-[#9696A4] mt-0.5">
                  Равная ширина всех листов
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleCreepModeChange('trim-width')}
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  effCut.creepMode === 'trim-width'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#272732]'
                }`}
              >
                <div className="text-xs font-semibold">Модель 2: уже внутри</div>
                <div className="text-[11px] text-[#6B6760] dark:text-[#9696A4] mt-0.5">
                  Ровный обрез без гильотины
                </div>
              </button>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-[11px] font-medium text-[#5C5952] dark:text-[#A0A0AC]">
                  Раскладка на A4
                </span>
                {defaultsCtrl && (
                  <DefaultSettingControl
                    compact
                    label="Раскладка на A4"
                    currentValues={{
                      nupLayoutMode: effCut.layoutMode,
                      nupCopies: effCut.copies,
                    }}
                    userValues={
                      defaultsCtrl.profile.global.nupLayoutMode !== undefined ||
                      defaultsCtrl.profile.global.nupCopies !== undefined
                        ? {
                            nupLayoutMode:
                              defaultsCtrl.profile.global.nupLayoutMode ??
                              FACTORY_BOOKLET_DEFAULTS.nupLayoutMode,
                            nupCopies:
                              defaultsCtrl.profile.global.nupCopies ??
                              FACTORY_BOOKLET_DEFAULTS.nupCopies,
                          }
                        : undefined
                    }
                    factoryValues={{
                      nupLayoutMode: FACTORY_BOOKLET_DEFAULTS.nupLayoutMode,
                      nupCopies: FACTORY_BOOKLET_DEFAULTS.nupCopies,
                    }}
                    hasUserDefault={
                      defaultsCtrl.profile.global.nupLayoutMode !== undefined ||
                      defaultsCtrl.profile.global.nupCopies !== undefined
                    }
                    onPinCurrent={() =>
                      defaultsCtrl.onPinGlobal(
                        {
                          nupLayoutMode: effCut.layoutMode,
                          nupCopies: effCut.copies,
                        },
                        'Раскладка на A4'
                      )
                    }
                    onApplyValue={(patch) =>
                      onUpdateSettings({
                        ...(patch as Partial<BookletSettings>),
                        nupStripMode: patch.nupLayoutMode === 'strip',
                      })
                    }
                    onClearUserDefault={() =>
                      defaultsCtrl.onResetGlobal(
                        ['nupLayoutMode', 'nupCopies'],
                        'Раскладка на A4'
                      )
                    }
                  />
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Раскладка на A4">
                {(
                  [
                    {
                      id: 'repeat-columns' as const,
                      title: 'Копии в столбец',
                      sub: 'Тираж · 0 лесенок',
                    },
                    {
                      id: 'strip' as const,
                      title: '1 ряд встык',
                      sub: '1 экз. · без лесенки',
                    },
                    {
                      id: 'grid' as const,
                      title: 'Плотнее сеткой',
                      sub: '1 экз. · экономно',
                    },
                  ]
                ).map((item) => {
                  const active = effCut.layoutMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => handleLayoutModeChange(item.id)}
                      className={`px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#C85A32] bg-[#C85A32]/10'
                          : 'border-[#DDD9CE] dark:border-[#272732] hover:border-[#C5BFB2]'
                      }`}
                    >
                      <div className="text-[11px] font-semibold leading-tight text-[#171717] dark:text-[#EDEDEA]">
                        {item.title}
                      </div>
                      <div className="text-[9.5px] leading-tight text-[#6B6760] dark:text-[#9696A4] mt-0.5">
                        {item.sub}
                      </div>
                    </button>
                  );
                })}
              </div>

              {effCut.layoutMode === 'repeat-columns' && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[#E6E3DA] dark:border-[#25252E] bg-[#FAF9F6] dark:bg-[#17171D]">
                  <label
                    htmlFor="a4-repeat-copies"
                    className="text-[11px] font-medium text-[#3C3A35] dark:text-[#D4D4DC]"
                  >
                    Тираж (экз.)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[2, 3, 4, 6].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => onUpdateSettings({ nupCopies: preset })}
                        className={`px-2 py-0.5 text-[11px] font-mono-tabular rounded border cursor-pointer ${
                          effCut.copies === preset
                            ? 'border-[#C85A32] bg-[#C85A32] text-white font-medium'
                            : 'border-[#D4CFC2] dark:border-[#2E2E38] text-[#5C5952] dark:text-[#A4A4B0] hover:border-[#C85A32]'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                    <input
                      id="a4-repeat-copies"
                      type="number"
                      aria-label="Количество экземпляров тиража"
                      min={2}
                      max={50}
                      step={1}
                      value={effCut.copies}
                      onChange={(e) =>
                        onUpdateSettings({
                          nupCopies: Math.round(
                            clampNumber(parseInt(e.target.value, 10) || 2, 2, 50)
                          ),
                        })
                      }
                      className="w-12 h-7 px-1.5 text-xs font-mono-tabular text-right rounded border border-[#D4CFC2] dark:border-[#2E2E38] bg-white dark:bg-[#131317]"
                    />
                  </div>
                </div>
              )}

              <p className="text-[10.5px] leading-snug text-[#6B6760] dark:text-[#8E8E98]">
                {effCut.layoutMode === 'repeat-columns'
                  ? plan.rotated90
                    ? 'При повороте 90° (например, A7) одинаковые копии одного листа ставятся рядом — ровный рез по обеим осям.'
                    : 'Одинаковые копии каждого листа ложатся в свой столбец: ровный рез и по X, и по Y при полном заполнении A4.'
                  : effCut.layoutMode === 'strip'
                    ? effCut.creepMode === 'trim-width'
                      ? 'Пробный экземпляр в 1 ряд — без лесенки по высоте в Модели 2.'
                      : 'В Модели 1 все листы одинаковой ширины — обычная сетка тоже без лесенки.'
                    : effCut.creepMode === 'trim-width'
                      ? 'Максимум экономии для 1 экз., но между рядами возможен небольшой шаг.'
                      : 'Стандартная 2D-сетка: в Модели 1 без лесенки и с максимальным заполнением.'}
              </p>
            </div>
          </div>

          {/* 2. Resize Strategy (Font-Preserving) */}
          <div className="pt-3 border-t border-[#EAE6DC] dark:border-[#22222B] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E2C28] dark:text-[#DCDCE2]">
                <span>При изменении размера (без искажения шрифтов)</span>
                <ContextualHelpButton helpKey="resizeStrategy" />
              </span>
              {defaultsCtrl && (
                <DefaultSettingControl
                  compact
                  label="Стратегия изменения размера"
                  currentValues={{ resizeStrategy: strategy }}
                  userValues={
                    defaultsCtrl.profile.global.resizeStrategy !== undefined
                      ? { resizeStrategy: defaultsCtrl.profile.global.resizeStrategy }
                      : undefined
                  }
                  factoryValues={{ resizeStrategy: FACTORY_BOOKLET_DEFAULTS.resizeStrategy }}
                  hasUserDefault={defaultsCtrl.profile.global.resizeStrategy !== undefined}
                  onPinCurrent={() =>
                    defaultsCtrl.onPinGlobal(
                      { resizeStrategy: strategy },
                      'Стратегия изменения размера'
                    )
                  }
                  onApplyValue={(patch) => {
                    if (patch.resizeStrategy === 'pad-margins' || patch.resizeStrategy === 'reflow') {
                      setStrategy(patch.resizeStrategy);
                      onUpdateSettings({ resizeStrategy: patch.resizeStrategy });
                    }
                  }}
                  onClearUserDefault={() =>
                    defaultsCtrl.onResetGlobal(['resizeStrategy'], 'Стратегия изменения размера')
                  }
                />
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStrategy('pad-margins')}
                className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  strategy === 'pad-margins'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#272732]'
                }`}
              >
                <div className="text-xs font-semibold">Добавление полей</div>
                <div className="text-[10.5px] text-[#6B6760] dark:text-[#9696A4]">
                  Строки стихов не перетекут
                </div>
              </button>
              <button
                type="button"
                onClick={() => setStrategy('reflow')}
                className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  strategy === 'reflow'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#272732]'
                }`}
              >
                <div className="text-xs font-semibold">Перевёрстка</div>
                <div className="text-[10.5px] text-[#6B6760] dark:text-[#9696A4]">
                  Поля прежние, текст шире/выше
                </div>
              </button>
            </div>
          </div>

          {/* 3. Scale & Auto-Fit Controls */}
          <div className="pt-3 border-t border-[#EAE6DC] dark:border-[#22222B] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#2E2C28] dark:text-[#DCDCE2]">
                Масштаб разворотов под A4
              </span>
              <button
                type="button"
                onClick={() => handleAutoFit('uniform')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#C85A32] text-[#C85A32] dark:text-[#F08860] hover:bg-[#C85A32]/10 transition-colors cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Автоподгон</span>
              </button>
            </div>

            {/* Uniform Scale % */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                <span>Единый масштаб (X = Y)</span>
                <div className="flex items-center gap-1 font-mono-tabular">
                  <input
                    type="number"
                    aria-label="Единый масштаб (%)"
                    min={40}
                    max={260}
                    step={1}
                    value={uniformScalePct}
                    onChange={(e) => handleUniformScalePercent(parseFloat(e.target.value) || 100)}
                    className="w-16 px-1.5 py-0.5 rounded border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F] text-right"
                  />
                  <span>%</span>
                </div>
              </div>
              <input
                type="range"
                aria-label="Ползунок единого масштаба (%)"
                min={50}
                max={200}
                step={1}
                value={Math.min(200, Math.max(50, uniformScalePct))}
                onChange={(e) => handleUniformScalePercent(parseFloat(e.target.value))}
                className="w-full accent-[#C85A32]"
              />
            </div>

            {/* Independent X (Spread Width) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                <span className="inline-flex items-center gap-1">
                  <MoveHorizontal className="w-3 h-3" />
                  Ширина разворота (X)
                </span>
                <div className="flex items-center gap-1.5 font-mono-tabular">
                  <input
                    type="number"
                    aria-label="Ширина разворота (мм)"
                    min={45}
                    max={600}
                    step={0.5}
                    value={draftWidthMm}
                    onChange={(e) =>
                      setDraftWidthMm(
                        Number(clampNumber(parseFloat(e.target.value) || 45, 45, 600).toFixed(1))
                      )
                    }
                    className="w-16 px-1.5 py-0.5 rounded border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F] text-right"
                  />
                  <span>мм</span>
                  <button
                    type="button"
                    onClick={() => handleAutoFit('fit-x')}
                    className="px-1.5 py-0.5 rounded border border-[#D4CFC2] dark:border-[#2E2E38] hover:border-[#C85A32] text-[#171717] dark:text-[#EDEDEA] cursor-pointer"
                  >
                    Авто X
                  </button>
                </div>
              </div>
              <input
                type="range"
                aria-label="Ползунок ширины разворота (мм)"
                min={45}
                max={297}
                step={0.5}
                value={Math.min(297, Math.max(45, draftWidthMm))}
                onChange={(e) => setDraftWidthMm(Number(parseFloat(e.target.value).toFixed(1)))}
                className="w-full accent-[#C85A32]"
              />
            </div>

            {/* Independent Y (Height) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                <span className="inline-flex items-center gap-1">
                  <MoveVertical className="w-3 h-3" />
                  Высота полосы (Y)
                </span>
                <div className="flex items-center gap-1.5 font-mono-tabular">
                  <input
                    type="number"
                    aria-label="Высота полосы (мм)"
                    min={45}
                    max={600}
                    step={0.5}
                    value={draftHeightMm}
                    onChange={(e) =>
                      setDraftHeightMm(
                        Number(clampNumber(parseFloat(e.target.value) || 45, 45, 600).toFixed(1))
                      )
                    }
                    className="w-16 px-1.5 py-0.5 rounded border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F] text-right"
                  />
                  <span>мм</span>
                  <button
                    type="button"
                    onClick={() => handleAutoFit('fit-y')}
                    className="px-1.5 py-0.5 rounded border border-[#D4CFC2] dark:border-[#2E2E38] hover:border-[#C85A32] text-[#171717] dark:text-[#EDEDEA] cursor-pointer"
                  >
                    Авто Y
                  </button>
                </div>
              </div>
              <input
                type="range"
                aria-label="Ползунок высоты полосы (мм)"
                min={45}
                max={210}
                step={0.5}
                value={Math.min(210, Math.max(45, draftHeightMm))}
                onChange={(e) => setDraftHeightMm(Number(parseFloat(e.target.value).toFixed(1)))}
                className="w-full accent-[#C85A32]"
              />
            </div>

            {/* Apply / Reset Action Bar */}
            {(isDirty || appliedBanner) && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {isDirty ? (
                  <>
                    <span className="text-[11px] font-mono-tabular text-[#5C5952] dark:text-[#A4A4B0]">
                      {settings.sheetWidthMm}×{settings.sheetHeightMm} →{' '}
                      <strong className="text-[#C85A32] dark:text-[#F08860]">
                        {draftWidthMm}×{draftHeightMm} мм
                      </strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleResetDraft}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2C2C36] hover:border-[#B5B0A4] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Сброс</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyGeometry}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Применить к проекту</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#206656] dark:text-[#6AD0B8]">
                    <Check className="w-3.5 h-3.5" />
                    {appliedBanner}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 4. Cut Lines & Printer Margins */}
          <div className="pt-3 border-t border-[#EAE6DC] dark:border-[#22222B] space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2E2C28] dark:text-[#DCDCE2]">
              <Scissors className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Линии реза и поля принтера</span>
            </div>

            {/* Cut Mode: Shared Single Cut vs Double Cut with Bleed */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                <span className="inline-flex items-center gap-1.5">
                  <span>Резка стыков на A4</span>
                  <ContextualHelpButton helpKey="nupCutMode" />
                </span>
                {defaultsCtrl && (
                  <DefaultSettingControl
                    compact
                    label="Резка стыков на A4"
                    currentValues={{
                      nupCutMode: effCut.cutMode,
                      nupSharedCutInnerLine: effCut.sharedCutInnerLine,
                      nupSharedCutOuterBleed: effCut.sharedCutOuterBleed,
                      nupGapMm: effCut.nupGapMm,
                    }}
                    userValues={
                      defaultsCtrl.profile.global.nupCutMode !== undefined ||
                      defaultsCtrl.profile.global.nupSharedCutInnerLine !== undefined ||
                      defaultsCtrl.profile.global.nupSharedCutOuterBleed !== undefined ||
                      defaultsCtrl.profile.global.nupGapMm !== undefined
                        ? {
                            nupCutMode:
                              defaultsCtrl.profile.global.nupCutMode ??
                              FACTORY_BOOKLET_DEFAULTS.nupCutMode,
                            nupSharedCutInnerLine:
                              defaultsCtrl.profile.global.nupSharedCutInnerLine ??
                              FACTORY_BOOKLET_DEFAULTS.nupSharedCutInnerLine,
                            nupSharedCutOuterBleed:
                              defaultsCtrl.profile.global.nupSharedCutOuterBleed ??
                              FACTORY_BOOKLET_DEFAULTS.nupSharedCutOuterBleed,
                            nupGapMm:
                              defaultsCtrl.profile.global.nupGapMm ??
                              FACTORY_BOOKLET_DEFAULTS.nupGapMm,
                          }
                        : undefined
                    }
                    factoryValues={{
                      nupCutMode: FACTORY_BOOKLET_DEFAULTS.nupCutMode,
                      nupSharedCutInnerLine: FACTORY_BOOKLET_DEFAULTS.nupSharedCutInnerLine,
                      nupSharedCutOuterBleed: FACTORY_BOOKLET_DEFAULTS.nupSharedCutOuterBleed,
                      nupGapMm: FACTORY_BOOKLET_DEFAULTS.nupGapMm,
                    }}
                    hasUserDefault={
                      defaultsCtrl.profile.global.nupCutMode !== undefined ||
                      defaultsCtrl.profile.global.nupSharedCutInnerLine !== undefined ||
                      defaultsCtrl.profile.global.nupSharedCutOuterBleed !== undefined ||
                      defaultsCtrl.profile.global.nupGapMm !== undefined
                    }
                    onPinCurrent={() =>
                      defaultsCtrl.onPinGlobal(
                        {
                          nupCutMode: effCut.cutMode,
                          nupSharedCutInnerLine: effCut.sharedCutInnerLine,
                          nupSharedCutOuterBleed: effCut.sharedCutOuterBleed,
                          nupGapMm: effCut.nupGapMm,
                        },
                        'Резка стыков на A4'
                      )
                    }
                    onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                    onClearUserDefault={() =>
                      defaultsCtrl.onResetGlobal(
                        [
                          'nupCutMode',
                          'nupSharedCutInnerLine',
                          'nupSharedCutOuterBleed',
                          'nupGapMm',
                        ],
                        'Резка стыков на A4'
                      )
                    }
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    {
                      id: 'shared-cut' as A4CutMode,
                      title: 'Один рез (встык)',
                      desc: 'Без зазора и вылета',
                    },
                    {
                      id: 'with-bleed' as A4CutMode,
                      title: 'С вылетом',
                      desc: 'Двойной рез + зазор',
                    },
                  ] as const
                ).map((opt) => {
                  const active = effCut.cutMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ nupCutMode: opt.id })}
                      className={`text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#C85A32] bg-[#C85A32]/10 text-[#9E3E1C] dark:text-[#F09A7A]'
                          : 'border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F] text-[#5C5952] dark:text-[#A0A0AC] hover:border-[#B5B0A4]'
                      }`}
                    >
                      <div className="text-[11px] font-semibold leading-tight">{opt.title}</div>
                      <div className="text-[10px] opacity-80 leading-tight mt-0.5">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>

              {isSharedCut && (
                <div className="space-y-1.5 pt-0.5">
                  <label className="flex items-center gap-2 text-[11px] cursor-pointer text-[#4B4842] dark:text-[#C8C8D2] select-none">
                    <input
                      type="checkbox"
                      checked={effCut.sharedCutInnerLine}
                      onChange={(e) =>
                        onUpdateSettings({ nupSharedCutInnerLine: e.target.checked })
                      }
                      className="rounded border-[#C8C2B4] accent-[#C85A32]"
                    />
                    <span>Едва заметная линия по внутренним швам</span>
                  </label>
                  <label
                    className={`flex items-center gap-2 text-[11px] select-none ${
                      bleedMm <= 0
                        ? 'opacity-45 cursor-not-allowed text-[#7D796F]'
                        : 'cursor-pointer text-[#4B4842] dark:text-[#C8C8D2]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={effCut.sharedCutOuterBleed && bleedMm > 0}
                      disabled={bleedMm <= 0}
                      onChange={(e) =>
                        onUpdateSettings({ nupSharedCutOuterBleed: e.target.checked })
                      }
                      className="rounded border-[#C8C2B4] accent-[#C85A32]"
                    />
                    <span>
                      Оставлять вылет ({bleedMm} мм) по внешнему периметру блока
                    </span>
                  </label>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1 text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                <div className="flex items-center justify-between gap-1 leading-4">
                  <span className="inline-flex items-center gap-1">
                    <label htmlFor="a4-printer-margin-mm">
                      Поля принтера (мм)
                    </label>
                    <ContextualHelpButton helpKey="printerMarginMm" />
                  </span>
                  {defaultsCtrl && (
                    <DefaultSettingControl
                      compact
                      label="Поля принтера (A4)"
                      currentValues={{ printerMarginMm: effCut.printerMarginMm }}
                      userValues={
                        defaultsCtrl.profile.global.printerMarginMm !== undefined
                          ? { printerMarginMm: defaultsCtrl.profile.global.printerMarginMm }
                          : undefined
                      }
                      factoryValues={{ printerMarginMm: FACTORY_BOOKLET_DEFAULTS.printerMarginMm }}
                      hasUserDefault={defaultsCtrl.profile.global.printerMarginMm !== undefined}
                      onPinCurrent={() =>
                        defaultsCtrl.onPinGlobal(
                          { printerMarginMm: effCut.printerMarginMm },
                          'Поля принтера (A4)'
                        )
                      }
                      onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                      onClearUserDefault={() =>
                        defaultsCtrl.onResetGlobal(['printerMarginMm'], 'Поля принтера (A4)')
                      }
                    />
                  )}
                </div>
                <input
                  id="a4-printer-margin-mm"
                  type="number"
                  min={0}
                  max={25}
                  step={0.5}
                  value={effCut.printerMarginMm}
                  onChange={(e) =>
                    onUpdateSettings({
                      printerMarginMm: Number(
                        clampNumber(parseFloat(e.target.value) || 0, 0, 25).toFixed(1)
                      ),
                    })
                  }
                  className="w-full h-8 px-2 text-xs font-mono-tabular rounded-lg border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F]"
                />
              </div>

              <div
                className={`flex flex-col gap-1 text-[11px] text-[#5C5952] dark:text-[#A0A0AC] ${
                  isSharedCut ? 'opacity-50' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-1 leading-4">
                  <label htmlFor="a4-cut-gap-mm">Зазор (мм)</label>
                  {isSharedCut ? (
                    <span className="text-[10px] leading-4 text-[#7D796F]">Встык</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ nupGapMm: 0 })}
                      className="text-[10.5px] leading-4 text-[#C85A32] dark:text-[#F08860] hover:underline cursor-pointer"
                    >
                      Встык 0
                    </button>
                  )}
                </div>
                <input
                  id="a4-cut-gap-mm"
                  type="number"
                  min={0}
                  max={12}
                  step={0.5}
                  disabled={isSharedCut}
                  value={isSharedCut ? 0 : effCut.nupGapMm}
                  onChange={(e) =>
                    onUpdateSettings({
                      nupGapMm: Number(
                        clampNumber(parseFloat(e.target.value) || 0, 0, 12).toFixed(1)
                      ),
                    })
                  }
                  className="w-full h-8 px-2 text-xs font-mono-tabular rounded-lg border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F] disabled:cursor-not-allowed"
                />
              </div>
            </div>

            {/* Quick Printer Margin Chips + Calibration Test Sheet */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {PRINTER_MARGIN_PRESETS_MM.map((mm) => (
                  <button
                    key={mm}
                    type="button"
                    onClick={() => onUpdateSettings({ printerMarginMm: mm })}
                    className={`px-2 py-0.5 text-[11px] font-mono-tabular rounded border cursor-pointer transition-colors ${
                      Math.abs(effCut.printerMarginMm - mm) < 0.05
                        ? 'border-[#C85A32] bg-[#C85A32] text-white font-medium'
                        : 'border-[#D4CFC2] dark:border-[#2E2E38] text-[#5C5952] dark:text-[#A4A4B0] hover:border-[#C85A32]'
                    }`}
                  >
                    {mm}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={testingPrinterMargins}
                onClick={() => void handlePrintMarginTestSheet()}
                data-testid="printer-margin-test-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F] text-[#3C3A35] dark:text-[#D4D4DC] hover:border-[#C85A32] hover:text-[#C85A32] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Printer className="w-3 h-3" />
                <span>{testingPrinterMargins ? 'Подготовка…' : 'Тест полей принтера'}</span>
              </button>
            </div>
            {printerTestFeedback && (
              <p className="text-[10.5px] leading-snug text-[#206656] dark:text-[#6AD0B8]">
                {printerTestFeedback}
              </p>
            )}

            {/* Mode: Use printer unprintable margins as internal page margins (A4 edge = cut) */}
            <div className="p-2.5 rounded-lg border border-[#E2DFD5] dark:border-[#262630] bg-[#FAF9F6] dark:bg-[#17171D] space-y-2">
              <div className="flex items-start justify-between gap-2">
                <label className="flex items-start gap-2 text-[11px] cursor-pointer text-[#3C3A35] dark:text-[#DCDCE2] select-none flex-1">
                  <input
                    type="checkbox"
                    data-testid="edge-as-cut-toggle"
                    checked={effCut.nupUsePrinterMarginsAsPageMargins}
                    onChange={(e) =>
                      onUpdateSettings({
                        nupUsePrinterMarginsAsPageMargins: e.target.checked,
                      })
                    }
                    className="rounded border-[#C8C2B4] accent-[#C85A32] mt-0.5 shrink-0"
                  />
                  <span className="leading-snug">
                    <span className="inline-flex items-center gap-1.5 flex-wrap">
                      <strong>Поля принтера как поля страниц (край A4 = рез)</strong>
                      <ContextualHelpButton helpKey="edgeAsCut" />
                    </span>
                    <span className="block text-[10px] text-[#6B6760] dark:text-[#9696A4] mt-0.5">
                      Блок встаёт вплотную к краю листа A4. Внешний срез заменяет заводской край бумаги — резать нужно только внутренние линии.
                    </span>
                  </span>
                </label>
                {defaultsCtrl && (
                  <DefaultSettingControl
                    compact
                    label="Край A4 = рез"
                    currentValues={{
                      nupUsePrinterMarginsAsPageMargins: effCut.nupUsePrinterMarginsAsPageMargins,
                    }}
                    userValues={
                      defaultsCtrl.profile.global.nupUsePrinterMarginsAsPageMargins !== undefined
                        ? {
                            nupUsePrinterMarginsAsPageMargins:
                              defaultsCtrl.profile.global.nupUsePrinterMarginsAsPageMargins,
                          }
                        : undefined
                    }
                    factoryValues={{
                      nupUsePrinterMarginsAsPageMargins:
                        FACTORY_BOOKLET_DEFAULTS.nupUsePrinterMarginsAsPageMargins,
                    }}
                    hasUserDefault={
                      defaultsCtrl.profile.global.nupUsePrinterMarginsAsPageMargins !== undefined
                    }
                    onPinCurrent={() =>
                      defaultsCtrl.onPinGlobal(
                        {
                          nupUsePrinterMarginsAsPageMargins:
                            effCut.nupUsePrinterMarginsAsPageMargins,
                        },
                        'Край A4 = рез'
                      )
                    }
                    onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                    onClearUserDefault={() =>
                      defaultsCtrl.onResetGlobal(
                        ['nupUsePrinterMarginsAsPageMargins'],
                        'Край A4 = рез'
                      )
                    }
                  />
                )}
              </div>

              {effCut.nupUsePrinterMarginsAsPageMargins && edgeSafety && (
                <div className="space-y-1.5 pt-1 border-t border-[#E6E3DA] dark:border-[#25252E]">
                  {edgeSafety.hasIssues ? (
                    <>
                      <div className="space-y-1">
                        {edgeSafety.issues.slice(0, 4).map((iss) => (
                          <div
                            key={iss.id}
                            className="flex items-start gap-1.5 text-[10.5px] leading-snug text-[#8F3B1B] dark:text-[#F09A7A]"
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{iss.message}</span>
                          </div>
                        ))}
                        {edgeSafety.issues.length > 4 && (
                          <div className="text-[10px] text-[#7D796F]">
                            И ещё замечаний: {edgeSafety.issues.length - 4}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyRecommendedMargins}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#C85A32] bg-[#C85A32]/10 text-[#9E3E1C] dark:text-[#F09A7A] hover:bg-[#C85A32]/18 transition-colors cursor-pointer ${
                          getEdgeAsCutHintTarget(
                            effCut.nupUsePrinterMarginsAsPageMargins,
                            edgeSafety.hasIssues,
                            guidedHintsEnabled
                          )
                            ? 'strofa-guide-pulse'
                            : ''
                        }`}
                      >
                        <Check className="w-3 h-3" />
                        <span>
                          Подтянуть поля до принтера (верх {edgeSafety.recommendedMarginsMm.top} · низ{' '}
                          {edgeSafety.recommendedMarginsMm.bottom} · внеш.{' '}
                          {edgeSafety.recommendedMarginsMm.outer} мм)
                        </span>
                      </button>
                    </>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[10.5px] text-[#206656] dark:text-[#6AD0B8]">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Безопасно: текст, колонтитулы и декор не попадают в непечатаемую кромку ({effCut.printerMarginMm} мм).
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_104px] gap-2.5">
              <div className="flex flex-col gap-1 text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                <div className="flex items-center justify-between gap-1 leading-4">
                  <label htmlFor="a4-cut-line-style">
                    Тип линии реза
                  </label>
                  {defaultsCtrl && (
                    <DefaultSettingControl
                      compact
                      label="Линии реза"
                      currentValues={{
                        cutLineStyle: effCut.cutLineStyle,
                        cutLineWidthPt: effCut.cutLineWidthPt,
                        cutLineGapPt: effCut.cutLineGapPt,
                      }}
                      userValues={
                        defaultsCtrl.profile.global.cutLineStyle !== undefined ||
                        defaultsCtrl.profile.global.cutLineWidthPt !== undefined ||
                        defaultsCtrl.profile.global.cutLineGapPt !== undefined
                          ? {
                              cutLineStyle:
                                defaultsCtrl.profile.global.cutLineStyle ??
                                FACTORY_BOOKLET_DEFAULTS.cutLineStyle,
                              cutLineWidthPt:
                                defaultsCtrl.profile.global.cutLineWidthPt ??
                                FACTORY_BOOKLET_DEFAULTS.cutLineWidthPt,
                              cutLineGapPt:
                                defaultsCtrl.profile.global.cutLineGapPt ??
                                FACTORY_BOOKLET_DEFAULTS.cutLineGapPt,
                            }
                          : undefined
                      }
                      factoryValues={{
                        cutLineStyle: FACTORY_BOOKLET_DEFAULTS.cutLineStyle,
                        cutLineWidthPt: FACTORY_BOOKLET_DEFAULTS.cutLineWidthPt,
                        cutLineGapPt: FACTORY_BOOKLET_DEFAULTS.cutLineGapPt,
                      }}
                      hasUserDefault={
                        defaultsCtrl.profile.global.cutLineStyle !== undefined ||
                        defaultsCtrl.profile.global.cutLineWidthPt !== undefined ||
                        defaultsCtrl.profile.global.cutLineGapPt !== undefined
                      }
                      onPinCurrent={() =>
                        defaultsCtrl.onPinGlobal(
                          {
                            cutLineStyle: effCut.cutLineStyle,
                            cutLineWidthPt: effCut.cutLineWidthPt,
                            cutLineGapPt: effCut.cutLineGapPt,
                          },
                          'Линии реза'
                        )
                      }
                      onApplyValue={(patch) =>
                        onUpdateSettings({
                          ...(patch as Partial<BookletSettings>),
                          cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
                        })
                      }
                      onClearUserDefault={() =>
                        defaultsCtrl.onResetGlobal(
                          ['cutLineStyle', 'cutLineWidthPt', 'cutLineGapPt'],
                          'Линии реза'
                        )
                      }
                    />
                  )}
                </div>
                <select
                  id="a4-cut-line-style"
                  value={effCut.cutLineStyle}
                  onChange={(e) => {
                    const nextStyle = e.target.value as CutLineStyle;
                    onUpdateSettings({
                      cutLineStyle: nextStyle,
                      cutLineWidthPt: getDefaultCutLineWidthPt(nextStyle),
                      cutLineGapPt: getDefaultCutLineGapPt(nextStyle),
                      cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
                    });
                  }}
                  className="w-full h-8 px-2 text-xs rounded-lg border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F]"
                >
                  {CUT_LINE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1 text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                <label htmlFor="a4-cut-line-width" className="leading-4">
                  Толщина (pt)
                </label>
                <input
                  id="a4-cut-line-width"
                  type="number"
                  min={0.1}
                  max={1.2}
                  step={0.05}
                  value={effCut.cutLineWidthPt}
                  onChange={(e) =>
                    onUpdateSettings({
                      cutLineWidthPt: Number(
                        clampNumber(parseFloat(e.target.value) || 0.45, 0.1, 1.2).toFixed(2)
                      ),
                      cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
                    })
                  }
                  className="w-full h-8 px-2 text-xs font-mono-tabular rounded-lg border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F]"
                />
              </div>
            </div>

            {/* Live Cut-Line Pattern Swatch + Frequency/Gap Slider */}
            {effCut.cutLineStyle !== 'none' && (
              <div className="space-y-2 p-2.5 rounded-lg border border-[#E6E3DA] dark:border-[#25252E] bg-[#FAF9F6] dark:bg-[#17171D]">
                <svg
                  viewBox="0 0 220 14"
                  className="w-full h-3.5 block"
                  aria-label="Образец линии реза"
                >
                  {effCut.cutLineStyle === 'corner-ticks' ? (
                    <g stroke="#2F2D29" strokeWidth={Math.max(0.8, effCut.cutLineWidthPt * 2.2)} className="dark:stroke-[#EAEAE6]">
                      <line x1="6" y1="7" x2="26" y2="7" />
                      <line x1="16" y1="1" x2="16" y2="13" />
                      <line x1="194" y1="7" x2="214" y2="7" />
                      <line x1="204" y1="1" x2="204" y2="13" />
                    </g>
                  ) : (
                    <line
                      x1="4"
                      y1="7"
                      x2="216"
                      y2="7"
                      stroke="#2F2D29"
                      className="dark:stroke-[#EAEAE6]"
                      strokeWidth={Math.max(0.9, effCut.cutLineWidthPt * 2.4)}
                      strokeLinecap={linePattern.lineCap}
                      strokeDasharray={
                        linePattern.dashArray
                          ? linePattern.dashArray.map((n) => (n * 2.4).toFixed(2)).join(' ')
                          : undefined
                      }
                    />
                  )}
                </svg>

                {canAdjustGap && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                      <span className="inline-flex items-center gap-1">
                        <label htmlFor="a4-cut-line-gap">
                          {effCut.cutLineStyle === 'dotted'
                            ? 'Расстояние между точками (частота)'
                            : 'Расстояние между штрихами'}
                        </label>
                        <ContextualHelpButton helpKey="cutLineGapPt" />
                      </span>
                      <span className="font-mono-tabular font-medium text-[#171717] dark:text-[#EDEDEA]">
                        {effCut.cutLineGapPt.toFixed(1)} pt
                      </span>
                    </div>
                    <input
                      id="a4-cut-line-gap"
                      type="range"
                      min={0.4}
                      max={8}
                      step={0.1}
                      value={effCut.cutLineGapPt}
                      onChange={(e) =>
                        onUpdateSettings({
                          cutLineGapPt: Number(
                            clampNumber(parseFloat(e.target.value) || 0.9, 0.4, 8).toFixed(2)
                          ),
                          cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
                        })
                      }
                      className="w-full accent-[#C85A32]"
                    />
                  </div>
                )}

                {/* Saved Custom Cut-Line Presets */}
                <div className="pt-2 border-t border-[#E6E3DA] dark:border-[#262630] space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={presetNameInput}
                      onChange={(e) => setPresetNameInput(e.target.value)}
                      placeholder="Название линии (напр. Плотные точки)…"
                      aria-label="Название пресета линии реза"
                      maxLength={60}
                      className="flex-1 min-w-0 h-7 px-2 text-[11px] rounded border border-[#D4CFC2] dark:border-[#2E2E38] bg-white dark:bg-[#131317] outline-none focus:border-[#C85A32]"
                    />
                    <button
                      type="button"
                      disabled={!presetNameInput.trim()}
                      onClick={handleSaveCutPreset}
                      className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium rounded border border-[#C85A32] text-[#C85A32] dark:text-[#F08860] hover:bg-[#C85A32]/10 disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <Bookmark className="w-3 h-3" />
                      <span>Сохранить</span>
                    </button>
                  </div>
                  <label className="flex items-center gap-1.5 text-[10.5px] text-[#5C5952] dark:text-[#A0A0AC] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={presetSaveAsDefault}
                      onChange={(e) => setPresetSaveAsDefault(e.target.checked)}
                      className="rounded border-[#C8C2B4] accent-[#C85A32]"
                    />
                    <span>По умолчанию для новых проектов</span>
                  </label>

                  {cutPresets.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {cutPresets.map((preset) => (
                        <div
                          key={preset.id}
                          className="flex items-center justify-between gap-1.5 px-2 py-1 rounded border border-[#DDD9CE] dark:border-[#2A2A34] bg-white dark:bg-[#131317] text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => handleApplyCutPreset(preset)}
                            className="flex-1 min-w-0 text-left truncate hover:text-[#C85A32] transition-colors cursor-pointer"
                            title={`${preset.style} · ${preset.widthPt} pt · шаг ${preset.gapPt} pt`}
                          >
                            <span className="font-medium">{preset.name}</span>
                            <span className="ml-1.5 text-[10px] font-mono-tabular text-[#7D796F]">
                              {preset.widthPt}pt / {preset.gapPt}pt
                            </span>
                          </button>
                          <button
                            type="button"
                            title={
                              preset.isDefault
                                ? 'Используется по умолчанию (нажмите, чтобы снять)'
                                : 'Сделать линией по умолчанию'
                            }
                            aria-label={`По умолчанию: ${preset.name}`}
                            onClick={() =>
                              setCutPresets(
                                setDefaultCutLinePreset(preset.isDefault ? null : preset.id)
                              )
                            }
                            className={`p-1 rounded cursor-pointer transition-colors ${
                              preset.isDefault
                                ? 'text-[#C85A32]'
                                : 'text-[#8C877E] hover:text-[#C85A32]'
                            }`}
                          >
                            <Star
                              className="w-3 h-3"
                              fill={preset.isDefault ? 'currentColor' : 'none'}
                            />
                          </button>
                          <button
                            type="button"
                            aria-label={`Удалить пресет ${preset.name}`}
                            onClick={() => setCutPresets(deleteCutLinePreset(preset.id))}
                            className="p-1 rounded text-[#8C877E] hover:text-[#C43E2F] cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <label
                className={`flex items-center gap-2 text-[11px] select-none flex-1 ${
                  effCut.cutLineStyle === 'none'
                    ? 'opacity-45 cursor-not-allowed text-[#7D796F]'
                    : 'cursor-pointer text-[#4B4842] dark:text-[#C8C8D2]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={effCut.cutLinesExtendToMargin}
                  disabled={effCut.cutLineStyle === 'none'}
                  onChange={(e) =>
                    onUpdateSettings({ cutLinesExtendToMargin: e.target.checked })
                  }
                  className="rounded border-[#C8C2B4] accent-[#C85A32]"
                />
                <span>Направляющие реза до границ области печати</span>
              </label>
              {defaultsCtrl && (
                <DefaultSettingControl
                  compact
                  label="Направляющие до полей печати"
                  currentValues={{ cutLinesExtendToMargin: effCut.cutLinesExtendToMargin }}
                  userValues={
                    defaultsCtrl.profile.global.cutLinesExtendToMargin !== undefined
                      ? {
                          cutLinesExtendToMargin:
                            defaultsCtrl.profile.global.cutLinesExtendToMargin,
                        }
                      : undefined
                  }
                  factoryValues={{
                    cutLinesExtendToMargin: FACTORY_BOOKLET_DEFAULTS.cutLinesExtendToMargin,
                  }}
                  hasUserDefault={defaultsCtrl.profile.global.cutLinesExtendToMargin !== undefined}
                  onPinCurrent={() =>
                    defaultsCtrl.onPinGlobal(
                      { cutLinesExtendToMargin: effCut.cutLinesExtendToMargin },
                      'Направляющие до полей печати'
                    )
                  }
                  onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                  onClearUserDefault={() =>
                    defaultsCtrl.onResetGlobal(
                      ['cutLinesExtendToMargin'],
                      'Направляющие до полей печати'
                    )
                  }
                />
              )}
            </div>

            {/* Position on A4 (Center vs Corner Anchor) */}
            <div className="pt-2.5 border-t border-[#EAE6DC]/80 dark:border-[#22222B] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-[#2E2C28] dark:text-[#DCDCE2]">
                    Позиция на A4
                  </span>
                  {defaultsCtrl && (
                    <DefaultSettingControl
                      compact
                      label="Позиция на A4"
                      currentValues={{
                        nupAnchor: effCut.anchor,
                        nupAnchorOffsetXMm: effCut.anchorOffsetXMm,
                        nupAnchorOffsetYMm: effCut.anchorOffsetYMm,
                      }}
                      userValues={
                        defaultsCtrl.profile.global.nupAnchor !== undefined ||
                        defaultsCtrl.profile.global.nupAnchorOffsetXMm !== undefined ||
                        defaultsCtrl.profile.global.nupAnchorOffsetYMm !== undefined
                          ? {
                              nupAnchor:
                                defaultsCtrl.profile.global.nupAnchor ??
                                FACTORY_BOOKLET_DEFAULTS.nupAnchor,
                              nupAnchorOffsetXMm:
                                defaultsCtrl.profile.global.nupAnchorOffsetXMm ??
                                FACTORY_BOOKLET_DEFAULTS.nupAnchorOffsetXMm,
                              nupAnchorOffsetYMm:
                                defaultsCtrl.profile.global.nupAnchorOffsetYMm ??
                                FACTORY_BOOKLET_DEFAULTS.nupAnchorOffsetYMm,
                            }
                          : undefined
                      }
                      factoryValues={{
                        nupAnchor: FACTORY_BOOKLET_DEFAULTS.nupAnchor,
                        nupAnchorOffsetXMm: FACTORY_BOOKLET_DEFAULTS.nupAnchorOffsetXMm,
                        nupAnchorOffsetYMm: FACTORY_BOOKLET_DEFAULTS.nupAnchorOffsetYMm,
                      }}
                      hasUserDefault={
                        defaultsCtrl.profile.global.nupAnchor !== undefined ||
                        defaultsCtrl.profile.global.nupAnchorOffsetXMm !== undefined ||
                        defaultsCtrl.profile.global.nupAnchorOffsetYMm !== undefined
                      }
                      onPinCurrent={() =>
                        defaultsCtrl.onPinGlobal(
                          {
                            nupAnchor: effCut.anchor,
                            nupAnchorOffsetXMm: effCut.anchorOffsetXMm,
                            nupAnchorOffsetYMm: effCut.anchorOffsetYMm,
                          },
                          'Позиция на A4'
                        )
                      }
                      onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                      onClearUserDefault={() =>
                        defaultsCtrl.onResetGlobal(
                          ['nupAnchor', 'nupAnchorOffsetXMm', 'nupAnchorOffsetYMm'],
                          'Позиция на A4'
                        )
                      }
                    />
                  )}
                </div>
                <div className="inline-flex rounded-md border border-[#D4CFC2] dark:border-[#2E2E38] overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ nupAnchor: 'center' })}
                    className={`px-2.5 py-1 transition-colors cursor-pointer ${
                      effCut.anchor === 'center'
                        ? 'bg-[#C85A32] text-white font-medium'
                        : 'bg-[#FAF9F6] dark:bg-[#18181F] text-[#5C5952] dark:text-[#A0A0AC] hover:text-[#171717] dark:hover:text-[#EDEDEA]'
                    }`}
                  >
                    По центру
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        nupAnchor:
                          effCut.anchor === 'center' ? 'bottom-left' : effCut.anchor,
                      })
                    }
                    className={`px-2.5 py-1 border-l border-[#D4CFC2] dark:border-[#2E2E38] transition-colors cursor-pointer ${
                      effCut.anchor !== 'center'
                        ? 'bg-[#C85A32] text-white font-medium'
                        : 'bg-[#FAF9F6] dark:bg-[#18181F] text-[#5C5952] dark:text-[#A0A0AC] hover:text-[#171717] dark:hover:text-[#EDEDEA]'
                    }`}
                  >
                    К углу
                  </button>
                </div>
              </div>

              {effCut.anchor !== 'center' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {A4_CORNER_OPTIONS.map((corner) => {
                      const active = effCut.anchor === corner.id;
                      return (
                        <button
                          key={corner.id}
                          type="button"
                          onClick={() => onUpdateSettings({ nupAnchor: corner.id })}
                          className={`flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'border-[#C85A32] bg-[#C85A32]/10 text-[#9E3E1C] dark:text-[#F09A7A] font-medium'
                              : 'border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F] text-[#5C5952] dark:text-[#A0A0AC] hover:border-[#B5B0A4]'
                          }`}
                        >
                          <span aria-hidden="true">{corner.glyph}</span>
                          <span>{corner.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="flex flex-col gap-1 text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                      <label htmlFor="a4-anchor-offset-x" className="leading-4">
                        Отступ X (мм)
                      </label>
                      <input
                        id="a4-anchor-offset-x"
                        type="number"
                        min={0}
                        max={200}
                        step={0.5}
                        value={effCut.anchorOffsetXMm}
                        onChange={(e) =>
                          onUpdateSettings({
                            nupAnchorOffsetXMm: Number(
                              clampNumber(parseFloat(e.target.value) || 0, 0, 200).toFixed(1)
                            ),
                          })
                        }
                        className="w-full h-8 px-2 text-xs font-mono-tabular rounded-lg border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F]"
                      />
                    </div>

                    <div className="flex flex-col gap-1 text-[11px] text-[#5C5952] dark:text-[#A0A0AC]">
                      <label htmlFor="a4-anchor-offset-y" className="leading-4">
                        Отступ Y (мм)
                      </label>
                      <input
                        id="a4-anchor-offset-y"
                        type="number"
                        min={0}
                        max={150}
                        step={0.5}
                        value={effCut.anchorOffsetYMm}
                        onChange={(e) =>
                          onUpdateSettings({
                            nupAnchorOffsetYMm: Number(
                              clampNumber(parseFloat(e.target.value) || 0, 0, 150).toFixed(1)
                            ),
                          })
                        }
                        className="w-full h-8 px-2 text-xs font-mono-tabular rounded-lg border border-[#D4CFC2] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#18181F]"
                      />
                    </div>
                  </div>

                  {activeCornerMeta && (
                    <p className="text-[10.5px] leading-4 text-[#6B6760] dark:text-[#9A9AA6]">
                      Оборот (кор. край): {activeCornerMeta.mirrorText} — совмещение лицо/оборот сохраняется.
                    </p>
                  )}

                  {effCut.printerMarginMm < 5 && (
                    <div className="flex items-start gap-1.5 p-2 rounded-lg border border-[#C85A32]/30 bg-[#C85A32]/8 text-[10.5px] leading-4 text-[#8F3B1B] dark:text-[#F09A7A]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        При полях меньше 5 мм домашние принтеры могут обрезать край блока из-за асимметричных механических полей.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
