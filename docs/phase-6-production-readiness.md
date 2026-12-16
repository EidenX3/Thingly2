# Phase 6 production readiness

See the [final production release gate](final-production-release-gate.md) for the latest status and remaining verification.

## Release decision

Hold the production release pending signed-in staging smoke tests with a separate Firebase project, external integration checks, and a production backup rehearsal. The production host remains on `5be007f`. Phase 6 is prepared on `feature/business-intelligence`. Production auto-deployment from GitHub `main` runs `build:hostinger-migrate` on Node.js 22 and starts `dist-server/server.mjs`.

| Phase | Baseline | Scope present in repository |
|---|---|---|
| 1 | `d7d0bc8` | Core analytics services, expenses, inventory, attribution and refund records |
| 2 | `1fa3318` | Core dashboards, date controls and detail views |
| 3 | `909061f` | Advanced dashboards, GA4, courier reporting and returns |
| 4 | `414d400`, `240973b` | Report builder, private background exports, all-time scopes and Google Sheets |
| 5 | `5be007f` | Read-only Groq Analyst, report drafts, conversation history and usage controls |

Tests used synthetic data on loopback MySQL 8.4.13 and Node.js 22.24.0. The HTTP suite substitutes Firebase token verification and external provider responses. A passing local test does not establish that a real provider account has access. No Phase 6 writes, deployment or migration were performed on Hostinger.

## Test results

- Node.js 22.24.0. Clean `npm ci`, dependency listing, Prisma validation, TypeScript lint, production build and Git whitespace checks passed. Both full and production-only npm audits reported zero advisories in the installed dependency tree.
- All 55 automated tests passed with the isolated MySQL suite enabled. Zero failures and zero skips.
- Playwright and installed Chrome checked the home, catalog, product, order tracking and anonymous admin gate at 1440, 1280, 768 and 390 CSS pixels. Each route rendered without horizontal overflow. The guest checkout exercise selected a variant, changed and removed bag quantities, followed the product link, placed a COD order and received the on-screen confirmation.
- A local smoke burst of 20 concurrent catalog reads against the ten-product fixture returned HTTP 200 for every request. Observed median was 34 ms and p95 was 45 ms. This measures a local test, with no production traffic or capacity conclusion.
- Production read-only smoke confirmed MySQL health and HTTP 401 for the anonymous Analyst API. The signed-in admin UI and real Firebase, GA4, Sheets and Groq providers require separate staging access.

## Feature verification matrix

**Verified** means implemented and exercised at the layer named in the evidence column. **Partial** means a workflow or requirement is incomplete. **Unverified** means implemented and inspected, with further testing needed. **Credentials** means real external access is required. **Missing** means the optional feature is absent.

| Storefront and administration | Status | Evidence and open checks |
|---|---|---|
| Registration, login, logout, email verification and reset | Credentials | Firebase client flows exist. A live round trip needs a separate Firebase project and test users. |
| Firebase session, invalid tokens, admin roles and grants | Verified | HTTP tests with substituted token verification exercise rejected tokens, shopper and limited-admin denial, and UID ownership. |
| Customer profile and saved addresses | Partial | HTTP address read and invalid-write tests. Browser edits and password changes need a signed-in test user. |
| Catalog, search, product details and variants | Verified | Browser catalog and product-route checks and targeted search and variant selection. Unit tests exercise tag, rating, stock and variant-image logic. |
| Shopping bag and product links | Verified | Browser checks variant prompt, bag quantity changes, removal and product navigation. |
| Checkout, Bangladesh address validation and order confirmation | Verified | Browser guest COD order on synthetic staging. HTTP/repository tests cover validation, atomic stock and replay. |
| bKash and COD payments | Partial | Manual bKash workflow, duplicate TrxID and verification records exercised in MySQL. COD becomes paid on delivery. A live bKash transfer and settlement were not performed. |
| Order creation, payment audit, returns and refunds | Verified | Isolated MySQL and HTTP fixtures. Refund test covers unpaid rejection, balance changes and retained confirmed collections. |
| Inventory deduction, oversell prevention and restoration | Partial | Concurrent checkout, deduction and cancelling twice without restoring stock twice all pass. Signed-in order management still needs a browser smoke. |
| Discounts and coupons | Partial | Pricing and cap unit tests pass. Full admin coupon edits, redemption and reversal should be smoke-tested. |
| Delivery and courier records | Verified | Synthetic courier report, delivery cost and returned-order tests. Courier labels and carrier connections are unverified. |
| Customer order history | Partial | HTTP/repository ownership is tested. Signed-in browser history requires Firebase staging credentials. |
| Public guest phone and OTP tracking | Partial | Shared demo code is restricted to development. Production order history uses a verified email match for guest orders. Phone-only guest tracking needs individual OTP delivery. |
| Review upload, moderation and display | Partial | Verified-buyer enforcement and valid image/video references are covered. Signed-in playback, uploads and persistence through a Hostinger redeploy remain unverified. |
| Product, inventory, expense and customer administration | Partial | Expense CRUD and grant checks pass over HTTP. Product and customer screens require signed-in smoke tests. |
| Order confirmation email | Missing | The application displays an on-screen confirmation. Firebase handles its own identity emails. |

| BI module | Status | Evidence and open checks |
|---|---|---|
| Sales and Revenue | Verified | MySQL/HTTP sales, order listing, Dhaka dates, net revenue and refunded-payment regression. |
| Customers and CRM | Verified | API acquisition and customer-identity tests. CRM UI needs sign-in and the customer permission. |
| Product Intelligence | Verified | MySQL product rankings and category contract. Signed-in chart rendering remains unverified. |
| Cart Analytics | Verified | MySQL idempotency and conversion; protected HTTP list/details paths and export behavior. |
| Website Behaviour and GA4 | Credentials | GA4 service-account API and reporting contracts are exercised with substitutes. Confirm actual property access and report ingestion in staging. |
| Shopping Funnel | Verified | Expected ordered stages checked against synthetic events. |
| Marketing | Verified | Synthetic order attribution, source and expense-linked ROAS tests. |
| Inventory | Verified | Synthetic movement, low/out-of-stock, velocity, adjustment and valuation endpoints. |
| Delivery and Courier | Verified | Courier and district reports exercised with a synthetic delivery and cost. |
| Profit and Expenses | Verified | Historical costs, recorded expense totals and unavailable actual net profit checked. |
| Search and Wishlist | Verified | Synthetic search, zero-result and wishlist-to-purchase signals. |
| Returns and Cancellations | Verified | API summary, reasons/product filters and return quantity guard. |
| Customer Location | Verified | Synthetic location grouping and product filter. Historical orders with incomplete location fields remain incomplete. |

| Reports and exports | Status | Evidence and open checks |
|---|---|---|
| Executive report and complete data exports | Verified | Shared services and worker tested with synthetic records across all registered datasets. |
| PDF, TXT, CSV, JSON and ZIP | Verified | Format tests run locally. MySQL-backed jobs exercise chunked JSON and PDF output. |
| Google Sheets and delegated OAuth | Credentials | Worksheet split, OAuth callback/state and workbook behavior tested with substitutes. Verify ownership and sharing in a staging workbook. |
| XLSX download | Missing | The spreadsheet integration is Google Sheets. |
| Builder, filters, date range and all-time | Verified | Scoped data, dates and custom report selections exercised in the tests. |
| Export job lifecycle, history and authorization | Verified | Owner isolation, permission revocation, private download, and multiple storage chunks. Large production-like volume and worker interruption remain unverified. |

| AI Business Analyst | Status | Evidence and open checks |
|---|---|---|
| Groq connection and model availability | Credentials | Configure a restricted key outside Git and run the provider test on staging. |
| Model settings and admin-only endpoints | Verified | Configuration contract, limited-admin and customer denial. |
| Tool calls, sales, profit, products and customers | Partial | The read-only tool dispatcher, permissions and shared BI sources are tested. Provider responses and metric parity across every possible tool selection remain unverified. |
| Contextual chat and conversation isolation | Verified | Simulated provider and MySQL history tests include another admin receiving 404. |
| Interactive charts | Unverified | UI exists. Test signed-in rendering and mobile layout with generated evidence. |
| Business reports | Partial | AI prepares a selection in the Export Centre. An administrator must review and submit the export. |
| Rate limits, timeouts, usage and spending controls | Verified | Provider response handling, bounded tools and DB budget controls checked with test doubles. Production capacity/cost remains unmeasured. |
| Privacy and read-only operation | Verified | Tests cover field suppression and credential-pattern redaction. Prompt redaction is pattern-based and cannot guarantee removal of every sensitive free-text value. |

## Security and performance findings

| Finding | Resolution |
|---|---|
| Verified email could replace a different Firebase UID on an existing MySQL identity | Conditional linking can claim an unlinked customer only. Linked accounts retain UID ownership. Unlinked admins require the explicit admin CLI. |
| Public registration probe exposed account existence by email or phone and scanned stored phones | Removed the probe and its repeated checkout requests. Inline sign-up, sign-in and guest checkout stay available. |
| Shared OTP was accepted in production, and lookup accepted credentials in URLs | Production guest phone tracking is disabled pending real phone verification. Order lookup requires a bearer token and matches an account ID or a verified email for unlinked guest orders. |
| Checkout replay returned an order solely by idempotency key | Replay checks the account, email and normalized phone before returning an order. Invalid supplied auth is rejected. |
| Analytics grant exposed contacts, order history and pending operational records | Order details, CRM and individual carts require their respective grants. Admin overview skips restricted collections and protected API responses use private, no-store caching. |
| Fulfillment administrators could change payments; unpaid orders accepted refunds | Payment edits require the payment grant, only pending bKash decisions may be manually marked paid/rejected, and refunds require previously collected funds. A stale refund balance returns 409 to prevent duplicate increments on retries. |
| A cancelled order could be reopened without re-reserving stock, and delivered orders could be cancelled into stock | Cancelled and delivered fulfillment states are terminal. Use recorded returns for delivered orders. |
| Confirmed collection disappeared from sales after a partial/full refund | Count the latest collected payment per recognized order, with refunds reported separately. |
| Saved address validation attached to the GET endpoint | Moved validation to POST. |
| Shop defaulted to a ৳250 price limit | Start with no price limit and derive the slider ceiling from current catalog prices. |
| Confirmation claimed that an email had been sent | Display the checkout email without claiming delivery. |
| Archive dependency had three moderate npm findings | Scoped minimatch override for readdir-glob. Production dependency audit reports zero known issues. |

Targeted history scan found only example-key markers in tracked templates. `.env` and `.env.production` are ignored. Run a managed secret scanner before release if organization-wide coverage is required. Verify deployed Firebase key domain restrictions separately. Raw analytics SQL uses bound inputs for values, and reviewed sort/column expressions come from fixed application selections. The primary CSRF boundary is a bearer token, with state and a path-scoped cookie used by Sheets OAuth. Production disables CSP and frame protection in the current Helmet configuration. Validate a report-only policy and framing requirements on staging before enabling them.

Admin BI and chart code are lazy-loaded. The measured build emitted about 129 KB gzip for the base application and 126 KB gzip for the lazy chart chunk. Export jobs batch data into MySQL chunks and have size, lease and retention limits. Production dataset size, queue contention, cart cohort query plans, deep page latency and low-memory behavior have yet to be measured. Recorded expenses may be incomplete. Dashboard, export and AI financial metrics are order-date cohorts with Dhaka boundaries, and are not a bank settlement statement. See [metric definitions](business-analytics-foundation.md).

## Migration and rollback plan

1. Keep staging on a separate Hostinger app and database. Use separate Firebase, Sheets, GA4 and Groq test configuration. Keep credentials in environment variables. Use synthetic fixtures until the entire signed-in workflow and role matrix pass.
2. For a new database on MySQL, use `utf8mb4_unicode_ci` for the migration connection. On local MySQL 8.4, default connection settings caused error 1267 during legacy migration `20261214030000_normalize_catalog_auth_media`. An isolated non-admin migration user with `init_connect = 'SET collation_connection = utf8mb4_unicode_ci'` applied the unmodified history. Coordinate connection setup with the database administrator on managed hosting, never change production global settings for this audit, and import a verified migrated backup if a clean provision requires it. Applied migration SQL remains unchanged.
3. Fresh isolated install applied all nine migrations. An isolated copy of the first eight migrations was seeded and backed up. Applying the Phase 5 migration preserved seeded catalog, stock, variant and review counts. The test dump restored into another isolated database with matching counts. Schema diff was empty after representing the existing order-item composite index in Prisma. Phase 6 introduces no new migration.
4. In Hostinger hPanel create or download a current MySQL backup and record its time, database version and prior successful deployment. Verify restore into an isolated database before a production migration. Include persistent media storage in the backup plan. The synthetic restore test does not verify the production backup.
5. After explicit approval, confirm the release SHA and merge to `main`. This triggers Hostinger's configured `npm run build:hostinger-migrate`; do not run a second concurrent migration or re-seed. Check the exact SHA, deployment logs, `/api/health`, catalog, signed-in account and limited-admin access, a synthetic safe order workflow, export authorization and provider configuration.
6. If the release fails, use Deployments in hPanel to select the previous successful build and run health and access smoke tests. Rolling back code leaves the database at its latest applied schema. For a failed future schema change, pause checkout writes, preserve logs and restore the pre-release backup into a **separate** database for validation before switching the app under an approved data-recovery plan. Do not overwrite live writes with an old backup.

[Hostinger Node.js deployment](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) · [Hostinger redeploy and rollback](https://www.hostinger.com/support/how-to-redeploy-a-node-js-application/)
