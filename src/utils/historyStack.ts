import type { ChapbookProject } from '../types/chapbook';
import {
  defaultAsyncStore,
  IDB_KEYS,
  type AsyncKeyValueStore,
} from './localDb';

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export const MAX_HISTORY_DEPTH = 60;

export function createHistoryState<T>(initial: T): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

/**
 * Records a new state onto the undo stack, clearing any redo branch.
 * When `coalesce` is true (e.g. rapid typing within a short window), replaces
 * `present` without growing `past` again so typing a sentence undoes as one logical edit.
 */
export function pushHistory<T>(
  state: HistoryState<T>,
  next: T,
  options?: { coalesce?: boolean; maxDepth?: number }
): HistoryState<T> {
  if (Object.is(state.present, next)) return state;
  if (options?.coalesce) {
    return {
      past: state.past,
      present: next,
      future: [],
    };
  }
  const maxDepth = options?.maxDepth ?? MAX_HISTORY_DEPTH;
  const nextPast = [...state.past, state.present];
  const trimmedPast =
    nextPast.length > maxDepth ? nextPast.slice(nextPast.length - maxDepth) : nextPast;
  return {
    past: trimmedPast,
    present: next,
    future: [],
  };
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future].slice(0, MAX_HISTORY_DEPTH),
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present].slice(-MAX_HISTORY_DEPTH),
    present: next,
    future: state.future.slice(1),
  };
}

export function resetHistory<T>(present: T): HistoryState<T> {
  return {
    past: [],
    present,
    future: [],
  };
}

export interface ProjectBackupSnapshot {
  id: string;
  label: string;
  createdAtMs: number;
  pageCount: number;
  project: ChapbookProject;
}

const SNAPSHOTS_STORAGE_KEY = 'strofa_project_snapshots_v1';
const MAX_LOCAL_SNAPSHOTS = 8;

export function listLocalSnapshots(): ProjectBackupSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SNAPSHOTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ProjectBackupSnapshot[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalSnapshot(
  project: ChapbookProject,
  label: string
): ProjectBackupSnapshot[] {
  if (typeof window === 'undefined') return [];
  const existing = listLocalSnapshots();
  const randBytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(randBytes);
  const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const entry: ProjectBackupSnapshot = {
    id: `snap_${Date.now().toString(36)}_${randHex}`,
    label: label.trim() || project.title || 'Снимок',
    createdAtMs: Date.now(),
    pageCount: project.pages.length,
    project: { ...project, isCloud: false },
  };
  const next = [entry, ...existing].slice(0, MAX_LOCAL_SNAPSHOTS);
  try {
    window.localStorage.setItem(SNAPSHOTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // If localStorage quota is tight (e.g. large illustrations), keep fewer snapshots
    try {
      const compact = next.slice(0, 3);
      window.localStorage.setItem(SNAPSHOTS_STORAGE_KEY, JSON.stringify(compact));
      return compact;
    } catch {
      return existing;
    }
  }
  return next;
}

export function deleteLocalSnapshot(snapshotId: string): ProjectBackupSnapshot[] {
  if (typeof window === 'undefined') return [];
  const next = listLocalSnapshots().filter((s) => s.id !== snapshotId);
  try {
    window.localStorage.setItem(SNAPSHOTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function createSnapshotEntry(
  project: ChapbookProject,
  label: string
): ProjectBackupSnapshot {
  const randBytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(randBytes);
  const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return {
    id: `snap_${Date.now().toString(36)}_${randHex}`,
    label: label.trim() || project.title || 'Снимок',
    createdAtMs: Date.now(),
    pageCount: project.pages.length,
    project: { ...project, isCloud: false },
  };
}

export async function loadSnapshotsFromIdb(
  asyncStore: AsyncKeyValueStore = defaultAsyncStore
): Promise<ProjectBackupSnapshot[]> {
  const rawIdb = await asyncStore.get<unknown>(IDB_KEYS.PROJECT_SNAPSHOTS);
  if (Array.isArray(rawIdb)) {
    return rawIdb as ProjectBackupSnapshot[];
  }
  const legacy = listLocalSnapshots();
  if (legacy.length > 0) {
    await asyncStore.set(IDB_KEYS.PROJECT_SNAPSHOTS, legacy);
  }
  return legacy;
}

export async function persistSnapshotsToIdb(
  snapshots: ProjectBackupSnapshot[],
  asyncStore: AsyncKeyValueStore = defaultAsyncStore
): Promise<boolean> {
  const trimmed = snapshots.slice(0, MAX_LOCAL_SNAPSHOTS);
  const idbOk = await asyncStore.set(IDB_KEYS.PROJECT_SNAPSHOTS, trimmed);
  if (typeof window !== 'undefined') {
    const capAttempts = [trimmed.length, 3, 1];
    for (const limit of capAttempts) {
      if (limit > trimmed.length) continue;
      try {
        window.localStorage.setItem(
          SNAPSHOTS_STORAGE_KEY,
          JSON.stringify(trimmed.slice(0, limit))
        );
        break;
      } catch {
        // IndexedDB holds the full snapshot list
      }
    }
    if (trimmed.length === 0) {
      try {
        window.localStorage.setItem(SNAPSHOTS_STORAGE_KEY, '[]');
      } catch {
        // Ignore
      }
    }
  }
  return idbOk;
}

