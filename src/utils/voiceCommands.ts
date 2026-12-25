import type { WorkspaceTab } from '../types/chapbook';

export type LocalVoiceCommand =
  | { kind: 'insert_break' }
  | { kind: 'remove_break' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'apply_manuscript' }
  | { kind: 'ai_split' }
  | { kind: 'navigate_tab'; tab: WorkspaceTab }
  | { kind: 'navigate_page'; pageNumber: number }
  | { kind: 'set_theme'; theme: 'dark' | 'light' }
  | { kind: 'export'; format: 'pdf' | 'docx' | 'html' }
  | { kind: 'create_snapshot' }
  | { kind: 'unknown'; transcript: string };

const SPOKEN_NUMBERS: Record<string, number> = {
  один: 1,
  одну: 1,
  первая: 1,
  первую: 1,
  первой: 1,
  два: 2,
  две: 2,
  вторая: 2,
  вторую: 2,
  второй: 2,
  три: 3,
  третья: 3,
  третью: 3,
  третий: 3,
  четыре: 4,
  четвертая: 4,
  четвёртая: 4,
  четвертую: 4,
  четвёртую: 4,
  пять: 5,
  пятая: 5,
  пятую: 5,
  шесть: 6,
  шестая: 6,
  шестую: 6,
  семь: 7,
  седьмая: 7,
  седьмую: 7,
  восемь: 8,
  восьмая: 8,
  восьмую: 8,
  девять: 9,
  девятая: 9,
  девятую: 9,
  десять: 10,
  десятая: 10,
  десятую: 10,
  одиннадцать: 11,
  двенадцать: 12,
  тринадцать: 13,
  четырнадцать: 14,
  пятнадцать: 15,
  шестнадцать: 16,
  семнадцать: 17,
  восемнадцать: 18,
  девятнадцать: 19,
  двадцать: 20,
};

function normalizeTranscript(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,!?;:"«»„“—–()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPageNumber(text: string): number | null {
  const digitMatch = text.match(/(?:страниц[ауеы]?|стр)(?:\s+)(\d{1,3})(?:\s|$)/);
  if (digitMatch) {
    const n = Number(digitMatch[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 100) return n;
  }

  const wordMatch = text.match(/(?:страниц[ауеы]?|стр)\s+([а-я]+)/);
  if (wordMatch) {
    const key = wordMatch[1];
    if (key in SPOKEN_NUMBERS) return SPOKEN_NUMBERS[key];
  }

  const ordinalBefore = text.match(/(?:^|\s)([а-я]+)\s+(?:страниц[ауеы]?|стр)(?:\s|$)/);
  if (ordinalBefore) {
    const key = ordinalBefore[1];
    if (key in SPOKEN_NUMBERS) return SPOKEN_NUMBERS[key];
  }

  return null;
}

/**
 * Deterministic Russian voice command parser.
 * Maps short common phrases directly to local actions without requiring an API key or server.
 */
export function parseLocalVoiceCommand(rawTranscript: string): LocalVoiceCommand {
  const text = normalizeTranscript(rawTranscript);
  if (!text) return { kind: 'unknown', transcript: '' };

  const W = '[а-яa-z]*';

  // Smart AI split intent
  if (
    new RegExp(
      `(умн${W}\\s+разбив${W}|разбе${W}\\s+(?:стих${W}\\s+)?(?:по\\s+смыслу|стих${W}|нейросет${W}|ии|ai)|авторазбив${W}|ии\\s+разбив${W}|ai\\s+split)`
    ).test(text)
  ) {
    return { kind: 'ai_split' };
  }

  // Page break removal (check before insert because "убери разрыв" also contains "разрыв")
  if (
    new RegExp(
      `(убер${W}|убра${W}|удал${W}|сним${W}|скле${W}|объедин${W}|соедини${W})\\s+(?:ближайш${W}\\s+)?(?:разрыв${W}|страниц${W})`
    ).test(text) ||
    text === 'убрать разрыв' ||
    text === 'убери разрыв' ||
    text === 'убрать'
  ) {
    return { kind: 'remove_break' };
  }

  // Page break insertion
  if (
    new RegExp(
      `(?:^|\\s)(?:(?:встав${W}|добав${W}|постав${W}|сдела${W}|нужен)\\s+)?(?:нов${W}\\s+)?разрыв(?:\\s+страниц${W})?(?:\\s|$)`
    ).test(text) ||
    /(новая|следующая)\s+страница/.test(text)
  ) {
    return { kind: 'insert_break' };
  }

  // Undo / Redo
  if (
    new RegExp(`(отмен${W}|откат${W}|назад|undo)`).test(text) &&
    !/(перейди|открой|покажи)\s+назад/.test(text)
  ) {
    return { kind: 'undo' };
  }
  if (new RegExp(`(повтор${W}|верн${W}|redo)`).test(text)) {
    return { kind: 'redo' };
  }

  // Apply manuscript to booklet layout
  if (
    new RegExp(
      `(примен${W}|перенес${W}|отправ${W})\\s+(?:(?:в|на)\\s+)?(?:макет${W}|страниц${W}|рукопис${W}|буклет${W}|книг${W})`
    ).test(text) ||
    text === 'в макет' ||
    text === 'применить'
  ) {
    return { kind: 'apply_manuscript' };
  }

  // Theme switch
  if (
    new RegExp(`(темн${W}\\s+тем${W}|включи\\s+темн${W}|ночн${W}\\s+режим|dark\\s+theme)`).test(text)
  ) {
    return { kind: 'set_theme', theme: 'dark' };
  }
  if (
    new RegExp(`(светл${W}\\s+тем${W}|включи\\s+светл${W}|дневн${W}\\s+режим|light\\s+theme)`).test(
      text
    )
  ) {
    return { kind: 'set_theme', theme: 'light' };
  }

  // Exports
  if (
    new RegExp(`(экспорт${W}|скача${W}|сохран${W}|выгруз${W}|откро${W})\\s*(?:в\\s+)?(?:пдф|pdf)`).test(
      text
    )
  ) {
    return { kind: 'export', format: 'pdf' };
  }
  if (
    new RegExp(
      `(экспорт${W}|скача${W}|сохран${W}|выгруз${W})\\s*(?:в\\s+)?(?:ворд|word|docx|докс)`
    ).test(text)
  ) {
    return { kind: 'export', format: 'docx' };
  }
  if (
    new RegExp(`(экспорт${W}|скача${W}|сохран${W})\\s*(?:в\\s+)?(?:html|хтмл|автономн${W}\\s+копи${W})`).test(
      text
    )
  ) {
    return { kind: 'export', format: 'html' };
  }
  if (text === 'экспорт' || text === 'открой экспорт' || text === 'экспортируй') {
    return { kind: 'export', format: 'pdf' };
  }

  // Snapshot
  if (new RegExp(`(снимок|бэкап|резервн${W}\\s+копи${W})`).test(text)) {
    return { kind: 'create_snapshot' };
  }

  // Explicit page navigation ("страница 5", "перейди на страницу пять")
  const pageNum = extractPageNumber(text);
  if (pageNum !== null) {
    return { kind: 'navigate_page', pageNumber: pageNum };
  }

  // Workspace tabs
  if (
    new RegExp(`(рукопис${W}|вкладка\\s+текст|открой\\s+текст|к\\s+тексту)`).test(text) ||
    text === 'текст'
  ) {
    return { kind: 'navigate_tab', tab: 'manuscript' };
  }
  if (new RegExp(`(редактор${W}|макет${W}|верстк${W})`).test(text)) {
    return { kind: 'navigate_tab', tab: 'editor' };
  }
  if (new RegExp(`(спуск(?:\\s+полос)?|импозиц${W}|раскладк${W})`).test(text)) {
    return { kind: 'navigate_tab', tab: 'imposition' };
  }
  if (new RegExp(`(3\\s*d|3д|три\\s*д${W}|буклет${W}|предпросмотр)`).test(text)) {
    return { kind: 'navigate_tab', tab: 'preview3d' };
  }
  if (new RegExp(`(проект${W}|облак${W}|сборник${W})`).test(text)) {
    return { kind: 'navigate_tab', tab: 'projects' };
  }
  if (new RegExp(`(справк${W}|помощ${W}|инструкци${W}|документац${W})`).test(text)) {
    return { kind: 'navigate_tab', tab: 'help' };
  }

  return { kind: 'unknown', transcript: rawTranscript.trim() };
}

export function describeLocalVoiceCommand(cmd: LocalVoiceCommand): string {
  switch (cmd.kind) {
    case 'insert_break':
      return 'Вставлен разрыв страницы';
    case 'remove_break':
      return 'Убран ближайший разрыв страницы';
    case 'undo':
      return 'Действие отменено';
    case 'redo':
      return 'Действие возвращено';
    case 'apply_manuscript':
      return 'Рукопись применена в макет';
    case 'ai_split':
      return 'Запуск умной AI-разбивки…';
    case 'navigate_tab': {
      const names: Record<WorkspaceTab, string> = {
        manuscript: 'Рукопись',
        editor: 'Редактор',
        imposition: 'Спуск полос',
        preview3d: '3D-буклет',
        projects: 'Проекты',
        help: 'Справка',
      };
      return `Открыт раздел «${names[cmd.tab]}»`;
    }
    case 'navigate_page':
      return `Открыта страница ${cmd.pageNumber}`;
    case 'set_theme':
      return cmd.theme === 'dark' ? 'Включена тёмная тема' : 'Включена светлая тема';
    case 'export':
      return `Открыт экспорт (${cmd.format.toUpperCase()})`;
    case 'create_snapshot':
      return 'Создан локальный снимок проекта';
    case 'unknown':
      return 'Команда не распознана локально';
  }
}

export function isSpeechRecognitionSupported(win?: Window | null): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (!target) return false;
  const anyWin = target as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(anyWin.SpeechRecognition || anyWin.webkitSpeechRecognition);
}

/**
 * Safely joins AI-returned page segments with the active delimiter.
 * Rejects empty/non-string entries and normalizes separator lines.
 */
export function joinSmartSplitSegments(segments: unknown, delimiter: string): string {
  if (!Array.isArray(segments)) return '';
  const safeDelim = (delimiter || '---').replace(/[\r\n]+/g, ' ').trim().slice(0, 32) || '---';
  const cleaned = segments
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.replace(/\r\n/g, '\n').trim())
    .filter((item) => item.length > 0);
  if (cleaned.length === 0) return '';
  return cleaned.join(`\n\n${safeDelim}\n\n`);
}
