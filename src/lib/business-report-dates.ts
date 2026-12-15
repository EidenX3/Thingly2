const day = 86_400_000;
export type ReportRange = { from: string; to: string };
export const periods = {
  today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days',
  month: 'This month', previousMonth: 'Previous month', year: 'This year', custom: 'Custom range',
};
export type Period = keyof typeof periods;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const shift = (date: string, days: number) => iso(new Date(Date.parse(date) + day * days));

export function reportRange(period: Exclude<Period, 'custom'>, now = new Date()): ReportRange {
  const today = iso(new Date(now.getTime() + day / 4));
  if (period === 'yesterday') return { from: shift(today, -1), to: shift(today, -1) };
  if (period === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (period === 'previousMonth') {
    const to = shift(`${today.slice(0, 7)}-01`, -1);
    return { from: `${to.slice(0, 7)}-01`, to };
  }
  if (period === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: shift(today, period === 'today' ? 0 : 1 - Number(period.slice(0, -1))), to: today };
}

export function comparisonRange({ from, to }: ReportRange): ReportRange | null {
  const valid = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && iso(new Date(date)) === date;
  if (!valid(from) || !valid(to)) return null;
  const days = (Date.parse(to) - Date.parse(from)) / day + 1;
  return days >= 1 && days <= 366 ? { from: shift(from, -days), to: shift(from, -1) } : null;
}

export function salesBuckets<T extends { date: string; orders: number; netRevenue: number }>(rows: T[], interval: 'daily' | 'weekly' | 'monthly' | 'yearly') {
  const buckets = new Map<string, { date: string; orders: number; netRevenue: number }>();
  for (const row of rows) {
    const weekday = new Date(row.date).getUTCDay();
    const date = interval === 'yearly' ? row.date.slice(0, 4) : interval === 'monthly' ? row.date.slice(0, 7) : interval === 'weekly' ? shift(row.date, -((weekday + 6) % 7)) : row.date;
    const bucket = buckets.get(date) ?? { date, orders: 0, netRevenue: 0 };
    bucket.orders += row.orders;
    bucket.netRevenue += row.netRevenue;
    buckets.set(date, bucket);
  }
  return [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date));
}
