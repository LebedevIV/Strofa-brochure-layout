import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import { unzlibSync } from 'fflate';
import type { ChapbookProject, PdfExportOptions } from '../types/chapbook';

export const EMBEDDED_PROJECT_FILENAME = 'strofa_project.json';
export const MM_TO_PT = 72 / 25.4;
export const PT_TO_MM = 25.4 / 72;

export const A4_LANDSCAPE_MM = { width: 297, height: 210 } as const;
export const A4_PORTRAIT_MM = { width: 210, height: 297 } as const;

export interface NupGridLayout {
  sheetWidthMm: number;
  sheetHeightMm: number;
  orientation: 'landscape' | 'portrait';
  cols: number;
  rows: number;
  perSheet: number;
  cellWidthMm: number;
  cellHeightMm: number;
  gapMm: number;
  marginMm: number;
  offsetXMm: number;
  offsetYMm: number;
}

export interface ProjectArchiveEnvelope {
  schemaVersion: 1;
  app: 'strofa';
  exportedAtIso: string;
  pdfPageCount: number;
  project: ChapbookProject;
}

export interface ExtractedPdfProject {
  project: ChapbookProject;
  exportedAtIso: string | null;
  pdfModifiedAtIso: string | null;
  wasModifiedExternally: boolean;
  warnings: string[];
}

/**
 * Computes the optimal N-up grid for placing multiple booklet spread PDF pages onto A4 sheets.
 * Defaults to A4 landscape (297x210 mm) for duplex-imposed spreads so short-edge (mirror X)
 * and long-edge (mirror Y + 180deg) printer flips stay physically exact.
 */
export function computeNupGrid(
  cellWidthMm: number,
  cellHeightMm: number,
  options?: {
    marginMm?: number;
    gapMm?: number;
    forceLandscape?: boolean;
  }
): NupGridLayout {
  const marginMm = options?.marginMm ?? 6;
  const gapMm = options?.gapMm ?? 3;
  const safeW = Math.max(10, cellWidthMm);
  const safeH = Math.max(10, cellHeightMm);

  const buildCandidate = (
    sheetW: number,
    sheetH: number,
    orientation: 'landscape' | 'portrait'
  ): NupGridLayout => {
    const availW = Math.max(1, sheetW - marginMm * 2);
    const availH = Math.max(1, sheetH - marginMm * 2);
    const cols = Math.max(1, Math.floor((availW + gapMm) / (safeW + gapMm)));
    const rows = Math.max(1, Math.floor((availH + gapMm) / (safeH + gapMm)));
    const fits = safeW <= availW && safeH <= availH;
    const finalCols = fits ? cols : 1;
    const finalRows = fits ? rows : 1;
    const gridW = finalCols * safeW + (finalCols - 1) * gapMm;
    const gridH = finalRows * safeH + (finalRows - 1) * gapMm;
    return {
      sheetWidthMm: sheetW,
      sheetHeightMm: sheetH,
      orientation,
      cols: finalCols,
      rows: finalRows,
      perSheet: fits ? finalCols * finalRows : 1,
      cellWidthMm: safeW,
      cellHeightMm: safeH,
      gapMm,
      marginMm,
      offsetXMm: Math.max(0, (sheetW - gridW) / 2),
      offsetYMm: Math.max(0, (sheetH - gridH) / 2),
    };
  };

  const landscape = buildCandidate(A4_LANDSCAPE_MM.width, A4_LANDSCAPE_MM.height, 'landscape');
  if (options?.forceLandscape !== false) {
    return landscape;
  }
  const portrait = buildCandidate(A4_PORTRAIT_MM.width, A4_PORTRAIT_MM.height, 'portrait');
  return portrait.perSheet > landscape.perSheet ? portrait : landscape;
}

/**
 * Post-processes a jsPDF output buffer via pdf-lib:
 * 1) Optionally composes multiple duplex spreads onto A4 sheets (N-up) with pure vector fidelity
 *    and mirrored front/back coordinates for exact duplex printing.
 * 2) Optionally embeds `strofa_project.json` inside the PDF (/EmbeddedFiles) for full round-trip editing.
 */
export async function attachProjectAndApplyNup(
  sourcePdfBytes: Uint8Array,
  project: ChapbookProject,
  options: PdfExportOptions
): Promise<Uint8Array> {
  const shouldNup =
    Boolean(options.nupOnA4) && options.mode === 'duplex-imposed';
  const shouldEmbed = options.embedProjectSource !== false;

  if (!shouldNup && !shouldEmbed) {
    return sourcePdfBytes;
  }

  const srcDoc = await PDFDocument.load(sourcePdfBytes);
  let targetDoc: PDFDocument = srcDoc;
  let appliedGrid: NupGridLayout | null = null;

  if (shouldNup && srcDoc.getPageCount() >= 2) {
    const firstSize = srcDoc.getPage(0).getSize();
    const cellWMm = firstSize.width * PT_TO_MM;
    const cellHMm = firstSize.height * PT_TO_MM;
    const grid = computeNupGrid(cellWMm, cellHMm, {
      marginMm: 6,
      gapMm: 3,
      forceLandscape: true,
    });

    if (grid.perSheet >= 2) {
      appliedGrid = grid;
      const nupDoc = await PDFDocument.create();
      const labelFont = await nupDoc.embedFont(StandardFonts.Helvetica);

      const pageCount = srcDoc.getPageCount();
      const sheetPairCount = Math.floor(pageCount / 2);
      const a4WPt = grid.sheetWidthMm * MM_TO_PT;
      const a4HPt = grid.sheetHeightMm * MM_TO_PT;
      const cellWPt = grid.cellWidthMm * MM_TO_PT;
      const cellHPt = grid.cellHeightMm * MM_TO_PT;
      const gapPt = grid.gapMm * MM_TO_PT;
      const offsetXPt = grid.offsetXMm * MM_TO_PT;
      const offsetYPt = grid.offsetYMm * MM_TO_PT;

      const embeddedPages = await nupDoc.embedPages(srcDoc.getPages());

      for (let groupStart = 0; groupStart < sheetPairCount; groupStart += grid.perSheet) {
        const groupEnd = Math.min(sheetPairCount, groupStart + grid.perSheet);
        const frontSheet = nupDoc.addPage([a4WPt, a4HPt]);
        const backSheet = nupDoc.addPage([a4WPt, a4HPt]);

        for (let s = groupStart; s < groupEnd; s += 1) {
          const slotIdx = s - groupStart;
          const col = slotIdx % grid.cols;
          const row = Math.floor(slotIdx / grid.cols);

          const frontX = offsetXPt + col * (cellWPt + gapPt);
          const frontY = a4HPt - offsetYPt - (row + 1) * cellHPt - row * gapPt;

          // Match duplex flip axis exactly:
          // - short-edge flip (left-to-right book turn) mirrors columns (X)
          // - long-edge flip (bottom-to-top calendar turn, paired with 180deg rotated spread) mirrors rows (Y)
          const backCol = options.duplexFlip === 'short-edge' ? grid.cols - 1 - col : col;
          const backRow = options.duplexFlip === 'long-edge' ? grid.rows - 1 - row : row;
          const backX = offsetXPt + backCol * (cellWPt + gapPt);
          const backY = a4HPt - offsetYPt - (backRow + 1) * cellHPt - backRow * gapPt;

          const frontEmbedded = embeddedPages[s * 2];
          const backEmbedded = embeddedPages[s * 2 + 1];

          frontSheet.drawPage(frontEmbedded, {
            x: frontX,
            y: frontY,
            width: cellWPt,
            height: cellHPt,
          });
          backSheet.drawPage(backEmbedded, {
            x: backX,
            y: backY,
            width: cellWPt,
            height: cellHPt,
          });

          // Subtle dashed cut frame around each imposed spread cell
          const cutColor = rgb(0.55, 0.55, 0.55);
          frontSheet.drawRectangle({
            x: frontX,
            y: frontY,
            width: cellWPt,
            height: cellHPt,
            borderColor: cutColor,
            borderWidth: 0.35,
            borderDashArray: [3, 2],
            opacity: 0,
            borderOpacity: 0.75,
          });
          backSheet.drawRectangle({
            x: backX,
            y: backY,
            width: cellWPt,
            height: cellHPt,
            borderColor: cutColor,
            borderWidth: 0.35,
            borderDashArray: [3, 2],
            opacity: 0,
            borderOpacity: 0.75,
          });
        }

        const slug = `A4 N-up ${grid.cols}x${grid.rows} | Sheets ${groupStart + 1}-${groupEnd}/${sheetPairCount} | Flip: ${options.duplexFlip}`;
        const labelColor = rgb(0.42, 0.42, 0.42);
        frontSheet.drawText(`${slug} | FRONT`, {
          x: 6 * MM_TO_PT,
          y: 2.3 * MM_TO_PT,
          size: 6,
          font: labelFont,
          color: labelColor,
        });
        backSheet.drawText(`${slug} | BACK`, {
          x: 6 * MM_TO_PT,
          y: 2.3 * MM_TO_PT,
          size: 6,
          font: labelFont,
          color: labelColor,
        });
      }

      // If odd trailing page exists, preserve it verbatim
      if (pageCount % 2 === 1) {
        const tailPage = nupDoc.addPage([cellWPt, cellHPt]);
        tailPage.drawPage(embeddedPages[pageCount - 1], {
          x: 0,
          y: 0,
          width: cellWPt,
          height: cellHPt,
        });
      }

      targetDoc = nupDoc;
    }
  }

  const now = new Date();
  targetDoc.setTitle(project.title || 'Chapbook');
  targetDoc.setAuthor(project.author || '');
  targetDoc.setSubject(
    appliedGrid
      ? `Strofa N-up A4 (${appliedGrid.cols}x${appliedGrid.rows}) chapbook`
      : 'Strofa poetry chapbook'
  );
  targetDoc.setCreator('Strofa Chapbook Studio');
  targetDoc.setProducer('Strofa + pdf-lib');
  targetDoc.setCreationDate(now);
  targetDoc.setModificationDate(now);

  if (shouldEmbed) {
    const envelope: ProjectArchiveEnvelope = {
      schemaVersion: 1,
      app: 'strofa',
      exportedAtIso: now.toISOString(),
      pdfPageCount: targetDoc.getPageCount(),
      project: { ...project, isCloud: false },
    };
    const jsonBytes = new TextEncoder().encode(JSON.stringify(envelope));
    await targetDoc.attach(jsonBytes, EMBEDDED_PROJECT_FILENAME, {
      mimeType: 'application/json',
      description: 'Strofa chapbook project source archive (open back in Strofa to edit)',
      creationDate: now,
      modificationDate: now,
    });
  }

  return targetDoc.save();
}

function decodePdfStringValue(val: unknown): string {
  if (val instanceof PDFString) return val.decodeText();
  if (val instanceof PDFHexString) return val.decodeText();
  return '';
}

function isFlateEncoded(dict: PDFDict): boolean {
  const filter = dict.lookup(PDFName.of('Filter'));
  if (filter instanceof PDFName) {
    return filter.asString() === '/FlateDecode';
  }
  if (filter instanceof PDFArray) {
    for (let i = 0; i < filter.size(); i += 1) {
      const item = filter.lookup(i);
      if (item instanceof PDFName && item.asString() === '/FlateDecode') return true;
    }
  }
  return false;
}

function findFileSpecInNameTree(
  node: PDFDict | undefined,
  targetName: string
): PDFDict | null {
  if (!node) return null;

  const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
  if (names) {
    for (let i = 0; i + 1 < names.size(); i += 2) {
      const key = decodePdfStringValue(names.lookup(i));
      const spec = names.lookupMaybe(i + 1, PDFDict);
      if (!spec) continue;
      const uf = decodePdfStringValue(spec.lookup(PDFName.of('UF')));
      const f = decodePdfStringValue(spec.lookup(PDFName.of('F')));
      if (
        key.toLowerCase() === targetName.toLowerCase() ||
        uf.toLowerCase() === targetName.toLowerCase() ||
        f.toLowerCase() === targetName.toLowerCase()
      ) {
        return spec;
      }
    }
  }

  const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
  if (kids) {
    for (let i = 0; i < kids.size(); i += 1) {
      const kid = kids.lookupMaybe(i, PDFDict);
      const found = findFileSpecInNameTree(kid, targetName);
      if (found) return found;
    }
  }

  return null;
}

/**
 * Extracts an embedded `strofa_project.json` source archive from a Smart PDF exported by Strofa.
 * Detects whether the PDF was modified externally (e.g. edited visually in Adobe Acrobat / Preview).
 */
export async function extractProjectFromPdfBytes(
  pdfBytes: Uint8Array
): Promise<ExtractedPdfProject> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    throw new Error('Не удалось прочитать PDF-файл: возможно, он повреждён или защищён паролем.');
  }

  const namesDict = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const embeddedFilesTree = namesDict?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  const fileSpec = findFileSpecInNameTree(embeddedFilesTree, EMBEDDED_PROJECT_FILENAME);

  if (!fileSpec) {
    throw new Error(
      'В этом PDF нет встроенного исходника проекта «Строфы» (strofa_project.json). Экспортируйте PDF с включённой опцией «Встроить исходник проекта» или откройте файл .json.'
    );
  }

  const efDict = fileSpec.lookupMaybe(PDFName.of('EF'), PDFDict);
  const streamObj =
    efDict?.lookup(PDFName.of('UF')) ?? efDict?.lookup(PDFName.of('F'));

  if (!(streamObj instanceof PDFRawStream)) {
    throw new Error('Встроенный исходник проекта в PDF имеет неподдерживаемый формат потока.');
  }

  const rawBytes = streamObj.getContents();
  let jsonBytes: Uint8Array = rawBytes;
  if (isFlateEncoded(streamObj.dict)) {
    try {
      jsonBytes = unzlibSync(rawBytes);
    } catch {
      throw new Error('Не удалось распаковать встроенный файл проекта из PDF.');
    }
  }

  let parsed: unknown;
  try {
    const jsonText = new TextDecoder('utf-8').decode(jsonBytes);
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Встроенный исходник strofa_project.json повреждён и не является корректным JSON.');
  }

  let project: ChapbookProject | null = null;
  let exportedAtIso: string | null = null;

  if (
    parsed &&
    typeof parsed === 'object' &&
    'project' in parsed &&
    (parsed as ProjectArchiveEnvelope).project
  ) {
    const env = parsed as ProjectArchiveEnvelope;
    project = env.project;
    exportedAtIso = typeof env.exportedAtIso === 'string' ? env.exportedAtIso : null;
  } else if (parsed && typeof parsed === 'object' && 'settings' in parsed && 'pages' in parsed) {
    project = parsed as ChapbookProject;
  }

  if (
    !project ||
    !project.settings ||
    !Array.isArray(project.pages) ||
    project.pages.length < 4
  ) {
    throw new Error('Встроенные данные проекта внутри PDF неполны.');
  }

  const warnings: string[] = [];
  let pdfModifiedAtIso: string | null = null;
  let wasModifiedExternally = false;

  try {
    const modDate = doc.getModificationDate();
    if (modDate) {
      pdfModifiedAtIso = modDate.toISOString();
      if (exportedAtIso) {
        const expMs = Date.parse(exportedAtIso);
        const modMs = modDate.getTime();
        // Tolerance of 2 minutes to avoid false positives from clock rounding during export
        if (Number.isFinite(expMs) && modMs - expMs > 120_000) {
          wasModifiedExternally = true;
          warnings.push(
            'PDF был изменён во внешнем редакторе после экспорта. Визуальные правки в PDF не переносятся обратно в проект — восстановится исходный макет на момент экспорта.'
          );
        }
      }
    }
  } catch {
    // Missing or malformed ModDate is harmless
  }

  return {
    project: {
      ...project,
      isCloud: false,
      updatedAtMs: Date.now(),
    },
    exportedAtIso,
    pdfModifiedAtIso,
    wasModifiedExternally,
    warnings,
  };
}
