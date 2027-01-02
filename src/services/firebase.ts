import { initializeApp, SDK_VERSION, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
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
  increment,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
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
import {
  loadCustomFirebaseConfig,
  resolveFirebaseConfig,
  toFirebaseAppOptions,
  type FirebaseConfigSource,
  type FirebaseFileConfigLike,
} from '../utils/firebaseConfig';
import { isRunningStandaloneHtml } from '../utils/standaloneHtml';
import {
  computeCloudAccessStatus,
  findProjectRuleViolation,
  isValidCreatorEmail,
  normalizeCreatorEmail,
  summarizeProjectDocForRuleDebug,
  type AllowedCreatorEntry,
  type CloudAccessStatus,
  type CloudCreationMode,
} from '../utils/accessControl';
import {
  fromFirestoreUserDefaultsPayload,
  toFirestoreUserDefaultsPayload,
  type UserDefaultsProfile,
} from '../utils/userDefaults';
import type {
  A4AnchorPosition,
  A4CutMode,
  A4LayoutMode,
  A4ResizeStrategy,
  BookletSettings,
  ChapbookPage,
  ChapbookProject,
  CloudProjectSummary,
  CollaboratorPresence,
  CollaboratorRole,
  CreepMode,
  CutLineStyle,
} from '../types/chapbook';
import {
  clampNumber,
  isValidHexColor,
  sanitizePageIllustration,
  sanitizePageStyle,
} from '../utils/imposition';
import {
  generateInviteLinkKey,
  generateManualOneTimeCode,
  generatePublicViewKey,
  isValidCollaboratorRole,
  isValidInviteKeyFormat,
  isValidShareableRole,
  normalizeInviteKey,
  roleRank,
  type InviteKind,
  type InvitePreview,
  type ProjectInvite,
  type PublishedSharedViewSummary,
  type ShareableRole,
} from '../utils/collabRoles';
import {
  generateChatMessageId,
  MAX_CHAT_AUTHOR_NAME_LENGTH,
  MAX_CHAT_HISTORY,
  normalizeChatPageRef,
  sanitizeRecipientUids,
  sortChatMessagesChronological,
  validateChatDraft,
  type ChatAuthorRole,
  type ProjectChatMessage,
} from '../utils/projectChat';

// Optional bundled config: missing file in forks builds cleanly and falls back to env or local-only mode.
const bundledConfigModules = import.meta.glob<FirebaseFileConfigLike>(
  '../../firebase-applet-config.json',
  { eager: true, import: 'default' }
);
const bundledConfigFallback = Object.values(bundledConfigModules)[0] ?? null;

const envFirebaseConfig = {
  VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
  VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
  VITE_FIREBASE_MEASUREMENT_ID: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
  VITE_FIREBASE_FIRESTORE_DATABASE_ID: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
};

export const defaultFirebaseConfig = resolveFirebaseConfig(
  envFirebaseConfig,
  bundledConfigFallback
);

const customFirebaseConfig =
  typeof window !== 'undefined' && window.location?.protocol !== 'file:'
    ? loadCustomFirebaseConfig()
    : null;

export const resolvedFirebaseConfig = resolveFirebaseConfig(
  envFirebaseConfig,
  bundledConfigFallback,
  customFirebaseConfig
);

export const isCloudConfigured = resolvedFirebaseConfig !== null;
export const hasDefaultFirebaseConfig = defaultFirebaseConfig !== null;
export const isCustomFirebaseConfig = resolvedFirebaseConfig?.source === 'custom';
export const firebaseConfigSource: FirebaseConfigSource | 'none' = resolvedFirebaseConfig
  ? resolvedFirebaseConfig.source
  : 'none';
export const activeFirebaseProjectId: string = resolvedFirebaseConfig?.projectId || '';
export const activeFirestoreDatabaseId: string =
  resolvedFirebaseConfig?.firestoreDatabaseId || '(default)';

const app: FirebaseApp | null = resolvedFirebaseConfig
  ? initializeApp(toFirebaseAppOptions(resolvedFirebaseConfig))
  : null;

const rawAppCheckSiteKey =
  typeof import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY === 'string'
    ? import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY.trim()
    : '';
const isValidAppCheckKey =
  rawAppCheckSiteKey.length >= 16 &&
  !/^(YOUR_|MY_|REPLACE_|TODO_|PLACEHOLDER_|-|none|n\/a)/i.test(rawAppCheckSiteKey);

if (
  app &&
  isValidAppCheckKey &&
  typeof window !== 'undefined' &&
  window.location?.protocol !== 'file:' &&
  !isRunningStandaloneHtml()
) {
  void import('firebase/app-check')
    .then(({ initializeAppCheck, ReCaptchaEnterpriseProvider }) => {
      try {
        initializeAppCheck(app, {
          provider: new ReCaptchaEnterpriseProvider(rawAppCheckSiteKey),
          isTokenAutoRefreshEnabled: true,
        });
      } catch {
        // Ignore duplicate App Check initialization in HMR/strict mode
      }
    })
    .catch(() => {
      // Optional App Check failed to load; Firebase Auth/Firestore continue working normally
    });
}

function initResilientFirestore(firebaseApp: FirebaseApp, databaseId?: string): Firestore {
  try {
    return initializeFirestore(
      firebaseApp,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId
    );
  } catch {
    return databaseId ? getFirestore(firebaseApp, databaseId) : getFirestore(firebaseApp);
  }
}

export const db: Firestore = app
  ? initResilientFirestore(app, resolvedFirebaseConfig?.firestoreDatabaseId)
  : (null as unknown as Firestore);
export const auth: Auth = app ? getAuth(app) : (null as unknown as Auth);
const googleProvider = app ? new GoogleAuthProvider() : null;
if (googleProvider) {
  googleProvider.setCustomParameters({ prompt: 'select_account' });
}

export function subscribeToAuthState(callback: (user: User | null) => void): () => void {
  if (!app || !auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

/**
 * Returns the Firebase ID token for the currently signed-in verified Google user
 * (never returns a token for anonymous guests or signed-out sessions).
 */
export async function getCurrentUserIdToken(forceRefresh = false): Promise<string | null> {
  if (!app || !auth) return null;
  const user = auth.currentUser;
  if (!user || user.isAnonymous || !user.emailVerified) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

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
  ruleDebug?: string;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  ruleDebug?: string
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerIds:
        auth?.currentUser?.providerData?.map((provider) => provider.providerId) || [],
    },
    operationType,
    path,
    ...(ruleDebug ? { ruleDebug } : {}),
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate Connection to Firestore on boot (skipped in offline file:// or local-only mode)
async function testConnection() {
  if (!isCloudConfigured || !db) return;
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
  if (!isCloudConfigured || !auth || !googleProvider) {
    throw new Error('CLOUD_NOT_CONFIGURED');
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

/**
 * Signs in a guest collaborator via Firebase Anonymous Auth (no Google account required).
 * Requires Anonymous provider to be enabled in Firebase Console.
 */
export async function signInAnonymouslyAsGuest(displayName: string): Promise<User> {
  if (!isCloudConfigured || !auth) {
    throw new Error('CLOUD_NOT_CONFIGURED');
  }
  const cleanName = displayName.trim().slice(0, 80) || 'Гость';
  const result = await signInAnonymously(auth);
  try {
    await updateProfile(result.user, { displayName: cleanName });
  } catch {
    // Profile displayName update is best-effort; caller also passes cleanName into member doc
  }
  return result.user;
}

export async function signOutUser(): Promise<void> {
  if (!isCloudConfigured || !auth) return;
  await signOut(auth);
}

/**
 * Fetches current user's cloud project creation permissions (admins/{uid}, appConfig/access, own allowedCreators/{email}).
 * Always fails closed to 'allowlist' when /appConfig/access does not exist yet or cannot be read.
 */
export async function fetchCloudAccessStatus(
  user: User | null,
  options?: { preferServer?: boolean }
): Promise<CloudAccessStatus> {
  if (!isCloudConfigured || !db) {
    return computeCloudAccessStatus({
      isCloudConfigured: false,
      isSignedIn: false,
      isAnonymous: false,
      isEmailVerified: false,
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: false,
    });
  }
  if (!user) {
    return computeCloudAccessStatus({
      isCloudConfigured: true,
      isSignedIn: false,
      isAnonymous: false,
      isEmailVerified: false,
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: false,
    });
  }
  if (user.isAnonymous || !user.emailVerified) {
    return computeCloudAccessStatus({
      isCloudConfigured: true,
      isSignedIn: true,
      isAnonymous: user.isAnonymous,
      isEmailVerified: user.emailVerified,
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: false,
    });
  }

  const preferServer = options?.preferServer ?? true;
  const readFresh = async (ref: ReturnType<typeof doc>) => {
    if (preferServer) {
      try {
        return await getDocFromServer(ref);
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
        // Offline/network unavailable: gracefully fall back to local persistent cache
        if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
          return await getDoc(ref);
        }
        throw err;
      }
    }
    return await getDoc(ref);
  };

  const emailKey = user.email && isValidCreatorEmail(user.email)
    ? normalizeCreatorEmail(user.email)
    : '';

  const [adminRes, configRes, allowRes] = await Promise.allSettled([
    readFresh(doc(db, 'admins', user.uid)),
    readFresh(doc(db, 'appConfig', 'access')),
    emailKey ? readFresh(doc(db, 'allowedCreators', emailKey)) : Promise.resolve(null),
  ]);

  if (adminRes.status === 'rejected') {
    console.warn('Could not verify admin access:', adminRes.reason);
  }
  if (configRes.status === 'rejected') {
    console.warn('Could not read appConfig/access:', configRes.reason);
  }
  if (allowRes.status === 'rejected') {
    console.warn('Could not check creator allowlist:', allowRes.reason);
  }

  const isAdmin =
    adminRes.status === 'fulfilled' && adminRes.value !== null && adminRes.value.exists();
  const creationMode: CloudCreationMode =
    configRes.status === 'fulfilled' &&
    configRes.value !== null &&
    configRes.value.exists() &&
    configRes.value.data().creationMode === 'open'
      ? 'open'
      : 'allowlist';
  const isAllowlisted =
    allowRes.status === 'fulfilled' &&
    allowRes.value !== null &&
    allowRes.value.exists() &&
    allowRes.value.data().enabled === true;

  const checkError =
    adminRes.status === 'rejected' ||
    configRes.status === 'rejected' ||
    (Boolean(emailKey) && allowRes.status === 'rejected');

  return computeCloudAccessStatus({
    isCloudConfigured: true,
    isSignedIn: true,
    isAnonymous: false,
    isEmailVerified: true,
    loaded: true,
    isAdmin,
    creationMode,
    isAllowlisted,
    checkError,
  });
}

export async function listAllowedCreators(): Promise<AllowedCreatorEntry[]> {
  if (!isCloudConfigured || !db) return [];
  const path = 'allowedCreators';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    const items: AllowedCreatorEntry[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      items.push({
        email: String(d.email || docSnap.id),
        enabled: Boolean(d.enabled),
        note: String(d.note || ''),
        addedBy: String(d.addedBy || ''),
        createdAtMs: toMillis(d.createdAt),
        updatedAtMs: toMillis(d.updatedAt),
      });
    });
    items.sort((a, b) => a.email.localeCompare(b.email));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertAllowedCreator(
  input: { email: string; enabled: boolean; note: string },
  adminUid: string
): Promise<AllowedCreatorEntry> {
  if (!isCloudConfigured || !db) {
    throw new Error('CLOUD_NOT_CONFIGURED');
  }
  const emailKey = normalizeCreatorEmail(input.email);
  if (!isValidCreatorEmail(emailKey)) {
    throw new Error('INVALID_EMAIL');
  }
  const cleanNote = input.note.trim().slice(0, 120);
  const path = `allowedCreators/${emailKey}`;
  const ref = doc(db, 'allowedCreators', emailKey);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        enabled: Boolean(input.enabled),
        note: cleanNote,
        updatedAt: serverTimestamp(),
      });
      const d = existingSnap.data();
      return {
        email: emailKey,
        enabled: Boolean(input.enabled),
        note: cleanNote,
        addedBy: String(d.addedBy || adminUid),
        createdAtMs: toMillis(d.createdAt),
        updatedAtMs: Date.now(),
      };
    }

    await setDoc(ref, {
      email: emailKey,
      enabled: Boolean(input.enabled),
      note: cleanNote,
      addedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      email: emailKey,
      enabled: Boolean(input.enabled),
      note: cleanNote,
      addedBy: adminUid,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAllowedCreator(email: string): Promise<void> {
  if (!isCloudConfigured || !db) {
    throw new Error('CLOUD_NOT_CONFIGURED');
  }
  const emailKey = normalizeCreatorEmail(email);
  if (!isValidCreatorEmail(emailKey)) {
    throw new Error('INVALID_EMAIL');
  }
  const path = `allowedCreators/${emailKey}`;
  try {
    await deleteDoc(doc(db, 'allowedCreators', emailKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateCloudCreationMode(
  mode: CloudCreationMode,
  adminUid: string
): Promise<void> {
  if (!isCloudConfigured || !db) {
    throw new Error('CLOUD_NOT_CONFIGURED');
  }
  const path = 'appConfig/access';
  try {
    await setDoc(doc(db, 'appConfig', 'access'), {
      creationMode: mode,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const VALID_CREEP_MODES: readonly CreepMode[] = ['shift-content', 'trim-width'];
const VALID_CUT_LINE_STYLES: readonly CutLineStyle[] = [
  'dotted',
  'dashed',
  'dash-dot',
  'solid',
  'corner-ticks',
  'none',
];
const VALID_LAYOUT_MODES: readonly A4LayoutMode[] = ['repeat-columns', 'strip', 'grid'];
const VALID_ANCHORS: readonly A4AnchorPosition[] = [
  'center',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
];
const VALID_CUT_MODES: readonly A4CutMode[] = ['shared-cut', 'with-bleed'];
const VALID_RESIZE_STRATEGIES: readonly A4ResizeStrategy[] = ['pad-margins', 'reflow'];

function sanitizeSettingsForFirestore(s: BookletSettings): BookletSettings {
  const out: BookletSettings = {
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

  if (s.creepMode && VALID_CREEP_MODES.includes(s.creepMode)) {
    out.creepMode = s.creepMode;
  }
  if (s.cutLineStyle && VALID_CUT_LINE_STYLES.includes(s.cutLineStyle)) {
    out.cutLineStyle = s.cutLineStyle;
  }
  if (typeof s.cutLineWidthPt === 'number' && Number.isFinite(s.cutLineWidthPt)) {
    out.cutLineWidthPt = clampNumber(s.cutLineWidthPt, 0.1, 1.5);
  }
  if (typeof s.cutLineGapPt === 'number' && Number.isFinite(s.cutLineGapPt)) {
    out.cutLineGapPt = clampNumber(s.cutLineGapPt, 0.3, 10);
  }
  if (typeof s.cutLineStyleVersion === 'number' && Number.isFinite(s.cutLineStyleVersion)) {
    out.cutLineStyleVersion = Math.round(clampNumber(s.cutLineStyleVersion, 1, 10));
  }
  if (typeof s.cutLinesExtendToMargin === 'boolean') {
    out.cutLinesExtendToMargin = s.cutLinesExtendToMargin;
  }
  if (typeof s.printerMarginMm === 'number' && Number.isFinite(s.printerMarginMm)) {
    out.printerMarginMm = clampNumber(s.printerMarginMm, 0, 25);
  }
  if (typeof s.nupUsePrinterMarginsAsPageMargins === 'boolean') {
    out.nupUsePrinterMarginsAsPageMargins = s.nupUsePrinterMarginsAsPageMargins;
  }
  if (typeof s.nupGapMm === 'number' && Number.isFinite(s.nupGapMm)) {
    out.nupGapMm = clampNumber(s.nupGapMm, 0, 15);
  }
  if (typeof s.nupStripMode === 'boolean') {
    out.nupStripMode = s.nupStripMode;
  }
  if (s.nupLayoutMode && VALID_LAYOUT_MODES.includes(s.nupLayoutMode)) {
    out.nupLayoutMode = s.nupLayoutMode;
  }
  if (typeof s.nupCopies === 'number' && Number.isFinite(s.nupCopies)) {
    out.nupCopies = Math.round(clampNumber(s.nupCopies, 1, 100));
  }
  if (s.nupAnchor && VALID_ANCHORS.includes(s.nupAnchor)) {
    out.nupAnchor = s.nupAnchor;
  }
  if (typeof s.nupAnchorOffsetXMm === 'number' && Number.isFinite(s.nupAnchorOffsetXMm)) {
    out.nupAnchorOffsetXMm = clampNumber(s.nupAnchorOffsetXMm, 0, 250);
  }
  if (typeof s.nupAnchorOffsetYMm === 'number' && Number.isFinite(s.nupAnchorOffsetYMm)) {
    out.nupAnchorOffsetYMm = clampNumber(s.nupAnchorOffsetYMm, 0, 200);
  }
  if (s.nupCutMode && VALID_CUT_MODES.includes(s.nupCutMode)) {
    out.nupCutMode = s.nupCutMode;
  }
  if (typeof s.nupSharedCutInnerLine === 'boolean') {
    out.nupSharedCutInnerLine = s.nupSharedCutInnerLine;
  }
  if (typeof s.nupSharedCutOuterBleed === 'boolean') {
    out.nupSharedCutOuterBleed = s.nupSharedCutOuterBleed;
  }
  if (s.resizeStrategy && VALID_RESIZE_STRATEGIES.includes(s.resizeStrategy)) {
    out.resizeStrategy = s.resizeStrategy;
  }
  if (typeof s.headingFont === 'string' && s.headingFont.trim().length > 0) {
    out.headingFont = s.headingFont.trim().slice(0, 64);
  }
  if (
    typeof s.signatureSizePages === 'number' &&
    [0, 8, 12, 16, 20, 24].includes(s.signatureSizePages)
  ) {
    out.signatureSizePages = s.signatureSizePages;
  }

  return out;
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

function toNullableMillis(ts: unknown): number | null {
  if (ts === null || ts === undefined) return null;
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return null;
}

const PRESENCE_COLORS = ['#C85A32', '#2E7D6B', '#4F6CD9', '#B36B1F', '#8E54B5', '#2F8A9C'];

export function pickCollaboratorColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return PRESENCE_COLORS[hash % PRESENCE_COLORS.length];
}

function mapInviteDoc(id: string, d: Record<string, unknown>): ProjectInvite {
  const kind: InviteKind = d.kind === 'code' ? 'code' : 'link';
  const role: ShareableRole = isValidShareableRole(d.role) ? d.role : 'viewer';
  return {
    key: String(d.key || id),
    kind,
    role,
    label: String(d.label || ''),
    enabled: Boolean(d.enabled),
    allowAnonymous: Boolean(d.allowAnonymous),
    maxUses: Number(d.maxUses || 0),
    usedCount: Number(d.usedCount || 0),
    expiresAtMs: toNullableMillis(d.expiresAt),
    createdBy: String(d.createdBy || ''),
    createdAtMs: toMillis(d.createdAt),
    updatedAtMs: toMillis(d.updatedAt),
  };
}

export async function listUserCloudProjects(
  uid: string,
  options?: { isAdmin?: boolean }
): Promise<CloudProjectSummary[]> {
  if (!isCloudConfigured || !db) return [];
  const summaries = new Map<string, CloudProjectSummary>();
  const projectsPath = 'projects';

  // Fast path for verified admins: a single bounded scan covers owned, shared, and workspace projects
  // (avoids redundant ownedQuery + memberships N+1 reads on every refresh).
  if (options?.isAdmin) {
    try {
      const allSnap = await getDocs(query(collection(db, projectsPath), limit(80)));
      allSnap.forEach((docSnap) => {
        const d = docSnap.data();
        const ownerId = String(d.ownerId || '');
        summaries.set(docSnap.id, {
          id: docSnap.id,
          title: String(d.title || 'Без названия'),
          author: String(d.author || ''),
          sheetCount: Number(d.settings?.sheetCount || 10),
          formatId: d.settings?.formatId || 'a5-half',
          role: 'owner',
          isShared: Boolean(d.isShared),
          ownerId,
          ownerName: String(d.ownerName || ''),
          ...(ownerId !== uid ? { isAdminView: true } : {}),
          createdAtMs: toMillis(d.createdAt),
          updatedAtMs: toMillis(d.updatedAt),
        });
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, projectsPath);
    }
    return Array.from(summaries.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  // 1. Owned projects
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
        ownerId: String(d.ownerId || uid),
        ownerName: String(d.ownerName || ''),
        createdAtMs: toMillis(d.createdAt),
        updatedAtMs: toMillis(d.updatedAt),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, projectsPath);
  }

  // 2. Shared memberships (always resolve authoritative role from /members/{uid})
  const membershipsPath = `users/${uid}/memberships`;
  try {
    const memSnap = await getDocs(query(collection(db, membershipsPath), limit(40)));
    for (const refDoc of memSnap.docs) {
      const refData = refDoc.data();
      const pid = String(refData.projectId || refDoc.id);
      if (summaries.has(pid)) continue;
      try {
        const [projSnap, memberSnap] = await Promise.all([
          getDoc(doc(db, 'projects', pid)),
          getDoc(doc(db, `projects/${pid}/members/${uid}`)),
        ]);
        if (projSnap.exists() && memberSnap.exists()) {
          const d = projSnap.data();
          const md = memberSnap.data();
          const role: CollaboratorRole = isValidCollaboratorRole(md.role) ? md.role : 'viewer';
          summaries.set(pid, {
            id: pid,
            title: String(d.title || refData.title || 'Совместный проект'),
            author: String(d.author || ''),
            sheetCount: Number(d.settings?.sheetCount || 10),
            formatId: d.settings?.formatId || 'a5-half',
            role,
            isShared: Boolean(d.isShared),
            ownerId: String(d.ownerId || ''),
            ownerName: String(d.ownerName || ''),
            createdAtMs: toMillis(d.createdAt),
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
 * then writes owner membership without any invite secret and all pages in batch).
 */
export async function createCloudProject(
  project: ChapbookProject,
  user: User
): Promise<ChapbookProject> {
  if (!isCloudConfigured || !db) {
    throw new Error('CLOUD_NOT_CONFIGURED');
  }
  const uid = user.uid;
  const displayName = (user.displayName || 'Автор').slice(0, 80);
  const projectPath = `projects/${project.id}`;

  const cleanSettings = sanitizeSettingsForFirestore(project.settings);
  // Legacy shareCode field is retained strictly as a non-authorizing placeholder matching regex rules
  const legacyPlaceholder = (project.shareCode || 'INVITEONLY').replace(/[^A-Z0-9]/g, '').slice(0, 16) || 'INVITEONLY';
  const projectDoc = {
    id: project.id,
    title: (project.title.trim() || 'Без названия').slice(0, 120),
    subtitle: String(project.subtitle || '').slice(0, 180),
    author: String(project.author || '').slice(0, 100),
    ownerId: uid,
    ownerName: displayName,
    shareCode: legacyPlaceholder.length >= 6 ? legacyPlaceholder : 'INVITEONLY',
    isShared: Boolean(project.isShared),
    settings: cleanSettings,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const violation = findProjectRuleViolation(projectDoc, uid);
  if (violation) {
    throw new Error(`PROJECT_RULE_VIOLATION: ${violation}`);
  }

  try {
    await setDoc(doc(db, projectPath), projectDoc);
  } catch (error) {
    let existing: 'true' | 'false' | 'denied' | 'err' = 'err';
    let sameOwner: boolean | undefined;
    try {
      const snap = await getDocFromServer(doc(db, projectPath));
      if (snap.exists()) {
        existing = 'true';
        sameOwner = String(snap.data().ownerId || '') === uid;
      } else {
        existing = 'false';
      }
    } catch (probeErr) {
      const probeMsg = probeErr instanceof Error ? probeErr.message.toLowerCase() : String(probeErr).toLowerCase();
      existing =
        probeMsg.includes('permission') || probeMsg.includes('insufficient')
          ? 'denied'
          : 'err';
    }
    let adminDoc: 'true' | 'false' | 'denied' | 'err' = 'err';
    try {
      const admSnap = await getDocFromServer(doc(db, 'admins', uid));
      adminDoc = admSnap.exists() ? 'true' : 'false';
    } catch (admErr) {
      const admMsg = admErr instanceof Error ? admErr.message.toLowerCase() : String(admErr).toLowerCase();
      adminDoc =
        admMsg.includes('permission') || admMsg.includes('insufficient')
          ? 'denied'
          : 'err';
    }
    const errCode =
      error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        ? error.code
        : undefined;
    const tokenMeta: {
      emailVerified?: boolean;
      hasEmail?: boolean;
      provider?: string;
      existing: 'true' | 'false' | 'denied' | 'err';
      sameOwner?: boolean;
      adminDoc: 'true' | 'false' | 'denied' | 'err';
      sameCurUid: boolean;
      tokenMatchesUid?: boolean;
      expInSec?: number;
      errCode?: string;
      standalone: boolean;
      sdkVersion: string;
    } = {
      existing,
      ...(sameOwner !== undefined ? { sameOwner } : {}),
      adminDoc,
      sameCurUid: auth?.currentUser?.uid === uid,
      ...(errCode ? { errCode } : {}),
      standalone: isRunningStandaloneHtml(),
      sdkVersion: SDK_VERSION,
    };
    try {
      const tokenResult = await user.getIdTokenResult();
      tokenMeta.emailVerified = Boolean(tokenResult.claims.email_verified);
      tokenMeta.hasEmail =
        typeof tokenResult.claims.email === 'string' && tokenResult.claims.email.length > 0;
      tokenMeta.provider = String(tokenResult.signInProvider || '');
      const claimSub = tokenResult.claims.sub || tokenResult.claims.user_id;
      if (typeof claimSub === 'string') {
        tokenMeta.tokenMatchesUid = claimSub === uid;
      }
      const expMs = Date.parse(tokenResult.expirationTime);
      if (Number.isFinite(expMs)) {
        tokenMeta.expInSec = Math.round((expMs - Date.now()) / 1000);
      }
    } catch {
      // Keep non-token diagnostics even if ID token inspection fails
    }
    const ruleDebug = summarizeProjectDocForRuleDebug(projectDoc, tokenMeta);
    handleFirestoreError(error, OperationType.CREATE, projectPath, ruleDebug);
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
    shareCode: projectDoc.shareCode,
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

/**
 * Restricted text-only page update for the `editor` role.
 * Matches firestore.rules affectedKeys allowlist strictly.
 */
export async function saveCloudPageTextOnly(
  projectId: string,
  page: ChapbookPage,
  uid: string
): Promise<void> {
  const path = `projects/${projectId}/pages/page_${page.pageNumber}`;
  try {
    await updateDoc(doc(db, path), {
      title: String(page.title || '').slice(0, 200),
      epigraph: String(page.epigraph || '').slice(0, 500),
      body: String(page.body || '').slice(0, 12000),
      footerNote: String(page.footerNote || '').slice(0, 200),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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

// --- Invite Management (Owner Only) ---

export async function listProjectInvites(projectId: string): Promise<ProjectInvite[]> {
  const path = `projects/${projectId}/invites`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    const list: ProjectInvite[] = [];
    snap.forEach((docSnap) => {
      list.push(mapInviteDoc(docSnap.id, docSnap.data()));
    });
    return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface CreateInviteOptions {
  kind: InviteKind;
  role: ShareableRole;
  label?: string;
  allowAnonymous?: boolean;
  maxUses?: number; // 0 = unlimited for link; 1..10 for code (default 1)
  expiresAtMs?: number | null;
}

export async function createProjectInvite(
  projectId: string,
  opts: CreateInviteOptions,
  ownerUid: string
): Promise<ProjectInvite> {
  const key = opts.kind === 'code' ? generateManualOneTimeCode() : generateInviteLinkKey();
  const maxUses =
    opts.kind === 'code'
      ? Math.round(clampNumber(opts.maxUses ?? 1, 1, 10))
      : Math.round(clampNumber(opts.maxUses ?? 0, 0, 50));
  const label = String(opts.label || '').trim().slice(0, 60);
  const allowAnonymous = Boolean(opts.allowAnonymous);
  const expiresAt =
    typeof opts.expiresAtMs === 'number' && Number.isFinite(opts.expiresAtMs)
      ? Timestamp.fromMillis(opts.expiresAtMs)
      : null;

  const path = `projects/${projectId}/invites/${key}`;
  try {
    await setDoc(doc(db, path), {
      key,
      kind: opts.kind,
      role: opts.role,
      label,
      enabled: true,
      allowAnonymous,
      maxUses,
      usedCount: 0,
      expiresAt,
      createdBy: ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      key,
      kind: opts.kind,
      role: opts.role,
      label,
      enabled: true,
      allowAnonymous,
      maxUses,
      usedCount: 0,
      expiresAtMs: opts.expiresAtMs ?? null,
      createdBy: ownerUid,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProjectInvite(
  projectId: string,
  inviteKey: string,
  patch: Partial<{
    label: string;
    enabled: boolean;
    allowAnonymous: boolean;
    maxUses: number;
    expiresAtMs: number | null;
  }>
): Promise<void> {
  const cleanKey = normalizeInviteKey(inviteKey);
  const path = `projects/${projectId}/invites/${cleanKey}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.label !== undefined) payload.label = patch.label.trim().slice(0, 60);
  if (patch.enabled !== undefined) payload.enabled = Boolean(patch.enabled);
  if (patch.allowAnonymous !== undefined) payload.allowAnonymous = Boolean(patch.allowAnonymous);
  if (patch.maxUses !== undefined) payload.maxUses = Math.round(clampNumber(patch.maxUses, 0, 50));
  if (patch.expiresAtMs !== undefined) {
    payload.expiresAt =
      typeof patch.expiresAtMs === 'number' && Number.isFinite(patch.expiresAtMs)
        ? Timestamp.fromMillis(patch.expiresAtMs)
        : null;
  }

  try {
    await updateDoc(doc(db, path), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProjectInvite(
  projectId: string,
  inviteKey: string
): Promise<void> {
  const cleanKey = normalizeInviteKey(inviteKey);
  const path = `projects/${projectId}/invites/${cleanKey}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Atomically replaces an invite key with a fresh secret carrying the same role, kind,
 * label, and expiration duration (revoking the old secret immediately).
 */
export async function rotateProjectInvite(
  projectId: string,
  oldInvite: ProjectInvite,
  ownerUid: string
): Promise<ProjectInvite> {
  const newKey =
    oldInvite.kind === 'code' ? generateManualOneTimeCode() : generateInviteLinkKey();
  const durationMs =
    oldInvite.expiresAtMs !== null
      ? Math.max(60 * 60 * 1000, oldInvite.expiresAtMs - oldInvite.createdAtMs)
      : null;
  const nextExpiresAtMs = durationMs !== null ? Date.now() + durationMs : null;
  const maxUses =
    oldInvite.kind === 'code'
      ? Math.round(clampNumber(oldInvite.maxUses || 1, 1, 10))
      : Math.round(clampNumber(oldInvite.maxUses || 0, 0, 50));

  const newRef = doc(db, `projects/${projectId}/invites/${newKey}`);
  const oldRef = doc(db, `projects/${projectId}/invites/${oldInvite.key}`);
  const batchPath = `projects/${projectId}/invites`;
  try {
    const batch = writeBatch(db);
    batch.set(newRef, {
      key: newKey,
      kind: oldInvite.kind,
      role: oldInvite.role,
      label: oldInvite.label,
      enabled: true,
      allowAnonymous: Boolean(oldInvite.allowAnonymous),
      maxUses,
      usedCount: 0,
      expiresAt: nextExpiresAtMs !== null ? Timestamp.fromMillis(nextExpiresAtMs) : null,
      createdBy: ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.delete(oldRef);
    await batch.commit();
    const now = Date.now();
    return {
      key: newKey,
      kind: oldInvite.kind,
      role: oldInvite.role,
      label: oldInvite.label,
      enabled: true,
      allowAnonymous: Boolean(oldInvite.allowAnonymous),
      maxUses,
      usedCount: 0,
      expiresAtMs: nextExpiresAtMs,
      createdBy: ownerUid,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, batchPath);
  }
}

/**
 * Exact-key lookup to preview invite role/status without exposing project content.
 */
export async function inspectProjectInvite(
  projectId: string,
  rawInviteKey: string
): Promise<InvitePreview> {
  const cleanId = projectId.trim();
  const cleanKey = normalizeInviteKey(rawInviteKey);
  if (!cleanId || !isValidInviteKeyFormat(cleanKey)) {
    throw new Error('INVALID_INVITE_FORMAT');
  }
  const path = `projects/${cleanId}/invites/${cleanKey}`;
  try {
    const snap = await getDocFromServer(doc(db, path));
    if (!snap.exists()) {
      throw new Error('INVITE_NOT_FOUND');
    }
    const inv = mapInviteDoc(snap.id, snap.data());
    return {
      projectId: cleanId,
      key: inv.key,
      kind: inv.kind,
      role: inv.role,
      label: inv.label,
      enabled: inv.enabled,
      allowAnonymous: Boolean(inv.allowAnonymous),
      maxUses: inv.maxUses,
      usedCount: inv.usedCount,
      expiresAtMs: inv.expiresAtMs,
    };
  } catch (error) {
    if (error instanceof Error && (error.message === 'INVALID_INVITE_FORMAT' || error.message === 'INVITE_NOT_FOUND')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Atomically redeems a role-scoped invite link key or short one-time manual code.
 * Stores the invite key ONLY inside the user's private `/users/{uid}/memberships/{projectId}`
 * doc — never in the shared `/projects/{projectId}/members/{uid}` collection.
 */
export async function joinProjectWithInvite(
  projectId: string,
  rawInviteKey: string,
  user: User,
  displayNameOverride?: string
): Promise<{ role: ShareableRole; upgraded: boolean }> {
  const cleanId = projectId.trim();
  const cleanKey = normalizeInviteKey(rawInviteKey);
  if (!cleanId || !isValidInviteKeyFormat(cleanKey)) {
    throw new Error('INVALID_INVITE_FORMAT');
  }

  const uid = user.uid;
  const displayName = (displayNameOverride?.trim() || user.displayName || (user.isAnonymous ? 'Гость' : 'Участник')).slice(0, 80);

  // 1. Validate invite via exact-key read (rules enforce enabled, unexpired, unused, allowAnonymous)
  const preview = await inspectProjectInvite(cleanId, cleanKey);

  // 2. Check if user is already a member (to handle role upgrade vs initial join)
  let existingRole: CollaboratorRole | null = null;
  try {
    const existingMember = await getDoc(doc(db, `projects/${cleanId}/members/${uid}`));
    if (existingMember.exists()) {
      const r = existingMember.data().role;
      if (isValidCollaboratorRole(r)) existingRole = r;
    }
  } catch {
    existingRole = null;
  }

  if (existingRole === 'owner') {
    return { role: preview.role, upgraded: false };
  }
  if (existingRole && roleRank(existingRole) >= roleRank(preview.role)) {
    throw new Error('ALREADY_HAS_EQUAL_OR_HIGHER_ROLE');
  }

  const upgraded = Boolean(existingRole);
  const memberRef = doc(db, `projects/${cleanId}/members/${uid}`);
  const membershipRef = doc(db, `users/${uid}/memberships/${cleanId}`);
  const inviteRef = doc(db, `projects/${cleanId}/invites/${cleanKey}`);
  const batchPath = `projects/${cleanId}/members/${uid}`;

  try {
    const batch = writeBatch(db);
    if (upgraded) {
      batch.update(memberRef, {
        displayName,
        role: preview.role,
        color: pickCollaboratorColor(uid),
        updatedAt: serverTimestamp(),
      });
    } else {
      const memberDoc: Record<string, unknown> = {
        uid,
        displayName,
        role: preview.role,
        activePageNumber: 1,
        color: pickCollaboratorColor(uid),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (user.isAnonymous) {
        memberDoc.isGuest = true;
      }
      batch.set(memberRef, memberDoc);
    }

    batch.set(membershipRef, {
      projectId: cleanId,
      title: 'Совместная микрокнижка',
      role: preview.role,
      joinedInviteKey: cleanKey,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Always increment usedCount atomically so owners see accurate stats and maxUses is enforced
    batch.update(inviteRef, {
      usedCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, batchPath);
  }

  // 3. Best-effort sync of real project title into private membership index
  try {
    const projSnap = await getDoc(doc(db, `projects/${cleanId}`));
    if (projSnap.exists()) {
      const title = String(projSnap.data().title || 'Совместная микрокнижка').slice(0, 120);
      await updateDoc(membershipRef, {
        title,
        role: preview.role,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal: title will refresh on next open
  }

  return { role: preview.role, upgraded };
}

export async function updateCollaboratorRole(
  projectId: string,
  memberUid: string,
  newRole: ShareableRole
): Promise<void> {
  const path = `projects/${projectId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, path), {
      role: newRole,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeCollaborator(
  projectId: string,
  memberUid: string
): Promise<void> {
  const path = `projects/${projectId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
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
      displayName: (displayName || 'Участник').slice(0, 80),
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
    // Clean up any published read-only snapshots owned by this user for this project
    const currentUid = auth.currentUser?.uid;
    if (currentUid) {
      try {
        const viewsSnap = await getDocs(
          query(
            collection(db, 'sharedViews'),
            where('ownerId', '==', currentUid),
            where('projectId', '==', projectId),
            limit(10)
          )
        );
        for (const viewDoc of viewsSnap.docs) {
          await deletePublicSharedView(viewDoc.id);
        }
      } catch {
        // Proceed with project deletion even if snapshot cleanup fails
      }
    }

    const cleanupBatch = writeBatch(db);
    let pendingOps = 0;

    for (const [sub, maxDocs] of [
      ['pages', 100],
      ['invites', 50],
      ['members', 50],
      ['messages', 100],
    ] as const) {
      try {
        const snap = await getDocs(query(collection(db, `${path}/${sub}`), limit(maxDocs)));
        snap.forEach((docSnap) => {
          cleanupBatch.delete(docSnap.ref);
          pendingOps += 1;
        });
      } catch {
        // Proceed even if a subcollection read fails
      }
    }

    if (pendingOps > 0) {
      await cleanupBatch.commit();
    }

    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Unauthenticated Read-Only Published Snapshots (/sharedViews/{shareKey}) ---

export async function listPublishedSharedViewsForProject(
  projectId: string,
  ownerUid: string
): Promise<PublishedSharedViewSummary[]> {
  const path = 'sharedViews';
  try {
    const snap = await getDocs(
      query(
        collection(db, path),
        where('ownerId', '==', ownerUid),
        where('projectId', '==', projectId),
        limit(10)
      )
    );
    const items: PublishedSharedViewSummary[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      items.push({
        shareKey: String(d.shareKey || docSnap.id),
        projectId: String(d.projectId || projectId),
        ownerId: String(d.ownerId || ownerUid),
        title: String(d.title || 'Без названия'),
        author: String(d.author || ''),
        pageCount: Number(d.pageCount || 4),
        publishedAtMs: toMillis(d.publishedAt),
        updatedAtMs: toMillis(d.updatedAt),
      });
    });
    return items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Creates or refreshes an unauthenticated read-only published snapshot.
 * Pages are written into `/sharedViews/{shareKey}/pages/{pageId}` to avoid the 1MB doc limit.
 */
export async function publishPublicSharedView(
  project: ChapbookProject,
  ownerUser: User,
  existingShareKey?: string
): Promise<PublishedSharedViewSummary> {
  const shareKey = existingShareKey ? normalizeInviteKey(existingShareKey) : generatePublicViewKey();
  const viewPath = `sharedViews/${shareKey}`;
  const pagesPath = `${viewPath}/pages`;
  const uid = ownerUser.uid;
  const cleanSettings = sanitizeSettingsForFirestore(project.settings);
  const title = (project.title.trim() || 'Без названия').slice(0, 120);
  const subtitle = String(project.subtitle || '').slice(0, 180);
  const author = String(project.author || '').slice(0, 100);
  const ownerName = (ownerUser.displayName || project.ownerName || 'Автор').slice(0, 80);
  const pageCount = Math.round(clampNumber(project.pages.length, 4, 100));

  try {
    if (existingShareKey) {
      await updateDoc(doc(db, viewPath), {
        title,
        subtitle,
        author,
        ownerName,
        settings: cleanSettings,
        pageCount,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, viewPath), {
        shareKey,
        projectId: project.id,
        ownerId: uid,
        title,
        subtitle,
        author,
        ownerName,
        settings: cleanSettings,
        pageCount,
        publishedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Write snapshot pages and prune removed trailing pages
    const existingPages = existingShareKey
      ? await getDocs(query(collection(db, pagesPath), limit(100)))
      : null;
    const validIds = new Set(project.pages.map((p) => `page_${p.pageNumber}`));
    const batch = writeBatch(db);
    for (const page of project.pages) {
      batch.set(doc(db, `${pagesPath}/page_${page.pageNumber}`), sanitizePagePayload(page, uid));
    }
    if (existingPages) {
      existingPages.forEach((pSnap) => {
        if (!validIds.has(pSnap.id)) {
          batch.delete(pSnap.ref);
        }
      });
    }
    await batch.commit();

    const now = Date.now();
    return {
      shareKey,
      projectId: project.id,
      ownerId: uid,
      title,
      author,
      pageCount,
      publishedAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, viewPath);
  }
}

export async function deletePublicSharedView(shareKey: string): Promise<void> {
  const cleanKey = normalizeInviteKey(shareKey);
  const viewPath = `sharedViews/${cleanKey}`;
  const pagesPath = `${viewPath}/pages`;
  try {
    try {
      const snap = await getDocs(query(collection(db, pagesPath), limit(100)));
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.forEach((docSnap) => batch.delete(docSnap.ref));
        await batch.commit();
      }
    } catch {
      // Proceed to delete parent even if subcollection read fails
    }
    await deleteDoc(doc(db, viewPath));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, viewPath);
  }
}

export async function fetchPublicSharedView(
  rawShareKey: string
): Promise<{ project: ChapbookProject; updatedAtMs: number; publishedAtMs: number } | null> {
  if (!isCloudConfigured || !db) {
    return null;
  }
  const shareKey = normalizeInviteKey(rawShareKey);
  if (!/^[A-Z0-9]{22,40}$/.test(shareKey)) {
    return null;
  }
  const viewPath = `sharedViews/${shareKey}`;
  const pagesPath = `${viewPath}/pages`;
  const viewSnap = await getDocFromServer(doc(db, viewPath));
  if (!viewSnap.exists()) {
    return null;
  }
  const d = viewSnap.data();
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
    project: {
      id: `shared_${shareKey.slice(0, 12).toLowerCase()}`,
      title: String(d.title || 'Без названия'),
      subtitle: String(d.subtitle || ''),
      author: String(d.author || ''),
      ownerId: String(d.ownerId || ''),
      ownerName: String(d.ownerName || ''),
      shareCode: 'PUBLICVIEW',
      isShared: true,
      settings: d.settings as BookletSettings,
      pages,
      isCloud: false,
      updatedAtMs: toMillis(d.updatedAt),
    },
    publishedAtMs: toMillis(d.publishedAt),
    updatedAtMs: toMillis(d.updatedAt),
  };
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
  if (!isCloudConfigured || !db) {
    return { status: 'missing' };
  }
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
  if (!isCloudConfigured || !db) {
    return () => {};
  }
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
        const role: CollaboratorRole = isValidCollaboratorRole(d.role) ? d.role : 'viewer';
        members.push({
          uid: String(d.uid || docSnap.id),
          displayName: String(d.displayName || 'Участник'),
          role,
          isGuest: Boolean(d.isGuest),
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

export async function fetchUserDefaults(uid: string): Promise<UserDefaultsProfile | null> {
  if (!isCloudConfigured || !uid) return null;
  const path = `users/${uid}/preferences/defaults`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'preferences', 'defaults'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return fromFirestoreUserDefaultsPayload(data, toMillis(data.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function saveUserDefaultsToCloud(
  uid: string,
  profile: UserDefaultsProfile
): Promise<void> {
  if (!isCloudConfigured || !uid) return;
  const path = `users/${uid}/preferences/defaults`;
  try {
    const payload = toFirestoreUserDefaultsPayload(profile);
    await setDoc(doc(db, 'users', uid, 'preferences', 'defaults'), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserDefaultsFromCloud(uid: string): Promise<void> {
  if (!isCloudConfigured || !uid) return;
  const path = `users/${uid}/preferences/defaults`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'preferences', 'defaults'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Real-Time Project Collaboration Chat (/projects/{projectId}/messages/{messageId}) ---

const VALID_CHAT_ROLES: readonly ChatAuthorRole[] = [
  'admin',
  'owner',
  'typesetter',
  'editor',
  'viewer',
];

export function subscribeToProjectMessages(
  projectId: string,
  onMessages: (messages: ProjectChatMessage[]) => void,
  onError: (err: Error) => void
): () => void {
  if (!isCloudConfigured || !db || !projectId) {
    onMessages([]);
    return () => {};
  }
  const messagesPath = `projects/${projectId}/messages`;
  const q = query(
    collection(db, messagesPath),
    orderBy('createdAt', 'desc'),
    limit(MAX_CHAT_HISTORY)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: ProjectChatMessage[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const role: ChatAuthorRole = VALID_CHAT_ROLES.includes(d.authorRole as ChatAuthorRole)
          ? (d.authorRole as ChatAuthorRole)
          : 'viewer';
        const pageRef = normalizeChatPageRef(d.pageRef, 100);
        const recipientUids = sanitizeRecipientUids(d.recipientUids);
        list.push({
          id: String(d.id || docSnap.id),
          authorUid: String(d.authorUid || ''),
          authorName: String(d.authorName || 'Участник').slice(0, MAX_CHAT_AUTHOR_NAME_LENGTH),
          authorRole: role,
          isAdminAuthor: Boolean(d.isAdminAuthor),
          authorColor: isValidHexColor(String(d.authorColor || ''))
            ? String(d.authorColor)
            : '#C85A32',
          text: String(d.text || ''),
          ...(pageRef !== undefined ? { pageRef } : {}),
          ...(recipientUids.length > 0 ? { recipientUids } : {}),
          createdAtMs: toMillis(d.createdAt),
        });
      });
      onMessages(sortChatMessagesChronological(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, messagesPath);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export async function sendProjectMessage(
  projectId: string,
  input: {
    text: string;
    user: User;
    authorRole: ChatAuthorRole;
    isAdminAuthor: boolean;
    pageRef?: number;
    recipientUids?: string[];
    maxPages?: number;
  }
): Promise<ProjectChatMessage> {
  if (!isCloudConfigured || !db) {
    throw new Error('CLOUD_NOT_CONFIGURED');
  }
  const validation = validateChatDraft(input.text);
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const id = generateChatMessageId();
  const path = `projects/${projectId}/messages/${id}`;
  const authorName = (
    input.user.displayName?.trim() ||
    (input.user.isAnonymous ? 'Гость' : 'Автор')
  ).slice(0, MAX_CHAT_AUTHOR_NAME_LENGTH);
  const authorColor = pickCollaboratorColor(input.user.uid);
  const safePageRef = normalizeChatPageRef(input.pageRef, input.maxPages ?? 100);
  const safeRecipientUids = sanitizeRecipientUids(input.recipientUids, input.user.uid);

  const payload: Record<string, unknown> = {
    id,
    authorUid: input.user.uid,
    authorName,
    authorRole: input.authorRole,
    isAdminAuthor: Boolean(input.isAdminAuthor),
    authorColor,
    text: validation.text,
    createdAt: serverTimestamp(),
  };
  if (safePageRef !== undefined) {
    payload.pageRef = safePageRef;
  }
  if (safeRecipientUids.length > 0) {
    payload.recipientUids = safeRecipientUids;
  }

  try {
    await setDoc(doc(db, path), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id,
    authorUid: input.user.uid,
    authorName,
    authorRole: input.authorRole,
    isAdminAuthor: Boolean(input.isAdminAuthor),
    authorColor,
    text: validation.text,
    ...(safePageRef !== undefined ? { pageRef: safePageRef } : {}),
    ...(safeRecipientUids.length > 0 ? { recipientUids: safeRecipientUids } : {}),
    createdAtMs: Date.now(),
  };
}

export async function deleteProjectMessage(
  projectId: string,
  messageId: string
): Promise<void> {
  if (!isCloudConfigured || !db) {
    throw new Error('CLOUD_NOT_CONFIGURED');
  }
  const path = `projects/${projectId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


