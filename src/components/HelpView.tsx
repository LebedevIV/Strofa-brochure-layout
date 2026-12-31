import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Code2,
  Download,
  ExternalLink,
  Feather,
  FileText,
  Image as ImageIcon,
  Keyboard,
  Lightbulb,
  Link2,
} from 'lucide-react';
import {
  getImpositionDiagramSvg,
  getPrepressAnatomySvg,
  HELP_CHAPTERS,
  HELP_COLOPHON,
  HELP_SHORTCUTS,
} from '../data/helpContent';
import {
  computeActiveChapterId,
  exportHelpToHtml,
  exportHelpToPdf,
  type HelpPdfProgress,
} from '../utils/helpExporter';
import { triggerBlobDownload } from '../utils/pdfExporter';
import {
  copyDeepLinkToClipboard,
  formatHelpSectionHash,
  getHelpSectionDomId,
  pushUrlHash,
  setUrlHashSilently,
  type HelpSectionId,
} from '../utils/deepLinks';
import { AgentApiHelpSection } from './AgentApiHelpSection';

interface HelpViewProps {
  isDarkTheme: boolean;
  targetSection?: { id: HelpSectionId; seq: number } | null;
  embedded?: boolean;
  onJumpToEditor: () => void;
  onJumpTo3D: () => void;
  onOpenStandaloneExport: () => void;
}

const HelpIllustration: React.FC<{
  src: string;
  alt: string;
  caption?: string;
}> = ({ src, alt, caption }) => {
  const [failed, setFailed] = useState(false);

  return (
    <figure className="my-5 rounded-xl overflow-hidden border border-[#DDD9CE] dark:border-[#24242C] bg-[#FAF9F6] dark:bg-[#131318]">
      {!failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full max-h-[420px] object-cover block"
        />
      ) : (
        <div className="h-52 flex flex-col items-center justify-center gap-2 bg-[#ECE9DF] dark:bg-[#1A1A22] text-[#6B6760] dark:text-[#9A9AA6] p-6 text-center">
          <ImageIcon className="w-7 h-7 opacity-60" />
          <span className="text-xs max-w-md">{alt}</span>
        </div>
      )}
      {caption && (
        <figcaption className="px-4 py-2.5 text-xs text-[#5C5952] dark:text-[#9A9AA8] border-t border-[#E6E3DA] dark:border-[#22222A]">
          {caption}
        </figcaption>
      )}
    </figure>
  );
};

export const HelpView: React.FC<HelpViewProps> = ({
  isDarkTheme,
  targetSection = null,
  embedded = false,
  onJumpToEditor,
  onJumpTo3D,
  onOpenStandaloneExport,
}) => {
  const [activeChapterId, setActiveChapterId] = useState<string>(HELP_CHAPTERS[0].id);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingHtml, setExportingHtml] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<HelpPdfProgress | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<HelpSectionId | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const mobileBtnRefs = useRef<Record<string, HTMLElement | null>>({});
  const programmaticScrollUntilRef = useRef<number>(0);
  const highlightTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const diagrams = useMemo(
    () => ({
      imposition: getImpositionDiagramSvg(),
      prepress: getPrepressAnatomySvg(),
    }),
    []
  );

  const syncActiveChapterFromScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    if (Date.now() < programmaticScrollUntilRef.current) return;

    const containerTop = container.getBoundingClientRect().top;
    const offsets = HELP_CHAPTERS.map((ch) => {
      const el = sectionRefs.current[ch.id];
      const topRelativeToContainer = el
        ? el.getBoundingClientRect().top - containerTop
        : Number.POSITIVE_INFINITY;
      return { id: ch.id, topRelativeToContainer };
    });

    const nextId = computeActiveChapterId(offsets, {
      scrollTop: container.scrollTop,
      clientHeight: container.clientHeight,
      scrollHeight: container.scrollHeight,
      activationOffsetPx: 140,
    });

    if (nextId) {
      setActiveChapterId((prev) => (prev === nextId ? prev : nextId));
    }
  }, []);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    let rafId = 0;
    const onScrollOrResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncActiveChapterFromScroll();
      });
    };

    syncActiveChapterFromScroll();
    container.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [syncActiveChapterFromScroll]);

  useEffect(() => {
    const mobileBtn = mobileBtnRefs.current[activeChapterId];
    if (mobileBtn && mobileBtn.offsetParent !== null) {
      mobileBtn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [activeChapterId]);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const { blob, filename } = await exportHelpToPdf(
        HELP_CHAPTERS,
        HELP_SHORTCUTS,
        diagrams,
        (p) => setPdfProgress(p),
        HELP_COLOPHON
      );
      triggerBlobDownload(blob, filename);
      setFeedback(`Справка сохранена в ${filename} (${(blob.size / (1024 * 1024)).toFixed(2)} МБ).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось сформировать PDF справки.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportHtml = async () => {
    setExportingHtml(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const { blob, filename } = await exportHelpToHtml(
        HELP_CHAPTERS,
        HELP_SHORTCUTS,
        diagrams,
        isDarkTheme,
        HELP_COLOPHON
      );
      triggerBlobDownload(blob, filename);
      setFeedback(`Иллюстрированная справка сохранена в ${filename} (${Math.round(blob.size / 1024)} КБ).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось сформировать HTML справки.');
    } finally {
      setExportingHtml(false);
    }
  };

  const showBriefFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setFeedback(null), 2600);
  }, []);

  const flashSectionHighlight = useCallback((id: HelpSectionId) => {
    setHighlightedId(id);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => setHighlightedId(null), 1800);
  }, []);

  const scrollToSection = useCallback(
    (
      id: HelpSectionId,
      options?: {
        updateHash?: boolean;
        historyMode?: 'push' | 'replace';
        behavior?: ScrollBehavior;
        highlight?: boolean;
      }
    ) => {
      const updateHash = !embedded && options?.updateHash !== false;
      const behavior = options?.behavior ?? 'smooth';
      setActiveChapterId(id);
      programmaticScrollUntilRef.current = Date.now() + (behavior === 'smooth' ? 650 : 250);
      if (updateHash) {
        if (options?.historyMode === 'push') {
          pushUrlHash(formatHelpSectionHash(id));
        } else {
          setUrlHashSilently(formatHelpSectionHash(id));
        }
      }
      const el =
        sectionRefs.current[id] ||
        (!embedded ? document.getElementById(getHelpSectionDomId(id)) : null);
      if (el) {
        const container = scrollContainerRef.current;
        if (embedded && container) {
          const targetTop =
            el.getBoundingClientRect().top -
            container.getBoundingClientRect().top +
            container.scrollTop -
            56;
          container.scrollTo({ top: Math.max(0, targetTop), behavior });
        } else {
          el.scrollIntoView({ behavior, block: 'start' });
        }
        if (options?.highlight) flashSectionHighlight(id);
      }
    },
    [embedded, flashSectionHighlight]
  );

  const copyAnchorLink = useCallback(
    async (hash: string, label: string, key: string, sectionId?: HelpSectionId) => {
      if (!embedded) setUrlHashSilently(hash);
      if (sectionId) {
        scrollToSection(sectionId, { updateHash: false, behavior: 'smooth', highlight: true });
      }
      const url = await copyDeepLinkToClipboard(hash);
      setCopiedId(key);
      showBriefFeedback(
        url ? `Ссылка на «${label}» скопирована (${hash}).` : `Адрес раздела обновлён (${hash}).`
      );
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === key ? null : prev));
      }, 2000);
    },
    [scrollToSection, showBriefFeedback]
  );

  useEffect(() => {
    if (!targetSection) return;
    const raf = window.requestAnimationFrame(() => {
      scrollToSection(targetSection.id, { updateHash: false, behavior: 'smooth', highlight: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [targetSection, scrollToSection]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const extraJumpItems: Array<{ id: HelpSectionId; shortLabel: string }> = [
    { id: 'shortcuts', shortLabel: 'Клавиши' },
    { id: 'agent-api', shortLabel: 'API' },
    { id: 'colophon', shortLabel: 'Колофон' },
  ];

  const scrollToChapter = (id: string) => {
    scrollToSection(id as HelpSectionId, {
      updateHash: true,
      historyMode: 'push',
      behavior: 'smooth',
    });
  };

  return (
    <div
      ref={scrollContainerRef}
      data-help-scroll-container="true"
      className="flex-1 w-full h-full overflow-y-auto bg-[#F6F5F1] dark:bg-[#0B0B0D] text-[#171717] dark:text-[#EDEDEA]"
    >
      <div className={embedded ? 'px-4 sm:px-6 py-4' : 'max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10'}>
        {/* Editorial Hero Header + Export Actions */}
        {!embedded && (
        <div className="pb-6 sm:pb-8 border-b border-[#DDD9CE] dark:border-[#222228] flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-medium text-[#6B6760] dark:text-[#9A9AA6]">
              Иллюстрированное руководство · {HELP_CHAPTERS.length} разделов · схемы спуска и печати
            </div>
            <h1 className="group font-editorial text-3xl sm:text-4xl font-semibold tracking-tight text-balance flex items-center gap-2 flex-wrap">
              <span>Справка по вёрстке и печати в «Строфе»</span>
              <a
                href="#help"
                onClick={(e) => {
                  e.preventDefault();
                  void copyAnchorLink('#help', 'Справка', 'help-root');
                }}
                title="Скопировать ссылку на справку (#help)"
                aria-label="Скопировать ссылку на справку (#help)"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#8A857A] dark:text-[#787886] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-[#C85A32]/10 focus:opacity-100 opacity-75 sm:opacity-45 sm:group-hover:opacity-100 transition-all shrink-0"
              >
                {copiedId === 'help-root' ? (
                  <Check className="w-4 h-4 text-[#2E7D6B]" />
                ) : (
                  <Link2 className="w-4 h-4" />
                )}
              </a>
            </h1>
            <p className="text-sm text-[#5C5952] dark:text-[#A1A1AE] leading-relaxed">
              Начните со сквозного примера сборки макета A7 с нуля, а затем обращайтесь к разделам по мере надобности — у каждого раздела есть кнопка копирования точной <span className="font-mono-tabular text-[#C85A32] dark:text-[#F08860]">#ссылки</span> для отправки другому человеку.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exportingPdf || exportingHtml}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>{exportingPdf ? 'Сборка PDF…' : 'Скачать справку в PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportHtml}
              disabled={exportingPdf || exportingHtml}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium rounded-lg border border-[#D4D0C4] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#15151B] hover:border-[#C85A32] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#C85A32]" />
              <span>{exportingHtml ? 'Подготовка HTML…' : 'Скачать справку в HTML'}</span>
            </button>
          </div>
        </div>
        )}

        {/* Export progress / feedback bar */}
        {(exportingPdf && pdfProgress) && (
          <div className="mt-4 p-3.5 rounded-lg border border-[#DDD9CE] dark:border-[#25252E] bg-[#FAF9F6] dark:bg-[#14141A] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#5C5952] dark:text-[#A1A1AA]">
              <span>{pdfProgress.label}</span>
              <span className="font-mono-tabular">
                {Math.round((pdfProgress.current / Math.max(1, pdfProgress.total)) * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#E3E0D6] dark:bg-[#25252E] overflow-hidden">
              <div
                className="h-full bg-[#C85A32] transition-all duration-150"
                style={{
                  width: `${Math.round((pdfProgress.current / Math.max(1, pdfProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {feedback && (
          <div className="mt-4 flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#2E7D6B]/30 bg-[#2E7D6B]/10 text-xs text-[#206656] dark:text-[#6AD0B8]">
            <Check className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        {errorMsg && (
          <div className="mt-4 px-4 py-2.5 rounded-lg border border-[#C43E2F]/30 bg-[#C43E2F]/10 text-xs text-[#C43E2F] dark:text-[#F07163]">
            {errorMsg}
          </div>
        )}

        {/* Mobile Quick Chapter Jump Strip (always shown in embedded drawer) */}
        <div
          className={`${embedded ? '' : 'lg:hidden'} sticky top-0 z-20 -mx-4 ${embedded ? 'sm:-mx-6 sm:px-6' : ''} px-4 py-2.5 ${embedded ? 'mb-4' : 'mt-4'} bg-[#F6F5F1]/95 dark:bg-[#0B0B0D]/95 backdrop-blur-xs border-b border-[#E3DFD4] dark:border-[#1E1E26] flex items-center gap-2 overflow-x-auto`}
        >
          {HELP_CHAPTERS.map((ch) => {
            const isActive = activeChapterId === ch.id;
            const href = formatHelpSectionHash(ch.id as HelpSectionId);
            return (
              <a
                key={ch.id}
                ref={(node) => {
                  mobileBtnRefs.current[ch.id] = node;
                }}
                href={href}
                aria-current={isActive ? 'location' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToChapter(ch.id);
                }}
                className={`px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#C85A32] dark:text-[#F08860] font-medium'
                    : 'border-[#DDD9CE] dark:border-[#27272E] bg-[#FAF9F6] dark:bg-[#14141A] text-[#5C5952] dark:text-[#A1A1AA]'
                }`}
              >
                {ch.number}. {ch.title.split(' ').slice(0, 2).join(' ').replace(/[,.:;]+$/, '')}
              </a>
            );
          })}
          {extraJumpItems.map((item) => {
            const isActive = activeChapterId === item.id;
            const href = formatHelpSectionHash(item.id);
            return (
              <a
                key={item.id}
                ref={(node) => {
                  mobileBtnRefs.current[item.id] = node;
                }}
                href={href}
                aria-current={isActive ? 'location' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection(item.id, { updateHash: true, behavior: 'smooth', highlight: true });
                }}
                className={`px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#C85A32] dark:text-[#F08860] font-medium'
                    : 'border-[#DDD9CE] dark:border-[#27272E] bg-[#FAF9F6] dark:bg-[#14141A] text-[#5C5952] dark:text-[#A1A1AA]'
                }`}
              >
                {item.shortLabel}
              </a>
            );
          })}
        </div>

        {/* Two-column Documentation Layout */}
        <div
          className={
            embedded
              ? 'mt-2 space-y-8'
              : 'mt-6 lg:mt-8 grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-8 lg:gap-12 items-start'
          }
        >
          {/* Sticky Desktop Table of Contents */}
          {!embedded && (
          <aside className="hidden lg:block sticky top-6 space-y-6">
            <nav aria-label="Оглавление справки" className="space-y-1">
              <div className="text-xs font-semibold text-[#6B6760] dark:text-[#8E8E9B] mb-3">
                Оглавление
              </div>
              {HELP_CHAPTERS.map((ch) => {
                const isActive = activeChapterId === ch.id;
                const href = formatHelpSectionHash(ch.id as HelpSectionId);
                return (
                  <a
                    key={ch.id}
                    href={href}
                    data-toc-chapter={ch.id}
                    aria-current={isActive ? 'location' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToChapter(ch.id);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-start gap-2 cursor-pointer ${
                      isActive
                        ? 'bg-[#C85A32]/12 text-[#C85A32] dark:text-[#F08860] font-medium'
                        : 'text-[#5C5952] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <span className="font-mono-tabular opacity-75 shrink-0">{ch.number}.</span>
                    <span className="leading-snug">{ch.title}</span>
                  </a>
                );
              })}
            </nav>

            <div className="pt-5 border-t border-[#DDD9CE] dark:border-[#222228] space-y-2">
              <div className="text-xs font-semibold text-[#6B6760] dark:text-[#8E8E9B]">
                Быстрый переход
              </div>
              <a
                href="#help-walkthrough"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('walkthrough', { updateHash: true, behavior: 'smooth', highlight: true });
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-[#C85A32]/50 bg-[#C85A32]/8 text-[#9E411F] dark:text-[#F29C78] hover:border-[#C85A32] transition-colors font-medium cursor-pointer"
              >
                <Lightbulb className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
                <span>Сквозной пример A7</span>
              </a>
              <button
                type="button"
                onClick={onJumpToEditor}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#27272E] hover:border-[#C85A32] transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Открыть редактор</span>
              </button>
              <button
                type="button"
                onClick={onJumpTo3D}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#27272E] hover:border-[#C85A32] transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Смотреть 3D-буклет</span>
              </button>
              <button
                type="button"
                onClick={onOpenStandaloneExport}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#27272E] hover:border-[#C85A32] transition-colors cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>HTML-копия программы</span>
              </button>
              <a
                href="#help-shortcuts"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('shortcuts', { updateHash: true, behavior: 'smooth', highlight: true });
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#27272E] hover:border-[#C85A32] transition-colors cursor-pointer"
              >
                <Keyboard className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Горячие клавиши</span>
              </a>
              <a
                href="#help-agent-api"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('agent-api', { updateHash: true, behavior: 'smooth', highlight: true });
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#27272E] hover:border-[#C85A32] transition-colors cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5 text-[#2E7D6B]" />
                <span>API и скилы для агентов</span>
              </a>
              <a
                href="#help-colophon"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('colophon', { updateHash: true, behavior: 'smooth', highlight: true });
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#27272E] hover:border-[#C85A32] transition-colors cursor-pointer"
              >
                <Feather className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Колофон и благодарности</span>
              </a>
            </div>
          </aside>
          )}

          {/* Main Illustrated Guide Content */}
          <article className="space-y-12 min-w-0">
            {HELP_CHAPTERS.map((ch) => {
              const sectionId = ch.id as HelpSectionId;
              const hash = formatHelpSectionHash(sectionId);
              const isHighlighted = highlightedId === sectionId;
              return (
              <section
                key={ch.id}
                ref={(node) => {
                  sectionRefs.current[ch.id] = node;
                }}
                id={getHelpSectionDomId(sectionId)}
                className={`scroll-mt-16 lg:scroll-mt-6 -mx-2 px-2 pt-2 sm:-mx-3 sm:px-3 pb-10 border-b border-[#E3DFD4] dark:border-[#202028] rounded-xl transition-all duration-500 ${
                  isHighlighted
                    ? 'bg-[#C85A32]/[0.045] dark:bg-[#C85A32]/[0.09] ring-1 ring-[#C85A32]/40'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="text-xs font-mono-tabular font-semibold text-[#C85A32] dark:text-[#F08860]">
                    Раздел {ch.number}
                  </div>
                  <a
                    href={hash}
                    onClick={(e) => {
                      e.preventDefault();
                      void copyAnchorLink(hash, ch.title, ch.id, sectionId);
                    }}
                    title={`Скопировать ссылку на раздел (${hash})`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono-tabular text-[#7A756B] dark:text-[#8E8E9E] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-[#C85A32]/10 transition-colors shrink-0"
                  >
                    {copiedId === ch.id ? (
                      <>
                        <Check className="w-3 h-3 text-[#2E7D6B]" />
                        <span>Скопировано</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3 h-3" />
                        <span className="hidden sm:inline">{hash}</span>
                        <span className="sm:hidden">#</span>
                      </>
                    )}
                  </a>
                </div>
                <h2 className="group font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-balance flex items-center gap-2 flex-wrap">
                  <span>{ch.title}</span>
                  <a
                    href={hash}
                    onClick={(e) => {
                      e.preventDefault();
                      void copyAnchorLink(hash, ch.title, ch.id, sectionId);
                    }}
                    title={`Скопировать ссылку (${hash})`}
                    aria-label={`Скопировать ссылку на раздел «${ch.title}»`}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[#8A857A] dark:text-[#787886] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-[#C85A32]/10 opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all shrink-0"
                  >
                    <Link2 className="w-4 h-4" />
                  </a>
                </h2>
                <p className="mt-2 text-sm text-[#5C5952] dark:text-[#9E9EAB] leading-relaxed">
                  {ch.summary}
                </p>

                {ch.imageUrl && (
                  <HelpIllustration
                    src={ch.imageUrl}
                    alt={ch.imageAlt || ch.title}
                    caption={ch.imageCaption}
                  />
                )}

                <div className="mt-4 space-y-3.5 text-sm sm:text-[15px] leading-relaxed text-[#262420] dark:text-[#DCDCE2]">
                  {ch.paragraphs.map((para, idx) => (
                    <p key={idx}>{para}</p>
                  ))}
                </div>

                {ch.bullets && ch.bullets.length > 0 && (
                  <ul className="mt-4 space-y-2.5 text-sm text-[#2E2C28] dark:text-[#D2D2DA]">
                    {ch.bullets.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                        <span
                          aria-hidden="true"
                          className="mt-2 w-1.5 h-1.5 rounded-full bg-[#C85A32] shrink-0"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {ch.table && (
                  <div className="mt-5 rounded-xl border border-[#DDD9CE] dark:border-[#24242E] bg-[#FAF9F6] dark:bg-[#131318] overflow-hidden">
                    {ch.table.caption && (
                      <div className="px-4 py-2.5 text-xs font-medium text-[#5C5952] dark:text-[#9E9EAB] border-b border-[#E5E1D6] dark:border-[#22222B] bg-[#F3F0E8]/70 dark:bg-[#181820]">
                        {ch.table.caption}
                      </div>
                    )}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs leading-relaxed">
                        <thead>
                          <tr className="border-b border-[#E5E1D6] dark:border-[#22222B] text-[#6B6760] dark:text-[#9696A4]">
                            {ch.table.headers.map((header, idx) => (
                              <th key={idx} className="py-2.5 px-3.5 font-semibold whitespace-nowrap">
                                {header}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {ch.table.rows.map((row, rowIdx) => (
                            <tr
                              key={rowIdx}
                              className="border-b last:border-b-0 border-[#ECE8DE] dark:border-[#1E1E26] align-top"
                            >
                              {row.map((cell, cellIdx) => (
                                <td
                                  key={cellIdx}
                                  className={`py-2 px-3.5 ${
                                    cellIdx === 0 || cellIdx === 1
                                      ? 'font-mono-tabular text-[11px] text-[#1D1B18] dark:text-[#ECECF2] whitespace-nowrap'
                                      : 'text-[#34312C] dark:text-[#D0D0DA] min-w-[200px]'
                                  }`}
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {ch.diagramId && (
                  <div
                    className="mt-6 rounded-xl overflow-hidden border border-[#DDD9CE] dark:border-[#272732]"
                    // Safe static internal SVG diagram generated in helpContent.ts
                    dangerouslySetInnerHTML={{ __html: diagrams[ch.diagramId] }}
                  />
                )}

                {ch.tip && (
                  <div className="mt-5 p-4 rounded-xl border border-[#DDD9CE] dark:border-[#272732] bg-[#EFECE3] dark:bg-[#15151C] space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#B44A24] dark:text-[#F08860]">
                      <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                      <span>{ch.tip.title}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-[#3A3731] dark:text-[#C8C8D2] leading-relaxed">
                      {ch.tip.text}
                    </p>
                  </div>
                )}
              </section>
              );
            })}

            {/* Keyboard & Controls Quick Reference */}
            <section
              ref={(node) => {
                sectionRefs.current.shortcuts = node;
              }}
              id={getHelpSectionDomId('shortcuts')}
              className={`scroll-mt-16 lg:scroll-mt-6 -mx-2 px-2 pt-2 sm:-mx-3 sm:px-3 pb-6 space-y-4 rounded-xl transition-all duration-500 ${
                highlightedId === 'shortcuts'
                  ? 'bg-[#C85A32]/[0.045] dark:bg-[#C85A32]/[0.09] ring-1 ring-[#C85A32]/40'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Keyboard className="w-4 h-4 text-[#C85A32]" />
                  <h2 className="font-editorial text-2xl font-semibold">
                    Быстрое управление и горячие клавиши
                  </h2>
                </div>
                <a
                  href="#help-shortcuts"
                  onClick={(e) => {
                    e.preventDefault();
                    void copyAnchorLink(
                      '#help-shortcuts',
                      'Горячие клавиши',
                      'shortcuts',
                      'shortcuts'
                    );
                  }}
                  title="Скопировать ссылку на раздел (#help-shortcuts)"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono-tabular text-[#7A756B] dark:text-[#8E8E9E] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-[#C85A32]/10 transition-colors shrink-0"
                >
                  {copiedId === 'shortcuts' ? (
                    <>
                      <Check className="w-3 h-3 text-[#2E7D6B]" />
                      <span>Скопировано</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3 h-3" />
                      <span className="hidden sm:inline">#help-shortcuts</span>
                      <span className="sm:hidden">#</span>
                    </>
                  )}
                </a>
              </div>

              <div className="rounded-xl border border-[#DDD9CE] dark:border-[#24242E] bg-[#FAF9F6] dark:bg-[#131318] overflow-hidden">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-[#E5E1D6] dark:border-[#22222B] text-[#6B6760] dark:text-[#9696A4]">
                      <th className="py-2.5 px-4 font-medium w-44">Клавиша / жест</th>
                      <th className="py-2.5 px-4 font-medium">Действие</th>
                    </tr>
                  </thead>
                  <tbody>
                    {HELP_SHORTCUTS.map((sc) => (
                      <tr
                        key={sc.keys}
                        className="border-b last:border-b-0 border-[#ECE8DE] dark:border-[#1E1E26]"
                      >
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <kbd className="inline-block whitespace-nowrap px-2 py-0.5 text-xs font-mono-tabular rounded border border-[#D4D0C4] dark:border-[#2E2E3A] bg-[#F1EFE8] dark:bg-[#1B1B24]">
                            {sc.keys}
                          </kbd>
                        </td>
                        <td className="py-2.5 px-4 text-[#34312C] dark:text-[#D0D0DA]">
                          {sc.action}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <div
              ref={(node) => {
                sectionRefs.current['agent-api'] = node;
              }}
            >
              <AgentApiHelpSection
                isHighlighted={highlightedId === 'agent-api'}
                onNavigateAnchor={() => setActiveChapterId('agent-api')}
              />
            </div>

            {/* Book-style Colophon & Acknowledgements */}
            <section
              ref={(node) => {
                sectionRefs.current.colophon = node;
              }}
              id={getHelpSectionDomId('colophon')}
              aria-labelledby="help-colophon-heading"
              className={`scroll-mt-16 lg:scroll-mt-6 -mx-2 px-2 sm:-mx-3 sm:px-3 pt-4 pb-10 rounded-xl transition-all duration-500 ${
                highlightedId === 'colophon'
                  ? 'bg-[#C85A32]/[0.045] dark:bg-[#C85A32]/[0.09] ring-1 ring-[#C85A32]/40'
                  : ''
              }`}
            >
              <div className="flex items-center gap-4 mb-8" aria-hidden="true">
                <span className="h-px flex-1 bg-[#D8D3C6] dark:bg-[#262630]" />
                <span className="font-editorial text-2xl leading-none text-[#C85A32] dark:text-[#E5835B] select-none">
                  {HELP_COLOPHON.ornament}
                </span>
                <span className="h-px flex-1 bg-[#D8D3C6] dark:bg-[#262630]" />
              </div>

              <div className="max-w-2xl mx-auto text-center px-4 sm:px-6">
                <div className="text-[11px] font-medium tracking-[0.18em] uppercase text-[#6B6760] dark:text-[#9696A4]">
                  {HELP_COLOPHON.label}
                </div>
                <h2
                  id="help-colophon-heading"
                  className="mt-2 font-editorial text-2xl sm:text-[28px] font-semibold tracking-tight text-[#171717] dark:text-[#F0EFEA] inline-flex items-center justify-center gap-2 flex-wrap"
                >
                  <span>{HELP_COLOPHON.heading}</span>
                  <a
                    href="#help-colophon"
                    onClick={(e) => {
                      e.preventDefault();
                      void copyAnchorLink('#help-colophon', 'Колофон', 'colophon', 'colophon');
                    }}
                    title="Скопировать ссылку на колофон (#help-colophon)"
                    aria-label="Скопировать ссылку на колофон (#help-colophon)"
                    className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[#8A857A] dark:text-[#787886] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-[#C85A32]/10 transition-colors shrink-0"
                  >
                    {copiedId === 'colophon' ? (
                      <Check className="w-4 h-4 text-[#2E7D6B]" />
                    ) : (
                      <Link2 className="w-4 h-4" />
                    )}
                  </a>
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#524F49] dark:text-[#A4A4B0] text-balance">
                  {HELP_COLOPHON.dedication}
                </p>

                <dl className="mt-8 grid grid-cols-1 sm:grid-cols-2 border-y border-[#E0DBD0] dark:border-[#24242E] divide-y sm:divide-y-0 sm:divide-x divide-[#E0DBD0] dark:divide-[#24242E]">
                  {HELP_COLOPHON.entries.map((entry) => (
                    <div key={entry.role} className="py-5 px-4 sm:px-6 flex flex-col items-center justify-start gap-1.5">
                      <dt className="text-[11px] tracking-[0.12em] uppercase text-[#767168] dark:text-[#8F8F9E]">
                        {entry.role}
                      </dt>
                      <dd className="font-editorial text-xl font-semibold text-[#1A1815] dark:text-[#F2F1EC] leading-snug">
                        {entry.name}
                      </dd>
                      {entry.linkUrl && (
                        <dd className="mt-0.5">
                          <a
                            href={entry.linkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[#B44A24] dark:text-[#F08860] underline decoration-[#C85A32]/40 underline-offset-4 hover:decoration-[#C85A32] transition-colors"
                          >
                            <span>{entry.linkLabel || entry.linkUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        </dd>
                      )}
                    </div>
                  ))}
                </dl>

                <p className="mt-7 font-editorial italic text-[15px] text-[#5C5952] dark:text-[#9A9AA8]">
                  {HELP_COLOPHON.closingLine}
                </p>
              </div>
            </section>
          </article>
        </div>
      </div>
    </div>
  );
};
