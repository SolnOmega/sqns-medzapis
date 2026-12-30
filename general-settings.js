/* Общие настройки браузера и проверка доступности personal. */
(function () {
  'use strict';
  const KEY = 'sqnsmz.serverAddresses';
  const CHECK_INTERVAL = 60000;
  const INSTANCE = /^[a-f0-9]{32}$/;
  const DEFAULT = 'https://app.omega-stom.ru';
  const labels = [['local', 'Адрес сервера']];
  const messages = {
    local:'Локальный режим', checking:'Проверяем сервер…',
    connected:'Сервер подключён', unavailable:'Сервер недоступен',
    deviceError:'Нет подключения к ОМЕГЕ',
  };
  let detail = '';
  const caption = () => detail || messages[state];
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
  const routeTitle = () => route;
  const statusHtml = () => '<span class="sqnsmz-server-status" data-state="' + state +
    '" title="' + routeTitle() + '">' + caption() + '</span>';

  function show(next, through = '', code = '') {
    detail = code;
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
    // Keep the local field for print, preferences and recommendations.
    const empty = {version:2, local:DEFAULT, instance:''};
    try {
      const raw = localStorage.getItem(KEY);
      const old = JSON.parse(raw) || {};
      const config = {...empty, instance: INSTANCE.test(old.instance) ? old.instance : ''};
      if (old.version === 2 && old.local !== DEFAULT) save(config);
      if (old.version !== 2) {
        if (raw && !localStorage.getItem(KEY+'.beforeDNS')) localStorage.setItem(KEY+'.beforeDNS',raw);
        save(config);
      }
      return config;
    } catch { return empty; }
  }

  function save(config) {
    localStorage.setItem(KEY, JSON.stringify({...config, version:2}));
  }

  const sameAddresses = (a,b) => a.local === b.local;

  function cancel() {
    clearTimeout(timer);
    pending?.abort();
    pending = null;
  }

  async function identify() {
    // The isolated bridge can reach local HTTPS even when page fetch is restricted.
    const id=crypto.randomUUID();
    return new Promise(resolve=>{
      const done=result=>{window.removeEventListener('message',receive);clearTimeout(timer);resolve(result);};
      const receive=e=>{
        const r=e.data;
        if(e.source!==window || e.origin!==location.origin || r?.sqnsgc!=='a' || r.id!==id) return;
        done(r.ok && INSTANCE.test(r.data?.instance) ? r.data : null);
      };
      const timer=setTimeout(()=>done(null),8500);
      window.addEventListener('message',receive);
      window.postMessage({sqnsgc:'q',op:'omegaStatus',id},location.origin);
    });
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
        if (state === 'connected' && !pending) check(config);
      } catch { return value; }
      return value;
    }
    return pickDefaults(prev?.value);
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
        if (event.source !== window || event.origin !== location.origin || r?.sqnsgc !== 'a' || r.id !== id) return;
        const issues = {offline:'Нет связи из Tampermonkey', no_access:'Сервер отклонил проверку',
          upgrade:'Обновите сервер', response:'Неверный ответ сервера', invalid:'Сервер отклонил запрос',
          bridge:'Ошибка моста Google', unavailable:'Сервис временно недоступен'};
        if (!r.ok) return finish(['deviceError',Object.hasOwn(issues,r.code) ? issues[r.code] : 'Ошибка подключения']);
        finish(r.state === 'connected' ? ['connected',''] : ['deviceError','Проверьте вход в SQNS']);
      };
      const timer = setTimeout(()=>finish(['deviceError','Нет ответа от моста Google']),17000);
      window.addEventListener('message',receive);
      window.postMessage({sqnsgc:'q',op:'personalConnect',manual,id},location.origin);
    });
  }

  function watch() {
    clearTimeout(timer);
    if (!pending && document.visibilityState === 'visible') {
      timer = setTimeout(() => check(savedAddresses()), state==='connected' ? CHECK_INTERVAL : 10000);
    }
  }

  async function check(config, manual = false) {
    if (location.hostname !== 'app2.sqns.ru' || !/^\/admin(?:\/|$)/.test(location.pathname)) return;
    cancel();
    const current = new AbortController();
    pending = current;
    if (manual || state === 'local') show('checking');
    let message = 'Проверьте адрес сервера и доступ браузера к локальной сети.';
    try {
      for (const [key] of labels) {
        if (!config[key]) continue;
        const info = await identify();
        if(info && info.lanBridge!==2){ show('deviceError','','Доступно только в рабочей сети'); return; }
        const instance = info?.instance;
        const latest = savedAddresses();
        if (current.signal.aborted || !sameAddresses(config, latest) || config.instance !== latest.instance) return;
        if (!instance) continue;
        if (config.instance && config.instance !== instance) {
          message = 'По этому адресу отвечает другая установка SQNS. Проверьте адрес сервера.';
          break;
        }
        try {
          if (!config.instance) save({ ...config, instance });
        } catch {
          show('local');
          return 'Браузер не сохранил подключение. Проверьте доступ к локальному хранилищу.';
        }
        const [result, reason] = await calendarPresence(manual);
        if (current.signal.aborted || !sameAddresses(savedAddresses(), config) ||
            savedAddresses().instance !== instance) return;
        show(result, config.local, reason);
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
      '<div class="dp-hint">Скрипт подключается автоматически после входа в SQNS.</div>' +
      '<div class="dp-note bad" role="alert" data-server-error></div>' +
      '<div class="dp-b"><button class="dp-no" type="button" data-server-back>Назад</button><span class="sp"></span>' +
      '<button class="dp-ok" type="submit">Сохранить</button></div></form>';
  }

  function bind(panel, back, onSave) {
    const form = panel.querySelector('[data-server-form]');
    if (!form) return;
    const stored = savedAddresses();
    const fields = [...form.querySelectorAll('[data-address]')];
    const error = form.querySelector('[data-server-error]');
    for (const field of fields) {
      field.value = stored[field.dataset.address];
      field.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') event.stopPropagation();
      });
    }
    form.querySelector('[data-server-back]').onclick = back;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const next = {};
      error.textContent = '';
      for (const field of fields) {
        try { next[field.dataset.address] = address(field.value) || DEFAULT; if(next[field.dataset.address]!==DEFAULT) throw Error(); }
        catch {
          error.textContent = 'Для этой клиники укажите https://app.omega-stom.ru.';
          field.focus();
          return;
        }
      }
      const current = savedAddresses();
      const changed = !sameAddresses(next, current);
      next.instance = changed ? '' : current.instance;
      try { save(next); }
      catch {
        error.textContent = 'Браузер не сохранил адрес. Проверьте доступ к локальному хранилищу.';
        return;
      }
      if (changed) { cancel(); show('local'); }
      for (const field of fields) field.value = next[field.dataset.address];
      onSave();
      void check(next, true);
    });
  }

  function resume() {
    const config = savedAddresses();
    if (document.visibilityState === 'visible') check(config);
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
  window.addEventListener('message',e=>{
    if(e.origin===location.origin && e.data?.sqnsgc==='ready' && state!=='connected' && !pending) resume();
  });
  resume();
})();
