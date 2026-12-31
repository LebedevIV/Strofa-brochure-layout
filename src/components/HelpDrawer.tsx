import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink, X } from 'lucide-react';
import type { HelpSectionId } from '../utils/deepLinks';
import { HelpView } from './HelpView';

interface HelpDrawerContextValue {
  openHelpSection: (sectionId: HelpSectionId) => void;
  closeHelpDrawer: () => void;
}

const HelpDrawerContext = createContext<HelpDrawerContextValue>({
  openHelpSection: () => {},
  closeHelpDrawer: () => {},
});

export function useHelpDrawer(): HelpDrawerContextValue {
  return useContext(HelpDrawerContext);
}

interface HelpDrawerProviderProps {
  isDarkTheme: boolean;
  onOpenFullHelp: (sectionId: HelpSectionId) => void;
  onJumpToEditor: () => void;
  onJumpTo3D: () => void;
  onOpenStandaloneExport: () => void;
  children: React.ReactNode;
}

export const HelpDrawerProvider: React.FC<HelpDrawerProviderProps> = ({
  isDarkTheme,
  onOpenFullHelp,
  onJumpToEditor,
  onJumpTo3D,
  onOpenStandaloneExport,
  children,
}) => {
  const [target, setTarget] = useState<{ id: HelpSectionId; seq: number } | null>(null);

  const openHelpSection = useCallback((sectionId: HelpSectionId) => {
    setTarget((prev) => ({ id: sectionId, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const closeHelpDrawer = useCallback(() => {
    setTarget(null);
  }, []);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeHelpDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [target, closeHelpDrawer]);

  const ctxValue = useMemo<HelpDrawerContextValue>(
    () => ({ openHelpSection, closeHelpDrawer }),
    [openHelpSection, closeHelpDrawer]
  );

  return (
    <HelpDrawerContext.Provider value={ctxValue}>
      {children}

      {target && (
        <div
          className="fixed inset-0 z-[90] flex justify-end items-end sm:items-stretch bg-black/45 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Справка по разделу"
          onClick={closeHelpDrawer}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:w-[min(42rem,92vw)] h-[86vh] sm:h-full rounded-t-2xl sm:rounded-none sm:border-l border-t sm:border-t-0 border-[#DDD9CE] dark:border-[#24242C] bg-[#F6F5F1] dark:bg-[#0B0B0D] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="h-12 shrink-0 px-3 sm:px-4 border-b border-[#E5E2D8] dark:border-[#202027] bg-[#FAF9F6] dark:bg-[#121217] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={closeHelpDrawer}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#171717] dark:text-[#EDEDEA] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Вернуться обратно</span>
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const sec = target.id;
                    closeHelpDrawer();
                    onOpenFullHelp(sec);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#5C5952] dark:text-[#A8A8B4] hover:text-[#171717] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Полная справка</span>
                </button>
                <button
                  type="button"
                  onClick={closeHelpDrawer}
                  aria-label="Закрыть панель справки"
                  className="p-1.5 rounded-lg text-[#5C5952] dark:text-[#A8A8B4] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex">
              <HelpView
                isDarkTheme={isDarkTheme}
                targetSection={target}
                embedded
                onJumpToEditor={() => {
                  closeHelpDrawer();
                  onJumpToEditor();
                }}
                onJumpTo3D={() => {
                  closeHelpDrawer();
                  onJumpTo3D();
                }}
                onOpenStandaloneExport={() => {
                  closeHelpDrawer();
                  onOpenStandaloneExport();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </HelpDrawerContext.Provider>
  );
};
