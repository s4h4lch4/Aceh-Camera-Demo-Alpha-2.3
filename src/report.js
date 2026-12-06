import { DAY, wib, amount, paid, status } from './domain.js';

export const periods = { today: 'Hari Ini', week: 'Minggu Ini', month: 'Bulan Ini', all: 'Semua' };
export const dayLabel = iso => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

export function report(orders, period, now = Date.now(), items = []) {
  const end = wib(now).slice(0, 10);
  const sundayIndex = new Date(`${end}T00:00:00Z`).getUTCDay();
  const start = { today: end, week: wib(now - ((sundayIndex + 6) % 7) * DAY).slice(0, 10), month: `${end.slice(0, 7)}-01`, all: '' }[period];
  const rows = orders.filter(o => o.created.slice(0, 10) >= start && o.created.slice(0, 10) <= end);
  const valid = rows.filter(o => !o.cancelled);
  const payments = orders.flatMap(o => o.payments.map(p => ({ ...p, day: (p.at || o.created).slice(0, 10) })));
  const incoming = payments.filter(p => p.kind !== 'Refund' && p.day >= start && p.day <= end);
  const inflow = incoming.reduce((sum, p) => sum + p.amount, 0);
  const refunds = payments.filter(p => p.kind === 'Refund' && p.day >= start && p.day <= end).reduce((sum, p) => sum + p.amount, 0);
  const methods = ['Tunai', 'Transfer', 'QRIS'].map(m => [m, incoming.filter(p => p.method === m).reduce((n, p) => n + p.amount, 0)]);
  const trend = Array.from({ length: 7 }, (_, i) => {
    const d = wib(now - (6 - i) * DAY).slice(0, 10);
    return [d, payments.filter(p => p.kind !== 'Refund' && p.day === d).reduce((n, p) => n + p.amount, 0)];
  });
  return {
    rows,
    turnover: valid.reduce((n, o) => n + amount(o, items, now), 0),
    inflow,
    refunds,
    due: valid.reduce((n, o) => n + Math.max(0, amount(o, items, now) - paid(o)), 0),
    active: valid.filter(o => status(o) !== 'Selesai').length,
    methods,
    trend,
  };
}
