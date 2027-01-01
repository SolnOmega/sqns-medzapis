/* SQNS · Помощник медзаписи — ПАЦИЕНТЫ (кнопка «Пациент»): поиск по ФИО / телефону, последние принятые,
 * открытие карточки поверх любой страницы SQNS, новый пациент.
 *
 * Как устроено в SQNS (пробы 30.11.2026):
 *  - список: POST /admin/clientInfo/listJson/page/0/wid/<wid>/id/0/sessionKeyAction,
 *    тело { __pageSize__, skipCache, sessionKeyAction:'', searchCalled, ClientInfoSearch:{…} }; сервер отдаёт не больше 20;
 *    nameLike — любые куски ФИО в любом порядке; telephoneWidthAdditional — любой кусок номера (и доп. телефона);
 *    orderColumn 'lastVisitDate' + 'DESC' — по последнему визиту; без сортировки — сначала новые карточки;
 *  - карточка: editModel('ClientInfo', id) верхнего scope страницы открывает её поверх любой страницы;
 *    новый пациент — addModel('ClientInfo'); в карточке getClientInfo() → form (lastname, firstname, patronymic…).
 * Данные пациентов живут только в памяти вкладки (ничего не пишется в браузер, кроме адреса запроса списка).
 */
(function () {
  'use strict';
  const ng = () => window.angular;
  const scopeOf = (el) => { try { return ng().element(el).scope(); } catch (e) { return null; } };
  const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const p2 = (n) => String(n).padStart(2, '0');
  const LKEY = 'sqnsmz.patListUrl';
  // цифры номера без кода страны: «+7 (903) 111» → 903111, «89031112233» → 9031112233; «7903» без плюса — кусок номера, не трогаем
  const telDigits = (q) => { const d = String(q || '').replace(/\D/g, ''); return /^\s*\+\s*7/.test(q) || (d.length === 11 && /^[78]/.test(d)) ? d.slice(1) : d; };

  /* ---------------- адрес списка: запоминаем, каким ходит сам SQNS ---------------- */
  let SEEN_LIST = null, SEEN_WID = null;
  (function hook() {
    const grab = (u) => { u = String(u || ''); const w = u.match(/\/wid\/([A-Za-z0-9]{8,})/); if (w) SEEN_WID = w[1];
      if (/\/admin\/clientInfo\/listJson\//.test(u)) { try { SEEN_LIST = new URL(u, location.href).pathname.replace(/\/page\/\d+/, '/page/0'); localStorage.setItem(LKEY, SEEN_LIST); } catch (e) { /* */ } } };
    const o = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { try { grab(u); } catch (e) { /* */ } return o.apply(this, arguments); };
  })();
  let URL_OK = null;
  function listUrls() {
    const out = [];
    const add = (u) => { if (u && !out.includes(u)) out.push(u); };
    add(URL_OK); add(SEEN_LIST);
    try { add(localStorage.getItem(LKEY)); } catch (e) { /* */ }
    if (SEEN_WID) add('/admin/clientInfo/listJson/page/0/wid/' + SEEN_WID + '/id/0/sessionKeyAction');
    add('/admin/clientInfo/listJson/page/0/id/0/sessionKeyAction');
    add('/admin/clientInfo/listJson/page/0/sessionKeyAction');
    return out;
  }
  // из ответа берём только то, что показываем
  const lean = (m) => ({
    gender: m.gender || m.sex, id: m.id, ln: String(m.lastname || '').trim(), fn: String(m.firstname || '').trim(), pn: String(m.patronymic || '').trim(),
    full: String(m.fullName || m.name || '').trim(), birth: String(m.birthDate || '').trim(), last: m.lastVisitDate ? String(m.lastVisitDate).slice(0, 10) : '',
    tel: String(m.telephoneFormated || m.telephone || '').trim(),
    created: String((m.created_at && m.created_at.date) || (m.createdAt && m.createdAt.date) || '').slice(0, 10),
  });
  async function query(S, signal) {
    const body = (S2) => JSON.stringify({ __pageSize__: 20, skipCache: true, sessionKeyAction: '', searchCalled: true, ClientInfoSearch: Object.assign({ nameLike: null }, S2) });
    let lastErr = 'нет ответа';
    for (const u of listUrls()) {
      try {
        const r = await fetch(u, { method: 'POST', signal, credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json', 'Content-Type': 'application/json;charset=utf-8' }, body: body(S) });
        if (!r.ok) { lastErr = 'код ' + r.status; continue; }
        const j = await r.json().catch(() => null);
        if (!j || !Array.isArray(j.models)) { lastErr = 'неожиданный ответ'; continue; }
        URL_OK = u;
        return { complete: Number(j.pageCount) === 1 || (j.pageCount == null && j.models.length < 20), list: j.models.map(lean), more: (+j.pageCount || 1) > 1 };
      } catch (e) { if (e && e.name === 'AbortError') throw e; lastErr = String((e && e.message) || e); }
    }
    throw new Error('список пациентов не ответил (' + lastErr + '). Откройте один раз штатный список пациентов SQNS и попробуйте снова.');
  }

  /* ---------------- текущий пациент: открытая карточка (иначе — форма визита) ---------------- */
  function cardScope() {
    const L = [...document.querySelectorAll('a[href="#caseHistory"]')];
    for (let i = L.length - 1; i >= 0; i--) {
      for (let s = scopeOf(L[i]); s; s = s.$parent) if (own(s, 'getClientInfo') && typeof s.getClientInfo === 'function') { if (!s.$$destroyed) return s; break; }
    }
    return null;
  }
  const short = (ln, fn, pn) => [ln, [fn, pn].filter(Boolean).map((x) => x[0].toUpperCase() + '.').join(' ')].filter(Boolean).join(' ');
  function nameOf(f) {
    if (!f) return null;
    const ln = String(f.lastname || '').trim(), fn = String(f.firstname || '').trim(), pn = String(f.patronymic || '').trim();
    if (ln || fn) return { name: short(ln, fn, pn), ini: ((ln[0] || '') + (fn[0] || '')).toUpperCase() || '?', full: [ln, fn, pn].filter(Boolean).join(' ') };
    const full = String(f.fullName || f.name || '').trim(); if (!full) return null;
    const w = full.split(/\s+/); return { name: short(w[0], w[1] || '', w[2] || ''), ini: ((w[0] || '')[0] + ((w[1] || '')[0] || '')).toUpperCase(), full };
  }
  let TRK = 0;
  function current() {
    try {
      const cs0 = cardScope();
      if (Date.now() - TRK > 1500 || (cs0 && !BASE.has(cs0))) { TRK = Date.now(); track(); }
      const s = cardScope(), f = s && s.getClientInfo();
      if (f) {
        if (f.id == null || f.id === '') return { id: null, isNew: true, name: 'Новый пациент', ini: '＋', full: '' };
        const n = nameOf(f) || { name: 'Пациент', ini: '?', full: '' };
        return Object.assign({ id: String(f.id), src: 'card' }, n);
      }
      const v = document.querySelector('[ng-controller="VisitFormController"]');
      for (let x = v && scopeOf(v); x; x = x.$parent) if (own(x, 'form') && x.form && Array.isArray(x.form.visitItems)) {
        const c = x.form.clientInfo || {}, id = c.id != null ? c.id : x.form.clientInfoID;
        if (id == null) break;
        const n = nameOf(c) || { name: 'Пациент визита', ini: '?', full: '' };
        return Object.assign({ id: String(id), src: 'visit' }, n);
      }
    } catch (e) { /* */ }
    return null;
  }
  // опознавательные данные текущего пациента (для подписи папки фото на диске клиники): ФИО полностью, дата рождения, № медкарты
  function ident() {
    try {
      const dmy = (v) => { const s = String(v || ''), m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '.' + m[2] + '.' + m[1] : (/^\d{2}\.\d{2}\.\d{4}/.test(s) ? s.slice(0, 10) : ''); };
      const pick = (c) => {
        if (!c) return null;
        const by = c.birthDay && c.birthMonth && c.birthYear ? String(c.birthDay).padStart(2, '0') + '.' + String(c.birthMonth).padStart(2, '0') + '.' + c.birthYear : '';
        const n = nameOf(c);
        const tel = String(c.telephoneFormated || c.telephone || c.mobilePhone || c.phone || '').trim();
        return { fn: c.firstname, pn: c.patronymic, gender: c.gender || c.sex, id: c.id != null ? String(c.id) : null, full: n ? n.full : '', birth: dmy(c.birthDate) || by, card: c.medicalRecord != null ? String(c.medicalRecord).trim() : '', tel };
      };
      const s = cardScope(), f = s && s.getClientInfo();
      if (f && f.id != null && f.id !== '') return pick(f);
      const v = document.querySelector('[ng-controller="VisitFormController"]');
      for (let x = v && scopeOf(v); x; x = x.$parent) if (own(x, 'form') && x.form && Array.isArray(x.form.visitItems)) {
        const c = x.form.clientInfo; if (!c) break;
        const r = pick(c); if (r && r.id == null && x.form.clientInfoID != null) r.id = String(x.form.clientInfoID);
        return r;
      }
    } catch (e) { /* */ }
    return null;
  }
  // есть ли на странице пациент, с которым могут работать остальные кнопки
  const hasContext = () => !!(current() || document.querySelector('[ng-controller="VisitFormController"], [ng-controller="CaseHistory"], [ng-controller="TreatmentPlanTab"]'));

  /* ---------------- открыть карточку / закрыть / новый пациент ---------------- */
  let ESC = null;
  function topScope(fn) {
    if (ESC && !ESC.$$destroyed && typeof ESC[fn] === 'function') return ESC;
    try {
      const root = ng().element(document.querySelector('[ng-app]') || document.body).injector().get('$rootScope');
      let found = null, n = 0;
      (function walk(s) { if (!s || found || n++ > 8000) return; if (own(s, fn) && typeof s[fn] === 'function') found = s; for (let c = s.$$childHead; c; c = c.$$nextSibling) walk(c); })(root);
      if (found && fn === 'editModel') ESC = found;
      return found;
    } catch (e) { return null; }
  }
  const run = (s, fn) => { if (s.$evalAsync) s.$evalAsync(fn); else fn(); };
  // Несохранённое на странице. Одного «form ≠ formCopy» мало: SQNS сам дописывает в форму карточки данные после открытия,
  // и они расходятся, даже если ничего не трогали. Поэтому запоминаем, какой была каждая форма, когда появилась (первые 4 с,
  // пока SQNS догружает, снимок обновляется), и несохранённым считаем только то, что изменилось после этого
  // (и при этом отличается от formCopy — после «Сохранить» SQNS обновляет formCopy).
  const BASE = new WeakMap();
  const snap = (f) => { try { return ng().toJson ? ng().toJson(f) : JSON.stringify(f, (k, v) => (k.startsWith('$$') ? undefined : v)); } catch (e) { return null; } };
  function formScopes() {
    const out = [];
    try {
      const root = ng().element(document.querySelector('[ng-app]') || document.body).injector().get('$rootScope'); let n = 0;
      (function walk(s) { if (!s || n++ > 6000) return; if (own(s, 'form') && own(s, 'formCopy') && s.form && s.formCopy) out.push(s); for (let c = s.$$childHead; c; c = c.$$nextSibling) walk(c); })(root);
    } catch (e) { /* */ }
    return out;
  }
  function track() {
    const now = Date.now();
    formScopes().forEach((s) => { const b = BASE.get(s);
      if (!b) BASE.set(s, { t: now, f: s.form, j: snap(s.form) });
      else if (b.f !== s.form) { b.f = s.form; b.t = now; b.j = snap(s.form); }
      else if (now - b.t < 4000) b.j = snap(s.form); });   // после 4 с — ничего не считаем (лёгкий опрос)
  }
  // Preserve evidence of typing while SQNS is still populating formCopy.
  const typed = new WeakSet();
  if (typeof document !== 'undefined') document.addEventListener?.('input',e=>{
    if(!e.isTrusted)return;
    for(let sc=scopeOf(e.target);sc;sc=sc.$parent)if(sc.form && sc.formCopy)typed.add(sc.form);
  },true);
  function earlyDirty(){
    return formScopes().some(s=>typed.has(s.form) && !ng().equals(s.form,s.formCopy));
  }
  function dirty() {
    try {
      return formScopes().some((s) => { const b = BASE.get(s); return b && b.f === s.form && now6(b) && !ng().equals(s.form, s.formCopy) && snap(s.form) !== b.j; });
    } catch (e) { return false; }
  }
  const now6 = (b) => Date.now() - b.t >= 4000;
  async function closeCard(guard) {
    const s = cardScope(); if (!s) return true;
    let c = s; while (c && !(own(c, 'close') && typeof c.close === 'function')) c = c.$parent;
    if (!c) return false;
    let halted=false;
    run(c, () => {try{guard?.('close');}catch{halted=true;return;} c.close();});
    for (let i = 0; i < 30; i++) { await sleep(100); if(halted)return false; if (cardScope() !== s) return true; }
    return false;
  }
  async function leaveCard(what) {
    if (!cardScope()) return true;
    if (dirty() && !window.confirm('В открытой карточке есть несохранённые изменения — они пропадут.\n' + what)) return false;
    return closeCard();
  }
  // Карточка открыта поверх другой страницы SQNS (услуги, склад…): адрес страницы меняется на список пациентов без перехода —
  // после F5 SQNS откроет список пациентов, как при обычном открытии карточки. Адрес меняется и у роутера AngularJS
  // ($location, $browser), иначе он возвращает прежний при первом же действии на странице (проверено на живой SQNS, 01.12.2026; 1.21.5)
  const LIST_PATH = '/admin/clientInfo';
  function toList() {
    try {
      if (location.pathname === LIST_PATH || !/^\/admin\//.test(location.pathname)) return;
      const h = location.origin + LIST_PATH;
      const i = ng().element(document.querySelector('[ng-app]') || document.documentElement).injector();
      const L = i.get('$location'), B = i.get('$browser'), R = i.get('$rootScope');
      L.$$absUrl = h; B.url(h, true);
      if (!R.$$phase) R.$apply();
    } catch (e) { console.warn('[Медзапись] адрес списка пациентов', e); }
  }
  async function openCard(id, API, guard) {
    const cur = current();
    if (cur && cur.src === 'card' && cur.id === String(id)) return true;
    if (guard ? !(await closeCard(guard)) : !(await leaveCard('Открыть другого пациента?'))) return false;
    guard?.('open');
    const s = topScope('editModel'); if (!s) { API.toast('Не удалось открыть карточку: SQNS не готов (обновите страницу)', 'bad'); return false; }
    let halted=false;
    run(s, () => {try{guard?.('open');}catch{halted=true;return;} s.editModel('ClientInfo', +id);});
    for (let i = 0; i < 120; i++) { await sleep(100); if(halted)return false; guard?.('wait'); const c = current(); if (c && c.src === 'card' && c.id === String(id)) { toList(); return true; } }
    API.toast('Карточка не открылась за 12 с', 'warn'); return false;
  }
  const cap = (w) => w.split('-').map((x) => (x ? x[0].toUpperCase() + x.slice(1).toLowerCase() : x)).join('-');
  async function addNew(API, seed, onSaved) {
    if (!(await leaveCard('Создать нового пациента?'))) return;
    const s = topScope('addModel'); if (!s) { API.toast('Форма нового пациента недоступна (обновите страницу)', 'bad'); return; }
    const q = seed == null ? PS.q.trim() : seed.trim(), phone = seed == null ? PS.mode === 'tel' : /^[\d ()+-]+$/.test(q);
    API.closePanel();
    run(s, () => s.addModel('ClientInfo'));
    for (let i = 0; i < 60; i++) {
      await sleep(100);
      const el = [...document.querySelectorAll('[ng-model="form.lastname"]')].find((e) => { const x = scopeOf(e); return x && x.form && (x.form.id == null || x.form.id === ''); });
      if (!el) continue;
      toList();
      const fs = scopeOf(el), f = fs.form;
      if (onSaved && fs.$watch) {
        const stop = fs.$watch(() => fs.form === f && f.id, id => {
          if (!id) return;
          stop();
          onSaved(lean(f));
        });
      }
      if (!q) return;
      const set = () => {
        if (phone) { const d = telDigits(q); if (d.length === 10 && !f.telephone) f.telephone = d; return; }
        const w = q.split(/\s+/).filter(Boolean).map(cap);
        if (w[0] && !f.lastname) f.lastname = w[0]; if (w[1] && !f.firstname) f.firstname = w[1]; if (w.length > 2 && !f.patronymic) f.patronymic = w.slice(2).join(' ');
      };
      try { if (fs.$root && fs.$root.$$phase) set(); else fs.$apply(set); } catch (e) { /* */ }
      RECENT = null; if (API.redock) API.redock();
      return;
    }
  }

  /* ---------------- состояние панели ---------------- */
  const PS = { q: '', mode: 'name', list: null, more: false, busy: false, err: '', sel: 0, pend: null, seq: 0 };
  let RECENT = null, RECENT_T = 0, AB = null, TMR = null;
  const PEND_T = { svc: 'Визит', diary: 'Медзапись', plan: 'План', prim: 'Первичный приём', fview: 'Зубная формула', prep: 'Подготовка', print: 'Печать' };

  async function loadRecent(API) {
    if (RECENT && Date.now() - RECENT_T < 60000) return RECENT;
    const [a, b] = await Promise.all([query({ orderColumn: 'lastVisitDate', orderDirection: 'DESC' }), query({})]);
    const by = {};
    a.list.forEach((x) => { if (x.last) by[x.id] = Object.assign(x, { key: x.last }); });
    const lim = new Date(); lim.setDate(lim.getDate() - 14);
    const limS = lim.getFullYear() + '-' + p2(lim.getMonth() + 1) + '-' + p2(lim.getDate());
    b.list.forEach((x) => { if (!x.created || x.created < limS) return; if (x.last && x.last >= x.created) return; const k = x.created;
      if (!by[x.id] || by[x.id].key < k) by[x.id] = Object.assign(x, { key: k, fresh: !x.last }); });
    RECENT = Object.values(by).sort((x, y) => (y.key > x.key ? 1 : y.key < x.key ? -1 : 0)).slice(0, 15); RECENT_T = Date.now();
    void API; return RECENT;
  }
  function search(API, now) {
    clearTimeout(TMR);
    const q = PS.q.trim(), tel = PS.mode === 'tel';
    const digits = telDigits(q);
    const go = async () => {
      TMR = null;
      if (AB) AB.abort(); AB = new AbortController(); const my = ++PS.seq;
      PS.busy = true; PS.err = ''; paint(API);
      try {
        let R;
        if (!q) R = { list: await loadRecent(API), more: false, recent: true };
        else if (tel) R = digits.length < 3 ? { list: [], more: false, short: true } : await query({ telephoneWidthAdditional: digits }, AB.signal);
        else R = q.length < 2 ? { list: [], more: false, short: true } : await query({ nameLike: q }, AB.signal);
        if (my !== PS.seq) return;
        PS.list = R.list; PS.more = R.more; PS.recent = !!R.recent; PS.short = !!R.short; PS.sel = 0;
      } catch (e) { if (e && e.name === 'AbortError') return; if (my === PS.seq) { PS.err = String((e && e.message) || e); PS.list = []; } }
      if (my === PS.seq) { PS.busy = false; paint(API); }
    };
    TMR = null;
    if (now) go(); else TMR = setTimeout(go, 400);
  }

  /* ---------------- отрисовка ---------------- */
  function hl(text, q) {
    const toks = PS.mode === 'name' ? q.toLowerCase().split(/\s+/).filter((t) => t.length > 0) : [];
    if (!toks.length) return esc(text);
    const low = text.toLowerCase().replace(/ё/g, 'е'), mark = new Array(text.length).fill(false);
    toks.forEach((t) => { t = t.replace(/ё/g, 'е'); let i = low.indexOf(t); while (i >= 0) { for (let k = i; k < i + t.length; k++) mark[k] = true; i = low.indexOf(t, i + t.length); } });
    let out = '', on = false;
    for (let i = 0; i < text.length; i++) { if (mark[i] !== on) { out += on ? '</mark>' : '<mark>'; on = mark[i]; } out += esc(text[i]); }
    return out + (on ? '</mark>' : '');
  }
  const dmy = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '.' + m[2] + '.' + m[1] : String(iso || ''); };
  function age(b) { const m = String(b || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/); if (!m) return ''; const n = new Date(), d = new Date(+m[3], m[2] - 1, +m[1]);
    let a = n.getFullYear() - d.getFullYear(); if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--; return a >= 0 && a < 130 ? a + ' ' + (a % 10 === 1 && a % 100 !== 11 ? 'год' : [2, 3, 4].includes(a % 10) && ![12, 13, 14].includes(a % 100) ? 'года' : 'лет') : ''; }
  function rowHtml(x, i, curId) {
    const full = [x.ln, x.fn, x.pn].filter(Boolean).join(' ') || x.full || 'Без имени';
    const a = age(x.birth), today = new Date(), tS = today.getFullYear() + '-' + p2(today.getMonth() + 1) + '-' + p2(today.getDate());
    const meta = [x.birth ? esc(x.birth) + (a ? ' <i>(' + a + ')</i>' : '') : '<i>д. р. не указана</i>',
      x.last ? 'визит ' + (x.last === tS ? '<b>сегодня</b>' : esc(dmy(x.last))) : x.fresh ? '<b class="pnw">новый</b> · создан ' + esc(dmy(x.created)) : '<i>визитов нет</i>',
      x.tel ? '<span class="ptl">' + hlTel(x.tel) + '</span>' : ''].filter(Boolean).join(' · ');
    return '<button class="prow' + (i === PS.sel ? ' sel' : '') + (String(x.id) === curId ? ' cur' : '') + '" data-pid="' + esc(x.id) + '" data-pi="' + i + '"><span class="pnm">' + hl(full, PS.q.trim()) +
      (String(x.id) === curId ? ' <span class="pcur">открыт</span>' : '') + '</span><span class="pmt">' + meta + '</span></button>';
  }
  function hlTel(t) {
    if (PS.mode !== 'tel') return esc(t);
    const d = telDigits(PS.q); if (d.length < 3) return esc(t);
    const pos = []; for (let i = 0; i < t.length; i++) if (/\d/.test(t[i])) pos.push(i);
    const digs = pos.map((i) => t[i]).join(''); const at = digs.indexOf(d); if (at < 0) return esc(t);
    const from = pos[at], to = pos[at + d.length - 1];
    return esc(t.slice(0, from)) + '<mark>' + esc(t.slice(from, to + 1)) + '</mark>' + esc(t.slice(to + 1));
  }
  function listHtml() {
    const cur = current(), curId = cur && cur.id;
    if (PS.err) return '<div class="iss"><div class="bad">⛔ ' + esc(PS.err) + '</div></div>';
    if (PS.list == null) return '<div class="pmsg">⏳ Загружаю…</div>';
    let h = '';
    if (PS.short) return '<div class="pmsg">' + (PS.mode === 'tel' ? 'Введите хотя бы 3 цифры номера' : 'Введите хотя бы 2 буквы') + '</div>';
    if (PS.recent) h += '<div class="ph2">Последние принятые и новые</div>';
    if (!PS.list.length) return h + '<div class="pmsg">' + (PS.recent ? 'Недавних пациентов нет' : 'Никого не нашлось. Пациента можно создать — кнопка «＋ Новый».') + '</div>';
    h += '<div class="plist">' + PS.list.map((x, i) => rowHtml(x, i, curId)).join('') + '</div>';
    if (PS.more) h += '<div class="pmsg sm">Показаны первые 20 — уточните запрос</div>';
    return h;
  }
  let PANEL = null;
  function paint(API) {
    const P = PANEL; if (!P || !P.isConnected) return;
    const L = P.querySelector('#plres'); if (!L) return;
    L.innerHTML = listHtml();
    const sp = P.querySelector('#plspin'); if (sp) sp.style.visibility = PS.busy ? 'visible' : 'hidden';
    const s = L.querySelector('.prow.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
    void API;
  }
  function render(API) {
    void API;
    const cur = current();
    let h = '';
    if (PS.pend) h += '<div class="ppend">Выберите пациента — после этого откроется «' + esc(PEND_T[PS.pend] || PS.pend) + '». <button class="link" data-pp="unpend">Отмена</button></div>';
    if (cur && cur.id) h += '<div class="pnow"><span class="av">' + esc(cur.ini) + '</span><span class="pnt">Открыт: <b>' + esc(cur.full || cur.name) + '</b></span>' + (cur.src === 'card' ? '<button class="link" data-pp="closecard">Закрыть карточку</button>' : '') + '</div>';
    h += '<div class="psr"><span class="pic">' + (PS.mode === 'tel' ? '☎' : '🔍') + '</span><input type="text" id="plq" autocomplete="off" spellcheck="false" placeholder="' + (PS.mode === 'tel' ? 'Телефон — любые цифры номера' : 'Фамилия, имя, отчество — любые части') + '" value="' + esc(PS.q) + '">' +
      '<span class="pspin" id="plspin">⏳</span>' +
      '<button class="pmode' + (PS.mode === 'tel' ? ' on' : '') + '" data-pp="mode" title="' + (PS.mode === 'tel' ? 'Искать по ФИО' : 'Искать по телефону') + '">' + (PS.mode === 'tel' ? 'ФИО' : '☎') + '</button>' +
      '<button class="pnew" data-pp="new" title="Новый пациент' + (PS.q.trim() ? ' — с подстановкой введённого' : '') + '">＋ Новый</button></div>';
    h += '<div id="plres">' + listHtml() + '</div>';
    return { body: h, foot: '<span class="hint">↑ ↓ — выбор · Enter — открыть карточку · Alt+P — эта панель</span>' };
  }
  function bind(P, API) {
    PANEL = P;
    const q = P.querySelector('#plq');
    if (q) {
      q.addEventListener('input', () => { PS.q = q.value; const nb = P.querySelector('[data-pp="new"]'); if (nb) nb.title = 'Новый пациент' + (PS.q.trim() ? ' — с подстановкой введённого' : ''); search(API); });
      q.addEventListener('keydown', (e) => {
        e.stopPropagation();
        const n = (PS.list || []).length;
        if (e.key === 'ArrowDown' && n) { e.preventDefault(); PS.sel = Math.min(n - 1, PS.sel + 1); paint(API); }
        else if (e.key === 'ArrowUp' && n) { e.preventDefault(); PS.sel = Math.max(0, PS.sel - 1); paint(API); }
        else if (e.key === 'Enter') { e.preventDefault(); if (TMR) { search(API, true); return; } const x = (PS.list || [])[PS.sel]; if (x) pick(x.id, API); }
      });
      setTimeout(() => { try { q.focus(); const L = q.value.length; q.setSelectionRange(L, L); } catch (e) { /* */ } }, 60);
    }
    const B = P.querySelector('.body') || P;   // .body создаётся заново при каждой отрисовке — обработчики не копятся
    B.addEventListener('click', (e) => {
      const r = e.target.closest('[data-pid]'); if (r && B.contains(r)) { pick(r.dataset.pid, API); return; }
      const b = e.target.closest('[data-pp]'); if (!b || !B.contains(b)) return;
      const a = b.dataset.pp;
      if (a === 'mode') { PS.mode = PS.mode === 'tel' ? 'name' : 'tel'; PS.q = ''; PS.list = null; API.rerender(); search(API, true); }
      else if (a === 'new') addNew(API);
      else if (a === 'unpend') { PS.pend = null; API.rerender(); }
      else if (a === 'closecard') leaveCard('Закрыть карточку?').then(() => API.rerender());
    });
    if (PS.list == null && !PS.busy) search(API, true);
  }
  async function pick(id, API) {
    const k = PS.pend; PS.pend = null;
    API.closePanel();
    const ok = await openCard(id, API);
    if (!ok) return;
    RECENT = null;
    if (API.redock) API.redock();
    if (k) API.after(k);
  }
  // открыть панель: «Пациент» (pend — какую кнопку нажали без пациента)
  function enter(pend) { PS.pend = pend || null; PS.q = ''; PS.mode = 'name'; PS.list = null; PS.err = ''; PS.sel = 0; }

  const CSS = `
  .di.pat{--c:#0f766e} .di.pat.none{--c:#94a3b8}
  .psr{display:flex;align-items:center;gap:6px;background:#fff;border:1.5px solid #cbd5e1;border-radius:13px;padding:4px 5px 4px 10px;margin:0 0 10px}
  .psr:focus-within{border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.15)}
  .psr input{flex:1;border:0!important;box-shadow:none!important;padding:7px 2px;font-size:14.5px;background:transparent}
  .pic{font-size:15px;opacity:.7} .pspin{visibility:hidden;font-size:13px}
  .pmode{border:0;background:#f1f5f9;color:#334155;border-radius:9px;padding:7px 10px;font-weight:700;font-size:12.5px;cursor:pointer;white-space:nowrap}
  .pmode.on{background:#eef2ff;color:#4338ca}
  .pnew{border:0;border-radius:9px;padding:7px 11px;font-weight:700;font-size:12.5px;cursor:pointer;color:#fff;background:linear-gradient(135deg,#0ea5a3,#6366f1);white-space:nowrap}
  .plist{display:flex;flex-direction:column;gap:5px}
  .prow{display:flex;flex-direction:column;gap:3px;width:100%;text-align:left;border:1.5px solid #e2e8f0;background:#fff;border-radius:12px;padding:8px 11px;cursor:pointer;color:#0f172a}
  .prow:hover{border-color:#a5b4fc} .prow.sel{border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.12)} .prow.cur{background:#f0fdfa}
  .pnm{font-size:14px;font-weight:700;line-height:1.3} .pmt{font-size:12px;color:#475569;line-height:1.35} .pmt i{font-style:normal;color:#94a3b8}
  .prow mark{background:#fef08a;color:inherit;border-radius:3px;padding:0 1px}
  .pnw{color:#0f766e} .ptl{white-space:nowrap}
  .pcur{font-size:10.5px;font-weight:700;color:#0f766e;background:#ccfbf1;border-radius:10px;padding:1px 7px;vertical-align:middle}
  .ph2{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin:2px 4px 8px;font-weight:700}
  .pmsg{text-align:center;color:#64748b;font-size:13px;padding:18px 8px} .pmsg.sm{padding:8px;font-size:12px}
  .ppend{background:#eef2ff;border:1.5px solid #a5b4fc;color:#3730a3;border-radius:12px;padding:8px 11px;margin:0 0 10px;font-size:12.5px;font-weight:600}
  .pnow{display:flex;align-items:center;gap:8px;background:#f0fdfa;border:1.5px solid #99f6e4;border-radius:12px;padding:6px 10px;margin:0 0 10px;font-size:12.5px;color:#134e4a}
  .pnow .av{width:24px;height:24px;border-radius:50%;background:#0f766e;color:#fff;font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:none}
  .pnt{flex:1;min-width:0}
  `;
  // поиск для других модулей (окно записи): по ФИО, а если введены только цифры — по телефону
  async function find(q, signal) {
    q = String(q || '').trim();
    if (/^[\d\s()+-]+$/.test(q)) { const d = telDigits(q); return d.length < 3 ? [] : (await query({ telephoneWidthAdditional: d }, signal)).list; }
    return q.length < 2 ? [] : (await query({ nameLike: q }, signal)).list;
  }
  globalThis.SQNSMZ_PATIENTS = { css: CSS, current, ident, hasContext, find, earlyDirty, surnamePage: name => query({nameLike:name}), dirty: () => { track(); return dirty(); }, render, bind, enter, openCard, addNew, _test: { PS, lean, listUrls, dirty: () => dirty(), n: () => formScopes().length, base: () => formScopes().map((s) => { const b = BASE.get(s); return b ? [Date.now() - b.t, b.f === s.form] : null; }) } };
})();
