# Business Reports & Export Centre

In Admin, open **Business Intelligence → Reports & Export** and select a period. **Export entire business report** includes every performance module and its breakdowns. **Complete business data export** exports underlying rows, and **Custom report builder** combines selected modules and records. Choose a preset or save a configuration from the builder. The All Time preset starts at the earliest recorded business date. Calendar weeks start Monday in Dhaka. Comparisons can use the previous equivalent period, the preceding calendar month or year, or an explicit range. Each result includes the dates and a dataset guide.

| Mode | Contents |
|---|---|
| Business performance | Dashboard KPIs and comparable prior-period totals, with detailed trends, rankings and financial breakdowns. PDF also renders charts. Missing measures are marked unavailable. If GA4 is disabled or errors, the report includes its status. |
| Complete business data | Every matching row from the selected datasets, read in batches. The guide specifies each dataset's date basis. Reference catalogs are current snapshots, and current order states can change after the reporting period. Raw timestamps use UTC. |

Choose PDF, TXT, a single CSV, a ZIP with multiple CSVs, JSON, or Google Sheets. **Complete business ZIP** combines a performance PDF, TXT summary, CSVs, JSON, and a data dictionary. Detailed rows used in both the CSVs and JSON are read once and reused inside the package. Local downloads can be up to 100 MB, expire after `BUSINESS_EXPORT_RETENTION_HOURS` (24 by default, range 1–168), and are served to the requesting administrator. The history supports cancellation and retry. A running Sheets update must finish before another job can replace it. A restarted worker picks up queued jobs and marks interrupted jobs failed after a stale heartbeat.

The export centre checks Analytics permission and the permissions for each underlying dataset on submission, processing and download. Contact fields require Order and Customer permissions and explicit selection. Payment method, provider, amount, and status are available without transaction references, sender numbers, session identifiers, authentication data, or credentials. CSV cells beginning with a formula marker are written as literal text. Export requests record the selected modules and datasets. The app audits downloads when the response finishes.

The operational date basis is included in the dataset guide. Payments and refunds use the timestamps recorded on those records. Expenses use incurred dates. Inventory movements, cart events, status history and coupon redemptions use their own event dates. Order items use the parent order date and return items use the parent request date. Catalog, media, coupon definitions, and expense categories are current reference snapshots. Linked customer exports include customers who registered or placed a linked order during the selected dates. Operational filters apply to related record datasets where the relationship exists. Product and category filters also apply to the product rankings, funnel, and inventory reports. Store-wide sales and financial KPIs continue to use the dashboard's store-wide scope.

## Hostinger release

1. Back up the production database and apply the existing Phase 3 migration before releasing this phase.
2. Release the reviewed commit through `build:hostinger-migrate`. The `20261216150000_business_exports` migration adds the job and chunk tables. The `20261216170000_export_sheet_manifest` migration records the exact worksheets created by each export so refresh and append can replace those worksheets safely.
3. Confirm an authorized admin can queue and download a small report. The Express app starts the database queue worker automatically. Download chunks and expired job history are removed by the worker. Database backups follow your hosting retention settings.

## Optional Google Sheets setup

For individual account OAuth, create a Google web application OAuth client, enable Sheets API, and register the callback `https://thingly.store/api/admin/business-exports/google/callback`. Set `BUSINESS_EXPORT_OAUTH_CLIENT_ID`, `BUSINESS_EXPORT_OAUTH_CLIENT_SECRET`, `BUSINESS_EXPORT_OAUTH_REDIRECT_URI`, and `BUSINESS_EXPORT_OAUTH_ENCRYPTION_KEY` in Hostinger. The encryption key must be a base64-encoded random 32-byte key. Keep the same key across restarts. In the export centre choose **Connect Google account**. You can then create a workbook, enter an existing workbook URL, or refresh a prior export. Append supports an identical set of dated operational worksheets with a later, non-overlapping period. Refresh and append only replace worksheets the application recorded for that export. Private workbook sharing follows the connected account or organization's Google settings. See [Google's OAuth setup guide](https://developers.google.com/identity/protocols/oauth2/web-server).

For the optional fixed business workbook with a service account:

1. Enable the Google Sheets API for a Google Cloud service account. Create a private business workbook and share it with the service account as Editor. Keep workbook sharing limited to the intended readers. See [Google's API documentation](https://developers.google.com/workspace/sheets/api/guides/batchupdate).
2. In Hostinger, set `BUSINESS_EXPORT_SHEET_ID` to the workbook ID, `BUSINESS_EXPORT_SHEETS_EMAIL` to the service account email, and `BUSINESS_EXPORT_SHEETS_KEY` to its private key. Restart or redeploy so the server reads the values. Do not use `VITE_` variables for these credentials.
3. With Settings permission, choose **Google Sheets** in the export centre and run a small export to verify the destination. Every export creates separate worksheets with a job suffix. The workbook's own sharing and retention settings govern those copies. A release interruption can leave hidden partial worksheets bearing the job suffix.

GA4 reporting is configured separately through **Business Intelligence → Website & GA4**. It is optional for the rest of the export centre.
