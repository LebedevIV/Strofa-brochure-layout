# Security Specification — Строфа (Poetry Chapbook Studio)

## 1. Data & Access Invariants (Firestore)
1. Every `/projects/{projectId}` document must have an immutable `ownerId` matching `request.auth.uid` on creation, a verified email (`request.auth.token.email_verified == true`), **and** pass `canCreateProjects()`: either the caller is listed in console-only `/admins/{uid}`, `/appConfig/access.creationMode == 'open'`, or the caller's lowercased verified email has `enabled == true` in `/allowedCreators/{emailKey}`. When `/appConfig/access` is missing, creation fails closed to `'allowlist'`.
1a. `/admins/{uid}` is strictly console-managed (`allow list, write: if false`; users may only `get` their own doc). `/allowedCreators/{emailKey}` blocks `list` for non-admins to prevent email enumeration; verified users may only `get` their own email key. Existing project owners keep full access to existing projects, collaborator invites, and `/sharedViews` snapshot publishing regardless of allowlist changes.
2. Access to `/projects/{projectId}/pages/{pageId}` and `/projects/{projectId}/members/{memberUid}` is gated synchronously by the Master Gate **and** requires `exists(projectPath(projectId))`: deleting a parent project immediately revokes access to any remaining subcollection documents.
3. Member presence updates (`members/{memberUid}`) also require `exists(projectPath(projectId))`. Project deletion in `src/services/firebase.ts` runs best-effort batch cleanup of `pages` and `members` before removing the parent document.
4. Invite secrets live exclusively in `/projects/{projectId}/invites/{inviteKey}` (never in the readable parent project doc or `/members/{uid}`). `list` is strictly owner-only. Exact-ID `get` requires verified email and an active (enabled, unexpired, unused) invite; joining executes an atomic batch updating `members/{uid}`, private `/users/{uid}/memberships/{projectId}`, and `invites/{inviteKey}.usedCount`.
5. Role matrix:
   - `owner`: full access, invite management, member role updates/revocation, project deletion.
   - `typesetter`: full metadata, layout/A4/cut-line settings, page resize, and full page content/style/illustration edits.
   - `editor`: strictly text-only page edits (`title`, `epigraph`, `body`, `footerNote`) — cannot alter global settings, page `kind`, `style`, or `illustration`.
   - `viewer`: strictly read-only on project and pages (presence updates and self-removal only).
6. No PII (`email`, `phone`, `address`) is stored in `/projects` or its subcollections. Diagnostic errors in `handleFirestoreError()` omit raw email addresses.
7. User private project index `/users/{userId}/memberships/{projectId}` is strictly owner-isolated (`request.auth.uid == userId`), and `create`/`update` verify active ownership or matching member role via `existsAfter`/`getAfter`.
8. Optional guest access without Google (`Firebase Anonymous Auth`) is opt-in per invite (`allowAnonymous == true`). Anonymous users (`sign_in_provider == 'anonymous'`) can never create/delete projects, manage `/invites`, or change collaborator roles; joining creates an immutable `isGuest: true` member flag and is blocked on invites where `allowAnonymous != true`. Unverified-email Google accounts remain blocked from writes.
9. Owner-published read-only snapshots (`/sharedViews/{shareKey}` + `/pages/{pageId}` subcollection) use a 26-char CSPRNG key (~130 bits) carried strictly in the `#view?key=...` URL fragment. `allow list` is owner-only (`request.auth.uid == existing().ownerId`); exact-ID `get` works without login; all writes are strictly owner-only (`isVerified()`).
10. Every string has an explicit `.size()` cap, every document ID matches `^[a-zA-Z0-9_\-]+$`, every `createdAt`/`updatedAt` equals `request.time`, and every color field (`paperTint`, `defaultTextColor`, `textColor`, `accentColor`, `backgroundColor`) matches `^#[0-9a-fA-F]{3,8}$`.
11. Page illustration `dataUrl` values must match `^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$` (max 220,000 chars). SVG, HTML, `javascript:`, and remote URLs are rejected.

12. Per-user defaults (`/users/{userId}/preferences/defaults`) are strictly owner-isolated and verified-Google-only (`isVerifiedGoogle()` checking `email_verified == true` AND `firebase.sign_in_provider == 'google.com'`, `request.auth.uid == userId`, `allow list: if false`, `prefId == 'defaults'`, explicit key allowlist `['version', 'global', 'byFormat', 'duplex', 'updatedAt']`, immutable `version == 1` on update, `updatedAt == request.time`, clamped numeric ranges + format-aware margin sum bounds across the 8 `PaperFormatId` values, safe ASCII font name regex `isValidFontName()` matching `^[A-Za-z0-9][A-Za-z0-9 \\-]{0,63}$`, hex-validated colors). Hard 1-second write cooldown is intentionally omitted so rapid consecutive bookmark clicks by the owner do not fail. Anonymous guests and offline users store defaults locally only (`localStorage` namespaced by UID or `local`).

## 2. Client, Import & Connector Invariants
1. **Untrusted imports (`.json` & Smart PDF)**: All loaded projects pass through `stripDangerousKeys()` (removes `__proto__`, `constructor`, `prototype`) and `sanitizeImportedChapbookProject()` (validates page counts, kinds, lengths, hex colors, and raster-only illustration URLs).
2. **Bounded decompression**: `.docx` ZIP extraction (`src/utils/bulkImport.ts`) caps archives at 20 MB and reads only `word/document.xml` up to 15 MB. Smart PDF embedded stream extraction (`src/utils/pdfProjectArchive.ts`) caps raw streams at 25 MB and decompressed JSON at 30 MB.
3. **Cryptographic randomness & invite transport**: Link/QR invite keys use 26 CSPRNG base32 chars (~130 bits), short one-time manual codes use 10 CSPRNG base32 chars (~50 bits, `maxUses >= 1`), and project/snapshot IDs use `crypto.getRandomValues` (never `Math.random()`). Invite links place secrets strictly in the URL `#fragment` (`#join?project=<id>&key=<secret>`) so secrets never appear in HTTP requests, proxy logs, or `Referer` headers; the secret is cleared via `replaceState` after handling.
4. **Local QR generation**: QR codes are generated entirely in-browser as single-path SVG JSX (`src/utils/qrSvg.ts`), with zero external QR API requests.
5. **Standalone HTML self-export**: Embedded JSON escapes `<`, `>`, `&`, and Unicode line separators; `captureSelfStandaloneTemplate()` copies only `http://` and `https://` stylesheet links.
6. **AI agent connectors (`strofa.agent.v1`, v1.4.0)**: `window.strofa` is frozen; `postMessage` enforces strict same-origin matching (self-window only on opaque `file://`); tool validation blocks prototype-pollution keys; `getState().sync` exposes only non-PII mirror health flags (no UIDs); no `eval`, cloud-destructive actions, or admin/allowlist mutations exist.
7. **Per-user vs per-browser isolation & mirror safety**: Cloud projects (`Firestore`) are isolated per Google account. Local `«Последние проекты»`, drafts, and snapshots live in browser **IndexedDB** (`strofa_local_db_v1`) with `localStorage` fallback per browser profile (shared-device caveat: signing out of Google does not wipe offline local drafts). Revoking a collaborator immediately blocks future cloud reads/writes, though existing offline browser caches cannot be remotely wiped.
8. **Server-side Gemini proxy (`/api/ai/*`)**: When Firebase is configured, `POST /api/ai/split-manuscript` and `POST /api/ai/voice-command` require a verified non-anonymous Google Firebase ID token (`RS256` signature via Google x509 certs, `iss`/`aud`/`exp` validated, `email_verified == true`), verify `/admins/{uid}`, `/appConfig/access`, or `/allowedCreators/{email}` via Firestore REST using the caller's own token (failing closed on upstream errors), enforce a per-IP burst limit plus per-UID daily UTC quota (`AI_DAILY_USER_LIMIT`, default `30`; `AI_ADMIN_DAILY_LIMIT`, default `120`), and keep `GEMINI_API_KEY` strictly server-side.

## 3. Automated Verification
- Firestore rules linting: `npx eslint firestore.rules`
- Security, roles, AI server guard, user defaults & mirror sync unit tests: `npx tsx --test src/utils/security.test.ts src/utils/collabRoles.test.ts src/utils/mirrorSync.test.ts src/utils/aiServerGuard.test.ts src/utils/userDefaults.test.ts src/agent/agentApi.test.ts`
- Dependency audit: `bun audit`

## 4. Core Attack Scenarios (Must Be Rejected)
1. **Identity Spoofing on Project Create**: Creating `/projects/p1` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"`.
2. **Unverified Email Write**: Creating `/projects/p1` with `request.auth.token.email_verified == false`.
3. **Shadow Field Injection on Create/Update**: Writing extra ghost fields (`isAdmin`, `unlimitedQuota`).
4. **Owner Hijack on Update**: Collaborator attempting to mutate `ownerId`, `createdAt`, or `isShared`.
5. **Unauthorized Invite Enumeration**: Listing `/projects/p1/invites` as stranger, `viewer`, `editor`, or `typesetter`.
6. **Role Self-Escalation via Parent Doc or Member List**: `viewer` trying to discover a `typesetter` key from `/projects/p1` or `/members`, or updating their own `role` without a valid higher-privilege invite batch.
7. **Exhausted / Expired / Disabled Invite Replay**: Joining with an invite where `enabled == false`, `request.time >= expiresAt`, or `usedCount >= maxUses`.
8. **Skipping `usedCount` Increment**: Joining with a limited/one-time code without atomically incrementing `invites/{key}.usedCount` in the same batch.
9. **Viewer Write Attempt / Editor Layout Tampering**: `viewer` editing pages, or `editor` modifying `style`, `illustration`, `kind`, or `/projects/p1.settings`.
10. **Self-Assigned Owner Role on Join**: Collaborator joining with `role: "owner"`.
11. **Orphan Subcollection Access**: Accessing `/projects/<deletedId>/pages/page_1` or updating presence after parent project deletion.
12. **Forged Membership Index Entry**: Creating `/users/attacker/memberships/foreign_id` without matching ownership/membership on `foreign_id`.
13. **ID Poisoning**: Creating `/projects/../../../etc` or ID > 128 chars.
14. **Value & Media Poisoning**: Body > 12,000 chars, invalid `kind`, non-hex color string, or non-raster illustration `dataUrl` (`image/svg+xml`, `javascript:`, remote URL).
15. **Cross-User Membership Snooping**: Reading `/users/victim_uid/memberships/p1` as `"attacker_uid"`.
16. **Prototype Pollution & Archive Bomb**: Crafted `.json`/Smart PDF with `__proto__` keys or oversized `.docx` ZIP / zlib stream.
17. **Cross-Origin Agent Call**: `postMessage` targeting `strofa.agent.v1` from an untrusted origin.
18. **Cross-Account Offline Mirror Bleed**: Signing in as user B in a browser containing user A's linked `IndexedDB` mirror must return `action: "skip"` (`reason: "owner-mismatch"`) without pushing or modifying either account's data.
19. **Anonymous Abuse on Google-Only Invite**: An anonymous user attempting to `get` or redeem an invite where `allowAnonymous != true` must be denied.
20. **Anonymous Privilege Escalation**: An anonymous user attempting to create/delete `/projects`, manage `/invites`, promote/remove members, clear `isGuest`, or publish `/sharedViews` must be denied.
21. **Public Snapshot Enumeration / Tampering**: Unauthenticated caller attempting to `list /sharedViews` or write/delete any `/sharedViews/{shareKey}` or `/sharedViews/{shareKey}/pages/{pageId}` must be denied.
22. **Unauthorized Project Creation (Allowlist Bypass)**: A verified Google user not in `/admins` or enabled `/allowedCreators` attempting to create `/projects/{id}` when `/appConfig/access.creationMode` is `'allowlist'` (or absent) must be denied.
23. **Admin Escalation / Allowlist Enumeration**: Any client attempting to write `/admins/{uid}`, update `/appConfig/access` without admin membership, or `list /allowedCreators` / `get /allowedCreators/{otherEmail}` as a non-admin must be denied.
24. **Cross-User / Anonymous / Malformed Defaults Tampering**: Any other user, non-Google provider, or anonymous guest reading, listing, writing, or deleting `/users/{victimUid}/preferences/defaults`, mutating `version`, writing unsafe font names, unknown keys, out-of-range/overflowing format margins, or non-hex colors into their own defaults doc, must be denied.
