# Thingly security model

Firebase verifies identity. MySQL owns roles, account state, and resource permissions. Verified email can link a legacy customer with no Firebase UID. An existing Firebase UID remains the owner of its account. Administrators are provisioned through the admin CLI.

- Signed-in account order routes match the account ID, or verified email for an unlinked guest order. Guest phone tracking with a shared demo code is restricted to development.
- Personal and business-detail endpoints enforce SQL roles, permissions, and ownership. Customers, sales order details, and cart data have distinct permissions. Authentication and private exports suppress shared caching.
- Checkout, verification, cancellation and refunds run through application services. Financial changes require payment verification permission. Confirm manual provider settlement before recording a refund.
- Export jobs and stored Analyst conversations are owner-scoped. Export downloads recheck permissions. The Analyst runs approved read-only tools with bounded provider calls. Keep provider keys and service credentials in private environment configuration.

See the [Phase 6 security findings and release checks](docs/phase-6-production-readiness.md) and the [Hostinger operations guide](HOSTINGER_DEPLOYMENT.md).
