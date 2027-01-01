/* SQNS · Помощник медзаписи — ДВИЖОК (панель, чтение и запись данных SQNS).
 * Шаблоны и настройки — в templates.js.
 */
(function () {
  'use strict';
  const C = globalThis.SQNSMZ_CONFIG;
  if (!C) { console.error('[Медзапись] templates.js не загружен'); return; }
  const { POSITIONS, POSITION_BY_CODE, SERVICE_RULES, DEFAULT_DURATION, ADMISSION_CONDITION, DIAG_DEFAULTS, fmtTooth, TEMPLATES } = C;
  const ruleFor = (s) => SERVICE_RULES.find((r) => s.code.startsWith(r.code) && (!r.name || r.name.test(s.name)));

  /* =====================================================================
   *  3. ДОСТУП К ДАННЫМ SQNS (AngularJS)
   * ===================================================================== */

  const DIARY_MAP = {           // наше поле → handle раздела дневника
    diagnosis: 'diagnosis', complaints: 'complaints', anamnesisVitae: 'generalAnamnesis', objective: 'objectively',
    statusLocalis: 'statusLocalis', treatment: 'treatment', recommendations: 'recommendations', prognosis: 'prognosis',
    anamnesisMorbi: 'dentalHistory', xray: 'xray',
  };
  const DIARY_LABELS = {
    complaints: 'Жалобы', anamnesisMorbi: 'Анамнез стоматологический', anamnesisVitae: 'Общий анамнез', objective: 'Объективно',
    statusLocalis: 'Status localis', xray: 'Рентгенологически', diagnosis: 'Диагноз', treatment: 'Лечение', recommendations: 'Рекомендации', prognosis: 'Прогноз',
  };
  const EGISZ_FIELDS = [
    ['patientComplaints', 'Жалобы пациента'], ['anamnesisDisease', 'Анамнез заболевания'], ['anamnesisLife', 'Анамнез жизни'],
    ['objectively', 'Объективно'], ['conclusion', 'Заключение'], ['regimenAndRecommendations', 'Режим и рекомендации'],
  ];

  const ng = () => window.angular;
  const scopeOf = (el) => { try { return ng().element(el).scope(); } catch (e) { return null; } };
  const LAT = { 'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'Т': 'T', 'Х': 'X' };
  const normCode = (name) => ((name || '').trim().split(/\s+/)[0] || '').replace(/[АВСЕКМНОРТХ]/g, (c) => LAT[c]);

  const ENGINE_VERSION = (typeof GM_info !== 'undefined' && GM_info?.script?.version) || '1.29.4.18';
  const serverStatus = () => globalThis.SQNSMZ_GENERAL?.statusHtml || '';
  // В визите может быть несколько дневников: SQNS держит их все на странице (каждый со своим journalIndex).
  // Какой открыт, по странице не понять, поэтому: выбранный в панели → иначе последний пустой → иначе последний.
  let JPICK = null;   // индекс дневника, выбранный врачом в панели
  const jEmpty = (j) => !(j.journalItems || []).some((it) => String(it.content || '').replace(/<[^>]+>|&nbsp;|\s/g, ''));
  function allJournals() {
    const out = [];
    document.querySelectorAll('.egisz-fields-list__semd').forEach((eg) => {
      const s2 = scopeOf(eg); const js = s2 && s2.form && s2.form.journals; const j2 = js && js[s2.journalIndex];
      if (j2 && j2.journalItems && !out.some((x) => x.j === j2)) out.push({ sc: s2, j: j2, idx: s2.journalIndex, all: js });
    });
    if (!out.length) document.querySelectorAll('[ng-controller="JournalItemController"]').forEach((ji) => {
      const s2 = scopeOf(ji); if (s2 && s2.journal && s2.journal.journalItems && !out.some((x) => x.j === s2.journal)) out.push({ sc: s2, j: s2.journal, idx: out.length, all: null });
    });
    return out.sort((a, b) => a.idx - b.idx);
  }
  function getCtx() {
    if (!ng()) return null;
    const L = allJournals(); if (!L.length) return null;
    let c = JPICK != null ? L.find((x) => x.idx === JPICK) : null;
    if (!c) c = L.slice().reverse().find((x) => jEmpty(x.j)) || L[L.length - 1];
    return { sc: c.sc, j: c.j, d: c.j.signableDocJournalInfoData || null, idx: c.idx, list: L };
  }

  // Услуги визита — одинаково для строк, добавленных вручную в SQNS и вкладкой «Услуги».
  // Строки, добавленные сценарием «Услуг», дополнительно несут id сценария (scn): по нему уточняются диагноз и вид посещения.
  function getServices(items) {
    const scnOf = (it) => { try { const V = globalThis.SQNSMZ_SVCVIEW; return V && V.scnOf ? V.scnOf(it) : null; } catch (e) { return null; } };
    const map = (it) => (it && it.name ? { name: it.name, code: normCode(it.name), teeth: (it.teeth || []).map(String), qty: +it.qty || 1, scn: scnOf(it) } : null);
    const rows = [...document.querySelectorAll('tr[ng-controller="VisitServiceItemController"]')].map((tr) => { const s = scopeOf(tr); return map(s && s.item); }).filter(Boolean);
    if (rows.length || !Array.isArray(items)) return rows;
    // строки визита ещё не отрисованы (или свёрнуты) — берём из модели визита
    return items.filter((it) => it && (!it.type || it.type === 'service')).map(map).filter(Boolean);
  }

  function apply(sc, fn) {
    const root = sc.$root || sc;
    if (root.$$phase) fn(); else sc.$apply(fn);
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const htmlToText = (h) => { const d = document.createElement('div'); d.innerHTML = h || ''; return (d.innerText || d.textContent || '').trim(); };
  const textToHtml = (t) => t.split(/\n+/).filter((x) => x.trim()).map((x) => '<p>' + esc(x) + '</p>').join('');

  /* =====================================================================
   *  4. СОСТОЯНИЕ ПАНЕЛИ
   * ===================================================================== */

  const tplById = (id) => TEMPLATES.find((t) => t.id === id);
  const LS = { get: (k, d) => { try { const v = localStorage.getItem('sqnsmz.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
               set: (k, v) => { try { localStorage.setItem('sqnsmz.' + k, JSON.stringify(v)); } catch (e) {} } };

  let S = null;          // состояние: blocks, position, duration, mode, edits, tab
  let undoSnap = null, diarySaving = false;
  let uid = 1;

  function defaultParams(tpl) {
    const p = {};
    (tpl.params || []).forEach((pr) => {
      if (pr.default !== undefined) p[pr.key] = Array.isArray(pr.default) ? pr.default.slice() : pr.default;
      else if (pr.type === 'heading' || pr.type === 'note') return;
      else if ((pr.type === 'select' || pr.type === 'seg') && pr.optionsFn) p[pr.key] = '';
      else if (pr.type === 'select' || pr.type === 'seg') p[pr.key] = pr.options[0].v;
      else if (pr.type === 'chips') p[pr.key] = [];
      else if (pr.type === 'perTooth') p[pr.key] = {};
      else if (pr.type === 'teethSub' || pr.type === 'toothSet') p[pr.key] = [];
      else if (pr.type === 'toggle') p[pr.key] = false;
      else p[pr.key] = '';
    });
    return p;
  }
  // Данные страницы SQNS: формула текущего визита, планы лечения, история визитов (только чтение)
  let PAGE = null;
  // ---- Состав планов лечения: в списке SQNS отдаёт планы без услуг, догружаем каждый план с сервера ----
  // Адрес как у самого SQNS: /admin/treatmentPlan/getJson/page/0/wid/<WID>/id/<ID>/sessionKeyAction
  let WID = null; const PLAN_ITEMS = {}, PLAN_LOAD = {};
  (function hookWid() {
    const grab = (u) => { const m = String(u || '').match(/\/wid\/([A-Za-z0-9]+)/); if (m) WID = m[1]; };
    const o = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { try { grab(u); } catch (e) { /* */ } return o.apply(this, arguments); };
    const f = window.fetch; if (f) window.fetch = function (u) { try { grab(u && u.url ? u.url : u); } catch (e) { /* */ } return f.apply(this, arguments); };
  })();
  function findWid() {
    if (WID) return WID;
    try {
      const html = document.documentElement.innerHTML; const m = html.match(/\/wid\/([A-Za-z0-9]{16,})/) || html.match(/["']wid["']\s*[:=]\s*["']([A-Za-z0-9]{16,})/); if (m) return (WID = m[1]);
      const app = document.querySelector('[ng-app]'); const root = ng().element(app).injector().get('$rootScope'); let n = 0, found = null;
      (function walk(sc) { if (!sc || found || n++ > 5000) return; if (typeof sc.wid === 'string' && sc.wid.length >= 16) found = sc.wid; for (let c = sc.$$childHead; c; c = c.$$nextSibling) walk(c); })(root);
      if (found) return (WID = found);
    } catch (e) { /* */ }
    return null;
  }
  function findItems(o, d) {
    if (!o || typeof o !== 'object' || d > 6) return null;
    if (Array.isArray(o.treatmentPlanItems)) return o.treatmentPlanItems;
    for (const k of Object.keys(o)) { const r = findItems(o[k], (d || 0) + 1); if (r) return r; }
    return null;
  }
  function loadPlanItems(id) {
    const w = findWid(), key = id + '|' + (w || '');
    if (PLAN_LOAD[key]) return PLAN_LOAD[key];
    const urls = (w ? ['/admin/treatmentPlan/getJson/page/0/wid/' + w + '/id/' + id + '/sessionKeyAction'] : []).concat(['/admin/treatmentPlan/getJson/page/0/id/' + id + '/sessionKeyAction', '/admin/treatmentPlan/getJson/id/' + id]);
    PLAN_LOAD[key] = (async () => {
      for (const u of urls) {
        try {
          const r = await fetch(u, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
          if (!r.ok) continue;
          const j = await r.json(); const it = findItems(j, 0);
          if (it) { PLAN_ITEMS[id] = it; console.log('[Медзапись] состав плана ' + id + ' загружен: ' + it.length + ' поз.'); return true; }
        } catch (e) { /* пробуем следующий адрес */ }
      }
      console.warn('[Медзапись] не удалось загрузить состав плана ' + id); return false;
    })();
    return PLAN_LOAD[key];
  }
  function ensurePlanItems(plans) {
    const w = findWid();
    const need = plans.filter((p) => !(p.treatmentPlanItems || []).length && !(String(p.id) in PLAN_ITEMS) && !PLAN_LOAD[p.id + '|' + (w || '')]);
    if (!need.length) return;
    Promise.all(need.map((p) => loadPlanItems(p.id))).then((res) => {
      if (!res.some(Boolean)) return;
      const untouched = !S || (!Object.keys(S.edits || {}).length && S.blocks.every((b) => !Object.keys(b.touched || {}).length));
      if (S && untouched) { buildInitialState(); if (isOpen) render(); }
      else if (S && isOpen) toast('Состав плана загружен — нажмите ↻, чтобы обновить блок');
    });
  }
  function readPage() {
    const out = { formula: null, plans: [], history: null, clientID: null };
    try {
      const app = document.querySelector('[ng-app]') || document.documentElement;
      const root = ng().element(app).injector().get('$rootScope');
      let n = 0, live = null;
      (function walk(sc) {
        if (!sc || n++ > 5000) return;
        if (Object.prototype.hasOwnProperty.call(sc, 'form') && sc.form && sc.form.dentalFormula && !out.formula) {
          const fm = sc.form; out.formula = fm.dentalFormula; out.visitId = fm.id || fm.visitID || null;
          const jd = (fm.journals || []).map((j) => j.startDate).filter(Boolean);
          out.visitDate = jd[0] || fm.date || fm.startDate || fm.visitDate || fm.datetime || fm.start || null;
          out.visitJournals = fm.journals || [];
          out.visitItems = Array.isArray(fm.visitItems) ? fm.visitItems : null;
        }
        if (Object.prototype.hasOwnProperty.call(sc, 'treatmentPlans') && Array.isArray(sc.treatmentPlans) && !out.plans.length) out.plans = sc.treatmentPlans;
        if (Object.prototype.hasOwnProperty.call(sc, 'caseHistory') && sc.caseHistory && !out.history) out.history = sc.caseHistory;
        if (!live && Object.prototype.hasOwnProperty.call(sc, 'changeConfigService') && typeof sc.getDentalFormulaFromService === 'function') live = sc;
        for (let c = sc.$$childHead; c; c = c.$$nextSibling) walk(c);
      })(root);
      // живая формула из компонента SQNS: в ней уже есть несохранённые изменения (в т. ч. внесённые вкладкой «Услуги»)
      if (live && out.formula) {
        try { let j = live.getDentalFormulaFromService(); if (typeof j === 'string') j = JSON.parse(j); if (j && j.permanentTeeth && Object.keys(j.permanentTeeth).length) out.formula = j; } catch (e) { /* остаётся form.dentalFormula */ }
      }
      if (!out.formula && out.history && out.history.visits && out.history.visits[0]) out.formula = out.history.visits[0].dentalFormula || null;
      const pl = out.plans[0]; if (pl) out.clientID = pl.clientInfoID;
      // служебные планы (только для хранения плана подготовки) скрипт нигде не учитывает
      if (globalThis.SQNSMZ_PREP && globalThis.SQNSMZ_PREP.isSys) out.plans = out.plans.filter((p) => !globalThis.SQNSMZ_PREP.isSys(p));
      out.plans = out.plans.map((p) => (!(p.treatmentPlanItems || []).length && PLAN_ITEMS[p.id] ? Object.assign({}, p, { treatmentPlanItems: PLAN_ITEMS[p.id], _loaded: true }) : p));
      ensurePlanItems(out.plans);
      const cx = getCtx();
      if (!out.visitDate && cx && cx.j) out.visitDate = cx.j.startDate;
      // другие дневники этого же визита (например, план записан в первом, а сейчас открыт второй)
      out.otherJournals = (out.visitJournals || []).filter((j) => !(cx && cx.j === j));
      out.services = getServices(out.visitItems);
    } catch (e) { console.warn('[Медзапись] не удалось прочитать данные страницы', e); }
    return out;
  }

  const live = (bl) => bl.filter((b) => !b.off);   // выключенные блоки-переключатели в текст не идут
  function newBlock(tplId, teeth, src) {
    const t = tplById(tplId);
    const b = { uid: uid++, tpl: tplId, teeth: (teeth || []).slice(), params: defaultParams(t), src: src || 'manual', pickerOpen: false, auto: {}, touched: {}, hints: {}, sort: 0 };
    if (t.init) { try { t.init(b, PAGE || (PAGE = readPage())); } catch (e) { console.warn(e); } }
    if (t.onTeeth) t.onTeeth(b);
    return b;
  }
  const tplMatch = (tpl, id) => (Array.isArray(tpl) ? tpl.includes(id) : tpl === id);
  function setParam(b, key, val) {
    if (Array.isArray(val)) { const a = b.params[key] || []; b.params[key] = a.concat(val.filter((v) => !a.includes(v))); }
    else b.params[key] = val;
    b.auto[key] = 1;
  }

  function noTeethHint(b, s) {
    if (s.teeth.length) return;
    b.hints.noTeeth = true;
    if (tplById(b.tpl).qtyIsTeeth || (b.rule && b.rule.block && b.rule.block.qtyIsTeeth) || s.qtyIsTeeth) b.hints.teethQty = (b.hints.teethQty || 0) + s.qty;
  }
  const tagScn = (b, s) => { if (b && s && s.scn) { b.scn = b.scn || []; if (!b.scn.includes(s.scn)) b.scn.push(s.scn); } };
  function buildInitialState() {
    // формула «Первичного приёма» для медзаписи и печати: перечитать, если на вкладке нет несохранённой правки
    if (PRIMV() && PRIMV().sync) { try { PRIMV().sync(); } catch (e) { /* */ } }
    PAGE = readPage();
    globalThis.SQNSMZ_RECS?.setVisitContext?.(PAGE?.clientID, findWid());
    const services = (PAGE.services || getServices()).map((x) => Object.assign({}, x));
    const blocks = [newBlock('base', [], 'fixed')];
    // блоки-переключатели (switchable): всегда строкой после «Общих данных», по умолчанию выключены
    TEMPLATES.filter((t) => t.switchable).forEach((t) => { const b = newBlock(t.id, [], 'fixed'); b.off = true; blocks.push(b); });
    const unmatched = [], mods = [];
    services.forEach((s) => {
      const rule = ruleFor(s);
      if (POSITION_BY_CODE.some(([c]) => s.code.startsWith(c)) && !(rule && rule.block)) return;
      if (rule && rule.info) return;
      if (rule && rule.unmatched) { unmatched.push(s); return; }
      if (rule && rule.mod) { mods.push({ rule, s }); if (!rule.pass) return; }
      if (rule && rule.block && rule.block.merge && !rule.pass) {
        const rb = rule.block;
        if (rb.qtyIsTeeth) s.qtyIsTeeth = true;
        let b = rb.mergeAll ? blocks.find((x) => x.tpl === rb.tpl)
          : rb.mergeBy ? blocks.find((x) => x.tpl === rb.tpl && x.params[rb.mergeBy] === rb.params[rb.mergeBy])
          : blocks.find((x) => x.tpl === rb.tpl && x.teeth.join() === s.teeth.join());
        if (b && (rb.mergeAll || rb.mergeBy)) s.teeth.forEach((t) => { if (!b.teeth.includes(t)) b.teeth = b.teeth.concat(t).sort(); });
        if (!b && !s.teeth.length && !rb.mergeBy) { const c = blocks.filter((x) => x.tpl === rb.tpl); if (c.length === 1) b = c[0]; }
        if (!b) { b = newBlock(rb.tpl, s.teeth, 'service'); blocks.push(b); }
        Object.keys(rb.params || {}).forEach((k) => setParam(b, k, rb.params[k]));
        if (rb.hint) rb.hint(b, s);
        noTeethHint(b, s); tagScn(b, s);
        return;
      }
      if (rule && rule.block && !rule.pass) {
        const rb = rule.block;
        const same = blocks.find((b) => b.rule === rule && b.teeth.join() === s.teeth.join());
        if (same) { same.params.qty = (+same.params.qty || 0) + s.qty; tagScn(same, s); return; }
        const b = newBlock(rb.tpl, s.teeth, 'service'); b.rule = rule; b.sort = rb.sort || 0; tagScn(b, s);
        Object.assign(b.params, rb.params || {}); b.params.qty = s.qty;
        Object.keys(rb.params || {}).forEach((k) => { b.auto[k] = 1; });
        blocks.push(b); return;
      }
      const tpl = TEMPLATES.find((t) => (t.triggers || []).some((c) => s.code.startsWith(c)));
      if (!tpl) { unmatched.push(s); return; }
      const same = blocks.find((b) => b.tpl === tpl.id && b.src === 'service' && b.teeth.join() === s.teeth.join());
      if (same) { if (same.params.qty != null) same.params.qty = (+same.params.qty || 0) + s.qty; noTeethHint(same, s); (same.svc = same.svc || []).push(s); tagScn(same, s); return; }
      const b = newBlock(tpl.id, s.teeth, 'service'); if (b.params.qty != null) b.params.qty = s.qty; noTeethHint(b, s); b.svc = [s]; tagScn(b, s); blocks.push(b);
    });
    // пломба на зубе с эндолечением → постоянная реставрация внутри блока «Эндодонтия»
    blocks.slice().forEach((b) => {
      if (b.tpl !== 'caries' || b.src !== 'service') return;
      const endos = blocks.filter((e) => e.tpl === 'endo');
      let e = endos.find((x) => x.teeth.some((t) => b.teeth.includes(t)));
      if (!e && endos.length === 1 && (!b.teeth.length || !endos[0].teeth.length)) e = endos[0];
      if (!e) return;
      if (!e.teeth.length && b.teeth.length) { e.teeth = b.teeth.slice(); const t = tplById('endo'); if (t.onTeeth) t.onTeeth(e); }
      e.hints.filled = true;
      (b.svc || []).forEach((s) => { s.badge = 'Эндо: постоянная реставрация'; });
      blocks.splice(blocks.indexOf(b), 1);
    });
    // модификаторы: на блоки того же шаблона (с общими зубами, если зубы у услуги указаны)
    mods.forEach(({ rule, s }) => {
      const m = rule.mod;
      blocks.filter((b) => tplMatch(m.tpl, b.tpl) && (!s.teeth.length || b.teeth.some((t) => s.teeth.includes(t)))).forEach((b) => {
        const keys = (tplById(b.tpl).params || []).map((x) => x.key);
        if (m.set) { Object.keys(m.set).forEach((k) => { if (keys.includes(k)) { b.params[k] = m.set[k]; b.auto[k] = 1; } }); return; }
        if (m.add) { const a = b.params[m.key] || []; if (!a.includes(m.add)) b.params[m.key] = a.concat(m.add); } else b.params[m.key] = m.value;
        b.auto[m.key] = 1;
      });
    });
    if (C.postBuild) C.postBuild(blocks, { newBlock, tplById, setParam, page: PAGE, services });
    blocks.forEach((b) => { const t = tplById(b.tpl); if (t.finalize) t.finalize(b, live(blocks), PAGE); });
    const recPos = services.map((s) => (POSITION_BY_CODE.find(([c]) => s.code.startsWith(c)) || [])[1]).find(Boolean) || null;
    S = { services, unmatched, blocks, recPos, position: null, posTouched: false, duration: LS.get('duration', DEFAULT_DURATION), mode: 'replace', edits: {}, tab: 'diary', conts: [], contPick: new Set(), manualOk: false };
    initConts();
  }

  /* ---- визит без услуг: продолжение лечения (ортопедия по этапам, осмотр после операции…) или шаблон вручную ---- */
  // Выбор врача помним по визиту, чтобы он не терялся при пересборке панели
  let CONT_MEM = { visit: null, ids: null, manual: false };
  const visitKey = () => String((PAGE && PAGE.visitId) || '') + '|' + (JPICK == null ? '' : JPICK);
  function initConts() {
    if (S.services.length || !C.continuations) return;
    let list = [];
    try { list = C.continuations(PAGE) || []; } catch (e) { console.warn('[Медзапись] продолжение лечения', e); }
    const me = [localStorage.getItem('currentEmployeeId'), localStorage.getItem('currentUserId')].filter(Boolean);
    list.forEach((c) => { c.emp = c.emp || []; c.who = !c.emp.length ? '' : c.emp.some((x) => me.includes(x)) ? 'mine' : 'other'; });
    list.sort((a, b) => (a.who === 'other') - (b.who === 'other'));
    S.conts = list;
    let ids;
    if (CONT_MEM.visit === visitKey() && CONT_MEM.ids) { ids = CONT_MEM.ids.filter((id) => list.some((c) => c.id === id)); S.manualOk = CONT_MEM.manual; }
    else {
      // сам выбираем, только если вариант один или ровно один ведёт этот врач (а у остальных автор известен и он другой)
      const mine = list.filter((c) => c.who === 'mine'), unknown = list.filter((c) => !c.who);
      const auto = list.length === 1 ? list[0] : mine.length === 1 && !unknown.length ? mine[0] : null;
      ids = auto ? [auto.id] : [];
      CONT_MEM = { visit: visitKey(), ids: ids.slice(), manual: false };
    }
    ids.forEach((id) => addCont(id));
  }
  function addCont(id) {
    const c = S.conts.find((x) => x.id === id); if (!c || S.contPick.has(id)) return;
    let bl = [];
    try { bl = c.make({ newBlock, tplById, setParam, page: PAGE }) || []; } catch (e) { console.warn(e); }
    bl.forEach((b) => { b.contId = id; const t = tplById(b.tpl); if (t.finalize) try { t.finalize(b, live(S.blocks.concat(bl)), PAGE); } catch (e) { /* */ } });
    S.blocks.push(...bl); S.contPick.add(id);
  }
  function toggleCont(id) {
    if (S.contPick.has(id)) { S.blocks = S.blocks.filter((b) => b.contId !== id); S.contPick.delete(id); }
    else addCont(id);
    CONT_MEM = { visit: visitKey(), ids: [...S.contPick], manual: S.manualOk };
  }
  function contCard() {
    const card = (c) => {
      const on = S.contPick.has(c.id);
      const who = c.who === 'mine' ? badge('ok', 'ведёте вы') : c.who === 'other' ? badge('warn', 'ведёт другой врач') : '';
      return '<button class="cont' + (on ? ' on' : '') + '" data-cont="' + esc(c.id) + '"><span class="ci">' + c.icon + '</span><span class="ct"><b>' + esc(c.title) + '</b><span>' + esc(c.detail) + '</span>' + (who ? '<span>' + who + '</span>' : '') + '</span><span class="ck">' + (on ? '✓' : '＋') + '</span></button>';
    };
    return '<div class="sec"><h2>Визит без услуг</h2><div class="card">' +
      (S.conts.length ? '<div class="hint" style="margin:0 0 8px">Продолжение лечения пациента' + (S.conts.length > 1 ? ' — выберите, что записать (можно несколько)' : '') + ':</div>' + S.conts.map(card).join('')
        : '<div class="hint" style="margin:0 0 8px">Незавершённого лечения у пациента не найдено.</div>') +
      '<div class="cbtns">' + (S.manualOk ? '<span class="hint">Все шаблоны — ниже, в разделе «Шаблоны».</span>' : '<button class="addb" id="manualok">✍️ Выбрать шаблон вручную</button>') +
      (SVCV() ? '<button class="link" data-view="svc">🧾 Добавить услуги в визит</button>' : '') + '</div></div></div>';
  }

  /* =====================================================================
   *  5. СБОРКА ТЕКСТА
   * ===================================================================== */

  function teethHelper(teeth) {
    const f = teeth.map(fmtTooth), list = f.join(', '), one = f.length === 1, has = f.length > 0;
    const t = (a, b) => (has ? (one ? a : b) + ' ' + list : '___');
    return { has, list, nom: t('зуб', 'зубы'), Nom: t('Зуб', 'Зубы'), gen: t('зуба', 'зубов'), acc: t('зуб', 'зубы'), loc: t('зубе', 'зубах') };
  }
  function resolvedParams(tpl, p) {
    const P = {};
    (tpl.params || []).forEach((pr) => { if (pr.options) P[pr.key] = pr.options.find((o) => o.v === p[pr.key]) || pr.options[0]; });
    return P;
  }
  function blockTeeth(b) {
    const tpl = tplById(b.tpl);
    if (tpl.teethFromOthers && !b.teeth.length) {
      const all = new Set(); S.blocks.forEach((x) => { if (x !== b && tplById(x.tpl).needTeeth) x.teeth.forEach((t) => all.add(t)); });
      return [...all].sort();
    }
    return b.teeth;
  }

  function compose() {
    const order = live(S.blocks).sort((a, b) => (tplById(a.tpl).order - tplById(b.tpl).order) || (a.sort - b.sort));
    const F = {}; const diags = [];
    order.forEach((b) => {
      const tpl = tplById(b.tpl), T = teethHelper(blockTeeth(b)), P = resolvedParams(tpl, b.params);
      const out = tpl.fields(b.params, T, P, { b, blocks: live(S.blocks), page: PAGE }) || {};
      Object.keys(out).forEach((k) => { if (out[k]) { F[k] = F[k] || []; if (!F[k].includes(out[k])) F[k].push(out[k]); } });
      if (tpl.mkb) { const m = tpl.mkb(b.params, P); if (m && !diags.some((x) => x[0] === m[0])) diags.push(m); }
    });
    const J = (k) => (F[k] || []).join('\n');
    if (!F.complaints) F.complaints = ['Жалоб нет.'];
    const diary = {}; Object.keys(DIARY_MAP).forEach((k) => { diary[k] = J(k); });
    diary.objectiveHtml = (F.objectiveHtml || []).join('');   // таблица зубной формулы — HTML в начало «Объективно» (только дневник)
    const egisz = {
      patientComplaints: J('complaints'),
      anamnesisDisease: J('anamnesisMorbi') || 'Обратился для планового лечения.',
      anamnesisLife: J('anamnesisVitae'),
      objectively: [J('objective'), J('statusLocalis'), J('xray')].filter(Boolean).join('\n'),
      conclusion: [J('diagnosis') && 'Диагноз: ' + J('diagnosis').replace(/\n/g, ' '), J('treatment') && 'Проведено: ' + J('treatment').replace(/\n/g, ' ')].filter(Boolean).join('\n'),
      regimenAndRecommendations: J('recommendations'),
    };
    // ручные правки поверх
    Object.keys(S.edits).forEach((key) => { const [grp, k] = key.split(':'); (grp === 'diary' ? diary : egisz)[k] = S.edits[key]; });
    return { diary, egisz, diags };
  }

  function positionInfo() {
    if (S.posTouched && S.position) return { key: S.position, src: 'manual', lvl: 'ok', note: 'выбрано вручную' };
    const fromTpl = [...new Set(live(S.blocks).map((b) => tplById(b.tpl).position).filter(Boolean))];
    if (fromTpl.length === 1) return { key: fromTpl[0], lvl: 'ok', note: 'из шаблона' };
    if (fromTpl.length > 1) return { key: null, lvl: 'bad', note: 'шаблоны разных специальностей — выберите' };
    if (S.recPos) return { key: S.recPos, lvl: 'ok', note: 'из услуги приёма' };
    const last = LS.get('lastPosition', null);
    if (last) return { key: last, lvl: 'warn', note: 'как в прошлый раз' };
    return { key: null, lvl: 'bad', note: 'не определена — выберите' };
  }

  function timeInfo(ctx) {
    if (!ctx || !ctx.j.endTime || !ctx.j.endDate) return null;
    const [dd, mm, yy] = ctx.j.endDate.split('.').map(Number), [h, mi] = ctx.j.endTime.split(':').map(Number);
    const end = new Date(yy, mm - 1, dd, h, mi), start = new Date(end.getTime() - S.duration * 60000);
    const p2 = (n) => String(n).padStart(2, '0');
    return { startDate: p2(start.getDate()) + '.' + p2(start.getMonth() + 1) + '.' + start.getFullYear(), startTime: p2(start.getHours()) + ':' + p2(start.getMinutes()), endTime: ctx.j.endTime, endDate: ctx.j.endDate };
  }

  function issues(ctx) {
    const list = [];
    if (!ctx) { list.push({ lvl: 'bad', text: 'Дневник приёма не создан или не открыт визит' }); return list; }
    live(S.blocks).forEach((b) => { const t = tplById(b.tpl); if (t.needTeeth && !b.teeth.length) list.push({ lvl: 'bad', text: t.title + ': не выбран зуб' });
      if (t.check) (t.check(b, live(S.blocks), PAGE) || []).forEach((x) => list.push(x)); });
    const pi = positionInfo();
    if (!pi.key) list.push({ lvl: 'bad', text: 'Должность: ' + pi.note });
    else if (!POSITIONS[pi.key].id) list.push({ lvl: 'warn', text: POSITIONS[pi.key].name + ': код не подтверждён — должность выберите в протоколе вручную' });
    if (!ctx.d) list.push({ lvl: 'warn', text: 'Протокол ЕГИСЗ не найден — заполнится только дневник' });
    // зубы блоков vs зубы услуг
    const svcTeeth = new Set(S.services.flatMap((s) => s.teeth));
    S.blocks.forEach((b) => { if (tplById(b.tpl).needTeeth && svcTeeth.size && !b.hints.noTeeth) b.teeth.forEach((t) => { if (!svcTeeth.has(t)) list.push({ lvl: 'warn', text: 'Зуб ' + fmtTooth(t) + ' не указан ни в одной услуге визита' }); }); });
    S.unmatched.forEach((s) => list.push({ lvl: 'warn', text: 'Нет шаблона для услуги: ' + s.name.slice(0, 60) }));
    if (!S.blocks.some((b) => !b.off && b.tpl !== 'base')) list.push({ lvl: 'warn', text: 'Добавьте хотя бы один блок лечения' });
    return list;
  }

  /* =====================================================================
   *  6. ВСТАВКА И ОТМЕНА
   * ===================================================================== */

  function snapshot(ctx) {
    const { j, d } = ctx;
    const {form,clV} = pageKey();
    return {
      j, form, patient:clV, index:ctx.idx,
      items: j.journalItems.map((it) => it.content), startTime: j.startTime, startDate: j.startDate,
      d: d ? JSON.parse(JSON.stringify({ f: EGISZ_FIELDS.map(([k]) => d[k]), pos: d.employeePosition, ac: d.admissionCondition, dg: d.diagnosesSemd227, sc: d.semdCode })) : null,
      mkb: (j.uniqueJournalItems || []).map((u) => ({ content: u.content, mkbDisease: u.mkbDisease })),
    };
  }
  function restore(ctx, s) {
    const { sc, j, d } = ctx;
    apply(sc, () => {
      j.journalItems.forEach((it, i) => { it.content = s.items[i]; });
      j.startTime = s.startTime; j.startDate = s.startDate;
      if (d && s.d) { EGISZ_FIELDS.forEach(([k], i) => { d[k] = s.d.f[i]; }); d.employeePosition = s.d.pos; d.admissionCondition = s.d.ac; d.diagnosesSemd227 = s.d.dg; d.semdCode = s.d.sc; }
      (j.uniqueJournalItems || []).forEach((u, i) => { if (s.mkb[i]) { u.content = s.mkb[i].content; u.mkbDisease = s.mkb[i].mkbDisease; } });
      if (sc.startDateTimeChange) try { sc.startDateTimeChange(); } catch (e) {}
    });
  }

  function sameUndoDiary(ctx, original) {
    if (!ctx || !original) return false;
    if (ctx.j === original.j) return true;
    const {vis,clV} = pageKey();
    const id = clinicalId(original.j.id);
    if (!clV || clV !== original.patient || vis !== clinicalId(original.form?.id)) return false;
    if (id) return clinicalId(ctx.j.id) === id;
    return !!original.saved && ctx.idx === original.index && original.inserted?.length === ctx.j.journalItems.length &&
      original.inserted.every((content,index)=>content === ctx.j.journalItems[index].content);
  }

  async function saveDiaryVisit(visitApi, vf, form) {
    if (!vf || !form || pageKey().form !== form) return false;
    try { return await visitApi.saveVisit(vf); }
    catch (e) { return false; }
  }

  async function doInsert() {
    if (diarySaving) return;
    const ctx = getCtx(); if (!ctx) return toast('Дневник не найден', 'bad');
    const { sc, j, d } = ctx; const R = compose(); const pi = positionInfo(); const ti = timeInfo(ctx);
    const visit = SVCV()?.visit, vf = visit?.visitForm();
    const inserted = undoSnap = snapshot(ctx);
    const duration = S.duration;
    JPICK = ctx.idx;
    const merge = (oldV, newV, html) => {
      if (!newV) return oldV;
      if (S.mode === 'append' && oldV && (html ? htmlToText(oldV) : String(oldV).trim())) return html ? oldV + newV : oldV + '\n' + newV;
      return newV;
    };
    apply(sc, () => {
      // дневник
      Object.keys(DIARY_MAP).forEach((k) => {
        const it = j.journalItems.find((x) => x.section && x.section.handle === DIARY_MAP[k]);
        const pre = k === 'objective' ? R.diary.objectiveHtml || '' : '';
        if (it && (R.diary[k] || pre)) it.content = merge(it.content, pre + textToHtml(R.diary[k] || ''), true);
      });
      const main = R.diags[0];
      const mkbItem = (j.uniqueJournalItems || []).find((u) => u.uniqueSectionID === 1 || (u.uniqueSection && u.uniqueSection.type === 'mkb_disease'));
      if (main && mkbItem && (S.mode === 'replace' || !mkbItem.content)) {
        mkbItem.content = main[0];
        mkbItem.mkbDisease = { name: main[1], id: main[0], modelClass: 'EgiszMkbDisease', primaryKey: main[0] };
      }
      // время
      if (ti) { j.startDate = ti.startDate; j.startTime = ti.startTime; }
      // протокол
      if (d) {
        if (!d.semdCode) d.semdCode = 227;
        EGISZ_FIELDS.forEach(([k]) => { d[k] = merge(d[k], R.egisz[k], false); });
        d.admissionCondition = ADMISSION_CONDITION;
        if (pi.key && POSITIONS[pi.key].id) {
          const P = POSITIONS[pi.key];
          d.employeePosition = { name: P.name, id: P.id, modelClass: 'EgiszEmployeePosition', primaryKey: P.id };
        }
        if (main) {
          const exists = (d.diagnosesSemd227 || []).some((x) => x.mkb10 && x.mkb10.externalId === main[0]);
          const dg = {
            nosologicalDiagnosisType: DIAG_DEFAULTS.nosologicalDiagnosisType, mkb10: { externalId: main[0], name: main[1] },
            diagnosisDegreeValidityType: null, diseaseNatureType: DIAG_DEFAULTS.diseaseNatureType,
            externalCauseMKB10: { externalId: null, name: null }, injuryReceiptMethod: { externalId: null, name: null },
            firstDiagnosisInLifeInformation: { date: null, confirmationReliabilityType: null, patientAgeAtDiagnosisDate: null },
          };
          if (S.mode === 'replace' || !(d.diagnosesSemd227 || []).length) d.diagnosesSemd227 = [dg];
          else if (!exists) d.diagnosesSemd227.push(dg);
        }
      }
      if (sc.startDateTimeChange) try { sc.startDateTimeChange(); } catch (e) {}
    });
    if (pi.key) LS.set('lastPosition', pi.key);
    LS.set('duration', duration);
    inserted.inserted = j.journalItems.map(it=>it.content);
    diarySaving = true;
    render();
    inserted.saved = await saveDiaryVisit(visit, vf, inserted.form);
    diarySaving = false;
    if (isOpen) render();
    if (undoSnap === inserted) toast(inserted.saved ? 'Дневник вставлен. Визит сохранён.' :
      'Дневник заполнен. Автосохранение не подтверждено — проверьте визит в SQNS.', inserted.saved ? 'ok' : 'warn');
  }

  async function doUndo() {
    if (diarySaving) return;
    const ctx = getCtx(); if (!ctx || !undoSnap) return;
    if (!sameUndoDiary(ctx, undoSnap)) { undoSnap = null; render(); toast('Вставка была в другом дневнике — отменять нечего', 'warn'); return; }
    const visit = SVCV()?.visit, vf = visit?.visitForm(), {form,clV:patient} = pageKey();
    restore(ctx, undoSnap);
    undoSnap = null;
    diarySaving = true;
    render();
    const saved = await saveDiaryVisit(visit, vf, form);
    diarySaving = false;
    if (isOpen) render();
    if (sameUndoDiary(getCtx(), {j:ctx.j, form, patient}))
      toast(saved ? 'Отмена сохранена в визите' : 'Вставка отменена в форме. Проверьте сохранение визита в SQNS.', saved ? 'ok' : 'warn');
  }

  async function createDiary() {
    if (diarySaving) return;
    JPICK = null;
    const before = getCtx(), oldJ = before && before.j, oldN = before && before.sc && before.sc.form && before.sc.form.journals ? before.sc.form.journals.length : 0;
    const btn = document.querySelector('.case-history-journal-add__button');
    if (!btn) return toast('Кнопка «Дневник приема» не найдена — откройте визит', 'bad');
    btn.click();
    const radio = await waitFor('#protocol-create-mode-standard', 5000);
    if (!radio) return toast('Окно выбора шаблона не появилось', 'bad');
    radio.click();
    await sleep(150);
    const submit = [...document.querySelectorAll('.modal-footer button')].find((b) => /Создать/.test(b.textContent));
    if (submit) submit.click();
    const ok = await waitFor('[ng-controller="JournalItemController"]', 8000);
    if (!ok) return toast('Дневник не появился', 'bad');
    if (oldJ) {   // второй и следующие дневники: ждём, пока откроется новый
      const t0 = Date.now(); let c = getCtx();
      while (Date.now() - t0 < 8000 && c && c.j === oldJ) { await sleep(200); c = getCtx(); }
      const n = c && c.sc && c.sc.form && c.sc.form.journals ? c.sc.form.journals.length : 0;
      if (c && c.j === oldJ) { toast(n > oldN ? 'Новый дневник создан — откройте его и нажмите ↻' : 'Новый дневник не появился', n > oldN ? 'warn' : 'bad'); return; }
    }
    await sleep(400);
    undoSnap = null;
    buildInitialState(); render();
    toast('Новый дневник создан' + (oldJ ? ' — блоки подобраны заново' : ''));
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(sel, ms) { const t = Date.now(); while (Date.now() - t < ms) { const el = document.querySelector(sel); if (el) return el; await sleep(150); } return null; }

  /* =====================================================================
   *  7. ИНТЕРФЕЙС
   * ===================================================================== */

  const CSS = `
  :host{all:initial}
  *{box-sizing:border-box;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
  .strip{position:fixed;top:0;left:0;right:0;height:4px;z-index:2147483000;pointer-events:none;display:none}
  .strip.show{display:block}
  .dock{position:fixed;right:0;top:34%;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:6px;pointer-events:none}
  .di{position:relative;display:flex;align-items:center;gap:9px;height:42px;padding:0 14px 0 9px;border:1px solid #9cc0f0;border-right:0;border-radius:13px 0 0 13px;
    background:#e1edff;color:#1e3a8a;cursor:pointer;font-size:13px;font-weight:700;white-space:nowrap;box-shadow:0 4px 16px rgba(30,64,175,.18);pointer-events:auto;
    transform:translateX(calc(100% - 42px));transition:transform .18s ease,background .15s,opacity .15s;opacity:.9}
  .di:hover{transform:none;opacity:1;background:#d3e4fd;transition:transform .2s ease .12s,background .15s,opacity .15s}
  .dock.pin .di{transform:none;opacity:1}
  .di .ic{width:24px;text-align:center;font-size:19px;line-height:1;flex:none}
  .di.doc{background:var(--c);border-color:var(--c);color:#fff;height:46px} .di.doc:hover{filter:brightness(1.07);background:var(--c)}
  .di.doc .av{width:28px;height:28px;margin:0 -2px;border-radius:50%;background:#fff;color:var(--c);display:flex;align-items:center;justify-content:center;font-size:11.5px;font-weight:800;flex:none}
  .di.doc .cv{font-size:11px;opacity:.85}
  .di.warn{--c:#f59e0b} .di.gray{--c:#94a3b8}
  .dock-launch{display:none;transform:none;opacity:1;background:linear-gradient(120deg,#edf5ff,#cbdfff);
    box-shadow:0 6px 20px rgba(30,64,175,.22)}
  .dock-launch .ic{font-size:21px}
  .dock[data-layout=launcher]{--launcher-width:min(196px,calc(100vw - 24px));right:0;top:50%;transform:translateY(-50%);gap:0}
  .dock[data-layout=launcher] .di{width:var(--launcher-width);justify-content:flex-start}
  .dock[data-layout=launcher] .di.doc span:nth-child(2){overflow:hidden;text-overflow:ellipsis}
  .dock[data-layout=launcher] .dock-launch{display:flex}
  .dock[data-layout=launcher] .dock-items{display:flex;flex-direction:column;align-items:flex-end;gap:6px;max-height:0;
    width:calc(var(--launcher-width) + 16px);overflow:hidden;visibility:hidden;transition:max-height .22s ease,visibility 0s .22s}
  .dock[data-layout=launcher].expanded .dock-items{max-height:calc(100dvh - 64px);overflow:auto;
    padding:6px 0 5px 16px;visibility:visible;pointer-events:auto;scrollbar-width:none;transition:max-height .22s ease}
  .dock[data-layout=launcher].expanded .dock-items .di{transform:none;opacity:1;flex:none}
  .dock[data-layout=header]{--header-right:clamp(112px,12.5vw,298px);--header-clearance:clamp(440px,33vw,650px);
    top:45px;right:var(--header-right);width:max-content;max-width:calc(100vw - var(--header-right) - var(--header-clearance))}
  .dock[data-layout=header] .dock-items{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px;width:100%}
  .dock[data-layout=header] .di{transform:none;opacity:1;border-right:1px solid #9cc0f0;border-radius:11px;
    height:42px;padding:0 10px;gap:6px;font-size:14px;box-shadow:0 2px 6px #1e40af20;transition:background .15s,filter .15s}
  .dock[data-layout=header] .di.doc{border-right-color:var(--c)}
  .dock[data-layout=header] .di .ic{width:20px;font-size:17px}
  .dock[data-layout=header] .di .av{width:25px;height:25px;margin:0;font-size:10px}
  .dock[data-layout=header] .di .nd{left:auto;right:4px;top:3px}
  .dock[data-layout=header] .di.doc span:nth-child(2){max-width:132px;overflow:hidden;text-overflow:ellipsis}
  @media(max-width:1500px){
    .dock[data-layout=header]{top:36px;--header-right:clamp(90px,10.5vw,160px)}
    .dock[data-layout=header] .dock-items{gap:4px}
    .dock[data-layout=header] .di{height:38px;font-size:13px;padding:0 8px}
  }
  @media(max-width:950px){.dock[data-layout=header]{top:76px;--header-right:14px;--header-clearance:72px}}
  .dock .di:focus-visible{outline:2px solid #315bbb;outline-offset:-2px}
  .dock[data-layout=side] .dock-items{display:contents}
  @media(prefers-reduced-motion:reduce){.dock .di,.dock[data-layout=launcher] .dock-items{transition:none}}
  /* PWA assistant well: a permanent launch slot outside the clipped launcher list. */
  :host([data-schedule]) .dock[data-layout]{z-index:2147483007;position:fixed;inset:calc(50% - 32px) 0 auto auto;transform:none;width:62px;display:flex}
  :host([data-schedule]) .dock[data-layout] > :not(.omega-slot){display:none}
  :host([data-schedule]) .dock[data-layout] .omega-slot{margin:0;width:62px}
  .omega-slot{width:70px;height:64px;flex:none;display:grid;place-items:center;pointer-events:none;overflow:visible}
  .omega-slot[hidden]{display:none!important}
  .omega-launch{width:46px;height:46px;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:none;cursor:pointer;pointer-events:auto;
    overflow:visible;transform:translateX(var(--omega-shift,0px));transition:transform .3s cubic-bezier(.2,.8,.2,1)}
  .omega-launch:focus-visible{outline:2px solid #e4bd70;outline-offset:3px}
  .omega-well{box-sizing:border-box;position:relative;isolation:isolate;width:46px;height:46px;display:grid;place-items:center;border:1px solid #e4bd70;border-radius:50%;
    background:radial-gradient(circle at 30% 23%,#dab16e,#8c6141 58%,#503b58);color:#fff3dc;box-shadow:0 0 13px #d4a25740}
  .omega-well svg{width:26px;height:26px}
  .omega-launch:is([data-omega-dialog=true],[data-omega-state=busy]) .omega-well::before{
    content:'';position:absolute;inset:-5px;border:2px solid #e4bd70;border-radius:50%;box-shadow:0 0 11px #ffd68f9e;animation:omega-dock-pulse 1.7s ease-in-out infinite alternate;pointer-events:none}
  .omega-launch:is([data-omega-dialog=true],[data-omega-state=busy]) .omega-well::after{
    content:'';position:absolute;inset:-6px;border:3px solid transparent;border-top-color:#fff1ce;border-right-color:#e4bd7055;border-radius:50%;animation:omega-dock-orbit 3.2s linear infinite;pointer-events:none}
  .omega-launch[data-omega-state=busy] .omega-well::after{animation-duration:1s}
  @keyframes omega-dock-pulse{from{opacity:.72;scale:1}to{opacity:1;scale:1.13}}
  @keyframes omega-dock-orbit{to{transform:rotate(360deg)}}
  .omega-indicator{position:absolute;right:-7px;top:-7px;width:11px;height:11px;border:2px solid #142331;border-radius:50%;background:#ffe5a0;box-shadow:0 0 6px #ffd68f;display:none;pointer-events:none}
  .omega-launch:is([data-omega-unread=true],[data-omega-state=unread]) .omega-indicator{display:block}
  .dock[data-layout=header].has-omega{flex-direction:row;align-items:flex-start}
  .dock[data-layout=header].has-omega .dock-items{min-width:0;width:auto;flex:1 1 auto}
  .dock[data-layout=header] .omega-slot{margin-top:-11px;margin-bottom:-11px}
  @media(max-width:1500px){.dock[data-layout=header] .omega-slot{margin-top:-13px;margin-bottom:-13px}}
  .dock[data-layout=launcher].has-omega.expanded .dock-items{max-height:calc(100dvh - 128px)}
  @media(prefers-reduced-motion:reduce){.omega-launch{transition:none}.omega-launch .omega-well::before,.omega-launch .omega-well::after{animation:none!important}}
  .di .nd{position:absolute;left:6px;top:6px;width:9px;height:9px;border-radius:50%;background:#ef4444;border:2px solid #fff}
  .alrpin{position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:2147483000;display:none;gap:6px}
  .alrpin.show{display:flex}
  .alrpin .pi{position:relative}
  .alrpin .ai{width:26px;height:26px;border-radius:50%;background:#dc2626;color:#fff;font-size:14px;font-weight:900;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(220,38,38,.45);cursor:default}
  .alrpin .pi.al .ai{background:#ea580c;box-shadow:0 2px 8px rgba(234,88,12,.45)}
  .alrpin .at{display:none;position:absolute;top:32px;left:50%;transform:translateX(-50%);white-space:nowrap;background:#7f1d1d;color:#fff;font-size:12.5px;font-weight:700;padding:7px 11px;border-radius:10px;box-shadow:0 8px 24px rgba(15,23,42,.3)}
  .alrpin .pi:hover .at{display:block}
  .alrb{display:flex;align-items:flex-start;gap:8px;background:#fef2f2;border:1.5px solid #f87171;color:#991b1b;border-radius:12px;padding:8px 11px;margin:0 0 12px;font-size:12.5px;font-weight:700;line-height:1.4}
  .alrb .ai{flex:none;width:20px;height:20px;border-radius:50%;background:#dc2626;color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center}
  .lock{position:fixed;inset:0;z-index:2147483003;background:rgba(15,23,42,.55);display:none;align-items:center;justify-content:center}
  .lock.show{display:flex}
  .lk{background:#fff;color:#0f172a;border-radius:18px;padding:22px 24px;max-width:420px;box-shadow:0 24px 64px rgba(15,23,42,.35);font-size:14px;line-height:1.5}
  .lk b{display:block;font-size:16px;margin-bottom:6px} .lk p{margin:0 0 14px;color:#334155}
  .cont{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1.5px solid #e2e8f0;background:#fff;border-radius:12px;padding:10px 12px;margin:0 0 7px;cursor:pointer;color:#0f172a}
  .cont:hover{border-color:#818cf8} .cont.on{border-color:#6366f1;background:linear-gradient(135deg,rgba(14,165,163,.08),rgba(99,102,241,.12))}
  .cont .ci{font-size:22px} .cont .ct{flex:1;display:flex;flex-direction:column;gap:3px;min-width:0} .cont .ct b{font-size:13.5px} .cont .ct>span{font-size:12px;color:#475569}
  .cont .ck{font-size:16px;font-weight:800;color:#4f46e5;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#eef2ff;flex:none}
  .cont.on .ck{background:#4f46e5;color:#fff}
  .cbtns{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:4px}
  .ftnote{flex-basis:100%;font-size:12.5px;font-weight:600;color:#166534;background:#dcfce7;border-radius:10px;padding:7px 10px}
  .wrap{position:fixed;inset:0;z-index:2147483001;pointer-events:none}
  .shade{position:absolute;inset:0;background:rgba(15,23,42,.18);opacity:0;transition:opacity .25s}
  .panel{position:absolute;top:12px;right:12px;bottom:12px;width:min(560px,calc(100vw - 24px));background:#f8fafc;border-radius:20px;
    box-shadow:0 24px 64px rgba(15,23,42,.28);display:flex;flex-direction:column;overflow:hidden;transform:translateX(110%);transition:transform .3s cubic-bezier(.2,.8,.2,1);color:#0f172a}
  .open .panel{transform:none;pointer-events:auto} .open .shade{opacity:1;pointer-events:auto}
  .hd{padding:16px 18px;background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff;display:flex;align-items:center;gap:12px}
  .hd h1{margin:0;font-size:17px;font-weight:700;flex:1} .hd small{display:block;font-weight:500;opacity:.85;font-size:12px;margin-top:2px}
  [data-clinical-sync]{flex:none}
  [data-clinical-sync][hidden]{display:none}
  .pnow .link[data-clinical-sync]{font-size:18px;line-height:1}
  [data-clinical-sync]:disabled{opacity:.5;cursor:wait}
  .x{border:0;background:rgba(255,255,255,.18);color:#fff;width:32px;height:32px;border-radius:10px;font-size:18px;cursor:pointer}
  .x:hover{background:rgba(255,255,255,.3)}
  .body{flex:1;overflow:auto;padding:14px 14px 6px}
  .sec{margin-bottom:14px} .sec>h2{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin:4px 4px 8px;font-weight:700}
  .card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px;margin-bottom:10px;box-shadow:0 1px 2px rgba(15,23,42,.04)}
  .ch{display:flex;align-items:center;gap:8px;margin-bottom:8px} .ch .ti{font-weight:700;font-size:14px;flex:1}
  .offc{padding:8px 12px} .offc .ch{margin-bottom:0} .offc .ti{color:#94a3b8;font-weight:600} .offc .em{filter:grayscale(1);opacity:.6} .ch .tg{flex:none}
  .ch .em{font-size:18px} .del{border:0;background:#f1f5f9;color:#64748b;border-radius:8px;width:26px;height:26px;cursor:pointer}
  .del:hover{background:#fee2e2;color:#b91c1c}
  .svc{display:flex;gap:8px;align-items:flex-start;font-size:12.5px;padding:6px 2px;border-bottom:1px dashed #e2e8f0}
  .svc:last-child{border:0} .svc .cd{font-family:ui-monospace,Consolas,monospace;color:#475569;white-space:nowrap}
  .svc .nm{flex:1;color:#1e293b}
  .row{display:grid;grid-template-columns:118px 1fr;gap:8px;align-items:center;margin:7px 0}
  .row>label{font-size:12px;color:#475569;font-weight:600}
  select,input[type=text],input[type=number],.pr-sg input[type=date],.pr-sg input[type=time],textarea{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:7px 9px;font-size:13px;background:#fff;color:#0f172a;outline:none}
  select:focus,input:focus,textarea:focus{border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.15)}
  textarea{min-height:58px;resize:vertical;line-height:1.4}
  .seg{display:flex;flex-wrap:wrap;gap:4px;background:#f1f5f9;padding:3px;border-radius:10px}
  .seg button,.chip{border:0;background:transparent;padding:6px 10px;border-radius:8px;font-size:12.5px;cursor:pointer;color:#334155;font-weight:600}
  .seg button.on{background:#fff;color:#4338ca;box-shadow:0 1px 3px rgba(15,23,42,.15)}
  .chips{display:flex;flex-wrap:wrap;gap:5px} .chip{background:#f1f5f9;border:1px solid transparent}
  .chip.on{background:#eef2ff;border-color:#a5b4fc;color:#4338ca}
  .tg{position:relative;width:40px;height:22px;border-radius:22px;background:#cbd5e1;border:0;cursor:pointer;transition:background .2s}
  .tg::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .2s}
  .tg.on{background:#6366f1} .tg.on::after{left:21px}
  .teeth{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
  .tchip{background:#ecfeff;color:#0e7490;border:1px solid #a5f3fc;border-radius:8px;padding:3px 8px;font-size:12.5px;font-weight:700}
  .link{border:0;background:none;color:#4f46e5;font-weight:600;font-size:12.5px;cursor:pointer;padding:3px 4px}
  .formula{margin:6px 0 10px;padding:10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px}
  .fh{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
  .fl{font-size:12px;font-weight:700;color:#475569} .fs{font-size:13px;font-weight:700;color:#4338ca;flex:1}
  .jaw{display:flex;align-items:stretch;gap:0} .half{flex:1;display:grid;grid-template-columns:repeat(8,1fr);gap:3px}
  .milk .half{grid-template-columns:repeat(5,1fr)} .milk{margin-top:10px;padding-top:8px;border-top:1px dashed #cbd5e1}
  .mid{width:2px;background:#cbd5e1;margin:0 6px;border-radius:2px}
  .occl{height:2px;background:#cbd5e1;margin:5px 0;border-radius:2px}
  .tb{position:relative;height:32px;min-width:0;border-radius:9px;border:1.5px solid #e2e8f0;background:#fff;font-size:12.5px;font-weight:700;color:#64748b;cursor:pointer;transition:all .12s;padding:0}
  .tb:hover{border-color:#818cf8;color:#4338ca;transform:translateY(-1px)}
  .tb.on{background:linear-gradient(135deg,#0ea5a3,#6366f1);border-color:transparent;color:#fff;box-shadow:0 3px 10px rgba(79,70,229,.35)}
  .tsum{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-height:26px} .muted{color:#94a3b8;font-size:12.5px} .formula.mini{margin:6px 0 2px;padding:8px} .formula.mini .tb{height:26px;font-size:11.5px}
  .tb.miss{background:#f1f5f9;color:#94a3b8;border-color:#e2e8f0} .tb.impl{color:#7c3aed;border-color:#ddd6fe}
  .tb.dv{border:1.5px dashed #818cf8;background:#eef2ff;color:#4338ca}
  .tb.svc::after{content:"";position:absolute;bottom:3px;left:50%;transform:translateX(-50%);width:12px;height:3px;border-radius:3px;background:#06b6d4}
  .tb.on.svc::after{background:#fff}
  .ff{display:flex;align-items:center;justify-content:space-between;margin-top:6px}
  .sdot{display:inline-block;width:12px;height:3px;border-radius:3px;background:#06b6d4;vertical-align:middle}
  .badge{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;padding:2px 8px;border-radius:20px;white-space:nowrap}
  .ok{background:#dcfce7;color:#166534} .warn{background:#fef3c7;color:#92400e} .bad{background:#fee2e2;color:#991b1b}
  .dot{width:7px;height:7px;border-radius:50%;background:currentColor}
  .tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:7px}
  .tile{position:relative;display:flex;align-items:center;gap:8px;text-align:left;border:1.5px solid #e2e8f0;background:#fff;border-radius:12px;padding:9px 10px;cursor:pointer;transition:all .12s;color:#334155}
  .tile:hover{border-color:#818cf8;transform:translateY(-1px)}
  .tile.on{background:linear-gradient(135deg,rgba(14,165,163,.10),rgba(99,102,241,.14));border-color:#818cf8;color:#312e81}
  .ti-ic{font-size:18px} .ti-t{flex:1;font-size:12.5px;font-weight:700;line-height:1.2}
  .ti-n{font-size:11px;font-weight:800;color:#fff;background:linear-gradient(135deg,#0ea5a3,#6366f1);border-radius:20px;padding:1px 7px}
  .ti-p{font-size:15px;color:#94a3b8;font-weight:700}
  .ti-s{position:absolute;bottom:-7px;right:8px;font-size:9.5px;font-weight:700;background:#fff;border:1px solid #c7d2fe;color:#4338ca;border-radius:10px;padding:0 6px}
  .tsel{flex:1;width:auto;font-weight:700;font-size:14px;border:1.5px solid transparent;background:#f8fafc;padding:5px 8px;border-radius:9px;cursor:pointer}
  .tsel:hover{border-color:#c7d2fe}
  .add{display:flex;flex-wrap:wrap;gap:6px}
  .note{font-size:12.5px;line-height:1.45;color:#1e293b;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px}
  .subh{margin:14px 0 4px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#6366f1;font-weight:800}
  .pt{margin:8px 0;padding:10px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc}
  .pt-h{font-size:12px;font-weight:700;color:#475569;margin-bottom:6px}
  .pt-r{display:flex;align-items:flex-end;gap:6px;padding:6px 0;border-top:1px dashed #e2e8f0} .pt-r:first-of-type{border-top:0}
  .pt-r .tchip{margin-bottom:6px}
  .pt-f{flex:1;display:flex;flex-direction:column;gap:2px;min-width:0} .pt-f:nth-of-type(1){flex:1.8} .pt-t{flex:1.2} .pt-t input{padding:6px;font-size:12.5px} .pt-f span{font-size:10.5px;color:#64748b;font-weight:600}
  .pt-f select{padding:6px 6px;font-size:12.5px} .pt-f select:disabled{background:#f1f5f9;color:#94a3b8}
  select.need{border-color:#fca5a5;background:#fff7f7}
  .morebtn{display:block;width:100%;margin-top:6px;border:1px dashed #cbd5e1;background:#f8fafc;color:#475569;border-radius:10px;padding:7px;font-size:12.5px;font-weight:600;cursor:pointer}
  .morebtn:hover{background:#eef2ff;color:#4338ca;border-color:#a5b4fc}
  .addb{border:1px dashed #a5b4fc;background:#fff;color:#4338ca;border-radius:10px;padding:7px 11px;font-size:12.5px;font-weight:600;cursor:pointer}
  .addb:hover{background:#eef2ff}
  .tabs{display:flex;gap:4px;background:#e2e8f0;padding:3px;border-radius:12px;margin-bottom:10px}
  .tabs button{flex:1;border:0;background:transparent;border-radius:9px;padding:7px;font-weight:700;font-size:12.5px;color:#475569;cursor:pointer}
  .tabs button.on{background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.12)}
  .pf{margin-bottom:9px} .pf .lb{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#334155;margin-bottom:4px}
  .pf .lb .sp{flex:1} .pf .rs{border:0;background:none;color:#64748b;cursor:pointer;font-size:12px}
  .iss{font-size:12.5px;display:flex;flex-direction:column;gap:5px}
  .iss div{display:flex;gap:7px;align-items:flex-start;padding:7px 9px;border-radius:10px}
  .ft{padding:12px 14px;background:#fff;border-top:1px solid #e2e8f0;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
  .btn{border:0;border-radius:12px;padding:11px 16px;font-weight:700;font-size:13.5px;cursor:pointer}
  .pri{flex:1;background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff;box-shadow:0 6px 18px rgba(79,70,229,.3)}
  .pri:disabled{background:#cbd5e1;box-shadow:none;cursor:not-allowed}
  .sec2{background:#f1f5f9;color:#334155} .sec2:hover{background:#e2e8f0}
  .empty{text-align:center;padding:26px 10px;color:#475569;font-size:13.5px}
  .toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%) translateY(20px);opacity:0;z-index:2147483002;padding:11px 16px;border-radius:12px;
    font-size:13.5px;font-weight:600;box-shadow:0 10px 30px rgba(15,23,42,.25);transition:all .25s;pointer-events:none}
  .toast.show{opacity:1;transform:translateX(-50%) translateY(0)}
  .hint{font-size:11.5px;color:#64748b;margin:2px 4px 0}
  .ftab{overflow-x:auto} .ftab table{font-size:10.5px;color:#0f172a} .ftab td{padding:1px 2px!important;min-width:0!important} .ftab p{margin:6px 0 0;font-size:11.5px}
  .auto{font-size:10.5px;color:#15803d;font-weight:600}
  .hseg{margin-bottom:12px} .hseg button{flex:1}
  .hmk{display:flex;align-items:center;gap:10px;justify-content:space-between;font-size:13px;color:#334155} .hmk .btn{flex:none;padding:8px 14px}
  .hsrch{display:flex;align-items:center;gap:8px;margin:0 0 8px} .hsrch input{flex:1} .hsrch .hint{white-space:nowrap}
  .hlist{display:flex;flex-direction:column;gap:6px}
  .he.k-ther{background:rgba(34,197,94,.07);border-left:4px solid rgba(34,197,94,.45)} .he.k-surg{background:rgba(239,68,68,.06);border-left:4px solid rgba(239,68,68,.4)}
  .he.k-ortho{background:rgba(59,130,246,.07);border-left:4px solid rgba(59,130,246,.45)} .he .hphotos{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,95px),1fr));gap:5px;margin:4px 0 9px;max-width:330px}
  .hphotos button{position:relative;max-width:108px;aspect-ratio:4/3;width:100%;padding:0;overflow:hidden;border:1px solid #d5dee8;border-radius:6px;background:#eff3f7;cursor:pointer}
  .hphotos img{width:100%;height:100%;object-fit:contain}
  .hphotos span{position:absolute;bottom:2px;left:2px;background:#334155;color:white;border-radius:3px;padding:1px 3px;font-size:10px}
  .hbody{background:#fff}
  .hkf{display:flex;flex-wrap:wrap;gap:5px;margin:0 0 8px}
  .hkc{display:inline-flex;align-items:center;gap:6px;border:1.5px solid #e2e8f0;background:#fff;color:#334155;border-radius:20px;padding:4px 11px;font-size:12px;font-weight:700;cursor:pointer}
  .hkc i{width:9px;height:9px;border-radius:50%} .hkc.k-ther i{background:rgba(34,197,94,.7)} .hkc.k-surg i{background:rgba(239,68,68,.65)} .hkc.k-ortho i{background:rgba(59,130,246,.7)}
  .hkc.on{border-color:#818cf8;background:#eef2ff;color:#3730a3}
  .he{background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden} .he.open{border-color:#a5b4fc;box-shadow:0 4px 14px rgba(79,70,229,.12)}
  .hr{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:0;background:transparent;padding:9px 11px;cursor:pointer;color:#0f172a}
  .hr:hover{background:#f8fafc} .he.open .hr{background:linear-gradient(135deg,rgba(14,165,163,.07),rgba(99,102,241,.10))}
  .hdt{flex:none;width:76px;font-size:12.5px;font-weight:700;color:#334155;display:flex;flex-direction:column;line-height:1.25} .hdt i{font-style:normal;font-weight:500;font-size:11px;color:#94a3b8}
  .htt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px} .htt b{font-size:13px;line-height:1.3} .htt span{font-size:11.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .hcur{flex:none;font-size:10.5px;font-weight:700;color:#4338ca;background:#eef2ff;border-radius:10px;padding:1px 7px}
  .hdoc{flex:none;max-width:120px;display:flex;align-items:center;gap:5px;font-size:11.5px;color:#475569;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .hdd{flex:none;width:9px;height:9px;border-radius:50%}
  .hcv{flex:none;color:#94a3b8;font-size:12px}
  .hbody{padding:4px 12px 12px;border-top:1px solid #eef2f7}
  .vlist .he{border-left:4px solid #e2e8f0} .vlist .htt b{white-space:normal}
  .vbar{display:flex;align-items:center;gap:8px;background:#f0fdfa;border:1.5px solid #99f6e4;border-radius:12px;padding:7px 10px;margin:0 0 10px;font-size:12.5px;color:#134e4a}
  .vbar.old{background:#fff7ed;border-color:#fdba74;color:#7c2d12} .vbi{font-size:16px} .vbt{flex:1;min-width:0;line-height:1.35} .vbw{font-size:11.5px;font-weight:700;color:#c2410c}
  .vbb{border:0;border-radius:9px;padding:6px 10px;font-size:12px;font-weight:700;color:#fff;background:linear-gradient(135deg,#0ea5a3,#6366f1);cursor:pointer;white-space:nowrap} .vbb:disabled{opacity:.5}
  .btn.phf{flex:none;background:#1e293b;color:#fff;box-shadow:0 4px 12px rgba(15,23,42,.25)} .btn.phf:hover{background:#0f172a}
  .btn.ic{flex:none;min-width:42px;height:42px;padding:0 10px;font-size:17px;display:inline-flex;align-items:center;justify-content:center;gap:4px} .btn.ic small{font-size:11.5px;font-weight:800}
  .ftsp{flex:1} .ft:has(.ftsp) .pri{flex:none}
  .ft:has(#svcdiary):has(#svcadd){flex-wrap:nowrap;gap:5px;padding:10px 12px}
  .ft:has(#svcdiary):has(#svcadd) .btn{padding:9px 11px;font-size:12.5px;white-space:nowrap}
  .ft:has(#svcdiary):has(#svcadd) .btn.ic{min-width:34px;height:36px;padding:0 6px;font-size:15.5px}
  .ft:has(#svcdiary):has(#svcadd) .ftsp{min-width:2px}
  .vlist .he{position:relative} .vph{position:absolute;right:8px;bottom:6px;border:1px solid #c7d2fe;background:#eef2ff;color:#3730a3;border-radius:8px;font-size:11px;font-weight:700;padding:1px 6px;cursor:pointer} .vph:hover{background:#e0e7ff}
  .hsec{margin-top:9px} .hl{font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#6366f1;font-weight:800;margin-bottom:3px}
  .hv{font-size:13px;line-height:1.5;color:#1e293b} .hv p{margin:0 0 4px} .hv table{border-collapse:collapse}
  .hbody textarea{min-height:44px}
  .hbtn{display:flex;align-items:center;gap:8px;margin-top:12px;flex-wrap:wrap} .hbtn .sp{flex:1} .hbtn .btn{padding:8px 14px;font-size:12.5px} .hbtn .pri{flex:none}
  `;

  let host, root, wrap, isOpen = false;

  function mount() {
    if (host) return;
    host = document.createElement('div'); host.id = 'sqns-medzapis';
    document.body.appendChild(host);
    root = host.attachShadow({ mode: 'open' });
    globalThis.SQNSMZ_GENERAL?.track(root);
    root.innerHTML = '<style>' + CSS + ((globalThis.SQNSMZ_SVCVIEW || {}).css || '') + ((globalThis.SQNSMZ_PLANVIEW || {}).css || '') + ((globalThis.SQNSMZ_PRINT || {}).css || '') + ((globalThis.SQNSMZ_RECS || {}).css || '') + ((globalThis.SQNSMZ_FORMULA || {}).css || '') + ((globalThis.SQNSMZ_PREP || {}).css || '') + ((globalThis.SQNSMZ_PLANEXEC || {}).css || '') + (DOCS() ? DOCS().css : '') + (PATV() ? PATV().css : '') + (globalThis.SQNSMZ_GENERAL?.css || '') + (globalThis.SQNSMZ_PREFS?.css || '') + '</style>' +
      '<div class="strip" id="strip"></div><div class="alrpin" id="alrpin"></div><div class="dock" id="dock" data-layout="side"><div class="omega-slot" id="omega-slot" hidden><button class="omega-launch" type="button" data-dk="assistant" aria-label="Омега" title="Омега" aria-expanded="false"><span class="omega-well"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9v2m3-4v6m4-10v14m4-10v6m3-4v2"/></svg><i class="omega-indicator" aria-hidden="true"></i></span></button></div><button class="di dock-launch" type="button" aria-expanded="false" aria-controls="dock-items"><span class="ic" aria-hidden="true">☰</span><span>Помощник</span></button><div class="dock-items" id="dock-items"></div></div><div class="dpop" id="dpop"></div>' +
      '<div class="wrap" id="wrap"><div class="shade" id="shade"></div><div class="panel" id="panel"></div></div>' +
      '<div class="toast" id="toast"></div><div class="lock" id="lock"></div>';
    wrap = root.getElementById('wrap');
    root.getElementById('shade').onclick = () => closePanel();
    root.getElementById('dock').addEventListener('click', (e) => {
      const b = e.target.closest('[data-dk], .dock-launch');
      if (!b) return;
      e.stopPropagation();
      if (b.classList.contains('dock-launch')) {
        const open = !dockExpanded;
        if (popOpen) togglePop(false);
        expandDock(open);
      } else {
        if (b.dataset.dk !== 'doc') expandDock(false);
        dockAction(b.dataset.dk);
      }
    });
    DOCK_HTML = ''; renderDock(); renderPopIfOpen();
  }
  // Открыть панель на нужной вкладке. Без указания: в визите нет услуг → «Услуги», есть → «Медзапись».
  function openPanel(v) { checkPage(); buildInitialState(); togglePop(false); HVIEW = null; HOPEN = null; HEDIT = null; HK = '';
    if ((v === 'prim' || v === 'fview') && PRIMV()) { VIEW = v; if (PRIMV().fresh()) PRIMV().reload(SVC_API); }
    else if (v === 'plan' && PLANV()) VIEW = 'plan';
    else if (v === 'ticket') VIEW = v;
    else if (v === 'print' && PRINTV()) { VIEW = 'print'; globalThis.SQNSMZ_RECS?.refresh?.(); }
    else if (v === 'prep' && PREPV()) VIEW = 'prep';
    else if (v === 'pat' && PATV()) VIEW = 'pat';
    else if (SVCV()) VIEW = v === 'svc' || v === 'diary' ? v : (S.services.length ? 'diary' : 'svc');
    showPanel(); }
  function showPanel() { render(); wrap.classList.add('open'); isOpen = true; }
  function closePanel() {
    wrap.classList.remove('open');
    isOpen = false;
    if (VIEW === 'ticket') globalThis.SQNSMZ_TICKET.leave();
    if (VIEW === 'printSettings') PRINTV()?.leave();
    if (VIEW === 'recSettings') globalThis.SQNSMZ_RECS?.leaveSettings?.();
    if (VIEW === 'print') globalThis.SQNSMZ_RECS?.closeAll?.();
  }
  function openPrintSettings() {
    togglePop(false);
    VIEW = 'printSettings';
    PRINTV().openSettings(SVC_API);
    showPanel();
  }
  function openRecSettings() {
    togglePop(false);
    VIEW = 'recSettings';
    globalThis.SQNSMZ_RECS?.openSettings?.(SVC_API);
    showPanel();
  }
  function backToGeneralSettings() {
    closePanel();
    DOCS().POP.edit = 'general';
    DOCS().POP.general = '';
    togglePop(true);
    root.getElementById('dpop').querySelector('[data-general-print]')?.focus();
  }

  /* ---- боковые кнопки: врач, Первичный приём, Услуги, Медзапись, План, Печать ---- */
  const DOCS = () => globalThis.SQNSMZ_DOCTORS || null;
  const tplAllowed = (t) => !DOCS() || DOCS().allowedPos(t.position);   // шаблоны дневника по разделам врача
  let DOCK_HTML = '', popOpen = false, dockExpanded = false, dockLayout = 'side';
  function expandDock(open) {
    dockExpanded = open;
    const d = root && root.getElementById('dock');
    if (!d) return;
    d.classList.toggle('expanded', open);
    const trigger = d.querySelector('.dock-launch');
    trigger.setAttribute('aria-expanded', String(open));
    trigger.firstElementChild.textContent = open ? '×' : '☰';
  }
  function dockState() {   // красные точки: что ещё не сделано в открытом визите
    const out = { diary: false };
    try {
      if (!document.querySelector('[ng-controller="VisitFormController"]')) return out;
      // визит без услуг бывает нормой (ортопедия с оплатой в конце) — точку ставим только на пустой дневник
      const c = getCtx(); out.diary = !c || jEmpty(c.j);
    } catch (e) { /* */ }
    return out;
  }
  function renderDock() {
    const D = root && root.getElementById('dock'); if (!D) return;
    const st = dockState(), cur = DOCS() ? DOCS().current() : null, ok = (f) => !DOCS() || DOCS().allowed(f);
    let doc = '';
    if (cur) {
      if (cur.mode === 'doc') doc = '<button class="di doc" style="--c:' + esc(cur.doc.color) + '" data-dk="doc" title="Сменить врача (Alt+D)"><span class="av">' + esc(cur.ini) + '</span><span>' + esc(cur.name) + '</span><span class="cv">▾</span></button>';
      else if (cur.mode === 'login') doc = '<button class="di doc warn" data-dk="doc"><span class="av">→</span><span>' + esc(cur.text) + '</span><span class="cv">▾</span></button>';
      else if (cur.mode !== 'none') doc = '<button class="di doc gray" data-dk="doc" title="Врачи (Alt+D)"><span class="av">' + (cur.mode === 'wait' ? '…' : '?') + '</span><span>' + esc(cur.text) + '</span><span class="cv">▾</span></button>';
    }
    const it = (k, ic, t, dot, extra, num) => '<button class="di' + (extra || '') + '" data-dk="' + k + '">' + (num ? '<span class="nb">' + num + '</span>' : dot ? '<span class="nd"></span>' : '') + '<span class="ic">' + ic + '</span><span>' + t + '</span>' +  '</button>';
    const prepN = PREPV() && ok('prep') ? PREPV().count() : 0;
    // «Пациент»: инициалы открытого пациента или «Пациент не выбран» (patients.js)
    let pat = '';
    if (PATV()) { const pc = PATV().current();
      pat = pc ? '<button class="di doc pat" data-dk="pat" title="Пациенты — поиск, открыть карточку (Alt+P)"><span class="av">' + esc(pc.ini) + '</span><span>' + esc(pc.name) + '</span><span class="cv">▾</span></button>'
        : '<button class="di doc pat none" data-dk="pat" title="Пациенты — поиск, открыть карточку (Alt+P)"><span class="av">?</span><span>Пациент не выбран</span><span class="cv">▾</span></button>'; }
    const layout = DOCS() && DOCS().dockLayout ? DOCS().dockLayout(cur && cur.doc && cur.doc.dockLayout) : 'side';
    if (layout !== dockLayout) { dockLayout = layout; expandDock(false); }
    const assistant = location.origin === 'https://app2.sqns.ru' && /^\/admin(?:\/|$)/.test(location.pathname) && cur?.mode !== 'login';
    root.getElementById('omega-slot').hidden = !assistant;
    D.classList.toggle('has-omega', assistant);
    const h = cur && cur.mode === 'login' ? doc : doc + pat + (globalThis.SQNSMZ_RECEPTION ? it('reception', '🕘', 'Приём') : '') + (SCHV() ? it('sched', '📅', 'Запись') : '') + (globalThis.SQNSMZ_TICKET ? it('ticket', '🎫', 'Талон') : '') + (PRIMV() && ok('prim') ? it('prim', '🩺', 'Первичный приём') + it('fview', '🦷', 'Зубная формула') : '') + (SVCV() ? it('svc', '🧾', 'Визит') : '') + it('diary', '📝', 'Медзапись', st.diary) + (ok('plan') ? it('plan', '📋', 'План') : '') + (ok('print') && PRINTV() ? it('print', '🖨️', 'Печать') : '') + (PHV() ? it('photo', '📷', 'Фото') : '') + (PREPV() && ok('prep') ? it('prep', '🗂️', 'Подготовка', false, '', prepN) : '');
    if (h !== DOCK_HTML) {
      const items = root.getElementById('dock-items');
      items.innerHTML = h;
      DOCK_HTML = h;
    }
    if (D.dataset.layout !== layout) D.dataset.layout = layout;
    if (popOpen) positionDoctorPop();
    D.classList.toggle('pin', popOpen);
    const S2 = root.getElementById('strip');
    if (cur && cur.mode === 'doc') { S2.style.background = cur.doc.color; S2.classList.add('show'); } else S2.classList.remove('show');
  }
  function renderPopIfOpen() {
    const P = root && root.getElementById('dpop'); if (!P || !DOCS()) return;
    P.classList.toggle('show', popOpen);
    if (popOpen) {
      if (DOCS().POP.edit !== 'general' || DOCS().POP.general !== 'server' || !P.querySelector('[data-server-form]')) {
        P.innerHTML = DOCS().renderPop(); DOCS().bindPop(P);
      }
      positionDoctorPop();
    } else {
      P.style.cssText = '';
    }
  }
  function positionDoctorPop() {
    const p = root.getElementById('dpop'), d = root.getElementById('dock');
    const b = d.querySelector('[data-dk="doc"]');
    if (!b) return;
    const r = b.getBoundingClientRect(), width = Math.min(340, innerWidth - 16);
    const mode = d.dataset.layout;
    if (mode === 'side') {
      p.style.cssText = '';
      const w = Math.max(b.offsetWidth, ...[...root.getElementById('dock-items').children].map((el) => el.offsetWidth));
      p.style.right = (w + 10) + 'px';
      return;
    }
    const anchor = mode === 'launcher' ? d.querySelector('.dock-launch').getBoundingClientRect() : r;
    const top = mode === 'header' ? anchor.bottom + 5 : Math.min(anchor.top, innerHeight / 3);
    const left = Math.min(innerWidth - width - 8, Math.max(8, (mode === 'header' ? anchor.right : anchor.left) - width));
    Object.assign(p.style, { top: top + 'px', left: left + 'px', right: 'auto', width: width + 'px', maxHeight: Math.max(80, innerHeight - top - 8) + 'px', transition: 'none' });
    if (mode === 'launcher') expandDock(false);
  }
  function togglePop(v) { popOpen = v == null ? !popOpen : v; if (!popOpen && DOCS()) { DOCS().POP.edit = null; DOCS().POP.section = ''; globalThis.SQNSMZ_PREFS?.clearDraft?.(); } renderPopIfOpen(); renderDock(); }
  function dockAction(k) {
    if (k === 'assistant') return; // Real dock click is handled by the isolated GM bridge.
    if (k === 'doc') { if (!DOCS()) return; if (isOpen) closePanel(); togglePop(); return; }
    togglePop(false);
    if (k === 'ticket') { if (isOpen && VIEW === 'ticket') closePanel(); else globalThis.SQNSMZ_TICKET.open(); return; }
    if (k === 'reception') {
      schedInit(); togglePop(false);
      globalThis.SQNSMZ_RECEPTION.toggle({
        card: id => PATV().openCard(id, { toast }),
        create: (q, saved) => PATV().addNew({ toast, closePanel }, q, saved),
        allowed: key => !DOCS() || DOCS().allowed(key),
        prepCount: id => PREPV()?.patientCount(id),
        async patientPanel(id, key) {
          if (DOCS() && !DOCS().allowed(key)) return;
          if (!(await PATV().openCard(id, {toast}))) return;
          const tab = document.querySelector('a[href="#treatmentPlan"]');
          if (!tab) throw Error('Вкладка планов пациента недоступна');
          if (!tab.parentElement?.classList.contains('ui-state-active')) {
            if (key === 'plan') PLAN_FROM = tabsApi()?.now();
            tab.click();
          }
          for (let i=0; i<50 && PREPV()?.patientCount(id)==null; i++) await sleep(100);
          if (String(patId()) !== String(id) || PREPV()?.patientCount(id)==null) throw Error('Планы выбранного пациента ещё не загрузились');
          if (key === 'plan' && !PLANV()?.beginDraft(SVC_API,id)) throw Error('Не удалось открыть новый план лечения');
          openPanel(key);
        },
        async visit(id, existing) {
          if (!(await PATV().openCard(id, { toast }))) return null;
          document.querySelector('a[href="#caseHistory"]')?.click();
          for (let i = 0; i < 50 && !chScope(); i++) await sleep(100);
          if (!chScope() || String(patId()) !== String(id)) throw Error('История пациента ещё не открылась');
          openPanel('svc');
          if (existing) {
            if (!visitsAll(chScope()).some(v => String(v.id) === String(existing))) throw Error('Связанный визит отсутствует в истории пациента');
            await pickVisit(String(existing)); return existing;
          }
          return await newVisit(true);
        }
      }); return;
    }
    if (k === 'sched') { openSched(); return; }
    if (k === 'pat') { if (!PATV()) return; if (isOpen && VIEW === 'pat') closePanel(); else { PATV().enter(null); openPanel('pat'); } return; }
    // кнопки, которым нужен пациент: пациента на странице нет — сначала выбрать его, потом откроется нужное
    if (PATV() && NEED_PAT.includes(k) && !PATV().hasContext()) { PATV().enter(k); openPanel('pat'); return; }
    if (k === 'svc') { if (isOpen && VIEW === 'svc') closePanel(); else visitEntry(); return; }
    if (k === 'diary') { if (isOpen && VIEW === k) closePanel(); else openPanel(k); return; }
    if (k === 'prim' || k === 'fview') { if (!PRIMV() || (DOCS() && !DOCS().allowed('prim'))) return; if (isOpen && VIEW === k) closePanel(); else openPanel(k); return; }
    if (k === 'plan' && DOCS() && !DOCS().allowed('plan')) return;
    if (k === 'plan' && PLANV()) {
      const a = document.querySelector('a[href="#treatmentPlan"]');
      if (!a) { toast('Откройте карточку пациента', 'warn'); return; }
      if (isOpen && VIEW === 'plan') closePanel(); else { if (a.parentElement && !a.parentElement.classList.contains('ui-state-active')) { PLAN_FROM = tabsApi() ? tabsApi().now() : null; a.click(); } openPanel('plan'); }
      return;
    }
    if (k === 'plan') {   // plan.js не загружен — открываем «Планы лечения» в карточке пациента
      const a = document.querySelector('a[href="#treatmentPlan"]');
      if (a) { closePanel(); a.click(); toast('Открыты «Планы лечения»'); } else toast('Откройте карточку пациента', 'warn');
      return;
    }
    if (k === 'photo') { if (!PHV()) { toast('Модуль фото не загружен', 'warn'); return; } closePanel(); PHV().openAlbum(!!PATV() && !PATV().hasContext()); return; }
    if (k === 'prep') { if (!PREPV() || (DOCS() && !DOCS().allowed('prep'))) return; if (isOpen && VIEW === 'prep') closePanel(); else openPanel('prep'); return; }
    if (k === 'print') { if (DOCS() && !DOCS().allowed('print')) return; if (!PRINTV()) { toast('Модуль печати не загружен', 'warn'); return; }
      if (isOpen && VIEW === 'print') closePanel(); else openPanel('print'); }
  }
  const NEED_PAT = ['svc', 'diary', 'plan', 'prim', 'fview', 'prep'];
  const PATV = () => globalThis.SQNSMZ_PATIENTS || null;
  // после выбора пациента: открыть нужную вкладку карточки и выполнить нажатую кнопку
  async function afterPatient(k) {
    if (['svc', 'diary', 'prim', 'fview', 'prep', 'print', 'photo'].includes(k)) {
      const a = document.querySelector('a[href="#caseHistory"]');
      if (a && a.parentElement && !a.parentElement.classList.contains('ui-state-active')) a.click();
      for (let i = 0; i < 80 && !document.querySelector('[ng-controller="CaseHistory"]'); i++) await sleep(100);
      await sleep(300);
    }
    checkPage(); renderDock(); dockAction(k);
  }
  function lockTab(msg) {
    const L = root && root.getElementById('lock'); if (!L) return;
    if (!msg) { L.classList.remove('show'); return; }
    L.innerHTML = '<div class="lk"><b>Врач сменился</b><p>' + esc(msg) + ' Эта вкладка теперь тоже работает от его имени — несохранённое здесь уйдёт не от того врача.</p><button class="btn pri" id="lkre" style="width:100%">Обновить страницу</button></div>';
    L.classList.add('show'); L.querySelector('#lkre').onclick = () => location.reload();
  }
  function toast(msg, lvl) {
    const t = root.getElementById('toast'); t.textContent = msg; t.className = 'toast show ' + (lvl || 'ok');
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = 'toast ' + (lvl || 'ok'); }, 3200);
  }

  const badge = (lvl, text) => '<span class="badge ' + lvl + '"><span class="dot"></span>' + esc(text) + '</span>';

  function renderParam(b, pr) {
    const tpl = tplById(b.tpl); const v = b.params[pr.key]; const id = 'b' + b.uid + '.' + pr.key;
    if (pr.show && !pr.show(b.params)) return '';
    if (pr.adv && !b.showAdv && !b.auto[pr.key] && !b.touched[pr.key]) return '';
    if (pr.type === 'perTooth') return renderPerTooth(b, pr);
    if (pr.optionsFn) pr = Object.assign({}, pr, { options: pr.optionsFn(b, PAGE) || [] });
    if (pr.type === 'note') { const txt = pr.text(b, PAGE); return txt ? '<div class="row"><label>' + esc(pr.label) + '</label><div class="note">' + txt + '</div></div>' : ''; }
    if (pr.optionsFn && !pr.options.length) return '<div class="row"><label>' + esc(pr.label) + '</label><div>' + badge('warn', pr.emptyHint || 'нет данных') + '</div></div>';
    if (pr.type === 'heading') return '<div class="subh">' + esc(pr.label) + '</div>';
    let ctl = '';
    if (pr.type === 'select') ctl = '<select data-p="' + id + '">' + pr.options.map((o) => '<option value="' + esc(o.v) + '"' + (o.v === v ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('') + '</select>';
    else if (pr.type === 'seg') ctl = '<div class="seg">' + pr.options.map((o) => '<button data-seg="' + id + '" data-v="' + esc(o.v) + '" class="' + (o.v === v ? 'on' : '') + '">' + esc(o.l) + '</button>').join('') + '</div>';
    else if (pr.type === 'teethSub') ctl = b.teeth.length ? '<div class="chips">' + b.teeth.map((t) => '<button data-chip="' + id + '" data-v="' + esc(t) + '" class="chip ' + ((v || []).includes(t) ? 'on' : '') + '">' + fmtTooth(t) + '</button>').join('') + '</div>' : badge('warn', 'отметьте зубы в формуле');
    else if (pr.type === 'toothSet') {
      const val = (v || []).map(String), hl = new Set(((pr.hl && pr.hl(b, PAGE)) || []).map(String)), open = (b.tsOpen || {})[pr.key];
      const need = pr.need && pr.need(b, PAGE) && !val.length;
      const M = fMarks();
      const btn = (t) => { t = String(t); const L = tLabel(M, t); return '<button class="tb' + L.cls + (val.includes(t) ? ' on' : hl.has(t) ? ' dv' : '') + '" data-ts="' + id + '" data-t="' + t + '" title="' + t + '">' + L.txt + '</button>'; };
      const r = (a, z) => Array.from({ length: z }, (_, i) => a + i), half = (arr) => '<div class="half">' + arr.map(btn).join('') + '</div>';
      const row = (L, R) => '<div class="jaw">' + half(L) + '<div class="mid"></div>' + half(R) + '</div>';
      ctl = '<div class="tsum">' + (val.length ? '<span class="fs">' + val.slice().sort().map(fmtTooth).join(', ') + '</span>' : need ? badge('bad', pr.needText || 'укажите зубы') : '<span class="muted">не выбрано</span>') +
        ' <button class="link" data-tso="' + id + '">' + (open ? 'Свернуть' : val.length ? 'Изменить' : 'Выбрать') + '</button></div>' +
        (open ? '<div class="formula mini">' + row(r(11, 8).reverse(), r(21, 8)) + '<div class="occl"></div>' + row(r(41, 8).reverse(), r(31, 8)) + (pr.hlText && hl.size ? '<div class="ff"><span class="hint">пунктир — ' + esc(pr.hlText) + '</span></div>' : '') + (fCaption(M) ? '<div class="ff">' + fCaption(M) + '</div>' : '') + '</div>' : '');
    }
    else if (pr.type === 'chips') ctl = '<div class="chips">' + pr.options.map((o) => '<button data-chip="' + id + '" data-v="' + esc(o.v) + '" class="chip ' + ((v || []).includes(o.v) ? 'on' : '') + '">' + esc(o.l) + '</button>').join('') + '</div>';
    else if (pr.type === 'toggle') ctl = '<button class="tg ' + (v ? 'on' : '') + '" data-tg="' + id + '"></button>';
    else if (pr.type === 'number') ctl = '<input type="number" data-p="' + id + '" value="' + esc(v) + '" min="' + (pr.min || 0) + '" max="' + (pr.max || 99) + '" style="width:90px">';
    else ctl = '<input type="text" data-p="' + id + '" value="' + esc(v) + '" placeholder="' + esc(pr.placeholder || '') + '">';
    void tpl;
    return '<div class="row"><label>' + esc(pr.label) + (b.auto && b.auto[pr.key] ? '<br><span class="auto">● ' + esc(pr.autoText || 'из услуги') + '</span>' : '') + '</label><div>' + ctl + '</div></div>';
  }

  function hasFormula(tpl) { return tpl.needTeeth || tpl.teethFromOthers || tpl.teethOptional; }

  function ptRow(b, pr, t) {
    const store = b.params[pr.key] || (b.params[pr.key] = {});
    if (!store[t]) store[t] = pr.init ? pr.init(b, t) : {};
    return store[t];
  }
  function renderPerTooth(b, pr) {
    const rows = pr.rowsFor ? pr.rowsFor(b) : b.teeth;
    if (!rows.length) return '<div class="row"><label>' + esc(pr.label) + '</label><div>' + badge('warn', pr.emptyHint || 'отметьте зубы в формуле') + '</div></div>';
    let h = '<div class="pt"><div class="pt-h">' + esc(pr.label) + '</div>';
    rows.forEach((t) => {
      const row = ptRow(b, pr, t);
      h += '<div class="pt-r"><span class="tchip">' + fmtTooth(t) + '</span>' + pr.fields.map((f) => {
        if (f.type === 'text') return '<label class="pt-f pt-t"><span>' + esc(f.label) + '</span><input type="text" placeholder="' + esc(f.placeholder || '') + '" value="' + esc(row[f.key] || '') + '" data-pt="' + b.uid + '|' + pr.key + '|' + t + '|' + f.key + '"></label>';
        const opts = f.options(row) || [];
        const bad = !f.optional && !row[f.key];
        return '<label class="pt-f"><span>' + esc(f.label) + '</span><select class="' + (bad && opts.length ? 'need' : '') + '" data-pt="' + b.uid + '|' + pr.key + '|' + t + '|' + f.key + '"' + (opts.length ? '' : ' disabled') + '>' +
          '<option value="">' + (opts.length ? '—' : '…') + '</option>' +
          opts.map((o) => '<option value="' + esc(o.v) + '"' + (String(row[f.key]) === String(o.v) ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('') + '</select></label>';
      }).join('') + '</div>';
    });
    return h + '</div>';
  }

  function advLink(b) {
    const t = tplById(b.tpl);
    const hidden = (t.params || []).filter((pr) => pr.adv && (!pr.show || pr.show(b.params)) && !b.auto[pr.key] && !b.touched[pr.key]).length;
    if (!hidden && !b.showAdv) return '';
    return '<button class="morebtn" data-adv="' + b.uid + '">' + (b.showAdv ? '▴ Скрыть дополнительные' : '▾ Ещё параметры (' + hidden + ')') + '</button>';
  }

  // Формула пациента из SQNS поверх нашей сетки: отсутствующие — «0» серым, имплантаты — «И». Выбирать их всё равно можно.
  function fMarks() { if (S.plainFormula || !PAGE || !PAGE.formula || !C.formulaMarks) return null; try { return C.formulaMarks(PAGE.formula); } catch (e) { return null; } }
  function tLabel(M, t) { return !M ? { txt: t, cls: '' } : M.missing.includes(t) ? { txt: '0', cls: ' miss' } : M.implant.includes(t) ? { txt: 'И', cls: ' impl' } : { txt: t, cls: '' }; }
  function fCaption(M) {
    if (!PAGE || !PAGE.formula || !C.formulaMarks) return '';
    return S.plainFormula ? '<span class="hint">обычная формула · <button class="link" data-plainf="0">формула пациента</button></span>'
      : '<span class="hint">формула из карточки пациента' + (M && (M.missing.length || M.implant.length) ? ' (0 — нет зуба, И — имплантат)' : '') + ' · <button class="link" data-plainf="1">сброс</button></span>';
  }
  function renderTeeth(b) {
    const tpl = tplById(b.tpl);
    if (!hasFormula(tpl)) return '';
    const derived = tpl.teethFromOthers && !b.teeth.length ? blockTeeth(b) : [];
    const svcT = new Set(S.services.flatMap((s) => s.teeth));
    const M = fMarks();
    const btn = (t) => { t = String(t); const on = b.teeth.includes(t), dv = !on && derived.includes(t), L = tLabel(M, t);
      return '<button class="tb' + L.cls + (on ? ' on' : dv ? ' dv' : '') + (svcT.has(t) ? ' svc' : '') + '" data-tooth="' + b.uid + '" data-t="' + t + '" title="' + t + '">' + L.txt + '</button>'; };
    const half = (arr) => '<div class="half">' + arr.map(btn).join('') + '</div>';
    const r = (a, z) => Array.from({ length: z }, (_, i) => a + i);
    const row = (L, R) => '<div class="jaw">' + half(L) + '<div class="mid"></div>' + half(R) + '</div>';
    const sel = b.teeth.length ? b.teeth.map(fmtTooth).join(', ') : derived.length ? derived.map(fmtTooth).join(', ') + ' (как в блоках)' : '';
    let note = '';
    if (!b.teeth.length && !derived.length) {
      note = tpl.needTeeth ? badge('bad', 'выберите зубы') : '';
      if (b.hints.noTeeth && (tpl.needTeeth || b.hints.teethQty)) note = badge(tpl.needTeeth ? 'bad' : 'warn', 'в услуге зубы не указаны' + (b.hints.teethQty ? ' · кол-во ' + b.hints.teethQty : '') + ' — отметьте');
    } else if (b.hints.teethQty && b.teeth.length && b.hints.teethQty !== b.teeth.length) note = badge('warn', 'по услугам ' + b.hints.teethQty + ' шт., отмечено ' + b.teeth.length);
    return '<div class="formula"><div class="fh"><span class="fl">Зубы</span><span class="fs">' + esc(sel) + '</span>' + note +
      (b.teeth.length ? '<button class="link" data-clear="' + b.uid + '">Сбросить</button>' : '') + '</div>' +
      row(r(11, 8).reverse(), r(21, 8)) + '<div class="occl"></div>' + row(r(41, 8).reverse(), r(31, 8)) +
      (S.showMilk ? '<div class="milk">' + row([55, 54, 53, 52, 51, 0, 0, 0].filter(Boolean), r(61, 5)) + '<div class="occl"></div>' + row([85, 84, 83, 82, 81], r(71, 5)) + '</div>' : '') +
      (fCaption(M) ? '<div class="ff">' + fCaption(M) + '</div>' : '') +
      '<div class="ff"><button class="link" data-milk="1">' + (S.showMilk ? 'Скрыть молочные' : 'Молочные зубы') + '</button>' +
      (svcT.size ? '<span class="hint"><span class="sdot"></span> зуб есть в услугах</span>' : '') + '</div></div>';
  }

  // ---- вкладки панели: «Услуги» (svc-engine.js) и «Дневник» (медзапись) ----
  let VIEW = 'svc';
  const SVCV = () => globalThis.SQNSMZ_SVCVIEW || null;
  const SVC_API = {
    toast: (m, l) => toast(m, l), rerender: () => render(), rebuild: () => buildInitialState(),
    fmtTooth, marks: () => fMarks(), page: () => PAGE, freshPage: () => (PAGE = readPage()),
    gotoDiary: () => { VIEW = 'diary'; buildInitialState(); render(); },
  };
  const PLANV = () => globalThis.SQNSMZ_PLANVIEW || null;
  const PRINTV = () => globalThis.SQNSMZ_PRINT || null;
  const PRIMV = () => globalThis.SQNSMZ_FORMULA || null;
  const PREPV = () => globalThis.SQNSMZ_PREP || null;
  SVC_API.closePanel = () => closePanel();
  SVC_API.redock = () => renderDock();
  SVC_API.after = (k) => { afterPatient(k); };
  SVC_API.openPrep = () => { if (PREPV()) { VIEW = 'prep'; render(); } };
  SVC_API.backToVisit = () => { VIEW = 'svc'; render(); };
  SVC_API.openRecommendations = (scnId, params) => {
    globalThis.SQNSMZ_RECS?.refresh?.();
    let effScn = scnId;
    let effParams = params && typeof params === 'object' ? { ...params } : {};
    if (!effScn && Array.isArray(S?.blocks) && S.blocks.length) {
      const scenarios = S.blocks.map((b) => b && b.tpl).filter(Boolean);
      if (scenarios.length) {
        effScn = scenarios[0];
        effParams.scenarios = scenarios;
        for (const b of S.blocks) {
          const bp = b && b.params;
          if (!bp || typeof bp !== 'object') continue;
          for (const k of ['sinus', 'nkr', 'bone', 'memb', 'method']) {
            if (bp[k] != null && effParams[k] == null) effParams[k] = bp[k];
          }
        }
      }
    }
    const res = globalThis.SQNSMZ_RECS?.openForScenario?.(effScn, effParams, SVC_API, { returnTo: 'svc' });
    if (res && res.action === 'printed') return;
    VIEW = 'print';
    render();
  };
  // аллергии и инфекции из «Анамнеза» карточки (formula.js): значок на странице и строка вверху всех вкладок панели
  let ALR = { txt: '' };
  function alertsNow() { try { const P = PRIMV(); return P && P.alerts ? P.alerts() : null; } catch (e) { return null; } }
  function alertText(a) { if (!a) return ''; const p = []; if (a.al.length) p.push('Аллергия: ' + a.al.join(', ')); if (a.inf.length) p.push(a.inf.join(', ')); return p.join(' · '); }
  function alertBar() { const t = alertText(alertsNow()); return t ? '<div class="alrb"><span class="ai">!</span><span>' + esc(t) + '</span></div>' : ''; }
  function renderAlertPin() {
    const el = root && root.getElementById('alrpin'); if (!el) return;
    // «А» — аллергии, «!» — инфекции; текст — только при наведении
    const a = document.querySelector('[ng-controller="VisitFormController"], [ng-controller="TreatmentPlanTab"], [ng-controller="ClientMedicalCardFormController"]') ? alertsNow() : null;
    const al = a && a.al.length ? 'Аллергия: ' + a.al.join(', ') : '', inf = a && a.inf.length ? a.inf.join(', ') : '', t = al + '|' + inf;
    if (t === ALR.txt) return;
    ALR.txt = t; el.classList.toggle('show', !!(al || inf));
    el.innerHTML = (al ? '<div class="pi al"><div class="ai">А</div><div class="at">' + esc(al) + '</div></div>' : '') + (inf ? '<div class="pi"><div class="ai">!</div><div class="at">' + esc(inf) + '</div></div>' : '');
  }
  SVC_API.alerts = () => alertsNow();
  SVC_API.openFormula = () => { if (PRIMV()) { VIEW = 'fview'; render(); } };
  // вкладка «Подготовка» (prep.js): план подготовки к протезированию — терапия и хирургия по зубам
  function renderPrep(P) {
    const prevScroll = P.querySelector('.body') ? P.querySelector('.body').scrollTop : 0;
    const v = PREPV().render(SVC_API);
    P.innerHTML = '<div class="hd"><div style="font-size:26px">🗂️</div><h1>План подготовки<small>терапия и хирургия до протезирования · v' + ENGINE_VERSION + serverStatus() + '</small></h1>' +
      '<button class="x" id="close">×</button></div><div class="body">' + alertBar() + v.body + '</div><div class="ft">' + v.foot + '</div>';
    P.querySelector('#close').onclick = closePanel;
    PREPV().bind(P, SVC_API);
    const body = P.querySelector('.body'); if (body) body.scrollTop = prevScroll;
    renderDock();
  }
  // вкладка «Первичный приём» (formula.js): быстрая зубная формула и «Анамнез» карточки
  function renderPrim(P, mode) {
    const prevScroll = P.querySelector('.body') ? P.querySelector('.body').scrollTop : 0;
    const v = PRIMV().render(SVC_API, mode);
    P.innerHTML = '<div class="hd"><div style="font-size:26px">' + (mode === 'formula' ? '🦷' : '🩺') + '</div><h1>' + (mode === 'formula' ? 'Зубная формула<small>текущая формула пациента · просмотр, правка, печать' : 'Первичный приём<small>зубная формула и анамнез') + ' · v' + ENGINE_VERSION + serverStatus() + '</small></h1>' +
      '<button class="x" id="refresh" title="Перечитать формулу и карточку (несохранённое на схеме сбросится)">↻</button><button class="x" id="close">×</button></div><div class="body">' + alertBar() + v.body + '</div><div class="ft">' + v.foot + '</div>';
    P.querySelector('#close').onclick = closePanel;
    P.querySelector('#refresh').onclick = () => { PRIMV().reload(SVC_API); render(); toast('Формула и карточка перечитаны'); };
    PRIMV().bind(P, SVC_API);
    const body = P.querySelector('.body'); if (body) body.scrollTop = prevScroll;
  }
  // вкладка «Печать» (print.js): документы пациента и настройки печати
  function renderPrint(P, ticket = false) {
    if (ticket && globalThis.SQNSMZ_TICKET.isMounted(P)) return;
    const prevScroll = P.querySelector('.body') ? P.querySelector('.body').scrollTop : 0;
    const settings = VIEW === 'printSettings';
    const recSettings = VIEW === 'recSettings';
    const recsActive = !ticket && !recSettings && !settings && !!globalThis.SQNSMZ_RECS?.isActive?.();
    const v = ticket ? {body:'',foot:''} : recSettings ? globalThis.SQNSMZ_RECS.renderSettings() : settings ? PRINTV().renderSettings() : PRINTV().render(SVC_API);
    P.innerHTML = '<div class="hd"><div style="font-size:26px">' + (ticket ? '🎫' : (recSettings || recsActive) ? '📋' : '🖨️') + '</div><h1>' +
      (ticket ? 'Талоны<small>следующий визит' : recSettings ? 'Настройки рекомендаций<small>общие настройки' : settings ? 'Настройки печати<small>общие настройки' : recsActive ? 'Рекомендации<small>памятки и назначения' : 'Печать<small>документы и рекомендации') +
      ' · v' + ENGINE_VERSION + serverStatus() + '</small></h1>' +
      '<button class="x" id="close">×</button></div><div class="body">' + (settings || recSettings ? '' : alertBar()) + v.body + '</div>' +
      (v.foot || ticket ? '<div class="ft">' + v.foot + '</div>' : '');
    P.querySelector('#close').onclick = closePanel;
    if (ticket) globalThis.SQNSMZ_TICKET.mount(P);
    else if (recSettings) globalThis.SQNSMZ_RECS.bindSettings(P, {...SVC_API,back:backToGeneralSettings});
    else PRINTV().bind(P, settings ? {...SVC_API,back:backToGeneralSettings} : SVC_API);
    const body = P.querySelector('.body'); if (body) body.scrollTop = prevScroll;
  }
  // вкладка «План» (plan.js): план лечения из сценариев «Услуг»
  function renderPlan(P) {
    const prevScroll = P.querySelector('.body') ? P.querySelector('.body').scrollTop : 0;
    const v = PLANV().render(SVC_API);
    P.innerHTML = '<div class="hd"><div style="font-size:26px">📋</div><h1>План лечения<small>этапы из шаблонов услуг · v' + ENGINE_VERSION + serverStatus() + '</small></h1>' +
      '<button class="x" id="close">×</button></div><div class="body">' + alertBar() + v.body + '</div><div class="ft">' + v.foot + '</div>';
    P.querySelector('#close').onclick = closePanel;
    PLANV().bind(P, SVC_API);
    const body = P.querySelector('.body'); if (body) body.scrollTop = prevScroll;
  }
  function bindViews(P) {
    P.querySelectorAll('[data-view]').forEach((el) => el.addEventListener('click', (e) => { VIEW = e.currentTarget.dataset.view; buildInitialState(); render(); }));
  }
  /* =====================================================================
   *  6а. ВИЗИТЫ — список визитов пациента, выбор, новый визит (кнопка «Визит»)
   * ===================================================================== */
  // SQNS (scope CaseHistory, проба 30.11.2026): caseHistory.visits (новые первыми), selectedVisit, clickSelectVisit(v),
  // clickAddVisit() — новый визит сверху списка (не сохранён, id нет); оба через checkedClick (SQNS сам спросит про несохранённое)
  let VLIST = false, VBUSY = false;
  const VEMP = {}, VEMPL = {};
  function chScope() {
    const el = document.querySelector('[ng-controller="CaseHistory"]');
    for (let sc = el && scopeOf(el); sc; sc = sc.$parent) if (typeof sc.clickAddVisit === 'function' && sc.caseHistory) return sc;
    return null;
  }
  const vDate = (v) => { const d = v && v.date instanceof Date ? v.date : v && v.date ? new Date(String(v.date).replace(' ', 'T')) : null; return d && !isNaN(d) ? d : null; };
  const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const dmyS = (d) => (d ? String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear() : '—');
  const visitsAll = (ch) => ((ch && ch.caseHistory && ch.caseHistory.visits) || []).filter((v) => v && v.visible !== 0 && v.visible !== false);
  const vSvc = (v) => (v.visitItems || []).filter((it) => it && it.name && (!it.type || it.type === 'service'));
  const meEid = () => { try { return localStorage.getItem('currentEmployeeId'); } catch (e) { return null; } };
  // врач визита: из списка врачей скрипта, иначе ФИО из SQNS (только инициалы, кэш)
  function vDoc(v) {
    const id = v && v.employeeID; if (id == null) return null;
    const w = DOCS() && DOCS().who ? DOCS().who(id) : null; if (w) return w;
    if (VEMP[id]) return VEMP[id];
    if (!VEMPL[id]) VEMPL[id] = fetch('/admin/employee/getJson/id/' + id, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { const m = j && (j.model || j); const n = m ? String(m.initialsName || '').trim() : ''; const c = m ? String(m.color || '').replace(/^#/, '') : '';
        if (n) { VEMP[id] = { name: n, color: /^[0-9a-f]{6}$/i.test(c) ? '#' + c : null }; if (isOpen && VIEW === 'svc' && VLIST) render(); } }).catch(() => {});
    return null;
  }
  // вид визита по услугам: хирургия → ортопедия → терапия
  function vKind(v) {
    const C = vSvc(v).map((it) => normCode(it.name));
    if (C.some((c) => /^A16\.07\.(001|024|054|055|041|091|092|040|026|058|060|062)|^A16\.07\.06|^B01\.067/.test(c))) return 'surg';
    if (C.some((c) => /^A16\.07\.(003|004|005|006|023|033|035|036|037|038)|^A23\.07|^B01\.066/.test(c))) return 'ortho';
    if (C.length) return 'ther';
    return '';
  }
  // Короткое описание визита по услугам: «Лечение кариеса 1.6, 2.5 · Лечение пульпита 3.6». Анестезия, изоляция, швы и т. п.
  // не пишутся; приём врача — только если больше ничего не делали («Консультация ортопеда»). Правило: [код/название, подпись, вид]
  // вид: m — основное (с зубами), a — вспомогательное (показывается, только если основного нет), r — приём, x — не показывать
  const VSUM = [
    [/^B01\.003|^A02\.07\.001|^A16\.07\.025|^A16\.07\.097|^A11\.12\.009|^A16\.07\.082$|^B01\.064\.007|телемедицин|сошлифов|полиров/i, '', 'x'],
    [/^B01\.065\.001/, 'Консультация терапевта', 'r'], [/^B01\.065/, 'Приём терапевта', 'r'],
    [/^B01\.066\.001/, 'Консультация ортопеда', 'r'], [/^B01\.066/, 'Приём ортопеда', 'r'],
    [/^B01\.067\.001/, 'Консультация хирурга', 'r'], [/^B01\.067/, 'Приём хирурга', 'r'], [/^B01/, 'Приём', 'r'],
    [/снятие\s+швов/i, 'Снятие швов', 'm'],
    [/^A16\.07\.0(09|10)\b/, 'Лечение пульпита', 'm'], [/^A16\.07\.082\.00/, 'Перелечивание каналов', 'm'],
    [/^A16\.07\.008/, 'Пломбирование каналов', 'm'], [/^A16\.07\.030\.003/, 'Эндолечение (кальций)', 'm'], [/^A16\.07\.030|^A22\.07\.004/, 'Эндолечение', 'm'],
    [/^A16\.07\.091/, 'Снятие временной пломбы', 'a'], [/^A16\.07\.002\.009|временн\S*\s+пломб/i, 'Временная пломба', 'a'], [/^A16\.07\.092/, 'Трепанация', 'a'],
    [/^A16\.07\.002.*прокладк/i, '', 'x'], [/^A16\.07\.002.*icon/i, 'ICON', 'm'], [/^A16\.07\.002.*винир/i, 'Композитные виниры', 'm'],
    [/^A16\.07\.031/, 'Реставрация', 'm'], [/^A16\.07\.002/, 'Лечение кариеса', 'm'],
    [/^A16\.07\.051|^A22\.07\.002/, 'Профессиональная гигиена', 'm'], [/^A16\.07\.057/, 'Герметизация фиссур', 'm'], [/^A11\.07\.012/, 'Фторирование', 'm'],
    [/^A16\.07\.0(01|24)/, 'Удаление', 'm'],
    [/^A16\.07\.054.*формировател/i, 'Формирователи десны', 'm'], [/^A16\.07\.0(54|06).*а+б+атмент|мультиюнит/i, 'Абатменты', 'm'], [/^A16\.07\.0(54|06).*шаблон/i, 'Хирургический шаблон', 'a'],
    [/^A16\.07\.054/, 'Имплантация', 'm'], [/^A16\.30\.026/, 'Удаление имплантата', 'm'],
    [/^A16\.07\.055/, 'Синус-лифтинг', 'm'], [/^A16\.07\.041|^A16\.23\.042/, 'Костная пластика', 'm'],
    [/^A16\.07\.089|^A16\.30\.058|^A16\.07\.026/, 'Пластика мягких тканей', 'm'],
    [/^A16\.07\.004/, 'Коронки', 'm'], [/^A16\.07\.005/, 'Мостовидный протез', 'm'], [/^A16\.07\.003/, 'Вкладки / виниры', 'm'], [/^A16\.07\.033/, 'Культевые вкладки', 'm'],
    [/^A16\.07\.006/, 'Протезирование на имплантатах', 'm'], [/^A16\.07\.0(23|35|36|37|38)/, 'Съёмный протез', 'm'],
    [/^A16\.07\.053/, 'Снятие конструкций', 'm'], [/^A16\.07\.094/, 'Извлечение штифта / вкладки', 'm'], [/^A16\.07\.049/, 'Повторная фиксация', 'm'],
    [/^A23\.07|^A02\.07\.010/, 'Ортопедический этап', 'a'], [/^A06/, 'Рентгенография', 'a'],
  ];
  const ENDO_L = ['Лечение пульпита', 'Перелечивание каналов', 'Пломбирование каналов', 'Эндолечение', 'Эндолечение (кальций)'];
  function vSummary(v) {
    const G = [], add = (l, k, tt) => { let g = G.find((x) => x.l === l); if (!g) G.push(g = { l, k, t: new Set() }); tt.forEach((t) => g.t.add(String(t))); };
    vSvc(v).forEach((it) => {
      const nm = String(it.name || ''), key = normCode(nm) + ' ' + nm.replace(/^\S+\s+/, '');
      const r = VSUM.find(([re]) => re.test(key));
      if (r && r[2] === 'x') return;
      if (r) add(r[1], r[2], it.teeth || []);
      else add(cut(nm.replace(/^\S+\s+/, ''), 40), 'a', it.teeth || []);   // неизвестная услуга — только если основного нет
    });
    // эндо на зубе: «пульпит» / «перелечивание» поглощают «пломбирование» и «эндолечение»; пломба после эндо — не «кариес»
    G.forEach((g) => { g.n0 = g.t.size; });
    const has = (l) => G.find((g) => g.l === l);
    const endoT = new Set(); G.filter((g) => ENDO_L.includes(g.l)).forEach((g) => g.t.forEach((t) => endoT.add(t)));
    ['Лечение пульпита', 'Перелечивание каналов'].forEach((l) => { const g = has(l); if (!g) return; ['Пломбирование каналов', 'Эндолечение', 'Эндолечение (кальций)'].forEach((l2) => { const g2 = has(l2); if (g2) g.t.forEach((t) => g2.t.delete(t)); }); });
    const g3 = has('Пломбирование каналов'); ['Эндолечение', 'Эндолечение (кальций)'].forEach((l2) => { const g4 = has(l2); if (g3 && g4) g3.t.forEach((t) => g4.t.delete(t)); });
    const car = has('Лечение кариеса'); if (car) endoT.forEach((t) => car.t.delete(t));
    const live = G.filter((g) => !(g.n0 > 0 && g.t.size === 0)), main = live.filter((g) => g.k === 'm');
    const show = main.length ? main : live.filter((g) => g.k === 'a').length ? live.filter((g) => g.k === 'a') : live.filter((g) => g.k === 'r');
    const ft = (S) => [...S].sort((a, b) => (SEQ_T.indexOf(a) - SEQ_T.indexOf(b))).map((t) => fmtTooth(t)).join(', ');
    return show.map((g) => g.l + (g.t.size ? ' ' + ft(g.t) : '')).join(' · ');
  }
  const SEQ_T = ['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28', '48', '47', '46', '45', '44', '43', '42', '41', '31', '32', '33', '34', '35', '36', '37', '38'];
  // «Визит»: сегодняшний визит этого врача (или пустой / новый) — сразу услуги; визит другого дня или врача — список; визитов нет — новый
  function visitEntry() {
    const ch = chScope();
    if (!ch) { VLIST = false; openPanel('svc'); return; }
    const V = visitsAll(ch), cur = ch.selectedVisit;
    if (!V.length) { VLIST = false; openPanel('svc'); newVisit(); return; }
    const today = cur && sameDay(vDate(cur), new Date()), mine = cur && (cur.employeeID == null || String(cur.employeeID) === String(meEid()));
    VLIST = !!cur && !(!cur.id || (today && (mine || !vSvc(cur).length)));   // выбранного визита не видно — как раньше, услуги
    openPanel('svc');
  }
  async function waitSel(ch, pred, ms) { for (let i = 0; i < (ms || 4000) / 100; i++) { if (pred(ch.selectedVisit)) return true; await sleep(100); } return false; }
  async function newVisit(fromReception) {
    const ch = chScope(); if (!ch || VBUSY) return;
    const cur = ch.selectedVisit;
    if (!fromReception && cur && !cur.id && !vSvc(cur).length) { VLIST = false; render(); return; }   // новый пустой уже открыт
    let createdId = null;
    VBUSY = true; render();
    try {
      const a = document.querySelector('a[href="#caseHistory"]'); if (a && a.parentElement && !a.parentElement.classList.contains('ui-state-active')) { a.click(); await sleep(400); }
      PAGE_QUIET = Date.now(); apply(ch, () => ch.clickAddVisit());
      const ok = await waitSel(ch, (v) => v && v !== cur && !v.id, 30000);   // SQNS может спросить про несохранённое — ждём ответа
      if (ok) {
        await sleep(800); VLIST = false; PAGE_QUIET = Date.now();
        const T = (globalThis.SQNSMZ_SVCVIEW || {}).tabs, sv = T && T.saveVisit ? await T.saveVisit() : false;
        PAGE_QUIET = Date.now();
        if (sv && fromReception) { await waitSel(ch, v => v && v.id && v !== cur, 5000); createdId = ch.selectedVisit !== cur && ch.selectedVisit?.id; }
        toast(sv ? 'Новый визит создан и сохранён' : 'Новый визит создан, но не сохранился — сохраните его в SQNS', sv ? 'ok' : 'warn');
      }
      else toast('SQNS не открыл новый визит (возможно, ждёт ответа про несохранённые изменения)', 'warn');
    } catch (e) { toast('Новый визит: ' + ((e && e.message) || e), 'bad'); }
    VBUSY = false; buildInitialState(); render(); return createdId;
  }
  async function pickVisit(key) {
    const ch = chScope(); if (!ch || VBUSY) return;
    const v = visitsAll(ch).find((x) => String(x.id != null ? x.id : 'u' + x.__id__) === key); if (!v) return;
    if (ch.selectedVisit === v || (v.id && v.id === ch.selectedVisitID)) { VLIST = false; render(); return; }
    VBUSY = true; render();
    try {
      const a = document.querySelector('a[href="#caseHistory"]'); if (a && a.parentElement && !a.parentElement.classList.contains('ui-state-active')) { a.click(); await sleep(400); }
      selectHistoryVisit(ch,v);
      const ok = await waitSel(ch, (x) => x === v || (v.id && x && x.id === v.id), 30000);
      if (ok) { await sleep(600); VLIST = false; PAGE_QUIET = Date.now(); }
      else toast('Визит не открылся (возможно, SQNS ждёт ответа про несохранённые изменения)', 'warn');
    } catch (e) { toast('Открыть визит: ' + ((e && e.message) || e), 'bad'); }
    VBUSY = false; buildInitialState(); render();
  }
  /* ---- фото (photos.js + модуль-мост sqns-photo-bridge.user.js) ---- */
  const PHV = () => globalThis.SQNSMZ_PHOTOS || null;
  const patId = () => { try { const c = PATV() && PATV().current(); if (c && c.id) return String(c.id); } catch (e) { /* */ } return PAGE && PAGE.clientID != null ? String(PAGE.clientID) : null; };
  // кнопка 📷 у визита: в полоске визита всегда, в списке — только если у визита есть фото
  function phBtn(v, key, onlyIfAny) {
    if (!PHV()) return '';
    const pid = patId(); if (pid) PHV().prefetch(pid);
    const n = pid && v && v.id ? PHV().count(pid, v.id) : null;
    if (onlyIfAny && !n) return '';
    return '<button class="' + (onlyIfAny ? 'vph' : 'vbb vbph') + '" data-vph="' + esc(key) + '" title="Фото визита">📷' + (n ? ' ' + n : '') + '</button>';
  }
  // кнопка «📷 Фото визита» в подвале «Визита» — всегда, при любых кнопках услуг
  function phFoot() {
    if (!PHV()) return '';
    const ch = chScope(), v = ch && ch.selectedVisit; if (!v) return '';
    const pid = patId(); if (pid) PHV().prefetch(pid);
    const n = pid && v.id ? PHV().count(pid, v.id) : null;
    return '<button class="btn sec2 ic" data-vph="cur" title="Фото и рентгеновские снимки визита: до / процесс / после">📷' + (n ? '<small>' + n + '</small>' : '') + '</button>';
  }
  /* ---- запись к врачу (sched.js + мост sqns-gcal-bridge.user.js) ---- */
  const SCHV = () => globalThis.SQNSMZ_SCHED || null;
  const schedFoot = () => (SCHV() ? '<button class="btn sec2 ic" data-sched="1" title="Записать пациента на следующий приём (Google Календарь)">📅</button>' : '');
  function openSched(what) { if (!SCHV()) { toast('Модуль записи не загружен', 'warn'); return; } closePanel(); togglePop(false); SCHV().open(what ? { what } : null); }
  // планы лечения пациента — этапами, для «Что делать» → «Из плана»
  function schedPlans() {
    try {
      const pg = PAGE || (PAGE = readPage());
      return (pg.plans || []).slice(0, 4).map((p) => {
        const items = (p.treatmentPlanItems || []).filter((it) => it && it.name && (!it.type || it.type === 'service'));
        const st = (p.treatmentPlanStages || []).slice().sort((a, b) => a.sortOrder - b.sortOrder);
        const groups = st.map((s, k) => ({ name: s.name || 'Этап ' + (k + 1), items: items.filter((it) => it.stageID === s.id) }));
        const loose = items.filter((it) => it.stageID == null || !st.some((s) => s.id === it.stageID));
        if (loose.length) groups.push({ name: st.length ? 'Без этапа' : '', items: loose });
        return { title: p.title || 'План лечения', stages: groups.map((g) => ({ name: g.name, text: vSummary({ visitItems: g.items }) })).filter((g) => g.text) };
      }).filter((p) => p.stages.length);
    } catch (e) { return []; }
  }
  function scheduleDoctor() {
    const dc = DOCS() ? DOCS().current() : null, eid = meEid();
    return dc && dc.mode === 'doc' ? { eid: dc.doc.eid != null ? String(dc.doc.eid) : eid, name: dc.name } : eid ? { eid: String(eid), name: (VEMP[eid] && VEMP[eid].name) || '' } : null;
  }
  function schedInit() {
    if (!SCHV() || schedInit.done) return; schedInit.done = true;
    SCHV().init({
      doctor: scheduleDoctor,
      ctx: () => {
        const pc = PATV() ? PATV().current() : null, idn = PATV() && PATV().ident ? PATV().ident() : null;
        const pi = pc && pc.id && idn && String(idn.id) === String(pc.id) ? idn : null;
        const doctor = scheduleDoctor();
        return { patient: pc && pc.id ? { id: pc.id, full: (pi && pi.full) || pc.full || pc.name, short: pc.name, tel: (pi && pi.tel) || '' } : null, doctor, plans: pc && pc.id ? schedPlans() : [] };
      },
      employees: () => {
        const L = DOCS() && DOCS().list ? DOCS().list() : [], eid = meEid();
        if (eid && !L.some((d) => d.eid === String(eid))) { const w = VEMP[eid]; if (!w) vDoc({ employeeID: eid }); L.push({ eid: String(eid), name: w ? w.name : 'текущий вход (№ ' + eid + ')' }); }
        return L;
      },
      toast: (m, l) => toast(m, l),
      findPatients: (q, signal) => (PATV() && PATV().find ? PATV().find(q, signal) : Promise.resolve([])),
    });
  }
  let PH_KEY = '';
  function phInit() {
    if (!PHV() || phInit.done) return; phInit.done = true;
    PHV().init({
      ctx: () => {
        const pid = patId(); if (!pid) return null;
        const ch = chScope(), cur = ch && ch.selectedVisit, pc = PATV() ? PATV().current() : null, dc = DOCS() ? DOCS().current() : null;
        const visits = visitsAll(ch).map((v) => ({ id: v.id != null ? String(v.id) : null, isNew: v.id == null, date: vDate(v) || new Date(), sum: vSvc(v).length ? vSummary(v) : '',
          teeth: [...new Set(vSvc(v).flatMap((it) => (it.teeth || []).map(String)))], kind: vKind(v),
          svc: vSvc(v).map((it) => ({ code: normCode(it.name), name: String(it.name || ''), teeth: (it.teeth || []).map(String) })) }));
        const idn = PATV() && PATV().ident ? PATV().ident() : null, pi = idn && String(idn.id) === String(pid) ? idn : null;
        return { pid, patient: pc ? { name: pc.name, full: (pi && pi.full) || pc.full || '', birth: (pi && pi.birth) || '', card: (pi && pi.card) || '' } : null, visits, selId: cur && cur.id != null ? String(cur.id) : null, selNew: !!(cur && cur.id == null), doc: dc && dc.mode === 'doc' ? dc.name : '' };
      },
      mapSvg: (o) => { const FM = PRIMV(); if (!FM || !FM.mapSvg || !FM.modelOfPage) return null; const M = FM.modelOfPage(PAGE || (PAGE = readPage())); return M ? FM.mapSvg(M, o) : null; },
      saveVisit: async () => {
        const T = (globalThis.SQNSMZ_SVCVIEW || {}).tabs; PAGE_QUIET = Date.now();
        const ok = T && T.saveVisit ? await T.saveVisit() : false; PAGE_QUIET = Date.now();
        const ch = chScope(), v = ch && ch.selectedVisit; return ok && v && v.id != null ? v.id : null;
      },
      toast: (m, l) => toast(m, l), fmt: fmtTooth,
      onCounts: () => {   // перерисовать «Визит», только если число фото изменилось
        const pid = patId(), ch = chScope(); if (!pid || !ch || !PHV()) return;
        const k = pid + ':' + visitsAll(ch).map((v) => (v.id != null ? PHV().count(pid, v.id) || 0 : 0)).join(',');
        if (k !== PH_KEY) { PH_KEY = k; if (isOpen && VIEW === 'svc') render(); }
      },
    });
  }
  // полоска над услугами: какой визит открыт
  function visitBar() {
    const ch = chScope(); if (!ch) return '';
    const v = ch.selectedVisit; if (!v) return '';
    const d = vDate(v), today = sameDay(d, new Date()), doc = vDoc(v);
    const old = !today || (v.id && vSvc(v).length && String(v.employeeID) !== String(meEid()));
    return '<div class="vbar' + (old ? ' old' : '') + '"><span class="vbi">🗓</span><span class="vbt">' + (!v.id ? '<b>Новый визит</b> · не сохранён — сохраните в SQNS' : '<b>Визит от ' + esc(dmyS(d)) + '</b>' + (today ? ' · сегодня' : '')) +
      (doc ? ' · ' + esc(doc.name) : '') + (old ? '<br><span class="vbw">' + (!today ? 'Визит не сегодняшний — услуги добавятся в него' : 'Визит другого врача') + '</span>' : '') + '</span>' +
      (old ? '<button class="vbb" data-vnew="1"' + (VBUSY ? ' disabled' : '') + '>＋ Новый визит</button>' : '') + '<button class="link" data-vlist="1">Визиты</button></div>';
  }
  // The background scan only reads loaded history. Explicit refresh may open SQNS
  // tabs and saved visits through their normal navigation, without invoking save.
  let clinicalCard = null, clinicalBusy = false, clinicalInstance = null;
  const clinicalHooks = new WeakSet(), planSaveHooks = new WeakSet(), planSaveAttempts = new WeakMap(), clinicalOpened = new WeakMap();
  const clinicalId = x => /^[1-9]\d{0,13}$/.test(String(x)) ? String(x) : null;
  const ownerId = v => clinicalId(v?.clientInfoID ?? v?.clientInfo?.id ?? v?.clientID);
  function clinicalTabLink(hash) {
    if (typeof document === 'undefined') return null;
    const selector = 'a[href="' + hash + '"]';
    const links = document.querySelectorAll?.(selector);
    return links?.[links.length-1] || document.querySelector?.(selector);
  }
  function sameClinicalPatient(c) {
    if (!c || clinicalCard!==c || c.instance!==clinicalInstance || c.doctor!==meEid() ||
        (c.actor && c.actor.org!==localStorage.getItem("currentOrgId")) || c.cardLink?.isConnected === false ||
        c.user!==localStorage.getItem('currentUserId') || c.patient!==clinicalId(PATV()?.current()?.id)) return false;
    const ch = chScope(), k = pageKey();
    return [k.clV,k.clT,ownerId(ch?.caseHistory),ownerId(ch?.selectedVisit)].every(id=>!id || id===c.patient);
  }
  function cardStillOpen(c, plansOnly = false) {
    if (!sameClinicalPatient(c) || c.manual?.cancelled) return false;
    const ch = chScope();
    if (c.ch && c.ch===ch && !ch.$$destroyed && c.history===ch.caseHistory) return true;
    if (plansOnly && c.manual) return true;
    if (!plansOnly || ch || !c.plans) return false;
    const sq = planTools(), tab = sq?.tabScope();
    return !!tab && !tab.$$destroyed && clinicalId(sq.clientOf(tab)) === c.patient;
  }
  function clinicalMessage(op, fields={}) {
    return new Promise(resolve=>{
      const id='clinic-'+crypto.randomUUID();
      const finish=r=>{clearTimeout(timer); window.removeEventListener('message',receive); resolve(r);};
      const receive=e=>{
        if (e.origin===location.origin && e.source===window && e.data?.sqnsgc==='a' && e.data.id===id) finish(e.data);
      };
      const timer=setTimeout(()=>finish({ok:false}),5000);
      window.addEventListener('message',receive);
      window.postMessage({sqnsgc:'q',op,id,...fields},location.origin);
    });
  }
  function visitSnapshot(c,v,saved=false) {
    const object=visitIdentity(v);
    if (!object || !Array.isArray(v.visitItems) || (ownerId(v) && ownerId(v)!==c.patient)) return;
    const rows=[];
    const num=x=>x==null || x==='' ? null : String(x).trim().replace(',','.');
    for (const it of v.visitItems) {
      if (!it) return;
      if (it.type && it.type!=='service') continue;
      if (!it.name || (it.teeth!=null && !Array.isArray(it.teeth))) return;
      const teeth=(it.teeth||[]).map(t=>String(t).replace('.',''));
      if (teeth.some(t=>!/^([1-8])([1-8])$/.test(t))) return;
      const name=String(it.name).trim();
      const code=String(it.code || it.service?.code || (/^\S*\d\S*\s/.test(name)?name.split(/\s/)[0]:''));
      const row={rowId:clinicalId(it.id??it.visitItemID),serviceId:clinicalId(it.serviceID??it.service?.id),
        planId:clinicalId(it.treatmentPlanID),planItemId:clinicalId(it.treatmentPlanItemID),
        name,code,quantity:num(it.qty??it.amount),price:num(it.price??it.sellPrice),sum:num(it.paySum??it.sum),teeth};
      if (!name || name.length>1000 || code.length>100 || teeth.length>52 ||
          [row.price,row.quantity,row.sum].some(x=>x!=null && !/^-?\d{1,12}(?:\.\d{1,6})?$/.test(x))) return;
      rows.push(row);
    }
    if (rows.length>500 || JSON.stringify(rows).length>95000) return;
    return {patient:c.patient,block:'visit',object,rows,saved};
  }
  const clinicalKey = item => item.block + ':' + item.object;
  function formulaSnapshot(json) {
    try { return PRIMV()?.clinicalSnapshot?.(json); } catch { return null; }
  }
  function storedFormula(visit) {
    return formulaSnapshot(visit?.dentalFormula) || formulaSnapshot(visit?.dentalFormulaVisit);
  }
  function visitFormulaComponent(ch, form) {
    if (!form) return null;
    const fx = SVCV()?.fx, candidate = fx?.fComp?.();
    const matches = comp => {
      if (!comp || comp.$$destroyed || typeof comp.getDentalFormulaFromService !== 'function') return false;
      for (let sc=comp; sc; sc=sc.$parent) {
        if (sc.form === form) return true;
        if (visitIdentity(sc.form) && visitIdentity(sc.form) !== visitIdentity(form)) return false;
        if (sc === ch) return true;
      }
      return false;
    };
    if (candidate?.form === form || matches(candidate)) return candidate;
    // The global lookup can keep a still-mounted component from another tab.
    const root = typeof document !== 'undefined' && document.querySelector?.('[ng-controller="VisitFormController"]');
    const start = root && scopeOf(root);
    const pending = start ? [start] : [];
    while (pending.length) {
      const sc = pending.pop();
      if (Object.hasOwn(sc,'getDentalFormulaFromService') && matches(sc)) return sc;
      for (let child=sc.$$childHead; child; child=child.$$nextSibling) pending.push(child);
    }
    return null;
  }
  function liveFormulaSnapshot(comp) {
    try {
      return comp && (formulaSnapshot(SVCV()?.fx?.fJson?.(comp)) || formulaSnapshot(comp.getJsonDentalFormula?.()));
    } catch { return null; }
  }
  function clinicalDraft(form, scope) {
    return !!(form && !visitIdentity(form) && (form.visitItems?.length || form.journals?.length || String(form.comment || '').trim()) ||
      form?.needToSaveDentalFormula ||
      scope?.needToSaveDentalFormula || scope?.$dirty);
  }
  function visitEditorDirty() {
    const root = typeof document !== 'undefined' && document.querySelector?.('[ng-controller="VisitFormController"]');
    return !!(root?.getClientRects?.().length &&
      (root.matches('.ng-dirty') || root.querySelector('form.ng-dirty, [ng-form].ng-dirty')));
  }
  function clinicalNavigationBlocked(c) {
    const {form} = pageKey();
    return clinicalDraft(form,visitFormulaComponent(c.ch,form)) || visitEditorDirty() || PATV()?.dirty?.();
  }
  function expandClinicalFormula() {
    if (typeof document === 'undefined') return null;
    const visit = document.querySelector?.('[ng-controller="VisitFormController"]');
    const toggles = [...(visit?.querySelectorAll('button[aria-expanded="false"], a[aria-expanded="false"], details:not([open]) > summary') || [])]
      .filter(el=>el.textContent.trim().toLowerCase() === 'зубная формула');
    if (toggles.length !== 1) return null;
    toggles[0].click();
    return toggles[0];
  }
  function latestFormulaVisit(c) {
    return visitsAll(c.ch).filter(v => visitIdentity(v) && (!ownerId(v) || ownerId(v) === c.patient))
      .sort((a,b) => (vDate(b) || hDate(b.date).t) - (vDate(a) || hDate(a.date).t) ||
        Number(visitIdentity(b)) - Number(visitIdentity(a)))[0];
  }
  function formulaItem(c, snapshot, visit = null, date = '') {
    return {patient:c.patient,block:'formula',object:c.patient,rows:[snapshot],
      ...(visit ? {saved:true,visit,date} : {})};
  }
  function journalItemsOf(c, v, editor = false) {
    if (!v || !Array.isArray(v.journals) || (ownerId(v) && ownerId(v)!==c.patient) ||
        v.journals.length>100) return;
    const seen=new Set(), journals=[];
    for (const j of v.journals) {
      if (!Array.isArray(j?.journalItems) || (!editor && !j.journalItems.length) || j.journalItems.length>100) return;
      const sourceId=j.id ?? j.journalID, id=clinicalId(sourceId);
      if (!editor && sourceId && !id) return;
      if (id && seen.has(id)) return;
      if (id) seen.add(id);
      const journalItems=[];
      for (const it of j.journalItems) {
        if (!it?.section || (it.content!=null && typeof it.content!=='string')) return;
        const {handle, name, title}=it.section;
        journalItems.push({section:{handle, name, title}, content:it.content||''});
      }
      journals.push({id,startDate:j.startDate,startTime:j.startTime,creatorID:j.creatorID,creator:j.creator,journalItems});
    }
    return journals;
  }
  function editorJournals(c, form) {
    if (!form) return null;
    const id = clinicalId(form.id ?? form.visitID);
    let journals = Array.isArray(form.journals) ? form.journals.slice() : null;
    // A newly created diary may still live in its Angular editor while the visit
    // form contains the previous array. Match the editor to this exact visit.
    for (const entry of allJournals()) {
      let bound = false;
      for (let sc=entry.sc; sc; sc=sc.$parent) {
        const owner = sc.form;
        const selected = c.ch?.selectedVisit;
        const inSelectedVisit = sc===c.ch && (selected===form || (
          id && clinicalId(selected?.id ?? selected?.visitID)===id && (!ownerId(selected) || ownerId(selected)===c.patient)));
        if (owner === form || inSelectedVisit ||
            (id && clinicalId(owner?.id ?? owner?.visitID) === id && ownerId(owner) === c.patient)) {
          bound = true;
          break;
        }
      }
      if (!bound) continue;
      if (entry.all && entry.all.length >= (journals?.length || 0)) journals = entry.all.slice();
      journals ||= [];
      const index = journals.findIndex(j => j===entry.j || (entry.j.id && String(j?.id)===String(entry.j.id)));
      if (index >= 0) journals[index] = entry.j;
      else journals.push(entry.j);
    }
    return journalItemsOf(c, {...form,journals}, true);
  }
  function journalSnapshot(c, v, journals, saved=false) {
    const object=clinicalId(v?.id ?? v?.visitID);
    if (!object || !journals) return;
    const rows=[];
    let sourceLength=0;
    for (const j of journals) {
      sourceLength+=j.journalItems.reduce((sum,it)=>sum+it.content.length,0);
      if (sourceLength>300000) return;
      const items=j.journalItems.map(it=>{
        const body=document.createElement('div');
        body.append(journalHtml(it.content));
        return {...it,content:body.innerHTML};
      });
      const e=describeJournal(v,{...j,journalItems:items},false,0);
      if (!e) continue;
      rows.push({id:j.id,date:e.date,time:String(e.time).slice(0,32),title:e.title,subtitle:e.sub,kind:e.kind,
        doctor:String(e.doc?.name || '').slice(0,250),
        color:/^#[0-9a-f]{6}$/i.test(e.doc?.color || '') ? e.doc.color : '',
        mkb:e.mkb.slice(0,200),sections:e.items.map(it=>({label:hLabel(it).slice(0,250),html:it.content}))});
    }
    if (new TextEncoder().encode(JSON.stringify(rows)).length>300000) return;
    return {patient:c.patient,block:'journal',object,rows,saved};
  }
  function sameJournals(before, after) {
    if (!before || !after || before.length!==after.length) return false;
    return before.every((j, i)=>(!j.id || j.id===after[i].id) &&
      JSON.stringify(j.journalItems)===JSON.stringify(after[i].journalItems));
  }
  async function submitClinical(c,items) {
    let conflicts=0;
    for (let i=0;i<items.length;i+=40) {
      const slice = items.slice(i,i+40);
      const plansOnly = slice.every(item=>item.block==='plan' || item.block==='prep');
      if (!cardStillOpen(c,plansOnly)) throw Error();
      const batch=slice.filter(item=>item.saved || !c.confirmed.has(clinicalKey(item)));
      if (!batch.length) continue;
      const result=await clinicalMessage('clinicalQueue',{actor:c.actor,items:batch,opened:c.opened,session:c.session,instance:c.instance});
      if (!result.ok || !cardStillOpen(c,plansOnly)) throw Error();
      conflicts+=result.conflicts;
      for (const item of batch) c.sent.add(clinicalKey(item));
    }
    return conflicts;
  }
  const planTools = () => PLANV()?.sq;
  function readClinicalPlan(c, id, saved, force = false, expected = null) {
    if (!c?.plans || !id || !cardStillOpen(c,true)) return Promise.resolve(null);
    const key = 'plan:' + id;
    if (!force && (c.sent.has(key) || c.planReads.has(id))) return Promise.resolve({conflicts:0});
    const generation = (c.planReads.get(id) || 0) + 1;
    c.planReads.set(id, generation);
    const stillOpen = () => cardStillOpen(c,true) && c.planReads.get(id) === generation;
    return (async () => {
      const sq = planTools();
      const rows = await sq?.readPlanJson(id, json => sq.clinicalPlanIn(json, id, c.patient), stillOpen, findWid());
      if (!rows || !stillOpen() || new TextEncoder().encode(JSON.stringify(rows)).length > 300000 ||
          (expected != null && (!rows.length || sq.clinicalSavedSignature(rows[0]) !== expected))) return null;
      const item = {patient:c.patient, block:'plan', object:id, rows, saved:saved || !rows.length};
      if (!rows.length) item.deleted = true;
      return {conflicts:await submitClinical(c,[item])};
    })();
  }
  const prepModule = () => globalThis.SQNSMZ_PREP;
  function prepMarker(plan) {
    const prep = prepModule(), comment = String(plan.comment ?? '');
    const start = comment.indexOf(prep.MARK);
    return start < 0 ? null : comment.slice(start + prep.MARK.length).split('\n', 1)[0].trim();
  }
  async function readClinicalPrep(c, readings, saved = false) {
    if (!c?.prep || !cardStillOpen(c,true) || !prepModule()?.parsePrep) return null;
    const entries = readings.map(({id, expected}) => ({id:clinicalId(id), expected}));
    if (entries.some(x=>!x.id) || new Set(entries.map(x=>x.id)).size !== entries.length) return null;
    const sq = planTools(), generations = new Map(), collected = new Map();
    function register(id) {
      const generation = (c.prepReads.get(id) || 0) + 1;
      generations.set(id,generation);
      c.prepReads.set(id,generation);
    }
    function stillOpen() {
      return cardStillOpen(c,true) && [...generations].every(([id,generation])=>c.prepReads.get(id)===generation);
    }
    for (const {id} of entries) register(id);
    async function read({id,expected}) {
      const result = await sq.readPlanJson(id, json => {
        const plan = sq.clinicalPlanModel(json,id,c.patient,candidate => sq.clinicalPlanDeleted(candidate) ||
          Object.hasOwn(candidate,'title') && (candidate.comment === null || typeof candidate.comment === 'string'));
        if (!plan) return null;
        const removed = sq.clinicalPlanDeleted(plan), marker = removed ? null : prepMarker(plan);
        const recipe = marker === null ? null : prepModule().parsePrep(plan);
        if ((marker !== null && !recipe) || (expected !== undefined && marker !== (expected?.trim() ?? null))) return null;
        const moved = recipe?.moved == null ? null : clinicalId(recipe.moved);
        if (recipe?.moved != null && (!moved || moved===id)) return null;
        const rows = recipe ? [{title:prepModule().isSys(plan) ? '' : String(plan.title ?? ''),
          system:prepModule().isSys(plan),active:!!+plan.applied,recipe}] : [];
        return {id,moved,item:{patient:c.patient,block:'prep',object:id,rows,saved}};
      },stillOpen,findWid());
      if (!result || !stillOpen() || new TextEncoder().encode(JSON.stringify(result.item.rows)).length > 300000) return null;
      collected.set(id,result);
      return result;
    }
    for (const entry of entries) if (!await read(entry)) return null;
    // Manual recovery may encounter an older transfer chain. Read the other
    // carrier before publishing the moved record, even when it is on another plan.
    for (const {moved} of collected.values()) {
      if (!moved || collected.has(moved)) continue;
      if (collected.size >= 40) return null;
      register(moved);
      if (!await read({id:moved})) return null;
    }
    const items = [], visiting = new Set(), ordered = new Set();
    function append(id) {
      if (ordered.has(id)) return true;
      if (visiting.has(id)) return false;
      visiting.add(id);
      const {item,moved} = collected.get(id);
      if (moved && !append(moved)) return false;
      if (moved) item.requires = moved;
      ordered.add(id);
      items.push(item);
      return true;
    }
    for (const id of collected.keys()) if (!append(id)) return null;
    if (!stillOpen()) return null;
    return {conflicts:await submitClinical(c,items),
      carriers:entries.filter(({id})=>collected.get(id).item.rows.length).length};
  }
  function capturePrepSave() {
    const c = clinicalCard;
    if (!c?.prep || !cardStillOpen(c,true)) return null;
    return entries => {
      const attempt = {};
      for (const {id} of entries) c.prepSaves.set(clinicalId(id),attempt);
      void (async () => {
        if (await readClinicalPrep(c,entries,true) || !cardStillOpen(c,true)) return;
        // SQNS can return from save before its read endpoint reflects the write.
        await sleep(900);
        if (entries.every(({id})=>c.prepSaves.get(clinicalId(id))===attempt))
          await readClinicalPrep(c,entries,true);
      })().catch(()=>{});
    };
  }
  function observePlanSave(fs) {
    if (!fs || planSaveHooks.has(fs) || typeof fs.save !== 'function') return;
    const original = fs.save;
    fs.save = function(...args) {
      const c = clinicalCard, sq = planTools();
      let savedId, expected, expectedPrep, syncPrep, treatment, confirmed = false;
      try {
        const tab = sq?.tabScope(), form = sq?.getF(fs), selected = tab?.selectedTreatmentPlan;
        if (form && c?.plans && cardStillOpen(c,true) && clinicalId(sq.clientOf(tab)) === c.patient &&
            (!ownerId(form) || ownerId(form) === c.patient)) {
          const id = clinicalId(form.id), success = args[1];
          const attempt = {};
          planSaveAttempts.set(fs, attempt);
          if (id) c.planReads.set(id, (c.planReads.get(id) || 0) + 1);
          treatment = !prepModule()?.isSys(form);
          if (treatment) expected = sq.clinicalPlanSignature(form);
          const prep = prepModule();
          if (c.prep && prep?.parsePrep && !prep.writing() &&
              (prepMarker(form) !== null || (selected && prepMarker(selected) !== null) || c.sent.has('prep:'+id))) {
            expectedPrep = prepMarker(form);
            syncPrep = capturePrepSave();
          }
          savedId = () => {
            if (planSaveAttempts.get(fs) !== attempt || !cardStillOpen(c,true)) return null;
            const current = sq.tabScope();
            if (clinicalId(sq.clientOf(current)) !== c.patient) return null;
            const after = sq.getF(fs), actual = clinicalId(after?.id);
            const selection = current?.selectedTreatmentPlan;
            if (actual && actual === id) return id;
            if (!id && actual && (form === after || (selected?.__id__ != null && selected.__id__ === selection?.__id__)) &&
                clinicalId(selection?.id) === actual) return actual;
            return null;
          };
          args[1] = function(...values) {
            const publish = () => {
              try {
                const actual = savedId();
                if (actual) {
                  confirmed = true;
                  if (treatment) readClinicalPlan(c, actual, true, true).catch(()=>{});
                  syncPrep?.([{id:actual,expected:expectedPrep}]);
                  return true;
                }
              } catch {}
              return false;
            };
            if (!publish()) setTimeout(publish, 400);
            if (typeof success === 'function') return success.apply(this,values);
          };
        }
      } catch {}
      const result = original.apply(this,args);
      if (savedId) setTimeout(() => {
        if (confirmed) return;
        try {
          const id = savedId();
          if (id && treatment) readClinicalPlan(c, id, true, true, expected).catch(()=>{});
          if (id) syncPrep?.([{id,expected:expectedPrep}]);
        } catch {}
      }, 1800);
      return result;
    };
    planSaveHooks.add(fs);
  }
  globalThis.SQNSMZ_PLAN_CLINICAL = {observe:observePlanSave,prepSave:capturePrepSave};
  function scanOpenedPlan(c) {
    const sq = planTools(), tab = sq?.tabScope(), fs = sq?.formScope();
    if (!fs || clinicalId(sq.clientOf(tab)) !== c.patient) return;
    observePlanSave(fs);
    const form = sq.getF(fs), id = clinicalId(form?.id);
    if (clinicalId(tab.selectedTreatmentPlan?.id) !== id || !id || !Array.isArray(form.treatmentPlanItems) ||
        c.openedPlan === form || clinicalBusy || globalThis.SQNSMZ_PREP?.isSys(form)) return;
    c.openedPlan = form;
    readClinicalPlan(c, id, false).catch(()=>{});
  }
  function scanOpenedPrep(c) {
    const sq = planTools(), prep = prepModule(), tab = sq?.tabScope();
    if (!prep?.parsePrep || prep.writing() || clinicalBusy || c.scanningPrep ||
        clinicalId(sq?.clientOf(tab)) !== c.patient) return;
    const scope = sq.formScope(), form = scope && sq.getF(scope);
    const selected = clinicalId(form?.id) === clinicalId(tab.selectedTreatmentPlan?.id) ? form : null;
    const plan = [selected,...(tab.treatmentPlans || [])].find(p => {
      const id = clinicalId(p?.id);
      return id && p.visible !== false && p.visible !== 0 && !c.prepReads.has(id) && prepMarker(p) !== null;
    });
    if (!plan) return;
    c.scanningPrep = true;
    readClinicalPrep(c,[{id:plan.id}]).catch(()=>{}).finally(()=>{ c.scanningPrep = false; });
  }
  async function collectPlans(c) {
    const sq = planTools();
    if (!sq) return {count:0,skipped:0,conflicts:0};
    const planLink = clinicalTabLink('#treatmentPlan');
    const onPlanTab = () => planLink?.parentElement?.classList.contains('ui-state-active');
    const listed = tab => clinicalId(sq.clientOf(tab)) === c.patient && Array.isArray(tab.treatmentPlans) &&
      (tab.treatmentPlans.length > 0 || !planLink || onPlanTab());
    let switched = false;
    let count = 0, carriers = 0, skipped = 0, conflicts = 0;
    let tab = sq.tabScope();
    if (!listed(tab) && planLink && !onPlanTab() && !clinicalNavigationBlocked(c)) {
      switched = true;
      planLink.click();
      for (let i=0; i<35 && cardStillOpen(c,true); i++) {
        tab = sq.tabScope();
        if (listed(tab) && (tab.treatmentPlans.length || i >= 5)) break;
        await sleep(150);
      }
    }
    if (!cardStillOpen(c,true) || !listed(tab))
      return {count,carriers,skipped:null,conflicts};
    const plans = tab.treatmentPlans.filter(p => clinicalId(p?.id) &&
      (p.visible !== false && p.visible !== 0 || p.deleted || p.isDeleted));
    for (const p of plans) {
      if (!cardStillOpen(c,true) || clinicalId(sq.clientOf(sq.tabScope())) !== c.patient ||
          (switched && !onPlanTab())) throw Error();
      // Read the same details SQNS fetches on expansion, without replacing the selected form.
      const id = clinicalId(p.id), treatment = !prepModule()?.isSys(p);
      const result = treatment ? await readClinicalPlan(c,id,false,true) : null;
      const prep = c.prep ? await readClinicalPrep(c,[{id}]) : null;
      if ((treatment && !result) || (c.prep && !prep)) skipped++;
      if (result) count++;
      carriers += prep?.carriers || 0;
      conflicts += (result?.conflicts || 0) + (prep?.conflicts || 0);
    }
    return {count,carriers,skipped,conflicts};
  }
  function visitPlans(...visits) {
    return new Set(visits.flatMap(v => (v?.visitItems || []).map(row =>
      clinicalId(row?.treatmentPlanID ?? row?.treatmentPlan?.id ?? row?.treatmentPlanItem?.treatmentPlanID))).filter(Boolean));
  }
  function historyItems(c) {
    const {form,vis}=pageKey();
    const items=[];
    const missing=[];
    for (const v of visitsAll(c.ch)) {
      const id=clinicalId(v.id ?? v.visitID);
      if (!id) continue;
      if (c.plans && !c.visitPlans.has(id)) c.visitPlans.set(id,visitPlans(v));
      const incomplete={visit:v};
      if (!c.sent.has('visit:'+id)) {
        // A mutable editor may share row references with the selected history entry.
        const editing=form && (v===form || v.visitItems===form.visitItems ||
          v.visitItems?.some(it=>form.visitItems?.includes(it)));
        const item=!editing && visitSnapshot(c,v);
        if (item) items.push(item); else incomplete.services=true;
      }
      if (c.journals && !c.sent.has('journal:'+id) && !c.confirmed.has('journal:'+id)) {
        // The current editor can mutate the same diary before saveAll completes.
        const editing=form && (id===vis || v===form || v.journals===form.journals ||
          v.journals?.some(j=>form.journals?.some(d=>j===d || j?.journalItems===d?.journalItems)));
        const item=!editing && journalSnapshot(c,v,journalItemsOf(c,v));
        if (item) items.push(item); else incomplete.journals=true;
      }
      if (incomplete.services || incomplete.journals) missing.push(incomplete);
    }
    return {items,missing};
  }
  const visitIdentity = visit => clinicalId(visit?.id ?? visit?.visitID);
  function savedVisitIdentity(ch, before, selected, existing, after, patient) {
    if (clinicalId(before.vis)) return before.vis;
    if (before.vis !== 'new') return null;
    const belongs = visit => !ownerId(visit) || ownerId(visit) === patient;
    const assigned = [before.form, selected].filter(belongs).map(visitIdentity).filter(Boolean);
    const fromOriginal = [...new Set(assigned)].filter(id => !existing.has(id));
    if (fromOriginal.length === 1) return fromOriginal[0];
    const current = ch.selectedVisit;
    const id = visitIdentity(current);
    if (!id || existing.has(id) || !belongs(current) || (after.vis && after.vis !== id)) return null;
    // SQNS can rebuild both the editor and selected item when assigning the database ID.
    const added = ch.caseHistory.visits.filter(v => visitIdentity(v) && !existing.has(visitIdentity(v)));
    return added.length === 1 && visitIdentity(added[0]) === id && belongs(added[0]) ? id : null;
  }
  function enqueueSavedClinical(c, items) {
    if (!items.length) return;
    for (const item of items) c.confirmed.add(clinicalKey(item));
    submitClinical(c,items).catch(()=>{
      for (const item of items) {
        c.sent.delete(clinicalKey(item));
        c.confirmed.delete(clinicalKey(item));
      }
    });
  }
  function sharesVisitJournals(history, form) {
    return !!history && !!form && (history===form || history.journals?.some(j=>form.journals?.some(
      current=>j===current || j?.journalItems===current?.journalItems)));
  }
  function collectSavedJournal(c, id, captured, baseline, finalRead) {
    const after = pageKey(), form = after.vis===id ? after.form : null;
    const history = c.history.visits.find(v => visitIdentity(v) === id);
    const editor = editorJournals(c,form);
    const persisted = journalItemsOf(c,history);
    const source = {...history,...form,id};
    if (captured && !sameJournals(baseline,captured)) {
      const match = [persisted,editor].find(journals=>sameJournals(captured,journals));
      const submitted = journalSnapshot(c,source,match || captured,true);
      if (submitted?.rows.length || (finalRead && match && submitted)) return submitted;
    }
    // A save callback can precede SQNS loading the newly created diary in the visit
    // history. Read that exact saved visit again, never the next editor's draft.
    if (persisted?.length && !sharesVisitJournals(history,form) && !sameJournals(baseline,persisted)) {
      const stored = journalSnapshot(c,source,persisted,true);
      if (stored?.rows.length) return stored;
    }
    if (finalRead && captured && sameJournals(captured,editor))
      return journalSnapshot(c,source,editor,true);
    return null;
  }

  async function publishSavedJournal(c, id, captured, baseline, attempt) {
    for (const delay of [0, 100, 250, 500, 1000, 2000, 3000]) {
      if (delay) await sleep(delay);
      if (!cardStillOpen(c) || c.journalSaves.get(id)!==attempt) return;
      const item = collectSavedJournal(c,id,captured,baseline,delay===3000);
      if (item) {
        enqueueSavedClinical(c,[item]);
        return;
      }
    }
  }
  function observeSave(ch) {
    if (clinicalHooks.has(ch) || typeof ch.saveAll!=='function') return;
    const original=ch.saveAll;
    ch.saveAll=function(...args) {
      const c=clinicalCard, success=args[1];
      let submittedFormula, formulaForm, originalFormula, formulaDate;
      try {
        const before=c?.ch===ch && cardStillOpen(c) ? pageKey() : null;
        if (before?.form && before.vis && (!before.clV || before.clV===c.patient)) {
          const selected=ch.selectedVisit;
          const captured=visitSnapshot(c,{...before.form,id:before.form.id||1},true);
          let diaries;
          if (c.journals) {
            try { diaries=editorJournals(c,before.form); }
            catch { diaries=journalItemsOf(c,before.form,true); }
          }
          const attempt = {};
          if (c.journals && clinicalId(before.vis)) c.journalSaves.set(before.vis,attempt);
          const existing=before.vis==='new' ?
            new Set([...c.history.visits,selected].map(visitIdentity).filter(Boolean)) : null;
          const previous=c.history.visits.find(v => visitIdentity(v) === before.vis);
          if (c.formula && (!before.clV || before.clV === c.patient)) {
            try {
              const comp = visitFormulaComponent(ch,before.form);
              const baseline = storedFormula(before.form);
              const live = liveFormulaSnapshot(comp);
              const latest = latestFormulaVisit(c);
              if (!latest || before.vis === 'new' || visitIdentity(latest) === before.vis ||
                  (live && (comp.needToSaveDentalFormula === true ||
                    baseline && JSON.stringify(live) !== JSON.stringify(baseline)))) {
                formulaForm = before.form;
                originalFormula = formulaForm.dentalFormula;
                submittedFormula = live || baseline;
                formulaDate = hDate(formulaForm.date || previous?.date).s;
              }
            } catch {}
          }
          const diaryBaseline=c.journals && !sharesVisitJournals(previous,before.form) && journalItemsOf(c,previous);
          const linked = c.plans && visitPlans(before.form, selected, previous);
          if (linked) for (const id of c.visitPlans.get(before.vis) || []) linked.add(id);
          let handled = false;
          function publish() {
            if (handled || !cardStillOpen(c)) return true;
            const after=pageKey(), id=savedVisitIdentity(ch,before,selected,existing,after,c.patient);
            if (!id) return false;
            handled = true;
            const selectedAfter=visitIdentity(ch.selectedVisit)===id ? ch.selectedVisit : null;
            const formAfter=after.vis===id ? after.form : null;
            const history=c.history.visits.find(v => visitIdentity(v) === id);
            const saved=selectedAfter || history;
            const detached=history && history!==previous && history!==formAfter ? history : null;
            const items=[];
            if (submittedFormula) items.push(formulaItem(c,submittedFormula,id,
              formulaDate || hDate(saved?.date || formAfter?.date).s));
            if (captured) {
              const current=visitSnapshot(c,formAfter || saved,true);
              const shape=x=>JSON.stringify(x.rows.map(({rowId,...row})=>row));
              items.push(current && shape(current)===shape(captured) ? current : {...captured,object:id});
            } else if (detached && !detached.visitItems?.some(row => formAfter?.visitItems?.includes(row))) {
              const visit=visitSnapshot(c,detached,true);
              if (visit) items.push(visit);
            }
            if (linked) {
              const updated = visitPlans(formAfter, saved);
              c.visitPlans.set(id, updated);
              for (const plan of new Set([...linked, ...updated]))
                readClinicalPlan(c, plan, true, true).catch(()=>{});
            }
            enqueueSavedClinical(c,items);
            if (c.journals) {
              if (before.vis==='new' && !c.journalSaves.has(id)) c.journalSaves.set(id,attempt);
              publishSavedJournal(c,id,diaries,diaryBaseline,attempt).catch(()=>{});
            }
            return true;
          }
          args[1]=function(...values) {
            try {
              if (!publish()) {
                // In some versions the new selection is assigned in the next digest.
                (async()=>{
                  for (const ms of [100, 250, 500, 1000]) {
                    await sleep(ms);
                    if (publish()) break;
                  }
                })().catch(()=>{});
              }
            } catch {}
            if (typeof success==='function') return success.apply(this,values);
          };
        }
      } catch {}
      const result = original.apply(this,args);
      // SQNS rebuilds dentalFormula from its service in saveAll before posting the form.
      // Copy it in this turn, before the next edit or patient switch.
      if (formulaForm && (formulaForm.dentalFormula !== originalFormula || !submittedFormula)) {
        try { submittedFormula = storedFormula(formulaForm) || submittedFormula; } catch {}
      }
      return result;
    };
    clinicalHooks.add(ch);
  }
  function selectedClinicalVisit(c, id) {
    const ch = c.ch;
    if (!cardStillOpen(c) || !id || (visitIdentity(ch.selectedVisit) || clinicalId(ch.selectedVisitID)) !== id) return null;
    const valid = form => visitIdentity(form) === id && (!ownerId(form) || ownerId(form) === c.patient);
    const {form} = pageKey();
    if (valid(form)) return form;
    const root = typeof document !== 'undefined' && document.querySelector?.('[ng-controller="VisitFormController"]');
    for (let sc=root && scopeOf(root); sc && sc!==ch; sc=sc.$parent)
      if (valid(sc.form)) return sc.form;
    return null;
  }
  async function openClinicalVisit(c, visit) {
    const id = visitIdentity(visit), ch = c.ch;
    const editor = selectedClinicalVisit(c,id);
    if (editor) return editor;
    if (!cardStillOpen(c) || typeof ch.clickSelectVisit !== 'function' ||
        clinicalNavigationBlocked(c)) return null;
    selectHistoryVisit(ch,visit);
    for (let i=0; i<40 && cardStillOpen(c); i++) {
      const loaded = selectedClinicalVisit(c,id);
      if (loaded) return loaded;
      await sleep(150);
    }
    return null;
  }
  async function collectClinicalHistory(c, manual) {
    const ch = c.ch;
    let conflicts = 0, missing = [];
    let complete = true, formula = c.formula && manual ? false : null;
    if (!ch || !cardStillOpen(c)) return {conflicts,skipped:0,complete:false,formula};
    const initial = pageKey();
    while (cardStillOpen(c)) {
      const page = historyItems(c);
      missing = page.missing;
      conflicts += await submitClinical(c,page.items);
      if (!manual || ch.pageEnd !== false) break;
      if (typeof ch.clickLoadMore !== 'function') { complete = false; break; }
      const count = c.history.visits.length;
      apply(ch,()=>ch.clickLoadMore());
      for (let i=0; i<100; i++) {
        await sleep(150);
        if (!cardStillOpen(c) || pageKey().form !== initial.form || pageKey().vis !== initial.vis) throw Error();
        if (c.history.visits.length > count || ch.pageEnd === true) break;
        if (i===99) complete = false;
      }
      if (!complete) break;
    }
    if (!manual) return {conflicts,skipped:missing.length,complete,formula};
    const latest = latestFormulaVisit(c);
    // Start from the saved list. Open the newest visit when its formula is only in the editor.
    const selected = selectedClinicalVisit(c,visitIdentity(latest));
    let snapshot = c.formula && latest !== selected && storedFormula(latest);
    if (snapshot) {
      conflicts += await submitClinical(c,[formulaItem(c,snapshot)]);
      formula = true;
    }
    const targets = c.formula && latest ? [
      {visit:latest,...missing.find(entry=>visitIdentity(entry.visit) === visitIdentity(latest))},
      ...missing.filter(entry=>visitIdentity(entry.visit) !== visitIdentity(latest))
    ] : missing;
    const unresolved = new Set(missing.map(({visit})=>visitIdentity(visit)));
    for (const {visit,services,journals} of targets) {
      if (!cardStillOpen(c)) throw Error();
      const id = visitIdentity(visit);
      const needsFormula = c.formula && id === visitIdentity(latest) && !snapshot;
      if (!services && !journals && !needsFormula) continue;
      const editor = await openClinicalVisit(c,visit);
      if (!cardStillOpen(c)) throw Error();
      let visitItem, diaryItem;
      if (editor) {
        const comp = needsFormula ? visitFormulaComponent(ch,editor) : null;
        if (!clinicalDraft(editor,comp) && !visitEditorDirty()) {
          if (services) visitItem = visitSnapshot(c,{...editor,id});
          if (journals) {
            let diaries = journalItemsOf(c,editor) || journalItemsOf(c,ch.selectedVisit);
            if (!diaries) {
              const loaded = editorJournals(c,editor);
              if (loaded?.length && loaded.every(j=>j.id)) diaries = loaded;
            }
            diaryItem = journalSnapshot(c,visit,diaries);
          }
        }
        if (needsFormula) {
          let toggle;
          try {
            for (let i=0; i<20 && cardStillOpen(c) && selectedClinicalVisit(c,id) === editor; i++) {
              const current = visitFormulaComponent(ch,editor);
              if (clinicalDraft(editor,current)) break;
              snapshot = storedFormula(editor) || liveFormulaSnapshot(current);
              if (snapshot) break;
              if (i===0) toggle = expandClinicalFormula();
              await sleep(150);
            }
          } finally {
            if (toggle?.isConnected && cardStillOpen(c) && selectedClinicalVisit(c,id) === editor &&
                (toggle.getAttribute('aria-expanded') === 'true' || toggle.parentElement?.open)) toggle.click();
          }
          if (snapshot) {
            conflicts += await submitClinical(c,[formulaItem(c,snapshot)]);
            formula = true;
          }
        }
      }
      if ((!services || visitItem) && (!journals || diaryItem)) unresolved.delete(id);
      conflicts += await submitClinical(c,[visitItem,diaryItem].filter(Boolean));
      if (!editor) { complete = false; break; }
    }
    return {conflicts,skipped:unresolved.size,complete,formula};
  }
  async function collectClinical(c,manual) {
    if (clinicalBusy || !(manual ? sameClinicalPatient(c) : cardStillOpen(c,true))) return;
    clinicalBusy=true;
    const historyLink = manual && clinicalTabLink('#caseHistory');
    const planLink = manual && clinicalTabLink('#treatmentPlan');
    const nav = (historyLink || planLink || null)?.closest('.ui-tabs');
    const originalTab = nav?.querySelector('.ui-tabs-nav > .ui-state-active > a');
    const originalSelection = chScope()?.selectedVisit;
    const originalId = visitIdentity(originalSelection);
    const cancel = event => { if (event.isTrusted && c.manual) c.manual.cancelled = true; };
    try {
      refreshClinicalButtons();
      if (manual) {
        c.manual = {cancelled:false};
        if (typeof document !== 'undefined') {
          document.addEventListener?.('pointerdown',cancel,true);
          document.addEventListener?.('keydown',cancel,true);
        }
        if (historyLink && originalTab !== historyLink && !clinicalNavigationBlocked(c)) historyLink.click();
        if (historyLink) {
          for (let i=0; i<40 && cardStillOpen(c,true); i++) {
            const ch = chScope();
            if (Array.isArray(ch?.caseHistory?.visits)) {
              c.ch=ch;
              c.history=ch.caseHistory;
              observeSave(ch);
              if (ch.caseHistory.visits.length || ch.pageEnd === true || i>=10) break;
            }
            await sleep(150);
          }
        }
      }
      const result = await collectClinicalHistory(c,manual);
      if (manual && originalId && cardStillOpen(c) && visitIdentity(c.ch?.selectedVisit) !== originalId &&
          !clinicalNavigationBlocked(c)) {
        const original = visitsAll(c.ch).find(visit=>visitIdentity(visit) === originalId);
        if (original) await openClinicalVisit(c,original);
      }
      const plans = manual && (c.plans || c.prep) && cardStillOpen(c,true) ? await collectPlans(c) : null;
      return {...result,conflicts:result.conflicts+(plans?.conflicts || 0),plans,
        count:new Set([...c.sent].filter(key=>key.startsWith('visit:') || key.startsWith('journal:')).map(key=>key.split(':')[1])).size};
    } finally {
      if (manual) {
        if (originalTab?.isConnected && cardStillOpen(c,true) && !clinicalNavigationBlocked(c) &&
            !originalTab.parentElement?.classList.contains('ui-state-active'))
          originalTab.click();
        if (typeof document !== 'undefined') {
          document.removeEventListener?.('pointerdown',cancel,true);
          document.removeEventListener?.('keydown',cancel,true);
        }
        delete c.manual;
      }
      clinicalBusy=false;
      refreshClinicalButtons();
    }
  }
  let clinicalChecking=false;
  async function clinicalTick() {
    if (clinicalChecking || clinicalBusy) return;
    clinicalChecking=true;
    try {
      const ch=chScope();
      if (!ch && !PATV()?.current()?.id) { clinicalCard=null; clinicalInstance=null; return; }
      if (ch && !clinicalOpened.has(ch.caseHistory)) clinicalOpened.set(ch.caseHistory,Date.now());
      const status=await clinicalMessage('clinicalStatus');
      if (clinicalBusy) return;
      clinicalInstance=status.ok?status.instance:null;
      if (!clinicalInstance || ch!==chScope() || !meEid() || !localStorage.getItem("currentUserId")) { clinicalCard=null; return; }
      if (!cardStillOpen(clinicalCard,true)) {
        const patient=clinicalId(PATV()?.current()?.id);
        const sq = status.plans ? planTools() : null, tab = sq?.tabScope();
        if (!patient || (ch && !Array.isArray(ch.caseHistory?.visits))) return;
        if (!ch && PATV()?.current()?.src !== 'card' && clinicalId(sq?.clientOf(tab)) !== patient) return;
        const cardLink = clinicalTabLink('#caseHistory');
        if (!ch && sameClinicalPatient(clinicalCard) && clinicalCard.cardLink === cardLink) return;
        const anchor = ch?.caseHistory || cardLink || tab;
        if (anchor && !clinicalOpened.has(anchor)) clinicalOpened.set(anchor, Date.now());
        clinicalCard={actor:status.actor,ch,patient,cardLink,history:ch?.caseHistory,doctor:meEid(),user:localStorage.getItem('currentUserId'),
          instance:clinicalInstance,session:crypto.randomUUID(),opened:anchor ? clinicalOpened.get(anchor) : Date.now(), plans:status.plans===true,
          journals:status.journals===true,sent:new Set(),confirmed:new Set(),planReads:new Map(),prepReads:new Map(),prepSaves:new Map(),visitPlans:new Map(),journalSaves:new Map()};
        if (ch) observeSave(ch);
      }
      clinicalCard.journals=status.journals===true;
      clinicalCard.plans=status.plans===true;
      clinicalCard.prep=status.prep===true;
      clinicalCard.formula=status.formula===true;
      if (clinicalCard.plans) scanOpenedPlan(clinicalCard);
      if (clinicalCard.prep) scanOpenedPrep(clinicalCard);
      if (ch && (clinicalCard.journals || clinicalCard.history.visits.length!==clinicalCard.scanned ||
          clinicalCard.last!==clinicalCard.ch.selectedVisit)) {
        const c=clinicalCard, length=c.history.visits.length, last=c.ch.selectedVisit;
        if (await collectClinical(c,false)) { c.scanned=length; c.last=last; }
      }
    } finally { clinicalChecking=false; refreshClinicalButtons(); }
  }
  setInterval(()=>clinicalTick().catch(()=>{}),2000);
  function refreshClinicalButtons() {
    if (!root) return;
    for (const button of root.querySelectorAll('[data-clinical-sync]')) {
      button.hidden=!clinicalInstance || !button.dataset.clinicalSync;
      button.disabled=clinicalBusy;
      button.setAttribute('aria-busy',String(clinicalBusy));
      button.title=clinicalBusy?'Загружаю историю…':'Дозагрузить историю в ОМЕГУ';
      button.setAttribute('aria-label',button.title);
    }
    const more=root.querySelector('[data-vmore]');
    if (more) more.disabled=clinicalBusy;
  }
  function bindClinicalButton(anchor,header) {
    const patient=clinicalId(PATV()?.current()?.id);
    if (!anchor || !patient) return;
    const button=document.createElement('button');
    button.type='button';
    button.className=header?'x':'link';
    button.dataset.clinicalSync=patient;
    button.textContent='↻';
    button.onclick=async()=>{
      if (clinicalBusy || patient!==clinicalId(PATV()?.current()?.id)) return;
      const c=clinicalCard;
      if (!sameClinicalPatient(c) || c.patient!==patient)
        return toast('Карточка пациента ещё загружается.','bad');
      if (c.conflict) return toast('Данные изменились. Откройте карточку заново.','bad');
      try {
        const result=await collectClinical(c,true);
        if (!result || !sameClinicalPatient(c)) return;
        if (isOpen && VIEW==='svc' && VLIST) render();
        if (result.conflicts || c.conflict) return toast('Данные изменились. Откройте карточку заново.','bad');
        const plans=result.plans;
        const partial=result.skipped || !result.complete || (plans && plans.skipped!==0) || result.formula===false;
        const planSummary=!plans?'':plans.skipped===null?' · список планов SQNS не загрузился':
          ' · планов: '+plans.count+(c.prep?' · подготовок: '+plans.carriers:'')+
          (plans.skipped?' · пропущено планов: '+plans.skipped:'');
        toast((partial?'История прочитана частично. ':'')+'Обработано визитов: '+result.count+
          (result.skipped?' · пропущено: '+result.skipped:'')+planSummary+
          (result.formula===null?'':result.formula?' · зубная формула прочитана':
            ' · SQNS не отдала сохранённую зубную формулу')+
          '. Отправка в фоне.',partial?'bad':'ok');
      } catch {
        if (sameClinicalPatient(c)) toast('Дозагрузка прервана. Собранные данные сохранены в очереди.','bad');
      }
    };
    anchor.before(button);
    refreshClinicalButtons();
  }
  window.addEventListener('message',e=>{
    if (e.origin!==location.origin || e.source!==window || e.data?.sqnsgc!=='clinicalConflict') return;
    const c=clinicalCard;
    if (c?.patient===e.data.patient && cardStillOpen(c,true)) {
      c.conflict=true;
      if (root) toast('Данные изменились. Откройте карточку заново.','bad');
    }
  });
  function visitsBody() {
    const ch = chScope();
    if (!ch) return { body: '<div class="card empty">Откройте карточку пациента — вкладку «История болезни».</div>', foot: '' };
    const V = visitsAll(ch), today = new Date();
    let h = '<div class="sec"><button class="btn pri" data-vnew="1" style="width:100%"' + (VBUSY ? ' disabled' : '') + '>' + (VBUSY ? '⏳ Открываю… (если SQNS спрашивает про сохранение — ответьте)' : '＋ Новый визит') + '</button></div>';
    h += '<div class="sec"><h2>Визиты пациента · ' + V.length + '</h2><div class="hlist vlist">';
    V.forEach((v) => {
      const d = vDate(v), cur = ch.selectedVisit === v || (v.id && v.id === ch.selectedVisitID), sv = vSvc(v), k = vKind(v), doc = vDoc(v);
      const key = String(v.id != null ? v.id : 'u' + v.__id__);
      const what = (sv.length ? vSummary(v) : '') || (v.id ? 'Без услуг' : 'Новый визит, не сохранён');
      h += '<div class="he' + (k ? ' k-' + k : '') + (cur ? ' open' : '') + '"><button class="hr" data-vpick="' + esc(key) + '"' + (VBUSY ? ' disabled' : '') + '><span class="hdt">' + esc(dmyS(d)) + (v.startTime ? '<i>' + esc(v.startTime) + '</i>' : '') + (sameDay(d, today) ? '<i>сегодня</i>' : '') + '</span>' +
        '<span class="htt"><b>' + esc(cut(what, 140)) + '</b></span>' + (cur ? '<span class="hcur">текущий</span>' : '') +
        (doc ? '<span class="hdoc" title="' + esc(doc.name) + '"><span class="hdd" style="background:' + esc(doc.color || '#94a3b8') + '"></span>' + esc(doc.name) + '</span>' : '') + '</button>' + (v.id ? phBtn(v, key, true) : '') + '</div>';
    });
    h += '</div>';
    if (ch.caseHistory && ch.pageEnd === false && typeof ch.clickLoadMore === 'function') h += '<button class="morebtn" data-vmore="1">▾ Загрузить ещё</button>';
    h += '<div class="hint" style="margin-top:8px">Клик по визиту — открыть его в SQNS и добавлять услуги в него. Цвет: зелёный — терапия, красный — хирургия, синий — ортопедия.</div></div>';
    const back = ch.selectedVisit ? '<button class="btn sec2" data-vback="1">← К услугам открытого визита</button>' : '';
    return { body: h, foot: back };
  }
  function renderVisits(P) {
    const prevScroll = P.querySelector('.body') ? P.querySelector('.body').scrollTop : 0;
    const v = visitsBody();
    P.innerHTML = '<div class="hd"><div style="font-size:26px">🗓</div><h1>Визиты<small>выберите визит или создайте новый · v' + ENGINE_VERSION + serverStatus() + '</small></h1>' +
      '<button class="x" id="close">×</button></div><div class="body">' + alertBar() + v.body + '</div><div class="ft">' + v.foot + '</div>';
    P.querySelector('#close').onclick = closePanel;
    bindClinicalButton(P.querySelector("#close"),true);
    bindVisits(P);
    const body = P.querySelector('.body'); if (body) body.scrollTop = prevScroll;
  }
  function bindVisits(P) {
    const on = (sel, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener('click', fn));
    on('[data-vnew]', () => newVisit());
    on('[data-vpick]', (e) => pickVisit(e.currentTarget.dataset.vpick));
    on('[data-vlist]', () => { VLIST = true; render(); });
    on('[data-vph]', (e) => { e.stopPropagation(); if (!PHV()) return; const k = e.currentTarget.dataset.vph; PHV().openVisit(k === 'cur' ? null : k); });
    on('[data-vback]', () => { VLIST = false; render(); });
    on('[data-sched]', () => openSched());
    on('[data-vmore]', async () => { const ch = chScope(); if (!ch) return; apply(ch, () => ch.clickLoadMore()); await sleep(1200); render(); });
  }
  function renderSvc(P) {
    if (VLIST) { renderVisits(P); return; }
    const prevScroll = P.querySelector('.body') ? P.querySelector('.body').scrollTop : 0;
    const v = SVCV().render(SVC_API);
    P.innerHTML = '<div class="hd"><div style="font-size:26px">🧾</div><h1>Визит · услуги<small>услуг в визите: ' + S.services.length + ' · v' + ENGINE_VERSION + serverStatus() + '</small></h1>' +
      '<button class="x" id="refresh" title="Перечитать страницу">↻</button><button class="x" id="close">×</button></div><div class="body">' + alertBar() + visitBar() + v.body + '</div><div class="ft">' + phFoot() + schedFoot() + v.foot + '</div>';
    P.querySelector('#close').onclick = closePanel;
    P.querySelector('#refresh').onclick = () => { buildInitialState(); render(); toast('Данные страницы перечитаны'); };
    bindViews(P); SVCV().bind(P, SVC_API); bindVisits(P);
    const body = P.querySelector('.body'); if (body) body.scrollTop = prevScroll;
  }
  /* =====================================================================
   *  7а. ИСТОРИЯ МЕДЗАПИСЕЙ — прошлые дневники пациента строками (только дневник, без протокола ЕГИСЗ)
   * ===================================================================== */
  let HVIEW = null;            // null — само («История», если дневника в визите нет); 'new' / 'hist' — выбрал врач
  let HOPEN = null, HEDIT = null, HQ = '', HK = '';
  const HCACHE = new WeakMap();
  const HSEC = [['complaints', 'complaints'], ['dentalHistory', 'anamnesisMorbi'], ['generalAnamnesis', 'anamnesisVitae'], ['objectively', 'objective'], ['statusLocalis', 'statusLocalis'],
    ['xray', 'xray'], ['diagnosis', 'diagnosis'], ['treatment', 'treatment'], ['recommendations', 'recommendations'], ['prognosis', 'prognosis']];
  const hHandle = (it) => (it && it.section && it.section.handle) || '';
  const hLabel = (it) => { const m = HSEC.find((x) => x[0] === hHandle(it)); return m ? DIARY_LABELS[m[1]] : String((it.section && (it.section.name || it.section.title)) || 'Раздел'); };
  const hOrder = (it) => { const i = HSEC.findIndex((x) => x[0] === hHandle(it)); return i < 0 ? 99 : i; };
  // HTML дневника разбираем в отдельном неактивном документе: ничего не выполняется и не загружается
  const parseH = (h) => { try { return new DOMParser().parseFromString('<body>' + String(h || '') + '</body>', 'text/html').body; } catch (e) { return null; } };
  function hText(h) {
    const b = parseH(String(h || '').replace(/<table[\s\S]*?<\/table>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d)>/gi, '\n'));
    return ((b && b.textContent) || '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
  }
  const SAFE_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'SPAN', 'DIV', 'SUP', 'SUB', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'COL', 'COLGROUP']);
  const DROP_TAGS = /^(SCRIPT|STYLE|IFRAME|FRAME|OBJECT|EMBED|IMG|SVG|MATH|LINK|META|BASE|FORM|INPUT|BUTTON|TEXTAREA|SELECT|VIDEO|AUDIO|SOURCE|TEMPLATE)$/;
  function safeHtml(h) {
    const body = parseH(h); if (!body) return esc(hText(h));
    const walk = (n) => [...n.childNodes].forEach((c) => {
      if (c.nodeType === 3) return;
      if (c.nodeType !== 1) { c.remove(); return; }
      if (DROP_TAGS.test(c.tagName)) { c.remove(); return; }
      walk(c);
      if (!SAFE_TAGS.has(c.tagName)) { c.replaceWith(...c.childNodes); return; }
      [...c.attributes].forEach((a) => { const k = a.name.toLowerCase();
        if (k === 'colspan' || k === 'rowspan') return;
        if (k === 'style' && !/url\s*\(|expression|javascript|@import|position\s*:/i.test(a.value)) return;
        c.removeAttribute(a.name); });
    });
    walk(body);
    return body.innerHTML;
  }
  const hDate = (x) => {
    const m = String(x || '').match(/^(\d{2})\.(\d{2})\.(\d{4})/); if (m) return { s: m[0], t: new Date(+m[3], m[2] - 1, +m[1]).getTime() };
    const d = x ? new Date(x) : null; if (!d || isNaN(d)) return { s: '', t: 0 };
    const p2 = (n) => String(n).padStart(2, '0');
    return { s: p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + d.getFullYear(), t: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() };
  };
  // «Кариес дентина зуба 1.6 (I класс по Блэку), K02.1.» → «Кариес дентина 1.6»
  function shortDiag(line) {
    let x = String(line || '').trim();
    const k081 = /^K08\.1 Потеря зубов вследствие несчастного случая, удаления или локальной периодонтальной болезни\.?\s*/i;
    if (k081.test(x)) { x = x.replace(k081, ''); if (!x) return 'Вторичная адентия'; }
    x = x.replace(/^K08\.8 Другие уточн[её]нные изменения зубов и их опорного аппарата:?\s*/i, '');
    x = x.replace(/[.;]\s*$/, '').replace(/,?\s*[KZ]\d{2}(\.\d{1,2})?\.?\s*$/i, '').replace(/^[KZ]\d{2}(\.\d{1,2})?\s+/i, '');
    x = x.replace(/\s*\([^)]*по Блэку\)/i, '').replace(/\s(зуба|зубов|зубе|зубах)\s(?=\d\.\d)/g, ' ').replace(/[.;,]\s*$/, '');
    return x.charAt(0).toUpperCase() + x.slice(1);
  }
  const cut = (s, n) => { s = String(s || '').trim(); if (s.length <= n) return s; const c = s.slice(0, n); const i = c.lastIndexOf(' '); return (i > n * 0.6 ? c.slice(0, i) : c).replace(/[,.;:\s]+$/, '') + '…'; };
  function hDoc(v, j) {
    const ids = [v && v.employeeID, v && v.employee && v.employee.id, j && j.creatorID, j && j.creator && j.creator.id].filter((x) => x != null && x !== '');
    for (const id of ids) { const w = DOCS() && DOCS().who ? DOCS().who(id) : null; if (w) return w; }
    const o = [v && v.employee, j && j.creator].find((x) => x && typeof x === 'object');
    let n = o && String(o.initialsName || o.shortName || o.fullName || o.name || '').trim();
    if (n && !/\./.test(n)) { const w = n.split(/\s+/); if (w.length >= 2) n = w[0] + ' ' + w.slice(1, 3).map((x) => x[0] + '.').join(''); }   // «Фамилия Имя Отчество» → «Фамилия И.О.»
    if (!n) return null;
    const col = String(o.color || '').replace(/^#/, '');
    return { name: n, ini: n.replace(/\./g, ' ').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase(), color: /^[0-9a-f]{6}$/i.test(col) ? '#' + col : null };
  }
  // вид записи — по тексту дневника: хирургия → ортопедия → терапия
  const KINDS = { ther: 'Терапия', surg: 'Хирургия', ortho: 'Ортопедия' };
  function hKind(T) {
    const tr = T('treatment'), all = [T('diagnosis'), tr, T('statusLocalis')].join(' ');
    if (/гемостаз достигнут|синдесмотом|ложа под имплантат|имплантат[^.]*установлен|синус-лифт|направленная костная|формировател\S* десны|послеоперационн|снятие швов|остеоинтеграц/i.test(tr)) return 'surg';
    if (/ортопед|протез|коронк|оттиск|винир|вкладк|K08\.[18]\b/i.test(tr + ' ' + T('diagnosis'))) return 'ortho';
    if (/K0[2-5]\.|кариес|пульпит|периодонтит|пломб|гигиен|канал|герметизац|фторирован/i.test(all)) return 'ther';
    return '';
  }
  function journalHtml(html, doc = document) {
    // Template contents are inert. Rebuild only the formatting the diary displays.
    const input = doc.createElement('template');
    input.innerHTML = html;
    const output = doc.createDocumentFragment();
    const tags = new Set('p br b strong i em u s ul ol li table thead tbody tfoot tr td th span div sup sub h1 h2 h3 h4 h5 h6 col colgroup'.split(' '));
    const dropped = new Set('script style iframe frame object embed img svg math link meta base form input button textarea select video audio source template'.split(' '));
    const styles = ['color', 'background-color', 'text-align', 'vertical-align', 'font-weight', 'font-style',
      'text-decoration-line', 'font-size', 'white-space', 'width', 'min-width', 'height', 'padding', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-collapse'];
    function append(parent, source, depth = 0) {
      if (depth > 100) return;
      if (source.nodeType === 3) { parent.append(source.data); return; }
      if (source.nodeType !== 1 || source.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
      const tag = source.localName;
      if (dropped.has(tag)) return;
      const node = tags.has(tag) ? doc.createElement(tag) : null;
      if (node) {
        for (const attr of ['rowspan', 'colspan', 'span', 'border', 'cellpadding', 'cellspacing']) {
          const value = source.getAttribute(attr);
          if (/^[1-9][0-9]?$/.test(value || '')) node.setAttribute(attr, value);
        }
        for (const prop of styles) {
          const value = source.style.getPropertyValue(prop);
          if (value && /^[a-z0-9#.,% ()+-]+$/i.test(value) &&
              !(/\b(?!rgba?\(|hsla?\()[a-z-]+\(/i.test(value))) node.style.setProperty(prop, value);
        }
        parent.append(node);
      }
      for (const child of source.childNodes) append(node || parent, child, depth + 1);
    }
    for (const node of input.content.childNodes) append(output, node);
    return output;
  }
  function hEntry(v, j, cur, i) {
    const items = (j.journalItems || []).filter((it) => it && it.section);
    const sig = items.map((it) => String(it.content || '').length).join(',') + '|' + (j.startDate || '') + (j.startTime || '');
    const c = HCACHE.get(j); if (c && c.sig === sig) return c.e;
    const e = describeJournal(v, j, cur, i);
    HCACHE.set(j, { sig, e });
    return e;
  }
  function describeJournal(v, j, cur, i) {
    const items = (j.journalItems || []).filter((it) => it && it.section);
    const filled = items.filter((it) => hText(it.content) || /<table/i.test(String(it.content || ''))).sort((a, b) => hOrder(a) - hOrder(b));
    let e = null;
    if (filled.length) {
      const T = (h) => { const it = filled.find((x) => hHandle(x) === h); return it ? hText(it.content) : ''; };
      const dx = T('diagnosis').split(/\n|;\s+/).map(shortDiag).filter(Boolean);
      const mkb = [...new Set((T('diagnosis').match(/\b[KZ]\d{2}\.\d{1,2}\b/g) || []))];
      const tr = T('treatment').split('\n').filter((x) => x && !/анестези/i.test(x.slice(0, 60)));
      const first = tr.length ? tr[0].split(/(?<=[^.\s]{3}\.)\s+/)[0] : '';
      const title = dx.length ? cut(dx.slice(0, 2).join(' · '), 90) : cut(first, 90) || 'Медзапись';
      const sub = dx.length ? cut(first, 100) : '';
      const D = hDate(j.startDate || v.date || v.startDate);
      const all = filled.map((it) => hText(it.content)).join(' ').toLowerCase();
      const kind = hKind(T);
      e = { key: String(v.id != null ? v.id : v.visitID) + ':' + (j.id != null ? j.id : i), v, j, cur, date: D.s, t: D.t, time: j.startTime || '', title, sub, mkb, kind,
        doc: hDoc(v, j), items: filled, search: all + ' ' + all.replace(/(\d)\.(\d)/g, '$1$2') + ' ' + D.s + ' ' + (KINDS[kind] || '').toLowerCase() };
    }
    return e;
  }
  function histEntries() {
    const pg = PAGE || {}, vis = (pg.history && pg.history.visits) || [], cid = pg.visitId;
    // номер визита SQNS бывает числом в одном месте и строкой в другом — сравниваем как строки
    const same = (a, b) => a != null && b != null && String(a) === String(b);
    const isCur = (v) => cid != null && (same(v.id, cid) || same(v.visitID, cid));
    let out = [];
    vis.forEach((v) => { if (!v) return; const cur = isCur(v); const js = cur && (pg.visitJournals || []).length ? pg.visitJournals : (v.journals || []);
      js.forEach((j, i) => { if (j) { const e = hEntry(v, j, cur, i); if (e) out.push(e); } }); });
    if (cid != null && !vis.some(isCur)) (pg.visitJournals || []).forEach((j, i) => { const e = j && hEntry({ id: cid, date: pg.visitDate }, j, true, i); if (e) out.push(e); });
    // один дневник — одна строка: тот же дневник из истории и из открытого визита (или визит, пришедший в истории дважды) — показываем один раз;
    // ключ строки уникальный, иначе клик раскрывает сразу несколько строк
    const seenJ = new Set(), seenK = {};
    out = out.filter((e) => e.cur).concat(out.filter((e) => !e.cur)).filter((e) => { const jid = e.j && e.j.id != null && e.j.id !== '' ? String(e.j.id) : null; if (!jid) return true; if (seenJ.has(jid)) return false; seenJ.add(jid); return true; });
    out.forEach((e) => { const k = e.key; seenK[k] = (seenK[k] || 0) + 1; e.ukey = seenK[k] > 1 ? k + '#' + seenK[k] : k; });
    return out.sort((a, b) => (b.t - a.t) || String(b.time).localeCompare(String(a.time)));
  }
  // правка дневника открытого визита: текст правится, таблицы (зубная формула) сохраняются как были
  const tablesOf = (h) => (String(h || '').match(/<table[\s\S]*?<\/table>/gi) || []).join('');
  function histOpen(e) {
    const ed = HEDIT === e.ukey && e.cur;
    let h = '<div class="hbody">';
    if (ed) {
      const secs = (e.j.journalItems || []).filter((it) => it && it.section && (hOrder(it) < 99 || hText(it.content))).sort((a, b) => hOrder(a) - hOrder(b));
      h += secs.map((it) => { const n = (e.j.journalItems || []).indexOf(it), tb = tablesOf(it.content);
        return '<div class="hsec"><div class="hl">' + esc(hLabel(it)) + (tb ? ' <span class="hint">· таблица формулы сохранится</span>' : '') + '</div><textarea data-hti="' + n + '">' + esc(hText(it.content)) + '</textarea></div>'; }).join('');
      h += '<div class="hbtn"><button class="btn sec2" data-hcancel="1">Отмена</button><button class="btn pri" data-hsave="' + esc(e.ukey) + '">Сохранить в дневник</button></div>';
    } else {
      h += e.items.map((it) => { const c = String(it.content || ''), tb = /<table/i.test(c);
        return '<div class="hsec"><div class="hl">' + esc(hLabel(it)) + '</div><div class="hv' + (tb ? ' ftab' : '') + '">' + safeHtml(c) + '</div></div>'; }).join('');
      const vid = e.v.id ?? e.v.visitID;
      if (vid != null) h += '<div data-hphotos="' + esc(String(vid)) + '"></div>';
      h += '<div class="hbtn">' + (e.mkb.length ? '<span class="hint">МКБ: ' + e.mkb.map(esc).join(', ') + '</span>' : '') + '<span class="sp"></span>' +
        (e.cur ? '<button class="btn sec2" data-hedit="' + esc(e.ukey) + '">✏️ Править</button>' : '<span class="hint">только чтение · править можно медзаписи открытого визита</span>') + '</div>';
    }
    return h + '</div>';
  }
  function histBody(L, ctx) {
    let h = '';
    if (!ctx && document.querySelector('[ng-controller="VisitFormController"]')) h += '<div class="card hmk"><span>В визите ещё нет дневника приёма.</span><button class="btn pri" id="mkdiary">＋ Создать дневник</button></div>';
    if (!L.length) return h + '<div class="card empty">Прошлых медзаписей у пациента не найдено.<br><span class="hint">Список берётся из истории болезни на странице пациента — откройте карточку пациента.</span></div>';
    const KN = {}; L.forEach((e) => { if (e.kind) KN[e.kind] = (KN[e.kind] || 0) + 1; });
    if (Object.keys(KN).length > 1) h += '<div class="hkf"><button class="hkc' + (!HK ? ' on' : '') + '" data-hkf="">Все · ' + L.length + '</button>' +
      Object.keys(KINDS).filter((k) => KN[k]).map((k) => '<button class="hkc k-' + k + (HK === k ? ' on' : '') + '" data-hkf="' + k + '"><i></i>' + KINDS[k] + ' · ' + KN[k] + '</button>').join('') + '</div>';
    h += '<div class="hsrch"><input type="text" id="hq" placeholder="Поиск: зуб (3.6), диагноз, врач, дата…" value="' + esc(HQ) + '"><span class="hint" id="hqn"></span></div><div class="hlist">';
    L.forEach((e) => {
      const open = HOPEN === e.ukey, d = e.doc;
      h += '<div class="he' + (e.kind ? ' k-' + e.kind : '') + (open ? ' open' : '') + '" data-hk="' + (e.kind || '') + '" data-hs="' + esc(e.search + ' ' + (d ? d.name.toLowerCase() : '')) + '">' +
        '<button class="hr" data-hopen="' + esc(e.ukey) + '"><span class="hdt">' + esc(e.date || '—') + (e.time ? '<i>' + esc(e.time) + '</i>' : '') + '</span>' +
        '<span class="htt"><b>' + esc(e.title) + '</b>' + (e.sub ? '<span>' + esc(e.sub) + '</span>' : '') + '</span>' +
        (e.cur ? '<span class="hcur">этот визит</span>' : '') +
        (d ? '<span class="hdoc" title="' + esc(d.name) + '"><span class="hdd" style="background:' + esc(d.color || '#94a3b8') + '"></span>' + esc(d.name) + '</span>' : '') +
        '<span class="hcv">' + (open ? '▴' : '▾') + '</span></button>' + (open ? histOpen(e) : '') + '</div>';
    });
    return h + '</div>';
  }
  function histFilter(P) {
    const toks = HQ.toLowerCase().replace(/(\d)\.(\d)/g, '$1.$2').split(/\s+/).filter(Boolean);
    let n = 0, all = 0;
    P.querySelectorAll('.he').forEach((el) => { all++; const s = el.dataset.hs || ''; const ok = toks.every((t) => s.includes(t)) && (!HK || el.dataset.hk === HK); el.style.display = ok ? '' : 'none'; if (ok) n++; });
    const c = P.querySelector('#hqn'); if (c) c.textContent = toks.length || HK ? 'найдено: ' + n + ' из ' + all : '';
  }
  function histSave(key) {
    const L = histEntries(), e = L.find((x) => x.ukey === key); if (!e || !e.cur) return;
    const P = root.getElementById('panel'); const vals = {};
    P.querySelectorAll('[data-hti]').forEach((t) => { vals[+t.dataset.hti] = t.value; });
    const own = allJournals().find((x) => x.j === e.j);
    let sc = own && own.sc;
    if (!sc) { try { sc = ng().element(document.querySelector('[ng-app]')).injector().get('$rootScope'); } catch (er) { sc = null; } }
    if (!sc) { toast('Дневник не найден на странице', 'bad'); return; }
    let n = 0;
    apply(sc, () => { Object.keys(vals).forEach((k) => { const it = e.j.journalItems[+k]; if (!it) return;
      const nv = tablesOf(it.content) + textToHtml(vals[k]); if (hText(nv) !== hText(it.content)) { it.content = nv; n++; } }); });
    HEDIT = null; render();
    toast(n ? 'Изменено разделов: ' + n + '. Сохраните визит в SQNS.' : 'Изменений нет', n ? 'ok' : 'warn');
  }
  function bindHist(P) {
    const gallery = P.querySelector('[data-hphotos]');
    if (gallery) PHV()?.historyPhotos?.(gallery, patId(), gallery.dataset.hphotos);
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    on('[data-hv]', 'click', (e) => { HVIEW = e.currentTarget.dataset.hv; HEDIT = null; render(); });
    on('[data-hopen]', 'click', (e) => { const k = e.currentTarget.dataset.hopen; if (HEDIT && HEDIT !== k) HEDIT = null; HOPEN = HOPEN === k ? null : k; if (!HOPEN) HEDIT = null; render();
      const el = [...P.querySelectorAll('[data-hopen]')].find((x) => x.dataset.hopen === k); if (el && HOPEN) el.scrollIntoView({ block: 'nearest' }); });
    on('[data-hkf]', 'click', (e) => { HK = e.currentTarget.dataset.hkf; P.querySelectorAll('[data-hkf]').forEach((b) => b.classList.toggle('on', b.dataset.hkf === HK)); histFilter(P); });
    on('[data-hedit]', 'click', (e) => { HEDIT = e.currentTarget.dataset.hedit; render(); });
    on('[data-hcancel]', 'click', () => { HEDIT = null; render(); });
    on('[data-hsave]', 'click', (e) => histSave(e.currentTarget.dataset.hsave));
    const q = P.querySelector('#hq');
    if (q) { q.addEventListener('input', () => { HQ = q.value; histFilter(P); }); q.addEventListener('keydown', (e) => e.stopPropagation()); }
    P.querySelectorAll('.hbody textarea').forEach((t) => { const fit = () => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }; fit(); t.addEventListener('input', fit); t.addEventListener('keydown', (e) => e.stopPropagation()); });
    histFilter(P);
  }

  // «План» сам открывает вкладку «Планы лечения» SQNS; ушли из «Плана» в «Услуги» / «Медзапись» / «Первичный приём» — вернуть вкладку, с которой пришли (визит)
  let PLAN_FROM = null;
  const tabsApi = () => (globalThis.SQNSMZ_SVCVIEW || {}).tabs;
  function planTabBack() {
    if (!PLAN_FROM || VIEW === 'plan' || VIEW === 'print') return;
    const h = PLAN_FROM; PLAN_FROM = null;
    if (!['svc', 'diary', 'prim', 'fview'].includes(VIEW)) return;
    const T = tabsApi(); if (T && T.now() === '#treatmentPlan') T.go(h);
  }
  function renderPat(P) {
    const v = PATV().render(SVC_API);
    P.innerHTML = '<div class="hd"><div style="font-size:26px">👤</div><h1>Пациенты<small>поиск по ФИО или телефону · открыть карточку · v' + ENGINE_VERSION + serverStatus() + '</small></h1>' +
      '<button class="x" id="close">×</button></div><div class="body">' + v.body + '</div><div class="ft">' + v.foot + '</div>';
    P.querySelector('#close').onclick = closePanel;
    bindClinicalButton(P.querySelector('.pnow [data-pp="closecard"]'),false);
    PATV().bind(P, SVC_API);
    renderDock();
  }
  function render() {
    const P = root.getElementById('panel');
    if (VIEW === 'printSettings' || VIEW === 'recSettings') { renderPrint(P); return; }
    const ctx = getCtx();
    if (VIEW === 'pat' && PATV()) { if (PLANV()) PLANV().leave(); if (PRINTV()) PRINTV().leave(); if (PRIMV()) PRIMV().leave(); renderPat(P); return; }
    planTabBack();
    if (!S) buildInitialState();
    if (VIEW !== 'prim' && VIEW !== 'fview' && PRIMV()) PRIMV().leave();
    if ((VIEW === 'prim' || VIEW === 'fview') && PRIMV()) { if (PLANV()) PLANV().leave(); if (PRINTV()) PRINTV().leave(); renderPrim(P, VIEW === 'fview' ? 'formula' : 'prim'); return; }
    if (VIEW === 'prep' && PREPV()) { if (PLANV()) PLANV().leave(); if (PRINTV()) PRINTV().leave(); renderPrep(P); return; }
    if (VIEW === 'plan' && PLANV()) { renderPlan(P); return; }
    if (VIEW !== 'print' && PRINTV()) PRINTV().leave();
    if (VIEW === 'ticket') { if (PLANV()) PLANV().leave(); renderPrint(P,true); return; }
    if (VIEW === 'print' && PRINTV()) { if (PLANV()) PLANV().leave(); renderPrint(P); return; }
    if (PLANV()) PLANV().leave();   // из «Плана» в «Услуги» / «Медзапись»: вернуть состояние вкладки «Услуги»
    if (VIEW === 'svc' && SVCV()) { renderSvc(P); return; }
    const prevScroll = P.querySelector('.body') ? P.querySelector('.body').scrollTop : 0;
    if (!S) buildInitialState();
    const pi = positionInfo(); const ti = timeInfo(ctx); const iss = issues(ctx); const hasBad = iss.some((i) => i.lvl === 'bad' && !/код не подтверждён/.test(i.text));
    S.blocks.forEach((b) => (tplById(b.tpl).params || []).forEach((pr) => { if (pr.type === 'perTooth') (pr.rowsFor ? pr.rowsFor(b) : b.teeth).forEach((t) => ptRow(b, pr, t)); }));
    const R = compose();

    let h = '<div class="hd"><div style="font-size:26px">🦷</div><h1>Медзапись<small>' +
      (ctx ? (ctx.list.length > 1 ? 'Дневников в визите: ' + ctx.list.length : 'Дневник найден') + ' · услуг в визите: ' + S.services.length : 'Дневник не найден') + ' · v' + ENGINE_VERSION + serverStatus() + '</small></h1><button class="x" id="refresh" title="Перечитать страницу (планы, формулу, услуги)">↻</button><button class="x" id="close">×</button></div><div class="body">' + alertBar();

    // «Новая медзапись» / «История»: по умолчанию история — если в визите нет дневника
    const HL = histEntries(), hv = HVIEW || (ctx ? 'new' : 'hist');
    if (HL.length || !ctx) h += '<div class="seg hseg"><button data-hv="new" class="' + (hv === 'new' ? 'on' : '') + '">📝 Новая медзапись</button><button data-hv="hist" class="' + (hv === 'hist' ? 'on' : '') + '">🗂 История · ' + HL.length + '</button></div>';
    if (hv === 'hist') { h += histBody(HL, ctx) + '</div>'; P.innerHTML = h; bind(P); bindHist(P); const bd = P.querySelector('.body'); if (bd) bd.scrollTop = prevScroll; return; }

    // визит без услуг: продолжение лечения или шаблон вручную (дневник без услуг не запрещаем)
    if (!S.services.length) {
      h += contCard();
      if (!S.contPick.size && !S.manualOk) { h += '</div>'; P.innerHTML = h; bind(P); bindHist(P); return; }
    }

    if (!ctx) {
      h += '<div class="card empty">Откройте визит пациента.<br>Если дневника ещё нет — создам его со стандартным шаблоном.<br><br>' +
        '<button class="btn pri" id="mkdiary" style="flex:none">＋ Создать дневник приёма</button><br><br><button class="link" id="rescan">Обновить</button></div></div>';
      P.innerHTML = h; bind(P); bindHist(P); return;
    }
    if (ctx.list.length > 1) {
      h += '<div class="card"><div class="subh" style="margin-top:0">В какой дневник вставлять</div><div class="seg">' + ctx.list.map((x, i) =>
        '<button data-jpick="' + x.idx + '" class="' + (x.j === ctx.j ? 'on' : '') + '">Дневник ' + (i + 1) + (x.j.startTime ? ' · ' + esc(x.j.startTime) : '') + (jEmpty(x.j) ? ' · пустой' : ' · заполнен') + '</button>').join('') +
        '</div><div class="hint" style="margin-top:6px">Выбирайте тот, что открыт в SQNS. По умолчанию — последний пустой.</div></div>';
    }

    // Шаблоны: что выбрано и быстрый выбор
    const userBlocks = S.blocks.filter((b) => !tplById(b.tpl).fixed && !tplById(b.tpl).switchable);
    h += '<div class="sec"><h2>Шаблоны</h2><div class="card">' +
      (userBlocks.length ? '' : '<div class="hint" style="margin:0 0 8px">Шаблон не выбран — услуги не распознаны или их ещё нет. Выберите вручную:</div>') +
      '<div class="tiles">' + TEMPLATES.filter((t) => !t.fixed && !t.switchable && tplAllowed(t)).map((t) => {
        const bs = userBlocks.filter((b) => b.tpl === t.id), n = bs.length, auto = bs.some((b) => b.src === 'service'), byPlan = bs.some((b) => b.src === 'auto');
        return '<button class="tile' + (n ? ' on' : '') + '" data-add="' + t.id + '" title="Добавить блок «' + esc(t.title) + '»">' +
          '<span class="ti-ic">' + t.icon + '</span><span class="ti-t">' + esc(t.title) + '</span>' +
          (n ? '<span class="ti-n">' + (n > 1 ? '×' + n : '✓') + '</span>' : '<span class="ti-p">＋</span>') +
          (n ? '<span class="ti-s">' + (auto ? 'из услуг' : bs.some((b) => b.contId) ? 'продолжение' : byPlan ? 'по плану' : 'вручную') + '</span>' : '') + '</button>';
      }).join('') + '</div><div class="hint" style="margin-top:6px">Нажмите, чтобы добавить блок. Сменить шаблон блока — в его заголовке, удалить — ×.</div></div></div>';

    // Услуги визита
    h += '<div class="sec"><h2>Услуги визита</h2><div class="card">' + (S.services.length ? S.services.map((s) => {
      const isRec = POSITION_BY_CODE.some(([c]) => s.code.startsWith(c));
      const rule = ruleFor(s);
      if (rule) return '<div class="svc"><span class="cd">' + esc(s.code) + '</span><span class="nm">' + esc(s.name.replace(/^\S+\s/, '')) +
        (s.teeth.length ? ' ' + s.teeth.map((t) => '<span class="tchip">' + fmtTooth(t) + '</span>').join(' ') : '') + '</span>' + badge(rule.unmatched ? 'warn' : 'ok', rule.unmatched ? rule.label + ': нет шаблона' : rule.label) + '</div>';
      const tpl = TEMPLATES.find((t) => (t.triggers || []).some((c) => s.code.startsWith(c)));
      return '<div class="svc"><span class="cd">' + esc(s.code) + '</span><span class="nm">' + esc(s.name.replace(/^\S+\s/, '')) +
        (s.teeth.length ? ' ' + s.teeth.map((t) => '<span class="tchip">' + fmtTooth(t) + '</span>').join(' ') : '') + '</span>' +
        (isRec ? badge('ok', 'приём') : s.badge ? badge('ok', s.badge) : tpl ? badge('ok', tpl.title) : badge('warn', 'нет шаблона')) + '</div>';
    }).join('') : '<div class="hint">Услуги не найдены</div>') + '</div></div>';

    // Блоки
    h += '<div class="sec"><h2>Блоки записи</h2>';
    S.blocks.forEach((b) => {
      const t = tplById(b.tpl);
      if (t.switchable) {
        h += '<div class="card' + (b.off ? ' offc' : '') + '"><div class="ch"><span class="em">' + t.icon + '</span><span class="ti">' + esc(t.title) + '</span>' +
          (b.off ? '<span class="hint">' + esc(t.offNote || 'выключен') + '</span>' : b.src === 'auto' ? badge('ok', b.autoNote || 'подобран автоматически') : '') +
          '<button class="tg' + (b.off ? '' : ' on') + '" data-swb="' + b.uid + '" title="' + (b.off ? 'Включить' : 'Выключить') + ' блок"></button></div>' +
          (b.off ? '' : renderTeeth(b) + (t.params || []).map((pr) => renderParam(b, pr)).join('') + advLink(b)) + '</div>';
        return;
      }
      h += '<div class="card"><div class="ch"><span class="em">' + t.icon + '</span>' + (t.fixed ? '<span class="ti">' + esc(t.title) + '</span>' :
        '<select class="tsel" data-switch="' + b.uid + '">' + TEMPLATES.filter((x) => !x.fixed && !x.switchable && (tplAllowed(x) || x.id === b.tpl)).map((x) => '<option value="' + x.id + '"' + (x.id === b.tpl ? ' selected' : '') + '>' + esc(x.title) + '</option>').join('') + '</select>') +
        (b.src === 'service' ? badge('ok', 'из услуг') : b.src === 'auto' ? badge('ok', b.autoNote || 'подобран автоматически') : b.src === 'fixed' ? '' : badge('warn', 'добавлен вручную')) +
        (t.fixed ? '' : '<button class="del" data-del="' + b.uid + '" title="Удалить блок">×</button>') + '</div>' +
        renderTeeth(b) + (t.params || []).map((pr) => renderParam(b, pr)).join('') + advLink(b) + '</div>';
    });
    h += '</div>';

    // Протокол
    h += '<div class="sec"><h2>Протокол ЕГИСЗ</h2><div class="card">' +
      '<div class="row"><label>Должность</label><div><div class="seg">' + Object.keys(POSITIONS).map((k) =>
        '<button data-pos="' + k + '" class="' + (pi.key === k ? 'on' : '') + '">' + POSITIONS[k].name.replace('Врач-стоматолог-', '') + '</button>').join('') + '</div>' +
        '<div style="margin-top:5px">' + badge(pi.lvl, pi.note) + '</div></div></div>' +
      '<div class="row"><label>Время приёма</label><div>' + (ti ? '<b>' + ti.startTime + '</b> → <b>' + ti.endTime + '</b>' +
        (ti.startDate !== ti.endDate ? ' <span class="hint">(начало ' + ti.startDate + ')</span>' : '') : badge('warn', 'нет данных')) +
        ' &nbsp;<input type="number" id="dur" value="' + S.duration + '" min="5" max="600" style="width:72px"> мин</div></div>' +
      '<div class="row"><label>Состояние</label><div>' + badge('ok', 'Удовлетворительное') + '</div></div>' +
      '<div class="row"><label>Диагноз МКБ</label><div>' + (R.diags.length ? R.diags.map((d, i) => badge(i ? 'warn' : 'ok', d[0] + (i ? ' (только в тексте)' : ' основной'))).join(' ') : badge('bad', 'нет')) + '</div></div>' +
      '<div class="row"><label>Если поле заполнено</label><div class="seg"><button data-mode="replace" class="' + (S.mode === 'replace' ? 'on' : '') + '">Заменить</button>' +
        '<button data-mode="append" class="' + (S.mode === 'append' ? 'on' : '') + '">Дописать</button></div></div>' +
      '</div></div>';

    // Предпросмотр
    const cur = currentValues(ctx);
    h += '<div class="sec"><h2>Предпросмотр</h2><div class="tabs"><button data-tab="diary" class="' + (S.tab === 'diary' ? 'on' : '') + '">Дневник приёма</button>' +
      '<button data-tab="egisz" class="' + (S.tab === 'egisz' ? 'on' : '') + '">Протокол ЕГИСЗ</button></div><div class="card">';
    const fields = S.tab === 'diary' ? Object.keys(DIARY_LABELS).map((k) => [k, DIARY_LABELS[k]]) : EGISZ_FIELDS;
    fields.forEach(([k, label]) => {
      const key = S.tab + ':' + k; const val = (S.tab === 'diary' ? R.diary : R.egisz)[k] || ''; const old = cur[key];
      if (S.tab === 'diary' && k === 'objective' && R.diary.objectiveHtml) h += '<div class="pf"><div class="lb">Объективно — таблица зубной формулы</div><div class="note ftab">' + R.diary.objectiveHtml + '</div></div>';
      if (!val && !old) return;
      h += '<div class="pf"><div class="lb">' + esc(label) + '<span class="sp"></span>' +
        (S.edits[key] != null ? badge('warn', 'правлено') + '<button class="rs" data-reset="' + key + '" title="Вернуть из шаблона">↺</button>' : '') +
        (old ? badge('warn', S.mode === 'replace' ? 'заменит текущее' : 'допишется') : '') + '</div>' +
        '<textarea data-edit="' + key + '">' + esc(val) + '</textarea></div>';
    });
    h += '</div></div>';

    // Проблемы
    if (iss.length) h += '<div class="sec"><h2>Проверка</h2><div class="iss">' + iss.map((i) => '<div class="' + i.lvl + '">' + (i.lvl === 'bad' ? '⛔' : '⚠️') + ' ' + esc(i.text) + '</div>').join('') + '</div></div>';

    if (undoSnap && !diarySaving && !sameUndoDiary(ctx,undoSnap)) undoSnap = null;
    const savingDisabled = diarySaving ? ' disabled' : '';
    h += '</div><div class="ft">' + (undoSnap ? '<div class="ftnote">' +
      (diarySaving ? 'Сохраняю визит…' : undoSnap.saved ? '✓ Визит сохранён' : 'Сохранение визита не подтверждено') +
      '</div><button class="btn sec2" id="undo"' + savingDisabled + '>↶ Отменить вставку</button>' : '') +
      (ctx ? '<button class="btn sec2" id="mkdiary2"' + savingDisabled + ' title="Добавить ещё один дневник приёма в этот визит">＋ Ещё дневник</button>' : '') +
      '<button class="btn pri" id="insert"' + (hasBad ? ' disabled title="Исправьте пункты с ⛔"' : savingDisabled) + '>' +
      (diarySaving ? 'Сохраняю…' : undoSnap ? 'Вставить заново' : 'Вставить в визит') + '</button></div>';

    P.innerHTML = h; bind(P); bindHist(P);
    const fit = (t) => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
    P.querySelectorAll('textarea').forEach((t) => { fit(t); t.addEventListener('input', () => fit(t)); });
    const body = P.querySelector('.body'); if (body) body.scrollTop = prevScroll;
  }

  function currentValues(ctx) {
    const out = {}; if (!ctx) return out;
    Object.keys(DIARY_MAP).forEach((k) => { const it = ctx.j.journalItems.find((x) => x.section && x.section.handle === DIARY_MAP[k]); if (it && htmlToText(it.content)) out['diary:' + k] = 1; });
    if (ctx.d) EGISZ_FIELDS.forEach(([k]) => { if (ctx.d[k] && String(ctx.d[k]).trim()) out['egisz:' + k] = 1; });
    return out;
  }

  function findBlock(id) { const [u, key] = id.slice(1).split('.'); return { b: S.blocks.find((x) => x.uid === +u), key }; }

  function bind(P) {
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    const q = (id) => P.querySelector('#' + id);
    if (q('close')) q('close').onclick = closePanel;
    if (q('mkdiary')) q('mkdiary').onclick = createDiary;
    if (q('mkdiary2')) q('mkdiary2').onclick = createDiary;
    on('[data-jpick]', 'click', (e) => { JPICK = +e.currentTarget.dataset.jpick; undoSnap = null; buildInitialState(); render(); });
    if (q('rescan')) q('rescan').onclick = () => { buildInitialState(); render(); };
    if (q('refresh')) q('refresh').onclick = () => { buildInitialState(); render(); toast('Данные страницы перечитаны'); };
    bindViews(P);
    if (q('manualok')) q('manualok').onclick = () => { S.manualOk = true; CONT_MEM = { visit: visitKey(), ids: [...S.contPick], manual: true }; render(); };
    on('[data-cont]', 'click', (e) => { toggleCont(e.currentTarget.dataset.cont); render(); });
    if (q('insert')) q('insert').onclick = doInsert;
    if (q('undo')) q('undo').onclick = doUndo;
    if (q('dur')) q('dur').onchange = (e) => { S.duration = Math.max(5, +e.target.value || DEFAULT_DURATION); render(); };
    const syncDiaryRx = (key, b) => { if (['rxAbx', 'abx', 'rxPain', 'rinse'].includes(key)) globalThis.SQNSMZ_RECS?.syncFromDiary?.(b.params); };
    on('[data-p]', 'change', (e) => { const { b, key } = findBlock(e.target.dataset.p); const pr = tplById(b.tpl).params.find((x) => x.key === key);
      b.params[key] = pr.type === 'number' ? (+e.target.value || pr.default) : e.target.value; delete b.auto[key]; b.touched[key] = 1; const tp = tplById(b.tpl); if (tp.onParam) tp.onParam(b, key); syncDiaryRx(key, b); render(); });
    on('[data-seg]', 'click', (e) => { const { b, key } = findBlock(e.currentTarget.dataset.seg); b.params[key] = e.currentTarget.dataset.v; delete b.auto[key]; b.touched[key] = 1; const tp = tplById(b.tpl); if (tp.onParam) tp.onParam(b, key); syncDiaryRx(key, b); render(); });
    on('[data-chip]', 'click', (e) => { const { b, key } = findBlock(e.currentTarget.dataset.chip); const v = e.currentTarget.dataset.v; const a = b.params[key] || []; b.touched[key] = 1;
      b.params[key] = a.includes(v) ? a.filter((x) => x !== v) : a.concat(v); delete b.auto[key]; const tp = tplById(b.tpl); if (tp.onParam) tp.onParam(b, key); render(); });
    on('[data-tg]', 'click', (e) => { const { b, key } = findBlock(e.currentTarget.dataset.tg); b.params[key] = !b.params[key]; delete b.auto[key]; b.touched[key] = 1; const tp = tplById(b.tpl); if (tp.onParam) tp.onParam(b, key); syncDiaryRx(key, b); render(); });
    on('[data-ts]', 'click', (e) => { const { b, key } = findBlock(e.currentTarget.dataset.ts); const t = e.currentTarget.dataset.t; const a = (b.params[key] || []).map(String);
      b.params[key] = a.includes(t) ? a.filter((x) => x !== t) : a.concat(t).sort(); delete b.auto[key]; b.touched[key] = 1; const tp = tplById(b.tpl); if (tp.onParam) tp.onParam(b, key); render(); });
    on('[data-tso]', 'click', (e) => { const { b, key } = findBlock(e.currentTarget.dataset.tso); b.tsOpen = b.tsOpen || {}; b.tsOpen[key] = !b.tsOpen[key]; render(); });
    on('[data-pick]', 'click', (e) => { const b = S.blocks.find((x) => x.uid === +e.currentTarget.dataset.pick); b.pickerOpen = !b.pickerOpen; render(); });
    on('[data-tooth]', 'click', (e) => { const b = S.blocks.find((x) => x.uid === +e.currentTarget.dataset.tooth); const t = e.currentTarget.dataset.t;
      b.teeth = b.teeth.includes(t) ? b.teeth.filter((x) => x !== t) : b.teeth.concat(t).sort(); if (tplById(b.tpl).onTeeth) tplById(b.tpl).onTeeth(b); (tplById(b.tpl).params || []).forEach((pr) => { if (pr.type === 'teethSub') b.params[pr.key] = (b.params[pr.key] || []).filter((x) => b.teeth.includes(x)); }); render(); });
    on('[data-pt]', 'change', (e) => {
      const [u, key, t, fk] = e.target.dataset.pt.split('|'); const b = S.blocks.find((x) => x.uid === +u);
      const pr = tplById(b.tpl).params.find((x) => x.key === key); const row = ptRow(b, pr, t);
      row[fk] = e.target.value;
      let after = false;
      pr.fields.forEach((f) => { if (f.type === 'text') { if (f.key === fk) after = true; return; } if (after && row[f.key] && !(f.options(row) || []).some((o) => String(o.v) === String(row[f.key]))) row[f.key] = ''; if (f.key === fk) after = true; });
      b.touched[key] = 1; render();
    });
    on('[data-adv]', 'click', (e) => { const b = S.blocks.find((x) => x.uid === +e.currentTarget.dataset.adv); b.showAdv = !b.showAdv; render(); });
    on('[data-milk]', 'click', () => { S.showMilk = !S.showMilk; render(); });
    on('[data-plainf]', 'click', (e) => { S.plainFormula = e.currentTarget.dataset.plainf === '1'; render(); });
    on('[data-clear]', 'click', (e) => { const b = S.blocks.find((x) => x.uid === +e.currentTarget.dataset.clear); b.teeth = []; if (tplById(b.tpl).onTeeth) tplById(b.tpl).onTeeth(b); render(); });
    on('[data-swb]', 'click', (e) => { const b = S.blocks.find((x) => x.uid === +e.currentTarget.dataset.swb); b.off = !b.off; if (!b.off && b.src === 'fixed') b.src = 'manual';
      const t = tplById(b.tpl); if (t.finalize) t.finalize(b, live(S.blocks), PAGE); render(); });
    on('[data-del]', 'click', (e) => { S.blocks = S.blocks.filter((x) => x.uid !== +e.currentTarget.dataset.del); render(); });
    on('[data-add]', 'click', (e) => { const b = newBlock(e.currentTarget.dataset.add, [], 'manual'); S.blocks.push(b); render();
      const cards = P.querySelectorAll('.card'); const last = [...cards].find((c) => c.querySelector('[data-switch="' + b.uid + '"]')); if (last) last.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    on('[data-switch]', 'change', (e) => { const i = S.blocks.findIndex((x) => x.uid === +e.target.dataset.switch); const old = S.blocks[i];
      const nb = newBlock(e.target.value, old.teeth, 'manual'); S.blocks.splice(i, 1, nb); render(); });
    on('[data-pos]', 'click', (e) => { S.position = e.currentTarget.dataset.pos; S.posTouched = true; render(); });
    on('[data-mode]', 'click', (e) => { S.mode = e.currentTarget.dataset.mode; render(); });
    on('[data-tab]', 'click', (e) => { S.tab = e.currentTarget.dataset.tab; render(); });
    on('[data-edit]', 'input', (e) => { S.edits[e.target.dataset.edit] = e.target.value; });
    on('[data-edit]', 'change', () => render());
    on('[data-reset]', 'click', (e) => { delete S.edits[e.currentTarget.dataset.reset]; render(); });
  }

  /* =====================================================================
   *  7б. СМЕНА ПАЦИЕНТА / ВИЗИТА — проверка раз в 2 с (лёгкая: два элемента страницы, без формулы)
   * ===================================================================== */
  // пациент — из формы визита, иначе из вкладки «Планы лечения»; визит — id формы визита ('new' — ещё не сохранён).
  // Нет формы визита на странице (открыта другая вкладка карточки) — визит не считается сменившимся.
  const ownK = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  // номер пациента берётся из двух мест (форма визита / вкладка планов) — сравниваются только номера из одного места
  function pageKey() {
    let clV = null, clT = null, vis = null, form = null;
    try {
      const vEl = document.querySelector('[ng-controller="VisitFormController"]');
      for (let sc = vEl && scopeOf(vEl); sc; sc = sc.$parent) {
        if (ownK(sc, 'form') && sc.form && Array.isArray(sc.form.visitItems)) {
          form = sc.form; vis = visitIdentity(form) || 'new';
          const c = form.clientInfo; const id = (c && c.id != null ? c.id : null) ?? form.clientInfoID ?? form.clientID ?? null;
          if (id != null && id !== '') clV = String(id);
          break;
        }
      }
      const tEl = document.querySelector('[ng-controller="TreatmentPlanTab"]');
      for (let sc = tEl && scopeOf(tEl); sc; sc = sc.$parent) {
        if (ownK(sc, 'getClientInfo') && typeof sc.getClientInfo === 'function') { const c = sc.getClientInfo(); if (c && c.id != null) clT = String(c.id); break; }
      }
    } catch (e) { /* */ }
    return { clV, clT, vis, form };
  }
  let PK = { clV: null, clT: null, vis: null, form: null };
  let PAGE_QUIET = 0;   // визит сменили из панели — без тоста
  // что сменилось: 'patient' / 'visit' / ''
  function pageChange(n) {
    if ((n.clV && PK.clV && n.clV !== PK.clV) || (n.clT && PK.clT && n.clT !== PK.clT)) return 'patient';
    if (n.vis && PK.vis && n.vis !== PK.vis) {
      // новый визит сохранили — та же форма получила номер: это тот же визит
      if (PK.vis === 'new' && n.form && n.form === PK.form) return '';
      return 'visit';
    }
    if (n.vis === 'new' && PK.vis === 'new' && n.form && PK.form && n.form !== PK.form) return 'visit';
    return '';
  }
  function checkPage() {
    const n = pageKey(), ch = pageChange(n);
    if (ch === 'patient') { PK.clV = null; PK.clT = null; PK.vis = null; PK.form = null; }
    if (n.clV) PK.clV = n.clV;
    if (n.clT) PK.clT = n.clT;
    if (n.vis) { PK.vis = n.vis; PK.form = n.form; }
    if (ch) onPageChange(ch);
    globalThis.SQNSMZ_WORKSPACE?.refresh();
    return ch;
  }
  // всё, что относилось к прошлому визиту / пациенту, — с нуля; открытая панель перечитывается
  function onPageChange(kind) {
    undoSnap = null; JPICK = null; HVIEW = null; HOPEN = null; HEDIT = null;
    if (kind === 'patient') { HQ = ''; HK = ''; VLIST = false; }
    CONT_MEM = { visit: null, ids: null, manual: false };
    [PRIMV(), SVCV(), globalThis.SQNSMZ_PLANEXEC].forEach((m) => { if (m && m.reset) { try { m.reset(kind); } catch (e) { console.warn('[Медзапись] сброс', e); } } });
    S = null; PAGE = null;
    if (isOpen && VIEW !== 'printSettings') {
      try { buildInitialState(); if ((VIEW === 'prim' || VIEW === 'fview') && PRIMV()) PRIMV().reload(SVC_API); render(); } catch (e) { console.warn('[Медзапись] перечитать панель', e); }
      if (kind === 'patient' || Date.now() - PAGE_QUIET > 8000) toast(kind === 'patient' ? 'Другой пациент — панель перечитана' : 'Другой визит — панель перечитана', 'warn');
    }
  }
  // состав планов лечения — догружаем заранее (для медзаписи), без чтения формулы
  function preloadPlans() {
    try {
      const tEl = document.querySelector('[ng-controller="TreatmentPlanTab"]'); if (!tEl) return;
      let sc = scopeOf(tEl); while (sc && !(ownK(sc, 'treatmentPlans') && Array.isArray(sc.treatmentPlans))) sc = sc.$parent;
      if (!sc) return;
      const P = globalThis.SQNSMZ_PREP;
      ensurePlanItems(sc.treatmentPlans.filter((p) => p && p.id && !(P && P.isSys && P.isSys(p))));
    } catch (e) { /* */ }
  }

  /* =====================================================================
   *  8. ЗАПУСК
   * ===================================================================== */
  document.addEventListener('keydown', (e) => {
    if (!root) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = { KeyM: 'toggle', Digit1: 'svc', Digit2: 'diary', Digit3: 'plan', Digit4: 'print', Digit5: 'prim', Digit6: 'prep', Digit7: 'fview', Digit8: 'photo', Digit0: 'sched', KeyD: 'doc', KeyP: 'pat' }[e.code];
      if (k) { e.preventDefault(); if (k === 'toggle') { isOpen ? closePanel() : openPanel(); } else dockAction(k); }
    }
    if (e.key === 'Escape') {
      if (popOpen) togglePop(false);
      else if (dockExpanded) { expandDock(false); root.getElementById('dock').querySelector('.dock-launch').focus(); }
      else if (isOpen) closePanel();
    }
  }, true);
  console.log('%c[Медзапись] скрипт загружен', 'color:#6366f1;font-weight:bold');
  let booted = false, receptionDoctorId = null;
  document.addEventListener('click', (e) => {
    if (popOpen && !e.composedPath().includes(root.getElementById('dpop'))) togglePop(false);
    if (dockExpanded && !e.composedPath().includes(root.getElementById('dock'))) expandDock(false);
  });
  const start = () => {
    try {
      if (!document.body) return;
      if (host && !document.body.contains(host)) { host = null; }   // страницу перерисовали — монтируем заново
      if (!host) { mount(); console.log('[Медзапись] кнопка добавлена'); }
      if (!booted && DOCS()) {
        booted = true;
        DOCS().boot({ toast: (m, l) => toast(m, l), refresh: () => { renderDock(); renderPopIfOpen(); }, lock: lockTab, openPrintSettings, openRecSettings });
        globalThis.SQNSMZ_RECS?.setOnChange?.(() => { if (isOpen && (VIEW === 'print' || VIEW === 'recSettings')) render(); });
      }
      phInit();
      globalThis.SQNSMZ_TICKET?.init(() => openPanel('ticket'), closePanel);
      schedInit();
      const session = DOCS()?.current();
      if (session?.mode === 'doc' && receptionDoctorId !== session.doc.id) {
        if (receptionDoctorId !== null) globalThis.SQNSMZ_RECEPTION?.close();
        receptionDoctorId = session.doc.id;
        if (session.doc.receptionAuto && globalThis.SQNSMZ_RECEPTION && !globalThis.SQNSMZ_RECEPTION.isOpen()) dockAction('reception');
      }
      renderDock();
      checkPage();
      preloadPlans();
      renderAlertPin();
    } catch (e) { console.error('[Медзапись] ошибка запуска', e); }
  };
  // AC4 uses the same SQNS controllers, identifiers and draft checks as the visit panel.
  const workspaceDay=v=>dmyS(vDate(v)).split('.').reverse().join('-');
  const workspaceSelection=ch=>visitIdentity(ch?.selectedVisit) || clinicalId(ch?.selectedVisitID);
  function workspaceScreen(){
    const current=PATV().current(), card=current?.src==='card'||!!current?.isNew;
    const patient=clinicalId(current?.id)||'', ch=chScope(), k=pageKey();
    const editor=document.querySelector('[ng-controller="VisitFormController"]');
    const visible=!!editor?.getClientRects().length;
    const selected=workspaceSelection(ch);
    if(current?.isNew)return {section:'new_patient',patient:'',visit:'',card};
    if(!patient || [k.clV,k.clT,ownerId(ch?.caseHistory),ownerId(ch?.selectedVisit)].some(x=>x && x!==patient)
        || visible && (!k.form || ch && k.vis!=='new' && selected!==k.vis)){
      return {section:patient || visible || clinicalTabLink('#caseHistory')?'loading':'none',patient:'',visit:'',card};
    }
    const visit=visible && clinicalId(k.vis) || '';
    const section=visit?'visit':visible && k.vis==='new'?'new_visit':'patient';
    return {section,patient,visit,card,date:visit?workspaceDay(vDate(k.form)?k.form:ch?.selectedVisit):''};
  }
  function selectHistoryVisit(ch,v){
    PAGE_QUIET=Date.now();
    apply(ch,()=>ch.clickSelectVisit(v));
  }
  if(globalThis.SQNSMZ_createWorkspace && PATV()){
    globalThis.SQNSMZ_WORKSPACE=globalThis.SQNSMZ_createWorkspace({
      patients:PATV(),screen:workspaceScreen,
      busy:()=>diarySaving || VBUSY || !!clinicalCard?.manual || !!chScope()?.saving,
      dirty:()=>!!(HEDIT || S && (Object.keys(S.edits||{}).length || S.blocks.some(b=>Object.keys(b.touched||{}).length))
        || clinicalNavigationBlocked({ch:chScope()}) || PATV().earlyDirty()
        || [...document.querySelectorAll('form.ng-dirty,[ng-form].ng-dirty')].some(form=>form.getClientRects().length)),
      editor:e=>!!e.target.closest?.('form,[ng-form],[ng-controller="VisitFormController"],#sqns-medzapis'),
      history(){
        const a=clinicalTabLink('#caseHistory');
        if(a && !a.parentElement?.classList.contains('ui-state-active'))a.click();
      },
      historyReady(patient){
        const ch=chScope();
        if(ch && !ch.$$destroyed && Array.isArray(ch.caseHistory?.visits)
            && (ch.caseHistory.visits.length || ch.pageEnd===true)
            && (!ownerId(ch.caseHistory) || ownerId(ch.caseHistory)===patient))return ch;
      },
      visitLabel(v){
        const doc=vDoc(v);
        return {doctor:doc?.name||v.employee?.initialsName||'',color:doc?.color||'',
          service:cut(vSummary(v)||'Без услуг',140),kind:vKind(v),
          start:v.startTime||'',today:sameDay(vDate(v),new Date())};
      },
      rows:ch=>visitsAll(ch).map(raw=>({raw,id:visitIdentity(raw),owner:ownerId(raw),date:workspaceDay(raw)})),
      selected:workspaceSelection,more:ch=>apply(ch,()=>ch.clickLoadMore()),select:selectHistoryVisit
    });
  }
  start();
  setInterval(start, 2000);
})();
