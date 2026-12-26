import type { ChapbookProject } from '../types/chapbook';

export interface StandaloneEmbeddedState {
  project: ChapbookProject;
  isDark: boolean;
  exportedAtIso: string;
}

declare global {
  interface Window {
    __STROFA_STANDALONE__?: boolean;
    __STROFA_EMBEDDED_STATE__?: StandaloneEmbeddedState;
  }
}

/**
 * Escapes JSON payload so it can be safely embedded inside an inline <script> tag
 * without risk of premature </script> termination or HTML comment parsing.
 */
export function serializeForInlineScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Built via concatenation so the literal marker strings never match themselves inside minified JS
const STATE_START = '<!--' + 'STROFA_STATE_START' + '-->';
const STATE_END = '<!--' + 'STROFA_STATE_END' + '-->';
const BUNDLE_OPEN_TAG = '<script ' + 'data-strofa-' + 'standalone-bundle="true">';
const STYLE_ATTR = 'data-strofa-' + 'standalone-css="true"';

/**
 * Pure deterministic helper that injects (or replaces) the embedded project state,
 * theme class, and document title ONLY in the HTML shell before the JS bundle tag,
 * guaranteeing the minified JS bundle itself is never mutated.
 */
export function injectProjectIntoStandaloneHtml(
  templateHtml: string,
  options: {
    project?: ChapbookProject;
    isDark: boolean;
    exportedAtIso?: string;
  }
): string {
  const bundleIdx = templateHtml.indexOf(BUNDLE_OPEN_TAG);
  let headAndShell = bundleIdx >= 0 ? templateHtml.slice(0, bundleIdx) : templateHtml;
  const bundleAndTail = bundleIdx >= 0 ? templateHtml.slice(bundleIdx) : '';

  // 1. Sync root <html lang="ru" class="..."> theme attribute (shell only)
  const htmlClass = options.isDark ? 'dark' : '';
  if (/<html\b[^>]*>/i.test(headAndShell)) {
    headAndShell = headAndShell.replace(
      /<html\b[^>]*>/i,
      `<html lang="ru"${htmlClass ? ` class="${htmlClass}"` : ''}>`
    );
  }

  // 2. Sync <title> with chapbook title when project is embedded (shell only)
  const titleText = options.project?.title?.trim()
    ? `Строфа — «${options.project.title.trim()}» (автономная версия)`
    : 'Строфа — Автономная студия вёрстки микрокнижек';
  if (/<title>[\s\S]*?<\/title>/i.test(headAndShell)) {
    headAndShell = headAndShell.replace(
      /<title>[\s\S]*?<\/title>/i,
      `<title>${escapeHtmlText(titleText)}</title>`
    );
  }

  // 3. Remove any previous embedded-state block cleanly via markers (shell only)
  const startMarkerIdx = headAndShell.indexOf(STATE_START);
  const endMarkerIdx = headAndShell.indexOf(STATE_END);
  if (startMarkerIdx >= 0 && endMarkerIdx > startMarkerIdx) {
    headAndShell =
      headAndShell.slice(0, startMarkerIdx) +
      headAndShell.slice(endMarkerIdx + STATE_END.length);
  }

  // 4. Inject fresh embedded state script right before the standalone app bundle
  if (options.project) {
    const cleanProject: ChapbookProject = {
      ...options.project,
      isCloud: false,
    };
    const payload: StandaloneEmbeddedState = {
      project: cleanProject,
      isDark: options.isDark,
      exportedAtIso: options.exportedAtIso || new Date().toISOString(),
    };
    const stateBlock = `${STATE_START}<script id="strofa-embedded-state">window.__STROFA_EMBEDDED_STATE__ = ${serializeForInlineScript(
      payload
    )};</script>${STATE_END}\n`;

    if (bundleIdx >= 0) {
      return `${headAndShell}${stateBlock}${bundleAndTail}`;
    }
    if (/<\/body>/i.test(headAndShell)) {
      return headAndShell.replace(/<\/body>/i, `${stateBlock}</body>`);
    }
    return `${headAndShell}${stateBlock}`;
  }

  return `${headAndShell}${bundleAndTail}`;
}

export function isRunningStandaloneHtml(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.__STROFA_STANDALONE__) || window.location.protocol === 'file:';
}

/**
 * Reconstructs a clean standalone HTML template directly from the current document
 * when the user is already running inside an exported standalone HTML file (self-export / quine).
 */
function captureSelfStandaloneTemplate(): string | null {
  if (typeof document === 'undefined') return null;
  const bundleScript = document.querySelector<HTMLScriptElement>(
    `script[${'data-strofa-' + 'standalone-bundle="true"'}]`
  );
  const styleTag = document.querySelector<HTMLStyleElement>(`style[${STYLE_ATTR}]`);
  if (!bundleScript || !styleTag) return null;

  const fontLinks = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
    .filter((el) => /^https?:\/\//i.test(el.href || ''))
    .map((el) => `<link rel="stylesheet" href="${escapeHtmlText(el.href)}" />`)
    .join('\n    ');

  const safeBundleJs = (bundleScript.textContent || '').replace(/<\/script/gi, '<\\/script');
  const safeCss = (styleTag.textContent || '').replace(/<\/style/gi, '<\\/style');

  return `<!doctype html>
<html lang="ru" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#101014" media="(prefers-color-scheme: dark)" />
    <meta name="theme-color" content="#FAF9F6" media="(prefers-color-scheme: light)" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <title>Строфа — Автономная студия вёрстки микрокнижек</title>
    <meta name="description" content="Полная автономная версия студии «Строфа» для вёрстки, спуска полос, 3D-просмотра, двусторонней печати A4 и экспорта поэтических микрокнижек." />
    <meta property="og:site_name" content="Строфа" />
    <meta property="og:title" content="Строфа — Вёрстка и печать микрокнижек со стихами" />
    <meta property="og:description" content="Полная автономная версия студии «Строфа» для вёрстки, спуска полос, 3D-просмотра, двусторонней печати A4 и экспорта поэтических микрокнижек." />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Строфа — Вёрстка и печать микрокнижек со стихами" />
    <meta name="twitter:description" content="Полная автономная версия студии «Строфа» для вёрстки, спуска полос, 3D-просмотра, двусторонней печати A4 и экспорта поэтических микрокнижек." />
    <meta name="strofa-agent-api" content="window.strofa, document.modelContext, postMessage:same-origin" />
    <link rel="alternate" type="application/json" href="./agent-tools.json" title="Strofa Agent Tools Schema" />
    <link rel="alternate" type="text/plain" href="./llms.txt" title="Strofa LLMs Guide" />
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "name": "Строфа — Вёрстка и печать микрокнижек со стихами",
        "alternateName": "Strofa",
        "applicationCategory": "DesignApplication",
        "operatingSystem": "All",
        "inLanguage": "ru",
        "description": "Полная автономная версия студии «Строфа» для WYSIWYG-вёрстки поэтических микрокнижек (A5–A9 и свой формат), работы с рукописью, автоматического спуска полос, 3D-предпросмотра, двусторонней печати на A4 и экспорта PDF, Word .docx и автономного HTML.",
        "offers": {
          "@type": "Offer",
          "price": "0",
          "priceCurrency": "RUB"
        },
        "featureList": [
          "Редактор рукописи с произвольным разделителем страниц и голосовыми командами",
          "WYSIWYG-редактор страниц и спуск полос для брошюр на скрепке (A5–A9)",
          "Двусторонняя раскладка на листе A4 с общим резом и калибровкой",
          "3D-предпросмотр собранного буклета",
          "Экспорт в умный PDF, Word (.docx) и автономный HTML",
          "Офлайн-работа в IndexedDB и опциональная облачная синхронизация"
        ]
      }
    </script>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    ${fontLinks}
    <style ${STYLE_ATTR}>${safeCss}</style>
  </head>
  <body class="bg-[#F6F5F1] text-[#171717] dark:bg-[#0B0B0D] dark:text-[#EDEDEA] antialiased selection:bg-[#C85A32]/25 selection:text-inherit">
    <div id="root"></div>
    <noscript>
      <main>
        <h1>Строфа — Вёрстка и печать микрокнижек со стихами</h1>
        <p>Интерактивная веб-студия для вёрстки поэтических микрокнижек (A5–A9 и свой формат), работы с рукописью, автоматического спуска полос, двусторонней печати на A4, 3D-предпросмотра и экспорта в умный PDF, Word (.docx) и автономный HTML.</p>
        <p>Для работы интерактивного редактора включите JavaScript в браузере. Машиночитаемая документация и описание инструментов:</p>
        <ul>
          <li><a href="./llms.txt">llms.txt — краткий обзор для ИИ-ассистентов</a></li>
          <li><a href="./agent-tools.json">agent-tools.json — JSON-схема инструментов (strofa.agent.v1)</a></li>
          <li><a href="./agent/AGENTS.md">AGENTS.md — архитектура и инварианты проекта</a></li>
          <li><a href="./agent/strofa-typesetting-SKILL.md">Skill: strofa-typesetting — вёрстка и рукопись</a></li>
          <li><a href="./agent/strofa-print-prep-SKILL.md">Skill: strofa-print-prep — спуск полос, печать A4 и экспорт</a></li>
        </ul>
      </main>
    </noscript>
    <script>window.__STROFA_STANDALONE__ = true;</script>
    ${BUNDLE_OPEN_TAG}${safeBundleJs}</script>
  </body>
</html>`;
}

/**
 * Produces a complete, self-contained single-file HTML copy of the entire «Строфа» application
 * (WYSIWYG editor, imposition, 3D viewer, PDF export, Help with illustrations, dark/light theme)
 * ready to open offline on any phone, tablet, or desktop browser.
 */
export async function exportFullAppAsStandaloneHtml(
  project: ChapbookProject,
  isDark: boolean,
  includeCurrentProject = true
): Promise<{ blob: Blob; filename: string; sizeBytes: number }> {
  let templateHtml = captureSelfStandaloneTemplate();

  if (!templateHtml) {
    const response = await fetch('/strofa-standalone.html', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(
        `Не удалось получить автономный шаблон приложения (HTTP ${response.status}).`
      );
    }
    const text = await response.text();
    if (!text.includes('data-strofa-standalone-bundle')) {
      throw new Error('Шаблон автономной HTML-версии повреждён или ещё не собран.');
    }
    templateHtml = text;
  }

  const finalHtml = injectProjectIntoStandaloneHtml(templateHtml, {
    project: includeCurrentProject ? project : undefined,
    isDark,
  });

  const safeSlug = (includeCurrentProject ? project.title : 'strofa_studio')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, '_')
    .replace(/^_|_$/g, '');

  const filename = includeCurrentProject
    ? `strofa_app_${safeSlug || 'chapbook'}.html`
    : 'strofa_studio_offline.html';

  const blob = new Blob([finalHtml], { type: 'text/html;charset=utf-8' });
  return { blob, filename, sizeBytes: blob.size };
}
