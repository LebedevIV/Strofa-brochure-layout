import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, Sparkles, WifiOff, X } from 'lucide-react';
import {
  CHAPBOOK_FONTS,
  FONT_CATEGORIES,
  type FontCategory,
  type FontOption,
} from '../types/chapbook';
import { ensureExtendedFontsLoaded } from '../utils/fontLoader';

interface FontPickerProps {
  id?: string;
  value: string;
  onChange: (fontId: string) => void;
  onPreviewFont?: (fontId: string | null) => void;
  sampleText?: string;
  compact?: boolean;
  ariaLabel?: string;
}

const DEFAULT_SPECIMEN = 'Шёпот, робкое дыханье…';

function readActiveTextSelection(): string {
  try {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === 'TEXTAREA' ||
        (active.tagName === 'INPUT' && (active as HTMLInputElement).type === 'text'))
    ) {
      const el = active as HTMLTextAreaElement | HTMLInputElement;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      if (end > start) {
        return el.value.slice(start, end).replace(/\s+/g, ' ').trim().slice(0, 64);
      }
    }
    const sel = window.getSelection?.()?.toString() || '';
    return sel.replace(/\s+/g, ' ').trim().slice(0, 64);
  } catch {
    return '';
  }
}

export const FontPicker: React.FC<FontPickerProps> = ({
  id,
  value,
  onChange,
  onPreviewFont,
  sampleText,
  compact = false,
  ariaLabel,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMobileSheet, setIsMobileSheet] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'Все' | FontCategory>('Все');
  const [customSpecimen, setCustomSpecimen] = useState('');
  const [capturedSelection, setCapturedSelection] = useState('');
  const [stagedFontId, setStagedFontId] = useState<string>(value);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const activeItemRef = useRef<HTMLButtonElement>(null);
  const onPreviewRef = useRef(onPreviewFont);
  onPreviewRef.current = onPreviewFont;

  const selectedFont: FontOption = useMemo(() => {
    return (
      CHAPBOOK_FONTS.find((f) => f.id === value) || {
        id: value,
        name: value || 'Cormorant Garamond',
        category: 'Антиква',
        cssFamily: `'${value || 'Cormorant Garamond'}', 'StrofaSerif', Georgia, serif`,
      }
    );
  }, [value]);

  const trimmedPageSample = useMemo(() => {
    if (!sampleText) return '';
    return sampleText.replace(/\s+/g, ' ').trim().slice(0, 64);
  }, [sampleText]);

  const effectiveSpecimen = useMemo(() => {
    const manual = customSpecimen.trim();
    if (manual) return manual;
    if (capturedSelection) return capturedSelection;
    if (trimmedPageSample) return trimmedPageSample;
    return DEFAULT_SPECIMEN;
  }, [customSpecimen, capturedSelection, trimmedPageSample]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { Все: CHAPBOOK_FONTS.length };
    for (const font of CHAPBOOK_FONTS) {
      counts[font.category] = (counts[font.category] || 0) + 1;
    }
    return counts;
  }, []);

  const filteredFonts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CHAPBOOK_FONTS.filter((f) => {
      if (category !== 'Все' && f.category !== category) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        (f.note || '').toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const closeAndClearPreview = () => {
    onPreviewRef.current?.(null);
    setStagedFontId(value);
    setHighlightedIndex(-1);
    setIsOpen(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    ensureExtendedFontsLoaded();
    setStagedFontId(value);
    const updateOnline = () => setIsOffline(navigator.onLine === false);
    updateOnline();
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, [isOpen, value]);

  // Clear preview on unmount or when closed
  useEffect(() => {
    if (!isOpen) {
      onPreviewRef.current?.(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      onPreviewRef.current?.(null);
    };
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const position = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw < 640) {
        setIsMobileSheet(true);
        setPanelStyle({
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          maxHeight: '48dvh',
          zIndex: 9999,
        });
        return;
      }
      setIsMobileSheet(false);
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const margin = 12;
      const panelWidth = Math.min(368, vw - margin * 2);
      const preferredMaxH = Math.min(480, vh - margin * 2);

      let left = rect.right - panelWidth;
      if (left < margin) left = margin;
      if (left + panelWidth > vw - margin) left = Math.max(margin, vw - panelWidth - margin);

      const spaceBelow = vh - rect.bottom - margin - 6;
      const spaceAbove = rect.top - margin - 6;

      let top: number;
      let maxHeight: number;
      if (spaceBelow >= 280 || spaceBelow >= spaceAbove) {
        top = rect.bottom + 6;
        maxHeight = Math.max(220, Math.min(preferredMaxH, spaceBelow));
      } else {
        maxHeight = Math.max(220, Math.min(preferredMaxH, spaceAbove));
        top = Math.max(margin, rect.top - 6 - maxHeight);
      }

      setPanelStyle({
        position: 'fixed',
        top,
        left,
        width: panelWidth,
        maxHeight,
        zIndex: 9999,
      });
    };

    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const raf = window.requestAnimationFrame(() => {
      if (activeItemRef.current) {
        activeItemRef.current.scrollIntoView({ block: 'center' });
      }
      if (window.innerWidth >= 768) {
        searchInputRef.current?.focus({ preventScroll: true });
      }
    });
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      closeAndClearPreview();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeAndClearPreview();
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, value]);

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (filteredFonts.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const base =
        highlightedIndex >= 0
          ? highlightedIndex
          : Math.max(0, filteredFonts.findIndex((f) => f.id === value));
      const nextIdx = (base + delta + filteredFonts.length) % filteredFonts.length;
      setHighlightedIndex(nextIdx);
      const targetFont = filteredFonts[nextIdx];
      if (targetFont) {
        onPreviewFont?.(targetFont.id);
        if (isMobileSheet) setStagedFontId(targetFont.id);
      }
    } else if (e.key === 'Enter' && highlightedIndex >= 0 && filteredFonts[highlightedIndex]) {
      e.preventDefault();
      handleCommit(filteredFonts[highlightedIndex].id);
    }
  };

  const handleCommit = (fontId: string) => {
    onPreviewFont?.(null);
    onChange(fontId);
    setHighlightedIndex(-1);
    setIsOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const handleItemClick = (fontId: string) => {
    if (isMobileSheet) {
      setStagedFontId(fontId);
      onPreviewFont?.(fontId);
      return;
    }
    handleCommit(fontId);
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel || `Выбор шрифта: ${selectedFont.name}`}
        onPointerDown={() => {
          const sel = readActiveTextSelection();
          if (sel) setCapturedSelection(sel);
        }}
        onClick={() => {
          setIsOpen((prev) => {
            if (prev) {
              onPreviewFont?.(null);
              return false;
            }
            const sel = readActiveTextSelection();
            if (sel) setCapturedSelection(sel);
            return true;
          });
        }}
        className={`w-full flex items-center justify-between gap-2 rounded-lg border transition-colors text-left cursor-pointer ${
          isOpen
            ? 'border-[#C85A32] ring-1 ring-[#C85A32]/30 bg-white dark:bg-[#1E1E26]'
            : 'border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] hover:border-[#C85A32]/60'
        } ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`shrink-0 inline-flex items-center justify-center rounded border border-[#E6E3DA] dark:border-[#2F2F3A] bg-[#F7F5EF] dark:bg-[#121217] text-[#C85A32] dark:text-[#E87A4F] font-normal leading-none ${
              compact ? 'w-7 h-7 text-sm' : 'w-8 h-8 text-base'
            }`}
            style={{ fontFamily: selectedFont.cssFamily }}
            aria-hidden="true"
          >
            Аа
          </span>
          <div className="min-w-0">
            <div
              className={`truncate text-[#171717] dark:text-[#EDEDEA] leading-tight ${
                compact ? 'text-[13px]' : 'text-[15px]'
              }`}
              style={{ fontFamily: selectedFont.cssFamily }}
            >
              {selectedFont.name}
            </div>
            <div className="text-[10px] text-[#7A756D] dark:text-[#8E8E9B] truncate leading-tight">
              {selectedFont.category}
              {selectedFont.note ? ` · ${selectedFont.note}` : ''}
            </div>
          </div>
        </div>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-[#7A756D] dark:text-[#8E8E9B] transition-transform ${
            isOpen ? 'rotate-180 text-[#C85A32]' : ''
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            style={panelStyle}
            role="dialog"
            aria-label="Выбор шрифта с предпросмотром"
            onKeyDown={handleListKeyDown}
            className={`flex flex-col border border-[#DDD9CE] dark:border-[#2E2E3A] bg-[#FAF9F6] dark:bg-[#15151B] shadow-2xl shadow-black/25 dark:shadow-black/60 overflow-hidden ${
              isMobileSheet ? 'rounded-t-2xl border-b-0' : 'rounded-xl'
            }`}
          >
            {/* Header & Search */}
            <div className="p-2.5 border-b border-[#E6E3DA] dark:border-[#252530] space-y-2 shrink-0 bg-white/80 dark:bg-[#181820]">
              {isMobileSheet && (
                <div className="flex justify-center pb-0.5" aria-hidden="true">
                  <span className="h-1 w-10 rounded-full bg-[#D8D4C9] dark:bg-[#323240]" />
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#2A2825] dark:text-[#ECECF2]">
                  {isMobileSheet ? 'Предпросмотр на развороте' : 'Шрифты с предпросмотром'}
                  <span className="ml-1.5 font-normal text-[11px] text-[#7A756D] dark:text-[#8E8E9B]">
                    ({filteredFonts.length} из {CHAPBOOK_FONTS.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={closeAndClearPreview}
                  aria-label="Закрыть выбор шрифта"
                  className="p-1 rounded-md text-[#7A756D] hover:text-[#171717] dark:hover:text-white hover:bg-[#EFECE4] dark:hover:bg-[#24242F] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A857C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightedIndex(-1);
                  }}
                  placeholder="Поиск: Cormorant, XIX век, каллиграфия…"
                  className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B36] bg-[#FAF9F6] dark:bg-[#111116] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32]"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setHighlightedIndex(-1);
                    }}
                    aria-label="Очистить поиск"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8A857C] hover:text-[#171717] dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Category filters */}
              <div className="flex flex-wrap gap-1">
                {(['Все', ...FONT_CATEGORIES] as const).map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setCategory(cat);
                        setHighlightedIndex(-1);
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#C85A32] text-white'
                          : 'bg-[#EFECE4] dark:bg-[#23232D] text-[#55524C] dark:text-[#A9A9B8] hover:bg-[#E4E0D4] dark:hover:bg-[#2E2E3B]'
                      }`}
                    >
                      {cat}
                      <span className={`ml-1 ${active ? 'text-white/80' : 'text-[#8A857C]'}`}>
                        {categoryCounts[cat] || 0}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Editable live specimen line */}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customSpecimen}
                  onChange={(e) => setCustomSpecimen(e.target.value)}
                  placeholder={`Образец: ${capturedSelection || trimmedPageSample || DEFAULT_SPECIMEN}`}
                  aria-label="Текст образца для предпросмотра шрифтов"
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded border border-[#E6E3DA] dark:border-[#292934] bg-[#F7F5EF] dark:bg-[#111116] text-[#3C3A35] dark:text-[#D4D4DC] focus:outline-none focus:border-[#C85A32]"
                />
                {(customSpecimen || capturedSelection) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomSpecimen('');
                      setCapturedSelection('');
                    }}
                    className="px-2 py-1 text-[10px] rounded border border-[#DDD9CE] dark:border-[#2B2B36] text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#C85A32] cursor-pointer shrink-0"
                  >
                    Сброс
                  </button>
                )}
              </div>

              {isOffline && (
                <div className="flex items-center gap-1.5 text-[10.5px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-md px-2 py-1">
                  <WifiOff className="w-3 h-3 shrink-0" />
                  <span>Нет сети — предпросмотр использует системные шрифты.</span>
                </div>
              )}
            </div>

            {/* Font list */}
            <div
              role="listbox"
              aria-label="Список шрифтов"
              onMouseLeave={() => {
                if (!isMobileSheet) {
                  setHighlightedIndex(-1);
                  onPreviewFont?.(null);
                }
              }}
              className="flex-1 overflow-y-auto p-1.5 space-y-1 divide-y divide-transparent"
            >
              {filteredFonts.length === 0 ? (
                <div className="py-8 px-4 text-center text-xs text-[#7A756D] dark:text-[#8E8E9B]">
                  Ничего не найдено по запросу «{query}».
                </div>
              ) : (
                filteredFonts.map((font, idx) => {
                  const isSelected = isMobileSheet ? font.id === stagedFontId : font.id === value;
                  const isHighlighted = idx === highlightedIndex;
                  const isScript = font.category === 'Рукописный';
                  return (
                    <button
                      key={font.id}
                      ref={font.id === value ? activeItemRef : undefined}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => {
                        if (!isMobileSheet) {
                          setHighlightedIndex(idx);
                          onPreviewFont?.(font.id);
                        }
                      }}
                      onClick={() => handleItemClick(font.id)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#C85A32] bg-[#C85A32]/10 dark:bg-[#C85A32]/20'
                          : isHighlighted
                            ? 'border-[#C85A32]/50 bg-white dark:bg-[#1E1E28]'
                            : 'border-transparent hover:border-[#DDD9CE] dark:hover:border-[#2C2C38] hover:bg-white dark:hover:bg-[#1D1D26]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[11.5px] font-semibold text-[#2A2825] dark:text-[#ECECF2] truncate">
                            {font.name}
                          </span>
                          <span className="text-[10px] text-[#7A756D] dark:text-[#8E8E9B] truncate shrink-0">
                            · {font.category}
                            {font.note ? ` · ${font.note}` : ''}
                          </span>
                        </div>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 shrink-0 text-[#C85A32] dark:text-[#E87A4F]" />
                        )}
                      </div>
                      <div
                        className={`mt-1 truncate leading-snug text-[#1D1B18] dark:text-[#EAE6DC] ${
                          isScript ? 'text-[19px]' : 'text-[16px]'
                        }`}
                        style={{ fontFamily: font.cssFamily }}
                      >
                        {effectiveSpecimen}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer: mobile staged Apply/Cancel vs desktop quiet hint */}
            {isMobileSheet ? (
              <div className="px-3 py-2.5 border-t border-[#E6E3DA] dark:border-[#252530] bg-white dark:bg-[#121217] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={closeAndClearPreview}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2E2E3A] text-[#4A4741] dark:text-[#C5C5CE] cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={() => handleCommit(stagedFontId)}
                  className="flex-1 py-2 px-4 text-xs font-semibold rounded-lg bg-[#C85A32] text-white active:bg-[#B24B26] cursor-pointer truncate"
                >
                  Применить: {CHAPBOOK_FONTS.find((f) => f.id === stagedFontId)?.name || stagedFontId}
                </button>
              </div>
            ) : (
              <div className="px-2.5 py-1.5 border-t border-[#E6E3DA] dark:border-[#252530] bg-white/60 dark:bg-[#121217] flex items-center gap-1.5 text-[10px] text-[#7A756D] dark:text-[#8E8E9B] shrink-0">
                <Sparkles className="w-3 h-3 shrink-0 text-[#C85A32]/80" />
                <span className="leading-snug">
                  Наведение предпросматривает шрифт прямо на развороте · для рукописных лучше PNG
                </span>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
