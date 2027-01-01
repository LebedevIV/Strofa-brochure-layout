---
name: strofa-print-prep
description: Prepare poetry chapbooks for accurate double-sided A4 printing, saddle-stitch imposition, calibration test sheets, Smart PDF archival, Word (.docx) export, or standalone offline HTML export in Strofa. Use when verifying sheet imposition, checking live margin/creep values and sync status, calibrating printer duplex offset (dx/dy mm), exporting PDFs/DOCX/HTML, or triggering direct printing.
compatibility: Runs in any browser hosting Strofa (web app, GitHub Pages docs/index.html, or offline strofa-standalone.html) via WebMCP or window.strofa JS API.
metadata:
  author: Strofa
  version: "1.5.0"
  protocol: strofa.agent.v1
---

# Strofa Print Prep & Export Workflow

Use this skill to move a finished chapbook safely from screen layout to double-sided A4 paper printing or archival export via `window.strofa.call(...)` or WebMCP.

## 1. Check Sync Status, Role, Preflight & Imposition
1. Call `get_project_summary` and inspect `sync`:
   - If `sync.isReadOnlyPublicView === true` or `sync.role === "viewer"` or `"editor"`, read-only inspection (`run_preflight`, `get_imposition_plan`) and all `export_file` formats still work, but persistent `update_booklet_settings` overrides will return `READ_ONLY` / `FORBIDDEN_ROLE` — pass per-export A4/cutting/anchor arguments directly to `export_file` instead.
   - If `sync.state === "conflict"`, warn the human to resolve the per-page conflict banner before printing (a local safety auto-snapshot is already saved).
   - If `sync.state === "pending"` or `"offline"`, inform the human that the export reflects the local `IndexedDB` mirror and cloud sync will resume when online.
2. Call `run_preflight` for the target engine:
   - `"vector"` (default, sharpest Cyrillic TTF text, compact files) — maps all 48 catalog fonts by category (`Гротеск`/`Моноширинный` → Liberation Sans; `Антиква`/`Акцидентный` → Liberation Serif; `Рукописный` → Liberation Serif Italic).
   - `"raster"` (300/450/600 DPI) when 100% pixel-identical handwritten, calligraphic, or expressive display webfonts (`Caveat`, `Marck Script`, `Neucha`, `Comforter`, `Amatic SC`, `Lobster`, `Pacifico`, `Poiret One`, `Old Standard TT`, etc.) are required.
3. Call `get_imposition_plan` with `{ includeBleed: true }` to confirm:
   - Saddle-stitch sheet order, centerfold, and creep offsets (default **Model 2 `trim-width`** narrows inner spreads instead of shifting text; resize default is **`reflow`**; live mm margins also appear in the editor's **«Поля и вылет»** mode).
   - How many spreads fit per landscape A4 sheet (`a4DuplexPlan`: A9 = 9/A4, A8 = 4/A4, A7 = 2/A4 rotated 90°, A6 = 1/A4 centered).
   - Cutting & placement defaults in `A4FitStudioPanel`: **`nupCutMode: "shared-cut"`** (flush zero-gap single cut, saved `bleedMm`/`nupGapMm` preserved for switching back to `"with-bleed"`), optional **`nupSharedCutInnerLine`** (deduplicated ultra-thin seam line, default `false`), optional **`nupSharedCutOuterBleed`** (outer-perimeter bleed only via PDF clip, default `false`), dense **`cutLineStyle: "dotted"`** (`cutLineWidthPt: 0.45`, `cutLineGapPt: 0.9`, legacy pre-v2 `"dashed"` migrated to `"dotted"`; humans can also save named custom presets with a `"default"` star in browser `localStorage` `strofa_cut_line_presets_v1`), **`cutLinesExtendToMargin: true`** (guides reach A4 printable bounds without crossing artwork/bleed), **`nupAnchor: "center"`** (or corner anchor defaulting to `"bottom-left"` `0/0` mm with mirrored back), optional **`nupUsePrinterMarginsAsPageMargins`** (flushes block to A4 `0 mm` so factory edges act as cuts while printer margins act as white page margins), and layout modes **`repeat-columns`** (identical copies per column/row, zero staircase), **`strip`** (default for 1 copy), and **`grid`**.
   - As of `v1.5.0`, `get_project_summary` exposes active `paperTint`, `defaultFont`, `cutLineStyle`, `cutLineWidthPt`, `cutLineGapPt`, `nupUsePrinterMarginsAsPageMargins`, and `sync.role` / `sync.isReadOnlyPublicView`, and `get_imposition_plan` returns the live `computeA4SheetsLayout()` result (including active `cutMode`, `creepMode`, `layoutMode`, `copies`, `totalCopiesPrinted`, `anchor`, `gapMm`, `fillPercent`, `hasAnyStepEdge`, `cutLineGapPt`, `nupUsePrinterMarginsAsPageMargins`, and `printerEdgeSafety` when edge-as-cut mode is enabled — checking `90°` rotation, duplex mirroring, creep, per-page margins, headers/footers, frames, non-white backgrounds, and `full-bleed` imagery). Full non-connector docs live at `/llms-full.txt`.

To configure these persistently (via Undo/Redo) before exporting, call `update_booklet_settings`:
```json
{
  "creepMode": "trim-width",
  "resizeStrategy": "reflow",
  "nupCutMode": "shared-cut",
  "nupSharedCutInnerLine": false,
  "nupSharedCutOuterBleed": false,
  "cutLineStyle": "dotted",
  "cutLineWidthPt": 0.45,
  "cutLineGapPt": 0.9,
  "nupUsePrinterMarginsAsPageMargins": false,
  "cutLinesExtendToMargin": true,
  "nupLayoutMode": "repeat-columns",
  "nupCopies": 4,
  "nupAnchor": "bottom-left",
  "nupAnchorOffsetXMm": 0,
  "nupAnchorOffsetYMm": 0
}
```
Note: If enabling `nupUsePrinterMarginsAsPageMargins: true`, re-run `get_imposition_plan` and check `a4DuplexPlan.printerEdgeSafety`. If `hasIssues === true`, warn the human or apply `recommendedMarginsMm` via `update_booklet_settings`.

## 2. Two-Step Calibration for Manual Duplex A4 Printing
Before printing the entire booklet stack:
0. **One-time printer margin calibration (UI)**: browsers cannot query hardware unprintable margins automatically. In the **«Спуск полос»** tab (`A4FitStudioPanel`), humans can pick quick presets (`0 / 4 / 6 / 8 mm`) or click **«Тест полей принтера»** to print a 1-page A4 landscape test sheet (`1..15 mm` rings + ruler ticks) and measure the exact hardware margin.
1. Export or print a single calibration sheet using `export_file`:
   ```json
   {
     "format": "smart-pdf",
     "nupOnA4": true,
     "duplexMethod": "manual",
     "duplexFlip": "short-edge",
     "duplexPageOrder": "fronts-then-backs",
     "includeFeedMarks": true,
     "sideFilter": "test-sheet"
   }
   ```
2. Remind the human to print at **100% / Actual Size** (never "Fit to page"), flip according to the subtle edge mark (`▸` right for short-edge, `▲` top for long-edge), and hold the sheet up to light: the corner dot on FRONT and mirror `⊕` crosshair on BACK must overlap.
3. If the back side drifts horizontally or vertically, pass `duplexOffsetXMm` / `duplexOffsetYMm` (mm, `-15..+15`) on subsequent exports.

## 3. Production Export Options
- **Full duplex PDF (with embedded project source)**: `format: "smart-pdf"`, `embedProjectSource: true`, `sideFilter: "all"`. For B&W printers when the booklet uses a tinted paper background (default `#FAF7F0`), pass **`printWhiteBackground: true`** so pages print pure white and light inks automatically flip to dark ink. Any A4/cutting/anchor fields (`nupCutMode`, `nupSharedCutInnerLine`, `nupSharedCutOuterBleed`, `nupLayoutMode`, `nupCopies`, `nupAnchor`, `nupAnchorOffsetXMm`, `nupAnchorOffsetYMm`, `cutLinesExtendToMargin`, `printerMarginMm`, `nupGapMm`, `cutLineStyle`, `cutLineWidthPt`, `cutLineGapPt`, `nupUsePrinterMarginsAsPageMargins`, `creepMode`) can also be passed as per-export overrides; when omitted, saved project settings apply.
- **Two-pass manual stack printing**: run once with `sideFilter: "fronts"`, flip the printed stack following `▸`/`▲`, then run with `sideFilter: "backs"` (set `reverseBackOrder: true` if the printer outputs pages face-up).
- **Direct print without saving a file**: `format: "print-pdf"` (falls back cleanly to PDF download in restricted mobile WebViews).
- **Sequential proofing PDF**: `format: "single-pages-pdf"`.
- **Editable Word document (text proofing in MS Word / LibreOffice)**: `format: "docx"` (note: preserves page size A5–A9, margins, fonts, colors, vignettes; bleed, crop marks, creep, and imposition are PDF-only).
- **Full offline portable copy**: `format: "standalone-html"` (exports entire studio + embedded project into a single HTML file equivalent to `public/strofa-standalone.html` and GitHub Pages `docs/index.html`; from the Start Screen without an open book, the UI exports a clean empty `strofa_studio_offline.html`). Note: on local `file://` copies, `AccountMenuButton`, cloud login, and `#join`/`#view` sharing do not work offline; use `standalone-html` to transfer a booklet without a server. On `https://` GitHub Pages, `#view?key=...` works immediately when online, while Google/guest `#join` requires adding the host domain in Firebase *Authorized domains* (plus enabling *Anonymous* for guests). If restricting the Web API key by HTTP referrer in Google Cloud Console, allow **both** `https://<user>.github.io/*` and `https://<projectId>.firebaseapp.com/*` (otherwise Google popup returns `"The requested action is invalid"`). Running `npm run build` embeds the active Firebase config (`VITE_FIREBASE_*` or optional `firebase-applet-config.json`; see `SELF_HOST_FIREBASE.md`) into `docs/index.html` and `public/strofa-standalone.html` — forks must configure their own Firebase (or omit config for pure local-only mode) before building.
- **Cloud saving & access control boundary**: humans save a local project to Firestore via the header **«Сохранить в облако»** button (shown left of «Экспорт» for signed-in Google users) and admins manage the fail-closed creator allowlist (`/admins/{uid}`, `/appConfig/access`, `/allowedCreators/{emailKey}`) via Account Menu → **«Управление доступом»**. Agents never mutate admin/allowlist collections, sign out, or delete cloud projects. Manual tab switches push history-aware `#hash` URLs (`pushUrlHash`) for Back/Forward navigation.
- **Raw project backup**: `format: "json"`.

## 4. Safety Note on Smart PDF
When `embedProjectSource: true`, `strofa_project.json` is attached inside the PDF so it can be re-opened later in Strofa. Visual edits made later in Adobe Acrobat or Preview do NOT update the embedded source. On re-import, Strofa enforces decompression size limits (25 MB raw / 30 MB JSON) and sanitizes dangerous keys, colors, and illustration URLs.
