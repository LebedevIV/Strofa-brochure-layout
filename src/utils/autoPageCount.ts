export type PageCountMode = 'auto' | 'manual';

export const PAGE_COUNT_MODE_STORAGE_PREFIX = 'strofa_page_count_mode_v1:';
export const DEFAULT_MIN_SHEETS = 1;
export const DEFAULT_MAX_SHEETS = 25;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AutoSheetPlan {
  sheetCount: number;
  totalPages: number;
  requiredPages: number;
  blankPaddingPages: number;
  clamped: boolean;
}

export interface ManuscriptSheetPlan extends AutoSheetPlan {
  mode: PageCountMode;
  willExpand: boolean;
  willShrink: boolean;
}

export function computeAutoSheetPlan(params: {
  requiredPages: number;
  minSheets?: number;
  maxSheets?: number;
}): AutoSheetPlan {
  const minSheets = params.minSheets ?? DEFAULT_MIN_SHEETS;
  const maxSheets = params.maxSheets ?? DEFAULT_MAX_SHEETS;
  const requiredPages = Math.max(4, Math.ceil(params.requiredPages));
  const rawSheets = Math.ceil(requiredPages / 4);
  const sheetCount = Math.min(maxSheets, Math.max(minSheets, rawSheets));
  const totalPages = sheetCount * 4;
  const blankPaddingPages = Math.max(0, totalPages - requiredPages);
  return {
    sheetCount,
    totalPages,
    requiredPages,
    blankPaddingPages,
    clamped: rawSheets > maxSheets,
  };
}

export function computeManuscriptSheetPlan(params: {
  blocksCount: number;
  insertStartPage: number;
  currentSheetCount: number;
  mode: PageCountMode;
  minSheets?: number;
  maxSheets?: number;
}): ManuscriptSheetPlan {
  const minSheets = params.minSheets ?? DEFAULT_MIN_SHEETS;
  const maxSheets = params.maxSheets ?? DEFAULT_MAX_SHEETS;

  if (params.blocksCount <= 0) {
    const safeCurrent = Math.min(maxSheets, Math.max(minSheets, params.currentSheetCount));
    return {
      mode: params.mode,
      sheetCount: safeCurrent,
      totalPages: safeCurrent * 4,
      requiredPages: 4,
      blankPaddingPages: Math.max(0, safeCurrent * 4 - 4),
      clamped: false,
      willExpand: false,
      willShrink: false,
    };
  }

  // Reserve front service pages before insertStartPage + blocks + 2 trailing pages (colophon + back cover)
  const requiredPages = Math.max(4, params.insertStartPage - 1 + params.blocksCount + 2);
  const autoPlan = computeAutoSheetPlan({ requiredPages, minSheets, maxSheets });

  const sheetCount =
    params.mode === 'auto'
      ? autoPlan.sheetCount
      : Math.min(maxSheets, Math.max(params.currentSheetCount, autoPlan.sheetCount));
  const totalPages = sheetCount * 4;
  const blankPaddingPages = Math.max(0, totalPages - requiredPages);

  return {
    mode: params.mode,
    sheetCount,
    totalPages,
    requiredPages,
    blankPaddingPages,
    clamped: autoPlan.clamped,
    willExpand: sheetCount > params.currentSheetCount,
    willShrink: sheetCount < params.currentSheetCount,
  };
}

function getSafeStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadPageCountMode(
  projectId: string,
  storage: StorageLike | null = getSafeStorage()
): PageCountMode {
  if (!storage || !projectId) return 'manual';
  try {
    const raw = storage.getItem(`${PAGE_COUNT_MODE_STORAGE_PREFIX}${projectId}`);
    if (raw === 'auto' || raw === 'manual') return raw;
    return 'manual';
  } catch {
    return 'manual';
  }
}

export function savePageCountMode(
  projectId: string,
  mode: PageCountMode,
  storage: StorageLike | null = getSafeStorage()
): void {
  if (!storage || !projectId) return;
  try {
    storage.setItem(`${PAGE_COUNT_MODE_STORAGE_PREFIX}${projectId}`, mode);
  } catch {
    // Ignore storage quota errors
  }
}
