import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Lock, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, Unlock, X } from 'lucide-react';
import type {
  AllowedCreatorEntry,
  CloudCreationMode,
} from '../utils/accessControl';
import {
  detectEmailDomainTypo,
  isValidCreatorEmail,
  normalizeCreatorEmail,
} from '../utils/accessControl';
import { ContextualHelpButton } from './ContextualHelpButton';

interface AdminAccessCardProps {
  creationMode: CloudCreationMode;
  onListCreators: () => Promise<AllowedCreatorEntry[]>;
  onUpsertCreator: (input: { email: string; enabled: boolean; note: string }) => Promise<AllowedCreatorEntry>;
  onDeleteCreator: (email: string) => Promise<void>;
  onChangeCreationMode: (mode: CloudCreationMode) => Promise<void>;
  focusSeq?: number;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
}

export const AdminAccessCard: React.FC<AdminAccessCardProps> = ({
  creationMode,
  onListCreators,
  onUpsertCreator,
  onDeleteCreator,
  onChangeCreationMode,
  focusSeq = 0,
  onNotify,
  onError,
}) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [highlighted, setHighlighted] = useState(false);
  const [creators, setCreators] = useState<AllowedCreatorEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState<string | null>(null);
  const [editingNoteEmail, setEditingNoteEmail] = useState<string | null>(null);
  const [editingNoteValue, setEditingNoteValue] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!focusSeq) return;
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setHighlighted(true);
    const timer = window.setTimeout(() => setHighlighted(false), 2000);
    return () => window.clearTimeout(timer);
  }, [focusSeq]);

  const loadList = useCallback(async () => {
    setLoading(true);
    setLocalError(null);
    try {
      const list = await onListCreators();
      setCreators(list);
    } catch {
      setLocalError('Не удалось загрузить белый список. Проверьте подключение к сети и права администратора.');
    } finally {
      setLoading(false);
    }
  }, [onListCreators]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleModeSwitch = async (nextMode: CloudCreationMode) => {
    if (nextMode === creationMode || busyKey) return;
    setBusyKey(`mode:${nextMode}`);
    setLocalError(null);
    try {
      await onChangeCreationMode(nextMode);
      onNotify?.(
        nextMode === 'open'
          ? 'Создание новых облачных проектов открыто всем с подтверждённым Google.'
          : 'Включён режим белого списка (allowlist) для создания новых облачных проектов.'
      );
    } catch {
      const msg = 'Не удалось изменить режим доступа к базе.';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeCreatorEmail(emailInput);
    if (!isValidCreatorEmail(normalized)) {
      setLocalError('Введите корректный адрес электронной почты Google.');
      return;
    }
    setBusyKey('add');
    setLocalError(null);
    try {
      const saved = await onUpsertCreator({
        email: normalized,
        enabled: true,
        note: noteInput.trim(),
      });
      setCreators((prev) => {
        const filtered = prev.filter((item) => item.email !== saved.email);
        return [...filtered, saved].sort((a, b) => a.email.localeCompare(b.email));
      });
      setEmailInput('');
      setNoteInput('');
      onNotify?.(`Пользователь ${saved.email} добавлен в белый список создателей.`);
    } catch {
      const msg = 'Не удалось сохранить запись в белом списке.';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleEnabled = async (entry: AllowedCreatorEntry) => {
    if (busyKey) return;
    setBusyKey(`toggle:${entry.email}`);
    setLocalError(null);
    try {
      const saved = await onUpsertCreator({
        email: entry.email,
        enabled: !entry.enabled,
        note: entry.note,
      });
      setCreators((prev) =>
        prev.map((item) => (item.email === saved.email ? saved : item))
      );
      onNotify?.(
        saved.enabled
          ? `Доступ на создание проектов для ${saved.email} включён.`
          : `Доступ на создание проектов для ${saved.email} приостановлен.`
      );
    } catch {
      const msg = 'Не удалось обновить статус пользователя.';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setBusyKey(null);
    }
  };

  const handleStartEditNote = (entry: AllowedCreatorEntry) => {
    setConfirmDeleteEmail(null);
    setLocalError(null);
    setEditingNoteEmail(entry.email);
    setEditingNoteValue(entry.note);
  };

  const handleCancelEditNote = () => {
    setEditingNoteEmail(null);
    setEditingNoteValue('');
  };

  const handleSaveNote = async (entry: AllowedCreatorEntry) => {
    if (busyKey) return;
    const trimmed = editingNoteValue.trim().slice(0, 120);
    if (trimmed === entry.note) {
      handleCancelEditNote();
      return;
    }
    setBusyKey(`note:${entry.email}`);
    setLocalError(null);
    try {
      const saved = await onUpsertCreator({
        email: entry.email,
        enabled: entry.enabled,
        note: trimmed,
      });
      setCreators((prev) =>
        prev.map((item) => (item.email === saved.email ? saved : item))
      );
      setEditingNoteEmail(null);
      setEditingNoteValue('');
      onNotify?.(`Заметка для ${saved.email} сохранена.`);
    } catch {
      const msg = 'Не удалось сохранить заметку.';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteConfirmed = async (email: string) => {
    if (busyKey) return;
    setBusyKey(`delete:${email}`);
    setLocalError(null);
    try {
      await onDeleteCreator(email);
      setCreators((prev) => prev.filter((item) => item.email !== email));
      setConfirmDeleteEmail(null);
      onNotify?.(`Адрес ${email} удалён из белого списка.`);
    } catch {
      const msg = 'Не удалось удалить адрес из белого списка.';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      id="admin-access-panel"
      ref={sectionRef}
      aria-label="Управление доступом к облачной базе"
      className={`scroll-mt-6 p-5 rounded-xl border bg-white dark:bg-[#131317] space-y-4 transition-all duration-300 ${
        highlighted
          ? 'border-[#C85A32] ring-2 ring-[#C85A32]/35'
          : 'border-[#C85A32]/35 dark:border-[#C85A32]/40'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C85A32] dark:text-[#F08860]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Управление доступом к базе (только для администратора)</span>
            <ContextualHelpButton helpKey="accessMode" />
          </div>
          <p className="text-[11px] text-[#5C5952] dark:text-[#9E9EA8] leading-relaxed">
            Определяет, кто может сохранять <strong>новые</strong> проекты в вашу базу Firebase.
            Уже созданные проекты, приглашения соавторов (включая гостей) и публичные снимки{' '}
            <span className="font-mono-tabular">#view</span> продолжают работать для своих владельцев.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadList()}
          disabled={loading || busyKey !== null}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] disabled:opacity-50 transition-colors cursor-pointer shrink-0 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Обновить</span>
        </button>
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={busyKey !== null}
          onClick={() => void handleModeSwitch('allowlist')}
          className={`p-3 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
            creationMode === 'allowlist'
              ? 'border-[#C85A32] bg-[#C85A32]/8'
              : 'border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32]/50'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#171717] dark:text-[#F0F0ED]">
            <Lock className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
            <span>По белому списку (allowlist)</span>
          </div>
          <div className="text-[11px] text-[#5C5952] dark:text-[#9E9EA8] mt-1">
            Новые проекты создают только администраторы и email из списка ниже.
          </div>
        </button>

        <button
          type="button"
          disabled={busyKey !== null}
          onClick={() => void handleModeSwitch('open')}
          className={`p-3 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
            creationMode === 'open'
              ? 'border-[#2E7D6B] bg-[#2E7D6B]/10'
              : 'border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#2E7D6B]/50'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#171717] dark:text-[#F0F0ED]">
            <Unlock className="w-3.5 h-3.5 text-[#2E7D6B] shrink-0" />
            <span>Открыто всем с Google</span>
          </div>
          <div className="text-[11px] text-[#5C5952] dark:text-[#9E9EA8] mt-1">
            Любой пользователь с подтверждённым аккаунтом Google может создавать проекты.
          </div>
        </button>
      </div>

      {localError && (
        <div className="px-3 py-2 rounded-lg bg-[#C43E2F]/12 text-xs text-[#A33024] dark:text-[#F28477]">
          {localError}
        </div>
      )}

      {/* Add Creator Form */}
      <form
        onSubmit={(e) => void handleAddSubmit(e)}
        className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 pt-2 border-t border-[#ECE9DF] dark:border-[#22222A]"
      >
        <div className="flex-1 min-w-0">
          <label
            htmlFor="admin-allowlist-email"
            className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
          >
            Email аккаунта Google
          </label>
          <input
            id="admin-allowlist-email"
            type="email"
            required
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="author@gmail.com"
            className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
          />
        </div>
        <div className="sm:w-52">
          <label
            htmlFor="admin-allowlist-note"
            className="block text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mb-1"
          >
            Заметка (необязательно)
          </label>
          <input
            id="admin-allowlist-note"
            type="text"
            maxLength={120}
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Редактор сборника"
            className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-[#FAF9F6] dark:bg-[#1A1A20]"
          />
        </div>
        <button
          type="submit"
          disabled={busyKey !== null}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{busyKey === 'add' ? 'Сохранение…' : 'Добавить'}</span>
        </button>
      </form>

      {(() => {
        const suggestion = detectEmailDomainTypo(emailInput);
        if (!suggestion) return null;
        return (
          <div className="px-3 py-2 rounded-lg border border-[#D4A67A]/70 dark:border-[#6B4A2E] bg-[#FDF8F2] dark:bg-[#1A1511] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8A4A1C] dark:text-[#F0B482]">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Похоже на опечатку в домене. Возможно, вы имели в виду{' '}
                <strong className="font-mono">{suggestion}</strong>?
              </span>
            </span>
            <button
              type="button"
              onClick={() => setEmailInput(suggestion)}
              className="px-2 py-0.5 rounded border border-[#D4A67A] dark:border-[#6B4A2E] font-medium hover:bg-[#C85A32]/10 transition-colors cursor-pointer"
            >
              Исправить
            </button>
          </div>
        );
      })()}

      {/* Allowlist Table */}
      <div className="space-y-2">
        <div className="text-[11px] font-medium text-[#6B6760] dark:text-[#9A9AA6]">
          Белый список создателей ({creators.length})
        </div>

        {loading ? (
          <div className="text-xs text-[#6B6760] dark:text-[#8E8E98] py-2">
            Загрузка списка…
          </div>
        ) : creators.length === 0 ? (
          <div className="text-xs text-[#6B6760] dark:text-[#8E8E98] py-2">
            Список пока пуст. Администраторы могут создавать проекты всегда, а остальных можно добавить выше.
          </div>
        ) : (
          <div className="divide-y divide-[#ECE9DF] dark:divide-[#202029] rounded-lg border border-[#E6E3DA] dark:border-[#24242D] bg-[#FAF9F6] dark:bg-[#16161C]">
            {creators.map((entry) => {
              const isConfirming = confirmDeleteEmail === entry.email;
              const isEditingNote = editingNoteEmail === entry.email;
              const typoSuggestion = detectEmailDomainTypo(entry.email);
              return (
                <div
                  key={entry.email}
                  className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-mono-tabular font-medium text-[#171717] dark:text-[#EDEDEA] truncate">
                      {entry.email}
                    </div>
                    {typoSuggestion && (
                      <div className="inline-flex items-center gap-1 text-[11px] text-[#9E521C] dark:text-[#F0B482] mt-0.5">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>
                          Возможна опечатка — должно быть <span className="font-mono">{typoSuggestion}</span>?
                        </span>
                      </div>
                    )}
                    {isEditingNote ? (
                      <div className="mt-1.5 flex items-center gap-1.5 max-w-md">
                        <input
                          type="text"
                          autoFocus
                          maxLength={120}
                          disabled={busyKey !== null}
                          value={editingNoteValue}
                          onChange={(e) => setEditingNoteValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSaveNote(entry);
                            } else if (e.key === 'Escape') {
                              handleCancelEditNote();
                            }
                          }}
                          placeholder="Редактор сборника"
                          aria-label={`Заметка для ${entry.email}`}
                          className="flex-1 min-w-0 px-2.5 py-1 text-[11px] rounded-md border border-[#C85A32] bg-white dark:bg-[#1A1A20] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleSaveNote(entry)}
                          aria-label={`Сохранить заметку для ${entry.email}`}
                          title="Сохранить заметку"
                          className="p-1.5 rounded-md bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={handleCancelEditNote}
                          aria-label="Отменить редактирование заметки"
                          title="Отмена"
                          className="p-1.5 rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] text-[#6B6760] hover:text-[#171717] dark:hover:text-[#F0F0ED] transition-colors cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : entry.note ? (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => handleStartEditNote(entry)}
                        title="Нажмите, чтобы изменить заметку"
                        className="mt-0.5 max-w-full inline-flex items-center gap-1 text-[11px] text-[#6B6760] dark:text-[#9494A0] hover:text-[#C85A32] dark:hover:text-[#F08860] transition-colors cursor-pointer text-left truncate disabled:opacity-50"
                      >
                        <span className="truncate">{entry.note}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => handleStartEditNote(entry)}
                        className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[#8E897E] dark:text-[#787886] hover:text-[#C85A32] dark:hover:text-[#F08860] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Pencil className="w-3 h-3 shrink-0" />
                        <span>Добавить заметку</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => void handleToggleEnabled(entry)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                        entry.enabled
                          ? 'border-[#2E7D6B]/40 bg-[#2E7D6B]/10 text-[#226254] dark:text-[#7CD3BE]'
                          : 'border-[#DDD9CE] dark:border-[#2D2D38] text-[#6B6760] dark:text-[#9494A0]'
                      }`}
                    >
                      {entry.enabled ? 'Активен' : 'Приостановлен'}
                    </button>

                    {!isEditingNote && !isConfirming && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => handleStartEditNote(entry)}
                        aria-label={`Редактировать заметку для ${entry.email}`}
                        title="Редактировать заметку"
                        className="p-1.5 rounded-md text-[#6B6760] hover:text-[#C85A32] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleDeleteConfirmed(entry.email)}
                          className="px-2 py-1 text-[11px] font-medium rounded-md bg-[#C43E2F] text-white hover:bg-[#A83326] cursor-pointer disabled:opacity-50"
                        >
                          Удалить
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEmail(null)}
                          className="px-2 py-1 text-[11px] rounded-md border border-[#DDD9CE] dark:border-[#2D2D38] cursor-pointer"
                        >
                          Отмена
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => {
                          handleCancelEditNote();
                          setConfirmDeleteEmail(entry.email);
                        }}
                        aria-label={`Удалить ${entry.email} из белого списка`}
                        className="p-1.5 rounded-md text-[#6B6760] hover:text-[#C43E2F] transition-colors cursor-pointer disabled:opacity-50"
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
      </div>
    </section>
  );
};
