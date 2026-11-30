# CredVance — Vercel deployment notes

## Implemented in this update
- Added a Vercel catch-all serverless entry point (`api/[...path].ts`) and Express app factory.
- Added server-side Firebase Admin integration for wallet, referral tracking, withdrawal requests and document storage.
- Added persistent legacy repository snapshots in Firebase Storage, protected by a Firestore lease so concurrent serverless requests do not overwrite each other's state.
- Added a one-time migration script for existing local application data and document files.
- Added idempotent referral completion by referred application ID: 20 completed referrals credit R$ 200 once.
- Added wallet balance, transaction history, referral progress, Pix withdrawal requests and admin approval/rejection.
- The original disbursement process is preserved. Since the existing admin action confirms that the Pix transfer to the client's bank account has already happened, the wallet records the released loan as an informational ledger item and does not add it a second time to withdrawable balance. Referral rewards are withdrawable.
- Added referral link attribution (`?indicacao=...`) while preserving the existing campaign parameter (`?convite=...`). The referral counts when the existing adhesion-return flow runs on the payment-confirmed page.
- Hid the public footer admin link; `/admin` remains available.
- Fixed both customer document-upload flows to use the shared binary upload helper and added direct signed Firebase Storage uploads (up to 100 MB), bypassing Vercel's request-body limit.
- Expanded mobile file-picker formats and retained client-side image compression.

## Required Vercel environment variables
- `SESSION_SECRET`: random secret of at least 32 characters. Keep it stable across deployments.
- `ADMIN_PASSCODE`: strong server-side admin passcode.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: full Firebase service-account JSON, stored only in server-side Vercel environment variables.
- `FIREBASE_STORAGE_BUCKET`: Firebase Storage bucket name.
- `FIRESTORE_DATABASE_ID`: use the existing named database ID from `firebase-applet-config.json` (already supplied as the example default).
- `APP_URL`: canonical production URL, e.g. `https://your-domain.vercel.app`.
- Existing Firebase web configuration remains in `firebase-applet-config.json`.

Give the service account Firestore read/write access and Storage object read/write access. Apply the included `storage.cors.json` to the bucket (for example, `gcloud storage buckets update gs://YOUR_BUCKET --cors-file=storage.cors.json`) and deploy `storage.rules` before testing browser uploads.

## One-time data migration
If the old server has `data/credvance-store.json` and `data/documents/`, copy that `data/` folder into the project working directory with Firebase Admin environment variables configured, then run:

```bash
npm run migrate:firebase
```

The migration uploads the existing state snapshot and document files to Firebase Storage. The ZIP supplied in this conversation did not include the old runtime `data/` folder, so records that exist only on the old hosting environment cannot be recovered from the ZIP alone. Keep a backup of the old `data/` folder before migration. Configure `ADMIN_PASSCODE` and `SESSION_SECRET` in Vercel; first-run file credentials and local session secrets are not persistent in serverless.

## Referral behavior
A referral is attributed when a new application is created with a valid `indicacao` code. It is marked complete when the existing `/api/client/adhesion-return` flow runs on the payment-confirmed return. The operation is idempotent by referred application ID. The reward is credited once after 20 completed referrals. The gateway redirect flow itself is preserved as requested; the application relies on the gateway's configured redirect and does not independently query the provider.

## Deployment check
Run `npm install`, `npm run lint`, and `npm run build` before deploying. Test a new application, a gateway return, one referral, the 20th referral reward, document upload from a mobile device, and a Pix withdrawal request. Test admin marking a withdrawal paid and rejecting one (which refunds the reserved balance).
