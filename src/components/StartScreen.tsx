import React from 'react';
import {
  BookOpenText,
  Clock,
  Cloud,
  Code2,
  FilePlus2,
  FolderOpen,
  HelpCircle,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { PAPER_FORMATS } from '../types/chapbook';
import type { RecentProjectEntry } from '../utils/recentProjects';
import type { ThemeMode } from '../utils/themePreference';
import { getStartScreenHintTargets } from '../utils/guidedHints';
import { AccountMenuButton } from './AccountMenuButton';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeCycleButton } from './ThemeCycleButton';

interface StartScreenProps {
  recentProjects: RecentProjectEntry[];
  autoOpenLastProject: boolean;
  guidedHintsEnabled?: boolean;
  themeMode: ThemeMode;
  user?: User | null;
  authReady?: boolean;
  signingIn?: boolean;
  cloudConfigured?: boolean;
  isAdmin?: boolean;
  onOpenAdminAccess?: () => void;
  onOpenUserDefaults?: () => void;
  userDefaultsCount?: number;
  isCustomFirebaseConfig?: boolean;
  onOpenCustomFirebase?: () => void;
  onSignIn?: () => void | Promise<void>;
  onSignOut?: (options?: { clearLocal?: boolean }) => void | Promise<void>;
  onCycleTheme: () => void;
  onOpenStandaloneExport: () => void;
  onToggleAutoOpenLastProject: (enabled: boolean) => void;
  onToggleGuidedHints?: (enabled: boolean) => void;
  onNewProject: () => void;
  onOpenProjectFile: () => void;
  onOpenDemoProject: () => void;
  onOpenRecentProject: (entry: RecentProjectEntry) => void;
  onRemoveRecentProject: (projectId: string) => void;
  onOpenCloudProjects: () => void;
  onOpenHelp: () => void;
}

function formatUpdatedAt(timestampMs: number): { label: string; full: string } {
  if (!timestampMs) return { label: 'дата неизвестна', full: '' };
  try {
    const date = new Date(timestampMs);
    const now = new Date();
    const timeStr = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const full = date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const isSameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    if (isSameDay) return { label: `сегодня, ${timeStr}`, full };

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
      date.getFullYear() === yesterday.getFullYear() &&
      date.getMonth() === yesterday.getMonth() &&
      date.getDate() === yesterday.getDate();
    if (isYesterday) return { label: `вчера, ${timeStr}`, full };

    const dateStr = date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
    });
    return { label: `${dateStr}, ${timeStr}`, full };
  } catch {
    return { label: 'недавно', full: '' };
  }
}

export const StartScreen: React.FC<StartScreenProps> = ({
  recentProjects,
  autoOpenLastProject,
  guidedHintsEnabled = true,
  themeMode,
  user = null,
  authReady = false,
  signingIn = false,
  cloudConfigured = true,
  isAdmin = false,
  onOpenAdminAccess,
  onOpenUserDefaults,
  userDefaultsCount = 0,
  isCustomFirebaseConfig = false,
  onOpenCustomFirebase,
  onSignIn,
  onSignOut,
  onCycleTheme,
  onOpenStandaloneExport,
  onToggleAutoOpenLastProject,
  onToggleGuidedHints,
  onNewProject,
  onOpenProjectFile,
  onOpenDemoProject,
  onOpenRecentProject,
  onRemoveRecentProject,
  onOpenCloudProjects,
  onOpenHelp,
}) => {
  const startHints = getStartScreenHintTargets(recentProjects.length, guidedHintsEnabled);
  const hlNewProject = startHints.includes('new-project');
  const hlDemoProject = startHints.includes('demo-project');
  return (
    <div className="h-dvh w-screen flex flex-col overflow-hidden bg-[#F6F5F1] dark:bg-[#0B0B0D] text-[#171717] dark:text-[#EDEDEA]">
      {/* Minimal calm header matching Strofa brand */}
      <header className="min-h-14 pt-[env(safe-area-inset-top,0px)] shrink-0 px-3.5 sm:px-6 border-b border-[#DDD9CE] dark:border-[#222228] bg-[#FAF9F6] dark:bg-[#101014] flex items-center justify-between gap-2 sm:gap-3">
        <span className="font-editorial text-2xl font-semibold tracking-tight text-[#171717] dark:text-[#F5F5F2] whitespace-nowrap shrink-0">
          Строфа
        </span>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <a
            href="#help"
            onClick={(e) => {
              e.preventDefault();
              onOpenHelp();
            }}
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Справка</span>
          </a>

          {cloudConfigured && onSignIn && onSignOut && (
            <AccountMenuButton
              user={user}
              authReady={authReady}
              signingIn={signingIn}
              cloudConfigured={cloudConfigured}
              isAdmin={isAdmin}
              onOpenAdminAccess={onOpenAdminAccess}
              onOpenUserDefaults={onOpenUserDefaults}
              userDefaultsCount={userDefaultsCount}
              isCustomFirebaseConfig={isCustomFirebaseConfig}
              onOpenCustomFirebase={onOpenCustomFirebase}
              onSignIn={onSignIn}
              onSignOut={onSignOut}
              onOpenCloudProjects={onOpenCloudProjects}
              size="sm"
            />
          )}

          <button
            type="button"
            onClick={onOpenStandaloneExport}
            aria-label="Экспорт всей программы в автономный HTML"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
            <span className="hidden md:inline">HTML-копия</span>
            <span className="md:hidden">HTML</span>
          </button>

          <PWAInstallButton size="sm" />

          <ThemeCycleButton mode={themeMode} onCycle={onCycleTheme} size="sm" />
        </div>
      </header>

      {/* Main Launcher Content */}
      <main id="main-content" aria-label="Стартовый экран студии" className="flex-1 overflow-y-auto px-4 sm:px-8 py-8 sm:py-12 pb-[max(2.5rem,env(safe-area-inset-bottom,0px))]">
        <div className="max-w-[920px] mx-auto space-y-8 sm:space-y-10">
          {/* Editorial Intro */}
          <section className="space-y-2">
            <h1 className="font-editorial text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-[#171717] dark:text-[#F6F5F0]">
              Строфа
            </h1>
            <p className="text-sm sm:text-base text-[#5C5952] dark:text-[#9E9EA8] max-w-2xl">
              Студия вёрстки поэтических микрокнижек от A5 до A9 со спуском полос, 3D-макетом и двусторонней печатью на A4.
            </p>
          </section>

          {/* Primary Actions */}
          <section
            aria-label="Начало работы"
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4"
          >
            <button
              type="button"
              onClick={onNewProject}
              className={`group text-left p-5 rounded-xl border border-transparent bg-[#C85A32] hover:bg-[#B24B26] text-white transition-colors flex flex-col justify-start gap-3.5 cursor-pointer ${
                hlNewProject ? 'strofa-guide-pulse' : ''
              }`}
            >
              <FilePlus2 className="w-5 h-5 opacity-95 shrink-0" />
              <div className="space-y-1">
                <div className="text-sm font-semibold">Новый проект</div>
                <div className="text-xs text-white/85 leading-snug">
                  Пустой сборник или загрузка рукописи (.docx, .md, .txt)
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenProjectFile}
              className="group text-left p-5 rounded-xl border border-[#DDD9CE] dark:border-[#26262E] bg-white dark:bg-[#131317] hover:border-[#C85A32] transition-colors flex flex-col justify-start gap-3.5 cursor-pointer"
            >
              <FolderOpen className="w-5 h-5 text-[#C85A32] shrink-0" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[#171717] dark:text-[#F4F4F2]">
                  Открыть файл
                </div>
                <div className="text-xs text-[#5C5952] dark:text-[#9A9AA6] leading-snug">
                  Восстановить из умного PDF или резервной копии .json
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenDemoProject}
              className={`group text-left p-5 rounded-xl border-2 border-[#C85A32]/55 dark:border-[#C85A32]/65 bg-[#FAF2EC] dark:bg-[#1B1513] hover:bg-[#F5E7DD] dark:hover:bg-[#231A16] hover:border-[#C85A32] transition-colors flex flex-col justify-start gap-3.5 cursor-pointer ${
                hlDemoProject ? 'strofa-guide-pulse' : ''
              }`}
            >
              <BookOpenText className="w-5 h-5 text-[#C85A32] dark:text-[#F2926D] shrink-0" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[#8C3718] dark:text-[#F8B69A]">
                  Открыть демо-проект
                </div>
                <div className="text-xs text-[#6E493B] dark:text-[#C9A89B] leading-snug">
                  «Шёпот бумаги» · Стр. A6 · 10 лист. (40 стр.)
                </div>
              </div>
            </button>
          </section>

          {/* Recent Projects List */}
          <section aria-labelledby="recent-projects-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#C85A32]" />
                <h2
                  id="recent-projects-heading"
                  className="text-sm font-semibold text-[#2E2C28] dark:text-[#E4E4EA]"
                >
                  Последние проекты
                </h2>
                {recentProjects.length > 0 && (
                  <span className="text-xs font-mono-tabular text-[#6B6760] dark:text-[#8E8E98]">
                    {recentProjects.length}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenCloudProjects}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C5952] dark:text-[#9E9EA8] hover:text-[#C85A32] dark:hover:text-[#F2926D] transition-colors cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>Облачные проекты</span>
              </button>
            </div>

            {recentProjects.length === 0 ? (
              <div className="p-6 sm:p-8 rounded-xl border border-dashed border-[#D3CEC1] dark:border-[#2A2A33] bg-[#FAF9F6]/70 dark:bg-[#111115] text-center space-y-2">
                <div className="text-sm font-medium text-[#2E2C28] dark:text-[#DCDCDE]">
                  Недавних проектов пока нет
                </div>
                <p className="text-xs text-[#6B6760] dark:text-[#9494A0] max-w-md mx-auto leading-relaxed">
                  Создайте новый сборник, откройте сохранённый PDF/JSON или запустите демо-проект «Шёпот бумаги», чтобы посмотреть возможности студии.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-[#DDD9CE] dark:border-[#24242C] bg-white dark:bg-[#131317] divide-y divide-[#ECE8DF] dark:divide-[#1E1E25] overflow-hidden">
                {recentProjects.map((entry) => {
                  const formatShort =
                    PAPER_FORMATS.find((f) => f.id === entry.formatId)?.shortLabel || 'Свой';
                  const modified = formatUpdatedAt(entry.updatedAtMs);
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center gap-3 px-4 sm:px-5 py-3.5 hover:bg-[#FAF8F4] dark:hover:bg-[#18181F] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenRecentProject(entry)}
                        className="flex-1 min-w-0 text-left space-y-0.5 cursor-pointer"
                      >
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="font-editorial text-xl font-semibold leading-tight text-[#171717] dark:text-[#F4F4F0] truncate">
                            {entry.title}
                          </span>
                          {entry.isDemo && (
                            <span className="text-[11px] font-medium text-[#C85A32] dark:text-[#F2926D] shrink-0">
                              демо
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B6760] dark:text-[#9A9AA6]">
                          <span className="truncate max-w-[200px]">{entry.author}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular whitespace-nowrap">{formatShort}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular whitespace-nowrap">
                            {entry.sheetCount} лист. ({entry.pageCount} стр.)
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            title={modified.full ? `Последнее изменение: ${modified.full}` : undefined}
                            className="font-mono-tabular whitespace-nowrap"
                          >
                            {modified.label}
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveRecentProject(entry.id)}
                        aria-label={`Убрать «${entry.title}» из списка последних`}
                        title="Убрать из списка последних"
                        className="p-2 rounded-lg text-[#7A756C] dark:text-[#848492] hover:text-[#171717] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Startup Preference Toggles (no separate Settings screen needed) */}
          <section className="pt-4 border-t border-[#E2DED3] dark:border-[#202027] flex flex-col gap-4">
            <label
              htmlFor="auto-open-last-project-start"
              className="inline-flex items-start sm:items-center gap-3 cursor-pointer select-none"
            >
              <span className="relative inline-flex items-center shrink-0 mt-0.5 sm:mt-0">
                <input
                  id="auto-open-last-project-start"
                  type="checkbox"
                  role="switch"
                  checked={autoOpenLastProject}
                  onChange={(e) => onToggleAutoOpenLastProject(e.target.checked)}
                  className="sr-only peer"
                />
                <span className="w-9 h-5 rounded-full bg-[#D5D0C5] dark:bg-[#2B2B35] border border-[#C7C1B5] dark:border-[#3A3A47] transition-colors peer-checked:bg-[#C85A32] peer-checked:border-[#C85A32] peer-focus-visible:ring-2 peer-focus-visible:ring-[#C85A32]/50 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#F6F5F1] dark:peer-focus-visible:ring-offset-[#0B0B0D]" />
                <span className="pointer-events-none absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
              </span>
              <span className="space-y-0.5">
                <span className="block text-sm font-medium text-[#171717] dark:text-[#EAEAE6]">
                  Загружать последний проект при запуске
                </span>
                <span className="block text-xs text-[#6B6760] dark:text-[#9494A0]">
                  Если отключено, при открытии «Строфы» показывается этот список. Переключатель также доступен в разделе «Проекты».
                </span>
              </span>
            </label>

            {onToggleGuidedHints && (
              <label
                htmlFor="guided-hints-start"
                className="inline-flex items-start sm:items-center gap-3 cursor-pointer select-none"
              >
                <span className="relative inline-flex items-center shrink-0 mt-0.5 sm:mt-0">
                  <input
                    id="guided-hints-start"
                    type="checkbox"
                    role="switch"
                    checked={guidedHintsEnabled}
                    onChange={(e) => onToggleGuidedHints(e.target.checked)}
                    className="sr-only peer"
                  />
                  <span className="w-9 h-5 rounded-full bg-[#D5D0C5] dark:bg-[#2B2B35] border border-[#C7C1B5] dark:border-[#3A3A47] transition-colors peer-checked:bg-[#C85A32] peer-checked:border-[#C85A32] peer-focus-visible:ring-2 peer-focus-visible:ring-[#C85A32]/50 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#F6F5F1] dark:peer-focus-visible:ring-offset-[#0B0B0D]" />
                  <span className="pointer-events-none absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
                </span>
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium text-[#171717] dark:text-[#EAEAE6]">
                    Подсказки шагов
                  </span>
                  <span className="block text-xs text-[#6B6760] dark:text-[#9494A0]">
                    Мягко подсвечивает следующее действие (например, поле разделителя в «Рукописи» или оборот при печати).
                  </span>
                </span>
              </label>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};
