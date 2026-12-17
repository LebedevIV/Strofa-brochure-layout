export type PaperFormatId =
  | 'a5-half'
  | 'a4-half'
  | 'a6-half'
  | 'a7-half'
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
    label: 'A5 согнутый пополам (страница A6)',
    shortLabel: 'A5 → A6',
    sheetWidthMm: 210,
    sheetHeightMm: 148,
    description: 'Классическая карманная микрокнижка: лист 210×148 мм, полоса 105×148 мм',
    recommendedMarginsMm: { top: 14, bottom: 16, inner: 14, outer: 11 },
    recommendedFontSizePt: 10.5,
    recommendedBleedMm: 3,
  },
  {
    id: 'a4-half',
    label: 'A4 согнутый пополам (страница A5)',
    shortLabel: 'A4 → A5',
    sheetWidthMm: 297,
    sheetHeightMm: 210,
    description: 'Стандартный поэтический сборник: лист 297×210 мм, полоса 148.5×210 мм',
    recommendedMarginsMm: { top: 18, bottom: 20, inner: 18, outer: 15 },
    recommendedFontSizePt: 11.5,
    recommendedBleedMm: 3,
  },
  {
    id: 'a6-half',
    label: 'A6 согнутый пополам (страница A7)',
    shortLabel: 'A6 → A7',
    sheetWidthMm: 148,
    sheetHeightMm: 105,
    description: 'Карманный формат A7: лист 148×105 мм, полоса 74×105 мм',
    recommendedMarginsMm: { top: 10, bottom: 11, inner: 10, outer: 8 },
    recommendedFontSizePt: 8.5,
    recommendedBleedMm: 2.5,
  },
  {
    id: 'a7-half',
    label: 'A7 согнутый пополам (микрокнижка A8)',
    shortLabel: 'A7 → A8',
    sheetWidthMm: 105,
    sheetHeightMm: 74,
    description: 'Миниатюрный формат A7 на сгиб: лист 105×74 мм, полоса 52.5×74 мм',
    recommendedMarginsMm: { top: 6.5, bottom: 7.5, inner: 7, outer: 5.5 },
    recommendedFontSizePt: 7,
    recommendedBleedMm: 2,
  },
  {
    id: 'b5-half',
    label: 'B5 согнутый пополам (страница B6)',
    shortLabel: 'B5 → B6',
    sheetWidthMm: 250,
    sheetHeightMm: 176,
    description: 'Уютный формат блокнота: лист 250×176 мм, полоса 125×176 мм',
    recommendedMarginsMm: { top: 16, bottom: 18, inner: 16, outer: 13 },
    recommendedFontSizePt: 11,
    recommendedBleedMm: 3,
  },
  {
    id: 'letter-half',
    label: 'US Letter пополам (Half Letter)',
    shortLabel: 'Letter → ½',
    sheetWidthMm: 279.4,
    sheetHeightMm: 215.9,
    description: 'Американский зин-формат: лист 279.4×215.9 мм',
    recommendedMarginsMm: { top: 17, bottom: 19, inner: 17, outer: 14 },
    recommendedFontSizePt: 11,
    recommendedBleedMm: 3,
  },
  {
    id: 'custom',
    label: 'Свой размер листа (мм)',
    shortLabel: 'Свой',
    sheetWidthMm: 210,
    sheetHeightMm: 148,
    description: 'Произвольные размеры развёрнутого листа до сгиба',
    recommendedMarginsMm: { top: 14, bottom: 16, inner: 14, outer: 11 },
    recommendedFontSizePt: 10.5,
    recommendedBleedMm: 3,
  },
];

export interface FontOption {
  id: string;
  name: string;
  category: 'Антиква' | 'Гротеск' | 'Рукописный' | 'Моноширинный';
  cssFamily: string;
}

export const CHAPBOOK_FONTS: FontOption[] = [
  { id: 'Cormorant Garamond', name: 'Cormorant Garamond', category: 'Антиква', cssFamily: "'Cormorant Garamond', 'StrofaSerif', Georgia, serif" },
  { id: 'Playfair Display', name: 'Playfair Display', category: 'Антиква', cssFamily: "'Playfair Display', 'StrofaSerif', Georgia, serif" },
  { id: 'EB Garamond', name: 'EB Garamond', category: 'Антиква', cssFamily: "'EB Garamond', 'StrofaSerif', Georgia, serif" },
  { id: 'Lora', name: 'Lora', category: 'Антиква', cssFamily: "'Lora', 'StrofaSerif', Georgia, serif" },
  { id: 'Literata', name: 'Literata', category: 'Антиква', cssFamily: "'Literata', 'StrofaSerif', Georgia, serif" },
  { id: 'PT Serif', name: 'PT Serif', category: 'Антиква', cssFamily: "'PT Serif', 'StrofaSerif', Georgia, serif" },
  { id: 'Manrope', name: 'Manrope', category: 'Гротеск', cssFamily: "'Manrope', 'StrofaSans', sans-serif" },
  { id: 'Caveat', name: 'Caveat', category: 'Рукописный', cssFamily: "'Caveat', 'StrofaSerif', cursive" },
  { id: 'Marck Script', name: 'Marck Script', category: 'Рукописный', cssFamily: "'Marck Script', 'StrofaSerif', cursive" },
  { id: 'Bad Script', name: 'Bad Script', category: 'Рукописный', cssFamily: "'Bad Script', 'StrofaSerif', cursive" },
  { id: 'JetBrains Mono', name: 'JetBrains Mono', category: 'Моноширинный', cssFamily: "'JetBrains Mono', 'StrofaSans', monospace" },
];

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
  bleedMm: number; // Bleed around trim box in mm (e.g. 3mm for print shop)
  showCropMarks: boolean;
  showFoldLine: boolean;
  showPageNumbers: boolean;
  headerText: string;
  footerText: string;
  paperTint: string;
  defaultFont: string;
  defaultFontSizePt: number;
  defaultLineHeight: number;
  defaultTextColor: string;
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

export interface PdfExportOptions {
  mode: 'duplex-imposed' | 'single-pages';
  renderEngine: 'vector' | 'raster';
  duplexFlip: 'short-edge' | 'long-edge';
  dpi: 300 | 450 | 600;
  includeBleed: boolean;
  includeCropMarks: boolean;
  includeFoldMarks: boolean;
  includeSheetLabels: boolean;
}

export interface CollaboratorPresence {
  uid: string;
  displayName: string;
  role: 'owner' | 'editor';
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
  role: 'owner' | 'editor';
  isShared: boolean;
  shareCode?: string;
  updatedAtMs: number;
}

export type WorkspaceTab = 'editor' | 'imposition' | 'preview3d' | 'projects' | 'help';
