import type { jsPDF } from 'jspdf';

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

/**
 * Loads the embedded Cyrillic TTF font set once and caches it in memory.
 * Works both in normal web builds (Vite asset URLs) and offline standalone HTML (inlined data URIs).
 */
export async function loadVectorPdfFonts(
  preloaded?: VectorFontBundle
): Promise<VectorFontBundle> {
  if (preloaded) return preloaded;
  if (cachedFontBundle) return cachedFontBundle;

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
  if (fontFamily === 'Manrope' || fontFamily === 'JetBrains Mono') {
    return { pdfFont: 'BookSans', preferItalicBody: false };
  }
  if (fontFamily === 'Caveat' || fontFamily === 'Marck Script' || fontFamily === 'Bad Script') {
    return { pdfFont: 'BookSerif', preferItalicBody: true };
  }
  return { pdfFont: 'BookSerif', preferItalicBody: false };
}
