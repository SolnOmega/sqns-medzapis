// node --test tests/visit-template-defaults.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const eqJson = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

function makeFixture(initialDefaults = {}) {
  const store = JSON.parse(JSON.stringify(initialDefaults));
  const savedCalls = [];
  const resetCalls = [];
  const toasts = [];
  const ls = new Map();
  let rerenders = 0;

  const ctx = vm.createContext({
    console,
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; },
    clearTimeout,
    localStorage: {
      getItem: (k) => ls.get(k) ?? null,
      setItem: (k, v) => ls.set(k, v),
      removeItem: (k) => ls.delete(k),
    },
    document: { querySelector: () => null },
    window: {},
    SQNSMZ_TEETH: {
      css: '',
      render: () => '',
      bind() {},
      mkTooth: () => ({}),
    },
    SQNSMZ_PREFS: {
      templateDefaultsFor: (scnId) => (store[scnId] ? JSON.parse(JSON.stringify(store[scnId])) : null),
      async saveTemplateDefaults(scnId, obj) {
        savedCalls.push({ scnId, obj: JSON.parse(JSON.stringify(obj)) });
        if (obj && Object.keys(obj).length) store[scnId] = JSON.parse(JSON.stringify(obj));
        else delete store[scnId];
        return { ok: true, localOnly: true };
      },
      async resetTemplateDefaults(scnId) {
        resetCalls.push(scnId);
        delete store[scnId];
        return { ok: true, localOnly: true };
      },
    },
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;

  vm.runInContext(fs.readFileSync(require.resolve('../services.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(require.resolve('../ortho.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(require.resolve('../svc-engine.js'), 'utf8'), ctx);

  const API = {
    fmtTooth: (t) => (String(t).length === 2 ? t[0] + '.' + t[1] : String(t)),
    marks: () => ({ missing: [], implant: [] }),
    rerender: () => { rerenders++; },
    toast: (msg, lv) => { toasts.push({ msg, lv }); },
    rebuild() {},
    page: () => ({ formula: null, plans: [], history: null }),
  };

  return {
    view: ctx.SQNSMZ_SVCVIEW,
    T: ctx.SQNSMZ_SVCVIEW._test,
    store,
    savedCalls,
    resetCalls,
    toasts,
    API,
    getRerenders: () => rerenders,
  };
}

test('built-in defaults remain intact without personal overrides', () => {
  const f = makeFixture({});
  const c = f.T.fresh('caries');
  assert.equal(c.params.visit, 'repeat');
  assert.equal(c.params.iso, 'dam');
  assert.equal(c.params.anest, true);
  assert.equal(c.params.appl, false);
  c.teeth = ['16'];
  f.T.autoParams(c);
  assert.equal(c.params.tooth['16'].grind, true);
  assert.equal(c.params.tooth['16'].liner, null);
  assert.equal(c.params.tooth['16'].fills[0].mat, 'photo');
  assert.equal(c.params.tooth['16'].fills[0].cls, '');

  const s = f.T.fresh('sinus');
  assert.equal(s.params.bone, true);
  eqJson(s.params.boneStock, {});
  assert.equal(s.params.pins, false);
  assert.equal(s.params.pinsN, null);
});

test('personal overrides apply cleanly to fresh(), cardDefaults(), and perTooth autoParams()', () => {
  const f = makeFixture({
    caries: { visit: 'first', iso: 'optra', tooth: { grind: false, liner: 'gic', fillMat: 'aesth' } },
    sinus: { boneStock: { '229': 1 }, membStock: { '232': 1 }, pins: true, pinsN: 4 },
    extraction: { method: 'complex', sutures: true, prf: true, tubes: 2 },
    pulpitis: { tooth: { pass: 'good', next: 'ca' } },
  });

  const c = f.T.fresh('caries');
  assert.equal(c.params.visit, 'first');
  assert.equal(c.params.iso, 'optra');
  c.teeth = ['26'];
  f.T.autoParams(c);
  assert.equal(c.params.tooth['26'].grind, false);
  assert.equal(c.params.tooth['26'].liner, 'gic');
  assert.equal(c.params.tooth['26'].fills[0].mat, 'aesth');
  assert.equal(c.params.tooth['26'].fills[0].cls, '');

  const s = f.T.fresh('sinus');
  eqJson(s.params.boneStock, { '229': 1 });
  eqJson(s.params.membStock, { '232': 1 });
  assert.equal(s.params.pins, true);
  assert.equal(s.params.pinsN, 4);

  const ex = f.T.fresh('extraction');
  assert.equal(ex.params.sutures, true);
  assert.equal(ex.params.prf, true);
  assert.equal(ex.params.tubes, 2);
  ex.teeth = ['38'];
  f.T.autoParams(ex);
  assert.equal(ex.params.method['38'], 'complex');
  // sutures was explicitly overridden, so autoParams keeps it true even on a single tooth
  assert.equal(ex.params.sutures, true);

  const p = f.T.fresh('pulpitis');
  p.teeth = ['11'];
  f.T.autoParams(p);
  assert.equal(p.params.tooth['11'].pass.mode, 'good');
  assert.equal(p.params.tooth['11'].next, 'ca');
});

test('0/1/2+ teeth rules, forbidden fields stripped, and describeOverrides works', () => {
  const f = makeFixture({
    caries: { tooth: { liner: 'cal' } },
  });

  const sc = f.T.scnById('caries');
  const st0 = f.T.fresh('caries');
  st0.params.iso = 'optra';
  assert.equal(f.T.canSaveDefaults(sc, st0).ok, true);
  // 0 teeth preserves previous tooth override
  eqJson(f.T.extractOverrides(sc, st0), { iso: 'optra', tooth: { liner: 'cal' } });

  // 1 tooth extracts allowlisted tooth fields and strips Black class, adv complications, tooth number, infil/cond
  const st1 = f.T.fresh('caries');
  st1.teeth = ['16'];
  f.T.autoParams(st1);
  st1.params.iso = 'optra';
  st1.params.infil = 3;
  st1.params.cond = 2;
  st1.params.tooth['16'].grind = false;
  st1.params.tooth['16'].liner = 'both';
  st1.params.tooth['16'].fills = [{ mat: 'cem', cls: 'II' }, { mat: 'photo', cls: 'I' }];
  st1.params.tooth['16'].crownTrep = true;
  st1.params.tooth['16'].tempOff = true;
  const diff = f.T.extractOverrides(sc, st1);
  eqJson(diff, {
    iso: 'optra',
    tooth: { grind: false, liner: 'both', fillMat: 'cem' },
  });
  const desc = f.T.describeOverrides(sc, diff);
  assert.ok(desc.some((s) => s.includes('Изоляция') && s.includes('OptraGate')));
  assert.ok(desc.some((s) => s.includes('Материал пломбы') && s.includes('Цемент')));

  // Pulpitis mix mode & adv complications are never extracted
  const pSc = f.T.scnById('pulpitis');
  const pSt = f.T.fresh('pulpitis');
  pSt.teeth = ['16'];
  f.T.autoParams(pSt);
  pSt.params.tooth['16'].pass = { mode: 'mix', n: { bad: 2, good: 1 } };
  pSt.params.tooth['16'].taper = 2;
  pSt.params.tooth['16'].wall = true;
  pSt.params.tooth['16'].usFrag = true;
  pSt.params.tooth['16'].perfWall = true;
  pSt.params.tooth['16'].perfFloor = true;
  eqJson(f.T.extractOverrides(pSc, pSt), {});

  // 2+ teeth disables saving on teethCards & perTooth scenarios
  const st2 = f.T.fresh('caries');
  st2.teeth = ['16', '26'];
  assert.equal(f.T.canSaveDefaults(sc, st2).ok, false);
  assert.ok(f.T.canSaveDefaults(sc, st2).reason.includes('одного зуба'));

  const exSc = f.T.scnById('extraction');
  const ex2 = f.T.fresh('extraction');
  ex2.teeth = ['18', '28'];
  assert.equal(f.T.canSaveDefaults(exSc, ex2).ok, false);
});

test('treatment plan stateFrom() and blockState() ignore personal defaults', () => {
  const f = makeFixture({
    caries: { visit: 'first', iso: 'optra', tooth: { liner: 'both', grind: false } },
    sinus: { boneStock: { '229': 1 }, pins: true, pinsN: 5 },
  });

  const restored = f.T.stateFrom({ scn: 'caries', teeth: ['16'] });
  assert.equal(restored.params.visit, 'repeat');
  assert.equal(restored.params.iso, 'dam');
  assert.equal(restored.params.tooth['16'].grind, true);
  assert.equal(restored.params.tooth['16'].liner, null);

  const blk = f.T.blockState({ json: { scn: 'sinus', teeth: ['16', '17'], params: { bone: true, boneStock: {}, pins: false, pinsN: null } }, trim: true }, ['16']);
  eqJson(blk.params.boneStock, {});
  assert.equal(blk.params.pins, false);
  assert.equal(blk.params.pinsN, null);
});

test('UI indicator dot and dropdown appear only with saved defaults; reset restores baseline and keeps tooth', async () => {
  const f = makeFixture({});
  const st = f.T.fresh('caries');
  st.teeth = ['16'];
  f.T.autoParams(st);
  f.T.setState(st);

  // No overrides -> no dot, no dropdown arrow
  let rendered = f.view.render(f.API).body;
  assert.ok(rendered.includes('data-tpldef="save"'));
  assert.ok(!rendered.includes('tpldef-dot'));
  assert.ok(!rendered.includes('data-tpldef="menu"'));

  // Change parameter and save via UI confirmation
  st.params.iso = 'optra';
  st.params.tooth['16'].liner = 'gic';

  const clickAction = async (actName) => {
    const listeners = [];
    const btn = {
      dataset: { tpldef: actName },
      disabled: false,
      addEventListener(ev, fn) { if (ev === 'click') listeners.push(fn); },
    };
    const fakePanel = {
      querySelectorAll: (sel) => (sel === '[data-tpldef]' ? [btn] : []),
      querySelector: () => null,
    };
    f.view.bind(fakePanel, f.API);
    await listeners[0]({ currentTarget: btn });
  };

  await clickAction('save');
  rendered = f.view.render(f.API).body;
  assert.ok(rendered.includes('Сохранить для «Кариес»'));
  assert.ok(rendered.includes('OptraGate'));

  await clickAction('confirm-save');
  assert.equal(f.savedCalls.length, 1);
  rendered = f.view.render(f.API).body;
  assert.ok(rendered.includes('tpldef-dot'));
  assert.ok(rendered.includes('data-tpldef="menu"'));
  assert.ok(rendered.includes('Ваши умолчания'));

  // Open menu -> ask reset -> confirm reset
  await clickAction('menu');
  assert.ok(f.view.render(f.API).body.includes('data-tpldef="ask-reset"'));
  await clickAction('ask-reset');
  assert.ok(f.view.render(f.API).body.includes('Точно сбросить сохранённые умолчания'));
  await clickAction('confirm-reset');

  assert.equal(f.resetCalls.length, 1);
  const after = f.T.state();
  eqJson(after.teeth, ['16']);
  assert.equal(after.params.iso, 'dam');
  assert.equal(after.params.tooth['16'].liner, null);
  rendered = f.view.render(f.API).body;
  assert.ok(!rendered.includes('tpldef-dot'));
  assert.ok(!rendered.includes('data-tpldef="menu"'));
});
