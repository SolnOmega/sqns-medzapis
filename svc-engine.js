/* SQNS · Помощник медзаписи — ВКЛАДКА «УСЛУГИ»: сценарии → корзина → строки услуг визита SQNS.
 * Сценарии — в services.js. Панель и общие функции — в engine.js (он вызывает render/bind отсюда).
 * Запись идёт теми же функциями SQNS, что и ручной ввод: addItem → serviceChanged(карточка) → setTeeth → количество.
 * Визит не сохраняется: кнопку «Сохранить» нажимает врач.
 * Типы полей сценария, кроме описанных в services.js: group — раскрывающийся блок (выключатель в заголовке, внутри — поля с grp),
 *   stock — плашки-счётчики (клик +1, «−» убирает), toothSet (compact — свёрнутая строка с «Изменить», hl — пунктирная подсветка),
 *   perTooth с teethFrom — выбор по зубам другого набора, counter с default null — пусто, пока врач не укажет (need — красное).
 */
(function () {
  'use strict';
  const D = globalThis.SQNSMZ_SERVICES;
  if (!D) { console.error('[Медзапись] services.js не загружен'); return; }
  const { SVC, SCENARIOS } = D;
  const CATS_ALL = D.CATS || [{ id: 'all', title: 'Сценарии', icon: '🧾' }];

  const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  const up = (sc, fn) => { let p = sc; while (p) { if (own(p, fn) && typeof p[fn] === 'function') return p; p = p.$parent; } return null; };
  const ng = () => window.angular;
  const scopeOf = (el) => { try { return ng().element(el).scope(); } catch (e) { return null; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const applyRoot = (s) => { const r = s && (s.$root || s); if (r && !r.$$phase) r.$apply(); };
  const LAT = { 'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'Т': 'T', 'Х': 'X' };
  const normCode = (name) => ((name || '').trim().split(/\s+/)[0] || '').replace(/[АВСЕКМНОРТХ]/g, (c) => LAT[c]);
  const scnById = (id) => SCENARIOS.find((s) => s.id === id);
  const LSK = 'sqnsmz.svcScn';
  const lsGet = () => { try { return localStorage.getItem(LSK); } catch (e) { return null; } };
  const lsSet = (v) => { try { localStorage.setItem(LSK, v); } catch (e) { /* */ } };
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

  /* ---------------- карточки услуг из SQNS (цены — актуальные) ---------------- */
  const CARD = {}, CARD_LOAD = {};
  // Цена ещё грузится: перерисовать ОДИН раз, когда придёт. Без этого каждая перерисовка вешала новый обработчик
  // на ту же загрузку, и с каждой пришедшей ценой перерисовок становилось вдвое-втрое больше (план из нескольких этапов вешал вкладку).
  const WAIT = {};
  function whenCard(id, cb) {
    if (WAIT[id]) { WAIT[id].add(cb); return; }
    WAIT[id] = new Set([cb]);
    loadCard(id).then((x) => { const cbs = WAIT[id]; delete WAIT[id]; if (x && CARD[id]) cbs.forEach((f) => { try { f(); } catch (e) { /* */ } }); });
  }
  function loadCard(id) {
    if (CARD[id]) return Promise.resolve(CARD[id]);
    if (CARD_LOAD[id]) return CARD_LOAD[id];
    const s = SVC[id]; if (!s) return Promise.resolve(null);
    const terms = [s.term, s.code].filter(Boolean);
    CARD_LOAD[id] = (async () => {
      for (const t of terms) {
        try {
          const r = await fetch('/admin/service/suggest?term=' + encodeURIComponent(t), { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
          if (!r.ok) continue;
          const arr = await r.json();
          (Array.isArray(arr) ? arr : []).forEach((x) => { const k = +(x.primaryKey || x.id); if (k && !CARD[k]) CARD[k] = x; });
          if (CARD[id]) return CARD[id];
        } catch (e) { /* следующий вариант поиска */ }
      }
      delete CARD_LOAD[id];
      return null;
    })();
    return CARD_LOAD[id];
  }

  // строка визита → сценарий, которым она добавлена (для подбора блоков дневника). Объекты SQNS не трогаем — только WeakMap.
  // После «Сохранить» визита SQNS пересоздаёт строки — подсказка дублируется в localStorage по пациенту, коду услуги
  // и зубам (только номера и коды, без данных пациента), живёт 12 часов.
  const SCN = new WeakMap(), SKEY = 'sqnsmz.scnMem', S_TTL = 12 * 3600e3;
  const sSig = (it) => normCode(it && it.name) + '|' + ((it && it.teeth) || []).map(String).sort().join('.');
  function clientNow() {
    try {
      const el = document.querySelector('[ng-controller="VisitFormController"]');
      for (let sc = el && scopeOf(el); sc; sc = sc.$parent) if (own(sc, 'form') && sc.form && Array.isArray(sc.form.visitItems)) {
        const f = sc.form, c = f.clientInfo, id = (c && c.id != null ? c.id : null) ?? f.clientInfoID ?? f.clientID ?? null; return id != null && id !== '' ? String(id) : null;
      }
    } catch (e) { /* */ }
    return null;
  }
  const sMem = () => { try { return JSON.parse(localStorage.getItem(SKEY) || '{}') || {}; } catch (e) { return {}; } };
  function tagScn(it, scn) {
    if (!it || !scn) return;
    try { SCN.set(it, scn); } catch (e) { /* */ }
    const cl = clientNow(); if (!cl) return;
    try {
      const M = sMem(), now = Date.now();
      Object.keys(M).forEach((k) => { M[k] = (M[k] || []).filter((r) => now - r[2] < S_TTL); if (!M[k].length) delete M[k]; });
      const L = M[cl] = M[cl] || [], sig = sSig(it);
      const i = L.findIndex((r) => r[0] === sig); if (i >= 0) L.splice(i, 1);
      L.push([sig, scn, now]); if (L.length > 60) L.splice(0, L.length - 60);
      localStorage.setItem(SKEY, JSON.stringify(M));
    } catch (e) { /* */ }
  }
  function scnOf(it) {
    try {
      const w = it && SCN.get(it); if (w) return w;
      if (!it || !it.name) return null;
      const cl = clientNow(); if (!cl) return null;
      const r = (sMem()[cl] || []).find((x) => x[0] === sSig(it) && Date.now() - x[2] < S_TTL);
      return r ? r[1] : null;
    } catch (e) { return null; }
  }

  /* ---------------- визит на странице ---------------- */
  function visitForm() {
    const el = document.querySelector('[ng-controller="VisitFormController"]');
    let s = el && scopeOf(el);
    let vf = s && up(s, 'addItem');
    if (!vf) { const tr = document.querySelector('tr[ng-controller="VisitServiceItemController"]'); vf = tr && up(scopeOf(tr), 'addItem'); }
    return vf || null;
  }
  function visitItems(vf) { try { return (vf.getForm ? vf.getForm() : vf.form).visitItems || []; } catch (e) { return []; } }
  async function showVisitTab() {
    const a = document.querySelector('a[href="#caseHistory"]');
    if (a && a.parentElement && !a.parentElement.classList.contains('ui-state-active')) { a.click(); await sleep(600); }
    if (TH.n) TH.home = '#caseHistory';   // работа с визитом — вернуться потом сюда
  }
  /* ---------------- вкладки карточки SQNS (jQuery UI Tabs): перейти для записи и вернуть врача на его вкладку ---------------- */
  const tabsUl = () => { const a = document.querySelector('a[href="#caseHistory"]') || document.querySelector('a[href="#treatmentPlan"]'); return a && a.closest('ul'); };
  function tabNow() { const ul = tabsUl(), a = ul && ul.querySelector('li.ui-state-active > a, li.ui-tabs-active > a'); return a ? a.getAttribute('href') : null; }
  const tabHref = (re) => { const ul = tabsUl(), a = ul && [...ul.querySelectorAll('a[href^="#"]')].find((x) => re.test(x.textContent || '')); return a ? a.getAttribute('href') : null; };
  async function tabGo(href) {
    if (!href) return false; if (tabNow() === href) return true;
    const ul = tabsUl(), a = ul && [...ul.querySelectorAll('a')].find((x) => x.getAttribute('href') === href); if (!a) return false;
    a.click();
    for (let i = 0; i < 24 && tabNow() !== href; i++) await sleep(50);
    await sleep(200); return tabNow() === href;
  }
  // запись, которой нужна другая вкладка: первая из идущих подряд запоминает вкладку врача, последняя — возвращает на неё
  const TH = { n: 0, home: null };
  async function tabHold(fn) {
    if (!TH.n) TH.home = tabNow();
    TH.n++;
    try { return await fn(); }
    finally { TH.n--; if (!TH.n && TH.home && tabNow() !== TH.home) { const h = TH.home; TH.home = null; try { await tabGo(h); } catch (e) { /* */ } } }
  }
  const TABS = { now: tabNow, go: tabGo, href: tabHref, hold: tabHold };
  // Сохранить визит — как кнопка «Сохранить» SQNS (CaseHistory.saveAll: формула, дневники, сам визит). С пробитым чеком,
  // который изменили, SQNS не сохраняет (alert) — тогда не трогаем. Результат: true / false (ошибка) / null (нет ответа)
  function chScopeS() { const el = document.querySelector('[ng-controller="CaseHistory"]'); for (let sc = el && scopeOf(el); sc; sc = sc.$parent) if (typeof sc.saveAll === 'function') return sc; return null; }
  let visitSave = null;
  function saveVisit(expected) {
    if (expected && visitForm() !== expected) return Promise.resolve(false);
    if (visitSave) return Promise.resolve(false);
    visitSave = new Promise((res) => {
      const ch = chScopeS(), el = document.querySelector('[ng-controller="VisitFormController"]'), vs = el && scopeOf(el);
      if (!ch || !vs) { res(false); return; }
      const timer = setTimeout(() => res(null), 25000);
      const fin = (ok) => { clearTimeout(timer); res(ok); };
      try {
        if (vs.isReceipted && vs.isReceipted() && vs.cashReceiptIsChanged && vs.cashReceiptIsChanged()) { fin(false); return; }
        const run = () => ch.saveAll(undefined, () => fin(true), () => fin(false));
        if ((ch.$root || ch).$$phase) run(); else ch.$apply(run);
      } catch (e) { fin(false); }
    }).finally(() => { visitSave = null; });
    return visitSave;
  }
  const saveWarning = 'Сохранение не подтверждено. Проверьте строки и сохранённый итог визита в SQNS перед оплатой.';
  const visitRowKey = (it) => JSON.stringify([String(it.serviceID ?? it.service?.id ?? it.name), (it.teeth || []).map(String).sort(), Number(it.qty), String(it.treatmentPlanItemID ?? '')]);
  // SQNS пересоздаёт объекты строк при сохранении. Для отмены ищем только однозначно опознанные строки.
  async function saveAdded(vf, added) {
    const before = visitItems(vf).slice(), cl = clientNow(), ch = chScopeS();
    if (!added.length || added.some((it) => !before.includes(it)) || visitForm() !== vf) {
      return { vf, rows: added, warning: saveWarning };
    }
    const form = vf.getForm ? vf.getForm() : vf.form, id = form.id;
    const keys = new Set(added.map(visitRowKey));
    const counts = new Map([...keys].map((key) => [key, before.filter((it) => visitRowKey(it) === key).length]));
    const others = new Set(before.filter((it) => !added.includes(it)).map(visitRowKey));
    const saved = await saveVisit(vf);
    const current = visitForm(), currentForm = current && (current.getForm ? current.getForm() : current.form);
    const sameVisit = currentForm && (form === currentForm || ((id || form.id) && String(id || form.id) === String(currentForm.id)));
    if (!sameVisit || ch !== chScopeS() || cl !== clientNow()) {
      return { vf: null, rows: [], warning: saveWarning };
    }
    const live = visitItems(current);
    const matches = live.filter((it) => keys.has(visitRowKey(it)));
    const confirmed = saved && [...counts].every(([key, count]) => matches.filter((it) => visitRowKey(it) === key).length === count);
    let rows = added.every((it) => live.includes(it)) ? added : [];
    if (!rows.length && confirmed && [...keys].every((key) => !others.has(key))) rows = matches;
    return { vf: current, rows, warning: confirmed ? '' : saveWarning };
  }
  function removeAdded(vf, rows) {
    if (!vf || visitForm() !== vf || !rows.length || rows.some((it) => !visitItems(vf).includes(it))) {
      throw new Error('Проверьте добавленные строки в SQNS и удалите их из визита вручную.');
    }
    rows.forEach((it) => vf.removeRow(it));
    applyRoot(vf);
  }
  TABS.saveVisit = saveVisit;
  async function addOne(vf, line, rec) {
    let NEW = null;
    vf.addItem('service', (it) => { NEW = it; });
    applyRoot(vf);
    for (let i = 0; i < 25 && !NEW; i++) await sleep(200);          // SQNS может спросить сотрудника для первой строки
    if (!NEW) throw new Error('SQNS не создал строку услуги. Добавьте одну услугу вручную и повторите.');
    let row = null;
    for (let i = 0; i < 15 && !row; i++) {
      row = [...document.querySelectorAll('tr[ng-controller="VisitServiceItemController"]')].find((e) => { const s = scopeOf(e); return s && s.item === NEW; });
      if (!row) await sleep(150);
    }
    if (!row) throw new Error('Строка услуги не появилась на странице');
    const rs = scopeOf(row);
    rs.serviceChanged(rec); applyRoot(rs);
    if (line.teeth && line.teeth.length) { const ts = up(rs, 'setTeeth'); if (ts) ts.setTeeth(line.teeth.map(String).sort()); }
    if (line.qty > 1) {
      NEW.qty = line.qty;
      if (typeof rs.onQtyChange === 'function') rs.onQtyChange();
      const qc = up(rs, 'itemQtyChanged'); if (qc) qc.itemQtyChanged();
      if (typeof NEW.sync === 'function') NEW.sync();
    }
    applyRoot(rs);
    return NEW;
  }

  /* ---------------- скидка на визит (как поля «Итого» / «%» визита в SQNS) ---------------- */
  // SQNS (VisitFormController): totalFocus(поле) запоминает текущие итоги, затем в popupTotalDiscount (%) или popupTotalCost (итого)
  // пишется значение и вызывается totalCheck() — он раскладывает произвольную скидку по строкам (страховые строки не трогает)
  // и отправляет визит на обновление. Здесь — те же три шага.
  function visitDisc() {
    const el = document.querySelector('[ng-controller="VisitFormController"]');
    const s = el && up(scopeOf(el), 'totalCheck');
    return s && s.form && typeof s.totalFocus === 'function' ? s : null;
  }
  function visitTotals(vs) {
    try { const F = vs.form, full = +F.priceTotal() || 0, cost = +F.costTotal() || 0; return { full, cost, pct: full ? +F.discountTotal() || 0 : 0, n: (F.visitItems || []).length }; } catch (e) { return null; }
  }
  const parseNum = (v) => { const x = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(x) ? x : null; };
  let VD = { open: false, mode: null, v: '' };
  function applyVisitDisc(API) {
    const vs = visitDisc(), v = parseNum(VD.v);
    if (!vs) { API.toast('Визит не открыт', 'bad'); return; }
    const T = visitTotals(vs);
    if (v == null || v < 0) { API.toast('Введите процент или итоговую сумму', 'warn'); return; }
    if (VD.mode === 'pct' && v > 100) { API.toast('Скидка не может быть больше 100 %', 'warn'); return; }
    if (VD.mode === 'sum' && T && v > T.full) { API.toast('Итого больше суммы без скидки', 'warn'); return; }
    const run = () => {
      if (VD.mode === 'pct') { vs.totalFocus('discount'); vs.form.popupTotalDiscount = v; }
      else { vs.totalFocus('cost'); vs.form.popupTotalCost = v; }
      vs.totalCheck();
    };
    try { const r = vs.$root || vs; if (r.$$phase) run(); else vs.$apply(run); }
    catch (e) { API.toast('Скидка: ' + ((e && e.message) || e), 'bad'); return; }
    VD = { open: false, mode: null, v: '' };
    const T2 = visitTotals(vs);
    API.toast('Скидка применена' + (T2 ? ': к оплате ' + rub(T2.cost) : '') + '. Проверьте итог в визите.', 'ok');
    API.rerender();
  }
  function discCard() {
    const vs = visitDisc(), T = vs && visitTotals(vs);
    if (!T || !T.n || !T.full) return '';
    const p = String(Math.round(T.pct * 100) / 100).replace('.', ',');
    let h = '<div class="sec"><h2>Скидка на визит</h2><div class="card"><div class="vd-h"><span>Сумма ' + rub(T.full) + (T.pct ? ' · скидка ' + p + ' %' : '') + ' · к оплате <b>' + rub(T.cost) + '</b></span>' +
      (VD.open ? '' : '<button class="link" data-vd="open">' + (T.pct ? 'Изменить' : 'Задать скидку') + '</button>') + '</div>';
    if (VD.open) h += '<div class="vd-r"><input type="text" inputmode="decimal" data-vdp="1" value="' + esc(VD.mode === 'pct' ? VD.v : '') + '" placeholder="' + esc(p) + '"><span>%</span><span class="vd-or">или итого</span>' +
      '<input type="text" inputmode="decimal" data-vds="1" value="' + esc(VD.mode === 'sum' ? VD.v : '') + '" placeholder="' + esc(String(T.cost).replace('.', ',')) + '"><span>₽</span>' +
      '<span class="vd-sp"></span><button class="link" data-vd="close">Отмена</button><button class="vd-b" data-vd="apply"' + (VD.mode ? '' : ' disabled') + '>Применить</button></div>' +
      '<div class="hint" style="margin:6px 0 0">Как в SQNS: скидка раскладывается на все услуги визита. После — проверьте итог и сохраните визит.</div>';
    return h + '</div></div>';
  }

  /* ---------------- зубная формула: изменения по услугам ---------------- */
  // Компонент формулы SQNS — scope с собственным changeConfigService (есть на странице и при свёрнутой формуле).
  // changeConfigService(['36'], участок, состояние, вкл/выкл, false) — тот же путь, что ручной клик:
  // формула меняется сразу, флаг needToSaveDentalFormula ставится сам, в базу всё уходит при сохранении визита.
  let FCOMP = null;
  function fComp() {
    if (FCOMP && !FCOMP.$$destroyed && typeof FCOMP.changeConfigService === 'function') return FCOMP;
    FCOMP = null;
    try {
      const root = ng().element(document.querySelector('[ng-app]') || document.documentElement).injector().get('$rootScope');
      let n = 0;
      (function w(x) {
        if (!x || FCOMP || n++ > 8000) return;
        if (own(x, 'changeConfigService') && typeof x.changeConfigService === 'function' && typeof x.getDentalFormulaFromService === 'function') { FCOMP = x; return; }
        for (let c = x.$$childHead; c; c = c.$$nextSibling) w(c);
      })(root);
    } catch (e) { FCOMP = null; }
    return FCOMP;
  }
  // живая формула из сервиса SQNS (с несохранёнными изменениями)
  function fJson(s) {
    try { let j = s.getDentalFormulaFromService(); if (typeof j === 'string') j = JSON.parse(j); return j && j.permanentTeeth && Object.keys(j.permanentTeeth).length ? j : null; } catch (e) { return null; }
  }
  const toothOf = (j, t) => (j.permanentTeeth || {})[t] || (j.deciduousTeeth || {})[t] || null;
  const reMatch = (r, v) => (r instanceof RegExp ? r.test(v) : r === v);
  // op сценария (см. services.js) → [{ t, loc, st, on }]: только то, что реально меняется и есть у этого зуба
  function formulaChanges(j, ops) {
    const cur = {}, want = {}, unrem = j.unremovableLocationsDueToothRemoval || ['gum', 'bone', 'default'];
    [...new Set(ops.map((o) => String(o.t)))].forEach((t) => {
      const L = (toothOf(j, t) || {}).locations || {};
      Object.keys(L).forEach((l) => Object.keys((L[l] || {}).states || {}).forEach((k) => { const key = t + '|' + l + '|' + k; cur[key] = want[key] = !!(L[l].states[k] || {}).isActive; }));
    });
    const canalLocs = (T, n) => Object.keys(T.locations || {}).filter((l) => /^canal/.test(l) && (l !== 'canalExtra' || n >= 2));
    // штифт — в один, самый широкий канал: основной → нёбный → дистальный щёчный (в SQNS это canalAnteriorBuccal) → первый по списку
    const postCanal = (T) => { const L = Object.keys(T.locations || {}).filter((l) => /^canal/.test(l)); return ['canalMain', 'canalPalatine', 'canalAnteriorBuccal'].find((x) => L.includes(x)) || L[0]; };
    ops.forEach((o) => {
      const t = String(o.t), T = toothOf(j, t); if (!T) return;
      Object.keys(want).forEach((key) => {
        const [kt, l, k] = key.split('|'); if (kt !== t || !want[key]) return;
        if (o.wipe && !unrem.includes(l)) want[key] = false;
        (o.clear || []).forEach(([lr, sr]) => { if (reMatch(lr, l) && reMatch(sr, k)) want[key] = false; });
      });
      (o.set || []).forEach(([l, k]) => (l === 'canals' ? canalLocs(T, o.n || 1) : l === 'postcanal' ? [postCanal(T)].filter(Boolean) : [l]).forEach((x) => { const key = t + '|' + x + '|' + k; if (key in want) want[key] = true; }));
    });
    return Object.keys(want).filter((k) => want[k] !== cur[k]).map((k) => { const [t, loc, st] = k.split('|'); return { t, loc, st, on: want[k] }; });
  }
  // запись: сначала снимаем, потом ставим; одинаковые изменения на разных зубах — одним вызовом
  function applyChanges(s, ch) {
    const g = {};
    ch.forEach((c) => { const k = (c.on ? 1 : 0) + '|' + c.loc + '|' + c.st; (g[k] = g[k] || []).push(c.t); });
    const run = () => Object.keys(g).sort().forEach((k) => { const [on, loc, st] = k.split('|'); s.changeConfigService(g[k].slice().sort(), loc, st, on === '1', false); });
    const r = s.$root || s;
    if (r.$$phase) run(); else s.$apply(run);
  }
  const invert = (ch) => ch.map((c) => Object.assign({}, c, { on: !c.on }));
  // для предпросмотра: «3.6: + Пломбированный дентин · − Кариес»
  function changesText(j, ch, API) {
    const nm = (k) => { const v = ((j && j.stateNames) || {})[k]; const s = v && typeof v === 'object' ? (v.name || v.title) : v; return s || k.replace(/_/g, ' '); };
    const by = {};
    ch.forEach((c) => { const b = by[c.t] = by[c.t] || { on: [], off: [] }; const n = nm(c.st), a = c.on ? b.on : b.off; if (!a.includes(n)) a.push(n); });
    return Object.keys(by).sort().map((t) => ({ t: API.fmtTooth(t), on: by[t].on, off: by[t].off }));
  }
  // изменения для текущего сценария: { ok, comp, j, ch, why }
  function formulaPlan() {
    const sc = scnById(SS.scn);
    if (!sc || !sc.formula) return { ok: false, ch: [] };
    const comp = fComp(), j = comp && fJson(comp);
    if (!comp || !j) return { ok: false, ch: [], why: 'Зубная формула на странице не найдена — изменения в неё не внесутся' };
    let ops = [];
    try { ops = sc.formula(effParams(), SS.teeth.slice().sort()) || []; } catch (e) { console.warn('[Медзапись] формула', e); }
    return { ok: true, comp, j, ch: formulaChanges(j, ops) };
  }

  /* ---------------- план подготовки (prep.js) ---------------- */
  const PREP = () => globalThis.SQNSMZ_PREP || null;
  const prepOk = () => { const D2 = globalThis.SQNSMZ_DOCTORS; return !!PREP() && (!D2 || D2.allowed('prep')); };
  // выполнение плана лечения из «Услуг» (plan-exec.js)
  const PX = () => globalThis.SQNSMZ_PLANEXEC || null;
  // блок плана, открытый «частично» (plan-exec.js): пока врач работает с этим же состоянием сценария, строки
  // при добавлении привязываются к строкам плана; выбрал другой шаблон — привязка снимается сама
  let LINK = null;
  const linked = () => (LINK && LINK.st === SS && !CTX.plan && PX() ? LINK : null);
  const prepMatches = () => { if (!prepOk() || CTX.plan) return []; try { return PREP().matches(lines(), SS.teeth.slice()); } catch (e) { return []; } };
  function prepDoneH() {
    const m = SS.pmark; if (!m) return '';
    if (m.busy) return '<div class="fdiff" style="margin-top:8px"><div class="flbl">План подготовки</div><div class="hint">⏳ Отмечаю…</div></div>';
    const L = (m.marks || []).map((x) => '<div class="fdr"><span class="fon">' + (x.st === 'done' ? '✓' : '◐') + '</span><span>' + esc(x.text) + (x.st === 'prog' ? ' — в процессе' : '') + '</span></div>').join('');
    return '<div class="fdiff" style="margin-top:8px"><div class="flbl">' + (m.ok ? 'Отмечено в плане подготовки' : 'План подготовки: отметки не записаны') + '</div>' + L +
      (m.ok ? '' : '<div class="hint" style="margin:4px 0 0">' + esc(m.error || 'План SQNS не открылся') + '. Отметки ждут во вкладке «Подготовка» — кнопка «Записать отметки».</div>') + '</div>';
  }

  /* ---------------- состояние вкладки ---------------- */
  let SS = null;
  // Режим плана лечения (plan.js): формула — виртуальная (пациент + предыдущие этапы), «уже есть» — по строкам этапа, а не визита
  let CTX = { plan: false, formula: null, stageItems: [] };
  let OPEN_CAT;                  // открытый раздел (Терапия / Хирургия / Ортопедия)
  /* ---------------- личные умолчания шаблонов (поверх базовых) ---------------- */
  const BONE_STOCK_IDS = ['226', '227', '228', '229'];
  const MEMB_STOCK_IDS = ['230', '231', '232', '233', '234'];
  const ISO_STOCK_IDS = ['9', '10'];
  const ovEnum = (allowed, allowNull = false) => ({ kind: 'enum', allowed, allowNull });
  const ovBool = { kind: 'bool' };
  const ovInt = (min, max, allowNull = false) => ({ kind: 'int', min, max, allowNull });
  const ovStock = (ids) => ({ kind: 'stock', ids });
  const OV_VISIT = ovEnum(['first', 'repeat']);
  const OV_ISO_THER = ovEnum(['dam', 'optra'], true);
  const OV_ISO_OPTRA = ovEnum(['optra'], true);
  const OV_LINER = ovEnum(['gic', 'cal', 'both'], true);
  const OV_POST = ovEnum(['fiber', 'metal'], true);
  const OV_FILL_MAT = ovEnum(['photo', 'cem', 'aesth', 'veneer']);
  const OV_PASS = ovEnum(['bad', 'good']);
  const OV_NEXT = ovEnum(['ca', 'obt']);
  const OV_RESTO = ovEnum(['perm', 'temp']);
  const OV_TMAT = ovEnum(['22', '23', '24']);
  const OV_SYS = ovEnum(['osstem', 'dentium']);
  const OV_SUT_TYPE = ovEnum(['184', '185']);
  const OV_ABUT = ovEnum(['temp', 'std', 'mu'], true);
  const OV_SINUS_COMMON = {
    visit: OV_VISIT, iso: OV_ISO_OPTRA, anest: ovBool, appl: ovBool,
    sut: ovBool, sutN: ovInt(1, 20),
    autoBone: ovBool, bone: ovBool, boneStock: ovStock(BONE_STOCK_IDS),
    memb: ovBool, membStock: ovStock(MEMB_STOCK_IDS),
    prf: ovBool, tubes: ovInt(1, 8),
    pins: ovBool, pinsN: ovInt(1, 20, true),
    screws: ovBool, screwsN: ovInt(1, 20, true),
    gingivo: ovBool, sys: OV_SYS, fdm: ovBool, abut: OV_ABUT,
  };
  const OV_ORTHO_JAW = {};
  ['U', 'L'].forEach((j) => {
    OV_ORTHO_JAW['pk' + j] = ovEnum(['plast', 'bug', 'imm', 'nylon', 'thermo']);
    OV_ORTHO_JAW['pb' + j] = ovEnum(['161', '162', '163', '164', '165', '166', '167', '168']);
    OV_ORTHO_JAW['parm' + j] = ovBool;
    OV_ORTHO_JAW['pbase' + j] = ovBool;
    OV_ORTHO_JAW['lk' + j] = ovEnum(['full', 'rem', 'fix'], true);
    OV_ORTHO_JAW['lf' + j] = ovEnum(['157', '158', '156']);
    OV_ORTHO_JAW['larm' + j] = ovBool;
    OV_ORTHO_JAW['lbase' + j] = ovBool;
    OV_ORTHO_JAW['lspoon' + j] = ovBool;
    OV_ORTHO_JAW['lspoonR' + j] = ovBool;
    OV_ORTHO_JAW['lr' + j] = ovEnum(['bar', 'ball'], true);
    OV_ORTHO_JAW['lm' + j] = ovEnum(['zr', 'ac', 'a4']);
    OV_ORTHO_JAW['lc' + j] = ovEnum(['1', '2']);
    OV_ORTHO_JAW['ls' + j] = ovEnum(['127', '128']);
    OV_ORTHO_JAW['lsup' + j] = ovEnum(['tb', 'mu', 'mix', 'bar']);
  });
  const TPL_OV_SPECS = {
    caries: {
      visit: OV_VISIT, iso: OV_ISO_THER, anest: ovBool, appl: ovBool,
      tooth: { grind: ovBool, oldFill: ovBool, liner: OV_LINER, post: OV_POST, fillMat: OV_FILL_MAT, polish: ovBool },
    },
    hygiene: {
      visit: OV_VISIT, iso: OV_ISO_OPTRA, anest: ovBool, appl: ovBool,
      scope: ovEnum(['full', 'partial', 'teeth']), polish: ovBool,
    },
    pulpitis: {
      visit: OV_VISIT, iso: OV_ISO_THER, anest: ovBool, appl: ovBool,
      tooth: { grind: ovBool, oldFill: ovBool, amput: ovBool, extirp: ovBool, pass: OV_PASS, next: OV_NEXT, tempFill: ovBool, obtur: ovBool, resto: OV_RESTO, tmat: OV_TMAT, noperm: ovBool, liner: OV_LINER, post: OV_POST, fillMat: OV_FILL_MAT, polish: ovBool },
    },
    periodontitis: {
      visit: OV_VISIT, iso: OV_ISO_THER, anest: ovBool, appl: ovBool,
      tooth: { grind: ovBool, oldFill: ovBool, retreat: ovBool, pass: OV_PASS, next: OV_NEXT, tempFill: ovBool, obtur: ovBool, resto: OV_RESTO, tmat: OV_TMAT, noperm: ovBool, liner: OV_LINER, post: OV_POST, fillMat: OV_FILL_MAT, polish: ovBool },
    },
    recalc: {
      visit: OV_VISIT, iso: OV_ISO_THER, anest: ovBool, appl: ovBool,
      tooth: { tempOff: ovBool, proc: ovBool, pass: OV_PASS, tempFill: ovBool, tmat: OV_TMAT },
    },
    obturation: {
      visit: OV_VISIT, iso: OV_ISO_THER, anest: ovBool, appl: ovBool,
      tooth: { tempOff: ovBool, proc: ovBool, pass: OV_PASS, obtur: ovBool, resto: OV_RESTO, tmat: OV_TMAT, noperm: ovBool, liner: OV_LINER, post: OV_POST, fillMat: OV_FILL_MAT, polish: ovBool },
    },
    extraction: {
      visit: OV_VISIT, anest: ovBool, appl: ovBool,
      method: ovEnum(['simple', 'complex', 'impacted']), sutures: ovBool, prf: ovBool, tubes: ovInt(1, 8),
    },
    implant: {
      visit: OV_VISIT, iso: OV_ISO_OPTRA, anest: ovBool, appl: ovBool,
      guide: ovEnum(['pilot', 'full'], true), sys: OV_SYS, sut: ovBool, sutN: ovInt(1, 20), sutType: OV_SUT_TYPE,
      fdm: ovBool, abut: OV_ABUT, autoBone: ovBool, bone: ovBool, boneStock: ovStock(BONE_STOCK_IDS),
      memb: ovBool, membStock: ovStock(MEMB_STOCK_IDS), prf: ovBool, tubes: ovInt(1, 8),
      pins: ovBool, pinsN: ovInt(1, 20, true), screws: ovBool, screwsN: ovInt(1, 20, true), gingivo: ovBool,
    },
    fdm: {
      visit: OV_VISIT, iso: OV_ISO_OPTRA, anest: ovBool, appl: ovBool,
      put: ovEnum(['fdm', 'temp', 'std', 'mu']), sut: ovBool, sutN: ovInt(1, 20), gingivo: ovBool,
    },
    sinus: Object.assign({}, OV_SINUS_COMMON),
    nkr: Object.assign({}, OV_SINUS_COMMON, { sutType: OV_SUT_TYPE }),
    ortho: Object.assign({
      v1p: ovInt(0, 5), v1pp: ovInt(0, 5), v2: ovInt(0, 20), isoS: ovStock(ISO_STOCK_IDS),
      anest: ovBool, appl: ovBool, imp: ovBool, vwax: ovBool, vmock: ovBool,
    }, OV_ORTHO_JAW),
  };
  function cleanOvVal(spec, val) {
    if (!spec) return { ok: false };
    if (spec.kind === 'bool') return typeof val === 'boolean' ? { ok: true, v: val } : { ok: false };
    if (spec.kind === 'enum') {
      if (val === null && spec.allowNull) return { ok: true, v: null };
      return typeof val === 'string' && spec.allowed.includes(val) ? { ok: true, v: val } : { ok: false };
    }
    if (spec.kind === 'int') {
      if (val === null && spec.allowNull) return { ok: true, v: null };
      return typeof val === 'number' && Number.isInteger(val) && val >= spec.min && val <= spec.max ? { ok: true, v: val } : { ok: false };
    }
    if (spec.kind === 'stock') {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return { ok: false };
      const out = {};
      for (const [k, q] of Object.entries(val)) {
        const sk = String(k);
        if (!spec.ids.includes(sk)) continue;
        const n = Number(q);
        if (Number.isInteger(n) && n > 0 && n <= 20) out[sk] = n;
      }
      return { ok: true, v: out };
    }
    return { ok: false };
  }
  function getTplOverrides(scnId) {
    if (!scnId || !TPL_OV_SPECS[scnId]) return null;
    const raw = globalThis.SQNSMZ_PREFS?.templateDefaultsFor?.(scnId);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return raw;
  }
  let TPL_UI = { scn: null, mode: '' };
  function clearTplUi() { TPL_UI = { scn: null, mode: '' }; }
  function baseParamsFor(sc) {
    const p = {};
    (sc ? sc.params : []).forEach((pr) => {
      if (pr.type === 'perTooth' || pr.type === 'teethCards' || pr.type === 'canals' || pr.type === 'stock') p[pr.key] = {};
      else if (pr.default !== undefined) p[pr.key] = clone(pr.default);
      else if (pr.type === 'counter') p[pr.key] = pr.min || 0;
      else if (pr.type === 'toggle') p[pr.key] = false;
      else if (pr.type === 'opt') p[pr.key] = null;
      else if (pr.type === 'toothSet') p[pr.key] = [];
      else if (pr.options) p[pr.key] = pr.options[0].v;
    });
    return p;
  }
  function normStockObj(obj, allowedIds) {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).sort().forEach((k) => {
      if (!allowedIds.includes(k)) return;
      const n = Number(obj[k]);
      if (Number.isInteger(n) && n > 0 && n <= 20) out[k] = n;
    });
    return out;
  }
  function ovEqual(a, b) {
    if (a === b) return true;
    if (a && b && typeof a === 'object' && typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
    return false;
  }
  function applyOverridesToFresh(st, sc) {
    const spec = sc && TPL_OV_SPECS[sc.id];
    const ov = sc && getTplOverrides(sc.id);
    if (!spec || !ov) return;
    Object.keys(spec).forEach((k) => {
      if (k === 'tooth' || !(k in ov)) return;
      const pr = sc.params.find((x) => x.key === k);
      if (!pr || pr.type === 'perTooth') return;
      const chk = cleanOvVal(spec[k], ov[k]);
      if (!chk.ok) return;
      st.params[k] = chk.v && typeof chk.v === 'object' ? clone(chk.v) : chk.v;
      if (sc.id === 'extraction' && k === 'sutures') st.touched.sutures = 1;
    });
  }
  function canSaveDefaults(sc, st) {
    if (!sc || !TPL_OV_SPECS[sc.id]) return { ok: false, reason: 'Для этого шаблона настройка умолчаний недоступна' };
    const hasPerTooth = sc.params.some((x) => x.type === 'teethCards' || (x.type === 'perTooth' && !x.teethFrom));
    if (hasPerTooth && st && (st.teeth || []).length > 1) {
      return { ok: false, reason: 'Для сохранения умолчаний оставьте не больше одного зуба' };
    }
    return { ok: true, reason: '' };
  }
  function extractOverrides(sc, st) {
    const spec = sc && TPL_OV_SPECS[sc.id];
    if (!spec || !st) return {};
    const base = baseParamsFor(sc);
    const prev = getTplOverrides(sc.id) || {};
    const out = {};
    const teeth = Array.isArray(st.teeth) ? st.teeth : [];
    Object.keys(spec).forEach((k) => {
      if (k === 'tooth') {
        const pr = sc.params.find((x) => x.type === 'teethCards');
        if (!pr) return;
        if (teeth.length === 0) {
          if (prev.tooth && typeof prev.tooth === 'object' && Object.keys(prev.tooth).length) {
            const kept = {};
            Object.keys(spec.tooth).forEach((fk) => {
              if (fk in prev.tooth) {
                const chk = cleanOvVal(spec.tooth[fk], prev.tooth[fk]);
                if (chk.ok) kept[fk] = chk.v;
              }
            });
            if (Object.keys(kept).length) out.tooth = kept;
          }
          return;
        }
        if (teeth.length !== 1) return;
        const card = (st.params[pr.key] || {})[teeth[0]];
        if (!card) return;
        const baseCard = cardDefaults(pr, null, true);
        const tOut = {};
        Object.keys(spec.tooth).forEach((fk) => {
          let rawVal;
          let baseVal;
          if (fk === 'fillMat') {
            rawVal = (card.fills && card.fills[0] && card.fills[0].mat) || null;
            baseVal = (baseCard.fills && baseCard.fills[0] && baseCard.fills[0].mat) || null;
          } else if (fk === 'pass') {
            const mode = card.pass && card.pass.mode;
            if (mode !== 'bad' && mode !== 'good') return;
            rawVal = mode;
            baseVal = baseCard.pass && baseCard.pass.mode;
          } else {
            rawVal = card[fk];
            baseVal = baseCard[fk];
          }
          const chk = cleanOvVal(spec.tooth[fk], rawVal);
          if (!chk.ok) return;
          if (!ovEqual(chk.v, baseVal)) tOut[fk] = chk.v;
        });
        if (Object.keys(tOut).length) out.tooth = tOut;
        return;
      }
      const pr = sc.params.find((x) => x.key === k);
      if (!pr) return;
      if (pr.type === 'perTooth') {
        if (teeth.length === 0) {
          if (k in prev) {
            const chk = cleanOvVal(spec[k], prev[k]);
            if (chk.ok && !ovEqual(chk.v, pr.default)) out[k] = chk.v;
          }
          return;
        }
        if (teeth.length !== 1) return;
        const val = (st.params[k] || {})[teeth[0]];
        const chk = cleanOvVal(spec[k], val);
        if (chk.ok && !ovEqual(chk.v, pr.default)) out[k] = chk.v;
        return;
      }
      if (spec[k].kind === 'stock') {
        const val = normStockObj(st.params[k], spec[k].ids);
        if (Object.keys(val).length) out[k] = val;
        return;
      }
      const chk = cleanOvVal(spec[k], st.params[k]);
      if (!chk.ok) return;
      if (!ovEqual(chk.v, base[k])) out[k] = chk.v;
    });
    return out;
  }
  function fmtStock(pr, obj) {
    const labels = {};
    ((pr && pr.rows) || []).forEach((r) => (r.items || []).forEach((it) => { labels[String(it.id)] = (r.l ? r.l + ' ' : '') + it.l; }));
    const parts = Object.keys(obj || {}).sort().map((id) => (labels[id] || ('ID ' + id)) + (obj[id] > 1 ? ' × ' + obj[id] : ''));
    return parts.length ? parts.join(', ') : 'не выбрано';
  }
  function fmtOvValue(fieldDef, val, key) {
    if (key === 'fillMat') {
      const f = (fieldDef && fieldDef.materials) || [];
      const found = f.find((x) => x.v === val);
      return found ? found.l : String(val);
    }
    if (fieldDef && fieldDef.type === 'stock') return fmtStock(fieldDef, val);
    if (val === true) return 'вкл.';
    if (val === false || val === null) return 'выкл.';
    if (fieldDef && Array.isArray(fieldDef.options)) {
      const found = fieldDef.options.find((o) => o.v === val);
      if (found) return found.l;
    }
    return String(val);
  }
  function describeOverrides(sc, diff) {
    if (!sc || !diff) return [];
    const out = [];
    Object.keys(diff).forEach((k) => {
      if (k === 'tooth') {
        const pr = sc.params.find((x) => x.type === 'teethCards');
        if (!pr) return;
        Object.keys(diff.tooth).forEach((fk) => {
          const fKey = fk === 'fillMat' ? 'fills' : fk;
          const fd = pr.fields.find((x) => x.key === fKey);
          const lbl = fk === 'fillMat' ? 'Материал пломбы' : ((fd && fd.label) || fk);
          out.push(lbl + ': ' + fmtOvValue(fd, diff.tooth[fk], fk));
        });
        return;
      }
      const pr = sc.params.find((x) => x.key === k);
      const lbl = (pr && pr.label) || (k === 'jaw' ? 'Челюсть' : k);
      out.push(lbl + ': ' + fmtOvValue(pr, diff[k], k));
    });
    return out;
  }

  // значения полей карточки зуба по умолчанию
  function cardDefaults(pr, scnId, noOverrides) {
    const c = {};
    pr.fields.forEach((f) => {
      if (f.type === 'heading') return;
      if (f.type === 'fillings') c[f.key] = [{ mat: (f.materials[0] || {}).v, cls: '' }];
      else if (f.type === 'split') c[f.key] = { mode: f.default == null ? null : f.default, n: {} };
      else if (f.type === 'count') c[f.key] = null;
      else c[f.key] = f.default !== undefined ? clone(f.default) : f.type === 'toggle' ? false : null;
    });
    c._t = {};                     // поля, которые врач правил вручную (count не пересчитывается)
    if (!noOverrides && scnId && TPL_OV_SPECS[scnId] && TPL_OV_SPECS[scnId].tooth) {
      const ov = getTplOverrides(scnId);
      const tOv = ov && ov.tooth;
      const tSpec = TPL_OV_SPECS[scnId].tooth;
      if (tOv && typeof tOv === 'object') {
        Object.keys(tSpec).forEach((fk) => {
          if (!(fk in tOv)) return;
          const chk = cleanOvVal(tSpec[fk], tOv[fk]);
          if (!chk.ok) return;
          if (fk === 'fillMat') {
            if (Array.isArray(c.fills) && c.fills[0]) c.fills[0].mat = chk.v;
          } else if (fk === 'pass') {
            c.pass = { mode: chk.v, n: {} };
          } else {
            c[fk] = chk.v;
          }
        });
      }
    }
    return c;
  }
  const canalsKey = (sc) => { const pr = (sc ? sc.params : []).find((x) => x.type === 'canals'); return pr ? pr.key : null; };
  // каналов у зуба (1, если в сценарии каналов нет)
  function canalsOf(st, t) { const k = canalsKey(scnById(st.scn)); return k ? Math.max(1, +((st.params[k] || {})[t]) || 1) : 1; }
  // поля карточки зуба приводятся к числу каналов
  function normCard(pr, c, N) {
    pr.fields.forEach((f) => {
      if (f.type === 'count') { if (!c._t[f.key] || c[f.key] == null) c[f.key] = N; else c[f.key] = Math.min(+c[f.key], N); }
      if (f.type === 'split') {
        const s = c[f.key]; if (!s) return;
        if (f.partial) {
          if (s.qty != null) s.qty = Math.max(0, Math.min(N, s.qty));
          if (s.mode === 'mix') {
            let left = N;
            for (const { v } of f.options) {
              s.n[v] = Math.max(0, Math.min(left, +s.n[v] || 0));
              left -= s.n[v];
            }
            if (N === 1) {
              s.mode = f.options.find(o => s.n[o.v])?.v || f.options[0].v;
              s.qty = 1 - left;
            }
          }
          return;
        }
        if (s.mode !== 'mix') return;
        if (N === 1) { const k = Object.keys(s.n).find((x) => +s.n[x] > 0); s.mode = k || f.options[0].v; return; }
        if (f.options.length === 2) { const [a, b] = f.options.map((o) => o.v); s.n[b] = Math.min(N, +s.n[b] || 0); s.n[a] = N - s.n[b]; }
      }
    });
  }
  function fresh(id, opts) {
    const sc = scnById(id);
    const noOv = !!(opts && opts.noOverrides);
    const st = { scn: id, teeth: [], params: baseParamsFor(sc), touched: {}, ctouched: {}, more: {}, tsOpen: {}, busy: false, done: null, error: '', fon: true, fch: null, fText: null, pon: true, pmark: null };
    if (noOv) st._noTplOv = true;
    else applyOverridesToFresh(st, sc);
    autoParams(st);
    return st;
  }
  function autoParams(st) {
    const sc = scnById(st.scn); if (!sc) return;
    const ov = !st._noTplOv ? getTplOverrides(st.scn) : null;
    const spec = TPL_OV_SPECS[st.scn];
    sc.params.forEach((pr) => {
      if (pr.type === 'perTooth' || pr.type === 'teethCards' || pr.type === 'canals') {
        const m = st.params[pr.key] = st.params[pr.key] || {};
        const src = pr.teethFrom ? (st.params[pr.teethFrom] || []).map(String) : st.teeth;   // perTooth может идти по зубам другого набора
        Object.keys(m).forEach((t) => { if (!src.includes(t)) delete m[t]; });
        src.forEach((t) => {
          if (pr.type === 'canals') { if (!m[t] || !st.ctouched[t]) m[t] = pr.auto(t); return; }
          if (!m[t]) {
            if (pr.type === 'perTooth') {
              let defVal = pr.default || pr.options[0].v;
              if (!pr.teethFrom && ov && spec && spec[pr.key] && (pr.key in ov)) {
                const chk = cleanOvVal(spec[pr.key], ov[pr.key]);
                if (chk.ok) defVal = chk.v;
              }
              m[t] = defVal;
            } else {
              m[t] = cardDefaults(pr, st.scn, !!st._noTplOv);
            }
          }
          if (pr.type === 'teethCards') normCard(pr, m[t], canalsOf(st, t));
        });
        return;
      }
      if (pr.auto && !st.touched[pr.key]) st.params[pr.key] = pr.auto(st.teeth, st.params);
    });
  }
  // блок плана лечения (plan-exec.js prepBlock) → состояние сценария; trim — оставить только зубы позиций подготовки
  // (остальные зубы блока убираются и из наборов зубов отдельных услуг: формирователи, удаление, НКР…)
  function blockState(B, teeth) {
    const st = stateFrom(clone(B.json)), sc = scnById(st.scn);
    if (B.trim && sc) {
      const T0 = (st.teeth || []).map(String), keep = T0.filter((t) => teeth.includes(t));
      if (keep.length && keep.length < T0.length) {
        const gone = T0.filter((t) => !keep.includes(t));
        st.teeth = keep;
        sc.params.forEach((pr) => { if (pr.type === 'toothSet' && Array.isArray(st.params[pr.key])) st.params[pr.key] = st.params[pr.key].filter((t) => !gone.includes(String(t))); });
        autoParams(st);
      }
    }
    return st;
  }
  const ANEST_KEYS = ['infil', 'cond'];
  // открытый визит: состояние вкладки «Услуги» не переходит в другой визит (зубы, ручные правки, «добавлено»)
  function visitIdNow() { try { const vf = visitForm(), f = vf && (vf.getForm ? vf.getForm() : vf.form); return f && f.id != null ? String(f.id) : null; } catch (e) { return null; } }
  // Параметры для расчёта: скрытые (show = false) поля карточек считаются выключенными
  const OFF = { toggle: false, opt: null, seg: null, split: null, count: 0, fillings: [] };
  // Поля раскрывающегося блока (grp): выключен блок или само поле скрыто — в расчёт не идут
  const OFFP = { toggle: false, opt: null, seg: null, counter: 0, toothSet: [], stock: {}, perTooth: {} };
  function effParams() {
    const sc = scnById(SS.scn), out = Object.assign({}, SS.params);
    sc.params.forEach((pr) => {
      if (!pr.grp || !(pr.type in OFFP)) return;
      if (!SS.params[pr.grp] || (pr.show && !pr.show(SS.params))) out[pr.key] = clone(OFFP[pr.type]);
    });
    sc.params.forEach((pr) => {
      if (pr.type !== 'teethCards') return;
      const m = {}; Object.keys(SS.params[pr.key] || {}).forEach((t) => {
        const c = SS.params[pr.key][t], e = Object.assign({}, c);
        pr.fields.forEach((f) => { if (f.show && !f.show(c) && f.type in OFF) e[f.key] = OFF[f.type]; });
        m[t] = e;
      });
      out[pr.key] = m;
    });
    return out;
  }
  function lines() {
    const sc = scnById(SS.scn); if (!sc) return [];
    const L = sc.build(effParams(), SS.teeth.slice().sort());
    const vf = CTX.plan ? null : visitForm(), items = CTX.plan ? CTX.stageItems : vf ? visitItems(vf) : [];
    L.forEach((l) => {
      const s = SVC[l.id] || {};
      if (l.skipIfCode && items.some((it) => normCode(it.name).startsWith(l.skipIfCode))) l.skip = CTX.plan ? 'уже в этапе' : 'уже в визите';
      else if (items.some((it) => +it.serviceID === l.id && (it.teeth || []).map(String).sort().join() === (l.teeth || []).map(String).sort().join())) l.dup = true;
      l.code = s.code; l.name = s.name;
    });
    return L;
  }

  /* ---------------- рендер ---------------- */
  const CSS = `
  .ph{background:#fff;border:1.5px solid #c7d2fe;border-radius:14px;margin:0 0 12px;overflow:hidden}
  .ph-r{padding:8px 11px} .ph-r+.ph-r{border-top:1px solid #e0e7ff}
  .ph-h{display:flex;align-items:center;gap:7px;font-size:12.5px;color:#334155;min-width:0} .ph-h .sp{flex:1}
  .ph-h b{color:#1e1b4b;white-space:nowrap} .ph-i{font-size:15px;flex:none}
  .ph-t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#3730a3;font-weight:600}
  .ph-n{font-size:11.5px;font-weight:800;color:#4338ca;background:#eef2ff;border-radius:10px;padding:1px 7px;white-space:nowrap}
  .ph-bar{width:56px;height:6px;border-radius:6px;background:#e2e8f0;overflow:hidden;flex:none} .ph-bar i{display:block;height:100%;background:#22c55e}
  .ph-r .px-sb2{padding:5px 10px;font-size:12px} .ph-r .pp-chips{margin-top:6px}
  .ph-w{background:#fffbeb;font-size:12.5px;color:#92400e;font-weight:600}
  .uf-l{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
  .uf{display:inline-flex;align-items:stretch;border:1px solid #fca5a5;background:#fff;border-radius:10px;overflow:hidden;font-size:12px}
  .uf.on{border-color:#dc2626;box-shadow:0 0 0 2px rgba(220,38,38,.15)}
  .uf-t{display:flex;flex-direction:column;padding:4px 8px;line-height:1.2} .uf-t b{color:#991b1b;font-size:12.5px} .uf-t i{font-style:normal;color:#64748b;font-size:10.5px}
  .uf button{border:0;border-left:1px solid #fee2e2;background:#fff;color:#b91c1c;font-weight:700;font-size:11.5px;padding:0 8px;cursor:pointer}
  .uf button:hover{background:#fef2f2} .uf .uf-x{color:#94a3b8;font-size:14px;padding:0 9px} .uf .uf-x:hover{color:#b91c1c}
  .uf.off{border-color:#e2e8f0;opacity:.75} .uf.off .uf-t b{color:#64748b} .uf.off button{color:#4f46e5;border-left-color:#e2e8f0}
  .vtabs{display:flex;gap:4px;background:#e2e8f0;padding:3px;border-radius:12px;margin-bottom:12px}
  .vtabs button{flex:1;border:0;background:transparent;border-radius:9px;padding:8px;font-weight:700;font-size:13px;color:#475569;cursor:pointer}
  .vtabs button.on{background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.12)}
  .cnt{display:inline-flex;align-items:center;gap:6px} .cnt button{width:30px;height:30px;border-radius:9px;border:1px solid #cbd5e1;background:#fff;font-size:16px;font-weight:700;color:#334155;cursor:pointer}
  .cnt button:hover{border-color:#818cf8;color:#4338ca} .cnt b{min-width:22px;text-align:center;font-size:15px} .cnt span{font-size:12px;color:#64748b}
  .ptm{display:flex;align-items:center;gap:8px;margin:5px 0} .ptm .tchip{min-width:40px;text-align:center}
  .optc{display:flex;align-items:center;gap:8px;flex-wrap:wrap} .optc .badge,.wrow .badge{margin-top:4px}
  .tcard{margin:10px 0 4px;padding:10px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc}
  .tcard .tch{display:flex;align-items:center;gap:8px;margin-bottom:4px} .tcard .tch .tchip{font-size:13.5px}
  .tcard .row{grid-template-columns:132px 1fr;margin:6px 0}
  .frow{margin:8px 0} .flbl{font-size:12px;color:#475569;font-weight:600;margin-bottom:4px}
  .fcl{display:flex;align-items:center;gap:8px;flex-wrap:wrap} .fcl>span{font-size:11.5px;color:#64748b;font-weight:600}
  .fcl .seg button{min-width:34px}
  .fill{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:8px;margin:4px 0}
  .fill.need{border-color:#fca5a5;background:#fff7f7}
  .fill .fh2{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:700;color:#475569;margin-bottom:5px}
  .fill .fh2 .sp{flex:1} .fill .seg{margin-bottom:5px} .fill .seg:last-child{margin-bottom:0}
  .fill .xdel{border:0;background:#f1f5f9;color:#64748b;border-radius:7px;width:22px;height:22px;cursor:pointer;font-size:13px}
  .fill .xdel:hover{background:#fee2e2;color:#b91c1c}
  .cart{font-size:12.5px} .cl{display:grid;grid-template-columns:1fr auto auto;gap:8px;align-items:center;padding:7px 2px;border-bottom:1px dashed #e2e8f0}
  .cl:last-child{border:0} .cl .cd{font-family:ui-monospace,Consolas,monospace;color:#475569;font-size:11.5px} .cl .q{font-weight:700;white-space:nowrap} .cl .pr{white-space:nowrap;color:#334155;text-align:right;min-width:70px}
  .cl.skip{opacity:.5} .tot{display:flex;justify-content:space-between;font-weight:800;padding:8px 2px 0;font-size:13.5px}
  .done{background:#f0fdf4;border-color:#bbf7d0}
  .cats{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:#e0e7ff;padding:4px;border-radius:13px}
  .cat{display:flex;align-items:center;gap:7px;border:0;background:transparent;border-radius:10px;padding:8px 10px;cursor:pointer;color:#3730a3;text-align:left;font-weight:700}
  .cat:hover{background:rgba(255,255,255,.65)} .cat .cv{color:#6366f1;font-size:11px}
  .cat.has{background:rgba(255,255,255,.55)}
  .cat.open{background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff;box-shadow:0 3px 10px rgba(79,70,229,.3)} .cat.open .cv{color:#e0e7ff}
  .catl{margin-top:10px}
  .csub{margin:10px 0 4px;font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:#6366f1;font-weight:800}
  .catl .csub:first-child{margin-top:2px}
  .wrow{margin:6px 0}
  .canals{margin:-2px 0 10px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc}
  .canr{display:flex;align-items:center;gap:10px;margin:4px 0} .canr .tchip{min-width:40px;text-align:center}
  .mix{margin-top:5px;display:flex;flex-direction:column;gap:3px} .mixr{display:flex;align-items:center;justify-content:space-between;gap:8px} .mixr>span{font-size:12px;color:#475569}
  .muted{color:#64748b;font-size:12px}
  .grp{margin:8px 0;border:1px solid #e2e8f0;border-radius:12px;background:#fff}
  .grp.on{border-color:#c7d2fe;background:#fafbff}
  .gh{display:flex;align-items:center;gap:8px;padding:8px 10px}
  .gh .gt{flex:1;font-size:13px;font-weight:700;color:#334155} .gh .gn{font-size:11.5px;color:#4f46e5;font-weight:700}
  .gb{padding:2px 10px 6px;border-top:1px dashed #e2e8f0}
  .gb .row{grid-template-columns:1fr auto;margin:5px 0}
  .gsub{margin:-2px 0 8px 8px;padding-left:10px;border-left:2px solid #e0e7ff}
  .gsub .row{margin:4px 0} .gsub .formula.mini{margin:4px 0 2px}
  .stock{display:flex;flex-direction:column;gap:6px;margin:4px 0 6px}
  .stkr{display:grid;grid-template-columns:112px 1fr;gap:6px;align-items:center}
  .stkl{font-size:12px;color:#475569;font-weight:600}
  .stkc{display:flex;flex-wrap:wrap;gap:5px}
  .stk{display:inline-flex;align-items:stretch;border:1.5px solid #e2e8f0;border-radius:9px;background:#fff;overflow:hidden}
  .stk button{border:0;background:transparent;padding:5px 9px;font-size:12.5px;font-weight:600;color:#334155;cursor:pointer}
  .stk button:hover{background:#eef2ff;color:#4338ca}
  .stk.on{border-color:#818cf8;background:#eef2ff} .stk.on button{color:#3730a3} .stk b{font-weight:800}
  .stk .m{border-left:1px solid #c7d2fe;padding:5px 8px;color:#64748b}
  .stkt{font-size:12px;font-weight:700;color:#4338ca}
  .tsr{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0} .tsr .flbl{margin:0}
  .fdiff{margin-top:6px;font-size:12.5px} .fdr{display:flex;align-items:flex-start;gap:8px;padding:4px 0;border-bottom:1px dashed #e2e8f0} .fdr:last-child{border:0}
  .fdr .tchip{min-width:40px;text-align:center} .fdr>span:last-child{display:flex;flex-wrap:wrap;gap:4px 10px;padding-top:2px}
  .fon{color:#15803d;font-weight:600} .foff{color:#b91c1c}
  .vd-h{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;color:#334155}
  .vd-r{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px} .vd-r input{width:76px;padding:6px 8px} .vd-r input[data-vds]{width:120px}
  .vd-r span{font-size:12.5px;color:#475569} .vd-r .vd-or{margin:0 4px;color:#94a3b8} .vd-sp{flex:1}
  .vd-b{border:1px solid #c7d2fe;background:#eef2ff;color:#3730a3;border-radius:9px;padding:6px 11px;font-size:12.5px;font-weight:700;cursor:pointer} .vd-b:disabled{opacity:.45;cursor:default}
  .tpldef-wrap{margin-top:10px;padding-top:9px;border-top:1px dashed #e2e8f0}
  .tpldef-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .tpldef-grp{display:inline-flex;align-items:stretch;border-radius:9px;border:1px solid #cbd5e1;background:#fff;overflow:hidden}
  .tpldef-grp.on{border-color:#6366f1;background:#eef2ff}
  .tpldef-btn{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;color:#334155;padding:5px 10px;font-size:11.5px;font-weight:700;cursor:pointer}
  .tpldef-btn:hover:not(:disabled){background:#f1f5f9;color:#0f172a}
  .tpldef-grp.on .tpldef-btn{color:#3730a3}
  .tpldef-grp.on .tpldef-btn:hover:not(:disabled){background:#e0e7ff}
  .tpldef-btn:disabled{opacity:.5;cursor:default}
  .tpldef-dot{width:7px;height:7px;border-radius:50%;background:#10b981;box-shadow:0 0 0 2px rgba(16,185,129,.25);flex:none}
  .tpldef-arr{border:0;border-left:1px solid #c7d2fe;background:transparent;color:#3730a3;padding:5px 8px;font-size:11px;font-weight:800;cursor:pointer}
  .tpldef-arr:hover{background:#e0e7ff}
  .tpldef-tag{font-size:11px;color:#047857;font-weight:600}
  .tpldef-menu{margin-top:6px;display:inline-flex;flex-direction:column;border:1px solid #e2e8f0;border-radius:9px;background:#fff;box-shadow:0 4px 12px rgba(15,23,42,.08);overflow:hidden}
  .tpldef-menu button{border:0;background:#fff;color:#b91c1c;padding:7px 12px;font-size:12px;font-weight:700;text-align:left;cursor:pointer}
  .tpldef-menu button:hover{background:#fef2f2}
  .tpldef-pop{margin-top:7px;padding:9px 10px;border:1px solid #c7d2fe;border-radius:10px;background:#f8fafc;font-size:12px;color:#334155}
  .tpldef-pop.warn{border-color:#fecaca;background:#fef2f2;color:#7f1d1d}
  .tpldef-pop ul{margin:5px 0 8px 16px;padding:0}
  .tpldef-pop li{margin:2px 0}
  .tpldef-acts{display:flex;align-items:center;gap:6px;justify-content:flex-end;margin-top:6px}
  .tpldef-acts button{border-radius:8px;padding:5px 10px;font-size:11.5px;font-weight:700;cursor:pointer;border:1px solid #cbd5e1;background:#fff;color:#334155}
  .tpldef-acts .ok{border-color:#4f46e5;background:#4f46e5;color:#fff}
  .tpldef-acts .ok:hover{background:#4338ca}
  .tpldef-acts .danger{border-color:#dc2626;background:#dc2626;color:#fff}
  .tpldef-acts .danger:hover{background:#b91c1c}
  ` + Object.values(D.TYPES || {}).map((t) => t.css || '').join('');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const badge = (lvl, t) => '<span class="badge ' + lvl + '"><span class="dot"></span>' + esc(t) + '</span>';
  const rub = (n) => (Math.round(n * 100) / 100).toLocaleString('ru-RU') + ' ₽';
  const segH = (attr, opts, cur) => '<div class="seg">' + opts.map((o) => '<button ' + attr + ' data-v="' + esc(o.v) + '" class="' + (o.v === cur ? 'on' : '') + '">' + esc(o.l) + '</button>').join('') + '</div>';
  // выключатель + выбор варианта (значение null — выключено)
  const optH = (attrT, attrV, opts, cur) => '<div class="optc"><button class="tg ' + (cur ? 'on' : '') + '" ' + attrT + '></button>' + (cur ? segH(attrV, opts, cur) : '') + '</div>';

  const fDiffH = (T) => T.map((x) => '<div class="fdr"><span class="tchip">' + esc(x.t) + '</span><span>' +
    x.on.map((n) => '<span class="fon">+ ' + esc(n) + '</span>').concat(x.off.map((n) => '<span class="foff">− ' + esc(n) + '</span>')).join(' ') + '</span></div>').join('');
  function renderFillings(pk, f, t, list) {
    return list.map((x, i) => {
      const cls = f.classes[x.mat], need = cls && !x.cls;
      const id = pk + '|' + t + '|' + i;
      return '<div class="fill' + (need ? ' need' : '') + '">' +
        (list.length > 1 ? '<div class="fh2">Пломба ' + (i + 1) + '<span class="sp"></span><button class="xdel" data-fdel="' + id + '" title="Убрать">×</button></div>' : '') +
        segH('data-fmat="' + id + '"', f.materials, x.mat) +
        (cls ? '<div class="fcl"><span>Класс</span>' + segH('data-fcls="' + id + '"', cls.map((c) => ({ v: c, l: c })), x.cls) + (need ? badge('bad', 'выберите класс') : '') + '</div>' : '') +
        '</div>';
    }).join('') + (list.length < (f.max || 3) ? '<button class="link" data-fadd="' + pk + '|' + t + '">＋ Вторая пломба на этом зубе</button>' : '');
  }
  const cntH = (attr, v, unit) => '<div class="cnt"><button ' + attr + ' data-d="-1">−</button><b>' + (+v || 0) + '</b><button ' + attr + ' data-d="1">+</button><span>' + esc(unit || '') + '</span></div>';
  // каналы по видам: «все — один вид» или «разные» со счётчиками
  function renderSplit(f, a, s, N) {
    s = s || { mode: null, n: {} };
    const opts = f.options.map((o) => ({ v: o.v, l: (N > 1 && o.s) || o.l })).concat(N > 1 ? [{ v: 'mix', l: 'Разные' }] : []);
    let h = segH('data-csplit="' + a + '"', opts, s.mode);
    if (f.partial && s.mode && s.mode !== 'mix') h += cntH('data-csingle="' + a + '"', s.qty == null ? N : s.qty, 'кан.');
    if (!s.mode) h += badge('bad', 'выберите');
    if (s.mode === 'mix') {
      const sum = f.options.reduce((x, o) => x + (+s.n[o.v] || 0), 0);
      h += '<div class="mix">' + f.options.map((o) => '<div class="mixr"><span>' + esc(o.l) + '</span>' + cntH('data-cspc="' + a + '|' + o.v + '"', s.n[o.v], 'кан.') + '</div>').join('') +
        ((f.partial ? sum > N : sum !== N) ? badge('bad', 'отмечено ' + sum + ' из ' + N + ' кан.') : '') + '</div>';
    }
    return h;
  }
  function renderCards(pr, API) {
    if (!SS.teeth.length) return '<div class="row"><label>' + esc(pr.label) + '</label><div>' + badge('warn', 'отметьте зубы') + '</div></div>';
    const store = SS.params[pr.key] || {}, hasCanals = !!canalsKey(scnById(SS.scn));
    return SS.teeth.slice().sort().map((t) => {
      const c = store[t] || {}, N = canalsOf(SS, t);
      const vis = (f) => !f.show || f.show(c);
      const row = (f) => {
        if (!vis(f)) return '';
        const a = pr.key + '|' + t + '|' + f.key;
        if (f.type === 'heading') return '<div class="csub">' + esc(f.label) + '</div>';
        if (f.type === 'fillings') return '<div class="frow"><div class="flbl">' + esc(f.label) + '</div>' + renderFillings(pr.key, f, t, c[f.key] || []) + '</div>';
        let ctl = '';
        if (f.type === 'toggle') ctl = '<div class="optc"><button class="tg ' + (c[f.key] ? 'on' : '') + '" data-ctg="' + a + '"></button>' + (f.perCanal && c[f.key] ? '<span class="muted">× ' + N + ' кан.</span>' : '') + '</div>';
        else if (f.type === 'opt') ctl = optH('data-copt="' + a + '"', 'data-coptv="' + a + '"', f.options, c[f.key]);
        else if (f.type === 'seg') ctl = segH('data-cseg="' + a + '"', f.options, c[f.key]);
        else if (f.type === 'split') ctl = renderSplit(f, a, c[f.key], N);
        else if (f.type === 'count') ctl = cntH('data-ccount="' + a + '"', c[f.key], 'из ' + N + ' кан.');
        if (f.wide || !f.label) return '<div class="wrow">' + (f.label ? '<div class="flbl">' + esc(f.label) + '</div>' : '') + ctl + '</div>';
        return '<div class="row"><label>' + esc(f.label) + '</label><div>' + ctl + '</div></div>';
      };
      const main = pr.fields.filter((f) => !f.adv), adv = pr.fields.filter((f) => f.adv);
      const advOn = adv.filter((f) => c[f.key]).length, open = SS.more[t] || advOn > 0;
      return '<div class="tcard"><div class="tch"><span class="tchip">Зуб ' + API.fmtTooth(t) + '</span>' + (hasCanals ? '<span class="muted">' + N + ' ' + plural(N, 'канал', 'канала', 'каналов') + '</span>' : '') + '</div>' + main.map(row).join('') +
        (adv.length ? (open ? '<div class="csub">Ещё</div>' + adv.map(row).join('') : '') + (advOn ? '' : '<button class="morebtn" data-cmore="' + t + '">' + (open ? '▴ Скрыть' : '▾ Ещё (' + adv.length + ')') + '</button>') : '') + '</div>';
    }).join('');
  }
  const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };
  // счётчик каналов у каждого зуба — сразу под формулой
  function renderCanals(pr, API) {
    if (!SS.teeth.length) return '';
    const m = SS.params[pr.key] || {};
    return '<div class="canals"><div class="flbl">Каналов в зубе</div>' + SS.teeth.slice().sort().map((t) =>
      '<div class="canr"><span class="tchip">' + API.fmtTooth(t) + '</span>' + cntH('data-canal="' + pr.key + '|' + t + '"', m[t], '') +
      (SS.ctouched[t] ? '' : '<span class="auto">● по зубу</span>') + '</div>').join('') + '</div>';
  }

  // мини-формула для выбора зубов отдельной услуги (attr — data-атрибут кнопок)
  function teethGrid(API, sel, attr, title, need, hl, extra) {
    const M = API.marks(), H = (hl || []).map(String);
    const lbl = (t) => (!M ? { txt: t, cls: '' } : M.missing.includes(t) ? { txt: '0', cls: ' miss' } : M.implant.includes(t) ? { txt: 'И', cls: ' impl' } : { txt: t, cls: '' });
    const btn = (t) => { t = String(t); const L = lbl(t); return '<button class="tb' + L.cls + (sel.includes(t) ? ' on' : H.includes(t) ? ' dv' : '') + '" ' + attr + ' data-t="' + t + '" title="' + t + '">' + L.txt + '</button>'; };
    const r = (a, z) => Array.from({ length: z }, (_, i) => a + i), half = (arr) => '<div class="half">' + arr.map(btn).join('') + '</div>';
    const row = (L, R) => '<div class="jaw">' + half(L) + '<div class="mid"></div>' + half(R) + '</div>';
    return '<div class="formula mini"><div class="fh"><span class="fl">' + esc(title) + '</span><span class="fs">' + esc(sel.slice().sort().map(API.fmtTooth).join(', ')) + '</span>' + (!sel.length && need ? badge('bad', 'выберите зубы') : '') + (extra || '') + '</div>' +
      row(r(11, 8).reverse(), r(21, 8)) + '<div class="occl"></div>' + row(r(41, 8).reverse(), r(31, 8)) + '</div>';
  }
  // мини-формула отдельной услуги. compact: выбранные зубы свёрнуты в строку «… Изменить»; пусто — формула открыта
  function renderToothSet(pr, API) {
    const p = SS.params, sel = (p[pr.key] || []).map(String).sort(), hl = pr.hl ? pr.hl(p, SS.teeth) : [];
    let at = pr.auto && !SS.touched[pr.key] ? (typeof pr.autoText === 'function' ? pr.autoText(p, SS.teeth) : pr.autoText) : '';
    if (at && !sel.length) at = '';
    const autoH = at ? '<span class="auto">● ' + esc(at) + '</span>' : '';
    const hlH = pr.hlText && hl.length ? '<div class="hint" style="margin:-2px 4px 6px">пунктир — ' + esc(pr.hlText) + '</div>' : '';
    if (pr.compact) {
      const open = SS.tsOpen[pr.key] || !sel.length;
      if (!open) return '<div class="tsr"><span class="flbl">' + esc(pr.label) + '</span><span class="fs">' + esc(sel.map(API.fmtTooth).join(', ')) + '</span>' + autoH + '<button class="link" data-stso="' + pr.key + '">Изменить</button></div>';
      return teethGrid(API, sel, 'data-sts="' + pr.key + '"', pr.label, true, hl, (autoH ? ' ' + autoH : '') + (sel.length ? '<button class="link" data-stso="' + pr.key + '">Готово</button>' : '')) + hlH;
    }
    return teethGrid(API, sel, 'data-sts="' + pr.key + '"', pr.label, true, hl) + hlH + (at ? '<div class="hint" style="margin:-4px 4px 8px">● ' + esc(at) + '</div>' : '');
  }
  // плашки-счётчики: клик по плашке +1, «−» убирает одну; total — итог по vol (кость, см³)
  function renderStock(pr) {
    const v = SS.params[pr.key] || {}; let total = 0, any = false;
    const rows = pr.rows.map((r) => '<div class="stkr"><span class="stkl">' + esc(r.l) + '</span><div class="stkc">' + r.items.map((it) => {
      const n = +v[it.id] || 0, a = pr.key + '|' + it.id; total += n * (it.vol || 0); if (n) any = true;
      return '<span class="stk' + (n ? ' on' : '') + '"><button data-sstk="' + a + '">' + esc(it.l) + (n ? ' <b>×' + n + '</b>' : '') + '</button>' + (n ? '<button class="m" data-sstkm="' + a + '" title="Убрать одну">−</button>' : '') + '</span>';
    }).join('') + '</div></div>').join('');
    return '<div class="stock">' + rows + (pr.total && total ? '<div class="stkt">Итого: ' + String(+total.toFixed(1)).replace('.', ',') + ' ' + esc(pr.unit || '') + '</div>' : '') +
      (!any && !pr.optional ? '<div>' + badge('bad', pr.needText || 'выберите') + '</div>' : '') + '</div>';
  }
  // раскрывающийся блок: выключатель в заголовке, внутри — поля с grp === key
  function renderGroup(pr, all, API) {
    const on = !!SS.params[pr.key], kids = all.filter((x) => x.grp === pr.key);
    const n = kids.filter((k) => k.type === 'toggle' && SS.params[k.key]).length;
    const sum = pr.summary ? pr.summary(SS.params) : n ? n + ' ' + plural(n, 'позиция', 'позиции', 'позиций') : '';
    return '<div class="grp' + (on ? ' on' : '') + '"><div class="gh"><span class="gt">' + esc(pr.label) + '</span>' + (on && sum ? '<span class="gn">' + esc(sum) + '</span>' : '') +
      '<button class="tg ' + (on ? 'on' : '') + '" data-stg="' + pr.key + '"></button></div>' + (on ? '<div class="gb">' + kids.map((k) => renderP(k, API)).join('') + '</div>' : '') + '</div>';
  }
  function renderP(pr, API) { const h = renderParam(pr, API); return pr.sub && h ? '<div class="gsub">' + h + '</div>' : h; }
  const renderList = (params, API) => params.filter((pr) => !pr.grp).map((pr) => (pr.type === 'group' ? renderGroup(pr, params, API) : renderP(pr, API))).join('');
  function renderParam(pr, API) {
    const p = SS.params, v = p[pr.key];
    if (pr.show && !pr.show(p)) return '';
    const TY = (D.TYPES || {})[pr.type];
    if (TY && TY.render) return TY.render(pr, p, { API, esc, badge });
    if (pr.type === 'teethPick') return renderTeeth(API, pr.label);
    if (pr.type === 'toothSet') return renderToothSet(pr, API);
    if (pr.type === 'stock') return renderStock(pr);
    if (pr.type === 'teethCards') return renderCards(pr, API);
    if (pr.type === 'canals') return renderCanals(pr, API);
    const auto = pr.auto && !SS.touched[pr.key] && SS.teeth.length ? '<br><span class="auto">● по зубам</span>' : '';
    let ctl = '';
    if (pr.type === 'seg') ctl = segH('data-sseg="' + pr.key + '"', pr.options, v);
    if (pr.type === 'seg' && pr.wide) return '<div class="wrow"><div class="flbl">' + esc(pr.label) + '</div>' + ctl + '</div>';
    else if (pr.type === 'toggle') ctl = '<button class="tg ' + (v ? 'on' : '') + '" data-stg="' + pr.key + '"></button>';
    else if (pr.type === 'opt') ctl = optH('data-sopt="' + pr.key + '"', 'data-soptv="' + pr.key + '"', pr.options, v);
    // «укажите» — слева от счётчика: когда надпись пропадает, кнопки не сдвигаются (счётчик прижат вправо)
    else if (pr.type === 'counter') ctl = '<div class="cnt">' + (v == null && pr.need ? badge('bad', 'укажите') : '') + '<button data-scnt="' + pr.key + '" data-d="-1">−</button><b>' + (v == null ? '—' : +v || 0) + '</b><button data-scnt="' + pr.key + '" data-d="1">+</button><span>' + esc(pr.unit || '') + '</span></div>';
    else if (pr.type === 'perTooth') {
      const tt = (pr.teethFrom ? (p[pr.teethFrom] || []) : SS.teeth).map(String);
      if (!tt.length) return pr.teethFrom ? '' : '<div class="row"><label>' + esc(pr.label) + '</label><div>' + badge('warn', 'отметьте зубы') + '</div></div>';
      ctl = tt.slice().sort().map((t) => '<div class="ptm">' + (tt.length > 1 || pr.teethFrom ? '<span class="tchip">' + API.fmtTooth(t) + '</span>' : '') + '<div class="seg">' + pr.options.map((o) => '<button data-spt="' + pr.key + '" data-t="' + t + '" data-v="' + esc(o.v) + '" class="' + ((v || {})[t] === o.v ? 'on' : '') + '">' + esc(o.l) + '</button>').join('') + '</div></div>').join('');
    }
    if (pr.type === 'perTooth' && pr.wide) return '<div class="wrow"><div class="flbl">' + esc(pr.label) + '</div>' + ctl + '</div>';
    return '<div class="row"><label>' + esc(pr.label) + auto + '</label><div>' + ctl + '</div></div>';
  }

  // активные состояния по зубам (живая формула, иначе формула страницы): { '36': ['crown:dentin_caries', …] }
  function fStates(API) {
    const j = baseJson(API);
    const out = {}, T = (j && j.permanentTeeth) || {};
    Object.keys(T).forEach((t) => { const L = (T[t] || {}).locations || {};
      Object.keys(L).forEach((l) => Object.keys((L[l] || {}).states || {}).forEach((k) => { if ((L[l].states[k] || {}).isActive) (out[t] = out[t] || []).push(l + ':' + k); })); });
    return out;
  }
  // то же, но null, если формулы нет совсем (для ортопедии: «нет формулы» ≠ «все зубы здоровы»)
  // формула для подсказок: в плане — виртуальная, иначе живая из SQNS или формула страницы
  function baseJson(API) {
    if (CTX.plan) return CTX.formula || null;
    const comp = fComp(), pg = API && API.page && API.page();
    return (comp && fJson(comp)) || (pg && pg.formula) || null;
  }
  function fInfo(API) {
    const j = baseJson(API);
    return j && j.permanentTeeth && Object.keys(j.permanentTeeth).length ? fStates(API) : null;
  }
  // подсказка сценария: зубы, подходящие по формуле, — пунктиром (только подсветка)
  function hintTeeth(API) {
    const sc = scnById(SS.scn); if (!sc || !sc.hint) return [];
    try { const st = fStates(API); return Object.keys(st).filter((t) => sc.hint.test(st[t])); } catch (e) { return []; }
  }
  function renderTeeth(API, title) {
    const M = API.marks(), sc = scnById(SS.scn), H = hintTeeth(API);
    const lbl = (t) => (!M ? { txt: t, cls: '' } : M.missing.includes(t) ? { txt: '0', cls: ' miss' } : M.implant.includes(t) ? { txt: 'И', cls: ' impl' } : { txt: t, cls: '' });
    const btn = (t) => { t = String(t); const L = lbl(t); return '<button class="tb' + L.cls + (SS.teeth.includes(t) ? ' on' : H.includes(t) ? ' dv' : '') + '" data-stooth="' + t + '" title="' + t + '">' + L.txt + '</button>'; };
    const r = (a, z) => Array.from({ length: z }, (_, i) => a + i), half = (arr) => '<div class="half">' + arr.map(btn).join('') + '</div>';
    const row = (L, R) => '<div class="jaw">' + half(L) + '<div class="mid"></div>' + half(R) + '</div>';
    const sel = SS.teeth.slice().sort().map(API.fmtTooth).join(', ');
    const hintH = H.length && sc && sc.hint ? '<div class="ff"><span class="hint">пунктир — ' + esc(sc.hint.text) + '</span></div>' : '';
    return '<div class="formula"><div class="fh"><span class="fl">' + esc(title || 'Зубы') + '</span><span class="fs">' + esc(sel) + '</span>' + (SS.teeth.length ? '<button class="link" data-sclear="1">Сбросить</button>' : badge('bad', 'выберите зубы')) + '</div>' +
      row(r(11, 8).reverse(), r(21, 8)) + '<div class="occl"></div>' + row(r(41, 8).reverse(), r(31, 8)) +
      (M && (M.missing.length || M.implant.length) ? '<div class="ff"><span class="hint">формула пациента: 0 — нет зуба, И — имплантат</span></div>' : '') + hintH + '</div>';
  }

  /* ---------------- шапка пациента: план · подготовка · не закончено ---------------- */
  // Один блок вверху «Услуг»; строки — только если есть содержимое. Кнопка-чип — один путь: сценарий с зубом (и каналами).
  let UF_SHOW = false;
  function headH(API, LK) {
    const P = PREP(), rows = [];
    // 1. план лечения
    if (PX() && !LK) { let r = ''; try { r = PX().stripRow ? PX().stripRow() : ''; } catch (e) { r = ''; } if (r) rows.push(r); }
    // 2. подготовка
    let W = null; try { W = prepOk() && P.where ? P.where() : null; } catch (e) { W = null; }
    if (W) {
      const PSEL = SS && !SS.done && Array.isArray(SS._prep) ? SS._prep : [];
      let chips = '', pr = null; try { chips = P.strip(catOk, true, PSEL); pr = P.progress ? P.progress() : null; } catch (e) { /* */ }
      rows.push('<div class="ph-r"><div class="ph-h"><span class="ph-i">🗂</span><b>Подготовка</b>' + (pr && pr.total ? '<span class="ph-n">' + pr.done + ' из ' + pr.total + '</span><span class="ph-bar"><i style="width:' + Math.round(100 * pr.done / pr.total) + '%"></i></span>' : '') +
        '<span class="sp"></span><button class="link" data-prepopen="1">Открыть</button></div>' + chips + '</div>');
    }
    // 3. не закончено (по услугам прошлых визитов)
    const U = P && P.unfinished ? P.unfinished(API) : { open: [], hidden: [] }, th = catOk('ther');
    if (U.open.length || U.hidden.length) {
      const nm = (u) => (u.k === 'endo' ? 'Эндо ' + API.fmtTooth(u.t) + ' · в процессе' : 'Реставрация ' + API.fmtTooth(u.t));
      const sub = (u) => (u.k === 'endo' ? (u.ca ? 'кальций в каналах' : 'каналы не запломбированы') + ' с ' + u.d + (u.can ? ' · ' + u.can + ' кан.' : '') + (u.prep ? ' · в подготовке' : '') : 'без постоянной пломбы с ' + u.d);
      // смена кальция — только если каналы временно запломбированы кальцием; после пломбирования каналов — только постоянная пломба
      const acts = (u) => !th ? '' : u.k === 'endo' ? (u.ca ? '<button data-ufgo="' + u.id + '|recalc">Смена кальция</button>' : '') + '<button data-ufgo="' + u.id + '|obturation">Пломбирование каналов</button>' : '<button data-ufgo="' + u.id + '|caries">Постоянная пломба</button>';
      const chip = (u) => '<span class="uf' + (SS && SS._uf === u.id && !SS.done ? ' on' : '') + '"><span class="uf-t"><b>' + esc(nm(u)) + '</b><i>' + esc(sub(u)) + '</i></span>' + acts(u) + '<button class="uf-x" data-ufx="' + u.id + '" title="Лечение не продолжаем — убрать из списка (для всех врачей)">×</button></span>';
      rows.push('<div class="ph-r"><div class="ph-h"><span class="ph-i">⏳</span><b>Не закончено</b>' + (U.open.length ? '<span class="ph-n">' + U.open.length + '</span>' : '') + '<span class="sp"></span>' +
        (U.hidden.length ? '<button class="link" data-ufshow="1">' + (UF_SHOW ? 'скрыть убранные' : 'убрано: ' + U.hidden.length) + '</button>' : '') + '</div>' +
        (U.open.length ? '<div class="uf-l">' + U.open.map(chip).join('') + '</div>' : '') +
        (UF_SHOW && U.hidden.length ? '<div class="uf-l uf-h">' + U.hidden.map((u) => '<span class="uf off"><span class="uf-t"><b>' + esc(nm(u)) + '</b><i>' + esc(sub(u)) + '</i></span><button data-ufr="' + u.id + '">вернуть</button></span>').join('') + '</div>' : '') + '</div>');
    }
    // память скрипта ещё не в служебном плане
    const np = P && P.memPending ? P.memPending() : 0;
    if (np) rows.push('<div class="ph-r ph-w">⚠ Отметок не записано в служебный план: ' + np + ' <button class="link" data-memflush="1">Записать</button><span class="hint" style="display:block;margin:2px 0 0">Сразу записать не получилось; скрипт повторяет сам раз в 30 с.</span></div>');
    if (P && P.memAutoFlush) P.memAutoFlush(() => API.rerender());
    return rows.length ? '<div class="ph">' + rows.join('') + '</div>' : '';
  }
  // «Без постоянной пломбы» в карточках зубов текущего сценария
  function noPermTeeth() {
    const sc = scnById(SS.scn), pr = sc && sc.params.find((x) => x.type === 'teethCards'); if (!pr) return [];
    const E = effParams()[pr.key] || {}; return Object.keys(E).filter((t) => E[t] && E[t].noperm).sort();
  }
  function memOps(API, ops, okMsg) {
    const P = PREP(); if (!P || !P.memSet) return;
    API.rerender();
    P.memSet(ops, true).then((r) => { if (r.ok) { if (okMsg) API.toast(okMsg, 'ok'); } else API.toast('Служебный план: ' + (r.error || 'не записано') + ' — скрипт повторит сам', 'warn'); API.rerender(); });
  }

  // После добавления показываем сам визит, а не заново построенную корзину сценария.
  // Все денежные итоги — из формы SQNS; при недоступности модели не подставляем цены прайса.
  function visitCartH(API) {
    const vf = visitForm();
    let form = null; try { form = vf && (vf.getForm ? vf.getForm() : vf.form); } catch (e) { /* недоступная форма */ }
    const money = (v) => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
    const read = (key) => { try { return money(form[key]()); } catch (e) { return null; } };
    const show = (v) => v == null ? '—' : rub(v);
    const items = Array.isArray(form?.visitItems) ? form.visitItems.filter(it => it && (it.name || it.service || it.commodity)) : null;
    const cost = read('costTotal'), paid = read('paidTotal'), due = read('dueTotal');
    let h = '<div class="sec"><h2>Услуги в визите SQNS</h2><div class="card cart">';
    if (!items) return h + '<div class="hint">Визит недоступен. Проверьте сумму в SQNS перед оплатой.</div></div></div>';
    h += items.map(it => {
      const name = String(it.name || it.service?.name || it.commodity?.name || '');
      const code = normCode(name), hasCode = /^[A-Z]\d{2}(?:\.\d+)+$/.test(code);
      const qty = money(it.qty), price = money(it.sellPrice);
      const sum = money(it.paySum) ?? (qty != null && price != null ? qty * price : null);
      return '<div class="cl"><div>' + (hasCode ? '<div class="cd">' + esc(code) + '</div>' : '') + esc(hasCode ? name.trim().replace(/^\S+\s*/, '') : name) +
        (it.teeth || []).map(String).sort().map(t => ' <span class="tchip">' + API.fmtTooth(t) + '</span>').join('') +
        '</div><div class="q">× ' + (qty ?? '—') + '</div><div class="pr">' + show(sum) + '</div></div>';
    }).join('');
    if (!items.length) h += '<div class="hint">В визите нет услуг</div>';
    h += '<div class="tot"><span>Сумма визита в SQNS</span><span>' + show(cost) + '</span></div>';
    if (paid != null && paid > 0) h += '<div class="tot"><span>Оплачено</span><span>' + show(paid) + '</span></div>';
    if (due != null) h += '<div class="tot"><span>К оплате</span><span>' + show(due) + '</span></div>';
    if (cost == null || due == null) h += '<div class="hint">Итог или остаток не удалось прочитать. Проверьте сумму в SQNS перед оплатой.</div>';
    if (SS.saving || SS.error) h += '<div class="hint">Сохранение не подтверждено. Перед оплатой проверьте итог в SQNS.</div>';
    return h + '</div></div>';
  }

  // разделы, разрешённые текущему врачу (настройки врача в doctors.js)
  const catOk = (id) => { const D2 = globalThis.SQNSMZ_DOCTORS; return !D2 || D2.allowed(id); };
  function render(API) {
    if (!CTX.plan && PX() && PX().active()) return PX().render(API);   // выбор из плана лечения
    const okScn = (x) => x && catOk(x.cat || 'all');
    if (CTX.plan) { if (!SS) SS = fresh(null); }
    else if (!SS || !okScn(scnById(SS.scn))) {
      const last = lsGet(), first = SCENARIOS.find(okScn) || SCENARIOS[0];
      SS = fresh(okScn(scnById(last)) ? last : first.id); OPEN_CAT = undefined;
    }
    if (!CTX.plan && SS && !SS.busy) {
      const vid = visitIdNow(), vf = visitForm();
      if (vid && SS._vid && SS._vid !== vid) { SS = fresh(SS.scn); LINK = null; }   // другой визит — шаблон тот же, всё остальное с нуля
      else if (SS.done && SS.vf && vf && SS.vf !== vf) { SS.done = null; SS.fch = null; SS.fText = null; SS.pmark = null; SS.tbl = null; }   // форма визита сменилась (сохранили / открыли другой) — отменять уже нечего
      if (vid) SS._vid = vid;
    }
    const CATS = CATS_ALL.filter((c) => catOk(c.id));
    const sc = scnById(SS.scn);
    // свои типы полей (ортопедия): один раз подтянуть формулу SQNS
    if (sc) sc.params.forEach((pr) => { const TY = (D.TYPES || {})[pr.type]; if (TY && TY.prepare && TY.prepare(SS.params[pr.key], () => fInfo(API))) autoParams(SS); });
    let h = '';
    // план подготовки пациента: невыполненные позиции (клик — сценарий с этим зубом)
    const LK = linked();
    if (!CTX.plan) h += headH(API, LK);
    if (LK) { try { h += PX().banner(LK, API); } catch (e) { /* */ } }
    // выбор сценария: разделы → список шаблонов (подгруппы — sub)
    if (OPEN_CAT === undefined) OPEN_CAT = sc ? sc.cat : null;
    const PL = CTX.plan;
    h += '<div class="sec"><h2>Что делаем</h2><div class="card"><div class="cats" style="grid-template-columns:repeat(' + Math.max(1, CATS.length) + ',1fr)">' + CATS.map((c) => {
      const has = sc && sc.cat === c.id;
      return '<button class="cat' + (OPEN_CAT === c.id ? ' open' : '') + (has ? ' has' : '') + '" data-scat="' + c.id + '"><span class="ti-ic">' + c.icon + '</span><span class="ti-t">' + esc(c.title) + '</span>' + (SCENARIOS.filter((x) => (x.cat || 'all') === c.id).length === 1 ? '' : '<span class="cv">' + (OPEN_CAT === c.id ? '▴' : '▾') + '</span>') + '</button>';
    }).join('') + '</div>';
    const oc = CATS.find((c) => c.id === OPEN_CAT);
    if (oc) {
      const list = SCENARIOS.filter((x) => (x.cat || 'all') === oc.id);
      const tile = (x) => '<button class="tile' + (x.id === SS.scn ? ' on' : '') + '" data-sscn="' + x.id + '"><span class="ti-ic">' + x.icon + '</span><span class="ti-t">' + esc(x.title) + '</span></button>';
      const subs = [...new Set(list.map((x) => x.sub || ''))];
      if (list.length !== 1) h += '<div class="catl">' + (list.length ? subs.map((sb) => (sb ? '<div class="csub">' + esc(sb) + '</div>' : '') + '<div class="tiles">' + list.filter((x) => (x.sub || '') === sb).map(tile).join('') + '</div>').join('')
        : '<div class="hint">' + esc(oc.empty || 'Сценариев пока нет.') + '</div>') + '</div>';
    }
    h += '</div></div>';
    if (SS.done && !PL) {
      h += '<div class="sec"><div class="card done"><b>Добавлено в визит: ' + SS.addedCount + '</b>' +
        (SS.lk ? '<div class="hint" style="margin:4px 0 0">Привязано к плану «' + esc(SS.lk.plan || '') + '»: ' + SS.lk.n + (SS.lk.extra ? (SS.lk.prep ? ' · вне плана лечения: ' : ' · сверх плана: ') + SS.lk.extra : '') + '</div>' : '') +
        (SS.fText && SS.fText.length ? '<div class="fdiff" style="margin-top:8px"><div class="flbl">Внесено в зубную формулу</div>' + fDiffH(SS.fText) + '</div>' : '') + tblNote(SS) + prepDoneH() +
        (SS.np && SS.np.length ? '<div class="hint" style="margin:6px 0 0">Без постоянной пломбы: ' + esc(SS.np.map(API.fmtTooth).join(', ')) + ' — в «Не закончено» не появится.</div>' : '') +
        '<div class="hint" style="margin:6px 0 0">' + (SS.saving ? 'Сохраняю визит…' : SS.error ? 'Проверьте строки и итог в SQNS' : 'Визит сохранён в SQNS') + '</div>' +
        '</div></div>';
    }
    if (sc) {
      let tplDefH = '';
      if (!PL && !SS.done && TPL_OV_SPECS[sc.id]) {
        const hasDef = !!getTplOverrides(sc.id);
        const canSave = canSaveDefaults(sc, SS);
        const uiMode = TPL_UI.scn === sc.id ? TPL_UI.mode : '';
        const btnTitle = !canSave.ok ? canSave.reason : (hasDef ? 'Действуют ваши личные умолчания. Нажмите, чтобы обновить их по текущим настройкам.' : 'Сохранить текущие настройки как ваши личные умолчания для этого шаблона.');
        tplDefH = '<div class="tpldef-wrap"><div class="tpldef-bar">' +
          '<div class="tpldef-grp' + (hasDef ? ' on' : '') + '">' +
          '<button type="button" class="tpldef-btn" data-tpldef="save" title="' + esc(btnTitle) + '"' + (canSave.ok ? '' : ' disabled') + '>' +
          (hasDef ? '<span class="tpldef-dot" aria-hidden="true"></span>' : '') + 'Сохранить в умолчания</button>' +
          (hasDef ? '<button type="button" class="tpldef-arr" data-tpldef="menu" title="Сбросить личные умолчания">▾</button>' : '') +
          '</div>' +
          (hasDef ? '<span class="tpldef-tag">Ваши умолчания</span>' : '') +
          '</div>';
        if (!canSave.ok) tplDefH += '<div class="hint" style="margin:5px 0 0">' + esc(canSave.reason) + '</div>';
        if (uiMode === 'menu' && hasDef) {
          tplDefH += '<div class="tpldef-menu"><button type="button" data-tpldef="ask-reset">Сбросить умолчания</button></div>';
        } else if (uiMode === 'confirmSave' && canSave.ok) {
          const diff = extractOverrides(sc, SS);
          const items = describeOverrides(sc, diff);
          const needsToothHint = sc.params.some((x) => x.type === 'teethCards') && (SS.teeth || []).length === 0;
          tplDefH += '<div class="tpldef-pop">' +
            (items.length
              ? '<b>Сохранить для «' + esc(sc.title) + '»:</b><ul>' + items.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>'
              : '<b>Совпадает со стандартными умолчаниями</b> — личные настройки для «' + esc(sc.title) + '» будут очищены.') +
            (needsToothHint ? '<div class="hint" style="margin:2px 0 4px">Чтобы изменить умолчания внутри зуба, выберите 1 зуб.</div>' : '') +
            '<div class="tpldef-acts"><button type="button" data-tpldef="cancel">Отмена</button><button type="button" class="ok" data-tpldef="confirm-save">Сохранить</button></div></div>';
        } else if (uiMode === 'confirmReset' && hasDef) {
          tplDefH += '<div class="tpldef-pop warn"><b>Точно сбросить сохранённые умолчания для «' + esc(sc.title) + '» к стандартным?</b>' +
            '<div class="tpldef-acts"><button type="button" data-tpldef="cancel">Отмена</button><button type="button" class="danger" data-tpldef="confirm-reset">Сбросить</button></div></div>';
        }
        tplDefH += '</div>';
      }
      h += '<div class="sec"><h2>' + esc(sc.icon + ' ' + sc.title) + '</h2><div class="card">' + (sc.needTeeth && !sc.params.some((x) => x.type === 'teethPick') ? renderTeeth(API, sc.teethTitle) : '') + renderList(sc.params, API) + tplDefH + '</div></div>';
      const completed = !PL && !!SS.done;
      const L = completed ? [] : lines(); let total = 0, missingPrice = false;
      if (completed) h += visitCartH(API);
      else {
        let LS = null; if (LK && !SS.done) { try { LS = PX().preview(LK, L.filter((l) => !l.skip)); } catch (e) { LS = null; } }
        h += '<div class="sec"><h2>' + (PL ? 'В этап' : 'Будет добавлено') + '</h2><div class="card cart">' + (L.length ? L.map((l) => {
          const c = CARD[l.id]; if (!c) whenCard(l.id, API.rerender);
          const price = c ? parseFloat(c.price) || 0 : null; if (!l.skip) { if (price == null) missingPrice = true; else total += price * l.qty; }
          return '<div class="cl' + (l.skip ? ' skip' : '') + '"><div><div class="cd">' + esc(l.code) + '</div>' + esc(l.name) +
            ((l.teeth || []).length ? ' ' + l.teeth.slice().sort().map((t) => '<span class="tchip">' + API.fmtTooth(t) + '</span>').join(' ') : '') +
            (l.skip ? ' ' + badge('ok', l.skip) : l.dup ? ' ' + badge('warn', 'такая строка уже есть') : '') +
            (LS && LS.get(l) ? ' ' + (LS.get(l) === 'plan' ? badge('ok', 'из плана') : LS.get(l) === 'repl' ? '<span class="px-chg">' + esc((LS.info && LS.info.get(l)) || 'изменит строку плана') + '</span>'
              : LK.prep ? '<span class="pp-out">' + (LS.get(l) === 'part' ? 'частично вне плана лечения' : 'вне плана лечения') + '</span>'
              : LS.get(l) === 'part' ? badge('warn', 'частично сверх плана') : badge('warn', 'сверх плана')) : '') + '</div><div class="q">× ' + l.qty + '</div><div class="pr">' + (l.skip ? '—' : price == null ? '…' : rub(price * l.qty)) + '</div></div>';
        }).join('') + '<div class="tot"><span>' + (PL ? 'Итого' : 'Новые услуги по прайсу') + '</span><span>' + (missingPrice ? '…' : rub(total)) + '</span></div>' : '<div class="hint">Пока нечего добавлять</div>') +
          (LS && Array.from(LS.values()).includes('repl') ? '<div class="hint" style="margin:6px 0 0">Жёлтое — сделано не так, как в плане: строка плана заменится на сделанную услугу, этап закроется; в плане она будет отмечена «изменено при выполнении».</div>' : '') +
          (LS && LS.rest && LS.rest.length ? '<div class="px-rest">В плане по этим зубам остаётся невыполненным: ' + esc(LS.rest.map((it) => it.name + (it.teeth.length ? ' ' + it.teeth.map(API.fmtTooth).join(', ') : '')).join('; ')) +
            '<div class="px-fx"><button class="tg ' + (LK.dropRest ? 'on' : '') + '" data-pxlk="drop" id="pxdrop"></button><label for="pxdrop">Убрать из плана — делать не будем</label></div></div>' : '') + '</div></div>';
      }
      // план подготовки: какие позиции отметятся выполненными (по услугам и зубам)
      if (!SS.done && !PL) {
        const PM = prepMatches();
        if (PM.length) h += '<div class="sec"><h2>План подготовки</h2><div class="card"><div class="row" style="grid-template-columns:1fr auto;margin:0"><label>Отметить выполненное в плане подготовки</label><div><button class="tg ' + (SS.pon ? 'on' : '') + '" data-spon="1"></button></div></div>' +
          (SS.pon ? '<div class="fdiff">' + PM.map((x) => '<div class="fdr"><span class="fon">' + (x.st === 'done' ? '✓' : '◐') + '</span><span>' + esc(x.text) + (x.st === 'done' ? ' — выполнено' : ' — в процессе') + '</span></div>').join('') + '</div>' : '') + '</div></div>';
      }
      // зубная формула: переключатель (по умолчанию вкл.) и что изменится
      if (sc.formula && !SS.done && !PL) {
        const F = formulaPlan(), T = F.ok ? changesText(F.j, F.ch, API) : [];
        h += '<div class="sec"><h2>Зубная формула</h2><div class="card"><div class="row" style="grid-template-columns:1fr auto;margin:0"><label>Внести изменения в зубную формулу</label><div><button class="tg ' + (SS.fon ? 'on' : '') + '" data-sfon="1"></button></div></div>' +
          (!SS.fon ? '' : !F.ok ? '<div style="margin-top:6px">' + badge('warn', F.why || 'формула недоступна') + '</div>'
            : T.length ? '<div class="fdiff">' + fDiffH(T) + '</div>' : '<div class="hint" style="margin:6px 0 0">' + (SS.teeth.length || !sc.needTeeth ? 'Всё уже отмечено — менять нечего' : 'Отметьте зубы') + '</div>') +
          '</div></div>';
      }
      const iss = (!completed && sc.check ? sc.check(effParams(), SS.teeth, { touched: SS.touched }) : []);
      if (!PL && !visitForm()) iss.unshift({ lvl: 'bad', text: 'Визит не открыт: откройте визит пациента на вкладке «История болезни»' });
      if (SS.error) iss.unshift({ lvl: 'bad', text: SS.error });
      if (iss.length) h += '<div class="sec"><h2>Проверка</h2><div class="iss">' + iss.map((i) => '<div class="' + i.lvl + '">' + (i.lvl === 'bad' ? '⛔' : '⚠️') + ' ' + esc(i.text) + '</div>').join('') + '</div></div>';
      SS._bad = iss.some((i) => i.lvl === 'bad' && i.text !== SS.error) || (!completed && !L.some((l) => !l.skip));
    }
    if (!PL && !SS.busy) h += discCard();
    if (PL) return { body: h, foot: '', bad: !sc || !!SS._bad };
    // после добавления следующий шаг — дневник: он становится главной кнопкой;
    // для уже существующего визита с услугами тоже показываем печать акта и рекомендаций
    const actBtn = globalThis.SQNSMZ_PRINT && catOk('print') ? '<button class="btn sec2 ic" id="svcact" title="Акт выполненных работ по всем услугам визита">🖨</button>' : '';
    const recBtn = globalThis.SQNSMZ_RECS && catOk('print') ? '<button class="btn sec2 ic" id="svcrec" title="Рекомендации пациенту по выполненной операции">📋</button>' : '';
    const foot = SS.done && !SS.busy
      ? actBtn + recBtn +
        (SS.done.length ? '<button class="btn sec2 ic" id="svcundo" title="Отменить добавление услуг">↶</button>' : '') +
        '<span class="ftsp"></span><button class="btn sec2" id="svcadd"' + (SS._bad || SS.error ? ' disabled' : '') + '>＋ Ещё</button><button class="btn pri" id="svcdiary" title="Заполнить дневник приёма">📝 Дневник →</button>'
      : (hasItems() && !SS.busy ? actBtn + recBtn : '') +
        '<span class="ftsp"></span>' + (hasItems() && !SS.busy ? '<button class="btn sec2" id="svcdiary" title="Заполнить дневник по услугам визита">📝 Дневник →</button>' : '') +
        '<button class="btn pri" id="svcadd"' + (SS._bad || SS.busy ? ' disabled' : '') + '>' + (SS.saving ? 'Сохраняю визит…' : SS.busy ? 'Добавляю…' : 'Добавить в визит') + '</button>';
    return { body: h, foot };
  }

  function bind(P, API) {
    if (!CTX.plan && PX() && PX().active()) { PX().bind(P, API); return; }
    if (SS && SS.busy) return;
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    // поле с resetOn: ['k'] снова считается само, когда врач меняет поле k (балка — по количеству имплантатов)
    const touch = (k) => { SS.touched[k] = 1; const sc = scnById(SS.scn); if (sc) sc.params.forEach((pr) => { if ((pr.resetOn || []).includes(k)) delete SS.touched[pr.key]; }); };
    on('[data-pxopen]', 'click', () => { if (PX()) PX().open(API); });
    on('[data-pxlk]', 'click', (e) => { const a = e.currentTarget.dataset.pxlk, LK = linked(); if (!LK) return;
      if (a === 'off') LINK = null; else if (a === 'fixed') LK.fixed = !LK.fixed; else if (a === 'drop') LK.dropRest = !LK.dropRest; else if (a === 'back') { LINK = null; if (PX()) { PX().open(API); return; } }
      API.rerender(); });
    const re = () => { if (!CTX.plan && SS.done && !SS.error) SS.done = null; autoParams(SS); API.rerender(); };
    // зубы поменялись — анестезия снова считается по зубам (ручная правка карпул действует до следующей смены зубов)
    const teethMoved = () => { ANEST_KEYS.forEach((k) => { delete SS.touched[k]; }); };
    const prOf = (k) => scnById(SS.scn).params.find((x) => x.key === k);
    // карточка зуба: "ключ|зуб|поле" → { c (значения зуба), f (описание поля) }
    const cell = (s) => { const [k, t, fk] = s.split('|'); const pr = prOf(k); const c = SS.params[k][t]; return { c, f: pr.fields.find((x) => x.key === fk), t, fk }; };
    const pickScn = (id) => {   // зубы и вручную заданные каналы переходят в новый шаблон
      clearTplUi();
      const keep = SS.teeth.slice(), ck = canalsKey(scnById(SS.scn)), canals = ck ? Object.assign({}, SS.params[ck]) : null, ct = Object.assign({}, SS.ctouched);
      SS = fresh(id); SS.teeth = keep; const nk = canalsKey(scnById(SS.scn));
      if (nk && canals) { SS.params[nk] = canals; SS.ctouched = ct; }
      autoParams(SS); lsSet(SS.scn); API.rerender(); };
    on('[data-sscn]', 'click', (e) => pickScn(e.currentTarget.dataset.sscn));
    on('[data-stooth]', 'click', (e) => { const t = e.currentTarget.dataset.stooth; SS.teeth = SS.teeth.includes(t) ? SS.teeth.filter((x) => x !== t) : SS.teeth.concat(t); SS.done = null; teethMoved(); re(); });
    on('[data-sts]', 'click', (e) => { const k = e.currentTarget.dataset.sts, t = e.currentTarget.dataset.t, a = (SS.params[k] || []).slice();
      SS.params[k] = a.includes(t) ? a.filter((x) => x !== t) : a.concat(t); touch(k); SS.tsOpen[k] = true; teethMoved(); re(); });
    on('[data-stso]', 'click', (e) => { const k = e.currentTarget.dataset.stso; SS.tsOpen[k] = !SS.tsOpen[k]; API.rerender(); });
    on('[data-sstk]', 'click', (e) => { const [k, id] = e.currentTarget.dataset.sstk.split('|'); const m = SS.params[k] = SS.params[k] || {}; m[id] = Math.min(20, (+m[id] || 0) + 1); touch(k); re(); });
    on('[data-sstkm]', 'click', (e) => { const [k, id] = e.currentTarget.dataset.sstkm.split('|'); const m = SS.params[k] = SS.params[k] || {}; m[id] = (+m[id] || 0) - 1; if (m[id] <= 0) delete m[id]; touch(k); re(); });
    on('[data-sclear]', 'click', () => { SS.teeth = []; teethMoved(); re(); });
    on('[data-sfon]', 'click', () => { SS.fon = !SS.fon; API.rerender(); });
    on('[data-spon]', 'click', () => { SS.pon = !SS.pon; API.rerender(); });
    on('[data-prepopen]', 'click', () => { if (API.openPrep) API.openPrep(); });
    // незаконченное лечение: сценарий с зубом (и каналами); × — убрать для всех (память в служебном плане)
    on('[data-ufgo]', 'click', (e) => {
      const [k, t, scn] = e.currentTarget.dataset.ufgo.split('|'); if (!scnById(scn)) return;
      const U = PREP().unfinished(API), u = U.open.concat(U.hidden).find((x) => x.id === k + '|' + t);
      SS = fresh(scn); SS.teeth = [t]; SS._uf = k + '|' + t; autoParams(SS);
      const ck = canalsKey(scnById(scn)); if (ck && u && u.can) { SS.params[ck][t] = u.can; SS.ctouched[t] = 1; autoParams(SS); }
      const pc = scnById(scn).params.find((x) => x.type === 'teethCards'), c = pc && SS.params[pc.key] && SS.params[pc.key][t];
      if (c && k === 'rest' && 'tempOff' in c) c.tempOff = true;   // реставрация после временной — временную снять
      lsSet(SS.scn); OPEN_CAT = 'ther'; LINK = null; API.rerender();
    });
    // «×» запоминает случай: дата + номер визита, с которого он идёт (новое лечение того же зуба покажется снова)
    on('[data-ufx]', 'click', (e) => { const k = e.currentTarget.dataset.ufx, U = PREP().unfinished(API), u = U.open.concat(U.hidden).find((x) => x.id === k);
      memOps(API, [{ k, d: PREP().todayIso() + '#' + (u && u.vid ? u.vid : '=') }], 'Убрано из «Не закончено»'); });
    on('[data-ufr]', 'click', (e) => memOps(API, [{ k: e.currentTarget.dataset.ufr, d: null }], 'Возвращено в «Не закончено»'));
    on('[data-ufshow]', 'click', () => { UF_SHOW = !UF_SHOW; API.rerender(); });
    on('[data-memflush]', 'click', () => { const P = PREP(); if (!P) return; P.memSet([], true).then((r) => { API.toast(r.ok ? 'Записано в служебный план' : 'Не записалось: ' + (r.error || 'попробуйте ещё раз'), r.ok ? 'ok' : 'bad'); API.rerender(); }); });
    on('[data-prepgo]', 'click', (e) => {   // позиция плана подготовки → сценарий с этим зубом
      const id = e.currentTarget.dataset.prepgo, st0 = fStates(API);
      const g = PREP() && PREP().goto(id, st0); if (!g || !scnById(g.scn)) return;
      // позиция из плана лечения: открывается блок плана с его настройками (кость, мембрана, швы…);
      // кнопки того же блока суммируются — зубы складываются, настройки остаются как в плане
      let W = null; try { W = PREP().where && PREP().where(); } catch (e2) { W = null; }
      const B = !g.man && W && !W.sys && PX() && PX().prepBlock ? (() => { try { return PX().prepBlock(W.id, g.k, g.teeth); } catch (e2) { return null; } })() : null;
      if (B && scnById(B.scn)) {
        const same = SS && !SS.done && Array.isArray(SS._prep) && SS._blk && SS._blk.key === B.key;
        let ids = same ? (SS._prep.includes(id) ? SS._prep.filter((x) => x !== id) : SS._prep.concat(id)) : [id];
        if (!ids.length) { SS = fresh(B.scn); SS._prep = []; LINK = null; API.rerender(); return; }
        const T = new Set(); ids.forEach((pid) => { const g2 = PREP().goto(pid, st0); if (g2) g2.teeth.forEach((t) => T.add(String(t))); });
        SS = blockState(B, [...T]); SS._prep = ids; SS._blk = B; lsSet(SS.scn); OPEN_CAT = (scnById(B.scn) || {}).cat || g.cat;
        LINK = null; try { const info = PX().prepLink(W.id); if (info) LINK = Object.assign({}, info, { st: SS, si: B.si, block: (scnById(B.scn) || {}).title || '' }); } catch (e2) { LINK = null; }
        API.rerender(); return;
      }
      // кнопки суммируются: позиция того же сценария добавляет (или убирает) свои зубы в уже открытый сценарий
      if (SS && !SS.done && Array.isArray(SS._prep) && SS.scn === g.scn) {
        const had = SS._prep.includes(id);
        SS._prep = had ? SS._prep.filter((x) => x !== id) : SS._prep.concat(id);
        const T = new Set(SS.teeth.map(String));
        if (had) g.teeth.forEach((t) => { if (!SS._prep.some((pid) => { const g2 = PREP().goto(pid, st0); return g2 && g2.teeth.includes(t); })) T.delete(t); });
        else g.teeth.forEach((t) => T.add(t));
        SS.teeth = [...T].sort(); autoParams(SS);
        // привязка к плану — если среди выбранных есть позиция из плана (добавленные вручную — вне плана, без привязки)
        const anyPlan = SS._prep.some((pid) => { const g2 = PREP().goto(pid, st0); return g2 && !g2.man; });
        if (!anyPlan && LINK && LINK.prep) LINK = null;
        else if (anyPlan && !linked()) { try { const W = PREP().where && PREP().where(); const info = W && !W.sys && PX() ? PX().prepLink(W.id) : null; if (info) LINK = Object.assign({}, info, { st: SS }); } catch (e2) { /* */ } }
        API.rerender(); return;
      }
      SS = fresh(g.scn); SS._prep = [id]; SS.teeth = g.teeth.slice(); autoParams(SS); lsSet(SS.scn); OPEN_CAT = g.cat;
      // подготовка в плане лечения (не служебном): строки привяжутся к этому плану — он тоже отметится
      LINK = null;
      if (!g.man) { try { const W = PREP().where && PREP().where(); const info = W && !W.sys && PX() ? PX().prepLink(W.id) : null; if (info) LINK = Object.assign({}, info, { st: SS }); } catch (e2) { LINK = null; } }
      API.rerender();
    });
    on('[data-sseg]', 'click', (e) => { const k = e.currentTarget.dataset.sseg; SS.params[k] = e.currentTarget.dataset.v; touch(k); re(); });
    on('[data-stg]', 'click', (e) => { const k = e.currentTarget.dataset.stg; SS.params[k] = !SS.params[k]; touch(k); re(); });
    on('[data-sopt]', 'click', (e) => { const k = e.currentTarget.dataset.sopt, pr = prOf(k); SS.params[k] = SS.params[k] ? null : (pr.onDefault || pr.default || pr.options[0].v); touch(k); re(); });
    on('[data-soptv]', 'click', (e) => { const k = e.currentTarget.dataset.soptv; SS.params[k] = e.currentTarget.dataset.v; touch(k); re(); });
    on('[data-scnt]', 'click', (e) => { const k = e.currentTarget.dataset.scnt, pr = prOf(k), d = +e.currentTarget.dataset.d;
      if (SS.params[k] == null && d < 0) return;                       // счётчик без значения: «−» ничего не делает
      SS.params[k] = Math.max(pr.min || 0, Math.min(pr.max || 99, (SS.params[k] == null ? 0 : +SS.params[k]) + d)); touch(k); re(); });
    on('[data-spt]', 'click', (e) => { const d = e.currentTarget.dataset; SS.params[d.spt] = SS.params[d.spt] || {}; SS.params[d.spt][d.t] = d.v; re(); });
    on('[data-ctg]', 'click', (e) => { const x = cell(e.currentTarget.dataset.ctg); x.c[x.fk] = !x.c[x.fk]; re(); });
    on('[data-copt]', 'click', (e) => { const x = cell(e.currentTarget.dataset.copt); x.c[x.fk] = x.c[x.fk] ? null : (x.f.onDefault || x.f.options[0].v); re(); });
    on('[data-coptv]', 'click', (e) => { const x = cell(e.currentTarget.dataset.coptv); x.c[x.fk] = e.currentTarget.dataset.v; re(); });
    on('[data-scat]', 'click', (e) => {
      const c = e.currentTarget.dataset.scat, list = SCENARIOS.filter((x) => (x.cat || 'all') === c);
      // в разделе один шаблон (ортопедия) — клик по разделу сразу открывает его
      if (list.length === 1) { OPEN_CAT = c; if (SS.scn !== list[0].id) pickScn(list[0].id); else API.rerender(); return; }
      OPEN_CAT = OPEN_CAT === c ? null : c; API.rerender(); });
    on('[data-cseg]', 'click', (e) => { const x = cell(e.currentTarget.dataset.cseg); x.c[x.fk] = e.currentTarget.dataset.v; re(); });
    on('[data-ccount]', 'click', (e) => { const x = cell(e.currentTarget.dataset.ccount), N = canalsOf(SS, x.t);
      x.c[x.fk] = Math.max(0, Math.min(N, (+x.c[x.fk] || 0) + +e.currentTarget.dataset.d)); x.c._t[x.fk] = 1; re(); });
    on('[data-csingle]', 'click', (e) => {
      const x = cell(e.currentTarget.dataset.csingle), s = x.c[x.fk], N = canalsOf(SS, x.t);
      s.qty = Math.max(0, Math.min(N, (s.qty == null ? N : s.qty) + +e.currentTarget.dataset.d));
      re();
    });
    on('[data-csplit]', 'click', (e) => { const x = cell(e.currentTarget.dataset.csplit), v = e.currentTarget.dataset.v, N = canalsOf(SS, x.t), s = x.c[x.fk];
      if (v === 'mix' && s.mode !== 'mix') { s.n = {}; x.f.options.forEach((o, i) => { s.n[o.v] = s.mode === o.v ? (s.qty == null ? N : s.qty) : (!s.mode && i === 0 && x.f.options.length === 2 ? N : 0); }); }
      if (x.f.partial && s.mode === 'mix' && v !== 'mix') s.qty = Object.values(s.n).reduce((a, b) => a + b, 0);
      s.mode = v; re(); });
    on('[data-cspc]', 'click', (e) => { const [k, t, fk, ov] = e.currentTarget.dataset.cspc.split('|'); const x = cell(k + '|' + t + '|' + fk), s = x.c[fk], N = canalsOf(SS, t);
      const opts = x.f.options.map((o) => o.v), d = +e.currentTarget.dataset.d;
      const nv = Math.max(0, Math.min(N, (+s.n[ov] || 0) + d));
      if (opts.length === 2) { const other = opts.find((o) => o !== ov); s.n[ov] = nv; s.n[other] = N - nv; }
      else {
        const used = opts.reduce((sum, key) => sum + (key === ov ? 0 : +s.n[key] || 0), 0);
        s.n[ov] = x.f.partial ? Math.min(nv, N - used) : nv;
      }
      re(); });
    on('[data-canal]', 'click', (e) => { const [k, t] = e.currentTarget.dataset.canal.split('|'); const pr = prOf(k);
      SS.params[k][t] = Math.max(pr.min || 1, Math.min(pr.max || 6, (+SS.params[k][t] || 1) + +e.currentTarget.dataset.d)); SS.ctouched[t] = 1; re(); });
    on('[data-cmore]', 'click', (e) => { const t = e.currentTarget.dataset.cmore; SS.more[t] = !SS.more[t]; API.rerender(); });
    const fill = (s) => { const [k, t, i] = s.split('|'); const f = prOf(k).fields.find((x) => x.type === 'fillings'); return { list: SS.params[k][t][f.key], i: +i, f }; };
    on('[data-fmat]', 'click', (e) => { const x = fill(e.currentTarget.dataset.fmat), it = x.list[x.i]; it.mat = e.currentTarget.dataset.v;
      const cls = x.f.classes[it.mat]; if (!cls || !cls.includes(it.cls)) it.cls = ''; re(); });
    on('[data-fcls]', 'click', (e) => { const x = fill(e.currentTarget.dataset.fcls); x.list[x.i].cls = e.currentTarget.dataset.v; re(); });
    on('[data-fdel]', 'click', (e) => { const x = fill(e.currentTarget.dataset.fdel); if (x.list.length > 1) x.list.splice(x.i, 1); re(); });
    on('[data-fadd]', 'click', (e) => { const [k, t] = e.currentTarget.dataset.fadd.split('|'); const f = prOf(k).fields.find((x) => x.type === 'fillings');
      const list = SS.params[k][t][f.key]; if (list.length < (f.max || 3)) list.push({ mat: (f.materials[0] || {}).v, cls: '' }); re(); });
    // свои типы полей: reset(keys) — вернуть поля к умолчаниям (и снова считать автоматически), touch(keys) — отметить как заданные врачом
    const tyCtx = {
      reset: (keys) => { const sc = scnById(SS.scn); keys.forEach((k) => { const pr = sc.params.find((x) => x.key === k); if (!pr) return; delete SS.touched[k];
        SS.params[k] = pr.default !== undefined ? clone(pr.default) : pr.type === 'toggle' ? false : pr.type === 'counter' ? (pr.min || 0) : pr.type === 'stock' ? {} : null; }); },
      touch: (keys) => keys.forEach((k) => { SS.touched[k] = 1; }),
    };
    (scnById(SS.scn) || { params: [] }).params.forEach((pr) => { const TY = (D.TYPES || {})[pr.type]; if (TY && TY.bind) TY.bind(P, pr, SS.params, re, tyCtx); });
    on('[data-vd]', 'click', (e) => { const a = e.currentTarget.dataset.vd; if (a === 'apply') { applyVisitDisc(API); return; } VD = { open: a === 'open', mode: null, v: '' }; API.rerender(); });
    const vdIn = (mode, other) => (e) => { VD.mode = mode; VD.v = e.target.value; const o = P.querySelector(other); if (o) o.value = ''; const b = P.querySelector('[data-vd="apply"]'); if (b) b.disabled = false; };
    on('[data-vdp]', 'input', vdIn('pct', '[data-vds]'));
    on('[data-vds]', 'input', vdIn('sum', '[data-vdp]'));
    on('[data-vdp],[data-vds]', 'keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') applyVisitDisc(API); });
    on('[data-tpldef]', 'click', async (e) => {
      const actName = e.currentTarget.dataset.tpldef;
      const sc = SS && scnById(SS.scn);
      if (!sc) return;
      if (actName === 'save') {
        if (!canSaveDefaults(sc, SS).ok) return;
        TPL_UI = { scn: sc.id, mode: TPL_UI.scn === sc.id && TPL_UI.mode === 'confirmSave' ? '' : 'confirmSave' };
        API.rerender();
        return;
      }
      if (actName === 'menu') {
        if (!getTplOverrides(sc.id)) return;
        TPL_UI = { scn: sc.id, mode: TPL_UI.scn === sc.id && TPL_UI.mode === 'menu' ? '' : 'menu' };
        API.rerender();
        return;
      }
      if (actName === 'ask-reset') {
        TPL_UI = { scn: sc.id, mode: 'confirmReset' };
        API.rerender();
        return;
      }
      if (actName === 'cancel') {
        clearTplUi();
        API.rerender();
        return;
      }
      const prefs = globalThis.SQNSMZ_PREFS;
      if (actName === 'confirm-save') {
        if (!canSaveDefaults(sc, SS).ok) { clearTplUi(); API.rerender(); return; }
        const diff = extractOverrides(sc, SS);
        const btn = e.currentTarget;
        btn.disabled = true;
        const r = prefs && typeof prefs.saveTemplateDefaults === 'function'
          ? await prefs.saveTemplateDefaults(sc.id, diff)
          : { ok: false, error: 'Модуль личных настроек не загружен' };
        clearTplUi();
        if (r && r.ok) {
          const msg = !Object.keys(diff).length
            ? 'Умолчания сброшены к стандартным'
            : r.pending ? 'Сохранено локально — отправится при связи'
              : r.localOnly ? 'Умолчания сохранены на этом ПК'
                : 'Умолчания сохранены';
          API.toast(msg, 'ok');
        } else {
          API.toast((r && r.error) || 'Не удалось сохранить умолчания', 'bad');
        }
        API.rerender();
        return;
      }
      if (actName === 'confirm-reset') {
        const btn = e.currentTarget;
        btn.disabled = true;
        const keepTeeth = SS.teeth.slice();
        const ck = canalsKey(sc);
        const keepCanals = ck ? Object.assign({}, SS.params[ck]) : null;
        const keepCt = Object.assign({}, SS.ctouched);
        const r = prefs && typeof prefs.resetTemplateDefaults === 'function'
          ? await prefs.resetTemplateDefaults(sc.id)
          : { ok: false, error: 'Модуль личных настроек не загружен' };
        clearTplUi();
        if (r && r.ok) {
          SS = fresh(sc.id, { noOverrides: true });
          delete SS._noTplOv;
          SS.teeth = keepTeeth;
          if (ck && keepCanals) { SS.params[ck] = keepCanals; SS.ctouched = keepCt; }
          autoParams(SS);
          API.toast(r.pending ? 'Сброс поставлен в очередь' : r.localOnly ? 'Умолчания сброшены на этом ПК' : 'Умолчания шаблона сброшены', 'ok');
        } else {
          API.toast((r && r.error) || 'Не удалось сбросить умолчания', 'bad');
        }
        API.rerender();
      }
    });
    const add = P.querySelector('#svcadd'); if (add) add.onclick = () => doAdd(API);
    const undo = P.querySelector('#svcundo'); if (undo) undo.onclick = () => doUndo(API);
    const act = P.querySelector('#svcact'); if (act) act.onclick = async () => { act.disabled = true; try { await globalThis.SQNSMZ_PRINT.printAct(API); } finally { act.disabled = false; } };
    const rec = P.querySelector('#svcrec'); if (rec) rec.onclick = () => API.openRecommendations?.(SS.scn, SS.params);
    const dia = P.querySelector('#svcdiary'); if (dia) dia.onclick = () => API.gotoDiary();
  }

  // формула SQNS изменилась — таблица формулы в «Анамнезе» (буквы, материал коронок) догоняет её (formula.js)
  function tableSync(API, st, omaps) {
    const FM = globalThis.SQNSMZ_FORMULA; if (!FM || !FM.afterServices) return;
    const mat = (omaps || []).length > 0;
    FM.afterServices(omaps).then((r) => {
      if (!st) return;
      st.tbl = r && r.ok ? (r.cells ? 'ok' : null) : r && r.pending && mat ? 'wait' : null;
      if (st.tbl) API.rerender();
    }).catch((e) => { console.warn('[Медзапись] таблица «Анамнеза»', e); });
  }
  const tblNote = (st) => (!st || !st.tbl ? '' : st.tbl === 'ok' ? '<div class="hint" style="margin:6px 0 0">Таблица формулы в «Анамнезе» обновлена.</div>'
    : '<div style="margin:6px 0 0">' + badge('warn', 'Материал коронок ещё не в «Анамнезе»: карточка не открыта. Запишется кнопкой «Записать» во вкладке «Зубная формула» или при следующем добавлении услуг') + '</div>');
  async function doAdd(API) {
    if (SS.busy) return;
    // «Ещё» открывает новый расчёт, а не повторно добавляет предыдущий набор без предпросмотра.
    if (SS.done) { if (!SS.error) { SS = fresh(SS.scn); LINK = null; API.rerender(); } return; }
    SS.busy = true; SS.error = ''; SS.saveAttempted = false; SS.fch = null; SS.fText = null; SS.pmark = null; SS.np = null; API.rerender();
    const created = [];
    let vf = visitForm();
    const patient = clientNow();
    try {
      const LK = linked();
      const PM = SS.pon ? prepMatches() : [];
      const L = lines().filter((l) => !l.skip);
      // блок плана «частично»: строки → строки плана (может поделить строки плана по зубам и сохранить план)
      const AL = LK ? await PX().allocate(LK, L, API) : L.map((l) => ({ line: l, item: null }));
      await showVisitTab();
      if (patient !== clientNow() || (vf && vf !== visitForm())) throw new Error('Визит сменился');
      vf = visitForm(); if (!vf) throw new Error('Визит не открыт');
      let nLink = 0, nExtra = 0;
      for (const a of AL) {
        const l = a.line, rec = await loadCard(l.id);
        if (!rec) throw new Error('Не нашёл в SQNS услугу ' + l.code + ' (id ' + l.id + ')');
        if (visitForm() !== vf) throw new Error('Визит сменился');
        const NEW = await addOne(vf, l, rec);
        created.push(NEW); tagScn(NEW, SS.scn);
        if (a.item) { if (!PX().link(NEW, a.item, LK)) throw new Error('Проверьте цену услуги из плана перед сохранением визита'); nLink++; } else if (LK) nExtra++;
      }
      SS.done = created; SS.addedCount = created.length; SS.vf = vf; SS.lk = LK ? { n: nLink, extra: nExtra, plan: LK.planTitle, prep: !!LK.prep } : null; SS.tbl = null;
      // «Без постоянной пломбы»: эти зубы не появятся в «Не закончено» (отметка — в служебном плане, для всех ПК)
      const noPerm = noPermTeeth();
      // зубная формула — только если все услуги добавились
      let fMsg = '';
      SS.fch = null; SS.fText = null;
      if (SS.fon) {
        const F = formulaPlan();
        if (F.ok && F.ch.length) {
          try { applyChanges(F.comp, F.ch); SS.fch = F.ch; SS.fComp = F.comp; SS.fText = changesText(F.j, F.ch, API); fMsg = ', зубная формула обновлена';
            SS.omaps = SS.scn === 'ortho' && SS.params && SS.params.omap ? [SS.params.omap] : []; }
          catch (e) { console.warn('[Медзапись] запись формулы', e); fMsg = '. Формулу обновить не удалось'; }
        } else if (!F.ok && F.why) fMsg = '. Формула на странице не найдена — не обновлена';
      }
      SS.saving = true; SS.saveAttempted = true; API.rerender();
      const result = await saveAdded(vf, created);
      SS.error = result.warning; SS.done = result.rows; SS.vf = result.vf; SS._vid = visitIdNow();
      if (!result.warning && noPerm.length && PREP() && PREP().memSet) {
        SS.np = noPerm;
        const vid = visitIdNow();
        PREP().memSet(noPerm.map((t) => ({ k: 'rest|' + t, d: PREP().todayIso() + '#' + (vid && /^\d+$/.test(vid) ? vid : '=') })), true).then(() => API.rerender());
      }
      if (!result.warning && SS.fch) tableSync(API, SS, SS.omaps);
      API.toast(result.warning || ('Визит сохранён. Добавлено услуг: ' + created.length + fMsg), result.warning ? 'warn' : 'ok');
      // план подготовки — после услуг, в фоне (запись плана SQNS идёт без смены вкладки)
      if (!result.warning && PM.length && prepOk()) {
        const st = SS; st.pmark = { busy: true };
        PREP().mark(PM, API).then((r) => { st.pmark = r; if (SS === st) API.rerender();
          API.toast(r.ok ? 'План подготовки: отмечено ' + r.marks.length : 'План подготовки: отметки не записаны — запишите в «Подготовке»', r.ok ? 'ok' : 'warn'); });
      }
    } catch (e) {
      SS.error = String(e && e.message || e); SS.done = created.length ? created : null; SS.addedCount = created.length; SS.vf = vf;
      API.toast('Ошибка: ' + SS.error, 'bad');
    }
    SS.saving = false; SS.busy = false; API.rebuild(); API.rerender();
  }
  async function doUndo(API) {
    if (SS.busy || !SS.done || !SS.done.length) return;
    const vf = SS.vf;
    try { removeAdded(vf, SS.done); }
    catch (e) { SS.error = e.message; API.rerender(); return; }
    SS.busy = true; SS.saving = true; API.rerender();
    let fMsg = '';
    if (SS.fch && SS.fch.length) {
      const comp = (SS.fComp && !SS.fComp.$$destroyed) ? SS.fComp : fComp();
      try { if (!comp) throw new Error('нет формулы'); applyChanges(comp, invert(SS.fch)); fMsg = ', изменения формулы отменены';
        const FM = globalThis.SQNSMZ_FORMULA; if (FM && FM.forget) FM.forget(SS.omaps); }
      catch (e) { fMsg = '. Формулу вернуть не удалось — проверьте её вручную'; }
    }
    if (SS.pmark && SS.pmark.marks && prepOk()) { const pm = SS.pmark; PREP().unmark(pm).then(() => API.toast('Отметки плана подготовки сняты', 'ok')).catch((e) => API.toast('План подготовки: снимите отметки вручную (' + ((e && e.message) || e) + ')', 'warn')); }
    if (SS.np && SS.np.length && PREP() && PREP().memSet) PREP().memSet(SS.np.map((t) => ({ k: 'rest|' + t, d: null })), true);
    const saved = !SS.saveAttempted || await saveVisit(vf);
    if (saved && SS.fch) tableSync(API, null, []);
    SS.error = saved ? '' : saveWarning;
    SS.done = null; SS.fch = null; SS.fText = null; SS.pmark = null; SS.np = null;
    SS.saving = false; SS.busy = false; API.rebuild(); API.rerender();
    API.toast(saved ? (SS.saveAttempted ? 'Отмена сохранена в визите' : 'Добавленные строки удалены из формы визита') + fMsg : saveWarning, saved ? 'ok' : 'warn');
  }

  /* ---------------- для вкладки «План» (plan.js) ---------------- */
  // Состояние блока сохраняется в рецепте плана (комментарий плана SQNS) — только данные, без служебных ссылок
  const KEEP = ['scn', 'teeth', 'params', 'touched', 'ctouched', 'more', 'tsOpen', 'fon'];
  function stateJSON(st) { const o = {}; KEEP.forEach((k) => { if (st[k] !== undefined) o[k] = clone(st[k]); }); return o; }
  function stateFrom(o) {
    const st = fresh(o && o.scn && scnById(o.scn) ? o.scn : null, { noOverrides: true });
    if (o) KEEP.slice(1).forEach((k) => { if (o[k] !== undefined) st[k] = clone(o[k]); });
    autoParams(st); return st;
  }
  function withState(st, fn) { const prev = SS; SS = st; try { return fn(); } finally { SS = prev; } }
  // строки, сумма и проблемы текущего (или переданного) состояния; цены догружаются, onPrice — перерисовать
  function cartOf(onPrice) {
    const sc = scnById(SS.scn); if (!sc) return { lines: [], total: 0, missing: false, bad: true, issues: [] };
    const L = lines().filter((l) => !l.skip); let total = 0, missing = false;
    L.forEach((l) => { const c = CARD[l.id]; if (!c) { missing = true; if (onPrice) whenCard(l.id, onPrice); else loadCard(l.id); } else total += (parseFloat(c.price) || 0) * l.qty; });
    const iss = sc.check ? sc.check(effParams(), SS.teeth, { touched: SS.touched }) : [];
    return { lines: L, total, missing, issues: iss, bad: iss.some((i) => i.lvl === 'bad') || !L.length };
  }
  function formulaOps() { const sc = scnById(SS.scn); if (!sc || !sc.formula) return []; try { return sc.formula(effParams(), SS.teeth.slice().sort()) || []; } catch (e) { return []; } }
  // применить изменения к копии формулы (виртуальная формула плана)
  function applyToJson(j, ops) {
    formulaChanges(j, ops).forEach((c) => { const T = toothOf(j, c.t); const L = T && T.locations && T.locations[c.loc]; if (L && L.states && L.states[c.st]) L.states[c.st].isActive = c.on; });
    return j;
  }
  // вход в план: состояние вкладки «Услуги» откладывается и возвращается при выходе (SS и раздел общие)
  let VISIT = null;
  const PLAN = {
    setCtx: (c) => { if (!CTX.plan) VISIT = { SS, OPEN_CAT }; CTX = Object.assign({ formula: null, stageItems: [] }, c || {}, { plan: true }); },
    leave: () => { if (!CTX.plan) return; SS = VISIT ? VISIT.SS : null; OPEN_CAT = VISIT ? VISIT.OPEN_CAT : undefined; VISIT = null; CTX = { plan: false, formula: null, stageItems: [] }; },
    inPlan: () => CTX.plan,
    getState: () => SS, setState: (st) => { SS = st; }, fresh: (id) => fresh(id), stateJSON, stateFrom, withState,
    cartOf, formulaOps, applyToJson, liveFormula: (API) => { const comp = fComp(); return (comp && fJson(comp)) || ((API && API.page && API.page()) || {}).formula || null; },
    scnById, SCENARIOS, CATS: CATS_ALL, SVC, CARD, loadCard, normCode, catOk,
    setOpenCat: (v) => { OPEN_CAT = v; },
  };

  // запись в зубную формулу SQNS — для вкладки «Первичный приём» (formula.js)
  const FX = { fComp, fJson, formulaChanges, applyChanges, invert, changesText, fDiffH, toothOf };
  // строки визита — для plan-exec.js (вставка из плана лечения)
  const hasItems = () => { const vf = visitForm(); return !!vf && visitItems(vf).some((it) => it && it.name); };
  const VISIT_API = { visitForm, visitItems, addOne, showVisitTab, applyRoot, scopeOf, up, tagScn, saveVisit, saveAdded, removeAdded, saveWarning,
    // открыть блок плана в «Услугах» с привязкой к плану
    enterLinked: (st, info) => { SS = st; OPEN_CAT = (scnById(st.scn) || {}).cat || null; LINK = Object.assign({}, info, { st }); },
    unlink: () => { LINK = null; }, refresh: (st) => autoParams(st), lines: (st) => withState(st, () => lines()) };
  // смена визита / пациента (engine.js): всё, что относилось к прошлому визиту, — с нуля; выбранный шаблон остаётся
  function reset() {
    LINK = null;
    clearTplUi();
    if (CTX.plan) { if (VISIT && VISIT.SS && !VISIT.SS.busy) VISIT.SS = fresh(VISIT.SS.scn); return; }   // открыт «План»: сбросить отложенное состояние «Услуг»
    if (SS && !SS.busy) SS = fresh(SS.scn);
  }
  globalThis.SQNSMZ_SVCVIEW = { css: CSS, render, bind, reset, plan: PLAN, fx: FX, visit: VISIT_API, tabs: TABS, scnOf, tableSync, _test: { lines: () => lines(), state: () => SS, setState: (st) => { SS = st; }, reset: () => { SS = null; clearTplUi(); }, CARD, formulaChanges, formulaPlan, changesText, hintTeeth: (API) => hintTeeth(API), fresh, stateFrom, blockState, canSaveDefaults, extractOverrides, describeOverrides, autoParams, clearTplUi, scnById } };
})();
