/* SQNS · Помощник медзаписи — вкладка «ПЕРВИЧНЫЙ ПРИЁМ»: быстрая зубная формула + блок «Анамнез» карточки пациента.
 *
 * Формула: своя схема (teeth-draw.js — та же, что в ортопедии) с кистями, быстрым меню (правый клик / долгое нажатие),
 * протяжкой по ряду и отменой. Подтягивается живая формула SQNS; записываются только изменения (по категориям),
 * через те же функции, что «Услуги» (svc-engine.js → fx). В базу формула уходит при сохранении визита.
 *
 * «Анамнез» (вкладка карточки «Общая информация», форма ClientMedicalCardFormController, своя кнопка «Сохранить»):
 * поля medicalClientInfoData с готовыми текстами + таблица dentalFormulaTable[столбец]['1'] — буквы по зубам
 * (столбцы 0–15: 18…11, 21…28; 16–31: 48…41, 31…38; строку '0' — подвижность — не трогаем).
 * Материал коронок и вид штифта хранятся там же, в клетке зуба («К мк», «Шс»): в формуле SQNS для них нет места.
 */
(function () {
  'use strict';
  const TD = globalThis.SQNSMZ_TEETH;
  if (!TD) { console.error('[Медзапись] formula.js: teeth-draw.js не загружен'); return; }
  const { SEQ, jawOf, fmt, lk } = TD;
  const ALL = SEQ.U.concat(SEQ.L);
  const FXo = () => (globalThis.SQNSMZ_SVCVIEW || {}).fx || null;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const badge = (lvl, t) => '<span class="badge ' + lvl + '"><span class="dot"></span>' + esc(t) + '</span>';
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const ng = () => window.angular;
  const scopeOf = (el) => { try { return ng().element(el).scope(); } catch (e) { return null; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fmtL = (a) => a.slice().sort().map(fmt).join(', ');
  const ap = (s, fn) => { const r = s.$root || s; if (r.$$phase) fn(); else s.$apply(fn); };

  /* ---------------- материалы, кисти ---------------- */
  // [ключ, подпись, группа цвета, сокращение в таблице «Анамнеза»]
  // 'nd' — материал не определён: в таблице «ИК», в модели m = null
  const MATS = [['nd', 'Не определён', 'ex', ''], ['mk', 'МК', 'mk', 'мк'], ['zr', 'Цирконий', 'zr', 'ц'], ['em', 'Керамика (E-max)', 'em', 'к'], ['cl', 'Цельнолитая', 'metal', 'цл'],
    ['mp', 'Металлопластмасса', 'plast', 'мп'], ['pl', 'Пластмасса', 'plast', 'пл'], ['st', 'Штампованная', 'stamp', 'шт']];
  const MAT = {}; MATS.forEach(([k, l, g, a]) => { if (k !== 'nd') MAT[k] = { l, g, a }; });
  const MAT_BY_A = {}; MATS.forEach(([k, , , a]) => { if (a) MAT_BY_A[a] = k; });
  const matL = (m) => (MAT[m] ? MAT[m].l.replace(' (E-max)', '').toLowerCase().replace('мк', 'МК') : 'искусственные');
  const mOf = (v) => (v && v !== 'nd' ? v : null);
  const o = (v, l) => ({ v, l });
  const matOpts = MATS.map(([k, l]) => o(k, l));
  const GROUPS = [
    ['Патология', [{ k: 'car', l: 'Кариес', o: [o('dentin', 'Дентин'), o('enamel', 'Эмаль'), o('sec', 'Вторичный')] }, { k: 'pulp', l: 'Пульпит' }, { k: 'perio', l: 'Периодонтит' }, { k: 'frag', l: 'Корень (R)' }]],
    ['Лечение', [{ k: 'fill', l: 'Пломба' }, { k: 'endo', l: 'Эндо', t: 'Каналы запломбированы' }, { k: 'post', l: 'Штифт', o: [o('fib', 'Стекловолоконный'), o('met', 'Металлический')] }, { k: 'core', l: 'Культевая вкладка' }]],
    ['Ортопедия', [{ k: 'crown', l: 'Коронка', o: matOpts }, { k: 'bridge', l: 'Мост', o: matOpts }, { k: 'temp', l: 'Временная коронка' }, { k: 'ven', l: 'Винир / вкладка' },
      { k: 'impl', l: 'Имплантат' }, { k: 'rem', l: 'Зуб в протезе', t: 'Съёмный протез' }]],
    ['', [{ k: 'miss', l: 'Отсутствует (О)' }, { k: 'erase', l: 'Ластик', icon: true }]],
  ];
  const BRUSHES = [].concat(...GROUPS.map((g) => g[1]));
  const brush = (k) => BRUSHES.find((b) => b.k === k);
  const LSK = 'sqnsmz.fmBrush';
  const BR = (() => { try { return Object.assign({ act: 'car', sel: {} }, JSON.parse(localStorage.getItem(LSK) || '{}')); } catch (e) { return { act: 'car', sel: {} }; } })();
  const saveBR = () => { try { localStorage.setItem(LSK, JSON.stringify(BR)); } catch (e) { /* */ } };
  const selOf = (b) => (!b.o ? 'on' : b.o.some((x) => x.v === BR.sel[b.k]) ? BR.sel[b.k] : b.o[0].v);
  const ERASER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#475569" stroke-width="1.8" stroke-linejoin="round"><path d="M3.5 14.5 13 5a2 2 0 0 1 2.8 0l3.7 3.7a2 2 0 0 1 0 2.8L11 20H7.5z" fill="#fbcfe0"/><path d="M8 10l6.5 6.5"/><path d="M11 20h9.5"/></svg>';

  /* ---------------- модель зуба ---------------- */
  // x: { root nat|none|impl|frag, car dentin|enamel|sec|null, pulp, perio, fill, endo, post fib|met|gen|null, core, cons {k crown|pont|temp|ven|rem|unrem, m}|null, gf }
  const blank = (root) => ({ root: root || 'nat', car: null, pulp: false, perio: false, fill: false, endo: false, post: null, postRoot: null, core: false, coreRoots: null, cons: null, gf: false });
  const norm = (x) => Object.assign(blank(), x || {});
  const key = (x) => { const n = norm(x); return JSON.stringify([n.root, n.car, n.pulp, n.perio, n.fill, n.endo, n.post, n.postRoot, n.core, n.coreRoots, n.cons ? n.cons.k : null, n.cons ? n.cons.m || null : null]); };
  let F = null;            // { t, links, base, baseLinks, anchor, src: { j, comp }, ok, why }
  let H = { past: [], fut: [] };
  let MSG = '', MENU = null, DONE = null, BUSY = false, WIPE = null;
  // MODE — какая вкладка рисуется: 'prim' — «Первичный приём» (формула + поля «Анамнеза»), 'formula' — «Зубная формула»
  // (текущая формула: смотреть, менять, печатать; поля «Анамнеза» не трогаются). REFILL — «Первичный приём» открыт на правку
  let MODE = 'prim', REFILL = false;
  // вкладка «Зубная формула»: по умолчанию — просмотр (схема, описание, печать); правка кистями — по кнопке «Редактировать»
  let FEDIT = false;
  const get = (t) => (F.t[t] = F.t[t] || blank());
  const peek = (t) => (F && F.t[t]) || blank();
  const hasFix = (x) => !!(x.cons && (x.cons.k === 'crown' || x.cons.k === 'pont'));
  function cleanLinks() {
    Object.keys(F.links).forEach((k) => { const [a, b] = k.split('-'); if (!F.links[k] || !hasFix(peek(a)) || !hasFix(peek(b))) delete F.links[k]; });
  }
  const snap = () => JSON.stringify({ t: F.t, links: F.links });
  const remember = (s) => { H.past.push(s || snap()); if (H.past.length > 60) H.past.shift(); H.fut = []; };
  const restoreSnap = (s) => { const x = JSON.parse(s); F.t = x.t; F.links = x.links; F.anchor = null; };

  /* ---------------- формула SQNS → модель ---------------- */
  const colOf = (t) => (jawOf(t) === 'U' ? SEQ.U.indexOf(t) : 16 + SEQ.L.indexOf(t));
  function activeStates(j, t) {
    const T = FXo().toothOf(j, t), out = []; if (!T) return out;
    const L = T.locations || {};
    Object.keys(L).forEach((l) => Object.keys((L[l] || {}).states || {}).forEach((k) => { if ((L[l].states[k] || {}).isActive) out.push(l + ':' + k); }));
    return out;
  }
  // статус в каналах → корни: true (все) / [id] / false; канал «на весь зуб» (canalMain у многокорневого) — все корни
  function rootsWith(A, t, st) {
    const S = new Set(); let all = false;
    A.forEach((a) => { const m = a.match(/^(canal\w*):(\w+)$/); if (!m || m[2] !== st) return; const r = TD.canalRoot(t, m[1]); if (r) S.add(r); else all = true; });
    return all ? true : TD.canonRoots(t, [...S]);
  }
  function fromStates(A, t) {
    t = String(t || '15');
    const has = (re) => A.some((s) => re.test(s));
    const x = blank();
    const impl = has(/^implantation\w*:dental_implantation$/);
    if (impl) x.root = 'impl';
    else if (has(/^(default|crown):removed$/) || has(/^crown:(bridge_intermediate|construct_removable)$/)) x.root = 'none';
    else if (has(/^root\w*:root_fragment$/)) x.root = 'frag';
    x.gf = has(/^implantation\w*:gum_former$/);
    if (x.root === 'nat' || x.root === 'frag') {
      const car = A.filter((s) => /^(crown|surface\w*):\w*caries/.test(s));
      x.car = !car.length ? null : car.some((s) => /secondary/.test(s)) ? 'sec' : car.every((s) => /enamel|initial/.test(s)) ? 'enamel' : 'dentin';
      x.fill = has(/^crown:\w*_filling$/) || has(/^surface\w*:sealed$/);
      x.endo = rootsWith(A, t, 'endodontically_treated');
      x.pulp = has(/^canal\w*:pulpitis$/);
      x.perio = rootsWith(A, t, 'periodontitis');
      x.post = has(/^canal\w*:metal_post$/) ? 'met' : has(/^canal\w*:fiber_post$/) ? 'fib' : has(/^(canal|root)\w*:post$/) ? 'gen' : null;
      if (x.post) { const pc = A.find((s) => /^canal\w*:(metal_post|fiber_post|post)$/.test(s)); x.postRoot = (pc && TD.canalRoot(t, pc.split(':')[0])) || TD.defRoot(t); }
      x.core = has(/^crown:stump_crown$/);
      if (x.core) x.coreRoots = [TD.defRoot(t)];
    }
    if (has(/^crown:bridge_intermediate$/)) x.cons = { k: 'pont' };
    else if (has(/^crown:construct_removable$/)) x.cons = { k: 'rem' };
    else if (x.root === 'impl') x.cons = x.gf ? null : { k: 'crown' };     // имплантат без формирователя — считаем, что с коронкой
    else if (has(/^crown:artificial_crown$/)) x.cons = { k: 'crown' };
    else if (has(/^crown:temporary_crown$/)) x.cons = { k: 'temp' };
    else if (has(/^crown:indirect_restoration$/)) x.cons = { k: 'ven' };
    else if (has(/^crown:construct_unremovable$/)) x.cons = { k: 'unrem' };
    return x;
  }
  // клетка таблицы «Анамнеза»: «К мк/Шс» → материал, вид штифта, коронка на имплантате
  function fromCell(x, txt, t) {
    t = String(t || '15');
    const parts = String(txt || '').split('/').map((s) => s.trim()).filter(Boolean);
    parts.forEach((p) => {
      const m = p.match(/^(К|И)\s+(\S+)$/i);
      if (m && MAT_BY_A[m[2].toLowerCase()] && x.cons && (x.cons.k === 'crown' || x.cons.k === 'pont')) x.cons.m = MAT_BY_A[m[2].toLowerCase()];
      if (/^Ш[мсc]$/i.test(p) && x.post === 'gen') x.post = /м$/i.test(p) ? 'met' : 'fib';
      // «Кв(Н,МЩ)» — корни со штырями культевой вкладки (в формуле SQNS для них места нет)
      const kv = p.match(/^Кв\s*\(([^)]*)\)$/i);
      if (kv && x.core) {
        const ids = kv[1].split(/[,;\s]+/).map((a) => Object.keys(TD.ROOT_SHORT).find((k) => TD.ROOT_SHORT[k] && TD.ROOT_SHORT[k].toLowerCase() === a.trim().toLowerCase())).filter(Boolean);
        const c = TD.canonRoots(t, ids); if (c) x.coreRoots = c === true ? TD.rootsOf(t) : c;
      }
    });
    if (x.root === 'impl' && parts.length) x.cons = parts.some((p) => /^(К|ИК)(\s|$)/i.test(p)) ? (x.cons && x.cons.k === 'crown' ? x.cons : { k: 'crown' }) : null;
  }
  /* ---------------- чья формула: пациент и визит ---------------- */
  // Модель формулы и поля «Анамнеза» принадлежат одному пациенту и визиту. Сменился пациент или визит — модель
  // читается заново (иначе печать, медзапись и запись «Анамнеза» взяли бы формулу прошлого пациента).
  const ownK = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  function whoNow() {
    let clV = null, clT = null, vis = null;
    try {
      const vEl = document.querySelector('[ng-controller="VisitFormController"]');
      for (let sc = vEl && scopeOf(vEl); sc; sc = sc.$parent) {
        if (ownK(sc, 'form') && sc.form && Array.isArray(sc.form.visitItems)) {
          const f = sc.form, c = f.clientInfo, id = (c && c.id != null ? c.id : null) ?? f.clientInfoID ?? f.clientID ?? null;
          vis = f.id != null && f.id !== '' ? String(f.id) : 'new'; if (id != null && id !== '') clV = String(id); break;
        }
      }
      const tEl = document.querySelector('[ng-controller="TreatmentPlanTab"]');
      for (let sc = tEl && scopeOf(tEl); sc; sc = sc.$parent) if (ownK(sc, 'getClientInfo') && typeof sc.getClientInfo === 'function') { const c = sc.getClientInfo(); if (c && c.id != null) clT = String(c.id); break; }
    } catch (e) { /* */ }
    return { clV, clT, cl: clV || clT, vis };   // сравнивать — только номера из одного места (форма визита / вкладка планов)
  }
  // модель от другого пациента / визита (или пациент тогда был неизвестен) — сбросить
  function stale() {
    if (!F) return false;
    const n = whoNow();
    if ((n.clV && F.clV && n.clV !== F.clV) || (n.clT && F.clT && n.clT !== F.clT)) return true;
    if (n.vis && F.vis && n.vis !== F.vis && F.vis !== 'new') return true;
    if (n.cl && !F.cl && fresh()) return true;
    return false;
  }
  function reset() { F = null; DONE = null; REFILL = false; FEDIT = false; H = { past: [], fut: [] }; MENU = null; DRAG = null; WIPE = null; FS = {}; }
  function guard() { if (!BUSY && stale()) reset(); }

  // Материал коронки и вид штифта, поставленные из «Услуг» / «Из плана»: в формуле SQNS для них места нет, их место —
  // клетка таблицы «Анамнеза». Пока «Анамнез» не записан (карточка не открыта), они ждут здесь (по пациенту и зубу).
  const PKEY = 'sqnsmz.fmPend';
  const pendAll = () => { try { return JSON.parse(localStorage.getItem(PKEY) || '{}') || {}; } catch (e) { return {}; } };
  const pendSave = (o) => { try { localStorage.setItem(PKEY, JSON.stringify(o)); } catch (e) { /* */ } };
  function pendOf(cl) {
    if (!cl) return {};
    const A = pendAll(), P = A[cl] || {}, old = Date.now() - 60 * 864e5;
    Object.keys(P).forEach((t) => { if (!P[t] || (P[t].at || 0) < old) delete P[t]; });
    return P;
  }
  function pendAdd(cl, hints) {
    if (!cl || !Object.keys(hints).length) return;
    const A = pendAll(), P = A[cl] = A[cl] || {};
    Object.keys(hints).forEach((t) => { P[t] = Object.assign({}, P[t] || {}, hints[t], { at: Date.now() }); });
    pendSave(A);
  }
  function pendDrop(cl, teeth) {
    if (!cl) return;
    const A = pendAll(); if (!A[cl]) return;
    (teeth || Object.keys(A[cl])).forEach((t) => { delete A[cl][t]; });
    if (!Object.keys(A[cl]).length) delete A[cl];
    pendSave(A);
  }
  // ожидающий материал / штифт — поверх клетки таблицы (он новее: коронку могли поменять)
  function applyPend(x, t, P) {
    const h = P && P[t]; if (!h) return;
    if (h.m && x.cons && (x.cons.k === 'crown' || x.cons.k === 'pont')) x.cons.m = h.m;
    if (h.post && x.post && (x.root === 'nat' || x.root === 'frag')) x.post = h.post;
  }
  const OMAT = { zr: 'zr', zrc: 'zr', em: 'em', mkp: 'mk', mk: 'mk', mkl: 'mk', mklp: 'mk', cl: 'cl' };
  // ортопедия сценария (omap): материал коронок / промежуточных и вид штифта по зубам
  function hintsOf(omaps) {
    const H2 = {};
    (omaps || []).forEach((om) => Object.keys((om && om.t) || {}).forEach((t) => {
      const o2 = om.t[t]; if (!o2) return;
      if (o2.perm && (o2.perm.k === 'crown' || o2.perm.k === 'pont') && OMAT[o2.perm.m]) (H2[t] = H2[t] || {}).m = OMAT[o2.perm.m];
      if (o2.post === 'met' || o2.post === 'fib') (H2[t] = H2[t] || {}).post = o2.post;
    }));
    return H2;
  }

  function load(API) {
    H = { past: [], fut: [] }; MENU = null; DONE = null; WIPE = null;
    const fx = FXo(), comp = fx && fx.fComp(), j = comp && fx.fJson(comp), who = whoNow();
    F = { t: {}, links: {}, base: {}, baseLinks: {}, anchor: null, src: { comp, j }, ok: !!j, cl: who.cl, clV: who.clV, clT: who.clT, vis: who.vis };
    const PND = pendOf(who.cl);
    if (!j) { const pg = API && API.page && API.page(); F.src.j = (pg && pg.formula && pg.formula.permanentTeeth) ? pg.formula : null; }
    const A = anamData();
    const T = (A && A.dentalFormulaTable) || {};
    if (F.src.j) ALL.forEach((t) => { const x = fromStates(activeStates(F.src.j, t), t); fromCell(x, ((T[colOf(t)] || {})['1']), t); applyPend(x, t, PND); F.t[t] = x; });
    else ALL.forEach((t) => { F.t[t] = blank(); });
    // мосты: соседи с коронкой / промежуточной, если хотя бы один — промежуточная
    ['U', 'L'].forEach((J) => SEQ[J].forEach((t, i) => {
      const n = SEQ[J][i + 1]; if (!n) return;
      const a = peek(t), b = peek(n);
      if (hasFix(a) && hasFix(b) && (a.cons.k === 'pont' || b.cons.k === 'pont')) F.links[lk(t, n)] = true;
    }));
    // материал промежуточной без записи — как у опоры моста
    chains().forEach((c) => { const m = (c.teeth.map((t) => peek(t).cons.m).find(Boolean)); if (m) c.teeth.forEach((t) => { if (!peek(t).cons.m) peek(t).cons.m = m; }); });
    F.base = clone(F.t); F.baseLinks = clone(F.links);
    loadFields(A);
  }

  /* ---------------- кисти ---------------- */
  function chains() {
    const out = [];
    ['U', 'L'].forEach((J) => {
      let cur = null;
      SEQ[J].forEach((t, i) => {
        const pv = SEQ[J][i - 1];
        if (cur && pv && F.links[lk(pv, t)]) cur.push(t);
        else { if (cur && cur.length > 1) out.push(cur); cur = [t]; }
      });
      if (cur && cur.length > 1) out.push(cur);
    });
    return out.map((ch) => ({ teeth: ch, abut: ch.filter((t) => peek(t).cons.k === 'crown'), pont: ch.filter((t) => peek(t).cons.k === 'pont') }));
  }
  function isOn(x, k, v) {
    const c = x.cons || {};
    switch (k) {
      case 'car': return x.car === v;
      case 'pulp': case 'fill': case 'core': return !!x[k];
      case 'perio': case 'endo': return x[k] === true;          // часть корней — клик по зубу ставит на все
      case 'post': return x.post === v;
      case 'crown': return c.k === 'crown' && (c.m || null) === mOf(v);
      case 'temp': return c.k === 'temp';
      case 'ven': return c.k === 'ven';
      case 'impl': return x.root === 'impl';
      case 'rem': return c.k === 'rem';
      case 'miss': return x.root === 'none' && !x.cons;
      case 'frag': return x.root === 'frag';
      default: return false;
    }
  }
  const THER = ['car', 'pulp', 'perio', 'fill', 'endo', 'post', 'core'];
  const clearTher = (x) => { x.car = null; x.pulp = x.perio = x.fill = x.endo = x.core = false; x.post = null; x.postRoot = null; x.coreRoots = null; };
  // применить кисть к зубу: on — поставить (true) или снять (false); возвращает текст ошибки
  function setBrush(t, k, v, on) {
    const x = get(t), Z = 'Зуб ' + fmt(t) + ': ';
    const own = x.root === 'nat', rootOk = x.root === 'nat' || x.root === 'frag';
    if (k !== 'bridge') F.anchor = null;
    if (on && ['car', 'pulp', 'fill', 'core'].includes(k) && !own) return Z + (x.root === 'frag' ? 'остался только корень' : x.root === 'impl' ? 'имплантат' : 'зуба нет');
    if (on && ['endo', 'perio', 'post'].includes(k) && !rootOk) return Z + (x.root === 'impl' ? 'имплантат' : 'зуба нет');
    if (on && ['ven'].includes(k) && x.root !== 'nat') return Z + 'винир / вкладка — только на своём зубе';
    switch (k) {
      case 'car': x.car = on ? v : null; break;
      case 'pulp': case 'perio': case 'fill': case 'endo': x[k] = on; break;
      case 'core': x.core = on; x.coreRoots = on ? [TD.defRoot(t)] : null; if (on) { x.post = null; x.postRoot = null; } break;
      case 'post':
        if (on) { if (!x.post) x.postRoot = TD.defRoot(t); x.post = v; x.core = false; x.coreRoots = null; }
        else { x.post = null; x.postRoot = null; }
        break;
      case 'crown':
        if (!on) { x.cons = null; break; }
        if (x.root === 'none' || x.root === 'frag') x.root = 'nat';
        x.cons = { k: 'crown', m: mOf(v) }; break;
      case 'temp': if (!on) { x.cons = null; break; } if (x.root === 'none' || x.root === 'frag') x.root = 'nat'; x.cons = { k: 'temp' }; break;
      case 'ven': x.cons = on ? { k: 'ven' } : null; break;
      case 'impl':
        if (on) { clearTher(x); x.root = 'impl'; x.gf = false; if (x.cons && x.cons.k !== 'crown' && x.cons.k !== 'temp') x.cons = null; }
        else { x.root = 'none'; x.cons = null; }
        break;
      case 'rem': if (on) { clearTher(x); x.root = 'none'; x.cons = { k: 'rem' }; } else x.cons = null; break;
      case 'miss': if (on) F.t[t] = blank('none'); else x.root = 'nat'; break;
      case 'frag': if (on) { const y = blank('frag'); y.perio = x.perio; y.endo = x.endo; y.post = x.post; y.postRoot = x.postRoot; F.t[t] = y; } else x.root = 'nat'; break;
      case 'erase': F.t[t] = blank(); break;
      case 'bridge': {
        const J = jawOf(t);
        if (!F.anchor || jawOf(F.anchor) !== J) { F.anchor = t; return ''; }
        if (F.anchor === t) { F.anchor = null; return ''; }
        const s = SEQ[J], a = s.indexOf(F.anchor), b = s.indexOf(t), span = s.slice(Math.min(a, b), Math.max(a, b) + 1);
        span.forEach((u, i) => {
          const y = get(u), end = i === 0 || i === span.length - 1;
          if (end || y.root === 'nat' || y.root === 'impl') { if (y.root !== 'impl') y.root = 'nat'; y.cons = { k: 'crown', m: mOf(v) }; }
          else { F.t[u] = blank('none'); F.t[u].cons = { k: 'pont', m: mOf(v) }; }
          if (i) F.links[lk(span[i - 1], u)] = true;
        });
        F.anchor = null; break;
      }
      default: break;
    }
    cleanLinks();
    return '';
  }
  // клик по корню (многокорневой зуб): эндо, периодонтит, штифт, вкладка — только на этот корень
  const ROOT_BR = ['endo', 'perio', 'post', 'core'];
  function setRoot(t, k, v, rid) {
    const x = get(t), Z = 'Зуб ' + fmt(t) + ': ';
    F.anchor = null;
    if (!TD.rootsOf(t).includes(rid)) return '';
    if (x.root !== 'nat' && x.root !== 'frag') return Z + (x.root === 'impl' ? 'имплантат' : 'зуба нет');
    if (k === 'core' && x.root !== 'nat') return Z + 'остался только корень';
    if (k === 'endo' || k === 'perio') {
      const cur = x[k] === true ? TD.rootsOf(t) : Array.isArray(x[k]) ? x[k] : [];
      x[k] = TD.canonRoots(t, cur.includes(rid) ? cur.filter((r) => r !== rid) : cur.concat(rid));
    } else if (k === 'post') {
      if (x.post === v && x.postRoot === rid) { x.post = null; x.postRoot = null; }
      else { x.post = v; x.postRoot = rid; x.core = false; x.coreRoots = null; }
    } else if (k === 'core') {
      const cur = x.core ? (x.coreRoots || [TD.defRoot(t)]) : [];
      const nx = cur.includes(rid) ? cur.filter((r) => r !== rid) : cur.concat(rid);
      if (nx.length) { x.core = true; x.coreRoots = TD.rootsOf(t).filter((r) => nx.includes(r)); x.post = null; x.postRoot = null; }
      else { x.core = false; x.coreRoots = null; }
    }
    cleanLinks();
    return '';
  }
  // клик по зубу текущей кистью: переключить
  function clickTooth(t, k, v) {
    const b = brush(k); v = v || selOf(b);
    return setBrush(t, k, v, k === 'erase' || k === 'bridge' ? true : !isOn(peek(t), k, v));
  }

  /* ---------------- модель → изменения формулы SQNS ---------------- */
  const IMPL_SET = ['implantationSurface', 'implantationCrown', 'implantationImplant', 'implantationAbutment'].map((l) => [l, 'dental_implantation']).concat([['default', 'removed'], ['crown', 'removed']]);
  const IMPL_CLR = [/^implantation/, /^(dental_implantation|gum_former)$/];
  const CAR = [/^(crown|surface)/, /caries/];
  const CONS_ST = { crown: 'artificial_crown', pont: 'bridge_intermediate', temp: 'temporary_crown', ven: 'indirect_restoration', rem: 'construct_removable', unrem: 'construct_unremovable' };
  const CAR_ST = { dentin: 'dentin_caries', enamel: 'enamel_caries', sec: 'secondary_caries' };
  // каналы зуба в формуле SQNS и каналы одного корня (нет своих — каналы «на весь зуб»)
  function canalLocs(t) { const fx = FXo(), j = F && F.src && F.src.j, T = fx && j ? fx.toothOf(j, t) : null; return Object.keys((T && T.locations) || {}).filter((l) => /^canal/.test(l)); }
  function rootLocs(t, rid) { const L = canalLocs(t), sp = L.filter((l) => TD.canalRoot(t, l) === rid); return sp.length ? sp : L.filter((l) => TD.canalRoot(t, l) == null); }
  // штифт: однокорневой — в основной канал (как раньше), многокорневой — в канал выбранного корня
  const postLoc = (t, rid) => (TD.rootsOf(t).length > 1 && rid ? (rootLocs(t, rid)[0] || 'postcanal') : 'postcanal');
  function opsFor(t, a0, b0) {
    const a = norm(a0), b = norm(b0), ops = [], op = (x) => ops.push(Object.assign({ t }, x));
    let A = a;
    if (a.root !== b.root) {
      if (b.root === 'impl') op({ wipe: true, set: IMPL_SET });
      else if (b.root === 'none') op({ wipe: true, clear: [IMPL_CLR], set: b.cons && b.cons.k === 'pont' ? [['crown', 'bridge_intermediate']] : b.cons && b.cons.k === 'rem' ? [['crown', 'construct_removable']] : [['default', 'removed'], ['crown', 'removed']] });
      else if (b.root === 'frag') op({ wipe: true, clear: [['default', 'removed'], ['crown', 'removed'], IMPL_CLR], set: [['rootOne', 'root_fragment']] });
      else op({ clear: [['default', 'removed'], ['crown', 'removed'], IMPL_CLR, [/^root/, 'root_fragment']] });
      if (b.root !== 'nat') A = blank(b.root);                    // после «снять всё» сравниваем с пустым зубом
      if (b.root === 'none' && b.cons) A.cons = { k: b.cons.k };
      if (b.root === 'impl') A.cons = b.cons && b.cons.k === 'crown' ? { k: 'crown' } : null;
    }
    if (A.car !== b.car) op({ clear: [CAR], set: b.car ? [['crown', CAR_ST[b.car]]] : [] });
    if (A.fill !== b.fill) op(b.fill ? { set: [['crown', 'dentin_filling']] } : { clear: [['crown', /_filling$/], [/^surface/, 'sealed']] });
    [['endo', 'endodontically_treated'], ['pulp', 'pulpitis'], ['perio', 'periodontitis']].forEach(([k, st]) => {
      if (JSON.stringify(A[k]) === JSON.stringify(b[k])) return;
      if (!b[k]) op({ clear: [[/^canal/, st]] });
      else if (b[k] === true) op({ clear: [[/^canal/, st]], set: [['canals', st]], n: 2 });
      else op({ clear: [[/^canal/, st]], set: [...new Set([].concat(...b[k].map((r) => rootLocs(t, r))))].map((l) => [l, st]) });
    });
    if (A.post !== b.post || (b.post && A.postRoot !== b.postRoot)) op({ clear: [[/^canal/, /^(post|fiber_post|metal_post)$/], [/^root/, 'post']], set: b.post === 'met' ? [[postLoc(t, b.postRoot), 'metal_post']] : b.post === 'fib' ? [[postLoc(t, b.postRoot), 'fiber_post']] : [] });
    if (A.core !== b.core) op(b.core ? { set: [['crown', 'stump_crown']] } : { clear: [['crown', 'stump_crown']] });
    const ka = A.cons ? A.cons.k : null, kb = b.cons ? b.cons.k : null;
    if (ka !== kb && b.root !== 'impl') {
      const clr = Object.keys(CONS_ST).filter((k) => k !== kb).map((k) => ['crown', CONS_ST[k]]);
      // отсутствующий зуб: промежуточная часть / зуб протеза — без «удалён», пустое место — «удалён»
      if (b.root === 'none' && kb) clr.push(['default', 'removed'], ['crown', 'removed']);
      op({ clear: clr, set: (kb ? [['crown', CONS_ST[kb]]] : []).concat(b.root === 'none' && !kb ? [['default', 'removed'], ['crown', 'removed']] : []) });
    }
    return ops;
  }
  const changedTeeth = () => (F ? ALL.filter((t) => key(F.t[t]) !== key(F.base[t])) : []);
  const allOps = () => [].concat(...changedTeeth().map((t) => opsFor(t, F.base[t], F.t[t])));
  // зубы, где меняется только материал (в SQNS не пишется, только в таблицу «Анамнеза»)
  const sqnsKey = (x) => { const n = norm(x); return JSON.stringify([n.root, n.car, n.pulp, n.perio, n.fill, n.endo, n.post, n.postRoot, n.core, n.cons ? n.cons.k : null]); };

  /* ---------------- буквы, описание, диагнозы ---------------- */
  const ab = (x) => (x.cons && MAT[x.cons.m] ? ' ' + MAT[x.cons.m].a : '');
  // коронка: материал указан — «К мк», не указан — «ИК»; на схеме (коротко) — «К»
  const kr = (x, full) => (!full ? 'К' : x.cons && MAT[x.cons.m] ? 'К' + ab(x) : 'ИК');
  // культевая вкладка: штыри не в основном корне — «Кв(Н,МЩ)» (только в таблицу, full)
  function kvTok(x, full, t) {
    if (!full || !t || TD.rootsOf(t).length < 2 || !x.coreRoots || !x.coreRoots.length) return 'Кв';
    if (x.coreRoots.length === 1 && x.coreRoots[0] === TD.defRoot(t)) return 'Кв';
    return 'Кв(' + x.coreRoots.map((r) => TD.ROOT_SHORT[r]).join(',') + ')';
  }
  function letters(x, full, t) {
    x = norm(x); const L = [], c = x.cons || {}, m = full ? ab(x) : '';
    if (x.root === 'none') L.push(c.k === 'pont' ? 'И' + m : c.k === 'rem' ? 'Сп' : 'О');
    else if (x.root === 'impl') { L.push('Им'); if (c.k === 'crown') L.push(kr(x, full)); if (c.k === 'temp') L.push('Вр'); }
    else {
      if (x.root === 'frag') L.push('R');
      if (c.k === 'crown' || c.k === 'unrem') L.push(kr(x, full));
      if (c.k === 'temp') L.push('Вр');
      if (c.k === 'ven') L.push('В');
      if (x.core) L.push(kvTok(x, full, t));
      if (x.post) L.push(x.post === 'met' ? 'Шм' : x.post === 'fib' ? 'Шс' : 'Ш');
      if (x.fill) L.push('П');
      if (x.endo) L.push('Э');
      if (x.car) L.push('С');
      if (x.pulp) L.push('Р');
      if (x.perio) L.push('Pt');
    }
    return L.join('/');
  }
  const LEGEND_TXT = 'О — отсутствует, R — корень, С — кариес, Р — пульпит, Pt — периодонтит, П — пломба, Э — каналы запломбированы, Шс / Шм — штифт стекловолоконный / металлический, Кв — культевая вкладка (Кв(Н,МЩ) — со штырями в указанных корнях: Н — нёбный, Щ — щёчный, МЩ / ДЩ — мезиально- / дистально-щёчный, М / Д — мезиальный / дистальный), ИК — искусственная коронка (материал не указан), К — коронка с указанием материала, И — искусственный зуб (промежуточная часть), Им — имплантат, Вр — временная коронка, В — винир / вкладка, Сп — зуб в съёмном протезе; мк, ц, к, цл, мп, пл, шт — материал коронки (МК, цирконий, керамика, цельнолитая, металлопластмасса, пластмасса, штампованная).';
  const by = (fn) => ALL.filter((t) => fn(norm(F.t[t]))).sort();
  function descr() {
    if (!F) return '';
    const P = [], add = (l, a) => { if (a.length) P.push(l + ' ' + fmtL(a)); };
    const CH = chains().filter((c) => c.pont.length);
    const inBridge = new Set([].concat(...CH.map((c) => c.teeth)));
    add('отсутствуют', by((x) => x.root === 'none' && !x.cons));
    add('корни', by((x) => x.root === 'frag'));
    add('кариес', by((x) => !!x.car));
    add('пульпит', by((x) => x.pulp));
    // по корням: «2.7 (мезиально-щёчный корень)»; штифт и вкладка — корень указывается у многокорневых зубов
    const multi = (t) => TD.rootsOf(t).length > 1;
    const rn = (ids) => { const a = ids.map((r) => TD.ROOT_NAME[r]); return a.length > 1 ? a.slice(0, -1).join(', ') + ' и ' + a[a.length - 1] : a[0]; };
    const rt = (ids) => (Array.isArray(ids) && ids.length ? ' (' + rn(ids) + (ids.length > 1 ? ' корни' : ' корень') + ')' : '');
    const addR = (l, a, fn) => { if (a.length) P.push(l + ' ' + a.slice().sort().map((t) => fmt(t) + fn(t)).join(', ')); };
    const pr = (t) => (multi(t) && peek(t).postRoot ? rt([peek(t).postRoot]) : '');
    addR('периодонтит', by((x) => !!x.perio), (t) => rt(peek(t).perio));
    add('пломбы', by((x) => x.fill));
    addR('каналы запломбированы', by((x) => !!x.endo), (t) => rt(peek(t).endo));
    addR('стекловолоконные штифты', by((x) => x.post === 'fib'), pr);
    addR('металлические штифты', by((x) => x.post === 'met'), pr);
    addR('штифты', by((x) => x.post === 'gen'), pr);
    addR('культевые вкладки', by((x) => x.core), (t) => (multi(t) && peek(t).coreRoots ? rt(peek(t).coreRoots) : ''));
    const crowns = ALL.filter((t) => { const x = norm(F.t[t]); return x.cons && x.cons.k === 'crown' && x.root !== 'impl' && !inBridge.has(t); });
    const grp = (arr) => { const g = {}; arr.forEach((t) => { const m = MAT[peek(t).cons.m] ? peek(t).cons.m : ''; (g[m] = g[m] || []).push(t); }); return g; };
    const gc = grp(crowns);
    Object.keys(gc).forEach((m) => P.push((m ? 'коронки ' + matL(m) : 'искусственные коронки') + ' ' + fmtL(gc[m])));
    CH.forEach((c) => { const tt = c.teeth.slice().sort(); const mm = peek(c.abut[0] || c.teeth[0]).cons.m; P.push('мостовидный протез ' + fmt(tt[0]) + '–' + fmt(tt[tt.length - 1]) + ' (' + (MAT[mm] ? matL(mm) + '; ' : '') + 'опоры ' + (c.abut.length ? fmtL(c.abut) : '—') + ', промежуточная часть ' + fmtL(c.pont) + ')'); });
    const im = by((x) => x.root === 'impl');
    if (im.length) {
      const wc = im.filter((t) => (peek(t).cons || {}).k === 'crown'), nc = im.filter((t) => !wc.includes(t));
      const gi = grp(wc);
      Object.keys(gi).forEach((m) => P.push('коронки на имплантатах' + (m ? ' (' + matL(m) + ')' : '') + ' ' + fmtL(gi[m])));
      add('имплантаты без коронок', nc);
    }
    add('временные коронки', by((x) => x.cons && x.cons.k === 'temp'));
    add('виниры / вкладки', by((x) => x.cons && x.cons.k === 'ven'));
    add('несъёмные конструкции', by((x) => x.cons && x.cons.k === 'unrem'));
    add('зубы в съёмном протезе', by((x) => x.cons && x.cons.k === 'rem'));
    return 'Зубная формула: ' + (P.length ? P.join('; ') : 'патологических изменений не выявлено') + '.';
  }
  function diags() {
    if (!F) return [];
    const D = [], q = (code, name, a) => { if (a.length) D.push([code, name, a]); };
    const lost = by((x) => x.root === 'none' || x.root === 'impl').filter((t) => t[1] !== '8');
    if (lost.length) D.push(['K08.1', 'Потеря зубов вследствие несчастного случая, удаления или локальной периодонтальной болезни', by((x) => x.root === 'none' || x.root === 'impl')]);
    q('K02.0', 'Кариес эмали', by((x) => x.car === 'enamel'));
    q('K02.1', 'Кариес дентина', by((x) => x.car === 'dentin' || x.car === 'sec'));
    q('K04.0', 'Пульпит', by((x) => x.pulp));
    q('K04.5', 'Хронический апикальный периодонтит', by((x) => x.perio));
    q('K08.3', 'Задержка зубного корня', by((x) => x.root === 'frag'));
    return D;
  }
  const diagText = () => diags().map(([c, n, a]) => c + ' ' + n + ' (' + (a.length > 1 ? 'зубы ' : 'зуб ') + fmtL(a) + ').').join('\n');

  /* ---------------- «Анамнез» карточки пациента ---------------- */
  const EXT = 'Конфигурация лица не изменена. Кожные покровы физиологической окраски, без патологических изменений. Регионарные лимфатические узлы не пальпируются. Открывание рта свободное, в полном объёме.';
  const COMPL = [['pain', 'боли'], ['bleed', 'кровоточивость дёсен'], ['esth', 'эстетический дефект'], ['miss', 'отсутствие зубов'], ['chew', 'затруднённое пережёвывание пищи'], ['mob', 'подвижность зубов'], ['sens', 'чувствительность зубов'], ['broke', 'разрушение зубов']];
  const BITE = ['Ортогнатический', 'Прямой', 'Глубокий', 'Открытый', 'Перекрёстный', 'Прогнатический', 'Прогенический'];
  const FIELDS = [
    { k: 'complaints', l: 'Жалобы', def: 'Жалоб не предъявляет.', chips: 'compl' },
    { k: 'allergicReactions', l: 'Аллергические реакции', def: 'Аллергологический анамнез не отягощён.' },
    { k: 'diseases', l: 'Перенесённые и сопутствующие заболевания', def: 'Сопутствующие заболевания отрицает.' },
    { k: 'diseaseState', l: 'Развитие настоящего заболевания', def: '' },
    { k: 'visualInspection', l: 'Данные объективного исследования, внешний осмотр', auto: 'visual' },
    { k: 'bite', l: 'Прикус', def: 'Ортогнатический.', chips: 'bite' },
    { k: 'oralHealth', l: 'Состояние слизистой оболочки полости рта', def: 'Слизистая оболочка полости рта бледно-розового цвета, умеренно увлажнена, без патологических изменений.' },
    { k: 'laboratoryData', l: 'Данные рентгеновских, лабораторных исследований', def: '' },
    { k: 'diagnosis', l: 'Диагноз', auto: 'diag' },
  ];
  let FS = {};      // k → { v, src: sqns | def | auto | user, orig, rest, compl:[] }

  /* ---------------- аллергии и инфекции (поля «Аллергические реакции» и «Перенесённые заболевания») ---------------- */
  // Источник — текст карточки: распознаётся и то, что вписано вручную. Переключатель вписывает / убирает свою фразу.
  // [ключ, кнопка, фраза в поле, распознавание]
  const NOLET = '(?![A-Za-zА-Яа-яЁё])';
  const ALG = [
    ['novo', 'Новокаин', 'Аллергия на новокаин.', /новокаин|прокаин/i],
    ['lido', 'Лидокаин', 'Аллергия на лидокаин.', /лидокаин/i],
    ['arti', 'Артикаин', 'Аллергия на артикаин.', /артикаин|ультракаин|убистезин|септанест|брилокаин/i],
    ['pen', 'Пенициллины', 'Аллергия на антибиотики пенициллинового ряда.', /пеницил|амоксицил|амоксиклав|ампицил|аугментин|флемокс/i],
    ['nsaid', 'НПВС', 'Непереносимость НПВС.', /нпвс|нестероидн|ибупрофен|нимесул|нимесил|найз|аспирин|ацетилсалицил|кеторол|диклофенак/i],
    ['latex', 'Латекс', 'Аллергия на латекс.', /латекс/i],
  ];
  const INF = [
    ['hiv', 'ВИЧ', 'ВИЧ-инфекция.', /ВИЧ|HIV/],
    ['hbv', 'Гепатит B', 'Хронический вирусный гепатит B.', new RegExp('гепатит[а-я]*\\s*[BВ]' + NOLET, 'i')],
    ['hcv', 'Гепатит C', 'Хронический вирусный гепатит C.', new RegExp('гепатит[а-я]*\\s*[CС]' + NOLET, 'i')],
  ];
  const ALF = { allergicReactions: ALG, diseases: INF };
  // фраза-отрицание («не отягощён», «отрицает», «нет») — ничего не утверждает
  const NEG = /отриц|не\s+отягощ|не\s+выявлен|отсутству|(^|[^а-яё])нет([^а-яё]|$)/i;
  const sentences = (t) => String(t || '').split(/(?<=[.;!\n])\s*/).map((x) => x.trim()).filter(Boolean);
  function detect(text, list) {
    const S = sentences(text).filter((x) => !NEG.test(x));
    return list.filter(([, , , re]) => S.some((x) => re.test(x))).map((x) => x[0]);
  }
  // включить / выключить пункт в тексте поля
  function toggleIn(text, list, k, def) {
    const it = list.find((x) => x[0] === k); if (!it) return text;
    const on = detect(text, list).includes(k);
    let S = sentences(text);
    if (on) S = S.filter((x) => NEG.test(x) || !it[3].test(x));
    else { S = S.filter((x) => !NEG.test(x)); S.push(it[2]); }
    const out = S.join(' ').trim();
    return out || def;
  }
  // для всех вкладок, медзаписи и значка на странице: { al: [подписи], inf: [подписи], keys: [ключи] }
  function alerts() {
    const A = anamData(); if (!A) return { al: [], inf: [], keys: [] };
    const a = detect(A.allergicReactions, ALG), i = detect(A.diseases, INF);
    return { al: ALG.filter((x) => a.includes(x[0])).map((x) => x[1]), inf: INF.filter((x) => i.includes(x[0])).map((x) => x[1]), keys: a.concat(i),
      allergyText: String(A.allergicReactions || '').trim(), diseasesText: String(A.diseases || '').trim() };
  }
  function alChips(fk, text) {
    const list = ALF[fk]; if (!list) return '';
    const on = detect(text, list);
    return '<div class="chips fch fal">' + list.map(([k, l]) => '<button class="chip' + (on.includes(k) ? ' on alr' : '') + '" data-falg="' + fk + '|' + k + '">' + (on.includes(k) ? '⚠ ' : '') + esc(l) + '</button>').join('') + '</div>';
  }
  const VIS_RE = /\n*Зубная формула:[^\n]*/;
  function anamScope() {
    const el = document.querySelector('[ng-controller="ClientMedicalCardFormController"]');
    for (let p = el && scopeOf(el); p; p = p.$parent) if (typeof p.save === 'function' && p.form && p.form.medicalClientInfoData) return p;
    return null;
  }
  function anamData() {
    const s = anamScope(); if (s) return s.form.medicalClientInfoData;
    const vf = document.querySelector('[ng-controller="VisitFormController"]');
    for (let p = vf && scopeOf(vf); p; p = p.$parent) if (p.form && p.form.clientInfo && p.form.clientInfo.medicalClientInfoData) return p.form.clientInfo.medicalClientInfoData;
    return null;
  }
  function loadFields(A) {
    FS = {};
    FIELDS.forEach((f) => {
      const cur = A && A[f.k] != null ? String(A[f.k]) : '';
      const st = { orig: cur, compl: [] };
      if (f.auto === 'visual') { st.rest = cur.replace(VIS_RE, '').trim() || EXT; st.src = 'auto'; }
      else if (f.auto === 'diag') st.src = cur.trim() ? 'sqns' : 'auto';
      else if (cur.trim()) { st.v = cur; st.src = 'sqns'; }
      else { st.v = f.def; st.src = 'def'; }
      if (st.src === 'sqns' && f.auto === 'diag') st.v = cur;
      FS[f.k] = st;
    });
  }
  function fieldVal(f) {
    const st = FS[f.k] || {};
    if (st.src === 'user' || st.src === 'sqns' || st.src === 'def' || st.src === 'chips') return st.v || '';
    if (f.auto === 'visual') return (st.rest ? st.rest + '\n' : '') + descr();
    if (f.auto === 'diag') return diagText();
    return st.v || '';
  }
  const complText = (keys) => (!keys.length ? 'Жалоб не предъявляет.' : 'Жалобы на ' + COMPL.filter(([k]) => keys.includes(k)).map(([, l]) => l).join(', ') + '.');
  const tableRow = () => { const r2 = {}; ALL.forEach((t) => { r2[colOf(t)] = letters(F.t[t], true, t); }); return r2; };
  // что изменится в «Анамнезе»: поля и клетки таблицы
  function anamChanges() {
    const A = anamData() || {}, T = A.dentalFormulaTable || {}, row = tableRow();
    const fields = FIELDS.filter((f) => fieldVal(f) !== (A[f.k] == null ? '' : String(A[f.k])));
    const cells = Object.keys(row).filter((c) => (row[c] || '') !== String(((T[c] || {})['1']) || ''));
    return { fields, cells, row };
  }
  // Форма «Анамнеза» — на вкладке «Общая информация». Нет её на странице — скрипт сохраняет визит (иначе при смене
  // вкладки SQNS спросит про сохранение, а без сохранения визит потеряется), переходит на «Общую информацию»,
  // делает fn(s) и возвращает врача на его вкладку. Визит не сохранился — fn(null), ничего не переключаем.
  async function withAnam(fn) {
    const s0 = anamScope(); if (s0) return fn(s0, false);
    const V = globalThis.SQNSMZ_SVCVIEW || {}, T = V.tabs; if (!T || !T.saveVisit) return fn(null, false);
    return T.hold(async () => {
      let saved = false;
      if (document.querySelector('[ng-controller="VisitFormController"]')) { const ok = await T.saveVisit(); if (!ok) return fn(null, false); saved = true; await sleep(500); }
      const h = T.href(/Общая\s+информ/i) || '#general';
      if (!(await T.go(h))) return fn(null, saved);
      let s = null; for (let i = 0; i < 60 && !(s = anamScope()); i++) await sleep(100);
      return fn(s, saved);
    });
  }
  function saveAnam(s) {
    return new Promise((res) => {
      let done = false; const fin = (ok) => { if (!done) { done = true; res(ok); } };
      try { s.save({}, () => fin(true), () => fin(false)); } catch (e) { fin(false); }
      setTimeout(() => fin(null), 20000);
    });
  }

  /* ---------------- для медзаписи (templates.js, блок «Зубная формула») ---------------- */
  const TOK = [[/^О$/, 'отсутствует'], [/^R$/, 'корень'], [/^С$/, 'кариес'], [/^Р$/, 'пульпит'], [/^Pt$/, 'периодонтит'], [/^П$/, 'пломба'], [/^Э$/, 'каналы запломбированы'],
    [/^Шс$/, 'стекловолоконный штифт'], [/^Шм$/, 'металлический штифт'], [/^Ш$/, 'штифт'], [/^Кв$/, 'культевая вкладка'], [/^ИК$/, 'искусственная коронка'],
    [/^Им$/, 'имплантат'], [/^Вр$/, 'временная коронка'], [/^В$/, 'винир / вкладка'], [/^Сп$/, 'зуб в съёмном протезе']];
  function tokMeaning(tk) {
    const m = tk.match(/^(К|И)\s+(\S+)$/);
    if (m) { const k = MAT_BY_A[m[2]]; return (m[1] === 'К' ? 'коронка ' : 'искусственный зуб ') + (k ? matL(k) : m[2]); }
    const kv = tk.match(/^Кв\((.+)\)$/);
    if (kv) return 'культевая вкладка (штыри: ' + kv[1].split(',').map((a) => { const r = Object.keys(TD.ROOT_SHORT).find((k) => TD.ROOT_SHORT[k] === a); return r ? TD.ROOT_NAME[r] : a; }).join(', ') + ')';
    if (tk === 'К') return 'коронка'; if (tk === 'И') return 'искусственный зуб (промежуточная часть)';
    const f = TOK.find(([re]) => re.test(tk)); return f ? f[1] : '';
  }
  // классическая таблица: буквы над верхними и под нижними зубами; строка подвижности — только если заполнена в «Анамнезе»
  function tableHtml() {
    const A = anamData() || {}, T = A.dentalFormulaTable || {};
    const L = {}; ALL.forEach((t) => { L[t] = letters(F.t[t], true, t); });
    const mob = (t) => String(((T[colOf(t)] || {})['0']) || '').trim();
    const hasMob = ALL.some((t) => mob(t));
    const td = (t, v, bold) => '<td style="border:1px solid #000;padding:1px 3px;min-width:20px;text-align:center' + (t === '21' || t === '31' ? ';border-left:3px solid #000' : '') + (bold ? ';font-weight:bold' : '') + '">' + esc(v) + '</td>';
    const row = (A2, fn, bold) => '<tr>' + A2.map((t) => td(t, fn(t), bold)).join('') + '</tr>';
    const U = SEQ.U, D = SEQ.L;
    const rows = (hasMob ? row(U, mob) : '') + row(U, (t) => L[t], true) + row(U, (t) => t) + row(D, (t) => t) + row(D, (t) => L[t], true) + (hasMob ? row(D, mob) : '');
    const used = [...new Set([].concat(...ALL.map((t) => (L[t] ? L[t].split('/') : []))))];
    const leg = used.map((tk) => [tk, tokMeaning(tk)]).filter((x) => x[1]).map(([tk, m]) => tk + ' — ' + m).join(', ');
    return '<table border="1" style="border-collapse:collapse;text-align:center;font-size:11px"><tbody>' + rows + '</tbody></table>' + (leg ? '<p>Обозначения: ' + esc(leg) + '.</p>' : '');
  }
  const visRest = () => { const st = FS.visualInspection || {}; return st.src === 'user' ? String(st.v || '').replace(VIS_RE, '').trim() : (st.rest || EXT); };
  // данные «Первичного приёма» для дневника: формула (текст, таблица, диагнозы) и поля «Анамнеза» (с несохранёнными правками на вкладке)
  function forDiary(page) {
    guard();
    if (!F) load({ page: () => page || null });
    if (!F || !F.src.j) return null;
    const v = (k) => fieldVal(FIELDS.find((f) => f.k === k));
    return {
      descr: descr(), html: tableHtml(), diag: diagText(), diags: diags(),
      anam: { complaints: v('complaints'), allergicReactions: v('allergicReactions'), diseases: v('diseases'), diseaseState: v('diseaseState'),
        external: visRest(), bite: v('bite'), oralHealth: v('oralHealth'), laboratoryData: v('laboratoryData') },
    };
  }

  /* ---------------- модель без вкладки: план лечения и печать ---------------- */
  // временно подменить модель (описание, буквы, таблица, схема считаются по F)
  function withModel(M, fn) { const prev = F; F = { t: M.t, links: M.links || {}, base: M.t, anchor: null, src: prev ? prev.src : {} }; try { return fn(); } finally { F = prev; } }
  // формула (JSON SQNS или облегчённая копия) + таблица «Анамнеза» + ортопедия из плана (omap: материалы, штифты, мосты)
  function modelFromJson(j, table, omaps) {
    const M = { t: {}, links: {} }; if (!j) return null;
    const T = table || {};
    const PND = pendOf(whoNow().cl);
    ALL.forEach((t) => { const x = fromStates(activeStates(j, t), t); fromCell(x, ((T[colOf(t)] || {})['1']), t); applyPend(x, t, PND); M.t[t] = x; });
    (omaps || []).forEach((om) => {
      if (!om || !om.t) return;
      Object.keys(om.t).forEach((t) => {
        const o2 = om.t[t], x = M.t[t]; if (!x || !o2) return;
        if (o2.perm && (o2.perm.k === 'crown' || o2.perm.k === 'pont') && x.cons && (x.cons.k === 'crown' || x.cons.k === 'pont')) x.cons.m = OMAT[o2.perm.m] || null;
        if (o2.post && (x.root === 'nat' || x.root === 'frag')) { x.post = o2.post; x.postRoot = x.postRoot || TD.defRoot(t); }
      });
      Object.keys(om.links || {}).forEach((k) => { if (om.links[k]) M.links[k] = true; });
    });
    ['U', 'L'].forEach((J) => SEQ[J].forEach((t, i) => {
      const n = SEQ[J][i + 1]; if (!n) return;
      const a = M.t[t], b = M.t[n];
      if (hasFix(a) && hasFix(b) && (a.cons.k === 'pont' || b.cons.k === 'pont')) M.links[lk(t, n)] = true;
    }));
    Object.keys(M.links).forEach((k) => { const [a, b] = k.split('-'); if (!hasFix(norm(M.t[a])) || !hasFix(norm(M.t[b]))) delete M.links[k]; });
    return M;
  }
  // неподвижная схема (план, печать): без точек «изменено» и без кружков-перемычек
  const staticSvg = (M) => withModel(M, () => TD.map({ view: (t) => Object.assign(view(t), { chg: false }), linked: (a, b) => !!F.links[lk(a, b)], cls: 'omap pmap', attr: 'data-pt',
    labels: (t) => esc(letters(F.t[t], false)) }));
  function clinicalSnapshot(json) {
    let j = json;
    try { if (typeof j === 'string') j = JSON.parse(j); } catch { return null; }
    if (!j?.permanentTeeth) return null;
    const model = {t:{},links:{}}, teeth = {};
    const labelOf = (entry, fallback) => String(
      (typeof entry === 'string' ? entry : entry?.name || entry?.title) || fallback
    ).trim().slice(0,160);
    for (const t of ALL) {
      if (!j.permanentTeeth[t]?.locations) continue;
      const active = activeStates(j,t).sort();
      model.t[t] = fromStates(active,t);
      teeth[t] = {states:active.map(code => {
        const [location,state] = code.split(':');
        const name = labelOf(j.stateNames?.[state],state.replace(/_/g,' '));
        const root = /^canal/.test(location) ? TD.canalRoot(t,location) : null;
        const fallbackArea = location === 'canalExtra' ? 'дополнительный канал' :
          root && TD.rootsOf(t).length > 1 ? TD.ROOT_NAME[root] + ' канал' : '';
        const area = labelOf(j.surfaceLocationNames?.[location] || j.locationNames?.[location],fallbackArea);
        return [code, name + (area ? ' · ' + area : '')];
      })};
    }
    if (!Object.keys(teeth).length) return null;
    for (const jaw of Object.values(SEQ)) jaw.forEach((t,i) => {
      const next = jaw[i+1], a = model.t[t], b = model.t[next];
      if (a && b && hasFix(a) && hasFix(b) && (a.cons.k === 'pont' || b.cons.k === 'pont'))
        model.links[lk(t,next)] = true;
    });
    return withModel(model, () => {
      for (const [t,tooth] of Object.entries(teeth)) {
        const {chg,...drawing} = view(t);
        tooth.view = drawing;
        tooth.label = letters(F.t[t],false,t);
      }
      return {teeth,links:Object.keys(model.links)};
    });
  }
  // схема формулы пациента для других вкладок (подготовка): рисунок не редактируется, клик — по атрибуту o.attr,
  // подписи и подсветка зубов — свои (o.labels, o.gcls)
  const mapSvg = (M, o) => withModel(M, () => TD.map({ view: (t) => Object.assign(view(t), { chg: false }), linked: (a, b) => !!F.links[lk(a, b)],
    cls: 'omap ' + (o.cls || ''), attr: o.attr || 'data-pt', labels: o.labels || null, gcls: o.gcls || null }));
  const MCACHE = new WeakMap();
  // модель формулы пациента по JSON формулы страницы (запоминается по объекту формулы)
  function modelOfPage(pg) {
    const j = pg && pg.formula; if (!j || typeof j !== 'object') return null;
    const tb = anamTable(), c = MCACHE.get(j);
    if (c && c.tb === tb) return c.M;
    const M = modelFromJson(j, tb); MCACHE.set(j, { tb, M }); return M;
  }
  // легенда для панели: только обозначения, которые есть на схеме
  function legendHtml(keys) {
    const C2 = TD.COL, it = (bg, bd, l, r) => '<span><i style="background:' + bg + ';border-color:' + bd + (r ? ';border-radius:50%' : '') + '"></i>' + l + '</span>';
    const ALL_IT = [['zr', it(C2.zr[0], C2.zr[1], 'цирконий')], ['em', it(C2.em[0], C2.em[1], 'керамика')], ['mk', it(C2.mk[0], '#475569', 'МК')], ['metal', it(C2.metal[0], C2.metal[1], 'металл')],
      ['plast', it(C2.plast[0], C2.plast[1], 'пластмасса')], ['stamp', it(C2.stamp[0], C2.stamp[1], 'штампованная')], ['ex', it(C2.ex[0], C2.ex[1], 'коронка (материал не указан)')],
      ['postMet', it(C2.postMet[0], C2.postMet[1], 'металлический штифт')], ['postFib', it(C2.postFib[0], C2.postFib[1], 'стекловолоконный штифт')], ['postGen', it(C2.postGen[0], C2.postGen[1], 'штифт')],
      ['impl', it(C2.impl[0], C2.impl[1], 'имплантат')], ['fill', it(C2.fill[0], C2.fill[1], 'пломба')], ['car', it(C2.car, C2.car, 'кариес', 1)],
      ['pulp', it(C2.pulp, '#7f1d1d', 'пульпит', 1)], ['perio', it('#fff', C2.perio, 'периодонтит', 1)], ['endo', it(C2.endo, C2.endo, 'каналы запломбированы')], ['temp', it('#fff', '#475569', 'временная (пунктир)')], ['base', it(C2.base[0], C2.base[1], 'съёмный протез')]];
    const use = ALL_IT.filter(([k]) => (keys || []).includes(k));
    return use.length ? '<div class="oleg">' + use.map((x) => x[1]).join('') + '</div>' : '';
  }
  // условные обозначения, которые реально есть на схеме (для легенды печати плана): группы цвета и отметки
  const legendKeysOf = (M) => withModel(M, () => {
    const K = new Set();
    ALL.forEach((t) => {
      const v = view(t);
      if (v.perm && (v.perm.k === 'crown' || v.perm.k === 'pont')) K.add(v.perm.g);
      if (v.perm && v.perm.k === 'ven') K.add('em');
      if (v.core) K.add('metal');
      if (v.post === 'met') K.add('postMet'); else if (v.post === 'fib') K.add('postFib'); else if (v.post) K.add('postGen');
      ['fill', 'pulp', 'temp', 'base'].forEach((k) => { if (v[k]) K.add(k); });
      if (v.car) K.add('car'); if (v.perio) K.add('perio'); if (v.endo) K.add('endo');
      if (v.root === 'impl') K.add('impl');
    });
    return [...K];
  });
  const anamTable = () => { const A = anamData(); return (A && A.dentalFormulaTable) || {}; };
  // текущая формула пациента (с правками на вкладке, если открывали)
  function current(page) { guard(); if (!F) load({ page: () => page || null }); return F && F.src.j ? { t: F.t, links: F.links } : null; }
  async function printNow(API) {
    const PR = globalThis.SQNSMZ_PRINT; if (!PR || !PR.printFormula) { API.toast('Модуль печати не загружен', 'bad'); return; }
    if (!F || !F.src.j) { API.toast('Зубная формула не найдена', 'warn'); return; }
    await PR.printFormula(API);
  }

  // «Первичный приём» уже заполнен: аллергии и инфекции — только эти два поля, сразу в «Анамнез»
  async function writeAlerts(API) {
    if (BUSY) return;
    BUSY = true; API.rerender();
    await withAnam(async (s) => {
    if (!s) { API.toast('«Анамнез» не открылся (визит не сохранился?) — попробуйте ещё раз', 'bad'); return; }
    const M = s.form.medicalClientInfoData, keys = ['allergicReactions', 'diseases'], prev = {};
    keys.forEach((k) => { prev[k] = M[k]; });
    ap(s, () => keys.forEach((k) => { M[k] = fieldVal(FIELDS.find((f) => f.k === k)); }));
    const ok = await saveAnam(s);
    if (ok) { keys.forEach((k) => { FS[k].orig = M[k]; FS[k].v = M[k]; FS[k].src = 'sqns'; }); API.toast('«Анамнез» сохранён', 'ok'); }
    else { ap(s, () => keys.forEach((k) => { M[k] = prev[k]; })); API.toast('«Анамнез» не сохранился — попробуйте ещё раз', 'bad'); }
    });
    BUSY = false; API.rerender();
  }

  /* ---------------- таблица «Анамнеза» после «Услуг» / «Из плана» ---------------- */
  // Формула SQNS изменилась услугами — таблица формулы в «Анамнезе» догоняет её: буквы по зубам и материал коронок
  // (omaps — ортопедия сценария). «Анамнез» сохраняется сразу, если карточка («Общая информация») есть на странице;
  // иначе материал ждёт (pend) и запишется кнопкой во вкладке «Зубная формула» или следующим добавлением услуг.
  async function afterServices(omaps) {
    const who = whoNow(); if (!who.cl) return { ok: false, pending: false };
    pendAdd(who.cl, hintsOf(omaps));
    guard();
    if (BUSY || (F && !fresh())) return { ok: false, pending: true };   // формулу правят во вкладке — запишется оттуда
    if (!anamScope() && !Object.keys(hintsOf(omaps)).length) return { ok: false, pending: true };   // без материала коронок вкладку не трогаем
    return withAnam((s) => tableWrite(s, who));
  }
  async function tableWrite(s, who) {
    if (!s) return { ok: false, pending: true };
    const fx = FXo(), comp = fx && fx.fComp(), j = comp && fx.fJson(comp); if (!j) return { ok: false, pending: true };
    const A = s.form.medicalClientInfoData, T = A.dentalFormulaTable && typeof A.dentalFormulaTable === 'object' ? A.dentalFormulaTable : {};
    const M = modelFromJson(j, T, []);
    const cells = ALL.map((t) => [colOf(t), letters(M.t[t], true, t)]).filter(([c, v]) => (v || '') !== String(((T[c] || {})['1']) || ''));
    if (cells.length) {
      ap(s, () => {
        const T2 = A.dentalFormulaTable && typeof A.dentalFormulaTable === 'object' ? A.dentalFormulaTable : (A.dentalFormulaTable = {});
        cells.forEach(([c, v]) => { T2[c] = Object.assign({}, T2[c] || {}, { 1: v }); });
      });
      const ok = await saveAnam(s);
      if (!ok) return { ok: false, pending: true };
    }
    pendDrop(who.cl);
    if (F) F = null;   // вкладка перечитает формулу и таблицу
    return { ok: true, cells: cells.length };
  }

  /* ---------------- запись ---------------- */
  async function doWrite(API) {
    if (BUSY || !F) return;
    BUSY = true; API.rerender();
    const res = { f: 0, a: 0, msg: [] };
    try {
      // 1. зубная формула SQNS
      const fx = FXo(), comp = fx.fComp(), j = comp && fx.fJson(comp);
      let fch = [];
      if (comp && j) {
        fch = fx.formulaChanges(j, allOps());
        if (fch.length) { fx.applyChanges(comp, fch); res.f = fch.length; }
      } else if (allOps().length) res.msg.push('зубная формула на странице не найдена — в неё не внесено');
      // 2. «Анамнез»
      const C = anamChanges();
      if (MODE === 'formula') C.fields = [];   // во вкладке «Зубная формула» поля «Анамнеза» не пишутся, только таблица формулы
      let prevA = null, s = null;
      if (C.fields.length || C.cells.length) await withAnam(async (s1, saved) => {
        s = s1; if (saved) res.saved = true;
        if (!s) res.msg.push('«Анамнез» не записан: визит не сохранился или «Общая информация» не открылась — сохраните визит и нажмите «Записать» ещё раз' + (res.f ? ' (формула уже внесена)' : ''));
        else {
          const M = s.form.medicalClientInfoData;
          prevA = { f: {}, T: clone(M.dentalFormulaTable) };
          C.fields.forEach((f) => { prevA.f[f.k] = M[f.k]; });
          ap(s, () => {
            C.fields.forEach((f) => { M[f.k] = fieldVal(f); });
            const T = M.dentalFormulaTable && typeof M.dentalFormulaTable === 'object' ? M.dentalFormulaTable : (M.dentalFormulaTable = {});
            C.cells.forEach((c) => { T[c] = Object.assign({}, T[c] || {}, { 1: C.row[c] }); });
          });
          const ok = await saveAnam(s);
          if (ok) { res.a = C.fields.length + C.cells.length; pendDrop(F.cl); }
          else res.msg.push(ok === null ? '«Анамнез» не ответил на сохранение — проверьте вкладку «Общая информация»' : '«Анамнез» не сохранился — сохраните его вручную на вкладке «Общая информация»');
        }
      });
      DONE = { saved: !!res.saved, fch, comp, prevA, s, base: clone(F.base), baseLinks: clone(F.baseLinks), fText: comp && j && fch.length ? fx.changesText(j, fch, API) : [] };
      if (MODE === 'formula') FEDIT = false;
      F.base = clone(F.t); F.baseLinks = clone(F.links);
      FIELDS.forEach((f) => { const st = FS[f.k]; st.orig = fieldVal(f); });
      API.toast((res.f ? 'Формула: изменений ' + res.f + '. ' : '') + (res.a ? '«Анамнез» сохранён. ' : '') + (res.f ? (res.saved ? 'Визит сохранён.' : 'Сохраните визит.') : '') + (res.msg.length ? ' ' + res.msg.join('; ') : ''), res.msg.length ? 'warn' : 'ok');
    } catch (e) {
      console.warn('[Медзапись] первичный приём', e);
      API.toast('Ошибка: ' + ((e && e.message) || e), 'bad');
    }
    BUSY = false; API.rerender();
  }
  async function doUndo(API) {
    if (!DONE || BUSY) return;
    BUSY = true; API.rerender();
    const msg = [];
    try {
      const fx = FXo();
      if (DONE.fch && DONE.fch.length) {
        const comp = DONE.comp && !DONE.comp.$$destroyed ? DONE.comp : fx.fComp();
        try { fx.applyChanges(comp, fx.invert(DONE.fch)); } catch (e) { msg.push('формулу вернуть не удалось — проверьте её'); }
      }
      if (DONE.prevA && DONE.s) {
        const s = DONE.s, M = s.form.medicalClientInfoData, P = DONE.prevA;
        ap(s, () => { Object.keys(P.f).forEach((k) => { M[k] = P.f[k]; }); M.dentalFormulaTable = P.T; });
        const ok = await saveAnam(s); if (!ok) msg.push('«Анамнез» вернуть не удалось');
      }
      F.base = DONE.base; F.baseLinks = DONE.baseLinks;
      const A = anamData(); FIELDS.forEach((f) => { FS[f.k].orig = A && A[f.k] != null ? String(A[f.k]) : ''; });
      DONE = null;
      if (MODE === 'formula' && !FEDIT) { F.t = clone(F.base); F.links = clone(F.baseLinks); }
      API.toast('Запись отменена' + (msg.length ? ': ' + msg.join('; ') : ''), msg.length ? 'warn' : 'ok');
    } catch (e) { API.toast('Ошибка: ' + ((e && e.message) || e), 'bad'); }
    BUSY = false; API.rerender();
  }

  /* ---------------- рисунок ---------------- */
  function view(t) {
    const x = norm(F.t[t]), c = x.cons || {}, v = { root: x.root };
    if (x.root === 'impl') v.sup = c.k === 'crown' ? 'tb' : null;
    if (c.k === 'rem') { v.base = true; v.acTooth = true; return v; }
    if (c.k === 'crown' || c.k === 'pont' || c.k === 'unrem') v.perm = { k: c.k === 'pont' ? 'pont' : 'crown', g: MAT[c.m] ? MAT[c.m].g : 'ex' };
    if (c.k === 'ven') v.perm = { k: 'ven' };
    if (c.k === 'temp') v.temp = true;
    if (x.core) { v.core = 'metal'; v.coreRoots = x.coreRoots; }
    v.post = x.post; v.postRoot = x.postRoot; v.car = x.car === 'sec' ? 'sec' : !!x.car; v.fill = x.fill; v.endo = x.endo; v.pulp = x.pulp; v.perio = x.perio;
    v.chg = !!(F.base && key(F.t[t]) !== key(F.base[t]));
    return v;
  }
  function svg() {
    return TD.map({
      view, anchor: F.anchor, attr: 'data-ft', linkAttr: 'data-flk', cls: 'omap fmap',
      linked: (a, b) => !!F.links[lk(a, b)],
      linkBtn: (a, b) => hasFix(peek(a)) && hasFix(peek(b)),
      labels: (t) => esc(letters(F.t[t], false)),
      // зоны корней — только если в формуле SQNS у корней свои каналы (у 14 / 24 там один общий — статус на весь зуб)
      roots: (t) => { const x = peek(t); return (x.root === 'nat' || x.root === 'frag') && canalLocs(t).some((l) => TD.canalRoot(t, l)); }, rootAttr: 'data-fr',
    });
  }

  // формула уже внесена в медзапись? — ищем таблицу формулы (строка 18…28 / 48…38) в дневниках пациента
  const FTAB_RE = /<table[\s\S]*?>\s*18\s*<\/td>[\s\S]*?>\s*48\s*<\/td>/;
  function diaryDates(pg) {
    const out = [], hit = (j) => (j.journalItems || []).some((it) => FTAB_RE.test(String(it.content || '')));
    ((pg && pg.history && pg.history.visits) || []).forEach((v) => (v.journals || []).forEach((j) => { if (hit(j)) out.push(j.startDate || v.date || v.startDate || ''); }));
    ((pg && pg.visitJournals) || []).forEach((j) => { if (hit(j)) out.push(j.startDate || ''); });
    return [...new Set(out.map((d) => String(d || '').split(' ')[0]))];
  }
  function wipeAll() { remember(); ALL.forEach((t) => { F.t[t] = blank(); }); F.links = {}; F.anchor = null; WIPE = null; }
  const wipeHtml = () => !WIPE ? '' : '<div class="fwipe"><b>⚠️ Эта формула уже внесена в медзапись' + (WIPE.dates.filter(Boolean).length ? ' (дневник от ' + esc(WIPE.dates.filter(Boolean).join(', ')) + ')' : '') + '.</b> ' +
    'Уверены, что хотите очистить формулу? Все зубы станут интактными; в SQNS и «Анамнез» это попадёт только после «Записать». Таблица в уже сделанной медзаписи не изменится.' +
    '<div class="fwb"><button class="btn sec2" data-fwipe="no">Отмена</button><button class="btn dang" data-fwipe="yes">Да, очистить</button></div></div>';

  /* ---------------- панель ---------------- */
  function palette() {
    const cell = (b) => {
      const on = b.k === BR.act ? ' on' : '', v = selOf(b);
      if (b.icon) return '<div class="obr oer' + on + '" data-fbr="' + b.k + '" title="Ластик — очистить зуб">' + ERASER + '<b>' + esc(b.l) + '</b></div>';
      return '<div class="obr' + on + '" data-fbr="' + b.k + '"' + (b.t ? ' title="' + esc(b.t) + '"' : '') + '><b>' + esc(b.l) + '</b>' +
        (b.o ? '<select data-fbs="' + b.k + '">' + b.o.map((x) => '<option value="' + x.v + '"' + (x.v === v ? ' selected' : '') + '>' + esc(x.l) + '</option>').join('') + '</select>' : '') + '</div>';
    };
    return '<div class="fpal">' + GROUPS.map(([g, list]) => (g ? '<div class="fgl">' + esc(g) + '</div>' : '<div class="fgl"></div>') + list.map(cell).join('')).join('') +
      '<div class="ohist"><button data-fundo="1" title="Отменить действие"' + (H.past.length ? '' : ' disabled') + '>↶</button><button data-fredo="1" title="Вернуть действие"' + (H.fut.length ? '' : ' disabled') + '>↷</button>' +
      '<button class="oclr" data-fclr="1" title="Вернуть формулу пациента">✕</button></div></div>';
  }
  function menuHtml() {
    if (!MENU) return '';
    const x = peek(MENU.t);
    const items = BRUSHES.filter((b) => b.k !== 'bridge').map((b) => {
      const opts = b.o || [{ v: 'on', l: '' }];
      return opts.map((op, i) => {
        const on = b.k !== 'erase' && isOn(x, b.k, op.v);
        const ol = b.k === 'car' || b.k === 'post' ? op.l.toLowerCase() : op.l;
        const lbl = b.o ? (i === 0 ? b.l + ': ' : '') + ol : b.l;
        return '<button class="fmi' + (on ? ' on' : '') + (b.o && i ? ' sub' : '') + '" data-fmi="' + b.k + '|' + op.v + '">' + (on ? '✓ ' : '') + esc(lbl) + '</button>';
      }).join('');
    }).join('');
    return '<div class="fmenu" style="left:' + MENU.x + 'px;top:' + MENU.y + 'px"><div class="fmh">Зуб ' + fmt(MENU.t) + '<button data-fmx="1">×</button></div><div class="fmb">' + items + '</div></div>';
  }
  function fieldsHtml() {
    const A = anamData();
    return FIELDS.map((f) => {
      const st = FS[f.k] || {}, v = fieldVal(f), orig = st.orig || '';
      const src = st.src === 'chips' ? '' : st.src === 'user' ? badge('warn', 'правлено') : st.src === 'sqns' ? badge('ok', 'из карточки') : st.src === 'auto' ? badge('ok', 'по формуле') : v ? badge('warn', 'по умолчанию') : '';
      const repl = orig.trim() && v !== orig ? badge('warn', 'заменит') : '';
      const reset = st.src === 'user' || (f.auto && st.src === 'sqns') ? '<button class="rs" data-ffr="' + f.k + '" title="' + (f.auto ? 'Собрать по формуле' : 'Вернуть') + '">↺</button>' : '';
      let chips = '';
      if (f.chips === 'compl') chips = '<div class="chips fch">' + '<button class="chip' + (!st.compl.length && (st.src === 'def' || st.src === 'chips') ? ' on' : '') + '" data-fcc="none">Жалоб нет</button>' + COMPL.map(([k, l]) => '<button class="chip' + (st.compl.includes(k) ? ' on' : '') + '" data-fcc="' + k + '">' + esc(l) + '</button>').join('') + '</div>';
      if (ALF[f.k]) chips = alChips(f.k, v);
      if (f.chips === 'bite') chips = '<div class="chips fch">' + BITE.map((b) => '<button class="chip' + (v.trim() === b + '.' ? ' on' : '') + '" data-fbite="' + esc(b) + '">' + esc(b) + '</button>').join('') + '</div>';
      return '<div class="pf"><div class="lb">' + esc(f.l) + '<span class="sp"></span>' + src + repl + reset + '</div>' + chips + '<textarea data-ff="' + f.k + '" placeholder="—">' + esc(v) + '</textarea></div>';
    }).join('') + (A ? '' : '<div style="margin-top:4px">' + badge('warn', 'карточка пациента не найдена — поля запишутся, когда откроется «Общая информация»') + '</div>');
  }
  // «Первичный приём» уже заполнен: в «Анамнезе» карточки есть хоть одно поле
  function filled() { const A = anamData(); return !!A && FIELDS.some((f) => String(A[f.k] == null ? '' : A[f.k]).trim()); }
  function render(API, mode) {
    MODE = mode === 'formula' ? 'formula' : 'prim';
    guard();
    if (!F) load(API);
    if (MODE === 'prim' && !REFILL && !DONE && filled()) return renderPrimView(API);
    if (MODE === 'formula' && !FEDIT) return renderFormulaView(API);
    let h = '';
    const fx = FXo(), comp = fx && fx.fComp(), hasVisit = !!document.querySelector('[ng-controller="VisitFormController"]');
    const iss = [];
    if (!F.src.j) iss.push({ lvl: 'bad', text: 'Зубная формула пациента не найдена — откройте карточку пациента с визитом' });
    else if (!comp) iss.push({ lvl: 'warn', text: 'Формула только для просмотра: откройте визит пациента, чтобы записать изменения' });
    if (comp && !hasVisit) iss.push({ lvl: 'warn', text: 'Визит не открыт — изменения формулы сохранятся только вместе с визитом' });
    // предупреждения — сверху: без открытого визита формулы нет
    if (iss.length) h += '<div class="sec"><h2>Проверка</h2><div class="iss">' + iss.map((i) => '<div class="' + i.lvl + '">' + (i.lvl === 'bad' ? '⛔' : '⚠️') + ' ' + esc(i.text) + '</div>').join('') + '</div></div>';
    // формула
    const b = brush(BR.act) || brush('car');
    const hint = F.anchor ? '<div class="ohint">Мост от ' + fmt(F.anchor) + ': нажмите последнюю опору · <button class="link" data-fanc="1">отмена</button></div>'
      : BR.act === 'bridge' ? '<div class="ohint">Мост: нажмите первую и последнюю опору — между ними отсутствующие зубы станут промежуточной частью</div>'
        : '<div class="ohint">«' + esc(b.l) + '»: нажмите на зуб или проведите по ряду.' + (ROOT_BR.includes(BR.act) ? ' У многокорневых зубов клик по корню — только на этот корень.' : '') + ' Правый клик (долгое нажатие) — меню зуба.</div>';
    const msg = MSG ? '<div style="margin:6px 0">' + badge('warn', MSG) + '</div>' : ''; MSG = '';
    const leg = '<div class="oleg">' + TD.LEGEND.map(([g, l]) => [g, g === 'ex' ? 'ИК (материал не указан)' : l]).map(([g, l]) => '<span><i style="background:' + TD.COL[g][0] + ';border-color:' + TD.COL[g][1] + '"></i>' + l + '</span>').join('') +
      '<span><i style="background:' + TD.COL.fill[0] + ';border-color:' + TD.COL.fill[1] + '"></i>пломба</span><span><i style="background:' + TD.COL.car + ';border-color:' + TD.COL.car + ';border-radius:50%"></i>кариес</span>' +
      '<span><i style="background:' + TD.COL.pulp + ';border-color:#7f1d1d;border-radius:50%"></i>пульпит</span><span><i style="border:2px solid ' + TD.COL.perio + ';border-radius:50%;background:#fff"></i>периодонтит</span>' +
      '<span><i style="background:' + TD.COL.endo + ';border-color:' + TD.COL.endo + ';width:4px"></i>эндо</span><span><i style="background:#4f46e5;border-color:#4f46e5;border-radius:50%;width:8px;height:8px"></i>изменено</span></div>';
    const empty = ALL.every((t) => key(F.t[t]) === key(blank())) && !Object.keys(F.links).length;
    const clr = F.src.j ? '<div class="fclr"><button class="link" data-fwipe="ask"' + (empty ? ' disabled title="Формула уже пустая"' : ' title="Все зубы — интактные"') + '>🗑 Очистить формулу</button></div>' : '';
    h += '<div class="sec"><h2>Зубная формула</h2><div class="card">' + palette() + hint + msg + '<div class="fwrap">' + svg() + '</div>' + leg + clr + wipeHtml() + menuHtml() + '</div></div>';
    // что изменится
    const ch = F.src.j && fx ? fx.formulaChanges(F.src.j, allOps()) : [];
    const T = ch.length && fx ? fx.changesText(F.src.j, ch, API) : [];
    const C = anamChanges();
    if (MODE === 'formula') C.fields = [];
    const onlyMat = changedTeeth().filter((t) => sqnsKey(F.t[t]) === sqnsKey(F.base[t]));
    h += '<div class="sec"><h2>Будет записано</h2><div class="card">' +
      (T.length ? '<div class="flbl">В зубную формулу SQNS</div><div class="fdiff">' + fx.fDiffH(T) + '</div>' : '<div class="hint" style="margin:0">Зубная формула SQNS: без изменений' + (onlyMat.length ? ' (материал ' + fmtL(onlyMat) + ' — только в «Анамнез»)' : '') + '</div>') +
      '<div class="flbl" style="margin-top:8px">В «Анамнез» карточки</div><div class="hint" style="margin:0">' +
      (C.fields.length || C.cells.length ? (C.fields.length ? 'поля: ' + C.fields.map((f) => f.l.toLowerCase()).join(', ') : '') + (C.cells.length ? (C.fields.length ? '; ' : '') + 'таблица формулы: ' + C.cells.length + ' ' + (C.cells.length === 1 ? 'клетка' : 'клеток') : '') : 'без изменений') + '</div>' +
      (DONE && DONE.fText && DONE.fText.length ? '<div class="flbl" style="margin-top:8px">Внесено в формулу</div><div class="fdiff">' + fx.fDiffH(DONE.fText) + '</div>' : '') + '</div></div>';
    // анамнез
    if (MODE === 'formula') C.fields = [];
    else h += '<div class="sec"><h2>Анамнез · карточка пациента</h2><div class="card">' + fieldsHtml() + '<details class="flegd"><summary>Буквы в таблице формулы</summary><div class="hint">' + esc(LEGEND_TXT) + '</div></details></div></div>';
    if (MODE === 'formula' && F.src.j) h = '<div class="sec"><div class="card"><div class="hint" style="margin:0">' + esc(descr() || 'В формуле нет отметок.') + '</div></div></div>' + h;
    if (MODE === 'prim' && REFILL) h = '<div class="sec"><div class="card pp-pend"><b>Перезаполнение первичного приёма</b><div class="hint" style="margin:4px 0 0">Поля «Анамнеза» и формула — как при первом приёме. <button class="link" data-fview="1">Отмена — к просмотру</button></div></div></div>' + h;
    const nothing = !ch.length && !C.fields.length && !C.cells.length;
    const foot = (DONE ? '<div class="ftnote">✓ Записано. ' + (DONE.saved ? 'Визит и «Анамнез» сохранены.' : 'Формулу сохраните кнопкой «Сохранить» в визите; «Анамнез» уже сохранён.') + '</div><button class="btn sec2" id="fundo"' + (BUSY ? ' disabled' : '') + '>↶ Отменить запись</button>' : '') +
      (MODE === 'formula' ? (() => { const ed = changedTeeth().length > 0 || JSON.stringify(F.links || {}) !== JSON.stringify(F.baseLinks || {});
        return '<button class="btn sec2" id="fviewb" title="' + (ed ? 'Изменения на схеме не записаны — они сбросятся' : 'Вернуться к просмотру') + '">' + (ed ? '✕ Отменить правку' : '← К просмотру') + '</button>'; })() : '') +
      '<button class="btn pri" id="fwrite"' + (BUSY || nothing || !F.src.j ? ' disabled' : '') + '>' + (BUSY ? 'Записываю…' : nothing ? 'Изменений нет' : MODE === 'formula' ? 'Записать в формулу' : 'Записать в формулу и «Анамнез»') + '</button>';
    return { body: h, foot };
  }
  // «Зубная формула» — просмотр: схема формулы пациента, описание, легенда; печать и «Редактировать» — в подвале
  function renderFormulaView(API) {
    const fx = FXo(), comp = fx && fx.fComp();
    let h = '';
    if (!F.src.j) return { body: '<div class="sec"><div class="iss"><div class="bad">⛔ Зубная формула пациента не найдена — откройте карточку пациента с визитом</div></div></div>', foot: '' };
    const M = { t: F.t, links: F.links };
    h += '<div class="sec"><div class="card"><div class="fwrap">' + staticSvg(M) + '</div>' + legendHtml(legendKeysOf(M)) +
      '<div class="fdescr">' + esc(descr() || 'В формуле нет отметок.') + '</div></div></div>';
    if (DONE) h = '<div class="sec"><div class="card pp-pend"><b>✓ Изменения внесены в формулу</b>' + (DONE.fText && DONE.fText.length ? '<div class="fdiff" style="margin-top:6px">' + fx.fDiffH(DONE.fText) + '</div>' : '') +
      '<div class="hint" style="margin:6px 0 0">' + (DONE.saved ? 'Визит сохранён вместе с формулой.' : 'Формула сохранится вместе с визитом — нажмите «Сохранить» в визите.') + '</div></div></div>' + h;
    const canPrint = globalThis.SQNSMZ_PRINT && (!globalThis.SQNSMZ_DOCTORS || globalThis.SQNSMZ_DOCTORS.allowed('print'));
    const foot = (DONE ? '<button class="btn sec2" id="fundo"' + (BUSY ? ' disabled' : '') + '>↶ Отменить запись</button>' : '') + '<span style="flex:1"></span>' +
      (canPrint ? '<button class="btn sec2" id="fprint" title="Печать зубной формулы">🖨 Печать</button>' : '') +
      '<button class="btn pri" id="fedit"' + (comp ? '' : ' title="Визит не открыт — изменения можно будет только посмотреть"') + '>✎ Редактировать</button>';
    void API;
    return { body: h, foot };
  }
  // «Первичный приём» после заполнения: только просмотр — схема и поля «Анамнеза» текстом; «Перезаполнить» — правка как раньше
  function renderPrimView(API) {
    const A = anamData() || {};
    let h = '<div class="sec"><h2>Зубная формула</h2><div class="card">' + (F.src.j ? '<div class="fwrap">' + staticSvg({ t: F.t, links: F.links }) + '</div><div class="hint" style="margin:6px 2px 0">' + esc(descr() || 'В формуле нет отметок.') + '</div>' : '<div class="hint">Зубная формула пациента не найдена</div>') +
      '<div class="hint" style="margin:8px 2px 0">Посмотреть, изменить и распечатать текущую формулу — кнопка «Зубная формула».</div></div></div>';
    // аллергии и инфекции — можно поменять без перезаполнения всего приёма
    const AF = ['allergicReactions', 'diseases'], chg = AF.filter((k) => FS[k] && fieldVal(FIELDS.find((f) => f.k === k)) !== String(A[k] == null ? '' : A[k]));
    h += '<div class="sec"><h2>Аллергии и инфекции</h2><div class="card">' + AF.map((k) => { const f = FIELDS.find((x) => x.k === k), v = fieldVal(f);
      return '<div class="pf"><div class="lb">' + esc(f.l) + '</div>' + alChips(k, v) + '<div class="hv">' + esc(v || '—') + '</div></div>'; }).join('') +
      (chg.length ? '<div class="pp-acts"><button class="link" data-falx="1">Отмена</button><button class="btn pri" id="falw" style="flex:none"' + (BUSY ? ' disabled' : '') + '>' + (BUSY ? 'Записываю…' : 'Записать в «Анамнез»') + '</button></div>' : '') + '</div></div>';
    h += '<div class="sec"><h2>Анамнез · карточка пациента</h2><div class="card">' + FIELDS.filter((f) => !ALF[f.k]).map((f) => { const v = String(A[f.k] == null ? '' : A[f.k]).trim();
      return '<div class="pf"><div class="lb">' + esc(f.l) + '</div><div class="hv">' + (v ? esc(v).replace(/\n/g, '<br>') : '<span class="muted">—</span>') + '</div></div>'; }).join('') + '</div></div>';
    void API;
    return { body: h, foot: '<span class="hint" style="flex:1">Первичный приём заполнен</span><button class="btn sec2" id="fformula">🦷 Зубная формула</button><button class="btn pri" id="frefill">✎ Перезаполнить</button>' };
  }

  // протяжка кистью по ряду: первый зуб решает — ставим или снимаем
  let DRAG = null, LP = null;
  function strokeAt(t, API) {
    if (!DRAG || DRAG.done.has(t)) return;
    DRAG.done.add(t);
    const m = setBrush(t, DRAG.k, DRAG.v, DRAG.on); if (m) MSG = m;
    API.rerender();
  }
  let WIN = false, CUR_API = null, ROOTN = null;
  function winHandlers() {
    if (WIN) return; WIN = true;
    window.addEventListener('pointermove', (e) => {
      if (LP && (Math.abs(e.clientX - LP.x) > 6 || Math.abs(e.clientY - LP.y) > 6)) { clearTimeout(LP.tm); LP = null; }
      if (!DRAG || !ROOTN || !CUR_API) return;
      const el = ROOTN.elementFromPoint ? ROOTN.elementFromPoint(e.clientX, e.clientY) : null;
      const g = el && el.closest && el.closest('[data-ft]');
      if (g) strokeAt(g.getAttribute('data-ft'), CUR_API);
    }, true);
    const end = () => {
      if (LP) { clearTimeout(LP.tm); LP = null; }
      if (!DRAG) return;
      if (snap() !== DRAG.before) remember(DRAG.before);
      DRAG = null; if (CUR_API) CUR_API.rerender();
    };
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
  }
  function bind(P, API) {
    CUR_API = API; ROOTN = P.getRootNode(); winHandlers();
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    on('[data-fbr]', 'click', (e) => {
      const k = e.currentTarget.dataset.fbr; if (BR.act === k) return;
      BR.act = k; F.anchor = null; saveBR();
      if (e.target.tagName === 'SELECT') { P.querySelectorAll('[data-fbr]').forEach((d) => d.classList.toggle('on', d.dataset.fbr === k)); return; }   // список не закрываем
      API.rerender();
    });
    on('[data-fbs]', 'change', (e) => { const k = e.currentTarget.dataset.fbs; BR.sel[k] = e.currentTarget.value; BR.act = k; saveBR(); API.rerender(); });
    on('[data-ft]', 'pointerdown', (e) => {
      if (e.button !== 0) return;
      const t = e.currentTarget.getAttribute('data-ft');
      if (MENU) { MENU = null; }
      // долгое нажатие (палец / перо) — меню зуба
      if (e.pointerType !== 'mouse') {
        const x = e.clientX, y = e.clientY;
        LP = { x, y, tm: setTimeout(() => { LP = null; if (DRAG) { restoreSnap(DRAG.before); DRAG = null; } openMenu(t, x, y, P); API.rerender(); }, 550) };
      }
      e.preventDefault();
      const k = BR.act, b = brush(k), v = selOf(b);
      // клик по корню: статус только на этот корень (без протяжки)
      const rz = e.target && e.target.closest ? e.target.closest('[data-fr]') : null;
      if (rz && ROOT_BR.includes(k)) { const before = snap(); const m = setRoot(t, k, v, rz.getAttribute('data-fr')); if (m) MSG = m; if (snap() !== before) remember(before); API.rerender(); return; }
      if (k === 'bridge') { const before = snap(); const m = setBrush(t, k, v, true); if (m) MSG = m; if (snap() !== before) remember(before); API.rerender(); return; }
      DRAG = { k, v, on: k === 'erase' ? true : !isOn(peek(t), k, v), done: new Set(), before: snap() };
      strokeAt(t, API);
    });
    on('[data-ft]', 'contextmenu', (e) => { e.preventDefault(); if (DRAG) { restoreSnap(DRAG.before); DRAG = null; } openMenu(e.currentTarget.getAttribute('data-ft'), e.clientX, e.clientY, P); API.rerender(); });
    on('[data-flk]', 'pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); remember(); const k = e.currentTarget.getAttribute('data-flk'); F.links[k] = !F.links[k]; cleanLinks(); API.rerender(); });
    on('[data-fmi]', 'click', (e) => { const [k, v] = e.currentTarget.dataset.fmi.split('|'); const t = MENU.t, before = snap(); const m = setBrush(t, k, v, k === 'erase' ? true : !isOn(peek(t), k, v)); if (m) MSG = m; if (snap() !== before) remember(before); MENU = null; API.rerender(); });
    on('[data-fmx]', 'click', () => { MENU = null; API.rerender(); });
    on('[data-fundo]', 'click', () => { if (!H.past.length) return; H.fut.push(snap()); restoreSnap(H.past.pop()); API.rerender(); });
    on('[data-fredo]', 'click', () => { if (!H.fut.length) return; H.past.push(snap()); restoreSnap(H.fut.pop()); API.rerender(); });
    on('[data-fclr]', 'click', () => { remember(); F.t = clone(F.base); F.links = clone(F.baseLinks); F.anchor = null; API.rerender(); });
    on('[data-fanc]', 'click', () => { F.anchor = null; API.rerender(); });
    on('[data-fwipe]', 'click', (e) => {
      const a = e.currentTarget.dataset.fwipe;
      if (a === 'no') WIPE = null;
      else if (a === 'yes') wipeAll();
      else {
        let pg = null; try { pg = API.freshPage ? API.freshPage() : API.page && API.page(); } catch (x) { /* */ }
        const dates = diaryDates(pg);
        if (dates.length) WIPE = { dates }; else wipeAll();
      }
      API.rerender();
    });
    // поля «Анамнеза»
    on('[data-ff]', 'input', (e) => { const k = e.target.dataset.ff; const st = FS[k]; st.v = e.target.value; st.src = 'user'; });
    on('[data-ff]', 'change', () => API.rerender());
    on('[data-ff]', 'keydown', (e) => e.stopPropagation());
    on('[data-ffr]', 'click', (e) => { const k = e.currentTarget.dataset.ffr, f = FIELDS.find((x) => x.k === k), st = FS[k];
      if (f.auto) { st.src = 'auto'; if (f.auto === 'visual') st.rest = String(st.orig || '').replace(VIS_RE, '').trim() || EXT; }
      else if (st.orig && st.orig.trim()) { st.v = st.orig; st.src = 'sqns'; } else { st.v = f.def; st.src = 'def'; }
      API.rerender(); });
    on('[data-fcc]', 'click', (e) => { const k = e.currentTarget.dataset.fcc, st = FS.complaints;
      st.compl = k === 'none' ? [] : st.compl.includes(k) ? st.compl.filter((x) => x !== k) : st.compl.concat(k);
      st.v = complText(st.compl); st.src = 'chips'; API.rerender(); });
    on('[data-falg]', 'click', (e) => {
      const [fk, k] = e.currentTarget.dataset.falg.split('|'), f = FIELDS.find((x) => x.k === fk), st = FS[fk]; if (!f || !st) return;
      st.v = toggleIn(fieldVal(f), ALF[fk], k, f.def); st.src = 'chips'; API.rerender();
    });
    on('[data-falx]', 'click', () => { ['allergicReactions', 'diseases'].forEach((k) => { const st = FS[k]; if (st) { st.v = st.orig; st.src = String(st.orig || '').trim() ? 'sqns' : 'def'; } }); API.rerender(); });
    const aw = P.querySelector('#falw'); if (aw) aw.onclick = () => writeAlerts(API);
    on('[data-fbite]', 'click', (e) => { const st = FS.bite; st.v = e.currentTarget.dataset.fbite + '.'; st.src = 'chips'; API.rerender(); });
    const w = P.querySelector('#fwrite'); if (w) w.onclick = () => doWrite(API);
    const u = P.querySelector('#fundo'); if (u) u.onclick = () => doUndo(API);
    const pr = P.querySelector('#fprint'); if (pr) pr.onclick = () => printNow(API);
    const fe = P.querySelector('#fedit'); if (fe) fe.onclick = () => { FEDIT = true; MENU = null; API.rerender(); };
    const fv = P.querySelector('#fviewb'); if (fv) fv.onclick = () => { F.t = clone(F.base); F.links = clone(F.baseLinks); F.anchor = null; MENU = null; WIPE = null; FEDIT = false; API.rerender(); };
    const rf = P.querySelector('#frefill'); if (rf) rf.onclick = () => { REFILL = true; API.rerender(); };
    on('[data-fview]', 'click', () => { REFILL = false; reload(API); API.rerender(); });
    const fo = P.querySelector('#fformula'); if (fo) fo.onclick = () => { if (API.openFormula) API.openFormula(); };
    const fit = (t) => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
    P.querySelectorAll('textarea[data-ff]').forEach((t) => { fit(t); t.addEventListener('input', () => fit(t)); });
  }
  function openMenu(t, x, y) {
    const W = 230, Hh = 360;
    MENU = { t, x: Math.max(8, Math.min(x + 6, window.innerWidth - W - 8)), y: Math.max(8, Math.min(y + 6, window.innerHeight - Hh - 8)) };
  }
  // вход на вкладку: формулу читаем заново (если ничего не правили)
  function leave() { MENU = null; DRAG = null; WIPE = null; }
  function reload(API) { F = null; REFILL = false; FEDIT = false; load(API); }
  const fresh = () => !F || (!changedTeeth().length && !DONE && !H.past.length);

  const CSS = `
  .fpal{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-bottom:6px}
  .fpal .fgl{grid-column:1/-1;font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:#6366f1;font-weight:800;margin:4px 2px -1px}
  .fpal .fgl:empty{display:none}
  .fpal .ohist{grid-column:span 2}
  .fwrap{position:relative}
  .fmap .ot.anc .otb{fill:#c7d2fe}
  .fmenu{position:fixed;z-index:2147483005;width:230px;max-height:360px;display:flex;flex-direction:column;background:#fff;border:1px solid #c7d2fe;border-radius:12px;box-shadow:0 14px 40px rgba(15,23,42,.28)}
  .fmh{display:flex;align-items:center;justify-content:space-between;padding:7px 10px;font-weight:800;font-size:12.5px;color:#3730a3;border-bottom:1px solid #e0e7ff}
  .fmh button{border:0;background:#f1f5f9;border-radius:7px;width:22px;height:22px;cursor:pointer;color:#64748b}
  .fmb{overflow:auto;padding:4px}
  .fmi{display:block;width:100%;text-align:left;border:0;background:transparent;border-radius:8px;padding:5px 8px;font-size:12.5px;color:#334155;cursor:pointer}
  .fmi:hover{background:#eef2ff;color:#3730a3} .fmi.on{color:#3730a3;font-weight:700} .fmi.sub{padding-left:22px;font-size:12px;color:#475569}
  .fch{margin-bottom:5px} .fch .chip{padding:4px 8px;font-size:11.5px}
  .fclr{display:flex;justify-content:flex-end;margin-top:4px} .fclr .link{color:#b91c1c} .fclr .link:disabled{color:#94a3b8;cursor:default}
  .fwipe{margin-top:6px;padding:9px 11px;border:1px solid #fca5a5;background:#fef2f2;border-radius:10px;font-size:12.5px;line-height:1.45;color:#7f1d1d}
  .fwb{display:flex;justify-content:flex-end;gap:6px;margin-top:8px} .fwb .btn{flex:none;padding:7px 12px}
  .btn.dang{background:#dc2626;color:#fff;border-color:#dc2626}
  .fal .chip.alr{background:#fee2e2;border-color:#f87171;color:#991b1b;font-weight:800}
  .fdescr{margin:8px 2px 0;font-size:12.5px;line-height:1.5;color:#1e293b}
  .flegd{margin-top:6px} .flegd summary{font-size:11.5px;color:#4f46e5;cursor:pointer;font-weight:600}
  `;

  globalThis.SQNSMZ_FORMULA = {
    css: CSS + TD.CSS, render, bind, leave, reload, fresh, reset, afterServices, alerts,
    // отмена добавления услуг: ожидающий материал этих зубов больше не нужен
    forget: (omaps) => { const cl = whoNow().cl, t = Object.keys(hintsOf(omaps)); if (cl && t.length) pendDrop(cl, t); },
    // перед сборкой медзаписи: другой пациент / визит — сброс; без правки на вкладке — формула перечитается при обращении
    sync: () => { guard(); if (F && fresh() && !BUSY && !Object.keys(FS).some((k) => FS[k] && (FS[k].src === 'user' || FS[k].src === 'chips'))) F = null; },
    descr: () => (F ? descr() : ''), diags: () => diags(), forDiary,
    modelFromJson, staticSvg, mapSvg, modelOfPage, legendHtml, legendKeysOf, anamTable, current, clinicalSnapshot,
    descrOf: (M) => withModel(M, descr), tableOf: (M) => withModel(M, tableHtml), diagOf: (M) => withModel(M, diagText), letters: (t, full) => (F ? letters(F.t[t], full, t) : ''), LEGEND_TXT, colOf,
    _test: { detect, toggleIn, ALG, INF, pendOf, pendAdd, whoNow, model: () => F, setBrush, setRoot, clickTooth, allOps, opsFor, fromStates, fromCell, letters, descr, diagText, anamChanges, tableRow, FS: () => FS, load },
  };
})();
