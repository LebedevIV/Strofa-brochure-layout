import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  Copy,
  FolderOpen,
  Link2,
  LogIn,
  LogOut,
  Plus,
  Share2,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  ChapbookProject,
  CloudProjectSummary,
  CollaboratorPresence,
} from '../types/chapbook';
import { PAPER_FORMATS } from '../types/chapbook';

interface ProjectsPanelProps {
  user: User | null;
  authReady: boolean;
  currentProject: ChapbookProject;
  cloudProjects: CloudProjectSummary[];
  loadingCloudList: boolean;
  collaborators: CollaboratorPresence[];
  syncStatus: string;
  initialJoinProjectId?: string;
  initialJoinCode?: string;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveCurrentToCloud: () => Promise<void>;
  onCreateNewProject: (title: string, author: string, sheetCount: number) => void;
  onLoadDemoProject: () => void;
  onOpenCloudProject: (projectId: string) => void;
  onDeleteCloudProject: (projectId: string) => Promise<void>;
  onToggleSharing: (enabled: boolean) => Promise<void>;
  onJoinSharedProject: (projectId: string, inviteCode: string) => Promise<void>;
}

export const ProjectsPanel: React.FC<ProjectsPanelProps> = ({
  user,
  authReady,
  currentProject,
  cloudProjects,
  loadingCloudList,
  collaborators,
  syncStatus,
  initialJoinProjectId = '',
  initialJoinCode = '',
  onSignIn,
  onSignOut,
  onSaveCurrentToCloud,
  onCreateNewProject,
  onLoadDemoProject,
  onOpenCloudProject,
  onDeleteCloudProject,
  onToggleSharing,
  onJoinSharedProject,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newSheets, setNewSheets] = useState(10);

  const [joinId, setJoinId] = useState(initialJoinProjectId);
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const isOwner = !currentProject.isCloud || currentProject.ownerId === user?.uid;

  const handleCopyInvite = async () => {
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    const link = `${baseUrl}?project=${encodeURIComponent(currentProject.id)}&code=${encodeURIComponent(currentProject.shareCode)}`;
    try {
      await navigator.clipboard.writeText(link);
      setFeedback('Ссылка-приглашение скопирована в буфер обмена.');
      setTimeout(() => setFeedback(null), 3500);
    } catch {
      setFeedback(`ID: ${currentProject.id} · Код: ${currentProject.shareCode}`);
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

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinId.trim() || !joinCode.trim()) {
      setErrorText('Укажите ID проекта и код приглашения.');
      return;
    }
    setBusyAction('join');
    setErrorText(null);
    try {
      await onJoinSharedProject(joinId.trim(), joinCode.trim());
      setFeedback('Вы подключились к совместному проекту.');
      setJoinId('');
      setJoinCode('');
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? 'Не удалось подключиться. Проверьте ID проекта, код приглашения и открыт ли доступ.'
          : 'Ошибка подключения.'
      );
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

          <div className="flex items-center gap-3 shrink-0">
            {!authReady ? (
              <span className="text-xs text-[#6B6760] dark:text-[#9A9AA6]">Подключение…</span>
            ) : user ? (
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F2]">
                    {user.displayName || 'Автор'}
                  </div>
                  <div className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">
                    {syncStatus}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Выйти</span>
                </button>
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

        {feedback && (
          <div className="px-4 py-2.5 rounded-lg bg-[#2E7D6B]/12 text-xs text-[#236355] dark:text-[#7CD3BE]">
            {feedback}
          </div>
        )}
        {errorText && (
          <div className="px-4 py-2.5 rounded-lg bg-[#C43E2F]/12 text-xs text-[#A33024] dark:text-[#F28477]">
            {errorText}
          </div>
        )}

        {/* Current Project Cloud & Collaboration Section */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-[#6B6760] dark:text-[#8E8E98]">Текущий открытый проект</div>
                <h2 className="font-editorial text-xl font-semibold mt-0.5">
                  {currentProject.title}
                </h2>
                <div className="text-xs text-[#6B6760] dark:text-[#9A9AA6] mt-1 font-mono-tabular">
                  {currentProject.author || 'Без автора'} · {currentProject.settings.sheetCount} лист. ({currentProject.pages.length} стр.) ·{' '}
                  {currentProject.isCloud ? 'В облаке' : 'Локальный черновик'}
                </div>
              </div>
              <Cloud className={`w-5 h-5 shrink-0 ${currentProject.isCloud ? 'text-[#2E7D6B]' : 'text-[#8E8E98]'}`} />
            </div>

            {!currentProject.isCloud ? (
              <div className="space-y-3 pt-2 border-t border-[#E6E3DA] dark:border-[#222228]">
                <p className="text-xs text-[#5C5952] dark:text-[#9E9EA8] leading-relaxed">
                  Сейчас сборник хранится локально в браузере. Сохраните его в облако, чтобы открывать с телефона и приглашать соавторов.
                </p>
                <button
                  type="button"
                  disabled={!user || busyAction === 'save'}
                  onClick={async () => {
                    setBusyAction('save');
                    setErrorText(null);
                    try {
                      await onSaveCurrentToCloud();
                      setFeedback('Проект сохранён в облако. Включена автосинхронизация.');
                    } catch (err) {
                      setErrorText(err instanceof Error ? err.message : 'Ошибка сохранения в облако.');
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-45 transition-colors cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>
                    {!user
                      ? 'Войдите через Google, чтобы сохранить'
                      : busyAction === 'save'
                        ? 'Сохранение…'
                        : 'Сохранить в облако'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-4 pt-3 border-t border-[#E6E3DA] dark:border-[#222228]">
                {/* Sharing Controls (Owner Only) */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium">
                    <Share2 className="w-3.5 h-3.5 text-[#C85A32]" />
                    <span>Совместное редактирование</span>
                  </div>
                  {isOwner ? (
                    <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                      <span>{currentProject.isShared ? 'Доступ открыт' : 'Только я'}</span>
                      <input
                        type="checkbox"
                        checked={currentProject.isShared}
                        onChange={(e) => void onToggleSharing(e.target.checked)}
                        className="accent-[#C85A32] w-4 h-4"
                      />
                    </label>
                  ) : (
                    <span className="text-xs text-[#6B6760] dark:text-[#9A9AA6]">Режим соавтора</span>
                  )}
                </div>

                {currentProject.isShared && (
                  <div className="p-3 rounded-lg bg-[#F4F2EC] dark:bg-[#1A1A21] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 font-mono-tabular">
                      <span className="text-[#6B6760] dark:text-[#9A9AA6]">ID проекта:</span>
                      <span className="truncate font-medium">{currentProject.id}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 font-mono-tabular">
                      <span className="text-[#6B6760] dark:text-[#9A9AA6]">Код приглашения:</span>
                      <span className="font-semibold text-[#C85A32] dark:text-[#F08860]">
                        {currentProject.shareCode}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite()}
                      className="w-full mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#C85A32] transition-colors cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Скопировать ссылку-приглашение</span>
                    </button>
                  </div>
                )}

                {/* Active Collaborators List */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#4A4741] dark:text-[#C5C5CE]">
                    <Users className="w-3.5 h-3.5" />
                    <span>Участники ({collaborators.length})</span>
                  </div>
                  <div className="space-y-1.5">
                    {collaborators.map((m) => (
                      <div
                        key={m.uid}
                        className="flex items-center justify-between text-xs py-1 border-b border-[#EFECE5] dark:border-[#1E1E25] last:border-none"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: m.color }}
                          />
                          <span className="truncate font-medium">{m.displayName}</span>
                          <span className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">
                            {m.role === 'owner' ? 'Владелец' : 'Соавтор'}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono-tabular text-[#6B6760] dark:text-[#9A9AA6]">
                          Стр. {m.activePageNumber}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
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
                <h2 className="text-sm font-semibold">Присоединиться к проекту соавтора</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={joinId}
                  onChange={(e) => setJoinId(e.target.value)}
                  placeholder="ID проекта (chapbook_…)"
                  aria-label="ID проекта соавтора"
                  className="px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                />
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Код приглашения"
                  aria-label="Код приглашения"
                  className="px-3 py-1.5 text-xs font-mono-tabular uppercase rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
                />
              </div>
              <button
                type="submit"
                disabled={!user || busyAction === 'join'}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-[#C85A32] text-[#C85A32] dark:text-[#F08860] hover:bg-[#C85A32]/10 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>
                  {!user
                    ? 'Войдите через Google для совместной работы'
                    : busyAction === 'join'
                      ? 'Подключение…'
                      : 'Присоединиться и открыть'}
                </span>
              </button>
            </form>
          </div>
        </section>

        {/* Cloud Library List */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#3C3A35] dark:text-[#D4D4DC]">
            Ваши облачные проекты
          </h2>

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
              {cloudProjects.map((item) => {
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
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-editorial text-lg font-semibold truncate">
                          {item.title}
                        </h3>
                        <span className="text-[11px] text-[#6B6760] dark:text-[#8E8E98] shrink-0">
                          {item.role === 'owner' ? 'Мой' : 'Соавтор'}
                        </span>
                      </div>
                      <div className="text-xs text-[#6B6760] dark:text-[#9A9AA6] font-mono-tabular">
                        {formatName} · {item.sheetCount} лист. ({item.sheetCount * 4} стр.)
                      </div>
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

                      {item.role === 'owner' && (
                        <button
                          type="button"
                          onClick={() => void onDeleteCloudProject(item.id)}
                          aria-label={`Удалить проект ${item.title}`}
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
    </div>
  );
};
