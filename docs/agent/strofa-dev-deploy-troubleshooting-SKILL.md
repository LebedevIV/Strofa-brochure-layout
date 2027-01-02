---
name: strofa-dev-deploy-troubleshooting
description: Diagnose and resolve Strofa dev-server, Vite 8 HMR/WebSocket, Express security headers, persistent Gemini quota file, PWA/Service Worker cache, GitHub Pages/Cloudflare CI, standalone HTML parity, and Vite 8 build lockfile issues. Use when seeing WebSocket closed without opened errors, configuring AI_QUOTA_STATE_FILE or server.ts headers, debugging stale SW caches, updating workflows, or fixing build/type-check failures.
compatibility: Repository/CLI operational skill for Strofa (Node.js 22 + Express + Vite 8 + VitePWA + TypeScript). Auto-discovered by Codex CLI, Cursor, and Gemini CLI.
metadata:
  author: Strofa
  version: "1.0.0"
  scope: dev-deploy-troubleshooting
---

# Strofa Dev, Build, Security Headers & Deploy Troubleshooting Skill

Use this skill for runtime, dev-server, CI/CD, PWA, quota-persistence, and build-pipeline issues outside document typesetting and Firestore rules logic.

---

## 1. Vite 8 HMR / WebSocket Error (`/@vite/client:234`)

### Symptom
```text
[vite] Error: WebSocket closed without opened.
    at WebSocket.<anonymous> (.../@vite/client:234:30)
```

### Root Cause
1. In managed preview environments (such as Google AI Studio), HMR WebSockets are disabled by the proxy.
2. `server.ts` runs Vite 8 in `middlewareMode: true` without attaching an HTTP upgrade server.
3. Even when `server.ts` passes `hmr: false, ws: false`, Vite 8's bundled `/@vite/client` can still log a failed connection attempt to port `24678` in development mode.

### Rules & Fix
- **Keep `server.ts` middleware config clean and neutralize the dead WS transport in `/@vite/client` (dev-only)**:
  ```ts
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'spa',
  });
  // Before app.use(vite.middlewares):
  app.get('/@vite/client', async (_req, res, next) => {
    const result = await vite.transformRequest('/@vite/client');
    if (!result?.code) { next(); return; }
    const patched = result.code
      .replace(
        'transport.connect(createHMRHandler(handleMessage));',
        '/* [strofa] HMR WebSocket disabled in middlewareMode */'
      )
      .replace('wsTransport.send(data);', '/* [strofa] HMR WebSocket send disabled */')
      .replace(
        'else throw new SendBeforeConnectError("send was called before connect");',
        'else return;'
      );
    res.setHeader('Cache-Control', 'no-store').type('application/javascript').send(patched);
  });
  ```
  - This eliminates both `WebSocket closed without opened.` and `SendBeforeConnectError` (from `@vite-plugin-pwa`'s dev SW registration).
- **Do NOT strip `<script type="module" src="/@vite/client"></script>` in dev middleware**: Vite relies on `/@vite/client` exports (`updateStyle`, `removeStyle`) to apply CSS modules and Tailwind styles in development.
- **Do NOT modify the `DISABLE_HMR` guard in `vite.config.ts`**: it prevents file-watching flicker during automated edits.
- **Production impact**: None. `dist/`, `docs/index.html`, and `public/strofa-standalone.html` never include `/@vite/client`.

---

## 2. Server-Side Gemini Quota Persistence (`AI_QUOTA_STATE_FILE`)

- **Default path**: `.data/ai-daily-quota.json` (gitignored via `.data/`).
- **Path confinement invariant** (`resolveConfinedQuotaPath()` in `src/utils/aiServerGuard.ts`):
  - Only relative paths **inside the application directory** (`__dirname`) are accepted.
  - Passing an absolute path outside the app directory (e.g. `/tmp/quota.json`) or `..` traversal returns `null` and **silently falls back to in-memory tracking** without throwing.
- **Atomic writes**: updates write to a temporary file and rename atomically to avoid corrupt JSON on restart.
- **Horizontal scaling limit**: file persistence works for a single container/instance. For multi-instance deployments with a shared `GEMINI_API_KEY`, move counters to Redis or Firestore **and** configure a hard **Cloud Billing spend cap**.

---

## 3. Security Headers Parity (`public/_headers` ↔ `server.ts`)

Keep HTTP headers aligned between Cloudflare Pages (`public/_headers`) and Express (`server.ts`):

- **`X-Content-Type-Options: nosniff`**
- **`Referrer-Policy: strict-origin-when-cross-origin`**
- **`Permissions-Policy: microphone=(self), camera=(self), geolocation=()`**
- **`Content-Security-Policy-Report-Only`**: include `frame-src 'self'` (for same-origin PDF direct printing), Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`), Firebase domains, and `https://www.google.com https://www.gstatic.com` (for Fraud Defense / App Check).
- **`X-Robots-Tag: noindex, nofollow`** (in production).
- **NEVER add `X-Frame-Options: DENY` or `SAMEORIGIN`** blindly if it conflicts with same-origin PDF printing iframes or embedded preview workflows.

---

## 4. PWA & Service Worker (`vite-plugin-pwa`) Gotchas

- **Exclude `strofa-standalone.html` from precache & navigation fallback**:
  - Must appear in both `globIgnores` and `navigateFallbackDenylist` in `vite.config.ts` (`/^\/strofa-standalone\.html$/`), alongside `/^\/api\//`.
  - Verify after `npm run build`: `grep -oE '.{0,40}strofa-standalone.{0,40}' dist/sw.js` should show it **only** inside `denylist`.
- **Stale cache during dev testing**: `devOptions.enabled` runs a module Service Worker in dev. If UI assets look stale after edits, unregister the Service Worker or use hard reload (`Ctrl+Shift+R`) in browser DevTools.
- **Code-splitting check**: `dist/assets/index-*.js` should stay well below the historical monolithic ~4 MB bundle (lazy-loading `Booklet3DViewer` and `PdfExportModal`, vendor chunks for `three`, `pdf`, `docx`/`fflate`, `firebase`, `react`). Note: `HelpView` currently logs an `[INEFFECTIVE_DYNAMIC_IMPORT]` warning because `HelpDrawer.tsx` imports it statically — harmless, though refactoring `HelpDrawer` to lazy-load later can shrink the main chunk further.

---

## 5. Build, CI & Standalone HTML Parity

### Vite 8 Build Lockfile Conflict
- Running `compile_applet` (or another `vite build`) simultaneously with `npm run build` fails with:
  `Error: Found another Vite build process for this project (PID ...).`
- **Fix**: Never run two `vite build` processes in parallel; run `npm run build` sequentially by itself.

### GitHub Actions Workflows
- **`.github/workflows/deploy-pages.yml`**:
  - Uses Node.js 22 (`.node-version`).
  - Forwards all `VITE_FIREBASE_*` secrets **including `VITE_FIREBASE_APPCHECK_SITE_KEY`**.
  - Publishes `docs/` (must stay byte-for-byte identical to `public/strofa-standalone.html`).
  - Prunes workflow history to max **5 completed runs** (including current), max **7 days**, and deletes legacy duplicate `pages-build-deployment` runs. If pruning logs HTTP `403`, enable **Settings → Actions → General → Workflow permissions → Read and write permissions**.
- **`.github/workflows/ci-checks.yml`**: runs type-check, `eslint firestore.rules`, unit tests, and production audit on push/PR.

### Pre-Push / Post-Edit Verification Sequence
```bash
# 1. Type-check
npm run lint

# 2. Lint Firestore rules (when rules change)
npx eslint firestore.rules

# 3. Full unit test suite
npx tsx --test src/utils/*.test.ts src/agent/*.test.ts

# 4. Production build (sequential, NOT in parallel with another vite build)
npm run build

# 5. Verify standalone HTML == GitHub Pages docs/index.html parity
cmp -s public/strofa-standalone.html docs/index.html && echo "PARITY_OK"

# 6. Verify strofa-standalone.html is only in SW denylist
grep -oE '.{0,40}strofa-standalone.{0,40}' dist/sw.js
```

---

## 6. Quick Symptom → Root Cause → Fix Table

| Symptom | Root Cause | Fix |
| :--- | :--- | :--- |
| `[vite] Error: WebSocket closed without opened.` in preview | Vite 8 `@vite/client` in disabled-HMR proxy | Keep `hmr: false, ws: false` in `server.ts`; ignore preview-only warning (absent in production). |
| Quota resets after server restart despite `AI_QUOTA_STATE_FILE` | Path points outside app root or container filesystem is ephemeral | Use a relative path inside project root (e.g. `.data/ai-daily-quota.json`), or Redis/Firestore for multi-instance/ephemeral hosts. |
| `Found another Vite build process` during `npm run build` | Concurrent `vite build` lock in Vite 8 | Wait for the other build to finish and run `npm run build` alone. |
| `docs/index.html` out of sync with `public/strofa-standalone.html` | Source/skill edited without rebuilding | Run `npm run build` and check `cmp -s public/strofa-standalone.html docs/index.html`. |
| `public/agent/*` or `agent-tools.json` stale after skill edits | Manifest generator not re-run | Run `npm run build` (invokes `scripts/generate-agent-manifest.mjs`). |
| Direct PDF print iframe blocked | `X-Frame-Options` or missing `frame-src 'self'` | Remove `X-Frame-Options` and verify `frame-src 'self'` in `public/_headers` and `server.ts`. |
| `PdfExportOptions` / `EffectiveA4CutSettings` TS errors | Legacy/guessed field names | Use `duplexOffsetXMm`/`duplexOffsetYMm`, `nupOnA4`, `nupUsePrinterMarginsAsPageMargins`; remember `exportChapbookToPdf()` returns `Promise<Blob>` directly. |
| `handleCreateSnapshot` TS2554 error | Missing required label argument | Always pass a label string, e.g. `handleCreateSnapshot('Ручной снимок (HH:MM)')`. |
| GitHub Actions cleanup logs HTTP `403` | Read-only `GITHUB_TOKEN` | Enable **Read and write permissions** under repo **Settings → Actions → General → Workflow permissions**. |
