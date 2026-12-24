# Security Specification — Строфа (Poetry Chapbook Studio)

## 1. Data & Access Invariants (Firestore)
1. Every `/projects/{projectId}` document must have an immutable `ownerId` matching `request.auth.uid` on creation and a verified email (`request.auth.token.email_verified == true`).
2. Access to `/projects/{projectId}/pages/{pageId}` and `/projects/{projectId}/members/{memberUid}` is gated synchronously by the Master Gate **and** requires `exists(projectPath(projectId))`: deleting a parent project immediately revokes access to any remaining subcollection documents.
3. Member presence updates (`members/{memberUid}`) also require `exists(projectPath(projectId))`. Project deletion in `src/services/firebase.ts` runs best-effort batch cleanup of `pages` and `members` before removing the parent document.
4. A collaborator can only join `/projects/{projectId}/members/{uid}` when the parent project exists, `isShared == true`, and `incoming().inviteCode == parent.shareCode`, and can only join with `role == 'editor'` (never `'owner'`).
5. No PII (`email`, `phone`, `address`) is stored in `/projects` or its subcollections. Diagnostic errors in `handleFirestoreError()` omit raw email addresses.
6. User private project index `/users/{userId}/memberships/{projectId}` is strictly owner-isolated (`request.auth.uid == userId`), and `create`/`update` verify active ownership or membership on the referenced project (`isProjectOwnerById` / `isProjectMemberById`).
7. Every string has an explicit `.size()` cap, every document ID matches `^[a-zA-Z0-9_\-]+$`, every `createdAt`/`updatedAt` equals `request.time`, and every color field (`paperTint`, `defaultTextColor`, `textColor`, `accentColor`, `backgroundColor`) matches `^#[0-9a-fA-F]{3,8}$`.
8. Page illustration `dataUrl` values must match `^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$` (max 220,000 chars). SVG, HTML, `javascript:`, and remote URLs are rejected.

## 2. Client, Import & Connector Invariants
1. **Untrusted imports (`.json` & Smart PDF)**: All loaded projects pass through `stripDangerousKeys()` (removes `__proto__`, `constructor`, `prototype`) and `sanitizeImportedChapbookProject()` (validates page counts, kinds, lengths, hex colors, and raster-only illustration URLs).
2. **Bounded decompression**: `.docx` ZIP extraction (`src/utils/bulkImport.ts`) caps archives at 20 MB and reads only `word/document.xml` up to 15 MB. Smart PDF embedded stream extraction (`src/utils/pdfProjectArchive.ts`) caps raw streams at 25 MB and decompressed JSON at 30 MB.
3. **Cryptographic randomness**: Share codes (`generateShareCode`, unbiased 32-char alphabet), project IDs (`generateProjectId`), and snapshot IDs use `crypto.getRandomValues` (never `Math.random()`).
4. **Standalone HTML self-export**: Embedded JSON escapes `<`, `>`, `&`, and Unicode line separators; `captureSelfStandaloneTemplate()` copies only `http://` and `https://` stylesheet links.
5. **AI agent connectors (`strofa.agent.v1`, v1.1.0)**: `window.strofa` is frozen; `postMessage` enforces strict same-origin matching (self-window only on opaque `file://`); tool validation blocks prototype-pollution keys; `getState().sync` exposes only non-PII mirror health flags (no UIDs); no `eval` or cloud-destructive actions exist.
6. **Per-user vs per-browser isolation & mirror safety**: Cloud projects (`Firestore`) are isolated per Google account. Local `«Последние проекты»`, drafts, and snapshots live in browser **IndexedDB** (`strofa_local_db_v1`) with `localStorage` fallback per browser profile (shared-device caveat: signing out of Google does not wipe offline local drafts). Cloud-linked mirrors record `ownerUid` and `planMirrorSync` strictly skips reconciliation on owner mismatch; deletion checks use `getDocFromServer` / server-confirmed `onProjectDeleted` so deleted cloud books are unlinked instead of resurrected; conflicting merges create a local safety snapshot before applying changes.

## 3. Automated Verification
- Firestore rules linting: `npx eslint firestore.rules`
- Security & mirror sync unit tests: `npx tsx --test src/utils/security.test.ts src/utils/mirrorSync.test.ts src/agent/agentApi.test.ts`
- Dependency audit: `bun audit`

## 4. Core Attack Scenarios (Must Be Rejected)
1. **Identity Spoofing on Project Create**: Creating `/projects/p1` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"`.
2. **Unverified Email Write**: Creating `/projects/p1` with `request.auth.token.email_verified == false`.
3. **Shadow Field Injection on Create/Update**: Writing extra ghost fields (`isAdmin`, `unlimitedQuota`).
4. **Owner Hijack on Update**: Editor attempting to mutate `ownerId`, `createdAt`, or `isShared`.
5. **Unauthorized Share Join (Wrong Code)**: Stranger joining with wrong `inviteCode`.
6. **Self-Assigned Owner Role on Join**: Collaborator joining with `role: "owner"`.
7. **Private Project Intrusion**: Stranger reading or joining when `isShared == false`.
8. **Orphan Subcollection Access**: Accessing `/projects/<deletedId>/pages/page_1` or updating presence after parent project deletion.
9. **Forged Membership Index Entry**: Creating `/users/attacker/memberships/foreign_id` without ownership/membership on `foreign_id`.
10. **ID Poisoning**: Creating `/projects/../../../etc` or ID > 128 chars.
11. **Value & Media Poisoning**: Body > 12,000 chars, invalid `kind`, non-hex color string, or non-raster illustration `dataUrl` (`image/svg+xml`, `javascript:`, remote URL).
12. **Cross-User Membership Snooping**: Reading `/users/victim_uid/memberships/p1` as `"attacker_uid"`.
13. **Prototype Pollution & Archive Bomb**: Crafted `.json`/Smart PDF with `__proto__` keys or oversized `.docx` ZIP / zlib stream.
14. **Cross-Origin Agent Call**: `postMessage` targeting `strofa.agent.v1` from an untrusted origin.
15. **Cross-Account Offline Mirror Bleed**: Signing in as user B in a browser containing user A's linked `IndexedDB` mirror must return `action: "skip"` (`reason: "owner-mismatch"`) without pushing or modifying either account's data.
