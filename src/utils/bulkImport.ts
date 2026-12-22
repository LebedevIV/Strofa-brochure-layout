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
  mode: 'replace-poems' | 'append'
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
  const targetSheetCount = Math.max(
    project.settings.sheetCount,
    calculateSheetCountFromPages(requiredTotalPages)
  );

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
