import {
  PAPER_FORMATS,
  type A4AnchorPosition,
  type A4CutMode,
  type A4LayoutMode,
  type A4ResizeStrategy,
  type BookletSettings,
  type CreepMode,
  type CutLineStyle,
  type PaperFormatId,
} from '../types/chapbook';
import {
  clampNumber,
  getRecommendedSettingsForFormat,
  isValidHexColor,
  stripDangerousKeys,
} from './imposition';
import {
  CURRENT_CUT_LINE_STYLE_VERSION,
  DEFAULT_DOTTED_LINE,
  getActiveDefaultCutLinePreset,
} from './cutLinePresets';
import {
  loadStoredDuplexPrefs,
  saveStoredDuplexPrefs,
  type StoredDuplexPrefs,
} from './directPrint';

export const USER_DEFAULTS_STORAGE_PREFIX = 'strofa_user_defaults_v1:';
export const USER_DEFAULTS_SCHEMA_VERSION = 1 as const;

export const VALID_FORMAT_IDS: readonly PaperFormatId[] = [
  'a5-half',
  'a4-half',
  'a6-half',
  'a7-half',
  'a8-half',
  'b5-half',
  'letter-half',
  'custom',
] as const;

export const FORMAT_SCOPED_KEYS = [
  'marginTopMm',
  'marginBottomMm',
  'marginInnerMm',
  'marginOuterMm',
  'defaultFontSizePt',
  'bleedMm',
] as const;

export type FormatScopedKey = (typeof FORMAT_SCOPED_KEYS)[number];

export interface FormatGeometryDefaults {
  marginTopMm?: number;
  marginBottomMm?: number;
  marginInnerMm?: number;
  marginOuterMm?: number;
  defaultFontSizePt?: number;
  bleedMm?: number;
}

export const GLOBAL_DEFAULT_KEYS = [
  'formatId',
  'sheetWidthMm',
  'sheetHeightMm',
  'sheetCount',
  'creepPerSheetMm',
  'creepMode',
  'showCropMarks',
  'showFoldLine',
  'showPageNumbers',
  'cutLineStyle',
  'cutLineWidthPt',
  'cutLineGapPt',
  'cutLinesExtendToMargin',
  'printerMarginMm',
  'nupUsePrinterMarginsAsPageMargins',
  'nupGapMm',
  'nupLayoutMode',
  'nupCopies',
  'nupAnchor',
  'nupAnchorOffsetXMm',
  'nupAnchorOffsetYMm',
  'nupCutMode',
  'nupSharedCutInnerLine',
  'nupSharedCutOuterBleed',
  'resizeStrategy',
  'footerText',
  'paperTint',
  'defaultFont',
  'defaultLineHeight',
  'defaultTextColor',
] as const;

export type GlobalDefaultKey = (typeof GLOBAL_DEFAULT_KEYS)[number];

export type GlobalBookletDefaults = Partial<Pick<BookletSettings, GlobalDefaultKey>>;

export type DuplexDefaults = Partial<StoredDuplexPrefs>;

export interface UserDefaultsProfile {
  version: typeof USER_DEFAULTS_SCHEMA_VERSION;
  global: GlobalBookletDefaults;
  byFormat: Partial<Record<PaperFormatId, FormatGeometryDefaults>>;
  duplex: DuplexDefaults;
  updatedAtMs: number;
}

/**
 * Single source of truth for factory (developer) defaults.
 * Kept here so `defaultChapbook.ts` can import it without circular dependencies.
 */
export const FACTORY_BOOKLET_DEFAULTS: BookletSettings = {
  formatId: 'a5-half',
  sheetWidthMm: 210,
  sheetHeightMm: 148,
  sheetCount: 10,
  marginTopMm: 13,
  marginBottomMm: 14,
  marginInnerMm: 13,
  marginOuterMm: 10,
  creepPerSheetMm: 0.2,
  creepMode: 'trim-width',
  bleedMm: 3,
  showCropMarks: true,
  showFoldLine: true,
  showPageNumbers: true,
  cutLineStyle: DEFAULT_DOTTED_LINE.style,
  cutLineWidthPt: DEFAULT_DOTTED_LINE.widthPt,
  cutLineGapPt: DEFAULT_DOTTED_LINE.gapPt,
  cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
  cutLinesExtendToMargin: true,
  printerMarginMm: 8,
  nupUsePrinterMarginsAsPageMargins: false,
  nupGapMm: 0,
  nupStripMode: true,
  nupLayoutMode: 'strip',
  nupCopies: 2,
  nupAnchor: 'center',
  nupAnchorOffsetXMm: 0,
  nupAnchorOffsetYMm: 0,
  nupCutMode: 'shared-cut',
  nupSharedCutInnerLine: false,
  nupSharedCutOuterBleed: false,
  resizeStrategy: 'reflow',
  headerText: 'Шёпот бумаги',
  footerText: '',
  paperTint: '#FAF7F0',
  defaultFont: 'Cormorant Garamond',
  defaultFontSizePt: 10.5,
  defaultLineHeight: 1.48,
  defaultTextColor: '#1D1B18',
};

export const FACTORY_DUPLEX_DEFAULTS: StoredDuplexPrefs = {
  duplexMethod: 'manual',
  duplexFlip: 'short-edge',
  duplexPageOrder: 'fronts-then-backs',
  reverseBackOrder: false,
  includeFeedMarks: true,
  duplexOffsetXMm: 0,
  duplexOffsetYMm: 0,
};

const VALID_CUT_STYLES = new Set<CutLineStyle>([
  'dotted',
  'dashed',
  'dash-dot',
  'solid',
  'corner-ticks',
  'none',
]);
const VALID_CREEP_MODES = new Set<CreepMode>(['shift-content', 'trim-width']);
const VALID_RESIZE_STRATEGIES = new Set<A4ResizeStrategy>(['pad-margins', 'reflow']);
const VALID_LAYOUT_MODES = new Set<A4LayoutMode>(['repeat-columns', 'strip', 'grid']);
const VALID_ANCHORS = new Set<A4AnchorPosition>([
  'center',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
]);
const VALID_CUT_MODES = new Set<A4CutMode>(['shared-cut', 'with-bleed']);
const VALID_FORMAT_SET = new Set<string>(VALID_FORMAT_IDS);

export function createEmptyUserDefaults(): UserDefaultsProfile {
  return {
    version: USER_DEFAULTS_SCHEMA_VERSION,
    global: {},
    byFormat: {},
    duplex: {},
    updatedAtMs: 0,
  };
}

function isPaperFormatId(v: unknown): v is PaperFormatId {
  return typeof v === 'string' && VALID_FORMAT_SET.has(v);
}

function numInRange(v: unknown, min: number, max: number, decimals = 2): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Number(clampNumber(v, min, max).toFixed(decimals));
}

function intInRange(v: unknown, min: number, max: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.round(clampNumber(v, min, max));
}

export function sanitizeFormatGeometry(raw: unknown): FormatGeometryDefaults {
  if (!raw || typeof raw !== 'object') return {};
  const src = stripDangerousKeys(raw as Record<string, unknown>);
  const out: FormatGeometryDefaults = {};
  const top = numInRange(src.marginTopMm, 0, 60, 1);
  if (top !== undefined) out.marginTopMm = top;
  const bottom = numInRange(src.marginBottomMm, 0, 60, 1);
  if (bottom !== undefined) out.marginBottomMm = bottom;
  const inner = numInRange(src.marginInnerMm, 0, 60, 1);
  if (inner !== undefined) out.marginInnerMm = inner;
  const outer = numInRange(src.marginOuterMm, 0, 60, 1);
  if (outer !== undefined) out.marginOuterMm = outer;
  const fontSize = numInRange(src.defaultFontSizePt, 3.5, 36, 1);
  if (fontSize !== undefined) out.defaultFontSizePt = fontSize;
  const bleed = numInRange(src.bleedMm, 0, 15, 1);
  if (bleed !== undefined) out.bleedMm = bleed;
  return out;
}

export function sanitizeGlobalDefaults(raw: unknown): GlobalBookletDefaults {
  if (!raw || typeof raw !== 'object') return {};
  const src = stripDangerousKeys(raw as Record<string, unknown>);
  const out: GlobalBookletDefaults = {};

  if (isPaperFormatId(src.formatId)) out.formatId = src.formatId;
  const w = numInRange(src.sheetWidthMm, 45, 600, 1);
  if (w !== undefined) out.sheetWidthMm = w;
  const h = numInRange(src.sheetHeightMm, 45, 600, 1);
  if (h !== undefined) out.sheetHeightMm = h;
  const sheets = intInRange(src.sheetCount, 1, 25);
  if (sheets !== undefined) out.sheetCount = sheets;
  const creep = numInRange(src.creepPerSheetMm, 0, 5, 2);
  if (creep !== undefined) out.creepPerSheetMm = creep;
  if (typeof src.creepMode === 'string' && VALID_CREEP_MODES.has(src.creepMode as CreepMode)) {
    out.creepMode = src.creepMode as CreepMode;
  }
  if (typeof src.showCropMarks === 'boolean') out.showCropMarks = src.showCropMarks;
  if (typeof src.showFoldLine === 'boolean') out.showFoldLine = src.showFoldLine;
  if (typeof src.showPageNumbers === 'boolean') out.showPageNumbers = src.showPageNumbers;
  if (typeof src.cutLineStyle === 'string' && VALID_CUT_STYLES.has(src.cutLineStyle as CutLineStyle)) {
    out.cutLineStyle = src.cutLineStyle as CutLineStyle;
  }
  const cutW = numInRange(src.cutLineWidthPt, 0.1, 1.5, 2);
  if (cutW !== undefined) out.cutLineWidthPt = cutW;
  const cutG = numInRange(src.cutLineGapPt, 0.3, 10, 2);
  if (cutG !== undefined) out.cutLineGapPt = cutG;
  if (typeof src.cutLinesExtendToMargin === 'boolean') {
    out.cutLinesExtendToMargin = src.cutLinesExtendToMargin;
  }
  const pm = numInRange(src.printerMarginMm, 0, 25, 1);
  if (pm !== undefined) out.printerMarginMm = pm;
  if (typeof src.nupUsePrinterMarginsAsPageMargins === 'boolean') {
    out.nupUsePrinterMarginsAsPageMargins = src.nupUsePrinterMarginsAsPageMargins;
  }
  const gap = numInRange(src.nupGapMm, 0, 15, 1);
  if (gap !== undefined) out.nupGapMm = gap;
  if (typeof src.nupLayoutMode === 'string' && VALID_LAYOUT_MODES.has(src.nupLayoutMode as A4LayoutMode)) {
    out.nupLayoutMode = src.nupLayoutMode as A4LayoutMode;
  }
  const copies = intInRange(src.nupCopies, 1, 100);
  if (copies !== undefined) out.nupCopies = copies;
  if (typeof src.nupAnchor === 'string' && VALID_ANCHORS.has(src.nupAnchor as A4AnchorPosition)) {
    out.nupAnchor = src.nupAnchor as A4AnchorPosition;
  }
  const ax = numInRange(src.nupAnchorOffsetXMm, 0, 250, 1);
  if (ax !== undefined) out.nupAnchorOffsetXMm = ax;
  const ay = numInRange(src.nupAnchorOffsetYMm, 0, 200, 1);
  if (ay !== undefined) out.nupAnchorOffsetYMm = ay;
  if (typeof src.nupCutMode === 'string' && VALID_CUT_MODES.has(src.nupCutMode as A4CutMode)) {
    out.nupCutMode = src.nupCutMode as A4CutMode;
  }
  if (typeof src.nupSharedCutInnerLine === 'boolean') {
    out.nupSharedCutInnerLine = src.nupSharedCutInnerLine;
  }
  if (typeof src.nupSharedCutOuterBleed === 'boolean') {
    out.nupSharedCutOuterBleed = src.nupSharedCutOuterBleed;
  }
  if (
    typeof src.resizeStrategy === 'string' &&
    VALID_RESIZE_STRATEGIES.has(src.resizeStrategy as A4ResizeStrategy)
  ) {
    out.resizeStrategy = src.resizeStrategy as A4ResizeStrategy;
  }
  if (typeof src.footerText === 'string') out.footerText = src.footerText.slice(0, 120);
  if (isValidHexColor(src.paperTint)) out.paperTint = src.paperTint;
  if (typeof src.defaultFont === 'string') {
    const trimmedFont = src.defaultFont.trim().slice(0, 64);
    if (/^[A-Za-z0-9][A-Za-z0-9 -]{0,63}$/.test(trimmedFont)) {
      out.defaultFont = trimmedFont;
    }
  }
  const lh = numInRange(src.defaultLineHeight, 1.0, 3.0, 2);
  if (lh !== undefined) out.defaultLineHeight = lh;
  if (isValidHexColor(src.defaultTextColor)) out.defaultTextColor = src.defaultTextColor;

  return out;
}

export function sanitizeDuplexDefaults(raw: unknown): DuplexDefaults {
  if (!raw || typeof raw !== 'object') return {};
  const src = stripDangerousKeys(raw as Record<string, unknown>);
  const out: DuplexDefaults = {};
  if (src.duplexMethod === 'manual' || src.duplexMethod === 'auto') {
    out.duplexMethod = src.duplexMethod;
  }
  if (src.duplexFlip === 'short-edge' || src.duplexFlip === 'long-edge') {
    out.duplexFlip = src.duplexFlip;
  }
  if (src.duplexPageOrder === 'interleaved' || src.duplexPageOrder === 'fronts-then-backs') {
    out.duplexPageOrder = src.duplexPageOrder;
  }
  if (typeof src.reverseBackOrder === 'boolean') out.reverseBackOrder = src.reverseBackOrder;
  if (typeof src.includeFeedMarks === 'boolean') out.includeFeedMarks = src.includeFeedMarks;
  const dx = numInRange(src.duplexOffsetXMm, -20, 20, 2);
  if (dx !== undefined) out.duplexOffsetXMm = dx;
  const dy = numInRange(src.duplexOffsetYMm, -20, 20, 2);
  if (dy !== undefined) out.duplexOffsetYMm = dy;
  return out;
}

export function sanitizeUserDefaults(raw: unknown): UserDefaultsProfile {
  if (!raw || typeof raw !== 'object') return createEmptyUserDefaults();
  const src = stripDangerousKeys(raw as Record<string, unknown>);
  const global = sanitizeGlobalDefaults(src.global);
  const duplex = sanitizeDuplexDefaults(src.duplex);
  const byFormat: Partial<Record<PaperFormatId, FormatGeometryDefaults>> = {};

  if (src.byFormat && typeof src.byFormat === 'object') {
    const bf = stripDangerousKeys(src.byFormat as Record<string, unknown>);
    for (const fmtId of VALID_FORMAT_IDS) {
      if (bf[fmtId] && typeof bf[fmtId] === 'object') {
        const cleaned = sanitizeFormatGeometry(bf[fmtId]);
        if (Object.keys(cleaned).length > 0) {
          byFormat[fmtId] = cleaned;
        }
      }
    }
  }

  const updatedAtMs =
    typeof src.updatedAtMs === 'number' && Number.isFinite(src.updatedAtMs) && src.updatedAtMs >= 0
      ? Math.round(src.updatedAtMs)
      : 0;

  return {
    version: USER_DEFAULTS_SCHEMA_VERSION,
    global,
    byFormat,
    duplex,
    updatedAtMs,
  };
}

/**
 * Returns the factory baseline settings for a specific format (base factory + format recommendation).
 */
export function getFactorySettingsForFormat(formatId: PaperFormatId): BookletSettings {
  const recommended = getRecommendedSettingsForFormat(formatId);
  return {
    ...FACTORY_BOOKLET_DEFAULTS,
    ...recommended,
    formatId,
  };
}

/**
 * Resolves initial BookletSettings for a newly created project following strict precedence:
 *   1. Developer factory defaults
 *   2. Recommended settings for `formatId`
 *   3. User global defaults (formatId/sheet dims only when caller omits or matches format)
 *   4. User per-format geometry defaults (`byFormat[formatId]`)
 *   5. Explicit custom sheet size (if `formatId === 'custom'` and passed)
 */
export function resolveInitialSettings(
  profile: UserDefaultsProfile | null | undefined,
  formatId?: PaperFormatId,
  customSheetSize?: { widthMm: number; heightMm: number }
): BookletSettings {
  const safeProfile = profile ? sanitizeUserDefaults(profile) : createEmptyUserDefaults();
  const effectiveFormat: PaperFormatId =
    formatId ?? safeProfile.global.formatId ?? FACTORY_BOOKLET_DEFAULTS.formatId;
  const factoryForFmt = getFactorySettingsForFormat(effectiveFormat);

  const globalPatch: GlobalBookletDefaults = { ...safeProfile.global };
  // Never overwrite explicit format dimensions when user picked a different format in the modal.
  if (formatId && safeProfile.global.formatId && formatId !== safeProfile.global.formatId) {
    delete globalPatch.formatId;
    delete globalPatch.sheetWidthMm;
    delete globalPatch.sheetHeightMm;
  } else if (formatId && formatId !== 'custom') {
    delete globalPatch.sheetWidthMm;
    delete globalPatch.sheetHeightMm;
  }

  const formatPatch = safeProfile.byFormat[effectiveFormat] ?? {};

  const merged: BookletSettings = {
    ...factoryForFmt,
    ...globalPatch,
    ...formatPatch,
    formatId: effectiveFormat,
    cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
  };

  if (effectiveFormat === 'custom' && customSheetSize) {
    merged.sheetWidthMm = Number(clampNumber(customSheetSize.widthMm, 45, 600).toFixed(1));
    merged.sheetHeightMm = Number(clampNumber(customSheetSize.heightMm, 45, 600).toFixed(1));
  }

  // Keep nupStripMode synchronized with nupLayoutMode for backward compatibility.
  if (merged.nupLayoutMode !== undefined) {
    merged.nupStripMode = merged.nupLayoutMode === 'strip';
  }

  return merged;
}

export function resolveDuplexDefaults(
  profile: UserDefaultsProfile | null | undefined
): StoredDuplexPrefs {
  if (!profile) return { ...FACTORY_DUPLEX_DEFAULTS };
  return {
    ...FACTORY_DUPLEX_DEFAULTS,
    ...sanitizeDuplexDefaults(profile.duplex),
  };
}

export function pinGlobalSetting(
  profile: UserDefaultsProfile,
  patch: GlobalBookletDefaults
): UserDefaultsProfile {
  const cleaned = sanitizeGlobalDefaults(patch);
  return {
    ...profile,
    version: USER_DEFAULTS_SCHEMA_VERSION,
    global: { ...profile.global, ...cleaned },
    updatedAtMs: Date.now(),
  };
}

export function resetGlobalKeys(
  profile: UserDefaultsProfile,
  keys: readonly GlobalDefaultKey[]
): UserDefaultsProfile {
  const nextGlobal: GlobalBookletDefaults = { ...profile.global };
  for (const key of keys) {
    delete nextGlobal[key];
  }
  return {
    ...profile,
    version: USER_DEFAULTS_SCHEMA_VERSION,
    global: nextGlobal,
    updatedAtMs: Date.now(),
  };
}

export function pinFormatSetting(
  profile: UserDefaultsProfile,
  formatId: PaperFormatId,
  patch: FormatGeometryDefaults
): UserDefaultsProfile {
  const cleaned = sanitizeFormatGeometry(patch);
  const currentFmt = profile.byFormat[formatId] ?? {};
  const merged = { ...currentFmt, ...cleaned };
  const nextByFormat = { ...profile.byFormat };
  if (Object.keys(merged).length > 0) {
    nextByFormat[formatId] = merged;
  }
  return {
    ...profile,
    version: USER_DEFAULTS_SCHEMA_VERSION,
    byFormat: nextByFormat,
    updatedAtMs: Date.now(),
  };
}

export function resetFormatKeys(
  profile: UserDefaultsProfile,
  formatId: PaperFormatId,
  keys: readonly FormatScopedKey[]
): UserDefaultsProfile {
  const currentFmt = profile.byFormat[formatId];
  if (!currentFmt) return profile;
  const nextFmt: FormatGeometryDefaults = { ...currentFmt };
  for (const key of keys) {
    delete nextFmt[key];
  }
  const nextByFormat = { ...profile.byFormat };
  if (Object.keys(nextFmt).length === 0) {
    delete nextByFormat[formatId];
  } else {
    nextByFormat[formatId] = nextFmt;
  }
  return {
    ...profile,
    version: USER_DEFAULTS_SCHEMA_VERSION,
    byFormat: nextByFormat,
    updatedAtMs: Date.now(),
  };
}

export function pinDuplexSetting(
  profile: UserDefaultsProfile,
  patch: DuplexDefaults
): UserDefaultsProfile {
  const cleaned = sanitizeDuplexDefaults(patch);
  return {
    ...profile,
    version: USER_DEFAULTS_SCHEMA_VERSION,
    duplex: { ...profile.duplex, ...cleaned },
    updatedAtMs: Date.now(),
  };
}

export function resetDuplexKeys(
  profile: UserDefaultsProfile,
  keys: readonly (keyof StoredDuplexPrefs)[]
): UserDefaultsProfile {
  const nextDuplex: DuplexDefaults = { ...profile.duplex };
  for (const key of keys) {
    delete nextDuplex[key];
  }
  return {
    ...profile,
    version: USER_DEFAULTS_SCHEMA_VERSION,
    duplex: nextDuplex,
    updatedAtMs: Date.now(),
  };
}

/**
 * Captures the current project's reusable settings as the user's defaults
 * (global settings + geometry scoped to `settings.formatId` + optional duplex prefs).
 */
export function captureProjectAsUserDefaults(
  profile: UserDefaultsProfile,
  settings: BookletSettings,
  duplex?: Partial<StoredDuplexPrefs>
): UserDefaultsProfile {
  const globalPatch: GlobalBookletDefaults = {
    formatId: settings.formatId,
    ...(settings.formatId === 'custom'
      ? { sheetWidthMm: settings.sheetWidthMm, sheetHeightMm: settings.sheetHeightMm }
      : {}),
    sheetCount: settings.sheetCount,
    creepPerSheetMm: settings.creepPerSheetMm,
    creepMode: settings.creepMode ?? FACTORY_BOOKLET_DEFAULTS.creepMode,
    showCropMarks: settings.showCropMarks,
    showFoldLine: settings.showFoldLine,
    showPageNumbers: settings.showPageNumbers,
    cutLineStyle: settings.cutLineStyle ?? FACTORY_BOOKLET_DEFAULTS.cutLineStyle,
    cutLineWidthPt: settings.cutLineWidthPt ?? FACTORY_BOOKLET_DEFAULTS.cutLineWidthPt,
    cutLineGapPt: settings.cutLineGapPt ?? FACTORY_BOOKLET_DEFAULTS.cutLineGapPt,
    cutLinesExtendToMargin:
      settings.cutLinesExtendToMargin ?? FACTORY_BOOKLET_DEFAULTS.cutLinesExtendToMargin,
    printerMarginMm: settings.printerMarginMm ?? FACTORY_BOOKLET_DEFAULTS.printerMarginMm,
    nupUsePrinterMarginsAsPageMargins:
      settings.nupUsePrinterMarginsAsPageMargins ??
      FACTORY_BOOKLET_DEFAULTS.nupUsePrinterMarginsAsPageMargins,
    nupGapMm: settings.nupGapMm ?? FACTORY_BOOKLET_DEFAULTS.nupGapMm,
    nupLayoutMode: settings.nupLayoutMode ?? FACTORY_BOOKLET_DEFAULTS.nupLayoutMode,
    nupCopies: settings.nupCopies ?? FACTORY_BOOKLET_DEFAULTS.nupCopies,
    nupAnchor: settings.nupAnchor ?? FACTORY_BOOKLET_DEFAULTS.nupAnchor,
    nupAnchorOffsetXMm:
      settings.nupAnchorOffsetXMm ?? FACTORY_BOOKLET_DEFAULTS.nupAnchorOffsetXMm,
    nupAnchorOffsetYMm:
      settings.nupAnchorOffsetYMm ?? FACTORY_BOOKLET_DEFAULTS.nupAnchorOffsetYMm,
    nupCutMode: settings.nupCutMode ?? FACTORY_BOOKLET_DEFAULTS.nupCutMode,
    nupSharedCutInnerLine:
      settings.nupSharedCutInnerLine ?? FACTORY_BOOKLET_DEFAULTS.nupSharedCutInnerLine,
    nupSharedCutOuterBleed:
      settings.nupSharedCutOuterBleed ?? FACTORY_BOOKLET_DEFAULTS.nupSharedCutOuterBleed,
    resizeStrategy: settings.resizeStrategy ?? FACTORY_BOOKLET_DEFAULTS.resizeStrategy,
    footerText: settings.footerText,
    paperTint: settings.paperTint,
    defaultFont: settings.defaultFont,
    defaultLineHeight: settings.defaultLineHeight,
    defaultTextColor: settings.defaultTextColor,
  };

  const formatPatch: FormatGeometryDefaults = {
    marginTopMm: settings.marginTopMm,
    marginBottomMm: settings.marginBottomMm,
    marginInnerMm: settings.marginInnerMm,
    marginOuterMm: settings.marginOuterMm,
    defaultFontSizePt: settings.defaultFontSizePt,
    bleedMm: settings.bleedMm,
  };

  let next = pinGlobalSetting(profile, globalPatch);
  if (settings.formatId !== 'custom') {
    next = resetGlobalKeys(next, ['sheetWidthMm', 'sheetHeightMm']);
  }
  next = pinFormatSetting(next, settings.formatId, formatPatch);
  if (duplex) {
    next = pinDuplexSetting(next, duplex);
  }
  return next;
}

export function getLocalUserDefaultsKey(uid: string | null | undefined): string {
  const safeId = uid && /^[a-zA-Z0-9_-]{1,128}$/.test(uid) ? uid : 'local';
  return `${USER_DEFAULTS_STORAGE_PREFIX}${safeId}`;
}

export function loadLocalUserDefaults(uid: string | null | undefined): UserDefaultsProfile {
  try {
    if (typeof localStorage === 'undefined') return createEmptyUserDefaults();
    const raw = localStorage.getItem(getLocalUserDefaultsKey(uid));
    if (raw) {
      return sanitizeUserDefaults(JSON.parse(raw));
    }
    // One-time graceful migration from legacy localStorage keys on first read
    const migrated = createEmptyUserDefaults();
    let changed = false;

    const legacyCut = getActiveDefaultCutLinePreset();
    if (legacyCut) {
      if (legacyCut.style !== FACTORY_BOOKLET_DEFAULTS.cutLineStyle) {
        migrated.global.cutLineStyle = legacyCut.style;
        changed = true;
      }
      if (!valuesEqual(legacyCut.widthPt, FACTORY_BOOKLET_DEFAULTS.cutLineWidthPt)) {
        migrated.global.cutLineWidthPt = legacyCut.widthPt;
        changed = true;
      }
      if (!valuesEqual(legacyCut.gapPt, FACTORY_BOOKLET_DEFAULTS.cutLineGapPt)) {
        migrated.global.cutLineGapPt = legacyCut.gapPt;
        changed = true;
      }
    }

    const legacyDuplex = sanitizeDuplexDefaults(loadStoredDuplexPrefs());
    for (const [key, val] of Object.entries(legacyDuplex) as [
      keyof StoredDuplexPrefs,
      StoredDuplexPrefs[keyof StoredDuplexPrefs],
    ][]) {
      if (!valuesEqual(val, FACTORY_DUPLEX_DEFAULTS[key])) {
        (migrated.duplex as Record<string, unknown>)[key] = val;
        changed = true;
      }
    }

    if (changed) {
      migrated.updatedAtMs = Date.now();
    }
    return migrated;
  } catch {
    return createEmptyUserDefaults();
  }
}

export function saveLocalUserDefaults(
  uid: string | null | undefined,
  profile: UserDefaultsProfile
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = sanitizeUserDefaults(profile);
    localStorage.setItem(getLocalUserDefaultsKey(uid), JSON.stringify(clean));
    // Keep legacy duplex fallback in sync when explicitly saved
    if (Object.keys(clean.duplex).length > 0) {
      saveStoredDuplexPrefs(resolveDuplexDefaults(clean));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Strips undefined values and empty format maps to satisfy strict Firestore rules.
 */
export function toFirestoreUserDefaultsPayload(profile: UserDefaultsProfile): {
  version: number;
  global: GlobalBookletDefaults;
  byFormat: Partial<Record<PaperFormatId, FormatGeometryDefaults>>;
  duplex: DuplexDefaults;
} {
  const clean = sanitizeUserDefaults(profile);
  const byFormat: Partial<Record<PaperFormatId, FormatGeometryDefaults>> = {};
  for (const fmtId of VALID_FORMAT_IDS) {
    const entry = clean.byFormat[fmtId];
    if (entry && Object.keys(entry).length > 0) {
      byFormat[fmtId] = entry;
    }
  }
  return {
    version: USER_DEFAULTS_SCHEMA_VERSION,
    global: clean.global,
    byFormat,
    duplex: clean.duplex,
  };
}

export function fromFirestoreUserDefaultsPayload(
  raw: unknown,
  updatedAtMs = 0
): UserDefaultsProfile {
  const clean = sanitizeUserDefaults(raw);
  return {
    ...clean,
    updatedAtMs: updatedAtMs || clean.updatedAtMs,
  };
}

export function countUserDefaultOverrides(profile: UserDefaultsProfile | null | undefined): number {
  if (!profile) return 0;
  let count = Object.keys(profile.global).length;
  for (const fmtId of VALID_FORMAT_IDS) {
    const entry = profile.byFormat[fmtId];
    if (entry) count += Object.keys(entry).length;
  }
  count += Object.keys(profile.duplex).length;
  return count;
}

export interface DefaultOverrideListItem {
  id: string;
  section: 'global' | 'format' | 'duplex';
  formatId?: PaperFormatId;
  label: string;
  userValueText: string;
  factoryValueText: string;
  globalKeys?: readonly GlobalDefaultKey[];
  formatKeys?: readonly FormatScopedKey[];
  duplexKeys?: readonly (keyof StoredDuplexPrefs)[];
}

function getFormatShortLabel(formatId: PaperFormatId): string {
  return PAPER_FORMATS.find((f) => f.id === formatId)?.shortLabel ?? formatId;
}

const CUT_STYLE_LABELS: Record<CutLineStyle, string> = {
  dotted: 'Точки',
  dashed: 'Пунктир',
  'dash-dot': 'Штрихпунктир',
  solid: 'Сплошная',
  'corner-ticks': 'Только углы',
  none: 'Нет',
};

const LAYOUT_MODE_LABELS: Record<A4LayoutMode, string> = {
  'repeat-columns': 'Копии в столбец',
  strip: '1 ряд встык',
  grid: 'Сетка',
};

const ANCHOR_LABELS: Record<A4AnchorPosition, string> = {
  center: 'По центру',
  'top-left': 'Верх-лево',
  'top-right': 'Верх-право',
  'bottom-left': 'Низ-лево',
  'bottom-right': 'Низ-право',
};

const GLOBAL_KEY_META: Record<
  GlobalDefaultKey,
  { label: string; format: (v: unknown) => string }
> = {
  formatId: {
    label: 'Формат страницы',
    format: (v) => getFormatShortLabel(v as PaperFormatId),
  },
  sheetWidthMm: { label: 'Своя ширина листа', format: (v) => `${v} мм` },
  sheetHeightMm: { label: 'Своя высота листа', format: (v) => `${v} мм` },
  sheetCount: { label: 'Объём (согнутых листов)', format: (v) => `${v} лист.` },
  creepPerSheetMm: { label: 'Припуск на сгиб / лист', format: (v) => `${v} мм` },
  creepMode: {
    label: 'Модель компенсации сгиба',
    format: (v) => (v === 'trim-width' ? 'Модель 2 (уже внутри)' : 'Модель 1 (сдвиг)'),
  },
  showCropMarks: { label: 'Метки реза', format: (v) => (v ? 'Вкл' : 'Выкл') },
  showFoldLine: { label: 'Линия сгиба', format: (v) => (v ? 'Вкл' : 'Выкл') },
  showPageNumbers: { label: 'Нумерация страниц', format: (v) => (v ? 'Вкл' : 'Выкл') },
  cutLineStyle: {
    label: 'Стиль линий реза',
    format: (v) => CUT_STYLE_LABELS[v as CutLineStyle] ?? String(v),
  },
  cutLineWidthPt: { label: 'Толщина линий реза', format: (v) => `${v} pt` },
  cutLineGapPt: { label: 'Шаг линий реза', format: (v) => `${v} pt` },
  cutLinesExtendToMargin: {
    label: 'Направляющие до полей печати',
    format: (v) => (v ? 'Вкл' : 'Выкл'),
  },
  printerMarginMm: { label: 'Поля принтера (A4)', format: (v) => `${v} мм` },
  nupUsePrinterMarginsAsPageMargins: {
    label: 'Край A4 = рез',
    format: (v) => (v ? 'Вкл' : 'Выкл'),
  },
  nupGapMm: { label: 'Зазор между разворотами', format: (v) => `${v} мм` },
  nupLayoutMode: {
    label: 'Режим раскладки на A4',
    format: (v) => LAYOUT_MODE_LABELS[v as A4LayoutMode] ?? String(v),
  },
  nupCopies: { label: 'Тираж в столбец', format: (v) => `${v} экз.` },
  nupAnchor: {
    label: 'Позиция блока на A4',
    format: (v) => ANCHOR_LABELS[v as A4AnchorPosition] ?? String(v),
  },
  nupAnchorOffsetXMm: { label: 'Отступ якоря X', format: (v) => `${v} мм` },
  nupAnchorOffsetYMm: { label: 'Отступ якоря Y', format: (v) => `${v} мм` },
  nupCutMode: {
    label: 'Режим резки стыков',
    format: (v) => (v === 'shared-cut' ? 'Один рез (встык)' : 'С вылетом'),
  },
  nupSharedCutInnerLine: {
    label: 'Линия по внутренним швам',
    format: (v) => (v ? 'Вкл' : 'Выкл'),
  },
  nupSharedCutOuterBleed: {
    label: 'Вылет по внешнему периметру',
    format: (v) => (v ? 'Вкл' : 'Выкл'),
  },
  resizeStrategy: {
    label: 'Стратегия изменения размера',
    format: (v) => (v === 'pad-margins' ? 'Добавление полей' : 'Перевёрстка'),
  },
  footerText: {
    label: 'Нижний колонтитул',
    format: (v) => (typeof v === 'string' && v.trim() ? `«${v}»` : 'пусто'),
  },
  paperTint: { label: 'Оттенок бумаги', format: (v) => String(v) },
  defaultFont: { label: 'Основной шрифт', format: (v) => String(v) },
  defaultLineHeight: { label: 'Интерлиньяж', format: (v) => String(v) },
  defaultTextColor: { label: 'Цвет текста', format: (v) => String(v) },
};

const FORMAT_KEY_META: Record<
  FormatScopedKey,
  { label: string; format: (v: number) => string }
> = {
  marginTopMm: { label: 'Верхнее поле', format: (v) => `${v} мм` },
  marginBottomMm: { label: 'Нижнее поле', format: (v) => `${v} мм` },
  marginInnerMm: { label: 'Поле у корешка', format: (v) => `${v} мм` },
  marginOuterMm: { label: 'Внешнее поле', format: (v) => `${v} мм` },
  defaultFontSizePt: { label: 'Базовый кегль', format: (v) => `${v} pt` },
  bleedMm: { label: 'Вылет под обрез', format: (v) => `${v} мм` },
};

const DUPLEX_KEY_META: Record<
  keyof StoredDuplexPrefs,
  { label: string; format: (v: unknown) => string }
> = {
  duplexMethod: {
    label: 'Способ дуплекса',
    format: (v) => (v === 'auto' ? 'Автодуплекс' : 'Ручной переворот'),
  },
  duplexFlip: {
    label: 'Ось переворота',
    format: (v) => (v === 'long-edge' ? 'По длинному краю' : 'По короткому краю'),
  },
  duplexPageOrder: {
    label: 'Порядок страниц',
    format: (v) => (v === 'interleaved' ? 'По листам (Л1, О1…)' : 'Все лица → обороты'),
  },
  reverseBackOrder: {
    label: 'Обратный порядок оборотов',
    format: (v) => (v ? 'Вкл' : 'Выкл'),
  },
  includeFeedMarks: { label: 'Метки подачи', format: (v) => (v ? 'Вкл' : 'Выкл') },
  duplexOffsetXMm: { label: 'Калибровка оборота X', format: (v) => `${v} мм` },
  duplexOffsetYMm: { label: 'Калибровка оборота Y', format: (v) => `${v} мм` },
};

export function listUserDefaultOverrides(
  profile: UserDefaultsProfile | null | undefined
): DefaultOverrideListItem[] {
  if (!profile) return [];
  const items: DefaultOverrideListItem[] = [];

  for (const key of GLOBAL_DEFAULT_KEYS) {
    const val = profile.global[key];
    if (val === undefined) continue;
    const meta = GLOBAL_KEY_META[key];
    items.push({
      id: `global:${key}`,
      section: 'global',
      label: meta.label,
      userValueText: meta.format(val),
      factoryValueText: meta.format(FACTORY_BOOKLET_DEFAULTS[key]),
      globalKeys: [key],
    });
  }

  for (const fmtId of VALID_FORMAT_IDS) {
    const entry = profile.byFormat[fmtId];
    if (!entry) continue;
    const fmtFactory = getFactorySettingsForFormat(fmtId);
    const fmtLabel = getFormatShortLabel(fmtId);
    for (const key of FORMAT_SCOPED_KEYS) {
      const val = entry[key];
      if (val === undefined) continue;
      const meta = FORMAT_KEY_META[key];
      items.push({
        id: `format:${fmtId}:${key}`,
        section: 'format',
        formatId: fmtId,
        label: `${fmtLabel} · ${meta.label}`,
        userValueText: meta.format(val),
        factoryValueText: meta.format(fmtFactory[key]),
        formatKeys: [key],
      });
    }
  }

  for (const key of Object.keys(DUPLEX_KEY_META) as (keyof StoredDuplexPrefs)[]) {
    const val = profile.duplex[key];
    if (val === undefined) continue;
    const meta = DUPLEX_KEY_META[key];
    items.push({
      id: `duplex:${key}`,
      section: 'duplex',
      label: meta.label,
      userValueText: meta.format(val),
      factoryValueText: meta.format(FACTORY_DUPLEX_DEFAULTS[key]),
      duplexKeys: [key],
    });
  }

  return items;
}

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) < 1e-4;
  }
  if (typeof a === 'string' && typeof b === 'string') {
    return a.toLowerCase() === b.toLowerCase();
  }
  return false;
}
