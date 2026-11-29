/* SQNS · Помощник медзаписи — ВКЛАДКА «ПОДГОТОВКА»: план подготовки к протезированию (терапия и хирургия по зубам).
 * Ортопед отмечает на схеме зубов, что нужно сделать (кариес, эндо, удаление, имплант…); скрипт делит план
 * на терапевтическую и хирургическую подготовку, строкой на каждый зуб. Выполненное отмечается галочкой — кто и когда.
 * Хранение: отдельный план лечения SQNS «План подготовки» без услуг; позиции — в его комментарии
 * ([sqnsmz-prep:v1]{…}; поля нет в интерфейсе, в печать не попадает). Активным план не делается.
 * Перед каждой записью рецепт перечитывается с сервера и изменения сливаются по позициям — два врача не затирают друг друга.
 * Во вкладке «Услуги» (svc-engine.js): плашка с невыполненной подготовкой (клик — сценарий с этим зубом) и блок
 * «Отметить выполненное в плане подготовки» — после добавления услуг позиции отмечаются сами (по услугам и зубам).
 * Панель — engine.js (вызывает render/bind отсюда).
 */
(function () {
  'use strict';
  const MARK = '[sqnsmz-prep:v1]';
  const TITLE = 'План подготовки';
  const C = () => globalThis.SQNSMZ_CONFIG || {};
  const PV = () => globalThis.SQNSMZ_PLANVIEW || null;
  const DOCS = () => globalThis.SQNSMZ_DOCTORS || null;
  const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  const up = (sc, fn) => { let p = sc; while (p) { if (own(p, fn) && typeof p[fn] === 'function') return p; p = p.$parent; } return null; };
  const scopeOf = (el) => { try { return window.angular.element(el).scope(); } catch (e) { return null; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const applyRoot = (s) => { const r = s && (s.$root || s); if (r && !r.$$phase) r.$apply(); };
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const badge = (lvl, t) => '<span class="badge ' + lvl + '"><span class="dot"></span>' + esc(t) + '</span>';
  const fmt = (t) => (String(t).length === 2 ? String(t)[0] + '.' + String(t)[1] : String(t));
  const p2 = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + d.getFullYear(); };
  // дата визита: «dd.mm.yyyy» или ISO → «dd.mm.yyyy»
  function dmy(v) {
    const s = String(v || ''); let m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/); if (m) return m[1] + '.' + m[2] + '.' + m[3];
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '.' + m[2] + '.' + m[1] : today();
  }
  const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------------- что бывает в плане ---------------- */
  // s — буква на схеме; scn — сценарий вкладки «Услуги»; done / prog — услуги (id прайса, как в services.js), по которым позиция
  // выполнена / в процессе (эндо в несколько визитов: каналы обработаны, временно запломбированы)
  const PROG_ENDO = [37, 38, 40, 41, 42, 43, 44, 45, 46, 48];
  const KINDS = {
    hyg:    { t: 'Профессиональная гигиена', s: '', cat: 'ther', ord: 0, noTooth: true, scn: 'hygiene', done: [55, 56, 57] },
    caries: { t: 'Лечение кариеса', b: 'Кариес', s: 'С', cat: 'ther', ord: 1, scn: 'caries', done: [28, 29, 30, 31, 32, 33] },
    endo:   { t: 'Эндолечение', b: 'Эндо', s: 'Э', cat: 'ther', ord: 2, scn: 'pulpitis', done: [49, 50, 51, 52], prog: PROG_ENDO },
    reendo: { t: 'Перелечивание каналов', b: 'Перелечивание', s: 'ПЭ', cat: 'ther', ord: 3, scn: 'periodontitis', done: [49, 50, 51, 52], prog: PROG_ENDO },
    ext:    { t: 'Удаление', b: 'Удаление', s: 'У', cat: 'surg', ord: 4, scn: 'extraction', done: [187, 188, 189] },
    impl:   { t: 'Установка имплантата', b: 'Имплант', s: 'Им', cat: 'surg', ord: 5, scn: 'implant', done: [212, 213] },
    bone:   { t: 'Костная пластика', b: 'Костная пластика', s: 'КП', cat: 'surg', ord: 6, scn: 'nkr', done: [224, 225] },
    sinus:  { t: 'Синус-лифтинг', b: 'Синус-лифт', s: 'СЛ', cat: 'surg', ord: 7, scn: 'sinus', done: [222, 223] },
    other:  { t: 'Другое', s: '•', ord: 9 },
  };
  const BRUSHES = ['caries', 'endo', 'reendo', 'ext', 'impl', 'bone', 'sinus'];
  const CATN = { ther: 'Терапевтическая подготовка', surg: 'Хирургическая подготовка' };
  const catOf = (it) => (it.k === 'other' ? it.cat || 'ther' : (KINDS[it.k] || {}).cat || 'ther');
  const SEQ = (() => { const T = globalThis.SQNSMZ_TEETH; const s = T && T.SEQ ? T.SEQ.U.concat(T.SEQ.L) : null;
    return (s || [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28, 48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]).map(String); })();
  const tIdx = (t) => (t == null ? -1 : SEQ.indexOf(String(t)));
  const sortItems = (a) => a.slice().sort((x, y) => (catOf(x) === catOf(y) ? 0 : catOf(x) === 'ther' ? -1 : 1) || tIdx(x.t) - tIdx(y.t) || KINDS[x.k].ord - KINDS[y.k].ord);
  const isOpen = (it) => it.st === 'open' || it.st === 'prog' || !it.st;
  function itemText(it, R) {
    if (it.k === 'other') return it.txt || 'Другое';
    const K = KINDS[it.k];
    let s = K.t + (it.t ? ' ' + fmt(it.t) : '');
    if (it.k === 'impl' && it.imm) s += ' (одномоментно)';
    if (it.k === 'ext' && it.pair && R && R.items.some((x) => x.id === it.pair)) s += ' (под имплантат)';
    return s;
  }
  const chipText = (it) => (it.k === 'other' ? it.txt || 'Другое' : (KINDS[it.k].b || KINDS[it.k].t) + (it.t ? ' ' + fmt(it.t) : ''));

  /* ---------------- план SQNS ---------------- */
  const tabScope = () => (PV() ? PV().sq.tabScope() : null);
  const formScope = () => (PV() ? PV().sq.formScope() : null);
  const getF = (fs) => (fs.getForm ? fs.getForm() : fs.form) || null;
  const visiblePlans = (tab) => ((tab && tab.treatmentPlans) || []).filter((p) => p.visible !== false && p.visible !== 0);
  // быстрый поиск для боковой кнопки (раз в 2 с): без обхода всех контроллеров страницы
  function tabQuick() {
    const el = document.querySelector('[ng-controller="TreatmentPlanTab"]');
    const s = el && up(scopeOf(el), 'addNewTreatmentPlan');
    return s || null;
  }
  const clientOf = (tab) => { try { const c = tab.getClientInfo && tab.getClientInfo(); return c && c.id ? String(c.id) : null; } catch (e) { return null; } };
  const isPrep = (p) => String((p && p.comment) || '').indexOf(MARK) >= 0;
  function parse(c) {
    c = String(c || ''); const i = c.indexOf(MARK); if (i < 0) return null;
    try { const R = JSON.parse(c.slice(i + MARK.length)); if (R && Array.isArray(R.items)) return R; } catch (e) { /* */ }
    return null;
  }
  const PC = { key: null, val: null };   // разбор рецепта запоминается по тексту комментария
  function latest(tab) {
    const L = visiblePlans(tab).filter((p) => p.id && isPrep(p)).sort((a, b) => (+b.id || 0) - (+a.id || 0));
    const p = L[0]; if (!p) return null;
    const key = p.id + '|' + p.comment;
    if (PC.key !== key) PC.key = key, PC.val = parse(p.comment);
    return PC.val ? { plan: p, R: PC.val } : null;
  }
  const blankR = () => ({ v: 1, made: null, upd: null, note: '', items: [] });

  async function showPlanTab() {
    const a = document.querySelector('a[href="#treatmentPlan"]');
    if (!a || !a.parentElement || a.parentElement.classList.contains('ui-state-active')) return;
    a.click();
    for (let i = 0; i < 12 && !a.parentElement.classList.contains('ui-state-active'); i++) await sleep(50);
    await sleep(150);
  }
  async function waitForm(pred, ms) {
    for (let i = 0; i < (ms || 6000) / 100; i++) {
      const fs = formScope(), f = fs && getF(fs);
      if (f && pred(f)) return fs;
      await sleep(100);
    }
    return null;
  }
  // сохранение — как в plan.js: колбэк SQNS или у плана появился номер из базы
  function savePlan(fs) {
    return new Promise((res, rej) => {
      let done = false; const t0 = Date.now();
      const ok = () => { if (done) return; done = true; clearInterval(iv); clearTimeout(to); setTimeout(res, 300); };
      const to = setTimeout(() => { if (!done) { done = true; clearInterval(iv); rej(new Error('SQNS не подтвердил сохранение плана подготовки')); } }, 25000);
      const num = (x) => typeof x === 'number' || /^\d+$/.test(String(x));
      const iv = setInterval(() => { if (Date.now() - t0 < 1200) return; const s = formScope(), f = s && getF(s); if (f && num(f.id)) ok(); }, 300);
      try { fs.save(undefined, ok); applyRoot(fs); } catch (e) { done = true; clearInterval(iv); clearTimeout(to); rej(e); }
    });
  }
  // открыть план подготовки в форме SQNS (или создать новый). Сначала — не переключая вкладку SQNS
  // (в визите с несохранёнными услугами вкладку лучше не трогать); если формы нет и можно — переключаем.
  let NEWKEY = null;
  const NOFORM = 'Форма плана SQNS не открылась';
  async function openForm(tab, cur, allowSwitch) {
    const tryOpen = async () => {
      let fs = formScope();
      if (cur) {
        if (fs && getF(fs) && getF(fs).id === cur.id) return fs;
        tab.selectTreatmentPlan(cur.__id__); applyRoot(tab);
        return waitForm((f) => f.id === cur.id, 1500);
      }
      const prev = NEWKEY && visiblePlans(tab).find((x) => x.__id__ === NEWKEY && !x.id);
      if (prev) { if (!(fs && getF(fs) && !getF(fs).id && (tab.selectedTreatmentPlan || {}).__id__ === NEWKEY)) { tab.selectTreatmentPlan(prev.__id__); applyRoot(tab); } }
      else { tab.addNewTreatmentPlan(); applyRoot(tab); NEWKEY = (tab.selectedTreatmentPlan || {}).__id__ || null; }
      return waitForm((f) => !f.id, 1500);
    };
    let fs = await tryOpen();
    if (!fs && allowSwitch) { await showPlanTab(); fs = await tryOpen(); }
    if (!fs) throw new Error(NOFORM);
    return fs;
  }
  // свежий рецепт с сервера (другой врач мог отметить позиции с другого ПК)
  function wid() {
    try { const e = (performance.getEntriesByType('resource') || []).map((x) => x.name).reverse().find((n) => /\/wid\/[A-Za-z0-9]+/.test(n)); const m = e && e.match(/\/wid\/([A-Za-z0-9]+)/); return m ? m[1] : null; } catch (e) { return null; }
  }
  function findPlanObj(o, id, d) {
    if (!o || typeof o !== 'object' || (d || 0) > 7) return null;
    if (own(o, 'comment') && String(o.id) === String(id)) return o;
    for (const k of Object.keys(o)) { const r = findPlanObj(o[k], id, (d || 0) + 1); if (r) return r; }
    return null;
  }
  async function fetchRecipe(id) {
    const w = wid();
    const urls = (w ? ['/admin/treatmentPlan/getJson/page/0/wid/' + w + '/id/' + id + '/sessionKeyAction'] : []).concat(['/admin/treatmentPlan/getJson/page/0/id/' + id + '/sessionKeyAction', '/admin/treatmentPlan/getJson/id/' + id]);
    for (const u of urls) {
      try {
        const r = await fetch(u, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
        if (!r.ok) continue;
        const o = findPlanObj(await r.json(), id);
        if (o) return { ok: true, R: parse(o.comment) };
      } catch (e) { /* следующий адрес */ }
    }
    return { ok: false, R: null };
  }
  // кто отмечает: врач из быстрой смены, иначе — сотрудник SQNS (только инициалы)
  let ME = { eid: null, n: null };
  async function me() {
    const eid = (() => { try { return localStorage.getItem('currentEmployeeId'); } catch (e) { return null; } })();
    const cur = DOCS() && DOCS().current();
    if (cur && cur.mode === 'doc' && cur.doc) return { eid, n: cur.doc.short || cur.doc.fio || cur.name };
    if (ME.eid === eid && ME.n) return ME;
    let n = null;
    if (eid) try {
      const r = await fetch('/admin/employee/getJson/id/' + eid, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
      const j = r.ok ? await r.json() : null, m = j && (j.model || j);
      n = m ? String(m.initialsName || m.fullName || '').trim() || null : null;
    } catch (e) { /* */ }
    ME = { eid, n: n || 'врач' }; return ME;
  }
  // запись: открыть план → свежий рецепт → изменение mut(R) → комментарий → сохранить
  let BUSYW = false;
  async function write(mut, opt) {
    if (BUSYW) throw new Error('Предыдущая запись плана подготовки ещё идёт');
    BUSYW = true;
    try {
      const tab = tabScope(); if (!tab) throw new Error('Откройте карточку пациента');
      const cur0 = latest(tab), cur = cur0 ? cur0.plan : null;
      const fs = await openForm(tab, cur, !!(opt && opt.allowSwitch));
      const f = getF(fs);
      let R = null;
      if (cur) { const fr = await fetchRecipe(cur.id); R = fr.R || parse(f.comment) || (cur0 && clone(cur0.R)); }
      R = R || blankR();
      const who = await me();
      mut(R, who);
      R.upd = { d: today(), by: who.n };
      if (!R.made) R.made = { d: today(), by: who.n };
      f.title = TITLE;
      f.comment = MARK + JSON.stringify(R);
      if (fs.$emit) fs.$emit('formSetChanged', true);
      applyRoot(fs);
      await savePlan(fs);
      const f2 = getF(formScope() || fs) || f;
      // список планов SQNS может обновиться не сразу — поправляем свою копию
      const t2 = tabScope() || tab, id = f2.id;
      const p = visiblePlans(t2).find((x) => x.id === id) || visiblePlans(t2).find((x) => x.__id__ === NEWKEY);
      if (p) { p.comment = f2.comment; p.title = f2.title; if (!p.id) p.id = id; }
      NEWKEY = null;
      return R;
    } finally { BUSYW = false; }
  }

  /* ---------------- отметки из «Услуг» ---------------- */
  // lines — строки сценария (id услуги, зубы); teeth — зубы сценария (если у строки зубов нет)
  function matches(lines, teeth) {
    const tab = tabQuick() || tabScope(), cur = tab && latest(tab); if (!cur) return [];
    const out = [], seen = {};
    const add = (it, st) => { const k = it.id; if (seen[k] === 'done') return; if (st === 'prog' && it.st === 'prog') return; seen[k] = st;
      const i = out.findIndex((x) => x.id === k); const m = { id: k, st, text: itemText(it, cur.R), prev: { st: it.st || 'open', d: it.d || null, by: it.by || null } };
      if (i >= 0) out[i] = m; else out.push(m); };
    (lines || []).forEach((l) => {
      const tt = ((l.teeth && l.teeth.length ? l.teeth : teeth) || []).map(String);
      cur.R.items.forEach((it) => {
        if (!isOpen(it) || it.k === 'other') return;
        const K = KINDS[it.k];
        if (!K.noTooth && !tt.includes(String(it.t))) return;
        if ((K.done || []).includes(+l.id)) add(it, 'done');
        else if ((K.prog || []).includes(+l.id)) add(it, 'prog');
      });
    });
    return out;
  }
  const PKEY = 'sqnsmz.prepPending';
  const pend = { get: (c) => { try { return (JSON.parse(localStorage.getItem(PKEY) || '{}')[c]) || []; } catch (e) { return []; } },
    set: (c, v) => { try { const o = JSON.parse(localStorage.getItem(PKEY) || '{}'); if (v && v.length) o[c] = v; else delete o[c]; localStorage.setItem(PKEY, JSON.stringify(o)); } catch (e) { /* */ } } };
  const applyMarks = (R, marks) => marks.forEach((m) => { const it = R.items.find((x) => x.id === m.id); if (!it) return;
    if (m.undo) { it.st = m.prev.st; it.d = m.prev.d; it.by = m.prev.by; return; }
    if (!isOpen(it) && m.st !== 'done') return; it.st = m.st; it.d = m.d; it.by = m.by; it.auto = true; });
  // после добавления услуг: отметить; не получилось (форма плана на странице не открылась) — отложить до вкладки «Подготовка»
  async function mark(list, API) {
    const tab = tabScope(), client = tab && clientOf(tab);
    const pg = API && API.page && API.page(), d = dmy(pg && pg.visitDate), who = await me();
    const marks = list.map((m) => Object.assign({}, m, { d, by: who.n }));
    try { await write((R) => applyMarks(R, marks), { allowSwitch: false }); return { ok: true, marks }; }
    catch (e) {
      if (client) pend.set(client, pend.get(client).concat(marks.filter((m) => !pend.get(client).some((x) => x.id === m.id))));
      return { ok: false, pending: true, marks, error: String((e && e.message) || e) };
    }
  }
  async function unmark(res) {
    if (!res || !res.marks) return;
    const tab = tabScope(), client = tab && clientOf(tab);
    if (!res.ok) { if (client) pend.set(client, pend.get(client).filter((x) => !res.marks.some((m) => m.id === x.id))); return; }
    await write((R) => applyMarks(R, res.marks.map((m) => Object.assign({}, m, { undo: true }))), { allowSwitch: false });
  }
  // сценарий «Услуг» для позиции: эндо — по формуле (периодонтит / временно запломбированные каналы / пульпит)
  function goto(id, states) {
    const tab = tabQuick() || tabScope(), cur = tab && latest(tab); const it = cur && cur.R.items.find((x) => x.id === id);
    if (!it || it.k === 'other') return null;
    let scn = KINDS[it.k].scn;
    if (it.k === 'endo') { const S = (states || {})[it.t] || []; scn = S.some((s) => /periodontitis/.test(s)) ? 'periodontitis' : S.some((s) => /sealed_channel/.test(s)) ? 'obturation' : 'pulpitis'; }
    return { scn, teeth: it.t ? [String(it.t)] : [], cat: KINDS[it.k].cat };
  }
  // плашка вверху «Услуг»: невыполненная подготовка; свои разделы врача — кнопками, остальное — «ещё N»
  function strip(catOk) {
    const tab = tabQuick() || tabScope(), cur = tab && latest(tab); if (!cur) return '';
    const open = sortItems(cur.R.items.filter(isOpen)); if (!open.length) return '';
    const ok = (it) => !catOk || catOk(catOf(it)), mine = open.filter(ok), rest = open.filter((it) => !ok(it));
    const chip = (it) => (it.k === 'other' ? '<span class="pp-chip pp-chip-t">' + esc(chipText(it)) + '</span>'
      : '<button class="pp-chip' + (it.st === 'prog' ? ' prog' : '') + '" data-prepgo="' + esc(it.id) + '" title="Открыть сценарий">' + esc(chipText(it)) + (it.st === 'prog' ? ' · в процессе' : '') + '</button>');
    const restTxt = rest.length ? [...new Set(rest.map(catOf))].map((c) => (c === 'surg' ? 'хирургия' : 'терапия')).join(', ') : '';
    return '<div class="pp-strip"><div class="pp-sh">📋 План подготовки' + (cur.R.made ? ' от ' + esc(cur.R.made.d) : '') + '<span class="pp-sp"></span><button class="link" data-prepopen="1">Открыть</button></div>' +
      (mine.length ? '<div class="pp-chips">' + mine.map(chip).join('') + '</div>' : '') +
      (rest.length ? '<div class="hint" style="margin:4px 0 0">' + (mine.length ? 'ещё ' : '') + rest.length + ' ' + plural(rest.length, 'позиция', 'позиции', 'позиций') + ' — ' + restTxt + '</div>' : '') + '</div>';
  }
  const plural = (n, a, b, c) => { const x = n % 10, y = n % 100; return x === 1 && y !== 11 ? a : x >= 2 && x <= 4 && (y < 12 || y > 14) ? b : c; };
  // для боковой кнопки: сколько позиций не выполнено
  function count() { try { const tab = tabQuick(), cur = tab && latest(tab); return cur ? cur.R.items.filter(isOpen).length : 0; } catch (e) { return 0; } }

  /* ---------------- формула пациента (подсказки и метки) ---------------- */
  // активные состояния по зубам — один раз при входе в правку (формула SQNS тяжёлая)
  function statesOf(API) {
    try {
      const V = globalThis.SQNSMZ_SVCVIEW; let j = V && V.plan ? V.plan.liveFormula(API) : ((API.page && API.page()) || {}).formula;
      if (typeof j === 'string') j = JSON.parse(j);
      const T = (j && j.permanentTeeth) || {}, out = {};
      Object.keys(T).forEach((t) => { const L = (T[t] || {}).locations || {}; Object.keys(L).forEach((l) => Object.keys((L[l] || {}).states || {}).forEach((k) => { if ((L[l].states[k] || {}).isActive) (out[t] = out[t] || []).push(l + ':' + k); })); });
      return out;
    } catch (e) { return {}; }
  }
  const HINTS = {
    caries: { text: 'кариес по формуле', test: (S) => S.some((s) => /caries/.test(s)) },
    endo: { text: 'пульпит, периодонтит, временно запломбированные каналы', test: (S) => S.some((s) => /:(pulpitis|periodontitis|sealed_channel)$/.test(s)) },
    reendo: { text: 'эндолечённые с периодонтитом', test: (S) => S.some((s) => /endodontically_treated|root_filling/.test(s)) && S.some((s) => /periodontitis/.test(s)) },
    ext: { text: 'корни (R)', test: (S) => S.some((s) => /root_fragment/.test(s)) },
  };

  /* ---------------- состояние вкладки ---------------- */
  let PP = null;
  const blankPP = (client) => ({ client, mode: 'view', draft: null, base: null, brush: 'caries', busy: false, error: '', fst: null, other: { txt: '', cat: 'ther' }, confirm: null });
  function setErr(API, e) { PP.error = String((e && e.message) || e); API.toast('Ошибка: ' + PP.error, 'bad'); }
  async function run(API, fn, okMsg) {
    if (PP.busy) return;
    PP.busy = true; PP.error = ''; API.rerender();
    try { await fn(); if (okMsg) API.toast(okMsg, 'ok'); } catch (e) { setErr(API, e); }
    PP.busy = false; API.rerender();
  }

  /* ---------------- рендер ---------------- */
  const CSS = `
  .pp-strip{background:#fff7ed;border:1.5px solid #fdba74;border-radius:14px;padding:9px 11px;margin:0 0 12px}
  .pp-sh{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:800;color:#9a3412} .pp-sp{flex:1}
  .pp-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}
  .pp-chip{border:1px solid #fdba74;background:#fff;color:#9a3412;border-radius:9px;padding:5px 9px;font-size:12.5px;font-weight:700;cursor:pointer}
  .pp-chip:hover{background:#ffedd5} .pp-chip.prog{border-style:dashed} .pp-chip-t{cursor:default;font-weight:600}
  .di .nb{position:absolute;left:3px;top:3px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:#ea580c;color:#fff;font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2px solid #fff}
  .pp-brush{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px}
  .pp-brush button{border:1.5px solid #e2e8f0;background:#fff;border-radius:9px;padding:6px 10px;font-size:12.5px;font-weight:700;color:#334155;cursor:pointer}
  .pp-brush button.on{border-color:#6366f1;background:#eef2ff;color:#3730a3} .pp-brush button i{font-style:normal;color:#94a3b8;font-weight:800;margin-left:4px}
  .pp-tb{height:40px!important;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.05}
  .pp-tb i{font-style:normal;font-size:9.5px;font-weight:800;color:#c2410c;margin-top:2px;white-space:nowrap;overflow:hidden;max-width:100%}
  .pp-tb.on i{color:#fff} .pp-tb i.dn{color:#15803d} .pp-tb i.sk{color:#94a3b8;text-decoration:line-through}
  .pp-tb.has{border-color:#fdba74;background:#fff7ed;color:#9a3412} .pp-tb.has.alldone{border-color:#86efac;background:#f0fdf4;color:#166534}
  .pp-ro .tb{cursor:default} .pp-ro .tb:hover{transform:none;border-color:#e2e8f0}
  .pp-ro .tb.has:hover{border-color:#fdba74}
  .pp-sec{margin:12px 0 4px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#6366f1;font-weight:800;display:flex;align-items:center;gap:8px}
  .pp-sec span{color:#64748b;letter-spacing:0;text-transform:none;font-weight:700}
  .pp-row{display:flex;align-items:flex-start;gap:9px;padding:8px 2px;border-bottom:1px dashed #e2e8f0}
  .pp-row:last-child{border:0}
  .pp-ck{flex:none;width:26px;height:26px;border-radius:8px;border:2px solid #cbd5e1;background:#fff;color:#fff;font-size:15px;font-weight:900;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
  .pp-ck:hover:not(:disabled){border-color:#22c55e} .pp-ck.on{background:#22c55e;border-color:#22c55e} .pp-ck.pr{border-color:#f59e0b;color:#f59e0b} .pp-ck:disabled{cursor:default;opacity:.5}
  .pp-rt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
  .pp-rt b{font-size:13px;color:#0f172a} .pp-rt span{font-size:12px;color:#475569} .pp-rt small{font-size:11.5px;color:#15803d;font-weight:600} .pp-rt small.pr{color:#b45309} .pp-rt small.sk{color:#94a3b8}
  .pp-row.done .pp-rt b{color:#475569} .pp-row.skip .pp-rt b{color:#94a3b8;text-decoration:line-through}
  .pp-prog{height:8px;border-radius:8px;background:#e2e8f0;overflow:hidden;margin:8px 0 4px} .pp-prog div{height:100%;background:linear-gradient(90deg,#22c55e,#16a34a)}
  .pp-meta{font-size:12px;color:#64748b} .pp-meta b{color:#0f172a}
  .pp-note{font-size:12.5px;color:#1e293b;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:7px 10px;margin-top:8px;white-space:pre-wrap}
  .pp-er{display:flex;align-items:center;gap:7px;padding:6px 0;border-bottom:1px dashed #e2e8f0} .pp-er:last-child{border:0}
  .pp-er .pp-et{flex:1;min-width:0;font-size:12.5px;font-weight:700;color:#0f172a}
  .pp-er input{width:46%;padding:5px 8px;font-size:12px}
  .pp-x{border:0;background:#f1f5f9;color:#64748b;border-radius:7px;width:24px;height:24px;cursor:pointer;flex:none} .pp-x:hover{background:#fee2e2;color:#b91c1c}
  .pp-imm{border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:3px 7px;font-size:11px;cursor:pointer;color:#475569;flex:none} .pp-imm.on{border-color:#818cf8;background:#eef2ff;color:#3730a3;font-weight:700}
  .pp-oth{display:flex;gap:6px;align-items:center;margin-top:8px} .pp-oth input{flex:1}
  .pp-done{background:#f0fdf4;border-color:#bbf7d0}
  .pp-pend{background:#fffbeb;border-color:#fcd34d}
  `;

  function grid(items, API, edit) {
    const M = API.marks ? API.marks() : null;
    const by = {}; items.forEach((it) => { if (it.t) (by[it.t] = by[it.t] || []).push(it); });
    const H = edit && HINTS[PP.brush] && PP.fst ? Object.keys(PP.fst).filter((t) => HINTS[PP.brush].test(PP.fst[t])) : [];
    const btn = (t) => {
      t = String(t); const L = by[t] || [], miss = M && M.missing.includes(t), impl = M && M.implant.includes(t);
      const on = edit && L.some((x) => x.k === PP.brush);
      const lt = sortItems(L).map((x) => '<span class="' + (x.st === 'done' ? 'dn' : x.st === 'skip' ? 'sk' : '') + '">' + esc(KINDS[x.k].s) + '</span>').join('·');
      const all = L.length && L.every((x) => !isOpen(x));
      return '<button class="tb pp-tb' + (miss ? ' miss' : impl ? ' impl' : '') + (on ? ' on' : L.length ? ' has' + (all ? ' alldone' : '') : H.includes(t) ? ' dv' : '') + '"' + (edit ? ' data-ppt="' + t + '"' : '') + ' title="' + fmt(t) + (miss ? ' — нет зуба' : impl ? ' — имплантат' : '') + '">' + (impl ? 'И' : t) + (lt ? '<i>' + lt + '</i>' : '') + '</button>';
    };
    const r = (a, z) => Array.from({ length: z }, (_, i) => a + i), half = (arr) => '<div class="half">' + arr.map(btn).join('') + '</div>';
    const row = (L, R) => '<div class="jaw">' + half(L) + '<div class="mid"></div>' + half(R) + '</div>';
    return '<div class="formula' + (edit ? '' : ' pp-ro') + '">' + row(r(11, 8).reverse(), r(21, 8)) + '<div class="occl"></div>' + row(r(41, 8).reverse(), r(31, 8)) +
      (edit && H.length ? '<div class="ff"><span class="hint">пунктир — ' + esc(HINTS[PP.brush].text) + '</span></div>' : '') +
      (M && (M.missing.length || M.implant.length) ? '<div class="ff"><span class="hint">формула пациента: серый — нет зуба, И — имплантат</span></div>' : '') + '</div>';
  }
  function stamp(it) {
    if (it.st === 'done') return '<small>✓ ' + esc(it.d || '') + (it.by ? ' · ' + esc(it.by) : '') + (it.auto ? ' · по услугам' : '') + '</small>';
    if (it.st === 'prog') return '<small class="pr">◐ в процессе · ' + esc(it.d || '') + (it.by ? ' · ' + esc(it.by) : '') + '</small>';
    if (it.st === 'skip') return '<small class="sk">не будем · ' + esc(it.d || '') + (it.by ? ' · ' + esc(it.by) : '') + '</small>';
    return '';
  }
  function render(API) {
    const tab = tabScope(), cl = tab && clientOf(tab);
    if (!PP || (cl && PP.client && cl !== PP.client)) PP = blankPP(cl);
    if (cl) PP.client = cl;
    if (!tab) return { body: '<div class="card empty">Откройте карточку пациента — план подготовки ведётся по нему.</div>', foot: '' };
    const cur = latest(tab), R = cur ? cur.R : null;
    if (PP.mode === 'edit') return renderEdit(API, R);
    let h = '';
    const P = cl ? pend.get(cl) : [];
    if (P.length && R) h += '<div class="sec"><div class="card pp-pend"><b>Не записано в план: ' + P.length + ' ' + plural(P.length, 'отметка', 'отметки', 'отметок') + '</b>' +
      '<div class="hint" style="margin:4px 0 8px">' + esc(P.map((m) => m.text).join(', ')) + ' — по услугам визита. При записи откроется вкладка «Планы лечения» SQNS.</div>' +
      '<button class="btn sec2" data-pp="flush"' + (PP.busy ? ' disabled' : '') + '>💾 Записать отметки</button> <button class="link" data-pp="dropp">Не записывать</button></div></div>';
    if (!R) {
      h += '<div class="sec"><div class="card empty">У пациента нет плана подготовки.<br><br><button class="btn pri" data-pp="new" style="flex:none"' + (PP.busy ? ' disabled' : '') + '>＋ Создать план подготовки</button>' +
        '<div class="hint" style="margin-top:10px">Отметьте на схеме зубов, что нужно сделать до протезирования: кариес, эндо, удаления, имплантаты. Терапевт и хирург увидят план у пациента и отметят выполненное.</div></div></div>';
      if (PP.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(PP.error) + '</div></div></div>';
      return { body: h, foot: '' };
    }
    const all = R.items.filter((it) => it.st !== 'skip'), done = all.filter((it) => it.st === 'done').length;
    const fin = all.length && done === all.length;
    h += '<div class="sec"><div class="card' + (fin ? ' pp-done' : '') + '"><div class="pp-meta">Составлен <b>' + esc((R.made || {}).d || '—') + '</b>' + ((R.made || {}).by ? ' · ' + esc(R.made.by) : '') +
      (R.upd && (R.upd.d !== (R.made || {}).d || R.upd.by !== (R.made || {}).by) ? ' · изменён ' + esc(R.upd.d) + (R.upd.by ? ' · ' + esc(R.upd.by) : '') : '') + '</div>' +
      '<div class="pp-prog"><div style="width:' + (all.length ? Math.round(100 * done / all.length) : 0) + '%"></div></div>' +
      '<div class="pp-meta">' + (fin ? '✅ <b>Подготовка завершена</b>' : 'Выполнено <b>' + done + ' из ' + all.length + '</b>') + '</div>' +
      (R.note ? '<div class="pp-note">' + esc(R.note) + '</div>' : '') + '</div></div>';
    h += '<div class="sec"><div class="card">' + grid(R.items, API, false) + '</div></div>';
    ['ther', 'surg'].forEach((c) => {
      const L = sortItems(R.items.filter((it) => catOf(it) === c)); if (!L.length) return;
      const dn = L.filter((it) => it.st === 'done').length, tot = L.filter((it) => it.st !== 'skip').length;
      h += '<div class="pp-sec">' + CATN[c] + '<span>' + dn + ' / ' + tot + '</span></div><div class="card">' + L.map((it) => {
        const cls = it.st === 'done' ? ' done' : it.st === 'skip' ? ' skip' : '';
        return '<div class="pp-row' + cls + '"><button class="pp-ck' + (it.st === 'done' ? ' on' : it.st === 'prog' ? ' pr' : '') + '" data-ppck="' + esc(it.id) + '"' + (PP.busy || it.st === 'skip' ? ' disabled' : '') + ' title="' + (it.st === 'done' ? 'Снять отметку' : 'Отметить выполненным') + '">' + (it.st === 'done' ? '✓' : it.st === 'prog' ? '◐' : '') + '</button>' +
          '<div class="pp-rt"><b>' + esc(itemText(it, R)) + '</b>' + (it.note ? '<span>' + esc(it.note) + '</span>' : '') + stamp(it) + '</div>' +
          (it.st === 'done' ? '' : '<button class="link" data-ppsk="' + esc(it.id) + '"' + (PP.busy ? ' disabled' : '') + '>' + (it.st === 'skip' ? 'вернуть' : 'не будем') + '</button>') + '</div>';
      }).join('') + '</div>';
    });
    if (PP.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(PP.error) + '</div></div></div>';
    const foot = '<span class="hint" style="flex:1">' + (PP.busy ? '⏳ Записываю в SQNS…' : 'Галочка — выполнено (вы, сегодня)') + '</span><button class="btn sec2" data-pp="edit"' + (PP.busy ? ' disabled' : '') + '>✎ Изменить план</button>';
    return { body: h, foot };
  }
  function renderEdit(API, R) {
    const D = PP.draft; let h = '';
    h += '<div class="sec"><h2>Что нужно сделать</h2><div class="card"><div class="pp-brush">' + BRUSHES.map((k) => '<button data-ppb="' + k + '" class="' + (PP.brush === k ? 'on' : '') + '">' + esc(KINDS[k].b) + '<i>' + esc(KINDS[k].s) + '</i></button>').join('') + '</div>' +
      grid(D.items, API, true) + '<div class="hint" style="margin:6px 2px 0">Выберите, что делаем, и нажимайте зубы. Повторный клик — убрать. Имплант на месте своего зуба — удаление добавится само.</div>' +
      '<div class="row" style="grid-template-columns:1fr auto;margin:10px 0 0"><label>Профессиональная гигиена</label><div><button class="tg' + (D.items.some((x) => x.k === 'hyg') ? ' on' : '') + '" data-pp="hyg"></button></div></div>' +
      '<div class="pp-oth"><input type="text" data-ppot="1" placeholder="Другое: например, консультация пародонтолога" value="' + esc(PP.other.txt) + '"><div class="seg">' +
      [['ther', 'Терапия'], ['surg', 'Хирургия']].map(([v, l]) => '<button data-ppoc="' + v + '" class="' + (PP.other.cat === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div><button class="addb" data-pp="oth">＋</button></div></div></div>';
    ['ther', 'surg'].forEach((c) => {
      const L = sortItems(D.items.filter((it) => catOf(it) === c)); if (!L.length) return;
      h += '<div class="pp-sec">' + CATN[c] + '</div><div class="card">' + L.map((it) => '<div class="pp-er"><span class="pp-et">' + esc(itemText(it, D)) + (it.st && it.st !== 'open' ? ' ' + badge(it.st === 'done' ? 'ok' : 'warn', it.st === 'done' ? 'выполнено' : it.st === 'prog' ? 'в процессе' : 'не будем') : '') + '</span>' +
        (it.k === 'impl' ? '<button class="pp-imm' + (it.imm ? ' on' : '') + '" data-ppimm="' + esc(it.id) + '" title="Имплантация в лунку сразу после удаления">одномоментно</button>' : '') +
        '<input type="text" data-ppnote="' + esc(it.id) + '" value="' + esc(it.note || '') + '" placeholder="заметка"><button class="pp-x" data-ppx="' + esc(it.id) + '" title="Убрать">✕</button></div>').join('') + '</div>';
    });
    h += '<div class="sec"><h2>Комментарий для коллег</h2><div class="card"><textarea data-ppcm="1" placeholder="Например: под коронки, реставрации без эстетики; срочно до …">' + esc(D.note || '') + '</textarea></div></div>';
    if (PP.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(PP.error) + '</div></div></div>';
    const empty = !D.items.length;
    const foot = '<button class="btn sec2" data-pp="cancel"' + (PP.busy ? ' disabled' : '') + '>Отмена</button><button class="btn pri" data-pp="save"' + (PP.busy || empty ? ' disabled' : '') + '>' + (PP.busy ? 'Сохраняю…' : '💾 Сохранить план подготовки') + '</button>';
    void R;
    return { body: h, foot };
  }

  /* ---------------- правка ---------------- */
  function startEdit(API, R) {
    PP.mode = 'edit'; PP.error = ''; PP.base = R ? clone(R) : null;
    PP.draft = R ? clone(R) : blankR();
    PP.fst = statesOf(API);   // подсказки по формуле — один раз
  }
  function toggleTooth(API, t) {
    const D = PP.draft, k = PP.brush, M = API.marks ? API.marks() : null;
    const ex = D.items.find((x) => x.k === k && String(x.t) === t);
    if (ex) {
      D.items = D.items.filter((x) => x !== ex && !(k === 'impl' && x.k === 'ext' && x.pair === ex.id && isOpen(x)));
      return;
    }
    const miss = M && M.missing.includes(t), impl = M && M.implant.includes(t);
    if (k === 'impl' && impl) { API.toast('На ' + fmt(t) + ' уже имплантат', 'warn'); return; }
    if (['caries', 'endo', 'reendo', 'ext'].includes(k) && (miss || impl)) { API.toast('Зуба ' + fmt(t) + ' нет по формуле' + (impl ? ' (имплантат)' : ''), 'warn'); return; }
    const it = { id: uid(), k, t, st: 'open' };
    if (k === 'ext') {   // удаление вместо лечения: открытые терапевтические позиции этого зуба убираются
      const ther = D.items.filter((x) => String(x.t) === t && ['caries', 'endo', 'reendo'].includes(x.k) && x.st === 'open');
      if (ther.length) { D.items = D.items.filter((x) => !ther.includes(x)); API.toast('Лечение ' + fmt(t) + ' убрано — зуб под удаление'); }
    }
    D.items.push(it);
    if (k === 'impl' && !miss && !D.items.some((x) => x.k === 'ext' && String(x.t) === t)) {
      D.items.push({ id: uid(), k: 'ext', t, st: 'open', pair: it.id });
      D.items = D.items.filter((x) => !(String(x.t) === t && ['caries', 'endo', 'reendo'].includes(x.k) && x.st === 'open'));
      API.toast('Добавлено удаление ' + fmt(t));
    }
  }
  // сохранение правки: позиции из правки; статусы, которые за это время поставили другие, сохраняются;
  // позиции, добавленные другими, остаются
  function mergeEdit(R, D, B) {
    const base = {}; ((B && B.items) || []).forEach((x) => { base[x.id] = x; });
    const fresh = {}; R.items.forEach((x) => { fresh[x.id] = x; });
    const out = D.items.map((d) => {
      const f = fresh[d.id], b = base[d.id];
      if (f && b && (f.st !== b.st || f.d !== b.d)) return Object.assign({}, d, { st: f.st, d: f.d, by: f.by, auto: f.auto });
      return d;
    });
    R.items.forEach((f) => { if (!base[f.id] && !out.some((x) => x.id === f.id)) out.push(f); });
    R.items = out; R.note = D.note || '';
  }

  function bind(P, API) {
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    const rr = () => API.rerender();
    const cur = () => { const t = tabScope(); return t && latest(t); };
    on('[data-ppb]', 'click', (e) => { PP.brush = e.currentTarget.dataset.ppb; rr(); });
    on('[data-ppt]', 'click', (e) => { toggleTooth(API, e.currentTarget.dataset.ppt); rr(); });
    on('[data-ppx]', 'click', (e) => { const id = e.currentTarget.dataset.ppx; PP.draft.items = PP.draft.items.filter((x) => x.id !== id && !(x.pair === id && x.k === 'ext' && isOpen(x))); rr(); });
    on('[data-ppimm]', 'click', (e) => { const it = PP.draft.items.find((x) => x.id === e.currentTarget.dataset.ppimm); if (it) it.imm = !it.imm; rr(); });
    on('[data-ppnote]', 'input', (e) => { const it = PP.draft.items.find((x) => x.id === e.target.dataset.ppnote); if (it) it.note = e.target.value; });
    on('[data-ppcm]', 'input', (e) => { PP.draft.note = e.target.value; });
    on('[data-ppot]', 'input', (e) => { PP.other.txt = e.target.value; });
    on('[data-ppot]', 'keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { const b = P.querySelector('[data-pp="oth"]'); if (b) b.click(); } });
    on('[data-ppnote],[data-ppcm]', 'keydown', (e) => e.stopPropagation());
    on('[data-ppoc]', 'click', (e) => { PP.other.cat = e.currentTarget.dataset.ppoc; rr(); });
    on('[data-ppck]', 'click', (e) => {
      const id = e.currentTarget.dataset.ppck, c = cur(); const it0 = c && c.R.items.find((x) => x.id === id); if (!it0) return;
      const wasDone = it0.st === 'done';
      run(API, () => write((R, who) => { const it = R.items.find((x) => x.id === id); if (!it) throw new Error('Позиция удалена из плана — обновите вкладку');
        if (it.st === 'done') { it.st = 'open'; it.d = null; it.by = null; it.auto = false; } else { it.st = 'done'; it.d = today(); it.by = who.n; it.auto = false; } }, { allowSwitch: true }), wasDone ? 'Отметка снята' : 'Отмечено: ' + itemText(it0, c.R));
    });
    on('[data-ppsk]', 'click', (e) => {
      const id = e.currentTarget.dataset.ppsk;
      run(API, () => write((R, who) => { const it = R.items.find((x) => x.id === id); if (!it) return;
        if (it.st === 'skip') { it.st = 'open'; it.d = null; it.by = null; } else { it.st = 'skip'; it.d = today(); it.by = who.n; } }, { allowSwitch: true }));
    });
    on('[data-pp]', 'click', (e) => {
      const a = e.currentTarget.dataset.pp;
      if (a === 'new' || a === 'edit') { const c = cur(); startEdit(API, c ? c.R : null); rr(); return; }
      if (a === 'cancel') { PP.mode = 'view'; PP.draft = null; PP.error = ''; rr(); return; }
      if (a === 'hyg') { const D = PP.draft, ex = D.items.find((x) => x.k === 'hyg'); if (ex) D.items = D.items.filter((x) => x !== ex); else D.items.push({ id: uid(), k: 'hyg', t: null, st: 'open' }); rr(); return; }
      if (a === 'oth') { const txt = PP.other.txt.trim(); if (!txt) { API.toast('Впишите, что нужно сделать', 'warn'); return; } PP.draft.items.push({ id: uid(), k: 'other', t: null, txt, cat: PP.other.cat, st: 'open' }); PP.other.txt = ''; rr(); return; }
      if (a === 'save') {
        const D = PP.draft, B = PP.base;
        run(API, async () => { await write((R) => mergeEdit(R, D, B), { allowSwitch: true }); PP.mode = 'view'; PP.draft = null; }, 'План подготовки сохранён в SQNS');
        return;
      }
      if (a === 'flush') {
        const P2 = pend.get(PP.client);
        run(API, async () => { await write((R) => applyMarks(R, P2), { allowSwitch: true }); pend.set(PP.client, []); }, 'Отметки записаны');
        return;
      }
      if (a === 'dropp') { pend.set(PP.client, []); rr(); }
    });
  }
  function leave() { /* состояние вкладки сохраняется до смены пациента */ }

  globalThis.SQNSMZ_PREP = { css: CSS, render, bind, leave, strip, count, matches, mark, unmark, goto, isPrep, MARK, KINDS,
    _test: { parse, latest: () => { const t = tabScope(); return t && latest(t); }, state: () => PP, reset: () => { PP = null; }, mergeEdit, pend, write } };
})();
