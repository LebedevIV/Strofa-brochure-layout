import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyChapbookProject } from '../data/defaultChapbook';
import { computeUpsertedRecentProjects, type RecentProjectEntry } from './recentProjects';
import {
  addDirtyPagesToSyncMeta,
  clearSyncedFromMeta,
  hasProjectMetaChanged,
  planMirrorSync,
} from './mirrorSync';

function makeLinkedEntry(
  title: string,
  cloudId: string,
  ownerUid: string,
  lastSyncedAtMs: number,
  extra?: Partial<RecentProjectEntry>
): RecentProjectEntry {
  const proj = createEmptyChapbookProject(title, 'Автор', 2, ownerUid, 'Автор');
  proj.id = cloudId;
  proj.updatedAtMs = lastSyncedAtMs;
  const [entry] = computeUpsertedRecentProjects([], proj, {
    updatedAtMs: lastSyncedAtMs,
    cloudSync: {
      cloudProjectId: cloudId,
      ownerUid,
      lastSyncedAtMs,
      dirtyPages: extra?.dirtyPages,
      metaDirty: extra?.metaDirty,
    },
  });
  return { ...entry, ...extra };
}

test('planMirrorSync skips unlinked projects and owner mismatches for user isolation', () => {
  const base = createEmptyChapbookProject('Книга', 'Автор', 2, 'u1', 'Автор');
  base.id = 'cloud_1';
  const [unlinked] = computeUpsertedRecentProjects([], base, { updatedAtMs: 1000 });
  assert.equal(
    planMirrorSync({ localEntry: unlinked, remoteProject: base, currentUid: 'u1' }).reason,
    'unlinked'
  );

  const foreign = makeLinkedEntry('Чужая', 'cloud_1', 'u_other', 1000, { dirtyPages: [5] });
  const plan = planMirrorSync({ localEntry: foreign, remoteProject: base, currentUid: 'u1' });
  assert.equal(plan.action, 'skip');
  assert.equal(plan.reason, 'owner-mismatch');
  assert.equal(plan.pagesToPush.length, 0);
});

test('planMirrorSync pulls when remote is newer and local mirror is clean', () => {
  const entry = makeLinkedEntry('Сборник', 'cloud_2', 'u1', 1000);
  const remote = structuredClone(entry.project);
  remote.updatedAtMs = 5000;
  remote.pages[4] = {
    ...remote.pages[4],
    title: 'Обновлено с ПК',
    body: 'Новая строка',
    updatedAtMs: 5000,
    updatedBy: 'u1',
  };

  const plan = planMirrorSync({ localEntry: entry, remoteProject: remote, currentUid: 'u1', nowMs: 6000 });
  assert.equal(plan.action, 'pull');
  assert.equal(plan.mergedProject.pages[4].title, 'Обновлено с ПК');
  assert.equal(plan.pagesToPush.length, 0);
  assert.equal(plan.nextSyncMeta.lastSyncedAtMs, 6000);
});

test('planMirrorSync pushes dirty offline pages when cloud has not changed', () => {
  const entry = makeLinkedEntry('Офлайн книга', 'cloud_3', 'u1', 1000, {
    dirtyPages: [5],
    metaDirty: true,
  });
  const remote = structuredClone(entry.project);
  entry.project.title = 'Офлайн правка';
  entry.project.pages[4] = {
    ...entry.project.pages[4],
    body: 'Написано в метро',
    updatedAtMs: 3000,
  };

  const plan = planMirrorSync({ localEntry: entry, remoteProject: remote, currentUid: 'u1', nowMs: 4000 });
  assert.equal(plan.action, 'push');
  assert.equal(plan.pushMeta, true);
  assert.equal(plan.pagesToPush.length, 1);
  assert.equal(plan.pagesToPush[0].pageNumber, 5);
  assert.equal(plan.pagesToPush[0].body, 'Написано в метро');
  assert.deepEqual(plan.nextSyncMeta.dirtyPages, []);
});

test('planMirrorSync merges edits on different pages automatically and flags same-page conflicts across devices', () => {
  const entry = makeLinkedEntry('Два устройства', 'cloud_4', 'u1', 1000, {
    dirtyPages: [5, 6],
  });
  const remote = structuredClone(entry.project);
  // Local edited pages 5 and 6 offline
  entry.project.pages[4] = { ...entry.project.pages[4], body: 'Локально стр 5', updatedAtMs: 2500 };
  entry.project.pages[5] = { ...entry.project.pages[5], body: 'Локально стр 6', updatedAtMs: 2600 };

  // Meanwhile same user edited pages 6 and 7 on another device
  remote.updatedAtMs = 3000;
  remote.pages[5] = { ...remote.pages[5], body: 'С ПК стр 6', updatedAtMs: 3000, updatedBy: 'u1' };
  remote.pages[6] = { ...remote.pages[6], body: 'С ПК стр 7', updatedAtMs: 3100, updatedBy: 'u1' };

  const plan = planMirrorSync({ localEntry: entry, remoteProject: remote, currentUid: 'u1', nowMs: 5000 });
  assert.equal(plan.action, 'merge');
  assert.equal(plan.createSafetySnapshot, true);
  // Page 5 pushed, page 7 pulled, page 6 kept local + surfaced as conflict
  assert.deepEqual(
    plan.pagesToPush.map((p) => p.pageNumber),
    [5]
  );
  assert.equal(plan.mergedProject.pages[4].body, 'Локально стр 5');
  assert.equal(plan.mergedProject.pages[5].body, 'Локально стр 6');
  assert.equal(plan.mergedProject.pages[6].body, 'С ПК стр 7');
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.conflicts[0].pageNumber, 6);
  assert.equal(plan.conflicts[0].remoteUpdatedBy, 'Другое устройство');
});

test('hasProjectMetaChanged detects subtitle, title, author, and settings edits accurately', () => {
  const base = createEmptyChapbookProject('Книга', 'Автор', 2, 'u1', 'Автор');
  const same = structuredClone(base);
  same.updatedAtMs = base.updatedAtMs + 5000;
  assert.equal(hasProjectMetaChanged(base, same), false);

  const subChanged = structuredClone(base);
  subChanged.subtitle = 'Новый подзаголовок';
  assert.equal(hasProjectMetaChanged(base, subChanged), true);

  const authorChanged = structuredClone(base);
  authorChanged.author = 'Другой автор';
  assert.equal(hasProjectMetaChanged(base, authorChanged), true);

  const settingsChanged = structuredClone(base);
  settingsChanged.settings.bleedMm = base.settings.bleedMm + 1;
  assert.equal(hasProjectMetaChanged(base, settingsChanged), true);
});

test('addDirtyPagesToSyncMeta and clearSyncedFromMeta maintain precise dirty sets', () => {
  const m1 = addDirtyPagesToSyncMeta({ cloudProjectId: 'c1', ownerUid: 'u1' }, [5, 8], true);
  assert.deepEqual(m1.dirtyPages, [5, 8]);
  assert.equal(m1.metaDirty, true);

  const m2 = clearSyncedFromMeta(m1, { syncedPages: [5], syncedMeta: true, syncedAtMs: 9999 });
  assert.deepEqual(m2.dirtyPages, [8]);
  assert.equal(m2.metaDirty, false);
  assert.equal(m2.lastSyncedAtMs, 9999);
});

test('computeUpsertedRecentProjects preserves existing cloud mirror link across routine auto-saves', () => {
  const entry = makeLinkedEntry('Зеркало', 'cloud_keep', 'u1', 1000, {
    dirtyPages: [5],
    metaDirty: true,
  });
  const updated = { ...entry.project, title: 'Зеркало v2' };
  const [saved] = computeUpsertedRecentProjects([entry], updated, { updatedAtMs: 2000 });
  assert.equal(saved.cloudProjectId, 'cloud_keep');
  assert.equal(saved.ownerUid, 'u1');
  assert.equal(saved.lastSyncedAtMs, 1000);
  assert.deepEqual(saved.dirtyPages, [5]);
  assert.equal(saved.metaDirty, true);
});
