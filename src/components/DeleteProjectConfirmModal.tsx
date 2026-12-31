import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';
import {
  doesDeleteConfirmationMatch,
  getDeleteConfirmationSpec,
} from '../utils/deleteConfirm';

export interface DeleteProjectTarget {
  id: string;
  title: string;
  formatName: string;
  sheetCount: number;
  isAdminView?: boolean;
  ownerName?: string;
}

interface DeleteProjectConfirmModalProps {
  target: DeleteProjectTarget | null;
  onCancel: () => void;
  onConfirmDelete: (projectId: string) => Promise<void>;
}

export const DeleteProjectConfirmModal: React.FC<DeleteProjectConfirmModalProps> = ({
  target,
  onCancel,
  onConfirmDelete,
}) => {
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!target) return;
    setTyped('');
    setDeleting(false);
    setErrorMsg(null);
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, deleting, onCancel]);

  if (!target) return null;

  const spec = getDeleteConfirmationSpec(target.title, Boolean(target.isAdminView));
  const isMatched = doesDeleteConfirmationMatch(typed, spec);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMatched || deleting) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await onConfirmDelete(target.id);
      onCancel();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Не удалось удалить проект из облака. Попробуйте ещё раз.'
      );
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-project-modal-title"
      onClick={() => {
        if (!deleting) onCancel();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[#DDD9CE] dark:border-[#2A2A34] bg-[#FAF9F6] dark:bg-[#141419] text-[#171717] dark:text-[#EDEDEA] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#E5E2D8] dark:border-[#22222B] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#C43E2F]/12 text-[#C43E2F] dark:text-[#F07A6C] flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="delete-project-modal-title"
                className="font-editorial text-lg font-semibold leading-tight"
              >
                Удалить проект навсегда?
              </h2>
              <p className="text-xs text-[#6B6760] dark:text-[#9A9AA6] mt-0.5 truncate">
                {target.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            aria-label="Закрыть окно подтверждения"
            className="p-1.5 rounded-lg text-[#6B6760] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs leading-relaxed">
          <div className="p-3 rounded-xl border border-[#C43E2F]/30 bg-[#C43E2F]/6 space-y-1.5">
            <div className="font-medium text-[#8C2B20] dark:text-[#F5ABA2]">
              Это действие нельзя отменить. Из облака будут безвозвратно удалены:
            </div>
            <ul className="list-disc pl-4 space-y-0.5 text-[#5C5952] dark:text-[#C2C2CC]">
              <li>
                сборник «{target.title}» ({target.formatName} · {target.sheetCount} лист.,{' '}
                {target.sheetCount * 4} стр.)
              </li>
              <li>все страницы, настройки, участники, приглашения и сообщения чата</li>
              <li>все опубликованные публичные снимки (#view)</li>
            </ul>
            {target.isAdminView && (
              <div className="pt-1 text-[#8A4A1C] dark:text-[#F0B482] font-medium">
                Режим администратора: это чужой проект
                {target.ownerName ? ` (владелец: ${target.ownerName})` : ''}. Он исчезнет и у
                владельца.
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="delete-project-confirm-input"
              className="block text-xs text-[#4A4741] dark:text-[#C8C8D2]"
            >
              {spec.requiresProjectTitle ? (
                <>
                  Чтобы подтвердить удаление чужого проекта, введите его название:{' '}
                  <strong className="font-semibold text-[#171717] dark:text-white select-all">
                    {spec.requiredText}
                  </strong>
                </>
              ) : (
                <>
                  Чтобы подтвердить удаление, введите слово{' '}
                  <strong className="font-mono-tabular font-semibold text-[#171717] dark:text-white select-all">
                    {spec.requiredText}
                  </strong>
                </>
              )}
            </label>
            <input
              ref={inputRef}
              id="delete-project-confirm-input"
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={deleting}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize={spec.requiresProjectTitle ? 'sentences' : 'characters'}
              spellCheck={false}
              placeholder={spec.requiredText}
              className="w-full px-3 py-2 rounded-lg border border-[#D4CFC3] dark:border-[#32323D] bg-white dark:bg-[#0E0E12] text-sm text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:ring-2 focus:ring-[#C43E2F]/40 focus:border-[#C43E2F]"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-2.5 rounded-lg border border-[#C43E2F]/40 bg-[#C43E2F]/10 text-[#9B2C20] dark:text-[#F6B2AA] break-words"
            >
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#E5E2D8] dark:border-[#22222B] bg-[#F3F1EB] dark:bg-[#111116] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2E2E38] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-50"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={!isMatched || deleting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#C43E2F] text-white hover:bg-[#AA3225] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {deleting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Удаление…</span>
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                <span>Удалить навсегда</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
