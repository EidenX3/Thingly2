# Thingly deployment and database operations on Hostinger

This guide is for the Express + React application in this repository. It uses Hostinger MySQL as the only business database, Firebase Authentication for identity, and a writable Hostinger filesystem directory for product and review media. Uploaded files are served by Express at `/uploads/...`; the database stores URLs and storage keys only.

## Current deployment status (December 15, 2026)

- `thingly.store` is deployed directly to Hostinger as an Express app on Node.js 22. No GitHub auto-deployment is configured; changes made in this local repository do not publish until a new archive build is uploaded.
- Hostinger MySQL database `u456879176_uRulL` and user `u456879176_eTKh8` were created for the site. The generated password and connection URL remain in Hostinger's private environment variables.
- All three committed Prisma migrations completed, and the initial seed created 5 categories, 10 products, 3 coupons, 6 reviews, and store settings.
- `https://thingly.store/` returns HTTP 200. `/api/health` reports `database.ok: true`, `storageProvider: "hostinger-filesystem"`, and `mediaStorageConfigured: true`.
- Firebase Admin is **not configured yet**. Before customers can sign in or an administrator can be provisioned, add `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` in hPanel using the service-account instructions in section 1. The web Firebase settings are already configured. Do not replace the full environment-variable set through the API: Hostinger masks the generated database password and replacement would delete it.
- Hostinger reports SSL active and HTTPS redirect enabled. The domain is registered and uses Hostinger nameservers.

## Before you deploy

You need:

- A Hostinger Web App plan that lets you select Node.js 22.x and run an Express app. Hostinger currently lists Node.js 22.x for Web Apps; available plans and controls can change, so confirm that your hPanel account shows Node.js 22.x before pointing the production domain at the app.
- The local repository at its root (not a nested folder) and access to the Hostinger Web App.
- A Firebase project, a writable persistent Hostinger folder for media, and access to the DNS for `thingly.store`.
- A maintenance window if this database already contains live data. The normalization migration changes table names and removes the previous app's password hashes and JSON media fields after copying their supported data.

The current app supports these separate routes/pages: home, shop, product details, about, checkout, order confirmation, order tracking, customer account, and the admin dashboard with its management modules. Admin access is entered at `/admin`; it is protected by database role and permission rows.

## 1. Prepare Firebase Authentication

1. In Firebase Console, create/select the production project and add a Web App.
2. In **Authentication → Sign-in method**, enable **Email/Password**.
3. In **Authentication → Settings → Authorized domains**, add `thingly.store` and `www.thingly.store` (and the temporary Hostinger domain while testing).
4. Configure the verification and reset email templates. The app requires a verified email before it creates or uses a MySQL account profile.
5. In **Project settings → General → Your apps**, copy the Web App values into `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID`.
6. In **Project settings → Service accounts**, generate a private key for the server-side Firebase Admin SDK. Put its `project_id`, `client_email`, and `private_key` into the three `FIREBASE_*` variables from `.env.example`. Keep this key in Hostinger's private environment-variable settings. Never put it in a `VITE_*` variable, Git, or a public folder.

Firebase stores the authentication identity and credentials. User profile, account status, permissions, addresses, orders, and reviews remain in MySQL. Existing database users are linked to a Firebase identity only after the server receives a verified Firebase ID token with a verified email.

## 2. Create the Hostinger MySQL database

1. In hPanel, open the site/hosting plan and go to **Databases → Management** (the exact menu label can vary by hPanel version). The existing production database is `u456879176_uRulL`, with user `u456879176_eTKh8`.
2. Hostinger generated a password and placed its database fields in the app's private environment: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and `DATABASE_URL`. Do not recreate the database or rotate its password casually: the app would lose connectivity until Hostinger's environment is updated.
3. For a manually provisioned database, use a dedicated MySQL user, assign it to that database, and use the full prefixed name and user. Set host `127.0.0.1`, port `3306`. Do not use Hostinger's remote MySQL hostname from an app running on the same Hostinger account.
4. Set `DATABASE_URL` in hPanel using this shape:

   ```text
   mysql://FULL_DB_USER:URL_ENCODED_PASSWORD@127.0.0.1:3306/FULL_DB_NAME
   ```

   URL-encode reserved characters in the password (for example `@` as `%40`, `#` as `%23`, and `/` as `%2F`). Do not add shell quotes to the hPanel value. Do not paste the URL into an issue, chat, or Git file. Hostinger's generated URL may use `localhost`; this app converts that host to `127.0.0.1` before Prisma connects, avoiding IPv6 `::1` resolution.

The same format works locally in a private `.env` file. `.env.example` is documentation only and is not a place for real credentials. Hostinger documents the prefixed names and `127.0.0.1:3306` connection pattern in its [MySQL connection guide](https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/).

## 3. Configure Hostinger filesystem media storage

1. In Hostinger File Manager or SSH, create a writable directory for uploads **outside the directory replaced by redeployments**. Keep it in the same hosting account and ensure the Node.js app's user can create, read, and delete files there.
2. Set `MEDIA_STORAGE_DIR` to `~/thingly-media` in the Node.js app's environment variables. The app expands `~` to the Node.js account's home directory, creates the folder when the first upload arrives, and rejects a path inside the deployed project directory. If your Hostinger plan does not expose a writable persistent home directory to the app, ask Hostinger support for the app's persistent path before accepting uploads.
4. Admin product/category/CMS image uploads and customer/admin review media upload to that directory. The Express app exposes the files through same-origin `/uploads/products/...` and `/uploads/reviews/...` URLs. MySQL stores the URL and storage key, not file bytes.
5. Include this directory in your independent backup routine. MySQL backups do **not** contain uploaded files. Test restoring the media directory and database together.

If your Hostinger plan or Node.js app sandbox does not let the app write to a stable directory outside its deployment folder, do not point `MEDIA_STORAGE_DIR` inside the app bundle as a workaround. Ask Hostinger for the persistent writable path available to your app or use an object-storage provider.

## 4. Set production environment variables

Copy every variable name from [`.env.example`](.env.example) into the Hostinger Node app's **Environment variables** panel. Set real values for:

| Variable | Value/notes |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_URL` | `https://thingly.store` |
| `CORS_ORIGINS` | `https://thingly.store,https://www.thingly.store` |
| `PORT` | Leave unset if Hostinger supplies it; otherwise use its required app port. The server honors `PORT`. |
| `DATABASE_URL` | Hostinger MySQL URL described above |
| `VITE_FIREBASE_API_KEY` | Firebase Web App config; public by design, but restrict the API key in Google Cloud to the needed APIs/domains where available |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase Web App config |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID |
| `VITE_FIREBASE_APP_ID` | Firebase Web App config |
| `FIREBASE_PROJECT_ID` | Firebase Admin service account project ID |
| `FIREBASE_CLIENT_EMAIL` | Firebase Admin service account email |
| `FIREBASE_PRIVATE_KEY` | Private key, with newline characters preserved or represented as `\\n` per `.env.example` |
| `MEDIA_STORAGE_DIR` | Absolute writable persistent folder outside the deploy directory; see section 3 |
| `ORDER_TRACKING_OTP` | Set a long random value before production; see the OTP limitation below |
| `ADMIN_NAME` | Optional display name used only by the admin CLI |

Vite variables are embedded in the browser bundle at build time. If you change any `VITE_*` value, redeploy/rebuild the app. Server-only variable changes need an app restart; Hostinger documents this distinction in its [Node.js app deployment guide](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/).

## 5. Deploy the app

1. The production Web App is `thingly.store`. Deploy from this local repository using an archive upload/build in Hostinger; do not select GitHub auto-deployment unless you intentionally want Git pushes to publish.
2. Use Node.js 22, Express, npm, the repository root, and the entry file `dist-server/server.mjs`. The normal release build command is:

   ```text
   npm run build
   ```

3. Set the start command/entry point to:

   ```text
   npm run start
   ```

   `npm run start` runs the compiled ESM server at `dist-server/server.mjs`. The Express server serves the Vite build and `/api` endpoints from the same origin.
4. The app environment and domain are already configured. Preserve the database variables when changing any setting; restart the app after server-only environment changes. Rebuild after changing `VITE_*` settings.
5. Confirm `https://thingly.store/api/health`. The response reports database latency/readiness, Firebase Admin configuration, and whether Hostinger media storage is configured. A healthy HTTP process without `database.ok: true` is not ready for orders.

The one-time `npm run build:hostinger-init` build has already been completed for production. It built the app, applied all committed Prisma migrations, and seeded the initial catalog. For all later releases, use `npm run build` so seeding does not overwrite catalog edits.

Hostinger's current Node app workflow supports Git import, build settings, runtime logs, and environment variables; follow its [deployment walkthrough](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) if hPanel labels differ.

## 6. Run the schema migration safely

The repository contains a migration history and the production command is `npm run prisma:migrate:deploy`. The new normalization migration converts the existing PascalCase schema and copies supported catalog/order/payment data into normalized tables.

Before the first production migration:

1. Put the site into a maintenance window and stop checkout writes.
2. In hPanel, create a fresh database backup. Download/export it and confirm it can be opened. Keep a second copy somewhere separate from the Hostinger account.
3. Confirm the app's `DATABASE_URL` points to the intended database by checking the database name carefully.
4. Deploy the code, then run `npm run prisma:migrate:deploy` once from the deployed app's SSH/terminal or an equivalent release command environment that has the same environment variables and Node 22. Do not run `prisma db push`, `prisma migrate dev`, or `prisma migrate reset` against production.
5. Confirm migrations completed, check `/api/health`, and inspect products, variants, images, orders, payments, coupon redemptions, and review media before reopening checkout.

The migration preserves old static assets under `/src/assets/images/` by mapping them to the copied `/products/` files. It cannot recover media that existed only in the former local `uploads/` directory or in inline base64; re-upload those originals through Admin after deployment. Existing Cloudinary URLs continue to display if their assets remain available, but new uploads use Hostinger filesystem storage. Legacy native-app password hashes are removed. Customers must use Firebase email/password accounts; a verified Firebase account using the same email can be linked to its existing MySQL profile on first authenticated request.

Starter reviews (`rev-1` through `rev-6`) are marked pending, unverified, and not featured by the migration because they are prototype testimonials. Old category covers pointing at local uploads switch to a bundled fallback image; reselect/upload the real cover in Admin. Product media display labels are copied when present.

MySQL DDL migrations are not an all-or-nothing rollback plan. If migration fails, keep checkout closed, save the migration/runtime error, restore the full pre-migration backup into a clean database, correct the cause, and retry against the restored copy first. Do not manually edit `_prisma_migrations` to make a failed deployment appear successful.

## 7. Seed the store and create the first administrator

Only seed a new/empty store once:

```bash
npm run prisma:seed
```

The seed is idempotent and creates the initial categories, products, variants, media references, coupons, private pending prototype reviews, and store settings. New products start with zero sales/reviews and coupons start with zero redemptions. It does not create a customer, administrator, or password. Seeded catalog prices and coupon thresholds are in BDT. Run it only for the initial setup: it reasserts the starter product/category/media content for matching starter IDs, so do not rerun it after you have customized those catalog entries.

Create the admin identity as two deliberate steps:

1. In Firebase Authentication, create the administrator's email/password user and complete email verification.
2. Copy that user's Firebase UID from Firebase Console.
3. In the app root's SSH/terminal with production environment variables loaded, run:

   ```bash
   npm run admin:create -- --uid FIREBASE_UID
   ```

   Optionally set `ADMIN_NAME` first. The CLI links/promotes the verified Firebase user in MySQL and grants the configured admin permissions. Do not expose the UID as an authorization secret; database role/permission checks control access.
4. Open `https://thingly.store/admin`, sign in with that Firebase account, and confirm that the admin modules load.

There is no public admin bootstrap button and no hardcoded admin email. To grant another admin, use the CLI or an audited permission change by an existing administrator.

## 8. Ongoing database management

- **Backups:** schedule Hostinger backups and keep periodic SQL exports outside the hosting account. Before a release with migrations, take an extra backup. Periodically restore a backup into a separate test database and verify that the app can read it.
- **Database access:** use hPanel/phpMyAdmin for inspection and exports. Keep MySQL bound to the host-only connection for the app; do not open port 3306 to the public Internet. Grant the app's dedicated DB user only the privileges needed for its database. Use a separate isolated database/user for integration tests.
- **Release process:** test changes on a staging site and staging database; deploy schema migrations in forward order; then run frontend/backend smoke checks and `/api/health`. Keep the previous successful deployment available for code rollback, but remember that rolling back code does not reverse a database migration.
- **Schema changes:** make Prisma schema changes on a development branch, generate a versioned migration against a disposable development database (`npx prisma migrate dev --name descriptive_change`), review the SQL and data impact, and commit both `schema.prisma` and the migration folder. On production, use only `npm run prisma:migrate:deploy`. Never use `db push` or reset to “fix” a production mismatch.
- **Orders and audit:** `orders`, `order_items`, `payments`, `order_status_history`, `coupon_redemptions`, and `audit_logs` are operational/accounting records. Do not delete or edit rows directly for routine work; use the admin workflows so status changes and stock effects remain consistent.
- **Catalog:** use `/admin` for categories/products/variants/tags and media. Variants own their stock and price; product stock is a legacy/display aggregate. Prefer the app UI to direct SQL edits so badge, media, and stock relationships remain valid.
- **Health/logs:** monitor Hostinger runtime logs and `/api/health`; check database credentials/host first for Prisma P1000/P1001 errors. A 503 from the API usually means an unconfigured dependency or unavailable database. Never paste secrets into logs or support tickets.
- **Staging tests:** the optional MySQL integration tests require `THINGLY_TEST_DATABASE_URL` to reference a separate DB whose name ends in `_test`. They are skipped when that variable is absent; never point it at production.

## Production limitations to address before taking orders

1. The prompt's fallback tracking code `111` is for local/demo use. The current repository does **not** send SMS, so production must set a random `ORDER_TRACKING_OTP` and should add a real per-request SMS/OTP provider before relying on phone-plus-OTP tracking as a security boundary. A single shared OTP, even if randomized, is not customer-specific proof of phone ownership.
2. bKash is implemented as manual Send Money instructions and admin verification, not a payment gateway integration. Reconcile each transaction in the bKash account before marking it paid.
3. Do not accept real orders until you have tested one end-to-end order on a staging database, verified payment handling, cancellation/restocking, tracking, email verification/password reset, and a successful database restore.

## Quick deploy command reference

```bash
npm ci
npm run prisma:validate
npm run build
npm run prisma:migrate:deploy
npm run prisma:seed          # only for initial/empty store setup
npm run admin:create -- --uid FIREBASE_UID
npm run start
```

Run `npm run prisma:seed` and `npm run admin:create` from a terminal that has the production environment loaded. Do not add real credentials to the repository to make these commands work.
