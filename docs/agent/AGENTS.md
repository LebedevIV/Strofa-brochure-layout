# AGENTS.md — Строфа (Poetry Chapbook Typesetting Studio)

This file follows the open **AGENTS.md** standard (Linux Foundation / Agentic AI Foundation).
For human-oriented overview and quick start, see [`README.md`](./README.md).

## Purpose
**«Строфа»** is a local-first Russian poetry micro-booklet (chapbook) typesetting studio built with React 19, TypeScript, Vite 8, Tailwind CSS v4, Three.js, `pdf-lib`, `jsPDF`, `docx`, and optional Firebase Auth/Firestore cloud collaboration. It compiles as a web app (`dist/`), a single self-contained offline HTML copy (`public/strofa-standalone.html`), and a public GitHub Pages bundle (`docs/index.html`).

## Core Architectural Invariants
1. **Page-first format labels**: User-facing format labels always specify the *finished page size* (not unfolded sheet):
   - `a4-half` = A5 page (`148.5×210 mm`, unfolded `297×210 mm`)
   - `a5-half` = A6 page (`105×148 mm`, unfolded `210×148 mm`)
   - `a6-half` = A7 page (`74×105 mm`, unfolded `148×105 mm`)
   - `a7-half` = A8 page (`52.5×74 mm`, unfolded `105×74 mm`)
   - `a8-half` = A9 page (`37×52 mm`, unfolded `74×52 mm`)
   - `custom` = unfolded sheet `45×45 mm` to `600×600 mm`.
2. **Saddle-stitch imposition**: Every project has `1..25` physical folded sheets (`4..100` pages, always a multiple of 4). Never break `resizePagesForSheetCount()` back-cover relocation or creep offset math.
3. **A4 duplex N-up engine (`src/utils/pdfProjectArchive.ts`)**: Small formats place clean cells onto landscape A4 (`marginMm: 8`, `0°/90°` auto-rotation): A9 = 9/A4, A8 = 4/A4, A7 = 2/A4 (`90°`), A6 = 1/A4 centered. Defaults: **Model 2 (`creepMode: 'trim-width'`)**, resize **`reflow`**, **`nupCutMode: 'shared-cut'`** (flush zero-gap single cut, never overwriting saved `bleedMm`/`nupGapMm`; optional `nupSharedCutInnerLine: false` deduplicated single line per seam and `nupSharedCutOuterBleed: false` outer-perimeter bleed via PDF clipping), dense **`dotted`** cut lines (`cutLineWidthPt: 0.45`, `cutLineGapPt: 0.9`, `CURRENT_CUT_LINE_STYLE_VERSION = 2` migrating legacy pre-v2 `'dashed'` → `'dotted'`, plus named custom presets in `localStorage` `strofa_cut_line_presets_v1` via `src/utils/cutLinePresets.ts`), **`cutLinesExtendToMargin: true`** (guides reach A4 printable bounds without crossing artwork/bleed), **`nupAnchor: 'center'`** (corner mode defaults to `'bottom-left'` `0/0` mm with mirrored back), optional **`nupUsePrinterMarginsAsPageMargins`** (flushes block to A4 `0 mm`, suppresses flush outer guides, runs `analyzePrinterEdgeSafety()` for `90°` rotation/duplex mirroring/creep/per-page margins/headers/footers/frames/non-white bg/full-bleed), printer margin quick chips (`0/4/6/8 mm`) + 1-page A4 calibration PDF (`exportPrinterMarginsTestPdfBlob()`), and layout modes `repeat-columns` (zero staircase), `strip` (default for 1 copy), and `grid`. Feed/registration marks use `▸`/`▲` + corner dot on FRONT and mirror `⊕` on BACK, supporting `dx/dy` mm calibration, manual/auto duplex, `fronts-then-backs` / `interleaved`, `reverseBackOrder`, and `sideFilter`.
4. **Start Screen launcher, 3-state theme & always-visible HTML export**:
   - The app opens on `StartScreen` by default (never auto-loading the demo project) unless an embedded standalone state, `?project=` invite query, or `autoOpenLastProject === true` preference is set.
   - `src/utils/recentProjects.ts` + `src/utils/localDb.ts` store up to 10 unique recent entries, the active draft, and snapshots in **IndexedDB** (`strofa_local_db_v1`) with lightweight `localStorage` fallback and `navigator.storage.persist()` request (collapsing random-ID demo copies via `DEMO_DEDUP_KEY` on both read and write). Renamed demo copies become independent user projects.
   - `ThemeCycleButton` (`light` → `dark` → `system`, persisted in `src/utils/themePreference.ts`), the **«HTML-копия»** export trigger, and `AccountMenuButton` (Google sign-in / avatar menu; hidden on `file://` and when `!isCloudConfigured`) stay visible on both the Start Screen header and the workspace sub-bar. When signed in with a verified Google account, **«Сохранить в облако»** sits directly left of **«Экспорт»** (switching to an emerald **«В облаке»** badge when cloud-linked). When `!hasActiveProject`, the export modal locks to HTML-only mode and exports a clean `strofa_studio_offline.html` without embedding a hidden seed project.
   - Manual tab/section navigation writes history-aware `#hash` URLs via `pushUrlHash()` in `src/utils/deepLinks.ts`, so browser Back/Forward moves naturally between visited tabs and returns to `StartScreen` when the hash is empty.
   - There is intentionally no separate «Settings» tab yet; `autoOpenLastProject` and the **«Подсказки шагов»** (`guidedHintsEnabled`) toggle live on `StartScreen` and mirror inside `ProjectsPanel`.
5. **Manuscript tab & live margin guides**:
   - `ManuscriptView` supports inserting/removing `---` page breaks at the cursor (`Ctrl+Enter`) while preserving exact `selectionStart`/`selectionEnd` and `scrollTop` via `useLayoutEffect` + `focus({ preventScroll: true })`, merging cards, local Undo/Redo (never calling parent `setState` inside state updaters), auto-apply, and a compact single-row mobile toolbar with an accessible «Ещё» menu.
   - `WysiwygPageCanvas` renders live mm margin sizes (including creep offsets) strictly outside the dashed text box in **«Поля и вылет»** mode and in the bottom geometry readout. Per-page margin overrides (`marginTopMm`/`Bottom`/`Inner`/`Outer` on `PageStyleOverrides`) are protected from global margin edits until reset (`↺` or reset-all) and brightly highlighted directly on the page (`●` bold terracotta pill/border) and in `InspectorPanel`.
6. **Offline-first bidirectional mirroring (`IndexedDB` ↔ Firestore) & Multi-role Cloud Collaboration**:
   - Firestore uses `initializeFirestore` with `persistentLocalCache({ tabManager: persistentMultipleTabManager() })` (gracefully falling back to `getFirestore`).
   - Cloud-linked entries persist `MirrorSyncMeta` (`cloudProjectId`, `ownerUid`, `lastSyncedAtMs`, `dirtyPages`, `metaDirty`) in `IndexedDB` (`project.isCloud` stays `false` when cached locally).
   - `src/utils/mirrorSync.ts` (`planMirrorSync`) reconciles automatically on recent-project open, auth sign-in, and `online` events: enforces owner isolation (`ownerUid !== currentUid` → `skip`), merges non-overlapping page edits, preserves local edits and writes a safety auto-snapshot on same-page conflicts (including same-UID edits from another device), and unlinks without resurrecting when `fetchCloudProjectSnapshot` (`getDocFromServer`) or live `onProjectDeleted` confirms cloud deletion.
   - **4-role RBAC (`src/utils/collabRoles.ts`)**: `owner`, `typesetter` (full layout/format/sheet/style/margin/cut edits), `editor` (text-only: `title`, `epigraph`, `body`, `footerNote`), and `viewer` (read-only + export).
   - **Creator allowlist & Admin RBAC (`src/utils/accessControl.ts`)**: New cloud project creation is gated by `/admins/{uid}` (console-only), `/appConfig/access` (`creationMode: 'allowlist' | 'open'`, fail-closed default `'allowlist'`), and `/allowedCreators/{emailKey}` (non-admin `list` denied in `firestore.rules`). Verified admins see a `· Администратор` badge and **«Управление доступом»** item inside `AccountMenuButton`, which navigates to `#projects` and smoothly scrolls/highlights `AdminAccessCard` (`#admin-access-panel`). Existing owners retain full access to existing projects, invites, and `#view` snapshots even when restricted from creating new ones (and see a copyable UID card).
   - **Fork / self-hosted Firebase config (`src/utils/firebaseConfig.ts`)**: Loads `VITE_FIREBASE_*` env vars first, then optional `import.meta.glob` `firebase-applet-config.json`, falling back cleanly to pure local-only `IndexedDB` mode (`!isCloudConfigured`) with zero errors. Placeholder dashes/words (`-`, `–`, `—`, `none`, `n/a`, etc.) are ignored; optional `VITE_FIREBASE_MEASUREMENT_ID` must match `^G-[A-Z0-9]+$` (leave empty when unused). See [`SELF_HOST_FIREBASE.md`](./SELF_HOST_FIREBASE.md), `.env.example`, and `firebase-applet-config.example.json`.
   - **Two non-Google guest access options**: (1) opt-in per-invite **Firebase Anonymous Auth** (`allowAnonymous: true`, `isGuest: true` on member doc, requires enabling *Anonymous* in Firebase Console; owner/create/delete/invite management stay strictly verified Google-only); (2) unauthenticated read-only published snapshots under **`/sharedViews/{shareKey}`** (+ `/pages` subcollection, 26-char CSPRNG key in `#view?key=...` fragment, manual publish/update/rotate/delete by owner).
   - **Share secrets & local QR**: `#join` links (`26`-char CSPRNG) and `#view` snapshot keys stay strictly in URL `#fragment` (never query strings); QR codes render locally via `qrcode-generator` SVG (zero external API calls).
7. **Standalone HTML & GitHub Pages parity (`https://` vs `file://`)**: Every UI, Help, font, theme, or agent API change **must** remain compatible with `scripts/build-standalone.mjs`, `src/utils/standaloneHtml.ts` (`captureSelfStandaloneTemplate()`), `public/strofa-standalone.html`, and `docs/index.html` (byte-for-byte identical single-file bundle, relative discovery links `./agent-tools.json` & `./llms.txt`, OpenGraph tags, `viewport-fit=cover`, matching `<body>` classes, `strofa-agent-api` meta tag, `http(s)://` stylesheet check, offline Liberation Serif/Sans fallbacks).
   - On **GitHub Pages (`https://`)**: unauthenticated `#view?key=...` snapshots work immediately when online; Google login & anonymous guest `#join` require adding the host domain to Firebase *Authorized domains* (plus enabling *Anonymous* for guests). If restricting the Web API key by HTTP referrer in Google Cloud Console, allow **both** `https://<user>.github.io/*` and `https://<projectId>.firebaseapp.com/*` (otherwise Google popup returns `"The requested action is invalid"`). Running `npm run build` embeds the active Firebase config into `docs/index.html` and `public/strofa-standalone.html` — forks must configure their own Firebase first.
   - On **downloaded local HTML (`file://`)**: all editing, 3D, imposition, and PDF/DOCX/HTML exports work 100% offline, while Google popup login is blocked, anonymous guest auth is unreliable, `AccountMenuButton` stays hidden, and `file://` URLs cannot be shared with others — use **«HTML-копия со встроенным проектом»** (`strofa_app_*.html`) for offline sharing.
8. **Security & privacy invariants** (details in [`security_spec.md`](./security_spec.md)):
   - Never expose arbitrary JS execution (`eval`), wildcard `postMessage('*')`, cloud-destructive actions (`deleteCloudProject`, `signOut`, sharing permission changes), or admin/allowlist mutations (`/admins`, `/appConfig/access`, `/allowedCreators`) in agent connectors.
   - All agent-driven document mutations go through `updateProjectWithHistory` (Undo/Redo stack) and strict JSON Schema validation (`src/agent/toolDefinitions.ts`, rejecting `__proto__`, `constructor`, `prototype`).
   - All untrusted `.json` and Smart PDF imports pass through `sanitizeImportedChapbookProject()` / `stripDangerousKeys()` (`src/utils/imposition.ts`).
   - Illustrations allow only base64 raster data URLs (`PNG`, `JPEG`, `JPG`, `WEBP`, `GIF`, max 220 KB) in both `sanitizePageIllustration()` and `firestore.rules`. Color strings must match `^#[0-9a-fA-F]{3,8}$`.
   - Use `crypto.getRandomValues` (never `Math.random()`) for share codes, project IDs, and snapshot IDs.
   - Keep `.docx` ZIP extraction (`src/utils/bulkImport.ts`) and Smart PDF zlib decompression (`src/utils/pdfProjectArchive.ts`) strictly size-bounded.
   - Firestore subcollection rules require `exists(projectPath(projectId))` so deleted projects immediately revoke access to any remaining subcollection docs; `handleFirestoreError()` omits raw user email addresses from console/thrown logs.
   - Cloud projects and offline mirror sync are strictly owner-isolated per Google account; local `IndexedDB`/`localStorage` recents and drafts are scoped per browser profile (shared-device caveat).
   - Never commit private keys; `firebase-applet-config.json` contains only public Web SDK identifiers protected by `firestore.rules` (use `firebase-applet-config.example.json` as a template for forks).
   - Keep the primary editor interface clean for humans; agent docs and downloads live subtly inside **Справка**.

## Agent Runtime Connectors (`strofa.agent.v1`, v1.4.0)
The live page exposes 19 validated tools from a single source of truth (`src/agent/toolDefinitions.ts`), including live `get_imposition_plan` (`computeA4SheetsLayout` + Model 2 + `shared-cut` + `cutLineGapPt` + `nupUsePrinterMarginsAsPageMargins` + live `printerEdgeSafety` report), `get_project_summary` active A4/cut/cut-line/edge-as-cut defaults + read-only `sync` summary (including `role`: `owner | typesetter | editor | viewer` and `isReadOnlyPublicView`), `set_page_style` per-page margins + `resetMargins`, and full A4/cutting/cut-line/edge-as-cut/anchor/creep controls in `update_booklet_settings` and `export_file`. Mutating tools enforce role gating and return `READ_ONLY` (on `#view` snapshots or `viewer` role) or `FORBIDDEN_ROLE` (when `editor` requests structural/layout/style mutations):
- **WebMCP (W3C Draft)**: `document.modelContext.registerTool(..., { signal })` with fallback to early `navigator.modelContext.registerTool` (never calls deprecated `provideContext()`).
- **Direct JS API**: `window.strofa` (`listTools()`, `getSchema()`, `getState()` incl. read-only `sync` summary with `role` & `isReadOnlyPublicView`, `call(name, args)`, `subscribe(cb)`), frozen via `Object.freeze`.
- **`postMessage` bridge**: same-origin only (`protocol: 'strofa.agent.v1'`), rejecting cross-origin callers (and restricting opaque `file://` replies strictly to self-window).
- **Discovery files** (mirrored in both `public/` and `docs/`): `agent-tools.json`, `llms.txt`, `agent/AGENTS.md`, `agent/strofa-typesetting-SKILL.md`, `agent/strofa-print-prep-SKILL.md`.

## Key Project Map
- `src/App.tsx` — App shell, Start Screen routing, `#join`/`#view` hash routing, IndexedDB hydration, mirror reconciliation, history stack, cloud sync, agent host binding.
- `src/components/` — `StartScreen`, `AccountMenuButton`, `AdminAccessCard`, `ThemeCycleButton`, `WysiwygPageCanvas` (live mm margin/bleed labels), `ManuscriptView` (cursor-preserving breaks + compact mobile toolbar), `InspectorPanel`, `ImpositionView`, `Booklet3DViewer`, `PdfExportModal`, `BulkImportModal`, `NewProjectModal`, `ProjectsPanel`, `ShareProjectSection`, `HelpView`, `AgentApiHelpSection`, `ErrorBoundary`.
- `src/agent/` — `toolDefinitions.ts` (schemas + validators, v1.4.0), `strofaAgentCore.ts` (controller + `sync` role/read-only summary + `READ_ONLY`/`FORBIDDEN_ROLE` gating + `printerEdgeSafety`), `adapters.ts` (WebMCP / `window.strofa` / `postMessage`), `agentDocsBundle.ts` (`?raw` Help downloads), `agentApi.test.ts`.
- `src/services/firebase.ts` — Google Auth, opt-in Anonymous guest auth, multi-tab `persistentLocalCache` Firestore, creator allowlist/admin helpers (`/admins`, `/appConfig/access`, `/allowedCreators`), `/invites`, `/members`, `/sharedViews` snapshots, authoritative `fetchCloudProjectSnapshot`, `onProjectDeleted`, CRUD, real-time sync.
- `src/utils/` — Pure logic (`imposition`, `collabRoles`, `accessControl`, `firebaseConfig`, `deepLinks`, `cutLinePresets`, `localDb`, `recentProjects`, `mirrorSync`, `manuscript`, `themePreference`, `historyStack`, `collabMerge`, `preflight`, `bulkImport`, `docxExporter`, `pdfExporter`, `pdfProjectArchive`, `directPrint`, `vectorPdfRenderer`, `pageRenderer`, `helpExporter`, `standaloneHtml`) + `*.test.ts`.
- `.agents/skills/` — Canonical cross-tool skills (`strofa-typesetting/SKILL.md`, `strofa-print-prep/SKILL.md`, v1.4.0; auto-discovered by Codex CLI, Cursor, and Gemini CLI).
- `scripts/` — `generate-agent-manifest.mjs` & `build-standalone.mjs`.
- `docs/` — Public GitHub Pages output (`index.html`, `.nojekyll`, `agent-tools.json`, `llms.txt`, `agent/*`).
- `firestore.rules`, `firebase-blueprint.json`, `firebase-applet-config.example.json`, `SELF_HOST_FIREBASE.md`, `security_spec.md`, `CLOUDFLARE_DEPLOY.md`.

## Development & Verification Commands
```bash
# Type-check
npm run lint

# Lint Firestore security rules
npx eslint firestore.rules

# All unit tests (pure logic, recents, theme, security sanitizers, PDF/DOCX/standalone, agent API)
npx tsx --test src/utils/*.test.ts src/agent/*.test.ts

# Full production build (regenerates public/agent-tools.json, public/agent/*, public/strofa-standalone.html, docs/* for GitHub Pages, and dist/)
npm run build
```

## Editing Guidelines
- Keep pure logic decoupled in `src/utils/` and `src/agent/` so it stays testable under `node:test`.
- When adding or modifying a tool in `src/agent/toolDefinitions.ts`, always update `src/agent/strofaAgentCore.ts`, `src/agent/agentApi.test.ts`, and run `npm run build` so `public/agent-tools.json` stays synced.
- When editing `AGENTS.md` or `.agents/skills/*/SKILL.md`, run `npm run build` so `public/agent/*`, `public/strofa-standalone.html`, and `docs/*` stay synced.
- Keep user-facing UI strings in Russian.
- Keep `public/llms.txt` aligned with `buildLlmsTxtContent()` in `src/agent/agentDocsBundle.ts` (note: `agentDocsBundle.ts` uses Vite `?raw` imports so it cannot be imported directly from plain `tsx` build scripts).
- Cloudflare Pages uses `.node-version` (`22`) and `public/_headers` (`noindex, nofollow`, no `X-Frame-Options` so same-origin PDF direct-print iframes and previews work).
