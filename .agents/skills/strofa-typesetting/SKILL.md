---
name: strofa-typesetting
description: Typeset, structure, format (A5–A9), import manuscripts, split pages in the Manuscript tab, adjust typography, check live mm margins and offline sync status, and validate poetry micro-booklets inside Strofa via window.strofa, WebMCP (document.modelContext), or same-origin postMessage. Use when creating or editing a poetry chapbook, importing poems, changing page sizes, fixing overflow/contrast warnings, or creating safe backup snapshots.
compatibility: Runs in any browser hosting Strofa (web app, GitHub Pages docs/index.html, or offline strofa-standalone.html) via WebMCP or window.strofa JS API.
metadata:
  author: Strofa
  version: "1.5.0"
  protocol: strofa.agent.v1
---

# Strofa Typesetting Workflow

You are controlling **«Строфа»**, a Russian poetry chapbook typesetting studio. Use the typed agent API (`window.strofa.call(tool, args)` or registered WebMCP tools) rather than fragile DOM scraping.

## Core Safety Rules
- **Always snapshot before major restructuring**: call `create_snapshot` before changing paper formats, replacing manuscripts, or resizing sheets.
- All document edits flow through Undo/Redo (`undo`, `redo`).
- Never expect or request cloud deletion, account sign-out, admin/allowlist mutations (`/admins`, `/appConfig/access`, `/allowedCreators`), or global user preference mutations (`/users/{uid}/preferences/defaults`) — those are intentionally excluded from `strofa.agent.v1`.
- **Per-user default settings**: New projects created by humans automatically inherit pinned user defaults (format-scoped margins, bleed, and font size under `byFormat[formatId]`, global typography/layout, and duplex prefs) stored locally per UID and synced to Firestore for verified `google.com` accounts. Never assume a newly created project always has factory margins or fonts — always inspect `get_project_summary` first.
- The studio opens on a launcher Start Screen (no auto-loaded demo) with a **«Подсказки шагов»** (`guidedHintsEnabled`) toggle and history-aware `#hash` navigation (`pushUrlHash`, so browser Back/Forward moves between visited tabs). Calling a mutating tool (`create_project`, `update_page`, `import_manuscript`, etc.) automatically activates the workspace.
- **Offline-first persistence, allowlist & collaboration (`v1.5.0`)**: Local drafts, up to 10 recent projects, and snapshots live in `IndexedDB` (`strofa_local_db_v1`) with `localStorage` fallback and a parallel `Локально · HH:MM` autosave indicator. When Firebase is configured (BYO-Firebase in `localStorage`, `VITE_FIREBASE_*`, or optional gitignored `firebase-applet-config.json`; without any, the studio runs pure local-only), the top bar shows `AccountMenuButton` (hidden on `file://`) and a **«Сохранить в облако»** button left of «Экспорт» for signed-in verified Google users. Cloud projects show the creator's name in parentheses beside titles and a full **«Информация о проекте»** summary card. Cloud-linked projects maintain a bidirectional offline mirror with Firestore (`persistentLocalCache`), support 4-role RBAC (`owner | typesetter | editor | viewer`) with owner + verified admin role/revoke controls, typed delete confirmations (`УДАЛИТЬ` / exact title / exact email for allowlist), `#join` invites (with optional per-invite Firebase Anonymous guest login), local SVG QR codes, and unauthenticated read-only `#view?key=...` snapshots. Check `get_project_summary().sync` (`state`, `role`, `isReadOnlyPublicView`) before mutating. For browser/DOM agents without WebMCP or `window.strofa`, see `/llms-full.txt`, semantic `<noscript>`, `#hash` routes, and `<main id="main-content">` landmarks.
- Illustrations must be safe raster base64 data URLs (`PNG`, `JPEG`, `WEBP`, `GIF`, max ~220 KB); SVG/HTML/remote URLs are stripped automatically.

## Standard Multi-Step Workflow

### 1. Inspect current state & catalog
1. Call `get_project_summary` to read current title, formatId, page size (mm), sheetCount, totalPages, Undo state, and read-only `sync` status (`state`, `role`, `isReadOnlyPublicView`).
2. Call `get_format_catalog` if choosing a format (`a4-half`=A5, `a5-half`=A6, `a6-half`=A7, `a7-half`=A8, `a8-half`=A9, `b5-half`=B6, `letter-half`, `custom`) or any of the **48 verified Cyrillic fonts** across 5 literary categories (`Антиква`, `Гротеск`, `Акцидентный`, `Рукописный`, `Моноширинный`; humans see a live specimen preview picker in the UI, with 11 core fonts loaded eagerly and 37 lazily).
3. Call `list_pages` (and `get_page` for specific pages) to inspect content before overwriting anything.

### 2. Initialize or switch format safely
- For a brand new booklet: call `create_project` with `{ mode: "empty", title, author, formatId, sheetCount, saveSnapshotFirst: true }`. (Note: human-created new projects default to `'auto'` page count driven by `---` page breaks in `ManuscriptView`, rounding up to multiples of 4.)
- To resize an existing booklet's physical page size: call `set_format` with `applyRecommended: true` so margins, bleed, and readable font sizes automatically adapt (crucial for tiny A7/A8/A9 books!).
- To change page count (always multiples of 4): call `set_sheet_count` with `sheetCount` in `1..25`.

### 3. Import or edit poems
- For multiple poems in Markdown or plain text, first call `import_manuscript` with `{ rawText, mode: "replace" | "append", dryRun: true }` to confirm parsed poem count, titles, and required sheets. Separate poems cleanly with `---` lines.
- Once confirmed, call `import_manuscript` with `dryRun: false`.
- When the human wants to interactively split a long manuscript at the cursor, navigate to `{ tab: "manuscript" }`: humans can insert/remove `---` page breaks with `Ctrl+Enter` (preserving cursor and scroll position), merge cards, use local Undo/Redo, and on mobile use the compact single-row toolbar (`Ещё` menu).
- For individual edits (cover, title page, epigraph, colophon, poem tweaks), call `update_page` with `{ pageNumber, kind?, title?, epigraph?, body?, footerNote? }`.
- For per-page visual polish (drop caps, ornaments, alignment, font size, colors, or individual `marginTopMm` / `marginBottomMm` / `marginInnerMm` / `marginOuterMm`), call `set_page_style`. Individual page margins are protected from global `update_booklet_settings` edits and brightly highlighted on the canvas (`●` bold terracotta pill); call `set_page_style` with `{ pageNumber, resetMargins: true }` to reset only margins back to booklet defaults, or `{ pageNumber, reset: true }` to reset all per-page overrides.
- For booklet-wide margins, fonts (with live hover/arrow spread preview on desktop, bottom-sheet preview on mobile, and selected text specimen in `FontPicker`), running headers, or live `paperTint` (default `#FAF7F0`), call `update_booklet_settings` (existing per-page margin overrides are preserved). Humans can inspect contextual `?` help hints in place via the slide-over Help drawer without losing editor state.

### 4. Validate layout & show the human
1. Call `run_preflight` with `{ renderEngine: "vector", includeBleed: true }`.
2. Fix any reported errors (text overflow, cramped margins, low contrast, tiny font) by adjusting page styles (`set_page_style`), booklet font size (`update_booklet_settings`), or splitting long poems across pages.
3. Call `navigate` to show the finished result (`{ tab: "editor", pageNumber: 1 }`, `{ tab: "manuscript" }`, or `{ tab: "preview3d" }`). In the editor's **«Поля и вылет»** guide mode, all four live margin sizes (in mm, including creep offset) render outside the text frame and in the bottom geometry bar.

## Error Handling
- Every tool returns `{ ok: true, result }` or `{ ok: false, error: { code, message } }`.
- If `code === "INVALID_ARGS"`, inspect the schema via `window.strofa.getSchema()` and retry with valid types/ranges.
- If `code === "NOT_FOUND"`, verify `totalPages` via `get_project_summary`.
- If `code === "READ_ONLY"`, the current view is either a public `#view` snapshot or a `viewer` cloud session — advise the human to save a local copy or request a higher role; read/navigate/export tools remain available.
- If `code === "FORBIDDEN_ROLE"`, the active collaborator is `editor` (text-only: `title`, `epigraph`, `body`, `footerNote`); changing `kind`, `set_page_style`, `set_format`, `set_sheet_count`, `update_booklet_settings`, `update_project_meta`, `import_manuscript`, or `create_project` requires `typesetter` or `owner`.
