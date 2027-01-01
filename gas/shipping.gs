/**
 * 発送作業と発送メール
 * このファイル1つを、スプレッドシートの「拡張機能」→「Apps Script」に貼り付けて使います。
 * 設定・文面・英語名は、すべてスプレッドシート側で変更できます。
 */
const SHEET = { set: '設定・使い方', order: '購入情報入力', list: '発送一覧', input: '発送入力', item: '商品リスト', text: 'メール文面', en: '英語表記', exportDocs: '海外発送書類管理', exportPick: '海外ピッキング・添付書類' };
const TZ = 'Asia/Tokyo';
const COL = { stamp: '追跡番号の入力日時', csv: '送り状CSV作成日時' };

function onOpen() {
  SpreadsheetApp.getUi().createMenu('発送作業')
    .addItem('発送作業の画面を開く', 'openPage')
    .addSeparator()
    .addItem('発送メールの送信対象を確認', 'checkTargets')
    .addItem('発送メールを今すぐ送る', 'sendAll')
    .addSeparator()
    .addItem('翌朝9時の自動送信を始める', 'startAuto')
    .addItem('自動送信を止める', 'stopAuto')
    .addToUi();
}
function openPage() { SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(PAGE_HTML).setWidth(1100).setHeight(720), '発送作業'); }
function doGet() { return HtmlService.createHtmlOutput(PAGE_HTML).setTitle('発送作業').addMetaTag('viewport', 'width=device-width, initial-scale=1'); }

/** シートに直接入力したときも、追跡番号の入力日時を残す */
function onEdit(e) {
  const s = e.range.getSheet();
  if (base_(s) !== SHEET.input) return;
  const h = header_(s), b = h.indexOf('追跡番号') + 1, m = h.indexOf('メール送信日時') + 1, t = h.indexOf(COL.stamp) + 1;
  if (!b || !m || !t || e.range.getColumn() > b || e.range.getLastColumn() < b) return;
  const first = Math.max(2, e.range.getRow()), n = e.range.getLastRow() - first + 1;
  if (n < 1) return;
  const no = s.getRange(first, b, n, 1).getValues(), sent = s.getRange(first, m, n, 1).getValues(), r = s.getRange(first, t, n, 1), now = new Date();
  r.setValues(r.getValues().map((v, i) => [sent[i][0] !== '' ? v[0] : no[i][0] === '' ? '' : now]));
}

/* ---------- 発送作業の画面 ---------- */

function pageData() {
  const cfg = settings_(), en = dictionary_(), items = {}, dest = {}, lines = {}, input = {}, docs = {};
  // The documents and identities remain in the permissions-protected spreadsheet; no private URLs are in source code.
  const book = SpreadsheetApp.getActive(), ext = book.getSheets().find(s => base_(s) === SHEET.exportDocs), pick = book.getSheets().find(s => base_(s) === SHEET.exportPick);
  if (ext) table_(ext).forEach(r => { const id = String(r['発送ID（選択）'] || ''); if (id && !docs[id]) docs[id] = r; });
  table_(sheet_(SHEET.item)).forEach(r => { if (r['商品コード'] !== '') items[String(r['商品コード'])] = r; });
  table_(sheet_(SHEET.order)).forEach(r => {
    const no = String(r['注文番号＊']); if (!no) return;
    if (!dest[no]) dest[no] = r;
    const id = String(r['発送ID']), code = String(r['商品コード']), n = Number(r['数量＊']) || 0; if (!id || !code) return;
    const list = lines[id] = lines[id] || [];
    list.push(line_(code, n, items, en, false));
    String(r['同梱する非売品'] || '').split(',').map(x => x.trim()).filter(Boolean).forEach(g => list.push(line_(g, n, items, en, true)));
  });
  table_(sheet_(SHEET.input)).forEach(r => { const id = String(r['発送ID']); if (id && !input[id]) input[id] = r; });
  const parcels = table_(sheet_(SHEET.list)).filter(r => r['発送ID'] !== '').map(r => {
    const id = String(r['発送ID']), d = dest[String(r['注文番号'])] || {}, i = input[id] || {}, s = k => String(d[k] === undefined ? '' : d[k]).trim();
    return {
      id: id, order: String(r['注文番号']), status: String(r['状態']), method: String(r['配送方法']), check: String(r['確認'] || ''), start: ymd_(r['発送開始日']),
      name: String(r['氏名']).trim(), zip: String(r['郵便番号']).trim(), pref: s('都道府県＊／州'), addr: s('市区町村・番地＊'), bldg: s('建物名・部屋番号'),
      country: String(r['国']), tel: String(r['電話番号']).trim(), mail: String(r['メール']).trim(), qty: Number(r['点数']) || 0, lines: lines[id] || [], other: String(r['同じ方の別注文'] || ''),
      no: String(r['追跡番号'] || ''), date: ymd_(r['発送日']), mailed: stamp_(i['メール送信日時']), entered: stamp_(i[COL.stamp]), csv: stamp_(i[COL.csv]), fixed: !!i['配送方法の変更'],
      customs: r['配送方法'] === 'OCS' ? customs_(docs[id] || {}) : {},
      warn: i['追跡番号'] !== undefined && i['追跡番号'] !== '' && i['入力チェック'] !== 'OK' ? String(i['入力チェック'] || '') : ''
    };
  });
  // 壊れ物の商品は「設定・使い方」の「壊れ物注意の商品」（カンマ区切り）で変えられる
  const fragile = String(cfg['壊れ物注意の商品'] || 'マグカップ,タンブラー').split(/[,、，\n]/).map(x => x.trim()).filter(Boolean).map(x => x.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')), fragileRe = new RegExp(fragile.join('|'));
  const waiting = {}; parcels.forEach(p => { if (p.id.endsWith('-B') && !p.no) waiting[p.order] = true; });
  parcels.forEach(p => { p.rule = docRule_(p.method, p.country, p.lines, cfg); p.pack = packFor_(p, fragileRe); p.later = p.id.endsWith('-A') && !!waiting[p.order]; });
  return {
    exportPick: pick ? book.getUrl().split('#')[0] + '#gid=' + pick.getSheetId() : '',
    today: ymd_(new Date()), title: SpreadsheetApp.getActive().getName(), parcels: parcels, live: cfg['送信モード'] === '本番', testTo: String(cfg['テスト送信先'] || ''), auto: autoOn_(), eta: ymd_(cfg['御朱印の入荷予定日（目安）']), arrived: ymd_(cfg['御朱印の入荷日']),
    cfg: {
      name: String(cfg['発送元（日本語）'] || ''), zip: String(cfg['発送元 郵便番号'] || ''), addr: String(cfg['発送元 住所'] || ''), tel: String(cfg['発送元 電話番号'] || ''),
      yCode: digits_(cfg['ヤマト 請求先顧客コード']), yClass: digits_(cfg['ヤマト 請求先分類コード']), yFare: digits_(cfg['ヤマト 運賃管理番号']), sCode: digits_(cfg['佐川 お客様コード']),
      goods: String(cfg['送り状の品名（グッズ）'] || ''), goshuin: String(cfg['送り状の品名（御朱印）'] || '')
    }
  };
}
function line_(code, n, items, en, gift) {
  const p = items[code] || {}, a = String(p['商品'] || code), b = String(p['柄名'] || '');
  const raw = gift ? p['非売品 税関評価単価（USD）'] : p['海外販売価格（USD）'];
  const priceUSD = positive_(raw);
  const confirmed = String(p['HSコード確定（6桁）'] || '').trim();
  return { code: code, name: a, design: b, en: String(p['輸出用英語品名'] || '') || (en[a] ? en[a] + (en[b] ? ' - ' + en[b] : '') : ''), qty: n, price: gift ? '' : positive_(p['上代（円）']), priceUSD: priceUSD, material: String(p['素材'] || ''), gift: gift, goshuin: p['区分'] === '御朱印',
    origin: String(p['原産国 (COO)'] || ''), hs: /^\d{6}$/.test(confirmed) ? confirmed : '', hsCandidate: String(p['HSコード候補（未確定）'] || ''), net: positive_(p['単品正味重量(g)']),
    report: String(p['試験報告書番号'] || ''), reportURL: String(p['検査・参考資料URL'] || ''), certURL: String(p['署名済・補足証明書URL'] || '')
  };
}
function positive_(v) { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : ''; }
function customs_(r) {
  return { invoice:String(r['Commercial Invoice PDF URL'] || ''), packing:String(r['Packing List PDF URL'] || ''), other:String(r['検査/規制資料URL'] || ''), awb:String(r['OCS運送状URL'] || ''), proof:String(r['輸出証明・許可書URL'] || ''), terms:String(r['関税負担条件'] || ''), value:positive_(r['申告総額 USD（確認済）']), weight:positive_(r['梱包総重量(g)']), packs:positive_(r['梱包数（確認済）']), attached:String(r['付随書類の有無（確認済）'] || ''), importer:String(r['輸入者税番号等（必要時）'] || ''), status:String(r['書類準備状況'] || ''), note:String(r['備考'] || '') };
}

/* ---------- 梱包資材の目安と想定重量 ----------
 * 寸法(mm)は包装込みの想定、重量(g)は商品1点の正味と個包装。実物を量ったら、正味重量は「商品リスト」の「単品正味重量(g)」を直せばそちらを使う。 */
const PACK_ITEMS = {
  '手拭い': [215, 115, 6, 40, 4], 'トートバッグ 小': [200, 190, 14, 150, 5], 'トートバッグ 大': [230, 215, 16, 200, 6],
  'タンブラー①': [215, 90, 90, 300, 60], 'タンブラー②': [180, 95, 95, 320, 60], 'マグカップ': [120, 100, 105, 330, 60],
  'フェイスタオル': [215, 170, 18, 90, 5], 'ハンドタオル': [130, 130, 12, 25, 3], '巾着ポーチ': [235, 180, 5, 20, 4], 'フラットポーチ': [200, 160, 8, 35, 4],
  'クリアファイル A4': [315, 225, 0.6, 25, 5], 'クリアファイル A5': [215, 155, 0.6, 13, 3], 'ノート A5': [215, 155, 12, 130, 4], 'メモ帳': [130, 100, 8, 50, 3],
  'ボールペン': [160, 40, 12, 25, 3], 'ステッカー': [90, 80, 1, 3, 2], 'Tシャツ': [280, 210, 18, 200, 8], '色紙': [275, 245, 3, 80, 6], 'ポストカード': [155, 105, 1, 4, 2],
  '御朱印帳': [183, 122, 18, 200, 5], '限定御朱印': [215, 155, 0.6, 5, 3], '限定御朱印 全五種セット': [215, 155, 3, 25, 5], '特製クリアファイル A5（非売品）': [215, 155, 0.6, 13, 0]
};
// inside は、実際の内寸から縦横8〜10mm・厚さ3〜4mmほどの余裕を引いた判定用の寸法(mm)、outside は外寸(cm)、weight は箱と緩衝材(g)
const PACK_BOXES = [
  { key: 'A', label: 'A 厚紙封筒', code: 'EMS-A4', inside: [329, 239, 7], outside: [34, 25, 1], weight: 64 },
  { key: 'B', label: 'B ネコポス箱', code: 'CL-YPAK-H29', inside: [322, 216, 20], outside: [33.9, 23, 2.9], weight: 103 },
  { key: 'C', label: 'C 60サイズ箱', code: 'M-60', inside: [252, 184, 106], outside: [26.6, 19.6, 12], weight: 155 },
  { key: 'D', label: 'D 80サイズ箱', code: 'MA80-024', inside: [367, 257, 114], outside: [38.1, 27.1, 13.2], weight: 293 },
  { key: 'E', label: 'E 100サイズ箱', code: 'MA100-007', inside: [398, 297, 246], outside: [41.2, 31.1, 26.6], weight: 490 }
];
function packFits_(units, box) {
  const sorts = [(a, b) => b[0] * b[1] - a[0] * a[1], (a, b) => b[0] * b[1] * b[2] - a[0] * a[1] * a[2], (a, b) => b[2] - a[2] || b[0] * b[1] - a[0] * a[1]];
  if (units.reduce((n, u) => n + u[0] * u[1] * u[2], 0) > box[0] * box[1] * box[2]) return false;
  // 置き方を変えて何通りか試し、1つでも入れば「入る」とする
  for (const layered of [true, false]) for (const sort of sorts) for (const split of [0, 1, 2]) for (const side of [true, false]) {
    const spaces = [[box[0], box[1], box[2]]];
    const ok = units.slice().sort(sort).every(u => {
      let best = -1, turn = null, waste = Infinity; const thin = u[2] < 60;
      spaces.forEach((s, i) => [[u[0], u[1]], [u[1], u[0]]].forEach(t => {
        if (t[0] > s[0] || t[1] > s[1] || u[2] > s[2]) return;
        const w = s[0] * s[1] - t[0] * t[1] + (side && s[2] > 60 && thin ? 1e6 : 0); if (w < waste) { waste = w; best = i; turn = t; }
      }));
      if (best < 0) return false;
      // 薄い物は段にして重ね、高さのある物は横に並べる
      const s = spaces.splice(best, 1)[0], full = layered && thin, h = full ? u[2] : s[2], a = s[0] - turn[0], b = s[1] - turn[1];
      if (split === 0 ? a * s[1] > b * s[0] : split === 1) spaces.push([a, s[1], h], [turn[0], b, h]); else spaces.push([s[0], b, h], [a, turn[1], h]);
      spaces.push(full ? [s[0], s[1], s[2] - u[2]] : [turn[0], turn[1], s[2] - u[2]]);
      return true;
    });
    if (ok) return true;
  }
  return false;
}
const PACK_CACHE = {};
function pack_(lines, fragileRe) { const k = lines.map(l => l.name + '*' + l.qty + '*' + (l.net || '')).sort().join('|'); return PACK_CACHE[k] || (PACK_CACHE[k] = packCalc_(lines, fragileRe)); }
function packCalc_(lines, fragileRe) {
  const units = []; let gross = 0, unknown = false;
  lines.forEach(l => { const d = PACK_ITEMS[l.name]; if (!d) { unknown = true; return; } gross += l.qty * ((l.net || d[3]) + d[4]); for (let i = 0; i < l.qty; i++) units.push(d); });
  const fragile = lines.some(l => fragileRe.test(l.name));
  const box = unknown || !units.length || units.length > 300 ? null : PACK_BOXES.find(b => (!/[AB]/.test(b.key) || !fragile) && packFits_(units, b.inside));
  if (!box) return { key: '', label: '大きい箱か2個口（実物で確認）', gross: unknown ? 0 : Math.ceil((gross + 400) / 10) * 10, fragile: fragile };
  const g = Math.ceil((gross + box.weight) / 10) * 10;
  return { key: box.key, label: box.label, code: box.code, gross: g, fragile: fragile, method: /[AB]/.test(box.key) && g <= 900 ? 'ネコポス' : '佐川急便', size: box.outside, volume: Math.ceil(box.outside[0] * box.outside[1] * box.outside[2] / 50) / 100 };
}

// すでに決まっている配送方法に合わせて資材を選ぶ。送り状を出したあとに配送方法を変えずに済むようにする
function packFor_(p, fragileRe) {
  const base = pack_(p.lines, fragileRe); let k = Object.assign({}, base);
  if (p.method === 'ネコポス' && !p.check && !/[AB]/.test(k.key)) {
    const units = []; p.lines.forEach(l => { const d = PACK_ITEMS[l.name]; for (let i = 0; d && i < l.qty && i < 300; i++) units.push(d); });
    const box = k.fragile ? null : PACK_BOXES.filter(b => /[AB]/.test(b.key)).find(b => packFits_(units, b.key === 'A' ? [338, 248, 9] : [331, 225, 23]));
    if (box) { const net = base.gross - (PACK_BOXES.find(b => b.key === base.key) || { weight: 400 }).weight; k = Object.assign(k, { key: box.key, label: box.label, code: box.code, size: box.outside, gross: Math.ceil((net + box.weight) / 10) * 10, method: 'ネコポス', tight: true }); }
  }
  k.notes = packNotes_(p, k); return k;
}
/** ピッキングリストに載せる梱包の注意。どれも送り状を変えずに済む方法にする */
function packNotes_(p, k) {
  const has = re => p.lines.some(l => re.test(l.name)), out = [], neko = p.method === 'ネコポス' && !p.check;
  if (k.fragile) out.push('割れ物は1個ずつ緩衝材で包み、底・上・すき間にも詰める。振って動かないこと。「壊れ物注意」シールを貼る');
  if (has(/色紙|ポストカード|クリアファイル|御朱印(?!帳)/)) out.push(k.fragile || /[CDE]/.test(k.key) ? '紙物は折れないよう平らに入れ、割れ物や重い物を直接のせない' : '紙物は折り曲げず、角をつぶさない');
  if (k.gross > 5000) out.push('約' + (k.gross / 1000).toFixed(1) + 'kgと重い。箱の底をテープで十字に補強する');
  if (neko) {
    out.push('閉じたら厚さを測り、3cm以内にする。重ねずに平らに並べる');
    if (k.key === 'A') out.push(has(/色紙/) ? '封筒に入らないときは、厚紙2枚ではさんで紙で包む（長辺34cm・3辺合計60cm・厚さ3cm以内）。送り状はそのまま' : '封筒に入らないときは B ネコポス箱へ。送り状はそのまま');
    else if (k.key === 'B') out.push('3cmを超えるときは出荷せず、責任者に確認（送り状は破らない）');
    else out.push('ネコポスに入らない可能性。送り状を出す前に配送方法を確認');
  } else if (p.method === '佐川急便') out.push(k.key === 'E' || !k.key ? '必ず1箱にまとめる（2個口にしない）。入らないときは手持ちの大きい箱へ。送り状はそのまま' : '入らないときは1つ大きい箱（' + { A: 'B→C', B: 'C→D', C: 'D→E', D: 'E' }[k.key] + '）へ。2個口にしない。送り状はそのまま');
  else if (p.method === 'OCS') out.push('送り状に重さとサイズが入るので、指定の箱を使い1箱にまとめる。変えたときは実際の重さとサイズをOCSへ伝える');
  return out;
}

/* 添付資料の国別ルール。「設定・使い方」シートのA列に「試験報告書を付ける国」「試験報告書を付けない国」、B列に国名（カンマ区切り）を書くと、その指定を優先する */
const COUNTRY_ALIAS = { usa: 'united states', us: 'united states', 'united states of america': 'united states', 'アメリカ': 'united states', '米国': 'united states', 'カナダ': 'canada', uk: 'united kingdom', 'イギリス': 'united kingdom', '英国': 'united kingdom', '台湾': 'taiwan', '臺灣': 'taiwan', 'taiwan, r.o.c.': 'taiwan', tw: 'taiwan', 'オランダ': 'netherlands', 'the netherlands': 'netherlands', 'ベルギー': 'belgium', 'フランス': 'france', 'ドイツ': 'germany', 'イタリア': 'italy', 'スペイン': 'spain', 'アイルランド': 'ireland', 'スウェーデン': 'sweden', '香港': 'hong kong', 'オーストラリア': 'australia', 'czech republic': 'czechia' };
const EU = 'austria,belgium,bulgaria,croatia,cyprus,czechia,denmark,estonia,finland,france,germany,greece,hungary,ireland,italy,latvia,lithuania,luxembourg,malta,netherlands,poland,portugal,romania,slovakia,slovenia,spain,sweden'.split(',');
function country_(v) { const k = String(v || '').normalize('NFKC').trim().toLowerCase().replace(/^u\.\s?(s\.?(\s?a\.?)?|k\.?)$/, m => m.replace(/[.\s]/g, '')).replace(/\s+/g, ' '); return COUNTRY_ALIAS[k] || k; }
function docRule_(method, country, lines, cfg) {
  if (method !== 'OCS') return { report: false, eu: false, note: '' };
  const food = lines.filter(l => /マグカップ|タンブラー/.test(l.name)), name = String(country || '国名なし'), k = country_(country);
  if (!food.length) return { report: false, eu: false, note: name + '：検査資料の対象商品なし' };
  const eu = EU.includes(k) && food.some(l => /マグカップ/.test(l.name)), tail = eu ? '、EU適合宣言書が必要' : '';
  const listed = key => String(cfg[key] || '').split(/[,、，\n]/).map(country_).filter(Boolean).includes(k);
  if (listed('試験報告書を付ける国')) return { report: true, eu: eu, note: name + '：試験報告書あり（設定シートの指定）' + tail };
  if (listed('試験報告書を付けない国')) return { report: false, eu: eu, note: name + '：試験報告書なし（設定シートの指定）' + tail };
  if (k === 'taiwan') {
    // 個人使用の免除：1品目1,000米ドル以下、かつ同じ規格4個以内。規格は安全側で商品名ごとに数え、価格が未入力なら付ける
    const sum = {}; food.forEach(l => { const t = sum[l.name] = sum[l.name] || { n: 0, usd: 0, ok: true }; t.n += l.qty; t.usd += l.qty * (l.priceUSD || 0); if (!l.priceUSD) t.ok = false; });
    if (Object.values(sum).every(t => t.ok && t.n <= 4 && t.usd <= 1000)) return { report: false, eu: false, note: name + '：試験報告書なし（個人使用の範囲）' };
    return { report: true, eu: false, note: name + '：試験報告書あり（個人使用の範囲を超える可能性）' };
  }
  return { report: true, eu: eu, note: name + '：試験報告書あり' + tail };
}

// Read only PDFs whose links are already registered for this shipment in the private workbook.
function getPrintPacket(ids, group, includeEarly) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || !['goods','goshuin'].includes(group)) throw new Error('発送便を選択し、1〜100件ずつ作成してください。');
  const d = pageData(), byId = new Map(d.parcels.map(p => [p.id,p])), suffix = group === 'goshuin' ? '-B' : '-A';
  const files = {}, fileCache = new Map(), limit = 18 * 1024 * 1024; let total = 0, serial = 0;
  function readDoc(url, label, required, p) {
    if (!url) { if (required) p.missing.push(label + '：未登録'); return; }
    const m = String(url).trim().match(/^https:\/\/drive\.google\.com\/(?:file\/d\/([A-Za-z0-9_-]+)(?:[/?#]|$)|(?:open|uc)\?(?:[^#]*&)?id=([A-Za-z0-9_-]+)(?:[&#]|$))/);
    if (!m) { p.missing.push(label + '：Drive原本PDFのURLを確認'); return; }
    const id = m[1] || m[2];
    if (p.seen.has(id)) return; p.seen.add(id);
    if (!fileCache.has(id)) {
      try {
        const f = DriveApp.getFileById(id);
        if (f.getMimeType() !== 'application/pdf') throw new Error('PDF形式ではありません');
        if (f.getSize() > limit - total) throw new Error('一括取得上限のため、件数を減らしてください');
        const bytes = f.getBlob().getBytes();
        if (bytes.length > limit-total) throw new Error('一括取得上限のため、件数を減らしてください');
        const key = 'pdf' + (++serial); total += bytes.length;
        files[key] = { b64: Utilities.base64Encode(bytes), name: f.getName() };
        fileCache.set(id, { key: key });
      } catch (e) { fileCache.set(id, { error: 'PDFの権限・形式・容量を確認' }); }
    }
    const f = fileCache.get(id);
    if (f.error) p.missing.push(label + '：' + f.error);
    else p.documents.push({ key: f.key, label: label });
  }
  const parcels = [...new Set(ids.map(String))].map(id => {
    const s = byId.get(id);
    if (!s || !id.endsWith(suffix) || !['発送待ち'].concat(includeEarly ? ['発送日前'] : []).includes(s.status)) throw new Error('発送対象が変更されました。最新の内容に更新してから再実行してください。');
    if (s.lines.some(l => !l.gift && l.goshuin !== (group === 'goshuin'))) throw new Error('グッズ・御朱印便の区分を確認してください。');
    const p = { id: s.id, order: s.order, method: s.method, lines: s.lines.map(l=>({code:l.code,name:l.name,design:l.design,en:l.en,qty:l.qty,gift:l.gift})), documents: [], missing: [], rule: s.rule.note, to: s.name, place: s.method === 'OCS' ? s.country : s.pref, check: s.check, pack: s.pack, later: s.later, weight: (s.customs || {}).weight || '', seen: new Set() };
    const sea = s.method === 'OCS', c = s.customs || {};
    if (sea) { readDoc(c.awb, 'OCS運送状', true, p); readDoc(c.invoice, 'Commercial Invoice', true, p); readDoc(c.packing, 'Packing List（必要時）', false, p); }
    // 試験報告書・証明書は、国別ルール（docRule_）で必要な海外便だけに付ける
    if (s.rule.report) s.lines.forEach(l => {
      const drink = /マグカップ|タンブラー/.test(l.name);
      if (drink || l.reportURL) readDoc(l.reportURL, l.name + ' 試験報告書' + (l.report ? ' ' + l.report : ''), drink, p);
      if (l.certURL) readDoc(l.certURL, l.name + ' 署名済補足証明', false, p);
      else if (/タンブラー/.test(l.name)) readDoc('', l.name + ' 署名済補足証明', true, p);
    });
    if (sea) readDoc(c.other, s.rule.eu ? 'EU適合宣言書（検査/規制資料URL欄）' : 'その他検査・通関資料（必要時）', s.rule.eu, p);
    delete p.seen;
    p.missing = [...new Set(p.missing)];
    return p;
  });
  return { parcels: parcels, files: files, today: d.today, sender: d.cfg.name || '' };
}

/** 追跡番号と発送日をまとめて登録する。登録した時刻が、翌朝のメール送信の基準になる */
function saveTracking(rows) {
  return write_(rows, (r, now) => {
    const no = String(r.no).replace(/[\s-]/g, '');
    if (!/^[0-9A-Za-z]{8,20}$/.test(no)) throw new Error(r.id + ': 追跡番号を確認してください');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new Error(r.id + ': 発送日を確認してください');
    return { '追跡番号': no, '発送日': Utilities.parseDate(r.date, TZ, 'yyyy-MM-dd'), [COL.stamp]: now };
  });
}
/** 登録の取り消し（メールを送る前だけ） */
function clearTracking(id) { return write_([{ id: id }], () => ({ '追跡番号': '', '発送日': '', [COL.stamp]: '' })); }
function saveMethod(id, method) {
  if (['ネコポス', '佐川急便', 'OCS'].indexOf(method) < 0) throw new Error('配送方法を確認してください');
  return write_([{ id: id }], () => ({ '配送方法の変更': method }));
}
/** 目安どおりに、まとめて配送方法を決める */
function saveMethods(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 600 || rows.some(r => ['ネコポス', '佐川急便'].indexOf(r.method) < 0)) throw new Error('配送方法を確認してください');
  return write_(rows.map(r => ({ id: String(r.id), method: r.method })), r => ({ '配送方法の変更': r.method }));
}
/** 御朱印が届いた日を設定に入れる。入荷待ちの荷物が発送待ちに変わる */
function setArrived(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('入荷日を確認してください');
  const s = sheet_(SHEET.set), i = s.getDataRange().getValues().findIndex(r => r[0] === '御朱印の入荷日');
  if (i < 0) throw new Error('設定に「御朱印の入荷日」の欄がありません');
  s.getRange(i + 1, 2).setValue(Utilities.parseDate(date, TZ, 'yyyy-MM-dd')); SpreadsheetApp.flush();
  return pageData();
}
function markCsv(ids) { return write_(ids.map(id => ({ id: id })), (r, now) => ({ [COL.csv]: now })); }

function write_(rows, make) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) throw new Error('ほかの人が保存中です。少し待ってからやり直してください。');
  try {
    const s = sheet_(SHEET.input), h = header_(s), now = new Date(), col = {};
    ['発送ID', '追跡番号', '発送日', '配送方法の変更', 'メール送信日時', COL.stamp, COL.csv].forEach(k => { col[k] = h.indexOf(k); if (col[k] < 0) throw new Error('発送入力に「' + k + '」の列がありません'); });
    const known = {}; table_(sheet_(SHEET.list)).forEach(r => { if (r['発送ID'] !== '') known[String(r['発送ID'])] = true; });
    const v = s.getRange(2, 1, s.getMaxRows() - 1, h.length).getValues(), at = {}, free = [];
    v.forEach((r, i) => {
      const id = String(r[col['発送ID']]);
      if (id) { if (!(id in at)) at[id] = i; }
      else if (Object.keys(col).every(k => r[col[k]] === '')) free.push(i);
    });
    // 先に全件を確かめ、問題がなければまとめて書く
    const plan = rows.map(r => {
      const id = String(r.id); if (!known[id]) throw new Error(id + ': 発送一覧にない発送IDです');
      const val = make(r, now);
      if (id in at && v[at[id]][col['メール送信日時']] !== '' && !(COL.csv in val)) throw new Error(id + ': メール送信済みのため変更できません');
      if (id in at && '配送方法の変更' in val && v[at[id]][col[COL.csv]] !== '' && v[at[id]][col['配送方法の変更']] !== val['配送方法の変更']) throw new Error(id + ': 送り状CSVを作成済みのため、配送方法は変更できません。送り状を出し直すときだけ、「発送入力」の「送り状CSV作成日時」を消してから変更してください');
      return { id: id, val: val };
    });
    plan.forEach(p => {
      let i = at[p.id];
      if (i === undefined) { i = at[p.id] = free.shift(); if (i === undefined) throw new Error('発送入力の空いている行がありません'); s.getRange(i + 2, col['発送ID'] + 1).setValue(p.id); }
      Object.keys(p.val).forEach(k => s.getRange(i + 2, col[k] + 1).setValue(p.val[k]));
    });
    SpreadsheetApp.flush();
    return pageData();
  } finally { lock.releaseLock(); }
}

/* ---------- 発送メール ---------- */

function startAuto() { stopTriggers_(); ScriptApp.newTrigger('autoSend').timeBased().everyDays(1).atHour(9).nearMinute(0).inTimezone(TZ).create(); notice_('毎朝9時ごろの自動送信を始めました。送信モードが「テスト」の間は、購入者には送りません。'); return true; }
function stopAuto() { stopTriggers_(); notice_('自動送信を止めました。'); return false; }
function stopTriggers_() { ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'autoSend').forEach(t => ScriptApp.deleteTrigger(t)); }
function autoOn_() { return ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'autoSend'); }
function notice_(m) { try { SpreadsheetApp.getUi().alert(m); } catch (e) { /* 画面から呼ばれたとき */ } }

/** 毎朝9時ごろに動く。前日までに追跡番号を入れた荷物の購入者へ送る */
function autoSend() {
  const lock = LockService.getDocumentLock(); lock.waitLock(60000);
  let cfg = {};
  try {
    cfg = settings_();
    stampMissing_();
    const test = cfg['送信モード'] !== '本番', from = ready_(cfg, test), today = ymd_(new Date()), y = new Date(); y.setTime(y.getTime() - 86400000);
    const t = collectTargets_();
    let rows = t.ready.filter(r => r.parts.every(p => p.stamp && p.stamp < today) && ymd_(r.date) <= today);
    if (test) rows = samples_(rows.filter(r => r.parts.some(p => p.stamp === ymd_(y))));
    const res = send_(rows, cfg, test, from);
    if (res.failed.length || (!test && (res.sent || t.hold.length))) report_(cfg, '発送メール ' + res.sent + '通を送信' + (res.failed.length + t.hold.length ? '（要確認あり）' : ''),
      '送信: ' + res.sent + '通' + (res.failed.length ? '\n\n送れなかったもの\n' + res.failed.join('\n') : '') + (t.hold.length ? '\n\n保留\n' + t.hold.join('\n') : ''));
  } catch (e) { report_(cfg, '発送メールの自動送信が止まりました', e.message); throw e; } finally { lock.releaseLock(); }
}
function report_(cfg, subject, body) { const to = validMail_(cfg['テスト送信先']) ? cfg['テスト送信先'] : Session.getEffectiveUser().getEmail(); MailApp.sendEmail(to, '【発送管理】' + subject, body + '\n\n' + SpreadsheetApp.getActive().getUrl()); }

/** 入力日時がない行（ほかの方法で書き込まれた番号）は、見つけた日を入力日とする */
function stampMissing_() {
  const s = sheet_(SHEET.input), h = header_(s), c = h.indexOf(COL.stamp) + 1; if (!c) throw new Error('発送入力に「' + COL.stamp + '」の列がありません');
  const now = new Date();
  table_(s).forEach((r, i) => { if (r['発送ID'] !== '' && r['追跡番号'] !== '' && r['メール送信日時'] === '' && r[COL.stamp] === '') s.getRange(i + 2, c).setValue(now); });
  SpreadsheetApp.flush();
}

function checkTargets() { const ui = SpreadsheetApp.getUi(); ui.alert('送信対象の確認', summary_(collectTargets_()), ui.ButtonSet.OK); }

function sendAll() {
  const ui = SpreadsheetApp.getUi(), lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) { ui.alert('ほかの人が送信中です。少し待ってからやり直してください。'); return; }
  try {
    const cfg = settings_(), test = cfg['送信モード'] !== '本番', from = ready_(cfg, test), t = collectTargets_();
    if (!t.ready.length) { ui.alert('送信対象はありません', summary_(t), ui.ButtonSet.OK); return; }
    const rows = test ? samples_(t.ready) : t.ready;
    const head = test
      ? '【テスト】購入者には送りません。' + cfg['テスト送信先'] + ' へ見本を' + rows.length + '通送ります。'
      : '【本番】購入者へ' + rows.length + '通送ります。翌朝を待たずに送り、取り消しはできません。';
    const ans = ui.alert('発送メールの送信', head + '\n送信元: ' + from + (cfg['送信元アドレス'] && from !== String(cfg['送信元アドレス']).trim() ? '（' + cfg['送信元アドレス'] + ' は未登録）' : '') + '\n\n' + summary_(t) + '\n\n送信しますか？', ui.ButtonSet.YES_NO);
    if (ans !== ui.Button.YES) return;
    const res = send_(rows, cfg, test, from);
    ui.alert('送信結果', res.sent + '通を送信しました。' + (res.failed.length ? '\n\n送れなかったもの\n' + res.failed.join('\n') : ''), ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('送信できません', e.message, ui.ButtonSet.OK);
  } finally { lock.releaseLock(); }
}

function samples_(rows) { return ['日本語', '英語'].map(l => rows.find(r => r.lang === l)).filter(Boolean); }
function ready_(cfg, test) {
  if (test && !validMail_(cfg['テスト送信先'])) throw new Error('設定の「テスト送信先」にメールアドレスを入れてください。');
  if (!test && !validMail_(cfg['返信先アドレス'])) throw new Error('設定の「返信先アドレス」にメールアドレスを入れてください。');
  return senderAddress_(cfg);
}

function send_(rows, cfg, test, from) {
  const out = { sent: 0, failed: [] };
  if (!rows.length) return out;
  const texts = templates_(), en = dictionary_(), names = {}, sheet = sheet_(SHEET.input), col = header_(sheet).indexOf('メール送信日時') + 1;
  if (!col) throw new Error('発送入力に「メール送信日時」の列がありません。');
  table_(sheet_(SHEET.item)).forEach(p => { if (p['商品コード'] !== '') names[String(p['商品コード'])] = p['商品'] + '｜' + p['柄名']; });
  let left = MailApp.getRemainingDailyQuota() - 1;
  rows.forEach(r => {
    try {
      if (left < 1) throw new Error('今日送れる通数を超えたため、次の回に送ります');
      const m = compose_(r, cfg, texts, en, names);
      // 送信直前に、同じ行がまだ未送信かを確かめる
      if (!test && r.parts.some(p => String(sheet.getRange(p.row, r.idCol).getValue()) !== p.id || sheet.getRange(p.row, col).getValue() !== '')) throw new Error('送信中に行が変更されました');
      const opt = { name: r.lang === '英語' ? cfg['発送元（英語）'] : cfg['発送元（日本語）'] };
      if (validMail_(cfg['返信先アドレス'])) opt.replyTo = cfg['返信先アドレス'];
      if (from.toLowerCase() !== Session.getEffectiveUser().getEmail().toLowerCase()) opt.from = from;
      GmailApp.sendEmail(test ? cfg['テスト送信先'] : r.mail, (test ? '[テスト] ' : '') + m.subject, m.body, opt);
      left--; out.sent++;
      if (!test) { const now = new Date(); r.parts.forEach(p => sheet.getRange(p.row, col).setValue(now)); SpreadsheetApp.flush(); }
    } catch (e) { out.failed.push(r.id + ': ' + e.message); }
  });
  return out;
}

/** 発送済み・番号OK・未送信の行だけを集める */
function collectTargets_() {
  const list = {};
  table_(sheet_(SHEET.list)).forEach(r => { if (r['発送ID']) list[String(r['発送ID'])] = r; });
  const input = sheet_(SHEET.input), idCol = header_(input).indexOf('発送ID') + 1;
  const ready = [], hold = []; let done = 0;
  table_(input).forEach((r, i) => {
    const id = String(r['発送ID']);
    if (!id) return;
    if (r['メール送信日時'] !== '') { done++; return; }
    if (r['追跡番号'] === '') return; // 配送方法や送り状だけ先に決めた行
    const s = list[id];
    let why = '';
    if (r['入力チェック'] !== 'OK') why = r['入力チェック'] || '入力チェックが空欄';
    else if (!s || s['状態'] !== '発送済') why = '発送済になっていない';
    else if (!(r['発送日'] instanceof Date)) why = '発送日を確認';
    else if (!validMail_(s['メール'])) why = 'メールアドレスを確認';
    if (why) { hold.push(id + ': ' + why); return; }
    ready.push({
      id: id, part: { id: id, row: i + 2, stamp: ymd_(r[COL.stamp]) }, idCol: idCol, order: String(s['注文番号']), name: String(s['氏名']), mail: String(s['メール']).trim(),
      method: s['配送方法'], no: String(s['追跡番号']), url: s['追跡ページ'], date: r['発送日'],
      items: String(s['内容']), gifts: String(s['同梱する非売品'] || ''), lang: s['メールの言語']
    });
  });
  // 同じ注文を同じ追跡番号で一緒に送った場合は、1通にまとめる
  const merged = [];
  ready.forEach(r => {
    const same = merged.find(m => m.order === r.order && m.no.replace(/-/g, '') === r.no.replace(/-/g, '') && +m.date === +r.date);
    if (!same) { r.parts = [r.part]; merged.push(r); return; }
    same.parts.push(r.part);
    same.items += '\n' + r.items;
    same.gifts += '\n' + r.gifts;
    same.id += '・' + r.id;
  });
  return { ready: merged, hold: hold, done: done };
}

function compose_(r, cfg, texts, en, names) {
  const isEn = r.lang === '英語', t = isEn ? texts.en : texts.ja, gifts = gifts_(r.gifts, names);
  const d = r.date, months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const ymd = Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/M/d').split('/');
  const v = {
    '氏名': r.name, '注文番号': r.order, '配送方法': r.method, '追跡番号': r.no, '追跡ページ': r.url || '',
    '発送日': isEn ? months[ymd[1] - 1] + ' ' + ymd[2] + ', ' + ymd[0] : ymd[0] + '年' + ymd[1] + '月' + ymd[2] + '日',
    '内容': isEn ? translate_(r.items, en) + (gifts ? '\n\nIncluded free of charge:\n' + translate_(gifts, en) : '')
      : r.items.replace(/｜/g, ' ') + (gifts ? '\n\n■付属品（非売品）\n' + gifts.replace(/（非売品）/g, '').replace(/｜/g, ' ') : ''),
    'お問い合わせ先': cfg['お問い合わせ先']
  };
  const fill = s => s.replace(/\{\{(.+?)\}\}/g, (m, k) => {
    if (!(k in v)) throw new Error('文面の ' + m + ' に当てはまる項目がありません');
    return v[k];
  });
  return { subject: fill(t.subject), body: fill(t.body).replace(/\n{3,}/g, '\n\n') };
}

/** 「HB-GA, HB-GB ×2」の形を、同じ柄の数を合計した商品名の一覧にする */
function gifts_(text, names) {
  const sum = {};
  text.split('\n').forEach(line => {
    const m = line.match(/^(.+) ×(\d+)$/); if (!m) return;
    m[1].split(',').map(x => x.trim()).filter(Boolean).forEach(c => { if (!names[c]) throw new Error('非売品「' + c + '」が商品リストにありません'); sum[c] = (sum[c] || 0) + Number(m[2]); });
  });
  return Object.keys(sum).map(c => names[c] + ' ×' + sum[c]).join('\n');
}

function translate_(items, en) {
  return items.split('\n').map(line => {
    const m = line.match(/^(.*?)｜(.*) ×(\d+)$/);
    if (!m) throw new Error('商品名を英語にできません: ' + line);
    [m[1], m[2]].forEach(k => { if (!en[k]) throw new Error('英語表記に「' + k + '」がありません'); });
    return en[m[1]] + ' - ' + en[m[2]] + ' x' + m[3];
  }).join('\n');
}

/** 送信元が、操作している人のアドレスか登録済みの別名であることを確かめる */
function senderAddress_(cfg) {
  const me = Session.getEffectiveUser().getEmail(), from = String(cfg['送信元アドレス'] || '').trim();
  if (!from) {
    if (cfg['送信モード'] === '本番') throw new Error('設定の「送信元アドレス」を入れてください。');
    return me;
  }
  const mine = GmailApp.getAliases().concat(me).map(a => a.toLowerCase());
  if (mine.indexOf(from.toLowerCase()) < 0 && cfg['送信モード'] !== '本番') return me; // テストは自分のアドレスから送る
  if (mine.indexOf(from.toLowerCase()) < 0) throw new Error(from + ' は、' + me + ' のGmailに送信元として登録されていません。');
  return from;
}

function summary_(t) {
  return '送信対象: ' + t.ready.length + '通\n' + t.ready.slice(0, 15).map(r => r.id + ' ' + r.name + '（' + r.lang + '）').join('\n')
    + (t.ready.length > 15 ? '\nほか' + (t.ready.length - 15) + '通' : '')
    + (t.hold.length ? '\n\n保留: ' + t.hold.length + '件\n' + t.hold.slice(0, 15).join('\n') : '')
    + '\n\n送信済み: ' + t.done + '件';
}

function settings_() {
  const o = {};
  sheet_(SHEET.set).getDataRange().getValues().forEach(r => { if (r[0] !== '' && !(r[0] in o)) o[r[0]] = r[1]; });
  return o;
}
function templates_() {
  const v = sheet_(SHEET.text).getDataRange().getValues(), g = (k, c) => { const r = v.find(x => x[0] === k); if (!r || !r[c]) throw new Error('メール文面の「' + k + '」がありません'); return String(r[c]); };
  return { ja: { subject: g('件名', 1), body: g('本文', 1) }, en: { subject: g('件名', 2), body: g('本文', 2) } };
}
function dictionary_() {
  const o = {};
  sheet_(SHEET.en).getDataRange().getValues().slice(1).forEach(r => { if (r[0]) o[r[0]] = r[1]; });
  return o;
}
/** シート名の後ろに（SSK側）（確認）などが付いていても見つける */
function base_(s) { return s.getName().replace(/（(SSK側|運営側|確認)）$/, ''); }
function sheet_(n) {
  const hit = SpreadsheetApp.getActive().getSheets().filter(s => base_(s) === n);
  if (hit.length !== 1) throw new Error('シート「' + n + '」が見つかりません');
  return hit[0];
}
function header_(s) { return s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(x => String(x).replace(/（自動）$/, '')); }
function table_(s) { const v = s.getDataRange().getValues(), h = v.shift().map(x => String(x).replace(/（自動）$/, '')); return v.map(r => { const o = {}; h.forEach((k, i) => { if (!(k in o)) o[k] = r[i]; }); return o; }); }
function validMail_(a) { return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(String(a || '').trim()); }
function digits_(v) { return String(v === undefined || v === null ? '' : v).replace(/[^0-9]/g, ''); }
function ymd_(d) { return d instanceof Date ? Utilities.formatDate(d, TZ, 'yyyy-MM-dd') : ''; }
function stamp_(d) { return d instanceof Date ? Utilities.formatDate(d, TZ, 'M/d H:mm') : d ? String(d) : ''; }

/* ---------- 画面 ---------- */
const PAGE_HTML = String.raw`<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><base target="_blank">
<style>
:root{color-scheme:light;--fg:#1a1a19;--mut:#66655f;--bg:#fff;--pan:#faf9f5;--line:#dddbd2;--ok:#2f7a3a;--warn:#9a5b00;--bad:#b3261e}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,"Hiragino Sans","Noto Sans JP","Yu Gothic UI",sans-serif}
main{max-width:1080px;margin:auto;padding:16px 16px 48px}
h1{font-size:22px;margin:0 0 2px}h2{font-size:18px;margin:0 0 4px}p{margin:0 0 8px}.mut{color:var(--mut);font-size:14px}
section{background:var(--pan);border:1px solid var(--line);border-radius:8px;padding:16px;margin-top:16px}
button,.file{min-height:44px;padding:8px 14px;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;cursor:pointer}
button.main{background:var(--fg);color:var(--bg);border-color:var(--fg);font-weight:600}button:disabled{opacity:.45;cursor:default}
.row{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin:8px 0}
label{display:inline-flex;gap:8px;align-items:center;min-height:44px}
input[type=checkbox]{width:22px;height:22px;flex:none}input[type=date],input[type=text]{min-height:44px;padding:8px 10px;font:inherit;font-size:16px;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px}
input[type=text]{width:100%;max-width:260px}input[type=file]{font:inherit;max-width:100%}
button:focus-visible,input:focus-visible{outline:3px solid #2a78d6;outline-offset:1px}
ul{list-style:none;margin:8px 0;padding:0}li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}
li b{font-size:16px}li .s{font-size:14px;color:var(--mut);overflow-wrap:anywhere}.bad,li .bad{color:var(--bad)}.warn,li .warn{color:var(--warn)}.ok,li .ok{color:var(--ok)}
.car{border-top:2px solid var(--line);padding-top:12px;margin-top:16px}.car h3{font-size:16px;margin:0}
.act{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
#say{position:sticky;top:0;z-index:2;margin:0;padding:10px 14px;border-radius:8px;background:#e7f1e8;border:1px solid #b9d5bd}#say.err{background:#fbeae8;border-color:#eebbb6}
@media(max-width:640px){li.w{grid-template-columns:minmax(0,1fr)}li.w .act{justify-content:flex-start}input[type=text]{max-width:none}}
</style></head><body><main>
<h1 id="ttl">発送作業</h1>
<p class="mut">氏名と住所を扱う画面です。ダウンロードしたCSVは、取り込みが済んだら削除してください。</p>
<p id="say" role="status">読み込んでいます…</p>
<div id="all" hidden>
<div class="row"><label><input type="checkbox" id="early"> 発送開始日前の注文も含める</label><label>発送日 <input type="date" id="day"></label><button id="again">最新の内容に更新</button></div>


<section id="stock"><h2>御朱印の入荷待ち</h2><p id="stk"></p><div class="row"><button id="come"></button></div></section>

<section id="chk"><h2>1 配送方法を決める</h2><p class="mut">商品の寸法から、梱包資材と配送方法の目安を出しています（寸法と重さは想定です）。多い組み合わせを1つずつ実際に入れて確かめてから、まとめて決めてください。ネコポスは厚み3cm・重さ1kg・長辺34cm・3辺合計60cm以内です。</p><div class="row"><button class="main" id="chk-all" type="button"></button></div><details><summary>1件ずつ見る・変える</summary><ul></ul></details></section>

<section><h2>2 送り状CSVを作って、送り状を印刷する</h2><p><label><input type="checkbox" id="fragile" checked> <span id="fragile-text">壊れ物の荷物に、取扱注意を付ける（佐川・OCS）</span></label></p><p class="mut">配送会社ごとにダウンロードし、各社の送り状ソフトに取り込みます。一度作った荷物は、次から外れます。</p>
<label><input type="checkbox" id="redo"> 作成済みの荷物ももう一度出す</label><div id="cars"></div></section>

<section id="packet-section"><h2>3 ピッキングリストと同封の注文票を印刷する</h2>
<p class="mut">1荷物につきA4が1枚出ます。線で切り、<b>上のピッキングリストは外に仮止め</b>、<b>下の注文票は箱や袋の中へ</b>。先に印刷した送り状と同じ順番で出るので、上から順に組み合わせてください。</p>
<div class="row"><label><input type="checkbox" id="packet-total"> 商品別の合計表も付ける</label></div>
<div id="packet-go"></div>
<p id="packet-status" role="status"></p><div id="packet-result"></div>
<details><summary>荷物を選んで印刷（刷り直し・お試し）</summary>
<div class="row"><label>発送便 <select id="packet-group"><option value="goods">グッズ便</option><option value="goshuin">御朱印便</option></select></label><label><input type="checkbox" id="packet-sea"> 海外のみ</label>
<button id="packet-all" type="button">全選択</button><button id="packet-none" type="button">全解除</button><span id="packet-count"></span></div>
<div id="packet-ids" style="max-height:240px;overflow:auto;border:1px solid #ddd;border-radius:8px;padding:8px"></div>
<div class="row"><button class="main" id="packet-build" type="button" disabled>選んだ荷物を印刷</button></div></details>
<p class="mut">海外便は、登録済みの運送状・Invoice・試験報告書などが荷物ごとに続けて出ます（国によって変わります）。足りない書類はピッキングリストに出ます。</p>
</section>

<section><h2>4 梱包が終わったら、追跡番号を取り込む</h2><p class="warn">取り込むと「発送済」になり、印刷の一覧から消えます。翌朝に発送メールも送られます。送り状を貼り終えてから行ってください。</p><p class="mut">送り状ソフトで発行したあとのCSVを選ぶと、発送IDで照合して、追跡番号と発送日が自動で入ります。</p>
<p class="mut">ヤマト：B2クラウドの発行済データ　佐川：e飛伝Ⅲの出荷履歴データ</p>
<input type="file" id="file" accept=".csv,text/csv" multiple aria-label="追跡番号のCSV"><ul id="got"></ul><button class="main" id="put" hidden></button></section>

<section><h2>追跡番号を手で入れる</h2><p class="mut">バーコードリーダーも使えます。読み取ると次の欄へ進みます。</p><ul id="hand"></ul><button class="main" id="keep" disabled>入力した番号を保存</button></section>

<section><h2>発送メール</h2><p id="mail"></p><div class="row"><button id="auto"></button></div><ul id="wait"></ul></section>
</div></main>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); }, D, got = [], off = {};
  var call = function (name) { var a = [].slice.call(arguments, 1); return new Promise(function (ok, ng) { var r = google.script.run.withSuccessHandler(ok).withFailureHandler(ng); r[name].apply(r, a); }); };
  var el = function (tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; [].slice.call(arguments, 2).forEach(function (c) { if (c !== null && c !== undefined && c !== '') e.append(c); }); return e; };
  var say = function (t, err) { $('say').textContent = t; $('say').className = err ? 'err' : ''; };
  var btn = function (t, fn, main) { var b = el('button', main ? 'main' : '', t); b.type = 'button'; b.onclick = fn; return b; };
  var busy = false;
  var wake = function () { document.querySelectorAll('button').forEach(function (b) { b.disabled = b.dataset.d === '1'; }); };
  var run = function (msg, done, args) {
    if (busy) return Promise.resolve(false); busy = true; say(msg); document.querySelectorAll('button').forEach(function (b) { b.dataset.d = b.disabled ? 1 : ''; b.disabled = true; });
    return call.apply(null, args).then(function (d) { busy = false; wake(); if (d && d.parcels) D = d; draw(); say(typeof done === 'function' ? done(d) : done); return true; }, function (e) { busy = false; wake(); say(e.message || String(e), true); return false; });
  };

  /* ---- 文字の変換 ---- */
  var table = null;
  function sjis() {
    if (table) return table; table = {}; var dec = new TextDecoder('shift_jis'), a, b, c;
    for (a = 0x81; a <= 0xfc; a++) { if ((a > 0x9f && a < 0xe0) || a === 0xed || a === 0xee || (a >= 0xf0 && a <= 0xf9)) continue; for (b = 0x40; b <= 0xfc; b++) { if (b === 0x7f) continue; c = dec.decode(new Uint8Array([a, b])); if (c.length === 1 && c !== '\ufffd' && !(c in table)) table[c] = [a, b]; } }
    for (a = 0xa1; a <= 0xdf; a++) table[dec.decode(new Uint8Array([a]))] = [a];
    return table;
  }
  var tidy = function (s) { return String(s === undefined || s === null ? '' : s).normalize('NFC').replace(/[\r\n\t]+/g, ' ').replace(/\u301c/g, '\uff5e').replace(/\u2212/g, '\uff0d').replace(/[\u2010\u2011\u2013]/g, '-').replace(/\u2014/g, '\u2015').replace(/\u2016/g, '\u2225').replace(/\u00a5/g, '\uffe5').trim(); };
  var lost = function (s) { var t = sjis(), o = []; Array.from(s).forEach(function (c) { if (c.charCodeAt(0) > 0x7e && !t[c] && o.indexOf(c) < 0) o.push(c); }); return o; };
  var encode = function (s) { var t = sjis(), o = []; Array.from(s).forEach(function (c) { var n = c.charCodeAt(0); if (n <= 0x7e) o.push(n); else if (t[c]) o.push.apply(o, t[c]); else throw new Error('変換できない文字: ' + c); }); return new Uint8Array(o); };
  var wide = function (s) { return tidy(s).replace(/[\uff61-\uff9f]+/g, function (x) { return x.normalize('NFKC'); }).replace(/[!-~]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0xfee0); }).replace(/ /g, '\u3000'); };
  var len = function (s) { return Array.from(s).reduce(function (n, c) { return n + (/[ -~\uff61-\uff9f]/.test(c) ? 0.5 : 1); }, 0); };
  var csv = function (rows) { return rows.map(function (r) { return r.map(function (v) { return '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n') + '\r\n'; };
  var tel = function (s) { return tidy(s).normalize('NFKC').replace(/[^0-9-]/g, ''); };
  var zip = function (s) { var d = tidy(s).normalize('NFKC').replace(/[^0-9]/g, ''); return d.length === 7 ? d.slice(0, 3) + '-' + d.slice(3) : ''; };

  /* ---- 送り状CSV ---- */
  var Y = 'お客様管理番号,送り状種類,クール区分,伝票番号,出荷予定日,お届け予定（指定）日,配達時間帯,お届け先コード,お届け先電話番号,お届け先電話番号枝番,お届け先郵便番号,お届け先住所,お届け先住所（アパートマンション名）,お届け先会社・部門名１,お届け先会社・部門名２,お届け先名,お届け先名略称カナ,敬称,ご依頼主コード,ご依頼主電話番号,ご依頼主電話番号枝番,ご依頼主郵便番号,ご依頼主住所,ご依頼主住所（アパートマンション名）,ご依頼主名,ご依頼主略称カナ,品名コード１,品名１,品名コード２,品名２,荷扱い１,荷扱い２,記事,コレクト代金引換額（税込）,コレクト内消費税額等,営業所止置き,営業所コード,発行枚数,個数口枠の印字,ご請求先顧客コード,ご請求先分類コード,運賃管理番号'.split(',');
  var S = ('お届け先コード取得区分,お届け先コード,お届け先電話番号,お届け先郵便番号,お届け先住所１,お届け先住所２,お届け先住所３,お届け先名称１,お届け先名称２,お客様管理番号,お客様コード,部署ご担当者コード取得区分,部署ご担当者コード,部署ご担当者名称,荷送人電話番号,ご依頼主コード取得区分,ご依頼主コード,ご依頼主電話番号,ご依頼主郵便番号,ご依頼主住所１,ご依頼主住所２,ご依頼主名称１,ご依頼主名称２,荷姿,品名１,品名２,品名３,品名４,品名５,荷札荷姿,荷札品名１,荷札品名２,荷札品名３,荷札品名４,荷札品名５,荷札品名６,荷札品名７,荷札品名８,荷札品名９,荷札品名１０,荷札品名１１,出荷個数,スピード指定,クール便指定,配達日,配達指定時間帯,配達指定時間（時分）,代引金額,消費税,決済種別,保険金額,指定シール１,指定シール２,指定シール３,営業所受取,SRC区分,営業所受取営業所コード,元着区分,メールアドレス,ご不在時連絡先,出荷日,お問い合せ送り状No.,出荷場印字区分,集約解除指定,編集０１,編集０２,編集０３,編集０４,編集０５,編集０６,編集０７,編集０８,編集０９,編集１０').split(',');
  var put = function (heads, o) { Object.keys(o).forEach(function (k) { if (heads.indexOf(k) < 0) throw new Error('列がありません: ' + k); }); return heads.map(function (h) { return o[h] === undefined ? '' : o[h]; }); };
  var goods = function (p) { return p.lines.some(function (l) { return l.goshuin; }) ? (p.lines.some(function (l) { return !l.goshuin && !l.gift; }) ? D.cfg.goods : D.cfg.goshuin) : D.cfg.goods; };
  // 住所を16文字ずつの3欄に分ける。建物名が3欄目に収まるときは、そこへまとめる
  var cut = function (a, b) { if (len(a) <= 32 && len(b) <= 16) return [a.slice(0, 16), a.slice(16, 32), b]; var s = b ? a + '\u3000' + b : a; return [s.slice(0, 16), s.slice(16, 32), s.slice(32, 48)]; };

  var fragile = function (p) { return $('fragile').checked && p.pack.fragile; };
  var CARS = [
    { method: 'ネコポス', title: 'ネコポス（ヤマト B2クラウド）', file: 'ネコポス_B2クラウド',
      need: function () { return [!D.cfg.yCode && '請求先顧客コード', !D.cfg.yFare && '運賃管理番号'].filter(Boolean); },
      check: function (p) { var a = tidy(p.pref + p.addr), o = home(p); if (len(a) > 32) o.push('住所が全角32文字を超えています'); if (len(tidy(p.bldg)) > 16) o.push('建物名が全角16文字を超えています'); if (len(tidy(p.name)) > 16) o.push('氏名が全角16文字を超えています'); return o; },
      rows: function (ps, day) { return [Y].concat(ps.map(function (p) { return put(Y, { 'お客様管理番号': p.id, '送り状種類': 'A', '出荷予定日': day.replace(/-/g, '/'), 'お届け先電話番号': tel(p.tel), 'お届け先郵便番号': zip(p.zip), 'お届け先住所': tidy(p.pref + p.addr), 'お届け先住所（アパートマンション名）': tidy(p.bldg), 'お届け先名': tidy(p.name), '敬称': '様', 'ご依頼主電話番号': tel(D.cfg.tel), 'ご依頼主郵便番号': zip(D.cfg.zip), 'ご依頼主住所': tidy(D.cfg.addr), 'ご依頼主名': tidy(D.cfg.name), '品名１': tidy(goods(p)), 'ご請求先顧客コード': D.cfg.yCode, 'ご請求先分類コード': D.cfg.yClass, '運賃管理番号': D.cfg.yFare }); })); } },
    { method: '佐川急便', title: '佐川急便（e飛伝Ⅲ）', file: '佐川_e飛伝3', need: function () { return D.cfg.sCode ? [] : ['お客様コード']; },
      check: function (p) { var o = home(p), a = cut(wide(p.pref + p.addr), wide(p.bldg)); if (a.join('').length < (wide(p.pref + p.addr) + wide(p.bldg)).length) o.push('住所が全角48文字を超えています'); if (wide(p.name).length > 32) o.push('氏名が長すぎます'); if (!/^[0-9A-Za-z-]{1,16}$/.test(p.id)) o.push('発送IDが半角英数16文字を超えています'); return o; },
      rows: function (ps, day) { return [S].concat(ps.map(function (p) { var a = cut(wide(p.pref + p.addr), wide(p.bldg)), n = wide(p.name), f = wide(D.cfg.addr), m = wide(D.cfg.name); return put(S, { 'お届け先電話番号': tel(p.tel), 'お届け先郵便番号': zip(p.zip), 'お届け先住所１': a[0], 'お届け先住所２': a[1], 'お届け先住所３': a[2], 'お届け先名称１': n.slice(0, 16), 'お届け先名称２': n.slice(16, 32), 'お客様管理番号': p.id, 'お客様コード': D.cfg.sCode, 'ご依頼主電話番号': tel(D.cfg.tel), 'ご依頼主郵便番号': zip(D.cfg.zip), 'ご依頼主住所１': f.slice(0, 16), 'ご依頼主住所２': f.slice(16, 32), 'ご依頼主名称１': m.slice(0, 16), 'ご依頼主名称２': m.slice(16, 32), '荷姿': '001', '品名１': wide(goods(p)).slice(0, 16), '品名２': fragile(p) ? 'ワレモノ注意' : '', '指定シール１': fragile(p) ? '011' : '', '出荷個数': '1', 'スピード指定': '000', 'クール便指定': '001', '出荷日': day.replace(/-/g, '') }); })); } },
    { method: 'OCS', title: '海外（OCS）', file: 'OCS_送り状とインボイス', utf8: true, need: function () { return []; }, note: 'i-WiLLへの直接取込形式ではなく、入力・OCS依頼の参考一覧です。USD価格・原産国・確定HSと候補・重量・付随書類を出力します。実売額と無償品の税関評価・仕向国の規制を確認してください。',
      check: function (p) { var o = []; if (!p.name || !p.addr || !p.country) o.push('宛先が足りません'); if (!p.tel) o.push('電話番号がありません'); if (/[^\u0000-\u024f\u2010-\u2019]/.test(p.name + p.addr + p.bldg + p.pref)) o.push('宛先にローマ字以外の文字があります'); p.lines.forEach(function (l) { if (!l.en) o.push('英語名がありません: ' + l.name); }); return o; },
      rows: function (ps, day) { return ['発送ID,発送日,荷受人 氏名,住所1（建物・部屋）,住所2（番地・市）,州・県,郵便番号,国,電話番号,メール,荷物の合計点数,商品コード,品名（英語）,品名（日本語）,素材,数量,通貨,参考単価 USD,参考小計 USD,原産国,HSコード（確定）,HS候補（未確定）,単品正味重量(g),梱包総重量(g),梱包数,関税負担条件,実申告総額USD（発送ID単位・重複集計不可）,付随書類の有無（確認済）,試験報告書番号,輸入者税番号等（必要時）,書類準備状況,取扱注意,梱包サイズ(cm),容積重量(kg),備考／要確認'.split(',')].concat([].concat.apply([], ps.map(function (p) { var all = p.lines.reduce(function (n, l) { return n + l.qty; }, 0), d = p.customs || {}; return p.lines.map(function (l) { var notes = [l.gift ? '無償品・税関評価・金額配分要確認' : '実売額要確認', !l.hs ? 'HS未確定' : '', !l.net ? '正味重量未入力' : '', !l.priceUSD ? '参考単価なし' : '', l.report ? '仕向国適合要確認' : '', !d.weight || /想定/.test(d.note) ? '重量は想定・発送前に計量' : ''].filter(Boolean).join('／'); return [p.id, day, p.name, p.bldg, p.addr, p.pref, p.zip, p.country, p.tel, p.mail, all, l.code, l.en, l.name + ' ' + l.design, l.material, l.qty, 'USD', l.priceUSD, l.priceUSD === '' ? '' : Math.round(l.priceUSD * l.qty * 100)/100, l.origin, l.hs, l.hsCandidate, l.net, d.weight || p.pack.gross || '', d.packs, d.terms, d.value, d.attached, l.report, d.importer, d.status, fragile(p) ? 'FRAGILE / 壊れ物注意' : '', p.pack.size ? p.pack.size.join(' x ') : '', p.pack.volume || '', notes]; }); }))); } }
  ];
  function home(p) { var o = [], bad; if (!p.name) o.push('氏名がありません'); if (!p.pref || !p.addr) o.push('住所がありません'); if (!zip(p.zip)) o.push('郵便番号が7桁ではありません'); var t = tel(p.tel).replace(/-/g, ''); if (t.length < 10 || t.length > 11) o.push('電話番号を確認してください'); bad = lost(tidy(p.name + p.pref + p.addr + p.bldg)); if (bad.length) o.push('送り状に使えない文字: ' + bad.join(' ')); return o; }
  var cell = function (v) { return typeof v === 'string' && /^[=+@\t\r]/.test(v) && !/^\+[0-9 ()-]+$/.test(v) ? "'" + v : v; };
  var save = function (name, bytes) { var a = el('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'text/csv' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000); };

  /* ---- 追跡番号 ---- */
  var good = function (no) { return !/^\d{12}$/.test(no) || Number(no.slice(0, 11)) % 7 === Number(no[11]); };
  function parse(t) { var rows = [], r = [], v = '', q = false, i, c; t = t.replace(/^\ufeff/, ''); for (i = 0; i < t.length; i++) { c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; } else if (c === '"') q = true; else if (c === ',' || c === '\t') { r.push(v); v = ''; } else if (c === '\n') { r.push(v.replace(/\r$/, '')); rows.push(r); r = []; v = ''; } else v += c; } if (v || r.length) { r.push(v.replace(/\r$/, '')); rows.push(r); } return rows; }
  var text = function (buf) { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('shift_jis').decode(buf); } };
  var clean = function (s) { return String(s || '').normalize('NFKC').replace(/^=?"?|"$/g, '').trim(); };
  function read(t) {
    var rows = parse(t).map(function (r) { return r.map(clean); }), known = {}, out = [], seen = {}; D.parcels.forEach(function (p) { known[p.id] = p; });
    var h = rows.findIndex(function (r) { return r.some(function (c) { return /伝票番号|送り状(No|番号)|運送状番号|waybill|awb/i.test(c); }); }), head = h < 0 ? [] : rows[h];
    var find = function (re) { return head.findIndex(function (c) { return re.test(c); }); };
    var n = find(/^伝票番号|問.?合.?せ.?送り状|送り状(No|番号)|運送状番号|waybill|awb/i), d = find(/^(出荷(予定|確定)?日|発送日)/), k = find(/^削除区分/);
    if (n < 0) throw new Error('追跡番号の列が見つかりません。見出しの付いたCSVを選んでください。');
    rows.slice(h + 1).forEach(function (r) {
      var id = r.find(function (c) { return known[c]; }), no = (r[n] || '').replace(/[\s-]/g, ''), x = (d < 0 ? '' : r[d]).match(/^(\d{4})[/-]?(\d{1,2})[/-]?(\d{1,2})/); if (!no || (k >= 0 && r[k] === '2')) return;
      if (!id) { out.push({ no: no, why: '合う発送IDがありません' }); return; }
      var p = known[id], o = { id: id, no: no, p: p, date: x ? x[1] + '-' + ('0' + x[2]).slice(-2) + '-' + ('0' + x[3]).slice(-2) : $('day').value };
      if (p.no.replace(/-/g, '') === no) o.why = '登録済みです'; else if (p.no) o.why = '別の番号（' + p.no + '）が登録済みです'; else if (seen[id]) { o.why = '同じ発送IDが2行あります'; if (!seen[id].why) seen[id].why = o.why; } else if (!/^[0-9A-Za-z]{8,20}$/.test(no)) o.why = '番号の形が違います';
      seen[id] = seen[id] || o; out.push(o);
    });
    return out;
  }

  /* ---- 表示 ---- */
  var early = function (p) { return p.status !== '入荷待ち' && ($('early').checked || p.status !== '発送日前'); };
  var open = function () { return D.parcels.filter(function (p) { return !p.no && p.status !== '入力不備' && early(p); }); };
  var item = function (p) { return p.lines.map(function (l) { return l.name + ' ' + l.design + '×' + l.qty; }).join('、'); };
  var info = function (p, extra) { return el('div', '', el('b', '', p.id + '　' + p.name), el('div', 's', item(p)), extra); };

  // The pinned PDF library never receives network URLs or transmits any shipment information.
  var pdfReady = null, packetUrl = '', packetBusy = false;
  var pdfScripts = [["pdf-pack-1.js","sha384-wlYO1ovXHXjhXJkdvbu8LyX0Retk8WeZaIsoZKs1EUV9McNCUrpkKycvndJ2e6wZ"],["pdf-pack-2.js","sha384-5T8Wpm0bqdtcDc+lpltpb2lfJCRbEvS898t8GRItij66jASm5d0sh3roKkyGIwGh"],["pdf-pack-3.js","sha384-Mwk//wDzPl6i+jywcdpf7gXumBol3Ox+6ghbGAuOV9/so9NviOijfUEiNCTsdnNY"],["pdf-pack-4.js","sha384-ulkg5UPe4d5MEV3BSonfJ7o4D0q7zlc9BLWKvaBz6nBYZQtJKx6HMHjZomzsPx3p"],["pdf-pack-5.js","sha384-6pMtS7xOlljMM3H7Tkq5rMlq79Uv31xA2I1HZQo1d4x6PP2xlo+VXGLCqIH6qP9K"],["pdf-pack-6.js","sha384-dpgMihcset+jwCbHE81IglAxXWvDQHmcqj8xjq7fu50y/AvtHLHhWssJcDMAPTe1"],["pdf-pack-7.js","sha384-zgWgTTxF2gGdmQVqhDA6AgIltYIkBIKSy9heD0P+cyOR63eraTHrkZVCuZSCF0Ln"]];
  function loadPdfLibrary() {
    if (window.SSKPDF) return Promise.resolve(window.SSKPDF.PDFDocument);
    if (!pdfReady) pdfReady = pdfScripts.reduce(function(chain, f) {
      return chain.then(function() { return new Promise(function(ok, fail) {
        var script = document.createElement('script');
        script.src = 'https://ssk-pc.github.io/hassou-kanri/vendor/' + f[0];
        script.integrity = f[1]; script.crossOrigin = 'anonymous';
        script.onload = ok; script.onerror = function() { fail(new Error('PDF印刷機能を読み込めません。時間をおいて再実行してください。')); };
        document.head.appendChild(script);
      }); });
    }, Promise.resolve()).then(function() { if (!window.SSKPDF) throw new Error('PDF機能の読み込みに失敗しました'); return window.SSKPDF.PDFDocument; }).catch(function(e){pdfReady=null;throw e;});
    return pdfReady;
  }
  function packetCandidates() {
    var suffix = $('packet-group').value === 'goshuin' ? '-B' : '-A';
    return D.parcels.filter(function(p) { return p.id.endsWith(suffix) && (p.status === '発送待ち' || ($('early').checked && p.status === '発送日前')) && (!$('packet-sea').checked || p.method === 'OCS'); });
  }
  function packetSelected() { return Array.from($('packet-ids').querySelectorAll('input:checked')).map(function(x){return x.value;}); }
  function packetCount() {
    var n = packetSelected().length;
    $('packet-count').textContent = n+'件を選択（最大100件）';
    $('packet-build').disabled = packetBusy || n<1 || n>100;
  }
  function packetChoose() {
    if (!D || packetBusy) return;
    var ps = packetCandidates();
    $('packet-ids').replaceChildren.apply($('packet-ids'), ps.length ? ps.map(function(p) {
      var x = el('input'); x.type = 'checkbox'; x.value = p.id; x.checked = false; x.onchange=packetCount;
      var label = el('label','',x,' '+p.id+'　'+p.method+'　'+p.qty+'点'+(p.rule.note?'　'+p.rule.note:''));
      label.style.display='block';label.style.padding='5px';return label;
    }) : [el('p','mut','この発送便に対象の荷物はありません。入荷待ちの御朱印は選択されません。')]);
    packetCount(); packetGo();
  }
  // 送り状CSVと同じ並び・同じ配送方法の単位で、50件ずつのボタンを出す
  function packetGo() {
    var size = 50, ps = D.parcels.filter(function (p) { return p.status === '発送待ち' || ($('early').checked && p.status === '発送日前'); });
    var kinds = [['ネコポス', function (p) { return p.method === 'ネコポス' && !p.check; }], ['佐川急便', function (p) { return p.method === '佐川急便' && !p.check; }], ['海外（OCS）', function (p) { return p.method === 'OCS' && !p.check; }], ['配送方法が未定（先に「1 配送方法を決める」へ）', function (p) { return !!p.check; }]];
    var out = [];
    [['goods', '-A', 'グッズ便'], ['goshuin', '-B', '御朱印便']].forEach(function (g) {
      kinds.forEach(function (k) {
        var list = ps.filter(function (p) { return p.id.endsWith(g[1]) && k[1](p); }); if (!list.length) return;
        var row = el('div', 'row'), noCsv = list.filter(function (p) { return !p.csv; }).length, use = {};
        list.forEach(function (p) { var k = p.pack.key ? p.pack.label : '大きい箱など（要確認）'; use[k] = (use[k] || 0) + 1; });
        for (var i = 0; i < list.length; i += size) (function (part, from) {
          var b = btn((from + 1) + '〜' + (from + part.length) + '件目を印刷（' + part[0].id + ' 〜 ' + part[part.length - 1].id + '）', function () { makePacket(part.map(function (p) { return p.id; }), g[0]); }, true);
          b.disabled = packetBusy; row.append(b);
        })(list.slice(i, i + size), i);
        out.push(el('div', 'car', el('h3', '', g[2] + '　' + k[0] + '　' + list.length + '件'), el('p', 'mut', '使う梱包資材：' + Object.keys(use).sort().map(function (k) { return k + ' ' + use[k] + '枚'; }).join('、')), noCsv ? el('p', 'warn', '送り状CSVをまだ作っていない荷物が' + noCsv + '件あります。') : null, row));
      });
    });
    $('packet-go').replaceChildren.apply($('packet-go'), out.length ? out : [el('p', 'mut', 'いま印刷する荷物はありません。発送開始日前に準備するときは画面上の「発送開始日前の注文も含める」に印を付けてください。')]);
  }
  ['packet-group','packet-sea'].forEach(function(id){$(id).onchange=packetChoose;});
  $('packet-all').onclick=function(){Array.from($('packet-ids').querySelectorAll('input')).forEach(function(x,i){x.checked=i<100;});packetCount();};
  $('packet-none').onclick=function(){Array.from($('packet-ids').querySelectorAll('input')).forEach(function(x){x.checked=false;});packetCount();};
  function packetBytes(s){var a=atob(s),b=new Uint8Array(a.length);for(var i=0;i<a.length;i++)b[i]=a.charCodeAt(i);return b;}
  // Draw readable A4 pages using the browser's Japanese fonts, including customer-facing Japanese/English slips.
  async function packetTable(pdf,title,sub,headers,widths,rows) {
    var W=1240,H=1754,M=68,tw=W-M*2,ctx,canvas,y,pageNo=0;
    var font='28px "Noto Sans CJK JP","Hiragino Kaku Gothic ProN",Meiryo,sans-serif';
    function wrap(t,w){
      var out=[],line=''; String(t==null?'':t).split('\n').forEach(function(par,k){
        if(k){out.push(line);line='';}
        Array.from(par).forEach(function(ch){if(line && ctx.measureText(line+ch).width>w){out.push(line);line=ch;}else line+=ch;});
      });out.push(line);return out;
    }
    function row(cells,head){
      var x=M;ctx.font=head?'bold '+font:font;
      var wrapped=cells.map(function(t,i){return wrap(t,widths[i]-26);}),rh=Math.max.apply(null,wrapped.map(function(ls){return ls.length;}))*39+24;
      if(!head&&rh>H-340)throw new Error('集品表の1行が長すぎます。件数を分けてください。');
      if(!head&&y+rh>H-95)return false;
      ctx.fillStyle=head?'#e9eeee':'#ffffff';ctx.fillRect(M,y,tw,rh);ctx.strokeStyle='#c3c9c9';ctx.lineWidth=1.5; ctx.strokeRect(M,y,tw,rh);
      wrapped.forEach(function(ls,i){ctx.fillStyle='#142323';ctx.font=head?'bold '+font:font;ls.forEach(function(t,k){ctx.fillText(t,x+12,y+34+k*39,widths[i]-23);});x+=widths[i];if(i<wrapped.length-1){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y+rh);ctx.stroke();}});
      y+=rh;return true;
    }
    function start(){
      canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;ctx=canvas.getContext('2d');
      ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);ctx.fillStyle='#142323';ctx.font='bold 48px "Noto Sans CJK JP",sans-serif';ctx.fillText(title,M,104,W-M*2);
      ctx.font=font;var ss=wrap(sub,tw);ss.forEach(function(s,i){ctx.fillText(s,M,158+i*39);});
      y=174+39*ss.length;row(headers,true);pageNo++;
    }
    async function finish(){
      ctx.fillStyle='#54605d';ctx.font='24px sans-serif';ctx.fillText(String(pageNo),W-M-40,H-42);
      var png=await pdf.embedPng(canvas.toDataURL('image/png')),p=pdf.addPage([595.28,841.89]);
      p.drawImage(png,{x:0,y:0,width:595.28,height:841.89});canvas.width=canvas.height=1;
    }
    start();
    for(var i=0;i<rows.length;i++){if(!row(rows[i],false)){await finish();start();if(!row(rows[i],false))throw new Error('1行の明細が大きすぎます。');}}
    await finish();
  }
  // A4 1枚の上半分＝ピッキングリスト（外に仮止め）、下半分＝注文票（同封）。入りきらない荷物は1枚ずつに分ける
  function packetSheet(ctx, kind, p, top, H, scale, draw, no, sender) {
    var L = 60, R = 1180, W = R - L, y = top + 44, F = '"Noto Sans CJK JP","Hiragino Kaku Gothic ProN",Meiryo,sans-serif', sea = p.method === 'OCS';
    function put(t, x, yy, size, bold, color, max, align) { ctx.font = (bold ? 'bold ' : '') + size + 'px ' + F; ctx.textAlign = align || 'left'; ctx.fillStyle = color || '#142323'; if (draw) ctx.fillText(t, x, yy, max); ctx.textAlign = 'left'; }
    function wrap(t, w, size, bold) { ctx.font = (bold ? 'bold ' : '') + size + 'px ' + F; var out = [], line = ''; (/^[\x20-\x7e]+$/.test(t) ? String(t).match(/\S+\s*/g) || [''] : Array.from(String(t))).forEach(function (c) { if (line && ctx.measureText(line + c).width > w) { out.push(line); line = c; } else line += c; }); out.push(line); return out; }
    var total = p.lines.reduce(function (n, l) { return n + l.qty; }, 0), size = Math.round(32 * scale), step = Math.round(size * 1.3), pad = Math.round(12 * scale);
    if (kind === 'pick') {
      if (draw) { ctx.fillStyle = '#142323'; ctx.fillRect(L, y, W, 54); }
      put('ピッキングリスト　外に仮止め → 送り状を貼ったら外す', L + 16, y + 38, 28, true, '#ffffff', W - 200); put(no, R - 16, y + 38, 28, true, '#ffffff', 160, 'right');
      y += 54;
      put(p.id, L, y + 84, 82, true, '', 560);
      var how = p.check ? '配送方法 未定' : p.method; if (draw) { ctx.strokeStyle = '#142323'; ctx.lineWidth = 4; ctx.strokeRect(R - 400, y + 20, 398, 74); } put(how, R - 201, y + 72, 42, true, '', 376, 'center');
      y += 148; put((p.to || '氏名なし') + ' 様', L, y, 42, true, '', 700); put((p.place || '') + '　計' + total + '点', R, y, 34, true, '', 400, 'right');
      // 梱包資材：記号を大きく、名前と品番を横に
      y += 78; if (draw) { ctx.fillStyle = p.pack.key ? '#142323' : '#b3261e'; ctx.fillRect(L, y - 54, 68, 68); } put(p.pack.key || '？', L + 34, y, 54, true, '#ffffff', 60, 'center');
      put('梱包資材' + (p.pack.code ? '　' + p.pack.code : '') + (sea ? '　想定 ' + ((p.weight || p.pack.gross) / 1000).toFixed(2) + 'kg（要計量）' : ''), L + 86, y - 30, 24, false, '#54605d', p.pack.fragile ? 720 : W - 90);
      put(p.pack.key ? p.pack.label.slice(2) : p.pack.label, L + 86, y + 10, 38, true, p.pack.key ? '' : '#b3261e', p.pack.fragile ? 720 : W - 90);
      if (p.pack.fragile) { if (draw) { ctx.fillStyle = '#b3261e'; ctx.fillRect(R - 290, y - 42, 288, 54); } put('壊れ物注意', R - 146, y - 2, 36, true, '#ffffff', 270, 'center'); }
      y += 28;
    } else {
      put(sea ? '注文票 / Order Slip' : '注文票', L, y + 40, 42, true, '', 620); put(sender || '', R, y + 36, 26, false, '', 480, 'right');
      y += 84; put('注文番号' + (sea ? ' / Order No.' : '') + '：' + p.order + '　　発送ID' + (sea ? ' / Shipment ID' : '') + '：' + p.id + '　　合計' + (sea ? ' / Total' : '') + ' ' + total + '点', L, y, 26, false, '', W);
      y += 20;
    }
    p.lines.forEach(function (l) {
      var name = wrap(l.name + ' ' + l.design + (l.gift ? '（非売品）' : ''), W - 250, size, true), sub = [l.code];
      if (kind === 'slip' && sea && l.en) sub = sub.concat(wrap(l.en + (l.gift ? ' (Free gift)' : ''), W - 250, Math.round(size * .75)));
      var small = Math.round(size * .75), h = pad * 2 + name.length * step + sub.length * Math.round(small * 1.3);
      if (draw) { ctx.strokeStyle = '#b9c0c0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke(); }
      var x = L + 8; if (kind === 'pick') { if (draw) { ctx.strokeStyle = '#142323'; ctx.lineWidth = 3; ctx.strokeRect(L + 8, y + h / 2 - size * .6, size * 1.2, size * 1.2); } x = L + 76; }
      var yy = y + pad + size * .95; name.forEach(function (t) { put(t, x, yy, size, true, '', W - 230); yy += step; }); yy -= size * .2; sub.forEach(function (t) { put(t, x, yy, small, false, '#54605d', W - 230); yy += Math.round(small * 1.3); });
      put('×' + l.qty, R - 10, y + h / 2 + size * .5, Math.round(size * 1.4), true, kind === 'pick' && l.qty > 1 ? '#b3261e' : '', 150, 'right');
      y += h;
    });
    if (draw) { ctx.strokeStyle = '#b9c0c0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke(); }
    if (kind === 'slip' && p.later) {
      var big = 28, ja = ['御朱印は別便でお届けします', 'ご注文の限定御朱印は、準備が整いしだい、後日あらためて発送いたします。この荷物には入っておりません。'], text = wrap(ja[1], W - 40, 24), en = sea ? wrap('Your limited goshuin (temple seal) will be shipped separately at a later date. It is not included in this parcel.', W - 40, 22) : [], bh = 52 + text.length * 32 + en.length * 30 + 12;
      y += 16; if (draw) { ctx.strokeStyle = '#142323'; ctx.lineWidth = 2.5; ctx.strokeRect(L, y, W, bh); } put(ja[0], L + 20, y + 40, big, true, '', W - 40); var ty = y + 52;
      text.forEach(function (t) { ty += 30; put(t, L + 20, ty, 24, false, '', W - 40); }); en.forEach(function (t) { ty += 30; put(t, L + 20, ty, 22, false, '', W - 40); }); y += bh;
    }
    if (kind === 'pick') {
      var tips = p.pack.notes || [], ts = Math.max(20, Math.round(25 * scale)), tl = Math.round(ts * 1.32), blocks = tips.map(function (t) { return wrap(t, W - 74, ts); }), th = blocks.reduce(function (n, b) { return n + b.length * tl; }, 0) + 20;
      if (tips.length) {
        y += 12; if (draw) { ctx.fillStyle = '#fff4dc'; ctx.fillRect(L, y, W, th); ctx.strokeStyle = '#c98a10'; ctx.lineWidth = 2; ctx.strokeRect(L, y, W, th); }
        var ny = y + 6; blocks.forEach(function (b) { if (draw) { ctx.strokeStyle = '#142323'; ctx.lineWidth = 2; ctx.strokeRect(L + 14, ny + tl * .22, ts * .8, ts * .8); } b.forEach(function (t) { ny += tl; put(t, L + 50, ny - tl * .12, ts, false, '', W - 64); }); }); y += th;
      }
      var notes = []; if (p.later) notes.push('御朱印は後日の別便です（この荷物には入れない）'); if (p.check) notes.push('配送方法が未定です。送り状を出す前に「1 配送方法を決める」で決めてください');
      if (p.bad && p.bad.length) notes.push('送り状に入りません：' + p.bad.join('、'));
      if (p.rule) notes.push(p.rule); if (p.documents.length) notes.push('この後に出る書類：' + p.documents.map(function (d) { return d.label; }).join('、')); if (p.missing.length) notes.push('不足：' + p.missing.join('、'));
      y += 8; notes.forEach(function (t) { wrap(t, W, 24).forEach(function (q) { y += 32; put(q, L, y, 24, false, /^(不足|送り状)/.test(t) ? '#b3261e' : '', W); }); });
    }
    return y <= top + H - 26;
  }
  async function packetParcel(pdf, p, no, sender) {
    var scales = [1, .88, .78, .7];
    function fit(ctx, kind, H) { return scales.find(function (k) { return packetSheet(ctx, kind, p, 0, H, k, false, no, sender); }); }
    function page() { var c = document.createElement('canvas'); c.width = 1240; c.height = 1754; var x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, 1240, 1754); return x; }
    async function add(ctx) { var png = await pdf.embedPng(ctx.canvas.toDataURL('image/png')); pdf.addPage([595.28, 841.89]).drawImage(png, { x: 0, y: 0, width: 595.28, height: 841.89 }); ctx.canvas.width = ctx.canvas.height = 1; }
    var ctx = page(), a = fit(ctx, 'pick', 877), b = fit(ctx, 'slip', 877);
    if (a && b) {
      packetSheet(ctx, 'pick', p, 0, 877, a, true, no, sender); packetSheet(ctx, 'slip', p, 877, 877, b, true, no, sender);
      ctx.setLineDash([14, 10]); ctx.strokeStyle = '#7b8583'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 877); ctx.lineTo(1240, 877); ctx.stroke(); ctx.setLineDash([]);
      await add(ctx); return;
    }
    for (var kind of ['pick', 'slip']) {
      var k = fit(ctx, kind, 1754);
      if (k) { var one = page(); packetSheet(one, kind, p, 0, 1754, k, true, no, sender); await add(one); }
      else await packetTable(pdf, kind === 'pick' ? 'ピッキングリスト（外に仮止め）' : p.method === 'OCS' ? '注文票 / Order Slip' : '注文票', (kind === 'pick' ? no + '　' + p.to + ' 様　' + p.method + '　梱包資材：' + p.pack.label + (p.pack.fragile ? '　【壊れ物注意】' : '') + '　' + p.missing.concat(p.pack.notes || []).join('　') : sender) + (kind === 'slip' && p.later ? '\n【御朱印は別便でお届けします】ご注文の限定御朱印は、準備が整いしだい、後日あらためて発送いたします。' + (p.method === 'OCS' ? ' Your limited goshuin will be shipped separately at a later date.' : '') : '') + '\n発送ID：' + p.id + '　注文番号：' + p.order, ['商品', 'コード', '数量'], [744, 235, 125], p.lines.map(function (l) { return [(kind === 'pick' ? '□ ' : '') + l.name + ' ' + l.design + (l.gift ? '（非売品）' : '') + (kind === 'slip' && p.method === 'OCS' && l.en ? '\n' + l.en : ''), l.code, l.qty]; }));
    }
  }
  async function makePacket(ids,group){
    if(packetBusy)return;
    var early=$('early').checked;
    if(!ids.length||ids.length>100)return;
    packetBusy=true;packetCount();packetGo();$('packet-result').replaceChildren();
    if(packetUrl){URL.revokeObjectURL(packetUrl);packetUrl='';}
    $('packet-status').textContent='対象の注文・添付資料を確認しています…';
    try{
      var data = await call('getPrintPacket',ids,group,early), Lib=await loadPdfLibrary(), pdf=await Lib.create(), parsed={}, problems=[];
      $('packet-status').textContent='ピッキングリストと注文票を作成しています…';
      var m=new Map(),total=0;
      data.parcels.forEach(function(p){p.lines.forEach(function(l){var k=l.code, t=m.get(k);if(!t){t={name:l.name+' '+l.design+(l.gift?'（非売品）':''),code:l.code,ids:new Map()};m.set(k,t);} t.ids.set(p.id,(t.ids.get(p.id)||0)+l.qty);total+=l.qty;});});
      var pickRows=[];m.forEach(function(t){var pairs=Array.from(t.ids);for(var i=0;i<pairs.length;i+=12){var part=pairs.slice(i,i+12);pickRows.push(['□',t.name+'\n'+t.code,part.reduce(function(sum,a){return sum+a[1];},0),part.map(function(a){return a[0]+'×'+a[1];}).join('、')]);}});
      if($('packet-total').checked)await packetTable(pdf,'商品別の合計表（作業用）', (group==='goshuin'?'御朱印便（後日発送）':'グッズ便（先行発送）')+'　'+data.today+'　'+data.parcels.length+'件・合計'+total+'点', ['確認','商品・コード','数量','振り分け（発送ID×個数）'],[94,386,100,524],pickRows);
      // Validate original PDF pages before making the internal distribution sheet.
      for(var key of Object.keys(data.files)){try{parsed[key]=await Lib.load(packetBytes(data.files[key].b64));if(!parsed[key].getPageCount())throw Error('empty');}catch(e){parsed[key]=null;}}
      data.parcels.forEach(function(p){p.documents=p.documents.filter(function(d){if(parsed[d.key])return true;p.missing.push(d.label+'：原本PDFを読み込めません');return false;});p.missing.forEach(function(s){problems.push(p.id+'　'+s);});});
      for(var i=0;i<data.parcels.length;i++){
        var p=data.parcels[i],lineMap=new Map(),car=CARS.find(function(c){return c.method===p.method;}),now=D.parcels.find(function(x){return x.id===p.id;});
        p.lines.forEach(function(l){var t=lineMap.get(l.code);if(t)t.qty+=l.qty;else lineMap.set(l.code,Object.assign({},l));});
        p.lines=Array.from(lineMap.values());p.bad=car&&now&&p.method!=='OCS'?car.check(now):[];
        await packetParcel(pdf,p,(i+1)+' / '+data.parcels.length,data.sender);
        for(var d of p.documents){var src=parsed[d.key];for(var page of await pdf.copyPages(src,src.getPageIndices()))pdf.addPage(page);}
      }
      var bytes=await pdf.save();
      if(bytes.length>65*1024*1024)throw Error('PDF容量が大きすぎます。発送IDを分けて作成してください。');
      packetUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
      var link=el('a','',problems.length?'不足資料を確認してPDFを開く・印刷':'PDFを開く・印刷');link.href=packetUrl;link.target='_blank';link.rel='noopener noreferrer';link.style.cssText='display:inline-block;background:#087469;color:white;padding:12px 16px;border-radius:6px;text-decoration:none;font-weight:bold';
      var download=el('a','','PDF保存');download.href=packetUrl;download.download='ピッキング_'+data.parcels[0].id+'から'+data.parcels.length+'件_'+data.today+'.pdf';download.style.marginLeft='12px';
      var notes=problems.length?el.apply(null,['ul','warn'].concat(problems.map(function(s){return el('li','',s);}))):null;
      $('packet-result').append(link,download,notes);$('packet-status').scrollIntoView({block:'center'});$('packet-status').textContent=pdf.getPageCount()+'ページ作成。'+(problems.length?'不足・要確認資料があります。登録済み資料のみ出力します。':'')+' PDFを開き、A4・片面・倍率100%で印刷してください。';
    }catch(e){$('packet-status').textContent='作成できませんでした：'+(e.message||String(e));}
    finally{packetBusy=false;packetCount();packetGo();}
  }
  $('packet-build').onclick=function(){makePacket(packetSelected(),$('packet-group').value);};
  function documentLinks(p) {
    if (p.method !== 'OCS') return null;
    var d = p.customs || {}, links = [], seen = {};
    function append(label, url) {
      if (!url || !/^https:\/\/(drive|docs)\.google\.com\//.test(url) || seen[url]) return;
      seen[url] = true; var a = el('a', '', label); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; links.push(a, document.createTextNode('　'));
    }
    append('Invoice PDF', d.invoice); append('OCS運送状', d.awb); append('Packing List', d.packing);
    p.lines.forEach(function (l) { append(l.name + '試験報告書', l.reportURL); append(l.name + '署名済補足証明', l.certURL); });
    append('その他資料', d.other);
    if (D.exportPick) append('発送IDで添付書類を確認・印刷', D.exportPick);
    return el.apply(null, ['div', 's', '書類準備：' + (d.status || '要確認') + '　'].concat(links));
  }
  function draw() {
    if (!D) return; $('all').hidden = false; packetChoose(); $('ttl').textContent = '発送作業（' + D.title + '）'; if (!$('day').value) $('day').value = D.today;
    var st = D.parcels.filter(function (p) { return p.status === '入荷待ち'; }); $('stock').hidden = !st.length;
    if (st.length) { $('stk').textContent = st.length + '件の荷物が、御朱印の入荷を待っています（' + (D.eta ? D.eta.replace(/^\d+-0?(\d+)-0?(\d+)$/, '$1/$2') + 'ごろの予定' : '予定日は未定') + '）。届くまで、下の送り状と追跡番号の欄には出ません。'; $('come').textContent = '御朱印が届いた（' + $('day').value.replace(/^\d+-0?(\d+)-0?(\d+)$/, '$1/$2') + 'で記録）'; }
    var ck = open().filter(function (p) { return p.check || (p.method !== 'OCS' && !p.fixed && !p.csv && p.pack.method && p.pack.method !== p.method); }), can = ck.filter(function (p) { return p.pack.method; }), nn = can.filter(function (p) { return p.pack.method === 'ネコポス'; }).length;
    $('chk').hidden = !ck.length; $('chk-all').hidden = !can.length; $('chk-all').textContent = '目安どおりに決める（ネコポス ' + nn + '件・佐川急便 ' + (can.length - nn) + '件）';
    $('chk-all').onclick = function () { if (!confirm(can.length + '件の配送方法を、目安どおりに保存します。よろしいですか？')) return; run('保存しています。件数が多いと1分ほどかかります…', can.length + '件の配送方法を決めました。', ['saveMethods', can.map(function (p) { return { id: p.id, method: p.pack.method }; })]); };
    $('chk').querySelector('ul').replaceChildren.apply($('chk').querySelector('ul'), ck.map(function (p) { return el('li', 'w', info(p, el('div', 's' + (p.pack.method ? '' : ' warn'), '目安：' + p.pack.label + (p.pack.method ? ' → ' + p.pack.method : '') + '　約' + p.pack.gross + 'g' + (p.check ? '' : '　いまの設定：' + p.method))), el('div', 'act', btn('ネコポス', function () { run('保存しています…', p.id + ' をネコポスにしました。', ['saveMethod', p.id, 'ネコポス']); }), btn('佐川急便', function () { run('保存しています…', p.id + ' を佐川急便にしました。', ['saveMethod', p.id, '佐川急便']); }))); }));
    $('cars').replaceChildren.apply($('cars'), CARS.map(function (c) {
      var ps = open().filter(function (p) { return p.method === c.method && !p.check && ($('redo').checked || !p.csv); }), ng = [], ok = [];
      ps.forEach(function (p) { var w = c.check(p); if (w.length) ng.push([p, w]); else ok.push(p); });
      var pick = function () { return ok.filter(function (p) { return !off[p.id]; }); }, b = btn('', function () { make(c, pick()); }, true), miss = c.need();
      var label = function () { b.textContent = 'CSVをダウンロード（' + pick().length + '件）'; b.disabled = !pick().length; }; label();
      return el('div', 'car', el('h3', '', c.title), c.note ? el('p', 'mut', c.note) : null, miss.length ? el('p', 'warn', '「設定・使い方」に' + miss.join('と') + 'が入っていません。CSVは作れますが、送り状ソフトで補う必要があります。') : null, el('div', 'row', b),
        el.apply(null, ['ul', ''].concat(ok.map(function (p) { var x = el('input'); x.type = 'checkbox'; x.checked = !off[p.id]; x.setAttribute('aria-label', p.id + 'をCSVに入れる'); x.onchange = function () { off[p.id] = !x.checked; label(); }; return el('li', '', el('div', '', info(p, p.csv ? el('div', 's', 'CSV作成済み ' + p.csv) : null), documentLinks(p)), x); }), ng.map(function (q) { return el('li', '', info(q[0], el('div', 's bad', 'CSVに入りません：' + q[1].join('、')))); }))));
    }));
    var hs = open(), kept = {}; typed().forEach(function (r) { kept[r.id] = r.no; }); $('hand').replaceChildren.apply($('hand'), hs.length ? hs.map(function (p) {
      var x = el('input'), n = el('div', 's'); x.type = 'text'; x.inputMode = 'numeric'; x.autocomplete = 'off'; x.dataset.id = p.id; x.setAttribute('aria-label', p.id + 'の追跡番号'); x.placeholder = p.method + 'の番号';
      x.value = kept[p.id] || ''; x.oninput = function () { var v = clean(x.value).replace(/[\s-]/g, ''); n.textContent = v && !good(v) ? '番号の打ち間違いの可能性があります。送り状と見比べてください。' : ''; n.className = 's warn'; count(); };
      x.onkeydown = function (e) { if (e.key !== 'Enter') return; e.preventDefault(); var all = [].slice.call(document.querySelectorAll('#hand input')), i = all.indexOf(x); (all[i + 1] || $('keep')).focus(); };
      return el('li', 'w', info(p, n), x);
    }) : [el('li', '', '番号を待っている荷物はありません。')]); count();
    showGot(); mail();
  }
  var typed = function () { return [].slice.call(document.querySelectorAll('#hand input')).map(function (x) { return { id: x.dataset.id, no: clean(x.value).replace(/[\s-]/g, ''), date: $('day').value }; }).filter(function (r) { return r.no; }); };
  function count() { var n = typed().length; $('keep').disabled = !n; $('keep').textContent = n ? n + '件の番号を保存' : '入力した番号を保存'; }
  function showGot() {
    $('got').replaceChildren.apply($('got'), got.map(function (g) { return el('li', '', el('div', '', el('b', '', (g.id ? g.id + '　' + g.p.name : '不明') + '　' + g.no), el('div', 's ' + (g.why ? (g.why === '登録済みです' ? '' : 'bad') : 'ok'), g.why || '発送日 ' + g.date.replace(/-/g, '/') + (good(g.no) ? '' : '（番号の形を確認してください）')))); }));
    var n = got.filter(function (g) { return !g.why; }).length; $('put').hidden = !n; $('put').textContent = n + '件の追跡番号を登録';
  }
  function mail() {
    var w = D.parcels.filter(function (p) { return p.no && !p.mailed; });
    $('mail').textContent = (D.auto ? '自動送信：動いています。' : '自動送信：止まっています。') + '追跡番号を登録した翌日の朝9時ごろに送ります。' + (D.live ? '' : 'いまはテストモードです。購入者には送らず、見本だけを' + D.testTo + 'へ送ります。');
    $('auto').textContent = D.auto ? '自動送信を止める' : '自動送信を始める';
    $('wait').replaceChildren.apply($('wait'), w.map(function (p) { return el('li', 'w', info(p, el('div', 's' + (p.warn ? ' bad' : ''), p.method + ' ' + p.no + '　' + (p.warn || (p.entered ? p.entered + ' 登録' : '')))), el('div', 'act', btn('登録を取り消す', function () { run('取り消しています…', p.id + ' の登録を取り消しました。', ['clearTracking', p.id]); }))); }));
  }
  function make(c, ps) {
    if (busy || !ps.length) return;
    var day = $('day').value; if (!day) { say('発送日を入れてください。', true); return; }
    try { var rows = c.rows(ps, day), t = csv(c.utf8 ? rows.map(function (r) { return r.map(cell); }) : rows); save(c.file + '_' + day.replace(/-/g, '') + '_' + ps.length + '件.csv', c.utf8 ? new TextEncoder().encode('\ufeff' + t) : encode(t)); } catch (e) { say(e.message, true); return; }
    run('作成した記録を残しています…', c.title + 'のCSVを' + ps.length + '件分作りました。', ['markCsv', ps.map(function (p) { return p.id; })]);
  }
  $('early').onchange = $('redo').onchange = draw; $('again').onclick = function () { run('読み込んでいます…', '最新の内容です。', ['pageData']); };
  $('file').onchange = function () { var fs = [].slice.call($('file').files); Promise.all(fs.map(function (f) { return f.arrayBuffer(); })).then(function (bs) { try { got = [].concat.apply([], bs.map(function (b) { return read(text(b)); })); showGot(); say(got.length ? got.filter(function (g) { return !g.why; }).length + '件を登録できます。内容を確かめてください。' : '追跡番号の入った行がありません。', !got.length); } catch (e) { got = []; showGot(); say(e.message, true); } $('file').value = ''; }); };
  $('day').onchange = draw;
  $('come').onclick = function () { run('記録しています…', '入荷を記録しました。御朱印の荷物が発送待ちになりました。間違えたときは、「設定・使い方」の「御朱印の入荷日」を空欄に戻します。', ['setArrived', $('day').value]); };
  $('put').onclick = function () { var r = got.filter(function (g) { return !g.why; }).map(function (g) { return { id: g.id, no: g.no, date: g.date }; }); run('登録しています…', r.length + '件の追跡番号を登録しました。', ['saveTracking', r]).then(function (ok) { if (ok) { got = []; showGot(); } }); };
  $('keep').onclick = function () { var r = typed(); if (!$('day').value) { say('発送日を入れてください。', true); return; } run('保存しています…', r.length + '件の追跡番号を登録しました。', ['saveTracking', r]); };
  $('auto').onclick = function () { run('変更しています…', function (on) { D.auto = on; draw(); return on ? '自動送信を始めました。' : '自動送信を止めました。'; }, [D.auto ? 'stopAuto' : 'startAuto']); };
  run('読み込んでいます…', '準備ができました。', ['pageData']);
  if (google.script.url && google.script.url.getLocation) google.script.url.getLocation(function(loc) {
    if (loc.parameter && loc.parameter.print === '1') {
      $('packet-group').value = loc.parameter.group === 'goshuin' ? 'goshuin' : 'goods';
      $('early').checked = loc.parameter.early === '1';
      $('packet-sea').checked = loc.parameter.sea === '1';
      draw();
      $('packet-section').scrollIntoView();
    }
  });
})();
</script></body></html>
`;
