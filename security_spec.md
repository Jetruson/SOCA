# SOCA Firestore Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants

1. **Email Verification Mandatory**: Every read and write across `/users/{userId}`, `/audits/{auditId}`, `/audits/{auditId}/photos/{photoId}`, and `/users/{userId}/dropSessions/{sessionId}` strictly requires `request.auth != null && request.auth.token.email_verified == true`.
2. **PII Isolation (`/users/{userId}`)**: Company Outlook email addresses live exclusively in `/users/{userId}` and are readable/writable strictly by `request.auth.uid == userId`. No list access is permitted on `/users`.
3. **Team Visibility & Author-Only Mutation (`/audits/{auditId}`)**:
   - Any verified user can `get` or `list` audits whose `visibility == 'team'`.
   - Only the original author (`authorUid == request.auth.uid`) can `create`, `update`, or `delete` an audit.
   - `auditId`, `authorUid`, `visibility`, and `createdAt` are immutable after creation.
4. **Master Gate on Shared Evidence Photos (`/audits/{auditId}/photos/{photoId}`)**:
   - Photos cannot exist without a parent `/audits/{auditId}` document.
   - Only the parent audit's `authorUid` can create or delete photos under `/audits/{auditId}/photos/{photoId}`.
   - Photos are immutable (`allow update: if false`).
5. **Temporal Integrity**: `createdAt` must equal `request.time` on `create`, and `updatedAt` must equal `request.time` on both `create` and `update`.
6. **Preserved QR Drop Sessions**: `/users/{userId}/dropSessions/{sessionId}` and its `/photos/{photoId}` subcollection preserve strict owner-only access and terminal `'received'` state locking.

---

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Unverified Email Create (`/audits/audit_1`)**: Signed-in user with `email_verified: false` tries to create a valid `BranchAudit`.
2. **Identity Spoofing (`/audits/audit_2`)**: Verified User A tries to create an audit with `authorUid: "user_B"`.
3. **Unauthorized Colleague Edit (`/audits/audit_of_A`)**: Verified User B tries to update `branchName` or `scorePercent` on User A's audit.
4. **Unauthorized Colleague Delete (`/audits/audit_of_A`)**: Verified User B tries to delete User A's audit.
5. **Shadow / Ghost Field Injection (`/audits/audit_3`)**: Verified User A sends `isAdmin: true` or `approvedByCEO: true` inside `BranchAudit`.
6. **Immutable Author Hijack (`/audits/audit_of_A`)**: Verified User A updates their own audit while trying to mutate `authorUid` or `createdAt`.
7. **Client-Forged Timestamp (`/audits/audit_4`)**: Verified User A supplies a past timestamp (`2020-01-01T00:00:00Z`) instead of `serverTimestamp()` for `createdAt`/`updatedAt`.
8. **PII Snooping (`/users/user_A`)**: Verified User B attempts `get` on `/users/user_A` or `list` on `/users` to scrape company Outlook emails.
9. **Orphaned / Non-Author Photo Upload (`/audits/audit_of_A/photos/p1`)**: Verified User B tries to upload a photo to User A's audit, or User A tries to upload to a non-existent `/audits/missing_999/photos/p1`.
10. **Oversized / Invalid Image Payload (`/audits/audit_of_A/photos/p2`)**: Verified User A tries to upload a `text/html` data URL or >900,000-byte payload.
11. **Path ID Poisoning (`/audits/../../../evil` or 200-char ID)**: Verified User A attempts to write using an invalid document ID or mismatched `auditId`.
12. **Blanket Query Scraping (`/audits`)**: Verified user runs `collection(db, 'audits')` without `where('visibility', '==', 'team')` — rejected because `allow list` enforces `resource.data.visibility == 'team'`.

---

## 3. Red Team Audit Matrix

| Collection | Identity Spoofing | Shadow Fields | PII Isolation | Value Poisoning | Query Trust |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/users/{userId}` | Blocked (`uid == userId == auth.uid`) | Blocked (`hasOnly`) | Blocked (owner-only `get`, `list: false`) | Blocked (`.size()` on all strings) | N/A (`list: false`) |
| `/audits/{auditId}` | Blocked (`authorUid == auth.uid`, immutable) | Blocked (`hasOnly` + `affectedKeys().hasOnly()`) | Blocked (no email stored on shared audits) | Blocked (`isValidBranchAudit` on create & update) | Blocked (`resource.data.visibility == 'team'`) |
| `/audits/{auditId}/photos/{photoId}` | Blocked (`authorUid == auth.uid` + parent `get()`) | Blocked (`hasOnly`) | Blocked (no PII) | Blocked (regex + 900KB cap + `update: false`) | Blocked (`resource.data.auditId == auditId` + parent check) |
| `/users/{userId}/dropSessions/{sessionId}` | Blocked (`ownerUid == userId == auth.uid`) | Blocked (`hasOnly` + action branches) | Blocked (owner-only) | Blocked (`isValidDropSession` + terminal `'received'` lock) | Blocked (`resource.data.ownerUid == auth.uid`) |
