import { jsPDF } from 'jspdf';
import type { HelpChapter, HelpColophon, HelpShortcut } from '../data/helpContent';

export interface HelpPdfProgress {
  current: number;
  total: number;
  label: string;
}

export interface HelpSectionOffset {
  id: string;
  topRelativeToContainer: number;
}

/**
 * Pure deterministic scroll-spy resolver: returns the chapter ID currently active
 * in the viewport, activating the final chapter cleanly when scrolled to the bottom.
 */
export function computeActiveChapterId(
  sections: HelpSectionOffset[],
  options: {
    scrollTop: number;
    clientHeight: number;
    scrollHeight: number;
    activationOffsetPx?: number;
  }
): string {
  if (sections.length === 0) return '';
  const offset = options.activationOffsetPx ?? 140;
  const remainingScroll = options.scrollHeight - (options.scrollTop + options.clientHeight);
  if (options.scrollHeight > options.clientHeight && remainingScroll <= 24) {
    return sections[sections.length - 1].id;
  }

  let activeId = sections[0].id;
  for (const sec of sections) {
    if (sec.topRelativeToContainer <= offset) {
      activeId = sec.id;
    } else {
      break;
    }
  }
  return activeId;
}

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpsUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

/**
 * Pure deterministic builder for a self-contained, illustrated, responsive offline HTML manual
 * with embedded base64 photographs, inline vector diagrams, clickable TOC, print CSS, and theme toggle.
 */
export function buildHelpStandaloneHtml(params: {
  title: string;
  subtitle: string;
  chapters: HelpChapter[];
  shortcuts: HelpShortcut[];
  diagrams: Record<'imposition' | 'prepress', string>;
  imageDataMap: Record<string, string>;
  initialDark?: boolean;
  generatedDate?: string;
  colophon?: HelpColophon;
}): string {
  const {
    title,
    subtitle,
    chapters,
    shortcuts,
    diagrams,
    imageDataMap,
    initialDark = false,
    generatedDate = new Date().toLocaleDateString('ru-RU'),
    colophon,
  } = params;

  const tocHtml = chapters
    .map(
      (ch) =>
        `<li><a href="#ch-${escapeHtml(ch.id)}"><span class="toc-num">${escapeHtml(
          ch.number
        )}.</span> ${escapeHtml(ch.title)}</a></li>`
    )
    .join('\n');

  const chaptersHtml = chapters
    .map((ch) => {
      const imgSrc = ch.imageUrl ? imageDataMap[ch.imageUrl] || ch.imageUrl : '';
      const figureHtml = imgSrc
        ? `<figure class="help-figure">
            <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(ch.imageAlt || ch.title)}" />
            ${ch.imageCaption ? `<figcaption>${escapeHtml(ch.imageCaption)}</figcaption>` : ''}
          </figure>`
        : '';

      const diagramHtml =
        ch.diagramId && diagrams[ch.diagramId]
          ? `<div class="help-diagram">${diagrams[ch.diagramId]}</div>`
          : '';

      const paragraphsHtml = ch.paragraphs
        .map((p) => `<p>${escapeHtml(p)}</p>`)
        .join('\n');

      const bulletsHtml = ch.bullets?.length
        ? `<ul class="help-list">${ch.bullets
            .map((b) => `<li>${escapeHtml(b)}</li>`)
            .join('\n')}</ul>`
        : '';

      const tableHtml = ch.table
        ? `<div class="help-table-wrap">
            ${ch.table.caption ? `<div class="help-table-caption">${escapeHtml(ch.table.caption)}</div>` : ''}
            <table class="help-table">
              <thead><tr>${ch.table.headers
                .map((h) => `<th>${escapeHtml(h)}</th>`)
                .join('')}</tr></thead>
              <tbody>${ch.table.rows
                .map(
                  (row) =>
                    `<tr>${row
                      .map((cell, ci) =>
                        ci <= 1
                          ? `<td class="mono">${escapeHtml(cell)}</td>`
                          : `<td>${escapeHtml(cell)}</td>`
                      )
                      .join('')}</tr>`
                )
                .join('\n')}</tbody>
            </table>
          </div>`
        : '';

      const tipHtml = ch.tip
        ? `<aside class="help-tip">
            <div class="tip-title">${escapeHtml(ch.tip.title)}</div>
            <p>${escapeHtml(ch.tip.text)}</p>
          </aside>`
        : '';

      return `<section id="ch-${escapeHtml(ch.id)}" class="chapter">
        <div class="chapter-kicker">Раздел ${escapeHtml(ch.number)}</div>
        <h2>${escapeHtml(ch.title)}</h2>
        <p class="chapter-summary">${escapeHtml(ch.summary)}</p>
        ${figureHtml}
        ${paragraphsHtml}
        ${bulletsHtml}
        ${tableHtml}
        ${diagramHtml}
        ${tipHtml}
      </section>`;
    })
    .join('\n');

  const shortcutsHtml = shortcuts
    .map(
      (sc) =>
        `<tr><td><kbd>${escapeHtml(sc.keys)}</kbd></td><td>${escapeHtml(sc.action)}</td></tr>`
    )
    .join('\n');

  const colophonHtml = colophon
    ? `<section class="colophon" aria-labelledby="colophon-heading">
      <div class="colophon-ornament-row" aria-hidden="true">
        <span class="colophon-rule"></span>
        <span class="colophon-ornament">${escapeHtml(colophon.ornament)}</span>
        <span class="colophon-rule"></span>
      </div>
      <div class="colophon-kicker">${escapeHtml(colophon.label)}</div>
      <h2 id="colophon-heading" class="colophon-heading">${escapeHtml(colophon.heading)}</h2>
      <p class="colophon-dedication">${escapeHtml(colophon.dedication)}</p>
      <dl class="colophon-grid">
        ${colophon.entries
          .map((entry) => {
            const safeUrl = entry.linkUrl ? sanitizeHttpsUrl(entry.linkUrl) : '';
            const linkHtml = safeUrl
              ? `<dd class="colophon-link-wrap"><a class="colophon-link" href="${escapeHtml(
                  safeUrl
                )}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                  entry.linkLabel || safeUrl
                )} ↗</a></dd>`
              : '';
            return `<div class="colophon-cell">
              <dt>${escapeHtml(entry.role)}</dt>
              <dd class="colophon-name">${escapeHtml(entry.name)}</dd>
              ${linkHtml}
            </div>`;
          })
          .join('\n')}
      </dl>
      <p class="colophon-closing">${escapeHtml(colophon.closingLine)}</p>
    </section>`
    : '';

  return `<!doctype html>
<html lang="ru"${initialDark ? ' class="dark"' : ''}>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --bg: #F6F5F1;
      --surface: #FAF9F6;
      --surface-alt: #EFECE3;
      --border: #DDD9CE;
      --text: #171717;
      --muted: #5C5952;
      --accent: #C85A32;
    }
    html.dark {
      --bg: #0D0D11;
      --surface: #14141A;
      --surface-alt: #1C1C24;
      --border: #272732;
      --text: #EDEDEA;
      --muted: #9A9AA8;
      --accent: #E87B54;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: calc(10px + env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 16px)) 10px max(16px, env(safe-area-inset-left, 16px));
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 19px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .top-actions { display: flex; gap: 8px; }
    .btn {
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      padding: 7px 12px;
      border-radius: 8px;
      font-size: 13px;
      cursor: pointer;
    }
    .btn:hover { border-color: var(--accent); }
    .wrap {
      max-width: 860px;
      margin: 0 auto;
      padding: 28px max(16px, env(safe-area-inset-left, 16px)) calc(64px + env(safe-area-inset-bottom, 0px));
    }
    .hero {
      padding-bottom: 28px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 32px;
    }
    .meta {
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 10px;
    }
    h1 {
      font-family: Georgia, "Times New Roman", serif;
      font-size: clamp(28px, 4vw, 40px);
      line-height: 1.18;
      margin: 0 0 12px;
      text-wrap: balance;
    }
    .subtitle {
      font-size: 16px;
      color: var(--muted);
      margin: 0;
      max-width: 68ch;
    }
    .toc {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px 24px;
      margin-bottom: 40px;
    }
    .toc h3 {
      margin: 0 0 12px;
      font-size: 13px;
      font-weight: 700;
      color: var(--muted);
    }
    .toc ol {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 8px 20px;
    }
    .toc a {
      color: var(--text);
      text-decoration: none;
      font-size: 14px;
    }
    .toc a:hover { color: var(--accent); }
    .toc-num {
      color: var(--accent);
      font-variant-numeric: tabular-nums;
      font-weight: 600;
      margin-right: 4px;
    }
    .chapter {
      padding-bottom: 40px;
      margin-bottom: 40px;
      border-bottom: 1px solid var(--border);
    }
    .chapter-kicker {
      font-size: 12px;
      font-weight: 600;
      color: var(--accent);
      margin-bottom: 6px;
    }
    h2 {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 26px;
      line-height: 1.25;
      margin: 0 0 10px;
    }
    .chapter-summary {
      font-size: 15px;
      color: var(--muted);
      margin: 0 0 20px;
    }
    .help-figure {
      margin: 22px 0;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .help-figure img {
      display: block;
      width: 100%;
      height: auto;
      max-height: 440px;
      object-fit: cover;
    }
    .help-figure figcaption {
      padding: 10px 14px;
      font-size: 12.5px;
      color: var(--muted);
      border-top: 1px solid var(--border);
    }
    .help-diagram {
      margin: 22px 0;
      border-radius: 12px;
      overflow: hidden;
    }
    .help-diagram svg {
      display: block;
      width: 100%;
      height: auto;
    }
    .help-list {
      padding-left: 20px;
      margin: 14px 0 18px;
    }
    .help-list li { margin-bottom: 8px; }
    .help-tip {
      margin-top: 18px;
      padding: 14px 18px;
      border-radius: 10px;
      background: var(--surface-alt);
      border: 1px solid var(--border);
    }
    .tip-title {
      font-size: 13px;
      font-weight: 700;
      color: var(--accent);
      margin-bottom: 4px;
    }
    .help-tip p { margin: 0; font-size: 14px; }
    .shortcuts-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 12px;
      font-size: 14px;
    }
    .shortcuts-table th, .shortcuts-table td {
      text-align: left;
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
    }
    .help-table-wrap {
      margin-top: 16px;
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow-x: auto;
      background: var(--surface);
      break-inside: avoid;
    }
    .help-table-caption {
      padding: 9px 12px;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      border-bottom: 1px solid var(--border);
      background: var(--surface-alt);
    }
    .help-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    .help-table th, .help-table td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .help-table tr:last-child td { border-bottom: none; }
    .help-table td.mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      white-space: nowrap;
    }
    kbd {
      display: inline-block;
      padding: 2px 8px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      background: var(--surface-alt);
      border: 1px solid var(--border);
      border-radius: 6px;
    }
    .colophon {
      max-width: 680px;
      margin: 8px auto 32px;
      padding: 8px 16px 24px;
      text-align: center;
      break-inside: avoid;
    }
    .colophon-ornament-row {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-bottom: 24px;
    }
    .colophon-rule {
      flex: 1;
      height: 1px;
      background: var(--border);
    }
    .colophon-ornament {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 22px;
      line-height: 1;
      color: var(--accent);
    }
    .colophon-kicker {
      font-size: 11px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .colophon-heading {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 26px;
      margin: 8px 0 10px;
    }
    .colophon-dedication {
      margin: 0 auto 24px;
      max-width: 540px;
      font-size: 14px;
      color: var(--muted);
    }
    .colophon-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      margin: 0;
      border-top: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
    }
    .colophon-cell {
      padding: 18px 16px;
    }
    .colophon-cell + .colophon-cell {
      border-left: 1px solid var(--border);
    }
    .colophon-cell dt {
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 6px;
    }
    .colophon-name {
      margin: 0;
      font-family: Georgia, "Times New Roman", serif;
      font-size: 20px;
      font-weight: 600;
    }
    .colophon-link-wrap {
      margin: 4px 0 0;
    }
    .colophon-link {
      font-size: 12.5px;
      color: var(--accent);
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .colophon-closing {
      margin: 22px 0 0;
      font-family: Georgia, "Times New Roman", serif;
      font-style: italic;
      font-size: 15px;
      color: var(--muted);
    }
    @media (max-width: 600px) {
      .colophon-grid { grid-template-columns: 1fr; }
      .colophon-cell + .colophon-cell {
        border-left: 0;
        border-top: 1px solid var(--border);
      }
    }
    footer {
      font-size: 12.5px;
      color: var(--muted);
      text-align: center;
      padding-top: 12px;
    }
    @media print {
      .topbar { display: none; }
      body { background: #fff; color: #111; }
      .chapter { break-inside: avoid; }
      .help-figure, .help-diagram, .colophon { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">Строфа · Справка</div>
    <div class="top-actions">
      <button type="button" class="btn" onclick="document.documentElement.classList.toggle('dark')">Сменить тему</button>
      <button type="button" class="btn" onclick="window.print()">Печать</button>
    </div>
  </header>
  <main class="wrap">
    <div class="hero">
      <div class="meta">Справочное руководство · Автономная HTML-версия · ${escapeHtml(generatedDate)}</div>
      <h1>${escapeHtml(title)}</h1>
      <p class="subtitle">${escapeHtml(subtitle)}</p>
    </div>

    <nav class="toc" aria-label="Оглавление">
      <h3>Оглавление</h3>
      <ol>${tocHtml}</ol>
    </nav>

    ${chaptersHtml}

    <section class="chapter">
      <div class="chapter-kicker">Памятка</div>
      <h2>Быстрое управление и горячие клавиши</h2>
      <table class="shortcuts-table">
        <thead>
          <tr><th>Действие / клавиша</th><th>Назначение</th></tr>
        </thead>
        <tbody>${shortcutsHtml}</tbody>
      </table>
    </section>

    ${colophonHtml}

    <footer>Студия вёрстки и печати поэтических микрокнижек «Строфа» · Все иллюстрации встроены в файл</footer>
  </main>
</body>
</html>`;
}

/**
 * Loads an image URL (http, relative, or data URI) into an HTMLImageElement and converts
 * it to a JPEG data URL so exported HTML and PDF files are 100% self-contained.
 */
async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function imageUrlToDataUrl(url: string, maxWidth = 1100, quality = 0.84): Promise<string> {
  if (!url) return '';
  if (url.startsWith('data:')) return url;
  const img = await loadImageElement(url);
  if (!img || !img.naturalWidth) return url;
  const scale = Math.min(1, maxWidth / img.naturalWidth);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return url;
  ctx.drawImage(img, 0, 0, w, h);
  try {
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return url;
  }
}

async function svgMarkupToImage(svgMarkup: string): Promise<HTMLImageElement | null> {
  const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  return loadImageElement(encoded);
}

/**
 * Exports the full illustrated Help guide as a single self-contained offline HTML file.
 */
export async function exportHelpToHtml(
  chapters: HelpChapter[],
  shortcuts: HelpShortcut[],
  diagrams: Record<'imposition' | 'prepress', string>,
  initialDark = false,
  colophon?: HelpColophon
): Promise<{ blob: Blob; filename: string }> {
  const imageDataMap: Record<string, string> = {};
  for (const ch of chapters) {
    if (ch.imageUrl && !imageDataMap[ch.imageUrl]) {
      imageDataMap[ch.imageUrl] = await imageUrlToDataUrl(ch.imageUrl, 1100, 0.84);
    }
  }

  const html = buildHelpStandaloneHtml({
    title: 'Руководство пользователя «Строфа»',
    subtitle:
      'Сквозной пример сборки макета A7 с нуля, вкладка «Рукопись» со своим разделителем и AI-разбивкой, WYSIWYG-вёрстка, иллюстрации, голосовое управление, спуск полос (Модель 2, «Копии в столбец»), печать на A4 («Один рез (встык)», метки ▸/⊕, калибровка X/Y), прямая печать, 3D-проверка, умный PDF, Word (.docx), автосинхронизация и HTML-копия.',
    chapters,
    shortcuts,
    diagrams,
    imageDataMap,
    initialDark,
    colophon,
  });

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  return { blob, filename: 'strofa_spravka.html' };
}

/**
 * Wraps Cyrillic/Unicode text onto lines fitting maxWidth using Canvas 2D metrics.
 */
function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Exports the full illustrated Help guide as a crisp multi-page A4 PDF with full Cyrillic
 * typography, embedded photographs, vector diagrams, tips, and page numbers.
 */
export async function exportHelpToPdf(
  chapters: HelpChapter[],
  shortcuts: HelpShortcut[],
  diagrams: Record<'imposition' | 'prepress', string>,
  onProgress?: (p: HelpPdfProgress) => void,
  colophon?: HelpColophon
): Promise<{ blob: Blob; filename: string }> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with available fonts
    }
  }

  // A4 at ~190 DPI (7.5 px/mm -> 1575 × 2228 px): crisp typography & sharp illustrations
  const pxPerMm = 7.5;
  const pageW = Math.round(210 * pxPerMm);
  const pageH = Math.round(297 * pxPerMm);
  const marginX = Math.round(18 * pxPerMm);
  const marginTop = Math.round(18 * pxPerMm);
  const marginBottom = Math.round(19 * pxPerMm);
  const contentW = pageW - marginX * 2;
  const maxY = pageH - marginBottom;

  const pages: HTMLCanvasElement[] = [];
  let cursorY = marginTop;

  const createPage = (): CanvasRenderingContext2D => {
    const canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D недоступен для генерации PDF справки.');
    context.fillStyle = '#FAF9F6';
    context.fillRect(0, 0, pageW, pageH);
    pages.push(canvas);
    cursorY = marginTop;
    return context;
  };

  let ctx: CanvasRenderingContext2D = createPage();

  const ensureSpace = (neededPx: number) => {
    if (cursorY + neededPx > maxY) {
      const prevFont = ctx.font;
      const prevFill = ctx.fillStyle;
      const prevStroke = ctx.strokeStyle;
      const prevLineWidth = ctx.lineWidth;
      const prevAlign = ctx.textAlign;
      ctx = createPage();
      ctx.font = prevFont;
      ctx.fillStyle = prevFill;
      ctx.strokeStyle = prevStroke;
      ctx.lineWidth = prevLineWidth;
      ctx.textAlign = prevAlign;
    }
  };

  const totalSteps = chapters.length + 2;
  onProgress?.({ current: 0, total: totalSteps, label: 'Подготовка обложки и оглавления…' });

  // --- Page 1: Editorial Title Header + Table of Contents ---

  // Subtle top accent line
  ctx.fillStyle = '#C85A32';
  ctx.fillRect(marginX, cursorY, Math.round(28 * pxPerMm), 5);
  cursorY += 32;

  ctx.fillStyle = '#6B6760';
  ctx.font = `600 ${Math.round(3.6 * pxPerMm)}px 'Manrope', sans-serif`;
  ctx.fillText('СТРОФА · РУКОВОДСТВО ПОЛЬЗОВАТЕЛЯ', marginX, cursorY);
  cursorY += 46;

  ctx.fillStyle = '#171717';
  ctx.font = `700 ${Math.round(9.2 * pxPerMm)}px 'Cormorant Garamond', Georgia, serif`;
  const heroLines = wrapCanvasLines(ctx, 'Вёрстка и печать поэтических микрокнижек', contentW);
  for (const line of heroLines) {
    ctx.fillText(line, marginX, cursorY);
    cursorY += Math.round(10.5 * pxPerMm);
  }
  cursorY += 8;

  ctx.fillStyle = '#524F49';
  ctx.font = `400 ${Math.round(4.1 * pxPerMm)}px 'Manrope', sans-serif`;
  const subLines = wrapCanvasLines(
    ctx,
    'Сквозной пример макета A7 с нуля, вкладка «Рукопись» со своим разделителем и AI-разбивкой, WYSIWYG-вёрстка, иллюстрации, голосовое управление, спуск полос (Модель 2, «Копии в столбец»), печать на A4 («Один рез (встык)», метки ▸/⊕, калибровка X/Y), прямая печать, 3D-проверка, умный PDF, Word (.docx), автосинхронизация и HTML-копия.',
    contentW
  );
  for (const line of subLines) {
    ctx.fillText(line, marginX, cursorY);
    cursorY += Math.round(6.0 * pxPerMm);
  }
  cursorY += 24;

  // TOC card
  const tocHeight = 64 + chapters.length * 46;
  ctx.fillStyle = '#F2EFE7';
  ctx.strokeStyle = '#DDD8CC';
  ctx.lineWidth = 2;
  ctx.fillRect(marginX, cursorY, contentW, tocHeight);
  ctx.strokeRect(marginX, cursorY, contentW, tocHeight);

  let tocY = cursorY + 42;
  ctx.fillStyle = '#6B6760';
  ctx.font = `700 ${Math.round(3.6 * pxPerMm)}px 'Manrope', sans-serif`;
  ctx.fillText('ОГЛАВЛЕНИЕ', marginX + 28, tocY);
  tocY += 42;

  for (const ch of chapters) {
    ctx.fillStyle = '#C85A32';
    ctx.font = `700 ${Math.round(4.0 * pxPerMm)}px 'JetBrains Mono', monospace`;
    ctx.fillText(`${ch.number}.`, marginX + 28, tocY);
    ctx.fillStyle = '#1D1B18';
    ctx.font = `600 ${Math.round(4.1 * pxPerMm)}px 'Manrope', sans-serif`;
    ctx.fillText(ch.title, marginX + 86, tocY);
    tocY += 44;
  }
  cursorY += tocHeight + 44;

  // --- Chapters ---
  for (let i = 0; i < chapters.length; i += 1) {
    const ch = chapters[i];
    onProgress?.({
      current: i + 1,
      total: totalSteps,
      label: `Оформление раздела ${ch.number}: ${ch.title}…`,
    });
    await new Promise((r) => setTimeout(r, 0));

    // Keep chapter header + summary together
    ensureSpace(240);

    // Hairline divider before chapter
    ctx.strokeStyle = '#DFDBD0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(marginX, cursorY);
    ctx.lineTo(marginX + contentW, cursorY);
    ctx.stroke();
    cursorY += 38;

    // Kicker
    ctx.fillStyle = '#C85A32';
    ctx.font = `700 ${Math.round(3.5 * pxPerMm)}px 'Manrope', sans-serif`;
    ctx.fillText(`РАЗДЕЛ ${ch.number}`, marginX, cursorY);
    cursorY += 38;

    // Chapter Heading
    ctx.fillStyle = '#171717';
    ctx.font = `700 ${Math.round(6.6 * pxPerMm)}px 'Cormorant Garamond', Georgia, serif`;
    const titleLines = wrapCanvasLines(ctx, ch.title, contentW);
    for (const line of titleLines) {
      ctx.fillText(line, marginX, cursorY);
      cursorY += Math.round(7.8 * pxPerMm);
    }
    cursorY += 6;

    // Summary
    ctx.fillStyle = '#5C5952';
    ctx.font = `italic 400 ${Math.round(3.8 * pxPerMm)}px 'Manrope', sans-serif`;
    const sumLines = wrapCanvasLines(ctx, ch.summary, contentW);
    for (const line of sumLines) {
      ensureSpace(40);
      ctx.fillText(line, marginX, cursorY);
      cursorY += Math.round(5.4 * pxPerMm);
    }
    cursorY += 18;

    // Chapter Illustration
    if (ch.imageUrl) {
      const img = await loadImageElement(ch.imageUrl);
      if (img && img.naturalWidth > 0) {
        const aspect = img.naturalHeight / img.naturalWidth;
        const drawW = contentW;
        const drawH = Math.min(Math.round(92 * pxPerMm), Math.round(drawW * aspect));
        const captionExtra = ch.imageCaption ? 44 : 14;
        ensureSpace(drawH + captionExtra + 20);

        // Cover-crop cleanly inside drawW × drawH
        const srcRatio = img.naturalWidth / img.naturalHeight;
        const dstRatio = drawW / drawH;
        let sx = 0;
        let sy = 0;
        let sw = img.naturalWidth;
        let sh = img.naturalHeight;
        if (srcRatio > dstRatio) {
          sw = img.naturalHeight * dstRatio;
          sx = (img.naturalWidth - sw) / 2;
        } else {
          sh = img.naturalWidth / dstRatio;
          sy = (img.naturalHeight - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, marginX, cursorY, drawW, drawH);
        ctx.strokeStyle = '#D5D0C3';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(marginX, cursorY, drawW, drawH);
        cursorY += drawH + 22;

        if (ch.imageCaption) {
          ctx.fillStyle = '#6B6760';
          ctx.font = `400 ${Math.round(3.2 * pxPerMm)}px 'Manrope', sans-serif`;
          const capLines = wrapCanvasLines(ctx, ch.imageCaption, contentW);
          for (const cl of capLines) {
            ctx.fillText(cl, marginX, cursorY);
            cursorY += Math.round(4.6 * pxPerMm);
          }
          cursorY += 12;
        }
      }
    }

    // Body Paragraphs
    ctx.fillStyle = '#1E1C19';
    ctx.font = `400 ${Math.round(3.85 * pxPerMm)}px 'Manrope', sans-serif`;
    for (const para of ch.paragraphs) {
      const pLines = wrapCanvasLines(ctx, para, contentW);
      for (const pl of pLines) {
        ensureSpace(44);
        ctx.fillText(pl, marginX, cursorY);
        cursorY += Math.round(5.7 * pxPerMm);
      }
      cursorY += 14;
    }

    // Bullets
    if (ch.bullets?.length) {
      for (const bullet of ch.bullets) {
        const bLines = wrapCanvasLines(ctx, bullet, contentW - 36);
        ensureSpace(bLines.length * Math.round(5.5 * pxPerMm) + 14);
        ctx.fillStyle = '#C85A32';
        ctx.beginPath();
        ctx.arc(marginX + 12, cursorY - 9, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#24211D';
        ctx.font = `400 ${Math.round(3.7 * pxPerMm)}px 'Manrope', sans-serif`;
        for (const bl of bLines) {
          ctx.fillText(bl, marginX + 32, cursorY);
          cursorY += Math.round(5.4 * pxPerMm);
        }
        cursorY += 8;
      }
      cursorY += 8;
    }

    // Optional reference table (e.g. Firebase env var mapping)
    if (ch.table && ch.table.headers.length > 0 && ch.table.rows.length > 0) {
      const colCount = ch.table.headers.length;
      const colWidths =
        colCount === 3
          ? [Math.round(contentW * 0.41), Math.round(contentW * 0.22), contentW - Math.round(contentW * 0.63)]
          : ch.table.headers.map(() => Math.floor(contentW / colCount));
      const padX = 12;
      const lineStep = Math.round(4.1 * pxPerMm);

      if (ch.table.caption) {
        ctx.font = `600 ${Math.round(3.1 * pxPerMm)}px 'Manrope', sans-serif`;
        const capLines = wrapCanvasLines(ctx, ch.table.caption, contentW - padX * 2);
        ensureSpace(capLines.length * lineStep + 48);
        ctx.fillStyle = '#5C5952';
        for (const cl of capLines) {
          ctx.fillText(cl, marginX, cursorY);
          cursorY += lineStep;
        }
        cursorY += 8;
      }

      // Header row
      const drawTableHeader = () => {
        const hdrH = Math.round(8.2 * pxPerMm);
        ctx.fillStyle = '#EFECE3';
        ctx.strokeStyle = '#D8D3C6';
        ctx.lineWidth = 1.2;
        ctx.fillRect(marginX, cursorY, contentW, hdrH);
        ctx.strokeRect(marginX, cursorY, contentW, hdrH);
        ctx.fillStyle = '#171717';
        ctx.font = `700 ${Math.round(2.75 * pxPerMm)}px 'Manrope', sans-serif`;
        let hx = marginX;
        for (let ci = 0; ci < colCount; ci++) {
          ctx.fillText(ch.table!.headers[ci], hx + padX, cursorY + Math.round(hdrH * 0.64));
          hx += colWidths[ci];
        }
        cursorY += hdrH;
      };

      ensureSpace(96);
      drawTableHeader();

      for (const row of ch.table.rows) {
        const wrappedCells = row.map((cell, ci) => {
          ctx.font =
            ci <= 1
              ? `500 ${Math.round(2.35 * pxPerMm)}px monospace`
              : `400 ${Math.round(2.65 * pxPerMm)}px 'Manrope', sans-serif`;
          return wrapCanvasLines(ctx, cell, Math.max(40, colWidths[ci] - padX * 2));
        });
        const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
        const rowH = maxLines * Math.round(3.75 * pxPerMm) + 18;
        ensureSpace(rowH + 12);

        ctx.fillStyle = '#FAF9F6';
        ctx.strokeStyle = '#E2DDD0';
        ctx.lineWidth = 1;
        ctx.fillRect(marginX, cursorY, contentW, rowH);
        ctx.strokeRect(marginX, cursorY, contentW, rowH);

        let rx = marginX;
        for (let ci = 0; ci < colCount; ci++) {
          ctx.fillStyle = ci <= 1 ? '#1D1B18' : '#34312C';
          ctx.font =
            ci <= 1
              ? `500 ${Math.round(2.35 * pxPerMm)}px monospace`
              : `400 ${Math.round(2.65 * pxPerMm)}px 'Manrope', sans-serif`;
          let ry = cursorY + 26;
          for (const line of wrappedCells[ci] ?? []) {
            ctx.fillText(line, rx + padX, ry);
            ry += Math.round(3.75 * pxPerMm);
          }
          rx += colWidths[ci];
        }
        cursorY += rowH;
      }
      cursorY += 20;
    }

    // Vector Technical Diagram
    if (ch.diagramId && diagrams[ch.diagramId]) {
      const diagImg = await svgMarkupToImage(diagrams[ch.diagramId]);
      if (diagImg && diagImg.naturalWidth > 0) {
        const drawW = contentW;
        const drawH = Math.round(drawW * (285 / 760));
        ensureSpace(drawH + 28);
        ctx.drawImage(diagImg, marginX, cursorY, drawW, drawH);
        cursorY += drawH + 26;
      }
    }

    // Practical Tip Box
    if (ch.tip) {
      ctx.font = `400 ${Math.round(3.6 * pxPerMm)}px 'Manrope', sans-serif`;
      const tipLines = wrapCanvasLines(ctx, ch.tip.text, contentW - 48);
      const boxH = 56 + tipLines.length * Math.round(5.2 * pxPerMm);
      ensureSpace(boxH + 20);

      ctx.fillStyle = '#F0EDE4';
      ctx.strokeStyle = '#D8D3C6';
      ctx.lineWidth = 1.5;
      ctx.fillRect(marginX, cursorY, contentW, boxH);
      ctx.strokeRect(marginX, cursorY, contentW, boxH);

      ctx.fillStyle = '#C85A32';
      ctx.font = `700 ${Math.round(3.6 * pxPerMm)}px 'Manrope', sans-serif`;
      ctx.fillText(ch.tip.title, marginX + 24, cursorY + 34);

      ctx.fillStyle = '#2C2924';
      ctx.font = `400 ${Math.round(3.6 * pxPerMm)}px 'Manrope', sans-serif`;
      let ty = cursorY + 66;
      for (const tl of tipLines) {
        ctx.fillText(tl, marginX + 24, ty);
        ty += Math.round(5.2 * pxPerMm);
      }
      cursorY += boxH + 26;
    }
  }

  // --- Shortcuts Table ---
  ensureSpace(120 + shortcuts.length * 46);
  ctx.strokeStyle = '#DFDBD0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(marginX, cursorY);
  ctx.lineTo(marginX + contentW, cursorY);
  ctx.stroke();
  cursorY += 38;

  ctx.fillStyle = '#171717';
  ctx.font = `700 ${Math.round(5.8 * pxPerMm)}px 'Cormorant Garamond', Georgia, serif`;
  ctx.fillText('Быстрое управление и горячие клавиши', marginX, cursorY);
  cursorY += 42;

  for (const sc of shortcuts) {
    ctx.fillStyle = '#F1EEE5';
    ctx.strokeStyle = '#D8D3C6';
    ctx.fillRect(marginX, cursorY - 26, Math.round(44 * pxPerMm), 36);
    ctx.strokeRect(marginX, cursorY - 26, Math.round(44 * pxPerMm), 36);

    ctx.fillStyle = '#171717';
    ctx.font = `600 ${Math.round(3.3 * pxPerMm)}px 'JetBrains Mono', monospace`;
    ctx.fillText(sc.keys, marginX + 14, cursorY - 1);

    ctx.fillStyle = '#33302B';
    ctx.font = `400 ${Math.round(3.65 * pxPerMm)}px 'Manrope', sans-serif`;
    ctx.fillText(sc.action, marginX + Math.round(49 * pxPerMm), cursorY - 1);
    cursorY += 48;
  }

  // --- Classic Book Colophon & Acknowledgements ---
  if (colophon) {
    ensureSpace(560);
    cursorY += 40;
    const centerX = pageW / 2;

    ctx.strokeStyle = '#D8D3C6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(marginX, cursorY);
    ctx.lineTo(centerX - 42, cursorY);
    ctx.moveTo(centerX + 42, cursorY);
    ctx.lineTo(marginX + contentW, cursorY);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#C85A32';
    ctx.font = `400 ${Math.round(6.2 * pxPerMm)}px 'Cormorant Garamond', Georgia, serif`;
    ctx.fillText(colophon.ornament, centerX, cursorY + 14);
    cursorY += 56;

    ctx.fillStyle = '#6B6760';
    ctx.font = `600 ${Math.round(3.1 * pxPerMm)}px 'Manrope', sans-serif`;
    ctx.fillText(colophon.label.toUpperCase(), centerX, cursorY);
    cursorY += 46;

    ctx.fillStyle = '#171717';
    ctx.font = `700 ${Math.round(6.2 * pxPerMm)}px 'Cormorant Garamond', Georgia, serif`;
    ctx.fillText(colophon.heading, centerX, cursorY);
    cursorY += 40;

    ctx.fillStyle = '#524F49';
    ctx.font = `400 ${Math.round(3.6 * pxPerMm)}px 'Manrope', sans-serif`;
    const dedLines = wrapCanvasLines(ctx, colophon.dedication, Math.round(contentW * 0.78));
    for (const dl of dedLines) {
      ctx.fillText(dl, centerX, cursorY);
      cursorY += Math.round(5.2 * pxPerMm);
    }
    cursorY += 26;

    const gridTop = cursorY;
    const colCount = Math.max(1, colophon.entries.length);
    const colW = contentW / colCount;
    const rowH = 148;

    ctx.strokeStyle = '#DFDBD0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(marginX, gridTop);
    ctx.lineTo(marginX + contentW, gridTop);
    ctx.moveTo(marginX, gridTop + rowH);
    ctx.lineTo(marginX + contentW, gridTop + rowH);
    if (colCount === 2) {
      ctx.moveTo(centerX, gridTop);
      ctx.lineTo(centerX, gridTop + rowH);
    }
    ctx.stroke();

    colophon.entries.forEach((entry, idx) => {
      const colCenterX = marginX + colW * idx + colW / 2;
      ctx.fillStyle = '#767168';
      ctx.font = `600 ${Math.round(2.9 * pxPerMm)}px 'Manrope', sans-serif`;
      ctx.fillText(entry.role.toUpperCase(), colCenterX, gridTop + 42);

      ctx.fillStyle = '#1A1815';
      ctx.font = `700 ${Math.round(5.2 * pxPerMm)}px 'Cormorant Garamond', Georgia, serif`;
      ctx.fillText(entry.name, colCenterX, gridTop + 86);

      if (entry.linkLabel || entry.linkUrl) {
        ctx.fillStyle = '#B44A24';
        ctx.font = `400 ${Math.round(3.15 * pxPerMm)}px 'Manrope', sans-serif`;
        ctx.fillText(entry.linkLabel || entry.linkUrl || '', colCenterX, gridTop + 120);
      }
    });

    cursorY = gridTop + rowH + 46;
    ctx.fillStyle = '#5C5952';
    ctx.font = `italic 400 ${Math.round(3.9 * pxPerMm)}px 'Cormorant Garamond', Georgia, serif`;
    ctx.fillText(colophon.closingLine, centerX, cursorY);
    ctx.textAlign = 'left';
    cursorY += 32;
  }

  // --- Stamp Page Numbers & Assemble Multi-page A4 PDF ---
  onProgress?.({ current: totalSteps - 1, total: totalSteps, label: 'Сборка страниц PDF…' });
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const pageCanvas = pages[pIdx];
    const pCtx = pageCanvas.getContext('2d');
    if (pCtx) {
      pCtx.fillStyle = '#858077';
      pCtx.font = `400 ${Math.round(3.0 * pxPerMm)}px 'Manrope', sans-serif`;
      pCtx.textAlign = 'left';
      pCtx.fillText('Строфа — Руководство пользователя', marginX, pageH - Math.round(9 * pxPerMm));
      pCtx.textAlign = 'right';
      pCtx.fillText(
        `Стр. ${pIdx + 1} из ${pages.length}`,
        pageW - marginX,
        pageH - Math.round(9 * pxPerMm)
      );
      pCtx.textAlign = 'left';
    }

    if (pIdx > 0) {
      doc.addPage('a4', 'portrait');
    }
    const imgData = pageCanvas.toDataURL('image/jpeg', 0.91);
    doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  }

  onProgress?.({ current: totalSteps, total: totalSteps, label: 'Готово!' });
  return { blob: doc.output('blob'), filename: 'strofa_spravka.pdf' };
}
