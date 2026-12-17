import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  RotateCcw,
  SlidersHorizontal,
  Type,
} from 'lucide-react';
import {
  CHAPBOOK_FONTS,
  PAPER_FORMATS,
  PAPER_TINTS,
  type BookletSettings,
  type ChapbookPage,
  type PageKind,
  type PageOrnament,
  type PageStyleOverrides,
  type PaperFormatId,
  type TextAlign,
  type VerticalAlign,
} from '../types/chapbook';
import {
  calculateSheetCountFromPages,
  calculateTotalPages,
  computePrintGeometry,
  resolvePageStyle,
} from '../utils/imposition';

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

const INK_SWATCHES = ['#1D1B18', '#111827', '#3F2E26', '#253237', '#5C2C1D', '#EAE6DC'];
const ACCENT_SWATCHES = ['#B4532A', '#8B3A2B', '#2F5D50', '#334E7B', '#7C5E3C', '#52525B'];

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
}) => {
  const [tab, setTab] = useState<'page' | 'global'>('page');
  const resolved = resolvePageStyle(activePage, settings);
  const geom = computePrintGeometry(settings, { includeBleed: true });
  const totalPages = calculateTotalPages(settings.sheetCount);

  const updateStyle = (patch: Partial<PageStyleOverrides>) => {
    onUpdatePage(activePage.pageNumber, {
      style: { ...activePage.style, ...patch },
    });
  };

  const handleFormatChange = (formatId: PaperFormatId) => {
    const preset = PAPER_FORMATS.find((f) => f.id === formatId);
    if (!preset) return;
    if (formatId === 'custom') {
      onUpdateSettings({ formatId: 'custom' });
    } else {
      onUpdateSettings({
        formatId,
        sheetWidthMm: preset.sheetWidthMm,
        sheetHeightMm: preset.sheetHeightMm,
      });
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
                <select
                  id="page-font-select"
                  value={resolved.fontFamily}
                  onChange={(e) => updateStyle({ fontFamily: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32]"
                  style={{ fontFamily: resolved.cssFontFamily }}
                >
                  {CHAPBOOK_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.category})
                    </option>
                  ))}
                </select>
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
                    min={7}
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
                    min={10}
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

              <div className="space-y-1">
                <label
                  htmlFor="paper-format-select"
                  className="block text-xs text-[#6B6760] dark:text-[#9A9AA6]"
                >
                  Формат печатного листа (до сгиба)
                </label>
                <select
                  id="paper-format-select"
                  value={settings.formatId}
                  onChange={(e) => handleFormatChange(e.target.value as PaperFormatId)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] focus:outline-none focus:border-[#C85A32]"
                >
                  {PAPER_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              {settings.formatId === 'custom' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="custom-sheet-w"
                      className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                    >
                      Ширина листа (мм)
                    </label>
                    <input
                      id="custom-sheet-w"
                      type="number"
                      min={100}
                      max={500}
                      value={settings.sheetWidthMm}
                      onChange={(e) =>
                        onUpdateSettings({ sheetWidthMm: Number(e.target.value) || 210 })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-sheet-h"
                      className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                    >
                      Высота листа (мм)
                    </label>
                    <input
                      id="custom-sheet-h"
                      type="number"
                      min={80}
                      max={450}
                      value={settings.sheetHeightMm}
                      onChange={(e) =>
                        onUpdateSettings({ sheetHeightMm: Number(e.target.value) || 148 })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                    />
                  </div>
                </div>
              )}

              {/* Synchronized Sheet Count & Page Count */}
              <div className="space-y-2 p-3 rounded-lg bg-[#F1EFE8] dark:bg-[#18181E] border border-[#E2DFD5] dark:border-[#26262F]">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="sheet-count-range" className="font-medium">
                    Согнутых листов
                  </label>
                  <span className="font-mono-tabular font-semibold text-[#C85A32] dark:text-[#F08860]">
                    {settings.sheetCount} лист. · {totalPages} стр.
                  </span>
                </div>
                <input
                  id="sheet-count-range"
                  type="range"
                  min={1}
                  max={25}
                  step={1}
                  value={settings.sheetCount}
                  onChange={(e) => onChangeSheetCount(Number(e.target.value))}
                  className="w-full accent-[#C85A32]"
                />
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label
                      htmlFor="sheet-count-input"
                      className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-0.5"
                    >
                      Листов (1–25)
                    </label>
                    <input
                      id="sheet-count-input"
                      type="number"
                      min={1}
                      max={25}
                      value={settings.sheetCount}
                      onChange={(e) => onChangeSheetCount(Number(e.target.value) || 1)}
                      className="w-full px-2.5 py-1 text-xs font-mono-tabular rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#121216]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="page-count-input"
                      className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-0.5"
                    >
                      Страниц (×4)
                    </label>
                    <input
                      id="page-count-input"
                      type="number"
                      min={4}
                      max={100}
                      step={4}
                      value={totalPages}
                      onChange={(e) =>
                        onChangeSheetCount(calculateSheetCountFromPages(Number(e.target.value) || 4))
                      }
                      className="w-full px-2.5 py-1 text-xs font-mono-tabular rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#121216]"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Margins & Prepress (Creep & Bleed) */}
            <section className="space-y-3 pt-4 border-t border-[#E6E3DA] dark:border-[#222228]">
              <h2 className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                Поля, сгиб и вылет под обрез (мм)
              </h2>

              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { key: 'marginTopMm', label: 'Верхнее поле' },
                    { key: 'marginBottomMm', label: 'Нижнее поле' },
                    { key: 'marginInnerMm', label: 'У корешка (внутр.)' },
                    { key: 'marginOuterMm', label: 'Внешнее поле' },
                  ] as const
                ).map((m) => (
                  <div key={m.key}>
                    <label
                      htmlFor={`margin-${m.key}`}
                      className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                    >
                      {m.label}
                    </label>
                    <input
                      id={`margin-${m.key}`}
                      type="number"
                      min={0}
                      max={45}
                      step={0.5}
                      value={settings[m.key]}
                      onChange={(e) =>
                        onUpdateSettings({ [m.key]: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label
                    htmlFor="creep-input"
                    className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                  >
                    Припуск на сгиб / лист
                  </label>
                  <input
                    id="creep-input"
                    type="number"
                    min={0}
                    max={2}
                    step={0.05}
                    value={settings.creepPerSheetMm}
                    onChange={(e) =>
                      onUpdateSettings({
                        creepPerSheetMm: Math.max(0, Math.min(2, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="bleed-input"
                    className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                  >
                    Вылет под обрез
                  </label>
                  <input
                    id="bleed-input"
                    type="number"
                    min={0}
                    max={10}
                    step={0.5}
                    value={settings.bleedMm}
                    onChange={(e) =>
                      onUpdateSettings({
                        bleedMm: Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                  />
                </div>
              </div>

              <p className="text-[11px] text-[#6B6760] dark:text-[#8E8E98] leading-relaxed font-mono-tabular">
                Сдвиг на центральном развороте: +{geom.totalCreepMm} мм · Формат до обреза:{' '}
                {(geom.sheetWidthMm + settings.bleedMm * 2).toFixed(1)}×
                {(geom.sheetHeightMm + settings.bleedMm * 2).toFixed(1)} мм
              </p>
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
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                />
              </div>

              <label className="flex items-center justify-between text-xs text-[#4A4741] dark:text-[#C5C5CE] cursor-pointer">
                <span>Нумерация страниц по умолчанию</span>
                <input
                  type="checkbox"
                  checked={settings.showPageNumbers}
                  onChange={(e) => onUpdateSettings({ showPageNumbers: e.target.checked })}
                  className="accent-[#C85A32] w-4 h-4 rounded"
                />
              </label>

              <div className="space-y-1.5">
                <label
                  htmlFor="global-font-select"
                  className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]"
                >
                  Основной шрифт книги
                </label>
                <select
                  id="global-font-select"
                  value={settings.defaultFont}
                  onChange={(e) => onUpdateSettings({ defaultFont: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                >
                  {CHAPBOOK_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.category})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                  Оттенок бумаги
                </span>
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
