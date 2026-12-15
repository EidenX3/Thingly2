import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateCartConversionRate,
  calculateOrderRevenue,
  makeAnalyticsDateRange,
  percentChange,
  uniqueCustomerKey,
} from '../../server/business-analytics.ts';
import { hasAdminPermission } from '../../server/auth.ts';

test('Asia/Dhaka analytics ranges use inclusive local calendar dates and exclusive next-day end', () => {
  const range = makeAnalyticsDateRange({ from: '2025-01-01', to: '2025-01-01' });
  assert.equal(range.start.toISOString(), '2024-12-31T18:00:00.000Z');
  assert.equal(range.endExclusive.toISOString(), '2025-01-01T18:00:00.000Z');
  assert.equal(range.previousStart.toISOString(), '2024-12-30T18:00:00.000Z');
  assert.equal(range.previousEndExclusive.toISOString(), range.start.toISOString());
});

test('Asia/Dhaka default date is determined from the local business date', () => {
  const range = makeAnalyticsDateRange({ now: new Date('2024-12-31T20:00:00.000Z') });
  assert.equal(range.toDate, '2025-01-01');
  assert.throws(() => makeAnalyticsDateRange({ from: '2025-02-30', to: '2025-03-01' }), /valid calendar day/);
  assert.throws(() => makeAnalyticsDateRange({ from: '2024-01-01', to: '2025-01-01' }), /cannot exceed 366 days/);
});

test('recognized revenue formula keeps refunds and order value separate', () => {
  assert.deepEqual(calculateOrderRevenue({ subtotal: 1200, total: 1400, refundedAmount: 200, orderCount: 2 }), {
    grossRevenue: 1200,
    netRevenue: 1200,
    averageOrderValue: 600,
  });
  assert.deepEqual(calculateOrderRevenue({ subtotal: 0, total: 0, refundedAmount: 0, orderCount: 0 }), {
    grossRevenue: 0,
    netRevenue: 0,
    averageOrderValue: 0,
  });
});

test('comparison percentages are finite and explicit when the previous period is zero', () => {
  assert.equal(percentChange(120, 100), 20);
  assert.equal(percentChange(80, 100), -20);
  assert.equal(percentChange(0, 0), 0);
  assert.equal(percentChange(5, 0), null);
});

test('customer identities use one stable key and normalize guest email', () => {
  assert.equal(uniqueCustomerKey({ userId: 'user-1', email: 'person@example.com' }), 'u:user-1');
  assert.equal(uniqueCustomerKey({ email: ' Person@Example.com ' }), 'e:person@example.com');
  assert.equal(uniqueCustomerKey({}), null);
});

test('cart conversion uses distinct cart counts and cannot exceed one hundred percent', () => {
  assert.equal(calculateCartConversionRate(3, 1), 33.3);
  assert.equal(calculateCartConversionRate(3, 5), 100);
  assert.equal(calculateCartConversionRate(0, 0), 0);
});

test('admin analytics permission helper denies non-admins and missing grants', () => {
  assert.equal(hasAdminPermission(undefined, 'view_analytics'), false);
  assert.equal(hasAdminPermission({ role: 'CUSTOMER', permissions: ['view_analytics'] }, 'view_analytics'), false);
  assert.equal(hasAdminPermission({ role: 'ADMIN', permissions: [] }, 'view_analytics'), false);
  assert.equal(hasAdminPermission({ role: 'ADMIN', permissions: ['view_analytics'] }, 'view_analytics'), true);
});
