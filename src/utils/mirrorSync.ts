import type { ChapbookPage, ChapbookProject } from '../types/chapbook';
import { mergeCloudPagesWithLocal, type PageEditConflict } from './collabMerge';
import type { MirrorSyncMeta, RecentProjectEntry } from './recentProjects';

const CLOCK_SKEW_TOLERANCE_MS = 1000;

export type MirrorSyncAction = 'skip' | 'in-sync' | 'pull' | 'push' | 'merge';

export interface MirrorSyncPlan {
  action: MirrorSyncAction;
  reason?: 'unlinked' | 'owner-mismatch';
  mergedProject: ChapbookProject;
  pagesToPush: ChapbookPage[];
  pushMeta: boolean;
  resizeRemote: boolean;
  conflicts: PageEditConflict[];
  metaConflict: boolean;
  resizeConflict: boolean;
  createSafetySnapshot: boolean;
  nextSyncMeta: MirrorSyncMeta;
}

function pageContentSignature(page: ChapbookPage): string {
  return JSON.stringify({
    kind: page.kind,
    title: page.title,
    epigraph: page.epigraph,
    body: page.body,
    footerNote: page.footerNote,
    style: page.style || {},
    illustration: page.illustration
      ? {
          dataUrl: page.illustration.dataUrl,
          placement: page.illustration.placement,
          opacity: page.illustration.opacity,
          scalePercent: page.illustration.scalePercent,
          caption: page.illustration.caption,
        }
      : null,
  });
}

function metaContentSignature(project: ChapbookProject): string {
  return JSON.stringify({
    title: project.title,
    subtitle: project.subtitle,
    author: project.author,
    settings: project.settings,
  });
}

export function hasProjectMetaChanged(prev: ChapbookProject, next: ChapbookProject): boolean {
  return metaContentSignature(prev) !== metaContentSignature(next);
}

export function addDirtyPagesToSyncMeta(
  meta: MirrorSyncMeta | undefined,
  pageNumbers: number[],
  markMetaDirty = false
): MirrorSyncMeta {
  const nextSet = new Set(meta?.dirtyPages || []);
  for (const num of pageNumbers) {
    if (Number.isInteger(num) && num >= 1) nextSet.add(num);
  }
  return {
    ...meta,
    dirtyPages: Array.from(nextSet).sort((a, b) => a - b),
    metaDirty: Boolean(meta?.metaDirty || markMetaDirty),
  };
}

export function clearSyncedFromMeta(
  meta: MirrorSyncMeta | undefined,
  options: { syncedPages?: number[]; syncedMeta?: boolean; syncedAtMs: number }
): MirrorSyncMeta {
  const clearedSet = new Set(options.syncedPages || []);
  const remainingPages = (meta?.dirtyPages || []).filter((p) => !clearedSet.has(p));
  return {
    ...meta,
    lastSyncedAtMs: options.syncedAtMs,
    dirtyPages: remainingPages,
    metaDirty: options.syncedMeta ? false : Boolean(meta?.metaDirty),
  };
}

/**
 * Pure bidirectional reconciliation planner between an IndexedDB local mirror entry
 * and the authoritative Firestore cloud snapshot.
 *
 * Guarantees:
 * - Enforces owner isolation: never pushes a local mirror belonging to another UID.
 * - Different pages modified on local & cloud merge cleanly without clobbering.
 * - Same page modified on both sides preserves local draft and emits PageEditConflict.
 * - Never silently loses edits when device clocks drift slightly.
 */
export function planMirrorSync(input: {
  localEntry: RecentProjectEntry;
  remoteProject: ChapbookProject;
  currentUid: string;
  nowMs?: number;
}): MirrorSyncPlan {
  const { localEntry, remoteProject, currentUid, nowMs = Date.now() } = input;
  const local = localEntry.project;

  // Gate 1: must be linked to this cloud project and belong to the current user
  if (!localEntry.cloudProjectId || localEntry.cloudProjectId !== remoteProject.id) {
    return {
      action: 'skip',
      reason: 'unlinked',
      mergedProject: local,
      pagesToPush: [],
      pushMeta: false,
      resizeRemote: false,
      conflicts: [],
      metaConflict: false,
      resizeConflict: false,
      createSafetySnapshot: false,
      nextSyncMeta: {
        cloudProjectId: localEntry.cloudProjectId,
        ownerUid: localEntry.ownerUid,
        lastSyncedAtMs: localEntry.lastSyncedAtMs,
        dirtyPages: localEntry.dirtyPages || [],
        metaDirty: Boolean(localEntry.metaDirty),
      },
    };
  }

  if (localEntry.ownerUid && localEntry.ownerUid !== currentUid) {
    return {
      action: 'skip',
      reason: 'owner-mismatch',
      mergedProject: local,
      pagesToPush: [],
      pushMeta: false,
      resizeRemote: false,
      conflicts: [],
      metaConflict: false,
      resizeConflict: false,
      createSafetySnapshot: false,
      nextSyncMeta: {
        cloudProjectId: localEntry.cloudProjectId,
        ownerUid: localEntry.ownerUid,
        lastSyncedAtMs: localEntry.lastSyncedAtMs,
        dirtyPages: localEntry.dirtyPages || [],
        metaDirty: Boolean(localEntry.metaDirty),
      },
    };
  }

  const lastSynced = localEntry.lastSyncedAtMs || 0;
  const dirtySet = new Set(localEntry.dirtyPages || []);
  const localMetaDirty = Boolean(localEntry.metaDirty);
  const localHasChanges = dirtySet.size > 0 || localMetaDirty;

  const metaDiffers = metaContentSignature(local) !== metaContentSignature(remoteProject);
  const remoteMetaNewer =
    metaDiffers && (remoteProject.updatedAtMs || 0) > lastSynced + CLOCK_SKEW_TOLERANCE_MS;

  const pageCountDiffers = local.pages.length !== remoteProject.pages.length;
  const remoteByNum = new Map(remoteProject.pages.map((p) => [p.pageNumber, p]));
  const localByNum = new Map(local.pages.map((p) => [p.pageNumber, p]));

  let remoteHasNewerPages = false;
  for (const remotePage of remoteProject.pages) {
    const localPage = localByNum.get(remotePage.pageNumber);
    if (!localPage) {
      remoteHasNewerPages = true;
      break;
    }
    if (
      pageContentSignature(localPage) !== pageContentSignature(remotePage) &&
      ((remotePage.updatedAtMs || 0) > lastSynced + CLOCK_SKEW_TOLERANCE_MS ||
        !dirtySet.has(remotePage.pageNumber))
    ) {
      remoteHasNewerPages = true;
      break;
    }
  }

  const remoteHasChanges = remoteMetaNewer || remoteHasNewerPages || (pageCountDiffers && !localHasChanges);

  // Case 1: Clean & identical
  if (!localHasChanges && !remoteHasChanges) {
    return {
      action: 'in-sync',
      mergedProject: { ...remoteProject, isCloud: true },
      pagesToPush: [],
      pushMeta: false,
      resizeRemote: false,
      conflicts: [],
      metaConflict: false,
      resizeConflict: false,
      createSafetySnapshot: false,
      nextSyncMeta: {
        cloudProjectId: remoteProject.id,
        ownerUid: localEntry.ownerUid || currentUid,
        lastSyncedAtMs: nowMs,
        dirtyPages: [],
        metaDirty: false,
      },
    };
  }

  // Case 2: Only cloud changed -> pull cleanly into local mirror
  if (!localHasChanges && remoteHasChanges) {
    return {
      action: 'pull',
      mergedProject: { ...remoteProject, isCloud: true },
      pagesToPush: [],
      pushMeta: false,
      resizeRemote: false,
      conflicts: [],
      metaConflict: false,
      resizeConflict: false,
      createSafetySnapshot: false,
      nextSyncMeta: {
        cloudProjectId: remoteProject.id,
        ownerUid: localEntry.ownerUid || currentUid,
        lastSyncedAtMs: nowMs,
        dirtyPages: [],
        metaDirty: false,
      },
    };
  }

  // Case 3: Page-count mismatch when local has changes
  if (pageCountDiffers) {
    const remoteAlsoModified = remoteMetaNewer || remoteProject.pages.some(
      (rp) => (rp.updatedAtMs || 0) > lastSynced + CLOCK_SKEW_TOLERANCE_MS
    );
    if (!remoteAlsoModified) {
      return {
        action: 'push',
        mergedProject: { ...local, isCloud: true, updatedAtMs: nowMs },
        pagesToPush: local.pages,
        pushMeta: localMetaDirty || metaDiffers,
        resizeRemote: true,
        conflicts: [],
        metaConflict: false,
        resizeConflict: false,
        createSafetySnapshot: false,
        nextSyncMeta: {
          cloudProjectId: remoteProject.id,
          ownerUid: localEntry.ownerUid || currentUid,
          lastSyncedAtMs: nowMs,
          dirtyPages: [],
          metaDirty: false,
        },
      };
    }

    // Both sides changed page count/content -> preserve local draft, snapshot it, flag resize conflict
    return {
      action: 'merge',
      mergedProject: { ...local, isCloud: true },
      pagesToPush: [],
      pushMeta: false,
      resizeRemote: false,
      conflicts: [],
      metaConflict: localMetaDirty && remoteMetaNewer,
      resizeConflict: true,
      createSafetySnapshot: true,
      nextSyncMeta: {
        cloudProjectId: remoteProject.id,
        ownerUid: localEntry.ownerUid || currentUid,
        lastSyncedAtMs: lastSynced,
        dirtyPages: Array.from(dirtySet).sort((a, b) => a - b),
        metaDirty: localMetaDirty,
      },
    };
  }

  // Case 4: Same page count — push local-only changes or merge both sides per page
  if (localHasChanges && !remoteHasChanges) {
    const pagesToPush = local.pages.filter((p) => dirtySet.has(p.pageNumber));
    return {
      action: 'push',
      mergedProject: { ...local, isCloud: true, updatedAtMs: nowMs },
      pagesToPush,
      pushMeta: localMetaDirty,
      resizeRemote: false,
      conflicts: [],
      metaConflict: false,
      resizeConflict: false,
      createSafetySnapshot: false,
      nextSyncMeta: {
        cloudProjectId: remoteProject.id,
        ownerUid: localEntry.ownerUid || currentUid,
        lastSyncedAtMs: nowMs,
        dirtyPages: [],
        metaDirty: false,
      },
    };
  }

  // Case 5: Both local & remote changed -> per-page merge with explicit conflict detection
  const { mergedPages, conflicts } = mergeCloudPagesWithLocal(
    local.pages,
    remoteProject.pages,
    dirtySet,
    currentUid
  );
  // Also catch single-user multi-device same-page conflicts (same UID editing offline on phone + PC!)
  const extraSameUserConflicts: PageEditConflict[] = [];
  const existingConflictPages = new Set(conflicts.map((c) => c.pageNumber));
  for (const pageNum of dirtySet) {
    if (existingConflictPages.has(pageNum)) continue;
    const lp = localByNum.get(pageNum);
    const rp = remoteByNum.get(pageNum);
    if (!lp || !rp) continue;
    if (
      (rp.updatedAtMs || 0) > lastSynced + CLOCK_SKEW_TOLERANCE_MS &&
      pageContentSignature(lp) !== pageContentSignature(rp)
    ) {
      extraSameUserConflicts.push({
        pageNumber: pageNum,
        localPage: lp,
        remotePage: rp,
        remoteUpdatedBy: rp.updatedBy === currentUid ? 'Другое устройство' : rp.updatedBy || 'Облако',
        detectedAtMs: nowMs,
      });
    }
  }
  const allConflicts = [...conflicts, ...extraSameUserConflicts].sort(
    (a, b) => a.pageNumber - b.pageNumber
  );
  const conflictSet = new Set(allConflicts.map((c) => c.pageNumber));
  const pagesToPush = mergedPages.filter(
    (p) => dirtySet.has(p.pageNumber) && !conflictSet.has(p.pageNumber)
  );
  const metaConflict = localMetaDirty && remoteMetaNewer;

  const mergedProject: ChapbookProject = {
    ...remoteProject,
    ...(localMetaDirty
      ? {
          title: local.title,
          subtitle: local.subtitle,
          author: local.author,
          settings: local.settings,
        }
      : {}),
    pages: mergedPages,
    isCloud: true,
    updatedAtMs: Math.max(local.updatedAtMs || 0, remoteProject.updatedAtMs || 0, nowMs),
  };

  return {
    action: 'merge',
    mergedProject,
    pagesToPush,
    pushMeta: localMetaDirty && !metaConflict,
    resizeRemote: false,
    conflicts: allConflicts,
    metaConflict,
    resizeConflict: false,
    createSafetySnapshot: allConflicts.length > 0 || metaConflict,
    nextSyncMeta: {
      cloudProjectId: remoteProject.id,
      ownerUid: localEntry.ownerUid || currentUid,
      lastSyncedAtMs: allConflicts.length === 0 && !metaConflict ? nowMs : lastSynced,
      dirtyPages: Array.from(conflictSet).sort((a, b) => a - b),
      metaDirty: metaConflict,
    },
  };
}
