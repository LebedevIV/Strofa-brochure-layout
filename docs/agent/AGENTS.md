# AGENTS.md — Строфа (Poetry Chapbook Typesetting Studio)

This file follows the open **AGENTS.md** standard (Linux Foundation / Agentic AI Foundation).
For human-oriented overview and quick start, see [`README.md`](./README.md).

## Purpose
**«Строфа»** is a local-first Russian poetry micro-booklet (chapbook) typesetting studio built with React 19, TypeScript, Vite 8, Tailwind CSS v4, Three.js, `pdf-lib`, `jsPDF`, `docx`, and optional Firebase Auth/Firestore cloud collaboration. It compiles both as a web app (`dist/`) and as a single self-contained offline HTML copy (`public/strofa-standalone.html`).

## Core Architectural Invariants
1. **Page-first format labels**: User-facing format labels always specify the *finished page size* (not unfolded sheet):
   - `a4-half` = A5 page (`148.5×210 mm`, unfolded `297×210 mm`)
   - `a5-half` = A6 page (`105×148 mm`, unfolded `210×148 mm`)
   - `a6-half` = A7 page (`74×105 mm`, unfolded `148×105 mm`)
   - `a7-half` = A8 page (`52.5×74 mm`, unfolded `105×74 mm`)
   - `a8-half` = A9 page (`37×52 mm`, unfolded `74×52 mm`)
   - `custom` = unfolded sheet `45×45 mm` to `600×600 mm`.
2. **Saddle-stitch imposition**: Every project has `1..25` physical folded sheets (`4..100` pages, always a multiple of 4). Never break `resizePagesForSheetCount()` back-cover relocation or creep offset math.
3. **A4 duplex N-up engine (`src/utils/pdfProjectArchive.ts`)**: Small formats place clean trim+bleed cells onto landscape A4 (`marginMm: 8`, `gapMm: 3`, `0°/90°` auto-rotation): A9 = 9/A4, A8 = 4/A4, A7 = 2/A4 (`90°`), A6 = 1/A4 centered. Feed/registration marks use `▸`/`▲` + corner dot on FRONT and mirror `⊕` on BACK, supporting `dx/dy` mm calibration, manual/auto duplex, `fronts-then-backs` / `interleaved`, `reverseBackOrder`, and `sideFilter`.
4. **Start Screen launcher, 3-state theme & always-visible HTML export**:
   - The app opens on `StartScreen` by default (never auto-loading the demo project) unless an embedded standalone state, `?project=` invite query, or `autoOpenLastProject === true` preference is set.
   - `src/utils/recentProjects.ts` keeps unique recent entries (collapsing random-ID demo copies via canonical key `DEMO_DEDUP_KEY` on both read and write) with last-modified timestamps. Renamed demo copies become independent user projects.
   - `ThemeCycleButton` (`light` → `dark` → `system`, persisted in `src/utils/themePreference.ts`) and the **«HTML-копия»** export trigger stay visible side-by-side on both the Start Screen header and the workspace sub-bar. When `!hasActiveProject`, the export modal locks to HTML-only mode and exports a clean `strofa_studio_offline.html` without embedding a hidden seed project.
   - There is intentionally no separate «Settings» tab yet; `autoOpenLastProject` lives on `StartScreen` and mirrors inside `ProjectsPanel`.
5. **Standalone HTML parity**: Every UI, Help, font, theme, or agent API change **must** remain compatible with `scripts/build-standalone.mjs`, `src/utils/standaloneHtml.ts` (`captureSelfStandaloneTemplate()`), and `public/strofa-standalone.html` (no relative runtime fetches required for core features, `viewport-fit=cover`, matching `<body>` classes, `strofa-agent-api` meta tag, `http(s)://` stylesheet check, offline Liberation Serif/Sans fallbacks).
6. **Security & privacy invariants** (details in [`security_spec.md`](./security_spec.md)):
   - Never expose arbitrary JS execution (`eval`), wildcard `postMessage('*')`, or cloud-destructive actions (`deleteCloudProject`, `signOut`, sharing permission changes) in agent connectors.
   - All agent-driven document mutations go through `updateProjectWithHistory` (Undo/Redo stack) and strict JSON Schema validation (`src/agent/toolDefinitions.ts`, rejecting `__proto__`, `constructor`, `prototype`).
   - All untrusted `.json` and Smart PDF imports pass through `sanitizeImportedChapbookProject()` / `stripDangerousKeys()` (`src/utils/imposition.ts`).
   - Illustrations allow only base64 raster data URLs (`PNG`, `JPEG`, `JPG`, `WEBP`, `GIF`, max 220 KB) in both `sanitizePageIllustration()` and `firestore.rules`. Color strings must match `^#[0-9a-fA-F]{3,8}$`.
   - Use `crypto.getRandomValues` (never `Math.random()`) for share codes, project IDs, and snapshot IDs.
   - Keep `.docx` ZIP extraction (`src/utils/bulkImport.ts`) and Smart PDF zlib decompression (`src/utils/pdfProjectArchive.ts`) strictly size-bounded.
   - Firestore subcollection rules require `exists(projectPath(projectId))` so deleted projects immediately revoke access to any remaining subcollection docs; `handleFirestoreError()` omits raw user email addresses from console/thrown logs.
   - Cloud projects are isolated per Google account; local `localStorage` recents/drafts are scoped per browser profile (shared-device caveat).
   - Never commit private keys; `firebase-applet-config.json` contains only public Web SDK identifiers protected by `firestore.rules`.
   - Keep the primary editor interface clean for humans; agent docs and downloads live subtly inside **Справка**.

## Agent Runtime Connectors (`strofa.agent.v1`)
The live page exposes 19 validated tools from a single source of truth (`src/agent/toolDefinitions.ts`):
- **WebMCP (W3C Draft)**: `document.modelContext.registerTool(..., { signal })` with fallback to early `navigator.modelContext.registerTool` (never calls deprecated `provideContext()`).
- **Direct JS API**: `window.strofa` (`listTools()`, `getSchema()`, `getState()`, `call(name, args)`, `subscribe(cb)`), frozen via `Object.freeze`.
- **`postMessage` bridge**: same-origin only (`protocol: 'strofa.agent.v1'`), rejecting cross-origin callers (and restricting opaque `file://` replies strictly to self-window).
- **Discovery files**: `/agent-tools.json`, `/llms.txt`, `/agent/AGENTS.md`, `/agent/strofa-typesetting-SKILL.md`, `/agent/strofa-print-prep-SKILL.md`.

## Key Project Map
- `src/App.tsx` — App shell, Start Screen routing, history stack, cloud sync, agent host binding.
- `src/components/` — `StartScreen`, `ThemeCycleButton`, `WysiwygPageCanvas`, `ManuscriptView`, `InspectorPanel`, `ImpositionView`, `Booklet3DViewer`, `PdfExportModal`, `BulkImportModal`, `NewProjectModal`, `ProjectsPanel`, `HelpView`, `AgentApiHelpSection`, `ErrorBoundary`.
- `src/agent/` — `toolDefinitions.ts` (schemas + validators), `strofaAgentCore.ts` (controller), `adapters.ts` (WebMCP / `window.strofa` / `postMessage`), `agentDocsBundle.ts` (`?raw` Help downloads), `agentApi.test.ts`.
- `src/services/firebase.ts` — Google Auth, Firestore CRUD, real-time sync, best-effort subcollection cleanup on delete.
- `src/utils/` — Pure logic (`imposition`, `recentProjects`, `themePreference`, `historyStack`, `collabMerge`, `preflight`, `bulkImport`, `docxExporter`, `pdfExporter`, `pdfProjectArchive`, `directPrint`, `vectorPdfRenderer`, `pageRenderer`, `helpExporter`, `standaloneHtml`) + `*.test.ts`.
- `.agents/skills/` — Canonical cross-tool skills (`strofa-typesetting/SKILL.md`, `strofa-print-prep/SKILL.md`; auto-discovered by Codex CLI, Cursor, and Gemini CLI).
- `scripts/` — `generate-agent-manifest.mjs` & `build-standalone.mjs`.
- `firestore.rules`, `firebase-blueprint.json`, `security_spec.md`, `CLOUDFLARE_DEPLOY.md`.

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
