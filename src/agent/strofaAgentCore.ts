import {
  CHAPBOOK_FONTS,
  PAPER_FORMATS,
  PAPER_TINTS,
  type BookletSettings,
  type ChapbookPage,
  type ChapbookProject,
  type DuplexMethod,
  type DuplexPageOrder,
  type PageKind,
  type PageStyleOverrides,
  type PaperFormatId,
  type PdfExportOptions,
  type PrintSideFilter,
  type WorkspaceTab,
} from '../types/chapbook';
import {
  calculateSaddleStitchImposition,
  computePrintGeometry,
  getRecommendedSettingsForFormat,
  sanitizePageStyle,
} from '../utils/imposition';
import {
  applyImportedPoemsToProject,
  parseBulkPoemsFromText,
} from '../utils/bulkImport';
import { runPreflightChecks } from '../utils/preflight';
import { computeNupGrid } from '../utils/pdfProjectArchive';
import {
  AGENT_TOOL_DEFINITIONS,
  buildAgentManifest,
  STROFA_AGENT_API_VERSION,
  STROFA_AGENT_PROTOCOL,
  validateToolArgs,
  type AgentManifest,
  type AgentToolDefinition,
} from './toolDefinitions';

export interface AgentExportOutcome {
  format: string;
  filename: string;
  sizeBytes?: number;
  downloaded?: boolean;
  printed?: boolean;
  fallbackToDownload?: boolean;
  notes?: string;
}

export interface AgentSyncSummary {
  state: 'local' | 'synced' | 'pending' | 'conflict' | 'offline';
  linkedToCloud: boolean;
  dirtyPagesCount: number;
  metaDirty: boolean;
  conflictCount: number;
  online: boolean;
}

export interface StrofaAgentHost {
  getProject: () => ChapbookProject;
  getUiState: () => {
    activeTab: WorkspaceTab;
    activePageNumber: number;
    isDark: boolean;
    canUndo: boolean;
    canRedo: boolean;
    isCloud: boolean;
    isStandalone: boolean;
    sync?: AgentSyncSummary;
  };
  updateProjectMeta: (patch: { title?: string; author?: string }) => void;
  updateSettings: (patch: Partial<BookletSettings>) => void;
  changeSheetCount: (sheetCount: number) => void;
  updatePage: (pageNumber: number, patch: Partial<ChapbookPage>) => void;
  resetPageStyle: (pageNumber: number) => void;
  applyBulkImport: (nextProject: ChapbookProject, summaryText: string) => void;
  createProject: (params: {
    mode: 'empty' | 'demo';
    title: string;
    author: string;
    formatId: PaperFormatId;
    sheetCount: number;
    saveSnapshotFirst: boolean;
  }) => void;
  createSnapshot: (label: string) => void;
  undo: () => void;
  redo: () => void;
  navigate: (params: {
    tab?: WorkspaceTab;
    pageNumber?: number;
    theme?: 'dark' | 'light';
    openExportTab?: 'pdf' | 'docx' | 'html';
  }) => void;
  exportFile: (params: {
    format: 'smart-pdf' | 'single-pages-pdf' | 'print-pdf' | 'docx' | 'json' | 'standalone-html';
    download: boolean;
    pdfOptions: PdfExportOptions;
  }) => Promise<AgentExportOutcome>;
}

export interface AgentCallSuccess {
  ok: true;
  tool: string;
  result: unknown;
}

export interface AgentCallFailure {
  ok: false;
  tool: string;
  error: {
    code: 'UNKNOWN_TOOL' | 'INVALID_ARGS' | 'NOT_FOUND' | 'EXECUTION_ERROR';
    message: string;
  };
}

export type AgentCallResponse = AgentCallSuccess | AgentCallFailure;

export interface AgentStateSnapshot {
  protocol: string;
  version: string;
  activeTab: WorkspaceTab;
  activePageNumber: number;
  isDark: boolean;
  canUndo: boolean;
  canRedo: boolean;
  isCloud: boolean;
  isStandalone: boolean;
  sync: AgentSyncSummary;
  project: {
    id: string;
    title: string;
    author: string;
    formatId: PaperFormatId;
    pageWidthMm: number;
    pageHeightMm: number;
    sheetWidthMm: number;
    sheetHeightMm: number;
    sheetCount: number;
    totalPages: number;
    bleedMm: number;
    maxCreepMm: number;
    updatedAtMs: number;
  };
}

export interface StrofaAgentController {
  readonly version: string;
  readonly protocol: string;
  listTools: () => readonly AgentToolDefinition[];
  getSchema: () => AgentManifest;
  getState: () => AgentStateSnapshot;
  call: (toolName: string, rawArgs?: unknown) => Promise<AgentCallResponse>;
  subscribe: (listener: (state: AgentStateSnapshot) => void) => () => void;
  notifyStateChange: () => void;
}

function summarizeProject(host: StrofaAgentHost): AgentStateSnapshot {
  const project = host.getProject();
  const ui = host.getUiState();
  const geom = computePrintGeometry(project.settings);
  const maxCreepMm = Math.max(
    0,
    (project.settings.sheetCount - 1) * project.settings.creepPerSheetMm
  );

  return {
    protocol: STROFA_AGENT_PROTOCOL,
    version: STROFA_AGENT_API_VERSION,
    activeTab: ui.activeTab,
    activePageNumber: ui.activePageNumber,
    isDark: ui.isDark,
    canUndo: ui.canUndo,
    canRedo: ui.canRedo,
    isCloud: ui.isCloud,
    isStandalone: ui.isStandalone,
    sync: ui.sync ?? {
      state: ui.isCloud ? 'synced' : 'local',
      linkedToCloud: ui.isCloud,
      dirtyPagesCount: 0,
      metaDirty: false,
      conflictCount: 0,
      online: true,
    },
    project: {
      id: project.id,
      title: project.title,
      author: project.author,
      formatId: project.settings.formatId,
      pageWidthMm: Number(geom.pageWidthMm.toFixed(2)),
      pageHeightMm: Number(geom.pageHeightMm.toFixed(2)),
      sheetWidthMm: Number(geom.sheetWidthMm.toFixed(2)),
      sheetHeightMm: Number(geom.sheetHeightMm.toFixed(2)),
      sheetCount: project.settings.sheetCount,
      totalPages: project.pages.length,
      bleedMm: project.settings.bleedMm,
      maxCreepMm: Number(maxCreepMm.toFixed(2)),
      updatedAtMs: project.updatedAtMs,
    },
  };
}

export function createStrofaAgentController(host: StrofaAgentHost): StrofaAgentController {
  const listeners = new Set<(state: AgentStateSnapshot) => void>();

  const notifyStateChange = () => {
    if (listeners.size === 0) return;
    const snap = summarizeProject(host);
    for (const listener of listeners) {
      try {
        listener(snap);
      } catch {
        // Isolate subscriber errors from studio runtime
      }
    }
  };

  const call = async (toolName: string, rawArgs?: unknown): Promise<AgentCallResponse> => {
    const validated = validateToolArgs(toolName, rawArgs);
    if (!validated.ok) {
      return {
        ok: false,
        tool: toolName,
        error: { code: validated.code, message: validated.message },
      };
    }

    const args = validated.args;

    try {
      const project = host.getProject();

      switch (toolName) {
        case 'get_format_catalog': {
          return {
            ok: true,
            tool: toolName,
            result: {
              formats: PAPER_FORMATS.map((f) => ({
                id: f.id,
                label: f.label,
                shortLabel: f.shortLabel,
                pageWidthMm: Number((f.sheetWidthMm / 2).toFixed(2)),
                pageHeightMm: f.sheetHeightMm,
                sheetWidthMm: f.sheetWidthMm,
                sheetHeightMm: f.sheetHeightMm,
                recommendedMarginsMm: f.recommendedMarginsMm,
                recommendedFontSizePt: f.recommendedFontSizePt,
                recommendedBleedMm: f.recommendedBleedMm,
              })),
              fonts: CHAPBOOK_FONTS.map((f) => ({ id: f.id, category: f.category })),
              paperTints: PAPER_TINTS,
            },
          };
        }

        case 'get_project_summary': {
          return { ok: true, tool: toolName, result: summarizeProject(host) };
        }

        case 'list_pages': {
          const fromPage = typeof args.fromPage === 'number' ? args.fromPage : 1;
          const toPage = typeof args.toPage === 'number' ? args.toPage : project.pages.length;
          const pages = project.pages
            .filter((p) => p.pageNumber >= fromPage && p.pageNumber <= toPage)
            .map((p) => ({
              pageNumber: p.pageNumber,
              kind: p.kind,
              title: p.title,
              bodyLength: p.body.length,
              hasIllustration: Boolean(p.illustration?.dataUrl),
              hasStyleOverrides: Object.keys(p.style || {}).length > 0,
            }));
          return { ok: true, tool: toolName, result: { totalPages: project.pages.length, pages } };
        }

        case 'get_page': {
          const num = args.pageNumber as number;
          const page = project.pages.find((p) => p.pageNumber === num);
          if (!page) {
            return {
              ok: false,
              tool: toolName,
              error: {
                code: 'NOT_FOUND',
                message: `Page ${num} does not exist (project has ${project.pages.length} pages).`,
              },
            };
          }
          return {
            ok: true,
            tool: toolName,
            result: {
              pageNumber: page.pageNumber,
              kind: page.kind,
              title: page.title,
              epigraph: page.epigraph,
              body: page.body,
              footerNote: page.footerNote,
              style: page.style,
              illustration: page.illustration
                ? {
                    placement: page.illustration.placement,
                    scalePercent: page.illustration.scalePercent,
                    opacity: page.illustration.opacity,
                    naturalWidth: page.illustration.naturalWidth,
                    naturalHeight: page.illustration.naturalHeight,
                    caption: page.illustration.caption || '',
                  }
                : null,
            },
          };
        }

        case 'get_imposition_plan': {
          const includeBleed = args.includeBleed !== false;
          const sheets = calculateSaddleStitchImposition(
            project.settings.sheetCount,
            project.settings.creepPerSheetMm
          );
          const geom = computePrintGeometry(project.settings);
          const bleed = includeBleed ? project.settings.bleedMm : 0;
          const cellWidthMm = geom.sheetWidthMm + bleed * 2;
          const cellHeightMm = geom.sheetHeightMm + bleed * 2;
          const a4Grid = computeNupGrid(cellWidthMm, cellHeightMm, {
            marginMm: 8,
            gapMm: 3,
            allowRotation: true,
          });
          return {
            ok: true,
            tool: toolName,
            result: {
              sheetCount: sheets.length,
              totalPages: project.pages.length,
              sheets,
              a4DuplexPlan: {
                fitsPerA4Sheet: a4Grid.perSheet,
                cols: a4Grid.cols,
                rows: a4Grid.rows,
                rotated90: a4Grid.rotated90,
                a4SheetsNeeded: Math.max(1, Math.ceil(sheets.length / Math.max(1, a4Grid.perSheet))),
              },
            },
          };
        }

        case 'run_preflight': {
          const renderEngine =
            args.renderEngine === 'raster' || args.renderEngine === 'vector'
              ? args.renderEngine
              : 'vector';
          const includeBleed = args.includeBleed !== false;
          const report = runPreflightChecks(project, { renderEngine, includeBleed });
          return { ok: true, tool: toolName, result: report };
        }

        case 'create_project': {
          const mode = args.mode as 'empty' | 'demo';
          const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Новый сборник';
          const author = typeof args.author === 'string' && args.author.trim() ? args.author.trim() : 'Автор';
          const formatId = (args.formatId as PaperFormatId) || 'a5-half';
          const sheetCount = typeof args.sheetCount === 'number' ? args.sheetCount : 4;
          const saveSnapshotFirst = args.saveSnapshotFirst !== false;
          host.createProject({ mode, title, author, formatId, sheetCount, saveSnapshotFirst });
          return {
            ok: true,
            tool: toolName,
            result: { created: true, mode, title, author, formatId, sheetCount, saveSnapshotFirst },
          };
        }

        case 'update_project_meta': {
          const patch: { title?: string; author?: string } = {};
          if (typeof args.title === 'string') patch.title = args.title;
          if (typeof args.author === 'string') patch.author = args.author;
          if (Object.keys(patch).length === 0) {
            return {
              ok: false,
              tool: toolName,
              error: { code: 'INVALID_ARGS', message: 'Provide title and/or author.' },
            };
          }
          host.updateProjectMeta(patch);
          return { ok: true, tool: toolName, result: { updated: patch } };
        }

        case 'set_format': {
          const formatId = args.formatId as PaperFormatId;
          const applyRecommended = args.applyRecommended !== false;
          const preset = PAPER_FORMATS.find((f) => f.id === formatId);
          if (!preset) {
            return {
              ok: false,
              tool: toolName,
              error: { code: 'INVALID_ARGS', message: `Unsupported formatId "${formatId}".` },
            };
          }
          const sheetWidthMm =
            formatId === 'custom' && typeof args.sheetWidthMm === 'number'
              ? args.sheetWidthMm
              : preset.sheetWidthMm;
          const sheetHeightMm =
            formatId === 'custom' && typeof args.sheetHeightMm === 'number'
              ? args.sheetHeightMm
              : preset.sheetHeightMm;

          const basePatch: Partial<BookletSettings> = {
            formatId,
            sheetWidthMm,
            sheetHeightMm,
          };

          const recommendedPatch = applyRecommended
            ? getRecommendedSettingsForFormat(formatId)
            : {};

          const mergedPatch = { ...basePatch, ...recommendedPatch };
          host.updateSettings(mergedPatch);
          return {
            ok: true,
            tool: toolName,
            result: {
              formatId,
              sheetWidthMm,
              sheetHeightMm,
              pageWidthMm: Number((sheetWidthMm / 2).toFixed(2)),
              pageHeightMm: sheetHeightMm,
              appliedRecommended: applyRecommended,
            },
          };
        }

        case 'set_sheet_count': {
          const sheetCount = args.sheetCount as number;
          host.changeSheetCount(sheetCount);
          return {
            ok: true,
            tool: toolName,
            result: { sheetCount, totalPages: sheetCount * 4 },
          };
        }

        case 'update_page': {
          const pageNumber = args.pageNumber as number;
          const exists = project.pages.some((p) => p.pageNumber === pageNumber);
          if (!exists) {
            return {
              ok: false,
              tool: toolName,
              error: {
                code: 'NOT_FOUND',
                message: `Page ${pageNumber} does not exist (1..${project.pages.length}).`,
              },
            };
          }
          const patch: Partial<ChapbookPage> = {};
          if (typeof args.kind === 'string') patch.kind = args.kind as PageKind;
          if (typeof args.title === 'string') patch.title = args.title;
          if (typeof args.epigraph === 'string') patch.epigraph = args.epigraph;
          if (typeof args.body === 'string') patch.body = args.body;
          if (typeof args.footerNote === 'string') patch.footerNote = args.footerNote;
          if (Object.keys(patch).length === 0) {
            return {
              ok: false,
              tool: toolName,
              error: { code: 'INVALID_ARGS', message: 'Provide at least one page field to update.' },
            };
          }
          host.updatePage(pageNumber, patch);
          return {
            ok: true,
            tool: toolName,
            result: { pageNumber, updatedFields: Object.keys(patch) },
          };
        }

        case 'set_page_style': {
          const pageNumber = args.pageNumber as number;
          const page = project.pages.find((p) => p.pageNumber === pageNumber);
          if (!page) {
            return {
              ok: false,
              tool: toolName,
              error: {
                code: 'NOT_FOUND',
                message: `Page ${pageNumber} does not exist (1..${project.pages.length}).`,
              },
            };
          }
          if (args.reset === true) {
            host.resetPageStyle(pageNumber);
            return { ok: true, tool: toolName, result: { pageNumber, reset: true } };
          }
          const rawStyle = (args.style || {}) as PageStyleOverrides;
          const merged = sanitizePageStyle({ ...page.style, ...rawStyle });
          host.updatePage(pageNumber, { style: merged });
          return { ok: true, tool: toolName, result: { pageNumber, style: merged } };
        }

        case 'update_booklet_settings': {
          const patch = { ...args } as Partial<BookletSettings>;
          if (Object.keys(patch).length === 0) {
            return {
              ok: false,
              tool: toolName,
              error: { code: 'INVALID_ARGS', message: 'Provide at least one setting to update.' },
            };
          }
          host.updateSettings(patch);
          return { ok: true, tool: toolName, result: { updatedSettings: Object.keys(patch) } };
        }

        case 'import_manuscript': {
          const rawText = args.rawText as string;
          const mode = args.mode === 'append' ? 'append' : 'replace';
          const dryRun = args.dryRun === true;
          const parsedPoems = parseBulkPoemsFromText(rawText);
          if (parsedPoems.length === 0) {
            return {
              ok: false,
              tool: toolName,
              error: {
                code: 'INVALID_ARGS',
                message: 'No poems could be parsed from rawText.',
              },
            };
          }
          const applied = applyImportedPoemsToProject(
            project,
            parsedPoems,
            mode === 'append' ? 'append' : 'replace-poems'
          );
          if (dryRun) {
            return {
              ok: true,
              tool: toolName,
              result: {
                dryRun: true,
                poemCount: parsedPoems.length,
                titles: parsedPoems.map((p) => p.title),
                requiredSheets: applied.project.settings.sheetCount,
                requiredPages: applied.project.pages.length,
              },
            };
          }
          const summary = `Импортировано стихов: ${applied.importedCount} (${applied.project.settings.sheetCount} лист.)`;
          host.applyBulkImport(applied.project, summary);
          return {
            ok: true,
            tool: toolName,
            result: {
              dryRun: false,
              importedCount: applied.importedCount,
              sheetCount: applied.project.settings.sheetCount,
              totalPages: applied.project.pages.length,
              titles: parsedPoems.map((p) => p.title),
            },
          };
        }

        case 'create_snapshot': {
          const label = (args.label as string).trim();
          if (!label) {
            return {
              ok: false,
              tool: toolName,
              error: { code: 'INVALID_ARGS', message: 'Snapshot label cannot be empty.' },
            };
          }
          host.createSnapshot(label);
          return { ok: true, tool: toolName, result: { created: true, label } };
        }

        case 'undo': {
          const ui = host.getUiState();
          if (!ui.canUndo) {
            return { ok: true, tool: toolName, result: { undone: false, reason: 'Nothing to undo.' } };
          }
          host.undo();
          return { ok: true, tool: toolName, result: { undone: true } };
        }

        case 'redo': {
          const ui = host.getUiState();
          if (!ui.canRedo) {
            return { ok: true, tool: toolName, result: { redone: false, reason: 'Nothing to redo.' } };
          }
          host.redo();
          return { ok: true, tool: toolName, result: { redone: true } };
        }

        case 'navigate': {
          host.navigate({
            tab: args.tab as WorkspaceTab | undefined,
            pageNumber: args.pageNumber as number | undefined,
            theme: args.theme as 'dark' | 'light' | undefined,
            openExportTab: args.openExportTab as 'pdf' | 'docx' | 'html' | undefined,
          });
          return { ok: true, tool: toolName, result: { navigated: args } };
        }

        case 'export_file': {
          const format = args.format as
            | 'smart-pdf'
            | 'single-pages-pdf'
            | 'print-pdf'
            | 'docx'
            | 'json'
            | 'standalone-html';
          const download = args.download !== false;
          const pdfOptions: PdfExportOptions = {
            mode: format === 'single-pages-pdf' ? 'single-pages' : 'duplex-imposed',
            renderEngine:
              args.renderEngine === 'raster' || args.renderEngine === 'vector'
                ? args.renderEngine
                : 'vector',
            duplexFlip:
              args.duplexFlip === 'long-edge' || args.duplexFlip === 'short-edge'
                ? args.duplexFlip
                : 'short-edge',
            dpi: args.dpi === 450 || args.dpi === 600 ? args.dpi : 300,
            includeBleed: args.includeBleed !== false,
            includeCropMarks: args.includeCropMarks !== false,
            includeFoldMarks: args.includeFoldMarks !== false,
            includeSheetLabels: true,
            embedProjectSource: args.embedProjectSource !== false,
            nupOnA4: args.nupOnA4 !== false,
            duplexMethod: (args.duplexMethod as DuplexMethod) || 'manual',
            duplexPageOrder: (args.duplexPageOrder as DuplexPageOrder) || 'fronts-then-backs',
            reverseBackOrder: Boolean(args.reverseBackOrder),
            includeFeedMarks: args.includeFeedMarks !== false,
            duplexOffsetXMm: typeof args.duplexOffsetXMm === 'number' ? args.duplexOffsetXMm : 0,
            duplexOffsetYMm: typeof args.duplexOffsetYMm === 'number' ? args.duplexOffsetYMm : 0,
            sideFilter: (args.sideFilter as PrintSideFilter) || 'all',
          };
          const outcome = await host.exportFile({ format, download, pdfOptions });
          return { ok: true, tool: toolName, result: outcome };
        }

        default:
          return {
            ok: false,
            tool: toolName,
            error: { code: 'UNKNOWN_TOOL', message: `Unhandled tool "${toolName}".` },
          };
      }
    } catch (err) {
      return {
        ok: false,
        tool: toolName,
        error: {
          code: 'EXECUTION_ERROR',
          message: err instanceof Error ? err.message : 'Unexpected agent tool execution error.',
        },
      };
    }
  };

  return {
    version: STROFA_AGENT_API_VERSION,
    protocol: STROFA_AGENT_PROTOCOL,
    listTools: () => AGENT_TOOL_DEFINITIONS,
    getSchema: () => buildAgentManifest(),
    getState: () => summarizeProject(host),
    call,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notifyStateChange,
  };
}
