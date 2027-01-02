import { parseInviteFromUserInput } from './collabRoles';

export const MAX_QR_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_QR_DECODE_SIDE_PX = 1600;
export const MAX_QR_PAYLOAD_LENGTH = 1024;

const SAFE_PROJECT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_INVITE_KEY_RE = /^[a-zA-Z0-9_-]{4,64}$/;

export type ParsedQrInviteResult =
  | { ok: true; projectId: string; key: string }
  | { ok: false; error: string };

/**
 * Strictly validates text decoded from a QR code as a Strofa invite payload.
 * Never navigates to arbitrary URLs to prevent QR phishing redirects.
 */
export function parseScannedQrInvite(rawText: string): ParsedQrInviteResult {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'QR-код пустой.' };
  }
  if (trimmed.length > MAX_QR_PAYLOAD_LENGTH) {
    return { ok: false, error: 'Содержимое QR-кода слишком длинное и не похоже на приглашение «Строфы».' };
  }
  const parsed = parseInviteFromUserInput(trimmed);
  if (!parsed || !parsed.projectId || !parsed.key) {
    return {
      ok: false,
      error: 'Этот QR-код не содержит ссылку-приглашение #join для «Строфы».',
    };
  }
  const projectId = parsed.projectId.trim();
  const key = parsed.key.trim();
  if (!SAFE_PROJECT_ID_RE.test(projectId) || !SAFE_INVITE_KEY_RE.test(key)) {
    return {
      ok: false,
      error: 'QR-код содержит недопустимые символы в ID проекта или ключе приглашения.',
    };
  }
  return { ok: true, projectId, key };
}

export function isLiveCameraSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (window.location?.protocol === 'file:') return false;
  return typeof navigator.mediaDevices?.getUserMedia === 'function';
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

function getNativeBarcodeDetector(): BarcodeDetectorLike | null {
  if (typeof window === 'undefined') return null;
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (typeof ctor !== 'function') return null;
  try {
    return new ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

let cachedJsQrPromise: Promise<typeof import('jsqr')['default']> | null = null;

async function loadJsQr(): Promise<typeof import('jsqr')['default']> {
  if (!cachedJsQrPromise) {
    cachedJsQrPromise = import('jsqr').then((m) => m.default || (m as unknown as typeof m.default));
  }
  return cachedJsQrPromise;
}

/**
 * Decodes a QR code from an RGBA ImageData buffer using lazy-loaded jsQR.
 */
export async function decodeQrFromImageData(imageData: ImageData): Promise<string | null> {
  const jsQR = await loadJsQr();
  const result = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data ? result.data : null;
}

/**
 * Attempts fast native BarcodeDetector on a canvas/video frame, falling back to lazy jsQR.
 */
export async function decodeQrFromCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D
): Promise<string | null> {
  const detector = getNativeBarcodeDetector();
  if (detector) {
    try {
      const codes = await detector.detect(canvas);
      const raw = codes.find((c) => typeof c.rawValue === 'string' && c.rawValue.trim())?.rawValue;
      if (raw) return raw;
    } catch {
      // Fall through to jsQR
    }
  }
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return decodeQrFromImageData(imageData);
}

function computeScaledDimensions(
  width: number,
  height: number,
  maxSide: number
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const largest = Math.max(width, height);
  if (largest <= maxSide) return { width: Math.round(width), height: Math.round(height) };
  const ratio = maxSide / largest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/**
 * Decodes a QR code from a user-selected image file (PNG/JPG/WEBP/etc.) completely locally.
 * Downscales large phone photos to <= 1600px and tries a second center-crop pass if needed.
 */
export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Выберите изображение (PNG, JPG или WEBP) с QR-кодом.');
  }
  if (file.size > MAX_QR_IMAGE_BYTES) {
    throw new Error('Файл изображения слишком большой (максимум 15 МБ).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Браузер не поддерживает обработку изображения на canvas.');
    }

    // Pass 1: full image scaled down
    const scaled = computeScaledDimensions(img.naturalWidth, img.naturalHeight, MAX_QR_DECODE_SIDE_PX);
    canvas.width = scaled.width;
    canvas.height = scaled.height;
    ctx.drawImage(img, 0, 0, scaled.width, scaled.height);
    const fullMatch = await decodeQrFromCanvas(canvas, ctx);
    if (fullMatch) return fullMatch;

    // Pass 2: center crop (helpful when a QR sits in the middle of a wide phone photo)
    const cropSize = Math.min(img.naturalWidth, img.naturalHeight) * 0.72;
    if (cropSize >= 120) {
      const sx = (img.naturalWidth - cropSize) / 2;
      const sy = (img.naturalHeight - cropSize) / 2;
      const target = Math.min(900, Math.round(cropSize));
      canvas.width = target;
      canvas.height = target;
      ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, target, target);
      const cropMatch = await decodeQrFromCanvas(canvas, ctx);
      if (cropMatch) return cropMatch;
    }

    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
