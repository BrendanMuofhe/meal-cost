// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../calc.js';
const P = [['b', 'Bread', 2000, 18], ['h', 'Ham', 3600, 14], ['c', 'Cheese', 9000, 50]].map(([id, name, priceCents, packUnits]) => ({ id, name, priceCents, packUnits, unit: 'slices' }));
const items = [C.snapshot(P[0], 4), C.snapshot(P[1], 4), C.snapshot(P[2], 2)];
const take = (id, date, total) => ({ id, kind: 'takeaway', date, name: 'KFC', total, items: [], mealType: '', place: '' });
test('sandwich example', () => {
  assert.deepEqual(items.map((i) => C.money(i.cost)), ['R4.44', 'R10.29', 'R3.60']);
  assert.equal(C.money(C.sumItems(items)), 'R18.33');
});
test('numbers', () => {
  for (const [s, v] of [['20', 2000], ['20,5', 2050], ['R 1 234,50', 123450], ['1,234.50', 123450], ['0.29', 29], ['0', 0]]) assert.equal(C.parseCents(s), v, s);
  for (const s of ['', 'abc', '-5', '1e5', '1,500', '1.2.3', '1.555', '1.234,50']) assert.ok(Number.isNaN(C.parseCents(s)), s);
  assert.equal(C.parseQty('0,125'), 0.125); assert.ok(Number.isNaN(C.parseQty('0')));
  assert.equal(C.money(123456789), 'R1 234 567.89');
});
test('dates', () => {
  assert.ok(C.isDate('2028-02-29')); assert.ok(!C.isDate('2026-02-29')); assert.ok(!C.isDate('2026-11-31'));
  assert.equal(C.shiftMonth('2026-12', 1), '2027-01'); assert.equal(C.shiftMonth('2026-01', -1), '2025-12');
  assert.equal(C.firstWeekday('2026-11'), 6);
});
test('summary: unfinished month compares the same days', () => {
  const e = [{ id: 'm', kind: 'meal', date: '2026-11-02', name: 'S', items, total: 1833 }, take('a', '2026-11-03', 8167), take('b', '2026-10-05', 5000), take('c', '2026-10-25', 9000)];
  const s = C.summarise(e, '2026-11', '2026-11-10');
  assert.deepEqual([s.total, s.home, s.takeaway, s.average, s.prevCompare, s.prevTotal, s.diff, s.pct], [10000, 1833, 8167, 1000, 5000, 14000, 5000, 100]);
  assert.deepEqual(s.top.map((g) => g.name), ['KFC', 'Ham', 'Bread', 'Cheese']);
  const full = C.summarise(e, '2026-11', '2026-12-01');
  assert.deepEqual([full.average, full.diff], [333, -4000]);
});
test('favourite uses current prices and reports deleted products', () => {
  const f = { kind: 'meal', items: [{ productId: 'b', name: 'Bread', qty: 18 }, { productId: 'x', name: 'Jam', qty: 1 }] };
  const r = C.resolveFavourite(f, P); assert.equal(r.total, 2000); assert.deepEqual(r.missing, ['Jam']);
});
test('backup round trip, rejects bad data', () => {
  const s = { ...C.emptyState(), products: P, entries: [{ id: 'm', kind: 'meal', date: '2026-11-02', name: 'S', mealType: '', place: '', items, total: 1833 }, take('t', '2026-11-03', 5)] };
  assert.deepEqual(C.validateState(JSON.parse(JSON.stringify(s))), s);
  for (const bad of [null, {}, [], { ...s, entries: [take('t', '2026-02-30', 5)] }, { ...s, entries: [take('t', '2026-02-03', -5)] }, { ...s, products: [P[0], P[0]] }, { ...s, products: [null] }])
    assert.throws(() => C.validateState(bad));
});
