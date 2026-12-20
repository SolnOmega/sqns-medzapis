/* Tests for Stage 2 Recommendations module (gcal-server.js, user-preferences.js, recommendations.js, templates.js sync). */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
  };
}

function makeSandbox(extra = {}) {
  const localStorage = makeStorage();
  const listeners = new Map();
  const posted = [];
  const docListeners = new Map();
  const ctx = {
    console,
    crypto: require('node:crypto').webcrypto,
    URL,
    Blob,
    TextEncoder,
    Uint8Array,
    atob,
    btoa,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    Date,
    Math,
    JSON,
    Object,
    Array,
    Set,
    Map,
    RegExp,
    Error,
    Number,
    String,
    Boolean,
    Promise,
    localStorage,
    location: { origin: 'https://app2.sqns.ru', href: 'https://app2.sqns.ru/' },
    document: {
      visibilityState: 'visible',
      documentElement: {},
      querySelector: () => null,
      addEventListener: (t, fn) => {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      createElement: (tag) => {
        if (tag === 'canvas') {
          return {
            width: 0,
            height: 0,
            getContext: () => ({
              scale() {}, fillRect() {}, strokeRect() {}, fillText() {}, drawImage() {},
              measureText: (s) => ({ width: String(s).length * 6.5 }),
              fillStyle: '', strokeStyle: '', font: '', textAlign: 'left',
            }),
            toDataURL: () => 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/',
            toBlob: (cb) => cb(new Blob(['PNGDATA'], { type: 'image/png' })),
          };
        }
        return {
          style: {},
          setAttribute() {},
          addEventListener() {},
          remove() {},
          click() {},
          contentDocument: { open() {}, write() {}, close() {} },
          contentWindow: { focus() {}, print() {} },
        };
      },
      body: { appendChild() {} },
    },
    window: null,
    navigator: {},
    ...extra,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.addEventListener = (t, fn) => {
    if (!listeners.has(t)) listeners.set(t, []);
    listeners.get(t).push(fn);
  };
  ctx.removeEventListener = (t, fn) => {
    const arr = listeners.get(t);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  };
  ctx.postMessage = (msg) => { posted.push(msg); };
  ctx._emit = (type, event) => {
    for (const fn of [...(listeners.get(type) || [])]) fn(event);
  };
  ctx._posted = posted;
  vm.createContext(ctx);
  return ctx;
}

function loadScript(ctx, relPath) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  vm.runInContext(code, ctx, { filename: relPath });
}

async function run() {
  let passed = 0;
  const test = async (name, fn) => {
    await fn();
    passed++;
    console.log('OK · ' + name);
  };

  await test('recommendations.js: markup escaping, A4/A5 print HTML, master toggle OFF', async () => {
    const ctx = makeSandbox();
    ctx.SQNSMZ_PRINT = {
      getSet: () => ({ org: { name: 'Клиника ОМЕГА', addr: 'ул. Примерная 1', phone: '+7 900 000-00-00' }, logo: '' }),
      headerHtml: (s) => '<div class="hd"><div class="org"><b>' + s.org.name + '</b></div></div>',
    };
    loadScript(ctx, 'recommendations.js');
    const R = ctx.SQNSMZ_RECS;
    const T = R._test;

    // XSS escaping in mini-markup
    const safe = T.renderMarkupHtml('## Заголовок <script>alert(1)</script>\n- Пункт **важно**\n! Внимание');
    assert.ok(!safe.includes('<script>'));
    assert.ok(safe.includes('&lt;script&gt;'));
    assert.ok(safe.includes('<strong>важно</strong>'));
    assert.ok(safe.includes('class="rec-warn"'));

    // A4 print with prescriptions enabled
    const implant = R.getTemplate('post_implant');
    const stOn = T.normalizeBuilderState(R.getCatalog().builders.surg_rx, implant.builderDefaults);
    const htmlA4 = T.buildPrintHtml(implant, stOn, ctx.SQNSMZ_PRINT.getSet(), { date: '19.12.2026', doctor: 'Иванов И. И.', patient: 'Петров П. П.' });
    assert.ok(htmlA4.includes('@page{size:A4 portrait;'));
    assert.ok(htmlA4.includes('Индивидуальные назначения'));
    assert.ok(htmlA4.includes('Амоксиклав 875 мг + 125 мг'));
    assert.ok(htmlA4.includes('Клиника ОМЕГА'));

    // Master toggle OFF hides prescription block
    const stOff = { ...stOn, enabled: false };
    const htmlOff = T.buildPrintHtml(implant, stOff, ctx.SQNSMZ_PRINT.getSet(), { date: '19.12.2026', doctor: '', patient: '' });
    assert.ok(!htmlOff.includes('Индивидуальные назначения'));
    assert.ok(!htmlOff.includes('Амоксиклав'));

    // A5 print format for post_extraction
    const ext = R.getTemplate('post_extraction');
    const htmlA5 = T.buildPrintHtml(ext, T.normalizeBuilderState(R.getCatalog().builders.surg_rx, ext.builderDefaults), ctx.SQNSMZ_PRINT.getSet(), { date: '19.12.2026', doctor: '', patient: '' });
    assert.ok(htmlA5.includes('@page{size:A5 portrait;'));
    assert.ok(htmlA5.includes('fmt-a5'));
  });

  await test('recommendations.js: PDF 1.4 binary generation and PNG clipboard helper', async () => {
    const written = [];
    const ctx = makeSandbox({
      ClipboardItem: class { constructor(data) { this.data = data; } },
      navigator: { clipboard: { write: async (items) => { written.push(items); } } },
    });
    loadScript(ctx, 'recommendations.js');
    const R = ctx.SQNSMZ_RECS;
    const T = R._test;

    const bytes = T.buildPdfBytes(['/9j/4AAQSkZJRgABAQEASABIAAD/']);
    const buf = Buffer.concat(bytes.map((b) => Buffer.from(b)));
    const head = buf.slice(0, 8).toString('latin1');
    const tail = buf.slice(-16).toString('latin1');
    assert.equal(head, '%PDF-1.4');
    assert.ok(tail.includes('%%EOF'));

    // Switch active category to ther (hygiene_home is fixed in Терапия) and verify row buttons inside standalone list view
    ctx.SQNSMZ_PRINT = { getSet: () => ({ org: {}, logo: '' }), printHtml: async () => {} };
    const printedRes = R.openForScenario('hygiene', {}, { toast: () => {} }, { returnTo: 'svc' });
    assert.equal(printedRes.action, 'printed');
    assert.equal(R.isActive(), false);
    R.openList();
    assert.equal(R.isActive(), true);
    const view = R.renderInPrint({});
    assert.ok(view.body.includes('data-rec-png="hygiene_home"'));
    assert.ok(view.body.includes('data-rec-pdf="hygiene_home"'));
    assert.ok(view.body.includes('data-rec-print="hygiene_home"'));
    assert.ok(view.body.includes('data-rec-list-back="1"'));
  });

  await test('recommendations.js: allergy auto-adaptation and bidirectional visitRx sync', async () => {
    const ctx = makeSandbox();
    let activeAllergies = { keys: ['pen', 'nsaid'], al: ['Пенициллины', 'НПВС'], inf: [] };
    ctx.SQNSMZ_FORMULA = { alerts: () => activeAllergies };
    loadScript(ctx, 'recommendations.js');
    const R = ctx.SQNSMZ_RECS;
    const T = R._test;

    R.setVisitContext('100', '200');
    const tpl = R.getTemplate('post_implant');
    T.initBuilderFor(tpl, { fromVisit: true });
    const st = T.getBuilderState();
    assert.ok(st.groups.abx.items.some((x) => x.id === 'cif'));
    assert.ok(!st.groups.abx.items.some((x) => /^amx/.test(x.id)));
    assert.equal(st.groups.pain.enabled, false);
    assert.ok(T.getAllergyNotes().length >= 2);

    // Clear allergies, test warnings on explicit pen/nsaid selection
    st.groups.abx.items = [{ id: 'amx875', perDay: 2, days: 5, timing: '' }];
    st.groups.pain.enabled = true;
    st.groups.pain.items = [{ id: 'nimesil', perDay: 0, days: 3, timing: '' }];
    const warns = T.checkAllergyWarnings(R.getCatalog().builders.surg_rx, st);
    assert.equal(warns.length, 2);

    // Recommendations -> Diary publish & mapping (includes antihistamine, followUp, note)
    activeAllergies = { keys: [], al: [], inf: [] };
    st.groups.abx.items = [{ id: 'cif', perDay: 2, days: 7, timing: 'после еды' }];
    st.groups.antihistamine = { enabled: true, items: [{ id: 'cetrin', perDay: 1, days: 5, timing: 'на ночь' }] };
    st.followUp = { enabled: true, days: 14 };
    st.note = 'Полоскания с 3-го дня';
    R.publishVisitRx('surg_rx', st, 'recs');
    const vrx = R.getVisitRx();
    assert.equal(vrx.source, 'recs');
    assert.ok(vrx.diaryText.toLowerCase().includes('цифран ст 500 мг'));
    assert.ok(vrx.diaryText.includes('Цетрин 10 мг'));
    assert.ok(vrx.diaryText.includes('14 дней'));
    assert.ok(vrx.diaryText.includes('Полоскания с 3-го дня'));

    const mapped = R.mapVisitRxToDiaryParams(vrx);
    assert.equal(mapped.rxAbx, true);
    assert.equal(mapped.abx, 'cif');
    assert.equal(mapped.rxPain, true);
    assert.equal(mapped.rinse, 'chx');

    // Diary -> Recommendations sync
    R.syncFromDiary({ rxAbx: false, abx: 'amx500', rxPain: true, rinse: 'rot' });
    T.initBuilderFor(tpl, { fromVisit: true });
    assert.equal(T.getFromDiaryBanner(), true);
    const stFromDiary = T.getBuilderState();
    assert.equal(stFromDiary.groups.abx.enabled, false);
    assert.equal(stFromDiary.groups.rinse.items[0].id, 'rotokan');

    // Changing patient/visit wipes visitRx completely!
    R.setVisitContext('999', '888');
    assert.equal(R.getVisitRx(), null);
  });

  await test('recommendations.js: scenario matching and fixed direct-print behavior', async () => {
    const ctx = makeSandbox();
    loadScript(ctx, 'recommendations.js');
    const R = ctx.SQNSMZ_RECS;
    const T = R._test;

    assert.equal(T.pickScenarioTemplate('implant', {}).id, 'post_implant');
    assert.equal(T.pickScenarioTemplate('extraction', {}).id, 'post_extraction');
    assert.equal(T.pickScenarioTemplate('hygiene', {}).id, 'hygiene_home');
    assert.equal(T.pickScenarioTemplate('implant', { sinus: true }).id, 'post_implant');
    assert.equal(T.pickScenarioTemplate('caries', {}), null);
    assert.equal(T.pickScenarioTemplate(null, { scenarios: ['extraction', 'implant'] }).id, 'post_implant');
    assert.equal(T.pickScenarioTemplate(null, { scenarios: ['hygiene'] }).id, 'hygiene_home');

    const svcCode = fs.readFileSync(path.join(ROOT, 'svc-engine.js'), 'utf8');
    assert.ok(svcCode.includes('(hasItems() && !SS.busy ? actBtn + recBtn : \'\')'));

    // Fixed template does NOT open constructor
    const toasts = [];
    ctx.SQNSMZ_PRINT = { getSet: () => ({ org: {}, logo: '' }), printHtml: async () => {} };
    const rFixed = R.openForScenario('hygiene', {}, { toast: (m) => toasts.push(m) }, { returnTo: 'svc' });
    assert.equal(rFixed.action, 'printed');
    assert.equal(R.isBuilderOpen(), false);
    assert.equal(R.isActive(), false);
    assert.ok(toasts.some((m) => m.includes('Гигиена полости рта')));

    // Editable template opens constructor with return-to-visit navigation
    const rBuild = R.openForScenario('extraction', {}, { toast: () => {} }, { returnTo: 'svc' });
    assert.equal(rBuild.action, 'builder');
    assert.equal(R.isBuilderOpen(), true);
    assert.equal(T.getActiveTplId(), 'post_extraction');
  });

  await test('print.js + recommendations.js: compact subsection entry and smart back navigation', async () => {
    const ctx = makeSandbox();
    loadScript(ctx, 'recommendations.js');
    loadScript(ctx, 'print.js');
    const R = ctx.SQNSMZ_RECS;
    const PR = ctx.SQNSMZ_PRINT;

    assert.equal(R.visibleCount(), 3);
    // Print root shows compact entry and does NOT inline template rows
    const rootView = PR.render({});
    assert.ok(rootView.body.includes('data-pr="recs"'));
    assert.ok(!rootView.body.includes('data-rec-print='));
    assert.ok(!rootView.body.includes('data-rec-png='));

    // Minimal DOM stub for bindInPrint
    const makePanel = () => {
      const handlers = new Map();
      return {
        querySelectorAll(sel) {
          return [{
            dataset: {},
            addEventListener: (ev, fn) => handlers.set(sel + ':' + ev, fn),
          }];
        },
        querySelector: () => null,
        trigger(sel, ev = 'click') {
          const fn = handlers.get(sel + ':' + ev);
          if (fn) fn({ currentTarget: { dataset: {} }, stopPropagation() {} });
        },
      };
    };

    // Opened from Visit into builder -> Back calls backToVisit() and closes recommendations
    let returnedToVisit = 0;
    let rerendered = 0;
    const apiSvc = {
      toast: () => {},
      rerender: () => { rerendered++; },
      backToVisit: () => { returnedToVisit++; },
    };
    R.openForScenario('implant', {}, apiSvc, { returnTo: 'svc' });
    const svcView = R.renderInPrint(apiSvc);
    assert.ok(svcView.body.includes('← К визиту'));
    assert.ok(svcView.foot.includes('← К визиту'));
    const p1 = makePanel();
    R.bindInPrint(p1, apiSvc);
    p1.trigger('[data-rec-back]');
    assert.equal(returnedToVisit, 1);
    assert.equal(R.isActive(), false);

    // Opened from Print list -> Builder back goes to list -> List back goes to Print root
    R.openList();
    assert.equal(R.isActive(), true);
    const listView = PR.render({});
    assert.ok(listView.body.includes('data-rec-list-back="1"'));
    assert.ok(listView.body.includes('← Печать'));
    R._test.initBuilderFor(R.getTemplate('post_implant'), { fromVisit: false, returnTo: 'list' });
    const bView = R.renderInPrint(apiSvc);
    assert.ok(bView.body.includes('← Назад'));
    const p2 = makePanel();
    R.bindInPrint(p2, apiSvc);
    p2.trigger('[data-rec-back]');
    assert.equal(R.isBuilderOpen(), false);
    assert.equal(R.isActive(), true);
    const p3 = makePanel();
    R.bindInPrint(p3, apiSvc);
    p3.trigger('[data-rec-list-back]');
    assert.equal(R.isActive(), false);
    assert.equal(returnedToVisit, 1);
    assert.ok(rerendered >= 2);
  });

  await test('recommendations.js: clinic settings local edit, override flag, and reset', async () => {
    const ctx = makeSandbox();
    loadScript(ctx, 'recommendations.js');
    const R = ctx.SQNSMZ_RECS;
    const T = R._test;

    T.startEditClinic('post_implant');
    const html = R.renderSettings();
    assert.ok(html.body.includes('data-recs-text'));
    assert.ok(html.body.includes('data-recs-fmt'));
    assert.ok(html.body.includes('data-recs-hidden'));

    ctx.localStorage.setItem(T.LOCAL_CLINIC_KEY, JSON.stringify({
      templates: { post_implant: { printText: '## Своя памятка', printFormat: 'a5', hidden: false } },
    }));
    const updated = R.getTemplate('post_implant');
    assert.equal(updated.printText, '## Своя памятка');
    assert.equal(updated.printFormat, 'a5');
    assert.equal(updated.textOverridden, true);
    assert.equal(updated.formatOverridden, true);
  });

  await test('user-preferences.js: recommendations section local fallback, favorites, defaults, UI', async () => {
    const ctx = makeSandbox();
    loadScript(ctx, 'user-preferences.js');
    const P = ctx.SQNSMZ_PREFS;
    P.setDoctor('101');

    const plain = (v) => JSON.parse(JSON.stringify(v));
    assert.equal(P.sectionVisible('recommendations'), true);
    assert.deepEqual(plain(P.recPrefs().enabledCategories), { ther: true, surg: true, ortho: true });

    await P.saveRecCategories({ ther: true, surg: true, ortho: false });
    assert.deepEqual(plain(P.recPrefs().enabledCategories), { ther: true, surg: true, ortho: false });

    await P.toggleRecFavorite('post_implant');
    await P.toggleRecFavorite('hygiene_home');
    assert.deepEqual(plain(P.recPrefs().favorites), ['post_implant', 'hygiene_home']);
    await P.toggleRecFavorite('post_implant');
    assert.deepEqual(plain(P.recPrefs().favorites), ['hygiene_home']);

    await P.saveRecTemplateDefaults('post_implant', { enabled: true, note: 'Особая схема' });
    assert.equal(P.recPrefs().templateDefaults.post_implant.note, 'Особая схема');

    const menuHtml = P.render({ id: 'd1', fio: 'Иванов И. И.', features: {} }, '', { label: (d) => d.fio, COLORS: ['#000'], FEATURES: [], DOCK_LAYOUTS: [] });
    assert.ok(menuHtml.includes('data-pref-sec="recommendations"'));
    const secHtml = P.render({ id: 'd1', fio: 'Иванов И. И.', features: {} }, 'recommendations', { label: (d) => d.fio });
    assert.ok(secHtml.includes('data-rec-cat="ther"'));
    assert.ok(secHtml.includes('data-rec-cat="ortho"'));
    assert.ok(secHtml.includes('data-rec-rst-tpl="post_implant"'));

    await P.resetRecTemplateDefaults('post_implant');
    assert.equal(P.recPrefs().templateDefaults.post_implant, undefined);
  });

  await test('gcal-server.js: recPeek, recGetCatalog, offline cache, upgrade, recSetClinic conflict', async () => {
    const gm = new Map();
    const serverResponses = [];
    let statusFlags = { ok: true, service: 'sqns-personal', instance: 'a'.repeat(32), scriptCalendar: true, printSettings: true, userPreferences: true, recommendations: true };
    const ctx = makeSandbox({
      GM_getValue: (k, d) => (gm.has(k) ? gm.get(k) : d),
      GM_setValue: (k, v) => { gm.set(k, JSON.parse(JSON.stringify(v))); },
      GM_deleteValue: (k) => { gm.delete(k); },
      GM_xmlhttpRequest: ({ url, data, onload, onerror }) => {
        const body = JSON.parse(data);
        if (url.endsWith('/api/server/v1/calendar') && body.op === 'status') {
          onload({ status: 200, responseText: JSON.stringify(statusFlags) });
          return;
        }
        if (url.endsWith('/api/server/v1/calendar') && body.op === 'connect') {
          onload({ status: 200, responseText: JSON.stringify({ ok: true, state: 'approved', bearer: 'tok', ttl: 600 }) });
          return;
        }
        const next = serverResponses.shift();
        if (next === 'offline') { onerror(); return; }
        onload({ status: 200, responseText: JSON.stringify(next || { ok: false, code: 'invalid' }) });
      },
      fetch: async () => { throw new Error('offline'); },
    });
    const inst = 'a'.repeat(32);
    ctx.localStorage.setItem('sqnsmz.serverAddresses', JSON.stringify({
      local: 'https://192.168.1.130:8444',
      external: '',
      instance: inst,
    }));
    gm.set('personal-v1:https://app2.sqns.ru', {
      local: 'https://192.168.1.130:8444',
      external: '',
      instance: inst,
      secret: 's'.repeat(64),
      state: 'approved',
      code: 'DEV1',
    });
    loadScript(ctx, 'gcal-server.js');
    const S = vm.runInContext('SQNS_GCAL_SERVER', ctx);

    // Empty peek initially
    const p0 = await S.recommendations({ op: 'recPeek' });
    assert.equal(p0.code, 'empty');

    // Server without recommendations flag -> upgrade
    statusFlags.recommendations = false;
    const upg = await S.recommendations({ op: 'recGetCatalog' });
    assert.equal(upg.code, 'upgrade');
    statusFlags.recommendations = true;

    // Fetch catalog and cache it
    serverResponses.push({ ok: true, catalogVersion: 1, clinicRev: 2, categories: [], builders: {}, templates: [{ id: 't1' }] });
    const cat = await S.recommendations({ op: 'recGetCatalog' });
    assert.equal(cat.ok, true);
    assert.equal(cat.data.clinicRev, 2);

    // Offline falls back to cached catalog
    serverResponses.push('offline');
    const off = await S.recommendations({ op: 'recGetCatalog' });
    assert.equal(off.ok, true);
    assert.equal(off.offline, true);
    assert.equal(off.data.clinicRev, 2);

    // Conflict propagates cleanly
    serverResponses.push({ ok: false, code: 'conflict', current: { rev: 3 } });
    const conf = await S.recommendations({ op: 'recSetClinic', clinicOp: 'setTemplate', expectedRev: 2, templateId: 't1', printFormat: 'a5' });
    assert.equal(conf.ok, false);
    assert.equal(conf.code, 'conflict');
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
}

run().catch((err) => { console.error(err); process.exit(1); });
