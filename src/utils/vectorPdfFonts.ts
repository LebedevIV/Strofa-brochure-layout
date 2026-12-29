import type { jsPDF } from 'jspdf';
import { CHAPBOOK_FONTS } from '../types/chapbook';

export interface VectorFontBundle {
  serifRegular: string;
  serifItalic: string;
  serifBold: string;
  sansRegular: string;
  sansBold: string;
}

let cachedFontBundle: VectorFontBundle | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function fetchFontBase64(url: string): Promise<string> {
  if (url.startsWith('data:')) {
    const idx = url.indexOf(',');
    if (idx >= 0) return url.slice(idx + 1);
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Не удалось загрузить шрифт для векторного PDF (${res.status}).`);
  }
  const buf = await res.arrayBuffer();
  return arrayBufferToBase64(buf);
}

interface VectorFontUrlMap {
  serifRegularUrl: string;
  serifItalicUrl: string;
  serifBoldUrl: string;
  sansRegularUrl: string;
  sansBoldUrl: string;
}

let cachedFontUrls: VectorFontUrlMap | null = null;
let browserFontsRegistered = false;

async function loadVectorFontUrls(): Promise<VectorFontUrlMap> {
  if (cachedFontUrls) return cachedFontUrls;
  const [
    { default: serifRegularUrl },
    { default: serifItalicUrl },
    { default: serifBoldUrl },
    { default: sansRegularUrl },
    { default: sansBoldUrl },
  ] = await Promise.all([
    import('../assets/fonts/LiberationSerif-Regular.ttf?url'),
    import('../assets/fonts/LiberationSerif-Italic.ttf?url'),
    import('../assets/fonts/LiberationSerif-Bold.ttf?url'),
    import('../assets/fonts/LiberationSans-Regular.ttf?url'),
    import('../assets/fonts/LiberationSans-Bold.ttf?url'),
  ]);
  cachedFontUrls = {
    serifRegularUrl,
    serifItalicUrl,
    serifBoldUrl,
    sansRegularUrl,
    sansBoldUrl,
  };
  return cachedFontUrls;
}

/**
 * Registers the already-bundled Cyrillic Liberation Serif & Sans TTF fonts via FontFace API
 * so the standalone HTML copy renders authentic book typography offline on phones with 0 extra bytes.
 */
export async function registerOfflineBrowserFonts(): Promise<void> {
  if (browserFontsRegistered) return;
  if (typeof window === 'undefined' || typeof FontFace === 'undefined' || !document.fonts) {
    return;
  }
  browserFontsRegistered = true;
  try {
    const urls = await loadVectorFontUrls();
    const specs: Array<{ family: string; url: string; descriptors: FontFaceDescriptors }> = [
      { family: 'StrofaSerif', url: urls.serifRegularUrl, descriptors: { weight: '400', style: 'normal' } },
      { family: 'StrofaSerif', url: urls.serifItalicUrl, descriptors: { weight: '400', style: 'italic' } },
      { family: 'StrofaSerif', url: urls.serifBoldUrl, descriptors: { weight: '700', style: 'normal' } },
      { family: 'StrofaSans', url: urls.sansRegularUrl, descriptors: { weight: '400', style: 'normal' } },
      { family: 'StrofaSans', url: urls.sansBoldUrl, descriptors: { weight: '700', style: 'normal' } },
    ];
    await Promise.allSettled(
      specs.map(async (spec) => {
        const face = new FontFace(spec.family, `url("${spec.url}")`, spec.descriptors);
        const loaded = await face.load();
        document.fonts.add(loaded);
      })
    );
  } catch {
    // Non-fatal: system serif/sans fallback remains active
  }
}

/**
 * Loads the embedded Cyrillic TTF font set once and caches it in memory.
 * Works both in normal web builds (Vite asset URLs) and offline standalone HTML (inlined data URIs).
 */
export async function loadVectorPdfFonts(
  preloaded?: VectorFontBundle
): Promise<VectorFontBundle> {
  if (preloaded) return preloaded;
  if (cachedFontBundle) return cachedFontBundle;

  const {
    serifRegularUrl,
    serifItalicUrl,
    serifBoldUrl,
    sansRegularUrl,
    sansBoldUrl,
  } = await loadVectorFontUrls();

  const [serifRegular, serifItalic, serifBold, sansRegular, sansBold] = await Promise.all([
    fetchFontBase64(serifRegularUrl),
    fetchFontBase64(serifItalicUrl),
    fetchFontBase64(serifBoldUrl),
    fetchFontBase64(sansRegularUrl),
    fetchFontBase64(sansBoldUrl),
  ]);

  cachedFontBundle = {
    serifRegular,
    serifItalic,
    serifBold,
    sansRegular,
    sansBold,
  };
  return cachedFontBundle;
}

export function registerVectorFontsInDoc(doc: jsPDF, fonts: VectorFontBundle): void {
  doc.addFileToVFS('LiberationSerif-Regular.ttf', fonts.serifRegular);
  doc.addFont('LiberationSerif-Regular.ttf', 'BookSerif', 'normal');

  doc.addFileToVFS('LiberationSerif-Italic.ttf', fonts.serifItalic);
  doc.addFont('LiberationSerif-Italic.ttf', 'BookSerif', 'italic');

  doc.addFileToVFS('LiberationSerif-Bold.ttf', fonts.serifBold);
  doc.addFont('LiberationSerif-Bold.ttf', 'BookSerif', 'bold');

  doc.addFileToVFS('LiberationSans-Regular.ttf', fonts.sansRegular);
  doc.addFont('LiberationSans-Regular.ttf', 'BookSans', 'normal');

  doc.addFileToVFS('LiberationSans-Bold.ttf', fonts.sansBold);
  doc.addFont('LiberationSans-Bold.ttf', 'BookSans', 'bold');
}

export function resolveVectorPdfFontName(fontFamily: string): {
  pdfFont: 'BookSerif' | 'BookSans';
  preferItalicBody: boolean;
} {
  const meta = CHAPBOOK_FONTS.find((f) => f.id === fontFamily);
  if (meta) {
    if (meta.category === 'Гротеск' || meta.category === 'Моноширинный') {
      return { pdfFont: 'BookSans', preferItalicBody: false };
    }
    if (meta.category === 'Рукописный') {
      return { pdfFont: 'BookSerif', preferItalicBody: true };
    }
    return { pdfFont: 'BookSerif', preferItalicBody: false };
  }
  if (fontFamily === 'Manrope' || fontFamily === 'JetBrains Mono') {
    return { pdfFont: 'BookSans', preferItalicBody: false };
  }
  if (fontFamily === 'Caveat' || fontFamily === 'Marck Script' || fontFamily === 'Bad Script') {
    return { pdfFont: 'BookSerif', preferItalicBody: true };
  }
  return { pdfFont: 'BookSerif', preferItalicBody: false };
}
