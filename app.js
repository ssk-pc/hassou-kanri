// 画面の部品。データを復号したあとに start(data) で動き出す。
function start(DATA) {
  const calcs = {}, draws = {}, listeners = [];
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const dash = {
    colors: dark ? ['#6ea8f0', '#e6a04a'] : ['#2a78d6', '#d9822b'],
    data(id) { const c = calcs[id]; return { status: 'ok', data: c ? c.fn(...c.inputs.map((k) => DATA[k])) : DATA[id] }; },
    calc(id, o) { calcs[id] = o; },
    draw(name, fn) { if (fn) draws[name] = fn; if (draws[name]) document.querySelectorAll('[data-draw="' + name + '"]').forEach(draws[name]); },
    onData(fn) { listeners.push(fn); fn(); },
  };
  dash.draw('title', (el) => { el.textContent = DATA.title; });
  if (/^https:\/\/docs\.google\.com\//.test(DATA.sheet || '')) document.getElementById('gz-sheet').href = DATA.sheet;

const $$ = (s) => document.querySelectorAll(s);
const state = {st: '', td: '', q: '', m: ''};
const isTodo = (r, k) => k === '入力不備' ? r.status === '入力不備' : k === '追跡番号' ? /追跡番号|発送ID/.test(r.todo) : k === '発送待ち' ? /発送待ち\d/.test(r.todo) : r.todo.includes(k);
dash.calc('counts', {inputs: ['orders'], title: '状態ごとの荷物数', description: '荷物の一覧から数えた件数', fn: (orders) => {
  const n = (f) => orders.filter(f).length;
  return [{all: orders.length, bad: n((r) => r.status === '入力不備'), before: n((r) => r.status === '発送日前'), ready: n((r) => r.status === '発送待ち'), done: n((r) => r.status === '発送済'),
    todo: n((r) => r.todo !== ''), neko: n((r) => r.todo.includes('ネコポス可否')), late: n((r) => /発送待ち\d/.test(r.todo)), track: n((r) => /追跡番号|発送ID/.test(r.todo)), mail: n((r) => r.todo.includes('メール未送信'))}];
}});
dash.calc('daily', {inputs: ['orders', 'sync'], title: '日別の注文数と発送数', description: '直近14日を日ごとに数えた件数', fn: (orders, sync) => {
  if (!sync.length) return [];
  const end = Date.parse(sync[0].today + 'T00:00:00Z');
  return Array.from({length: 14}, (_, i) => {
    const day = new Date(end - (13 - i) * 864e5).toISOString().slice(0, 10);
    return {day, orders: new Set(orders.filter((r) => r.order_date === day).map((r) => r.order)).size, shipped: orders.filter((r) => r.shipped === day).length};
  });
}});
const figure = (name, src, field) => dash.draw(name, (el) => { const d = dash.data(src); const r = d.status === 'ok' && d.data ? d.data[0] : null; el.textContent = r && r[field] != null ? (typeof r[field] === 'number' ? r[field].toLocaleString('ja-JP') : r[field]) : '—'; });
['all', 'bad', 'before', 'ready', 'done', 'todo', 'neko', 'late', 'track', 'mail'].forEach((k) => figure(k, 'counts', k));
['at', 'half', 'lost'].forEach((k) => figure(k, 'sync', k));
const md = (s) => s ? s.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1/$2/$3') : '';
const hits = () => {
  const q = state.q.trim().toLowerCase().normalize('NFKC');
  return dash.data('orders').data.filter((r) => (!state.st || r.status === state.st) && (!state.td || isTodo(r, state.td)) && (!state.m || r.method === state.m)
    && (!q || [r.id, r.items, r.tracking, r.tracking.replace(/-/g, '')].join(' ').toLowerCase().normalize('NFKC').includes(q)));
};
const rank = {'入力不備': 0, '発送待ち': 1, '発送日前': 2, '発送済': 3};
const cell = (v, c) => { const td = document.createElement('td'); td.textContent = v ?? ''; if (c) td.className = c; return td; };
dash.draw('rows', (el) => {
  const d = dash.data('orders');
  if (d.status !== 'ok') { el.replaceChildren(); return; }
  const list = hits().sort((a, b) => (a.todo === '') - (b.todo === '') || (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || String(b.shipped ?? '').localeCompare(String(a.shipped ?? '')) || a.id.localeCompare(b.id, 'ja', {numeric: true}));
  el.replaceChildren(...list.slice(0, 200).map((r) => {
    const tr = document.createElement('tr'); tr.dataset.key = encodeURIComponent(r.id);
    const st = cell('', 'nw'), dot = document.createElement('i');
    dot.className = 'gz-dot ' + ({'入力不備': 'bad', '発送待ち': 'wait', '発送済': 'done'}[r.status] || ''); st.append(dot, r.status);
    const tk = cell('', 'nw');
    if (r.tracking && /^https:\/\//.test(r.url)) { const a = document.createElement('a'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = r.tracking; tk.append(a); } else tk.textContent = r.tracking;
    tr.append(cell(r.id), st, cell(r.todo, r.todo ? 'warn' : ''), cell(r.items), cell(r.method, 'nw'), tk, cell(md(r.shipped), 'nw'), cell(md(r.start), 'nw'));
    ['発送ID', '状態', '要対応', '内容', '配送方法', '追跡番号', '発送日', '発送開始日'].forEach((l, i) => { tr.children[i].dataset.l = l; });
    return tr;
  }));
});
dash.draw('shown', (el) => { const d = dash.data('orders'); if (d.status !== 'ok') { el.textContent = '—'; return; } const n = hits().length; el.textContent = n > 200 ? n + '件のうち200件を表示しています。検索で絞り込んでください。' : n + '件を表示しています。要対応の荷物が上に並びます。'; });
dash.draw('daily', (el) => {
  const d = dash.data('daily');
  if (d.status !== 'ok' || !d.data) { el.replaceChildren(); return; }
  const max = Math.max(1, ...d.data.flatMap((r) => [r.orders, r.shipped]));
  el.setAttribute('role', 'img'); el.setAttribute('aria-label', '直近14日の注文数と発送した荷物数の棒グラフ');
  el.replaceChildren(...d.data.map((r) => {
    const g = document.createElement('div'), p = document.createElement('div'), s = document.createElement('span'); g.className = 'gz-day'; p.className = 'gz-pair';
    [r.orders, r.shipped].forEach((v, i) => { const b = document.createElement('i'); b.textContent = v || ''; b.style.setProperty('--h', v / max * 135 + 'px'); b.style.setProperty('--c', dash.colors[i]); p.append(b); });
    s.textContent = Number(r.day.slice(5, 7)) + '/' + Number(r.day.slice(8)); g.append(p, s); return g;
  }));
});
$$('.gz-key i').forEach((e) => { e.style.background = dash.colors[e.dataset.c]; });
dash.draw('need', (el) => {
  const d = dash.data('products');
  el.replaceChildren(...(d.status === 'ok' ? d.data : []).filter((r) => r.need > 0).sort((a, b) => b.need - a.need).slice(0, 20).map((r) => {
    const tr = document.createElement('tr'); tr.dataset.key = encodeURIComponent(r.code); tr.append(cell(r.product), cell(r.design, 'nw'), cell(r.need, 'n'), cell(r.ready, 'n')); return tr;
  }));
});
const notes = () => {
  const d = dash.data('orders'), p = dash.data('products'), ok = d.status === 'ok';
  $$('#gz-none').forEach((e) => { e.hidden = !(ok && !d.data.length); });
  $$('#gz-nohit').forEach((e) => { e.hidden = !(ok && d.data.length && !hits().length); });
  $$('#gz-err').forEach((e) => { e.hidden = d.status !== 'error'; });
  $$('#gz-noneed').forEach((e) => { e.hidden = !(p.status === 'ok' && !p.data.some((r) => r.need > 0)); });
};
const apply = () => {
  $$('[data-st]').forEach((b) => b.setAttribute('aria-pressed', String(!state.td && b.dataset.st === state.st)));
  $$('[data-td]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.td === state.td)));
  dash.draw('rows'); dash.draw('shown'); notes();
};
// スマホでは、押したあと一覧まで画面を送る
const toList = () => { if (matchMedia('(max-width:640px)').matches) $$('#parcels').forEach((e) => e.scrollIntoView({block: 'start'})); };
$$('[data-st]').forEach((b) => b.addEventListener('click', () => { state.st = b.dataset.st; state.td = ''; apply(); toList(); }));
$$('[data-td]').forEach((b) => b.addEventListener('click', () => { state.td = state.td === b.dataset.td ? '' : b.dataset.td; state.st = ''; apply(); if (state.td) toList(); }));
$$('#gz-q').forEach((e) => e.addEventListener('input', () => { state.q = e.value; apply(); }));
$$('#gz-m').forEach((e) => e.addEventListener('change', () => { state.m = e.value; apply(); }));
$$('#gz-clear').forEach((e) => e.addEventListener('click', () => { Object.assign(state, {st: '', td: '', q: '', m: ''}); $$('#gz-q,#gz-m').forEach((i) => { i.value = ''; }); apply(); }));
dash.onData(notes);

}
