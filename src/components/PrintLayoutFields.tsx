import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import {
  PAPER_FORMATS,
  type BookletSettings,
  type PaperFormatId,
} from '../types/chapbook';
import {
  calculateSheetCountFromPages,
  calculateTotalPages,
  clampNumber,
  computePrintGeometry,
  getRecommendedSettingsForFormat,
  MAX_SHEETS,
  MIN_SHEETS,
} from '../utils/imposition';
import {
  FACTORY_BOOKLET_DEFAULTS,
  getFactorySettingsForFormat,
} from '../utils/userDefaults';
import {
  DefaultSettingControl,
  type UserDefaultsController,
} from './DefaultSettingControl';
import { ContextualHelpButton } from './ContextualHelpButton';

export const MIN_SHEET_DIM_MM = 45;
export const MAX_SHEET_DIM_MM = 600;
export const MAX_MARGIN_MM = 45;
export const CREEP_PER_SHEET_MAX_MM = 5;
export const BLEED_MAX_MM = 10;

export function buildFormatChangePatch(
  settings: BookletSettings,
  formatId: PaperFormatId
): Partial<BookletSettings> | null {
  const preset = PAPER_FORMATS.find((f) => f.id === formatId);
  if (!preset) return null;
  if (formatId === 'custom') {
    return { formatId: 'custom' };
  }
  const newPageW = preset.sheetWidthMm / 2;
  const currentMarginsTooWide =
    settings.marginInnerMm + settings.marginOuterMm > newPageW * 0.45;
  // Auto-adapt margins & font size when switching to micro-formats (A7, A8, A9) or when margins would crush text
  if (
    formatId === 'a6-half' ||
    formatId === 'a7-half' ||
    formatId === 'a8-half' ||
    currentMarginsTooWide
  ) {
    return getRecommendedSettingsForFormat(formatId);
  }
  return {
    formatId,
    sheetWidthMm: preset.sheetWidthMm,
    sheetHeightMm: preset.sheetHeightMm,
  };
}

interface FormatAndVolumeControlsProps {
  settings: BookletSettings;
  onUpdateSettings: (patch: Partial<BookletSettings>) => void;
  onChangeSheetCount: (newSheetCount: number) => void;
  idPrefix: string;
  layout?: 'sidebar' | 'row';
  defaultsCtrl?: UserDefaultsController;
}

export const FormatAndVolumeControls: React.FC<FormatAndVolumeControlsProps> = ({
  settings,
  onUpdateSettings,
  onChangeSheetCount,
  idPrefix,
  layout = 'sidebar',
  defaultsCtrl,
}) => {
  const totalPages = calculateTotalPages(settings.sheetCount);

  const renderFormatControl = () => {
    if (!defaultsCtrl) return null;
    const g = defaultsCtrl.profile.global;
    const hasUser = g.formatId !== undefined;
    const isCustom = settings.formatId === 'custom';
    const userPatch = hasUser
      ? {
          formatId: g.formatId,
          ...(g.formatId === 'custom'
            ? {
                sheetWidthMm: g.sheetWidthMm ?? FACTORY_BOOKLET_DEFAULTS.sheetWidthMm,
                sheetHeightMm: g.sheetHeightMm ?? FACTORY_BOOKLET_DEFAULTS.sheetHeightMm,
              }
            : {}),
        }
      : undefined;
    const factoryForCur = getFactorySettingsForFormat(FACTORY_BOOKLET_DEFAULTS.formatId);
    return (
      <DefaultSettingControl
        compact
        label="Формат страницы"
        currentValues={{
          formatId: settings.formatId,
          ...(isCustom ? { sheetWidthMm: settings.sheetWidthMm, sheetHeightMm: settings.sheetHeightMm } : {}),
        }}
        userValues={userPatch}
        factoryValues={{
          formatId: factoryForCur.formatId,
          ...(isCustom
            ? { sheetWidthMm: factoryForCur.sheetWidthMm, sheetHeightMm: factoryForCur.sheetHeightMm }
            : {}),
        }}
        hasUserDefault={hasUser}
        onPinCurrent={() => {
          defaultsCtrl.onPinGlobal(
            isCustom
              ? { formatId: 'custom', sheetWidthMm: settings.sheetWidthMm, sheetHeightMm: settings.sheetHeightMm }
              : { formatId: settings.formatId },
            'Формат страницы'
          );
          if (!isCustom) {
            defaultsCtrl.onResetGlobal(['sheetWidthMm', 'sheetHeightMm']);
          }
        }}
        onApplyValue={(patch) => {
          const nextFmt = (patch.formatId as PaperFormatId) || settings.formatId;
          const fmtPatch = buildFormatChangePatch(settings, nextFmt) ?? { formatId: nextFmt };
          onUpdateSettings({
            ...fmtPatch,
            ...(patch.sheetWidthMm !== undefined ? { sheetWidthMm: Number(patch.sheetWidthMm) } : {}),
            ...(patch.sheetHeightMm !== undefined ? { sheetHeightMm: Number(patch.sheetHeightMm) } : {}),
          });
        }}
        onClearUserDefault={() =>
          defaultsCtrl.onResetGlobal(['formatId', 'sheetWidthMm', 'sheetHeightMm'], 'Формат страницы')
        }
      />
    );
  };

  const renderVolumeControl = () => {
    if (!defaultsCtrl) return null;
    const g = defaultsCtrl.profile.global;
    return (
      <DefaultSettingControl
        compact
        label="Объём тетради"
        currentValues={{ sheetCount: settings.sheetCount }}
        userValues={g.sheetCount !== undefined ? { sheetCount: g.sheetCount } : undefined}
        factoryValues={{ sheetCount: FACTORY_BOOKLET_DEFAULTS.sheetCount }}
        hasUserDefault={g.sheetCount !== undefined}
        onPinCurrent={() => defaultsCtrl.onPinGlobal({ sheetCount: settings.sheetCount }, 'Объём тетради')}
        onApplyValue={(patch) => {
          if (typeof patch.sheetCount === 'number') onChangeSheetCount(patch.sheetCount);
        }}
        onClearUserDefault={() => defaultsCtrl.onResetGlobal(['sheetCount'], 'Объём тетради')}
      />
    );
  };

  const handleFormatChange = (formatId: PaperFormatId) => {
    const patch = buildFormatChangePatch(settings, formatId);
    if (patch) onUpdateSettings(patch);
  };

  const handleApplyRecommendedPreset = () => {
    onUpdateSettings(getRecommendedSettingsForFormat(settings.formatId));
  };

  if (layout === 'row') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-start">
        <div className="space-y-2">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${idPrefix}-paper-format`}
                className="text-[11px] font-medium text-[#5C5952] dark:text-[#A0A0AC]"
              >
                Формат готовой страницы
              </label>
              {renderFormatControl()}
            </div>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <select
                id={`${idPrefix}-paper-format`}
                value={settings.formatId}
                onChange={(e) => handleFormatChange(e.target.value as PaperFormatId)}
                className="flex-1 min-w-[200px] h-9 px-3 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32]"
              >
                {PAPER_FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
              {settings.formatId !== 'custom' && (
                <button
                  type="button"
                  onClick={handleApplyRecommendedPreset}
                  title="Подобрать рекомендуемые поля и кегль под выбранный формат"
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-[11px] font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#C85A32] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Подобрать поля и кегль</span>
                </button>
              )}
            </div>
          </div>

          {settings.formatId === 'custom' && (
            <div className="grid grid-cols-2 gap-2.5 max-w-sm">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`${idPrefix}-custom-w`}
                  className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]"
                >
                  Ширина разворота (мм)
                </label>
                <input
                  id={`${idPrefix}-custom-w`}
                  type="number"
                  min={MIN_SHEET_DIM_MM}
                  max={MAX_SHEET_DIM_MM}
                  step={0.5}
                  value={settings.sheetWidthMm}
                  onChange={(e) =>
                    onUpdateSettings({
                      sheetWidthMm: Number(
                        clampNumber(parseFloat(e.target.value) || 210, MIN_SHEET_DIM_MM, MAX_SHEET_DIM_MM).toFixed(1)
                      ),
                    })
                  }
                  className="w-full h-8 px-2.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`${idPrefix}-custom-h`}
                  className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]"
                >
                  Высота листа (мм)
                </label>
                <input
                  id={`${idPrefix}-custom-h`}
                  type="number"
                  min={MIN_SHEET_DIM_MM}
                  max={MAX_SHEET_DIM_MM}
                  step={0.5}
                  value={settings.sheetHeightMm}
                  onChange={(e) =>
                    onUpdateSettings({
                      sheetHeightMm: Number(
                        clampNumber(parseFloat(e.target.value) || 148, MIN_SHEET_DIM_MM, MAX_SHEET_DIM_MM).toFixed(1)
                      ),
                    })
                  }
                  className="w-full h-8 px-2.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                />
              </div>
            </div>
          )}
        </div>

        <div className="space-y-1.5 p-3 rounded-lg bg-[#F4F2EC] dark:bg-[#18181E] border border-[#E2DFD5] dark:border-[#26262F]">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="inline-flex items-center gap-1">
              <label htmlFor={`${idPrefix}-sheet-range`} className="font-medium text-[#2E2C28] dark:text-[#DCDCE2]">
                Объём тетради
              </label>
              <ContextualHelpButton helpKey="sheetCount" />
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="font-mono-tabular font-semibold text-[#C85A32] dark:text-[#F08860]">
                {settings.sheetCount} лист. · {totalPages} стр.
              </span>
              {renderVolumeControl()}
            </div>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
            <input
              id={`${idPrefix}-sheet-range`}
              type="range"
              min={MIN_SHEETS}
              max={MAX_SHEETS}
              step={1}
              value={settings.sheetCount}
              onChange={(e) => onChangeSheetCount(Number(e.target.value))}
              className="flex-1 min-w-[90px] accent-[#C85A32]"
            />
            <div className="flex items-center gap-1.5 shrink-0 font-mono-tabular">
              <label htmlFor={`${idPrefix}-sheet-count`} className="text-[10.5px] text-[#6B6760] dark:text-[#9A9AA6]">
                Лист.
              </label>
              <input
                id={`${idPrefix}-sheet-count`}
                type="number"
                min={MIN_SHEETS}
                max={MAX_SHEETS}
                value={settings.sheetCount}
                onChange={(e) => onChangeSheetCount(Number(e.target.value) || MIN_SHEETS)}
                className="w-14 h-7 px-1.5 text-xs rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#121216] text-right"
              />
              <label htmlFor={`${idPrefix}-page-count`} className="text-[10.5px] text-[#6B6760] dark:text-[#9A9AA6] pl-1">
                Стр.
              </label>
              <input
                id={`${idPrefix}-page-count`}
                type="number"
                min={MIN_SHEETS * 4}
                max={MAX_SHEETS * 4}
                step={4}
                value={totalPages}
                onChange={(e) =>
                  onChangeSheetCount(calculateSheetCountFromPages(Number(e.target.value) || MIN_SHEETS * 4))
                }
                className="w-14 h-7 px-1.5 text-xs rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#121216] text-right"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`${idPrefix}-paper-format`}
            className="block text-xs text-[#6B6760] dark:text-[#9A9AA6]"
          >
            Формат готовой страницы
          </label>
          {renderFormatControl()}
        </div>
        <select
          id={`${idPrefix}-paper-format`}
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
        {settings.formatId !== 'custom' && (
          <button
            type="button"
            onClick={handleApplyRecommendedPreset}
            className="w-full mt-1.5 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#C85A32] transition-colors cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            <span>Подобрать поля и кегль под формат</span>
          </button>
        )}
      </div>

      {settings.formatId === 'custom' && (
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor={`${idPrefix}-custom-w`}
              className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
            >
              Ширина листа (мм)
            </label>
            <input
              id={`${idPrefix}-custom-w`}
              type="number"
              min={MIN_SHEET_DIM_MM}
              max={MAX_SHEET_DIM_MM}
              value={settings.sheetWidthMm}
              onChange={(e) =>
                onUpdateSettings({
                  sheetWidthMm: Number(
                    clampNumber(parseFloat(e.target.value) || 210, MIN_SHEET_DIM_MM, MAX_SHEET_DIM_MM).toFixed(1)
                  ),
                })
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-custom-h`}
              className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
            >
              Высота листа (мм)
            </label>
            <input
              id={`${idPrefix}-custom-h`}
              type="number"
              min={MIN_SHEET_DIM_MM}
              max={MAX_SHEET_DIM_MM}
              value={settings.sheetHeightMm}
              onChange={(e) =>
                onUpdateSettings({
                  sheetHeightMm: Number(
                    clampNumber(parseFloat(e.target.value) || 148, MIN_SHEET_DIM_MM, MAX_SHEET_DIM_MM).toFixed(1)
                  ),
                })
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
            />
          </div>
        </div>
      )}

      {/* Synchronized Sheet Count & Page Count */}
      <div className="space-y-2 p-3 rounded-lg bg-[#F1EFE8] dark:bg-[#18181E] border border-[#E2DFD5] dark:border-[#26262F]">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1">
            <label htmlFor={`${idPrefix}-sheet-range`} className="font-medium">
              Согнутых листов
            </label>
            <ContextualHelpButton helpKey="sheetCount" />
          </span>
          <div className="flex items-center gap-1.5">
            <span className="font-mono-tabular font-semibold text-[#C85A32] dark:text-[#F08860]">
              {settings.sheetCount} лист. · {totalPages} стр.
            </span>
            {renderVolumeControl()}
          </div>
        </div>
        <input
          id={`${idPrefix}-sheet-range`}
          type="range"
          min={MIN_SHEETS}
          max={MAX_SHEETS}
          step={1}
          value={settings.sheetCount}
          onChange={(e) => onChangeSheetCount(Number(e.target.value))}
          className="w-full accent-[#C85A32]"
        />
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div>
            <label
              htmlFor={`${idPrefix}-sheet-count`}
              className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-0.5"
            >
              Листов ({MIN_SHEETS}–{MAX_SHEETS})
            </label>
            <input
              id={`${idPrefix}-sheet-count`}
              type="number"
              min={MIN_SHEETS}
              max={MAX_SHEETS}
              value={settings.sheetCount}
              onChange={(e) => onChangeSheetCount(Number(e.target.value) || MIN_SHEETS)}
              className="w-full px-2.5 py-1 text-xs font-mono-tabular rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#121216]"
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-page-count`}
              className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-0.5"
            >
              Страниц (×4)
            </label>
            <input
              id={`${idPrefix}-page-count`}
              type="number"
              min={MIN_SHEETS * 4}
              max={MAX_SHEETS * 4}
              step={4}
              value={totalPages}
              onChange={(e) =>
                onChangeSheetCount(calculateSheetCountFromPages(Number(e.target.value) || MIN_SHEETS * 4))
              }
              className="w-full px-2.5 py-1 text-xs font-mono-tabular rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#121216]"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

interface MarginsBleedControlsProps {
  settings: BookletSettings;
  onUpdateSettings: (patch: Partial<BookletSettings>) => void;
  idPrefix: string;
  showCreepInput?: boolean;
  collapsibleMargins?: boolean;
  defaultsCtrl?: UserDefaultsController;
}

const MARGIN_FIELDS = [
  { key: 'marginTopMm', label: 'Верхнее поле' },
  { key: 'marginBottomMm', label: 'Нижнее поле' },
  { key: 'marginInnerMm', label: 'У корешка (внутр.)' },
  { key: 'marginOuterMm', label: 'Внешнее поле' },
] as const;

export const MarginsBleedControls: React.FC<MarginsBleedControlsProps> = ({
  settings,
  onUpdateSettings,
  idPrefix,
  showCreepInput = true,
  collapsibleMargins = false,
  defaultsCtrl,
}) => {
  const [marginsOpen, setMarginsOpen] = useState(!collapsibleMargins);
  const geom = computePrintGeometry(settings, { includeBleed: true });
  const fmtFactory = getFactorySettingsForFormat(settings.formatId);
  const fmtUser = defaultsCtrl?.profile.byFormat[settings.formatId];

  const renderMarginsGrid = (gridClass: string) => (
    <div className={gridClass}>
      {MARGIN_FIELDS.map((m) => (
        <div key={m.key} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <label
              htmlFor={`${idPrefix}-margin-${m.key}`}
              className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] truncate"
            >
              {m.label}
            </label>
            {defaultsCtrl && (
              <DefaultSettingControl
                compact
                label={m.label}
                currentValues={{ [m.key]: settings[m.key] }}
                userValues={fmtUser?.[m.key] !== undefined ? { [m.key]: fmtUser[m.key] } : undefined}
                factoryValues={{ [m.key]: fmtFactory[m.key] }}
                hasUserDefault={fmtUser?.[m.key] !== undefined}
                onPinCurrent={() =>
                  defaultsCtrl.onPinFormat(settings.formatId, { [m.key]: settings[m.key] }, m.label)
                }
                onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                onClearUserDefault={() =>
                  defaultsCtrl.onResetFormat(settings.formatId, [m.key], m.label)
                }
              />
            )}
          </div>
          <input
            id={`${idPrefix}-margin-${m.key}`}
            type="number"
            min={0}
            max={MAX_MARGIN_MM}
            step={0.5}
            value={settings[m.key]}
            onChange={(e) =>
              onUpdateSettings({
                [m.key]: Number(clampNumber(parseFloat(e.target.value) || 0, 0, MAX_MARGIN_MM).toFixed(1)),
              })
            }
            className="w-full h-8 px-2.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
          />
        </div>
      ))}
    </div>
  );

  if (collapsibleMargins) {
    return (
      <div className="space-y-3 pt-3 border-t border-[#EAE6DC] dark:border-[#22222B]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            aria-expanded={marginsOpen}
            onClick={() => setMarginsOpen((prev) => !prev)}
            className="inline-flex items-center gap-2 text-xs text-[#4A4741] dark:text-[#C5C5CE] hover:text-[#171717] dark:hover:text-white transition-colors cursor-pointer"
          >
            <span className="font-semibold">Поля полосы</span>
            <span className="font-mono-tabular text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
              верх {settings.marginTopMm} · низ {settings.marginBottomMm} · корешок {settings.marginInnerMm} · внеш. {settings.marginOuterMm} мм
            </span>
            {marginsOpen ? (
              <ChevronUp className="w-3.5 h-3.5 text-[#8E8E98]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8E8E98]" />
            )}
          </button>

          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <div className="inline-flex items-center gap-1.5 text-[#5C5952] dark:text-[#A0A0AC]">
              <label htmlFor={`${idPrefix}-bleed`}>Вылет под обрез</label>
              <ContextualHelpButton helpKey="bleedMm" />
              <input
                id={`${idPrefix}-bleed`}
                type="number"
                min={0}
                max={BLEED_MAX_MM}
                step={0.5}
                value={settings.bleedMm}
                onChange={(e) =>
                  onUpdateSettings({
                    bleedMm: Number(
                      clampNumber(parseFloat(e.target.value) || 0, 0, BLEED_MAX_MM).toFixed(1)
                    ),
                  })
                }
                className="w-16 h-7 px-2 text-xs font-mono-tabular rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20] text-right"
              />
              <span>мм</span>
            </div>
            <span className="font-mono-tabular text-[#6B6760] dark:text-[#8E8E98]">
              До обреза: {(geom.sheetWidthMm + settings.bleedMm * 2).toFixed(1)}×
              {(geom.sheetHeightMm + settings.bleedMm * 2).toFixed(1)} мм
            </span>
          </div>
        </div>

        {marginsOpen && renderMarginsGrid('grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1')}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {renderMarginsGrid('grid grid-cols-2 gap-2.5')}

      <div className={`grid ${showCreepInput ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5 pt-1`}>
        {showCreepInput && (
          <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <label
              htmlFor={`${idPrefix}-creep`}
              className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] truncate"
            >
              Припуск на сгиб / лист
            </label>
            {defaultsCtrl && (
              <DefaultSettingControl
                compact
                label="Припуск на сгиб"
                currentValues={{ creepPerSheetMm: settings.creepPerSheetMm }}
                userValues={
                  defaultsCtrl.profile.global.creepPerSheetMm !== undefined
                    ? { creepPerSheetMm: defaultsCtrl.profile.global.creepPerSheetMm }
                    : undefined
                }
                factoryValues={{ creepPerSheetMm: FACTORY_BOOKLET_DEFAULTS.creepPerSheetMm }}
                hasUserDefault={defaultsCtrl.profile.global.creepPerSheetMm !== undefined}
                onPinCurrent={() =>
                  defaultsCtrl.onPinGlobal(
                    { creepPerSheetMm: settings.creepPerSheetMm },
                    'Припуск на сгиб'
                  )
                }
                onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                onClearUserDefault={() =>
                  defaultsCtrl.onResetGlobal(['creepPerSheetMm'], 'Припуск на сгиб')
                }
              />
            )}
          </div>
            <input
              id={`${idPrefix}-creep`}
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
              className="w-full h-8 px-2.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
            />
          </div>
        )}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1 min-w-0">
              <label
                htmlFor={`${idPrefix}-bleed`}
                className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] truncate"
              >
                Вылет под обрез
              </label>
              <ContextualHelpButton helpKey="bleedMm" />
            </span>
            {defaultsCtrl && (
              <DefaultSettingControl
                compact
                label="Вылет под обрез"
                currentValues={{ bleedMm: settings.bleedMm }}
                userValues={
                  fmtUser?.bleedMm !== undefined ? { bleedMm: fmtUser.bleedMm } : undefined
                }
                factoryValues={{ bleedMm: fmtFactory.bleedMm }}
                hasUserDefault={fmtUser?.bleedMm !== undefined}
                onPinCurrent={() =>
                  defaultsCtrl.onPinFormat(
                    settings.formatId,
                    { bleedMm: settings.bleedMm },
                    'Вылет под обрез'
                  )
                }
                onApplyValue={(patch) => onUpdateSettings(patch as Partial<BookletSettings>)}
                onClearUserDefault={() =>
                  defaultsCtrl.onResetFormat(settings.formatId, ['bleedMm'], 'Вылет под обрез')
                }
              />
            )}
          </div>
          <input
            id={`${idPrefix}-bleed`}
            type="number"
            min={0}
            max={BLEED_MAX_MM}
            step={0.5}
            value={settings.bleedMm}
            onChange={(e) =>
              onUpdateSettings({
                bleedMm: Number(
                  clampNumber(parseFloat(e.target.value) || 0, 0, BLEED_MAX_MM).toFixed(1)
                ),
              })
            }
            className="w-full h-8 px-2.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
          />
        </div>
      </div>

      <p className="text-[11px] text-[#6B6760] dark:text-[#8E8E98] leading-relaxed font-mono-tabular">
        Сдвиг на центральном развороте: +{geom.totalCreepMm} мм · Формат до обреза:{' '}
        {(geom.sheetWidthMm + settings.bleedMm * 2).toFixed(1)}×
        {(geom.sheetHeightMm + settings.bleedMm * 2).toFixed(1)} мм
      </p>
    </div>
  );
};
