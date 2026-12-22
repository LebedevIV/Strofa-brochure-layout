# AGENTS.md — Строфа (Poetry Chapbook Typesetting Studio)

This file follows the open **AGENTS.md** standard (Linux Foundation / Agentic AI Foundation).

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
4. **Standalone HTML parity**: Every UI, Help, font, or agent API change **must** remain compatible with `scripts/build-standalone.mjs` and `public/strofa-standalone.html` (no relative runtime fetches required for core features, `viewport-fit=cover`, matching `<body>` classes and Google Fonts weights, offline Liberation Serif/Sans fallbacks).
5. **Security & human-first UI**:
   - Never expose arbitrary JS execution (`eval`), wildcard `postMessage('*')`, or cloud-destructive actions (`deleteCloudProject`, `signOut`, sharing permission changes) in agent connectors.
   - All agent-driven document mutations go through `updateProjectWithHistory` (Undo/Redo stack) and strict JSON Schema validation (`src/agent/toolDefinitions.ts`).
   - Keep the primary editor interface clean for humans; agent docs and downloads live subtly inside **Справка**.
   - Never commit private keys; `firebase-applet-config.json` contains only public Web SDK identifiers protected by `firestore.rules`.

## Agent Runtime Connectors (`strofa.agent.v1`)
The live page exposes 19 validated tools from a single source of truth (`src/agent/toolDefinitions.ts`):
- **WebMCP (W3C Draft)**: `document.modelContext.registerTool(..., { signal })` with fallback to early `navigator.modelContext.registerTool` (never calls deprecated `provideContext()`).
- **Direct JS API**: `window.strofa` (`listTools()`, `getSchema()`, `getState()`, `call(name, args)`, `subscribe(cb)`).
- **`postMessage` bridge**: same-origin only (`protocol: 'strofa.agent.v1'`), rejecting cross-origin callers.
- **Discovery files**: `/agent-tools.json`, `/llms.txt`, `/agent/AGENTS.md`, `/agent/*-SKILL.md`.

## Development & Verification Commands
```bash
# Type-check
npm run lint

# Unit tests (pure logic + agent API + imposition + PDF/DOCX/standalone)
npx tsx --test src/utils/imposition.test.ts src/utils/exportTools.test.ts src/utils/studioFeatures.test.ts src/utils/smartFormats.test.ts src/agent/agentApi.test.ts

# Full production build (regenerates agent-tools.json, strofa-standalone.html, and dist/)
npm run build
```

## Editing Guidelines
- Keep pure logic decoupled in `src/utils/` and `src/agent/` so it stays testable under `node:test`.
- When adding or modifying a tool in `src/agent/toolDefinitions.ts`, always update `src/agent/strofaAgentCore.ts`, `src/agent/agentApi.test.ts`, and run `npm run build` so `public/agent-tools.json` stays synced.
- Keep user-facing UI strings in Russian.
- Cloudflare Pages uses `.node-version` (`22`) and `public/_headers` (`noindex, nofollow`, no `X-Frame-Options` so same-origin PDF direct-print iframes work).
