// ==UserScript==
// @name         OMEGA N7 · разовый перенос
// @namespace    sqns-medzapis
// @version      0.4
// @match        https://app2.sqns.ru/admin*
// @noframes
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      app.omega-stom.ru
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/2370582f912c2ab5f16757a7e801a3a9b098a3de/sqns-link.js?v=1.6.18
// ==/UserScript==
(() => {
  'use strict';
  const w=unsafeWindow;
  const clinicalId = x => /^[1-9]\d{0,13}$/.test(String(x)) ? String(x) : null;
  const ownerId = v => clinicalId(v?.clientInfoID ?? v?.clientInfo?.id ?? v?.clientID);
  const visitIdentity = v => clinicalId(v?.id ?? v?.visitID);
  const DOCS = () => w.SQNSMZ_DOCTORS || null;
  const PRIMV = () => w.SQNSMZ_FORMULA;
  // Преобразования из engine.js пилота 1.29.4.36
  const DIARY_LABELS = {
    complaints: 'Жалобы', anamnesisMorbi: 'Анамнез стоматологический', anamnesisVitae: 'Общий анамнез', objective: 'Объективно',
    statusLocalis: 'Status localis', xray: 'Рентгенологически', diagnosis: 'Диагноз', treatment: 'Лечение', recommendations: 'Рекомендации', prognosis: 'Прогноз',
  };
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
  function visitSnapshot(c,v,saved=false) {
    const object=visitIdentity(v);
    if (!object || !Array.isArray(v.visitItems) || (ownerId(v) && ownerId(v)!==c.patient)) return;
    const rows=[];
    const num=x=>x==null || x==='' ? null : String(x).trim().replace(',','.');
    for (const it of v.visitItems) {
      if (!it) return;
      if (it.type && it.type!=='service') continue;
      if (!it.name || (it.teeth!=null && !Array.isArray(it.teeth))) return;
      const teeth=(it.teeth||[]).map(t=>String(t).trim().replace(/^([1-8])\.([1-8])$/,'$1$2'));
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
        if (!it || (it.content!=null && typeof it.content!=='string')) return;
        const {handle, name, title}=it.section||{name:'Без названия'};
        journalItems.push({section:{handle, name, title}, content:it.content||''});
      }
      journals.push({id,startDate:j.startDate,startTime:j.startTime,creatorID:j.creatorID,creator:j.creator,journalItems});
    }
    return journals;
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
  const valid=x=>/^[1-9]\d{0,13}$/.test(String(x));
  const owner=v=>String(v?.clientInfoID??v?.clientID??v?.clientInfo?.id??'');
  function page(json){
    const found=[];
    function walk(v,d){
      if(!v||typeof v!=='object'||Array.isArray(v)||d>7)return;
      if(Array.isArray(v.visits))found.push(v.visits);
      for(const child of Object.values(v))walk(child,d+1);
    }
    walk(json,0);
    if(found.length!==1)throw Error('history_shape');
    return found[0];
  }
  async function history(patient,get,firstPath){
    if(!valid(patient))throw Error('patient');
    const base='/admin/clientInfo/caseHistory/clientID/'+patient;
    // Начальный путь задаётся по штатному чтению. Дальше offset по числу полученных строк.
    if(firstPath!==base&&!firstPath.startsWith(base+'/'))throw Error('history_path');
    const rows=new Map();let previousSize=0;const conflicts=new Map();
    for(let offset=0,n=0;n<200;n++){
      const result=await get(offset?base+'/offset/'+offset:firstPath);
      const part=page(result);
      if(!part.length){if(result?.pageEnd===false)add('miss_pagination');break}
      for(const v of part){
        const id=String(v?.id??v?.visitID);
        if(!valid(id)||owner(v)!==String(patient))throw Error('history_owner');
        if(rows.has(id)){
          add('overlap');
          const old=rows.get(id),c={patient};
          const fields=x=>[visitSnapshot(c,x),journalItemsOf(c,x),x.date,x.startDate,x.employeeID];
          if(JSON.stringify(fields(old))!==JSON.stringify(fields(v)))conflicts.set(id,[...(conflicts.get(id)||[old]),v]);
          continue;
        }
        rows.set(id,v);
      }
      if(offset&&rows.size<=previousSize){
        if(part.length>=15&&result?.pageEnd!==true)add('miss_pagination');
        break;
      }
      previousSize=rows.size;
      offset+=part.length;
      if(result?.pageEnd===true||(part.length<15&&result?.pageEnd!==false))break;
      if(n===199)add('miss_pagination');
    }
    for(const [id,versions] of conflicts){
      let detail;
      try{
        const data=await get('/admin/visit/'+config.method+'/id/'+id);
        detail=visitModels(data,patient,id).find(x=>Array.isArray(x.visitItems)&&Array.isArray(x.journals)&&versions.every(v=>(!v.visitItems?.length||x.visitItems.length)&&(!v.journals?.length||x.journals.length)));
      }catch(e){if(e.stop)throw e}
      if(detail){rows.set(id,detail);add('resolvedOverlap')}
      else{rows.delete(id);add('miss_overlap')}
    }
    return [...rows.values()];
  }
  // Одна общая формула. Для данных из формы визита проверяем обе связи.
  function commonFormula(patient,model,visit=null){
    if(!valid(patient)||!model||!Object.hasOwn(model,'dentalFormula'))return null;
    if(visit===null){
      if(String(model.id)!==String(patient)||(owner(model)&&owner(model)!==String(patient)))return null;
    }else if(!valid(visit)||owner(model)!==String(patient)||String(model.id??model.visitID)!==String(visit))return null;
    let snapshot;
    try{snapshot=w.SQNSMZ_FORMULA?.clinicalSnapshot(model.dentalFormula);}catch{return null;}
    if(!snapshot?.teeth||!Object.keys(snapshot.teeth).length)return null;
    return {patient:String(patient),block:'formula',object:String(patient),rows:[snapshot],saved:false};
  }

  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const stop=code=>{throw Object.assign(Error(),{stop:code})};
  const check=ok=>{if(!ok)throw Error()};
  const planId=z=>clinicalId(z?.id??z?.treatmentPlanID);
  const routes=new Set(), refs=new Map();
  function record(entries){
    for(const e of entries){
      const u=new URL(e.name);
      if(u.origin===location.origin&&!u.search&&/^\/admin\/(clientInfo\/caseHistory|visit)\//i.test(u.pathname))
        routes.add(u.pathname);
    }
  }
  const obs=new PerformanceObserver(l=>record(l.getEntries()));
  obs.observe({type:'resource',buffered:true});
  const tabs=()=>document.querySelectorAll('[ng-controller="TreatmentPlanTab"]');
  const timer=setInterval(()=>{
    try{
      for(const el of tabs())for(let s=w.angular.element(el).scope();s;s=s.$parent){
        if(!Array.isArray(s.treatmentPlans)||!s.getClientInfo)continue;
        const p=clinicalId(s.getClientInfo()?.id), ids=s.treatmentPlans.map(planId);
        if(p&&ids.length&&ids.every(Boolean))refs.set(p,ids);
        break;
      }
    }catch{}
  },350);
  let actor,instance,key,config,stats,next=0,busy=false,cancel=false;
  const show=status=>{stats.status=status;w.N7=JSON.parse(JSON.stringify(stats))};
  const add=k=>stats[k]=(stats[k]||0)+1;
  function active(){
    if(cancel)stop('PAUSED');
    if(!OMEGA_LINK.valid(actor,instance))stop('SESSION');
  }
  async function get(path,parse=x=>x){
    for(let i=0;i<3;i++){
      await sleep(Math.max(0,next-Date.now()));
      active();
      next=Date.now()+2000;
      try{
        const r=await fetch(path,{mode:'same-origin',credentials:'same-origin',cache:'no-store',
          redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'}});
        if([401,403].includes(r.status)||r.type==='opaqueredirect')stop('SESSION');
        if(r.status===429){
          const h=r.headers.get('Retry-After');
          next=Date.now()+Math.max(30000,Number(h)*1000||Date.parse(h)-Date.now()||0);
          if(i===2)stop('RATE_LIMIT');
        }
        check(r.ok);
        const body=await r.text();
        if(/^\s*</.test(body)&&/login|password/i.test(body))stop('SESSION');
        return parse(JSON.parse(body));
      }catch(e){
        if(e.stop||i===2)throw e;
        add('retries');next=Math.max(next,Date.now()+4000*(i+1));
      }
    }
  }
  function learn(){
    if(refs.size!==1)stop('ONE_TEST_CARD');
    const [[p,ids]]=[...refs];
    const base='/admin/clientInfo/caseHistory/clientID/'+p;
    const h=[...routes].find(x=>x.startsWith(base+'/')&&!/\/(wid|offset)\//i.test(x))||
      [...routes].find(x=>x===base||x===base+'/offset/0');
    if(!h)stop('NO_HISTORY_ROUTE');
    const suffix=h.slice(base.length);
    check(!suffix.split('/').includes(p));
    const methods=[...routes].map(x=>x.match(/^\/admin\/visit\/(\w+)\/page\/\d+\/wid\/[^/]+\/id\/(\d+)\/sessionKeyAction/i)).filter(Boolean);
    const method=methods.length&&methods.every(m=>m[1]===methods[0][1])?methods[0][1]:null;
    stats.visitRoute=!!method;
    return {p,ids,suffix,method};
  }
  function list(json,p){
    if(!config.path){
      const paths=[];
      function walk(x,path){
        if(!x||typeof x!=='object'||path.length>7)return;
        if(Array.isArray(x)){
          if(x.length===config.ids.length&&x.every(z=>ownerId(z)===p&&config.ids.includes(planId(z))))paths.push(path);
        }else for(const [k,v] of Object.entries(x))walk(v,[...path,k]);
      }
      walk(json,[]);
      check(paths.length===1);
      config.path=paths[0];
    }
    let a=json;
    for(const k of config.path){
      check(a?.hasMore!==true&&a?.pageEnd!==false&&!(Number(a?.lastPage)>1));
      a=a?.[k];
    }
    check(Array.isArray(a)&&a.every(z=>ownerId(z)===p&&planId(z)));
    const ids=a.map(planId);
    check(new Set(ids).size===ids.length);
    return ids;
  }
  async function send({block,object,patient,rows}){
    if(!rows.length)return;
    const data={op:'clinical',clinicalVersion:1,kind:'snapshot',base:0,block,object,patient,rows,
      operation:crypto.randomUUID().replaceAll('-','')};
    for(let i=0;i<3;i++){
      active();
      const r=await OMEGA_LINK.post('/api/server/v1/calendar',data,instance,15000,actor,actor);
      if(r.ok&&r.operation===data.operation&&r.rev===1){add('written');return}
      if(r.code==='clinical_conflict'){add('protected');return}
      if(r.code==='invalid'){add('invalid');return}
      if(r.code!=='offline'||i===2)stop('OMEGA');
      await sleep(4000*(i+1));
    }
  }
  function visitModels(json,patient,id){
    return [json?.model,json?.visit,json?.data?.model,json?.data?.visit,json?.data,json]
      .filter(m=>ownerId(m)===patient&&visitIdentity(m)===id);
  }
  function journalReason(v){
    if(!Array.isArray(v.journals))return 'noList';
    if(v.journals.some(j=>!Array.isArray(j?.journalItems)))return 'noItems';
    if(v.journals.some(j=>!j.journalItems.length))return 'emptyItems';
    if(v.journals.some(j=>j.journalItems.some(it=>!it?.section)))return 'noSection';
    return 'invalidOrLarge';
  }
  async function readDiary(c,v){
    const snapshot=m=>journalSnapshot(c,m,journalItemsOf(c,m));
    const direct=snapshot(v);
    if(direct)return direct;
    add('diary_'+journalReason(v));
    if(!config.method)return;
    const id=visitIdentity(v);
    const json=await get('/admin/visit/'+config.method+'/id/'+id);
    for(const m of visitModels(json,c.patient,id)){
      if(!Array.isArray(m.journals))continue;
      const original=v.journals??[];
      const jid=j=>clinicalId(j?.id??j?.journalID);
      if(!Array.isArray(original)||original.some(j=>!jid(j)||
        !m.journals.some(x=>jid(x)===jid(j))))continue;
      const block=snapshot({...v,journals:m.journals});
      if(block?.rows.length){add('diaryRecovered');return block}
    }
  }
  async function one(patient,test,missing=null){
    const need=name=>!missing||missing.includes('miss_'+name);
    const allHistory=need('history');
    const c={patient},sq=w.SQNSMZ_PLANVIEW?.sq,prep=w.SQNSMZ_PREP;
    if(!sq?.clinicalPlanIn||!prep?.parsePrep)stop('PILOT');
    const items=[];
    let visits=[],ids=[];
    async function part(name,fn){
      show(name);
      try{await fn()}catch(e){if(e.stop)throw e;add('miss_'+name);if(['history_owner','history_overlap','history_shape','history_limit','plan_model','plan_rows','prep_data'].includes(e.message))add(e.message)}
    }
    if(allHistory||need('visit')||need('journal'))await part('history',async()=>{
      visits=await history(patient,path=>get(path,x=>{if(path.includes('/caseHistory/'))page(x);return x}),
        '/admin/clientInfo/caseHistory/clientID/'+patient+config.suffix);
      for(const v of visits){
        add('visits');
        if(allHistory||need('visit')){
        let b=visitSnapshot(c,v);
        if(!b&&config.method){
          const id=visitIdentity(v);
          try{
            const detail=await get('/admin/visit/'+config.method+'/id/'+id);
            for(const model of visitModels(detail,patient,id)){
              const candidate=visitSnapshot(c,model);
              if(candidate?.rows.length){b=candidate;break}
            }
          }catch(e){if(e.stop)throw e}
        }
        if(b){items.push(b);stats.teethLinks+=b.rows.reduce((n,r)=>n+r.teeth.length,0)}
        else {
          add('miss_visit');
          add(!Array.isArray(v.visitItems)?'noVisitItems':v.visitItems.some(it=>it?.teeth!=null&&(!Array.isArray(it.teeth)||it.teeth.some(t=>!/^([1-8])\.?([1-8])$/.test(String(t).trim()))))?'invalidTeeth':'invalidService');
        }
        }
        if(!allHistory&&!need('journal'))continue;
        try{
          const j=await readDiary(c,v);
          if(j){items.push(j);stats.journals+=j.rows.length}
          else add('miss_journal');
        }catch(e){if(e.stop)throw e;add('miss_journal')}
      }
    });
    if(need('plan')||need('list'))await part('list',async()=>{
      ids=await get('/admin/treatmentPlan/clientInfoJson/clientInfoID/'+patient,x=>list(x,patient));
      stats.carriers+=ids.length;
    });
    for(const id of ids)await part('plan',async()=>{
      const blocks=await get('/admin/treatmentPlan/getJson/id/'+id,json=>{
        const m=sq.clinicalPlanModel(json,id,patient,v=>Object.hasOwn(v,'comment')&&Object.hasOwn(v,'title'));
        if(!m||sq.clinicalPlanDeleted(m))throw Error('plan_model');
        const result=[],system=!!prep.isSys(m);
        const memory=String(m.comment||'').includes('[sqnsmz-mem:v1]');
        if(memory)add('memoryCarrier');
        if(!system&&!memory){
          let rows=sq.clinicalPlanIn(json,id,patient);
          if(!rows?.length&&Array.isArray(m.treatmentPlanItems)&&!m.treatmentPlanItems.length&&m.treatmentPlanStages==null)
            rows=sq.clinicalPlanIn({...m,treatmentPlanStages:[]},id,patient);
          if(!rows?.length){
            add('miss_plan');
            add(!Array.isArray(m.treatmentPlanItems)?'noPlanItems':!Array.isArray(m.treatmentPlanStages)?'noStages':'invalidPlanRows');
          }else
          result.push({patient,block:'plan',object:id,rows});
        }
        if(prep.MARK&&String(m.comment||'').includes(prep.MARK)){
          const recipe=prep.parsePrep(m);
          if(!recipe)throw Error('prep_data');
          result.push({patient,block:'prep',object:id,rows:[{title:system?'':String(m.title??''),system,active:!!+m.applied,recipe}]});
        }
        return result;
      });
      for(const b of blocks){items.push(b);add(b.block)}
    });
    let formula=null;
    if(allHistory&&config.method&&visits.length&&(test||config.formula)){
      const id=visitIdentity(visits[0]);
      await part('formula',async()=>{
        const json=await get('/admin/visit/'+config.method+'/id/'+id);
        for(const m of [json?.model,json?.visit,json?.data?.model,json?.data?.visit,json?.data,json]){
          formula=commonFormula(patient,m,id);
          if(formula)break;
        }
      });
    }
    if(test)config.formula=!!formula;
    if(formula){items.push(formula);add('formula')}else if(allHistory)add('formulaPending');
    if(test&&(!visits.length||!ids.length||Object.keys(stats).some(k=>k.startsWith('miss_')&&k!=='miss_formula'&&k!=='miss_journal')))stop('TEST_INCOMPLETE');
    show('write');
    for(const item of items)await send(item);
  }
  async function run(test,file,retry=false){
    if(busy)return;
    busy=true;cancel=false;
    stats={visits:0,carriers:0,journals:0,teethLinks:0,written:0,protected:0,done:0};
    show('START');
    try{
      await navigator.locks.request('omega-n7',{ifAvailable:true},async held=>{
        if(!held)stop('BUSY');
        if([...tabs(),...document.querySelectorAll('[ng-controller="CaseHistory"]')].some(el=>el.getClientRects().length))stop('CLOSE_CARD');
        obs.disconnect();clearInterval(timer);
        instance=OMEGA_LINK.config()?.instance;
        actor=await OMEGA_LINK.verify();
        if(!actor||!instance)stop('SESSION');
        next=Date.now()+2000;
        key='n7:'+instance+JSON.stringify(actor);
        if(test){
          config=learn();
          if(!window.confirm('Н7. Записать отсутствующие данные одной открывавшейся тестовой карты в ОМЕГУ?'))stop('CANCELLED');
          await one(config.p,true);
          if(stats.invalid)stop('INVALID');
          GM_setValue(key,JSON.stringify({suffix:config.suffix,path:config.path,method:config.method,formula:config.formula}));
          show(stats.miss_journal?'TEST_DONE_WITH_GAPS':'TEST_DONE');
          return;
        }
        config=JSON.parse(GM_getValue(key,'null'));
        if(!config)stop('TEST_REQUIRED');
        const original=retry?JSON.parse(GM_getValue(key+':retry03','null')):null;
        if(retry&&(!original?.gaps?.length||original.stats.done!==original.ids.length))stop('NO_COMPLETED_RUN');
        const ids=retry?original.gaps.map(([i])=>original.ids[i]):JSON.parse(await file.text()).map(String);
        if(!ids.length||!ids.every(valid)||new Set(ids).size!==ids.length)stop('CATALOG');
        const progress=key+(retry?':retry04':':progress');
        const prev=JSON.parse(GM_getValue(progress,'null'));
        if(prev){
          if(JSON.stringify(ids)!==JSON.stringify(prev.ids))stop('CATALOG_CHANGED');
          stats=prev.stats;
        }
        stats.total=ids.length;
        if(!window.confirm((retry?'Н7. Дочитать пропуски? Осталось пациентов: ':'Н7. Запустить перенос в ОМЕГУ? Осталось пациентов: ')+(ids.length-stats.done)))stop('CANCELLED');
        const gaps=prev?.gaps||[];
        let bad=0;
        while(stats.done<ids.length){
          const before={...stats};
          if(stats.done%25===0){
            active();
            await sleep(Math.max(0,next-Date.now()));
            if(!await OMEGA_LINK.verify())stop('SESSION');
            next=Date.now()+2000;
          }
          await one(ids[stats.done],false,retry?original.gaps[stats.done][1]:null);
          const missed=Object.keys(stats).filter(k=>(k.startsWith('miss_')||k==='invalid')&&stats[k]>(before[k]||0));
          if(missed.length)gaps.push([stats.done,missed]);
          bad=missed.some(k=>['miss_history','miss_list','invalid'].includes(k))?bad+1:0;
          stats.done++;
          stats.withErrors=gaps.length;
          GM_setValue(progress,JSON.stringify({ids,stats,gaps}));
          if(bad>=3)stop('REPEATED_ERRORS');
        }
        show(gaps.length?'DONE_WITH_GAPS':'DONE');
      });
    }catch(e){stats.at=stats.status;show(e.stop||'ERROR')}
    finally{busy=false}
  }
  w.N7={status:'WATCHING'};
  w.N7test=()=>{void run(true)};
  w.N7retry=()=>{void run(false,null,true)};
  w.N7pause=()=>{cancel=true};
  w.N7start=()=>{
    const input=document.createElement('input');
    input.type='file';input.accept='.json';
    input.onchange=()=>{if(input.files.length)void run(false,input.files[0])};
    input.click();
  };
})();
