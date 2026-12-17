import type { ChapbookPage } from '../types/chapbook';

export interface PageEditConflict {
  pageNumber: number;
  localPage: ChapbookPage;
  remotePage: ChapbookPage;
  remoteUpdatedBy: string;
  detectedAtMs: number;
}

export interface PageMergeResult {
  mergedPages: ChapbookPage[];
  conflicts: PageEditConflict[];
}

function pagesContentDiffer(a: ChapbookPage, b: ChapbookPage): boolean {
  return (
    a.kind !== b.kind ||
    a.title !== b.title ||
    a.epigraph !== b.epigraph ||
    a.body !== b.body ||
    a.footerNote !== b.footerNote ||
    JSON.stringify(a.style || {}) !== JSON.stringify(b.style || {}) ||
    (a.illustration?.dataUrl || '') !== (b.illustration?.dataUrl || '') ||
    (a.illustration?.placement || '') !== (b.illustration?.placement || '')
  );
}

/**
 * Pure per-page conflict-safe merge between local pages and incoming Firestore pages subcollection.
 * - Different pages edited concurrently merge seamlessly with zero clobbering.
 * - Locally dirty pages (in `pendingLocalPageNumbers`) are NEVER silently overwritten by stale echoes
 *   or by another user's simultaneous edit on the SAME page: if a peer modified the exact same page
 *   while we have unsaved edits, we preserve our local draft and surface an explicit `PageEditConflict`.
 */
export function mergeCloudPagesWithLocal(
  localPages: ChapbookPage[],
  remotePages: ChapbookPage[],
  pendingLocalPageNumbers: Set<number>,
  currentUid: string | null
): PageMergeResult {
  const localByNum = new Map<number, ChapbookPage>(
    localPages.map((p) => [p.pageNumber, p])
  );
  const conflicts: PageEditConflict[] = [];
  const mergedPages: ChapbookPage[] = [];

  for (const remote of remotePages) {
    const local = localByNum.get(remote.pageNumber);
    const hasPendingLocal = pendingLocalPageNumbers.has(remote.pageNumber);

    if (!local) {
      mergedPages.push(remote);
      continue;
    }

    if (hasPendingLocal) {
      const isPeerEdit = Boolean(remote.updatedBy && currentUid && remote.updatedBy !== currentUid);
      const isRemoteNewer = (remote.updatedAtMs || 0) > (local.updatedAtMs || 0) - 2000;
      if (isPeerEdit && isRemoteNewer && pagesContentDiffer(local, remote)) {
        // Keep local version safe on screen and raise a non-destructive conflict prompt
        conflicts.push({
          pageNumber: remote.pageNumber,
          localPage: local,
          remotePage: remote,
          remoteUpdatedBy: remote.updatedBy || 'Соавтор',
          detectedAtMs: Date.now(),
        });
      }
      mergedPages.push(local);
      continue;
    }

    // No pending local edit on this page -> accept latest remote page cleanly
    mergedPages.push(remote);
  }

  mergedPages.sort((a, b) => a.pageNumber - b.pageNumber);
  return { mergedPages, conflicts };
}
