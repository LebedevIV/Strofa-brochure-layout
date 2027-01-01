import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { PdfExportOptions, WorkspaceTab } from '../types/chapbook';
import { createSeedChapbookProject } from '../data/defaultChapbook';
import { resizePagesForSheetCount } from '../utils/imposition';
import {
  AGENT_TOOL_DEFINITIONS,
  buildAgentManifest,
  STROFA_AGENT_PROTOCOL,
  validateToolArgs,
} from './toolDefinitions';
import {
  createStrofaAgentController,
  type StrofaAgentHost,
} from './strofaAgentCore';
import {
  isAllowedMessageOrigin,
  mountPostMessageAdapter,
  mountWebMcpAdapter,
  type WebMcpToolRegistration,
} from './adapters';

function createMockHost() {
  let project = createSeedChapbookProject('u1', 'Test Author');
  let activeTab: WorkspaceTab = 'editor';
  let activePageNumber = 5;
  let isDark = true;
  const past: typeof project[] = [];
  const future: typeof project[] = [];
  const snapshots: string[] = [];
  let lastExportOptions: PdfExportOptions | null = null;

  const push = (next: typeof project) => {
    past.push(project);
    future.length = 0;
    project = next;
  };

  const host: StrofaAgentHost = {
    getProject: () => project,
    getUiState: () => ({
      activeTab,
      activePageNumber,
      isDark,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      isCloud: false,
      isStandalone: false,
    }),
    updateProjectMeta: (patch) => push({ ...project, ...patch, updatedAtMs: Date.now() }),
    updateSettings: (patch) =>
      push({ ...project, settings: { ...project.settings, ...patch }, updatedAtMs: Date.now() }),
    changeSheetCount: (sheetCount) =>
      push({
        ...project,
        settings: { ...project.settings, sheetCount },
        pages: resizePagesForSheetCount(project.pages, sheetCount),
        updatedAtMs: Date.now(),
      }),
    updatePage: (pageNumber, patch) =>
      push({
        ...project,
        pages: project.pages.map((p) => (p.pageNumber === pageNumber ? { ...p, ...patch } : p)),
        updatedAtMs: Date.now(),
      }),
    resetPageStyle: (pageNumber) =>
      push({
        ...project,
        pages: project.pages.map((p) => (p.pageNumber === pageNumber ? { ...p, style: {} } : p)),
        updatedAtMs: Date.now(),
      }),
    applyBulkImport: (nextProject) => push(nextProject),
    createProject: (params) => {
      if (params.saveSnapshotFirst) snapshots.push(`before:${project.title}`);
      push({
        ...createSeedChapbookProject('u1', params.author),
        title: params.title,
        author: params.author,
        settings: { ...project.settings, formatId: params.formatId, sheetCount: params.sheetCount },
      });
    },
    createSnapshot: (label) => {
      snapshots.push(label);
    },
    undo: () => {
      const prev = past.pop();
      if (prev) {
        future.push(project);
        project = prev;
      }
    },
    redo: () => {
      const next = future.pop();
      if (next) {
        past.push(project);
        project = next;
      }
    },
    navigate: (params) => {
      if (params.tab) activeTab = params.tab;
      if (typeof params.pageNumber === 'number') activePageNumber = params.pageNumber;
      if (params.theme) isDark = params.theme === 'dark';
    },
    exportFile: async ({ format, download, pdfOptions }) => {
      lastExportOptions = pdfOptions;
      return {
        format,
        filename: `mock.${format === 'docx' ? 'docx' : format === 'json' ? 'json' : 'pdf'}`,
        sizeBytes: 1234,
        downloaded: download,
        notes: pdfOptions.nupOnA4 ? `nup=${pdfOptions.sideFilter}` : 'raw',
      };
    },
  };

  return { host, snapshots, getProject: () => project, getLastExportOptions: () => lastExportOptions };
}

test('agent manifest defines 19 unique validated tools with strict safety guarantees', () => {
  const manifest = buildAgentManifest();
  assert.equal(manifest.protocol, STROFA_AGENT_PROTOCOL);
  assert.equal(manifest.version, '1.5.0');
  assert.equal(manifest.tools.length, 19);
  assert.equal(manifest.safety.noEval, true);
  assert.equal(manifest.safety.cloudDestructiveActionsExcluded, true);
  assert.equal(manifest.transports.discovery.llmsFullTxt, '/llms-full.txt');
  assert.equal(manifest.transports.discovery.skills.length, 5);
  assert.ok(manifest.transports.discovery.skills.includes('/agent/strofa-firebase-ops-SKILL.md'));
  assert.ok(manifest.transports.discovery.skills.includes('/agent/strofa-appcheck-recaptcha-SKILL.md'));
  assert.ok(manifest.transports.discovery.skills.includes('/agent/strofa-dev-deploy-troubleshooting-SKILL.md'));

  const names = new Set<string>();
  for (const tool of manifest.tools) {
    assert.ok(/^[a-z][a-z0-9_]*$/.test(tool.name), `Invalid tool name: ${tool.name}`);
    assert.equal(names.has(tool.name), false, `Duplicate tool name: ${tool.name}`);
    names.add(tool.name);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
  assert.equal(names.has('delete_cloud_project'), false);
  assert.equal(names.has('sign_out'), false);
});

test('validateToolArgs rejects unknown tools, missing args, range violations, and prototype pollution', () => {
  assert.equal(validateToolArgs('nonexistent_tool', {}).ok, false);
  assert.equal(validateToolArgs('get_page', {}).ok, false);
  assert.equal(validateToolArgs('set_sheet_count', { sheetCount: 99 }).ok, false);
  assert.equal(validateToolArgs('set_sheet_count', { sheetCount: 2.5 }).ok, false);
  assert.equal(
    validateToolArgs('update_page', { pageNumber: 1, body: 'x'.repeat(40001) }).ok,
    false
  );
  assert.equal(
    validateToolArgs('set_page_style', { pageNumber: 1, style: { extraBadKey: 1 } }).ok,
    false
  );

  // Prototype-pollution check via JSON.parse (creates own "__proto__" key)
  const pollutedJson = JSON.parse('{"pageNumber":1,"__proto__":{"x":1}}');
  const res = validateToolArgs('update_page', pollutedJson);
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.code, 'INVALID_ARGS');

  // v1.3.0 A4 imposition, cutting, anchor, creep, dense dotted cut lines, and edge-as-cut validation
  assert.equal(
    validateToolArgs('update_booklet_settings', {
      creepMode: 'trim-width',
      resizeStrategy: 'reflow',
      nupCutMode: 'shared-cut',
      nupSharedCutInnerLine: true,
      nupSharedCutOuterBleed: false,
      nupLayoutMode: 'repeat-columns',
      nupCopies: 4,
      nupAnchor: 'bottom-left',
      nupAnchorOffsetXMm: 0,
      nupAnchorOffsetYMm: 0,
      cutLineStyle: 'dotted',
      cutLineWidthPt: 0.45,
      cutLineGapPt: 0.9,
      nupUsePrinterMarginsAsPageMargins: true,
      cutLinesExtendToMargin: true,
      printerMarginMm: 8,
      nupGapMm: 2,
    }).ok,
    true
  );
  assert.equal(
    validateToolArgs('set_page_style', {
      pageNumber: 1,
      style: { marginTopMm: 18, marginOuterMm: 10 },
    }).ok,
    true
  );
  assert.equal(
    validateToolArgs('set_page_style', { pageNumber: 1, resetMargins: true }).ok,
    true
  );
  assert.equal(validateToolArgs('update_booklet_settings', { nupCutMode: 'invalid' }).ok, false);
  assert.equal(validateToolArgs('update_booklet_settings', { nupCopies: 0 }).ok, false);
  assert.equal(validateToolArgs('update_booklet_settings', { cutLineWidthPt: 3 }).ok, false);
  assert.equal(validateToolArgs('update_booklet_settings', { cutLineGapPt: 12 }).ok, false);
  assert.equal(validateToolArgs('update_booklet_settings', { nupAnchorOffsetXMm: 250 }).ok, false);
  assert.equal(validateToolArgs('export_file', { format: 'smart-pdf', nupCutMode: 'bad' }).ok, false);
});

test('controller executes read, A9 format/imposition, edits with Undo/Redo, manuscript import, and export', async () => {
  const { host, snapshots, getProject, getLastExportOptions } = createMockHost();
  const controller = createStrofaAgentController(host);

  let stateNotifications = 0;
  const unsub = controller.subscribe(() => {
    stateNotifications += 1;
  });

  // Switch to A9 and check live A4 plan reflects defaults (Model 2, shared-cut, strip, extended guides)
  const fmtRes = await controller.call('set_format', { formatId: 'a8-half', applyRecommended: true });
  assert.equal(fmtRes.ok, true);
  assert.equal(getProject().settings.sheetWidthMm, 74);
  assert.equal(getProject().settings.sheetHeightMm, 52);

  const impDefault = await controller.call('get_imposition_plan', { includeBleed: true });
  assert.equal(impDefault.ok, true);
  if (impDefault.ok) {
    const data = impDefault.result as {
      a4DuplexPlan: {
        fitsPerA4Sheet: number;
        cutMode: string;
        creepMode: string;
        layoutMode: string;
        cutLinesExtendToMargin: boolean;
        gapMm: number;
      };
    };
    assert.equal(data.a4DuplexPlan.cutMode, 'shared-cut');
    assert.equal(data.a4DuplexPlan.creepMode, 'trim-width');
    assert.equal(data.a4DuplexPlan.layoutMode, 'strip');
    assert.equal(data.a4DuplexPlan.cutLinesExtendToMargin, true);
    assert.equal(data.a4DuplexPlan.gapMm, 0);
    assert.ok(data.a4DuplexPlan.fitsPerA4Sheet >= 3);
  }

  // Switch to grid mode on A9 (shared-cut, zero gap) => at least 9 spreads/A4
  const gridCfg = await controller.call('update_booklet_settings', {
    nupLayoutMode: 'grid',
    nupCutMode: 'with-bleed',
    nupGapMm: 3,
    nupAnchor: 'bottom-left',
    printerMarginMm: 8,
  });
  assert.equal(gridCfg.ok, true);
  const impGrid = await controller.call('get_imposition_plan', { includeBleed: true });
  assert.equal(impGrid.ok, true);
  if (impGrid.ok) {
    const data = impGrid.result as {
      a4DuplexPlan: { fitsPerA4Sheet: number; cutMode: string; gapMm: number; anchor: string };
    };
    assert.equal(data.a4DuplexPlan.cutMode, 'with-bleed');
    assert.equal(data.a4DuplexPlan.gapMm, 3);
    assert.equal(data.a4DuplexPlan.anchor, 'bottom-left');
    assert.equal(data.a4DuplexPlan.fitsPerA4Sheet, 9);
  }

  // Switch to repeat-columns with 4 copies (zero staircase)
  const repeatCfg = await controller.call('update_booklet_settings', {
    nupCutMode: 'shared-cut',
    nupLayoutMode: 'repeat-columns',
    nupCopies: 4,
  });
  assert.equal(repeatCfg.ok, true);
  const impRepeat = await controller.call('get_imposition_plan', { includeBleed: true });
  assert.equal(impRepeat.ok, true);
  if (impRepeat.ok) {
    const data = impRepeat.result as {
      a4DuplexPlan: { layoutMode: string; copies: number; hasAnyStepEdge: boolean; gapMm: number; totalCopiesPrinted: number };
    };
    assert.equal(data.a4DuplexPlan.layoutMode, 'repeat-columns');
    assert.equal(data.a4DuplexPlan.copies, 4);
    assert.equal(data.a4DuplexPlan.hasAnyStepEdge, false);
    assert.equal(data.a4DuplexPlan.gapMm, 0);
    assert.ok(data.a4DuplexPlan.totalCopiesPrinted >= 4);
  }

  // Edit page 5 and undo/redo
  const origTitle = getProject().pages.find((p) => p.pageNumber === 5)!.title;
  const updRes = await controller.call('update_page', { pageNumber: 5, title: 'Новое стихотворение' });
  assert.equal(updRes.ok, true);
  assert.equal(getProject().pages.find((p) => p.pageNumber === 5)!.title, 'Новое стихотворение');

  await controller.call('undo');
  assert.equal(getProject().pages.find((p) => p.pageNumber === 5)!.title, origTitle);
  await controller.call('redo');
  assert.equal(getProject().pages.find((p) => p.pageNumber === 5)!.title, 'Новое стихотворение');

  // Snapshot
  await controller.call('create_snapshot', { label: 'Перед импортом' });
  assert.deepEqual(snapshots, ['Перед импортом']);

  // Manuscript dryRun + apply
  const rawText = 'Первый\nСтрока раз\nСтрока два\n---\nВторой\nСтрока три\nСтрока четыре';
  const dry = await controller.call('import_manuscript', { rawText, mode: 'replace', dryRun: true });
  assert.equal(dry.ok, true);
  if (dry.ok) {
    assert.equal((dry.result as { poemCount: number }).poemCount, 2);
  }
  const applied = await controller.call('import_manuscript', { rawText, mode: 'replace', dryRun: false });
  assert.equal(applied.ok, true);

  // Export smart PDF without new overrides preserves undefined so saved project settings win
  const expDefault = await controller.call('export_file', {
    format: 'smart-pdf',
    nupOnA4: true,
    sideFilter: 'test-sheet',
    duplexOffsetXMm: 1.5,
  });
  assert.equal(expDefault.ok, true);
  assert.equal(getLastExportOptions()?.nupCutMode, undefined);
  assert.equal(getLastExportOptions()?.nupLayoutMode, undefined);

  // Per-page margin override and resetMargins
  const setMarginRes = await controller.call('set_page_style', {
    pageNumber: 5,
    style: { marginTopMm: 18 },
  });
  assert.equal(setMarginRes.ok, true);
  assert.equal(getProject().pages.find((p) => p.pageNumber === 5)!.style.marginTopMm, 18);
  const resetMarginRes = await controller.call('set_page_style', {
    pageNumber: 5,
    resetMargins: true,
  });
  assert.equal(resetMarginRes.ok, true);
  assert.equal(getProject().pages.find((p) => p.pageNumber === 5)!.style.marginTopMm, undefined);

  // Enable edge-as-cut mode and verify get_imposition_plan returns live printerEdgeSafety
  const edgeCfg = await controller.call('update_booklet_settings', {
    cutLineStyle: 'dotted',
    cutLineGapPt: 1.4,
    nupUsePrinterMarginsAsPageMargins: true,
    printerMarginMm: 6,
  });
  assert.equal(edgeCfg.ok, true);
  const impEdge = await controller.call('get_imposition_plan', { includeBleed: true });
  assert.equal(impEdge.ok, true);
  if (impEdge.ok) {
    const data = impEdge.result as {
      a4DuplexPlan: {
        cutLineStyle: string;
        cutLineGapPt: number;
        nupUsePrinterMarginsAsPageMargins: boolean;
        printerEdgeSafety: { flushEdgesCount: number; hasIssues: boolean } | null;
      };
    };
    assert.equal(data.a4DuplexPlan.cutLineStyle, 'dotted');
    assert.equal(data.a4DuplexPlan.cutLineGapPt, 1.4);
    assert.equal(data.a4DuplexPlan.nupUsePrinterMarginsAsPageMargins, true);
    assert.ok(data.a4DuplexPlan.printerEdgeSafety !== null);
  }

  // Export smart PDF with explicit v1.3.0 cutting/anchor overrides forwards them cleanly
  const expOverride = await controller.call('export_file', {
    format: 'smart-pdf',
    nupOnA4: true,
    nupCutMode: 'shared-cut',
    nupSharedCutInnerLine: true,
    nupSharedCutOuterBleed: true,
    cutLinesExtendToMargin: false,
    nupAnchor: 'bottom-left',
    nupAnchorOffsetXMm: 5,
    nupAnchorOffsetYMm: 2,
    nupLayoutMode: 'repeat-columns',
    nupCopies: 3,
    printerMarginMm: 10,
    cutLineStyle: 'dash-dot',
    cutLineWidthPt: 0.4,
    cutLineGapPt: 1.8,
    nupUsePrinterMarginsAsPageMargins: true,
    creepMode: 'shift-content',
    printWhiteBackground: true,
  });
  assert.equal(expOverride.ok, true);
  const opts = getLastExportOptions();
  assert.equal(opts?.nupCutMode, 'shared-cut');
  assert.equal(opts?.nupSharedCutInnerLine, true);
  assert.equal(opts?.nupSharedCutOuterBleed, true);
  assert.equal(opts?.cutLinesExtendToMargin, false);
  assert.equal(opts?.nupAnchor, 'bottom-left');
  assert.equal(opts?.nupAnchorOffsetXMm, 5);
  assert.equal(opts?.nupAnchorOffsetYMm, 2);
  assert.equal(opts?.nupLayoutMode, 'repeat-columns');
  assert.equal(opts?.nupCopies, 3);
  assert.equal(opts?.printerMarginMm, 10);
  assert.equal(opts?.cutLineStyle, 'dash-dot');
  assert.equal(opts?.cutLineWidthPt, 0.4);
  assert.equal(opts?.cutLineGapPt, 1.8);
  assert.equal(opts?.nupUsePrinterMarginsAsPageMargins, true);
  assert.equal(opts?.creepMode, 'shift-content');
  assert.equal(opts?.printWhiteBackground, true);

  // Read-only sync + active A4/cut/cut-line defaults exposed in get_project_summary / getState()
  const sumRes = await controller.call('get_project_summary');
  assert.equal(sumRes.ok, true);
  if (sumRes.ok) {
    const snap = sumRes.result as {
      sync: { state: string; linkedToCloud: boolean; dirtyPagesCount: number; conflictCount: number };
      project: {
        creepMode: string;
        nupCutMode: string;
        nupLayoutMode: string;
        nupCopies: number;
        nupAnchor: string;
        cutLineStyle: string;
        cutLineWidthPt: number;
        cutLineGapPt: number;
        nupUsePrinterMarginsAsPageMargins: boolean;
        paperTint: string;
        defaultFont: string;
      };
    };
    assert.equal(snap.sync.state, 'local');
    assert.equal(snap.sync.linkedToCloud, false);
    assert.equal(snap.sync.dirtyPagesCount, 0);
    assert.equal(snap.sync.conflictCount, 0);
    assert.equal(snap.project.creepMode, 'trim-width');
    assert.equal(snap.project.nupCutMode, 'shared-cut');
    assert.equal(snap.project.nupLayoutMode, 'repeat-columns');
    assert.equal(snap.project.nupCopies, 4);
    assert.equal(snap.project.nupAnchor, 'bottom-left');
    assert.equal(snap.project.cutLineStyle, 'dotted');
    assert.equal(snap.project.cutLineGapPt, 1.4);
    assert.equal(snap.project.nupUsePrinterMarginsAsPageMargins, true);
    assert.ok(snap.project.paperTint.startsWith('#'));
    assert.ok(snap.project.defaultFont.length > 0);
  }

  // Subscriber notifications fire cleanly
  controller.notifyStateChange();
  assert.ok(stateNotifications >= 1);
  unsub();
});

test('mountWebMcpAdapter prefers document.modelContext with AbortSignal and falls back to navigator.modelContext', async () => {
  const { host } = createMockHost();
  const controller = createStrofaAgentController(host);

  const registeredDoc: Array<{ tool: WebMcpToolRegistration; signal?: AbortSignal }> = [];
  let abortedCount = 0;

  const docHandle = mountWebMcpAdapter(controller, {
    doc: {
      modelContext: {
        registerTool: (tool, opts) => {
          opts?.signal?.addEventListener('abort', () => {
            abortedCount += 1;
          });
          registeredDoc.push({ tool, signal: opts?.signal });
        },
      },
    },
    nav: {
      modelContext: {
        registerTool: () => {
          throw new Error('Should prefer document.modelContext over navigator.modelContext');
        },
      },
    },
  });

  assert.equal(docHandle.transport, 'document.modelContext');
  assert.equal(docHandle.registeredCount, AGENT_TOOL_DEFINITIONS.length);
  const out = JSON.parse(await registeredDoc[0].tool.execute({}));
  assert.equal(out.ok, true);

  docHandle.dispose();
  assert.equal(abortedCount, AGENT_TOOL_DEFINITIONS.length);

  // Fallback to early navigator.modelContext
  let navCount = 0;
  const navHandle = mountWebMcpAdapter(controller, {
    doc: {},
    nav: {
      modelContext: {
        registerTool: () => {
          navCount += 1;
        },
      },
    },
  });
  assert.equal(navHandle.transport, 'navigator.modelContext');
  assert.equal(navCount, AGENT_TOOL_DEFINITIONS.length);
  navHandle.dispose();
});

test('mountPostMessageAdapter strictly enforces same-origin and never replies to wildcard cross-origin', async () => {
  const { host } = createMockHost();
  const controller = createStrofaAgentController(host);

  const holder: { fn: ((e: MessageEvent<unknown>) => Promise<void> | void) | null } = { fn: null };
  const mockWin = {
    location: { origin: 'https://strofa.example.com' } as Location,
    addEventListener: (_type: string, fn: EventListener) => {
      holder.fn = fn as unknown as (e: MessageEvent<unknown>) => Promise<void> | void;
    },
    removeEventListener: () => {
      holder.fn = null;
    },
    postMessage: () => undefined,
  };

  assert.equal(
    isAllowedMessageOrigin('https://evil.example', {}, 'https://strofa.example.com', mockWin),
    false
  );
  assert.equal(
    isAllowedMessageOrigin('https://strofa.example.com', {}, 'https://strofa.example.com', mockWin),
    true
  );
  assert.equal(isAllowedMessageOrigin('null', mockWin, 'null', mockWin), true);
  assert.equal(isAllowedMessageOrigin('null', {}, 'null', mockWin), false);

  const dispose = mountPostMessageAdapter(controller, { win: mockWin });
  assert.ok(holder.fn);

  const replies: Array<{ msg: unknown; origin: string }> = [];
  const makeSource = () => ({
    postMessage: (msg: unknown, origin: string) => {
      replies.push({ msg, origin });
    },
  });

  // Cross-origin MUST be ignored
  await holder.fn({
    origin: 'https://attacker.example',
    source: makeSource(),
    data: { protocol: STROFA_AGENT_PROTOCOL, id: '1', type: 'getState' },
  } as unknown as MessageEvent<unknown>);
  assert.equal(replies.length, 0);

  // Same-origin MUST reply strictly to caller origin
  await holder.fn({
    origin: 'https://strofa.example.com',
    source: makeSource(),
    data: { protocol: STROFA_AGENT_PROTOCOL, id: '2', type: 'getState' },
  } as unknown as MessageEvent<unknown>);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].origin, 'https://strofa.example.com');
  assert.equal((replies[0].msg as { ok: boolean; id: string }).ok, true);
  assert.equal((replies[0].msg as { ok: boolean; id: string }).id, '2');

  dispose();
  assert.equal(holder.fn, null);
});

test('AGENTS.md and AAIF SKILL.md files exist and follow agentskills.io frontmatter spec', () => {
  const root = process.cwd();
  assert.ok(fs.existsSync(path.join(root, 'AGENTS.md')));
  assert.ok(fs.existsSync(path.join(root, 'public/llms.txt')));

  for (const skillDir of [
    'strofa-typesetting',
    'strofa-print-prep',
    'strofa-firebase-ops',
    'strofa-appcheck-recaptcha',
    'strofa-dev-deploy-troubleshooting',
  ]) {
    const content = fs.readFileSync(path.join(root, '.agents', 'skills', skillDir, 'SKILL.md'), 'utf8');
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
    assert.ok(fmMatch, `${skillDir}/SKILL.md missing YAML frontmatter`);
    const fm = fmMatch[1];
    const nameMatch = fm.match(/^name:\s*(.+)$/m);
    const descMatch = fm.match(/^description:\s*(.+)$/m);
    assert.ok(nameMatch, `${skillDir} missing name`);
    assert.ok(descMatch, `${skillDir} missing description`);
    const name = nameMatch[1].trim();
    const desc = descMatch[1].trim();
    assert.equal(name, skillDir);
    assert.ok(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) && name.length <= 64);
    assert.ok(desc.length > 20 && desc.length <= 1024);
  }
});

test('controller exposes sync.role / isReadOnlyPublicView and enforces READ_ONLY / FORBIDDEN_ROLE', async () => {
  const { host, getProject } = createMockHost();
  let role: 'owner' | 'typesetter' | 'editor' | 'viewer' = 'viewer';
  let isReadOnlyPublicView = false;

  const roleHost: StrofaAgentHost = {
    ...host,
    getUiState: () => ({
      ...host.getUiState(),
      isCloud: true,
      sync: {
        state: 'synced',
        linkedToCloud: true,
        dirtyPagesCount: 0,
        metaDirty: false,
        conflictCount: 0,
        online: true,
        role,
        isReadOnlyPublicView,
      },
    }),
  };

  const controller = createStrofaAgentController(roleHost);

  // Viewer cannot mutate text or settings, but can read and export
  const viewerState = controller.getState();
  assert.equal(viewerState.sync.role, 'viewer');
  assert.equal(viewerState.sync.isReadOnlyPublicView, false);

  const viewerTextRes = await controller.call('update_page', { pageNumber: 5, title: 'Blocked' });
  assert.equal(viewerTextRes.ok, false);
  if (!viewerTextRes.ok) assert.equal(viewerTextRes.error.code, 'READ_ONLY');

  const viewerFmtRes = await controller.call('set_format', { formatId: 'a6-half' });
  assert.equal(viewerFmtRes.ok, false);
  if (!viewerFmtRes.ok) assert.equal(viewerFmtRes.error.code, 'READ_ONLY');

  const viewerExportRes = await controller.call('export_file', { format: 'smart-pdf', download: false });
  assert.equal(viewerExportRes.ok, true);

  // Public #view read-only snapshot blocks mutations even if role defaults to owner
  role = 'owner';
  isReadOnlyPublicView = true;
  assert.equal(controller.getState().sync.isReadOnlyPublicView, true);
  const pubRes = await controller.call('update_page', { pageNumber: 5, title: 'Blocked pub' });
  assert.equal(pubRes.ok, false);
  if (!pubRes.ok) assert.equal(pubRes.error.code, 'READ_ONLY');
  const pubCreateRes = await controller.call('create_project', {
    mode: 'empty',
    title: 'New',
    author: 'A',
    formatId: 'a5-half',
    sheetCount: 4,
  });
  assert.equal(pubCreateRes.ok, false);
  if (!pubCreateRes.ok) assert.equal(pubCreateRes.error.code, 'READ_ONLY');

  // Editor can update page text fields, but cannot change kind, style, format, sheets, settings, meta, or import
  role = 'editor';
  isReadOnlyPublicView = false;
  const edTextOk = await controller.call('update_page', {
    pageNumber: 5,
    title: 'Правка редактора',
    body: 'Новая строка',
  });
  assert.equal(edTextOk.ok, true);
  assert.equal(getProject().pages.find((p) => p.pageNumber === 5)!.title, 'Правка редактора');

  const edKindDenied = await controller.call('update_page', { pageNumber: 5, kind: 'blank' });
  assert.equal(edKindDenied.ok, false);
  if (!edKindDenied.ok) assert.equal(edKindDenied.error.code, 'FORBIDDEN_ROLE');

  for (const [tool, args] of [
    ['set_page_style', { pageNumber: 5, style: { marginTopMm: 15 } }],
    ['set_format', { formatId: 'a6-half' }],
    ['set_sheet_count', { sheetCount: 6 }],
    ['update_booklet_settings', { cutLineGapPt: 1.5 }],
    ['update_project_meta', { title: 'Nope' }],
    ['import_manuscript', { rawText: 'Стих\nСтрока', mode: 'append', dryRun: true }],
    ['create_project', { mode: 'empty', title: 'X', author: 'Y', formatId: 'a5-half', sheetCount: 4 }],
  ] as const) {
    const res = await controller.call(tool, args);
    assert.equal(res.ok, false, `Expected ${tool} to be denied for editor`);
    if (!res.ok) assert.equal(res.error.code, 'FORBIDDEN_ROLE', `Expected FORBIDDEN_ROLE for ${tool}`);
  }

  // Typesetter can edit layout & styles
  role = 'typesetter';
  const tsRes = await controller.call('update_booklet_settings', { cutLineGapPt: 1.1 });
  assert.equal(tsRes.ok, true);
  assert.equal(getProject().settings.cutLineGapPt, 1.1);
});
