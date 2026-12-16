# Business analytics foundation

## Date handling

Analytics filters accept `from` and `to` as `YYYY-MM-DD` business dates. Both dates are inclusive in `Asia/Dhaka`; SQL receives a half-open range `[Dhaka midnight(from), Dhaka midnight(day after to))`. Bangladesh is UTC+06:00 year-round. Comparisons use the immediately preceding period of equal duration. Ranges are limited to 366 days.

## Metric definitions and source fields

Recognized financial orders are non-cancelled **online orders** whose `paymentStatus` is `PAID`, `PARTIAL_REFUND`, or `REFUNDED`, and **COD orders** whose `orderStatus` is `DELIVERED`. Order-date reports group by `orders.createdAt`; payment verification can therefore appear in the order's original order-date period.

| Metric | Formula | Source |
|---|---|---|
| Gross revenue | Sum of recognized order `subtotal`, before discount, refunds, delivery, and tax | `orders.subtotal` |
| Net revenue | Sum of `max(total - refundedAmount, 0)` for recognized orders; includes delivery and tax as recorded | `orders.total`, `orders.refundedAmount` |
| Confirmed payments | Sum of the latest collected payment per recognized order, including payments with status `PARTIAL_REFUND` or `REFUNDED`; refunds are separate | `payments` |
| Delivered COD sales | `max(total - refundedAmount, 0)` for delivered, non-cancelled COD orders | `orders.paymentMethod`, `orderStatus`, `total`, `refundedAmount` |
| Refunds | Sum of `orders.refundedAmount` for recognized orders. `refund_records` is its audit detail and is not summed again | `orders.refundedAmount`; `refund_records` |
| Gross profit | Recognized item revenue after proportional allocation of order discount/refund, less snapshot cost × quantity; reported only when every recognized item has a cost snapshot | `order_items.lineTotal`, `orders.discount`, `orders.refundedAmount`, `order_items.unitCostSnapshot` |
| Estimated gross profit | Same item revenue less snapshot cost, then current variant/product cost where historical snapshot is absent; null if any item has no known positive cost | `product_variants.costPerItem`, `products.costPerItem` |
| Estimated net profit | Estimated gross profit minus manually recorded expenses; still an estimate because completeness is not attested | Estimated gross profit, `business_expenses.amount` |
| Actual net profit | Not reported. The system has no expense-period completeness attestation, so recorded expenses cannot be represented as all expenses | Not currently available |
| AOV | Recognized net revenue divided by distinct recognized orders | `orders` |
| New customers | Customers whose first recognized order falls in the selected range | Order-linked user ID, else normalized order email |
| Returning customers | Customers with a recognized purchase in range and at least one recognized purchase before the range | `orders` |
| Customer lifetime value | Lifetime recognized order totals less recorded refunds, divided by unique customers with recognized orders | `orders` |
| Cart conversion | Distinct carts created in the selected period that have an item-add and later convert to a recognized order, divided by created carts with an item-add | `shopping_carts`, `cart_activities`, `orders` |
| Abandoned carts | Distinct carts whose current state is `ABANDONED` under the configured inactivity threshold | `shopping_carts.status`, `cart_analytics_settings` |

Customer identity deduplicates by MySQL user ID when a verified account is linked; otherwise it uses lower-cased order email. Cart analytics continues using the existing cart-specific identity and aggregation implementation.

## Stored data additions

- `order_items.unitCostSnapshot` is nullable for legacy sales because current product cost cannot prove historical cost. New checkouts snapshot a positive variant cost, falling back to positive product cost. Zero/unset cost remains unknown.
- `product_variants.costPerItem` supports future variant-specific costs without changing existing product costs.
- `inventory_movements` records checkout deductions, cancellation releases, and admin stock changes in the same database transaction as the stock update. Each checkout/cancel movement has a unique event key.
- `expense_categories` and `business_expenses` store actual manually entered costs. Seeded category labels are taxonomy only, not fabricated expense records.
- `refund_records` is backfilled from existing non-zero `orders.refundedAmount` as a legacy aggregate entry. New admin-entered refund increments create an audit row. This records the admin's accounting action; it does not assert that a payment provider completed settlement.
- `order_returns` and `order_return_items` provide structured return data for later return workflows. No return records are fabricated.
- `marketing_attributions` stores first-touch UTM fields on an order when present. UTM values are retained in browser session storage until checkout; referrers are reduced to their origin and landing pages store only the path.
- `cart_activities` gains product view, cart view, shipping information, and payment selection event types. Existing events and cart APIs remain in place.

## Protected endpoints

All routes below require the existing Firebase-verified session, MySQL `ADMIN` role, and `view_analytics` unless specified otherwise:

- `GET /api/admin/analytics/sales`
- `GET /api/admin/analytics/sales/orders?from=YYYY-MM-DD&to=YYYY-MM-DD&page=1&pageSize=25&status=DELIVERED&paymentMethod=COD&sort=newest`
- `GET /api/admin/analytics/customers?page=1&pageSize=25&sort=spent`
- `GET /api/admin/analytics/products?page=1&pageSize=25&sort=revenue`
- `GET /api/admin/analytics/profit`
- `GET /api/admin/analytics/cart-funnel`
- `GET /api/admin/analytics/cart?from=YYYY-MM-DD&to=YYYY-MM-DD&view=overview`
- `GET /api/admin/expenses/categories`
- `GET /api/admin/expenses?from=YYYY-MM-DD&to=YYYY-MM-DD&page=1&pageSize=25&categoryId=...`

Expense creation, editing, deletion, and category creation require `manage_settings`; all mutations write an audit log:

- `POST /api/admin/expenses/categories`
- `PUT /api/admin/expenses/categories/:id`
- `POST /api/admin/expenses`
- `PUT /api/admin/expenses/:id`
- `DELETE /api/admin/expenses/:id`

The cart-funnel API summarizes event stages. `/api/admin/analytics/cart` is a Dhaka-date wrapper around the existing cart analytics repository method, so it does not duplicate its cart/customer calculations. The older `/api/admin/cart-analytics` route remains available for the existing dashboard.

## Applying the production migration

The migration `20261215120000_core_bi_foundation` is additive and does not drop or overwrite existing business tables. It adds tables and nullable columns, extends the cart activity enum, and backfills refund audit rows from existing `orders.refundedAmount` values.

Before applying it to production:

1. In Hostinger hPanel, take a MySQL backup and verify it is listed as complete.
2. Confirm the Node.js app's `DATABASE_URL` points to the intended Thingly production database (use `127.0.0.1:3306` from the deployed app).
3. Deploy the commit using the existing `build:hostinger-migrate` build command. It builds first, then runs `prisma migrate deploy`; do not run `prisma migrate reset`, `db push`, or seed production as part of this migration.
4. Confirm Hostinger logs show this migration applied and `/api/health` reports the database ready.
5. Keep the backup through the next successful storefront and checkout verification.

Prisma migration history makes deployment idempotent. The category inserts are part of the one-time migration; reruns are prevented by Prisma's migration table. The migration does not infer historical unit costs, inventory movements, marketing attribution, or return reasons.
