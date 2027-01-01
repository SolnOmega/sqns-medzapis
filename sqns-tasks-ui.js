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
    :host{all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483003;color:#0f172a;font:14px/1.4 Arial,sans-serif}
    *{box-sizing:border-box} [hidden]{display:none!important}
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
    main{padding:16px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;flex:1}
    .box,aside{display:block;width:100%;text-align:left;background:white;padding:10px 12px;border:1px solid #d6e0ed;border-left:4px solid var(--accent,#cad6e5);border-radius:13px;margin:10px 0}
    small,p{display:block;color:#546782;font-size:13px;font-weight:400;margin:3px 0;white-space:pre-wrap}
    h3{margin:14px 0 8px;font-size:15px}i{font:bold 14px Arial;padding:4px 8px;border-radius:9px;background:#d6f5e7;color:#08734d}
    i+i{background:#ffedc3;color:#875307}i+i+i{background:#ffe0e4;color:#b72c42}
    .switch{gap:5px;background:#e8eef6;padding:4px;border-radius:13px}
    .switch button{flex:1 1 85px;min-height:40px;padding:7px 10px;font-size:15px;color:#475569}
    .switch button.on{background:#fff;color:#3730a3;box-shadow:0 1px 4px #0f172a1c}
    .minor{margin:12px 0 16px;gap:7px}
    .minor button{font-size:13px;min-height:32px;padding:5px 11px;border:1px solid #d5deeb;border-radius:18px;background:white;color:#475569;max-width:100%;overflow-wrap:anywhere}
    .minor button.on{background:#eef2ff;border-color:#a5b4fc;color:#4338ca}
    .box button,aside button{font-size:14px;padding:4px 0;text-align:left;overflow-wrap:anywhere;max-width:100%}
    .box button.on{display:block;font-size:13px}
    output{color:#983c23;padding:8px 16px}output:empty{display:none}
    aside{pointer-events:auto;position:absolute;bottom:15px;right:16px;width:min(360px,100vw - 32px);box-shadow:0 8px 32px #13274c35;overflow-wrap:anywhere;--accent:#5168d6}
    aside button:first-child{float:right}aside button:last-child{max-width:85%;text-align:left}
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
    hide();actor=null;instance=null;counts=total=latest=undefined;card=source=cat='';day=null;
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
    if(next!==tab){card=source='';day=null;offset=0;limit=50;}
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
    body.replaceChildren();banner.hidden=true;counts=total=undefined;badges();
    error.textContent='Не удалось обновить данные. Повторим автоматически.';
  }
  async function notice(n,read=false){
    if(busy||!current())return;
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
    const spec=new Map([
      ['sent',['Вы поручили','#ede9fe','#5b21b6']],
      ['received',['Вам поручено','#dbeafe','#1e40af']],
      ['reminder',['Напоминание','#ccfbf1','#115e59']]
    ]).get(relation);
    if(!spec)return;
    const badge=document.createElement('span');
    badge.textContent=spec[0]+(participant?' · '+participant:'');
    badge.style.cssText='display:block;width:fit-content;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;white-space:normal;padding:3px 8px;border-radius:9px;font:600 12px/1.35 Arial,sans-serif;margin:0 0 4px;background:'+spec[1]+';color:'+spec[2];
    copy.append(badge);
    if(relation==='sent')container.style.backgroundImage='linear-gradient(#8b5cf61a,#8b5cf61a)';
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
    markRelation(open,open,n);
    open.append(el('span',(labels[n.kind]||labels.generic)+' · '+(n.details?.title||'Открыть')));
    banner.replaceChildren(btn('×',()=>banner.hidden=true),open);
    banner.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>banner.hidden=true,6000);
  }
  function parent(){
    if(busy){hide();return;}
    if(card){card=source='';refresh(true);}
    else if(day){day=null;refresh(true);}
    else hide();
  }
  function draw(ctx,data){
    const y=body.scrollTop;
    title.textContent=card?'Карточка задачи':tab==='feed'?'Уведомления':'Задачи';
    back.hidden=!(day||card);nav.hidden=!!card;
    nav.replaceChildren(...['today','tasks','feed'].map((k,i)=>btn(['Сегодня','Задачи','Уведомления'+(total?' · '+num(total):'')][i],()=>{
      day=null;show(k);
    },tab===k?'on':'')));
    body.replaceChildren();source='';
    if(card){
      const t=data;source=t.source_key;
      const name=id=>ctx.people.find(x=>x.id===id)?.name||'Сотрудник';
      body.append(el('h3',t.title));
      if(!t.locked){
        body.append(el('p',t.details?.patient||''),el('p',t.description||''),
          el('p','Срок · '+time(t.due)),el('p','Автор · '+name(t.author)),el('p','Исполнитель · '+name(t.assignee)),
          el('p',({active:'Активна',done:'Выполнена',cancelled:'Отменена',rejected:'Отклонена',fired:'Сработало'})[t.state]||''));
      }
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
        if(!n.seen)box.style.setProperty('--accent','#5168d6');
        markRelation(box,box,n);
        box.append(el('small',(labels[n.kind]||labels.generic)+' · '+time(n.at)),open);
        if(n.details?.description)box.append(el('p',n.details.description));
        if(n.obsolete)box.append(el('small','Событие больше не актуально'));
        if(!n.seen)box.append(btn('Прочитать',()=>notice(n,true),'on'));
        body.append(box);
      }
      if(data.items.length===limit)body.append(btn('Ещё',()=>{limit+=50;refresh();}));
      if(!data.items.length)body.append(el('p','Нет уведомлений'));
    }else{
      let items=data.items;
      const cats=ctx.catalog.categories.filter(x=>x.enabled);
      if(tab==='tasks'){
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
      let group='';
      for(const t of items){
        const g=t.overdue?'Просрочено':tab==='today'?'Предстоит':filter==='history'?'История':t.due?'Со сроком':'Без срока';
        if(group!==g){group=g;body.append(el('h3',g));}
        const x=cats.find(x=>x.id===t.category),rem=t.mode==='reminder';
        const b=btn('',()=>{offset=body.scrollTop;card=t.id;refresh(true);},'box');
        b.style.setProperty('--accent',palette[rem?ctx.catalog.reminder:x?.color]?.split(' ')[0]||'#cad6e5');
        b.append(el('small',(rem?'Напоминание':x?.name||'Задача')+' · '+time(t.due)),el('strong',(t.important?'! ':'')+t.title));
        if(t.details?.patient)b.append(el('p',t.details.patient));
        if(!t.opened&&!rem&&t.assignee===ctx.uid&&t.author!==ctx.uid)b.append(el('small','● Не просмотрено'));
        body.append(b);
      }
      if(!items.length)body.append(el('p','Нет задач'));
    }
    body.scrollTop=offset||y;offset=0;
  }
  async function refresh(reset=false,keep=false){
    if(busy)return;
    clearTimeout(clock);
    const s=++serial;
    if(reset){body.replaceChildren(el('p','Загрузка…'));body.scrollTop=0;}
    if(!keep)error.textContent='';
    try{
      if(!attach()){clear();return;}
      const id=OMEGA_LINK.config()?.instance;
      if(!id){clear();dock.hidden=true;return;}
      const a=await OMEGA_LINK.verify();
      if(s!==serial)return;
      if(!a||!OMEGA_LINK.valid(a,id)||(actor&&!current())){clear();dock.hidden=true;return;}
      actor=a;instance=id;
      const query=cmd=>request(cmd,s,a);
      const [today,feed,ctx]=await Promise.all([query({op:'list',tab:'today'}),query({op:'feed'}),opened?query({op:'context'}):null]);
      if(s!==serial||!current())return;
      counts=today.today_counts;total=feed.unread;badges();
      const fresh=latest==null?[]:feed.items.filter(n=>n.id>latest&&!n.seen&&!n.obsolete);
      if(latest==null)latest=feed.latest;
      if(opened){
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
        draw(ctx,data);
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
    header.append(back,title,btn('−',hide),btn('×',()=>{hide();card=source='';day=null;tab='today';body.replaceChildren();}));
    panel.append(header,nav,error,body);root.append(el('style',css),panel,banner);document.body.append(host);
    window.addEventListener('click',e=>{
      if(!e.isTrusted)return;
      const path=e.composedPath();
      if(actor&&(!audio||audio.state==='suspended'))try{audio||=new AudioContext();audio.resume().catch(()=>{});}catch{}
      if(dock&&path.includes(dock)){
        const feed=path.includes(dock.lastElementChild);
        if(!current()){refresh();return;}
        if(opened&&feed===(tab==='feed'))hide();
        else show(feed?'feed':tab==='feed'?'today':tab);
      }else if(opened&&path.some(n=>n?.dataset?.dk||n?.classList?.contains('dock-launch')))hide();
    },true);
    window.addEventListener('keydown',e=>{
      if(e.isTrusted&&opened&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();parent();}
    },true);
    const check=()=>{
      if(actor&&!current()){clear();return;}
      if(opened&&page()?.getElementById('wrap')?.classList.contains('open'))hide();
      const slot=page()?.getElementById('omega-slot');
      if(!dock?.isConnected&&slot&&!slot.hidden&&!actor)refresh();
      else if(actor&&!attach())clear();
    };
    setInterval(check,500);
    window.addEventListener('storage',check);
    window.addEventListener('pagehide',()=>{clear();clearTimeout(clock);});
    document.addEventListener('visibilitychange',()=>document.hidden?schedule():refresh());
    window.addEventListener('focus',()=>{if(!document.hidden)refresh();});
    refresh();
  }
  return {init};
})();
