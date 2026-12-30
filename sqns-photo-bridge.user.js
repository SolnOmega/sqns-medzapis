// ==UserScript==
// @name         SQNS Медзапись — хранилище фото
// @namespace    sqns-medzapis
// @version      1.0.4
// @description  Н5.1 · чтение фото с NAS через локальный HTTPS ОМЕГИ. Прямая запись отключена.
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
// @connect      app.omega-stom.ru
// @connect      *
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-photo-bridge.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-photo-bridge.user.js
// ==/UserScript==

(function () {
  'use strict';
  const V = '1.0.4';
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

  // Provisioned only at N5. Secrets stay in the Tampermonkey sandbox.
  const READ_ONLY = true;
  function readProfile() {
    if (!READ_ONLY) return GM_getValue('omegaPhotoV1', null);
    const link = GM_getValue('omegaPhotoLink', null);
    if (link === null) GM_setValue('omegaPhotoLink', '');
    const match = /^([A-F0-9]{10})[.]([a-f0-9]{64})$/.exec(String(link || '').trim());
    if (!match) return null;
    // The server binds the exact SQNS origin and patient list to this key.
    return {device:match[1], key:match[2], origin:location.origin, patients:'*'};
  }
  const profile = readProfile();
  const bytes = s => new TextEncoder().encode(s);
  const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  const digest = async buf => hex(await crypto.subtle.digest('SHA-256', buf));
  const nonce = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  function binary(buf) {
    const a = new Uint8Array(buf), chunks = [];
    for (let i = 0; i < a.length; i += 24576) chunks.push(btoa(String.fromCharCode(...a.subarray(i, i + 24576))));
    return chunks.join('');
  }
  async function packet(m) {
    const write = m.op === 'nasWrite';
    const pid = write ? m.pid : /^p([1-9]\d{0,13})\//.exec(safe(m.path) || '')?.[1];
    if (!/^[1-9]\d{0,13}$/.test(pid) || profile.origin !== location.origin ||
        !/^[a-f0-9]{64}$/.test(profile.key) || !/^[a-f0-9]{32}$/.test(m.operation || '') ||
        (profile.patients !== '*' && !profile.patients.includes(pid))) throw Error('Нет доступа');
    const obj = { v: 1, id: m.operation, origin: location.origin, device: profile.device, pid, op: write ? 'write' : 'read' };
    if (write) {
      obj.changes = m.changes;
      obj.patient = m.patient;
      obj.files = {};
      for (const k of ['orig', 'view', 'thumb']) {
        const buf = m.files[k];
        if (buf) obj.files[k] = { sha256: await digest(buf), data: binary(buf) };
      }
    } else {
      obj.path = m.path;
      obj.time = Math.floor(Date.now() / 1000);
    }
    const key = await crypto.subtle.importKey('raw', new Uint8Array(profile.key.match(/../g).map(x => parseInt(x, 16))),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const body = JSON.stringify(obj);
    const mac = hex(await crypto.subtle.sign('HMAC', key, bytes(body)));
    const raw = JSON.stringify({ body, mac });
    const stamp = Math.floor(Date.now() / 1000);
    const authText = 'N4:' + profile.device + ':' + stamp + ':' + bytes(raw).length;
    const token = hex(await crypto.subtle.sign('HMAC', key, bytes(authText)));
    return { raw, header:profile.device + '.' + stamp + '.' + token };
  }
  async function queuePacket(raw) {
    const c = profile.inbox;
    const url = base({ ...c, folder: 'omega-inbox' }) + nonce() + '/';
    if ((await x(c, 'MKCOL', url)).status !== 201) throw Error('Очередь недоступна');
    async function put(name, data) {
      const r = await x(c, 'PUT', url + name, { data, timeout: 300000, headers: { 'Content-Type': 'application/octet-stream' } });
      if (![200,201,204].includes(r.status)) throw Error('Ошибка записи очереди');
    }
    const data = bytes(raw);
    await put('packet.json', data.buffer);
    const check = await x(c, 'GET', url + 'packet.json', { bin: true, timeout: 300000 });
    const sum = await digest(data);
    if (check.status !== 200 || await digest(check.body) !== sum) throw Error('Ошибка проверки очереди');
    await put('READY', sum);
    return { ok: true, state: 'queued' };
  }
  async function nas(m) {
    if (READ_ONLY && m.op !== 'nasRead') throw Error('Только чтение');
    const {raw, header} = await packet(m);
    if (bytes(raw).length > 128 * 1024 * 1024) throw Error('Слишком большой пакет');
    const r = await new Promise(resolve => GM_xmlhttpRequest({
      method: 'POST', url: 'https://app.omega-stom.ru/api/photos/bridge',
      anonymous: true, redirect: 'error', timeout: m.op === 'nasRead' ? 45000 : 180000,
      headers: { 'Content-Type': 'application/json', 'X-Omega-Photo':header }, data: raw,
      onload: resolve, onabort: () => resolve({status:0}), ontimeout: () => resolve({status:0}), onerror: () => resolve({status:0})
    }));
    if (r.finalUrl && r.finalUrl !== 'https://app.omega-stom.ru/api/photos/bridge') throw Error('Адрес изменился');
    if (r.status === 200) {
      const answer = JSON.parse(r.responseText);
      if (answer.ok && m.op === 'nasWrite' && ['saved','queued'].includes(answer.state)) return answer;
      if (answer.ok && m.op === 'nasRead') {
        if (answer.source !== 'NAS' || answer.request !== m.operation) throw Error('Ответ NAS не подтверждён');
        const proof = {source:'NAS',request:m.operation};
        if (answer.data === null) return { ...proof, ok:true, status:404, data:null };
        const data = Uint8Array.from(atob(answer.data), x => x.charCodeAt(0));
        if (await digest(data) !== answer.sha256) throw Error('Контрольная сумма NAS не совпала');
        const part = m.path.split('/')[1];
        console.info('N5.1 NAS SHA256 OK', ['thumb','orig','view'].includes(part) ? part : 'index');
        return { ...proof, ok:true, status:200, data:m.as === 'text' ? new TextDecoder().decode(data) : data.buffer };
      }
    }
    if (READ_ONLY) throw Error('NAS недоступен (' + r.status + ')');
    if (![0,408,500,502,503,504].includes(r.status)) throw Error('Сервер отклонил запрос (' + r.status + ')');
    if (m.op === 'nasWrite') return queuePacket(raw);
    // Read-only mirror when the writer is unreachable.
    if (!/^p[1-9]\d*\/(index\.json|(view|orig|thumb)\/[\w-]+\.\w+)$/.test(m.path)) throw Error('Недопустимый путь');
    const c = profile.mirror;
    const read = await x(c, 'GET', base({...c, folder:'sqns-photo'}) + enc(m.path), { bin:m.as !== 'text', timeout:180000 });
    if (read.status !== 200 && read.status !== 404) throw Error('Зеркало недоступно');
    return { ok:true, status:read.status, data:read.status === 404 ? null : read.body };
  }

  async function handle(m) {
    const op = m.op;
    if (op === 'hello') return { ok: true, data: { v: V, configured: profile ? profile.origin === location.origin : !READ_ONLY && configured() } };
    if (READ_ONLY && (!profile || op !== 'nasRead')) throw Error('Только чтение с NAS');
    if (op === 'settings') { openSettings(); return { ok: true }; }
    if (profile) {
      if (op === 'nasRead' || op === 'nasWrite') return nas(m);
      throw Error('Прямая запись отключена');
    }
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
  const announce = () => window.postMessage({ sqnsph: 'ready', v: V, configured: profile ? profile.origin === location.origin : !READ_ONLY && configured() }, location.origin);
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
  if (!READ_ONLY && typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('📷 Настройки хранилища фото', openSettings);
})();
