/* SQNS · Помощник медзаписи — ВЫПОЛНЕНИЕ ПЛАНА ЛЕЧЕНИЯ во вкладке «Услуги»: строки плана SQNS → строки визита.
 * Плашка над разделами «Услуг» → выбор плана (активные сразу, остальные под спойлером) → этапы с прогрессом →
 * строки и зубы → «Добавить в визит». Строка визита получает ссылку на строку плана (treatmentPlanItemID +
 * урезанные копии строки плана и плана — как при штатной вставке SQNS); после сохранения визита SQNS сам
 * отмечает строку плана «оказано N из M» (providedQty). Свои отметки о выполнении плана скрипт не хранит.
 * SQNS считает только количество, без зубов, поэтому строку плана с несколькими зубами, из которой делается часть
 * зубов, скрипт сначала делит на строки по зубам (с той же ценой и скидкой) и сохраняет план.
 * «Цены из плана» — как «Зафиксировать стоимость» плана SQNS (по умолчанию — как в плане, можно сменить при вставке).
 * «🧩 Частично» (у блока этапа, собранного во вкладке «План»): блок открывается в обычном сценарии «Услуг» с ещё не
 * оказанными зубами (анестезия, швы, приём пересчитываются); при добавлении строки привязываются к строкам плана
 * по услуге и зубу (allocSync), чего нет в плане — «сверх плана», без привязки.
 * Зубная формула — по блокам рецепта плана (план собран во вкладке «План»); план подготовки — как в «Услугах».
 * Вкладку «Услуги» рисует svc-engine.js: пока открыт выбор из плана, он отдаёт render/bind сюда.
 */
(function () {
  'use strict';
  const V = () => globalThis.SQNSMZ_SVCVIEW || null;
  const PV = () => globalThis.SQNSMZ_PLANVIEW || null;
  const PREP = () => globalThis.SQNSMZ_PREP || null;
  const DOCS = () => globalThis.SQNSMZ_DOCTORS || null;
  const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  const up = (sc, fn) => { let p = sc; while (p) { if (own(p, fn) && typeof p[fn] === 'function') return p; p = p.$parent; } return null; };
  const scopeOf = (el) => { try { return window.angular.element(el).scope(); } catch (e) { return null; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const applyRoot = (s) => { const r = s && (s.$root || s); if (r && !r.$$phase) r.$apply(); };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const badge = (lvl, t) => '<span class="badge ' + lvl + '"><span class="dot"></span>' + esc(t) + '</span>';
  const rub = (n) => (Math.round(n * 100) / 100).toLocaleString('ru-RU') + ' ₽';
  const r2 = (n) => Math.round((+n || 0) * 100) / 100;
  const plural = (n, a, b, c) => { const x = n % 10, y = n % 100; return x === 1 && y !== 11 ? a : x >= 2 && x <= 4 && (y < 12 || y > 14) ? b : c; };
  const msg = (e) => String((e && e.message) || e);
  const isSvc = (it) => (it.type ? it.type === 'service' : !!it.serviceID);
  const isSys = (p) => { try { return !!(PREP() && PREP().isSys(p)); } catch (e) { return false; } };
  const shortName = (n) => String(n || '').replace(/^\S+\s+/, '');

  // поля ссылки на план в строке визита — тот же набор, что кладёт штатная вставка SQNS (проба 29.11.2026)
  const IT_KEYS = ['id', 'type', 'name', 'treatmentPlanID', 'stageID', 'serviceID', 'qty', 'unitOfMeasure', 'price', 'sum', 'discount', 'teeth', 'fixedItemPrice', 'created_at', 'updated_at'];
  const PL_KEYS = ['title', 'applied', 'totalDiscount', 'totalPrice', 'coveredAmount', 'clientInfoID', 'id', 'creatorID', 'organizationID', 'status', 'date', 'comment', 'visible', 'created_at', 'updated_at'];
  // синус-лифтинг и костная пластика — операция на область: по зубам не делятся
  const AREA_SVC = [222, 223, 224, 225];
  const pick = (o, keys) => { const r = {}; keys.forEach((k) => { if (o && o[k] !== undefined) r[k] = Array.isArray(o[k]) ? o[k].slice() : o[k]; }); return r; };

  /* ---------------- план SQNS на странице ---------------- */
  function tabQuick() {
    const el = document.querySelector('[ng-controller="TreatmentPlanTab"]');
    return (el && up(scopeOf(el), 'addNewTreatmentPlan')) || (PV() ? PV().sq.tabScope() : null);
  }
  const clientOf = (tab) => { try { const c = tab && tab.getClientInfo && tab.getClientInfo(); return c && c.id ? String(c.id) : null; } catch (e) { return null; } };
  function plansOf(tab) {
    return ((tab && tab.treatmentPlans) || []).filter((p) => p.id && p.visible !== false && p.visible !== 0 && !isSys(p))
      .sort((a, b) => (+!!+b.applied - +!!+a.applied) || (+b.id || 0) - (+a.id || 0));
  }
  // план в форме SQNS: ждём, пока состав перестанет меняться (строк > 0, два одинаковых замера)
  async function settled(id, ms) {
    let n = -1, same = 0;
    for (let i = 0; i < ms / 120; i++) {
      const fs = PV().sq.formScope(), f = fs && PV().sq.getF(fs);
      if (f && f.id === id) { const k = (f.treatmentPlanItems || []).length; if (k > 0 && k === n) { if (++same >= 2) return f; } else same = 0; n = k; }
      await sleep(120);
    }
    return null;
  }
  // открыть план в форме SQNS: сначала не переключая вкладку (визит с несохранёнными услугами не трогаем), иначе — через вкладку плана
  async function openPlanForm(p) {
    const sq = PV().sq, tab = sq.tabScope(); if (!tab) throw new Error('Откройте карточку пациента');
    const fs0 = sq.formScope();
    if (!(fs0 && sq.getF(fs0) && sq.getF(fs0).id === p.id)) { tab.selectTreatmentPlan(p.__id__); applyRoot(tab); }
    let f = await settled(p.id, 2500);
    if (!f) { await sq.loadSqnsPlan(p); f = await settled(p.id, 6000); await V().visit.showVisitTab(); }
    if (!f) throw new Error('План не открылся в SQNS');
    try { if (sq.freshProv) await sq.freshProv(f); } catch (e) { /* остаются цифры формы */ }
    return f;
  }
  // строки плана, уже вставленные в этот визит, но визит ещё не сохранён (SQNS их пока не посчитал)
  function pendingOf() {
    const VA = V().visit, vf = VA.visitForm(), m = {}; if (!vf) return m;
    VA.visitItems(vf).forEach((it) => { if (it.treatmentPlanItemID && (it.isNew || !it.id)) m[it.treatmentPlanItemID] = (m[it.treatmentPlanItemID] || 0) + (+it.qty || 0); });
    return m;
  }
  // группы строк по этапам SQNS (как во вкладке «План»): этапы по sortOrder, строки вне этапов — «Без этапа»
  function groupsOf(f) {
    const sq = PV().sq, items = (f.treatmentPlanItems || []).filter(isSvc), st = sq.sqStages(f);
    if (!st.length) return [{ key: 'all', sid: null, name: '', n: 0, src: items }];
    const g = st.map((x, k) => ({ key: 's' + x.id, sid: x.id, name: x.name || '', n: k + 1, src: items.filter((it) => it.stageID === x.id) }));
    const loose = items.filter((it) => it.stageID == null || !st.some((x) => x.id === it.stageID));
    if (loose.length) g.push({ key: 'loose', sid: null, name: 'Без этапа', n: 0, loose: true, src: loose });
    return g;
  }
  function snap(f) {
    const sq = PV().sq, pend = pendingOf(), R = sq.splitComment(f.comment).recipe, rs = R && Array.isArray(R.stages) ? R.stages : [];
    const mk = (it) => {
      const teeth = (it.teeth || []).map(String).sort(), qty = +it.qty || 0, prov = +it.providedQty || 0, pd = pend[it.id] || 0;
      return { id: it.id, sid: +it.serviceID, name: shortName(it.name || (it.service || {}).name), code: V().plan.normCode(it.name || (it.service || {}).name || ''), teeth, qty, prov, pend: pd, rem: Math.max(0, qty - prov - pd),
        per: teeth.length && qty > 0 && qty % teeth.length === 0 && !AREA_SVC.includes(+it.serviceID) ? qty / teeth.length : 0,
        price: r2(it.price), cur: it.service && it.service.price != null ? r2(it.service.price) : null, service: it.service || null, raw: pick(it, IT_KEYS) };
    };
    const groups = groupsOf(f);
    groups.forEach((g, k) => {
      const r = g.loose ? null : rs[k];
      const fp = sq.fpItems(g.src);
      g.blocks = r && !r.ro && Array.isArray(r.blocks) && (r.fp === fp || r.fpx === fp) ? r.blocks : null;   // этап собран здесь и не правился в SQNS (или изменён при выполнении)
      g.chg = (r && r.chg) || [];
      g.items = g.src.map(mk); g.items.forEach((it) => { it.gk = g.key; it.chg = g.chg.find((c) => c.id != null && String(c.id) === String(it.id)) || null; }); delete g.src;
    });
    return { id: f.id, __id__: f.__id__, title: f.title || 'План лечения', applied: !!+f.applied, fixed: !!f.fixedPriceItems, raw: pick(f, PL_KEYS), groups };
  }

  /* ---------------- состояние ---------------- */
  let X = null;
  const blank = (client) => ({ client, on: false, plan: null, loading: null, open: {}, sel: {}, fixed: false, fon: true, pon: true, more: false, busy: false, error: '', done: null, fc: null });
  function ensure() {
    const tab = tabQuick(), cl = clientOf(tab);
    if (!X || (cl && X.client && cl !== X.client)) X = blank(cl);
    if (cl) X.client = cl;
    return tab;
  }
  const active = () => { ensure(); return !!X.on; };
  const allItems = () => (X.plan ? [].concat(...X.plan.groups.map((g) => g.items)) : []);
  const itemById = (id) => allItems().find((it) => String(it.id) === String(id)) || null;
  const groupOf = (it) => X.plan.groups.find((g) => g.items.includes(it));
  const priceOf = (it) => (X.fixed || it.cur == null ? it.price : it.cur);
  const maxTeeth = (it) => (it.per ? Math.min(it.teeth.length, Math.floor(it.rem / it.per)) : 0);
  // выбор строки по умолчанию: все зубы, если строка не начата; иначе зубы выбирает врач (SQNS не знает, какие уже сделаны)
  function defaultSel(it) {
    if (it.per && it.teeth.length) return { teeth: !it.prov && !it.pend && maxTeeth(it) >= it.teeth.length ? it.teeth.slice() : maxTeeth(it) === 1 && it.teeth.length === 1 ? it.teeth.slice() : [] };
    return { qty: it.rem };
  }
  // выбранное → строки визита: { it, g, teeth, qty, split (поделить строку плана по зубам), bad }
  function chosen() {
    const out = [];
    allItems().forEach((it) => {
      const s = X.sel[it.id]; if (!s || !it.rem) return;
      const g = groupOf(it);
      if (it.per && it.teeth.length) {
        const t = (s.teeth || []).slice().sort();
        out.push({ it, g, teeth: t, qty: it.per * t.length, split: it.teeth.length > 1 && t.length > 0 && t.length < it.teeth.length && !it.prov && !it.pend, bad: !t.length });
      } else out.push({ it, g, teeth: it.teeth.slice(), qty: Math.max(1, Math.min(+s.qty || 1, it.rem)), bad: false });
    });
    return out;
  }
  function resnap() {
    const fs = PV().sq.formScope(), f = fs && PV().sq.getF(fs);
    if (X.plan && f && f.id === X.plan.id) X.plan = snap(f); else X.plan = null;
    X.sel = {}; X.fc = null;
  }

  /* ---------------- зубная формула и план подготовки ---------------- */
  // изменения формулы — по блокам рецепта плана: блок, чья услуга на этом зубе вставляется, даёт свои изменения этого зуба
  function opsFor(C) {
    const key = JSON.stringify(C.map((c) => [c.it.id, c.teeth]));
    if (X.fc && X.fc.key === key) return X.fc.ops;
    const E = V().plan, ops = [];
    X.plan.groups.forEach((g) => {
      if (!g.blocks) return;
      const pairs = new Set(); C.filter((c) => c.g === g).forEach((c) => c.teeth.forEach((t) => pairs.add(c.it.sid + '|' + t)));
      if (!pairs.size) return;
      g.blocks.forEach((b) => {
        let st; try { st = E.stateFrom(b); } catch (e) { return; }
        if (!st || !st.scn) return;
        let lines = []; try { lines = E.withState(st, () => E.cartOf().lines) || []; } catch (e) { return; }
        const tt = new Set();
        lines.forEach((l) => (l.teeth || []).forEach((t) => { if (pairs.has(+l.id + '|' + String(t))) tt.add(String(t)); }));
        if (!tt.size) return;
        let o = []; try { o = E.withState(st, () => E.formulaOps()) || []; } catch (e) { o = []; }
        o.forEach((x) => { if (tt.has(String(x.t))) ops.push(x); });
      });
    });
    X.fc = { key, ops };
    return ops;
  }
  // сценарий блока рецепта, из которого взята строка плана (для подбора блоков дневника)
  function scnFor(c) {
    const E = V().plan; if (!c.g || !c.g.blocks) return null;
    for (const b of c.g.blocks) {
      let st; try { st = E.stateFrom(b); } catch (e) { continue; }
      if (!st || !st.scn) continue;
      let lines = []; try { lines = E.withState(st, () => E.cartOf().lines) || []; } catch (e) { continue; }
      if (lines.some((l) => +l.id === +c.it.sid && (!c.teeth.length || (l.teeth || []).some((t) => c.teeth.includes(String(t)))))) return st.scn;
    }
    return null;
  }
  // ортопедия (материал коронок, штифты) из блоков рецепта этапов, строки которых вставляются
  function orthoMaps(C) {
    const E = V().plan, out = [];
    X.plan.groups.forEach((g) => {
      if (!g.blocks || !C.some((c) => c.g === g)) return;
      g.blocks.forEach((b) => { let st; try { st = E.stateFrom(b); } catch (e) { return; } if (st && st.scn === 'ortho' && st.params && st.params.omap) out.push(st.params.omap); });
    });
    return out;
  }
  function fPlan(C) {
    const fx = V().fx, comp = fx.fComp(), j = comp && fx.fJson(comp);
    const ops = opsFor(C);
    if (!comp || !j) return { ok: false, ops, ch: [] };
    return { ok: true, comp, j, ops, ch: fx.formulaChanges(j, ops) };
  }
  const prepOk = () => !!PREP() && (!DOCS() || DOCS().allowed('prep'));
  function prepM(C) { if (!prepOk()) return []; try { return PREP().matches(C.map((c) => ({ id: c.it.sid, teeth: c.teeth })), []); } catch (e) { return []; } }

  /* ---------------- запись ---------------- */
  function findRow(sel, item) { return [...document.querySelectorAll(sel)].find((e) => { const s = scopeOf(e); return s && s.item === item; }) || null; }
  async function waitRow(sel, item) { for (let i = 0; i < 20; i++) { const r = findRow(sel, item); if (r) return r; await sleep(150); } return null; }
  // ссылка строки визита на строку плана — как у штатной вставки SQNS
  function link(NEW, it, planRaw) {
    NEW.treatmentPlanItemID = it.id;
    NEW.treatmentPlanItem = pick(it.raw, IT_KEYS);
    NEW.treatmentPlan = pick(planRaw || X.plan.raw, PL_KEYS);
  }
  // цена из плана («Зафиксировать стоимость»): serviceChanged ставит цену прайса — меняем на цену строки плана
  function setPrice(NEW, price) {
    const VA = V().visit, row = findRow('tr[ng-controller="VisitServiceItemController"]', NEW), rs = row && VA.scopeOf(row);
    NEW.sellPrice = r2(price).toFixed(2);
    if (rs) ['onPriceChange', 'onSellPriceChange', 'priceChanged', 'sellPriceChanged'].forEach((fn) => { if (typeof rs[fn] === 'function') { try { rs[fn](); } catch (e) { /* */ } } });
    const qc = rs && VA.up(rs, 'itemQtyChanged'); if (qc) { try { qc.itemQtyChanged(); } catch (e) { /* */ } }
    if (typeof NEW.sync === 'function') { try { NEW.sync(); } catch (e) { /* */ } }
    if (rs) VA.applyRoot(rs);
    return Math.abs((+NEW.sellPrice || 0) - r2(price)) < 0.005;
  }
  // строка плана с несколькими зубами, из которой делается часть зубов, → строки по зубам; план сохраняется
  // (ссылка в визите нужна на строку с номером из базы). Рецепт плана: отпечаток этапа пересчитывается, чтобы этап
  // во вкладке «План» не стал «изменён вручную».
  async function splitAndRemap(C) {
    const sq = PV().sq, tab = sq.tabScope();
    const p = sq.visiblePlans(tab).find((x) => x.id === X.plan.id); if (!p) throw new Error('План не найден в списке планов пациента');
    await sq.showPlanTab();
    const fs0 = sq.formScope();
    if (!(fs0 && sq.getF(fs0) && sq.getF(fs0).id === p.id)) { tab.selectTreatmentPlan(p.__id__); applyRoot(tab); }
    if (!(await settled(p.id, 9000))) throw new Error('План не открылся в SQNS');
    const fs = sq.formScope(), f = sq.getF(fs);
    const sp = sq.splitComment(f.comment), R = sp.recipe, prep = sq.cutPrep(f.comment).prep;
    const fpBefore = groupsOf(f).map((g) => (g.loose ? null : sq.fpItems(g.src)));
    const RSEL = '[ng-controller="ServiceTreatmentPlanItemController"]';
    for (const c of C.filter((x) => x.split)) {
      const old = (f.treatmentPlanItems || []).find((x) => x.id === c.it.id);
      if (!old || +old.providedQty > 0 || (old.teeth || []).length < 2) throw new Error('Строка плана изменилась — откройте выбор из плана заново');
      const teeth = (old.teeth || []).map(String).sort(), k = (+old.qty || 0) / teeth.length;
      if (!(k > 0) || k % 1) throw new Error('Строку плана нельзя поделить по зубам');
      const row = await waitRow(RSEL, old); if (!row) throw new Error('Строка плана не найдена на странице');
      const rs = scopeOf(row);
      const ts = up(rs, 'setTeeth'); if (ts) ts.setTeeth([teeth[0]]);   // старая строка остаётся на первом зубе
      old.qty = k;
      if (typeof rs.onQtyChange === 'function') rs.onQtyChange();
      const qc = up(rs, 'itemQtyChanged'); if (qc) qc.itemQtyChanged();
      if (typeof old.sync === 'function') { try { old.sync(); } catch (e) { /* */ } }
      applyRoot(rs);
      for (const t of teeth.slice(1)) {   // остальные зубы — новыми строками с той же ценой и скидкой
        const NEW = await sq.addPlanItem(fs, old.stageID == null ? null : old.stageID, { teeth: [t], qty: k }, old.service);
        if (Math.abs((+NEW.price || 0) - (+old.price || 0)) > 0.004) { NEW.price = old.price; if (old.priceIsChanged != null) NEW.priceIsChanged = old.priceIsChanged; }
        NEW.discount = old.discount;
        if (typeof NEW.sync === 'function') { try { NEW.sync('discount'); } catch (e) { /* */ } }
      }
    }
    if (R && Array.isArray(R.stages)) {
      let ch = false;
      groupsOf(f).forEach((g, k) => { const r = R.stages[k]; if (g.loose || !r || r.ro) return; const nf = sq.fpItems(g.src);
        if (r.fp === fpBefore[k] && nf !== r.fp) { r.fp = nf; ch = true; } else if (r.fpx && r.fpx === fpBefore[k] && nf !== r.fpx) { r.fpx = nf; ch = true; } });
      if (ch) f.comment = sq.joinComment(sp.user, R) + (prep ? '\n' + prep : '');
    }
    if (fs.$emit) fs.$emit('formSetChanged', true);
    applyRoot(fs);
    try { await sq.savePlan(fs); }
    catch (e) { throw new Error('План не сохранился (' + msg(e) + '). Проверьте план на вкладке «Планы лечения» SQNS — в визит ничего не добавлено'); }
    const f2 = sq.getF(sq.formScope() || fs);
    X.plan = snap(f2);
    // выбранное → строки нового плана: поделённые — по строке на зуб, остальные — те же строки
    const used = new Set(), out = [];
    C.forEach((c) => {
      const g2 = X.plan.groups.find((g) => g.key === c.g.key) || X.plan.groups[0];
      if (!c.split) { const it2 = itemById(c.it.id); if (!it2) throw new Error('Строка плана пропала после сохранения'); out.push(Object.assign({}, c, { it: it2, g: groupOf(it2) })); return; }
      c.teeth.forEach((t) => {
        const it2 = g2.items.find((x) => !used.has(x.id) && x.sid === c.it.sid && x.teeth.length === 1 && x.teeth[0] === t && x.qty === c.it.per && x.rem > 0);
        if (!it2) throw new Error('После деления строки плана не нашёл строку зуба ' + t);
        used.add(it2.id); out.push({ it: it2, g: g2, teeth: [t], qty: it2.qty, split: false, bad: false });
      });
    });
    return out;
  }
  async function doInsert(API) {
    const C0 = chosen();
    if (X.busy || !C0.length || C0.some((c) => c.bad)) return;
    X.busy = true; X.error = ''; API.rerender();
    const created = [], VA = V().visit, fx = V().fx;
    let vf = VA.visitForm();
    try {
      if (!vf) throw new Error('Визит не открыт: откройте визит пациента на вкладке «История болезни»');
      const C = C0.some((c) => c.split) ? await splitAndRemap(C0) : C0;
      await VA.showVisitTab();
      if (VA.visitForm() !== vf) throw new Error('Визит сменился');
      const PM = X.pon ? prepM(C) : [];
      const F = X.fon ? fPlan(C) : null;
      let priceWarn = 0;
      for (const c of C) {
        if (VA.visitForm() !== vf) throw new Error('Визит сменился');
        if (!c.it.service) throw new Error('В строке плана нет услуги: ' + c.it.name);
        const NEW = await VA.addOne(vf, { teeth: c.teeth, qty: c.qty }, c.it.service);
        created.push(NEW);
        link(NEW, c.it);
        if (VA.tagScn) { try { VA.tagScn(NEW, scnFor(c)); } catch (e) { /* */ } }
        if (X.fixed && Math.abs((+NEW.sellPrice || 0) - c.it.price) > 0.004 && !setPrice(NEW, c.it.price)) priceWarn++;
        if (typeof NEW.sync === 'function') { try { NEW.sync(); } catch (e) { /* */ } }
      }
      applyRoot(vf);
      const d = X.done = { rows: created, vf, n: created.length, priceWarn, plan: X.plan.title, split: C0.some((c) => c.split) };
      let fMsg = '';
      if (F && F.ok && F.ch.length) {
        try { fx.applyChanges(F.comp, F.ch); d.fch = F.ch; d.fComp = F.comp; d.fText = fx.changesText(F.j, F.ch, API); fMsg = ', зубная формула обновлена';
          d.omaps = orthoMaps(C); }
        catch (e) { fMsg = '. Формулу обновить не удалось'; }
      }
      if (priceWarn) {
        X.error = 'Проверьте цены из плана и сохраните визит в SQNS.';
      } else {
        X.saving = true; d.saveAttempted = true; API.rerender();
        const result = await VA.saveAdded(vf, created);
        d.rows = result.rows; d.vf = result.vf; X.error = result.warning;
        if (!X.error && d.fch) V().tableSync(API, d, d.omaps);
      }
      API.toast(X.error || ('Визит сохранён. Добавлено из плана: ' + created.length + fMsg), X.error ? 'warn' : 'ok');
      if (!X.error && PM.length && prepOk()) {
        d.pmark = { busy: true };
        PREP().mark(PM, API).then((r) => { d.pmark = r; if (X && X.done === d) API.rerender(); });
      }
    } catch (e) {
      X.error = msg(e);
      if (created.length) X.done = { rows: created, vf: vf || VA.visitForm(), n: created.length, partial: true, plan: X.plan && X.plan.title };
      API.toast('Ошибка: ' + X.error, 'bad');
    }
    X.saving = false; X.busy = false; API.rebuild(); API.rerender();
  }
  async function doUndo(API) {
    const d = X.done; if (X.busy || !d || !d.rows.length) return;
    const VA = V().visit, vf = d.vf, fx = V().fx;
    try { VA.removeAdded(vf, d.rows); }
    catch (e) { X.error = msg(e); API.rerender(); return; }
    X.busy = true; X.saving = true; API.rerender();
    let fMsg = '';
    if (d.fch && d.fch.length) {
      const comp = d.fComp && !d.fComp.$$destroyed ? d.fComp : fx.fComp();
      try { if (!comp) throw new Error('нет формулы'); fx.applyChanges(comp, fx.invert(d.fch)); fMsg = ', изменения формулы отменены';
        const FM = globalThis.SQNSMZ_FORMULA; if (FM && FM.forget) FM.forget(d.omaps); }
      catch (e) { fMsg = '. Формулу вернуть не удалось — проверьте её вручную'; }
    }
    if (d.pmark && d.pmark.marks && prepOk()) PREP().unmark(d.pmark).then(() => API.toast('Отметки плана подготовки сняты', 'ok')).catch((e) => API.toast('План подготовки: снимите отметки вручную (' + msg(e) + ')', 'warn'));
    const saved = !d.saveAttempted || await VA.saveVisit(vf);
    if (saved && d.fch) V().tableSync(API, null, []);
    X.error = saved ? '' : VA.saveWarning;
    X.saving = false; X.busy = false; X.done = null; resnap(); API.rebuild(); API.rerender();
    API.toast(saved ? (d.saveAttempted ? 'Отмена сохранена в визите' : 'Добавленные строки удалены из формы визита') + fMsg + (d.split ? '. Деление строк плана по зубам остаётся' : '') : VA.saveWarning, saved ? 'ok' : 'warn');
  }

  /* ---------------- блок плана «частично» (через сценарий «Услуг») ---------------- */
  // блок рецепта этапа: его строки (услуги), зубы, какие зубы ещё не оказаны
  function blockInfo(g, bi) {
    g._bi = g._bi || {};
    if (g._bi[bi]) return g._bi[bi];
    const E = V().plan;
    let st; try { st = E.stateFrom(g.blocks[bi]); } catch (e) { return null; }
    const sc = E.scnById(st.scn); if (!sc) return null;
    let lines = []; try { lines = V().visit.lines(st) || []; } catch (e) { lines = []; }
    const sids = new Set(lines.map((l) => +l.id)), teeth = (st.teeth || []).map(String).sort();
    const remaining = teeth.filter((t) => { const its = g.items.filter((it) => sids.has(it.sid) && it.teeth.includes(t)); return !its.length || its.some((it) => it.rem > 0); });
    g._bi[bi] = { title: sc.title, teeth, remaining, done: teeth.filter((t) => !remaining.includes(t)), anyRem: g.items.some((it) => sids.has(it.sid) && it.rem > 0) };
    return g._bi[bi];
  }
  function startBlock(API, key, bi) {
    const g = X.plan && X.plan.groups.find((x) => x.key === key), I = g && blockInfo(g, bi); if (!I) return;
    const st = V().plan.stateFrom(g.blocks[bi]);
    if (I.remaining.length && I.remaining.length < I.teeth.length) { st.teeth = I.remaining.slice(); V().visit.refresh(st); }   // оказанные зубы убираются, анестезия и т. п. пересчитываются
    V().visit.enterLinked(st, { planId: X.plan.id, planTitle: X.plan.title, gkey: g.key, stage: g.n ? 'Этап ' + g.n : g.loose ? 'Без этапа' : '', block: I.title, done: I.done, fixed: X.fixed });
    X.on = false; X.sel = {}; API.rerender();
  }
  // строки сценария → строки плана этапа. Строка с несколькими зубами, если в плане они отдельными строками,
  // уходит в визит строками по зубу. Строка плана с несколькими зубами, из которой берётся часть, — в split
  // (её нужно поделить в плане). Нет подходящей строки плана — «сверх плана» (без привязки).
  function allocSync(items, L, opt) {
    opt = opt || {};
    const left = new Map(items.map((it) => [it, it.rem])), split = new Set(), res = new Map(), homes = new Set(), bump = new Map(), info = new Map();
    const key = (l) => l.__src || l;
    const push = (l, e) => { (res.get(key(l)) || res.set(key(l), []).get(key(l))).push(e); };
    const take = (l, c) => {
      if (c) {
        const lq = +l.qty || 0, lf = Math.max(0, left.get(c));
        // врач сделал больше, чем в плане (4 канала вместо 3): строка плана получит новое количество
        if (opt.repl && lq > lf && c.teeth.length <= Math.max(1, (l.teeth || []).length)) { const nq = (bump.get(c) || c.qty) + (lq - lf); bump.set(c, nq); info.set(key(l), 'в плане станет × ' + nq + ' (было × ' + c.qty + ')'); }
        left.set(c, left.get(c) - lq); homes.add(c.gk);
      }
      push(l, { line: l, item: c || null }); return !!c;
    };
    const withTeeth = (L || []).filter((l) => (l.teeth || []).length), noTeeth = (L || []).filter((l) => !(l.teeth || []).length);
    // сначала зубные строки: по ним видно, к какому этапу относится работа
    withTeeth.forEach((l) => {
      const teeth = (l.teeth || []).map(String).sort(), cands = items.filter((it) => it.sid === +l.id && left.get(it) > 0);
      const exact = cands.find((it) => it.teeth.length === teeth.length && teeth.every((t) => it.teeth.includes(t)));
      if (exact) { take(l, exact); return; }
      const parts = teeth.length > 1 && (+l.qty || 0) % teeth.length === 0 && !AREA_SVC.includes(+l.id) ? teeth.map((t) => Object.assign({}, l, { teeth: [t], qty: l.qty / teeth.length, __src: l })) : [l];
      parts.forEach((pl) => {
        const pt = pl.teeth.map(String);
        const c = cands.find((it) => left.get(it) > 0 && it.teeth.length === pt.length && pt.every((t) => it.teeth.includes(t)))
          || cands.find((it) => left.get(it) > 0 && pt.every((t) => it.teeth.includes(t)));
        if (c && c.teeth.length > pt.length && !c.prov && !c.pend && c.per) split.add(c.id);
        take(pl, c);
      });
    });
    // строки «на визит» (приём, анестезия, швы) — к строкам того же этапа, если он понятен
    noTeeth.forEach((l) => {
      const cands = items.filter((it) => it.sid === +l.id && left.get(it) > 0 && !it.teeth.length);
      const c = cands.find((it) => homes.has(it.gk)) || cands[0] || null;
      take(l, c);
    });
    // замена: врач поменял услугу в блоке плана (класс пломбы, число каналов, вид анестезии) — строка визита без пары
    // встаёт на место невыполненной строки плана с теми же зубами и похожим кодом (общие первые 3 части кода);
    // строка плана потом меняется на сделанную услугу, этап закрывается
    const repl = [];
    if (opt.repl) {
      const free = (it) => it.rem > 0 && left.get(it) === it.rem && !it.prov && !it.pend;
      const sig = (a) => (a || []).map(String).sort().join('.');
      (L || []).forEach((l) => (res.get(l) || []).forEach((e) => {
        if (e.item) return;
        const code = codeParts(e.line.code), ts = sig(e.line.teeth);
        let best = null, bs = 0, bc = 0;
        items.forEach((it) => {
          if (!free(it) || sig(it.teeth) !== ts || it.sid === +e.line.id) return;
          const c2 = codeParts(it.code), n = segMatch(code, c2), ch = charMatch(e.line.code, it.code);
          if (n >= 3 && (n > bs || (n === bs && ch > bc))) { best = it; bs = n; bc = ch; }
        });
        if (!best) return;
        e.item = best; e.repl = true; left.set(best, 0); homes.add(best.gk);
        repl.push({ item: best, line: e.line });
        info.set(l, 'заменит в плане «' + best.name + '»');
      }));
    }
    // по зубам, с которыми работают сейчас, в блоке плана остаётся невыполненное
    const work = new Set(); (L || []).forEach((l) => (l.teeth || []).forEach((t) => work.add(String(t))));
    const rest = opt.repl ? items.filter((it) => it.rem > 0 && left.get(it) === it.rem && !it.prov && !it.pend && it.teeth.length && it.teeth.every((t) => work.has(t))) : [];
    const st = new Map(), out = [];
    (L || []).forEach((l) => {
      const E2 = res.get(l) || [];
      const ss = [...new Set(E2.map((e) => (!e.item ? 'extra' : e.repl || bump.has(e.item) ? 'repl' : 'plan')))];
      st.set(l, ss.length === 1 ? ss[0] : ss.includes('extra') ? 'part' : 'repl');
      E2.forEach((e) => { if (e.line.__src) { e.line = Object.assign({}, e.line); delete e.line.__src; } out.push(e); });
    });
    st.info = info; st.rest = rest;
    return { entries: out, split, status: st, repl, bump: [...bump].map(([item, qty]) => ({ item, qty })), rest };
  }
  const codeParts = (c) => String(c || '').split('.').filter(Boolean);
  const segMatch = (a, b) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
  const charMatch = (a, b) => { a = String(a || ''); b = String(b || ''); let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
  // строки этапа блока; для позиции подготовки (gkey null) — строки всего плана
  const groupFor = (P, LK) => {
    if (LK.gkey != null) return P.groups.find((g) => g.key === LK.gkey) || null;
    if (LK.si != null) { const g = P.groups.filter((x) => !x.loose)[LK.si]; if (g) return g; }   // позиция подготовки — этап блока плана
    return { key: null, items: [].concat(...P.groups.map((g) => g.items)) };
  };
  const replOk = (LK) => !!LK && (LK.block || LK.si != null);
  function curGroup(LK) {
    const fs = PV().sq.formScope(), f = fs && PV().sq.getF(fs);
    const P = f && f.id === LK.planId ? snap(f) : X && X.plan && X.plan.id === LK.planId ? X.plan : null;
    return P ? groupFor(P, LK) : null;
  }
  // для корзины «Услуг»: строка → 'plan' / 'extra' / 'part'
  function preview(LK, L) { const g = curGroup(LK); if (!g) return null; return allocSync(g.items, L, { repl: replOk(LK) }).status; }
  // перед добавлением: свежий план, при необходимости — деление строк плана по зубам (план сохраняется)
  async function allocate(LK, L) {
    ensure();
    const p = plansOf(tabQuick()).find((x) => x.id === LK.planId); if (!p) throw new Error('План лечения не найден в списке планов пациента');
    X.plan = snap(await openPlanForm(p));
    let g = groupFor(X.plan, LK); if (!g) throw new Error('Этап плана не найден — откройте блок из плана заново');
    const opt = { repl: replOk(LK) };
    let A = allocSync(g.items, L, opt);
    if (A.split.size) {
      await splitAndRemap([...A.split].map((id) => { const it = g.items.find((x) => x.id === id); return { it, g: groupOf(it), teeth: it.teeth.slice(0, 1), qty: it.per, split: true, bad: false }; }));
      g = groupFor(X.plan, LK); A = allocSync(g.items, L, opt);
    }
    // изменения при выполнении: строки плана меняются на сделанные услуги (кол-во; лишнее — по выбору врача убирается),
    // план сохраняется, строки визита привязываются уже к изменённым строкам — этап закрывается целиком
    if (A.repl.length || A.bump.length || (LK.dropRest && A.rest.length)) {
      await execChange(A, LK);
      g = groupFor(X.plan, LK); if (!g) throw new Error('Этап плана не найден после изменения плана');
      A = allocSync(g.items, L, opt);
    }
    LK.raw = X.plan.raw;
    return A.entries;
  }
  const today = () => { const d = new Date(), p2 = (n) => String(n).padStart(2, '0'); return p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + d.getFullYear(); };
  // строки плана → сделанные услуги. Отметка «изменено при выполнении» — в рецепте этапа (chg), отпечаток после
  // изменения — fpx: этап во вкладке «План» показывается по строкам SQNS с жёлтой отметкой, а не «изменён вручную»
  async function execChange(A, LK) {
    const sq = PV().sq, tab = sq.tabScope();
    const p = sq.visiblePlans(tab).find((x) => x.id === X.plan.id); if (!p) throw new Error('План не найден в списке планов пациента');
    await sq.showPlanTab();
    const fs0 = sq.formScope();
    if (!(fs0 && sq.getF(fs0) && sq.getF(fs0).id === p.id)) { tab.selectTreatmentPlan(p.__id__); applyRoot(tab); }
    if (!(await settled(p.id, 9000))) throw new Error('План не открылся в SQNS');
    const fs = sq.formScope(), f = sq.getF(fs);
    const sp = sq.splitComment(f.comment), R = sp.recipe, prep = sq.cutPrep(f.comment).prep;
    const G0 = groupsOf(f), fpBefore = G0.map((g) => (g.loose ? null : sq.fpItems(g.src))), gi = {};
    G0.forEach((g, k) => g.src.forEach((it) => { gi[String(it.id)] = k; }));
    const RSEL = '[ng-controller="ServiceTreatmentPlanItemController"]', chg = [], d = today();
    const byId = (id) => (f.treatmentPlanItems || []).find((x) => String(x.id) === String(id));
    const rowOf = async (it) => { const row = await waitRow(RSEL, it); if (!row) throw new Error('Строка плана не найдена на странице'); return scopeOf(row); };
    const setQty = (rs, it, q) => { it.qty = q; if (typeof rs.onQtyChange === 'function') rs.onQtyChange(); const qc = up(rs, 'itemQtyChanged'); if (qc) qc.itemQtyChanged(); if (typeof it.sync === 'function') { try { it.sync(); } catch (e) { /* */ } } };
    for (const r of A.repl) {
      const old = byId(r.item.id); if (!old || +old.providedQty > 0) throw new Error('Строка плана изменилась — откройте блок заново');
      const rec = await V().plan.loadCard(+r.line.id); if (!rec) throw new Error('Не нашёл в SQNS услугу ' + (r.line.code || r.line.id));
      const rs = await rowOf(old), teeth = (old.teeth || []).map(String).sort(), disc = old.discount, stg = old.stageID, was = shortName(old.name || (old.service || {}).name);
      rs.serviceChanged(rec); applyRoot(rs);
      if (old.stageID !== stg) old.stageID = stg;
      if (teeth.length) { const ts = up(rs, 'setTeeth'); if (ts) ts.setTeeth(teeth); }
      setQty(rs, old, +r.line.qty || 1);
      if (disc != null) { old.discount = disc; if (typeof old.sync === 'function') { try { old.sync('discount'); } catch (e) { /* */ } } }
      applyRoot(rs);
      chg.push({ id: old.id, g: gi[String(old.id)], t: teeth, was, now: shortName(old.name || rec.name), d });
    }
    for (const b of A.bump) {
      const old = byId(b.item.id); if (!old) continue;
      const rs = await rowOf(old), q0 = +old.qty || 0; setQty(rs, old, b.qty); applyRoot(rs);
      chg.push({ id: old.id, g: gi[String(old.id)], t: (old.teeth || []).map(String), was: shortName(old.name) + ' × ' + q0, now: '× ' + b.qty, d });
    }
    if (LK.dropRest) for (const it of A.rest) {
      const old = byId(it.id); if (!old || +old.providedQty > 0 || (old.visitInfo || []).length) continue;
      chg.push({ id: null, g: gi[String(old.id)], t: (old.teeth || []).map(String), was: shortName(old.name), now: 'убрано из плана', d });
      fs.removeTreatmentPlanItemRow(old);
    }
    applyRoot(fs);
    if (R && Array.isArray(R.stages)) {
      groupsOf(f).forEach((g, k) => {
        const r = R.stages[k]; if (g.loose || !r || r.ro) return;
        const nf = sq.fpItems(g.src), mine = chg.filter((c) => c.g === k);
        if (nf !== fpBefore[k] && (r.fp === fpBefore[k] || r.fpx === fpBefore[k])) r.fpx = nf;
        if (mine.length) r.chg = (r.chg || []).concat(mine.map((c) => { const o = Object.assign({}, c); delete o.g; return o; }));
      });
      f.comment = sq.joinComment(sp.user, R) + (prep ? '\n' + prep : '');
    }
    if (fs.$emit) fs.$emit('formSetChanged', true);
    applyRoot(fs);
    try { await sq.savePlan(fs); }
    catch (e) { throw new Error('План не сохранился (' + msg(e) + '). Проверьте план на вкладке «Планы лечения» SQNS — в визит ничего не добавлено'); }
    X.plan = snap(sq.getF(sq.formScope() || fs));
    LK.dropRest = false;
  }
  // строка визита из блока → ссылка на строку плана (+ цена из плана, если включено)
  function linkLine(NEW, it, LK) {
    link(NEW, it, LK && LK.raw);
    if (LK && LK.fixed && Math.abs((+NEW.sellPrice || 0) - it.price) > 0.004 && !setPrice(NEW, it.price)) return false;
    if (typeof NEW.sync === 'function') { try { NEW.sync(); } catch (e) { /* */ } }
    return true;
  }
  function banner(LK, API) {
    return '<div class="px-bn"><div class="px-bh"><span class="px-bt">🧩 Из плана «<b>' + esc(LK.planTitle) + '</b>»</span><button class="link" data-pxlk="back">К плану</button><button class="link" data-pxlk="off">Без привязки</button></div>' +
      '<div class="hint">' + (LK.prep ? 'Позиция плана подготовки' + (LK.block ? ' · блок «' + esc(LK.block) + '» как в плане' : '') : esc((LK.stage ? LK.stage + ' · ' : '') + 'блок «' + LK.block + '»') + (LK.done && LK.done.length ? ' · уже оказано: ' + esc(LK.done.map((t) => API.fmtTooth(t)).join(', ')) : '')) +
      (LK.prep && !LK.block ? '. Строки привяжутся к плану; то, чего в нём нет, — вне плана лечения.' : '. Строки привяжутся к плану. Поменяли услугу (класс пломбы, каналы) — строка плана заменится на сделанную, этап закроется.') + '</div>' +
      '<div class="px-fx"><button class="tg ' + (LK.fixed ? 'on' : '') + '" data-pxlk="fixed" id="pxlfx"></button><label for="pxlfx">Цены из плана</label><span class="hint">' + (LK.fixed ? 'как на момент плана' : 'по текущему прайсу') + '</span></div></div>';
  }

  /* ---------------- рендер ---------------- */
  const CSS = `
  .px-strip{display:flex;align-items:center;gap:8px;background:#eef2ff;border:1.5px solid #c7d2fe;border-radius:14px;padding:8px 10px;margin:0 0 12px}
  .px-srow{display:flex;align-items:center;gap:8px;min-width:0}
  .px-pp{margin-top:8px;padding-top:8px;border-top:1px dashed #c7d2fe} .px-pph{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:800;color:#9a3412} .px-pph .sp{flex:1}
  .px-pp .pp-chips{margin-top:6px}
  .px-strip .px-si{font-size:17px} .px-strip .px-stt{flex:1;min-width:0;font-size:12.5px;font-weight:700;color:#3730a3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .px-sb2{border:0;background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff;border-radius:10px;padding:7px 12px;font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap}
  .px-sb2:hover{filter:brightness(1.07)}
  .px-ph{display:flex;align-items:center;gap:8px} .px-ph b{flex:1;min-width:0;font-size:13.5px;color:#0f172a}
  .px-fx{display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap} .px-fx label{font-size:12.5px;color:#334155;font-weight:600;cursor:pointer} .px-fx .hint{margin:0}
  .px-st{border:1.5px solid #e2e8f0;border-radius:14px;background:#fff;margin:8px 0;overflow:hidden}
  .px-st.open{border-color:#a5b4fc} .px-st.done{background:#f8fafc}
  .px-sh{display:flex;align-items:center;gap:8px;padding:9px 12px;cursor:pointer} .px-sh:hover{background:#fafbff}
  .px-sh .pl-pt{flex:1;min-width:0} .px-sh b{display:block;font-size:13px;color:#0f172a;line-height:1.35} .px-st.done .px-sh b{color:#64748b}
  .px-sh .pl-pn{font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:#6366f1;font-weight:800}
  .px-cnt{font-size:12px;font-weight:800;color:#475569;white-space:nowrap} .px-cv{color:#94a3b8;font-size:12px}
  .px-sb{padding:2px 12px 10px;border-top:1px dashed #e2e8f0}
  .px-all{display:flex;gap:4px;align-items:center;justify-content:flex-end;font-size:12px;color:#94a3b8;margin:4px 0}
  .px-r{display:flex;align-items:flex-start;gap:9px;padding:8px 2px;border-bottom:1px dashed #e2e8f0} .px-r:last-child{border:0}
  .px-r.dis{opacity:.6}
  .px-ck{flex:none;width:24px;height:24px;border-radius:8px;border:2px solid #cbd5e1;background:#fff;color:#fff;font-size:14px;font-weight:900;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;margin-top:1px}
  .px-ck:hover:not(:disabled){border-color:#6366f1} .px-ck.on{background:#6366f1;border-color:#6366f1} .px-ck.ok{background:#22c55e;border-color:#22c55e} .px-ck:disabled{cursor:default}
  .px-rt{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px} .px-n{font-size:12.5px;color:#0f172a;line-height:1.35}
  .px-tt{display:flex;flex-wrap:wrap;gap:4px} .px-tt button.tchip{cursor:pointer;opacity:.55} .px-tt button.tchip.on{opacity:1;background:#e0e7ff;border-color:#818cf8;color:#3730a3}
  .px-rt small{font-size:11.5px;color:#64748b} .px-rt small.ok{color:#15803d;font-weight:600} .px-rt small.px-chg,.px-chg{color:#92400e;background:#fef3c7;border-radius:6px;padding:1px 6px;font-weight:600;align-self:flex-start}
  .px-rest{margin-top:8px;padding:8px 10px;border-radius:10px;background:#fffbeb;border:1px solid #fcd34d;font-size:12.5px;color:#78350f} .px-rest .px-fx{margin-top:6px}
  .px-rr{display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:none}
  .px-pr{font-size:12.5px;font-weight:700;color:#334155;white-space:nowrap}
  .px-bl{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:8px 12px 2px;border-top:1px dashed #e2e8f0} .px-blt{font-size:11.5px;color:#64748b;font-weight:700;margin-right:2px}
  .px-bb{border:1.5px solid #c7d2fe;background:#f5f7ff;color:#3730a3;border-radius:9px;padding:5px 9px;font-size:12px;font-weight:700;cursor:pointer} .px-bb:hover:not(:disabled){background:#e0e7ff} .px-bb:disabled{opacity:.5;cursor:default}
  .px-bn{background:#eef2ff;border:1.5px solid #a5b4fc;border-radius:14px;padding:9px 11px;margin:0 0 12px}
  .px-bh{display:flex;align-items:center;gap:6px;font-size:12.5px;color:#3730a3;font-weight:700} .px-bh b{color:#1e1b4b}
  .px-bt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .px-bh .link{white-space:nowrap;flex:none}
  .px-bn .hint{margin:4px 0 0} .px-bn .px-fx{margin-top:6px}
  .px-sum{display:flex;justify-content:space-between;font-weight:800;font-size:13.5px;padding:4px 2px}
  `;
  // плашка над «Что делаем»; inner — позиции плана подготовки, если она в этом же активном плане (одна общая плашка)
  function strip(inner) {
    const tab = ensure(); if (!tab) return '';
    const L = plansOf(tab); if (!L.length) return '';
    const act = L.filter((p) => +p.applied);
    const t = act.length === 1 ? 'Активный план: «' + (act[0].title || 'без названия') + '»' : act.length ? 'Активных планов: ' + act.length : 'Планов лечения: ' + L.length;
    const row = '<div class="px-srow"><span class="px-si">📋</span><span class="px-stt" title="' + esc(t) + '">' + esc(t) + '</span><button class="px-sb2" data-pxopen="1">Из плана ▸</button></div>';
    if (!inner) return '<div class="px-strip">' + row + '</div>';
    return '<div class="px-strip"><div style="flex:1;min-width:0">' + row + '<div class="px-pp"><div class="px-pph">🗂 Подготовка<span class="sp"></span><button class="link" data-prepopen="1">Открыть</button></div>' + inner + '</div></div></div>';
  }
  // строка «План» общей шапки пациента во вкладке «Услуги»
  function stripRow() {
    const tab = ensure(); if (!tab) return '';
    const L = plansOf(tab); if (!L.length) return '';
    const act = L.filter((p) => +p.applied);
    const t = act.length === 1 ? '«' + (act[0].title || 'без названия') + '»' : act.length ? 'активных: ' + act.length : 'планов: ' + L.length + ', активного нет';
    return '<div class="ph-r"><div class="ph-h"><span class="ph-i">📋</span><b>План</b><span class="ph-t" title="' + esc(t) + '">' + esc(t) + '</span><span class="sp"></span><button class="px-sb2" data-pxopen="1">Из плана ▸</button></div></div>';
  }
  // id активного плана в плашке (если он один)
  function stripPlan() { const tab = ensure(), act = plansOf(tab).filter((p) => +p.applied); return act.length === 1 ? act[0].id : null; }
  // позиция плана подготовки, которая хранится в плане лечения: строки привязываются к любому этапу этого плана
  function prepLink(id) {
    const p = plansOf(tabQuick()).find((x) => x.id === id); if (!p) return null;
    return { planId: p.id, planTitle: p.title || 'План лечения', gkey: null, stage: '', block: '', done: [], fixed: !!p.fixedPriceItems, prep: true };
  }
  // позиция подготовки → блок рецепта плана лечения, в котором она запланирована (по услугам вида и зубам):
  // сценарий открывается с теми же настройками, что в плане (кость, мембрана, швы…). key — какой это блок.
  // trim — блок можно сузить до зубов позиции (основные зубы блока и есть зубы позиции); синус-лифт,
  // костная пластика и вложенные части (имплантаты внутри синус-лифта) открываются как в плане.
  const MAIN_SCN = { caries: ['caries'], endo: ['pulpitis', 'periodontitis', 'recalc', 'obturation'], reendo: ['periodontitis', 'pulpitis', 'recalc', 'obturation'], ext: ['extraction'], impl: ['implant'] };
  function prepBlock(planId, k, teeth) {
    const sq = PV() && PV().sq, K = PREP() && PREP().KINDS && PREP().KINDS[k]; if (!sq || !K) return null;
    const ids = new Set([].concat(K.done || [], K.prog || []).map(Number)); if (!ids.size) return null;
    let c = null;
    const fs = sq.formScope(), f = fs && sq.getF(fs);
    if (f && f.id === planId) c = f.comment;
    if (c == null) { const p = plansOf(tabQuick()).find((x) => x.id === planId); if (!p) return null; c = p.comment; }
    let R = null; try { R = sq.splitComment(c).recipe; } catch (e) { R = null; }
    if (!R || !Array.isArray(R.stages)) return null;
    const E = V().plan, T = (teeth || []).map(String);
    let best = null;
    R.stages.forEach((s, si) => (s.blocks || []).forEach((b, bi) => {
      let st; try { st = E.stateFrom(b); } catch (e) { return; }
      if (!st || !st.scn) return;
      let L = []; try { L = V().visit.lines(st) || []; } catch (e) { return; }
      const hit = L.filter((l) => ids.has(+l.id) && (!T.length || (l.teeth || []).map(String).some((t) => T.includes(t))));
      if (!hit.length) return;
      const ov = T.filter((t) => hit.some((l) => (l.teeth || []).map(String).includes(t))).length;
      if (!best || ov > best.ov) best = { key: planId + ':' + si + ':' + bi, json: b, scn: st.scn, ov, trim: (MAIN_SCN[k] || []).includes(st.scn) };
    }));
    return best ? { key: best.key, json: best.json, scn: best.scn, trim: best.trim, si: +best.key.split(':')[1] } : null;
  }
  function planBtn(p) {
    return '<button class="pl-plan" data-pxp="' + esc(p.__id__) + '"' + (X.busy ? ' disabled' : '') + '><span class="pl-pt"><b>' + esc(p.title || 'Без названия') + '</b><small>' + esc(p.dateFormatted || '') + '</small></span>' +
      (+p.applied ? badge('ok', 'активный') : '') + (X.loading === p.id ? '<span class="hint">⏳ открываю…</span>' : '<span class="pl-ps">' + rub(+p.totalPrice || 0) + '</span>') + '</button>';
  }
  function rowH(it, API) {
    const s = X.sel[it.id], on = !!s, full = it.prov >= it.qty && it.qty > 0, dis = !it.rem;
    const st = [];
    if (it.prov) st.push('оказано ' + it.prov + ' из ' + it.qty);
    if (it.pend) st.push('в этом визите ' + it.pend);
    if (it.rem && (it.prov || it.pend)) st.push('осталось ' + it.rem);
    let teeth = '';
    if (it.teeth.length) {
      if (on && it.per && it.teeth.length > 1) teeth = '<div class="px-tt">' + it.teeth.map((t) => '<button class="tchip' + ((s.teeth || []).includes(t) ? ' on' : '') + '" data-pxt="' + esc(it.id) + '|' + t + '" title="Зуб ' + esc(API.fmtTooth(t)) + '">' + esc(API.fmtTooth(t)) + '</button>').join('') + '</div>';
      else teeth = '<div class="px-tt">' + it.teeth.map((t) => '<span class="tchip">' + esc(API.fmtTooth(t)) + '</span>').join('') + '</div>';
    }
    let q = it.rem || it.qty, need = '';
    if (on && it.per && it.teeth.length) { q = it.per * (s.teeth || []).length; if (!(s.teeth || []).length) need = badge('bad', it.prov || it.pend ? 'отметьте зуб, который делаете' : 'выберите зубы'); }
    else if (on) q = Math.max(1, Math.min(+s.qty || 1, it.rem));
    const qty = on && !(it.per && it.teeth.length) && it.rem > 1 ? '<div class="cnt"><button data-pxq="' + esc(it.id) + '" data-d="-1">−</button><b>' + q + '</b><button data-pxq="' + esc(it.id) + '" data-d="1">+</button><span>из ' + it.rem + '</span></div>' : '';
    const pr = priceOf(it), diff = it.cur != null && Math.abs(it.cur - it.price) > 0.004;
    return '<div class="px-r' + (dis ? ' dis' : '') + '"><button class="px-ck' + (full ? ' ok' : on ? ' on' : '') + '" data-pxck="' + esc(it.id) + '"' + (dis || X.busy ? ' disabled' : '') + ' title="' + (dis ? (full ? 'Оказано' : 'Уже в визите') : on ? 'Убрать' : 'Добавить в визит') + '">' + (full || on ? '✓' : '') + '</button>' +
      '<div class="px-rt"><span class="px-n">' + esc(it.name) + '</span>' + teeth + (st.length ? '<small class="' + (full ? 'ok' : '') + '">' + esc(st.join(' · ')) + '</small>' : '') + need +
      (diff ? '<small>в плане ' + rub(it.price) + ' · по прайсу ' + rub(it.cur) + '</small>' : '') +
      (it.chg ? '<small class="px-chg">изменено при выполнении ' + esc(it.chg.d || '') + ': было «' + esc(it.chg.was) + '»</small>' : '') + '</div>' +
      '<div class="px-rr">' + qty + '<span class="px-pr">' + (on || !dis ? (q !== 1 ? '× ' + q + ' · ' : '') + rub(pr * q) : '') + '</span></div></div>';
  }
  function groupH(g, API) {
    const n = g.items.length, full = g.items.filter((it) => it.qty > 0 && it.prov >= it.qty).length, allDone = n > 0 && full === n;
    const hasRem = g.items.some((it) => it.rem > 0), anySel = g.items.some((it) => X.sel[it.id]);
    const open = !!X.open[g.key];
    let h = '<div class="px-st' + (open ? ' open' : '') + (allDone ? ' done' : '') + '"><div class="px-sh" data-pxs="' + esc(g.key) + '"><div class="pl-pt"><div class="pl-pn">' + (g.n ? 'Этап ' + g.n : g.loose ? 'Без этапа' : 'План') + '</div><b>' + esc(g.name || X.plan.title) + '</b></div>' +
      (allDone ? badge('ok', '✓ выполнен') : '<span class="px-cnt">' + (anySel ? '✓ ' + g.items.filter((it) => X.sel[it.id]).length + ' · ' : '') + 'оказано ' + full + ' / ' + n + '</span>') + '<span class="px-cv">' + (open ? '▴' : '▾') + '</span></div>';
    if (open && g.blocks && g.blocks.length) {
      h += '<div class="px-bl"><span class="px-blt">Частично — через шаблон:</span>' + g.blocks.map((b, bi) => {
        const I = blockInfo(g, bi); if (!I) return '';
        return '<button class="px-bb" data-pxb="' + esc(g.key) + '|' + bi + '"' + (I.anyRem && !X.busy ? '' : ' disabled') + ' title="' + esc(I.anyRem ? 'Открыть блок в «Услугах»: можно убрать зубы, добавить своё — анестезия и швы пересчитаются, строки привяжутся к плану' : 'Блок выполнен') + '">🧩 ' +
          esc(I.title) + (I.teeth.length ? ' ' + I.teeth.map((t) => API.fmtTooth(t)).join(', ') : '') + (I.anyRem ? '' : ' ✓') + '</button>';
      }).join('') + '</div>';
    }
    if (open) h += '<div class="px-sb">' + (hasRem ? '<div class="px-all"><button class="link" data-pxall="' + esc(g.key) + '"' + (X.busy ? ' disabled' : '') + '>Выбрать всё оставшееся</button>' + (anySel ? '·<button class="link" data-pxnone="' + esc(g.key) + '">Снять выбор</button>' : '') + '</div>' : '') +
      g.items.map((it) => rowH(it, API)).join('') + '</div>';
    return h + '</div>';
  }
  function render(API) {
    const tab = ensure();
    if (X.done) return renderDone(API);
    let h = '<div class="sec"><button class="link" data-px="back"' + (X.busy ? ' disabled' : '') + '>← К услугам</button></div>';
    if (!X.plan) {
      const L = plansOf(tab), act = L.filter((p) => +p.applied), rest = L.filter((p) => !+p.applied);
      h += '<div class="sec"><h2>Из какого плана лечения</h2>' + (!L.length ? '<div class="card empty">У пациента нет планов лечения</div>'
        : (act.length ? act.map(planBtn).join('') : '<div class="hint" style="margin:0 4px 6px">Активного плана нет</div>') +
          (rest.length ? (act.length ? '<button class="morebtn" data-px="more">' + (X.more ? '▴ Скрыть другие планы' : '▾ Другие планы (' + rest.length + ')') + '</button>' : '') + (X.more || !act.length ? rest.map(planBtn).join('') : '') : '')) + '</div>';
      if (X.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(X.error) + '</div></div></div>';
      return { body: h, foot: '<button class="btn sec2" data-px="back">К услугам</button>' };
    }
    const P = X.plan;
    h += '<div class="sec"><div class="card"><div class="px-ph"><b>' + esc(P.title) + '</b>' + (P.applied ? badge('ok', 'активный') : '') + '<button class="link" data-px="plans"' + (X.busy ? ' disabled' : '') + '>Другой план</button></div>' +
      '<div class="px-fx"><button class="tg ' + (X.fixed ? 'on' : '') + '" data-px="fixed" id="pxfx"' + (X.busy ? ' disabled' : '') + '></button><label for="pxfx">Цены из плана</label><span class="hint">' +
      (X.fixed ? 'как на момент плана' : 'по текущему прайсу') + ' · в плане стоимость ' + (P.fixed ? 'зафиксирована' : 'не зафиксирована') + '</span></div></div></div>';
    h += '<div class="sec"><h2>Этапы плана</h2>' + P.groups.map((g) => groupH(g, API)).join('') + '</div>';
    const C = chosen();
    if (C.length) {
      const total = C.reduce((a, c) => a + priceOf(c.it) * c.qty, 0);
      h += '<div class="sec"><div class="card"><div class="px-sum"><span>Будет добавлено: ' + C.length + ' ' + plural(C.length, 'строка', 'строки', 'строк') + '</span><span>' + rub(total) + '</span></div>' +
        (C.some((c) => c.split) ? '<div class="hint" style="margin:6px 0 0">Строки плана с несколькими зубами разделятся по зубам (цена и скидка те же) — план сохранится.</div>' : '') +
        '<div class="hint" style="margin:6px 0 0">Строки отметятся в плане как оказанные после сохранения визита.</div></div></div>';
      // зубная формула (по блокам рецепта плана)
      const F = fPlan(C), T = F.ok ? V().fx.changesText(F.j, F.ch, API) : [];
      h += '<div class="sec"><h2>Зубная формула</h2><div class="card"><div class="row" style="grid-template-columns:1fr auto;margin:0"><label>Внести изменения в зубную формулу</label><div><button class="tg ' + (X.fon ? 'on' : '') + '" data-px="fon"></button></div></div>' +
        (!X.fon ? '' : !F.ok ? '<div style="margin-top:6px">' + badge('warn', 'Зубная формула на странице не найдена — изменения в неё не внесутся') + '</div>'
          : T.length ? '<div class="fdiff">' + V().fx.fDiffH(T) + '</div>'
          : '<div class="hint" style="margin:6px 0 0">' + (F.ops.length ? 'Всё уже отмечено — менять нечего' : C.some((c) => c.g.blocks) ? 'Эти услуги формулу не меняют' : 'План собран не во вкладке «План» — формулу по нему не изменить, отметьте вручную') + '</div>') + '</div></div>';
      const PM = prepM(C);
      if (PM.length) h += '<div class="sec"><h2>План подготовки</h2><div class="card"><div class="row" style="grid-template-columns:1fr auto;margin:0"><label>Отметить выполненное в плане подготовки</label><div><button class="tg ' + (X.pon ? 'on' : '') + '" data-px="pon"></button></div></div>' +
        (X.pon ? '<div class="fdiff">' + PM.map((x) => '<div class="fdr"><span class="fon">' + (x.st === 'done' ? '✓' : '◐') + '</span><span>' + esc(x.text) + (x.st === 'done' ? ' — выполнено' : ' — в процессе') + '</span></div>').join('') + '</div>' : '') + '</div></div>';
    }
    const iss = [];
    if (!V().visit.visitForm()) iss.push({ lvl: 'bad', text: 'Визит не открыт: откройте визит пациента на вкладке «История болезни»' });
    if (X.error) iss.unshift({ lvl: 'bad', text: X.error });
    if (iss.length) h += '<div class="sec"><div class="iss">' + iss.map((i) => '<div class="' + i.lvl + '">⛔ ' + esc(i.text) + '</div>').join('') + '</div></div>';
    const bad = !C.length || C.some((c) => c.bad) || !V().visit.visitForm();
    const foot = '<button class="btn sec2" data-px="back"' + (X.busy ? ' disabled' : '') + '>Отмена</button><button class="btn pri" data-px="add"' + (bad || X.busy ? ' disabled' : '') + '>' + (X.busy ? 'Добавляю…' : 'Добавить в визит' + (C.length ? ' (' + C.length + ')' : '')) + '</button>';
    return { body: h, foot };
  }
  function renderDone(API) {
    const d = X.done;
    let h = '<div class="sec"><div class="card done"><b>Добавлено из плана: ' + d.n + ' ' + plural(d.n, 'строка', 'строки', 'строк') + '</b>' + (d.plan ? '<div class="hint" style="margin:4px 0 0">План «' + esc(d.plan) + '»</div>' : '') +
      (d.fText && d.fText.length ? '<div class="fdiff" style="margin-top:8px"><div class="flbl">Внесено в зубную формулу</div>' + V().fx.fDiffH(d.fText) + '</div>' : '');
    const m = d.pmark;
    if (m) h += m.busy ? '<div class="fdiff" style="margin-top:8px"><div class="flbl">План подготовки</div><div class="hint">⏳ Отмечаю…</div></div>'
      : '<div class="fdiff" style="margin-top:8px"><div class="flbl">' + (m.ok ? 'Отмечено в плане подготовки' : 'План подготовки: отметки не записаны') + '</div>' +
        (m.marks || []).map((x) => '<div class="fdr"><span class="fon">' + (x.st === 'done' ? '✓' : '◐') + '</span><span>' + esc(x.text) + '</span></div>').join('') +
        (m.ok ? '' : '<div class="hint" style="margin:4px 0 0">' + esc(m.error || 'План SQNS не открылся') + '. Отметки ждут во вкладке «Подготовка» — кнопка «Записать отметки».</div>') + '</div>';
    if (d.tbl === 'ok') h += '<div class="hint" style="margin:8px 0 0">Таблица формулы в «Анамнезе» обновлена.</div>';
    else if (d.tbl === 'wait') h += '<div style="margin-top:8px">' + badge('warn', 'Материал коронок ещё не в «Анамнезе»: карточка не открыта. Запишется кнопкой «Записать» во вкладке «Зубная формула» или при следующем добавлении услуг') + '</div>';
    if (d.priceWarn) h += '<div style="margin-top:8px">' + badge('warn', 'цену из плана поставить не удалось у ' + d.priceWarn + ' ' + plural(d.priceWarn, 'строки', 'строк', 'строк') + ' — стоит цена прайса, проверьте') + '</div>';
    h += '<div class="hint" style="margin:8px 0 0">' + (X.saving ? 'Сохраняю визит…' : X.error ? 'Проверьте строки и итог в SQNS' : 'Визит сохранён в SQNS') + '</div></div></div>';
    if (X.error) h += '<div class="sec"><div class="iss"><div class="bad">⛔ ' + esc(X.error) + '</div></div></div>';
    const foot = X.busy ? '' : (d.rows.length ? '<button class="btn sec2" data-px="undo">↶ Отменить</button>' : '') + '<button class="btn sec2" data-px="again">＋ Ещё из плана</button>' +
      '<button class="btn sec2" data-px="back">К услугам</button><button class="btn pri" data-px="diary">📝 Заполнить дневник →</button>';
    return { body: h, foot };
  }

  /* ---------------- события ---------------- */
  async function load(API, p) {
    if (X.busy) return;
    X.busy = true; X.loading = p.id; X.error = ''; API.rerender();
    try {
      const f = await openPlanForm(p);
      X.plan = snap(f); X.fixed = X.plan.fixed; X.sel = {}; X.open = {}; X.fc = null;
      const first = X.plan.groups.find((g) => g.items.some((it) => it.rem > 0)) || X.plan.groups[0];
      if (first) X.open[first.key] = true;
    } catch (e) { X.error = msg(e); }
    X.busy = false; X.loading = null; API.rerender();
  }
  function open(API) {
    const tab = ensure();
    X.on = true; X.done = null; X.error = ''; X.sel = {}; X.fc = null;
    const act = plansOf(tab).filter((p) => +p.applied);
    if (X.plan && plansOf(tab).some((p) => p.id === X.plan.id)) { resnap(); if (X.plan) { API.rerender(); return; } }
    X.plan = null;
    API.rerender();
    if (act.length === 1) load(API, act[0]);
  }
  function bind(P, API) {
    if (X.busy) return;
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    const rr = () => API.rerender();
    on('[data-pxp]', 'click', (e) => { const id = e.currentTarget.dataset.pxp; const p = plansOf(tabQuick()).find((x) => String(x.__id__) === id); if (p) load(API, p); });
    on('[data-pxb]', 'click', (e) => { const [k, bi] = e.currentTarget.dataset.pxb.split('|'); startBlock(API, k, +bi); });
    on('[data-pxs]', 'click', (e) => { const k = e.currentTarget.dataset.pxs; X.open[k] = !X.open[k]; rr(); });
    on('[data-pxck]', 'click', (e) => { const it = itemById(e.currentTarget.dataset.pxck); if (!it || !it.rem) return; if (X.sel[it.id]) delete X.sel[it.id]; else X.sel[it.id] = defaultSel(it); X.fc = null; rr(); });
    on('[data-pxt]', 'click', (e) => {
      const [id, t] = e.currentTarget.dataset.pxt.split('|'); const it = itemById(id), s = it && X.sel[it.id]; if (!s) return;
      const a = s.teeth || [];
      if (a.includes(t)) s.teeth = a.filter((x) => x !== t);
      else if (a.length >= maxTeeth(it)) { API.toast('По этой строке осталось ' + maxTeeth(it) + ' ' + plural(maxTeeth(it), 'зуб', 'зуба', 'зубов'), 'warn'); return; }
      else s.teeth = a.concat(t);
      X.fc = null; rr();
    });
    on('[data-pxq]', 'click', (e) => { const it = itemById(e.currentTarget.dataset.pxq), s = it && X.sel[it.id]; if (!s) return; s.qty = Math.max(1, Math.min(it.rem, (+s.qty || 1) + +e.currentTarget.dataset.d)); rr(); });
    on('[data-pxall]', 'click', (e) => { const g = X.plan.groups.find((x) => x.key === e.currentTarget.dataset.pxall); if (!g) return; g.items.forEach((it) => { if (it.rem && !X.sel[it.id]) X.sel[it.id] = defaultSel(it); }); X.fc = null; rr(); });
    on('[data-pxnone]', 'click', (e) => { const g = X.plan.groups.find((x) => x.key === e.currentTarget.dataset.pxnone); if (!g) return; g.items.forEach((it) => { delete X.sel[it.id]; }); X.fc = null; rr(); });
    on('[data-px]', 'click', (e) => {
      const a = e.currentTarget.dataset.px;
      if (a === 'back') { X.on = false; X.done = null; X.error = ''; rr(); return; }
      if (a === 'plans') { X.plan = null; X.sel = {}; X.error = ''; X.more = true; rr(); return; }
      if (a === 'more') { X.more = !X.more; rr(); return; }
      if (a === 'fixed') { X.fixed = !X.fixed; rr(); return; }
      if (a === 'fon') { X.fon = !X.fon; rr(); return; }
      if (a === 'pon') { X.pon = !X.pon; rr(); return; }
      if (a === 'add') { doInsert(API); return; }
      if (a === 'undo') { doUndo(API); return; }
      if (a === 'again') { X.done = null; X.error = ''; resnap(); rr(); return; }
      if (a === 'diary') { X.on = false; X.done = null; API.gotoDiary(); }
    });
  }

  // смена визита (engine.js): добавленное в прошлый визит отменять уже нельзя
  function reset() { if (X && !X.busy) { X.done = null; X.sel = {}; X.error = ''; X.on = false; } }
  globalThis.SQNSMZ_PLANEXEC = { css: CSS, reset, strip, stripRow, stripPlan, prepLink, prepBlock, active, open, render, bind, banner, preview, allocate, link: linkLine,
    _test: { state: () => X, reset: () => { X = null; }, snap, chosen: () => chosen(), groupsOf, allocSync } };
})();
