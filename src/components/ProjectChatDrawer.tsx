import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { CollaboratorPresence } from '../types/chapbook';
import {
  deleteProjectMessage,
  sendProjectMessage,
  subscribeToProjectMessages,
} from '../services/firebase';
import { formatCloudSaveError } from '../utils/accessControl';
import { ROLE_LABELS_RU } from '../utils/collabRoles';
import {
  canDeleteChatMessage,
  formatChatRoleLabel,
  formatChatTimestamp,
  formatRecipientNames,
  isMessageAddressedToUser,
  MAX_CHAT_HISTORY,
  MAX_CHAT_MESSAGE_LENGTH,
  MAX_CHAT_RECIPIENTS,
  type ChatAuthorRole,
  type ProjectChatMessage,
} from '../utils/projectChat';

export interface ProjectChatDrawerProps {
  open: boolean;
  onClose: () => void;
  projectId: string | null;
  projectTitle: string;
  user: User | null;
  collaborators?: CollaboratorPresence[];
  authorRole: ChatAuthorRole;
  isAdmin: boolean;
  isOwner: boolean;
  activePageNumber: number;
  totalPages: number;
  onJumpToPage: (pageNumber: number) => void;
}

export const ProjectChatDrawer: React.FC<ProjectChatDrawerProps> = ({
  open,
  onClose,
  projectId,
  projectTitle,
  user,
  collaborators = [],
  authorRole,
  isAdmin,
  isOwner,
  activePageNumber,
  totalPages,
  onJumpToPage,
}) => {
  const [messages, setMessages] = useState<ProjectChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [attachPageRef, setAttachPageRef] = useState(false);
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [recipientPickerOpen, setRecipientPickerOpen] = useState(false);
  const [messageFilter, setMessageFilter] = useState<'all' | 'for-me'>('all');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevCountRef = useRef<number>(0);

  const otherParticipants = useMemo(() => {
    const uid = user?.uid ?? null;
    const seen = new Set<string>();
    const list: CollaboratorPresence[] = [];
    for (const member of collaborators) {
      if (!member.uid || member.uid === uid || seen.has(member.uid)) continue;
      seen.add(member.uid);
      list.push(member);
    }
    return list.sort((a, b) => {
      if (a.role === 'owner' && b.role !== 'owner') return -1;
      if (b.role === 'owner' && a.role !== 'owner') return 1;
      return (a.displayName || '').localeCompare(b.displayName || '', 'ru');
    });
  }, [collaborators, user?.uid]);

  // Drop selected recipients who left the project.
  useEffect(() => {
    if (selectedRecipients.length === 0) return;
    const validIds = new Set(otherParticipants.map((p) => p.uid));
    setSelectedRecipients((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [otherParticipants, selectedRecipients.length]);

  // Subscribe only while the drawer is open to keep Firestore read quota low.
  useEffect(() => {
    if (!open || !projectId || !user) {
      setMessages([]);
      setLoadError(null);
      setLoading(false);
      setConfirmDeleteId(null);
      setRecipientPickerOpen(false);
      prevCountRef.current = 0;
      return;
    }

    setLoading(true);
    setLoadError(null);
    const unsub = subscribeToProjectMessages(
      projectId,
      (list) => {
        setMessages(list);
        setLoading(false);
        setLoadError(null);
      },
      (err) => {
        setLoading(false);
        setLoadError(formatCloudSaveError(err, { isAdmin }));
      }
    );

    return () => {
      unsub();
    };
  }, [open, projectId, user, isAdmin]);

  const forMeCount = useMemo(
    () => messages.filter((m) => isMessageAddressedToUser(m, user?.uid)).length,
    [messages, user?.uid]
  );

  const visibleMessages = useMemo(() => {
    if (messageFilter === 'for-me') {
      return messages.filter((m) => isMessageAddressedToUser(m, user?.uid));
    }
    return messages;
  }, [messages, messageFilter, user?.uid]);

  // Auto-scroll to bottom when opening or receiving new messages.
  useEffect(() => {
    if (!open) return;
    if (visibleMessages.length > 0 && visibleMessages.length !== prevCountRef.current) {
      listEndRef.current?.scrollIntoView({
        behavior: prevCountRef.current === 0 ? 'auto' : 'smooth',
      });
    }
    prevCountRef.current = visibleMessages.length;
  }, [open, visibleMessages.length]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (recipientPickerOpen) {
          setRecipientPickerOpen(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose, recipientPickerOpen]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  if (!open) return null;

  const toggleRecipient = (uid: string) => {
    setSelectedRecipients((prev) => {
      if (prev.includes(uid)) {
        return prev.filter((id) => id !== uid);
      }
      if (prev.length >= MAX_CHAT_RECIPIENTS) return prev;
      return [...prev, uid];
    });
  };

  const selectedNamesLabel = (() => {
    if (selectedRecipients.length === 0) return 'Всем';
    const names = formatRecipientNames(selectedRecipients, otherParticipants, user?.uid);
    if (names.length <= 2) return names.join(', ');
    return `${names[0]}, ${names[1]} +${names.length - 2}`;
  })();

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!projectId || !user || sending) return;
    const trimmed = draft.trim();
    if (!trimmed) return;

    setSending(true);
    setSendError(null);
    try {
      await sendProjectMessage(projectId, {
        text: trimmed,
        user,
        authorRole,
        isAdminAuthor: isAdmin,
        pageRef: attachPageRef ? activePageNumber : undefined,
        recipientUids: selectedRecipients.length > 0 ? selectedRecipients : undefined,
        maxPages: totalPages,
      });
      setDraft('');
      setAttachPageRef(false);
      setRecipientPickerOpen(false);
    } catch (err) {
      setSendError(formatCloudSaveError(err, { isAdmin }));
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (messageId: string) => {
    if (!projectId || deletingId) return;
    setDeletingId(messageId);
    setSendError(null);
    try {
      await deleteProjectMessage(projectId, messageId);
      setConfirmDeleteId(null);
    } catch (err) {
      setSendError(formatCloudSaveError(err, { isAdmin }));
    } finally {
      setDeletingId(null);
    }
  };

  const remainingChars = MAX_CHAT_MESSAGE_LENGTH - draft.length;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Чат проекта"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Закрыть чат"
        onClick={onClose}
        className="flex-1 bg-black/30 backdrop-blur-[1px] cursor-pointer"
      />

      {/* Drawer panel */}
      <aside className="relative w-full max-w-md bg-[#FAF9F6] dark:bg-[#111116] border-l border-[#DDD9CE] dark:border-[#24242E] shadow-2xl flex flex-col h-full">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#EAE6DC] dark:border-[#23232B] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#171717] dark:text-[#F4F4F2]">
              <MessageSquare className="w-4 h-4 text-[#C85A32] shrink-0" />
              <span>Чат проекта</span>
              {collaborators.length > 1 && (
                <span className="text-[11px] font-normal font-mono-tabular text-[#6B6760] dark:text-[#9696A2]">
                  · {collaborators.length} уч.
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#6B6760] dark:text-[#9696A2] truncate mt-0.5">
              {projectTitle || 'Без названия'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть чат"
            className="p-1.5 rounded-lg text-[#6B6760] hover:text-[#171717] dark:text-[#9696A2] dark:hover:text-white hover:bg-[#EFECE4] dark:hover:bg-[#1F1F27] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Subtle filter bar when there are addressed messages or multiple collaborators */}
        {(otherParticipants.length > 0 || forMeCount > 0) && (
          <div className="px-4 py-2 border-b border-[#EAE6DC] dark:border-[#23232B] bg-[#F5F2EB]/70 dark:bg-[#14141A]/70 flex items-center justify-between gap-2 shrink-0">
            <div className="inline-flex items-center rounded-lg border border-[#DDD9CE] dark:border-[#2A2A34] bg-white/80 dark:bg-[#1A1A22] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMessageFilter('all')}
                className={`px-2.5 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                  messageFilter === 'all'
                    ? 'bg-[#C85A32] text-white'
                    : 'text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                Все
              </button>
              <button
                type="button"
                onClick={() => setMessageFilter('for-me')}
                className={`px-2.5 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                  messageFilter === 'for-me'
                    ? 'bg-[#C85A32] text-white'
                    : 'text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                Мне{forMeCount > 0 ? ` (${forMeCount})` : ''}
              </button>
            </div>
            <span className="text-[10px] text-[#7A756B] dark:text-[#868694] truncate">
              Виден всем участникам
            </span>
          </div>
        )}

        {/* Message list */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {loading && messages.length === 0 && (
            <div className="text-xs text-[#6B6760] dark:text-[#9696A2] py-8 text-center">
              Загрузка сообщений…
            </div>
          )}

          {loadError && (
            <div className="rounded-lg border border-[#C43E2F]/35 bg-[#C43E2F]/10 px-3 py-2 text-xs text-[#9E2E22] dark:text-[#F49A8E]">
              {loadError}
            </div>
          )}

          {!loading && !loadError && visibleMessages.length === 0 && (
            <div className="py-10 text-center space-y-1.5 px-4">
              <MessageSquare className="w-6 h-6 text-[#C85A32]/50 mx-auto" />
              <p className="text-xs font-medium text-[#3D3A34] dark:text-[#D5D5DC]">
                {messageFilter === 'for-me'
                  ? 'Сообщений лично для вас пока нет'
                  : 'Сообщений пока нет'}
              </p>
              <p className="text-[11px] text-[#6B6760] dark:text-[#9696A2] leading-relaxed">
                {messageFilter === 'for-me'
                  ? 'Переключитесь на «Все», чтобы увидеть общую переписку по проекту.'
                  : 'Обсуждайте правки, вёрстку и подготовку к печати прямо здесь — при нескольких участниках можно адресовать сообщение конкретным коллегам.'}
              </p>
            </div>
          )}

          {messages.length >= MAX_CHAT_HISTORY && messageFilter === 'all' && (
            <div className="text-[10px] text-center text-[#8A857A] dark:text-[#787886] pb-1">
              Показаны последние {MAX_CHAT_HISTORY} сообщений
            </div>
          )}

          {visibleMessages.map((msg) => {
            const isMine = user?.uid === msg.authorUid;
            const addressedToMe = !isMine && isMessageAddressedToUser(msg, user?.uid);
            const recipientNames = formatRecipientNames(
              msg.recipientUids,
              collaborators,
              user?.uid
            );
            const deletable = canDeleteChatMessage(msg, {
              uid: user?.uid ?? null,
              isOwner,
              isAdmin,
            });
            const roleLabel = formatChatRoleLabel(msg.authorRole, msg.isAdminAuthor);
            const isAdminMsg = msg.isAdminAuthor || msg.authorRole === 'admin';

            return (
              <div
                key={msg.id}
                className={`rounded-xl border px-3 py-2.5 text-xs space-y-1.5 ${
                  isMine
                    ? 'bg-white dark:bg-[#191922] border-[#C85A32]/30 ml-5'
                    : addressedToMe
                      ? 'bg-[#C85A32]/8 dark:bg-[#C85A32]/12 border-[#C85A32]/45 mr-5'
                      : 'bg-[#F3F0E8] dark:bg-[#15151C] border-[#E5E1D6] dark:border-[#24242E] mr-5'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: msg.authorColor }}
                    />
                    <span className="font-semibold text-[#171717] dark:text-[#F4F4F2] truncate max-w-[160px]">
                      {msg.authorName}
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 text-[10px] font-medium ${
                        isAdminMsg
                          ? 'text-[#A63F1E] dark:text-[#F49A74]'
                          : 'text-[#6B6760] dark:text-[#9696A2]'
                      }`}
                    >
                      {isAdminMsg && <ShieldCheck className="w-3 h-3 shrink-0" />}
                      {roleLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono-tabular text-[10px] text-[#8A857A] dark:text-[#7C7C8A]">
                      {formatChatTimestamp(msg.createdAtMs)}
                    </span>
                    {deletable && confirmDeleteId !== msg.id && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(msg.id)}
                        aria-label="Удалить сообщение"
                        title="Удалить сообщение"
                        className="p-0.5 rounded text-[#8A857A] hover:text-[#C43E2F] dark:text-[#7C7C8A] dark:hover:text-[#F28477] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {recipientNames.length > 0 && (
                  <div
                    className={`text-[10px] font-medium truncate ${
                      addressedToMe
                        ? 'text-[#A63F1E] dark:text-[#F49A74]'
                        : 'text-[#6B6760] dark:text-[#9696A2]'
                    }`}
                    title={`Адресовано: ${recipientNames.join(', ')}`}
                  >
                    → {recipientNames.join(', ')}
                  </div>
                )}

                <p className="text-[#262420] dark:text-[#E6E6EC] whitespace-pre-wrap break-words leading-relaxed">
                  {msg.text}
                </p>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div>
                    {msg.pageRef !== undefined && (
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToPage(msg.pageRef!);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#C85A32] dark:text-[#F08860] hover:underline cursor-pointer"
                      >
                        <BookOpen className="w-3 h-3 shrink-0" />
                        <span>К стр. {msg.pageRef}</span>
                      </button>
                    )}
                  </div>

                  {deletable && confirmDeleteId === msg.id && (
                    <div className="flex items-center gap-1.5 text-[10px]">
                      <span className="text-[#8A857A] dark:text-[#9696A2]">Удалить?</span>
                      <button
                        type="button"
                        disabled={deletingId === msg.id}
                        onClick={() => void handleDelete(msg.id)}
                        className="font-semibold text-[#C43E2F] dark:text-[#F28477] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        Да
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-[#6B6760] dark:text-[#9696A2] hover:underline cursor-pointer"
                      >
                        Нет
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={listEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => void handleSend(e)}
          className="px-4 py-3 border-t border-[#EAE6DC] dark:border-[#23232B] bg-[#F5F2EB] dark:bg-[#14141A] space-y-2 shrink-0"
        >
          {sendError && (
            <div className="rounded-lg border border-[#C43E2F]/35 bg-[#C43E2F]/10 px-2.5 py-1.5 text-[11px] text-[#9E2E22] dark:text-[#F49A8E]">
              {sendError}
            </div>
          )}

          {/* Recipient multi-select picker when other collaborators exist */}
          {otherParticipants.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setRecipientPickerOpen((v) => !v)}
                  aria-expanded={recipientPickerOpen}
                  className={`inline-flex items-center gap-1.5 max-w-full rounded-lg border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                    selectedRecipients.length > 0
                      ? 'border-[#C85A32]/60 bg-[#C85A32]/10 text-[#A63F1E] dark:text-[#F49A74] font-medium'
                      : 'border-[#DDD9CE] dark:border-[#2A2A34] bg-white/80 dark:bg-[#1A1A22] text-[#4E4A42] dark:text-[#B4B4C0] hover:border-[#C85A32]'
                  }`}
                >
                  <Users className="w-3 h-3 shrink-0" />
                  <span className="truncate">Кому: {selectedNamesLabel}</span>
                  {recipientPickerOpen ? (
                    <ChevronUp className="w-3 h-3 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3 h-3 shrink-0" />
                  )}
                </button>
                {selectedRecipients.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedRecipients([])}
                    className="text-[11px] text-[#6B6760] dark:text-[#9696A2] hover:text-[#C85A32] cursor-pointer shrink-0"
                  >
                    Всем
                  </button>
                )}
              </div>

              {recipientPickerOpen && (
                <div
                  role="group"
                  aria-label="Выбор адресатов сообщения"
                  className="max-h-36 overflow-y-auto rounded-lg border border-[#DDD9CE] dark:border-[#2A2A34] bg-white dark:bg-[#0F0F15] p-1 space-y-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedRecipients([])}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left text-[11px] transition-colors cursor-pointer ${
                      selectedRecipients.length === 0
                        ? 'bg-[#C85A32]/12 text-[#A63F1E] dark:text-[#F49A74] font-medium'
                        : 'text-[#3D3A34] dark:text-[#D5D5DC] hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <span>Всем участникам проекта</span>
                    {selectedRecipients.length === 0 && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                  {otherParticipants.map((member) => {
                    const checked = selectedRecipients.includes(member.uid);
                    return (
                      <button
                        key={member.uid}
                        type="button"
                        onClick={() => toggleRecipient(member.uid)}
                        aria-pressed={checked}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left text-[11px] transition-colors cursor-pointer ${
                          checked
                            ? 'bg-[#C85A32]/12 text-[#A63F1E] dark:text-[#F49A74] font-medium'
                            : 'text-[#3D3A34] dark:text-[#D5D5DC] hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: member.color }}
                          />
                          <span className="truncate">{member.displayName || 'Участник'}</span>
                          <span className="text-[10px] text-[#7A756B] dark:text-[#868694] shrink-0">
                            · {member.role === 'owner' ? 'Создатель' : ROLE_LABELS_RU[member.role]}
                          </span>
                        </span>
                        {checked && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={2}
            maxLength={MAX_CHAT_MESSAGE_LENGTH}
            placeholder={
              selectedRecipients.length > 0
                ? `Сообщение для: ${selectedNamesLabel}…`
                : 'Напишите сообщение участникам…'
            }
            aria-label="Текст сообщения"
            className="w-full rounded-lg border border-[#DDD9CE] dark:border-[#2A2A34] bg-white dark:bg-[#0E0E13] px-3 py-2 text-xs text-[#171717] dark:text-[#F4F4F2] placeholder:text-[#8A857A] dark:placeholder:text-[#6E6E7C] focus:outline-none focus:border-[#C85A32] resize-none"
          />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setAttachPageRef((v) => !v)}
                aria-pressed={attachPageRef}
                title="Прикрепить ссылку на текущую открытую страницу"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors cursor-pointer ${
                  attachPageRef
                    ? 'border-[#C85A32] bg-[#C85A32]/12 text-[#A63F1E] dark:text-[#F49A74] font-medium'
                    : 'border-[#DDD9CE] dark:border-[#2A2A34] text-[#5C5850] dark:text-[#A4A4B0] hover:border-[#C85A32]'
                }`}
              >
                <BookOpen className="w-3 h-3 shrink-0" />
                <span className="font-mono-tabular">Стр. {activePageNumber}</span>
              </button>
              {draft.length > MAX_CHAT_MESSAGE_LENGTH - 300 && (
                <span
                  className={`font-mono-tabular text-[10px] ${
                    remainingChars < 50 ? 'text-[#C43E2F]' : 'text-[#8A857A]'
                  }`}
                >
                  {remainingChars}
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={!draft.trim() || sending || !projectId || !user}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C85A32] hover:bg-[#B24D29] disabled:opacity-45 text-white px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'Отправка…' : 'Отправить'}</span>
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
};
