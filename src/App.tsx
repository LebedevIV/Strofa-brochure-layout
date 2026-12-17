import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BookOpen,
  Cloud,
  FileDown,
  FolderKanban,
  Layers,
  Moon,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageStripSidebar } from './components/PageStripSidebar';
import { WysiwygPageCanvas } from './components/WysiwygPageCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { ImpositionView } from './components/ImpositionView';
import { Booklet3DViewer } from './components/Booklet3DViewer';
import { ProjectsPanel } from './components/ProjectsPanel';
import { PdfExportModal } from './components/PdfExportModal';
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
import { resizePagesForSheetCount } from './utils/imposition';

const LOCAL_STORAGE_KEY = 'strofa_chapbook_project_v1';
const THEME_STORAGE_KEY = 'strofa_theme_v1';

function loadInitialProject(): ChapbookProject {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ChapbookProject;
      if (parsed && parsed.settings && Array.isArray(parsed.pages) && parsed.pages.length >= 4) {
        return { ...parsed, isCloud: false };
      }
    }
  } catch {
    // Fallback to rich poetry seed
  }
  return createSeedChapbookProject();
}

function loadInitialDarkTheme(): boolean {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light') return false;
    if (saved === 'dark') return true;
  } catch {
    // Default dark editorial studio
  }
  return true;
}

function StudioApp() {
  const [isDark, setIsDark] = useState<boolean>(loadInitialDarkTheme);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('editor');
  const [project, setProject] = useState<ChapbookProject>(loadInitialProject);
  const [activePageNumber, setActivePageNumber] = useState<number>(5);
  const [editorViewMode, setEditorViewMode] = useState<'spread' | 'single'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'single' : 'spread'
  );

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
  const [pdfModalOpen, setPdfModalOpen] = useState<boolean>(false);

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

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage quota issues
    }
  }, [isDark]);

  // Local draft auto-save (debounced 500ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(project));
      } catch {
        // Ignore quota errors
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [project]);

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
        setSyncStatus('Локальное автосохранение');
      }
    });
    return unsub;
  }, [refreshCloudList]);

  // Live Firestore real-time subscription when a cloud project is open
  const pendingPageTimersRef = useRef<Map<number, number>>(new Map());
  const pendingMetaTimerRef = useRef<number | null>(null);
  const currentUidRef = useRef<string | null>(null);
  currentUidRef.current = user?.uid ?? null;

  useEffect(() => {
    if (!authReady || !user || !activeCloudId) return;

    setSyncStatus('Синхронизация в реальном времени');
    const unsubscribe = subscribeToLiveCloudProject(activeCloudId, {
      onProjectUpdate: (meta, updatedBy) => {
        setProject((prev) => {
          // Avoid clobbering while user has a pending local metadata debounce unless from peer
          if (pendingMetaTimerRef.current !== null && updatedBy === currentUidRef.current) {
            return prev;
          }
          return {
            ...prev,
            ...meta,
            isCloud: true,
          };
        });
      },
      onPagesUpdate: (remotePages, lastUpdatedBy) => {
        setProject((prev) => {
          const merged = remotePages.map((rp) => {
            if (
              pendingPageTimersRef.current.has(rp.pageNumber) &&
              lastUpdatedBy === currentUidRef.current
            ) {
              const localVersion = prev.pages.find((p) => p.pageNumber === rp.pageNumber);
              return localVersion || rp;
            }
            return rp;
          });
          return { ...prev, pages: merged, isCloud: true };
        });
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
  }, [authReady, user, activeCloudId]);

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

  // Handlers
  const handleUpdatePage = useCallback(
    (pageNumber: number, patch: Partial<ChapbookPage>) => {
      setProject((prev) => {
        const nextPages = prev.pages.map((p) => {
          if (p.pageNumber !== pageNumber) return p;
          const updated: ChapbookPage = { ...p, ...patch };
          scheduleCloudPageSave(updated);
          return updated;
        });
        return { ...prev, pages: nextPages, updatedAtMs: Date.now() };
      });
    },
    [scheduleCloudPageSave]
  );

  const handleResetPageStyle = useCallback(
    (pageNumber: number) => {
      handleUpdatePage(pageNumber, { style: {} });
    },
    [handleUpdatePage]
  );

  const handleUpdateProjectMeta = useCallback(
    (patch: { title?: string; author?: string }) => {
      setProject((prev) => {
        const next = { ...prev, ...patch, updatedAtMs: Date.now() };
        scheduleCloudMetaSave(next);
        return next;
      });
    },
    [scheduleCloudMetaSave]
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<BookletSettings>) => {
      setProject((prev) => {
        const next: ChapbookProject = {
          ...prev,
          settings: { ...prev.settings, ...patch },
          updatedAtMs: Date.now(),
        };
        scheduleCloudMetaSave(next);
        return next;
      });
    },
    [scheduleCloudMetaSave]
  );

  const handleChangeSheetCount = useCallback(
    (rawSheets: number) => {
      const clamped = Math.max(1, Math.min(25, Math.round(rawSheets)));
      setProject((prev) => {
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
    [activeCloudId, user, scheduleCloudMetaSave]
  );

  const handleSaveCurrentToCloud = async () => {
    if (!user) return;
    const saved = await createCloudProject(project, user);
    setProject(saved);
    setActiveCloudId(saved.id);
    setSyncStatus('Сохранено в облаке');
    await refreshCloudList(user.uid);
  };

  const handleToggleSharing = async (enabled: boolean) => {
    if (!user || !activeCloudId) return;
    setProject((prev) => ({ ...prev, isShared: enabled }));
    await updateCloudProjectFields(activeCloudId, { isShared: enabled }, user.uid);
    await refreshCloudList(user.uid);
  };

  const handleJoinSharedProject = async (projectId: string, inviteCode: string) => {
    if (!user) return;
    await joinSharedCloudProject(projectId, inviteCode, user);
    setActiveCloudId(projectId);
    await refreshCloudList(user.uid);
    setActiveTab('editor');
  };

  const handleOpenCloudProject = (projectId: string) => {
    setActiveCloudId(projectId);
    setActivePageNumber(1);
    setActiveTab('editor');
  };

  const handleDeleteCloudProject = async (projectId: string) => {
    if (!user) return;
    await deleteCloudProjectById(projectId);
    if (activeCloudId === projectId) {
      setActiveCloudId(null);
      setProject((prev) => ({ ...prev, isCloud: false }));
    }
    await refreshCloudList(user.uid);
  };

  const activePage =
    project.pages.find((p) => p.pageNumber === activePageNumber) || project.pages[0];
  const formatShort =
    PAPER_FORMATS.find((f) => f.id === project.settings.formatId)?.shortLabel || 'Свой';

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'editor', label: 'Редактор', icon: BookOpen },
    { id: 'imposition', label: 'Спуск полос', icon: Layers },
    { id: 'preview3d', label: '3D-буклет', icon: BookOpen },
    { id: 'projects', label: 'Проекты', icon: FolderKanban },
  ];

  return (
    <div className="h-dvh w-screen flex flex-col overflow-hidden bg-[#F6F5F1] dark:bg-[#0B0B0D] text-[#171717] dark:text-[#EDEDEA]">
      {/* Top Bar — Strict 3-Zone Contract: [Brand] — [4 single-line nav links] — [1 primary CTA] */}
      <header className="h-14 shrink-0 px-4 sm:px-6 border-b border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#101014] flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand wordmark only */}
        <button
          type="button"
          onClick={() => setActiveTab('editor')}
          className="font-editorial text-2xl font-semibold tracking-tight text-[#171717] dark:text-[#F5F5F2] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Строфа
        </button>

        {/* Zone 2: 4 clean single-line navigation links */}
        <nav aria-label="Разделы студии" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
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
        <button
          type="button"
          onClick={() => setPdfModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FileDown className="w-4 h-4" />
          <span>Экспорт PDF</span>
        </button>
      </header>

      {/* Workspace Sub-Bar: Clean Unboxed Metadata + Theme Toggle + Mobile Inspector Button */}
      <div className="h-10 shrink-0 px-4 sm:px-6 border-b border-[#E5E2D8] dark:border-[#1E1E24] bg-[#F3F1EB] dark:bg-[#121217] flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 min-w-0 text-[#5C5952] dark:text-[#9A9AA6]">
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
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'editor' && (
            <button
              type="button"
              onClick={() => setMobileInspectorOpen(true)}
              className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-xs font-medium text-[#2E2C28] dark:text-[#E0E0E6] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Настройки</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            aria-label={isDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isDark ? 'Светлая' : 'Тёмная'}</span>
          </button>
        </div>
      </div>

      {/* Main Workspace Area */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden relative">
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

        {activeTab === 'imposition' && (
          <ImpositionView
            pages={project.pages}
            settings={project.settings}
            onSelectPageAndEdit={(pageNum) => {
              setActivePageNumber(pageNum);
              setActiveTab('editor');
            }}
            onOpenPdfExport={() => setPdfModalOpen(true)}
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
              setProject(fresh);
              setActivePageNumber(1);
              setActiveTab('editor');
            }}
            onLoadDemoProject={() => {
              const demo = createSeedChapbookProject(
                user?.uid || 'local',
                user?.displayName || 'А. Соколов'
              );
              setActiveCloudId(null);
              setProject(demo);
              setActivePageNumber(5);
              setActiveTab('editor');
            }}
            onOpenCloudProject={handleOpenCloudProject}
            onDeleteCloudProject={handleDeleteCloudProject}
            onToggleSharing={handleToggleSharing}
            onJoinSharedProject={handleJoinSharedProject}
          />
        )}
      </main>

      {/* Mobile Compact Bottom Navigation (<= 48px so header+nav <= 13% of 844px mobile viewport) */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden h-12 shrink-0 border-t border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#101014] grid grid-cols-4"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex items-center justify-center text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-[#C85A32] dark:text-[#F08860] border-t-2 border-[#C85A32]'
                  : 'text-[#625E57] dark:text-[#9696A2]'
              }`}
            >
              <span className="truncate px-1">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* High-Resolution PDF Export Modal */}
      <PdfExportModal
        project={project}
        isOpen={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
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
