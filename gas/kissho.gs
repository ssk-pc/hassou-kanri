/**
 * @OnlyCurrentDoc
 * 吉祥札 現地配送受付
 * スプレッドシート「吉祥札 現地配送受付」の「拡張機能」→「Apps Script」に貼り付けて使います。
 * お客様の画面からは登録だけ、管理画面からはパスワードで確認したときだけ読み書きできます。
 */
const TZ = 'Asia/Tokyo', LIST = '受付', CONF = '設定', RATE = '運賃表';
const ITEMS = { sho: ['小', 5000, 3000], chu: ['中', 7000, 5000], dai: ['大', 10000, 7000], toku: ['特大', 100000, 50000], cho: ['超特大', 300000, 150000] };
const SLOTS = ['指定なし', '午前中', '12時〜14時', '14時〜16時', '16時〜18時', '18時〜21時'];
const STATES = ['受付', 'ピッキング済', '発送済', '取消'];
const TEXT = { name: ['お名前', 60], zip: ['郵便番号', 8], pref: ['都道府県', 8], city: ['市区町村', 60], street: ['番地', 60], bldg: ['建物名', 60], tel: ['電話番号', 15], mail: ['メール', 100], slot: ['配達時間帯', 12], npToku: ['名入れ 特大', 300], npCho: ['名入れ 超特大', 300] };
const WORK = { day: ['配達希望日', 10], ship: ['発送日', 10], track: ['送り状番号', 20], csv: ['CSV作成日時', 16], size: ['梱包サイズ', 60], memo: ['メモ', 500] };
const HEAD = ['受付番号', '受付日時', '状態', '入金'].concat(vals_(TEXT)).concat(Object.keys(ITEMS).flatMap(k => [ITEMS[k][0] + ' お札あり', ITEMS[k][0] + ' お札なし']), ['初穂料', '送料', '合計', '個数口'], vals_(WORK), ['照合キー']);
const SETTINGS = [['受付状態', '受付中'], ['発送元 名称', '宗教法人妙厳寺 豊川稲荷'], ['発送元 郵便番号', '442-8538'], ['発送元 住所', '愛知県豊川市豊川町1番地'], ['発送元 電話番号', '0533-85-2030'], ['佐川 お客様コード', ''], ['送り状の品名', '縁起物（吉祥札）'], ['サーチャージ率（%）', ''], ['サーチャージ（円/個）', ''], ['運賃の消費税率（%）', '10'], ['梱包サイズ 小', ''], ['梱包サイズ 中', ''], ['梱包サイズ 大', ''], ['梱包サイズ 特大', ''], ['梱包サイズ 超特大', ''], ['配送手数料率（%）', '10']];

function vals_(o) { return Object.keys(o).map(k => o[k][0]); }
function onOpen() {
  SpreadsheetApp.getUi().createMenu('吉祥札')
    .addItem('管理画面のパスワードを設定', 'setPassword')
    .addItem('シートを準備', 'setup').addToUi();
}

/** 最初に1回動かす。シートと見出しを用意する。入力済みのデータは変えない */
function setup() {
  const b = SpreadsheetApp.getActive(); b.setSpreadsheetTimeZone(TZ);
  const s = b.getSheetByName(LIST) || b.insertSheet(LIST, 0);
  if (s.getLastRow() === 0) {
    if (s.getMaxColumns() < HEAD.length) s.insertColumnsAfter(s.getMaxColumns(), HEAD.length - s.getMaxColumns());
    s.getRange(1, 1, s.getMaxRows(), HEAD.length).setNumberFormat('@');
    s.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#b8142a').setFontColor('#ffffff');
    s.setFrozenRows(1);
  }
  const c = b.getSheetByName(CONF) || b.insertSheet(CONF);
  if (c.getLastRow() === 0) { c.getRange(1, 1, 30, 2).setNumberFormat('@'); c.getRange(1, 1, SETTINGS.length, 2).setValues(SETTINGS); c.setColumnWidth(1, 180).setColumnWidth(2, 320); }
}

function setPassword() {
  const ui = SpreadsheetApp.getUi(), r = ui.prompt('管理画面のパスワード', '10文字以上で決めてください。設定すると、開いている管理画面はすべてログアウトします。', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const pw = r.getResponseText().trim();
  if (pw.length < 10) { ui.alert('10文字以上にしてください。設定は変わっていません。'); return; }
  const salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({ salt: salt, hash: hash_(pw, salt), gen: Utilities.getUuid() });
  ui.alert('設定しました。管理画面を使う人にだけ伝えてください。');
}
function hash_(pw, salt) {
  let h = salt + pw;
  for (let i = 0; i < 300; i++) h = Utilities.base64Encode(Utilities.computeHmacSha256Signature(h + pw, salt, Utilities.Charset.UTF_8));
  return h;
}

/* ---------- 画面との受け渡し ---------- */
function doGet() { return out_({ ok: true, open: conf_()['受付状態'] === '受付中' }); }
function doPost(e) {
  try {
    const q = JSON.parse(e.postData.contents);
    if (q.a === 'order') return out_(order_(q.d || {}));
    if (q.a === 'login') return out_(login_(String(q.pw || '')));
    const cache = CacheService.getScriptCache(), gen = PropertiesService.getScriptProperties().getProperty('gen');
    if (!q.t || !gen || cache.get('t' + q.t) !== gen) return out_({ ok: false, login: true, error: 'ログインし直してください。' });
    if (q.a === 'list') return out_(list_());
    if (q.a === 'save') return out_(save_(q.rows || []));
    if (q.a === 'logout') { cache.remove('t' + q.t); return out_({ ok: true }); }
    throw no_('操作が正しくありません。');
  } catch (err) {
    if (!err.user) console.error(err);
    return out_({ ok: false, error: err.user ? err.message : '保存できませんでした。少し待ってからやり直してください。' });
  }
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function no_(m) { const e = new Error(m); e.user = true; return e; }

function login_(pw) {
  const p = PropertiesService.getScriptProperties().getProperties(), cache = CacheService.getScriptCache(), n = Number(cache.get('miss') || 0);
  if (!p.hash) throw no_('パスワードがまだ設定されていません。スプレッドシートの「吉祥札」メニューから設定してください。');
  if (n >= 15) throw no_('間違いが続いたため、10分ほど止めています。');
  if (hash_(pw.slice(0, 100), p.salt) !== p.hash) { cache.put('miss', String(n + 1), 600); Utilities.sleep(800); throw no_('パスワードが違います。'); }
  const t = Utilities.getUuid() + Utilities.getUuid();
  cache.put('t' + t, p.gen, 21600);
  return { ok: true, t: t };
}

/* ---------- お客様の受付 ---------- */
function clean_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max); }
function person_(d) {
  const o = {}; Object.keys(TEXT).forEach(k => { o[k] = clean_(d[k], TEXT[k][1]); });
  ['name', 'pref', 'city', 'street'].forEach(k => { if (!o[k]) throw no_(TEXT[k][0] + 'を入力してください。'); });
  if (!/^\d{3}-\d{4}$/.test(o.zip)) throw no_('郵便番号は7桁で入力してください。');
  if (!/^0\d{9,10}$/.test(o.tel.replace(/-/g, ''))) throw no_('電話番号を確認してください。');
  if (o.mail && !/^\S+@\S+\.\S+$/.test(o.mail)) throw no_('メールアドレスを確認してください。');
  if (SLOTS.indexOf(o.slot) < 0) throw no_('配達時間帯を選んでください。');
  return o;
}
function order_(d) {
  if (d.hp) return { ok: true, no: '-' };
  if (conf_()['受付状態'] !== '受付中') throw no_('ただいま受付を停止しています。会場の係にお声がけください。');
  const key = clean_(d.key, 40); if (!/^[0-9a-f-]{20,40}$/.test(key)) throw no_('画面を開き直してください。');
  const p = person_(d), n = {}; let goods = 0, count = 0, big = false;
  Object.keys(ITEMS).forEach(k => ['a', 'b'].forEach((o, i) => {
    const q = Math.floor(Number((d.items || {})[k + o]) || 0); if (q < 0 || q > 99) throw no_('数を確認してください。');
    n[k + o] = q; goods += q * ITEMS[k][i + 1]; count += q; if (q && k !== 'sho' && k !== 'chu') big = true;
  }));
  if (!count) throw no_('吉祥札を選んでください。');
  [['toku', 'npToku'], ['cho', 'npCho']].forEach(x => { const has = n[x[0] + 'a'] + n[x[0] + 'b']; if (has && !p[x[1]]) throw no_('名入れするお名前を入力してください。'); if (!has) p[x[1]] = ''; });
  const cache = CacheService.getScriptCache(), done = cache.get('k' + key); if (done) return JSON.parse(done);
  const min = 'm' + Math.floor(Date.now() / 60000), used = Number(cache.get(min) || 0); if (used >= 60) throw no_('混み合っています。1分ほど待ってからもう一度押してください。');
  cache.put(min, String(used + 1), 120);
  const ship = big ? 0 : 1000, lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw no_('混み合っています。もう一度押してください。');
  try {
    const s = sheet_(), last = s.getLastRow(), kc = HEAD.length;
    if (last > 1) { const at = s.getRange(2, kc, last - 1, 1).getValues().findIndex(r => r[0] === key); if (at >= 0) { const r = s.getRange(at + 2, 1, 1, kc).getValues()[0]; return { ok: true, no: r[0], goods: Number(r[HEAD.indexOf('初穂料')]), ship: Number(r[HEAD.indexOf('送料')]), total: Number(r[HEAD.indexOf('合計')]) }; } }
    const props = PropertiesService.getScriptProperties(), seq = Number(props.getProperty('seq') || 0) + 1; props.setProperty('seq', String(seq));
    const o = { '受付番号': 'K' + ('000' + seq).slice(-Math.max(4, String(seq).length)), '受付日時': Utilities.formatDate(new Date(), TZ, 'yyyy/MM/dd HH:mm'), '状態': '受付', '入金': '', '初穂料': goods, '送料': ship, '合計': goods + ship, '個数口': 1, '照合キー': key };
    Object.keys(TEXT).forEach(k => { o[TEXT[k][0]] = p[k]; });
    Object.keys(ITEMS).forEach(k => { o[ITEMS[k][0] + ' お札あり'] = n[k + 'a'] || ''; o[ITEMS[k][0] + ' お札なし'] = n[k + 'b'] || ''; });
    s.getRange(last + 1, 1, 1, kc).setNumberFormat('@').setValues([HEAD.map(h => cell_(o[h]))]);
    SpreadsheetApp.flush();
    const res = { ok: true, no: o['受付番号'], goods: goods, ship: ship, total: goods + ship }; cache.put('k' + key, JSON.stringify(res), 21600);
    return res;
  } finally { lock.releaseLock(); }
}
/** 先頭が = などの入力を、計算式ではなく文字として残す */
function cell_(v) { v = String(v === undefined || v === null ? '' : v); return v ? "'" + v : ''; }

/* ---------- 管理画面 ---------- */
function sheet_() { const s = SpreadsheetApp.getActive().getSheetByName(LIST); if (!s || s.getRange(1, 1, 1, HEAD.length).getValues()[0].join() !== HEAD.join()) throw no_('「受付」シートの見出しが変わっています。元に戻してください。'); return s; }
function conf_() { const s = SpreadsheetApp.getActive().getSheetByName(CONF), o = {}; if (s) s.getDataRange().getDisplayValues().forEach(r => { o[r[0]] = String(r[1] || '').trim(); }); return o; }
const num_ = v => { const n = Number(String(v || '').normalize('NFKC').replace(/[^0-9.]/g, '')); return isFinite(n) ? n : 0; };
/** 契約運賃は「運賃表」シートから読む。金額をこのプログラムには書かない */
function rate_(c) {
  const s = SpreadsheetApp.getActive().getSheetByName(RATE), v = s ? s.getRange(1, 1, Math.max(2, s.getLastRow()), 13).getDisplayValues() : [], t = {}, size = {};
  v.slice(2).forEach(r => { if (!/^\d+$/.test(r[0])) return; v[1].forEach((prefs, i) => { if (i) prefs.split(',').forEach(p => { if (p.trim() && num_(r[i])) (t[p.trim()] = t[p.trim()] || {})[r[0]] = num_(r[i]); }); }); });
  Object.keys(ITEMS).forEach(k => { size[k] = num_(c['梱包サイズ ' + ITEMS[k][0]]) || ''; });
  return { t: t, pct: num_(c['サーチャージ率（%）']), yen: num_(c['サーチャージ（円/個）']), set: !!(c['サーチャージ率（%）'] || c['サーチャージ（円/個）']), tax: c['運賃の消費税率（%）'] ? num_(c['運賃の消費税率（%）']) : 10, size: size, fee: num_(c['配送手数料率（%）']) };
}
function list_() {
  const s = sheet_(), n = s.getLastRow() - 1, c = conf_(), at = h => HEAD.indexOf(h);
  const rows = n < 1 ? [] : s.getRange(2, 1, n, HEAD.length).getDisplayValues().filter(r => r[0]).map(r => {
    const o = { no: r[0], at: r[1], state: r[2], paid: r[3] === '入金済', goods: Number(r[at('初穂料')]) || 0, ship_: Number(r[at('送料')]) || 0, total: Number(r[at('合計')]) || 0, boxes: Number(r[at('個数口')]) || 1, items: {} };
    Object.keys(TEXT).forEach(k => { o[k] = r[at(TEXT[k][0])]; }); Object.keys(WORK).forEach(k => { o[k] = r[at(WORK[k][0])]; });
    Object.keys(ITEMS).forEach(k => ['あり', 'なし'].forEach((x, i) => { const q = Number(r[at(ITEMS[k][0] + ' お札' + x)]) || 0; if (q) o.items[k + 'ab'[i]] = q; }));
    return o;
  });
  return { ok: true, rows: rows, rate: rate_(c), cfg: { name: c['発送元 名称'] || '', zip: c['発送元 郵便番号'] || '', addr: c['発送元 住所'] || '', tel: c['発送元 電話番号'] || '', code: (c['佐川 お客様コード'] || '').replace(/\D/g, ''), goods: c['送り状の品名'] || '' } };
}
function save_(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw no_('保存する受付がありません。');
  const lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) throw no_('ほかの人が保存中です。もう一度押してください。');
  try {
    const s = sheet_(), v = s.getRange(1, 1, s.getLastRow(), HEAD.length).getDisplayValues(), at = {}; v.forEach((r, i) => { if (i) at[r[0]] = i; });
    const plan = rows.map(x => {
      const i = at[x.no], set = x.set || {}, o = {}; if (!i) throw no_(x.no + ' が見つかりません。');
      if (Object.keys(TEXT).some(k => k in set)) { const cur = {}; Object.keys(TEXT).forEach(k => { cur[k] = k in set ? set[k] : v[i][HEAD.indexOf(TEXT[k][0])]; }); const p = person_(cur); Object.keys(TEXT).forEach(k => { if (k in set) o[TEXT[k][0]] = p[k]; }); }
      Object.keys(WORK).forEach(k => { if (k in set) o[WORK[k][0]] = clean_(set[k], WORK[k][1]); });
      ['day', 'ship'].forEach(k => { if (set[k] && !/^\d{4}-\d{2}-\d{2}$/.test(set[k])) throw no_('日付を確認してください。'); });
      if (set.track && !/^\d{10,14}$/.test(set.track)) throw no_(x.no + ': 送り状番号は数字だけで入力してください。');
      if (set.size && !/^\d{2,3}(\+\d{2,3})*$/.test(set.size)) throw no_('梱包サイズは 140 や 140+100 のように入力してください。');
      if ('state' in set) { if (STATES.indexOf(set.state) < 0) throw no_('状態を確認してください。'); o['状態'] = set.state; }
      if ('paid' in set) o['入金'] = set.paid ? '入金済' : '';
      if ('boxes' in set) { const b = Number(set.boxes); if (!(b >= 1 && b <= 50)) throw no_('個数口を確認してください。'); o['個数口'] = Math.floor(b); }
      return { i: i, o: o };
    });
    plan.forEach(p => { Object.keys(p.o).forEach(h => { v[p.i][HEAD.indexOf(h)] = String(p.o[h]); }); s.getRange(p.i + 1, 1, 1, HEAD.length).setValues([v[p.i].map(cell_)]); });
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return list_();
}
