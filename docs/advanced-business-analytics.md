# Advanced business analytics

Open Business Intelligence in the admin panel. All reports use inclusive Asia/Dhaka dates and compare headline metrics with an immediately preceding period of the same length. The GA4 property must also use Asia/Dhaka. BDT amounts come from order totals, recorded expenses, and recorded courier costs.

| Report | Data and interpretation |
|---|---|
| Shopping Funnel | Ordered stages use distinct carts and the existing cart activity sequence. Purchase is a non-cancelled placed order. A cart that skipped a stage, such as a shopper who added directly from the catalog, is excluded from subsequent stages of this particular funnel. |
| Marketing | An order keeps the first tagged touch from the browser session. Visitors represent observed cart sessions with activity. Recognized net revenue is attributed once per order. Manual marketing expenses match an exact campaign reference. The campaign view calculates ROAS and acquisition cost once per campaign, and the source view shows the acquisition breakdown. |
| Inventory | Current inventory is a snapshot. Missing cost is counted separately from the known valuation. Days of stock use current stock divided by recognized unit sales per day. Turnover is estimated from recorded movements and available opening stock. Historical movements are never generated from current balances. The low-stock alert appears in the admin report. |
| Delivery | Order history and manual courier outcomes supply report data. Successful delivery and return rates use recorded terminal delivery outcomes. Carrier comparison uses the carrier stored on the order. Manual courier amounts do not add a separate expense ledger entry. |
| Search and Wishlist | Search terms are limited to letters, combining marks, spaces and hyphens. Browser wishlist saves remain local to the device. Conversion requires a subsequent recognized purchase of the same product in the cart. Color comes from variant color, while size reporting requires an explicit size label in the variant name. |
| Returns and cancellations | Cancellation status, received returns, and recorded refunds are measured separately. Receiving a return records the product and quantity and does not automatically refund or restock the item. Use the existing order and inventory workflows for those actions. |
| Customer location | District and division rankings derive from the explicitly selected checkout district. Addresses without an explicit recognized district are omitted. Product rankings and new customer counts use recognized orders. |

## Google Analytics 4 setup

1. Enable the Google Analytics Data API in the Google Cloud project and create a reporting service account. Grant its email Viewer access to the GA4 property. See [Google's Data API service-account quickstart](https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart).
2. Save `GA4_CLIENT_EMAIL` and `GA4_PRIVATE_KEY` in the Hostinger server environment. Use the JSON key's `client_email` and `private_key` fields. Rebuild or restart the app so it reads these values. Never put them in a `VITE_` variable or source control.
3. Confirm the GA4 property's reporting timezone is `Asia/Dhaka`. Open **Business Intelligence → Website & GA4**, enter the numeric Property ID, enable reporting, save, and select **Test connection**.
4. Compare a report with the same dates in GA4. GA4 purchases represent recorded browser events and can differ from verified payment totals.

Credentials never leave the reporting server. No real Google connection has been tested without the production property's access credentials. Courier data is recorded manually with existing order data as a fallback. There is no live carrier or ad-platform connection.

## API and production migration

- `GET /api/admin/bi/{funnel,marketing,inventory,delivery,discovery,returns,location}` returns paginated report rows, KPI comparisons, and a metric definition. `view`, `sort`, `search`, `page`, `pageSize`, `from`, and `to` apply where relevant. Funnel filters also include `productId`, `categoryId`, `device`, `source`, and `campaign`.
- GA4 uses `GET /api/admin/bi/ga4/status`, `GET /api/admin/bi/ga4/report`, `PUT /api/admin/bi/ga4/status`, and `POST /api/admin/bi/ga4/test`. Reports require `view_analytics`. Configuration and the connection test require `manage_settings`.
- `PUT /api/admin/bi/inventory/threshold` requires `manage_settings`. `GET /api/admin/bi/courier/order`, `PUT /api/admin/bi/courier/report`, and `POST /api/admin/bi/returns/receive` require `manage_orders`. Mutations are audited.

After approval to release Phase 3, back up the production database and confirm that Phase 1 migrations are already applied. Deploy the reviewed branch through the existing Hostinger `build:hostinger-migrate` workflow. Verify that `20261216090000_advanced_bi` applied, `/api/health` reports a ready database, and checkout can complete. Phase 3 does not require reseeding or resetting existing data. New district and discovery metrics fill as the storefront records those events.
