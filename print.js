/* SQNS · Помощник медзаписи — ПЕЧАТЬ ДОКУМЕНТОВ (план лечения, акт выполненных работ).
 * Документ собирается из данных SQNS в момент печати: состав, цены, скидки, «оказано» — из плана SQNS, без пересчёта сумм.
 * Названия этапов — из этапов SQNS, «примерно через» — из рецепта плана (комментарий плана, см. plan.js).
 * Реквизиты, логотип, подписанты и тексты — в «Настройках печати». Одобренные ПК используют
 * общие настройки сервера. Для автономной работы используются настройки браузера.
 * Акт — по услугам открытого визита (VisitFormController: visitItems, итоги со скидкой визита).
 * Печать — через скрытый iframe и окно печати браузера (там же «Сохранить как PDF»). Вёрстка — под ч/б лазерный принтер.
 */
(function () {
  'use strict';
  const LSK = 'sqnsmz.print';
  const LOGOS = [['logo', 'Чёрно-белый логотип'], ['logoColor', 'Цветной логотип']];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const badge = (lvl, t) => '<span class="badge ' + lvl + '"><span class="dot"></span>' + esc(t) + '</span>';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const r2 = (n) => Math.round((+n || 0) * 100) / 100;
  const num = (n, kop) => { n = r2(n); return n.toLocaleString('ru-RU', { minimumFractionDigits: kop || n % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
  const rub = (n) => num(n, true) + ' ₽';
  const fmtT = (t) => { const f = (globalThis.SQNSMZ_CONFIG || {}).fmtTooth; return f ? f(String(t)) : String(t); };
  const PLANV = () => globalThis.SQNSMZ_PLANVIEW || null;
  const DOCS = () => globalThis.SQNSMZ_DOCTORS || null;

  /* ---------------- настройки ---------------- */
  const DEF_TEXTS = {
    planConsent: 'С планом лечения и ориентировочной стоимостью ознакомлен(а), согласен(на)',
    actNote: 'Вышеперечисленные услуги оказаны полностью и в срок. Заказчик претензий по объёму, качеству и срокам оказания услуг не имеет.',
    actPatient: 'Услуги принял(а). Заказчик (пациент)',
    planNote: 'План лечения является ориентировочным. Объём и стоимость лечения могут измениться по клиническим показаниям, о чём пациент информируется заранее. Сроки между этапами указаны примерно и зависят от заживления и индивидуальных особенностей.',
  };
  const DOCS_LIST = [['plan', 'План лечения'], ['act', 'Акт'], ['formula', 'Зубная формула']];
  const blankSet = () => ({ v: 1, org: { name: '', inn: '', addr: '', phone: '', lic: '', extra: '' }, logo: '', logoColor: '', sign: { plan: 'fixed', act: 'fixed', formula: 'doctor' }, fixed: { pos: 'Директор', fio: '' }, texts: {} });
  function normalize(s) {
    const b = blankSet();
    if (!s || typeof s !== 'object') return b;
    for (const [key] of LOGOS) if (typeof s[key] === 'string') b[key] = s[key];
    return { ...b, org: Object.assign(b.org, s.org || {}), sign: Object.assign(b.sign, s.sign || {}), fixed: Object.assign(b.fixed, s.fixed || {}), texts: Object.assign({}, s.texts || {}) };
  }
  function localSet() {
    try { return normalize(JSON.parse(localStorage.getItem(LSK) || 'null')); }
    catch { return blankSet(); }
  }
  function serverAddress() {
    try {
      const config = JSON.parse(localStorage.getItem('sqnsmz.serverAddresses'));
      return config?.instance && (config.local || config.external) ? JSON.stringify(config) : '';
    } catch { return ''; }
  }
  let shared = null, reading = null, shownNotice = '';
  const sharedHere = () => shared?.address === serverAddress() ? shared : null;
  function getSet() {
    const current = sharedHere();
    return current?.data ? normalize(current.data) : localSet();
  }
  function putSet(s) { try { localStorage.setItem(LSK, JSON.stringify(s)); return true; } catch { return false; } }

  function bridge(op, fields, timeout = 25000) {
    const id = crypto.randomUUID();
    return new Promise(resolve => {
      const finish = result => {
        clearTimeout(timer);
        window.removeEventListener('message', receive);
        resolve(result);
      };
      const receive = event => {
        const reply = event.data;
        if (event.origin === location.origin && reply?.sqnsgc === 'a' && reply.id === id) finish(reply);
      };
      const timer = setTimeout(() => finish({ok:false,code:'timeout',error:'Мост печати не ответил.'}), timeout);
      window.addEventListener('message', receive);
      window.postMessage({sqnsgc:'q',id,op,...fields}, location.origin);
    });
  }
  function accept(address, reply) {
    if (serverAddress() !== address) return;
    if (reply.ok || (reply.code === 'conflict' && reply.rev)) shared = {...reply,address};
    else if (['local','no_access','upgrade','bad_op'].includes(reply.code)) shared = null;
  }
  function refresh() {
    const address = serverAddress();
    if (!address) return Promise.resolve();
    if (reading?.address === address) return reading.promise;
    const promise = (async () => {
      const peek = await bridge('peekPrint', {}, 500);
      if (reading?.promise !== promise) return;
      accept(address, peek);
      if (!peek.ok && peek.code !== 'empty') return peek;
      const seed = localSet();
      const reply = await bridge('getPrint', {seed:JSON.stringify(seed) !== JSON.stringify(blankSet()) ? seed : null});
      if (reading?.promise !== promise) return;
      accept(address, reply);
      return reply;
    })().finally(() => { if (reading?.promise === promise) reading = null; });
    reading = {address,promise};
    return promise;
  }
  function refreshVisible() {
    if (document.visibilityState === 'visible') void refresh();
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('message', event => {
      if (event.origin !== location.origin || event.data?.sqnsgc !== 'ready') return;
      if (event.data.mode === 'server') refreshVisible();
      else { shared = null; reading = null; }
    });
    document.addEventListener('visibilitychange', refreshVisible);
    setInterval(refreshVisible, 60000);
    refreshVisible();
  }
  const text = (s, k) => (s.texts[k] != null && String(s.texts[k]).trim() !== '' ? s.texts[k] : DEF_TEXTS[k]);

  // логотип: уменьшаем при загрузке (оригинал на тысячи пикселей тяжело хранить в браузере)
  function shrinkLogo(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onerror = () => rej(new Error('Не удалось прочитать файл'));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => rej(new Error('Это не картинка (нужен PNG, JPG или SVG)'));
        img.onload = () => {
          const width = img.naturalWidth || 360, height = img.naturalHeight || 360;
          const scale = Math.min(1, 1080 / width, 360 / height);
          const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          try { res(c.toDataURL('image/png')); } catch (e) { rej(e); }
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  /* ---------------- кто подписывает ---------------- */
  function signer(s, doc) {
    const m = s.sign[doc] || 'fixed';
    if (m === 'none') return null;
    if (m === 'doctor') {
      const cur = DOCS() ? DOCS().current() : null, d = cur && cur.mode === 'doc' ? cur.doc : null;
      return { pos: (d && d.pos) || 'Врач-стоматолог', fio: d ? d.short || d.fio || '' : '' };
    }
    return { pos: s.fixed.pos || '', fio: s.fixed.fio || '' };
  }

  /* ---------------- данные плана из SQNS ---------------- */
  const stripCode = (n) => String(n || '').replace(/^\s*[A-ZА-Я]\d{2}(?:\.[0-9A-ZА-Я]+)*\s+/i, '').trim();
  function dmy(v) {
    if (!v) return '';
    const s = String(v), m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[3] + '.' + m[2] + '.' + m[1];
    return /^\d{2}\.\d{2}\.\d{4}/.test(s) ? s.slice(0, 10) : '';
  }
  function patientOf() {
    try {
      const t = PLANV().sq.tabScope(), c = t && t.getClientInfo && t.getClientInfo();
      if (!c) return {};
      const by = c.birthDay && c.birthMonth && c.birthYear ? String(c.birthDay).padStart(2, '0') + '.' + String(c.birthMonth).padStart(2, '0') + '.' + c.birthYear : '';
      return { fio: c.fullName || c.name || '', ini: c.initialsName || '', birth: dmy(c.birthDate) || by, card: c.medicalRecord || '' };
    } catch (e) { return {}; }
  }
  function planData(f, short) {
    const P = PLANV().sq, items = (f.treatmentPlanItems || []).filter((it) => it && (it.name || it.service));
    const st = P.sqStages(f), R = P.splitComment(f.comment).recipe, rs = R && Array.isArray(R.stages) ? R.stages : [];
    const row = (it) => {
      const qty = +it.qty || 0, price = +it.price || 0, full = r2(qty * price);
      const sum = it.sum != null && it.sum !== '' ? r2(it.sum) : full;
      return { serviceID: it.serviceID || (it.service && it.service.id), name: stripCode((it.service && it.service.printName) || it.name), teeth: (it.teeth || []).map(String).sort(), qty, price, full, sum, disc: r2(it.discount), prov: Math.min(+it.providedQty || 0, qty) };
    };
    let groups;
    if (!st.length) groups = [{ name: '', after: '', rows: items.map(row) }];
    else {
      groups = st.map((x, k) => ({ name: x.name || 'Этап ' + (k + 1), after: k > 0 && rs[k] ? rs[k].after || '' : '', rows: items.filter((it) => it.stageID === x.id).map(row) }));
      const loose = items.filter((it) => it.stageID == null || !st.some((x) => x.id === it.stageID));
      if (loose.length) groups.push({ name: 'Без этапа', after: '', loose: true, rows: loose.map(row) });
      if (!short) groups = groups.filter((g) => g.rows.length);
    }
    const all = groups.reduce((a, g) => a.concat(g.rows), []);
    const discs = [...new Set(all.map((x) => x.disc))], uniform = discs.length <= 1;
    const full = r2(all.reduce((a, x) => a + x.full, 0)), sum = r2(all.reduce((a, x) => a + x.sum, 0));
    const done = r2(all.reduce((a, x) => a + (x.qty ? x.sum * x.prov / x.qty : 0), 0));
    return { title: f.title || '', date: f.dateFormatted || dmy(f.date) || dmy(f.created_at) || new Date().toLocaleDateString('ru-RU'), staged: st.length > 0, groups, uniform, pct: uniform ? discs[0] || 0 : null, full, sum, done, teeth: all.some((x) => x.teeth.length) };
  }

  /* ---------------- вёрстка ---------------- */
  // Цвет: тёмный бирюзовый акцент (на ч/б принтере — тёмно-серый) и светлые заливки (светло-серые);
  // смысл не держится на цвете — те же линии, жирность и подписи, что и в ч/б вёрстке.
  const ACC = '#0f5e6e', TINT = '#e3f0f2', TINT2 = '#f3f7f8';
  const PCSS = `
  *{box-sizing:border-box}
  html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{margin:0;font:9.5pt/1.35 "Segoe UI",Arial,sans-serif;color:#000}
  .hd{display:flex;align-items:center;gap:12px;padding-bottom:7px;border-bottom:2px solid ${ACC}}
  .hd img{height:22mm;width:auto;max-width:45mm;object-fit:contain;flex:none}
  .org{font-size:7.8pt;color:#222;line-height:1.4} .org b{display:block;font-size:10.5pt;color:#000;margin-bottom:2px}
  .ttl{display:flex;align-items:baseline;justify-content:space-between;margin:11px 0 2px}
  .ttl h1{margin:0;font-size:15pt;font-weight:700;letter-spacing:.3px;color:${ACC}} .ttl .dt{font-size:9pt;white-space:nowrap}
  .sub{color:#333;font-size:8.5pt;margin-bottom:7px}
  .pt{display:flex;gap:24px;border:1px solid ${ACC};border-left:4px solid ${ACC};background:${TINT2};padding:5px 10px;margin:4px 0 8px;font-size:9.5pt}
  .pt span{color:#444;font-size:7pt;display:block;text-transform:uppercase;letter-spacing:.4px}
  .st{margin-top:10px}
  .sh{display:flex;align-items:baseline;gap:8px;padding:4px 6px;background:${TINT};border-left:4px solid ${ACC};border-bottom:1.5px solid ${ACC};break-after:avoid}
  .num,.sn{font-weight:700;font-size:10pt} .num{white-space:nowrap;color:${ACC}}
  .after{margin-left:auto;font-size:8.5pt;font-style:italic;white-space:nowrap}
  table{width:100%;border-collapse:collapse;font-size:9pt}
  .st table{table-layout:fixed}
  th{font-weight:400;color:#333;font-size:7pt;text-transform:uppercase;letter-spacing:.3px;text-align:left;padding:3px 5px 2px;border-bottom:.75px solid #000;background:${TINT2}}
  td{padding:3px 5px;border-bottom:.5px solid #bbb;vertical-align:top}
  tr{break-inside:avoid}
  .r{text-align:right;white-space:nowrap} .c{text-align:center;white-space:nowrap} .tt{white-space:nowrap}
  .done td{color:#555;font-style:italic}
  .done .nm::before{content:"✓ ";font-style:normal;font-weight:700;color:#000}
  .tag{font-size:7pt;font-style:normal;border:.75px solid #555;border-radius:2px;padding:0 3px;margin-left:4px;white-space:nowrap}
  .stt td{border:0;padding-top:3px;font-weight:700} .stt td.l{font-weight:400;font-size:8.5pt;text-align:right}
  .tot{margin-top:10px;display:flex;justify-content:flex-end;break-inside:avoid}
  .tot table{width:auto;min-width:75mm} .tot td{border:0;padding:2px 6px}
  .tot .big td{font-size:12pt;font-weight:700;border-top:2px solid ${ACC};padding-top:4px;color:${ACC}}
  .tot .mut td{font-size:8.5pt;color:#222}
  .tot .pay td{font-size:10.5pt;font-weight:700;border-top:.75px solid #000}
  .note{margin-top:10px;font-size:7.8pt;color:#222;line-height:1.45;break-inside:avoid;white-space:pre-line}
  .sig{display:grid;grid-template-columns:1fr 1fr;column-gap:28px;margin-top:16px;break-inside:avoid}
  .sig .cap{font-size:8.5pt;white-space:pre-line;align-self:end}
  .sig .line{display:flex;align-items:flex-end;gap:8px;height:11mm;font-size:8.5pt}
  .sig .line i{flex:1;border-bottom:.75px solid #000;height:0}
  .sig .who{flex:none;width:34mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sig .hint{font-size:7pt;color:#444;display:flex;justify-content:space-between;margin-top:2px}
  .sig .e{visibility:hidden}
  .words{text-align:right;font-size:8.5pt;margin-top:4px;break-inside:avoid}
  .info{display:flex;flex-wrap:wrap;gap:4px 24px;border:1px solid ${ACC};border-left:4px solid ${ACC};background:${TINT2};padding:5px 10px;margin:4px 0 8px;font-size:9.5pt}
  .info span{color:#444;font-size:7pt;display:block;text-transform:uppercase;letter-spacing:.4px}
  .ac td.n,.ac th.n{width:8mm;text-align:center}
  .fsec{margin:8px 0 6px;break-inside:avoid} .fsec h2{margin:0 0 4px;font-size:10.5pt;color:${ACC};border-left:4px solid ${ACC};padding-left:6px}
  .fsec .ds{font-size:8.5pt;margin:3px 0 0;line-height:1.4}
  .fpair{display:grid;grid-template-columns:1fr;gap:6px;width:132mm;margin:0 auto}
  .fone{width:165mm;margin:0 auto}
  .omap{display:block;width:100%;height:auto;border:.75px solid ${ACC};border-radius:2mm;background:#fff}
  .omap .otb{fill:none} .omap .otn{font-size:9.5px;fill:#000;font-weight:700} .omap .otl{font-size:10.5px;fill:#000;font-weight:800}
  .ftab table{width:auto;margin:6px auto 0;font-size:9pt} .ftab td{border:.75px solid #000!important;padding:1px 3px} .ftab p{font-size:8pt;margin:4px 0 0}
  .fleg{display:flex;flex-wrap:wrap;gap:3px 12px;font-size:7.5pt;margin-top:4px;justify-content:center} .fleg i{display:inline-block;width:9px;height:9px;border:1px solid #333;margin-right:3px;vertical-align:-1px;border-radius:2px}
  .dg{font-size:9pt;white-space:pre-line;margin-top:6px}
  `;
  // схема зубов для печати: те же цвета, что в панели; подписи и рамки — чёрные
  // keys — только эти обозначения (печать плана: то, что есть у пациента); без keys — полная легенда (печать формулы)
  function legHtml(keys) {
    const TD = globalThis.SQNSMZ_TEETH; if (!TD) return '';
    const C2 = TD.COL, it = (bg, bd, l, r) => '<span><i style="background:' + bg + ';border-color:' + bd + (r ? ';border-radius:50%' : '') + '"></i>' + l + '</span>';
    const ALL_IT = [['zr', it(C2.zr[0], C2.zr[1], 'цирконий')], ['em', it(C2.em[0], C2.em[1], 'керамика')], ['mk', it(C2.mk[0], '#475569', 'МК')], ['metal', it(C2.metal[0], C2.metal[1], 'металл')],
      ['plast', it(C2.plast[0], C2.plast[1], 'пластмасса')], ['stamp', it(C2.stamp[0], C2.stamp[1], 'штампованная')], ['ex', it(C2.ex[0], C2.ex[1], 'ИК (материал не указан)')],
      ['postMet', it(C2.postMet[0], C2.postMet[1], 'металлический штифт')], ['postFib', it(C2.postFib[0], C2.postFib[1], 'стекловолоконный штифт')], ['postGen', it(C2.postGen[0], C2.postGen[1], 'штифт')],
      ['impl', it(C2.impl[0], C2.impl[1], 'имплантат')], ['fill', it(C2.fill[0], C2.fill[1], 'пломба')], ['car', it(C2.car, C2.car, 'кариес', 1)],
      ['pulp', it(C2.pulp, '#7f1d1d', 'пульпит', 1)], ['perio', it('#fff', C2.perio, 'периодонтит', 1)], ['endo', it(C2.endo, C2.endo, 'эндо')], ['temp', it('#fff', '#475569', 'временная (пунктир)')], ['base', it(C2.base[0], C2.base[1], 'съёмный протез')]];
    const FULL = ['zr', 'em', 'mk', 'metal', 'plast', 'ex', 'fill', 'car', 'pulp', 'perio', 'endo', 'temp', 'base'];
    const use = keys ? ALL_IT.filter(([k]) => keys.includes(k)) : ALL_IT.filter(([k]) => FULL.includes(k));
    return use.length ? '<div class="fleg">' + use.map((x) => x[1]).join('') + '</div>' : '';
  }
  // план с формулой (для пациента): две схемы «До лечения» / «После лечения» без описаний; легенда — только то, что есть на схемах
  function planFormulaHtml(FF) {
    const M = globalThis.SQNSMZ_FORMULA; if (!FF || !M) return '';
    const one = (m, t) => '<div><h2>' + t + '</h2>' + M.staticSvg(m) + '</div>';
    const keys = M.legendKeysOf ? [...new Set(M.legendKeysOf(FF.now).concat(M.legendKeysOf(FF.after)))] : null;
    return '<div class="fsec"><div class="fpair">' + one(FF.now, 'До лечения') + one(FF.after, 'После лечения') + '</div>' + legHtml(keys) + '</div>';
  }
  const cssStr = (s) => '"' + String(s || '').replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ') + '"';
  function headerHtml(s) {
    const o = s.org, lines = [o.inn, o.addr, [o.phone, o.lic ? 'Лицензия ' + o.lic.replace(/^\s*лицензия\s*/i, '') : ''].filter(Boolean).join(' · '), o.extra].filter((x) => String(x || '').trim());
    if (!s.logo && !o.name && !lines.length) return '';
    return '<div class="hd">' + (s.logo ? '<img src="' + esc(s.logo) + '" alt="">' : '') + '<div class="org">' + (o.name ? '<b>' + esc(o.name) + '</b>' : '') + lines.map(esc).join('<br>') + '</div></div>';
  }
  // подписи: сетка 2 колонки × 3 строки (подпись над линией, линия, «подпись»): линии всегда на одном уровне,
  // что бы ни было написано над ними; место под ФИО — фиксированной ширины, линии одной длины
  function sigHtml(capLeft, whoLeft, sg, noLeft) {
    const mp = sg && sg.pos && /директор|руковод|главн/i.test(sg.pos) ? 'М. П.' : '';
    const cell = (c, x) => '<div class="' + c + (x ? '' : ' e') + '">';
    return '<div class="sig">' +
      cell('cap', !noLeft) + esc(capLeft) + '</div>' + cell('cap', sg) + esc(sg ? sg.pos : '') + '</div>' +
      cell('line', !noLeft) + '<i></i><span class="who">' + esc(whoLeft) + '</span></div>' + cell('line', sg) + '<i></i><span class="who">' + esc(sg ? sg.fio : '') + '</span></div>' +
      cell('hint', !noLeft) + '<span>подпись</span></div>' + cell('hint', sg) + '<span>подпись</span><span>' + mp + '</span></div></div>';
  }
  // сумма прописью: «Сорок пять тысяч восемьсот рублей 00 копеек»
  function words(n) {
    n = r2(n); let rub2 = Math.floor(n); const kop = Math.round((n - rub2) * 100);
    const U = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'], UF = ['', 'одна', 'две'];
    const T = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
    const D = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
    const H = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
    const pl = (x, a, b, c) => { const m = x % 10, h = x % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };
    const tri = (x, fem) => { const o = [H[Math.floor(x / 100)]], d = x % 100; if (d >= 10 && d < 20) o.push(T[d - 10]); else { o.push(D[Math.floor(d / 10)]); o.push(fem && d % 10 < 3 ? UF[d % 10] : U[d % 10]); } return o.filter(Boolean).join(' '); };
    const parts = []; const G = [[1e9, 'миллиард', 'миллиарда', 'миллиардов', 0], [1e6, 'миллион', 'миллиона', 'миллионов', 0], [1e3, 'тысяча', 'тысячи', 'тысяч', 1]];
    G.forEach(([v, a, b, c, f]) => { const x = Math.floor(rub2 / v); if (x) { parts.push(tri(x, f) + ' ' + pl(x, a, b, c)); rub2 %= v; } });
    if (rub2 || !parts.length) parts.push(rub2 ? tri(rub2, 0) : 'ноль');
    const R = Math.floor(n), t = parts.join(' ').replace(/\s+/g, ' ').trim();
    return t[0].toUpperCase() + t.slice(1) + ' ' + pl(R, 'рубль', 'рубля', 'рублей') + ' ' + String(kop).padStart(2, '0') + ' ' + pl(kop, 'копейка', 'копейки', 'копеек');
  }
  function combinedRows(groups) {
    const services = new Map();
    for (const group of groups) for (const row of group.rows) {
      const key = row.serviceID ? 'id:' + row.serviceID : 'name:' + row.name;
      if (!services.has(key)) services.set(key, { name: row.name, qty: 0, prov: 0, sum: 0, full: 0, prices: new Set(), discounts: new Set() });
      const entry = services.get(key);
      for (const field of ['qty', 'prov', 'sum', 'full']) entry[field] += row[field];
      entry.prices.add(row.price);
      entry.discounts.add(row.disc);
    }
    return Array.from(services.values(), entry => ({ ...entry,
      price: entry.prices.size === 1 ? [...entry.prices][0] : null,
      disc: entry.discounts.size === 1 ? [...entry.discounts][0] : null }));
  }
  function planHtml(D, pt, s, FF, short) {
    const nonU = !D.uniform, showT = !short && D.teeth;
    const cols = '<colgroup><col>' + (showT ? '<col style="width:21mm">' : '') + '<col style="width:13mm"><col style="width:17mm">' + (nonU ? '<col style="width:15mm">' : '') + '<col style="width:25mm"></colgroup>';
    const head = '<tr><th>Услуга</th>' + (showT ? '<th>Зубы</th>' : '') + '<th class="c">Кол-во</th><th class="r">Цена</th>' + (nonU ? '<th class="r">Скидка</th>' : '') + '<th class="r">Сумма</th></tr>';
    const span = 3 + (showT ? 1 : 0) + (nonU ? 1 : 0);
    const many = D.groups.length > 1 || D.staged;
    let k = 0, body = '';
    const renderRows = rows => rows.map((x) => {
        const dn = x.prov > 0, tag = dn ? '<span class="tag">' + (x.prov >= x.qty ? 'выполнено' : 'выполнено ' + num(x.prov) + ' из ' + num(x.qty)) + '</span>' : '';
        return '<tr' + (dn ? ' class="done"' : '') + '><td class="nm">' + esc(x.name) + ' ' + tag + '</td>' + (showT ? '<td class="tt">' + esc(x.teeth.map(fmtT).join(', ')) + '</td>' : '') +
          '<td class="c">' + num(x.qty) + '</td><td class="r">' + (x.price == null ? 'разная' : num(x.price)) + '</td>' + (nonU ? '<td class="r">' + (x.disc == null ? 'разная' : x.disc ? num(x.disc) + ' %' : '—') + '</td>' : '') +
          '<td class="r">' + num(nonU ? x.sum : x.full) + '</td></tr>';
      }).join('');
    D.groups.forEach((g) => {
      if (!g.loose) k++;
      const heading = '<div class="sh"><div class="num">' + (g.loose ? '' : 'Этап ' + k + '.') + '</div><div class="sn">' + esc(g.name) + '</div>' + (g.after ? '<div class="after">примерно через ' + esc(g.after) + '</div>' : '') + '</div>';
      if (short) {
        if (D.staged && !g.loose) body += '<div class="st">' + heading + '</div>';
        return;
      }
      const sub = r2(g.rows.reduce((a, x) => a + (nonU ? x.sum : x.full), 0));
      body += '<div class="st">' + (many ? heading : '') +
        '<table>' + cols + head + renderRows(g.rows) + (many ? '<tr class="stt"><td colspan="' + span + '" class="l">Итого по этапу</td><td class="r">' + num(sub) + '</td></tr>' : '') + '</table></div>';
    });
    if (short) body += '<div class="st"><div class="sh"><div class="sn">Услуги по плану</div></div><table>' +
      cols + head + renderRows(combinedRows(D.groups)) + '</table></div>';
    const disc = r2(D.full - D.sum);
    let tot = '';
    if (disc > 0.004) tot += '<tr class="mut"><td>Сумма по плану</td><td class="r">' + rub(D.full) + '</td></tr><tr class="mut"><td>Скидка' + (D.pct ? ' ' + num(D.pct) + ' %' : '') + '</td><td class="r">− ' + rub(disc) + '</td></tr>';
    tot += '<tr class="big"><td>' + (disc > 0.004 ? 'Итого к оплате' : 'Итого по плану') + '</td><td class="r">' + rub(D.sum) + '</td></tr>';
    if (D.done > 0) tot += '<tr class="mut"><td>из них выполнено</td><td class="r">' + rub(D.done) + '</td></tr>';
    const who = pt.ini || pt.fio || '';
    const foot = 'План лечения' + (who ? ' · ' + who : '') + ' · ' + D.date;
    const ptH = pt.fio || pt.birth || pt.card ? '<div class="pt">' + (pt.fio ? '<div><span>Пациент</span>' + esc(pt.fio) + '</div>' : '') + (pt.birth ? '<div><span>Дата рождения</span>' + esc(pt.birth) + '</div>' : '') + (pt.card ? '<div><span>Медкарта</span>№ ' + esc(pt.card) + '</div>' : '') + '</div>' : '';
    return '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>' + esc('План лечения' + (who ? ' — ' + who : '') + ' — ' + D.date) + '</title><style>' +
      '@page{size:A4;margin:12mm 12mm 14mm 12mm;@bottom-left{content:' + cssStr(foot) + ';font:7.5pt Arial,sans-serif;color:#444}@bottom-right{content:"стр. " counter(page) " из " counter(pages);font:7.5pt Arial,sans-serif;color:#444}}' +
      PCSS + '</style></head><body>' + headerHtml(s) +
      '<div class="ttl"><h1>План лечения</h1><div class="dt">от ' + esc(D.date) + '</div></div>' + (D.title ? '<div class="sub">' + esc(D.title) + '</div>' : '') + ptH +
      (FF ? planFormulaHtml(FF) : '') + body + '<div class="tot"><table>' + tot + '</table></div>' + (text(s, 'planNote') ? '<div class="note">' + esc(text(s, 'planNote')) + '</div>' : '') +
      sigHtml(text(s, 'planConsent'), who, signer(s, 'plan')) + '</body></html>';
  }

  /* ---------------- акт выполненных работ: данные открытого визита ---------------- */
  function visitScope() {
    const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
    const el = document.querySelector('[ng-controller="VisitFormController"]'); if (!el) return null;
    let sc = null; try { sc = window.angular.element(el).scope(); } catch (e) { sc = null; }
    while (sc && !(own(sc, 'form') && sc.form && Array.isArray(sc.form.visitItems))) sc = sc.$parent;
    return sc;
  }
  function visitDate(F) {
    const j = (F.journals || []).map((x) => x.startDate).find(Boolean);
    if (j) return j;
    const d = F.date || F.startDate;
    if (d instanceof Date) return d.toLocaleDateString('ru-RU');
    return dmy(d) || F.dateFormatted || new Date().toLocaleDateString('ru-RU');
  }
  function actData() {
    const sc = visitScope(); if (!sc) return null;
    const F = sc.form;
    const rows = (F.visitItems || []).filter((it) => it && (it.name || it.service || it.commodity)).map((it) => {
      const qty = +it.qty || 0, price = +it.sellPrice || 0, full = r2(qty * price);
      const sum = it.paySum != null && it.paySum !== '' ? r2(it.paySum) : full;
      return { name: stripCode(it.name || (it.service && it.service.name) || (it.commodity && it.commodity.name)), teeth: (it.teeth || []).map(String).sort(), qty, price, full, sum, disc: full ? r2(100 * (1 - sum / full)) : 0 };
    });
    const full = r2(rows.reduce((a, x) => a + x.full, 0)), sum = r2(rows.reduce((a, x) => a + x.sum, 0));
    // скидка SQNS в визите — процент без округления, копейки округления — на одну строку: «одинаковая» с допуском
    const p0 = full ? 100 * (1 - sum / full) : 0, uniform = rows.every((x) => Math.abs(x.disc - p0) < 0.1);
    // оплаты — функциями самого SQNS: paidTotal() = поступления + альтернативные оплаты + списания с депозита, dueTotal() = к оплате − оплачено
    let paid = 0, due = 0;
    try { paid = typeof F.paidTotal === 'function' ? r2(F.paidTotal()) : 0; due = typeof F.dueTotal === 'function' ? r2(F.dueTotal()) : r2(sum - paid); } catch (er) { paid = 0; due = 0; }
    const c = F.clientInfo || {}, e = F.employee || {};
    const by = c.birthDay && c.birthMonth && c.birthYear ? String(c.birthDay).padStart(2, '0') + '.' + String(c.birthMonth).padStart(2, '0') + '.' + c.birthYear : '';
    return { id: F.id || '', date: visitDate(F), rows, full, sum, paid, due, uniform, pct: uniform ? r2(p0) : null, teeth: rows.some((x) => x.teeth.length),
      doctor: e.initialsName || e.fullName || '', pt: { fio: c.fullName || c.name || '', ini: c.initialsName || '', birth: dmy(c.birthDate) || by, card: c.medicalRecord || '' } };
  }
  function actHtml(D, s) {
    const nonU = !D.uniform, showT = D.teeth, pt = D.pt;
    const cols = '<colgroup><col style="width:8mm"><col>' + (showT ? '<col style="width:21mm">' : '') + '<col style="width:13mm"><col style="width:17mm">' + (nonU ? '<col style="width:15mm">' : '') + '<col style="width:25mm"></colgroup>';
    const head = '<tr><th class="n">№</th><th>Услуга</th>' + (showT ? '<th>Зубы</th>' : '') + '<th class="c">Кол-во</th><th class="r">Цена</th>' + (nonU ? '<th class="r">Скидка</th>' : '') + '<th class="r">Сумма</th></tr>';
    const rows = D.rows.map((x, i) => '<tr><td class="n">' + (i + 1) + '</td><td>' + esc(x.name) + '</td>' + (showT ? '<td class="tt">' + esc(x.teeth.map(fmtT).join(', ')) + '</td>' : '') +
      '<td class="c">' + num(x.qty) + '</td><td class="r">' + num(x.price) + '</td>' + (nonU ? '<td class="r">' + (Math.abs(x.disc) >= 0.01 ? num(x.disc) + ' %' : '—') + '</td>' : '') + '<td class="r">' + num(nonU ? x.sum : x.full) + '</td></tr>').join('');
    const disc = r2(D.full - D.sum);
    let tot = '';
    if (disc > 0.004) tot += '<tr class="mut"><td>Сумма</td><td class="r">' + rub(D.full) + '</td></tr><tr class="mut"><td>Скидка' + (D.pct ? ' ' + num(D.pct) + ' %' : '') + '</td><td class="r">− ' + rub(disc) + '</td></tr>';
    tot += '<tr class="big"><td>Итого</td><td class="r">' + rub(D.sum) + '</td></tr>';
    // «Оплачено» — если оплата есть; «К доплате» — только при частичной оплате
    if (D.paid > 0.004) tot += '<tr class="mut"><td>Оплачено</td><td class="r">' + rub(D.paid) + '</td></tr>' + (D.due > 0.004 ? '<tr class="pay"><td>К доплате</td><td class="r">' + rub(D.due) + '</td></tr>' : '');
    const who = pt.ini || pt.fio || '', no = D.id ? ' № ' + D.id : '';
    const foot = 'Акт' + no + (who ? ' · ' + who : '') + ' · ' + D.date;
    const info = '<div class="info">' + (pt.fio ? '<div><span>Заказчик (пациент)</span>' + esc(pt.fio) + '</div>' : '') + (pt.birth ? '<div><span>Дата рождения</span>' + esc(pt.birth) + '</div>' : '') +
      (pt.card ? '<div><span>Медкарта</span>№ ' + esc(pt.card) + '</div>' : '') + (D.doctor ? '<div><span>Врач</span>' + esc(D.doctor) + '</div>' : '') + '</div>';
    return '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>' + esc('Акт' + no + (who ? ' — ' + who : '') + ' — ' + D.date) + '</title><style>' +
      '@page{size:A4;margin:12mm 12mm 14mm 12mm;@bottom-left{content:' + cssStr(foot) + ';font:7.5pt Arial,sans-serif;color:#444}@bottom-right{content:"стр. " counter(page) " из " counter(pages);font:7.5pt Arial,sans-serif;color:#444}}' +
      PCSS + '</style></head><body>' + headerHtml(s) +
      '<div class="ttl"><h1>Акт выполненных работ' + esc(no) + '</h1><div class="dt">от ' + esc(D.date) + '</div></div><div class="sub">об оказании медицинских (стоматологических) услуг</div>' + info +
      '<div class="st ac"><table>' + cols + head + rows + '</table></div>' +
      '<div class="tot"><table>' + tot + '</table></div>' +
      '<div class="words">Всего оказано услуг: ' + D.rows.length + ', на сумму ' + rub(D.sum) + ' (' + esc(words(D.sum)) + ')</div>' +
      (text(s, 'actNote') ? '<div class="note">' + esc(text(s, 'actNote')) + '</div>' : '') +
      sigHtml(text(s, 'actPatient'), who, signer(s, 'act')) + '</body></html>';
  }

  /* ---------------- печать ---------------- */
  async function printHtml(html) {
    const fr = document.createElement('iframe');
    fr.setAttribute('aria-hidden', 'true');
    fr.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    document.body.appendChild(fr);
    const d = fr.contentDocument; d.open(); d.write(html); d.close();
    for (let i = 0; i < 40 && [...d.images].some((im) => !im.complete); i++) await sleep(50);
    await sleep(120);
    try { fr.contentWindow.focus(); fr.contentWindow.print(); } finally { setTimeout(() => fr.remove(), 1500); }
  }
  // печать плана: план открывается в SQNS (если ещё не открыт), данные — из формы плана
  // withF — «Распечатать с формулой»: формула сейчас и после лечения (по рецепту плана) над этапами
  async function printPlan(p, API, mode, loading) {
    const P = PLANV(); if (!P || !P.sq) { API.toast('Модуль плана не загружен', 'bad'); return; }
    try {
      const f = await (loading || P.sq.loadSqnsPlan(p));
      const short = mode === 'short';
      const D = planData(f, short);
      if (!D.groups.some((g) => g.rows.length)) { API.toast('В плане нет услуг', 'warn'); return; }
      let FF = null;
      if (mode === true || mode === 'formula') {
        try { FF = P.sq.planFormulas ? P.sq.planFormulas(P.sq.splitComment(f.comment).recipe, API) : null; } catch (e) { console.warn('[Медзапись] формула плана', e); }
        if (!FF) API.toast('Зубная формула пациента не найдена — план печатается без неё', 'warn');
      }
      await printHtml(planHtml(D, patientOf(), getSet(), FF, short));
    } catch (e) { API.toast('Печать: ' + ((e && e.message) || e), 'bad'); }
  }
  /* ---------------- зубная формула (вкладка «Первичный приём») ---------------- */
  function patientAny() {
    const sc = visitScope(), c = sc && sc.form && sc.form.clientInfo;
    if (c && (c.fullName || c.name)) {
      const by = c.birthDay && c.birthMonth && c.birthYear ? String(c.birthDay).padStart(2, '0') + '.' + String(c.birthMonth).padStart(2, '0') + '.' + c.birthYear : '';
      return { fio: c.fullName || c.name || '', ini: c.initialsName || '', birth: dmy(c.birthDate) || by, card: c.medicalRecord || '' };
    }
    return PLANV() && PLANV().sq ? patientOf() : {};
  }
  function formulaHtml(M, pt, s, date) {
    const FM = globalThis.SQNSMZ_FORMULA;
    const cur = DOCS() ? DOCS().current() : null, doc = cur && cur.mode === 'doc' ? cur.doc.short || cur.doc.fio || '' : '';
    const who = pt.ini || pt.fio || '', foot = 'Зубная формула' + (who ? ' · ' + who : '') + ' · ' + date;
    const info = '<div class="info">' + (pt.fio ? '<div><span>Пациент</span>' + esc(pt.fio) + '</div>' : '') + (pt.birth ? '<div><span>Дата рождения</span>' + esc(pt.birth) + '</div>' : '') +
      (pt.card ? '<div><span>Медкарта</span>№ ' + esc(pt.card) + '</div>' : '') + (doc ? '<div><span>Врач</span>' + esc(doc) + '</div>' : '') + '</div>';
    const dg = FM.diagOf(M);
    return '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>' + esc('Зубная формула' + (who ? ' — ' + who : '') + ' — ' + date) + '</title><style>' +
      '@page{size:A4;margin:12mm 12mm 14mm 12mm;@bottom-left{content:' + cssStr(foot) + ';font:7.5pt Arial,sans-serif;color:#444}@bottom-right{content:"стр. " counter(page) " из " counter(pages);font:7.5pt Arial,sans-serif;color:#444}}' +
      PCSS + '</style></head><body>' + headerHtml(s) +
      '<div class="ttl"><h1>Зубная формула</h1><div class="dt">от ' + esc(date) + '</div></div>' + info +
      '<div class="fsec"><div class="fone">' + FM.staticSvg(M) + '</div>' + legHtml() + '</div>' +
      '<div class="fsec ftab"><h2>Формула</h2>' + FM.tableOf(M) + '</div>' +
      '<div class="fsec"><h2>Описание</h2><div class="ds">' + esc(FM.descrOf(M)) + '</div>' + (dg ? '<div class="dg"><b>Диагноз:</b>\n' + esc(dg) + '</div>' : '') + '</div>' +
      sigHtml('', '', signer(s, 'formula'), true) + '</body></html>';
  }
  async function printFormula(API) {
    const FM = globalThis.SQNSMZ_FORMULA; if (!FM) { API.toast('Модуль «Первичный приём» не загружен', 'bad'); return; }
    const M = FM.current(API && API.page && API.page());
    if (!M) { API.toast('Зубная формула не найдена — откройте визит пациента', 'warn'); return; }
    try { await printHtml(formulaHtml(M, patientAny(), getSet(), new Date().toLocaleDateString('ru-RU'))); } catch (e) { API.toast('Печать: ' + ((e && e.message) || e), 'bad'); }
  }
  /* ---------------- вкладка «Печать» в панели ---------------- */
  function planPrintButtons(id, busy) {
    const inPlan = id == null, cls = inPlan ? 'btn sec2 pl-fb' : 'pr-btn';
    const button = (label, attrs) => '<button type="button" class="' + cls + '" ' + attrs + (busy ? ' disabled' : '') + '>' + label + '</button>';
    const action = mode => inPlan ? 'data-pl="print" data-format="' + mode + '"' : 'data-prp="' + esc(id) + '" data-format="' + mode + '"';
    return '<div class="pr-split">' + button('🖨 Печать', action('classic')) +
      button('▴', 'data-print-more aria-label="Варианты печати" aria-expanded="false"') +
      '<div popover="auto" class="pr-options">' + button('С формулой', action('formula')) + button('Краткий', action('short')) + '</div></div>';
  }
  function bindPrintMenus(root) {
    root.querySelectorAll('[data-print-more]').forEach(toggle => {
      const menu = toggle.nextElementSibling;
      toggle.popoverTargetElement = menu;
      menu.addEventListener('beforetoggle', e => {
        const open = e.newState === 'open';
        toggle.setAttribute('aria-expanded', String(open));
        if (open) {
          const rect = toggle.getBoundingClientRect();
          menu.style.right = Math.max(0, document.documentElement.clientWidth - rect.right) + 'px';
          menu.style.bottom = Math.max(0, window.innerHeight - rect.top + 3) + 'px';
        }
      });
    });
  }
  const CSS = `
  .pr-split{display:inline-flex;align-items:center;gap:2px}.pr-split [data-print-more]{padding-inline:6px}
  .pr-options{position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent}
  .pr-options:popover-open{display:grid;gap:2px}
  .pr-doc{display:flex;align-items:center;gap:10px;border:1.5px solid #e2e8f0;background:#fff;border-radius:12px;padding:9px 12px;margin:6px 0}
  .pr-doc .pr-t{flex:1;min-width:0} .pr-doc b{display:block;font-size:13.5px;color:#0f172a} .pr-doc small{color:#64748b;font-size:11.5px}
  .pr-btn{border:1px solid #c7d2fe;background:#eef2ff;color:#3730a3;border-radius:10px;padding:7px 12px;font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap}
  .pr-btn:hover:not(:disabled){background:#e0e7ff} .pr-btn:disabled{opacity:.5;cursor:default}
  .pr-logo{display:flex;align-items:center;gap:12px;margin-bottom:10px}
  .pr-lb{width:96px;height:72px;border:1px dashed #cbd5e1;border-radius:10px;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:11.5px;background:#fff;overflow:hidden}
  .pr-lb img{max-width:100%;max-height:100%}
  .pr-sg{display:grid;grid-template-columns:110px 1fr;gap:8px;align-items:center;margin:7px 0} .pr-sg>label{font-size:12px;color:#475569;font-weight:600}
  .pr-ta{min-height:70px}
  .pr-sp{display:flex;align-items:center;width:100%;border:1.5px solid #e2e8f0;background:#fff;border-radius:12px;padding:10px 12px;cursor:pointer;text-align:left;color:#0f172a}
  .pr-sp:hover{border-color:#a5b4fc;background:#fafbff} .pr-spt{flex:1;font-size:13.5px;font-weight:700} .pr-cv{color:#6366f1;font-size:12px}
  .pr-n{display:inline-block;min-width:20px;text-align:center;font-size:11px;font-weight:800;color:#fff;background:#6366f1;border-radius:10px;padding:1px 6px;margin-left:4px}
  .pr-tl{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#475569;font-weight:600;margin:10px 0 4px}
  `;
  let VW = 'list', BUSY = false, DRAFT = null, PLOPEN = false;
  let draftBase = '', draftRev = null, draftAddress = '', opening = null, saving = false;
  function render(API) {
    if (VW === 'settings') return renderSettings();
    let h = '';
    // акт по открытому визиту — первым, если он есть
    const A = (() => { try { return actData(); } catch (e) { return null; } })();
    if (A && A.rows.length) h += '<div class="sec"><h2>Акт выполненных работ</h2><div class="pr-doc"><span class="pr-t"><b>Акт по визиту от ' + esc(A.date) + '</b><small>услуг: ' + A.rows.length + ' · к оплате ' + rub(A.sum) +
      (A.paid > 0.004 ? ' · оплачено ' + rub(A.paid) + (A.due > 0.004 ? ' · к доплате ' + rub(A.due) : '') : '') + '</small></span><button class="pr-btn" data-pr="act"' + (BUSY ? ' disabled' : '') + '>🖨 Печать</button></div></div>';
    // зубная формула пациента
    const FMm = globalThis.SQNSMZ_FORMULA, hasF = !!(FMm && (() => { try { return FMm.current(API && API.page && API.page()); } catch (e) { return null; } })());
    if (hasF) h += '<div class="sec"><h2>Зубная формула</h2><div class="pr-doc"><span class="pr-t"><b>Зубная формула пациента</b><small>схема, таблица, описание' + ((FMm.diags() || []).length ? ', диагноз' : '') + '</small></span><button class="pr-btn" data-pr="formula"' + (BUSY ? ' disabled' : '') + '>🖨 Печать</button></div></div>';
    // планы лечения — под спойлером (их бывает много)
    const P = PLANV(), tab = P && P.sq ? P.sq.tabScope() : null;
    const plans = tab ? P.sq.visiblePlans(tab).filter((p) => p.id && !(globalThis.SQNSMZ_PREP && globalThis.SQNSMZ_PREP.isSys(p))).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))) : [];
    h += '<div class="sec"><button class="pr-sp" data-pr="plans"><span class="pr-spt">Планы лечения' + (plans.length ? ' <span class="pr-n">' + plans.length + '</span>' : '') + '</span><span class="pr-cv">' + (PLOPEN ? '▴' : '▾') + '</span></button>';
    if (PLOPEN) {
      if (!P || !P.sq) h += '<div class="card"><div class="hint">Модуль плана не загружен.</div></div>';
      else if (!tab) h += '<div class="card empty">Откройте карточку пациента — здесь появятся его планы лечения.</div>';
      else h += plans.length ? plans.map((p) => '<div class="pr-doc"><span class="pr-t"><b>' + esc(p.title || 'Без названия') + '</b><small>' + esc(p.dateFormatted || '') + ' · ' + rub(+p.totalPrice || 0) + '</small></span>' +
        (+p.applied ? badge('ok', 'активный') : '') + planPrintButtons(p.__id__, BUSY) + '</div>').join('') : '<div class="hint">У пациента пока нет планов</div>';
    }
    h += '</div>';
    if (!A) h += '<div class="hint" style="margin:0 4px 12px">Акт выполненных работ появится здесь, когда открыт визит с услугами.</div>';
    const s = getSet();
    if (!s.org.name && !s.logo) h += '<div class="sec"><div class="iss"><div class="warn">⚠️ Шапка документов не заполнена — откройте «Настройки печати»</div></div></div>';
    return { body: h, foot: '<button class="btn sec2" data-pr="settings">⚙ Настройки печати</button><span style="flex:1"></span><button class="btn sec2" data-pr="demo">Пробный план</button><button class="btn sec2" data-pr="demoact">Пробный акт</button>' };
  }
  function renderSettings() {
    const s = DRAFT || (DRAFT = getSet()), o = s.org;
    const inp = (k, ph) => '<input type="text" data-pro="' + k + '" value="' + esc(o[k]) + '" placeholder="' + esc(ph || '') + '">';
    const row = (l, c) => '<div class="pr-sg"><label>' + esc(l) + '</label><div>' + c + '</div></div>';
    const seg = (doc) => '<div class="seg">' + [['none', 'Без подписи'], ['fixed', 'Постоянное лицо'], ['doctor', 'Текущий врач']].map(([v, l]) => '<button data-prs="' + doc + '" data-v="' + v + '" class="' + (s.sign[doc] === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div>';
    const ta = (k, l) => '<div class="pr-tl"><span>' + esc(l) + '</span>' + (s.texts[k] != null ? '<button class="link" data-prdef="' + k + '">вернуть по умолчанию</button>' : '') + '</div><textarea class="pr-ta" data-prt="' + k + '">' + esc(text(s, k)) + '</textarea>';
    let h = '<div class="sec"><button class="link" data-pr="back">← К документам</button></div>';
    const logos = LOGOS.map(([key, label]) => row(label,
      '<div class="pr-logo"><div class="pr-lb">' + (s[key] ? '<img src="' + esc(s[key]) + '" alt="">' : 'логотип') + '</div><div>' +
      '<button class="pr-btn" data-pr="logo" data-logo="' + key + '">Загрузить…</button> ' +
      (s[key] ? '<button class="link" data-pr="nologo" data-logo="' + key + '">убрать</button>' : '') + '</div></div>')).join('');
    h += '<div class="sec"><h2>Шапка документов</h2><div class="card">' + logos +
      '<div class="hint">PNG, JPG или SVG</div>' +
      row('Название', inp('name', 'ООО «…»')) + row('ИНН / ОГРН', inp('inn', 'ИНН … · ОГРН …')) + row('Адрес', inp('addr')) + row('Телефон', inp('phone')) + row('Лицензия', inp('lic', '№ … от …')) + row('Своя строка', inp('extra', 'например, сайт или e-mail')) +
      '<div class="hint">Пустые поля не печатаются.</div></div></div>';
    h += '<div class="sec"><h2>Кто подписывает</h2><div class="card">' + DOCS_LIST.map(([k, l]) => row(l, seg(k))).join('') +
      row('Должность', '<input type="text" data-prf="pos" value="' + esc(s.fixed.pos) + '" placeholder="Директор">') + row('ФИО', '<input type="text" data-prf="fio" value="' + esc(s.fixed.fio) + '" placeholder="Фамилия И. О.">') +
      '<div class="hint">Должность и ФИО — для варианта «Постоянное лицо». «Текущий врач» — врач, выбранный в скрипте: ФИО из SQNS, должность — в настройках врача (⚙ у врача).</div></div></div>';
    h += '<div class="sec"><h2>Тексты плана лечения</h2><div class="card">' + ta('planConsent', 'Согласие пациента (над подписью)') + ta('planNote', 'Приписка внизу плана') + '</div></div>';
    h += '<div class="sec"><h2>Тексты акта</h2><div class="card">' + ta('actNote', 'Текст под таблицей') + ta('actPatient', 'Над подписью пациента') + '</div></div>';
    return { body: h, foot: '<button class="btn sec2" data-pr="export">⬇ Экспорт</button><button class="btn sec2" data-pr="import">⬆ Импорт</button><span style="flex:1"></span><button class="btn sec2" data-pr="demo">Пробный план</button><button class="btn sec2" data-pr="demoact">Пробный акт</button><button class="btn pri" data-pr="save" style="flex:none">Сохранить</button>' };
  }
  function pickFile(accept) {
    return new Promise((res) => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.style.display = 'none';
      i.onchange = () => { res(i.files && i.files[0] ? i.files[0] : null); i.remove(); };
      document.body.appendChild(i); i.click();
    });
  }
  function bind(P, API) {
    bindPrintMenus(P);
    const on = (sel, ev, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
    const rr = () => API.rerender();
    on('input,textarea', 'keydown', (e) => e.stopPropagation());   // горячие клавиши SQNS не должны ловить ввод
    on('[data-prp]', 'click', async (e) => {
      const wf = e.currentTarget.dataset.format, P2 = PLANV(), id = e.currentTarget.dataset.prp, p = P2.sq.visiblePlans(P2.sq.tabScope()).find((x) => String(x.__id__) === id);
      if (!p || BUSY) return; BUSY = true; rr();
      try { await printPlan(p, API, wf); } finally { BUSY = false; rr(); }
    });
    on('[data-pro]', 'input', (e) => { DRAFT.org[e.target.dataset.pro] = e.target.value; });
    on('[data-prf]', 'input', (e) => { DRAFT.fixed[e.target.dataset.prf] = e.target.value; });
    on('[data-prt]', 'input', (e) => { DRAFT.texts[e.target.dataset.prt] = e.target.value; });
    on('[data-prdef]', 'click', (e) => { delete DRAFT.texts[e.currentTarget.dataset.prdef]; rr(); });
    on('[data-prs]', 'click', (e) => { DRAFT.sign[e.currentTarget.dataset.prs] = e.currentTarget.dataset.v; rr(); });
    const fit = (t) => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
    P.querySelectorAll('textarea[data-prt]').forEach((t) => { fit(t); t.addEventListener('input', () => fit(t)); });
    on('[data-pr]', 'click', async (e) => {
      const a = e.currentTarget.dataset.pr;
      if (a === 'settings') {
        if (opening) return;
        const request = refresh();
        opening = request;
        // A missing bridge must not hold up the autonomous editor.
        let timer;
        const result = await Promise.race([request, new Promise(resolve => { timer = setTimeout(resolve, 750); })]);
        clearTimeout(timer);
        if (opening !== request) return;
        opening = null;
        VW = 'settings';
        DRAFT = getSet();
        draftBase = JSON.stringify(DRAFT);
        draftRev = sharedHere()?.rev ?? null;
        draftAddress = serverAddress();
        const opened = DRAFT;
        const notify = reply => {
          const notice = reply?.notice || sharedHere()?.notice;
          if (notice && notice !== shownNotice) { API.toast(notice, 'warn'); shownNotice = notice; }
          if (reply?.code === 'print_invalid') API.toast(reply.error, 'warn');
        };
        notify(result);
        rr();
        if (!result) void request.then(reply => {
          if (DRAFT !== opened || saving || draftAddress !== serverAddress()) return;
          notify(reply);
          if (JSON.stringify(DRAFT) !== draftBase) return;
          DRAFT = getSet();
          draftBase = JSON.stringify(DRAFT);
          draftRev = sharedHere()?.rev ?? null;
          if (JSON.stringify(opened) !== draftBase) rr();
        });
        return;
      }
      if (a === 'back') { if (DRAFT && JSON.stringify(DRAFT) !== draftBase && !window.confirm('Изменения настроек не сохранены. Выйти без сохранения?')) return; VW = 'list'; DRAFT = null; rr(); return; }
      if (a === 'demo') { await printHtml(demoHtml(DRAFT)); return; }
      if (a === 'plans') { PLOPEN = !PLOPEN; rr(); return; }
      if (a === 'demoact') { await printHtml(demoActHtml(DRAFT)); return; }
      if (a === 'formula') { if (BUSY) return; BUSY = true; rr(); try { await printFormula(API); } finally { BUSY = false; rr(); } return; }
      if (a === 'act') { if (BUSY) return; BUSY = true; rr(); try { await printAct(API); } finally { BUSY = false; rr(); } return; }
      if (a === 'save') {
        if (saving) return;
        const draft = DRAFT;
        const original = JSON.stringify(draft);
        const sv = normalize(draft);
        for (const k of Object.keys(sv.texts)) {
          if (String(sv.texts[k]).trim() === '' || sv.texts[k] === DEF_TEXTS[k]) delete sv.texts[k];
        }
        if (draftAddress !== serverAddress()) {
          API.toast('Подключение изменилось. Откройте настройки печати заново.', 'warn');
          return;
        }
        saving = true;
        try {
          let reply;
          if (draftAddress) {
            await reading?.promise;
            if (DRAFT !== draft || draftAddress !== serverAddress()) return;
            const latest = sharedHere();
            if (draftRev === null && latest && JSON.stringify(getSet()) === draftBase) draftRev = latest.rev;
            reply = await bridge('setPrint', {rev:draftRev,value:sv}, 23000);
            accept(draftAddress, reply);
          }
          if (DRAFT !== draft || draftAddress !== serverAddress()) return;
          if (reply?.ok) {
            API.toast(reply.pending ? 'Настройки печати сохранены. Отправим при восстановлении связи.' : 'Настройки печати сохранены', 'ok');
          } else if (draftRev === null && (!reply || ['local','offline','upgrade','bad_op','timeout'].includes(reply.code))) {
            if (!putSet(sv)) {
              API.toast('Не удалось сохранить: место в браузере закончилось (уменьшите логотип)', 'bad');
              return;
            }
            API.toast('Настройки печати сохранены на этом ПК', 'ok');
          } else {
            API.toast(reply?.error || 'Не удалось сохранить настройки печати.', 'bad');
            return;
          }
          if (JSON.stringify(draft) === original) { VW = 'list'; DRAFT = null; }
          else { draftBase = JSON.stringify(sv); draftRev = sharedHere()?.rev ?? null; }
          rr();
        } finally { saving = false; }
        return;
      }
      if (a === 'logo' || a === 'nologo') {
        const key = e.currentTarget.dataset.logo, draft = DRAFT;
        if (!draft || !LOGOS.some(([field]) => field === key)) return;
        if (a === 'logo') {
          const f = await pickFile('image/png,image/jpeg,image/svg+xml,image/*');
          if (!f || DRAFT !== draft) return;
          try {
            const logo = await shrinkLogo(f);
            if (DRAFT !== draft) return;
            draft[key] = logo;
          } catch (er) { API.toast(String(er.message || er), 'bad'); return; }
        } else draft[key] = '';
        rr();
        return;
      }
      if (a === 'export') {
        const blob = new Blob([JSON.stringify(DRAFT || getSet(), null, 1)], { type: 'application/json' });
        const u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = 'sqns-nastroyki-pechati.json'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000);
        API.toast('Файл настроек сохранён в «Загрузки»', 'ok'); return;
      }
      if (a === 'import') {
        const draft = DRAFT, f = await pickFile('application/json,.json');
        if (!f || DRAFT !== draft) return;
        try { const j = JSON.parse(await f.text()); if (!j || typeof j !== 'object' || !j.org) throw new Error('это не файл настроек печати');
          if (DRAFT !== draft) return;
          DRAFT = normalize({...j, logoColor: typeof j.logoColor === 'string' ? j.logoColor : draft.logoColor});
          API.toast('Настройки загружены — проверьте и нажмите «Сохранить»', 'ok'); rr();
        } catch (er) { API.toast('Импорт: ' + (er.message || er), 'bad'); }
      }
    });
  }
  // пробная печать: выдуманный пациент и план, шапка и подписи — из настроек (в окне настроек — с несохранёнными правками)
  async function printAct(API) {
    try {
      const D = actData();
      if (!D) { API.toast('Откройте визит пациента', 'warn'); return; }
      if (!D.rows.length) { API.toast('В визите нет услуг', 'warn'); return; }
      await printHtml(actHtml(D, getSet()));
    } catch (e) { API.toast('Печать акта: ' + ((e && e.message) || e), 'bad'); }
  }
  function demoActHtml(s) {
    const rows = [{ name: 'Прием (осмотр, консультация) врача-стоматолога-терапевта повторный', teeth: [], qty: 1, price: 1200 }, { name: 'Анестезия инфильтрационная', teeth: ['26'], qty: 1, price: 900 },
      { name: 'Восстановление зуба пломбой из композитного материала', teeth: ['26'], qty: 1, price: 9500 }].map((x) => Object.assign(x, { full: x.qty * x.price, sum: r2(x.qty * x.price * 0.95), disc: 5 }));
    return actHtml({ id: '000000', date: new Date().toLocaleDateString('ru-RU'), rows, full: 11600, sum: 11020, paid: 5000, due: 6020, uniform: true, pct: 5, teeth: true, doctor: 'Петрова П. П. (пример)',
      pt: { fio: 'Иванов Иван Иванович (пример)', ini: 'Иванов И. И.', birth: '01.01.1980', card: '0000' } }, s || getSet());
  }
  function demoHtml(s) { const D0 = demoParts(); return planHtml(D0.D, D0.pt, s || getSet()); }
  function demoParts() {
    const h = { D: null, pt: { fio: 'Иванов Иван Иванович (пример)', ini: 'Иванов И. И.', birth: '01.01.1980', card: '0000' } };
    h.D = { title: 'Пример: удаление 3.6 → лечение 2.6 → коронка 2.6', date: new Date().toLocaleDateString('ru-RU'), staged: true, uniform: true, pct: 5, teeth: true, full: 64000, sum: 60800, done: 1425, groups: [
      { name: 'Хирургическая подготовка — удаление 3.6', after: '', rows: [
        { name: 'Консультация врача-стоматолога-хирурга', teeth: [], qty: 1, price: 1500, full: 1500, sum: 1425, disc: 5, prov: 1 },
        { name: 'Удаление зуба сложное', teeth: ['36'], qty: 1, price: 6500, full: 6500, sum: 6175, disc: 5, prov: 0 }] },
      { name: 'Терапевтическая подготовка — лечение 2.6', after: '2 нед.', rows: [
        { name: 'Эндодонтическое лечение трёхканального зуба', teeth: ['26'], qty: 1, price: 24000, full: 24000, sum: 22800, disc: 5, prov: 0 }] },
      { name: 'Ортопедический этап — коронка 2.6', after: '1 мес.', rows: [
        { name: 'Коронка из диоксида циркония', teeth: ['26'], qty: 1, price: 32000, full: 32000, sum: 30400, disc: 5, prov: 0 }] }] };
    return h;
  }
  function leave() { VW = 'list'; DRAFT = null; opening = null; }

  globalThis.SQNSMZ_PRINT = { getSet, css: CSS, planPrintButtons, bindPrintMenus, render, bind, leave, printPlan, printAct, printFormula, _test: { formulaHtml, planFormulaHtml, planData, planHtml, demoHtml, actData, actHtml, demoActHtml, words, getSet, putSet, signer, stripCode, LSK } };
})();
