import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllLocalProjectData,
  computeUpsertedRecentProjects,
  isDemoChapbookProject,
  LEGACY_DRAFT_STORAGE_KEY,
  listRecentProjects,
  loadActiveDraftFromIdb,
  loadRecentProjectsFromIdb,
  loadStartupPrefs,
  MAX_RECENT_PROJECTS,
  migrateLegacyDraftIntoRecent,
  persistActiveDraftToIdb,
  persistRecentProjectsToIdb,
  RECENT_PROJECTS_STORAGE_KEY,
  removeRecentProject,
  saveStartupPrefs,
  upsertRecentProject,
  type StorageLike,
} from './recentProjects';
import { IDB_KEYS, type AsyncKeyValueStore } from './localDb';
import {
  createEmptyChapbookProject,
  createSeedChapbookProject,
} from '../data/defaultChapbook';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('startup preferences default to showing StartScreen (autoOpenLastProject: false)', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadStartupPrefs(storage), { autoOpenLastProject: false });

  saveStartupPrefs({ autoOpenLastProject: true }, storage);
  assert.deepEqual(loadStartupPrefs(storage), { autoOpenLastProject: true });

  saveStartupPrefs({ autoOpenLastProject: false }, storage);
  assert.deepEqual(loadStartupPrefs(storage), { autoOpenLastProject: false });
});

test('startup preferences tolerate corrupted JSON gracefully', () => {
  const storage = createMemoryStorage({
    strofa_startup_prefs_v1: '{broken',
  });
  assert.deepEqual(loadStartupPrefs(storage), { autoOpenLastProject: false });
});

test('upsertRecentProject deduplicates by id, sorts newest-first, and caps at MAX_RECENT_PROJECTS', () => {
  const storage = createMemoryStorage();

  const p1 = createEmptyChapbookProject('Первый', 'Автор', 4);
  p1.id = 'proj_1';
  upsertRecentProject(p1, { updatedAtMs: 1000 }, storage);

  const p2 = createEmptyChapbookProject('Второй', 'Автор', 6);
  p2.id = 'proj_2';
  upsertRecentProject(p2, { updatedAtMs: 2000 }, storage);

  // Re-open p1 with newer timestamp -> should move to top without duplicate
  const p1Updated = { ...p1, title: 'Первый (правка)' };
  upsertRecentProject(p1Updated, { updatedAtMs: 3000 }, storage);

  const afterDup = listRecentProjects(storage);
  assert.equal(afterDup.length, 2);
  assert.equal(afterDup[0].id, 'proj_1');
  assert.equal(afterDup[0].title, 'Первый (правка)');
  assert.equal(afterDup[1].id, 'proj_2');

  // Fill beyond MAX_RECENT_PROJECTS
  for (let i = 3; i <= MAX_RECENT_PROJECTS + 4; i += 1) {
    const p = createEmptyChapbookProject(`Сборник ${i}`, 'Автор', 2);
    p.id = `proj_${i}`;
    upsertRecentProject(p, { updatedAtMs: i * 1000 }, storage);
  }

  const capped = listRecentProjects(storage);
  assert.equal(capped.length, MAX_RECENT_PROJECTS);
  assert.equal(capped[0].id, `proj_${MAX_RECENT_PROJECTS + 4}`);
});

test('upsertRecentProject marks demo projects accurately and strips isCloud flag', () => {
  const storage = createMemoryStorage();
  const demo = createSeedChapbookProject();
  demo.isCloud = true;

  assert.equal(isDemoChapbookProject(demo), true);
  upsertRecentProject(demo, { isDemo: true, updatedAtMs: 5000 }, storage);

  const items = listRecentProjects(storage);
  assert.equal(items.length, 1);
  assert.equal(items[0].isDemo, true);
  assert.equal(items[0].project.isCloud, false);
});

test('removeRecentProject deletes only the specified entry', () => {
  const storage = createMemoryStorage();
  const a = createEmptyChapbookProject('A', 'Автор', 2);
  a.id = 'id_a';
  const b = createEmptyChapbookProject('B', 'Автор', 2);
  b.id = 'id_b';

  upsertRecentProject(a, { updatedAtMs: 100 }, storage);
  upsertRecentProject(b, { updatedAtMs: 200 }, storage);

  const remaining = removeRecentProject('id_a', storage);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, 'id_b');
});

test('migrateLegacyDraftIntoRecent promotes existing draft once without deleting legacy key', () => {
  const legacyDraft = createEmptyChapbookProject('Старый черновик', 'М. Петров', 3);
  legacyDraft.id = 'legacy_1';
  legacyDraft.updatedAtMs = 42000;

  const storage = createMemoryStorage({
    [LEGACY_DRAFT_STORAGE_KEY]: JSON.stringify(legacyDraft),
  });

  const migrated = migrateLegacyDraftIntoRecent(LEGACY_DRAFT_STORAGE_KEY, storage);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].id, 'legacy_1');
  assert.equal(migrated[0].title, 'Старый черновик');
  assert.ok(storage.getItem(LEGACY_DRAFT_STORAGE_KEY));

  // Calling again when recents is already populated is a no-op
  const again = migrateLegacyDraftIntoRecent(LEGACY_DRAFT_STORAGE_KEY, storage);
  assert.equal(again.length, 1);
  assert.equal(again[0].id, 'legacy_1');
});

test('upsertRecentProject gracefully trims older items on localStorage quota errors', () => {
  const backing = new Map<string, string>();
  const tightStorage: StorageLike = {
    getItem: (key) => backing.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > 9000) {
        throw new Error('QuotaExceededError');
      }
      backing.set(key, value);
    },
    removeItem: (key) => {
      backing.delete(key);
    },
  };

  for (let i = 1; i <= 8; i += 1) {
    const p = createEmptyChapbookProject(`Книга ${i}`, 'Автор', 2);
    p.id = `quota_${i}`;
    upsertRecentProject(p, { updatedAtMs: i * 1000 }, tightStorage);
  }

  const stored = listRecentProjects(tightStorage);
  assert.ok(stored.length >= 1 && stored.length < 8);
  assert.equal(stored[0].id, 'quota_8');
});

test('multiple demo copies with different random IDs collapse to one newest entry on upsert and read', () => {
  const storage = createMemoryStorage();
  const oldDemo = createSeedChapbookProject();
  oldDemo.id = 'demo_old_17dec';
  oldDemo.updatedAtMs = 1000;

  const newDemo = createSeedChapbookProject();
  newDemo.id = 'demo_new_today';
  newDemo.updatedAtMs = 5000;

  // Simulate legacy localStorage already containing two demo duplicates
  storage.setItem(
    'strofa_recent_projects_v1',
    JSON.stringify([
      {
        id: oldDemo.id,
        title: oldDemo.title,
        author: oldDemo.author,
        formatId: oldDemo.settings.formatId,
        sheetCount: oldDemo.settings.sheetCount,
        pageCount: oldDemo.pages.length,
        updatedAtMs: 1000,
        isDemo: true,
        project: oldDemo,
      },
      {
        id: newDemo.id,
        title: newDemo.title,
        author: newDemo.author,
        formatId: newDemo.settings.formatId,
        sheetCount: newDemo.settings.sheetCount,
        pageCount: newDemo.pages.length,
        updatedAtMs: 5000,
        isDemo: true,
        project: newDemo,
      },
    ])
  );

  // Reading auto-deduplicates and heals storage keeping the newest copy
  const healed = listRecentProjects(storage);
  assert.equal(healed.length, 1);
  assert.equal(healed[0].id, 'demo_new_today');
  assert.equal(healed[0].updatedAtMs, 5000);

  // Re-opening a fresh demo copy replaces the existing demo entry rather than duplicating
  const thirdDemo = createSeedChapbookProject();
  thirdDemo.id = 'demo_third';
  upsertRecentProject(thirdDemo, { isDemo: true, updatedAtMs: 9000 }, storage);
  const afterThird = listRecentProjects(storage);
  assert.equal(afterThird.length, 1);
  assert.equal(afterThird[0].id, 'demo_third');

  // If the user renames their copy, it becomes an independent user project
  const renamed = { ...thirdDemo, id: 'user_renamed', title: 'Мой зимний сборник' };
  upsertRecentProject(renamed, { isDemo: true, updatedAtMs: 10000 }, storage);
  const afterRename = listRecentProjects(storage);
  assert.equal(afterRename.length, 2);
  assert.equal(afterRename[0].title, 'Мой зимний сборник');
  assert.equal(afterRename[0].isDemo, undefined);
});

function createMemoryAsyncStore(): AsyncKeyValueStore {
  const map = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => (map.has(key) ? (structuredClone(map.get(key)) as T) : undefined),
    set: async <T>(key: string, value: T) => {
      map.set(key, structuredClone(value));
      return true;
    },
    delete: async (key: string) => {
      map.delete(key);
      return true;
    },
  };
}

test('loadRecentProjectsFromIdb migrates legacy localStorage once and preserves deletions', async () => {
  const legacy = createEmptyChapbookProject('Мигрированный', 'Автор', 2);
  legacy.id = 'mig_1';
  legacy.updatedAtMs = 7777;
  const storage = createMemoryStorage();
  upsertRecentProject(legacy, { updatedAtMs: 7777 }, storage);

  const idb = createMemoryAsyncStore();
  const migrated = await loadRecentProjectsFromIdb(idb, storage);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].id, 'mig_1');

  // Now simulate deleting all entries in IndexedDB while old localStorage still exists
  await persistRecentProjectsToIdb([], idb, null);
  const afterDelete = await loadRecentProjectsFromIdb(idb, storage);
  assert.equal(afterDelete.length, 0);
});

test('persistRecentProjectsToIdb keeps all entries in IndexedDB even when localStorage throws QuotaExceededError', async () => {
  const fullStorage: StorageLike = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => undefined,
  };
  const idb = createMemoryAsyncStore();

  let entries = [] as ReturnType<typeof computeUpsertedRecentProjects>;
  for (let i = 1; i <= MAX_RECENT_PROJECTS; i += 1) {
    const p = createEmptyChapbookProject(`Том ${i}`, 'Поэт', 2);
    p.id = `big_${i}`;
    entries = computeUpsertedRecentProjects(entries, p, { updatedAtMs: i * 1000 });
  }

  const ok = await persistRecentProjectsToIdb(entries, idb, fullStorage);
  assert.equal(ok, true);

  const loaded = await loadRecentProjectsFromIdb(idb, fullStorage);
  assert.equal(loaded.length, MAX_RECENT_PROJECTS);
  assert.equal(loaded[0].id, `big_${MAX_RECENT_PROJECTS}`);

  const draft = createEmptyChapbookProject('Черновик IDB', 'Поэт', 2);
  draft.id = 'draft_idb';
  const draftOk = await persistActiveDraftToIdb(draft, idb, fullStorage);
  assert.equal(draftOk, true);
  const loadedDraft = await loadActiveDraftFromIdb(idb);
  assert.equal(loadedDraft?.id, 'draft_idb');
});

test('clearAllLocalProjectData clears IDB/localStorage drafts, recents, snapshots, and UID defaults while keeping theme', async () => {
  const storage = createMemoryStorage();
  const idb = createMemoryAsyncStore();

  const p = createEmptyChapbookProject('Личный черновик', 'Автор', 2);
  p.id = 'priv_1';
  await persistActiveDraftToIdb(p, idb, storage);
  await persistRecentProjectsToIdb(
    computeUpsertedRecentProjects([], p, { updatedAtMs: 1234 }),
    idb,
    storage
  );
  await idb.set(IDB_KEYS.PROJECT_SNAPSHOTS, [{ id: 'snap_1', project: p }]);
  storage.setItem('strofa_project_snapshots_v1', JSON.stringify([{ id: 'snap_1' }]));
  storage.setItem('strofa_user_defaults_v1:uid-123', '{"foo":1}');
  storage.setItem('strofa_user_defaults_v1:other-uid', '{"bar":2}');
  storage.setItem('strofa_theme_mode_v1', 'dark');

  await clearAllLocalProjectData({
    uid: 'uid-123',
    asyncStore: idb,
    storage,
  });

  assert.equal(await idb.get(IDB_KEYS.RECENT_PROJECTS), undefined);
  assert.equal(await idb.get(IDB_KEYS.ACTIVE_DRAFT), undefined);
  assert.equal(await idb.get(IDB_KEYS.PROJECT_SNAPSHOTS), undefined);
  assert.equal(storage.getItem(RECENT_PROJECTS_STORAGE_KEY), null);
  assert.equal(storage.getItem(LEGACY_DRAFT_STORAGE_KEY), null);
  assert.equal(storage.getItem('strofa_project_snapshots_v1'), null);
  assert.equal(storage.getItem('strofa_user_defaults_v1:uid-123'), null);
  // Other UID's prefs and UI theme remain untouched
  assert.equal(storage.getItem('strofa_user_defaults_v1:other-uid'), '{"bar":2}');
  assert.equal(storage.getItem('strofa_theme_mode_v1'), 'dark');
});
