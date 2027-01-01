import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  Globe,
  KeyRound,
  Link2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import type { CollaboratorPresence, CollaboratorRole } from '../types/chapbook';
import {
  buildInviteUrl,
  buildPublicViewUrl,
  computeExpiresAtMs,
  formatManualCode,
  isInviteActive,
  ROLE_LABELS_RU,
  roleRank,
  ROLE_SHORT_DESCRIPTIONS_RU,
  SHAREABLE_ROLES,
  type InviteKind,
  type InviteTtlPreset,
  type ProjectInvite,
  type PublishedSharedViewSummary,
  type ShareableRole,
} from '../utils/collabRoles';
import { buildLocalQrMatrix } from '../utils/qrSvg';
import { isPublicSnapshotStale } from '../utils/guidedHints';
import { ContextualHelpButton } from './ContextualHelpButton';

const TTL_OPTIONS: Array<{ id: InviteTtlPreset; label: string }> = [
  { id: '1h', label: '1 час' },
  { id: '24h', label: '24 часа' },
  { id: '7d', label: '7 дней' },
  { id: '30d', label: '30 дней' },
  { id: 'never', label: 'Бессрочно' },
];

const ROLE_BADGE_STYLE: Record<CollaboratorRole, string> = {
  owner: 'bg-[#171717]/10 text-[#171717] dark:bg-white/10 dark:text-[#EDEDEA]',
  typesetter: 'bg-[#C85A32]/12 text-[#A84420] dark:text-[#F09A7A]',
  editor: 'bg-[#2E7D6B]/12 text-[#206656] dark:text-[#6AD0B8]',
  viewer: 'bg-[#4F6CD9]/12 text-[#354EAB] dark:text-[#9CB0F8]',
};

const LocalQrCode: React.FC<{ value: string; sizePx?: number }> = ({ value, sizePx = 156 }) => {
  const matrix = useMemo(() => buildLocalQrMatrix(value, 'M'), [value]);
  const margin = 3;
  const viewBoxSize = matrix.moduleCount + margin * 2;
  return (
    <div className="inline-flex flex-col items-center gap-1.5 p-2.5 rounded-xl bg-white border border-[#DDD9CE] shadow-xs">
      <svg
        width={sizePx}
        height={sizePx}
        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
        role="img"
        aria-label="QR-код приглашения в проект"
        className="block"
      >
        <rect x={0} y={0} width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />
        <path
          d={matrix.pathData}
          fill="#111114"
          transform={`translate(${margin},${margin})`}
        />
      </svg>
      <span className="text-[10px] text-[#5C5952] leading-tight text-center max-w-[164px]">
        Создан локально — ключ не отправляется сторонним сервисам
      </span>
    </div>
  );
};

interface ShareProjectSectionProps {
  projectId: string;
  currentRole: CollaboratorRole;
  currentUid: string | null;
  isAdmin?: boolean;
  ownerId?: string;
  ownerName?: string;
  invites: ProjectInvite[];
  loadingInvites: boolean;
  collaborators: CollaboratorPresence[];
  publishedView: PublishedSharedViewSummary | null;
  loadingPublishedView: boolean;
  projectUpdatedAtMs?: number;
  guidedHintsEnabled?: boolean;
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
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

export const ShareProjectSection: React.FC<ShareProjectSectionProps> = ({
  projectId,
  currentRole,
  currentUid,
  isAdmin = false,
  ownerId,
  invites,
  loadingInvites,
  collaborators,
  publishedView,
  loadingPublishedView,
  projectUpdatedAtMs = 0,
  guidedHintsEnabled = true,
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
  onNotify,
  onError,
}) => {
  const isOwner = currentRole === 'owner';
  const isForeignAdminView = Boolean(isAdmin && ownerId && currentUid && ownerId !== currentUid);
  const canManageAccess = isOwner || Boolean(isAdmin);
  const [role, setRole] = useState<ShareableRole>('viewer');
  const [kind, setKind] = useState<InviteKind>('link');
  const [ttl, setTtl] = useState<InviteTtlPreset>('7d');
  const [label, setLabel] = useState('');
  const [oneTimeLink, setOneTimeLink] = useState(false);
  const [allowAnonymous, setAllowAnonymous] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [busyMemberUid, setBusyMemberUid] = useState<string | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [expandedQrKey, setExpandedQrKey] = useState<string | null>(null);
  const [showPublicQr, setShowPublicQr] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const sortedCollaborators = useMemo(() => {
    return [...collaborators].sort((a, b) => {
      const rankDiff = roleRank(b.role) - roleRank(a.role);
      if (rankDiff !== 0) return rankDiff;
      return a.displayName.localeCompare(b.displayName, 'ru');
    });
  }, [collaborators]);

  const copyText = async (text: string, markKey: string, notice: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(markKey);
      onNotify(notice);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === markKey ? null : prev));
      }, 2200);
    } catch {
      onNotify(text);
    }
  };

  const handleKindChange = (nextKind: InviteKind) => {
    setKind(nextKind);
    if (nextKind === 'code' && ttl === 'never') {
      setTtl('24h');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('create');
    try {
      const expiresAtMs = computeExpiresAtMs(ttl);
      const maxUses = kind === 'code' ? 1 : oneTimeLink ? 1 : 0;
      const created = await onCreateInvite({
        kind,
        role,
        label: label.trim() || `${ROLE_LABELS_RU[role]} (${kind === 'code' ? 'код' : 'ссылка'})`,
        allowAnonymous,
        maxUses,
        expiresAtMs,
      });
      setLabel('');
      if (created.kind === 'link') {
        setExpandedQrKey(created.key);
      }
      onNotify(
        created.kind === 'code'
          ? `Создан одноразовый код для роли «${ROLE_LABELS_RU[created.role]}»: ${formatManualCode(created.key)}`
          : `Создана ссылка и QR для роли «${ROLE_LABELS_RU[created.role]}».`
      );
    } catch {
      onError('Не удалось создать приглашение. Проверьте подтверждение Google-почты и соединение.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-4 pt-3 border-t border-[#E6E3DA] dark:border-[#222228]">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-xs font-medium">
          <ShieldCheck className="w-3.5 h-3.5 text-[#2E7D6B]" />
          <span>Ваша роль:</span>
          {isForeignAdminView ? (
            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#C85A32]/14 text-[#A63F1E] dark:text-[#F49A74]">
              Администратор
            </span>
          ) : (
            <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${ROLE_BADGE_STYLE[currentRole]}`}>
              {ROLE_LABELS_RU[currentRole]}
            </span>
          )}
        </div>
        {!canManageAccess && (
          <span className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
            {currentRole === 'viewer'
              ? 'Только просмотр и экспорт'
              : currentRole === 'editor'
                ? 'Только правка текстов страниц'
                : 'Полная вёрстка без управления доступом'}
          </span>
        )}
      </div>

      {isForeignAdminView && (
        <div className="px-3 py-2 rounded-lg border border-[#C85A32]/30 bg-[#C85A32]/8 text-[11px] text-[#8A4A1C] dark:text-[#F0B482] leading-snug">
          Режим администратора: вы можете изменять роли, управлять приглашениями и отзывать доступ у участников этого проекта.
        </div>
      )}

      {/* Owner: Unauthenticated Read-Only Published Snapshot */}
      {isOwner && (
        <div className="p-3.5 rounded-xl bg-[#FAF9F6] dark:bg-[#16161D] border border-[#DDD9CE] dark:border-[#272732] space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#171717] dark:text-[#EDEDEA]">
                <Globe className="w-3.5 h-3.5 text-[#2E7D6B] shrink-0" />
                <span>Публичный снимок для просмотра (без входа)</span>
                <ContextualHelpButton helpKey="publicSnapshotVsInvite" />
              </div>
              <p className="text-[11px] text-[#5C5952] dark:text-[#9A9AA8] leading-snug">
                Открывается по секретной ссылке <span className="font-mono-tabular">#view?key=…</span> без аккаунта Google и без регистрации. Только чтение — обновляется вручную.
              </p>
            </div>
            {loadingPublishedView && (
              <span className="text-[10px] text-[#6B6760] shrink-0">Проверка…</span>
            )}
          </div>

          {!publishedView ? (
            <button
              type="button"
              disabled={busyKey === 'pub-create'}
              onClick={async () => {
                setBusyKey('pub-create');
                try {
                  await onPublishView();
                  setShowPublicQr(true);
                  onNotify('Публичный снимок опубликован — ссылку можно отправлять без регистрации.');
                } catch {
                  onError('Не удалось опубликовать снимок. Проверьте соединение и права доступа.');
                } finally {
                  setBusyKey(null);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#2E7D6B] text-[#206656] dark:text-[#7CD3BE] hover:bg-[#2E7D6B]/10 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{busyKey === 'pub-create' ? 'Публикация…' : 'Опубликовать снимок'}</span>
            </button>
          ) : (() => {
            const viewUrl = buildPublicViewUrl(publishedView.shareKey, {
              origin: typeof window !== 'undefined' ? window.location.origin : '',
              pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
            });
            return (
              <div className="space-y-2">
                <div className="text-[11px] font-mono-tabular text-[#5C5952] dark:text-[#9A9AA8]">
                  Обновлён:{' '}
                  {new Date(publishedView.updatedAtMs).toLocaleString('ru-RU', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}{' '}
                  · {publishedView.pageCount} стр.
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        viewUrl,
                        'public-view-link',
                        'Публичная ссылка (#view) скопирована — для просмотра вход не нужен.'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#2E7D6B] text-[11px] cursor-pointer"
                  >
                    {copiedKey === 'public-view-link' ? (
                      <Check className="w-3 h-3 text-[#2E7D6B]" />
                    ) : (
                      <Link2 className="w-3 h-3" />
                    )}
                    <span>Ссылка</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowPublicQr((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] cursor-pointer ${
                      showPublicQr
                        ? 'border-[#2E7D6B] bg-[#2E7D6B]/12 text-[#206656] dark:text-[#7CD3BE]'
                        : 'border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#2E7D6B]'
                    }`}
                  >
                    <QrCode className="w-3 h-3" />
                    <span>{showPublicQr ? 'Скрыть QR' : 'QR-код'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyKey === 'pub-refresh'}
                    onClick={async () => {
                      setBusyKey('pub-refresh');
                      try {
                        await onPublishView();
                        onNotify('Публичный снимок обновлён до текущей версии.');
                      } catch {
                        onError('Не удалось обновить снимок.');
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#2E7D6B] text-[11px] cursor-pointer ${
                      guidedHintsEnabled && isPublicSnapshotStale(publishedView, projectUpdatedAtMs)
                        ? 'strofa-guide-pulse font-medium text-[#A63F1E] dark:text-[#F49A74]'
                        : ''
                    }`}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>
                      {busyKey === 'pub-refresh'
                        ? 'Обновление…'
                        : guidedHintsEnabled && isPublicSnapshotStale(publishedView, projectUpdatedAtMs)
                          ? 'Обновить снимок •'
                          : 'Обновить снимок'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busyKey === 'pub-rotate'}
                    onClick={async () => {
                      setBusyKey('pub-rotate');
                      try {
                        await onRotateView(publishedView);
                        onNotify('Ссылка снимка заменена — старая перестала работать.');
                      } catch {
                        onError('Не удалось сменить ссылку снимка.');
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    title="Выпустить новую ссылку и отозвать старую"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#C85A32] text-[11px] cursor-pointer"
                  >
                    <KeyRound className="w-3 h-3" />
                    <span>Сменить</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyKey === 'pub-delete'}
                    onClick={async () => {
                      setBusyKey('pub-delete');
                      try {
                        await onDeleteView(publishedView.shareKey);
                        setShowPublicQr(false);
                        onNotify('Публичный снимок удалён.');
                      } catch {
                        onError('Не удалось удалить публичный снимок.');
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    aria-label="Удалить публичный снимок"
                    className="ml-auto p-1 rounded text-[#6B6760] hover:text-[#C43E2F] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {showPublicQr && (
                  <div className="pt-1 flex justify-center">
                    <LocalQrCode value={viewUrl} />
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {canManageAccess && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="p-3.5 rounded-xl bg-[#F4F2EC] dark:bg-[#1A1A21] border border-[#E4E0D6] dark:border-[#272732] space-y-3"
        >
          <div className="text-xs font-semibold text-[#171717] dark:text-[#EDEDEA]">
            Создать приглашение (ключ, QR или одноразовый код)
          </div>

          {/* Role picker */}
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Роль приглашаемого">
            {SHAREABLE_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={role === r}
                onClick={() => setRole(r)}
                className={`px-2.5 py-2 text-xs rounded-lg border font-medium transition-colors cursor-pointer ${
                  role === r
                    ? 'border-[#C85A32] bg-[#C85A32] text-white'
                    : 'border-[#DDD9CE] dark:border-[#2E2E3A] bg-white dark:bg-[#131317] text-[#3B3832] dark:text-[#CCCCD4] hover:border-[#C85A32]'
                }`}
              >
                {ROLE_LABELS_RU[r]}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-[#5C5952] dark:text-[#9A9AA8] leading-snug">
            {ROLE_SHORT_DESCRIPTIONS_RU[role]}
          </p>

          {/* Kind picker */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => handleKindChange('link')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                kind === 'link'
                  ? 'border-[#171717] dark:border-[#EDEDEA] bg-[#171717] dark:bg-[#EDEDEA] text-white dark:text-[#111114] font-medium'
                  : 'border-[#DDD9CE] dark:border-[#2E2E3A] bg-white dark:bg-[#131317] text-[#4A4741] dark:text-[#C5C5CE]'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Ссылка и QR</span>
            </button>
            <button
              type="button"
              onClick={() => handleKindChange('code')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                kind === 'code'
                  ? 'border-[#171717] dark:border-[#EDEDEA] bg-[#171717] dark:bg-[#EDEDEA] text-white dark:text-[#111114] font-medium'
                  : 'border-[#DDD9CE] dark:border-[#2E2E3A] bg-white dark:bg-[#131317] text-[#4A4741] dark:text-[#C5C5CE]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Одноразовый код</span>
            </button>
          </div>

          {/* TTL & optional label */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mr-0.5">Срок:</span>
            {TTL_OPTIONS.filter((opt) => kind === 'link' || opt.id !== 'never').map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTtl(opt.id)}
                className={`px-2 py-1 text-[11px] rounded-md border transition-colors cursor-pointer ${
                  ttl === opt.id
                    ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#A84420] dark:text-[#F09A7A] font-medium'
                    : 'border-[#DDD9CE] dark:border-[#2E2E3A] bg-white dark:bg-[#131317] text-[#5C5952] dark:text-[#9A9AA8]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            {kind === 'link' && (
              <label className="flex items-center gap-2 text-[11px] text-[#4A4741] dark:text-[#C5C5CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={oneTimeLink}
                  onChange={(e) => setOneTimeLink(e.target.checked)}
                  className="accent-[#C85A32] w-3.5 h-3.5"
                />
                <span>Одноразовая ссылка / QR (только 1 вступление)</span>
              </label>
            )}
            <label className="flex items-start gap-2 text-[11px] text-[#4A4741] dark:text-[#C5C5CE] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allowAnonymous}
                onChange={(e) => setAllowAnonymous(e.target.checked)}
                className="accent-[#C85A32] w-3.5 h-3.5 mt-0.5 shrink-0"
              />
              <span className="inline-flex items-center gap-1.5 flex-wrap">
                <span>Разрешить вход без аккаунта Google (гостевой вход по имени)</span>
                <ContextualHelpButton helpKey="anonymousGuestInvite" />
              </span>
            </label>
            {allowAnonymous && (
              <p className="text-[10.5px] text-[#8F4B16] dark:text-[#F0B27A] pl-5 leading-snug">
                {role === 'typesetter'
                  ? 'Для гостя-верстальщика рекомендуем короткий срок и одноразовый ключ. В Firebase Console должен быть включён провайдер Anonymous.'
                  : 'Гость войдёт без Google, только по имени (нужно включить Anonymous в Firebase Console). При смене браузера его гостевая сессия создаётся заново.'}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={60}
              placeholder="Подпись (например, «Для корректора»)"
              aria-label="Подпись приглашения"
              className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#131317]"
            />
            <button
              type="submit"
              disabled={busyKey === 'create'}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {busyKey === 'create' ? 'Создание…' : 'Выдать'}
            </button>
          </div>
        </form>
      )}

      {/* Owner / Admin Active Invites List */}
      {canManageAccess && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#4A4741] dark:text-[#C5C5CE]">
            <span>Ключи и приглашения ({invites.length})</span>
            {loadingInvites && (
              <span className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">Обновление…</span>
            )}
          </div>

          {invites.length === 0 ? (
            <p className="text-[11px] text-[#6B6760] dark:text-[#8E8E98]">
              Активных ключей пока нет — проект доступен только вам.
            </p>
          ) : (
            <div className="space-y-2">
              {invites.map((inv) => {
                const status = isInviteActive(inv);
                const inviteUrl = buildInviteUrl(projectId, inv.key, {
                  origin: typeof window !== 'undefined' ? window.location.origin : '',
                  pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
                });
                const isQrOpen = expandedQrKey === inv.key;
                const statusText = status.active
                  ? 'Активен'
                  : status.reason === 'disabled'
                    ? 'Выключен'
                    : status.reason === 'expired'
                      ? 'Истёк'
                      : 'Использован';

                return (
                  <div
                    key={inv.key}
                    className={`p-3 rounded-lg border text-xs space-y-2 ${
                      status.active
                        ? 'border-[#DDD9CE] dark:border-[#2A2A34] bg-[#FAF9F6] dark:bg-[#17171E]'
                        : 'border-[#E6E3DA] dark:border-[#202028] bg-[#EFECE5]/60 dark:bg-[#121216] opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${ROLE_BADGE_STYLE[inv.role]}`}>
                            {ROLE_LABELS_RU[inv.role]}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              inv.allowAnonymous
                                ? 'bg-[#B36B1F]/12 text-[#8F4B16] dark:text-[#F0B27A]'
                                : 'bg-black/5 dark:bg-white/10 text-[#5C5952] dark:text-[#A4A4B0]'
                            }`}
                          >
                            {inv.allowAnonymous ? 'Без Google' : 'Только Google'}
                          </span>
                          <span className="font-medium truncate">
                            {inv.label || (inv.kind === 'code' ? 'Одноразовый код' : 'Ссылка и QR')}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[#6B6760] dark:text-[#9A9AA6] flex flex-wrap gap-x-2">
                          <span>{statusText}</span>
                          <span>
                            · исп. {inv.usedCount}/{inv.maxUses > 0 ? inv.maxUses : '∞'}
                          </span>
                          {inv.expiresAtMs !== null && (
                            <span>
                              · до{' '}
                              {new Date(inv.expiresAtMs).toLocaleString('ru-RU', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </div>
                      </div>

                      <label className="inline-flex items-center gap-1 text-[11px] shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={inv.enabled}
                          onChange={(e) => void onToggleInviteEnabled(inv, e.target.checked)}
                          aria-label="Включить или отключить приглашение"
                          className="accent-[#C85A32] w-3.5 h-3.5"
                        />
                      </label>
                    </div>

                    {inv.kind === 'code' ? (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-white dark:bg-[#111116] border border-[#E4E0D6] dark:border-[#262630] font-mono-tabular">
                        <span className="text-sm font-semibold tracking-wider text-[#C85A32] dark:text-[#F09A7A]">
                          {formatManualCode(inv.key)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              `ID: ${projectId}\nКод: ${formatManualCode(inv.key)}`,
                              `code-${inv.key}`,
                              'ID проекта и одноразовый код скопированы.'
                            )
                          }
                          className="inline-flex items-center gap-1 text-[11px] text-[#4A4741] dark:text-[#C5C5CE] hover:text-[#C85A32] cursor-pointer"
                        >
                          {copiedKey === `code-${inv.key}` ? (
                            <Check className="w-3.5 h-3.5 text-[#2E7D6B]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>Копировать</span>
                        </button>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            inviteUrl,
                            `link-${inv.key}`,
                            'Секретная ссылка (#join) скопирована — ключ не попадёт в логи сервера.'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#C85A32] text-[11px] cursor-pointer"
                      >
                        {copiedKey === `link-${inv.key}` ? (
                          <Check className="w-3 h-3 text-[#2E7D6B]" />
                        ) : (
                          <Link2 className="w-3 h-3" />
                        )}
                        <span>Ссылка</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedQrKey(isQrOpen ? null : inv.key)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] cursor-pointer ${
                          isQrOpen
                            ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#A84420] dark:text-[#F09A7A]'
                            : 'border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#C85A32]'
                        }`}
                      >
                        <QrCode className="w-3 h-3" />
                        <span>{isQrOpen ? 'Скрыть QR' : 'QR-код'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await onToggleInviteAnonymous(inv, !inv.allowAnonymous);
                            onNotify(
                              !inv.allowAnonymous
                                ? 'Гостевой вход без Google включён для этого ключа.'
                                : 'Для этого ключа теперь требуется аккаунт Google.'
                            );
                          } catch {
                            onError('Не удалось обновить режим входа для ключа.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#C85A32] text-[11px] cursor-pointer"
                      >
                        <span>{inv.allowAnonymous ? 'Сделать Google' : 'Разрешить гостя'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyKey === `rot-${inv.key}`}
                        onClick={async () => {
                          setBusyKey(`rot-${inv.key}`);
                          try {
                            const fresh = await onRotateInvite(inv);
                            if (isQrOpen) setExpandedQrKey(fresh.key);
                            onNotify('Ключ перевыпущен — старый перестал действовать.');
                          } catch {
                            onError('Не удалось перевыпустить ключ.');
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        title="Перевыпустить ключ (старый сразу перестанет работать)"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] bg-white dark:bg-[#131317] hover:border-[#C85A32] text-[11px] cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Сменить</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await onDeleteInvite(inv.key);
                            if (isQrOpen) setExpandedQrKey(null);
                            onNotify('Приглашение отозвано.');
                          } catch {
                            onError('Не удалось удалить приглашение.');
                          }
                        }}
                        aria-label="Удалить приглашение"
                        className="ml-auto p-1 rounded text-[#6B6760] hover:text-[#C43E2F] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isQrOpen && status.active && (
                      <div className="pt-2 flex flex-col items-center gap-1.5">
                        <LocalQrCode value={inviteUrl} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Active Collaborators List */}
      <div className="space-y-2 pt-2 border-t border-[#EFECE5] dark:border-[#1E1E25]">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#4A4741] dark:text-[#C5C5CE]">
          <Users className="w-3.5 h-3.5" />
          <span>Участники ({collaborators.length})</span>
        </div>
        <div className="space-y-1.5">
          {sortedCollaborators.map((m) => {
            const isSelf = m.uid === currentUid;
            const isMemberBusy = busyMemberUid === m.uid;
            const isConfirmingRemove = confirmRemoveUid === m.uid;
            const canManageThisMember = canManageAccess && m.role !== 'owner' && !isSelf;
            const roleLabel = m.role === 'owner' ? 'Создатель' : ROLE_LABELS_RU[m.role];
            return (
              <div
                key={m.uid}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs py-1.5 border-b border-[#EFECE5] dark:border-[#1E1E25] last:border-none"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: m.color }}
                  />
                  <span className="truncate font-medium">
                    {m.displayName}
                    {isSelf ? ' (вы)' : ''}
                  </span>
                  {m.isGuest && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#B36B1F]/12 text-[#8F4B16] dark:text-[#F0B27A] shrink-0">
                      Гость
                    </span>
                  )}
                  {!canManageThisMember && (
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${ROLE_BADGE_STYLE[m.role]}`}>
                      {roleLabel}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  {canManageThisMember && (
                    <>
                      <select
                        value={m.role}
                        disabled={isMemberBusy}
                        aria-label={`Роль участника ${m.displayName}`}
                        onChange={async (e) => {
                          const nextRole = e.target.value as ShareableRole;
                          if (nextRole === m.role) return;
                          setBusyMemberUid(m.uid);
                          setConfirmRemoveUid(null);
                          try {
                            await onChangeMemberRole(m.uid, nextRole);
                            onNotify(`Роль участника ${m.displayName}: ${ROLE_LABELS_RU[nextRole]}.`);
                          } catch {
                            onError('Не удалось сменить роль участника.');
                          } finally {
                            setBusyMemberUid(null);
                          }
                        }}
                        className="px-1.5 py-0.5 text-[11px] rounded border border-[#DDD9CE] dark:border-[#2D2D38] bg-[#FAF9F6] dark:bg-[#1A1A20] disabled:opacity-50"
                      >
                        {SHAREABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS_RU[r]}
                          </option>
                        ))}
                      </select>
                      {isConfirmingRemove ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isMemberBusy}
                            onClick={async () => {
                              setBusyMemberUid(m.uid);
                              try {
                                await onRemoveMember(m.uid);
                                setConfirmRemoveUid(null);
                                onNotify(`Доступ для ${m.displayName} отозван.`);
                              } catch {
                                onError('Не удалось отозвать доступ.');
                              } finally {
                                setBusyMemberUid(null);
                              }
                            }}
                            className="px-2 py-0.5 text-[11px] font-medium rounded bg-[#C43E2F] text-white hover:bg-[#A83326] disabled:opacity-50 cursor-pointer"
                          >
                            Отозвать
                          </button>
                          <button
                            type="button"
                            disabled={isMemberBusy}
                            onClick={() => setConfirmRemoveUid(null)}
                            className="px-1.5 py-0.5 text-[11px] rounded border border-[#DDD9CE] dark:border-[#2D2D38] cursor-pointer"
                          >
                            Отмена
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isMemberBusy}
                          onClick={() => setConfirmRemoveUid(m.uid)}
                          title="Отозвать доступ"
                          aria-label={`Отозвать доступ для ${m.displayName}`}
                          className="p-1 rounded text-[#6B6760] hover:text-[#C43E2F] disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                  <span className="text-[11px] font-mono-tabular text-[#6B6760] dark:text-[#9A9AA6]">
                    Стр. {m.activePageNumber}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        {canManageAccess && collaborators.some((m) => m.role !== 'owner') && (
          <p className="text-[11px] text-[#6B6760] dark:text-[#8E8E98] leading-snug">
            Отзыв доступа сразу блокирует облачные правки и новые загрузки, но не стирает копию, уже сохранённую в офлайн-кэше чужого браузера.
          </p>
        )}
      </div>
    </div>
  );
};
