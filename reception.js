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
  const linked = x => record(x).person || x.patientInfo;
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
  main{flex:1;min-height:0;padding:8px 8px 12px}.grid{position:relative;background:white}
  .hour{position:absolute;inset-inline:0;color:#64748b;font:600 11px/18px system-ui;font-variant-numeric:tabular-nums;border-top:1px solid #cbd5e1;height:120px;padding-left:3px}
  .hour:after{content:"";position:absolute;left:45px;right:0;top:50%;border-top:1px dashed #e2e8f0}
  .track{position:absolute;inset:0 0 0 46px}.slot{position:absolute;padding:1px 2px;container-type:inline-size}
  .event{width:100%;height:100%;display:flex;flex-direction:column;justify-content:flex-start;align-items:start;overflow:hidden;text-align:left;background:color-mix(in srgb,var(--color) 11%,white);border-left:3px solid var(--color);color:#17233b;padding:2px 6px;border-radius:7px;line-height:1.25}
  .event:hover{background:color-mix(in srgb,var(--color) 21%,white)}.event small{font-size:11px}.event.muted{opacity:.55}
  .slot:has(.inline) .event{padding-right:var(--tools)}.slot{overflow:hidden}.more{width:24px;height:24px;padding:0}.inline{max-height:100%}.inline{position:absolute;top:4px;right:5px;display:flex;gap:3px}
  .quick{width:32px;height:32px;padding:0;background:#f1f5f9;color:#334155;border-radius:10px;font-size:17px}.quick:hover{background:#e2e8f0}
  .now{position:absolute;left:0;right:0;transform:translateY(-50%);pointer-events:none;color:#b91c1c;text-shadow:0 0 3px white}.now:after{background:#ef4444;height:2px}
  .detail:not(:empty){position:relative;background:white;border-top:1px solid #cbd5e1;padding:8px 32px 12px 12px;max-height:48%;overflow:auto}.dismiss{position:absolute;right:6px;top:6px}
  .grip{height:12px;width:22px;align-self:flex-end;margin-right:5px;cursor:nwse-resize;touch-action:none;background:repeating-linear-gradient(135deg,transparent 0 3px,#94a3b8 3px 4px);clip-path:polygon(100% 0,100% 100%,0 100%)}
  .msg{color:#53647a;font-size:13px;padding:8px}.error{color:#984121}
  `;
  let host, root, api, rows=[], day, doctor, message='', editor, busy=false, loading=false, seq=0, timer, tick=0, showHidden=false, first=true;
  let shifts=null, selected=null;
  const profiles=new Map();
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
    host=el('div'); root=host.attachShadow({mode:'open'}); root.innerHTML='<style>'+theme+'</style><section aria-label="Приём"><header><span aria-hidden="true">🕘</span><div><strong>Приём</strong><small></small></div></header><nav></nav><main></main><div class="detail"></div><div class="grip" title="Изменить размер"></div></section>';
    document.body.append(host);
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
    if(reset){rows=[];selected=null;shifts=null;editor=null;first=true;showHidden=false;profiles.clear();}
    message='';loading=true;paint();
    try {
      if(!doctor?.eid) throw Error('Выберите врача в SQNS');
      const list=await sched().receptionDay(doctor,day);
      if(token!==seq || !current())return;
      rows=list.events; shifts=list.shifts;
    } catch(e){if(token===seq){message=e.message;rows=[];}}
    finally{if(token===seq){loading=false;paint();}}
    if(token!==seq || !current())return;
    for(const x of rows){
      const p=x.patientInfo;
      if(!p?.id || !p.full || profiles.has(p.id))continue;
      try{const found=(await patients().find(p.full)).find(v=>String(v.id)===String(p.id));
        if(token!==seq || !current())return;
        if(found)profiles.set(p.id,person(found));
      }catch{}
    }
    if(token===seq && !editor && !busy)paint();
  }
  function visibleShift(x) {
    if(!shiftOnly || !x.shifts)return true;
    return x.shifts.some(([a,b])=>{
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
      n[key]={...old,person:p,until:expires(x)};
    });editor=null;
  });}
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
    const results=el('div');box.append(input,results);
    const search=async()=>{
      const q=input.value.trim();ed.q=q;results.replaceChildren();if(q.length<2)return;
      try{const list=await patients().find(q);if(ed!==editor || input.value.trim()!==q)return;
        if(!list.length)results.textContent='Совпадений нет';
        list.forEach(raw=>{const p=person(raw);results.append(button([p.full,p.birth].filter(Boolean).join(' · '),()=>bind(x,p),null,'result'));});
      }catch(e){if(ed===editor && input.value.trim()===q)results.textContent=e.message;}
    };
    let debounce; input.oninput=()=>{clearTimeout(debounce);ed.q=input.value;results.replaceChildren();debounce=setTimeout(search,220);};
    box.append(button('Создать пациента',async()=>{await api.create(input.value.trim(),async raw=>{
      try{
        const p=person(raw);
        await save(x,n=>{const key=eventKey(x), old=n[key] || {};
          if(old.person || old.visit || old.lock>Date.now()-120000 || x.patientInfo)throw Error('Сначала подтвердите смену привязки');
          n[key]={...old,person:p,until:expires(x)};
        });
        if(editor===ed)editor=null;
      }catch(e){message=e.message;}paint();
    }); if(editor===ed){ed.created=true;paint();}}),button('Закрыть',()=>{editor=null;paint();}));
    const active=patients().ident();
    if(ed.created)box.append(el('small','После сохранения проверьте привязку. При необходимости выберите открытую карту или найдите пациента.'));
    if(active?.id && active.full)box.append(button('Привязать открытую карту · '+active.full,()=>bind(x,person(active)),null,'result'));
    if(input.value)search();return box;
  }
  function quickActions(x,p){
    const rec=record(x);
    return [button('🧾',()=>action(async()=>{
        if(rec.visit){await api.visit(p.id,rec.visit);return;}
        const key=eventKey(x), lock=Date.now();
        await save(x,n=>{const v=n[key] || {};if(v.visit || v.lock>Date.now()-120000 || String((v.person || x.patientInfo)?.id)!==String(p.id))throw Error('Запись изменилась. Обновите список.');n[key]={...v,lock,until:expires(x)};});
        let id;
        try{id=await api.visit(p.id);}finally{await save(x,n=>{const v=n[key];if(v?.lock===lock){delete v.lock;if(id)v.visit=id;}});}
        if(!id)message='Номер визита не получен. Проверьте историю пациента перед повтором.';
      }),rec.visit?'Открыть визит':'+ Визит','quick'),button('📅',()=>sched().open({patient:p}),'Записать на следующий приём','quick')];
  }
  function row(x,main){
    const line=el('div',null,'row'), info=el('div',null,'details'), rec=record(x), p=rec.person || profiles.get(x.patientInfo?.id) || x.patientInfo;
    line.append(el('time',x.allDay?'День':clock(x.s)),info);main.append(line);
    if(hidden(x)){
      info.append(el('small',x.title),button('Вернуть',()=>action(async()=>{await save(x,n=>{
        if(!linked(x))delete n[ruleKey(x)];if(n[eventKey(x)])delete n[eventKey(x)].hidden;
      });})));return;
    }
    info.append(button(p?.full || x.title || 'Без названия',()=>p?action(()=>api.card(p.id)):edit(x,'bind'),p?'Открыть карту':'Привязать пациента','name'));
    if(p){
      const what=x.ours ? x.title.split('·').slice(1).map(s=>s.trim()).filter(s=>!/^\+?[\d\s()-]+$/.test(s)).join(' · ') : x.title;
      info.append(el('small',[birth(p.birth),what].filter(Boolean).join(' · ')));
      const a=el('div',null,'actions');info.append(a);
      a.append(...quickActions(x,p),button('⋯',()=>edit(x,'bind'),'Изменить привязку'));
    }
    line.append(button('×',()=>edit(x,'hide'),'Скрыть из приёма','cross'));
    if(editor?.x.cal===x.cal && editor.x.id===x.id && main.classList.contains('detail'))main.append(editBox(x));
  }
  function timeline(list,main){
    if(!day || loading && !rows.length || message && !rows.length)return;
    const minute=d=>d.getHours()*60+d.getMinutes();
    const bounds=d=>d.toDateString()===day.toDateString()?minute(d):d<day?0:1440;
    const items=list.filter(x=>!x.allDay).map(x=>({x,s0:bounds(x.s),e0:bounds(x.e)})).filter(item=>item.e0>item.s0);
    for(const x of list.filter(x=>x.allDay)){if(!selected || x.id!==selected.id || x.cal!==selected.cal)row(x,main);}
    if(shiftOnly && shifts && !shifts.length && !items.length)return;
    const ranges=shiftOnly && shifts ? shifts : [[0,1440]];
    const from=Math.floor(Math.min(...ranges.map(r=>r[0]),...items.map(r=>r.s0))/60)*60;
    const to=Math.ceil(Math.max(...ranges.map(r=>r[1]),...items.map(r=>r.e0))/60)*60;
    if(!(to>from))return;
    const grid=el('div',null,'grid');main.append(grid);
    const scale=2;grid.style.height=(to-from)*scale+'px';
    for(let m=from;m<to;m+=60){
      const hour=el('div',String(m/60).padStart(2,'0')+':00','hour');hour.style.top=(m-from)*scale+'px';grid.append(hour);
    }
    const track=el('div',null,'track');grid.append(track);
    for(const item of sched().layoutDay(items)){
      const {x,s0,e0,n,col}=item;
      const slot=el('div',null,'slot');
      Object.assign(slot.style,{top:(s0-from)*scale+'px',height:(e0-s0)*scale+'px',left:col/n*100+'%',width:100/n+'%'});
      const p=record(x).person || profiles.get(x.patientInfo?.id) || x.patientInfo;
      const name=p?.full || x.title || 'Без названия';
      const span=clock(x.s)+'–'+clock(x.e);
      const view=()=>{selected=x;editor=null;paint();};
      const card=button(name,()=>hidden(x)?view():p?action(()=>api.card(p.id)):edit(x,'bind'),span+' · '+name,'event');
      card.style.setProperty('--color',x.color || (p?'#6366f1':'#0f9690'));
      if(hidden(x))card.classList.add('muted');
      card.append(el('small',span));slot.append(card);track.append(slot);
      const tools=el('div',null,'inline');
      if(p && !hidden(x) && e0-s0>=25 && n===1) tools.append(...quickActions(x,p));
      if(!p && !hidden(x))tools.append(button('×',()=>edit(x,'hide'),'Скрыть из приёма','more'));
      else tools.append(button('⋯',view,'Действия с записью','more'));
      slot.append(tools);
      slot.style.setProperty('--tools',tools.children.length>1?'104px':'30px');
      if(p && !hidden(x) && e0-s0>=25){
        const what=x.ours ? x.title.split('·').slice(1).map(s=>s.trim()).filter(s=>!/^\+?[\d\s()-]+$/.test(s)).join(' · ') : x.title;
        card.append(el('small',[birth(p.birth),what].filter(Boolean).join(' · ')));
      }
    }
    grid.dataset.from=from;grid.dataset.to=to;grid.dataset.scale=scale;
    updateClock(grid);
    return grid;
  }
  function updateClock(grid){
    if(!grid)return;
    const now=new Date(), minute=now.getHours()*60+now.getMinutes();
    let marker=grid.querySelector('.now');
    if(minute<Number(grid.dataset.from) || minute>=Number(grid.dataset.to)){marker?.remove();return;}
    if(!marker){marker=el('div',null,'now');grid.append(marker);}
    marker.textContent='Сейчас '+clock(now);
    marker.style.top=(minute-Number(grid.dataset.from))*Number(grid.dataset.scale)+'px';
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
      const anchor=grid.querySelector('.now') || grid.querySelector('.slot');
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
      updateClock(root.querySelector('.grid'));
      if(editor || loading)return;
      if(Date.now()-tick>90000){tick=Date.now();load(false);}
    },5000);
  }};
})();
