// ==UserScript==
// @name         SQNS Медзапись — хранилище фото
// @namespace    sqns-medzapis
// @version      1.0.2
// @description  Мост между скриптом «Медзапись» и диском роутера клиники (WebDAV): загрузка и чтение фото пациентов. Логин и пароль хранятся только в Tampermonkey.
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      netcraze.link
// @connect      netcraze.pro
// @connect      netcraze.name
// @connect      keenetic.link
// @connect      keenetic.pro
// @connect      keenetic.name
// @connect      *
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/sqns-photo-bridge.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/sqns-photo-bridge.user.js
// ==/UserScript==

(function () {
  'use strict';
  const V = '1.0.2';
  // Страница (photos.js) шлёт window.postMessage({sqnsph:'q', id, op, ...}); мост отвечает {sqnsph:'a', id, ok, status, data, error}.
  // Мост работает только внутри папки фото (по умолчанию sqns-photo) и не умеет удалять: удаление в скрипте — перенос в _trash.
  const cfg = () => ({ host: GM_getValue('host', ''), user: GM_getValue('user', ''), pass: GM_getValue('pass', ''), folder: GM_getValue('folder', 'sqns-photo'), vol: GM_getValue('vol', '') });
  const configured = () => { const c = cfg(); return !!(c.host && c.user && c.pass && c.vol); };
  const enc = (p) => p.split('/').map((s) => (s ? encodeURIComponent(s) : s)).join('/');
  const webdav = (c) => 'https://' + c.host + '/webdav/';
  const base = (c) => webdav(c) + enc(c.vol) + '/' + enc(c.folder) + '/';
  const auth = (c) => 'Basic ' + btoa(unescape(encodeURIComponent(c.user + ':' + c.pass)));
  const PF = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>';

  function x(c, method, url, o) {
    o = o || {};
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method, url, data: o.data,
        headers: Object.assign({ Authorization: auth(c) }, o.headers || {}),
        responseType: o.bin ? 'arraybuffer' : undefined,
        timeout: o.timeout || 60000,
        onload: (r) => resolve({ status: r.status, body: o.bin ? r.response : r.responseText }),
        onerror: (e) => resolve({ status: 0, error: (e && (e.error || e.statusText)) || 'нет связи с роутером' }),
        ontimeout: () => resolve({ status: 0, error: 'роутер не ответил вовремя' }),
      });
    });
  }
  // разрешены только простые относительные пути из латиницы, цифр, точки, дефиса и подчёркивания
  function safe(p) {
    if (typeof p !== 'string' || p.length > 300) return null;
    if (p === '') return '';
    const s = p.split('/');
    for (let i = 0; i < s.length; i++) { const seg = s[i]; if (seg === '' && i === s.length - 1) continue; if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(seg) || seg === '..') return null; }
    return p;
  }
  function parseList(xml) {
    const out = [];
    try {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      Array.from(doc.getElementsByTagNameNS('DAV:', 'response')).forEach((r) => {
        const t = (n) => { const e = r.getElementsByTagNameNS('DAV:', n)[0]; return e ? e.textContent : ''; };
        const href = decodeURIComponent(t('href') || '');
        out.push({ href, dir: r.getElementsByTagNameNS('DAV:', 'collection').length > 0, size: Number(t('getcontentlength')) || 0, mtime: t('getlastmodified') || '' });
      });
    } catch (e) { /* */ }
    return out;
  }
  // том диска: /webdav/ — виртуальный список томов; ищем том, в котором есть папка фото
  async function findVol(c) {
    const r = await x(c, 'PROPFIND', webdav(c), { data: PF, headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' } });
    if (r.status === 401) return { error: 'Неверный логин или пароль' };
    if (r.status !== 207) return { error: r.error || 'Роутер ответил ' + r.status };
    const vols = parseList(r.body).filter((i) => i.dir).map((i) => i.href.replace(/\/+$/, '').split('/').pop()).filter((n) => n && n !== 'webdav');
    if (!vols.length) return { error: 'Пользователю не виден ни один диск' };
    for (const v of vols) {
      const q = await x(c, 'PROPFIND', webdav(c) + enc(v) + '/' + enc(c.folder) + '/', { data: PF, headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' } });
      if (q.status === 207) return { vol: v };
    }
    return { error: 'Папка «' + c.folder + '» не найдена на дисках: ' + vols.join(', ') };
  }

  async function handle(m) {
    const op = m.op;
    if (op === 'hello') return { ok: true, data: { v: V, configured: configured() } };
    if (op === 'settings') { openSettings(); return { ok: true }; }
    if (!configured()) return { ok: false, status: 0, error: 'Хранилище фото не настроено' };
    const c = cfg(), p = safe(m.path);
    if (p === null) return { ok: false, status: 0, error: 'Недопустимый путь' };
    const url = base(c) + enc(p);
    if (op === 'list') {
      const r = await x(c, 'PROPFIND', url, { data: PF, headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' } });
      if (r.status === 404) return { ok: true, status: 404, data: null };
      if (r.status !== 207) return { ok: false, status: r.status, error: r.error || 'Список: ответ ' + r.status };
      const pre = decodeURIComponent(new URL(url).pathname);
      return { ok: true, status: 207, data: parseList(r.body).filter((i) => i.href.replace(/\/+$/, '') !== pre.replace(/\/+$/, '')).map((i) => ({ name: i.href.replace(/\/+$/, '').split('/').pop(), dir: i.dir, size: i.size, mtime: i.mtime })) };
    }
    if (op === 'get') {
      const r = await x(c, 'GET', url, { bin: m.as !== 'text', timeout: 180000 });
      if (r.status === 404) return { ok: true, status: 404, data: null };
      if (r.status !== 200) return { ok: false, status: r.status, error: r.error || 'Чтение: ответ ' + r.status };
      return { ok: true, status: 200, data: r.body };
    }
    if (op === 'put') {
      const r = await x(c, 'PUT', url, { data: m.data, headers: { 'Content-Type': m.type || 'application/octet-stream' }, timeout: 300000 });
      return r.status >= 200 && r.status < 300 ? { ok: true, status: r.status } : { ok: false, status: r.status, error: r.error || 'Запись: ответ ' + r.status };
    }
    if (op === 'mkcol') {
      const r = await x(c, 'MKCOL', url.replace(/\/?$/, '/'));
      return r.status === 201 || r.status === 405 ? { ok: true, status: r.status } : { ok: false, status: r.status, error: r.error || 'Папка: ответ ' + r.status };
    }
    if (op === 'move') {
      const to = safe(m.to); if (!to) return { ok: false, status: 0, error: 'Недопустимый путь' };
      const r = await x(c, 'MOVE', url, { headers: { Destination: base(c) + enc(to), Overwrite: 'F' } });
      return r.status >= 200 && r.status < 300 ? { ok: true, status: r.status } : { ok: false, status: r.status, error: r.error || 'Перенос: ответ ' + r.status };
    }
    return { ok: false, status: 0, error: 'Неизвестная операция' };
  }

  window.addEventListener('message', async (e) => {
    const m = e.data;
    // в песочнице Tampermonkey window — обёртка, e.source с ним не совпадает; проверяем адрес страницы
    if (e.origin !== location.origin || !m || typeof m !== 'object' || m.sqnsph !== 'q' || m.id == null) return;
    let r;
    try { r = await handle(m); } catch (err) { r = { ok: false, status: 0, error: String((err && err.message) || err) }; }
    window.postMessage(Object.assign({ sqnsph: 'a', id: m.id }, r), location.origin);
  });
  const announce = () => window.postMessage({ sqnsph: 'ready', v: V, configured: configured() }, location.origin);
  announce();

  /* ---------------- настройки (окно поверх страницы) ---------------- */
  let host = null;
  function openSettings() {
    if (host) host.remove();
    host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483646';
    document.body.appendChild(host);
    const R = host.attachShadow({ mode: 'closed' });
    const c = cfg();
    R.innerHTML = '<style>*{box-sizing:border-box;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}' +
      '.sh{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center}' +
      '.bx{background:#fff;color:#0f172a;border-radius:18px;padding:20px 22px;width:min(460px,92vw);box-shadow:0 24px 64px rgba(15,23,42,.35);font-size:13.5px}' +
      'h3{margin:0 0 4px;font-size:17px} p{margin:0 0 12px;color:#475569;font-size:12.5px;line-height:1.45}' +
      'label{display:block;font-size:12px;font-weight:700;color:#475569;margin:10px 0 4px} input{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font-size:13.5px}' +
      '.ft{display:flex;gap:8px;margin-top:16px;align-items:center} .sp{flex:1} button{border:0;border-radius:10px;padding:9px 14px;font-size:13px;font-weight:700;cursor:pointer}' +
      '.pri{background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff} .sec{background:#f1f5f9;color:#334155} button:disabled{opacity:.5}' +
      '.st{margin-top:12px;font-size:12.5px;font-weight:600;border-radius:10px;padding:8px 10px;display:none} .st.ok{display:block;background:#dcfce7;color:#166534} .st.bad{display:block;background:#fee2e2;color:#991b1b} .st.wait{display:block;background:#f1f5f9;color:#334155}</style>' +
      '<div class="sh"><div class="bx"><h3>📷 Хранилище фото</h3><p>Диск роутера клиники (WebDAV). Настраивается один раз на этом компьютере; пароль хранится только в Tampermonkey и странице SQNS не виден. Модуль v' + V + '.</p>' +
      '<label>Домен роутера (KeenDNS)</label><input id="h" placeholder="clinic.netcraze.link" value="' + esc(c.host) + '">' +
      '<label>Пользователь</label><input id="u" placeholder="sqns_photo" value="' + esc(c.user) + '">' +
      '<label>Пароль</label><input id="p" type="password" placeholder="' + (c.pass ? 'сохранён — оставьте пустым, чтобы не менять' : '') + '">' +
      '<label>Папка фото на диске</label><input id="f" value="' + esc(c.folder) + '">' +
      '<div class="st" id="st"></div>' +
      '<div class="ft"><span class="sp"></span><button class="sec" id="cx">Закрыть</button><button class="pri" id="sv">Проверить и сохранить</button></div></div></div>';
    const $ = (id) => R.getElementById(id), st = (cls, t) => { $('st').className = 'st ' + cls; $('st').textContent = t; };
    $('cx').onclick = () => { host.remove(); host = null; };
    R.querySelector('.sh').addEventListener('click', (e) => { if (e.target.classList.contains('sh')) { host.remove(); host = null; } });
    R.addEventListener('keydown', (e) => e.stopPropagation(), true);
    $('sv').onclick = async () => {
      const n = { host: $('h').value.trim().replace(/^https?:\/\//, '').split('/')[0], user: $('u').value.trim(), pass: $('p').value || c.pass, folder: $('f').value.trim().replace(/^\/+|\/+$/g, '') || 'sqns-photo' };
      if (!n.host || !n.user || !n.pass) { st('bad', 'Заполните домен, пользователя и пароль'); return; }
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(n.folder)) { st('bad', 'Имя папки — латиница, цифры, «-», «_»'); return; }
      $('sv').disabled = true; st('wait', 'Проверяю связь с роутером…');
      const r = await findVol(n);
      $('sv').disabled = false;
      if (r.error) { st('bad', r.error); return; }
      GM_setValue('host', n.host); GM_setValue('user', n.user); GM_setValue('pass', n.pass); GM_setValue('folder', n.folder); GM_setValue('vol', r.vol);
      st('ok', '✓ Связь есть, папка «' + n.folder + '» найдена. Настройки сохранены.');
      announce();
    };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]); }
  if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('📷 Настройки хранилища фото', openSettings);
})();
