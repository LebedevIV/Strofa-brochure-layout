import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  BookPlus,
  FilePlus2,
  FolderOpen,
  Sparkles,
  X,
} from 'lucide-react';
import { PAPER_FORMATS, type PaperFormatId } from '../types/chapbook';
import { calculateSheetCountFromPages, calculateTotalPages } from '../utils/imposition';
import {
  countUserDefaultOverrides,
  FACTORY_BOOKLET_DEFAULTS,
  type UserDefaultsProfile,
} from '../utils/userDefaults';
import type { PageCountMode } from '../utils/autoPageCount';

export type NewProjectStartMode = 'blank' | 'import' | 'demo';

export interface NewProjectPayload {
  mode: NewProjectStartMode;
  title: string;
  author: string;
  formatId: PaperFormatId;
  sheetCount: number;
  pageCountMode?: PageCountMode;
  customSheetSize?: { widthMm: number; heightMm: number };
  saveSnapshotFirst: boolean;
}

interface NewProjectModalProps {
  isOpen: boolean;
  currentProjectTitle: string;
  onClose: () => void;
  onConfirm: (payload: NewProjectPayload) => void;
  onRequestOpenFile: () => void;
  userDefaults?: UserDefaultsProfile | null;
  onOpenDefaultsModal?: () => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  currentProjectTitle,
  onClose,
  onConfirm,
  onRequestOpenFile,
  userDefaults,
  onOpenDefaultsModal,
}) => {
  const [mode, setMode] = useState<NewProjectStartMode>('blank');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [formatId, setFormatId] = useState<PaperFormatId>('a5-half');
  const [pageCountMode, setPageCountMode] = useState<PageCountMode>('auto');
  const [sheetCount, setSheetCount] = useState(10);
  const [customW, setCustomW] = useState(210);
  const [customH, setCustomH] = useState(148);
  const [saveSnapshotFirst, setSaveSnapshotFirst] = useState(true);

  useEffect(() => {
    if (isOpen) {
      const g = userDefaults?.global;
      const initialFormat = g?.formatId ?? FACTORY_BOOKLET_DEFAULTS.formatId;
      setMode('blank');
      setTitle('');
      setAuthor('');
      setFormatId(initialFormat);
      setPageCountMode('auto');
      setSheetCount(g?.sheetCount ?? FACTORY_BOOKLET_DEFAULTS.sheetCount);
      if (initialFormat === 'custom') {
        setCustomW(g?.sheetWidthMm ?? FACTORY_BOOKLET_DEFAULTS.sheetWidthMm);
        setCustomH(g?.sheetHeightMm ?? FACTORY_BOOKLET_DEFAULTS.sheetHeightMm);
      } else {
        const p = PAPER_FORMATS.find((f) => f.id === initialFormat);
        setCustomW(p?.sheetWidthMm ?? 210);
        setCustomH(p?.sheetHeightMm ?? 148);
      }
      setSaveSnapshotFirst(Boolean(currentProjectTitle));
    }
  }, [isOpen, currentProjectTitle, userDefaults]);

  const savedDefaultsCount = countUserDefaultOverrides(userDefaults);

  if (!isOpen) return null;

  const selectedPreset =
    PAPER_FORMATS.find((f) => f.id === formatId) || PAPER_FORMATS[0];
  const pageW = (formatId === 'custom' ? customW : selectedPreset.sheetWidthMm) / 2;
  const pageH = formatId === 'custom' ? customH : selectedPreset.sheetHeightMm;
  const totalPages = calculateTotalPages(sheetCount);
  const isTinyFormat = formatId === 'a7-half' || formatId === 'a8-half';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm({
      mode,
      title: mode === 'demo' ? 'Шёпот бумаги' : title.trim() || 'Новый сборник',
      author: mode === 'demo' ? 'А. Соколов' : author.trim() || 'Автор',
      formatId,
      sheetCount: pageCountMode === 'auto' ? 2 : sheetCount,
      pageCountMode,
      customSheetSize:
        formatId === 'custom'
          ? {
              widthMm: Math.min(600, Math.max(45, Number(customW) || 210)),
              heightMm: Math.min(600, Math.max(45, Number(customH) || 148)),
            }
          : undefined,
      saveSnapshotFirst,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-xl border border-[#DDD9CE] dark:border-[#27272E] bg-[#FAF9F6] dark:bg-[#131317] text-[#171717] dark:text-[#EDEDEA] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E3DA] dark:border-[#222228]">
          <div className="flex items-center gap-2.5">
            <FilePlus2 className="w-4 h-4 text-[#C85A32]" />
            <h2 id="new-project-modal-title" className="text-base font-semibold">
              Новый проект
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestOpenFile();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] transition-colors whitespace-nowrap cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Открыть .pdf / .json</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть окно создания проекта"
              className="p-1.5 rounded-md text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* 3 Start Modes */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
              С чего начать
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setMode('blank')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  mode === 'blank'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                }`}
              >
                <BookOpen className="w-4 h-4 text-[#C85A32] mb-1.5" />
                <div className="text-xs font-semibold">Пустой сборник</div>
                <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5 leading-snug">
                  Вводить стихи вручную прямо на полосах
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('import')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  mode === 'import'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                }`}
              >
                <BookPlus className="w-4 h-4 text-[#C85A32] mb-1.5" />
                <div className="text-xs font-semibold">Загрузить рукопись</div>
                <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5 leading-snug">
                  Разбить .docx, .md или .txt по страницам
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('demo')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  mode === 'demo'
                    ? 'border-[#C85A32] bg-[#C85A32]/10'
                    : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                }`}
              >
                <Sparkles className="w-4 h-4 text-[#C85A32] mb-1.5" />
                <div className="text-xs font-semibold">Демо-пример</div>
                <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5 leading-snug">
                  Открыть готовый макет «Шёпот бумаги»
                </div>
              </button>
            </div>
          </div>

          {mode !== 'demo' && (
            <>
              {/* Title & Author */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="new-proj-title"
                    className="block text-xs text-[#5C5952] dark:text-[#A4A4B0]"
                  >
                    Название сборника
                  </label>
                  <input
                    id="new-proj-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Например, Зимние тетради"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] focus:outline-none focus:border-[#C85A32]"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="new-proj-author"
                    className="block text-xs text-[#5C5952] dark:text-[#A4A4B0]"
                  >
                    Автор
                  </label>
                  <input
                    id="new-proj-author"
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="Имя или псевдоним"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] focus:outline-none focus:border-[#C85A32]"
                  />
                </div>
              </div>

              {/* Page-First Format Selection */}
              <div className="space-y-1.5">
                <label
                  htmlFor="new-proj-format"
                  className="block text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]"
                >
                  Формат готовой страницы
                </label>
                <select
                  id="new-proj-format"
                  value={formatId}
                  onChange={(e) => setFormatId(e.target.value as PaperFormatId)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20] focus:outline-none focus:border-[#C85A32]"
                >
                  {PAPER_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] font-mono-tabular text-[#6B6760] dark:text-[#9A9AA6]">
                  Готовая полоса: {pageW.toFixed(pageW % 1 === 0 ? 0 : 1)} ×{' '}
                  {pageH.toFixed(pageH % 1 === 0 ? 0 : 1)} мм · лист до сгиба:{' '}
                  {(pageW * 2).toFixed((pageW * 2) % 1 === 0 ? 0 : 1)} ×{' '}
                  {pageH.toFixed(pageH % 1 === 0 ? 0 : 1)} мм
                </p>
                {isTinyFormat && (
                  <p className="text-[11px] text-[#B4532A] dark:text-[#F09A6A] leading-snug">
                    Поля и кегль будут подобраны автоматически. При экспорте PDF можно включить раскладку нескольких разворотов на лист A4 (N-up) для обычного принтера.
                  </p>
                )}
              </div>

              {formatId === 'custom' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="new-proj-custom-w"
                      className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                    >
                      Ширина развёрнутого листа (мм)
                    </label>
                    <input
                      id="new-proj-custom-w"
                      type="number"
                      min={45}
                      max={600}
                      value={customW}
                      onChange={(e) => setCustomW(Number(e.target.value) || 210)}
                      className="w-full px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-proj-custom-h"
                      className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
                    >
                      Высота листа (мм)
                    </label>
                    <input
                      id="new-proj-custom-h"
                      type="number"
                      min={45}
                      max={600}
                      value={customH}
                      onChange={(e) => setCustomH(Number(e.target.value) || 148)}
                      className="w-full px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                    />
                  </div>
                </div>
              )}

              {/* Page Count Mode: Auto by --- vs Manual */}
              <div className="space-y-2.5">
                <span className="block text-xs font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
                  Объём брошюры
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPageCountMode('auto')}
                    className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      pageCountMode === 'auto'
                        ? 'border-[#C85A32] bg-[#C85A32]/10'
                        : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                    }`}
                  >
                    <div className="text-xs font-semibold">Авто по разрывам «---»</div>
                    <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5 leading-snug">
                      Рекомендуется: число листов само растёт и сжимается под рукопись
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPageCountMode('manual')}
                    className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      pageCountMode === 'manual'
                        ? 'border-[#C85A32] bg-[#C85A32]/10'
                        : 'border-[#DDD9CE] dark:border-[#27272E] hover:border-[#B5B0A4]'
                    }`}
                  >
                    <div className="text-xs font-semibold">Фиксировать листы</div>
                    <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5 leading-snug">
                      Задать точное число листов заранее (можно менять позже)
                    </div>
                  </button>
                </div>

                {pageCountMode === 'auto' ? (
                  <p className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] leading-snug px-3 py-2 rounded-lg bg-[#F3F1EB]/70 dark:bg-[#17171D] border border-[#E4E1D7] dark:border-[#24242E]">
                    Сборник стартует с 2 листов (8 стр. с обложкой, титулом, эпиграфом и выходными данными). Добавляйте или убирайте разрывы <code className="font-mono-tabular">---</code> в «Рукописи» — «Строфа» сама подберёт кратность 4.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="new-proj-sheets"
                        className="block text-xs text-[#5C5952] dark:text-[#A4A4B0] mb-1"
                      >
                        Согнутых листов (1–25)
                      </label>
                      <input
                        id="new-proj-sheets"
                        type="number"
                        min={1}
                        max={25}
                        value={sheetCount}
                        onChange={(e) =>
                          setSheetCount(Math.min(25, Math.max(1, Number(e.target.value) || 1)))
                        }
                        className="w-full px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="new-proj-pages"
                        className="block text-xs text-[#5C5952] dark:text-[#A4A4B0] mb-1"
                      >
                        Страниц (кратность 4)
                      </label>
                      <input
                        id="new-proj-pages"
                        type="number"
                        min={4}
                        max={100}
                        step={4}
                        value={totalPages}
                        onChange={(e) =>
                          setSheetCount(calculateSheetCountFromPages(Number(e.target.value) || 4))
                        }
                        className="w-full px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1A1A20]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {(savedDefaultsCount > 0 || onOpenDefaultsModal) && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#E2DFD5] dark:border-[#262630] bg-[#F4F2EC]/60 dark:bg-[#17171D] text-[11px] text-[#5C5952] dark:text-[#A4A4B0]">
                  <span>
                    {savedDefaultsCount > 0
                      ? `Подставлены ваши настройки по умолчанию (${savedDefaultsCount}).`
                      : 'Применяются заводские настройки «Строфы».'}
                  </span>
                  {onOpenDefaultsModal && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenDefaultsModal();
                      }}
                      className="font-medium text-[#C85A32] dark:text-[#F08860] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Мои умолчания
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* Safety Snapshot Toggle (only when replacing an active project) */}
          {currentProjectTitle && (
            <label className="flex items-start justify-between gap-3 p-3 rounded-lg border border-[#DDD9CE] dark:border-[#272730] bg-[#F3F1EB]/60 dark:bg-[#18181F] cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-xs font-medium">
                  Сохранить снимок текущего проекта перед заменой
                </div>
                <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                  «{currentProjectTitle}» останется в локальных снимках вкладки «Проекты».
                </div>
              </div>
              <input
                type="checkbox"
                checked={saveSnapshotFirst}
                onChange={(e) => setSaveSnapshotFirst(e.target.checked)}
                className="accent-[#C85A32] w-4 h-4 mt-0.5 shrink-0"
              />
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-[#E6E3DA] dark:border-[#222228] bg-[#F4F2EC] dark:bg-[#101014]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>
              {mode === 'import'
                ? 'Создать и выбрать файл…'
                : mode === 'demo'
                  ? 'Открыть демо-пример'
                  : 'Создать сборник'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
