import { CHAPBOOK_FONTS, type ChapbookProject } from '../types/chapbook';

export const EXTENDED_FONTS_LINK_ID = 'strofa-extended-google-fonts';

/**
 * Verified HTTP-200 Google Fonts CSS2 stylesheet covering the 37 extended Cyrillic
 * literary, display, handwritten, sans, and monospace fonts.
 * Core 11 fonts stay eagerly loaded in index.html so startup remains lightweight.
 */
export const EXTENDED_GOOGLE_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Alegreya:ital,wght@0,400;0,600;1,400&family=Alice&family=Amatic+SC:wght@400;700&family=Bitter:ital,wght@0,400;0,600;1,400&family=Comforter&family=Cormorant+Infant:ital,wght@0,400;0,600;1,400&family=El+Messiri:wght@400;600&family=Forum&family=Golos+Text:wght@400;500;600&family=IBM+Plex+Mono:ital,wght@0,400;0,600;1,400&family=Inter:wght@400;500;600;700&family=Kelly+Slab&family=Kurale&family=Ledger&family=Lobster&family=Merriweather:ital,wght@0,400;0,700;1,400&family=Montserrat:wght@400;500;600&family=Neucha&family=Old+Standard+TT:ital,wght@0,400;0,700;1,400&family=Oranienbaum&family=Oswald:wght@400;500;600&family=PT+Mono&family=PT+Sans:ital,wght@0,400;0,700;1,400&family=Pacifico&family=Pangolin&family=Philosopher:ital,wght@0,400;0,700;1,400&family=Poiret+One&family=Prata&family=Roboto+Mono:wght@400;600&family=Rubik:wght@400;500;600&family=Shantell+Sans:ital,wght@0,400;0,600;1,400&family=Source+Code+Pro:wght@400;600&family=Source+Sans+3:ital,wght@0,400;0,600;1,400&family=Spectral:ital,wght@0,400;0,600;1,400&family=Tenor+Sans&family=Vollkorn:ital,wght@0,400;0,600;1,400&family=Yeseva+One&display=swap';

const CORE_FONT_IDS = new Set(
  CHAPBOOK_FONTS.filter((font) => font.isCore).map((font) => font.id)
);

const KNOWN_EXTENDED_FONT_IDS = new Set(
  CHAPBOOK_FONTS.filter((font) => !font.isCore).map((font) => font.id)
);

export function isExtendedFont(fontId: string | undefined): boolean {
  if (!fontId) return false;
  if (KNOWN_EXTENDED_FONT_IDS.has(fontId)) return true;
  return !CORE_FONT_IDS.has(fontId);
}

export function projectUsesExtendedFonts(project: Pick<ChapbookProject, 'settings' | 'pages'>): boolean {
  if (KNOWN_EXTENDED_FONT_IDS.has(project.settings.defaultFont)) return true;
  if (project.settings.headingFont && KNOWN_EXTENDED_FONT_IDS.has(project.settings.headingFont)) {
    return true;
  }
  for (const page of project.pages) {
    const ff = page.style?.fontFamily;
    if (ff && KNOWN_EXTENDED_FONT_IDS.has(ff)) return true;
  }
  return false;
}

export function ensureExtendedFontsLoaded(): boolean {
  if (typeof document === 'undefined' || !document.head) return false;
  if (document.getElementById(EXTENDED_FONTS_LINK_ID)) return true;
  const link = document.createElement('link');
  link.id = EXTENDED_FONTS_LINK_ID;
  link.rel = 'stylesheet';
  link.href = EXTENDED_GOOGLE_FONTS_URL;
  document.head.appendChild(link);
  return true;
}

export function ensureFontsForProject(
  project: Pick<ChapbookProject, 'settings' | 'pages'> | null | undefined
): boolean {
  if (!project) return false;
  if (!projectUsesExtendedFonts(project)) return false;
  return ensureExtendedFontsLoaded();
}
