/* SQNS · Помощник медзаписи — ОБЩАЯ СХЕМА ЗУБОВ (рисунок).
 * Одна и та же картинка зуба для ортопедии (ortho.js), «Первичного приёма» (formula.js), плана и печати —
 * врачи привыкают к одной схеме. Модуль только рисует: что изображать, решает вызывающий код.
 *
 * Зуб описывается «видом» v (все поля необязательны):
 *   root  nat | none | impl | frag          — свой корень / нет зуба / имплантат / корень без коронки (R)
 *   sup   tb | mu | zab | ind | ball        — супраструктура на имплантате
 *   base  true                               — розовый базис съёмного протеза; acTooth — искусственный зуб протеза
 *   lossFix 'zr' | 'ac'                      — зуб полного несъёмного протеза
 *   ex    { crown, pont, core, post }        — уже стоит по формуле (серым)
 *   perm  { k: crown|pont|ven|inl, g }       — постоянная конструкция, g — группа цвета материала
 *   core  g                                  — культевая вкладка (цвет)
 *   post  fib | met | gen                    — штифт в канале (стекловолоконный / металлический / вид не указан)
 *   temp, gum, take                          — временная (пунктир), керам. десна, «снять» (красный крестик)
 *   car   true | 'sec'                       — кариес (вторичный — с ободком)
 *   fill, endo, pulp, perio                  — пломба, каналы запломбированы, пульпит, периодонтит
 *   chg   true                               — зуб изменён (точка)
 * Локальные координаты: коронка сверху (y 6–40), корень снизу (40–90); верхняя челюсть отражается.
 * Цвета подобраны так, чтобы различаться и в оттенках серого (ч/б принтер).
 */
(function () {
  'use strict';
  const r = (a, n, d) => Array.from({ length: n }, (_, i) => String(a + d * i));
  const SEQ = { U: r(18, 8, -1).concat(r(21, 8, 1)), L: r(48, 8, -1).concat(r(31, 8, 1)) };
  const jawOf = (t) => (/^[12]/.test(t) ? 'U' : 'L');
  const fmt = (t) => t[0] + '.' + t[1];
  const lk = (a, b) => { const s = SEQ[jawOf(a)]; return s.indexOf(a) < s.indexOf(b) ? a + '-' + b : b + '-' + a; };

  // [заливка, контур]
  const COL = {
    nat: ['#ffffff', '#cbd5e1'], zr: ['#ecd194', '#ad8532'], em: ['#fcf5e2', '#cfb57a'], mk: ['#f7f1e6', '#a8a29e'],
    metal: ['#6b7280', '#374151'], comp: ['#d49558', '#97602c'], ex: ['#e5e7eb', '#9ca3af'], impl: ['#cbd5e1', '#64748b'],
    plast: ['#fde2c8', '#c2864d'], stamp: ['#9ca3af', '#4b5563'],
    base: ['#fbcfe0', '#e879a6'], gum: '#f4a7b9', temp: '#475569', red: '#dc2626', ac: ['#ffffff', '#94a3b8'],
    fill: ['#bfdbfe', '#1d4ed8'], car: '#7c2d12', endo: '#ea580c', pulp: '#dc2626', perio: '#b91c1c',
    postMet: ['#374151', '#111827'], postFib: ['#fefce8', '#57534e'], postGen: ['#9ca3af', '#4b5563'],
  };
  const SUP_C = { tb: '#94a3b8', mu: '#475569', zab: COL.zr[0], bar: '#64748b', ind: '#94a3b8' };
  const rect = (x, y, w, h, rx, c, extra) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + rx + '" fill="' + c[0] + '" stroke="' + c[1] + '" stroke-width="1.2"' + (extra || '') + '/>';
  const metalLayer = (y, h) => '<rect x="6.5" y="' + y + '" width="17" height="' + h + '" rx="5" fill="none" stroke="#475569" stroke-width="1.6"/>';
  const ROOT = 'M9 40 L12 83 Q15 90 18 83 L21 40 Z';

  function tooth(v) {
    v = v || {};
    let h = '';
    const root = v.root || 'nat', pm = v.perm, ex = v.ex || {};
    if (v.base) h += '<rect x="0" y="30" width="30" height="14" fill="' + COL.base[0] + '"/><line x1="0" y1="30" x2="30" y2="30" stroke="' + COL.base[1] + '"/><line x1="0" y1="44" x2="30" y2="44" stroke="' + COL.base[1] + '"/>';
    if ((root === 'nat' || root === 'frag') && !v.lossFix && !v.acTooth) h += '<path d="' + ROOT + '" fill="#fff" stroke="#94a3b8" stroke-width="1.2"/>';
    if (root === 'impl') {
      h += rect(11, 50, 8, 36, 3, COL.impl);
      for (let y = 55; y < 84; y += 6) h += '<line x1="11" y1="' + y + '" x2="19" y2="' + (y + 2.5) + '" stroke="#64748b" stroke-width="1"/>';
      if (v.sup === 'ball') h += '<circle cx="15" cy="44" r="5" fill="#94a3b8" stroke="#475569" stroke-width="1"/>';
      else if (v.sup) h += '<rect x="11.5" y="38" width="7" height="12" rx="1.5" fill="' + (SUP_C[v.sup] || '#94a3b8') + '" stroke="#475569" stroke-width="1"/>';
    }
    // каналы: эндо, штифт (под коронкой)
    if (root === 'nat' || root === 'frag') {
      if (v.endo) h += '<path d="M15 44 L15 84" stroke="' + COL.endo + '" stroke-width="2.4" stroke-linecap="round"/>';
      if (v.post && !v.core) {
        const c = v.post === 'met' ? COL.postMet : v.post === 'fib' ? COL.postFib : COL.postGen;
        h += rect(13.2, 26, 3.6, 40, 1.6, c);
      } else if (ex.post && !v.core) h += rect(13.2, 26, 3.6, 40, 1.6, COL.ex);
      if (v.perio) h += '<circle cx="15" cy="88" r="4.6" fill="none" stroke="' + COL.perio + '" stroke-width="1.8"/><circle cx="15" cy="88" r="1.6" fill="' + COL.perio + '"/>';
    }
    if (v.lossFix) {
      const c = v.lossFix === 'zr' ? COL.zr : COL.ac;
      h += '<rect x="0" y="34" width="30" height="8" fill="' + (v.lossFix === 'zr' ? '#f3c6d2' : COL.gum) + '"/>' + rect(3, 6, 24, 30, 7, c);
    } else if (v.acTooth) {
      h += rect(5, 8, 20, 26, 6, COL.ac);
    } else if (root === 'frag') {
      // корень без коронки: рваный край
      h += '<path d="M8 40 L10.5 35 L13 39 L15.5 33.5 L18 38.5 L20.5 34.5 L22 40" fill="none" stroke="#64748b" stroke-width="1.4" stroke-linejoin="round"/>';
    } else {
      if (!pm || pm.k === 'ven' || pm.k === 'inl') {
        if (root === 'nat') h += ex.crown ? rect(3, 6, 24, 34, 7, COL.ex) : rect(4, 8, 22, 32, 7, COL.nat);
        else if (root === 'none' && ex.pont) h += rect(3, 10, 24, 26, 11, COL.ex);
        else if (root === 'none') h += '<line x1="4" y1="40" x2="26" y2="40" stroke="#94a3b8" stroke-dasharray="2 2"/>';
        if (root === 'nat' && ex.core && !v.core && !ex.crown) h += rect(9, 22, 12, 20, 3, COL.ex);
        // терапия — на своей коронке
        if (root === 'nat' && !ex.crown) {
          if (v.fill) h += rect(8.5, 11, 13, 11, 3, COL.fill);
          if (v.car) h += '<circle cx="' + (v.fill ? 19.5 : 15) + '" cy="' + (v.fill ? 23 : 17) + '" r="4.2" fill="' + COL.car + '"' + (v.car === 'sec' ? ' stroke="' + COL.fill[1] + '" stroke-width="1.6"' : '') + '/>';
          if (v.pulp) h += '<circle cx="15" cy="32" r="3.3" fill="' + COL.pulp + '" stroke="#7f1d1d" stroke-width="0.8"/>';
        }
      }
      if (pm && (pm.k === 'crown' || pm.k === 'pont')) {
        const g = pm.g || 'zr', c = COL[g] || COL.zr, pnt = pm.k === 'pont';
        h += pnt ? rect(3, 10, 24, 26, 11, c) + (g === 'mk' ? metalLayer(14, 18) : '') : rect(3, 6, 24, 34, 7, c) + (g === 'mk' ? metalLayer(10, 27) : '');
      }
      if (pm && pm.k === 'ven') h += rect(3, 5, 24, 16, 5, COL.em);
      if (pm && pm.k === 'inl') h += rect(9, 9, 12, 15, 3, COL.em);
      if (v.core) h += rect(13.5, 40, 3, 30, 1.5, COL[v.core] || COL.metal) + rect(9, 20, 12, 22, 3, COL[v.core] || COL.metal);
      if (v.gum) h += '<rect x="3" y="37" width="24" height="6" rx="3" fill="' + COL.gum + '"/>';
      if (v.temp) h += '<rect x="1" y="2" width="28" height="42" rx="8" fill="none" stroke="' + COL.temp + '" stroke-width="1.5" stroke-dasharray="3.5 2.5"/>';
    }
    if (v.take) h += '<g stroke="' + COL.red + '" stroke-width="2.2" stroke-linecap="round"><line x1="21" y1="3" x2="28" y2="10"/><line x1="28" y1="3" x2="21" y2="10"/></g>';
    if (v.chg) h += '<circle cx="4.5" cy="4.5" r="3" fill="#4f46e5" stroke="#fff" stroke-width="1"/>';
    return h;
  }

  /* ---------------- вся формула ---------------- */
  const CELL = 30, MID = 8, PAD = 4, UY = 96, LY = 118;
  const cx = (J, t) => { const i = SEQ[J].indexOf(t); return PAD + i * CELL + (i >= 8 ? MID : 0); };
  const W = PAD * 2 + CELL * 16 + MID;
  // o: { view(t), linked(a,b), linkBtn(a,b), bandAll(J), bar(J) → [зубы], anchor, attr, linkAttr, cls, labels(t) }
  function map(o) {
    const attr = o.attr || 'data-ot', lattr = o.linkAttr || 'data-olk';
    let h = '';
    ['U', 'L'].forEach((J) => {
      const band = o.bandAll && o.bandAll(J);
      const ly = J === 'U' ? UY - 23 : LY + 23;
      SEQ[J].forEach((t, i) => {
        const n = SEQ[J][i + 1]; if (!n) return;
        const x1 = cx(J, t) + CELL - 4, x2 = cx(J, n) + 4;
        if (band || (o.linked && o.linked(t, n))) h += '<rect x="' + x1 + '" y="' + (ly - 3) + '" width="' + (x2 - x1) + '" height="6" rx="2" fill="#94a3b8"/>';
      });
      SEQ[J].forEach((t) => {
        const X = cx(J, t);
        const tf = J === 'U' ? 'translate(' + X + ',' + UY + ') scale(1,-1)' : 'translate(' + X + ',' + LY + ')';
        h += '<g class="ot' + (o.anchor === t ? ' anc' : '') + (o.sel && o.sel(t) ? ' sel' : '') + '" ' + attr + '="' + t + '"><rect class="otb" x="' + X + '" y="' + (J === 'U' ? 4 : LY) + '" width="' + CELL + '" height="92" rx="5"/>' +
          '<g transform="' + tf + '">' + tooth(o.view(t)) + '</g></g>';
      });
      if (o.linkBtn && !band) SEQ[J].forEach((t, i) => {
        const n = SEQ[J][i + 1]; if (!n || !o.linkBtn(t, n)) return;
        const on = !!(o.linked && o.linked(t, n)), X = (cx(J, t) + CELL + cx(J, n)) / 2;
        h += '<circle class="olk" ' + lattr + '="' + lk(t, n) + '" cx="' + X + '" cy="' + ly + '" r="5.5" fill="' + (on ? '#4f46e5' : '#fff') + '" stroke="' + (on ? '#3730a3' : '#94a3b8') + '" stroke-width="1.2"' + (on ? '' : ' stroke-dasharray="2 1.5"') + '><title>' + (on ? 'Разъединить' : 'Соединить') + '</title></circle>';
      });
      const it = o.bar ? o.bar(J) : null;
      if (it && it.length > 1) {
        const xs = it.map((t) => cx(J, t)), y = J === 'U' ? UY - 46 : LY + 42;
        h += '<rect x="' + (Math.min(...xs) + 8) + '" y="' + y + '" width="' + (Math.max(...xs) - Math.min(...xs) + 14) + '" height="5" rx="2" fill="#64748b" stroke="#334155" stroke-width="1"/>';
      }
    });
    let nums = '';
    ['U', 'L'].forEach((J) => SEQ[J].forEach((t) => {
      const lb = o.labels ? o.labels(t) : '';
      nums += '<text x="' + (cx(J, t) + 15) + '" y="' + (J === 'U' ? 105 : 115) + '" class="otn" text-anchor="middle">' + t + '</text>';
      if (lb) nums += '<text x="' + (cx(J, t) + 15) + '" y="' + (J === 'U' ? -1 : LY + 106) + '" class="otl" text-anchor="middle">' + lb + '</text>';
    }));
    const top = o.labels ? -14 : -2, hgt = LY + 96 + (o.labels ? 26 : 0);
    return '<svg class="' + (o.cls || 'omap') + '" viewBox="0 ' + top + ' ' + W + ' ' + hgt + '" width="100%" xmlns="http://www.w3.org/2000/svg">' +
      '<line x1="' + (PAD + CELL * 8 + MID / 2) + '" y1="2" x2="' + (PAD + CELL * 8 + MID / 2) + '" y2="' + (LY + 92) + '" stroke="#cbd5e1" stroke-width="1.5"/>' + h + nums + '</svg>';
  }

  // цвет материала для легенды: [группа, подпись]
  const LEGEND = [['zr', 'цирконий'], ['em', 'керамика'], ['mk', 'МК'], ['metal', 'металл'], ['comp', 'композит'], ['ex', 'есть по формуле']];
  // CSS схемы (общий для всех вкладок; классы .omap / .otn / .otl)
  const CSS = `
  .omap{display:block;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;user-select:none;-webkit-user-select:none;touch-action:none}
  .omap .ot{cursor:pointer} .omap .otb{fill:transparent} .omap .ot:hover .otb{fill:#eef2ff} .omap .ot.anc .otb{fill:#c7d2fe} .omap .ot.sel .otb{fill:#e0e7ff}
  .omap .otn{font-size:9.5px;fill:#64748b;font-weight:700;font-family:inherit} .omap .otl{font-size:10.5px;fill:#1e293b;font-weight:800;font-family:inherit} .omap .olk{cursor:pointer}
  `;

  globalThis.SQNSMZ_TEETH = { SEQ, jawOf, fmt, lk, COL, SUP_C, tooth, map, LEGEND, CSS };
})();
