import {
  CHAPBOOK_FONTS,
  PAPER_FORMATS,
  PAPER_TINTS,
  type A4AnchorPosition,
  type A4CutMode,
  type A4LayoutMode,
  type BookletSettings,
  type ChapbookPage,
  type ChapbookProject,
  type CreepMode,
  type CutLineStyle,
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
  computeSheetTrimDimensions,
  getEffectiveA4CutSettings,
  getRecommendedSettingsForFormat,
  sanitizePageStyle,
} from '../utils/imposition';
import {
  applyImportedPoemsToProject,
  parseBulkPoemsFromText,
} from '../utils/bulkImport';
import { runPreflightChecks } from '../utils/preflight';
import {
  analyzePrinterEdgeSafety,
  computeA4SheetsLayout,
  type A4SheetCellInput,
} from '../utils/pdfProjectArchive';
import { CURRENT_CUT_LINE_STYLE_VERSION } from '../utils/cutLinePresets';
import type { CollaboratorRole } from '../utils/collabRoles';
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
  role?: CollaboratorRole;
  isReadOnlyPublicView?: boolean;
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
    code:
      | 'UNKNOWN_TOOL'
      | 'INVALID_ARGS'
      | 'NOT_FOUND'
      | 'READ_ONLY'
      | 'FORBIDDEN_ROLE'
      | 'EXECUTION_ERROR';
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
    creepMode: CreepMode;
    nupCutMode: A4CutMode;
    nupLayoutMode: A4LayoutMode;
    nupCopies: number;
    nupAnchor: A4AnchorPosition;
    cutLineStyle: CutLineStyle;
    cutLineWidthPt: number;
    cutLineGapPt: number;
    nupUsePrinterMarginsAsPageMargins: boolean;
    paperTint: string;
    defaultFont: string;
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
  const effCut = getEffectiveA4CutSettings(project.settings);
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
    sync: ui.sync
      ? {
          ...ui.sync,
          role: ui.sync.role ?? 'owner',
          isReadOnlyPublicView: Boolean(ui.sync.isReadOnlyPublicView),
        }
      : {
          state: ui.isCloud ? 'synced' : 'local',
          linkedToCloud: ui.isCloud,
          dirtyPagesCount: 0,
          metaDirty: false,
          conflictCount: 0,
          online: true,
          role: 'owner',
          isReadOnlyPublicView: false,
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
      creepMode: effCut.creepMode,
      nupCutMode: effCut.cutMode,
      nupLayoutMode: effCut.layoutMode,
      nupCopies: effCut.copies,
      nupAnchor: effCut.anchor,
      cutLineStyle: effCut.cutLineStyle,
      cutLineWidthPt: effCut.cutLineWidthPt,
      cutLineGapPt: effCut.cutLineGapPt,
      nupUsePrinterMarginsAsPageMargins: effCut.nupUsePrinterMarginsAsPageMargins,
      paperTint: project.settings.paperTint,
      defaultFont: project.settings.defaultFont,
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
      const uiSync = host.getUiState().sync;
      const activeRole: CollaboratorRole = uiSync?.role ?? 'owner';
      const isPublicViewReadOnly = Boolean(uiSync?.isReadOnlyPublicView);

      const checkWritePermission = (
        requiresLayoutRole: boolean,
        customForbiddenMessage?: string
      ): AgentCallFailure | null => {
        if (isPublicViewReadOnly) {
          return {
            ok: false,
            tool: toolName,
            error: {
              code: 'READ_ONLY',
              message:
                'Public read-only snapshot (#view) cannot be modified. Save a local copy first to edit.',
            },
          };
        }
        if (activeRole === 'viewer') {
          return {
            ok: false,
            tool: toolName,
            error: {
              code: 'READ_ONLY',
              message: 'Current collaborator role "viewer" has read-only access.',
            },
          };
        }
        if (requiresLayoutRole && activeRole === 'editor') {
          return {
            ok: false,
            tool: toolName,
            error: {
              code: 'FORBIDDEN_ROLE',
              message:
                customForbiddenMessage ||
                'Role "editor" can only edit page text (title, epigraph, body, footerNote); layout and structure require "typesetter" or "owner".',
            },
          };
        }
        return null;
      };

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
              fonts: CHAPBOOK_FONTS.map((f) => ({
                id: f.id,
                category: f.category,
                ...(f.note ? { note: f.note } : {}),
                isCore: Boolean(f.isCore),
              })),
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
          const effCut = getEffectiveA4CutSettings(project.settings);
          const isSharedCut = effCut.cutMode === 'shared-cut';
          const bleed = includeBleed ? project.settings.bleedMm : 0;
          const outerBleedMm =
            isSharedCut && effCut.sharedCutOuterBleed && !effCut.nupUsePrinterMarginsAsPageMargins
              ? bleed
              : 0;
          const layoutMarginMm = effCut.nupUsePrinterMarginsAsPageMargins
            ? 0
            : effCut.printerMarginMm + outerBleedMm;

          const cellInputs: A4SheetCellInput[] = sheets.map((s) => {
            const trim = computeSheetTrimDimensions(
              project.settings,
              s.creepOffsetMm,
              effCut.creepMode
            );
            return {
              sheetIndex: s.sheetIndex,
              widthMm: isSharedCut ? trim.sheetWidthMm : trim.sheetWidthMm + bleed * 2,
              heightMm: isSharedCut ? trim.sheetHeightMm : trim.sheetHeightMm + bleed * 2,
              trimWidthMm: trim.sheetWidthMm,
              trimHeightMm: trim.sheetHeightMm,
              creepOffsetMm: s.creepOffsetMm,
            };
          });

          const plan = computeA4SheetsLayout(cellInputs, {
            marginMm: layoutMarginMm,
            gapMm: effCut.effectiveGapMm,
            anchor: effCut.anchor,
            anchorOffsetXMm: effCut.anchorOffsetXMm,
            anchorOffsetYMm: effCut.anchorOffsetYMm,
            layoutMode: effCut.layoutMode,
            copies: effCut.copies,
            stripMode: effCut.stripMode,
            allowRotation: true,
          });

          const printerEdgeSafety = effCut.nupUsePrinterMarginsAsPageMargins
            ? analyzePrinterEdgeSafety({
                pages: project.pages,
                settings: project.settings,
                plan,
                printerMarginMm: effCut.printerMarginMm,
                duplexFlip: 'short-edge',
              })
            : null;

          return {
            ok: true,
            tool: toolName,
            result: {
              sheetCount: sheets.length,
              totalPages: project.pages.length,
              sheets,
              a4DuplexPlan: {
                fitsPerA4Sheet: plan.perSheetMax,
                cols: plan.cols,
                rows: plan.rows,
                rotated90: plan.rotated90,
                a4SheetsNeeded: plan.a4Sheets.length,
                creepMode: effCut.creepMode,
                cutMode: effCut.cutMode,
                sharedCutInnerLine: effCut.sharedCutInnerLine,
                sharedCutOuterBleed: effCut.sharedCutOuterBleed,
                cutLineStyle: effCut.cutLineStyle,
                cutLineWidthPt: effCut.cutLineWidthPt,
                cutLineGapPt: effCut.cutLineGapPt,
                cutLinesExtendToMargin: effCut.cutLinesExtendToMargin,
                printerMarginMm: effCut.printerMarginMm,
                nupUsePrinterMarginsAsPageMargins: effCut.nupUsePrinterMarginsAsPageMargins,
                printerEdgeSafety,
                gapMm: effCut.effectiveGapMm,
                layoutMode: effCut.layoutMode,
                copies: effCut.copies,
                totalCopiesPrinted: plan.totalCopiesPrinted,
                spareCopies: plan.spareCopies,
                anchor: plan.anchor,
                anchorOffsetXMm: plan.anchorOffsetXMm,
                anchorOffsetYMm: plan.anchorOffsetYMm,
                fillPercent: plan.fillPercent,
                hasAnyStepEdge: plan.hasAnyStepEdge,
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
          const denied = checkWritePermission(
            true,
            'Creating or replacing the active workspace project requires "typesetter" or "owner" role.'
          );
          if (denied) return denied;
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
          const denied = checkWritePermission(true);
          if (denied) return denied;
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
          const denied = checkWritePermission(true);
          if (denied) return denied;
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
          const denied = checkWritePermission(true);
          if (denied) return denied;
          const sheetCount = args.sheetCount as number;
          host.changeSheetCount(sheetCount);
          return {
            ok: true,
            tool: toolName,
            result: { sheetCount, totalPages: sheetCount * 4 },
          };
        }

        case 'update_page': {
          const isChangingKind = typeof args.kind === 'string';
          const denied = checkWritePermission(
            isChangingKind,
            'Role "editor" cannot change page kind; only title, epigraph, body, and footerNote are allowed.'
          );
          if (denied) return denied;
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
          const denied = checkWritePermission(true);
          if (denied) return denied;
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
          if (args.resetMargins === true) {
            const nextStyle: PageStyleOverrides = { ...page.style };
            delete nextStyle.marginTopMm;
            delete nextStyle.marginBottomMm;
            delete nextStyle.marginInnerMm;
            delete nextStyle.marginOuterMm;
            host.updatePage(pageNumber, { style: nextStyle });
            return { ok: true, tool: toolName, result: { pageNumber, resetMargins: true, style: nextStyle } };
          }
          const rawStyle = (args.style || {}) as PageStyleOverrides;
          const merged = sanitizePageStyle({ ...page.style, ...rawStyle });
          host.updatePage(pageNumber, { style: merged });
          return { ok: true, tool: toolName, result: { pageNumber, style: merged } };
        }

        case 'update_booklet_settings': {
          const denied = checkWritePermission(true);
          if (denied) return denied;
          const patch = { ...args } as Partial<BookletSettings>;
          if (Object.keys(patch).length === 0) {
            return {
              ok: false,
              tool: toolName,
              error: { code: 'INVALID_ARGS', message: 'Provide at least one setting to update.' },
            };
          }
          if (
            patch.cutLineStyle !== undefined ||
            patch.cutLineWidthPt !== undefined ||
            patch.cutLineGapPt !== undefined
          ) {
            patch.cutLineStyleVersion = CURRENT_CUT_LINE_STYLE_VERSION;
          }
          host.updateSettings(patch);
          return { ok: true, tool: toolName, result: { updatedSettings: Object.keys(patch) } };
        }

        case 'import_manuscript': {
          const denied = checkWritePermission(true);
          if (denied) return denied;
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
            // Only pass A4 layout/cutting overrides when explicitly specified so saved project settings apply otherwise.
            ...(args.creepMode !== undefined ? { creepMode: args.creepMode as CreepMode } : {}),
            ...(typeof args.printerMarginMm === 'number' ? { printerMarginMm: args.printerMarginMm } : {}),
            ...(typeof args.nupGapMm === 'number' ? { nupGapMm: args.nupGapMm } : {}),
            ...(typeof args.nupStripMode === 'boolean' ? { nupStripMode: args.nupStripMode } : {}),
            ...(args.nupLayoutMode !== undefined ? { nupLayoutMode: args.nupLayoutMode as A4LayoutMode } : {}),
            ...(typeof args.nupCopies === 'number' ? { nupCopies: args.nupCopies } : {}),
            ...(args.nupCutMode !== undefined ? { nupCutMode: args.nupCutMode as A4CutMode } : {}),
            ...(typeof args.nupSharedCutInnerLine === 'boolean'
              ? { nupSharedCutInnerLine: args.nupSharedCutInnerLine }
              : {}),
            ...(typeof args.nupSharedCutOuterBleed === 'boolean'
              ? { nupSharedCutOuterBleed: args.nupSharedCutOuterBleed }
              : {}),
            ...(args.cutLineStyle !== undefined ? { cutLineStyle: args.cutLineStyle as CutLineStyle } : {}),
            ...(typeof args.cutLineWidthPt === 'number' ? { cutLineWidthPt: args.cutLineWidthPt } : {}),
            ...(typeof args.cutLineGapPt === 'number' ? { cutLineGapPt: args.cutLineGapPt } : {}),
            ...(typeof args.nupUsePrinterMarginsAsPageMargins === 'boolean'
              ? { nupUsePrinterMarginsAsPageMargins: args.nupUsePrinterMarginsAsPageMargins }
              : {}),
            ...(typeof args.cutLinesExtendToMargin === 'boolean'
              ? { cutLinesExtendToMargin: args.cutLinesExtendToMargin }
              : {}),
            ...(args.nupAnchor !== undefined ? { nupAnchor: args.nupAnchor as A4AnchorPosition } : {}),
            ...(typeof args.nupAnchorOffsetXMm === 'number'
              ? { nupAnchorOffsetXMm: args.nupAnchorOffsetXMm }
              : {}),
            ...(typeof args.nupAnchorOffsetYMm === 'number'
              ? { nupAnchorOffsetYMm: args.nupAnchorOffsetYMm }
              : {}),
            ...(typeof args.printWhiteBackground === 'boolean'
              ? { printWhiteBackground: args.printWhiteBackground }
              : {}),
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
