// ==UserScript==
// @name         SQNS Медзапись — Google Календарь
// @namespace    sqns-medzapis
// @version      1.4.2
// @description  Мост между скриптом «Медзапись» и Google Календарём клиники (веб-приложение Apps Script): календари врачей, записи, новая запись. Адрес и ключ хранятся только в Tampermonkey.
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/sqns-gcal-bridge.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/main/sqns-gcal-bridge.user.js
// ==/UserScript==

(function () {
  'use strict';
  const V = '1.4.2';
  // Страница шлёт window.postMessage({sqnsgc:'q', id, op, ...}); мост отвечает {sqnsgc:'a', id, ok, data, error, code}.
  // Операции страницы: hello, settings, calendars, list, create, update, remove, config, setConfig, boot. Ключ странице не виден.
  const OPS = { calendars: 1, list: 1, create: 1, update: 1, remove: 1, config: 1, setConfig: 1, boot: 1 };
  const URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.-]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/;
  const cfg = () => ({ url: GM_getValue('url', ''), key: GM_getValue('key', '') });
  const configured = () => { const c = cfg(); return !!(c.url && c.key); };

  const ERR = {
    bad_key: 'Неверный ключ — проверьте настройки моста',
    bad_json: 'Google не понял запрос',
    bad_op: 'Скрипт в Google устарел — обновите его',
    no_access: 'Клиническому аккаунту не виден этот календарь',
    read_only: 'В этот календарь можно только смотреть — нет права изменять',
    bad_time: 'Неверное время записи',
    too_long: 'Запись длиннее 12 часов',
    no_title: 'Пустое название записи',
    overlap: 'Это время уже занято',
    server_busy: 'Google занят, попробуйте ещё раз',
    no_cals: 'Не выбран ни один календарь',
    too_many_cals: 'Слишком много календарей сразу',
    bad_range: 'Неверный период',
    range_too_long: 'Слишком длинный период',
    conflict: 'Настройки только что изменили на другом компьютере',
    too_big: 'Настройки слишком большие',
    bad_config: 'Неверные настройки',
    not_ours: 'Эту запись сделали не через скрипт — измените её через ✏️ в окне записи',
    not_found: 'Запись не найдена — возможно, её уже удалили',
    bad_id: 'Не указана запись',
  };

  // анонимно (без cookie): иначе при нескольких Google-аккаунтах в браузере Google отвечает «файл не найден»
  function requestOnce(c, body, timeout) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: c.url,
        data: JSON.stringify(Object.assign({ key: c.key }, body)),
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        anonymous: true,
        timeout: timeout || 30000,
        onload: (r) => {
          if ([502, 503, 504].includes(r.status)) {
            resolve({ ok: false, code: 'unavailable', error: 'Мост Google временно недоступен (HTTP ' + r.status + ')' });
            return;
          }
          let j = null;
          try { j = JSON.parse(r.responseText); } catch (e) { /* */ }
          if (!j || typeof j !== 'object') {
            resolve({ ok: false, code: 'not_json', error: r.status === 200 ? 'Google ответил не тем — проверьте адрес веб-приложения' : 'Google ответил ' + r.status + ' — проверьте адрес и доступ «Все»' });
            return;
          }
          if (!j.ok) {
            const code = j.error || 'server';
            j.code = code;
            j.error = ERR[code] || ('Ошибка Google: ' + (j.message || code));
          }
          resolve(j);
        },
        onerror: (e) => resolve({ ok: false, code: 'net', error: 'Нет связи с Google' + (e && e.error ? ' (' + e.error + ')' : '') }),
        ontimeout: () => resolve({ ok: false, code: 'timeout', error: 'Google не ответил вовремя' }),
      });
    });
  }

  const pendingReads = new Map();
  // Медленный ответ Google может прийти уже после запуска второго чтения.
  // Принимаем первый успешный ответ в пределах общего таймаута.
  function readWithRetry(c, body, timeout) {
    return new Promise((resolve, reject) => {
      const deadline = Date.now() + timeout;
      let retried = false, finished = false, firstFailure;
      function finish(result) {
        finished = true;
        clearTimeout(timer);
        resolve(result);
      }
      function receive(result) {
        if (finished) return;
        if (result.ok || !['net', 'unavailable', 'timeout'].includes(result.code)) {
          finish(result);
        } else if (firstFailure || Date.now() >= deadline) {
          finish(result);
        } else {
          firstFailure = result;
          if (!retried) {
            clearTimeout(timer);
            timer = setTimeout(retry, 350);
          }
        }
      }
      function retry() {
        if (finished || retried) return;
        retried = true;
        const remaining = deadline - Date.now();
        if (remaining > 0) requestOnce(c, body, remaining).then(receive, reject);
        else if (firstFailure) finish(firstFailure);
      }
      let timer = setTimeout(retry, 10000);
      requestOnce(c, body, timeout).then(receive, error => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  function call(c, body, timeout) {
    if (!['hello', 'boot', 'list', 'calendars', 'config'].includes(body.op)) {
      pendingReads.clear();
      return requestOnce(c, body, timeout).finally(() => pendingReads.clear());
    }
    const signature = JSON.stringify([c.url, c.key, body]);
    const pending = pendingReads.get(signature);
    if (pending) return pending;
    const request = readWithRetry(c, body, timeout || 30000).finally(() => {
      if (pendingReads.get(signature) === request) pendingReads.delete(signature);
    });
    pendingReads.set(signature, request);
    return request;
  }

  async function handle(m) {
    const op = m.op;
    if (op === 'hello') return { ok: true, data: { v: V, configured: configured() } };
    if (op === 'settings') { openSettings(); return { ok: true }; }
    if (!OPS[op]) return { ok: false, code: 'bad_op', error: 'Неизвестная операция' };
    if (!configured()) return { ok: false, code: 'not_configured', error: 'Google Календарь не настроен' };
    const body = { op };
    if (op === 'list') { body.cals = m.cals; body.from = m.from; body.to = m.to; }
    if (op === 'setConfig') { body.config = m.config; body.rev = m.rev; }
    // id в сообщении — номер самого сообщения, поэтому запись страница передаёт как eid
    if (op === 'update') { ['cal', 'start', 'end', 'colorId', 'title'].forEach((k) => { if (m[k] !== undefined) body[k] = m[k]; }); if (m.force === true) body.force = true; body.id = m.eid; }
    if (op === 'remove') { body.cal = m.cal; body.id = m.eid; if (m.force === true) body.force = true; }
    if (op === 'create') ['cal', 'start', 'end', 'title', 'description', 'patientId', 'by', 'reqId', 'allowOverlap', 'colorId'].forEach((k) => { if (m[k] !== undefined) body[k] = m[k]; });
    return call(cfg(), body, op === 'create' ? 45000 : 30000);
  }

  window.addEventListener('message', async (e) => {
    const m = e.data;
    // в песочнице Tampermonkey window — обёртка, e.source с ним не совпадает; проверяем адрес страницы
    if (e.origin !== location.origin || !m || typeof m !== 'object' || m.sqnsgc !== 'q' || m.id == null) return;
    let r;
    try { r = await handle(m); } catch (err) { r = { ok: false, code: 'bridge', error: String((err && err.message) || err) }; }
    window.postMessage(Object.assign({}, r, { sqnsgc: 'a', id: m.id }), location.origin);
  });
  const announce = () => window.postMessage({ sqnsgc: 'ready', v: V, configured: configured() }, location.origin);
  announce();

  /* ---------------- настройки (окно поверх страницы) ---------------- */
  let host = null;
  function close() { if (host) { host.remove(); host = null; } }
  function openSettings() {
    close();
    host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483646';
    document.body.appendChild(host);
    const R = host.attachShadow({ mode: 'closed' });
    const c = cfg();
    R.innerHTML = '<style>*{box-sizing:border-box;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}' +
      '.sh{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center}' +
      '.bx{background:#fff;color:#0f172a;border-radius:18px;padding:20px 22px;width:min(520px,92vw);box-shadow:0 24px 64px rgba(15,23,42,.35);font-size:13.5px}' +
      'h3{margin:0 0 4px;font-size:17px} p{margin:0 0 12px;color:#475569;font-size:12.5px;line-height:1.45}' +
      'label{display:block;font-size:12px;font-weight:700;color:#475569;margin:10px 0 4px} input{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font-size:13px}' +
      '.ft{display:flex;gap:8px;margin-top:16px;align-items:center} .sp{flex:1} button{border:0;border-radius:10px;padding:9px 14px;font-size:13px;font-weight:700;cursor:pointer}' +
      '.pri{background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff} .sec{background:#f1f5f9;color:#334155} button:disabled{opacity:.5}' +
      '.st{margin-top:12px;font-size:12.5px;font-weight:600;border-radius:10px;padding:8px 10px;display:none;white-space:pre-line} .st.ok{display:block;background:#dcfce7;color:#166534} .st.bad{display:block;background:#fee2e2;color:#991b1b} .st.wait{display:block;background:#f1f5f9;color:#334155}</style>' +
      '<div class="sh"><div class="bx"><h3>📅 Google Календарь клиники</h3><p>Веб-приложение «SQNS Календарь» в клиническом Google-аккаунте. Настраивается один раз на этом компьютере; ключ хранится только в Tampermonkey и странице SQNS не виден. Мост v' + V + '.</p>' +
      '<label>URL веб-приложения (…/exec)</label><input id="u" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(c.url) + '">' +
      '<label>Ключ</label><input id="k" type="password" placeholder="' + (c.key ? 'сохранён — оставьте пустым, чтобы не менять' : 'из журнала функции setup') + '">' +
      '<div class="st" id="st"></div>' +
      '<div class="ft"><span class="sp"></span><button class="sec" id="cx">Закрыть</button><button class="pri" id="sv">Проверить и сохранить</button></div></div></div>';
    const $ = (id) => R.getElementById(id), st = (cls, t) => { $('st').className = 'st ' + cls; $('st').textContent = t; };
    $('cx').onclick = close;
    R.querySelector('.sh').addEventListener('click', (e) => { if (e.target.classList.contains('sh')) close(); });
    R.addEventListener('keydown', (e) => e.stopPropagation(), true);
    $('sv').onclick = async () => {
      const n = { url: $('u').value.trim().replace(/[?#].*$/, ''), key: $('k').value.trim() || c.key };
      if (!URL_RE.test(n.url)) { st('bad', 'Адрес должен быть вида https://script.google.com/macros/s/…/exec'); return; }
      if (!/^[A-Za-z0-9]{32,128}$/.test(n.key)) { st('bad', 'Вставьте ключ из журнала функции setup'); return; }
      $('sv').disabled = true; st('wait', 'Проверяю связь с Google…');
      const h = await call(n, { op: 'hello' });
      if (!h.ok) { $('sv').disabled = false; st('bad', h.error); return; }
      const cl = await call(n, { op: 'calendars' });
      $('sv').disabled = false;
      if (!cl.ok) { st('bad', cl.error); return; }
      GM_setValue('url', n.url); GM_setValue('key', n.key);
      const all = cl.data || [], w = all.filter((x) => x.write).length;
      st('ok', '✓ Связь есть (скрипт в Google v' + h.v + '). Настройки сохранены.\nКалендарей видно: ' + all.length + ', с правом записи: ' + w + '.');
      announce();
    };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]); }
  if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('📅 Настройки Google Календаря', openSettings);
})();
