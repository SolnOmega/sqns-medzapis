/* SQNS · Помощник медзаписи — ЛИЧНЫЕ НАСТРОЙКИ СОТРУДНИКА.
 * Синхронизируются с /api/server/v1/preferences через мост gcal-server.js.
 * Без привязки к ОМЕГЕ или без связи с сервером работают локально в этом браузере.
 * Настройки «Календарь» и «Ассистент» на ПК независимы от настроек в приложении на телефоне.
 */
(function () {
  'use strict';

  const SYNC_INTERVAL = 60000;
  const LAST_CAL_DEBOUNCE = 1200;
  const SERVER_KEY = 'sqnsmz.serverAddresses';
  const LOCAL_PREFIX = 'sqnsmz.userPrefs.local.v1.';
  const LOCAL_TPL_PREFIX = 'sqnsmz.userPrefs.tpl.v1.';
  const LOCAL_REC_PREFIX = 'sqnsmz.userPrefs.rec.v1.';
  const TEMPLATE_FEATURE_KEYS = ['ther', 'surg', 'ortho'];
  const REC_CATEGORIES = [['ther', 'Терапия'], ['surg', 'Хирургия'], ['ortho', 'Ортопедия']];
  const EMP_RE = /^[0-9]{1,14}$/;
  const INSTANCE_RE = /^[a-f0-9]{32}$/;

  const DEFAULT_CAL = {
    skin: 'google',
    nonWorkingOverlay: 'bright',
    startupMode: 'last',
    startupCalendarIds: [],
    lastCalendarIds: [],
  };
  const DEFAULT_REC = {
    enabledCategories: { ther: true, surg: true, ortho: true },
    favorites: [],
    templateDefaults: {},
  };
  const STYLE_LABELS = {
    business: 'Деловой',
    neutral: 'Нейтральный',
    friendly: 'Дружелюбный',
    ironic: 'Ироничный',
  };
  const SKIN_LABELS = {
    google: 'Google-календарь',
    medcard: 'Медкарта (МИС)',
    journal: 'Журнал приёма (Бланк)',
    contour: 'Контур (Монитор)',
  };
  const DEFAULT_SKINS = Object.entries(SKIN_LABELS).map(([id, label]) => ({ id, label }));
  const NW_LABELS = { bright: 'Яркая', pale: 'Бледная', off: 'Нет' };
  const STARTUP_LABELS = {
    last: 'Последние использованные',
    custom: 'Выбранные вручную',
    all: 'Все доступные',
  };
  const SECTION_LABELS = {
    script_profile: 'Профиль и панель',
    visit_templates: 'Шаблоны',
    recommendations: 'Рекомендации',
    calendar: 'Календарь',
    assistant: 'Ассистент',
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const normalizeTplMap = (raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) {
        out[k] = clone(v);
      }
    }
    return out;
  };
  const normalizeRecCategories = (raw) => {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const out = {};
    for (const [k] of REC_CATEGORIES) out[k] = src[k] !== false;
    return out;
  };
  const normalizeRecFavorites = (raw) => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set(), out = [];
    for (const item of raw) {
      if (typeof item !== 'string' || !item || item.length > 64 || seen.has(item)) continue;
      seen.add(item);
      out.push(item);
      if (out.length >= 64) break;
    }
    return out;
  };
  const normalizeRecPrefs = (raw) => {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return {
      enabledCategories: normalizeRecCategories(src.enabledCategories),
      favorites: normalizeRecFavorites(src.favorites),
      templateDefaults: normalizeTplMap(src.templateDefaults),
    };
  };
  const cleanIds = (arr) => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set(), out = [];
    for (const item of arr) {
      if (typeof item !== 'string' || !item.length || item.length > 256 || seen.has(item)) continue;
      seen.add(item);
      out.push(item);
      if (out.length >= 64) break;
    }
    return out;
  };
  const normalizeCal = (raw) => {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      skin: Object.hasOwn(SKIN_LABELS, src.skin) ? src.skin : 'google',
      nonWorkingOverlay: Object.hasOwn(NW_LABELS, src.nonWorkingOverlay) ? src.nonWorkingOverlay : 'bright',
      startupMode: Object.hasOwn(STARTUP_LABELS, src.startupMode) ? src.startupMode : 'last',
      startupCalendarIds: cleanIds(src.startupCalendarIds),
      lastCalendarIds: cleanIds(src.lastCalendarIds),
    };
  };

  function hasServerConfigured() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SERVER_KEY) || 'null');
      return !!(parsed && typeof parsed.instance === 'string' && INSTANCE_RE.test(parsed.instance) && (parsed.local || parsed.external));
    } catch { return false; }
  }
  function localCalKey(eid) { return LOCAL_PREFIX + eid; }
  function readLocalCal(eid) {
    if (!eid) return clone(DEFAULT_CAL);
    try { return normalizeCal(JSON.parse(localStorage.getItem(localCalKey(eid)) || 'null')); }
    catch { return clone(DEFAULT_CAL); }
  }
  function writeLocalCal(eid, patch, replace = false) {
    if (!eid) return;
    const base = replace ? clone(DEFAULT_CAL) : readLocalCal(eid);
    const next = normalizeCal({ ...base, ...(patch && typeof patch === 'object' ? patch : {}) });
    try { localStorage.setItem(localCalKey(eid), JSON.stringify(next)); } catch {}
    return next;
  }
  function localTplKey(eid) { return LOCAL_TPL_PREFIX + eid; }
  function readLocalTpl(eid) {
    if (!eid) return {};
    try { return normalizeTplMap(JSON.parse(localStorage.getItem(localTplKey(eid)) || 'null')); }
    catch { return {}; }
  }
  function writeLocalTpl(eid, map) {
    if (!eid) return {};
    const next = normalizeTplMap(map);
    try {
      if (Object.keys(next).length) localStorage.setItem(localTplKey(eid), JSON.stringify(next));
      else localStorage.removeItem(localTplKey(eid));
    } catch {}
    return next;
  }
  function localRecKey(eid) { return LOCAL_REC_PREFIX + eid; }
  function readLocalRec(eid) {
    if (!eid) return clone(DEFAULT_REC);
    try { return normalizeRecPrefs(JSON.parse(localStorage.getItem(localRecKey(eid)) || 'null')); }
    catch { return clone(DEFAULT_REC); }
  }
  function writeLocalRec(eid, raw, replace = false) {
    if (!eid) return clone(DEFAULT_REC);
    const base = replace ? clone(DEFAULT_REC) : readLocalRec(eid);
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const next = normalizeRecPrefs({
      enabledCategories: 'enabledCategories' in src ? src.enabledCategories : base.enabledCategories,
      favorites: 'favorites' in src ? src.favorites : base.favorites,
      templateDefaults: 'templateDefaults' in src ? src.templateDefaults : base.templateDefaults,
    });
    try { localStorage.setItem(localRecKey(eid), JSON.stringify(next)); } catch {}
    return next;
  }

  function bridge(op, fields, timeout = 12000) {
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const finish = (result) => {
        clearTimeout(timer);
        if (typeof window !== 'undefined') window.removeEventListener('message', receive);
        resolve(result);
      };
      const receive = (event) => {
        const reply = event.data;
        if (event.origin === location.origin && reply?.sqnsgc === 'a' && reply.id === id) finish(reply);
      };
      const timer = setTimeout(() => finish({ ok: false, code: 'timeout', error: 'Мост не ответил вовремя.' }), timeout);
      window.addEventListener('message', receive);
      window.postMessage({ sqnsgc: 'q', id, op, ...(fields || {}) }, location.origin);
    });
  }

  let activeEid = '';
  let syncSeq = 0;
  let syncTimer = null;
  let lastCalTimer = null;
  let inFlight = null;
  let draft = null;
  let calList = { loaded: false, loading: false, items: [], error: '' };
  const listeners = new Set();

  function emptyState(eid = '') {
    return {
      eid,
      mode: 'local', // 'local' | 'server' | 'cache' | 'unlinked' | 'upgrade' | 'bridge_upgrade'
      linked: false,
      syncedAt: 0,
      sections: {},
      pendingSections: [],
      conflicts: {},
      error: '',
    };
  }
  let state = emptyState('');

  function notify(extra = {}) {
    const profileSec = state.sections?.script_profile;
    const payload = {
      eid: activeEid,
      mode: state.mode,
      linked: state.linked,
      sections: clone(state.sections),
      pendingSections: [...state.pendingSections],
      conflicts: clone(state.conflicts),
      scriptProfile: profileSec?.effective ? clone(profileSec.effective) : null,
      scriptProfileRev: typeof profileSec?.rev === 'number' ? profileSec.rev : 0,
      ...extra,
    };
    for (const fn of listeners) {
      try { fn(payload); } catch {}
    }
  }
  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function clearTimers() {
    clearTimeout(syncTimer); syncTimer = null;
    clearTimeout(lastCalTimer); lastCalTimer = null;
  }
  function watch() {
    clearTimeout(syncTimer); syncTimer = null;
    if (!activeEid || !hasServerConfigured()) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    syncTimer = setTimeout(() => { void refresh(false); }, SYNC_INTERVAL);
  }

  function setDoctor(eid) {
    const next = eid != null && EMP_RE.test(String(eid)) ? String(eid) : '';
    if (next === activeEid) return;
    clearTimers();
    syncSeq++;
    inFlight = null;
    draft = null;
    calList = { loaded: false, loading: false, items: [], error: '' };
    activeEid = next;
    state = emptyState(next);
    notify();
    if (activeEid && hasServerConfigured()) {
      void refresh(false);
      watch();
    }
  }

  function applyBridgeState(res, eid) {
    if (res.ok && res.linked) {
      state.mode = res.offline ? 'cache' : 'server';
      state.linked = true;
      state.syncedAt = res.syncedAt || Date.now();
      state.sections = res.sections && typeof res.sections === 'object' ? clone(res.sections) : {};
      state.pendingSections = Array.isArray(res.pendingSections) ? [...res.pendingSections] : [];
      state.conflicts = res.conflicts && typeof res.conflicts === 'object' ? clone(res.conflicts) : {};
      state.error = '';
      if (state.sections.calendar?.effective) writeLocalCal(eid, state.sections.calendar.effective, true);
      if (state.sections.visit_templates?.effective) writeLocalTpl(eid, state.sections.visit_templates.effective.defaults);
      if (state.sections.recommendations?.effective) writeLocalRec(eid, state.sections.recommendations.effective, true);
      return;
    }
    if (res.ok && !res.linked) {
      state.mode = 'unlinked';
      state.linked = false;
      state.syncedAt = res.syncedAt || Date.now();
      state.sections = {};
      state.pendingSections = [];
      state.conflicts = res.conflicts && typeof res.conflicts === 'object' ? clone(res.conflicts) : {};
      state.error = '';
      return;
    }
    if (res.code === 'local') {
      state.mode = 'local'; state.linked = false; state.sections = {}; state.pendingSections = []; state.conflicts = {}; state.error = '';
    } else if (res.code === 'bad_op') {
      state.mode = 'bridge_upgrade'; state.linked = false; state.sections = {}; state.pendingSections = []; state.conflicts = {}; state.error = '';
    } else if (res.code === 'upgrade') {
      state.mode = 'upgrade'; state.linked = false; state.sections = {}; state.pendingSections = []; state.conflicts = {}; state.error = '';
    } else {
      state.mode = state.linked ? 'cache' : 'local';
      state.error = res.error || '';
    }
  }

  async function refresh(force = false) {
    if (!activeEid) return null;
    const eid = activeEid, seq = syncSeq;
    if (!hasServerConfigured()) {
      state = { ...emptyState(eid), mode: 'local' };
      notify();
      return { ok: true, localOnly: true };
    }
    if (!force && inFlight && inFlight.seq === seq && inFlight.eid === eid) return inFlight.promise;
    const promise = (async () => {
      try {
        if (!state.linked && !state.syncedAt) {
          const peek = await bridge('prefsPeek', { employeeId: eid }, 600);
          if (seq !== syncSeq || eid !== activeEid) return null;
          if (peek.ok) {
            applyBridgeState({ ...peek, offline: true }, eid);
            notify({ source: 'peek' });
          }
        }
        const res = await bridge('prefsGet', { employeeId: eid }, 12000);
        if (seq !== syncSeq || eid !== activeEid) return null;
        applyBridgeState(res, eid);
        notify({ source: state.mode });
        return res;
      } finally {
        if (inFlight?.promise === promise) inFlight = null;
        if (seq === syncSeq) watch();
      }
    })();
    inFlight = { seq, eid, promise };
    return promise;
  }

  function sectionVisible(sec) {
    if (sec === 'profile' || sec === 'script_profile' || sec === 'templates' || sec === 'visit_templates' || sec === 'session') return true;
    if (sec === 'calendar') return state.linked ? !!state.sections?.calendar : true;
    if (sec === 'recommendations') return state.linked ? !!state.sections?.recommendations : true;
    if (sec === 'assistant') return !!(state.linked && state.sections?.assistant);
    return false;
  }

  function calendarPrefs(eid = activeEid) {
    const id = eid != null && EMP_RE.test(String(eid)) ? String(eid) : activeEid;
    if (id && id === activeEid && state.linked && state.sections?.calendar?.effective) {
      return normalizeCal(state.sections.calendar.effective);
    }
    return readLocalCal(id);
  }

  function templateDefaults(eid = activeEid) {
    const id = eid != null && EMP_RE.test(String(eid)) ? String(eid) : activeEid;
    if (id && id === activeEid && state.linked && state.sections?.visit_templates?.effective) {
      return normalizeTplMap(state.sections.visit_templates.effective.defaults);
    }
    return readLocalTpl(id);
  }

  function templateDefaultsFor(scnId, eid = activeEid) {
    if (!scnId || typeof scnId !== 'string') return null;
    const all = templateDefaults(eid);
    return all[scnId] ? clone(all[scnId]) : null;
  }

  function recPrefs(eid = activeEid) {
    const id = eid != null && EMP_RE.test(String(eid)) ? String(eid) : activeEid;
    if (id && id === activeEid && state.linked && state.sections?.recommendations?.effective) {
      return normalizeRecPrefs(state.sections.recommendations.effective);
    }
    return readLocalRec(id);
  }

  async function saveRecCategories(enabledCategories) {
    const normalized = normalizeRecCategories(enabledCategories);
    if (activeEid) writeLocalRec(activeEid, { enabledCategories: normalized });
    return saveSection('recommendations', { enabledCategories: normalized });
  }

  async function toggleRecFavorite(templateId) {
    if (!templateId || typeof templateId !== 'string') return { ok: false, code: 'invalid', error: 'Не указан шаблон.' };
    const current = recPrefs(activeEid);
    const set = new Set(current.favorites);
    if (set.has(templateId)) set.delete(templateId);
    else set.add(templateId);
    const favorites = normalizeRecFavorites([...set]);
    if (activeEid) writeLocalRec(activeEid, { favorites });
    return saveSection('recommendations', { favorites });
  }

  async function saveRecTemplateDefaults(templateId, stateObj) {
    if (!templateId || typeof templateId !== 'string') return { ok: false, code: 'invalid', error: 'Не указан шаблон.' };
    const next = clone(recPrefs(activeEid).templateDefaults);
    if (stateObj && typeof stateObj === 'object' && !Array.isArray(stateObj) && Object.keys(stateObj).length) {
      next[templateId] = clone(stateObj);
    } else {
      delete next[templateId];
    }
    if (activeEid) writeLocalRec(activeEid, { templateDefaults: next });
    return saveSection('recommendations', { templateDefaults: next });
  }

  async function resetRecTemplateDefaults(templateId) {
    if (!templateId || typeof templateId !== 'string') return { ok: false, code: 'invalid', error: 'Не указан шаблон.' };
    const next = clone(recPrefs(activeEid).templateDefaults);
    delete next[templateId];
    if (activeEid) writeLocalRec(activeEid, { templateDefaults: next });
    return saveSection('recommendations', { templateDefaults: next });
  }

  async function resetAllRecPrefs() {
    if (activeEid) writeLocalRec(activeEid, DEFAULT_REC, true);
    return resetSection('recommendations');
  }

  async function saveTemplateDefaults(scnId, overrideObj) {
    if (!scnId || typeof scnId !== 'string') return { ok: false, code: 'invalid', error: 'Не указан шаблон.' };
    const next = templateDefaults(activeEid);
    if (overrideObj && typeof overrideObj === 'object' && !Array.isArray(overrideObj) && Object.keys(overrideObj).length) {
      next[scnId] = clone(overrideObj);
    } else {
      delete next[scnId];
    }
    if (activeEid) writeLocalTpl(activeEid, next);
    if (!Object.keys(next).length) {
      return resetSection('visit_templates');
    }
    return saveSection('visit_templates', { defaults: next });
  }

  async function resetTemplateDefaults(scnId) {
    if (!scnId || typeof scnId !== 'string') return { ok: false, code: 'invalid', error: 'Не указан шаблон.' };
    const next = templateDefaults(activeEid);
    delete next[scnId];
    if (activeEid) writeLocalTpl(activeEid, next);
    if (!Object.keys(next).length) {
      return resetSection('visit_templates');
    }
    return saveSection('visit_templates', { defaults: next });
  }

  async function resetAllTemplateDefaults() {
    if (activeEid) writeLocalTpl(activeEid, {});
    return resetSection('visit_templates');
  }

  function rememberLastCalendars(ids, eid = activeEid) {
    const id = eid != null && EMP_RE.test(String(eid)) ? String(eid) : activeEid;
    if (!id) return;
    const clean = cleanIds(ids);
    writeLocalCal(id, { lastCalendarIds: clean });
    if (id === activeEid && state.linked && state.sections?.calendar) {
      state.sections.calendar.effective = { ...(state.sections.calendar.effective || DEFAULT_CAL), lastCalendarIds: clean };
      state.sections.calendar.values = { ...(state.sections.calendar.values || {}), lastCalendarIds: clean };
      clearTimeout(lastCalTimer);
      const seq = syncSeq;
      lastCalTimer = setTimeout(() => {
        lastCalTimer = null;
        if (seq === syncSeq && activeEid === id && state.linked && state.sections?.calendar) {
          void saveSection('calendar', { lastCalendarIds: clean }, { quiet: true });
        }
      }, LAST_CAL_DEBOUNCE);
    }
  }

  async function saveSection(section, values, opts = {}) {
    const eid = activeEid, seq = syncSeq;
    if (section === 'calendar' && eid) writeLocalCal(eid, values);
    if (section === 'visit_templates' && eid && values && 'defaults' in values) {
      writeLocalTpl(eid, values.defaults || {});
    }
    if (section === 'recommendations' && eid && values && typeof values === 'object') {
      writeLocalRec(eid, values);
    }
    if (!state.linked || !state.sections?.[section]) {
      if (section === 'calendar' || section === 'script_profile' || section === 'visit_templates' || (section === 'recommendations' && !state.linked)) {
        if (!opts.quiet) notify();
        return { ok: true, localOnly: true };
      }
      return { ok: false, code: 'no_access', error: 'Раздел недоступен.' };
    }
    const res = await bridge('prefsSet', { employeeId: eid, section, values }, 12000);
    if (seq !== syncSeq || eid !== activeEid) return { ok: false, code: 'stale' };
    if (res.ok) {
      state.mode = res.offline ? 'cache' : 'server';
      if (res.sections && typeof res.sections === 'object') state.sections = clone(res.sections);
      state.pendingSections = Array.isArray(res.pendingSections) ? [...res.pendingSections] : [];
      state.conflicts = res.conflicts && typeof res.conflicts === 'object' ? clone(res.conflicts) : {};
      state.error = '';
      if (section === 'calendar' && state.sections?.calendar?.effective) writeLocalCal(eid, state.sections.calendar.effective, true);
      if (section === 'visit_templates' && state.sections?.visit_templates?.effective) writeLocalTpl(eid, state.sections.visit_templates.effective.defaults);
      if (section === 'recommendations' && state.sections?.recommendations?.effective) writeLocalRec(eid, state.sections.recommendations.effective, true);
      if (!opts.quiet) notify({ source: state.mode });
      return res;
    }
    if (res.code === 'conflict') {
      if (res.sections && typeof res.sections === 'object') state.sections = clone(res.sections);
      state.pendingSections = Array.isArray(res.pendingSections) ? [...res.pendingSections] : [];
      state.conflicts = res.conflicts && typeof res.conflicts === 'object' ? clone(res.conflicts) : {};
      if (section === 'calendar' && state.sections?.calendar?.effective) writeLocalCal(eid, state.sections.calendar.effective, true);
      if (section === 'visit_templates' && state.sections?.visit_templates?.effective) writeLocalTpl(eid, state.sections.visit_templates.effective.defaults);
      if (section === 'recommendations' && state.sections?.recommendations?.effective) writeLocalRec(eid, state.sections.recommendations.effective, true);
      clearDraft();
      notify({ source: 'conflict' });
      return res;
    }
    if (res.code === 'unlinked') {
      state.mode = 'unlinked'; state.linked = false; state.sections = {}; state.pendingSections = [];
      notify();
      return res;
    }
    if (res.code === 'no_access') {
      delete state.sections[section];
      notify();
      return res;
    }
    if (res.code === 'upgrade') {
      state.mode = 'upgrade';
      notify();
      return res;
    }
    return res;
  }

  async function resetSection(section) {
    const eid = activeEid, seq = syncSeq;
    if (section === 'calendar' && eid) writeLocalCal(eid, DEFAULT_CAL, true);
    if (section === 'visit_templates' && eid) writeLocalTpl(eid, {});
    if (section === 'recommendations' && eid) writeLocalRec(eid, DEFAULT_REC, true);
    if (!state.linked || !state.sections?.[section]) {
      if (section === 'calendar' || section === 'script_profile' || section === 'visit_templates' || (section === 'recommendations' && !state.linked)) {
        notify();
        return { ok: true, localOnly: true };
      }
      return { ok: false, code: 'no_access', error: 'Раздел недоступен.' };
    }
    const res = await bridge('prefsReset', { employeeId: eid, section }, 12000);
    if (seq !== syncSeq || eid !== activeEid) return { ok: false, code: 'stale' };
    if (res.ok) {
      state.mode = res.offline ? 'cache' : 'server';
      if (res.sections && typeof res.sections === 'object') state.sections = clone(res.sections);
      state.pendingSections = Array.isArray(res.pendingSections) ? [...res.pendingSections] : [];
      state.conflicts = res.conflicts && typeof res.conflicts === 'object' ? clone(res.conflicts) : {};
      if (section === 'calendar' && state.sections?.calendar?.effective) writeLocalCal(eid, state.sections.calendar.effective, true);
      if (section === 'visit_templates' && state.sections?.visit_templates?.effective) writeLocalTpl(eid, state.sections.visit_templates.effective.defaults);
      if (section === 'recommendations' && state.sections?.recommendations?.effective) writeLocalRec(eid, state.sections.recommendations.effective, true);
      notify({ source: state.mode });
      return res;
    }
    if (res.code === 'conflict') {
      if (res.sections && typeof res.sections === 'object') state.sections = clone(res.sections);
      state.pendingSections = Array.isArray(res.pendingSections) ? [...res.pendingSections] : [];
      state.conflicts = res.conflicts && typeof res.conflicts === 'object' ? clone(res.conflicts) : {};
      if (section === 'visit_templates' && state.sections?.visit_templates?.effective) writeLocalTpl(eid, state.sections.visit_templates.effective.defaults);
      if (section === 'recommendations' && state.sections?.recommendations?.effective) writeLocalRec(eid, state.sections.recommendations.effective, true);
      clearDraft();
      notify({ source: 'conflict' });
    }
    return res;
  }

  async function dismissConflict(section) {
    const eid = activeEid, seq = syncSeq;
    if (!eid || !hasServerConfigured()) {
      state.conflicts = {};
      notify();
      return { ok: true };
    }
    const res = await bridge('prefsDismissConflict', { employeeId: eid, ...(section ? { section } : {}) }, 6000);
    if (seq !== syncSeq || eid !== activeEid) return null;
    if (res.ok) {
      state.conflicts = res.conflicts && typeof res.conflicts === 'object' ? clone(res.conflicts) : {};
      notify();
    }
    return res;
  }

  function loadCalendarsIfNeeded() {
    const sched = globalThis.SQNSMZ_SCHED;
    if (!sched) return;
    const sync = typeof sched.ticketCalendars === 'function' ? sched.ticketCalendars() : [];
    if (Array.isArray(sync) && sync.length) {
      calList = { loaded: true, loading: false, items: sync.map((c) => ({ id: c.id, name: c.name || c.id })), error: '' };
      return;
    }
    if (calList.loading || calList.loaded || typeof sched.loadTicketCalendars !== 'function') return;
    const seq = syncSeq;
    calList.loading = true;
    calList.error = '';
    Promise.resolve().then(() => sched.loadTicketCalendars()).then((items) => {
      if (seq !== syncSeq) return;
      calList = { loaded: true, loading: false, items: Array.isArray(items) ? items.map((c) => ({ id: c.id, name: c.name || c.id })) : [], error: '' };
      notify({ calendarsLoaded: true });
    }).catch((err) => {
      if (seq !== syncSeq) return;
      calList = { loaded: true, loading: false, items: [], error: String((err && err.message) || 'Не удалось загрузить список календарей.') };
      notify({ calendarsLoaded: true });
    });
  }

  function clearDraft() { draft = null; }
  function ensureDraft(section, doc, helpers) {
    if (draft && draft.section === section && draft.eid === activeEid) return draft.values;
    let values = {};
    if (section === 'profile') {
      const F = doc?.features || {};
      const features = {};
      for (const [k] of (helpers.FEATURES || [])) features[k] = F[k] !== false;
      values = {
        label: String(doc?.label || ''),
        pos: String(doc?.pos || ''),
        color: String(doc?.color || helpers.COLORS?.[0] || '#2563eb'),
        dockLayout: helpers.dockLayout ? helpers.dockLayout(doc?.dockLayout) : (doc?.dockLayout || 'side'),
        receptionAuto: !!doc?.receptionAuto,
        features,
      };
    } else if (section === 'templates') {
      const F = doc?.features || {};
      const features = {};
      for (const [k] of (helpers.FEATURES || [])) features[k] = F[k] !== false;
      values = { features };
    } else if (section === 'calendar') {
      values = clone(calendarPrefs(activeEid));
    } else if (section === 'recommendations') {
      const rp = recPrefs(activeEid);
      values = {
        enabledCategories: clone(rp.enabledCategories),
      };
    } else if (section === 'assistant') {
      const sec = state.sections?.assistant;
      values = {
        ttsEnabled: sec?.effective?.ttsEnabled===true,
        ttsVoiceOnly: sec?.effective?.ttsVoiceOnly!==false,
        ttsVoice: sec?.effective?.ttsVoice || 'F1',
        ttsSpeed: sec?.effective?.ttsSpeed ?? 1.45,
        voiceAutoSend: sec?.effective?.voiceAutoSend === true,
        voiceEngine: sec?.effective?.voiceEngine || 'none',
        answerDisplaySpeed: Number.isInteger(sec?.effective?.answerDisplaySpeed) && sec.effective.answerDisplaySpeed >= 15 && sec.effective.answerDisplaySpeed <= 125 && sec.effective.answerDisplaySpeed % 5 === 0 ? sec.effective.answerDisplaySpeed : 125,
        style: sec?.values?.style ?? null,
      };
    }
    draft = { section, eid: activeEid, values };
    return draft.values;
  }

  function statusBadge() {
    if (Object.keys(state.conflicts || {}).length) return ['bad', 'Конфликт'];
    if (state.pendingSections?.length) return ['warn', 'Ожидает отправки'];
    if (state.mode === 'server') return ['ok', 'Сервер'];
    if (state.mode === 'cache') return ['warn', 'Локальный кэш'];
    if (state.mode === 'unlinked') return ['off', 'Не привязан'];
    if (state.mode === 'bridge_upgrade') return ['warn', 'Обновите мост'];
    if (state.mode === 'upgrade') return ['warn', 'Обновите сервер'];
    return ['off', 'Только этот ПК'];
  }

  const CSS = `
  [data-pref-form="assistant"] .dp-auto{margin:8px 0}
  [data-pref-form="assistant"] .dp-auto input{flex:none}
  [data-pref-form="assistant"] select[data-tts]{margin-top:6px}
  [data-pref-form="assistant"] label.dp-l{display:block}
  .dp-pref-badge{margin-left:auto;font-size:10px;font-weight:800;letter-spacing:.02em;text-transform:none;border-radius:999px;padding:2px 8px;white-space:nowrap}
  .dp-pref-badge.ok{background:#dcfce7;color:#166534}
  .dp-pref-badge.warn{background:#fef3c7;color:#92400e}
  .dp-pref-badge.bad{background:#fee2e2;color:#991b1b}
  .dp-pref-badge.off{background:#e2e8f0;color:#475569}
  .dp-pref-card{display:flex;align-items:center;gap:8px;width:100%;text-align:left;border:1px solid #e2e8f0;background:#fff;border-radius:11px;padding:9px 10px;margin-top:6px;cursor:pointer;color:#0f172a}
  .dp-pref-card:hover{background:#f8fafc;border-color:#cbd5e1}
  .dp-pref-meta{flex:1;min-width:0}
  .dp-pref-meta b{display:block;font-size:13px;font-weight:700}
  .dp-pref-meta span{display:block;font-size:11.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .dp-pref-arr{color:#94a3b8;font-size:16px;font-weight:700;flex:none}
  .dp-seg{display:flex;gap:4px;margin-top:4px}
  .dp-seg button{flex:1;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:9px;padding:6px 4px;font-size:11.5px;font-weight:700;cursor:pointer}
  .dp-seg button.on{border-color:#4f46e5;background:#eef2ff;color:#3730a3}
  .dp-rad{display:flex;flex-direction:column;gap:4px;margin-top:4px}
  .dp-rad button{width:100%;text-align:left;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:9px;padding:6px 9px;font-size:12px;font-weight:600;cursor:pointer}
  .dp-rad button.on{border-color:#4f46e5;background:#eef2ff;color:#3730a3;font-weight:700}
  .dp-cal-list{display:flex;flex-direction:column;gap:4px;margin-top:6px;max-height:150px;overflow:auto;padding:6px;border:1px solid #e2e8f0;border-radius:9px;background:#fff}
  .dp-cal-list label{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:#334155;cursor:pointer}
  .dp-cal-list input{width:15px;height:15px;accent-color:#4f46e5;flex:none}
  .dp-tpl-box{margin-top:10px;padding:9px 10px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc}
  .dp-tpl-box .dp-hint{margin:4px 0 8px}
  .dp-tpl-rst{width:100%;border:1px solid #fecaca;background:#fff;color:#b91c1c;border-radius:9px;padding:7px 10px;font-size:12px;font-weight:700;cursor:pointer}
  .dp-tpl-rst:hover:not(:disabled){background:#fef2f2}
  .dp-tpl-rst:disabled{opacity:.45;cursor:default;border-color:#cbd5e1;color:#64748b}
  .dp-reset{background:transparent;color:#64748b;padding:7px 4px!important}
  .dp-reset:hover{color:#b91c1c}
  `;

  function summaryProfile(doc, helpers) {
    const layout = helpers.dockLayout ? helpers.dockLayout(doc?.dockLayout) : (doc?.dockLayout || 'side');
    const found = (helpers.DOCK_LAYOUTS || []).find(([k]) => k === layout);
    return (doc?.label || doc?.short || 'Без подписи') + (found ? ' · ' + found[1] : '');
  }
  function summaryTemplates(doc, helpers) {
    const F = doc?.features || {};
    const names = (helpers.FEATURES || []).filter(([k]) => TEMPLATE_FEATURE_KEYS.includes(k) && F[k] !== false).map(([, t]) => t);
    const count = Object.keys(templateDefaults(activeEid)).length;
    const base = names.length ? names.join(', ') : 'Все разделы скрыты';
    return count ? base + ' · настроено: ' + count : base;
  }
  function summaryCalendar() {
    const cal = calendarPrefs(activeEid);
    return (NW_LABELS[cal.nonWorkingOverlay] || 'Яркая') + ' · ' + (STARTUP_LABELS[cal.startupMode] || 'Последние');
  }
  function summaryRecommendations() {
    const rp = recPrefs(activeEid);
    const names = REC_CATEGORIES.filter(([k]) => rp.enabledCategories[k] !== false).map(([, t]) => t);
    const base = names.length ? names.join(', ') : 'Все разделы скрыты';
    const defCount = Object.keys(rp.templateDefaults || {}).length;
    return defCount ? base + ' · настроено: ' + defCount : base;
  }
  function summaryAssistant() {
    const sec = state.sections?.assistant;
    const style = sec?.values?.style;
    const clinic = sec?.meta?.clinicStyle;
    if (style && STYLE_LABELS[style]) return STYLE_LABELS[style];
    return 'Как в клинике' + (clinic && STYLE_LABELS[clinic] ? ' (' + STYLE_LABELS[clinic] + ')' : '');
  }

  function conflictHtml() {
    const keys = Object.keys(state.conflicts || {});
    if (!keys.length) return '';
    const first = state.conflicts[keys[0]];
    const title = SECTION_LABELS[keys[0]] || keys[0];
    return '<div class="dp-note bad">' + esc(title) + ': ' + esc(first?.message || 'Конфликт настроек.') +
      ' <button type="button" class="dp-x" data-pref-dismiss="' + esc(keys[0]) + '">Понятно</button></div>';
  }

  function modeNoteHtml() {
    if (state.mode === 'unlinked') return '<div class="dp-note">Профиль не привязан к аккаунту ОМЕГИ — настройки хранятся на этом ПК.</div>';
    if (state.mode === 'bridge_upgrade') return '<div class="dp-note warn">Обновите мост Google до 1.6.15 для синхронизации личных настроек с сервером.</div>';
    if (state.mode === 'upgrade') return '<div class="dp-note warn">Обновите сервер для синхронизации личных настроек.</div>';
    if (state.mode === 'cache' && state.pendingSections?.length) return '<div class="dp-note warn">Нет связи с сервером. Изменения сохранены локально и отправятся автоматически.</div>';
    return '';
  }

  function render(doc, section, helpers) {
    const [bCls, bText] = statusBadge();
    const badge = '<span class="dp-pref-badge ' + bCls + '">' + esc(bText) + '</span>';
    const docTitle = doc ? (doc.fio || helpers.label(doc)) : 'Врач';

    if (!section) {
      return '<div class="dp-h">Личные настройки' + badge + '</div>' +
        '<div class="dp-sub" style="margin:0 4px 6px">' + esc(docTitle) + '</div>' +
        modeNoteHtml() + conflictHtml() +
        '<button type="button" class="dp-pref-card" data-pref-sec="profile"><span class="dp-pref-meta"><b>Профиль и панель</b><span>' + esc(summaryProfile(doc, helpers)) + '</span></span><span class="dp-pref-arr">›</span></button>' +
        '<button type="button" class="dp-pref-card" data-pref-sec="templates"><span class="dp-pref-meta"><b>Шаблоны</b><span>' + esc(summaryTemplates(doc, helpers)) + '</span></span><span class="dp-pref-arr">›</span></button>' +
        (sectionVisible('recommendations') ? '<button type="button" class="dp-pref-card" data-pref-sec="recommendations"><span class="dp-pref-meta"><b>Рекомендации</b><span>' + esc(summaryRecommendations()) + '</span></span><span class="dp-pref-arr">›</span></button>' : '') +
        (sectionVisible('calendar') ? '<button type="button" class="dp-pref-card" data-pref-sec="calendar"><span class="dp-pref-meta"><b>Календарь</b><span>' + esc(summaryCalendar()) + '</span></span><span class="dp-pref-arr">›</span></button>' : '') +
        (sectionVisible('assistant') ? '<button type="button" class="dp-pref-card" data-pref-sec="assistant"><span class="dp-pref-meta"><b>Ассистент</b><span>' + esc(summaryAssistant()) + '</span></span><span class="dp-pref-arr">›</span></button>' : '') +
        '<button type="button" class="dp-pref-card" data-pref-sec="session"><span class="dp-pref-meta"><b>Вход в SQNS</b><span>Только этот браузер</span></span><span class="dp-pref-arr">›</span></button>' +
        '<div class="dp-b"><button type="button" class="dp-no" data-pref-close>← Назад</button><span class="sp"></span>' +
        (hasServerConfigured() ? '<button type="button" class="dp-re" data-pref-sync>↻ Сверить</button>' : '') + '</div>';
    }

    if (section === 'recommendations' && sectionVisible('recommendations')) {
      const v = ensureDraft('recommendations', doc, helpers);
      const rp = recPrefs(activeEid);
      const defIds = Object.keys(rp.templateDefaults || {});
      const titleOf = (id) => globalThis.SQNSMZ_RECS?.templateTitle?.(id) || id;
      return '<div class="dp-h">Рекомендации' + badge + '</div>' +
        modeNoteHtml() + conflictHtml() +
        '<div class="dp-f">' +
        '<div class="dp-l" style="margin-top:0">Видимые разделы</div>' +
        '<div class="dp-fe">' + REC_CATEGORIES.map(([k, t]) => '<label><input type="checkbox" data-rec-cat="' + k + '"' + (v.enabledCategories[k] !== false ? ' checked' : '') + '>' + esc(t) + '</label>').join('') + '</div>' +
        '<div class="dp-hint" style="margin:6px 0 0">Эти настройки и избранные шаблоны общие для скрипта и приложения ОМЕГА.</div>' +
        '<div class="dp-tpl-box"><div class="dp-l" style="margin-top:0">Личные умолчания шаблонов</div>' +
        (defIds.length
          ? defIds.map((id) => '<div style="display:flex;align-items:center;gap:6px;margin:4px 0;font-size:12px"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(titleOf(id)) + '</span><button type="button" class="dp-no" style="padding:3px 8px;font-size:11px" data-rec-rst-tpl="' + esc(id) + '">Сбросить</button></div>').join('')
          : '<div class="dp-hint" style="margin:2px 0 0">Пока нет сохранённых личных умолчаний.</div>') +
        '</div>' +
        '<div class="dp-b" style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0"><button type="button" class="dp-reset" data-pref-reset="recommendations">Сбросить всё</button><span class="sp"></span><button type="button" class="dp-no" data-pref-back>Назад</button><button type="button" class="dp-ok" data-pref-save="recommendations">Сохранить</button></div></div>';
    }

    if (section === 'profile') {
      const v = ensureDraft('profile', doc, helpers);
      const colors = (helpers.COLORS || []).concat(v.color && !(helpers.COLORS || []).includes(v.color) ? [v.color] : []);
      const colorsH = '<div class="dp-cl">' + colors.map((c) => '<button type="button" class="dp-c' + (c === v.color ? ' on' : '') + '" style="background:' + esc(c) + '" data-dcol="' + esc(c) + '" title="Цвет"></button>').join('') + '</div>';
      const panelFeatures = (helpers.FEATURES || []).filter(([k]) => !TEMPLATE_FEATURE_KEYS.includes(k));
      return '<div class="dp-h">Профиль и панель' + badge + '</div>' + conflictHtml() +
        '<div class="dp-f" data-pref-form="profile">' +
        '<div class="dp-l" style="margin-top:0">Подпись на кнопке</div><input type="text" maxlength="30" value="' + esc(v.label) + '" placeholder="' + esc(doc?.short || '') + '" data-dname>' +
        '<div class="dp-l">Должность для подписи</div><input type="text" maxlength="60" value="' + esc(v.pos) + '" placeholder="Врач-стоматолог" data-dpos>' +
        '<div class="dp-l">Цвет</div>' + colorsH +
        '<label class="dp-l" for="sqnsmz-dlayout" style="display:block">Расположение панели</label><select id="sqnsmz-dlayout" data-dlayout>' +
        (helpers.DOCK_LAYOUTS || []).map(([key, title]) => '<option value="' + esc(key) + '"' + (v.dockLayout === key ? ' selected' : '') + '>' + esc(title) + '</option>').join('') + '</select>' +
        '<div class="dp-l">Приём</div><label class="dp-auto"><input type="checkbox" data-dauto' + (v.receptionAuto ? ' checked' : '') + '>Открывать при входе в SQNS</label>' +
        '<div class="dp-l">Что показывать</div><div class="dp-fe">' + panelFeatures.map(([k, t]) => '<label><input type="checkbox" data-dfeat="' + esc(k) + '"' + (v.features[k] === false ? '' : ' checked') + '>' + esc(t) + '</label>').join('') + '</div>' +
        '<div class="dp-b" style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0"><button type="button" class="dp-reset" data-pref-reset="script_profile">Сбросить</button><span class="sp"></span><button type="button" class="dp-no" data-pref-back>Назад</button><button type="button" class="dp-ok" data-pref-save="script_profile">Сохранить</button></div></div>';
    }

    if (section === 'templates') {
      const v = ensureDraft('templates', doc, helpers);
      const tplFeatures = (helpers.FEATURES || []).filter(([k]) => TEMPLATE_FEATURE_KEYS.includes(k));
      const count = Object.keys(templateDefaults(activeEid)).length;
      const statusText = count ? 'Настроено шаблонов: ' + count : 'Используются стандартные умолчания';
      return '<div class="dp-h">Шаблоны' + badge + '</div>' + conflictHtml() +
        '<div class="dp-f" data-pref-form="templates">' +
        '<div class="dp-l" style="margin-top:0">Разделы шаблонов</div>' +
        '<div class="dp-fe">' + tplFeatures.map(([k, t]) => '<label><input type="checkbox" data-tfeat="' + esc(k) + '"' + (v.features[k] === false ? '' : ' checked') + '>' + esc(t) + '</label>').join('') + '</div>' +
        '<div class="dp-b" style="margin-top:8px"><span class="sp"></span><button type="button" class="dp-ok" data-pref-save="templates">Сохранить</button></div>' +
        '<div class="dp-tpl-box">' +
        '<div class="dp-l" style="margin-top:0">Личные умолчания</div>' +
        '<div class="dp-hint">' + esc(statusText) + '</div>' +
        '<button type="button" class="dp-tpl-rst" data-pref-reset-all-tpl' + (count ? '' : ' disabled') + '>Сбросить все умолчания</button>' +
        '</div>' +
        '<div class="dp-b" style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0"><button type="button" class="dp-no" data-pref-back>Назад</button></div></div>';
    }

    if (section === 'calendar') {
      if (!sectionVisible('calendar')) {
        return '<div class="dp-h">Календарь' + badge + '</div><div class="dp-note warn">Нет доступа к разделу календаря.</div><div class="dp-b"><button type="button" class="dp-no" data-pref-back>Назад</button></div>';
      }
      const v = ensureDraft('calendar', doc, helpers);
      const skins = state.sections?.calendar?.meta?.skins || DEFAULT_SKINS;
      if (v.startupMode === 'custom') loadCalendarsIfNeeded();
      let calsHtml = '';
      if (v.startupMode === 'custom') {
        if (calList.loading) calsHtml = '<div class="dp-hint">Загружаю список календарей…</div>';
        else if (calList.error) calsHtml = '<div class="dp-note warn">' + esc(calList.error) + '</div>';
        else if (!calList.items.length) calsHtml = '<div class="dp-hint">Откройте «Запись», чтобы загрузить список календарей.</div>';
        else {
          const picked = new Set(v.startupCalendarIds || []);
          calsHtml = '<div class="dp-cal-list">' + calList.items.map((c) => '<label><input type="checkbox" data-pref-cal="' + esc(c.id) + '"' + (picked.has(c.id) ? ' checked' : '') + '>' + esc(c.name) + '</label>').join('') + '</div>';
        }
      }
      return '<div class="dp-h">Календарь' + badge + '</div>' + conflictHtml() +
        '<div class="dp-f" data-pref-form="calendar">' +
        '<div class="dp-hint" style="margin:0 0 6px">Настройки календаря на этом ПК хранятся отдельно от телефона.</div>' +
        '<label class="dp-l" for="sqnsmz-pref-skin" style="display:block">Вид календаря</label>' +
        '<select id="sqnsmz-pref-skin" data-pref-skin>' + skins.map((s) => '<option value="' + esc(s.id) + '"' + (v.skin === s.id ? ' selected' : '') + '>' + esc(s.label) + '</option>').join('') + '</select>' +
        '<div class="dp-hint">Меняет только внешний вид сетки и карточек — управление и записи в Google не меняются.</div>' +
        '<div class="dp-l">Нерабочее время на сетке</div>' +
        '<div class="dp-seg">' + Object.entries(NW_LABELS).map(([k, t]) => '<button type="button" class="' + (v.nonWorkingOverlay === k ? 'on' : '') + '" data-pref-nw="' + k + '">' + esc(t) + '</button>').join('') + '</div>' +
        '<div class="dp-hint">Предупреждения при записи вне смены сохраняются.</div>' +
        '<div class="dp-l">Календари при открытии</div>' +
        '<div class="dp-rad">' + Object.entries(STARTUP_LABELS).map(([k, t]) => '<button type="button" class="' + (v.startupMode === k ? 'on' : '') + '" data-pref-startup="' + k + '">' + esc(t) + '</button>').join('') + '</div>' +
        calsHtml +
        '<div class="dp-b" style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0"><button type="button" class="dp-reset" data-pref-reset="calendar">Сбросить</button><span class="sp"></span><button type="button" class="dp-no" data-pref-back>Назад</button><button type="button" class="dp-ok" data-pref-save="calendar">Сохранить</button></div></div>';
    }

    if (section === 'assistant') {
      if (!sectionVisible('assistant')) {
        return '<div class="dp-h">Ассистент' + badge + '</div><div class="dp-note warn">Нет доступа к настройкам ассистента.</div><div class="dp-b"><button type="button" class="dp-no" data-pref-back>Назад</button></div>';
      }
      const v = ensureDraft('assistant', doc, helpers);
      const sec = state.sections?.assistant;
      const engines = sec?.meta?.voiceEngines || [{ id: 'none', label: 'Не подключён (появится с серверным распознаванием)' }];
      const clinicStyle = sec?.meta?.clinicStyle || 'neutral';
      const styles = sec?.meta?.styles || Object.keys(STYLE_LABELS);
      const defaultStyleLabel = 'Как в клинике (' + (STYLE_LABELS[clinicStyle] || clinicStyle) + ')';
      return '<div class="dp-h">Ассистент' + badge + '</div>' + conflictHtml() +
        '<div class="dp-f" data-pref-form="assistant">' +
        '<div class="dp-hint" style="margin:0 0 6px">Настройки ассистента на ПК хранятся отдельно от телефона.</div>' +
        '<label class="dp-l" for="sqnsmz-pref-voice" style="display:block">Голосовой ввод</label>' +
        '<select id="sqnsmz-pref-voice" data-pref-voice>' + engines.map((e) => '<option value="' + esc(e.id) + '"' + (v.voiceEngine === e.id ? ' selected' : '') + '>' + esc(e.label) + '</option>').join('') + '</select>' +
        (Object.hasOwn(sec?.effective || {}, 'voiceAutoSend') ? '<label class="dp-auto"><input type="checkbox" data-pref-auto-send' + (v.voiceAutoSend ? ' checked' : '') + '>Автоматически отправлять после диктовки</label>' : '') +
        (Object.hasOwn(sec?.effective || {}, 'ttsVoiceOnly') ?
        '<label class="dp-auto"><input type="checkbox" role="switch" data-tts="ttsEnabled"'+(v.ttsEnabled?' checked':'')+'>Озвучивать ответы по умолчанию</label>'+
        '<div class="dp-hint">Для новых диалогов на ПК. Синтезированный голос ИИ могут услышать окружающие.</div>'+
        '<select data-tts="ttsVoiceOnly" aria-label="Какие ответы озвучивать"><option value="voice"'+(v.ttsVoiceOnly?' selected':'')+'>Только на голосовые поручения</option><option value="all"'+(!v.ttsVoiceOnly?' selected':'')+'>Все ответы</option></select>'+
        '<select data-tts="ttsVoice" aria-label="Голос озвучки">'+
        ['F1','F2','F3','F4','F5'].map(k=>'<option value="'+k+'"'+(v.ttsVoice===k?' selected':'')+'>'+({F1:'Анна',F2:'София',F3:'Мария',F4:'Елена',F5:'Алиса'})[k]+'</option>').join('')+'</select>'+
        '<label class="dp-l">Скорость озвучки · <output data-tts-label>'+String(v.ttsSpeed).replace('.',',')+'×</output>'+
        '<input type="range" min="0.8" max="1.6" step="0.05" data-tts="ttsSpeed" aria-label="Скорость озвучки" style="width:100%;margin:0;accent-color:#6366f1;height:34px" value="'+v.ttsSpeed+'"></label>':'')+
        (Object.hasOwn(sec?.effective || {}, 'answerDisplaySpeed') ? '<label class="dp-l" for="sqnsmz-pref-answer-speed" style="display:block">Скорость отображения ответа</label>' +
        '<input id="sqnsmz-pref-answer-speed" type="range" min="15" max="125" step="5" data-pref-answer-speed value="' + v.answerDisplaySpeed + '" style="width:100%;accent-color:#6366f1">' +
        '<div class="dp-hint" data-pref-answer-label>' + (v.answerDisplaySpeed === 125 ? 'Без ограничения' : v.answerDisplaySpeed + ' симв./с') + '</div>' : '') +
        '<label class="dp-l" for="sqnsmz-pref-style" style="display:block">Характер Омеги</label>' +
        '<select id="sqnsmz-pref-style" data-pref-style>' +
        '<option value=""' + (!v.style ? ' selected' : '') + '>' + esc(defaultStyleLabel) + '</option>' +
        styles.map((k) => '<option value="' + esc(k) + '"' + (v.style === k ? ' selected' : '') + '>' + esc(STYLE_LABELS[k] || k) + '</option>').join('') +
        '</select>' +
        '<div class="dp-b" style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0"><button type="button" class="dp-reset" data-pref-reset="assistant">Сбросить</button><span class="sp"></span><button type="button" class="dp-no" data-pref-back>Назад</button><button type="button" class="dp-ok" data-pref-save="assistant">Сохранить</button></div></div>';
    }

    return '<div class="dp-h">Вход в SQNS</div>' +
      '<div class="dp-f">' +
      '<div class="dp-hint" style="margin:0 0 8px">Эти действия касаются только входа SQNS в этом браузере и не меняют личные настройки на сервере.</div>' +
      '<div class="dp-b" style="margin-top:4px"><button type="button" class="dp-re" data-dre="' + esc(doc?.id || '') + '">Войти заново</button><span class="sp"></span><button type="button" class="dp-del" data-ddel="' + esc(doc?.id || '') + '">Убрать из списка</button></div>' +
      '<div class="dp-b" style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0"><button type="button" class="dp-no" data-pref-back>Назад</button></div></div>';
  }

  function bind(P, doc, section, helpers) {
    const on = (sel, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener('click', (e) => { e.stopPropagation(); fn(e.currentTarget, e); }));
    on('[data-pref-close]', () => { clearDraft(); helpers.close(); });
    on('[data-pref-back]', () => { clearDraft(); helpers.navigate(''); });
    on('[data-pref-sec]', (el) => { clearDraft(); helpers.navigate(el.dataset.prefSec); });
    on('[data-pref-sync]', async () => {
      const r = await refresh(true);
      helpers.toast(r?.ok ? (r.offline ? 'Нет связи — показан локальный кэш' : 'Настройки сверены') : 'Не удалось сверить настройки', r?.ok && !r.offline ? 'ok' : 'warn');
    });
    on('[data-pref-dismiss]', (el) => { void dismissConflict(el.dataset.prefDismiss); });
    on('[data-dre]', (el) => { clearDraft(); helpers.relogin(el.dataset.dre); });
    on('[data-ddel]', (el) => { clearDraft(); helpers.remove(el.dataset.ddel); });

    if (section === 'profile') {
      const v = ensureDraft('profile', doc, helpers);
      const nm = P.querySelector('[data-dname]');
      const ps = P.querySelector('[data-dpos]');
      if (nm) {
        nm.addEventListener('input', () => { v.label = nm.value; });
        nm.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
      }
      if (ps) {
        ps.addEventListener('input', () => { v.pos = ps.value; });
        ps.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
      }
      on('[data-dcol]', (el) => {
        v.color = el.dataset.dcol;
        P.querySelectorAll('[data-dcol]').forEach((b) => b.classList.toggle('on', b === el));
      });
      P.querySelector('[data-dlayout]')?.addEventListener('change', (e) => { v.dockLayout = helpers.dockLayout ? helpers.dockLayout(e.target.value) : e.target.value; });
      P.querySelector('[data-dauto]')?.addEventListener('change', (e) => { v.receptionAuto = e.target.checked; });
      P.querySelectorAll('[data-dfeat]').forEach((cb) => cb.addEventListener('change', () => { v.features[cb.dataset.dfeat] = cb.checked; }));
      on('[data-pref-save="script_profile"]', async (btn) => {
        const patch = {
          label: v.label.trim(),
          pos: v.pos.trim(),
          color: v.color,
          dockLayout: helpers.dockLayout ? helpers.dockLayout(v.dockLayout) : v.dockLayout,
          receptionAuto: !!v.receptionAuto,
          features: { ...v.features },
        };
        btn.disabled = true;
        helpers.saveProfile(doc.id, patch);
        const r = await saveSection('script_profile', patch);
        btn.disabled = false;
        if (r?.ok) {
          clearDraft();
          helpers.toast(r.pending ? 'Сохранено локально — отправится при связи' : r.localOnly ? 'Сохранено на этом ПК' : 'Профиль сохранён', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сохранить профиль', 'bad');
          if (r?.code === 'conflict') helpers.refresh();
        }
      });
      on('[data-pref-reset="script_profile"]', async () => {
        if (typeof window.confirm === 'function' && !window.confirm('Сбросить настройки профиля и панели к значениям по умолчанию?')) return;
        const r = await resetSection('script_profile');
        if (r?.ok) {
          helpers.resetProfile(doc.id);
          clearDraft();
          helpers.toast(r.pending ? 'Сброс поставлен в очередь' : 'Настройки профиля сброшены', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сбросить', 'bad');
        }
      });
    }

    if (section === 'templates') {
      const v = ensureDraft('templates', doc, helpers);
      P.querySelectorAll('[data-tfeat]').forEach((cb) => cb.addEventListener('change', () => { v.features[cb.dataset.tfeat] = cb.checked; }));
      on('[data-pref-save="templates"]', async (btn) => {
        const patch = {
          label: String(doc?.label || '').trim(),
          pos: String(doc?.pos || '').trim(),
          color: String(doc?.color || helpers.COLORS?.[0] || '#2563eb'),
          dockLayout: helpers.dockLayout ? helpers.dockLayout(doc?.dockLayout) : (doc?.dockLayout || 'side'),
          receptionAuto: !!doc?.receptionAuto,
          features: { ...v.features },
        };
        btn.disabled = true;
        helpers.saveProfile(doc.id, patch);
        const r = await saveSection('script_profile', patch);
        btn.disabled = false;
        if (r?.ok) {
          clearDraft();
          helpers.toast(r.pending ? 'Сохранено локально — отправится при связи' : r.localOnly ? 'Сохранено на этом ПК' : 'Разделы шаблонов сохранены', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сохранить разделы шаблонов', 'bad');
          if (r?.code === 'conflict') helpers.refresh();
        }
      });
      on('[data-pref-reset-all-tpl]', async (btn) => {
        if (typeof window.confirm === 'function' && !window.confirm('Сбросить все сохранённые умолчания шаблонов к стандартным?')) return;
        btn.disabled = true;
        const r = await resetAllTemplateDefaults();
        btn.disabled = false;
        if (r?.ok) {
          helpers.toast(r.pending ? 'Сброс поставлен в очередь' : r.localOnly ? 'Умолчания сброшены на этом ПК' : 'Все умолчания шаблонов сброшены', 'ok');
          helpers.refresh();
        } else {
          helpers.toast(r?.error || 'Не удалось сбросить умолчания', 'bad');
          if (r?.code === 'conflict') helpers.refresh();
        }
      });
    }

    if (section === 'calendar' && sectionVisible('calendar')) {
      const v = ensureDraft('calendar', doc, helpers);
      P.querySelector('[data-pref-skin]')?.addEventListener('change', (e) => { v.skin = e.target.value; });
      on('[data-pref-nw]', (el) => {
        v.nonWorkingOverlay = el.dataset.prefNw;
        P.querySelectorAll('[data-pref-nw]').forEach((b) => b.classList.toggle('on', b === el));
      });
      on('[data-pref-startup]', (el) => {
        v.startupMode = el.dataset.prefStartup;
        if (v.startupMode === 'custom') loadCalendarsIfNeeded();
        helpers.refresh();
      });
      P.querySelectorAll('[data-pref-cal]').forEach((cb) => cb.addEventListener('change', () => {
        const id = cb.dataset.prefCal;
        const set = new Set(v.startupCalendarIds || []);
        if (cb.checked) set.add(id); else set.delete(id);
        v.startupCalendarIds = [...set];
      }));
      on('[data-pref-save="calendar"]', async (btn) => {
        btn.disabled = true;
        const r = await saveSection('calendar', {
          skin: v.skin,
          nonWorkingOverlay: v.nonWorkingOverlay,
          startupMode: v.startupMode,
          startupCalendarIds: cleanIds(v.startupCalendarIds),
        });
        btn.disabled = false;
        if (r?.ok) {
          clearDraft();
          helpers.toast(r.pending ? 'Сохранено локально — отправится при связи' : r.localOnly ? 'Сохранено на этом ПК' : 'Настройки календаря сохранены', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сохранить настройки календаря', 'bad');
          if (r?.code === 'conflict') helpers.refresh();
        }
      });
      on('[data-pref-reset="calendar"]', async () => {
        if (typeof window.confirm === 'function' && !window.confirm('Сбросить настройки календаря на этом ПК?')) return;
        const r = await resetSection('calendar');
        if (r?.ok) {
          clearDraft();
          helpers.toast(r.pending ? 'Сброс поставлен в очередь' : 'Настройки календаря сброшены', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сбросить', 'bad');
        }
      });
    }

    if (section === 'recommendations' && sectionVisible('recommendations')) {
      const v = ensureDraft('recommendations', doc, helpers);
      P.querySelectorAll('[data-rec-cat]').forEach((cb) => cb.addEventListener('change', () => {
        v.enabledCategories[cb.dataset.recCat] = cb.checked;
      }));
      on('[data-rec-rst-tpl]', async (btn) => {
        const id = btn.dataset.recRstTpl;
        btn.disabled = true;
        const r = await resetRecTemplateDefaults(id);
        btn.disabled = false;
        if (r?.ok) {
          helpers.toast(r.pending ? 'Сброс поставлен в очередь' : r.localOnly ? 'Умолчания шаблона сброшены на этом ПК' : 'Умолчания шаблона сброшены', 'ok');
          helpers.refresh();
        } else {
          helpers.toast(r?.error || 'Не удалось сбросить умолчания', 'bad');
          if (r?.code === 'conflict') helpers.refresh();
        }
      });
      on('[data-pref-save="recommendations"]', async (btn) => {
        btn.disabled = true;
        const r = await saveRecCategories(v.enabledCategories);
        btn.disabled = false;
        if (r?.ok) {
          clearDraft();
          helpers.toast(r.pending ? 'Сохранено локально — отправится при связи' : r.localOnly ? 'Сохранено на этом ПК' : 'Настройки рекомендаций сохранены', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сохранить настройки рекомендаций', 'bad');
          if (r?.code === 'conflict') helpers.refresh();
        }
      });
      on('[data-pref-reset="recommendations"]', async () => {
        if (typeof window.confirm === 'function' && !window.confirm('Сбросить все личные настройки рекомендаций (разделы, избранное, умолчания)?')) return;
        const r = await resetAllRecPrefs();
        if (r?.ok) {
          clearDraft();
          helpers.toast(r.pending ? 'Сброс поставлен в очередь' : r.localOnly ? 'Настройки рекомендаций сброшены на этом ПК' : 'Настройки рекомендаций сброшены', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сбросить', 'bad');
        }
      });
    }

    if (section === 'assistant' && sectionVisible('assistant')) {
      const v = ensureDraft('assistant', doc, helpers);
      for(const control of P.querySelectorAll('[data-tts]'))control.addEventListener('input',()=>{
        const key=control.dataset.tts;
        v[key]=key==='ttsEnabled'?control.checked:key==='ttsVoiceOnly'?control.value==='voice':
          key==='ttsSpeed'?Number(control.value):control.value;
        if(key==='ttsSpeed')P.querySelector('[data-tts-label]').textContent=String(v.ttsSpeed).replace('.',',')+'×';
      });
      P.querySelector('[data-pref-auto-send]')?.addEventListener('change', e => { v.voiceAutoSend = e.target.checked; });
      P.querySelector('[data-pref-voice]')?.addEventListener('change', (e) => { v.voiceEngine = e.target.value; });
      P.querySelector('[data-pref-style]')?.addEventListener('change', (e) => { v.style = e.target.value || null; });
      P.querySelector('[data-pref-answer-speed]')?.addEventListener('input', (e) => {
        v.answerDisplaySpeed = Number(e.target.value);
        P.querySelector('[data-pref-answer-label]').textContent = v.answerDisplaySpeed === 125 ? 'Без ограничения' : v.answerDisplaySpeed + ' симв./с';
      });
      on('[data-pref-save="assistant"]', async (btn) => {
        btn.disabled = true;
        const r = await saveSection('assistant', {
          ...(v.voiceEngine === 'server' ? {voiceEngine: v.voiceEngine} : {}),
          ...(Object.hasOwn(state.sections?.assistant?.effective || {}, 'voiceAutoSend') ? {voiceAutoSend:v.voiceAutoSend} : {}),
          ...(Object.hasOwn(state.sections?.assistant?.effective || {}, 'answerDisplaySpeed') ? {answerDisplaySpeed: v.answerDisplaySpeed} : {}),
          ...(Object.hasOwn(state.sections?.assistant?.effective || {},'ttsVoiceOnly') ?
            {ttsEnabled:v.ttsEnabled,ttsVoiceOnly:v.ttsVoiceOnly,...(v.ttsVoice!==state.sections.assistant.effective.ttsVoice ? {ttsVoice:v.ttsVoice} : {}),ttsSpeed:v.ttsSpeed}:{}),
          style: v.style || null,
        });
        btn.disabled = false;
        if (r?.ok) {
          clearDraft();
          helpers.toast(r.pending ? 'Сохранено локально — отправится при связи' : 'Настройки ассистента сохранены', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сохранить настройки ассистента', 'bad');
          if (r?.code === 'conflict') helpers.refresh();
        }
      });
      on('[data-pref-reset="assistant"]', async () => {
        if (typeof window.confirm === 'function' && !window.confirm('Сбросить настройки ассистента на этом ПК?')) return;
        const r = await resetSection('assistant');
        if (r?.ok) {
          clearDraft();
          helpers.toast(r.pending ? 'Сброс поставлен в очередь' : 'Настройки ассистента сброшены', 'ok');
          helpers.navigate('');
        } else {
          helpers.toast(r?.error || 'Не удалось сбросить', 'bad');
        }
      });
    }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => { if (activeEid && hasServerConfigured()) void refresh(true); });
    window.addEventListener('message', (event) => {
      if (event.origin !== location.origin) return;
      const d = event.data;
      if (d?.sqnsgc === 'ready' && d.mode === 'server' && activeEid) void refresh(false);
      else if (d?.sqnsgc === 'prefsUpdated' && d.employeeId === activeEid) void refresh(false);
    });
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (activeEid && hasServerConfigured()) void refresh(false);
        watch();
      } else {
        clearTimeout(syncTimer); syncTimer = null;
      }
    });
  }

  globalThis.SQNSMZ_PREFS = {
    css: CSS,
    setDoctor,
    refresh,
    onChange,
    sectionVisible,
    calendarPrefs,
    templateDefaults,
    templateDefaultsFor,
    saveTemplateDefaults,
    resetTemplateDefaults,
    resetAllTemplateDefaults,
    recPrefs,
    saveRecCategories,
    toggleRecFavorite,
    saveRecTemplateDefaults,
    resetRecTemplateDefaults,
    resetAllRecPrefs,
    rememberLastCalendars,
    saveSection,
    resetSection,
    dismissConflict,
    clearDraft,
    render,
    bind,
    _test: {
      get state() { return state; },
      set state(v) { state = v; },
      get activeEid() { return activeEid; },
      calendarPrefs,
      templateDefaults,
      templateDefaultsFor,
      saveTemplateDefaults,
      resetTemplateDefaults,
      resetAllTemplateDefaults,
      recPrefs,
      saveRecCategories,
      toggleRecFavorite,
      saveRecTemplateDefaults,
      resetRecTemplateDefaults,
      resetAllRecPrefs,
      localRecKey,
      sectionVisible,
      setDoctor,
      refresh,
      saveSection,
      resetSection,
      rememberLastCalendars,
      render,
      bind,
      clearDraft,
      localCalKey,
      localTplKey,
    },
  };
})();
