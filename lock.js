// パスワードで秘密鍵を開き、取り込みデータを端末の中だけで復号する。
(() => {
  const $ = (id) => document.getElementById(id);
  const ITER = 600000, RSA = { name: 'RSA-OAEP', hash: 'SHA-256' };
  const b64 = (buf) => { let s = ''; new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
  const raw = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const say = (t) => { $('msg').textContent = t; };
  const load = async (f) => { const r = await fetch(f + '?t=' + Date.now(), { cache: 'no-store' }); if (r.status === 404) return null; if (!r.ok) throw new Error(f); return r.json(); };
  const wrapKey = async (pw, salt, iter) => {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  };
  // 端末に覚えさせるのは、取り出せない形の鍵だけ（パスワードは保存しない）
  const store = (mode, fn) => new Promise((ok, ng) => {
    const o = indexedDB.open('ssk-hassou', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('k');
    o.onerror = () => ng(o.error);
    o.onsuccess = () => { const t = o.result.transaction('k', mode), q = fn(t.objectStore('k')); t.oncomplete = () => { o.result.close(); ok(q.result); }; t.onerror = () => ng(t.error); };
  });
  const open = async (priv) => {
    const d = await load('data.json');
    if (!d) throw new Error('nodata');
    const aes = await crypto.subtle.decrypt(RSA, priv, raw(d.key));
    const key = await crypto.subtle.importKey('raw', aes, 'AES-GCM', false, ['decrypt']);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(d.iv) }, key, raw(d.ct))));
  };
  const show = (data) => { $('lock').hidden = true; $('app').hidden = false; start(data); };
  const fail = (e) => say(e.message === 'nodata' ? 'まだデータが取り込まれていません。' : '読み込めませんでした。通信状況を確かめて、開き直してください。');

  $('logout').addEventListener('click', async () => { try { await store('readwrite', (s) => s.clear()); } catch (e) { /* 保存がなければ何もしない */ } location.reload(); });

  $('setup').addEventListener('submit', async (ev) => {
    ev.preventDefault(); say('');
    if ($('p1').value !== $('p2').value) { say('2つのパスワードが一致しません。'); return; }
    say('作成しています…');
    const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKey($('p1').value, salt, ITER), await crypto.subtle.exportKey('pkcs8', pair.privateKey));
    $('code').value = JSON.stringify({ v: 1, pub: b64(await crypto.subtle.exportKey('spki', pair.publicKey)), iter: ITER, salt: b64(salt), iv: b64(iv), priv: b64(ct) });
    $('p1').value = $('p2').value = ''; $('made').hidden = false; say('');
  });
  $('copy').addEventListener('click', async () => { $('code').select(); try { await navigator.clipboard.writeText($('code').value); $('copy').textContent = 'コピーしました'; } catch (e) { say('コピーできませんでした。枠の中を選んでコピーしてください。'); } });

  (async () => {
    if (!window.isSecureContext || !crypto.subtle) { say('このブラウザでは開けません。最新のSafariかChromeでお試しください。'); return; }
    let cfg;
    try { cfg = await load('config.json'); } catch (e) { fail(e); return; }
    if (!cfg) { $('setup').hidden = false; return; }
    let saved = null;
    try { saved = await store('readonly', (s) => s.get('key')); } catch (e) { /* 記憶できない端末 */ }
    if (saved && saved.pub === cfg.pub) { try { show(await open(saved.key)); return; } catch (e) { fail(e); } }
    $('login').hidden = false; $('pw').focus();
    $('login').addEventListener('submit', async (ev) => {
      ev.preventDefault(); say('確認しています…');
      let priv;
      try {
        const der = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(cfg.iv) }, await wrapKey($('pw').value, raw(cfg.salt), cfg.iter), raw(cfg.priv));
        priv = await crypto.subtle.importKey('pkcs8', der, RSA, false, ['decrypt']);
      } catch (e) { say('パスワードが違います。'); return; }
      try {
        const data = await open(priv);
        if ($('keep').checked) { try { await store('readwrite', (s) => s.put({ pub: cfg.pub, key: priv }, 'key')); } catch (e) { /* 記憶できなくても表示は続ける */ } }
        $('pw').value = ''; show(data);
      } catch (e) { fail(e); }
    });
  })();
})();
