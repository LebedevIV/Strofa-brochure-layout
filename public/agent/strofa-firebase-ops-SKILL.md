---
name: strofa-firebase-ops
description: Configure, audit, and troubleshoot Firebase Auth, Cloud Firestore Security Rules, Google Cloud API key restrictions, creator allowlists, fork self-hosting, quota efficiency, and the 1,000-expression rules evaluation limit for Strofa. Use when setting up a fork, deploying or modifying firestore.rules, adding fields to project/settings/defaults schemas, fixing PERMISSION_DENIED errors, or optimizing Firestore read/write usage.
compatibility: Repository/CLI operational skill for Strofa (Vite + React + Firebase 13 + optional Enterprise Firestore Edition). Auto-discovered by Codex CLI, Cursor, and Gemini CLI.
metadata:
  author: Strofa
  version: "1.1.0"
  scope: firebase-ops
---

# Strofa Firebase & Google Cloud Ops Skill

Use this skill whenever configuring a fork, adjusting access control, modifying `firestore.rules`, adding fields validated by Firestore, or diagnosing `PERMISSION_DENIED` / quota errors.

> **Security rule**: Never commit private keys or paste live `Authorization: Bearer` tokens / full JWT headers into issues, prompts, or logs. `firebase-applet-config.json` contains only public Web SDK identifiers guarded by `firestore.rules`.

---

## 1. Fork & Self-Hosted Firebase Setup Checklist

1. **Choose mode** (`src/utils/firebaseConfig.ts`):
   - **Pure local-only**: leave `VITE_FIREBASE_*` empty and omit `firebase-applet-config.json`. IndexedDB + exports work 100% offline with zero console errors.
   - **BYO-Firebase (no fork required)**: users can paste their own Firebase config in `ByoFirebaseModal` (stored strictly in browser `localStorage` under `strofa_custom_firebase_config_v1`; never read from URL query/hash, ignored on `file://`, exposes `STROFA_FIRESTORE_RULES_VERSION` + copyable `firestore.rules`). Server `/api/ai/*` routes intentionally ignore client BYO configs and trust only host env/file config.
   - **Custom Firebase (fork / self-host)**: set `VITE_FIREBASE_*` in `.env` (or copy `firebase-applet-config.example.json` → `firebase-applet-config.json`, which is now in `.gitignore`). Placeholder values (`-`, `–`, `—`, `none`, `n/a`) are automatically ignored.
2. **Named Firestore database**: always pass `firestoreDatabaseId` explicitly (`getFirestore(app, config.firestoreDatabaseId)` / `initializeFirestore(app, ..., config.firestoreDatabaseId)`). Never silently fall back to `(default)` when a named database is configured.
3. **Optional Analytics ID**: `VITE_FIREBASE_MEASUREMENT_ID` must match `^G-[A-Z0-9]+$`. Leave it empty if Analytics is not enabled.
4. **GitHub Pages / standalone parity & Actions cleanup**: `npm run build` embeds the active Firebase config into `docs/index.html` and `public/strofa-standalone.html`. Always configure your fork's own Firebase project *before* running `npm run build` and publishing `docs/`. `.github/workflows/deploy-pages.yml` keeps max 5 completed runs (incl. current) and max 7 days, and removes duplicate legacy `pages-build-deployment` runs.

---

## 2. Firebase Console & Google Cloud Console Checklist

1. **Firebase Authentication → Sign-in method**:
   - Enable **Google** (required for cloud projects, owners, admins, and cross-device user defaults).
   - Enable **Anonymous** *only* if you plan to use guest `#join` invites (`allowAnonymous: true`).
2. **Firebase Authentication → Settings → Authorized domains**:
   - Add every HTTPS origin hosting the app (for example: `<user>.github.io`, `<projectId>.firebaseapp.com`, custom Cloudflare Pages domain, AI Studio preview URL).
   - Note: `file://` local HTML copies cannot run Google popup sign-in or reliable anonymous auth (`AccountMenuButton` stays hidden on `file://`).
3. **Google Cloud Console → APIs & Services → Credentials → Browser API key**:
   - If enabling **HTTP referrer restrictions**, allow **BOTH**:
     - `https://<user>.github.io/*`
     - `https://<projectId>.firebaseapp.com/*`
   - Missing `<projectId>.firebaseapp.com/*` breaks the Google sign-in popup with `"The requested action is invalid"`.
   - Restrict APIs to the minimum needed (`Identity Toolkit API`, `Token Service API`, `Cloud Firestore API`).

---

## 3. Access Control & RBAC Architecture

| Collection / Path | Who writes | Purpose |
| :--- | :--- | :--- |
| `/admins/{uid}` | **Firebase Console only** (zero client writes) | Grants verified admin access across all cloud projects and the Access Management card (`AdminAccessCard`). |
| `/appConfig/access` | Verified admin | `{ creationMode: 'allowlist' \| 'open', updatedBy, updatedAt }`. Fails closed to `'allowlist'` if missing or unreadable. |
| `/allowedCreators/{emailKey}` | Verified admin | Document ID **must** be lowercase trimmed email (`email == email.lower()`), with boolean `enabled: true` and `note` (`<= 120` chars). Non-admin `list` is denied. |
| `/projects/{projectId}` | `canCreateProjects()` on create; admin / owner / typesetter on update | Parent metadata + `settings` map. |
| `/projects/{projectId}/pages/{pageId}` | Owner / typesetter (full); editor (text-only: `title`, `epigraph`, `body`, `footerNote`) | Per-page content, style, and sanitized raster illustration (`<= 220 KB`). |
| `/projects/{projectId}/members/{uid}` | Owner / verified admin / invite redeem batch | 4 roles: `owner`, `typesetter`, `editor`, `viewer`. UI shows owner first with `Создатель` badge, creator name in parentheses beside titles, and full «Информация о проекте» card. |
| `/projects/{projectId}/messages/{messageId}` | Project members & admin | Real-time collaboration chat. |
| `/sharedViews/{shareKey}` | Project owner | Unauthenticated read-only published snapshots (`#view?key=...` fragment, 26-char CSPRNG key). |
| `/users/{uid}/preferences/defaults` | Verified Google owner only | Personal pinned defaults (`byFormat`, `global`, `duplex`). |

**Typed destructive confirmation UX**: deleting an own project requires typing `УДАЛИТЬ`; admin deletion of another user's project requires typing the exact project title; removing an email from `/allowedCreators` requires typing the exact email (case-insensitive) via `DeleteCreatorConfirmModal`. Both owner and verified admin can change collaborator roles and revoke access (inline confirm «Отозвать / Отмена»).

**Common gotcha**: Adding an email to `/allowedCreators` with wrong casing, trailing spaces, or `enabled` as string `"true"` instead of boolean `true` will fail rules!

---

## 4. Firestore Rules Hard Limits (Critical!)

### The 1,000 Evaluated Expressions Limit
Cloud Firestore Security Rules (both Standard and Enterprise editions) enforce a hard limit of **1,000 evaluated expressions per request**.
When exceeded, Firestore returns a generic `PERMISSION_DENIED` to clients (an `EvaluationError` on the server) — **even for verified admins**!

**How to keep schemas safely under 1,000 expressions without weakening security:**
1. **Inline length bounds inside regexes** instead of separate `size() >= min && size() <= max` checks:
   - Good: `id is string && id.matches('^[a-zA-Z0-9_\\-]{1,128}$')`
   - Wasteful: `id is string && id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\-]+$')`
2. **Avoid duplicate `hasAll` when all required fields are unconditionally accessed**:
   - Keep `s.keys().hasOnly([...])` to block unknown keys. If every required field is unconditionally checked via `s.<field>`, omitting any required key already denies immediately.
3. **Use `hasOnly([...N]) && ks.size() == N`** instead of repeating `hasAll([...N]) && hasOnly([...N])` on fixed-shape documents.
4. **Use `s.get(key, validDefault)` for optional fields** instead of `!('k' in s) || (s.k ...)`.
5. **Bind repeated optional numeric reads via `let`** (max **10** `let` statements per function in Rules v2; always guard `s is map` in an outer function before entering `let`s).
6. **Avoid redundant `is number` before numeric range checks (`>=`/`<=`)** when expression budget is tight: in Rules v2, comparing non-numbers (`string`, `bool`, `null`, `timestamp`, `map`, `list`) to numeric literals fails closed (denies), and `NaN >= min` evaluates to `false`.
7. **Watch `isValidUserDefaults` (`byFormat`)**: if adding more formats or geometry fields to `/users/{uid}/preferences/defaults`, audit total evaluated expressions when all formats are populated at once!

### Diagnosing Mystery `PERMISSION_DENIED` on Enterprise Firestore
Firestore Enterprise Edition has no inline Rules Playground. Use this safe sequence:
1. Check the PII-free `ruleDebug` suffix in the app's error toast (`tv`, `em`, `pr`, `adm`, `cur`, `tuid`, `exp`, `code`, `sa`, `sdk`, `k`, `sk`, etc.) and verify `findProjectRuleViolation()` in `src/utils/accessControl.ts`.
2. Confirm the active ruleset timestamp in **Firebase Console → Firestore → Security** matches your latest deploy.
3. Inspect **Google Cloud Logs Explorer** with a wide time window searching `"<docId>" OR "EvaluationError"`.
4. **If Logs Explorer is empty**, isolate via a **temporary admin-only** diagnostic branch in `allow create` (never weaken non-admin access!):
   - Step A: `isAdmin()` + ID/owner/timestamp checks only → proves auth, DB ID, and active ruleset.
   - Step B: add `isValidSettings(incoming().settings)` alone.
   - Step C: add `isValidProjectTopOnly(incoming())` alone.
   - If Step B passes and Step C passes, yet `B && C` fails → **100% confirmed 1,000-expression limit**.
5. **Mandatory cleanup**: remove the temporary admin-only branch immediately after fixing, re-run `npx eslint firestore.rules`, redeploy, and verify **both** admin and allowlisted non-admin succeed.

---

## 5. Quota Efficiency (Enterprise Free Tier)

Daily caps reset at midnight Pacific: **50k read units**, **40k write units**, **50k real-time update units**.

- **Do not double-list on sign-in**: resolve `fetchCloudAccessStatus()` *before* calling `refreshCloudList(uid, status.isAdmin)` once.
- **Avoid N+1 reads for admins**: in `listUserCloudProjects()`, when `isAdmin === true`, execute a single bounded `collection(db, 'projects')` (`limit(80)`) scan instead of running `ownedQuery` + `memberships` + per-member `getDoc()` + workspace scan.
- **Skip solo presence writes**: only send `updateCollaboratorActivePage()` when `collaborators.length > 1`.
- **Throttle automatic permission re-checks**: gate auto-refresh on restricted `Projects` tab switches (e.g., `>= 30s` cooldown) while keeping the manual Refresh button immediate.
- **Debounce content writes (`>= 1.2s`)** and write granular per-page docs instead of rewriting the whole book.
- **Use `persistentLocalCache({ tabManager: persistentMultipleTabManager() })`** and reserve `getDocFromServer()` for startup connection checks, explicit refresh actions, and authoritative mirror reconciliation.
- **Pair local + cloud autosave indicators**: show local IndexedDB save status (`Локально · HH:MM`) alongside cloud sync status so users always trust offline persistence even during quota or network issues.

---

## 6. Verification & Pre-Share Deployment Commands

```bash
# 1. Lint Firestore Security Rules (must exit 0, zero errors)
npx eslint firestore.rules

# 2. Run pure access-control / deep-link / agent tests
npx tsx --test src/utils/accessControl.test.ts src/utils/deepLinks.test.ts src/agent/*.test.ts

# 3. Deploy rules (via Firebase CLI in self-hosted forks, or AI Studio DeployRules RPC)
firebase deploy --only firestore:rules

# 4. Sync public/agent/*, docs/*, and public/strofa-standalone.html
npm run build
```

Before sharing a deployment broadly, always verify:
- Zero temporary diagnostic branches remain in `firestore.rules`.
- Both an **admin** and an **allowlisted non-admin** can create and update a project.
- An **unlisted** Google user and an **anonymous** user are denied `create` on `/projects`.
- Review `firestore.rules` and `security_spec.md` end-to-end as the project owner.
