import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, HelpCircle, X } from 'lucide-react';
import { CONTEXTUAL_HELP, type ContextualHelpKey } from '../data/contextualHelp';
import { useHelpDrawer } from './HelpDrawer';

interface ContextualHelpButtonProps {
  helpKey: ContextualHelpKey;
  className?: string;
}

export const ContextualHelpButton: React.FC<ContextualHelpButtonProps> = ({
  helpKey,
  className = '',
}) => {
  const entry = CONTEXTUAL_HELP[helpKey];
  const { openHelpSection } = useHelpDrawer();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; isMobile: boolean }>({
    top: 0,
    left: 0,
    isMobile: false,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = () => {
    const btn = btnRef.current;
    if (!btn || typeof window === 'undefined') return;
    const isMobile = window.innerWidth < 640;
    if (isMobile) {
      setCoords({ top: 0, left: 0, isMobile: true });
      return;
    }
    const rect = btn.getBoundingClientRect();
    const popW = 288;
    const margin = 12;
    const left = Math.max(margin, Math.min(window.innerWidth - popW - margin, rect.left + rect.width / 2 - popW / 2));
    const preferBelow = rect.bottom + 180 < window.innerHeight;
    const top = preferBelow ? rect.bottom + 8 : Math.max(margin, rect.top - 8);
    setCoords({ top, left, isMobile: false });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (btnRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResizeOrScroll = () => updatePosition();
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open]);

  if (!entry) return null;

  const handleOpenDetailed = () => {
    setOpen(false);
    openHelpSection(entry.sectionId);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-label={`Пояснение: ${entry.title}`}
        aria-expanded={open}
        className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[#8A857B] dark:text-[#8E8E9E] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0 align-middle ${className}`}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          coords.isMobile ? (
            <div
              className="fixed inset-0 z-[85] bg-black/45 flex items-end"
              role="dialog"
              aria-modal="true"
              aria-label={entry.title}
              onClick={() => setOpen(false)}
            >
              <div
                ref={popoverRef}
                onClick={(e) => e.stopPropagation()}
                className="w-full rounded-t-2xl border-t border-[#DDD9CE] dark:border-[#2A2A34] bg-[#FAF9F6] dark:bg-[#16161C] text-[#171717] dark:text-[#EDEDEA] p-4 pb-6 shadow-2xl space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-semibold leading-snug">{entry.title}</h3>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Закрыть подсказку"
                    className="p-1 rounded-md text-[#6B6760] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-[#4A4741] dark:text-[#C8C8D4]">
                  {entry.summary}
                </p>
                {entry.tip && (
                  <p className="text-[11px] leading-relaxed text-[#6B6760] dark:text-[#9A9AA8] border-l-2 border-[#C85A32]/50 pl-2.5">
                    {entry.tip}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleOpenDetailed}
                  className="inline-flex items-center gap-1.5 pt-1 text-xs font-medium text-[#C85A32] dark:text-[#F08860] hover:underline cursor-pointer"
                >
                  <span>Подробнее в справке: {entry.sectionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div
              ref={popoverRef}
              role="dialog"
              aria-label={entry.title}
              style={{
                position: 'fixed',
                top: coords.top,
                left: coords.left,
                width: 288,
                transform:
                  btnRef.current && btnRef.current.getBoundingClientRect().bottom + 180 >= window.innerHeight
                    ? 'translateY(-100%)'
                    : undefined,
              }}
              className="z-[85] rounded-xl border border-[#DDD9CE] dark:border-[#2C2C38] bg-[#FAF9F6] dark:bg-[#16161C] text-[#171717] dark:text-[#EDEDEA] p-3.5 shadow-xl space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-xs font-semibold leading-snug">{entry.title}</h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Закрыть подсказку"
                  className="p-0.5 rounded text-[#6B6760] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-[#4A4741] dark:text-[#C8C8D4]">
                {entry.summary}
              </p>
              {entry.tip && (
                <p className="text-[11px] leading-relaxed text-[#6B6760] dark:text-[#9A9AA8] border-l-2 border-[#C85A32]/50 pl-2">
                  {entry.tip}
                </p>
              )}
              <button
                type="button"
                onClick={handleOpenDetailed}
                className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-[#C85A32] dark:text-[#F08860] hover:underline cursor-pointer"
              >
                <span>Подробнее в справке</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          ),
          document.body
        )}
    </>
  );
};
