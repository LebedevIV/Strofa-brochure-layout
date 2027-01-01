export const STROFA_AGENT_API_VERSION = '1.5.0';
export const STROFA_AGENT_PROTOCOL = 'strofa.agent.v1';

export type AgentToolCategory = 'read' | 'edit' | 'navigate' | 'export';

export interface JsonSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array';
  description: string;
  enum?: readonly (string | number | boolean)[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  properties?: Record<string, JsonSchemaProperty>;
  required?: readonly string[];
  additionalProperties?: boolean;
}

export interface AgentToolInputSchema {
  type: 'object';
  properties: Record<string, JsonSchemaProperty>;
  required?: readonly string[];
  additionalProperties: false;
}

export interface AgentToolDefinition {
  name: string;
  title: string;
  category: AgentToolCategory;
  description: string;
  readOnly: boolean;
  usesUndoHistory: boolean;
  inputSchema: AgentToolInputSchema;
}

export const AGENT_TOOL_DEFINITIONS: readonly AgentToolDefinition[] = [
  {
    name: 'get_format_catalog',
    title: 'Каталог форматов и шрифтов',
    category: 'read',
    description:
      'Returns all supported page-first booklet formats (A5–A9, B6, Half Letter, custom), fonts, and paper tints.',
    readOnly: true,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_project_summary',
    title: 'Сводка текущего проекта',
    category: 'read',
    description:
      'Returns metadata, geometry (page size, sheet size, paperTint, defaultFont, bleed, creep, active A4 cut/layout/anchor/cut-line/edge-as-cut defaults), page counts, active view, Undo/Redo state, and read-only offline/cloud mirror sync status (including active collaborator role and isReadOnlyPublicView).',
    readOnly: true,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_pages',
    title: 'Список страниц сборника',
    category: 'read',
    description:
      'Returns a compact outline of all pages (pageNumber, kind, title, character count, hasIllustration, hasOverrides).',
    readOnly: true,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {
        fromPage: {
          type: 'integer',
          description: 'Optional 1-indexed start page number.',
          minimum: 1,
          maximum: 100,
        },
        toPage: {
          type: 'integer',
          description: 'Optional 1-indexed end page number (inclusive).',
          minimum: 1,
          maximum: 100,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_page',
    title: 'Прочитать страницу',
    category: 'read',
    description:
      'Returns full text content, kind, style overrides, and illustration metadata (without huge base64 dataUrl) for one page.',
    readOnly: true,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {
        pageNumber: {
          type: 'integer',
          description: '1-indexed page number.',
          minimum: 1,
          maximum: 100,
        },
      },
      required: ['pageNumber'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_imposition_plan',
    title: 'План спуска полос и раскладки на A4',
    category: 'read',
    description:
      'Returns the saddle-stitch sheet imposition (front/back pairs, creep offset, centerfold) and live A4 duplex N-up layout metrics matching the active creepMode, nupCutMode, cutLineStyle, cutLineGapPt, layoutMode, copies, printerMarginMm, nupUsePrinterMarginsAsPageMargins (plus live printerEdgeSafety report when enabled), and anchor settings.',
    readOnly: true,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {
        includeBleed: {
          type: 'boolean',
          description: 'Include bleed allowance when applicable (used in with-bleed mode or shared-cut outer bleed; default true).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'run_preflight',
    title: 'Предпечатная проверка (Preflight)',
    category: 'read',
    description:
      'Checks all pages for text overflow, tiny font sizes, low WCAG contrast, missing bleed, cramped margins, and low DPI images.',
    readOnly: true,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {
        renderEngine: {
          type: 'string',
          description: 'PDF engine to validate against.',
          enum: ['vector', 'raster'],
        },
        includeBleed: {
          type: 'boolean',
          description: 'Whether bleed is enabled for export.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_project',
    title: 'Создать новый сборник',
    category: 'edit',
    description:
      'Creates a fresh empty or demo chapbook project, optionally saving a local snapshot of the previous project first.',
    readOnly: false,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          description: 'Project initialization mode.',
          enum: ['empty', 'demo'],
        },
        title: {
          type: 'string',
          description: 'Book title (for empty mode).',
          maxLength: 160,
        },
        author: {
          type: 'string',
          description: 'Author name (for empty mode).',
          maxLength: 120,
        },
        formatId: {
          type: 'string',
          description: 'Page-first format ID (a4-half=A5, a5-half=A6, a6-half=A7, a7-half=A8, a8-half=A9, b5-half=B6, letter-half, custom).',
          enum: ['a4-half', 'a5-half', 'a6-half', 'a7-half', 'a8-half', 'b5-half', 'letter-half', 'custom'],
        },
        sheetCount: {
          type: 'integer',
          description: 'Number of folded sheets (1..25; total pages = sheetCount * 4).',
          minimum: 1,
          maximum: 25,
        },
        saveSnapshotFirst: {
          type: 'boolean',
          description: 'Save a local backup snapshot before replacing current project (default true).',
        },
      },
      required: ['mode'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_project_meta',
    title: 'Изменить название или автора',
    category: 'edit',
    description: 'Updates book title and/or author through the Undo/Redo history stack.',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'New project title.',
          maxLength: 160,
        },
        author: {
          type: 'string',
          description: 'New author name.',
          maxLength: 120,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_format',
    title: 'Сменить формат страницы (A5–A9 / свой)',
    category: 'edit',
    description:
      'Changes the booklet paper format (and optionally applies recommended margins, bleed, and readable font size for that format).',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {
        formatId: {
          type: 'string',
          description: 'Target page-first format ID (a4-half=A5, a5-half=A6, a6-half=A7, a7-half=A8, a8-half=A9, b5-half=B6, letter-half, custom).',
          enum: ['a4-half', 'a5-half', 'a6-half', 'a7-half', 'a8-half', 'b5-half', 'letter-half', 'custom'],
        },
        sheetWidthMm: {
          type: 'number',
          description: 'Custom unfolded sheet width in mm (used when formatId is custom).',
          minimum: 45,
          maximum: 600,
        },
        sheetHeightMm: {
          type: 'number',
          description: 'Custom unfolded sheet height in mm (used when formatId is custom).',
          minimum: 45,
          maximum: 600,
        },
        applyRecommended: {
          type: 'boolean',
          description: 'Apply recommended margins, bleed, and font size for the chosen format (default true).',
        },
      },
      required: ['formatId'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_sheet_count',
    title: 'Изменить число листов',
    category: 'edit',
    description:
      'Resizes the booklet to sheetCount folded sheets (4..100 pages), preserving poems and relocating the back cover.',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {
        sheetCount: {
          type: 'integer',
          description: 'Number of folded physical sheets (1..25).',
          minimum: 1,
          maximum: 25,
        },
      },
      required: ['sheetCount'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_page',
    title: 'Редактировать содержимое страницы',
    category: 'edit',
    description:
      'Updates kind, title, epigraph, body, and/or footerNote of a single page via Undo/Redo history.',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {
        pageNumber: {
          type: 'integer',
          description: '1-indexed page number to edit.',
          minimum: 1,
          maximum: 100,
        },
        kind: {
          type: 'string',
          description: 'Page semantic kind.',
          enum: ['cover', 'title', 'poem', 'epigraph', 'colophon', 'blank'],
        },
        title: {
          type: 'string',
          description: 'Page heading / poem title.',
          maxLength: 300,
        },
        epigraph: {
          type: 'string',
          description: 'Optional epigraph text.',
          maxLength: 2000,
        },
        body: {
          type: 'string',
          description: 'Poem or page body text.',
          maxLength: 40000,
        },
        footerNote: {
          type: 'string',
          description: 'Optional date or footnote.',
          maxLength: 300,
        },
      },
      required: ['pageNumber'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_page_style',
    title: 'Оформление конкретной страницы',
    category: 'edit',
    description:
      'Applies validated style overrides (font, size, lineHeight, alignment, ornament, colors, dropCap, header, per-page marginTopMm/Bottom/Inner/Outer protected from global edits and highlighted on canvas) or resets all overrides / only margins back to booklet defaults.',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {
        pageNumber: {
          type: 'integer',
          description: '1-indexed page number.',
          minimum: 1,
          maximum: 100,
        },
        reset: {
          type: 'boolean',
          description: 'When true, clears all per-page style overrides.',
        },
        resetMargins: {
          type: 'boolean',
          description: 'When true, resets only per-page margin overrides back to booklet defaults.',
        },
        style: {
          type: 'object',
          description: 'Partial style override object.',
          additionalProperties: false,
          properties: {
            fontFamily: { type: 'string', description: 'Font family name.', maxLength: 64 },
            fontSizePt: { type: 'number', description: 'Body font size in pt.', minimum: 3.5, maximum: 36 },
            titleFontSizePt: { type: 'number', description: 'Heading font size in pt.', minimum: 4.5, maximum: 48 },
            lineHeight: { type: 'number', description: 'Line height multiplier.', minimum: 1.0, maximum: 2.8 },
            align: { type: 'string', description: 'Horizontal text alignment.', enum: ['left', 'center', 'right'] },
            verticalAlign: { type: 'string', description: 'Vertical content alignment.', enum: ['top', 'center', 'bottom'] },
            textColor: { type: 'string', description: 'Hex text color.', maxLength: 16 },
            accentColor: { type: 'string', description: 'Hex ornament accent color.', maxLength: 16 },
            backgroundColor: { type: 'string', description: 'Hex page background color.', maxLength: 16 },
            ornament: { type: 'string', description: 'Decorative ornament.', enum: ['none', 'asterism', 'fleuron', 'rule', 'diamond', 'frame'] },
            showPageNumber: { type: 'boolean', description: 'Toggle page folio number.' },
            showHeader: { type: 'boolean', description: 'Toggle running header.' },
            customHeader: { type: 'string', description: 'Custom running header text.', maxLength: 120 },
            letterSpacingEm: { type: 'number', description: 'Letter spacing in em.', minimum: -0.05, maximum: 0.3 },
            dropCap: { type: 'boolean', description: 'Enable decorative drop cap on first stanza line.' },
            marginTopMm: { type: 'number', description: 'Per-page top margin override in mm (0..60).', minimum: 0, maximum: 60 },
            marginBottomMm: { type: 'number', description: 'Per-page bottom margin override in mm (0..60).', minimum: 0, maximum: 60 },
            marginInnerMm: { type: 'number', description: 'Per-page inner (spine) margin override in mm (0..60).', minimum: 0, maximum: 60 },
            marginOuterMm: { type: 'number', description: 'Per-page outer edge margin override in mm (0..60).', minimum: 0, maximum: 60 },
          },
        },
      },
      required: ['pageNumber'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_booklet_settings',
    title: 'Общие настройки макета и полей',
    category: 'edit',
    description:
      'Updates booklet-wide typography, margins (mm; does not overwrite per-page margin overrides), bleed, creep (Model 2 trim-width / Model 1 shift-content), A4 resize strategy, cutting mode (shared-cut / with-bleed), cut line style/width/gap (default dense dotted 0.45 pt / 0.9 pt; legacy dashed migrated to v2 dotted), edge-as-cut mode (nupUsePrinterMarginsAsPageMargins), cut guides, layout mode (repeat-columns / strip / grid), anchor, header/footer text, or paper tint through Undo/Redo.',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {
        marginTopMm: { type: 'number', description: 'Top margin in mm.', minimum: 2, maximum: 50 },
        marginBottomMm: { type: 'number', description: 'Bottom margin in mm.', minimum: 2, maximum: 50 },
        marginInnerMm: { type: 'number', description: 'Inner (spine) margin in mm.', minimum: 2, maximum: 50 },
        marginOuterMm: { type: 'number', description: 'Outer edge margin in mm.', minimum: 2, maximum: 50 },
        bleedMm: { type: 'number', description: 'Bleed allowance in mm (preserved across shared-cut toggles).', minimum: 0, maximum: 10 },
        creepPerSheetMm: { type: 'number', description: 'Creep/shingling offset per sheet in mm.', minimum: 0, maximum: 2 },
        creepMode: {
          type: 'string',
          description: 'Creep compensation model: trim-width (Model 2, default) narrows inner sheets; shift-content (Model 1) shifts text inward.',
          enum: ['trim-width', 'shift-content'],
        },
        resizeStrategy: {
          type: 'string',
          description: 'Strategy when adapting spreads to fit A4: reflow (default) or pad-margins.',
          enum: ['reflow', 'pad-margins'],
        },
        printerMarginMm: { type: 'number', description: 'Safe non-printable printer margin on A4 in mm (0..25, default 8).', minimum: 0, maximum: 25 },
        nupGapMm: { type: 'number', description: 'Saved gap between spreads on A4 in with-bleed mode (0..12 mm).', minimum: 0, maximum: 12 },
        nupStripMode: { type: 'boolean', description: 'Legacy alias for single-row strip layout (use nupLayoutMode when possible).' },
        nupLayoutMode: {
          type: 'string',
          description: 'A4 packing mode: repeat-columns (identical copies per column/row, zero staircase), strip (1 horizontal row, default for 1 copy), or grid.',
          enum: ['repeat-columns', 'strip', 'grid'],
        },
        nupCopies: { type: 'integer', description: 'Requested run copies when nupLayoutMode is repeat-columns (1..100).', minimum: 1, maximum: 100 },
        nupCutMode: {
          type: 'string',
          description: 'A4 cutting mode: shared-cut (default, flush zero-gap single cut) or with-bleed (bleed + gap, two cuts).',
          enum: ['shared-cut', 'with-bleed'],
        },
        nupSharedCutInnerLine: { type: 'boolean', description: 'Draw a single deduplicated ultra-thin cut line along internal seams in shared-cut mode (default false).' },
        nupSharedCutOuterBleed: { type: 'boolean', description: 'Keep bleed only along the outer perimeter of the block in shared-cut mode (default false).' },
        cutLineStyle: {
          type: 'string',
          description: 'Cut guide style on A4 sheets (default: dense dotted).',
          enum: ['dotted', 'dashed', 'dash-dot', 'solid', 'corner-ticks', 'none'],
        },
        cutLineWidthPt: { type: 'number', description: 'Cut guide stroke thickness in pt (0.1..1.2, default 0.45 for dotted).', minimum: 0.1, maximum: 1.2 },
        cutLineGapPt: { type: 'number', description: 'Spacing between dots or dashes in pt (0.4..8, default 0.9 for dotted).', minimum: 0.4, maximum: 8 },
        nupUsePrinterMarginsAsPageMargins: { type: 'boolean', description: 'Place A4 block flush to paper edge so factory edges serve as cuts and printer margins act as page margins (default false).' },
        cutLinesExtendToMargin: { type: 'boolean', description: 'Extend cut guides from block corners to A4 printable margin (default true).' },
        nupAnchor: {
          type: 'string',
          description: 'Placement of the spread block inside the A4 printable area (mirrored on backs).',
          enum: ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
        },
        nupAnchorOffsetXMm: { type: 'number', description: 'Extra horizontal offset from corner anchor in mm (0..200, default 0).', minimum: 0, maximum: 200 },
        nupAnchorOffsetYMm: { type: 'number', description: 'Extra vertical offset from corner anchor in mm (0..150, default 0).', minimum: 0, maximum: 150 },
        defaultFont: { type: 'string', description: 'Default font family.', maxLength: 64 },
        defaultFontSizePt: { type: 'number', description: 'Default body font size in pt.', minimum: 3.5, maximum: 24 },
        defaultLineHeight: { type: 'number', description: 'Default line height multiplier.', minimum: 1.0, maximum: 2.5 },
        defaultTextColor: { type: 'string', description: 'Default hex text color.', maxLength: 16 },
        paperTint: { type: 'string', description: 'Default hex paper background color.', maxLength: 16 },
        headerText: { type: 'string', description: 'Running header text.', maxLength: 120 },
        footerText: { type: 'string', description: 'Running footer text.', maxLength: 120 },
        showPageNumbers: { type: 'boolean', description: 'Show folio numbers globally.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'import_manuscript',
    title: 'Пакетный импорт стихов из текста/Markdown',
    category: 'edit',
    description:
      'Splits raw TXT/Markdown manuscript text into individual poems (by ---, ***, Markdown headings, or blank blocks) and lays them onto pages with auto sheet expansion.',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {
        rawText: {
          type: 'string',
          description: 'Full manuscript text in Markdown or plain text.',
          maxLength: 250000,
        },
        mode: {
          type: 'string',
          description: 'Replace poems starting at p.5 or append after existing poems.',
          enum: ['replace', 'append'],
        },
        dryRun: {
          type: 'boolean',
          description: 'When true, only parses and returns preview counts without modifying the project.',
        },
      },
      required: ['rawText'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_snapshot',
    title: 'Сохранить локальный снимок',
    category: 'edit',
    description: 'Creates a named local backup snapshot before major layout changes.',
    readOnly: false,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
          description: 'Short human-readable snapshot label.',
          maxLength: 120,
        },
      },
      required: ['label'],
      additionalProperties: false,
    },
  },
  {
    name: 'undo',
    title: 'Отменить действие (Undo)',
    category: 'edit',
    description: 'Reverts the most recent project mutation via the Undo stack.',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'redo',
    title: 'Повторить действие (Redo)',
    category: 'edit',
    description: 'Re-applies the most recently undone mutation via the Redo stack.',
    readOnly: false,
    usesUndoHistory: true,
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'navigate',
    title: 'Переключить раздел или страницу',
    category: 'navigate',
    description:
      'Switches the active studio view (editor, manuscript, imposition, preview3d, projects, help), active page, theme, or opens the export dialog.',
    readOnly: false,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {
        tab: {
          type: 'string',
          description: 'Workspace tab to open.',
          enum: ['editor', 'manuscript', 'imposition', 'preview3d', 'projects', 'help'],
        },
        pageNumber: {
          type: 'integer',
          description: 'Optional 1-indexed page number to select.',
          minimum: 1,
          maximum: 100,
        },
        theme: {
          type: 'string',
          description: 'Optional UI theme override.',
          enum: ['dark', 'light'],
        },
        openExportTab: {
          type: 'string',
          description: 'Optional export dialog tab to open.',
          enum: ['pdf', 'docx', 'html'],
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'export_file',
    title: 'Экспорт PDF / A4 duplex / Word / HTML / Печать',
    category: 'export',
    description:
      'Generates a Smart PDF (with optional A4 duplex N-up, feed marks, dx/dy calibration, sideFilter), editable Word (.docx), project JSON, standalone HTML copy, or triggers direct printing.',
    readOnly: true,
    usesUndoHistory: false,
    inputSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          description: 'Output format or print action.',
          enum: ['smart-pdf', 'single-pages-pdf', 'print-pdf', 'docx', 'json', 'standalone-html'],
        },
        download: {
          type: 'boolean',
          description: 'Trigger browser file download (default true).',
        },
        renderEngine: {
          type: 'string',
          description: 'PDF text engine.',
          enum: ['vector', 'raster'],
        },
        dpi: {
          type: 'integer',
          description: 'DPI for raster PDF engine.',
          enum: [300, 450, 600],
        },
        nupOnA4: {
          type: 'boolean',
          description: 'Arrange spreads cleanly onto landscape A4 sheets with shared cut marks.',
        },
        duplexMethod: {
          type: 'string',
          description: 'Duplex printing workflow.',
          enum: ['manual', 'auto'],
        },
        duplexFlip: {
          type: 'string',
          description: 'Paper flip edge for duplex printing.',
          enum: ['short-edge', 'long-edge'],
        },
        duplexPageOrder: {
          type: 'string',
          description: 'Page order inside PDF for manual or auto duplex.',
          enum: ['fronts-then-backs', 'interleaved'],
        },
        reverseBackOrder: {
          type: 'boolean',
          description: 'Reverse back-side order for face-up output trays.',
        },
        includeFeedMarks: {
          type: 'boolean',
          description: 'Include subtle feed-edge & mirror registration marks (▸/▲ and ⊕).',
        },
        includeBleed: {
          type: 'boolean',
          description: 'Include bleed allowance.',
        },
        includeCropMarks: {
          type: 'boolean',
          description: 'Include vector crop marks.',
        },
        includeFoldMarks: {
          type: 'boolean',
          description: 'Include spine fold/score marks.',
        },
        embedProjectSource: {
          type: 'boolean',
          description: 'Embed strofa_project.json inside PDF for lossless re-opening.',
        },
        duplexOffsetXMm: {
          type: 'number',
          description: 'Horizontal back-side calibration offset in mm (-15..+15).',
          minimum: -15,
          maximum: 15,
        },
        duplexOffsetYMm: {
          type: 'number',
          description: 'Vertical back-side calibration offset in mm (-15..+15).',
          minimum: -15,
          maximum: 15,
        },
        sideFilter: {
          type: 'string',
          description: 'Output all sides, only fronts, only backs, or a single calibration test sheet.',
          enum: ['all', 'fronts', 'backs', 'test-sheet'],
        },
        creepMode: {
          type: 'string',
          description: 'Optional override for creep compensation model (defaults to project setting).',
          enum: ['trim-width', 'shift-content'],
        },
        printerMarginMm: {
          type: 'number',
          description: 'Optional safe A4 printer margin override in mm (0..25).',
          minimum: 0,
          maximum: 25,
        },
        nupGapMm: {
          type: 'number',
          description: 'Optional inter-spread gap override in with-bleed mode (0..12 mm).',
          minimum: 0,
          maximum: 12,
        },
        nupStripMode: {
          type: 'boolean',
          description: 'Optional legacy alias for single-row strip layout.',
        },
        nupLayoutMode: {
          type: 'string',
          description: 'Optional A4 packing mode override (repeat-columns, strip, or grid).',
          enum: ['repeat-columns', 'strip', 'grid'],
        },
        nupCopies: {
          type: 'integer',
          description: 'Optional run copies override when nupLayoutMode is repeat-columns (1..100).',
          minimum: 1,
          maximum: 100,
        },
        nupCutMode: {
          type: 'string',
          description: 'Optional cutting mode override: shared-cut (flush single cut) or with-bleed.',
          enum: ['shared-cut', 'with-bleed'],
        },
        nupSharedCutInnerLine: {
          type: 'boolean',
          description: 'Optional override to draw a single deduplicated seam line in shared-cut mode.',
        },
        nupSharedCutOuterBleed: {
          type: 'boolean',
          description: 'Optional override to keep bleed only on the outer block perimeter in shared-cut mode.',
        },
        cutLineStyle: {
          type: 'string',
          description: 'Optional A4 cut guide style override.',
          enum: ['dotted', 'dashed', 'dash-dot', 'solid', 'corner-ticks', 'none'],
        },
        cutLineWidthPt: {
          type: 'number',
          description: 'Optional cut guide stroke width override in pt (0.1..1.2).',
          minimum: 0.1,
          maximum: 1.2,
        },
        cutLineGapPt: {
          type: 'number',
          description: 'Optional spacing between dots or dashes override in pt (0.4..8).',
          minimum: 0.4,
          maximum: 8,
        },
        nupUsePrinterMarginsAsPageMargins: {
          type: 'boolean',
          description: 'Optional override to place A4 block flush to paper edge (factory edge = cut).',
        },
        cutLinesExtendToMargin: {
          type: 'boolean',
          description: 'Optional override to extend cut guides to the A4 printable margin.',
        },
        nupAnchor: {
          type: 'string',
          description: 'Optional block placement anchor override inside the A4 printable area.',
          enum: ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
        },
        nupAnchorOffsetXMm: {
          type: 'number',
          description: 'Optional horizontal offset from corner anchor in mm (0..200).',
          minimum: 0,
          maximum: 200,
        },
        nupAnchorOffsetYMm: {
          type: 'number',
          description: 'Optional vertical offset from corner anchor in mm (0..150).',
          minimum: 0,
          maximum: 150,
        },
        printWhiteBackground: {
          type: 'boolean',
          description: 'Force pure white paper background during PDF export (ideal for B&W printers); automatically flips light ink to dark ink.',
        },
      },
      required: ['format'],
      additionalProperties: false,
    },
  },
] as const;

export const AGENT_TOOL_MAP = new Map<string, AgentToolDefinition>(
  AGENT_TOOL_DEFINITIONS.map((tool) => [tool.name, tool])
);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface ValidationResult {
  ok: true;
  args: Record<string, unknown>;
}

export interface ValidationFailure {
  ok: false;
  code: 'UNKNOWN_TOOL' | 'INVALID_ARGS';
  message: string;
}

function validateValue(
  keyPath: string,
  value: unknown,
  schema: JsonSchemaProperty
): string | null {
  if (schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
      return `"${keyPath}" must be an integer.`;
    }
    if (schema.minimum !== undefined && value < schema.minimum) {
      return `"${keyPath}" must be >= ${schema.minimum}.`;
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      return `"${keyPath}" must be <= ${schema.maximum}.`;
    }
  } else if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return `"${keyPath}" must be a finite number.`;
    }
    if (schema.minimum !== undefined && value < schema.minimum) {
      return `"${keyPath}" must be >= ${schema.minimum}.`;
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      return `"${keyPath}" must be <= ${schema.maximum}.`;
    }
  } else if (schema.type === 'string') {
    if (typeof value !== 'string') {
      return `"${keyPath}" must be a string.`;
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      return `"${keyPath}" exceeds maxLength (${schema.maxLength}).`;
    }
  } else if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') {
      return `"${keyPath}" must be a boolean.`;
    }
  } else if (schema.type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return `"${keyPath}" must be an object.`;
    }
    const obj = value as Record<string, unknown>;
    const allowedProps = schema.properties || {};
    for (const [subKey, subVal] of Object.entries(obj)) {
      if (FORBIDDEN_KEYS.has(subKey)) {
        return `"${keyPath}.${subKey}" is not allowed.`;
      }
      const subSchema = allowedProps[subKey];
      if (!subSchema) {
        if (schema.additionalProperties === false) {
          return `Unknown property "${keyPath}.${subKey}".`;
        }
        continue;
      }
      const nestedErr = validateValue(`${keyPath}.${subKey}`, subVal, subSchema);
      if (nestedErr) return nestedErr;
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value)) {
      return `"${keyPath}" must be an array.`;
    }
  }

  if (schema.enum && !schema.enum.includes(value as string | number | boolean)) {
    return `"${keyPath}" must be one of: ${schema.enum.join(', ')}.`;
  }

  return null;
}

export function validateToolArgs(
  toolName: string,
  rawArgs: unknown
): ValidationResult | ValidationFailure {
  const def = AGENT_TOOL_MAP.get(toolName);
  if (!def) {
    return {
      ok: false,
      code: 'UNKNOWN_TOOL',
      message: `Unknown tool "${toolName}". Call listTools() to discover available commands.`,
    };
  }

  const input = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
  if (typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      code: 'INVALID_ARGS',
      message: 'Tool arguments must be a plain JSON object.',
    };
  }

  const record = input as Record<string, unknown>;
  const safeArgs: Record<string, unknown> = {};

  for (const reqKey of def.inputSchema.required || []) {
    if (!(reqKey in record) || record[reqKey] === undefined) {
      return {
        ok: false,
        code: 'INVALID_ARGS',
        message: `Missing required argument "${reqKey}" for tool "${toolName}".`,
      };
    }
  }

  for (const [key, val] of Object.entries(record)) {
    if (val === undefined) continue;
    if (FORBIDDEN_KEYS.has(key)) {
      return {
        ok: false,
        code: 'INVALID_ARGS',
        message: `Forbidden property "${key}".`,
      };
    }
    const propSchema = def.inputSchema.properties[key];
    if (!propSchema) {
      return {
        ok: false,
        code: 'INVALID_ARGS',
        message: `Unknown argument "${key}" for tool "${toolName}".`,
      };
    }
    const err = validateValue(key, val, propSchema);
    if (err) {
      return {
        ok: false,
        code: 'INVALID_ARGS',
        message: err,
      };
    }
    safeArgs[key] = val;
  }

  return { ok: true, args: safeArgs };
}

export interface AgentManifest {
  protocol: string;
  version: string;
  name: string;
  description: string;
  transports: {
    webmcp: string[];
    windowGlobal: string;
    postMessage: {
      protocol: string;
      originPolicy: string;
      requestEnvelope: Record<string, string>;
    };
    discovery: {
      schemaJson: string;
      llmsTxt: string;
      llmsFullTxt: string;
      agentsMd: string;
      skills: string[];
    };
  };
  safety: {
    noEval: true;
    strictJsonSchemaValidation: true;
    undoRedoProtectedMutations: true;
    cloudDestructiveActionsExcluded: true;
  };
  tools: readonly AgentToolDefinition[];
}

export function buildAgentManifest(): AgentManifest {
  return {
    protocol: STROFA_AGENT_PROTOCOL,
    version: STROFA_AGENT_API_VERSION,
    name: 'Strofa Poetry Chapbook Studio',
    description:
      'Client-side WYSIWYG poetry micro-booklet studio (A5–A9 page-first formats, Manuscript break editor with auto page count default, 48 verified Cyrillic fonts with live hover/specimen preview, customizable paper background with pure-white B&W PDF export, per-page margin overrides with bold canvas highlight and reset, live mm margin/bleed guides, IndexedDB ↔ Firestore offline-first mirror sync with parallel local save status, BYO-Firebase self-hosted config mode, multi-role cloud collaboration with owner/typesetter/editor/viewer RBAC, creator labels and project info summary, admin role/revoke controls, typed confirmation for destructive deletes, contextual ? help drawer, #join links & local SVG QR codes, opt-in anonymous guest invites, unauthenticated #view read-only snapshots, saddle-stitch imposition with Model 2 trim-width creep and reflow resize, A4 duplex N-up with repeat-columns/strip/grid, shared-cut flush mode, dense dotted cut lines with presets, printer margin test sheet, edge-as-cut mode with safety analysis, direct print, Smart PDF, Word .docx, GitHub Pages hosting, and self-contained HTML export).',
    transports: {
      webmcp: ['document.modelContext.registerTool', 'navigator.modelContext.registerTool'],
      windowGlobal: 'window.strofa',
      postMessage: {
        protocol: STROFA_AGENT_PROTOCOL,
        originPolicy: 'same-origin-only (default)',
        requestEnvelope: {
          protocol: STROFA_AGENT_PROTOCOL,
          id: 'unique request correlation id',
          type: 'listTools | getSchema | getState | call',
          tool: 'tool name (when type=call)',
          args: 'JSON object matching tool inputSchema',
        },
      },
      discovery: {
        schemaJson: '/agent-tools.json',
        llmsTxt: '/llms.txt',
        llmsFullTxt: '/llms-full.txt',
        agentsMd: '/agent/AGENTS.md',
        skills: [
          '/agent/strofa-typesetting-SKILL.md',
          '/agent/strofa-print-prep-SKILL.md',
          '/agent/strofa-firebase-ops-SKILL.md',
          '/agent/strofa-appcheck-recaptcha-SKILL.md',
          '/agent/strofa-dev-deploy-troubleshooting-SKILL.md',
        ],
      },
    },
    safety: {
      noEval: true,
      strictJsonSchemaValidation: true,
      undoRedoProtectedMutations: true,
      cloudDestructiveActionsExcluded: true,
    },
    tools: AGENT_TOOL_DEFINITIONS,
  };
}
