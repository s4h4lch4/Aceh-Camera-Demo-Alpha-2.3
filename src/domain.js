export const DAY = 86400000, HOUR = 3600000;
export const MAX_RESCHEDULES = 1;
export const LATE_HOURLY_RATE = 10000;
export const LATE_HOURLY_LIMIT = 3;

export const time = n => Date.parse(`${n}:00+07:00`);
export const wib = n => new Date(n + 7 * HOUR).toISOString().slice(0, 16);
export const rupiah = n => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n || 0);
export const outstanding = l => l.qty - (l.returns || []).reduce((n, r) => n + r.qty, 0);
export const tag = l => l.status === 'rented' && !outstanding(l) ? 'returned' : l.status;
export const deposit = o => o.payments.filter(p => p.kind === 'DP').reduce((n, p) => n + p.amount, 0);
export const paid = o => o.payments.reduce((n, p) => n + (p.kind === 'Refund' ? -1 : 1) * p.amount, 0);
export const canReschedule = o => (o?.reschedules || 0) < MAX_RESCHEDULES;

export function lateHours(end, at = Date.now()) {
  const due = time(end);
  return Number.isFinite(due) && at > due ? Math.ceil((at - due) / HOUR) : 0;
}

export function unitLateFee(hours, rate6 = 0) {
  if (!hours || hours <= 0) return 0;
  return hours <= LATE_HOURLY_LIMIT ? hours * LATE_HOURLY_RATE : Math.max(0, Number(rate6) || 0);
}

export function lineRate6(line, items = []) {
  if (Number.isFinite(line.rate6) && line.rate6 >= 0) return line.rate6;
  const found = Array.isArray(items) ? items.find(a => a.id === line.item) : items?.get?.(line.item);
  return found?.rates?.[6] ?? 0;
}

export function lineLateFee(line, items = [], now = Date.now()) {
  if (line.status !== 'rented') return { hours: 0, fee: 0, activeHours: 0, activeFee: 0, returnedFee: 0 };
  const rate6 = lineRate6(line, items);
  let returnedFee = 0, maxReturnedHours = 0;
  for (const r of line.returns || []) {
    const h = Number.isInteger(r.lateHours) ? r.lateHours : lateHours(line.end, time(r.at));
    const f = Number.isInteger(r.lateFee) ? r.lateFee : unitLateFee(h, rate6) * r.qty;
    returnedFee += f;
    maxReturnedHours = Math.max(maxReturnedHours, h);
  }
  const rem = outstanding(line);
  const activeHours = rem > 0 ? lateHours(line.end, now) : 0;
  const activeFee = rem > 0 ? unitLateFee(activeHours, rate6) * rem : 0;
  return {
    hours: rem > 0 ? activeHours : maxReturnedHours,
    fee: returnedFee + activeFee,
    activeHours,
    activeFee,
    returnedFee,
  };
}

export function orderLateFee(order, items = [], now = Date.now()) {
  if (order.cancelled) return 0;
  return order.lines.reduce((sum, l) => sum + lineLateFee(l, items, now).fee, 0);
}

export const amount = (o, items = [], now = Date.now()) => Math.max(
  0,
  o.lines.reduce((n, l) => n + l.qty * l.price, 0) - (o.discount || 0) + (o.fee || 0) + orderLateFee(o, items, now),
);

export const status = o => o.cancelled
  ? 'Batal'
  : o.lines.every(l => tag(l) === 'returned')
    ? 'Selesai'
    : o.lines.some(l => outstanding(l) < l.qty)
      ? 'Kembali sebagian'
      : o.lines.some(l => l.status === 'rented')
        ? 'Disewa'
        : 'Booking';

export function payStatus(o, items = [], now = Date.now()) {
  const total = amount(o, items, now), p = paid(o);
  if (p >= total) return 'Lunas';
  if (p > 0) return deposit(o) > 0 ? 'DP' : 'Sebagian';
  return 'Belum bayar';
}

export function scheduleChanged(oldLines = [], nextLines = []) {
  const byId = new Map(oldLines.map(l => [l.id, l]));
  const existingSlots = new Set(oldLines.map(l => `${l.start}|${l.end}`));
  return nextLines.some(l => {
    const prev = byId.get(l.id);
    if (prev) return prev.start !== l.start || prev.end !== l.end;
    return !existingSlots.has(`${l.start}|${l.end}`);
  });
}

export function suggested(start, pack) {
  const hh = start.slice(11), t = time(start);
  if (!Number.isFinite(t) || pack === 'custom') return '';
  if (pack === '12' && hh >= '16:30' && hh <= '18:30') return `${wib(t + DAY).slice(0, 10)}T10:00`;
  if (pack === '12' && hh >= '20:30' && hh <= '21:30') return `${wib(t + DAY).slice(0, 10)}T18:00`;
  return wib(t + Number(pack) * HOUR);
}

export function openHours(s) {
  const t = time(s), h = s.slice(11), day = new Date(`${s.slice(0, 10)}T00:00:00Z`).getUTCDay();
  return Number.isFinite(t) && [[day === 0 || day === 6 ? '08:00' : '09:00', '12:30'], ['13:30', '18:30'], ['19:30', '22:00']].some(([a, b]) => h >= a && h <= b);
}

export function available(state, item, start, end, { exclude, extra = [], buffer = state.buffer, now = Date.now(), bypass = false } = {}) {
  const a = time(start), b = time(end), events = [], gap = bypass ? 0 : buffer * 60000;
  const add = (lo, hi, qty) => {
    if (qty > 0 && lo < b + gap && hi + gap > a) {
      events.push([Math.max(a, lo), qty], [Math.min(b + gap, hi + gap), -qty]);
    }
  };
  for (const o of state.orders) {
    if (o.cancelled || o.id === exclude) continue;
    for (const l of o.lines) {
      if (l.item !== item.id) continue;
      const due = time(l.end);
      if (l.status === 'booking' || l.status === 'rented') {
        // Keep overdue rented units blocked until returned so late gear is never double-booked.
        add(time(l.start), l.status === 'rented' && due < now ? Infinity : due, outstanding(l));
        for (const r of l.returns || []) if (r.condition === 'Normal') add(time(l.start), time(r.at), r.qty);
      }
    }
  }
  for (const l of extra) {
    if (l.item !== item.id) continue;
    const due = time(l.end);
    add(time(l.start), l.status === 'rented' && due < now ? Infinity : due, outstanding(l));
    for (const r of l.returns || []) if (r.condition === 'Normal') add(time(l.start), time(r.at), r.qty);
  }
  let peak = 0, n = 0;
  for (const [, delta] of events.sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
    n += delta;
    peak = Math.max(peak, n);
  }
  return Math.max(0, item.total - item.damaged - peak);
}

export function validateLines(state, lines, opts = {}) {
  const extra = [];
  for (const l of lines) {
    const item = state.items.find(a => a.id === l.item);
    if (!item || !Number.isInteger(l.qty) || l.qty < 1 || !Number.isInteger(l.price) || l.price < 0) return 'Pilih alat, jumlah, dan harga yang valid.';
    if (!Number.isFinite(time(l.start)) || !(time(l.end) > time(l.start))) return 'Jadwal kembali harus setelah jadwal ambil.';
    const sisa = available(state, item, l.start, l.end, { ...opts, extra });
    if (outstanding(l) > sisa) return `${item.name}: tersedia ${sisa} unit pada jadwal ini.`;
    extra.push(l);
  }
  return '';
}

export function addReturn(item, line, r) {
  if (line.status !== 'rented' || !Number.isInteger(r.qty) || r.qty < 1 || r.qty > outstanding(line)) {
    return 'Jumlah retur melebihi unit yang masih dibawa atau bukan angka yang valid.';
  }
  if (r.condition === 'Rusak' && !r.note.trim()) return 'Isi catatan kondisi unit rusak.';
  const hours = lateHours(line.end, time(r.at));
  const rate6 = lineRate6(line, item ? [item] : []);
  (line.returns ||= []).push({ ...r, lateHours: hours, lateFee: unitLateFee(hours, rate6) * r.qty });
  if (r.condition === 'Rusak') item.damaged += r.qty;
  return '';
}

export function recordRefund(order, value, method) {
  if (!Number.isInteger(value) || value < 0 || value > paid(order)) return 'Refund tidak boleh melebihi saldo yang telah dibayar.';
  if (value) order.payments.push({ kind: 'Refund', amount: value, method, at: wib(Date.now()) });
  return '';
}
