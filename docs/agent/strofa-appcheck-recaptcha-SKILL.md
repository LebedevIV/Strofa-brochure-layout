---
name: strofa-appcheck-recaptcha
description: Configure, tune, and troubleshoot Firebase App Check with Google Cloud Fraud Defense (reCAPTCHA Enterprise) for Strofa. Use when setting up VITE_FIREBASE_APPCHECK_SITE_KEY, handling deprecated reCAPTCHA Classic errors, registering Web apps in Firebase App Check, configuring domains or Token TTL/App risk, forwarding secrets in GitHub Actions or Cloudflare Pages, or verifying CSP headers for reCAPTCHA scripts.
compatibility: Repository/CLI operational skill for Strofa (Vite 8 + React 19 + Firebase 13 + GitHub Pages / Cloudflare Pages / AI Studio). Auto-discovered by Codex CLI, Cursor, and Gemini CLI.
metadata:
  author: Strofa
  version: "1.0.0"
  scope: appcheck-recaptcha
---

# Strofa App Check & Google Cloud Fraud Defense Skill

Use this skill when enabling, auditing, or troubleshooting **Firebase App Check** and **reCAPTCHA** in Strofa.

> **Security rule**: Never commit or paste a **Secret Key** into code, `.env` files in git, GitHub Actions, chat logs, or issues. Only the public **Site Key** belongs in `VITE_FIREBASE_APPCHECK_SITE_KEY`.

---

## 1. Provider Selection: Fraud Defense vs. Deprecated reCAPTCHA Classic

Modern Google Cloud / Firebase projects deprecate **reCAPTCHA Classic** (`reCAPTCHA Classic is deprecated, please use Google Cloud Fraud Defense instead`), disabling the Secret Key input inside Firebase Console.

- **Required SDK provider** (`src/services/firebase.ts`): **`ReCaptchaEnterpriseProvider`** (from `firebase/app-check`). Do **not** switch back to `ReCaptchaV3Provider` unless targeting a legacy classic-only project.
- **Lazy initialization guard**: App Check runs only when all of the following hold:
  1. Firebase config is active (`app !== null`).
  2. `VITE_FIREBASE_APPCHECK_SITE_KEY` is at least 16 characters and does not match placeholder prefixes (`YOUR_`, `MY_`, `REPLACE_`, `TODO_`, `PLACEHOLDER_`, `-`, `none`, `n/a`).
  3. `window.location.protocol !== 'file:'` (downloaded offline HTML copies never initialize App Check).
  4. `!isRunningStandaloneHtml()` (keeps single-file offline copies clean and error-free).
- **Duplicate init safety**: `initializeAppCheck()` is wrapped in `try/catch` to ignore HMR/strict-mode duplicate initialization.

---

## 2. Step-by-Step Setup

### A. Create the key in Google Cloud / reCAPTCHA Admin
1. Open Google reCAPTCHA Admin (`https://www.google.com/recaptcha/admin/create`).
2. **Label**: e.g. `Strofa`.
3. **Type**: Score-based (`v3` / Enterprise Essentials — up to **10,000 free assessments/month**).
4. **Domains** (add **strictly without `https://`, without paths, and without trailing slashes**):
   - `<user>.github.io` (GitHub Pages host)
   - `<your-project>.pages.dev` or custom domain (if using Cloudflare Pages)
   - AI Studio preview host(s) (`ais-dev-...run.app`, `ais-pre-...run.app`) if testing inside AI Studio
   - `localhost` (for local development)
5. **Google Cloud Platform project**: verify the selected display name corresponds to your exact Firebase `projectId`.
6. Submit and copy the public **Site Key**.

### B. Register the Web app in Firebase Console
1. Open **Firebase Console → Build → App Check → Apps**.
2. Click **Register** next to your Web app.
3. Choose **Fraud Defense (formerly known as reCAPTCHA Enterprise)** — **not** the deprecated `reCAPTCHA` classic section.
4. Paste the **Site Key** (no Secret Key is required).
5. **Advanced settings & Token TTL tuning**:
   - **App risk**: start at **`Medium (0.5)`**. Avoid `0.7+` for poetry/community studios (causes false blocks on VPNs, Safari Private Relay, Firefox Enhanced Tracking Protection, and shared library Wi‑Fi). Lower to **`0.3`** only if legitimate users trigger denials in metrics.
   - **Token TTL**: default is **`1 hour`**. For long editing sessions under the 10k/month Essentials free tier, **`4 hours` to `1 day`** reduces monthly assessment count significantly while keeping strong bot protection.
6. Click **Save**.

### C. Monitoring First (Do NOT Enforce Blindly)
- On **Firebase Console → App Check → APIs**, keep **Cloud Firestore** and other services in **Unenforced (monitoring)** mode first.
- Confirm in App Check metrics that real requests arrive as **verified** across every live origin (GitHub Pages, AI Studio, Cloudflare Pages) before enabling **Enforcement**.
- Note: standalone `file://` HTML copies cannot run App Check or Firebase popup Auth.

---

## 3. Where to Set `VITE_FIREBASE_APPCHECK_SITE_KEY`

Because Vite bakes `VITE_*` variables at **build time**, the Site Key must be available wherever `npm run build` or `npm run dev` executes:

| Environment | Where to set `VITE_FIREBASE_APPCHECK_SITE_KEY` | Notes |
| :--- | :--- | :--- |
| **Google AI Studio** | AI Studio environment variables / Secrets panel | Leave `AI_QUOTA_STATE_FILE` empty unless customizing path inside repo root. |
| **GitHub Pages** | Repo **Settings → Secrets and variables → Actions → New repository secret** | Forwarded in `.github/workflows/deploy-pages.yml` (`VITE_FIREBASE_APPCHECK_SITE_KEY: ${{ secrets.VITE_FIREBASE_APPCHECK_SITE_KEY }}`) into `npm run build`. |
| **Cloudflare Pages** | Pages project **Settings → Environment variables** | Redeploy after adding/changing the variable. |
| **Local PC** | `.env.local` in project root (gitignored) | Never commit `.env.local`; remember `npm run build` embeds active `VITE_*` values into `dist/`, `docs/index.html`, and `public/strofa-standalone.html`. |

---

## 4. CSP & Security Header Requirements

Both `public/_headers` and `server.ts` must keep Google reCAPTCHA origins allowed in `Content-Security-Policy-Report-Only` (and any future enforced CSP):

- **`https://www.google.com`** and **`https://www.gstatic.com`** (required for `enterprise.js`, scripts, frames, and styles).
- Never add `X-Frame-Options` (breaks same-origin direct-print PDF iframes).

---

## 5. Quick Diagnostic Table

| Symptom | Root Cause | Fix |
| :--- | :--- | :--- |
| `reCAPTCHA Classic is deprecated` & Secret Key input disabled | Using the deprecated Classic section in Firebase App Check | Collapse **reCAPTCHA** and use **Fraud Defense (formerly known as reCAPTCHA Enterprise)** with the public Site Key and `ReCaptchaEnterpriseProvider`. |
| App Check shows `0` verified requests on GitHub Pages | Secret added in GitHub UI but missing in workflow `env:`, or site not rebuilt | Verify `.github/workflows/deploy-pages.yml` forwards `VITE_FIREBASE_APPCHECK_SITE_KEY` and re-run the Pages workflow. |
| `Invalid site key` / domain mismatch error in console | Domain entered with `https://` / trailing slash, or host missing from key allowlist | Add bare hostnames (`<user>.github.io`, `<app>.pages.dev`, `localhost`, AI Studio hosts) in Google Cloud Fraud Defense key settings. |
| Legitimate users blocked after enabling *Enforce* | `App risk` too strict (`0.7+`) or VPN/privacy browser lowering score | Drop `App risk` to `0.5` or `0.3`, or temporarily switch back to monitoring while inspecting metrics. |
| Monthly Essentials quota burning fast | Tabs open all day refreshing `1h` tokens across many users | Increase **Token TTL** (`4 hours`–`1 day`) in Firebase App Check. |
| App Check fails inside local `.html` file | `file://` origin is unsupported by reCAPTCHA & Firebase popup Auth | Expected; `src/services/firebase.ts` intentionally skips App Check on `file://` and standalone HTML bundles. |
| CSP reports blocking `recaptcha/enterprise.js` | Missing `https://www.google.com` or `https://www.gstatic.com` | Restore both origins in `public/_headers` and `server.ts` CSP headers. |
