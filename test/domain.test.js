import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOUR, addReturn, amount, available, canReschedule, lateHours,
  lineLateFee, orderLateFee, payStatus, scheduleChanged, time, unitLateFee,
} from '../src/domain.js';

const item = { id: 'cam1', name: 'Sony FX30 (I)', total: 1, damaged: 0, rates: { 6: 180000, 12: 240000, 24: 300000 } };

test('computes automatic late fees: Rp10.000/hour/unit up to 3h, then 6-hour rate per unit', () => {
  const due = '2026-12-05T15:00';
  const dueMs = time(due);
  assert.equal(lateHours(due, dueMs), 0);
  assert.equal(lateHours(due, dueMs + 1), 1);
  assert.equal(unitLateFee(1, 180000), 10000);
  assert.equal(unitLateFee(3, 180000), 30000);
  assert.equal(unitLateFee(4, 180000), 180000);

  const line = { id: 'l1', item: 'cam1', qty: 2, price: 180000, rate6: 180000, status: 'rented', start: '2026-12-05T09:00', end: due, returns: [] };
  assert.equal(lineLateFee(line, [item], dueMs + 2 * HOUR).fee, 40000);
  assert.equal(lineLateFee(line, [item], dueMs + 4 * HOUR).fee, 360000);
});

test('freezes return-time late fee per returned unit while remaining units keep accruing', () => {
  const catalogItem = { id: 'hdmi', name: 'Kabel HDMI', total: 3, damaged: 0, rates: { 6: 50000 } };
  const line = { id: 'l2', item: 'hdmi', qty: 3, price: 50000, rate6: 50000, status: 'rented', start: '2026-12-05T09:00', end: '2026-12-05T15:00', returns: [] };
  const err = addReturn(catalogItem, line, { qty: 1, condition: 'Normal', note: '', at: '2026-12-05T16:30' });
  assert.equal(err, '');
  assert.equal(line.returns[0].lateHours, 2);
  assert.equal(line.returns[0].lateFee, 20000);

  const later = time('2026-12-05T20:00');
  const calc = lineLateFee(line, [catalogItem], later);
  assert.equal(calc.returnedFee, 20000);
  assert.equal(calc.activeFee, 100000);
  assert.equal(calc.fee, 120000);

  const order = { cancelled: false, lines: [line], discount: 0, fee: 0, payments: [{ kind: 'DP', amount: 50000 }] };
  assert.equal(orderLateFee(order, [catalogItem], later), 120000);
  assert.equal(amount(order, [catalogItem], later), 270000);
  assert.equal(payStatus(order, [catalogItem], later), 'DP');
});

test('enforces single reschedule cap and distinguishes schedule change from item swap', () => {
  const oldLines = [{ id: 'l1', item: 'a1', start: '2026-12-06T09:00', end: '2026-12-06T15:00' }];
  assert.equal(scheduleChanged(oldLines, [{ id: 'l1', item: 'a2', start: '2026-12-06T09:00', end: '2026-12-06T15:00' }]), false);
  assert.equal(scheduleChanged(oldLines, [{ id: 'l1', item: 'a1', start: '2026-12-07T09:00', end: '2026-12-07T15:00' }]), true);
  assert.equal(scheduleChanged(oldLines, [{ id: 'new-id', item: 'a1', start: '2026-12-07T09:00', end: '2026-12-07T15:00' }]), true);
  assert.equal(canReschedule({ reschedules: 0 }), true);
  assert.equal(canReschedule({ reschedules: 1 }), false);
});

test('allows renting before a future booking and releases stock immediately on cancellation', () => {
  const booking = {
    id: 'o1', cancelled: false,
    lines: [{ id: 'l1', item: 'cam1', qty: 1, status: 'booking', start: '2026-12-10T09:00', end: '2026-12-10T15:00', returns: [] }],
  };
  const state = { items: [item], orders: [booking], buffer: 30 };
  assert.equal(available(state, item, '2026-12-06T09:00', '2026-12-06T15:00'), 1);
  assert.equal(available(state, item, '2026-12-10T10:00', '2026-12-10T14:00'), 0);
  booking.cancelled = true;
  assert.equal(available(state, item, '2026-12-10T10:00', '2026-12-10T14:00'), 1);
});
