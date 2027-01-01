export type CloudCreationMode = 'allowlist' | 'open';

export interface AllowedCreatorEntry {
  email: string;
  enabled: boolean;
  note: string;
  addedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type CloudAccessReason =
  | 'unconfigured'
  | 'signed-out'
  | 'guest'
  | 'loading'
  | 'admin'
  | 'open-mode'
  | 'allowlisted'
  | 'restricted';

export interface CloudAccessStatus {
  loaded: boolean;
  isAdmin: boolean;
  creationMode: CloudCreationMode;
  isAllowlisted: boolean;
  canCreateProjects: boolean;
  reason: CloudAccessReason;
  checkError?: boolean;
}

export const INITIAL_CLOUD_ACCESS_STATUS: CloudAccessStatus = {
  loaded: false,
  isAdmin: false,
  creationMode: 'allowlist',
  isAllowlisted: false,
  canCreateProjects: false,
  reason: 'loading',
};

export function normalizeCreatorEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidCreatorEmail(raw: string): boolean {
  const email = normalizeCreatorEmail(raw);
  if (email.length < 5 || email.length > 160) return false;
  return /^[^/\s@]+@[^/\s@]+\.[^/\s@]+$/.test(email);
}

const COMMON_EMAIL_DOMAIN_TYPOS: Readonly<Record<string, string>> = {
  'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmail.ru': 'gmail.com',
  'googlemail.co': 'googlemail.com',
  'yandex.r': 'yandex.ru',
  'yandex.con': 'yandex.ru',
  'mail.r': 'mail.ru',
  'bk.r': 'bk.ru',
  'inbox.r': 'inbox.ru',
  'list.r': 'list.ru',
  'outlook.co': 'outlook.com',
  'hotmail.co': 'hotmail.com',
  'icloud.co': 'icloud.com',
  'yahoo.co': 'yahoo.com',
};

/**
 * Returns a suggested corrected email if the domain matches a common typo (e.g. `@gmail.co` → `@gmail.com`).
 */
export function detectEmailDomainTypo(raw: string): string | null {
  const normalized = normalizeCreatorEmail(raw);
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === normalized.length - 1) return null;
  const local = normalized.slice(0, atIdx);
  const domain = normalized.slice(atIdx + 1);
  const suggestedDomain = COMMON_EMAIL_DOMAIN_TYPOS[domain];
  if (!suggestedDomain) return null;
  return `${local}@${suggestedDomain}`;
}

export function computeCloudAccessStatus(input: {
  isCloudConfigured: boolean;
  isSignedIn: boolean;
  isAnonymous: boolean;
  isEmailVerified: boolean;
  loaded: boolean;
  isAdmin: boolean;
  creationMode: CloudCreationMode;
  isAllowlisted: boolean;
  checkError?: boolean;
}): CloudAccessStatus {
  if (!input.isCloudConfigured) {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: false,
      canCreateProjects: false,
      reason: 'unconfigured',
    };
  }
  if (!input.isSignedIn) {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: false,
      canCreateProjects: false,
      reason: 'signed-out',
    };
  }
  if (input.isAnonymous || !input.isEmailVerified) {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: input.creationMode,
      isAllowlisted: false,
      canCreateProjects: false,
      reason: 'guest',
    };
  }
  if (!input.loaded) {
    return { ...INITIAL_CLOUD_ACCESS_STATUS };
  }
  if (input.isAdmin) {
    return {
      loaded: true,
      isAdmin: true,
      creationMode: input.creationMode,
      isAllowlisted: input.isAllowlisted,
      canCreateProjects: true,
      reason: 'admin',
    };
  }
  if (input.creationMode === 'open') {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: 'open',
      isAllowlisted: input.isAllowlisted,
      canCreateProjects: true,
      reason: 'open-mode',
    };
  }
  if (input.isAllowlisted) {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: true,
      canCreateProjects: true,
      reason: 'allowlisted',
    };
  }
  return {
    loaded: true,
    isAdmin: false,
    creationMode: 'allowlist',
    isAllowlisted: false,
    canCreateProjects: false,
    reason: 'restricted',
    ...(input.checkError ? { checkError: true } : {}),
  };
}

const PROJECT_REQUIRED_KEYS = [
  'id',
  'title',
  'subtitle',
  'author',
  'ownerId',
  'ownerName',
  'shareCode',
  'isShared',
  'settings',
  'updatedBy',
  'createdAt',
  'updatedAt',
] as const;

const SETTINGS_REQUIRED_KEYS = [
  'formatId',
  'sheetWidthMm',
  'sheetHeightMm',
  'sheetCount',
  'marginTopMm',
  'marginBottomMm',
  'marginInnerMm',
  'marginOuterMm',
  'creepPerSheetMm',
  'bleedMm',
  'showCropMarks',
  'showFoldLine',
  'showPageNumbers',
  'headerText',
  'footerText',
  'paperTint',
  'defaultFont',
  'defaultFontSizePt',
  'defaultLineHeight',
  'defaultTextColor',
] as const;

const SETTINGS_ALLOWED_KEYS = new Set<string>([
  ...SETTINGS_REQUIRED_KEYS,
  'creepMode',
  'cutLineStyle',
  'cutLineWidthPt',
  'cutLineGapPt',
  'cutLineStyleVersion',
  'cutLinesExtendToMargin',
  'printerMarginMm',
  'nupUsePrinterMarginsAsPageMargins',
  'nupGapMm',
  'nupStripMode',
  'nupLayoutMode',
  'nupCopies',
  'nupAnchor',
  'nupAnchorOffsetXMm',
  'nupAnchorOffsetYMm',
  'nupCutMode',
  'nupSharedCutInnerLine',
  'nupSharedCutOuterBleed',
  'resizeStrategy',
  'headingFont',
  'signatureSizePages',
]);

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_SHARE_CODE_RE = /^[A-Z0-9]{6,16}$/;
const VALID_HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function isNumInRange(v: unknown, min: number, max: number): boolean {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function isIntInRange(v: unknown, min: number, max: number): boolean {
  return isNumInRange(v, min, max) && Number.isInteger(v);
}

function isEnumValue(v: unknown, allowed: readonly string[]): boolean {
  return typeof v === 'string' && allowed.includes(v);
}

/**
 * Pure mirror of `isValidProject()` / `isValidSettings()` in `firestore.rules`.
 * Returns the exact violating field name and reason (never raw PII or secrets), or `null` when valid.
 */
export function findProjectRuleViolation(
  data: Record<string, unknown>,
  expectedUid?: string
): string | null {
  const allowedTop = new Set<string>(PROJECT_REQUIRED_KEYS);
  for (const key of PROJECT_REQUIRED_KEYS) {
    if (!(key in data)) return `отсутствует поле ${key}`;
  }
  for (const key of Object.keys(data)) {
    if (!allowedTop.has(key)) return `лишнее поле ${key}`;
  }

  if (typeof data.id !== 'string' || !VALID_ID_RE.test(data.id)) return 'id';
  if (typeof data.title !== 'string' || data.title.length < 1 || data.title.length > 120) return 'title (1..120)';
  if (typeof data.subtitle !== 'string' || data.subtitle.length > 180) return 'subtitle (<=180)';
  if (typeof data.author !== 'string' || data.author.length > 100) return 'author (<=100)';
  if (typeof data.ownerId !== 'string' || !VALID_ID_RE.test(data.ownerId)) return 'ownerId';
  if (expectedUid && data.ownerId !== expectedUid) return 'ownerId != uid';
  if (typeof data.ownerName !== 'string' || data.ownerName.length > 80) return 'ownerName (<=80)';
  if (typeof data.shareCode !== 'string' || !VALID_SHARE_CODE_RE.test(data.shareCode)) return 'shareCode (6..16 A-Z0-9)';
  if (typeof data.isShared !== 'boolean') return 'isShared';
  if (typeof data.updatedBy !== 'string' || !VALID_ID_RE.test(data.updatedBy)) return 'updatedBy';
  if (expectedUid && data.updatedBy !== expectedUid) return 'updatedBy != uid';

  const s = data.settings;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return 'settings (не объект)';
  const settings = s as Record<string, unknown>;

  for (const key of SETTINGS_REQUIRED_KEYS) {
    if (!(key in settings)) return `отсутствует settings.${key}`;
  }
  for (const key of Object.keys(settings)) {
    if (!SETTINGS_ALLOWED_KEYS.has(key)) return `лишнее поле settings.${key}`;
  }

  if (typeof settings.formatId !== 'string' || settings.formatId.length < 1 || settings.formatId.length > 32) {
    return 'settings.formatId (1..32)';
  }
  if (!isNumInRange(settings.sheetWidthMm, 45, 600)) return 'settings.sheetWidthMm (45..600)';
  if (!isNumInRange(settings.sheetHeightMm, 45, 600)) return 'settings.sheetHeightMm (45..600)';
  if (!isIntInRange(settings.sheetCount, 1, 25)) return 'settings.sheetCount (целое 1..25)';
  if (!isNumInRange(settings.marginTopMm, 0, 60)) return 'settings.marginTopMm (0..60)';
  if (!isNumInRange(settings.marginBottomMm, 0, 60)) return 'settings.marginBottomMm (0..60)';
  if (!isNumInRange(settings.marginInnerMm, 0, 60)) return 'settings.marginInnerMm (0..60)';
  if (!isNumInRange(settings.marginOuterMm, 0, 60)) return 'settings.marginOuterMm (0..60)';
  if (!isNumInRange(settings.creepPerSheetMm, 0, 5)) return 'settings.creepPerSheetMm (0..5)';
  if ('creepMode' in settings && !isEnumValue(settings.creepMode, ['shift-content', 'trim-width'])) {
    return 'settings.creepMode';
  }
  if (!isNumInRange(settings.bleedMm, 0, 15)) return 'settings.bleedMm (0..15)';
  if (typeof settings.showCropMarks !== 'boolean') return 'settings.showCropMarks';
  if (typeof settings.showFoldLine !== 'boolean') return 'settings.showFoldLine';
  if (typeof settings.showPageNumbers !== 'boolean') return 'settings.showPageNumbers';
  if (
    'cutLineStyle' in settings &&
    !isEnumValue(settings.cutLineStyle, ['dotted', 'dashed', 'dash-dot', 'solid', 'corner-ticks', 'none'])
  ) {
    return 'settings.cutLineStyle';
  }
  if ('cutLineWidthPt' in settings && !isNumInRange(settings.cutLineWidthPt, 0.1, 1.5)) {
    return 'settings.cutLineWidthPt (0.1..1.5)';
  }
  if ('cutLineGapPt' in settings && !isNumInRange(settings.cutLineGapPt, 0.3, 10)) {
    return 'settings.cutLineGapPt (0.3..10)';
  }
  if ('cutLineStyleVersion' in settings && !isIntInRange(settings.cutLineStyleVersion, 1, 10)) {
    return 'settings.cutLineStyleVersion (целое 1..10)';
  }
  if ('cutLinesExtendToMargin' in settings && typeof settings.cutLinesExtendToMargin !== 'boolean') {
    return 'settings.cutLinesExtendToMargin';
  }
  if ('printerMarginMm' in settings && !isNumInRange(settings.printerMarginMm, 0, 25)) {
    return 'settings.printerMarginMm (0..25)';
  }
  if (
    'nupUsePrinterMarginsAsPageMargins' in settings &&
    typeof settings.nupUsePrinterMarginsAsPageMargins !== 'boolean'
  ) {
    return 'settings.nupUsePrinterMarginsAsPageMargins';
  }
  if ('nupGapMm' in settings && !isNumInRange(settings.nupGapMm, 0, 15)) {
    return 'settings.nupGapMm (0..15)';
  }
  if ('nupStripMode' in settings && typeof settings.nupStripMode !== 'boolean') {
    return 'settings.nupStripMode';
  }
  if (
    'nupLayoutMode' in settings &&
    !isEnumValue(settings.nupLayoutMode, ['repeat-columns', 'strip', 'grid'])
  ) {
    return 'settings.nupLayoutMode';
  }
  if ('nupCopies' in settings && !isIntInRange(settings.nupCopies, 1, 100)) {
    return 'settings.nupCopies (целое 1..100)';
  }
  if (
    'nupAnchor' in settings &&
    !isEnumValue(settings.nupAnchor, ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'])
  ) {
    return 'settings.nupAnchor';
  }
  if ('nupAnchorOffsetXMm' in settings && !isNumInRange(settings.nupAnchorOffsetXMm, 0, 250)) {
    return 'settings.nupAnchorOffsetXMm (0..250)';
  }
  if ('nupAnchorOffsetYMm' in settings && !isNumInRange(settings.nupAnchorOffsetYMm, 0, 200)) {
    return 'settings.nupAnchorOffsetYMm (0..200)';
  }
  if ('nupCutMode' in settings && !isEnumValue(settings.nupCutMode, ['shared-cut', 'with-bleed'])) {
    return 'settings.nupCutMode';
  }
  if ('nupSharedCutInnerLine' in settings && typeof settings.nupSharedCutInnerLine !== 'boolean') {
    return 'settings.nupSharedCutInnerLine';
  }
  if ('nupSharedCutOuterBleed' in settings && typeof settings.nupSharedCutOuterBleed !== 'boolean') {
    return 'settings.nupSharedCutOuterBleed';
  }
  if ('resizeStrategy' in settings && !isEnumValue(settings.resizeStrategy, ['pad-margins', 'reflow'])) {
    return 'settings.resizeStrategy';
  }
  if (typeof settings.headerText !== 'string' || settings.headerText.length > 120) {
    return 'settings.headerText (<=120)';
  }
  if (typeof settings.footerText !== 'string' || settings.footerText.length > 120) {
    return 'settings.footerText (<=120)';
  }
  if (
    typeof settings.paperTint !== 'string' ||
    settings.paperTint.length < 4 ||
    settings.paperTint.length > 16 ||
    !VALID_HEX_COLOR_RE.test(settings.paperTint)
  ) {
    return 'settings.paperTint (#hex)';
  }
  if (
    typeof settings.defaultFont !== 'string' ||
    settings.defaultFont.length < 1 ||
    settings.defaultFont.length > 64
  ) {
    return 'settings.defaultFont (1..64)';
  }
  if (!isNumInRange(settings.defaultFontSizePt, 3.5, 36)) {
    return 'settings.defaultFontSizePt (3.5..36)';
  }
  if (!isNumInRange(settings.defaultLineHeight, 1.0, 3.0)) {
    return 'settings.defaultLineHeight (1.0..3.0)';
  }
  if (
    typeof settings.defaultTextColor !== 'string' ||
    settings.defaultTextColor.length < 4 ||
    settings.defaultTextColor.length > 16 ||
    !VALID_HEX_COLOR_RE.test(settings.defaultTextColor)
  ) {
    return 'settings.defaultTextColor (#hex)';
  }

  return null;
}

/**
 * Produces a compact, strictly PII-free summary of a project document payload
 * (types, lengths, enums, and integer checks only — never title, author, email, UID, or shareCode)
 * to diagnose opaque Firestore Enterprise Edition `permission-denied` rejections.
 */
export function summarizeProjectDocForRuleDebug(
  data: Record<string, unknown>,
  tokenMeta?: {
    emailVerified?: boolean;
    hasEmail?: boolean;
    provider?: string;
    existing?: 'true' | 'false' | 'denied' | 'err';
    sameOwner?: boolean;
    adminDoc?: 'true' | 'false' | 'denied' | 'err';
    sameCurUid?: boolean;
    tokenMatchesUid?: boolean;
    expInSec?: number;
    errCode?: string;
    standalone?: boolean;
    sdkVersion?: string;
  }
): string {
  const parts: string[] = [];
  if (tokenMeta) {
    if (tokenMeta.emailVerified !== undefined) parts.push(`tv=${tokenMeta.emailVerified}`);
    if (tokenMeta.hasEmail !== undefined) parts.push(`em=${tokenMeta.hasEmail}`);
    if (tokenMeta.provider) parts.push(`pr=${tokenMeta.provider}`);
    if (tokenMeta.existing) parts.push(`ex=${tokenMeta.existing}`);
    if (tokenMeta.sameOwner !== undefined) parts.push(`own=${tokenMeta.sameOwner}`);
    if (tokenMeta.adminDoc) parts.push(`adm=${tokenMeta.adminDoc}`);
    if (tokenMeta.sameCurUid !== undefined) parts.push(`cur=${tokenMeta.sameCurUid}`);
    if (tokenMeta.tokenMatchesUid !== undefined) parts.push(`tuid=${tokenMeta.tokenMatchesUid}`);
    if (tokenMeta.expInSec !== undefined) parts.push(`exp=${tokenMeta.expInSec}`);
    if (tokenMeta.errCode) parts.push(`code=${tokenMeta.errCode}`);
    if (tokenMeta.standalone !== undefined) parts.push(`sa=${tokenMeta.standalone}`);
    if (tokenMeta.sdkVersion) parts.push(`sdk=${tokenMeta.sdkVersion}`);
  }
  const s = (data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
    ? data.settings
    : {}) as Record<string, unknown>;

  parts.push(`k=${Object.keys(data).length}`);
  parts.push(`sk=${Object.keys(s).length}`);
  parts.push(`id=${typeof data.id === 'string' ? VALID_ID_RE.test(data.id) : false}`);
  parts.push(`tl=${typeof data.title === 'string' ? data.title.length : 'X'}`);
  parts.push(`sl=${typeof data.subtitle === 'string' ? data.subtitle.length : 'X'}`);
  parts.push(`al=${typeof data.author === 'string' ? data.author.length : 'X'}`);
  parts.push(`ol=${typeof data.ownerName === 'string' ? data.ownerName.length : 'X'}`);
  parts.push(`cl=${typeof data.shareCode === 'string' ? `${data.shareCode.length}:${VALID_SHARE_CODE_RE.test(data.shareCode)}` : 'X'}`);
  parts.push(`sh=${typeof data.isShared}`);
  parts.push(`fmt=${String(s.formatId ?? 'X')}`);
  const intFlag = (v: unknown) =>
    typeof v === 'number' ? `${v}${Number.isInteger(v) ? 'i' : 'f'}` : 'X';
  const numVal = (v: unknown) => (typeof v === 'number' ? String(v) : typeof v);
  parts.push(`sc=${intFlag(s.sheetCount)}`);
  if ('cutLineStyleVersion' in s) parts.push(`ver=${intFlag(s.cutLineStyleVersion)}`);
  if ('nupCopies' in s) parts.push(`cop=${intFlag(s.nupCopies)}`);
  parts.push(`sw=${numVal(s.sheetWidthMm)}x${numVal(s.sheetHeightMm)}`);
  parts.push(
    `m=${numVal(s.marginTopMm)}/${numVal(s.marginBottomMm)}/${numVal(s.marginInnerMm)}/${numVal(s.marginOuterMm)}`
  );
  parts.push(`cr=${numVal(s.creepPerSheetMm)}`);
  parts.push(`bl=${numVal(s.bleedMm)}`);
  if ('cutLineWidthPt' in s) parts.push(`cw=${numVal(s.cutLineWidthPt)}`);
  if ('cutLineGapPt' in s) parts.push(`cg=${numVal(s.cutLineGapPt)}`);
  if ('printerMarginMm' in s) parts.push(`pm=${numVal(s.printerMarginMm)}`);
  if ('nupGapMm' in s) parts.push(`ng=${numVal(s.nupGapMm)}`);
  if ('nupAnchorOffsetXMm' in s || 'nupAnchorOffsetYMm' in s) {
    parts.push(`ao=${numVal(s.nupAnchorOffsetXMm)}/${numVal(s.nupAnchorOffsetYMm)}`);
  }
  parts.push(`hl=${typeof s.headerText === 'string' ? s.headerText.length : 'X'}`);
  parts.push(`fll=${typeof s.footerText === 'string' ? s.footerText.length : 'X'}`);
  parts.push(`fl=${typeof s.defaultFont === 'string' ? s.defaultFont.length : 'X'}`);
  parts.push(`fs=${numVal(s.defaultFontSizePt)}`);
  parts.push(`lh=${numVal(s.defaultLineHeight)}`);
  parts.push(`pt=${typeof s.paperTint === 'string' ? VALID_HEX_COLOR_RE.test(s.paperTint) : false}`);
  parts.push(`tc=${typeof s.defaultTextColor === 'string' ? VALID_HEX_COLOR_RE.test(s.defaultTextColor) : false}`);
  if ('creepMode' in s) parts.push(`cm=${String(s.creepMode)}`);
  if ('cutLineStyle' in s) parts.push(`cs=${String(s.cutLineStyle)}`);
  if ('nupLayoutMode' in s) parts.push(`lm=${String(s.nupLayoutMode)}`);
  if ('nupAnchor' in s) parts.push(`an=${String(s.nupAnchor)}`);
  if ('nupCutMode' in s) parts.push(`ct=${String(s.nupCutMode)}`);
  if ('resizeStrategy' in s) parts.push(`rs=${String(s.resizeStrategy)}`);
  const boolFlags = [
    s.showCropMarks,
    s.showFoldLine,
    s.showPageNumbers,
    s.cutLinesExtendToMargin,
    s.nupUsePrinterMarginsAsPageMargins,
    s.nupStripMode,
    s.nupSharedCutInnerLine,
    s.nupSharedCutOuterBleed,
  ]
    .map((v) => (v === undefined ? '-' : typeof v === 'boolean' ? (v ? '1' : '0') : '?'))
    .join('');
  parts.push(`b=${boolFlags}`);
  const badKey = Object.entries(s).find(
    ([, v]) => v === undefined || (typeof v === 'number' && !Number.isFinite(v))
  );
  if (badKey) parts.push(`bad=${badKey[0]}`);
  return parts.join(';');
}

/**
 * Formats Firestore errors thrown by handleFirestoreError() into honest, actionable Russian messages
 * without blaming the allowlist when the failure happened on pages/members validation or network.
 */
export function formatCloudSaveError(
  err: unknown,
  options?: {
    isAllowlisted?: boolean;
    isAdmin?: boolean;
    loaded?: boolean;
    creationMode?: CloudCreationMode;
    emailVerified?: boolean;
    checkError?: boolean;
    databaseId?: string;
  }
): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (!raw) return 'Не удалось сохранить проект в облако.';

  if (raw.startsWith('PROJECT_RULE_VIOLATION:')) {
    const field = raw.slice('PROJECT_RULE_VIOLATION:'.length).trim();
    return `Данные проекта не прошли проверку перед отправкой в облако (поле: ${field}).`;
  }

  let parsedError = raw;
  let parsedPath = '';
  let parsedOp = '';
  let parsedRuleDebug = '';

  if (raw.trim().startsWith('{')) {
    try {
      const obj = JSON.parse(raw) as {
        error?: unknown;
        path?: unknown;
        operationType?: unknown;
        ruleDebug?: unknown;
      };
      if (typeof obj.error === 'string') parsedError = obj.error;
      if (typeof obj.path === 'string') parsedPath = obj.path;
      if (typeof obj.operationType === 'string') parsedOp = obj.operationType;
      if (typeof obj.ruleDebug === 'string') parsedRuleDebug = obj.ruleDebug;
    } catch {
      // Fall back to raw error message
    }
  }

  const lower = parsedError.toLowerCase();
  if (lower.includes('quota exceeded')) {
    return 'Превышен дневной лимит запросов к базе Firebase. Повторите позже (сброс в полночь по тихоокеанскому времени).';
  }
  if (lower.includes('offline') || lower.includes('network') || lower.includes('unavailable')) {
    return 'Нет связи с облачной базой Firebase. Изменения сохранены локально — попробуйте снова при подключении.';
  }

  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    const diagParts: string[] = [];
    if (options?.databaseId) {
      const shortDb =
        options.databaseId.length > 14
          ? `…${options.databaseId.slice(-8)}`
          : options.databaseId;
      diagParts.push(`db=${shortDb}`);
    }
    if (options?.loaded !== undefined) diagParts.push(`loaded=${options.loaded}`);
    if (options?.isAdmin !== undefined) diagParts.push(`admin=${options.isAdmin}`);
    if (options?.isAllowlisted !== undefined) diagParts.push(`list=${options.isAllowlisted}`);
    if (options?.creationMode) diagParts.push(`mode=${options.creationMode}`);
    if (options?.emailVerified !== undefined) diagParts.push(`verified=${options.emailVerified}`);
    if (options?.checkError) diagParts.push('checkErr=true');
    if (parsedRuleDebug) diagParts.push(`doc=${parsedRuleDebug}`);
    const diagSuffix = diagParts.length > 0 ? ` [${diagParts.join(', ')}]` : '';

    if (parsedPath.includes('/pages')) {
      return `Недостаточно прав или ошибка проверки данных страницы (${parsedPath}). Проверьте размер текста/иллюстраций и повторите.${diagSuffix}`;
    }
    if (parsedPath.includes('/members')) {
      return `Недостаточно прав при записи участника проекта (${parsedPath}). Попробуйте обновить страницу и повторить.${diagSuffix}`;
    }
    if (options?.isAdmin || options?.isAllowlisted) {
      return `Отказ правил безопасности Firestore при сохранении (${parsedOp || 'write'} ${parsedPath || 'projects'}). Убедитесь, что в базе активны свежие правила и email в белом списке указан с enabled: true.${diagSuffix}`;
    }
    return `Недостаточно прав: создание новых проектов ограничено белым списком владельца базы.${diagSuffix}`;
  }

  return parsedError.length > 220 ? `${parsedError.slice(0, 220)}…` : parsedError;
}
