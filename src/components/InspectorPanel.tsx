import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ImagePlus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Type,
} from 'lucide-react';
import {
  FONT_PAIRS,
  PAPER_TINTS,
  type BookletSettings,
  type ChapbookPage,
  type IllustrationPlacement,
  type PageIllustration,
  type PageKind,
  type PageOrnament,
  type PageStyleOverrides,
  type TextAlign,
  type VerticalAlign,
} from '../types/chapbook';
import { clampNumber, resolvePageMargins, resolvePageStyle } from '../utils/imposition';
import { computeIllustrationDpi } from '../utils/preflight';
import {
  FormatAndVolumeControls,
  MarginsBleedControls,
} from './PrintLayoutFields';
import {
  DefaultSettingControl,
  type UserDefaultsController,
} from './DefaultSettingControl';
import { FontPicker } from './FontPicker';
import {
  FACTORY_BOOKLET_DEFAULTS,
  getFactorySettingsForFormat,
} from '../utils/userDefaults';
import { ContextualHelpButton } from './ContextualHelpButton';

interface InspectorPanelProps {
  projectTitle: string;
  projectAuthor: string;
  settings: BookletSettings;
  activePage: ChapbookPage;
  onUpdateProjectMeta: (patch: { title?: string; author?: string }) => void;
  onUpdateSettings: (patch: Partial<BookletSettings>) => void;
  onChangeSheetCount: (newSheetCount: number) => void;
  onUpdatePage: (pageNumber: number, patch: Partial<ChapbookPage>) => void;
  onResetPageStyle: (pageNumber: number) => void;
  onPreviewFont?: (preview: { scope: 'page' | 'global'; fontId: string } | null) => void;
  defaultsCtrl?: UserDefaultsController;
}

const PAGE_KINDS: Array<{ id: PageKind; label: string }> = [
  { id: 'poem', label: 'Стих' },
  { id: 'cover', label: 'Обложка' },
  { id: 'title', label: 'Титул' },
  { id: 'epigraph', label: 'Эпиграф' },
  { id: 'colophon', label: 'Выходные' },
  { id: 'blank', label: 'Пустая' },
];

const ORNAMENTS: Array<{ id: PageOrnament; label: string }> = [
  { id: 'none', label: 'Нет' },
  { id: 'asterism', label: '⁂ Астеризм' },
  { id: 'fleuron', label: '❦ Флерон' },
  { id: 'rule', label: '— Линия' },
  { id: 'diamond', label: '◆ Ромб' },
  { id: 'frame', label: '▯ Рамка' },
];

const ILLUSTRATION_PLACEMENTS: Array<{ id: IllustrationPlacement; label: string }> = [
  { id: 'top', label: 'Сверху' },
  { id: 'bottom', label: 'Снизу' },
  { id: 'background', label: 'Фон' },
  { id: 'full-bleed', label: 'Навылет' },
];

const INK_SWATCHES = ['#1D1B18', '#111827', '#3F2E26', '#253237', '#5C2C1D', '#EAE6DC'];
const ACCENT_SWATCHES = ['#B4532A', '#8B3A2B', '#2F5D50', '#334E7B', '#7C5E3C', '#52525B'];

async function readAndOptimizeIllustration(file: File): Promise<PageIllustration> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Формат изображения не поддерживается браузером.'));
    el.src = rawDataUrl;
  });

  const origW = Math.max(16, img.naturalWidth || img.width || 600);
  const origH = Math.max(16, img.naturalHeight || img.height || 600);

  // Preserve small crisp files (including small transparent PNGs/SVGs) verbatim
  if (rawDataUrl.length <= 195_000 && (file.type === 'image/png' || file.type === 'image/jpeg')) {
    return {
      dataUrl: rawDataUrl,
      naturalWidth: origW,
      naturalHeight: origH,
      placement: 'top',
      scalePercent: 68,
      opacity: 1,
    };
  }

  // Normalize large images/WebP/SVG into a print-sharp JPEG/PNG that stays within cloud & localStorage budgets
  const attemptEncode = (maxDim: number, quality: number, asPng: boolean) => {
    const scale = Math.min(1, maxDim / Math.max(origW, origH));
    const w = Math.max(16, Math.round(origW * scale));
    const h = Math.max(16, Math.round(origH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (!asPng) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.drawImage(img, 0, 0, w, h);
    }
    const encoded = asPng
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', quality);
    return { dataUrl: encoded, width: w, height: h };
  };

  // Try transparent PNG first if source is PNG/SVG and fits comfortably
  if (file.type === 'image/png' || file.type === 'image/svg+xml') {
    const pngTry = attemptEncode(1400, 0.9, true);
    if (pngTry.dataUrl.length <= 200_000) {
      return {
        dataUrl: pngTry.dataUrl,
        naturalWidth: pngTry.width,
        naturalHeight: pngTry.height,
        placement: 'top',
        scalePercent: 68,
        opacity: 1,
      };
    }
  }

  let best = attemptEncode(1600, 0.86, false);
  if (best.dataUrl.length > 205_000) {
    best = attemptEncode(1350, 0.8, false);
  }
  if (best.dataUrl.length > 205_000) {
    best = attemptEncode(1100, 0.74, false);
  }

  return {
    dataUrl: best.dataUrl,
    naturalWidth: best.width,
    naturalHeight: best.height,
    placement: 'top',
    scalePercent: 68,
    opacity: 1,
  };
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  projectTitle,
  projectAuthor,
  settings,
  activePage,
  onUpdateProjectMeta,
  onUpdateSettings,
  onChangeSheetCount,
  onUpdatePage,
  onResetPageStyle,
  onPreviewFont,
  defaultsCtrl,
}) => {
  const [tab, setTab] = useState<'page' | 'global'>('page');
  const [imgError, setImgError] = useState<string | null>(null);
  const [imgBusy, setImgBusy] = useState(false);
  const illustrationInputRef = useRef<HTMLInputElement | null>(null);

  const resolved = resolvePageStyle(activePage, settings);
  const pageMargins = resolvePageMargins(activePage, settings);
  const illustrationDpi = activePage.illustration
    ? computeIllustrationDpi(activePage.illustration, settings, activePage)
    : null;

  const updateStyle = (patch: Partial<PageStyleOverrides>) => {
    onUpdatePage(activePage.pageNumber, {
      style: { ...activePage.style, ...patch },
    });
  };

  type MarginOverrideKey = 'marginTopMm' | 'marginBottomMm' | 'marginInnerMm' | 'marginOuterMm';

  const resetMarginKeys = (keys: MarginOverrideKey[]) => {
    const next: PageStyleOverrides = { ...activePage.style };
    for (const k of keys) {
      delete next[k];
    }
    onUpdatePage(activePage.pageNumber, { style: next });
  };

  const updateIllustration = (patch: Partial<PageIllustration>) => {
    if (!activePage.illustration) return;
    onUpdatePage(activePage.pageNumber, {
      illustration: { ...activePage.illustration, ...patch },
    });
  };

  const handleIllustrationUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImgBusy(true);
    setImgError(null);
    try {
      const nextImg = await readAndOptimizeIllustration(file);
      // On covers, full-bleed or background looks great by default if portrait; otherwise top vignette
      if (activePage.kind === 'cover') {
        nextImg.placement = 'background';
        nextImg.opacity = 0.25;
      }
      onUpdatePage(activePage.pageNumber, { illustration: nextImg });
    } catch (err) {
      setImgError(err instanceof Error ? err.message : 'Не удалось загрузить изображение.');
    } finally {
      setImgBusy(false);
    }
  };

  return (
    <aside className="w-full lg:w-[320px] xl:w-[340px] shrink-0 h-full flex flex-col border-l border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#121216] overflow-hidden">
      {/* Mode Switch Tabs */}
      <div className="p-3 border-b border-[#DDD9CE] dark:border-[#222228]">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#ECEAE3] dark:bg-[#1B1B21]">
          <button
            type="button"
            onClick={() => setTab('page')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'page'
                ? 'bg-white dark:bg-[#2A2A33] text-[#171717] dark:text-white shadow-xs'
                : 'text-[#625E57] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>Стр. {activePage.pageNumber}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('global')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'global'
                ? 'bg-white dark:bg-[#2A2A33] text-[#171717] dark:text-white shadow-xs'
                : 'text-[#625E57] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Макет и печать</span>
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {tab === 'page' ? (
          <>
            {/* Page Kind */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                  Тип полосы
                </h2>
                <button
                  type="button"
                  onClick={() => onResetPageStyle(activePage.pageNumber)}
                  title="Сбросить индивидуальные стили страницы к общим"
                  className="inline-flex items-center gap-1 text-[11px] text-[#6B6760] dark:text-[#8E8E98] hover:text-[#C85A32] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>К общим</span>
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {PAGE_KINDS.map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => onUpdatePage(activePage.pageNumber, { kind: k.id })}
                    className={`py-1.5 px-2 text-xs rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      activePage.kind === k.id
                        ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#C85A32] dark:text-[#F08860] font-medium'
                        : 'border-[#DDD9CE] dark:border-[#27272E] text-[#4A4741] dark:text-[#B4B4BE] hover:border-[#B5B0A4] dark:hover:border-[#3A3A44]'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Per-Page Margins (overrides protect page from global margin changes until reset) */}
            <section className="space-y-2.5 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                  <span>Поля этой страницы (мм)</span>
                  <ContextualHelpButton helpKey="pageMarginOverride" />
                </h2>
                {pageMargins.hasAnyOverride && (
                  <button
                    type="button"
                    data-testid="reset-all-page-margins"
                    onClick={() =>
                      resetMarginKeys([
                        'marginTopMm',
                        'marginBottomMm',
                        'marginInnerMm',
                        'marginOuterMm',
                      ])
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B83A14] dark:text-[#FF9566] hover:underline transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Сбросить поля</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      key: 'marginTopMm' as MarginOverrideKey,
                      label: 'Верхнее',
                      value: pageMargins.topMm,
                      docDefault: settings.marginTopMm,
                      isOverridden: pageMargins.overridden.top,
                    },
                    {
                      key: 'marginBottomMm' as MarginOverrideKey,
                      label: 'Нижнее',
                      value: pageMargins.bottomMm,
                      docDefault: settings.marginBottomMm,
                      isOverridden: pageMargins.overridden.bottom,
                    },
                    {
                      key: 'marginInnerMm' as MarginOverrideKey,
                      label: 'Корешок',
                      value: pageMargins.innerMm,
                      docDefault: settings.marginInnerMm,
                      isOverridden: pageMargins.overridden.inner,
                    },
                    {
                      key: 'marginOuterMm' as MarginOverrideKey,
                      label: 'Внешнее',
                      value: pageMargins.outerMm,
                      docDefault: settings.marginOuterMm,
                      isOverridden: pageMargins.overridden.outer,
                    },
                  ] as const
                ).map((field) => (
                  <div
                    key={field.key}
                    className={`rounded-lg border p-2 transition-colors ${
                      field.isOverridden
                        ? 'border-[#C85A32] bg-[#FFF1EB] dark:bg-[#331B12]'
                        : 'border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label
                        htmlFor={`page-${field.key}`}
                        className={`text-[11px] leading-tight ${
                          field.isOverridden
                            ? 'font-bold text-[#B83A14] dark:text-[#FF9566]'
                            : 'text-[#6B6760] dark:text-[#9A9AA6]'
                        }`}
                      >
                        {field.isOverridden ? '● ' : ''}
                        {field.label}
                      </label>
                      {field.isOverridden && (
                        <button
                          type="button"
                          onClick={() => resetMarginKeys([field.key])}
                          title={`Сбросить до общего (${field.docDefault} мм)`}
                          aria-label={`Сбросить ${field.label.toLowerCase()} поле до общего`}
                          className="p-0.5 rounded text-[#B83A14] dark:text-[#FF9566] hover:bg-[#C85A32]/15 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <input
                      id={`page-${field.key}`}
                      type="number"
                      min={0}
                      max={60}
                      step={0.5}
                      value={field.value}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        if (!Number.isFinite(raw)) return;
                        const val = Number(clampNumber(raw, 0, 60).toFixed(1));
                        updateStyle({ [field.key]: val });
                      }}
                      className={`w-full bg-transparent text-xs font-mono-tabular outline-none ${
                        field.isOverridden
                          ? 'font-bold text-[#8E2A0B] dark:text-[#FFB08C]'
                          : 'text-[#171717] dark:text-[#EDEDEA]'
                      }`}
                    />
                  </div>
                ))}
              </div>

              <p className="text-[10.5px] leading-snug text-[#6B6760] dark:text-[#8E8E98]">
                {pageMargins.hasAnyOverride
                  ? 'Выделенные поля заданы индивидуально — общие поля документа их не перезапишут, пока не сбросите.'
                  : 'Сейчас используются общие поля документа. Любое изменение здесь закрепит поле только за этой страницей.'}
              </p>
            </section>

            {/* Per-Page Typography */}
            <section className="space-y-3 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Типографика страницы
              </h2>

              <div className="space-y-1.5">
                <label
                  htmlFor="page-font-select"
                  className="block text-xs text-[#6B6760] dark:text-[#9A9AA6]"
                >
                  Шрифт
                </label>
                <FontPicker
                  id="page-font-select"
                  value={resolved.fontFamily}
                  onChange={(fontId) => updateStyle({ fontFamily: fontId })}
                  onPreviewFont={
                    onPreviewFont
                      ? (fontId) => onPreviewFont(fontId ? { scope: 'page', fontId } : null)
                      : undefined
                  }
                  sampleText={activePage.title || activePage.body.split('\n').find((l) => l.trim()) || ''}
                  ariaLabel="Шрифт страницы"
                />
              </div>

              {/* Font size & Title size */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                    <label htmlFor="page-font-size">Кегль</label>
                    <span className="font-mono-tabular">{resolved.fontSizePt} pt</span>
                  </div>
                  <input
                    id="page-font-size"
                    type="range"
                    min={3.5}
                    max={22}
                    step={0.5}
                    value={resolved.fontSizePt}
                    onChange={(e) => updateStyle({ fontSizePt: Number(e.target.value) })}
                    className="w-full accent-[#C85A32]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                    <label htmlFor="page-title-size">Заголовок</label>
                    <span className="font-mono-tabular">{resolved.titleFontSizePt} pt</span>
                  </div>
                  <input
                    id="page-title-size"
                    type="range"
                    min={4.5}
                    max={30}
                    step={0.5}
                    value={resolved.titleFontSizePt}
                    onChange={(e) => updateStyle({ titleFontSizePt: Number(e.target.value) })}
                    className="w-full accent-[#C85A32]"
                  />
                </div>
              </div>

              {/* Line height & Letter spacing */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                    <label htmlFor="page-line-height">Интерлиньяж</label>
                    <span className="font-mono-tabular">{resolved.lineHeight.toFixed(2)}</span>
                  </div>
                  <input
                    id="page-line-height"
                    type="range"
                    min={1.1}
                    max={2.2}
                    step={0.04}
                    value={resolved.lineHeight}
                    onChange={(e) => updateStyle({ lineHeight: Number(e.target.value) })}
                    className="w-full accent-[#C85A32]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                    <label htmlFor="page-tracking">Разрядка</label>
                    <span className="font-mono-tabular">{resolved.letterSpacingEm.toFixed(2)}</span>
                  </div>
                  <input
                    id="page-tracking"
                    type="range"
                    min={-0.02}
                    max={0.2}
                    step={0.01}
                    value={resolved.letterSpacingEm}
                    onChange={(e) => updateStyle({ letterSpacingEm: Number(e.target.value) })}
                    className="w-full accent-[#C85A32]"
                  />
                </div>
              </div>

              {/* Alignment */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <span className="block text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                    Выравнивание
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#ECEAE3] dark:bg-[#1B1B21]">
                    {(
                      [
                        { id: 'left', icon: AlignLeft, label: 'По левому краю' },
                        { id: 'center', icon: AlignCenter, label: 'По центру' },
                        { id: 'right', icon: AlignRight, label: 'По правому краю' },
                      ] as Array<{ id: TextAlign; icon: React.ComponentType<{ className?: string }>; label: string }>
                    ).map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-label={item.label}
                          onClick={() => updateStyle({ align: item.id })}
                          className={`flex items-center justify-center py-1.5 rounded-md transition-colors cursor-pointer ${
                            resolved.align === item.id
                              ? 'bg-white dark:bg-[#2A2A33] text-[#C85A32] shadow-xs'
                              : 'text-[#625E57] dark:text-[#9A9AA6]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="block text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                    По вертикали
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#ECEAE3] dark:bg-[#1B1B21] text-[11px]">
                    {(
                      [
                        { id: 'top', label: 'Верх' },
                        { id: 'center', label: 'Центр' },
                        { id: 'bottom', label: 'Низ' },
                      ] as Array<{ id: VerticalAlign; label: string }>
                    ).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => updateStyle({ verticalAlign: v.id })}
                        className={`py-1.5 rounded-md transition-colors cursor-pointer ${
                          resolved.verticalAlign === v.id
                            ? 'bg-white dark:bg-[#2A2A33] text-[#C85A32] font-medium shadow-xs'
                            : 'text-[#625E57] dark:text-[#9A9AA6]'
                        }`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Ornaments & Page Colors */}
            <section className="space-y-3 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Оформление и декор
              </h2>

              <div className="grid grid-cols-3 gap-1.5">
                {ORNAMENTS.map((orn) => (
                  <button
                    key={orn.id}
                    type="button"
                    onClick={() => updateStyle({ ornament: orn.id })}
                    className={`py-1.5 px-2 text-xs rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      resolved.ornament === orn.id
                        ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#C85A32] dark:text-[#F08860] font-medium'
                        : 'border-[#DDD9CE] dark:border-[#27272E] text-[#4A4741] dark:text-[#B4B4BE]'
                    }`}
                  >
                    {orn.label}
                  </button>
                ))}
              </div>

              <label className="flex items-center justify-between text-xs text-[#4A4741] dark:text-[#C5C5CE] cursor-pointer">
                <span>Буквица в первой строке</span>
                <input
                  type="checkbox"
                  checked={resolved.dropCap}
                  onChange={(e) => updateStyle({ dropCap: e.target.checked })}
                  className="accent-[#C85A32] w-4 h-4 rounded"
                />
              </label>

              {/* Color Swatches */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <span className="block text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                    Цвет текста
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {INK_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Цвет текста ${hex}`}
                        onClick={() => updateStyle({ textColor: hex })}
                        className={`w-5 h-5 rounded-full border cursor-pointer transition-transform ${
                          resolved.textColor.toLowerCase() === hex.toLowerCase()
                            ? 'ring-2 ring-[#C85A32] scale-110 border-white'
                            : 'border-black/20 dark:border-white/25'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                    Акцент декора
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {ACCENT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Цвет декора ${hex}`}
                        onClick={() => updateStyle({ accentColor: hex })}
                        className={`w-5 h-5 rounded-full border cursor-pointer transition-transform ${
                          resolved.accentColor.toLowerCase() === hex.toLowerCase()
                            ? 'ring-2 ring-[#C85A32] scale-110 border-white'
                            : 'border-black/20 dark:border-white/25'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Per-page paper tint override */}
              <div className="space-y-1.5">
                <span className="block text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                  Фон этой страницы
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {PAPER_TINTS.map((tint) => (
                    <button
                      key={tint.hex}
                      type="button"
                      title={tint.label}
                      aria-label={`Фон страницы ${tint.label}`}
                      onClick={() =>
                        updateStyle({
                          backgroundColor: tint.hex,
                          textColor: tint.defaultInk,
                        })
                      }
                      className={`w-6 h-6 rounded-md border cursor-pointer transition-transform ${
                        resolved.backgroundColor.toLowerCase() === tint.hex.toLowerCase()
                          ? 'ring-2 ring-[#C85A32] scale-105 border-white'
                          : 'border-black/20 dark:border-white/25'
                      }`}
                      style={{ backgroundColor: tint.hex }}
                    />
                  ))}
                </div>
              </div>
            </section>

            {/* Page / Cover Illustration & Vignette */}
            <section className="space-y-3 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                  Иллюстрация / виньетка
                </h2>
                {activePage.illustration && (
                  <button
                    type="button"
                    onClick={() => onUpdatePage(activePage.pageNumber, { illustration: null })}
                    className="inline-flex items-center gap-1 text-[11px] text-[#6B6760] dark:text-[#8E8E98] hover:text-[#C43E2F] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Удалить</span>
                  </button>
                )}
              </div>

              <input
                ref={illustrationInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => void handleIllustrationUpload(e)}
                className="hidden"
              />

              {!activePage.illustration ? (
                <button
                  type="button"
                  disabled={imgBusy}
                  onClick={() => illustrationInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-lg border border-dashed border-[#C7C1B4] dark:border-[#32323D] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#C85A32] transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>{imgBusy ? 'Загрузка…' : 'Загрузить иллюстрацию (PNG/JPG/SVG)'}</span>
                </button>
              ) : (
                <div className="space-y-3 p-3 rounded-lg bg-[#F1EFE8] dark:bg-[#18181E] border border-[#E2DFD5] dark:border-[#26262F]">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={activePage.illustration.dataUrl}
                      alt="Превью иллюстрации"
                      className="w-12 h-12 rounded object-cover border border-black/15 dark:border-white/15 shrink-0 bg-white"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[11px] font-mono-tabular text-[#4A4741] dark:text-[#C5C5CE]">
                        {activePage.illustration.naturalWidth}×{activePage.illustration.naturalHeight} px
                      </div>
                      {illustrationDpi && (
                        <div
                          className={`text-[11px] font-mono-tabular font-medium ${
                            illustrationDpi.quality === 'excellent'
                              ? 'text-[#2E7D6B] dark:text-[#66C7AF]'
                              : illustrationDpi.quality === 'acceptable'
                                ? 'text-[#B4532A] dark:text-[#F09A6A]'
                                : 'text-[#C43E2F] dark:text-[#F07163]'
                          }`}
                        >
                          {illustrationDpi.effectiveDpi} DPI ·{' '}
                          {illustrationDpi.quality === 'excellent'
                            ? 'Отлично для печати'
                            : illustrationDpi.quality === 'acceptable'
                              ? 'Ниже 300 DPI'
                              : 'Низкое для печати'}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => illustrationInputRef.current?.click()}
                        className="text-[11px] text-[#C85A32] hover:underline cursor-pointer"
                      >
                        Заменить файл
                      </button>
                    </div>
                  </div>

                  {/* Placement selector */}
                  <div className="space-y-1">
                    <span className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                      Расположение на полосе
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      {ILLUSTRATION_PLACEMENTS.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() =>
                            updateIllustration({
                              placement: pl.id,
                              opacity:
                                pl.id === 'background' && activePage.illustration!.opacity > 0.5
                                  ? 0.25
                                  : pl.id !== 'background' && activePage.illustration!.opacity < 0.35
                                    ? 1
                                    : activePage.illustration!.opacity,
                            })
                          }
                          className={`py-1.5 px-2 text-[11px] rounded-md border transition-colors cursor-pointer ${
                            activePage.illustration?.placement === pl.id
                              ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#C85A32] dark:text-[#F08860] font-medium'
                              : 'border-[#DDD9CE] dark:border-[#2A2A34] bg-white dark:bg-[#121216] text-[#4A4741] dark:text-[#B4B4BE]'
                          }`}
                        >
                          {pl.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Scale (for top/bottom vignette) & Opacity */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {(activePage.illustration.placement === 'top' ||
                      activePage.illustration.placement === 'bottom') && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                          <label htmlFor="ill-scale">Ширина</label>
                          <span className="font-mono-tabular">
                            {activePage.illustration.scalePercent}%
                          </span>
                        </div>
                        <input
                          id="ill-scale"
                          type="range"
                          min={20}
                          max={100}
                          step={2}
                          value={activePage.illustration.scalePercent}
                          onChange={(e) =>
                            updateIllustration({ scalePercent: Number(e.target.value) })
                          }
                          className="w-full accent-[#C85A32]"
                        />
                      </div>
                    )}

                    <div
                      className={
                        activePage.illustration.placement === 'top' ||
                        activePage.illustration.placement === 'bottom'
                          ? 'space-y-1'
                          : 'col-span-2 space-y-1'
                      }
                    >
                      <div className="flex justify-between text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                        <label htmlFor="ill-opacity">Непрозрачность</label>
                        <span className="font-mono-tabular">
                          {Math.round(activePage.illustration.opacity * 100)}%
                        </span>
                      </div>
                      <input
                        id="ill-opacity"
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={activePage.illustration.opacity}
                        onChange={(e) =>
                          updateIllustration({ opacity: Number(e.target.value) })
                        }
                        className="w-full accent-[#C85A32]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {imgError && (
                <div className="text-[11px] text-[#C43E2F] dark:text-[#F07163]">{imgError}</div>
              )}
            </section>

            {/* Per-Page Header & Page Number */}
            <section className="space-y-2.5 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Колонтитулы страницы
              </h2>
              <label className="flex items-center justify-between text-xs text-[#4A4741] dark:text-[#C5C5CE] cursor-pointer">
                <span>Показывать номер страницы</span>
                <input
                  type="checkbox"
                  checked={resolved.showPageNumber}
                  onChange={(e) => updateStyle({ showPageNumber: e.target.checked })}
                  className="accent-[#C85A32] w-4 h-4 rounded"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-[#4A4741] dark:text-[#C5C5CE] cursor-pointer">
                <span>Показывать колонтитул</span>
                <input
                  type="checkbox"
                  checked={resolved.showHeader}
                  onChange={(e) => updateStyle({ showHeader: e.target.checked })}
                  className="accent-[#C85A32] w-4 h-4 rounded"
                />
              </label>
              {resolved.showHeader && (
                <input
                  type="text"
                  value={activePage.style.customHeader ?? settings.headerText}
                  onChange={(e) => updateStyle({ customHeader: e.target.value })}
                  placeholder="Текст колонтитула этой полосы…"
                  aria-label="Колонтитул этой страницы"
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32]"
                />
              )}
            </section>
          </>
        ) : (
          <>
            {/* Per-User Defaults Quick Access Bar */}
            {defaultsCtrl && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#E2DFD5] dark:border-[#262630] bg-[#F4F2EC]/70 dark:bg-[#17171D]">
                <span className="text-[11px] text-[#5C5952] dark:text-[#A4A4B0] leading-snug">
                  {defaultsCtrl.overrideCount > 0
                    ? `Моих умолчаний: ${defaultsCtrl.overrideCount}`
                    : 'Закладка сохраняет значение для новых книг'}
                </span>
                <button
                  type="button"
                  onClick={defaultsCtrl.onOpenModal}
                  className="text-[11px] font-medium text-[#C85A32] dark:text-[#F08860] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Мои умолчания
                </button>
              </div>
            )}

            {/* Global Book Metadata */}
            <section className="space-y-3">
              <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Сведения об издании
              </h2>
              <div className="space-y-2">
                <div>
                  <label
                    htmlFor="book-title-input"
                    className="block text-xs text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                  >
                    Название сборника
                  </label>
                  <input
                    id="book-title-input"
                    type="text"
                    value={projectTitle}
                    onChange={(e) => onUpdateProjectMeta({ title: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] focus:outline-none focus:border-[#C85A32]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="book-author-input"
                    className="block text-xs text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                  >
                    Автор
                  </label>
                  <input
                    id="book-author-input"
                    type="text"
                    value={projectAuthor}
                    onChange={(e) => onUpdateProjectMeta({ author: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] focus:outline-none focus:border-[#C85A32]"
                  />
                </div>
              </div>
            </section>

            {/* Format & Sheet Count */}
            <section className="space-y-3 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Формат листа и объём
              </h2>
              <FormatAndVolumeControls
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                onChangeSheetCount={onChangeSheetCount}
                idPrefix="inspector"
                layout="sidebar"
                defaultsCtrl={defaultsCtrl}
              />
            </section>

            {/* Margins & Prepress (Creep & Bleed) */}
            <section className="space-y-3 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Поля, сгиб и вылет под обрез (мм)
              </h2>
              <MarginsBleedControls
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                idPrefix="inspector"
                showCreepInput
                defaultsCtrl={defaultsCtrl}
              />
            </section>

            {/* Global Running Headers & Typography Defaults */}
            <section className="space-y-3 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Общие колонтитулы и бумага
              </h2>

              <div>
                <label
                  htmlFor="global-header-input"
                  className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                >
                  Верхний колонтитул
                </label>
                <input
                  id="global-header-input"
                  type="text"
                  value={settings.headerText}
                  onChange={(e) => onUpdateSettings({ headerText: e.target.value })}
                  placeholder="Например, название книги"
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] focus:outline-none focus:border-[#C85A32]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="global-footer-input"
                    className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]"
                  >
                    Нижний колонтитул (при скрытом номере)
                  </label>
                  {defaultsCtrl && (
                    <DefaultSettingControl
                      compact
                      label="Нижний колонтитул"
                      currentValues={{ footerText: settings.footerText }}
                      userValues={
                        defaultsCtrl.profile.global.footerText !== undefined
                          ? { footerText: defaultsCtrl.profile.global.footerText }
                          : undefined
                      }
                      factoryValues={{ footerText: FACTORY_BOOKLET_DEFAULTS.footerText }}
                      hasUserDefault={defaultsCtrl.profile.global.footerText !== undefined}
                      onPinCurrent={() =>
                        defaultsCtrl.onPinGlobal(
                          { footerText: settings.footerText },
                          'Нижний колонтитул'
                        )
                      }
                      onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                      onClearUserDefault={() =>
                        defaultsCtrl.onResetGlobal(['footerText'], 'Нижний колонтитул')
                      }
                    />
                  )}
                </div>
                <input
                  id="global-footer-input"
                  type="text"
                  value={settings.footerText}
                  onChange={(e) => onUpdateSettings({ footerText: e.target.value })}
                  placeholder="Например, серия или год издания"
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] focus:outline-none focus:border-[#C85A32]"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-[#4A4741] dark:text-[#C5C5CE] cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={settings.showPageNumbers}
                    onChange={(e) => onUpdateSettings({ showPageNumbers: e.target.checked })}
                    className="accent-[#C85A32] w-4 h-4 rounded"
                  />
                  <span>Нумерация страниц по умолчанию</span>
                </label>
                {defaultsCtrl && (
                  <DefaultSettingControl
                    compact
                    label="Нумерация страниц"
                    currentValues={{ showPageNumbers: settings.showPageNumbers }}
                    userValues={
                      defaultsCtrl.profile.global.showPageNumbers !== undefined
                        ? { showPageNumbers: defaultsCtrl.profile.global.showPageNumbers }
                        : undefined
                    }
                    factoryValues={{ showPageNumbers: FACTORY_BOOKLET_DEFAULTS.showPageNumbers }}
                    hasUserDefault={defaultsCtrl.profile.global.showPageNumbers !== undefined}
                    onPinCurrent={() =>
                      defaultsCtrl.onPinGlobal(
                        { showPageNumbers: settings.showPageNumbers },
                        'Нумерация страниц'
                      )
                    }
                    onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                    onClearUserDefault={() =>
                      defaultsCtrl.onResetGlobal(['showPageNumbers'], 'Нумерация страниц')
                    }
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="global-font-select"
                    className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]"
                  >
                    Основной шрифт книги
                  </label>
                  {defaultsCtrl && (
                    <DefaultSettingControl
                      compact
                      label="Основной шрифт"
                      currentValues={{ defaultFont: settings.defaultFont }}
                      userValues={
                        defaultsCtrl.profile.global.defaultFont !== undefined
                          ? { defaultFont: defaultsCtrl.profile.global.defaultFont }
                          : undefined
                      }
                      factoryValues={{ defaultFont: FACTORY_BOOKLET_DEFAULTS.defaultFont }}
                      hasUserDefault={defaultsCtrl.profile.global.defaultFont !== undefined}
                      onPinCurrent={() =>
                        defaultsCtrl.onPinGlobal(
                          { defaultFont: settings.defaultFont },
                          'Основной шрифт'
                        )
                      }
                      onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                      onClearUserDefault={() =>
                        defaultsCtrl.onResetGlobal(['defaultFont'], 'Основной шрифт')
                      }
                    />
                  )}
                </div>
                <FontPicker
                  id="global-font-select"
                  value={settings.defaultFont}
                  onChange={(fontId) => onUpdateSettings({ defaultFont: fontId })}
                  onPreviewFont={
                    onPreviewFont
                      ? (fontId) => onPreviewFont(fontId ? { scope: 'global', fontId } : null)
                      : undefined
                  }
                  sampleText={activePage.title || activePage.body.split('\n').find((l) => l.trim()) || ''}
                  compact
                  ariaLabel="Основной шрифт книги"
                />
              </div>

              {/* Separate Heading Font + Curated Literary Font Pairs */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="heading-font-select"
                    className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]"
                  >
                    Шрифт заголовков
                  </label>
                  {settings.headingFont && settings.headingFont !== settings.defaultFont && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ headingFont: undefined })}
                      className="text-[10.5px] text-[#C85A32] hover:underline cursor-pointer"
                    >
                      Как основной
                    </button>
                  )}
                </div>
                <FontPicker
                  id="heading-font-select"
                  value={settings.headingFont || settings.defaultFont}
                  onChange={(fontId) => onUpdateSettings({ headingFont: fontId })}
                  sampleText={activePage.title || 'Название сборника'}
                  compact
                  ariaLabel="Шрифт заголовков книги"
                />
                <div className="pt-1">
                  <div className="text-[10.5px] text-[#6B6760] dark:text-[#8E8E9B] mb-1">
                    Шрифтовые пары:
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {FONT_PAIRS.map((pair) => {
                      const active =
                        (settings.headingFont || settings.defaultFont) === pair.headingFont &&
                        settings.defaultFont === pair.bodyFont;
                      return (
                        <button
                          key={pair.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              headingFont: pair.headingFont,
                              defaultFont: pair.bodyFont,
                            })
                          }
                          title={`${pair.headingFont} + ${pair.bodyFont} — ${pair.note}`}
                          className={`text-left px-2 py-1 rounded-md border text-[10.5px] transition-colors cursor-pointer ${
                            active
                              ? 'border-[#C85A32] bg-[#C85A32]/10 text-[#C85A32] dark:text-[#F08860] font-medium'
                              : 'border-[#DDD9CE] dark:border-[#27272E] text-[#4A4741] dark:text-[#B4B4BE] hover:border-[#C85A32]/50'
                          }`}
                        >
                          <div className="truncate">{pair.label}</div>
                          <div className="text-[9.5px] opacity-65 truncate">
                            {pair.headingFont} + {pair.bodyFont}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Global Font Size (per-format) & Line Height (global) */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                    <label htmlFor="global-font-size" className="truncate">
                      Кегль (pt)
                    </label>
                    {defaultsCtrl && (
                      <DefaultSettingControl
                        compact
                        label="Базовый кегль"
                        currentValues={{ defaultFontSizePt: settings.defaultFontSizePt }}
                        userValues={
                          defaultsCtrl.profile.byFormat[settings.formatId]?.defaultFontSizePt !== undefined
                            ? {
                                defaultFontSizePt:
                                  defaultsCtrl.profile.byFormat[settings.formatId]!.defaultFontSizePt,
                              }
                            : undefined
                        }
                        factoryValues={{
                          defaultFontSizePt: getFactorySettingsForFormat(settings.formatId).defaultFontSizePt,
                        }}
                        hasUserDefault={
                          defaultsCtrl.profile.byFormat[settings.formatId]?.defaultFontSizePt !== undefined
                        }
                        onPinCurrent={() =>
                          defaultsCtrl.onPinFormat(
                            settings.formatId,
                            { defaultFontSizePt: settings.defaultFontSizePt },
                            'Базовый кегль'
                          )
                        }
                        onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                        onClearUserDefault={() =>
                          defaultsCtrl.onResetFormat(
                            settings.formatId,
                            ['defaultFontSizePt'],
                            'Базовый кегль'
                          )
                        }
                      />
                    )}
                  </div>
                  <input
                    id="global-font-size"
                    type="number"
                    min={3.5}
                    max={24}
                    step={0.5}
                    value={settings.defaultFontSizePt}
                    onChange={(e) =>
                      onUpdateSettings({
                        defaultFontSizePt: Number(
                          clampNumber(parseFloat(e.target.value) || 10.5, 3.5, 24).toFixed(1)
                        ),
                      })
                    }
                    className="w-full h-8 px-2.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                    <label htmlFor="global-line-height" className="truncate">
                      Интерлиньяж
                    </label>
                    {defaultsCtrl && (
                      <DefaultSettingControl
                        compact
                        label="Интерлиньяж"
                        currentValues={{ defaultLineHeight: settings.defaultLineHeight }}
                        userValues={
                          defaultsCtrl.profile.global.defaultLineHeight !== undefined
                            ? { defaultLineHeight: defaultsCtrl.profile.global.defaultLineHeight }
                            : undefined
                        }
                        factoryValues={{ defaultLineHeight: FACTORY_BOOKLET_DEFAULTS.defaultLineHeight }}
                        hasUserDefault={defaultsCtrl.profile.global.defaultLineHeight !== undefined}
                        onPinCurrent={() =>
                          defaultsCtrl.onPinGlobal(
                            { defaultLineHeight: settings.defaultLineHeight },
                            'Интерлиньяж'
                          )
                        }
                        onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                        onClearUserDefault={() =>
                          defaultsCtrl.onResetGlobal(['defaultLineHeight'], 'Интерлиньяж')
                        }
                      />
                    )}
                  </div>
                  <input
                    id="global-line-height"
                    type="number"
                    min={1.0}
                    max={3.0}
                    step={0.04}
                    value={settings.defaultLineHeight}
                    onChange={(e) =>
                      onUpdateSettings({
                        defaultLineHeight: Number(
                          clampNumber(parseFloat(e.target.value) || 1.48, 1.0, 3.0).toFixed(2)
                        ),
                      })
                    }
                    className="w-full h-8 px-2.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                    Оттенок бумаги и цвет текста
                  </span>
                  {defaultsCtrl && (
                    <DefaultSettingControl
                      compact
                      label="Бумага и цвет текста"
                      currentValues={{
                        paperTint: settings.paperTint,
                        defaultTextColor: settings.defaultTextColor,
                      }}
                      userValues={
                        defaultsCtrl.profile.global.paperTint !== undefined ||
                        defaultsCtrl.profile.global.defaultTextColor !== undefined
                          ? {
                              paperTint:
                                defaultsCtrl.profile.global.paperTint ??
                                FACTORY_BOOKLET_DEFAULTS.paperTint,
                              defaultTextColor:
                                defaultsCtrl.profile.global.defaultTextColor ??
                                FACTORY_BOOKLET_DEFAULTS.defaultTextColor,
                            }
                          : undefined
                      }
                      factoryValues={{
                        paperTint: FACTORY_BOOKLET_DEFAULTS.paperTint,
                        defaultTextColor: FACTORY_BOOKLET_DEFAULTS.defaultTextColor,
                      }}
                      hasUserDefault={
                        defaultsCtrl.profile.global.paperTint !== undefined ||
                        defaultsCtrl.profile.global.defaultTextColor !== undefined
                      }
                      onPinCurrent={() =>
                        defaultsCtrl.onPinGlobal(
                          {
                            paperTint: settings.paperTint,
                            defaultTextColor: settings.defaultTextColor,
                          },
                          'Бумага и цвет текста'
                        )
                      }
                      onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                      onClearUserDefault={() =>
                        defaultsCtrl.onResetGlobal(
                          ['paperTint', 'defaultTextColor'],
                          'Бумага и цвет текста'
                        )
                      }
                    />
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {PAPER_TINTS.map((tint) => (
                    <button
                      key={tint.hex}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          paperTint: tint.hex,
                          defaultTextColor: tint.defaultInk,
                        })
                      }
                      className={`flex items-center gap-1.5 px-2 py-1.5 text-[11px] rounded-md border transition-colors cursor-pointer ${
                        settings.paperTint.toLowerCase() === tint.hex.toLowerCase()
                          ? 'border-[#C85A32] bg-[#C85A32]/10 font-medium'
                          : 'border-[#DDD9CE] dark:border-[#27272E]'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-xs border border-black/20 shrink-0"
                        style={{ backgroundColor: tint.hex }}
                      />
                      <span className="truncate">{tint.label.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </aside>
  );
};
