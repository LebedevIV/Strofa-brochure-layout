export type PaperFormatId =
  | 'a5-half'
  | 'a4-half'
  | 'a6-half'
  | 'a7-half'
  | 'a8-half'
  | 'b5-half'
  | 'letter-half'
  | 'custom';

export interface PaperFormatPreset {
  id: PaperFormatId;
  label: string;
  shortLabel: string;
  sheetWidthMm: number;
  sheetHeightMm: number;
  description: string;
  recommendedMarginsMm: {
    top: number;
    bottom: number;
    inner: number;
    outer: number;
  };
  recommendedFontSizePt: number;
  recommendedBleedMm: number;
}

export const PAPER_FORMATS: PaperFormatPreset[] = [
  {
    id: 'a5-half',
    label: 'Страница A6 (лист A5 пополам)',
    shortLabel: 'Стр. A6',
    sheetWidthMm: 210,
    sheetHeightMm: 148,
    description: 'Классическая карманная микрокнижка: полоса 105×148 мм, лист до сгиба 210×148 мм',
    recommendedMarginsMm: { top: 14, bottom: 16, inner: 14, outer: 11 },
    recommendedFontSizePt: 10.5,
    recommendedBleedMm: 3,
  },
  {
    id: 'a4-half',
    label: 'Страница A5 (лист A4 пополам)',
    shortLabel: 'Стр. A5',
    sheetWidthMm: 297,
    sheetHeightMm: 210,
    description: 'Стандартный поэтический сборник: полоса 148.5×210 мм, лист до сгиба 297×210 мм',
    recommendedMarginsMm: { top: 18, bottom: 20, inner: 18, outer: 15 },
    recommendedFontSizePt: 11.5,
    recommendedBleedMm: 3,
  },
  {
    id: 'a6-half',
    label: 'Страница A7 (лист A6 пополам)',
    shortLabel: 'Стр. A7',
    sheetWidthMm: 148,
    sheetHeightMm: 105,
    description: 'Карманный формат A7: полоса 74×105 мм, лист до сгиба 148×105 мм',
    recommendedMarginsMm: { top: 10, bottom: 11, inner: 10, outer: 8 },
    recommendedFontSizePt: 8.5,
    recommendedBleedMm: 2.5,
  },
  {
    id: 'a7-half',
    label: 'Страница A8 (лист A7 пополам)',
    shortLabel: 'Стр. A8',
    sheetWidthMm: 105,
    sheetHeightMm: 74,
    description: 'Миниатюрный формат A8: полоса 52.5×74 мм, лист до сгиба 105×74 мм',
    recommendedMarginsMm: { top: 6.5, bottom: 7.5, inner: 7, outer: 5.5 },
    recommendedFontSizePt: 7,
    recommendedBleedMm: 2,
  },
  {
    id: 'a8-half',
    label: 'Страница A9 (лист A8 пополам)',
    shortLabel: 'Стр. A9',
    sheetWidthMm: 74,
    sheetHeightMm: 52,
    description: 'Крошечная микрокнижка A9: полоса 37×52 мм, лист до сгиба 74×52 мм',
    recommendedMarginsMm: { top: 4.5, bottom: 5, inner: 4.5, outer: 3.5 },
    recommendedFontSizePt: 4,
    recommendedBleedMm: 1.5,
  },
  {
    id: 'b5-half',
    label: 'Страница B6 (лист B5 пополам)',
    shortLabel: 'Стр. B6',
    sheetWidthMm: 250,
    sheetHeightMm: 176,
    description: 'Уютный формат блокнота: полоса 125×176 мм, лист до сгиба 250×176 мм',
    recommendedMarginsMm: { top: 16, bottom: 18, inner: 16, outer: 13 },
    recommendedFontSizePt: 11,
    recommendedBleedMm: 3,
  },
  {
    id: 'letter-half',
    label: 'Half Letter (US Letter пополам)',
    shortLabel: '½ Letter',
    sheetWidthMm: 279.4,
    sheetHeightMm: 215.9,
    description: 'Американский зин-формат: полоса 139.7×215.9 мм, лист 279.4×215.9 мм',
    recommendedMarginsMm: { top: 17, bottom: 19, inner: 17, outer: 14 },
    recommendedFontSizePt: 11,
    recommendedBleedMm: 3,
  },
  {
    id: 'custom',
    label: 'Свой размер (лист до сгиба, мм)',
    shortLabel: 'Свой',
    sheetWidthMm: 210,
    sheetHeightMm: 148,
    description: 'Произвольные размеры развёрнутого листа до сгиба (от 45×45 мм)',
    recommendedMarginsMm: { top: 14, bottom: 16, inner: 14, outer: 11 },
    recommendedFontSizePt: 10.5,
    recommendedBleedMm: 3,
  },
];

export type FontCategory =
  | 'Антиква'
  | 'Гротеск'
  | 'Акцидентный'
  | 'Рукописный'
  | 'Моноширинный';

export const FONT_CATEGORIES: readonly FontCategory[] = [
  'Антиква',
  'Гротеск',
  'Акцидентный',
  'Рукописный',
  'Моноширинный',
] as const;

export interface FontOption {
  id: string;
  name: string;
  category: FontCategory;
  cssFamily: string;
  note?: string;
  isCore?: boolean;
}

export const CHAPBOOK_FONTS: FontOption[] = [
  // Антиква (книжные и поэтические шрифты — 15)
  { id: 'Cormorant Garamond', name: 'Cormorant Garamond', category: 'Антиква', cssFamily: "'Cormorant Garamond', 'StrofaSerif', Georgia, serif", note: 'Поэтическая классика', isCore: true },
  { id: 'EB Garamond', name: 'EB Garamond', category: 'Антиква', cssFamily: "'EB Garamond', 'StrofaSerif', Georgia, serif", note: 'Старостильная книжная', isCore: true },
  { id: 'Lora', name: 'Lora', category: 'Антиква', cssFamily: "'Lora', 'StrofaSerif', Georgia, serif", note: 'Мягкая современная', isCore: true },
  { id: 'Literata', name: 'Literata', category: 'Антиква', cssFamily: "'Literata', 'StrofaSerif', Georgia, serif", note: 'Книжная для чтения', isCore: true },
  { id: 'PT Serif', name: 'PT Serif', category: 'Антиква', cssFamily: "'PT Serif', 'StrofaSerif', Georgia, serif", note: 'Универсальная русская', isCore: true },
  { id: 'Playfair Display', name: 'Playfair Display', category: 'Антиква', cssFamily: "'Playfair Display', 'StrofaSerif', Georgia, serif", note: 'Контрастная титульная', isCore: true },
  { id: 'Spectral', name: 'Spectral', category: 'Антиква', cssFamily: "'Spectral', 'StrofaSerif', Georgia, serif", note: 'Утончённая книжная' },
  { id: 'Old Standard TT', name: 'Old Standard TT', category: 'Антиква', cssFamily: "'Old Standard TT', 'StrofaSerif', Georgia, serif", note: 'Традиция XIX века' },
  { id: 'Cormorant Infant', name: 'Cormorant Infant', category: 'Антиква', cssFamily: "'Cormorant Infant', 'StrofaSerif', Georgia, serif", note: 'Изящные строчные' },
  { id: 'Alegreya', name: 'Alegreya', category: 'Антиква', cssFamily: "'Alegreya', 'StrofaSerif', Georgia, serif", note: 'Ритмичная литературная' },
  { id: 'Vollkorn', name: 'Vollkorn', category: 'Антиква', cssFamily: "'Vollkorn', 'StrofaSerif', Georgia, serif", note: 'Тёплая плотная антиква' },
  { id: 'Merriweather', name: 'Merriweather', category: 'Антиква', cssFamily: "'Merriweather', 'StrofaSerif', Georgia, serif", note: 'Плотная журнальная' },
  { id: 'Philosopher', name: 'Philosopher', category: 'Антиква', cssFamily: "'Philosopher', 'StrofaSerif', Georgia, serif", note: 'Гуманистичная мягкая' },
  { id: 'Bitter', name: 'Bitter', category: 'Антиква', cssFamily: "'Bitter', 'StrofaSerif', Georgia, serif", note: 'Брусковая чёткая' },
  { id: 'Ledger', name: 'Ledger', category: 'Антиква', cssFamily: "'Ledger', 'StrofaSerif', Georgia, serif", note: 'Газетно-книжная' },

  // Гротеск (современные шрифты без засечек — 9)
  { id: 'Manrope', name: 'Manrope', category: 'Гротеск', cssFamily: "'Manrope', 'StrofaSans', sans-serif", note: 'Чистый современный', isCore: true },
  { id: 'Inter', name: 'Inter', category: 'Гротеск', cssFamily: "'Inter', 'StrofaSans', sans-serif", note: 'Нейтральный строгий' },
  { id: 'PT Sans', name: 'PT Sans', category: 'Гротеск', cssFamily: "'PT Sans', 'StrofaSans', sans-serif", note: 'Гуманистический русский' },
  { id: 'Source Sans 3', name: 'Source Sans 3', category: 'Гротеск', cssFamily: "'Source Sans 3', 'StrofaSans', sans-serif", note: 'Лёгкий для подписей' },
  { id: 'Golos Text', name: 'Golos Text', category: 'Гротеск', cssFamily: "'Golos Text', 'StrofaSans', sans-serif", note: 'Русский журнальный' },
  { id: 'Tenor Sans', name: 'Tenor Sans', category: 'Гротеск', cssFamily: "'Tenor Sans', 'StrofaSans', sans-serif", note: 'Элегантный для обложек' },
  { id: 'Rubik', name: 'Rubik', category: 'Гротеск', cssFamily: "'Rubik', 'StrofaSans', sans-serif", note: 'Мягкие скругления' },
  { id: 'Montserrat', name: 'Montserrat', category: 'Гротеск', cssFamily: "'Montserrat', 'StrofaSans', sans-serif", note: 'Геометричный чёткий' },
  { id: 'Oswald', name: 'Oswald', category: 'Гротеск', cssFamily: "'Oswald', 'StrofaSans', sans-serif", note: 'Узкий плакатный' },

  // Акцидентный (обложки, титулы, эпохи и характер — 11)
  { id: 'Prata', name: 'Prata', category: 'Акцидентный', cssFamily: "'Prata', 'StrofaSerif', Georgia, serif", note: 'Аристократичный титул' },
  { id: 'Yeseva One', name: 'Yeseva One', category: 'Акцидентный', cssFamily: "'Yeseva One', 'StrofaSerif', Georgia, serif", note: 'Выразительный заголовок' },
  { id: 'Oranienbaum', name: 'Oranienbaum', category: 'Акцидентный', cssFamily: "'Oranienbaum', 'StrofaSerif', Georgia, serif", note: 'Русский неоклассицизм' },
  { id: 'Forum', name: 'Forum', category: 'Акцидентный', cssFamily: "'Forum', 'StrofaSerif', Georgia, serif", note: 'Античные пропорции' },
  { id: 'Alice', name: 'Alice', category: 'Акцидентный', cssFamily: "'Alice', 'StrofaSerif', Georgia, serif", note: 'Сказочная книга' },
  { id: 'Poiret One', name: 'Poiret One', category: 'Акцидентный', cssFamily: "'Poiret One', 'StrofaSans', sans-serif", note: 'Серебряный век / ар-деко' },
  { id: 'El Messiri', name: 'El Messiri', category: 'Акцидентный', cssFamily: "'El Messiri', 'StrofaSerif', sans-serif", note: 'Восточный изящный' },
  { id: 'Kurale', name: 'Kurale', category: 'Акцидентный', cssFamily: "'Kurale', 'StrofaSerif', serif", note: 'Мягкая каллиграфичность' },
  { id: 'Kelly Slab', name: 'Kelly Slab', category: 'Акцидентный', cssFamily: "'Kelly Slab', 'StrofaSans', serif", note: 'Конструктивизм / авангард' },
  { id: 'Lobster', name: 'Lobster', category: 'Акцидентный', cssFamily: "'Lobster', 'StrofaSerif', cursive", note: 'Винтажный акцент' },
  { id: 'Pacifico', name: 'Pacifico', category: 'Акцидентный', cssFamily: "'Pacifico', 'StrofaSerif', cursive", note: 'Ретро-росчерк' },

  // Рукописный (автографы, дневники, посвящения — 8)
  { id: 'Caveat', name: 'Caveat', category: 'Рукописный', cssFamily: "'Caveat', 'StrofaSerif', cursive", note: 'Живой почерк пером', isCore: true },
  { id: 'Marck Script', name: 'Marck Script', category: 'Рукописный', cssFamily: "'Marck Script', 'StrofaSerif', cursive", note: 'Тонкая каллиграфия', isCore: true },
  { id: 'Bad Script', name: 'Bad Script', category: 'Рукописный', cssFamily: "'Bad Script', 'StrofaSerif', cursive", note: 'Дневниковая запись', isCore: true },
  { id: 'Neucha', name: 'Neucha', category: 'Рукописный', cssFamily: "'Neucha', 'StrofaSans', cursive", note: 'Карандаш в тетради' },
  { id: 'Comforter', name: 'Comforter', category: 'Рукописный', cssFamily: "'Comforter', 'StrofaSerif', cursive", note: 'Экспрессивная кисть' },
  { id: 'Shantell Sans', name: 'Shantell Sans', category: 'Рукописный', cssFamily: "'Shantell Sans', 'StrofaSans', cursive", note: 'Тёплый маркер' },
  { id: 'Pangolin', name: 'Pangolin', category: 'Рукописный', cssFamily: "'Pangolin', 'StrofaSans', cursive", note: 'Лёгкий рукописный' },
  { id: 'Amatic SC', name: 'Amatic SC', category: 'Рукописный', cssFamily: "'Amatic SC', 'StrofaSans', cursive", note: 'Узкий авторский лист' },

  // Моноширинный (самиздат, пишущая машинка — 5)
  { id: 'JetBrains Mono', name: 'JetBrains Mono', category: 'Моноширинный', cssFamily: "'JetBrains Mono', 'StrofaSans', monospace", note: 'Чёткий современный', isCore: true },
  { id: 'IBM Plex Mono', name: 'IBM Plex Mono', category: 'Моноширинный', cssFamily: "'IBM Plex Mono', 'StrofaSans', monospace", note: 'Строгая машинопись' },
  { id: 'PT Mono', name: 'PT Mono', category: 'Моноширинный', cssFamily: "'PT Mono', 'StrofaSans', monospace", note: 'Классический самиздат' },
  { id: 'Source Code Pro', name: 'Source Code Pro', category: 'Моноширинный', cssFamily: "'Source Code Pro', 'StrofaSans', monospace", note: 'Чистый геометричный' },
  { id: 'Roboto Mono', name: 'Roboto Mono', category: 'Моноширинный', cssFamily: "'Roboto Mono', 'StrofaSans', monospace", note: 'Ровный компактный' },
];

export interface FontPairPreset {
  id: string;
  label: string;
  headingFont: string;
  bodyFont: string;
  note: string;
}

export const FONT_PAIRS: FontPairPreset[] = [
  {
    id: 'classic-xix',
    label: 'Классика XIX в.',
    headingFont: 'Playfair Display',
    bodyFont: 'Cormorant Garamond',
    note: 'Контрастный титул + лёгкая антиква',
  },
  {
    id: 'modern-lyric',
    label: 'Современная лирика',
    headingFont: 'Spectral',
    bodyFont: 'Literata',
    note: 'Спокойная книжная пара',
  },
  {
    id: 'silver-age',
    label: 'Серебряный век',
    headingFont: 'Poiret One',
    bodyFont: 'Old Standard TT',
    note: 'Ар-деко + старый стиль',
  },
  {
    id: 'minimal-grotesk',
    label: 'Минимализм',
    headingFont: 'Tenor Sans',
    bodyFont: 'EB Garamond',
    note: 'Строгий гротеск + классика',
  },
  {
    id: 'editorial',
    label: 'Журнальная',
    headingFont: 'Oranienbaum',
    bodyFont: 'PT Serif',
    note: 'Неоклассицизм + чёткий текст',
  },
  {
    id: 'samizdat',
    label: 'Самиздат',
    headingFont: 'Oswald',
    bodyFont: 'IBM Plex Mono',
    note: 'Плакатный заголовок + машинопись',
  },
];

export const SIGNATURE_SIZE_OPTIONS = [0, 8, 12, 16, 20, 24] as const;
export type SignatureSizePages = (typeof SIGNATURE_SIZE_OPTIONS)[number];

export interface PaperTintPreset {
  hex: string;
  label: string;
  defaultInk: string;
}

export const PAPER_TINTS: PaperTintPreset[] = [
  { hex: '#FAF7F0', label: 'Тёплый хлопок', defaultInk: '#1D1B18' },
  { hex: '#FFFFFF', label: 'Арктическая белая', defaultInk: '#141416' },
  { hex: '#F3ECE0', label: 'Кремовая верже', defaultInk: '#241F1A' },
  { hex: '#EAE3D5', label: 'Лёгкий крафт', defaultInk: '#231D17' },
  { hex: '#EDF0F0', label: 'Прохладный шёлк', defaultInk: '#171C21' },
  { hex: '#18181B', label: 'Ночной графит', defaultInk: '#EAE6DC' },
];

export type CutLineStyle = 'dotted' | 'dashed' | 'dash-dot' | 'solid' | 'corner-ticks' | 'none';
export type CreepMode = 'shift-content' | 'trim-width';
export type A4ResizeStrategy = 'pad-margins' | 'reflow';
export type A4LayoutMode = 'repeat-columns' | 'strip' | 'grid';
export type A4AnchorPosition = 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type A4CutMode = 'shared-cut' | 'with-bleed';

export interface BookletSettings {
  formatId: PaperFormatId;
  sheetWidthMm: number;
  sheetHeightMm: number;
  sheetCount: number; // Number of folded sheets (1..25 -> 4..100 pages)
  marginTopMm: number;
  marginBottomMm: number;
  marginInnerMm: number; // Gutter near fold
  marginOuterMm: number; // Fore-edge margin
  creepPerSheetMm: number; // Shingling/creep per folded sheet in mm
  creepMode?: CreepMode; // 'trim-width' (Model 2, default: narrower inner sheets) | 'shift-content' (Model 1)
  bleedMm: number; // Bleed around trim box in mm (e.g. 3mm for print shop)
  showCropMarks: boolean;
  showFoldLine: boolean;
  showPageNumbers: boolean;
  cutLineStyle?: CutLineStyle; // Cut guide style on A4 sheets (default: 'dotted')
  cutLineWidthPt?: number; // Cut guide thickness in pt (0.1..1.2, default: 0.45 for dotted / 0.3 otherwise)
  cutLineGapPt?: number; // Spacing between dots/dashes in pt (0.4..8, default: 0.9 for dotted)
  cutLineStyleVersion?: number; // 2 = explicit post-migration style choice; unset migrates legacy 'dashed' to 'dotted'
  cutLinesExtendToMargin?: boolean; // Extend cut guides from spreads to printable area boundary (default: true)
  printerMarginMm?: number; // Safe printer margin on A4 (0..25 mm, default: 8)
  nupUsePrinterMarginsAsPageMargins?: boolean; // Allow slot edges flush to A4 (0mm) using printer margins as white page margins
  nupGapMm?: number; // Gap between spreads on A4 (0..12 mm; 0 = flush / встык)
  nupStripMode?: boolean; // Pack variable-width spreads in one horizontal row on landscape A4 (no staircase)
  nupLayoutMode?: A4LayoutMode; // 'repeat-columns' | 'strip' | 'grid' (takes precedence over nupStripMode)
  nupCopies?: number; // Requested run copies (2..50) when nupLayoutMode === 'repeat-columns'
  nupAnchor?: A4AnchorPosition; // Group placement inside A4 printable area (default: 'center')
  nupAnchorOffsetXMm?: number; // Extra horizontal offset from corner anchor (0..200 mm, default: 0)
  nupAnchorOffsetYMm?: number; // Extra vertical offset from corner anchor (0..150 mm, default: 0)
  nupCutMode?: A4CutMode; // 'shared-cut' (default: 1 cut flush, no bleed/gap) | 'with-bleed' (2 cuts w/ bleed & gap)
  nupSharedCutInnerLine?: boolean; // Draw single ultra-light deduplicated cut line along internal seams (default: false)
  nupSharedCutOuterBleed?: boolean; // Keep bleedMm only on exposed outer block perimeter in shared-cut mode (default: false)
  resizeStrategy?: A4ResizeStrategy; // 'reflow' (default) | 'pad-margins' when resizing to fit A4
  headerText: string;
  footerText: string;
  paperTint: string;
  defaultFont: string;
  headingFont?: string; // Optional separate font for covers & poem titles (defaults to defaultFont)
  defaultFontSizePt: number;
  defaultLineHeight: number;
  defaultTextColor: string;
  signatureSizePages?: number; // 0 = single saddle-stitch booklet; 8|12|16|20|24 = multi-signature thread binding
}

export type PageKind = 'cover' | 'title' | 'poem' | 'epigraph' | 'colophon' | 'blank';
export type PageOrnament = 'none' | 'asterism' | 'fleuron' | 'rule' | 'diamond' | 'frame';
export type TextAlign = 'left' | 'center' | 'right';
export type VerticalAlign = 'top' | 'center' | 'bottom';

export interface PageStyleOverrides {
  fontFamily?: string;
  fontSizePt?: number;
  titleFontSizePt?: number;
  lineHeight?: number;
  align?: TextAlign;
  verticalAlign?: VerticalAlign;
  textColor?: string;
  accentColor?: string;
  backgroundColor?: string;
  ornament?: PageOrnament;
  showPageNumber?: boolean;
  showHeader?: boolean;
  customHeader?: string;
  letterSpacingEm?: number;
  dropCap?: boolean;
  marginTopMm?: number;
  marginBottomMm?: number;
  marginInnerMm?: number;
  marginOuterMm?: number;
}

export type IllustrationPlacement = 'top' | 'bottom' | 'background' | 'full-bleed';

export interface PageIllustration {
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  placement: IllustrationPlacement;
  scalePercent: number; // 20..100 for top/bottom vignette width relative to content box
  opacity: number; // 0.08..1
  caption?: string;
}

export interface ChapbookPage {
  pageNumber: number; // 1-indexed
  kind: PageKind;
  title: string;
  epigraph: string;
  body: string;
  footerNote: string;
  style: PageStyleOverrides;
  illustration?: PageIllustration | null;
  updatedAtMs?: number;
  updatedBy?: string;
}

export interface ChapbookProject {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  ownerId: string;
  ownerName: string;
  shareCode: string;
  isShared: boolean;
  settings: BookletSettings;
  pages: ChapbookPage[];
  isCloud?: boolean;
  updatedAtMs: number;
}

export interface ImpositionSide {
  leftPage: number; // 1-indexed page number on left half of physical sheet
  rightPage: number; // 1-indexed page number on right half of physical sheet
}

export interface ImpositionSheet {
  sheetIndex: number; // 1-indexed physical sheet (1 = outermost cover sheet)
  front: ImpositionSide;
  back: ImpositionSide;
  creepOffsetMm: number; // Inward shift toward spine for inner sheets
  isCenterfold: boolean;
}

export interface BookletSpread {
  spreadIndex: number; // 0 = front cover, 1 = pp 2-3, ..., last = back cover
  leftPage: number | null;
  rightPage: number | null;
  label: string;
}

export type DuplexMethod = 'manual' | 'auto';
export type DuplexPageOrder = 'interleaved' | 'fronts-then-backs';
export type PrintSideFilter = 'all' | 'fronts' | 'backs' | 'test-sheet';

export interface PdfExportOptions {
  mode: 'duplex-imposed' | 'single-pages';
  renderEngine: 'vector' | 'raster';
  duplexFlip: 'short-edge' | 'long-edge';
  dpi: 300 | 450 | 600;
  includeBleed: boolean;
  includeCropMarks: boolean;
  includeFoldMarks: boolean;
  includeSheetLabels: boolean;
  embedProjectSource?: boolean;
  nupOnA4?: boolean;
  duplexMethod?: DuplexMethod;
  duplexPageOrder?: DuplexPageOrder;
  reverseBackOrder?: boolean;
  includeFeedMarks?: boolean;
  duplexOffsetXMm?: number;
  duplexOffsetYMm?: number;
  sideFilter?: PrintSideFilter;
  cutLineStyle?: CutLineStyle;
  cutLineWidthPt?: number;
  cutLineGapPt?: number;
  cutLinesExtendToMargin?: boolean;
  printerMarginMm?: number;
  nupUsePrinterMarginsAsPageMargins?: boolean;
  nupGapMm?: number;
  nupStripMode?: boolean;
  nupLayoutMode?: A4LayoutMode;
  nupCopies?: number;
  nupAnchor?: A4AnchorPosition;
  nupAnchorOffsetXMm?: number;
  nupAnchorOffsetYMm?: number;
  nupCutMode?: A4CutMode;
  nupSharedCutInnerLine?: boolean;
  nupSharedCutOuterBleed?: boolean;
  creepMode?: CreepMode;
  printWhiteBackground?: boolean;
}

export type CollaboratorRole = 'owner' | 'typesetter' | 'editor' | 'viewer';

export interface CollaboratorPresence {
  uid: string;
  displayName: string;
  role: CollaboratorRole;
  isGuest?: boolean;
  activePageNumber: number;
  color: string;
  updatedAtMs: number;
}

export interface CloudProjectSummary {
  id: string;
  title: string;
  author: string;
  sheetCount: number;
  formatId: PaperFormatId;
  role: CollaboratorRole;
  isShared: boolean;
  shareCode?: string;
  createdAtMs?: number;
  updatedAtMs: number;
  ownerId?: string;
  ownerName?: string;
  isAdminView?: boolean;
}

export type WorkspaceTab = 'editor' | 'manuscript' | 'imposition' | 'preview3d' | 'projects' | 'help';
