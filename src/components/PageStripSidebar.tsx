import React, { useEffect, useRef } from 'react';
import type {
  BookletSettings,
  ChapbookPage,
  CollaboratorPresence,
} from '../types/chapbook';
import { resolvePageStyle } from '../utils/imposition';

interface PageStripSidebarProps {
  pages: ChapbookPage[];
  settings: BookletSettings;
  activePageNumber: number;
  onSelectPage: (pageNumber: number) => void;
  collaborators: CollaboratorPresence[];
  currentUid?: string | null;
}

const KIND_LABELS: Record<ChapbookPage['kind'], string> = {
  cover: 'Обложка',
  title: 'Титул',
  poem: 'Стих',
  epigraph: 'Эпиграф',
  colophon: 'Выходные',
  blank: 'Пустая',
};

export const PageStripSidebar: React.FC<PageStripSidebarProps> = ({
  pages,
  settings,
  activePageNumber,
  onSelectPage,
  collaborators,
  currentUid,
}) => {
  const itemRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    const activeBtn = itemRefs.current[activePageNumber];
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activePageNumber]);

  return (
    <aside
      aria-label="Список страниц микрокнижки"
      className="w-full lg:w-[210px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#121216] flex flex-col overflow-hidden"
    >
      <div className="hidden lg:flex items-center justify-between px-3.5 py-2.5 border-b border-[#E6E3DA] dark:border-[#222228]">
        <span className="text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
          Страницы
        </span>
        <span className="text-[11px] font-mono-tabular text-[#6B6760] dark:text-[#8E8E98]">
          {pages.length} стр.
        </span>
      </div>

      {/* Horizontal scroll strip on mobile, vertical list on desktop */}
      <div className="flex lg:flex-col gap-1.5 lg:gap-2 p-2 lg:p-2.5 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto lg:flex-1">
        {pages.map((page) => {
          const isActive = page.pageNumber === activePageNumber;
          const resolved = resolvePageStyle(page, settings);
          const snippet =
            page.title.trim() ||
            page.body.trim().split('\n')[0] ||
            KIND_LABELS[page.kind];
          const activePeers = collaborators.filter(
            (c) => c.uid !== currentUid && c.activePageNumber === page.pageNumber
          );

          return (
            <button
              key={page.pageNumber}
              ref={(el) => {
                itemRefs.current[page.pageNumber] = el;
              }}
              type="button"
              onClick={() => onSelectPage(page.pageNumber)}
              aria-current={isActive ? 'page' : undefined}
              className={`group shrink-0 lg:shrink flex items-center gap-2 lg:gap-2.5 px-2.5 py-1.5 lg:py-2 rounded-lg text-left transition-colors cursor-pointer border ${
                isActive
                  ? 'border-[#C85A32] bg-[#C85A32]/10 dark:bg-[#C85A32]/15'
                  : 'border-transparent hover:bg-black/[0.04] dark:hover:bg-white/[0.04]'
              }`}
            >
              {/* Miniature page swatch */}
              <div
                className="w-5 h-7 lg:w-7 lg:h-10 rounded-[2px] border border-black/15 dark:border-white/15 shrink-0 flex flex-col justify-center px-0.5 lg:px-1 overflow-hidden"
                style={{
                  backgroundColor: resolved.backgroundColor,
                  color: resolved.textColor,
                }}
              >
                {page.kind !== 'blank' && (
                  <div className="space-y-0.5 opacity-60">
                    <div className="h-[2px] w-full rounded-xs bg-current" />
                    <div className="h-[1.5px] w-4/5 rounded-xs bg-current opacity-65" />
                    <div className="h-[1.5px] w-3/4 rounded-xs bg-current opacity-50" />
                  </div>
                )}
              </div>

              <div className="min-w-[82px] lg:min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-xs font-mono-tabular ${
                      isActive
                        ? 'font-semibold text-[#C85A32] dark:text-[#F08860]'
                        : 'text-[#6B6760] dark:text-[#8E8E98]'
                    }`}
                  >
                    {page.pageNumber}
                  </span>
                  <span className="text-[10px] text-[#7A766E] dark:text-[#787886] truncate">
                    {KIND_LABELS[page.kind]}
                  </span>
                </div>
                <div className="text-xs text-[#22201C] dark:text-[#DFDFE6] truncate mt-0.5 max-w-[110px] lg:max-w-none">
                  {snippet}
                </div>
                {activePeers.length > 0 && (
                  <div
                    className="text-[10px] truncate mt-0.5 font-medium"
                    style={{ color: activePeers[0].color }}
                  >
                    {activePeers[0].displayName}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
};
