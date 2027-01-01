import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
  convertMillimetersToTwip,
} from 'docx';
import type { ChapbookPage, ChapbookProject, PageIllustration } from '../types/chapbook';
import { computePrintGeometry, resolvePageMargins, resolvePageStyle } from './imposition';

function cleanHex(hex: string | undefined, fallback = '1D1B18'): string {
  if (!hex) return fallback;
  const raw = hex.trim().replace(/^#/, '');
  if (raw.length === 3) {
    return `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`.toUpperCase();
  }
  if (raw.length >= 6) {
    return raw.slice(0, 6).toUpperCase();
  }
  return fallback;
}

function mapAlignment(align: 'left' | 'center' | 'right') {
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'right') return AlignmentType.RIGHT;
  return AlignmentType.LEFT;
}

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; type: 'png' | 'jpg' } | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
  if (!match) return null;
  const subtype = match[1].toLowerCase() === 'png' ? 'png' : 'jpg';
  const base64 = match[2];
  try {
    if (typeof atob === 'function') {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return { bytes, type: subtype };
    }
    const buf = Buffer.from(base64, 'base64');
    return { bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), type: subtype };
  } catch {
    return null;
  }
}

function buildIllustrationParagraph(
  illustration: PageIllustration,
  contentWidthMm: number,
  contentHeightMm: number,
  pageBreakBefore: boolean
): Paragraph | null {
  const decoded = decodeDataUrl(illustration.dataUrl);
  if (!decoded) return null;

  const scale = Math.max(0.2, Math.min(1, illustration.scalePercent / 100));
  const aspect =
    illustration.naturalWidth > 0 && illustration.naturalHeight > 0
      ? illustration.naturalHeight / illustration.naturalWidth
      : 1;
  let widthMm = contentWidthMm * scale;
  let heightMm = widthMm * aspect;
  const maxHeightMm = contentHeightMm * 0.44;
  if (heightMm > maxHeightMm) {
    heightMm = maxHeightMm;
    widthMm = heightMm / aspect;
  }

  const mmToPx = 96 / 25.4;
  const widthPx = Math.max(24, Math.round(widthMm * mmToPx));
  const heightPx = Math.max(24, Math.round(heightMm * mmToPx));

  return new Paragraph({
    alignment: AlignmentType.CENTER,
    pageBreakBefore,
    spacing: { before: 80, after: 120 },
    children: [
      new ImageRun({
        type: decoded.type,
        data: decoded.bytes,
        transformation: {
          width: widthPx,
          height: heightPx,
        },
        altText: {
          name: 'Иллюстрация',
          title: illustration.caption || 'Иллюстрация',
          description: illustration.caption || 'Иллюстрация полосы сборника',
        },
      }),
    ],
  });
}

function buildPageParagraphs(
  page: ChapbookPage,
  project: ChapbookProject,
  contentWidthMm: number,
  contentHeightMm: number,
  isFirstPage: boolean
): Paragraph[] {
  const style = resolvePageStyle(page, project.settings);
  const alignment = mapAlignment(style.align);
  const font = style.fontFamily || project.settings.defaultFont || 'Georgia';
  const color = cleanHex(style.textColor, '1D1B18');
  const accentColor = cleanHex(style.accentColor, 'A64624');
  const halfPts = (pt: number) => Math.max(7, Math.round(pt * 2));
  const lineSpacingTwip = Math.round(style.fontSizePt * 20 * style.lineHeight);

  const paragraphs: Paragraph[] = [];
  let needsBreak = !isFirstPage;

  const takeBreak = () => {
    const val = needsBreak;
    needsBreak = false;
    return val;
  };

  if (page.illustration && page.illustration.placement === 'top') {
    const imgPara = buildIllustrationParagraph(
      page.illustration,
      contentWidthMm,
      contentHeightMm,
      takeBreak()
    );
    if (imgPara) paragraphs.push(imgPara);
  }

  if (page.title.trim()) {
    paragraphs.push(
      new Paragraph({
        heading:
          page.kind === 'cover' || page.kind === 'title'
            ? HeadingLevel.HEADING_1
            : HeadingLevel.HEADING_2,
        alignment,
        pageBreakBefore: takeBreak(),
        spacing: {
          before: page.kind === 'cover' || page.kind === 'title' ? 240 : 60,
          after: 140,
        },
        children: [
          new TextRun({
            text: page.title.trim(),
            font: style.headingFontFamily || font,
            size: halfPts(style.titleFontSizePt),
            bold: page.kind === 'cover' || page.kind === 'title',
            color: page.kind === 'cover' ? accentColor : color,
          }),
        ],
      })
    );
  }

  if (page.epigraph.trim()) {
    const epigraphLines = page.epigraph.split('\n');
    paragraphs.push(
      new Paragraph({
        alignment,
        pageBreakBefore: takeBreak(),
        spacing: { before: 40, after: 140, line: Math.round(style.fontSizePt * 20 * 1.32) },
        children: epigraphLines.flatMap((line, idx) => [
          ...(idx > 0 ? [new TextRun({ break: 1, font, size: halfPts(style.fontSizePt * 0.88) })] : []),
          new TextRun({
            text: line,
            font,
            size: halfPts(Math.max(3.5, style.fontSizePt * 0.88)),
            italics: true,
            color,
          }),
        ]),
      })
    );
  }

  if (page.body.trim()) {
    const stanzas = page.body.split(/\n{2,}/);
    for (let s = 0; s < stanzas.length; s += 1) {
      const lines = stanzas[s].split('\n');
      paragraphs.push(
        new Paragraph({
          alignment,
          pageBreakBefore: takeBreak(),
          spacing: {
            before: s === 0 ? 40 : 0,
            after: s < stanzas.length - 1 ? Math.round(style.fontSizePt * 14) : 120,
            line: lineSpacingTwip,
          },
          children: lines.flatMap((line, idx) => [
            ...(idx > 0 ? [new TextRun({ break: 1, font, size: halfPts(style.fontSizePt) })] : []),
            new TextRun({
              text: line,
              font,
              size: halfPts(style.fontSizePt),
              color,
            }),
          ]),
        })
      );
    }
  }

  if (page.illustration && page.illustration.placement === 'bottom') {
    const imgPara = buildIllustrationParagraph(
      page.illustration,
      contentWidthMm,
      contentHeightMm,
      takeBreak()
    );
    if (imgPara) paragraphs.push(imgPara);
  }

  if (page.footerNote.trim()) {
    paragraphs.push(
      new Paragraph({
        alignment,
        pageBreakBefore: takeBreak(),
        spacing: { before: 120, after: 40 },
        children: [
          new TextRun({
            text: page.footerNote.trim(),
            font,
            size: halfPts(Math.max(3.5, style.fontSizePt * 0.84)),
            italics: true,
            color: cleanHex(style.textColor, '555555'),
          }),
        ],
      })
    );
  }

  if (paragraphs.length === 0) {
    paragraphs.push(
      new Paragraph({
        pageBreakBefore: takeBreak(),
        children: [new TextRun({ text: '' })],
      })
    );
  }

  return paragraphs;
}

export function buildChapbookDocxDocument(project: ChapbookProject): Document {
  const geom = computePrintGeometry(project.settings, { includeBleed: false });
  const { settings } = project;

  const sections: Array<{
    properties: {
      page: {
        size: { width: number; height: number };
        margin: { top: number; bottom: number; left: number; right: number };
      };
    };
    children: Paragraph[];
  }> = [];

  let currentKey = '';
  let currentChildren: Paragraph[] = [];
  let currentMargins = resolvePageMargins({ style: {} }, settings);

  const flushSection = () => {
    if (currentChildren.length === 0) return;
    sections.push({
      properties: {
        page: {
          size: {
            width: convertMillimetersToTwip(geom.pageWidthMm),
            height: convertMillimetersToTwip(geom.pageHeightMm),
          },
          margin: {
            top: convertMillimetersToTwip(currentMargins.topMm),
            bottom: convertMillimetersToTwip(currentMargins.bottomMm),
            left: convertMillimetersToTwip(currentMargins.innerMm),
            right: convertMillimetersToTwip(currentMargins.outerMm),
          },
        },
      },
      children: currentChildren,
    });
    currentChildren = [];
  };

  for (let i = 0; i < project.pages.length; i += 1) {
    const pg = project.pages[i];
    const m = resolvePageMargins(pg, settings);
    const key = `${m.topMm}|${m.bottomMm}|${m.innerMm}|${m.outerMm}`;
    const isFirstInSection = key !== currentKey;
    if (isFirstInSection) {
      flushSection();
      currentKey = key;
      currentMargins = m;
    }
    const contentWidthMm = Math.max(18, geom.pageWidthMm - m.innerMm - m.outerMm);
    const contentHeightMm = Math.max(20, geom.pageHeightMm - m.topMm - m.bottomMm);
    currentChildren.push(
      ...buildPageParagraphs(pg, project, contentWidthMm, contentHeightMm, isFirstInSection)
    );
  }
  flushSection();

  return new Document({
    creator: project.author || 'Строфа',
    title: project.title || 'Поэтический сборник',
    description: project.subtitle || 'Свёрстано в студии «Строфа»',
    sections,
  });
}

/**
 * Generates an editable OOXML Word (.docx) file preserving exact physical page size (A5–A9 / custom),
 * margins, poem titles, epigraphs, stanza structure, fonts, colors, alignments, and illustrations.
 */
export async function exportChapbookToDocx(project: ChapbookProject): Promise<Blob> {
  const doc = buildChapbookDocxDocument(project);
  return Packer.toBlob(doc);
}

export async function exportChapbookToDocxBytes(project: ChapbookProject): Promise<Uint8Array> {
  const doc = buildChapbookDocxDocument(project);
  const buf = await Packer.toBuffer(doc);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}
