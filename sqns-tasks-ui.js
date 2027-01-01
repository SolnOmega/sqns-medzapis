// У8.2-А. Only badges enter the page. All clinical text stays in the GM shadow.
const SQNS_TASKS_UI = (() => {
  'use strict';
  const labels={test:'Проверка уведомлений',feed_test:'Проверка ленты',assigned:'Вам поручена новая задача',
    reminder:'Наступило время напоминания',deadline:'Изменён срок задачи',completed:'Задача выполнена',
    cancelled:'Задача отменена',rejected:'Задача отклонена',complete:'Задача выполнена',cancel:'Задача отменена',reject:'Задача отклонена',edit:'Задача изменена',reopen:'Задача снова активна',overdue:'Задача просрочена',generic:'Новое уведомление'};
  const palette=['#a37a31 #d3ad65','#087568 #66cabb','#7246ab #c2a4ff','#397caa #78aed8',
    '#b34b12 #ffa575','#985080 #ef9cd4','#4163b3 #95afff','#697115 #c3cf76',
    '#576574 #abbccc','#147384 #69cddd','#88422e #e5a592','#4e598f #abaee6'];
  const css = `
    :host{all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483003;color:#0f172a;font:14px/1.4 Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
    *{box-sizing:border-box;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif} [hidden]{display:none!important}
    section{position:absolute;inset:12px 12px 12px auto;width:min(560px,calc(100vw - 24px));background:#f8fafc;border-radius:20px;
      box-shadow:0 24px 64px #0f172a47;display:flex;flex-direction:column;overflow:hidden;transform:translateX(112%);visibility:hidden;
      transition:transform .3s cubic-bezier(.2,.8,.2,1),visibility 0s .3s}
    section.open{transform:none;visibility:visible;transition-delay:0s;pointer-events:auto}
    header,nav,.line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    header{padding:16px 18px;background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff;display:flex;align-items:center;gap:12px;font-size:17px;flex:none;flex-wrap:nowrap}
    button{font:inherit;font-weight:bold;color:inherit;background:transparent;cursor:pointer;border:none;padding:9px;border-radius:10px}
    button:hover{background:#839cca22}header button{padding:0;flex:none;border:0;background:rgba(255,255,255,.18);color:#fff;width:32px;height:32px;border-radius:10px;font-size:18px;cursor:pointer}
    header button:hover{background:rgba(255,255,255,.3)}
    strong{flex:1}nav{background:white;border-bottom:1px solid #dae2ef;justify-content:space-around;gap:0}
    nav button{border-radius:0;border-bottom:3px solid transparent;padding:13px 6px;font-size:15px;flex:1 0 auto}
    button.on{color:#3459b4;border-color:#5168d6}.line button.on{background:#e2ecff}
    main{padding:14px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;flex:1}
    .box,aside{display:block;width:100%;text-align:left;background:white;padding:10px 12px;box-shadow:0 1px 2px rgba(15,23,42,.04);border:1px solid #e2e8f0;border-left:4px solid var(--accent,#cad6e5);border-radius:14px;margin:10px 0}
    small,p{display:block;color:#546782;font-size:13px;font-weight:400;margin:3px 0;white-space:pre-wrap}
    h3{margin:14px 0 8px;font-size:15px}i{font-size:14px;font-weight:700;font-style:normal;padding:4px 8px;border-radius:9px;background:#d6f5e7;color:#08734d}
    i+i{background:#ffedc3;color:#875307}i+i+i{background:#ffe0e4;color:#b72c42}
    .switch{gap:5px;background:#e8eef6;padding:4px;border-radius:13px}
    .switch button{flex:1 1 85px;min-height:40px;padding:7px 10px;font-size:15px;color:#475569}
    .switch button.on{background:#fff;color:#3730a3;box-shadow:0 1px 4px #0f172a1c}
    .minor{margin:12px 0 16px;gap:7px}
    .minor button{font-size:13px;min-height:32px;padding:5px 11px;border:1px solid #d5deeb;border-radius:18px;background:white;color:#475569;max-width:100%;overflow-wrap:anywhere}
    .minor button.on{background:#eef2ff;border-color:#a5b4fc;color:#4338ca}
    .box button,aside button{font-size:14px;padding:4px 0;text-align:left;overflow-wrap:anywhere;max-width:100%}
    .box button.on,output button.on{display:block;font-size:12.5px;color:#4f46e5;font-weight:600}
    main>.line:not(.switch,.minor) button,main>button:not(.box){background:#f1f5f9;color:#334155;border-radius:12px;padding:8px 14px;font-size:13px}
    main>.line:not(.switch,.minor) button.on{background:#eef2ff;color:#4338ca}
    output{display:flex;flex-wrap:wrap;align-items:center;gap:7px;margin:10px 14px 0;padding:7px 9px;border-radius:10px;font-size:12.5px;background:#fef3c7;color:#92400e}
    output:empty{display:none}output button.on{padding:5px 9px;background:white;margin-left:auto}
    section:has(main[inert]) output:not(:has(button)){background:#f1f5f9;color:#475569}
    .empty{text-align:center;padding:26px 10px;color:#475569;font-size:13.5px}
    .meta{display:flex;align-items:center;gap:4px 8px;flex-wrap:wrap;color:#64748b;font-size:12px;font-weight:400}
    .box>.meta:first-child{margin-bottom:4px}.meta time{margin-left:auto;white-space:nowrap;font-size:11.5px}
    .meta .relation{min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:10px;font-size:11.5px;font-weight:600;padding:2px 8px}
    .meta .event{flex:1 1 124px}
    .notice-title{display:block;width:100%;line-height:1.35}
    .box button.notice-title:hover{color:#4338ca;background:transparent}
    .box .meta button.on{padding:3px 6px}.box .meta button.on:hover{background:#eef2ff}
    .obsolete{color:#64748b;background:#f1f5f9;padding:2px 7px;border-radius:10px;font-size:11.5px}
    main>.line:first-child:not(.minor,.switch){margin-bottom:10px}
    aside{pointer-events:auto;position:absolute;bottom:15px;right:16px;width:min(360px,100vw - 32px);box-shadow:0 10px 30px rgba(15,23,42,.25);overflow-wrap:anywhere;--accent:#6366f1;display:grid;grid-template-columns:minmax(0,1fr) 26px;gap:8px;align-items:start}
    aside button:first-child{grid-column:2;grid-row:1;text-align:center;background:#f1f5f9;color:#64748b;border-radius:8px;width:26px;height:26px;padding:0;font-size:18px}
    aside button:last-child{grid-column:1;grid-row:1;padding:0}
    aside .notice-title{margin-top:4px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
    /* engine.js controls and patients.js rows, scoped to this closed shadow. */
    .task-view,.task-box,.task-form,.task-field,.task-history,.task-history-line,.u61-picker{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
    .task-view{margin-bottom:14px}.task-view h2{margin:0;font-size:17px}
    .task-box,.task-group,.task-form{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px;box-shadow:0 1px 2px rgba(15,23,42,.04)}
    .task-box{border-left:4px solid var(--u6-light,#cbd5e1);gap:6px}
    .task-view small,.task-hint{color:#475569;font-size:12.5px;margin:0}.task-view p{white-space:pre-wrap;margin:0}
    .task-view small:empty,.task-hint:empty,.task-form:empty{display:none}
    .task-history-line{border-top:1px solid #e2e8f0;padding-top:9px;gap:3px;font-size:13px}
    summary{cursor:pointer;font-size:13px;font-weight:700;color:#334155}details[open]>summary{margin-bottom:8px}
    .task-form details[open]{display:grid;gap:9px}.task-field{gap:4px;font-size:12px;color:#475569;font-weight:600}
    .task-form .task-group{background:#f8fafc;padding:9px 10px;box-shadow:none}
    .task-form .task-form{padding:0;border:0;box-shadow:none;background:transparent}
    input:not([type=checkbox]),textarea,select{min-width:0;font-weight:400;width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:7px 9px;font-size:13px;background:#fff;color:#0f172a;outline:none}
    select:focus,input:focus,textarea:focus{border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.15)}
    textarea{min-height:58px;resize:vertical;line-height:1.4}
    input[type=checkbox]{accent-color:#0f766e}
    .task-check,.task-actions,.u6-bar,.task-due,.card-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
    .task-check{font-size:13px;color:#334155;cursor:pointer}
    .task-actions>*,.task-due>label,.card-actions>*{flex:1 1 120px}
    .card-actions button{flex-basis:42%}
    .task-tabs{width:100%;display:flex;flex-wrap:wrap;gap:4px;background:#f1f5f9;padding:3px;border-radius:10px}
    .task-tabs button{flex:1;border:0;background:transparent;padding:6px 10px;border-radius:8px;font-size:12.5px;cursor:pointer;color:#334155;font-weight:600}
    .task-tabs button[aria-pressed=true]{background:#fff;color:#4338ca;box-shadow:0 1px 3px rgba(15,23,42,.15)}
    .task-view :where(button:not(.hr,.morebtn,.prow,.pmode,.task-tabs button,.u6-bar button)){border:0;border-radius:12px;padding:11px 16px;font-weight:700;font-size:13.5px;cursor:pointer}
    .task-view :where(button:not(.hr,.morebtn,.primary,.prow,.pmode,.task-tabs button,.u6-bar button)){background:#f1f5f9;color:#334155} .task-view :where(button:not(.hr,.morebtn,.primary,.prow,.pmode,.task-tabs button,.u6-bar button)):hover{background:#e2e8f0}
    .task-view .primary{background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff;box-shadow:0 6px 18px rgba(79,70,229,.3)}
    .task-view .primary:hover{filter:brightness(.96)}
    .task-view .danger,.task-view .danger:hover,.task-error{color:#be123c;background:#fff1f2}
    .task-view .task-actions button,.task-view .card-actions button{padding:8px 12px;font-size:12.5px}
    .u6-bar{margin:0;gap:6px}.u6-bar button{display:inline-flex;align-items:center;gap:6px}
    .u6-bar button:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--u6-light,#64748b)}
    .minor button[aria-pressed=true]{background:#eef2ff;border-color:#a5b4fc;color:#4338ca}
    .pmode{border:0;background:#f1f5f9;color:#334155;border-radius:9px;padding:7px 10px;font-weight:700;font-size:12.5px;cursor:pointer;white-space:nowrap}
    .plist{display:flex;flex-direction:column;gap:5px}
    .prow{display:flex;flex-direction:column;gap:3px;width:100%;text-align:left;border:1.5px solid #e2e8f0;background:#fff;border-radius:12px;padding:8px 11px;cursor:pointer;color:#0f172a}
    .prow:hover{border-color:#a5b4fc} .prow.sel{border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.12)} .prow.cur{background:#f0fdfa}
    .pnm{font-size:14px;font-weight:700;line-height:1.3} .pmt{font-size:12px;color:#475569;line-height:1.35} .pmt i{font-style:normal;color:#94a3b8}
    .pcur{font-size:10.5px;font-weight:700;color:#0f766e;background:#ccfbf1;border-radius:10px;padding:1px 7px;vertical-align:middle}
    .pnow{display:flex;align-items:center;gap:8px;background:#f0fdfa;border:1.5px solid #99f6e4;border-radius:12px;padding:6px 10px;margin:0 0 10px;font-size:12.5px;color:#134e4a}
    .pnow .av{width:24px;height:24px;border-radius:50%;background:#0f766e;color:#fff;font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:none}
    .pnt{flex:1;min-width:0}
    .u61-picker{gap:5px}.u61-picker input[type=search]{border:1.5px solid #cbd5e1;border-radius:13px;padding:9px 11px;font-size:14px}
    .u61-picker input[type=search]:focus{border-color:#6366f1}
    /* visitsBody in engine.js, scoped inside the GM shadow. */
    .morebtn{display:block;width:100%;margin-top:6px;border:1px dashed #cbd5e1;background:#f8fafc;color:#475569;border-radius:10px;padding:7px;font-size:12.5px;font-weight:600;cursor:pointer}
    .morebtn:hover{background:#eef2ff;color:#4338ca;border-color:#a5b4fc}
    .hlist{display:flex;flex-direction:column;gap:6px}
    .he{background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden} .he.open{border-color:#a5b4fc;box-shadow:0 4px 14px rgba(79,70,229,.12)}
    .vlist .he{border-left:4px solid #e2e8f0} .vlist .htt b{white-space:normal}
    .he.k-ther{background:rgba(34,197,94,.07);border-left:4px solid rgba(34,197,94,.45)} .he.k-surg{background:rgba(239,68,68,.06);border-left:4px solid rgba(239,68,68,.4)}
    .he.k-ortho{background:rgba(59,130,246,.07);border-left:4px solid rgba(59,130,246,.45)}
    .hr{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:0;background:transparent;padding:9px 11px;cursor:pointer;color:#0f172a}
    .hr:hover{background:#f8fafc} .he.open .hr{background:linear-gradient(135deg,rgba(14,165,163,.07),rgba(99,102,241,.10))}
    .hdt{flex:none;width:76px;font-size:12.5px;font-weight:700;color:#334155;display:flex;flex-direction:column;line-height:1.25} .hdt i{font-style:normal;font-weight:500;font-size:11px;color:#94a3b8}
    .htt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px} .htt b{font-size:13px;line-height:1.3} .htt span{font-size:11.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .hcur{flex:none;font-size:10.5px;font-weight:700;color:#4338ca;background:#eef2ff;border-radius:10px;padding:1px 7px}
    .hdoc{flex:none;max-width:120px;display:flex;align-items:center;gap:5px;font-size:11.5px;color:#475569;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .hdd{flex:none;width:9px;height:9px;border-radius:50%}
    .vlist .he{flex:none}
    .vlist .hdt i{padding:0;background:none}
    .vlist .hr{font-weight:400;border-radius:0}
    .vlist{container-type:inline-size}
    @container (max-width:390px){
      .vlist .hr{display:grid;grid-template-columns:76px minmax(0,1fr);gap:4px 8px}
      .vlist .hdoc{grid-column:2;max-width:100%}
      .vlist .hcur{justify-self:start}
    }
    .u61-results{max-height:min(245px,35vh);overflow:auto;overscroll-behavior:contain;padding:3px}
    .prow,.pnt{flex-direction:row;align-items:baseline;gap:5px 10px;flex-wrap:wrap}
    .pnt{display:flex}.pnm{min-width:0;overflow-wrap:anywhere}.pmt{font-weight:400;white-space:nowrap}
    .prow .pmt{margin-left:auto}.prow:focus-visible{outline:2px solid #6366f1}
    .pnow{margin:0;flex-wrap:wrap}.pnow .pnt{flex-basis:170px}.pnow .pmode{color:#0f766e;background:#ccfbf1}
    .pnow .pmode:hover,.pmode:hover{filter:brightness(.95)}
    .task-view .pnow .av{font-size:13px}.task-view .task-hint{color:#64748b}
    button.box:hover{background:#fff;border-top-color:#a5b4fc;border-right-color:#a5b4fc;border-bottom-color:#a5b4fc}
    @media(prefers-reduced-motion:reduce){section{transition:none}}
  `;
  const dockCSS=`
    #u82{display:flex;gap:6px;pointer-events:auto;margin:4px 0;align-items:center}
    #u82[hidden]{display:none}
    #u82 button{display:flex;align-items:center;justify-content:center;position:relative;gap:4px;height:42px;padding:0 9px;
      border:1px solid #9cc0f0;border-radius:11px;background:linear-gradient(120deg,#edf5ff,#cbdfff);color:#234679;cursor:pointer}
    #u82 button:hover{filter:brightness(.96)}#u82 svg{width:21px;height:21px}
    #u82 i,#u82 em{font:bold 13px Arial;padding:4px 6px;border-radius:9px;background:#d6f5e7;color:#08734d}
    #u82 i+i{background:#ffedc3;color:#875307}#u82 i+i+i{background:#ffe0e4;color:#b72c42}
    #u82 em{position:absolute;right:-6px;top:-7px;background:#d73a51;color:white}
    #dock[data-layout=header].has-omega #dock-items:has(#u82:not([hidden])){justify-content:flex-start}
    #dock[data-layout=header] #u82{margin:0;flex:none}
    #dock[data-layout=launcher].expanded #dock-items{max-height:calc(100dvh - 182px)}
    @media(max-width:1500px){#dock[data-layout=header] #u82 button{height:38px}}
  `;
  const el=(tag,value='',cls='')=>{const n=document.createElement(tag);n.textContent=value;n.className=cls;return n;};
  const line=(...children)=>{const n=el('div','','line');n.append(...children);return n;};
  const btn=(name,fn,cls='')=>{
    const b=el('button',name,cls);b.type='button';
    b.onclick=e=>{if(e.isTrusted && current())fn();};return b;
  };
  const time=v=>typeof v==='number'?new Date(v*1000).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}):v?.split('-').reverse().join('.')||'Без срока';
  const num=n=>n==null?'–':n>99?'99+':String(n);
  const page=()=>document.getElementById('sqns-medzapis')?.shadowRoot;
  let dock,host,panel,body,nav,title,banner,error,back,noticeTimer,clock,audio;
  let actor,instance,serial=0,opened=false,tab='today',filter='mine',cat='',unread=false;
  let counts,total,latest,card='',source='',day=null,limit=50,offset=0,busy=false;
  const current=()=>!!actor && OMEGA_LINK.valid(actor,instance);
  const active=()=>!document.hidden && document.hasFocus();
  const soundKey=()=> 'omega.u82.mute.'+instance+'.'+actor.org+'.'+actor.employee;
  // U8.2-Б. Adapted from personal/site/tasks.js (U5/U6). One view per draw.
  let editor=null, generation=0, pendingWrite=null;
  let patientTab='',patientKey='',returnCard=false;
  const workspace=()=>unsafeWindow.SQNSMZ_WORKSPACE;
  function sameScreen(old){
    try{return current()&&workspace().verifyContext(old);}catch{return false;}
  }
  function patientHere(){
    try{
      const w=workspace(),old=w.getContext(),p=w.cardPatient(old);
      if(p?.full&&old.employee===[actor.employee,actor.user,actor.org].join('/'))return {...p,old};
    }catch{}
    return null;
  }
  async function navigate(id,visit,date){
    const w=workspace(),old=w.getContext();
    const target=visit?await w.openVisit(id,visit,date,old):await w.openPatient(id,old);
    if(!sameScreen(target)||!target.card||target.patient!==id||visit&&(target.visit!==visit||target.date!==date))throw Error();
    return target;
  }
  function discard(){
    if(pendingWrite?.sending)return false;
    if((pendingWrite||editor?.dirty())&&!confirm(pendingWrite?'Результат неизвестен. Сбросить и проверить список?':'Сбросить заполненную форму?'))return false;
    editor=pendingWrite=null;body.inert=false;error.replaceChildren();return true;
  }
  async function sendWrite(job){
    if(job!==pendingWrite||job.sending||!current())return;
    if(job.origin&&!sameScreen(job.origin)){
      error.textContent='Карта изменилась. Проверьте результат в списке перед повтором.';
      error.append(btn('К списку',()=>{if(discard()){card='';refresh(true);}}));
      return;
    }
    job.sending=true;body.inert=true;error.textContent='Сохранение…';
    try{
      const r=await OMEGA_LINK.post('/api/server/v1/tasks',{command:job.command},instance,12000,actor);
      if(job!==pendingWrite)return;
      if(!current()){clear();return;}
      if(!r.ok){
        if(!['conflict','invalid','no_access'].includes(r.code))throw Error();
        pendingWrite=null;body.inert=false;
        if(r.code==='conflict'){
          const v=r.current;
          error.replaceChildren(el('span',v?.error==='operation_reused'?'Операция уже использована. Проверьте список.':
            'Данные изменились'+(v?.rev?' (версия '+v.rev+')':'')+'. Изменения не сохранены. '),
            btn('Обновить',()=>{if(discard())refresh(true);},'on'));
        }else error.textContent=r.code==='invalid'?'Проверьте поля и срок.':'Действие недоступно. Проверьте права и исполнителя.';
        return;
      }
      pendingWrite=editor=null;body.inert=false;error.replaceChildren();
      if(job.command.op==='create'){
        patientTab='';
        tab='tasks';day=null;cat=job.command.category;filter=job.mine?'mine':'sent';offset=0;
      }
      card=r.task?.id||job.command.id||'';source='';
      body.replaceChildren();refresh(true);
    }catch{
      if(job!==pendingWrite)return;
      job.sending=false;
      error.replaceChildren(el('span','Нет подтверждения. '),btn('Повторить тот же запрос',()=>sendWrite(job),'on'));
    }
  }
  function taskView(context,task){
    const host=el('div','','task-view'),epoch=generation;
    body.append(host);
    let dirty=false,formData;
    const valid=()=>epoch===generation&&current()&&host.isConnected;
    const message=text=>{if(valid())error.textContent=text;};
    function begin(label){
      serial++;schedule();editor={dirty:()=>dirty,uid:context.uid};
      nav.hidden=true;back.hidden=false;title.textContent=label;
      body.replaceChildren(host);host.replaceChildren();body.scrollTop=0;message('');
    }
    function newForm(t,kind,seed=null){
      begin(({create:'Создать',edit:'Редактирование',copy:'Создать копию',due:'Перенести срок',snooze:'Отложить'})[kind]);
      formData={task:t,kind,seed};dirty=kind==='copy';formView();
    }
    function mutate(data){
      if(!valid()||pendingWrite||busy||!opened)return;
      serial++;schedule();
      pendingWrite={origin:editor?.origin,command:{...data,operation:crypto.randomUUID()},mine:data.assignee===context.uid};
      void sendWrite(pendingWrite);
    }
    const api=async command=>{
      if(!valid())throw Error();
      const r=await OMEGA_LINK.post('/api/server/v1/tasks',{command},instance,9000,actor);
      if(!valid()||!r.ok)throw Error();
      return r;
    };
    async function search(q){
      if(!valid())throw Error();
      const rows=JSON.parse(JSON.stringify(await unsafeWindow.SQNSMZ_WORKSPACE.findPatients(q)));
      if(!valid())throw Error();
      return rows.map(p=>({id:String(p.id),full:[p.ln,p.fn,p.pn].filter(Boolean).join(' ')||p.full,birth:p.birth}))
        .filter(p=>/^[1-9]\d{0,13}$/.test(p.id)&&p.full);
    }
    const labels = {active:'Активна',done:'Выполнена',cancelled:'Отменена',rejected:'Отклонена',fired:'Сработало'};
    const events = {create:'Создана',seen:'Просмотрена',edit:'Изменена',complete:'Выполнена',cancel:'Отменена',reject:'Отклонена',reopen:'Возвращена в активные',snooze:'Отложена',fire:'Напоминание сработало'};
    const fp = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    const msk = ts => fp.format(new Date(ts*1000)).replace(' ','T');
    const today = () => msk(Date.now()/1000).slice(0,10);
    const dayOf = due => typeof due==='string'?due:due==null?null:msk(due).slice(0,10);
    const dueText = due => due==null?'Без срока':typeof due==='string'?due.split('-').reverse().join('.')+' · без часа':msk(due).replace(/^([0-9]+)-([0-9]+)-([0-9]+)T/,'$3.$2.$1, ');
    const timestamp = ts => ts?dueText(ts):'';
    const inputTime = value => Math.floor(Date.parse(value+'+03:00')/1000);
    const name = id => id===context?.uid?'Я':context?.people.find(p=>p.id===id)?.name||'Сотрудник';
    function field(form,label,control){const wrap=el('label',label,'task-field');wrap.append(control);form.append(wrap);return control;}
    function input(type,value=''){const e=el('input');e.type=type;e.value=value;return e;}
    function select(options,value){const e=el('select');for(const [v,t] of options){const o=el('option',t);o.value=v;e.append(o);}e.value=value;return e;}
    function check(label,value){const w=el('label','','task-check');const e=input('checkbox');e.checked=!!value;w.append(e,el('span',label));return [w,e];}
    function row(...children){const e=el('div','','task-actions');e.append(...children);return e;}
    function panel(...children){const e=el('div','','task-box');e.append(...children);return e;}
    function markDirty(form){form.addEventListener('input',()=>{dirty=true;});form.addEventListener('change',()=>{dirty=true;});}
    function tabs(options,value,onChange){
      const bar=el('div','','task-tabs');for(const [id,label] of options){const b=btn(label,()=>onChange(id));b.setAttribute('aria-pressed',String(id===value));bar.append(b);}return bar;
    }
    const cats=()=>context.catalog?.categories||[];
    const enabled=()=>cats().filter(x=>x.enabled&&(!clinical(x.id)||context.patients));
    const clinical=k=>k==='ct'||k==='control';
    const paintAccent=(element,i)=>{
      if(!palette[i])return;
      const [light,dark]=palette[i].split(' ');
      element.style.setProperty('--u6-light',light);element.style.setProperty('--u6-dark',dark);
      if(!element.className.includes('u6-color'))element.className+=' u6-color';
    };
    function catBar(id,choose,items){
      const choices=enabled();
      const bar=tabs(choices.map(x=>[x.id,x.name+(items?' · '+items.filter(t=>t.category===x.id).length:'')]),id,choose);
      bar.className='minor u6-bar';bar.dataset.taskSwipe='true';
      choices.forEach((x,i)=>paintAccent(bar.children[i],x.color));
      requestAnimationFrame(()=>{const b=bar.querySelector?.('[aria-pressed=true]');if(b)bar.scrollLeft=Math.max(0,b.offsetLeft-bar.offsetLeft-10);});
      return bar;
    }
    function disclosure(label){
      const d=el('details','','task-group u61-fold');d.append(el('summary',label));return d;
    }
    function linkedPatient(full,birth='',change=null){
      const box=el('div','','pnow'),info=el('div','','pnt');
      info.append(el('span',full,'pnm'));
      if(birth)info.append(el('span',birth,'pmt'));
      info.append(el('span','Карта привязана','pcur'));
      box.append(el('span','✓','av'),info);
      if(change)box.append(change);
      return box;
    }
    function clinicalForm(f,more,kind,t,date,dueType,toggle){
      const data=t?.details||{};
      const seed=formData.seed;
      let bound=seed?.old,visitDay=data.visit_date||data.operation_date||'',pageId=0;
      let pid=t?.patient_id||seed?.id||null,visit=data.visit||null,calc=data.calc||null,serial=0,pending=false;
      const required=clinical(kind),wrap=required?f:disclosure('Пациент'),results=el('div','','task-form');
      if(!required){wrap.open=!!(pid||data.patient);f.append(wrap);}
      const person=input('search',data.patient||seed?.full||''),state=el('small','','task-hint');
      person.maxLength=240;person.required=required;person.readOnly=!!pid;
      const immutable=!!t?.patient_id&&formData.kind==='edit';
      let timer,lookup=0,birth='';
      const find=btn('Изменить пациента',()=>{
        birth='';
        pid=null;bound=null;formData.seed=null;
        if(visit)choose(null);
        person.readOnly=false;dirty=true;refresh();person.focus();person.select();
      });
      find.className='pmode';
      function dismiss(){
        clearTimeout(timer);lookup++;results.replaceChildren();results.hidden=true;
        person.setAttribute('aria-expanded','false');
      }
      async function suggest(q,id){
        try{
          const rows=await search(q);
          if(id!==lookup||!person.isConnected||pid||person.value.trim()!==q)return;
          if(!rows.length){state.textContent='Совпадений нет · сохранится без карты';return;}
          results.hidden=false;person.setAttribute('aria-expanded','true');
          results.append(btn('Оставить без привязки',dismiss,'pmode'));
          for(const p of rows){
            const option=btn('',()=>{
              pid=String(p.id);birth=dob;person.value=p.full;person.readOnly=true;dirty=true;refresh();
            });
            const dob=String(p.birth||'').replace(/^(\d{4})-(\d{2})-(\d{2}).*/, '$3.$2.$1');
            option.className='prow';
            option.append(el('span',p.full,'pnm'));
            if(dob)option.append(el('span',dob,'pmt'));
            results.append(option);
          }
        }catch{if(id===lookup)state.textContent='Поиск недоступен · можно сохранить без карты';}
      }
      person.autocomplete='off';person.setAttribute('aria-autocomplete','list');
      results.className='plist u61-results';
      const picker=el('div','','u61-picker');
      const label=field(picker,required?'Пациент *':'Пациент',person).parentElement;
      const chosen=el('div');picker.append(results,state,chosen);wrap.append(picker);
      picker.addEventListener('focusout',e=>{if(!picker.contains(e.relatedTarget))setTimeout(()=>{if(document.hasFocus()&&!picker.matches(':focus-within'))dismiss();},150);});
      person.addEventListener('keydown',e=>{if(e.key==='Escape'&&!results.hidden){e.stopPropagation();dismiss();}});
      const controls={},add=(key,label,type='text')=>{
        const a=input(type,data[key]||'');if(type==='text')a.maxLength=240;field(more,label,a);controls[key]=a;return a;
      };
      const visits=el('div','','task-form'),preview=el('small','','task-hint');
      const proposal=el('div');
      if(!t)f.append(proposal);
      function choose(v,old){
        if(v&&(!sameScreen(old)||old.patient!==pid)){message('Карта изменилась. Выберите визит заново.');refresh();return;}
        visit=v?.id||null;visitDay=v?.date||'';
        if(v)bound=old;
        const op=controls.operation_date;
        if(op){op.readOnly=!!visit;op.value=visitDay;op.dispatchEvent(new Event('change'));}
        dirty=true;refresh();
      }
      async function page(more=false){
        const id=++pageId;
        try{
          let old=patientHere()?.old;
          if(old?.patient!==pid)old=await navigate(pid);
          if(!valid()||id!==pageId||!person.isConnected)return;
          patientKey=old.revision;
          const result=await workspace().visitPage(old,more);
          if(!valid()||id!==pageId||!person.isConnected||!sameScreen(old))return;
          const list=el('div','','hlist vlist u61-results');
          for(const v of result.items){
            const cur=v.id===old.visit;
            const kind=['ther','surg','ortho'].includes(v.kind)?' k-'+v.kind:'';
            const item=el('div','','he'+kind+(cur?' open':''));
            const option=btn('',()=>choose(v,old),'hr');
            const date=el('span',time(v.date),'hdt'),summary=el('span','','htt');
            if(v.start)date.append(el('i',v.start));
            if(v.today)date.append(el('i','сегодня'));
            summary.append(el('b',v.service||'Без услуг'));
            option.append(date,summary);
            if(cur)option.append(el('span','текущий','hcur'));
            if(v.doctor){
              const doc=el('span','','hdoc'),dot=el('span','','hdd');
              dot.style.backgroundColor=v.color||'#94a3b8';
              doc.title=v.doctor;doc.append(dot,el('span',v.doctor));option.append(doc);
            }
            item.append(option);list.append(item);
          }
          if(result.more)list.append(btn('▾ Загрузить ещё',()=>page(true),'morebtn'));
          if(!result.items.length&&!result.more)list.append(el('small','Нет доступных визитов'));
          visits.replaceChildren(list,btn('Свернуть',refresh,'pmode'));
          list.scrollTop=more?list.scrollHeight:0;
        }catch{if(valid()&&id===pageId){refresh();message('Не удалось получить историю. Проверьте открытую карту и повторите выбор.');}}
      }
      function refresh(){
        pageId++;proposal.replaceChildren();proposal.hidden=true;
        const here=patientHere();
        if(!t&&!pid&&here&&!person.value){
          proposal.hidden=false;
          proposal.append(btn('Использовать открытого пациента · '+here.name,()=>{
            if(!sameScreen(here.old)){refresh();message('Карта изменилась. Проверьте пациента.');return;}
            formData.seed=here;bound=here.old;pid=here.id;person.value=here.full;person.readOnly=true;
            if(!required)wrap.open=true;
            dirty=true;refresh();
          },'pmode'));
        }
        dismiss();visits.replaceChildren();
        label.hidden=!!pid;chosen.hidden=!pid;chosen.replaceChildren();
        if(pid)chosen.append(linkedPatient(person.value,birth,immutable?null:find));
        state.textContent=!pid&&person.value?'Без привязки к карте':'';
        find.hidden=immutable||!pid;
        visits.hidden=!context.visits||!pid||t?.mode==='reminder'||visits.dataset.reminder==='yes';
        if(visits.hidden)return;
        if(visit){
          visits.append(row(el('small','Визит · '+time(visitDay)),...(!immutable||!data.visit?[btn('Убрать визит',()=>choose(null),'pmode')]:[])));
          return;
        }
        const same=here?.id===pid,old=here?.old;
        const actions=row();
        if(same&&old.visit&&old.date)actions.append(btn('Текущий визит · '+time(old.date),()=>choose({id:old.visit,date:old.date},old),'pmode'));
        actions.append(btn(same?'Выбрать визит':'Открыть карту для выбора визита',()=>page(),'pmode'));
        visits.append(actions);
      }
      person.oninput=()=>{
        refresh();const q=person.value.trim(),id=lookup;
        if(!pid&&q.length>=2)timer=setTimeout(()=>suggest(q,id),220);
      };
      function invalidate(){
        serial++;pending=false;if(calc)date.value='';calc=null;preview.textContent='';
      }
      if(kind==='ct'){add('study_date','Дата исследования','date');add('area','Область');add('purpose','Цель просмотра');}
      if(kind==='control'){
        const op=add('operation_date','Дата операции','date');op.readOnly=!!visit;op.onchange=invalidate;
        add('procedure','Вмешательство');
        const purpose=add('purpose','Цель контроля');
        more.append(row(...['Связаться','На КТ','На приём'].map((label,i)=>btn(label,()=>{
          purpose.value=['Связаться с пациентом','Пригласить на КТ','Пригласить на приём'][i];dirty=true;
        }))));
        const base=input('date',calc?.base||op.value||today()),n=input('number','8'),unit=select([['days','дней'],['weeks','недель'],['months','месяцев'],['years','лет']],'months');
        n.min='1';base.onchange=invalidate;op.onchange=()=>{base.value=op.value||today();invalidate();};
        const custom=disclosure('Свой интервал'),[shiftLabel,shift]=check('Перенос по настройкам',context.catalog.shift!=='none');
        async function apply(amount,u){
          const id=++serial;pending=true;dirty=true;calc=null;date.value='';preview.textContent='Расчёт…';
          try{
            const r=await api({op:'calculate',spec:{base:op.value||base.value,n:amount,unit:u,shift:shift.checked?context.catalog.shift:'none'}});
            if(id!==serial)return;
            calc=r;date.value=r.due;if(dueType.value==='none')dueType.value='date';toggle();
            preview.textContent='От '+r.base+' · '+r.raw+(r.raw!==r.due?' → '+r.due:'');
          }catch{if(id===serial)preview.textContent='Проверьте интервал и дату.';}
          finally{if(id===serial)pending=false;}
        }
        shift.onchange=()=>{if(calc)void apply(calc.n,calc.unit);else invalidate();};
        custom.append(row(n,unit),shiftLabel,btn('Рассчитать',()=>apply(Number(n.value),unit.value)));
        const anchor=field(f,'Считать от',base).parentElement;
        const sync=()=>{anchor.hidden=!!op.value;if(op.value)base.value=op.value;};
        op.addEventListener('change',sync);sync();
        visits.addEventListener('click',sync);find.addEventListener('click',sync);
        f.append(row(...context.catalog.quick.map(v=>btn(v+' мес',()=>apply(v,'months')))),custom,preview);
        date.oninput=()=>{serial++;pending=false;calc=null;preview.textContent='Точная дата без переноса';};
        if(calc)preview.textContent='От '+calc.base+' · '+calc.raw+' → '+calc.due;
      }
      wrap.append(visits);
      const read=mode=>{
        if(bound&&!sameScreen(bound)){
          const now=patientHere();
          if(now?.id!==pid||!confirm('Контекст изменился. Оставить пациента '+person.value+(visit?' и визит '+time(visitDay):'')+'?')){
            message('Откройте исходную карту или измените пациента. Черновик сохранён.');refresh();return null;
          }
          if(!sameScreen(now.old))return null;
          bound=now.old;
        }
        if(pending||required&&!person.value.trim()){message(pending?'Дождитесь расчёта.':'Укажите пациента.');return null;}
        const details={};
        if(person.value.trim())details.patient=person.value.trim();
        for(const [k,a] of Object.entries(controls))if(a.value.trim())details[k]=a.value.trim();
        if(visit&&mode!=='reminder'){
          details.visit=visit;
          if(kind!=='control')details.visit_date=visitDay;
        }
        if(calc&&date.value===calc.due)details.calc=calc;
        editor.origin=bound;
        return {patient_id:pid,details};
      };
      read.mode=m=>{visits.dataset.reminder=m==='reminder'?'yes':'no';refresh();};
      read.refresh=refresh;
      refresh();return read;
    }
    function history(t){
      const d=el('details','','task-group'),list=el('div','','task-history');d.append(el('summary','История'),list);
      for(const v of t.history||[]){
        const line=el('div','','task-history-line');line.append(el('strong',(events[v.action]||v.action)+' · '+timestamp(v.at)),el('small',v.actor?name(v.actor):'Система'));
        const changes=v.changes||{};
        for(const [k,vals] of Object.entries(changes.fields||{})){
          const labels={title:'Название',description:'Описание',important:'Важность',due:'Срок',state:'Статус'};
          if(!Array.isArray(vals))continue;
          const show=x=>k==='due'?dueText(x):k==='state'?({active:'Активна',done:'Выполнена',cancelled:'Отменена',rejected:'Отклонена',fired:'Сработало'}[x]||x):k==='important'?(x?'Важная':'Обычная'):String(x??'');
          line.append(el('small',(labels[k]||k)+': '+show(vals[0])+' → '+show(vals[1])));
        }
        if(changes.comment)line.append(el('p',changes.comment));list.append(line);
      }
      return d;
    }
    function renderCard(t){
      const own=t.author===context.uid;
      host.append(el('div',[(t.important?'Важная':null),t.overdue?'Просрочена':labels[t.state],t.mode==='reminder'?'Напоминание':null].filter(Boolean).join(' · '),t.overdue?'task-error':'task-hint'),el('h2',t.title));
      const details=panel(...(t.description?[el('small','Описание'),el('p',t.description)]:[]),el('small','Автор: '+name(t.author)),el('small','Исполнитель: '+name(t.assignee)),el('strong',dueText(t.due)));
      if(t.author!==t.assignee){details.append(el('small',t.opened?'Просмотрено '+timestamp(t.last_seen):t.first_seen?'Изменения не просмотрены':'Не открыта'));if(t.first_seen)details.append(el('small','Первое открытие: '+timestamp(t.first_seen)));}
      if(!t.available)details.append(el('small','Исполнитель недоступен','task-error'));

      if(t.locked)return;
      const category=cats().find(c=>c.id===t.category);
      paintAccent(details,t.mode==='reminder'?context.catalog.reminder:category?.color);
      if(category&&t.mode==='task')details.prepend(el('strong',category.name));
      if(t.at)details.append(el('small','Личное напоминание · '+timestamp(t.at)));
      const info=t.details||{};
      if(info.patient){
        host.append(t.patient_id?linkedPatient(info.patient):el('strong',info.patient+' · Без карты'));
        if(t.patient_id){
          async function go(visit){
            if(busy||!valid())return;
            busy=true;serial++;message('Открываю…');
            try{
              await navigate(t.patient_id,visit,info.visit_date||info.operation_date);
              if(valid()&&card===t.id){message('');returnCard=true;hide();}
            }catch{message('Переход не подтверждён. Карточка сохранена.');}
            finally{busy=false;schedule();}
          }
          const actions=row(btn('Открыть карту',()=>go()));
          if(info.visit)actions.append(btn('Открыть визит · '+time(info.visit_date||info.operation_date),()=>go(info.visit)));
          host.append(actions);
        }
        for(const [key,label] of Object.entries({study_date:'Исследование',area:'Область',procedure:'Вмешательство',operation_date:'Операция',purpose:'Цель'}))
          if(info[key])details.append(el('small',label+' · '+info[key]));
        if(info.calc)details.append(el('small','Расчёт от '+info.calc.base+' · '+info.calc.raw+' → '+info.calc.due));
      }
      host.append(details,history(t));
      const act=(op,comment='')=>mutate({op,id:t.id,rev:t.rev,comment});
      const comment=(op,label,required=false)=>{
        begin(label);const area=el('textarea');area.maxLength=2000;area.placeholder=required?'Причина (обязательно)':'Комментарий (необязательно)';
        const box=panel(el('strong',t.title),el('small','Исполнитель · '+name(t.assignee)),area,row(btn(label,()=>{if(required&&!area.value.trim()){message('Укажите причину.');return;}void act(op,area.value);},'task-btn '+(op==='complete'?'primary':'danger')),btn('Назад',parent)));
        host.replaceChildren(box);markDirty(box);
      };
      const actions=el('div','','card-actions');host.append(actions);
      if(t.state==='active'){
        if(own)actions.append(btn('Редактировать',()=>newForm(t,'edit')));
        else actions.append(btn('Перенести срок',()=>newForm(t,'due')));
        if(t.mode==='task'){
          actions.append(btn('✓ Выполнено',()=>comment('complete','Отметить выполненной'),'task-btn primary'));
          actions.append(btn('Напомнить позже',()=>newForm(t,'snooze')));
        }else actions.append(btn('Отложить',()=>newForm(t,'snooze')));
        if(own)actions.append(btn('Отменить',()=>comment('cancel','Отменить задачу'),'task-btn danger'));
        else actions.append(btn('Отклонить',()=>comment('reject','Отклонить задачу',true),'task-btn danger'));
      }else if(t.state==='done'&&own)actions.append(btn('Вернуть в активные',()=>{if(confirm('Вернуть задачу в активные?'))act('reopen');},'task-btn primary'));
      if(t.mode==='reminder'&&t.state==='fired')actions.append(btn('Отложить',()=>newForm(t,'snooze'),'task-btn primary'));
      if(own&&(!context.catalog||enabled().some(x=>x.id===t.category))&&(['cancelled','rejected'].includes(t.state)||t.state==='active'&&t.mode==='task'&&t.author!==t.assignee))actions.append(btn('Создать копию',()=>newForm(t,'copy')));
    }
    function formView(){
      const {task:t,kind}=formData||{kind:'create'},create=kind==='create'||kind==='copy';
      const category=formData.category||t?.category||(tab==='tasks'&&enabled().some(x=>x.id===cat)?cat:'general');
      const special=clinical(category),control=category==='control'&&kind!=='snooze';
      const more=disclosure('Дополнительно'),fieldsHost=special?more:null;
      let readClinical=null;
      const f=el('form','','task-form');let mode=t?.mode||'task';
      const title=input('text',t?.title||'');title.maxLength=240;title.required=!special;
      const description=el('textarea');description.value=t?.description||'';description.maxLength=4000;
      const available=context.people.filter(p=>p.available&&p.id!==context.uid);
      const assignee=select([[context.uid,'Себе'],...(context.assign?available.map(p=>[p.id,p.name]):[])],t?.assignee||context.uid);
      if(!assignee.value)assignee.value=context.uid;
      const [importance,important]=check('Важная задача',t?.important);
      const dueType=select([['none','Без срока'],['date','Дата'],['time','Дата и время']],t?.due==null?'none':typeof t.due==='string'?'date':'time');
      const date=input('date',dayOf(t?.due)||today());
      const time=input('time',typeof t?.due==='number'?msk(t.due).slice(11):'09:00');
      const dateLabel=field(el('div'),'Дата',date).parentElement,timeLabel=field(el('div'),'Время (Москва)',time).parentElement;
      const dueWrap=el('div','','task-due');
      const dueTabs=tabs([['none','Без срока'],['date','Дата'],['time','Дата и час']],dueType.value,v=>{dueType.value=v;toggle();dirty=true;});
      dueWrap.append(dueTabs,dateLabel,timeLabel);
      const dueLabel=el('small');
      if(control){
        if(!t?.due){date.value='';dueType.value='date';}date.required=true;
        dueTabs.children[0].hidden=true;
      }
      function toggle(){
        if(mode==='reminder'||kind==='snooze'){dueType.value='time';dueType.disabled=true;}else dueType.disabled=false;
        dueTabs.hidden=dueType.disabled;
        for(const [j,b] of Array.from(dueTabs.children).entries())b.setAttribute('aria-pressed',String(['none','date','time'][j]===dueType.value));
        dateLabel.hidden=dueType.value==='none';timeLabel.hidden=dueType.value!=='time';assignee.disabled=mode==='reminder';importance.hidden=mode==='reminder';
        if(mode==='reminder')assignee.value=context.uid;
        dueLabel.textContent=mode==='reminder'||kind==='snooze'?'Напомнить в':control?'Срок контроля *':'Срок';
      }
      if(kind==='snooze'){
        const later=msk((Date.now()+3600000)/1000);date.value=later.slice(0,10);time.value=later.slice(11);
        f.append(el('p',t?.mode==='reminder'?'Напоминание сработает в новый момент.':'Личное напоминание. Общий срок задачи не меняется.','task-hint'));
      }else if(create||kind==='edit'){
        if(create&&enabled().length>1)f.append(catBar(category,k=>{
          if(k===category||dirty&&!confirm('Сменить категорию и очистить форму?'))return;
          formData={kind:'create',category:k,seed:formData.seed};dirty=false;message('');host.replaceChildren();formView();
        }));
        if(context.patients){readClinical=clinicalForm(f,more,category,t,date,dueType,toggle);editor.update=readClinical.refresh;}
        else if(special){host.append(el('p','Нет доступа к пациентам.'));return;}
        field(fieldsHost||f,special?'Название (автоматически)':'Название *',title);field(fieldsHost||f,'Описание',description);
        if(create){
          const [only,onlyBox]=check('Только напомнить',mode==='reminder');
          const hint=el('p','Напоминание сработает в выбранное время и уйдёт в историю.','task-hint');
          if(category==='general')f.append(only,hint);
          field(f,'Исполнитель',assignee);
          let taskDue=dueType.value,taskAssignee=assignee.value;
          const switchMode=()=>{
            if(onlyBox.checked&&mode==='task'){taskDue=dueType.value;taskAssignee=assignee.value;mode='reminder';}
            else if(!onlyBox.checked&&mode==='reminder'){mode='task';dueType.value=taskDue;assignee.value=taskAssignee;}
            hint.hidden=mode!=='reminder';readClinical?.mode(mode);
            toggle();dirty=true;
          };
          onlyBox.addEventListener('change',switchMode);
          hint.hidden=mode!=='reminder';readClinical?.mode(mode);
        }

        (fieldsHost||f).append(importance);
      }
      if(!create)f.prepend(el('strong','Исполнитель · '+name(t.assignee)));
      f.append(dueLabel,dueWrap);toggle();if(fieldsHost&&(create||kind==='edit'))f.append(more);
      const save=el('button',create?'Создать':kind==='snooze'?'Отложить':'Сохранить','task-btn primary');save.type='submit';f.append(row(save,btn('Отмена',parent)));
      markDirty(f);f.onsubmit=e=>{
        e.preventDefault();if(!e.isTrusted||!valid())return;
        const due=dueType.value==='none'?null:dueType.value==='date'?date.value:inputTime(date.value+'T'+time.value);
        if(dueType.value!=='none'&&(!date.value||dueType.value==='time'&&!Number.isFinite(due))){message('Укажите дату и время.');return;}
        if((mode==='reminder'||kind==='snooze')&&!(due>Date.now()/1000)){message('Выберите будущий момент.');return;}
        if(control&&due==null){message('Нужен срок контроля.');return;}
        const extra=readClinical?readClinical(mode):{};
        if(!extra)return;
        const taskTitle=title.value.trim()||(category==='ct'?'Посмотреть КТ':category==='control'?'Контроль'+(extra.details?.procedure?' · '+extra.details.procedure:''):'');
        let data;
        if(create)data={op:'create',mode,category,...extra,title:taskTitle.slice(0,240),description:description.value,important:mode==='task'&&important.checked,assignee:mode==='task'?assignee.value:context.uid,due};
        else if(kind==='snooze')data={op:'snooze',id:t.id,rev:t.mode==='task'?t.at_rev:t.rev,at:due};
        else{
          const fields=kind==='due'?{due}:{...extra,title:taskTitle.slice(0,240),description:description.value,important:important.checked,due};
          for(const k of Object.keys(fields))if(k==='details'?Object.keys({...fields[k],...t[k]}).every(key=>JSON.stringify(fields[k][key])===JSON.stringify(t[k]?.[key])):fields[k]===(k==='important'?!!t[k]:t[k]))delete fields[k];
          if(!Object.keys(fields).length){dirty=false;parent();return;}
          data={op:'edit',id:t.id,rev:t.rev,fields};
        }

        void mutate(data);
      };
      host.append(f);
    }
    if(task)renderCard(task);
    else{
      const create=seed=>{
        if(seed&&!sameScreen(seed.old)){refresh(true);return;}
        newForm(null,'create',seed);
      };
      if(!patientTab)host.append(btn('+ Создать',()=>create(null),'task-btn primary'));
      return create;
    }
    }
  function badges(){
    if(!dock)return;
    const values=[counts?.completed,counts?.upcoming,counts?.overdue];
    dock.querySelectorAll('i').forEach((n,i)=>{n.textContent=num(values[i]);});
    const badge=dock.querySelector('em');badge.hidden=!total;badge.textContent=num(total);
  }
  function attach(){
    const root=page(),slot=root?.getElementById('omega-slot'),d=root?.getElementById('dock');
    if(!slot || !d || slot.hidden){if(dock)dock.hidden=true;return false;}
    if(!dock?.isConnected){
      const style=el('style',dockCSS);root.append(style);
      dock=el('div');dock.id='u82';
      const svg=p=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+p+'"/></svg>';
      dock.innerHTML='<button type="button" title="Сегодня · выполнено / предстоит / просрочено">'+svg('M9 4H5v17h14V4h-4M9 2h6v4H9zM8 13l3 3 5-6')+'<i></i><i></i><i></i></button>'+
        '<button type="button" title="Уведомления">'+svg('M10 21h4M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3Z')+'<em hidden></em></button>';
      badges();
    }
    dock.hidden=false;
    const doc=root.querySelector('#dock-items .doc');
    const anchor=d.dataset.layout==='launcher'||!doc?slot:doc;
    if(anchor.nextElementSibling!==dock)anchor.after(dock);
    return true;
  }
  function hide(){
    opened=false;serial++;panel.classList.remove('open');panel.inert=true;
    banner.hidden=true;clearTimeout(noticeTimer);schedule();
  }
  function clear(){
    patientTab=patientKey='';returnCard=false;generation++;editor=pendingWrite=null;body.inert=false;title.textContent="";hide();actor=null;instance=null;counts=total=latest=undefined;card=source=cat='';day=null;
    tab='today';filter='mine';unread=busy=false;limit=50;offset=0;
    body.replaceChildren();nav.replaceChildren();banner.replaceChildren();error.textContent='';badges();
  }
  function show(next){
    if(!current()||busy)return;
    if(page()?.getElementById('wrap')?.classList.contains('open')){
      alert('Сначала закройте открытую панель Медзаписи.');return;
    }
    SQNS_ASSISTANT_UI.hide();banner.hidden=true;
    opened=true;panel.inert=false;panel.classList.add('open');
    if((editor||pendingWrite)&&next===tab){refresh();return;}
    if(next!==tab&&!discard())return;
    if(next!==tab){patientTab='';card=source='';day=null;offset=0;limit=50;}
    tab=next;refresh(true);
  }
  function schedule(){
    clearTimeout(clock);
    clock=setTimeout(()=>refresh(),document.hidden?60000:opened?5000:15000);
  }
  async function request(command,s,verified){
    const path=['feed','read','open'].includes(command.op)?'notifications':'tasks';
    const a=actor,id=instance;
    if(!a||s!==serial)throw Error('stale');
    const r=await OMEGA_LINK.post('/api/server/v1/'+path,{command},id,9000,a,verified);
    if(s!==serial||!current())throw Error('stale');
    if(!r.ok)throw Error(r.code);
    return r;
  }
  function fail(e,s){
    if(s!==serial)return;
    if(!current()||e.message==='no_access'){clear();if(dock)dock.hidden=true;return;}
    if(!editor&&!pendingWrite)body.replaceChildren();
    banner.hidden=true;counts=total=undefined;badges();
    if(!editor&&!pendingWrite)error.textContent='Не удалось обновить данные. Повторим автоматически.';
  }
  async function notice(n,read=false){
    if(busy||!current())return;
    if((editor||pendingWrite)&&page()?.getElementById('wrap')?.classList.contains('open'))return;
    if((editor||pendingWrite)&&!discard())return;
    if(!opened)show('feed');
    if(!opened)return;
    error.textContent='';busy=true;banner.hidden=true;const s=++serial;
    try{
      const r=await request(read?{op:'read',id:n.id}:{op:'open',token:n.token},s);
      if(!read){
        if(r.state==='open'&&r.action==='task'){card=r.id;offset=body.scrollTop;}
        else if(r.state==='open'&&r.action==='day'){day=r;tab='today';}
        else error.textContent=r.state==='obsolete'?'Событие больше не актуально.':'Источник недоступен.';
      }
    }catch(e){fail(e,s);}
    finally{busy=false;if(s===serial)refresh(false,true);}
  }
  function markRelation(container,copy,item){
    const {relation,participant}=item.details||{};
    container.style.backgroundImage='';
    const spec=new Map([
      ['sent',['Вы поручили','#ede9fe','#5b21b6']],
      ['received',['Вам поручено','#dbeafe','#1e40af']],
      ['reminder',['Напоминание','#ccfbf1','#115e59']]
    ]).get(relation);
    if(!spec)return;
    const badge=el('span',spec[0]+(participant?' · '+participant:''),'relation');
    badge.title=badge.textContent;
    badge.style.background=spec[1];badge.style.color=spec[2];
    copy.append(badge);
    if(relation==='sent')container.style.backgroundImage='linear-gradient(#8b5cf61a,#8b5cf61a)';
  }
  function noticeMeta(container,n){
    const meta=el('span','','meta');
    markRelation(container,meta,n);
    const event=labels[n.kind]||labels.generic;
    if(n.details?.title&&n.details.title!==event)meta.append(el('span',event,'event'));
    if(n.at)meta.append(el('time',time(n.at)));
    return meta;
  }
  function emit(items){
    if(!active()||!items.length)return;
    try{if(!localStorage.getItem(soundKey())&&audio?.state==='running'){
      const osc=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime;
      osc.frequency.value=740;gain.gain.setValueAtTime(.055,t);gain.gain.exponentialRampToValueAtTime(.001,t+.18);
      osc.connect(gain);gain.connect(audio.destination);osc.start();osc.stop(t+.19);
    }}catch{}
    const n=items.find(x=>!opened||!source||x.source_key!==source);
    if(!n)return;
    const open=btn('',()=>notice(n));
    open.append(noticeMeta(banner,n),el('span',n.details?.title||labels[n.kind]||labels.generic,'notice-title'));
    const close=btn('×',()=>banner.hidden=true);close.title='Закрыть уведомление';
    banner.replaceChildren(close,open);
    banner.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>banner.hidden=true,6000);
  }
  function parent(){
    if(busy){hide();return;}
    if(editor||pendingWrite){if(discard())refresh(true);return;}
    if(card){card=source='';refresh(true);}
    else if(patientTab){patientTab='';refresh(true);}
    else if(day){day=null;refresh(true);}
    else hide();
  }
  function draw(ctx,data,here,linked){
    const y=body.scrollTop;
    title.textContent=card?'Карточка задачи':tab==='feed'?'Уведомления':'Задачи';
    back.hidden=!(day||card||patientTab);nav.hidden=!!card;
    nav.replaceChildren(...['today','tasks','feed'].map((k,i)=>btn(['Сегодня','Задачи','Уведомления'+(total?' · '+num(total):'')][i],()=>{
      day=null;patientTab='';show(k);
    },tab===k?'on':'')));
    const expanded=card&&source===data.source_key&&body.querySelector('.task-history')?.parentElement.open;
    body.replaceChildren();source='';
    if(card){
      source=data.source_key;
      taskView(ctx,data);
      if(expanded&&body.querySelector('.task-history'))body.querySelector('.task-history').parentElement.open=true;
      body.scrollTop=y;return;
    }
    if(tab==='feed'){
      const muted=!!localStorage.getItem(soundKey());
      body.append(line(btn('Только непрочитанные',()=>{unread=!unread;limit=50;refresh(true);},unread?'on':''),
        btn(muted?'Звук выключен':'Звук включён',()=>{
          if(muted)localStorage.removeItem(soundKey());else localStorage.setItem(soundKey(),'1');
          refresh();
        })));
      for(const n of data.items){
        const box=el('div','','box'),open=btn(n.details?.title||labels[n.kind]||labels.generic,()=>notice(n));
        if(!n.seen)box.style.setProperty('--accent','#6366f1');
        open.className='notice-title';
        box.append(noticeMeta(box,n),open);
        if(n.details?.description)box.append(el('p',n.details.description));
        if(n.obsolete||!n.seen){
          const foot=el('div','','meta');
          if(n.obsolete)foot.append(el('span','Неактуально','obsolete'));
          if(!n.seen)foot.append(btn('Прочитать',()=>notice(n,true),'on'));
          box.append(foot);
        }
        body.append(box);
      }
      if(data.items.length===limit)body.append(btn('Ещё',()=>{limit+=50;refresh();}));
      if(!data.items.length)body.append(el('p','Нет уведомлений','empty'));
    }else{
      let items=data.items;
      const cats=ctx.catalog.categories.filter(x=>x.enabled);
      let add;
      if(here){
        const box=el('div','','pnow');box.style.marginBottom='10px';
        const name=el('span',here.name,'pnm');name.title=here.full;name.style.flex='1';
        const open=btn('Активные · '+linked.items.length,()=>{patientTab='mine';refresh(true);},'pmode');
        box.append(name,open,btn('+ По карте',()=>add(here),'pmode'));
        body.append(box);
      }
      if(patientTab){
        const selector=line(...['mine','history'].map((k,i)=>btn(['Активные','История'][i],()=>{
          patientTab=k;refresh(true);
        },patientTab===k?'on':'')));
        selector.classList.add('switch');body.append(selector);
      }else if(tab==='tasks'){
        const selector=line(...['mine','sent','history'].map((k,i)=>btn(['Мои','Поручил','История'][i],()=>{
          filter=k;offset=0;refresh(true);
        },filter===k?'on':'')));
        selector.classList.add('switch');body.append(selector);
        if(!cats.some(x=>x.id===cat))cat='general';
        const row=line();row.classList.add('minor');
        for(const x of cats)row.append(btn(x.name+' · '+items.filter(t=>t.category===x.id).length,()=>{cat=x.id;offset=0;refresh(true);},cat===x.id?'on':''));
        if(cats.length>1)body.append(row);
        items=items.filter(t=>t.category===cat);
      }else if(day){
        items=items.filter(t=>day.ids.includes(t.id));body.append(el('h3','Сводка за '+time(day.day)));
      }else body.append(line(el('strong','Сегодня'),...[counts.completed,counts.upcoming,counts.overdue].map(n=>el('i',num(n)))));
      if(!day)add=taskView(ctx,null);
      let group='';
      for(const t of items){
        const g=patientTab?'':t.overdue?'Просрочено':tab==='today'?'Предстоит':filter==='history'?'История':t.due?'Со сроком':'Без срока';
        if(group!==g){group=g;body.append(el('h3',g));}
        const x=cats.find(x=>x.id===t.category),rem=t.mode==='reminder';
        const b=btn('',()=>{offset=body.scrollTop;card=t.id;refresh(true);},'box');
        b.style.setProperty('--accent',palette[rem?ctx.catalog.reminder:x?.color]?.split(' ')[0]||'#cad6e5');
        const meta=el('span','','meta');
        meta.append(el('span',rem?'Напоминание':x?.name||'Задача'),el('time',time(t.due)));
        b.append(meta,el('strong',(t.important?'! ':'')+t.title,'notice-title'));
        if(!patientTab&&t.details?.patient)b.append(el('p',t.details.patient));
        if(!t.opened&&!rem&&t.assignee===ctx.uid&&t.author!==ctx.uid)b.append(el('small','● Не просмотрено'));
        body.append(b);
      }
      if(!items.length)body.append(el('p','Нет задач','empty'));
    }
    body.scrollTop=offset||y;offset=0;
  }
  async function refresh(reset=false,keep=false){
    if(busy)return;
    clearTimeout(clock);
    const s=++serial;
    if(reset&&!editor&&!pendingWrite){body.replaceChildren(el('p','Загрузка…','empty'));body.scrollTop=0;}
    if(!keep&&!editor&&!pendingWrite)error.textContent='';
    try{
      if(!attach()){if(!current()||(!editor&&!pendingWrite))clear();else hide();return;}
      const id=OMEGA_LINK.config()?.instance;
      if(!id){clear();dock.hidden=true;return;}
      const a=await OMEGA_LINK.verify();
      if(s!==serial)return;
      if(!a&&current()&&(editor||pendingWrite)){hide();return;}
      if(!a||!OMEGA_LINK.valid(a,id)||(actor&&!current())){clear();dock.hidden=true;return;}
      actor=a;instance=id;
      const query=cmd=>request(cmd,s,a);
      const [today,feed,ctx]=await Promise.all([query({op:'list',tab:'today'}),query({op:'feed'}),opened?query({op:'context'}):null]);
      if(s!==serial||!current())return;
      counts=today.today_counts;total=feed.unread;badges();
      const fresh=latest==null?[]:feed.items.filter(n=>n.id>latest&&!n.seen&&!n.obsolete);
      if(latest==null)latest=feed.latest;
      if(editor&&ctx&&ctx.uid!==editor.uid){clear();return;}
      if(opened&&!editor&&!pendingWrite){
        let data=today;
        if(card)data=await request({op:'get',id:card},s);
        else if(tab==='feed'){
          data=unread?await query({op:'feed',unread:true}):feed;
          while(data.items.length<limit && data.items.length && !(data.items.length%50)){
            const next=await request({op:'feed',before:data.items.at(-1).id,unread},s);
            if(!next.items.length)break;
            data.items.push(...next.items);
          }
        }else if(day||tab==='tasks')data=await query({op:'list',tab:day?'mine':filter});
        if(s!==serial||!current())return;
        const here=!card&&!day&&tab!=='feed'&&ctx.patients?patientHere():null;
        let linked;
        if(here){
          patientKey=here.old.revision;
          linked=await query({op:'list',tab:'mine',patient:here.id});
          if(patientTab)data=patientTab==='mine'?linked:await query({op:'list',tab:'history',patient:here.id});
          if(!sameScreen(here.old)||s!==serial)return;
        }else if(!card)patientTab='';
        draw(ctx,data,here,linked);
        if(card&&!data.locked&&!data.opened&&data.assignee===ctx.uid){
          requestAnimationFrame(()=>requestAnimationFrame(()=>{
            if(s===serial&&current()&&active()&&opened&&panel.isConnected&&panel.getClientRects().length)
              request({op:'seen',id:data.id,rev:data.rev},s).catch(e=>fail(e,s));
          }));
        }
      }
      if(active())latest=feed.latest;
      emit(fresh);
    }catch(e){fail(e,s);}
    finally{if(s===serial)schedule();}
  }
  function init(){
    if(location.origin!=='https://app2.sqns.ru'||!/^\/admin(?:\/|$)/.test(location.pathname))return;
    if(!document.body){document.addEventListener('DOMContentLoaded',init,{once:true});return;}
    host=el('div');const root=host.attachShadow({mode:'closed'});
    panel=el('section');panel.inert=true;title=el('strong');nav=el('nav');body=el('main');error=el('output');
    banner=el('aside');banner.hidden=true;
    const header=el('header');back=btn('←',parent);
    header.append(back,title,btn('−',hide),btn('×',()=>{if(!discard())return;hide();patientTab='';returnCard=false;card=source='';day=null;tab='today';body.replaceChildren();}));
    panel.append(header,nav,error,body);root.append(el('style',css),panel,banner);document.body.append(host);
    window.addEventListener('click',e=>{
      if(!e.isTrusted)return;
      const path=e.composedPath();
      if(actor&&(!audio||audio.state==='suspended'))try{audio||=new AudioContext();audio.resume().catch(()=>{});}catch{}
      if(dock&&path.includes(dock)){
        const feed=path.includes(dock.lastElementChild);
        if(!current()){refresh();return;}
        if(opened&&feed===(tab==='feed'))hide();
        else{const restore=returnCard&&card;returnCard=false;show(restore?tab:feed?'feed':tab==='feed'?'today':tab);}
      }else if(opened&&path.some(n=>n?.dataset?.dk||n?.classList?.contains('dock-launch')))hide();
    },true);
    window.addEventListener('keydown',e=>{
      if(e.isTrusted&&opened&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();parent();}
    },true);
    const check=()=>{
      if(actor&&!current()){clear();return;}
      if(opened&&page()?.getElementById('wrap')?.classList.contains('open'))hide();
      if(opened&&current()&&!busy&&!pendingWrite){
        const key=patientHere()?.old.revision||'';
        if(key!==patientKey){
          patientKey=key;
          if(editor)editor.update?.();
          else if(!card&&!day&&tab!=='feed'){body.replaceChildren();refresh();}
        }
      }
      const slot=page()?.getElementById('omega-slot');
      if(!dock?.isConnected&&slot&&!slot.hidden&&!actor)refresh();
      else if(actor&&!attach()&&!editor&&!pendingWrite)clear();
    };
    setInterval(check,500);
    window.addEventListener('storage',check);
    window.addEventListener('pagehide',()=>{clear();clearTimeout(clock);});
    document.addEventListener('visibilitychange',()=>document.hidden?schedule():refresh());
    window.addEventListener('focus',()=>{if(!document.hidden)refresh();});
    refresh();
  }
  function fromChat(id,expected=actor,installation=instance){
    if(!current()||!expected||installation!==instance||!OMEGA_LINK.valid(expected,installation)||
        busy||document.hidden||page()?.getElementById('wrap')?.classList.contains('open'))return false;
    if(!discard()||!current())return false;
    patientTab=source='';returnCard=false;day=null;offset=0;limit=50;
    tab=id?'tasks':'feed';card=id||'';unread=false;
    show(tab);
    return opened;
  }
  return {init,fromChat};
})();
