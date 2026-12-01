# SOCA QR Drop-Box Firestore Security Specification

## 1. Data Invariants
1. **Strict Owner Isolation**: Every `dropSessions/{sessionId}` and nested `photos/{photoId}` document lives under `/users/{userId}` and can only be read, created, updated, or deleted by the verified authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Parent Existence & Ownership (Master Gate)**: A `DropPhoto` document can only be created, read, or deleted if its parent `DropSession` exists, belongs to `request.auth.uid`, and (on create) has not reached the terminal `'received'` state.
3. **Strict Path & Payload Integrity**: `sessionId` must match `^[A-HJ-NP-Z2-9]{8}$`, `photoId` must match `^[a-zA-Z0-9_-]{1,80}$`, every string has explicit `.size()` bounds, photo `dataUrl` must match `^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$`, and `createdAt`/`updatedAt` must equal `request.time`.
4. **Action-Based Transitions & Terminal State Lock**: `DropSession` updates must follow named transitions (`waiting`/`uploading` -> `uploading` -> `submitted` -> `received`) with exact `affectedKeys().hasOnly(...)` allowlists. Once `status == 'received'`, no further updates are permitted.
5. **Write-Once Photos**: `DropPhoto` documents forbid `update` operations entirely.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Create**: Creating `/users/u1/dropSessions/K7M9P4X2` with `request.auth == null`.
2. **Unverified Email Write**: Creating a drop session with `request.auth.token.email_verified == false`.
3. **Cross-User Read/Write (Identity Spoofing)**: User `u2` reading or writing `/users/u1/dropSessions/K7M9P4X2` or setting `ownerUid: 'u1'`.
4. **Shadow Field Injection**: Creating a drop session with an extra ghost key `{ isAdmin: true }`.
5. **Client-Spoofed Timestamp**: Creating or updating a drop session with a client-supplied `createdAt` or `updatedAt` != `request.time`.
6. **Invalid Pair Code / ID Poisoning**: Creating `/users/u1/dropSessions/../../admin` or a 1.5 KB junk document ID.
7. **State Shortcutting**: Updating a `'waiting'` drop session directly to `'received'` without first submitting `auditData`.
8. **Terminal State Tampering**: Updating any field on a drop session whose existing `status == 'received'`.
9. **Immutable Field Overwrite**: Attempting to mutate `ownerUid`, `code`, or `createdAt` during an update.
10. **Orphaned Photo Write**: Creating `/users/u1/dropSessions/MISSING1/photos/p1` when parent drop session does not exist.
11. **Non-Image / XSS Photo Payload**: Uploading `dataUrl: 'data:text/html;base64,PHNjcmlwdD4='` or oversized `> 900000` chars.
12. **Photo Mutation After Upload**: Calling `update` on an existing `DropPhoto` document.
