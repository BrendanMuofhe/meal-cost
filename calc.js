// Pure logic: money, dates, summaries, backup validation. No DOM or storage here.
// All money is stored as whole cents so totals always add up exactly.

export const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
export const emptyState = () => ({
  version: 1, products: [], entries: [], favourites: [],
  settings: { lowMax: 6000, highMin: 15000, lastBackup: null },
});

// Accepts "20", "20.50", "20,50", "R 1 234,50". Returns NaN if unclear.
export function parseNumber(text) {
  let s = String(text ?? '').trim().replace(/^R/i, '').replace(/\s/g, '');
  if (/^[1-9]\d{0,2},\d{3}$/.test(s)) return NaN; // 1,500: could be 1500 or 1.5
  if (s.includes(',') && s.includes('.')) {
    if (!/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) return NaN;
    s = s.replace(/,/g, '');
  } else s = s.replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(s) && Number(s) <= 1e7 ? Number(s) : NaN;
}
export function parseCents(text) {
  const n = parseNumber(text);
  return Number.isNaN(n) || /[.,]\d{3,}$/.test(String(text).trim()) ? NaN : Math.round(n * 100);
}
export const parseQty = (text) => { const n = parseNumber(text); return n > 0 ? n : NaN; };

export function money(cents, group = true) {
  const s = (Math.abs(cents) / 100).toFixed(2);
  return (cents < 0 ? '-' : '') + 'R' + (group ? s.replace(/\B(?=(\d{3})+\.)/g, ' ') : s);
}
export function perUnit(priceCents, packUnits) {
  const rand = priceCents / packUnits / 100;
  return 'R' + rand.toFixed(rand > 0 && rand < 0.1 ? 4 : 2);
}
export function singular(unit) {
  if (/(ches|shes|xes)$/i.test(unit)) return unit.slice(0, -2);
  return /[^s]s$/i.test(unit) ? unit.slice(0, -1) : unit;
}
export const itemCost = (priceCents, packUnits, qty) =>
  Math.round(priceCents * qty / packUnits + 1e-7);
export const sumItems = (items) => items.reduce((t, i) => t + i.cost, 0);
export const snapshot = (p, qty) => ({
  productId: p.id, name: p.name, unit: p.unit, qty,
  priceCents: p.priceCents, packUnits: p.packUnits,
  cost: itemCost(p.priceCents, p.packUnits, qty),
});

// Dates are local "YYYY-MM-DD" strings; months are "YYYY-MM".
const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d = new Date()) =>
  `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function isDate(s) {
  if (!/^[12]\d{3}-\d\d-\d\d$/.test(s)) return false;
  const [, m, d] = s.split('-').map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysIn(s.slice(0, 7));
}
export function daysIn(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
export function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  return isoDate(new Date(y, m - 1 + by, 1)).slice(0, 7);
}
export function firstWeekday(month) { // Monday = 0
  const [y, m] = month.split('-').map(Number);
  return (new Date(y, m - 1, 1).getDay() + 6) % 7;
}

export const level = (cents, s) => cents < s.lowMax ? 'low' : cents < s.highMin ? 'medium' : 'high';

export function dayTotals(entries, month) {
  const map = new Map();
  for (const e of entries) if (e.date.startsWith(month + '-'))
    map.set(+e.date.slice(8), (map.get(+e.date.slice(8)) || 0) + e.total);
  return map;
}

export function summarise(entries, month, today) {
  const list = entries.filter((e) => e.date.startsWith(month + '-'));
  const sum = (xs) => xs.reduce((t, e) => t + e.total, 0);
  const days = dayTotals(entries, month);
  const n = daysIn(month), current = today.startsWith(month);
  // An unfinished month is averaged over the days so far.
  const elapsed = current ? Math.max(+today.slice(8), ...days.keys()) : n;
  const total = sum(list), home = sum(list.filter((e) => e.kind === 'meal'));

  const groups = new Map();
  const add = (key, v) => {
    const g = groups.get(key) || { ...v, cost: 0, qty: 0, times: 0 };
    g.cost += v.cost; g.qty += v.qty || 0; g.times++;
    if (g.unit !== v.unit) g.mixed = true;
    groups.set(key, g);
  };
  for (const e of list) {
    if (e.kind === 'takeaway') add('t:' + e.name.trim().toLowerCase(), { name: e.name, kind: 'takeaway', cost: e.total });
    else for (const i of e.items) add('p:' + i.productId, { name: i.name, kind: 'meal', unit: i.unit, qty: i.qty, cost: i.cost });
  }
  const top = [...groups.values()].sort((a, b) => b.cost - a.cost).slice(0, 5);

  const prev = shiftMonth(month, -1);
  const prevList = entries.filter((e) => e.date.startsWith(prev + '-'));
  const partial = current && elapsed < n;
  const prevTotal = sum(prevList);
  const prevCompare = partial ? sum(prevList.filter((e) => +e.date.slice(8) <= elapsed)) : prevTotal;
  const diff = total - prevCompare;
  return {
    total, home, takeaway: total - home, days, n, elapsed, partial, top, prev, prevTotal, prevCompare, diff,
    hasPrev: prevList.length > 0, pct: prevCompare ? diff / prevCompare * 100 : null,
    average: Math.round(total / elapsed), count: list.length,
  };
}

// Build a favourite's items using today's prices. Missing = products since deleted.
export function resolveFavourite(fav, products) {
  const items = [], missing = [];
  for (const i of fav.items || []) {
    const p = products.find((x) => x.id === i.productId);
    if (p) items.push(snapshot(p, i.qty)); else missing.push(i.name);
  }
  return { items, missing, total: fav.kind === 'meal' ? sumItems(items) : fav.total };
}

// Checks a backup strictly and returns a clean copy; throws if anything is wrong.
export function validateState(raw) {
  const need = (ok, what) => { if (!ok) throw new Error(what); };
  const str = (v, what, opt) => { need(typeof v === 'string' && v.length <= 500 && (opt || v.trim()), what); return v; };
  const cents = (v, what) => { need(Number.isSafeInteger(v) && v >= 0, what); return v; };
  const pos = (v, what) => { need(Number.isFinite(v) && v > 0, what); return v; };
  const arr = (v, what) => { need(Array.isArray(v), what); return v; };
  const uniq = (xs) => { need(new Set(xs.map((x) => x.id)).size === xs.length, 'duplicate ids'); return xs; };
  const type = (v) => MEAL_TYPES.includes(v) ? v : '';
  const kind = (v) => { need(v === 'meal' || v === 'takeaway', 'entry kind'); return v; };
  need(raw && typeof raw === 'object' && raw.version === 1, 'the format: it is not a Meal Cost backup');
  const products = uniq(arr(raw.products, 'products').map((p) => ({
    id: str(p?.id, 'product id'), name: str(p.name, 'product name'), unit: str(p.unit, 'product unit'),
    priceCents: cents(p.priceCents, 'product price'), packUnits: pos(p.packUnits, 'pack size'),
  })));
  const entries = uniq(arr(raw.entries, 'entries').map((e) => {
    const k = kind(e?.kind);
    need(typeof e.date === 'string' && isDate(e.date), 'entry date');
    const items = k === 'meal' ? arr(e.items, 'ingredients').map((i) => ({
      productId: str(i?.productId, 'ingredient'), name: str(i.name, 'ingredient name'), unit: str(i.unit, 'ingredient unit'),
      qty: pos(i.qty, 'quantity'), priceCents: cents(i.priceCents, 'ingredient price'),
      packUnits: pos(i.packUnits, 'ingredient pack'), cost: cents(i.cost, 'ingredient cost'),
    })) : [];
    const total = cents(e.total, 'entry total');
    need(k === 'takeaway' || total === sumItems(items), 'meal total');
    return { id: str(e.id, 'entry id'), kind: k, date: e.date, name: str(e.name, 'entry name'),
      mealType: type(e.mealType), place: str(e.place ?? '', 'place', true), items, total };
  }));
  const favourites = uniq(arr(raw.favourites, 'favourites').map((f) => {
    const k = kind(f?.kind);
    return { id: str(f.id, 'favourite id'), kind: k, name: str(f.name, 'favourite name'), mealType: type(f.mealType),
      place: str(f.place ?? '', 'place', true), total: k === 'takeaway' ? cents(f.total, 'favourite price') : 0,
      items: k === 'meal' ? arr(f.items, 'favourite ingredients').map((i) => ({
        productId: str(i?.productId, 'ingredient'), name: str(i.name, 'ingredient name'), qty: pos(i.qty, 'quantity') })) : [] };
  }));
  const s = raw.settings || {}, d = emptyState().settings;
  const good = Number.isSafeInteger(s.lowMax) && Number.isSafeInteger(s.highMin) && s.lowMax > 0 && s.highMin > s.lowMax;
  return { version: 1, products, entries, favourites, settings: {
    lowMax: good ? s.lowMax : d.lowMax, highMin: good ? s.highMin : d.highMin,
    lastBackup: typeof s.lastBackup === 'string' && isDate(s.lastBackup) ? s.lastBackup : null } };
}

export function mergeStates(mine, theirs) { // same id: the backup wins
  const by = (a, b) => [...new Map([...a, ...b].map((x) => [x.id, x])).values()];
  return { ...mine, products: by(mine.products, theirs.products),
    entries: by(mine.entries, theirs.entries), favourites: by(mine.favourites, theirs.favourites) };
}
