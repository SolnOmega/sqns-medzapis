// ==UserScript==
// @name         SQNS Медзапись — Google Календарь
// @namespace    sqns-medzapis
// @version      1.6.34
// @description  Google Calendar API для записи через SQNS и ручное подключение через Apps Script.
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @match        https://solnomega.github.io/sqns-medzapis/google-oauth.html
// @noframes
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_deleteValue
// @connect      app.omega-stom.ru
// @connect      *
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/d33de6f857008366e8054b89cb1c2fc68077942f/sqns-link.js?v=1.6.34
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/cdb6a4c693cb3e2e1e8b14977d7305546b9a1cf6/sqns-assistant.js?v=1.6.34
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/cdb6a4c693cb3e2e1e8b14977d7305546b9a1cf6/sqns-voice.js?v=1.6.34
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/b3b223122688746e1864f5601eabfce5d2ba4c0c/gcal-server.js?v=1.6.34
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/4b820baeda9edbf0ad0f9418c07d8d82a5ccc1e2/omega-logo.js?v=1.6.34
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/741649325db1ee6112cffdeefb2cafc183a02bd3/sqns-assistant-ui.js?v=1.6.34
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/80dedc43c1788b97234af1c5335366761d25b17d/sqns-tasks-ui.js?v=1.6.34
// @connect      www.googleapis.com
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/9e681e2856a3e38cad85b03453647d5ed2329e66/gcal-direct.js?v=1.6.34
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-gcal-bridge.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-gcal-bridge.user.js
// ==/UserScript==

(function () {
  'use strict';
  const V = '1.6.34';
  const server = SQNS_GCAL_SERVER;
  const direct = SQNS_GCAL_DIRECT;
  if (direct.authPage) return;
  SQNS_ASSISTANT_UI.init();
  if (location.origin==='https://app2.sqns.ru' && location.pathname.startsWith('/admin'))
    GM_registerMenuCommand('АС7.1 · Проверить микрофон (6 с)', SQNS_VOICE.probe);
  SQNS_TASKS_UI.init();
  // Страница шлёт window.postMessage({sqnsgc:'q', id, op, ...}); мост отвечает {sqnsgc:'a', id, ok, data, error, code}.
  // Операции страницы: hello, settings, reconnect, calendars, list, create, update, remove, config, setConfig, boot. Ключ странице не виден.
  const OPS = { calendars: 1, list: 1, create: 1, move: 1, update: 1, remove: 1, config: 1, setConfig: 1, boot: 1 };
  const URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.-]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/;
  const cfg = () => ({ url: GM_getValue('url', ''), key: GM_getValue('key', '') });
  const scriptConfigured = () => { const c = cfg(); return !!(c.url && c.key); };
  const status = () => {
    const d = direct.status();
    if (server.active()) return {v:V,mode:'server',configured:true,canReconnect:d.canReconnect};
    return { v: V, ...d, configured: d.mode === 'script' ? scriptConfigured() : d.connected };
  };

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

  let reconnecting = null;
  async function handle(m) {
    const op = m.op;
    if (op === 'omegaStatus') return {ok:true,data:await OMEGA_LINK.status()};
    if (op === 'personalConnect') {
      const r=await server.connect(m.manual===true,announce);
      if (m.manual && r.ok && r.state==='connected') { server.manual(false); announce(); }
      return r;
    }
    if (op === 'clinicalStatus' || op === 'clinicalQueue') return server.clinical(m);
    if (op === 'peekPrint' || op === 'getPrint' || op === 'setPrint') return server.printSettings(m);
    if (op === 'prefsPeek' || op === 'prefsGet' || op === 'prefsSet' || op === 'prefsReset' || op === 'prefsDismissConflict') return server.userPreferences(m);
    if (op === 'recPeek' || op === 'recGetCatalog' || op === 'recSetClinic') return server.recommendations(m);
    if (op === 'hello') return { ok: true, data: status() };
    if (op === 'settings') { openSettings(); return { ok: true }; }
    if (m.mode && m.mode !== status().mode) return { ok: false, code: 'mode_changed', error: 'Подключение изменилось. Обновите расписание.' };
    if (op === 'reconnect') {
      if (!reconnecting) reconnecting = direct.reconnect().then(r => {
        if (r.ok) announce();
        return r;
      }).finally(() => { reconnecting = null; });
      return reconnecting;
    }
    if (!Object.hasOwn(OPS, op)) return { ok: false, code: 'bad_op', error: 'Неизвестная операция' };
    if (server.active()) return server.handle(m,direct);
    if (op==='move') return {ok:false,error:'Для переноса к врачу нужен сервер.'};
    if (await server.blocked(m)) return server.uncertain();
    if (direct.isDirect()) return direct.handle(m);
    if (!scriptConfigured()) return { ok: false, code: 'not_configured', error: 'Google Календарь не настроен' };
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
  const announce = () => window.postMessage({ sqnsgc: 'ready', ...status() }, location.origin);
  direct.initialize(()=>{ if (!server.active()) announce(); });
  if (server.active()) announce();
  setInterval(server.resumeClinical,30000);
  window.addEventListener('online', () => { server.resumeClinical(); server.resumePreferences(); });
  server.resumeClinical();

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
    const active = server.active() ? 'server' : direct.status().mode;
    R.innerHTML = '<style>*{box-sizing:border-box;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}' +
      '.sh{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center}' +
      '.bx{background:#fff;color:#0f172a;border-radius:18px;padding:20px 22px;width:min(520px,92vw);max-height:92vh;overflow:auto;box-shadow:0 24px 64px rgba(15,23,42,.35);font-size:13.5px}' +
      'h3{margin:0 0 4px;font-size:17px} p{margin:0 0 12px;color:#475569;font-size:12.5px;line-height:1.45}' +
      'label{display:block;font-size:12px;font-weight:700;color:#475569;margin:10px 0 4px} input,select{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font-size:13px}' +
      '.ft{display:flex;gap:8px;margin-top:16px;align-items:center;flex-wrap:wrap} .sp{flex:1} button{border:0;border-radius:10px;padding:9px 14px;font-size:13px;font-weight:700;cursor:pointer}' +
      '.pri{background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff} .sec{background:#f1f5f9;color:#334155} button:disabled{opacity:.5}' +
      '.st{margin-top:12px;font-size:12.5px;font-weight:600;border-radius:10px;padding:8px 10px;display:none;white-space:pre-line} .st.ok{display:block;background:#dcfce7;color:#166534} .st.bad{display:block;background:#fee2e2;color:#991b1b} .st.wait{display:block;background:#f1f5f9;color:#334155}</style>' +
      '<div class="sh"><div class="bx"><h3>📅 Подключение к Google</h3>' +
      '<label for="mode">Подключение</label><select id="mode"><option value="clinic">Прямой API · клиника</option><option value="home">Прямой API · личный аккаунт</option><option value="script">Apps Script · ручной резерв</option></select>' +
      '<div id="oauth"><label for="client">OAuth Client ID</label><input id="client" autocomplete="off" spellcheck="false">' +
      '<label for="email">Адрес Google-аккаунта</label><input id="email" type="email" autocomplete="off">' +
      '<div id="home"><label for="cal">Точный ID рабочего календаря</label><input id="cal" autocomplete="off" spellcheck="false"></div>' +
      '<label for="file">Настройки врачей и смен (JSON)</label><input id="file" type="file" accept=".json,application/json">' +
      '<div class="ft"><button class="sec" id="import">Импортировать настройки</button><button class="sec" id="sync">Скопировать из Apps Script</button></div></div>' +
      '<div id="script"><label for="u">URL веб-приложения (…/exec)</label><input id="u" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(c.url) + '">' +
      '<label for="k">Ключ</label><input id="k" type="password" placeholder="' + (c.key ? 'сохранён — оставьте пустым, чтобы не менять' : 'из журнала функции setup') + '"></div>' +
      '<div class="st" id="st" role="status"></div>' +
      '<div class="ft"><span class="sp"></span><button class="sec" id="cx">Закрыть</button><button class="pri" id="sv"></button></div></div></div>';
    const $ = id => R.getElementById(id);
    if (server.current()?.state==='connected') {
      $('mode').insertBefore(new Option('Сервер','server'),$('mode').firstChild);
    }
    const st = (cls, t) => { $('st').className = 'st ' + cls; $('st').textContent = t; };
    const mode = () => $('mode').value;
    const values = () => ({ client: $('client').value.trim(), email: $('email').value.trim().toLowerCase(), cal: mode() === 'home' ? $('cal').value.trim() : '' });
    let generation = 0;
    function fields() {
      generation++;
      const name = mode(), p = direct.profile(name);
      const remote = name==='server';
      $('oauth').hidden = remote || name === 'script';
      $('script').hidden = name !== 'script';
      $('home').hidden = name !== 'home';
      $('sync').hidden = name === 'script' || !scriptConfigured();
      $('client').value = p.client || '';
      $('email').value = p.email || '';
      $('cal').value = p.cal || '';
      $('file').value = '';
      $('sv').textContent = remote ? 'Сохранить' : name === 'script' ? 'Проверить и включить резерв' : 'Войти через Google';
      $('sv').disabled = $('import').disabled = $('sync').disabled = false;
      st('', '');
    }
    $('mode').value = active === 'script' && !scriptConfigured() ? 'clinic' : active;
    $('mode').onchange = fields;
    fields();
    $('cx').onclick = close;
    R.querySelector('.sh').addEventListener('click', e => { if (e.target.classList.contains('sh')) close(); });
    R.addEventListener('keydown', e => e.stopPropagation(), true);

    function validateCalendar(name, p) {
      if (name === 'home' && (!p.cal || p.cal.toLowerCase() === 'primary' || /[\s\u0000-\u001f]/.test(p.cal))) {
        throw Error('Введите точный ID рабочего календаря из настроек Google Календаря.');
      }
    }
    async function importSettings(read) {
      const current = generation, name = mode(), p = values();
      try {
        validateCalendar(name, p);
        $('import').disabled = $('sync').disabled = true;
        st('wait', 'Загружаю настройки…');
        const data = await read();
        if (current !== generation) return;
        const clean = direct.parseConfig(data, name, p, true);
        direct.saveConfig(name, p, clean);
        st('ok', 'Настройки смен и врачей сохранены в этом профиле браузера.');
        announce();
      } catch (err) {
        if (current === generation) st('bad', err.message);
      } finally {
        if (current === generation) $('import').disabled = $('sync').disabled = false;
      }
    }
    $('import').onclick = () => importSettings(async () => {
      const file = $('file').files[0];
      if (!file || file.size > 1024 * 1024) throw Error('Выберите JSON-файл настроек записи размером до 1 МБ.');
      try { return JSON.parse(await file.text()); } catch { throw Error('Файл не удалось прочитать как JSON.'); }
    });
    $('sync').onclick = () => importSettings(async () => {
      const r = await call(cfg(), { op: 'config' });
      if (!r.ok) throw Error(r.error);
      return r.data;
    });
    $('sv').onclick = async () => {
      const current = generation, name = mode(), p = values();
      if (name==='server') {
        if (server.current()?.state!=='connected') return st('bad','Подключите сервер в общих настройках.');
        server.manual(false);
        announce(); close(); return;
      }
      if (name !== 'script') {
        try {
          validateCalendar(name, p);
          if (!direct.clientPattern.test(p.client) || !/^[^\s@]+@[^\s@]+$/.test(p.email)) throw Error('Введите OAuth Client ID и адрес Google-аккаунта.');
          $('sv').disabled = true;
          st('wait', 'Завершите вход в открывшейся вкладке Google и вернитесь сюда.');
          direct.openGrant(name, p, (err, grant) => {
            if (current !== generation || !R.host.isConnected) return;
            $('sv').disabled = false;
            if (err) { st('bad', err.message); return; }
            server.manual(true);
            direct.useGrant(name, p, grant);
            announce();
            const all = grant.calendars;
            const configured = direct.getConfig(name, p).ok;
            st('ok', '✓ Прямой API подключён. Календарей видно: ' + all.length + ', с правом записи: ' +
              all.filter(x => x.write).length + '.' + (configured ? '' : '\nИмпортируйте настройки смен и привязок.'));
          });
        } catch (err) { $('sv').disabled = false; st('bad', err.message); }
        return;
      }

      const n = { url: $('u').value.trim().replace(/[?#].*$/, ''), key: $('k').value.trim() || c.key };
      if (!URL_RE.test(n.url)) { st('bad', 'Адрес должен быть вида https://script.google.com/macros/s/…/exec'); return; }
      if (!/^[A-Za-z0-9]{32,128}$/.test(n.key)) { st('bad', 'Вставьте ключ из журнала функции setup'); return; }
      $('sv').disabled = true; st('wait', 'Проверяю связь с Google…');
      try {
        // Уже сохранённый резерв можно выбрать даже при сетевом сбое.
        if (n.url !== c.url || n.key !== c.key) {
          const h = await call(n, { op: 'hello' });
          if (!h.ok) throw Error(h.error);
          const cl = await call(n, { op: 'calendars' });
          if (!cl.ok) throw Error(cl.error);
        }
        if (current !== generation || !R.host.isConnected) return;
        GM_setValue('url', n.url); GM_setValue('key', n.key);
        server.manual(true);
        direct.setMode('script');
        st('ok', '✓ Ручной резерв Apps Script включён.');
        announce();
      } catch (err) {
        if (current === generation) st('bad', err.message);
      } finally {
        if (current === generation) $('sv').disabled = false;
      }
    };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]); }
  if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('📅 Настройки Google Календаря', openSettings);
})();
