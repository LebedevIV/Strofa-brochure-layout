import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BookletSettings,
  ChapbookPage,
  ChapbookProject,
  CloudProjectSummary,
  CollaboratorPresence,
} from '../types/chapbook';
import { clampNumber, isValidHexColor, sanitizePageIllustration, sanitizePageStyle } from '../utils/imposition';

const app = initializeApp(firebaseConfig);
function initResilientFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}
export const db = initResilientFirestore();
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerIds?: string[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerIds:
        auth.currentUser?.providerData?.map((provider) => provider.providerId) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate Connection to Firestore on boot (skipped in offline file:// standalone exports)
async function testConnection() {
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

function sanitizeSettingsForFirestore(s: BookletSettings): BookletSettings {
  return {
    formatId: s.formatId,
    sheetWidthMm: clampNumber(s.sheetWidthMm, 45, 600),
    sheetHeightMm: clampNumber(s.sheetHeightMm, 45, 600),
    sheetCount: Math.round(clampNumber(s.sheetCount, 1, 25)),
    marginTopMm: clampNumber(s.marginTopMm, 0, 60),
    marginBottomMm: clampNumber(s.marginBottomMm, 0, 60),
    marginInnerMm: clampNumber(s.marginInnerMm, 0, 60),
    marginOuterMm: clampNumber(s.marginOuterMm, 0, 60),
    creepPerSheetMm: clampNumber(s.creepPerSheetMm, 0, 5),
    bleedMm: clampNumber(s.bleedMm, 0, 15),
    showCropMarks: Boolean(s.showCropMarks),
    showFoldLine: Boolean(s.showFoldLine),
    showPageNumbers: Boolean(s.showPageNumbers),
    headerText: String(s.headerText || '').slice(0, 120),
    footerText: String(s.footerText || '').slice(0, 120),
    paperTint: isValidHexColor(s.paperTint) ? s.paperTint : '#FAF7F0',
    defaultFont: String(s.defaultFont || 'Cormorant Garamond').slice(0, 64),
    defaultFontSizePt: clampNumber(s.defaultFontSizePt, 3.5, 36),
    defaultLineHeight: clampNumber(s.defaultLineHeight, 1.0, 3.0),
    defaultTextColor: isValidHexColor(s.defaultTextColor) ? s.defaultTextColor : '#1D1B18',
  };
}

function sanitizePagePayload(page: ChapbookPage, uid: string) {
  const payload: Record<string, unknown> = {
    pageNumber: Math.round(clampNumber(page.pageNumber, 1, 100)),
    kind: page.kind,
    title: String(page.title || '').slice(0, 200),
    epigraph: String(page.epigraph || '').slice(0, 500),
    body: String(page.body || '').slice(0, 12000),
    footerNote: String(page.footerNote || '').slice(0, 200),
    style: sanitizePageStyle(page.style || {}),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
  const cleanIll = sanitizePageIllustration(page.illustration, 210000);
  if (cleanIll) {
    payload.illustration = cleanIll;
  }
  return payload;
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return Date.now();
}

const PRESENCE_COLORS = ['#C85A32', '#2E7D6B', '#4F6CD9', '#B36B1F', '#8E54B5', '#2F8A9C'];

export function pickCollaboratorColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return PRESENCE_COLORS[hash % PRESENCE_COLORS.length];
}

export async function listUserCloudProjects(uid: string): Promise<CloudProjectSummary[]> {
  const summaries = new Map<string, CloudProjectSummary>();

  // 1. Owned projects
  const projectsPath = 'projects';
  try {
    const ownedQuery = query(
      collection(db, projectsPath),
      where('ownerId', '==', uid),
      limit(40)
    );
    const snap = await getDocs(ownedQuery);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      summaries.set(docSnap.id, {
        id: docSnap.id,
        title: String(d.title || 'Без названия'),
        author: String(d.author || ''),
        sheetCount: Number(d.settings?.sheetCount || 10),
        formatId: d.settings?.formatId || 'a5-half',
        role: 'owner',
        isShared: Boolean(d.isShared),
        shareCode: String(d.shareCode || ''),
        updatedAtMs: toMillis(d.updatedAt),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, projectsPath);
  }

  // 2. Shared memberships
  const membershipsPath = `users/${uid}/memberships`;
  try {
    const memSnap = await getDocs(query(collection(db, membershipsPath), limit(40)));
    for (const refDoc of memSnap.docs) {
      const refData = refDoc.data();
      const pid = String(refData.projectId || refDoc.id);
      if (summaries.has(pid)) continue;
      try {
        const projSnap = await getDoc(doc(db, 'projects', pid));
        if (projSnap.exists()) {
          const d = projSnap.data();
          summaries.set(pid, {
            id: pid,
            title: String(d.title || refData.title || 'Совместный проект'),
            author: String(d.author || ''),
            sheetCount: Number(d.settings?.sheetCount || 10),
            formatId: d.settings?.formatId || 'a5-half',
            role: 'editor',
            isShared: Boolean(d.isShared),
            updatedAtMs: toMillis(d.updatedAt),
          });
        }
      } catch {
        // Member may have been revoked; skip silently from list
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, membershipsPath);
  }

  return Array.from(summaries.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

/**
 * Persists a complete chapbook project to Firestore (creates parent project first,
 * then writes owner membership and all pages in batch).
 */
export async function createCloudProject(
  project: ChapbookProject,
  user: User
): Promise<ChapbookProject> {
  const uid = user.uid;
  const displayName = (user.displayName || 'Автор').slice(0, 80);
  const projectPath = `projects/${project.id}`;

  const cleanSettings = sanitizeSettingsForFirestore(project.settings);
  const projectDoc = {
    id: project.id,
    title: (project.title.trim() || 'Без названия').slice(0, 120),
    subtitle: String(project.subtitle || '').slice(0, 180),
    author: String(project.author || '').slice(0, 100),
    ownerId: uid,
    ownerName: displayName,
    shareCode: project.shareCode,
    isShared: Boolean(project.isShared),
    settings: cleanSettings,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, projectPath), projectDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, projectPath);
  }

  // Register owner membership + pages in batch (parent now exists in Firestore)
  const batchPath = `${projectPath}/pages`;
  try {
    const batch = writeBatch(db);
    const memberRef = doc(db, `projects/${project.id}/members/${uid}`);
    batch.set(memberRef, {
      uid,
      displayName,
      role: 'owner',
      inviteCode: project.shareCode,
      activePageNumber: 1,
      color: pickCollaboratorColor(uid),
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const page of project.pages) {
      const pageRef = doc(db, `projects/${project.id}/pages/page_${page.pageNumber}`);
      batch.set(pageRef, sanitizePagePayload(page, uid));
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, batchPath);
  }

  return {
    ...project,
    ownerId: uid,
    ownerName: displayName,
    settings: cleanSettings,
    isCloud: true,
    updatedAtMs: Date.now(),
  };
}

export async function updateCloudProjectFields(
  projectId: string,
  patch: Partial<{
    title: string;
    subtitle: string;
    author: string;
    isShared: boolean;
    shareCode: string;
    settings: BookletSettings;
  }>,
  uid: string
): Promise<void> {
  const path = `projects/${projectId}`;
  const updatePayload: Record<string, unknown> = {
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
  if (patch.title !== undefined) updatePayload.title = (patch.title.trim() || 'Без названия').slice(0, 120);
  if (patch.subtitle !== undefined) updatePayload.subtitle = patch.subtitle.slice(0, 180);
  if (patch.author !== undefined) updatePayload.author = patch.author.slice(0, 100);
  if (patch.isShared !== undefined) updatePayload.isShared = Boolean(patch.isShared);
  if (patch.shareCode !== undefined) updatePayload.shareCode = patch.shareCode;
  if (patch.settings !== undefined) updatePayload.settings = sanitizeSettingsForFirestore(patch.settings);

  try {
    await updateDoc(doc(db, path), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveCloudPage(
  projectId: string,
  page: ChapbookPage,
  uid: string
): Promise<void> {
  const path = `projects/${projectId}/pages/page_${page.pageNumber}`;
  try {
    await setDoc(doc(db, path), sanitizePagePayload(page, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncCloudPageResize(
  projectId: string,
  pages: ChapbookPage[],
  previousCount: number,
  uid: string
): Promise<void> {
  const path = `projects/${projectId}/pages`;
  try {
    const batch = writeBatch(db);
    for (const page of pages) {
      batch.set(doc(db, `${path}/page_${page.pageNumber}`), sanitizePagePayload(page, uid));
    }
    if (previousCount > pages.length) {
      for (let num = pages.length + 1; num <= previousCount; num += 1) {
        batch.delete(doc(db, `${path}/page_${num}`));
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function joinSharedCloudProject(
  projectId: string,
  inviteCode: string,
  user: User
): Promise<void> {
  const cleanId = projectId.trim();
  const cleanCode = inviteCode.trim().toUpperCase();
  const uid = user.uid;
  const displayName = (user.displayName || 'Соавтор').slice(0, 80);

  const memberDocPath = `projects/${cleanId}/members/${uid}`;
  try {
    await setDoc(doc(db, memberDocPath), {
      uid,
      displayName,
      role: 'editor',
      inviteCode: cleanCode,
      activePageNumber: 1,
      color: pickCollaboratorColor(uid),
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, memberDocPath);
  }

  // Now that we are a member, read project title and store in private memberships index
  const projPath = `projects/${cleanId}`;
  let title = 'Совместная микрокнижка';
  try {
    const projSnap = await getDoc(doc(db, projPath));
    if (projSnap.exists()) {
      title = String(projSnap.data().title || title).slice(0, 120);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, projPath);
  }

  const refPath = `users/${uid}/memberships/${cleanId}`;
  try {
    await setDoc(doc(db, refPath), {
      projectId: cleanId,
      title,
      role: 'editor',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, refPath);
  }
}

export async function updateCollaboratorActivePage(
  projectId: string,
  uid: string,
  activePageNumber: number,
  displayName: string
): Promise<void> {
  const path = `projects/${projectId}/members/${uid}`;
  try {
    await updateDoc(doc(db, path), {
      displayName: (displayName || 'Соавтор').slice(0, 80),
      activePageNumber: Math.round(clampNumber(activePageNumber, 1, 100)),
      color: pickCollaboratorColor(uid),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Presence updates are best-effort if member doc is being initialized
  }
}

export async function deleteCloudProjectById(projectId: string): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    // Best-effort cleanup of pages and members subcollections before deleting parent
    // (Firestore rules require owner access & existing parent during subcollection deletes)
    const cleanupBatch = writeBatch(db);
    let pendingOps = 0;

    try {
      const pagesSnap = await getDocs(query(collection(db, `${path}/pages`), limit(100)));
      pagesSnap.forEach((docSnap) => {
        cleanupBatch.delete(docSnap.ref);
        pendingOps += 1;
      });
    } catch {
      // Proceed to delete parent even if subcollection read fails
    }

    try {
      const membersSnap = await getDocs(query(collection(db, `${path}/members`), limit(50)));
      membersSnap.forEach((docSnap) => {
        cleanupBatch.delete(docSnap.ref);
        pendingOps += 1;
      });
    } catch {
      // Proceed to delete parent even if subcollection read fails
    }

    if (pendingOps > 0) {
      await cleanupBatch.commit();
    }

    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export type CloudSnapshotResult =
  | { status: 'missing' }
  | { status: 'error'; error: Error }
  | { status: 'ok'; project: ChapbookProject };

/**
 * Fetches the authoritative server snapshot of a cloud project (parent + pages)
 * for bidirectional local-mirror reconciliation. Uses getDocFromServer when possible
 * so deleted cloud projects are never falsely resurrected from SDK cache.
 */
export async function fetchCloudProjectSnapshot(
  projectId: string
): Promise<CloudSnapshotResult> {
  const projectPath = `projects/${projectId}`;
  const pagesPath = `${projectPath}/pages`;
  try {
    const projSnap = await getDocFromServer(doc(db, projectPath));
    if (!projSnap.exists()) {
      return { status: 'missing' };
    }
    const d = projSnap.data();
    const pagesSnap = await getDocs(query(collection(db, pagesPath), limit(100)));
    const pages: ChapbookPage[] = [];
    pagesSnap.forEach((docSnap) => {
      const pd = docSnap.data();
      pages.push({
        pageNumber: Number(pd.pageNumber || 1),
        kind: pd.kind || 'poem',
        title: String(pd.title || ''),
        epigraph: String(pd.epigraph || ''),
        body: String(pd.body || ''),
        footerNote: String(pd.footerNote || ''),
        style: pd.style || {},
        illustration: pd.illustration ? sanitizePageIllustration(pd.illustration, 220000) : null,
        updatedAtMs: toMillis(pd.updatedAt),
        updatedBy: String(pd.updatedBy || ''),
      });
    });
    pages.sort((a, b) => a.pageNumber - b.pageNumber);
    return {
      status: 'ok',
      project: {
        id: projSnap.id,
        title: String(d.title || 'Без названия'),
        subtitle: String(d.subtitle || ''),
        author: String(d.author || ''),
        ownerId: String(d.ownerId || ''),
        ownerName: String(d.ownerName || ''),
        shareCode: String(d.shareCode || ''),
        isShared: Boolean(d.isShared),
        settings: d.settings as BookletSettings,
        pages,
        isCloud: true,
        updatedAtMs: toMillis(d.updatedAt),
      },
    };
  } catch (err) {
    return { status: 'error', error: err instanceof Error ? err : new Error(String(err)) };
  }
}

export interface ProjectLiveCallbacks {
  onProjectUpdate: (
    meta: Omit<ChapbookProject, 'pages'>,
    updatedBy: string
  ) => void;
  onPagesUpdate: (pages: ChapbookPage[], lastUpdatedBy: string | null) => void;
  onMembersUpdate: (members: CollaboratorPresence[]) => void;
  onProjectDeleted?: () => void;
  onError: (err: Error) => void;
}

export function subscribeToLiveCloudProject(
  projectId: string,
  callbacks: ProjectLiveCallbacks
): () => void {
  const projectPath = `projects/${projectId}`;
  const pagesPath = `projects/${projectId}/pages`;
  const membersPath = `projects/${projectId}/members`;

  const unsubProject = onSnapshot(
    doc(db, projectPath),
    (snap) => {
      if (!snap.exists()) {
        if (!snap.metadata.fromCache) {
          callbacks.onProjectDeleted?.();
        }
        return;
      }
      const d = snap.data();
      callbacks.onProjectUpdate(
        {
          id: snap.id,
          title: String(d.title || 'Без названия'),
          subtitle: String(d.subtitle || ''),
          author: String(d.author || ''),
          ownerId: String(d.ownerId || ''),
          ownerName: String(d.ownerName || ''),
          shareCode: String(d.shareCode || ''),
          isShared: Boolean(d.isShared),
          settings: d.settings as BookletSettings,
          isCloud: true,
          updatedAtMs: toMillis(d.updatedAt),
        },
        String(d.updatedBy || '')
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, projectPath);
      } catch (e) {
        callbacks.onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );

  const unsubPages = onSnapshot(
    query(collection(db, pagesPath), limit(100)),
    (snap) => {
      const list: ChapbookPage[] = [];
      let lastUpdater: string | null = null;
      let maxUpdated = 0;

      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const ms = toMillis(d.updatedAt);
        if (ms >= maxUpdated) {
          maxUpdated = ms;
          lastUpdater = String(d.updatedBy || '');
        }
        list.push({
          pageNumber: Number(d.pageNumber || 1),
          kind: d.kind || 'poem',
          title: String(d.title || ''),
          epigraph: String(d.epigraph || ''),
          body: String(d.body || ''),
          footerNote: String(d.footerNote || ''),
          style: d.style || {},
          illustration: d.illustration ? sanitizePageIllustration(d.illustration, 220000) : null,
          updatedAtMs: ms,
          updatedBy: String(d.updatedBy || ''),
        });
      });

      list.sort((a, b) => a.pageNumber - b.pageNumber);
      if (list.length > 0) {
        callbacks.onPagesUpdate(list, lastUpdater);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, pagesPath);
      } catch (e) {
        callbacks.onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );

  const unsubMembers = onSnapshot(
    query(collection(db, membersPath), limit(30)),
    (snap) => {
      const members: CollaboratorPresence[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        members.push({
          uid: String(d.uid || docSnap.id),
          displayName: String(d.displayName || 'Участник'),
          role: d.role === 'owner' ? 'owner' : 'editor',
          activePageNumber: Number(d.activePageNumber || 1),
          color: String(d.color || '#C85A32'),
          updatedAtMs: toMillis(d.updatedAt),
        });
      });
      callbacks.onMembersUpdate(members);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, membersPath);
      } catch (e) {
        callbacks.onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );

  return () => {
    unsubProject();
    unsubPages();
    unsubMembers();
  };
}
