import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookPlus,
  Camera,
  Check,
  Clock,
  Cloud,
  Code2,
  Copy,
  Database,
  Download,
  FileText,
  FolderOpen,
  History,
  Info,
  Link2,
  Lock,
  LogIn,
  LogOut,
  MessageSquare,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  ChapbookProject,
  CloudProjectSummary,
  CollaboratorPresence,
  CollaboratorRole,
} from '../types/chapbook';
import { PAPER_FORMATS } from '../types/chapbook';
import {
  formatManualCode,
  formatProjectTitleWithCreator,
  getProjectCreatorName,
  normalizeInviteKey,
  parseInviteFromUserInput,
  ROLE_LABELS_RU,
  ROLE_SHORT_DESCRIPTIONS_RU,
  summarizeCollaboratorRoles,
  type InviteKind,
  type InvitePreview,
  type ProjectInvite,
  type PublishedSharedViewSummary,
  type ShareableRole,
} from '../utils/collabRoles';
import { exportChapbookToDocx } from '../utils/docxExporter';
import type { ProjectBackupSnapshot } from '../utils/historyStack';
import { sanitizeImportedChapbookProject } from '../utils/imposition';
import { triggerBlobDownload } from '../utils/pdfExporter';
import { extractProjectFromPdfBytes } from '../utils/pdfProjectArchive';
import { computeSnapshotDiff } from '../utils/snapshotDiff';
import { isRunningStandaloneHtml } from '../utils/standaloneHtml';
import {
  decodeQrFromImageFile,
  isLiveCameraSupported,
  parseScannedQrInvite,
} from '../utils/qrInviteScanner';
import { QrScannerModal } from './QrScannerModal';
import {
  formatCloudSaveError,
  type AllowedCreatorEntry,
  type CloudAccessStatus,
  type CloudCreationMode,
} from '../utils/accessControl';
import { AdminAccessCard } from './AdminAccessCard';
import {
  DeleteProjectConfirmModal,
  type DeleteProjectTarget,
} from './DeleteProjectConfirmModal';
import { ShareProjectSection } from './ShareProjectSection';

interface ProjectsPanelProps {
  user: User | null;
  authReady: boolean;
  isCloudConfigured?: boolean;
  isCustomFirebaseConfig?: boolean;
  activeDatabaseId?: string;
  cloudAccess?: CloudAccessStatus;
  currentProject: ChapbookProject;
  cloudProjects: CloudProjectSummary[];
  loadingCloudList: boolean;
  collaborators: CollaboratorPresence[];
  currentCloudRole: CollaboratorRole;
  projectInvites: ProjectInvite[];
  loadingInvites: boolean;
  publishedView: PublishedSharedViewSummary | null;
  loadingPublishedView: boolean;
  syncStatus: string;
  snapshots: ProjectBackupSnapshot[];
  initialJoinProjectId?: string;
  initialJoinCode?: string;
  onSignIn: () => Promise<void>;
  onSignOut: (options?: { clearLocal?: boolean }) => Promise<void>;
  onSaveCurrentToCloud: () => Promise<void>;
  onCreateNewProject: (title: string, author: string, sheetCount: number) => void;
  onLoadDemoProject: () => void;
  onOpenCloudProject: (projectId: string) => void;
  onDeleteCloudProject: (projectId: string) => Promise<void>;
  onPublishView: () => Promise<PublishedSharedViewSummary>;
  onRotateView: (current: PublishedSharedViewSummary) => Promise<PublishedSharedViewSummary>;
  onDeleteView: (shareKey: string) => Promise<void>;
  onCreateInvite: (opts: {
    kind: InviteKind;
    role: ShareableRole;
    label: string;
    allowAnonymous: boolean;
    maxUses: number;
    expiresAtMs: number | null;
  }) => Promise<ProjectInvite>;
  onToggleInviteEnabled: (invite: ProjectInvite, enabled: boolean) => Promise<void>;
  onToggleInviteAnonymous: (invite: ProjectInvite, allowAnonymous: boolean) => Promise<void>;
  onRotateInvite: (invite: ProjectInvite) => Promise<ProjectInvite>;
  onDeleteInvite: (inviteKey: string) => Promise<void>;
  onChangeMemberRole: (memberUid: string, role: ShareableRole) => Promise<void>;
  onRemoveMember: (memberUid: string) => Promise<void>;
  onInspectInvite: (projectId: string, inviteKey: string) => Promise<InvitePreview>;
  onJoinSharedProject: (projectId: string, inviteKey: string) => Promise<{ role: ShareableRole; upgraded: boolean }>;
  onJoinAsGuest: (projectId: string, inviteKey: string, displayName: string) => Promise<{ role: ShareableRole; upgraded: boolean }>;
  onOpenStandaloneExport: () => void;
  onOpenBulkImport: () => void;
  onImportJsonProject: (imported: ChapbookProject) => void;
  onCreateSnapshot: (label: string) => void;
  onRestoreSnapshot: (snap: ProjectBackupSnapshot) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  autoOpenLastProject?: boolean;
  onToggleAutoOpenLastProject?: (enabled: boolean) => void;
  guidedHintsEnabled?: boolean;
  onToggleGuidedHints?: (enabled: boolean) => void;
  onOpenStartScreen?: () => void;
  onListAllowedCreators?: () => Promise<AllowedCreatorEntry[]>;
  onUpsertAllowedCreator?: (input: { email: string; enabled: boolean; note: string }) => Promise<AllowedCreatorEntry>;
  onDeleteAllowedCreator?: (email: string) => Promise<void>;
  onChangeCreationMode?: (mode: CloudCreationMode) => Promise<void>;
  adminAccessFocusSeq?: number;
  onRefreshCloudAccess?: () => Promise<CloudAccessStatus>;
  onOpenProjectChat?: () => void;
  onOpenCustomFirebase?: () => void;
}

export const ProjectsPanel: React.FC<ProjectsPanelProps> = ({
  user,
  authReady,
  isCloudConfigured = true,
  isCustomFirebaseConfig = false,
  activeDatabaseId,
  cloudAccess,
  currentProject,
  cloudProjects,
  loadingCloudList,
  collaborators,
  currentCloudRole,
  projectInvites,
  loadingInvites,
  publishedView,
  loadingPublishedView,
  syncStatus,
  snapshots,
  initialJoinProjectId = '',
  initialJoinCode = '',
  onSignIn,
  onSignOut,
  onSaveCurrentToCloud,
  onCreateNewProject,
  onLoadDemoProject,
  onOpenCloudProject,
  onDeleteCloudProject,
  onPublishView,
  onRotateView,
  onDeleteView,
  onCreateInvite,
  onToggleInviteEnabled,
  onToggleInviteAnonymous,
  onRotateInvite,
  onDeleteInvite,
  onChangeMemberRole,
  onRemoveMember,
  onInspectInvite,
  onJoinSharedProject,
  onJoinAsGuest,
  onOpenStandaloneExport,
  onOpenBulkImport,
  onImportJsonProject,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  autoOpenLastProject = false,
  onToggleAutoOpenLastProject,
  guidedHintsEnabled = true,
  onToggleGuidedHints,
  onOpenStartScreen,
  onListAllowedCreators,
  onUpsertAllowedCreator,
  onDeleteAllowedCreator,
  onChangeCreationMode,
  adminAccessFocusSeq = 0,
  onRefreshCloudAccess,
  onOpenProjectChat,
  onOpenCustomFirebase,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newSheets, setNewSheets] = useState(10);
  const [snapshotLabel, setSnapshotLabel] = useState('');

  const [joinId, setJoinId] = useState(initialJoinProjectId);
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [guestName, setGuestName] = useState('');
  const [joinPreview, setJoinPreview] = useState<InvitePreview | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedUid, setCopiedUid] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [copiedError, setCopiedError] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [cloudFilter, setCloudFilter] = useState<'all' | 'mine' | 'other'>('all');
  const [deleteTarget, setDeleteTarget] = useState<DeleteProjectTarget | null>(null);
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);
  const [clearLocalOnSignOut, setClearLocalOnSignOut] = useState(false);
  const [expandedSnapId, setExpandedSnapId] = useState<string | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [decodingQrFile, setDecodingQrFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);
  const liveCameraAvailable = isLiveCameraSupported();

  const isCreationRestricted =
    isCloudConfigured &&
    Boolean(user && !user.isAnonymous) &&
    Boolean(cloudAccess?.loaded && !cloudAccess.canCreateProjects);

  const handleCopyOwnEmail = async () => {
    if (!user?.email) return;
    try {
      await navigator.clipboard.writeText(user.email);
      setCopiedEmail(true);
      setFeedback('Email скопирован в буфер обмена.');
      window.setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      setErrorText(`Не удалось скопировать автоматически. Ваш email: ${user.email}`);
    }
  };

  const handleRecheckAccess = async () => {
    if (!onRefreshCloudAccess || checkingAccess) return;
    setCheckingAccess(true);
    setErrorText(null);
    try {
      const status = await onRefreshCloudAccess();
      if (status.canCreateProjects) {
        setFeedback('Доступ подтверждён! Теперь вы можете сохранять проекты в облако.');
      } else if (status.checkError) {
        setErrorText('Не удалось проверить доступ на сервере Firebase. Проверьте соединение и повторите.');
      } else {
        setFeedback('Права пока не изменились. Убедитесь, что указанный ниже email добавлен администратором с enabled: true.');
      }
    } catch (err) {
      setErrorText(
        formatCloudSaveError(err, {
          isAllowlisted: cloudAccess?.isAllowlisted,
          isAdmin: cloudAccess?.isAdmin,
          loaded: cloudAccess?.loaded,
          creationMode: cloudAccess?.creationMode,
          emailVerified: user?.emailVerified,
          checkError: cloudAccess?.checkError,
          databaseId: activeDatabaseId,
        })
      );
    } finally {
      setCheckingAccess(false);
    }
  };

  const handleCopyOwnUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      setFeedback('UID скопирован в буфер обмена.');
      window.setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      setErrorText(`Не удалось скопировать автоматически. Ваш UID: ${user.uid}`);
    }
  };

  React.useEffect(() => {
    if (initialJoinProjectId) setJoinId(initialJoinProjectId);
    if (initialJoinCode) setJoinCode(initialJoinCode);
    if (initialJoinProjectId || initialJoinCode) setJoinPreview(null);
  }, [initialJoinProjectId, initialJoinCode]);

  const isLocalFileMode =
    typeof window !== 'undefined' && window.location.protocol === 'file:';
  const isStandalone = isRunningStandaloneHtml();

  const handleExportJson = () => {
    const payload = JSON.stringify({ ...currentProject, isCloud: false }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const slug = (currentProject.title || 'strofa')
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, '_')
      .replace(/^_|_$/g, '');
    triggerBlobDownload(blob, `${slug || 'strofa'}_project.json`);
    setFeedback('Резервная копия проекта (.json) сохранена.');
  };

  const handleExportDocx = async () => {
    try {
      const blob = await exportChapbookToDocx(currentProject);
      const slug = (currentProject.title || 'strofa')
        .toLowerCase()
        .replace(/[^a-zа-яё0-9]+/gi, '_')
        .replace(/^_|_$/g, '');
      triggerBlobDownload(blob, `${slug || 'strofa'}.docx`);
      setErrorText(null);
      setFeedback('Редактируемый файл Word (.docx) сохранён.');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Не удалось создать .docx.');
    }
  };

  const handleImportProjectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const isPdf =
        file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
      if (isPdf) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const extracted = await extractProjectFromPdfBytes(buf);
        onImportJsonProject(extracted.project);
        setErrorText(null);
        if (extracted.warnings.length > 0) {
          setFeedback(
            `Проект «${extracted.project.title || 'Без названия'}» открыт из PDF. Внимание: ${extracted.warnings[0]}`
          );
        } else {
          setFeedback(`Проект «${extracted.project.title || 'Без названия'}» восстановлен из умного PDF.`);
        }
        return;
      }

      const text = await file.text();
      const parsed = JSON.parse(text) as ChapbookProject;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !parsed.settings ||
        !Array.isArray(parsed.pages) ||
        parsed.pages.length < 4
      ) {
        throw new Error('Файл не содержит корректный проект «Строфы».');
      }
      const sanitized = sanitizeImportedChapbookProject({
        ...parsed,
        isCloud: false,
        updatedAtMs: Date.now(),
      });
      onImportJsonProject(sanitized);
      setErrorText(null);
      setFeedback(`Проект «${sanitized.title || 'Без названия'}» успешно загружен.`);
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Не удалось открыть файл проекта (.pdf / .json).'
      );
    }
  };

  const handleJoinIdChange = (raw: string) => {
    const parsed = parseInviteFromUserInput(raw);
    if (parsed && parsed.projectId && parsed.key) {
      setJoinId(parsed.projectId);
      setJoinCode(parsed.key);
      setJoinPreview(null);
      setErrorText(null);
      setFeedback('Ссылка-приглашение распознана — проверьте ключ и подключитесь.');
      return;
    }
    setJoinId(raw);
    setJoinPreview(null);
  };

  const applyScannedQrText = (rawText: string, sourceLabel: string) => {
    const parsed = parseScannedQrInvite(rawText);
    if (!parsed.ok) {
      setErrorText(parsed.error);
      return;
    }
    setJoinId(parsed.projectId);
    setJoinCode(parsed.key);
    setJoinPreview(null);
    setErrorText(null);
    setFeedback(`QR-код (${sourceLabel}) распознан — проверьте ключ и подключитесь.`);
  };

  const handleQrFileSelected = async (file: File | undefined) => {
    if (!file || decodingQrFile) return;
    setDecodingQrFile(true);
    setErrorText(null);
    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        setErrorText(
          'На изображении не удалось найти QR-код. Попробуйте более чёткий скриншот или фото без бликов.'
        );
        return;
      }
      applyScannedQrText(decoded, 'изображение');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Не удалось прочитать QR-код с изображения.');
    } finally {
      setDecodingQrFile(false);
    }
  };

  const handlePreviewInvite = async () => {
    if (!joinId.trim() || !joinCode.trim()) {
      setErrorText('Вставьте ссылку #join или укажите ID проекта и ключ / одноразовый код.');
      return;
    }
    setBusyAction('preview');
    setErrorText(null);
    setJoinPreview(null);
    try {
      const preview = await onInspectInvite(joinId.trim(), normalizeInviteKey(joinCode));
      setJoinPreview(preview);
    } catch {
      setErrorText('Приглашение недействительно, истекло, отключено или уже использовано.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setErrorText('Введите название нового сборника.');
      return;
    }
    setErrorText(null);
    onCreateNewProject(newTitle.trim(), newAuthor.trim() || 'Автор', newSheets);
    setNewTitle('');
    setNewAuthor('');
    setFeedback('Новый сборник создан и открыт в редакторе.');
  };

  const formatJoinError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (msg === 'ALREADY_HAS_EQUAL_OR_HIGHER_ROLE') {
      return 'У вас уже есть такая же или более высокая роль в этом проекте.';
    }
    if (msg.includes('operation-not-allowed') || msg.includes('admin-restricted-operation')) {
      return 'Вход гостей (Anonymous Auth) ещё не включён в Firebase Console (Authentication → Sign-in method → Anonymous).';
    }
    if (msg === 'ANON_INVITE_NOT_ALLOWED') {
      return 'Владелец открыл это приглашение только для входа через Google. Войдите через Google или попросите ссылку с доступом для гостей.';
    }
    return 'Не удалось подключиться. Проверьте ID проекта, ключ/код, срок действия и лимит активаций.';
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinId.trim() || !joinCode.trim()) {
      setErrorText('Укажите ID проекта и ключ / одноразовый код приглашения.');
      return;
    }
    setBusyAction('join');
    setErrorText(null);
    try {
      const result = await onJoinSharedProject(joinId.trim(), normalizeInviteKey(joinCode));
      setFeedback(
        result.upgraded
          ? `Ваша роль повышена до «${ROLE_LABELS_RU[result.role]}».`
          : `Вы подключились к проекту с ролью «${ROLE_LABELS_RU[result.role]}».`
      );
      setJoinId('');
      setJoinCode('');
      setJoinPreview(null);
    } catch (err) {
      setErrorText(formatJoinError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleGuestJoinClick = async () => {
    if (!joinId.trim() || !joinCode.trim()) {
      setErrorText('Сначала вставьте ссылку #join или укажите ID проекта и код.');
      return;
    }
    const cleanName = guestName.trim();
    if (!cleanName) {
      setErrorText('Введите имя, чтобы владелец видел, кто редактирует проект.');
      return;
    }
    setBusyAction('guest-join');
    setErrorText(null);
    try {
      const result = await onJoinAsGuest(joinId.trim(), normalizeInviteKey(joinCode), cleanName);
      setFeedback(`Вы вошли как гость «${cleanName}» с ролью «${ROLE_LABELS_RU[result.role]}».`);
      setJoinId('');
      setJoinCode('');
      setGuestName('');
      setJoinPreview(null);
    } catch (err) {
      setErrorText(formatJoinError(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#F6F5F1] dark:bg-[#0B0B0D]">
      <div className="max-w-[1160px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-8">
        {/* Header & Cloud Account Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#DDD9CE] dark:border-[#222228]">
          <div className="space-y-1">
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold">
              Облачные проекты и совместная работа
            </h1>
            <p className="text-sm text-[#5C5952] dark:text-[#9E9EA8]">
              Сохраняйте макеты микрокнижек в Firebase Firestore и редактируйте стихи вместе с соавторами в реальном времени.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap justify-end shrink-0">
            {onOpenCustomFirebase &&
              typeof window !== 'undefined' &&
              window.location?.protocol !== 'file:' && (
                <button
                  type="button"
                  onClick={onOpenCustomFirebase}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    isCustomFirebaseConfig
                      ? 'border-[#2E7D6B]/55 bg-[#2E7D6B]/10 text-[#1F6555] dark:text-[#7CD3BE]'
                      : 'border-[#DDD9CE] dark:border-[#2B2B34] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32]'
                  }`}
                >
                  <Database className="w-3.5 h-3.5 shrink-0" />
                  <span>{isCustomFirebaseConfig ? 'Своя БД' : 'Своя база Firebase'}</span>
                </button>
              )}
            {!isCloudConfigured ? (
              <span className="text-xs px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2B2B34] text-[#5C5952] dark:text-[#9E9EA8]">
                Локальный режим
              </span>
            ) : !authReady ? (
              <span className="text-xs text-[#6B6760] dark:text-[#9A9AA6]">Подключение…</span>
            ) : user ? (
              <div className="flex items-center gap-2.5 flex-wrap justify-end">
                <div className="text-right">
                  <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F2]">
                    {user.isAnonymous ? `Гость: ${user.displayName || 'Участник'}` : user.displayName || 'Автор'}
                  </div>
                  <div className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">
                    {syncStatus}
                  </div>
                </div>
                {user.isAnonymous && (
                  <button
                    type="button"
                    onClick={() => void onSignIn()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Google</span>
                  </button>
                )}
                {!confirmSignOutOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmSignOutOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Выйти</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-[#C43E2F]/35 bg-[#C43E2F]/[0.06] dark:bg-[#C43E2F]/12 text-[11px]">
                    <label className="inline-flex items-center gap-1.5 text-[#3D3A34] dark:text-[#D5D5DC] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={clearLocalOnSignOut}
                        onChange={(e) => setClearLocalOnSignOut(e.target.checked)}
                        className="accent-[#C85A32]"
                      />
                      <span>Очистить локальные черновики</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const shouldClear = clearLocalOnSignOut;
                        setConfirmSignOutOpen(false);
                        setClearLocalOnSignOut(false);
                        void onSignOut({ clearLocal: shouldClear });
                      }}
                      className="px-2.5 py-1 rounded bg-[#C43E2F] hover:bg-[#A63023] text-white font-semibold cursor-pointer"
                    >
                      Выйти
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmSignOutOpen(false);
                        setClearLocalOnSignOut(false);
                      }}
                      className="px-2 py-1 rounded border border-[#DDD9CE] dark:border-[#2E2E38] cursor-pointer"
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                <span>Войти через Google</span>
              </button>
            )}
          </div>
        </div>

        {!isCloudConfigured && (
          <div className="px-4 py-3 rounded-xl border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#131317] text-xs text-[#5C5952] dark:text-[#A4A4AE] leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="font-semibold text-[#171717] dark:text-[#EDEDEA]">
                Облако не подключено — студия работает полностью локально.
              </span>{' '}
              Все книги, снимки и история сохраняются в браузере (IndexedDB), а экспорт HTML, PDF и DOCX доступен офлайн.
              Можно подключить собственную базу Firebase прямо в браузере или через форк (<span className="font-mono-tabular">SELF_HOST_FIREBASE.md</span>).
            </div>
            {onOpenCustomFirebase &&
              typeof window !== 'undefined' &&
              window.location?.protocol !== 'file:' && (
                <button
                  type="button"
                  onClick={onOpenCustomFirebase}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#C85A32]/50 text-[#C85A32] dark:text-[#F08860] hover:bg-[#C85A32]/10 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Подключить свою базу</span>
                </button>
              )}
          </div>
        )}

        {isCreationRestricted && user && (
          <section
            aria-label="Ограничение на создание облачных проектов"
            className="p-4 sm:p-5 rounded-xl border border-[#D4A67A]/60 dark:border-[#6B4A2E] bg-[#FDF8F2] dark:bg-[#1A1511] space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#8A4A1C] dark:text-[#F0B482]">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  {cloudAccess?.checkError
                    ? 'Не удалось подтвердить права на сохранение новых проектов'
                    : 'Нет прав на сохранение новых проектов в эту облачную базу'}
                </span>
              </div>
              {onRefreshCloudAccess && (
                <button
                  type="button"
                  disabled={checkingAccess}
                  onClick={() => void handleRecheckAccess()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#D4A67A] dark:border-[#6B4A2E] bg-white/80 dark:bg-[#120F0C] text-[#8A4A1C] dark:text-[#F0B482] hover:bg-[#C85A32]/10 disabled:opacity-55 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${checkingAccess ? 'animate-spin' : ''}`} />
                  <span>{checkingAccess ? 'Проверка…' : 'Проверить доступ снова'}</span>
                </button>
              )}
            </div>
            <p className="text-xs text-[#5C4939] dark:text-[#C8B4A0] leading-relaxed">
              {cloudAccess?.checkError
                ? 'Проверка белого списка на сервере Firebase завершилась с ошибкой сети или правил доступа. Нажмите «Проверить доступ снова» или убедитесь, что вошли под нужным аккаунтом Google:'
                : 'Владелец базы Firebase включил режим белого списка (allowlist). Вы по-прежнему можете работать со своими уже сохранёнными проектами, редактировать приглашённые сборники и хранить книги локально. Чтобы получить доступ на создание новых проектов, проверьте email или передайте администратору UID:'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {user.email && (
                <>
                  <code className="px-2.5 py-1 rounded-md bg-white/80 dark:bg-[#120F0C] border border-[#E5D5C3] dark:border-[#3A2D22] text-[11px] font-mono text-[#3C2D21] dark:text-[#E8D8C8] select-all">
                    {user.email}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyOwnEmail()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#D4A67A] dark:border-[#6B4A2E] text-[#8A4A1C] dark:text-[#F0B482] hover:bg-[#C85A32]/10 transition-colors cursor-pointer"
                  >
                    {copiedEmail ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedEmail ? 'Скопировано' : 'Скопировать email'}</span>
                  </button>
                </>
              )}
              <code className="px-2.5 py-1 rounded-md bg-white/80 dark:bg-[#120F0C] border border-[#E5D5C3] dark:border-[#3A2D22] text-[11px] font-mono-tabular text-[#3C2D21] dark:text-[#E8D8C8] select-all">
                {user.uid}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyOwnUid()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#D4A67A] dark:border-[#6B4A2E] text-[#8A4A1C] dark:text-[#F0B482] hover:bg-[#C85A32]/10 transition-colors cursor-pointer"
              >
                {copiedUid ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedUid ? 'Скопировано' : 'Скопировать UID'}</span>
              </button>
              {onOpenCustomFirebase &&
                typeof window !== 'undefined' &&
                window.location?.protocol !== 'file:' && (
                  <button
                    type="button"
                    onClick={onOpenCustomFirebase}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#2E7D6B]/50 text-[#1F6555] dark:text-[#7CD3BE] hover:bg-[#2E7D6B]/10 transition-colors cursor-pointer"
                  >
                    <Database className="w-3 h-3" />
                    <span>Подключить свою базу Firebase</span>
                  </button>
                )}
            </div>
          </section>
        )}

        {isCloudConfigured &&
          cloudAccess?.isAdmin &&
          onListAllowedCreators &&
          onUpsertAllowedCreator &&
          onDeleteAllowedCreator &&
          onChangeCreationMode && (
            <AdminAccessCard
              creationMode={cloudAccess.creationMode}
              focusSeq={adminAccessFocusSeq}
              onListCreators={onListAllowedCreators}
              onUpsertCreator={onUpsertAllowedCreator}
              onDeleteCreator={onDeleteAllowedCreator}
              onChangeCreationMode={onChangeCreationMode}
              onNotify={(msg) => {
                setErrorText(null);
                setFeedback(msg);
              }}
              onError={(msg) => setErrorText(msg)}
            />
          )}

        {feedback && (
          <div className="px-4 py-2.5 rounded-lg bg-[#2E7D6B]/12 text-xs text-[#236355] dark:text-[#7CD3BE]">
            {feedback}
          </div>
        )}
        {errorText && (
          <div
            role="alert"
            className="px-4 py-2.5 rounded-lg bg-[#C43E2F]/12 text-xs text-[#A33024] dark:text-[#F28477] flex flex-col sm:flex-row sm:items-start justify-between gap-2"
          >
            <span className="flex-1 min-w-0 break-words select-text leading-relaxed">
              {errorText}
            </span>
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  try {
                    await navigator.clipboard.writeText(errorText);
                    setCopiedError(true);
                    window.setTimeout(() => setCopiedError(false), 2000);
                  } catch {
                    // Text remains selectable for manual copy
                  }
                })();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#C43E2F]/35 hover:bg-[#C43E2F]/15 text-[11px] font-medium shrink-0 self-end sm:self-start cursor-pointer transition-colors"
              aria-label="Скопировать текст ошибки"
            >
              {copiedError ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Скопировано</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Копировать</span>
                </>
              )}
            </button>
          </div>
        )}

        {(onToggleAutoOpenLastProject || onToggleGuidedHints || onOpenStartScreen) && (
          <section
            aria-label="Параметры запуска и подсказок"
            className="px-4 sm:px-5 py-3.5 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] flex flex-col gap-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {onToggleAutoOpenLastProject ? (
                <label
                  htmlFor="auto-open-last-project-panel"
                  className="inline-flex items-start sm:items-center gap-3 text-xs cursor-pointer select-none"
                >
                  <span className="relative inline-flex items-center shrink-0 mt-0.5 sm:mt-0">
                    <input
                      id="auto-open-last-project-panel"
                      type="checkbox"
                      role="switch"
                      checked={autoOpenLastProject}
                      onChange={(e) => onToggleAutoOpenLastProject(e.target.checked)}
                      className="sr-only peer"
                    />
                    <span className="w-9 h-5 rounded-full bg-[#D5D0C5] dark:bg-[#2B2B35] border border-[#C7C1B5] dark:border-[#3A3A47] transition-colors peer-checked:bg-[#C85A32] peer-checked:border-[#C85A32] peer-focus-visible:ring-2 peer-focus-visible:ring-[#C85A32]/50 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-white dark:peer-focus-visible:ring-offset-[#131317]" />
                    <span className="pointer-events-none absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
                  </span>
                  <span className="space-y-0.5">
                    <span className="block font-medium text-[#171717] dark:text-[#EDEDEA]">
                      Загружать последний проект при запуске
                    </span>
                    <span className="block text-[11px] text-[#6B6760] dark:text-[#9494A0]">
                      Когда выключено, программа открывает стартовый экран со списком недавних проектов.
                    </span>
                  </span>
                </label>
              ) : (
                <div />
              )}

              {onOpenStartScreen && (
                <button
                  type="button"
                  onClick={onOpenStartScreen}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-[#C85A32]" />
                  <span>Последние проекты</span>
                </button>
              )}
            </div>

            {onToggleGuidedHints && (
              <label
                htmlFor="guided-hints-panel"
                className="inline-flex items-start sm:items-center gap-3 text-xs cursor-pointer select-none pt-2 border-t border-[#ECE9DF] dark:border-[#202029]"
              >
                <span className="relative inline-flex items-center shrink-0 mt-0.5 sm:mt-0">
                  <input
                    id="guided-hints-panel"
                    type="checkbox"
                    role="switch"
                    checked={guidedHintsEnabled}
                    onChange={(e) => onToggleGuidedHints(e.target.checked)}
                    className="sr-only peer"
                  />
                  <span className="w-9 h-5 rounded-full bg-[#D5D0C5] dark:bg-[#2B2B35] border border-[#C7C1B5] dark:border-[#3A3A47] transition-colors peer-checked:bg-[#C85A32] peer-checked:border-[#C85A32] peer-focus-visible:ring-2 peer-focus-visible:ring-[#C85A32]/50 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-white dark:peer-focus-visible:ring-offset-[#131317]" />
                  <span className="pointer-events-none absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
                </span>
                <span className="space-y-0.5">
                  <span className="block font-medium text-[#171717] dark:text-[#EDEDEA]">
                    Подсказки шагов
                  </span>
                  <span className="block text-[11px] text-[#6B6760] dark:text-[#9494A0]">
                    Мягко подсвечивает следующее действие в «Рукописи», при настройке края A4, ручной печати и устаревшем снимке.
                  </span>
                </span>
              </label>
            )}
          </section>
        )}

        {/* Standalone Offline HTML & Portable JSON Transfer */}
        <section className="p-5 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] flex flex-col gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#C85A32] dark:text-[#F08860]">
              <Code2 className="w-4 h-4 shrink-0" />
              <span>
                {isStandalone
                  ? 'Автономный режим активен'
                  : 'Автономная HTML-версия и перенос проектов'}
              </span>
            </div>
            <p className="text-xs text-[#5C5952] dark:text-[#9E9EA8] leading-relaxed">
              {isLocalFileMode
                ? 'Вы открыли автономную HTML-копию напрямую с устройства (file://). Весь редактор, 3D-буклет, спуск полос, справка и экспорт PDF/DOCX работают без интернета; вход Google, совместный доступ (#join), гостевой вход и ссылки на снимки (#view) требуют адреса https:// и интернета. Для передачи сборника без сервера и интернета скачайте HTML-копию со встроенным проектом.'
                : 'Выгрузите точную копию всей программы «Строфа» в один файл .html для работы без интернета, сохраните сборник в .docx / .json или откройте ранее экспортированный умный PDF.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenStandaloneExport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Скачать HTML-копию программы</span>
            </button>
            <button
              type="button"
              onClick={onOpenBulkImport}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] transition-colors whitespace-nowrap cursor-pointer"
            >
              <BookPlus className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Импорт стихов (.docx/.md/.txt)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportDocx()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Экспорт .docx</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Экспорт .json</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Открыть .pdf / .json</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.json,application/pdf,application/json"
              onChange={(e) => void handleImportProjectFile(e)}
              className="hidden"
            />
          </div>
        </section>

        {/* Local Snapshots / Checkpoints */}
        <section className="p-5 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#171717] dark:text-[#EDEDEA]">
                <History className="w-4 h-4 text-[#C85A32]" />
                <span>Локальные снимки (резервные точки восстановления)</span>
              </div>
              <p className="text-[11px] text-[#5C5952] dark:text-[#9E9EA8]">
                Фиксируйте удачные версии перед сменой формата или массовым импортом — восстановление работает мгновенно и офлайн.
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onCreateSnapshot(
                  snapshotLabel.trim() || `${currentProject.title} (${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })})`
                );
                setSnapshotLabel('');
                setFeedback('Локальный снимок макета сохранён.');
              }}
              className="flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                placeholder="Название снимка…"
                aria-label="Название локального снимка"
                className="w-44 sm:w-52 px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#C85A32] text-[#C85A32] dark:text-[#F08860] hover:bg-[#C85A32]/10 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Создать снимок</span>
              </button>
            </form>
          </div>

          {snapshots.length === 0 ? (
            <p className="text-xs text-[#6B6760] dark:text-[#8E8E98]">
              Снимков пока нет. Нажмите «Создать снимок», чтобы сохранить текущую версию в браузере.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {snapshots.map((snap) => {
                const diff = computeSnapshotDiff(currentProject, snap.project);
                const isExpanded = expandedSnapId === snap.id;
                return (
                  <div
                    key={snap.id}
                    className="p-3 rounded-lg border border-[#E6E3DA] dark:border-[#23232C] bg-[#FAF9F6] dark:bg-[#18181F] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{snap.label}</div>
                        <div className="text-[11px] font-mono-tabular text-[#6B6760] dark:text-[#9A9AA6]">
                          {new Date(snap.createdAtMs).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {snap.pageCount} стр.
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onRestoreSnapshot(snap);
                            setFeedback(`Восстановлен снимок «${snap.label}».`);
                          }}
                          title="Восстановить этот снимок"
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#DDD9CE] dark:border-[#2D2D38] hover:border-[#C85A32] text-[#171717] dark:text-[#EDEDEA] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Откатить</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSnapshot(snap.id)}
                          aria-label={`Удалить снимок ${snap.label}`}
                          className="p-1 rounded text-[#6B6760] hover:text-[#C43E2F] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="pt-1.5 border-t border-[#E6E3DA]/80 dark:border-[#262630] space-y-1">
                      <button
                        type="button"
                        onClick={() => setExpandedSnapId(isExpanded ? null : snap.id)}
                        aria-expanded={isExpanded}
                        className={`w-full text-left text-[11px] leading-snug transition-colors cursor-pointer ${
                          diff.isIdentical
                            ? 'text-[#2E7D6B] dark:text-[#6AD0B8]'
                            : 'text-[#5C5952] dark:text-[#A8A8B4] hover:text-[#C85A32] dark:hover:text-[#F08860]'
                        }`}
                      >
                        {diff.isIdentical ? diff.summaryLine : `Отличия: ${diff.summaryLine}`}
                        {!diff.isIdentical && diff.details.length > 0 && (
                          <span className="ml-1 text-[10px] underline">
                            {isExpanded ? 'скрыть' : 'подробнее'}
                          </span>
                        )}
                      </button>
                      {isExpanded && diff.details.length > 0 && (
                        <ul className="space-y-0.5 text-[11px] text-[#4A4741] dark:text-[#C5C5CE] list-disc list-inside">
                          {diff.details.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Current Project Cloud & Collaboration Section */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] space-y-4">
            {(() => {
              const currentSummary = cloudProjects.find((p) => p.id === currentProject.id);
              const ownerMember = collaborators.find((m) => m.role === 'owner');
              const currentOwnerName = getProjectCreatorName(
                currentProject.ownerName || currentSummary?.ownerName,
                ownerMember?.displayName
              );
              const currentFormatName =
                PAPER_FORMATS.find((f) => f.id === currentProject.settings.formatId)?.shortLabel ||
                'Свой';
              const roleSummary = summarizeCollaboratorRoles(collaborators.map((m) => m.role));
              const formatDateTime = (ms?: number) =>
                ms && ms > 0
                  ? new Date(ms).toLocaleString('ru-RU', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '—';
              const createdAtLabel = formatDateTime(currentSummary?.createdAtMs);
              const updatedAtLabel = formatDateTime(currentProject.updatedAtMs);
              const canSeeOwnerUid =
                Boolean(currentProject.isCloud && currentProject.ownerId) &&
                (currentCloudRole === 'owner' || Boolean(cloudAccess?.isAdmin));

              const copyInfoValue = async (val: string, label: string) => {
                try {
                  await navigator.clipboard.writeText(val);
                  setFeedback(`${label} скопирован в буфер обмена.`);
                } catch {
                  setFeedback(`${label}: ${val}`);
                }
              };

              return (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-[#6B6760] dark:text-[#8E8E98]">
                        Текущий открытый проект
                      </div>
                      <h2
                        className="font-editorial text-xl font-semibold mt-0.5 flex items-baseline gap-x-1.5 flex-wrap min-w-0"
                        title={formatProjectTitleWithCreator(
                          currentProject.title,
                          currentProject.isCloud ? currentOwnerName : undefined
                        )}
                      >
                        <span className="truncate max-w-full">{currentProject.title}</span>
                        {currentProject.isCloud && currentOwnerName && (
                          <span className="font-sans text-sm font-normal text-[#6B6760] dark:text-[#9A9AA6] truncate max-w-full">
                            ({currentOwnerName})
                          </span>
                        )}
                      </h2>
                      <div className="text-xs text-[#6B6760] dark:text-[#9A9AA6] mt-1 font-mono-tabular">
                        {currentProject.author || 'Без автора'} · {currentFormatName} ·{' '}
                        {currentProject.settings.sheetCount} лист. ({currentProject.pages.length} стр.) ·{' '}
                        {currentProject.isCloud ? 'В облаке' : 'Локальный черновик'}
                      </div>
                    </div>
                    <Cloud
                      className={`w-5 h-5 shrink-0 ${
                        currentProject.isCloud ? 'text-[#2E7D6B]' : 'text-[#8E8E98]'
                      }`}
                    />
                  </div>

                  {/* Full Project Info Summary Block */}
                  <div className="p-3.5 rounded-xl border border-[#E6E3DA] dark:border-[#23232C] bg-[#FAF9F6] dark:bg-[#17171D] space-y-2.5 text-xs">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6B6760] dark:text-[#9494A0]">
                      <Info className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
                      <span>Информация о проекте</span>
                    </div>

                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                      <div className="min-w-0">
                        <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">Создатель</dt>
                        <dd className="font-medium text-[#171717] dark:text-[#EDEDEA] flex items-center gap-1.5 flex-wrap">
                          <span className="truncate">
                            {currentProject.isCloud
                              ? currentOwnerName || 'Не указан'
                              : user?.displayName || 'Вы (локально)'}
                          </span>
                          {canSeeOwnerUid && currentProject.ownerId && (
                            <button
                              type="button"
                              onClick={() => void copyInfoValue(currentProject.ownerId, 'UID создателя')}
                              title={`Скопировать UID создателя: ${currentProject.ownerId}`}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/8 text-[10px] font-mono-tabular text-[#5C5952] dark:text-[#B4B4C0] hover:text-[#C85A32] cursor-pointer"
                            >
                              <Copy className="w-2.5 h-2.5" />
                              <span>UID</span>
                            </button>
                          )}
                        </dd>
                      </div>

                      <div className="min-w-0">
                        <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">Автор книги</dt>
                        <dd className="font-medium text-[#171717] dark:text-[#EDEDEA] truncate">
                          {currentProject.author || 'Не указан'}
                        </dd>
                      </div>

                      <div className="min-w-0">
                        <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">Формат и объём</dt>
                        <dd className="font-mono-tabular text-[#171717] dark:text-[#EDEDEA]">
                          {currentFormatName} · {currentProject.settings.sheetCount} лист. ·{' '}
                          {currentProject.pages.length} стр.
                        </dd>
                      </div>

                      <div className="min-w-0">
                        <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">Хранение</dt>
                        <dd className="text-[#171717] dark:text-[#EDEDEA] truncate">
                          {currentProject.isCloud ? `В облаке · ${syncStatus}` : 'Локальный черновик'}
                        </dd>
                      </div>

                      {currentProject.isCloud && (
                        <div className="min-w-0">
                          <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">ID проекта</dt>
                          <dd className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono-tabular text-[11px] text-[#4A4741] dark:text-[#C8C8D2] truncate">
                              {currentProject.id}
                            </span>
                            <button
                              type="button"
                              onClick={() => void copyInfoValue(currentProject.id, 'ID проекта')}
                              aria-label="Скопировать ID проекта"
                              title="Скопировать ID проекта"
                              className="p-0.5 rounded text-[#6B6760] hover:text-[#C85A32] cursor-pointer shrink-0"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </dd>
                        </div>
                      )}

                      {currentProject.isCloud && currentSummary?.createdAtMs ? (
                        <div className="min-w-0">
                          <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">Создан</dt>
                          <dd className="font-mono-tabular text-[#171717] dark:text-[#EDEDEA]">
                            {createdAtLabel}
                          </dd>
                        </div>
                      ) : null}

                      <div className="min-w-0">
                        <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">Изменён</dt>
                        <dd className="font-mono-tabular text-[#171717] dark:text-[#EDEDEA]">
                          {updatedAtLabel}
                        </dd>
                      </div>

                      {currentProject.isCloud && (
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">
                            Публичный снимок (#view)
                          </dt>
                          <dd className="text-[#171717] dark:text-[#EDEDEA]">
                            {publishedView
                              ? `Опубликован · ${new Date(publishedView.updatedAtMs).toLocaleString('ru-RU', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}`
                              : 'Не опубликован'}
                          </dd>
                        </div>
                      )}

                      {currentProject.isCloud && collaborators.length > 0 && (
                        <div className="min-w-0 sm:col-span-2 pt-1.5 border-t border-[#ECE9DF] dark:border-[#24242E]">
                          <dt className="text-[11px] text-[#6B6760] dark:text-[#8E8E98] mb-1">
                            Участники и роли ({collaborators.length})
                          </dt>
                          <dd className="flex flex-wrap gap-1.5">
                            {roleSummary.map((item) => (
                              <span
                                key={item.role}
                                className="px-2 py-0.5 rounded-md text-[11px] bg-black/5 dark:bg-white/8 text-[#3F3C36] dark:text-[#D4D4DE] font-mono-tabular"
                              >
                                {item.role === 'owner' ? 'Создатель' : item.label}: {item.count}
                              </span>
                            ))}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </>
              );
            })()}

            {!currentProject.isCloud ? (
              <div className="space-y-3 pt-2 border-t border-[#E6E3DA] dark:border-[#222228]">
                <p className="text-xs text-[#5C5952] dark:text-[#9E9EA8] leading-relaxed">
                  Сейчас сборник хранится локально в браузере. Сохраните его в облако, чтобы открывать с телефона и приглашать соавторов.
                </p>
                <button
                  type="button"
                  disabled={
                    !isCloudConfigured ||
                    !user ||
                    user.isAnonymous ||
                    Boolean(cloudAccess && !cloudAccess.loaded) ||
                    isCreationRestricted ||
                    busyAction === 'save'
                  }
                  onClick={async () => {
                    setBusyAction('save');
                    setErrorText(null);
                    let latestStatus = cloudAccess;
                    try {
                      if (onRefreshCloudAccess && (!latestStatus?.loaded || !latestStatus.canCreateProjects)) {
                        latestStatus = await onRefreshCloudAccess();
                      }
                      await onSaveCurrentToCloud();
                      setFeedback('Проект сохранён в облако. Включена автосинхронизация.');
                    } catch (err) {
                      setErrorText(
                        formatCloudSaveError(err, {
                          isAllowlisted: latestStatus?.isAllowlisted,
                          isAdmin: latestStatus?.isAdmin,
                          loaded: latestStatus?.loaded,
                          creationMode: latestStatus?.creationMode,
                          emailVerified: user?.emailVerified,
                          checkError: latestStatus?.checkError,
                          databaseId: activeDatabaseId,
                        })
                      );
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-45 transition-colors cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>
                    {!isCloudConfigured
                      ? 'Облако не настроено (локальный режим)'
                      : !user || user.isAnonymous
                        ? 'Для сохранения в облако нужен аккаунт Google'
                        : cloudAccess && !cloudAccess.loaded
                          ? 'Проверка доступа…'
                          : isCreationRestricted
                            ? 'Создание новых проектов ограничено'
                            : busyAction === 'save'
                              ? 'Сохранение…'
                              : 'Сохранить в облако'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {user && !isLocalFileMode && onOpenProjectChat && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E6E3DA] dark:border-[#222228]">
                    <span className="text-xs text-[#5C5952] dark:text-[#9E9EA8]">
                      Обсуждение правок, вёрстки и замечаний с участниками проекта и администратором.
                    </span>
                    <button
                      type="button"
                      onClick={onOpenProjectChat}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#C85A32]/50 bg-[#C85A32]/8 text-[#A63F1E] dark:text-[#F49A74] hover:bg-[#C85A32]/15 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                      <span>Чат проекта</span>
                    </button>
                  </div>
                )}
                <ShareProjectSection
                  projectId={currentProject.id}
                  currentRole={currentCloudRole}
                  currentUid={user?.uid || null}
                  isAdmin={Boolean(cloudAccess?.isAdmin)}
                  ownerId={currentProject.ownerId}
                  ownerName={currentProject.ownerName}
                  invites={projectInvites}
                  loadingInvites={loadingInvites}
                  collaborators={collaborators}
                  publishedView={publishedView}
                  loadingPublishedView={loadingPublishedView}
                  projectUpdatedAtMs={currentProject.updatedAtMs}
                  guidedHintsEnabled={guidedHintsEnabled}
                  onPublishView={onPublishView}
                  onRotateView={onRotateView}
                  onDeleteView={onDeleteView}
                  onCreateInvite={onCreateInvite}
                  onToggleInviteEnabled={onToggleInviteEnabled}
                  onToggleInviteAnonymous={onToggleInviteAnonymous}
                  onRotateInvite={onRotateInvite}
                  onDeleteInvite={onDeleteInvite}
                  onChangeMemberRole={onChangeMemberRole}
                  onRemoveMember={onRemoveMember}
                  onNotify={(msg) => {
                    setErrorText(null);
                    setFeedback(msg);
                  }}
                  onError={(msg) => setErrorText(msg)}
                />
              </div>
            )}
          </div>

          {/* Create New Project / Join Collaborator */}
          <div className="space-y-6">
            <form
              onSubmit={handleCreateSubmit}
              className="p-5 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Создать новую микрокнижку</h2>
                <button
                  type="button"
                  onClick={onLoadDemoProject}
                  className="text-xs text-[#C85A32] hover:underline cursor-pointer"
                >
                  Открыть пример «Шёпот бумаги»
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-book-title" className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1">
                    Название сборника
                  </label>
                  <input
                    id="new-book-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Например, Ноябрьские строки"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                  />
                </div>
                <div>
                  <label htmlFor="new-book-author" className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1">
                    Автор
                  </label>
                  <input
                    id="new-book-author"
                    type="text"
                    value={newAuthor}
                    onChange={(e) => setNewAuthor(e.target.value)}
                    placeholder="Имя автора"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                  />
                </div>
              </div>
              <div className="flex items-end justify-between gap-3">
                <div className="w-40">
                  <label htmlFor="new-book-sheets" className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1">
                    Листов А5 (×4 стр.)
                  </label>
                  <input
                    id="new-book-sheets"
                    type="number"
                    min={1}
                    max={25}
                    value={newSheets}
                    onChange={(e) => setNewSheets(Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
                    className="w-full px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#171717] dark:bg-[#EDEDEA] text-white dark:text-[#111114] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Создать ({newSheets * 4} стр.)</span>
                </button>
              </div>
            </form>

            {/* Join Shared Project Form */}
            <form
              onSubmit={(e) => void handleJoinSubmit(e)}
              className="p-5 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] space-y-3"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#C85A32]" />
                <h2 className="text-sm font-semibold">Присоединиться по ссылке, QR или коду</h2>
              </div>
              <p className="text-[11px] text-[#5C5952] dark:text-[#9E9EA8] leading-snug">
                Вставьте ссылку <span className="font-mono-tabular">#join?…</span> в первое поле или введите ID проекта и одноразовый код <span className="font-mono-tabular">XXXXX-XXXXX</span>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={joinId}
                  onChange={(e) => handleJoinIdChange(e.target.value)}
                  placeholder="ID проекта или полная ссылка"
                  aria-label="ID проекта или ссылка приглашения"
                  className="px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                />
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => {
                    setJoinCode(e.target.value.toUpperCase());
                    setJoinPreview(null);
                  }}
                  placeholder="Ключ или код (XXXXX-XXXXX)"
                  aria-label="Ключ или одноразовый код приглашения"
                  className="px-3 py-1.5 text-xs font-mono-tabular uppercase rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={qrFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleQrFileSelected(file);
                  }}
                />
                <button
                  type="button"
                  disabled={decodingQrFile}
                  onClick={() => qrFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20] hover:border-[#C85A32] disabled:opacity-45 transition-colors cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5 text-[#C85A32]" />
                  <span>{decodingQrFile ? 'Чтение QR…' : 'Загрузить QR'}</span>
                </button>
                {liveCameraAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorText(null);
                      setQrScannerOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20] hover:border-[#C85A32] transition-colors cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#C85A32]" />
                    <span>Сканировать камерой</span>
                  </button>
                )}
              </div>

              {joinPreview && (
                <div className="p-3 rounded-lg border border-[#2E7D6B]/30 bg-[#2E7D6B]/10 text-xs space-y-1">
                  <div className="font-medium text-[#206656] dark:text-[#7CD3BE]">
                    Приглашение активно · роль: {ROLE_LABELS_RU[joinPreview.role]}
                    {joinPreview.allowAnonymous ? ' · без Google разрешено' : ' · нужен Google'}
                  </div>
                  <div className="text-[11px] text-[#3A3731] dark:text-[#C8C8D2]">
                    {ROLE_SHORT_DESCRIPTIONS_RU[joinPreview.role]}
                    {joinPreview.kind === 'code' ? ` (код ${formatManualCode(joinPreview.key)})` : ''}
                  </div>
                </div>
              )}

              {!user && (
                <div className="p-3 rounded-lg border border-[#E4E0D6] dark:border-[#272732] bg-[#F4F2EC] dark:bg-[#191920] space-y-2">
                  <div className="text-[11px] text-[#4A4741] dark:text-[#C5C5CE] leading-snug">
                    Если владелец включил гостевой доступ, можно войти без аккаунта Google — просто укажите имя:
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      maxLength={80}
                      placeholder="Ваше имя (например, Ольга)"
                      aria-label="Имя гостя для входа без Google"
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#131317]"
                    />
                    <button
                      type="button"
                      disabled={busyAction !== null || !joinId.trim() || !joinCode.trim()}
                      onClick={() => void handleGuestJoinClick()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#2E7D6B] text-white hover:bg-[#256657] disabled:opacity-45 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{busyAction === 'guest-join' ? 'Вход…' : 'Войти как гость'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!user || busyAction !== null || !joinId.trim() || !joinCode.trim()}
                  onClick={() => void handlePreviewInvite()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{busyAction === 'preview' ? 'Проверка…' : 'Проверить ключ'}</span>
                </button>
                <button
                  type="submit"
                  disabled={!user || busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-[#C85A32] text-[#C85A32] dark:text-[#F08860] hover:bg-[#C85A32]/10 disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>
                    {!user
                      ? 'Войдите через Google или как гость'
                      : busyAction === 'join'
                        ? 'Подключение…'
                        : 'Присоединиться и открыть'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </section>

        {/* Cloud Library List */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
              {cloudAccess?.isAdmin && cloudProjects.some((p) => p.isAdminView)
                ? 'Облачные проекты (все участники)'
                : 'Ваши облачные проекты'}
            </h2>
            {cloudAccess?.isAdmin && cloudProjects.some((p) => p.isAdminView) && (
              <div className="inline-flex items-center rounded-lg border border-[#DDD9CE] dark:border-[#2A2A34] bg-[#F3F1EB] dark:bg-[#17171D] p-0.5 text-[11px]">
                {([
                  ['all', 'Все'],
                  ['mine', 'Мои'],
                  ['other', 'Других авторов'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCloudFilter(key)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      cloudFilter === key
                        ? 'bg-white dark:bg-[#23232D] text-[#171717] dark:text-white shadow-xs'
                        : 'text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {!user ? (
            <div className="p-6 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] text-xs text-[#6B6760] dark:text-[#9A9AA6]">
              Войдите через аккаунт Google, чтобы просматривать сохранённые в облаке сборники и синхронизировать их между компьютером и телефоном.
            </div>
          ) : loadingCloudList ? (
            <div className="p-6 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] text-xs text-[#6B6760] dark:text-[#9A9AA6]">
              Загрузка списка проектов…
            </div>
          ) : cloudProjects.length === 0 ? (
            <div className="p-6 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] text-xs text-[#6B6760] dark:text-[#9A9AA6]">
              В облаке пока нет сохранённых микрокнижек. Нажмите «Сохранить в облако» выше, чтобы опубликовать текущий сборник.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {cloudProjects
                .filter((item) => {
                  if (!cloudAccess?.isAdmin || cloudFilter === 'all') return true;
                  if (cloudFilter === 'mine') return !item.isAdminView;
                  return Boolean(item.isAdminView);
                })
                .map((item) => {
                const isCurrent = item.id === currentProject.id && currentProject.isCloud;
                const formatName =
                  PAPER_FORMATS.find((f) => f.id === item.formatId)?.shortLabel || 'Свой';
                return (
                  <div
                    key={item.id}
                    className={`p-4 rounded-xl border transition-colors bg-white dark:bg-[#131317] flex flex-col justify-between gap-3 ${
                      isCurrent
                        ? 'border-[#C85A32]'
                        : 'border-[#DDD9CE] dark:border-[#24242C]'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3
                          className="min-w-0 flex items-baseline gap-x-1.5 overflow-hidden"
                          title={formatProjectTitleWithCreator(item.title, item.ownerName)}
                        >
                          <span className="font-editorial text-lg font-semibold truncate">
                            {item.title}
                          </span>
                          {item.ownerName && (
                            <span className="shrink-0 max-w-[45%] truncate text-xs font-normal text-[#6B6760] dark:text-[#9A9AA6]">
                              ({item.ownerName})
                            </span>
                          )}
                        </h3>
                        <span className="text-[11px] text-[#6B6760] dark:text-[#8E8E98] shrink-0 pt-1">
                          {item.isAdminView ? 'Админ' : ROLE_LABELS_RU[item.role]}
                        </span>
                      </div>
                      <div className="text-xs text-[#6B6760] dark:text-[#9A9AA6] font-mono-tabular">
                        {formatName} · {item.sheetCount} лист. ({item.sheetCount * 4} стр.)
                      </div>
                      <dl className="pt-1 space-y-0.5 text-[11px] text-[#6B6760] dark:text-[#8E8E98] font-mono-tabular">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="font-sans">Создан</dt>
                          <dd className="text-[#4A4741] dark:text-[#C8C8D2]">
                            {item.createdAtMs && item.createdAtMs > 0
                              ? new Date(item.createdAtMs).toLocaleString('ru-RU', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="font-sans">Изменён</dt>
                          <dd className="text-[#4A4741] dark:text-[#C8C8D2]">
                            {item.updatedAtMs > 0
                              ? new Date(item.updatedAtMs).toLocaleString('ru-RU', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}
                          </dd>
                        </div>
                      </dl>
                      {item.isAdminView && item.ownerName && (
                        <div className="text-[11px] text-[#8A4A1C] dark:text-[#F0B482] truncate">
                          Чужой проект · создатель: {item.ownerName}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EFECE5] dark:border-[#1E1E25]">
                      <button
                        type="button"
                        onClick={() => onOpenCloudProject(item.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C85A32] dark:text-[#F08860] hover:underline cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>{isCurrent ? 'Открыт сейчас' : 'Открыть'}</span>
                      </button>

                      {(item.role === 'owner' || cloudAccess?.isAdmin) && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: item.id,
                              title: item.title,
                              formatName,
                              sheetCount: item.sheetCount,
                              isAdminView: item.isAdminView,
                              ownerName: item.ownerName,
                            })
                          }
                          aria-label={`Удалить проект ${item.title}`}
                          title="Удалить проект из облака"
                          className="p-1.5 rounded-md text-[#6B6760] hover:text-[#C43E2F] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <DeleteProjectConfirmModal
        target={deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onConfirmDelete={onDeleteCloudProject}
      />

      <QrScannerModal
        open={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        onDetected={(rawText) => {
          setQrScannerOpen(false);
          applyScannedQrText(rawText, 'камера');
        }}
        onRequestFileUpload={() => qrFileInputRef.current?.click()}
      />
    </div>
  );
};
