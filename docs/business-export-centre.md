# Business Reports & Export Centre

In Admin, open **Business Intelligence → Reports & Export** and select a period. **Export entire business report** includes every performance module and its breakdowns. **Queue selected export** uses your chosen modules and metrics or your chosen operational datasets. Optionally narrow a dataset to specific IDs or select orders and delivery records by order number. Each result includes the selected and comparison dates and a dataset guide.

| Mode | Contents |
|---|---|
| Business performance | Dashboard KPIs and comparable prior-period totals, with detailed trends, rankings and financial breakdowns. PDF also renders charts. Missing measures are marked unavailable. If GA4 is disabled or errors, the report includes its status. |
| Complete business data | Every matching row from the selected datasets, read in batches. The guide specifies each dataset's date basis. Reference catalogs are current snapshots, and current order states can change after the reporting period. Raw timestamps use UTC. |

Choose PDF, TXT, a ZIP with one CSV per dataset, JSON, or Google Sheets. The recent exports list shows queued, running, ready, and failed jobs. Local downloads can be up to 100 MB, expire 24 hours after completion, and are served to the requesting administrator. If a file is too large, narrow the period or select fewer datasets. A worker that restarts can continue queued jobs. In-progress jobs whose worker stops responding become failed and can be rerun.

The export centre checks Analytics permission and the permissions for each underlying dataset on submission, processing and download. Contact fields require Order and Customer permissions and explicit selection. Payment method, provider, amount, and status are available without transaction references, sender numbers, session identifiers, authentication data, or credentials. CSV cells beginning with a formula marker are written as literal text.

## Hostinger release

1. Back up the production database and apply the existing Phase 3 migration before releasing this phase.
2. Release the reviewed commit through `build:hostinger-migrate`. The new migration is `20261216150000_business_exports` and adds the `business_export_jobs` and `business_export_chunks` tables.
3. Confirm an authorized admin can queue and download a small report. The Express app starts the database queue worker automatically. Download chunks and expired job history are removed by the worker. Database backups follow your hosting retention settings.

## Optional Google Sheets setup

1. Enable the Google Sheets API for a Google Cloud service account. Create a private business workbook and share it with the service account as Editor. Keep workbook sharing limited to the intended readers. See [Google's API documentation](https://developers.google.com/workspace/sheets/api/guides/batchupdate).
2. In Hostinger, set `BUSINESS_EXPORT_SHEET_ID` to the workbook ID, `BUSINESS_EXPORT_SHEETS_EMAIL` to the service account email, and `BUSINESS_EXPORT_SHEETS_KEY` to its private key. Restart or redeploy so the server reads the values. Do not use `VITE_` variables for these credentials.
3. With Settings permission, choose **Google Sheets** in the export centre and run a small export to verify the destination. Every export creates separate worksheets with a job suffix. The workbook's own sharing and retention settings govern those copies. A release interruption can leave hidden partial worksheets bearing the job suffix.

GA4 reporting is configured separately through **Business Intelligence → Website & GA4**. It is optional for the rest of the export centre.
