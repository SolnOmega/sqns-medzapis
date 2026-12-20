/* Общие настройки браузера и проверка доступности personal. */
(function () {
  'use strict';
  const KEY = 'sqnsmz.serverAddresses';
  const STATUS_PATH = '/api/server/v1/status';
  const CHECK_INTERVAL = 60000;
  const INSTANCE = /^[a-f0-9]{32}$/;
  const labels = [['local', 'Локальный адрес сервера'], ['external', 'Внешний адрес сервера']];
  const messages = {
    local: 'Локальный режим',
    checking: 'Проверяем сервер…',
    pending: 'Заявка',
    approved: 'Устройство разрешено',
    unknown: 'Нет доступа · Подключить заново',
    unlinked: 'Сервер доступен · Нажмите «Подключить»',
    full: 'Очередь заявок заполнена',
    deviceError: 'Не удалось проверить устройство',
    connected: 'Сервер подключён',
    unavailable: 'Сервер недоступен',
  };
  let deviceCode = '';
  const caption = () => messages[state] + (deviceCode ? ' · ' + deviceCode : '');
  const roots = new Set();
  let state = 'local', route = '', pending = null, timer;
  const css = `
  .sqnsmz-server-status{display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:8px;
    background:#e2e8f0;color:#475569;font-size:10px;font-weight:700;line-height:1.35;white-space:nowrap;letter-spacing:normal;text-transform:none}
  .sqnsmz-server-status::before{content:'';width:5px;height:5px;border-radius:50%;background:#64748b}
  .sqnsmz-server-status:is([data-state=connected],[data-state=approved]){background:#dcfce7;color:#166534}
  .sqnsmz-server-status:is([data-state=connected],[data-state=approved])::before{background:#15803d}
  .sqnsmz-server-status:is([data-state=unavailable],[data-state=unknown],[data-state=deviceError]){background:#fee2e2;color:#991b1b}
  .sqnsmz-server-status:is([data-state=unavailable],[data-state=unknown],[data-state=deviceError])::before{background:#b91c1c}
  .dp-h .sqnsmz-server-status{margin-left:auto}
  .hd small .sqnsmz-server-status{margin-left:6px;vertical-align:baseline}
  .dp-server label{display:block}
  .dp-server input{box-sizing:border-box}
  .dp-server .dp-hint{margin-left:0;margin-right:0}
  .dp-server button:disabled{opacity:.52;cursor:default}
  .dp-server [data-server-error]:empty{display:none}
  `;
  const routeTitle = () => route === 'local' ? 'Локальный адрес' : route === 'external' ? 'Внешний адрес' : '';
  const statusHtml = () => '<span class="sqnsmz-server-status" data-state="' + state +
    '" title="' + routeTitle() + '">' + caption() + '</span>';

  function show(next, through = '', code = '') {
    deviceCode = code;
    state = next;
    route = through;
    for (const root of roots) {
      if (!root.host.isConnected) { roots.delete(root); continue; }
      for (const badge of root.querySelectorAll('.sqnsmz-server-status')) {
        badge.dataset.state = state;
        badge.textContent = caption();
        badge.title = routeTitle();
      }
    }
  }

  function address(value) {
    const text = value.trim();
    if (!text) return '';
    const url = new URL(text);
    if (!/^https:\/\//i.test(text) || /[\s\\]/.test(text) || url.username || url.password ||
        url.href !== url.origin + '/') throw new Error('Invalid server address');
    return url.origin;
  }

  function savedAddresses() {
    const empty = { local: '', external: '', instance: '' };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY)) || {};
      return {
        local: address(typeof saved.local === 'string' ? saved.local : ''),
        external: address(typeof saved.external === 'string' ? saved.external : ''),
        instance: typeof saved.instance === 'string' && INSTANCE.test(saved.instance) ? saved.instance : '',
      };
    } catch { return empty; }
  }

  function save(config) {
    if (config.local || config.external) localStorage.setItem(KEY, JSON.stringify(config));
    else localStorage.removeItem(KEY);
  }

  const sameAddresses = (a, b) => a.local === b.local && a.external === b.external;

  function cancel() {
    clearTimeout(timer);
    pending?.abort();
    pending = null;
  }

  async function identify(url, signal, manual) {
    try {
      const response = await fetch(url + STATUS_PATH, {
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(manual ? 12000 : 4000)]),
      });
      if (!response.ok || response.redirected) return '';
      const info = await response.json();
      return info?.ok === true && info.service === 'sqns-personal' && info.version === 1 &&
        typeof info.instance === 'string' && INSTANCE.test(info.instance) ? info : null;
    } catch { return ''; }
  }

  // Only the three non-personal defaults. Never serialize the calendar configuration.
  const defaultsKey = id => 'sqnsmz.pilotSchedule.' + id;
  function pickDefaults(c) {
    if (!c || ![15,30,45,60,90,120].includes(c.dur) || typeof c.sun !== 'boolean' ||
        !Array.isArray(c.shifts) || c.shifts.length !== 2 ||
        !c.shifts.every(s => s && [s.from,s.to].every(t => typeof t === 'string' &&
          /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)) && s.from < s.to)) return null;
    return {dur:c.dur, sun:c.sun, shifts:c.shifts.map(({from,to}) => ({from,to}))};
  }
  function cached(id) {
    try { return id && JSON.parse(localStorage.getItem(defaultsKey(id))) || null; }
    catch { return null; }
  }
  let onDefaults = null;
  function scheduleDefaults(cfg, edit = false) {
    const config = savedAddresses(), id = config.instance;
    if (!id) return null;
    const prev = cached(id), value = pickDefaults(cfg);
    if (value && (!prev || edit) && !['unknown','unlinked','pending'].includes(state) &&
        JSON.stringify(prev?.value) !== JSON.stringify(value)) {
      try {
        localStorage.setItem(defaultsKey(id), JSON.stringify({rev:prev?.rev || '', value, dirty:true}));
        if (state === 'approved' && !pending) check(config);
      } catch { return value; }
      return value;
    }
    return pickDefaults(prev?.value);
  }
  function receiveDefaults(id, sent, remote) {
    if (!remote || !INSTANCE.test(remote.rev)) return;
    const value = pickDefaults(remote.value);
    if (!value || JSON.stringify(cached(id)) !== JSON.stringify(sent)) return;
    if (sent?.dirty && sent.rev && JSON.stringify(sent.value) !== JSON.stringify(value))
      localStorage.setItem(defaultsKey(id)+'.conflict', JSON.stringify(sent));
    localStorage.setItem(defaultsKey(id), JSON.stringify({rev:remote.rev,value}));
    onDefaults?.(value);
  }

  async function calendarPresence(manual) {
    const id = crypto.randomUUID();
    return new Promise(resolve => {
      const finish = value => {
        window.removeEventListener('message', receive);
        clearTimeout(timer);
        resolve(value);
      };
      const receive = event => {
        const r = event.data;
        if (event.origin !== location.origin || r?.sqnsgc !== 'a' || r.id !== id) return;
        const issues = {offline:'Нет связи из Tampermonkey', no_access:'Сервер отклонил проверку',
          upgrade:'Обновите сервер', response:'Неверный ответ сервера', invalid:'Сервер отклонил заявку',
          bridge:'Ошибка моста Google', unavailable:'Сервис временно недоступен'};
        if (!r.ok) return finish(['deviceError',Object.hasOwn(issues,r.code) ? issues[r.code] : 'Ошибка подключения']);
        if (!['approved','pending','unknown','unlinked','full'].includes(r.state)) return finish(['deviceError','Неизвестный ответ']);
        finish([r.state, /^[A-F0-9]{10}$/.test(r.code) ? r.code : '']);
      };
      const timer = setTimeout(()=>finish(['deviceError','Нет ответа от моста Google']),17000);
      window.addEventListener('message',receive);
      window.postMessage({sqnsgc:'q',op:'personalConnect',manual,id},location.origin);
    });
  }

  async function presence(config, key, manual, signal) {
    const storageKey = 'sqnsmz.presence.' + config.instance;
    try {
      let record = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (!record || !sameAddresses(config, record) || !/^[a-f0-9]{64}$/.test(record.token)) {
        if (!manual) return ['unlinked', ''];
        const token = Array.from(crypto.getRandomValues(new Uint8Array(32)),
          byte => byte.toString(16).padStart(2, '0')).join('');
        record = {token, local:config.local, external:config.external};
        localStorage.setItem(storageKey, JSON.stringify(record));
      }
      const sent = cached(config.instance);
      const schedule = sent?.dirty && pickDefaults(sent.value) ?
        {rev:sent.rev, value:pickDefaults(sent.value)} : undefined;
      const response = await fetch(config[key] + '/api/server/v1/device', {
        method:'POST', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', cache:'no-store',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({token:record.token, instance:config.instance, request:manual, schedule}),
        signal:AbortSignal.any([signal, AbortSignal.timeout(6000)]),
      });
      if (!response.ok || response.redirected) throw Error();
      const result = await response.json();
      if (result.state === 'approved' && !signal.aborted && savedAddresses().instance === config.instance)
        receiveDefaults(config.instance, sent, result.schedule);
      if (result.state === 'unknown') return ['unknown', ''];
      if (result.state === 'full') return ['full', ''];
      if (['approved','pending'].includes(result.state) && /^[A-F0-9]{10}$/.test(result.code))
        return [result.state, result.code];
    } catch { /* Leave local features available. */ }
    return ['deviceError', ''];
  }

  function watch() {
    clearTimeout(timer);
    if (!pending && document.visibilityState === 'visible' && savedAddresses().instance) {
      timer = setTimeout(() => check(savedAddresses()), CHECK_INTERVAL);
    }
  }

  async function check(config, manual = false) {
    if (!config.local && !config.external) return;
    cancel();
    const current = new AbortController();
    pending = current;
    if (manual || state === 'local') show('checking');
    let message = 'Проверьте адрес сервера и доступ браузера к локальной сети.';
    try {
      for (const [key] of labels) {
        if (!config[key] || (key === 'external' && config.external === config.local)) continue;
        const info = await identify(config[key], current.signal, manual);
        const instance = info?.instance;
        const latest = savedAddresses();
        if (current.signal.aborted || !sameAddresses(config, latest) || config.instance !== latest.instance) return;
        if (!instance) continue;
        if (config.instance && config.instance !== instance) {
          message = 'По этому адресу отвечает другая установка SQNS. Проверьте адреса сервера.';
          break;
        }
        try {
          if (!config.instance) save({ ...config, instance });
        } catch {
          show('local');
          return 'Браузер не сохранил подключение. Проверьте доступ к локальному хранилищу.';
        }
        if (info.devices === true) {
          const [deviceState, code] = info.scriptCalendar ? await calendarPresence(manual) : await presence({...config, instance}, key, manual, current.signal);
          if (current.signal.aborted || !sameAddresses(savedAddresses(), config) ||
              savedAddresses().instance !== instance) return;
          if (deviceState === 'deviceError' && key === 'local' && config.external &&
              config.external !== config.local) {
            config = {...config, instance};
            continue;
          }
          show(deviceState, key, code);
        } else show('connected', key);
        return;
      }
      show('unavailable');
      return message;
    } finally {
      if (pending === current) {
        pending = null;
        watch();
      }
    }
  }

  function render(section) {
    if (section !== 'server') return '<div class="dp-h">Общие настройки' + statusHtml() + '</div>' +
      '<button class="dp-add dp-general" type="button" data-general-server>Сервер</button>' +
      (globalThis.SQNSMZ_PRINT ? '<button class="dp-add dp-general" type="button" data-general-print>Печать</button>' : '') +
      (globalThis.SQNSMZ_RECS ? '<button class="dp-add dp-general" type="button" data-general-recs>Рекомендации</button>' : '') +
      '<div class="dp-b"><button class="dp-no" type="button" data-general-back>Назад</button></div>';
    return '<div class="dp-h">Сервер' + statusHtml() + '</div>' +
      '<form class="dp-f dp-server" data-server-form>' +
      labels.map(([key, label]) => '<label class="dp-l" for="sqnsmz-server-' + key + '">' + label + '</label>' +
        '<input id="sqnsmz-server-' + key + '" data-address="' + key + '" type="text" inputmode="url" autocomplete="off" spellcheck="false" maxlength="255">').join('') +
      '<div class="dp-hint">Можно указать один адрес или оба. Локальный адрес используется первым.</div>' +
      '<div class="dp-note bad" role="alert" data-server-error></div>' +
      '<div class="dp-b"><button class="dp-no" type="button" data-server-back>Назад</button><span class="sp"></span>' +
      '<button class="dp-no" type="submit">Сохранить</button><button class="dp-ok" type="submit" data-server-connect>Подключить</button></div></form>';
  }

  function bind(panel, back, onSave) {
    const form = panel.querySelector('[data-server-form]');
    if (!form) return;
    const stored = savedAddresses();
    const fields = [...form.querySelectorAll('[data-address]')];
    const error = form.querySelector('[data-server-error]');
    const connect = form.querySelector('[data-server-connect]');
    const updateButton = () => { connect.disabled = !fields.some(field => field.value.trim()); };
    for (const field of fields) {
      field.value = stored[field.dataset.address];
      field.addEventListener('input', updateButton);
      field.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') event.stopPropagation();
      });
    }
    updateButton();
    form.querySelector('[data-server-back]').onclick = back;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const next = {};
      error.textContent = '';
      for (const field of fields) {
        try { next[field.dataset.address] = address(field.value); }
        catch {
          error.textContent = 'Укажите HTTPS-адрес без пути, например https://server.example:8444.';
          field.focus();
          return;
        }
      }
      const current = savedAddresses();
      const changed = !sameAddresses(next, current);
      next.instance = changed ? '' : current.instance;
      try { save(next); }
      catch {
        error.textContent = 'Браузер не сохранил адреса. Проверьте доступ к локальному хранилищу.';
        return;
      }
      if (changed) { cancel(); show('local'); }
      for (const field of fields) field.value = next[field.dataset.address];
      if (event.submitter !== connect) {
        updateButton();
        onSave();
        return;
      }
      for (const control of form.querySelectorAll('input, button[type="submit"]')) control.disabled = true;
      try { error.textContent = await check(next, true) || ''; }
      finally {
        for (const control of form.querySelectorAll('input, button[type="submit"]')) control.disabled = false;
        updateButton();
      }
    });
  }

  function resume() {
    const config = savedAddresses();
    if (config.instance && document.visibilityState === 'visible') check(config);
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== KEY && event.key !== null) return;
    cancel();
    show('local');
    resume();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !pending) resume();
    else if (document.visibilityState !== 'visible') clearTimeout(timer);
  });
  globalThis.SQNSMZ_GENERAL = { css, scheduleDefaults, watchDefaults(fn) { onDefaults = fn; }, get statusHtml() { return statusHtml(); }, render, bind,
    track(root) { roots.add(root); } };
  resume();
})();
