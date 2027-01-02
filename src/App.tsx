import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  BookPlus,
  Box,
  Check,
  Cloud,
  CloudUpload,
  Code2,
  FileDown,
  FilePlus2,
  FileText,
  FolderKanban,
  FolderOpen,
  HardDrive,
  HelpCircle,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  Redo2,
  Search,
  SlidersHorizontal,
  Undo2,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageStripSidebar } from './components/PageStripSidebar';
import { WysiwygPageCanvas } from './components/WysiwygPageCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { ImpositionView } from './components/ImpositionView';
import { ProjectsPanel } from './components/ProjectsPanel';
import type { ExportModalTab } from './components/PdfExportModal';
import { BulkImportModal } from './components/BulkImportModal';
import { NewProjectModal, type NewProjectPayload } from './components/NewProjectModal';
import { StartScreen } from './components/StartScreen';
import { AccountMenuButton } from './components/AccountMenuButton';
import { ThemeCycleButton } from './components/ThemeCycleButton';
import type { UserDefaultsController } from './components/DefaultSettingControl';
import { UserDefaultsModal } from './components/UserDefaultsModal';
import { ProjectChatDrawer } from './components/ProjectChatDrawer';
import { ToastNotice } from './components/ToastNotice';
import { OfflineIndicator } from './components/OfflineIndicator';
import { CommandPalette } from './components/CommandPalette';
import { HelpDrawerProvider } from './components/HelpDrawer';
import { ByoFirebaseModal } from './components/ByoFirebaseModal';
import { useHistoryAndPaletteShortcuts } from './hooks/useHistoryShortcuts';

const Booklet3DViewer = React.lazy(() =>
  import('./components/Booklet3DViewer').then((m) => ({ default: m.Booklet3DViewer }))
);
const HelpView = React.lazy(() =>
  import('./components/HelpView').then((m) => ({ default: m.HelpView }))
);
const PdfExportModal = React.lazy(() =>
  import('./components/PdfExportModal').then((m) => ({ default: m.PdfExportModal }))
);
import { ensureFontsForProject } from './utils/fontLoader';
import {
  loadPageCountMode,
  savePageCountMode,
  type PageCountMode,
} from './utils/autoPageCount';
import {
  ManuscriptView,
  type ManuscriptExternalAction,
} from './components/ManuscriptView';
import { VoiceControlWidget } from './components/VoiceControlWidget';
import {
  checkServerAiStatus,
  requestServerVoiceCommand,
  type AiStatusResponse,
} from './services/aiClient';
import {
  copyDeepLinkToClipboard,
  formatHelpSectionHash,
  formatTabHash,
  getWorkspaceTabLabel,
  parseAppHash,
  pushUrlHash,
  setUrlHashSilently,
  type HelpSectionId,
} from './utils/deepLinks';
import {
  describeLocalVoiceCommand,
  type LocalVoiceCommand,
} from './utils/voiceCommands';
import {
  createEmptyChapbookProject,
  createSeedChapbookProject,
} from './data/defaultChapbook';
import {
  createCloudProject,
  createProjectInvite,
  deleteAllowedCreator,
  deleteCloudProjectById,
  deleteProjectInvite,
  deletePublicSharedView,
  deleteUserDefaultsFromCloud,
  activeFirebaseProjectId,
  activeFirestoreDatabaseId,
  fetchCloudAccessStatus,
  fetchCloudProjectSnapshot,
  fetchPublicSharedView,
  fetchUserDefaults,
  hasDefaultFirebaseConfig,
  inspectProjectInvite,
  isCloudConfigured,
  isCustomFirebaseConfig,
  joinProjectWithInvite,
  listAllowedCreators,
  listProjectInvites,
  listPublishedSharedViewsForProject,
  listUserCloudProjects,
  publishPublicSharedView,
  removeCollaborator,
  rotateProjectInvite,
  saveCloudPage,
  saveCloudPageTextOnly,
  saveUserDefaultsToCloud,
  signInAnonymouslyAsGuest,
  signInWithGoogle,
  signOutUser,
  subscribeToAuthState,
  subscribeToLiveCloudProject,
  syncCloudPageResize,
  updateCloudCreationMode,
  updateCloudProjectFields,
  updateCollaboratorActivePage,
  updateCollaboratorRole,
  updateProjectInvite,
  upsertAllowedCreator,
} from './services/firebase';
import {
  computeCloudAccessStatus,
  formatCloudSaveError,
  INITIAL_CLOUD_ACCESS_STATUS,
  type AllowedCreatorEntry,
  type CloudAccessStatus,
  type CloudCreationMode,
} from './utils/accessControl';
import {
  canEditLayoutSettings,
  canEditPageDesign,
  canEditPageText,
  clearInviteSecretFromUrl,
  parseInviteFromHashOrSearch,
  parsePublicViewFromHash,
  ROLE_LABELS_RU,
  type InviteKind,
  type ProjectInvite,
  type PublishedSharedViewSummary,
  type ShareableRole,
} from './utils/collabRoles';
import {
  loadGuidedHintsEnabled,
  saveGuidedHintsEnabled,
  shouldHighlightPostApplyTab,
} from './utils/guidedHints';
import {
  PAPER_FORMATS,
  type BookletSettings,
  type ChapbookPage,
  type ChapbookProject,
  type CloudProjectSummary,
  type CollaboratorPresence,
  type CollaboratorRole,
  type WorkspaceTab,
} from './types/chapbook';
import { resizePagesForSheetCount, sanitizeImportedChapbookProject } from './utils/imposition';
import {
  createHistoryState,
  createSnapshotEntry,
  listLocalSnapshots,
  loadSnapshotsFromIdb,
  persistSnapshotsToIdb,
  pushHistory,
  redoHistory,
  resetHistory,
  undoHistory,
  type HistoryState,
  type ProjectBackupSnapshot,
} from './utils/historyStack';
import {
  mergeCloudPagesWithLocal,
  type PageEditConflict,
} from './utils/collabMerge';
import {
  addDirtyPagesToSyncMeta,
  clearSyncedFromMeta,
  hasProjectMetaChanged,
  planMirrorSync,
} from './utils/mirrorSync';
import { requestPersistentStorage } from './utils/localDb';
import {
  clearAllLocalProjectData,
  computeUpsertedRecentProjects,
  deduplicateRecentEntries,
  isDemoChapbookProject,
  isValidChapbookProject,
  LEGACY_DRAFT_STORAGE_KEY,
  loadRecentProjectsFromIdb,
  loadStartupPrefs,
  MAX_RECENT_PROJECTS,
  migrateLegacyDraftIntoRecent,
  persistActiveDraftToIdb,
  persistRecentProjectsToIdb,
  saveStartupPrefs,
  type MirrorSyncMeta,
  type RecentProjectEntry,
} from './utils/recentProjects';
import {
  cycleThemeMode,
  loadThemeMode,
  resolveIsDark,
  saveThemeMode,
  type ThemeMode,
} from './utils/themePreference';
import {
  captureProjectAsUserDefaults,
  countUserDefaultOverrides,
  createEmptyUserDefaults,
  loadLocalUserDefaults,
  pinDuplexSetting,
  pinFormatSetting,
  pinGlobalSetting,
  resetDuplexKeys,
  resetFormatKeys,
  resetGlobalKeys,
  saveLocalUserDefaults,
  type UserDefaultsProfile,
} from './utils/userDefaults';
import { registerOfflineBrowserFonts } from './utils/vectorPdfFonts';
import { extractProjectFromPdfBytes } from './utils/pdfProjectArchive';
import { exportChapbookToPdf, triggerBlobDownload } from './utils/pdfExporter';
import { exportChapbookToDocx } from './utils/docxExporter';
import {
  exportFullAppAsStandaloneHtml,
  isRunningStandaloneHtml,
} from './utils/standaloneHtml';
import { printPdfBlobDirectly } from './utils/directPrint';
import {
  createStrofaAgentController,
  type StrofaAgentController,
  type StrofaAgentHost,
} from './agent/strofaAgentCore';
import { mountAllStrofaAgentAdapters } from './agent/adapters';

const LOCAL_STORAGE_KEY = LEGACY_DRAFT_STORAGE_KEY;

interface InitialSessionState {
  project: ChapbookProject;
  isDemo: boolean;
  hasActiveProject: boolean;
  showStartScreen: boolean;
  initialTab: WorkspaceTab;
  initialHelpSection: HelpSectionId | null;
  recentProjects: RecentProjectEntry[];
  autoOpenLastProject: boolean;
}

function resolveInitialSession(): InitialSessionState {
  const startupPrefs = loadStartupPrefs();
  const recentProjects = migrateLegacyDraftIntoRecent(LOCAL_STORAGE_KEY);
  const embedded =
    typeof window !== 'undefined' ? window.__STROFA_EMBEDDED_STATE__?.project : undefined;
  const initialInvite =
    typeof window !== 'undefined'
      ? parseInviteFromHashOrSearch(window.location.hash, window.location.search)
      : { projectId: '', key: '', source: 'none' as const };
  const hasInvite = Boolean(initialInvite.projectId);
  const parsedHash =
    typeof window !== 'undefined' ? parseAppHash(window.location.hash) : { kind: 'none' as const };

  // 0. Explicit deep link to #help (or #help-*) opens Help directly even from a clean Start Screen
  if (parsedHash.kind === 'tab' && parsedHash.tab === 'help') {
    const latest = recentProjects[0];
    const hasEmbedded = Boolean(embedded && isValidChapbookProject(embedded));
    const chosen = hasEmbedded
      ? { ...(embedded as ChapbookProject), isCloud: false }
      : latest
        ? { ...latest.project, isCloud: false }
        : createSeedChapbookProject();
    return {
      project: chosen,
      isDemo: hasEmbedded ? isDemoChapbookProject(chosen) : latest ? Boolean(latest.isDemo) : true,
      hasActiveProject: hasEmbedded || Boolean(startupPrefs.autoOpenLastProject && latest),
      showStartScreen: false,
      initialTab: 'help',
      initialHelpSection: parsedHash.helpSectionId ?? null,
      recentProjects,
      autoOpenLastProject: startupPrefs.autoOpenLastProject,
    };
  }

  // 1. Standalone HTML copy with embedded project always opens that exact book immediately
  //    unless the URL explicitly targets a different saved project ID.
  if (
    embedded &&
    isValidChapbookProject(embedded) &&
    (!parsedHash.projectId || parsedHash.projectId === embedded.id)
  ) {
    const localDraft = recentProjects.find((item) => item.id === embedded.id)?.project;
    const chosen =
      localDraft && (localDraft.updatedAtMs || 0) > (embedded.updatedAtMs || 0)
        ? { ...localDraft, isCloud: false }
        : { ...embedded, isCloud: false };
    return {
      project: chosen,
      isDemo: isDemoChapbookProject(chosen),
      hasActiveProject: true,
      showStartScreen: parsedHash.kind === 'start',
      initialTab: parsedHash.kind === 'tab' && parsedHash.tab ? parsedHash.tab : 'manuscript',
      initialHelpSection: null,
      recentProjects,
      autoOpenLastProject: startupPrefs.autoOpenLastProject,
    };
  }

  // 2. Shared cloud invite link (or explicit #projects hash) goes straight to Projects panel
  if (hasInvite || (parsedHash.kind === 'tab' && parsedHash.tab === 'projects')) {
    const latest = recentProjects[0];
    return {
      project: latest ? { ...latest.project, isCloud: false } : createSeedChapbookProject(),
      isDemo: latest ? Boolean(latest.isDemo) : true,
      hasActiveProject: Boolean(latest),
      showStartScreen: false,
      initialTab: 'projects',
      initialHelpSection: null,
      recentProjects,
      autoOpenLastProject: startupPrefs.autoOpenLastProject,
    };
  }

  // 2b. Deep link with #tab?project=<id>: open synchronously from localStorage recents if present;
  //     otherwise stay on Start Screen until IndexedDB hydration / cloud auth resolves it.
  if (parsedHash.kind === 'tab' && parsedHash.tab && parsedHash.projectId) {
    const matched = recentProjects.find(
      (item) => item.id === parsedHash.projectId || item.cloudProjectId === parsedHash.projectId
    );
    if (matched) {
      return {
        project: { ...matched.project, isCloud: false },
        isDemo: Boolean(matched.isDemo),
        hasActiveProject: true,
        showStartScreen: false,
        initialTab: parsedHash.tab,
        initialHelpSection: null,
        recentProjects,
        autoOpenLastProject: startupPrefs.autoOpenLastProject,
      };
    }
    const fallbackLatest = recentProjects[0];
    return {
      project: fallbackLatest
        ? { ...fallbackLatest.project, isCloud: false }
        : createSeedChapbookProject(),
      isDemo: fallbackLatest ? Boolean(fallbackLatest.isDemo) : true,
      hasActiveProject: false,
      showStartScreen: true,
      initialTab: parsedHash.tab,
      initialHelpSection: null,
      recentProjects,
      autoOpenLastProject: startupPrefs.autoOpenLastProject,
    };
  }

  // 3. Auto-open last project when explicitly enabled and a recent project exists
  if (startupPrefs.autoOpenLastProject && recentProjects.length > 0) {
    const latest = recentProjects[0];
    return {
      project: { ...latest.project, isCloud: false },
      isDemo: Boolean(latest.isDemo),
      hasActiveProject: true,
      showStartScreen: parsedHash.kind === 'start',
      initialTab: parsedHash.kind === 'tab' && parsedHash.tab ? parsedHash.tab : 'manuscript',
      initialHelpSection: null,
      recentProjects,
      autoOpenLastProject: true,
    };
  }

  // 4. Default: clean Start Screen with recent projects list (demo is NOT auto-loaded)
  const fallbackLatest = recentProjects[0];
  return {
    project: fallbackLatest
      ? { ...fallbackLatest.project, isCloud: false }
      : createSeedChapbookProject(),
    isDemo: fallbackLatest ? Boolean(fallbackLatest.isDemo) : true,
    hasActiveProject: false,
    showStartScreen: true,
    initialTab: parsedHash.kind === 'tab' && parsedHash.tab ? parsedHash.tab : 'manuscript',
    initialHelpSection: null,
    recentProjects,
    autoOpenLastProject: startupPrefs.autoOpenLastProject,
  };
}

function getInitialSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function StudioApp() {
  const [initialSession] = useState<InitialSessionState>(resolveInitialSession);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() =>
    loadThemeMode(
      undefined,
      typeof window !== 'undefined' ? window.__STROFA_EMBEDDED_STATE__?.isDark : undefined
    )
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getInitialSystemPrefersDark);
  const isDark = resolveIsDark(themeMode, systemPrefersDark);
  const handleCycleTheme = useCallback(() => {
    setThemeMode((prev) => saveThemeMode(cycleThemeMode(prev)));
  }, []);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialSession.initialTab);
  const [showStartScreen, setShowStartScreen] = useState<boolean>(initialSession.showStartScreen);
  const [helpTargetSection, setHelpTargetSection] = useState<{
    id: HelpSectionId;
    seq: number;
  } | null>(() =>
    initialSession.initialHelpSection
      ? { id: initialSession.initialHelpSection, seq: 1 }
      : null
  );
  const helpTargetSeqRef = useRef<number>(2);
  const [hasActiveProject, setHasActiveProject] = useState<boolean>(initialSession.hasActiveProject);
  const [currentProjectIsDemo, setCurrentProjectIsDemo] = useState<boolean>(initialSession.isDemo);
  const currentProjectIsDemoRef = useRef<boolean>(currentProjectIsDemo);
  currentProjectIsDemoRef.current = currentProjectIsDemo;
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(
    initialSession.recentProjects
  );
  const recentProjectsRef = useRef<RecentProjectEntry[]>(recentProjects);
  recentProjectsRef.current = recentProjects;
  const [autoOpenLastProject, setAutoOpenLastProject] = useState<boolean>(
    initialSession.autoOpenLastProject
  );
  const [guidedHintsEnabled, setGuidedHintsEnabled] = useState<boolean>(() =>
    loadGuidedHintsEnabled()
  );
  const [suggestEditorTab, setSuggestEditorTab] = useState<boolean>(false);
  const [history, setHistory] = useState<HistoryState<ChapbookProject>>(() =>
    createHistoryState(initialSession.project)
  );
  const historyRef = useRef<HistoryState<ChapbookProject>>(history);
  historyRef.current = history;
  const project = history.present;
  const currentProjectRef = useRef<ChapbookProject>(project);
  currentProjectRef.current = project;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  const [snapshots, setSnapshots] = useState<ProjectBackupSnapshot[]>(() => listLocalSnapshots());
  const snapshotsRef = useRef<ProjectBackupSnapshot[]>(snapshots);
  snapshotsRef.current = snapshots;
  const [manuscriptDraft, setManuscriptDraft] = useState<{
    text: string;
    filename: string | null;
  } | null>(null);
  const [activePageNumber, setActivePageNumber] = useState<number>(5);
  const [editorViewMode, setEditorViewMode] = useState<'spread' | 'single'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'single' : 'spread'
  );
  const [grayscalePreview, setGrayscalePreview] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);

  const [aiStatus, setAiStatus] = useState<AiStatusResponse>({
    available: false,
    checked: false,
    model: null,
    mode: isRunningStandaloneHtml() ? 'standalone' : 'offline',
  });
  const [manuscriptAction, setManuscriptAction] = useState<ManuscriptExternalAction | null>(null);
  const manuscriptActionSeqRef = useRef<number>(1);

  useEffect(() => {
    void registerOfflineBrowserFonts();
  }, []);

  useEffect(() => {
    ensureFontsForProject(project);
  }, [project]);

  useEffect(() => {
    let active = true;
    void checkServerAiStatus().then((status) => {
      if (active) setAiStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 768) {
        setEditorViewMode('single');
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1.0);
  const [previewFont, setPreviewFont] = useState<{
    scope: 'page' | 'global';
    fontId: string;
  } | null>(null);
  const [pageCountMode, setPageCountMode] = useState<PageCountMode>(() =>
    loadPageCountMode(project.id)
  );
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState<boolean>(false);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [exportModalTab, setExportModalTab] = useState<ExportModalTab>('pdf');
  const [newProjectModalOpen, setNewProjectModalOpen] = useState<boolean>(false);
  const [bulkImportOpen, setBulkImportOpen] = useState<boolean>(false);
  const [byoFirebaseModalOpen, setByoFirebaseModalOpen] = useState<boolean>(false);
  const [toastNotice, setToastNotice] = useState<{
    message: string;
    isError: boolean;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [pageConflicts, setPageConflicts] = useState<PageEditConflict[]>([]);
  const openFileInputRef = useRef<HTMLInputElement | null>(null);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastNotice(null);
  }, []);

  const showToast = useCallback(
    (
      msg: string,
      options?: {
        isError?: boolean;
        durationMs?: number;
        actionLabel?: string;
        onAction?: () => void;
      }
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      const inferredError =
        options?.isError ??
        /отказ правил|не удалось|ошибка|недостаточно прав|превышен дневной лимит|нет связи|не прошли проверку|ограничено белым списком/i.test(
          msg
        );
      const durationMs = options?.durationMs ?? (inferredError ? 60_000 : 4_000);
      setToastNotice({
        message: msg,
        isError: inferredError,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setToastNotice((curr) => (curr?.message === msg ? null : curr));
      }, durationMs);
    },
    []
  );

  const openExportModal = useCallback((tab: ExportModalTab = 'pdf') => {
    setExportModalTab(tab);
    setExportModalOpen(true);
  }, []);

  // Coalescing tracker for rapid typing Undo grouping
  const lastEditMetaRef = useRef<{ key: string; atMs: number }>({ key: '', atMs: 0 });

  const updateProjectWithHistory = useCallback(
    (
      updater: (prev: ChapbookProject) => ChapbookProject,
      options?: { coalesceKey?: string; skipHistory?: boolean; resetStack?: boolean }
    ) => {
      setHistory((prevHist) => {
        const nextProj = updater(prevHist.present);
        if (Object.is(nextProj, prevHist.present)) return prevHist;
        if (options?.resetStack) {
          lastEditMetaRef.current = { key: '', atMs: 0 };
          return resetHistory(nextProj);
        }
        if (options?.skipHistory) {
          return { ...prevHist, present: nextProj };
        }
        const now = Date.now();
        const key = options?.coalesceKey || '';
        const shouldCoalesce =
          Boolean(key) &&
          prevHist.past.length > 0 &&
          lastEditMetaRef.current.key === key &&
          now - lastEditMetaRef.current.atMs < 950;
        lastEditMetaRef.current = { key, atMs: now };
        return pushHistory(prevHist, nextProj, { coalesce: shouldCoalesce });
      });
    },
    []
  );

  // Firebase Auth & Collaboration State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isCloudConfigured);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [savingToCloud, setSavingToCloud] = useState<boolean>(false);
  const [cloudAccess, setCloudAccess] = useState<CloudAccessStatus>(() =>
    computeCloudAccessStatus({
      isCloudConfigured,
      isSignedIn: false,
      isAnonymous: false,
      isEmailVerified: false,
      loaded: !isCloudConfigured,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: false,
    })
  );
  const [adminAccessFocusSeq, setAdminAccessFocusSeq] = useState<number>(0);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const isVerifiedAdmin = Boolean(
    isCloudConfigured && user && !user.isAnonymous && user.emailVerified && cloudAccess.isAdmin
  );
  const isVerifiedGoogleUser = Boolean(
    isCloudConfigured && user && !user.isAnonymous && user.emailVerified
  );
  const defaultsNamespaceUid = isVerifiedGoogleUser && user ? user.uid : null;
  const [userDefaults, setUserDefaults] = useState<UserDefaultsProfile>(() =>
    loadLocalUserDefaults(null)
  );
  const [userDefaultsModalOpen, setUserDefaultsModalOpen] = useState<boolean>(false);

  // Sync per-user defaults when auth state resolves or account changes
  useEffect(() => {
    const localProfile = loadLocalUserDefaults(defaultsNamespaceUid);
    setUserDefaults(localProfile);
    if (!authReady || !isVerifiedGoogleUser || !user) return;
    let cancelled = false;
    void fetchUserDefaults(user.uid)
      .then((cloudProfile) => {
        if (cancelled || !cloudProfile) return;
        setUserDefaults(cloudProfile);
        saveLocalUserDefaults(user.uid, cloudProfile);
      })
      .catch(() => {
        // Keep local copy gracefully if offline or rules deny
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, isVerifiedGoogleUser, defaultsNamespaceUid, user]);

  const commitUserDefaults = useCallback(
    (next: UserDefaultsProfile, toastMsg?: string) => {
      setUserDefaults(next);
      saveLocalUserDefaults(defaultsNamespaceUid, next);
      if (isVerifiedGoogleUser && user) {
        void saveUserDefaultsToCloud(user.uid, next).catch(() => {
          showToast('Сохранено локально (не удалось синхронизировать с облаком).');
        });
      }
      if (toastMsg) showToast(toastMsg);
    },
    [defaultsNamespaceUid, isVerifiedGoogleUser, user, showToast]
  );

  const defaultsCtrl = useMemo<UserDefaultsController>(
    () => ({
      profile: userDefaults,
      overrideCount: countUserDefaultOverrides(userDefaults),
      cloudSynced: isVerifiedGoogleUser,
      onPinGlobal: (patch, label) => {
        const next = pinGlobalSetting(userDefaults, patch);
        commitUserDefaults(
          next,
          label ? `«${label}» сохранено по умолчанию для новых проектов.` : 'Настройка сохранена по умолчанию.'
        );
      },
      onResetGlobal: (keys, label) => {
        const next = resetGlobalKeys(userDefaults, keys);
        commitUserDefaults(
          next,
          label ? `Умолчание «${label}» сброшено к заводскому.` : 'Настройка сброшена к заводскому.'
        );
      },
      onPinFormat: (formatId, patch, label) => {
        const next = pinFormatSetting(userDefaults, formatId, patch);
        commitUserDefaults(
          next,
          label ? `«${label}» сохранено для формата.` : 'Параметры формата сохранены по умолчанию.'
        );
      },
      onResetFormat: (formatId, keys, label) => {
        const next = resetFormatKeys(userDefaults, formatId, keys);
        commitUserDefaults(
          next,
          label ? `Умолчание «${label}» для формата сброшено.` : 'Параметры формата сброшены.'
        );
      },
      onPinDuplex: (patch, label) => {
        const next = pinDuplexSetting(userDefaults, patch);
        commitUserDefaults(
          next,
          label ? `«${label}» сохранено по умолчанию.` : 'Параметры двусторонней печати сохранены.'
        );
      },
      onResetDuplex: (keys, label) => {
        const next = resetDuplexKeys(userDefaults, keys);
        commitUserDefaults(
          next,
          label ? `Умолчание «${label}» сброшено.` : 'Параметры двусторонней печати сброшены.'
        );
      },
      onCaptureCurrentProject: (duplex) => {
        const next = captureProjectAsUserDefaults(userDefaults, currentProjectRef.current.settings, duplex);
        commitUserDefaults(next, 'Текущие настройки проекта сохранены как ваши по умолчанию.');
      },
      onResetAll: () => {
        const empty = createEmptyUserDefaults();
        setUserDefaults(empty);
        saveLocalUserDefaults(defaultsNamespaceUid, empty);
        if (isVerifiedGoogleUser && user) {
          void deleteUserDefaultsFromCloud(user.uid).catch(() => {
            showToast('Сброшено локально (облако сейчас недоступно).');
          });
        }
        showToast('Все ваши настройки по умолчанию сброшены к заводским.');
      },
      onOpenModal: () => setUserDefaultsModalOpen(true),
    }),
    [userDefaults, isVerifiedGoogleUser, defaultsNamespaceUid, user, commitUserDefaults, showToast]
  );

  const [cloudProjects, setCloudProjects] = useState<CloudProjectSummary[]>([]);
  const [loadingCloudList, setLoadingCloudList] = useState<boolean>(false);
  const [activeCloudId, setActiveCloudId] = useState<string | null>(null);
  const [collaborators, setCollaborators] = useState<CollaboratorPresence[]>([]);
  const [projectInvites, setProjectInvites] = useState<ProjectInvite[]>([]);
  const [loadingInvites, setLoadingInvites] = useState<boolean>(false);
  const [publishedView, setPublishedView] = useState<PublishedSharedViewSummary | null>(null);
  const [loadingPublishedView, setLoadingPublishedView] = useState<boolean>(false);
  const [publicViewKey, setPublicViewKey] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return parsePublicViewFromHash(window.location.hash);
  });
  const [publicViewMeta, setPublicViewMeta] = useState<{
    shareKey: string;
    updatedAtMs: number;
    publishedAtMs: number;
  } | null>(null);
  const isPublicViewReadOnlyRef = useRef<boolean>(false);
  isPublicViewReadOnlyRef.current = Boolean(publicViewMeta);
  const [syncStatus, setSyncStatus] = useState<string>('Локальное автосохранение');
  const [localSaveState, setLocalSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastLocalSavedAtMs, setLastLocalSavedAtMs] = useState<number | null>(null);
  const lastAutoAccessCheckRef = useRef<number>(0);

  // Parse URL invite from preferred #join?project=...&key=... fragment (or legacy ?project=...&code=...)
  const [inviteParams, setInviteParams] = useState<{ projectId: string; code: string }>(() => {
    if (typeof window === 'undefined') return { projectId: '', code: '' };
    const parsed = parseInviteFromHashOrSearch(window.location.hash, window.location.search);
    return { projectId: parsed.projectId, code: parsed.key };
  });

  useEffect(() => {
    if (inviteParams.projectId) {
      setActiveTab('projects');
      setShowStartScreen(false);
    }
  }, [inviteParams.projectId]);

  // Load unauthenticated read-only published snapshot when URL contains #view?key=...
  useEffect(() => {
    if (!publicViewKey) return;
    let cancelled = false;
    setShowStartScreen(false);
    setActiveTab('editor');
    setSyncStatus('Загрузка публичного снимка…');
    void fetchPublicSharedView(publicViewKey)
      .then((res) => {
        if (cancelled) return;
        if (!res) {
          showToast('Публичный снимок не найден или был удалён владельцем.');
          setSyncStatus('Снимок не найден');
          setPublicViewKey('');
          setPublicViewMeta(null);
          return;
        }
        isPublicViewReadOnlyRef.current = true;
        setActiveCloudId(null);
        setPageConflicts([]);
        setPublicViewMeta({
          shareKey: publicViewKey,
          updatedAtMs: res.updatedAtMs,
          publishedAtMs: res.publishedAtMs,
        });
        setHasActiveProject(true);
        setShowStartScreen(false);
        setActivePageNumber(1);
        updateProjectWithHistory(() => res.project, { resetStack: true });
        setSyncStatus('Публичный снимок (только чтение)');
      })
      .catch(() => {
        if (!cancelled) {
          showToast('Не удалось загрузить публичный снимок. Проверьте ссылку и подключение к сети.');
          setPublicViewKey('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [publicViewKey, showToast, updateProjectWithHistory]);

  const currentCloudRole = useMemo<CollaboratorRole>(() => {
    if (publicViewMeta) return 'viewer';
    if (!activeCloudId || !project.isCloud || !user) return 'owner';
    if (isVerifiedAdmin) return 'owner';
    if (project.ownerId === user.uid) return 'owner';
    const liveMember = collaborators.find((m) => m.uid === user.uid);
    if (liveMember) return liveMember.role;
    const listSummary = cloudProjects.find((p) => p.id === activeCloudId);
    if (listSummary) return listSummary.role;
    return 'viewer';
  }, [publicViewMeta, activeCloudId, project.isCloud, project.ownerId, user, isVerifiedAdmin, collaborators, cloudProjects]);

  const currentCloudRoleRef = useRef<CollaboratorRole>(currentCloudRole);
  currentCloudRoleRef.current = currentCloudRole;

  // Load owner-only invites and published snapshot info whenever an owned cloud project is opened on Projects tab
  useEffect(() => {
    if (!authReady || !user || user.isAnonymous || !activeCloudId || currentCloudRole !== 'owner') {
      setProjectInvites([]);
      setPublishedView(null);
      return;
    }
    let cancelled = false;
    setLoadingInvites(true);
    setLoadingPublishedView(true);
    void listProjectInvites(activeCloudId)
      .then((list) => {
        if (!cancelled) setProjectInvites(list);
      })
      .catch(() => {
        if (!cancelled) setProjectInvites([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingInvites(false);
      });
    void listPublishedSharedViewsForProject(activeCloudId, user.uid)
      .then((views) => {
        if (!cancelled) setPublishedView(views[0] || null);
      })
      .catch(() => {
        if (!cancelled) setPublishedView(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingPublishedView(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, activeCloudId, currentCloudRole, activeTab]);

  // Listen to OS color-scheme changes for 'system' theme mode
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemPrefersDark(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  // Sync Tailwind v4 `.dark` class on <html> and persist selected ThemeMode
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    saveThemeMode(themeMode);
  }, [isDark, themeMode]);

  // Track latest active flag & user recent mutations for race-safe IndexedDB hydration
  const hasActiveProjectRef = useRef<boolean>(hasActiveProject);
  hasActiveProjectRef.current = hasActiveProject;
  const userMutatedRecentRef = useRef<boolean>(false);
  const autoOpenPrefRef = useRef<boolean>(autoOpenLastProject);
  autoOpenPrefRef.current = autoOpenLastProject;
  const [idbHydrated, setIdbHydrated] = useState<boolean>(false);
  const hashProjectSeqRef = useRef<number>(1);
  const attemptedCloudDeepLinkRef = useRef<Set<string>>(new Set());
  const signedOutDeepLinkNotifiedRef = useRef<Set<string>>(new Set());
  const [pendingHashProject, setPendingHashProject] = useState<{
    projectId: string;
    tab: WorkspaceTab;
    seq: number;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    if (parsePublicViewFromHash(window.location.hash)) return null;
    const invite = parseInviteFromHashOrSearch(window.location.hash, window.location.search);
    if (invite.projectId && invite.key) return null;
    const parsed = parseAppHash(window.location.hash);
    if (parsed.kind === 'tab' && parsed.tab && parsed.projectId) {
      return { projectId: parsed.projectId, tab: parsed.tab, seq: 0 };
    }
    return null;
  });
  const activateProjectRef = useRef<
    | ((
        nextProj: ChapbookProject,
        options: {
          isDemo: boolean;
          pageNumber: number;
          resetStack?: boolean;
          tab?: WorkspaceTab;
          historyMode?: 'push' | 'replace' | 'none';
          urlProjectId?: string | null;
        }
      ) => void)
    | null
  >(null);

  // Hydrate full recent history & backup snapshots from IndexedDB (migrating legacy localStorage once)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [idbRecent, idbSnapshots] = await Promise.all([
          loadRecentProjectsFromIdb(),
          loadSnapshotsFromIdb(),
        ]);
        if (cancelled) return;

        const hashProjectId = parseAppHash(window.location.hash).projectId;

        if (!userMutatedRecentRef.current && idbRecent.length > 0) {
          setRecentProjects((prev) => {
            const merged = deduplicateRecentEntries([...prev, ...idbRecent]).slice(
              0,
              MAX_RECENT_PROJECTS
            );
            recentProjectsRef.current = merged;
            return merged;
          });
          // If auto-open is enabled and localStorage was trimmed/empty, open the latest book from IndexedDB
          if (
            autoOpenPrefRef.current &&
            !hasActiveProjectRef.current &&
            !hashProjectId &&
            !window.__STROFA_EMBEDDED_STATE__?.project &&
            !new URLSearchParams(window.location.search).get('project')
          ) {
            const latest = idbRecent[0];
            activateProjectRef.current?.(latest.project, {
              isDemo: Boolean(latest.isDemo),
              pageNumber: Math.min(latest.project.pages.length >= 5 ? 5 : 1, latest.project.pages.length),
              resetStack: true,
              tab: 'editor',
            });
          }
        }

        if (idbSnapshots.length > 0) {
          setSnapshots((prev) => {
            const seen = new Set(prev.map((s) => s.id));
            const merged = [...prev, ...idbSnapshots.filter((s) => !seen.has(s.id))];
            merged.sort((a, b) => b.createdAtMs - a.createdAtMs);
            return merged.slice(0, 8);
          });
        }
      } finally {
        if (!cancelled) {
          setIdbHydrated(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Local draft auto-save + recent projects index (IndexedDB primary, localStorage fallback)
  const localDraftTimerRef = useRef<number | null>(null);

  const persistCurrentLocalDraftNow = useCallback(() => {
    if (!hasActiveProjectRef.current || isPublicViewReadOnlyRef.current) return;
    const latestProj = currentProjectRef.current;
    userMutatedRecentRef.current = true;
    void requestPersistentStorage();
    setLocalSaveState('saving');
    const next = computeUpsertedRecentProjects(recentProjectsRef.current, latestProj, {
      isDemo: currentProjectIsDemoRef.current,
      updatedAtMs: latestProj.updatedAtMs || Date.now(),
    });
    recentProjectsRef.current = next;
    setRecentProjects(next);
    void Promise.all([persistActiveDraftToIdb(latestProj), persistRecentProjectsToIdb(next)])
      .then(([draftOk]) => {
        if (draftOk) {
          setLocalSaveState('saved');
          setLastLocalSavedAtMs(Date.now());
        } else {
          setLocalSaveState('error');
        }
      })
      .catch(() => {
        setLocalSaveState('error');
      });
  }, []);

  useEffect(() => {
    if (!hasActiveProject || isPublicViewReadOnlyRef.current) return;
    setLocalSaveState('saving');
    const timer = window.setTimeout(() => {
      localDraftTimerRef.current = null;
      persistCurrentLocalDraftNow();
    }, 500);
    localDraftTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (localDraftTimerRef.current === timer) {
        localDraftTimerRef.current = null;
      }
    };
  }, [project, hasActiveProject, currentProjectIsDemo, persistCurrentLocalDraftNow]);

  const handleToggleAutoOpenLastProject = useCallback((enabled: boolean) => {
    const saved = saveStartupPrefs({ autoOpenLastProject: enabled });
    setAutoOpenLastProject(saved.autoOpenLastProject);
  }, []);

  const handleToggleGuidedHints = useCallback((enabled: boolean) => {
    const saved = saveGuidedHintsEnabled(enabled);
    setGuidedHintsEnabled(saved);
    if (!saved) {
      setSuggestEditorTab(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'editor' || activeTab === 'imposition') {
      setSuggestEditorTab(false);
    }
  }, [activeTab]);

  useEffect(() => {
    setPageCountMode(loadPageCountMode(project.id));
  }, [project.id]);

  useEffect(() => {
    setPreviewFont(null);
  }, [activeTab, activePageNumber]);

  const handleChangePageCountMode = useCallback(
    (nextMode: PageCountMode) => {
      setPageCountMode(nextMode);
      savePageCountMode(project.id, nextMode);
    },
    [project.id]
  );

  const canvasPreviewSettings = useMemo(() => {
    if (!previewFont || previewFont.scope !== 'global') return project.settings;
    return { ...project.settings, defaultFont: previewFont.fontId };
  }, [project.settings, previewFont]);

  const canvasPreviewPages = useMemo(() => {
    if (!previewFont || previewFont.scope !== 'page') return project.pages;
    return project.pages.map((p) =>
      p.pageNumber === activePageNumber
        ? { ...p, style: { ...p.style, fontFamily: previewFont.fontId } }
        : p
    );
  }, [project.pages, previewFont, activePageNumber]);

  const activateProject = useCallback(
    (
      nextProj: ChapbookProject,
      options: {
        isDemo: boolean;
        pageNumber: number;
        resetStack?: boolean;
        tab?: WorkspaceTab;
        historyMode?: 'push' | 'replace' | 'none';
        urlProjectId?: string | null;
      }
    ) => {
      const normalized: ChapbookProject = {
        ...nextProj,
        updatedAtMs: nextProj.updatedAtMs || Date.now(),
      };
      setPendingHashProject(null);
      setHasActiveProject(true);
      setShowStartScreen(false);
      setCurrentProjectIsDemo(options.isDemo);
      if (options.resetStack) {
        updateProjectWithHistory(() => normalized, { resetStack: true });
      } else {
        updateProjectWithHistory(() => normalized);
      }
      userMutatedRecentRef.current = true;
      void requestPersistentStorage();
      const next = computeUpsertedRecentProjects(recentProjectsRef.current, normalized, {
        isDemo: options.isDemo,
        updatedAtMs: normalized.updatedAtMs,
      });
      recentProjectsRef.current = next;
      setRecentProjects(next);
      void persistRecentProjectsToIdb(next);
      void persistActiveDraftToIdb(normalized)
        .then((ok) => {
          if (ok && !isPublicViewReadOnlyRef.current) {
            setLocalSaveState('saved');
            setLastLocalSavedAtMs(Date.now());
          }
        })
        .catch(() => {
          if (!isPublicViewReadOnlyRef.current) setLocalSaveState('error');
        });
      setActivePageNumber(options.pageNumber);
      const targetTab = options.tab || 'manuscript';
      setActiveTab(targetTab);
      const historyMode = options.historyMode || 'push';
      if (
        historyMode !== 'none' &&
        typeof window !== 'undefined' &&
        !parsePublicViewFromHash(window.location.hash)
      ) {
        const nextHash = formatTabHash(targetTab, options.urlProjectId || normalized.id);
        if (historyMode === 'replace') {
          setUrlHashSilently(nextHash);
        } else {
          pushUrlHash(nextHash);
        }
      }
    },
    [updateProjectWithHistory]
  );
  activateProjectRef.current = activateProject;

  const handleOpenDemoProject = useCallback(() => {
    const demo = createSeedChapbookProject(
      user?.uid || 'local',
      user?.displayName || 'А. Соколов'
    );
    setPublicViewMeta(null);
    setPublicViewKey('');
    setActiveCloudId(null);
    setPageConflicts([]);
    activateProject(demo, { isDemo: true, pageNumber: 5, resetStack: true, tab: 'manuscript' });
    showToast('Открыт демо-пример «Шёпот бумаги».');
  }, [user, activateProject, showToast]);

  const handleOpenRecentProject = useCallback(
    (
      entry: RecentProjectEntry,
      options?: { tab?: WorkspaceTab; historyMode?: 'push' | 'replace' | 'none' }
    ) => {
      setPublicViewMeta(null);
      setPublicViewKey('');
      setActiveCloudId(null);
      setPageConflicts([]);
      const reopened: ChapbookProject = {
        ...entry.project,
        isCloud: false,
        updatedAtMs: entry.project.updatedAtMs || Date.now(),
      };
      const preferredUrlId =
        entry.cloudProjectId && (!entry.ownerUid || entry.ownerUid === currentUidRef.current)
          ? entry.cloudProjectId
          : entry.id;
      activateProject(reopened, {
        isDemo: Boolean(entry.isDemo),
        pageNumber: Math.min(entry.project.pages.length >= 5 ? 5 : 1, entry.project.pages.length),
        resetStack: true,
        tab: options?.tab || 'manuscript',
        historyMode: options?.historyMode,
        urlProjectId: preferredUrlId,
      });
      if (
        entry.cloudProjectId &&
        currentUidRef.current &&
        (!entry.ownerUid || entry.ownerUid === currentUidRef.current)
      ) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setSyncStatus('Офлайн — локальное зеркало');
          showToast(`Открыта локальная копия «${reopened.title || 'Без названия'}».`);
        } else {
          showToast(`Открыт проект «${reopened.title || 'Без названия'}» — сверяем с облаком…`);
          void reconcileCloudMirrorRef.current?.(entry, currentUidRef.current);
        }
      } else {
        showToast(`Открыт проект «${reopened.title || 'Без названия'}».`);
      }
    },
    [activateProject, showToast]
  );

  const handleRemoveRecentProject = useCallback(
    (projectId: string) => {
      userMutatedRecentRef.current = true;
      const prevList = recentProjectsRef.current;
      const removedIndex = prevList.findIndex((item) => item.id === projectId);
      const removedEntry = removedIndex >= 0 ? prevList[removedIndex] : null;
      const next = prevList.filter((item) => item.id !== projectId);
      recentProjectsRef.current = next;
      setRecentProjects(next);
      void persistRecentProjectsToIdb(next);
      if (removedEntry) {
        const displayTitle = removedEntry.title || 'Без названия';
        showToast(`«${displayTitle}» убран из списка последних`, {
          durationMs: 6_000,
          actionLabel: 'Отменить',
          onAction: () => {
            userMutatedRecentRef.current = true;
            const current = recentProjectsRef.current;
            if (current.some((item) => item.id === removedEntry.id)) {
              dismissToast();
              return;
            }
            const restored = [...current];
            const insertAt = Math.min(Math.max(0, removedIndex), restored.length);
            restored.splice(insertAt, 0, removedEntry);
            recentProjectsRef.current = restored;
            setRecentProjects(restored);
            void persistRecentProjectsToIdb(restored);
            dismissToast();
          },
        });
      }
    },
    [showToast, dismissToast]
  );

  // Firebase Auth listener
  const refreshCloudList = useCallback(async (uid: string, isAdminOverride?: boolean) => {
    setLoadingCloudList(true);
    try {
      const list = await listUserCloudProjects(uid, { isAdmin: isAdminOverride });
      setCloudProjects(list);
    } catch (err) {
      console.error('Failed to list cloud projects:', err);
    } finally {
      setLoadingCloudList(false);
    }
  }, []);

  const handleRefreshCloudAccess = useCallback(async (): Promise<CloudAccessStatus> => {
    const status = await fetchCloudAccessStatus(user, { preferServer: true });
    setCloudAccess(status);
    if (user && status.isAdmin) {
      void refreshCloudList(user.uid, true);
    }
    return status;
  }, [user, refreshCloudList]);

  useEffect(() => {
    let active = true;
    const unsub = subscribeToAuthState((nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setSyncStatus('Готов к синхронизации');
        setCloudAccess(INITIAL_CLOUD_ACCESS_STATUS);
        // Resolve access role once before listing cloud projects to avoid double reads for admins
        void fetchCloudAccessStatus(nextUser, { preferServer: true }).then((status) => {
          if (!active) return;
          setCloudAccess(status);
          lastAutoAccessCheckRef.current = Date.now();
          void refreshCloudList(nextUser.uid, status.isAdmin);
        });
      } else {
        setChatOpen(false);
        setCloudProjects([]);
        setActiveCloudId(null);
        setCollaborators([]);
        setPageConflicts([]);
        setCloudAccess(
          computeCloudAccessStatus({
            isCloudConfigured,
            isSignedIn: false,
            isAnonymous: false,
            isEmailVerified: false,
            loaded: true,
            isAdmin: false,
            creationMode: 'allowlist',
            isAllowlisted: false,
          })
        );
        setSyncStatus(
          isCloudConfigured ? 'Локальное автосохранение' : 'Локальный режим (без облака)'
        );
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [refreshCloudList]);

  // Automatically re-check server permissions when opening Projects tab while restricted (throttled >= 30s)
  useEffect(() => {
    if (
      activeTab === 'projects' &&
      isCloudConfigured &&
      user &&
      !user.isAnonymous &&
      user.emailVerified &&
      cloudAccess.loaded &&
      !cloudAccess.canCreateProjects
    ) {
      const now = Date.now();
      if (now - lastAutoAccessCheckRef.current < 30_000) return;
      lastAutoAccessCheckRef.current = now;
      void handleRefreshCloudAccess();
    }
  }, [activeTab, user, cloudAccess.loaded, cloudAccess.canCreateProjects, handleRefreshCloudAccess]);

  // Live Firestore real-time subscription & bidirectional IndexedDB mirror helpers
  const pendingPageTimersRef = useRef<Map<number, number>>(new Map());
  const pendingPagePayloadsRef = useRef<
    Map<number, { cloudId: string; localProjectId: string; uid: string; page: ChapbookPage }>
  >(new Map());
  const pendingMetaTimerRef = useRef<number | null>(null);
  const pendingMetaPayloadRef = useRef<{
    cloudId: string;
    uid: string;
    project: ChapbookProject;
  } | null>(null);
  const currentUidRef = useRef<string | null>(null);
  currentUidRef.current = user?.uid ?? null;
  const reconcilingIdRef = useRef<string | null>(null);
  const reconcileCloudMirrorRef = useRef<
    ((entry: RecentProjectEntry, activeUid: string) => Promise<void>) | null
  >(null);

  const setRecentMirrorMeta = useCallback(
    (
      projectId: string,
      syncMeta: MirrorSyncMeta | null,
      options?: { persist?: boolean; projectSnapshot?: ChapbookProject }
    ) => {
      const targetProj =
        options?.projectSnapshot ||
        (currentProjectRef.current.id === projectId
          ? currentProjectRef.current
          : recentProjectsRef.current.find((r) => r.id === projectId)?.project);
      if (!targetProj) return;
      const next = computeUpsertedRecentProjects(recentProjectsRef.current, targetProj, {
        isDemo:
          currentProjectRef.current.id === projectId
            ? currentProjectIsDemo
            : recentProjectsRef.current.find((r) => r.id === projectId)?.isDemo,
        updatedAtMs: targetProj.updatedAtMs || Date.now(),
        cloudSync: syncMeta,
      });
      recentProjectsRef.current = next;
      setRecentProjects(next);
      if (options?.persist !== false) {
        void persistRecentProjectsToIdb(next);
      }
    },
    [currentProjectIsDemo]
  );

  const unlinkCloudIdFromLocalMirrors = useCallback((cloudId: string) => {
    const affected = recentProjectsRef.current.filter(
      (r) => r.cloudProjectId === cloudId || r.id === cloudId
    );
    if (affected.length === 0) return;
    let next = recentProjectsRef.current;
    for (const item of affected) {
      next = computeUpsertedRecentProjects(next, item.project, {
        isDemo: item.isDemo,
        updatedAtMs: item.updatedAtMs,
        cloudSync: null,
      });
    }
    recentProjectsRef.current = next;
    setRecentProjects(next);
    void persistRecentProjectsToIdb(next);
  }, []);

  const markMirrorDirty = useCallback(
    (projectId: string, pageNumbers: number[], markMetaDirty = false) => {
      const entry = recentProjectsRef.current.find((r) => r.id === projectId);
      if (!entry?.cloudProjectId) return;
      // Owner isolation: never mark another user's mirror dirty when signed in as someone else
      if (entry.ownerUid && currentUidRef.current && entry.ownerUid !== currentUidRef.current) {
        return;
      }
      const nextMeta = addDirtyPagesToSyncMeta(entry, pageNumbers, markMetaDirty);
      const next = recentProjectsRef.current.map((item) =>
        item.id === projectId
          ? {
              ...item,
              dirtyPages: nextMeta.dirtyPages,
              metaDirty: nextMeta.metaDirty,
            }
          : item
      );
      recentProjectsRef.current = next;
    },
    []
  );

  const clearMirrorDirty = useCallback(
    (projectId: string, syncedPages: number[], syncedMeta: boolean) => {
      const entry = recentProjectsRef.current.find((r) => r.id === projectId);
      if (!entry?.cloudProjectId) return;
      const nextMeta = clearSyncedFromMeta(entry, {
        syncedPages,
        syncedMeta,
        syncedAtMs: Date.now(),
      });
      setRecentMirrorMeta(projectId, nextMeta, { persist: true });
    },
    [setRecentMirrorMeta]
  );

  const reconcileCloudMirror = useCallback(
    async (entry: RecentProjectEntry, activeUid: string) => {
      const cloudId = entry.cloudProjectId;
      if (!cloudId) return;
      if (entry.ownerUid && entry.ownerUid !== activeUid) return;
      if (reconcilingIdRef.current === cloudId) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('Офлайн — локальное зеркало');
        return;
      }

      reconcilingIdRef.current = cloudId;
      setSyncStatus('Сверка с облаком…');
      try {
        const snap = await fetchCloudProjectSnapshot(cloudId);
        if (currentProjectRef.current.id !== entry.id || currentUidRef.current !== activeUid) {
          return;
        }

        if (snap.status === 'missing') {
          unlinkCloudIdFromLocalMirrors(cloudId);
          setActiveCloudId(null);
          updateProjectWithHistory((prev) => ({ ...prev, isCloud: false }), { skipHistory: true });
          setSyncStatus('Локальная копия (удалено в облаке)');
          showToast('Проект удалён в облаке — сохранена локальная копия.');
          return;
        }

        if (snap.status === 'error') {
          setSyncStatus('Офлайн — изменения сохранены локально');
          return;
        }

        const latestLocalEntry: RecentProjectEntry = {
          ...(recentProjectsRef.current.find((r) => r.id === entry.id) || entry),
          project: currentProjectRef.current,
        };
        const plan = planMirrorSync({
          localEntry: latestLocalEntry,
          remoteProject: snap.project,
          currentUid: activeUid,
        });

        if (plan.action === 'skip') return;

        if (plan.createSafetySnapshot) {
          const safetySnap = createSnapshotEntry(
            latestLocalEntry.project,
            `Автоснимок перед сверкой (${new Date().toLocaleTimeString('ru-RU', {
              hour: '2-digit',
              minute: '2-digit',
            })})`
          );
          const nextSnaps = [safetySnap, ...snapshotsRef.current].slice(0, 8);
          snapshotsRef.current = nextSnaps;
          setSnapshots(nextSnaps);
          void persistSnapshotsToIdb(nextSnaps);
        }

        if (plan.action === 'pull' || plan.action === 'merge') {
          updateProjectWithHistory(() => plan.mergedProject, { skipHistory: true });
          void persistActiveDraftToIdb(plan.mergedProject);
        }

        let pushSucceeded = true;
        if (plan.action === 'push' || plan.action === 'merge') {
          try {
            if (plan.resizeRemote) {
              await syncCloudPageResize(
                cloudId,
                plan.pagesToPush,
                snap.project.pages.length,
                activeUid
              );
            } else {
              for (const page of plan.pagesToPush) {
                await saveCloudPage(cloudId, page, activeUid);
              }
            }
            if (plan.pushMeta) {
              await updateCloudProjectFields(
                cloudId,
                {
                  title: plan.mergedProject.title,
                  subtitle: plan.mergedProject.subtitle,
                  author: plan.mergedProject.author,
                  settings: plan.mergedProject.settings,
                },
                activeUid
              );
            }
          } catch (err) {
            console.error('Mirror push failed:', err);
            pushSucceeded = false;
            setSyncStatus('Офлайн — изменения сохранены локально');
          }
        }

        if (pushSucceeded) {
          setRecentMirrorMeta(entry.id, plan.nextSyncMeta, {
            persist: true,
            projectSnapshot: plan.mergedProject,
          });
        } else {
          // Keep dirty flags intact so the next online trigger retries cleanly
          setRecentMirrorMeta(
            entry.id,
            {
              cloudProjectId: cloudId,
              ownerUid: latestLocalEntry.ownerUid || activeUid,
              lastSyncedAtMs: latestLocalEntry.lastSyncedAtMs,
              dirtyPages: latestLocalEntry.dirtyPages || [],
              metaDirty: Boolean(latestLocalEntry.metaDirty),
            },
            { persist: true, projectSnapshot: plan.mergedProject }
          );
        }

        if (plan.conflicts.length > 0) {
          setPageConflicts((prev) => {
            const byPage = new Map(prev.map((c) => [c.pageNumber, c]));
            for (const c of plan.conflicts) {
              byPage.set(c.pageNumber, c);
            }
            return Array.from(byPage.values());
          });
        }

        setActiveCloudId(cloudId);

        if (!pushSucceeded) {
          showToast('Не удалось отправить правки — локальная копия сохранена.');
        } else if (plan.resizeConflict) {
          showToast('Число страниц изменено на обоих устройствах — сохранён автоснимок.');
          setSyncStatus('Требуется проверка конфликта');
        } else if (plan.conflicts.length > 0 || plan.metaConflict) {
          showToast('Обнаружены конфликты — сохранён автоснимок локальной версии.');
          setSyncStatus('Требуется проверка конфликта');
        } else if (plan.action === 'pull') {
          showToast('Загружены свежие изменения из облака.');
          setSyncStatus('Синхронизировано с облаком');
        } else if (plan.action === 'push') {
          showToast('Локальные правки отправлены в облако.');
          setSyncStatus('Сохранено в облаке');
        } else if (plan.action === 'merge') {
          showToast('Локальная и облачная копии объединены.');
          setSyncStatus('Синхронизировано с облаком');
        } else {
          setSyncStatus('Синхронизация в реальном времени');
        }
      } finally {
        reconcilingIdRef.current = null;
      }
    },
    [setRecentMirrorMeta, unlinkCloudIdFromLocalMirrors, updateProjectWithHistory, showToast]
  );
  reconcileCloudMirrorRef.current = reconcileCloudMirror;

  // Auto-reconcile linked local mirror after Firebase Auth sign-in
  useEffect(() => {
    if (!authReady || !user || !hasActiveProject || activeCloudId) return;
    const entry = recentProjectsRef.current.find((r) => r.id === project.id);
    if (!entry?.cloudProjectId) return;
    if (entry.ownerUid && entry.ownerUid !== user.uid) return;
    void reconcileCloudMirror(entry, user.uid);
  }, [authReady, user, hasActiveProject, activeCloudId, project.id, reconcileCloudMirror]);

  // Auto-reconcile when connectivity returns
  useEffect(() => {
    const onOnline = () => {
      const uid = currentUidRef.current;
      if (!uid || !hasActiveProjectRef.current) return;
      const entry = recentProjectsRef.current.find((r) => r.id === currentProjectRef.current.id);
      if (!entry?.cloudProjectId) return;
      if (entry.ownerUid && entry.ownerUid !== uid) return;
      void reconcileCloudMirrorRef.current?.(entry, uid);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    if (!authReady || !user || !activeCloudId) return;

    setSyncStatus('Синхронизация в реальном времени');
    const unsubscribe = subscribeToLiveCloudProject(activeCloudId, {
      onProjectUpdate: (meta, updatedBy) => {
        const entry = recentProjectsRef.current.find((r) => r.id === meta.id);
        const keepLocalMeta =
          Boolean(entry?.metaDirty) ||
          (pendingMetaTimerRef.current !== null && updatedBy === currentUidRef.current);
        updateProjectWithHistory(
          (prev) => {
            if (keepLocalMeta && prev.id === meta.id) {
              return { ...prev, isCloud: true };
            }
            return {
              ...prev,
              ...meta,
              isCloud: true,
            };
          },
          { skipHistory: true }
        );
        if (currentUidRef.current && (!entry || entry.cloudProjectId !== activeCloudId)) {
          setRecentMirrorMeta(
            meta.id,
            {
              cloudProjectId: activeCloudId,
              ownerUid: entry?.ownerUid || currentUidRef.current,
              lastSyncedAtMs: Date.now(),
              dirtyPages: entry?.dirtyPages || [],
              metaDirty: Boolean(entry?.metaDirty),
            },
            { persist: false }
          );
        }
      },
      onPagesUpdate: (remotePages) => {
        const entry = recentProjectsRef.current.find(
          (r) => r.cloudProjectId === activeCloudId || r.id === currentProjectRef.current.id
        );
        const pendingSet = new Set<number>([
          ...pendingPageTimersRef.current.keys(),
          ...(entry?.dirtyPages || []),
        ]);
        let detectedConflicts: PageEditConflict[] = [];
        updateProjectWithHistory(
          (prev) => {
            const { mergedPages, conflicts } = mergeCloudPagesWithLocal(
              prev.pages,
              remotePages,
              pendingSet,
              currentUidRef.current
            );
            detectedConflicts = conflicts;
            return { ...prev, pages: mergedPages, isCloud: true };
          },
          { skipHistory: true }
        );
        if (detectedConflicts.length > 0) {
          setPageConflicts((prev) => {
            const byPage = new Map(prev.map((c) => [c.pageNumber, c]));
            for (const c of detectedConflicts) {
              byPage.set(c.pageNumber, c);
            }
            return Array.from(byPage.values());
          });
        }
      },
      onMembersUpdate: (members) => {
        setCollaborators(members);
      },
      onProjectDeleted: () => {
        unlinkCloudIdFromLocalMirrors(activeCloudId);
        setActiveCloudId(null);
        setPageConflicts([]);
        updateProjectWithHistory((prev) => ({ ...prev, isCloud: false }), { skipHistory: true });
        setSyncStatus('Локальная копия (удалено в облаке)');
        showToast('Проект удалён в облаке — сохранена локальная копия.');
      },
      onError: (err) => {
        console.error('Live sync error:', err);
        setSyncStatus('Ошибка доступа к облаку');
      },
    });

    return unsubscribe;
  }, [
    authReady,
    user,
    activeCloudId,
    updateProjectWithHistory,
    setRecentMirrorMeta,
    unlinkCloudIdFromLocalMirrors,
    showToast,
  ]);

  // Bind IndexedDB mirror metadata once a freshly opened/joined cloud project is loaded into state
  useEffect(() => {
    if (!authReady || !user || !activeCloudId) return;
    if (project.id !== activeCloudId) return;
    const entry = recentProjectsRef.current.find((r) => r.id === project.id);
    if (entry?.cloudProjectId === activeCloudId && entry?.ownerUid) return;
    setRecentMirrorMeta(
      project.id,
      {
        cloudProjectId: activeCloudId,
        ownerUid: entry?.ownerUid || user.uid,
        lastSyncedAtMs: Date.now(),
        dirtyPages: entry?.dirtyPages || [],
        metaDirty: Boolean(entry?.metaDirty),
      },
      { persist: true, projectSnapshot: project }
    );
  }, [authReady, user, activeCloudId, project, setRecentMirrorMeta]);

  // Update active page presence in Firestore when collaborating (throttled; skipped for solo authors to save writes)
  useEffect(() => {
    if (!user || !activeCloudId || collaborators.length <= 1) return;
    const timer = window.setTimeout(() => {
      void updateCollaboratorActivePage(
        activeCloudId,
        user.uid,
        activePageNumber,
        user.displayName || 'Соавтор'
      );
    }, 900);
    return () => window.clearTimeout(timer);
  }, [user, activeCloudId, activePageNumber, collaborators.length]);

  const runCloudPageResize = useCallback(
    (
      cloudId: string,
      localProjectId: string,
      pages: ChapbookPage[],
      oldCount: number,
      uid: string
    ) => {
      if (!canEditLayoutSettings(currentCloudRoleRef.current)) return;
      markMirrorDirty(
        localProjectId,
        pages.map((p) => p.pageNumber),
        true
      );
      void syncCloudPageResize(cloudId, pages, oldCount, uid)
        .then(() => {
          clearMirrorDirty(
            localProjectId,
            pages.map((p) => p.pageNumber),
            false
          );
          setSyncStatus('Сохранено в облаке');
        })
        .catch((err) => {
          console.error('Cloud resize sync error:', err);
          setSyncStatus('Офлайн — изменения сохранены локально');
        });
    },
    [markMirrorDirty, clearMirrorDirty]
  );

  // Schedule debounced Firestore writes (Quota Efficiency: >= 1.2s debounce, granular per-page, role-gated)
  const scheduleCloudPageSave = useCallback(
    (updatedPage: ChapbookPage) => {
      const role = currentCloudRoleRef.current;
      if (activeCloudId && !canEditPageText(role)) {
        return;
      }
      const localProjectId = currentProjectRef.current.id;
      markMirrorDirty(localProjectId, [updatedPage.pageNumber], false);
      if (!activeCloudId || !user) return;
      const existingTimer = pendingPageTimersRef.current.get(updatedPage.pageNumber);
      if (existingTimer) window.clearTimeout(existingTimer);
      pendingPagePayloadsRef.current.set(updatedPage.pageNumber, {
        cloudId: activeCloudId,
        localProjectId,
        uid: user.uid,
        page: updatedPage,
      });
      setSyncStatus('Сохранение изменений…');

      const timerId = window.setTimeout(async () => {
        pendingPageTimersRef.current.delete(updatedPage.pageNumber);
        pendingPagePayloadsRef.current.delete(updatedPage.pageNumber);
        try {
          if (currentCloudRoleRef.current === 'editor') {
            await saveCloudPageTextOnly(activeCloudId, updatedPage, user.uid);
          } else if (canEditPageDesign(currentCloudRoleRef.current)) {
            await saveCloudPage(activeCloudId, updatedPage, user.uid);
          } else {
            return;
          }
          clearMirrorDirty(localProjectId, [updatedPage.pageNumber], false);
          setSyncStatus('Сохранено в облаке');
        } catch (err) {
          console.error('Cloud page save error:', err);
          setSyncStatus('Офлайн — изменения сохранены локально');
        }
      }, 1200);

      pendingPageTimersRef.current.set(updatedPage.pageNumber, timerId);
    },
    [activeCloudId, user, markMirrorDirty, clearMirrorDirty]
  );

  const scheduleCloudMetaSave = useCallback(
    (nextProj: ChapbookProject) => {
      if (activeCloudId && !canEditLayoutSettings(currentCloudRoleRef.current)) {
        return;
      }
      markMirrorDirty(nextProj.id, [], true);
      if (!activeCloudId || !user) return;
      if (pendingMetaTimerRef.current) window.clearTimeout(pendingMetaTimerRef.current);
      pendingMetaPayloadRef.current = {
        cloudId: activeCloudId,
        uid: user.uid,
        project: nextProj,
      };
      setSyncStatus('Сохранение настроек…');

      pendingMetaTimerRef.current = window.setTimeout(async () => {
        pendingMetaTimerRef.current = null;
        pendingMetaPayloadRef.current = null;
        if (!canEditLayoutSettings(currentCloudRoleRef.current)) return;
        try {
          await updateCloudProjectFields(
            activeCloudId,
            {
              title: nextProj.title,
              subtitle: nextProj.subtitle,
              author: nextProj.author,
              settings: nextProj.settings,
            },
            user.uid
          );
          clearMirrorDirty(nextProj.id, [], true);
          setSyncStatus('Сохранено в облаке');
        } catch (err) {
          console.error('Cloud metadata save error:', err);
          setSyncStatus('Офлайн — изменения сохранены локально');
        }
      }, 1200);
    },
    [activeCloudId, user, markMirrorDirty, clearMirrorDirty]
  );

  // Flush any pending local/cloud debounced writes when the tab hides or closes
  const flushPendingSaves = useCallback(() => {
    if (localDraftTimerRef.current !== null) {
      window.clearTimeout(localDraftTimerRef.current);
      localDraftTimerRef.current = null;
      persistCurrentLocalDraftNow();
    }

    if (pendingMetaTimerRef.current !== null && pendingMetaPayloadRef.current) {
      const { cloudId, uid, project: metaProj } = pendingMetaPayloadRef.current;
      window.clearTimeout(pendingMetaTimerRef.current);
      pendingMetaTimerRef.current = null;
      pendingMetaPayloadRef.current = null;
      if (currentUidRef.current === uid && canEditLayoutSettings(currentCloudRoleRef.current)) {
        void updateCloudProjectFields(
          cloudId,
          {
            title: metaProj.title,
            subtitle: metaProj.subtitle,
            author: metaProj.author,
            settings: metaProj.settings,
          },
          uid
        )
          .then(() => {
            clearMirrorDirty(metaProj.id, [], true);
            setSyncStatus('Сохранено в облаке');
          })
          .catch(() => {
            setSyncStatus('Офлайн — изменения сохранены локально');
          });
      }
    }

    if (pendingPageTimersRef.current.size > 0) {
      const entries = Array.from(pendingPagePayloadsRef.current.entries());
      for (const timerId of pendingPageTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      pendingPageTimersRef.current.clear();
      pendingPagePayloadsRef.current.clear();
      const role = currentCloudRoleRef.current;
      for (const [pageNumber, entry] of entries) {
        if (currentUidRef.current !== entry.uid) continue;
        if (!canEditPageText(role)) continue;
        const promise =
          role === 'editor'
            ? saveCloudPageTextOnly(entry.cloudId, entry.page, entry.uid)
            : saveCloudPage(entry.cloudId, entry.page, entry.uid);
        void promise
          .then(() => {
            clearMirrorDirty(entry.localProjectId, [pageNumber], false);
            setSyncStatus('Сохранено в облаке');
          })
          .catch(() => {
            setSyncStatus('Офлайн — изменения сохранены локально');
          });
      }
    }
  }, [persistCurrentLocalDraftNow, clearMirrorDirty]);

  useEffect(() => {
    const onPageHide = () => flushPendingSaves();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSaves();
      }
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushPendingSaves]);

  const syncProjectDiffToCloud = useCallback(
    (prevProj: ChapbookProject, nextProj: ChapbookProject) => {
      if (hasProjectMetaChanged(prevProj, nextProj)) {
        scheduleCloudMetaSave(nextProj);
      }
      if (prevProj.pages.length !== nextProj.pages.length) {
        markMirrorDirty(
          nextProj.id,
          nextProj.pages.map((p) => p.pageNumber),
          true
        );
        if (activeCloudId && user) {
          runCloudPageResize(activeCloudId, nextProj.id, nextProj.pages, prevProj.pages.length, user.uid);
        }
        return;
      }
      for (let i = 0; i < nextProj.pages.length; i += 1) {
        if (prevProj.pages[i] !== nextProj.pages[i]) {
          scheduleCloudPageSave(nextProj.pages[i]);
        }
      }
    },
    [
      activeCloudId,
      user,
      markMirrorDirty,
      runCloudPageResize,
      scheduleCloudMetaSave,
      scheduleCloudPageSave,
    ]
  );

  // Undo / Redo Actions + Keyboard Shortcuts (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y)
  const handleUndo = useCallback(() => {
    const prevHist = historyRef.current;
    if (prevHist.past.length === 0) return;
    const nextHist = undoHistory(prevHist);
    historyRef.current = nextHist;
    lastEditMetaRef.current = { key: '', atMs: 0 };
    setHistory(nextHist);
    setActivePageNumber((curr) => Math.min(curr, nextHist.present.pages.length));
    syncProjectDiffToCloud(prevHist.present, nextHist.present);
  }, [syncProjectDiffToCloud]);

  const handleRedo = useCallback(() => {
    const prevHist = historyRef.current;
    if (prevHist.future.length === 0) return;
    const nextHist = redoHistory(prevHist);
    historyRef.current = nextHist;
    lastEditMetaRef.current = { key: '', atMs: 0 };
    setHistory(nextHist);
    setActivePageNumber((curr) => Math.min(curr, nextHist.present.pages.length));
    syncProjectDiffToCloud(prevHist.present, nextHist.present);
  }, [syncProjectDiffToCloud]);

  const handleOpenCommandPalette = useCallback(() => {
    setCommandPaletteOpen((prev) => !prev);
  }, []);

  useHistoryAndPaletteShortcuts({
    enabled: canUndo || canRedo,
    onUndo: () => {
      if (canUndo) handleUndo();
    },
    onRedo: () => {
      if (canRedo) handleRedo();
    },
    onOpenCommandPalette: handleOpenCommandPalette,
  });

  // Conflict Resolution Actions
  const handleKeepLocalConflict = useCallback(
    (conflict: PageEditConflict) => {
      scheduleCloudPageSave(conflict.localPage);
      setPageConflicts((prev) => prev.filter((c) => c.pageNumber !== conflict.pageNumber));
      showToast(`Стр. ${conflict.pageNumber}: сохранена ваша версия.`);
    },
    [scheduleCloudPageSave, showToast]
  );

  const handleAcceptRemoteConflict = useCallback(
    (conflict: PageEditConflict) => {
      const existingTimer = pendingPageTimersRef.current.get(conflict.pageNumber);
      if (existingTimer) {
        window.clearTimeout(existingTimer);
        pendingPageTimersRef.current.delete(conflict.pageNumber);
        pendingPagePayloadsRef.current.delete(conflict.pageNumber);
      }
      updateProjectWithHistory((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.pageNumber === conflict.pageNumber ? conflict.remotePage : p
        ),
        updatedAtMs: Date.now(),
      }));
      clearMirrorDirty(currentProjectRef.current.id, [conflict.pageNumber], false);
      setPageConflicts((prev) => prev.filter((c) => c.pageNumber !== conflict.pageNumber));
      showToast(
        conflict.remoteUpdatedBy === 'Другое устройство'
          ? `Стр. ${conflict.pageNumber}: принята облачная версия.`
          : `Стр. ${conflict.pageNumber}: принята версия соавтора.`
      );
    },
    [updateProjectWithHistory, clearMirrorDirty, showToast]
  );

  // Handlers (strictly gated by active cloud role: owner / typesetter / editor / viewer)
  const handleUpdatePage = useCallback(
    (pageNumber: number, patch: Partial<ChapbookPage>) => {
      if (isPublicViewReadOnlyRef.current) {
        showToast('Публичный снимок открыт только для чтения. Нажмите «Сохранить себе копию», чтобы редактировать.');
        return;
      }
      const isStructuralPatch =
        'kind' in patch || 'illustration' in patch || 'style' in patch;
      if (activeCloudId) {
        const role = currentCloudRoleRef.current;
        if (!canEditPageText(role)) {
          showToast('В режиме «Читатель» правки в облачный проект недоступны.');
          return;
        }
        if (isStructuralPatch && !canEditPageDesign(role)) {
          showToast('В режиме «Редактор» можно менять только текст страниц. Для оформления нужна роль «Верстальщик».');
          return;
        }
      }
      updateProjectWithHistory(
        (prev) => {
          const now = Date.now();
          const nextPages = prev.pages.map((p) => {
            if (p.pageNumber !== pageNumber) return p;
            const updated: ChapbookPage = {
              ...p,
              ...patch,
              updatedAtMs: now,
              updatedBy: currentUidRef.current || p.updatedBy,
            };
            scheduleCloudPageSave(updated);
            return updated;
          });
          return { ...prev, pages: nextPages, updatedAtMs: now };
        },
        { coalesceKey: isStructuralPatch ? '' : `page:${pageNumber}` }
      );
    },
    [activeCloudId, scheduleCloudPageSave, showToast, updateProjectWithHistory]
  );

  const handleResetPageStyle = useCallback(
    (pageNumber: number) => {
      handleUpdatePage(pageNumber, { style: {} });
    },
    [handleUpdatePage]
  );

  const handleUpdateProjectMeta = useCallback(
    (patch: { title?: string; author?: string }) => {
      if (isPublicViewReadOnlyRef.current) {
        showToast('Публичный снимок открыт только для чтения. Сохраните себе копию для правки.');
        return;
      }
      if (activeCloudId && !canEditLayoutSettings(currentCloudRoleRef.current)) {
        showToast('Изменять название и автора сборника может только «Верстальщик» или «Владелец».');
        return;
      }
      updateProjectWithHistory(
        (prev) => {
          const next = { ...prev, ...patch, updatedAtMs: Date.now() };
          scheduleCloudMetaSave(next);
          return next;
        },
        { coalesceKey: 'meta' }
      );
    },
    [activeCloudId, scheduleCloudMetaSave, showToast, updateProjectWithHistory]
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<BookletSettings>) => {
      if (isPublicViewReadOnlyRef.current) {
        showToast('Публичный снимок открыт только для чтения. Сохраните себе копию для правки.');
        return;
      }
      if (activeCloudId && !canEditLayoutSettings(currentCloudRoleRef.current)) {
        showToast('Менять формат, поля и линии реза может только «Верстальщик» или «Владелец».');
        return;
      }
      const isTextOnly =
        Object.keys(patch).every((k) => k === 'headerText' || k === 'footerText');
      updateProjectWithHistory(
        (prev) => {
          const next: ChapbookProject = {
            ...prev,
            settings: { ...prev.settings, ...patch },
            updatedAtMs: Date.now(),
          };
          scheduleCloudMetaSave(next);
          return next;
        },
        { coalesceKey: isTextOnly ? 'settings-text' : '' }
      );
    },
    [activeCloudId, scheduleCloudMetaSave, showToast, updateProjectWithHistory]
  );

  const handleChangeSheetCount = useCallback(
    (rawSheets: number) => {
      if (isPublicViewReadOnlyRef.current) {
        showToast('Публичный снимок открыт только для чтения. Сохраните себе копию для правки.');
        return;
      }
      if (activeCloudId && !canEditLayoutSettings(currentCloudRoleRef.current)) {
        showToast('Менять число листов может только «Верстальщик» или «Владелец».');
        return;
      }
      const clamped = Math.max(1, Math.min(25, Math.round(rawSheets)));
      updateProjectWithHistory((prev) => {
        if (clamped === prev.settings.sheetCount) return prev;
        const oldCount = prev.pages.length;
        const resizedPages = resizePagesForSheetCount(prev.pages, clamped);
        const next: ChapbookProject = {
          ...prev,
          settings: { ...prev.settings, sheetCount: clamped },
          pages: resizedPages,
          updatedAtMs: Date.now(),
        };
        scheduleCloudMetaSave(next);
        if (activeCloudId && user) {
          runCloudPageResize(activeCloudId, next.id, resizedPages, oldCount, user.uid);
        } else {
          markMirrorDirty(
            next.id,
            resizedPages.map((p) => p.pageNumber),
            true
          );
        }
        return next;
      });
      setActivePageNumber((curr) => Math.min(curr, clamped * 4));
    },
    [activeCloudId, user, scheduleCloudMetaSave, markMirrorDirty, runCloudPageResize, showToast, updateProjectWithHistory]
  );

  const handleApplyBulkImport = useCallback(
    (nextProject: ChapbookProject, summaryText: string) => {
      if (isPublicViewReadOnlyRef.current) {
        showToast('Публичный снимок открыт только для чтения. Сохраните себе копию для импорта.');
        return;
      }
      if (activeCloudId && !canEditLayoutSettings(currentCloudRoleRef.current)) {
        showToast('Массовый импорт в облачный проект доступен только ролям «Верстальщик» и «Владелец».');
        return;
      }
      const prevCount = project.pages.length;
      setHasActiveProject(true);
      setShowStartScreen(false);
      updateProjectWithHistory(() => nextProject);
      scheduleCloudMetaSave(nextProject);
      if (activeCloudId && user) {
        runCloudPageResize(activeCloudId, nextProject.id, nextProject.pages, prevCount, user.uid);
      } else {
        markMirrorDirty(
          nextProject.id,
          nextProject.pages.map((p) => p.pageNumber),
          true
        );
      }
      setActivePageNumber(5);
      setActiveTab('editor');
      showToast(summaryText);
    },
    [
      project.pages.length,
      activeCloudId,
      user,
      scheduleCloudMetaSave,
      markMirrorDirty,
      runCloudPageResize,
      updateProjectWithHistory,
      showToast,
    ]
  );

  const handleApplyManuscript = useCallback(
    (nextProject: ChapbookProject, summaryText: string) => {
      if (isPublicViewReadOnlyRef.current) {
        showToast('Публичный снимок открыт только для чтения. Сохраните себе копию для правки.');
        return;
      }
      const prevCount = project.pages.length;
      if (activeCloudId) {
        const role = currentCloudRoleRef.current;
        if (!canEditPageText(role)) {
          showToast('В режиме «Читатель» сохранение правок из рукописи в облако недоступно.');
          return;
        }
        if (role === 'editor' && nextProject.pages.length !== prevCount) {
          showToast('В режиме «Редактор» нельзя менять число листов — попросите роль «Верстальщик».');
          return;
        }
      }
      setHasActiveProject(true);
      setShowStartScreen(false);
      updateProjectWithHistory(() => nextProject);
      if (activeCloudId && user) {
        if (currentCloudRoleRef.current === 'editor') {
          for (const p of nextProject.pages) {
            scheduleCloudPageSave(p);
          }
        } else {
          scheduleCloudMetaSave(nextProject);
          runCloudPageResize(activeCloudId, nextProject.id, nextProject.pages, prevCount, user.uid);
        }
      } else {
        scheduleCloudMetaSave(nextProject);
        markMirrorDirty(
          nextProject.id,
          nextProject.pages.map((p) => p.pageNumber),
          true
        );
      }
      setSuggestEditorTab(true);
      showToast(summaryText);
    },
    [
      project.pages.length,
      activeCloudId,
      user,
      scheduleCloudMetaSave,
      scheduleCloudPageSave,
      markMirrorDirty,
      runCloudPageResize,
      updateProjectWithHistory,
      showToast,
    ]
  );

  const handleCreateSnapshot = useCallback(
    (label: string) => {
      const entry = createSnapshotEntry(project, label);
      void requestPersistentStorage();
      const next = [entry, ...snapshotsRef.current].slice(0, 8);
      snapshotsRef.current = next;
      setSnapshots(next);
      void persistSnapshotsToIdb(next);
    },
    [project]
  );

  const handleConfirmNewProject = useCallback(
    (payload: NewProjectPayload) => {
      if (payload.saveSnapshotFirst && hasActiveProject) {
        const ts = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        const entry = createSnapshotEntry(project, `Перед новым: ${project.title || 'Макет'} (${ts})`);
        const next = [entry, ...snapshotsRef.current].slice(0, 8);
        snapshotsRef.current = next;
        setSnapshots(next);
        void persistSnapshotsToIdb(next);
      }
      setActiveCloudId(null);
      setPageConflicts([]);
      setNewProjectModalOpen(false);

      if (payload.mode === 'demo') {
        const demo = createSeedChapbookProject(
          user?.uid || 'local',
          user?.displayName || 'А. Соколов'
        );
        activateProject(demo, { isDemo: true, pageNumber: 5, resetStack: true, tab: 'manuscript' });
        showToast('Открыт демо-пример «Шёпот бумаги».');
        return;
      }

      const fresh = createEmptyChapbookProject(
        payload.title,
        payload.author,
        payload.sheetCount,
        user?.uid || 'local',
        user?.displayName || payload.author,
        payload.formatId,
        payload.customSheetSize,
        userDefaults
      );
      const nextMode: PageCountMode = payload.pageCountMode ?? 'auto';
      savePageCountMode(fresh.id, nextMode);
      setPageCountMode(nextMode);
      activateProject(fresh, {
        isDemo: false,
        pageNumber: payload.mode === 'import' ? 5 : 1,
        resetStack: true,
        tab: 'manuscript',
      });

      if (payload.mode === 'import') {
        setManuscriptDraft({ text: '', filename: null });
        showToast(`Создан «${fresh.title}» — загрузите файл или вставьте текст во вкладке «Рукопись».`);
      } else {
        setManuscriptDraft(null);
        showToast(`Создан новый сборник «${fresh.title}».`);
      }
    },
    [hasActiveProject, project, user, userDefaults, activateProject, showToast]
  );

  const handleOpenProjectFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const isPdf =
          file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
        if (isPdf) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const extracted = await extractProjectFromPdfBytes(bytes);
          setActiveCloudId(null);
          setPageConflicts([]);
          activateProject(
            { ...extracted.project, isCloud: false, updatedAtMs: Date.now() },
            {
              isDemo: isDemoChapbookProject(extracted.project),
              pageNumber: 1,
              resetStack: true,
              tab: 'manuscript',
            }
          );
          if (extracted.warnings.length > 0) {
            showToast(`Открыт из PDF. Внимание: PDF был изменён вне «Строфы».`);
          } else {
            showToast(`Проект «${extracted.project.title}» восстановлен из PDF.`);
          }
          return;
        }
        const text = await file.text();
        const parsed = JSON.parse(text) as ChapbookProject;
        if (!parsed || !parsed.settings || !Array.isArray(parsed.pages) || parsed.pages.length < 4) {
          throw new Error('Файл не содержит корректный проект «Строфы».');
        }
        setActiveCloudId(null);
        setPageConflicts([]);
        const opened: ChapbookProject = sanitizeImportedChapbookProject({
          ...parsed,
          id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim().slice(0, 64) : `proj_${Date.now().toString(36)}`,
          isCloud: false,
          updatedAtMs: Date.now(),
        });
        activateProject(opened, {
          isDemo: isDemoChapbookProject(opened),
          pageNumber: 1,
          resetStack: true,
          tab: 'manuscript',
        });
        showToast(`Проект «${opened.title || 'Без названия'}» открыт.`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Не удалось открыть файл проекта (.pdf / .json).'
        );
      }
    },
    [activateProject, showToast]
  );

  const handleRestoreSnapshot = useCallback(
    (snap: ProjectBackupSnapshot) => {
      if (isPublicViewReadOnlyRef.current) {
        showToast('Публичный снимок открыт только для чтения. Сохраните себе копию для отката снимков.');
        return;
      }
      if (activeCloudId && !canEditLayoutSettings(currentCloudRoleRef.current)) {
        showToast('Откат снимка в облачный проект доступен только ролям «Верстальщик» и «Владелец».');
        return;
      }
      const prevCount = project.pages.length;
      const restored: ChapbookProject = {
        ...snap.project,
        isCloud: Boolean(activeCloudId),
        updatedAtMs: Date.now(),
      };
      setHasActiveProject(true);
      setShowStartScreen(false);
      updateProjectWithHistory(() => restored);
      scheduleCloudMetaSave(restored);
      if (activeCloudId && user) {
        runCloudPageResize(activeCloudId, restored.id, restored.pages, prevCount, user.uid);
      } else {
        markMirrorDirty(
          restored.id,
          restored.pages.map((p) => p.pageNumber),
          true
        );
      }
      setActivePageNumber((curr) => Math.min(curr, restored.pages.length));
      setActiveTab('manuscript');
      showToast(`Восстановлен снимок «${snap.label}».`);
    },
    [
      project.pages.length,
      activeCloudId,
      user,
      scheduleCloudMetaSave,
      markMirrorDirty,
      runCloudPageResize,
      updateProjectWithHistory,
      showToast,
    ]
  );

  const handleDeleteSnapshot = useCallback((snapshotId: string) => {
    const next = snapshotsRef.current.filter((s) => s.id !== snapshotId);
    snapshotsRef.current = next;
    setSnapshots(next);
    void persistSnapshotsToIdb(next);
  }, []);

  const handleSaveCurrentToCloud = async () => {
    if (!user || user.isAnonymous) {
      throw new Error('Для сохранения своих проектов в облако нужен аккаунт Google.');
    }
    if (savingToCloud) return;
    setSavingToCloud(true);
    try {
      const saved = await createCloudProject(project, user);
      setPublicViewMeta(null);
      setPublicViewKey('');
      updateProjectWithHistory(() => saved, { skipHistory: true });
      setRecentMirrorMeta(
        saved.id,
        {
          cloudProjectId: saved.id,
          ownerUid: user.uid,
          lastSyncedAtMs: Date.now(),
          dirtyPages: [],
          metaDirty: false,
        },
        { persist: true, projectSnapshot: saved }
      );
      setActiveCloudId(saved.id);
      if (typeof window !== 'undefined' && !parsePublicViewFromHash(window.location.hash)) {
        setUrlHashSilently(formatTabHash(activeTab, saved.id));
      }
      setSyncStatus('Сохранено в облаке');
      showToast('Проект сохранён в облаке.');
      await refreshCloudList(user.uid, isVerifiedAdmin);
    } finally {
      setSavingToCloud(false);
    }
  };

  const handleHeaderSaveToCloud = () => {
    if (project.isCloud) {
      openWorkspaceTab('projects');
      showToast('Проект уже в облаке — изменения сохраняются автоматически.');
      return;
    }
    void (async () => {
      let currentStatus = cloudAccess;
      if (user && !user.isAnonymous && (!cloudAccess.loaded || !cloudAccess.canCreateProjects)) {
        currentStatus = await fetchCloudAccessStatus(user, { preferServer: true });
        setCloudAccess(currentStatus);
        if (currentStatus.isAdmin) {
          void refreshCloudList(user.uid, true);
        }
      }
      if (currentStatus.loaded && !currentStatus.canCreateProjects) {
        openWorkspaceTab('projects');
        showToast(
          currentStatus.checkError
            ? 'Не удалось проверить права на сервере Firebase. Попробуйте снова.'
            : 'Создание новых проектов ограничено белым списком владельца базы.'
        );
        return;
      }
      try {
        await handleSaveCurrentToCloud();
      } catch (err) {
        showToast(
          formatCloudSaveError(err, {
            isAllowlisted: currentStatus.isAllowlisted,
            isAdmin: currentStatus.isAdmin,
            loaded: currentStatus.loaded,
            creationMode: currentStatus.creationMode,
            emailVerified: user?.emailVerified,
            checkError: currentStatus.checkError,
            databaseId: activeFirestoreDatabaseId,
          })
        );
      }
    })();
  };

  const handleListAllowedCreators = useCallback(async (): Promise<AllowedCreatorEntry[]> => {
    return listAllowedCreators();
  }, []);

  const handleUpsertAllowedCreator = useCallback(
    async (input: { email: string; enabled: boolean; note: string }): Promise<AllowedCreatorEntry> => {
      if (!user || user.isAnonymous) {
        throw new Error('ADMIN_AUTH_REQUIRED');
      }
      return upsertAllowedCreator(input, user.uid);
    },
    [user]
  );

  const handleDeleteAllowedCreator = useCallback(async (email: string): Promise<void> => {
    await deleteAllowedCreator(email);
  }, []);

  const handleChangeCreationMode = useCallback(
    async (mode: CloudCreationMode): Promise<void> => {
      if (!user || user.isAnonymous) {
        throw new Error('ADMIN_AUTH_REQUIRED');
      }
      await updateCloudCreationMode(mode, user.uid);
      setCloudAccess((prev) => ({
        ...prev,
        creationMode: mode,
        canCreateProjects: prev.isAdmin || mode === 'open' || prev.isAllowlisted,
      }));
    },
    [user]
  );

  const handleCreateInvite = async (opts: {
    kind: InviteKind;
    role: ShareableRole;
    label: string;
    allowAnonymous: boolean;
    maxUses: number;
    expiresAtMs: number | null;
  }): Promise<ProjectInvite> => {
    if (!user || user.isAnonymous || !activeCloudId) {
      throw new Error('NO_ACTIVE_CLOUD_PROJECT');
    }
    const created = await createProjectInvite(activeCloudId, opts, user.uid);
    setProjectInvites((prev) => [created, ...prev]);
    if (!project.isShared) {
      updateProjectWithHistory((prev) => ({ ...prev, isShared: true }), { skipHistory: true });
      await updateCloudProjectFields(activeCloudId, { isShared: true }, user.uid);
    }
    return created;
  };

  const handleToggleInviteEnabled = async (invite: ProjectInvite, enabled: boolean) => {
    if (!activeCloudId) return;
    await updateProjectInvite(activeCloudId, invite.key, { enabled });
    setProjectInvites((prev) =>
      prev.map((item) => (item.key === invite.key ? { ...item, enabled, updatedAtMs: Date.now() } : item))
    );
  };

  const handleToggleInviteAnonymous = async (invite: ProjectInvite, allowAnonymous: boolean) => {
    if (!activeCloudId) return;
    await updateProjectInvite(activeCloudId, invite.key, { allowAnonymous });
    setProjectInvites((prev) =>
      prev.map((item) =>
        item.key === invite.key ? { ...item, allowAnonymous, updatedAtMs: Date.now() } : item
      )
    );
  };

  const handlePublishView = async (): Promise<PublishedSharedViewSummary> => {
    if (!user || user.isAnonymous || !activeCloudId) {
      throw new Error('NO_ACTIVE_CLOUD_PROJECT');
    }
    const summary = await publishPublicSharedView(project, user, publishedView?.shareKey);
    setPublishedView(summary);
    return summary;
  };

  const handleRotateView = async (
    current: PublishedSharedViewSummary
  ): Promise<PublishedSharedViewSummary> => {
    if (!user || user.isAnonymous || !activeCloudId) {
      throw new Error('NO_ACTIVE_CLOUD_PROJECT');
    }
    const fresh = await publishPublicSharedView(project, user);
    await deletePublicSharedView(current.shareKey);
    setPublishedView(fresh);
    return fresh;
  };

  const handleDeleteView = async (shareKey: string) => {
    await deletePublicSharedView(shareKey);
    setPublishedView(null);
  };

  const handleRotateInvite = async (invite: ProjectInvite): Promise<ProjectInvite> => {
    if (!user || !activeCloudId) {
      throw new Error('NO_ACTIVE_CLOUD_PROJECT');
    }
    const fresh = await rotateProjectInvite(activeCloudId, invite, user.uid);
    setProjectInvites((prev) => [fresh, ...prev.filter((item) => item.key !== invite.key)]);
    return fresh;
  };

  const handleDeleteInvite = async (inviteKey: string) => {
    if (!activeCloudId) return;
    await deleteProjectInvite(activeCloudId, inviteKey);
    setProjectInvites((prev) => prev.filter((item) => item.key !== inviteKey));
  };

  const handleChangeMemberRole = async (memberUid: string, nextRole: ShareableRole) => {
    if (!activeCloudId) return;
    await updateCollaboratorRole(activeCloudId, memberUid, nextRole);
    setCollaborators((prev) =>
      prev.map((m) => (m.uid === memberUid ? { ...m, role: nextRole } : m))
    );
  };

  const handleRemoveMember = async (memberUid: string) => {
    if (!activeCloudId) return;
    await removeCollaborator(activeCloudId, memberUid);
    setCollaborators((prev) => prev.filter((m) => m.uid !== memberUid));
  };

  const handleInspectInvite = async (projectId: string, inviteKey: string) => {
    return inspectProjectInvite(projectId, inviteKey);
  };

  const handleJoinSharedProject = async (projectId: string, inviteKey: string) => {
    if (!user) throw new Error('NOT_SIGNED_IN');
    const result = await joinProjectWithInvite(projectId, inviteKey, user);
    clearInviteSecretFromUrl();
    setInviteParams({ projectId: '', code: '' });
    setPendingHashProject(null);
    setPublicViewMeta(null);
    setPublicViewKey('');
    setHasActiveProject(true);
    setShowStartScreen(false);
    setActiveCloudId(projectId);
    setPageConflicts([]);
    await refreshCloudList(user.uid);
    setActiveTab('manuscript');
    setUrlHashSilently(formatTabHash('manuscript', projectId));
    return result;
  };

  const handleJoinAsGuest = async (
    projectId: string,
    inviteKey: string,
    displayName: string
  ) => {
    const guestUser = await signInAnonymouslyAsGuest(displayName);
    try {
      const result = await joinProjectWithInvite(projectId, inviteKey, guestUser, displayName);
      clearInviteSecretFromUrl();
      setInviteParams({ projectId: '', code: '' });
      setPendingHashProject(null);
      setPublicViewMeta(null);
      setPublicViewKey('');
      setHasActiveProject(true);
      setShowStartScreen(false);
      setActiveCloudId(projectId);
      setPageConflicts([]);
      await refreshCloudList(guestUser.uid);
      setActiveTab('manuscript');
      setUrlHashSilently(formatTabHash('manuscript', projectId));
      return result;
    } catch (err) {
      await signOutUser().catch(() => {});
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('permission-denied') || rawMsg.includes('Missing or insufficient permissions')) {
        throw new Error('ANON_INVITE_NOT_ALLOWED');
      }
      throw err;
    }
  };

  const handleClonePublicViewLocally = () => {
    if (!publicViewMeta) return;
    const base = createEmptyChapbookProject(
      project.title,
      project.author || 'Автор',
      project.settings.sheetCount,
      user?.uid || 'local',
      user?.displayName || project.author || 'Автор'
    );
    const cloned: ChapbookProject = {
      ...project,
      id: base.id,
      ownerId: user?.uid || 'local',
      ownerName: user?.displayName || 'Автор',
      isCloud: false,
      isShared: false,
      updatedAtMs: Date.now(),
    };
    setPublicViewMeta(null);
    setPublicViewKey('');
    setActiveCloudId(null);
    setPageConflicts([]);
    activateProject(cloned, {
      isDemo: false,
      pageNumber: activePageNumber,
      resetStack: true,
      tab: activeTab,
    });
    setUrlHashSilently(formatTabHash(activeTab, cloned.id));
    showToast('Локальная копия сохранена — теперь можно свободно редактировать.');
  };

  const handleOpenCloudProject = (projectId: string) => {
    setPendingHashProject(null);
    setPublicViewMeta(null);
    setPublicViewKey('');
    const mirror = recentProjectsRef.current.find(
      (r) => r.cloudProjectId === projectId && (!r.ownerUid || r.ownerUid === user?.uid)
    );
    if (mirror && user && ((mirror.dirtyPages?.length || 0) > 0 || mirror.metaDirty)) {
      handleOpenRecentProject(mirror);
      return;
    }
    setHasActiveProject(true);
    setShowStartScreen(false);
    setActiveCloudId(projectId);
    setPageConflicts([]);
    setActivePageNumber(1);
    setActiveTab('manuscript');
    if (typeof window !== 'undefined' && !parsePublicViewFromHash(window.location.hash)) {
      pushUrlHash(formatTabHash('manuscript', projectId));
    }
  };

  const handleDeleteCloudProject = async (projectId: string) => {
    if (!user) return;
    await deleteCloudProjectById(projectId);
    unlinkCloudIdFromLocalMirrors(projectId);
    if (activeCloudId === projectId) {
      setChatOpen(false);
      setActiveCloudId(null);
      setPageConflicts([]);
      updateProjectWithHistory((prev) => ({ ...prev, isCloud: false }), { skipHistory: true });
    }
    await refreshCloudList(user.uid, isVerifiedAdmin);
  };

  // Mount unified AI agent connectors (WebMCP, window.strofa, same-origin postMessage)
  const agentControllerRef = useRef<StrofaAgentController | null>(null);
  const agentHostDepsRef = useRef<{
    project: ChapbookProject;
    activeTab: WorkspaceTab;
    activePageNumber: number;
    isDark: boolean;
    canUndo: boolean;
    canRedo: boolean;
    conflictCount: number;
    handleUpdateProjectMeta: (patch: { title?: string; author?: string }) => void;
    handleUpdateSettings: (patch: Partial<BookletSettings>) => void;
    handleChangeSheetCount: (rawSheets: number) => void;
    handleUpdatePage: (pageNumber: number, patch: Partial<ChapbookPage>) => void;
    handleResetPageStyle: (pageNumber: number) => void;
    handleApplyBulkImport: (nextProject: ChapbookProject, summaryText: string) => void;
    handleConfirmNewProject: (payload: NewProjectPayload) => void;
    handleCreateSnapshot: (label: string) => void;
    handleUndo: () => void;
    handleRedo: () => void;
    openExportModal: (tab?: ExportModalTab) => void;
    showToast: (msg: string) => void;
  } | null>(null);

  agentHostDepsRef.current = {
    project,
    activeTab,
    activePageNumber,
    isDark,
    canUndo,
    canRedo,
    conflictCount: pageConflicts.length,
    handleUpdateProjectMeta,
    handleUpdateSettings,
    handleChangeSheetCount,
    handleUpdatePage,
    handleResetPageStyle,
    handleApplyBulkImport,
    handleConfirmNewProject,
    handleCreateSnapshot,
    handleUndo,
    handleRedo,
    openExportModal,
    showToast,
  };

  useEffect(() => {
    const host: StrofaAgentHost = {
      getProject: () => agentHostDepsRef.current!.project,
      getUiState: () => {
        const d = agentHostDepsRef.current!;
        const entry = recentProjectsRef.current.find((r) => r.id === d.project.id);
        const linkedToCloud = Boolean(entry?.cloudProjectId || d.project.isCloud);
        const dirtyPagesCount = entry?.dirtyPages?.length || 0;
        const metaDirty = Boolean(entry?.metaDirty);
        const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
        const syncState: 'local' | 'synced' | 'pending' | 'conflict' | 'offline' =
          d.conflictCount > 0
            ? 'conflict'
            : !linkedToCloud
              ? 'local'
              : !online
                ? 'offline'
                : dirtyPagesCount > 0 || metaDirty
                  ? 'pending'
                  : 'synced';
        return {
          activeTab: d.activeTab,
          activePageNumber: d.activePageNumber,
          isDark: d.isDark,
          canUndo: d.canUndo,
          canRedo: d.canRedo,
          isCloud: Boolean(d.project.isCloud),
          isStandalone: isRunningStandaloneHtml(),
          sync: {
            state: syncState,
            linkedToCloud,
            dirtyPagesCount,
            metaDirty,
            conflictCount: d.conflictCount,
            online,
            role: currentCloudRoleRef.current,
            isReadOnlyPublicView: isPublicViewReadOnlyRef.current,
          },
        };
      },
      updateProjectMeta: (patch) => {
        setHasActiveProject(true);
        setShowStartScreen(false);
        agentHostDepsRef.current!.handleUpdateProjectMeta(patch);
      },
      updateSettings: (patch) => {
        setHasActiveProject(true);
        setShowStartScreen(false);
        agentHostDepsRef.current!.handleUpdateSettings(patch);
      },
      changeSheetCount: (sheetCount) => {
        setHasActiveProject(true);
        setShowStartScreen(false);
        agentHostDepsRef.current!.handleChangeSheetCount(sheetCount);
      },
      updatePage: (pageNumber, patch) => {
        setHasActiveProject(true);
        setShowStartScreen(false);
        agentHostDepsRef.current!.handleUpdatePage(pageNumber, patch);
      },
      resetPageStyle: (pageNumber) => {
        setHasActiveProject(true);
        setShowStartScreen(false);
        agentHostDepsRef.current!.handleResetPageStyle(pageNumber);
      },
      applyBulkImport: (nextProject, summaryText) =>
        agentHostDepsRef.current!.handleApplyBulkImport(nextProject, summaryText),
      createProject: (params) => {
        agentHostDepsRef.current!.handleConfirmNewProject({
          mode: params.mode === 'demo' ? 'demo' : 'blank',
          title: params.title,
          author: params.author,
          formatId: params.formatId,
          sheetCount: params.sheetCount,
          saveSnapshotFirst: params.saveSnapshotFirst,
        });
      },
      createSnapshot: (label) => agentHostDepsRef.current!.handleCreateSnapshot(label),
      undo: () => agentHostDepsRef.current!.handleUndo(),
      redo: () => agentHostDepsRef.current!.handleRedo(),
      navigate: (params) => {
        setShowStartScreen(false);
        if (params.tab) setActiveTab(params.tab);
        if (typeof params.pageNumber === 'number') {
          const maxPages = agentHostDepsRef.current!.project.pages.length;
          setActivePageNumber(Math.max(1, Math.min(maxPages, params.pageNumber)));
        }
        if (params.theme === 'dark') setThemeMode(saveThemeMode('dark'));
        if (params.theme === 'light') setThemeMode(saveThemeMode('light'));
        if (params.openExportTab) {
          agentHostDepsRef.current!.openExportModal(params.openExportTab);
        }
      },
      exportFile: async ({ format, download, pdfOptions }) => {
        const d = agentHostDepsRef.current!;
        const currentProj = d.project;
        const safeSlug = (currentProj.title || 'chapbook')
          .toLowerCase()
          .replace(/[^a-zа-яё0-9]+/gi, '_')
          .replace(/^_|_$/g, '') || 'chapbook';

        if (format === 'json') {
          const jsonText = JSON.stringify(currentProj, null, 2);
          const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
          const filename = `strofa_${safeSlug}.json`;
          if (download) triggerBlobDownload(blob, filename);
          return { format, filename, sizeBytes: blob.size, downloaded: download };
        }

        if (format === 'docx') {
          const blob = await exportChapbookToDocx(currentProj);
          const filename = `strofa_${safeSlug}.docx`;
          if (download) triggerBlobDownload(blob, filename);
          return { format, filename, sizeBytes: blob.size, downloaded: download };
        }

        if (format === 'standalone-html') {
          const out = await exportFullAppAsStandaloneHtml(currentProj, d.isDark, true);
          if (download) triggerBlobDownload(out.blob, out.filename);
          return {
            format,
            filename: out.filename,
            sizeBytes: out.sizeBytes,
            downloaded: download,
          };
        }

        const pdfBlob = await exportChapbookToPdf(currentProj, pdfOptions);
        const suffix =
          format === 'single-pages-pdf'
            ? 'pages'
            : pdfOptions.sideFilter && pdfOptions.sideFilter !== 'all'
              ? pdfOptions.sideFilter
              : pdfOptions.nupOnA4
                ? 'a4_duplex'
                : 'print';
        const filename = `strofa_${safeSlug}_${suffix}.pdf`;

        if (format === 'print-pdf') {
          const printRes = await printPdfBlobDirectly(pdfBlob);
          if (!printRes.triggered) {
            triggerBlobDownload(pdfBlob, filename);
            d.showToast('Прямая печать ограничена браузером — PDF сохранён для печати.');
            return {
              format,
              filename,
              sizeBytes: pdfBlob.size,
              printed: false,
              fallbackToDownload: true,
              downloaded: true,
              notes: printRes.reason,
            };
          }
          return { format, filename, sizeBytes: pdfBlob.size, printed: true };
        }

        if (download) triggerBlobDownload(pdfBlob, filename);
        return { format, filename, sizeBytes: pdfBlob.size, downloaded: download };
      },
    };

    const controller = createStrofaAgentController(host);
    agentControllerRef.current = controller;
    const mounted = mountAllStrofaAgentAdapters(controller);

    return () => {
      mounted.dispose();
      agentControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    agentControllerRef.current?.notifyStateChange();
  }, [project, activeTab, activePageNumber, isDark, canUndo, canRedo]);

  const activePage =
    project.pages.find((p) => p.pageNumber === activePageNumber) || project.pages[0];
  const formatShort =
    PAPER_FORMATS.find((f) => f.id === project.settings.formatId)?.shortLabel || 'Свой';

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'manuscript', label: 'Рукопись', mobileLabel: 'Текст', icon: FileText },
    { id: 'editor', label: 'Редактор', mobileLabel: 'Редактор', icon: BookOpen },
    { id: 'imposition', label: 'Спуск полос', mobileLabel: 'Спуск', icon: Layers },
    { id: 'preview3d', label: '3D-буклет', mobileLabel: '3D', icon: Box },
    { id: 'projects', label: 'Проекты', mobileLabel: 'Проекты', icon: FolderKanban },
    { id: 'help', label: 'Справка', mobileLabel: 'Справка', icon: HelpCircle },
  ];

  const handleGoogleSignIn = useCallback(async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        showToast('Браузер заблокировал окно входа. Разрешите всплывающие окна и повторите попытку.');
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        showToast('Текущий домен не добавлен в список разрешённых доменов Firebase Authentication.');
        return;
      }
      if (code === 'auth/operation-not-supported-in-this-environment') {
        showToast('Вход через Google доступен только по https:// (не из локального файла).');
        return;
      }
      showToast('Не удалось выполнить вход через Google. Попробуйте ещё раз.');
    } finally {
      setSigningIn(false);
    }
  }, [showToast]);

  const handleSignOut = useCallback(
    async (options?: { clearLocal?: boolean }) => {
      try {
        setChatOpen(false);
        const signedOutUid = user?.uid;
        if (options?.clearLocal) {
          if (localDraftTimerRef.current !== null) {
            window.clearTimeout(localDraftTimerRef.current);
            localDraftTimerRef.current = null;
          }
          userMutatedRecentRef.current = true;
          hasActiveProjectRef.current = false;
          setHasActiveProject(false);
          setActiveCloudId(null);
          setCurrentProjectIsDemo(false);
          currentProjectIsDemoRef.current = false;
          setRecentProjects([]);
          recentProjectsRef.current = [];
          setSnapshots([]);
          snapshotsRef.current = [];
          setLocalSaveState('idle');
          const blank = createEmptyChapbookProject('', '', 2, 'local');
          const nextHist = createHistoryState(blank);
          historyRef.current = nextHist;
          setHistory(nextHist);
          setShowStartScreen(true);
          setUrlHashSilently('');
          await clearAllLocalProjectData({ uid: signedOutUid });
        }
        await signOutUser();
        if (options?.clearLocal) {
          showToast('Вы вышли. Локальные черновики и снимки на этом устройстве очищены.');
        }
      } catch {
        showToast('Не удалось выйти из аккаунта. Попробуйте ещё раз.');
      }
    },
    [showToast, user?.uid]
  );

  const openWorkspaceTab = useCallback(
    (
      tab: WorkspaceTab,
      options?: {
        helpSectionId?: HelpSectionId | null;
        updateHash?: boolean;
        historyMode?: 'push' | 'replace';
      }
    ) => {
      const updateHash = options?.updateHash !== false;
      const writeHash = (hash: string) => {
        if (!updateHash) return;
        if (options?.historyMode === 'replace') {
          setUrlHashSilently(hash);
        } else {
          pushUrlHash(hash);
        }
      };
      if (
        !hasActiveProject &&
        (tab === 'editor' || tab === 'manuscript' || tab === 'imposition' || tab === 'preview3d')
      ) {
        setShowStartScreen(true);
        setActiveTab(tab);
        writeHash(formatTabHash(tab));
        showToast(
          `Откройте или создайте проект, чтобы перейти в раздел «${getWorkspaceTabLabel(tab)}».`
        );
        return;
      }
      setShowStartScreen(false);
      setActiveTab(tab);
      if (tab === 'help' && options?.helpSectionId) {
        setHelpTargetSection({
          id: options.helpSectionId,
          seq: helpTargetSeqRef.current++,
        });
        writeHash(formatHelpSectionHash(options.helpSectionId));
      } else {
        const urlProjectId = hasActiveProject
          ? activeCloudId || currentProjectRef.current.id
          : null;
        writeHash(formatTabHash(tab, urlProjectId));
      }
    },
    [hasActiveProject, activeCloudId, showToast]
  );

  // Sync live URL #hash changes (Back/Forward or pasting a deep link into the address bar)
  useEffect(() => {
    const syncFromUrl = () => {
      const viewKey = parsePublicViewFromHash(window.location.hash);
      if (viewKey) {
        setPendingHashProject(null);
        setPublicViewKey(viewKey);
        return;
      }
      const invite = parseInviteFromHashOrSearch(window.location.hash, window.location.search);
      if (invite.projectId && invite.key) {
        setPendingHashProject(null);
        setInviteParams({ projectId: invite.projectId, code: invite.key });
        setShowStartScreen(false);
        setActiveTab('projects');
        return;
      }
      const parsed = parseAppHash(window.location.hash);
      if (parsed.kind === 'start' || parsed.kind === 'none') {
        setPendingHashProject(null);
        setShowStartScreen(true);
        return;
      }
      if (parsed.kind === 'tab' && parsed.tab) {
        if (parsed.projectId) {
          const alreadyOpen =
            hasActiveProjectRef.current &&
            (currentProjectRef.current.id === parsed.projectId || activeCloudId === parsed.projectId);
          if (alreadyOpen) {
            setPendingHashProject(null);
            openWorkspaceTab(parsed.tab, { updateHash: false });
          } else {
            setPendingHashProject({
              projectId: parsed.projectId,
              tab: parsed.tab,
              seq: hashProjectSeqRef.current++,
            });
          }
          return;
        }
        setPendingHashProject(null);
        openWorkspaceTab(parsed.tab, {
          helpSectionId: parsed.helpSectionId ?? null,
          updateHash: false,
        });
      }
    };
    window.addEventListener('hashchange', syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncFromUrl);
      window.removeEventListener('popstate', syncFromUrl);
    };
  }, [openWorkspaceTab, activeCloudId]);

  // Resolve #tab?project=<id> after IndexedDB hydration (local-first) and optional cloud sign-in
  useEffect(() => {
    if (!pendingHashProject || !idbHydrated) return;
    if (publicViewKey || inviteParams.projectId) {
      setPendingHashProject(null);
      return;
    }

    const target = pendingHashProject;

    // Already open in workspace
    if (
      hasActiveProjectRef.current &&
      (currentProjectRef.current.id === target.projectId || activeCloudId === target.projectId)
    ) {
      setShowStartScreen(false);
      setActiveTab(target.tab);
      setPendingHashProject(null);
      return;
    }

    // 1. Local IndexedDB / recentProjects mirror first (works offline)
    const localMatch = recentProjectsRef.current.find(
      (r) => r.id === target.projectId || r.cloudProjectId === target.projectId
    );
    if (localMatch) {
      handleOpenRecentProject(localMatch, { tab: target.tab, historyMode: 'replace' });
      setPendingHashProject(null);
      return;
    }

    // 2. Local-only build without cloud backend
    if (!isCloudConfigured) {
      showToast('Проект не найден в локальной памяти этого браузера.');
      setPendingHashProject(null);
      return;
    }

    // 3. Wait for Firebase Auth before querying cloud
    if (!authReady) return;

    if (!user) {
      if (!signedOutDeepLinkNotifiedRef.current.has(target.projectId)) {
        signedOutDeepLinkNotifiedRef.current.add(target.projectId);
        showToast('Проект не найден локально. Войдите в аккаунт, чтобы открыть его из облака.');
      }
      return;
    }

    const attemptKey = `${target.projectId}:${user.uid}`;
    if (attemptedCloudDeepLinkRef.current.has(attemptKey)) return;
    attemptedCloudDeepLinkRef.current.add(attemptKey);

    let cancelled = false;
    setSyncStatus('Загрузка проекта по ссылке…');
    void fetchCloudProjectSnapshot(target.projectId).then((res) => {
      if (cancelled) return;
      if (res.status === 'ok') {
        setPublicViewMeta(null);
        setPublicViewKey('');
        setPageConflicts([]);
        setActiveCloudId(res.project.id);
        activateProject(res.project, {
          isDemo: false,
          pageNumber: 1,
          resetStack: true,
          tab: target.tab,
          historyMode: 'replace',
          urlProjectId: res.project.id,
        });
        showToast(`Открыт облачный проект «${res.project.title || 'Без названия'}».`);
        return;
      }
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      showToast(
        isOffline
          ? 'Не удалось загрузить проект — нет подключения к облаку.'
          : 'Проект недоступен или был удалён. Проверьте ссылку и аккаунт.'
      );
      setSyncStatus('Локальное автосохранение');
      setPendingHashProject(null);
    });

    return () => {
      cancelled = true;
    };
  }, [
    pendingHashProject,
    idbHydrated,
    publicViewKey,
    inviteParams.projectId,
    activeCloudId,
    authReady,
    user,
    handleOpenRecentProject,
    activateProject,
    showToast,
  ]);

  // Show one-time hint if user opened a deep link to a project-only tab with no open project
  const initialHashHintShownRef = useRef(false);
  useEffect(() => {
    if (initialHashHintShownRef.current) return;
    initialHashHintShownRef.current = true;
    const parsed = parseAppHash(window.location.hash);
    if (
      !hasActiveProject &&
      showStartScreen &&
      parsed.kind === 'tab' &&
      parsed.tab &&
      !parsed.projectId &&
      parsed.tab !== 'help' &&
      parsed.tab !== 'projects'
    ) {
      showToast(
        `Откройте или создайте проект, чтобы перейти в раздел «${getWorkspaceTabLabel(parsed.tab)}».`
      );
    }
  }, [hasActiveProject, showStartScreen, showToast]);

  const dispatchManuscriptAction = useCallback(
    (kind: ManuscriptExternalAction['kind']) => {
      setShowStartScreen(false);
      setActiveTab('manuscript');
      const id = manuscriptActionSeqRef.current++;
      setManuscriptAction({ id, kind });
    },
    []
  );

  const handleLocalVoiceCommand = useCallback(
    (cmd: LocalVoiceCommand): string => {
      const msg = describeLocalVoiceCommand(cmd);
      switch (cmd.kind) {
        case 'insert_break':
          dispatchManuscriptAction('insert_break');
          break;
        case 'remove_break':
          dispatchManuscriptAction('remove_break');
          break;
        case 'apply_manuscript':
          dispatchManuscriptAction('apply');
          break;
        case 'ai_split':
          dispatchManuscriptAction('smart_split');
          break;
        case 'undo':
          if (activeTab === 'manuscript') dispatchManuscriptAction('undo');
          else handleUndo();
          break;
        case 'redo':
          if (activeTab === 'manuscript') dispatchManuscriptAction('redo');
          else handleRedo();
          break;
        case 'navigate_tab':
          openWorkspaceTab(cmd.tab);
          break;
        case 'navigate_page': {
          const clamped = Math.max(1, Math.min(project.pages.length, cmd.pageNumber));
          setShowStartScreen(false);
          setActivePageNumber(clamped);
          setActiveTab('editor');
          showToast(`Открыта страница ${clamped}`);
          return `Открыта страница ${clamped}`;
        }
        case 'set_theme':
          setThemeMode(saveThemeMode(cmd.theme));
          break;
        case 'export':
          openExportModal(cmd.format);
          break;
        case 'create_snapshot': {
          const ts = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
          handleCreateSnapshot(`Голосовой снимок (${ts})`);
          break;
        }
        default:
          break;
      }
      showToast(msg);
      return msg;
    },
    [
      activeTab,
      dispatchManuscriptAction,
      handleCreateSnapshot,
      handleRedo,
      handleUndo,
      openExportModal,
      openWorkspaceTab,
      project.pages.length,
      showToast,
    ]
  );

  const handleFreeformVoiceCommand = useCallback(
    async (transcript: string): Promise<string> => {
      const action = await requestServerVoiceCommand({
        transcript,
        context: {
          activeTab,
          activePageNumber,
          totalPages: project.pages.length,
          formatId: project.settings.formatId,
          title: project.title,
          author: project.author,
        },
      });
      if (action.kind === 'manuscript_break') {
        dispatchManuscriptAction('insert_break');
        showToast(action.reply);
        return action.reply;
      }
      if (action.kind === 'manuscript_remove_break') {
        dispatchManuscriptAction('remove_break');
        showToast(action.reply);
        return action.reply;
      }
      if (action.kind === 'manuscript_smart_split') {
        dispatchManuscriptAction('smart_split');
        showToast(action.reply);
        return action.reply;
      }
      if (action.kind === 'tool') {
        const controller = agentControllerRef.current;
        if (!controller) {
          throw new Error('Контроллер команд студии ещё не готов.');
        }
        const result = await controller.call(action.toolName, action.args);
        if (!result.ok) {
          throw new Error(result.error.message);
        }
        showToast(action.reply);
        return action.reply;
      }
      showToast(action.reply);
      return action.reply;
    },
    [activePageNumber, activeTab, dispatchManuscriptAction, project, showToast]
  );

  const fileInputElement = (
    <input
      ref={openFileInputRef}
      type="file"
      accept=".pdf,.json,application/pdf,application/json"
      onChange={(e) => void handleOpenProjectFile(e)}
      className="hidden"
    />
  );

  return (
    <HelpDrawerProvider
      isDarkTheme={isDark}
      onOpenFullHelp={(sec) => openWorkspaceTab('help', { helpSectionId: sec })}
      onJumpToEditor={() => openWorkspaceTab('editor')}
      onJumpTo3D={() => openWorkspaceTab('preview3d')}
      onOpenStandaloneExport={() => openExportModal('html')}
    >
      {showStartScreen ? (
      <>
        {fileInputElement}
        <StartScreen
          recentProjects={recentProjects}
          autoOpenLastProject={autoOpenLastProject}
          guidedHintsEnabled={guidedHintsEnabled}
          themeMode={themeMode}
          user={user}
          authReady={authReady}
          signingIn={signingIn}
          cloudConfigured={isCloudConfigured}
          isAdmin={isVerifiedAdmin}
          onOpenAdminAccess={() => {
            setShowStartScreen(false);
            setActiveTab('projects');
            pushUrlHash('#projects');
            setAdminAccessFocusSeq((n) => n + 1);
          }}
          onSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
          onCycleTheme={handleCycleTheme}
          onOpenStandaloneExport={() => openExportModal('html')}
          onToggleAutoOpenLastProject={handleToggleAutoOpenLastProject}
          onToggleGuidedHints={handleToggleGuidedHints}
          onNewProject={() => setNewProjectModalOpen(true)}
          onOpenProjectFile={() => openFileInputRef.current?.click()}
          onOpenDemoProject={handleOpenDemoProject}
          onOpenRecentProject={handleOpenRecentProject}
          onRemoveRecentProject={handleRemoveRecentProject}
          onOpenCloudProjects={() => {
            setShowStartScreen(false);
            setActiveTab('projects');
            pushUrlHash('#projects');
          }}
          onOpenUserDefaults={() => setUserDefaultsModalOpen(true)}
          userDefaultsCount={defaultsCtrl.overrideCount}
          isCustomFirebaseConfig={isCustomFirebaseConfig}
          onOpenCustomFirebase={() => setByoFirebaseModalOpen(true)}
          onOpenHelp={() => {
            setShowStartScreen(false);
            setActiveTab('help');
            pushUrlHash('#help');
          }}
        />
        {toastNotice && (
          <ToastNotice
            message={toastNotice.message}
            isError={toastNotice.isError}
            actionLabel={toastNotice.actionLabel}
            onAction={toastNotice.onAction}
            onClose={dismissToast}
            positionClassName="bottom-5"
          />
        )}
        {exportModalOpen && (
          <React.Suspense fallback={null}>
            <PdfExportModal
              project={project}
              hasActiveProject={false}
              isDarkTheme={isDark}
              isOpen={exportModalOpen}
              initialTab="html"
              guidedHintsEnabled={guidedHintsEnabled}
              onClose={() => setExportModalOpen(false)}
              defaultsCtrl={defaultsCtrl}
            />
          </React.Suspense>
        )}
        <NewProjectModal
          isOpen={newProjectModalOpen}
          currentProjectTitle={hasActiveProject ? project.title : ''}
          onClose={() => setNewProjectModalOpen(false)}
          onConfirm={handleConfirmNewProject}
          onRequestOpenFile={() => openFileInputRef.current?.click()}
          userDefaults={userDefaults}
          onOpenDefaultsModal={() => setUserDefaultsModalOpen(true)}
        />
        <UserDefaultsModal
          isOpen={userDefaultsModalOpen}
          onClose={() => setUserDefaultsModalOpen(false)}
          defaultsCtrl={defaultsCtrl}
          hasActiveProject={false}
        />
        <BulkImportModal
          project={project}
          isOpen={bulkImportOpen}
          onClose={() => setBulkImportOpen(false)}
          onApplyImport={handleApplyBulkImport}
        />
      </>
      ) : (
    <div className="h-dvh w-screen flex flex-col overflow-hidden bg-[#F6F5F1] dark:bg-[#0B0B0D] text-[#171717] dark:text-[#EDEDEA]">
      {/* Top Bar — Brand — 6 single-line nav links — Account + 1 primary CTA */}
      <header className="min-h-14 pt-[env(safe-area-inset-top,0px)] shrink-0 px-3 sm:px-5 lg:px-6 border-b border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#101014] flex items-center justify-between gap-2 sm:gap-3 lg:gap-6">
        {/* Zone 1: Brand wordmark only */}
        <button
          type="button"
          onClick={() => openWorkspaceTab('manuscript')}
          className="font-editorial text-2xl font-semibold tracking-tight text-[#171717] dark:text-[#F5F5F2] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Строфа
        </button>

        {/* Zone 2: single-line #hash navigation links */}
        <nav aria-label="Разделы студии" className="hidden md:flex items-center gap-2.5 lg:gap-6">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            const href = formatTabHash(item.id);
            const hlEditor =
              item.id === 'editor' &&
              shouldHighlightPostApplyTab(suggestEditorTab, activeTab, guidedHintsEnabled);
            return (
              <a
                key={item.id}
                href={href}
                aria-current={active ? 'page' : undefined}
                title={hlEditor ? 'Рукопись применена — перейдите в редактор страниц' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  openWorkspaceTab(item.id);
                }}
                className={`relative py-4 text-[13px] lg:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-[#171717] dark:text-white'
                    : hlEditor
                      ? 'text-[#A63F1E] dark:text-[#F49A74] font-semibold'
                      : 'text-[#625E57] dark:text-[#9696A2] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                {item.label}
                {hlEditor && (
                  <span
                    aria-hidden="true"
                    className="absolute top-3 -right-2.5 w-2 h-2 rounded-full bg-[#C85A32] dark:bg-[#F08860]"
                  />
                )}
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#C85A32]" />
                )}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Account trigger + Save to Cloud (signed-in Google only) + 1 Primary CTA */}
        <div className="flex items-center gap-2 shrink-0">
          <AccountMenuButton
            user={user}
            authReady={authReady}
            signingIn={signingIn}
            cloudConfigured={isCloudConfigured}
            isAdmin={isVerifiedAdmin}
            onOpenAdminAccess={() => {
              openWorkspaceTab('projects');
              setAdminAccessFocusSeq((n) => n + 1);
            }}
            syncStatus={project.isCloud ? syncStatus : undefined}
            labelBreakpoint="lg"
            onSignIn={handleGoogleSignIn}
            onSignOut={handleSignOut}
            onOpenCloudProjects={() => openWorkspaceTab('projects')}
            onOpenUserDefaults={() => setUserDefaultsModalOpen(true)}
            userDefaultsCount={defaultsCtrl.overrideCount}
            isCustomFirebaseConfig={isCustomFirebaseConfig}
            onOpenCustomFirebase={() => setByoFirebaseModalOpen(true)}
          />

          {isCloudConfigured &&
            hasActiveProject &&
            user &&
            !user.isAnonymous &&
            !(typeof window !== 'undefined' && window.location.protocol === 'file:') && (
              <button
                type="button"
                onClick={handleHeaderSaveToCloud}
                disabled={savingToCloud}
                title={
                  project.isCloud
                    ? `Проект уже в облаке (${syncStatus}) — нажмите для управления доступом`
                    : cloudAccess.loaded && !cloudAccess.canCreateProjects
                      ? 'Создание новых облачных проектов ограничено белым списком владельца базы'
                      : 'Сохранить текущий проект в облако Firebase'
                }
                aria-label={
                  project.isCloud ? 'Проект в облаке — открыть настройки доступа' : 'Сохранить в облако'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                  project.isCloud
                    ? 'border-[#2E7D6B]/40 bg-[#2E7D6B]/10 text-[#226254] dark:text-[#7CD3BE] hover:bg-[#2E7D6B]/16'
                    : cloudAccess.loaded && !cloudAccess.canCreateProjects
                      ? 'border-[#DDD9CE] dark:border-[#2B2B34] bg-transparent text-[#6B6760] dark:text-[#8E8E98] hover:border-[#C85A32]/50'
                      : 'border-[#C85A32]/50 bg-[#C85A32]/8 text-[#A63F1E] dark:text-[#F49A74] hover:bg-[#C85A32]/16 hover:border-[#C85A32]'
                }`}
              >
                {savingToCloud ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                ) : project.isCloud ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <CloudUpload className="w-4 h-4 shrink-0" />
                )}
                <span className="hidden xl:inline">
                  {savingToCloud
                    ? 'Сохранение…'
                    : project.isCloud
                      ? 'В облаке'
                      : 'Сохранить в облако'}
                </span>
              </button>
            )}

          {hasActiveProject ? (
            <button
              type="button"
              onClick={() => openExportModal('pdf')}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="w-4 h-4 shrink-0" />
              <span>Экспорт</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setNewProjectModalOpen(true)}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>Новый проект</span>
            </button>
          )}
        </div>
      </header>

      {/* Workspace Sub-Bar: Clean Unboxed Metadata + Undo/Redo + Bulk Import + HTML + Theme */}
      <div className="h-10 shrink-0 px-2.5 sm:px-6 border-b border-[#E5E2D8] dark:border-[#1E1E24] bg-[#F3F1EB] dark:bg-[#121217] flex items-center justify-center sm:justify-between gap-2 sm:gap-3 text-xs">
        <div className="hidden sm:flex items-center gap-2 min-w-0 text-[#5C5952] dark:text-[#9A9AA6]">
          {hasActiveProject ? (
            <>
              <span
                className="flex items-baseline gap-1 min-w-0 truncate"
                title={
                  project.isCloud && project.ownerName
                    ? `${project.title} (${project.ownerName})`
                    : project.title
                }
              >
                <span className="font-medium text-[#171717] dark:text-[#E8E8EE] truncate">
                  {project.title}
                </span>
                {project.isCloud && project.ownerName && (
                  <span className="text-[#6B6760] dark:text-[#9A9AA6] shrink-0 max-w-[140px] truncate">
                    ({project.ownerName})
                  </span>
                )}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline font-mono-tabular whitespace-nowrap">
                {formatShort}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline font-mono-tabular whitespace-nowrap">
                {project.settings.sheetCount} лист. ({project.pages.length} стр.)
              </span>
              {!publicViewMeta && localSaveState !== 'idle' && (
                <>
                  <span aria-hidden="true" className="hidden md:inline">·</span>
                  <span
                    className={`hidden md:inline-flex items-center gap-1 whitespace-nowrap ${
                      localSaveState === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-[#6B6760] dark:text-[#9A9AA6]'
                    }`}
                    title={
                      localSaveState === 'saving'
                        ? 'Сохранение локальной копии в браузере (IndexedDB)…'
                        : localSaveState === 'error'
                          ? 'Не удалось записать локальную копию в IndexedDB (проверьте свободное место или режим инкогнито)'
                          : lastLocalSavedAtMs
                            ? `Локальная копия сохранена в браузере (IndexedDB) в ${new Date(lastLocalSavedAtMs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                            : 'Локальная копия сохранена в браузере (IndexedDB)'
                    }
                  >
                    {localSaveState === 'saving' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : localSaveState === 'error' ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <HardDrive className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {localSaveState === 'saving'
                        ? 'Локально…'
                        : localSaveState === 'error'
                          ? 'Ошибка локально'
                          : lastLocalSavedAtMs
                            ? `Локально · ${new Date(lastLocalSavedAtMs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
                            : 'Локально'}
                    </span>
                  </span>
                </>
              )}
              {project.isCloud && (
                <>
                  <span aria-hidden="true" className="hidden md:inline">·</span>
                  <span className="hidden md:inline-flex items-center gap-1 text-[#2E7D6B] dark:text-[#66C7AF] whitespace-nowrap">
                    <Cloud className="w-3.5 h-3.5" />
                    {collaborators.length > 1
                      ? `В облаке (${collaborators.length} уч. · ${ROLE_LABELS_RU[currentCloudRole]})`
                      : currentCloudRole !== 'owner'
                        ? `В облаке · ${ROLE_LABELS_RU[currentCloudRole]}`
                        : syncStatus}
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="text-[#6B6760] dark:text-[#9A9AA6]">
              Проект не открыт
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              const hash = formatTabHash(activeTab);
              setUrlHashSilently(hash);
              void copyDeepLinkToClipboard(hash).then((url) => {
                showToast(
                  url
                    ? `Ссылка на раздел «${getWorkspaceTabLabel(activeTab)}» скопирована (${hash}).`
                    : `Адрес раздела обновлён (${hash}).`
                );
              });
            }}
            title={`Скопировать ссылку на раздел «${getWorkspaceTabLabel(activeTab)}» (${formatTabHash(activeTab)})`}
            aria-label={`Скопировать ссылку на текущий раздел (${formatTabHash(activeTab)})`}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono-tabular text-[#7A756B] dark:text-[#8E8E9E] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-[#C85A32]/10 transition-colors shrink-0 cursor-pointer"
          >
            <Link2 className="w-3 h-3" />
            <span className="hidden xl:inline">{formatTabHash(activeTab)}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Undo / Redo */}
          <div className="flex items-center rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] overflow-hidden">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              title="Отменить (Ctrl+Z)"
              aria-label="Отменить последнее действие"
              className="p-1.5 text-[#4A4741] dark:text-[#C5C5CE] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!canRedo}
              title="Повторить (Ctrl+Shift+Z)"
              aria-label="Повторить действие"
              className="p-1.5 border-l border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title="Палитра команд (Ctrl+K / ⌘K)"
            aria-label="Открыть палитру команд"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#5C5952] dark:text-[#A8A8B3] hover:text-[#171717] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 text-xs transition-colors shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden lg:inline font-mono-tabular text-[10.5px] opacity-75">⌘K</span>
          </button>

          <button
            type="button"
            onClick={() => setNewProjectModalOpen(true)}
            title="Создать новый проект (пустой, из файла или демо)"
            aria-label="Создать новый проект"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-md border border-[#C85A32]/50 bg-[#C85A32]/10 text-[#A63F1E] dark:text-[#F49A74] hover:bg-[#C85A32]/18 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Новый проект</span>
            <span className="hidden sm:inline md:hidden">Новый</span>
          </button>

          <button
            type="button"
            onClick={() => openFileInputRef.current?.click()}
            title="Открыть сохранённый проект (.pdf с исходником или .json)"
            aria-label="Открыть проект из PDF или JSON"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#C85A32]" />
            <span className="hidden lg:inline">Открыть</span>
          </button>
          {fileInputElement}

          <button
            type="button"
            onClick={() => setBulkImportOpen(true)}
            title="Импорт стихов в текущий сборник (.docx, .md, .txt)"
            aria-label="Импорт стихов в текущий сборник"
            className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookPlus className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>Импорт стихов</span>
          </button>

          {isCloudConfigured &&
            hasActiveProject &&
            project.isCloud &&
            user &&
            !publicViewMeta &&
            !(typeof window !== 'undefined' && window.location.protocol === 'file:') && (
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                title="Открыть чат участников проекта и администратора"
                aria-label="Открыть чат проекта"
                className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#C85A32]" />
                <span className="hidden sm:inline">Чат</span>
              </button>
            )}

          {activeTab === 'editor' && (
            <button
              type="button"
              onClick={() => setMobileInspectorOpen(true)}
              aria-label="Открыть настройки страницы и формата"
              className="lg:hidden inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-xs font-medium text-[#2E2C28] dark:text-[#E0E0E6] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Настройки</span>
            </button>
          )}

          <VoiceControlWidget
            aiStatus={aiStatus}
            onExecuteLocal={handleLocalVoiceCommand}
            onExecuteFreeform={handleFreeformVoiceCommand}
          />

          <button
            type="button"
            onClick={() => openExportModal('html')}
            aria-label="Экспорт всей программы в автономный HTML"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5 text-[#C85A32]" />
            <span className="hidden md:inline">HTML-копия</span>
            <span className="md:hidden">HTML</span>
          </button>

          <ThemeCycleButton mode={themeMode} onCycle={handleCycleTheme} size="xs" />
        </div>
      </div>

      {/* Non-destructive Per-Page Cloud Collaboration Conflict Bar */}
      {pageConflicts.length > 0 && (
        <div className="shrink-0 px-4 sm:px-6 py-2 bg-[#B4532A]/12 border-b border-[#B4532A]/35 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#7A3015] dark:text-[#F4B494]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {pageConflicts[0].remoteUpdatedBy === 'Другое устройство'
                ? `На другом устройстве одновременно изменена стр. ${pageConflicts[0].pageNumber}. Ваша правка сохранена на экране — выберите вариант:`
                : `Соавтор одновременно изменил стр. ${pageConflicts[0].pageNumber}. Ваша правка сохранена на экране — выберите вариант:`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleKeepLocalConflict(pageConflicts[0])}
              className={`px-2.5 py-1 rounded-md border border-transparent bg-[#C85A32] text-white font-medium hover:bg-[#B24B26] cursor-pointer ${
                guidedHintsEnabled ? 'strofa-guide-static' : ''
              }`}
            >
              Оставить мою версию
            </button>
            <button
              type="button"
              onClick={() => handleAcceptRemoteConflict(pageConflicts[0])}
              className={`px-2.5 py-1 rounded-md border border-[#B4532A]/45 text-[#7A3015] dark:text-[#F4B494] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer ${
                guidedHintsEnabled ? 'strofa-guide-static font-medium' : ''
              }`}
            >
              {pageConflicts[0].remoteUpdatedBy === 'Другое устройство'
                ? 'Принять облачную версию'
                : 'Принять версию соавтора'}
            </button>
          </div>
        </div>
      )}

      {/* Public Snapshot Banner (no login required, strictly read-only) */}
      {publicViewMeta && (
        <div className="shrink-0 px-4 sm:px-6 py-2 bg-[#2E7D6B]/12 border-b border-[#2E7D6B]/30 text-[11px] sm:text-xs text-[#1E5C4E] dark:text-[#86DAC4] flex flex-wrap items-center justify-between gap-2">
          <span>
            Публичный снимок (только чтение) · обновлён{' '}
            {new Date(publicViewMeta.updatedAtMs).toLocaleString('ru-RU', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })}
            . Вход не требуется — доступны 3D, спуск полос и экспорт PDF/DOCX/HTML.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClonePublicViewLocally}
              className="px-2.5 py-1 rounded-md bg-[#2E7D6B] text-white text-[11px] font-medium hover:bg-[#246657] cursor-pointer whitespace-nowrap"
            >
              Сохранить себе копию
            </button>
          </div>
        </div>
      )}

      {/* Subtle Cloud Role Notice for Reader / Text-Only Editor */}
      {!publicViewMeta && activeCloudId && project.isCloud && (currentCloudRole === 'viewer' || currentCloudRole === 'editor') && (
        <div className="shrink-0 px-4 sm:px-6 py-1.5 bg-[#4F6CD9]/10 border-b border-[#4F6CD9]/25 text-[11px] sm:text-xs text-[#2E4396] dark:text-[#A9BAF9] flex items-center justify-between gap-2">
          <span>
            {currentCloudRole === 'viewer'
              ? 'Роль «Читатель»: просмотр, спуск, 3D и экспорт PDF/DOCX/HTML. Облачные правки отключены.'
              : 'Роль «Редактор»: можно править тексты страниц (заголовок, эпиграф, стихи, сноска). Формат, поля и стили защищены.'}
          </span>
        </div>
      )}

      {/* Main Workspace Area */}
      <main id="main-content" aria-label="Рабочая область студии" className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden relative">
        {toastNotice && (
          <ToastNotice
            message={toastNotice.message}
            isError={toastNotice.isError}
            actionLabel={toastNotice.actionLabel}
            onAction={toastNotice.onAction}
            onClose={dismissToast}
            positionClassName="bottom-16 md:bottom-5"
          />
        )}

        {activeTab === 'editor' && (
          <>
            <PageStripSidebar
              pages={project.pages}
              settings={project.settings}
              activePageNumber={activePageNumber}
              onSelectPage={setActivePageNumber}
              collaborators={collaborators}
              currentUid={user?.uid}
            />

            <WysiwygPageCanvas
              pages={canvasPreviewPages}
              settings={canvasPreviewSettings}
              activePageNumber={activePageNumber}
              onSelectPage={setActivePageNumber}
              onUpdatePage={handleUpdatePage}
              onUpdateSettings={handleUpdateSettings}
              viewMode={editorViewMode}
              onViewModeChange={setEditorViewMode}
              showGuides={showGuides}
              onToggleGuides={() => setShowGuides((v) => !v)}
              grayscalePreview={grayscalePreview}
              onToggleGrayscalePreview={() => setGrayscalePreview((v) => !v)}
              zoom={zoom}
              onZoomChange={setZoom}
              collaborators={collaborators}
              currentUid={user?.uid}
            />

            {/* Desktop Inspector */}
            <div className="hidden lg:flex h-full">
              <InspectorPanel
                projectTitle={project.title}
                projectAuthor={project.author}
                settings={project.settings}
                activePage={activePage}
                onUpdateProjectMeta={handleUpdateProjectMeta}
                onUpdateSettings={handleUpdateSettings}
                onChangeSheetCount={handleChangeSheetCount}
                onUpdatePage={handleUpdatePage}
                onResetPageStyle={handleResetPageStyle}
                onPreviewFont={setPreviewFont}
                defaultsCtrl={defaultsCtrl}
              />
            </div>

            {/* Mobile Inspector Slide-Over Drawer */}
            {mobileInspectorOpen && (
              <div className="lg:hidden fixed inset-0 z-40 flex justify-end bg-black/55">
                <div className="w-[min(360px,92vw)] h-full flex flex-col bg-[#FAF9F6] dark:bg-[#121216] shadow-2xl">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#DDD9CE] dark:border-[#222228]">
                    <span className="text-sm font-semibold">Параметры страницы и печати</span>
                    <button
                      type="button"
                      onClick={() => setMobileInspectorOpen(false)}
                      aria-label="Закрыть панель настроек"
                      className="p-1.5 rounded-md cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden">
                    <InspectorPanel
                      projectTitle={project.title}
                      projectAuthor={project.author}
                      settings={project.settings}
                      activePage={activePage}
                      onUpdateProjectMeta={handleUpdateProjectMeta}
                      onUpdateSettings={handleUpdateSettings}
                      onChangeSheetCount={handleChangeSheetCount}
                      onUpdatePage={handleUpdatePage}
                      onResetPageStyle={handleResetPageStyle}
                      onPreviewFont={setPreviewFont}
                      defaultsCtrl={defaultsCtrl}
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'manuscript' && (
          <ManuscriptView
            project={project}
            initialText={manuscriptDraft?.text ?? null}
            sourceFilename={manuscriptDraft?.filename ?? null}
            aiStatus={aiStatus}
            externalAction={manuscriptAction}
            guidedHintsEnabled={guidedHintsEnabled}
            pageCountMode={pageCountMode}
            onChangePageCountMode={handleChangePageCountMode}
            onDisableGuidedHints={() => handleToggleGuidedHints(false)}
            onApplyManuscript={handleApplyManuscript}
            onDraftChange={(text, filename) => setManuscriptDraft({ text, filename })}
            onNotify={showToast}
            onJumpToPage={(pageNum) => {
              setActivePageNumber(pageNum);
              openWorkspaceTab('editor');
            }}
          />
        )}

        {activeTab === 'imposition' && (
          <ImpositionView
            pages={project.pages}
            settings={project.settings}
            onUpdateSettings={handleUpdateSettings}
            onChangeSheetCount={handleChangeSheetCount}
            onSelectPageAndEdit={(pageNum) => {
              setActivePageNumber(pageNum);
              openWorkspaceTab('editor');
            }}
            onOpenPdfExport={() => openExportModal('pdf')}
            guidedHintsEnabled={guidedHintsEnabled}
            defaultsCtrl={defaultsCtrl}
          />
        )}

        {activeTab === 'preview3d' && (
          <React.Suspense
            fallback={
              <div className="flex h-full min-h-[420px] flex-1 flex-col items-center justify-center gap-3 text-sm text-neutral-500 dark:text-neutral-400">
                <Loader2 className="h-6 w-6 animate-spin text-[#C85A32]" />
                <span>Загрузка 3D-просмотрщика…</span>
              </div>
            }
          >
            <Booklet3DViewer
              pages={project.pages}
              settings={project.settings}
              initialPageNumber={activePageNumber}
              isDarkTheme={isDark}
              onOpenPageInEditor={(pageNum) => {
                setActivePageNumber(pageNum);
                openWorkspaceTab('editor');
              }}
            />
          </React.Suspense>
        )}

        {activeTab === 'projects' && (
          <ProjectsPanel
            user={user}
            authReady={authReady}
            isCloudConfigured={isCloudConfigured}
            isCustomFirebaseConfig={isCustomFirebaseConfig}
            activeDatabaseId={activeFirestoreDatabaseId}
            onOpenCustomFirebase={() => setByoFirebaseModalOpen(true)}
            cloudAccess={cloudAccess}
            currentProject={project}
            cloudProjects={cloudProjects}
            loadingCloudList={loadingCloudList}
            collaborators={collaborators}
            currentCloudRole={currentCloudRole}
            projectInvites={projectInvites}
            loadingInvites={loadingInvites}
            publishedView={publishedView}
            loadingPublishedView={loadingPublishedView}
            syncStatus={syncStatus}
            snapshots={snapshots}
            initialJoinProjectId={inviteParams.projectId}
            initialJoinCode={inviteParams.code}
            onSignIn={handleGoogleSignIn}
            onSignOut={handleSignOut}
            onSaveCurrentToCloud={handleSaveCurrentToCloud}
            onListAllowedCreators={handleListAllowedCreators}
            onUpsertAllowedCreator={handleUpsertAllowedCreator}
            onDeleteAllowedCreator={handleDeleteAllowedCreator}
            onChangeCreationMode={handleChangeCreationMode}
            adminAccessFocusSeq={adminAccessFocusSeq}
            onRefreshCloudAccess={handleRefreshCloudAccess}
            onOpenProjectChat={() => setChatOpen(true)}
            onCreateNewProject={(title, author, sheetCount) => {
              const fresh = createEmptyChapbookProject(
                title,
                author,
                sheetCount,
                user?.uid || 'local',
                user?.displayName || author,
                undefined,
                undefined,
                userDefaults
              );
              setPublicViewMeta(null);
              setPublicViewKey('');
              setActiveCloudId(null);
              setPageConflicts([]);
              activateProject(fresh, { isDemo: false, pageNumber: 1, resetStack: true, tab: 'editor' });
            }}
            onLoadDemoProject={handleOpenDemoProject}
            onOpenCloudProject={handleOpenCloudProject}
            onDeleteCloudProject={handleDeleteCloudProject}
            onPublishView={handlePublishView}
            onRotateView={handleRotateView}
            onDeleteView={handleDeleteView}
            onCreateInvite={handleCreateInvite}
            onToggleInviteEnabled={handleToggleInviteEnabled}
            onToggleInviteAnonymous={handleToggleInviteAnonymous}
            onRotateInvite={handleRotateInvite}
            onDeleteInvite={handleDeleteInvite}
            onChangeMemberRole={handleChangeMemberRole}
            onRemoveMember={handleRemoveMember}
            onInspectInvite={handleInspectInvite}
            onJoinSharedProject={handleJoinSharedProject}
            onJoinAsGuest={handleJoinAsGuest}
            onOpenStandaloneExport={() => openExportModal('html')}
            onOpenBulkImport={() => setBulkImportOpen(true)}
            onImportJsonProject={(imported) => {
              setPublicViewMeta(null);
              setPublicViewKey('');
              setActiveCloudId(null);
              setPageConflicts([]);
              activateProject(imported, {
                isDemo: isDemoChapbookProject(imported),
                pageNumber: 1,
                resetStack: true,
                tab: 'editor',
              });
            }}
            onCreateSnapshot={handleCreateSnapshot}
            onRestoreSnapshot={handleRestoreSnapshot}
            onDeleteSnapshot={handleDeleteSnapshot}
            autoOpenLastProject={autoOpenLastProject}
            onToggleAutoOpenLastProject={handleToggleAutoOpenLastProject}
            guidedHintsEnabled={guidedHintsEnabled}
            onToggleGuidedHints={handleToggleGuidedHints}
            onOpenStartScreen={() => {
              setChatOpen(false);
              setShowStartScreen(true);
              pushUrlHash('#start');
            }}
          />
        )}

        {activeTab === 'help' && (
          <React.Suspense
            fallback={
              <div className="flex h-full min-h-[320px] flex-1 flex-col items-center justify-center gap-3 text-sm text-neutral-500 dark:text-neutral-400">
                <Loader2 className="h-5 w-5 animate-spin text-[#C85A32]" />
                <span>Загрузка справки…</span>
              </div>
            }
          >
            <HelpView
              isDarkTheme={isDark}
              targetSection={helpTargetSection}
              onJumpToEditor={() => openWorkspaceTab('editor')}
              onJumpTo3D={() => openWorkspaceTab('preview3d')}
              onOpenStandaloneExport={() => openExportModal('html')}
            />
          </React.Suspense>
        )}
      </main>

      {/* Mobile Compact Bottom Navigation with Icons & Safe-Area Inset */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden shrink-0 border-t border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#101014] grid grid-cols-6 pb-[env(safe-area-inset-bottom,0px)]"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          const IconComp = item.icon;
          const hlEditor =
            item.id === 'editor' &&
            shouldHighlightPostApplyTab(suggestEditorTab, activeTab, guidedHintsEnabled);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => openWorkspaceTab(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[54px] py-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active || hlEditor
                  ? 'text-[#C85A32] dark:text-[#F08860]'
                  : 'text-[#625E57] dark:text-[#9696A2]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-3 right-3 h-[2px] rounded-b-xs bg-[#C85A32]"
                />
              )}
              {hlEditor && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-3 w-2 h-2 rounded-full bg-[#C85A32] dark:bg-[#F08860]"
                />
              )}
              <IconComp className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full px-1">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Unified High-Resolution PDF (Vector + Raster + Preflight) & Standalone HTML Export Modal */}
      {exportModalOpen && (
        <React.Suspense fallback={null}>
          <PdfExportModal
            project={project}
            hasActiveProject={hasActiveProject}
            isDarkTheme={isDark}
            isOpen={exportModalOpen}
            initialTab={exportModalTab}
            guidedHintsEnabled={guidedHintsEnabled}
            onClose={() => setExportModalOpen(false)}
            onJumpToPage={(pageNum) => {
              setActivePageNumber(pageNum);
              openWorkspaceTab('editor');
            }}
            defaultsCtrl={defaultsCtrl}
          />
        </React.Suspense>
      )}

      {/* New Project Wizard Modal */}
      <NewProjectModal
        isOpen={newProjectModalOpen}
        currentProjectTitle={hasActiveProject ? project.title : ''}
        onClose={() => setNewProjectModalOpen(false)}
        onConfirm={handleConfirmNewProject}
        onRequestOpenFile={() => openFileInputRef.current?.click()}
        userDefaults={userDefaults}
        onOpenDefaultsModal={() => setUserDefaultsModalOpen(true)}
      />

      {/* Per-user Defaults Review Modal */}
      <UserDefaultsModal
        isOpen={userDefaultsModalOpen}
        onClose={() => setUserDefaultsModalOpen(false)}
        defaultsCtrl={defaultsCtrl}
        hasActiveProject={hasActiveProject}
      />

      {/* Bulk Poem Import Modal (.docx / .md / .txt) */}
      <BulkImportModal
        project={project}
        isOpen={bulkImportOpen}
        onClose={() => setBulkImportOpen(false)}
        onApplyImport={handleApplyBulkImport}
        onOpenInManuscript={(rawText, filename) => {
          setHasActiveProject(true);
          setShowStartScreen(false);
          setManuscriptDraft({ text: rawText, filename });
          setActiveTab('manuscript');
          pushUrlHash('#manuscript');
        }}
      />
      {/* Real-Time Project Collaboration Chat Drawer */}
      <ProjectChatDrawer
        open={chatOpen && Boolean(activeCloudId && project.isCloud && user && !publicViewMeta)}
        onClose={() => setChatOpen(false)}
        projectId={activeCloudId}
        projectTitle={project.title}
        user={user}
        collaborators={collaborators}
        authorRole={isVerifiedAdmin ? 'admin' : currentCloudRole}
        isAdmin={isVerifiedAdmin}
        isOwner={Boolean(user && project.ownerId === user.uid)}
        activePageNumber={activePageNumber}
        totalPages={project.pages.length}
        onJumpToPage={(pageNum) => {
          setActivePageNumber(pageNum);
          openWorkspaceTab('editor');
        }}
      />
    </div>
      )}
      <ByoFirebaseModal
        isOpen={byoFirebaseModalOpen}
        onClose={() => setByoFirebaseModalOpen(false)}
        isCustomActive={isCustomFirebaseConfig}
        hasDefaultConfig={hasDefaultFirebaseConfig}
        activeProjectId={activeFirebaseProjectId}
        activeDatabaseId={activeFirestoreDatabaseId}
        onBeforeReloadSignOut={isCloudConfigured && user ? handleSignOut : undefined}
        onNotify={(msg) => showToast(msg)}
      />
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        hasActiveProject={hasActiveProject}
        canUndo={canUndo}
        canRedo={canRedo}
        grayscalePreview={grayscalePreview}
        showGuides={showGuides}
        chatAvailable={Boolean(activeCloudId && project.isCloud && user && !publicViewMeta)}
        onNavigate={(tab) => openWorkspaceTab(tab)}
        onOpenExport={(tab) => openExportModal(tab)}
        onNewProject={() => setNewProjectModalOpen(true)}
        onCreateSnapshot={() => {
          const ts = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
          handleCreateSnapshot(`Ручной снимок (${ts})`);
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleGrayscale={() => setGrayscalePreview((v) => !v)}
        onToggleGuides={() => setShowGuides((v) => !v)}
        onCycleTheme={handleCycleTheme}
        onOpenChat={() => setChatOpen(true)}
        onOpenDefaults={() => setUserDefaultsModalOpen(true)}
        onApplyFont={(fontId) => handleUpdateSettings({ defaultFont: fontId })}
        onApplyFontPair={(headingFont, bodyFont) =>
          handleUpdateSettings({ headingFont, defaultFont: bodyFont })
        }
      />
      <OfflineIndicator />
    </HelpDrawerProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudioApp />
    </ErrorBoundary>
  );
}
