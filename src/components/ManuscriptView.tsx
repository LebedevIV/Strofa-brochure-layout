import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpToLine,
  BookOpen,
  Check,
  FileText,
  Loader2,
  Merge,
  MoreHorizontal,
  Redo2,
  RefreshCw,
  Scissors,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react';
import { PAPER_FORMATS, type ChapbookProject } from '../types/chapbook';
import { requestSmartManuscriptSplit, type AiStatusResponse } from '../services/aiClient';
import { joinSmartSplitSegments } from '../utils/voiceCommands';
import { detectSplitStanzasInManuscript } from '../utils/preflight';
import {
  applyImportedPoemsToProject,
  extractStructuredTextFromDocx,
  findActiveManuscriptBlockIndex,
  insertPageBreakAtCursor,
  mergeManuscriptBlockWithPrevious,
  normalizeBreakDelimiter,
  parseManuscriptBlocksWithRanges,
  removePageBreakNearCursor,
  serializeProjectPoemsToManuscript,
} from '../utils/bulkImport';
import {
  createHistoryState,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '../utils/historyStack';
import { MAX_SHEETS } from '../utils/imposition';
import { computeManuscriptHints } from '../utils/guidedHints';
import {
  computeManuscriptSheetPlan,
  type PageCountMode,
} from '../utils/autoPageCount';

export interface ManuscriptExternalAction {
  id: number;
  kind: 'insert_break' | 'remove_break' | 'undo' | 'redo' | 'apply' | 'smart_split';
}

interface ManuscriptViewProps {
  project: ChapbookProject;
  initialText?: string | null;
  sourceFilename?: string | null;
  aiStatus?: AiStatusResponse;
  externalAction?: ManuscriptExternalAction | null;
  guidedHintsEnabled?: boolean;
  pageCountMode?: PageCountMode;
  onChangePageCountMode?: (mode: PageCountMode) => void;
  onDisableGuidedHints?: () => void;
  onApplyManuscript: (nextProject: ChapbookProject, summaryText: string) => void;
  onJumpToPage: (pageNumber: number) => void;
  onDraftChange?: (text: string, filename: string | null) => void;
  onNotify?: (message: string) => void;
}

export const ManuscriptView: React.FC<ManuscriptViewProps> = ({
  project,
  initialText,
  sourceFilename: initialFilename,
  aiStatus,
  externalAction,
  guidedHintsEnabled = true,
  pageCountMode = 'manual',
  onChangePageCountMode,
  onDisableGuidedHints,
  onApplyManuscript,
  onJumpToPage,
  onDraftChange,
  onNotify,
}) => {
  const [history, setHistory] = useState<HistoryState<string>>(() =>
    createHistoryState(
      initialText !== undefined && initialText !== null
        ? initialText
        : serializeProjectPoemsToManuscript(project)
    )
  );
  const [sourceName, setSourceName] = useState<string | null>(initialFilename || null);
  const [mode, setMode] = useState<'replace-poems' | 'append'>('replace-poems');
  const [autoApply, setAutoApply] = useState<boolean>(false);
  const [lastAppliedText, setLastAppliedText] = useState<string>(() =>
    initialText !== undefined && initialText !== null ? '' : history.present
  );
  const [cursorPos, setCursorPos] = useState<number>(0);
  const [mobilePane, setMobilePane] = useState<'text' | 'pages'>('text');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [readingFile, setReadingFile] = useState<boolean>(false);
  const [aiSplitting, setAiSplitting] = useState<boolean>(false);
  const lastExternalActionIdRef = useRef<number>(0);
  const [delimiterInput, setDelimiterInput] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('strofa_manuscript_delimiter_v1');
      return saved ? saved.slice(0, 32) : '---';
    } catch {
      return '---';
    }
  });
  const activeDelimiter = useMemo(() => normalizeBreakDelimiter(delimiterInput), [delimiterInput]);

  const handleDelimiterChange = (nextRaw: string) => {
    const safe = nextRaw.slice(0, 32);
    setDelimiterInput(safe);
    try {
      if (safe.trim()) {
        window.localStorage.setItem('strofa_manuscript_delimiter_v1', safe);
      } else {
        window.localStorage.removeItem('strofa_manuscript_delimiter_v1');
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  };

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const lastTypeTimeRef = useRef<number>(0);
  const prevProjectIdRef = useRef<string>(project.id);
  const prevInitialTextRef = useRef<string | null | undefined>(initialText);
  const pendingSelectionRef = useRef<{ pos: number; scrollTop: number | null; focus: boolean } | null>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const rawText = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  // Sync if caller switches project or sends fresh imported text from BulkImportModal
  useEffect(() => {
    if (project.id !== prevProjectIdRef.current) {
      prevProjectIdRef.current = project.id;
      const seed =
        initialText !== undefined && initialText !== null
          ? initialText
          : serializeProjectPoemsToManuscript(project);
      setHistory(createHistoryState(seed));
      setLastAppliedText(initialText !== undefined && initialText !== null ? '' : seed);
      setSourceName(initialFilename || null);
      prevInitialTextRef.current = initialText;
      setErrorMsg(null);
      return;
    }
    if (
      initialText !== undefined &&
      initialText !== null &&
      initialText !== prevInitialTextRef.current
    ) {
      prevInitialTextRef.current = initialText;
      setHistory((prev) => pushHistory(prev, initialText));
      setSourceName(initialFilename || null);
      setLastAppliedText('');
      setErrorMsg(null);
    }
  }, [project, initialText, initialFilename]);

  const blocks = useMemo(
    () => parseManuscriptBlocksWithRanges(rawText, activeDelimiter),
    [rawText, activeDelimiter]
  );
  const activeBlockIndex = useMemo(
    () => findActiveManuscriptBlockIndex(blocks, cursorPos),
    [blocks, cursorPos]
  );

  const insertStartPage = useMemo(() => {
    if (mode === 'replace-poems') return 5;
    const interior = project.pages.slice(0, Math.max(0, project.pages.length - 2));
    let lastUsed = 4;
    for (const p of interior) {
      if (
        p.pageNumber >= 5 &&
        (p.title.trim() || p.body.trim() || p.epigraph.trim() || p.illustration)
      ) {
        lastUsed = p.pageNumber;
      }
    }
    return lastUsed + 1;
  }, [mode, project.pages]);

  const sheetPlan = useMemo(
    () =>
      computeManuscriptSheetPlan({
        blocksCount: blocks.length,
        insertStartPage,
        currentSheetCount: project.settings.sheetCount,
        mode: pageCountMode,
        maxSheets: MAX_SHEETS,
      }),
    [blocks.length, insertStartPage, project.settings.sheetCount, pageCountMode]
  );
  const estimatedSheets = sheetPlan.sheetCount;
  const stanzaWarnings = useMemo(
    () => (rawText.trim() ? detectSplitStanzasInManuscript(rawText, activeDelimiter) : []),
    [rawText, activeDelimiter]
  );

  const isDirty = rawText.trim().length > 0 && rawText !== lastAppliedText;

  const manuscriptHints = useMemo(
    () =>
      computeManuscriptHints({
        rawText,
        blocksCount: blocks.length,
        isDirty,
        enabled: guidedHintsEnabled,
        aiAvailable: Boolean(aiStatus?.available),
      }),
    [rawText, blocks.length, isDirty, guidedHintsEnabled, aiStatus?.available]
  );
  const hlTextarea = manuscriptHints.targets.includes('textarea');
  const hlUpload = manuscriptHints.targets.includes('upload');
  const hlDelimiter = manuscriptHints.targets.includes('delimiter');
  const hlInsertBreak = manuscriptHints.targets.includes('insert-break');
  const hlApply = manuscriptHints.targets.includes('apply');
  const hlMobileMenu = manuscriptHints.mobileMenuDot && !mobileMenuOpen;

  const commitText = (
    nextText: string,
    options?: {
      coalesce?: boolean;
      nextCursor?: number;
      restoreScrollTop?: number | null;
      refocus?: boolean;
    }
  ) => {
    setErrorMsg(null);
    if (typeof options?.nextCursor === 'number') {
      pendingSelectionRef.current = {
        pos: Math.max(0, Math.min(nextText.length, options.nextCursor)),
        scrollTop:
          typeof options.restoreScrollTop === 'number'
            ? options.restoreScrollTop
            : textareaRef.current
              ? textareaRef.current.scrollTop
              : null,
        focus: options.refocus !== false,
      };
      setCursorPos(pendingSelectionRef.current.pos);
    }
    setHistory((prev) => pushHistory(prev, nextText, { coalesce: options?.coalesce }));
    prevInitialTextRef.current = nextText;
    onDraftChange?.(nextText, sourceName);
  };

  // Restore cursor & scrollTop synchronously right after React writes the updated textarea value
  // so Chromium never resets selectionStart to the end or scrolls to the bottom of the document.
  useLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    if (!pending) return;
    pendingSelectionRef.current = null;
    const el = textareaRef.current;
    if (!el) return;
    const safePos = Math.max(0, Math.min(el.value.length, pending.pos));
    if (pending.focus) {
      el.focus({ preventScroll: true });
    }
    el.setSelectionRange(safePos, safePos);
    if (typeof pending.scrollTop === 'number') {
      el.scrollTop = pending.scrollTop;
    }
  }, [rawText]);

  const applyToBooklet = (silent = false) => {
    if (blocks.length === 0) {
      if (!silent) {
        setErrorMsg('Добавьте текст или загрузите файл, чтобы подготовить страницы.');
      }
      return;
    }
    const poems = blocks.map((b) => b.poem);
    const result = applyImportedPoemsToProject(project, poems, mode, {
      allowShrink: pageCountMode === 'auto',
    });
    const summary =
      result.truncatedCount > 0
        ? `Рукопись применена: ${result.importedCount} стр. (${result.truncatedCount} не вошли в лимит 100 стр.).`
        : `Макет обновлён: ${result.importedCount} стр. · ${result.newSheetCount} лист. (${result.newSheetCount * 4} стр.).`;
    setLastAppliedText(rawText);
    setErrorMsg(null);
    if (!silent) {
      setStatusMessage(summary);
      window.setTimeout(() => setStatusMessage(null), 3200);
    }
    onApplyManuscript(result.project, summary);
  };

  // Optional debounced auto-apply (off by default to protect manual page styles & cloud traffic)
  useEffect(() => {
    if (!autoApply || !isDirty || blocks.length === 0) return;
    const timer = window.setTimeout(() => {
      applyToBooklet(true);
    }, 650);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoApply, rawText, mode]);

  const handleInsertBreak = () => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : cursorPos;
    const end = el ? el.selectionEnd : cursorPos;
    const scrollTop = el ? el.scrollTop : null;
    const res = insertPageBreakAtCursor(rawText, start, end, activeDelimiter);
    lastTypeTimeRef.current = 0;
    commitText(res.nextText, {
      coalesce: false,
      nextCursor: res.nextCursor,
      restoreScrollTop: scrollTop,
      refocus: true,
    });
    setStatusMessage(`Вставлен разрыв страницы (${activeDelimiter}).`);
    window.setTimeout(() => setStatusMessage(null), 2000);
  };

  const handleRemoveBreak = () => {
    const el = textareaRef.current;
    const pos = el ? el.selectionStart : cursorPos;
    const scrollTop = el ? el.scrollTop : null;
    const res = removePageBreakNearCursor(rawText, pos, activeDelimiter);
    if (!res.removed) {
      setStatusMessage(`Рядом с курсором нет разделителя ${activeDelimiter}.`);
      window.setTimeout(() => setStatusMessage(null), 2400);
      return;
    }
    lastTypeTimeRef.current = 0;
    commitText(res.nextText, {
      coalesce: false,
      nextCursor: res.nextCursor,
      restoreScrollTop: scrollTop,
      refocus: true,
    });
    setStatusMessage('Разрыв убран — тексты объединены.');
    window.setTimeout(() => setStatusMessage(null), 2200);
  };

  const handleMergeBlock = (blockIndex: number) => {
    const res = mergeManuscriptBlockWithPrevious(rawText, blockIndex, activeDelimiter);
    if (!res.merged) return;
    lastTypeTimeRef.current = 0;
    commitText(res.nextText, { coalesce: false });
    setStatusMessage(`Блок ${blockIndex + 1} объединён с предыдущим.`);
    window.setTimeout(() => setStatusMessage(null), 2200);
  };

  const handleSmartAiSplit = async () => {
    if (aiSplitting) return;
    if (!aiStatus?.available) {
      const msg =
        aiStatus?.mode === 'standalone'
          ? 'Умная AI-разбивка доступна только в серверной веб-версии.'
          : 'Серверный Gemini не настроен (GEMINI_API_KEY).';
      setErrorMsg(msg);
      onNotify?.(msg);
      return;
    }
    if (!rawText.trim()) {
      const msg = 'Сначала добавьте текст стихов или загрузите файл.';
      setErrorMsg(msg);
      onNotify?.(msg);
      return;
    }
    setAiSplitting(true);
    setErrorMsg(null);
    setStatusMessage('Gemini анализирует структуру рукописи…');
    try {
      const formatLabel =
        PAPER_FORMATS.find((f) => f.id === project.settings.formatId)?.shortLabel || 'Свой';
      const res = await requestSmartManuscriptSplit({
        text: rawText,
        delimiter: activeDelimiter,
        formatHint: `${formatLabel}, шрифт ${project.settings.defaultFontSizePt} pt`,
      });
      const joined = joinSmartSplitSegments(res.segments, activeDelimiter);
      if (!joined) {
        throw new Error('AI не вернул ни одной заполненной страницы.');
      }
      lastTypeTimeRef.current = 0;
      commitText(joined, { coalesce: false, nextCursor: 0 });
      const quotaSuffix = res.quota
        ? ` Осталось AI-запросов на сегодня: ${res.quota.remaining}/${res.quota.limit}.`
        : '';
      const msg = `${res.summary} Можно отменить кнопкой «Отменить».${quotaSuffix}`;
      setStatusMessage(msg);
      onNotify?.(msg);
      window.setTimeout(() => setStatusMessage(null), 5000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось выполнить AI-разбивку.';
      setErrorMsg(msg);
      setStatusMessage(null);
      onNotify?.(msg);
    } finally {
      setAiSplitting(false);
    }
  };

  useEffect(() => {
    if (!externalAction || externalAction.id === lastExternalActionIdRef.current) return;
    lastExternalActionIdRef.current = externalAction.id;
    switch (externalAction.kind) {
      case 'insert_break':
        handleInsertBreak();
        break;
      case 'remove_break':
        handleRemoveBreak();
        break;
      case 'undo':
        handleUndo();
        break;
      case 'redo':
        handleRedo();
        break;
      case 'apply':
        applyToBooklet(false);
        break;
      case 'smart_split':
        void handleSmartAiSplit();
        break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalAction]);

  const handleUndo = () => {
    if (!canUndo) return;
    lastTypeTimeRef.current = 0;
    const el = textareaRef.current;
    const scrollTop = el ? el.scrollTop : null;
    const pos = el ? el.selectionStart : cursorPos;
    const next = undoHistory(history);
    pendingSelectionRef.current = {
      pos: Math.max(0, Math.min(next.present.length, pos)),
      scrollTop,
      focus: document.activeElement === el,
    };
    setCursorPos(pendingSelectionRef.current.pos);
    prevInitialTextRef.current = next.present;
    setHistory(next);
    onDraftChange?.(next.present, sourceName);
  };

  const handleRedo = () => {
    if (!canRedo) return;
    lastTypeTimeRef.current = 0;
    const el = textareaRef.current;
    const scrollTop = el ? el.scrollTop : null;
    const pos = el ? el.selectionStart : cursorPos;
    const next = redoHistory(history);
    pendingSelectionRef.current = {
      pos: Math.max(0, Math.min(next.present.length, pos)),
      scrollTop,
      focus: document.activeElement === el,
    };
    setCursorPos(pendingSelectionRef.current.pos);
    prevInitialTextRef.current = next.present;
    setHistory(next);
    onDraftChange?.(next.present, sourceName);
  };

  const handleLoadFromPages = () => {
    const rebuilt = serializeProjectPoemsToManuscript(project);
    lastTypeTimeRef.current = 0;
    setSourceName(null);
    commitText(rebuilt, { coalesce: false, nextCursor: 0 });
    setLastAppliedText(rebuilt);
    setStatusMessage(
      rebuilt ? 'Загружен текст со страниц сборника.' : 'Во внутренних страницах пока нет текста.'
    );
    window.setTimeout(() => setStatusMessage(null), 2400);
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setReadingFile(true);
    setErrorMsg(null);
    try {
      const lower = file.name.toLowerCase();
      let extracted = '';
      if (lower.endsWith('.docx')) {
        const buf = new Uint8Array(await file.arrayBuffer());
        extracted = extractStructuredTextFromDocx(buf);
      } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) {
        extracted = await file.text();
      } else {
        throw new Error('Поддерживаются файлы .txt, .md и .docx.');
      }
      lastTypeTimeRef.current = 0;
      setSourceName(file.name);
      commitText(extracted, { coalesce: false, nextCursor: 0 });
      setStatusMessage(`Файл «${file.name}» загружен в редактор рукописи.`);
      window.setTimeout(() => setStatusMessage(null), 2800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось прочитать файл рукописи.');
    } finally {
      setReadingFile(false);
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    const now = Date.now();
    const shouldCoalesce = now - lastTypeTimeRef.current < 900;
    lastTypeTimeRef.current = now;
    setCursorPos(e.target.selectionStart);
    commitText(nextVal, { coalesce: shouldCoalesce });
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const isMod = e.metaKey || e.ctrlKey;
    if (isMod && e.key === 'Enter') {
      e.preventDefault();
      handleInsertBreak();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      handleUndo();
      return;
    }
    if (isMod && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault();
      e.stopPropagation();
      handleRedo();
    }
  };

  const jumpCursorToBlock = (start: number, end: number) => {
    setMobilePane('text');
    setCursorPos(start);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
      // Scroll textarea roughly to the block
      const lineCount = rawText.slice(0, start).split('\n').length;
      const lineHeightPx = 22;
      el.scrollTop = Math.max(0, (lineCount - 4) * lineHeightPx);
    });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F6F5F1] dark:bg-[#0B0B0D] text-[#171717] dark:text-[#EDEDEA]">
      {/* Shared hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.markdown,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => void handleFilePick(e)}
        className="hidden"
      />

      {/* Mobile Compact Single-Row Toolbar (< md): Break, Remove Break, Undo, Redo always visible */}
      <div className="md:hidden shrink-0 px-2.5 py-2 border-b border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#101014] flex items-center justify-between gap-1.5 relative">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleInsertBreak}
            title={`Вставить разрыв страницы (${activeDelimiter}) в позиции курсора`}
            aria-label="Разрыв страницы"
            className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg border border-[#C85A32]/50 bg-[#C85A32]/10 text-[#A63F1E] dark:text-[#F49A74] active:bg-[#C85A32]/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hlInsertBreak ? 'strofa-guide-pulse' : ''
            }`}
          >
            <Scissors className="w-3.5 h-3.5 shrink-0" />
            <span>Разрыв</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleRemoveBreak}
            title={`Убрать ближайший разделитель ${activeDelimiter} и объединить тексты`}
            aria-label="Убрать разрыв"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] active:bg-black/5 dark:active:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Merge className="w-3.5 h-3.5 shrink-0" />
            <span>Убрать</span>
          </button>

          <div className="flex items-center rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] overflow-hidden shrink-0">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleUndo}
              disabled={!canUndo}
              title="Отменить действие"
              aria-label="Отменить действие"
              className="p-1.5 disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleRedo}
              disabled={!canRedo}
              title="Вернуть действие"
              aria-label="Вернуть действие"
              className="p-1.5 border-l border-[#DDD9CE] dark:border-[#2A2A33] disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div ref={mobileMenuRef} className="relative shrink-0">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-haspopup="menu"
              aria-label="Дополнительные действия с рукописью"
              className={`relative inline-flex items-center gap-1 px-1.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                mobileMenuOpen
                  ? 'border-[#C85A32] bg-[#C85A32]/10 text-[#C85A32] dark:text-[#F49A74]'
                  : 'border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE]'
              } ${hlMobileMenu ? 'strofa-guide-pulse' : ''}`}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
              <span className="hidden min-[440px]:inline">Ещё</span>
              {hlMobileMenu && <span className="strofa-guide-dot" aria-hidden="true" />}
            </button>

            {mobileMenuOpen && (
              <div
                role="menu"
                aria-label="Инструменты рукописи"
                className="fixed left-3 right-3 mt-2 z-50 rounded-xl border border-[#DDD9CE] dark:border-[#2E2E3A] bg-[#FAF9F6] dark:bg-[#14141B] shadow-2xl p-2 space-y-1"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={readingFile}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg border border-transparent hover:bg-black/5 dark:hover:bg-white/5 text-left cursor-pointer disabled:opacity-50 ${
                    hlUpload ? 'strofa-guide-pulse bg-[#C85A32]/8' : ''
                  }`}
                >
                  <Upload className="w-4 h-4 text-[#C85A32] shrink-0" />
                  <span>{readingFile ? 'Чтение файла…' : 'Загрузить файл (.docx, .md, .txt)'}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleLoadFromPages();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg hover:bg-black/5 dark:hover:bg-white/5 text-left cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 text-[#6B6760] dark:text-[#9A9AA6] shrink-0" />
                  <span>Собрать текст из страниц сборника</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={aiSplitting || !aiStatus?.available}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleSmartAiSplit();
                  }}
                  title={
                    aiStatus?.available
                      ? 'Умная разбивка рукописи на страницы через Gemini'
                      : aiStatus?.mode === 'standalone'
                        ? 'Доступно только в серверной веб-версии'
                        : 'Требуется GEMINI_API_KEY на сервере'
                  }
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg hover:bg-black/5 dark:hover:bg-white/5 text-left cursor-pointer disabled:opacity-45"
                >
                  {aiSplitting ? (
                    <Loader2 className="w-4 h-4 text-[#C85A32] animate-spin shrink-0" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-[#C85A32] shrink-0" />
                  )}
                  <span>
                    {aiSplitting
                      ? 'AI-разбивка…'
                      : aiStatus?.available
                        ? 'Умная AI-разбивка (Gemini)'
                        : 'AI-разбивка (нужен сервер)'}
                  </span>
                </button>

                <div className="my-1 border-t border-[#E5E2D8] dark:border-[#24242E]" />

                <div className="px-3 py-1.5 space-y-1.5">
                  <label
                    className={`block text-[11px] ${
                      hlDelimiter
                        ? 'font-semibold text-[#A63F1E] dark:text-[#F49A74]'
                        : 'text-[#6B6760] dark:text-[#9A9AA6]'
                    }`}
                  >
                    Разделитель страниц (на отдельной строке)
                  </label>
                  <input
                    type="text"
                    aria-label="Символы-разделители страниц"
                    value={delimiterInput}
                    onChange={(e) => handleDelimiterChange(e.target.value)}
                    maxLength={32}
                    placeholder="---"
                    className={`w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] bg-white dark:bg-[#191922] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32] ${
                      hlDelimiter ? 'strofa-guide-pulse' : ''
                    }`}
                  />
                </div>

                <div className="px-3 py-1.5 space-y-1.5">
                  <label className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                    Режим переноса в макет
                  </label>
                  <select
                    aria-label="Режим переноса рукописи"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as 'replace-poems' | 'append')}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] bg-white dark:bg-[#191922] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32]"
                  >
                    <option value="replace-poems">Заменить стихи (со стр. 5)</option>
                    <option value="append">Добавить в конец</option>
                  </select>
                </div>

                {onChangePageCountMode && (
                  <div className="px-3 py-1.5 space-y-1.5">
                    <label className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                      Объём книги
                    </label>
                    <div className="grid grid-cols-2 p-0.5 rounded-lg bg-[#ECE9E0] dark:bg-[#1D1D26] text-[11px]">
                      <button
                        type="button"
                        onClick={() => onChangePageCountMode('auto')}
                        className={`py-1 rounded-md transition-colors cursor-pointer ${
                          pageCountMode === 'auto'
                            ? 'bg-white dark:bg-[#2C2C38] font-medium text-[#171717] dark:text-white shadow-xs'
                            : 'text-[#625E57] dark:text-[#9A9AA6]'
                        }`}
                      >
                        Авто
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangePageCountMode('manual')}
                        className={`py-1 rounded-md transition-colors cursor-pointer ${
                          pageCountMode === 'manual'
                            ? 'bg-white dark:bg-[#2C2C38] font-medium text-[#171717] dark:text-white shadow-xs'
                            : 'text-[#625E57] dark:text-[#9A9AA6]'
                        }`}
                      >
                        Вручную
                      </button>
                    </div>
                  </div>
                )}

                <label className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-[#4A4741] dark:text-[#C5C5CE] rounded-lg hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer select-none">
                  <span>Автоприменение</span>
                  <span className="relative inline-flex items-center">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={autoApply}
                      onChange={(e) => setAutoApply(e.target.checked)}
                      className="sr-only peer"
                    />
                    <span className="w-8 h-4.5 rounded-full bg-[#D8D4C9] dark:bg-[#2A2A34] peer-checked:bg-[#C85A32] transition-colors" />
                    <span className="absolute left-0.5 top-0.5 w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-3.5" />
                  </span>
                </label>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={blocks.length === 0}
          onClick={() => applyToBooklet(false)}
          aria-label={`Применить в макет (${blocks.length})`}
          className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg border border-transparent bg-[#C85A32] text-white active:bg-[#B24B26] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            hlApply ? 'strofa-guide-pulse' : ''
          }`}
        >
          {isDirty ? <ArrowUpToLine className="w-3.5 h-3.5 shrink-0" /> : <Check className="w-3.5 h-3.5 shrink-0" />}
          <span className="hidden min-[380px]:inline">В макет</span>
          <span>({blocks.length})</span>
        </button>
      </div>

      {/* Desktop Toolbar (>= md) */}
      <div className="hidden md:flex shrink-0 px-4 lg:px-6 py-2 border-b border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#101014] flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={readingFile}
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] hover:border-[#C85A32] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
              hlUpload ? 'strofa-guide-pulse' : ''
            }`}
          >
            <Upload className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>{readingFile ? 'Чтение…' : 'Загрузить файл'}</span>
          </button>

          <button
            type="button"
            onClick={handleLoadFromPages}
            title="Собрать текущий текст со страниц сборника в одну рукопись"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Из страниц</span>
          </button>

          <span aria-hidden="true" className="h-4 w-px bg-[#DDD9CE] dark:bg-[#2A2A33] mx-0.5" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleInsertBreak}
            title={`Вставить разрыв страницы (${activeDelimiter}) в позиции курсора (Ctrl+Enter)`}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#C85A32]/50 bg-[#C85A32]/10 text-[#A63F1E] dark:text-[#F49A74] hover:bg-[#C85A32]/18 transition-colors whitespace-nowrap cursor-pointer ${
              hlInsertBreak ? 'strofa-guide-pulse' : ''
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Разрыв страницы</span>
            <span className="hidden 2xl:inline font-mono-tabular text-[10px] opacity-75">Ctrl+↵</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleRemoveBreak}
            title={`Убрать ближайший разделитель ${activeDelimiter} и объединить тексты`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Merge className="w-3.5 h-3.5" />
            <span>Убрать разрыв</span>
          </button>

          <label
            className={`inline-flex items-center gap-1.5 text-xs transition-colors ${
              hlDelimiter
                ? 'font-semibold text-[#A63F1E] dark:text-[#F49A74]'
                : 'text-[#6B6760] dark:text-[#9A9AA6]'
            }`}
            title="Последовательность символов на отдельной строке, по которой текст автоматически разбивается на страницы"
          >
            <span className={hlDelimiter ? 'inline' : 'hidden 2xl:inline'}>Делить по:</span>
            <input
              type="text"
              aria-label="Символы-разделители страниц"
              value={delimiterInput}
              onChange={(e) => handleDelimiterChange(e.target.value)}
              maxLength={32}
              placeholder="---"
              className={`w-16 px-2 py-1.5 font-mono-tabular text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] bg-white dark:bg-[#16161D] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32] ${
                hlDelimiter ? 'strofa-guide-pulse font-semibold' : ''
              }`}
            />
          </label>

          <button
            type="button"
            disabled={aiSplitting || !aiStatus?.available}
            onClick={() => void handleSmartAiSplit()}
            title={
              aiStatus?.available
                ? 'Умно разбить рукопись на страницы через серверный Gemini (слова автора сохраняются дословно)'
                : aiStatus?.mode === 'standalone'
                  ? 'Умная AI-разбивка доступна только в серверной веб-версии'
                  : 'Для AI-разбивки нужен настроенный GEMINI_API_KEY на сервере'
            }
            aria-label="Умная AI-разбивка рукописи"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white disabled:opacity-45 transition-colors whitespace-nowrap cursor-pointer"
          >
            {aiSplitting ? (
              <Loader2 className="w-3.5 h-3.5 text-[#C85A32] animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[#C85A32]" />
            )}
            <span>{aiSplitting ? 'Разбиваю…' : 'AI-разбивка'}</span>
          </button>

          <div className="flex items-center rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] overflow-hidden">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleUndo}
              disabled={!canUndo}
              title="Отменить правку рукописи (Ctrl+Z)"
              aria-label="Отменить правку рукописи"
              className="p-1.5 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleRedo}
              disabled={!canRedo}
              title="Повторить правку рукописи (Ctrl+Shift+Z)"
              aria-label="Повторить правку рукописи"
              className="p-1.5 border-l border-[#DDD9CE] dark:border-[#2A2A33] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Режим переноса рукописи"
            value={mode}
            onChange={(e) => setMode(e.target.value as 'replace-poems' | 'append')}
            className="px-2 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] bg-white dark:bg-[#16161D] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32]"
          >
            <option value="replace-poems">Заменить стихи (со стр. 5)</option>
            <option value="append">Добавить в конец</option>
          </select>

          {onChangePageCountMode && (
            <div
              role="group"
              aria-label="Режим расчёта объёма страниц"
              title="«Авто» подбирает число листов (кратность 4) по разрывам --- и может как добавлять, так и убирать лишние листы"
              className="inline-flex items-center p-0.5 rounded-lg bg-[#ECE9E0] dark:bg-[#1D1D26] text-[11px]"
            >
              <button
                type="button"
                onClick={() => onChangePageCountMode('auto')}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  pageCountMode === 'auto'
                    ? 'bg-white dark:bg-[#2C2C38] font-medium text-[#171717] dark:text-white shadow-xs'
                    : 'text-[#625E57] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                Авто-листы
              </button>
              <button
                type="button"
                onClick={() => onChangePageCountMode('manual')}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  pageCountMode === 'manual'
                    ? 'bg-white dark:bg-[#2C2C38] font-medium text-[#171717] dark:text-white shadow-xs'
                    : 'text-[#625E57] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                Вручную
              </button>
            </div>
          )}

          <label className="inline-flex items-center gap-1.5 text-xs text-[#5C5952] dark:text-[#A1A1AE] cursor-pointer select-none whitespace-nowrap">
            <span className="relative inline-flex items-center">
              <input
                type="checkbox"
                role="switch"
                checked={autoApply}
                onChange={(e) => setAutoApply(e.target.checked)}
                className="sr-only peer"
              />
              <span className="w-8 h-4.5 rounded-full bg-[#D8D4C9] dark:bg-[#2A2A34] peer-checked:bg-[#C85A32] transition-colors" />
              <span className="absolute left-0.5 top-0.5 w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-3.5" />
            </span>
            <span>Автоприменение</span>
          </label>

          <button
            type="button"
            disabled={blocks.length === 0}
            onClick={() => applyToBooklet(false)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-transparent bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-45 transition-colors whitespace-nowrap cursor-pointer ${
              hlApply ? 'strofa-guide-pulse' : ''
            }`}
          >
            {isDirty ? <ArrowUpToLine className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
            <span>Применить ({blocks.length})</span>
          </button>
        </div>
      </div>

      {/* Mobile pane switch */}
      <div className="lg:hidden shrink-0 px-3.5 py-2 border-b border-[#E5E2D8] dark:border-[#1E1E24] bg-[#F3F1EB] dark:bg-[#121217] flex items-center gap-2">
        <button
          type="button"
          onClick={() => setMobilePane('text')}
          className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            mobilePane === 'text'
              ? 'bg-white dark:bg-[#1E1E27] text-[#171717] dark:text-white shadow-xs'
              : 'text-[#625E57] dark:text-[#9696A2]'
          }`}
        >
          Текст рукописи
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('pages')}
          className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            mobilePane === 'pages'
              ? 'bg-white dark:bg-[#1E1E27] text-[#171717] dark:text-white shadow-xs'
              : 'text-[#625E57] dark:text-[#9696A2]'
          }`}
        >
          Страницы ({blocks.length})
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Continuous Raw Manuscript Pane */}
        <section
          aria-label="Сплошной текст рукописи"
          className={`flex-1 min-h-0 flex flex-col lg:border-r border-[#DDD9CE] dark:border-[#222228] ${
            mobilePane === 'pages' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="shrink-0 px-4 sm:px-6 py-2 flex items-center justify-between gap-2 text-[11px] text-[#6B6760] dark:text-[#9494A2] border-b border-[#EAE7DE] dark:border-[#1D1D24]">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-3.5 h-3.5 shrink-0 text-[#C85A32]" />
              <span className="truncate">
                {sourceName ? `Источник: ${sourceName}` : 'Единый текст — вставляйте стихи и делите курсором'}
              </span>
            </div>
            <span className="font-mono-tabular shrink-0">
              {rawText.length} симв. · {blocks.length} стр.
            </span>
          </div>

          <textarea
            ref={textareaRef}
            value={rawText}
            onChange={handleTextareaChange}
            onKeyDown={handleTextareaKeyDown}
            onSelect={(e) => setCursorPos((e.target as HTMLTextAreaElement).selectionStart)}
            onClick={(e) => setCursorPos((e.target as HTMLTextAreaElement).selectionStart)}
            onKeyUp={(e) => setCursorPos((e.target as HTMLTextAreaElement).selectionStart)}
            spellCheck={false}
            placeholder={
              'Вставьте сюда сплошной текст сборника или загрузите файл .docx / .md / .txt.\n\nПоставьте курсор между стихами и нажмите «Разрыв страницы» (Ctrl+Enter) — появится разделитель:\n\n---\n\n# Название второго стихотворения\n> Необязательный эпиграф\n\nСтрока первая…\nСтрока вторая…\n\n*2026*'
            }
            aria-label="Непрерывный текст рукописи"
            className={`flex-1 min-h-0 w-full p-4 sm:p-6 bg-white dark:bg-[#111116] text-[#1D1B18] dark:text-[#ECECF0] font-mono-tabular text-[13px] leading-[22px] border border-transparent focus:outline-none resize-none ${
              hlTextarea ? 'strofa-guide-static' : ''
            }`}
          />

          <div className="shrink-0 px-4 sm:px-6 py-2 border-t border-[#EAE7DE] dark:border-[#1D1D24] bg-[#FAF9F6] dark:bg-[#101014] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B6760] dark:text-[#9696A4]">
            <span className="inline-flex items-center gap-2 min-w-0">
              {errorMsg ? (
                <span className="text-[#C43E2F] dark:text-[#F07163]">{errorMsg}</span>
              ) : statusMessage ? (
                <span className="text-[#2E7D6B] dark:text-[#66C7AF]">{statusMessage}</span>
              ) : manuscriptHints.hintText ? (
                <>
                  <span className="font-medium text-[#A63F1E] dark:text-[#F49A74]">
                    {manuscriptHints.hintText}
                  </span>
                  {onDisableGuidedHints && (
                    <button
                      type="button"
                      onClick={onDisableGuidedHints}
                      title="Скрыть подсказки шагов (можно вернуть в «Проектах» или на старте)"
                      aria-label="Скрыть подсказки шагов"
                      className="text-[11px] text-[#7A756B] dark:text-[#8E8E9E] hover:text-[#171717] dark:hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Скрыть
                    </button>
                  )}
                </>
              ) : (
                <>
                  Разделитель <code className="font-mono-tabular">{activeDelimiter}</code> задаёт точную границу страниц ·{' '}
                  {activeBlockIndex >= 0
                    ? `курсор на стр. ${insertStartPage + activeBlockIndex}`
                    : 'пусто'}
                </>
              )}
            </span>
            <span className="font-mono-tabular inline-flex flex-wrap items-center gap-2">
              {stanzaWarnings.length > 0 && (
                <span
                  title={stanzaWarnings
                    .slice(0, 4)
                    .map((w) => `Стр. ${w.fromPage}→${w.toPage}: «${w.excerpt}»`)
                    .join('\n')}
                  className="text-[11px] font-sans font-medium text-amber-700 dark:text-amber-400"
                >
                  ⚠ Разрыв строфы: {stanzaWarnings.length}
                </span>
              )}
              <span>
                {isDirty ? 'Есть неприменённые правки · ' : ''}
                {blocks.length > 0 && pageCountMode === 'auto'
                  ? `${sheetPlan.requiredPages} полос${sheetPlan.blankPaddingPages > 0 ? ` + ${sheetPlan.blankPaddingPages} пуст. (кратн. 4)` : ''} = ${estimatedSheets} лист. (${sheetPlan.totalPages} стр.)${sheetPlan.willShrink ? ' ↓ сожмётся' : sheetPlan.willExpand ? ' ↑ расширится' : ''}`
                  : `Объём: ${estimatedSheets} лист. (${estimatedSheets * 4} стр.)`}
              </span>
            </span>
          </div>
        </section>

        {/* Live Split Preview Pane */}
        <aside
          aria-label="Предпросмотр разбивки по страницам"
          className={`lg:w-[380px] xl:w-[420px] shrink-0 min-h-0 flex flex-col bg-[#F3F1EB] dark:bg-[#0E0E13] ${
            mobilePane === 'text' ? 'hidden lg:flex' : 'flex flex-1'
          }`}
        >
          <div className="shrink-0 px-4 py-2.5 border-b border-[#E5E2D8] dark:border-[#1E1E24] flex items-center justify-between text-xs">
            <span className="font-semibold">Разбивка по страницам</span>
            <span className="font-mono-tabular text-[#6B6760] dark:text-[#9A9AA6]">
              {blocks.length > 0
                ? `стр. ${insertStartPage}–${insertStartPage + blocks.length - 1}`
                : '0 стр.'}
            </span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2">
            {blocks.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-6 text-xs text-[#6B6760] dark:text-[#9494A2] space-y-2">
                <FileText className="w-6 h-6 opacity-50" />
                <p>Вставьте текст слева или загрузите файл .docx / .md / .txt — здесь мгновенно появится разбивка по страницам.</p>
              </div>
            ) : (
              blocks.map((block, idx) => {
                const targetPageNum = insertStartPage + idx;
                const isActive = idx === activeBlockIndex;
                const lineCount = block.poem.body.split('\n').filter((l) => l.trim()).length;
                const firstBodyLine =
                  block.poem.body.split('\n').find((l) => l.trim()) || '';
                const isLong = lineCount > 28;
                const exceedsMax = targetPageNum > MAX_SHEETS * 4 - 2;

                return (
                  <React.Fragment key={`${idx}-${block.start}`}>
                    {idx > 0 && (
                      <div className="flex items-center justify-center gap-2 py-0.5">
                        <span className="h-px flex-1 bg-[#DDD9CE] dark:bg-[#23232D]" />
                        <button
                          type="button"
                          onClick={() => handleMergeBlock(idx)}
                          title="Убрать разрыв и объединить со страницей выше"
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded border border-[#DDD9CE] dark:border-[#2A2A34] bg-[#FAF9F6] dark:bg-[#15151C] text-[#6B6760] dark:text-[#9A9AA6] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors cursor-pointer"
                        >
                          <Merge className="w-3 h-3" />
                          <span>Объединить</span>
                        </button>
                        <span className="h-px flex-1 bg-[#DDD9CE] dark:bg-[#23232D]" />
                      </div>
                    )}

                    <div
                      onClick={() => jumpCursorToBlock(block.start, block.end)}
                      className={`p-3 rounded-lg border transition-colors cursor-pointer ${
                        isActive
                          ? 'border-[#C85A32] bg-white dark:bg-[#181820]'
                          : 'border-[#DDD9CE] dark:border-[#22222C] bg-[#FAF9F6] dark:bg-[#13131A] hover:border-[#B9B4A6] dark:hover:border-[#343442]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular mb-1">
                        <span className={exceedsMax ? 'text-[#C43E2F]' : 'text-[#C85A32]'}>
                          Стр. {targetPageNum}
                          {exceedsMax ? ' (сверх лимита 100 стр.)' : ''}
                        </span>
                        <span className={isLong ? 'text-[#B4532A] dark:text-[#F09A6A]' : 'text-[#6B6760] dark:text-[#8E8E9C]'}>
                          {lineCount} стрк.{isLong ? ' · много' : ''}
                        </span>
                      </div>

                      <div className="text-xs font-semibold truncate">
                        {block.poem.title || firstBodyLine || 'Пустой фрагмент'}
                      </div>
                      {block.poem.epigraph && (
                        <div className="text-[11px] italic text-[#6B6760] dark:text-[#9A9AA6] truncate mt-0.5">
                          {block.poem.epigraph}
                        </div>
                      )}
                      {block.poem.title && firstBodyLine && (
                        <div className="text-[11px] text-[#5C5952] dark:text-[#A4A4B0] truncate mt-0.5">
                          {firstBodyLine}
                        </div>
                      )}

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[#7A756B] dark:text-[#858594] truncate">
                          {block.poem.footerNote || ''}
                        </span>
                        {!isDirty && targetPageNum <= project.pages.length && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onJumpToPage(targetPageNum);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] text-[#C85A32] hover:underline shrink-0 cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3" />
                            <span>В макет</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
