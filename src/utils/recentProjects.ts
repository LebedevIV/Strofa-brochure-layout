import type { ChapbookProject, PaperFormatId } from '../types/chapbook';
import {
  defaultAsyncStore,
  IDB_KEYS,
  type AsyncKeyValueStore,
} from './localDb';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface StartupPreferences {
  autoOpenLastProject: boolean;
}

export interface MirrorSyncMeta {
  cloudProjectId?: string;
  ownerUid?: string;
  lastSyncedAtMs?: number;
  dirtyPages?: number[];
  metaDirty?: boolean;
}

export interface RecentProjectEntry extends MirrorSyncMeta {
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

export function computeUpsertedRecentProjects(
  existing: RecentProjectEntry[],
  project: ChapbookProject,
  options?: {
    isDemo?: boolean;
    updatedAtMs?: number;
    cloudSync?: MirrorSyncMeta | null;
  }
): RecentProjectEntry[] {
  if (!isValidChapbookProject(project)) {
    return existing;
  }
  const updatedAtMs = options?.updatedAtMs ?? project.updatedAtMs ?? Date.now();
  const matchesDemo = isDemoChapbookProject(project);
  const isDemo = options?.isDemo !== undefined ? options.isDemo && matchesDemo : matchesDemo;
  const previous = existing.find((item) => item.id === project.id);

  // Preserve mirror link across routine local auto-saves unless caller explicitly clears (`null`)
  const mergedSync: MirrorSyncMeta =
    options?.cloudSync === null
      ? {}
      : {
          cloudProjectId:
            options?.cloudSync?.cloudProjectId !== undefined
              ? options.cloudSync.cloudProjectId
              : previous?.cloudProjectId,
          ownerUid:
            options?.cloudSync?.ownerUid !== undefined
              ? options.cloudSync.ownerUid
              : previous?.ownerUid,
          lastSyncedAtMs:
            options?.cloudSync?.lastSyncedAtMs !== undefined
              ? options.cloudSync.lastSyncedAtMs
              : previous?.lastSyncedAtMs,
          dirtyPages:
            options?.cloudSync?.dirtyPages !== undefined
              ? options.cloudSync.dirtyPages
              : previous?.dirtyPages,
          metaDirty:
            options?.cloudSync?.metaDirty !== undefined
              ? options.cloudSync.metaDirty
              : previous?.metaDirty,
        };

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
    ...(mergedSync.cloudProjectId ? { cloudProjectId: mergedSync.cloudProjectId } : {}),
    ...(mergedSync.ownerUid ? { ownerUid: mergedSync.ownerUid } : {}),
    ...(typeof mergedSync.lastSyncedAtMs === 'number'
      ? { lastSyncedAtMs: mergedSync.lastSyncedAtMs }
      : {}),
    ...(mergedSync.dirtyPages && mergedSync.dirtyPages.length > 0
      ? { dirtyPages: Array.from(new Set(mergedSync.dirtyPages)).sort((a, b) => a - b) }
      : {}),
    ...(mergedSync.metaDirty ? { metaDirty: true } : {}),
    project: sanitizedProject,
  };

  const entryKey = getRecentProjectDedupKey(entry);
  return deduplicateRecentEntries([
    entry,
    ...existing.filter(
      (item) => item.id !== entry.id && getRecentProjectDedupKey(item) !== entryKey
    ),
  ]).slice(0, MAX_RECENT_PROJECTS);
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
  const next = computeUpsertedRecentProjects(existing, project, options);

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

function sanitizeRecentEntriesArray(raw: unknown): RecentProjectEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.filter(
    (item): item is RecentProjectEntry =>
      Boolean(
        item &&
          typeof item === 'object' &&
          typeof (item as RecentProjectEntry).id === 'string' &&
          isValidChapbookProject((item as RecentProjectEntry).project)
      )
  );
  return deduplicateRecentEntries(valid).slice(0, MAX_RECENT_PROJECTS);
}

/**
 * Persists recent projects to IndexedDB (primary large-capacity store) and keeps
 * a best-effort mirror in localStorage so small books boot instantly.
 * Never drops entries from the returned array when localStorage hits its ~5 MB cap.
 */
export async function persistRecentProjectsToIdb(
  entries: RecentProjectEntry[],
  asyncStore: AsyncKeyValueStore = defaultAsyncStore,
  storage: StorageLike | null = getDefaultStorage()
): Promise<boolean> {
  const normalized = deduplicateRecentEntries(entries).slice(0, MAX_RECENT_PROJECTS);
  const idbOk = await asyncStore.set(IDB_KEYS.RECENT_PROJECTS, normalized);

  if (storage) {
    const capAttempts = [normalized.length, 5, 3, 1];
    for (const limit of capAttempts) {
      if (limit > normalized.length) continue;
      try {
        storage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(normalized.slice(0, limit)));
        break;
      } catch {
        // localStorage is tight — IndexedDB still holds the full list
      }
    }
    if (normalized.length === 0) {
      try {
        storage.setItem(RECENT_PROJECTS_STORAGE_KEY, '[]');
      } catch {
        // Ignore
      }
    }
  }
  return idbOk;
}

/**
 * Hydrates recent projects from IndexedDB, seamlessly migrating any legacy entries
 * from localStorage on first run without resurrecting projects deleted from IndexedDB.
 */
export async function loadRecentProjectsFromIdb(
  asyncStore: AsyncKeyValueStore = defaultAsyncStore,
  storage: StorageLike | null = getDefaultStorage(),
  legacyKey: string = LEGACY_DRAFT_STORAGE_KEY
): Promise<RecentProjectEntry[]> {
  const rawIdb = await asyncStore.get<unknown>(IDB_KEYS.RECENT_PROJECTS);
  const hasIdbKey = rawIdb !== undefined;
  const idbEntries = sanitizeRecentEntriesArray(rawIdb);

  if (hasIdbKey) {
    // IndexedDB is already initialized; keep it authoritative so deletions stick.
    if (Array.isArray(rawIdb) && idbEntries.length !== rawIdb.length) {
      await asyncStore.set(IDB_KEYS.RECENT_PROJECTS, idbEntries);
    }
    return idbEntries;
  }

  // First-time migration from localStorage into IndexedDB
  const lsEntries = listRecentProjects(storage);
  const migrated =
    lsEntries.length > 0 ? lsEntries : migrateLegacyDraftIntoRecent(legacyKey, storage);
  if (migrated.length > 0) {
    await asyncStore.set(IDB_KEYS.RECENT_PROJECTS, migrated);
  }
  return migrated;
}

export async function loadActiveDraftFromIdb(
  asyncStore: AsyncKeyValueStore = defaultAsyncStore
): Promise<ChapbookProject | null> {
  const raw = await asyncStore.get<unknown>(IDB_KEYS.ACTIVE_DRAFT);
  if (!isValidChapbookProject(raw)) return null;
  return { ...raw, isCloud: false };
}

export async function persistActiveDraftToIdb(
  project: ChapbookProject,
  asyncStore: AsyncKeyValueStore = defaultAsyncStore,
  storage: StorageLike | null = getDefaultStorage(),
  legacyKey: string = LEGACY_DRAFT_STORAGE_KEY
): Promise<boolean> {
  const normalized: ChapbookProject = {
    ...project,
    isCloud: false,
    updatedAtMs: project.updatedAtMs || Date.now(),
  };
  const idbOk = await asyncStore.set(IDB_KEYS.ACTIVE_DRAFT, normalized);
  if (storage) {
    try {
      storage.setItem(legacyKey, JSON.stringify(normalized));
    } catch {
      // IndexedDB holds the full draft even when localStorage is full
    }
  }
  return idbOk;
}

export async function clearAllLocalProjectData(
  options?: {
    uid?: string;
    asyncStore?: AsyncKeyValueStore;
    storage?: StorageLike | null;
  }
): Promise<void> {
  const asyncStore = options?.asyncStore ?? defaultAsyncStore;
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();

  await Promise.all([
    asyncStore.delete(IDB_KEYS.RECENT_PROJECTS),
    asyncStore.delete(IDB_KEYS.ACTIVE_DRAFT),
    asyncStore.delete(IDB_KEYS.PROJECT_SNAPSHOTS),
  ]);

  if (!storage) return;
  const keysToRemove = [
    RECENT_PROJECTS_STORAGE_KEY,
    LEGACY_DRAFT_STORAGE_KEY,
    'strofa_project_snapshots_v1',
  ];
  if (options?.uid) {
    keysToRemove.push(`strofa_user_defaults_v1:${options.uid}`);
  }
  for (const key of keysToRemove) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
  }
}

