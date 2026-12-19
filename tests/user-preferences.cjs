// node --test tests/user-preferences.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ORIGIN = 'https://app2.sqns.ru';
const ADDRESS = { instance: 'a'.repeat(32), local: 'https://local.invalid', external: 'https://external.invalid' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const eqJson = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

function makeBridgeFixture(opts = {}) {
  const gm = new Map();
  const storage = new Map([[ 'sqnsmz.serverAddresses', JSON.stringify(ADDRESS) ]]);
  const calls = [];
  const prefCalls = [];
  const posted = [];
  let clickFn = () => {};
  let network = opts.network || 'ok';
  let userPreferencesCap = opts.userPreferencesCap !== false;
  let linkedByEmp = opts.linkedByEmp || { '10': true, '20': true, '99': false };
  let deniedSections = opts.deniedSections || {};
  let serverSectionsByEmp = opts.serverSectionsByEmp || {
    '10': {
      script_profile: { rev: 1, updatedAt: 100, updatedBy: 'script', values: { label: 'Док 10' }, defaults: { label: '', pos: '', color: '', dockLayout: 'side', receptionAuto: false, features: {} }, effective: { label: 'Док 10', pos: '', color: '', dockLayout: 'side', receptionAuto: false, features: {} }, meta: {} },
      calendar: { rev: 2, updatedAt: 100, updatedBy: 'script', values: { nonWorkingOverlay: 'pale' }, defaults: { skin: 'google', nonWorkingOverlay: 'bright', startupMode: 'last', startupCalendarIds: [], lastCalendarIds: [] }, effective: { skin: 'google', nonWorkingOverlay: 'pale', startupMode: 'last', startupCalendarIds: [], lastCalendarIds: [] }, meta: { skins: [{ id: 'google', label: 'Google-календарь' }] } },
      assistant: { rev: 1, updatedAt: 100, updatedBy: 'script', values: {}, defaults: { voiceEngine: 'none', style: null }, effective: { voiceEngine: 'none', style: null }, meta: { voiceEngines: [{ id: 'none', label: 'Не подключён' }], clinicStyle: 'neutral', styles: ['business', 'neutral', 'friendly', 'ironic'] } },
      visit_templates: { rev: 0, updatedAt: 0, updatedBy: 'script', values: {}, defaults: { defaults: {} }, effective: { defaults: {} }, meta: {} },
    },
    '20': {
      script_profile: { rev: 0, updatedAt: 0, updatedBy: 'script', values: {}, defaults: { label: '', pos: '', color: '', dockLayout: 'side', receptionAuto: false, features: {} }, effective: { label: '', pos: '', color: '', dockLayout: 'side', receptionAuto: false, features: {} }, meta: {} },
    },
  };
  let nextConflict = null;
  let calendarBootOk = 0;

  const ctx = vm.createContext({
    location: { origin: ORIGIN },
    URL,
    TextEncoder,
    AbortSignal,
    crypto: crypto.webcrypto,
    document: { addEventListener(_, fn) { clickFn = fn; } },
    window: { postMessage(msg) { posted.push(msg); } },
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
    GM_getValue: (k, d) => structuredClone(gm.get(k) ?? d),
    GM_setValue: (k, v) => gm.set(k, structuredClone(v)),
    GM_deleteValue: (k) => gm.delete(k),
    GM_xmlhttpRequest(q) {
      const body = JSON.parse(q.data || '{}');
      calls.push({ url: q.url, body });
      const reply = (obj, status = 200) => q.onload({ status, finalUrl: q.url, responseText: JSON.stringify(obj) });
      if (network === 'down' || q.url.startsWith(ADDRESS.local)) return q.onerror();
      if (network === 'gateway') return q.onload({ status: 503, finalUrl: q.url, responseText: 'down' });
      if (body.op === 'status') {
        assert.equal(body.credential, undefined);
        return reply({ ok: true, instance: ADDRESS.instance, service: 'sqns-personal', scriptCalendar: true, printSettings: true, userPreferences: userPreferencesCap });
      }
      if (body.op === 'connect') {
        return reply({ ok: true, state: 'approved', code: '0000000000', bearer: 'b'.repeat(64) });
      }
      assert.equal(body.credential, 'b'.repeat(64));
      if (q.url.endsWith('/calendar')) {
        if (body.op === 'boot') {
          calendarBootOk++;
          return reply({ ok: true, config: { v: 1, cals: {} }, rev: 1, data: [{ id: 'cal-1', write: true }] });
        }
        return reply({ ok: true, data: [] });
      }
      if (q.url.endsWith('/preferences')) {
        prefCalls.push(body);
        const eid = body.employeeId;
        if (!linkedByEmp[eid]) {
          return reply(body.op === 'get' ? { ok: true, linked: false, sections: {} } : { ok: false, code: 'unlinked' });
        }
        const sections = serverSectionsByEmp[eid] || {};
        if (body.op === 'get') {
          return reply({ ok: true, linked: true, surface: 'script', sections: structuredClone(sections) });
        }
        const secName = body.section;
        if (deniedSections[eid + ':' + secName]) return reply({ ok: false, code: 'no_access' });
        if (nextConflict && nextConflict.section === secName) {
          const cur = nextConflict.current;
          nextConflict = null;
          sections[secName] = structuredClone(cur);
          return reply({ ok: false, code: 'conflict', current: structuredClone(cur) });
        }
        const sec = sections[secName];
        if (!sec) return reply({ ok: false, code: 'no_access' });
        if (body.expectedRev !== sec.rev) {
          return reply({ ok: false, code: 'conflict', current: structuredClone(sec) });
        }
        if (body.op === 'reset') {
          sec.values = {};
          sec.effective = structuredClone(sec.defaults);
        } else {
          for (const [k, v] of Object.entries(body.values || {})) {
            if (v === null) { delete sec.values[k]; sec.effective[k] = structuredClone(sec.defaults[k]); }
            else { sec.values[k] = structuredClone(v); sec.effective[k] = structuredClone(v); }
          }
        }
        sec.rev += 1;
        sec.updatedBy = 'script';
        return reply({ ok: true, linked: true, surface: 'script', section: secName, replayed: false, ...structuredClone(sec) });
      }
      return reply({ ok: false, code: 'bad_op' });
    },
  });
  const server = vm.runInContext(fs.readFileSync(require.resolve('../gcal-server.js'), 'utf8') + ';SQNS_GCAL_SERVER', ctx);
  async function approve() {
    clickFn({ isTrusted: true, composedPath: () => [{ matches: () => true }] });
    return server.connect(true, () => {});
  }
  return {
    server, gm, storage, calls, prefCalls, posted, approve,
    setNetwork(v) { network = v; },
    setCap(v) { userPreferencesCap = v; },
    setConflict(section, current) { nextConflict = { section, current }; },
    getSections: (eid) => serverSectionsByEmp[eid],
    getCalendarBootOk: () => calendarBootOk,
    direct: { getConfig: () => ({ data: { v: 1, cals: {} } }), profile: () => ({}), status: () => ({ mode: 'clinic', connected: true }), handle: async () => ({ ok: true }) },
  };
}

test('gcal-server userPreferences: upgrade check, local-first fallback, PII stripping, no bearer leak', async () => {
  const f = makeBridgeFixture({ userPreferencesCap: false });
  await f.approve();
  const upg = await f.server.userPreferences({ op: 'prefsGet', employeeId: '10' });
  assert.equal(upg.ok, false);
  assert.equal(upg.code, 'upgrade');

  f.setCap(true);
  const got = await f.server.userPreferences({ op: 'prefsGet', employeeId: '10' });
  assert.equal(got.ok, true);
  assert.equal(got.linked, true);
  assert.equal(got.bearer, undefined);
  assert.equal(got.sections.calendar.effective.nonWorkingOverlay, 'pale');
  assert.ok(f.calls.some((c) => c.url.startsWith(ADDRESS.local)) && f.calls.some((c) => c.url.startsWith(ADDRESS.external)));

  const set = await f.server.userPreferences({
    op: 'prefsSet',
    employeeId: '10',
    section: 'calendar',
    values: { nonWorkingOverlay: 'off', patientName: 'SECRET_PII', secretToken: 'xyz' },
  });
  assert.equal(set.ok, true);
  const sent = f.prefCalls.at(-1);
  assert.deepEqual(sent.values, { nonWorkingOverlay: 'off' });
  assert.match(sent.operationId, UUID_RE);
  assert.equal(sent.expectedRev, 2);
  assert.ok(!JSON.stringify([...f.storage]).includes('b'.repeat(64)));
  assert.ok(!JSON.stringify([...f.gm]).includes('SECRET_PII'));
});

test('gcal-server userPreferences: unlinked, peek, manual local mode, section no_access does not poison calendar', async () => {
  const f = makeBridgeFixture({ deniedSections: { '10:assistant': true } });
  await f.approve();

  const unl = await f.server.userPreferences({ op: 'prefsGet', employeeId: '99' });
  assert.equal(unl.ok, true);
  assert.equal(unl.linked, false);
  eqJson(unl.sections, {});

  const peek99 = await f.server.userPreferences({ op: 'prefsPeek', employeeId: '99' });
  assert.equal(peek99.ok, true);
  assert.equal(peek99.linked, false);

  const denied = await f.server.userPreferences({ op: 'prefsSet', employeeId: '10', section: 'assistant', values: { style: 'ironic' } });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'no_access');
  assert.ok(![...f.gm.keys()].some((k) => k.endsWith('.denied')), 'section no_access must never poison workstation .denied');

  const boot = await f.server.handle({ op: 'boot' }, f.direct);
  assert.equal(boot.ok, true);
  assert.equal(f.getCalendarBootOk(), 1);

  const before = f.calls.length;
  f.server.manual(true);
  const local = await f.server.userPreferences({ op: 'prefsGet', employeeId: '10' });
  assert.equal(local.code, 'local');
  assert.equal(f.calls.length, before);
});

test('gcal-server userPreferences: offline queue coalescing, reconnect drain, conflict handling, employee isolation', async () => {
  const f = makeBridgeFixture();
  await f.approve();
  await f.server.userPreferences({ op: 'prefsGet', employeeId: '10' });
  await f.server.userPreferences({ op: 'prefsGet', employeeId: '20' });

  f.setNetwork('down');
  const q1 = await f.server.userPreferences({ op: 'prefsSet', employeeId: '10', section: 'calendar', values: { nonWorkingOverlay: 'off' } });
  assert.equal(q1.ok, true);
  assert.equal(q1.pending, true);
  assert.equal(q1.sections.calendar.effective.nonWorkingOverlay, 'off');
  assert.equal(q1.sections.calendar.rev, 2);

  const rawKey10 = [...f.gm.keys()].find((k) => k.endsWith(':prefs:10'));
  const op1Id = f.gm.get(rawKey10).pending.calendar[0].operationId;
  const q2 = await f.server.userPreferences({ op: 'prefsSet', employeeId: '10', section: 'calendar', values: { startupMode: 'all' } });
  assert.equal(q2.pending, true);
  assert.equal(q2.sections.calendar.effective.nonWorkingOverlay, 'off');
  assert.equal(q2.sections.calendar.effective.startupMode, 'all');
  const op2 = f.gm.get(rawKey10).pending.calendar[0];
  assert.equal(op2.expectedRev, 2);
  assert.notEqual(op2.operationId, op1Id);

  const peek20 = await f.server.userPreferences({ op: 'prefsPeek', employeeId: '20' });
  eqJson(peek20.pendingSections, []);
  assert.equal(peek20.sections.calendar, undefined);

  f.setNetwork('ok');
  await f.server.resumePreferences();
  assert.ok(f.posted.some((m) => m.sqnsgc === 'prefsUpdated' && m.employeeId === '10'));
  assert.equal(f.getSections('10').calendar.effective.nonWorkingOverlay, 'off');
  assert.equal(f.getSections('10').calendar.effective.startupMode, 'all');
  assert.equal(f.getSections('10').calendar.rev, 3);

  f.setNetwork('down');
  await f.server.userPreferences({ op: 'prefsSet', employeeId: '10', section: 'calendar', values: { nonWorkingOverlay: 'bright' } });
  f.setNetwork('ok');
  f.setConflict('calendar', {
    rev: 9, updatedAt: 500, updatedBy: 'app',
    values: { nonWorkingOverlay: 'pale' },
    defaults: { skin: 'google', nonWorkingOverlay: 'bright', startupMode: 'last', startupCalendarIds: [], lastCalendarIds: [] },
    effective: { skin: 'google', nonWorkingOverlay: 'pale', startupMode: 'last', startupCalendarIds: [], lastCalendarIds: [] },
    meta: { skins: [{ id: 'google', label: 'Google-календарь' }] },
  });
  const afterConflict = await f.server.userPreferences({ op: 'prefsGet', employeeId: '10' });
  assert.equal(afterConflict.conflictNotice, true);
  assert.equal(afterConflict.sections.calendar.rev, 9);
  assert.equal(afterConflict.sections.calendar.effective.nonWorkingOverlay, 'pale');
  assert.equal(afterConflict.conflicts.calendar.values.nonWorkingOverlay, 'bright');
  assert.ok(afterConflict.conflicts.calendar.message.includes('Применена версия сервера'));

  const dismissed = await f.server.userPreferences({ op: 'prefsDismissConflict', employeeId: '10', section: 'calendar' });
  assert.equal(dismissed.ok, true);
  eqJson(dismissed.conflicts, {});
});

function makePrefsUiFixture(responder) {
  const storage = new Map([[ 'sqnsmz.serverAddresses', JSON.stringify(ADDRESS) ]]);
  const msgListeners = new Set();
  const events = [];
  const ctx = vm.createContext({
    location: { origin: ORIGIN },
    crypto: crypto.webcrypto,
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; },
    clearTimeout,
    document: { visibilityState: 'visible', addEventListener() {} },
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
    SQNSMZ_SCHED: { ticketCalendars: () => [{ id: 'c1', name: 'Врач 1' }, { id: 'c2', name: 'Врач 2' }] },
    window: {
      addEventListener(name, fn) { if (name === 'message') msgListeners.add(fn); },
      removeEventListener(name, fn) { if (name === 'message') msgListeners.delete(fn); },
      postMessage(msg) {
        if (msg?.sqnsgc !== 'q') return;
        Promise.resolve(responder(msg)).then((reply) => {
          for (const fn of [...msgListeners]) fn({ origin: ORIGIN, data: { ...reply, sqnsgc: 'a', id: msg.id } });
        });
      },
    },
  });
  const prefs = vm.runInContext(fs.readFileSync(require.resolve('../user-preferences.js'), 'utf8') + ';SQNSMZ_PREFS', ctx);
  prefs.onChange((e) => events.push(e));
  return { prefs, storage, events };
}

test('user-preferences.js: permission filtering, stale doctor switch protection, bad_op fallback, UI submenus', async () => {
  let resolveDoc1;
  const f = makePrefsUiFixture((msg) => {
    if (msg.op === 'prefsPeek') return { ok: false, code: 'empty' };
    if (msg.op === 'prefsGet' && msg.employeeId === '1') {
      return new Promise((r) => { resolveDoc1 = () => r({ ok: true, linked: true, source: 'server', sections: { script_profile: { rev: 5, effective: { label: 'Старый 1' }, values: { label: 'Старый 1' }, defaults: {} } } }); });
    }
    if (msg.op === 'prefsGet' && msg.employeeId === '2') {
      return {
        ok: true, linked: true, source: 'server',
        sections: {
          script_profile: { rev: 0, effective: { label: '', pos: '', color: '', dockLayout: 'side', receptionAuto: false, features: {} }, values: {}, defaults: {} },
          assistant: { rev: 1, effective: { voiceEngine: 'none', style: null }, values: {}, defaults: { voiceEngine: 'none', style: null }, meta: { voiceEngines: [{ id: 'none', label: 'Не подключён' }], clinicStyle: 'friendly', styles: ['business', 'neutral', 'friendly', 'ironic'] } },
        },
      };
    }
    if (msg.op === 'prefsGet' && msg.employeeId === '3') return { ok: false, code: 'bad_op' };
    return { ok: true, linked: false, sections: {} };
  });

  f.prefs.setDoctor('1');
  await new Promise((r) => setTimeout(r, 10));
  f.prefs.setDoctor('2');
  await new Promise((r) => setTimeout(r, 20));
  resolveDoc1();
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(f.prefs._test.activeEid, '2');
  assert.equal(f.prefs._test.state.sections.script_profile.rev, 0);
  assert.equal(f.prefs.sectionVisible('calendar'), false);
  assert.equal(f.prefs.sectionVisible('assistant'), true);

  const helpers = {
    DOCK_LAYOUTS: [['side', 'Боковые кнопки'], ['header', 'Панель в шапке']],
    FEATURES: [['prim', 'Первичный приём'], ['print', 'Печать']],
    COLORS: ['#2563eb'],
    dockLayout: (v) => v || 'side',
    label: (d) => d.label || d.short,
    esc: (s) => String(s),
  };
  const doc = { id: 'd2', eid: '2', fio: 'Иванов И. И.', short: 'Иванов', label: 'Локальная подпись', color: '#2563eb', dockLayout: 'side', features: null };
  const hub = f.prefs.render(doc, '', helpers);
  assert.ok(hub.includes('Профиль и панель'));
  assert.ok(hub.includes('data-pref-sec="templates"'));
  assert.ok(hub.includes('Шаблоны'));
  assert.ok(!hub.includes('data-pref-sec="calendar"'));
  assert.ok(hub.includes('data-pref-sec="assistant"'));
  assert.ok(hub.includes('Вход в SQNS'));
  assert.ok(!hub.includes('Интерфейс'));
  assert.ok(!hub.includes('voiceAutoSend'));

  const ast = f.prefs.render(doc, 'assistant', helpers);
  assert.ok(ast.includes('Как в клинике (Дружелюбный)'));
  assert.ok(ast.includes('data-pref-voice'));
  assert.ok(!ast.includes('voiceAutoSend'));

  f.prefs._test.state.sections.calendar = { rev: 1, values: {}, defaults: {}, effective: { skin: 'google', nonWorkingOverlay: 'pale', startupMode: 'custom', startupCalendarIds: ['c1'], lastCalendarIds: [] }, meta: { skins: [{ id: 'google', label: 'Google-календарь' }] } };
  const cal = f.prefs.render(doc, 'calendar', helpers);
  assert.ok(cal.includes('data-pref-nw="pale"'));
  assert.ok(cal.includes('data-pref-startup="custom"'));
  assert.ok(cal.includes('Врач 1') && cal.includes('Врач 2'));

  const ses = f.prefs.render(doc, 'session', helpers);
  assert.ok(ses.includes('Войти заново') && ses.includes('Убрать из списка'));

  f.prefs.setDoctor('3');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(f.prefs._test.state.mode, 'bridge_upgrade');
  assert.ok(f.prefs.render(doc, '', helpers).includes('Обновите мост Google до 1.6.15'));
});

test('doctors.js ignores rev=0 script_profile and applies rev>0 updates', async () => {
  const values = new Map(Object.entries({
    currentUserId: '101', currentEmployeeId: '1', currentOrgId: '3',
    'sqnsmz.doctors': JSON.stringify([{ id: 'd1', uid: '101', eid: '1', label: 'Локально', pos: 'Терапевт', color: '#2563eb', dockLayout: 'side', receptionAuto: false, features: null }]),
    'sqnsmz.doctorActive': '"d1"',
  }));
  let listener = null;
  let refreshes = 0;
  const ctx = vm.createContext({
    AbortSignal,
    location: { pathname: '/admin', search: '', hash: '' },
    document: { cookie: '', querySelector: () => null },
    window: { addEventListener() {} },
    localStorage: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: (k) => values.delete(k) },
    SQNSMZ_PREFS: {
      onChange(fn) { listener = fn; },
      setDoctor() {},
    },
    async fetch() {
      return { ok: true, redirected: false, json: async () => ({ model: { fullName: 'Врач', employeeInfo: { userID: 101 } } }) };
    },
  });
  vm.runInContext(fs.readFileSync(require.resolve('../doctors.js'), 'utf8'), ctx);
  ctx.SQNSMZ_DOCTORS.boot({ toast() {}, refresh() { refreshes++; }, lock() {} });
  await ctx.SQNSMZ_DOCTORS._test.identify(true);

  listener({ eid: '1', scriptProfileRev: 0, scriptProfile: { label: '', pos: '', color: '', dockLayout: 'header', receptionAuto: true, features: {} } });
  assert.equal(ctx.SQNSMZ_DOCTORS.current().doc.label, 'Локально');
  assert.equal(ctx.SQNSMZ_DOCTORS.current().doc.dockLayout, 'side');

  listener({ eid: '1', scriptProfileRev: 2, scriptProfile: { label: 'С сервера', pos: 'Ортопед', color: '#059669', dockLayout: 'header', receptionAuto: true, features: { print: false } } });
  assert.equal(ctx.SQNSMZ_DOCTORS.current().doc.label, 'С сервера');
  assert.equal(ctx.SQNSMZ_DOCTORS.current().doc.pos, 'Ортопед');
  assert.equal(ctx.SQNSMZ_DOCTORS.current().doc.color, '#059669');
  assert.equal(ctx.SQNSMZ_DOCTORS.current().doc.dockLayout, 'header');
  assert.equal(ctx.SQNSMZ_DOCTORS.current().doc.receptionAuto, true);
  eqJson(ctx.SQNSMZ_DOCTORS.current().doc.features, { print: false });
  assert.ok(refreshes >= 1);
});

test('sched.js: startupMode, nonWorkingOverlay CSS & attributes, rememberLastCalendars, inShift preserved', () => {
  const schedSrc = fs.readFileSync(require.resolve('../sched.js'), 'utf8');
  assert.ok(schedSrc.includes('.sh[data-nonworking="pale"] .off{opacity:.4}'));
  assert.ok(schedSrc.includes('.sh[data-nonworking="off"] .off{display:none}'));
  assert.ok(schedSrc.includes('data-calendar-skin='));
  assert.ok(schedSrc.includes('data-nonworking='));

  const lsMap = new Map();
  let remembered = null;
  let calPref = { skin: 'google', nonWorkingOverlay: 'pale', startupMode: 'last', startupCalendarIds: [], lastCalendarIds: ['c2'] };
  const ctx = vm.createContext({
    location: { origin: ORIGIN },
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    localStorage: { getItem: (k) => lsMap.get(k) ?? null, setItem: (k, v) => lsMap.set(k, v) },
    crypto: crypto.webcrypto,
    SQNSMZ_PREFS: {
      calendarPrefs: () => calPref,
      rememberLastCalendars(ids, eid) { remembered = { ids, eid }; },
      onChange() {},
    },
  });
  vm.runInContext(schedSrc, ctx);
  const T = ctx.SQNSMZ_SCHED._test;
  T.UI.cals = [{ id: 'c1', name: 'A', color: '#111' }, { id: 'c2', name: 'B', color: '#222' }, { id: 'c3', name: 'C', color: '#333' }];
  T.UI.cfg = T.normCfg({ cals: { c1: { emp: '10', week: { 1: '1' } }, c2: { emp: '20' }, c3: { hide: false } }, shifts: [{ from: '09:00', to: '14:00' }, { from: '14:00', to: '19:00' }] });
  T.UI.ctx = { doctor: { eid: '10' } };

  eqJson(T.defaultChecked(T.UI.ctx), ['c2']);

  calPref = { skin: 'google', nonWorkingOverlay: 'off', startupMode: 'all', startupCalendarIds: [], lastCalendarIds: [] };
  eqJson(T.defaultChecked(T.UI.ctx).sort(), ['c1', 'c2', 'c3']);

  calPref = { skin: 'google', nonWorkingOverlay: 'off', startupMode: 'custom', startupCalendarIds: ['c3', 'revoked-id'], lastCalendarIds: [] };
  eqJson(T.defaultChecked(T.UI.ctx), ['c3']);

  // Off-hours booking warning logic stays intact regardless of visual overlay mode.
  const mondayDate = new Date(2026, 11, 14); // Monday
  assert.equal(T.inShift('c1', mondayDate, 9 * 60, 10 * 60), true);
  assert.equal(T.inShift('c1', mondayDate, 19 * 60, 20 * 60), false);

  T.UI.checked = new Set(['c1', 'c3']);
  T.persistChecked();
  eqJson(remembered, { ids: ['c1', 'c3'], eid: '10' });
  eqJson(JSON.parse(lsMap.get('sqnsmz.sched.checked')), ['c1', 'c3']);
});

test('gcal-server & user-preferences.js: visit_templates roundtrip, reset, and profile/templates feature split preservation', async () => {
  const f = makeBridgeFixture();
  await f.approve();
  await f.server.userPreferences({ op: 'prefsGet', employeeId: '10' });

  const set = await f.server.userPreferences({
    op: 'prefsSet',
    employeeId: '10',
    section: 'visit_templates',
    values: { defaults: { caries: { iso: 'optra', tooth: { liner: 'gic' } } } },
  });
  assert.equal(set.ok, true);
  assert.equal(set.sections.visit_templates.rev, 1);
  eqJson(set.sections.visit_templates.effective.defaults, { caries: { iso: 'optra', tooth: { liner: 'gic' } } });

  const oversized = { caries: { iso: 'x'.repeat(17000) } };
  const bad = await f.server.userPreferences({
    op: 'prefsSet',
    employeeId: '10',
    section: 'visit_templates',
    values: { defaults: oversized },
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'invalid');

  const rst = await f.server.userPreferences({ op: 'prefsReset', employeeId: '10', section: 'visit_templates' });
  assert.equal(rst.ok, true);
  eqJson(rst.sections.visit_templates.effective.defaults, {});

  // UI feature split preservation
  const ui = makePrefsUiFixture((msg) => {
    if (msg.op === 'prefsPeek') return { ok: false, code: 'empty' };
    if (msg.op === 'prefsGet') {
      return {
        ok: true, linked: true, source: 'server',
        sections: {
          script_profile: { rev: 1, values: {}, defaults: {}, effective: { label: 'Док', pos: '', color: '#2563eb', dockLayout: 'side', receptionAuto: false, features: { prim: true, ther: true, surg: false, ortho: true, plan: true, print: false, prep: true } } },
          visit_templates: { rev: 1, values: { defaults: { caries: { iso: 'optra' }, sinus: { pinsN: 4 } } }, defaults: { defaults: {} }, effective: { defaults: { caries: { iso: 'optra' }, sinus: { pinsN: 4 } } } },
        },
      };
    }
    if (msg.op === 'prefsSet' || msg.op === 'prefsReset') {
      return { ok: true, linked: true, source: 'server', sections: ui.prefs._test.state.sections };
    }
    return { ok: true };
  });
  ui.prefs.setDoctor('10');
  await new Promise((r) => setTimeout(r, 20));

  const helpers = {
    DOCK_LAYOUTS: [['side', 'Боковые кнопки']],
    FEATURES: [['prim', 'Первичный приём'], ['ther', 'Терапия'], ['surg', 'Хирургия'], ['ortho', 'Ортопедия'], ['plan', 'План лечения'], ['print', 'Печать'], ['prep', 'План подготовки']],
    COLORS: ['#2563eb'],
    dockLayout: (v) => v || 'side',
    label: (d) => d.label || d.short,
    esc: (s) => String(s),
    saveProfile() {},
    resetProfile() {},
    toast() {},
    navigate() {},
    refresh() {},
  };
  const doc = { id: 'd10', eid: '10', fio: 'Иванов', short: 'Иванов', label: 'Док', color: '#2563eb', dockLayout: 'side', features: { prim: true, ther: true, surg: false, ortho: true, plan: true, print: false, prep: true } };

  const profHtml = ui.prefs.render(doc, 'profile', helpers);
  assert.ok(profHtml.includes('data-dfeat="prim"'));
  assert.ok(profHtml.includes('data-dfeat="print"'));
  assert.ok(!profHtml.includes('data-dfeat="ther"'));
  assert.ok(!profHtml.includes('data-dfeat="surg"'));
  assert.ok(!profHtml.includes('data-dfeat="ortho"'));

  // Saving profile preserves template category flags (surg=false)
  let savedProfPatch = null;
  const fakeBtn = { disabled: false };
  const makeFakePanel = (selectors) => ({
    querySelectorAll: (sel) => selectors[sel] || [],
    querySelector: (sel) => (selectors[sel] || [])[0] || null,
  });
  const profSaveHandlers = [];
  const profSaveBtn = { disabled: false, addEventListener(ev, fn) { if (ev === 'click') profSaveHandlers.push(fn); } };
  ui.prefs.bind(makeFakePanel({ '[data-pref-save="script_profile"]': [profSaveBtn] }), doc, 'profile', {
    ...helpers,
    saveProfile(_id, patch) { savedProfPatch = patch; },
  });
  await profSaveHandlers[0]({ stopPropagation() {}, currentTarget: fakeBtn });
  assert.equal(savedProfPatch.features.surg, false);
  assert.equal(savedProfPatch.features.ther, true);
  assert.equal(savedProfPatch.features.print, false);

  ui.prefs.clearDraft();
  const tplHtml = ui.prefs.render(doc, 'templates', helpers);
  assert.ok(tplHtml.includes('data-tfeat="ther"'));
  assert.ok(tplHtml.includes('data-tfeat="surg"'));
  assert.ok(tplHtml.includes('data-tfeat="ortho"'));
  assert.ok(!tplHtml.includes('data-tfeat="prim"'));
  assert.ok(tplHtml.includes('Настроено шаблонов: 2'));
  assert.ok(tplHtml.includes('Сбросить все умолчания'));
  assert.ok(!tplHtml.includes('Удаление зуба'), 'templates settings must not list all 12 templates');

  let savedTplPatch = null;
  const tplSaveHandlers = [];
  const tplSaveBtn = { disabled: false, addEventListener(ev, fn) { if (ev === 'click') tplSaveHandlers.push(fn); } };
  ui.prefs.bind(makeFakePanel({ '[data-pref-save="templates"]': [tplSaveBtn] }), doc, 'templates', {
    ...helpers,
    saveProfile(_id, patch) { savedTplPatch = patch; },
  });
  await tplSaveHandlers[0]({ stopPropagation() {}, currentTarget: fakeBtn });
  assert.equal(savedTplPatch.features.print, false);
  assert.equal(savedTplPatch.features.prim, true);
  assert.equal(savedTplPatch.features.surg, false);
});

test('calendar skins: catalog, fallback, CSS rules, evParts display split, titleOf preserves phone', () => {
  const ui = makePrefsUiFixture((msg) => {
    if (msg.op === 'prefsPeek') return { ok: false, code: 'empty' };
    if (msg.op === 'prefsGet') {
      return { ok: true, linked: true, source: 'server', sections: { calendar: { rev: 1, values: {}, defaults: {}, effective: { skin: 'unknown', nonWorkingOverlay: 'bright', startupMode: 'last', startupCalendarIds: [], lastCalendarIds: [] }, meta: {} } } };
    }
    return { ok: true };
  });
  const doc = { id: '10', name: 'Врач', features: {} };
  const helpers = { toast() {}, refresh() {}, label: (d) => d.name || '', doctor: () => doc, allCalendars: () => [] };
  ui.prefs._test.state.sections.calendar = {
    rev: 1, values: {}, defaults: {},
    effective: { skin: 'unknown', nonWorkingOverlay: 'bright', startupMode: 'last', startupCalendarIds: [], lastCalendarIds: [] },
    meta: {},
  };
  const html = ui.prefs.render(doc, 'calendar', helpers);
  assert.ok(html.includes('Google-календарь'));
  assert.ok(html.includes('Медкарта (МИС)'));
  assert.ok(html.includes('Журнал приёма (Бланк)'));
  assert.ok(html.includes('Контур (Монитор)'));

  const normUnknown = ui.prefs.calendarPrefs('10');
  assert.equal(normUnknown.skin, 'google');

  const schedSrc = fs.readFileSync(require.resolve('../sched.js'), 'utf8');
  assert.ok(schedSrc.includes('[data-calendar-skin="medcard"]'));
  assert.ok(schedSrc.includes('[data-calendar-skin="journal"]'));
  assert.ok(schedSrc.includes('[data-calendar-skin="contour"]'));

  const ctx = vm.createContext({
    location: { origin: ORIGIN },
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} },
    crypto: crypto.webcrypto,
  });
  vm.runInContext(schedSrc, ctx);
  const T = ctx.SQNSMZ_SCHED._test;

  eqJson(T.evParts('Иванов И. И. · +7 916 402-11-84 · пломба 36, 37'), {
    name: 'Иванов И. И.',
    phone: '+7 916 402-11-84',
    proc: 'пломба 36, 37',
  });
  eqJson(T.evParts('Иванов И. И. · пломба 36'), {
    name: 'Иванов И. И.',
    phone: '',
    proc: 'пломба 36',
  });
  eqJson(T.evParts('Собрание клиники'), {
    name: 'Собрание клиники',
    phone: '',
    proc: '',
  });
  assert.equal(
    T.titleOf({ name: 'Иванов И. И.', tel: '+7 (916) 402-11-84', manual: true, what: 'пломба 36' }),
    'Иванов И. И. · 79164021184 · пломба 36'
  );
});
