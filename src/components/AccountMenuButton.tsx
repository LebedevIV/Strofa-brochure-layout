import React, { useEffect, useRef, useState } from 'react';
import { Check, Cloud, Copy, Database, LogIn, LogOut, ShieldCheck, SlidersHorizontal, UserRound } from 'lucide-react';
import type { User } from 'firebase/auth';

export interface AccountMenuButtonProps {
  user: User | null;
  authReady: boolean;
  signingIn?: boolean;
  syncStatus?: string;
  showCloudLink?: boolean;
  onSignIn: () => void | Promise<void>;
  onSignOut: () => void | Promise<void>;
  onOpenCloudProjects: () => void;
  size?: 'sm' | 'md';
  compactLabelOnMobile?: boolean;
  labelBreakpoint?: 'sm' | 'lg';
  cloudConfigured?: boolean;
  isAdmin?: boolean;
  onOpenAdminAccess?: () => void;
  onOpenUserDefaults?: () => void;
  userDefaultsCount?: number;
  isCustomFirebaseConfig?: boolean;
  onOpenCustomFirebase?: () => void;
}

function getUserInitials(user: User): string {
  const source = (user.displayName || user.email || '').trim();
  if (!source) return user.isAnonymous ? 'Г' : 'А';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getShortDisplayName(user: User): string {
  if (user.isAnonymous) {
    return user.displayName?.trim() || 'Гость';
  }
  const full = user.displayName?.trim();
  if (full) {
    const first = full.split(/\s+/)[0];
    return first || full;
  }
  if (user.email) {
    return user.email.split('@')[0] || 'Аккаунт';
  }
  return 'Аккаунт';
}

export const AccountMenuButton: React.FC<AccountMenuButtonProps> = ({
  user,
  authReady,
  signingIn = false,
  syncStatus,
  showCloudLink = true,
  onSignIn,
  onSignOut,
  onOpenCloudProjects,
  size = 'md',
  compactLabelOnMobile = true,
  labelBreakpoint = 'sm',
  cloudConfigured = true,
  isAdmin = false,
  onOpenAdminAccess,
  onOpenUserDefaults,
  userDefaultsCount = 0,
  isCustomFirebaseConfig = false,
  onOpenCustomFirebase,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const isLocalFileMode =
    typeof window !== 'undefined' && window.location.protocol === 'file:';

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.photoURL]);

  useEffect(() => {
    if (!menuOpen) setCopiedEmail(false);
  }, [menuOpen]);

  const displayEmail =
    user && !user.isAnonymous
      ? user.email || user.providerData?.find((p) => p.email)?.email || ''
      : '';

  const handleCopyEmail = async () => {
    if (!displayEmail) return;
    try {
      await navigator.clipboard.writeText(displayEmail);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Clipboard API may be blocked in restricted browser contexts
    }
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  // Hide when running in local file:// standalone mode or unconfigured local-only forks.
  if (isLocalFileMode || !cloudConfigured) return null;

  const paddingClass = size === 'sm' ? 'px-2 sm:px-2.5 py-1.5 text-xs' : 'px-2.5 sm:px-3 py-2 text-xs sm:text-sm';

  if (!authReady) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center rounded-lg border border-[#DDD9CE]/70 dark:border-[#2A2A33]/70 text-[#8A857A] dark:text-[#6E6E7A] shrink-0 ${
          size === 'sm' ? 'w-8 h-[30px]' : 'w-9 h-[36px]'
        }`}
      >
        <UserRound className="w-3.5 h-3.5 opacity-45" />
      </span>
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        onClick={() => void onSignIn()}
        disabled={signingIn}
        title="Войти через Google для облачных проектов и совместной работы"
        aria-label="Войти через Google"
        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] bg-transparent text-[#3D3A34] dark:text-[#D5D5DC] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white disabled:opacity-55 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${paddingClass}`}
      >
        <LogIn className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
        <span
          className={
            compactLabelOnMobile
              ? labelBreakpoint === 'lg'
                ? 'hidden lg:inline'
                : 'hidden sm:inline'
              : ''
          }
        >
          {signingIn ? 'Вход…' : 'Войти'}
        </span>
      </button>
    );
  }

  const shortName = getShortDisplayName(user);
  const fullName = user.isAnonymous
    ? `Гость: ${user.displayName?.trim() || 'Участник'}`
    : user.displayName?.trim() || 'Автор';
  const showAvatar = Boolean(user.photoURL && !avatarFailed && !user.isAnonymous);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Аккаунт: ${fullName}`}
        title={fullName}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] bg-white/80 dark:bg-[#16161C] hover:border-[#C85A32] text-[#2B2925] dark:text-[#EAEAEF] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          size === 'sm' ? 'px-1.5 sm:px-2 py-1 text-xs' : 'px-1.5 sm:px-2.5 py-1.5 text-xs sm:text-sm'
        }`}
      >
        {showAvatar ? (
          <img
            src={user.photoURL || undefined}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="w-5 h-5 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/10"
          />
        ) : (
          <span
            aria-hidden="true"
            className="w-5 h-5 rounded-full bg-[#C85A32]/15 text-[#A63F1E] dark:text-[#F49A74] text-[10px] font-semibold inline-flex items-center justify-center shrink-0"
          >
            {getUserInitials(user)}
          </span>
        )}
        <span className="hidden xl:inline max-w-[110px] truncate">{shortName}</span>
      </button>

      {menuOpen && (
        <div
          role="menu"
          aria-label="Меню аккаунта"
          className="absolute right-0 mt-1.5 w-72 rounded-xl border border-[#DDD9CE] dark:border-[#2A2A34] bg-[#FAF9F6] dark:bg-[#141419] shadow-xl py-1.5 z-50 text-xs"
        >
          <div className="px-3 py-2 border-b border-[#EAE6DC] dark:border-[#23232B] space-y-1">
            <div className="font-semibold text-[#171717] dark:text-[#F4F4F2] truncate">
              {fullName}
            </div>
            {displayEmail && (
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <span
                  className="font-mono text-[11px] text-[#3D3A34] dark:text-[#CFCFD8] truncate select-all"
                  title={displayEmail}
                >
                  {displayEmail}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyEmail()}
                  aria-label="Скопировать email"
                  title={copiedEmail ? 'Скопировано' : 'Скопировать email'}
                  className="p-1 rounded-md text-[#6B6760] hover:text-[#171717] dark:text-[#9696A2] dark:hover:text-white hover:bg-[#EAE6DC] dark:hover:bg-[#23232B] transition-colors shrink-0 cursor-pointer"
                >
                  {copiedEmail ? (
                    <Check className="w-3 h-3 text-[#2E7D6B]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            )}
            <div className="text-[11px] text-[#6B6760] dark:text-[#9696A2] truncate">
              {user.isAnonymous
                ? 'Гостевой сеанс (без Google)'
                : isAdmin && user.emailVerified
                  ? 'Вход через Google · Администратор'
                  : 'Вход через Google'}
              {syncStatus ? ` · ${syncStatus}` : ''}
            </div>
          </div>

          <div className="py-1">
            {showCloudLink && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenCloudProjects();
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 text-[#2E2C28] dark:text-[#E4E4EA] hover:bg-[#EFECE4] dark:hover:bg-[#1F1F27] transition-colors cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
                <span>Облачные проекты</span>
              </button>
            )}

            {onOpenUserDefaults && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenUserDefaults();
                }}
                className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-[#2E2C28] dark:text-[#E4E4EA] hover:bg-[#EFECE4] dark:hover:bg-[#1F1F27] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
                  <span className="truncate">Мои настройки</span>
                </span>
                {userDefaultsCount > 0 && (
                  <span className="font-mono-tabular text-[10px] font-semibold text-[#C85A32] dark:text-[#F08860] shrink-0">
                    {userDefaultsCount}
                  </span>
                )}
              </button>
            )}

            {isAdmin && !user.isAnonymous && user.emailVerified && onOpenAdminAccess && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAdminAccess();
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 text-[#2E2C28] dark:text-[#E4E4EA] hover:bg-[#EFECE4] dark:hover:bg-[#1F1F27] transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
                <span>Управление доступом</span>
              </button>
            )}

            {onOpenCustomFirebase && !user.isAnonymous && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenCustomFirebase();
                }}
                className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-[#2E2C28] dark:text-[#E4E4EA] hover:bg-[#EFECE4] dark:hover:bg-[#1F1F27] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Database className="w-3.5 h-3.5 text-[#2E7D6B] shrink-0" />
                  <span className="truncate">Своя база Firebase</span>
                </span>
                {isCustomFirebaseConfig && (
                  <span className="text-[10px] font-semibold text-[#2E7D6B] dark:text-[#6AD0B8] shrink-0">
                    активна
                  </span>
                )}
              </button>
            )}

            {user.isAnonymous && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  void onSignIn();
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 text-[#2E2C28] dark:text-[#E4E4EA] hover:bg-[#EFECE4] dark:hover:bg-[#1F1F27] transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
                <span>Войти через Google</span>
              </button>
            )}

            <div className="my-1 border-t border-[#EAE6DC] dark:border-[#23232B]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void onSignOut();
              }}
              className="w-full px-3 py-2 text-left flex items-center gap-2 text-[#A33024] dark:text-[#F28477] hover:bg-[#C43E2F]/10 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Выйти</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
