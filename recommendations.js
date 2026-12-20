/* SQNS · Помощник медзаписи — РЕКОМЕНДАЦИИ ПАЦИЕНТУ.
 * Единый каталог с сервером ОМЕГА (/api/server/v1/recommendations через мост gcal-server.js).
 * В локальном режиме или при сбое связи использует встроенный каталог и локальные правки клиники.
 * Поддерживает фиксированные шаблоны (сразу печать) и конструируемые (surg_rx),
 * печать A4 / A5 (HP 4103dw Лоток 1), копирование PNG в буфер для мессенджеров (Ctrl+V),
 * скачивание PDF и двустороннюю связь назначений с дневником текущего визита.
 */
(function () {
  'use strict';

  const LOCAL_CLINIC_KEY = 'sqnsmz.recClinic';
  const SERVER_KEY = 'sqnsmz.serverAddresses';

  const FALLBACK_CATALOG = {
    catalogVersion: 1,
    clinicRev: 0,
    clinicUpdatedAt: null,
    categories: [
      { id: 'ther', title: 'Терапия', order: 1 },
      { id: 'surg', title: 'Хирургия', order: 2 },
      { id: 'ortho', title: 'Ортопедия', order: 3 },
    ],
    builders: {
      surg_rx: {
        id: 'surg_rx',
        title: 'Назначения после хирургического вмешательства',
        masterToggleLabel: 'Назначения препаратов',
        groups: [
          {
            id: 'abx',
            title: 'Антибиотики',
            multi: true,
            items: [
              { id: 'amx500', label: 'Амоксиклав 500 мг + 125 мг', dose: '1 таб.', perDay: 2, days: 5, timing: 'после еды', allergyTags: ['pen'], allowPrn: false },
              { id: 'amx875', label: 'Амоксиклав 875 мг + 125 мг', dose: '1 таб.', perDay: 2, days: 5, timing: 'после еды', allergyTags: ['pen'], allowPrn: false },
              { id: 'cif', label: 'Цифран СТ 500 мг', dose: '1 таб.', perDay: 2, days: 5, timing: 'после еды', allergyTags: [], allowPrn: false },
              { id: 'azitro', label: 'Азитромицин 500 мг', dose: '1 таб.', perDay: 1, days: 3, timing: 'до еды', allergyTags: [], allowPrn: false },
            ],
          },
          {
            id: 'pain',
            title: 'Обезболивающие',
            multi: true,
            items: [
              { id: 'nimesil', label: 'Нимесил 100 мг', dose: '1 пакетик', perDay: 0, days: 3, timing: 'при болях после еды', allergyTags: ['nsaid'], allowPrn: true },
              { id: 'naise', label: 'Найз 100 мг', dose: '1 таб.', perDay: 0, days: 3, timing: 'при болях после еды', allergyTags: ['nsaid'], allowPrn: true },
              { id: 'nurofen', label: 'Нурофен 400 мг', dose: '1 таб.', perDay: 0, days: 3, timing: 'при болях после еды', allergyTags: ['nsaid'], allowPrn: true },
              { id: 'ketorol', label: 'Кеторол Экспресс 10 мг', dose: '1 таб.', perDay: 0, days: 3, timing: 'при сильных болях', allergyTags: ['nsaid'], allowPrn: true },
            ],
          },
          {
            id: 'antihistamine',
            title: 'Антигистаминные',
            multi: true,
            items: [
              { id: 'cetrin', label: 'Цетрин 10 мг', dose: '1 таб.', perDay: 1, days: 5, timing: 'на ночь', allergyTags: [], allowPrn: false },
              { id: 'zodak', label: 'Зодак 10 мг', dose: '1 таб.', perDay: 1, days: 5, timing: 'на ночь', allergyTags: [], allowPrn: false },
              { id: 'suprastin', label: 'Супрастин 25 мг', dose: '1 таб.', perDay: 1, days: 5, timing: 'на ночь', allergyTags: [], allowPrn: false },
            ],
          },
          {
            id: 'rinse',
            title: 'Антисептические ванночки',
            multi: true,
            items: [
              { id: 'chx005', label: 'Хлоргексидин 0,05%', dose: 'ротовые ванночки', perDay: 3, days: 7, timing: 'после еды, не полоскать активно', allergyTags: [], allowPrn: false },
              { id: 'miramistin', label: 'Мирамистин 0,01%', dose: 'ротовые ванночки', perDay: 3, days: 7, timing: 'после еды', allergyTags: [], allowPrn: false },
              { id: 'rotokan', label: 'Ротокан', dose: '1 ч. л. на стакан воды', perDay: 3, days: 7, timing: 'ротовые ванночки после еды', allergyTags: [], allowPrn: false },
            ],
          },
          {
            id: 'vitamins',
            title: 'Витамины и дополнительно',
            multi: true,
            items: [
              { id: 'probiotic', label: 'Пробиотик (Линекс Форте / Бак-Сет)', dose: '1 капс.', perDay: 1, days: 10, timing: 'во время еды', allergyTags: [], allowPrn: false },
              { id: 'vit_d3', label: 'Витамин D3 2000 МЕ', dose: '1 капс.', perDay: 1, days: 30, timing: 'утром после еды', allergyTags: [], allowPrn: false },
              { id: 'vit_c', label: 'Витамин C 500 мг', dose: '1 таб.', perDay: 1, days: 10, timing: 'после еды', allergyTags: [], allowPrn: false },
              { id: 'calc_d3', label: 'Кальций-Д3 Никомед', dose: '1 таб.', perDay: 2, days: 30, timing: 'после еды', allergyTags: [], allowPrn: false },
            ],
          },
        ],
        followUp: { label: 'Контрольный осмотр / снятие швов', defaultDays: 10, minDays: 1, maxDays: 60 },
        noteMaxLength: 1000,
      },
    },
    templates: [
      {
        id: 'hygiene_home',
        category: 'ther',
        title: 'Гигиена полости рта',
        shortTitle: 'Гигиена',
        order: 10,
        builderId: null,
        builderDefaults: null,
        printFormat: 'a4',
        defaultPrintFormat: 'a4',
        mobileVariant: 'illustrated',
        mobileAsset: null,
        visitScenarios: [{ scenario: 'hygiene', priority: 10 }],
        defaultPrintText:
          '## Ежедневный уход (тестовый шаблон)\n' +
          '- Чистите зубы **2 раза в день** мягкой или средней щёткой не менее 2 минут.\n' +
          '- Используйте зубную нить или межзубные ёршики **1 раз в день** перед сном.\n' +
          '- При наличии коронок, мостов или имплантатов применяйте ирригатор.\n\n' +
          '## После профессиональной гигиены\n' +
          '- В первые **24 часа** воздержитесь от красящих напитков и продуктов (кофе, крепкий чай, ягоды, красное вино).\n' +
          '- Замените зубную щётку на новую.\n\n' +
          '! При сохранении выраженной чувствительности более 3 дней свяжитесь с клиникой.',
      },
      {
        id: 'post_implant',
        category: 'surg',
        title: 'Рекомендации после имплантации',
        shortTitle: 'Имплантация',
        order: 10,
        builderId: 'surg_rx',
        builderDefaults: {
          enabled: true,
          groups: {
            abx: { enabled: true, items: [{ id: 'amx875', perDay: 2, days: 5, timing: 'после еды' }] },
            pain: { enabled: true, items: [{ id: 'nimesil', perDay: 0, days: 3, timing: 'при болях после еды' }] },
            antihistamine: { enabled: true, items: [{ id: 'cetrin', perDay: 1, days: 5, timing: 'на ночь' }] },
            rinse: { enabled: true, items: [{ id: 'chx005', perDay: 3, days: 7, timing: 'после еды, не полоскать активно' }] },
            vitamins: { enabled: false, items: [] },
          },
          followUp: { enabled: false, days: 10 },
          note: '',
        },
        printFormat: 'a4',
        defaultPrintFormat: 'a4',
        mobileVariant: 'structured',
        mobileAsset: null,
        visitScenarios: [
          { scenario: 'implant', priority: 30 },
          { scenario: 'sinus', priority: 40 },
          { scenario: 'nkr', priority: 35 },
        ],
        defaultPrintText:
          '## Первые 2–3 часа (тестовый шаблон)\n' +
          '- Не принимать пищу **2–3 часа** до окончания действия анестезии.\n' +
          '- Прикладывать холод к щеке через салфетку на **10–15 минут** с перерывами 20–30 минут.\n\n' +
          '## В течение 7–10 дней\n' +
          '- Соблюдать щадящую диету: мягкая, тёплая (не горячая) пища, жевать на противоположной стороне.\n' +
          '- Исключить баню, сауну, горячую ванну, интенсивные физические нагрузки и алкоголь.\n' +
          '- Не полоскать рот активно — делать только аккуратные **ротовые ванночки**.\n' +
          '- Чистить зубы аккуратно, обходя область операции и швов.\n\n' +
          '! При усилении отёка после 3-х суток, температуре выше 38 °C или сильном кровотечении свяжитесь с клиникой.',
      },
      {
        id: 'post_extraction',
        category: 'surg',
        title: 'Рекомендации после удаления зуба',
        shortTitle: 'Удаление зуба',
        order: 20,
        builderId: 'surg_rx',
        builderDefaults: {
          enabled: true,
          groups: {
            abx: { enabled: false, items: [] },
            pain: { enabled: true, items: [{ id: 'nimesil', perDay: 0, days: 3, timing: 'при болях после еды' }] },
            antihistamine: { enabled: false, items: [] },
            rinse: { enabled: true, items: [{ id: 'chx005', perDay: 3, days: 7, timing: 'после еды, не полоскать активно' }] },
            vitamins: { enabled: false, items: [] },
          },
          followUp: { enabled: false, days: 7 },
          note: '',
        },
        printFormat: 'a5',
        defaultPrintFormat: 'a5',
        mobileVariant: 'structured',
        mobileAsset: null,
        visitScenarios: [{ scenario: 'extraction', priority: 20 }],
        defaultPrintText:
          '## После удаления зуба (тестовый шаблон)\n' +
          '- Марлевый тампон убрать через **20 минут**.\n' +
          '- Не есть **2 часа**; в первые сутки избегать горячего, острого и твёрдого.\n' +
          '- Не полоскать рот активно и не трогать лунку языком.\n' +
          '- В первые 3 дня исключить баню, сауну, алкоголь и тяжёлые нагрузки.\n\n' +
          '! При сильной боли, температуре выше 38 °C или длительном кровотечении обратитесь в клинику.',
      },
    ],
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const cssStr = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ') + '"';
  const daysWord = (n) => {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return 'дней';
    if (b === 1) return 'день';
    if (b >= 2 && b <= 4) return 'дня';
    return 'дней';
  };
  const timesWord = (n) => {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return 'раз в день';
    if (b >= 2 && b <= 4) return 'раза в день';
    return 'раз в день';
  };

  /* ---------------- каталог и связь с сервером ---------------- */
  let serverCatalog = null;
  let serverCatalogAddress = '';
  let reading = null;
  let onCatalogChange = null;

  function serverAddress() {
    try {
      const cfg = JSON.parse(localStorage.getItem(SERVER_KEY) || 'null');
      return cfg?.instance && (cfg.local || cfg.external) ? JSON.stringify(cfg) : '';
    } catch { return ''; }
  }
  function readLocalClinic() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LOCAL_CLINIC_KEY) || 'null');
      return parsed && typeof parsed === 'object' && parsed.templates && typeof parsed.templates === 'object' ? parsed : { templates: {} };
    } catch { return { templates: {} }; }
  }
  function writeLocalClinic(ov) {
    try { localStorage.setItem(LOCAL_CLINIC_KEY, JSON.stringify(ov && ov.templates ? ov : { templates: {} })); } catch {}
  }

  function mergeFallbackWithLocal() {
    const ov = readLocalClinic();
    const tpls = FALLBACK_CATALOG.templates.map((t) => {
      const o = ov.templates?.[t.id] || {};
      const textOverridden = typeof o.printText === 'string' && o.printText.trim() !== '' && o.printText !== t.defaultPrintText;
      const formatOverridden = (o.printFormat === 'a4' || o.printFormat === 'a5') && o.printFormat !== t.defaultPrintFormat;
      return {
        ...clone(t),
        printText: textOverridden ? o.printText : t.defaultPrintText,
        printFormat: formatOverridden ? o.printFormat : t.defaultPrintFormat,
        hidden: o.hidden === true,
        textOverridden,
        formatOverridden,
      };
    });
    return {
      ...clone(FALLBACK_CATALOG),
      templates: tpls,
      overrides: clone(ov),
    };
  }

  function getCatalog() {
    if (serverCatalog && serverCatalogAddress === serverAddress()) return serverCatalog;
    return mergeFallbackWithLocal();
  }
  function getTemplate(id, includeHidden = false) {
    const cat = getCatalog();
    const tpl = (cat.templates || []).find((t) => t.id === id) || null;
    if (!tpl) return null;
    if (tpl.hidden && !includeHidden) return null;
    return tpl;
  }
  function templateTitle(id) {
    return getTemplate(id, true)?.title || id;
  }

  function bridge(op, fields, timeout = 15000) {
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const finish = (result) => {
        clearTimeout(timer);
        if (typeof window !== 'undefined') window.removeEventListener('message', receive);
        resolve(result);
      };
      const receive = (event) => {
        const reply = event.data;
        if (event.origin === location.origin && reply?.sqnsgc === 'a' && reply.id === id) finish(reply);
      };
      const timer = setTimeout(() => finish({ ok: false, code: 'timeout', error: 'Мост рекомендаций не ответил.' }), timeout);
      window.addEventListener('message', receive);
      window.postMessage({ sqnsgc: 'q', id, op, ...(fields || {}) }, location.origin);
    });
  }

  function acceptCatalog(addr, data) {
    if (!data || !Array.isArray(data.templates) || serverAddress() !== addr) return;
    serverCatalog = data;
    serverCatalogAddress = addr;
    if (typeof onCatalogChange === 'function') {
      try { onCatalogChange(); } catch {}
    }
  }

  function refresh() {
    const addr = serverAddress();
    if (!addr) { serverCatalog = null; serverCatalogAddress = ''; return Promise.resolve(null); }
    if (reading?.addr === addr) return reading.promise;
    const promise = (async () => {
      const peek = await bridge('recPeek', {}, 500);
      if (reading?.promise !== promise) return null;
      if (peek?.ok && peek.data) acceptCatalog(addr, peek.data);
      const reply = await bridge('recGetCatalog', {}, 12000);
      if (reading?.promise !== promise) return null;
      if (reply?.ok && reply.data) acceptCatalog(addr, reply.data);
      else if (['local', 'no_access', 'upgrade', 'bad_op'].includes(reply?.code)) {
        serverCatalog = null;
        serverCatalogAddress = '';
      }
      return reply;
    })().finally(() => { if (reading?.promise === promise) reading = null; });
    reading = { addr, promise };
    return promise;
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('message', (event) => {
      if (event.origin !== location.origin || event.data?.sqnsgc !== 'ready') return;
      if (event.data.mode === 'server') void refresh();
      else { serverCatalog = null; serverCatalogAddress = ''; reading = null; }
    });
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && serverAddress()) void refresh();
    });
  }

  /* ---------------- аллергии из formula.js ---------------- */
  function allergyAlerts() {
    const M = globalThis.SQNSMZ_FORMULA;
    try { return (M && M.alerts && M.alerts()) || null; } catch { return null; }
  }
  const hasAllergy = (tag) => {
    const a = allergyAlerts();
    return !!(a && Array.isArray(a.keys) && a.keys.includes(tag));
  };

  /* ---------------- мини-разметка ---------------- */
  function inlineMarkup(raw) {
    return esc(raw).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }
  function parseMarkupBlocks(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const blocks = [];
    let list = null;
    const flush = () => { if (list) { blocks.push(list); list = null; } };
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) { flush(); continue; }
      if (line.startsWith('## ')) {
        flush();
        blocks.push({ type: 'h2', text: line.slice(3).trim() });
      } else if (line.startsWith('! ')) {
        flush();
        blocks.push({ type: 'warn', text: line.slice(2).trim() });
      } else if (/^[-*]\s+/.test(line)) {
        if (!list || list.type !== 'ul') { flush(); list = { type: 'ul', items: [] }; }
        list.items.push(line.replace(/^[-*]\s+/, ''));
      } else if (/^\d+\.\s+/.test(line)) {
        if (!list || list.type !== 'ol') { flush(); list = { type: 'ol', items: [] }; }
        list.items.push(line.replace(/^\d+\.\s+/, ''));
      } else {
        flush();
        blocks.push({ type: 'p', text: line });
      }
    }
    flush();
    return blocks;
  }
  function renderMarkupHtml(text) {
    return parseMarkupBlocks(text).map((b) => {
      if (b.type === 'h2') return '<h2>' + inlineMarkup(b.text) + '</h2>';
      if (b.type === 'warn') return '<div class="rec-warn">' + inlineMarkup(b.text) + '</div>';
      if (b.type === 'ul') return '<ul>' + b.items.map((it) => '<li>' + inlineMarkup(it) + '</li>').join('') + '</ul>';
      if (b.type === 'ol') return '<ol>' + b.items.map((it) => '<li>' + inlineMarkup(it) + '</li>').join('') + '</ol>';
      return '<p>' + inlineMarkup(b.text) + '</p>';
    }).join('');
  }

  /* ---------------- конструктор и назначения ---------------- */
  function builderItemIndex(builder) {
    const map = {};
    if (!builder || !Array.isArray(builder.groups)) return map;
    for (const g of builder.groups) {
      map[g.id] = { group: g, items: {} };
      for (const it of g.items || []) map[g.id].items[it.id] = it;
    }
    return map;
  }

  function normalizeBuilderState(builder, raw) {
    const out = {
      enabled: raw?.enabled !== false,
      groups: {},
      followUp: {
        enabled: !!(raw?.followUp?.enabled),
        days: Number.isInteger(raw?.followUp?.days) ? Math.max(1, Math.min(60, raw.followUp.days)) : (builder?.followUp?.defaultDays || 10),
      },
      note: typeof raw?.note === 'string' ? raw.note.slice(0, builder?.noteMaxLength || 1000) : '',
    };
    const idx = builderItemIndex(builder);
    for (const g of builder?.groups || []) {
      const rg = raw?.groups?.[g.id];
      const items = [];
      const seen = new Set();
      if (Array.isArray(rg?.items)) {
        for (const entry of rg.items) {
          const spec = entry && idx[g.id]?.items?.[entry.id];
          if (!spec || seen.has(spec.id)) continue;
          seen.add(spec.id);
          const perDay = Number.isInteger(entry.perDay)
            ? Math.max(spec.allowPrn ? 0 : 1, Math.min(6, entry.perDay))
            : spec.perDay;
          const days = Number.isInteger(entry.days)
            ? Math.max(0, Math.min(60, entry.days))
            : spec.days;
          const timing = typeof entry.timing === 'string' ? entry.timing.slice(0, 120) : (spec.timing || '');
          items.push({ id: spec.id, perDay, days, timing });
        }
      }
      out.groups[g.id] = { enabled: !!(rg ? rg.enabled : false), items };
    }
    return out;
  }

  function mergeBuilderState(builder, base, override) {
    const merged = normalizeBuilderState(builder, base);
    if (!override || typeof override !== 'object') return merged;
    if (typeof override.enabled === 'boolean') merged.enabled = override.enabled;
    if (override.groups && typeof override.groups === 'object') {
      for (const g of builder?.groups || []) {
        const og = override.groups[g.id];
        if (!og || typeof og !== 'object') continue;
        const nextG = {
          enabled: typeof og.enabled === 'boolean' ? og.enabled : merged.groups[g.id].enabled,
          items: 'items' in og && Array.isArray(og.items) ? og.items : merged.groups[g.id].items,
        };
        merged.groups[g.id] = normalizeBuilderState(builder, { groups: { [g.id]: nextG } }).groups[g.id];
      }
    }
    if (override.followUp && typeof override.followUp === 'object') {
      if (typeof override.followUp.enabled === 'boolean') merged.followUp.enabled = override.followUp.enabled;
      if (Number.isInteger(override.followUp.days)) merged.followUp.days = Math.max(1, Math.min(60, override.followUp.days));
    }
    if (typeof override.note === 'string') merged.note = override.note.slice(0, builder?.noteMaxLength || 1000);
    return merged;
  }

  function applyAllergyAdaptation(builder, st, touchedMap = {}) {
    const notes = [];
    if (!builder || !st || st.enabled === false) return notes;
    const idx = builderItemIndex(builder);
    if (hasAllergy('pen') && !touchedMap.abx && st.groups.abx?.enabled) {
      const hadPen = st.groups.abx.items.some((e) => (idx.abx?.items?.[e.id]?.allergyTags || []).includes('pen'));
      if (hadPen && idx.abx?.items?.cif) {
        const cif = idx.abx.items.cif;
        st.groups.abx.items = st.groups.abx.items
          .filter((e) => !(idx.abx.items[e.id]?.allergyTags || []).includes('pen'))
          .concat(st.groups.abx.items.some((e) => e.id === 'cif') ? [] : [{ id: 'cif', perDay: cif.perDay, days: cif.days, timing: cif.timing }]);
        notes.push('Аллергия на пенициллины — антибиотик заменён на Цифран СТ.');
      }
    }
    if (hasAllergy('nsaid') && !touchedMap.pain && st.groups.pain?.enabled) {
      const hadNsaid = st.groups.pain.items.some((e) => (idx.pain?.items?.[e.id]?.allergyTags || []).includes('nsaid'));
      if (hadNsaid) {
        st.groups.pain.enabled = false;
        notes.push('Непереносимость НПВС — обезболивающее отключено.');
      }
    }
    return notes;
  }

  function checkAllergyWarnings(builder, st) {
    const warnings = [];
    if (!builder || !st || st.enabled === false) return warnings;
    const idx = builderItemIndex(builder);
    for (const g of builder.groups || []) {
      const gs = st.groups?.[g.id];
      if (!gs || !gs.enabled) continue;
      for (const e of gs.items || []) {
        const tags = idx[g.id]?.items?.[e.id]?.allergyTags || [];
        if (hasAllergy('pen') && tags.includes('pen')) {
          warnings.push('Аллергия на пенициллины: ' + (idx[g.id].items[e.id].label || e.id) + ' назначать нельзя.');
        }
        if (hasAllergy('nsaid') && tags.includes('nsaid')) {
          warnings.push('Непереносимость НПВС: ' + (idx[g.id].items[e.id].label || e.id) + ' назначать нельзя.');
        }
      }
    }
    return [...new Set(warnings)];
  }

  function formatPrescriptionData(builder, st) {
    if (!builder || !st || st.enabled === false) return { rows: [], followUpText: '', note: '' };
    const idx = builderItemIndex(builder);
    const rows = [];
    for (const g of builder.groups || []) {
      const gs = st.groups?.[g.id];
      if (!gs || !gs.enabled) continue;
      for (const entry of gs.items || []) {
        const spec = idx[g.id]?.items?.[entry.id];
        if (!spec) continue;
        const schedule = entry.perDay === 0
          ? 'по необходимости'
          : (spec.dose ? spec.dose + ' × ' : '') + entry.perDay + ' ' + timesWord(entry.perDay);
        const course = entry.days > 0 ? entry.days + ' ' + daysWord(entry.days) : '—';
        rows.push({
          groupId: g.id,
          groupTitle: g.title,
          id: spec.id,
          label: spec.label,
          dose: spec.dose || '',
          schedule,
          course,
          timing: entry.timing || '',
        });
      }
    }
    const followUpText = st.followUp?.enabled
      ? (builder.followUp?.label || 'Контрольный осмотр') + ' через ' + st.followUp.days + ' ' + daysWord(st.followUp.days) + '.'
      : '';
    const note = typeof st.note === 'string' ? st.note.trim() : '';
    return { rows, followUpText, note };
  }

  function formatDiaryRx(builder, st) {
    const data = formatPrescriptionData(builder, st);
    const parts = [];
    for (const r of data.rows) {
      let s = r.label;
      if (r.dose && r.schedule !== 'по необходимости') s += ' по ' + r.dose + ' ' + r.schedule.split(' × ')[1];
      else if (r.dose) s += ' (' + r.dose + ')';
      if (r.timing) s += ' ' + r.timing;
      if (r.course && r.course !== '—') s += ' в течение ' + r.course;
      parts.push(s.trim() + '.');
    }
    if (data.note) parts.push(data.note.replace(/\s+/g, ' ').trim().replace(/\.?$/, '.'));
    if (data.followUpText) parts.push(data.followUpText);
    if (!parts.length) return '';
    const body = parts.join(' ');
    return 'Назначено: ' + body.charAt(0).toLowerCase() + body.slice(1);
  }

  /* ---------------- двусторонняя связь с дневником визита ---------------- */
  let currentVisitKey = '';
  let visitRx = null; // { key, builderId, state, diaryText, source: 'recs' | 'diary' }

  function setVisitContext(clientId, visitId) {
    const next = (clientId ? String(clientId) : '') + '|' + (visitId ? String(visitId) : '');
    if (next !== currentVisitKey) {
      currentVisitKey = next;
      visitRx = null;
      fromDiaryBanner = false;
    }
  }
  function getVisitRx() {
    if (!currentVisitKey || currentVisitKey === '|') return null;
    if (!visitRx || visitRx.key !== currentVisitKey) return null;
    return clone(visitRx);
  }
  function publishVisitRx(builderId, st, source = 'recs') {
    if (!currentVisitKey || currentVisitKey === '|') return;
    const cat = getCatalog();
    const builder = cat.builders?.[builderId];
    if (!builder) return;
    const normalized = normalizeBuilderState(builder, st);
    visitRx = {
      key: currentVisitKey,
      builderId,
      state: normalized,
      diaryText: formatDiaryRx(builder, normalized),
      source,
    };
  }
  function syncFromDiary(diaryParams) {
    if (!diaryParams || !currentVisitKey || currentVisitKey === '|') return;
    const cat = getCatalog();
    const builder = cat.builders?.surg_rx;
    if (!builder) return;
    const idx = builderItemIndex(builder);
    const base = visitRx && visitRx.key === currentVisitKey
      ? clone(visitRx.state)
      : normalizeBuilderState(builder, { enabled: true, groups: {} });
    base.enabled = true;
    // Антибиотик
    if (typeof diaryParams.rxAbx === 'boolean') {
      base.groups.abx.enabled = diaryParams.rxAbx;
      if (diaryParams.rxAbx) {
        const abxId = ['amx500', 'amx875', 'cif'].includes(diaryParams.abx) ? diaryParams.abx : 'amx500';
        const spec = idx.abx.items[abxId];
        base.groups.abx.items = [{ id: abxId, perDay: spec.perDay, days: spec.days, timing: spec.timing }];
      } else {
        base.groups.abx.items = [];
      }
    }
    // Обезболивающее
    if (typeof diaryParams.rxPain === 'boolean') {
      base.groups.pain.enabled = diaryParams.rxPain;
      if (diaryParams.rxPain && !base.groups.pain.items.length) {
        const spec = idx.pain.items.nimesil;
        base.groups.pain.items = [{ id: 'nimesil', perDay: spec.perDay, days: spec.days, timing: spec.timing }];
      }
    }
    // Полоскания
    if (typeof diaryParams.rinse === 'string') {
      const rinseMap = { chx: 'chx005', rot: 'rotokan' };
      const rid = rinseMap[diaryParams.rinse] || '';
      base.groups.rinse.enabled = !!rid;
      if (rid) {
        const spec = idx.rinse.items[rid];
        base.groups.rinse.items = [{ id: rid, perDay: spec.perDay, days: spec.days, timing: spec.timing }];
      } else {
        base.groups.rinse.items = [];
      }
    }
    publishVisitRx('surg_rx', base, 'diary');
  }
  function mapVisitRxToDiaryParams(rx) {
    if (!rx || !rx.state) return null;
    const st = rx.state;
    const out = {};
    if (st.enabled === false) {
      return { rxAbx: false, rxPain: false, rinse: '' };
    }
    const abxOn = !!st.groups?.abx?.enabled && (st.groups.abx.items || []).length > 0;
    out.rxAbx = abxOn;
    if (abxOn) {
      const firstId = st.groups.abx.items[0].id;
      out.abx = ['amx500', 'amx875', 'cif'].includes(firstId) ? firstId : 'amx500';
    }
    out.rxPain = !!st.groups?.pain?.enabled && (st.groups.pain.items || []).length > 0;
    const rinseOn = !!st.groups?.rinse?.enabled && (st.groups.rinse.items || []).length > 0;
    if (rinseOn) {
      const firstR = st.groups.rinse.items[0].id;
      out.rinse = firstR === 'chx005' ? 'chx' : firstR === 'rotokan' ? 'rot' : '';
    } else {
      out.rinse = '';
    }
    return out;
  }

  /* ---------------- печать A4 / A5 ---------------- */
  function printContext() {
    const DOCS = globalThis.SQNSMZ_DOCTORS;
    const cur = DOCS?.current?.();
    const doc = cur && cur.mode === 'doc' ? cur.doc : null;
    let pt = null;
    try {
      const app = document.querySelector('[ng-app]') || document.documentElement;
      const ng = globalThis.angular;
      if (ng) {
        const root = ng.element(app).injector().get('$rootScope');
        const c = root && (root.patient || root.client);
        if (c && (c.lastName || c.name || c.fio)) {
          pt = [c.lastName, c.firstName, c.patronymic].filter(Boolean).join(' ') || c.fio || c.name || '';
        }
      }
    } catch {}
    return {
      date: new Date().toLocaleDateString('ru-RU'),
      doctor: doc ? (doc.short || doc.fio || '') : '',
      patient: pt || '',
    };
  }

  const REC_PRINT_CSS = `
  *{box-sizing:border-box}
  html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:"Segoe UI",Arial,Helvetica,sans-serif;color:#111;margin:0;line-height:1.4}
  .hd{display:flex;align-items:center;gap:12px;border-bottom:2px solid #1e293b;padding-bottom:7px;margin-bottom:11px}
  .hd img{height:20mm;width:auto;max-width:42mm;object-fit:contain;flex:none;filter:grayscale(1)}
  .org{font-size:7.8pt;color:#222;line-height:1.4}
  .org b{display:block;font-size:10.5pt;color:#000;margin-bottom:2px}
  .ttl{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:6px 0 8px}
  .ttl h1{font-size:14pt;margin:0;font-weight:700;color:#1e293b}
  .ttl .dt{font-size:9pt;color:#444;white-space:nowrap}
  .meta{font-size:8.5pt;color:#333;margin-bottom:10px;padding-bottom:6px;border-bottom:1px dashed #999}
  .rec-body h2{font-size:10.5pt;margin:10px 0 4px;font-weight:700;border-bottom:.75px solid #ccc;padding-bottom:2px}
  .rec-body p{margin:4px 0;font-size:9.8pt}
  .rec-body ul,.rec-body ol{margin:4px 0 6px;padding-left:18px}
  .rec-body li{margin:2.5px 0;font-size:9.8pt}
  .rec-warn{margin:9px 0;padding:7px 9px;border:1.5px solid #111;border-radius:4px;font-size:9.5pt;font-weight:700;background:#f3f3f3}
  .rx-sec{margin-top:12px;page-break-inside:avoid}
  .rx-sec h2{font-size:10.5pt;margin:0 0 6px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
  table.rx{width:100%;border-collapse:collapse;font-size:9pt}
  table.rx th{text-align:left;border-bottom:1.5px solid #111;padding:4px 6px;font-weight:700;font-size:8pt;text-transform:uppercase}
  table.rx td{border-bottom:.75px solid #bbb;padding:5px 6px;vertical-align:top}
  .rx-note{margin-top:7px;font-size:9pt;padding:6px 8px;border:1px dashed #666;border-radius:4px;white-space:pre-wrap}
  .rx-fu{margin-top:7px;font-size:9.5pt;font-weight:700}
  body.fmt-a5{font-size:8.6pt;line-height:1.33}
  body.fmt-a5 .hd{padding-bottom:5px;margin-bottom:7px;gap:8px}
  body.fmt-a5 .hd img{height:14mm;max-width:30mm}
  body.fmt-a5 .org{font-size:6.8pt}
  body.fmt-a5 .org b{font-size:9.2pt}
  body.fmt-a5 .ttl h1{font-size:11.5pt}
  body.fmt-a5 .ttl .dt{font-size:8pt}
  body.fmt-a5 .rec-body h2{font-size:9.2pt;margin:7px 0 3px}
  body.fmt-a5 .rec-body p,body.fmt-a5 .rec-body li{font-size:8.6pt;margin:1.8px 0}
  body.fmt-a5 .rec-warn{padding:5px 7px;font-size:8.4pt;margin:6px 0}
  body.fmt-a5 .rx-sec{margin-top:8px}
  body.fmt-a5 .rx-sec h2{font-size:9pt;margin-bottom:4px}
  body.fmt-a5 table.rx{font-size:8pt}
  body.fmt-a5 table.rx th,body.fmt-a5 table.rx td{padding:3px 4px}
  body.fmt-a5 .rx-fu,body.fmt-a5 .rx-note{font-size:8.2pt;margin-top:5px}
  `;

  function buildPrintHtml(tpl, st, printSet, ctx) {
    const s = printSet || { org: {}, logo: '' };
    const c = ctx || printContext();
    const isA5 = tpl.printFormat === 'a5';
    const pageRule = isA5
      ? '@page{size:A5 portrait;margin:9mm 9mm 11mm 9mm;'
      : '@page{size:A4 portrait;margin:12mm 12mm 14mm 12mm;';
    const footLeft = [tpl.shortTitle || tpl.title, s.org?.phone || '', c.date].filter(Boolean).join(' · ');
    const headHtml = globalThis.SQNSMZ_PRINT?.headerHtml
      ? globalThis.SQNSMZ_PRINT.headerHtml(s)
      : '<div class="hd"><div class="hd-l">' + (s.logo ? '<img src="' + esc(s.logo) + '" alt="">' : '') +
        '<div class="org">' + esc(s.org?.name || 'Клиника') + '</div></div><div class="hd-r">' +
        esc([s.org?.addr, s.org?.phone].filter(Boolean).join('\n')).replace(/\n/g, '<br>') + '</div></div>';
    const metaParts = [];
    if (c.patient) metaParts.push('Пациент: <b>' + esc(c.patient) + '</b>');
    if (c.doctor) metaParts.push('Врач: <b>' + esc(c.doctor) + '</b>');

    const cat = getCatalog();
    const builder = tpl.builderId ? cat.builders?.[tpl.builderId] : null;
    const rxData = builder ? formatPrescriptionData(builder, st) : { rows: [], followUpText: '', note: '' };
    let rxHtml = '';
    if (rxData.rows.length || rxData.followUpText || rxData.note) {
      rxHtml = '<div class="rx-sec"><h2>Индивидуальные назначения</h2>';
      if (rxData.rows.length) {
        rxHtml += '<table class="rx"><thead><tr><th>Препарат</th><th>Схема приёма</th><th>Курс</th></tr></thead><tbody>' +
          rxData.rows.map((r) => '<tr><td><b>' + esc(r.label) + '</b>' + (r.timing ? '<br><span style="color:#444">' + esc(r.timing) + '</span>' : '') + '</td>' +
            '<td>' + esc(r.schedule) + '</td><td>' + esc(r.course) + '</td></tr>').join('') +
          '</tbody></table>';
      }
      if (rxData.note) rxHtml += '<div class="rx-note"><b>Дополнительно:</b> ' + esc(rxData.note) + '</div>';
      if (rxData.followUpText) rxHtml += '<div class="rx-fu">' + esc(rxData.followUpText) + '</div>';
      rxHtml += '</div>';
    }

    return '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>' + esc(tpl.title + ' — ' + c.date) + '</title><style>' +
      pageRule + '@bottom-left{content:' + cssStr(footLeft) + ';font:7pt Arial,sans-serif;color:#444}@bottom-right{content:"стр. " counter(page) " из " counter(pages);font:7pt Arial,sans-serif;color:#444}}' +
      REC_PRINT_CSS + '</style></head><body class="' + (isA5 ? 'fmt-a5' : 'fmt-a4') + '">' +
      headHtml +
      '<div class="ttl"><h1>' + esc(tpl.title) + '</h1><div class="dt">' + esc(c.date) + '</div></div>' +
      (metaParts.length ? '<div class="meta">' + metaParts.join(' &nbsp;·&nbsp; ') + '</div>' : '') +
      '<div class="rec-body">' + renderMarkupHtml(tpl.printText) + '</div>' +
      rxHtml +
      '</body></html>';
  }

  async function printTemplate(tpl, st, API) {
    if (!tpl) return;
    const printSet = globalThis.SQNSMZ_PRINT?.getSet?.() || { org: {}, logo: '' };
    const html = buildPrintHtml(tpl, st, printSet, printContext());
    if (tpl.builderId && st) publishVisitRx(tpl.builderId, st, 'recs');
    if (globalThis.SQNSMZ_PRINT?.printHtml) {
      await globalThis.SQNSMZ_PRINT.printHtml(html);
    } else {
      const fr = document.createElement('iframe');
      fr.setAttribute('aria-hidden', 'true');
      fr.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
      document.body.appendChild(fr);
      const d = fr.contentDocument; d.open(); d.write(html); d.close();
      await new Promise((r) => setTimeout(r, 250));
      fr.contentWindow.focus();
      fr.contentWindow.print();
      setTimeout(() => fr.remove(), 3000);
    }
    if (tpl.printFormat === 'a5') {
      API?.toast?.('Печать A5 (HP 4103dw: Лоток 1)', 'ok');
    }
  }

  /* ---------------- мобильный рендер PNG (мессенджер) и PDF 1.4 ---------------- */
  const NAVY = '#1a2744', GOLD = '#d4a257', MUTED = '#5a6b82', LINE = '#d8e0ea';
  const PDF_W = 432, PDF_H = 640, SCALE = 2;

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src || typeof Image === 'undefined') { resolve(null); return; }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  function wrapLines(ctx, text, maxW) {
    const out = [];
    const words = String(text || '').replace(/\*\*([^*]+)\*\*/g, '$1').split(/\s+/);
    let cur = '';
    for (const w of words) {
      if (!w) continue;
      const test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width <= maxW) cur = test;
      else { if (cur) out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
    return out.length ? out : [''];
  }

  function layoutCardLines(tpl, st, printSet) {
    const cat = getCatalog();
    const builder = tpl.builderId ? cat.builders?.[tpl.builderId] : null;
    const rxData = builder ? formatPrescriptionData(builder, st) : { rows: [], followUpText: '', note: '' };
    return {
      clinic: printSet?.org?.name || 'ОМЕГА',
      phone: printSet?.org?.phone || '',
      title: tpl.title,
      blocks: parseMarkupBlocks(tpl.printText),
      rxData,
    };
  }

  function drawContent(ctx, layout, startY, width, margin, bottomLimit, onPageBreak) {
    const inner = width - margin * 2;
    let y = startY;
    const ensure = (h) => { if (bottomLimit && y + h > bottomLimit) { y = onPageBreak(); } };

    // Заголовок памятки
    ctx.font = '700 17px Georgia,serif';
    const titleLines = wrapLines(ctx, layout.title, inner);
    ensure(titleLines.length * 22 + 12);
    ctx.fillStyle = NAVY;
    ctx.textAlign = 'left';
    for (const ln of titleLines) { ctx.fillText(ln, margin, y); y += 22; }
    y += 6;
    ctx.fillStyle = LINE; ctx.fillRect(margin, y, inner, 1); y += 16;

    // Фиксированный текст
    for (const b of layout.blocks) {
      if (b.type === 'h2') {
        ensure(32);
        y += 6;
        ctx.fillStyle = '#f8edd6';
        ctx.fillRect(margin, y - 14, inner, 22);
        ctx.font = '700 13px sans-serif';
        ctx.fillStyle = NAVY;
        ctx.fillText(b.text, margin + 7, y + 1);
        y += 22;
      } else if (b.type === 'warn') {
        ctx.font = '700 12px sans-serif';
        const wl = wrapLines(ctx, b.text, inner - 20);
        const h = wl.length * 16 + 16;
        ensure(h + 8);
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(margin, y - 10, inner, h);
        ctx.fillStyle = '#b45309';
        ctx.fillRect(margin, y - 10, 4, h);
        ctx.fillStyle = '#78350f';
        for (const ln of wl) { ctx.fillText(ln, margin + 12, y + 4); y += 16; }
        y += 12;
      } else if (b.type === 'ul' || b.type === 'ol') {
        ctx.font = '12.5px sans-serif';
        ctx.fillStyle = '#1f2937';
        b.items.forEach((it, idx) => {
          const prefix = b.type === 'ol' ? (idx + 1) + '. ' : '• ';
          const lines = wrapLines(ctx, it, inner - 16);
          ensure(lines.length * 17 + 4);
          ctx.fillText(prefix, margin + 2, y);
          for (const ln of lines) { ctx.fillText(ln, margin + 14, y); y += 17; }
          y += 2;
        });
        y += 4;
      } else {
        ctx.font = '12.5px sans-serif';
        ctx.fillStyle = '#1f2937';
        const lines = wrapLines(ctx, b.text, inner);
        ensure(lines.length * 17 + 6);
        for (const ln of lines) { ctx.fillText(ln, margin, y); y += 17; }
        y += 4;
      }
    }

    // Индивидуальные назначения
    const { rows, followUpText, note } = layout.rxData;
    if (rows.length || followUpText || note) {
      ensure(42);
      y += 8;
      ctx.fillStyle = '#eef2ff';
      ctx.fillRect(margin, y - 14, inner, 23);
      ctx.font = '700 12.5px sans-serif';
      ctx.fillStyle = NAVY;
      ctx.fillText('ИНДИВИДУАЛЬНЫЕ НАЗНАЧЕНИЯ', margin + 7, y + 1);
      y += 22;

      for (const r of rows) {
        ctx.font = '700 12.5px sans-serif';
        const nl = wrapLines(ctx, r.label, inner - 16);
        const sub = [r.schedule, r.course !== '—' ? r.course : '', r.timing].filter(Boolean).join(' · ');
        ctx.font = '11.5px sans-serif';
        const sl = wrapLines(ctx, sub, inner - 16);
        const bh = nl.length * 16 + sl.length * 15 + 14;
        ensure(bh + 6);
        ctx.strokeStyle = LINE;
        ctx.strokeRect(margin, y - 10, inner, bh);
        ctx.fillStyle = NAVY;
        ctx.font = '700 12.5px sans-serif';
        for (const ln of nl) { ctx.fillText(ln, margin + 8, y + 4); y += 16; }
        ctx.fillStyle = MUTED;
        ctx.font = '11.5px sans-serif';
        for (const ln of sl) { ctx.fillText(ln, margin + 8, y + 4); y += 15; }
        y += 10;
      }
      if (note) {
        ctx.font = '12px sans-serif';
        const nl = wrapLines(ctx, 'Дополнительно: ' + note, inner - 16);
        const nh = nl.length * 16 + 14;
        ensure(nh + 6);
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(margin, y - 10, inner, nh);
        ctx.strokeStyle = '#cbd5e1';
        ctx.strokeRect(margin, y - 10, inner, nh);
        ctx.fillStyle = '#1e293b';
        for (const ln of nl) { ctx.fillText(ln, margin + 8, y + 4); y += 16; }
        y += 10;
      }
      if (followUpText) {
        ctx.font = '700 12.5px sans-serif';
        const fl = wrapLines(ctx, followUpText, inner);
        ensure(fl.length * 17 + 8);
        ctx.fillStyle = NAVY;
        for (const ln of fl) { ctx.fillText(ln, margin, y + 2); y += 17; }
        y += 6;
      }
    }
    return y;
  }

  function drawHeader(ctx, layout, logoImg, width, margin) {
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 0, width, 58);
    let tx = margin;
    if (logoImg) {
      const ratio = Math.min(34 / logoImg.width, 34 / logoImg.height);
      const lw = logoImg.width * ratio, lh = logoImg.height * ratio;
      ctx.drawImage(logoImg, margin, 12, lw, lh);
      tx = margin + lw + 10;
    } else {
      ctx.font = '700 26px Georgia,serif';
      ctx.fillStyle = GOLD;
      ctx.textAlign = 'left';
      ctx.fillText('Ω', margin, 38);
      tx = margin + 36;
    }
    ctx.font = '700 18px Georgia,serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(layout.clinic, tx, 34);
    if (layout.phone) {
      ctx.font = '11px sans-serif';
      ctx.fillStyle = '#e5e7eb';
      ctx.textAlign = 'right';
      ctx.fillText(layout.phone, width - margin, 34);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = GOLD;
    ctx.fillRect(0, 57, width, 2);
  }

  async function renderPngBlob(tpl, st, printSet) {
    if (typeof document === 'undefined' || !document.createElement) throw new Error('Canvas недоступен.');
    const layout = layoutCardLines(tpl, st, printSet);
    const logoImg = await loadImage(printSet?.logoColor || printSet?.logo || '');
    const margin = 24;
    // Сначала измеряем нужную высоту на вспомогательном canvas
    const measure = document.createElement('canvas');
    measure.width = PDF_W * SCALE;
    measure.height = 4000;
    const mctx = measure.getContext('2d', { alpha: false });
    mctx.scale(SCALE, SCALE);
    const endY = drawContent(mctx, layout, 86, PDF_W, margin, 0, () => 86);
    const totalH = Math.max(420, Math.ceil(endY + 46));

    const canvas = document.createElement('canvas');
    canvas.width = PDF_W * SCALE;
    canvas.height = totalH * SCALE;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PDF_W, totalH);
    drawHeader(ctx, layout, logoImg, PDF_W, margin);
    drawContent(ctx, layout, 86, PDF_W, margin, 0, () => 86);
    ctx.fillStyle = LINE;
    ctx.fillRect(margin, totalH - 30, PDF_W - margin * 2, 1);
    ctx.font = '10.5px sans-serif';
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText(layout.clinic + (layout.phone ? ' · ' + layout.phone : ''), margin, totalH - 13);

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => { if (blob) resolve(blob); else reject(new Error('Не удалось сформировать PNG.')); }, 'image/png');
    });
  }

  // Чистый генератор PDF 1.4 из массива JPEG base64-страниц (аналог OMEGA PWA sched.js)
  function buildPdfBytes(jpegPages) {
    const enc = new TextEncoder();
    const parts = [];
    let len = 0;
    const offsets = [0];
    const append = (chunk) => {
      const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
      parts.push(bytes);
      len += bytes.length;
    };
    const obj = (id, body) => { offsets[id] = len; append(id + ' 0 obj\n' + body + '\nendobj\n'); };
    append('%PDF-1.4\n%âãÏÓ\n');
    const pageIds = [];
    let nextId = 3;
    const kids = [];
    for (let i = 0; i < jpegPages.length; i++) {
      const pId = nextId++, imgId = nextId++, cntId = nextId++;
      pageIds.push({ pId, imgId, cntId, b64: jpegPages[i] });
      kids.push(pId + ' 0 R');
    }
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pageIds.length + ' >>');
    for (const p of pageIds) {
      const bin = atob(p.b64);
      const imgBytes = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) imgBytes[j] = bin.charCodeAt(j);
      offsets[p.imgId] = len;
      append(p.imgId + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + (PDF_W * SCALE) + ' /Height ' + (PDF_H * SCALE) +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + imgBytes.length + ' >>\nstream\n');
      append(imgBytes);
      append('\nendstream\nendobj\n');
      const stream = 'q ' + PDF_W + ' 0 0 ' + PDF_H + ' 0 0 cm /Im0 Do Q';
      obj(p.cntId, '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
      obj(p.pId, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PDF_W + ' ' + PDF_H + '] /Resources << /XObject << /Im0 ' + p.imgId + ' 0 R >> >> /Contents ' + p.cntId + ' 0 R >>');
    }
    const xrefPos = len;
    append('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    for (let i = 1; i < offsets.length; i++) {
      append(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    }
    append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n');
    return parts;
  }

  async function renderPdfPages(tpl, st, printSet) {
    if (typeof document === 'undefined' || !document.createElement) throw new Error('Canvas недоступен.');
    const layout = layoutCardLines(tpl, st, printSet);
    const logoImg = await loadImage(printSet?.logoColor || printSet?.logo || '');
    const margin = 24, bottom = PDF_H - 36;
    const canvas = document.createElement('canvas');
    canvas.width = PDF_W * SCALE;
    canvas.height = PDF_H * SCALE;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.scale(SCALE, SCALE);
    const pages = [];
    const newPage = () => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, PDF_W, PDF_H);
      drawHeader(ctx, layout, logoImg, PDF_W, margin);
      return 86;
    };
    const finishPage = () => {
      ctx.fillStyle = LINE;
      ctx.fillRect(margin, bottom + 7, PDF_W - margin * 2, 1);
      ctx.font = '10.5px sans-serif';
      ctx.fillStyle = MUTED;
      ctx.textAlign = 'left';
      ctx.fillText(layout.clinic, margin, bottom + 22);
      ctx.textAlign = 'right';
      ctx.fillText(String(pages.length + 1), PDF_W - margin, bottom + 22);
      ctx.textAlign = 'left';
      pages.push(canvas.toDataURL('image/jpeg', 0.9).split(',')[1]);
    };
    const y0 = newPage();
    drawContent(ctx, layout, y0, PDF_W, margin, bottom, () => { finishPage(); return newPage(); });
    finishPage();
    return pages;
  }

  async function copyPngForMessenger(tpl, st, API) {
    try {
      const printSet = globalThis.SQNSMZ_PRINT?.getSet?.() || { org: {}, logo: '', logoColor: '' };
      if (tpl.builderId && st) publishVisitRx(tpl.builderId, st, 'recs');
      const blob = await renderPngBlob(tpl, st, printSet);
      if (!navigator?.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('Браузер не разрешает копировать картинки в буфер.');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      API?.toast?.('Картинка скопирована — нажмите Ctrl+V в мессенджере', 'ok');
    } catch (e) {
      API?.toast?.('Не удалось скопировать: ' + ((e && e.message) || e), 'bad');
    }
  }

  async function downloadPdf(tpl, st, API) {
    try {
      const printSet = globalThis.SQNSMZ_PRINT?.getSet?.() || { org: {}, logo: '', logoColor: '' };
      if (tpl.builderId && st) publishVisitRx(tpl.builderId, st, 'recs');
      const pages = await renderPdfPages(tpl, st, printSet);
      const blob = new Blob(buildPdfBytes(pages), { type: 'application/pdf' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = (tpl.id || 'recommendation') + '.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 2000);
      API?.toast?.('PDF сохранён в Загрузки', 'ok');
    } catch (e) {
      API?.toast?.('Не удалось создать PDF: ' + ((e && e.message) || e), 'bad');
    }
  }

  /* ---------------- UI состояние ---------------- */
  let viewMode = 'closed'; // 'closed' | 'list' | 'builder'
  let returnTarget = null; // null | 'list' | 'svc'
  let activeTplId = null;
  let activeCat = 'surg';
  let builderState = null;
  let touched = {};
  let showFixedPreview = false;
  let fromDiaryBanner = false;
  let allergyNotes = [];
  let tplDefMenu = null; // null | 'menu' | 'confirm'
  let openedFromVisit = false;
  let busy = false;

  // состояние настроек клиники
  let setTplId = null;
  let setDraft = null;
  let setSaving = false;

  function prefSnapshot() {
    return globalThis.SQNSMZ_PREFS?.recPrefs?.() || {
      enabledCategories: { ther: true, surg: true, ortho: true },
      favorites: [],
      templateDefaults: {},
    };
  }

  function visibleCount() {
    const cat = getCatalog();
    const prefs = prefSnapshot();
    return (cat.templates || []).filter((t) => !t.hidden && prefs.enabledCategories[t.category] !== false).length;
  }

  function initBuilderFor(tpl, { skipVisitRx = false, fromVisit = false, returnTo } = {}) {
    const cat = getCatalog();
    const builder = tpl?.builderId ? cat.builders?.[tpl.builderId] : null;
    if (!tpl || !builder) { activeTplId = null; builderState = null; return false; }
    activeTplId = tpl.id;
    activeCat = tpl.category;
    touched = {};
    showFixedPreview = false;
    fromDiaryBanner = false;
    allergyNotes = [];
    tplDefMenu = null;
    viewMode = 'builder';
    openedFromVisit = !!fromVisit;
    returnTarget = returnTo !== undefined ? returnTo : (fromVisit ? 'svc' : 'list');

    let st = normalizeBuilderState(builder, tpl.builderDefaults);
    const personal = prefSnapshot().templateDefaults?.[tpl.id];
    if (personal) st = mergeBuilderState(builder, st, personal);

    const vrx = !skipVisitRx ? getVisitRx() : null;
    if (vrx && vrx.builderId === builder.id) {
      st = mergeBuilderState(builder, st, vrx.state);
      if (vrx.source === 'diary') fromDiaryBanner = true;
    }
    allergyNotes = applyAllergyAdaptation(builder, st, touched);
    builderState = st;
    return true;
  }

  function closeBuilder() {
    activeTplId = null;
    builderState = null;
    touched = {};
    showFixedPreview = false;
    fromDiaryBanner = false;
    allergyNotes = [];
    tplDefMenu = null;
    openedFromVisit = false;
    if (viewMode === 'builder') viewMode = 'closed';
  }

  function openList({ returnTo = null } = {}) {
    closeBuilder();
    const cat = getCatalog();
    const prefs = prefSnapshot();
    const enabledCats = (cat.categories || []).filter((c) => prefs.enabledCategories[c.id] !== false);
    if (enabledCats.length && !enabledCats.some((c) => c.id === activeCat)) activeCat = enabledCats[0].id;
    viewMode = 'list';
    returnTarget = returnTo;
  }

  function closeAll() {
    closeBuilder();
    viewMode = 'closed';
    returnTarget = null;
  }

  function isBuilderOpen() { return !!(activeTplId && builderState && getTemplate(activeTplId)); }
  function isActive() { return viewMode === 'list' || isBuilderOpen(); }

  function pickScenarioTemplate(scnId, extraParams) {
    const candidates = new Set();
    if (scnId) candidates.add(String(scnId));
    if (Array.isArray(extraParams?.scenarios)) {
      for (const s of extraParams.scenarios) if (s) candidates.add(String(s));
    }
    if (extraParams && typeof extraParams === 'object') {
      if (extraParams.sinus || extraParams.method === 'sinusOpen' || extraParams.method === 'sinusClosed') candidates.add('sinus');
      if (extraParams.nkr || extraParams.bone || extraParams.memb) candidates.add('nkr');
    }
    const cat = getCatalog();
    let best = null, bestPrio = -1;
    for (const tpl of cat.templates || []) {
      if (tpl.hidden) continue;
      for (const link of tpl.visitScenarios || []) {
        if (candidates.has(link.scenario) && (link.priority || 0) > bestPrio) {
          best = tpl;
          bestPrio = link.priority || 0;
        }
      }
    }
    return best;
  }

  function openForScenario(scnId, extraParams, API, opts = {}) {
    const ret = opts && opts.returnTo !== undefined ? opts.returnTo : 'svc';
    const tpl = pickScenarioTemplate(scnId, extraParams);
    if (!tpl) {
      openList({ returnTo: ret });
      const mapCat = { caries: 'ther', hygiene: 'ther', pulpitis: 'ther', periodontitis: 'ther', recalc: 'ther', obturation: 'ther', extraction: 'surg', implant: 'surg', fdm: 'surg', sinus: 'surg', nkr: 'surg', ortho: 'ortho' };
      if (mapCat[scnId]) activeCat = mapCat[scnId];
      API?.toast?.('Для этой операции пока нет шаблона — выберите из списка', 'warn');
      return { action: 'list', tpl: null };
    }
    if (!tpl.builderId) {
      closeAll();
      activeCat = tpl.category;
      API?.toast?.('Печать: ' + tpl.title, 'ok');
      void printTemplate(tpl, null, API);
      return { action: 'printed', tpl };
    }
    initBuilderFor(tpl, { fromVisit: true, returnTo: ret });
    return { action: 'builder', tpl };
  }

  /* ---------------- CSS ---------------- */
  const CSS = `
  .rec-favs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
  .rec-fav-chip{display:inline-flex;align-items:center;gap:5px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:999px;padding:5px 10px;font-size:12px;font-weight:700;cursor:pointer}
  .rec-fav-chip:hover{background:#fef3c7}
  .rec-tabs{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:4px;background:#e0e7ff;padding:4px;border-radius:11px;margin-bottom:8px}
  .rec-tabs button{border:0;background:transparent;color:#3730a3;border-radius:8px;padding:6px 4px;font-size:12px;font-weight:700;cursor:pointer}
  .rec-tabs button.on{background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.12);color:#1e1b4b}
  .rec-row{display:flex;align-items:center;gap:6px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;margin-bottom:6px}
  .rec-star{border:0;background:transparent;color:#cbd5e1;font-size:17px;line-height:1;padding:2px;cursor:pointer;flex:none}
  .rec-star.on{color:#f59e0b}
  .rec-row-main{flex:1;min-width:0;text-align:left;border:0;background:transparent;padding:0;cursor:pointer;color:#0f172a}
  .rec-row-main b{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700}
  .rec-row-main small{display:block;font-size:11px;color:#64748b;margin-top:1px}
  .rec-fmt{font-size:10px;font-weight:800;padding:1px 6px;border-radius:6px;background:#e2e8f0;color:#334155;text-transform:uppercase}
  .rec-fmt.a5{background:#fef3c7;color:#92400e}
  .rec-ic{border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:8px;padding:5px 7px;font-size:11.5px;font-weight:700;cursor:pointer;flex:none}
  .rec-ic:hover{background:#f1f5f9}
  .rec-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px}
  .rec-top h2{margin:0;font-size:14px;flex:1;min-width:120px}
  .rec-info{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:10px;background:#eef2ff;color:#3730a3;font-size:12px;margin-bottom:8px}
  .rec-info button{margin-left:auto;border:1px solid #a5b4fc;background:#fff;color:#3730a3;border-radius:7px;padding:3px 8px;font-size:11px;font-weight:700;cursor:pointer}
  .rec-al{padding:7px 10px;border-radius:10px;background:#fef2f2;color:#991b1b;border:1px solid #fecaca;font-size:12px;font-weight:600;margin-bottom:8px}
  .rec-al.auto{background:#fffbeb;color:#92400e;border-color:#fde68a}
  .rec-prev-link{border:0;background:transparent;color:#4f46e5;font-size:12px;font-weight:700;padding:2px 0;margin-bottom:8px;cursor:pointer}
  .rec-prev-box{border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;background:#f8fafc;font-size:12px;margin-bottom:10px;max-height:180px;overflow:auto}
  .rec-prev-box h2{font-size:12.5px;margin:6px 0 2px}
  .rec-prev-box p,.rec-prev-box li{font-size:12px;margin:2px 0}
  .rec-prev-box .rec-warn{font-size:11.5px;font-weight:700;color:#92400e;background:#fef3c7;padding:5px 7px;border-radius:7px;margin:5px 0}
  .rec-master{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border:1px solid #c7d2fe;background:#eef2ff;border-radius:12px;margin-bottom:10px;font-weight:700;font-size:13px;color:#1e1b4b}
  .rec-groups.off{opacity:.45;pointer-events:none}
  .rec-grp{border:1px solid #e2e8f0;border-radius:12px;background:#fff;padding:8px 10px;margin-bottom:8px}
  .rec-grp-h{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;font-weight:700;color:#0f172a}
  .rec-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}
  .rec-chip{border:1px solid #cbd5e1;background:#f8fafc;color:#334155;border-radius:8px;padding:4px 8px;font-size:11.5px;font-weight:600;cursor:pointer}
  .rec-chip.on{border-color:#4f46e5;background:#eef2ff;color:#3730a3;font-weight:700}
  .rec-item{border-top:1px dashed #e2e8f0;margin-top:8px;padding-top:7px}
  .rec-item-t{font-size:12px;font-weight:700;color:#0f172a;margin-bottom:5px}
  .rec-ctrls{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11.5px}
  .rec-step{display:inline-flex;align-items:center;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;background:#fff}
  .rec-step button{border:0;background:#f1f5f9;color:#0f172a;width:24px;height:24px;font-weight:800;cursor:pointer}
  .rec-step span{padding:0 7px;min-width:28px;text-align:center;font-weight:700}
  .rec-timing{flex:1;min-width:120px;border:1px solid #cbd5e1;border-radius:8px;padding:4px 7px;font-size:11.5px;background:#fff;color:#0f172a}
  .rec-note{width:100%;box-sizing:border-box;min-height:56px;border:1px solid #cbd5e1;border-radius:9px;padding:7px 9px;font-size:12.5px;font-family:inherit;background:#fff;color:#0f172a;resize:vertical}
  .rec-set-ta{width:100%;box-sizing:border-box;min-height:220px;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font-size:12.5px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;line-height:1.45;background:#fff;color:#0f172a;resize:vertical}
  .rec-def-wrap{position:relative;display:inline-flex;align-items:center;gap:2px}
  .rec-def-menu{position:absolute;right:0;top:100%;margin-top:4px;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 10px 24px rgba(15,23,42,.18);padding:4px;z-index:20;min-width:170px}
  .rec-def-menu button{display:block;width:100%;text-align:left;border:0;background:transparent;color:#b91c1c;padding:7px 9px;font-size:12px;font-weight:700;border-radius:7px;cursor:pointer}
  .rec-def-menu button:hover{background:#fef2f2}
  `;

  /* ---------------- рендер внутри вкладки «Печать» ---------------- */
  function renderList(API) {
    const cat = getCatalog();
    const prefs = prefSnapshot();
    const enabledCats = (cat.categories || []).filter((c) => prefs.enabledCategories[c.id] !== false);
    const visibleTpls = (cat.templates || []).filter((t) => !t.hidden && prefs.enabledCategories[t.category] !== false);
    const backLabel = returnTarget === 'svc' ? '← К визиту' : '← К печати';
    const foot = '<button type="button" class="btn sec2" data-rec-list-back="1">' + backLabel + '</button>';

    let h = '<div class="rec-top"><button type="button" class="rec-ic" data-rec-list-back="1">' +
      (returnTarget === 'svc' ? '← К визиту' : '← Печать') + '</button><h2>Рекомендации пациенту</h2></div>';
    if (!enabledCats.length || !visibleTpls.length) {
      h += '<div class="card"><div class="hint">Все разделы рекомендаций скрыты. Включите нужные в «Врачи → Личные настройки → Рекомендации».</div></div>';
      return { body: h, foot };
    }
    if (!enabledCats.some((c) => c.id === activeCat)) activeCat = enabledCats[0].id;

    // Избранное сверху
    const favTpls = (prefs.favorites || []).map((id) => visibleTpls.find((t) => t.id === id)).filter(Boolean);
    if (favTpls.length) {
      h += '<div class="rec-favs">' + favTpls.map((t) =>
        '<button type="button" class="rec-fav-chip" data-rec-open="' + esc(t.id) + '">★ ' + esc(t.shortTitle || t.title) +
        (t.printFormat === 'a5' ? ' <span class="rec-fmt a5">A5</span>' : '') + '</button>'
      ).join('') + '</div>';
    }

    // Вкладки разделов (скрываем, если включён только один раздел)
    if (enabledCats.length > 1) {
      h += '<div class="rec-tabs">' + enabledCats.map((c) =>
        '<button type="button" class="' + (c.id === activeCat ? 'on' : '') + '" data-rec-tab="' + esc(c.id) + '">' + esc(c.title) + '</button>'
      ).join('') + '</div>';
    }

    const list = visibleTpls.filter((t) => t.category === activeCat).sort((a, b) => (a.order || 0) - (b.order || 0));
    if (!list.length) {
      h += '<div class="card"><div class="hint">В этом разделе пока нет шаблонов.</div></div>';
    } else {
      h += list.map((t) => {
        const isFav = (prefs.favorites || []).includes(t.id);
        const fixed = !t.builderId;
        const meta = fixed ? 'Фиксированный · сразу печать' : 'Настраиваемый конструктор';
        return '<div class="rec-row">' +
          '<button type="button" class="rec-star ' + (isFav ? 'on' : '') + '" data-rec-fav="' + esc(t.id) + '" title="' + (isFav ? 'Убрать из избранного' : 'В избранное') + '">' + (isFav ? '★' : '☆') + '</button>' +
          '<button type="button" class="rec-row-main" data-rec-open="' + esc(t.id) + '"><b>' + esc(t.title) +
          (t.printFormat === 'a5' ? ' <span class="rec-fmt a5">A5</span>' : '') + '</b><small>' + esc(meta) + '</small></button>' +
          (fixed
            ? '<button type="button" class="rec-ic" data-rec-png="' + esc(t.id) + '" title="Скопировать PNG для мессенджера (Ctrl+V)">📋</button>' +
              '<button type="button" class="rec-ic" data-rec-pdf="' + esc(t.id) + '" title="Скачать PDF">PDF</button>' +
              '<button type="button" class="pr-btn" data-rec-print="' + esc(t.id) + '"' + (busy ? ' disabled' : '') + '>🖨 Печать</button>'
            : '<button type="button" class="pr-btn" data-rec-open="' + esc(t.id) + '">Открыть →</button>') +
          '</div>';
      }).join('');
    }
    return { body: h, foot };
  }

  function renderBuilder(API) {
    const cat = getCatalog();
    const tpl = getTemplate(activeTplId);
    const builder = tpl?.builderId ? cat.builders?.[tpl.builderId] : null;
    if (!tpl || !builder || !builderState) { openList(); return renderList(API); }

    const prefs = prefSnapshot();
    const isFav = (prefs.favorites || []).includes(tpl.id);
    const hasPersonal = !!prefs.templateDefaults?.[tpl.id];
    const warnings = checkAllergyWarnings(builder, builderState);
    const visibleAll = (cat.templates || []).filter((t) => !t.hidden);
    const backText = returnTarget === 'svc' ? '← К визиту' : '← Назад';

    let h = '<div class="rec-top">' +
      '<button type="button" class="rec-ic" data-rec-back="1">' + backText + '</button>' +
      '<h2>' + esc(tpl.title) + (tpl.printFormat === 'a5' ? ' <span class="rec-fmt a5" title="Бумага A5 · Лоток 1">A5</span>' : '') + '</h2>' +
      '<button type="button" class="rec-star ' + (isFav ? 'on' : '') + '" data-rec-fav="' + esc(tpl.id) + '" title="Избранное">' + (isFav ? '★' : '☆') + '</button>' +
      '<span class="rec-def-wrap"><button type="button" class="rec-ic" data-rec-def="save" title="Сохранить эти назначения как мои умолчания">★ По умолчанию</button>' +
      (hasPersonal ? '<button type="button" class="rec-ic" data-rec-def="menu" title="Действия с личными умолчаниями">▾</button>' : '') +
      (tplDefMenu === 'menu' ? '<div class="rec-def-menu"><button type="button" data-rec-def="reset">Сбросить мои умолчания</button></div>' : '') +
      '</span></div>';

    if (openedFromVisit && visibleAll.length > 1) {
      h += '<div style="margin-bottom:8px"><select data-rec-switch style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:9px;font-size:12.5px;background:#fff;color:#0f172a">' +
        visibleAll.map((t) => '<option value="' + esc(t.id) + '"' + (t.id === tpl.id ? ' selected' : '') + '>' + esc(t.title) + (t.printFormat === 'a5' ? ' (A5)' : '') + '</option>').join('') +
        '</select></div>';
    }
    if (tpl.printFormat === 'a5') {
      h += '<div class="hint" style="margin:0 0 8px">Формат печати <b>A5</b> — проверьте бумагу A5 в Лотке 1 (HP 4103dw).</div>';
    }
    if (fromDiaryBanner) {
      h += '<div class="rec-info"><span>Назначения подтянуты из дневника</span><button type="button" data-rec-reset-tpl="1">Сбросить к шаблону</button></div>';
    }
    if (allergyNotes.length) {
      h += '<div class="rec-al auto">' + allergyNotes.map(esc).join('<br>') + '</div>';
    }
    if (warnings.length) {
      h += '<div class="rec-al">⚠ ' + warnings.map(esc).join('<br>⚠ ') + '</div>';
    }

    h += '<button type="button" class="rec-prev-link" data-rec-prev="1">' + (showFixedPreview ? '▾ Скрыть текст памятки' : '▸ Показать текст памятки') + '</button>';
    if (showFixedPreview) {
      h += '<div class="rec-prev-box">' + renderMarkupHtml(tpl.printText) + '</div>';
    }

    h += '<div class="rec-master"><span>' + esc(builder.masterToggleLabel || 'Назначения препаратов') + '</span>' +
      '<button type="button" class="tg ' + (builderState.enabled ? 'on' : '') + '" data-rec-master="1" aria-label="Включить назначения"></button></div>';

    h += '<div class="rec-groups' + (builderState.enabled ? '' : ' off') + '">';
    for (const g of builder.groups || []) {
      const gs = builderState.groups[g.id] || { enabled: false, items: [] };
      const selectedMap = Object.fromEntries(gs.items.map((it) => [it.id, it]));
      h += '<div class="rec-grp"><div class="rec-grp-h"><span>' + esc(g.title) + '</span>' +
        '<button type="button" class="tg ' + (gs.enabled ? 'on' : '') + '" data-rec-grp="' + esc(g.id) + '" aria-label="' + esc(g.title) + '"></button></div>';
      if (gs.enabled) {
        h += '<div class="rec-chips">' + (g.items || []).map((it) =>
          '<button type="button" class="rec-chip ' + (selectedMap[it.id] ? 'on' : '') + '" data-rec-drug="' + esc(g.id + '|' + it.id) + '">' + esc(it.label) + '</button>'
        ).join('') + '</div>';
        for (const entry of gs.items) {
          const spec = (g.items || []).find((x) => x.id === entry.id);
          if (!spec) continue;
          const perLabel = entry.perDay === 0 ? 'при боли' : entry.perDay + ' р/д';
          h += '<div class="rec-item"><div class="rec-item-t">' + esc(spec.label) + (spec.dose ? ' <span style="color:#64748b;font-weight:500">· ' + esc(spec.dose) + '</span>' : '') + '</div>' +
            '<div class="rec-ctrls">' +
            '<span class="rec-step"><button type="button" data-rec-step="' + esc(g.id + '|' + entry.id + '|perDay|-1') + '">−</button><span>' + esc(perLabel) + '</span><button type="button" data-rec-step="' + esc(g.id + '|' + entry.id + '|perDay|1') + '">+</button></span>' +
            '<span class="rec-step"><button type="button" data-rec-step="' + esc(g.id + '|' + entry.id + '|days|-1') + '">−</button><span>' + entry.days + ' дн.</span><button type="button" data-rec-step="' + esc(g.id + '|' + entry.id + '|days|1') + '">+</button></span>' +
            '<input type="text" class="rec-timing" data-rec-timing="' + esc(g.id + '|' + entry.id) + '" value="' + esc(entry.timing || '') + '" placeholder="Комментарий к приёму">' +
            '</div></div>';
        }
      }
      h += '</div>';
    }

    // Контрольный осмотр / снятие швов
    const fu = builderState.followUp;
    h += '<div class="rec-grp"><div class="rec-grp-h"><span>' + esc(builder.followUp?.label || 'Контрольный осмотр') + '</span>' +
      '<button type="button" class="tg ' + (fu.enabled ? 'on' : '') + '" data-rec-fu="1"></button></div>';
    if (fu.enabled) {
      h += '<div class="rec-ctrls" style="margin-top:7px">' +
        [7, 10, 14].map((d) => '<button type="button" class="rec-chip ' + (fu.days === d ? 'on' : '') + '" data-rec-fud="' + d + '">' + d + ' дн.</button>').join('') +
        '<span class="rec-step"><button type="button" data-rec-fustep="-1">−</button><span>' + fu.days + ' дн.</span><button type="button" data-rec-fustep="1">+</button></span></div>';
    }
    h += '</div>';

    // Дополнительно (ручной ввод)
    h += '<div class="rec-grp"><div class="rec-grp-h" style="margin-bottom:6px"><span>Дополнительно (ручной ввод)</span></div>' +
      '<textarea class="rec-note" data-rec-note placeholder="Например: контрольный снимок, особые указания…">' + esc(builderState.note || '') + '</textarea></div>';
    h += '</div>';

    const foot = '<button type="button" class="btn sec2" data-rec-back="1">' + backText + '</button>' +
      '<span class="ftsp"></span>' +
      '<button type="button" class="btn sec2 ic" data-rec-cur-png="1" title="Скопировать PNG для мессенджера (Ctrl+V)">📋</button>' +
      '<button type="button" class="btn sec2" data-rec-cur-pdf="1" title="Скачать PDF">PDF</button>' +
      '<button type="button" class="btn pri" data-rec-cur-print="1"' + (busy ? ' disabled' : '') + '>🖨 Печать</button>';
    return { body: h, foot };
  }

  function renderInPrint(API) {
    if (isBuilderOpen()) return renderBuilder(API);
    if (viewMode === 'list') return renderList(API);
    return { body: '', foot: '' };
  }

  function bindInPrint(P, API) {
    const on = (sel, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener('click', (e) => fn(e.currentTarget, e)));

    on('[data-rec-list-back]', () => {
      if (returnTarget === 'svc') {
        closeAll();
        if (API.backToVisit) API.backToVisit();
        else API.rerender();
        return;
      }
      closeAll();
      API.rerender();
    });
    on('[data-rec-tab]', (el) => { activeCat = el.dataset.recTab; API.rerender(); });
    on('[data-rec-fav]', async (el) => {
      const id = el.dataset.recFav;
      if (globalThis.SQNSMZ_PREFS?.toggleRecFavorite) {
        const r = await globalThis.SQNSMZ_PREFS.toggleRecFavorite(id);
        if (!r?.ok) API.toast?.(r?.error || 'Не удалось обновить избранное', 'bad');
      }
      API.rerender();
    });
    on('[data-rec-open]', (el) => {
      const tpl = getTemplate(el.dataset.recOpen);
      if (!tpl) return;
      if (!tpl.builderId) {
        void printTemplate(tpl, null, API);
        return;
      }
      const fromSvcList = returnTarget === 'svc';
      initBuilderFor(tpl, { fromVisit: fromSvcList, returnTo: 'list' });
      API.rerender();
    });
    on('[data-rec-print]', async (el) => {
      const tpl = getTemplate(el.dataset.recPrint);
      if (!tpl) return;
      busy = true; API.rerender();
      try { await printTemplate(tpl, null, API); } finally { busy = false; API.rerender(); }
    });
    on('[data-rec-png]', async (el) => {
      const tpl = getTemplate(el.dataset.recPng);
      if (tpl) await copyPngForMessenger(tpl, null, API);
    });
    on('[data-rec-pdf]', async (el) => {
      const tpl = getTemplate(el.dataset.recPdf);
      if (tpl) await downloadPdf(tpl, null, API);
    });

    if (!isBuilderOpen()) return;
    const tpl = getTemplate(activeTplId);
    const builder = tpl?.builderId ? getCatalog().builders?.[tpl.builderId] : null;
    if (!tpl || !builder) return;

    on('[data-rec-back]', () => {
      if (returnTarget === 'svc') {
        closeAll();
        if (API.backToVisit) API.backToVisit();
        else API.rerender();
        return;
      }
      closeBuilder();
      viewMode = 'list';
      returnTarget = null;
      API.rerender();
    });
    P.querySelector('[data-rec-switch]')?.addEventListener('change', (e) => {
      const next = getTemplate(e.target.value);
      if (!next) return;
      if (!next.builderId) {
        void printTemplate(next, null, API);
        if (returnTarget === 'svc' && API.backToVisit) {
          closeAll();
          API.backToVisit();
        } else {
          openList({ returnTo: returnTarget === 'svc' ? 'svc' : null });
          API.rerender();
        }
        return;
      }
      initBuilderFor(next, { fromVisit: true, returnTo: returnTarget });
      API.rerender();
    });
    on('[data-rec-prev]', () => { showFixedPreview = !showFixedPreview; API.rerender(); });
    on('[data-rec-reset-tpl]', () => { initBuilderFor(tpl, { skipVisitRx: true, fromVisit: openedFromVisit }); API.rerender(); });
    on('[data-rec-master]', () => { builderState.enabled = !builderState.enabled; API.rerender(); });
    on('[data-rec-grp]', (el) => {
      const gid = el.dataset.recGrp;
      touched[gid] = 1;
      const g = builderState.groups[gid];
      g.enabled = !g.enabled;
      if (g.enabled && !g.items.length) {
        const spec = (builder.groups.find((x) => x.id === gid)?.items || [])[0];
        if (spec) g.items.push({ id: spec.id, perDay: spec.perDay, days: spec.days, timing: spec.timing || '' });
      }
      API.rerender();
    });
    on('[data-rec-drug]', (el) => {
      const [gid, did] = el.dataset.recDrug.split('|');
      touched[gid] = 1;
      const g = builderState.groups[gid];
      const idx = g.items.findIndex((x) => x.id === did);
      if (idx >= 0) g.items.splice(idx, 1);
      else {
        const spec = (builder.groups.find((x) => x.id === gid)?.items || []).find((x) => x.id === did);
        if (spec) g.items.push({ id: spec.id, perDay: spec.perDay, days: spec.days, timing: spec.timing || '' });
      }
      API.rerender();
    });
    on('[data-rec-step]', (el) => {
      const [gid, did, field, deltaS] = el.dataset.recStep.split('|');
      const delta = Number(deltaS);
      const entry = builderState.groups[gid]?.items?.find((x) => x.id === did);
      const spec = (builder.groups.find((x) => x.id === gid)?.items || []).find((x) => x.id === did);
      if (!entry || !spec) return;
      touched[gid] = 1;
      if (field === 'perDay') {
        entry.perDay = Math.max(spec.allowPrn ? 0 : 1, Math.min(6, entry.perDay + delta));
      } else if (field === 'days') {
        entry.days = Math.max(0, Math.min(60, entry.days + delta));
      }
      API.rerender();
    });
    P.querySelectorAll('[data-rec-timing]').forEach((inp) => {
      inp.addEventListener('keydown', (e) => e.stopPropagation());
      inp.addEventListener('input', () => {
        const [gid, did] = inp.dataset.recTiming.split('|');
        const entry = builderState.groups[gid]?.items?.find((x) => x.id === did);
        if (entry) entry.timing = inp.value.slice(0, 120);
      });
    });
    on('[data-rec-fu]', () => { builderState.followUp.enabled = !builderState.followUp.enabled; API.rerender(); });
    on('[data-rec-fud]', (el) => { builderState.followUp.days = Number(el.dataset.recFud) || 10; API.rerender(); });
    on('[data-rec-fustep]', (el) => {
      builderState.followUp.days = Math.max(1, Math.min(60, builderState.followUp.days + Number(el.dataset.recFustep)));
      API.rerender();
    });
    const noteEl = P.querySelector('[data-rec-note]');
    if (noteEl) {
      noteEl.addEventListener('keydown', (e) => e.stopPropagation());
      noteEl.addEventListener('input', () => { builderState.note = noteEl.value.slice(0, builder.noteMaxLength || 1000); });
    }
    on('[data-rec-def]', async (el) => {
      const act = el.dataset.recDef;
      if (act === 'menu') { tplDefMenu = tplDefMenu === 'menu' ? null : 'menu'; API.rerender(); return; }
      if (act === 'save') {
        tplDefMenu = null;
        const r = await globalThis.SQNSMZ_PREFS?.saveRecTemplateDefaults?.(tpl.id, clone(builderState));
        API.toast?.(r?.ok ? (r.pending ? 'Сохранено локально — отправим при связи' : r.localOnly ? 'Умолчания сохранены на этом ПК' : 'Мои умолчания сохранены') : (r?.error || 'Не удалось сохранить'), r?.ok ? 'ok' : 'bad');
        API.rerender();
        return;
      }
      if (act === 'reset') {
        tplDefMenu = null;
        const r = await globalThis.SQNSMZ_PREFS?.resetRecTemplateDefaults?.(tpl.id);
        if (r?.ok) {
          initBuilderFor(tpl, { skipVisitRx: true, fromVisit: openedFromVisit });
          API.toast?.(r.pending ? 'Сброс поставлен в очередь' : r.localOnly ? 'Умолчания сброшены на этом ПК' : 'Мои умолчания сброшены', 'ok');
        } else {
          API.toast?.(r?.error || 'Не удалось сбросить', 'bad');
        }
        API.rerender();
      }
    });
    on('[data-rec-cur-print]', async () => {
      busy = true; API.rerender();
      try { await printTemplate(tpl, builderState, API); } finally { busy = false; API.rerender(); }
    });
    on('[data-rec-cur-png]', async () => { await copyPngForMessenger(tpl, builderState, API); });
    on('[data-rec-cur-pdf]', async () => { await downloadPdf(tpl, builderState, API); });
  }

  /* ---------------- настройки клиники («Общие настройки → Рекомендации») ---------------- */
  function openSettings(API) {
    setTplId = null;
    setDraft = null;
    if (serverAddress()) {
      void refresh().then(() => { API?.rerender?.(); });
    }
  }
  function leaveSettings() { setTplId = null; setDraft = null; }
  function startEditClinic(tplId) {
    const tpl = getTemplate(tplId, true);
    if (!tpl) return;
    setTplId = tpl.id;
    setDraft = {
      printText: tpl.printText || tpl.defaultPrintText || '',
      printFormat: tpl.printFormat === 'a5' ? 'a5' : 'a4',
      hidden: !!tpl.hidden,
    };
  }
  function renderSettings() {
    const cat = getCatalog();
    if (setTplId && setDraft) {
      const tpl = getTemplate(setTplId, true);
      if (tpl) {
        return {
          body: '<div class="rec-top"><button type="button" class="rec-ic" data-recs-list="1">← К списку</button><h2>' + esc(tpl.title) + '</h2>' +
            (tpl.textOverridden || tpl.formatOverridden ? '<span class="rec-fmt a5">изменён</span>' : '') + '</div>' +
            '<div class="card">' +
            '<label style="display:block;font-size:11.5px;font-weight:700;color:#475569;margin-bottom:4px">Текст памятки (поддерживает <code>## Заголовок</code>, <code>- пункт</code>, <code>**жирный**</code>, <code>! важное</code>)</label>' +
            '<textarea class="rec-set-ta" data-recs-text>' + esc(setDraft.printText) + '</textarea>' +
            '<div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap">' +
            '<label style="font-size:12px;font-weight:700;color:#334155">Формат печати: ' +
            '<select data-recs-fmt style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px">' +
            '<option value="a4"' + (setDraft.printFormat === 'a4' ? ' selected' : '') + '>A4 (обычный)</option>' +
            '<option value="a5"' + (setDraft.printFormat === 'a5' ? ' selected' : '') + '>A5 (HP 4103dw · Лоток 1)</option>' +
            '</select></label>' +
            '<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#334155;cursor:pointer">' +
            '<input type="checkbox" data-recs-hidden' + (setDraft.hidden ? ' checked' : '') + '> Скрыть шаблон в клинике</label>' +
            '</div>' +
            '<div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap">' +
            '<button type="button" class="btn sec2" data-recs-demo="1">🖨 Пробная печать</button>' +
            '<button type="button" class="btn sec2" data-recs-reset="1">Сбросить к стандартному</button>' +
            '</div></div>',
          foot: '<button type="button" class="btn sec2" data-recs-list="1">← Назад</button><span class="ftsp"></span>' +
            '<button type="button" class="btn pri" data-recs-save="1"' + (setSaving ? ' disabled' : '') + '>Сохранить</button>',
        };
      }
      setTplId = null;
      setDraft = null;
    }

    let h = '<div class="hint" style="margin:0 0 10px">Общие тексты и формат печати (A4 / A5) для всей клиники.</div>';
    for (const c of cat.categories || []) {
      const list = (cat.templates || []).filter((t) => t.category === c.id).sort((a, b) => (a.order || 0) - (b.order || 0));
      if (!list.length) continue;
      h += '<div class="sec"><h2>' + esc(c.title) + '</h2>' + list.map((t) =>
        '<div class="rec-row"><button type="button" class="rec-row-main" data-recs-edit="' + esc(t.id) + '"><b>' + esc(t.title) +
        (t.printFormat === 'a5' ? ' <span class="rec-fmt a5">A5</span>' : ' <span class="rec-fmt">A4</span>') +
        (t.hidden ? ' <span class="rec-fmt">скрыт</span>' : '') +
        (t.textOverridden || t.formatOverridden ? ' <span class="rec-fmt a5">изменён</span>' : '') +
        '</b><small>' + (t.builderId ? 'Настраиваемый шаблон' : 'Фиксированный шаблон') + '</small></button>' +
        '<button type="button" class="pr-btn" data-recs-edit="' + esc(t.id) + '">Править</button></div>'
      ).join('') + '</div>';
    }
    return { body: h, foot: '<button type="button" class="btn sec2" data-recs-back="1">← Общие настройки</button>' };
  }

  function bindSettings(P, API) {
    const on = (sel, fn) => P.querySelectorAll(sel).forEach((el) => el.addEventListener('click', (e) => fn(e.currentTarget, e)));
    on('[data-recs-back]', () => API.back?.());
    on('[data-recs-list]', () => { setTplId = null; setDraft = null; API.rerender(); });
    on('[data-recs-edit]', (el) => { startEditClinic(el.dataset.recsEdit); API.rerender(); });

    if (!setTplId || !setDraft) return;
    const tpl = getTemplate(setTplId, true);
    if (!tpl) return;
    const ta = P.querySelector('[data-recs-text]');
    if (ta) {
      ta.addEventListener('keydown', (e) => e.stopPropagation());
      ta.addEventListener('input', () => { setDraft.printText = ta.value; });
    }
    P.querySelector('[data-recs-fmt]')?.addEventListener('change', (e) => { setDraft.printFormat = e.target.value === 'a5' ? 'a5' : 'a4'; });
    P.querySelector('[data-recs-hidden]')?.addEventListener('change', (e) => { setDraft.hidden = e.target.checked; });
    on('[data-recs-demo]', async () => {
      const previewTpl = { ...tpl, printText: setDraft.printText, printFormat: setDraft.printFormat };
      const st = tpl.builderId ? normalizeBuilderState(getCatalog().builders?.[tpl.builderId], tpl.builderDefaults) : null;
      await printTemplate(previewTpl, st, API);
    });
    on('[data-recs-save]', async () => {
      if (setSaving) return;
      if (!setDraft.printText.trim()) { API.toast?.('Текст памятки не может быть пустым', 'warn'); return; }
      setSaving = true; API.rerender();
      try {
        const addr = serverAddress();
        if (addr) {
          const cat = getCatalog();
          const res = await bridge('recSetClinic', {
            clinicOp: 'setTemplate',
            expectedRev: cat.clinicRev || 0,
            templateId: tpl.id,
            printText: setDraft.printText,
            printFormat: setDraft.printFormat,
            hidden: !!setDraft.hidden,
          });
          if (res?.ok && res.catalog) {
            acceptCatalog(addr, res.catalog);
            API.toast?.('Шаблон клиники сохранён', 'ok');
            setTplId = null; setDraft = null;
            return;
          }
          if (res?.code === 'conflict') {
            await refresh();
            API.toast?.('Текст изменился на другом ПК — загружена свежая версия', 'warn');
            startEditClinic(tpl.id);
            return;
          }
          if (!['local', 'offline', 'upgrade', 'bad_op'].includes(res?.code)) {
            API.toast?.(res?.error || 'Не удалось сохранить шаблон', 'bad');
            return;
          }
        }
        const ov = readLocalClinic();
        const entry = {};
        if (setDraft.printText !== tpl.defaultPrintText) entry.printText = setDraft.printText;
        if (setDraft.printFormat !== tpl.defaultPrintFormat) entry.printFormat = setDraft.printFormat;
        if (setDraft.hidden) entry.hidden = true;
        if (Object.keys(entry).length) ov.templates[tpl.id] = entry;
        else delete ov.templates[tpl.id];
        writeLocalClinic(ov);
        API.toast?.('Шаблон сохранён на этом ПК', 'ok');
        setTplId = null; setDraft = null;
      } finally { setSaving = false; API.rerender(); }
    });
    on('[data-recs-reset]', async () => {
      if (setSaving) return;
      setSaving = true; API.rerender();
      try {
        const addr = serverAddress();
        if (addr) {
          const cat = getCatalog();
          const res = await bridge('recSetClinic', {
            clinicOp: 'resetTemplate',
            expectedRev: cat.clinicRev || 0,
            templateId: tpl.id,
          });
          if (res?.ok && res.catalog) {
            acceptCatalog(addr, res.catalog);
            API.toast?.('Шаблон сброшен к стандартному', 'ok');
            setTplId = null; setDraft = null;
            return;
          }
          if (res?.code === 'conflict') {
            await refresh();
            API.toast?.('Версия изменилась — обновите список', 'warn');
            return;
          }
          if (!['local', 'offline', 'upgrade', 'bad_op'].includes(res?.code)) {
            API.toast?.(res?.error || 'Не удалось сбросить шаблон', 'bad');
            return;
          }
        }
        const ov = readLocalClinic();
        delete ov.templates[tpl.id];
        writeLocalClinic(ov);
        API.toast?.('Шаблон сброшен на этом ПК', 'ok');
        setTplId = null; setDraft = null;
      } finally { setSaving = false; API.rerender(); }
    });
  }

  function leave() { closeAll(); }

  globalThis.SQNSMZ_RECS = {
    css: CSS,
    getCatalog,
    getTemplate,
    templateTitle,
    refresh,
    setOnChange(fn) { onCatalogChange = typeof fn === 'function' ? fn : null; },
    isActive,
    visibleCount,
    openList,
    closeAll,
    isBuilderOpen,
    closeBuilder,
    openForScenario,
    renderInPrint,
    bindInPrint,
    openSettings,
    renderSettings,
    bindSettings,
    leaveSettings,
    leave,
    setVisitContext,
    getVisitRx,
    publishVisitRx,
    syncFromDiary,
    mapVisitRxToDiaryParams,
    _test: {
      FALLBACK_CATALOG,
      parseMarkupBlocks,
      renderMarkupHtml,
      normalizeBuilderState,
      mergeBuilderState,
      applyAllergyAdaptation,
      checkAllergyWarnings,
      formatPrescriptionData,
      formatDiaryRx,
      buildPrintHtml,
      buildPdfBytes,
      pickScenarioTemplate,
      initBuilderFor,
      startEditClinic,
      getBuilderState: () => clone(builderState),
      getActiveTplId: () => activeTplId,
      getAllergyNotes: () => [...allergyNotes],
      getFromDiaryBanner: () => fromDiaryBanner,
      resetAll() {
        serverCatalog = null;
        serverCatalogAddress = '';
        currentVisitKey = '';
        visitRx = null;
        closeAll();
        leaveSettings();
      },
      LOCAL_CLINIC_KEY,
    },
  };
})();
