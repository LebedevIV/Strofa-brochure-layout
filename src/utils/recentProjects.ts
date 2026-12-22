import type { ChapbookProject, PaperFormatId } from '../types/chapbook';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface StartupPreferences {
  autoOpenLastProject: boolean;
}

export interface RecentProjectEntry {
  id: string;
  title: string;
  author: string;
  formatId: PaperFormatId;
  sheetCount: number;
  pageCount: number;
  updatedAtMs: number;
  isDemo?: boolean;
  project: ChapbookProject;
}

export const RECENT_PROJECTS_STORAGE_KEY = 'strofa_recent_projects_v1';
export const STARTUP_PREFS_STORAGE_KEY = 'strofa_startup_prefs_v1';
export const LEGACY_DRAFT_STORAGE_KEY = 'strofa_chapbook_project_v1';
export const MAX_RECENT_PROJECTS = 10;
const DEMO_DEDUP_KEY = '__strofa_demo_whisper_of_paper__';

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isValidChapbookProject(value: unknown): value is ChapbookProject {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ChapbookProject>;
  return Boolean(
    typeof candidate.id === 'string' &&
      candidate.id.trim().length > 0 &&
      candidate.settings &&
      typeof candidate.settings === 'object' &&
      Array.isArray(candidate.pages) &&
      candidate.pages.length >= 4
  );
}

export function isDemoChapbookProject(project: ChapbookProject): boolean {
  return (
    project.title?.trim() === 'Шёпот бумаги' &&
    project.author?.trim() === 'А. Соколов' &&
    project.subtitle?.trim() === 'Стихотворения в карманном переплёте'
  );
}

/**
 * Computes a canonical deduplication key so identical built-in demo copies
 * (which receive random project IDs to prevent cloud document collisions)
 * collapse into a single history entry, while distinct user projects remain separate.
 */
export function getRecentProjectDedupKey(entry: Pick<RecentProjectEntry, 'id' | 'project'>): string {
  if (isDemoChapbookProject(entry.project)) {
    return DEMO_DEDUP_KEY;
  }
  return entry.id;
}

export function deduplicateRecentEntries(entries: RecentProjectEntry[]): RecentProjectEntry[] {
  const sorted = [...entries].sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
  const seen = new Set<string>();
  const unique: RecentProjectEntry[] = [];
  for (const item of sorted) {
    const key = getRecentProjectDedupKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

export function loadStartupPrefs(storage: StorageLike | null = getDefaultStorage()): StartupPreferences {
  if (!storage) return { autoOpenLastProject: false };
  try {
    const raw = storage.getItem(STARTUP_PREFS_STORAGE_KEY);
    if (!raw) return { autoOpenLastProject: false };
    const parsed = JSON.parse(raw) as Partial<StartupPreferences>;
    return {
      autoOpenLastProject: Boolean(parsed?.autoOpenLastProject),
    };
  } catch {
    return { autoOpenLastProject: false };
  }
}

export function saveStartupPrefs(
  prefs: StartupPreferences,
  storage: StorageLike | null = getDefaultStorage()
): StartupPreferences {
  const normalized: StartupPreferences = {
    autoOpenLastProject: Boolean(prefs.autoOpenLastProject),
  };
  if (!storage) return normalized;
  try {
    storage.setItem(STARTUP_PREFS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  return normalized;
}

export function listRecentProjects(
  storage: StorageLike | null = getDefaultStorage()
): RecentProjectEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is RecentProjectEntry =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as RecentProjectEntry).id === 'string' &&
            isValidChapbookProject((item as RecentProjectEntry).project)
        )
    );
    const deduped = deduplicateRecentEntries(valid).slice(0, MAX_RECENT_PROJECTS);
    // Auto-heal localStorage if legacy duplicates were pruned
    if (deduped.length !== valid.length) {
      try {
        storage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(deduped));
      } catch {
        // Ignore quota errors while pruning
      }
    }
    return deduped;
  } catch {
    return [];
  }
}

export function upsertRecentProject(
  project: ChapbookProject,
  options?: { isDemo?: boolean; updatedAtMs?: number },
  storage: StorageLike | null = getDefaultStorage()
): RecentProjectEntry[] {
  if (!isValidChapbookProject(project)) {
    return listRecentProjects(storage);
  }
  const existing = listRecentProjects(storage);
  const updatedAtMs = options?.updatedAtMs ?? project.updatedAtMs ?? Date.now();
  const matchesDemo = isDemoChapbookProject(project);
  const isDemo = options?.isDemo !== undefined ? options.isDemo && matchesDemo : matchesDemo;

  const sanitizedProject: ChapbookProject = {
    ...project,
    isCloud: false,
    updatedAtMs,
  };

  const entry: RecentProjectEntry = {
    id: sanitizedProject.id,
    title: sanitizedProject.title?.trim() || 'Без названия',
    author: sanitizedProject.author?.trim() || 'Без автора',
    formatId: sanitizedProject.settings.formatId,
    sheetCount: sanitizedProject.settings.sheetCount,
    pageCount: sanitizedProject.pages.length,
    updatedAtMs,
    ...(isDemo ? { isDemo: true } : {}),
    project: sanitizedProject,
  };

  const entryKey = getRecentProjectDedupKey(entry);
  const next = deduplicateRecentEntries([
    entry,
    ...existing.filter(
      (item) => item.id !== entry.id && getRecentProjectDedupKey(item) !== entryKey
    ),
  ]).slice(0, MAX_RECENT_PROJECTS);

  if (!storage) return next;

  const capAttempts = [next.length, 5, 3, 1];
  for (const limit of capAttempts) {
    if (limit > next.length) continue;
    const candidate = next.slice(0, limit);
    try {
      storage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(candidate));
      return candidate;
    } catch {
      // Retry with fewer entries if localStorage quota is tight (e.g. large illustrations)
    }
  }
  return existing;
}

export function removeRecentProject(
  projectId: string,
  storage: StorageLike | null = getDefaultStorage()
): RecentProjectEntry[] {
  const next = listRecentProjects(storage).filter((item) => item.id !== projectId);
  if (!storage) return next;
  try {
    storage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

/**
 * Promotes an existing legacy draft stored under `strofa_chapbook_project_v1`
 * into the recent projects list once, so returning users never lose work
 * when upgrading to the launcher Start Screen.
 */
export function migrateLegacyDraftIntoRecent(
  legacyKey: string = LEGACY_DRAFT_STORAGE_KEY,
  storage: StorageLike | null = getDefaultStorage()
): RecentProjectEntry[] {
  const current = listRecentProjects(storage);
  if (current.length > 0 || !storage) return current;
  try {
    const raw = storage.getItem(legacyKey);
    if (!raw) return current;
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidChapbookProject(parsed)) return current;
    return upsertRecentProject(
      parsed,
      {
        isDemo: isDemoChapbookProject(parsed),
        updatedAtMs: parsed.updatedAtMs || Date.now(),
      },
      storage
    );
  } catch {
    return current;
  }
}
