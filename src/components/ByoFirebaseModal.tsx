import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import firestoreRulesRaw from '../../firestore.rules?raw';
import {
  clearCustomFirebaseConfig,
  loadCustomFirebaseConfig,
  parseFirebaseConfigInput,
  saveCustomFirebaseConfig,
  STROFA_FIRESTORE_RULES_VERSION,
} from '../utils/firebaseConfig';

interface ByoFirebaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  isCustomActive: boolean;
  hasDefaultConfig: boolean;
  activeProjectId: string;
  activeDatabaseId: string;
  onBeforeReloadSignOut?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

export const ByoFirebaseModal: React.FC<ByoFirebaseModalProps> = ({
  isOpen,
  onClose,
  isCustomActive,
  hasDefaultConfig,
  activeProjectId,
  activeDatabaseId,
  onBeforeReloadSignOut,
  onNotify,
}) => {
  const [rawInput, setRawInput] = useState('');
  const [databaseIdInput, setDatabaseIdInput] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [saving, setSaving] = useState(false);

  const isFileProtocol =
    typeof window !== 'undefined' && window.location?.protocol === 'file:';
  const currentHostOrigin =
    typeof window !== 'undefined' && !isFileProtocol ? window.location.origin : '';
  const currentHostname =
    typeof window !== 'undefined' && !isFileProtocol ? window.location.hostname : '';

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    setCopiedRules(false);
    setCopiedOrigin(false);
    const existing = loadCustomFirebaseConfig();
    if (existing) {
      const { firestoreDatabaseId, ...rest } = existing;
      setRawInput(JSON.stringify(rest, null, 2));
      setDatabaseIdInput(firestoreDatabaseId ?? '');
    } else {
      setRawInput('');
      setDatabaseIdInput('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const parsedPreview = useMemo(() => {
    if (!rawInput.trim()) return null;
    return parseFirebaseConfigInput(rawInput, databaseIdInput);
  }, [rawInput, databaseIdInput]);

  if (!isOpen) return null;

  const handleCopyRules = async () => {
    try {
      await navigator.clipboard.writeText(firestoreRulesRaw);
      setCopiedRules(true);
      onNotify?.('Содержимое firestore.rules скопировано в буфер обмена.');
      window.setTimeout(() => setCopiedRules(false), 2000);
    } catch {
      setSubmitError('Не удалось скопировать firestore.rules. Откройте файл в репозитории вручную.');
    }
  };

  const handleCopyDomain = async () => {
    if (!currentHostname) return;
    try {
      await navigator.clipboard.writeText(currentHostname);
      setCopiedOrigin(true);
      window.setTimeout(() => setCopiedOrigin(false), 2000);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isFileProtocol || saving) return;
    setSubmitError(null);

    const parsed = parseFirebaseConfigInput(rawInput, databaseIdInput);
    if (!parsed.ok) {
      setSubmitError(parsed.error);
      return;
    }

    setSaving(true);
    try {
      if (onBeforeReloadSignOut) {
        try {
          await onBeforeReloadSignOut();
        } catch {
          // Best effort sign-out before switching Firebase app instance
        }
      }
      const ok = saveCustomFirebaseConfig(parsed.config);
      if (!ok) {
        setSubmitError('Браузер не разрешил сохранить конфигурацию в localStorage.');
        setSaving(false);
        return;
      }
      window.location.reload();
    } catch {
      setSubmitError('Не удалось применить конфигурацию Firebase.');
      setSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (onBeforeReloadSignOut) {
        try {
          await onBeforeReloadSignOut();
        } catch {
          // Best effort sign-out before switching back
        }
      }
      clearCustomFirebaseConfig();
      window.location.reload();
    } catch {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byo-firebase-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl border border-[#DDD9CE] dark:border-[#2A2A34] bg-[#FAF9F6] dark:bg-[#131318] text-[#171717] dark:text-[#EDEDEA] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E5E2D8] dark:border-[#22222A] flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Database className="w-4 h-4 text-[#C85A32] shrink-0" />
              <h2 id="byo-firebase-title">Своя база Firebase (без форка)</h2>
            </div>
            <p className="text-xs text-[#5C5952] dark:text-[#9E9EA8]">
              Используйте «Строфу» с этого же адреса, но сохраняйте проекты в собственном проекте Firebase.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="p-1.5 rounded-lg text-[#6B6760] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <form onSubmit={(e) => void handleSave(e)} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Active connection badge */}
          <div className="p-3 rounded-xl border border-[#E2DFD5] dark:border-[#262630] bg-white dark:bg-[#18181F] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 min-w-0">
              <div className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6]">
                Сейчас активно:
              </div>
              <div className="font-semibold flex items-center gap-2 flex-wrap">
                {isCustomActive ? (
                  <span className="text-[#2E7D6B] dark:text-[#6AD0B8]">Своя база Firebase</span>
                ) : activeProjectId ? (
                  <span>База по умолчанию (хост)</span>
                ) : (
                  <span className="text-[#6B6760] dark:text-[#9A9AA6]">Локальный режим (без облака)</span>
                )}
                {activeProjectId && (
                  <span className="font-mono text-[11px] font-normal text-[#5C5952] dark:text-[#A4A4B0]">
                    {activeProjectId} · {activeDatabaseId}
                  </span>
                )}
              </div>
            </div>

            {isCustomActive && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleResetToDefault()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DDD9CE] dark:border-[#2E2E3A] text-[11px] font-medium hover:border-[#C85A32] hover:text-[#C85A32] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{hasDefaultConfig ? 'Вернуть по умолчанию' : 'Отключить свою базу'}</span>
              </button>
            )}
          </div>

          {isFileProtocol && (
            <div className="p-3 rounded-xl border border-[#D4A67A]/60 bg-[#FDF8F2] dark:bg-[#1F1711] text-xs text-[#8A4A1C] dark:text-[#F0B482] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                В локальной HTML-копии (<code className="font-mono">file://</code>) браузер блокирует Google-вход и изолирует хранилище. Откройте «Строфу» по адресу <code className="font-mono">https://</code> или <code className="font-mono">http://localhost</code>.
              </span>
            </div>
          )}

          {/* Setup Checklist */}
          <div className="p-3.5 rounded-xl border border-[#E2DFD5] dark:border-[#262630] bg-[#F4F2EC]/70 dark:bg-[#16161C] space-y-2.5 text-xs">
            <div className="font-semibold text-[#2E2C28] dark:text-[#E4E4EA] flex items-center justify-between gap-2 flex-wrap">
              <span>Что нужно сделать в своём Firebase Console</span>
              <span className="font-mono text-[10.5px] text-[#6B6760] dark:text-[#9A9AA6]">
                схема правил: {STROFA_FIRESTORE_RULES_VERSION}
              </span>
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-[11.5px] text-[#4A4741] dark:text-[#C4C4D0] leading-relaxed">
              <li>
                Создайте проект Firebase, включите <strong>Firestore Database</strong> и вход <strong>Google</strong> (при желании — <em>Anonymous</em> для гостей).
              </li>
              <li>
                Добавьте домен{' '}
                {currentHostname ? (
                  <button
                    type="button"
                    onClick={() => void handleCopyDomain()}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-[#101014] border border-[#DDD9CE] dark:border-[#2B2B34] font-mono text-[11px] hover:border-[#C85A32] cursor-pointer"
                    title="Скопировать домен"
                  >
                    <span>{currentHostname}</span>
                    {copiedOrigin ? (
                      <Check className="w-3 h-3 text-[#2E7D6B]" />
                    ) : (
                      <Copy className="w-3 h-3 text-[#6B6760]" />
                    )}
                  </button>
                ) : (
                  <code className="font-mono">этого сайта</code>
                )}{' '}
                в <em>Authentication → Settings → Authorized domains</em>
                {currentHostOrigin ? (
                  <span className="text-[#6B6760] dark:text-[#9A9AA6]">
                    {' '}(при ограничении ключа по HTTP referrer добавьте также <code className="font-mono">https://&lt;projectId&gt;.firebaseapp.com/*</code>)
                  </span>
                ) : null}.
              </li>
              <li className="space-y-1">
                <span>
                  Опубликуйте свежий <strong>firestore.rules</strong> и создайте документ <code className="font-mono">admins/&lt;ваш-UID&gt;</code> с полем <code className="font-mono">active: true</code> (см. <code className="font-mono">SELF_HOST_FIREBASE.md</code>).
                </span>
                <div>
                  <button
                    type="button"
                    onClick={() => void handleCopyRules()}
                    className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#D4CFC2] dark:border-[#2E2E3A] bg-white dark:bg-[#111116] text-[11px] font-medium hover:border-[#C85A32] transition-colors cursor-pointer"
                  >
                    {copiedRules ? (
                      <Check className="w-3.5 h-3.5 text-[#2E7D6B]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#C85A32]" />
                    )}
                    <span>{copiedRules ? 'Скопировано firestore.rules' : 'Скопировать firestore.rules'}</span>
                  </button>
                </div>
              </li>
            </ol>
          </div>

          {/* Public config paste field */}
          <div className="space-y-1.5">
            <label htmlFor="byo-firebase-config-input" className="block text-xs font-semibold">
              Публичный объект <code className="font-mono">firebaseConfig</code> (JSON или блок из Config)
            </label>
            <textarea
              id="byo-firebase-config-input"
              rows={7}
              disabled={isFileProtocol || saving}
              value={rawInput}
              onChange={(e) => {
                setRawInput(e.target.value);
                setSubmitError(null);
              }}
              placeholder={`const firebaseConfig = {\n  apiKey: "AIzaSy...",\n  authDomain: "my-project.firebaseapp.com",\n  projectId: "my-project",\n  appId: "1:123456:web:abcdef"\n};`}
              className="w-full rounded-xl border border-[#D4CFC2] dark:border-[#2D2D38] bg-white dark:bg-[#0F0F14] px-3 py-2.5 font-mono text-[11.5px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#C85A32]/40 disabled:opacity-50"
            />
          </div>

          {/* Optional named database ID */}
          <div className="space-y-1">
            <label htmlFor="byo-firebase-db-id" className="block text-xs font-medium">
              Имя базы Firestore <span className="text-[#6B6760] dark:text-[#9A9AA6] font-normal">(необязательно, по умолчанию <code className="font-mono">(default)</code>)</span>
            </label>
            <input
              id="byo-firebase-db-id"
              type="text"
              disabled={isFileProtocol || saving}
              value={databaseIdInput}
              onChange={(e) => {
                setDatabaseIdInput(e.target.value);
                setSubmitError(null);
              }}
              placeholder="(default)"
              className="w-full h-9 px-3 rounded-lg border border-[#D4CFC2] dark:border-[#2D2D38] bg-white dark:bg-[#0F0F14] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#C85A32]/40 disabled:opacity-50"
            />
          </div>

          {/* Live parse preview or error */}
          {parsedPreview && parsedPreview.ok && (
            <div className="p-3 rounded-xl border border-[#2E7D6B]/35 bg-[#2E7D6B]/8 text-[11.5px] text-[#1D5C4E] dark:text-[#7CD3BE] space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Конфигурация распознана</span>
              </div>
              <div className="font-mono text-[11px] flex flex-wrap gap-x-4 gap-y-0.5">
                <span>projectId: <strong>{parsedPreview.config.projectId}</strong></span>
                <span>authDomain: <strong>{parsedPreview.config.authDomain}</strong></span>
                <span>db: <strong>{parsedPreview.config.firestoreDatabaseId || '(default)'}</strong></span>
              </div>
            </div>
          )}

          {(submitError || (parsedPreview && !parsedPreview.ok)) && (
            <div className="p-3 rounded-xl border border-[#C43E2F]/40 bg-[#C43E2F]/10 text-[11.5px] text-[#9E2A1E] dark:text-[#F49A8E] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError || (parsedPreview && !parsedPreview.ok ? parsedPreview.error : '')}</span>
            </div>
          )}

          {/* Security notice */}
          <div className="flex items-start gap-2 text-[11px] text-[#5C5952] dark:text-[#9A9AA8] leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#2E7D6B] shrink-0 mt-0.5" />
            <span>
              <code className="font-mono">firebaseConfig</code> — это <strong>публичные</strong> идентификаторы веб-приложения, а не секретные ключи; доступ к данным защищают ваши <code className="font-mono">firestore.rules</code>. Настройка хранится <strong>только в этом браузере</strong> (<code className="font-mono">localStorage</code>), никогда не передаётся на сервер и не читается из URL-ссылок. Серверный ИИ-прокси работает только со штатной базой хоста.
            </span>
          </div>

          {/* Actions */}
          <div className="pt-2 border-t border-[#E5E2D8] dark:border-[#22222A] flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-[#DDD9CE] dark:border-[#2E2E38] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={isFileProtocol || saving || !parsedPreview?.ok}
              className="px-4 py-2 rounded-lg bg-[#C85A32] hover:bg-[#B24B26] disabled:opacity-45 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              {saving ? 'Применение…' : 'Сохранить и перезагрузить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
