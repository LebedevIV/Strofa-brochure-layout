import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Contrast,
  Eye,
  EyeOff,
  FileText,
  Palette,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  PAPER_TINTS,
  type BookletSettings,
  type ChapbookPage,
  type CollaboratorPresence,
} from '../types/chapbook';
import {
  computePrintGeometry,
  getBookletSpreads,
  getPageSheetPosition,
  resolvePageMargins,
  resolvePageStyle,
} from '../utils/imposition';
import { detectHorizontalSwipe } from '../utils/mobileGestures';
import { getContrastInkForBackground } from '../utils/printPaper';

interface WysiwygPageCanvasProps {
  pages: ChapbookPage[];
  settings: BookletSettings;
  activePageNumber: number;
  onSelectPage: (pageNumber: number) => void;
  onUpdatePage: (pageNumber: number, patch: Partial<ChapbookPage>) => void;
  onUpdateSettings?: (patch: Partial<BookletSettings>) => void;
  viewMode: 'spread' | 'single';
  onViewModeChange: (mode: 'spread' | 'single') => void;
  showGuides: boolean;
  onToggleGuides: () => void;
  grayscalePreview?: boolean;
  onToggleGrayscalePreview?: () => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  collaborators: CollaboratorPresence[];
  currentUid?: string | null;
}

interface EditablePaperSheetProps {
  page: ChapbookPage;
  settings: BookletSettings;
  side: 'left' | 'right';
  isActive: boolean;
  pxPerMm: number;
  showGuides: boolean;
  creepOffsetMm: number;
  onSelect: () => void;
  onUpdate: (patch: Partial<ChapbookPage>) => void;
  activeCollaborators: CollaboratorPresence[];
}

function renderOrnamentNode(ornament: string, accentColor: string, fontSizePx: number) {
  if (ornament === 'none' || ornament === 'frame') return null;
  if (ornament === 'asterism') {
    return (
      <div
        className="select-none leading-none my-1"
        style={{ color: accentColor, fontSize: `${Math.max(10, fontSizePx * 1.1)}px` }}
        aria-hidden="true"
      >
        ⁂
      </div>
    );
  }
  if (ornament === 'fleuron') {
    return (
      <div
        className="select-none leading-none my-1"
        style={{ color: accentColor, fontSize: `${Math.max(11, fontSizePx * 1.25)}px` }}
        aria-hidden="true"
      >
        ❦
      </div>
    );
  }
  if (ornament === 'diamond') {
    return (
      <div className="flex items-center justify-center gap-2 my-2 select-none" aria-hidden="true">
        <span className="h-px w-8 opacity-55" style={{ backgroundColor: accentColor }} />
        <span className="text-[10px]" style={{ color: accentColor }}>
          ◆
        </span>
        <span className="h-px w-8 opacity-55" style={{ backgroundColor: accentColor }} />
      </div>
    );
  }
  if (ornament === 'rule') {
    return (
      <div className="my-2 select-none" aria-hidden="true">
        <span
          className="inline-block h-px w-14 opacity-60 align-middle"
          style={{ backgroundColor: accentColor }}
        />
      </div>
    );
  }
  return null;
}

function formatGuideMm(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

const EditablePaperSheet: React.FC<EditablePaperSheetProps> = ({
  page,
  settings,
  side,
  isActive,
  pxPerMm,
  showGuides,
  creepOffsetMm,
  onSelect,
  onUpdate,
  activeCollaborators,
}) => {
  const geom = computePrintGeometry(settings, { includeBleed: true });
  const resolved = resolvePageStyle(page, settings);
  const pageMargins = resolvePageMargins(page, settings);

  const widthPx = Math.round(geom.pageWidthMm * pxPerMm);
  const heightPx = Math.round(geom.pageHeightMm * pxPerMm);
  const bleedPx = Math.round(settings.bleedMm * pxPerMm);

  const marginLeftMm =
    side === 'left'
      ? Math.max(2, pageMargins.outerMm + creepOffsetMm)
      : Math.max(2, pageMargins.innerMm - creepOffsetMm);
  const marginRightMm =
    side === 'left'
      ? Math.max(2, pageMargins.innerMm - creepOffsetMm)
      : Math.max(2, pageMargins.outerMm + creepOffsetMm);
  const leftIsOverridden = side === 'left' ? pageMargins.overridden.outer : pageMargins.overridden.inner;
  const rightIsOverridden = side === 'right' ? pageMargins.overridden.outer : pageMargins.overridden.inner;

  const padTop = Math.round(pageMargins.topMm * pxPerMm);
  const padBottom = Math.round(pageMargins.bottomMm * pxPerMm);
  const padLeft = Math.round(marginLeftMm * pxPerMm);
  const padRight = Math.round(marginRightMm * pxPerMm);

  const guidePillClass = (overridden: boolean) =>
    overridden
      ? 'text-[9.5px] leading-none font-mono-tabular font-bold px-1.5 py-0.5 rounded-xs bg-[#FFF1EB] dark:bg-[#3A1E13] text-[#B83A14] dark:text-[#FF9566] border border-[#C85A32] shadow-xs whitespace-nowrap select-none'
      : 'text-[9px] leading-none font-mono-tabular px-1 py-0.5 rounded-xs bg-white/88 text-[#1D4ED8] whitespace-nowrap select-none';

  const ptToPx = (pt: number) => Math.max(4.5, pt * 0.352778 * pxPerMm);
  const bodyFontPx = ptToPx(resolved.fontSizePt);
  const titleFontPx = ptToPx(resolved.titleFontSizePt);
  const epigraphFontPx = ptToPx(Math.max(3.4, resolved.fontSizePt * 0.88));
  const noteFontPx = ptToPx(Math.max(3.2, resolved.fontSizePt * 0.82));
  const headerFontPx = ptToPx(Math.min(7.5, Math.max(3.0, resolved.fontSizePt * 0.72)));
  const pageNumberFontPx = ptToPx(Math.min(8.5, Math.max(3.2, resolved.fontSizePt * 0.82)));
  const globalFooterFontPx = ptToPx(Math.min(7.5, Math.max(3.0, resolved.fontSizePt * 0.72)));

  const justifyClass =
    resolved.verticalAlign === 'center'
      ? 'justify-center'
      : resolved.verticalAlign === 'bottom'
        ? 'justify-end'
        : 'justify-start';

  const alignClass =
    resolved.align === 'center'
      ? 'text-center items-center'
      : resolved.align === 'right'
        ? 'text-right items-end'
        : 'text-left items-start';

  const contentBoxRef = useRef<HTMLDivElement | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  const spineGradient =
    side === 'left'
      ? 'linear-gradient(to left, rgba(0,0,0,0.14) 0%, rgba(0,0,0,0.03) 12%, transparent 22%)'
      : 'linear-gradient(to right, rgba(0,0,0,0.14) 0%, rgba(0,0,0,0.03) 12%, transparent 22%)';

  // Auto-size textarea for center/bottom vertical alignment (matching PDF & 3D 1:1) and detect safe-box text overflow
  useLayoutEffect(() => {
    const textarea = bodyTextareaRef.current;
    const contentBox = contentBoxRef.current;
    if (!textarea || !contentBox) {
      setIsOverflowing(false);
      return;
    }

    if (resolved.verticalAlign === 'top') {
      textarea.style.height = '';
    } else {
      textarea.style.height = 'auto';
      const innerAvailable = Math.max(
        36,
        contentBox.clientHeight - padTop - padBottom
      );
      const naturalH = Math.max(Math.ceil(bodyFontPx * resolved.lineHeight * 1.3), textarea.scrollHeight);
      textarea.style.height = `${Math.min(naturalH, innerAvailable)}px`;
    }

    const overflow =
      textarea.scrollHeight > textarea.clientHeight + 3 ||
      contentBox.scrollHeight > contentBox.clientHeight + 3;
    setIsOverflowing(overflow);
  }, [
    page.body,
    page.title,
    page.epigraph,
    page.footerNote,
    page.kind,
    resolved.verticalAlign,
    resolved.fontSizePt,
    resolved.titleFontSizePt,
    resolved.lineHeight,
    resolved.fontFamily,
    resolved.letterSpacingEm,
    pxPerMm,
    padTop,
    padBottom,
    bodyFontPx,
  ]);

  return (
    <div
      className="relative shrink-0 transition-shadow duration-150"
      style={{ width: `${widthPx}px`, height: `${heightPx}px` }}
      onClick={onSelect}
    >
      {/* Bleed boundary overlay outside trim when guides enabled */}
      {showGuides && settings.bleedMm > 0 && (
        <div
          className="pointer-events-none absolute border border-dashed border-[#C85A32]/65 z-20"
          style={{
            top: `-${bleedPx}px`,
            bottom: `-${bleedPx}px`,
            left: side === 'left' ? `-${bleedPx}px` : '0px',
            right: side === 'right' ? `-${bleedPx}px` : '0px',
          }}
        >
          {widthPx >= 150 && (
            <span
              aria-hidden="true"
              className={`absolute -top-3.5 text-[9px] leading-none font-mono-tabular px-1 py-0.5 rounded-xs bg-[#F6F5F1]/90 dark:bg-[#14141A]/90 text-[#C85A32] dark:text-[#F08860] whitespace-nowrap select-none ${
                side === 'left' ? 'left-0' : 'right-0'
              }`}
            >
              Вылет {formatGuideMm(settings.bleedMm)} мм
            </span>
          )}
        </div>
      )}

      {/* Collaborator presence indicator cleanly above page */}
      {activeCollaborators.length > 0 && (
        <div className="absolute -top-6 left-0 right-0 flex items-center justify-between text-[11px] font-medium pointer-events-none">
          <span className="truncate" style={{ color: activeCollaborators[0].color }}>
            Редактирует: {activeCollaborators.map((c) => c.displayName).join(', ')}
          </span>
        </div>
      )}

      {/* Physical trimmed paper surface */}
      <div
        className={`relative w-full h-full overflow-hidden transition-all duration-150 ${
          isActive
            ? 'ring-2 ring-[#C85A32] shadow-2xl'
            : 'ring-1 ring-black/15 dark:ring-white/15 shadow-lg opacity-95 hover:opacity-100'
        }`}
        style={{
          backgroundColor: resolved.backgroundColor,
          color: resolved.textColor,
          fontFamily: resolved.cssFontFamily,
          letterSpacing: `${resolved.letterSpacingEm}em`,
        }}
      >
        {/* Subtle book-fold spine shadow */}
        <div
          className="pointer-events-none absolute inset-0 z-10"
          style={{ background: spineGradient }}
        />

        {/* Background / Full-Bleed Illustration Layer */}
        {page.illustration?.dataUrl &&
          (page.illustration.placement === 'background' ||
            page.illustration.placement === 'full-bleed') && (
            <img
              src={page.illustration.dataUrl}
              alt={page.illustration.caption || `Иллюстрация страницы ${page.pageNumber}`}
              className="pointer-events-none absolute inset-0 w-full h-full object-cover z-0 select-none"
              style={{ opacity: page.illustration.opacity }}
            />
          )}

        {/* Classic Frame Ornament */}
        {resolved.ornament === 'frame' && (
          <div
            className="pointer-events-none absolute z-10 border"
            style={{
              top: `${Math.round(Math.min(pageMargins.outerMm, pageMargins.topMm) * 0.65 * pxPerMm)}px`,
              bottom: `${Math.round(Math.min(pageMargins.outerMm, pageMargins.topMm) * 0.65 * pxPerMm)}px`,
              left: `${Math.round(Math.min(pageMargins.outerMm, pageMargins.topMm) * 0.65 * pxPerMm)}px`,
              right: `${Math.round(Math.min(pageMargins.outerMm, pageMargins.topMm) * 0.65 * pxPerMm)}px`,
              borderColor: resolved.accentColor,
              opacity: 0.45,
            }}
          />
        )}

        {/* Safe margin guide overlay with live mm dimension labels */}
        {showGuides && (
          <div
            data-testid={`margin-guide-${page.pageNumber}`}
            className={`pointer-events-none absolute z-20 ${
              pageMargins.hasAnyOverride
                ? 'border-[1.5px] border-dashed border-[#C85A32]/75'
                : 'border border-dashed border-[#3B82F6]/50'
            }`}
            style={{
              top: `${padTop}px`,
              bottom: `${padBottom}px`,
              left: `${padLeft}px`,
              right: `${padRight}px`,
            }}
          >
            {widthPx >= 140 && heightPx >= 160 && (
              <>
                <span
                  aria-hidden="true"
                  data-overridden={pageMargins.overridden.top ? 'true' : 'false'}
                  className={`absolute left-1/2 bottom-full mb-0.5 -translate-x-1/2 ${guidePillClass(pageMargins.overridden.top)}`}
                  title={`Верхнее поле: ${formatGuideMm(pageMargins.topMm)} мм${pageMargins.overridden.top ? ' (индивидуальное)' : ''}`}
                >
                  {pageMargins.overridden.top ? '● ' : ''}
                  {formatGuideMm(pageMargins.topMm)} мм
                </span>
                <span
                  aria-hidden="true"
                  data-overridden={pageMargins.overridden.bottom ? 'true' : 'false'}
                  className={`absolute left-1/2 top-full mt-0.5 -translate-x-1/2 ${guidePillClass(pageMargins.overridden.bottom)}`}
                  title={`Нижнее поле: ${formatGuideMm(pageMargins.bottomMm)} мм${pageMargins.overridden.bottom ? ' (индивидуальное)' : ''}`}
                >
                  {pageMargins.overridden.bottom ? '● ' : ''}
                  {formatGuideMm(pageMargins.bottomMm)} мм
                </span>
                <span
                  aria-hidden="true"
                  data-overridden={leftIsOverridden ? 'true' : 'false'}
                  className={`absolute top-1/2 right-full mr-0.5 -translate-y-1/2 ${guidePillClass(leftIsOverridden)}`}
                  title={`${side === 'left' ? 'Внешнее поле' : 'Внутреннее (корешок)'}: ${formatGuideMm(marginLeftMm)} мм${leftIsOverridden ? ' (индивидуальное)' : ''}`}
                >
                  {leftIsOverridden ? '● ' : ''}
                  {formatGuideMm(marginLeftMm)}
                </span>
                <span
                  aria-hidden="true"
                  data-overridden={rightIsOverridden ? 'true' : 'false'}
                  className={`absolute top-1/2 left-full ml-0.5 -translate-y-1/2 ${guidePillClass(rightIsOverridden)}`}
                  title={`${side === 'right' ? 'Внешнее поле' : 'Внутреннее (корешок)'}: ${formatGuideMm(marginRightMm)} мм${rightIsOverridden ? ' (индивидуальное)' : ''}`}
                >
                  {rightIsOverridden ? '● ' : ''}
                  {formatGuideMm(marginRightMm)}
                </span>
              </>
            )}
          </div>
        )}

        {/* Running Header (колонтитул) */}
        {resolved.showHeader && resolved.headerText.trim() && (
          <div
            className="pointer-events-none absolute z-10 italic truncate opacity-55 leading-none"
            style={{
              top: `${Math.round(Math.max(1.2, pageMargins.topMm * 0.28) * pxPerMm)}px`,
              left: `${padLeft}px`,
              right: `${padRight}px`,
              fontSize: `${headerFontPx}px`,
              textAlign: side === 'left' ? 'left' : 'right',
            }}
          >
            {resolved.headerText}
          </div>
        )}

        {/* Editable WYSIWYG Content Box */}
        <div
          ref={contentBoxRef}
          className={`relative z-10 w-full h-full flex flex-col overflow-hidden ${justifyClass} ${alignClass}`}
          style={{
            paddingTop: `${padTop}px`,
            paddingBottom: `${padBottom}px`,
            paddingLeft: `${padLeft}px`,
            paddingRight: `${padRight}px`,
          }}
        >
          {/* Top Vignette Illustration */}
          {page.illustration?.dataUrl && page.illustration.placement === 'top' && (
            <div
              className="w-full flex mb-2 shrink-0 pointer-events-none select-none"
              style={{
                justifyContent:
                  resolved.align === 'left'
                    ? 'flex-start'
                    : resolved.align === 'right'
                      ? 'flex-end'
                      : 'center',
              }}
            >
              <img
                src={page.illustration.dataUrl}
                alt={page.illustration.caption || `Виньетка страницы ${page.pageNumber}`}
                className="object-contain max-h-[38%] rounded-xs"
                style={{
                  width: `${Math.max(20, Math.min(100, page.illustration.scalePercent))}%`,
                  maxHeight: `${Math.round((heightPx - padTop - padBottom) * 0.4)}px`,
                  opacity: page.illustration.opacity,
                }}
              />
            </div>
          )}

          {/* Page Title */}
          {(page.kind !== 'blank' || page.title) && (
            <input
              type="text"
              value={page.title}
              onFocus={onSelect}
              onChange={(e) => onUpdate({ title: e.target.value })}
              placeholder={
                page.kind === 'cover'
                  ? 'Название книги…'
                  : page.kind === 'poem'
                    ? 'Заголовок стихотворения…'
                    : ''
              }
              aria-label={`Заголовок страницы ${page.pageNumber}`}
              className="w-full bg-transparent outline-none font-semibold placeholder:opacity-25 focus:bg-black/[0.03] rounded px-0.5 transition-colors"
              style={{
                fontFamily: resolved.cssHeadingFontFamily,
                fontSize: `${titleFontPx}px`,
                lineHeight: 1.24,
                textAlign: resolved.align,
                color: resolved.textColor,
              }}
            />
          )}

          {/* Ornament under title */}
          {page.title.trim().length > 0 &&
            renderOrnamentNode(resolved.ornament, resolved.accentColor, bodyFontPx)}

          {/* Epigraph */}
          {(page.epigraph || page.kind === 'cover' || page.kind === 'title' || page.kind === 'epigraph') && (
            <textarea
              value={page.epigraph}
              onFocus={onSelect}
              onChange={(e) => onUpdate({ epigraph: e.target.value })}
              placeholder={page.kind === 'cover' ? 'Подзаголовок…' : 'Эпиграф…'}
              rows={Math.max(1, page.epigraph.split('\n').length)}
              aria-label={`Эпиграф страницы ${page.pageNumber}`}
              className="w-full bg-transparent outline-none resize-none italic opacity-80 placeholder:opacity-25 focus:bg-black/[0.03] rounded px-0.5 mt-1 mb-1.5 overflow-hidden"
              style={{
                fontSize: `${epigraphFontPx}px`,
                lineHeight: 1.35,
                textAlign:
                  page.kind === 'poem' && resolved.align === 'left' ? 'right' : resolved.align,
                color: resolved.textColor,
              }}
            />
          )}

          {/* Poem Body (WYSIWYG Textarea) */}
          {page.kind !== 'blank' ? (
            <textarea
              ref={bodyTextareaRef}
              value={page.body}
              onFocus={onSelect}
              onChange={(e) => onUpdate({ body: e.target.value })}
              placeholder={
                page.kind === 'poem'
                  ? 'Введите строки стихотворения…'
                  : page.kind === 'cover'
                    ? 'Имя автора…'
                    : 'Текст полосы…'
              }
              aria-label={`Текст страницы ${page.pageNumber}`}
              className={`w-full bg-transparent outline-none resize-none placeholder:opacity-25 focus:bg-black/[0.03] rounded px-0.5 mt-1 overflow-y-auto ${
                resolved.verticalAlign === 'top' ? 'flex-1 min-h-[48px]' : 'shrink min-h-[28px]'
              }`}
              style={{
                fontSize: `${bodyFontPx}px`,
                lineHeight: resolved.lineHeight,
                textAlign: resolved.align,
                color: resolved.textColor,
              }}
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center opacity-35 text-xs gap-2">
              <span>Пустая полоса (форзац / пауза)</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({ kind: 'poem' });
                }}
                className="underline hover:opacity-80 cursor-pointer"
              >
                Сделать страницей стиха
              </button>
            </div>
          )}

          {/* Ornament below body when no title */}
          {page.title.trim().length === 0 &&
            page.body.trim().length > 0 &&
            renderOrnamentNode(resolved.ornament, resolved.accentColor, bodyFontPx)}

          {/* Bottom Vignette Illustration */}
          {page.illustration?.dataUrl && page.illustration.placement === 'bottom' && (
            <div
              className="w-full flex mt-2 shrink-0 pointer-events-none select-none"
              style={{
                justifyContent:
                  resolved.align === 'left'
                    ? 'flex-start'
                    : resolved.align === 'right'
                      ? 'flex-end'
                      : 'center',
              }}
            >
              <img
                src={page.illustration.dataUrl}
                alt={page.illustration.caption || `Виньетка страницы ${page.pageNumber}`}
                className="object-contain rounded-xs"
                style={{
                  width: `${Math.max(20, Math.min(100, page.illustration.scalePercent))}%`,
                  maxHeight: `${Math.round((heightPx - padTop - padBottom) * 0.36)}px`,
                  opacity: page.illustration.opacity,
                }}
              />
            </div>
          )}

          {/* Footer Note / Date */}
          {page.kind !== 'blank' && (
            <input
              type="text"
              value={page.footerNote}
              onFocus={onSelect}
              onChange={(e) => onUpdate({ footerNote: e.target.value })}
              placeholder={page.kind === 'poem' ? 'Дата или подпись…' : ''}
              aria-label={`Подпись страницы ${page.pageNumber}`}
              className="w-full bg-transparent outline-none italic opacity-70 placeholder:opacity-20 focus:bg-black/[0.03] rounded px-0.5 mt-1"
              style={{
                fontSize: `${noteFontPx}px`,
                textAlign: page.kind === 'poem' ? 'right' : resolved.align,
                color: resolved.textColor,
              }}
            />
          )}
        </div>

        {/* Running Page Number or Global Footer (mirrors pageRenderer.ts 1:1) */}
        {resolved.showPageNumber ? (
          <div
            className="pointer-events-none absolute left-0 right-0 text-center opacity-60 z-10 font-mono-tabular leading-none"
            style={{
              bottom: `${Math.round(Math.max(1.2, pageMargins.bottomMm * 0.28) * pxPerMm)}px`,
              fontSize: `${pageNumberFontPx}px`,
            }}
          >
            {page.pageNumber}
          </div>
        ) : (
          settings.footerText.trim() &&
          page.kind !== 'cover' &&
          page.kind !== 'blank' && (
            <div
              className="pointer-events-none absolute left-0 right-0 text-center opacity-50 z-10 truncate px-3 leading-none"
              style={{
                bottom: `${Math.round(Math.max(1.2, pageMargins.bottomMm * 0.28) * pxPerMm)}px`,
                fontSize: `${globalFooterFontPx}px`,
              }}
            >
              {settings.footerText}
            </div>
          )
        )}
      </div>

      {/* Subtle page number caption & prepress alerts beneath the sheet */}
      <div
        className={`mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-[#6B6760] dark:text-[#8E8E98] font-mono-tabular whitespace-nowrap ${
          side === 'left' ? 'pl-1 pr-3' : 'pl-3 pr-1'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span>Стр. {page.pageNumber}</span>
          {pageMargins.hasAnyOverride && (
            <span
              data-testid={`custom-margin-badge-${page.pageNumber}`}
              className="text-[10px] font-bold text-[#B83A14] dark:text-[#FF9566] font-sans"
              title="На этой странице заданы индивидуальные поля — общие поля документа их не меняют"
            >
              ● инд. поля
            </span>
          )}
          {resolved.dropCap && resolved.align === 'left' && page.body.trim().length > 0 && (
            <span className="text-[10px] text-[#C85A32] dark:text-[#F08860] font-sans">
              Буквица
            </span>
          )}
        </div>
        {isOverflowing ? (
          <span
            className="inline-flex items-center gap-1 text-[10px] text-[#C43E2F] dark:text-[#F07163] font-sans font-medium truncate"
            title="Текст выходит за безопасные поля и может обрезаться в PDF — уменьшите кегль или перенесите часть строф"
          >
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span>Выходит за поля</span>
          </span>
        ) : (
          showGuides &&
          creepOffsetMm > 0 && <span>Сгиб +{creepOffsetMm.toFixed(2)} мм</span>
        )}
      </div>
    </div>
  );
};

export const WysiwygPageCanvas: React.FC<WysiwygPageCanvasProps> = ({
  pages,
  settings,
  activePageNumber,
  onSelectPage,
  onUpdatePage,
  onUpdateSettings,
  viewMode,
  onViewModeChange,
  showGuides,
  onToggleGuides,
  grayscalePreview = false,
  onToggleGrayscalePreview,
  zoom,
  onZoomChange,
  collaborators,
  currentUid,
}) => {
  const [paperMenuOpen, setPaperMenuOpen] = useState(false);
  const [paperScope, setPaperScope] = useState<'book' | 'page'>('book');
  const [paperPopoverPos, setPaperPopoverPos] = useState<{ top: number; left: number }>({
    top: 80,
    left: 16,
  });
  const paperBtnRef = useRef<HTMLButtonElement | null>(null);
  const paperPopoverRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!paperMenuOpen) return;
    const position = () => {
      const btn = paperBtnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const width = 264;
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left));
      setPaperPopoverPos({ top: rect.bottom + 6, left });
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [paperMenuOpen]);

  useEffect(() => {
    if (!paperMenuOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (paperBtnRef.current?.contains(target)) return;
      if (paperPopoverRef.current?.contains(target)) return;
      setPaperMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaperMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [paperMenuOpen]);

  const spreads = useMemo(() => getBookletSpreads(pages.length), [pages.length]);
  const currentSpreadIndex = useMemo(() => {
    const idx = spreads.findIndex(
      (s) => s.leftPage === activePageNumber || s.rightPage === activePageNumber
    );
    return idx >= 0 ? idx : 0;
  }, [spreads, activePageNumber]);

  const currentSpread = spreads[currentSpreadIndex] || spreads[0];
  const activePage = pages.find((p) => p.pageNumber === activePageNumber) || pages[0];

  const deskRef = useRef<HTMLDivElement | null>(null);
  const [deskWidth, setDeskWidth] = useState<number>(800);

  useEffect(() => {
    const el = deskRef.current;
    if (!el) return;
    const update = () => setDeskWidth(el.clientWidth || 800);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pageMap = useMemo(() => new Map(pages.map((p) => [p.pageNumber, p])), [pages]);
  const leftPageObj = currentSpread?.leftPage ? pageMap.get(currentSpread.leftPage) || null : null;
  const rightPageObj = currentSpread?.rightPage ? pageMap.get(currentSpread.rightPage) || null : null;

  const geom = computePrintGeometry(settings, { includeBleed: true });
  const pagesAcross = viewMode === 'spread' && leftPageObj && rightPageObj ? 2 : 1;
  const maxWidthPx = Math.max(240, deskWidth - 48);
  const widthBasedPxPerMm = maxWidthPx / (geom.pageWidthMm * pagesAcross);
  const heightBasedPxPerMm = 480 / Math.max(geom.pageHeightMm, 100);
  const basePxPerMm = Math.min(3.5, heightBasedPxPerMm, widthBasedPxPerMm);
  const pxPerMm = basePxPerMm * zoom;

  const getCreepForPage = (pageNum: number) =>
    getPageSheetPosition(pageNum, settings.sheetCount, settings.creepPerSheetMm)?.creepOffsetMm ?? 0;

  const otherCollaboratorsOnPage = (pageNum: number) =>
    collaborators.filter(
      (c) => c.uid !== currentUid && c.activePageNumber === pageNum
    );

  const touchStartRef = useRef<{
    x: number;
    y: number;
    atMs: number;
    blocked: boolean;
  } | null>(null);

  const handlePrev = () => {
    if (viewMode === 'single') {
      if (activePageNumber > 1) onSelectPage(activePageNumber - 1);
    } else if (currentSpreadIndex > 0) {
      const prev = spreads[currentSpreadIndex - 1];
      onSelectPage(prev.rightPage ?? prev.leftPage ?? 1);
    }
  };

  const handleNext = () => {
    if (viewMode === 'single') {
      if (activePageNumber < pages.length) onSelectPage(activePageNumber + 1);
    } else if (currentSpreadIndex < spreads.length - 1) {
      const next = spreads[currentSpreadIndex + 1];
      onSelectPage(next.leftPage ?? next.rightPage ?? pages.length);
    }
  };

  const handleDeskTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || zoom > 1.08) {
      touchStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    const isFocusedEditable =
      document.activeElement === target &&
      (target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT');
    const t = e.touches[0];
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      atMs: Date.now(),
      blocked: Boolean(isFocusedEditable),
    };
  };

  const handleDeskTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.blocked || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dir = detectHorizontalSwipe({
      dx: t.clientX - start.x,
      dy: t.clientY - start.y,
      durationMs: Date.now() - start.atMs,
    });
    if (dir === 'next') handleNext();
    else if (dir === 'prev') handlePrev();
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-[#EFECE5] dark:bg-[#0E0E11]">
      {/* Canvas Sub-Toolbar (compact single-row on phones with mobile Zoom) */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-[#DDD9CE] dark:border-[#222228] bg-[#F6F5F1] dark:bg-[#121216] overflow-x-auto">
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="hidden md:flex items-center p-0.5 rounded-lg bg-[#E6E3DA] dark:bg-[#1C1C22]">
            <button
              type="button"
              onClick={() => onViewModeChange('spread')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'spread'
                  ? 'bg-white dark:bg-[#2A2A33] text-[#171717] dark:text-white shadow-xs'
                  : 'text-[#625E57] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>Разворот</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('single')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'single'
                  ? 'bg-white dark:bg-[#2A2A33] text-[#171717] dark:text-white shadow-xs'
                  : 'text-[#625E57] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Полоса</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleGuides}
            title="Показать или скрыть направляющие полей и вылета"
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showGuides
                ? 'border-[#C85A32]/50 bg-[#C85A32]/10 text-[#C85A32] dark:text-[#E87A52]'
                : 'border-[#DDD9CE] dark:border-[#27272E] text-[#5C5952] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-white'
            }`}
          >
            {showGuides ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Поля и вылет</span>
            <span className="sm:hidden">Поля</span>
          </button>

          {onToggleGrayscalePreview && (
            <button
              type="button"
              onClick={onToggleGrayscalePreview}
              aria-pressed={grayscalePreview}
              title="Предпросмотр в оттенках серого (симуляция ч/б печати)"
              className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                grayscalePreview
                  ? 'border-[#171717] dark:border-[#EDEDEA] bg-[#171717] text-white dark:bg-[#EDEDEA] dark:text-[#111113]'
                  : 'border-[#DDD9CE] dark:border-[#27272E] text-[#5C5952] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-white'
              }`}
            >
              <Contrast className="w-3.5 h-3.5" />
              <span>Ч/Б</span>
            </button>
          )}

          {(() => {
            const activeBg = activePage?.style?.backgroundColor || settings.paperTint;
            const hasPageBgOverride = Boolean(activePage?.style?.backgroundColor);
            const applyPaperColor = (hex: string) => {
              const autoInk = getContrastInkForBackground(hex);
              if (paperScope === 'page' && activePage) {
                onUpdatePage(activePage.pageNumber, {
                  style: {
                    ...activePage.style,
                    backgroundColor: hex,
                    textColor: autoInk,
                  },
                });
              } else if (onUpdateSettings) {
                onUpdateSettings({
                  paperTint: hex,
                  defaultTextColor: autoInk,
                });
              }
            };
            const resetPageBg = () => {
              if (!activePage?.style) return;
              const nextStyle = { ...activePage.style };
              delete nextStyle.backgroundColor;
              delete nextStyle.textColor;
              onUpdatePage(activePage.pageNumber, { style: nextStyle });
            };
            return (
              <>
                <button
                  ref={paperBtnRef}
                  type="button"
                  onClick={() => setPaperMenuOpen((v) => !v)}
                  aria-expanded={paperMenuOpen}
                  aria-haspopup="dialog"
                  aria-label="Цвет бумаги на развороте"
                  className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    paperMenuOpen
                      ? 'border-[#C85A32] bg-[#C85A32]/10 text-[#C85A32] dark:text-[#E87A52]'
                      : 'border-[#DDD9CE] dark:border-[#27272E] text-[#5C5952] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-white'
                  }`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-sm border border-black/25 dark:border-white/30 shrink-0"
                    style={{ backgroundColor: activeBg }}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">Бумага</span>
                </button>

                {paperMenuOpen &&
                  typeof document !== 'undefined' &&
                  createPortal(
                    <div
                      ref={paperPopoverRef}
                      role="dialog"
                      aria-label="Цвет фона бумаги"
                      style={{
                        position: 'fixed',
                        top: paperPopoverPos.top,
                        left: paperPopoverPos.left,
                        width: 264,
                        zIndex: 9999,
                      }}
                      className="rounded-xl border border-[#DDD9CE] dark:border-[#2E2E3A] bg-[#FAF9F6] dark:bg-[#15151B] shadow-2xl p-3 space-y-2.5 text-[#171717] dark:text-[#EDEDEA]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                          <Palette className="w-3.5 h-3.5 text-[#C85A32]" />
                          Цвет бумаги
                        </span>
                        {onUpdateSettings && (
                          <div className="grid grid-cols-2 p-0.5 rounded-md bg-[#E6E3DA] dark:bg-[#22222C] text-[10.5px]">
                            <button
                              type="button"
                              onClick={() => setPaperScope('book')}
                              className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                                paperScope === 'book'
                                  ? 'bg-white dark:bg-[#323240] font-medium shadow-xs'
                                  : 'text-[#625E57] dark:text-[#9A9AA6]'
                              }`}
                            >
                              Вся книга
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaperScope('page')}
                              className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                                paperScope === 'page'
                                  ? 'bg-white dark:bg-[#323240] font-medium shadow-xs'
                                  : 'text-[#625E57] dark:text-[#9A9AA6]'
                              }`}
                            >
                              Стр. {activePageNumber}
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-6 gap-1.5">
                        {PAPER_TINTS.map((tint) => {
                          const isSelected = activeBg.toLowerCase() === tint.hex.toLowerCase();
                          return (
                            <button
                              key={tint.hex}
                              type="button"
                              title={tint.label}
                              aria-label={tint.label}
                              onClick={() => applyPaperColor(tint.hex)}
                              className={`h-7 rounded-md border transition-transform cursor-pointer ${
                                isSelected
                                  ? 'border-[#C85A32] ring-2 ring-[#C85A32]/35 scale-105'
                                  : 'border-black/20 dark:border-white/25 hover:scale-105'
                              }`}
                              style={{ backgroundColor: tint.hex }}
                            />
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <label className="inline-flex items-center gap-2 text-[11px] text-[#5C5952] dark:text-[#A1A1AA] cursor-pointer">
                          <input
                            type="color"
                            value={/^#[0-9a-fA-F]{6}$/.test(activeBg) ? activeBg : '#FAF7F0'}
                            onChange={(e) => applyPaperColor(e.target.value.toUpperCase())}
                            aria-label="Произвольный цвет бумаги"
                            className="w-6 h-6 rounded border border-[#DDD9CE] dark:border-[#2E2E3A] bg-transparent cursor-pointer"
                          />
                          <span className="font-mono-tabular uppercase">{activeBg}</span>
                        </label>

                        {paperScope === 'page' && hasPageBgOverride && (
                          <button
                            type="button"
                            onClick={resetPageBg}
                            className="inline-flex items-center gap-1 text-[11px] text-[#C85A32] hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Сбросить</span>
                          </button>
                        )}
                      </div>

                      <p className="text-[10.5px] leading-snug text-[#6B6760] dark:text-[#8E8E9B]">
                        Текст автоматически подстроится по контрасту. Для ч/б принтера при экспорте PDF есть галочка «белый фон при печати».
                      </p>
                    </div>,
                    document.body
                  )}
              </>
            );
          })()}
        </div>

        {/* Spread Navigation & Zoom (enabled on mobile too for A7/A8 editing) */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrev}
              disabled={viewMode === 'single' ? activePageNumber <= 1 : currentSpreadIndex <= 0}
              aria-label="Предыдущий разворот"
              className="p-1.5 rounded-md border border-[#DDD9CE] dark:border-[#27272E] disabled:opacity-35 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-1.5 sm:px-2 text-xs font-mono-tabular text-[#4A4741] dark:text-[#C5C5CE] whitespace-nowrap">
              {viewMode === 'single'
                ? `${activePageNumber} / ${pages.length}`
                : currentSpread?.label}
            </span>
            <button
              type="button"
              onClick={handleNext}
              disabled={
                viewMode === 'single'
                  ? activePageNumber >= pages.length
                  : currentSpreadIndex >= spreads.length - 1
              }
              aria-label="Следующий разворот"
              className="p-1.5 rounded-md border border-[#DDD9CE] dark:border-[#27272E] disabled:opacity-35 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 border-l border-[#DDD9CE] dark:border-[#27272E] pl-2 sm:pl-3">
            <button
              type="button"
              onClick={() => onZoomChange(Math.max(0.65, Number((zoom - 0.1).toFixed(2))))}
              aria-label="Уменьшить масштаб"
              className="p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/5 text-[#5C5952] dark:text-[#A1A1AA] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] sm:text-xs font-mono-tabular w-9 sm:w-11 text-center text-[#5C5952] dark:text-[#A1A1AA]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => onZoomChange(Math.min(1.5, Number((zoom + 0.1).toFixed(2))))}
              aria-label="Увеличить масштаб"
              className="p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/5 text-[#5C5952] dark:text-[#A1A1AA] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Pressroom Desk Viewport (with horizontal swipe on touch devices) */}
      <div
        ref={deskRef}
        onTouchStart={handleDeskTouchStart}
        onTouchEnd={handleDeskTouchEnd}
        className="flex-1 overflow-auto px-3 py-4 sm:p-10 flex flex-col items-center"
      >
        <div
          className="my-auto flex flex-col items-center transition-[filter] duration-200"
          style={grayscalePreview ? { filter: 'grayscale(1) contrast(1.06)' } : undefined}
        >
          {viewMode === 'single' && activePage ? (
            <EditablePaperSheet
              page={activePage}
              settings={settings}
              side={activePage.pageNumber % 2 === 0 ? 'left' : 'right'}
              isActive={true}
              pxPerMm={pxPerMm * 1.05}
              showGuides={showGuides}
              creepOffsetMm={getCreepForPage(activePage.pageNumber)}
              onSelect={() => onSelectPage(activePage.pageNumber)}
              onUpdate={(patch) => onUpdatePage(activePage.pageNumber, patch)}
              activeCollaborators={otherCollaboratorsOnPage(activePage.pageNumber)}
            />
          ) : (
            <div className="relative flex items-start justify-center">
              {leftPageObj && (
                <EditablePaperSheet
                  page={leftPageObj}
                  settings={settings}
                  side="left"
                  isActive={activePageNumber === leftPageObj.pageNumber}
                  pxPerMm={pxPerMm}
                  showGuides={showGuides}
                  creepOffsetMm={getCreepForPage(leftPageObj.pageNumber)}
                  onSelect={() => onSelectPage(leftPageObj.pageNumber)}
                  onUpdate={(patch) => onUpdatePage(leftPageObj.pageNumber, patch)}
                  activeCollaborators={otherCollaboratorsOnPage(leftPageObj.pageNumber)}
                />
              )}

              {/* Center Fold Line Marker between spread pages */}
              {leftPageObj && rightPageObj && showGuides && (
                <div
                  className="pointer-events-none self-stretch w-0 border-l border-dashed border-[#C85A32]/70 z-30 -mx-px"
                  style={{ height: `${Math.round(geom.pageHeightMm * pxPerMm)}px` }}
                  title="Линия сгиба (корешок)"
                />
              )}

              {rightPageObj && (
                <EditablePaperSheet
                  page={rightPageObj}
                  settings={settings}
                  side="right"
                  isActive={activePageNumber === rightPageObj.pageNumber}
                  pxPerMm={pxPerMm}
                  showGuides={showGuides}
                  creepOffsetMm={getCreepForPage(rightPageObj.pageNumber)}
                  onSelect={() => onSelectPage(rightPageObj.pageNumber)}
                  onUpdate={(patch) => onUpdatePage(rightPageObj.pageNumber, patch)}
                  activeCollaborators={otherCollaboratorsOnPage(rightPageObj.pageNumber)}
                />
              )}
            </div>
          )}
        </div>

        {/* Quiet inline geometry readout below canvas */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[#6B6760] dark:text-[#848490] font-mono-tabular">
          <span>
            Полоса {geom.pageWidthMm}×{geom.pageHeightMm} мм
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Лист {geom.sheetWidthMm}×{geom.sheetHeightMm} мм
          </span>
          {showGuides && activePage && (() => {
            const am = resolvePageMargins(activePage, settings);
            const hl = (ov: boolean) =>
              ov ? 'font-bold text-[#B83A14] dark:text-[#FF9566]' : '';
            return (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#2563EB] dark:text-[#60A5FA]">
                  Поля стр. {activePage.pageNumber}:{' '}
                  <span className={hl(am.overridden.top)}>
                    верх {formatGuideMm(am.topMm)}
                    {am.overridden.top ? '*' : ''}
                  </span>{' '}
                  ·{' '}
                  <span className={hl(am.overridden.bottom)}>
                    низ {formatGuideMm(am.bottomMm)}
                    {am.overridden.bottom ? '*' : ''}
                  </span>{' '}
                  ·{' '}
                  <span className={hl(am.overridden.inner)}>
                    корешок {formatGuideMm(am.innerMm)}
                    {am.overridden.inner ? '*' : ''}
                  </span>{' '}
                  ·{' '}
                  <span className={hl(am.overridden.outer)}>
                    внеш. {formatGuideMm(am.outerMm)}
                    {am.overridden.outer ? '*' : ''}
                  </span>{' '}
                  мм
                  {am.hasAnyOverride && (
                    <span className="ml-1 font-bold text-[#B83A14] dark:text-[#FF9566]">
                      (инд.)
                    </span>
                  )}
                </span>
              </>
            );
          })()}
          <span aria-hidden="true">·</span>
          <span>Вылет {settings.bleedMm} мм</span>
          <span aria-hidden="true">·</span>
          <span>Сдвиг на центре +{geom.totalCreepMm} мм</span>
        </div>
      </div>
    </div>
  );
};
