import React, { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';

interface ToastNoticeProps {
  message: string;
  isError: boolean;
  onClose: () => void;
  positionClassName?: string;
  actionLabel?: string;
  onAction?: () => void;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const ToastNotice: React.FC<ToastNoticeProps> = ({
  message,
  isError,
  onClose,
  positionClassName = 'bottom-5',
  actionLabel,
  onAction,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [message]);

  const handleCopy = async () => {
    const ok = await copyTextSafe(message);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  if (!isError) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`fixed ${positionClassName} left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] px-4 py-2 rounded-lg bg-[#171717] dark:bg-[#23232C] text-white text-xs shadow-lg border border-white/10 select-text flex items-center gap-3`}
      >
        <span className="min-w-0">{message}</span>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="shrink-0 font-semibold text-[#F59C7A] hover:text-[#FFB89C] underline underline-offset-2 cursor-pointer whitespace-nowrap"
          >
            {actionLabel}
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`fixed ${positionClassName} left-1/2 -translate-x-1/2 z-50 w-[min(42rem,calc(100vw-1.5rem))] px-3.5 py-2.5 rounded-xl bg-[#2B1412] dark:bg-[#2B1614] text-[#FCECE9] text-xs shadow-xl border border-[#D96B5C]/45 flex flex-col sm:flex-row sm:items-start gap-2.5`}
    >
      <div className="flex-1 min-w-0 leading-relaxed break-words select-text font-normal">
        {message}
      </div>
      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-white/20 bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
          aria-label="Скопировать текст ошибки"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#7CD3BE]" />
              <span>Скопировано</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Копировать</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md border border-white/15 hover:bg-white/15 text-white/80 hover:text-white transition-colors cursor-pointer"
          aria-label="Закрыть уведомление"
          title="Закрыть"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
