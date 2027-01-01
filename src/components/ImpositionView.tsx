import React, { useMemo } from 'react';
import { Printer, Scissors } from 'lucide-react';
import {
  PAPER_FORMATS,
  SIGNATURE_SIZE_OPTIONS,
  type BookletSettings,
  type ChapbookPage,
} from '../types/chapbook';
import {
  computePrintGeometry,
  computeSheetTrimDimensions,
  computeSignaturePlan,
  getEffectiveCreepMode,
  resolvePageStyle,
} from '../utils/imposition';
import { A4FitStudioPanel } from './A4FitStudioPanel';
import {
  FormatAndVolumeControls,
  MarginsBleedControls,
} from './PrintLayoutFields';
import type { UserDefaultsController } from './DefaultSettingControl';

interface ImpositionViewProps {
  pages: ChapbookPage[];
  settings: BookletSettings;
  onUpdateSettings: (patch: Partial<BookletSettings>) => void;
  onChangeSheetCount: (newSheetCount: number) => void;
  onSelectPageAndEdit: (pageNumber: number) => void;
  onOpenPdfExport: () => void;
  guidedHintsEnabled?: boolean;
  defaultsCtrl?: UserDefaultsController;
}

interface MiniImposedHalfProps {
  page: ChapbookPage;
  settings: BookletSettings;
  side: 'left' | 'right';
  creepOffsetMm: number;
  onClick: () => void;
}

const MiniImposedHalf: React.FC<MiniImposedHalfProps> = ({
  page,
  settings,
  side,
  creepOffsetMm,
  onClick,
}) => {
  const resolved = resolvePageStyle(page, settings);
  const previewLines = page.body
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .slice(0, 5);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Редактировать страницу ${page.pageNumber}`}
      className="relative flex-1 h-full p-2.5 flex flex-col justify-between text-left overflow-hidden group cursor-pointer transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-[#C85A32]"
      style={{
        backgroundColor: resolved.backgroundColor,
        color: resolved.textColor,
        fontFamily: resolved.cssFontFamily,
        paddingLeft: side === 'left' ? `${10 + creepOffsetMm * 1.4}px` : '10px',
        paddingRight: side === 'right' ? `${10 + creepOffsetMm * 1.4}px` : '10px',
      }}
    >
      <div className="flex items-center justify-between gap-1 text-[9px] font-mono-tabular opacity-60">
        <span>Стр. {page.pageNumber}</span>
        <span className="truncate opacity-0 group-hover:opacity-100 transition-opacity text-[#C85A32]">
          Править →
        </span>
      </div>

      <div
        className={`my-auto space-y-1 overflow-hidden ${
          resolved.align === 'center'
            ? 'text-center'
            : resolved.align === 'right'
              ? 'text-right'
              : 'text-left'
        }`}
      >
        {page.title && (
          <div className="text-[11px] font-semibold leading-tight truncate">
            {page.title}
          </div>
        )}
        {previewLines.length > 0 ? (
          <div className="text-[8.5px] leading-snug opacity-80 space-y-0.5">
            {previewLines.map((line, idx) => (
              <div key={idx} className="truncate">
                {line}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-[9px] italic opacity-35">
            {page.kind === 'blank' ? 'Пустая полоса' : 'Без текста'}
          </div>
        )}
      </div>

      <div className="text-[8px] font-mono-tabular text-center opacity-50">
        {resolved.showPageNumber ? page.pageNumber : ''}
      </div>
    </button>
  );
};

export const ImpositionView: React.FC<ImpositionViewProps> = ({
  pages,
  settings,
  onUpdateSettings,
  onChangeSheetCount,
  onSelectPageAndEdit,
  onOpenPdfExport,
  guidedHintsEnabled = true,
  defaultsCtrl,
}) => {
  const creepMode = getEffectiveCreepMode(settings);
  const signaturePlan = useMemo(
    () =>
      computeSignaturePlan(
        pages.length,
        settings.signatureSizePages,
        settings.creepPerSheetMm
      ),
    [pages.length, settings.signatureSizePages, settings.creepPerSheetMm]
  );
  const sheets = useMemo(
    () =>
      signaturePlan.flatMap((group) =>
        group.sheets.map((s) => ({
          ...s,
          signatureIndex: group.signatureIndex,
          signatureCount: signaturePlan.length,
        }))
      ),
    [signaturePlan]
  );

  const geom = useMemo(
    () => computePrintGeometry(settings, { includeBleed: true, includeCropMarks: settings.showCropMarks }),
    [settings]
  );

  const pageMap = useMemo(() => new Map(pages.map((p) => [p.pageNumber, p])), [pages]);
  const formatMeta = PAPER_FORMATS.find((f) => f.id === settings.formatId);

  return (
    <div className="flex-1 overflow-y-auto bg-[#F6F5F1] dark:bg-[#0B0B0D]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-8">
        {/* Header & Print Spec Row */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#DDD9CE] dark:border-[#222228]">
          <div className="space-y-1.5">
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-[#171717] dark:text-[#F4F4F2]">
              Автоматический спуск полос в накидку
            </h1>
            <p className="text-sm text-[#5C5952] dark:text-[#9E9EA8] max-w-2xl">
              Листы складываются пополам и вкладываются друг в друга под скобу. Нажмите на любую полосу, чтобы сразу перейти к её редактированию.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPdfExport}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Экспорт PDF для типографии</span>
          </button>
        </div>

        {/* Clean Unboxed Prepress Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pb-6 border-b border-[#DDD9CE] dark:border-[#222228]">
          <div>
            <div className="text-xs text-[#6B6760] dark:text-[#8E8E98]">Печатный лист</div>
            <div className="mt-1 text-lg font-mono-tabular font-semibold">
              {geom.sheetWidthMm} × {geom.sheetHeightMm} мм
            </div>
            <div className="text-xs text-[#6B6760] dark:text-[#8E8E98] mt-0.5">
              {formatMeta?.shortLabel || 'Произвольный'}
            </div>
          </div>

          <div>
            <div className="text-xs text-[#6B6760] dark:text-[#8E8E98]">Готовая полоса</div>
            <div className="mt-1 text-lg font-mono-tabular font-semibold">
              {geom.pageWidthMm} × {geom.pageHeightMm} мм
            </div>
            <div className="text-xs text-[#6B6760] dark:text-[#8E8E98] mt-0.5">
              После сгиба и обреза
            </div>
          </div>

          <div>
            <div className="text-xs text-[#6B6760] dark:text-[#8E8E98]">Объём тетради</div>
            <div className="mt-1 text-lg font-mono-tabular font-semibold">
              {settings.sheetCount} лист. · {pages.length} стр.
            </div>
            <div className="text-xs text-[#6B6760] dark:text-[#8E8E98] mt-0.5">
              {sheets.length * 2} печатные стороны
            </div>
          </div>

          <div>
            <div className="text-xs text-[#6B6760] dark:text-[#8E8E98]">Вылет и сдвиг (creep)</div>
            <div className="mt-1 text-lg font-mono-tabular font-semibold">
              +{settings.bleedMm} мм · +{geom.totalCreepMm} мм
            </div>
            <div className="text-xs text-[#6B6760] dark:text-[#8E8E98] mt-0.5">
              Компенсация сгиба {settings.creepPerSheetMm} мм/лист
            </div>
          </div>
        </div>

        {/* Duplex Printing Instruction Line */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#4A4741] dark:text-[#B4B4BE]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#171717] dark:text-[#EDEDEA]">
            <Scissors className="w-3.5 h-3.5 text-[#C85A32]" />
            Памятка для печати:
          </span>
          <span>Двусторонняя печать с переворотом по короткому краю</span>
          <span aria-hidden="true">·</span>
          <span>Масштаб 100% (без подгонки)</span>
          <span aria-hidden="true">·</span>
          <span>Лист 1 — внешняя обложка, лист {sheets.length} — центральный разворот</span>
        </div>

        {/* Shared Print Core: Format, Volume, Bleed & Collapsible Margins */}
        <section
          aria-label="Формат, объём и поля тетради"
          className="p-4 sm:p-5 rounded-xl border border-[#DDD9CE] dark:border-[#262630] bg-white dark:bg-[#131317] space-y-4"
        >
          <FormatAndVolumeControls
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            onChangeSheetCount={onChangeSheetCount}
            idPrefix="imposition"
            layout="row"
            defaultsCtrl={defaultsCtrl}
          />
          <MarginsBleedControls
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            idPrefix="imposition"
            showCreepInput={false}
            collapsibleMargins
            defaultsCtrl={defaultsCtrl}
          />
          <div className="pt-3 border-t border-[#E6E3DA] dark:border-[#24242E] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-[#171717] dark:text-[#EDEDEA]">
                Сшивка тетрадями (многотетрадный блок)
              </div>
              <div className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">
                {signaturePlan.length > 1
                  ? `${signaturePlan.length} тетрад.: ${signaturePlan
                      .map((g) => `Т${g.signatureIndex} (стр. ${g.startPage}–${g.endPage})`)
                      .join(', ')}`
                  : 'Одна тетрадь на скобу (рекомендуется до 48–60 стр.)'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SIGNATURE_SIZE_OPTIONS.map((size) => {
                const active = (settings.signatureSizePages || 0) === size;
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => onUpdateSettings({ signatureSizePages: size })}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#C85A32] dark:text-[#F08860]'
                        : 'border-[#DDD9CE] dark:border-[#2A2A34] text-[#5C5952] dark:text-[#A1A1AA] hover:border-[#C85A32]/50'
                    }`}
                  >
                    {size === 0 ? '1 тетрадь' : `по ${size} стр.`}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Interactive A4 Fit Studio & Cut Lines Configurator */}
        <A4FitStudioPanel
          pages={pages}
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          guidedHintsEnabled={guidedHintsEnabled}
          defaultsCtrl={defaultsCtrl}
        />

        {/* Physical Sheets List */}
        <div className="space-y-6">
          {sheets.map((sheet, idx) => {
            const makeBlankFallback = (num: number): ChapbookPage => ({
              pageNumber: num,
              kind: 'blank',
              title: '',
              epigraph: '',
              body: '',
              footerNote: '',
              style: {},
            });
            const frontLeft = sheet.front.leftPage > 0 ? pageMap.get(sheet.front.leftPage) || makeBlankFallback(sheet.front.leftPage) : makeBlankFallback(0);
            const frontRight = sheet.front.rightPage > 0 ? pageMap.get(sheet.front.rightPage) || makeBlankFallback(sheet.front.rightPage) : makeBlankFallback(0);
            const backLeft = sheet.back.leftPage > 0 ? pageMap.get(sheet.back.leftPage) || makeBlankFallback(sheet.back.leftPage) : makeBlankFallback(0);
            const backRight = sheet.back.rightPage > 0 ? pageMap.get(sheet.back.rightPage) || makeBlankFallback(sheet.back.rightPage) : makeBlankFallback(0);
            const sheetTrim = computeSheetTrimDimensions(settings, sheet.creepOffsetMm, creepMode);

            return (
              <section
                key={`${sheet.signatureIndex}-${sheet.sheetIndex}-${idx}`}
                className="p-4 sm:p-5 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-[#171717] dark:text-[#F4F4F2]">
                      {sheet.signatureCount > 1
                        ? `Тетрадь ${sheet.signatureIndex} · лист ${sheet.sheetIndex}`
                        : `Лист ${sheet.sheetIndex} из ${sheets.length}`}
                    </span>
                    <span aria-hidden="true" className="text-[#8E8E98]">·</span>
                    <span className="text-[#6B6760] dark:text-[#9A9AA6]">
                      {sheet.sheetIndex === 1
                        ? 'Внешний лист тетради'
                        : sheet.isCenterfold
                          ? 'Центральный разворот (под скобу/нить)'
                          : 'Внутренний лист'}
                    </span>
                  </div>
                  <div className="font-mono-tabular text-[#6B6760] dark:text-[#9A9AA6]">
                    {creepMode === 'trim-width'
                      ? `${sheetTrim.sheetWidthMm.toFixed(1)}×${sheetTrim.sheetHeightMm.toFixed(0)} мм (−${sheetTrim.widthReductionMm.toFixed(1)} мм)`
                      : `Сдвиг на сгиб: +${sheet.creepOffsetMm.toFixed(2)} мм`}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Front Side */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#6B6760] dark:text-[#9A9AA6] font-mono-tabular">
                      <span>Лицевая сторона</span>
                      <span>
                        Стр. {sheet.front.leftPage} | {sheet.front.rightPage}
                      </span>
                    </div>
                    <div
                      className="relative w-full rounded-md border border-dashed border-[#C85A32]/50 p-1.5 bg-[#EAE6DC]/60 dark:bg-[#1C1C22]"
                      style={{
                        aspectRatio: `${geom.sheetWidthMm} / ${geom.sheetHeightMm}`,
                      }}
                    >
                      <div className="w-full h-full flex border border-black/20 dark:border-white/15 overflow-hidden shadow-xs">
                        <MiniImposedHalf
                          page={frontLeft}
                          settings={settings}
                          side="left"
                          creepOffsetMm={sheet.creepOffsetMm}
                          onClick={() => onSelectPageAndEdit(frontLeft.pageNumber)}
                        />
                        <div className="w-0 border-l border-dashed border-[#C85A32]/75 shrink-0" />
                        <MiniImposedHalf
                          page={frontRight}
                          settings={settings}
                          side="right"
                          creepOffsetMm={sheet.creepOffsetMm}
                          onClick={() => onSelectPageAndEdit(frontRight.pageNumber)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Back Side */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#6B6760] dark:text-[#9A9AA6] font-mono-tabular">
                      <span>Оборотная сторона</span>
                      <span>
                        Стр. {sheet.back.leftPage} | {sheet.back.rightPage}
                      </span>
                    </div>
                    <div
                      className="relative w-full rounded-md border border-dashed border-[#C85A32]/50 p-1.5 bg-[#EAE6DC]/60 dark:bg-[#1C1C22]"
                      style={{
                        aspectRatio: `${geom.sheetWidthMm} / ${geom.sheetHeightMm}`,
                      }}
                    >
                      <div className="w-full h-full flex border border-black/20 dark:border-white/15 overflow-hidden shadow-xs">
                        <MiniImposedHalf
                          page={backLeft}
                          settings={settings}
                          side="left"
                          creepOffsetMm={sheet.creepOffsetMm}
                          onClick={() => onSelectPageAndEdit(backLeft.pageNumber)}
                        />
                        <div className="w-0 border-l border-dashed border-[#C85A32]/75 shrink-0" />
                        <MiniImposedHalf
                          page={backRight}
                          settings={settings}
                          side="right"
                          creepOffsetMm={sheet.creepOffsetMm}
                          onClick={() => onSelectPageAndEdit(backRight.pageNumber)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};
