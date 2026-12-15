import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonRange, reportRange, salesBuckets } from './business-report-dates.ts';

test('report presets change at Dhaka midnight and handle leap months', () => {
  const midnight = new Date('2024-02-29T18:00:00.000Z');
  assert.deepEqual(reportRange('today', midnight), { from: '2024-03-01', to: '2024-03-01' });
  assert.deepEqual(reportRange('previousMonth', midnight), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(reportRange('7d', midnight), { from: '2024-02-24', to: '2024-03-01' });
});

test('comparison dates are adjacent, equivalent, and reject invalid input', () => {
  assert.deepEqual(comparisonRange({ from: '2024-02-28', to: '2024-03-01' }), { from: '2024-02-25', to: '2024-02-27' });
  assert.equal(comparisonRange({ from: '2025-02-29', to: '2025-03-01' }), null);
  assert.equal(comparisonRange({ from: '2025-01-01', to: '2026-01-03' }), null);
});

test('weekly and monthly sales buckets preserve order and revenue totals', () => {
  const rows = [{ date: '2024-03-03', orders: 2, netRevenue: 190 }, { date: '2024-03-04', orders: 3, netRevenue: 310 }];
  assert.deepEqual(salesBuckets(rows, 'weekly').map((row) => row.date), ['2024-02-26', '2024-03-04']);
  assert.deepEqual(salesBuckets(rows, 'monthly'), [{ date: '2024-03', orders: 5, netRevenue: 500 }]);
});
