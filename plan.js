/* SQNS · Помощник медзаписи — ВКЛАДКА «ПЛАН»: план лечения из тех же сценариев, что во вкладке «Услуги».
 * План → этапы → блоки (сценарии). Этап сохраняется в план SQNS сразу (строки + этап + сохранение плана).
 * Один этап — строки плана без этапа; появился второй — первый переносится в «Этап 1».
 * Формула плана — цепочка: блок видит формулу пациента + изменения всех блоков до него (в SQNS не пишется).
 * Рецепт плана (сценарии, параметры, названия, «примерно через», отпечаток строк) — в комментарии плана SQNS
 * (поля нет в интерфейсе, в печать не попадает). Отпечаток не совпал — этап «изменён вручную», только просмотр.
 * Движок блоков — svc-engine.js (SQNSMZ_SVCVIEW.plan). Панель — engine.js (вызывает render/bind отсюда).
 */
(function () {
  'use strict';
  const V = globalThis.SQNSMZ_SVCVIEW;
  if (!V || !V.plan) { console.error('[Медзапись] svc-engine.js не загружен — вкладка «План» недоступна'); return; }
  const E = V.plan;
  const C = () => globalThis.SQNSMZ_CONFIG || {};

  const MARK = '[sqnsmz-plan:v1]';
  const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  const up = (sc, fn) => { let p = sc; while (p) { if (own(p, fn) && typeof p[fn] === 'function') return p; p = p.$parent; } return null; };
  const scopeOf = (el) => { try { return window.angular.element(el).scope(); } catch (e) { return null; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const applyRoot = (s) => { const r = s && (s.$root || s); if (r && !r.$$phase) r.$apply(); };
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const badge = (lvl, t) => '<span class="badge ' + lvl + '"><span class="dot"></span>' + esc(t) + '</span>';
  const rub = (n) => (Math.round(n * 100) / 100).toLocaleString('ru-RU') + ' ₽';
  let FMT = (t) => String(t);

  /* ---------------- план SQNS на странице ---------------- */
  function findScope(ctrl, fn) {
    const el = document.querySelector('[ng-controller="' + ctrl + '"]');
    let s = el && up(scopeOf(el), fn);
    if (s) return s;
    for (const e of document.querySelectorAll('[ng-controller]')) { s = up(scopeOf(e), fn); if (s) return s; }
    return null;
  }
  const tabScope = () => findScope('TreatmentPlanTab', 'addNewTreatmentPlan');
  const formScope = () => findScope('TreatmentPlanForm', 'addTreatmentPlanStage');
  const getF = (fs) => (fs.getForm ? fs.getForm() : fs.form) || null;
  const sqStages = (f) => (f.treatmentPlanStages || []).slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const visiblePlans = (tab) => ((tab && tab.treatmentPlans) || []).filter((p) => p.visible !== false && p.visible !== 0);
  const clientOf = (tab) => { try { const c = tab.getClientInfo && tab.getClientInfo(); return c && c.id ? c.id : null; } catch (e) { return null; } };
  async function showPlanTab() {
    const a = document.querySelector('a[href="#treatmentPlan"]');
    if (!a || !a.parentElement || a.parentElement.classList.contains('ui-state-active')) return;
    a.click();
    for (let i = 0; i < 12 && !a.parentElement.classList.contains('ui-state-active'); i++) await sleep(50);
    await sleep(100);
  }
  async function waitForm(pred, ms) {
    for (let i = 0; i < (ms || 8000) / 100; i++) {
      const fs = formScope(), f = fs && getF(fs);
      if (f && pred(f)) return fs;
      await sleep(100);
    }
    return null;
  }
  // состав плана SQNS догружает после выбора: ждём, пока число строк перестанет меняться
  async function settle(fs) {
    let n = -1;
    for (let i = 0; i < 20; i++) {
      await sleep(150);
      const f = getF(formScope() || fs), k = ((f && f.treatmentPlanItems) || []).length + ':' + ((f && f.treatmentPlanStages) || []).length;
      if (k === n && i >= 1) break;
      n = k;
    }
    return formScope() || fs;
  }
  // сохранение плана: колбэк SQNS или (запасной путь) у плана, этапов и строк появились номера из базы
  function savePlan(fs) {
    globalThis.SQNSMZ_PLAN_CLINICAL?.observe(fs);
    return new Promise((res, rej) => {
      let done = false; const t0 = Date.now();
      const ok = () => { if (done) return; done = true; clearInterval(iv); clearTimeout(to); setTimeout(res, 400); };
      const to = setTimeout(() => { if (!done) { done = true; clearInterval(iv); rej(new Error('SQNS не подтвердил сохранение плана — проверьте план и нажмите «Сохранить» в SQNS')); } }, 25000);
      const num = (x) => typeof x === 'number' || /^\d+$/.test(String(x));
      const iv = setInterval(() => {
        if (Date.now() - t0 < 1200) return;
        const s = formScope(), f = s && getF(s);
        if (f && num(f.id) && (f.treatmentPlanStages || []).every((x) => num(x.id)) && (f.treatmentPlanItems || []).every((x) => num(x.id))) ok();
      }, 300);
      try { fs.save(undefined, ok); applyRoot(fs); } catch (e) { done = true; clearInterval(iv); clearTimeout(to); rej(e); }
    });
  }
  async function addPlanItem(fs, stageID, line, rec) {
    const f0 = getF(fs), before = new Set(f0.treatmentPlanItems || []);
    let NEW = null;
    fs.addTreatmentPlanItem('service', (it) => { NEW = it; }, stageID);
    applyRoot(fs);
    for (let i = 0; i < 25 && !NEW; i++) { NEW = (getF(fs).treatmentPlanItems || []).find((x) => !before.has(x)) || null; if (!NEW) await sleep(200); }
    if (!NEW) throw new Error('SQNS не создал строку плана');
    let row = null;
    for (let i = 0; i < 20 && !row; i++) {
      row = [...document.querySelectorAll('[ng-controller="ServiceTreatmentPlanItemController"]')].find((e) => { const s = scopeOf(e); return s && s.item === NEW; });
      if (!row) await sleep(150);
    }
    if (!row) throw new Error('Строка плана не появилась на странице');
    const rs = scopeOf(row);
    rs.serviceChanged(rec); applyRoot(rs);
    if (line.teeth && line.teeth.length) { const ts = up(rs, 'setTeeth'); if (ts) ts.setTeeth(line.teeth.map(String).sort()); }
    if (line.qty !== 1) {
      NEW.qty = line.qty;
      if (typeof rs.onQtyChange === 'function') rs.onQtyChange();
      const qc = up(rs, 'itemQtyChanged'); if (qc) qc.itemQtyChanged();
      if (typeof NEW.sync === 'function') NEW.sync();
    }
    if ((NEW.stageID || null) !== (stageID || null)) NEW.stageID = stageID;
    applyRoot(rs);
    return NEW;
  }

  /* ---------------- рецепт плана в комментарии ---------------- */
  // план подготовки (prep.js) — отдельной строкой в том же комментарии; рецепт плана его не трогает
  const PREPM = '[sqnsmz-prep:v1]';
  function cutPrep(c) { c = String(c || ''); const i = c.indexOf(PREPM); if (i < 0) return { c, prep: '' }; let j = c.indexOf('\n', i); if (j < 0) j = c.length; return { c: (c.slice(0, i) + c.slice(j)).replace(/\s+$/, ''), prep: c.slice(i, j) }; }
  function splitComment(c) {
    c = cutPrep(c).c; const i = c.indexOf(MARK);
    if (i < 0) return { user: c, recipe: null };
    let r = null; try { r = JSON.parse(c.slice(i + MARK.length)); } catch (e) { r = null; }
    return { user: c.slice(0, i).replace(/\s+$/, ''), recipe: r };
  }
  const joinComment = (user, recipe) => (user ? user + '\n\n' : '') + MARK + JSON.stringify(recipe);
  const fpOne = (sid, teeth, qty) => (+sid) + ':' + (teeth || []).map(String).sort().join('.') + ':' + (+qty || 0);
  const fpLines = (L) => L.map((l) => fpOne(l.id, l.teeth, l.qty)).sort().join('|');
  const isSvc = (it) => (it.type ? it.type === 'service' : !!it.serviceID);
  const fpItems = (items) => items.filter(isSvc).map((i) => fpOne(i.serviceID, i.teeth, i.qty)).sort().join('|');
  // в план SQNS зубные услуги пишутся строкой на зуб (SQNS считает «оказано» только количеством, без зубов —
  // так видно, какой зуб уже сделан). Делится строка, у которой кол-во делится на число зубов поровну;
  // услуги на область (синус-лифт с зубами области ×1) остаются одной строкой.
  // синус-лифтинг (222, 223) и костная пластика / НКР (224, 225) — одна операция на область: зубы только обозначают область
  const AREA_SVC = [222, 223, 224, 225];
  function perTooth(L) {
    const out = [];
    (L || []).forEach((l) => {
      const t = (l.teeth || []).map(String), q = +l.qty || 0;
      if (t.length > 1 && !AREA_SVC.includes(+l.id) && q > 0 && q % t.length === 0) { const k = q / t.length; t.slice().sort().forEach((x) => out.push(Object.assign({}, l, { teeth: [x], qty: k }))); }
      else out.push(l);
    });
    return out;
  }
  // сколько строк этапа уже оказано (по данным SQNS)
  function provOf(items) {
    const L = (items || []).filter(isSvc), done = L.filter((i) => +i.providedQty > 0 && +i.providedQty >= +i.qty).length;
    return { n: L.length, done, any: L.some((i) => +i.providedQty > 0) };
  }

  /* ---------------- состояние вкладки ---------------- */
  // PS.stages[]: { name, nameTouched, after, blocks: [состояние svc-engine], saved, open, sq (id этапа SQNS), flat (строки без этапа),
  //               ro (только просмотр: items), loose (строки вне этапов), changed (изменён вручную), fp, snap }
  let PS = null, ACT = null;   // ACT — редактируемый блок { si, bi }
  let SET = null;              // какое состояние мы отдали движку в последний раз: { st, si, bi }
  function give(si, bi, st) { E.setState(st); SET = { st, si, bi }; }
  const blank = () => ({ peek: null, view: 'list', client: null, planId: null, newKey: null, title: '', titleTouched: false, userComment: '', applied: false, stages: [], base: null, busy: false, error: '', confirm: null, discount: 0, discMixed: false, discIn: null, sqTot: null, fixed: false, fixedTouched: false });
  const VERB = { caries: 'лечение кариеса', hygiene: 'профессиональная гигиена', pulpitis: 'лечение пульпита', periodontitis: 'лечение периодонтита', recalc: 'смена кальция',
    obturation: 'пломбирование каналов', extraction: 'удаление', implant: 'установка имплантатов', fdm: 'установка формирователей десны', sinus: 'синус-лифтинг', nkr: 'костная пластика', ortho: 'протезирование' };
  const CATN = { ther: 'Терапевтическая подготовка', surg: 'Хирургическая подготовка', ortho: 'Ортопедический этап' };
  const AFTER = ['2 нед.', '1 мес.', '2–3 мес.', '3–4 мес.', '4–6 мес.', '6–9 мес.'];
  const chain = () => PS.stages.filter((s) => !s.loose);   // этапы, которые соответствуют этапам SQNS по порядку

  // формула перед блоком (si, bi): формула пациента + изменения всех блоков раньше.
  // Нужна только редактируемому блоку; запоминается, пока изменения блоков выше те же (копировать формулу дорого).
  let FMEMO = { key: null, j: null };
  function formulaAt(si, bi) {
    if (!PS.base) return null;
    const ops = [];
    PS.stages.forEach((s, i) => { if (i > si) return; (s.ro ? s.fblocks || [] : s.blocks).forEach((st, k) => { if (i === si && k >= bi) return; if (st.scn) ops.push(E.withState(st, () => E.formulaOps())); }); });
    const key = JSON.stringify(ops, (k, v) => (v instanceof RegExp ? String(v) : v));
    if (FMEMO.key === key && FMEMO.base === PS.base) return FMEMO.j;
    const j = clone(PS.base);
    ops.forEach((o) => E.applyToJson(j, o));
    FMEMO = { key, base: PS.base, j };
    return j;
  }
  // расчёт этапа: корзины блоков (строки, сумма, проблемы); onPrice — перерисовать, когда придут цены
  function calcStage(si, onPrice) {
    const s = PS.stages[si], items = [], carts = [];
    s.blocks.forEach((st, bi) => {
      if (!st.scn) { carts.push(null); return; }
      E.setCtx({ formula: null, stageItems: items.slice() });   // строкам и сумме формула не нужна
      const c = E.withState(st, () => E.cartOf(onPrice));
      c.lines.forEach((l) => items.push({ name: (E.SVC[l.id] || {}).code || '', serviceID: l.id, teeth: l.teeth || [] }));
      carts.push(c);
    });
    const lines = carts.filter(Boolean).reduce((a, c) => a.concat(c.lines), []);
    return { carts, lines, total: carts.filter(Boolean).reduce((a, c) => a + c.total, 0), missing: carts.some((c) => c && c.missing), bad: !lines.length || carts.some((c) => c && c.bad) };
  }
  const blockTeeth = (st, c) => (st.teeth && st.teeth.length ? st.teeth.slice() : [...new Set(((c && c.lines) || []).reduce((a, l) => a.concat((l.teeth || []).map(String)), []))]).sort();
  function blockPhrase(st, c) {
    const sc = E.scnById(st.scn); if (!sc) return '';
    const t = blockTeeth(st, c);
    return (VERB[st.scn] || sc.title.toLowerCase()) + (t.length ? ' ' + t.map(FMT).join(', ') : '');
  }
  function autoStageName(s, calc) {
    if (s.ro) return s.name || '';
    const cats = [...new Set(s.blocks.map((st) => (E.scnById(st.scn) || {}).cat).filter(Boolean))];
    const ph = s.blocks.map((st, i) => blockPhrase(st, calc && calc.carts[i])).filter(Boolean);
    if (!ph.length) return '';
    const pre = cats.length === 1 ? CATN[cats[0]] || 'Этап' : cats.includes('ortho') ? 'Комплексный этап' : 'Хирургическая и терапевтическая подготовка';
    return (pre + ' — ' + ph.join('; ')).slice(0, 250);
  }
  const stageName = (s, calc) => (s.nameTouched && s.name ? s.name : autoStageName(s, calc) || 'Этап');
  function autoTitle(calcs) {
    const parts = chain().map((s) => { const i = PS.stages.indexOf(s); if (s.ro) return s.name; return s.blocks.map((st, k) => blockPhrase(st, calcs[i] && calcs[i].carts[k])).filter(Boolean).join(', '); }).filter(Boolean);
    const t = parts.join(' → ');
    return t ? (t[0].toUpperCase() + t.slice(1)).slice(0, 120) : 'План лечения';
  }
  const planTitle = (calcs) => (PS.titleTouched && PS.title ? PS.title : autoTitle(calcs));
  function recipe(calcs) {
    return { v: 1, stages: chain().map((s) => {
      const i = PS.stages.indexOf(s);
      if (s.ro) return s.keep ? Object.assign({}, s.keep, { after: s.after || s.keep.after || '' }) : { ro: true, name: s.name, after: s.after || '' };
      return { name: s.nameTouched ? s.name : '', nameTouched: !!s.nameTouched, after: s.after || '', fp: s.fp || fpLines(perTooth(calcs[i].lines)), blocks: s.blocks.filter((st) => st.scn).map(E.stateJSON) };
    }) };
  }

  /* ---------------- запись в SQNS ---------------- */
  async function ensurePlan() {
    await showPlanTab();
    const tab = tabScope(); if (!tab) throw new Error('Вкладка «Планы лечения» не найдена — откройте карточку пациента');
    let fs = formScope();
    if (PS.planId) {
      if (fs && getF(fs) && getF(fs).id === PS.planId) return fs;
      const p = visiblePlans(tab).find((x) => x.id === PS.planId); if (!p) throw new Error('План не найден в списке планов пациента');
      tab.selectTreatmentPlan(p.__id__); applyRoot(tab);
      fs = await waitForm((f) => f.id === PS.planId); if (!fs) throw new Error('План не открылся');
      return settle(fs);
    }
    const prev = PS.newKey && visiblePlans(tab).find((x) => x.__id__ === PS.newKey && !x.id);   // новый план от прошлой неудачной попытки
    if (prev) { tab.selectTreatmentPlan(prev.__id__); applyRoot(tab); fs = await waitForm((f) => !f.id); if (fs) return fs; }
    tab.addNewTreatmentPlan(); applyRoot(tab);
    PS.newKey = (tab.selectedTreatmentPlan || {}).__id__ || null;
    fs = await waitForm((f) => !f.id); if (!fs) throw new Error('SQNS не создал новый план');
    return fs;
  }
  const findSq = (f, id) => (f.treatmentPlanStages || []).find((x) => x.id === id) || null;
  // записать названия этапов, рецепт, заголовок и сохранить; потом сопоставить этапы SQNS по порядку
  async function commit(fs, calcs) {
    let f = getF(fs);
    chain().forEach((s, k) => { const i = PS.stages.indexOf(s); const st = s.sq ? findSq(f, s.sq) : null; if (st && !s.ro) st.name = stageName(s, calcs[i]); });
    f.title = planTitle(calcs);
    const prep = cutPrep(f.comment).prep;   // подготовку, записанную в этот план, сохраняем как есть
    f.comment = joinComment(PS.userComment, recipe(calcs)) + (prep ? '\n' + prep : '');
    if (PS.finishing) f.applied = !!PS.applied;
    if (PS.fixedTouched) f.fixedPriceItems = !!PS.fixed;   // «Зафиксировать стоимость» — как переключатель плана в SQNS
    fs.$emit('formSetChanged', true); applyRoot(fs);
    await savePlan(fs);
    fs = formScope() || fs; f = getF(fs);
    PS.planId = f.id || ((tabScope() || {}).selectedTreatmentPlan || {}).id || PS.planId;
    PS.sqTot = totOf(f);
    const sq = sqStages(f), ch = chain();
    if (sq.length) ch.forEach((s, k) => { if (sq[k]) { s.sq = sq[k].id; s.flat = false; } });
    return fs;
  }
  /* ---------------- скидка плана (как поле «Итого»/«%» в SQNS) ---------------- */
  // SQNS: процент скидки у каждой строки; поле плана «%» ставит один процент всем строкам (formTotalDiscountChanged),
  // поле «Итого» считает процент = round(100·(1 − итого / сумма без скидки), 2) и делает то же. Здесь — те же шаги.
  const r2 = (n) => Math.round((+n || 0) * 100) / 100;
  function discOf(f) {
    const ds = [...new Set((f.treatmentPlanItems || []).filter(isSvc).map((it) => r2(it.discount)))];
    return ds.length <= 1 ? { discount: ds[0] || 0, discMixed: false } : { discount: null, discMixed: true };
  }
  function totOf(f) {
    try { return { full: r2(f.getTotalSum ? f.getTotalSum() : 0), sum: r2(f.getTotalPrice ? f.getTotalPrice() : f.totalPrice) }; } catch (e) { return null; }
  }
  function setDisc(fs, pct) {
    const f = getF(fs); f.totalDiscount = pct;
    const s2 = up(fs, 'formTotalDiscountChanged');
    if (s2) s2.formTotalDiscountChanged();
    else (f.treatmentPlanItems || []).forEach((u) => { u.discount = pct; if (typeof u.sync === 'function') u.sync('discount'); });
    applyRoot(fs);
  }
  const parseNum = (v) => { const x = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(x) ? x : null; };
  function applyDiscount(API) {
    const D = PS.discIn || {}, v = parseNum(D.v);
    if (v == null || v < 0) { API.toast('Введите процент или итоговую сумму', 'warn'); return; }
    if (D.mode !== 'sum' && v > 100) { API.toast('Скидка не может быть больше 100 %', 'warn'); return; }
    if (!PS.planId) {
      if (D.mode === 'sum') { API.toast('Итоговую сумму можно задать после сохранения первого этапа; сейчас — процент', 'warn'); return; }
      PS.discount = r2(v); PS.discMixed = false; PS.discIn = null; API.toast('Скидка ' + PS.discount + ' % применится при сохранении этапа', 'ok'); API.rerender(); return;
    }
    return run(API, async () => {
      const fs = await ensurePlan(), f = getF(fs);
      let pct = v;
      if (D.mode === 'sum') { const full = f.getTotalSum ? f.getTotalSum() : 0; if (!full) throw new Error('В плане нет услуг'); if (v > full) throw new Error('Итого больше суммы без скидки'); pct = r2(100 * (1 - v / full)); }
      setDisc(fs, r2(pct)); PS.discount = r2(pct); PS.discMixed = false; PS.discIn = null;
      await commit(fs, PS.stages.map((x, i) => (x.ro ? null : calcStage(i))));
    }, 'Скидка применена в плане SQNS');
  }
  const stageItemsOf = (f, s) => (f.treatmentPlanItems || []).filter((it) => (s.flat ? it.stageID == null : s.sq != null && it.stageID === s.sq));
  // строка плана уже оказана (целиком или частично) — её не трогаем
  const usedItem = (it) => +it.providedQty > 0 || ((it.visitInfo || []).length > 0);
  // keep: при правке этапа оказанные строки остаются, убираются только невыполненные (возвращает оставленные)
  function dropItems(fs, s, keep) {
    const f = getF(fs), old = stageItemsOf(f, s);
    if (!keep && old.some(usedItem)) throw new Error('По этому этапу уже оказаны услуги — удалить его можно только в SQNS');
    const kept = old.filter(usedItem);
    old.filter((it) => !usedItem(it)).forEach((it) => fs.removeTreatmentPlanItemRow(it)); applyRoot(fs);
    return kept;
  }
  // новые строки этапа за вычетом оставленных оказанных (та же услуга, те же зубы)
  function minusKept(L, kept) {
    const need = L.map((l) => Object.assign({}, l));
    kept.forEach((k) => {
      const kt = (k.teeth || []).map(String).sort().join(); let q = +k.qty || 0;
      need.forEach((l) => { if (q <= 0 || +l.id !== +k.serviceID || (l.teeth || []).map(String).sort().join() !== kt) return; const d = Math.min(q, l.qty); l.qty -= d; q -= d; });
    });
    return need.filter((l) => l.qty > 0);
  }
  async function run(API, fn, okMsg) {
    if (PS.busy || PS.verifying) return;
    PS.busy = true; PS.error = ''; API.rerender();
    try { await fn(); if (okMsg) API.toast(okMsg, 'ok'); }
    catch (e) { PS.error = String((e && e.message) || e); API.toast('Ошибка: ' + PS.error, 'bad'); }
    PS.busy = false; PS.finishing = false; API.rerender();
  }
  function saveStage(API, si) {
    const s = PS.stages[si];
    s.blocks = s.blocks.filter((st) => st.scn);
    return run(API, async () => {
      const calc0 = calcStage(si);
      if (calc0.bad) throw new Error('В этапе есть незаполненные поля');
      for (const l of calc0.lines) { if (!(await E.loadCard(l.id))) throw new Error('Не нашёл в SQNS услугу ' + ((E.SVC[l.id] || {}).code || l.id)); }
      let fs = await ensurePlan();
      const added = [], made = [], wasSaved = s.saved, sq0 = s.sq, flat0 = s.flat;
      let touched = false;
      try {
        let kept = [];
        if (s.saved) { kept = dropItems(fs, s, true); touched = true; }
        const list = chain().filter((x) => x.saved || x === s);
        let stageID = null;
        if (list.length >= 2) {
          const f = getF(fs);
          if (!sqStages(f).length) {   // план был из одного этапа без этапов SQNS — первый уходит в «Этап 1»
            const first = list.find((x) => x.flat) || list[0];
            const s1 = fs.addTreatmentPlanStage(null); s1.name = 'Этап 1'; touched = true;
            (f.treatmentPlanItems || []).filter((it) => it.stageID == null).forEach((it, k) => fs.moveItemToStage(it, s1, k));
            first.sq = s1.id; first.flat = false; applyRoot(fs);
          }
          if (!s.sq) { const r = fs.addTreatmentPlanStage(null); r.name = 'Этап'; s.sq = r.id; made.push(r); applyRoot(fs); }
          stageID = s.sq;
        } else { s.flat = true; s.sq = null; }
        const L = minusKept(perTooth(calc0.lines), kept);   // зубные услуги — строкой на зуб; оказанные строки уже есть
        for (const l of L) added.push(await addPlanItem(fs, stageID, l, await E.loadCard(l.id)));
        if (PS.discount) setDisc(fs, PS.discount);   // новые строки — с той же скидкой, что у плана
        s.fp = kept.length ? fpItems(stageItemsOf(getF(fs), s)) : fpLines(L); s.saved = true;
        const calcs = PS.stages.map((x, i) => (x.ro ? null : calcStage(i)));
        await commit(fs, calcs);
      } catch (e) {
        // откат того, что успели добавить в форму плана (в базу не ушло)
        try { added.forEach((it) => fs.removeTreatmentPlanItemRow(it)); made.forEach((r) => fs.removeTreatmentPlanStage(r)); applyRoot(fs); } catch (e2) { /* */ }
        s.saved = wasSaved; s.sq = made.length ? sq0 : s.sq; s.flat = flat0;
        throw new Error(String((e && e.message) || e) + (touched ? '. Несохранённые изменения плана в SQNS сбросятся, если обновить страницу (F5)' : ''));
      }
      s.open = false; s.snap = null; ACT = null;
    }, 'Этап сохранён в плане SQNS');
  }
  function deleteStage(API, si) {
    const s = PS.stages[si];
    if (!s.saved) { PS.stages.splice(si, 1); if (ACT && ACT.si === si) ACT = null; API.rerender(); return; }
    return run(API, async () => {
      const fs = await ensurePlan();
      dropItems(fs, s);
      if (s.sq) { const st = findSq(getF(fs), s.sq); if (st) fs.removeTreatmentPlanStage(st); }
      applyRoot(fs);
      PS.stages.splice(si, 1); ACT = null;
      await commit(fs, PS.stages.map((x, i) => (x.ro ? null : calcStage(i))));
    }, 'Этап удалён');
  }
  function moveStage(API, si, d) {
    const ch = chain(), k = ch.indexOf(PS.stages[si]), a = ch[k], b = ch[k + d];
    if (!a || !b || !a.sq || !b.sq) return;
    return run(API, async () => {
      const fs = await ensurePlan(), f = getF(fs), A = findSq(f, a.sq), B = findSq(f, b.sq);
      if (!A || !B) throw new Error('Этапы плана в SQNS не совпадают с этапами здесь — откройте план заново');
      const t = A.sortOrder; A.sortOrder = B.sortOrder; B.sortOrder = t;
      const ia = PS.stages.indexOf(a), ib = PS.stages.indexOf(b); PS.stages[ia] = b; PS.stages[ib] = a;
      if (typeof fs.updateTreatmentPlan === 'function') fs.updateTreatmentPlan();
      await commit(fs, PS.stages.map((x, i) => (x.ro ? null : calcStage(i))));
    }, 'Порядок этапов изменён');
  }
  // план подготовки (prep.js): позиции по этапам подготовки, которых ещё нет в подготовке этого плана.
  // Только для активного плана; кнопка в подвале (рядом с «Сделать план активным»).
  function prepNew(calcs) {
    const PR = globalThis.SQNSMZ_PREP, D2 = globalThis.SQNSMZ_DOCTORS;
    PS.prepHas = false;
    if (!PR || !PS.planId || !PS.applied || PS.verifying || (D2 && !D2.allowed('prep'))) return [];
    const p = visiblePlans(tabScope()).find((x) => x.id === PS.planId);
    PS.prepHas = !!(p && PR.prepOf(p));
    const lines = [];
    PS.stages.forEach((s, i) => { if (s.ro) (s.items || []).forEach((x) => lines.push({ id: x.sid, teeth: x.teeth, si: i })); else if (calcs[i]) calcs[i].lines.forEach((l) => lines.push({ id: l.id, teeth: l.teeth || [], si: i })); });
    const L = PR.newFromLines(p, lines);
    L.forEach((x) => { x.text = (PR.KINDS[x.k].b || PR.KINDS[x.k].t) + (x.t ? ' ' + FMT(x.t) : ''); });
    return L;
  }
  function finish(API) {
    if (!PS.planId) { PS = null; API.rerender(); return; }
    PS.finishing = true;
    const calcs0 = PS.stages.map((x, i) => (x.ro ? null : calcStage(i)));
    void calcs0;
    return run(API, async () => {
      const fs = await ensurePlan();
      await commit(fs, PS.stages.map((x, i) => (x.ro ? null : calcStage(i))));
      const keep = PS.client; PS = blank(); PS.client = keep;
    }, 'План сохранён');
  }
  // кнопка «Создать / Дополнить план подготовки»: сначала план сохраняется (название, этапы, «активный» —
  // как «✓ Завершить»), затем открывается «Подготовка» с черновиком по этапам; подготовка пишется в этот же план.
  // Если новых позиций нет — просто открыть подготовку плана.
  function toPrep(API) {
    if (!PS.planId || !API.openPrep) return;
    PS.finishing = true;
    const PN = prepNew(PS.stages.map((x, i) => (x.ro ? null : calcStage(i)))), pid = PS.planId;
    let ok = false;
    return Promise.resolve(run(API, async () => {
      const fs = await ensurePlan();
      await commit(fs, PS.stages.map((x, i) => (x.ro ? null : calcStage(i))));
      ok = true;
    })).then(() => {
      if (!ok) return;
      const keep = PS.client; PS = blank(); PS.client = keep;
      const p = visiblePlans(tabScope()).find((x) => x.id === pid);
      if (p && PN.length) { PN.forEach((x) => { delete x.text; }); globalThis.SQNSMZ_PREP.openDraft(p, PN, API); }
      API.openPrep();
    });
  }

  /* ---------------- открыть существующий план ---------------- */
  // этапы плана по данным SQNS + рецепт: совпал отпечаток — этап с блоками, иначе «только просмотр»
  function stagesFromSqns(f, R) {
    const items = f.treatmentPlanItems || [], sq = sqStages(f), rs = (R && Array.isArray(R.stages)) ? R.stages : [];
    let groups = sq.map((x) => ({ sq: x.id, name: x.name, items: items.filter((it) => it.stageID === x.id) }));
    const loose = items.filter((it) => it.stageID == null || !sq.some((x) => x.id === it.stageID));
    if (!sq.length) groups = items.length || rs.length ? [{ flat: true, name: f.title, items }] : [];
    else if (loose.length) groups.push({ loose: true, name: 'Без этапа', items: loose });
    return groups.map((g, k) => {
      const r = g.loose ? null : rs[k];
      const base = { saved: true, sq: g.sq || null, flat: !!g.flat, loose: !!g.loose, after: (r && r.after) || '', prov: provOf(g.items) };
      const fp = fpItems(g.items);
      if (r && !r.ro && Array.isArray(r.blocks) && r.fp === fp) {
        return Object.assign(base, { name: r.nameTouched ? g.flat ? r.name : g.name : '', nameTouched: !!r.nameTouched, fp: r.fp, blocks: r.blocks.map((o) => E.stateFrom(o)) });
      }
      // изменён при выполнении (услугу заменили на сделанную): показываем строки SQNS с жёлтой отметкой,
      // рецепт этапа (блоки — для формулы «после лечения») сохраняется как есть
      const exec = !!(r && !r.ro && Array.isArray(r.blocks) && r.fpx && r.fpx === fp);
      const chg = (exec && r.chg) || [];
      return Object.assign(base, { ro: true, exec, keep: exec ? r : null, fblocks: exec ? r.blocks.map((o) => E.stateFrom(o)) : [], chg, changed: !exec && !!(r && !r.ro), name: g.flat ? (r && r.name) || 'Этап' : g.name, nameTouched: true, blocks: [],
        items: g.items.filter(isSvc).map((it) => ({ sid: +it.serviceID, name: it.name, teeth: it.teeth || [], qty: +it.qty || 0, sum: it.price != null ? r2((+it.qty || 0) * (+it.price || 0)) : +it.sum || 0, provided: +it.providedQty > 0,
          chg: chg.find((c) => c.id != null && String(c.id) === String(it.id)) || null })) });   // без скидки — как у этапов из шаблонов; скидка — отдельной строкой
    });
  }
  // открыть план в SQNS (если он ещё не открыт там) и дождаться состава
  async function loadSqnsPlan(p) {
    await showPlanTab();
    const tab = tabScope(); if (!tab) throw new Error('Вкладка «Планы лечения» не найдена');
    let fs = formScope();
    if (!(fs && getF(fs) && getF(fs).id === p.id)) {
      tab.selectTreatmentPlan(p.__id__); applyRoot(tab);
      fs = await waitForm((f) => f.id === p.id); if (!fs) throw new Error('План не открылся');
    }
    const f = getF(await settle(fs));
    await freshProv(f);
    return f;
  }
  // «оказано» в форме плана: SQNS считает его при сохранении визита, а уже открытая форма плана остаётся со старыми
  // цифрами (визит удалили — галочки в форме остались; оказали заново — не появились). Берём providedQty и visitInfo
  // с сервера и подставляем в строки формы (другие поля не трогаем, форма не становится «изменённой»).
  function widNow() {
    try { const e = (performance.getEntriesByType('resource') || []).map((x) => x.name).reverse().find((n) => /\/wid\/[A-Za-z0-9]+/.test(n)); const m = e && e.match(/\/wid\/([A-Za-z0-9]+)/); return m ? m[1] : null; } catch (e) { return null; }
  }
  function itemsIn(o, d) {
    if (!o || typeof o !== 'object' || d > 7) return null;
    if (Array.isArray(o.treatmentPlanItems) && o.treatmentPlanItems.length) return o.treatmentPlanItems;
    for (const k of Object.keys(o)) { const r = itemsIn(o[k], d + 1); if (r) return r; }
    return null;
  }
  async function readPlanJson(id, pick, stillOpen = () => true, wid = widNow()) {
    const urls = (wid ? ['/admin/treatmentPlan/getJson/page/0/wid/' + wid + '/id/' + id + '/sessionKeyAction'] : [])
      .concat(['/admin/treatmentPlan/getJson/page/0/id/' + id + '/sessionKeyAction', '/admin/treatmentPlan/getJson/id/' + id]);
    for (const url of urls) {
      if (!stillOpen()) return null;
      try {
        const response = await fetch(url, { credentials: 'same-origin',
          headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
          signal: AbortSignal.timeout(8000) });
        if (!response.ok) continue;
        const json = await response.json();
        if (!stillOpen()) return null;
        const value = pick(json);
        if (value) return value;
      } catch (e) { /* следующий адрес */ }
    }
    return null;
  }
  async function freshProv(f) {
    if (!f || !f.id || !(f.treatmentPlanItems || []).length) return false;
    const items = await readPlanJson(f.id, json => itemsIn(json, 0));
    if (!items) return false;
    const byId = new Map(items.filter(x => x && x.id != null).map(x => [String(x.id), x]));
    let changed = false;
    for (const it of f.treatmentPlanItems) {
      const row = byId.get(String(it.id));
      if (!row) continue;
      const qty = +row.providedQty || 0, visits = Array.isArray(row.visitInfo) ? row.visitInfo : [];
      if ((+it.providedQty || 0) !== qty || JSON.stringify(it.visitInfo || []) !== JSON.stringify(visits)) {
        it.providedQty = qty;
        it.visitInfo = visits;
        changed = true;
      }
    }
    if (changed) applyRoot(formScope() || tabScope());
    return true;
  }
  function clinicalPlanModel(value, id, patient, accept, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 7) return null;
    if (String(value.id) === id && String(value.clientInfoID ?? value.clientInfo?.id ?? value.clientID) === patient &&
        accept(value)) return value;
    for (const child of Object.values(value)) {
      const match = clinicalPlanModel(child, id, patient, accept, depth + 1);
      if (match) return match;
    }
    return null;
  }
  const clinicalPlanDeleted = value => [true, 1, '1'].includes(value.deleted) || [true, 1, '1'].includes(value.isDeleted);
  function clinicalPlanIn(value, id, patient) {
    const plan = clinicalPlanModel(value, id, patient, candidate => {
      if (clinicalPlanDeleted(candidate)) return true;
      const items = candidate.treatmentPlanItems, stages = candidate.treatmentPlanStages;
      const flat = stages == null && Array.isArray(items) && items.length && items.every(row => row?.stageID == null);
      return Array.isArray(items) && (Array.isArray(stages) || flat) &&
        Object.hasOwn(candidate, 'comment') && Object.hasOwn(candidate, 'title');
    });
    if (!plan) return null;
    return clinicalPlanDeleted(plan) ? [] : clinicalPlanRows(plan, id);
  }

  const databaseId = value => /^[1-9]\d{0,13}$/.test(String(value)) ? String(value) : null;
  const numberText = value => String(value ?? '').match(/^-?\d{1,12}(?:\.\d{1,6})?$/)?.[0] ?? null;
  const technicalPrepService = row => /(?:^|\s)Телемедицинская консультация\s*$/i.test(String(row?.name || '').trim());
  function clinicalPlanRows(f, id) {
    if (globalThis.SQNSMZ_PREP?.isSys(f) || String(f.comment || '').includes('[sqnsmz-mem:v1]')) return null;
    const {user, recipe: parsed} = splitComment(f.comment);
    const recipe = parsed && Array.isArray(parsed.stages) ? parsed : null;
    const stages = sqStages(f).map((stage, index) => {
      const r = recipe?.stages?.[index];
      return {id:databaseId(stage.id), name:String(stage.name || ''), after:String(r?.after || '')};
    });
    if (stages.some(stage => !stage.id)) return null;
    const items = [];
    for (const row of f.treatmentPlanItems) {
      if (!row) return null;
      if (technicalPrepService(row)) continue;
      const rowId = databaseId(row.id);
      if (!rowId || !row.name || (row.treatmentPlanID != null && databaseId(row.treatmentPlanID) !== id)) return null;
      items.push({id:rowId, stageId:databaseId(row.stageID), serviceId:databaseId(row.serviceID),
        name:String(row.name), type:String(row.type || (row.serviceID ? 'service' : '')),
        quantity:numberText(row.qty), price:numberText(row.price), sum:numberText(row.sum),
        discount:numberText(row.discount), provided:numberText(row.providedQty),
        teeth:(row.teeth || []).map(x => String(x).replace('.', '')).filter(x => /^[1-8][1-8]$/.test(x)).sort()});
    }
    const dates = value => String(value ?? '').slice(0, 40);
    return [{title:String(f.title || ''), date:dates(f.dateFormatted || f.date),
      created:dates(f.created_at || f.createdAt || f.date), active:f.applied === true || +f.applied === 1,
      fixed:f.fixedPriceItems === true || +f.fixedPriceItems === 1, status:String(f.status ?? '').slice(0, 100),
      total:numberText(f.totalPrice), discount:numberText(f.totalDiscount), comment:user, recipe, stages, items}];
  }
  // Compare only editable fields when SQNS does not call the success callback.
  // Stable database IDs and performance totals are assigned by SQNS.
  function clinicalPlanSignature(f) {
    const stages = sqStages(f);
    const lines = (f.treatmentPlanItems || []).filter(row=>!technicalPrepService(row)).map(row => {
      const stage = row.stageId ?? row.stageID;
      const index = stages.findIndex(x => stage != null && String(x.id) === String(stage));
      const service = row.serviceId ?? row.serviceID;
      return [index, String(service ?? ''), row.name, String(row.type || (service ? 'service' : '')),
        +(row.quantity ?? row.qty) || 0, +row.discount || 0,
        (row.teeth || []).map(x => String(x).replace('.', '')).sort()];
    });
    const {user, recipe} = Array.isArray(f.items) ? {user:f.comment, recipe:f.recipe} : splitComment(f.comment);
    const comment = joinComment(user, recipe);
    return JSON.stringify([String(f.title || ''), +f.applied === 1 || f.active === true,
      +f.fixedPriceItems === 1 || f.fixed === true, comment, stages.map(stage => String(stage.name || '')), lines]);
  }
  function clinicalSavedSignature(row) {
    return clinicalPlanSignature({...row, treatmentPlanStages:row.stages, treatmentPlanItems:row.items});
  }
  async function openPlan(API, p) {
    const me = PS = Object.assign(blank(), { view: 'build', client: PS.client, planId: p.id, title: p.title || '', verifying: true });
    ACT = null;
    me.loading = loadSqnsPlan(p);
    API.rerender();
    try {
      const f = await me.loading;
      if (PS !== me) return;
      const sp = splitComment(f.comment);
      Object.assign(me, { title: f.title || me.title, titleTouched: true, userComment: sp.user, applied: !!f.applied,
        fixed: !!f.fixedPriceItems, stages: stagesFromSqns(f, sp.recipe), base: baseFormula(API),
        hadRecipe: !!sp.recipe, sqTot: totOf(f) }, discOf(f));
    } catch (e) {
      if (PS === me) { me.view = 'list'; me.error = String((e && e.message) || e); }
    } finally {
      me.verifying = false;
      me.loading = null;
      if (PS === me) API.rerender();
    }
  }
  // формула пациента — облегчённая копия: только какие состояния активны (полная формула SQNS тяжёлая)
  function baseFormula(API) {
    let j = E.liveFormula(API);
    if (typeof j === 'string') { try { j = JSON.parse(j); } catch (e) { j = null; } }
    if (!j || !j.permanentTeeth) return null;
    const lean = (T) => { const o = {}; Object.keys(T || {}).forEach((t) => { const L = (T[t] || {}).locations || {}, l2 = {};
      Object.keys(L).forEach((l) => { const S2 = (L[l] || {}).states || {}, s2 = {}; Object.keys(S2).forEach((k) => { s2[k] = { isActive: !!(S2[k] && S2[k].isActive) }; }); l2[l] = { states: s2 }; });
      o[t] = { toothKey: (T[t] || {}).toothKey, locations: l2 }; }); return o; };
    return { permanentTeeth: lean(j.permanentTeeth), deciduousTeeth: lean(j.deciduousTeeth), unremovableLocationsDueToothRemoval: (j.unremovableLocationsDueToothRemoval || ['gum', 'bone', 'default']).slice() };
  }

  /* ---------------- зубная формула плана: сейчас / после лечения (схема — formula.js + teeth-draw.js) ---------------- */
  const FM = () => globalThis.SQNSMZ_FORMULA || null;
  const omapsOf = (blocks) => blocks.filter((st) => st && st.scn === 'ortho' && st.params && st.params.omap).map((st) => st.params.omap);
  // по рецепту плана (для печати): формула пациента + изменения всех блоков всех этапов
  function planFormulas(R, API) {
    const M = FM(); if (!M) return null;
    const base = baseFormula(API); if (!base) return null;
    const after = clone(base), om = [], ops = [];
    ((R && R.stages) || []).forEach((s2) => (s2.blocks || []).forEach((b) => {
      const st = E.stateFrom(b); if (!st.scn) return;
      const o = E.withState(st, () => E.formulaOps());
      E.applyToJson(after, o); ops.push(...o);
      om.push(...omapsOf([st]));
    }));
    const T = M.anamTable();
    return { now: M.modelFromJson(base, T, []), after: M.modelFromJson(after, afterTable(M, T, ops, om), om) };
  }
  // таблица «Анамнеза» — о том, что есть сейчас: для формулы «после лечения» клетки зубов, которые меняет план,
  // не берутся (иначе «отсутствует» в клетке убирает коронку с будущего имплантата)
  function afterTable(M, T, ops, om) {
    const touched = new Set(ops.map((o) => String(o.t)));
    (om || []).forEach((m) => Object.keys((m && m.t) || {}).forEach((t) => touched.add(String(t))));
    if (!touched.size || !M.colOf) return T;
    const T2 = clone(T || {});
    touched.forEach((t) => { const c = M.colOf(t), col = T2[c]; if (col && typeof col === 'object') delete col['1']; });
    return T2;
  }
  // в открытом плане — по текущим этапам (в том числе несохранённым)
  let FV = { key: null, now: null, after: null };
  function liveFormulas() {
    const M = FM(); if (!M || !PS.base) return null;
    const j = formulaAt(PS.stages.length, 0), om = omapsOf([].concat(...PS.stages.map((s2) => (s2.ro ? s2.fblocks || [] : s2.blocks))));
    const key = JSON.stringify(om) + '|' + (FMEMO.key || '');
    if (FV.key !== key || FV.base !== PS.base) {
      const T = M.anamTable(), ops = [];
      PS.stages.forEach((s2) => { (s2.ro ? s2.fblocks || [] : s2.blocks).forEach((st) => { if (st.scn) ops.push(...E.withState(st, () => E.formulaOps())); }); });
      FV = { key, base: PS.base, now: M.modelFromJson(PS.base, T, []), after: M.modelFromJson(j, afterTable(M, T, ops, om), om) };
    }
    return FV;
  }
  function formulaCard() {
    const M = FM(); if (!M || !PS.base) return '';
    const v = PS.fview || null;
    let h = '<div class="sec"><div class="card"><div class="pl-fh"><b>Зубная формула</b><div class="seg">' +
      [['now', 'Сейчас'], ['after', 'После лечения']].map(([k, l]) => '<button data-plfv="' + k + '" class="' + (v === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
      (v ? '<button class="link" data-plfv="">Свернуть</button>' : '') + '</div>';
    if (v) {
      const F2 = liveFormulas(), m = F2 && F2[v];
      h += m ? '<div class="pl-fm">' + M.staticSvg(m) + '</div><div class="hint" style="margin:6px 2px 0">' + esc(M.descrOf(m)) + '</div>' : '<div class="hint">Формула пациента не найдена</div>';
    }
    return h + '</div></div>';
  }

  /* ---------------- рендер ---------------- */
  const CSS = `
  .pl-fh{display:flex;align-items:center;gap:10px} .pl-fh b{flex:1;font-size:13px;color:#0f172a} .pl-fm{margin-top:8px}
  .pl-plan{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1.5px solid #e2e8f0;background:#fff;border-radius:12px;padding:10px 12px;margin:6px 0;cursor:pointer}
  .pl-plan:hover{border-color:#a5b4fc;background:#fafbff} .pl-plan .pl-pt{flex:1;min-width:0} .pl-plan b{display:block;font-size:13.5px;color:#0f172a}
  .pl-plan small{color:#64748b;font-size:11.5px} .pl-plan .pl-ps{font-weight:700;color:#334155;white-space:nowrap}
  .pl-stage{border:1.5px solid #e2e8f0;border-radius:14px;background:#fff;margin:10px 0;overflow:hidden}
  .pl-stage.open{border-color:#818cf8;box-shadow:0 4px 16px rgba(79,70,229,.12)}
  .pl-sh{display:flex;align-items:flex-start;gap:8px;padding:10px 12px}
  .pl-sh .pl-pn{font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:#6366f1;font-weight:800}
  .pl-sh .pl-pt{flex:1;min-width:0} .pl-sh .pl-pt b{display:block;font-size:13px;color:#0f172a;line-height:1.35}
  .pl-sh .pl-pm{font-size:11.5px;color:#64748b;margin-top:2px} .pl-sh .pl-ps{font-weight:800;color:#334155;white-space:nowrap;font-size:13px}
  .pl-act{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
  .pl-ib{border:1px solid #e2e8f0;background:#fff;border-radius:8px;min-width:28px;height:28px;cursor:pointer;color:#475569;font-size:13px;padding:0 7px}
  .pl-ib:hover:not(:disabled){border-color:#818cf8;color:#3730a3} .pl-ib:disabled{opacity:.35;cursor:default} .pl-ib.del:hover{border-color:#fca5a5;color:#b91c1c}
  .pl-ib.warn{border-color:#fca5a5;color:#b91c1c;background:#fef2f2}
  .pl-sb{padding:2px 12px 12px;border-top:1px dashed #e2e8f0}
  .pl-stage:not(.open) .pl-sh{cursor:pointer} .pl-stage:not(.open) .pl-sh:hover{background:#fafbff} .pl-stage.peek{border-color:#a5b4fc}
  .pl-ro b{color:#0e7490} .pl-chg{display:inline-block;font-size:11px;font-weight:600;color:#92400e;background:#fef3c7;border-radius:6px;padding:1px 6px}
  .pl-in{display:grid;grid-template-columns:110px 1fr;gap:8px;align-items:center;margin:8px 0} .pl-in label{font-size:12px;color:#475569;font-weight:600}
  .pl-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px} .pl-chips button{border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:3px 8px;font-size:11.5px;cursor:pointer;color:#334155}
  .pl-chips button.on{border-color:#818cf8;background:#eef2ff;color:#3730a3;font-weight:700}
  .pl-blk{display:flex;align-items:center;gap:8px;border:1px solid #e2e8f0;border-radius:10px;padding:7px 9px;margin:6px 0;background:#f8fafc}
  .pl-blk .pl-bt{flex:1;min-width:0;font-size:12.5px;color:#334155} .pl-blk .pl-bt b{color:#0f172a} .pl-blk .pl-ps{font-weight:700;font-size:12.5px;white-space:nowrap}
  .pl-edit{border:1.5px dashed #c7d2fe;border-radius:12px;padding:6px 8px;margin:8px 0;background:#fcfcff}
  .pl-edit .sec h2{font-size:12px} .pl-eh{display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:#6366f1;font-weight:800;margin:2px 2px 4px}
  .pl-add{width:100%;border:1.5px dashed #a5b4fc;background:#f5f7ff;color:#4338ca;border-radius:12px;padding:10px;font-weight:700;cursor:pointer;font-size:13px;margin:6px 0}
  .pl-add:hover:not(:disabled){background:#eef2ff} .pl-add:disabled{opacity:.5;cursor:default}
  .pl-ro{font-size:12px;color:#334155} .pl-ro div{display:flex;gap:8px;justify-content:space-between;padding:3px 0;border-bottom:1px dashed #eef2f7} .pl-ro div:last-child{border:0}
  .pl-tot{display:flex;justify-content:space-between;font-weight:800;font-size:14px;padding:8px 4px}
  .pl-disc{margin-top:4px} .pl-dh{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;color:#334155;margin-bottom:8px} .pl-dh>b{font-size:13px;color:#0f172a}
  .pl-dr{display:flex;align-items:center;gap:6px;flex-wrap:wrap} .pl-dr input{width:76px;padding:6px 8px} .pl-dr input[data-plds]{width:120px} .pl-dr span{font-size:12.5px;color:#475569} .pl-dr .pl-or{margin:0 4px;color:#94a3b8}
  .pl-dr .pl-ib{margin-left:auto}
  .pl-alldone{display:flex;align-items:center;gap:10px;background:#f0fdf4;border-color:#bbf7d0} .pl-alldone b{flex:1;color:#166534;font-size:13px}
  .pl-fx{display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap} .pl-fx label{font-size:12.5px;color:#334155;font-weight:600;cursor:pointer} .pl-fx .hint{margin:0}
  .pl-frow{display:flex;align-items:center;gap:6px;flex-basis:100%;min-width:0}
  .pl-act2{display:flex;align-items:center;gap:8px;flex:1;min-width:0} .pl-act2 label{font-size:12.5px;color:#334155;font-weight:600;cursor:pointer;white-space:nowrap}
  .pl-fb{padding:8px 11px;font-size:12.5px;white-space:nowrap;flex:none} .pl-fin{flex-basis:100%}
  `;

  // формула-подсказка для сеток зубов внутри блока
  const marksOf = (j) => { try { return j && C().formulaMarks ? C().formulaMarks(j) : null; } catch (e) { return null; } };

  // перерисовка, когда пришли цены: одна на пачку (цены приходят по одной, подряд)
  let RT = null, RAPI = null;
  const laterRender = () => { if (RT || !RAPI) return; RT = setTimeout(() => { RT = null; RAPI.rerender(); }, 40); };
  function render(API) {
    RAPI = API;
    FMT = API.fmtTooth || FMT;
    const tab = tabScope(), cl = clientOf(tab);
    if (!PS || (cl && PS.client && cl !== PS.client)) { PS = blank(); ACT = null; }
    if (cl) PS.client = cl;
    if (PS.view === 'list') return renderList(API, tab);
    return renderBuild(API);
  }
  function renderList(API, tab) {
    if (!tab) return { body: '<div class="card empty">Откройте карточку пациента — план лечения собирается для него.</div>', foot: '' };
    const plans = visiblePlans(tab).filter((p) => p.id && !(globalThis.SQNSMZ_PREP && globalThis.SQNSMZ_PREP.isSys(p))).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    let h = '<div class="sec"><button class="pl-add" data-pl="new"' + (PS.busy ? ' disabled' : '') + '>＋ Новый план лечения</button></div>';
    h += '<div class="sec"><h2>Планы пациента</h2>' + (plans.length ? plans.map((p) =>
      '<button class="pl-plan" data-plo="' + esc(p.__id__) + '"' + (PS.busy ? ' disabled' : '') + '><span class="pl-pt"><b>' + esc(p.title || 'Без названия') + '</b><small>' + esc(p.dateFormatted || '') +
      (String(p.comment || '').includes(MARK) ? ' · собран здесь' : '') + '</small></span>' + (+p.applied ? badge('ok', 'активный') : '') +
      '<span class="pl-ps">' + rub(+p.totalPrice || 0) + '</span></button>').join('') : '<div class="hint">У пациента пока нет планов</div>') + '</div>';
    if (PS.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(PS.error) + '</div></div></div>';
    return { body: h, foot: '' };
  }
  function planPrintButtons() {
    const printer = globalThis.SQNSMZ_PRINT, doctors = globalThis.SQNSMZ_DOCTORS;
    return PS.planId && printer && (!doctors || doctors.allowed('print')) ? printer.planPrintButtons(null, PS.busy || PS.printing) : '';
  }
  function renderBuild(API) {
    if (PS.verifying) return {
      body: '<div class="sec"><button class="link" data-pl="back"' + (PS.printing ? ' disabled' : '') + '>← Все планы</button></div>' +
        '<div class="sec"><h2>' + esc(PS.title) + '</h2><div class="hint">Загружаю план из SQNS…</div></div>',
      foot: planPrintButtons()
    };
    // движок мог заменить состояние редактируемого блока (выбор другого шаблона) — забираем его
    if (ACT && SET && SET.si === ACT.si && SET.bi === ACT.bi && E.inPlan()) {
      const s = PS.stages[ACT.si], cur = E.getState();
      if (s && cur && cur !== SET.st && s.blocks[ACT.bi] === SET.st) s.blocks[ACT.bi] = cur;
    }
    SET = null;
    const calcs = PS.stages.map((s, i) => (s.ro ? null : calcStage(i, laterRender)));
    const openSi = PS.stages.findIndex((s) => s.open), B = PS.busy || PS.printing || PS.verifying, ch = chain();
    let h = '<div class="sec"><button class="link" data-pl="back"' + (PS.busy || PS.printing || openSi >= 0 ? ' disabled' : '') + '>← Все планы</button></div>';
    h += '<div class="sec"><div class="card"><div class="pl-in" style="margin:0"><label>Название плана</label><input type="text" data-plt="1" value="' + esc(PS.titleTouched ? PS.title : '') + '" placeholder="' + esc(autoTitle(calcs)) + '"></div>' +
      '<div class="pl-fx"><button class="tg ' + (PS.fixed ? 'on' : '') + '" data-pl="fixed" id="plfx"' + (B ? ' disabled' : '') + '></button><label for="plfx">Зафиксировать стоимость</label>' +
        '<span class="hint">' + (PS.fixed ? 'цены строк — на момент плана' : 'цены пересчитаются по прайсу') + (PS.fixedTouched ? ' · запишется при сохранении' : '') + '</span></div>' +
      (PS.planId ? '' : '<div class="hint" style="margin-top:6px">План появится в SQNS при сохранении первого этапа.</div>') +
      (PS.planId && !PS.hadRecipe && PS.stages.some((s) => s.ro) ? '<div style="margin-top:6px">' + badge('warn', 'план собран не здесь — его этапы только для просмотра, новые этапы добавлять можно') + '</div>' : '') + '</div></div>';
    if (openSi < 0) h += formulaCard();
    // все этапы оказаны — предложить снять «активный»
    if (openSi < 0 && PS.planId && !PS.verifying && ch.length && ch.every((s2) => s2.prov && s2.prov.n > 0 && s2.prov.done === s2.prov.n)) {
      h += '<div class="sec"><div class="card pl-alldone"><b>✅ Все этапы плана выполнены</b>' + (PS.applied ? '<button class="btn sec2 pl-fb" data-pl="deact"' + (B ? ' disabled' : '') + '>Снять «активный»</button>' : '<span class="hint">план не активный</span>') + '</div></div>';
    }
    let total = 0, missing = false;
    PS.stages.forEach((s, si) => {
      const c = calcs[si];
      const sum = s.ro ? s.items.reduce((a, x) => a + x.sum, 0) : c.total; total += sum; if (c && c.missing) missing = true;
      const nShown = ch.length > 1 || s.loose ? (s.loose ? 'Без этапа' : 'Этап ' + (ch.indexOf(s) + 1)) : 'План';
      if (s.open) { h += renderOpenStage(API, s, si, c, nShown); return; }
      const k = ch.indexOf(s), canMove = !B && openSi < 0 && !s.loose && s.sq;
      const conf = PS.confirm === si;
      const peek = PS.peek === si;
      h += '<div class="pl-stage' + (peek ? ' peek' : '') + '"><div class="pl-sh" data-plp="' + si + '" title="' + (peek ? 'Свернуть' : 'Показать услуги этапа') + '"><div class="pl-pt"><div class="pl-pn">' + esc(nShown) + (s.after && k > 0 ? ' · ≈ через ' + esc(s.after) : '') + '</div><b>' + esc(stageName(s, c)) + '</b>' +
        (s.prov && s.prov.any ? '<div class="pl-pm">' + badge('ok', s.prov.done === s.prov.n ? '✓ выполнен' : 'оказано строк: ' + s.prov.done + ' из ' + s.prov.n) + '</div>' : '') +
        (s.ro ? '<div class="pl-pm">' + (s.exec ? '<span class="pl-chg">изменён при выполнении' + (s.chg.length ? ': ' + esc(s.chg.map((c) => (c.t && c.t.length ? c.t.map(FMT).join(', ') + ' — ' : '') + c.was + ' → ' + c.now).join('; ')) : '') + '</span>'
          : s.changed ? badge('warn', 'изменён в SQNS вручную — только просмотр') : s.loose ? '' : badge('warn', 'только просмотр')) + '</div>' : c.bad ? '<div class="pl-pm">' + badge('bad', 'есть незаполненные поля') + '</div>' : '') +
        '</div><div><div class="pl-ps">' + (c && c.missing ? '…' : rub(sum)) + '</div><div class="pl-act" style="margin-top:6px">' +
        (s.ro || s.loose ? '' : '<button class="pl-ib" data-pls="' + si + '" title="Изменить"' + (B || openSi >= 0 ? ' disabled' : '') + '>✎</button>') +
        (!s.loose ? '<button class="pl-ib" data-plu="' + si + '" title="Выше"' + (canMove && k > 0 && ch[k - 1].sq ? '' : ' disabled') + '>↑</button><button class="pl-ib" data-pld="' + si + '" title="Ниже"' + (canMove && k < ch.length - 1 && ch[k + 1].sq ? '' : ' disabled') + '>↓</button>' : '') +
        (s.loose ? '' : '<button class="pl-ib del' + (conf ? ' warn' : '') + '" data-plx="' + si + '" title="Удалить этап"' + (B || openSi >= 0 ? ' disabled' : '') + '>' + (conf ? 'Удалить?' : '🗑') + '</button>') +
        '</div></div></div>' + (peek ? '<div class="pl-sb pl-ro">' + peekRows(s, c).map((x) => '<div><span>' + esc(x.name) + (x.teeth.length ? ' <b>' + x.teeth.map(FMT).join(', ') + '</b>' : '') + (x.qty !== 1 ? ' × ' + x.qty : '') + (x.provided ? ' ' + badge('ok', 'оказано') : '') + (x.chg ? ' <span class="pl-chg">изменено при выполнении, было «' + esc(x.chg.was) + '»</span>' : '') + '</span><span>' + (x.sum == null ? '…' : rub(x.sum)) + '</span></div>').join('') + '</div>' : '') + '</div>';
    });
    if (openSi < 0) h += '<button class="pl-add" data-pl="stage"' + (B ? ' disabled' : '') + '>＋ Добавить этап</button>';
    if (PS.stages.length) h += '<div class="pl-tot"><span>' + (PS.discount || PS.discMixed ? 'Сумма без скидки' : 'Итого по плану') + '</span><span>' + (missing ? '…' : rub(total)) + '</span></div>';
    if (PS.stages.length && openSi < 0) h += discCard();
    if (PS.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(PS.error) + '</div></div></div>';

    let foot;
    if (openSi >= 0) {
      const c = calcs[openSi];
      foot = '<button class="btn sec2" data-pl="cancel"' + (B ? ' disabled' : '') + '>Отмена</button><button class="btn pri" data-pl="save"' + (B || !c || c.bad ? ' disabled' : '') + '>' + (PS.busy ? 'Сохраняю…' : '💾 Сохранить этап') + '</button>';
    } else {
      const PN = prepNew(calcs);
      // подвал: верхний ряд — «активный» и короткие кнопки, нижний — «✓ Завершить» во всю ширину
      foot = '<div class="pl-frow"><div class="pl-act2"><button class="tg ' + (PS.applied ? 'on' : '') + '" data-pl="applied" id="plap"' + (B ? ' disabled' : '') + '></button><label for="plap">Активный план</label></div>' +
        (PN.length || PS.prepHas ? '<button class="btn sec2 pl-fb" data-pl="prep"' + (B ? ' disabled' : '') + ' title="' + esc(PN.length ? (PS.prepHas ? 'Дополнить подготовку по этапам плана: ' : 'Создать план подготовки по этапам плана: ') + PN.map((x) => x.text).join(', ') : 'Открыть подготовку этого плана') + '">' +
          (!PS.prepHas ? '＋ Подготовка' : PN.length ? '🗂 Подготовка +' + PN.length : '🗂 Подготовка') + '</button>' : '') +
        planPrintButtons() +
        '</div><button class="btn pri pl-fin" data-pl="finish"' + (B ? ' disabled' : '') + '>' + (PS.busy ? 'Сохраняю…' : '✓ Завершить') + '</button>';
    }
    // в конце: движок должен смотреть на редактируемый блок (события полей меняют именно его)
    if (ACT && PS.stages[ACT.si] && PS.stages[ACT.si].blocks[ACT.bi]) {
      const s = PS.stages[ACT.si], st = s.blocks[ACT.bi], items = [];
      s.blocks.slice(0, ACT.bi).forEach((b2, i) => { const cc = calcs[ACT.si] && calcs[ACT.si].carts[i]; if (cc) cc.lines.forEach((l) => items.push({ name: (E.SVC[l.id] || {}).code || '', serviceID: l.id, teeth: l.teeth || [] })); });
      E.setCtx({ formula: formulaAt(ACT.si, ACT.bi), stageItems: items }); give(ACT.si, ACT.bi, st);
    }
    return { body: h, foot };
  }
  // скидка на весь план: процент или итоговая сумма (как поля «%» и «Итого» плана в SQNS)
  function discCard() {
    const D = PS.discIn, B = PS.busy || PS.printing || PS.verifying, T = PS.sqTot;
    const pv = D && D.mode === 'pct' ? D.v : D ? '' : PS.discount ? String(PS.discount).replace('.', ',') : '';
    const sv = D && D.mode === 'sum' ? D.v : D ? '' : PS.discount && T ? String(T.sum).replace('.', ',') : '';
    let h = '<div class="card pl-disc"><div class="pl-dh"><b>Скидка на план</b>' +
      (PS.discMixed ? badge('warn', 'в SQNS у строк разные скидки — новая заменит все') : PS.discount && T ? '<span>' + esc(String(PS.discount).replace('.', ',')) + ' % · к оплате <b>' + rub(T.sum) + '</b></span>' : '') + '</div>' +
      '<div class="pl-dr"><input type="text" inputmode="decimal" data-pldp="1" value="' + esc(pv) + '" placeholder="0"><span>%</span><span class="pl-or">или итого</span>' +
      '<input type="text" inputmode="decimal" data-plds="1" value="' + esc(sv) + '" placeholder="' + esc(T ? String(T.full).replace('.', ',') : '') + '"' + (PS.planId ? '' : ' disabled') + '><span>₽</span>' +
      '<button class="pl-ib" data-pl="disc"' + (B || !D ? ' disabled' : '') + '>Применить</button></div>' +
      '<div class="hint" style="margin:6px 0 0">Как в SQNS: процент ставится всем строкам плана; по итоговой сумме процент считается сам (до сотых, итог может отличаться на копейки).</div></div>';
    return h;
  }
  // строки этапа для просмотра: «только просмотр» — из SQNS, остальные — из блоков (цены — из SQNS)
  function peekRows(s, c) {
    if (s.ro) return s.items;
    return ((c && c.lines) || []).map((l) => { const sv = E.SVC[l.id] || {}, cd = E.CARD[l.id];
      return { name: ((sv.code || '') + ' ' + (sv.name || '')).trim(), teeth: (l.teeth || []).map(String).sort(), qty: l.qty, sum: cd ? (parseFloat(cd.price) || 0) * l.qty : null }; });
  }
  function renderOpenStage(API, s, si, c, nShown) {
    const k = chain().indexOf(s), B = PS.busy;
    let h = '<div class="pl-stage open"><div class="pl-sh"><div class="pl-pt"><div class="pl-pn">' + esc(nShown) + (s.saved ? ' · правка' : ' · новый') + '</div></div><div class="pl-ps">' + (c.missing ? '…' : rub(c.total)) + '</div></div><div class="pl-sb">';
    if (s.prov && s.prov.any) h += '<div class="hint" style="margin:6px 2px 2px;color:#166534">✓ Оказанные строки этапа останутся в плане как есть — меняется только невыполненное.</div>';
    h += '<div class="pl-in"><label>Название этапа</label><input type="text" data-pln="' + si + '" value="' + esc(s.nameTouched ? s.name : '') + '" placeholder="' + esc(autoStageName(s, c) || 'появится по шаблонам') + '"></div>';
    if (k > 0) h += '<div class="pl-in"><label>Примерно через</label><div><input type="text" data-pla="' + si + '" value="' + esc(s.after || '') + '" placeholder="после предыдущего этапа"><div class="pl-chips">' +
      AFTER.map((a) => '<button data-plac="' + si + '" data-v="' + esc(a) + '" class="' + (s.after === a ? 'on' : '') + '">' + esc(a) + '</button>').join('') + '</div></div></div>';
    s.blocks.forEach((st, bi) => {
      const active = ACT && ACT.si === si && ACT.bi === bi, sc = E.scnById(st.scn), cc = c.carts[bi];
      if (active) {
        E.setCtx({ formula: formulaAt(si, bi), stageItems: c.carts.slice(0, bi).filter(Boolean).reduce((a, x) => a.concat(x.lines.map((l) => ({ name: (E.SVC[l.id] || {}).code || '', serviceID: l.id, teeth: l.teeth || [] }))), []) });
        give(si, bi, st);
        const f = formulaAt(si, bi);
        const r = V.render(Object.assign({}, API, { marks: () => marksOf(f) }));
        h += '<div class="pl-edit"><div class="pl-eh"><span>' + (sc ? 'Блок ' + (bi + 1) : 'Выберите шаблон') + '</span>' +
          (s.blocks.length > 1 || sc ? '<span><button class="link" data-plbc="1"' + (sc ? '' : ' disabled') + '>Свернуть</button> · <button class="link" data-plbx="' + bi + '">Убрать блок</button></span>' : '') + '</div>' + r.body + '</div>';
        return;
      }
      if (!sc) return;
      h += '<div class="pl-blk"><span style="font-size:18px">' + esc(sc.icon) + '</span><span class="pl-bt"><b>' + esc(sc.title) + '</b>' + (blockTeeth(st, cc).length ? ' · ' + blockTeeth(st, cc).map(FMT).join(', ') : '') +
        (cc && cc.bad ? ' ' + badge('bad', 'не заполнено') : '') + '</span><span class="pl-ps">' + (cc && cc.missing ? '…' : rub(cc ? cc.total : 0)) + '</span>' +
        '<button class="pl-ib" data-plbe="' + bi + '"' + (B ? ' disabled' : '') + ' title="Изменить">✎</button><button class="pl-ib del" data-plbx="' + bi + '"' + (B ? ' disabled' : '') + ' title="Убрать">✕</button></div>';
    });
    h += '<button class="pl-add" data-pl="block"' + (B ? ' disabled' : '') + '>＋ Добавить в этот этап</button>';
    return h + '</div></div>';
  }

  function bind(P, API) {
    if (globalThis.SQNSMZ_PRINT) globalThis.SQNSMZ_PRINT.bindPrintMenus(P);
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    const rr = () => API.rerender();
    const openStage = () => PS.stages.findIndex((s) => s.open);
    const activate = (si, bi) => { ACT = { si, bi }; const st = PS.stages[si].blocks[bi]; const sc = E.scnById(st.scn); E.setOpenCat(sc ? sc.cat : null); };
    on('[data-plo]', 'click', (e) => { const id = e.currentTarget.dataset.plo; const p = visiblePlans(tabScope()).find((x) => String(x.__id__) === id); if (p) openPlan(API, p); });
    on('[data-pldp]', 'input', (e) => { PS.discIn = { mode: 'pct', v: e.target.value }; const o = P.querySelector('[data-plds]'); if (o) o.value = ''; const b = P.querySelector('[data-pl="disc"]'); if (b) b.disabled = PS.busy; });
    on('[data-plds]', 'input', (e) => { PS.discIn = { mode: 'sum', v: e.target.value }; const o = P.querySelector('[data-pldp]'); if (o) o.value = ''; const b = P.querySelector('[data-pl="disc"]'); if (b) b.disabled = PS.busy; });
    on('[data-pldp],[data-plds]', 'keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') applyDiscount(API); });
    on('[data-plt]', 'input', (e) => { PS.title = e.target.value.trim() ? e.target.value : ''; PS.titleTouched = !!PS.title; });
    on('[data-pln]', 'input', (e) => { const s = PS.stages[+e.target.dataset.pln]; s.name = e.target.value.trim() ? e.target.value : ''; s.nameTouched = !!s.name; });
    on('[data-pla]', 'input', (e) => { PS.stages[+e.target.dataset.pla].after = e.target.value.trim(); });
    on('[data-plac]', 'click', (e) => { const s = PS.stages[+e.currentTarget.dataset.plac], v = e.currentTarget.dataset.v; s.after = s.after === v ? '' : v; rr(); });
    on('[data-pls]', 'click', (e) => {   // раскрыть сохранённый этап
      const si = +e.currentTarget.dataset.pls, s = PS.stages[si];
      s.snap = JSON.stringify({ name: s.name, nameTouched: s.nameTouched, after: s.after, blocks: s.blocks.map(E.stateJSON) });
      s.open = true; PS.confirm = null; PS.peek = null; activate(si, 0); rr();
    });
    on('[data-plfv]', 'click', (e) => { PS.fview = e.currentTarget.dataset.plfv || null; rr(); });
    on('[data-plp]', 'click', (e) => { if (e.target.closest('button')) return; const si = +e.currentTarget.dataset.plp; PS.peek = PS.peek === si ? null : si; PS.confirm = null; rr(); });
    on('[data-plu]', 'click', (e) => { PS.peek = null; } );
    on('[data-plu]', 'click', (e) => moveStage(API, +e.currentTarget.dataset.plu, -1));
    on('[data-pld]', 'click', () => { PS.peek = null; });
    on('[data-pld]', 'click', (e) => moveStage(API, +e.currentTarget.dataset.pld, 1));
    on('[data-plx]', 'click', (e) => { const si = +e.currentTarget.dataset.plx; if (PS.confirm !== si) { PS.confirm = si; rr(); return; } PS.confirm = null; PS.peek = null; deleteStage(API, si); });
    on('[data-plbe]', 'click', (e) => { const si = openStage(); activate(si, +e.currentTarget.dataset.plbe); rr(); });
    on('[data-plbc]', 'click', () => { ACT = null; rr(); });
    on('[data-plbx]', 'click', (e) => { const si = openStage(), bi = +e.currentTarget.dataset.plbx, s = PS.stages[si]; s.blocks.splice(bi, 1);
      if (ACT && ACT.si === si) { if (ACT.bi === bi) ACT = null; else if (ACT.bi > bi) ACT.bi--; }
      if (!s.blocks.length) { s.blocks.push(E.fresh(null)); activate(si, 0); }
      rr(); });
    on('[data-pl]', 'click', (e) => {
      const a = e.currentTarget.dataset.pl;
      if (a === 'new') { const keep = PS.client; PS = Object.assign(blank(), { view: 'build', client: keep, base: baseFormula(API) }); ACT = null; rr(); return; }
      if (a === 'back') { const keep = PS.client; PS = blank(); PS.client = keep; ACT = null; rr(); return; }
      if (a === 'stage') { PS.stages.push({ name: '', nameTouched: false, after: '', blocks: [E.fresh(null)], saved: false, open: true }); PS.confirm = null; PS.peek = null; activate(PS.stages.length - 1, 0); rr(); return; }
      if (a === 'block') { const si = openStage(), s = PS.stages[si]; s.blocks = s.blocks.filter((st) => st.scn); s.blocks.push(E.fresh(null)); activate(si, s.blocks.length - 1); rr(); return; }
      if (a === 'cancel') {
        const si = openStage(), s = PS.stages[si]; ACT = null;
        if (!s.saved) PS.stages.splice(si, 1);
        else { const o = JSON.parse(s.snap); Object.assign(s, { name: o.name, nameTouched: o.nameTouched, after: o.after, blocks: o.blocks.map((x) => E.stateFrom(x)), open: false, snap: null }); }
        rr(); return;
      }
      if (a === 'save') { saveStage(API, openStage()); return; }
      if (a === 'applied') { PS.applied = !PS.applied; rr(); return; }
      if (a === 'fixed') { PS.fixed = !PS.fixed; PS.fixedTouched = true; rr(); return; }
      if (a === 'deact') { PS.applied = false; PS.finishing = true; run(API, async () => { const fs = await ensurePlan(); await commit(fs, PS.stages.map((x, i) => (x.ro ? null : calcStage(i)))); }, 'План больше не активный'); return; }
      if (a === 'prep') { toPrep(API); return; }
      if (a === 'finish') { finish(API); return; }
      if (a === 'disc') { applyDiscount(API); return; }
      if (a === 'print') {
        const p = visiblePlans(tabScope()).find((x) => x.id === PS.planId);
        if (!p) { API.toast('План не найден в списке планов пациента', 'bad'); return; }
        const me = PS, format = e.currentTarget.dataset.format;
        me.printing = true; rr();
        Promise.resolve(globalThis.SQNSMZ_PRINT.printPlan(p, API, format, me.loading)).finally(() => {
          me.printing = false;
          if (PS === me) rr();
        });
        return;
      }
    });
    // поля редактируемого блока — обработчики движка «Услуг»
    if (ACT && PS && PS.view === 'build') V.bind(P, Object.assign({}, API, { marks: () => marksOf(E.inPlan() ? formulaAt(ACT.si, ACT.bi) : null) }));
  }
  // выход из вкладки: состояние «Услуг» возвращается
  function beginDraft(API, client){
    if (!client || String(clientOf(tabScope())) !== String(client)) return false;
    if (PS?.busy) return false;
    if (!(String(PS?.client) === String(client) && PS.view === 'build')) {
      PS = Object.assign(blank(), {view:'build', client:clientOf(tabScope()), base:baseFormula(API)});
      ACT = null;
    }
    return true;
  }
  function leave() { E.leave(); }

  // для печати (print.js): план и карточка пациента на странице
  const sq = { freshProv, readPlanJson, clinicalPlanIn, clinicalPlanModel, clinicalPlanDeleted, clinicalPlanSignature, clinicalSavedSignature, clientOf, tabScope, formScope, getF, sqStages, visiblePlans, loadSqnsPlan, splitComment, joinComment, cutPrep, fpItems, perTooth, isSvc, planFormulas, addPlanItem, savePlan, showPlanTab };
  globalThis.SQNSMZ_PLANVIEW = { css: CSS, render, bind, leave, beginDraft, sq, _test: { state: () => PS, act: () => ACT, splitComment, joinComment, fpItems, fpLines, perTooth, provOf, MARK, reset: () => { PS = null; ACT = null; } } };
})();
