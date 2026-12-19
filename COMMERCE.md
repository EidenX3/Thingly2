# Thingly commerce interfaces

Public product data comes from MySQL. Only active products under active categories are eligible. Public reads share a 15-second process cache. The JSONL feed also permits 15 seconds of HTTP caching. Checkout always checks inventory and prices again.

## UCP catalog

Discovery is [the business profile](https://thingly.store/.well-known/ucp). This is a public REST subset of UCP 2026-08-25. Prices use BDT minor units. No agent profile URL is fetched. There is no account linking, remote negotiation, payment handler or UCP checkout.

- POST `/ucp/catalog/search` with `{"query":"lamp","pagination":{"limit":10}}`. Pass the returned cursor in pagination for subsequent pages. Optional filters include categories and price min/max in minor units.
- POST `/ucp/catalog/lookup` with `{"ids":["<product or variant ID>"]}`. Up to 50 identifiers per request.
- POST `/ucp/catalog/product` with `{"id":"<product or variant ID>"}` for product detail.

## ACP cart handoff

See [discovery](https://thingly.store/.well-known/acp.json) and [requests](https://thingly.store/acp/guide). Read-only feed metadata and products are under `/acp/feeds/bd` and `/acp/feeds/bd/products`. Only anonymous carts are supported. Never send customer details, Firebase credentials, addresses or payment information. Keep the bearer private. Share only the review URL with the shopper.

One cart per session, 20 distinct items and 20 units per line maximum. Replay the latest mutation with its original key and body. Older used keys are rejected. Changes invalidate previous review URLs. Carts expire after ten minutes, on restart or on deployment. Session state is process-local and requires a single instance. Multiple instances would need a shared store or sticky routing before enabling this feature. No inventory is held. The customer must review and explicitly add items, then finish the usual website checkout. No payment or order API is exposed through ACP.

## ChatGPT product discovery

[Hosted JSON Lines feed](https://thingly.store/feeds/chatgpt.jsonl) is generated on request. No daily task or manual regeneration is required. Each variant uses a stable ID derived from the product and variant identities. Keep those IDs stable. Prices use BDT major units. The existing store brand is Thingly. Verify brand attribution and replace illustrations with accurate product photos before merchant submission. Items without a supported public HTTPS image are omitted.

This endpoint does not enroll the business or push data to OpenAI. Confirm support for Bangladesh and BDT in [OpenAI's feed spec](https://developers.openai.com/commerce/specs/feed) and the merchant portal before submitting. Standard US uploads must not be used for this store. When supported, verify the business, supply the HTTPS URL, select the actual market and currency, and review feed diagnostics.

## Verification

Run npm test with THINGLY_TEST_DATABASE_URL pointing only at a disposable MySQL database ending in _test with the current schema and expense category fixtures. Run npm run build. No new migration or DNS record is required. To roll back, redeploy the previous application build. Temporary agent carts will expire.
