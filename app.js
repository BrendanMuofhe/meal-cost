import * as C from './calc.js';
const { money } = C;

const KEY = 'mealcost.v1'; // unique name: other apps may share the same web address
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, '0')).join('');
const fmt = (date, opts) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d || 1).toLocaleDateString('en-ZA', opts); };
const longDay = (d) => fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDay = (d) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });
const dayName = (d) => d === C.isoDate() ? 'today' : shortDay(d);
const monthName = (m) => fmt(m, { month: 'long', year: 'numeric' });
const dateOf = (d) => `${month}-${String(d).padStart(2, '0')}`;
const numText = (n) => String(+n.toFixed(4));
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = { x: svg('M6 6l12 12M18 6L6 18'), bin: svg('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'), l: svg('M15 5l-7 7 7 7'), r: svg('M9 5l7 7-7 7') };

/* ---------- storage ---------- */
let state = C.emptyState();
let loadFailed = false;
function load() {
  loadFailed = false;
  try {
    const text = localStorage.getItem(KEY);
    state = text ? C.validateState(JSON.parse(text)) : C.emptyState();
  } catch (err) {
    loadFailed = true; // never overwrite data we could not read
    console.error(err);
  }
}
// Change a copy, save it, and only then use it. If saving fails nothing changes.
function commit(change) {
  if (loadFailed) { alert('Your saved data could not be read, so nothing was changed. See the More tab.'); return false; }
  const next = structuredClone(state);
  change(next);
  try { localStorage.setItem(KEY, JSON.stringify(next)); }
  catch { alert('Could not save. Your phone may be out of space, or the browser is in private mode.'); return false; }
  state = next;
  navigator.storage?.persist?.().catch(() => {});
  render();
  return true;
}

/* ---------- toast ---------- */
let toastTimer;
function toast(text, label, fn) {
  const box = $('#toast');
  box.innerHTML = `<div><span>${esc(text)}</span>${label ? `<button>${esc(label)}</button>` : ''}</div>`;
  if (label) $('button', box).onclick = () => { box.innerHTML = ''; fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.innerHTML = ''; }, label ? 7000 : 3500);
}

/* ---------- layers (forms and sheets); the phone's back button closes the top one ---------- */
const layers = [];
let ignorePops = 0;
function syncInert() {
  $('#app').inert = layers.length > 0;
  layers.forEach((l, i) => { l.el.inert = i < layers.length - 1; });
}
function openLayer({ title, body, foot = '', sheet = false, replace = false, dirty = () => false }) {
  const el = document.createElement('div');
  el.className = 'layer' + (sheet ? ' sheet' : '');
  el.tabIndex = -1;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
  el.innerHTML = `<div class="panel"><div class="ltop"><h1>${esc(title)}</h1><button class="icon" data-close aria-label="Close">${I.x}</button></div>
    <div class="lbody stack">${body}</div>${foot ? `<div class="lfoot">${foot}</div>` : ''}</div>`;
  $('[data-close]', el).onclick = () => requestClose();
  el.addEventListener('click', (e) => { if (sheet && e.target === el) requestClose(); });
  $('#toast').innerHTML = '';
  const layer = { el, dirty, back: document.activeElement };
  if (replace && layers.length) { const old = layers.pop(); layer.back = old.back; old.el.remove(); }
  else history.pushState({ layer: layers.length + 1 }, '');
  layers.push(layer);
  $('#layers').append(el);
  syncInert();
  el.focus();
  return el;
}
function dropTop() {
  const l = layers.pop();
  l.el.remove(); syncInert();
  if (l.back?.isConnected) l.back.focus({ preventScroll: true });
}
function closeLayer() { if (layers.length) { dropTop(); ignorePops++; history.back(); } }
const okToClose = () => !layers.at(-1).dirty() || confirm('Discard what you typed?');
function requestClose() { if (layers.length && okToClose()) closeLayer(); }
addEventListener('popstate', (e) => {
  if (ignorePops) { ignorePops--; return; }
  const want = e.state?.layer || 0;
  while (layers.length > want) {
    if (!okToClose()) { history.pushState({ layer: layers.length }, ''); return; }
    dropTop();
  }
  if (want > layers.length) history.replaceState({ layer: layers.length }, '');
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') requestClose(); });
addEventListener('beforeunload', (e) => { if (layers.some((l) => l.dirty())) e.preventDefault(); });

/* ---------- screens ---------- */
let month = C.isoDate().slice(0, 7);
let lastToday = C.isoDate();
const route = () => { const [name, arg] = location.hash.replace(/^#\//, '').split('/'); return { name: name || 'calendar', arg }; };

const monthHead = () => `<div class="head"><button class="icon" data-act="month" data-by="-1" aria-label="Previous month">${I.l}</button>
  <h1 aria-live="polite">${monthName(month)}</h1><button class="icon" data-act="month" data-by="1" aria-label="Next month">${I.r}</button></div>`;
const backToNow = () => month === C.isoDate().slice(0, 7) ? '' : '<button class="btn" data-act="this-month">Back to this month</button>';

function calendarView() {
  const totals = C.dayTotals(state.entries, month), today = C.isoDate(), s = state.settings;
  let cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="dow">${d}</div>`).join('');
  cells += '<span></span>'.repeat(C.firstWeekday(month));
  for (let d = 1; d <= C.daysIn(month); d++) {
    const date = dateOf(d), has = totals.has(d), t = totals.get(d);
    const lv = has ? C.level(t, s) : '', text = has ? money(t, false) : '';
    cells += `<a class="day ${lv} ${date === today ? 'today' : ''}" href="#/day/${date}" aria-label="${longDay(date)}${has ? `, ${text}, ${lv} spending` : ', nothing logged'}"${date === today ? ' aria-current="date"' : ''}><b>${d}</b><small class="num ${text.length > 7 ? 'long' : ''}">${text}</small></a>`;
  }
  const total = [...totals.values()].reduce((a, b) => a + b, 0);
  const start = !state.products.length && !state.entries.length ? `<div class="card stack"><h2>Start here</h2>
    <p>Add the food you buy, then log meals with it. For takeaways, just tap + and enter what you paid.</p>
    <a class="btn main" href="#/pantry">Add my products</a></div>` : '';
  return `<div class="stack"><div>${monthHead()}<p class="mute" style="text-align:center">Spent: <strong class="num" style="color:var(--ink)">${money(total)}</strong></p></div>
    <div class="cal" id="cal">${cells}</div>
    <div class="legend"><span><i class="sw" style="background:var(--low)"></i>Low: under ${money(s.lowMax)}</span><span><i class="sw" style="background:var(--medium)"></i>Medium</span><span><i class="sw" style="background:var(--high)"></i>High: ${money(s.highMin)} or more</span></div>
    ${backToNow()}${start}</div>`;
}

function dayView(date) {
  const order = (e) => C.MEAL_TYPES.indexOf(e.mealType) + 1 || 9;
  const list = state.entries.filter((e) => e.date === date).sort((a, b) => order(a) - order(b));
  const total = list.reduce((t, e) => t + e.total, 0);
  const rows = list.map((e) => `<li class="row"><button data-act="edit-entry" data-id="${esc(e.id)}">
    <span><strong>${esc(e.name)}</strong><span class="mute">${esc([e.mealType, e.kind === 'meal' ? 'Home-made' : 'Takeaway', e.place].filter(Boolean).join(', '))}</span>
    ${e.items.map((i) => `<span class="mute">${esc(numText(i.qty))} × ${esc(i.name)}: ${money(i.cost)}</span>`).join('')}</span><strong class="num">${money(e.total)}</strong></button>
    <button class="icon del" data-act="del-entry" data-id="${esc(e.id)}" aria-label="Delete ${esc(e.name)}">${I.bin}</button></li>`).join('');
  return `<div class="stack"><div class="head"><a class="icon" href="#/calendar" data-act="to-month" data-month="${date.slice(0, 7)}" aria-label="Back to calendar">${I.l}</a><h1 style="flex:1">${longDay(date)}</h1></div>
    <p class="big num">${money(total)}</p>
    ${rows ? `<ul class="list">${rows}</ul><p class="mute">Tap a meal to edit it.</p>` : '<p class="mute">Nothing logged on this day.</p>'}
    <button class="btn main" data-act="quick" data-date="${date}">Add to ${date === C.isoDate() ? 'today' : 'this day'}</button></div>`;
}

let chartDay = null;
function chart(s) {
  const W = 340, H = 180, L = 40, B = 20, T = 8, max = Math.max(300, ...s.days.values());
  const raw = max / 300, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw - 1e-9) * p * 100, top = Math.ceil(max / step - 1e-9) * step;
  const w = (W - L) / s.n, y = (v) => T + (H - T - B) * (1 - v / top);
  let out = '';
  for (let v = 0; v <= top + 1e-6; v += step) out += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">R${+(v / 100).toFixed(2)}</text>`;
  for (let d = 1; d <= s.n; d++) {
    const v = s.days.get(d) || 0, x = L + (d - 1) * w + 1, bw = w - 2, h = H - B - y(v), r = Math.min(4, bw / 2, h);
    out += `<g data-day="${d}" class="${chartDay === d ? 'on' : ''}"><rect class="hit" x="${x - 1}" y="${T}" width="${w}" height="${H - T}"/>` +
      (v ? `<path class="bar" d="M${x} ${H - B}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : '') +
      (d === 1 || d % 5 === 0 ? `<text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle">${d}</text>` : '') + '</g>';
  }
  return `<svg class="chart" id="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending per day in ${monthName(month)}. The same numbers are in the table below.">${out}</svg>`;
}
const chartText = (day, s) => day ? `${shortDay(dateOf(day))}: ${money(s.days.get(day) || 0)}` : 'Tap a bar to see the amount';

function summaryView() {
  const s = C.summarise(state.entries, month, C.isoDate());
  const prevName = monthName(s.prev);
  const up = s.diff > 0, same = s.diff === 0;
  let cmp;
  if (!s.hasPrev) cmp = `<p class="mute">Nothing was logged in ${prevName}, so there is nothing to compare yet.</p>`;
  else cmp = `<p><strong style="font-size:1.2rem;color:var(${same ? '--ink' : up ? '--bad' : '--good'})">${same ? 'The same' : `${up ? '▲ Up' : '▼ Down'} <span class="num">${money(Math.abs(s.diff))}</span>${s.pct === null ? '' : ` (${Math.abs(s.pct).toFixed(1)}%)`}`}</strong></p>
    <p class="mute">${s.partial ? `Days 1 to ${s.elapsed} of both months: ${money(s.total)} now, ${money(s.prevCompare)} in ${prevName}. All of ${prevName} came to ${money(s.prevTotal)}.` : `${money(s.total)} this month, ${money(s.prevTotal)} in ${prevName}.`}</p>`;
  cmp = `<section class="card"><h2>Compared with last month</h2>${cmp}</section>`;
  if (!s.count) return `<div class="stack"><div>${monthHead()}</div><section><p class="mute">Total spent</p><p class="big num">${money(0)}</p></section><p class="mute">Nothing logged this month yet.</p>${s.hasPrev ? cmp : ''}${backToNow()}</div>`;
  const pct = (v) => s.total ? (v / s.total * 100).toFixed(1) : '0.0';
  return `<div class="stack"><div>${monthHead()}</div>
    <section><p class="mute">Total spent</p><p class="big num">${money(s.total)}</p>
    <p>${money(s.average)} per day on average <span class="mute">(${s.partial ? 'first ' : ''}${s.elapsed} day${s.elapsed === 1 ? '' : 's'})</span></p></section>
    ${cmp}
    <section class="card"><h2>Home-made and takeaways</h2><div class="split" aria-hidden="true">${s.home ? `<i style="flex:${s.home};background:var(--home)"></i>` : ''}${s.takeaway ? `<i style="flex:${s.takeaway};background:var(--take)"></i>` : ''}</div>
    <div class="kv"><span><i class="sw" style="background:var(--home)"></i>Home-made</span><span class="num"><strong>${money(s.home)}</strong> (${pct(s.home)}%)</span></div>
    <div class="kv"><span><i class="sw" style="background:var(--take)"></i>Takeaways</span><span class="num"><strong>${money(s.takeaway)}</strong> (${pct(s.takeaway)}%)</span></div></section>
    <section class="card"><h2>Spending per day</h2><p class="mute" id="chart-text" aria-live="polite">${chartText(chartDay, s)}</p>${chart(s)}
    <details><summary>Show as a table</summary><table><thead><tr><th scope="col">Day</th><th scope="col">Spent</th></tr></thead><tbody>${[...s.days].sort((a, b) => a[0] - b[0]).map(([d, v]) => `<tr><td>${d}</td><td class="num">${money(v)}</td></tr>`).join('')}</tbody></table></details></section>
    <section><h2>Top 5 items</h2><ol class="list">${s.top.map((g) => `<li class="row"><div class="plain"><span><strong>${esc(g.name)}</strong><span class="mute">${g.kind === 'takeaway' ? `Takeaway, ${g.times} time${g.times === 1 ? '' : 's'}` : g.mixed ? `Used ${g.times} times` : `${numText(g.qty)} ${esc(g.unit)}`}</span></span><strong class="num">${money(g.cost)}</strong></div></li>`).join('')}</ol></section>${backToNow()}</div>`;
}

const byName = (a, b) => a.name.localeCompare(b.name);
const unitPrice = (p) => `${C.perUnit(p.priceCents, p.packUnits)} per ${C.singular(p.unit)}`;
const packText = (p) => `${money(p.priceCents)} for ${numText(p.packUnits)} ${p.unit}`;
function pantryView(favs) {
  const seg = `<div class="head"><h1>Pantry</h1></div><nav class="seg" aria-label="Pantry"><a href="#/pantry" ${favs ? '' : 'aria-current="page"'}>Products</a><a href="#/favourites" ${favs ? 'aria-current="page"' : ''}>Favourites</a></nav>`;
  if (favs) return `<div class="stack">${seg}${state.favourites.length ? favList(C.isoDate(), true) + '<p class="mute">Tap one to log it for today. Home-made meals use your current product prices.</p>' : '<p class="mute">No favourites yet. Tick “Save as favourite” when you log a meal or takeaway.</p>'}</div>`;
  const rows = [...state.products].sort(byName).map((p) => `<li class="row"><button data-act="edit-product" data-id="${esc(p.id)}"><span><strong>${esc(p.name)}</strong><span class="mute">${esc(packText(p))}</span></span><span class="num" style="text-align:right;white-space:normal">${esc(unitPrice(p))}</span></button>
    <button class="icon del" data-act="del-product" data-id="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">${I.bin}</button></li>`).join('');
  return `<div class="stack">${seg}<button class="btn main" data-act="new-product">Add a product</button>
    ${rows ? `<ul class="list">${rows}</ul><p class="mute">Tap a product to change its price. Meals you already logged keep their old price.</p>` : '<p class="mute">No products yet.</p><button class="btn" data-act="examples">Add examples: bread, ham and cheese</button>'}</div>`;
}
function favList(date, manage) {
  return `<ul class="list">${[...state.favourites].sort(byName).map((f) => {
    const r = C.resolveFavourite(f, state.products), id = esc(f.id);
    const sub = r.missing.length ? `Needs fixing: ${r.missing.join(', ')} deleted` : [f.kind === 'meal' ? 'Home-made' : 'Takeaway', f.place].filter(Boolean).join(', ');
    return `<li class="row"><button data-act="log-fav" data-id="${id}" data-date="${date}"><span><strong>${esc(f.name)}</strong><span class="mute">${esc(sub)}</span></span><strong class="num">${money(r.total)}</strong></button>
      ${manage ? `<button class="adj" data-act="edit-fav" data-id="${id}" aria-label="Edit ${esc(f.name)}">Edit</button><button class="icon del" data-act="del-fav" data-id="${id}" aria-label="Delete ${esc(f.name)}">${I.bin}</button>` : `<button class="adj" data-act="adjust-fav" data-id="${id}" data-date="${date}" aria-label="Adjust ${esc(f.name)} before logging">Adjust</button>`}</li>`;
  }).join('')}</ul>`;
}

function moreView() {
  const s = state.settings;
  return `<div class="stack"><div class="head"><h1>More</h1></div>
    ${loadFailed ? '<section class="card stack"><h2>Your saved data could not be read</h2><p>Nothing has been overwritten. Download the raw data first, then import a backup.</p><button class="btn" data-act="raw">Download raw data</button></section>' : ''}
    <section class="card stack"><h2>Backup</h2><p>Your data is only on this phone. Export a backup every now and then, and keep it somewhere safe like Google Drive or your email.</p>
    <p class="mute">Last backup: ${s.lastBackup ? longDay(s.lastBackup) : 'never'}. ${state.entries.length} logged meals, ${state.products.length} products, ${state.favourites.length} favourites.</p>
    <button class="btn main" data-act="export" ${loadFailed ? 'disabled' : ''}>Export backup</button><button class="btn" data-act="import">Import backup</button><input type="file" id="file" accept=".json,application/json,text/plain" hidden aria-label="Backup file"></section>
    <section class="card stack"><h2>Calendar colours</h2><div class="two"><label class="f">Low is under (R)<input class="t" id="low" inputmode="decimal" value="${(s.lowMax / 100).toFixed(2)}"></label>
    <label class="f">High starts at (R)<input class="t" id="high" inputmode="decimal" value="${(s.highMin / 100).toFixed(2)}"></label></div><p class="err" id="lv-err" role="alert"></p><button class="btn" data-act="levels">Save colour limits</button></section></div>`;
}

let shown = '';
function render() {
  const { name, arg } = route();
  const views = { calendar: calendarView, summary: summaryView, pantry: () => pantryView(false), favourites: () => pantryView(true), more: moreView,
    day: () => C.isDate(arg) ? dayView(arg) : calendarView() };
  $('#main').innerHTML = (Object.hasOwn(views, name) ? views[name] : calendarView)();
  const tab = { day: 'calendar', favourites: 'pantry' }[name] || name;
  document.querySelectorAll('.tabs a').forEach((a) => a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (shown !== location.hash) { shown = location.hash; scrollTo(0, 0); }
}
addEventListener('hashchange', () => {
  while (layers.length) dropTop(); // reached another screen with a form still open
  chartDay = null; render();
});

/* ---------- form helpers ---------- */
const field = (label, id, value = '', attrs = '') => `<label class="f">${label}<input class="t" id="${id}" value="${esc(value)}" autocomplete="off" ${attrs}></label>`;
function fail(el, text, input) {
  $('.err', el).textContent = text;
  el.querySelectorAll('input.bad').forEach((x) => x.classList.remove('bad'));
  if (input) { input.classList.add('bad'); input.focus(); }
}
const fingerprint = (el) => JSON.stringify([...el.querySelectorAll('input')].map((i) => i.type === 'checkbox' ? i.checked : i.value)) +
  [...el.querySelectorAll('[aria-pressed=true]')].map((b) => b.textContent);
const NUM_HELP = 'Use a point or comma for decimals only, like 1500 or 1.5.';
const put = (list, v) => { const i = list.findIndex((x) => x.id === v.id); if (i < 0) list.push(v); else list[i] = v; };

/* ---------- product form ---------- */
function productForm(p, { onSaved, replace = false, name = '' } = {}) {
  let start = '', done = false;
  const el = openLayer({ title: p ? 'Edit product' : 'New product', replace, dirty: () => !done && fingerprint(el) !== start,
    body: `${field('Name', 'p-name', p?.name ?? name, 'maxlength="80" placeholder="Bread"')}
      ${field('Pack price (R)', 'p-price', p ? (p.priceCents / 100).toFixed(2) : '', 'inputmode="decimal" placeholder="20.00"')}
      <div class="two">${field('Units in pack', 'p-units', p ? numText(p.packUnits) : '', 'inputmode="decimal" placeholder="18"')}${field('Unit name', 'p-unit', p?.unit ?? '', 'maxlength="30" list="units" placeholder="slices" autocapitalize="none"')}</div>
      <datalist id="units">${['slices', 'eggs', 'grams', 'cups', 'ml', 'tablespoons', 'pieces'].map((u) => `<option value="${u}">`).join('')}</datalist>
      ${p ? '<p class="mute">Meals you already logged keep the price they had.</p>' : ''}`,
    foot: '<div class="total"><span>Cost per unit</span><span class="num" id="p-cost"></span></div><p class="err" role="alert"></p><button class="btn main" id="p-save">Save product</button>' });
  const g = (id) => $('#' + id, el);
  const live = () => {
    const c = C.parseCents(g('p-price').value), u = C.parseQty(g('p-units').value);
    g('p-cost').textContent = c >= 0 && u > 0 ? C.perUnit(c, u) : 'R0.00';
  };
  el.addEventListener('input', live); live();
  start = fingerprint(el);
  g('p-save').onclick = () => {
    const v = { id: p?.id ?? newId(), name: g('p-name').value.trim(), unit: g('p-unit').value.trim() || 'units', priceCents: C.parseCents(g('p-price').value), packUnits: C.parseQty(g('p-units').value) };
    if (!v.name) return fail(el, 'Enter a name.', g('p-name'));
    if (Number.isNaN(v.priceCents)) return fail(el, 'Enter the pack price, like 20 or 20.50.', g('p-price'));
    if (Number.isNaN(v.packUnits)) return fail(el, `Enter how many units are in the pack. ${NUM_HELP}`, g('p-units'));
    if (!commit((s) => put(s.products, v))) return;
    done = true; closeLayer();
    if (onSaved) onSaved(v); else toast('Product saved');
  };
}

/* ---------- ingredient picker ---------- */
function pickProduct(onPick) {
  const el = openLayer({ title: 'Add an ingredient', body: `${field('Search', 'q', '', 'type="search" placeholder="Type a name"')}<div id="hits"></div><button class="btn" id="pn">New product</button>` });
  const draw = () => {
    const q = $('#q', el).value.trim().toLowerCase();
    const hits = state.products.filter((p) => p.name.toLowerCase().includes(q)).sort(byName);
    $('#hits', el).innerHTML = hits.length ? `<ul class="list">${hits.map((p) => `<li class="row"><button data-pick="${esc(p.id)}"><span><strong>${esc(p.name)}</strong></span><span class="mute">${esc(unitPrice(p))}</span></button></li>`).join('')}</ul>` : '<p class="mute">No matching products.</p>';
  };
  $('#q', el).oninput = draw; draw();
  $('#hits', el).onclick = (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    const p = state.products.find((x) => x.id === b.dataset.pick);
    closeLayer(); onPick(p);
  };
  $('#pn', el).onclick = () => productForm(null, { replace: true, name: $('#q', el).value.trim(), onSaved: onPick });
}

/* ---------- meal and takeaway form ----------
   mode: 'new' | 'edit' (an entry) | 'fav' (editing a favourite). */
function entryForm({ kind, mode, base = {}, replace = false, note = '' }) {
  const meal = kind === 'meal', fav = mode === 'fav';
  // Existing ingredients keep the price saved on them; new ones use the current price.
  let items = (base.items || []).map((i) => ({ ...i, qtyText: numText(i.qty) }));
  const sig = () => fingerprint(el) + JSON.stringify(items);
  let start = '', done = false;
  const el = openLayer({ replace, dirty: () => !done && sig() !== start,
    title: fav ? 'Edit favourite' : `${mode === 'edit' ? 'Edit' : 'Log'} ${meal ? 'home-made meal' : 'takeaway'}`,
    body: `${note ? `<p class="card">${esc(note)}</p>` : ''}
      ${field(meal ? 'Meal name' : 'What did you buy?', 'e-name', base.name, `maxlength="100" placeholder="${meal ? 'Ham sandwich' : 'KFC Streetwise 2'}"`)}
      ${meal ? '<div><h2>Ingredients</h2><div class="list" id="ings"></div></div><button class="btn" id="e-add">Add ingredient</button>'
    : field('Total price paid (R)', 'e-price', base.total === undefined ? '' : (base.total / 100).toFixed(2), 'inputmode="decimal" placeholder="0.00"') + field('Place (optional)', 'e-place', base.place, 'maxlength="100" placeholder="KFC"')}
      ${fav ? '' : `<label class="f">Date<input class="t" type="date" id="e-date" value="${base.date}"></label>`}
      <div><p style="font-weight:600;font-size:.92rem;margin-bottom:4px">Meal type (optional)</p><div class="chips" role="group" aria-label="Meal type">${C.MEAL_TYPES.map((t) => `<button type="button" data-type="${t}" aria-pressed="${base.mealType === t}">${t}</button>`).join('')}</div></div>
      ${fav ? '' : '<label class="check"><input type="checkbox" id="e-fav"><span id="e-favlabel"></span></label>'}
      ${mode === 'edit' ? '<button class="btn bad" id="e-del">Delete this entry</button>' : ''}`,
    foot: `<div class="total"><span>Total</span><span class="num" id="e-total" aria-live="polite"></span></div><p class="err" role="alert"></p><button class="btn main" id="e-save">${mode === 'new' ? (meal ? 'Log meal' : 'Log takeaway') : 'Save changes'}</button>` });
  const g = (id) => $('#' + id, el);
  const sameFav = () => state.favourites.find((f) => f.kind === kind && f.name.trim().toLowerCase() === g('e-name').value.trim().toLowerCase());

  function live() {
    for (const [n, i] of items.entries()) {
      i.qty = C.parseQty(i.qtyText);
      i.cost = Number.isNaN(i.qty) ? 0 : C.itemCost(i.priceCents, i.packUnits, i.qty);
      $(`[data-n="${n}"] .c`, el).textContent = money(i.cost);
    }
    g('e-total').textContent = money(meal ? C.sumItems(items) : C.parseCents(g('e-price').value) || 0);
    if (!fav) g('e-favlabel').textContent = sameFav() ? 'Update my favourite with this name' : 'Save as favourite';
  }
  function draw() {
    if (!meal) return;
    g('ings').innerHTML = items.map((i, n) => {
      const p = state.products.find((x) => x.id === i.productId);
      const old = mode === 'edit' && p && (p.priceCents !== i.priceCents || p.packUnits !== i.packUnits) && p.unit === i.unit;
      return `<div class="ing" data-n="${n}"><div class="top"><strong>${esc(i.name)}</strong><button class="icon del" data-rm aria-label="Remove ${esc(i.name)}">${I.x}</button></div>
        <div class="bot"><button class="step" data-step="-1" aria-label="Less ${esc(i.name)}">−</button><input class="t" inputmode="decimal" autocomplete="off" aria-label="${esc(i.unit)} of ${esc(i.name)}" value="${esc(i.qtyText)}"><button class="step" data-step="1" aria-label="More ${esc(i.name)}">+</button><span class="u">${esc(i.unit)}</span><span class="num c"></span></div>
        ${old ? `<button class="link" data-reprice>Uses the price when logged: ${esc(unitPrice(i))}. Change to ${esc(unitPrice(p))}</button>` : ''}</div>`;
    }).join('') || '<p class="mute" style="padding:16px">No ingredients yet.</p>';
    live();
  }
  function addItem(p) {
    const n = items.findIndex((i) => i.productId === p.id);
    const at = n < 0 ? items.push({ ...C.snapshot(p, 1), qtyText: '' }) - 1 : n;
    draw();
    const input = $(`[data-n="${at}"] input`, el);
    input.focus(); input.select();
  }
  if (meal) {
    g('e-add').onclick = () => pickProduct(addItem);
    g('ings').oninput = (e) => { items[+e.target.closest('.ing').dataset.n].qtyText = e.target.value; e.target.classList.remove('bad'); };
    g('ings').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const row = b.closest('.ing'), n = +row.dataset.n, i = items[n];
      if ('rm' in b.dataset) { items.splice(n, 1); draw(); }
      else if ('reprice' in b.dataset) {
        const p = state.products.find((x) => x.id === i.productId);
        Object.assign(i, { priceCents: p.priceCents, packUnits: p.packUnits }); draw();
      } else if (b.dataset.step) {
        const next = (C.parseQty(i.qtyText) || 0) + +b.dataset.step;
        if (next > 0) i.qtyText = numText(next);
        $('input', row).value = i.qtyText; live();
      }
    };
  }
  $('.chips', el).onclick = (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    const on = b.getAttribute('aria-pressed') !== 'true';
    el.querySelectorAll('[data-type]').forEach((x) => x.setAttribute('aria-pressed', String(x === b && on)));
  };
  el.addEventListener('input', live);
  draw(); live();
  start = sig();

  if (g('e-del')) g('e-del').onclick = () => { done = true; closeLayer(); removeEntry(base.id); };
  g('e-save').onclick = () => {
    const name = g('e-name').value.trim();
    if (!name) return fail(el, 'Enter a name.', g('e-name'));
    if (meal) {
      if (!items.length) return fail(el, 'Add at least one ingredient.');
      const bad = items.findIndex((i) => Number.isNaN(C.parseQty(i.qtyText)));
      if (bad >= 0) return fail(el, `How many ${items[bad].unit} of ${items[bad].name}? ${NUM_HELP}`, $(`[data-n="${bad}"] input`, el));
    }
    const total = meal ? C.sumItems(items) : C.parseCents(g('e-price').value);
    if (Number.isNaN(total)) return fail(el, 'Enter the price you paid, like 59.90.', g('e-price'));
    const date = fav ? '' : g('e-date').value;
    if (!fav && !C.isDate(date)) return fail(el, 'Choose a date.', g('e-date'));
    const common = { kind, name, mealType: $('[aria-pressed=true]', el)?.dataset.type ?? '', place: meal ? '' : g('e-place').value.trim() };
    const asFav = (id) => ({ ...common, id, total: meal ? 0 : total, items: items.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty })) });
    const clean = items.map(({ qtyText, ...i }) => i);
    const ok = commit((s) => {
      if (fav) { put(s.favourites, asFav(base.id)); return; }
      put(s.entries, { ...common, id: base.id ?? newId(), date, items: clean, total });
      if (g('e-fav').checked) put(s.favourites, asFav(sameFav()?.id ?? newId()));
    });
    if (!ok) return;
    done = true; closeLayer();
    toast(mode === 'new' ? `${money(total)} logged for ${dayName(date)}` : 'Changes saved');
  };
}

/* ---------- actions ---------- */
function removeFrom(list, id, text) {
  const old = state[list].find((x) => x.id === id);
  if (old && commit((s) => { s[list] = s[list].filter((x) => x.id !== id); }))
    toast(text(old), 'Undo', () => commit((s) => { if (!s[list].some((x) => x.id === id)) s[list].push(old); }));
}
const removeEntry = (id) => removeFrom('entries', id, (e) => `${e.name} deleted`);

function quickSheet(date) {
  const el = openLayer({ sheet: true, title: `Log for ${dayName(date)}`,
    body: `<div class="pair"><button class="btn main" data-kind="meal">${svg('M3 12h18a9 9 0 0 1-18 0zM8 8V5M12 8V4M16 8V5')}Home-made meal</button><button class="btn main" data-kind="takeaway">${svg('M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2')}Takeaway</button></div>
      ${state.favourites.length ? `<div><h2>Favourites: tap to log</h2>${favList(date)}</div>` : '<p class="mute">Meals you save as favourites will show here, ready to log with one tap.</p>'}` });
  $('.pair', el).onclick = (e) => {
    const b = e.target.closest('[data-kind]');
    if (b) entryForm({ kind: b.dataset.kind, mode: 'new', base: { date }, replace: true });
  };
}
function openFav(f, date, mode) {
  const r = C.resolveFavourite(f, state.products);
  const note = r.missing.length ? `These products were deleted from your pantry and are left out: ${r.missing.join(', ')}. Add a replacement below if you need one.` : '';
  entryForm({ kind: f.kind, mode, replace: mode === 'new', note, base: { ...f, id: mode === 'fav' ? f.id : undefined, date, items: r.items, total: r.total } });
}
function logFav(f, date) {
  const r = C.resolveFavourite(f, state.products);
  if (r.missing.length || (f.kind === 'meal' && !r.items.length)) { openFav(f, date, 'new'); return; }
  const e = { id: newId(), kind: f.kind, date, name: f.name, mealType: f.mealType, place: f.place, items: r.items, total: r.total };
  if (commit((s) => { s.entries.push(e); })) {
    closeLayer();
    toast(`${f.name}, ${money(e.total)}, logged for ${dayName(date)}`, 'Undo', () => commit((s) => { s.entries = s.entries.filter((x) => x.id !== e.id); }));
  }
}

function download(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function exportData() {
  const today = C.isoDate(), name = `meal-cost-backup-${today}.json`;
  const text = JSON.stringify({ ...state, settings: { ...state.settings, lastBackup: today } }, null, 2);
  const file = new File([text], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (err) { if (err.name === 'AbortError') return; download(text, name); }
  } else download(text, name);
  if (commit((s) => { s.settings.lastBackup = today; })) toast('Backup exported');
}
async function importFile(file) {
  let data;
  try { data = C.validateState(JSON.parse(await file.text())); }
  catch (err) { alert(`This file could not be imported, so nothing was changed.\n\nReason: ${err instanceof SyntaxError ? 'it is not a JSON file' : 'problem with ' + err.message}.`); return; }
  const el = openLayer({ sheet: true, title: 'Import backup',
    body: `<p>This backup has ${data.entries.length} logged meals, ${data.products.length} products and ${data.favourites.length} favourites.</p>
      ${loadFailed ? '' : '<button class="btn main" id="i-merge">Add to what is on this phone</button>'}<button class="btn" id="i-replace">Replace everything on this phone</button>
      ${loadFailed ? '' : '<p class="mute">If the same item is in both, adding uses the version in the backup.</p>'}` });
  const finish = (next) => {
    const failed = loadFailed; loadFailed = false;
    if (commit((s) => { Object.assign(s, next); })) { closeLayer(); toast('Backup imported'); } else loadFailed = failed;
  };
  if ($('#i-merge', el)) $('#i-merge', el).onclick = () => finish(C.mergeStates(state, data));
  $('#i-replace', el).onclick = () => {
    if (confirm('Replace everything? What is on this phone now will be lost.')) finish(data);
  };
}

const find = (list, id) => state[list].find((x) => x.id === id);
const actions = {
  quick: (d) => quickSheet(d.date || C.isoDate()),
  month: (d) => goMonth(+d.by),
  'this-month': () => { month = C.isoDate().slice(0, 7); chartDay = null; render(); scrollTo(0, 0); },
  'to-month': (d) => { month = d.month; },
  'edit-entry': (d) => { const e = find('entries', d.id); entryForm({ kind: e.kind, mode: 'edit', base: e }); },
  'del-entry': (d) => removeEntry(d.id),
  'new-product': () => productForm(null),
  'edit-product': (d) => productForm(find('products', d.id)),
  'del-product': (d) => {
    const used = state.favourites.filter((f) => f.items.some((i) => i.productId === d.id)).map((f) => f.name);
    if (used.length && !confirm(`Used in these favourites: ${used.join(', ')}. Delete it anyway? Meals already logged are not affected.`)) return;
    removeFrom('products', d.id, (p) => `${p.name} deleted`);
  },
  examples: () => commit((s) => { for (const [name, priceCents, packUnits] of [['Bread', 2000, 18], ['Ham', 3600, 14], ['Cheese', 9000, 50]]) s.products.push({ id: newId(), name, priceCents, packUnits, unit: 'slices' }); }),
  'log-fav': (d) => logFav(find('favourites', d.id), d.date),
  'adjust-fav': (d) => openFav(find('favourites', d.id), d.date, 'new'),
  'edit-fav': (d) => openFav(find('favourites', d.id), '', 'fav'),
  'del-fav': (d) => removeFrom('favourites', d.id, (f) => `${f.name} removed from favourites`),
  export: exportData,
  import: () => $('#file').click(),
  raw: () => download(localStorage.getItem(KEY) || '', 'meal-cost-raw-data.json'),
  levels: () => {
    const lowMax = C.parseCents($('#low').value), highMin = C.parseCents($('#high').value);
    if (!(lowMax > 0 && highMin > lowMax)) { $('#lv-err').textContent = 'Enter two amounts, with High bigger than Low.'; return; }
    if (commit((s) => { Object.assign(s.settings, { lowMax, highMin }); })) toast('Colour limits saved');
  },
};
function showBar(bar) {
  chartDay = +bar.dataset.day;
  document.querySelectorAll('#chart [data-day]').forEach((x) => x.classList.toggle('on', x === bar));
  $('#chart-text').textContent = chartText(chartDay, C.summarise(state.entries, month, C.isoDate()));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) actions[b.dataset.act](b.dataset);
  const bar = e.target.closest('#chart [data-day]');
  if (bar) showBar(bar);
});
document.addEventListener('pointerover', (e) => {
  const bar = e.pointerType === 'mouse' && e.target.closest('#chart [data-day]');
  if (bar) showBar(bar);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'file' && e.target.files[0]) { importFile(e.target.files[0]); e.target.value = ''; }
});

function goMonth(by) {
  const label = document.activeElement?.getAttribute('aria-label');
  month = C.shiftMonth(month, by); chartDay = null; render();
  if (label) $(`#main [data-act=month][aria-label="${CSS.escape(label)}"]`)?.focus({ preventScroll: true });
}
let touch = null, swiped = 0;
$('#main').addEventListener('touchstart', (e) => {
  const ok = e.touches.length === 1 && (e.target.closest('#cal') || (route().name === 'summary' && !e.target.closest('#chart')));
  touch = ok ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
}, { passive: true });
$('#main').addEventListener('touchend', (e) => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  touch = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) { swiped = Date.now(); goMonth(dx < 0 ? 1 : -1); }
}, { passive: true });
$('#main').addEventListener('click', (e) => { if (Date.now() - swiped < 300) { e.preventDefault(); e.stopPropagation(); } }, true);

/* ---------- start ---------- */
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { load(); render(); } });
document.addEventListener('visibilitychange', () => {
  const now = C.isoDate();
  if (document.hidden || now === lastToday) return;
  if (month === lastToday.slice(0, 7)) month = now.slice(0, 7); // a new day began while the app was open
  lastToday = now; render();
});
history.replaceState({ layer: 0 }, '');
load(); render();
if (loadFailed) toast('Saved data could not be read. See the More tab.');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline mode unavailable', err));
