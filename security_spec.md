# Thingly Firestore Security Specification (Phase 0)

## 1. Data Invariants
- Every document ID path variable must match `^[a-zA-Z0-9_-]+$` and be <= 128 chars (`isValidId`).
- Only verified authenticated users (`request.auth != null && request.auth.token.email_verified == true`) can write user-owned or admin-owned documents.
- Users cannot self-assign `role: "ADMIN"` during profile creation or update; admin privileges require an `/admins/{uid}` document or the verified runtime owner email (`rashidfahim33@gmail.com`).
- Public catalog `list` on `/products` enforces `resource.data.status == 'active' || isAdmin()`, preventing draft product leakage.
- Reviews require an existing parent product (`exists(/databases/$(database)/documents/products/$(incoming().productId))`), `userId == request.auth.uid`, and initial `status == 'pending'`.
- Orders require `userId == request.auth.uid` and initial `fulfillmentStatus == 'PENDING'`; only admins may update fulfillment or refund states.
- User PII (`/users/{userId}`, `/users/{userId}/addresses/{addressId}`) is strictly isolated to `isOwner(userId)` or `isAdmin()`.

## 2. Dirty Dozen Attack Vectors (Expected: PERMISSION_DENIED)
1. Unauthenticated write to `/products/p1`
2. Non-admin customer updating `/products/p1` price
3. Unauthenticated `list` of `/products` without active filter returning draft products
4. User creating `/users/{uid}` with `role: "ADMIN"`
5. User updating own `/users/{uid}` to escalate `role` to `"ADMIN"`
6. User A reading User B's `/users/{userB}/addresses/{addrId}`
7. User creating `/reviews/r1` with `status: "approved"` directly or spoofed `userId`
8. User creating `/reviews/r1` referencing a nonexistent `productId`
9. User creating `/orders/o1` with `fulfillmentStatus: "SHIPPED"` or `paymentStatus: "PAID"` spoofed? (Wait: COD vs Stripe) — specifically spoofing `fulfillmentStatus: "DELIVERED"`
10. Non-admin updating `/orders/o1` `fulfillmentStatus` or `refundedAmount`
11. Unauthenticated `list` on `/coupons` to scrape all promo codes
12. Injection of shadow field (`isVerified: true`) or 1.5KB junk document ID
