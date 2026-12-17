# Security Specification — Строфа (Poetry Chapbook Studio)

## 1. Data Invariants
1. Every `/projects/{projectId}` document must have an immutable `ownerId` matching `request.auth.uid` on creation and a verified email (`request.auth.token.email_verified == true`).
2. Access to `/projects/{projectId}/pages/{pageId}` and `/projects/{projectId}/members/{memberUid}` is gated synchronously by the Master Gate: the caller must either be the project's `ownerId` or have an active document in `/projects/{projectId}/members/{uid}`.
3. A collaborator can only join `/projects/{projectId}/members/{uid}` when the parent project exists, `isShared == true`, and `incoming().inviteCode == parent.shareCode`, and can only join with `role == 'editor'` (never `'owner'`).
4. No PII (`email`, `phone`, `address`) is stored in `/projects` or its subcollections. User private project index `/users/{userId}/memberships/{projectId}` is strictly owner-isolated (`request.auth.uid == userId`).
5. Every string has an explicit `.size()` cap, every document ID matches `^[a-zA-Z0-9_\-]+$`, and every `createdAt`/`updatedAt` equals `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Project Create**: Creating `/projects/p1` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"`.
2. **Unverified Email Write**: Creating `/projects/p1` with `request.auth.token.email_verified == false`.
3. **Shadow Field Injection on Create**: Creating `/projects/p1` with extra ghost field `isAdmin: true`.
4. **Shadow Field Injection on Update**: Updating `/projects/p1` with extra ghost field `unlimitedQuota: true`.
5. **Owner Hijack on Update**: Editor updating `/projects/p1` attempting to mutate `ownerId` or `createdAt` or `isShared`.
6. **Unauthorized Share Join (Wrong Code)**: Stranger creating `/projects/p1/members/attacker` with wrong `inviteCode: "000000"`.
7. **Self-Assigned Owner Role on Join**: Collaborator creating `/projects/p1/members/attacker` with `role: "owner"`.
8. **Private Project Intrusion**: Stranger reading or joining `/projects/p1` when `isShared == false`.
9. **Orphan Page Creation**: Creating `/projects/nonexistent/pages/page_1` where parent project does not exist.
10. **ID Poisoning**: Creating `/projects/../../../etc` or an ID > 128 chars.
11. **Value Poisoning (Oversized Body)**: Updating `/projects/p1/pages/page_1` with `body` > 12000 characters or invalid `kind: "script"`.
12. **Cross-User Membership Snooping**: Reading `/users/victim_uid/memberships/p1` as `"attacker_uid"`.
