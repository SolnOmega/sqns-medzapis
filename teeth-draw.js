/* SQNS · Помощник медзаписи — ОБЩАЯ СХЕМА ЗУБОВ (рисунок).
 * Одна и та же картинка зуба для ортопедии (ortho.js), «Первичного приёма» (formula.js), плана и печати —
 * врачи привыкают к одной схеме. Модуль только рисует: что изображать, решает вызывающий код.
 *
 * С 1.19.0 зубы анатомичные: свои коронки у резцов, клыков, премоляров и моляров, у моляров клетка шире;
 * корни по количеству: верхние 6–8 — три (ДЩ, нёбный «сзади», МЩ), нижние 6–8 — два (дистальный, мезиальный),
 * 14 и 24 — два (щёчный, нёбный), остальные — один. Медиальная сторона зуба — к центру челюсти.
 *
 * Зуб описывается «видом» v (все поля необязательны):
 *   root  nat | none | impl | frag          — свой корень / нет зуба / имплантат / корень без коронки (R)
 *   sup   tb | mu | zab | ind | ball        — супраструктура на имплантате
 *   base  true                               — розовый базис съёмного протеза; acTooth — искусственный зуб протеза
 *   lossFix 'zr' | 'ac'                      — зуб полного несъёмного протеза
 *   ex    { crown, pont, core, post }        — уже стоит по формуле (серым)
 *   perm  { k: crown|pont|ven|inl, g }       — постоянная конструкция, g — группа цвета материала
 *   core  g, coreRoots [id]                  — культевая вкладка (цвет), корни со штырями (по умолчанию — основной)
 *   post  fib | met | gen, postRoot id       — штифт в канале и корень (по умолчанию — основной)
 *   temp, gum, take                          — временная (пунктир), керам. десна, «снять» (красный крестик)
 *   car   true | 'sec'                       — кариес (вторичный — с ободком)
 *   fill, pulp                               — пломба, пульпит (на весь зуб)
 *   endo, perio  true | [id]                 — каналы запломбированы, периодонтит: все корни или перечисленные
 *   chg   true                               — зуб изменён (точка)
 * id корней: C — единственный; B / P — щёчный / нёбный (14, 24); DB / P / MB — верхние моляры; D / M — нижние моляры.
 * Локальные координаты: клетка 30 по ширине (у моляров шире — рисунок центрируется), коронка сверху (y 6–40),
 * корни снизу (40–90); верхняя челюсть отражается по вертикали, квадранты 2 и 3 — по горизонтали.
 * Цвета подобраны так, чтобы различаться и в оттенках серого (ч/б принтер).
 */
(function () {
  'use strict';
  const r = (a, n, d) => Array.from({ length: n }, (_, i) => String(a + d * i));
  const SEQ = { U: r(18, 8, -1).concat(r(21, 8, 1)), L: r(48, 8, -1).concat(r(31, 8, 1)) };
  const jawOf = (t) => (/^[12]/.test(t) ? 'U' : 'L');
  const fmt = (t) => t[0] + '.' + t[1];
  const lk = (a, b) => { const s = SEQ[jawOf(a)]; return s.indexOf(a) < s.indexOf(b) ? a + '-' + b : b + '-' + a; };
  const f2 = (n) => +(+n).toFixed(2);

  // [заливка, контур]
  const COL = {
    nat: ['#ffffff', '#94a3b8'], back: ['#e9eef4', '#a5b1c2'], zr: ['#ecd194', '#ad8532'], em: ['#fcf5e2', '#cfb57a'], mk: ['#f7f1e6', '#a8a29e'],
    metal: ['#6b7280', '#374151'], comp: ['#d49558', '#97602c'], ex: ['#e5e7eb', '#9ca3af'], impl: ['#cbd5e1', '#64748b'],
    plast: ['#fde2c8', '#c2864d'], stamp: ['#9ca3af', '#4b5563'],
    base: ['#fbcfe0', '#e879a6'], gum: '#f4a7b9', temp: '#475569', red: '#dc2626', ac: ['#ffffff', '#94a3b8'],
    fill: ['#bfdbfe', '#1d4ed8'], car: '#7c2d12', endo: '#ea580c', pulp: '#dc2626', perio: '#b91c1c',
    postMet: ['#374151', '#111827'], postFib: ['#fefce8', '#57534e'], postGen: ['#9ca3af', '#4b5563'],
  };
  const SUP_C = { tb: '#94a3b8', mu: '#475569', zab: COL.zr[0], bar: '#64748b', ind: '#94a3b8' };
  const rect = (x, y, w, h, rx, c, extra) => '<rect x="' + f2(x) + '" y="' + f2(y) + '" width="' + f2(w) + '" height="' + f2(h) + '" rx="' + rx + '" fill="' + c[0] + '" stroke="' + c[1] + '" stroke-width="1.2"' + (extra || '') + '/>';
  const P = (d, c, x) => '<path d="' + d + '" fill="' + c[0] + '" stroke="' + c[1] + '" stroke-width="1.2" stroke-linejoin="round"' + (x || '') + '/>';
  // палочка (штифт, штырь вкладки): тёмный контур + заливка
  const stick = (d, c, w) => '<path d="' + d + '" fill="none" stroke="' + c[1] + '" stroke-width="' + (w + 1.6) + '" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="' + d + '" fill="none" stroke="' + c[0] + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"/>';

  /* ---------------- ширина клеток ---------------- */
  // по номеру зуба в квадранте; одинаково для верхней и нижней челюсти (номера стоят столбиками)
  const WD = { 1: 26, 2: 23, 3: 26, 4: 26, 5: 26, 6: 40, 7: 38, 8: 34 };
  const cw = (t) => WD[String(t)[1]] || 30;

  /* ---------------- геометрия зуба ---------------- */
  // одиночный корень: шейка x0..x1, верхушка (ax, ay)
  function single(x0, x1, ax, ay) {
    const L = ay - 40;
    return 'M' + x0 + ' 40 C' + x0 + ' ' + f2(40 + L * 0.45) + ' ' + f2(ax - 3.2) + ' ' + f2(ay - L * 0.22) + ' ' + f2(ax - 0.9) + ' ' + f2(ay - 0.6) +
      ' Q' + ax + ' ' + f2(ay + 0.8) + ' ' + f2(ax + 0.9) + ' ' + f2(ay - 0.6) + ' C' + f2(ax + 3.2) + ' ' + f2(ay - L * 0.22) + ' ' + x1 + ' ' + f2(40 + L * 0.45) + ' ' + x1 + ' 40 Z';
  }
  // канал: квадратичная кривая от устья (15, 43) к верхушке
  const sq = (ax, ay) => ({ p0: [15, 43], c: [(15 + ax) / 2, (43 + ay) / 2], p2: [ax, ay - 4] });
  const cq = (ax, ay, F) => ({ p0: [15, 43], c: [(15 + ax) / 2 + (ax - 15) * 0.25, F + 2], p2: [ax, ay - 4] });
  const qd = (q) => 'M' + q.p0[0] + ' ' + q.p0[1] + ' Q' + f2(q.c[0]) + ' ' + f2(q.c[1]) + ' ' + f2(q.p2[0]) + ' ' + f2(q.p2[1]);
  // штифт / штырь: из коронки по каналу на ~60 % длины корня
  function pinPath(rt) {
    const q = rt.canal, t = 0.62, lerp = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const c1 = lerp(q.p0, q.c), e = lerp(c1, lerp(q.c, q.p2));
    return 'M15 24 L' + q.p0[0] + ' ' + q.p0[1] + ' Q' + f2(c1[0]) + ' ' + f2(c1[1]) + ' ' + f2(e[0]) + ' ' + f2(e[1]);
  }
  const UCR = {
    1: 'M7.5 40 C6.5 31 4 20 4.2 11 Q4.4 6 9 6 L22 6 Q25.6 6 25.7 9.5 C25.8 20 23.5 31 22.5 40 Z',
    2: 'M9 40 C8 31 5.8 21 6.2 14 Q6.8 9 11 9 L20.5 9 Q24 9.4 24 13 C24 21 22 31 21 40 Z',
    3: 'M8.5 40 C7 32 5 23 5.6 17 Q6 13.5 9 12 L15.8 4.5 L22.2 11.5 Q24.6 13 24.6 17 C24.6 23 23 32 21.5 40 Z',
  };
  const LCR = {
    1: 'M10 40 C9.3 31 8 20 8 11 Q8 7 10.5 7 L19.8 7 Q22 7 22 10.5 C22 20 20.7 31 20 40 Z',
    2: 'M9.6 40 C8.8 31 7.4 20 7.6 12 Q7.8 7.4 11 7.2 L20 7 Q22.6 7 22.6 10.5 C22.6 20 21.2 31 20.4 40 Z',
    3: 'M8.5 40 C7 32 5.4 23 6 17 Q6.4 13.5 9 12 L15.6 5 L22 11.5 Q24.4 13 24.4 17 C24.4 23 23 32 21.5 40 Z',
  };
  const PM4 = 'M8 40 C6.5 33 5 24 5.4 17 Q5.8 11 10 9.2 Q13.4 6.6 15.5 6 Q17.8 6.6 20.8 9 Q24.6 10.8 24.8 17 C25 24 23.5 33 22 40 Z';
  const PM5 = 'M8 40 C6.5 33 5 24 5.4 17 Q5.8 11.5 10 9.6 Q13 7.6 15.5 7 Q18.5 7.6 21 9.4 Q24.6 11.5 24.8 17 C25 24 23.5 33 22 40 Z';
  const GEO = {};
  function geom(J, d) {
    const k0 = J + d; if (GEO[k0]) return GEO[k0];
    const U = J === 'U';
    let g;
    if (d <= 3) {
      const nk = U ? { 1: [7.5, 22.5], 2: [9, 21], 3: [8.5, 21.5] }[d] : { 1: [10, 20], 2: [9.6, 20.4], 3: [8.5, 21.5] }[d];
      const ay = U ? { 1: 85, 2: 82, 3: 90 }[d] : { 1: 82, 2: 84, 3: 89 }[d];
      g = { crown: (U ? UCR : LCR)[d], neck: nk, roots: [{ id: 'C', path: single(nk[0], nk[1], 15, ay), apex: [15, ay], canal: sq(15, ay) }] };
    } else if (d <= 5) {
      const crown = d === 4 ? PM4 : PM5;
      if (U && d === 4) {
        g = { crown, neck: [8, 22], roots: [
          { id: 'P', back: 1, path: 'M12 40 C12.5 56 15.6 72 18.2 83 Q19.2 85 20.2 83 C21.8 72 22 56 22 40 Z', apex: [19.2, 84], canal: { p0: [15, 43], c: [17.6, 58], p2: [19.2, 80] } },
          { id: 'B', path: 'M8 40 C8 56 9.6 71 10.9 81 Q11.8 83.4 12.9 81 C15 71 18 56 18.5 40 Z', apex: [11.8, 82.6], canal: { p0: [15, 43], c: [12.6, 58], p2: [11.8, 78.6] } },
        ] };
      } else {
        const ay = U ? 85 : (d === 4 ? 86 : 85);
        g = { crown, neck: [8, 22], roots: [{ id: 'C', path: single(8, 22, 15, ay), apex: [15, ay], canal: sq(15, ay) }] };
      }
    } else {
      // моляры: 6, 7, 8 — к восьмёрке меньше и корни сходятся
      const k = { 6: 1.36, 7: 1.27, 8: 1.12 }[d], sp = { 6: 1, 7: 0.8, 8: 0.55 }[d];
      const X = (x) => f2(15 + (x - 15) * k);
      const crown = U
        ? 'M' + X(6.5) + ' 40 C' + X(4) + ' 33 ' + X(2.6) + ' 25 ' + X(3) + ' 17 Q' + X(3.3) + ' 10.5 ' + X(7.5) + ' 9 Q' + X(10.5) + ' 8 ' + X(12.8) + ' 10.2 L15 12.4 L' + X(17.4) + ' 10 Q' + X(19.8) + ' 7.6 ' + X(22.8) + ' 8.6 Q' + X(27) + ' 10 ' + X(27) + ' 17 C' + X(27.4) + ' 25 ' + X(26) + ' 33 ' + X(23.5) + ' 40 Z'
        : 'M' + X(6) + ' 40 C' + X(3.6) + ' 33 ' + X(2.4) + ' 25 ' + X(2.8) + ' 17 Q' + X(3) + ' 10 ' + X(7) + ' 9 Q' + X(9.5) + ' 8.4 ' + X(11) + ' 10.2 L' + X(12.3) + ' 11.4 L' + X(13.8) + ' 9.8 Q' + X(16) + ' 7.6 ' + X(18.3) + ' 9.6 L' + X(19.6) + ' 11 L' + X(21) + ' 9.6 Q' + X(23) + ' 8 ' + X(25.2) + ' 9.4 Q' + X(27.6) + ' 11 ' + X(27.4) + ' 17 C' + X(27.6) + ' 25 ' + X(26.4) + ' 33 ' + X(24) + ' 40 Z';
      const n0 = X(U ? 6.5 : 6), n1 = X(U ? 23.5 : 24), F = d === 8 ? 60 : 55;
      const ay = { 6: 81, 7: 79, 8: 75 }[d];
      let aL = X(15 - 9.5 * sp), aR = X(15 + 9.5 * sp), ayL = ay, ayR = ay + 1.5;
      if (!U) { aL = f2(aL - 0.8); aR = f2(aR - 2); ayL = ay + 2; ayR = ay + 3; }
      // общий контур передних корней (без черты по центру ствола)
      const outL = 'C' + f2(n0 - 0.5) + ' 52 ' + f2(aL - 1.6) + ' ' + f2(ayL - 14) + ' ' + f2(aL - 1.9) + ' ' + f2(ayL - 2) + ' Q' + aL + ' ' + f2(ayL + 2.4) + ' ' + f2(aL + 2) + ' ' + f2(ayL - 1.5) +
        ' C' + f2(aL + 3) + ' ' + f2(ayL - 14) + ' 11.8 ' + (F + 5) + ' 15 ' + F;
      const outR = 'C18.2 ' + (F + 5) + ' ' + f2(aR - 3) + ' ' + f2(ayR - 14) + ' ' + f2(aR - 2) + ' ' + f2(ayR - 1.5) + ' Q' + aR + ' ' + f2(ayR + 2.4) + ' ' + f2(aR + 1.9) + ' ' + f2(ayR - 2) +
        ' C' + f2(aR + 1.6) + ' ' + f2(ayR - 14) + ' ' + f2(n1 + 0.5) + ' 52 ' + n1 + ' 40';
      const front = 'M' + n0 + ' 40 ' + outL + ' ' + outR + ' Z';
      const L = { path: 'M' + n0 + ' 40 ' + outL + ' L15 40 Z', apex: [aL, ayL], canal: cq(aL, ayL, F) };
      const R = { path: 'M15 40 L15 ' + F + ' ' + outR + ' Z', apex: [aR, ayR], canal: cq(aR, ayR, F) };
      if (U) {
        const pay = ay + 6;
        g = { crown, neck: [n0, n1], front, roots: [
          Object.assign({ id: 'DB' }, L),
          { id: 'P', back: 1, path: single(X(10.5), X(19.5), 15, pay), apex: [15, pay], canal: sq(15, pay) },
          Object.assign({ id: 'MB' }, R),
        ] };
      } else g = { crown, neck: [n0, n1], front, roots: [Object.assign({ id: 'D' }, L), Object.assign({ id: 'M' }, R)] };
    }
    GEO[k0] = g;
    return g;
  }
  const geoOf = (t) => geom(jawOf(String(t || '15')), +String(t || '15')[1] || 5);

  /* ---------------- корни: для формулы (статусы по корням) ---------------- */
  const ROOT_NAME = { C: 'корень', B: 'щёчный', P: 'нёбный', DB: 'дистально-щёчный', MB: 'мезиально-щёчный', D: 'дистальный', M: 'мезиальный' };
  const ROOT_SHORT = { C: '', B: 'Щ', P: 'Н', DB: 'ДЩ', MB: 'МЩ', D: 'Д', M: 'М' };
  // корни зуба в порядке «медиальный → дистальный» (для текста), id
  const ORDER = ['MB', 'B', 'P', 'DB', 'M', 'D', 'C'];
  const rootsOf = (t) => geoOf(t).roots.map((x) => x.id).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  // корень по умолчанию (штифт, штырь вкладки): самый широкий канал — нёбный у верхних, дистальный у нижних моляров
  const defRoot = (t) => { const a = rootsOf(t); return a.includes('P') ? 'P' : a.includes('D') ? 'D' : a[0]; };
  // канал SQNS → корень схемы (null — канал на весь зуб: canalMain у многокорневого).
  // Имена — по подписям SQNS (проба 30.11.2026): canalPosteriorBuccal — «медиальный щечный», canalAnteriorBuccal — «дистальный щечный»,
  // canalPalatine — нёбный, canalLingual — язычный (у нижних моляров — к мезиальному корню), canalBuccal — щёчный, canalExtra — дополнительный.
  // У 14 / 24 в SQNS один canalMain — статусы по корням там не различаются.
  const CANAL_ROOT = {
    MB: { canalPosteriorBuccal: 'MB', canalAnteriorBuccal: 'DB', canalPalatine: 'P', canalLingual: 'P', canalExtra: 'MB' },
    M: { canalPosteriorBuccal: 'M', canalAnteriorBuccal: 'D', canalLingual: 'M', canalExtra: 'M' },
    B: { canalBuccal: 'B', canalPalatine: 'P', canalLingual: 'P', canalExtra: 'B' },
  };
  function canalRoot(t, loc) {
    const ids = rootsOf(t);
    if (ids.length === 1) return ids[0];
    const m = CANAL_ROOT[ids.includes('MB') ? 'MB' : ids.includes('M') ? 'M' : 'B'];
    return (m && m[loc]) || null;
  }
  // набор корней → true (все) / false (нет) / [id…] в порядке rootsOf
  function canonRoots(t, v) {
    if (v === true || v === false || v == null) return !!v;
    const all = rootsOf(t), a = all.filter((x) => v.includes(x));
    return !a.length ? false : a.length === all.length ? true : a;
  }
  const onRoot = (v, id) => v === true || (Array.isArray(v) && v.includes(id));

  /* ---------------- имплантат ---------------- */
  // ширина тела имплантата: у резцов уже, у моляров шире
  const IW = { U: { 1: 9, 2: 8, 3: 10, 4: 10, 5: 11, 6: 14, 7: 13, 8: 12 }, L: { 1: 7.5, 2: 8, 3: 10, 4: 10, 5: 11, 6: 14, 7: 13, 8: 12 } };
  function implant(t, sup) {
    const w = (IW[jawOf(String(t || '15'))] || {})[String(t || '15')[1]] || 10, hw = w / 2, cx = 15;
    const top = 47, bot = 82, ap = 87, th = Math.max(1, w * 0.1);
    // тело с резьбой: по краям — гребни, к верхушке сужается
    const half = (y) => hw * (1 - 0.3 * (y - top) / (bot - top));
    let L = 'M' + f2(cx - hw) + ' 44 L' + f2(cx - hw) + ' ' + top;
    const R = [];
    for (let y = top, i = 0; y < bot; y += 2.6, i++) {
      const y2 = Math.min(bot, y + 1.3), y3 = Math.min(bot, y + 2.6);
      L += ' L' + f2(cx - half(y2) - th) + ' ' + f2(y2) + ' L' + f2(cx - half(y3)) + ' ' + f2(y3);
      R.unshift(' L' + f2(cx + half(y2) + th) + ' ' + f2(y2), ' L' + f2(cx + half(y)) + ' ' + f2(y));
    }
    const hb = half(bot);
    L += ' Q' + f2(cx - hb) + ' ' + ap + ' ' + cx + ' ' + ap + ' Q' + f2(cx + hb) + ' ' + ap + ' ' + f2(cx + hb) + ' ' + bot + R.join('') + ' L' + f2(cx + hw) + ' 44 Z';
    let h = '<path d="' + L + '" fill="' + COL.impl[0] + '" stroke="' + COL.impl[1] + '" stroke-width="1" stroke-linejoin="round"/>' +
      '<line x1="' + cx + '" y1="49" x2="' + cx + '" y2="' + (ap - 5) + '" stroke="#94a3b8" stroke-width="' + f2(w * 0.22) + '" stroke-linecap="round" opacity=".45"/>';
    // супраструктура
    const aw = Math.max(5, w * 0.58);
    if (sup === 'ball') h += '<rect x="' + f2(cx - aw * 0.3) + '" y="40" width="' + f2(aw * 0.6) + '" height="5" fill="#94a3b8" stroke="#475569" stroke-width="1"/><circle cx="' + cx + '" cy="38" r="' + f2(Math.min(5, aw * 0.6)) + '" fill="#94a3b8" stroke="#475569" stroke-width="1"/>';
    else if (sup) {
      const c = SUP_C[sup] || '#94a3b8', tw = sup === 'mu' ? aw * 0.75 : aw * 0.8, y0 = sup === 'mu' ? 30 : 33;
      h += '<path d="M' + f2(cx - aw / 2) + ' 44.5 L' + f2(cx - tw / 2) + ' ' + y0 + ' L' + f2(cx + tw / 2) + ' ' + y0 + ' L' + f2(cx + aw / 2) + ' 44.5 Z" fill="' + c + '" stroke="#475569" stroke-width="1" stroke-linejoin="round"/>';
    } else h += '<rect x="' + f2(cx - hw + 0.6) + '" y="41.5" width="' + f2(w - 1.2) + '" height="3" rx="1.2" fill="#94a3b8" stroke="#475569" stroke-width=".8"/>';
    return h;
  }

  /* ---------------- зуб ---------------- */
  let CLIP = 0;
  // v — вид, t — номер зуба (форма), o — { zones: id-атрибут зон корней }
  function tooth(v, t, o) {
    v = v || {}; t = String(t || '15'); o = o || {};
    const g = geoOf(t), W = cw(t), off = (W - 30) / 2, x0 = -off;
    const [n0, n1] = g.neck, nw = n1 - n0;
    const big = ' transform="translate(15 40) scale(1.1 1.06) translate(-15 -40)"';
    const pnt = ' transform="translate(15 36) scale(1.08 1) translate(-15 -40)"';
    let h = '';
    const root = v.root || 'nat', pm = v.perm, ex = v.ex || {};
    if (v.base) h += '<rect x="' + x0 + '" y="30" width="' + W + '" height="14" fill="' + COL.base[0] + '"/><line x1="' + x0 + '" y1="30" x2="' + (x0 + W) + '" y2="30" stroke="' + COL.base[1] + '"/><line x1="' + x0 + '" y1="44" x2="' + (x0 + W) + '" y2="44" stroke="' + COL.base[1] + '"/>';
    const own = (root === 'nat' || root === 'frag') && !v.lossFix && !v.acTooth;
    if (own) {
      g.roots.filter((x) => x.back).forEach((x) => { h += P(x.path, COL.back); });
      if (g.front) h += P(g.front, COL.nat); else g.roots.filter((x) => !x.back).forEach((x) => { h += P(x.path, COL.nat); });
      g.roots.forEach((x) => { if (onRoot(v.endo, x.id)) h += '<path d="' + qd(x.canal) + '" fill="none" stroke="' + COL.endo + '" stroke-width="2.2" stroke-linecap="round"/>'; });
      const rt = (id) => g.roots.find((x) => x.id === id) || g.roots.find((x) => x.id === defRoot(t));
      if (v.post && !v.core) h += stick(pinPath(rt(v.postRoot)), v.post === 'met' ? COL.postMet : v.post === 'fib' ? COL.postFib : COL.postGen, 2.6);
      else if (ex.post && !v.core) h += stick(pinPath(rt(null)), COL.ex, 2.6);
      g.roots.forEach((x) => {
        if (!onRoot(v.perio, x.id)) return;
        const cx = x.apex[0], cy = x.apex[1] + 1;
        h += '<circle cx="' + cx + '" cy="' + cy + '" r="3.8" fill="#fff" fill-opacity=".6" stroke="' + COL.perio + '" stroke-width="1.6"/><circle cx="' + cx + '" cy="' + cy + '" r="1.4" fill="' + COL.perio + '"/>';
      });
    }
    if (root === 'impl') h += implant(t, v.sup);
    if (v.lossFix) {
      const c = v.lossFix === 'zr' ? COL.zr : COL.ac;
      h += '<rect x="' + x0 + '" y="34" width="' + W + '" height="8" fill="' + (v.lossFix === 'zr' ? '#f3c6d2' : COL.gum) + '"/>' + P(g.crown, c);
    } else if (v.acTooth) {
      h += P(g.crown, COL.ac, ' transform="translate(15 34) scale(.9 .86) translate(-15 -40)"');
    } else if (root === 'frag') {
      // корень без коронки: рваный край по шейке
      h += '<path d="M' + n0 + ' 40 L' + f2(n0 + nw * 0.18) + ' 35 L' + f2(n0 + nw * 0.36) + ' 39 L15 33.5 L' + f2(n1 - nw * 0.36) + ' 38.5 L' + f2(n1 - nw * 0.18) + ' 34.5 L' + n1 + ' 40" fill="none" stroke="#64748b" stroke-width="1.4" stroke-linejoin="round"/>';
    } else {
      if (!pm || pm.k === 'ven' || pm.k === 'inl') {
        if (root === 'nat') h += ex.crown ? P(g.crown, COL.ex, big) : P(g.crown, COL.nat);
        else if (root === 'none' && ex.pont) h += P(g.crown, COL.ex, pnt);
        else if (root === 'none') h += '<line x1="' + f2(n0 - 2) + '" y1="40" x2="' + f2(n1 + 2) + '" y2="40" stroke="#94a3b8" stroke-dasharray="2 2"/>';
        if (root === 'nat' && ex.core && !v.core && !ex.crown) h += rect(15 - Math.min(11, nw - 2) / 2, 19, Math.min(11, nw - 2), 24, 3, COL.ex);
        // терапия — на своей коронке
        if (root === 'nat' && !ex.crown) {
          const fw = Math.min(11, nw - 2);
          if (v.fill) h += rect(15 - fw / 2, 12, fw, 10, 3, COL.fill);
          if (v.car) h += '<circle cx="' + (v.fill ? f2(15 + fw / 2 - 1.5) : 15) + '" cy="' + (v.fill ? 23 : 17) + '" r="' + (nw < 12 ? 3.3 : 3.8) + '" fill="' + COL.car + '"' + (v.car === 'sec' ? ' stroke="' + COL.fill[1] + '" stroke-width="1.6"' : '') + '/>';
          if (v.pulp) h += '<circle cx="15" cy="33" r="3" fill="' + COL.pulp + '" stroke="#7f1d1d" stroke-width="0.8"/>';
        }
      }
      // культевая вкладка: штыри в корни + культя (под коронкой)
      if (v.core && root !== 'impl') {
        const c = COL[v.core] || COL.metal, ids = (v.coreRoots && v.coreRoots.length ? v.coreRoots : [defRoot(t)]);
        if (root === 'nat') ids.forEach((id) => { const x = g.roots.find((y) => y.id === id); if (x) h += stick(pinPath(x), c, 2.4); });
        const sw = Math.min(11, nw - 2);
        h += rect(15 - sw / 2, 19, sw, 24, 3, c);
      }
      if (pm && (pm.k === 'crown' || pm.k === 'pont')) {
        const gg = pm.g || 'zr', c = COL[gg] || COL.zr, isP = pm.k === 'pont';
        h += P(g.crown, c, (isP ? pnt : big) + (v.core && !isP ? ' fill-opacity=".55"' : ''));
        if (gg === 'mk') h += '<path d="' + g.crown + '" fill="none" stroke="#475569" stroke-width="1.5" transform="translate(15 ' + (isP ? 36 : 40) + ') scale(.84 .86) translate(-15 -40)"/>';
      }
      if (pm && pm.k === 'ven') {
        const id = 'sqtdv' + (++CLIP);
        h += '<clipPath id="' + id + '"><rect x="-10" y="0" width="50" height="23"/></clipPath>' + P(g.crown, COL.em, big + ' clip-path="url(#' + id + ')"');
      }
      if (pm && pm.k === 'inl') { const iw = Math.min(12, nw - 3); h += rect(15 - iw / 2, 9, iw, 15, 3, COL.em); }
      if (v.gum) h += '<rect x="' + f2(n0 - 2) + '" y="37" width="' + f2(nw + 4) + '" height="6" rx="3" fill="' + COL.gum + '"/>';
      if (v.temp) h += '<path d="' + g.crown + '" fill="none" stroke="' + COL.temp + '" stroke-width="1.4" stroke-dasharray="3 2" transform="translate(15 40) scale(1.22 1.14) translate(-15 -40)"/>';
    }
    // зоны корней: клик по корню — статус только на этот корень (formula.js)
    if (o.zones && own && g.roots.length > 1) {
      const loc = g.roots.slice().sort((a, b) => a.apex[0] - b.apex[0]), n = loc.length, zw = W / n;
      loc.forEach((x, i) => {
        h += '<g class="orz" ' + o.zones + '="' + x.id + '"><title>' + ROOT_NAME[x.id] + ' корень</title><path class="orh" d="' + x.path + '"/>' +
          '<rect x="' + f2(x0 + i * zw) + '" y="44" width="' + f2(zw) + '" height="50" fill="transparent"/></g>';
      });
    }
    if (v.take) h += '<g stroke="' + COL.red + '" stroke-width="2.2" stroke-linecap="round"><line x1="' + (x0 + W - 9) + '" y1="3" x2="' + (x0 + W - 2) + '" y2="10"/><line x1="' + (x0 + W - 2) + '" y1="3" x2="' + (x0 + W - 9) + '" y2="10"/></g>';
    if (v.chg) h += '<circle cx="' + (x0 + 4.5) + '" cy="4.5" r="3" fill="#4f46e5" stroke="#fff" stroke-width="1"/>';
    return h;
  }

  /* ---------------- вся формула ---------------- */
  const MID = 8, PAD = 4, UY = 96, LY = 118;
  const cx = (J, t) => { const s = SEQ[J], i = s.indexOf(t); let x = PAD + (i >= 8 ? MID : 0); for (let k = 0; k < i; k++) x += cw(s[k]); return x; };
  const W = PAD * 2 + MID + SEQ.U.reduce((a, t) => a + cw(t), 0);
  const MIDX = PAD + SEQ.U.slice(0, 8).reduce((a, t) => a + cw(t), 0) + MID / 2;
  // клетка → рисунок: квадранты 2 и 3 отражены по горизонтали (медиальная сторона — к центру), верх — по вертикали
  function tf(J, t, X) {
    const flip = t[0] === '2' || t[0] === '3', w = cw(t);
    return 'translate(' + (flip ? X + (w + 30) / 2 : X + (w - 30) / 2) + ',' + (J === 'U' ? UY : LY) + ') scale(' + (flip ? -1 : 1) + ',' + (J === 'U' ? -1 : 1) + ')';
  }
  // o: { view(t), linked(a,b), linkBtn(a,b), bandAll(J), bar(J) → [зубы], anchor, attr, linkAttr, cls, labels(t), roots(t) → зоны корней, rootAttr }
  function map(o) {
    const attr = o.attr || 'data-ot', lattr = o.linkAttr || 'data-olk', rattr = o.rootAttr || 'data-or';
    let h = '';
    ['U', 'L'].forEach((J) => {
      const band = o.bandAll && o.bandAll(J);
      const ly = J === 'U' ? UY - 23 : LY + 23;
      SEQ[J].forEach((t, i) => {
        const n = SEQ[J][i + 1]; if (!n) return;
        const x1 = cx(J, t) + cw(t) - 4, x2 = cx(J, n) + 4;
        if (band || (o.linked && o.linked(t, n))) h += '<rect x="' + x1 + '" y="' + (ly - 3) + '" width="' + (x2 - x1) + '" height="6" rx="2" fill="#94a3b8"/>';
      });
      SEQ[J].forEach((t) => {
        const X = cx(J, t);
        h += '<g class="ot' + (o.anchor === t ? ' anc' : '') + (o.sel && o.sel(t) ? ' sel' : '') + (o.gcls ? ' ' + (o.gcls(t) || '') : '') + '" ' + attr + '="' + t + '"><rect class="otb" x="' + X + '" y="' + (J === 'U' ? 4 : LY) + '" width="' + cw(t) + '" height="92" rx="5"/>' +
          '<g transform="' + tf(J, t, X) + '">' + tooth(o.view(t), t, o.roots && o.roots(t) ? { zones: rattr } : null) + '</g></g>';
      });
      if (o.linkBtn && !band) SEQ[J].forEach((t, i) => {
        const n = SEQ[J][i + 1]; if (!n || !o.linkBtn(t, n)) return;
        const on = !!(o.linked && o.linked(t, n)), X = (cx(J, t) + cw(t) + cx(J, n)) / 2;
        h += '<circle class="olk" ' + lattr + '="' + lk(t, n) + '" cx="' + X + '" cy="' + ly + '" r="5.5" fill="' + (on ? '#4f46e5' : '#fff') + '" stroke="' + (on ? '#3730a3' : '#94a3b8') + '" stroke-width="1.2"' + (on ? '' : ' stroke-dasharray="2 1.5"') + '><title>' + (on ? 'Разъединить' : 'Соединить') + '</title></circle>';
      });
      const it = o.bar ? o.bar(J) : null;
      if (it && it.length > 1) {
        const xs = it.map((t) => cx(J, t) + cw(t) / 2), y = J === 'U' ? UY - 46 : LY + 42;
        h += '<rect x="' + (Math.min(...xs) - 7) + '" y="' + y + '" width="' + (Math.max(...xs) - Math.min(...xs) + 14) + '" height="5" rx="2" fill="#64748b" stroke="#334155" stroke-width="1"/>';
      }
    });
    let nums = '';
    ['U', 'L'].forEach((J) => SEQ[J].forEach((t) => {
      const lb = o.labels ? o.labels(t) : '', X = cx(J, t) + cw(t) / 2;
      nums += '<text x="' + X + '" y="' + (J === 'U' ? 105 : 115) + '" class="otn" text-anchor="middle">' + t + '</text>';
      if (lb) nums += '<text x="' + X + '" y="' + (J === 'U' ? -1 : LY + 106) + '" class="otl" text-anchor="middle">' + lb + '</text>';
    }));
    const top = o.labels ? -14 : -2, hgt = LY + 96 + (o.labels ? 26 : 0);
    return '<svg class="' + (o.cls || 'omap') + '" viewBox="0 ' + top + ' ' + W + ' ' + hgt + '" width="100%" xmlns="http://www.w3.org/2000/svg">' +
      '<line x1="' + MIDX + '" y1="2" x2="' + MIDX + '" y2="' + (LY + 92) + '" stroke="#cbd5e1" stroke-width="1.5"/>' + h + nums + '</svg>';
  }

  // цвет материала для легенды: [группа, подпись]
  const LEGEND = [['zr', 'цирконий'], ['em', 'керамика'], ['mk', 'МК'], ['metal', 'металл'], ['comp', 'композит'], ['ex', 'есть по формуле']];
  // CSS схемы (общий для всех вкладок; классы .omap / .otn / .otl; .orz — зона корня)
  const CSS = `
  .omap{display:block;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;user-select:none;-webkit-user-select:none;touch-action:none}
  .omap .ot{cursor:pointer} .omap .otb{fill:transparent} .omap .ot:hover .otb{fill:#eef2ff} .omap .ot.anc .otb{fill:#c7d2fe} .omap .ot.sel .otb{fill:#e0e7ff}
  .omap .orh{fill:#6366f1;fill-opacity:0;stroke:#4f46e5;stroke-opacity:0;stroke-width:1.2;stroke-dasharray:2.5 1.5;pointer-events:none}
  .omap .orz:hover .orh{fill-opacity:.3;stroke-opacity:1}
  .omap .otn{font-size:9.5px;fill:#64748b;font-weight:700;font-family:inherit} .omap .otl{font-size:10.5px;fill:#1e293b;font-weight:800;font-family:inherit} .omap .olk{cursor:pointer}
  `;

  globalThis.SQNSMZ_TEETH = { SEQ, jawOf, fmt, lk, COL, SUP_C, tooth, map, LEGEND, CSS, cw, rootsOf, defRoot, canalRoot, canonRoots, ROOT_NAME, ROOT_SHORT };
})();
