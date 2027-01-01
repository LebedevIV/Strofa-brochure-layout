import { strFromU8, unzipSync } from 'fflate';
import type { ChapbookPage, ChapbookProject } from '../types/chapbook';
import {
  calculateSheetCountFromPages,
  createBlankPage,
  MAX_SHEETS,
  resizePagesForSheetCount,
} from './imposition';

export interface ImportedPoem {
  title: string;
  epigraph: string;
  body: string;
  footerNote: string;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

const MAX_DOCX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_DOCX_XML_BYTES = 15 * 1024 * 1024;

/**
 * Extracts structured Markdown-like text from a .docx binary buffer (ZIP containing word/document.xml).
 * Preserves Word Headings (Heading1/Heading2) as `# Title`, page breaks as `---`, and stanza line breaks.
 * Pure & dependency-light: runs identically in Node tests and offline standalone HTML.
 */
export function extractStructuredTextFromDocx(buffer: Uint8Array): string {
  if (buffer.byteLength > MAX_DOCX_ARCHIVE_BYTES) {
    throw new Error('Файл .docx слишком большой (максимум 20 МБ).');
  }
  let oversizedEntry = false;
  const unzipped = unzipSync(buffer, {
    filter: (file) => {
      if (file.name !== 'word/document.xml') return false;
      if (typeof file.originalSize === 'number' && file.originalSize > MAX_DOCX_XML_BYTES) {
        oversizedEntry = true;
        return false;
      }
      return true;
    },
  });
  if (oversizedEntry) {
    throw new Error('Внутренний документ .docx превышает допустимый размер (15 МБ).');
  }
  const docXmlBytes = unzipped['word/document.xml'];
  if (!docXmlBytes) {
    throw new Error('Файл .docx повреждён или не содержит word/document.xml.');
  }
  if (docXmlBytes.byteLength > MAX_DOCX_XML_BYTES) {
    throw new Error('Внутренний документ .docx превышает допустимый размер (15 МБ).');
  }
  const xml = strFromU8(docXmlBytes);
  const paragraphMatches = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
  const lines: string[] = [];

  for (const pXml of paragraphMatches) {
    const hasPageBreak =
      /<w:br\b[^>]*w:type="page"/.test(pXml) || /<w:pageBreakBefore\b/.test(pXml);
    const isHeading = /<w:pStyle\b[^>]*w:val="(?:Heading[1-3]|Title|Заголовок[1-3]?)"/i.test(pXml);

    // Replace soft line breaks (<w:br/>) with newline markers before extracting text runs
    const normalizedP = pXml.replace(/<w:br\b(?![^>]*w:type="page")[^>]*\/>/g, '\n');
    const textChunks: string[] = [];
    const tokenRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|\n/g;
    let match: RegExpExecArray | null = tokenRegex.exec(normalizedP);
    while (match !== null) {
      if (match[0] === '\n') {
        textChunks.push('\n');
      } else {
        textChunks.push(decodeXmlEntities(match[1]));
      }
      match = tokenRegex.exec(normalizedP);
    }

    const joined = textChunks.join('').trimEnd();
    if (hasPageBreak) {
      lines.push('---');
    }
    if (isHeading && joined.trim()) {
      lines.push(`# ${joined.trim()}`);
    } else {
      lines.push(joined);
    }
  }

  return lines.join('\n');
}

function parseSinglePoemBlock(rawBlock: string): ImportedPoem | null {
  const trimmedLines = rawBlock
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd());

  // Trim leading/trailing empty lines
  while (trimmedLines.length > 0 && trimmedLines[0].trim() === '') trimmedLines.shift();
  while (trimmedLines.length > 0 && trimmedLines[trimmedLines.length - 1].trim() === '') {
    trimmedLines.pop();
  }
  if (trimmedLines.length === 0) return null;

  let title = '';
  const epigraphLines: string[] = [];
  let footerNote = '';
  let startIdx = 0;

  // Markdown heading `# Title` or `## Title`
  const headingMatch = trimmedLines[0].match(/^#{1,3}\s+(.+)$/);
  if (headingMatch) {
    title = headingMatch[1].trim();
    startIdx = 1;
    while (startIdx < trimmedLines.length && trimmedLines[startIdx].trim() === '') {
      startIdx += 1;
    }
  } else if (
    trimmedLines.length >= 3 &&
    trimmedLines[0].trim().length <= 64 &&
    trimmedLines[1].trim() === '' &&
    !/[.,;:!?…]$/.test(trimmedLines[0].trim())
  ) {
    // Plain text poem with short standalone title followed by blank line
    title = trimmedLines[0].trim();
    startIdx = 2;
  }

  // Optional Markdown blockquote epigraph (`> ...`)
  while (startIdx < trimmedLines.length && trimmedLines[startIdx].trim().startsWith('>')) {
    epigraphLines.push(trimmedLines[startIdx].trim().replace(/^>\s?/, ''));
    startIdx += 1;
  }
  while (startIdx < trimmedLines.length && trimmedLines[startIdx].trim() === '') {
    startIdx += 1;
  }

  const remaining = trimmedLines.slice(startIdx);

  // Detect optional trailing date/signature line (e.g. "*Октябрь 2025*" or "— 2025" after blank line)
  if (remaining.length >= 3) {
    const lastLine = remaining[remaining.length - 1].trim();
    const prevLine = remaining[remaining.length - 2].trim();
    if (
      prevLine === '' &&
      lastLine.length <= 42 &&
      (/^[*_].+[*_]$/.test(lastLine) || /^\d{4}$/.test(lastLine) || /^[—–-]\s*/.test(lastLine))
    ) {
      footerNote = lastLine.replace(/^[*_]+|[*_]+$/g, '').trim();
      remaining.pop();
      while (remaining.length > 0 && remaining[remaining.length - 1].trim() === '') {
        remaining.pop();
      }
    }
  }

  const body = remaining.join('\n').trim();
  if (!title && !body) return null;

  return {
    title,
    epigraph: epigraphLines.join('\n').trim(),
    body,
    footerNote,
  };
}

/**
 * Parses a raw .txt or .md manuscript into individual poems.
 * Splits cleanly on `---`, `***`, form-feed `\f`, or Markdown `# ` / `## ` headings.
 */
export function parseBulkPoemsFromText(rawText: string): ImportedPoem[] {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  // Primary split: explicit separators (`---`, `***`, `===`, or page break `\f`)
  const hasExplicitSeparators = /(?:^|\n)[ \t]*(?:-{3,}|\*{3,}|={3,}|\f)[ \t]*(?:\n|$)/.test(
    normalized
  );

  let rawBlocks: string[];
  if (hasExplicitSeparators) {
    rawBlocks = normalized.split(/(?:^|\n)[ \t]*(?:-{3,}|\*{3,}|={3,}|\f)[ \t]*(?:\n|$)/);
  } else if (/^#{1,3}\s+/m.test(normalized)) {
    // Split before every Markdown heading `# ` / `## `
    rawBlocks = normalized.split(/(?=(?:^|\n)#{1,3}\s+)/);
  } else {
    // Split on triple blank lines (`\n\n\n+`) as stanza vs poem boundary
    rawBlocks = normalized.split(/\n{3,}/);
  }

  const poems: ImportedPoem[] = [];
  for (const block of rawBlocks) {
    // If a block separated by `---` still contains multiple `# Headings`, split those too
    const subBlocks = block.includes('\n#')
      ? block.split(/(?=(?:^|\n)#{1,3}\s+)/)
      : [block];
    for (const sub of subBlocks) {
      const parsed = parseSinglePoemBlock(sub);
      if (parsed) poems.push(parsed);
    }
  }

  return poems;
}

export interface BulkImportApplyResult {
  project: ChapbookProject;
  importedCount: number;
  truncatedCount: number;
  newSheetCount: number;
}

/**
 * Applies imported poems onto a ChapbookProject, automatically expanding sheetCount
 * in multiples of 4 (up to MAX_SHEETS = 25 -> 100 pages) while preserving cover/title/colophon/back-cover.
 */
export function applyImportedPoemsToProject(
  project: ChapbookProject,
  poems: ImportedPoem[],
  mode: 'replace-poems' | 'append',
  options?: { allowShrink?: boolean }
): BulkImportApplyResult {
  if (poems.length === 0) {
    return {
      project,
      importedCount: 0,
      truncatedCount: 0,
      newSheetCount: project.settings.sheetCount,
    };
  }

  const maxTotalPages = MAX_SHEETS * 4;
  // Reserve 2 final pages for colophon (N-1) and back cover (N)
  const reserveEndPages = 2;

  let insertStartPageNumber = 5; // Default after Cover(1), Blank(2), Title(3), Epigraph(4)
  if (mode === 'append') {
    // Find last non-empty interior page before colophon/back cover
    const interior = project.pages.slice(0, Math.max(0, project.pages.length - reserveEndPages));
    let lastUsed = 4;
    for (const p of interior) {
      if (
        p.pageNumber >= 5 &&
        (p.title.trim() || p.body.trim() || p.epigraph.trim() || p.illustration)
      ) {
        lastUsed = p.pageNumber;
      }
    }
    insertStartPageNumber = lastUsed + 1;
  }

  const maxAvailableSlots = Math.max(0, maxTotalPages - reserveEndPages - (insertStartPageNumber - 1));
  const poemsToPlace = poems.slice(0, maxAvailableSlots);
  const truncatedCount = Math.max(0, poems.length - poemsToPlace.length);

  const requiredTotalPages = insertStartPageNumber - 1 + poemsToPlace.length + reserveEndPages;
  const computedSheets = calculateSheetCountFromPages(Math.max(4, requiredTotalPages));
  const targetSheetCount = options?.allowShrink
    ? computedSheets
    : Math.max(project.settings.sheetCount, computedSheets);

  const resizedPages = resizePagesForSheetCount(project.pages, targetSheetCount);
  const nextPages: ChapbookPage[] = resizedPages.map((p) => ({ ...p }));
  const now = Date.now();

  if (mode === 'replace-poems') {
    const clearEnd = nextPages.length - reserveEndPages;
    for (let num = insertStartPageNumber; num <= clearEnd; num += 1) {
      nextPages[num - 1] = {
        ...createBlankPage(num),
        updatedAtMs: now,
      };
    }
  }

  for (let i = 0; i < poemsToPlace.length; i += 1) {
    const targetPageNum = insertStartPageNumber + i;
    const poem = poemsToPlace[i];
    const existing = nextPages[targetPageNum - 1] || createBlankPage(targetPageNum);
    nextPages[targetPageNum - 1] = {
      ...existing,
      pageNumber: targetPageNum,
      kind: 'poem',
      title: poem.title,
      epigraph: poem.epigraph,
      body: poem.body,
      footerNote: poem.footerNote,
      updatedAtMs: now,
    };
  }

  return {
    project: {
      ...project,
      settings: {
        ...project.settings,
        sheetCount: targetSheetCount,
      },
      pages: nextPages,
      updatedAtMs: now,
    },
    importedCount: poemsToPlace.length,
    truncatedCount,
    newSheetCount: targetSheetCount,
  };
}

export interface ManuscriptBlock {
  index: number;
  start: number;
  end: number;
  poem: ImportedPoem;
  raw: string;
}

const DEFAULT_BREAK_DELIMITER = '---';
const EXPLICIT_SEPARATOR_LINE_RE = /^[ \t]*(?:-{3,}|\*{3,}|={3,}|\f)[ \t]*$/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeBreakDelimiter(raw?: string | null): string {
  const trimmed = (raw ?? '').trim().slice(0, 32);
  return trimmed.length > 0 ? trimmed : DEFAULT_BREAK_DELIMITER;
}

function isCustomDelimiter(raw?: string | null): string | null {
  const trimmed = (raw ?? '').trim().slice(0, 32);
  if (!trimmed || trimmed === DEFAULT_BREAK_DELIMITER) return null;
  return trimmed;
}

function buildSeparatorLineRegex(rawDelimiter?: string | null): {
  lineRe: RegExp;
  splitRe: RegExp;
  testRe: RegExp;
  custom: string | null;
} {
  const custom = isCustomDelimiter(rawDelimiter);
  if (custom) {
    const esc = escapeRegExp(custom);
    return {
      lineRe: new RegExp(`^[ \\t]*${esc}[ \\t]*$`),
      splitRe: new RegExp(`(?:^|\\n)[ \\t]*${esc}[ \\t]*(?=\\n|$)`, 'g'),
      testRe: new RegExp(`(?:^|\\n)[ \\t]*${esc}[ \\t]*(?:\\n|$)`),
      custom,
    };
  }
  return {
    lineRe: EXPLICIT_SEPARATOR_LINE_RE,
    splitRe: /(?:^|\n)[ \t]*(?:-{3,}|\*{3,}|={3,}|\f)[ \t]*(?=\n|$)/g,
    testRe: /(?:^|\n)[ \t]*(?:-{3,}|\*{3,}|={3,}|\f)[ \t]*(?:\n|$)/,
    custom: null,
  };
}

/**
 * Inserts an explicit page-break separator (default `\n\n---\n\n` or custom delimiter)
 * at the current cursor/selection while keeping surrounding blank lines tidy.
 */
export function insertPageBreakAtCursor(
  rawText: string,
  selectionStart: number,
  selectionEnd: number = selectionStart,
  delimiter?: string | null
): { nextText: string; nextCursor: number } {
  const safeStart = Math.max(0, Math.min(rawText.length, selectionStart));
  const safeEnd = Math.max(safeStart, Math.min(rawText.length, selectionEnd));
  const sep = normalizeBreakDelimiter(delimiter);

  const before = rawText.slice(0, safeStart).replace(/[ \t\n]+$/, '');
  const after = rawText.slice(safeEnd).replace(/^[ \t\n]+/, '');

  const prefix = before.length > 0 ? `${before}\n\n${sep}\n\n` : `${sep}\n\n`;
  const nextText = `${prefix}${after}`;
  return {
    nextText,
    nextCursor: prefix.length,
  };
}

/**
 * Removes an explicit page-break separator located on the current line or immediately
 * adjacent (within one blank line) to the cursor, joining neighboring poems back together.
 */
export function removePageBreakNearCursor(
  rawText: string,
  cursorPos: number,
  delimiter?: string | null
): { nextText: string; nextCursor: number; removed: boolean } {
  if (!rawText) return { nextText: rawText, nextCursor: 0, removed: false };
  const safeCursor = Math.max(0, Math.min(rawText.length, cursorPos));
  const { lineRe } = buildSeparatorLineRegex(delimiter);

  const lines: Array<{ start: number; end: number; text: string }> = [];
  let pos = 0;
  while (pos <= rawText.length) {
    const nl = rawText.indexOf('\n', pos);
    if (nl === -1) {
      lines.push({ start: pos, end: rawText.length, text: rawText.slice(pos) });
      break;
    }
    lines.push({ start: pos, end: nl, text: rawText.slice(pos, nl) });
    pos = nl + 1;
  }

  let currentLineIdx = lines.findIndex((l) => safeCursor >= l.start && safeCursor <= l.end);
  if (currentLineIdx < 0) currentLineIdx = lines.length - 1;

  const isSep = (idx: number) =>
    idx >= 0 && idx < lines.length && lineRe.test(lines[idx].text);

  let targetIdx = -1;
  if (isSep(currentLineIdx)) {
    targetIdx = currentLineIdx;
  } else {
    // Check nearest separator separated only by empty lines above or below
    for (const dir of [-1, 1]) {
      let idx = currentLineIdx + dir;
      while (idx >= 0 && idx < lines.length && lines[idx].text.trim() === '') {
        idx += dir;
      }
      if (isSep(idx)) {
        targetIdx = idx;
        break;
      }
    }
  }

  if (targetIdx < 0) {
    return { nextText: rawText, nextCursor: safeCursor, removed: false };
  }

  const sepLine = lines[targetIdx];
  const before = rawText.slice(0, sepLine.start).replace(/[ \t\n]+$/, '');
  const after = rawText.slice(sepLine.end).replace(/^[ \t\n]+/, '');
  const joiner = before.length > 0 && after.length > 0 ? '\n\n' : '';
  const nextText = `${before}${joiner}${after}`;
  const nextCursor = before.length + (joiner ? 1 : 0);

  return { nextText, nextCursor, removed: true };
}

/**
 * Splits a manuscript into blocks with exact character ranges.
 * - When a custom non-default delimiter is provided (e.g. `///`, `###`, `PAGE`),
 *   splits strictly on standalone lines matching that escaped delimiter whenever present.
 * - Otherwise preserves default behavior (`---`, `***`, `===`, `\f`, Markdown headings, triple newlines).
 */
export function parseManuscriptBlocksWithRanges(
  rawText: string,
  delimiter?: string | null
): ManuscriptBlock[] {
  if (!rawText.trim()) return [];
  const normalized = rawText.replace(/\r\n?/g, '\n');

  const { splitRe, testRe, custom } = buildSeparatorLineRegex(delimiter);
  const headingRegex = /(?:^|\n)(?=#{1,3}\s+)/g;
  const tripleNlRegex = /\n{3,}/g;

  const findSplitRanges = (re: RegExp, input: string): Array<{ start: number; end: number }> => {
    const ranges: Array<{ start: number; end: number }> = [];
    let lastEnd = 0;
    let match: RegExpExecArray | null = re.exec(input);
    while (match !== null) {
      const segStart = lastEnd;
      const segEnd = match.index;
      if (segEnd > segStart && input.slice(segStart, segEnd).trim()) {
        ranges.push({ start: segStart, end: segEnd });
      }
      lastEnd = match.index + match[0].length;
      if (match[0].length === 0) re.lastIndex += 1;
      match = re.exec(input);
    }
    if (lastEnd < input.length && input.slice(lastEnd).trim()) {
      ranges.push({ start: lastEnd, end: input.length });
    }
    return ranges;
  };

  let rawRanges: Array<{ start: number; end: number }>;
  const hasExplicit = testRe.test(normalized);
  if (hasExplicit) {
    const outerRanges = findSplitRanges(splitRe, normalized);
    if (custom) {
      rawRanges = outerRanges;
    } else {
      rawRanges = [];
      for (const outer of outerRanges) {
        const chunk = normalized.slice(outer.start, outer.end);
        if (chunk.includes('\n#')) {
          const sub = findSplitRanges(new RegExp(headingRegex.source, 'g'), chunk);
          if (sub.length > 0) {
            for (const s of sub) {
              rawRanges.push({ start: outer.start + s.start, end: outer.start + s.end });
            }
            continue;
          }
        }
        rawRanges.push(outer);
      }
    }
  } else if (!custom && /^#{1,3}\s+/m.test(normalized)) {
    rawRanges = findSplitRanges(headingRegex, normalized);
  } else if (!custom) {
    rawRanges = findSplitRanges(tripleNlRegex, normalized);
  } else {
    // Custom delimiter specified, not yet found in text: keep as single block
    rawRanges = [{ start: 0, end: normalized.length }];
  }

  const blocks: ManuscriptBlock[] = [];
  for (const range of rawRanges) {
    const slice = normalized.slice(range.start, range.end);
    const parsed = parseSinglePoemBlock(slice);
    if (!parsed) continue;
    blocks.push({
      index: blocks.length,
      start: range.start,
      end: range.end,
      poem: parsed,
      raw: slice.trim(),
    });
  }
  return blocks;
}

export function findActiveManuscriptBlockIndex(
  blocks: ManuscriptBlock[],
  cursorPos: number
): number {
  if (blocks.length === 0) return -1;
  for (const b of blocks) {
    if (cursorPos >= b.start && cursorPos <= b.end) return b.index;
  }
  // If cursor is on a separator between two blocks, highlight the nearest preceding block
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (cursorPos >= blocks[i].end) return blocks[i].index;
  }
  return 0;
}

/**
 * Normalizes a manuscript to explicit separators (default `---` or custom delimiter).
 */
export function normalizeManuscriptSeparators(rawText: string, delimiter?: string | null): string {
  const blocks = parseManuscriptBlocksWithRanges(rawText, delimiter);
  if (blocks.length === 0) return '';
  return blocks.map((b) => b.raw).join(`\n\n${normalizeBreakDelimiter(delimiter)}\n\n`);
}

/**
 * Merges block at `blockIndex` with the previous block (index - 1) using explicit separators.
 */
export function mergeManuscriptBlockWithPrevious(
  rawText: string,
  blockIndex: number,
  delimiter?: string | null
): { nextText: string; merged: boolean } {
  const blocks = parseManuscriptBlocksWithRanges(rawText, delimiter);
  if (blockIndex <= 0 || blockIndex >= blocks.length) {
    return { nextText: rawText, merged: false };
  }
  const custom = isCustomDelimiter(delimiter);
  const sep = normalizeBreakDelimiter(delimiter);
  const raws = blocks.map((b) => b.raw);
  // Demote leading Markdown headings (# / ## / ###) only in default mode so auto-heading splitting
  // inside default `---` chunks does not immediately split the two merged poems back apart.
  const absorbed = custom ? raws[blockIndex] : raws[blockIndex].replace(/^(#{1,3})\s+/gm, '');
  const mergedChunk = `${raws[blockIndex - 1]}\n\n${absorbed}`;
  const nextRaws = [
    ...raws.slice(0, blockIndex - 1),
    mergedChunk,
    ...raws.slice(blockIndex + 1),
  ];
  return {
    nextText: nextRaws.join(`\n\n${sep}\n\n`),
    merged: true,
  };
}

/**
 * Serializes existing interior poem pages (pp. 5 .. N-2) back into a continuous editable
 * manuscript separated by `---`, preserving `# Title`, `> Epigraph`, body, and footer note.
 */
export function serializeProjectPoemsToManuscript(project: ChapbookProject): string {
  const interior = project.pages.slice(4, Math.max(4, project.pages.length - 2));
  const chunks: string[] = [];

  for (const p of interior) {
    const hasContent =
      p.title.trim().length > 0 ||
      p.epigraph.trim().length > 0 ||
      p.body.trim().length > 0 ||
      p.footerNote.trim().length > 0;
    if (!hasContent) continue;

    const parts: string[] = [];
    if (p.title.trim()) parts.push(`# ${p.title.trim()}`);
    if (p.epigraph.trim()) {
      parts.push(
        p.epigraph
          .trim()
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n')
      );
    }
    if (p.body.trim()) parts.push(p.body.trimEnd());
    if (p.footerNote.trim()) parts.push(`*${p.footerNote.trim()}*`);
    chunks.push(parts.join('\n\n'));
  }

  return chunks.join('\n\n---\n\n');
}

