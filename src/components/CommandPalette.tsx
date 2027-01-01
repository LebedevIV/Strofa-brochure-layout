import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Box,
  Camera,
  Code2,
  Contrast,
  Eye,
  FileDown,
  FilePlus2,
  FileText,
  FolderKanban,
  HelpCircle,
  Layers,
  MessageSquare,
  Palette,
  Redo2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { CHAPBOOK_FONTS, FONT_PAIRS } from '../types/chapbook';
import { ensureExtendedFontsLoaded } from '../utils/fontLoader';

export interface CommandPaletteAction {
  id: string;
  label: string;
  subtitle?: string;
  group: 'Навигация' | 'Действия' | 'Шрифтовые пары' | 'Шрифты';
  keywords?: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  hasActiveProject: boolean;
  canUndo: boolean;
  canRedo: boolean;
  grayscalePreview: boolean;
  showGuides: boolean;
  chatAvailable: boolean;
  onNavigate: (tab: 'manuscript' | 'editor' | 'imposition' | 'preview3d' | 'projects' | 'help') => void;
  onOpenExport: (tab: 'pdf' | 'docx' | 'html') => void;
  onNewProject: () => void;
  onCreateSnapshot: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleGrayscale: () => void;
  onToggleGuides: () => void;
  onCycleTheme: () => void;
  onOpenChat: () => void;
  onOpenDefaults: () => void;
  onApplyFont: (fontId: string) => void;
  onApplyFontPair: (headingFont: string, bodyFont: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  hasActiveProject,
  canUndo,
  canRedo,
  grayscalePreview,
  showGuides,
  chatAvailable,
  onNavigate,
  onOpenExport,
  onNewProject,
  onCreateSnapshot,
  onUndo,
  onRedo,
  onToggleGrayscale,
  onToggleGuides,
  onCycleTheme,
  onOpenChat,
  onOpenDefaults,
  onApplyFont,
  onApplyFontPair,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    ensureExtendedFontsLoaded();
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const actions = useMemo<CommandPaletteAction[]>(() => {
    const items: CommandPaletteAction[] = [
      {
        id: 'nav-manuscript',
        label: 'Рукопись',
        subtitle: 'Единый текст с разделителями и автоподсчётом страниц',
        group: 'Навигация',
        keywords: 'текст стихи разрывы',
        icon: <FileText className="w-4 h-4" />,
        run: () => onNavigate('manuscript'),
      },
      {
        id: 'nav-editor',
        label: 'Редактор',
        subtitle: 'Разворот, оформление полос и шрифты',
        group: 'Навигация',
        keywords: 'wysiwyg разворот полоса',
        icon: <BookOpen className="w-4 h-4" />,
        run: () => onNavigate('editor'),
      },
      {
        id: 'nav-imposition',
        label: 'Спуск полос и печать A4',
        subtitle: 'Линии реза, поля принтера, тетради',
        group: 'Навигация',
        keywords: 'печать a4 рез тетрадь',
        icon: <Layers className="w-4 h-4" />,
        run: () => onNavigate('imposition'),
      },
      {
        id: 'nav-3d',
        label: '3D-буклет',
        subtitle: 'Объёмный предпросмотр собранной книжки',
        group: 'Навигация',
        keywords: 'threejs превью объём',
        icon: <Box className="w-4 h-4" />,
        run: () => onNavigate('preview3d'),
      },
      {
        id: 'nav-projects',
        label: 'Проекты и облако',
        subtitle: 'Недавние, снимки, участники, BYO-Firebase',
        group: 'Навигация',
        keywords: 'облако участники снимок доступ',
        icon: <FolderKanban className="w-4 h-4" />,
        run: () => onNavigate('projects'),
      },
      {
        id: 'nav-help',
        label: 'Справка и API',
        subtitle: 'Руководство, горячие клавиши, документация для ИИ',
        group: 'Навигация',
        keywords: 'помощь документация api',
        icon: <HelpCircle className="w-4 h-4" />,
        run: () => onNavigate('help'),
      },
      {
        id: 'act-new',
        label: 'Новая книга',
        group: 'Действия',
        keywords: 'создать проект пустой',
        icon: <FilePlus2 className="w-4 h-4" />,
        run: onNewProject,
      },
      {
        id: 'act-pdf',
        label: 'Экспорт PDF / ZIP-комплект / Печать',
        group: 'Действия',
        keywords: 'скачать pdf печать zip комплект белый',
        icon: <FileDown className="w-4 h-4" />,
        run: () => onOpenExport('pdf'),
      },
      {
        id: 'act-docx',
        label: 'Экспорт Word (.docx)',
        group: 'Действия',
        keywords: 'скачать word docx',
        icon: <FileText className="w-4 h-4" />,
        run: () => onOpenExport('docx'),
      },
      {
        id: 'act-html',
        label: 'Автономная HTML-копия',
        group: 'Действия',
        keywords: 'офлайн html копия',
        icon: <Code2 className="w-4 h-4" />,
        run: () => onOpenExport('html'),
      },
      {
        id: 'act-theme',
        label: 'Переключить тему (Светлая / Тёмная / Системная)',
        group: 'Действия',
        keywords: 'тема тёмная светлая',
        icon: <Palette className="w-4 h-4" />,
        run: onCycleTheme,
      },
      {
        id: 'act-defaults',
        label: 'Мои значения по умолчанию',
        group: 'Действия',
        keywords: 'настройки умолчания пресет',
        icon: <SlidersHorizontal className="w-4 h-4" />,
        run: onOpenDefaults,
      },
    ];

    if (hasActiveProject) {
      items.push(
        {
          id: 'act-grayscale',
          label: grayscalePreview
            ? 'Выключить Ч/Б предпросмотр'
            : 'Включить Ч/Б предпросмотр (оттенки серого)',
          subtitle: 'Оценка контраста для лазерного принтера',
          group: 'Действия',
          keywords: 'серый чб чёрно-белый контраст печать',
          icon: <Contrast className="w-4 h-4" />,
          run: onToggleGrayscale,
        },
        {
          id: 'act-guides',
          label: showGuides ? 'Скрыть поля и вылет' : 'Показать поля и вылет',
          group: 'Действия',
          keywords: 'сетка направляющие поля вылет',
          icon: <Eye className="w-4 h-4" />,
          run: onToggleGuides,
        },
        {
          id: 'act-snapshot',
          label: 'Сохранить локальный снимок версии',
          group: 'Действия',
          keywords: 'бэкап откат история',
          icon: <Camera className="w-4 h-4" />,
          run: onCreateSnapshot,
        }
      );
      if (canUndo) {
        items.push({
          id: 'act-undo',
          label: 'Отменить последнее изменение',
          group: 'Действия',
          shortcut: 'Ctrl+Z',
          icon: <Undo2 className="w-4 h-4" />,
          run: onUndo,
        });
      }
      if (canRedo) {
        items.push({
          id: 'act-redo',
          label: 'Повторить изменение',
          group: 'Действия',
          shortcut: 'Ctrl+Shift+Z',
          icon: <Redo2 className="w-4 h-4" />,
          run: onRedo,
        });
      }
      if (chatAvailable) {
        items.push({
          id: 'act-chat',
          label: 'Открыть чат проекта',
          group: 'Действия',
          keywords: 'сообщения соавторы',
          icon: <MessageSquare className="w-4 h-4" />,
          run: onOpenChat,
        });
      }

      for (const pair of FONT_PAIRS) {
        items.push({
          id: `pair-${pair.id}`,
          label: `Пара: ${pair.label}`,
          subtitle: `${pair.headingFont} + ${pair.bodyFont} — ${pair.note}`,
          group: 'Шрифтовые пары',
          keywords: `шрифт пара ${pair.headingFont} ${pair.bodyFont}`,
          icon: <Sparkles className="w-4 h-4" />,
          run: () => onApplyFontPair(pair.headingFont, pair.bodyFont),
        });
      }

      for (const font of CHAPBOOK_FONTS) {
        items.push({
          id: `font-${font.id}`,
          label: font.name,
          subtitle: `${font.category} · ${font.note}`,
          group: 'Шрифты',
          keywords: `шрифт ${font.category} ${font.note}`,
          icon: <Type className="w-4 h-4" />,
          run: () => onApplyFont(font.id),
        });
      }
    }

    return items;
  }, [
    hasActiveProject,
    canUndo,
    canRedo,
    grayscalePreview,
    showGuides,
    chatAvailable,
    onNavigate,
    onOpenExport,
    onNewProject,
    onCreateSnapshot,
    onUndo,
    onRedo,
    onToggleGrayscale,
    onToggleGuides,
    onCycleTheme,
    onOpenChat,
    onOpenDefaults,
    onApplyFont,
    onApplyFontPair,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show navigation, actions, font pairs, and first 8 core fonts initially
      const base = actions.filter((a) => a.group !== 'Шрифты');
      const fonts = actions.filter((a) => a.group === 'Шрифты').slice(0, 8);
      return [...base, ...fonts];
    }
    return actions
      .filter((a) =>
        `${a.label} ${a.subtitle || ''} ${a.group} ${a.keywords || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 30);
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) =>
          filtered.length ? (i - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        const chosen = filtered[activeIndex];
        onClose();
        chosen.run();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, activeIndex, onClose]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector(`[data-cmd-index="${activeIndex}"]`);
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Палитра команд"
      className="fixed inset-0 z-[10000] flex items-start justify-center bg-black/45 backdrop-blur-[2px] px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-[#DDD9CE] dark:border-[#2C2C38] bg-[#FAF9F6] dark:bg-[#14141A] shadow-2xl overflow-hidden text-[#171717] dark:text-[#EDEDEA]">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#E6E3DA] dark:border-[#24242E]">
          <Search className="w-4 h-4 text-[#C85A32] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск команды, раздела, шрифтовой пары или шрифта…"
            aria-label="Поиск команды"
            className="flex-1 bg-transparent outline-none text-sm placeholder:text-[#8A857C] dark:placeholder:text-[#6E6E7C]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть палитру команд"
            className="p-1 rounded-md text-[#6B6760] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={listRef} className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#6B6760] dark:text-[#8E8E9E]">
              Ничего не найдено по запросу «{query}».
            </div>
          ) : (
            filtered.map((item, idx) => {
              const showGroup = idx === 0 || filtered[idx - 1].group !== item.group;
              const isSelected = idx === activeIndex;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#7A756B] dark:text-[#7E7E8E]">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    data-cmd-index={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onClose();
                      item.run();
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#C85A32]/12 text-[#171717] dark:text-white'
                        : 'hover:bg-black/5 dark:hover:bg-white/5 text-[#3A3732] dark:text-[#D2D2DC]'
                    }`}
                  >
                    <span className={isSelected ? 'text-[#C85A32]' : 'text-[#7A756B] dark:text-[#8E8E9E]'}>
                      {item.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate">{item.label}</div>
                      {item.subtitle && (
                        <div className="text-[11px] text-[#6B6760] dark:text-[#8E8E9E] truncate">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                    {item.shortcut && (
                      <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono-tabular rounded border border-[#DDD9CE] dark:border-[#2E2E3A] text-[#6B6760] dark:text-[#9A9AA6]">
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-[#E6E3DA] dark:border-[#24242E] bg-[#F4F2EC] dark:bg-[#101014] text-[10.5px] text-[#6B6760] dark:text-[#8E8E9E]">
          <span>↑↓ выбор · Enter выполнить · Esc закрыть</span>
          <span className="font-mono-tabular">Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  );
};
