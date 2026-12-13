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
  // синус-лифт и костная пластика — операция на область: одна позиция с зубами области (ts)
  const AREA = { bone: 1, sinus: 1 };
  const teethOf = (it) => (it.ts && it.ts.length ? it.ts.map(String) : it.t ? [String(it.t)] : []);
  const ordOf = (it) => (it.o == null ? 1e9 : +it.o);   // порядок строк в этапах плана (позиции из плана — в его последовательности)
  const sortItems = (a) => a.slice().sort((x, y) => (catOf(x) === catOf(y) ? 0 : catOf(x) === 'ther' ? -1 : 1) || ordOf(x) - ordOf(y) || (x.o != null && y.o != null ? (+x.t || 0) - (+y.t || 0) : tIdx(x.t) - tIdx(y.t)) || KINDS[x.k].ord - KINDS[y.k].ord);
  // «одномоментно» — только если в подготовке есть и удаление, и имплант этого зуба
  // позиция добавлена вручную при плане лечения (в плане её нет) — на усмотрение врача, без предупреждений
  const outTag = (it, real) => (it.man && real ? ' <span class="pp-out">вне плана лечения</span>' : '');
  const hasExt = (R, it) => !!(R && (R.items || []).some((x) => x.k === 'ext' && String(x.t) === String(it.t)));
  const isOpen = (it) => it.st === 'open' || it.st === 'prog' || !it.st;
  function itemText(it, R) {
    if (it.k === 'other') return it.txt || 'Другое';
    const K = KINDS[it.k];
    const T = teethOf(it);
    let s = K.t + (T.length ? ' ' + T.map(fmt).join(', ') : '');
    if (it.k === 'impl' && it.imm && hasExt(R, it)) s += ' (одномоментно)';
    if (it.k === 'ext' && it.pair && R && R.items.some((x) => x.id === it.pair)) s += ' (под имплантат)';
    return s;
  }
  const chipText = (it) => (it.k === 'other' ? it.txt || 'Другое' : (KINDS[it.k].b || KINDS[it.k].t) + (teethOf(it).length ? ' ' + teethOf(it).map(fmt).join(', ') : ''));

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
  // блок подготовки — отдельная строка в комментарии плана лечения (после рецепта плана, если он есть)
  // В комментарии плана — строки скрипта: подготовка ([sqnsmz-prep:v1]) и память скрипта ([sqnsmz-mem:v1], только в служебном плане)
  const MEMK = '[sqnsmz-mem:v1]';
  function prepAt(c, mk) { mk = mk || MARK; c = String(c || ''); const i = c.indexOf(mk); if (i < 0) return null; let j = c.indexOf('\n', i); if (j < 0) j = c.length; return { i, j }; }
  function parse(c, mk) {
    mk = mk || MARK; c = String(c || ''); const L = prepAt(c, mk); if (!L) return null;
    try { const R = JSON.parse(c.slice(L.i + mk.length, L.j)); if (R && (mk !== MARK || Array.isArray(R.items))) return R; } catch (e) { /* */ }
    return null;
  }
  function withPrep(c, R, mk) {
    mk = mk || MARK; c = String(c || ''); const L = prepAt(c, mk);
    const rest = (L ? c.slice(0, L.i) + c.slice(L.j) : c).replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
    return (rest ? rest + '\n' : '') + mk + JSON.stringify(R);
  }
  const isPrep = (p) => !!PCget(p);
  // Служебный план пациента — один на пациента: память скрипта (отметки, ручная подготовка…). Скрипт его не удаляет никогда.
  // Создаётся при первой записи, если его ещё нет. Старые «Служебный: план подготовки» тоже служебные — при записи переименуются.
  const SYS_TITLE = 'Служебный НЕ УДАЛЯТЬ';
  // служебный план (создан только ради подготовки, с одной услугой) — скрипт его больше нигде не показывает
  const isSys = (p) => !!p && (/^Служебный( НЕ УДАЛЯТЬ|: план подготовки)/i.test(String(p.title || '')) || String(p.comment || '').indexOf(MEMK) >= 0 || !!((PCget(p) || {}).sys));
  // служебный план пациента: с новым названием → с памятью → с действующей подготовкой → самый старый
  function sysPlan(tab) {
    const L = visiblePlans(tab).filter((p) => p.id && isSys(p)); if (!L.length) return null;
    const sc = (p) => (/НЕ УДАЛЯТЬ/.test(String(p.title || '')) ? 4 : 0) + (String(p.comment || '').indexOf(MEMK) >= 0 ? 2 : 0) + (PCget(p) && !PCget(p).moved ? 1 : 0);
    return L.slice().sort((a, b) => sc(b) - sc(a) || (+a.id || 0) - (+b.id || 0))[0];
  }
  const PCM = {};   // разбор запоминается по тексту комментария
  function PCget(p) {
    const c = String((p && p.comment) || ''); if (c.indexOf(MARK) < 0) return null;
    const k = (p.id || p.__id__) + ''; if (!PCM[k] || PCM[k].c !== c) PCM[k] = { c, R: parse(c) };
    return PCM[k].R;
  }
  // где подготовка пациента: активные планы первыми, затем самый новый
  function latest(tab) {
    const L = visiblePlans(tab).filter((p) => p.id && PCget(p) && !PCget(p).moved && !PCget(p).closed).sort((a, b) => (+!!+b.applied - +!!+a.applied) || (+b.id || 0) - (+a.id || 0));
    const p = L[0]; return p ? { plan: p, R: PCget(p) } : null;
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
  // открыть план лечения с подготовкой в форме SQNS и дождаться его состава (без строк план не сохраняется,
  // а сохранить недогруженный план — значит отправить его без услуг). Сначала — не переключая вкладку SQNS
  // (в визите с несохранёнными услугами вкладку лучше не трогать); если формы нет и можно — переключаем.
  const NOFORM = 'Форма плана SQNS не открылась';
  async function waitItems(id, ms) {
    let n = -1, same = 0;
    for (let i = 0; i < ms / 120; i++) {
      const fs = formScope(), f = fs && getF(fs);
      if (f && f.id === id) { const k = (f.treatmentPlanItems || []).length; if (k > 0 && k === n) { if (++same >= 2) return fs; } else same = 0; n = k; }
      await sleep(120);
    }
    return null;
  }
  async function openForm(tab, plan, allowSwitch) {
    const tryOpen = async (ms) => {
      const fs = formScope();
      if (!(fs && getF(fs) && getF(fs).id === plan.id)) { tab.selectTreatmentPlan(plan.__id__); applyRoot(tab); }
      return waitItems(plan.id, ms);
    };
    let fs = await tryOpen(allowSwitch ? 700 : 2000);   // можно перейти на вкладку планов — долго не ждём
    if (!fs && allowSwitch) { await showPlanTab(); fs = await tryOpen(9000); }
    if (!fs) throw new Error(NOFORM);
    return fs;
  }
  // служебный план: новый план SQNS с одной услугой — «Телемедицинская консультация» (в клинике не оказывается,
  // в SQNS есть всегда); без услуги SQNS план не сохраняет
  let TELE = null;
  async function teleCard() {
    if (TELE) return TELE;
    for (const t of ['Телемедицин', 'телемедицинск', 'Телемед']) {
      try {
        const r = await fetch('/admin/service/suggest?term=' + encodeURIComponent(t), { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
        if (!r.ok) continue;
        const arr = await r.json();
        const x = (Array.isArray(arr) ? arr : []).find((y) => /телемедиц/i.test(String(y.name || y.title || y.label || y.value || '')));
        if (x) return (TELE = x);
      } catch (e) { /* следующий вариант поиска */ }
    }
    return null;
  }
  async function createSys(tab) {
    await showPlanTab();
    tab.addNewTreatmentPlan(); applyRoot(tab);
    const fs = await waitForm((f) => !f.id, 6000); if (!fs) throw new Error('SQNS не создал новый план');
    const rec = await teleCard();
    if (!rec) throw new Error('Не нашёл в SQNS услугу «Телемедицинская консультация» для служебного плана');
    await PV().sq.addPlanItem(fs, null, { teeth: [], qty: 1 }, rec);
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
  async function fetchRecipe(id, mk) {
    const w = wid();
    const urls = (w ? ['/admin/treatmentPlan/getJson/page/0/wid/' + w + '/id/' + id + '/sessionKeyAction'] : []).concat(['/admin/treatmentPlan/getJson/page/0/id/' + id + '/sessionKeyAction', '/admin/treatmentPlan/getJson/id/' + id]);
    for (const u of urls) {
      try {
        const r = await fetch(u, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
        if (!r.ok) continue;
        const o = findPlanObj(await r.json(), id);
        if (o) return { ok: true, R: parse(o.comment, mk) };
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
  // запись: план с подготовкой (opt.plan, иначе тот, где она уже есть; opt.sys — создать служебный) →
  // свежий рецепт с сервера → изменение mut(R) → строка подготовки в комментарии (рецепт плана и прочее не трогаем) → сохранить
  // Записи идут по очереди (отметки подготовки и память после «Добавить в визит» не мешают друг другу). Если нужна
  // вкладка «Планы лечения», скрипт переходит туда сам и после записи возвращает врача на его вкладку (визит).
  let BUSYW = false, QW = Promise.resolve();
  const TABS = () => (globalThis.SQNSMZ_SVCVIEW || {}).tabs;
  function write(mut, opt) {
    const go = () => (TABS() ? TABS().hold(() => write0(mut, opt)) : write0(mut, opt));
    const r = QW.then(go, go); QW = r.catch(() => {}); return r;
  }
  async function write0(mut, opt) {
    opt = opt || {};
    BUSYW = true;
    try {
      const tab = tabScope(); if (!tab) throw new Error('Откройте карточку пациента');
      const mk = opt.mark || MARK, isMem = mk === MEMK;
      const sync = isMem ? null : opt.transfer ? (opt.transfer.sync ||= globalThis.SQNSMZ_PLAN_CLINICAL?.prepSave()) :
        globalThis.SQNSMZ_PLAN_CLINICAL?.prepSave();
      // подготовка — где она уже есть; память и подготовка с нуля — в служебном плане (новый — только если его нет)
      const cur0 = isMem ? null : latest(tab);
      let plan = opt.plan || (cur0 && cur0.plan) || null;
      if (!plan && (opt.sys || isMem)) plan = sysPlan(tab);
      let fs, R = null;
      if (plan) {
        fs = await openForm(tab, plan, !!opt.allowSwitch);
        const fr = await fetchRecipe(plan.id, mk);
        R = fr.R || parse(getF(fs).comment, mk) || (cur0 && cur0.plan === plan ? clone(cur0.R) : null);
      } else if (opt.sys || isMem) {
        if (!opt.allowSwitch) throw new Error(NOFORM);   // создать план можно только на вкладке «Планы лечения»
        fs = await createSys(tab);
      }
      else throw new Error('План подготовки не найден');
      const f = getF(fs);
      if (!(f.treatmentPlanItems || []).length) throw new Error('Состав плана не загрузился — запись отменена');
      R = R || (isMem ? { v: 1, dis: {} } : blankR());
      const sysNow = !plan || isSys(plan);
      if (sysNow) { f.title = SYS_TITLE; if (!isMem) R.sys = true; }
      const who = await me();
      mut(R, who);
      R.upd = { d: today(), by: who.n };
      if (!R.made) R.made = { d: today(), by: who.n };
      if (R.__drop) { const L2 = prepAt(f.comment, mk); f.comment = L2 ? (f.comment.slice(0, L2.i) + f.comment.slice(L2.j)).replace(/\s+$/, '') : f.comment; }
      else f.comment = withPrep(f.comment, R, mk);
      if (fs.$emit) fs.$emit('formSetChanged', true);
      applyRoot(fs);
      const key = (tab.selectedTreatmentPlan || {}).__id__;
      const marker = prepAt(f.comment, MARK);
      const expected = marker ? f.comment.slice(marker.i + MARK.length, marker.j) : null;
      await savePlan(fs);
      const f2 = getF(formScope() || fs) || f;
      // список планов SQNS может обновиться не сразу — поправляем свою копию
      const t2 = tabScope() || tab, id = f2.id;
      const p = visiblePlans(t2).find((x) => x.id === id) || visiblePlans(t2).find((x) => x.__id__ === key);
      if (p) { p.comment = f2.comment; p.title = f2.title; if (!p.id) p.id = id; }
      if (sync) {
        const samePlan = f2 === f || (key != null && t2.selectedTreatmentPlan?.__id__ === key) || p?.id === id;
        const saved = {id:plan?.id || (samePlan ? id : null), expected};
        if (!opt.transfer) sync([saved]);
        else if (!opt.transfer.target) opt.transfer.target = saved;
        else sync([opt.transfer.target, saved]);
      }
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
        if (!K.noTooth && !teethOf(it).some((t) => tt.includes(t))) return;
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
    try { await write((R) => applyMarks(R, marks), { allowSwitch: true }); return { ok: true, marks }; }
    catch (e) {
      if (client) pend.set(client, pend.get(client).concat(marks.filter((m) => !pend.get(client).some((x) => x.id === m.id))));
      return { ok: false, pending: true, marks, error: String((e && e.message) || e) };
    }
  }
  async function unmark(res) {
    if (!res || !res.marks) return;
    const tab = tabScope(), client = tab && clientOf(tab);
    if (!res.ok) { if (client) pend.set(client, pend.get(client).filter((x) => !res.marks.some((m) => m.id === x.id))); return; }
    await write((R) => applyMarks(R, res.marks.map((m) => Object.assign({}, m, { undo: true }))), { allowSwitch: true });
  }
  // сценарий «Услуг» для позиции: эндо — по формуле (периодонтит / временно запломбированные каналы / пульпит)
  function goto(id, states) {
    const tab = tabQuick() || tabScope(), cur = tab && latest(tab); const it = cur && cur.R.items.find((x) => x.id === id);
    if (!it || it.k === 'other') return null;
    let scn = KINDS[it.k].scn;
    if (it.k === 'endo') { const S = (states || {})[it.t] || []; scn = S.some((s) => /periodontitis/.test(s)) ? 'periodontitis' : S.some((s) => /sealed_channel/.test(s)) ? 'obturation' : 'pulpitis'; }
    return { scn, k: it.k, teeth: teethOf(it), cat: KINDS[it.k].cat, man: !!it.man };
  }
  // плашка вверху «Услуг»: невыполненная подготовка; свои разделы врача — кнопками, остальное — «ещё N»
  // inner — только позиции (для общей плашки с планом лечения, plan-exec.js)
  // sel — id позиций, уже выбранных в текущем сценарии «Услуг» (кнопки суммируются: зубы складываются в один сценарий)
  function strip(catOk, inner, sel) {
    sel = sel || [];
    const tab = tabQuick() || tabScope(), cur = tab && latest(tab); if (!cur) return '';
    const open = sortItems(cur.R.items.filter(isOpen)); if (!open.length) return '';
    const ok = (it) => !catOk || catOk(catOf(it)), mine = open.filter(ok), rest = open.filter((it) => !ok(it));
    const chip = (it) => (it.k === 'other' ? '<span class="pp-chip pp-chip-t">' + esc(chipText(it)) + '</span>'
      : '<button class="pp-chip' + (it.st === 'prog' ? ' prog' : '') + (sel.includes(it.id) ? ' on' : '') + '" data-prepgo="' + esc(it.id) + '" title="' + (sel.includes(it.id) ? 'Убрать из сценария' : sel.length ? 'Добавить в сценарий (того же вида) или открыть' : 'Открыть сценарий') + '">' + (sel.includes(it.id) ? '✓ ' : '') + esc(chipText(it)) + (it.st === 'prog' ? ' · в процессе' : '') + '</button>');
    const restTxt = rest.length ? [...new Set(rest.map(catOf))].map((c) => (c === 'surg' ? 'хирургия' : 'терапия')).join(', ') : '';
    if (inner) return (mine.length ? '<div class="pp-chips">' + mine.map(chip).join('') + '</div>' : '') +
      (rest.length ? '<div class="hint" style="margin:4px 0 0">' + (mine.length ? 'ещё ' : '') + rest.length + ' ' + plural(rest.length, 'позиция', 'позиции', 'позиций') + ' — ' + restTxt + '</div>' : '');
    return '<div class="pp-strip"><div class="pp-sh">📋 План подготовки' + (cur.R.made ? ' от ' + esc(cur.R.made.d) : '') + '<span class="pp-sp"></span><button class="link" data-prepopen="1">Открыть</button></div>' +
      (mine.length ? '<div class="pp-chips">' + mine.map(chip).join('') + '</div>' : '') +
      (rest.length ? '<div class="hint" style="margin:4px 0 0">' + (mine.length ? 'ещё ' : '') + rest.length + ' ' + plural(rest.length, 'позиция', 'позиции', 'позиций') + ' — ' + restTxt + '</div>' : '') + '</div>';
  }
  const plural = (n, a, b, c) => { const x = n % 10, y = n % 100; return x === 1 && y !== 11 ? a : x >= 2 && x <= 4 && (y < 12 || y > 14) ? b : c; };
  // для боковой кнопки: сколько позиций не выполнено
  // где хранится подготовка пациента: { id, sys, title } или null
  function where() { try { const tab = tabQuick() || tabScope(), cur = tab && latest(tab); return cur ? { id: cur.plan.id, sys: isSys(cur.plan), title: cur.plan.title } : null; } catch (e) { return null; } }
  function progress() { try { const tab = tabQuick() || tabScope(), cur = tab && latest(tab); if (!cur) return null; const L = cur.R.items.filter((it) => it.st !== 'skip'); return { done: L.filter((it) => it.st === 'done').length, total: L.length }; } catch (e) { return null; } }
  function patientCount(id) {
    const tab = tabQuick();
    if (clientOf(tab) !== String(id) || !Array.isArray(tab?.treatmentPlans)) return null;
    return planCount(tab.treatmentPlans);
  }
  function planCount(plans) {
    const cur = latest({treatmentPlans:plans});
    return cur ? cur.R.items.filter(isOpen).length : 0;
  }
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
  const blankPP = (client) => ({ client, mode: 'view', draft: null, base: null, target: null, brush: 'caries', busy: false, error: '', fst: null, other: { txt: '', cat: 'ther' }, confirm: null, arOpen: {}, arShow: false, delConf: false });
  // прошлые подготовки: закрытые («＋ Новая подготовка»), архив внутри строки подготовки, незакрытые в других планах
  function archive(tab, cur) {
    const out = [];
    visiblePlans(tab).forEach((p) => {
      const R = PCget(p); if (!p.id || !R || R.moved) return;
      (R.arch || []).forEach((a) => out.push({ plan: p, R: a }));
      if (R.closed && !R.del) out.push({ plan: p, R });
      else if (!R.closed && !(cur && cur.plan === p)) out.push({ plan: p, R, other: true });
    });
    const key = (x) => { const m = String(((x.R.made || {}).d) || '').match(/(\d{2})\.(\d{2})\.(\d{4})/); return m ? m[3] + m[2] + m[1] : ''; };
    return out.sort((a, b) => key(b).localeCompare(key(a)));
  }
  function archiveH(tab, cur) {
    const A = archive(tab, cur); if (!A.length) return '';
    let h = '<div class="sec"><button class="morebtn" data-pp="arch">' + (PP.arShow ? '▴ Скрыть прошлые подготовки' : '▾ Прошлые подготовки (' + A.length + ')') + '</button>';
    if (PP.arShow) A.forEach((x, i) => {
      const all = x.R.items.filter((it) => it.st !== 'skip'), dn = all.filter((it) => it.st === 'done').length, open = !!PP.arOpen[i];
      h += '<button class="pp-arh" data-ppar="' + i + '"><span><b>' + esc(((x.R.made || {}).d) || '—') + '</b> · ' + esc(isSys(x.plan) ? 'служебный план' : '«' + (x.plan.title || 'без названия') + '»') +
        ' · выполнено ' + dn + ' из ' + all.length + (x.R.closed ? ' · закрыта ' + esc(x.R.closed.d) : x.other ? ' · другой план' : '') + '</span>' + (open ? '▴' : '▾') + '</button>';
      if (open) h += '<div class="pp-ar">' + sortItems(x.R.items).map((it) => '<div class="pp-row' + (it.st === 'done' ? ' done' : it.st === 'skip' ? ' skip' : '') + '"><div class="pp-rt"><b>' + esc(itemText(it, x.R)) + '</b>' + stamp(it) + '</div></div>').join('') +
        (x.R.note ? '<div class="pp-note">' + esc(x.R.note) + '</div>' : '') + '</div>';
    });
    return h + '</div>';
  }
  // подготовка, закрытая в этом плане, уходит в архив строки — в плане начинается новая
  function archiveR(R) {
    const old = clone(R); delete old.arch;
    R.arch = (R.arch || []).concat(old.del ? [] : [old]);
    R.items = []; R.note = ''; R.made = null; delete R.closed; delete R.del;
  }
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
  .pp-chip:hover{background:#ffedd5} .pp-chip.prog{border-style:dashed} .pp-out{display:inline-block;margin-left:6px;font-size:10.5px;font-weight:700;color:#64748b;background:#f1f5f9;border-radius:6px;padding:1px 6px;vertical-align:middle}
  .pp-chip.on{background:#ea580c;border-color:#ea580c;color:#fff}
  .pp-arh{display:flex;align-items:center;gap:8px;width:100%;text-align:left;border:1px solid #e2e8f0;background:#fff;border-radius:10px;padding:8px 10px;margin:5px 0;cursor:pointer;font-size:12.5px;color:#334155}
  .pp-arh:hover{border-color:#a5b4fc} .pp-arh b{color:#0f172a} .pp-arh span{flex:1;min-width:0}
  .pp-ar{border:1px dashed #e2e8f0;border-radius:10px;padding:2px 10px;margin:0 0 6px;background:#f8fafc}
  .pp-acts{display:flex;gap:10px;justify-content:flex-end;margin-top:8px} .pp-chip-t{cursor:default;font-weight:600}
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
  .ppmap .ot.has .otb{fill:#ffedd5;stroke:#fb923c;stroke-width:1.2} .ppmap .ot.alldone .otb{fill:#dcfce7;stroke:#4ade80;stroke-width:1.2}
  .ppmap .ot.on .otb{fill:#c7d2fe;stroke:#4f46e5;stroke-width:1.6} .ppmap .ot.dv .otb{stroke:#f59e0b;stroke-width:1.3;stroke-dasharray:3 2}
  .ppmap.ro .ot{cursor:default} .ppmap.ro .ot:not(.has):not(.alldone):hover .otb{fill:transparent}
  .ppmap .otl{font-size:9.5px} .ppmap .otl .op{fill:#c2410c} .ppmap .otl .dn{fill:#15803d} .ppmap .otl .sk{fill:#94a3b8;text-decoration:line-through} .ppmap .otl .sp{fill:#94a3b8}
  `;

  // схема зубов — рисунок формулы пациента (как в ортопедии и «Зубной формуле»), сама формула здесь не меняется;
  // над / под зубом — буквы подготовки, подсветка: оранжевая — есть подготовка, зелёная — всё выполнено, синяя — текущая кисть
  function picture(items, API, edit, by, H) {
    const FM = globalThis.SQNSMZ_FORMULA; if (!FM || !FM.mapSvg || !FM.modelOfPage) return null;
    let M = null; try { M = FM.modelOfPage(API.page && API.page()); } catch (e) { M = null; }
    if (!M) return null;
    const lab = (t) => sortItems(by[t] || []).map((x) => '<tspan class="' + (x.st === 'done' ? 'dn' : x.st === 'skip' ? 'sk' : 'op') + '">' + esc(KINDS[x.k].s) + '</tspan>').join('<tspan class="sp">·</tspan>');
    const cls = (t) => { const L = by[t] || []; if (edit && L.some((x) => x.k === PP.brush)) return 'on'; if (L.length) return L.every((x) => !isOpen(x)) ? 'alldone' : 'has'; return H.includes(t) ? 'dv' : ''; };
    let svg = ''; try { svg = FM.mapSvg(M, { cls: 'ppmap' + (edit ? '' : ' ro'), attr: edit ? 'data-ppt' : 'data-ppv', labels: lab, gcls: cls }); } catch (e) { return null; }
    return '<div class="pp-pic">' + svg + '</div>' + (edit && H.length ? '<div class="ff"><span class="hint">пунктир — ' + esc(HINTS[PP.brush].text) + '</span></div>' : '');
  }
  function grid(items, API, edit) {
    const M = API.marks ? API.marks() : null;
    const by = {}; items.forEach((it) => teethOf(it).forEach((t) => { (by[t] = by[t] || []).push(it); }));
    const H = edit && HINTS[PP.brush] && PP.fst ? Object.keys(PP.fst).filter((t) => HINTS[PP.brush].test(PP.fst[t])) : [];
    const pic = picture(items, API, edit, by, H); if (pic) return pic;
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
      '<div class="hint" style="margin:4px 0 8px">' + esc(P.map((m) => m.text).join(', ')) + ' — по услугам визита: сразу записать не получилось.</div>' +
      '<button class="btn sec2" data-pp="flush"' + (PP.busy ? ' disabled' : '') + '>💾 Записать отметки</button> <button class="link" data-pp="dropp">Не записывать</button></div></div>';
    if (!R) {
      h += '<div class="sec"><div class="card empty">У пациента нет плана подготовки.<div class="hint" style="margin:8px 0 12px">Обычно он создаётся из плана лечения: «План» → откройте план → «Сделать план активным» → «Создать план подготовки» — пункты подставятся по этапам подготовки.</div>' +
        '<button class="btn sec2" data-pp="new" style="flex:none"' + (PP.busy ? ' disabled' : '') + '>＋ Создать с нуля</button>' +
        '<div class="hint" style="margin-top:10px">С нуля — без плана лечения: подготовка запишется в служебный план пациента «Служебный НЕ УДАЛЯТЬ» (если его ещё нет — скрипт заведёт его с услугой «Телемедицинская консультация»).</div></div></div>';
      if (PP.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(PP.error) + '</div></div></div>';
      h += archiveH(tab, null);
      return { body: h, foot: '' };
    }
    const all = R.items.filter((it) => it.st !== 'skip'), done = all.filter((it) => it.st === 'done').length;
    const fin = all.length && done === all.length;
    const where = isSys(cur.plan) ? 'служебный план' : 'план лечения «' + (cur.plan.title || 'без названия') + '»' + (+cur.plan.applied ? '' : ' (не активен)');
    h += '<div class="sec"><div class="card' + (fin ? ' pp-done' : '') + '"><div class="pp-meta" style="margin-bottom:4px">Хранится: ' + esc(where) + '</div><div class="pp-meta">Составлен <b>' + esc((R.made || {}).d || '—') + '</b>' + ((R.made || {}).by ? ' · ' + esc(R.made.by) : '') +
      (R.upd && (R.upd.d !== (R.made || {}).d || R.upd.by !== (R.made || {}).by) ? ' · изменён ' + esc(R.upd.d) + (R.upd.by ? ' · ' + esc(R.upd.by) : '') : '') + '</div>' +
      '<div class="pp-prog"><div style="width:' + (all.length ? Math.round(100 * done / all.length) : 0) + '%"></div></div>' +
      '<div class="pp-meta">' + (fin ? '✅ <b>Подготовка завершена</b>' : 'Выполнено <b>' + done + ' из ' + all.length + '</b>') + '</div>' +
      (R.note ? '<div class="pp-note">' + esc(R.note) + '</div>' : '') +
      '<div class="pp-acts"><button class="link" data-pp="newprep"' + (PP.busy ? ' disabled' : '') + ' title="Текущая подготовка уйдёт в прошлые как закрытая">＋ Новая подготовка</button>' +
      '<button class="link" data-pp="del"' + (PP.busy ? ' disabled' : '') + ' style="color:' + (PP.delConf ? '#b91c1c' : '#64748b') + '">' + (PP.delConf ? 'Удалить совсем? Нажмите ещё раз' : '🗑 Удалить') + '</button></div></div></div>';
    h += '<div class="sec"><div class="card">' + grid(R.items, API, false) + '</div></div>';
    ['ther', 'surg'].forEach((c) => {
      const L = sortItems(R.items.filter((it) => catOf(it) === c)); if (!L.length) return;
      const dn = L.filter((it) => it.st === 'done').length, tot = L.filter((it) => it.st !== 'skip').length;
      h += '<div class="pp-sec">' + CATN[c] + '<span>' + dn + ' / ' + tot + '</span></div><div class="card">' + L.map((it) => {
        const cls = it.st === 'done' ? ' done' : it.st === 'skip' ? ' skip' : '';
        return '<div class="pp-row' + cls + '"><button class="pp-ck' + (it.st === 'done' ? ' on' : it.st === 'prog' ? ' pr' : '') + '" data-ppck="' + esc(it.id) + '"' + (PP.busy || it.st === 'skip' ? ' disabled' : '') + ' title="' + (it.st === 'done' ? 'Снять отметку' : 'Отметить выполненным') + '">' + (it.st === 'done' ? '✓' : it.st === 'prog' ? '◐' : '') + '</button>' +
          '<div class="pp-rt"><b>' + esc(itemText(it, R)) + outTag(it, !isSys(cur.plan)) + '</b>' + (it.note ? '<span>' + esc(it.note) + '</span>' : '') + stamp(it) + '</div>' +
          (it.st === 'done' ? '' : '<button class="link" data-ppsk="' + esc(it.id) + '"' + (PP.busy ? ' disabled' : '') + '>' + (it.st === 'skip' ? 'вернуть' : 'не будем') + '</button>') + '</div>';
      }).join('') + '</div>';
    });
    if (PP.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(PP.error) + '</div></div></div>';
    h += archiveH(tab, cur);
    const foot = '<span class="hint" style="flex:1">' + (PP.busy ? '⏳ Записываю в SQNS…' : 'Галочка — выполнено (вы, сегодня)') + '</span><button class="btn sec2" data-pp="edit"' + (PP.busy ? ' disabled' : '') + '>✎ Изменить план</button>';
    return { body: h, foot };
  }
  function renderEdit(API, R) {
    const D = PP.draft; let h = '';
    const P0 = PP.target || (((tabScope() && latest(tabScope())) || {}).plan), realT = !!P0 && !isSys(P0);
    h += '<div class="sec"><h2>Что нужно сделать</h2><div class="card"><div class="pp-brush">' + BRUSHES.map((k) => '<button data-ppb="' + k + '" class="' + (PP.brush === k ? 'on' : '') + '">' + esc(KINDS[k].b) + '<i>' + esc(KINDS[k].s) + '</i></button>').join('') + '</div>' +
      grid(D.items, API, true) + '<div class="hint" style="margin:6px 2px 0">Выберите, что делаем, и нажимайте зубы. Повторный клик — убрать. Имплант на месте своего зуба — удаление добавится само.</div>' +
      '<div class="row" style="grid-template-columns:1fr auto;margin:10px 0 0"><label>Профессиональная гигиена</label><div><button class="tg' + (D.items.some((x) => x.k === 'hyg') ? ' on' : '') + '" data-pp="hyg"></button></div></div>' +
      '<div class="pp-oth"><input type="text" data-ppot="1" placeholder="Другое: например, консультация пародонтолога" value="' + esc(PP.other.txt) + '"><div class="seg">' +
      [['ther', 'Терапия'], ['surg', 'Хирургия']].map(([v, l]) => '<button data-ppoc="' + v + '" class="' + (PP.other.cat === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div><button class="addb" data-pp="oth">＋</button></div></div></div>';
    ['ther', 'surg'].forEach((c) => {
      const L = sortItems(D.items.filter((it) => catOf(it) === c)); if (!L.length) return;
      h += '<div class="pp-sec">' + CATN[c] + '</div><div class="card">' + L.map((it) => '<div class="pp-er"><span class="pp-et">' + esc(itemText(it, D)) + outTag(it, realT) + (it.st && it.st !== 'open' ? ' ' + badge(it.st === 'done' ? 'ok' : 'warn', it.st === 'done' ? 'выполнено' : it.st === 'prog' ? 'в процессе' : 'не будем') : '') + '</span>' +
        (it.k === 'impl' && hasExt(D, it) ? '<button class="pp-imm' + (it.imm ? ' on' : '') + '" data-ppimm="' + esc(it.id) + '" title="Имплантация в лунку сразу после удаления">одномоментно</button>' : '') +
        '<input type="text" data-ppnote="' + esc(it.id) + '" value="' + esc(it.note || '') + '" placeholder="заметка">' + (it.st === 'done' ? '<span class="pp-x" title="Выполнено — убрать нельзя" style="display:flex;align-items:center;justify-content:center;cursor:default">🔒</span>' : '<button class="pp-x" data-ppx="' + esc(it.id) + '" title="Убрать">✕</button>') + '</div>').join('') + '</div>';
    });
    h += '<div class="sec"><h2>Комментарий для коллег</h2><div class="card"><textarea data-ppcm="1" placeholder="Например: под коронки, реставрации без эстетики; срочно до …">' + esc(D.note || '') + '</textarea></div></div>';
    if (PP.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(PP.error) + '</div></div></div>';
    const empty = !D.items.length;
    if (PP.fromPlan) h = '<div class="sec"><div class="card pp-pend"><b>Подставлено по этапам плана: ' + PP.fromPlan + (PP.fromSys ? ' · перенесено из служебного плана' : '') + '</b><div class="hint" style="margin:4px 0 0">Проверьте, допишите своё и сохраните — подготовка запишется в план лечения «' + esc((PP.target || {}).title || '') + '».</div></div></div>' + h;
    const foot = '<button class="btn sec2" data-pp="cancel"' + (PP.busy ? ' disabled' : '') + '>Отмена</button><button class="btn pri" data-pp="save"' + (PP.busy || empty ? ' disabled' : '') + '>' + (PP.busy ? 'Сохраняю…' : '💾 Сохранить план подготовки') + '</button>';
    void R;
    return { body: h, foot };
  }

  /* ---------------- правка ---------------- */
  function startEdit(API, R, target) {
    PP.mode = 'edit'; PP.error = ''; PP.base = R ? clone(R) : null; PP.target = target || null; PP.fromPlan = 0; PP.fromSys = null;
    PP.draft = R ? clone(R) : blankR();
    PP.fst = statesOf(API);   // подсказки по формуле — один раз
  }
  function toggleTooth(API, t) {
    const D = PP.draft, k = PP.brush, M = API.marks ? API.marks() : null;
    if (AREA[k]) {   // синус-лифт, костная пластика: зубы одной стороны челюсти — одна область (одна операция)
      const ex2 = D.items.find((x) => x.k === k && teethOf(x).includes(t));
      if (ex2) {
        if (ex2.st === 'done') { API.toast(itemText(ex2, D) + ' — уже выполнено, убрать нельзя', 'warn'); return; }
        ex2.ts = teethOf(ex2).filter((x) => x !== t); if (!ex2.ts.length) D.items = D.items.filter((x) => x !== ex2); else ex2.t = ex2.ts[0];
        return;
      }
      const near = D.items.find((x) => x.k === k && x.st === 'open' && teethOf(x).some((y) => y[0] === t[0]));
      if (near) { near.ts = [...new Set(teethOf(near).concat(t))].sort((a, b) => +a - +b); near.t = near.ts[0]; return; }
      D.items.push({ id: uid(), k, t, ts: [t], st: 'open', man: 1 });
      return;
    }
    const ex = D.items.find((x) => x.k === k && String(x.t) === t);
    if (ex && ex.st === 'done') { API.toast(itemText(ex, D) + ' — уже выполнено, убрать нельзя', 'warn'); return; }
    if (ex) {
      D.items = D.items.filter((x) => x !== ex && !(k === 'impl' && x.k === 'ext' && x.pair === ex.id && isOpen(x)));
      return;
    }
    const miss = M && M.missing.includes(t), impl = M && M.implant.includes(t);
    if (k === 'impl' && impl) { API.toast('На ' + fmt(t) + ' уже имплантат', 'warn'); return; }
    if (['caries', 'endo', 'reendo', 'ext'].includes(k) && (miss || impl)) { API.toast('Зуба ' + fmt(t) + ' нет по формуле' + (impl ? ' (имплантат)' : ''), 'warn'); return; }
    const it = { id: uid(), k, t, st: 'open', man: 1 };
    if (k === 'ext') {   // удаление вместо лечения: открытые терапевтические позиции этого зуба убираются
      const ther = D.items.filter((x) => String(x.t) === t && ['caries', 'endo', 'reendo'].includes(x.k) && x.st === 'open');
      if (ther.length) { D.items = D.items.filter((x) => !ther.includes(x)); API.toast('Лечение ' + fmt(t) + ' убрано — зуб под удаление'); }
    }
    D.items.push(it);
    if (k === 'impl' && !miss && !D.items.some((x) => x.k === 'ext' && String(x.t) === t)) {
      D.items.push({ id: uid(), k: 'ext', t, st: 'open', pair: it.id, man: 1 });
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
    // добавленные другими и выполненные другими (даже если в правке их убрали) — остаются
    R.items.forEach((f) => { if ((!base[f.id] || f.st === 'done') && !out.some((x) => x.id === f.id)) out.push(f); });
    R.items = out; R.note = D.note || '';
  }

  function bind(P, API) {
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    const rr = () => API.rerender();
    const cur = () => { const t = tabScope(); return t && latest(t); };
    on('[data-ppar]', 'click', (e) => { const i = e.currentTarget.dataset.ppar; PP.arOpen[i] = !PP.arOpen[i]; rr(); });
    on('[data-ppb]', 'click', (e) => { PP.brush = e.currentTarget.dataset.ppb; rr(); });
    on('[data-ppt]', 'click', (e) => { toggleTooth(API, e.currentTarget.dataset.ppt); rr(); });
    on('[data-ppx]', 'click', (e) => { const id = e.currentTarget.dataset.ppx; if ((PP.draft.items.find((x) => x.id === id) || {}).st === 'done') return; PP.draft.items = PP.draft.items.filter((x) => x.id !== id && !(x.pair === id && x.k === 'ext' && isOpen(x))); rr(); });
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
      if (a === 'cancel') { PP.mode = 'view'; PP.draft = null; PP.error = ''; PP.target = null; PP.fromPlan = 0; rr(); return; }
      if (a === 'hyg') { const D = PP.draft, ex = D.items.find((x) => x.k === 'hyg'); if (ex) D.items = D.items.filter((x) => x !== ex); else D.items.push({ id: uid(), k: 'hyg', t: null, st: 'open', man: 1 }); rr(); return; }
      if (a === 'oth') { const txt = PP.other.txt.trim(); if (!txt) { API.toast('Впишите, что нужно сделать', 'warn'); return; } PP.draft.items.push({ id: uid(), k: 'other', t: null, txt, cat: PP.other.cat, st: 'open', man: 1 }); PP.other.txt = ''; rr(); return; }
      if (a === 'save') {
        const D = PP.draft, B = PP.base, tg = PP.target;
        // куда: план лечения, из которого пришли; иначе — где подготовка уже есть; иначе — новый служебный план
        const fromSys = PP.fromSys;
        run(API, async () => {
          const transfer = fromSys && tg ? {} : null;
          await write((R) => { if (R.closed) archiveR(R); if (R.moved) { delete R.moved; R.items = []; R.note = ''; R.made = null; } mergeEdit(R, D, B); }, { allowSwitch: true, plan: tg, sys: true, transfer });
          if (fromSys && tg) await write((R) => { R.moved = tg.id; }, { allowSwitch: true, plan: fromSys, transfer });   // служебный план больше не показывается
          PP.mode = 'view'; PP.draft = null; PP.target = null; PP.fromPlan = 0; PP.fromSys = null;
        }, 'План подготовки сохранён в SQNS');
        return;
      }
      if (a === 'flush') {
        const P2 = pend.get(PP.client);
        run(API, async () => { await write((R) => applyMarks(R, P2), { allowSwitch: true }); pend.set(PP.client, []); }, 'Отметки записаны');
        return;
      }
      if (a === 'dropp') { pend.set(PP.client, []); rr(); return; }
      if (a === 'arch') { PP.arShow = !PP.arShow; rr(); return; }
      if (a === 'newprep') { const c = cur(); if (!c) return; PP.delConf = false;
        run(API, () => write((R, who) => { R.closed = { d: today(), by: who.n }; }, { allowSwitch: true, plan: c.plan }), 'Подготовка закрыта и перенесена в прошлые — создайте новую из плана лечения или с нуля'); return; }
      if (a === 'del') { const c = cur(); if (!c) return; if (!PP.delConf) { PP.delConf = true; rr(); return; } PP.delConf = false;
        // удаляется только подготовка (строка в комментарии); сам план — служебный или план лечения — скрипт не удаляет никогда
        run(API, () => write((R, who) => { if ((R.arch || []).length) Object.assign(R, { items: [], note: '', closed: { d: today(), by: who.n }, del: true }); else R.__drop = true; }, { allowSwitch: true, plan: c.plan }), 'Подготовка удалена'); return; }
    });
  }
  function leave() { /* состояние вкладки сохраняется до смены пациента */ }

  /* ---------------- из плана лечения (plan.js) ---------------- */
  // строки этапов плана (id услуги прайса + зубы) → позиции подготовки
  const ID2K = {};
  Object.keys(KINDS).forEach((k) => (KINDS[k].done || []).forEach((id) => { if (!ID2K[id]) ID2K[id] = k; }));
  [37, 38, 43, 44, 45, 46, 48].forEach((id) => { ID2K[id] = 'endo'; });
  [40, 41, 42].forEach((id) => { ID2K[id] = 'reendo'; });
  // lines: { id, teeth, si (номер этапа) } в порядке этапов плана. Позиции идут в том же порядке (o).
  // Синус-лифт и костная пластика — одна позиция на строку плана (область). «Одномоментно» — удаление и имплант
  // этого зуба в одном этапе плана.
  function fromLines(lines) {
    const by = {}, hyg = { v: false, o: null }, ord = {}, stg = {}, areas = [], seenA = new Set();
    (lines || []).forEach((l, n) => {
      const k = ID2K[+l.id]; if (!k) return;
      if (k === 'hyg') { hyg.v = true; if (hyg.o == null) hyg.o = n; return; }
      const teeth = (l.teeth || []).map(String).sort((a, b) => +a - +b);
      if (AREA[k]) { const key = k + '|' + teeth.join('.'); if (teeth.length && !seenA.has(key)) { seenA.add(key); areas.push({ id: uid(), k, t: teeth[0], ts: teeth, st: 'open', o: n, pl: 1 }); } return; }
      teeth.forEach((t) => { (by[t] = by[t] || new Set()).add(k); const kk = k + '|' + t; if (ord[kk] == null) ord[kk] = n; (stg[kk] = stg[kk] || new Set()).add(l.si == null ? -1 : l.si); });
    });
    const out = [];
    if (hyg.v) out.push({ id: uid(), k: 'hyg', t: null, st: 'open', o: hyg.o, pl: 1 });
    Object.keys(by).forEach((t) => {
      const K = by[t];
      if (K.has('reendo')) K.delete('endo');
      if (K.has('endo') || K.has('reendo')) K.delete('caries');   // пломба после эндо — часть эндолечения
      if (K.has('ext')) ['caries', 'endo', 'reendo'].forEach((x) => K.delete(x));   // зуб под удаление — лечить не нужно
      let impl = null;
      ['impl', 'caries', 'endo', 'reendo'].forEach((k) => { if (K.has(k)) { const it = { id: uid(), k, t, st: 'open', o: ord[k + '|' + t], pl: 1 }; if (k === 'impl') impl = it; out.push(it); } });
      if (K.has('ext')) {
        out.push(Object.assign({ id: uid(), k: 'ext', t, st: 'open', o: ord['ext|' + t], pl: 1 }, impl ? { pair: impl.id } : {}));
        if (impl) { const a = stg['ext|' + t] || new Set(), b = stg['impl|' + t] || new Set(); impl.imm = [...a].some((x) => b.has(x)); }
      }
    });
    return out.concat(areas);
  }
  // каких позиций из этапов ещё нет в подготовке плана (по виду и зубу)
  function newFromLines(plan, lines) {
    const R0 = plan ? PCget(plan) : null, R = R0 && !R0.closed ? R0 : null, kOf = (x) => x.k + '|' + teethOf(x).join('.');
    const have = new Set(((R && R.items) || []).map(kOf));
    const L = fromLines(lines).filter((x) => !have.has(kOf(x)));
    const ids = new Set(L.map((x) => x.id));
    L.forEach((x) => { if (x.pair && !ids.has(x.pair)) delete x.pair; });
    return L;
  }
  // открыть «Подготовку» с черновиком: подготовка плана (если есть) + новые позиции из этапов
  function openDraft(plan, items, API) {
    const tab = tabScope(), cl = tab && clientOf(tab);
    if (!PP || (cl && PP.client !== cl)) PP = blankPP(cl);
    const R0 = plan ? PCget(plan) : null, R = R0 && !R0.closed ? R0 : null;   // закрытая подготовка плана — в прошлые, начинаем новую
    startEdit(API, R, plan);
    // подготовка, начатая с нуля в служебном плане, переезжает сюда со всеми отметками
    const sys = visiblePlans(tab).find((p) => p.id && p !== plan && isSys(p) && PCget(p) && !PCget(p).moved);
    if (sys) {
      const key = (x) => x.k + '|' + teethOf(x).join('.') + '|' + (x.txt || '');
      PCget(sys).items.forEach((x) => {
        const same = PP.draft.items.find((y) => key(y) === key(x)) || items.find((y) => key(y) === key(x));
        if (!same) PP.draft.items.push(clone(x)); else if (x.st && x.st !== 'open') Object.assign(same, { st: x.st, d: x.d, by: x.by, auto: x.auto });
      });
      if (PCget(sys).note && !PP.draft.note) PP.draft.note = PCget(sys).note;
      PP.fromSys = sys;
    }
    items.forEach((it) => { if (!PP.draft.items.includes(it)) PP.draft.items.push(it); });
    PP.fromPlan = items.length;
  }

  // позиции подготовки для медзаписи (обследование и план): подготовка в выбранном плане лечения, иначе — последняя у пациента.
  // «не будем» не берётся. teeth — зубы позиции (у синус-лифта и костной пластики — область)
  function itemsFor(ids) {
    try {
      const tab = tabQuick() || tabScope(); if (!tab) return [];
      const L = visiblePlans(tab).filter((p) => p.id);
      let R = null;
      (ids || []).some((id) => { const p = L.find((x) => String(x.id) === String(id)), r = p && PCget(p); if (r && !r.closed && !r.moved) { R = r; return true; } return false; });
      if (!R) { const c = latest(tab); R = c && c.R; }
      return R ? sortItems((R.items || []).filter((it) => it && it.st !== 'skip' && KINDS[it.k])).map((it) => ({ k: it.k, teeth: teethOf(it), txt: it.txt || '', cat: catOf(it), man: !!it.man })) : [];
    } catch (e) { return []; }
  }
  /* ---------------- память скрипта: строка [sqnsmz-mem:v1] в служебном плане пациента ---------------- */
  // Общая для всех ПК клиники. dis — отметки «×» по незаконченному лечению: 'rest|36' → 'ГГГГ-ММ-ДД#номер визита'
  // (какой именно случай убран; новое такое же лечение покажется снова) — см. unfinished. Не удалось записать сразу (нет служебного
  // плана, форма плана не открылась) — отметка ждёт в браузере этого ПК и пишется при следующей возможности.
  const MPK = 'sqnsmz.memPending';
  const mpend = { get: (c) => { try { return (JSON.parse(localStorage.getItem(MPK) || '{}')[c]) || []; } catch (e) { return []; } },
    set: (c, v) => { try { const o = JSON.parse(localStorage.getItem(MPK) || '{}'); if (v && v.length) o[c] = v; else delete o[c]; localStorage.setItem(MPK, JSON.stringify(o)); } catch (e) { /* */ } } };
  const MC = { c: null, M: null };
  function memOf(tab) {
    const p = sysPlan(tab), c = p ? String(p.comment || '') : '';
    if (MC.c !== c) { MC.c = c; MC.M = parse(c, MEMK) || { v: 1, dis: {} }; }
    return MC.M;
  }
  const applyOps = (M, ops) => { M.dis = M.dis || {}; (ops || []).forEach((o) => { if (o.d) M.dis[o.k] = o.d; else delete M.dis[o.k]; }); return M; };
  function mem() {
    const tab = tabQuick() || tabScope(); if (!tab) return null;
    const cl = clientOf(tab), M = clone(memOf(tab)); return applyOps(M, cl ? mpend.get(cl) : []);
  }
  const memPending = () => { const tab = tabQuick() || tabScope(), cl = tab && clientOf(tab); return cl ? mpend.get(cl).length : 0; };
  let MBUSY = false, MLAST = 0;
  // ops: [{ k, d }] (d = null — снять отметку); allowSwitch — можно открыть вкладку «Планы лечения» (создать служебный план)
  async function memSet(ops, allowSwitch) {
    const tab = tabQuick() || tabScope(), cl = tab && clientOf(tab); if (!cl) return { ok: false };
    if (ops && ops.length) mpend.set(cl, mpend.get(cl).filter((o) => !ops.some((x) => x.k === o.k)).concat(ops));
    const q = mpend.get(cl); if (!q.length) return { ok: true };
    if (MBUSY || (BUSYW && !allowSwitch)) return { ok: false, pending: true };
    MBUSY = true; MLAST = Date.now();
    try {
      await write((R) => applyOps(R, q), { mark: MEMK, allowSwitch: !!allowSwitch });
      const same = (a, b) => a.k === b.k && a.d === b.d;
      mpend.set(cl, mpend.get(cl).filter((o) => !q.some((x) => same(x, o))));
      return { ok: true };
    } catch (e) { return { ok: false, pending: true, error: String((e && e.message) || e) }; }
    finally { MBUSY = false; }
  }
  // отложенные отметки — сами, не чаще раза в 30 с и без переключения вкладок
  function memAutoFlush(cb) { if (!memPending() || MBUSY || BUSYW || Date.now() - MLAST < 30000) return; memSet([], false).then((r) => { if (r.ok && cb) cb(); }); }

  /* ---------------- незаконченное лечение — по услугам прошлых визитов ---------------- */
  const LATN = { 'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'Т': 'T', 'Х': 'X' };
  const codeOf = (n) => ((String(n || '').trim().split(/\s+/)[0]) || '').replace(/[АВСЕКМНОРТХ]/g, (c) => LATN[c]);
  // вид услуги по коду (и названию — где один код у разных услуг)
  function svcKind(it) {
    const n = String((it && (it.name || (it.service && it.service.name))) || ''), c = codeOf(n), id = +(it && it.serviceID);
    if (/^A16\.07\.(001|024)/.test(c)) return 'ext';
    if (/^A16\.07\.008\.00[12]$/.test(c)) return 'ob';                                   // пломбирование каналов
    if (/^(A16\.07\.(009|010|082\.00[12]|030(\.00[123])?)|A22\.07\.004)$/.test(c) || id === 47) return 'st';   // этап эндо
    if (/^A16\.07\.002\.009$/.test(c) || /временн\S*\s+пломб/i.test(n)) return 'tmp';
    if (/^A16\.07\.(003|004|005|033)/.test(c)) return 'ortho';                            // вкладка, коронка, мост, культевая вкладка
    if (/^A16\.07\.031$/.test(c) || (/^A16\.07\.002(\.0(0[1-8]|1\d))?$/.test(c) && !/прокладк|стенки|времен/i.test(n))) return 'perm';
    return '';
  }
  const isoOf = (v) => {
    if (v instanceof Date && !isNaN(v)) return v.getFullYear() + '-' + p2(v.getMonth() + 1) + '-' + p2(v.getDate());
    const s = String(v || ''); let m = s.match(/(\d{2})\.(\d{2})\.(\d{4})/); if (m) return m[3] + '-' + m[2] + '-' + m[1];
    m = s.match(/(\d{4})-(\d{2})-(\d{2})/); return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
  };
  const dmyOf = (iso) => (iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '');
  const todayIso = () => isoOf(new Date());
  // по зубам: что сделано в визите
  function flagsOf(items) {
    const T = {};
    (items || []).forEach((it) => {
      if (!it || (it.type && it.type !== 'service')) return;
      const k = svcKind(it); if (!k) return;
      const tt = (it.teeth || []).map(String), q = +it.qty || 1;
      const c = codeOf(it.name);
      tt.forEach((t) => { const F = T[t] = T[t] || {}; F[k] = true;
        if (k === 'st' && c === 'A16.07.030.003') F.ca = true;   // каналы временно запломбированы (кальций)
        if (k === 'st' && /^A16\.07\.(010|030\.003)$/.test(c)) F.can = Math.max(F.can || 0, Math.round(q / tt.length) || 1); });
    });
    return T;
  }
  // { open: [...], hidden: [...] }; пункт: { id, k: 'endo' | 'rest', t, d (дата начала), can }
  function unfinished(API) {
    const out = { open: [], hidden: [] };
    try {
      const pg = (API && API.page && API.page()) || {}, H = pg.history && pg.history.visits; if (!Array.isArray(H)) return out;
      const cur = pg.visitId != null ? String(pg.visitId) : null, from = isoOf(new Date(Date.now() - 365 * 864e5));
      const V = H.filter((v) => v && Array.isArray(v.visitItems) && v.visitItems.length)
        // время визита — из startTime («23:40»): дата у сохранённого визита бывает объектом Date с 00:00 (1.21.4)
        .map((v) => { const raw = String((/^\d{1,2}:\d{2}/.test(String(v.startTime || '')) ? v.startTime : '') || v.timeFormatted || (v.date instanceof Date ? '' : v.date) || v.startDate || ''), tm0 = raw.match(/(\d{1,2}):(\d{2})/), tm = tm0 ? tm0[1].padStart(2, '0') + ':' + tm0[2] : null;
          return { id: String(v.id != null ? v.id : ((v.visitItems[0] || {}).visitID || '')), d: isoOf(v.dateFormatted || v.date || v.startDate), tm: tm || '', F: flagsOf(v.visitItems) }; })
        .filter((v) => v.d && !(cur && v.id === cur))
        // несколько визитов в один день — по времени, затем по номеру визита (номера растут)
        .sort((a, b) => a.d.localeCompare(b.d) || a.tm.localeCompare(b.tm) || (+a.id || 0) - (+b.id || 0));
      const E = {}, R = {};
      V.forEach((v) => Object.keys(v.F).forEach((t) => {
        const F = v.F[t];
        if (F.ext) { delete E[t]; delete R[t]; return; }
        if (F.ob) { delete E[t]; if (F.perm || F.ortho) delete R[t]; else R[t] = { d: v.d, vid: v.id }; return; }
        if (F.st) { E[t] = { d: v.d, vid: v.id, can: F.can || (E[t] && E[t].can) || null, ca: !!F.ca }; delete R[t]; return; }
        if (F.perm || F.ortho) { delete R[t]; return; }
        if (F.tmp && !E[t]) R[t] = { d: v.d, vid: v.id };
      }));
      // в открытом визите по этому зубу уже работают — не показывать
      const C = flagsOf(pg.visitItems || []);
      // реставрация не нужна (пункт не показывается) только одним путём: на зуб запланирована вкладка любого типа
      // (A16.07.003, культевая A16.07.033) в том плане лечения, по которому идёт подготовка, и сам зуб есть в этой подготовке.
      // Коронка в плане и «активный» план сами по себе ничего не прячут: план мог быть отмечен активным, а по нему не идут (1.21.3)
      const tab = tabQuick() || tabScope(), cp = tab && latest(tab);
      const prepE = new Set(), inlayT = new Set();
      ((cp && cp.R.items) || []).forEach((it) => { if (isOpen(it) && (it.k === 'endo' || it.k === 'reendo')) teethOf(it).forEach((t) => prepE.add(t)); });
      if (cp && !isSys(cp.plan)) {
        const inPrep = new Set(); cp.R.items.forEach((it) => { if (it.st !== 'skip') teethOf(it).forEach((t) => inPrep.add(t)); });
        const pl = (pg.plans || []).find((p) => String(p.id) === String(cp.plan.id)) || cp.plan;
        (pl.treatmentPlanItems || []).forEach((it) => { if (/^A16\.07\.0(03|33)/.test(codeOf(it.name))) (it.teeth || []).forEach((t) => { if (inPrep.has(String(t))) inlayT.add(String(t)); }); });
      }
      const M = mem() || { dis: {} }, dis = M.dis || {};
      // отметка «×»: «ГГГГ-ММ-ДД#номер визита» — убран именно этот случай (визит, с которого он идёт); новое лечение
      // того же зуба, даже в тот же день, покажется снова. «#=» — номера визита не было (визит не сохранён): убран случай этого дня.
      // Старые отметки — только дата: прячут случаи, начатые раньше этой даты
      const gone = (v, x) => { if (!v) return false; const [dd, vv] = String(v).split('#'); return vv === '=' ? dd >= x.d : vv ? vv === String(x.vid) : dd > x.d; };
      const add = (k, t, x) => {
        // эндо в процессе показывается и когда зуб есть в подготовке (там оно «в процессе»): так виднее, и сразу оба варианта
        if (x.d < from || C[t] || (k === 'rest' && inlayT.has(t))) return;
        const it = { id: k + '|' + t, k, t, d: dmyOf(x.d), iso: x.d, vid: x.vid || '', can: x.can || null, ca: !!x.ca, prep: prepE.has(t) };
        (gone(dis[it.id], x) ? out.hidden : out.open).push(it);
      };
      Object.keys(E).forEach((t) => add('endo', t, E[t]));
      Object.keys(R).forEach((t) => add('rest', t, R[t]));
      const ord = (a, b) => tIdx(a.t) - tIdx(b.t) || (a.k === 'endo' ? -1 : 1);
      out.open.sort(ord); out.hidden.sort(ord);
    } catch (e) { console.warn('[Медзапись] незаконченное лечение', e); }
    return out;
  }

  globalThis.SQNSMZ_PREP = { css: CSS, render, bind, leave, strip, where, count, patientCount, planCount, progress, matches, mark, unmark, goto, isPrep, isSys, MARK, KINDS, newFromLines, openDraft, itemsFor, mem, memSet, memPending, memAutoFlush, unfinished, writing: () => BUSYW, parsePrep: PCget, sysPlan: () => { const t = tabQuick() || tabScope(); return t ? sysPlan(t) : null; }, todayIso, isoOf, prepOf: (p) => { const R = PCget(p); return R && !R.closed ? R : null; },
    _test: { svcKind, flagsOf, mpend, parse, latest: () => { const t = tabScope(); return t && latest(t); }, state: () => PP, reset: () => { PP = null; }, mergeEdit, pend, write } };
})();
