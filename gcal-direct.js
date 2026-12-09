/* Прямой Google Calendar API в песочнице моста Tampermonkey. */
const SQNS_GCAL_DIRECT = (() => {
  'use strict';

  const API = 'https://www.googleapis.com/calendar/v3';
  const USERINFO = 'https://www.googleapis.com/oauth2/v2/userinfo';
  const AUTH = 'https://solnomega.github.io/sqns-medzapis/google-oauth.html';
  const grantKey = state => 'oauth-pending-' + state;
  const clientPattern = /^[\w-]+\.apps\.googleusercontent\.com$/;
  const isRecord = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const error = (code, message, status) => Object.assign(new Error(message), { code, status });
  const result = err => ({ ok: false, code: err.code || 'direct', error: err.message || 'Ошибка Google Календаря' });
  const authPage = location.origin + location.pathname === AUTH;

  // Переход между вкладками проходит через хранилище Tampermonkey. Токен
  // передаётся только для одноразового запроса и сразу удаляется из хранилища.
  if (authPage) {
    const state = new URLSearchParams(location.hash.slice(1)).get('state');
    if (/^[a-f0-9]{32}$/.test(state || '')) {
      window.addEventListener('message', e => {
        const m = e.data;
        const pending = GM_getValue(grantKey(state), null);
        if (e.origin !== location.origin || m?.type !== 'sqns-calendar-token' || m.state !== state ||
            !pending || pending.expires <= Date.now() || pending.token ||
            typeof m.token !== 'string' || !m.token || !Number.isFinite(+m.expiresIn) || +m.expiresIn <= 0) return;
        GM_setValue(grantKey(state), { ...pending, token: m.token, expiresIn: +m.expiresIn });
      });
    }
    return { authPage };
  }

  let session = null, expiryTimer = null, onStatusChange = () => {};
  let cancelGrant = null;
  let tab = null;
  let selected = GM_getValue('calendar-mode', 'script');
  const mode = () => selected;
  const profile = name => GM_getValue('oauth-profile-' + name, {});
  const configKey = (name, p) => 'oauth-config-' + name + (name === 'home' ? ':' + p.cal : '');
  const isDirect = () => ['clinic', 'home'].includes(mode());
  function liveSession() {
    const p = profile(mode());
    return session && session.mode === mode() && session.client === p.client && session.email === p.email &&
      session.cal === p.cal && session.expires > Date.now() + 15000 ? session : null;
  }
  function status() {
    const p = profile(mode());
    const canReconnect = isDirect() && clientPattern.test(p.client || '') && Boolean(p.email) &&
      (mode() !== 'home' || Boolean(p.cal));
    return { mode: mode(), connected: Boolean(isDirect() && liveSession()), canReconnect };
  }
  function setSession(next) {
    session = next;
    clearTimeout(expiryTimer);
    if (tab) {
      if (next) tab.sqnsCalendarSession = next;
      else delete tab.sqnsCalendarSession;
      GM_saveTab(tab);
    }
    if (next) expiryTimer = setTimeout(clearSession, Math.max(0, next.expires - Date.now() - 15000));
  }
  function clearSession() {
    setSession(null);
    onStatusChange();
  }
  function initialize(notify) {
    onStatusChange = notify;
    GM_getTab(data => {
      tab = data || {};
      session = tab.sqnsCalendarSession || null;
      setSession(liveSession());
      notify();
    });
    GM_addValueChangeListener('calendar-mode', (_key, _old, name, remote) => {
      if (!remote || name === selected) return;
      cancelGrant?.();
      selected = name;
      clearSession();
    });
  }
  function setMode(name) {
    cancelGrant?.();
    setSession(null);
    selected = name;
    GM_setValue('calendar-mode', name);
  }

  function request(url, token, method = 'GET', body, extraHeaders) {
    return new Promise((resolve, reject) => {
      const headers = { Authorization: 'Bearer ' + token, ...extraHeaders };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      GM_xmlhttpRequest({
        method, url, headers, anonymous: true, timeout: 12000,
        data: body === undefined ? undefined : JSON.stringify(body),
        onload: r => {
          if (r.status === 204) { resolve(null); return; }
          if (r.status >= 200 && r.status < 300) {
            try { resolve(JSON.parse(r.responseText)); }
            catch { reject(error('bad_response', 'Google вернул неожиданный ответ')); }
            return;
          }
          if (!r.status) { reject(error('net', 'Нет связи с Google Calendar API')); return; }
          const messages = {
            401: 'Срок входа в Google истёк. Откройте «Подключение к Google» и войдите снова.',
            403: 'Google отклонил запрос. Проверьте разрешения календаря и включён ли Calendar API.',
            404: 'Google не нашёл календарь или запись. Проверьте точный ID и доступ.',
            409: 'Запись с этим ID уже существует.',
            410: 'Запись уже удалена.',
            412: 'Запись уже изменили. Обновите расписание.',
            429: 'Google ограничил частоту запросов. Попробуйте позже.',
          };
          reject(error(r.status === 401 ? 'auth' : 'http', messages[r.status] || ('Google Calendar API: HTTP ' + r.status), r.status));
        },
        onerror: () => reject(error('net', 'Нет связи с Google Calendar API')),
        ontimeout: () => reject(error('timeout', 'Google Calendar API не ответил вовремя')),
        onabort: () => reject(error('net', 'Соединение с Google Calendar API прервано')),
      });
    });
  }

  function calendarPath(id) { return '/calendars/' + encodeURIComponent(id) + '/events'; }
  function permit(id, name, p) {
    if (typeof id !== 'string' || !id || (name === 'home' && id !== p.cal)) {
      throw error('no_access', 'Этот календарь недоступен для текущего подключения.');
    }
  }
  const canWrite = role => role === 'owner' || role === 'writer';
  const owned = x => x.extendedProperties?.private?.sqnsmz === '1';
  function event(x) {
    return {
      id: x.id, title: x.summary || '', start: x.start?.dateTime || x.start?.date, end: x.end?.dateTime || x.end?.date,
      allDay: !!x.start?.date, colorId: x.colorId || '', free: x.transparency === 'transparent',
      ours: owned(x), patient: x.extendedProperties?.private?.sqnsPatient || '',
    };
  }
  async function allPages(api, path, params) {
    const items = [];
    let data, pageToken;
    const tokens = new Set();
    do {
      const query = new URLSearchParams(params);
      if (pageToken) query.set('pageToken', pageToken);
      data = await api(path + '?' + query);
      items.push(...(data.items || []));
      pageToken = data.nextPageToken;
      if (pageToken && tokens.has(pageToken)) throw error('bad_response', 'Google повторил страницу календаря');
      if (pageToken) tokens.add(pageToken);
    } while (pageToken);
    return items;
  }
  async function calendarById(api, id) {
    const data = await api(calendarPath(id) + '?maxResults=1&fields=summary,accessRole');
    return { id, name: data.summary || id, write: canWrite(data.accessRole) };
  }
  async function calendars(api, name, p, cfg) {
    if (name === 'home') return [await calendarById(api, p.cal)];
    const items = await allPages(api, '/users/me/calendarList', { maxResults: '250', showHidden: 'true' });
    const data = items.filter(c => !c.deleted).map(c => ({
      id: c.id, name: c.summaryOverride || c.summary || c.id, color: c.backgroundColor, write: canWrite(c.accessRole), primary: c.primary,
    }));
    const known = new Set(data.map(c => c.id));
    const mapped = Object.keys(cfg?.cals || {}).filter(id => !known.has(id) && !cfg.cals[id]?.hide);
    const missing = await Promise.all(mapped.map(async id => {
      try { return await calendarById(api, id); }
      catch (err) {
        if (err.status !== 404 && err.status !== 403) throw err;
        return null;
      }
    }));
    return data.concat(missing.filter(Boolean));
  }

  function validConfig(data) {
    return isRecord(data) && data.v === 1 && Array.isArray(data.shifts) && data.shifts.length === 2 && isRecord(data.cals);
  }
  function parseConfig(value, name, p, importing = false) {
    const data = validConfig(value) ? value : value?.config || value?.data;
    if (!validConfig(data)) throw error('bad_config', 'Нужен JSON настроек записи SQNS с разделами shifts и cals.');
    if (name !== 'home') return data;
    const entry = Object.hasOwn(data.cals, p.cal) ? { ...data.cals[p.cal] } : {};
    if (importing) delete entry.reception;
    return { ...data, cals: { [p.cal]: { ...entry, hide: false } } };
  }
  function getConfig(name, p) {
    const current = GM_getValue(configKey(name, p), null);
    if (!current) return { ok: false, code: 'config_required', error: 'Импортируйте настройки смен и привязок в «Подключении к Google».' };
    return { ok: true, data: current.data, rev: current.rev };
  }
  function saveConfig(name, p, data, rev) {
    const current = GM_getValue(configKey(name, p), null);
    if (rev !== undefined && rev !== current?.rev) {
      return { ok: false, code: 'conflict', error: 'Настройки изменились в другой вкладке.', data: current?.data, rev: current?.rev };
    }
    const next = { data: parseConfig(data, name, p), rev: crypto.randomUUID() };
    GM_setValue(configKey(name, p), next);
    return { ok: true, rev: next.rev };
  }

  function dates(m) {
    const start = Date.parse(m.start), end = Date.parse(m.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 43200000) {
      throw error('bad_time', 'Проверьте время записи. Длительность должна быть не больше 12 часов.');
    }
    return { start: { dateTime: m.start }, end: { dateTime: m.end } };
  }
  function title(value) {
    const summary = String(value || '').trim();
    if (!summary) throw error('no_title', 'Введите название записи.');
    return summary;
  }
  function color(value) {
    if (value === '') return null;
    if (!/^(?:[1-9]|10|11)$/.test(value)) throw error('bad_color', 'Неверный цвет записи.');
    return String(value);
  }
  async function eventId(reqId) {
    if (typeof reqId !== 'string' || !reqId || reqId.length > 200) throw error('bad_id', 'Отсутствует ID запроса записи.');
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(reqId));
    return 'sqns' + Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
  }
  const gone = err => err.status === 404 || err.status === 410;
  const uncertain = err => ['net', 'timeout', 'bad_response'].includes(err.code) || err.status >= 500;
  function fieldsMatch(actual, fields) {
    return Date.parse(actual.start?.dateTime) === Date.parse(fields.start.dateTime) &&
      Date.parse(actual.end?.dateTime) === Date.parse(fields.end.dateTime) &&
      (fields.summary === undefined || actual.summary === fields.summary) &&
      (fields.colorId === undefined || (actual.colorId || null) === fields.colorId);
  }
  async function reconcile(api, path, err, confirmed) {
    let current;
    try { current = await api(path); }
    catch (readError) {
      if (!gone(readError)) throw error('write_unknown', 'Google не подтвердил изменение, и перечитать запись не удалось. Обновите расписание перед повтором.');
    }
    if (confirmed(current)) return current;
    if (uncertain(err)) throw error('write_unknown', 'Google не подтвердил изменение. Запись проверена повторно. Сверьте расписание перед повтором.');
    throw err;
  }

  async function handle(m) {
    const name = mode(), p = profile(name);
    try {
      const active = liveSession();
      if (!active) throw error('auth', 'Войдите в Google через «Подключение к Google».');
      if (m.op === 'config') return getConfig(name, p);
      if (m.op === 'setConfig') return saveConfig(name, p, m.config, m.rev);
      const api = async (path, method, body, headers) => {
        try { return await request(API + path, active.token, method, body, headers); }
        catch (err) {
          if (err.status === 401 && session === active) clearSession();
          throw err;
        }
      };
      if (m.op === 'boot' || m.op === 'calendars') {
        const cfg = getConfig(name, p);
        if (m.op === 'boot' && !cfg.ok) return cfg;
        const data = await calendars(api, name, p, cfg.data);
        return { ok: true, data, config: cfg.data, rev: cfg.rev };
      }
      if (m.op === 'list') {
        if (!Array.isArray(m.cals) || m.cals.length > 40 || !m.cals.length) throw error('no_cals', 'Выберите календари.');
        m.cals.forEach(id => permit(id, name, p));
        const params = { timeMin: m.from, timeMax: m.to, singleEvents: 'true', maxResults: '2500' };
        const items = await Promise.all(m.cals.map(async id => {
          const events = await allPages(api, calendarPath(id), params);
          return [id, { events: events.filter(x => x.status !== 'cancelled' && x.start && x.end).map(event) }];
        }));
        return { ok: true, data: Object.fromEntries(items) };
      }

      permit(m.cal, name, p);
      const path = calendarPath(m.cal);
      if (m.op === 'create') {
        const id = await eventId(m.reqId);
        const body = {
          id, ...dates(m), summary: title(m.title), description: String(m.description || ''),
          extendedProperties: { private: { sqnsmz: '1', sqnsPatient: String(m.patientId || ''), sqnsBy: String(m.by || '') } },
        };
        if (m.colorId) body.colorId = color(m.colorId);
        let saved;
        try { saved = await api(path, 'POST', body); }
        catch (err) {
          if (!uncertain(err) && err.status !== 409) throw err;
          saved = await reconcile(api, path + '/' + id, err, x => x && x.status !== 'cancelled' && owned(x) && fieldsMatch(x, body));
        }
        return { ok: true, data: event(saved) };
      }
      if (m.op !== 'update' && m.op !== 'remove') throw error('bad_op', 'Неизвестная операция календаря.');
      if (typeof m.eid !== 'string' || !m.eid) throw error('bad_id', 'Не указана запись.');
      const itemPath = path + '/' + encodeURIComponent(m.eid);
      let before;
      try { before = await api(itemPath); }
      catch (err) {
        if (m.op === 'remove' && gone(err)) return { ok: true };
        throw err;
      }
      if (before.status === 'cancelled') {
        if (m.op === 'remove') return { ok: true };
        throw error('not_found', 'Запись уже удалена.');
      }
      if (!owned(before) && m.force !== true) throw error('not_ours', 'Подтвердите изменение записи, созданной в Google Календаре.');
      const headers = { 'If-Match': before.etag };
      if (m.op === 'remove') {
        try { await api(itemPath, 'DELETE', undefined, headers); }
        catch (err) {
          if (!gone(err) && !uncertain(err)) throw err;
          await reconcile(api, itemPath, err, x => !x || x.status === 'cancelled');
        }
        return { ok: true };
      }
      const body = dates(m);
      if (m.title != null) body.summary = title(m.title);
      if (m.colorId != null) body.colorId = color(m.colorId);
      let saved;
      try { saved = await api(itemPath, 'PATCH', body, headers); }
      catch (err) {
        if (!uncertain(err)) throw err;
        saved = await reconcile(api, itemPath, err, x => x && x.status !== 'cancelled' && fieldsMatch(x, body));
      }
      return { ok: true, data: event(saved) };
    } catch (err) { return result(err); }
  }

  function openGrant(name, p, receive, { quick = false } = {}) {
    cancelGrant?.();
    const state = crypto.randomUUID().replaceAll('-', '');
    const key = grantKey(state);
    const expires = Date.now() + 5 * 60000;
    let authTab, finished = false, verifying = false;
    GM_setValue(key, { expires });
    const timer = setTimeout(() => finish(error('auth', 'Время входа истекло. Подключитесь ещё раз.')), expires - Date.now());
    const listener = GM_addValueChangeListener(key, async (_key, _old, value, remote) => {
      if (!remote || verifying || !value?.token || value.expires < Date.now()) return;
      verifying = true;
      GM_deleteValue(key);
      try {
        const info = await request(USERINFO, value.token);
        if (String(info.email || '').toLowerCase() !== p.email || info.verified_email !== true) {
          throw error('account', 'Выбран другой аккаунт Google. Войдите с указанным адресом.');
        }
        const data = await calendars(path => request(API + path, value.token), name, p, getConfig(name, p).data);
        if (name === 'home' && !data[0]?.write) throw error('read_only', 'Личному аккаунту нужно право изменять записи выбранного календаря.');
        finish(null, { session: { ...p, mode: name, token: value.token, expires: Date.now() + value.expiresIn * 1000 }, calendars: data });
      } catch (err) { finish(err); }
    });
    function finish(err, grant) {
      if (finished) return;
      finished = true;
      cancelGrant = null;
      clearTimeout(timer);
      GM_removeValueChangeListener(listener);
      GM_deleteValue(key);
      receive(err, grant);
      if (quick && grant && authTab && !authTab.closed) authTab.close();
    }
    cancelGrant = () => finish(error('auth_cancelled', 'Вход в Google отменён.'));
    const params = new URLSearchParams({ state, client: p.client, mode: name });
    if (quick) params.set('hint', p.email);
    try {
      authTab = GM_openInTab(AUTH + '#' + params, { active: true, insert: true });
      if (authTab) authTab.onclose = () => {
        if (!verifying) finish(error('auth_cancelled', 'Вкладка входа закрыта. Можно подключиться ещё раз.'));
      };
    } catch (err) { finish(err); }
  }

  function reconnect() {
    const name = mode(), p = profile(name);
    if (!status().canReconnect) return Promise.resolve(result(error('auth', 'Настройте подключение к Google.')));
    if (liveSession()) return Promise.resolve({ ok: true });
    return new Promise(resolve => openGrant(name, p, (err, grant) => {
      if (err) { resolve(result(err)); return; }
      const current = profile(name);
      if (mode() !== name || p.client !== current.client || p.email !== current.email || p.cal !== current.cal) {
        resolve(result(error('mode_changed', 'Подключение изменилось. Нажмите «Подключиться» ещё раз.')));
        return;
      }
      setSession(grant.session);
      resolve({ ok: true });
    }, { quick: true }));
  }

  function useGrant(name, p, grant) {
    setMode(name);
    GM_setValue('oauth-profile-' + name, p);
    setSession(grant.session);
  }

  return { authPage, initialize, isDirect, status, profile, setMode, getConfig, saveConfig, parseConfig, handle, openGrant, useGrant, reconnect, result, clientPattern };
})();
