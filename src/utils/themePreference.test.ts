import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cycleThemeMode,
  getThemeModeShortLabel,
  loadThemeMode,
  resolveIsDark,
  saveThemeMode,
  THEME_STORAGE_KEY,
  type ThemeStorageLike,
} from './themePreference';

function createMemoryStorage(initial: Record<string, string> = {}): ThemeStorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test('cycleThemeMode cycles deterministically through light -> dark -> system -> light', () => {
  assert.equal(cycleThemeMode('light'), 'dark');
  assert.equal(cycleThemeMode('dark'), 'system');
  assert.equal(cycleThemeMode('system'), 'light');
});

test('resolveIsDark respects explicit mode and falls back to OS preference for system', () => {
  assert.equal(resolveIsDark('light', true), false);
  assert.equal(resolveIsDark('dark', false), true);
  assert.equal(resolveIsDark('system', true), true);
  assert.equal(resolveIsDark('system', false), false);
});

test('loadThemeMode defaults to system, honors embedded state when unset, and persists updates', () => {
  const empty = createMemoryStorage();
  assert.equal(loadThemeMode(empty), 'system');
  assert.equal(loadThemeMode(empty, false), 'light');
  assert.equal(loadThemeMode(empty, true), 'dark');

  saveThemeMode('system', empty);
  assert.equal(loadThemeMode(empty, true), 'system');

  const invalid = createMemoryStorage({ [THEME_STORAGE_KEY]: 'sepia' });
  assert.equal(loadThemeMode(invalid), 'system');

  assert.equal(getThemeModeShortLabel('light'), 'Светлая');
  assert.equal(getThemeModeShortLabel('dark'), 'Тёмная');
  assert.equal(getThemeModeShortLabel('system'), 'Система');
});
