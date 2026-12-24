import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  BookPlus,
  Box,
  Cloud,
  Code2,
  FileDown,
  FilePlus2,
  FileText,
  FolderKanban,
  FolderOpen,
  HelpCircle,
  Layers,
  Redo2,
  SlidersHorizontal,
  Undo2,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageStripSidebar } from './components/PageStripSidebar';
import { WysiwygPageCanvas } from './components/WysiwygPageCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { ImpositionView } from './components/ImpositionView';
import { Booklet3DViewer } from './components/Booklet3DViewer';
import { ProjectsPanel } from './components/ProjectsPanel';
import { PdfExportModal, type ExportModalTab } from './components/PdfExportModal';
import { BulkImportModal } from './components/BulkImportModal';
import { NewProjectModal, type NewProjectPayload } from './components/NewProjectModal';
import { HelpView } from './components/HelpView';
import { StartScreen } from './components/StartScreen';
import { ThemeCycleButton } from './components/ThemeCycleButton';
import { ManuscriptView } from './components/ManuscriptView';
import {
  createEmptyChapbookProject,
  createSeedChapbookProject,
} from './data/defaultChapbook';
import {
  auth,
  createCloudProject,
  deleteCloudProjectById,
  joinSharedCloudProject,
  listUserCloudProjects,
  saveCloudPage,
  signInWithGoogle,
  signOutUser,
  subscribeToLiveCloudProject,
  syncCloudPageResize,
  updateCloudProjectFields,
  updateCollaboratorActivePage,
} from './services/firebase';
import {
  PAPER_FORMATS,
  type BookletSettings,
  type ChapbookPage,
  type ChapbookProject,
  type CloudProjectSummary,
  type CollaboratorPresence,
  type WorkspaceTab,
} from './types/chapbook';
import { resizePagesForSheetCount, sanitizeImportedChapbookProject } from './utils/imposition';
import {
  createHistoryState,
  deleteLocalSnapshot,
  listLocalSnapshots,
  pushHistory,
  redoHistory,
  resetHistory,
  saveLocalSnapshot,
  undoHistory,
  type HistoryState,
  type ProjectBackupSnapshot,
} from './utils/historyStack';
import {
  mergeCloudPagesWithLocal,
  type PageEditConflict,
} from './utils/collabMerge';
import {
  isDemoChapbookProject,
  isValidChapbookProject,
  LEGACY_DRAFT_STORAGE_KEY,
  loadStartupPrefs,
  migrateLegacyDraftIntoRecent,
  removeRecentProject,
  saveStartupPrefs,
  upsertRecentProject,
  type RecentProjectEntry,
} from './utils/recentProjects';
import {
  cycleThemeMode,
  loadThemeMode,
  resolveIsDark,
  saveThemeMode,
  type ThemeMode,
} from './utils/themePreference';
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
  recentProjects: RecentProjectEntry[];
  autoOpenLastProject: boolean;
}

function resolveInitialSession(): InitialSessionState {
  const startupPrefs = loadStartupPrefs();
  const recentProjects = migrateLegacyDraftIntoRecent(LOCAL_STORAGE_KEY);
  const embedded =
    typeof window !== 'undefined' ? window.__STROFA_EMBEDDED_STATE__?.project : undefined;
  const hasInvite =
    typeof window !== 'undefined' &&
    Boolean(new URLSearchParams(window.location.search).get('project'));

  // 1. Standalone HTML copy with embedded project always opens that exact book immediately
  if (embedded && isValidChapbookProject(embedded)) {
    const localDraft = recentProjects.find((item) => item.id === embedded.id)?.project;
    const chosen =
      localDraft && (localDraft.updatedAtMs || 0) > (embedded.updatedAtMs || 0)
        ? { ...localDraft, isCloud: false }
        : { ...embedded, isCloud: false };
    return {
      project: chosen,
      isDemo: isDemoChapbookProject(chosen),
      hasActiveProject: true,
      showStartScreen: false,
      initialTab: 'editor',
      recentProjects,
      autoOpenLastProject: startupPrefs.autoOpenLastProject,
    };
  }

  // 2. Shared cloud invite link goes straight to Projects panel
  if (hasInvite) {
    const latest = recentProjects[0];
    return {
      project: latest ? { ...latest.project, isCloud: false } : createSeedChapbookProject(),
      isDemo: latest ? Boolean(latest.isDemo) : true,
      hasActiveProject: Boolean(latest),
      showStartScreen: false,
      initialTab: 'projects',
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
      showStartScreen: false,
      initialTab: 'editor',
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
    initialTab: 'editor',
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
  const [hasActiveProject, setHasActiveProject] = useState<boolean>(initialSession.hasActiveProject);
  const [currentProjectIsDemo, setCurrentProjectIsDemo] = useState<boolean>(initialSession.isDemo);
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(
    initialSession.recentProjects
  );
  const [autoOpenLastProject, setAutoOpenLastProject] = useState<boolean>(
    initialSession.autoOpenLastProject
  );
  const [history, setHistory] = useState<HistoryState<ChapbookProject>>(() =>
    createHistoryState(initialSession.project)
  );
  const project = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  const [snapshots, setSnapshots] = useState<ProjectBackupSnapshot[]>(() => listLocalSnapshots());
  const [manuscriptDraft, setManuscriptDraft] = useState<{
    text: string;
    filename: string | null;
  } | null>(null);
  const [activePageNumber, setActivePageNumber] = useState<number>(5);
  const [editorViewMode, setEditorViewMode] = useState<'spread' | 'single'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'single' : 'spread'
  );

  useEffect(() => {
    void registerOfflineBrowserFonts();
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
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState<boolean>(false);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [exportModalTab, setExportModalTab] = useState<ExportModalTab>('pdf');
  const [newProjectModalOpen, setNewProjectModalOpen] = useState<boolean>(false);
  const [bulkImportOpen, setBulkImportOpen] = useState<boolean>(false);
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const [pageConflicts, setPageConflicts] = useState<PageEditConflict[]>([]);
  const openFileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastNotice(msg);
    window.setTimeout(() => {
      setToastNotice((curr) => (curr === msg ? null : curr));
    }, 4000);
  }, []);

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
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [cloudProjects, setCloudProjects] = useState<CloudProjectSummary[]>([]);
  const [loadingCloudList, setLoadingCloudList] = useState<boolean>(false);
  const [activeCloudId, setActiveCloudId] = useState<string | null>(null);
  const [collaborators, setCollaborators] = useState<CollaboratorPresence[]>([]);
  const [syncStatus, setSyncStatus] = useState<string>('Локальное автосохранение');

  // Parse URL invite query (?project=...&code=...)
  const inviteParams = useMemo(() => {
    if (typeof window === 'undefined') return { projectId: '', code: '' };
    const sp = new URLSearchParams(window.location.search);
    return {
      projectId: sp.get('project') || '',
      code: sp.get('code') || '',
    };
  }, []);

  useEffect(() => {
    if (inviteParams.projectId) {
      setActiveTab('projects');
    }
  }, [inviteParams.projectId]);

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

  // Local draft auto-save + recent projects index (debounced 500ms, only when a real project is open)
  useEffect(() => {
    if (!hasActiveProject) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(project));
      } catch {
        // Ignore quota errors
      }
      setRecentProjects(
        upsertRecentProject(project, {
          isDemo: currentProjectIsDemo,
          updatedAtMs: project.updatedAtMs || Date.now(),
        })
      );
    }, 500);
    return () => window.clearTimeout(timer);
  }, [project, hasActiveProject, currentProjectIsDemo]);

  const handleToggleAutoOpenLastProject = useCallback((enabled: boolean) => {
    const saved = saveStartupPrefs({ autoOpenLastProject: enabled });
    setAutoOpenLastProject(saved.autoOpenLastProject);
  }, []);

  const activateProject = useCallback(
    (
      nextProj: ChapbookProject,
      options: { isDemo: boolean; pageNumber: number; resetStack?: boolean; tab?: WorkspaceTab }
    ) => {
      const normalized: ChapbookProject = {
        ...nextProj,
        updatedAtMs: nextProj.updatedAtMs || Date.now(),
      };
      setHasActiveProject(true);
      setShowStartScreen(false);
      setCurrentProjectIsDemo(options.isDemo);
      if (options.resetStack) {
        updateProjectWithHistory(() => normalized, { resetStack: true });
      } else {
        updateProjectWithHistory(() => normalized);
      }
      setRecentProjects(
        upsertRecentProject(normalized, {
          isDemo: options.isDemo,
          updatedAtMs: normalized.updatedAtMs,
        })
      );
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(normalized));
      } catch {
        // Ignore quota errors
      }
      setActivePageNumber(options.pageNumber);
      setActiveTab(options.tab || 'editor');
    },
    [updateProjectWithHistory]
  );

  const handleOpenDemoProject = useCallback(() => {
    const demo = createSeedChapbookProject(
      user?.uid || 'local',
      user?.displayName || 'А. Соколов'
    );
    setActiveCloudId(null);
    setPageConflicts([]);
    activateProject(demo, { isDemo: true, pageNumber: 5, resetStack: true, tab: 'editor' });
    showToast('Открыт демо-пример «Шёпот бумаги».');
  }, [user, activateProject, showToast]);

  const handleOpenRecentProject = useCallback(
    (entry: RecentProjectEntry) => {
      setActiveCloudId(null);
      setPageConflicts([]);
      const reopened: ChapbookProject = {
        ...entry.project,
        isCloud: false,
        updatedAtMs: Date.now(),
      };
      activateProject(reopened, {
        isDemo: Boolean(entry.isDemo),
        pageNumber: Math.min(entry.project.pages.length >= 5 ? 5 : 1, entry.project.pages.length),
        resetStack: true,
        tab: 'editor',
      });
      showToast(`Открыт проект «${reopened.title || 'Без названия'}».`);
    },
    [activateProject, showToast]
  );

  const handleRemoveRecentProject = useCallback((projectId: string) => {
    setRecentProjects(removeRecentProject(projectId));
  }, []);

  // Firebase Auth listener
  const refreshCloudList = useCallback(async (uid: string) => {
    setLoadingCloudList(true);
    try {
      const list = await listUserCloudProjects(uid);
      setCloudProjects(list);
    } catch (err) {
      console.error('Failed to list cloud projects:', err);
    } finally {
      setLoadingCloudList(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setSyncStatus('Готов к синхронизации');
        void refreshCloudList(nextUser.uid);
      } else {
        setCloudProjects([]);
        setActiveCloudId(null);
        setCollaborators([]);
        setPageConflicts([]);
        setSyncStatus('Локальное автосохранение');
      }
    });
    return unsub;
  }, [refreshCloudList]);

  // Live Firestore real-time subscription with per-page conflict-safe merge
  const pendingPageTimersRef = useRef<Map<number, number>>(new Map());
  const pendingMetaTimerRef = useRef<number | null>(null);
  const currentUidRef = useRef<string | null>(null);
  currentUidRef.current = user?.uid ?? null;

  useEffect(() => {
    if (!authReady || !user || !activeCloudId) return;

    setSyncStatus('Синхронизация в реальном времени');
    const unsubscribe = subscribeToLiveCloudProject(activeCloudId, {
      onProjectUpdate: (meta, updatedBy) => {
        updateProjectWithHistory(
          (prev) => {
            if (pendingMetaTimerRef.current !== null && updatedBy === currentUidRef.current) {
              return prev;
            }
            return {
              ...prev,
              ...meta,
              isCloud: true,
            };
          },
          { skipHistory: true }
        );
      },
      onPagesUpdate: (remotePages) => {
        const pendingSet = new Set(pendingPageTimersRef.current.keys());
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
      onError: (err) => {
        console.error('Live sync error:', err);
        setSyncStatus('Ошибка доступа к облаку');
      },
    });

    return unsubscribe;
  }, [authReady, user, activeCloudId, updateProjectWithHistory]);

  // Update active page presence in Firestore when collaborating (throttled)
  useEffect(() => {
    if (!user || !activeCloudId) return;
    const timer = window.setTimeout(() => {
      void updateCollaboratorActivePage(
        activeCloudId,
        user.uid,
        activePageNumber,
        user.displayName || 'Соавтор'
      );
    }, 900);
    return () => window.clearTimeout(timer);
  }, [user, activeCloudId, activePageNumber]);

  // Schedule debounced Firestore writes (Quota Efficiency: >= 1.2s debounce, granular per-page)
  const scheduleCloudPageSave = useCallback(
    (updatedPage: ChapbookPage) => {
      if (!activeCloudId || !user) return;
      const existingTimer = pendingPageTimersRef.current.get(updatedPage.pageNumber);
      if (existingTimer) window.clearTimeout(existingTimer);
      setSyncStatus('Сохранение изменений…');

      const timerId = window.setTimeout(async () => {
        pendingPageTimersRef.current.delete(updatedPage.pageNumber);
        try {
          await saveCloudPage(activeCloudId, updatedPage, user.uid);
          setSyncStatus('Сохранено в облаке');
        } catch (err) {
          console.error('Cloud page save error:', err);
          setSyncStatus('Ошибка сохранения');
        }
      }, 1200);

      pendingPageTimersRef.current.set(updatedPage.pageNumber, timerId);
    },
    [activeCloudId, user]
  );

  const scheduleCloudMetaSave = useCallback(
    (nextProj: ChapbookProject) => {
      if (!activeCloudId || !user) return;
      if (pendingMetaTimerRef.current) window.clearTimeout(pendingMetaTimerRef.current);
      setSyncStatus('Сохранение настроек…');

      pendingMetaTimerRef.current = window.setTimeout(async () => {
        pendingMetaTimerRef.current = null;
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
          setSyncStatus('Сохранено в облаке');
        } catch (err) {
          console.error('Cloud metadata save error:', err);
          setSyncStatus('Ошибка сохранения');
        }
      }, 1200);
    },
    [activeCloudId, user]
  );

  const syncProjectDiffToCloud = useCallback(
    (prevProj: ChapbookProject, nextProj: ChapbookProject) => {
      if (!activeCloudId || !user) return;
      if (
        prevProj.title !== nextProj.title ||
        prevProj.author !== nextProj.author ||
        JSON.stringify(prevProj.settings) !== JSON.stringify(nextProj.settings)
      ) {
        scheduleCloudMetaSave(nextProj);
      }
      if (prevProj.pages.length !== nextProj.pages.length) {
        void syncCloudPageResize(activeCloudId, nextProj.pages, prevProj.pages.length, user.uid);
        return;
      }
      for (let i = 0; i < nextProj.pages.length; i += 1) {
        if (prevProj.pages[i] !== nextProj.pages[i]) {
          scheduleCloudPageSave(nextProj.pages[i]);
        }
      }
    },
    [activeCloudId, user, scheduleCloudMetaSave, scheduleCloudPageSave]
  );

  // Undo / Redo Actions + Keyboard Shortcuts (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y)
  const handleUndo = useCallback(() => {
    setHistory((prevHist) => {
      if (prevHist.past.length === 0) return prevHist;
      const nextHist = undoHistory(prevHist);
      lastEditMetaRef.current = { key: '', atMs: 0 };
      syncProjectDiffToCloud(prevHist.present, nextHist.present);
      setActivePageNumber((curr) => Math.min(curr, nextHist.present.pages.length));
      return nextHist;
    });
  }, [syncProjectDiffToCloud]);

  const handleRedo = useCallback(() => {
    setHistory((prevHist) => {
      if (prevHist.future.length === 0) return prevHist;
      const nextHist = redoHistory(prevHist);
      lastEditMetaRef.current = { key: '', atMs: 0 };
      syncProjectDiffToCloud(prevHist.present, nextHist.present);
      setActivePageNumber((curr) => Math.min(curr, nextHist.present.pages.length));
      return nextHist;
    });
  }, [syncProjectDiffToCloud]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTextField =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if (isTextField) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          handleUndo();
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (canRedo) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUndo, canRedo, handleUndo, handleRedo]);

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
      }
      updateProjectWithHistory((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.pageNumber === conflict.pageNumber ? conflict.remotePage : p
        ),
        updatedAtMs: Date.now(),
      }));
      setPageConflicts((prev) => prev.filter((c) => c.pageNumber !== conflict.pageNumber));
      showToast(`Стр. ${conflict.pageNumber}: принята версия соавтора.`);
    },
    [updateProjectWithHistory, showToast]
  );

  // Handlers
  const handleUpdatePage = useCallback(
    (pageNumber: number, patch: Partial<ChapbookPage>) => {
      const isStructuralPatch =
        'kind' in patch || 'illustration' in patch || 'style' in patch;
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
    [scheduleCloudPageSave, updateProjectWithHistory]
  );

  const handleResetPageStyle = useCallback(
    (pageNumber: number) => {
      handleUpdatePage(pageNumber, { style: {} });
    },
    [handleUpdatePage]
  );

  const handleUpdateProjectMeta = useCallback(
    (patch: { title?: string; author?: string }) => {
      updateProjectWithHistory(
        (prev) => {
          const next = { ...prev, ...patch, updatedAtMs: Date.now() };
          scheduleCloudMetaSave(next);
          return next;
        },
        { coalesceKey: 'meta' }
      );
    },
    [scheduleCloudMetaSave, updateProjectWithHistory]
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<BookletSettings>) => {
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
    [scheduleCloudMetaSave, updateProjectWithHistory]
  );

  const handleChangeSheetCount = useCallback(
    (rawSheets: number) => {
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
          void syncCloudPageResize(activeCloudId, resizedPages, oldCount, user.uid);
        }
        return next;
      });
      setActivePageNumber((curr) => Math.min(curr, clamped * 4));
    },
    [activeCloudId, user, scheduleCloudMetaSave, updateProjectWithHistory]
  );

  const handleApplyBulkImport = useCallback(
    (nextProject: ChapbookProject, summaryText: string) => {
      const prevCount = project.pages.length;
      setHasActiveProject(true);
      setShowStartScreen(false);
      updateProjectWithHistory(() => nextProject);
      if (activeCloudId && user) {
        scheduleCloudMetaSave(nextProject);
        void syncCloudPageResize(activeCloudId, nextProject.pages, prevCount, user.uid);
      }
      setActivePageNumber(5);
      setActiveTab('editor');
      showToast(summaryText);
    },
    [project.pages.length, activeCloudId, user, scheduleCloudMetaSave, updateProjectWithHistory, showToast]
  );

  const handleApplyManuscript = useCallback(
    (nextProject: ChapbookProject, summaryText: string) => {
      const prevCount = project.pages.length;
      setHasActiveProject(true);
      setShowStartScreen(false);
      updateProjectWithHistory(() => nextProject);
      if (activeCloudId && user) {
        scheduleCloudMetaSave(nextProject);
        void syncCloudPageResize(activeCloudId, nextProject.pages, prevCount, user.uid);
      }
      showToast(summaryText);
    },
    [project.pages.length, activeCloudId, user, scheduleCloudMetaSave, updateProjectWithHistory, showToast]
  );

  const handleCreateSnapshot = useCallback(
    (label: string) => {
      setSnapshots(saveLocalSnapshot(project, label));
    },
    [project]
  );

  const handleConfirmNewProject = useCallback(
    (payload: NewProjectPayload) => {
      if (payload.saveSnapshotFirst && hasActiveProject) {
        const ts = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        setSnapshots(saveLocalSnapshot(project, `Перед новым: ${project.title || 'Макет'} (${ts})`));
      }
      setActiveCloudId(null);
      setPageConflicts([]);
      setNewProjectModalOpen(false);

      if (payload.mode === 'demo') {
        const demo = createSeedChapbookProject(
          user?.uid || 'local',
          user?.displayName || 'А. Соколов'
        );
        activateProject(demo, { isDemo: true, pageNumber: 5, resetStack: true, tab: 'editor' });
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
        payload.customSheetSize
      );
      activateProject(fresh, {
        isDemo: false,
        pageNumber: payload.mode === 'import' ? 5 : 1,
        resetStack: true,
        tab: payload.mode === 'import' ? 'manuscript' : 'editor',
      });

      if (payload.mode === 'import') {
        setManuscriptDraft({ text: '', filename: null });
        showToast(`Создан «${fresh.title}» — загрузите файл или вставьте текст во вкладке «Рукопись».`);
      } else {
        setManuscriptDraft(null);
        showToast(`Создан новый сборник «${fresh.title}».`);
      }
    },
    [hasActiveProject, project, user, activateProject, showToast]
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
              tab: 'editor',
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
          tab: 'editor',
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
      const prevCount = project.pages.length;
      const restored: ChapbookProject = {
        ...snap.project,
        isCloud: Boolean(activeCloudId),
        updatedAtMs: Date.now(),
      };
      setHasActiveProject(true);
      setShowStartScreen(false);
      updateProjectWithHistory(() => restored);
      if (activeCloudId && user) {
        scheduleCloudMetaSave(restored);
        void syncCloudPageResize(activeCloudId, restored.pages, prevCount, user.uid);
      }
      setActivePageNumber((curr) => Math.min(curr, restored.pages.length));
      setActiveTab('editor');
      showToast(`Восстановлен снимок «${snap.label}».`);
    },
    [project.pages.length, activeCloudId, user, scheduleCloudMetaSave, updateProjectWithHistory, showToast]
  );

  const handleDeleteSnapshot = useCallback((snapshotId: string) => {
    setSnapshots(deleteLocalSnapshot(snapshotId));
  }, []);

  const handleSaveCurrentToCloud = async () => {
    if (!user) return;
    const saved = await createCloudProject(project, user);
    updateProjectWithHistory(() => saved, { skipHistory: true });
    setActiveCloudId(saved.id);
    setSyncStatus('Сохранено в облаке');
    await refreshCloudList(user.uid);
  };

  const handleToggleSharing = async (enabled: boolean) => {
    if (!user || !activeCloudId) return;
    updateProjectWithHistory((prev) => ({ ...prev, isShared: enabled }), { skipHistory: true });
    await updateCloudProjectFields(activeCloudId, { isShared: enabled }, user.uid);
    await refreshCloudList(user.uid);
  };

  const handleJoinSharedProject = async (projectId: string, inviteCode: string) => {
    if (!user) return;
    await joinSharedCloudProject(projectId, inviteCode, user);
    setHasActiveProject(true);
    setShowStartScreen(false);
    setActiveCloudId(projectId);
    setPageConflicts([]);
    await refreshCloudList(user.uid);
    setActiveTab('editor');
  };

  const handleOpenCloudProject = (projectId: string) => {
    setHasActiveProject(true);
    setShowStartScreen(false);
    setActiveCloudId(projectId);
    setPageConflicts([]);
    setActivePageNumber(1);
    setActiveTab('editor');
  };

  const handleDeleteCloudProject = async (projectId: string) => {
    if (!user) return;
    await deleteCloudProjectById(projectId);
    if (activeCloudId === projectId) {
      setActiveCloudId(null);
      setPageConflicts([]);
      updateProjectWithHistory((prev) => ({ ...prev, isCloud: false }), { skipHistory: true });
    }
    await refreshCloudList(user.uid);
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
        return {
          activeTab: d.activeTab,
          activePageNumber: d.activePageNumber,
          isDark: d.isDark,
          canUndo: d.canUndo,
          canRedo: d.canRedo,
          isCloud: Boolean(d.project.isCloud),
          isStandalone: isRunningStandaloneHtml(),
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
    { id: 'editor', label: 'Редактор', mobileLabel: 'Редактор', icon: BookOpen },
    { id: 'manuscript', label: 'Рукопись', mobileLabel: 'Текст', icon: FileText },
    { id: 'imposition', label: 'Спуск полос', mobileLabel: 'Спуск', icon: Layers },
    { id: 'preview3d', label: '3D-буклет', mobileLabel: '3D', icon: Box },
    { id: 'projects', label: 'Проекты', mobileLabel: 'Проекты', icon: FolderKanban },
    { id: 'help', label: 'Справка', mobileLabel: 'Справка', icon: HelpCircle },
  ];

  const openWorkspaceTab = useCallback(
    (tab: WorkspaceTab) => {
      if (
        !hasActiveProject &&
        (tab === 'editor' || tab === 'manuscript' || tab === 'imposition' || tab === 'preview3d')
      ) {
        setShowStartScreen(true);
        setActiveTab(tab);
        return;
      }
      setShowStartScreen(false);
      setActiveTab(tab);
    },
    [hasActiveProject]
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

  if (showStartScreen) {
    return (
      <>
        {fileInputElement}
        <StartScreen
          recentProjects={recentProjects}
          autoOpenLastProject={autoOpenLastProject}
          themeMode={themeMode}
          onCycleTheme={handleCycleTheme}
          onOpenStandaloneExport={() => openExportModal('html')}
          onToggleAutoOpenLastProject={handleToggleAutoOpenLastProject}
          onNewProject={() => setNewProjectModalOpen(true)}
          onOpenProjectFile={() => openFileInputRef.current?.click()}
          onOpenDemoProject={handleOpenDemoProject}
          onOpenRecentProject={handleOpenRecentProject}
          onRemoveRecentProject={handleRemoveRecentProject}
          onOpenCloudProjects={() => {
            setShowStartScreen(false);
            setActiveTab('projects');
          }}
          onOpenHelp={() => {
            setShowStartScreen(false);
            setActiveTab('help');
          }}
        />
        {toastNotice && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-lg bg-[#171717] dark:bg-[#23232C] text-white text-xs shadow-lg border border-white/10">
            {toastNotice}
          </div>
        )}
        <PdfExportModal
          project={project}
          hasActiveProject={false}
          isDarkTheme={isDark}
          isOpen={exportModalOpen}
          initialTab="html"
          onClose={() => setExportModalOpen(false)}
        />
        <NewProjectModal
          isOpen={newProjectModalOpen}
          currentProjectTitle={hasActiveProject ? project.title : ''}
          onClose={() => setNewProjectModalOpen(false)}
          onConfirm={handleConfirmNewProject}
          onRequestOpenFile={() => openFileInputRef.current?.click()}
        />
        <BulkImportModal
          project={project}
          isOpen={bulkImportOpen}
          onClose={() => setBulkImportOpen(false)}
          onApplyImport={handleApplyBulkImport}
        />
      </>
    );
  }

  return (
    <div className="h-dvh w-screen flex flex-col overflow-hidden bg-[#F6F5F1] dark:bg-[#0B0B0D] text-[#171717] dark:text-[#EDEDEA]">
      {/* Top Bar — Strict 3-Zone Contract: [Brand] — [5 single-line nav links] — [1 primary CTA] */}
      <header className="min-h-14 pt-[env(safe-area-inset-top,0px)] shrink-0 px-3.5 sm:px-6 border-b border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#101014] flex items-center justify-between gap-3 sm:gap-8">
        {/* Zone 1: Brand wordmark only */}
        <button
          type="button"
          onClick={() => openWorkspaceTab('editor')}
          className="font-editorial text-2xl font-semibold tracking-tight text-[#171717] dark:text-[#F5F5F2] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Строфа
        </button>

        {/* Zone 2: 5 clean single-line navigation links */}
        <nav aria-label="Разделы студии" className="hidden md:flex items-center gap-6 lg:gap-7">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openWorkspaceTab(item.id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-[#171717] dark:text-white'
                    : 'text-[#625E57] dark:text-[#9696A2] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#C85A32]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary CTA */}
        {hasActiveProject ? (
          <button
            type="button"
            onClick={() => openExportModal('pdf')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-4 h-4" />
            <span>Экспорт</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setNewProjectModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>Новый проект</span>
          </button>
        )}
      </header>

      {/* Workspace Sub-Bar: Clean Unboxed Metadata + Undo/Redo + Bulk Import + HTML + Theme */}
      <div className="h-10 shrink-0 px-2.5 sm:px-6 border-b border-[#E5E2D8] dark:border-[#1E1E24] bg-[#F3F1EB] dark:bg-[#121217] flex items-center justify-center sm:justify-between gap-2 sm:gap-3 text-xs">
        <div className="hidden sm:flex items-center gap-2 min-w-0 text-[#5C5952] dark:text-[#9A9AA6]">
          {hasActiveProject ? (
            <>
              <span className="font-medium text-[#171717] dark:text-[#E8E8EE] truncate">
                {project.title}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline font-mono-tabular whitespace-nowrap">
                {formatShort}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline font-mono-tabular whitespace-nowrap">
                {project.settings.sheetCount} лист. ({project.pages.length} стр.)
              </span>
              {project.isCloud && (
                <>
                  <span aria-hidden="true" className="hidden md:inline">·</span>
                  <span className="hidden md:inline-flex items-center gap-1 text-[#2E7D6B] dark:text-[#66C7AF] whitespace-nowrap">
                    <Cloud className="w-3.5 h-3.5" />
                    {collaborators.length > 1
                      ? `В облаке (${collaborators.length} уч.)`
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
              Соавтор одновременно изменил стр. {pageConflicts[0].pageNumber}. Ваша правка сохранена на экране — выберите вариант:
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleKeepLocalConflict(pageConflicts[0])}
              className="px-2.5 py-1 rounded-md bg-[#C85A32] text-white font-medium hover:bg-[#B24B26] cursor-pointer"
            >
              Оставить мою версию
            </button>
            <button
              type="button"
              onClick={() => handleAcceptRemoteConflict(pageConflicts[0])}
              className="px-2.5 py-1 rounded-md border border-[#B4532A]/45 text-[#7A3015] dark:text-[#F4B494] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              Принять версию соавтора
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Area */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden relative">
        {toastNotice && (
          <div className="fixed bottom-16 md:bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-lg bg-[#171717] dark:bg-[#23232C] text-white text-xs shadow-lg border border-white/10">
            {toastNotice}
          </div>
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
              pages={project.pages}
              settings={project.settings}
              activePageNumber={activePageNumber}
              onSelectPage={setActivePageNumber}
              onUpdatePage={handleUpdatePage}
              viewMode={editorViewMode}
              onViewModeChange={setEditorViewMode}
              showGuides={showGuides}
              onToggleGuides={() => setShowGuides((v) => !v)}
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
            onApplyManuscript={handleApplyManuscript}
            onDraftChange={(text, filename) => setManuscriptDraft({ text, filename })}
            onJumpToPage={(pageNum) => {
              setActivePageNumber(pageNum);
              setActiveTab('editor');
            }}
          />
        )}

        {activeTab === 'imposition' && (
          <ImpositionView
            pages={project.pages}
            settings={project.settings}
            onSelectPageAndEdit={(pageNum) => {
              setActivePageNumber(pageNum);
              setActiveTab('editor');
            }}
            onOpenPdfExport={() => openExportModal('pdf')}
          />
        )}

        {activeTab === 'preview3d' && (
          <Booklet3DViewer
            pages={project.pages}
            settings={project.settings}
            initialPageNumber={activePageNumber}
            isDarkTheme={isDark}
            onOpenPageInEditor={(pageNum) => {
              setActivePageNumber(pageNum);
              setActiveTab('editor');
            }}
          />
        )}

        {activeTab === 'projects' && (
          <ProjectsPanel
            user={user}
            authReady={authReady}
            currentProject={project}
            cloudProjects={cloudProjects}
            loadingCloudList={loadingCloudList}
            collaborators={collaborators}
            syncStatus={syncStatus}
            snapshots={snapshots}
            initialJoinProjectId={inviteParams.projectId}
            initialJoinCode={inviteParams.code}
            onSignIn={async () => {
              await signInWithGoogle();
            }}
            onSignOut={async () => {
              await signOutUser();
            }}
            onSaveCurrentToCloud={handleSaveCurrentToCloud}
            onCreateNewProject={(title, author, sheetCount) => {
              const fresh = createEmptyChapbookProject(
                title,
                author,
                sheetCount,
                user?.uid || 'local',
                user?.displayName || author
              );
              setActiveCloudId(null);
              setPageConflicts([]);
              activateProject(fresh, { isDemo: false, pageNumber: 1, resetStack: true, tab: 'editor' });
            }}
            onLoadDemoProject={handleOpenDemoProject}
            onOpenCloudProject={handleOpenCloudProject}
            onDeleteCloudProject={handleDeleteCloudProject}
            onToggleSharing={handleToggleSharing}
            onJoinSharedProject={handleJoinSharedProject}
            onOpenStandaloneExport={() => openExportModal('html')}
            onOpenBulkImport={() => setBulkImportOpen(true)}
            onImportJsonProject={(imported) => {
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
            onOpenStartScreen={() => setShowStartScreen(true)}
          />
        )}

        {activeTab === 'help' && (
          <HelpView
            isDarkTheme={isDark}
            onJumpToEditor={() => setActiveTab('editor')}
            onJumpTo3D={() => setActiveTab('preview3d')}
            onOpenStandaloneExport={() => openExportModal('html')}
          />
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
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => openWorkspaceTab(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[54px] py-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active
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
              <IconComp className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full px-1">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Unified High-Resolution PDF (Vector + Raster + Preflight) & Standalone HTML Export Modal */}
      <PdfExportModal
        project={project}
        hasActiveProject={hasActiveProject}
        isDarkTheme={isDark}
        isOpen={exportModalOpen}
        initialTab={exportModalTab}
        onClose={() => setExportModalOpen(false)}
        onJumpToPage={(pageNum) => {
          setActivePageNumber(pageNum);
          setActiveTab('editor');
        }}
      />

      {/* New Project Wizard Modal */}
      <NewProjectModal
        isOpen={newProjectModalOpen}
        currentProjectTitle={hasActiveProject ? project.title : ''}
        onClose={() => setNewProjectModalOpen(false)}
        onConfirm={handleConfirmNewProject}
        onRequestOpenFile={() => openFileInputRef.current?.click()}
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
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudioApp />
    </ErrorBoundary>
  );
}
