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
  if (/^https:\/\/docs\.google\.com\//.test(DATA.sheet || '')) {
    document.getElementById('gz-sheet').href = DATA.sheet;
    // Links are constructed only after the existing encrypted data is unlocked. No sheet ID or document URLs are published.
    for (const [id, gid] of [['pk-export', 1863240103], ['pk-ocs-csv', 1863240104]]) {
      const el = document.getElementById(id), u = new URL(DATA.sheet);
      u.search = ''; u.hash = 'gid=' + gid; el.href = u.href; el.hidden = false;
    }
  }
  if (/^https:\/\/script\.google\.com\//.test(DATA.work || '')) { const w = document.getElementById('gz-work'); w.href = DATA.work; document.getElementById('work').hidden = false; }

const $$ = (s) => document.querySelectorAll(s);
const state = {st: '', td: '', q: '', m: ''};
const isTodo = (r, k) => k === '入力不備' ? r.status === '入力不備' : k === '追跡番号' ? /追跡番号|発送ID/.test(r.todo) : k === '発送待ち' ? /発送待ち\d/.test(r.todo) : r.todo.includes(k);
dash.calc('counts', {inputs: ['orders'], title: '状態ごとの荷物数', description: '荷物の一覧から数えた件数', fn: (orders) => {
  const n = (f) => orders.filter(f).length;
  return [{all: orders.length, bad: n((r) => r.status === '入力不備'), before: n((r) => r.status === '発送日前'), stock: n((r) => r.status === '入荷待ち'), slow: n((r) => r.todo.includes('入荷予定日')), ready: n((r) => r.status === '発送待ち'), done: n((r) => r.status === '発送済'),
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
['all', 'bad', 'before', 'stock', 'slow', 'ready', 'done', 'todo', 'neko', 'late', 'track', 'mail'].forEach((k) => figure(k, 'counts', k));
['at', 'half', 'lost'].forEach((k) => figure(k, 'sync', k));
const md = (s) => s ? s.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1/$2/$3') : '';
const hits = () => {
  const q = state.q.trim().toLowerCase().normalize('NFKC');
  return dash.data('orders').data.filter((r) => (!state.st || r.status === state.st) && (!state.td || isTodo(r, state.td)) && (!state.m || r.method === state.m)
    && (!q || [r.id, r.items, r.tracking, r.tracking.replace(/-/g, '')].join(' ').toLowerCase().normalize('NFKC').includes(q)));
};
const rank = {'入力不備': 0, '発送待ち': 1, '発送日前': 2, '入荷待ち': 3, '発送済': 4};
const cell = (v, c) => { const td = document.createElement('td'); td.textContent = v ?? ''; if (c) td.className = c; return td; };
dash.draw('rows', (el) => {
  const d = dash.data('orders');
  if (d.status !== 'ok') { el.replaceChildren(); return; }
  const list = hits().sort((a, b) => (a.todo === '') - (b.todo === '') || (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || String(b.shipped ?? '').localeCompare(String(a.shipped ?? '')) || a.id.localeCompare(b.id, 'ja', {numeric: true}));
  el.replaceChildren(...list.slice(0, 200).map((r) => {
    const tr = document.createElement('tr'); tr.dataset.key = encodeURIComponent(r.id);
    const st = cell('', 'nw'), dot = document.createElement('i');
    dot.className = 'gz-dot ' + ({'入力不備': 'bad', '発送待ち': 'wait', '入荷待ち': 'stock', '発送済': 'done'}[r.status] || ''); st.append(dot, r.status);
    const tk = cell('', 'nw');
    if (r.tracking && /^https:\/\//.test(r.url)) { const a = document.createElement('a'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = r.tracking; tk.append(a); } else tk.textContent = r.tracking;
    tr.append(cell(r.id), st, cell(r.todo, r.todo ? 'warn' : ''), cell(r.items), cell(r.method, 'nw'), tk, cell(md(r.shipped), 'nw'), cell(md(r.start) + (r.status === '入荷待ち' ? ' 入荷予定' : ''), 'nw'));
    const pb = document.createElement('button'); pb.type = 'button'; pb.className = 'pb'; pb.textContent = '印刷'; pb.setAttribute('aria-label', '注文' + r.order + 'の注文票を印刷'); pb.onclick = () => window.printOrder(r.order); const pt = document.createElement('td'); pt.append(pb); tr.append(pt);
    ['発送ID', '状態', '要対応', '内容', '配送方法', '追跡番号', '発送日', '発送開始日'].forEach((l, i) => { tr.children[i].dataset.l = l; });
    return tr;
  }));
});
const waiting = () => { const d = dash.data('orders'); return d.status === 'ok' ? d.data.filter((r) => r.status === '入荷待ち') : []; };
dash.draw('arrive', (el) => {
  const w = waiting(); document.getElementById('arrive').hidden = !w.length; if (!w.length) return;
  const day = w[0].start ? w[0].start.replace(/^\d+-0?(\d+)-0?(\d+)$/, '$1/$2') + 'ごろの入荷予定です。' : '';
  el.textContent = w.length + '件の荷物が待っています。' + day + '入荷するまで、ピッキングと送り状には出ません。';
});
dash.draw('arrivelist', (el) => {
  const d = dash.data('products'), list = d.status === 'ok' ? d.data.filter((r) => r.stock > 0 && r.kind !== '非売品') : [];
  el.textContent = list.length ? '必要な数：' + list.map((r) => r.product + ' ' + r.design + ' ' + r.stock + '点').join('、') + '（付属のクリアファイルも同じ柄を用意）' : '';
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
const shut = new Set(), opened = new Set();
let allOpen = false;
dash.draw('short', (el) => {
  const p = dash.data('products'), o = dash.data('orders'); if (p.status !== 'ok' || o.status !== 'ok') return;
  const goods = p.data.filter((r) => r.kind !== '非売品'), low = p.data.filter((r) => r.left < 0), known = p.data.some((r) => r.inv != null);
  el.textContent = '注文は' + new Set(o.data.map((r) => r.order)).size + '件、商品は合計' + goods.reduce((a, r) => a + r.need + r.done, 0).toLocaleString('ja-JP') + '点です。' + (low.length ? '在庫が足りない商品：' + low.map((r) => r.product + ' ' + r.design + '（' + -r.left + '点不足）').join('、') : known ? '在庫が足りない商品はありません。' : '入庫数はまだ入力されていません。');
});
dash.draw('prod', (el) => {
  const d = dash.data('products'), rows = d.status === 'ok' ? d.data : [];
  const add = (list) => list.reduce((a, r) => [a[0] + r.need + r.done, a[1] + r.done, a[2] + r.need, r.inv == null ? a[3] : (a[3] || 0) + r.inv, r.left == null ? a[4] : (a[4] || 0) + r.left], [0, 0, 0, null, null]);
  const line = (first, nums, cls) => { const tr = document.createElement('tr'); tr.className = cls; tr.append(first, ...nums.map((n) => cell(n == null ? '—' : n.toLocaleString('ja-JP'), n < 0 ? 'n minus' : 'n'))); return tr; };
  const out = rows.length ? [line(cell('合計（非売品を除く）'), add(rows.filter((r) => r.kind !== '非売品')), 'g z')] : [];
  [...new Set(rows.map((r) => r.product))].forEach((p) => {
    const list = rows.filter((r) => r.product === p), on = allOpen ? !shut.has(p) : opened.has(p);
    const td = cell(''), b = document.createElement('button'); b.type = 'button'; b.textContent = p; b.setAttribute('aria-expanded', String(on));
    b.onclick = () => { const s = allOpen ? shut : opened; if (s.has(p)) s.delete(p); else s.add(p); dash.draw('prod'); };
    td.append(b); out.push(line(td, add(list), 'g'));
    if (on) list.forEach((r) => { const tr = line(cell(r.design), [r.need + r.done, r.done, r.need, r.inv ?? null, r.left ?? null], 'd'); tr.dataset.key = encodeURIComponent(r.code); out.push(tr); });
  });
  el.replaceChildren(...out);
});
$$('#gz-open').forEach((b) => b.addEventListener('click', () => { allOpen = !allOpen; shut.clear(); opened.clear(); b.setAttribute('aria-pressed', String(allOpen)); dash.draw('prod'); }));
const notes = () => {
  const d = dash.data('orders'), ok = d.status === 'ok';
  $$('#gz-none').forEach((e) => { e.hidden = !(ok && !d.data.length); });
  $$('#gz-nohit').forEach((e) => { e.hidden = !(ok && d.data.length && !hits().length); });
  $$('#gz-err').forEach((e) => { e.hidden = d.status !== 'error'; });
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
  // ---- ピッキングと印刷（GitHub版だけの機能） ----
  {
    const $ = (id) => document.getElementById(id);
    const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k != null && k !== '')); return e; };
    const en = Object.fromEntries((DATA.english || []).map((r) => [r.ja, r.en]));
    const pos = Object.fromEntries(DATA.products.map((p, i) => [p.code, i])), prod = Object.fromEntries(DATA.products.map((p) => [p.code, p]));
    const parcel = Object.fromEntries(DATA.orders.map((o) => [o.id, o]));
    const inspection = (l) => /マグカップ|タンブラー/.test(l.product || '');
    const exportHint = (l) => inspection(l) ? '検査資料あり・要確認' : '';
    const day = DATA.sync[0] ? DATA.sync[0].today : '';
    const jp = (s) => s ? s.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1/$2/$3') : '';
    // 非売品も1行として数える
    const expand = (list) => list.flatMap((l) => [l, ...l.gifts.map((g) => ({ id: l.id, order: l.order, code: g, product: prod[g] ? prod[g].product : g, design: prod[g] ? prod[g].design : '', qty: l.qty, gift: true }))]);
    const merge = (list) => { const m = new Map(); list.forEach((l) => { const k = l.id + '|' + l.code; if (m.has(k)) m.get(k).qty += l.qty; else m.set(k, { ...l }); }); return [...m.values()].sort((a, b) => (pos[a.code] ?? 999) - (pos[b.code] ?? 999)); };
    const target = () => { const ok = $('pk-all').checked ? ['発送待ち', '発送日前'] : ['発送待ち']; return DATA.lines.filter((l) => parcel[l.id] && ok.includes(parcel[l.id].status) && (!$('pk-sea').checked || parcel[l.id].area === '海外')); };
    const totals = () => {
      const m = new Map();
      merge(expand(target())).forEach((l) => { if (!m.has(l.code)) m.set(l.code, { ...l, qty: 0, to: [] }); const t = m.get(l.code); t.qty += l.qty; t.to.push(l.id + '×' + l.qty); });
      return [...m.values()];
    };
    const KEY = 'ssk-pick'; let marks = {};
    try { marks = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* 保存できない端末 */ }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(marks)); } catch (e) { /* 表示は続ける */ } };
    const draw = () => {
      const list = totals(), orders = [...new Set(target().map((l) => l.order))];
      $('pk-sum').textContent = list.length ? orders.length + '注文、' + list.length + '種類、合計' + list.reduce((a, l) => a + l.qty, 0) + '点（非売品を含む）' : '対象の注文はありません。';
      $('pk-slips').textContent = '注文票をまとめて印刷（' + orders.length + '枚）';
      $('pk-slips').disabled = $('pk-list').disabled = !list.length;
      $('pk-rows').replaceChildren(...list.map((l) => {
        // 数量か配り先が変わったら、印は自動で外れる
        const sig = l.to.join('、'), on = marks[l.code] === sig;
        const box = h('input'); box.type = 'checkbox'; box.checked = on; box.setAttribute('aria-label', l.product + ' ' + l.design + 'を集めた');
        const tr = h('tr', on ? 'on' : '', h('td', '', box), h('td', '', h('b', '', l.product), h('br'), l.design, exportHint(l) && h('small', '', exportHint(l))), h('td', 'n q', String(l.qty)), h('td', '', sig));
        tr.onclick = () => { if (marks[l.code] === sig) delete marks[l.code]; else marks[l.code] = sig; save(); draw(); };
        return tr;
      }));
    };
    const table = (heads, rows) => h('table', '', h('thead', '', h('tr', '', ...heads.map((x) => h('th', '', ...[].concat(x))))), h('tbody', '', ...rows));
    const slip = (order) => {
      const parcels = DATA.orders.filter((o) => o.order === order), sea = parcels.some((p) => p.area === '海外');
      const L = (ja, e) => sea ? [ja, h('small', '', e)] : [ja];
      const lines = merge(expand(DATA.lines.filter((l) => l.order === order)));
      const name = (l) => { const a = [l.product, l.design].filter(Boolean).join('　'); return sea ? [a, h('small', '', [en[l.product] || l.product, en[l.design] || l.design].join(' - ')), exportHint(l) && h('small', '', exportHint(l))] : [a]; };
      const field = (ja, e, v) => h('div', 'f', h('span', '', ...L(ja, e)), h('b', '', ...[].concat(v || '')));
      // 商品と非売品を分けて数える。箱に入れる実際の数と合わせるため
      const count = (ls) => {
        const n = ls.filter((l) => !l.gift).reduce((a, l) => a + l.qty, 0), g = ls.filter((l) => l.gift).reduce((a, l) => a + l.qty, 0);
        const ja = g ? '商品' + n + '＋非売品' + g + '＝計' + (n + g) + '点' : n + '点';
        return sea ? [ja, h('small', '', g ? 'Items ' + n + ' + Free gifts ' + g + ' = ' + (n + g) : 'Total ' + n)] : [ja];
      };
      const p0 = parcels[0] || {};
      return h('div', 'a4', h('div', 'in',
        h('div', 'top', h('div', '', h('h1', '', sea ? '注文票 / Order Slip' : '注文票'), h('div', 'no', h('span', '', ...L('注文番号', 'Order No.')), h('b', '', order))), h('div', 'from', DATA.sender ? DATA.sender.ja : '', sea && DATA.sender ? h('small', '', DATA.sender.en) : '')),
        h('div', 'fs', field('注文日', 'Order date', jp(p0.order_date)), field('お名前', 'Name', ''), field('合計点数', 'Total items', count(lines))),
        ...parcels.map((p) => h('section', '',
          h('h2', '', p.id, h('span', '', ...L('配送方法 ' + p.method, 'Carrier: ' + ({ 'ネコポス': 'Yamato Nekopos', '佐川急便': 'Sagawa Express' }[p.method] || p.method))), h('span', '', ...L('追跡番号 ' + (p.tracking || '＿＿＿＿＿＿＿＿'), 'Tracking No.')), p.shipped ? h('span', '', ...L('発送日 ' + jp(p.shipped), 'Shipped on')) : '', h('span', 'cnt', ...count(lines.filter((l) => l.id === p.id)).map((x, i) => i ? x : 'この荷物：' + x)), p.status === '入荷待ち' ? h('span', 'hold', ...L('入荷待ち（' + jp(p.start).replace(/^\d+\//, '') + 'ごろ）後日発送', 'Ships later')) : ''),
          table([L('確認', 'Check'), L('商品', 'Item'), L('商品コード', 'Code'), L('数量', 'Qty')], lines.filter((l) => l.id === p.id).map((l) => h('tr', '', h('td', 'c', '□'), h('td', '', ...name(l)), h('td', 'code', l.code), h('td', 'q', String(l.qty)))))
        )),
        sea ? h('div', '', h('b', '', 'OCS海外発送：□ AWB　□ Invoice　□ 付随書類の確認'), h('small', '', '発送IDを「海外ピッキング・添付書類（SSK側）」で選択し、対象商品の試験報告書・補足証明書を開いて印刷。税関申告・添付内容は仕向国別に確認。')) : '',
        h('div', 'work', h('span', '', ...L('検品者 ＿＿＿＿＿＿', 'Checked by')), h('span', '', ...L('検品日 ＿＿＿＿＿＿', 'Date')), ...parcels.filter((p) => /未入力|ネコポス可否/.test(p.todo)).map((p) => h('span', '', '要確認：' + p.id + ' ' + p.todo.split('、').filter((x) => !/^発送待ち/.test(x)).join('、'))), parcels[0] && parcels[0].other ? h('span', '', '同じ方の別注文：' + parcels[0].other) : ''),
      ));
    };
    const listPage = () => h('div', 'a4', h('div', 'in',
      h('div', 'top', h('div', '', h('h1', '', '集品表')), h('div', 'from', jp(day) + ' 取り込み分')), h('p', '', $('pk-sum').textContent),
      table(['集めた', '商品', '柄', '数量', '振り分け（発送ID×個数）'], totals().map((l) => h('tr', '', h('td', 'c', '□'), h('td', '', l.product, exportHint(l) && h('small', '', exportHint(l))), h('td', '', l.design), h('td', 'q', String(l.qty)), h('td', '', l.to.join('、')))))));
    // A4の1ページに収まるまで文字を小さくする。読めない大きさになる場合だけ次のページへ続ける
    const fit = (page, min) => { const box = page.firstChild; let s = 15; for (; s >= min; s -= 0.5) { box.style.fontSize = s + 'px'; if (box.offsetHeight <= page.clientHeight) return true; } page.classList.add('long'); box.style.fontSize = Math.max(min, 9) + 'px'; return false; };
    const print = (pages, title, min) => {
      const sheet = $('sheet'); sheet.replaceChildren(...pages); sheet.hidden = false; pages.forEach((p) => fit(p, min));
      const old = document.title; document.title = title;
      addEventListener('afterprint', () => { document.title = old; }, { once: true });
      window.print();
    };
    window.printOrder = (order) => print([slip(order)], '注文票_' + order, 6.5);
    $('pk-slips').onclick = () => print([...new Set(target().map((l) => l.order))].map(slip), '注文票_' + day, 6.5);
    $('pk-list').onclick = () => print([listPage()], '集品表_' + day, 8);
    $('pk-reset').onclick = () => { marks = {}; save(); draw(); };
    $('pk-all').onchange = $('pk-sea').onchange = draw;
    draw();
  }

}
