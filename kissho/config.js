// 受付と管理画面の接続先(Apps Script のウェブアプリ)
window.API = 'https://script.google.com/macros/s/AKfycbwGyavaTqnpdBhFI7BHv9sRPAWnku5ZSt8hATrkrcFopVejc6HlHqKlicXZyfqdCqek/exec';
// 種類・寸法・初穂料は公式ページの掲載値
window.P = [
  { k: 'sho', s: '小', n: '開運吉祥', h: 37, w: 25, a: 5000, b: 3000, t: '運を開き、幸せな一年を願う' },
  { k: 'chu', s: '中', n: '円福吉祥', h: 43, w: 25, a: 7000, b: 5000, t: '円満と福を招き、家族の幸せを願う' },
  { k: 'dai', s: '大', n: '招福吉祥', h: 44, w: 38, a: 10000, b: 7000, big: 1, t: '福を招き、幸せな一年を願う' },
  { k: 'toku', s: '特大', n: '福徳吉祥', h: 73, w: 65, a: 100000, b: 50000, big: 1, np: 'npToku', g: ['御縁柱(中)', '御縁柱(中)'], t: '福と徳を積み、幸せと繁栄を願う' },
  { k: 'cho', s: '超特大', n: '万福吉祥', h: 110, w: 70, a: 300000, b: 150000, big: 1, np: 'npCho', g: ['御縁柱(金)', '御縁柱(木)'], t: 'あらゆる福と幸せが訪れる' }
];
window.SLOTS = ['指定なし', '午前中', '12時〜14時', '14時〜16時', '16時〜18時', '18時〜21時'];
window.opt = (p, o) => (o === 'a' ? 'お札あり' : 'お札なし') + (p.g ? '・' + p.g[o === 'a' ? 0 : 1] : '');
window.lines = items => P.flatMap(p => ['a', 'b'].filter(o => items[p.k + o] > 0).map(o => ({ p, o, q: items[p.k + o], price: p[o], label: `${p.s} ${p.n} ${opt(p, o)}` })));
window.esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
window.yen = n => Number(n || 0).toLocaleString('ja-JP') + '円';
window.half = s => String(s).normalize('NFKC').replace(/[ー−‐–—]/g, '-');
window.call = async body => {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 45000);
  try { const r = await fetch(API, { method: 'POST', body: JSON.stringify(body), signal: c.signal }); return await r.json(); }
  catch (e) { return { ok: false, net: true, error: '通信できませんでした。電波の良い場所で、もう一度押してください。' }; }
  finally { clearTimeout(t); }
};
