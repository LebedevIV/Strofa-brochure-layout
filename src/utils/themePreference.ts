export type ThemeMode = 'light' | 'dark' | 'system';

export const THEME_STORAGE_KEY = 'strofa_theme_v1';

export interface ThemeStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export function parseThemeMode(raw: string | null | undefined): ThemeMode | null {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return null;
}

export function cycleThemeMode(current: ThemeMode): ThemeMode {
  if (current === 'light') return 'dark';
  if (current === 'dark') return 'system';
  return 'light';
}

export function resolveIsDark(mode: ThemeMode, systemPrefersDark: boolean): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return systemPrefersDark;
}

export function getThemeModeShortLabel(mode: ThemeMode): string {
  if (mode === 'light') return 'Светлая';
  if (mode === 'dark') return 'Тёмная';
  return 'Система';
}

export function getThemeModeTitle(mode: ThemeMode): string {
  const next = cycleThemeMode(mode);
  const currentText =
    mode === 'light'
      ? 'Светлая тема'
      : mode === 'dark'
        ? 'Тёмная тема'
        : 'Системная тема';
  const nextText =
    next === 'light'
      ? 'светлую'
      : next === 'dark'
        ? 'тёмную'
        : 'системную';
  return `${currentText}. Нажмите, чтобы включить ${nextText}.`;
}

export function loadThemeMode(
  storage: ThemeStorageLike | null = typeof window !== 'undefined' ? window.localStorage : null,
  embeddedIsDark?: boolean
): ThemeMode {
  if (storage) {
    try {
      const saved = parseThemeMode(storage.getItem(THEME_STORAGE_KEY));
      if (saved) return saved;
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }
  if (typeof embeddedIsDark === 'boolean') {
    return embeddedIsDark ? 'dark' : 'light';
  }
  return 'system';
}

export function saveThemeMode(
  mode: ThemeMode,
  storage: ThemeStorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): ThemeMode {
  if (storage) {
    try {
      storage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Ignore quota / privacy errors
    }
  }
  return mode;
}
