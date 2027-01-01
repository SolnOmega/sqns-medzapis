/* SQNS · Помощник медзаписи — ЗАПИСЬ К ВРАЧУ (окно «как Google Календарь»).
 *
 * Модуль ничего не знает про SQNS и почти ничего — про Google. Слои:
 *   1. ПРОВАЙДЕР расписания — откуда берутся календари врачей и записи и куда пишется новая запись.
 *      Google Calendar API и ручное подключение через Apps Script используют мост sqns-gcal-bridge.user.js.
 *      Потом можно добавить свой сервер или расписание SQNS — тем же набором методов (см. PROVIDERS).
 *   2. НАСТРОЙКИ клиники (врачи ↔ календари, разделы, цвета, смены, фразы) — хранит провайдер (одни на все ПК);
 *      если провайдер не умеет — localStorage этого ПК.
 *   3. МОДЕЛЬ: ресурс (врач / календарь) и запись — нейтральные объекты, см. normEvent / resources().
 *   4. ПРАВИЛА: смены врача, пересечения, занятость сканера.
 *   5. ОКНО: неделя, выделение времени, карточка записи, конструктор «что делать», перенос своих записей, настройки.
 * Связь со SQNS — только через API, который даёт engine.js: init({ ctx, toast, employees }).
 *   ctx() → { patient: {id, full, short, tel} | null, doctor: {eid, name} | null, plans: [{title, stages: [{name, text}]}] }
 *   employees() → [{eid, name, fio?}] — врачи SQNS, к которым можно привязать календарь (их ФИО показывается вместо названия календаря)
 *   findPatients(q, signal) → [{id, ln, fn, pn, full, birth, tel}] — поиск пациентов SQNS (по ФИО, цифрами — по телефону)
 * Наружу: SQNSMZ_SCHED = { init, open, close, isOpen, status, lastAppointment, PROVIDERS, _test }.
 */
(function () {
  'use strict';
  const V = '1.4.1';
  const BRIDGE_URL = 'https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage4-pilot/sqns-gcal-bridge.user.js';
  const LSK = 'sqnsmz.sched.';
  const ls = {
    get: (k, d) => { try { const v = localStorage.getItem(LSK + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(LSK + k, JSON.stringify(v)); } catch (e) { /* */ } },
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let API = { ctx: () => null, toast: () => {}, employees: () => [], findPatients: () => Promise.resolve([]) };

  // цвета записей Google Календаря (colorId 1–11) — как их показывает сам Google
  const GCOL = [['1', 'Лаванда', '#7986cb'], ['2', 'Шалфей', '#33b679'], ['3', 'Виноград', '#8e24aa'], ['4', 'Фламинго', '#e67c73'], ['5', 'Банан', '#f6bf26'], ['6', 'Мандарин', '#f4511e'],
    ['7', 'Павлин', '#039be5'], ['8', 'Графит', '#616161'], ['9', 'Черника', '#3f51b5'], ['10', 'Базилик', '#0b8043'], ['11', 'Томат', '#d50000']];
  const gHex = (id) => { const c = GCOL.find((x) => x[0] === String(id)); return c ? c[2] : ''; };

  /* =====================================================================
   *  1. ПРОВАЙДЕР: Google Календарь через мост
   * ===================================================================== */
  const BR = { seen: false, v: null, mode: 'script', configured: false, canReconnect: false, seq: 0, pend: new Map() };
  const bridgeStatus = () => ({ bridge: BR.seen, configured: BR.configured, v: BR.v, mode: BR.mode, canReconnect: BR.canReconnect });
  function readBridgeStatus(m) { BR.seen = true; BR.v = m.v; BR.mode = m.mode || 'script'; BR.configured = !!m.configured; BR.canReconnect = !!m.canReconnect; }
  let bridgeGeneration = 0;
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.origin !== location.origin || !m || typeof m !== 'object') return;
    if (m.sqnsgc === 'ready') {
      if (m.mode==='server' && BR.mode==='server' && m.configured && BR.configured && UI.open && (UI.card || SET || UI.info)) return;
      readBridgeStatus(m);
      bridgeGeneration++;
      for (const id of Object.keys(CACHE)) delete CACHE[id];
      UI.stat = bridgeStatus(); UI.cfg = normCfg(null); UI.rev = 0; UI.cfgLocal = false;
      UI.cals = []; UI.checked.clear(); UI.events = {}; UI.scan = {}; UI.target = null;
      UI.card = null; UI.sel = null; UI.info = null; UI.last = null; SET = null;
      if (UI.open) reload(true);
      return;
    }
    if (m.sqnsgc === 'a') { const p = BR.pend.get(m.id); if (p) { BR.pend.delete(m.id); clearTimeout(p.t); p.res(m); } }
  });
  function bcall(op, o, ms) {
    return new Promise((res) => {
      const id = 'g' + (++BR.seq) + '_' + Date.now().toString(36);
      const t = setTimeout(() => { BR.pend.delete(id); res({ ok: false, code: 'no_bridge', error: 'нет ответа от моста Google Календаря' }); }, ms || 60000);
      BR.pend.set(id, { res, t });
      window.postMessage(Object.assign({ sqnsgc: 'q', id, op, mode: BR.mode }, o || {}), location.origin);
    });
  }
  const pad = (n) => String(n).padStart(2, '0');
  // время с поясом компьютера: 2026-12-08T10:00:00+03:00
  function isoLocal(d) {
    const o = -d.getTimezoneOffset(), s = o >= 0 ? '+' : '-', a = Math.abs(o);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':00' + s + pad(Math.floor(a / 60)) + ':' + pad(a % 60);
  }
  const dayOf = (s) => { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], m[2] - 1, +m[3]) : new Date(s); };
  function normEvent(cal, x) {
    return { id: String(x.id), cal, title: String(x.title || ''), s: x.allDay ? dayOf(x.start) : new Date(x.start), e: x.allDay ? dayOf(x.end) : new Date(x.end),
      allDay: !!x.allDay, color: gHex(x.colorId) || x.color || '', colorId: x.colorId || '', free: !!x.free, ours: !!x.ours, patient: x.patient || '' };
  }
  const normCal = (c) => ({ id: c.id, name: c.name, color: c.color || '#94a3b8', write: !!c.write, primary: !!c.primary });
  const GOOGLE = {
    id: 'google', title: 'Google Календарь',
    async status() {
      if (!BR.seen || BR.mode !== 'script') { const r = await bcall('hello', {}, 1500); if (r.ok && r.data) readBridgeStatus(r.data); }
      return bridgeStatus();
    },
    settings: () => bcall('settings', {}, 5000),
    reconnect: () => bcall('reconnect', {}, 310000),
    // календари + настройки клиники одним запросом (скрипт Google 1.2.0); старый скрипт — двумя
    async boot() {
      const r = await bcall('boot');
      if (r.ok) return { cals: (r.data || []).map(normCal), cfg: { ok: true, data: r.config, rev: r.rev } };
      if (r.code !== 'bad_op') throw new Error(r.error);
      const [cals, cfg] = await Promise.all([GOOGLE.calendars(), GOOGLE.config()]);
      return { cals, cfg };
    },
    async calendars() {
      const r = await bcall('calendars');
      if (!r.ok) throw new Error(r.error);
      return (r.data || []).map(normCal);
    },
    async list(ids, from, to, strict = false) {
      const out = {};
      for (let i = 0; i < ids.length; i += 40) {   // мост берёт до 40 календарей за раз
        const r = await bcall('list', { cals: ids.slice(i, i + 40), from: isoLocal(from), to: isoLocal(to) });
        if (!r.ok) throw new Error(r.error);
        if (strict && ids.slice(i, i + 40).some(id => !Array.isArray(r.data?.[id]?.events))) throw Error('Нет доступа к событиям одного из календарей врача');
        Object.keys(r.data || {}).forEach((id) => { const d = r.data[id]; out[id] = d && d.events ? d.events.map((x) => normEvent(id, x)) : []; });
      }
      return out;
    },
    async create(a) {
      const r = await bcall('create', { cal: a.cal, start: isoLocal(a.s), end: isoLocal(a.e), title: a.title, description: a.description || '', patientId: a.patientId || '', by: a.by || '',
        reqId: a.reqId, allowOverlap: true, colorId: a.colorId || undefined }, 60000);
      if (!r.ok) return { ok: false, code: r.code, error: r.error };
      return { ok: true, event: normEvent(a.cal, r.data) };
    },
    // перенести / растянуть запись, созданную скриптом
    // правка записи: title / colorId — по желанию; сделанную не через скрипт — только с force (скрипт Google 1.4.0)
    async update(a) {
      const o = { cal: a.cal, eid: a.id, start: isoLocal(a.s), end: isoLocal(a.e) };
      if (a.title != null) o.title = a.title;
      if (a.colorId != null) o.colorId = a.colorId;
      if (a.force) o.force = true;
      const r = await bcall('update', o, 60000);
      if (!r.ok) return { ok: false, code: r.code, error: r.code === 'bad_op' ? 'Обновите скрипт в Google до версии 1.2.0 — перенос записей появился в ней'
        : r.code === 'not_ours' && a.force ? 'Обновите скрипт в Google до версии 1.4.0 — правка записей, сделанных не через SQNS, появилась в ней' : r.error };
      if (a.title != null && String(r.data.title || '') !== String(a.title)) return { ok: false, error: 'Обновите скрипт в Google до версии 1.4.0 — правка названия записи появилась в ней' };
      return { ok: true, event: normEvent(a.cal, r.data) };
    },
    // удалить запись; сделанную не через скрипт — только с force (врач подтвердил)
    async remove(a) {
      const r = await bcall('remove', { cal: a.cal, eid: a.id, force: !!a.force }, 60000);
      if (!r.ok) return { ok: false, code: r.code, error: r.code === 'bad_op' ? 'Обновите скрипт в Google до версии 1.3.0 — удаление записей появилось в ней' : r.error };
      return { ok: true };
    },
    async config() {
      const r = await bcall('config');
      if (!r.ok) return { ok: false, code: r.code, error: r.error };
      return { ok: true, data: r.data, rev: r.rev };
    },
    async saveConfig(cfg, rev) {
      const r = await bcall('setConfig', { config: cfg, rev });
      return r.ok ? { ok: true, rev: r.rev, pending:r.pending } : { ok: false, code: r.code, error: r.error, data: r.data, rev: r.rev };
    },
  };
  const PROVIDERS = { google: GOOGLE };   // сюда — будущие провайдеры (свой сервер, расписание SQNS)
  const PRV = () => PROVIDERS[ls.get('provider', 'google')] || GOOGLE;

  /* =====================================================================
   *  2. НАСТРОЙКИ КЛИНИКИ
   * ===================================================================== */
  const SPECS = [['ther', 'Терапия'], ['ortho', 'Ортопедия'], ['surg', 'Хирургия'], ['hyg', 'Гигиена'], ['other', 'Прочее']];
  const specName = (k) => (SPECS.find((x) => x[0] === k) || [k, k])[1];
  // * в конце — фраза с выбором зубов, ^ — с выбором челюсти
  const PHRASES0 = {
    ther: ['осмотр', 'консультация', 'пломба*', 'лечение каналов*', 'перелечивание каналов*'],
    ortho: ['консультация', 'альгинатные слепки', 'силиконовые слепки', 'сканирование', 'определение прикуса', 'вкладка КХС*', 'вкладка СВШ*', 'фиксация коронок*', 'винир*', 'съёмный протез^', 'примерка', 'снятие коронки*', 'коррекция протеза^'],
    surg: ['консультация', 'удаление*', 'имплантация*', 'синус-лифтинг*', 'костная пластика*', 'формирователь*', 'снятие швов', 'контрольный осмотр'],
    hyg: ['проф. гигиена', 'отбеливание'],
    other: [],
  };
  const DAYS = [[1, 'Пн'], [2, 'Вт'], [3, 'Ср'], [4, 'Чт'], [5, 'Пт'], [6, 'Сб'], [0, 'Вс']];
  const CFG0 = () => ({ v: 1, shifts: [{ from: '08:00', to: '14:00' }, { from: '14:00', to: '20:00' }], dur: 60, sun: false, cals: {}, phrases: null });
  function normCfg(c) {
    const d = CFG0(); c = c && typeof c === 'object' ? c : {};
    const tm = (x, y) => (/^\d{2}:\d{2}$/.test(x) ? x : y);
    return {
      v: 1, ...(c.ticket ? {ticket:c.ticket} : {}),
      shifts: [0, 1].map((i) => ({ from: tm(((c.shifts || [])[i] || {}).from, d.shifts[i].from), to: tm(((c.shifts || [])[i] || {}).to, d.shifts[i].to) })),
      dur: [15, 30, 45, 60, 90, 120].includes(+c.dur) ? +c.dur : 60,
      sun: !!c.sun,
      cals: c.cals && typeof c.cals === 'object' ? c.cals : {},
      phrases: c.phrases && typeof c.phrases === 'object' ? c.phrases : null,
    };
  }
  const phrases = () => { const P = (UI.cfg && UI.cfg.phrases) || {}; const o = {}; SPECS.forEach(([k]) => { o[k] = Array.isArray(P[k]) ? P[k] : PHRASES0[k]; }); return o; };
  const calCfg = (id) => (UI.cfg && UI.cfg.cals[id]) || {};
  // разделы врача: specs (с 1.1.0, несколько) или прежний spec (один)
  const specsOf = (k) => (Array.isArray(k.specs) ? k.specs.filter((x) => SPECS.some((s) => s[0] === x)) : k.spec ? [k.spec] : []);

  /* =====================================================================
   *  3. МОДЕЛЬ И ПРАВИЛА
   * ===================================================================== */
  const toMin = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
  const fmtM = (m) => pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);
  const minOf = (d) => d.getHours() * 60 + d.getMinutes();
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const at = (day, min) => { const x = new Date(day); x.setHours(0, 0, 0, 0); x.setMinutes(min); return x; };
  function monday(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); const w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return x; }
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const WDL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const SCAN_RE = /сканир/i;

  // смены врача в этот день: [[от, до] в минутах]; null — график не задан (без ограничений)
  function shiftsOf(calId, day, cfg = UI.cfg) {
    const c = cfg.cals[calId] || {}; if (!c.week || typeof c.week !== 'object') return null;
    const w = String(c.week[day.getDay()] || ''), S = cfg.shifts, out = [];
    if (w.includes('1')) out.push([toMin(S[0].from), toMin(S[0].to)]);
    if (w.includes('2')) out.push([toMin(S[1].from), toMin(S[1].to)]);
    out.sort((a, b) => a[0] - b[0]);
    const m = []; out.forEach((r) => { const l = m[m.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else m.push(r.slice()); });
    return m;
  }
  const hasWeek = (calId) => { const c = calCfg(calId); return !!(c.week && typeof c.week === 'object'); };
  const inShift = (calId, day, s, e) => { const sh = shiftsOf(calId, day); return !sh || sh.some(([a, b]) => s >= a && e <= b); };
  const touchesShift = (calId, day, s, e) => { const sh = shiftsOf(calId, day); return !sh || sh.some(([a, b]) => s < b && e > a); };
  function shiftText(calId, day) {
    const sh = shiftsOf(calId, day); if (!sh) return '';
    return sh.length ? sh.map(([a, b]) => fmtM(a) + '–' + fmtM(b)).join(', ') : 'выходной';
  }
  // записи календаря, пересекающие [s, e) этого дня (без «весь день» и «свободно»); skip — id переносимой записи
  function clashes(calId, day, s, e, skip) {
    const A = at(day, s), B = at(day, e);
    return (UI.events[calId] || []).filter((x) => !x.allDay && !x.free && x.id !== skip && x.s < B && x.e > A);
  }
  // раскладка пересекающихся записей по полосам, как в Google: col — номер полосы, n — полос в группе
  function layout(evs) {
    const L = evs.slice().sort((a, b) => a.s0 - b.s0 || b.e0 - a.e0);
    let grp = [], ends = [], maxEnd = -1;
    const flush = () => { grp.forEach((x) => { x.n = ends.length; }); grp = []; ends = []; maxEnd = -1; };
    L.forEach((x) => {
      if (grp.length && x.s0 >= maxEnd) flush();
      let c = ends.findIndex((e) => e <= x.s0);
      if (c < 0) { c = ends.length; ends.push(x.e0); } else ends[c] = x.e0;
      x.col = c; grp.push(x); maxEnd = Math.max(maxEnd, x.e0);
    });
    flush();
    return L;
  }
  const telDigits = (t) => { let d = String(t || '').replace(/\D/g, ''); if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1); if (d.length === 10) d = '7' + d; return d; };

  // доступные календари: без скрытых в настройках; сначала привязанные к врачам SQNS. Цвет — свой из настроек или из Google
  // имя врача SQNS для календаря: «Фамилия И. О.» (иначе — название календаря в Google)
  function empName(eid) {
    if (!eid) return '';
    let L = []; try { L = (API.employees && API.employees()) || []; } catch (e) { L = []; }
    const d = L.find((x) => String(x.eid) === String(eid)); if (!d) return '';
    const n = String(d.fio || d.name || '').replace(/\s+/g, ' ').trim(); if (!n || /^текущий вход/.test(n)) return '';
    if (/\./.test(n)) return n;
    const w = n.split(' '); return w[0] + (w.length > 1 ? ' ' + w.slice(1, 3).map((y) => y[0].toUpperCase() + '.').join(' ') : '');
  }
  function resources(cals = UI.cals, cfg = UI.cfg) {
    const config = id => cfg.cals[id] || {};
    return cals.filter((c) => !config(c.id).hide).map((c) => { const k = config(c.id), en = empName(k.emp);
      return Object.assign({}, c, { gname: c.name, name: en || c.name, gcolor: c.color, color: gHex(k.color) || c.color, emp: k.emp || '', specs: specsOf(k), scol: k.scol || {} }); })
      .sort((a, b) => (!a.emp - !b.emp) || a.name.localeCompare(b.name, 'ru'));
  }
  const resById = (id) => resources().find((r) => r.id === id) || UI.cals.find((c) => c.id === id) || null;
  const evColor = (x) => gHex(x.colorId) || gHex(calCfg(x.cal).color) ||
    x.color || (resById(x.cal) || {}).color || '#64748b';

  /* =====================================================================
   *  4. СОСТОЯНИЕ И ЗАГРУЗКА (с кэшем недель: переключение врачей и недель — без ожидания)
   * ===================================================================== */
  const UI = {
    open: false, view: 'week', week: monday(new Date()), stat: null, err: '', loading: false,
    cals: [], cfg: normCfg(null), rev: 0, cfgLocal: false, events: {},
    checked: new Set(), sel: null, card: null, info: null, ctx: null, draft: null, lastTeeth: [], scrolled: false,
    dark: !!ls.get('dark', false), scan: {}, last: null, flash: null,
    pat: undefined, ps: { q: '', list: null, busy: false, err: '' }, target: null,   // target — врач, к которому записываем (выбран кликом слева)   // pat: undefined — пациент из SQNS, null — без пациента, объект — выбран здесь
  };
  const pilot = globalThis.SQNSMZ_GENERAL;
  const legacyDefaults = (...args) => BR.mode==='server' ? null : pilot?.scheduleDefaults?.(...args);
  const applyDefaults = () => Object.assign(UI.cfg, legacyDefaults(null));
  pilot?.watchDefaults?.(value => {
    if (BR.mode==='server' || !UI.cals.length || SET || UI.card || UI.sel || UI.info || UI.view !== 'week') return;
    const changed = ['dur','sun','shifts'].some(k => JSON.stringify(UI.cfg[k]) !== JSON.stringify(value[k]));
    if (!changed) return;
    Object.assign(UI.cfg, value);
    if (UI.open && !UI.loading) loadWeek(false).then(paint);
  });
  const CACHE = {};   // calId → weekTime → { t, ev }
  const FRESH = 60000;
  let host = null, R = null, timer = null, BUSY = 0;
  // пациент для записи: выбранный в окне, иначе открытый в SQNS
  const curPat = () => (UI.pat !== undefined ? UI.pat : (UI.ctx && UI.ctx.patient) || null);
  const ctxPat = () => UI.pat === undefined || (UI.pat && UI.ctx && UI.ctx.patient && String(UI.pat.id) === String(UI.ctx.patient.id));

  const currentEid = () => (UI.ctx?.doctor?.eid != null && UI.ctx.doctor.eid !== '' ? String(UI.ctx.doctor.eid) : '');
  const readCalPrefs = () => globalThis.SQNSMZ_PREFS?.calendarPrefs?.(currentEid()) || {
    skin: 'google', nonWorkingOverlay: 'bright', startupMode: 'last', startupCalendarIds: [], lastCalendarIds: [],
  };
  const persistChecked = () => {
    const list = [...UI.checked];
    ls.set('checked', list);
    globalThis.SQNSMZ_PREFS?.rememberLastCalendars?.(list, currentEid());
  };
  let prefsBound = false;
  function ensurePrefsWatch() {
    if (prefsBound || !globalThis.SQNSMZ_PREFS?.onChange) return;
    prefsBound = true;
    globalThis.SQNSMZ_PREFS.onChange(() => { if (UI.open) paint(); });
  }
  ensurePrefsWatch();

  function defaultChecked(ctx) {
    const R0 = resources(), allowed = new Set(R0.map((r) => r.id)), prefs = readCalPrefs();
    if (prefs.startupMode === 'all') return R0.map((r) => r.id);
    if (prefs.startupMode === 'custom') {
      const picked = (prefs.startupCalendarIds || []).filter((id) => allowed.has(id));
      if (picked.length) return picked;
    } else {
      const saved = (prefs.lastCalendarIds || []).filter((id) => allowed.has(id));
      if (saved.length) return saved;
    }
    const emp = ctx && ctx.doctor && ctx.doctor.eid;
    const mine = emp ? R0.find((r) => String(r.emp) === String(emp)) : null;
    if (mine) return [mine.id];
    const last = ls.get('checked', null);
    if (Array.isArray(last)) { const L = last.filter((id) => allowed.has(id)); if (L.length) return L; }
    const mapped = R0.filter((r) => r.emp);
    return (mapped.length ? mapped : R0).map((r) => r.id);
  }
  async function reload(full) {
    if (!UI.open) return;
    const generation = bridgeGeneration;
    UI.loading = true; UI.err = ''; paint();
    try {
      const status = await PRV().status();
      if (generation !== bridgeGeneration) return;
      UI.stat = status;
      if (!UI.stat.bridge || !UI.stat.configured) { UI.loading = false; paint(); return; }
      if (full || !UI.cals.length) {
        const b = await PRV().boot();
        if (generation !== bridgeGeneration) return;
        UI.cals = b.cals;
        if (b.cfg.ok) { UI.cfg = normCfg(b.cfg.data); UI.rev = b.cfg.rev || 0; UI.cfgLocal = false; }
        else { UI.cfg = normCfg(ls.get('cfg', null)); UI.rev = 0; UI.cfgLocal = true; }   // старый скрипт Google — настройки этого ПК
        const source = b.cfg.ok ? b.cfg.data : ls.get('cfg', null);
        const ready = source && Array.isArray(source.shifts) && source.shifts.length === 2 && source.dur != null;
        Object.assign(UI.cfg, legacyDefaults(ready ? {...source, sun:UI.cfg.sun, dur:+source.dur} : null));
        if (UI.applyStartup || !UI.checked.size) { UI.checked = new Set(defaultChecked(UI.ctx)); UI.applyStartup = false; }
      }
      await loadWeek(true);
    } catch (e) {
      if (generation === bridgeGeneration) UI.err = String((e && e.message) || e);
    }
    if (generation === bridgeGeneration) { UI.loading = false; paint(); }
  }
  const ids = () => [...UI.checked].filter((id) => UI.cals.some((c) => c.id === id));
  function fromCache() {
    const w = UI.week.getTime(), out = {};
    ids().forEach((id) => { const c = CACHE[id] && CACHE[id][w]; if (c) out[id] = c.ev; });
    UI.events = out;
  }
  async function fetchWeek(L, week, strict=false) {
    if (!L.length) return;
    const generation = bridgeGeneration;
    const r = await PRV().list(L, week, addDays(week, 7), strict);
    if (generation !== bridgeGeneration) return;
    const t = Date.now(), w = week.getTime();
    L.forEach((id) => { (CACHE[id] = CACHE[id] || {})[w] = { t, ev: r[id] || [] }; });
  }
  // Перед повторной загрузкой сохраняем на экране последнее успешно полученное расписание.
  async function loadWeek(force) {
    const week = UI.week, w = week.getTime(), L = ids(), now = Date.now();
    const generation = bridgeGeneration;
    const current = () => generation === bridgeGeneration && UI.week.getTime() === w;
    const miss = L.filter((id) => !(CACHE[id] && CACHE[id][w]));
    const stale = L.filter((id) => CACHE[id] && CACHE[id][w] && now - CACHE[id][w].t > FRESH);
    fromCache();
    if (miss.length || force) {
      UI.loading = true; BUSY++; paint();
      try {
        await fetchWeek(force ? L : miss, week, !!UI.card?.assistant);
        if (current()) UI.err = '';
      } catch (e) {
        if (current()) UI.err = String((e && e.message) || e);
      } finally {
        BUSY--;
      }
      if (generation === bridgeGeneration) UI.loading = BUSY > 0;
    } else if (stale.length) {
      fetchWeek(stale, week).then(() => {
        if (!current()) return;
        UI.err = ''; fromCache(); paint(); prefetch();
      }).catch(e => {
        if (current()) { UI.err = String((e && e.message) || e); paint(); }
      });
      return;
    }
    if (current()) {
      fromCache();
      if (!UI.err) prefetch();
    }
  }
  const prefetching = new Set();
  function prefetch() {
    const week = UI.week, w = week.getTime(), generation = bridgeGeneration;
    const key = generation + ':' + w;
    if (prefetching.has(key)) return;
    prefetching.add(key);
    setTimeout(async () => {
      try {
        for (const offset of [7, -7]) {
          if (!UI.open || UI.err || BUSY || generation !== bridgeGeneration || UI.week.getTime() !== w) return;
          const adjacent = addDays(week, offset);
          const need = ids().filter(id => !CACHE[id]?.[adjacent.getTime()]);
          await fetchWeek(need, adjacent);
        }
      } catch {
        // Не запускаем следующую фоновую загрузку после ошибки.
      } finally {
        prefetching.delete(key);
      }
    }, 400);
  }
  function putEvent(ev, replaceId) {   // своя новая / перенесённая запись — сразу в кэш и на экран
    Object.keys(CACHE[ev.cal] || {}).forEach((w) => { const c = CACHE[ev.cal][w]; c.ev = c.ev.filter((x) => x.id !== (replaceId || ev.id)); });
    const w = monday(ev.s).getTime(); const c = (CACHE[ev.cal] = CACHE[ev.cal] || {})[w]; if (c) c.ev.push(ev);
    fromCache();
  }
  // занятость сканера: записи «сканирование» во всех календарях клиники за день
  async function loadScan(day) {
    const k = at(day, 0).getTime(), c = UI.scan[k];
    if (c && (c.busy || Date.now() - c.t < FRESH)) return;
    UI.scan[k] = { busy: true, t: 0, ev: c ? c.ev : [] };
    try {
      const L = resources().map((r) => r.id), r = await PRV().list(L, at(day, 0), addDays(at(day, 0), 1), !!UI.card?.assistant);
      UI.scan[k] = { t: Date.now(), ev: [].concat(...Object.values(r)).filter((x) => !x.allDay && SCAN_RE.test(x.title)) };
    } catch (e) { UI.scan[k] = { t: 0, ev: [] }; }
    paint();
  }

  /* =====================================================================
   *  5. ОКНО
   * ===================================================================== */
  const CSS = `
  :host{all:initial} *{box-sizing:border-box;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
  .ov{position:fixed;inset:0;z-index:2147483004;background:rgba(15,23,42,.5);display:flex;align-items:stretch;justify-content:center;padding:28px 40px}
  .sh{--bg:#fff;--bg2:#f8fafc;--bg3:#f1f5f9;--ln:#e5e7eb;--ln2:#f3f4f6;--bd:#e2e8f0;--tx:#0f172a;--tx2:#475569;--tx3:#64748b;--tx4:#94a3b8;--in:#fff;--inb:#cbd5e1;
    --off1:rgba(100,116,139,.10);--off2:rgba(100,116,139,.06);--evb:rgba(255,255,255,.9);--acc:#4f46e5;--accbg:#eef2ff;--acctx:#3730a3;--hov:#f1f5f9;
    --wbad:#fee2e2;--wbadt:#991b1b;--wwarn:#fef3c7;--wwarnt:#92400e;--wok:#dcfce7;--wokt:#166534;--winf:#eef2ff;--winft:#3730a3;
    width:min(1380px,100%);background:var(--bg);color:var(--tx);border-radius:18px;overflow:hidden;display:flex;flex-direction:column;font-size:13px;box-shadow:0 24px 64px rgba(15,23,42,.35)}
  .sh.dk{--bg:#202328;--bg2:#272b31;--bg3:#30353c;--ln:#3a4048;--ln2:#2b3036;--bd:#3a4048;--tx:#e6e8eb;--tx2:#c2c7ce;--tx3:#9aa1ab;--tx4:#7d848e;--in:#2a2e34;--inb:#4a515a;
    --off1:rgba(0,0,0,.22);--off2:rgba(0,0,0,.14);--evb:rgba(32,35,40,.85);--acc:#8b93f8;--accbg:#34375a;--acctx:#c7d2fe;--hov:#2c3137;
    --wbad:#4a1f22;--wbadt:#fecaca;--wwarn:#463a14;--wwarnt:#fde68a;--wok:#173622;--wokt:#bbf7d0;--winf:#2d3158;--winft:#c7d2fe}
  .hd{height:54px;flex:none;display:flex;align-items:center;gap:10px;padding:0 14px;border-bottom:1px solid var(--bd);background:var(--bg)}
  .hd .lg{font-size:22px} .hd h1{margin:0 8px 0 0;font-size:17px;font-weight:700;white-space:nowrap;color:var(--tx)} .hd h1 small{font-weight:500;color:var(--tx4);font-size:11px;margin-left:6px}
  .hd h1>.sqnsmz-server-status{display:table;margin-top:1px}
  .hb{border:1px solid var(--inb);background:var(--bg);color:var(--tx2);border-radius:9px;height:34px;padding:0 13px;font-size:13px;font-weight:600;cursor:pointer}
  .hb:hover{background:var(--hov)} .hi{width:34px;padding:0;font-size:17px;border-color:transparent}
  .wk{font-size:17px;font-weight:600;color:var(--tx);white-space:nowrap} .sp{flex:1}
  .ld{font-size:12px;color:var(--tx3)} .ld.err{color:#ef4444;font-weight:600}
  .bd{flex:1;display:flex;min-height:0}
  .sb{width:236px;flex:none;border-right:1px solid var(--bd);padding:12px 10px;overflow:auto;background:var(--bg)}
  .pt{border:1px solid var(--bd);border-radius:12px;padding:9px 10px;margin-bottom:14px;background:var(--bg2)}
  .pt b{display:block;font-size:13.5px} .pt span{font-size:11.5px;color:var(--tx3)}
  .sbh{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--tx3);font-weight:700;margin:6px 6px 6px;display:flex;align-items:center}
  .sbh .sp{flex:1} .sbh button{border:0;background:none;color:var(--acc);font-size:11px;font-weight:700;cursor:pointer;text-transform:none;letter-spacing:0}
  .cr{display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:8px;cursor:pointer;user-select:none}
  .cr:hover{background:var(--hov)} .cr .cb{width:17px;height:17px;border-radius:4px;border:2px solid var(--c);flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:900}
  .cr.on .cb{background:var(--c)} .cr .cn{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
  .cr .co{border:0;background:none;color:var(--tx4);font-size:11px;cursor:pointer;padding:2px 4px;border-radius:6px;display:none} .cr:hover .co{display:block} .cr .co:hover{background:var(--bg3);color:var(--tx)}
  .cr .ro{font-size:10.5px;color:var(--tx4)}
  .cr .cb{cursor:pointer} .cr .cb:hover{box-shadow:0 0 0 3px var(--hov)}
  .cr.tgt{background:var(--accbg);box-shadow:inset 3px 0 0 var(--c)} .cr.tgt .cn{font-weight:700;color:var(--acctx)} .cr .tm2{font-size:10px;font-weight:700;color:var(--acc);text-transform:uppercase;letter-spacing:.04em}
  .cr.tgt:hover .tm2{display:none}
  .allv{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:var(--tx2);padding:4px 6px 6px;cursor:pointer} .allv input{width:15px;height:15px;accent-color:var(--acc)}
  .cdh .cxs{border:0;background:transparent;color:var(--tx3);width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:14px} .cdh .cxs:hover,.cdh .cxs.on{background:var(--bg3);color:var(--tx)}
  .cpm.cpr{left:auto;right:10px;top:44px;width:240px;max-height:300px;overflow:auto} .cpm .cph{font-size:11px;color:var(--tx3);padding:4px 7px;font-weight:700}
  .sh.dk input,.sh.dk select{color-scheme:dark} .ifo.ed{width:400px} .ifo .fr{grid-template-columns:84px 1fr} .tr3{display:flex;gap:6px;align-items:center} .tr3 input{min-width:0}
  .sep{height:1px;background:var(--bd);margin:8px 4px}
  .sbf{margin-top:14px} .sbf button{width:100%;text-align:left;border:0;background:none;color:var(--tx2);font-size:12.5px;font-weight:600;padding:6px;border-radius:8px;cursor:pointer} .sbf button:hover{background:var(--hov)}
  .sbf label{display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:var(--tx2);padding:6px;cursor:pointer} .sbf input{width:15px;height:15px;accent-color:var(--acc)}
  .mn{flex:1;min-width:0;display:flex;flex-direction:column;position:relative;background:var(--bg)}
  .gh{flex:none;display:flex;border-bottom:1px solid var(--bd)}
  .gut{width:56px;flex:none}
  .dh{flex:1;min-width:0;text-align:center;padding:6px 2px 4px;border-left:1px solid var(--ln2)}
  .dh-top{display:flex;flex-direction:column;align-items:center}
  .dh .w{font-size:11px;font-weight:700;color:var(--tx3);text-transform:uppercase} .dh .n{font-size:22px;font-weight:500;color:var(--tx);line-height:1.2}
  .dh.today .w{color:var(--acc)} .dh.today .n{display:inline-block;background:var(--acc);color:#fff;border-radius:50%;width:38px;height:38px;line-height:38px}
  .dh .sx{font-size:10.5px;color:var(--tx4);margin-top:1px;min-height:13px}
  .ad{display:flex;flex-direction:column;gap:2px;margin-top:3px}
  .ad div{font-size:11px;border-radius:5px;padding:1px 5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}
  .gb{flex:1;overflow:auto;position:relative}
  .gt{position:relative;display:flex}
  .tl{width:56px;flex:none;position:relative}
  .tl span{position:absolute;right:8px;transform:translateY(-50%);font-size:11px;color:var(--tx3)}
  .tl .now-tl{display:none}
  .cols{flex:1;display:flex;position:relative}
  .hz{position:absolute;left:0;right:0;pointer-events:none;z-index:0}
  .hl{position:absolute;left:0;right:0;border-top:1px solid var(--ln);pointer-events:none;z-index:1} .hl.h{border-top:1px dashed var(--ln2)}
  .dc{flex:1;min-width:0;position:relative;border-left:1px solid var(--ln);cursor:cell;z-index:2}
  .off{position:absolute;left:2px;right:2px;border-radius:4px;background:repeating-linear-gradient(135deg,var(--off1) 0 5px,transparent 5px 10px),var(--off2);pointer-events:none;z-index:1}
  .sh[data-nonworking="pale"] .off{opacity:.4}
  .sh[data-nonworking="off"] .off{display:none}
  .ev{position:absolute;border-radius:6px;padding:2px 5px;font-size:11.5px;line-height:1.25;color:#fff;background:var(--event-color,var(--acc));overflow:hidden;cursor:pointer;border:1px solid var(--evb);box-sizing:border-box;user-select:none;z-index:3}
  .ev b{font-weight:600} .ev .t{opacity:.9;font-size:10.5px}
  .ev-in{display:flex;flex-direction:column;gap:1px;height:100%;min-width:0}
  .ev-top{display:flex;align-items:center;gap:3px;min-width:0;white-space:nowrap;overflow:hidden}
  .ev-dot,.ev-dot-c,.ev-sq{display:none;flex:none}
  .ev-cap{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ev-meta{margin-left:auto;flex:none;white-space:nowrap}
  .ev-name-row{display:flex;align-items:center;gap:4px;min-width:0}
  .ev-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;line-height:1.15}
  .ev-proc{display:flex;align-items:center;gap:4px;min-width:0;max-width:100%;overflow:hidden;white-space:nowrap}
  .ev-proc-t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ev.dim{opacity:.38} .ev.ours{box-shadow:inset 3px 0 0 rgba(255,255,255,.75);cursor:grab}
  .ev.ours::after{content:"";position:absolute;left:0;right:0;bottom:0;height:6px;cursor:ns-resize}
  .ev:hover{z-index:5;box-shadow:0 4px 12px rgba(15,23,42,.35)} .ev.flash{outline:3px solid var(--tx);z-index:6} .ev.drag{z-index:9;opacity:.9;box-shadow:0 8px 22px rgba(15,23,42,.45);cursor:grabbing}
  .sel{position:absolute;border-radius:7px;color:#fff;padding:3px 6px;font-size:12px;font-weight:600;z-index:8;box-shadow:0 6px 18px rgba(15,23,42,.35);cursor:move;opacity:.96;overflow:hidden}
  .sel.warn{outline:3px solid #f59e0b;outline-offset:-1px} .sel.bad{background:repeating-linear-gradient(135deg,#dc2626 0 8px,#ef4444 8px 16px)!important}
  .sel .rz{position:absolute;left:0;right:0;bottom:0;height:8px;cursor:ns-resize}
  .now{position:absolute;left:0;right:0;border-top:2px solid #ef4444;z-index:7;pointer-events:none} .now::before{content:"";position:absolute;left:-6px;top:-6px;width:10px;height:10px;border-radius:50%;background:#ef4444}
  .cd,.ifo{position:absolute;z-index:20;background:var(--bg);color:var(--tx);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.4);border:1px solid var(--bd);padding:12px 14px}
  .cd{width:450px;max-height:calc(100% - 16px);overflow:auto} .ifo{width:340px}
  .cdh{display:flex;align-items:center;gap:8px;margin-bottom:8px} .cdh .dt{width:12px;height:12px;border-radius:3px;flex:none} .cdh b{flex:1;font-size:15px}
  .cx{border:0;background:var(--bg3);color:var(--tx2);width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:16px}
  .fr{display:grid;grid-template-columns:92px 1fr;gap:8px;align-items:center;margin:7px 0}
  .fr>label{font-size:12px;color:var(--tx3);font-weight:600}
  input[type=text],input[type=tel],input[type=time],input[type=date],select,textarea{width:100%;border:1px solid var(--inb);border-radius:9px;padding:7px 9px;font-size:13px;background:var(--in);color:var(--tx);outline:none}
  input:focus,select:focus,textarea:focus{border-color:var(--acc);box-shadow:0 0 0 3px rgba(99,102,241,.18)}
  .du{display:flex;gap:4px;flex-wrap:wrap} .du button,.spc button{border:1px solid var(--inb);background:var(--in);border-radius:8px;padding:4px 9px;font-size:12px;font-weight:600;cursor:pointer;color:var(--tx2)}
  .du button.on{background:var(--accbg);border-color:var(--acc);color:var(--acctx)}
  .spc{display:flex;gap:4px;flex-wrap:wrap} .spc button{display:inline-flex;align-items:center;gap:6px} .spc i{width:10px;height:10px;border-radius:50%;display:inline-block}
  .spc button.on{border-color:var(--c);box-shadow:inset 0 0 0 1px var(--c);color:var(--tx)}
  .tm{font-size:13.5px;font-weight:600}
  .ck{display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--tx2);cursor:pointer;margin:6px 0} .ck input{width:16px;height:16px;accent-color:var(--acc)}
  .cks{display:flex;gap:14px;flex-wrap:wrap}
  .wn{border-radius:9px;padding:7px 9px;font-size:12.5px;margin:6px 0;line-height:1.4} .wn.bad{background:var(--wbad);color:var(--wbadt)} .wn.warn{background:var(--wwarn);color:var(--wwarnt)} .wn.ok{background:var(--wok);color:var(--wokt)} .wn.inf{background:var(--winf);color:var(--winft)}
  .bt{display:flex;gap:8px;margin-top:12px;align-items:center}
  .b{border:0;border-radius:10px;padding:9px 14px;font-size:13px;font-weight:700;cursor:pointer}
  .bp{flex:1;background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff} .bp:disabled{background:var(--bg3);color:var(--tx4);cursor:not-allowed}
  .bs{background:var(--bg3);color:var(--tx2)} .bs:hover{filter:brightness(.97)}
  .lk{border:0;background:none;color:var(--acc);font-weight:600;font-size:12.5px;cursor:pointer;padding:2px 0}
  .cp{border:1px solid var(--bd);border-radius:12px;padding:8px;margin-top:6px;background:var(--bg2)}
  .ctb{display:flex;gap:3px;flex-wrap:wrap;margin-bottom:7px} .ctb button{border:0;background:transparent;border-radius:8px;padding:5px 9px;font-size:12px;font-weight:700;color:var(--tx2);cursor:pointer} .ctb button.on{background:var(--bg);color:var(--acctx);box-shadow:0 1px 3px rgba(15,23,42,.2)}
  .phs{display:flex;flex-wrap:wrap;gap:5px}
  .ph{border:1px solid var(--inb);background:var(--in);border-radius:16px;padding:4px 10px;font-size:12.5px;cursor:pointer;color:var(--tx)} .ph:hover{border-color:var(--acc);background:var(--accbg)}
  .ph.t::after{content:" 🦷";font-size:10px} .ph.j::after{content:" ⇅";font-size:10px;color:var(--tx3)} .ph.on{background:var(--accbg);border-color:var(--acc)}
  .pk{margin-top:8px;padding:8px;background:var(--bg);border:1px solid var(--acc);border-radius:10px}
  .pk .pkh{font-size:12.5px;font-weight:700;margin-bottom:6px;display:flex;gap:6px;align-items:center} .pk .pkh span{flex:1;min-width:0}
  .jw{display:flex} .hf{flex:1;display:grid;grid-template-columns:repeat(8,1fr);gap:2px} .md2{width:2px;background:var(--inb);margin:0 4px} .oc{height:2px;background:var(--inb);margin:3px 0}
  .tb{height:26px;min-width:0;border:1px solid var(--bd);border-radius:6px;background:var(--in);font-size:11.5px;font-weight:700;color:var(--tx3);cursor:pointer;padding:0}
  .tb:hover{border-color:var(--acc)} .tb.on{background:var(--acc);border-color:var(--acc);color:#fff}
  .jb{display:flex;gap:6px} .jb button{flex:1}
  .parts{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px} .parts span{background:var(--accbg);color:var(--acctx);border-radius:12px;padding:2px 4px 2px 9px;font-size:12px;font-weight:600;display:inline-flex;align-items:center;gap:3px}
  .parts button{border:0;background:none;color:var(--acc);cursor:pointer;font-size:13px;padding:0 3px}
  .pl{display:flex;flex-direction:column;gap:4px} .pl button{text-align:left;border:1px solid var(--bd);background:var(--in);border-radius:9px;padding:6px 9px;font-size:12px;cursor:pointer;color:var(--tx)} .pl button:hover{border-color:var(--acc)} .pl i{font-style:normal;color:var(--tx3);font-size:11px;display:block}
  .em{padding:40px;text-align:center;color:var(--tx2);font-size:14px;line-height:1.6} .em b{display:block;font-size:16px;color:var(--tx);margin-bottom:6px} .em a{color:var(--acc)}
  .st{flex:1;overflow:auto;padding:18px 22px;background:var(--bg2)}
  .sc{background:var(--bg);border:1px solid var(--bd);border-radius:14px;padding:14px;margin-bottom:14px} .sc h2{margin:0 0 10px;font-size:14px}
  .stb{width:100%;border-collapse:collapse;font-size:12.5px} .stb th{text-align:left;font-size:11px;color:var(--tx3);font-weight:700;padding:4px 6px;border-bottom:1px solid var(--bd);white-space:nowrap}
  .stb td{padding:5px 6px;border-bottom:1px solid var(--ln2);vertical-align:middle} .stb tr.hid td{opacity:.45} .stb tr.hid td:first-child,.stb tr.hid td:nth-child(2),.stb tr.hid td:nth-child(3){opacity:1}
  .stb tr.sub td{border-bottom:1px solid var(--ln2);padding-top:0}
  .stb select{padding:4px 5px;font-size:12px;border-radius:7px} .stb .dsel{width:54px;padding:4px 2px} .stb .csel{width:128px}
  .sw{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:middle;margin-right:6px}
  .sx2{display:flex;gap:3px} .sx2 button{border:1px solid var(--inb);background:var(--in);color:var(--tx3);border-radius:7px;padding:3px 6px;font-size:11.5px;font-weight:700;cursor:pointer} .sx2 button.on{background:var(--accbg);border-color:var(--acc);color:var(--acctx)}
  .scl{display:flex;gap:12px;flex-wrap:wrap;align-items:center;font-size:12px;color:var(--tx2);padding-left:24px} .scl label{display:inline-flex;align-items:center;gap:6px}
  .sg{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}
  .sg label{font-size:12px;font-weight:700;color:var(--tx2);display:block;margin-bottom:4px}
  .sg textarea{min-height:120px;font-size:12.5px;line-height:1.45}
  .row2{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0} .row2 input[type=time]{width:110px}
  .ifo b{display:block;font-size:14px;margin:2px 0 4px;word-break:break-word} .ifo .m{font-size:12.5px;color:var(--tx2);margin:2px 0}
  .ifo .bt{flex-wrap:wrap} .ifo .b{padding:8px 11px;font-size:12.5px} .bdel{background:transparent;color:#ef4444} .bdel:hover{background:var(--wbad)} .bred{background:#dc2626;color:#fff}
  .pq{position:relative;margin-bottom:8px} .pq input{padding:7px 9px 7px 28px} .pq .pqi{position:absolute;left:9px;top:8px;font-size:13px;opacity:.6}
  .pqr{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:30;background:var(--bg);border:1px solid var(--bd);border-radius:10px;box-shadow:0 12px 30px rgba(0,0,0,.25);max-height:360px;overflow:auto;padding:4px}
  .pqr button{display:block;width:100%;text-align:left;border:0;background:none;color:var(--tx);border-radius:7px;padding:6px 8px;cursor:pointer;font-size:12.5px} .pqr button:hover{background:var(--hov)}
  .pqr i{font-style:normal;color:var(--tx3);font-size:11.5px;display:block} .pqr .pm{padding:8px;color:var(--tx3);font-size:12px}
  .pt{position:relative} .pt .px{position:absolute;right:6px;top:6px;border:0;background:none;color:var(--tx4);cursor:pointer;font-size:15px;border-radius:6px;width:22px;height:22px} .pt .px:hover{background:var(--bg3);color:var(--tx)}
  .cpk{position:relative;display:inline-block} .cpb{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--inb);background:var(--in);color:var(--tx);border-radius:8px;padding:4px 8px;font-size:12px;cursor:pointer;min-width:128px}
  .cpb i,.cpm i{width:13px;height:13px;border-radius:3px;display:inline-block;flex:none;border:1px solid rgba(0,0,0,.12)} .cpb .cv{margin-left:auto;color:var(--tx4);font-size:10px}
  .cpm{position:absolute;left:0;top:calc(100% + 3px);z-index:40;background:var(--bg);border:1px solid var(--bd);border-radius:10px;box-shadow:0 12px 30px rgba(0,0,0,.25);padding:4px;width:170px}
  .cpm button{display:flex;align-items:center;gap:8px;width:100%;border:0;background:none;color:var(--tx);padding:5px 7px;border-radius:6px;font-size:12.5px;cursor:pointer;text-align:left} .cpm button:hover,.cpm button.on{background:var(--hov)}
  .tst{position:fixed;left:50%;bottom:34px;transform:translateX(-50%) translateY(16px);opacity:0;z-index:2147483006;padding:10px 16px;border-radius:12px;font-size:13.5px;font-weight:600;box-shadow:0 10px 30px rgba(15,23,42,.3);transition:all .2s;pointer-events:none;background:#dcfce7;color:#166534}
  .tst.show{opacity:1;transform:translateX(-50%)} .tst.warn{background:#fef3c7;color:#92400e} .tst.bad{background:#fee2e2;color:#991b1b}

  /* ===== СКИН 2: МЕДКАРТА (МИС) — мягкая полупрозрачная заливка + круглая дата как в Google ===== */
  .sh[data-calendar-skin="medcard"]{
    --bg:#fcfdfe;--bg2:#f4f7fb;--bg3:#e8eef6;--ln:#e4ebf3;--ln2:#eff3f8;--bd:#d5deea;
    --acc:#0f766e;--accbg:#e6f6f4;--acctx:#115e59;--wknd:#f7f4ee;--now:#e11d48;
    --off1:rgba(100,116,139,.24);--off2:#f1f5f9;--card-sh:0 1px 2px rgba(15,23,42,.06);
  }
  .sh.dk[data-calendar-skin="medcard"]{
    --bg:#151b23;--bg2:#1b232e;--bg3:#232d3b;--ln:#263040;--ln2:#1f2835;--bd:#2e3a4c;
    --tx:#eef2f7;--tx2:#c6d0de;--tx3:#96a3b5;--tx4:#6f7e93;
    --acc:#2dd4bf;--accbg:#133836;--acctx:#99f6e4;--wknd:#201e24;--now:#fb7185;
    --off1:rgba(148,163,184,.16);--off2:#10151c;--card-sh:0 2px 6px rgba(0,0,0,.28);
  }
  .sh[data-calendar-skin="medcard"] .sb{background:var(--bg2)}
  .sh[data-calendar-skin="medcard"] .gh{background:var(--bg);border-bottom:1px solid var(--bd)}
  .sh[data-calendar-skin="medcard"] .dh{align-items:center;text-align:center;border-left:1px solid var(--ln);padding:7px 4px 6px}
  .sh[data-calendar-skin="medcard"] .dh-top{flex-direction:column;align-items:center;gap:1px}
  .sh[data-calendar-skin="medcard"] .dh .n{font-size:20px;font-weight:600;color:var(--tx);line-height:1.15}
  .sh[data-calendar-skin="medcard"] .dh.today .w{color:var(--acc)}
  .sh[data-calendar-skin="medcard"] .dh.today .n{display:inline-flex;align-items:center;justify-content:center;background:var(--acc);color:#fff;border-radius:50%;width:34px;height:34px;line-height:34px;box-shadow:0 2px 10px color-mix(in srgb,var(--acc) 35%,transparent)}
  .sh.dk[data-calendar-skin="medcard"] .dh.today .n{color:#0b1c1a}
  .sh[data-calendar-skin="medcard"] .dh .sx{display:inline-block;font-size:9.5px;font-weight:600;padding:1px 6px;border-radius:999px;background:var(--bg3);color:var(--tx2);min-height:0;margin-top:2px}
  .sh[data-calendar-skin="medcard"] .dh .sx:empty{display:none}
  .sh[data-calendar-skin="medcard"] .dh.wknd{background:var(--wknd)}
  .sh[data-calendar-skin="medcard"] .dh.wknd .w{color:#b45309}
  .sh.dk[data-calendar-skin="medcard"] .dh.wknd .w{color:#fbbf24}
  .sh[data-calendar-skin="medcard"] .dh.wknd .sx{background:rgba(217,119,6,.14);color:#92400e}
  .sh.dk[data-calendar-skin="medcard"] .dh.wknd .sx{background:rgba(245,158,11,.18);color:#fcd34d}
  .sh[data-calendar-skin="medcard"] .dc.wknd{background:color-mix(in srgb,var(--wknd) 55%,var(--bg))}
  .sh[data-calendar-skin="medcard"] .hz.odd{background:color-mix(in srgb,var(--bg2) 65%,transparent)}
  .sh[data-calendar-skin="medcard"] .hl{border-top-color:var(--ln)}
  .sh[data-calendar-skin="medcard"] .hl.h{border-top:1px dotted var(--ln)}
  .sh[data-calendar-skin="medcard"] .tl{background:var(--bg)}
  .sh[data-calendar-skin="medcard"] .tl span{background:var(--bg);padding:0 3px;border-radius:4px;font-weight:600;color:var(--tx3)}
  .sh[data-calendar-skin="medcard"] .off{left:0;right:0;border-radius:0;background-color:var(--off2);background-image:radial-gradient(var(--off1) 1.15px,transparent 1.15px);background-size:8px 8px}
  .sh[data-calendar-skin="medcard"] .ev{background:color-mix(in srgb,var(--event-color,var(--acc)) 11%,var(--bg));color:var(--tx);border:1px solid color-mix(in srgb,var(--event-color,var(--acc)) 28%,var(--bd));border-left:4px solid var(--event-color,var(--acc));border-radius:7px;padding:3px 5px 3px 6px;box-shadow:var(--card-sh)}
  .sh.dk[data-calendar-skin="medcard"] .ev{background:color-mix(in srgb,var(--event-color,var(--acc)) 18%,var(--bg2));border-color:color-mix(in srgb,var(--event-color,var(--acc)) 38%,var(--bd));border-left:4px solid var(--event-color,var(--acc));color:#f1f5f9}
  .sh[data-calendar-skin="medcard"] .ev.ours{box-shadow:var(--card-sh)}
  .sh[data-calendar-skin="medcard"] .ev.ours:hover::after{background:color-mix(in srgb,var(--event-color,var(--acc)) 45%,transparent)}
  .sh[data-calendar-skin="medcard"] .ev .t{opacity:1}
  .sh[data-calendar-skin="medcard"] .ev-top{font-size:9.5px;font-weight:700;color:color-mix(in srgb,var(--event-color,var(--acc)) 82%,var(--tx));font-variant-numeric:tabular-nums}
  .sh.dk[data-calendar-skin="medcard"] .ev-top{color:color-mix(in srgb,var(--event-color,var(--acc)) 65%,#fff)}
  .sh[data-calendar-skin="medcard"] .ev-meta{font-size:9.5px;opacity:.85}
  .sh[data-calendar-skin="medcard"] .ev-name{font-size:11.5px;color:var(--tx)}
  .sh[data-calendar-skin="medcard"] .ev-proc{display:inline-flex;align-self:flex-start;font-size:9.5px;font-weight:600;padding:1px 5px;border-radius:5px;background:color-mix(in srgb,var(--event-color,var(--acc)) 16%,transparent);color:color-mix(in srgb,var(--event-color,var(--acc)) 85%,var(--tx));margin-top:1px}
  .sh.dk[data-calendar-skin="medcard"] .ev-proc{background:color-mix(in srgb,var(--event-color,var(--acc)) 26%,transparent);color:#f8fafc}
  .sh[data-calendar-skin="medcard"] .ev.compact .ev-top{display:none}
  .sh[data-calendar-skin="medcard"] .now{border-top:2px solid var(--now)}
  .sh[data-calendar-skin="medcard"] .now::before{display:none}
  .sh[data-calendar-skin="medcard"] .tl .now-tl{display:block;right:3px;z-index:8;background:var(--now);color:#fff;font-size:9.5px;font-weight:700;padding:1px 5px;border-radius:999px;font-variant-numeric:tabular-nums;line-height:1.35;box-shadow:0 2px 6px rgba(225,29,72,.35)}

  /* ===== СКИН 3: ЖУРНАЛ ПРИЁМА (БЛАНК) — тёплая бумага + «талоны» с полосой сверху ===== */
  .sh[data-calendar-skin="journal"]{
    --bg:#faf8f4;--bg2:#f3efe7;--bg3:#e8e1d5;--ln:#ddd5c7;--ln2:#e9e2d5;--bd:#cfc5b4;
    --tx:#23201b;--tx2:#4b453c;--tx3:#756c5e;--tx4:#9a9080;--in:#fffdf9;--inb:#cfc5b4;
    --acc:#9f1239;--accbg:#f9eaee;--acctx:#881337;--wknd:#f0e8da;--now:#b91c1c;
    --off1:rgba(117,108,94,.16);--off2:#efeae0;--paper:#fffdf9;
  }
  .sh.dk[data-calendar-skin="journal"]{
    --bg:#181a1d;--bg2:#202226;--bg3:#2a2c31;--ln:#35373d;--ln2:#282a30;--bd:#3e4047;
    --tx:#f1ede4;--tx2:#cbc4b6;--tx3:#9b9384;--tx4:#777063;--in:#23252a;--inb:#45474e;
    --acc:#fb7185;--accbg:#3a1f27;--acctx:#fecdd3;--wknd:#25221d;--now:#f87171;
    --off1:rgba(203,196,182,.11);--off2:#141619;--paper:#24262b;
  }
  .sh[data-calendar-skin="journal"] .hd{background:var(--bg2);border-bottom:2px solid var(--bd)}
  .sh[data-calendar-skin="journal"] .sb{background:var(--bg2);border-right:1px solid var(--bd)}
  .sh[data-calendar-skin="journal"] .pt{border-radius:3px;background:var(--paper);border-color:var(--bd)}
  .sh[data-calendar-skin="journal"] .gh{background:var(--bg2);border-bottom:2px solid var(--bd)}
  .sh[data-calendar-skin="journal"] .dh{padding:6px;border-left:1px solid var(--bd);text-align:left}
  .sh[data-calendar-skin="journal"] .dh-top{flex-direction:row;align-items:center;justify-content:flex-start;gap:6px}
  .sh[data-calendar-skin="journal"] .dh .n{order:1;font-size:22px;font-weight:800;color:var(--tx);line-height:1}
  .sh[data-calendar-skin="journal"] .dh .w{order:2;font-size:10.5px;font-weight:800;color:var(--tx2);letter-spacing:.06em}
  .sh[data-calendar-skin="journal"] .dh.today{background:color-mix(in srgb,var(--acc) 7%,var(--paper));box-shadow:inset 0 -3px 0 var(--acc)}
  .sh[data-calendar-skin="journal"] .dh.today .n{display:inline;background:transparent;color:var(--acc);width:auto;height:auto;line-height:1;border-radius:0;box-shadow:none}
  .sh[data-calendar-skin="journal"] .dh.today .w{color:var(--acc)}
  .sh[data-calendar-skin="journal"] .dh.wknd{background:var(--wknd)}
  .sh[data-calendar-skin="journal"] .dh.wknd .n,.sh[data-calendar-skin="journal"] .dh.wknd .w{color:#9a3412}
  .sh.dk[data-calendar-skin="journal"] .dh.wknd .n,.sh.dk[data-calendar-skin="journal"] .dh.wknd .w{color:#fdba74}
  .sh[data-calendar-skin="journal"] .dh .sx{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9.5px;color:var(--tx3)}
  .sh[data-calendar-skin="journal"] .dc{border-left:1px solid var(--bd)}
  .sh[data-calendar-skin="journal"] .dc.wknd{background:color-mix(in srgb,var(--wknd) 60%,var(--bg))}
  .sh[data-calendar-skin="journal"] .tl{background:var(--bg)}
  .sh[data-calendar-skin="journal"] .tl span{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;font-weight:600;color:var(--tx3)}
  .sh[data-calendar-skin="journal"] .hl{border-top:1px solid var(--ln)}
  .sh[data-calendar-skin="journal"] .hl.h{border-top:1px dashed var(--ln2)}
  .sh[data-calendar-skin="journal"] .off{left:0;right:0;border-radius:0;background:repeating-linear-gradient(-45deg,var(--off1) 0 1px,transparent 1px 7px),var(--off2)}
  .sh[data-calendar-skin="journal"] .ev{background:var(--paper);color:var(--tx);border:1px solid var(--bd);border-top:3px solid var(--event-color,var(--acc));border-radius:3px;padding:3px 5px;box-shadow:0 1px 2px rgba(35,32,27,.08)}
  .sh[data-calendar-skin="journal"] .ev.ours{box-shadow:0 1px 2px rgba(35,32,27,.1)}
  .sh[data-calendar-skin="journal"] .ev.ours:hover::after{background:color-mix(in srgb,var(--event-color,var(--acc)) 35%,transparent)}
  .sh[data-calendar-skin="journal"] .ev .t{opacity:1}
  .sh[data-calendar-skin="journal"] .ev-top{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9.5px;font-weight:700;color:var(--tx3);line-height:1.2}
  .sh[data-calendar-skin="journal"] .ev-dot{display:inline-block;width:6px;height:6px;border-radius:1px;background:var(--event-color,var(--acc))}
  .sh[data-calendar-skin="journal"] .ev-meta{display:none}
  .sh[data-calendar-skin="journal"] .ev-name{font-size:11.5px;color:var(--tx)}
  .sh[data-calendar-skin="journal"] .ev-proc{margin-top:2px;padding-top:2px;border-top:1px dotted var(--bd);font-size:10px;color:var(--tx2)}
  .sh[data-calendar-skin="journal"] .ev.compact .ev-top{display:none}
  .sh[data-calendar-skin="journal"] .now{border-top:2px dashed var(--now)}
  .sh[data-calendar-skin="journal"] .now::before{border-radius:2px;width:7px;height:7px;top:-4px;left:-3px;background:var(--now)}

  /* ===== СКИН 4: КОНТУР (МОНИТОР) — ноль заливки, цветной контур + приборная шкала ===== */
  .sh[data-calendar-skin="contour"]{
    --bg:#ffffff;--bg2:#f8fafc;--bg3:#f1f5f9;--ln:#e2e8f0;--ln2:#e2e8f0;--bd:#cbd5e1;
    --tx:#090d16;--tx2:#1e293b;--tx3:#475569;--tx4:#94a3b8;--in:#ffffff;--inb:#cbd5e1;
    --acc:#0f172a;--accbg:#f1f5f9;--acctx:#0f172a;--wknd:#f1f5f9;--now:#e11d48;
    --off1:rgba(71,85,105,.14);--off2:#f8fafc;--card-bg:#ffffff;
  }
  .sh.dk[data-calendar-skin="contour"]{
    --bg:#090d14;--bg2:#111827;--bg3:#1e293b;--ln:#1f2937;--ln2:#1e293b;--bd:#334155;
    --tx:#e2e8f0;--tx2:#cbd5e1;--tx3:#94a3b8;--tx4:#64748b;--in:#0d121c;--inb:#334155;
    --acc:#22d3ee;--accbg:#0c2c38;--acctx:#67e8f9;--wknd:#0f1623;--now:#22d3ee;
    --off1:rgba(148,163,184,.12);--off2:#06090e;--card-bg:#0d121c;
  }
  .sh[data-calendar-skin="contour"] .hd{background:var(--bg2);border-bottom:1px solid var(--bd)}
  .sh[data-calendar-skin="contour"] .sb{background:var(--bg2);border-right:1px solid var(--bd)}
  .sh[data-calendar-skin="contour"] .pt{background:var(--card-bg);border:1.5px solid var(--bd);border-radius:9px}
  .sh[data-calendar-skin="contour"] .gh{background:var(--bg2);border-bottom:1px solid var(--bd)}
  .sh[data-calendar-skin="contour"] .gut{border-right:1px solid var(--bd)}
  .sh[data-calendar-skin="contour"] .dh{padding:6px 4px;border-left:1px solid var(--ln);text-align:center}
  .sh[data-calendar-skin="contour"] .dh-top{display:inline-flex;flex-direction:row;align-items:center;justify-content:center;gap:5px;padding:3px 9px;border-radius:999px;border:1.5px solid var(--bd);background:var(--card-bg)}
  .sh[data-calendar-skin="contour"] .dh .w{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;font-weight:700;color:var(--tx3)}
  .sh[data-calendar-skin="contour"] .dh .n{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;font-weight:800;color:var(--tx);line-height:1.1;width:auto;height:auto;background:transparent;border-radius:0;box-shadow:none;display:inline}
  .sh[data-calendar-skin="contour"] .dh.today .dh-top{background:var(--acc);border-color:var(--acc)}
  .sh[data-calendar-skin="contour"] .dh.today .w,.sh[data-calendar-skin="contour"] .dh.today .n{color:#fff}
  .sh.dk[data-calendar-skin="contour"] .dh.today .w,.sh.dk[data-calendar-skin="contour"] .dh.today .n{color:#090d14}
  .sh[data-calendar-skin="contour"] .dh.wknd{background:var(--wknd)}
  .sh[data-calendar-skin="contour"] .dh.wknd .dh-top{border-style:dashed;border-color:#d97706;background:transparent}
  .sh.dk[data-calendar-skin="contour"] .dh.wknd .dh-top{border-color:#f59e0b}
  .sh[data-calendar-skin="contour"] .dh.wknd .w,.sh[data-calendar-skin="contour"] .dh.wknd .n{color:#b45309}
  .sh.dk[data-calendar-skin="contour"] .dh.wknd .w,.sh.dk[data-calendar-skin="contour"] .dh.wknd .n{color:#fbbf24}
  .sh[data-calendar-skin="contour"] .dh .sx{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9.5px;color:var(--tx3)}
  .sh[data-calendar-skin="contour"] .ad div{background:transparent;color:#047857;border:1px solid #059669;border-radius:999px;padding:1px 6px;font-size:9.5px}
  .sh.dk[data-calendar-skin="contour"] .ad div{color:#6ee7b7;border-color:#10b981}
  .sh[data-calendar-skin="contour"] .tl{border-right:1px solid var(--bd);background:var(--bg2)}
  .sh[data-calendar-skin="contour"] .tl span{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;font-weight:700;color:var(--tx3);right:8px}
  .sh[data-calendar-skin="contour"] .tl span:not(.now-tl)::after{content:"";position:absolute;right:-8px;top:50%;width:6px;height:1px;background:var(--bd)}
  .sh[data-calendar-skin="contour"] .hl{border-top:1px solid var(--ln)}
  .sh[data-calendar-skin="contour"] .hl.h{border-top:1px dotted color-mix(in srgb,var(--ln2) 85%,transparent)}
  .sh[data-calendar-skin="contour"] .dc{border-left:1px solid var(--ln)}
  .sh[data-calendar-skin="contour"] .dc.wknd{background:var(--wknd)}
  .sh[data-calendar-skin="contour"] .off{left:0;right:0;border-radius:0;background:repeating-linear-gradient(0deg,var(--off1) 0 1px,transparent 1px 5px),var(--off2)}
  .sh[data-calendar-skin="contour"] .ev{background:var(--card-bg);color:var(--tx);border:1.5px solid var(--event-color,var(--acc));border-radius:9px;padding:3px 5px;box-shadow:none}
  .sh.dk[data-calendar-skin="contour"] .ev{background:#0d121c;box-shadow:inset 0 0 14px color-mix(in srgb,var(--event-color,var(--acc)) 18%,transparent)}
  .sh[data-calendar-skin="contour"] .ev:hover{box-shadow:0 4px 14px color-mix(in srgb,var(--event-color,var(--acc)) 24%,transparent)}
  .sh.dk[data-calendar-skin="contour"] .ev:hover{box-shadow:inset 0 0 18px color-mix(in srgb,var(--event-color,var(--acc)) 28%,transparent),0 0 12px color-mix(in srgb,var(--event-color,var(--acc)) 25%,transparent)}
  .sh[data-calendar-skin="contour"] .ev.ours{box-shadow:none}
  .sh.dk[data-calendar-skin="contour"] .ev.ours{box-shadow:inset 0 0 14px color-mix(in srgb,var(--event-color,var(--acc)) 18%,transparent)}
  .sh[data-calendar-skin="contour"] .ev.ours:hover::after{background:var(--event-color,var(--acc));height:4px;border-radius:0 0 6px 6px}
  .sh[data-calendar-skin="contour"] .ev .t{opacity:1;font-size:9px}
  .sh[data-calendar-skin="contour"] .ev-cap{display:inline-flex;align-items:center;background:var(--event-color,var(--acc));color:#fff;border-radius:999px;padding:1px 5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9px;font-weight:700;line-height:1.25}
  .sh[data-calendar-skin="contour"] .ev-meta{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9px;font-weight:600;color:var(--tx3)}
  .sh[data-calendar-skin="contour"] .ev-name{font-size:11.5px;color:var(--tx)}
  .sh[data-calendar-skin="contour"] .ev-proc{font-size:9.5px;font-weight:500;color:var(--tx2)}
  .sh[data-calendar-skin="contour"] .ev-sq{display:inline-block;width:5px;height:5px;border-radius:1px;background:var(--event-color,var(--acc))}
  .sh[data-calendar-skin="contour"] .ev.compact .ev-top{display:none}
  .sh[data-calendar-skin="contour"] .ev.compact .ev-dot-c{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--event-color,var(--acc))}
  .sh[data-calendar-skin="contour"] .now{border-top:2px solid var(--now)}
  .sh[data-calendar-skin="contour"] .now::before{display:none}
  .sh[data-calendar-skin="contour"] .tl .now-tl{display:block;right:3px;z-index:8;background:var(--bg);color:var(--now);border:1.5px solid var(--now);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9px;font-weight:800;padding:0 4px;border-radius:5px;line-height:1.4;box-shadow:0 2px 8px color-mix(in srgb,var(--now) 22%,transparent)}
  `;

  function mount() {
    if (host && document.body.contains(host)) return;
    host = document.createElement('div'); host.id = 'sqns-medzapis-sched';
    document.body.appendChild(host);
    R = host.attachShadow({ mode: 'open' });
    globalThis.SQNSMZ_GENERAL?.track(R);
    R.innerHTML = '<style>' + CSS + (globalThis.SQNSMZ_GENERAL?.css || '') + '</style><div id="root"></div><div class="tst" id="tst"></div>';
    R.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); }, true);
    bound = false;
  }
  // AC5. Only read data before ready. The one-shot plan never calls save().
  let scheduleRevision=0, plan=null, extraSunday=null;
  const outcomes=new Map();
  function screenState() {
    const source=UI.open && UI.view==='week' ? focusCal() || (UI.checked.has(UI.target) ? UI.target : '') : '';
    return {schedule:UI.open,form:!!(UI.open&&UI.card),source:source||'',
      stamp:JSON.stringify([scheduleRevision,bridgeGeneration,UI.open,UI.view,+UI.week,ids(),source,!!UI.card,!!UI.info])};
  }
  function ensure(ok,why='changed'){if(!ok)throw Error(why);}
  function available(old){
    ensure(old && old.stamp===screenState().stamp);
    ensure(!BUSY && !DRAG && !UI.loading && !UI.card && !UI.sel && !(UI.open && (UI.info||UI.view!=='week'||UI.ps.q)),'edited');
  }
  async function resolvePatient(p) {
    const local=API.ctx()?.patient;
    if(local && String(local.id)===p.id && local.full===p.full)return {...local,id:p.id};
    const rows=await API.findPatients(p.full);
    const match=rows.find(x=>String(x.id)===p.id);
    ensure(match || (String(local?.id)===p.id && local.full===p.full),'patient');
    const full=match?([match.ln,match.fn,match.pn].filter(Boolean).join(' ')||match.full):local.full;
    ensure(full?.trim()===p.full.trim(),'patient');
    return {id:p.id,full:p.full,short:full,tel:(match||local).tel||''};
  }
  async function prepareSchedule(old,target,reqId) {
    available(old);
    plan=null;
    const booking=!!target.patient, provider=PRV();
    const day=dayOf(booking?target.begin.slice(0,10):target.day), week=monday(day);
    ensure(Number.isFinite(+day) && day.getTimezoneOffset()===-180,'timezone');
    const sources=booking?[target.source]:target.sources;
    const status=await provider.status();
    ensure(status.configured && status.mode==='server','calendar');
    const [boot,patient]=await Promise.all([provider.boot(),booking?resolvePatient(target.patient):null]);
    ensure(boot.cfg.ok,'calendar');
    const cfg=normCfg(boot.cfg.data), all=resources(boot.cals,cfg);
    ensure(sources?.length && sources.every(id=>all.some(c=>c.id===id && (!booking||c.write))),'calendar');
    const [events,scan]=await Promise.all([provider.list(sources,week,addDays(week,7),true),
      target.scanner?provider.list(all.map(c=>c.id),day,addDays(day,1),true):null]);
    let sel=null,what=target.what||'';
    const scanEvents=scan?Object.values(scan).flat().filter(x=>!x.allDay&&!x.free&&SCAN_RE.test(x.title)):[];
    if(booking){
      const cal=target.source,s=toMin(target.begin.slice(11)),e=s+target.minutes;
      const a=at(day,s),b=at(day,e);
      ensure(a>Date.now() && e>s && e<=1440 && /^ac5-[a-f0-9]{64}$/.test(reqId));
      const hit=x=>!x.allDay&&!x.free&&x.s<b&&x.e>a;
      const shifts=shiftsOf(cal,day,cfg);
      ensure(shifts && !shifts.some(([l,r])=>s>=l&&e<=r)===!!target.outside_shift &&
        events[cal].some(hit)===!!target.overlap && !scanEvents.some(hit),'slot');
      if(target.scanner&&!SCAN_RE.test(what))what=[what,'сканирование'].filter(Boolean).join(', ');
      sel={cal,day,s,e};
    }
    available(old);
    plan={old,key:JSON.stringify(target),reqId,patient,sources,week,day,sel,what,events,scanEvents,
          cfg,boot,status,until:Date.now()+45000};
    return 'ready';
  }
  function applySchedule(p){
    UI.stat=p.status; UI.cals=p.boot.cals; UI.cfg=p.cfg; UI.rev=p.boot.cfg.rev||0;
    UI.cfgLocal=false; UI.applyStartup=false; UI.err=''; UI.week=p.week;
    UI.checked=new Set(p.sources); UI.target=p.sources.length===1?p.sources[0]:null;
    UI.events=p.events; UI.scan={};
    extraSunday=p.day.getDay()===0?+p.week:null;
    for(const id of p.sources)(CACHE[id]=CACHE[id]||{})[+p.week]={t:Date.now(),ev:p.events[id]};
    if(p.sel){
      setPat(p.patient);
      UI.sel=p.sel;
      UI.card=newCard(p.sel.cal);
      Object.assign(UI.card,{reqId:p.reqId,what:p.what,manual:!!p.what,assistant:true});
      if(wantsScan(UI.card))UI.scan[+p.day]={t:Date.now(),ev:p.scanEvents};
      outcomes.set(p.reqId,{status:'open',source:p.sel.cal});
      if(outcomes.size>50)outcomes.delete(outcomes.keys().next().value);
    }
    paint();
    if(p.sel){
      const grid=R.querySelector('.gb');
      if(grid)grid.scrollTop=Math.max(0,(p.sel.s-G.a-60)*G.ph);
      placePop();
    }
  }
  function assistant(command){
    const {op,old,target,reqId}=JSON.parse(command);
    if(op==='read')return JSON.stringify(screenState());
    if(op==='outcome'){
      const result=outcomes.get(reqId);
      if(result?.status==='open' && UI.card?.reqId!==reqId)result.status='cancelled_before_send';
      return JSON.stringify(result||{status:'unknown',source:''});
    }
    if(op==='prepare')return prepareSchedule(old,target,reqId);
    if(op==='run'){
      const p=plan; plan=null;
      ensure(p && p.until>Date.now() && p.key===JSON.stringify(target) && p.reqId===reqId);
      available(p.old);
      open(null,p);
    }
    ensure(op==='run'||op==='verify');
    const sources=target.patient?[target.source]:target.sources;
    ensure(UI.open && UI.view==='week' && !UI.err && R.querySelector('.gb') &&
      JSON.stringify(ids())===JSON.stringify(sources) &&
      +UI.week===+monday(dayOf(target.patient?target.begin.slice(0,10):target.day)));
    if(target.patient){
      const c=UI.card,s=UI.sel;
      ensure(c?.reqId===reqId && s?.cal===target.source && c.pid===target.patient.id &&
        c.name===target.patient.full && whatText(c)===(target.scanner&&!SCAN_RE.test(target.what)?
          [target.what,'сканирование'].filter(Boolean).join(', '):target.what) && isoLocal(at(s.day,s.s)).slice(0,16)===target.begin &&
        s.e-s.s===target.minutes && R.getElementById('cd') && R.getElementById('sel'));
    }
    return 'ok';
  }
  function outcome(c,status,source){
    if(c.assistant)outcomes.set(c.reqId,{status,source});
  }
  function scheduleDock(on){
    document.getElementById('sqns-medzapis')?.toggleAttribute('data-schedule',on);
    scheduleRevision++;
  }
  function open(opts,prepared) {
    scheduleDock(true);
    extraSunday=null;
    mount(); if (!bound) { bound = true; bindRoot(); }
    ensurePrefsWatch();
    UI.open = true; UI.view = 'week'; UI.sel = null; UI.card = null; UI.info = null; UI.scrolled = false; UI.pat = undefined; UI.ps = { q: '', list: null, busy: false, err: '' };
    UI.applyStartup = true;
    try { UI.ctx = API.ctx() || null; } catch (e) { UI.ctx = null; }
    if (opts && opts.patient) setPat(opts.patient);
    UI.draft = opts && opts.what ? { what: opts.what } : null;
    if (UI.cals.length) { UI.checked = new Set(defaultChecked(UI.ctx)); UI.applyStartup = false; }
    void globalThis.SQNSMZ_PREFS?.refresh?.(false);
    R.getElementById('root').style.display = '';
    if(prepared)applySchedule(prepared);
    else {applyDefaults(); paint(); reload(true);}
    clearInterval(timer); timer = setInterval(() => { if (UI.open && !UI.sel && !DRAG && UI.view === 'week') {
      if (BR.mode==='server' && !UI.info && !UI.card && !UI.loading) reload(true);
      else loadWeek(false).then(paint);
    } }, 90000);
  }
  function close() { scheduleDock(false); UI.open = false; UI.sel = null; UI.card = null; UI.info = null; clearInterval(timer); if (R) R.getElementById('root').style.display = 'none'; }
  document.addEventListener('keydown', (e) => {
    if (!UI.open || e.key !== 'Escape') return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (UI.ps.q) { UI.ps = { q: '', list: null, busy: false, err: '' }; paint(); }
    else if (CP) { CP = null; paint(); }
    else if (UI.info && (UI.info.edit || UI.info.cp)) { UI.info.edit = null; UI.info.cp = false; paint(); }
    else if (UI.info && UI.info.del) { UI.info.del = false; paint(); }
    else if (UI.info) { UI.info = null; paint(); } else if (UI.card) { UI.card = null; UI.sel = null; paint(); } else if (UI.view !== 'week') { UI.view = 'week'; paint(); } else close();
  }, true);

  // ---- шапка, боковая колонка ----
  function weekTitle() {
    const a = UI.week, b = addDays(UI.week, UI.cfg.sun ? 6 : 5);
    return a.getMonth() === b.getMonth() ? a.getDate() + ' – ' + b.getDate() + ' ' + MONTHS[b.getMonth()] + ' ' + b.getFullYear()
      : a.getDate() + ' ' + MONTHS[a.getMonth()] + ' – ' + b.getDate() + ' ' + MONTHS[b.getMonth()] + ' ' + b.getFullYear();
  }
  function head() {
    const st = UI.loading ? '<span class="ld">Загрузка…</span>' : UI.err ? '<span class="ld err" title="' + esc(UI.err) + '">⚠ ' + esc(UI.err.slice(0, 80)) + '</span>' : '';
    return '<div class="hd"><span class="lg">📅</span><h1>Запись<small>v' + V + '</small>' + (globalThis.SQNSMZ_GENERAL?.statusHtml || '') + '</h1>' +
      (UI.view === 'week' ? '<button class="hb" data-a="today">Сегодня</button><button class="hb hi" data-a="prev" title="Предыдущая неделя">‹</button><button class="hb hi" data-a="next" title="Следующая неделя">›</button><span class="wk">' + weekTitle() + '</span>' : '<span class="wk">Настройки записи</span>') +
      '<span class="sp"></span>' + st +
      (UI.view === 'week' ? '<button class="hb hi" data-a="reload" title="Обновить">↻</button><button class="hb hi" data-a="settings" title="Настройки: врачи, смены, фразы">⚙</button>' : '') +
      '<button class="hb hi" data-a="close" title="Закрыть (Esc)">×</button></div>';
  }
  function side() {
    const p = curPat(), P = UI.ps;
    let h = '<div class="sb"><div class="pq"><span class="pqi">🔍</span><input type="text" data-pq="1" autocomplete="off" spellcheck="false" placeholder="Другой пациент: ФИО или телефон" value="' + esc(P.q) + '">' +
      (P.q.trim() ? '<div class="pqr">' + (P.err ? '<div class="pm">⚠ ' + esc(P.err) + '</div>' : P.list == null ? '<div class="pm">Ищу…</div>' : !P.list.length ? '<div class="pm">' + (P.short ? 'Введите ещё' : 'Никого не нашлось') + '</div>'
        : P.list.map((x, i) => '<button data-pick="' + i + '">' + esc([x.ln, x.fn, x.pn].filter(Boolean).join(' ') || x.full || 'Без имени') + '<i>' + (x.birth ? 'д. р. ' + esc(x.birth) : 'д. р. не указана') + '</i></button>').join('')) + '</div>' : '') + '</div>';
    h += '<div class="pt">' + (p ? '<button class="px" data-a="patx" title="Сбросить пациента (записать другого)">×</button><b>👤 ' + esc(p.short || p.full) + '</b><span>' + (p.tel ? esc(p.tel) : 'телефон не указан') + '</span>'
      : '<b>Пациент не выбран</b><span>Найдите пациента выше или впишите ФИО и телефон в карточке записи</span>') + '</div>';
    const L = resources(), mapped = L.filter((r) => r.emp), other = L.filter((r) => !r.emp);
    const tg = defaultCal();
    const row = (r) => { const on = UI.checked.has(r.id), t = r.id === tg;
      return '<div class="cr' + (on ? ' on' : '') + (t ? ' tgt' : '') + '" style="--c:' + esc(r.color) + '" data-cal="' + esc(r.id) + '" title="' + esc(r.name + (r.gname && r.gname !== r.name ? ' (календарь «' + r.gname + '»)' : '') + (r.write ? (t ? ' — записываем к этому врачу' : ' — нажмите, чтобы записывать к этому врачу') : ' — только просмотр')) + '">' +
        '<span class="cb" data-vis="' + esc(r.id) + '" title="' + (on ? 'Скрыть календарь' : 'Показать календарь') + '">' + (on ? '✓' : '') + '</span><span class="cn">' + esc(r.name) + '</span>' +
        (t ? '<span class="tm2">запись</span>' : '') + (r.write ? '' : '<span class="ro">👁</span>') + '<button class="co" data-only="' + esc(r.id) + '" title="Показать только этот календарь">только</button></div>'; };
    const others = L.filter((r) => r.id !== tg), allOn = others.length > 0 && others.every((r) => UI.checked.has(r.id));
    h += '<div class="sbh"><span class="sp">Врачи</span></div>' + (L.length > 1 ? '<label class="allv" title="Показать или скрыть всех, кроме врача для записи"><input type="checkbox" data-allv="1"' + (allOn ? ' checked' : '') + '> Все врачи</label>' : '') + mapped.map(row).join('');
    if (other.length) h += (mapped.length ? '<div class="sep"></div><div class="sbh">Другие календари</div>' : '') + other.map(row).join('');
    if (!L.length && UI.cals.length) h += '<div class="ld" style="padding:6px">Все календари скрыты в настройках.</div>';
    h += '<div class="sbf"><label><input type="checkbox" data-dark="1"' + (UI.dark ? ' checked' : '') + '> Тёмная тема</label><button data-a="settings">⚙ Врачи, смены, фразы</button><button data-a="bridge">🔑 Подключение к Google</button></div>';
    if (UI.stat?.mode === 'server') h += '<div class="wn warn">Общие настройки · Сервер с локальной копией</div>';
    else if (UI.stat?.mode !== 'script') h += '<div class="wn warn" style="margin-top:10px">Настройки врачей и смен хранятся в этом профиле браузера.</div>';
    else if (UI.cfgLocal) h += '<div class="wn warn" style="margin-top:10px">Настройки хранятся только на этом ПК: скрипт в Google старый. Обновите его.</div>';
    return h + '</div>';
  }

  // ---- неделя ----
  const days = () => Array.from({ length: UI.cfg.sun || extraSunday===+UI.week ? 7 : 6 }, (_, i) => addDays(UI.week, i));
  function range() {
    let a = Math.min(toMin(UI.cfg.shifts[0].from), toMin(UI.cfg.shifts[1].from)), b = Math.max(toMin(UI.cfg.shifts[0].to), toMin(UI.cfg.shifts[1].to));
    a = Math.min(a, 8 * 60); b = Math.max(b, 20 * 60);
    const D = days(), end = addDays(UI.week, D.length);
    [...UI.checked].forEach((id) => (UI.events[id] || []).forEach((x) => { if (x.allDay || x.e <= UI.week || x.s >= end) return;
      if (sameDay(x.s, x.e) || minOf(x.e) === 0) { a = Math.min(a, minOf(x.s)); if (minOf(x.e)) b = Math.max(b, minOf(x.e)); } }));
    if (UI.sel) { a = Math.min(a, UI.sel.s); b = Math.max(b, UI.sel.e); }
    return [Math.max(0, Math.floor(a / 60) * 60), Math.min(24 * 60, Math.ceil(b / 60) * 60)];
  }
  let G = { a: 480, b: 1200, ph: 1 };   // геометрия сетки: начало, конец (мин), пикселей в минуте
  // записи одного дня (части многодневных обрезаются по дню); выделение новой записи раскладывается вместе с ними — как в Google
  function dayEvents(day) {
    const A = at(day, 0), B = addDays(A, 1), out = [];
    [...UI.checked].forEach((id) => (UI.events[id] || []).forEach((x) => {
      if (x.allDay || x.e <= A || x.s >= B) return;
      const s0 = x.s < A ? 0 : minOf(x.s), e0 = x.e >= B ? 1440 : minOf(x.e);
      out.push(Object.assign({}, x, { s0, e0: Math.max(e0, s0 + 10) }));
    }));
    if (UI.sel && sameDay(UI.sel.day, day)) out.push({ isSel: true, s0: UI.sel.s, e0: UI.sel.e });
    return layout(out);
  }
  function evParts(title) {
    const raw = String(title || '').trim() || '(без названия)';
    const parts = raw.split(/\s*·\s*/).filter(Boolean);
    if (parts.length < 2) return { name: raw, phone: '', proc: '' };
    const isPhone = (s) => /^[\d+\s()\-]{7,}$/.test(s) && s.replace(/\D/g, '').length >= 7;
    if (parts.length >= 3 && isPhone(parts[1])) return { name: parts[0], phone: parts[1], proc: parts.slice(2).join(' · ') };
    if (parts.length === 2 && isPhone(parts[1])) return { name: parts[0], phone: parts[1], proc: '' };
    return { name: parts[0], phone: '', proc: parts.slice(1).join(' · ') };
  }
  function grid() {
    const D = days(), [a, b] = range(); G.a = a; G.b = b;
    const skin = readCalPrefs().skin || 'google';
    const richSkin = skin === 'medcard' || skin === 'journal' || skin === 'contour';
    const gb = R && R.querySelector('.gb'), avail = gb ? gb.clientHeight : Math.max(400, window.innerHeight - 200);
    G.ph = Math.max(0.75, Math.min(1.6, (avail - 4) / (b - a)));
    const H = (b - a) * G.ph, today = new Date(), focus = focusCal(), nm = minOf(today);
    let h = '<div class="gh"><div class="gut"></div>' + D.map((d) => {
      const ad = [...UI.checked].flatMap((id) => (UI.events[id] || []).filter((x) => x.allDay && x.s <= d && x.e > d));
      const sx = focus && hasWeek(focus) ? shiftText(focus, d) : '';
      const wknd = d.getDay() === 0 || d.getDay() === 6;
      return '<div class="dh' + (sameDay(d, today) ? ' today' : '') + (wknd ? ' wknd' : '') + '"><div class="dh-top"><div class="w">' + WD[d.getDay()] + '</div><div class="n">' + d.getDate() + '</div></div><div class="sx">' + esc(sx) + '</div>' +
        (ad.length ? '<div class="ad">' + ad.map((x) => '<div style="background:' + esc(evColor(x)) + '" title="' + esc(x.title) + '">' + esc(x.title) + '</div>').join('') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    h += '<div class="gb"><div class="gt" style="height:' + H + 'px"><div class="tl">';
    for (let m = a + 60; m < b; m += 60) h += '<span style="top:' + ((m - a) * G.ph) + 'px">' + fmtM(m) + '</span>';
    if (D.some((d) => sameDay(d, today)) && nm > a && nm < b) h += '<span class="now-tl" style="top:' + ((nm - a) * G.ph) + 'px">' + fmtM(nm) + '</span>';
    h += '</div><div class="cols">';
    for (let m = a; m < b; m += 60) h += '<div class="hz' + ((((m - a) / 60) % 2) ? ' odd' : '') + '" style="top:' + ((m - a) * G.ph) + 'px;height:' + (60 * G.ph) + 'px"></div>';
    for (let m = a + 30; m < b; m += 30) h += '<div class="hl' + (m % 60 ? ' h' : '') + '" style="top:' + ((m - a) * G.ph) + 'px"></div>';
    D.forEach((d, i) => {
      const wknd = d.getDay() === 0 || d.getDay() === 6;
      h += '<div class="dc' + (wknd ? ' wknd' : '') + '" data-d="' + i + '">';
      if (focus && hasWeek(focus)) {   // время вне смены выбранного врача — штриховка
        const sh = shiftsOf(focus, d) || [];
        for (let m = a; m < b; m += 30) if (!sh.some(([s, e]) => m >= s && m + 30 <= e)) h += '<div class="off" style="top:' + ((m - a) * G.ph + 1) + 'px;height:' + (30 * G.ph - 2) + 'px"></div>';
      }
      dayEvents(d).forEach((x) => {
        if (x.e0 <= a || x.s0 >= b) return;
        const w = 100 / x.n, pos = 'left:calc(' + (x.col * w) + '% + 1px);width:calc(' + w + '% - 3px)';
        if (x.isSel) { h += selHtml(pos); return; }
        const top = (Math.max(x.s0, a) - a) * G.ph, ht = Math.max(16, (Math.min(x.e0, b) - Math.max(x.s0, a)) * G.ph - 1);
        const dim = hasWeek(x.cal) && !touchesShift(x.cal, d, x.s0, x.e0);
        const multi = UI.checked.size > 1, rn = multi ? (resById(x.cal) || {}).name : '';
        let inner;
        if (richSkin) {
          const p = evParts(x.title), dur = Math.max(0, Math.round(x.e0 - x.s0));
          const metaTxt = rn ? rn : (dur ? dur + 'м' : '');
          const sub = p.proc || (rn && ht >= 44 ? rn : '');
          inner = '<div class="ev-in">' +
            '<div class="ev-top"><i class="ev-dot"></i><span class="ev-cap"><span class="t">' + fmtM(x.s0) + '–' + fmtM(x.e0) + '</span></span>' +
              (metaTxt && x.n === 1 ? '<span class="ev-meta">' + esc(metaTxt) + '</span>' : '') + '</div>' +
            '<div class="ev-name-row"><i class="ev-dot-c"></i><span class="ev-name">' + esc(p.name) + '</span></div>' +
            (ht >= 44 && sub ? '<div class="ev-proc"><i class="ev-sq"></i><span class="ev-proc-t">' + esc(sub) + '</span></div>' : '') +
            '</div>';
        } else {
          inner = '<b>' + esc(x.title || '(без названия)') + '</b>' + (ht > 30 ? '<div class="t">' + fmtM(x.s0) + '–' + fmtM(x.e0) + (rn && ht > 44 ? ' · ' + esc(rn) : '') + '</div>' : '');
        }
        h += '<div class="ev' + (dim ? ' dim' : '') + (x.ours ? ' ours' : '') + (ht < 40 ? ' compact' : '') + (UI.flash === x.id ? ' flash' : '') + '" data-ev="' + esc(x.cal + '|' + x.id) + '" style="top:' + top + 'px;height:' + ht + 'px;' + pos + ';--event-color:' + esc(evColor(x)) + '" title="' + esc(fmtM(x.s0) + '–' + fmtM(x.e0) + ' ' + x.title + (rn ? ' · ' + rn : '') + (dim ? ' · вне смены' : '') + (x.ours ? ' · можно перетащить и растянуть' : '')) + '">' +
          inner + '</div>';
      });
      if (sameDay(d, today) && nm > a && nm < b) h += '<div class="now" style="top:' + ((nm - a) * G.ph) + 'px"></div>';
      h += '</div>';
    });
    h += '</div></div></div>';
    return h;
  }
  // календарь, по которому затеняется время вне смены: выбранный в карточке, иначе единственный отмеченный
  function focusCal() {
    if (UI.sel && UI.sel.cal) return UI.sel.cal;
    const L = [...UI.checked]; return L.length === 1 ? L[0] : null;
  }
  const wantsScan = (c) => !!c && SCAN_RE.test(whatText(c));
  function scanClash(day, s, e, skipCal) {   // сканер занят другим врачом
    const k = at(day, 0).getTime(), c = UI.scan[k]; if (!c) return [];
    const A = at(day, s), B = at(day, e);
    return c.ev.filter((x) => x.s < B && x.e > A && !(UI.last && x.id === UI.last.id && x.cal === skipCal));
  }
  function selState() {
    const s = UI.sel; if (!s) return null;
    const cl = s.cal ? clashes(s.cal, s.day, s.s, s.e) : [];
    const shOk = !s.cal || inShift(s.cal, s.day, s.s, s.e);
    const scan = wantsScan(UI.card) ? scanClash(s.day, s.s, s.e) : [];
    return { cl, shOk, scan, bad: false, warn: cl.length > 0 || scan.length > 0 || !shOk };
  }
  function selColor() { const s = UI.sel, r = resById(s.cal) || {}, c = UI.card; return (c && c.spec && gHex((r.scol || {})[c.spec])) || r.color || '#4f46e5'; }
  function selHtml(pos) {
    const s = UI.sel, st = selState();
    return '<div class="sel' + (st.bad ? ' bad' : st.warn ? ' warn' : '') + '" id="sel" style="top:' + ((s.s - G.a) * G.ph) + 'px;height:' + Math.max(14, (s.e - s.s) * G.ph - 1) + 'px;' + (pos || 'left:2px;right:2px') + ';background:' + esc(selColor()) + '">' +
      fmtM(s.s) + '–' + fmtM(s.e) + (UI.card && UI.card.name ? ' · ' + esc(UI.card.name) : '') + '<div class="rz" data-rz="1"></div></div>';
  }

  // ---- карточка новой записи ----
  const writable = () => resources().filter((r) => r.write && UI.checked.has(r.id));
  function newCard(cal) {
    const p = curPat();
    const card = { name: p ? p.full : '', tel: p && p.tel ? p.tel : '', pid: p ? p.id : '', pname: p ? p.full : '', what: UI.draft ? UI.draft.what : '', parts: [], manual: !!(UI.draft && UI.draft.what),
      comp: false, tab: null, pick: null, plan: false, busy: false, err: '', spec: null, reqId: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) };
    card.spec = (resById(cal) || {}).specs ? ((resById(cal) || {}).specs[0] || null) : null;
    return card;
  }
  // врач для записи: выбранный слева (если виден и в его календарь можно писать), иначе — врач из SQNS, иначе первый
  function defaultCal() {
    const W = writable(), emp = UI.ctx && UI.ctx.doctor && UI.ctx.doctor.eid;
    if (UI.target && W.some((r) => r.id === UI.target)) return UI.target;
    const mine = emp ? W.find((r) => String(r.emp) === String(emp)) : null;
    return (mine || W[0] || {}).id || null;
  }
  const whatText = (c) => (c.manual ? c.what : partsText(c.parts));
  function partsText(parts) {
    return parts.map((p) => p.t + (p.teeth && p.teeth.length ? ' ' + p.teeth.join(', ') : '') + (p.jaw ? ' ' + p.jaw : '')).join(', ');
  }
  function titleOf(c) { return [c.name.trim(), telDigits(c.tel), whatText(c).trim()].filter(Boolean).join(' · '); }
  function card() {
    const s = UI.sel, c = UI.card, r = resById(s.cal) || {}, st = selState(), W = writable();
    let h = '<div class="cdh"><span class="dt" style="background:' + esc(selColor()) + '"></span><b>Новая запись</b><button class="cx" data-a="cclose" title="Отмена (Esc)">×</button></div>';
    h += '<div class="fr"><label>Врач</label><div>' + (W.length ? '<select data-f="cal">' + W.map((x) => '<option value="' + esc(x.id) + '"' + (x.id === s.cal ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select>'
      : '<span class="wn bad" style="display:block;margin:0">Отметьте слева врача, в чей календарь можно записывать</span>') + '</div></div>';
    if ((r.specs || []).length > 1) {   // у врача несколько разделов: раздел записи (свой цвет, свой набор фраз)
      h += '<div class="fr"><label>Раздел</label><div class="spc">' + r.specs.map((k) => { const col = gHex((r.scol || {})[k]) || r.color;
        return '<button data-spec="' + k + '" class="' + (c.spec === k ? 'on' : '') + '" style="--c:' + esc(col) + '"><i style="background:' + esc(col) + '"></i>' + esc(specName(k)) + '</button>'; }).join('') + '</div></div>';
    }
    h += '<div class="fr"><label>Время</label><div><div class="tm">' + esc(dateLine(s.day, s.s, s.e)) + '</div><div class="du" style="margin-top:5px">' +
      [15, 30, 45, 60, 90, 120].map((m) => '<button data-dur="' + m + '" class="' + (s.e - s.s === m ? 'on' : '') + '">' + (m < 60 ? m + ' мин' : m / 60 + ' ч') + '</button>').join('') + '</div></div></div>';
    if (s.cal && hasWeek(s.cal) && !st.shOk) h += '<div class="wn warn">Вне смены врача: ' + WDL[s.day.getDay()] + ' — ' + esc(shiftText(s.cal, s.day)) + '. Записать можно.</div>';
    if (st.cl.length) h += '<div class="wn warn">Накладывается: ' + st.cl.map((x) => esc(x.title || '(без названия)') + ' ' + fmtM(minOf(x.s)) + '–' + fmtM(minOf(x.e))).join('; ') + '. Записать можно.</div>';
    if (st.scan.length) h += '<div class="wn bad">Сканер занят: ' + st.scan.map((x) => esc((resById(x.cal) || {}).name || '') + ' ' + fmtM(minOf(x.s)) + '–' + fmtM(minOf(x.e))).join('; ') + '. Записать можно, но сканер один.</div>';
    h += '<div class="cks"><label class="ck"><input type="checkbox" data-f="scan"' + (wantsScan(c) ? ' checked' : '') + '> Сканирование</label></div>';
    h += '<div class="fr"><label>Пациент</label><input type="text" data-f="name" value="' + esc(c.name) + '" placeholder="Фамилия Имя Отчество"></div>';
    h += '<div class="fr"><label>Телефон</label><input type="tel" data-f="tel" value="' + esc(c.tel) + '" placeholder="79161234567"></div>';
    h += '<div class="fr"><label>Что делать</label><input type="text" data-f="what" value="' + esc(whatText(c)) + '" placeholder="вписать или выбрать из вариантов"></div>' +
      (!c.manual && c.parts.length ? '<div class="parts">' + c.parts.map((p, i) => '<span>' + esc(partsText([p])) + '<button data-rmp="' + i + '" title="Убрать">×</button></span>').join('') + '</div>' : '') +
      '<div style="margin-top:4px"><button class="lk" data-a="comp">' + (c.comp ? '▴ Скрыть варианты' : '▾ Выбрать из вариантов') + '</button></div>' + (c.comp ? composer() : '');
    if (c.err) h += '<div class="wn bad">' + esc(c.err) + '</div>';
    const can = W.length && s.cal && c.name.trim() && !st.bad && !c.busy;
    h += '<div class="bt"><button class="b bp" data-a="save"' + (can ? '' : ' disabled') + '>' + (c.busy ? 'Записываю…' : 'Записать') + '</button><button class="b bs" data-a="ticket" title="Печать талона">🎫 Талон</button></div>';
    if (!c.name.trim()) h += '<div class="ld" style="margin-top:6px">Впишите ФИО пациента.</div>';
    return h;
  }
  function dateLine(day, s, e) { return WD[day.getDay()] + ', ' + day.getDate() + ' ' + MONTHS[day.getMonth()] + ' · ' + fmtM(s) + '–' + fmtM(e); }

  // ---- конструктор «что делать» ----
  function composer() {
    const c = UI.card, P = phrases(), r = resById(UI.sel.cal) || {};
    if (!c.tab) { const k = c.spec || (r.specs || [])[0]; c.tab = k && (P[k] || []).length ? k : 'ther'; }
    const plans = ctxPat() ? (UI.ctx && UI.ctx.plans) || [] : [], hasPlan = plans.some((p) => (p.stages || []).length);
    let h = '<div class="cp"><div class="ctb">' + SPECS.filter(([k]) => (P[k] || []).length).map(([k, n]) => '<button data-tab="' + k + '" class="' + (c.tab === k && !c.plan ? 'on' : '') + '">' + n + '</button>').join('') +
      (hasPlan ? '<button data-tab="plan" class="' + (c.plan ? 'on' : '') + '">📋 Из плана</button>' : '') + '</div>';
    if (c.plan) {
      h += '<div class="pl">' + plans.map((p, pi) => (p.stages || []).map((st, si) => '<button data-plan="' + pi + ':' + si + '"><i>' + esc(p.title) + (st.name ? ' · ' + esc(st.name) : '') + '</i>' + esc(st.text) + '</button>').join('')).join('') + '</div>';
      return h + '</div>';
    }
    h += '<div class="phs">' + (P[c.tab] || []).map((raw, i) => { const f = parsePhrase(raw); return '<button class="ph' + (f.teeth ? ' t' : f.jaw ? ' j' : '') + (c.pick && c.pick.i === i && c.pick.tab === c.tab ? ' on' : '') + '" data-ph="' + i + '">' + esc(f.t) + '</button>'; }).join('') + '</div>';
    if (c.pick) {
      const f = parsePhrase(P[c.pick.tab][c.pick.i]);
      if (f.teeth) {
        const T = c.pick.teeth, b = (t) => '<button class="tb' + (T.includes(t) ? ' on' : '') + '" data-th="' + t + '">' + t + '</button>';
        const half = (arr) => '<div class="hf">' + arr.map(b).join('') + '</div>', row = (L, Rr) => '<div class="jw">' + half(L) + '<div class="md2"></div>' + half(Rr) + '</div>';
        const rg = (a, n) => Array.from({ length: n }, (_, i) => String(a + i));
        h += '<div class="pk"><div class="pkh"><span>' + esc(f.t) + (T.length ? ' ' + sortT(T).join(', ') : '') + '</span><button class="b bs" data-a="pkno" style="padding:5px 9px">Отмена</button><button class="b bp" data-a="pkok" style="padding:5px 12px;flex:none">Добавить</button></div>' +
          row(rg(11, 8).reverse(), rg(21, 8)) + '<div class="oc"></div>' + row(rg(41, 8).reverse(), rg(31, 8)) +
          '<div class="ld" style="margin-top:4px">Можно несколько зубов. Без зубов — просто «Добавить».</div></div>';
      }
    }
    return h + '</div>';
  }
  function parsePhrase(raw) { const s = String(raw || '').trim(); return { t: s.replace(/[*^]+$/, '').trim(), teeth: /\*$/.test(s), jaw: /\^$/.test(s) }; }
  const sortT = (a) => a.slice().sort((x, y) => +x - +y);   // 36, 37, 46 — по номеру
  // фраза из раздела врача — раздел записи (и цвет) переключается сам
  function autoSpec(tab) { const c = UI.card, r = resById(UI.sel.cal) || {}; if (c && tab && (r.specs || []).includes(tab)) c.spec = tab; }
  function addPart(p, tab) {
    const c = UI.card;
    autoSpec(tab);
    if (c.manual) { const t = partsText([p]); c.what = c.what.trim() ? c.what.replace(/[,\s]+$/, '') + ', ' + t : t; return; }
    const same = c.parts.find((x) => x.t === p.t && !x.jaw && !p.jaw && (x.teeth || []).length && (p.teeth || []).length);
    if (same) same.teeth = sortT([...new Set(same.teeth.concat(p.teeth))]);
    else if (!c.parts.some((x) => x.t === p.t && !(p.teeth || []).length && !(x.teeth || []).length && x.jaw === p.jaw)) c.parts.push(p);
  }
  function setScan(on) {   // галочка «Сканирование» — слово в «Что делать»
    const c = UI.card;
    if (on) { if (!wantsScan(c)) addPart({ t: 'сканирование', teeth: [] }); if (UI.sel) loadScan(UI.sel.day); return; }
    if (c.manual) c.what = c.what.split(/\s*,\s*/).filter((x) => !SCAN_RE.test(x)).join(', ');
    else c.parts = c.parts.filter((x) => !SCAN_RE.test(x.t));
  }

  // ---- окно-сведения о записи ----
  function infoBox() {
    const x = UI.info.ev, r = resById(x.cal) || {}, W = writable0().filter((y) => y.id !== x.cal);
    const hd = '<div class="cdh"><span class="dt" style="background:' + esc(evColor(x)) + '"></span><b style="min-width:0;overflow-wrap:anywhere;font-size:13px;color:var(--tx3)">' + (UI.info.edit ? 'Правка записи · ' : UI.info.created ? '✓ Записано · ' : '') + esc(r.name || '') + '</b>' +
      (r.write && !x.allDay && !UI.info.edit && !UI.info.destination ? '<button class="cxs" data-a="edit" title="Изменить запись">✏️</button>' : '') +
      (W.length && !x.allDay && !UI.info.edit && !UI.info.destination ? '<button class="cxs' + (UI.info.cp && !UI.info.transfer ? ' on' : '') + '" data-a="copyto" title="Копировать в календарь другого врача">⧉</button>' : '') +
      (BR.mode==='server' && r.write && W.length && !x.allDay && !UI.info.edit && !UI.info.del && !UI.info.destination
        ? '<button class="cxs' + (UI.info.cp && UI.info.transfer ? ' on' : '') + '" data-a="transfer" title="Перенести к врачу" aria-label="Перенести к врачу">⇄</button>' : '') +
      '<button class="cx" data-a="iclose">×</button></div>' +
      (UI.info.cp ? '<div class="cpm cpr"><div class="cph">' + (UI.info.transfer ? 'Перенести к врачу' : 'Копировать в то же время к врачу') + '</div>' + W.map((y) => '<button data-cpto="' + esc(y.id) + '"><i style="background:' + esc(y.color) + '"></i>' + esc(y.name) + (UI.checked.has(y.id) ? '' : ' <span style="color:var(--tx4);font-size:11px">· скрыт</span>') + '</button>').join('') + '</div>' : '');
    if (UI.info.edit) return hd + editForm(x);
    if (UI.info.destination) return hd + '<div class="m">' + esc(x.title) + '</div><div class="m">' +
      esc(dateLine(x.s,minOf(x.s),minOf(x.e))) + '</div><b>Перенести к врачу ' +
      esc(resById(UI.info.destination)?.name || '') + '?</b><div class="m">В исходном календаре запись исчезнет.</div>' +
      '<div class="bt"><button class="b bs" data-a="transferCancel"' + (UI.info.busy ? ' disabled' : '') + '>Отмена</button><button class="b bp" data-a="transferYes"' +
      (UI.info.busy ? ' disabled' : '') + '>Перенести</button></div>';
    return hd +
      '<b>' + esc(x.title || '(без названия)') + '</b><div class="m">' + esc(x.allDay ? 'весь день' : dateLine(x.s, minOf(x.s), minOf(x.e))) + '</div>' +
      (x.ours ? '<div class="m">' + (UI.info.created ? 'Запись можно перетащить на другое время или день и растянуть за нижний край.' : 'Записано через SQNS — можно перетащить и растянуть.') + '</div>' : '') +
      (hasWeek(x.cal) && !x.allDay && !touchesShift(x.cal, x.s, minOf(x.s), minOf(x.e)) ? '<div class="m">Вне смены в клинике</div>' : '') +
      (UI.info.msg ? '<div class="wn ' + UI.info.msg[0] + '">' + esc(UI.info.msg[1]) + '</div>' : '') +
      (UI.info.del ? delAsk(x) : '<div class="bt"><button class="b bs" data-a="ticket-ev" title="Печать талона">🎫 Талон</button>' +
        (patOf(x) ? '<button class="b bs" data-a="again" title="Выбрать этого пациента и записать на другое время">➕ Записать ещё</button>' : '') +
        ((resById(x.cal) || {}).write ? '<button class="b bdel" data-a="delask" title="Удалить запись">🗑 Удалить</button>' : '') +
        (UI.info.created ? '<span class="sp"></span><button class="b bp" data-a="iclose" style="flex:none">Готово</button>' : '') + '</div>');
  }
  // все календари врачей, куда можно писать (и скрытые слева)
  const writable0 = () => resources().filter((r) => r.write);
  // правка записи: ФИО / телефон / что делать (или название целиком), дата, время, цвет; врач и пациент окна записи не меняются
  function editStart(x) {
    const p = patOf(x), parts = String(x.title || '').split(/\s*·\s*/).map((t) => t.trim()).filter(Boolean);
    const d = x.s, iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const em = minOf(x.e) || (sameDay(x.s, x.e) ? 0 : 1440);
    const ed = { date: iso, from: fmtM(minOf(x.s)), to: em >= 1440 ? '23:59' : fmtM(em), color: String(x.colorId || ''), color0: String(x.colorId || ''), busy: false, err: '' };
    if (p && p.tel) { ed.form = 'pat'; ed.name = p.full; ed.tel = p.tel; ed.what = parts.filter((t) => t !== p.full && t !== p.tel).join(' · '); }
    else { ed.form = 'title'; ed.title = x.title || ''; }
    return ed;
  }
  function editForm(x) {
    const E = UI.info.edit, r = resById(x.cal) || {};
    let h = '';
    if (!x.ours) h += '<div class="wn warn">Запись сделана не через SQNS — изменения уйдут в Google Календарь.</div>';
    if (E.form === 'pat') h += '<div class="fr"><label>Пациент</label><input type="text" data-ed="name" value="' + esc(E.name) + '"></div>' +
      '<div class="fr"><label>Телефон</label><input type="tel" data-ed="tel" value="' + esc(E.tel) + '"></div>' +
      '<div class="fr"><label>Что делать</label><input type="text" data-ed="what" value="' + esc(E.what) + '"></div>';
    else h += '<div class="fr"><label>Название</label><input type="text" data-ed="title" value="' + esc(E.title) + '"></div>';
    h += '<div class="fr"><label>Дата</label><input type="date" data-ed="date" value="' + esc(E.date) + '"></div>' +
      '<div class="fr"><label>Время</label><div class="tr3"><input type="time" data-ed="from" value="' + esc(E.from) + '" step="300"> – <input type="time" data-ed="to" value="' + esc(E.to) + '" step="300"></div></div>' +
      '<div class="fr"><label>Цвет</label><div>' + colorSel('ev', E.color, 'как у врача', r.color) + '</div></div>';
    if (E.err) h += '<div class="wn bad">' + esc(E.err) + '</div>';
    return h + '<div class="bt"><button class="b bs" data-a="edno">Отмена</button><span class="sp"></span><button class="b bp" data-a="edyes" style="flex:none"' + (E.busy ? ' disabled' : '') + '>' + (E.busy ? 'Сохраняю…' : 'Сохранить') + '</button></div>';
  }
  async function refreshAfterWrite(r, cal) {
    if (!r.ok && ['write_unknown', 'uncertain', 'timeout', 'net', 'unavailable', 'not_json', 'no_bridge'].includes(r.code)) {
      delete CACHE[cal]; UI.scan = {};
      await loadWeek(true);
      if (r.code !== 'write_unknown') r.error = 'Google не подтвердил изменение. Сверьте расписание перед повтором. ' + (UI.err || 'Календарь перечитан.');
    }
  }
  async function editSave() {
    const I = UI.info, x = I.ev, E = I.edit, generation = bridgeGeneration;
    const title = E.form === 'pat' ? [E.name.trim(), telDigits(E.tel), E.what.trim()].filter(Boolean).join(' · ') : E.title.replace(/\s+/g, ' ').trim();
    const dm = String(E.date).match(/^(\d{4})-(\d{2})-(\d{2})$/), a = /^\d{2}:\d{2}$/.test(E.from) ? toMin(E.from) : NaN, b = /^\d{2}:\d{2}$/.test(E.to) ? toMin(E.to) : NaN;
    if (!title) { E.err = 'Пустое название записи'; paint(); return; }
    if (!dm || isNaN(a) || isNaN(b) || b <= a) { E.err = 'Проверьте дату и время: конец должен быть позже начала'; paint(); return; }
    const day = new Date(+dm[1], dm[2] - 1, +dm[3]);
    E.busy = true; E.err = ''; paint();
    const res = await PRV().update({ cal: x.cal, id: x.id, s: at(day, a), e: at(day, b), title, colorId: E.color !== E.color0 ? E.color : null, force: !x.ours });
    if (generation !== bridgeGeneration) return;
    await refreshAfterWrite(res, x.cal);
    if (UI.info !== I) return;
    if (!res.ok) { E.busy = false; E.err = res.error || 'Не удалось сохранить'; paint(); return; }
    putEvent(res.event, x.id);
    if (UI.last && UI.last.id === x.id) Object.assign(UI.last, { s: res.event.s, e: res.event.e, title: res.event.title });
    const cl = clashes(x.cal, day, a, b, x.id);
    UI.flash = x.id; UI.info = { key: x.cal + '|' + x.id, ev: res.event, msg: cl.length ? ['warn', 'Сохранено. Накладывается: ' + cl.map((y) => y.title).join('; ')] : ['ok', 'Сохранено'] };
    if (monday(day).getTime() !== UI.week.getTime()) { UI.week = monday(day); loadWeek(false).then(paint); }
    paint();
  }
  // копировать запись в календарь другого врача — в то же время, с тем же названием, цветом и пациентом
  async function transferEvent(info) {
    if (info.busy) return;
    const x=info.ev, destination=info.destination, generation=bridgeGeneration;
    info.busy=true; paint();
    const result=await bcall('move',{cal:x.cal,eid:x.id,destination,force:true},60000);
    if (generation!==bridgeGeneration) return;
    delete CACHE[x.cal]; delete CACHE[destination]; UI.scan={};
    if (result.ok) {
      UI.checked.add(destination); ls.set('checked',[...UI.checked]);
      if (UI.last?.id===x.id) UI.last=null;
      if (UI.info===info) UI.info=null;
      say('Запись перенесена к врачу '+(resById(destination)?.name || ''),'ok');
    } else {
      info.destination=null; info.transfer=false; info.busy=false;
      info.msg=['bad',result.error || 'Не удалось перенести запись'];
    }
    await loadWeek(true); paint();
  }
  async function copyTo(x, cal) {
    const r = resById(cal) || {}, d = UI.ctx && UI.ctx.doctor, generation = bridgeGeneration;
    UI.info.cp = false; UI.info.msg = ['inf', 'Копирую к врачу ' + (r.name || '') + '…']; paint();
    const res = await PRV().create({ cal, s: x.s, e: x.e, title: x.title, patientId: x.patient || '', by: d ? d.name : '', colorId: x.colorId || '',
      reqId: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), description: 'Скопировано через SQNS' + (d && d.name ? ' · ' + d.name : '') });
    if (generation !== bridgeGeneration) return;
    await refreshAfterWrite(res, cal);
    if (generation !== bridgeGeneration) return;
    if (!res.ok) { if (UI.info) { UI.info.msg = ['bad', res.error || 'Не удалось скопировать']; paint(); } return; }
    if (!UI.checked.has(cal)) { UI.checked.add(cal); ls.set('checked', [...UI.checked]); }
    putEvent(res.event);
    if (!(CACHE[cal] && CACHE[cal][UI.week.getTime()])) await loadWeek(false);
    UI.flash = res.event.id;
    UI.info = { key: cal + '|' + res.event.id, ev: res.event, msg: ['ok', 'Скопировано к врачу ' + (r.name || '')] };
    say('Скопировано: ' + (r.name || ''), 'ok'); paint();
  }
  function delAsk(x) {
    return (x.ours ? '<div class="wn warn">Удалить запись «' + esc(x.title || '') + '»? Вернуть её будет нельзя.</div>'
      : '<div class="wn bad"><b style="font-size:12.5px;margin:0 0 2px">Запись сделана не через SQNS.</b>Всё равно удалить «' + esc(x.title || '(без названия)') + '» из Google Календаря? Вернуть её будет нельзя.</div>') +
      '<div class="bt"><button class="b bs" data-a="delno">Отмена</button><span class="sp"></span><button class="b bred" data-a="delyes"' + (UI.info.busy ? ' disabled' : '') + '>' + (UI.info.busy ? 'Удаляю…' : '🗑 Удалить') + '</button></div>';
  }
  // пациент записи: из названия «ФИО · 79161234567 · что делать» (и номер пациента SQNS, если запись сделана скриптом)
  function patOf(x) {
    const parts = String(x.title || '').split(/\s*·\s*/).map((t) => t.trim()).filter(Boolean);
    const name = parts[0] && /[А-ЯЁа-яёA-Za-z]{2}/.test(parts[0]) && !/\d{5}/.test(parts[0]) ? parts[0] : '';
    if (!name) return null;
    const tel = parts.slice(1).find((t) => telDigits(t).length >= 10 && /^[\d\s()+-]+$/.test(t)) || '';
    const w = name.split(/\s+/), short = w[0] + (w.length > 1 ? ' ' + w.slice(1, 3).map((y) => y[0] + '.').join(' ') : '');
    return { id: x.patient || '', full: name, short, tel };
  }

  // ---- настройки ----
  let SET = null;   // черновик настроек
  let CP = null;    // открытый список цветов (ключ кнопки)
  // выбор цвета с квадратиками, как в Google: key — 'color|calId' или 'sc|calId|раздел'; base — цвет «по умолчанию» (Google / основной)
  function colorSel(key, cur, none, base) {
    cur = String(cur || ''); const hex = gHex(cur) || base || '', name = (GCOL.find((c) => c[0] === cur) || [0, none])[1];
    let h = '<span class="cpk"><button class="cpb" data-cpk="' + esc(key) + '" data-v="' + esc(cur) + '"><i style="background:' + esc(hex) + '"></i>' + esc(name) + '<span class="cv">▾</span></button>';
    if (CP === key) h += '<div class="cpm"><button data-cpv="' + esc(key) + '|" class="' + (!cur ? 'on' : '') + '"><i style="background:' + esc(base || 'transparent') + '"></i>' + esc(none) + '</button>' +
      GCOL.map(([id, n, c]) => '<button data-cpv="' + esc(key) + '|' + id + '" class="' + (cur === id ? 'on' : '') + '"><i style="background:' + c + '"></i>' + n + '</button>').join('') + '</div>';
    return h + '</span>';
  }
  function settingsView() {
    if (!SET) SET = { cfg: JSON.parse(JSON.stringify(UI.cfg)), busy: false, msg: '', bad: false };
    const C = SET.cfg, E = (API.employees && API.employees()) || [];
    const dayList = DAYS.filter(([d]) => d !== 0 || C.sun);
    let h = '<div class="st"><button class="b bs" data-a="ticket-settings">Настройки талонов</button>';
    if (UI.stat?.mode === 'server') h += '<div class="wn warn">Общие настройки · Сервер с локальной копией</div>';
    else if (UI.stat?.mode !== 'script') h += '<div class="wn warn">Настройки сохраняются в этом профиле браузера.</div>';
    else if (UI.cfgLocal) h += '<div class="wn warn">Скрипт в Google — старой версии: настройки сохранятся только на этом компьютере. Обновите его, тогда они будут общими для всех ПК клиники.</div>';
    h += '<div class="sc"><h2>Календари и врачи</h2><table class="stb"><tr><th></th><th>Календарь Google</th><th>Показывать</th><th>Врач в SQNS</th><th>Разделы</th><th>Цвет</th>' + dayList.map(([, n]) => '<th>' + n + '</th>').join('') + '</tr>';
    UI.cals.slice().sort((a, b) => a.name.localeCompare(b.name, 'ru')).forEach((c) => {
      const k = C.cals[c.id] || {}, hid = !!k.hide, sug = !k.emp && !hid ? suggestEmp(c.name, E) : null, emp = k.emp || (sug && sug.eid) || '', sp = specsOf(k);
      const empOpts = '<option value="">— не врач —</option>' + E.map((e) => '<option value="' + esc(e.eid) + '"' + (String(e.eid) === String(emp) ? ' selected' : '') + '>' + esc(e.name) + (sug && sug.eid === e.eid && !k.emp ? ' (предложено)' : '') + '</option>').join('') +
        (emp && !E.some((e) => String(e.eid) === String(emp)) ? '<option value="' + esc(emp) + '" selected>сотрудник №' + esc(emp) + '</option>' : '');
      const col = gHex(k.color) || c.color;
      h += '<tr class="' + (hid ? 'hid' : '') + '" data-row="' + esc(c.id) + '"><td><span class="sw" style="background:' + esc(col) + '"></span></td><td>' + esc(c.name) + (c.write ? '' : ' <span class="ld">👁 только просмотр</span>') + '</td>' +
        '<td><input type="checkbox" data-s="show"' + (hid ? '' : ' checked') + '></td><td><select data-s="emp">' + empOpts + '</select></td>' +
        '<td><div class="sx2">' + SPECS.filter(([v]) => v !== 'other').map(([v, n]) => '<button data-sp="' + v + '" class="' + (sp.includes(v) ? 'on' : '') + '" title="' + n + '">' + n.slice(0, 3) + '</button>').join('') + '</div></td>' +
        '<td>' + colorSel('color|' + c.id, k.color, 'как в Google', c.color) + '</td>' +
        dayList.map(([d]) => { const w = k.week ? String(k.week[d] || '') : null; return '<td><select class="dsel" data-s="day" data-d="' + d + '">' +
          [['', w === null ? '·' : '—'], ['1', '1'], ['2', '2'], ['12', '1+2']].map(([v, n]) => '<option value="' + v + '"' + ((w || '') === v ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></td>'; }).join('') + '</tr>';
      if (sp.length > 1 && !hid) h += '<tr class="sub" data-subrow="' + esc(c.id) + '"><td></td><td colspan="' + (5 + dayList.length) + '"><div class="scl">Цвета разделов:' + sp.map((v) =>
        '<label>' + esc(specName(v)) + ' ' + colorSel('sc|' + c.id + '|' + v, (k.scol || {})[v], 'основной', col) + '</label>').join('') + '</div></td></tr>';
    });
    h += '</table><div class="ld" style="margin-top:8px">«Показывать» — снимите у неактивных календарей. «Разделы» — можно несколько (Тер — терапия, Орт — ортопедия, Хир — хирургия, Гиг — гигиена); у кого их несколько, в карточке записи появится выбор раздела. «Цвет» — цвет врача в этом окне. Цвета разделов ставятся самим записям — их видно и в Google Календаре. Смены: 1 — первая, 2 — вторая, 1+2 — весь день, «—» — не работает в клинике; пока не отмечен ни один день («·»), график не учитывается.</div></div>';
    h += '<div class="sc"><h2>Смены и запись</h2><div class="row2">1-я смена <input type="time" data-g="s0f" value="' + C.shifts[0].from + '"> – <input type="time" data-g="s0t" value="' + C.shifts[0].to + '"></div>' +
      '<div class="row2">2-я смена <input type="time" data-g="s1f" value="' + C.shifts[1].from + '"> – <input type="time" data-g="s1t" value="' + C.shifts[1].to + '"></div>' +
      '<div class="row2">Длительность новой записи <select data-g="dur" style="width:110px">' + [15, 30, 45, 60, 90, 120].map((m) => '<option value="' + m + '"' + (C.dur === m ? ' selected' : '') + '>' + m + ' мин</option>').join('') + '</select></div>' +
      '<label class="ck"><input type="checkbox" data-g="sun"' + (C.sun ? ' checked' : '') + '> Показывать воскресенье</label></div>';
    const P = C.phrases || PHRASES0;
    h += '<div class="sc"><h2>Варианты «Что делать»</h2><div class="ld" style="margin-bottom:8px">Одна фраза в строке. Звёздочка в конце (пломба*) — с выбором зубов, ^ в конце (съёмный протез^) — с выбором челюсти.</div><div class="sg">' +
      SPECS.map(([k, n]) => '<div><label>' + n + '</label><textarea data-ph="' + k + '">' + esc((P[k] || PHRASES0[k] || []).join('\n')) + '</textarea></div>').join('') + '</div>' +
      '<div style="margin-top:6px"><button class="lk" data-a="ph0">Вернуть варианты по умолчанию</button></div></div>';
    if (SET.msg) h += '<div class="wn ' + (SET.bad ? 'bad' : 'ok') + '">' + esc(SET.msg) + '</div>';
    h += '<div class="bt" style="max-width:520px"><button class="b bs" data-a="setcancel">Отмена</button><button class="b bp" data-a="setsave"' + (SET.busy ? ' disabled' : '') + '>' + (SET.busy ? 'Сохраняю…' : 'Сохранить') + '</button></div></div>';
    return h;
  }
  // врач SQNS для календаря — по фамилии в названии календаря
  function suggestEmp(name, E) {
    const n = String(name || '').toLowerCase();
    const hit = E.filter((e) => { const f = String(e.name || '').trim().split(/\s+/)[0].toLowerCase(); return f.length > 2 && n.includes(f); });
    return hit.length === 1 ? hit[0] : null;
  }
  function readSettings() {
    const C = SET.cfg, P = R;
    P.querySelectorAll('[data-row]').forEach((tr) => {
      const id = tr.dataset.row, k = Object.assign({}, C.cals[id] || {});
      k.hide = !tr.querySelector('[data-s="show"]').checked;
      k.emp = tr.querySelector('[data-s="emp"]').value || '';
      k.specs = [...tr.querySelectorAll('[data-sp].on')].map((b) => b.dataset.sp); delete k.spec;
      const cb = tr.querySelector('[data-cpk^="color|"]'); k.color = cb ? cb.dataset.v || '' : k.color || '';
      const sub = P.querySelector('[data-subrow="' + CSS_ESC(id) + '"]');
      if (sub) { const sc = Object.assign({}, k.scol || {}); sub.querySelectorAll('[data-cpk^="sc|"]').forEach((b) => { sc[b.dataset.cpk.split('|').pop()] = b.dataset.v || ''; }); k.scol = sc; }
      if (k.scol) { Object.keys(k.scol).forEach((x) => { if (!k.scol[x] || !k.specs.includes(x)) delete k.scol[x]; }); if (!Object.keys(k.scol).length) delete k.scol; }
      const wk = Object.assign({}, k.week || {}); let any = false;
      tr.querySelectorAll('[data-s="day"]').forEach((s) => { wk[s.dataset.d] = s.value; if (s.value) any = true; });
      if (any) k.week = wk; else delete k.week;
      if (!k.specs.length) delete k.specs;
      Object.keys(k).forEach((x) => { if (k[x] === '' || k[x] === false) delete k[x]; });
      if (Object.keys(k).length) C.cals[id] = k; else delete C.cals[id];
    });
    const g = (n) => P.querySelector('[data-g="' + n + '"]');
    C.shifts = [{ from: g('s0f').value || '08:00', to: g('s0t').value || '14:00' }, { from: g('s1f').value || '14:00', to: g('s1t').value || '20:00' }];
    C.dur = +g('dur').value || 60; C.sun = g('sun').checked;
    const ph = {}; let same = true;
    P.querySelectorAll('textarea[data-ph]').forEach((t) => { const L = t.value.split('\n').map((x) => x.trim()).filter(Boolean); ph[t.dataset.ph] = L; if (L.join('\n') !== (PHRASES0[t.dataset.ph] || []).join('\n')) same = false; });
    C.phrases = same ? null : ph;
  }
  async function saveSettings() {
    readSettings();
    const C = normCfg(SET.cfg);
    if (toMin(C.shifts[0].from) >= toMin(C.shifts[0].to) || toMin(C.shifts[1].from) >= toMin(C.shifts[1].to)) { SET.msg = 'Начало смены должно быть раньше конца'; SET.bad = true; paint(); return; }
    SET.busy = true; SET.msg = ''; paint();
    if (UI.cfgLocal) {
      ls.set('cfg', C);
      if (JSON.stringify(ls.get('cfg', null)) !== JSON.stringify(C)) {
        SET.busy = false; SET.bad = true; SET.msg = 'Браузер не сохранил настройки. Проверьте доступ к хранилищу.'; paint(); return;
      }
      legacyDefaults(C, true); UI.cfg = C; SET = null; UI.view = 'week'; say('Настройки записи сохранены на этом ПК', 'ok'); paint(); return; }
    const generation = bridgeGeneration;
    const r = await PRV().saveConfig(C, UI.rev);
    if (generation !== bridgeGeneration || !SET) return;
    if (r.ok && !r.pending && !UI.cfgLocal && Object.keys({...UI.cfg.cals,...C.cals}).some(id=>UI.cfg.cals[id]?.color!==C.cals[id]?.color)) {
      const check = await PRV().config();
      if (generation !== bridgeGeneration || !SET) return;
      if (!check.ok || Object.keys(C.cals).some(id =>
          String(C.cals[id].color || '') !== String(check.data?.cals?.[id]?.color || '')) ||
          Object.keys(UI.cfg.cals).some(id => !C.cals[id] && check.data?.cals?.[id]?.color)) {
        SET.busy = false; SET.bad = true; SET.msg = 'Не удалось подтвердить сохранение цвета. Обновите расписание и проверьте настройки.'; paint(); return;
      }
    }
    if (r.ok) { legacyDefaults(C, true); UI.cfg = C; UI.rev = r.rev; SET = null; UI.view = 'week'; say(r.pending ? 'Сохранено на ПК. Синхронизация после подключения' : UI.stat?.mode === 'server' ? 'Настройки записи сохранены на сервере' : UI.stat?.mode === 'script' ? 'Настройки записи сохранены для всей клиники' : 'Настройки записи сохранены в этом профиле браузера', 'ok'); loadWeek(false).then(paint); paint(); return; }
    SET.busy = false; SET.bad = true;
    if (r.code === 'conflict' && r.data) { UI.cfg = normCfg(r.data); UI.rev = r.rev || 0; SET.cfg = JSON.parse(JSON.stringify(UI.cfg)); SET.msg = 'Настройки только что изменили на другом компьютере — показаны свежие. Внесите правку ещё раз.'; }
    else SET.msg = r.error || 'Не удалось сохранить';
    paint();
  }

  // ---- отрисовка ----
  let reconnecting = false;
  function noBridge() {
    if (!UI.stat) return '<div class="em">Проверяю подключение…</div>';
    if (!UI.stat.bridge) return '<div class="em"><b>Не установлен мост к Google Календарю</b>Установите модуль «SQNS Медзапись — Google Календарь» в Tampermonkey и обновите страницу.<br><br><a href="' + BRIDGE_URL + '" target="_blank" rel="noopener">Установить мост</a></div>';
    if (UI.stat.canReconnect) {
      return '<div class="em"><b>Повторный вход в Google Календарь</b>' +
        (reconnecting ? 'Подтвердите вход в открывшейся вкладке.' : 'Срок входа истёк. Подключитесь к сохранённому аккаунту.') +
        '<br><br><button class="b bp" data-a="reconnect" style="flex:none"' + (reconnecting ? ' disabled' : '') +
        '>Подключиться</button> <button class="b bs" data-a="bridge" style="flex:none">Настройки подключения</button></div>';
    }
    return '<div class="em"><b>Подключите Google Календарь</b>Войдите в Google через настройки подключения.<br><br><button class="b bp" data-a="bridge" style="flex:none">Настроить подключение</button></div>';
  }
  function paint() {
    if (!R || !UI.open || DRAG) return;
    const root = R.getElementById('root'), gb0 = R.querySelector('.gb'), sc = gb0 ? gb0.scrollTop : null;
    const ae = R.activeElement, af = ae && ae.dataset ? (ae.dataset.f ? '[data-f="' + ae.dataset.f + '"]' : ae.dataset.pq ? '[data-pq="1"]' : ae.dataset.ed ? '[data-ed="' + ae.dataset.ed + '"]' : null) : null, ass = af ? [ae.selectionStart, ae.selectionEnd] : null;
    let body;
    if (UI.view === 'settings') body = settingsView();
    else if (!UI.stat || !UI.stat.bridge || !UI.stat.configured) body = '<div class="mn">' + noBridge() + '</div>';
    else body = side() + '<div class="mn" id="mn">' + grid() + (UI.card && UI.sel ? '<div class="cd" id="cd">' + card() + '</div>' : '') + (UI.info ? '<div class="ifo' + (UI.info.edit ? ' ed' : '') + '" id="ifo">' + infoBox() + '</div>' : '') + '</div>';
    const calPrefs = readCalPrefs();
    root.innerHTML = '<div class="ov" id="ov"><div class="sh' + (UI.dark ? ' dk' : '') + '" data-calendar-skin="' + esc(calPrefs.skin) + '" data-nonworking="' + esc(calPrefs.nonWorkingOverlay) + '">' + head() + '<div class="bd">' + body + '</div></div></div>';
    const gb = R.querySelector('.gb');
    if (gb) {
      if (sc != null) gb.scrollTop = sc;
      else if (!UI.scrolled) { UI.scrolled = true; const n = new Date(); if (minOf(n) > G.a) gb.scrollTop = Math.max(0, (minOf(n) - G.a - 120) * G.ph); }
      // высота сетки зависит от окна: первый раз считаем по оценке, потом — по настоящему размеру
      if (Math.abs(gb.clientHeight - 4 - (G.b - G.a) * G.ph) > 8 && G.ph > 0.75 && G.ph < 1.6 && !paint._again) { paint._again = true; paint(); paint._again = false; return; }
    }
    placePop();
    if (af) { const el = R.querySelector(af); if (el && el.select) { el.focus(); try { el.setSelectionRange(ass[0], ass[1]); } catch (e) { /* */ } } }
  }
  // карточка — рядом с выделением, как в Google
  function placePop() {
    const mn = R.getElementById('mn'); if (!mn) return;
    [['cd', R.getElementById('sel')], ['ifo', UI.info ? R.querySelector('[data-ev="' + CSS_ESC(UI.info.key) + '"]') : null]].forEach(([id, anchor]) => {
      const box = R.getElementById(id); if (!box) return;
      const M = mn.getBoundingClientRect(), bw = box.offsetWidth, bh = box.offsetHeight;
      if (!anchor) { box.style.right = '16px'; box.style.top = '16px'; return; }
      const A = anchor.getBoundingClientRect();
      let left = A.right - M.left + 10; if (left + bw > M.width - 8) left = A.left - M.left - bw - 10; if (left < 8) left = Math.max(8, M.width - bw - 8);
      let top = A.top - M.top - 20; top = Math.max(8, Math.min(top, M.height - bh - 8));
      box.style.left = left + 'px'; box.style.top = top + 'px';
    });
  }
  const CSS_ESC = (s) => String(s).replace(/["\\]/g, '\\$&');

  // сообщение поверх окна записи (тосты панели SQNS — под ним)
  function say(msg, lvl) {
    const t = R && R.getElementById('tst'); if (!t || !UI.open) { API.toast(msg, lvl); return; }
    t.textContent = msg; t.className = 'tst show ' + (lvl || 'ok');
    clearTimeout(say._t); say._t = setTimeout(() => { t.className = 'tst ' + (lvl || 'ok'); }, 3200);
  }

  /* ---- действия ---- */
  let DRAG = null, bound = false;
  const snap = (m) => Math.round(m / 15) * 15;
  function colAt(x) { const C = [...R.querySelectorAll('.dc')]; for (let i = 0; i < C.length; i++) { const r = C[i].getBoundingClientRect(); if (x >= r.left && x < r.right) return i; } return null; }
  function minAt(dc, y) { const r = dc.getBoundingClientRect(); return G.a + (y - r.top) / G.ph; }
  // во время перетаскивания двигаем только сам прямоугольник — без перерисовки окна
  function paintBox(el, day, s, e, label) {
    const D = R.querySelectorAll('.dc'), i = days().findIndex((d) => sameDay(d, day));
    if (!el || !D[i]) return;
    if (el.parentElement !== D[i]) D[i].appendChild(el);
    el.style.top = ((s - G.a) * G.ph) + 'px'; el.style.height = Math.max(14, (e - s) * G.ph - 1) + 'px';
    el.style.left = '2px'; el.style.width = 'calc(100% - 4px)';
    if (label != null) el.firstChild.nodeValue = label;
  }
  function onDown(e) {
    if (e.button !== 0 || UI.view !== 'week') return;
    const t = e.target;
    if (t.closest('#cd') || t.closest('#ifo')) return;
    if (e.target.id === 'ov') { if (!UI.card) close(); return; }   // клик по затемнению вокруг окна (черновик записи так не теряется)
    const evEl = t.closest('[data-ev]');
    if (evEl) {
      e.preventDefault();
      const k = evEl.dataset.ev, i = k.indexOf('|'), x = (UI.events[k.slice(0, i)] || []).find((y) => y.id === k.slice(i + 1)); if (!x) return;
      const rc = evEl.getBoundingClientRect(), dc = evEl.parentElement;
      const rz = x.ours && e.clientY > rc.bottom - 7;
      DRAG = { mode: x.ours ? (rz ? 'evrz' : 'evmv') : 'evclick', key: k, ev: x, el: evEl, day: new Date(x.s), s: minOf(x.s), e: minOf(x.e) || 1440, off: minAt(dc, e.clientY) - minOf(x.s), x0: e.clientX, y0: e.clientY, moved: false };
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp, { once: true });
      return;
    }
    const sel = t.closest('#sel'), dc = t.closest('.dc');
    if (!dc && !sel) return;
    e.preventDefault(); UI.info = null;
    if (sel) {
      const m = minAt(sel.parentElement, e.clientY);
      DRAG = { mode: t.dataset.rz ? 'rz' : 'mv', off: m - UI.sel.s, len: UI.sel.e - UI.sel.s, x0: e.clientX, y0: e.clientY, moved: false };
    } else {
      const di = +dc.dataset.d, m = Math.max(G.a, Math.min(G.b - 15, Math.floor(minAt(dc, e.clientY) / 15) * 15));
      const cal = UI.sel && UI.sel.cal ? UI.sel.cal : defaultCal();
      UI.sel = { day: days()[di], s: m, e: Math.min(m + UI.cfg.dur, 1440), cal };
      if (!UI.card) UI.card = newCard(cal);
      UI.card.err = '';
      if (wantsScan(UI.card)) loadScan(UI.sel.day);
      paint();
      DRAG = { mode: 'new', m0: m, x0: e.clientX, y0: e.clientY, moved: false };
    }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp, { once: true });
  }
  function onMove(e) {
    if (!DRAG) return;
    if (Math.abs(e.clientY - DRAG.y0) + Math.abs(e.clientX - DRAG.x0) > 4) DRAG.moved = true;
    if (!DRAG.moved || DRAG.mode === 'evclick') return;
    if (DRAG.mode === 'evmv' || DRAG.mode === 'evrz') {
      const D = R.querySelectorAll('.dc'), di0 = days().findIndex((d) => sameDay(d, DRAG.day)), dc = D[di0] || D[0], m = minAt(dc, e.clientY);
      const len = DRAG.e - DRAG.s;
      if (DRAG.mode === 'evrz') DRAG.e = Math.min(1440, Math.max(DRAG.s + 15, snap(m)));
      else { const di = colAt(e.clientX); if (di != null) DRAG.day = days()[di]; const ns = Math.max(0, Math.min(1440 - len, snap(m - DRAG.off))); DRAG.s = ns; DRAG.e = ns + len; }
      DRAG.el.classList.add('drag');
      paintBox(DRAG.el, DRAG.day, DRAG.s, DRAG.e);
      const tt = DRAG.el.querySelector('.t'); if (tt) tt.textContent = fmtM(DRAG.s) + '–' + fmtM(DRAG.e);
      return;
    }
    const s = UI.sel, D = R.querySelectorAll('.dc'), di0 = days().findIndex((d) => sameDay(d, s.day)), dc = D[di0]; if (!dc) return;
    const m = minAt(dc, e.clientY);
    if (DRAG.mode === 'new') { const a = DRAG.m0, b = Math.max(a + 15, snap(m)); s.s = a; s.e = Math.min(b, 1440); }
    else if (DRAG.mode === 'rz') s.e = Math.min(1440, Math.max(s.s + 15, snap(m)));
    else { const di = colAt(e.clientX); if (di != null) s.day = days()[di]; const ns = Math.max(0, Math.min(1440 - DRAG.len, snap(m - DRAG.off))); s.s = ns; s.e = ns + DRAG.len; }
    const el = R.getElementById('sel');
    paintBox(el, s.day, s.s, s.e, fmtM(s.s) + '–' + fmtM(s.e) + (UI.card && UI.card.name ? ' · ' + UI.card.name : ''));
    if (el) { const st = selState(); el.classList.toggle('bad', st.bad); el.classList.toggle('warn', !st.bad && st.warn); }
  }
  function onUp() {
    window.removeEventListener('pointermove', onMove);
    const d = DRAG; DRAG = null;
    if (d && (d.mode === 'evmv' || d.mode === 'evrz' || d.mode === 'evclick')) {
      if (!d.moved || d.mode === 'evclick') { UI.info = { key: d.key, ev: d.ev }; paint(); return; }
      moveEvent(d.ev, d.day, d.s, d.e); return;
    }
    if (d && UI.sel && wantsScan(UI.card)) loadScan(UI.sel.day);
    paint();
  }
  // перенос / растягивание своей записи: сразу на экране, затем в Google; не вышло — вернуть как было
  async function moveEvent(x, day, s, e) {
    const ns = at(day, s), ne = at(day, e);
    if (+ns === +x.s && +ne === +x.e) { paint(); return; }
    const old = Object.assign({}, x), key = x.cal + '|' + x.id, generation = bridgeGeneration;
    const cl = clashes(x.cal, day, s, e, x.id), sh = inShift(x.cal, day, s, e);
    putEvent(Object.assign({}, x, { s: ns, e: ne }), x.id);
    UI.flash = x.id; UI.info = null; paint();
    const r = await PRV().update({ cal: x.cal, id: x.id, s: ns, e: ne });
    if (generation !== bridgeGeneration) return;
    if (!r.ok) {
      putEvent(old, x.id);
      await refreshAfterWrite(r, x.cal);
      if (generation !== bridgeGeneration) return;
      UI.info = { key, ev: (UI.events[x.cal] || []).find(y => y.id === x.id) || old, msg: ['bad', r.error || 'Не удалось перенести'] };
      paint(); return;
    }
    putEvent(r.event, x.id);
    const msg = cl.length ? ['warn', 'Перенесено. Накладывается: ' + cl.map((y) => y.title).join('; ')] : !sh && hasWeek(x.cal) ? ['warn', 'Перенесено вне смены врача'] : ['ok', 'Перенесено: ' + dateLine(day, s, e)];
    if (UI.last && UI.last.id === x.id) { UI.last.s = r.event.s; UI.last.e = r.event.e; }
    UI.info = { key, ev: r.event, msg, created: false };
    paint();
  }

  function reviewedSlot(c,s,st){
    return JSON.stringify([s.cal,+s.day,s.s,s.e,c.name,c.pid,c.tel,c.spec,whatText(c),st.shOk,
      ...[...st.cl,...st.scan].map(x=>JSON.stringify([x.cal,x.id,+x.s,+x.e,x.title])).sort()]);
  }
  async function save() {
    const c = UI.card, s = UI.sel, generation = bridgeGeneration; if (!c || !s || c.busy) return;
    const review=c.assistant && reviewedSlot(c,s,selState());
    if(c.assistant && ['checking','unknown','saved'].includes(outcomes.get(c.reqId)?.status)){
      c.err='Сначала сверьте результат предыдущей отправки в календаре.'; paint(); return;
    }
    c.busy = true; c.err = ''; paint();
    try {
      await loadWeek(true);   // свежие записи — предупреждение о наложении по актуальным данным
      if (wantsScan(c)) { UI.scan[at(s.day, 0).getTime()] = null; await loadScan(s.day); }
      if (generation !== bridgeGeneration || UI.card !== c || UI.sel !== s) return;
      const st = selState();
      if(c.assistant){
        if(UI.err || !writable().some(r=>r.id===s.cal) || !c.name.trim() ||
           (wantsScan(c)&&!UI.scan[at(s.day,0).getTime()]?.t))
          throw Error('Не удалось проверить расписание. Обновите календарь.');
        if(at(s.day,s.s)<=Date.now() || st.scan.length)throw Error('Проверьте время записи и доступность сканера.');
        if(review!==reviewedSlot(c,s,st))throw Error('Данные изменились. Проверьте форму перед записью.');
      }
      const d = UI.ctx && UI.ctx.doctor, r = resById(s.cal) || {};
      const pid = c.pid && c.name.trim() === String(c.pname || '').trim() ? c.pid : '';
      const title = titleOf(c), colorId = c.spec ? (r.scol || {})[c.spec] || '' : '';
      const submittedCal=s.cal;
      outcome(c,'checking',submittedCal);
      const res = await PRV().create({ cal: s.cal, s: at(s.day, s.s), e: at(s.day, s.e), title, patientId: pid, by: d ? d.name : '', reqId: c.reqId, colorId,
        description: 'Записано через SQNS' + (d && d.name ? ' · ' + d.name : '') + (c.spec ? ' · ' + specName(c.spec) : '') });
      if (generation !== bridgeGeneration) return;
      outcome(c,res.ok?'saved':['rejected','no_access','bad_range','bad_title','scope'].includes(res.code)?'rejected':'unknown',submittedCal);
      await refreshAfterWrite(res, s.cal);
      if (generation !== bridgeGeneration) return;
      c.busy = false;
      if (!res.ok) { c.err = res.error; paint(); return; }
      putEvent(res.event);
      if (wantsScan(c)) { const k = at(s.day, 0).getTime(); if (UI.scan[k]) UI.scan[k].ev.push(res.event); }
      UI.last = { id: res.event.id, cal: s.cal, calName: r.name, s: res.event.s, e: res.event.e, title, patient: c.name.trim(), tel: telDigits(c.tel), what: whatText(c).trim(), patientId: pid, spec: c.spec || '' };
      UI.flash = res.event.id; UI.sel = null; UI.card = null;
      UI.info = { key: s.cal + '|' + res.event.id, ev: res.event, created: true, msg: st.warn ? ['warn', st.scan.length ? 'Сканер в это время занят у другого врача' : st.cl.length ? 'Запись накладывается на другую' : 'Запись вне смены врача'] : null };
      persistChecked();
      say('Записано: ' + r.name + ', ' + dateLine(s.day, s.s, s.e), 'ok');
    } catch (e) {
      if(outcomes.get(c.reqId)?.status==='checking')outcome(c,'unknown',s.cal);
      c.busy = false; c.err = String((e && e.message) || e); }
    paint();
  }
  // талон — отдельный модуль (позже): SQNSMZ_TICKET.print(запись)
  function ticket(appt) {
    const T = globalThis.SQNSMZ_TICKET;
    if (T && typeof T.print === 'function') { try { T.print(appt); } catch (e) { say('Талон: ' + ((e && e.message) || e), 'bad'); } return; }
    say('Печать талонов подключим отдельным модулем', 'warn');
  }
  async function reconnect() {
    if (reconnecting) return;
    reconnecting = true; UI.err = ''; paint();
    try {
      const result = await PRV().reconnect();
      if (!result.ok && !UI.stat?.configured) UI.err = result.error;
    } finally {
      reconnecting = false; paint();
    }
  }
  function onClick(e) {
    const a = e.target.closest('[data-a]'), k = a && a.dataset.a;
    const c = UI.card;
    if (k === 'close') return close();
    if (k === 'today') { UI.week = monday(new Date()); UI.sel = null; UI.card = null; UI.scrolled = false; loadWeek(false).then(paint); paint(); return; }
    if (k === 'prev' || k === 'next') { UI.week = addDays(UI.week, k === 'prev' ? -7 : 7); UI.info = null; if (UI.sel) { UI.sel.day = addDays(UI.sel.day, k === 'prev' ? -7 : 7); } loadWeek(false).then(paint); paint(); return; }
    if (k === 'reload') { reload(true); return; }
    if (k === 'ticket-settings') { const overlay = R.getElementById('root');
      UI.open = false; overlay.style.display = 'none';
      globalThis.SQNSMZ_TICKET.settings(() => { UI.open = true; overlay.style.display = ''; });
      return; }
    if (k === 'settings') { applyDefaults(); SET = null; UI.view = 'settings'; UI.sel = null; UI.card = null; UI.info = null; paint(); return; }
    if (k === 'setcancel') { SET = null; UI.view = 'week'; paint(); return; }
    if (k === 'setsave') { saveSettings(); return; }
    if (k === 'ph0') { R.querySelectorAll('textarea[data-ph]').forEach((t) => { t.value = (PHRASES0[t.dataset.ph] || []).join('\n'); }); return; }
    if (k === 'bridge') { PRV().settings(); return; }
    if (k === 'reconnect') { reconnect(); return; }
    if (k === 'all') { resources().forEach((r) => UI.checked.add(r.id)); persistChecked(); loadWeek(false).then(paint); paint(); return; }
    if (k === 'cclose') { UI.card = null; UI.sel = null; paint(); return; }
    if (k === 'iclose') { UI.info = null; paint(); return; }
    if (k === 'save') { if(!c?.assistant || e.isTrusted)save(); return; }
    if (k === 'ticket') {
      const s = UI.sel; if (!s || !c) return;
      ticket({ cal: s.cal, calName: (resById(s.cal) || {}).name, s: at(s.day, s.s), e: at(s.day, s.e), title: titleOf(c), patient: c.name.trim(), tel: telDigits(c.tel), what: whatText(c).trim(), patientId: c.pid, draft: true });
      return;
    }
    if (k === 'patx') { UI.pat = null; UI.ps = { q: '', list: null, busy: false, err: '' }; if (UI.card) { UI.card.name = ''; UI.card.tel = ''; UI.card.pid = ''; UI.card.pname = ''; } paint(); return; }
    if (k === 'again' && UI.info) { const p = patOf(UI.info.ev); if (p) { setPat(p); UI.info = null; say('Пациент выбран: ' + p.short + '. Нажмите на свободное время', 'ok'); paint(); } return; }
    if (k === 'edit' && UI.info) { UI.info.edit = editStart(UI.info.ev); UI.info.cp = false; UI.info.del = false; UI.info.msg = null; paint(); return; }
    if (k === 'edno' && UI.info) { UI.info.edit = null; paint(); return; }
    if (k === 'edyes' && UI.info && UI.info.edit && !UI.info.edit.busy) { editSave(); return; }
    if (UI.info?.busy) return;
    if (k==='transfer' && UI.info) { UI.info.cp = !UI.info.transfer || !UI.info.cp; UI.info.transfer=UI.info.cp; paint(); return; }
    if (k==='transferCancel' && UI.info) { UI.info.transfer=false; UI.info.destination=null; paint(); return; }
    if (k==='transferYes' && UI.info?.destination) { transferEvent(UI.info); return; }
    if (k === 'copyto' && UI.info) { UI.info.destination=null; UI.info.cp = UI.info.transfer || !UI.info.cp; UI.info.transfer=false; paint(); return; }
    const cpto = e.target.closest('[data-cpto]');
    if (cpto && UI.info?.transfer) { UI.info.destination=cpto.dataset.cpto; UI.info.cp=false; paint(); return; }
    if (cpto && UI.info) { copyTo(UI.info.ev, cpto.dataset.cpto); return; }
    if (k === 'delask' && UI.info) { UI.info.del = true; paint(); return; }
    if (k === 'delno' && UI.info) { UI.info.del = false; paint(); return; }
    if (k === 'delyes' && UI.info) { delEvent(UI.info.ev); return; }
    if (k === 'ticket-ev' && UI.info) { const x = UI.info.ev; ticket(UI.last && UI.last.id === x.id ? UI.last : { cal: x.cal, calName: (resById(x.cal) || {}).name, s: x.s, e: x.e, title: x.title, patient: (patOf(x) || {}).full, patientId: x.ours ? x.patient : '', existing: true }); return; }
    if (k === 'comp' && c) { c.comp = !c.comp; c.pick = null; paint(); return; }
    if (k === 'pkno' && c) { c.pick = null; paint(); return; }
    if (k === 'pkok' && c && c.pick) { const f = parsePhrase(phrases()[c.pick.tab][c.pick.i]); UI.lastTeeth = c.pick.teeth.slice(); addPart({ t: f.t, teeth: sortT(c.pick.teeth) }, c.pick.tab); c.pick = null; paint(); return; }
    const pk = e.target.closest('[data-pick]');
    if (pk && UI.ps.list) { const x = UI.ps.list[+pk.dataset.pick]; if (x) { const full = [x.ln, x.fn, x.pn].filter(Boolean).join(' ') || x.full || '';
      const w = full.split(/\s+/); setPat({ id: String(x.id), full, short: w[0] + (w.length > 1 ? ' ' + w.slice(1, 3).map((y) => y[0] + '.').join(' ') : ''), tel: x.tel || '' }); paint(); } return; }
    // настройки: выбор цвета
    const cpb = e.target.closest('[data-cpk]');
    if (cpb) { if (UI.view === 'settings' && SET) readSettings(); CP = CP === cpb.dataset.cpk ? null : cpb.dataset.cpk; paint(); return; }
    const cpv = e.target.closest('[data-cpv]');
    if (cpv) { const v = cpv.dataset.cpv, i = v.lastIndexOf('|'), key = v.slice(0, i), val = v.slice(i + 1); CP = null;
      if (key === 'ev') { if (UI.info && UI.info.edit) UI.info.edit.color = val; paint(); return; }
      if (!SET || SET.busy) return;
      readSettings();
      const [kind, id, spec] = key.split('|');
      const entry = SET.cfg.cals[id] ||= {};
      if (kind === 'color') {
        if (val) entry.color = val; else delete entry.color;
      } else if (kind === 'sc') {
        const colors = entry.scol ||= {};
        if (val) colors[spec] = val; else delete colors[spec];
      }
      paint(); return; }
    if (CP) { if (UI.view === 'settings' && SET) readSettings(); CP = null; paint(); }
    // настройки: разделы врача — несколько кнопок; при изменении — перерисовать (появятся цвета разделов)
    const spb = e.target.closest('[data-sp]');
    if (spb && UI.view === 'settings') { spb.classList.toggle('on'); readSettings(); paint(); return; }
    const only = e.target.closest('[data-only]');
    if (only) { e.stopPropagation(); UI.checked = new Set([only.dataset.only]); persistChecked(); if (UI.sel) UI.sel.cal = defaultCal(); loadWeek(false).then(paint); paint(); return; }
    // галочка — показать / скрыть календарь
    const vis = e.target.closest('[data-vis]');
    if (vis) { const id = vis.dataset.vis; if (UI.checked.has(id)) UI.checked.delete(id); else UI.checked.add(id); persistChecked();
      if (UI.sel && !UI.checked.has(UI.sel.cal)) setSelCal(defaultCal()); loadWeek(false).then(paint); paint(); return; }
    // имя врача — записывать к нему (скрытого — заодно показать); календарь только для просмотра — просто показать / скрыть
    const cr = e.target.closest('[data-cal]');
    if (cr) { const id = cr.dataset.cal, r = resById(id) || {};
      if (!r.write) { if (UI.checked.has(id)) UI.checked.delete(id); else UI.checked.add(id); }
      else { const prev = defaultCal();   // был виден только выбранный врач — смотрим только нового (остальных включают галочками)
        if (prev && prev !== id && UI.checked.size === 1 && UI.checked.has(prev)) UI.checked.delete(prev);
        UI.target = id; UI.checked.add(id); if (UI.sel) setSelCal(id); }
      persistChecked(); loadWeek(false).then(paint); paint(); return; }
    const du = e.target.closest('[data-dur]');
    if (du && UI.sel) { UI.sel.e = Math.min(1440, UI.sel.s + +du.dataset.dur); paint(); return; }
    const spc = e.target.closest('[data-spec]');
    if (spc && c) { c.spec = spc.dataset.spec; c.tab = c.spec; c.plan = false; c.pick = null; paint(); return; }
    const tab = e.target.closest('[data-tab]');
    if (tab && c) { if (tab.dataset.tab === 'plan') c.plan = true; else { c.plan = false; c.tab = tab.dataset.tab; } c.pick = null; paint(); return; }
    const ph = e.target.closest('.ph[data-ph]');
    if (ph && c) {
      const i = +ph.dataset.ph, f = parsePhrase(phrases()[c.tab][i]);
      if (f.teeth) { c.pick = { tab: c.tab, i, teeth: UI.lastTeeth.slice() }; paint(); return; }
      if (f.jaw) { c.pick = null; JAWQ = { t: f.t, tab: c.tab }; jawAsk(); return; }
      addPart({ t: f.t, teeth: [] }, c.tab); if (SCAN_RE.test(f.t)) loadScan(UI.sel.day); paint(); return;
    }
    const th = e.target.closest('[data-th]');
    if (th && c && c.pick) { const t = th.dataset.th, T = c.pick.teeth; c.pick.teeth = T.includes(t) ? T.filter((x) => x !== t) : T.concat(t); paint(); return; }
    const jw = e.target.closest('[data-jaw]');
    if (jw && c && JAWQ) { addPart({ t: JAWQ.t, teeth: [], jaw: jw.dataset.jaw }, JAWQ.tab); JAWQ = null; paint(); return; }
    const rm = e.target.closest('[data-rmp]');
    if (rm && c) { c.parts.splice(+rm.dataset.rmp, 1); paint(); return; }
    const pl = e.target.closest('[data-plan]');
    if (pl && c) { const [pi, si] = pl.dataset.plan.split(':').map(Number), st = ((UI.ctx.plans[pi] || {}).stages || [])[si]; if (st) addPart({ t: st.text, teeth: [] }); paint(); }
  }
  // челюсть: маленький выбор прямо в карточке
  let JAWQ = null;
  function jawAsk() {
    const cp = R.querySelector('.cp'); if (!cp) return;
    const d = document.createElement('div'); d.className = 'pk';
    d.innerHTML = '<div class="pkh"><span>' + esc(JAWQ.t) + '</span></div><div class="jb"><button class="b bs" data-jaw="верх">Верх</button><button class="b bs" data-jaw="низ">Низ</button><button class="b bs" data-jaw="верх и низ">Обе</button></div>';
    cp.appendChild(d);
  }
  let PQT = null, PQA = null;
  function onInput(e) {
    if (e.target.dataset.ed && UI.info && UI.info.edit) { UI.info.edit[e.target.dataset.ed] = e.target.value; return; }
    if (e.target.dataset.pq) {   // поиск пациента в SQNS — как в «Пациенте»
      UI.ps.q = e.target.value; UI.ps.list = null; UI.ps.err = ''; clearTimeout(PQT);
      const q = UI.ps.q.trim(); if (!q) { paint(); return; }
      PQT = setTimeout(async () => {
        if (PQA) PQA.abort(); PQA = new AbortController(); const my = q;
        try { const L = await API.findPatients(q, PQA.signal); if (UI.ps.q.trim() !== my) return; UI.ps.list = (L || []).slice(0, 12); UI.ps.short = !(L || []).length && (/^[\d\s()+-]+$/.test(q) ? q.replace(/\D/g, '').length < 3 : q.length < 2); }
        catch (er) { if (er && er.name === 'AbortError') return; UI.ps.err = String((er && er.message) || er); UI.ps.list = []; }
        paint();
      }, 350);
      paint(); return;
    }
    const f = e.target.dataset.f, c = UI.card; if (!f || !c) return;
    if (f === 'name') { c.name = e.target.value; const el = R.getElementById('sel'); if (el && UI.sel) el.firstChild.nodeValue = fmtM(UI.sel.s) + '–' + fmtM(UI.sel.e) + (c.name ? ' · ' + c.name : ''); refreshSave(); }
    else if (f === 'tel') c.tel = e.target.value;
    else if (f === 'what') { c.what = e.target.value; c.manual = true; c.parts = []; }
  }
  // выбрать пациента для записи (из поиска или «Записать ещё»); открытая карточка тоже переходит на него
  // врач открытой карточки записи (раздел и фразы — по новому врачу)
  function setSelCal(id) {
    if (!UI.sel || !id) return; UI.sel.cal = id;
    if (UI.card) { const r = resById(id) || {}; UI.card.tab = null; UI.card.spec = (r.specs || [])[0] || null; UI.card.plan = false; UI.card.pick = null; }
  }
  function setPat(p) {
    UI.pat = p; UI.ps = { q: '', list: null, busy: false, err: '' };
    if (UI.card) { UI.card.name = p.full; UI.card.tel = p.tel || ''; UI.card.pid = p.id || ''; UI.card.pname = p.full; }
  }
  // удалить запись: сразу с экрана, затем в Google; не вышло — вернуть
  async function delEvent(x) {
    const info = UI.info, generation = bridgeGeneration;
    UI.info.busy = true; paint();
    const r = await PRV().remove({ cal: x.cal, id: x.id, force: !x.ours });
    if (generation !== bridgeGeneration) return;
    await refreshAfterWrite(r, x.cal);
    if (generation !== bridgeGeneration) return;
    if (!r.ok) { if (UI.info === info) { info.busy = false; info.del = false; info.msg = ['bad', r.error || 'Не удалось удалить']; paint(); } return; }
    Object.keys(CACHE[x.cal] || {}).forEach((w) => { const c = CACHE[x.cal][w]; c.ev = c.ev.filter((y) => y.id !== x.id); });
    Object.values(UI.scan).forEach((c) => { if (c && c.ev) c.ev = c.ev.filter((y) => y.id !== x.id); });
    fromCache(); UI.info = null; say('Запись удалена', 'ok'); paint();
  }
  function refreshSave() { const b = R.querySelector('[data-a="save"]'), c = UI.card; if (b && c) b.disabled = !(writable().length && UI.sel.cal && c.name.trim() && !selState().bad && !c.busy); }
  function onChange(e) {
    if (e.target.dataset.allv) {   // все врачи, кроме выбранного для записи
      const tg = defaultCal(), L = resources().filter((r) => r.id !== tg);
      if (e.target.checked) L.forEach((r) => UI.checked.add(r.id)); else L.forEach((r) => UI.checked.delete(r.id));
      if (tg) UI.checked.add(tg);
      persistChecked(); if (UI.sel && !UI.checked.has(UI.sel.cal)) setSelCal(defaultCal()); loadWeek(false).then(paint); paint(); return;
    }
    if (e.target.dataset.dark) { UI.dark = e.target.checked; ls.set('dark', UI.dark); paint(); return; }
    if (UI.view === 'settings' && e.target.dataset.s === 'show') { readSettings(); paint(); return; }
    const f = e.target.dataset.f, c = UI.card; if (!c) return;
    if (f === 'cal') { UI.target = e.target.value; setSelCal(e.target.value); paint(); }
    if (f === 'scan') { setScan(e.target.checked); paint(); }
    if (f === 'what') { if (wantsScan(c)) loadScan(UI.sel.day); paint(); }
    if (f === 'name') paint();
  }
  function bindRoot() {
    const root = R.getElementById('root');
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    window.addEventListener('resize', () => { if (UI.open) paint(); });
  }

  globalThis.SQNSMZ_SCHED = {
    init(api) { API = Object.assign(API, api || {}); },
    open: opts=>open(opts), close, assistant, calendarColor:gHex, isOpen: () => UI.open,
    status: bridgeStatus,
    receptionDoctor: () => API.doctor(),
    async receptionDay(doctor, day) {
      const provider = PRV();
      if (!(await provider.status()).configured) throw Error('Настройте мост Google Календаря в модуле «Запись»');
      const end = new Date(day); end.setDate(end.getDate() + 1);
      const cacheKey = 'receptionCalendars.' + doctor.eid;
      const previous = ls.get(cacheKey,null);
      const early = Array.isArray(previous) && previous.length ? provider.list(previous,day,end,true).catch(()=>null) : null;
      const boot = await provider.boot();
      if (!boot.cfg.ok) throw Error('Не удалось получить общие настройки смен');
      const cfg = Object.assign(normCfg(boot.cfg.data), legacyDefaults(null));
      const calendars = resources(boot.cals, cfg).filter(c => c.emp && String(c.emp) === String(doctor.eid));
      if (!calendars.length) throw Error('В настройках «Записи» укажите календарь этого врача');
      const ids = calendars.map(c=>c.id).sort();
      ls.set(cacheKey,ids);
      const reusable = JSON.stringify(previous) === JSON.stringify(ids) && await early;
      const data = reusable || await provider.list(ids,day,end,true);
      const events = calendars.flatMap(c => (data[c.id] || []).map(x => ({
        ...x, shifts: shiftsOf(c.id, day, cfg), notes: cfg.cals[c.id].reception || {},
        patientInfo: x.patient ? patOf(x) || { id: x.patient, full: x.title } : null,
      }))).sort((a,b) => a.s - b.s || a.title.localeCompare(b.title, 'ru'));
      const shifts = calendars.map(c => shiftsOf(c.id, day, cfg));
      return {events, shifts: shifts.includes(null) ? null : shifts.flat(), clinic: cfg.shifts.map(s => [toMin(s.from), toMin(s.to)])};
    },
    async receptionEdit(cal, change) {
      const provider = PRV();
      for (let attempt = 0; attempt < 3; attempt++) {
        const previous = await provider.config();
        if (!previous.ok) throw Error(previous.error);
        const cfg = previous.data;
        if (!cfg || !cfg.cals || !cfg.cals[cal]) throw Error('Календарь больше не настроен');
        const notes = cfg.cals[cal].reception || {};
        for (const [key, val] of Object.entries(notes)) if (val.until && val.until < Date.now()) delete notes[key];
        change(notes);
        cfg.cals[cal].reception = notes;
        const saved = await provider.saveConfig(cfg, previous.rev);
        if (saved.ok) return notes;
        if (saved.code !== 'conflict') throw Error(saved.error);
      }
      throw Error('Расписание менялось на другом компьютере. Обновите список.');
    },
    async syncTicket(next) {
      const provider=PRV();
      if ((await provider.status()).mode!=='server') return;
      const previous=await provider.config();
      if (!previous.ok) throw Error(previous.error);
      const cfg=previous.data;
      const {phoneOn,phone,extra,note}=next;
      cfg.ticket={phoneOn,phone,extra,note};
      for (const [id,c] of Object.entries(cfg.cals)) c.ticketShow=next.show['cal:'+id]!==false;
      const result=await provider.saveConfig(cfg,previous.rev);
      if (!result.ok) throw Error(result.error);
      if (UI.open || UI.cals.length) { UI.cfg=normCfg(cfg); UI.rev=result.rev; }
    },
    ticketCalendars: resources,
    async loadTicketCalendars() {
      const status = await PRV().status();
      if (!status.configured) throw Error('Нет связи с календарями');
      if (UI.cals.length) return resources();
      const b = await PRV().boot();
      return resources(b.cals, normCfg(b.cfg.ok ? b.cfg.data : ls.get('cfg', null)));
    },
    lastAppointment: () => UI.last || null,
    PROVIDERS,
    _test: { UI, CACHE, geo: () => G, layout, shiftsOf, inShift, partsText, parsePhrase, telDigits, normCfg, suggestEmp, isoLocal, monday, titleOf, evParts, addPart, specsOf, defaultChecked, readCalPrefs, persistChecked },
  };
})();
