/* =====================================================================
 *  Фотоотчёты пациентов (photos.js) → globalThis.SQNSMZ_PHOTOS
 *  Хранилище — NAS через ОМЕГУ через отдельный userscript-мост sqns-photo-bridge.user.js
 *  (основной скрипт остаётся @grant none). Связь — window.postMessage.
 *  На диске: p<id пациента>/index.json, orig/<id>.<ext> (оригинал как есть), view/<id>.jpg (~2560 px), thumb/<id>.jpg (~360 px);
 *  удалённое — в _trash/. ФИО нигде в путях нет. Подробно — claude/PHOTO_DESIGN.md.
 * ===================================================================== */
(function () {
  'use strict';
  const NAS = true;
  let READ_ONLY = true; // Enabled only by a provisioned local photo bridge.
  const BRIDGE_URL = 'https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-photo-bridge.user.js';
  const SECT = [['before', 'До лечения'], ['process', 'Процесс лечения'], ['after', 'После лечения']];
  const SECT_L = Object.fromEntries(SECT);
  const isRg = (p) => p && p.type === 'xray';
  const ofKind = (p, k) => (k === 'xray' ? isRg(p) : !isRg(p));
  const KIND_L = { photo: 'Фото', xray: 'Рентген' };
  const VIEW_PX = 2560, THUMB_PX = 360, VIEW_Q = 0.88, THUMB_Q = 0.8;
  const ACCEPT = 'image/*,.cr3,.cr2,.nef,.arw,.dng,.orf,.rw2,.raf,.heic,.heif';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dmy = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(s || '')); return m ? m[3] + '.' + m[2] + '.' + m[1] : '—'; };
  const SEQ = ['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28', '48', '47', '46', '45', '44', '43', '42', '41', '31', '32', '33', '34', '35', '36', '37', '38'];
  const sortT = (a) => [...new Set(a.map(String))].filter((t) => SEQ.includes(t)).sort((x, y) => SEQ.indexOf(x) - SEQ.indexOf(y));

  let API = null;   // от engine.js: ctx(), mapSvg(o), saveVisit(), toast(m,l), fmt(t), onCounts()
  const fmtT = (t) => (API && API.fmt ? API.fmt(t) : String(t)[0] + '.' + String(t)[1]);
  const fmtTT = (a) => sortT(a || []).map(fmtT).join(', ');
  const tTag = (c) => (c.teeth && c.teeth.length && !sortT(c.teeth).every((t) => String(c.title || '').includes(fmtT(t))) ? ' <span class="m">' + esc(fmtTT(c.teeth)) + '</span>' : '');
  const toast = (m, l) => { if (API && API.toast) API.toast(m, l); };

  /* ---------------- 0. вид лечения по услугам визита → название случая ----------------
   * Вспомогательное (анестезия, изоляция, сошлифовывание, швы, временная пломба, полировка, снимки, приём) в название не идёт.
   * Группы: ther — терапия, surg — хирургия, orth — ортопедия; визит продолжает только случай своей группы. */
  const KR = [
    [/^B01\.003|^A02\.07\.001|^A16\.07\.025|^A16\.07\.097|^A11\.12\.009|^A16\.07\.09[12]|^A16\.07\.002\.009|^A06|^A16\.07\.082$|телемедицин|сошлифов|временн\S*\s+пломб|прокладк|шаблон|полиров/i, null],
    [/^A16\.07\.082\.00/, 'reendo'], [/^A16\.07\.0(08|09|10)|^A16\.07\.030|^A22\.07\.004|этапе эндолечения/i, 'endo'],
    [/^A16\.07\.002.*icon|^A16\.07\.057|^A11\.07\.012/i, 'prev'], [/^A16\.07\.002.*винир/i, 'veneer'], [/^A16\.07\.002|^A16\.07\.031/, 'fill'],
    [/^A16\.07\.051|^A22\.07\.002/, 'hyg'],
    [/^A16\.07\.0(01|24)/, 'extr'], [/^A16\.30\.026/, 'implrm'],
    [/^A16\.07\.054.*(формировател|временн\S*\s+а+б+атмент)|^A16\.07\.006.*(а+б+атмент|мультиюнит)/i, 'fdm'], [/^A16\.07\.054/, 'impl'],
    [/^A16\.07\.055/, 'sinus'], [/^A16\.07\.041|^A16\.23\.042/, 'bone'], [/^A16\.07\.089|^A16\.30\.058|^A16\.07\.026/, 'soft'],
    [/^A16\.07\.004/, 'crown'], [/^A16\.07\.005/, 'bridge'], [/^A16\.07\.003.*винир/i, 'veneer'], [/^A16\.07\.003/, 'inlay'], [/^A16\.07\.033/, 'post'],
    [/^A16\.07\.006/, 'implpros'], [/^A16\.07\.0(23|35|36|37|38)/, 'remov'],
    [/^A16\.07\.053|^A16\.07\.094|^A16\.07\.049|^A23\.07|^A02\.07\.010|^B01\.066/, 'ortho'],
  ];
  const KL = { endo: 'Эндодонтия', reendo: 'Перелечивание каналов', fill: 'Лечение кариеса', prev: 'Профилактика', hyg: 'Профгигиена', extr: 'Удаление', impl: 'Имплантация', implrm: 'Удаление имплантата',
    fdm: 'Формирователи десны', sinus: 'Синус-лифтинг', bone: 'Костная пластика', soft: 'Пластика мягких тканей', crown: 'Коронки', bridge: 'Мостовидный протез', inlay: 'Вкладки', veneer: 'Виниры',
    post: 'Культевые вкладки', implpros: 'Протезирование на имплантатах', remov: 'Съёмный протез', ortho: 'Ортопедия' };
  const KG = { endo: 'ther', reendo: 'ther', fill: 'ther', prev: 'ther', hyg: 'ther', veneer: 'orth', extr: 'surg', impl: 'surg', implrm: 'surg', fdm: 'surg', sinus: 'surg', bone: 'surg', soft: 'surg',
    crown: 'orth', bridge: 'orth', inlay: 'orth', post: 'orth', implpros: 'orth', remov: 'orth', ortho: 'orth' };
  const KO = Object.keys(KL);
  // услуги визита [{code, name, teeth}] → [{k, teeth}]
  function kindsOf(svc) {
    const M = {};
    (svc || []).forEach((it) => {
      const key = String(it.code || '') + ' ' + String(it.name || '').replace(/^\S+\s+/, '');
      const r = KR.find(([re]) => re.test(key)); if (!r || !r[1]) return;
      (M[r[1]] = M[r[1]] || new Set()); (it.teeth || []).forEach((t) => M[r[1]].add(String(t)));
    });
    return KO.filter((k) => M[k]).map((k) => ({ k, teeth: sortT([...M[k]]) }));
  }
  function mergeKinds(a, b) {
    const M = {}; [...(a || []), ...(b || [])].forEach((x) => { (M[x.k] = M[x.k] || new Set()); x.teeth.forEach((t) => M[x.k].add(t)); });
    return KO.filter((k) => M[k]).map((k) => ({ k, teeth: sortT([...M[k]]) }));
  }
  const groupsOf = (K) => [...new Set((K || []).map((x) => KG[x.k]))];
  // название: «Лечение кариеса 1.6», «Эндодонтия и реставрация 1.6», «Удаление и имплантация 4.6», «Коронки 1.4, 1.5»
  function titleOf(K) {
    if (!K || !K.length) return '';
    const M = {}; K.forEach((x) => { M[x.k] = new Set(x.teeth); });
    const out = [], tt = (S) => (S && S.size ? ' ' + fmtTT([...S]) : '');
    const take = (k) => { const S = M[k]; delete M[k]; return S; };
    // эндо + пломба на том же зубе — один пункт
    ['endo', 'reendo'].forEach((k) => {
      if (!M[k]) return;
      const S = take(k), F = M.fill, both = F ? new Set([...S].filter((t) => F.has(t))) : new Set();
      if (both.size) { both.forEach((t) => { F.delete(t); S.delete(t); }); if (F && !F.size) delete M.fill; out.push(KL[k] + ' и реставрация' + tt(both)); }
      if (S.size || !both.size) out.push(KL[k] + tt(S));
    });
    if (M.impl && M.extr) { const I = M.impl, E = M.extr, both = new Set([...I].filter((t) => E.has(t))); if (both.size) { both.forEach((t) => { I.delete(t); E.delete(t); }); out.push('Удаление и имплантация' + tt(both)); if (!I.size) delete M.impl; if (!E.size) delete M.extr; } }
    if (M.impl || out.some((x) => /имплантац/i.test(x))) delete M.fdm;
    if (Object.keys(M).some((k) => KG[k] === 'orth' && k !== 'ortho')) delete M.ortho;
    KO.forEach((k) => { if (M[k]) out.push(KL[k] + tt(M[k])); });
    return out.join(' · ');
  }

  /* ---------------- 1. связь с мостом ---------------- */
  const BR = { seen: false, v: null, configured: false, seq: 0, pend: new Map(), wait: [] };
  window.addEventListener('message', (e) => {
    const m = e.data; if (e.source !== window || e.origin !== location.origin || !m || typeof m !== 'object') return;
    if (m.sqnsph === 'photoWriter') {
      if (READ_ONLY === (m.enabled !== true)) return;
      READ_ONLY = m.enabled !== true;
      if (UI.open) {
        if (!READ_ONLY && UI.mode==='visit' && !UI.caseId && !UI.caseDraft) pickCaseForVisit();
        render();
      }
      return;
    }
    if (m.sqnsph === 'ready') { BR.seen = true; BR.v = m.v; BR.configured = !!m.configured; BR.wait.splice(0).forEach((f) => f()); if (UI.open) { if (ready()) reloadOpen(); else render(); } return; }
    if (m.sqnsph === 'a') { const p = BR.pend.get(m.id); if (p) { BR.pend.delete(m.id); clearTimeout(p.t); p.res(p.operation && m.ok && (!(m.source === 'NAS' || (p.mirror && m.source === 'Keenetic')) || m.request !== p.operation)
        ? { ok:false, error:'Источник NAS не подтверждён' } : m); } }
  });
  function call(op, o, ms) {
    if (READ_ONLY && !['get','hello','settings','nasRecent'].includes(op)) throw Error('Только чтение');
    if (NAS && op === 'get') { op = 'nasRead'; o = { ...o, operation:operation() }; ms = 260000; }
    if (NAS && ['put','move','mkcol'].includes(op)) throw Error('Прямая запись отключена');
    return new Promise((res) => {
      const id = 'p' + (++BR.seq) + '_' + Date.now().toString(36);
      const t = setTimeout(() => { BR.pend.delete(id); res({ ok: false, status: 0, error: 'нет ответа от модуля хранилища', timeout: true }); }, ms || 330000);
      BR.pend.set(id, { res, t, mirror:op==='nasRead', operation:NAS && ['nasRead','nasRecent'].includes(op) && o.operation });
      window.postMessage(Object.assign({ sqnsph: 'q', id, op }, o || {}), location.origin);
    });
  }
  async function hello() {
    const r = await call('hello', {}, 1500);
    if (r.ok && r.data) { BR.seen = true; BR.v = r.data.v; BR.configured = !!r.data.configured; }
    return BR.seen;
  }
  const ready = () => BR.seen && BR.configured;
  async function must(p) { const r = await p; if (!r.ok) throw new Error(r.error || 'ошибка хранилища'); return r; }
  async function getJSON(path) {
    const r = await must(call('get', { path, as: 'text' }, 60000));
    if (r.source==='Keenetic' && UI.open) mini('Открыта копия с Keenetic. Последние изменения могут отсутствовать');
    if (r.status === 404 || r.data == null) return null;
    try { return JSON.parse(r.data); } catch (e) { throw new Error('Повреждён файл ' + path); }
  }
  const putJSON = (path, obj) => must(call('put', { path, data: JSON.stringify(obj), type: 'application/json; charset=utf-8' }, 60000));
  const DIRS = new Set();
  async function mkdirs(path) {   // 'p12/orig/' — по сегментам, с кэшем
    const seg = path.split('/').filter(Boolean); let cur = '';
    for (const s of seg) { cur += s + '/'; if (DIRS.has(cur)) continue; await must(call('mkcol', { path: cur }, 30000)); DIRS.add(cur); }
  }
  async function getBin(path) { const r = await must(call('get', { path }, 300000)); return r.status === 404 ? null : r.data; }

  /* ---------------- 1а. кэш на этом ПК (IndexedDB): миниатюры, копии для просмотра, индексы ----------------
   * Файлы фото не меняются (новое фото — новый id), поэтому скачанное однажды больше не качается.
   * Копии для просмотра — до 500 МБ, старые вытесняются; миниатюры и индексы — без ограничения (они маленькие). */
  const DBN = 'sqnsmz-photo', VIEW_CAP = 500 << 20;
  let DBP = null;
  function db() {
    if (NAS || READ_ONLY) return Promise.resolve(null);
    if (DBP) return DBP;
    DBP = new Promise((res) => {
      try {
        const r = indexedDB.open(DBN, 1);
        r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('f')) d.createObjectStore('f'); };
        r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null);
      } catch (e) { res(null); }
    });
    return DBP;
  }
  async function cget(k) {
    const d = await db(); if (!d) return null;
    return new Promise((res) => { try { const q = d.transaction('f').objectStore('f').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } });
  }
  async function cput(k, v) {
    const d = await db(); if (!d) return;
    await new Promise((res) => { try { const t = d.transaction('f', 'readwrite'); t.objectStore('f').put(v, k); t.oncomplete = res; t.onerror = res; t.onabort = res; } catch (e) { res(); } });
  }
  let CPUTS = 0;
  async function cputFile(path, blob) {
    if (NAS) return;
    await cput(path, { b: blob, t: Date.now(), n: blob.size });
    if (/\/view\//.test(path) && ++CPUTS % 15 === 0) trimViews();
  }
  async function trimViews() {
    const d = await db(); if (!d) return;
    const L = await new Promise((res) => { const out = []; try { const c = d.transaction('f').objectStore('f').openCursor(); c.onsuccess = () => { const x = c.result; if (!x) { res(out); return; } if (/\/view\//.test(x.key)) out.push([x.key, x.value.t || 0, x.value.n || 0]); x.continue(); }; c.onerror = () => res(out); } catch (e) { res(out); } });
    let tot = L.reduce((a, x) => a + x[2], 0); if (tot <= VIEW_CAP) return;
    L.sort((a, b) => a[1] - b[1]);
    const t = d.transaction('f', 'readwrite'), st = t.objectStore('f');
    for (const [k, , n] of L) { if (tot <= VIEW_CAP * 0.8) break; st.delete(k); tot -= n; }
  }
  async function clearCache() {
    const d = await db(); if (!d) return;
    await new Promise((res) => { try { const t = d.transaction('f', 'readwrite'); t.objectStore('f').clear(); t.oncomplete = res; t.onerror = res; } catch (e) { res(); } });
    TH.forEach((u) => URL.revokeObjectURL(u)); TH.clear(); VW.forEach((u) => URL.revokeObjectURL(u)); VW.clear();
  }

  /* ---------------- 2. индекс пациента: случаи и фото ---------------- */
  // { v:1, cases:[{id,title,teeth[],closed,created,upd,del}], photos:[{id,caseId,visitId,vs,date,shot,section,teeth[],comment,doc,name,ext,size,w,h,view,added,upd,del}] }
  const IDX = new Map();   // pid → { d, t, p (загрузка), err }
  const SAVEQ = new Map();
  const pdir = (pid) => 'p' + String(pid).replace(/[^0-9A-Za-z_-]/g, '') + '/';
  const live = (a) => (a || []).filter((x) => !x.del);
  function mergeIdx(a, b) {
    const out = { v: 1, cases: [], photos: [] };
    ['cases', 'photos'].forEach((k) => {
      const M = new Map();
      [...((a && a[k]) || []), ...((b && b[k]) || [])].forEach((x) => { const o = M.get(x.id); if (!o || (x.upd || 0) >= (o.upd || 0)) M.set(x.id, x); });
      out[k] = [...M.values()];
    });
    const pa = [a && a.patient, b && b.patient].filter(Boolean).sort((x, y) => (x.upd || 0) - (y.upd || 0)).pop();
    if (pa) out.patient = pa;
    return out;
  }
  function loadIdx(pid, force) {
    let e = IDX.get(pid);
    if (e && e.p) return e.p;
    if (!READ_ONLY && e && e.d && !force && Date.now() - e.t < 60000) return Promise.resolve(e.d);
    if (NAS && e && force) { e.d = null; e.err = null; }
    if (!e) IDX.set(pid, e = { d: null, t: 0 });
    e.p = (async () => {
      try { const j = await getJSON(pdir(pid) + 'index.json'); e.d = NAS ? (j || {v:1,cases:[],photos:[]}) : mergeIdx(j, e.d); e.t = Date.now(); e.err = null; cput('idx:' + pid, JSON.stringify(e.d));
        if (!NAS && j && live(e.d.photos).length) { const pi = identFor(pid); if (pi && !sameIdent(e.d.patient, pi)) setTimeout(() => saveIdx(pid).catch(() => {}), 0); }   // папки без подписи — подписать
        return e.d; }
      catch (err) { if (NAS) e.d = null; e.err = String(err.message || err); throw err; }
      finally { e.p = null; }
    })();
    return e.p;
  }
  const idxNow = (pid) => { const e = IDX.get(pid); return e && e.d; };
  // опознавательные данные пациента (ФИО, дата рождения, № карты) — пишутся в index.json и patient.txt папки
  const TXT = new Map();
  function identFor(pid) {
    const c = ctxNow(), pt = c && String(c.pid) === String(pid) && c.patient;
    if (!pt || !(pt.full || pt.birth || pt.card)) return null;
    return { sqnsId: String(pid), full: String(pt.full || ''), birth: String(pt.birth || ''), card: String(pt.card || '') };
  }
  const sameIdent = (a, b) => !!a && ['sqnsId', 'full', 'birth', 'card'].every((k) => String(a[k] || '') === String(b[k] || ''));
  function readme(pid, m) {
    const pt = m.patient || {}, L = [];
    L.push('ПАЦИЕНТ: ' + (pt.full || '—'));
    L.push('Дата рождения: ' + (pt.birth || '—'));
    L.push('Медкарта №: ' + (pt.card || '—'));
    L.push('ID пациента в SQNS: ' + pid);
    L.push('Опись обновлена: {{T}}');
    L.push('');
    L.push('Папки: orig — оригиналы (как сняты), view — копии для просмотра, thumb — миниатюры. Полные данные — index.json.');
    const ph = live(m.photos), cs = live(m.cases);
    const byCase = new Map(); ph.forEach((p) => { const k = p.caseId || ''; if (!byCase.has(k)) byCase.set(k, []); byCase.get(k).push(p); });
    const block = (title, list) => {
      L.push(''); L.push('=== ' + title);
      const byDate = new Map(); list.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach((p) => { const k = p.date + '|' + (p.visitId || ''); if (!byDate.has(k)) byDate.set(k, []); byDate.get(k).push(p); });
      byDate.forEach((ps) => {
        const p0 = ps[0];
        L.push('  ' + dmy(p0.date) + (p0.visitId ? ' · визит ' + p0.visitId : ' · вне визита') + (p0.vs ? ' · ' + p0.vs : '') + (p0.doc ? ' · ' + p0.doc : ''));
        SECT.forEach(([s, l]) => {
          const S = ps.filter((p) => p.section === s); if (!S.length) return;
          L.push('    ' + l + ':');
          S.forEach((p) => L.push('      orig/' + p.id + '.' + p.ext + ' — ' + (p.type === 'xray' ? 'снимок' : 'фото') + (p.name ? ', ' + p.name : '') + (p.teeth && p.teeth.length ? ', зубы ' + fmtTT(p.teeth) : '') + (p.comment ? ' — ' + String(p.comment).replace(/\s+/g, ' ') : '')));
        });
      });
    };
    cs.slice().sort((a, b) => (a.created || 0) - (b.created || 0)).forEach((c) => {
      const list = byCase.get(c.id) || []; if (!list.length) return;
      block('СЛУЧАЙ: ' + (c.title || 'без названия') + (c.teeth && c.teeth.length ? ' (зубы ' + fmtTT(c.teeth) + ')' : '') + (c.closed ? ' — завершён' : ''), list);
      byCase.delete(c.id);
    });
    byCase.forEach((list) => block('Без случая', list));
    return L.join('\r\n') + '\r\n';
  }
  // запись: перечитать с диска → слить по id (новее по upd) → записать; записи одного пациента — по очереди
  const operation = () => crypto.randomUUID().replaceAll('-', '');
  const originals = new WeakMap();
  const waiting = 'На Keenetic, ожидает синхронизации';
  async function sendPhoto(request) {
    const r = await must(call('nasWrite', request, 900000));
    if (r.request !== request.operation || !['saved', 'queued'].includes(r.state)) throw Error('Нет подтверждения');
    return r.state;
  }
  function saveChanges(pid) {
    const d = idxNow(pid), changes = [];
    for (const kind of ['photos', 'cases']) for (const row of d[kind]) {
      if (!originals.has(row)) continue;
      changes.push({ kind, before: originals.get(row), after: structuredClone(row) });
      originals.delete(row);
    }
    if (!changes.length) return Promise.resolve();
    const req = { operation:operation(), pid, changes, files:{}, patient:identFor(pid) };
    const task = (SAVEQ.get(pid) || Promise.resolve()).catch(() => {}).then(async () => {
      try {
        const state = await sendPhoto(req);
        if (state === 'saved') cput('idx:' + pid, JSON.stringify(d));
        return state;
      } catch (e) {
        IDX.delete(pid);
        await loadIdx(pid, true).catch(() => {});
        render();
        throw e;
      }
    });
    SAVEQ.set(pid, task);
    return task;
  }
  async function deliver(it) {
    const req = it.request, state = await sendPhoto(req);
    it.st = 'done';
    it.msg = state === 'queued' ? waiting : 'Сохранено';
    const e = IDX.get(it.pid);
    if (state === 'saved' && e && e.d) {
      for (const c of req.changes) {
        const rows = e.d[c.kind], i = rows.findIndex(x => x.id === c.after.id);
        if (i < 0) rows.push(c.after);
        else if (JSON.stringify(rows[i]) === JSON.stringify(c.before)) rows[i] = c.after;
      }
      e.t = Date.now();
      cput('idx:' + it.pid, JSON.stringify(e.d));
    }
    delete it.request;
  }
  function saveIdx(pid) {
    if (NAS) return saveChanges(pid);
    const prev = SAVEQ.get(pid) || Promise.resolve();
    const p = prev.catch(() => {}).then(async () => {
      const e = IDX.get(pid); if (!e || !e.d) return;
      await mkdirs(pdir(pid));
      const fresh = await getJSON(pdir(pid) + 'index.json');
      const m = mergeIdx(fresh, e.d);
      const pi = identFor(pid);
      if (pi && !sameIdent(m.patient, pi)) m.patient = Object.assign(pi, { upd: Date.now() });
      await putJSON(pdir(pid) + 'index.json', m);
      e.d = m; e.t = Date.now(); cput('idx:' + pid, JSON.stringify(m));
      // читаемая опись папки — на случай, если папку придётся разбирать без скрипта и без SQNS
      const txt = readme(pid, m);
      if (TXT.get(pid) !== txt) {
        const n = new Date(), p2 = (x) => String(x).padStart(2, '0');
        const out = '\ufeff' + txt.replace('{{T}}', p2(n.getDate()) + '.' + p2(n.getMonth() + 1) + '.' + n.getFullYear() + ' ' + p2(n.getHours()) + ':' + p2(n.getMinutes()));
        try { await must(call('put', { path: pdir(pid) + 'patient.txt', data: out, type: 'text/plain; charset=utf-8' }, 60000)); TXT.set(pid, txt); } catch (er) { /* опись — вспомогательная: не мешает сохранению индекса, перепишется при следующей записи */ }
      }
    });
    SAVEQ.set(pid, p);
    return p;
  }
  function touch(x, ch) { if (NAS && !originals.has(x)) originals.set(x, structuredClone(x)); Object.assign(x, ch, { upd: Date.now() }); }
  function count(pid, vid) {
    const d = pid && idxNow(String(pid)); if (!d) return null;
    return live(d.photos).filter((p) => vid == null || String(p.visitId) === String(vid)).length;
  }
  const PREF = new Map();
  function prefetch(pid) {
    pid = String(pid || ''); if (!pid || !BR.seen || !BR.configured) return;
    const t = PREF.get(pid) || 0; if (Date.now() - t < 60000) return;
    PREF.set(pid, Date.now());
    loadIdx(pid).then(() => { if (API && API.onCounts) API.onCounts(); }).catch(() => {});
  }

  /* ---------------- 3. разбор файлов: тип, EXIF, JPEG внутри RAW ---------------- */
  function sniff(u) {
    const s = (o, n) => String.fromCharCode(...u.subarray(o, o + n));
    if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'jpeg';
    if (u[0] === 0x89 && s(1, 3) === 'PNG') return 'png';
    if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'webp';
    if (s(4, 4) === 'ftyp') { const b = s(8, 4); if (b === 'crx ') return 'cr3'; if (/^(heic|heix|hevc|mif1|msf1|heim|heis)$/.test(b)) return 'heic'; if (b === 'avif') return 'avif'; return 'isobmff'; }
    if ((u[0] === 0x49 && u[1] === 0x49 && u[2] === 0x2a) || (u[0] === 0x4d && u[1] === 0x4d && u[3] === 0x2a)) return 'tiff';   // CR2, NEF, ARW, DNG…
    return 'other';
  }
  // TIFF-заголовок → дата съёмки и ориентация (IFD0 + Exif IFD)
  function tiffInfo(u, off) {
    const out = {};
    try {
      const le = u[off] === 0x49;
      const r16 = (p) => (le ? u[off + p] | (u[off + p + 1] << 8) : (u[off + p] << 8) | u[off + p + 1]);
      const r32 = (p) => (le ? (u[off + p] | (u[off + p + 1] << 8) | (u[off + p + 2] << 16)) + u[off + p + 3] * 16777216 : u[off + p] * 16777216 + ((u[off + p + 1] << 16) | (u[off + p + 2] << 8) | u[off + p + 3]));
      if (r16(2) !== 42) return out;
      const str = (p, n) => { let t = ''; for (let i = 0; i < n - 1; i++) { const c = u[off + p + i]; if (!c) break; t += String.fromCharCode(c); } return t; };
      const ifd = (p, depth) => {
        if (!p || depth > 2 || off + p + 2 > u.length) return;
        const n = r16(p); if (n > 400) return;
        for (let i = 0; i < n; i++) {
          const e = p + 2 + i * 12, tag = r16(e), cnt = r32(e + 4);
          if (tag === 0x0112) out.orient = r16(e + 8);
          else if (tag === 0x9003 && cnt >= 19) out.dto = str(r32(e + 8), cnt);
          else if (tag === 0x0132 && cnt >= 19) out.dt = str(r32(e + 8), cnt);
          else if (tag === 0x8769) ifd(r32(e + 8), depth + 1);
        }
      };
      ifd(r32(4), 0);
    } catch (e) { /* */ }
    return out;
  }
  function exifOf(u, kind) {
    let I = {};
    try {
      if (kind === 'jpeg') {
        let p = 2;
        while (p + 4 < u.length && u[p] === 0xff) {
          const mk = u[p + 1], len = (u[p + 2] << 8) | u[p + 3];
          if (mk === 0xda || mk === 0xd9) break;
          if (mk === 0xe1 && u[p + 4] === 0x45 && u[p + 5] === 0x78 && u[p + 6] === 0x69 && u[p + 7] === 0x66) { I = tiffInfo(u, p + 10); break; }
          p += 2 + len;
        }
      } else if (kind === 'tiff') I = tiffInfo(u, 0);
      else if (kind === 'cr3') {   // CMT1 — IFD0 (ориентация), CMT2 — Exif (дата съёмки)
        const lim = Math.min(u.length - 12, 4 << 20);
        for (let i = 0; i < lim; i++) {
          if (u[i] === 0x43 && u[i + 1] === 0x4d && u[i + 2] === 0x54 && (u[i + 3] === 0x31 || u[i + 3] === 0x32)) {
            const t = tiffInfo(u, i + 4); Object.keys(t).forEach((k) => { if (I[k] == null) I[k] = t[k]; });
            if (I.orient != null && I.dto) break;
          }
        }
      }
    } catch (e) { /* */ }
    const raw = I.dto || I.dt || '', m = /^(\d{4}):(\d\d):(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(raw);
    return { orient: I.orient || 1, shot: m ? m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + (m[6] ? ':' + m[6] : '') : null };
  }
  // все полные JPEG внутри файла (RAW хранит готовый JPEG от камеры) — по маркерам, с длинами сегментов
  function jpegsIn(u) {
    const out = []; const n = u.length; let i = 0;
    while (i < n - 4 && out.length < 12) {
      if (!(u[i] === 0xff && u[i + 1] === 0xd8 && u[i + 2] === 0xff)) { i++; continue; }
      const r = parseJpeg(u, i);
      if (r) { out.push(r); i = r.end; } else i += 2;
    }
    return out;
  }
  function parseJpeg(u, s) {
    const n = u.length; let p = s + 2, w = 0, h = 0, sos = false, guard = 0;
    while (p < n - 3 && guard++ < 5000) {
      if (u[p] !== 0xff) return null;
      let mk = u[p + 1];
      while (mk === 0xff && p < n - 2) { p++; mk = u[p + 1]; }
      if (mk === 0xd9) return w && h && sos ? { start: s, end: p + 2, w, h } : null;
      if ((mk >= 0xd0 && mk <= 0xd7) || mk === 0x01) { p += 2; continue; }
      const len = (u[p + 2] << 8) | u[p + 3]; if (len < 2) return null;
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) { h = (u[p + 5] << 8) | u[p + 6]; w = (u[p + 7] << 8) | u[p + 8]; }
      p += 2 + len;
      if (mk === 0xda) {   // данные скана — до следующего маркера
        sos = true;
        while (p < n - 1) {
          if (u[p] === 0xff) { const q = u[p + 1]; if (q === 0 || (q >= 0xd0 && q <= 0xd7) || q === 0xff) { p += q === 0xff ? 1 : 2; continue; } break; }
          p++;
        }
      }
    }
    return null;
  }
  const hasOrient = (u) => { const I = exifOf(u, 'jpeg'); return I.orient > 1 || exifHasOrientTag(u); };
  function exifHasOrientTag(u) { try { let p = 2; while (p + 4 < u.length && u[p] === 0xff) { const mk = u[p + 1], len = (u[p + 2] << 8) | u[p + 3]; if (mk === 0xda) break; if (mk === 0xe1) return true; p += 2 + len; } } catch (e) { /* */ } return false; }

  async function decode(blob) { try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { return null; } }
  // уменьшить с поворотом (ori — EXIF-ориентация, если браузер её не применил) → JPEG
  async function shrink(bmp, ori, max, q) {
    const rot = ori >= 5 && ori <= 8, W0 = bmp.width, H0 = bmp.height;
    let src = bmp, sw = W0, sh = H0;
    const k = Math.min(1, max / Math.max(W0, H0)), tw0 = W0 * k;
    while (tw0 < sw / 2.2) {   // ступенями — так мягче
      const c = document.createElement('canvas'); c.width = Math.round(sw / 2); c.height = Math.round(sh / 2);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
      src = c; sw = c.width; sh = c.height;
    }
    const tw = Math.max(1, Math.round(W0 * k)), th = Math.max(1, Math.round(H0 * k));
    const c = document.createElement('canvas'); c.width = rot ? th : tw; c.height = rot ? tw : th;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    const T = { 2: [-1, 0, 0, 1, tw, 0], 3: [-1, 0, 0, -1, tw, th], 4: [1, 0, 0, -1, 0, th], 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, th, 0], 7: [0, -1, -1, 0, th, tw], 8: [0, -1, 1, 0, 0, tw] }[ori];
    if (T) g.setTransform(...T);
    g.drawImage(src, 0, 0, tw, th);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    return { blob: b, w: c.width, h: c.height };
  }
  // файл → { orig, ext, kind, shot, view, thumb, w, h }
  async function prepare(file, xray) {
    const buf = await file.arrayBuffer(), u = new Uint8Array(buf), kind = sniff(u);
    const ex = (/\.([A-Za-z0-9]{1,5})$/.exec(file.name || '') || [])[1];
    const ext = (ex || { jpeg: 'jpg', png: 'png', webp: 'webp', cr3: 'cr3', heic: 'heic', tiff: 'tif' }[kind] || 'bin').toLowerCase();
    const I = exifOf(u, kind);
    let bmp = null, ori = 1;
    if (kind === 'jpeg' || kind === 'png' || kind === 'webp' || kind === 'avif') bmp = await decode(new Blob([buf], { type: file.type || 'image/' + kind }));
    else if (kind === 'cr3' || kind === 'tiff') {
      const L = jpegsIn(u).sort((a, b) => b.w * b.h - a.w * a.h);
      for (const j of L) {
        const sub = u.subarray(j.start, j.end);
        bmp = await decode(new Blob([sub], { type: 'image/jpeg' }));
        if (bmp) { if (!hasOrient(sub)) ori = I.orient || 1; break; }
      }
    } else bmp = await decode(file);   // HEIC и прочее — если браузер умеет
    let view = null, thumb = null, w = 0, h = 0;
    if (bmp) {
      const v = await shrink(bmp, ori, VIEW_PX, xray ? 0.95 : VIEW_Q); view = v.blob; w = v.w; h = v.h;
      thumb = (await shrink(bmp, ori, THUMB_PX, THUMB_Q)).blob;
      try { bmp.close(); } catch (e) { /* */ }
    }
    return { buf, ext, kind, shot: I.shot, view, thumb, w, h };
  }

  /* ---------------- 4. очередь загрузки ---------------- */
  const Q = { list: [], busy: false };   // { id, file, name, pid, meta, st: 'wait'|'proc'|'up'|'done'|'skip'|'err', msg }
  window.addEventListener('beforeunload', (e) => { if (Q.list.some((x) => x.st === 'wait' || x.st === 'proc' || x.st === 'up')) { e.preventDefault(); e.returnValue = ''; } });
  function enqueue(pid, files, meta) {
    if (READ_ONLY) return mini('Только чтение');
    [...files].forEach((f) => Q.list.push({ id: uid(), file: f, fileKeep: f, name: f.name || 'фото', pid: String(pid), meta: Object.assign({}, meta), st: 'wait', msg: '' }));
    runQ();
    render();
  }
  async function runQ() {
    if (Q.busy) return; Q.busy = true;
    try {
      for (;;) {
        const it = Q.list.find((x) => x.st === 'wait'); if (!it) break;
        try { await upload(it); } catch (e) { it.st = 'err'; it.msg = (NAS ? 'Не сохранено · ' : '') + String((e && e.message) || e); }
        it.file = null; if (it.st !== 'err') it.fileKeep = null;
        repaint();
      }
    } finally { Q.busy = false; }
    const errs = Q.list.filter((x) => x.st === 'err').length;
    if (!UI.open && Q.list.length) toast(errs ? 'Фото: не загружено ' + errs + ' — откройте «Фото»' : NAS && Q.list.some(x => x.msg === waiting) ? waiting : 'Фото загружены', errs ? 'warn' : 'ok');
    if (API && API.onCounts) API.onCounts();
    render();
  }
  async function upload(it) {
    if (READ_ONLY) throw Error('Только чтение');
    const pid = it.pid, m = it.meta;
    it.st = 'proc'; it.msg = 'обработка'; repaint();
    if (NAS && it.request) return deliver(it);
    const source = NAS ? structuredClone(await loadIdx(pid)) : await loadIdx(pid);
    const d = NAS ? structuredClone(source) : source;
    if (live(d.photos).some((p) => p.name === it.name && p.size === it.file.size)) { it.st = 'skip'; it.msg = 'уже есть у пациента'; return; }
    const P = await prepare(it.file, m.type === 'xray');
    // визит ещё не сохранён — сохранить, чтобы был id
    if (m.visitNew && !m.visitId) {
      it.msg = 'сохраняю визит'; repaint();
      const id = API && API.saveVisit ? await API.saveVisit() : null;
      if (!id) throw new Error('Визит не сохранён — сохраните его в SQNS и повторите');
      m.visitId = String(id); Q.list.forEach((x) => { if (x.meta.visitNew && !x.meta.visitId && x.pid === pid) x.meta.visitId = m.visitId; });
      if (UI.open && UI.pid === pid && UI.mode === 'visit' && !UI.visitId) { UI.visitId = m.visitId; UI.ctx = ctxNow() || UI.ctx; }
    }
    // случай: черновик создаётся при первом фото
    let cs = m.caseId ? live(d.cases).find((c) => c.id === m.caseId) : null;
    if (NAS && !cs && m.caseDraft && m.caseDraft.pending) cs = structuredClone(m.caseDraft.pending);
    if (NAS && !cs && m.caseId) {
      const queued = Q.list.find(x => x.pid === pid && x.meta.caseId === m.caseId && x.meta.caseDraft?.pending);
      if (queued) cs = structuredClone(queued.meta.caseDraft.pending);
    }
    if (!cs && m.caseDraft) {
      const same = Q.list.find((x) => x !== it && x.meta.caseDraft === m.caseDraft && x.meta.caseId);
      if (same) cs = live(d.cases).find((c) => c.id === same.meta.caseId);
      if (!cs) { cs = { id: NAS ? operation() : uid(), title: m.caseDraft.title || 'Фото', teeth: sortT(m.caseDraft.teeth || []), kinds: m.caseDraft.kinds || [], auto: !!m.caseDraft.auto, closed: false, created: Date.now() }; touch(cs, {}); d.cases.push(cs); }
      if (NAS) m.caseDraft.pending = structuredClone(cs);
      m.caseId = cs.id; Q.list.forEach((x) => { if (x.meta.caseDraft === m.caseDraft) x.meta.caseId = cs.id; });
      if (UI.caseDraft === m.caseDraft) { UI.caseId = cs.id; UI.caseDraft = null; }
      if (UI.add && UI.add.draft === m.caseDraft) { UI.add.caseId = cs.id; UI.add.draft = null; }
    }
    if (!cs) throw new Error('Случай не найден');
    const id = NAS ? operation() : uid(), base = pdir(pid);
    it.st = 'up'; it.msg = 'загрузка'; repaint();
    if (!NAS) {
      await mkdirs(base + 'orig/'); await mkdirs(base + 'view/'); await mkdirs(base + 'thumb/');
      await must(call('put', { path: base + 'orig/' + id + '.' + P.ext, data: P.buf, type: it.file.type || 'application/octet-stream' }));
      if (P.view) {
        await must(call('put', { path: base + 'view/' + id + '.jpg', data: await P.view.arrayBuffer(), type: 'image/jpeg' }));
        await must(call('put', { path: base + 'thumb/' + id + '.jpg', data: await P.thumb.arrayBuffer(), type: 'image/jpeg' }));
        TH.set(base + 'thumb/' + id + '.jpg', URL.createObjectURL(P.thumb));
        cputFile(base + 'thumb/' + id + '.jpg', P.thumb); cputFile(base + 'view/' + id + '.jpg', P.view);
      }
    }
    const ph = { id, caseId: cs.id, visitId: m.visitId || null, vs: m.vs || '', date: m.date, shot: P.shot, section: m.section, teeth: sortT(m.teeth || cs.teeth || []),
      comment: '', doc: m.doc || '', name: it.name, type: m.type === 'xray' ? 'xray' : undefined, ext: P.ext, size: it.file.size, w: P.w, h: P.h, view: !!P.view, added: Date.now() };
    touch(ph, {});
    d.photos.push(ph);
    if (!cs.teeth.length && ph.teeth.length) touch(cs, { teeth: ph.teeth });
    // визит добавил вид лечения (например, пломба после эндо) — виды и зубы случая пополняются, авто-название пересобирается
    if (m.kinds && m.kinds.length) {
      const K = mergeKinds(cs.kinds, m.kinds), T = sortT([...cs.teeth, ...K.flatMap((x) => x.teeth)]);
      if (JSON.stringify(K) !== JSON.stringify(cs.kinds || []) || T.length !== cs.teeth.length) {
        const ch = { kinds: K, teeth: T }; if (cs.auto) { const t = titleOf(K); if (t) ch.title = t; } touch(cs, ch);
      }
    }
    if (NAS) {
      const changes = [], before = source.cases.find(x => x.id === cs.id) || null;
      if (JSON.stringify(before) !== JSON.stringify(cs)) changes.push({ kind:'cases', before:structuredClone(before), after:cs });
      if (!before && m.caseDraft) m.caseDraft.pending = structuredClone(cs);
      changes.push({ kind:'photos', before:null, after:ph });
      const files = { orig:P.buf };
      if (P.view) { files.view = await P.view.arrayBuffer(); files.thumb = await P.thumb.arrayBuffer(); }
      it.request = { operation:operation(), pid, patient:identFor(pid), changes, files };
      return deliver(it);
    }
    await saveIdx(pid);
    it.st = 'done'; it.msg = P.view ? '' : 'сохранено без превью (формат ' + P.ext.toUpperCase() + ')';
  }

  /* ---------------- 5. миниатюры и просмотр ---------------- */
  const TH = new Map();   // путь → blob URL
  const THP = new Map();
  let thActive = 0; const thWait = [];
  function mediaURL(blob) {
    const url = URL.createObjectURL(blob);
    if (NAS) setTimeout(() => URL.revokeObjectURL(url), 60000);
    return url;
  }
  async function thumbUrl(path) {
    if (!NAS && TH.has(path)) return TH.get(path);
    if (THP.has(path)) return THP.get(path);
    const p = (async () => {
      const c = READ_ONLY ? null : await cget(path);
      if (c && c.b) { const u = URL.createObjectURL(c.b); if (!NAS) TH.set(path, u); THP.delete(path); return u; }
      while (thActive >= 6) await new Promise((r) => thWait.push(r));
      thActive++;
      try { const b = await getBin(path); if (!b) return null; const bl = new Blob([b], { type: 'image/jpeg' }); cputFile(path, bl); const u = mediaURL(bl); if (!NAS) TH.set(path, u); return u; }
      catch (e) { return null; }
      finally { thActive--; const n = thWait.shift(); if (n) n(); THP.delete(path); }
    })();
    THP.set(path, p);
    return p;
  }
  function fillThumbs(R) {
    R.querySelectorAll('img[data-src]').forEach((img) => {
      const path = img.dataset.src; img.removeAttribute('data-src');
      if (!NAS && TH.has(path)) { img.src = TH.get(path); img.classList.add('ld'); return; }
      thumbUrl(path).then((u) => { if (u) { img.src = u; img.classList.add('ld'); } else img.closest('.tl') && img.closest('.tl').classList.add('nothumb'); });
    });
  }

  /* ---------------- 6. окно ---------------- */
  const UI = { open: false, mode: 'visit', pid: null, ctx: null, visitId: null, caseId: null, caseDraft: null, pick: false, filter: [], add: null, lb: null, cmp: null, editT: false, menu: null };
  let host = null, R = null;
  const CSS = `
  :host{all:initial} *{box-sizing:border-box;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
  .sh{position:fixed;inset:0;z-index:2147483004;background:rgba(15,23,42,.5);display:flex;align-items:stretch;justify-content:center;padding:18px}
  .md{background:#f8fafc;color:#0f172a;border-radius:20px;width:min(1280px,100%);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 64px rgba(15,23,42,.35);position:relative}
  .hd{padding:13px 16px;background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff;display:flex;align-items:center;gap:12px}
  .hd h1{margin:0;font-size:16.5px;font-weight:700;flex:1;min-width:0} .hd small{display:block;font-weight:500;opacity:.88;font-size:12px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tabs{display:flex;gap:4px;background:rgba(255,255,255,.16);border-radius:11px;padding:3px}
  .tabs button{border:0;background:transparent;color:#fff;font-weight:700;font-size:12.5px;padding:6px 11px;border-radius:8px;cursor:pointer;opacity:.85} .tabs button.on{background:#fff;color:#4338ca;opacity:1}
  .x{border:0;background:rgba(255,255,255,.18);color:#fff;width:32px;height:32px;border-radius:10px;font-size:17px;cursor:pointer;flex:none} .x:hover{background:rgba(255,255,255,.3)}
  .bd{flex:1;overflow:auto;padding:14px 16px}
  .card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;margin-bottom:12px}
  .hint{font-size:12px;color:#64748b;line-height:1.45} .warn{color:#c2410c;font-weight:700}
  .btn{border:0;border-radius:10px;padding:8px 13px;font-size:12.5px;font-weight:700;cursor:pointer;background:#f1f5f9;color:#334155;white-space:nowrap} .btn:hover{background:#e2e8f0}
  .btn.pri{background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff} .btn.pri:hover{filter:brightness(1.06)} .btn:disabled{opacity:.5;cursor:default}
  .btn.sm{padding:5px 9px;font-size:12px} .link{border:0;background:none;color:#4f46e5;font-weight:700;font-size:12.5px;cursor:pointer;padding:2px 4px}
  input[type=text],input[type=date]{border:1px solid #cbd5e1;border-radius:10px;padding:7px 9px;font-size:13px;background:#fff;color:#0f172a;outline:none} input:focus{border-color:#818cf8}
  .row{display:flex;align-items:center;gap:8px;flex-wrap:wrap} .sp{flex:1}
  .lbl{font-size:12px;font-weight:700;color:#475569}
  .chip{display:inline-flex;align-items:center;gap:6px;border:1.5px solid #e2e8f0;background:#fff;border-radius:999px;padding:5px 11px;font-size:12.5px;font-weight:600;cursor:pointer;color:#334155}
  .chip:hover{border-color:#a5b4fc} .chip.on{border-color:#6366f1;background:#eef2ff;color:#3730a3} .chip .m{font-size:11px;color:#64748b;font-weight:600}
  .cbar{display:flex;flex-direction:column;gap:9px}
  .ttl{font-size:14px;font-weight:700;width:min(460px,100%)}
  .ktabs{display:inline-flex;gap:4px;background:#e2e8f0;border-radius:12px;padding:3px;margin:0 0 10px}
  .ktabs button{border:0;background:transparent;border-radius:9px;padding:7px 16px;font-size:13px;font-weight:700;color:#475569;cursor:pointer} .ktabs button.on{background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.15)}
  .ktabs button span{font-size:11px;font-weight:800;color:#fff;background:#64748b;border-radius:10px;padding:1px 6px;margin-left:3px} .ktabs button.on span{background:#6366f1}
  .rgc .col{background:#f8fafc} .tl.rg .im{background:#0f172a} .tl.rg img{object-fit:contain}
  .tl .rgb{position:absolute;right:5px;bottom:31px;background:#0f172a;color:#fff;font-size:10.5px;font-weight:800;border-radius:6px;padding:1px 6px;border:1px solid #475569}
  .cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
  .col{background:#fff;border:1.5px dashed #cbd5e1;border-radius:14px;padding:10px;min-height:300px;display:flex;flex-direction:column;gap:8px;transition:background .12s,border-color .12s}
  .col.dz{border-color:#6366f1;background:#eef2ff}
  .col h3{margin:0;font-size:13px;font-weight:800;color:#334155;display:flex;align-items:center;gap:8px} .col h3 .n{font-size:11.5px;color:#64748b;font-weight:700}
  .rgc .col h3{flex-wrap:wrap}
  .col .empty{flex:1;display:flex;align-items:center;justify-content:center;text-align:center;font-size:12px;color:#94a3b8;padding:14px;line-height:1.5}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
  .tl{position:relative;background:#f1f5f9;border-radius:10px;overflow:hidden;border:1px solid #e2e8f0}
  .tl .im{display:block;width:100%;aspect-ratio:4/3;background:#e2e8f0;cursor:zoom-in;position:relative}
  .tl img{width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .2s} .tl img.ld{opacity:1}
  .tl.nothumb .im::after,.tl.noview .im::after{content:attr(data-ext);position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-weight:800;color:#64748b;font-size:15px}
  .tl .cm{display:block;width:100%;border:0;border-top:1px solid #e2e8f0;background:#fff;text-align:left;font-size:11.5px;color:#334155;padding:5px 7px;cursor:text;min-height:26px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tl .cm.ph{color:#94a3b8} .tl input.cmi{width:100%;border:0;border-top:1px solid #818cf8;border-radius:0;font-size:11.5px;padding:5px 7px}
  .tl .ac{position:absolute;top:5px;right:5px;display:none;gap:4px} .tl:hover .ac{display:flex}
  .tl .ac button{border:0;background:rgba(15,23,42,.65);color:#fff;border-radius:7px;width:26px;height:24px;font-size:12px;cursor:pointer} .tl .ac button:hover{background:rgba(15,23,42,.85)}
  .tl .wb{position:absolute;left:5px;bottom:31px;background:#f59e0b;color:#fff;font-size:10.5px;font-weight:800;border-radius:6px;padding:1px 6px}
  .tl .tb{position:absolute;left:5px;top:5px;background:rgba(255,255,255,.9);color:#334155;font-size:10.5px;font-weight:800;border-radius:6px;padding:1px 6px}
  .mv{position:absolute;top:32px;right:5px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 8px 24px rgba(15,23,42,.18);z-index:3;padding:4px;display:flex;flex-direction:column}
  .mv button{border:0;background:none;text-align:left;font-size:12px;padding:6px 9px;border-radius:7px;cursor:pointer;color:#334155;white-space:nowrap} .mv button:hover{background:#eef2ff}
  .qb{border-top:1px solid #e2e8f0;background:#fff;padding:8px 16px;font-size:12px;max-height:140px;overflow:auto}
  .qb .qi{display:flex;gap:8px;padding:2px 0;color:#334155} .qb .qi .s{width:110px;flex:none;font-weight:700} .qb .err .s{color:#b91c1c} .qb .done .s{color:#15803d} .qb .skip .s{color:#64748b}
  .bar{height:5px;background:#e2e8f0;border-radius:3px;overflow:hidden;margin:4px 0 6px} .bar i{display:block;height:100%;background:linear-gradient(90deg,#0ea5a3,#6366f1)}
  .cases{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}
  .cs{background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;cursor:pointer;text-align:left;padding:0;display:flex;flex-direction:column}
  .cs:hover{border-color:#a5b4fc;box-shadow:0 6px 18px rgba(79,70,229,.12)}
  .cs .pr{display:grid;grid-template-columns:1fr 1fr;gap:2px;background:#e2e8f0}
  .cs .pr .im{position:relative;aspect-ratio:4/3;background:#f1f5f9} .cs .pr img{width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .2s} .cs .pr img.ld{opacity:1}
  .cs .pr .lb{position:absolute;left:5px;top:5px;background:rgba(15,23,42,.6);color:#fff;font-size:10.5px;font-weight:800;border-radius:6px;padding:1px 6px}
  .cs .pr .no{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11.5px;color:#94a3b8;font-weight:600}
  .cs .tx{padding:9px 11px;display:flex;flex-direction:column;gap:3px} .cs .tx b{font-size:13.5px} .cs .tx span{font-size:12px;color:#64748b}
  .cs .tx .cl{color:#15803d;font-weight:700}
  .grp{margin-bottom:16px} .grp>h4{margin:0 0 8px;font-size:12.5px;color:#334155;display:flex;gap:8px;align-items:baseline} .grp>h4 i{font-style:normal;color:#64748b;font-weight:600}
  .gsec{display:grid;grid-template-columns:130px 1fr;gap:10px;align-items:start;margin-bottom:8px} .gsec>.lbl{padding-top:6px}
  .tmap{max-width:620px} .tmap svg{display:block;width:100%}
  .phmap .ot.on .otb{fill:#c7d2fe;stroke:#4f46e5;stroke-width:1.6} .phmap .ot.has .otb{fill:#dcfce7;stroke:#4ade80;stroke-width:1.2}
  .tgrid{max-width:560px;padding:8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px} .tj{display:flex;align-items:stretch} .tj>i{width:2px;background:#cbd5e1;margin:0 6px;border-radius:2px}
  .th{flex:1;display:grid;grid-template-columns:repeat(8,1fr);gap:3px} .to{height:2px;background:#cbd5e1;margin:4px 0;border-radius:2px}
  .tgrid button{height:26px;border:1.5px solid #e2e8f0;background:#fff;border-radius:7px;font-size:11.5px;font-weight:700;padding:0;cursor:pointer;color:#64748b}
  .tgrid button:hover{border-color:#818cf8;color:#4338ca} .tgrid button.on{background:linear-gradient(135deg,#0ea5a3,#6366f1);border-color:transparent;color:#fff} .tgrid button.has{background:#dcfce7;border-color:#86efac;color:#166534}
  .seg{display:inline-flex;border:1.5px solid #e2e8f0;border-radius:10px;overflow:hidden} .seg button{border:0;background:#fff;padding:7px 11px;font-size:12.5px;font-weight:700;color:#475569;cursor:pointer} .seg button+button{border-left:1.5px solid #e2e8f0} .seg button.on{background:#eef2ff;color:#3730a3}
  .lb2{position:absolute;inset:0;background:rgba(2,6,23,.92);z-index:10;display:flex;flex-direction:column}
  .lb2 .lt{display:flex;align-items:center;gap:10px;padding:10px 14px;color:#e2e8f0;font-size:12.5px}
  .lb2 .lt b{color:#fff;font-size:13.5px} .lb2 .lt .sp{flex:1}
  .lb2 .lm{flex:1;display:flex;align-items:center;justify-content:center;position:relative;min-height:0;padding:0 56px}
  .lb2 .lm img{max-width:100%;max-height:100%;object-fit:contain;border-radius:6px} .lb2 .lm img.pre{width:100%;height:100%;filter:blur(2px)}
  .lb2 .nv{position:absolute;top:50%;transform:translateY(-50%);border:0;background:rgba(255,255,255,.14);color:#fff;width:42px;height:60px;border-radius:12px;font-size:22px;cursor:pointer} .lb2 .nv:hover{background:rgba(255,255,255,.26)}
  .lb2 .nv.l{left:8px} .lb2 .nv.r{right:8px}
  .lb2 .lf{padding:10px 14px;display:flex;gap:10px;align-items:center;color:#cbd5e1;font-size:12.5px} .lb2 .lf input{flex:1;background:#0f172a;color:#fff;border-color:#334155}
  .lb2 .btn{background:rgba(255,255,255,.14);color:#fff} .lb2 .btn:hover{background:rgba(255,255,255,.26)}
  .lb2 .ld0{color:#94a3b8;font-size:13px}
  .cmp{display:grid;grid-template-columns:1fr 1fr;gap:10px;flex:1;min-height:0;padding:0 14px 10px}
  .cmp .cc{display:flex;flex-direction:column;min-height:0;gap:6px} .cmp .cc .big{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#020617;border-radius:10px;overflow:hidden}
  .cmp .cc .big img{max-width:100%;max-height:100%;object-fit:contain}
  .cmp .cc .cap{color:#e2e8f0;font-size:12.5px;font-weight:700}
  .cmp .strip{display:flex;gap:5px;overflow-x:auto;padding-bottom:3px} .cmp .strip button{flex:none;width:74px;height:56px;border:2px solid transparent;border-radius:7px;overflow:hidden;padding:0;cursor:pointer;background:#1e293b}
  .cmp .strip button.on{border-color:#818cf8} .cmp .strip img{width:100%;height:100%;object-fit:cover;opacity:0} .cmp .strip img.ld{opacity:1}
  .msg{max-width:560px;margin:40px auto;text-align:center} .msg h2{font-size:17px;margin:8px 0} .msg p{font-size:13px;color:#475569;line-height:1.55}
  .msg .ic{font-size:40px}
  .tst{position:absolute;bottom:16px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;font-size:12.5px;font-weight:600;padding:8px 14px;border-radius:10px;z-index:20;display:none}
  .tst.show{display:block}
  .recent summary{cursor:pointer;color:#334155;font-size:13px}
  .recent summary b{color:#0f172a;margin-right:10px;font-size:14px}
  .recent summary small{display:block;margin:4px 0 0 16px;color:#64748b;font-size:12px}
  .recent .grid{margin-top:7px}
  .recent h4{margin:13px 0 0;color:#475569}
  @media(max-width:780px){.hd{flex-wrap:wrap}.hd .tabs{order:5;width:100%}.tabs button{flex:1;padding:6px 3px}}
  `;
  function mountUI() {
    if (host && document.body.contains(host)) return;
    host = document.createElement('div'); host.id = 'sqns-medzapis-photo';
    document.body.appendChild(host);
    R = host.attachShadow({ mode: 'open' });
    globalThis.SQNSMZ_GENERAL?.track(R);
    R.innerHTML = '<style>' + CSS + ((globalThis.SQNSMZ_TEETH || {}).CSS || '') + (globalThis.SQNSMZ_GENERAL?.css || '') + '</style><div id="w"></div>';
    R.addEventListener('keydown', (e) => e.stopPropagation());   // ввод в окне не доходит до горячих клавиш SQNS
  }
  // Esc и стрелки — пока окно открыто, раньше панели и SQNS (фокус может быть и вне окна)
  window.addEventListener('keydown', (e) => {
    if (!UI.open || !['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.composedPath()[0], inField = t && /INPUT|TEXTAREA|SELECT/.test(t.tagName || '');
    if (inField) { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); if (UI.cedit) { UI.cedit = null; render(); } else t.blur(); } return; }
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.key === 'Escape') { if (UI.menu) { UI.menu = null; render(); } else if (UI.lb || UI.cmp) { UI.lb = null; UI.cmp = null; render(); } else close(); return; }
    if (UI.lb) lbStep(e.key === 'ArrowLeft' ? -1 : 1);
  }, true);
  function close() { UI.recent = null; UI.open = false; UI.lb = null; UI.cmp = null; UI.menu = null; if (R) R.getElementById('w').innerHTML = ''; if (API && API.onCounts) API.onCounts(); }
  function mini(msg) { const t = R && R.getElementById('tst'); if (!t) { toast(msg); return; } t.textContent = msg; t.classList.add('show'); clearTimeout(mini._t); mini._t = setTimeout(() => t.classList.remove('show'), 2600); }

  // контекст из engine.js: пациент, визиты, текущий визит
  function ctxNow() { try { return API && API.ctx ? API.ctx() : null; } catch (e) { return null; } }
  const visitOf = (id) => (UI.ctx && UI.ctx.visits || []).find((v) => String(v.id) === String(id)) || null;
  async function openCommon(mode, visitId, withoutPatient = false) {
    mountUI();
    const c = withoutPatient ? null : ctxNow();
    if (!c?.pid && mode==='visit') { toast('Откройте карточку пациента', 'warn'); return; }
    if (!c?.pid) mode='recent';
    UI.recent=null; UI.showF=false;
    Object.assign(UI, { open: true, userCase: false, kind: 'photo', mode, pid: c?.pid ? String(c.pid) : null, ctx: c, visitId: visitId == null ? null : String(visitId), caseId: null, caseDraft: null, pick: false, filter: [], add: null, lb: null, cmp: null, editT: false, menu: null });
    if (NAS && UI.pid) IDX.delete(UI.pid);
    render();
    if (!BR.seen) { await hello(); render(); }
    if (!ready() || !UI.open) return;
    if (UI.mode==='recent') return openRecent();
    // прошлый индекс с этого ПК — показать сразу, свежий с диска — следом
    const pid = UI.pid, e0 = IDX.get(pid);
    if (!NAS && (!e0 || !e0.d)) { const c0 = await cget('idx:' + pid); if (c0 && UI.pid === pid) { try { const e1 = IDX.get(pid) || { d: null, t: 0 }; if (!e1.d) { e1.d = mergeIdx(JSON.parse(c0), null); e1.t = 0; IDX.set(pid, e1); if (mode === 'visit') pickCaseForVisit(); render(); } } catch (er) { /* */ } } }
    try { await loadIdx(pid, true); } catch (e) { /* покажем ошибку */ }
    if (UI.pid !== pid) return;
    // случай визита — заново по свежему индексу, если врач ещё не выбрал сам
    const d1 = idxNow(pid);
    if (UI.mode === 'visit' && d1 && !UI.userCase && (!UI.caseId || !live(d1.cases).some((c) => c.id === UI.caseId) || UI.caseDraft)) pickCaseForVisit();
    render();
  }
  // перечитать индекс открытого пациента (после настройки моста, «Повторить»)
  async function reloadOpen() {
    if (!UI.open || !ready()) { render(); return; }
    if (UI.mode==='recent') return openRecent();
    render();
    try { await loadIdx(UI.pid, true); } catch (e) { /* покажем ошибку */ }
    if (UI.mode === 'visit' && !UI.caseId && !UI.caseDraft) pickCaseForVisit();
    render();
  }
  function openVisit(visitId) {
    const c = ctxNow(); const vid = visitId != null ? visitId : c && c.selId;
    if (vid == null && !(c && c.selNew)) { toast('Сначала откройте визит', 'warn'); return; }
    return openCommon('visit', vid == null ? null : vid);
  }
  function openAlbum(withoutPatient=false) { return openCommon('album', null, withoutPatient===true); }
  async function openRecent() {
    const recent={open:new Set(),kind:'photo',filter:[],albums:null};
    Object.assign(UI,{mode:'recent',recent,lb:null,menu:null,cmp:null,editT:false,cedit:null});
    render();
    try {
      const r=await must(call('nasRecent',{operation:operation(),as:'text'},50000));
      const data=JSON.parse(r.data);
      if(!Array.isArray(data?.albums)) throw Error('Нет списка случаев');
      recent.albums=data.albums;
      recent.errors=data.errors;
    } catch(e) { recent.error=e.message; }
    if(UI.open && UI.recent===recent && UI.mode==='recent') render();
  }
  function personal(mode) {
    if(!UI.pid) return;
    UI.recent=null; UI.mode=mode; UI.editT=false; UI.cmp=null; UI.lb=null; UI.menu=null;
    if(mode==='visit') pickCaseForVisit();
    render();
  }
  const viewerPid=()=>UI.mode==='recent' ? UI.recent?.pid : UI.pid;
  const viewerIndex=()=>UI.mode==='recent' ? UI.recent.albums.find(a=>a.pid===viewerPid()) : idxNow(UI.pid);


  // случай для визита: уже есть фото визита → его случай; иначе открытый случай с теми же зубами; иначе — новый (черновик)
  function pickCaseForVisit() {
    const d = idxNow(UI.pid); if (!d) return;
    const v = UI.visitId ? visitOf(UI.visitId) : (UI.ctx.visits || []).find((x) => x.isNew);
    const mine = live(d.photos).filter((p) => UI.visitId && String(p.visitId) === UI.visitId);
    if (mine.length) { const c = mine.reduce((a, b) => ((b.added || 0) > (a.added || 0) ? b : a)); UI.caseId = c.caseId; UI.caseDraft = null; return; }
    if (READ_ONLY) { UI.caseId = null; UI.caseDraft = null; return; }
    const best = suggestCase(d, v);
    if (best) { UI.caseId = best.id; UI.caseDraft = null; UI.suggested = true; return; }
    UI.caseId = null; UI.caseDraft = draftFor(v);
  }
  // черновик нового случая по визиту: название по виду лечения
  function draftFor(v) {
    const K = kindsOf(v && v.svc);
    const t = sortT([...new Set([...K.flatMap((x) => x.teeth), ...((v && v.teeth) || [])])]);
    return { title: titleOf(K) || 'Фото от ' + dmy(v && v.date ? ymd(v.date) : ymd(new Date())), teeth: t, kinds: K, auto: true };
  }
  // продолжение лечения: открытый случай той же группы (терапия / хирургия / ортопедия) с теми же зубами, не старше 180 дней;
  // визит без услуг — самый свежий открытый случай не старше 60 дней
  function suggestCase(d, v) {
    const K = kindsOf(v && v.svc), G = groupsOf(K), vt = new Set([...K.flatMap((x) => x.teeth), ...((v && v.teeth) || [])]);
    const vd = v && v.date ? new Date(ymd(v.date)) : new Date(), age = (c) => (vd - new Date(c.last || ymd(new Date(c.created || Date.now())))) / 864e5;
    const L = caseList(d).filter((c) => !c.closed && age(c) <= (G.length || vt.size ? 180 : 60) && age(c) >= -1);
    const fit = L.map((c) => {
      const cg = groupsOf(c.kinds || []);
      if (G.length && cg.length && !G.some((g) => cg.includes(g))) return null;
      const ov = c.teeth.filter((t) => vt.has(t)).length;
      if (vt.size && !ov) return null;
      if (!vt.size && G.length && !cg.length) return null;
      return { c, ov };
    }).filter(Boolean).sort((a, b) => b.ov - a.ov || (b.c.last || '').localeCompare(a.c.last || ''));
    return fit.length ? fit[0].c : null;
  }
  // случаи с датами и превью, свежие сверху
  function caseList(d, kind) {
    const P = live(d.photos);
    return live(d.cases).map((c) => {
      const ph = P.filter((p) => p.caseId === c.id).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.added || 0) - (b.added || 0));
      const pk = kind ? ph.filter((p) => ofKind(p, kind)) : ph;
      const bef = pk.filter((p) => p.section === 'before'), aft = pk.filter((p) => p.section === 'after');
      const last = ph.length ? ph[ph.length - 1].date : ymd(new Date(c.created || Date.now()));
      return Object.assign({}, c, { ph, bef: bef[0] || null, aft: aft[aft.length - 1] || null, first: ph.length ? ph[0].date : null, last, n: kind ? pk.length : ph.length });
    }).sort((a, b) => (b.last || '').localeCompare(a.last || '') || (b.created || 0) - (a.created || 0));
  }
  const thumbPath = (p,pid=viewerPid()) => pdir(pid) + 'thumb/' + p.id + '.jpg';
  const viewPath = (p) => pdir(viewerPid()) + 'view/' + p.id + '.jpg';
  const origPath = (p) => pdir(viewerPid()) + 'orig/' + p.id + '.' + p.ext;

  /* ---------------- 7. отрисовка ---------------- */
  function render() {
    if (!UI.open || !R) return;
    const W = R.getElementById('w'), prev = W.querySelector('.bd'), sc = prev ? prev.scrollTop : 0;
    const c = UI.ctx || {}, recent = UI.mode==='recent', pn = !recent && c.patient ? c.patient.name : '';
    const v = UI.mode === 'visit' ? (UI.visitId ? visitOf(UI.visitId) : (c.visits || []).find((x) => x.isNew)) : null;
    const sub = recent ? 'Свежие случаи' : UI.mode === 'visit' ? 'Визит ' + (v ? 'от ' + dmy(ymd(v.date)) + (v.sum ? ' · ' + v.sum : '') : '') : UI.mode === 'case' ? 'Случай' : 'Все фото пациента';
    let body = '';
    if (!BR.seen) body = noBridge();
    else if (!BR.configured) body = notConfigured();
    else if (recent) body = recentBody();
    else {
      const e = IDX.get(UI.pid);
      if (!e || (!e.d && !e.err)) body = '<div class="msg"><div class="ic">⏳</div><p>Загружаю фото пациента…</p></div>';
      else if (!e.d && e.err) body = '<div class="msg"><div class="ic">⚠️</div><h2>Нет связи с хранилищем</h2><p>' + esc(e.err) + '</p><button class="btn pri" data-a="retry">Повторить</button> <button class="btn" data-a="settings">⚙ Настройки хранилища</button></div>';
      else if (UI.mode === 'visit') body = visitBody(e.d, v);
      else if (UI.mode === 'case') body = caseBody(e.d);
      else if (UI.mode === 'add') body = addBody(e.d);
      else body = albumBody(e.d);
    }
    const tab=(action,label,on)=>'<button data-a="'+action+'"'+(on?' class="on"':'')+'>'+label+'</button>';
    const tabs='<div class="tabs">'+(UI.pid && (UI.visitId || c.selId!=null || c.selNew) ? tab('tvisit','Визит',UI.mode==='visit'):'')+
      (UI.pid ? tab('talbum','Альбом пациента',!recent && UI.mode!=='visit'):'')+
      tab('trecent','Общий альбом',recent)+'</div>';
    W.innerHTML = '<div class="sh" id="sh"><div class="md"><div class="hd"><div style="font-size:24px">📷</div><h1>Фото' + (pn ? ' · ' + esc(pn) : '') + '<small>' + esc(sub) + '</small>' + (globalThis.SQNSMZ_GENERAL?.statusHtml || '') + '</h1>' + tabs +
      (BR.seen ? '<button class="x" data-a="settings" title="Настройки хранилища фото">⚙</button>' : '') + '<button class="x" data-a="close" title="Закрыть (Esc)">×</button></div>' +
      '<div class="bd">' + body + '</div>' + queueHtml() + (UI.lb ? lbHtml() : '') + (UI.cmp ? cmpHtml() : '') + '<div class="tst" id="tst"></div></div></div>';
    const bd = W.querySelector('.bd'); if (bd) bd.scrollTop = sc;
    bind(W);
    if (recent) {
      W.querySelectorAll('details.recent').forEach(el=>{
        const state=UI.recent;
        el.ontoggle=()=>{
          if(!el.isConnected || state!==UI.recent) return;
          if(el.open){ state.open.add(el.dataset.key); fillThumbs(el); }
          else state.open.delete(el.dataset.key);
        };
        if(el.open) fillThumbs(el);
      });
    } else fillThumbs(W);
    if (UI.lb) lbLoad();
    if (UI.cmp) cmpLoad();
  }
  // перерисовать только очередь (часто)
  function repaint() {
    if (!UI.open || !R) return;
    const W = R.getElementById('w'), q = W.querySelector('.qb'), h = queueHtml();
    if (q && h) q.outerHTML = h; else render();
  }
  function noBridge() {
    return '<div class="msg"><div class="ic">🧩</div><h2>Не установлен модуль хранилища фото</h2><p>Фото хранятся на NAS. Для связи с ним нужен отдельный небольшой скрипт Tampermonkey — его ставят один раз на каждый компьютер.</p>' +
      '<p><a href="' + BRIDGE_URL + '" target="_blank" rel="noopener"><b>Установить модуль хранилища</b></a> → Tampermonkey → «Установить» → обновите страницу (F5).</p><button class="btn" data-a="recheck">Проверить снова</button></div>';
  }
  function notConfigured() {
    return '<div class="msg"><div class="ic">⚙️</div><h2>Проверьте подключение к ОМЕГЕ</h2><p>Обновите модуль хранилища и откройте SQNS в рабочей сети.</p><button class="btn pri" data-a="settings">⚙ Настроить хранилище</button> <button class="btn" data-a="recheck">Проверить снова</button></div>';
  }
  function tile(p, opts) {
    opts = opts || {};
    const warn = p.shot && p.date && p.shot.slice(0, 10) !== p.date ? '<span class="wb" title="Дата съёмки отличается от даты">⚠ снято ' + esc(dmy(p.shot)) + '</span>' : '';
    const menu = UI.menu === p.id ? '<div class="mv">' + SECT.filter(([k]) => k !== p.section).map(([k, l]) => '<button data-a="mvto" data-id="' + p.id + '" data-s="' + k + '">→ ' + l + '</button>').join('') +
      '<button data-a="dl" data-id="' + p.id + '">⬇ Скачать оригинал</button><button data-a="del" data-id="' + p.id + '">🗑 Удалить</button></div>' : '';
    const cm = UI.cedit === p.id ? '<input class="cmi" data-cmi="' + p.id + '" value="' + esc(p.comment || '') + '" placeholder="комментарий">'
      : '<button class="cm' + (p.comment ? '' : ' ph') + '" data-a="cedit" data-id="' + p.id + '" title="' + esc(p.comment || 'Добавить комментарий') + '">' + esc(p.comment || '＋ комментарий') + '</button>';
    return '<div class="tl' + (p.view ? '' : ' noview') + (isRg(p) ? ' rg' : '') + '"><div class="im" data-a="lb" data-id="' + p.id + '" data-ext="' + esc(String(p.ext || '').toUpperCase()) + '">' + (p.view ? '<img data-src="' + esc(thumbPath(p)) + '" alt="">' : '') + '</div>' +
      (opts.tooth && p.teeth && p.teeth.length ? '<span class="tb">' + esc(fmtTT(p.teeth)) + '</span>' : '') + (isRg(p) ? '<span class="rgb">Rg</span>' : '') + warn +
      '<div class="ac"><button data-a="dl" data-id="' + p.id + '" title="Скачать оригинал">⬇</button><button data-a="menu" data-id="' + p.id + '" title="Ещё">⋯</button></div>' + menu + cm + '</div>';
  }
  // компактная формула номерами, как в шаблонах медзаписи: верх 18–11 | 21–28, низ 48–41 | 31–38
  function teethPicker(sel, has, attr) {
    const S = new Set(sel || []), H = new Set(has || []);
    const b = (t) => '<button ' + attr + '="' + t + '" class="' + (S.has(t) ? 'on' : H.has(t) ? 'has' : '') + '">' + t + '</button>';
    const half = (a) => '<div class="th">' + a.map(b).join('') + '</div>';
    const row = (L, R) => '<div class="tj">' + half(L) + '<i></i>' + half(R) + '</div>';
    return '<div class="tgrid">' + row(SEQ.slice(0, 8), SEQ.slice(8, 16)) + '<div class="to"></div>' + row(SEQ.slice(16, 24), SEQ.slice(24)) + '</div>';
  }
  // --- визит: случай + три раздела
  function visitBody(d, v) {
    const cases = caseList(d), cur = UI.caseId ? cases.find((c) => c.id === UI.caseId) : null;
    const vph = live(d.photos).filter((p) => UI.visitId && String(p.visitId) === UI.visitId);
    const vCases = [...new Set(vph.map((p) => p.caseId))];
    const vt = new Set((v && v.teeth) || []);
    let h = '<div class="card cbar"><div class="row"><span class="lbl">Случай:</span>';
    // случаи этого визита + подходящие открытые + «новый»
    const shown = cases.filter((c) => vCases.includes(c.id) || c.id === UI.caseId || (!c.closed && c.teeth.some((t) => vt.has(t)))).slice(0, 6);
    shown.forEach((c) => { h += '<button class="chip' + (c.id === UI.caseId ? ' on' : '') + '" data-a="case" data-id="' + c.id + '">' + esc(c.title) + tTag(c) + (vCases.includes(c.id) ? '' : ' <span class="m">с ' + esc(dmy(c.first || ymd(new Date(c.created)))) + '</span>') + '</button>'; });
    h += '<button class="chip' + (UI.caseDraft ? ' on' : '') + '" data-a="newcase">＋ Новый случай</button>';
    if (cases.length > shown.length) h += '<button class="link" data-a="pickcase">другие случаи (' + (cases.length - shown.length) + ')…</button>';
    h += '</div>';
    if (UI.pick) h += '<div class="row">' + cases.filter((c) => !shown.includes(c)).map((c) => '<button class="chip" data-a="case" data-id="' + c.id + '">' + esc(c.title) + ' <span class="m">' + esc(fmtTT(c.teeth)) + ' · ' + esc(dmy(c.last)) + (c.closed ? ' · завершён' : '') + '</span></button>').join('') + '</div>';
    const T = cur || UI.caseDraft;
    if (T) {
      h += '<div class="row"><input type="text" class="ttl" data-in="title" value="' + esc(T.title) + '" placeholder="Название случая">' +
        '<span class="lbl">Зубы:</span><span>' + (T.teeth.length ? esc(fmtTT(T.teeth)) : '<span class="hint">не указаны</span>') + '</span><button class="link" data-a="editT">' + (UI.editT ? 'готово' : '✎ изменить') + '</button>' +
        (cur ? '<span class="sp"></span><label class="hint" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-a="closed"' + (cur.closed ? ' checked' : '') + '> случай завершён</label>' : '') + '</div>';
      if (UI.editT) h += teethPicker(T.teeth, [], 'data-ct');
      if (UI.suggested && cur && !vCases.includes(cur.id)) h += '<div class="hint">Продолжение лечения от ' + esc(dmy(cur.first || ymd(new Date(cur.created)))) + ' — те же зубы и вид лечения. Фото этого визита добавятся в этот случай' + (cur.auto ? ', название обновится само' : '') + '. Если это другое лечение — «＋ Новый случай».</div>';
      if (UI.caseDraft) h += '<div class="hint">Новый случай появится в альбоме вместе с первым фото.</div>';
    }
    h += '</div>';
    h += cols(vph.filter((p) => cur && p.caseId === cur.id));
    const vn = vph.filter((p) => cur && p.caseId === cur.id).length;
    h += '<div class="row" style="margin-top:10px"><span class="hint">Оригиналы сохраняются как есть; для просмотра скрипт делает уменьшенную копию. На фото: ⬇ — скачать оригинал, ⋯ — перенести в другой раздел, удалить.</span><span class="sp"></span>' +
      (vn ? '<button class="btn" data-a="zipvisit">⬇ Скачать оригиналы визита (' + vn + ')</button>' : '') + '</div>';
    return h;
  }
  // вкладки «Фото | Рентген» с числами
  function kindTabs(list,kind=UI.kind) {
    const n = (k) => list.filter((p) => ofKind(p, k)).length;
    return '<div class="ktabs">' + ['photo', 'xray'].map((k) => '<button data-a="kind" data-k="' + k + '" class="' + (kind === k ? 'on' : '') + '">' + (k === 'xray' ? '🩻 ' : '📷 ') + KIND_L[k] + (n(k) ? ' <span>' + n(k) + '</span>' : '') + '</button>').join('') + '</div>';
  }
  // три раздела с перетаскиванием (визит и «вне визита»); файлы — текущего типа (фото / рентген)
  function cols(all) {
    const ph = all.filter((p) => ofKind(p, UI.kind)), rg = UI.kind === 'xray';
    return kindTabs(all) + '<div class="cols' + (rg ? ' rgc' : '') + '">' + SECT.map(([k, l]) => {
      const L = ph.filter((p) => p.section === k).sort((a, b) => (a.added || 0) - (b.added || 0));
      const paste = rg ? '<button class="btn sm" data-a="pasteRg" data-s="' + k + '">Вставить из буфера</button>' : '';
      return '<div class="col" data-drop="' + k + '"><h3>' + l + ' <span class="n">' + (L.length || '') + '</span><span class="sp"></span>' + paste + '<button class="btn sm pri" data-a="pick" data-s="' + k + '">＋ Добавить</button></h3>' +
        (L.length ? '<div class="grid">' + L.map((p) => tile(p)).join('') + '</div>' : '<div class="empty">' + (rg ? 'Перетащите снимки сюда<br>или «＋ Добавить»<br>JPEG-экспорт из EasyDent' : 'Перетащите фото сюда<br>или «＋ Добавить»<br>CR3, JPEG, фото с телефона') + '</div>') + '</div>';
    }).join('') + '</div>';
  }
  function recentBody() {
    const r=UI.recent;
    if(r?.error) return '<div class="msg"><p>'+esc(r.error)+'</p><button class="btn pri" data-a="retry">Повторить</button></div>';
    if(!r?.albums) return '<div class="msg"><p>Загружаю случаи…</p></div>';
    const cases=r.albums.flatMap(a=>caseList(a,r.kind).filter(c=>c.n).map(c=>{
      const frames=c.ph.filter(p=>ofKind(p,r.kind)).sort((a,b)=>(a.date||'').localeCompare(b.date||'') ||
        SECT.findIndex(x=>x[0]===a.section)-SECT.findIndex(x=>x[0]===b.section) || captureOrder(a,b));
      return {a,c,frames,last:frames.at(-1),teeth:(c.teeth||[]).map(String)};
    })).sort((x,y)=>(y.last.date||'').localeCompare(x.last.date||'') || (y.last.added||0)-(x.last.added||0));
    let h=kindTabs(r.albums.flatMap(a=>a.photos),r.kind);
    if(r.errors) h+='<div class="hint warn">Недоступно папок: '+Number(r.errors)+' <button class="link" data-a="retry">Повторить</button></div>';
    h+='<div class="row" style="margin-bottom:12px"><span class="sp"></span>'+
      (r.filter.length?'<span class="hint">'+esc(fmtTT(r.filter))+'</span><button class="link" data-a="nofilter">сбросить</button>':'')+
      '<button class="link" data-a="showfilter">'+(r.showF?'скрыть схему':'🦷 по зубам')+'</button></div>';
    if(r.showF) h+='<div class="card">'+teethPicker(r.filter,cases.flatMap(x=>x.teeth),'data-ft')+'</div>';
    const visible=cases.filter(x=>!r.filter.length || x.teeth.some(t=>r.filter.includes(t)));
    if(!visible.length) return h+'<div class="msg"><p>'+(r.filter.length?'По выбранным зубам случаев нет.':'Снимков нет')+'</p></div>';
    if(!r.initialized){ r.open=new Set([visible[0].a.pid+':'+visible[0].c.id]); r.initialized=true; }
    return h+visible.map(({a,c,frames,last,teeth})=>{
      const key=a.pid+':'+c.id;
      let html='<details class="card recent" data-pid="'+esc(a.pid)+'" data-key="'+esc(key)+'"'+(r.open.has(key)?' open':'')+'><summary><b>'+
        esc(a.name)+'</b>'+esc(c.title)+' · '+frames.length+'<small>'+esc([dmy(last.date),fmtTT(teeth),last.doc].filter(Boolean).join(' · '))+'</small></summary>';
      for(const [section,label] of [...SECT,['','Снимки']]){
        const group=frames.filter(p=>(Object.hasOwn(SECT_L,p.section)?p.section:'')===section);
        if(!group.length) continue;
        html+='<h4>'+label+'</h4><div class="grid">'+group.map(p=>
          '<div class="tl'+(p.view?'':' noview')+(isRg(p)?' rg':'')+'"><div class="im" data-a="lb" data-id="'+esc(p.id)+'" data-ext="'+esc(p.ext)+'">'+
          (p.view?'<img data-src="'+esc(thumbPath(p,a.pid))+'" alt="">':'')+'</div><div class="ac"><button data-a="dl" data-id="'+esc(p.id)+'" title="Скачать оригинал">⬇</button></div></div>'
        ).join('')+'</div>';
      }
      return html+'</details>';
    }).join('');
  }

  // --- альбом: фильтр по зубам + карточки случаев
  function albumBody(d) {
    const K = UI.kind, all = caseList(d, K).filter((c) => c.n || (K === 'photo' && !c.ph.length)), F = UI.filter, every = live(d.photos);
    const withT = new Set(); all.forEach((c) => c.teeth.forEach((t) => withT.add(t)));
    const L = F.length ? all.filter((c) => c.teeth.some((t) => F.includes(t))) : all;
    let h = kindTabs(every) + '<div class="row" style="margin-bottom:12px"><button class="btn pri" data-a="addout">＋ ' + (K === 'xray' ? 'Снимки' : 'Фото') + ' вне визита</button><span class="sp"></span>' +
      (F.length ? '<span class="hint">Фильтр: ' + esc(fmtTT(F)) + '</span><button class="link" data-a="nofilter">сбросить</button>' : '') + '<button class="link" data-a="showfilter">' + (UI.showF ? 'скрыть схему' : '🦷 по зубам') + '</button></div>';
    if (UI.showF) h += '<div class="card">' + teethPicker(F, [...withT], 'data-ft') + '<div class="hint" style="margin-top:6px">Зелёные — есть фото. Клик — показать случаи этого зуба.</div></div>';
    if (!all.length) return h + '<div class="msg"><div class="ic">' + (K === 'xray' ? '🩻' : '🖼️') + '</div><h2>' + (K === 'xray' ? 'Рентгеновских снимков пока нет' : 'Фото пока нет') + '</h2><p>Добавляйте в визите («📷 Фото / Rg» в подвале «Визита», вкладка «' + KIND_L[K] + '») или здесь — «＋ ' + (K === 'xray' ? 'Снимки' : 'Фото') + ' вне визита».</p></div>';
    if (!L.length) return h + '<div class="msg"><p>По выбранным зубам случаев нет.</p></div>';
    h += '<div class="cases">' + L.map((c) => {
      const im = (p, lb) => '<div class="im">' + (p && p.view ? '<img data-src="' + esc(thumbPath(p)) + '" alt="">' : '<div class="no">' + (p ? esc(String(p.ext).toUpperCase()) : 'нет «' + lb.toLowerCase() + '»') + '</div>') + '<span class="lb">' + lb + '</span></div>';
      const dates = c.first && c.first !== c.last ? dmy(c.first) + ' — ' + dmy(c.last) : dmy(c.last);
      return '<button class="cs" data-a="opencase" data-id="' + c.id + '"><div class="pr">' + im(c.bef, 'До') + im(c.aft, 'После') + '</div><div class="tx"><b>' + esc(c.title) + '</b>' +
        '<span>' + (c.teeth.length ? esc(fmtTT(c.teeth)) + ' · ' : '') + esc(dates) + ' · ' + (K === 'xray' ? 'снимков' : 'фото') + ': ' + c.n + (c.ph.length > c.n ? ' (всего ' + c.ph.length + ')' : '') + (c.closed ? ' · <span class="cl">завершён</span>' : '') + '</span></div></button>';
    }).join('') + '</div>';
    if (!NAS && !READ_ONLY) h += '<div class="hint" style="margin-top:14px">Открытые фото запоминаются на этом компьютере — второй раз альбом открывается сразу. <button class="link" data-a="clrcache">Удалить копии фото с этого ПК</button></div>';
    return h;
  }
  // --- случай: лента по датам, в каждой три раздела
  function caseBody(d) {
    const c = caseList(d).find((x) => x.id === UI.caseId);
    if (!c) return '<div class="msg"><p>Случай не найден.</p><button class="btn" data-a="talbum">← Альбом</button></div>';
    let h = '<div class="card cbar"><div class="row"><button class="link" data-a="talbum">← Альбом</button><input type="text" class="ttl" data-in="title" value="' + esc(c.title) + '">' +
      '<span class="lbl">Зубы:</span><span>' + (c.teeth.length ? esc(fmtTT(c.teeth)) : '<span class="hint">не указаны</span>') + '</span><button class="link" data-a="editT">' + (UI.editT ? 'готово' : '✎ изменить') + '</button><span class="sp"></span>' +
      '<label class="hint" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-a="closed"' + (c.closed ? ' checked' : '') + '> случай завершён</label></div>';
    if (UI.editT) h += teethPicker(c.teeth, [], 'data-ct');
    h += '<div class="row"><button class="btn pri" data-a="cmp"' + (c.ph.length < 2 ? ' disabled' : '') + '>⇆ Сравнить до / после</button><button class="btn" data-a="addcase">＋ Добавить фото</button>' + (c.n ? '<button class="btn" data-a="zipcase">⬇ Скачать все оригиналы (' + c.n + ')</button>' : '') +
      (!c.n ? '<button class="btn" data-a="delcase">🗑 Удалить пустой случай</button>' : '') + '</div></div>';
    const G = new Map();
    c.ph.forEach((p) => { const k = (p.date || '') + '|' + (p.visitId || ''); if (!G.has(k)) G.set(k, []); G.get(k).push(p); });
    [...G.entries()].sort((a, b) => b[0].localeCompare(a[0])).forEach(([k, L]) => {
      const p0 = L[0], vv = p0.visitId ? visitOf(p0.visitId) : null;
      h += '<div class="grp"><h4>' + esc(dmy(p0.date)) + ' <i>' + esc(p0.visitId ? 'визит' + ((vv && vv.sum) || p0.vs ? ': ' + ((vv && vv.sum) || p0.vs) : '') : 'вне визита') + '</i></h4>';
      SECT.forEach(([s, l]) => { const S = L.filter((p) => p.section === s); if (S.length) h += '<div class="gsec"><span class="lbl">' + l + '</span><div class="grid">' + S.map((p) => tile(p, { tooth: true })).join('') + '</div></div>'; });
      h += '</div>';
    });
    if (!c.n) h += '<div class="msg"><p>В случае пока нет фото.</p></div>';
    return h;
  }
  // --- добавить вне визита: случай, зубы, дата, раздел → файлы
  function addBody(d) {
    const A = UI.add, cases = caseList(d);
    let h = '<div class="card cbar"><div class="row"><button class="link" data-a="talbum">← Альбом</button><b style="font-size:14px">Фото и снимки вне визита</b></div>';
    h += '<div class="row"><span class="lbl">Случай:</span><button class="chip' + (!A.caseId ? ' on' : '') + '" data-a="acase" data-id="">＋ Новый</button>' +
      cases.slice(0, 10).map((c) => '<button class="chip' + (A.caseId === c.id ? ' on' : '') + '" data-a="acase" data-id="' + c.id + '">' + esc(c.title) + tTag(c) + '</button>').join('') + '</div>';
    if (!A.caseId) h += '<div class="row"><input type="text" class="ttl" data-in="atitle" value="' + esc(A.title) + '" placeholder="Название случая, например «Ортопедия 1.4–1.6»"></div>';
    h += '<div class="row"><span class="lbl">Зубы:</span><span>' + (A.teeth.length ? esc(fmtTT(A.teeth)) : '<span class="hint">отметьте на схеме</span>') + '</span></div>' + teethPicker(A.teeth, [], 'data-at');
    h += '<div class="row"><span class="lbl">Дата:</span><input type="date" data-in="adate" value="' + esc(A.date) + '">' +
      (A.caseId ? '<span class="sp"></span><button class="btn" data-a="opencase" data-id="' + A.caseId + '">Открыть случай →</button>' : '') + '</div>';
    if (!A.caseId && !A.title.trim()) h += '<div class="hint warn" style="margin-top:4px">Укажите название случая — потом добавляйте фото</div>';
    h += '</div>';
    const ph = A.caseId ? live(d.photos).filter((p) => p.caseId === A.caseId && p.date === A.date) : [];
    return h + cols(ph);
  }
  function queueHtml() {
    if (!Q.list.length) return '';
    const n = Q.list.length, done = Q.list.filter((x) => x.st === 'done' || x.st === 'skip' || x.st === 'err').length, act = Q.list.find((x) => x.st === 'proc' || x.st === 'up');
    const err = Q.list.filter((x) => x.st === 'err');
    const stl = { wait: 'в очереди', proc: 'обработка…', up: 'загрузка…', done: '✓ загружено', skip: 'пропущено', err: '✕ ошибка' };
    let h = '<div class="qb"><div class="row"><b>' + (done < n ? 'Загрузка фото: ' + done + ' из ' + n + (act ? ' · ' + esc(act.name) + ' — ' + esc(act.msg) : '') : (NAS ? 'Обработано: ' : 'Загружено: ') + Q.list.filter((x) => x.st === 'done').length + ' из ' + n) + '</b><span class="sp"></span>' +
      (done === n ? '<button class="link" data-a="qclear">скрыть</button>' : '') + (err.length && done === n ? '<button class="link" data-a="qretry">повторить ошибки</button>' : '') + '</div>' +
      '<div class="bar"><i style="width:' + Math.round(done / n * 100) + '%"></i></div>';
    Q.list.filter((x) => x.st === 'err' || x.st === 'skip' || (x.st === 'done' && x.msg)).forEach((x) => { h += '<div class="qi ' + x.st + '"><span class="s">' + stl[x.st] + '</span><span>' + esc(x.name) + (x.msg ? ' — ' + esc(x.msg) : '') + '</span></div>'; });
    return h + '</div>';
  }

  /* ---------------- 8. просмотр и сравнение ---------------- */
  const VW = new Map(), VWP = new Map();
  async function viewUrl(p) {
    const k = viewPath(p); if (!NAS && VW.has(k)) return VW.get(k);
    if (VWP.has(k)) return VWP.get(k);
    const pr = (async () => {
      const c = READ_ONLY ? null : await cget(k); let bl = c && c.b;
      if (bl) cput(k, Object.assign({}, c, { t: Date.now() }));   // свежесть для вытеснения
      else { const b = await getBin(k); if (!b) return null; bl = new Blob([b], { type: 'image/jpeg' }); cputFile(k, bl); }
      const u = mediaURL(bl); if (!NAS) VW.set(k, u); return u;
    })().finally(() => VWP.delete(k));
    VWP.set(k, pr);
    const u = await pr.catch(() => null); if (!u) return null;
    if (VW.size > 40) { const f = VW.keys().next().value; URL.revokeObjectURL(VW.get(f)); VW.delete(f); }
    return u;
  }
  function lbList() {
    const d = viewerIndex(); if (!d) return [];
    const p = live(d.photos).find((x) => x.id === UI.lb); if (!p) return [];
    let L = live(d.photos).filter((x) => x.caseId === p.caseId);
    if (UI.mode==='recent') L=L.filter(x=>ofKind(x,UI.recent.kind));
    if (UI.mode === 'visit') L = L.filter((x) => String(x.visitId) === String(p.visitId));
    const so = { before: 0, process: 1, after: 2 };
    return L.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (so[a.section] ?? 3) - (so[b.section] ?? 3) || captureOrder(a, b));
  }
  function lbHtml() {
    const L = lbList(), i = L.findIndex((x) => x.id === UI.lb), p = L[i]; if (!p) return '';
    return '<div class="lb2"><div class="lt"><b>' + esc(SECT_L[p.section]) + '</b><span>' + esc(dmy(p.date)) + (p.teeth.length ? ' · ' + esc(fmtTT(p.teeth)) : '') + (p.doc ? ' · ' + esc(p.doc) : '') + ' · ' + esc(p.name) + '</span><span class="sp"></span><span>' + (i + 1) + ' / ' + L.length + '</span>' +
      '<button class="btn sm" data-a="dl" data-id="' + p.id + '">⬇ Оригинал</button><button class="btn sm" data-a="lbclose">✕</button></div>' +
      '<div class="lm">' + (i > 0 ? '<button class="nv l" data-a="lbprev">‹</button>' : '') + (p.view ? (TH.has(thumbPath(p)) || VW.has(viewPath(p)) ? '<img id="lbimg" class="' + (VW.has(viewPath(p)) ? '' : 'pre') + '" src="' + (VW.get(viewPath(p)) || TH.get(thumbPath(p))) + '" alt="">' : '<span class="ld0" id="lbimg">Загрузка…</span>') : '<span class="ld0" id="lbimg">Просмотр недоступен для формата ' + esc(String(p.ext).toUpperCase()) + ' — скачайте оригинал</span>') + (i < L.length - 1 ? '<button class="nv r" data-a="lbnext">›</button>' : '') + '</div>' +
      '<div class="lf"><span>Комментарий:</span><input type="text" data-lbc="' + p.id + '" value="' + esc(p.comment || '') + '" placeholder="уточнение к фото"></div></div>';
  }
  function lbLoad() {
    const d = viewerIndex(), p = d && live(d.photos).find((x) => x.id === UI.lb); if (!p || !p.view) return;
    const id = UI.lb, pid=viewerPid();
    viewUrl(p).then((u) => { if (!UI.open || UI.lb !== id || viewerPid()!==pid) return; const s = R.getElementById('lbimg'); if (!s) return; if (u) s.outerHTML = '<img id="lbimg" src="' + u + '" alt="">'; else if (s.tagName !== 'IMG') s.textContent = 'Не удалось загрузить фото'; });
    if (READ_ONLY) return;
    const L = lbList(), i = L.findIndex((x) => x.id === id); [L[i + 1], L[i - 1]].forEach((n) => { if (n && n.view) viewUrl(n); });   // соседи — заранее
  }
  function lbStep(k) { const L = lbList(), i = L.findIndex((x) => x.id === UI.lb); const n = L[i + k]; if (n) { UI.lb = n.id; render(); } }
  function cmpHtml() {
    const d = idxNow(UI.pid); const c = d && caseList(d).find((x) => x.id === UI.caseId); if (!c) return '';
    const A = c.ph.find((p) => p.id === UI.cmp.a), B = c.ph.find((p) => p.id === UI.cmp.b);
    const strip = (side, cur) => '<div class="strip">' + c.ph.filter((p) => p.view).map((p) => '<button class="' + (cur && cur.id === p.id ? 'on' : '') + '" data-a="cmpset" data-side="' + side + '" data-id="' + p.id + '" title="' + esc(SECT_L[p.section] + ' · ' + dmy(p.date)) + '"><img data-src="' + esc(thumbPath(p)) + '" alt=""></button>').join('') + '</div>';
    const cap = (p) => (p ? esc(SECT_L[p.section]) + ' · ' + esc(dmy(p.date)) + (p.comment ? ' · ' + esc(p.comment) : '') : '—');
    return '<div class="lb2"><div class="lt"><b>' + esc(c.title) + '</b><span>' + esc(fmtTT(c.teeth)) + '</span><span class="sp"></span><button class="btn sm" data-a="cmpclose">✕</button></div>' +
      '<div class="cmp"><div class="cc"><div class="cap">' + cap(A) + '</div><div class="big" id="cmpa"></div>' + strip('a', A) + '</div><div class="cc"><div class="cap">' + cap(B) + '</div><div class="big" id="cmpb"></div>' + strip('b', B) + '</div></div></div>';
  }
  function cmpLoad() {
    const d = idxNow(UI.pid); const c = d && caseList(d).find((x) => x.id === UI.caseId); if (!c) return;
    [['a', 'cmpa'], ['b', 'cmpb']].forEach(([s, el]) => { const p = c.ph.find((x) => x.id === UI.cmp[s]); if (!p || !p.view) return; viewUrl(p).then((u) => { const E = R.getElementById(el); if (E && u) E.innerHTML = '<img src="' + u + '" alt="">'; }); });
  }

  /* ---------------- 9. действия ---------------- */
  function pickFiles(cb) {
    const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = ACCEPT; i.style.display = 'none';
    i.onchange = () => { const f = [...(i.files || [])]; i.remove(); if (f.length) cb(f); };
    document.body.appendChild(i); i.click();
  }
  function metaVisit(section) {
    const v = UI.visitId ? visitOf(UI.visitId) : (UI.ctx.visits || []).find((x) => x.isNew);
    const d = idxNow(UI.pid), cs = UI.caseId && live(d.cases).find((c) => c.id === UI.caseId);
    return { visitId: UI.visitId, visitNew: !UI.visitId, vs: (v && v.sum) || '', date: v && v.date ? ymd(v.date) : ymd(new Date()), section, teeth: cs ? cs.teeth : (UI.caseDraft ? UI.caseDraft.teeth : []),
      caseId: UI.caseId, caseDraft: UI.caseId ? null : UI.caseDraft, doc: UI.ctx.doc || '', kinds: kindsOf(v && v.svc), type: UI.kind };
  }
  function addToVisit(section, files) {
    if (!UI.caseId && !UI.caseDraft) { mini('Выберите случай'); return; }
    if (UI.caseDraft && !UI.caseDraft.title.trim()) { mini('Укажите название случая'); return; }
    enqueue(UI.pid, files, metaVisit(section));
  }
  function addOutside(files, section) {
    const A = UI.add; if (!A) return;
    if (!A.caseId && !A.title.trim()) { mini('Укажите название случая'); return; }
    const v = NAS ? [] : (UI.ctx.visits || []).filter((x) => x.id != null && x.date && ymd(x.date) === A.date);
    let draft = null;
    if (!A.caseId) { draft = A.draft || (A.draft = { title: A.title.trim(), teeth: sortT(A.teeth) }); draft.title = A.title.trim(); draft.teeth = sortT(A.teeth); }
    enqueue(UI.pid, files, { visitId: v.length === 1 ? String(v[0].id) : null, vs: v.length === 1 ? v[0].sum || '' : '', date: A.date, section: section || 'before', teeth: sortT(A.teeth), caseId: A.caseId || null, caseDraft: draft, doc: UI.ctx.doc || '', type: UI.kind });
  }
  async function pasteRadiograph(section, button) {
    const outside = UI.mode === 'add';
    const selected = outside ? UI.add : UI.caseDraft;
    const caseId = outside ? selected?.caseId : UI.caseId;
    if (!caseId && !selected) { mini('Выберите случай'); return; }
    if (!caseId && !selected.title.trim()) { mini('Укажите название случая'); return; }
    if (!navigator.clipboard?.read) { mini('Браузер не поддерживает чтение буфера. Используйте «Добавить».'); return; }
    const context = () => {
      const draft = outside ? UI.add : UI.caseDraft;
      return JSON.stringify([UI.open, UI.pid, UI.mode, UI.kind, UI.visitId, UI.caseId, UI.ctx?.doc,
        draft?.caseId, draft?.date, draft?.title, draft?.teeth]);
    };
    const target = context();
    const formats = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
    const files = [];
    button.disabled = true;
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = Object.keys(formats).find((format) => item.types.includes(format));
        if (!type) continue;
        const blob = await item.getType(type);
        if (blob.size) files.push(new File([blob], 'Rg-' + uid() + '.' + formats[type], { type }));
      }
    } catch (e) {
      mini(e?.name === 'NotAllowedError' ? 'Разрешите браузеру чтение буфера обмена и повторите' : 'Не удалось прочитать буфер обмена');
      return;
    } finally { button.disabled = false; }
    const current = ctxNow();
    if (context() !== target || String(current?.pid) !== UI.pid || current?.doc !== UI.ctx?.doc) {
      if (UI.open) mini('Альбом изменился. Повторите вставку в нужном разделе.');
      return;
    }
    if (!files.length) { mini('В буфере обмена нет снимка. Скопируйте изображение из программы.'); return; }
    if (outside) addOutside(files, section);
    else addToVisit(section, files);
  }
  async function saveSoft(msg) {
    try { const state = await saveIdx(UI.pid); if (state === 'queued') mini(waiting); else if (msg) mini(msg); } catch (e) { mini('Не сохранилось: ' + ((e && e.message) || e)); }
    if (API && API.onCounts) API.onCounts();
  }
  async function delPhoto(id) {
    const d = idxNow(UI.pid); const p = d && live(d.photos).find((x) => x.id === id); if (!p) return;
    if (!confirm('Удалить фото «' + p.name + '»?\n' + (NAS ? 'Файл переместится в корзину (_trash).' : 'Файл переместится в корзину на диске роутера (папка _trash).'))) return;
    try {
      if (!NAS) {
        await mkdirs('_trash/');
        const t = '_trash/' + pdir(UI.pid).slice(0, -1) + '_' + p.id;
        await must(call('move', { path: origPath(p), to: t + '_orig.' + p.ext }));
        if (p.view) { await call('move', { path: viewPath(p), to: t + '_view.jpg' }); await call('move', { path: thumbPath(p), to: t + '_thumb.jpg' }); }
      }
      touch(p, { del: true }); UI.menu = null; if (UI.lb === id) UI.lb = null;
      render(); await saveSoft('Фото удалено');
    } catch (e) { mini('Не удалось удалить: ' + ((e && e.message) || e)); }
    render();
  }
  // ZIP без сжатия (RAW и JPEG и так сжаты): локальные заголовки + центральный каталог, имена UTF-8
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u) { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zipBlob(files) {   // [{name, data: Uint8Array}]
    const parts = [], cen = [], enc = new TextEncoder(); let off = 0;
    const now = new Date(), dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff, dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
    files.forEach((f) => {
      const nm = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true);
      h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, nm, f.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true);
      c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cen.push(c.buffer, nm);
      off += 30 + nm.length + n;
    });
    const csz = cen.reduce((a, x) => a + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csz, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...cen, e.buffer], { type: 'application/zip' });
  }
  const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'фото';
  function saveBlob(blob, name) {
    const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
  // все оригиналы списка — одним ZIP: «ДД.ММ.ГГГГ До лечения IMG_0001.CR3»
  async function downloadZip(list, title) {
    if (!list.length || UI.zipping) return;
    UI.zipping = true;
    const so = { before: 1, process: 2, after: 3 }, files = [], used = new Set();
    const L = list.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || so[a.section] - so[b.section] || (a.added || 0) - (b.added || 0));
    try {
      for (let i = 0; i < L.length; i++) {
        const p = L[i]; mini('Скачиваю оригиналы: ' + (i + 1) + ' из ' + L.length + '…');
        const b = await getBin(origPath(p)); if (!b) continue;
        let n = dmy(p.date) + ' ' + so[p.section] + ' ' + SECT_L[p.section] + (isRg(p) ? ' Rg' : '') + ' ' + safeName(p.name || p.id + '.' + p.ext), k = 2;
        while (used.has(n)) n = n.replace(/(\.[^.]+)?$/, ' (' + k++ + ')$1');
        used.add(n); files.push({ name: n, data: new Uint8Array(b) });
      }
      if (!files.length) { mini('Файлы не найдены на диске'); return; }
      saveBlob(zipBlob(files), safeName(title) + '.zip');
      mini('Готово: ' + files.length + ' фото в архиве');
    } catch (e) { mini('Не скачалось: ' + ((e && e.message) || e)); }
    finally { UI.zipping = false; }
  }
  async function download(id) {
    const d = viewerIndex(); const p = d && live(d.photos).find((x) => x.id === id); if (!p) return;
    mini('Скачиваю оригинал…');
    try {
      const b = await getBin(origPath(p)); if (!b) { mini('Файл не найден на диске'); return; }
      saveBlob(new Blob([b]), p.name || (p.id + '.' + p.ext)); mini('Оригинал скачан');
    } catch (e) { mini('Не скачалось: ' + ((e && e.message) || e)); }
  }
  function curCase() { const d = idxNow(UI.pid); return d && UI.caseId ? live(d.cases).find((c) => c.id === UI.caseId) : null; }
  function bind(W) {
    if (READ_ONLY) {
      const blocked = new Set('newcase editT pick pasteRg mvto del cedit addout addcase acase delcase clrcache qretry closed settings'.split(' '));
      W.querySelectorAll('[data-a],input,[data-ct]').forEach(el => {
        if (el.matches('input,[data-ct]') || blocked.has(el.dataset.a)) el.disabled = true;
      });
      W.querySelector('.md')?.addEventListener('drop', e => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
    }
    const on = (sel, ev, fn) => W.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    W.querySelector('#sh').addEventListener('click', (e) => { if (e.target.id === 'sh') close(); else if (UI.menu && !e.target.closest('.mv') && !e.target.closest('[data-a="menu"]')) { UI.menu = null; render(); } });
    on('[data-a]', 'click', async (e) => {
      const el = e.currentTarget, a = el.dataset.a, id = el.dataset.id;
      if (a === 'closed') return;   // чекбокс — ниже, по change
      e.stopPropagation();
      const d = idxNow(UI.pid);
      if(UI.mode==='recent'){
        const r=UI.recent, album=el.closest('details.recent');
        if(album) r.pid=album.dataset.pid;
        if(a==='kind' || a==='nofilter' || a==='showfilter'){
          if(a==='kind') r.kind=el.dataset.k;
          if(a==='nofilter') r.filter=[];
          if(a==='showfilter') r.showF=!r.showF;
          else r.initialized=false;
          render(); return;
        }
      }
      switch (a) {
        case 'trecent': return openRecent();
        case 'close': close(); return;
        case 'settings': call('settings', {}, 2000); return;
        case 'recheck': BR.seen = false; await hello(); reloadOpen(); return;
        case 'retry': reloadOpen(); return;
        case 'tvisit': return personal('visit');
        case 'talbum': return personal('album');
        case 'case': UI.userCase = true; UI.caseId = id; UI.caseDraft = null; UI.pick = false; UI.suggested = false; render(); return;
        case 'newcase': { const v = UI.visitId ? visitOf(UI.visitId) : (UI.ctx.visits || []).find((x) => x.isNew); UI.userCase = true; UI.caseId = null; UI.suggested = false; UI.caseDraft = draftFor(v); render(); return; }
        case 'pickcase': UI.pick = !UI.pick; render(); return;
        case 'editT': UI.editT = !UI.editT; render(); return;
        case 'pick': { const s0 = el.dataset.s; if (UI.mode === 'add' && !UI.add.caseId && !UI.add.title.trim()) { mini('Укажите название случая'); return; } pickFiles((f) => (UI.mode === 'add' ? addOutside(f, s0) : addToVisit(s0, f))); return; }
        case 'pasteRg': await pasteRadiograph(el.dataset.s, el); return;
        case 'menu': UI.menu = UI.menu === id ? null : id; render(); return;
        case 'mvto': { const p = d && live(d.photos).find((x) => x.id === id); if (p) { touch(p, { section: el.dataset.s }); UI.menu = null; render(); saveSoft('Перенесено: ' + SECT_L[el.dataset.s]); } return; }
        case 'del': UI.menu = null; delPhoto(id); return;
        case 'dl': UI.menu = null; download(id); return;
        case 'zipcase': { const c = caseList(d).find((x) => x.id === UI.caseId); if (c) downloadZip(c.ph, c.title); return; }
        case 'zipvisit': { const c = curCase(); const v = UI.visitId ? visitOf(UI.visitId) : null; const L = live(d.photos).filter((p) => c && p.caseId === c.id && String(p.visitId) === String(UI.visitId)); downloadZip(L, (c ? c.title : 'Фото') + ' — визит ' + dmy(v && v.date ? ymd(v.date) : (L[0] && L[0].date))); return; }
        case 'cedit': UI.cedit = id; render(); { const i = W.querySelector('[data-cmi="' + id + '"]'); if (i) { i.focus(); i.select(); } } return;
        case 'lb': UI.lb = id; UI.menu = null; render(); return;
        case 'lbclose': UI.lb = null; render(); return;
        case 'lbprev': lbStep(-1); return;
        case 'lbnext': lbStep(1); return;
        case 'opencase': UI.mode = 'case'; UI.caseId = id; UI.editT = false; render(); return;
        case 'cmp': { const c = caseList(d).find((x) => x.id === UI.caseId); if (!c) return; const V = c.ph.filter((p) => p.view); const a0 = V.find((p) => p.section === 'before') || V[0], b0 = [...V].reverse().find((p) => p.section === 'after') || V[V.length - 1]; UI.cmp = { a: a0 && a0.id, b: b0 && b0.id }; render(); return; }
        case 'cmpset': UI.cmp[el.dataset.side] = id; render(); return;
        case 'cmpclose': UI.cmp = null; render(); return;
        case 'addout': UI.mode = 'add'; UI.add = { caseId: null, title: '', teeth: [], date: ymd(new Date()) }; render(); return;
        case 'addcase': { const c = curCase(); UI.mode = 'add'; UI.add = { caseId: c ? c.id : null, title: '', teeth: c ? c.teeth.slice() : [], date: ymd(new Date()) }; render(); return; }
        case 'acase': { const c = d && live(d.cases).find((x) => x.id === id); UI.add.caseId = c ? c.id : null; if (c) UI.add.teeth = c.teeth.slice(); render(); return; }
        case 'delcase': { const c = curCase(); if (c && confirm('Удалить пустой случай «' + c.title + '»?')) { touch(c, { del: true }); UI.mode = 'album'; render(); saveSoft('Случай удалён'); } return; }
        case 'showfilter': UI.showF = !UI.showF; render(); return;
        case 'nofilter': UI.filter = []; render(); return;
        case 'kind': UI.kind = el.dataset.k === 'xray' ? 'xray' : 'photo'; UI.menu = null; render(); return;
        case 'clrcache': if (confirm('Удалить с этого компьютера скачанные копии фото?\nНа диске клиники ничего не удалится; при следующем открытии фото скачаются заново.')) { await clearCache(); mini('Копии фото на этом ПК удалены'); render(); } return;
        case 'qclear': Q.list = Q.list.filter((x) => x.st === 'wait' || x.st === 'proc' || x.st === 'up'); render(); return;
        case 'qretry': Q.list.forEach((x) => { if (x.st === 'err' && x.fileKeep) { x.file = x.fileKeep; x.st = 'wait'; } }); runQ(); render(); return;
        default:
      }
    });
    on('[data-a="closed"]', 'change', (e) => { const c = curCase(); if (c) { touch(c, { closed: e.currentTarget.checked }); render(); saveSoft(c.closed ? 'Случай отмечен завершённым' : 'Случай снова открыт'); } });
    // зубы случая / фильтр / «вне визита»
    on('[data-ct]', 'click', (e) => { const t = e.currentTarget.getAttribute('data-ct'); const c = curCase(), T = c || UI.caseDraft; if (!T) return; const S = new Set(T.teeth); S.has(t) ? S.delete(t) : S.add(t); if (c) { touch(c, { teeth: sortT([...S]) }); saveSoft(); } else T.teeth = sortT([...S]); render(); });
    on('[data-ft]', 'click', e=>{
      const target=UI.mode==='recent'?UI.recent:UI, t=e.currentTarget.dataset.ft, selected=new Set(target.filter);
      selected.has(t)?selected.delete(t):selected.add(t);
      target.filter=sortT([...selected]); target.initialized=false; render();
    });
    on('[data-at]', 'click', (e) => { const t = e.currentTarget.getAttribute('data-at'); const S = new Set(UI.add.teeth); S.has(t) ? S.delete(t) : S.add(t); UI.add.teeth = sortT([...S]); render(); });
    // поля
    on('[data-in="title"]', 'change', (e) => { const v = e.currentTarget.value.trim(); const c = curCase(); if (c) { if (v && v !== c.title) { touch(c, { title: v, auto: false }); saveSoft('Название сохранено'); } } else if (UI.caseDraft) UI.caseDraft.title = v; });
    on('[data-in="atitle"]', 'input', (e) => { UI.add.title = e.currentTarget.value; const w = W.querySelector('.hint.warn'); if (w) w.style.display = UI.add.title.trim() ? 'none' : ''; });
    on('[data-in="adate"]', 'change', (e) => { if (e.currentTarget.value) { UI.add.date = e.currentTarget.value; render(); } });
    const saveCm = (el, id) => { const d = idxNow(UI.pid), p = d && live(d.photos).find((x) => x.id === id); if (!p) return; const v = el.value.trim(); if (v !== (p.comment || '')) { touch(p, { comment: v }); saveSoft('Комментарий сохранён'); } };
    on('[data-cmi]', 'keydown', (e) => { if (e.key === 'Enter') { saveCm(e.currentTarget, e.currentTarget.dataset.cmi); UI.cedit = null; render(); } });
    on('[data-cmi]', 'blur', (e) => { if (UI.cedit !== e.currentTarget.dataset.cmi) return; saveCm(e.currentTarget, e.currentTarget.dataset.cmi); UI.cedit = null; setTimeout(render, 0); });
    on('[data-lbc]', 'change', (e) => saveCm(e.currentTarget, e.currentTarget.dataset.lbc));
    // перетаскивание: в раздел визита или в окно «вне визита»
    on('[data-drop]', 'dragover', (e) => { e.preventDefault(); e.currentTarget.classList.add('dz'); });
    on('[data-drop]', 'dragleave', (e) => e.currentTarget.classList.remove('dz'));
    on('[data-drop]', 'drop', (e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove('dz'); const f = [...(e.dataTransfer.files || [])]; if (!f.length) return; const s0 = e.currentTarget.dataset.drop; if (UI.mode === 'add') addOutside(f, s0); else addToVisit(s0, f); });
    const md = W.querySelector('.md');
    if (md) {
      md.addEventListener('dragover', (e) => e.preventDefault());
      md.addEventListener('drop', (e) => { e.preventDefault(); const f = [...(e.dataTransfer.files || [])]; if (!f.length) return; if (UI.mode === 'add' || UI.mode === 'visit') mini('Перетащите фото в нужный раздел: до / процесс / после'); else mini('Чтобы добавить фото — «＋ Фото вне визита» или «＋ Добавить фото» в случае'); });
    }
  }
  const frameNames = new Intl.Collator(undefined, { numeric: true });
  function captureOrder(a, b) {
    const time = p => Date.parse(p.shot) || Number(p.added) || 0;
    return time(a) - time(b) || frameNames.compare(a.name || '', b.name || '') || (a.added || 0) - (b.added || 0);
  }
  async function historyPhotos(host, pid, vid) {
    if (!ready() || !pid || !vid) return;
    if (NAS) host.replaceChildren();
    let index;
    try { index = await loadIdx(pid, false); }
    catch { if (host.isConnected) host.textContent = 'Не удалось загрузить список снимков.'; return; }
    if (!host.isConnected) return;
    vid = String(vid); pid = String(pid);
    const photos = live(index.photos).filter(p => p.visitId != null && String(p.visitId) === vid);
    const groups = [...SECT, ['', 'Снимки']];
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const img = entry.target;
        observer.unobserve(img);
        thumbUrl(img.dataset.path).then(url => {
          if (url && img.isConnected) img.src = url;
        });
      }
    }, { root: host.closest('.body'), rootMargin: '100px' });
    for (const [section, label] of groups) {
      const items = photos.filter(p => (Object.hasOwn(SECT_L, p.section) ? p.section : '') === section);
      if (!items.length) continue;
      items.sort(captureOrder);
      const heading = document.createElement('div');
      heading.className = 'hl';
      heading.textContent = label;
      const grid = document.createElement('div');
      grid.className = 'hphotos';
      if (section || items.length < photos.length) host.append(heading);
      host.append(grid);
      for (const photo of items) {
        const button = document.createElement('button');
        const kind = isRg(photo) ? 'Рентген' : 'Фото';
        button.type = 'button';
        button.title = [kind, photo.name, photo.comment].filter(Boolean).join(' · ');
        if (photo.view) {
          const img = document.createElement('img');
          img.alt = button.title;
          img.dataset.path = pdir(pid) + 'thumb/' + photo.id + '.jpg';
          button.append(img);
          observer.observe(img);
        } else button.textContent = photo.ext || 'Файл';
        if (isRg(photo)) {
          const badge = document.createElement('span');
          badge.textContent = kind;
          button.append(badge);
        }
        button.onclick = async () => {
          const ctx = ctxNow();
          if (!ctx || String(ctx.pid) !== pid) return;
          await openCommon('visit', vid);
          if (!UI.open || UI.pid !== pid || UI.visitId !== vid) return;
          UI.kind = isRg(photo) ? 'xray' : 'photo';
          UI.caseId = photo.caseId;
          UI.lb = photo.id;
          render();
        };
        grid.append(button);
      }
    }
  }
  globalThis.SQNSMZ_PHOTOS = {
    init(api) { API = api; if (!BR.seen) hello(); },
    openVisit, openAlbum, count, prefetch, historyPhotos,
    status: () => ({ seen: BR.seen, configured: BR.configured, v: BR.v }),
    isOpen: () => UI.open,
    _test: { readme, identFor, zipBlob, kindsOf, titleOf, clearMem: () => { TH.clear(); VW.clear(); IDX.clear(); }, sniff, exifOf, jpegsIn, prepare, mergeIdx, IDX, Q, UI, enqueue, caseList },
  };
})();
