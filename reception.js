/* Приём — расписание врача на сегодня */
(() => {
  'use strict';
  const sched = () => globalThis.SQNSMZ_SCHED;
  const patients = () => globalThis.SQNSMZ_PATIENTS;
  const clock = d => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const dateLabel = d => d.toLocaleDateString('ru-RU', {weekday:'short', day:'numeric', month:'long'});
  const birth = s => String(s || '').replace(/^(\d{4})-(\d{2})-(\d{2}).*/, '$3.$2.$1');
  const person = p => ({ id:String(p.id), full:[p.ln,p.fn,p.pn].filter(Boolean).join(' ') || p.full, tel:p.tel || '', birth:birth(p.birth) });
  const eventKey = x => 'event:' + x.id;
  const ruleKey = x => 'rule:' + JSON.stringify([x.title.trim().toLocaleLowerCase('ru'), x.allDay ? 'day' : clock(x.s)]);
  const record = x => x.notes[eventKey(x)] || {};
  const linked = x => record(x).person || x.patientInfo || x.autoPerson;
  const hidden = x => record(x).hidden || (!linked(x) && x.notes[ruleKey(x)]);
  const expires = x => x.e.getTime() + 86400000 * 7;
  const theme = `
  :host{all:initial;position:fixed;z-index:2147482999;width:min(380px,calc(100vw - 12px));font:14px/1.4 system-ui,sans-serif;color:#17233b}
  :host([hidden]){display:none!important}*{box-sizing:border-box}section{display:flex;flex-direction:column;max-height:min(74vh,720px);background:#fff;border:1px solid #cbd5e1;border-radius:17px;box-shadow:0 12px 42px #20304c33;overflow:hidden}
  header{display:flex;align-items:center;gap:7px;padding:12px 13px;background:linear-gradient(115deg,#edf9f7,#eef2ff);cursor:move;touch-action:none;user-select:none}
  header div,.details{flex:1;min-width:0}strong{font-size:17px}small{display:block;color:#54647a;font-size:12px;overflow-wrap:anywhere}
  button,input{font:inherit}button{border:0;border-radius:9px;padding:5px 8px;background:#eef2ff;color:#4338ca;cursor:pointer;font-size:12px;font-weight:650}button:hover{background:#dfe6fe}button:focus-visible,input:focus-visible{outline:2px solid #6366f1}button:disabled{opacity:.55}
  header button,.cross{font-size:16px;background:transparent;color:#475569}nav,.row,.actions{display:flex;align-items:center;gap:6px}nav{padding:8px 13px;justify-content:space-between;border-bottom:1px solid #e2e8f0;font-size:12px}label{cursor:pointer}input{accent-color:#0f766e}
  main{overflow:auto;overscroll-behavior:contain;padding:4px 10px 8px}.row{align-items:flex-start;padding:9px 2px;border-bottom:1px solid #eef2f6}
  time{font-weight:700;color:#0f766e;min-width:42px;font-variant-numeric:tabular-nums}.name{padding:0;text-align:left;background:transparent;font-size:14px;color:#17233b;overflow-wrap:anywhere}.actions{margin-top:5px;flex-wrap:wrap}
  .now{display:flex;align-items:center;gap:6px;color:#0f766e;font-size:11px;font-weight:700}.now:after{content:'';height:1px;background:#38a89b;flex:1}
  aside{background:#f4f6fb;border-radius:10px;padding:9px;margin:3px 0;font-size:13px}aside input[type=search]{width:100%;margin:6px 0;padding:7px;border-radius:8px;border:1px solid #b8c5d6}.result{display:block;width:100%;text-align:left;margin:3px 0}
  :host{max-width:100vw;max-height:100vh}section{height:100%;max-height:none;background:#f8fafc;border:0;border-radius:20px;box-shadow:0 24px 64px rgba(15,23,42,.28)}
  header{flex:none;padding:16px 18px;background:linear-gradient(135deg,#0ea5a3,#6366f1);color:white;gap:12px}
  header>span{font-size:26px}header small{color:white;opacity:.85;font-weight:500;margin-top:2px}
  header button{border:0;background:rgba(255,255,255,.18);color:white;width:32px;height:32px;border-radius:10px;font-size:18px;padding:0}
  header button:hover{background:rgba(255,255,255,.3)}nav{background:white}
  nav label,aside label{display:inline-flex;align-items:center;gap:8px;font-weight:600}
  input[type=checkbox]{appearance:none;flex:none;position:relative;width:40px;height:22px;border-radius:22px;background:#cbd5e1;margin:0;cursor:pointer;transition:background .2s}
  input[type=checkbox]:after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:white;transition:left .2s}
  input[type=checkbox]:checked{background:#6366f1}input[type=checkbox]:checked:after{left:21px}
  main{flex:1;min-height:0;padding:8px 12px 12px}
  .hlabel{font-size:11px;font-weight:750;color:#64748b;font-variant-numeric:tabular-nums;margin:10px 0 4px;letter-spacing:.03em}
  .entry{display:flex;align-items:center;gap:4px;margin:4px 0;--accent:#0f766e;--wash:#fff}
  .entry[data-state=past]{--accent:#94a3b8;--wash:#f1f5f9}.entry[data-state=current]{--accent:#4f46e5;--wash:#eef2ff}
  .patient{flex:1;min-width:0;padding:8px 10px;text-align:left;background:var(--wash);color:#182637;border:1px solid #dbe3eb;border-left:4px solid var(--accent);border-radius:11px}
  .patient:hover{border-color:var(--accent);background:var(--wash)}.entry[data-state=past] .patient{color:#536174}
  .patient b{display:block;font-size:14px;line-height:1.28;overflow-wrap:anywhere}.patient small{font-weight:500;line-height:1.35;margin-top:3px}
  .bindtag{display:inline-block;margin-left:6px;color:#865312;background:#fff0ce;border-radius:6px;padding:1px 5px;font-weight:700;font-size:10px}
  .quick{flex:none;width:34px;height:34px;border:1px solid #dbe3eb;background:white;border-radius:10px;font-size:17px;padding:0}.quick:hover{background:#eef2ff}
  .more{width:21px;padding:4px 0;color:#64748b;background:transparent}
  .now{color:#4338ca;margin:6px 0}.now:after{background:#a5b4fc}
  .detail:not(:empty){position:relative;background:white;border-top:1px solid #cbd5e1;padding:8px 32px 12px 12px;max-height:48%;overflow:auto}.dismiss{position:absolute;right:6px;top:6px}
  .detail:not(:empty){padding:9px 12px}.detail .row{padding-right:26px;border:0}
  .patient[aria-pressed=true]{outline:2px solid #818cf8;outline-offset:-2px}
  .patient-tools{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;margin:6px 0}
  .patient-tools .quick{position:relative;width:100%;height:40px;padding:0;background:#dbeafe;border:1px solid #a9c7ee;color:#27497b;border-radius:10px;font:700 19px/1 system-ui}
  .patient-tools .quick:hover:enabled{background:#c4ddff;border-color:#739fe3}.patient-tools .quick:disabled{opacity:.68;cursor:default}
  .plus{position:absolute;right:2px;bottom:2px;background:#385dae;color:white;border-radius:6px;min-width:13px;font:700 12px/14px system-ui}
  .count:not(:empty){position:absolute;left:3px;top:3px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:#ea580c;color:#fff;font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2px solid #fff}.manage{display:flex;gap:12px}.manage button{font-size:11px;background:transparent;color:#5a6881;padding:2px}
  .grip{height:12px;width:22px;align-self:flex-end;margin-right:5px;cursor:nwse-resize;touch-action:none;background:repeating-linear-gradient(135deg,transparent 0 3px,#94a3b8 3px 4px);clip-path:polygon(100% 0,100% 100%,0 100%)}
  .msg{color:#53647a;font-size:13px;padding:8px}.error{color:#984121}
  `;
  let host, root, api, rows=[], day, doctor, message='', editor, busy=false, loading=false, seq=0, timer, tick=0, showHidden=false, first=true;
  let clinic=[], shifts=null, selected=null;
  const profiles=new Map(), lookups=new Map();
  const fold=s=>String(s || '').toLocaleLowerCase('ru').replace(/ё/g,'е');
  function namePrefix(title){
    const first=String(title || '').trim().match(/^([а-яё]+(?:-[а-яё]+)*)(?=$|[\s,.;:()–—])/iu);
    if(!first)return [];
    const tail=String(title).trim().slice(first[0].length).replace(/^[\s,]+/u,'');
    const words=tail.match(/^([а-яё]+(?:-[а-яё]+)*)(?=$|[\s.,;:()–—])(?:[\s.,]+([а-яё]+(?:-[а-яё]+)*)(?=$|[\s.,;:()–—]))?/iu);
    if(!words)return [fold(first[1])];
    return [fold(first[1]),fold(words[1]),fold(words[2])];
  }
  function candidates(names,page){
    const family=Array.from(new Map(page.list.filter(p=>p.id && fold(p.ln)===names[0]).map(p=>[String(p.id),p])).values());
    let chosen=family.length===1 ? family[0] : null;
    if(!chosen && names[1]){
      let given=names[1], middle=names[2];
      // Короткое полное имя учитываем прежде, чем разбирать две буквы как инициалы.
      if(given.length===2 && !family.some(p=>fold(p.fn)===given)){
        middle=given[1];given=given[0];
      }
      const matches=(value,part)=>part.length===1 ? fold(value).startsWith(part) : fold(value)===part;
      const byName=family.filter(p=>matches(p.fn,given));
      const byBoth=middle ? byName.filter(p=>matches(p.pn,middle)) : [];
      if(byBoth.length===1)chosen=byBoth[0];
      else if(byName.length===1 && (!middle || middle.length>1 && given.length>1))chosen=byName[0];
    }
    const single=page.complete && chosen ? person(chosen) : null;
    return {hits:single ? [single] : family.map(person), single};
  }
  function surnamePage(name){
    const cached=lookups.get(name);
    if(cached && Date.now()-cached.at<300000)return cached.task;
    const task=patients().surnamePage(name).catch(e=>{lookups.delete(name);throw e;});
    lookups.set(name,{task,at:Date.now()});return task;
  }
  let followed=null;
  let shiftOnly=true;
  function el(tag, text, cls) {
    const n=document.createElement(tag); if (text != null) n.textContent=text; if (cls) n.className=cls; return n;
  }
  function button(label, fn, title, cls) {
    const b=el('button',label,cls); b.type='button'; b.title=title || label;if(cls==='quick')b.setAttribute('aria-label',b.title); b.disabled=busy;
    b.onclick=async () => { try { await fn(); } catch(err) { message=err.message || String(err); paint(); } }; return b;
  }
  function place(x,y) {
    host.style.left=Math.max(0,Math.min(x,innerWidth-host.offsetWidth))+'px';
    host.style.top=Math.max(0,Math.min(y,innerHeight-host.offsetHeight))+'px';
  }
  function size(w,h) {
    host.style.width=Math.min(Math.max(290,w),innerWidth)+'px';
    host.style.height=Math.min(Math.max(215,h),innerHeight)+'px';
  }
  function mount() {
    host=el('div'); root=host.attachShadow({mode:'open'}); root.innerHTML='<style>'+theme+(globalThis.SQNSMZ_GENERAL?.css || '')+'</style><section aria-label="Приём"><header><span aria-hidden="true">🕘</span><div><strong>Приём</strong><small></small>'+(globalThis.SQNSMZ_GENERAL?.statusHtml || '')+'</div></header><nav></nav><main></main><div class="detail"></div><div class="grip" title="Изменить размер"></div></section>';
    document.body.append(host);
    globalThis.SQNSMZ_GENERAL?.track(root);
    const head=root.querySelector('header');
    head.append(button('↻',()=>load(false),'Обновить расписание'),button('−',minimize,'Свернуть приём'));
    let drag;
    head.onpointerdown=e=>{ if(e.target.closest('button') || e.button!==0) return; drag=[e.clientX-host.offsetLeft,e.clientY-host.offsetTop]; head.setPointerCapture(e.pointerId); };
    head.onpointermove=e=>{ if(drag) place(e.clientX-drag[0],e.clientY-drag[1]); };
    head.onlostpointercapture=()=>{drag=null;localStorage.setItem('sqns.reception.position',JSON.stringify([host.offsetLeft,host.offsetTop]));};
    const grip=root.querySelector('.grip');let start;
    grip.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();start=[e.clientX,e.clientY,host.offsetWidth,host.offsetHeight];grip.setPointerCapture(e.pointerId);};
    grip.onpointermove=e=>{if(start)size(Math.min(innerWidth-host.offsetLeft,start[2]+e.clientX-start[0]),Math.min(innerHeight-host.offsetTop,start[3]+e.clientY-start[1]));};
    grip.onlostpointercapture=()=>{start=null;localStorage.setItem('sqns.reception.size',JSON.stringify([host.offsetWidth,host.offsetHeight]));};
    let saved;try{saved=JSON.parse(localStorage.getItem('sqns.reception.size'));}catch{}
    size(saved?.[0] || 420,saved?.[1] || Math.min(640,innerHeight*.72));
    let pos; try {pos=JSON.parse(localStorage.getItem('sqns.reception.position'));} catch {}
    place(pos?.[0] ?? 22,pos?.[1] ?? 66);
    window.addEventListener('resize',()=>{if(!host.hidden){size(host.offsetWidth,host.offsetHeight);place(host.offsetLeft,host.offsetTop);}});
  }
  function minimize() {host.hidden=true; seq++; clearInterval(timer); loading=false;}
  function ctx(){return sched().receptionDoctor();}
  function current(){return !host.hidden && String(ctx()?.eid)===String(doctor?.eid) && day?.toDateString()===new Date().toDateString();}
  async function load(reset) {
    if(busy)return;
    reset=reset || !current();
    const token=++seq; doctor=ctx(); day=new Date(); day.setHours(0,0,0,0);
    if(reset){followed=null;rows=[];selected=null;shifts=null;clinic=[];editor=null;first=true;showHidden=false;profiles.clear();lookups.clear();}
    message='';loading=true;paint();
    try {
      if(!doctor?.eid) throw Error('Выберите врача в SQNS');
      const list=await sched().receptionDay(doctor,day);
      if(token!==seq || !current())return;
      rows=list.events; shifts=list.shifts;clinic=list.clinic;
    } catch(e){if(token===seq){message=e.message;rows=[];}}
    finally{if(token===seq){loading=false;paint();}}
    if(token!==seq || !current())return;
    const queue=rows.slice().sort((a,b)=>Number(visibleShift(b))-Number(visibleShift(a)));
    async function enrich(){
      while(queue.length && token===seq && current()){
        const x=queue.shift(), p=x.patientInfo;
        try{
          if(p?.id && p.full && !profiles.has(p.id)){
            const found=(await patients().find(p.full)).find(v=>String(v.id)===String(p.id));
            if(found && token===seq)profiles.set(p.id,person(found));
          }else if(!p && !record(x).person && !hidden(x) && !x.allDay){
            const names=namePrefix(x.title);
            if(!names.length)continue;
            const result=candidates(names,await surnamePage(names[0]));
            if(token!==seq || !current())return;
            x.autoPerson=result.single;x.matches=result.hits;
            if(editor?.x===x && editor.mode==='bind')root.querySelector('.suggestions')?.replaceChildren(...suggestions(x));
          }
        }catch{/* Ручной поиск доступен при сбое фонового запроса. */}
      }
    }
    await Promise.all([enrich(),enrich()]);
    if(token===seq && !editor && !busy)paint();
  }
  function visibleShift(x) {
    const ranges=shiftOnly && x.shifts ? x.shifts : clinic;
    return ranges.some(([a,b])=>{
      const start=new Date(day), end=new Date(day);start.setMinutes(a);end.setMinutes(b);return x.s<end && x.e>start;
    });
  }
  function edit(x, mode){selected=x;editor={x,mode};paint();root.querySelector('input[type=search]')?.focus();}
  async function save(x, change) {
    const notes=await sched().receptionEdit(x.cal,change);
    rows.filter(r=>r.cal===x.cal).forEach(r=>r.notes=notes);
  }
  async function action(fn){
    if(busy || !current())return;
    busy=true;message='';paint();
    try{await fn();}finally{busy=false;paint();}
  }
  function bind(x,p){return action(async()=>{
    await save(x,n=>{const key=eventKey(x), old=n[key] || {};
      if(old.lock>Date.now()-120000)throw Error('Для этой записи открывается визит');
      if(old.visit && String((old.person || x.patientInfo)?.id)!==String(p.id)) throw Error('У записи уже есть визит другого пациента');
      n[key]={...old,person:p,automatic:false,until:expires(x)};
    });editor=null;
    if(!(await api.card(p.id)))selected=null;
  });}
  function suggestions(x){
    return (x.matches || []).map(p=>button([p.full,p.birth].filter(Boolean).join(' · '),()=>bind(x,p),null,'result'));
  }
  function editBox(x){
    const box=el('aside'), ed=editor;
    if(ed.mode==='hide'){
      box.append(el('div','Скрыть запись из «Приёма»? В календаре время останется занятым.'));
      const check=el('input');check.type='checkbox';
      if(!linked(x)){const l=el('label');l.append(check,' Всегда скрывать это название в это время');box.append(l);}
      const actions=el('div',null,'actions');box.append(actions);
      actions.append(button('Скрыть',()=>action(async()=>{
        await save(x,n=>{if(check.checked)n[ruleKey(x)]={always:true};else n[eventKey(x)]={...n[eventKey(x)],hidden:true,until:expires(x)};});editor=null;
      })),button('Отмена',()=>{editor=null;paint();}));return box;
    }
    const input=el('input');input.type='search';input.placeholder='ФИО или телефон';input.value=ed.q || '';
    const results=el('div'),choices=el('div',null,'suggestions');choices.append(...suggestions(x));box.append(input,choices,results);
    const search=async()=>{
      const q=input.value.trim();ed.q=q;results.replaceChildren();if(q.length<2)return;
      try{const list=await patients().find(q);if(ed!==editor || input.value.trim()!==q)return;
        if(!list.length)results.textContent='Совпадений нет';
        list.forEach(raw=>{const p=person(raw);results.append(button([p.full,p.birth].filter(Boolean).join(' · '),()=>bind(x,p),null,'result'));});
      }catch(e){if(ed===editor && input.value.trim()===q)results.textContent=e.message;}
    };
    let debounce; input.oninput=()=>{choices.hidden=!!input.value.trim();clearTimeout(debounce);ed.q=input.value;results.replaceChildren();debounce=setTimeout(search,220);};
    box.append(button('Создать пациента',async()=>{await api.create(input.value.trim(),async raw=>{
      try{
        const p=person(raw);
        await save(x,n=>{const key=eventKey(x), old=n[key] || {};
          if(old.person || old.visit || old.lock>Date.now()-120000 || x.patientInfo)throw Error('Сначала подтвердите смену привязки');
          n[key]={...old,person:p,automatic:false,until:expires(x)};
        });
        if(editor===ed)editor=null;
      }catch(e){message=e.message;}paint();
    }); if(editor===ed){ed.created=true;paint();}}),button('Закрыть',()=>{editor=null;paint();}));
    const active=patients().ident();
    if(ed.created)box.append(el('small','После сохранения проверьте привязку. При необходимости выберите открытую карту или найдите пациента.'));
    if(active?.id && active.full)box.append(button('Привязать открытую карту · '+active.full,()=>bind(x,person(active)),null,'result'));
    if(input.value)search();return box;
  }
  function visitButton(x,p){
    const rec=record(x);
    return button('🧾',()=>action(async()=>{
        if(rec.visit){await api.visit(p.id,rec.visit);return;}
        const key=eventKey(x), lock=Date.now();
        await save(x,n=>{const v=n[key] || {};if(v.visit || v.lock>Date.now()-120000 || String((v.person || x.patientInfo || x.autoPerson)?.id)!==String(p.id))throw Error('Запись изменилась. Обновите список.');n[key]={...v,...(x.autoPerson && !v.person ? {person:p,automatic:true}:{}),lock,until:expires(x)};});
        let id;
        try{id=await api.visit(p.id);}finally{await save(x,n=>{const v=n[key];if(v?.lock===lock){delete v.lock;if(id)v.visit=id;}});}
        if(!id)message='Номер визита не получен. Проверьте историю пациента перед повтором.';
      }),rec.visit?'Открыть визит':'Создать визит','quick');
  }
  function toolbar(x,p,main){
    const bar=el('div',null,'patient-tools');main.append(bar);
    function tool(icon,label,fn,plus){
      const b=button(icon,fn || (()=>{}),label,'quick');
      if(!fn){b.disabled=true;b.title=label+' · в разработке';}
      if(plus)b.append(el('span','+','plus'));
      return b;
    }
    const visit=visitButton(x,p);
    if(!record(x).visit)visit.append(el('span','+','plus'));
    const plan=tool('📋','Создать план лечения',()=>action(()=>api.patientPanel(p.id,'plan')),true);
    const prep=tool('🗂️','Подготовка',()=>action(()=>api.patientPanel(p.id,'prep')));
    plan.disabled ||= !api.allowed('plan');prep.disabled ||= !api.allowed('prep');
    const badge=el('span',null,'count');prep.append(badge);
    bar.append(tool('▶','Начать приём'),tool('■','Закончить приём'),visit,plan,tool('📷','Фото'),prep);
    const id=String(p.id);
    bar.refresh=()=>{const n=api.prepCount(id);badge.textContent=n>0?String(n):'';};
    bar.refresh();
  }
  function row(x,main){
    const line=el('div',null,'row'), info=el('div',null,'details'), rec=record(x), p=rec.person || profiles.get(x.patientInfo?.id) || x.patientInfo || x.autoPerson;
    line.append(el('time',x.allDay?'День':clock(x.s)),info);main.append(line);
    if(hidden(x)){
      info.append(el('small',x.title),button('Вернуть',()=>action(async()=>{await save(x,n=>{
        if(!linked(x))delete n[ruleKey(x)];if(n[eventKey(x)])delete n[eventKey(x)].hidden;
      });})));return;
    }
    info.append(p ? el('strong',p.full,'name') : button(x.title || 'Без названия',()=>edit(x,'bind'),'Привязать пациента','name'));
    if(p){
      const what=x.ours ? x.title.split('·').slice(1).map(s=>s.trim()).filter(s=>!/^\+?[\d\s()-]+$/.test(s)).join(' · ') : x.title;
      info.append(el('small',[birth(p.birth),what].filter(Boolean).join(' · ')));
      toolbar(x,p,main);
    }
    const links=el('div',null,'manage');main.append(links);
    if(p)links.append(button('Изменить привязку',()=>edit(x,'bind')));
    links.append(button('Скрыть запись',()=>edit(x,'hide')));
    if(editor?.x.cal===x.cal && editor.x.id===x.id && main.classList.contains('detail'))main.append(editBox(x));
  }
  const minuteLabel=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  async function selectPatient(x){
    const p=linked(x);
    if(!p || busy || !current())return;
    busy=true;editor=null;message='';
    paint();
    try{
      const opened=await api.card(p.id);
      if(opened && current() && rows.some(r=>r.cal===x.cal && r.id===x.id))selected=x;
    }catch(e){message=e.message || String(e);}
    finally{busy=false;paint();}
  }
  function entry(x,parent){
    const p=record(x).person || profiles.get(x.patientInfo?.id) || x.patientInfo || x.autoPerson;
    const name=p?.full || x.title || 'Без названия';
    const wrap=el('div',null,'entry'), view=()=>{selected=x;editor=null;paint();};
    wrap.dataset.start=+x.s;wrap.dataset.end=+x.e;
    const card=button('',()=>hidden(x) ? view() : p ? selectPatient(x) : edit(x,'bind'),hidden(x)?'Скрытая запись':p?'Сведения о пациенте':'Привязать пациента','patient');
    card.append(el('b',name));
    const time=x.allDay?'Весь день':clock(x.s)+'–'+clock(x.e);
    const what=p && (x.ours ? x.title.split('·').slice(1).map(s=>s.trim()).filter(s=>!/^\+?[\d\s()-]+$/.test(s)).join(' · ') : x.title);
    const meta=el('small',[time,birth(p?.birth),what && what!==name && what].filter(Boolean).join(' · '));
    if(!p && !hidden(x))meta.append(el('span','Привязать','bindtag'));
    if(hidden(x))meta.append(el('span','Скрыто','bindtag'));
    const automatic=record(x).automatic || (!record(x).person && x.autoPerson);
    if(automatic && !hidden(x))meta.append(el('span','Не из SQNS','bindtag'));
    card.append(meta);wrap.append(card);
    if(automatic && !hidden(x))wrap.append(button('Заменить',()=>edit(x,'bind'),'Заменить пациента'));
    if(selected?.id===x.id && selected.cal===x.cal)card.setAttribute('aria-pressed','true');
    parent.append(wrap);
  }
  function timeline(list,main){
    const ranges=shiftOnly && shifts ? shifts : clinic;
    if(!day || !ranges.length)return;
    const grid=el('div',null,'agenda');main.append(grid);
    for(const x of list.filter(x=>x.allDay))entry(x,grid);
    const groups=new Map();
    for(const x of list.filter(x=>!x.allDay)){
      const range=ranges.filter(([a,b])=>{const s=new Date(day),e=new Date(day);s.setMinutes(a);e.setMinutes(b);return x.s<e && x.e>s;});
      if(!range.length)continue;
      const start=Math.max(x.s<day?0:x.s.getHours()*60+x.s.getMinutes(),Math.min(...range.map(r=>r[0])));
      const hour=Math.floor(start/60);
      if(!groups.has(hour))groups.set(hour,[]);
      groups.get(hour).push(x);
    }
    for(let hour=0;hour<24;hour++){
      const minutes=hour*60, spans=ranges.filter(([a,b])=>a<minutes+60 && b>minutes);
      if(!spans.length)continue;
      const block=el('div',null,'period');block.dataset.hour=hour;
      block.append(el('div',minuteLabel(Math.max(minutes,Math.min(...spans.map(r=>r[0])))), 'hlabel'));
      for(const x of groups.get(hour) || [])entry(x,block);
      grid.append(block);
    }
    updateClock(grid);return grid;
  }
  function updateClock(grid){
    if(!grid)return;
    const now=new Date(),ms=+now,minute=now.getHours()*60+now.getMinutes();
    for(const node of grid.querySelectorAll('.entry')){
      node.dataset.state=ms>=Number(node.dataset.end)?'past':ms>=Number(node.dataset.start)?'current':'future';
    }
    const ranges=shiftOnly && shifts ? shifts : clinic;
    const block=grid.querySelector('[data-hour="'+now.getHours()+'"]');
    let marker=grid.querySelector('.now');
    if(!block || !ranges.some(([a,b])=>minute>=a && minute<b)){marker?.remove();return;}
    if(!marker)marker=el('div',null,'now');
    marker.textContent='Сейчас '+clock(now);
    const next=[...block.querySelectorAll('.entry')].find(e=>Number(e.dataset.start)>ms);
    block.insertBefore(marker,next || null);
  }
  function follow(list){
    if(editor || busy || loading)return false;
    const now=Date.now();
    const next=list.filter(x=>!x.allDay && !hidden(x) && linked(x) && x.s<=now && now<x.e)
      .sort((a,b)=>b.s-a.s || a.id.localeCompare(b.id))[0];
    if(!next)return false;
    const key=JSON.stringify([next.cal,next.id,+next.s]);
    if(key===followed)return false;
    followed=key;selectPatient(next);return true;
  }
  function paint(){
    if(!root || host.hidden)return;
    root.querySelector('strong').textContent='Приём · '+dateLabel(day || new Date());
    root.querySelector('header small').textContent=doctor?.name || '';
    const nav=root.querySelector('nav'),main=root.querySelector('main'),scroll=main.scrollTop;
    nav.replaceChildren();const l=el('label'), c=el('input');c.type='checkbox';c.checked=shiftOnly;c.disabled=busy;
    c.onchange=()=>{shiftOnly=c.checked;editor=null;paint();};l.append(c,' Только моя смена');nav.append(l);
    const filtered=rows.filter(visibleShift), count=filtered.filter(hidden).length;
    if(count)nav.append(button(showHidden?'Свернуть скрытые':'Скрытые · '+count,()=>{showHidden=!showHidden;paint();}));
    main.replaceChildren();
    if(message)main.append(el('div',message,'msg error'));
    if(loading)main.append(el('div','Обновление…','msg'));
    const list=filtered.filter(x=>showHidden || !hidden(x));
    if(follow(list))return;
    const detail=root.querySelector('.detail');detail.replaceChildren();
    const active=list.find(x=>selected && x.id===selected.id && x.cal===selected.cal);
    if(active){
      const close=button('×',()=>{selected=null;editor=null;paint();},'Закрыть сведения','dismiss');
      detail.append(close);row(active,detail);
    }
    const grid=timeline(list,main);
    if(!list.length && !loading && !message)main.prepend(el('div',shiftOnly?'В пределах смены записей нет':'На сегодня записей нет','msg'));
    main.scrollTop=scroll;
    if(first && grid && !loading){
      const anchor=grid.querySelector('.now') || grid.querySelector('.entry');
      if(anchor)main.scrollTop+=anchor.getBoundingClientRect().top-main.getBoundingClientRect().top-main.clientHeight/3;
      first=false;
    }
    place(host.offsetLeft,host.offsetTop);
  }
  globalThis.SQNSMZ_RECEPTION={isOpen:()=>!!host && !host.hidden,close:()=>{if(host && !host.hidden)minimize();},toggle(adapter){
    api=adapter;if(host && !host.hidden){minimize();return;}
    if(!host)mount();host.hidden=false;
    const reset=!current();editor=null;load(reset);
    tick=Date.now();timer=setInterval(()=>{
      if(busy)return;
      if(!current()){load(true);return;}
      if(editor?.created && patients().ident()?.id!==editor.active){editor.active=patients().ident()?.id;paint();}
      updateClock(root.querySelector('.agenda'));
      root.querySelector('.patient-tools')?.refresh();
      if(editor || loading)return;
      if(follow(rows.filter(visibleShift)))return;
      if(Date.now()-tick>90000){tick=Date.now();load(false);}
    },5000);
  }};
})();
