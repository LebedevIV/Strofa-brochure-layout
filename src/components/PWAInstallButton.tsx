import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PWAInstallButtonProps {
  size?: 'sm' | 'md';
  compactLabelOnMobile?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  size = 'sm',
  compactLabelOnMobile = true,
}) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const isLocalFileMode =
    typeof window !== 'undefined' && window.location.protocol === 'file:';

  useEffect(() => {
    if (typeof window === 'undefined' || isLocalFileMode) return;

    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    const isAppleMobile = /iphone|ipad|ipod/.test(ua);
    setIsIOS(isAppleMobile);

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [isLocalFileMode]);

  if (isLocalFileMode || isInstalled) return null;

  const paddingClass =
    size === 'sm' ? 'px-2 sm:px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs sm:text-sm';

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
    }
    setDeferredPrompt(null);
  };

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={() => void handleInstall()}
        aria-label="Установить «Строфу» как приложение"
        title="Установить «Строфу» на устройство для быстрого офлайн-запуска"
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#C85A32]/50 bg-[#C85A32]/10 text-[#A63F1E] dark:text-[#F49A74] hover:bg-[#C85A32]/20 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${paddingClass}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={compactLabelOnMobile ? 'hidden md:inline' : ''}>Установить</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Добавить «Строфу» на экран Домой на iPhone или iPad"
          title="Добавить на экран «Домой» (Safari)"
          className={`inline-flex items-center gap-1.5 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${paddingClass}`}
        >
          <Download className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
          <span className={compactLabelOnMobile ? 'hidden sm:inline' : ''}>На экран</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Установка на iPhone или iPad"
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-sm rounded-xl border border-[#DDD9CE] dark:border-[#2A2A34] bg-[#FAF9F6] dark:bg-[#141419] p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-editorial text-lg font-semibold text-[#171717] dark:text-[#F4F4F2]">
                  Установка на iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Закрыть подсказку"
                  className="p-1 rounded-md text-[#6B6760] hover:text-[#171717] dark:text-[#9A9AA6] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-xs text-[#3D3A34] dark:text-[#CFCFD8] leading-relaxed list-decimal list-inside">
                <li>
                  Откройте эту страницу в <strong>Safari</strong>.
                </li>
                <li>
                  Нажмите кнопку <Share className="inline w-3.5 h-3.5 -mt-0.5 text-[#C85A32]" />{' '}
                  <strong>«Поделиться»</strong> внизу экрана.
                </li>
                <li>
                  Выберите пункт <strong>«На экран „Домой“»</strong> и нажмите «Добавить».
                </li>
              </ol>
              <p className="text-[11px] text-[#6B6760] dark:text-[#9696A2]">
                После этого «Строфа» будет запускаться на весь экран и работать без интернета (в отличие от локального HTML в QuickLook).
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-[#C85A32] hover:bg-[#B24B26] py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Понятно
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
