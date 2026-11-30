# Security Specification & Red-Team Payloads (Phase 0)

## 1. Data Invariants

1. **Public Settings Singleton (`/public_settings/default`)**:
   - Contains **zero PII** (only public brand metadata, public WhatsApp/e-mail, loan limits, and the external `serviceFeePaymentLink` checkout URL).
   - Only document ID `default` may be read via `get` or written. `list` and `delete` are denied unconditionally.
   - Writes (`create` / `update`) are strictly restricted to verified administrators (`isAdmin()`, requiring `request.auth.token.email_verified == true`) with exact key allowlists (`hasAll` + `hasOnly`), bounded string sizes matching `firebase-blueprint.json`, `serviceFeePaymentLink` validated as empty or `http(s)://`, `updatedByUid == request.auth.uid`, immutable `createdAt`, and server timestamps (`request.time`).
2. **Exclusive Invite Links (`/invite_links/{inviteCode}`)**:
   - Contains **zero PII**.
   - Clients may `get` an individual invite document ONLY when `isValidId(inviteCode)` and `existing().active == true` (admins may also `get` inactive docs and `list` all invite links). Public `list` is denied to prevent enumeration/scraping.
   - Writes (`create`, `update`, `delete`) require `isAdmin()`. During `create`, `ownerUid == request.auth.uid`, `code == inviteCode`, and `createdAt == request.time`. During `update`, `code`, `ownerUid`, and `createdAt` are immutable, and `affectedKeys()` is strictly restricted to `['label', 'active', 'suggestedAmount', 'maxInstallments', 'updatedAt']`.
3. **Admins Directory (`/admins/{uid}`)**:
   - Only the bootstrapped owner (`wesleycorreacdm2023@gmail.com` with `email_verified == true`) can create, update, or delete admin records. No user can self-assign admin privileges.

## 2. "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)

1. **Unauthenticated Write to `public_settings/default`**: Anonymous/unauthenticated client sends `setDoc` on `public_settings/default` to hijack `serviceFeePaymentLink`.
2. **Non-Admin Authenticated Write**: Regular Google user (`other@gmail.com`, `email_verified: true`) tries to update `serviceFeePaymentLink` on `public_settings/default`.
3. **Unverified Admin Email Spoof**: Token carries `email: "wesleycorreacdm2023@gmail.com"` with `email_verified: false` attempting to write `public_settings/default` or `invite_links/VIP`.
4. **Arbitrary Config ID Injection**: Authenticated user attempts to `get` or `create` `/public_settings/custom-evil-id`.
5. **Shadow / Ghost Field Injection**: Admin or attacker includes an undocumented key (`isVerified: true` or `hiddenScript: "x"`) in `public_settings/default` or `invite_links/VIP`.
6. **Malicious Non-HTTP Payment Link (`javascript:`)**: Payload sets `serviceFeePaymentLink: "javascript:alert(1)"` bypassing `^https?://.+`.
7. **Oversized String / Resource Exhaustion**: Payload sends a >512-char `serviceFeePaymentLink` or >140-char `label` exceeding `maxLength` in `firebase-blueprint.json`.
8. **Type Poisoning on Update**: Update payload sets `serviceFeeAmount: "gratis"` (string instead of number) or `active: "true"` (string instead of boolean).
9. **Spoofed Identity (`updatedByUid` / `ownerUid`)**: Write sets `updatedByUid` or `ownerUid` to a UID different from `request.auth.uid`.
10. **Client-Forged Timestamp**: Create/update sets `createdAt` or `updatedAt` to a client ISO string or past timestamp instead of `request.time`.
11. **Immutable Field Mutation**: Update on `invite_links/CREDVANCE-VIP` attempts to alter `code`, `ownerUid`, or `createdAt`.
12. **Unauthorized Collection Scraping / Inactive Invite Read / Self-Promotion**: Unauthenticated user runs `getDocs(collection(db, 'invite_links'))`, reads an inactive invite link (`active: false`), or attempts `setDoc(doc(db, 'admins', uid), { role: 'admin' })`.
