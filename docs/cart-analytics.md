# Cart analytics

## Admin access

Open `/admin/cart-analytics` while signed in as an administrator with the `view_analytics` permission. The page refreshes every 30 seconds. The inactivity threshold defaults to 60 minutes and can be changed by an administrator with `manage_settings` permission.

The dashboard supports today, yesterday, 7, 30, and 90 day ranges, plus a custom range. Carts, customers, and product rankings are paginated. CSV exports are available for carts and customers and are capped at 10,000 rows per export.

## Data model and privacy

Cart data is stored in the existing Hostinger MySQL database using Prisma:

- `shopping_carts` stores the account or guest session, status, contact details supplied at checkout, timestamps, and converted order link.
- `cart_lines` stores current quantities and product/variant snapshots.
- `cart_activities` is the append-only event history for add, quantity change, remove, checkout, and order conversion actions. `eventKey` is unique so retries do not double count.
- `cart_analytics_settings` stores the abandonment threshold.

Guest identity uses a random 256-bit token in an `HttpOnly`, `Secure` (production), `SameSite=Lax` cookie. MySQL stores only the token's SHA-256 hash. When a guest signs in, the current session is associated with that MySQL user. Switching accounts or using a converted cart rotates the cookie and starts a new session. Cart data is returned only by admin routes protected with `view_analytics`; there is no customer-facing cart analytics endpoint.

Guest name, email, and phone are unavailable until the shopper enters them at checkout. The dashboard labels an unidentified guest by session rather than guessing their identity.

## Analytics definitions

- **Add-to-cart events** counts successful add actions, deduplicated by event key.
- **Products added** sums the quantities in those actions. Changing/removing a line does not rewrite this history.
- **Active/abandoned quantity** reads current line quantities, split by cart status.
- **Paid purchases** counts non-cancelled orders whose payment is paid, partially refunded, or refunded; purchased units are shown separately.
- **Potential revenue** uses price snapshots from active and abandoned cart lines.
- **Abandoned** means an active cart with items has had no cart activity for the configured threshold. Visiting the storefront alone does not count as a cart event. Returning cart activity restores the active status.
- **Cart conversion** tracks carts linked to an order; product purchase conversion uses paid order lines.

## Database migration and deployment

The schema change is versioned at `prisma/migrations/20261215000000_add_cart_analytics/migration.sql`. Hostinger builds should use the `build:hostinger-migrate` script; it builds the app and then runs `prisma migrate deploy` before publishing. It uses the existing Hostinger `DATABASE_URL`; no new database or secret is required.

For a local or staging database, set `DATABASE_URL` for that database and run:

```sh
npm run prisma:validate
npm run prisma:migrate:deploy
npm run build
```

Never point a local migration command at production unless you intend to apply the committed migrations there. Take the normal Hostinger database backup before applying production schema changes.
