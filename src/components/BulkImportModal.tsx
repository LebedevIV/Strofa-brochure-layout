import React, { useMemo, useRef, useState } from 'react';
import { BookPlus, FileText, Upload, X } from 'lucide-react';
import type { ChapbookProject } from '../types/chapbook';
import {
  applyImportedPoemsToProject,
  extractStructuredTextFromDocx,
  parseBulkPoemsFromText,
  type ImportedPoem,
} from '../utils/bulkImport';
import { calculateSheetCountFromPages, MAX_SHEETS } from '../utils/imposition';

interface BulkImportModalProps {
  project: ChapbookProject;
  isOpen: boolean;
  onClose: () => void;
  onApplyImport: (nextProject: ChapbookProject, summaryText: string) => void;
  onOpenInManuscript?: (rawText: string, filename: string | null) => void;
}

const SAMPLE_MANUSCRIPT = `# Осенний трамвай
> Памяти тихих улиц

Когда погаснут фонари,
Трамвай уходит в дымку утра,
И листья жёлтые внутри
Лежат, как строчки перламутра.

*Октябрь 2026*
---
# Чай на балконе

Остынет чашка на перилах,
Шумит под окнами каштан,
И в этих строках быстрокрылых
Свернётся маленький туман.`;

export const BulkImportModal: React.FC<BulkImportModalProps> = ({
  project,
  isOpen,
  onClose,
  onApplyImport,
  onOpenInManuscript,
}) => {
  const [rawText, setRawText] = useState('');
  const [sourceFilename, setSourceFilename] = useState<string | null>(null);
  const [mode, setMode] = useState<'replace-poems' | 'append'>('replace-poems');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsedPoems: ImportedPoem[] = useMemo(
    () => parseBulkPoemsFromText(rawText),
    [rawText]
  );

  const estimatedSheets = useMemo(() => {
    if (parsedPoems.length === 0) return project.settings.sheetCount;
    const baseOccupied =
      mode === 'replace-poems'
        ? 4
        : Math.max(
            4,
            project.pages
              .slice(0, Math.max(0, project.pages.length - 2))
              .filter(
                (p) =>
                  p.pageNumber >= 5 &&
                  (p.title.trim() || p.body.trim() || p.epigraph.trim() || p.illustration)
              ).length + 4
          );
    const totalNeeded = baseOccupied + parsedPoems.length + 2;
    return Math.min(
      MAX_SHEETS,
      Math.max(project.settings.sheetCount, calculateSheetCountFromPages(totalNeeded))
    );
  }, [parsedPoems.length, mode, project.pages, project.settings.sheetCount]);

  if (!isOpen) return null;

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setReadingFile(true);
    setErrorMsg(null);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.docx')) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const extracted = extractStructuredTextFromDocx(buf);
        setRawText(extracted);
        setSourceFilename(file.name);
      } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) {
        const text = await file.text();
        setRawText(text);
        setSourceFilename(file.name);
      } else {
        throw new Error('Поддерживаются файлы .txt, .md и .docx.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось прочитать файл рукописи.');
    } finally {
      setReadingFile(false);
    }
  };

  const handleApply = () => {
    if (parsedPoems.length === 0) {
      setErrorMsg('Добавьте текст или загрузите файл с хотя бы одним стихотворением.');
      return;
    }
    const result = applyImportedPoemsToProject(project, parsedPoems, mode);
    const summary =
      result.truncatedCount > 0
        ? `Импортировано ${result.importedCount} стих. (${result.truncatedCount} не вошли в лимит 100 стр.), объём: ${result.newSheetCount} лист.`
        : `Импортировано ${result.importedCount} стих. на полосы (${result.newSheetCount} лист. · ${result.newSheetCount * 4} стр.).`;
    onApplyImport(result.project, summary);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-import-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#DDD9CE] dark:border-[#27272E] bg-[#FAF9F6] dark:bg-[#131317] text-[#171717] dark:text-[#EDEDEA] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E3DA] dark:border-[#222228]">
          <div className="flex items-center gap-2.5">
            <BookPlus className="w-4 h-4 text-[#C85A32]" />
            <h2 id="bulk-import-title" className="text-base font-semibold">
              Пакетный импорт стихов (.txt / .md / .docx)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно импорта стихов"
            className="p-1.5 rounded-md text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#5C5952] dark:text-[#9E9EA8] leading-relaxed max-w-lg">
              Загрузите рукопись в <strong>.docx</strong>, <strong>.md</strong> или <strong>.txt</strong> (или вставьте текст ниже). Разделяйте стихи строкой <span className="font-mono-tabular">---</span>, заголовками <span className="font-mono-tabular"># Название</span> или разрывами страниц Word — количество листов подберётся автоматически кратно 4.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setRawText(SAMPLE_MANUSCRIPT);
                  setSourceFilename('пример.md');
                  setErrorMsg(null);
                }}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] transition-colors cursor-pointer"
              >
                Вставить пример
              </button>
              <button
                type="button"
                disabled={readingFile}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{readingFile ? 'Чтение…' : 'Выбрать файл'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.markdown,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => void handleFilePick(e)}
                className="hidden"
              />
            </div>
          </div>

          {sourceFilename && (
            <div className="flex items-center gap-1.5 text-xs text-[#2E7D6B] dark:text-[#66C7AF]">
              <FileText className="w-3.5 h-3.5" />
              <span>Загружен файл: {sourceFilename}</span>
            </div>
          )}

          <textarea
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setErrorMsg(null);
            }}
            rows={8}
            placeholder={'# Название стихотворения\n> Необязательный эпиграф\n\nПервая строфа…\n\n---\n\n# Следующее стихотворение\n…'}
            aria-label="Текст рукописи для импорта"
            className="w-full p-3 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#191920] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32] resize-y"
          />

          {/* Mode selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('replace-poems')}
              className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                mode === 'replace-poems'
                  ? 'border-[#C85A32] bg-[#C85A32]/10'
                  : 'border-[#DDD9CE] dark:border-[#27272E]'
              }`}
            >
              <div className="text-xs font-semibold">Заменить стихи (сохранить обложку)</div>
              <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5">
                Разместит стихи начиная со стр. 5, оставив обложку, титул и выходные данные
              </div>
            </button>
            <button
              type="button"
              onClick={() => setMode('append')}
              className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                mode === 'append'
                  ? 'border-[#C85A32] bg-[#C85A32]/10'
                  : 'border-[#DDD9CE] dark:border-[#27272E]'
              }`}
            >
              <div className="text-xs font-semibold">Добавить в конец сборника</div>
              <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5">
                Сохранит все текущие стихи и добавит новые на свободные полосы
              </div>
            </button>
          </div>

          {/* Live Parsed Preview */}
          <div className="p-3.5 rounded-lg bg-[#F1EFE8] dark:bg-[#1A1A21] border border-[#E2DFD5] dark:border-[#262630] space-y-2">
            <div className="flex items-center justify-between text-xs font-mono-tabular">
              <span className="font-semibold text-[#171717] dark:text-[#EDEDEA]">
                Распознано стихотворений: {parsedPoems.length}
              </span>
              <span className="text-[#6B6760] dark:text-[#9A9AA6]">
                Итоговый объём: {estimatedSheets} лист. ({estimatedSheets * 4} стр.)
              </span>
            </div>

            {parsedPoems.length > 0 ? (
              <ol className="max-h-32 overflow-y-auto space-y-1 text-xs text-[#4A4741] dark:text-[#C0C0CC] pr-1">
                {parsedPoems.slice(0, 30).map((poem, idx) => (
                  <li key={idx} className="flex items-baseline gap-2 truncate">
                    <span className="font-mono-tabular text-[11px] text-[#C85A32] shrink-0">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <span className="font-medium truncate">
                      {poem.title || poem.body.split('\n')[0] || 'Без названия'}
                    </span>
                    {poem.footerNote && (
                      <span className="text-[11px] italic opacity-70 shrink-0">
                        ({poem.footerNote})
                      </span>
                    )}
                  </li>
                ))}
                {parsedPoems.length > 30 && (
                  <li className="text-[11px] opacity-70">…и ещё {parsedPoems.length - 30}</li>
                )}
              </ol>
            ) : (
              <p className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">
                Загрузите файл или вставьте текст, чтобы увидеть предпросмотр разбивки по страницам.
              </p>
            )}
          </div>

          {errorMsg && (
            <div className="text-xs text-[#C43E2F] dark:text-[#F07163]">{errorMsg}</div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-3.5 border-t border-[#E6E3DA] dark:border-[#222228] bg-[#F4F2EC] dark:bg-[#101014]">
          <div>
            {onOpenInManuscript && rawText.trim().length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onOpenInManuscript(rawText, sourceFilename);
                  onClose();
                }}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-[#C85A32]/50 text-[#A63F1E] dark:text-[#F49A74] hover:bg-[#C85A32]/10 transition-colors cursor-pointer"
              >
                Открыть в «Рукописи» (делить курсором)
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={parsedPoems.length === 0}
              onClick={handleApply}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-45 transition-colors cursor-pointer"
            >
              <BookPlus className="w-3.5 h-3.5" />
              <span>Разместить на полосах ({parsedPoems.length})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
