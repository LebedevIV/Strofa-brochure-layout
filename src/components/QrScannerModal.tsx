import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Upload, X } from 'lucide-react';
import { decodeQrFromCanvas } from '../utils/qrInviteScanner';

export interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (rawText: string) => void;
  onRequestFileUpload: () => void;
}

const SCAN_INTERVAL_MS = 220;
const MAX_VIDEO_FRAME_WIDTH = 640;

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  onClose,
  onDetected,
  onRequestFileUpload,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const closedRef = useRef(false);

  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    closedRef.current = false;
    busyRef.current = false;
    setStatus('starting');
    setErrorMessage(null);

    const start = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMessage(
          'Этот браузер не поддерживает живой доступ к камере. Вы можете загрузить фото или скриншот QR-кода.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (closedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        if (closedRef.current) {
          stopCamera();
          return;
        }
        setStatus('scanning');

        timerRef.current = window.setInterval(async () => {
          if (closedRef.current || busyRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (!v || !c || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
            return;
          }
          busyRef.current = true;
          try {
            const scale = Math.min(1, MAX_VIDEO_FRAME_WIDTH / v.videoWidth);
            const w = Math.max(1, Math.round(v.videoWidth * scale));
            const h = Math.max(1, Math.round(v.videoHeight * scale));
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (!ctx) return;
            ctx.drawImage(v, 0, 0, w, h);
            const decoded = await decodeQrFromCanvas(c, ctx);
            if (decoded && !closedRef.current) {
              closedRef.current = true;
              stopCamera();
              onDetected(decoded);
            }
          } catch {
            // Keep scanning on transient frame errors
          } finally {
            busyRef.current = false;
          }
        }, SCAN_INTERVAL_MS);
      } catch (err) {
        if (closedRef.current) return;
        const name = err instanceof DOMException ? err.name : '';
        setStatus('error');
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMessage(
            'Доступ к камере запрещён в браузере. Разрешите камеру для этого сайта или загрузите фото QR-кода.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMessage('Камера не найдена. Вы можете загрузить изображение или скриншот QR-кода.');
        } else {
          setErrorMessage('Не удалось запустить камеру. Попробуйте загрузить фото QR-кода.');
        }
      }
    };

    void start();

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closedRef.current = true;
        stopCamera();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);

    return () => {
      closedRef.current = true;
      document.removeEventListener('keydown', handleKey);
      stopCamera();
    };
  }, [open, onClose, onDetected, stopCamera]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Сканирование QR-кода камерой"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#DDD9CE] dark:border-[#2A2A34] bg-[#FAF9F6] dark:bg-[#131317] shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E6E3DA] dark:border-[#23232B] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#171717] dark:text-[#F4F4F2]">
            <Camera className="w-4 h-4 text-[#C85A32]" />
            <span>Сканировать QR-код</span>
          </div>
          <button
            type="button"
            onClick={() => {
              closedRef.current = true;
              stopCamera();
              onClose();
            }}
            aria-label="Закрыть сканер"
            className="p-1.5 rounded-lg text-[#6B6760] hover:text-[#171717] dark:text-[#9696A2] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {status !== 'error' ? (
            <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-cover"
              />
              {/* Simple framing guide */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-56 h-56 max-w-[72%] max-h-[72%] rounded-2xl border-2 border-white/85 shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
              </div>
              {status === 'starting' && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs text-white/90">
                  Включение камеры…
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-[#C43E2F]/35 bg-[#C43E2F]/10 p-4 text-xs text-[#9E2E22] dark:text-[#F49A8E] leading-relaxed">
              {errorMessage}
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

          <p className="text-[11px] text-[#5C5952] dark:text-[#9E9EA8] leading-snug text-center">
            Наведите камеру на QR-код приглашения. После распознавания ссылка подставится в форму — автоперехода не будет.
          </p>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                closedRef.current = true;
                stopCamera();
                onClose();
                onRequestFileUpload();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:border-[#C85A32] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Загрузить фото</span>
            </button>
            <button
              type="button"
              onClick={() => {
                closedRef.current = true;
                stopCamera();
                onClose();
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#23232A] dark:bg-white/10 text-white hover:opacity-90 transition-opacity cursor-pointer"
            >
              Отмена
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
