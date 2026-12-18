# Phase 7 operations

## Invoices and email

Checkout creates the order and an optional mail job in the same MySQL transaction. A PDF is available immediately on confirmation and under My Orders. The guest download requires the browser's one-hour, order-specific HttpOnly cookie. Later, sign in with the verified purchase email. Customers should use their own device. The PDF uses stored line prices, current payment and fulfillment state and BDT totals. It is an order invoice, not a tax registration certificate or payment receipt.

1. Verify a domain you control in [Resend](https://resend.com/domains). Use a sending subdomain if the main domain handles other email. Publish only the DNS records Resend requests for that subdomain.
2. Create a sending-only key scoped to the verified domain. In Hostinger open Websites, thingly.store, Node.js, Environment variables. Preserve existing entries. Set RESEND_API_KEY and ORDER_EMAIL_FROM (a single verified-domain address). Never use VITE_ for these. Redeploy.
3. Place a controlled order to a mailbox you own. Verify the subject, amount, PDF and provider delivery status. Check inbox and spam. No old orders are backfilled. Neither customer nor admin should interpret an order acknowledgment as a verified bKash payment.
4. Inspect Hostinger logs for receipt_delivery_failed. The worker leases up to five rows every 30 seconds and retries with exponential backoff up to six attempts. Rejected, cancelled or day-old entries are skipped. mailSentAt means provider acceptance, not inbox delivery. The key and recipient are excluded from worker logs. Inspect provider status before any manual retries.

## Authentication and incident response

Use [Firebase TOTP](https://firebase.google.com/docs/auth/web/totp-mfa) with Identity Platform. Review applicable charges before upgrading. Enable the TOTP provider first. Sign in again, choose the shield in Admin, enter the private setup key in an authenticator and verify its six-digit code. Enroll each administrator and confirm fresh email and Google sign-ins before setting ADMIN_REQUIRE_TOTP=true in Hostinger. Keep a separate enrolled recovery administrator. Never send setup keys or codes to support. Enforcement remains off until configured. A user who has enrolled will still be challenged by Firebase. For recovery verify account ownership independently and use the Firebase Admin SDK's factor recovery and session revocation tools.

Monitor security_denial events for clusters of 401, 403 and 429. Investigate unusual administrator activity and revoke compromised sessions. Alerts to an external monitoring destination are not configured. Check Sheets sharing in Drive and remove unintended viewers. Previously exported data is not changed.

## Cart and payment controls

Cart events retain activity and signed-in account associations. Typed contact fields are discarded before submission. Completed orders retain their customer details. CART_CONTACT_RETENTION_DAYS=30 opts into irreversible daily removal of contact fields, session hashes and user links on unconverted carts inactive for 30 days. Review retention requirements and back up first. Checkout accepts at most eight attempts per IP per 15 minutes and checks for four recent orders per phone or email. The contact count is a deterrent, not a transactional quota. In-process rate limits reset on restart.

Review pending manual bKash payments daily. Check the real transfer before approval. Rejection requires payment and order permissions, cancels a pending or processing order and restores stock. Do not auto-expire a potentially paid transfer. No stock is reserved by merely adding an item to a cart.

## Release verification

Local isolated MySQL upgrade passed. All 65 tests passed including provider simulation, permissions, anonymous reviews, restricted invoice downloads, stock and payment decisions. Production build, TypeScript, npm audit and mobile Chromium guest COD checkout and PDF download passed. No production buyer data was used for tests. Fresh MySQL provisioning with default connection settings encountered the historical collation issue documented in [Phase 6](phase-6-production-readiness.md). Existing installations apply only the pending migration. Do not edit applied migrations.

Hostinger builds with npm run build:hostinger-migrate. Verify deployment, migration logs, health, customer-visible prices and security headers. If necessary redeploy the previous known-good build while keeping the additive database columns. Do not drop orders, change migration history or reset the database. A rollback loses Phase 7 protections, so restrict access until resolved.
