// GM secret remains local and protects the existing encrypted outbox.
const SQNS_GCAL_SERVER = (() => {
  'use strict';
  const ns = 'personal-v1:' + location.origin;
  const stored = () => GM_getValue(ns, null);
  let connected=null;
  function current(){
    const c=OMEGA_LINK.config(), link=stored();
    if (!c || link?.instance!==c.instance || !/^[a-f0-9]{64}$/.test(link.secret)) return null;
    if (!connected || !OMEGA_LINK.valid(connected,c.instance)) return null;
    return {instance:c.instance,local:c.local,secret:link.secret,state:'connected',actor:connected};
  }
  const error = (code, message) => ({ok:false,code,error:message});
  const denied = () => error('no_access','Нет доступа к календарям. Проверьте вход в SQNS.');
  const uncertain = () => error('uncertain','Результат не подтверждён. Обновите календарь и проверьте запись перед повтором.');
  const offline = () => error('offline','Нет связи с сервером.');
  const messages = {
    no_access:'Нет доступа к календарю.',
    not_ours:'Подтвердите изменение записи, созданной вне SQNS.',
    changed:'Запись уже изменили. Обновите расписание.',
    conflict:'Настройки изменились на другом ПК.',
    server_source:'Включите прямой OAuth на сервере.',
    print_invalid:'Проверьте размер или формат логотипа и длину текстов печати.',
    unsupported:'Перенос доступен для одиночных записей без участников.',
    scope:'Обновите разрешение Google на сервере для изменения событий.',
    unlinked:'Этот профиль врача не привязан к аккаунту ОМЕГИ.',
    operation_conflict:'Повтор конфликтующей операции настроек.',
    invalid:'Проверьте значения настроек.',
    uncertain:uncertain().error,
  };
  async function connect(manual, notify) {
    const a=OMEGA_LINK.config(), actor=await OMEGA_LINK.verify();
    if (!a || !actor) { connected=null; return denied(); }
    const res=await OMEGA_LINK.post('/api/server/v1/calendar',{op:'connect'},a.instance,12000,actor,actor);
    if (!res.ok || res.instance!==a.instance || res.state!=='connected'){
      if(res.code==='no_access') connected=null;
      return res.code==='offline' || res.code==='unavailable' ? offline() : denied();
    }
    const init=()=>{
      if (!OMEGA_LINK.valid(actor,a.instance)) return false;
      const old=stored();
      if (old && (old.instance!==a.instance || !/^[a-f0-9]{64}$/.test(old.secret))) return false;
      if (!old) GM_setValue(ns,{instance:a.instance,secret:hex(crypto.getRandomValues(new Uint8Array(32)))});
      return true;
    };
    if (!(await navigator.locks.request(ns+':init',init))) return denied();
    const previous=current();
    connected=actor;
    const link=current();
    if (!link) return denied();
    GM_deleteValue(cacheKey(link)+'.denied');
    if (!previous) {
      GM_deleteValue(ns+':manual');
      notify();
      resumeClinical();
      void resumePreferences();
    }
    if (GM_getValue(cacheKey(link),null)?.dirty && active())
      void handle({op:'config'},SQNS_GCAL_DIRECT).catch(()=>{});
    return {ok:true,state:'connected'};
  }
  async function send(link,payload,target='calendar'){
    const mode=target===true?'print':target||'calendar';
    if (!['calendar','print','preferences','recommendations'].includes(mode) ||
        current()?.secret!==link.secret) return denied();
    const res=await OMEGA_LINK.post('/api/server/v1/'+mode,payload,link.instance,
      mode==='calendar'?44000:16000,link.actor);
    if (['create','update','remove','move'].includes(payload.op) &&
        ['offline','response','server','unavailable','changed_actor'].includes(res.code)) return uncertain();
    if (['no_access','changed_actor'].includes(res.code)) { connected=null; return denied(); }
    return res.ok ? res : {...res,ok:false,error:messages[res.code] || 'Сервер отклонил запрос.'};
  }
  const cacheKey = link => ns+':settings:'+link.instance+':'+link.secret.slice(0,16);
  const printFields = {
    org:['name','inn','addr','phone','lic','extra'],
    sign:['plan','act','formula'],
    fixed:['pos','fio'],
    texts:['planConsent','planNote','actNote','actPatient'],
  };
  function printValue(value) {
    return {
      ...Object.fromEntries(Object.entries(printFields).map(([group, fields]) => [
        group, Object.fromEntries(fields.filter(key => typeof value?.[group]?.[key] === 'string')
          .map(key => [key, value[group][key]])),
      ])),
      logo: typeof value?.logo === 'string' ? value.logo : '',
      ...(typeof value?.logoColor === 'string' ? {logoColor:value.logoColor} : {}),
    };
  }
  async function printSettings(m) {
    const link=active();
    if (!link || link.state!=='connected') return error('local','Настройки печати хранятся на этом ПК.');
    const key=cacheKey(link)+':print';
    const snapshot = cached => cached && {ok:true,rev:cached.edit || cached.rev,data:cached.data,
      pending:!!cached.edit,notice:cached.notice};
    if (m.op==='peekPrint') return snapshot(GM_getValue(key,null)) || error('empty','');
    const run=async () => {
      if (active()?.secret!==link.secret) return error('local','Подключение изменилось.');
      const cached=GM_getValue(key,null);
      const saving=m.op==='setPrint';
      const previous=snapshot(cached);
      if (saving && m.rev!==(previous?.rev ?? null)) {
        return {...previous,...error('conflict',messages.conflict)};
      }
      const payload=saving || cached?.edit
        ? {op:'setPrint',rev:cached?.rev,value:saving?printValue(m.value):cached.data}
        : {op:'getPrint',...(!cached?.data && m.seed ? {seed:printValue(m.seed)} : {})};
      if (saving && !cached) return error('offline','Сначала загрузите настройки печати с сервера.');
      const result=await send(link,payload,true);
      if (active()?.secret!==link.secret) return error('local','Подключение изменилось.');
      if (result.ok || result.code==='conflict') {
        if (result.code==='conflict' && payload.op==='setPrint') {
          GM_setValue(key+'.conflict',payload);
          result.error='Настройки печати изменились на другом ПК. Отклонённая версия сохранена в браузере.';
        }
        const notice=!saving && (result.code==='conflict' ? result.error : cached?.notice);
        GM_setValue(key,{rev:result.rev,data:result.data,notice:notice || ''});
        return {...result,notice};
      }
      if (result.code==='no_access') {
        if (cached?.edit) GM_setValue(key+'.conflict',cached);
        GM_deleteValue(key);
        return result;
      }
      if (['offline','unavailable','response','server'].includes(result.code)) {
        if (!saving) return previous || result;
        const edit=crypto.randomUUID();
        GM_setValue(key,{rev:cached.rev,edit,data:payload.value});
        return {ok:true,rev:edit,data:payload.value,pending:true};
      }
      return result;
    };
    return globalThis.navigator?.locks ? navigator.locks.request(ns+':print:'+link.instance,run) : run();
  }
  function ticket() {
    try { return JSON.parse(localStorage.getItem('sqnsmz.ticket.settings')) || {}; } catch { return {}; }
  }
  function clean(config,initial=false) {
    const {v,dur,sun,shifts,phrases}=config;
    const cals={};
    const t=initial?ticket():config.ticket || {};
    const {phoneOn,phone,extra,note}=t;
    for (const [id,c] of Object.entries(config.cals || {})) {
      const {emp,hide,week,spec,specs,scol,color,ticketShow}=c;
      cals[id]={emp,hide,week,spec,specs,scol,color,ticketShow:initial?t.show?.['cal:'+id]:ticketShow};
    }
    return JSON.parse(JSON.stringify({v,dur,sun,shifts,phrases,cals,ticket:{phoneOn,phone,extra,note}}));
  }
  function saveTicket(config) {
    const key='sqnsmz.ticket.settings', old=ticket(), show={...old.show};
    for (const [id,c] of Object.entries(config.cals)) show['cal:'+id]=c.ticketShow;
    const backup=key+'.beforeServer';
    if (!localStorage.getItem(backup)) localStorage.setItem(backup,JSON.stringify(old));
    localStorage.setItem(key,JSON.stringify({...old,...config.ticket,show}));
  }
  function active() {
    const link=current();
    return link && link.state==='connected' && !GM_getValue(ns+':manual',false) ? link : null;
  }
  function manual(value) {
    GM_setValue(ns+':manual',value);
  }
  async function intent(m) {
    const fields=[m.op,m.cal,m.destination,m.eid,m.start,m.end,m.title,m.patientId,m.colorId];
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(fields)));
    return ns+':intent:'+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
  }
  async function handle(m,direct) {
    const link=active();
    if (!link || link.state!=='connected') return denied();
    const key=cacheKey(link), cached=GM_getValue(key,null);
    if (m.op==='config' && !cached) {
      const first=await handle({op:'boot'},direct);
      return first.ok ? {ok:true,data:first.config,rev:first.rev} : first;
    }
    if (m.op==='boot' && GM_getValue(key+'.notice',false)) {
      GM_deleteValue(key+'.notice');
      return error('conflict','Пока ПК был без сети, настройки изменили на другом ПК. Локальная копия сохранена отдельно. Откройте запись ещё раз и проверьте настройки сервера.');
    }
    const local=direct.getConfig('clinic',direct.profile('clinic')).data;
    const payload={};
    for (const k of ['op','cal','destination','cals','from','to','eid','start','end','title','description','patientId','by','reqId','colorId','force'])
      if (Object.hasOwn(m,k)) payload[k]=m[k];
    if (m.op==='boot' && !cached && local && direct.status().mode==='clinic') payload.seed=clean(local,true);
    if (m.op==='setConfig') {
      if (!local && Object.values(m.config.cals).some(c=>c.reception))
        return error('profile','Для пометок приёма нужен локальный профиль клиники.');
      payload.config=clean(m.config);
      payload.rev=m.rev;
    }
    let r;
    if (cached?.dirty && ['boot','config'].includes(m.op)) {
      const retry=await send(link,{op:'setConfig',config:cached.config,rev:cached.rev});
      if (current()?.secret!==link.secret) return denied();
      if (JSON.stringify(cached)!==JSON.stringify(GM_getValue(key,null))) return error('conflict',messages.conflict);
      if (retry.code==='conflict') {
        GM_setValue(key+'.conflict',cached);
        GM_setValue(key+'.notice',m.op!=='boot');
        GM_setValue(key,{...cached,dirty:false,config:retry.data,rev:retry.rev});
        return error('conflict','Настройки изменились на другом ПК. Локальная копия сохранена отдельно. Откройте запись ещё раз и проверьте настройки сервера.');
      }
      if (!retry.ok && retry.code!=='offline') return retry;
      if (retry.ok) {
        Object.assign(cached,{dirty:false,config:retry.data,rev:retry.rev});
        GM_setValue(key,cached);
        saveTicket(retry.data);
      } else r=retry;
    }
    const mutation=['create','update','remove','move'].includes(m.op);
    const marker=mutation?await intent(m):null;
    const pending=marker && GM_getValue(marker,null);
    // A prepared form can outlive the LAN. Select the existing backup BEFORE
    // sending create. Never fail over after an attempted or uncertain mutation.
    if (!pending && !r && m.op==='create' && /^ac5-[0-9a-f]{64}$/.test(m.reqId) &&
        cached && direct.status().mode==='clinic' && direct.status().connected) {
      const probe=await send(link,{op:'connect'});
      if (!probe.ok && probe.code!=='offline') return probe;
      if (current()?.secret!==link.secret) return denied();
      if (!probe.ok) r=offline();
    }
    if (mutation) {
      payload.operationId=pending?.id || crypto.randomUUID();
      if (pending) {
        payload.checkOnly=true;
        if (m.op==='create') payload.reqId=pending.reqId;
      }
      GM_setValue(marker,{id:payload.operationId,reqId:payload.reqId});
    }
    r ||= await send(link,payload);
    if (r.code==='unavailable') r=offline();
    if (r.code==='offline' && GM_getValue(key+'.denied',false)) r=denied();
    // Without a verified catalog there is no safe automatic fallback.
    if (mutation) {
      if (pending && !r.ok) return uncertain();
      if (r.code!=='uncertain') GM_deleteValue(marker);
    }
    if (current()?.secret!==link.secret) return denied();
    if (r.code==='offline' && cached) {
      if (m.op==='setConfig') {
        if (JSON.stringify(m.rev)!==JSON.stringify(cached.rev)) return {...error('conflict',messages.conflict),data:cached.config,rev:cached.rev};
        for (const id of new Set([...Object.keys(cached.config.cals),...Object.keys(payload.config.cals)])) {
          if ((payload.config.cals[id]?.emp || '')!==(cached.config.cals[id]?.emp || '')) return error('online','Для изменения привязки врача нужен сервер.');
        }
        if (Object.entries(m.config.cals).some(([id,c])=>JSON.stringify(c.reception)!==JSON.stringify(local?.cals?.[id]?.reception)))
          return error('online','Для изменения данных приёма восстановите подключение к серверу.');
        GM_setValue(key,{...cached,dirty:true,config:payload.config});
        return {ok:true,rev:m.rev,pending:true};
      }
      if (m.op==='config') r={ok:true,data:cached.config,rev:cached.rev};
      if (m.op==='boot') r={ok:true,data:cached.calendars,config:cached.config,rev:cached.rev};
      if (m.op==='calendars') return {ok:true,data:cached.calendars};
      if (m.op==='move') return r;
      if (r.code==='offline' && direct.status().mode==='clinic') {
        const ids=m.op==='list'?m.cals:[m.cal];
        if (!ids.every(id=>cached.calendars.some(c=>c.id===id && (m.op==='list'||c.write)))) return denied();
        if (!direct.status().connected) return error('auth','Сервер недоступен. Подключите резервный Google через «Подключение к Google».');
        if (!mutation) return direct.handle(m);
        GM_setValue(marker,{id:payload.operationId,reqId:payload.reqId});
        const backup=await direct.handle(m);
        if (backup.code==='write_unknown') return uncertain();
        GM_deleteValue(marker);
        return backup;
      }
    }
    if (r.code==='conflict') {
      GM_setValue(key+'.conflict',payload);
      for (const [id,c] of Object.entries(r.data?.cals || {})) {
        const notes=local?.cals?.[id]?.reception;
        if (notes) c.reception=notes;
      }
    }
    if (r.ok && ['boot','config','setConfig'].includes(m.op)) {
      const config=m.op==='boot'?r.config:r.data;
      if (config) {
        const calendars=m.op==='boot'?r.data:cached?.calendars;
        if (calendars && config!==cached?.config && JSON.stringify(cached)===JSON.stringify(GM_getValue(key,null))) {
          GM_setValue(key,{config,rev:r.rev,calendars});
          saveTicket(config);
        }
        // Reception annotations stay in the original local clinic profile.
        if (m.op==='setConfig' && local && Object.values(m.config.cals).some(c=>c.reception)) {
          const prev=direct.getConfig('clinic',direct.profile('clinic'));
          for (const [id,c] of Object.entries(m.config.cals)) if (c.reception) {
            (prev.data.cals[id] ||= {}).reception=c.reception;
          }
          const saved=direct.saveConfig('clinic',direct.profile('clinic'),prev.data,prev.rev);
          if (!saved.ok) return saved;
        }
        for (const [id,c] of Object.entries(config.cals)) {
          const notes=local?.cals?.[id]?.reception;
          if (notes) c.reception=notes;
        }
      }
    }
    return r;
  }
  async function blocked(m) {
    return ['create','update','remove','move'].includes(m.op) && GM_getValue(await intent(m),null);
  }
  // Only the isolated bridge holds the device secret, encrypted outbox and receipts.
  const encoder = new TextEncoder();
  const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
  // An SQNS session and a known installation suffice even after a cold start.
  function clinicalLink() {
    const actor=OMEGA_LINK.actor(), c=OMEGA_LINK.config(), s=stored();
    if (!actor || !c || !OMEGA_LINK.valid(actor,c.instance) ||
        s?.instance!==c.instance || !/^[a-f0-9]{64}$/.test(s.secret)) return null;
    return {...s,actor};
  }
  async function clinicalSession() {
    const c=OMEGA_LINK.config();
    if (!c || !navigator.locks) return null;
    const a=OMEGA_LINK.actor();
    if (!a || (!OMEGA_LINK.valid(a,c.instance) && !await OMEGA_LINK.verify())) return null;
    if (!stored()) await navigator.locks.request(ns+':init',()=>{
      if (!stored() && OMEGA_LINK.valid(a,c.instance))
        GM_setValue(ns,{instance:c.instance,secret:hex(crypto.getRandomValues(new Uint8Array(32)))});
    });
    return OMEGA_LINK.valid(a,c.instance) ? clinicalLink() : null;
  }
  const live=l=>OMEGA_LINK.valid(l.actor,l.instance) && clinicalLink()?.secret===l.secret;
  const profileName=l=>cacheKey(l)+':clinicalDAV:'+JSON.stringify(l.actor);
  const validProfile=p=>p && /^[a-f0-9]{64}$/.test(p.key) && /^[a-f0-9]{32}$/.test(p.kid) &&
    /^https:\/\/[^/?#@]+(\/[^?#]*)?$/.test(p.access?.url) && p.access.user && p.access.password;
  const profileChecks=new Map();
  async function refreshProfile(l) {
    const name=profileName(l);
    if (Date.now()<(profileChecks.get(name)||0)) return;
    profileChecks.set(name,Date.now()+60000);
    const p=await OMEGA_LINK.post('/api/server/v1/clinical-delivery',{op:'delivery'},l.instance,8000,l.actor);
    if (!live(l)) return;
    if (p.ok && validProfile(p)) {
      GM_setValue(name,{key:p.key,kid:p.kid,access:p.access});
      profileChecks.set(name,Date.now()+900000);
    } else if (p.code==='no_access') GM_deleteValue(name);
  }
  function base64(bytes) {
    let value='';
    for(let i=0;i<bytes.length;i+=24576) value+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));
    return value;
  }
  async function publish(l,payload) {
    const p=GM_getValue(profileName(l),null);
    if (!validProfile(p)) return false;
    const key=await crypto.subtle.importKey('raw',Uint8Array.from(p.key.match(/../g),v=>parseInt(v,16)),
      'AES-GCM',false,['encrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const additionalData=encoder.encode('omega-clinical-v1:'+p.kid);
    const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,encoder.encode(JSON.stringify(payload)));
    const packet=JSON.stringify({v:1,kid:p.kid,iv:base64(iv),body:base64(new Uint8Array(body))});
    const root=p.access.url.replace(/\/$/,'')+'/omega-clinical-inbox/'+crypto.randomUUID().replaceAll('-','');
    const auth='Basic '+base64(encoder.encode(p.access.user+':'+p.access.password));
    function write(method,path,data) {
      return new Promise((resolve,reject)=>{
        if (!live(l)) return reject();
        const url=root+path;
        GM_xmlhttpRequest({url,method,data,anonymous:true,redirect:'error',timeout:15000,
          headers:{Authorization:auth},onabort:reject,onerror:reject,ontimeout:reject,
          onload:r=>(!r.finalUrl || r.finalUrl===url) &&
            (method==='MKCOL' ? r.status===201 : [200,201,204].includes(r.status)) ? resolve() : reject()});
      });
    }
    await write('MKCOL','');
    await write('PUT','/packet.json',packet);
    await write('PUT','/READY',hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(packet)))));
    return true;
  }
  async function vault(link) {
    const name = cacheKey(link)+':clinical';
    const raw = await crypto.subtle.digest('SHA-256', encoder.encode(name+link.secret));
    const key = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
    const params = iv => ({name:'AES-GCM',iv:new Uint8Array(iv),additionalData:encoder.encode(name)});
    return {
      async read() {
        const saved = GM_getValue(name,null);
        if (!saved) return {pending:[],known:{}};
        const plain = await crypto.subtle.decrypt(params(saved.iv),key,new Uint8Array(saved.body));
        return JSON.parse(new TextDecoder().decode(plain));
      },
      async save(state) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const body = await crypto.subtle.encrypt(params(iv),key,encoder.encode(JSON.stringify(state)));
        GM_setValue(name,{iv:[...iv],body:[...new Uint8Array(body)]});
      }
    };
  }
  const clinicalHash = async rows => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(rows)))));
  const lock = (link,fn) => navigator.locks.request(ns+':clinical:'+link.instance,fn);
  // A rejected predecessor can never issue a receipt. Preserve its whole
  // dependent chain for reconciliation instead of retrying clinical_wait forever.
  function quarantine(state,index,result) {
    const rejected=new Set(), objects=new Set();
    const root=state.pending[index];
    state.pending=state.pending.filter(x=>{
      const p=x.payload;
      if (x!==root && !rejected.has(p.previous) && !rejected.has(p.requires?.operation) &&
          !(objects.has(x.objectKey) && !p.clinicalVersion)) return true;
      rejected.add(p.operation);
      objects.add(x.objectKey);
      const rev=x===root ? result.rev??null : state.known[x.objectKey]?.rev??null;
      (state.quarantine ||= []).push({...x,code:x===root ? result.code : 'dependency_conflict',rev});
      state.known[x.objectKey]={rev,hash:null,session:x.session,at:Date.now(),conflict:true};
      return false;
    });
  }
  let draining=false;
  async function drain() {
    if (draining) return;
    draining=true;
    try {
      const link=await clinicalSession();
      if (!link) return;
      void refreshProfile(link).catch(()=>{});
      const storage=await vault(link);
      await navigator.locks.request(ns+':delivery:'+link.instance,{ifAvailable:true},async held=>{
        if (!held) return;
        const tried=new Set();
        let offline=false, davDown=false;
        while (live(link)) {
          const item=await lock(link,async()=>{
            const state=await storage.read(), blocked=new Set();
            for (const x of state.pending) {
              const legacy=!x.payload.clinicalVersion;
              const behind=blocked.has(x.objectKey);
              const skip=tried.has(x.payload.operation) ||
                (x.author && JSON.stringify(x.author)!==JSON.stringify(link.actor)) ||
                (legacy && (blocked.has(x.objectKey) || blocked.has(x.dependency?.key))) ||
                ((offline || behind) && (legacy || x.uploaded || davDown));
              blocked.add(x.objectKey);
              if (skip) continue;
              const dep=state.known[x.dependency?.key];
              return {...x,behind,invalidDependency:legacy && x.dependency && (dep?.conflict || dep?.hash!==x.dependency.hash)};
            }
          });
          if (!item) break;
          const {payload,objectKey,hash,session}=item;
          tried.add(payload.operation);
          const result=item.invalidDependency ? {code:'clinical_conflict'} : item.behind ? {code:'clinical_wait'} : offline ? {code:'offline'} :
            await OMEGA_LINK.post('/api/server/v1/calendar',payload,link.instance,12000,link.actor)
              .catch(()=>({code:'offline'}));
          if (!live(link)) break;
          const ack=result.ok===true && result.operation===payload.operation &&
            Number.isSafeInteger(result.rev) && result.rev>=0;
          const conflict=['clinical_conflict','clinical_id_conflict','invalid'].includes(result.code);
          if (!ack && !conflict) {
            offline=offline || result.code==='offline' || result.code==='unavailable';
            if (!payload.clinicalVersion || item.uploaded || davDown ||
                ['no_access','changed_actor','upgrade'].includes(result.code)) continue;
            if (!await publish(link,payload).catch(()=>false)) { davDown=true; continue; }
          }
          await lock(link,async()=>{
            const state=await storage.read();
            const i=state.pending.findIndex(x=>x.payload.operation===payload.operation);
            if (i<0) return;
            if (!ack && !conflict) state.pending[i].uploaded=true;
            else if (conflict) quarantine(state,i,result);
            else {
              state.pending.splice(i,1);
              state.known[objectKey]={rev:result.rev,hash,dependencyId:item.dependencyId,session,at:Date.now(),
                saved:payload.saved===true || payload.kind==='saved',
                operation:payload.clinicalVersion ? payload.operation : null};
              const next=state.pending.find(x=>x.objectKey===objectKey);
              if (next && !next.payload.clinicalVersion && next.session===session) next.payload.base=result.rev;
            }
            await storage.save(state);
          });
          if (conflict) window.postMessage({sqnsgc:'clinicalConflict',patient:payload.patient},location.origin);
        }
      });
    } finally { draining=false; }
  }
  const resumeClinical = () => drain().catch(()=>{});
  async function clinical(m) {
    const link = await clinicalSession();
    if (!link || !navigator.locks) return {ok:false};
    if (m.op==='clinicalStatus') {
      void refreshProfile(link).catch(()=>{});
      return {ok:true,instance:link.instance,actor:link.actor,journals:true,plans:true,prep:true,formula:true};
    }
    if (m.actor && ['org','employee','user'].some(k=>m.actor[k]!==link.actor[k])) return {ok:false};
    if (m.instance!==link.instance || !Array.isArray(m.items) || m.items.length>50) return {ok:false};
    const storage=await vault(link);
    const result=await lock(link,async () => {
      if (!live(link)) return {ok:false};
      const state=await storage.read();
      let conflicts=0;
      const accepted = new Map();
      for (const {patient,block,object,rows,saved,deleted,requires,visit,date} of m.items) {
        const objectKey=JSON.stringify([patient,block,object]);
        const hash=await clinicalHash(rows);
        const known=state.known[objectKey];
        const previous=state.pending.findLast(x=>x.objectKey===objectKey);
        const dep=requires && accepted.get(JSON.stringify([patient,block,requires]));
        if (requires && (!dep || block!=='prep')) { conflicts++; continue; }
        const confirmed=saved===true;
        const prior=previous?.payload;
        const operation=prior ? (prior.clinicalVersion && prior.operation) : known?.operation;
        const same=(previous||known)?.hash===hash;
        if (same && (!confirmed || (prior ? prior.kind==='saved' : known.saved)) &&
            !(confirmed && block==='formula') && (block!=='prep' || operation) &&
            (!requires || (previous || known)?.dependencyId===dep)) {
          accepted.set(objectKey,operation);
          continue;
        }
        // Never attach an older card's snapshot to a newer edit.
        if (!same && ((known && known.at>=m.opened &&
            (known.conflict || known.session!==m.session || !confirmed)) ||
            (previous && (previous.session!==m.session && (previous.at||0)>=m.opened ||
              !confirmed && prior.kind==='saved' && previous.session===m.session)))) {
          conflicts++;
          continue;
        }
        const payload={clinicalVersion:1,op:'clinical',instance:link.instance,origin:location.origin,
          actor:link.actor,patient,block,object,rows,kind:confirmed?'saved':'snapshot',
          ...(deleted ? {deleted:true} : {}),
          ...(block==='formula' && confirmed ? {visit,date} : {}),
          ...(requires ? {requires:{object:requires,operation:dep}} : {}),
          base:previous ? null : known ? known.rev??null : 0,
          ...(prior?.clinicalVersion ? {previous:prior.operation} : {}),
          operation:hex(crypto.getRandomValues(new Uint8Array(16)))};
        state.pending.push({payload,objectKey,hash,author:link.actor,session:m.session,at:Date.now(),dependencyId:dep});
        accepted.set(objectKey,payload.operation);
      }
      await storage.save(state);
      return {ok:true,conflicts,pending:state.pending.length};
    });
    resumeClinical();
    return result;
  }
  const EMP_RE = /^[0-9]{1,14}$/;
  const PREF_SECTIONS = ['script_profile', 'calendar', 'assistant', 'visit_templates'];
  const SCRIPT_FEATURES = ['prim', 'ther', 'surg', 'ortho', 'plan', 'print', 'prep'];
  const MAX_VISIT_TEMPLATES_BYTES = 16384;
  const PREF_CONFLICT_MSG = 'Настройки раздела изменились на другом устройстве. Применена версия сервера, ваша локальная правка сохранена отдельно.';
  const PREF_NO_ACCESS_MSG = 'Нет доступа к этому разделу настроек. Локальная правка не отправлена.';
  const clonePref = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const prefsKey = (link, eid) => cacheKey(link) + ':prefs:' + eid;
  let lastPrefsEid = '';
  let resumingPrefs = false;
  function cleanPrefValues(section, raw) {
    if (!PREF_SECTIONS.includes(section) || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out = {};
    const takeStr = key => { if (raw[key] === null || typeof raw[key] === 'string') out[key] = raw[key]; };
    const takeBool = key => { if (raw[key] === null || typeof raw[key] === 'boolean') out[key] = raw[key]; };
    const takeIds = key => {
      if (raw[key] === null) { out[key] = null; return; }
      if (Array.isArray(raw[key]) && raw[key].length <= 64 && raw[key].every(x => typeof x === 'string' && x.length >= 1 && x.length <= 256)) {
        out[key] = [...new Set(raw[key])];
      }
    };
    if (section === 'script_profile') {
      takeStr('label'); takeStr('pos'); takeStr('color'); takeStr('dockLayout'); takeBool('receptionAuto');
      if (raw.features === null) out.features = null;
      else if (raw.features && typeof raw.features === 'object' && !Array.isArray(raw.features)) {
        const feats = {};
        for (const k of SCRIPT_FEATURES) if (typeof raw.features[k] === 'boolean') feats[k] = raw.features[k];
        if (Object.keys(feats).length) out.features = feats;
      }
    } else if (section === 'calendar') {
      takeStr('skin'); takeStr('nonWorkingOverlay'); takeStr('startupMode');
      takeIds('startupCalendarIds'); takeIds('lastCalendarIds');
    } else if (section === 'assistant') {
      takeStr('voiceEngine'); takeBool('voiceAutoSend'); takeStr('style');
      takeBool('ttsEnabled'); takeBool('ttsVoiceOnly'); takeStr('ttsVoice');
      const rate=raw.ttsSpeed;
      if(rate===null || typeof rate==='number' && rate>=0.8 && rate<=1.6 && Math.round(rate*20)/20===rate)
        out.ttsSpeed=rate;
      const speed = raw.answerDisplaySpeed;
      if (speed === null || Number.isInteger(speed) && speed >= 15 && speed <= 125 && speed % 5 === 0)
        out.answerDisplaySpeed = speed;
    } else if (section === 'visit_templates') {
      if (raw.defaults === null) out.defaults = null;
      else if (raw.defaults && typeof raw.defaults === 'object' && !Array.isArray(raw.defaults)) {
        try {
          const encoded = JSON.stringify(raw.defaults);
          if (encoded && encoded.length <= MAX_VISIT_TEMPLATES_BYTES) out.defaults = JSON.parse(encoded);
        } catch {}
      }
    }
    return Object.keys(out).length ? out : null;
  }
  function normalizePrefState(raw) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      linked: !!raw.linked,
      syncedAt: typeof raw.syncedAt === 'number' ? raw.syncedAt : 0,
      sections: raw.sections && typeof raw.sections === 'object' ? clonePref(raw.sections) : {},
      pending: raw.pending && typeof raw.pending === 'object' ? clonePref(raw.pending) : {},
      conflicts: raw.conflicts && typeof raw.conflicts === 'object' ? clonePref(raw.conflicts) : {},
    };
  }
  function sectionPayload(res) {
    return {
      rev: res.rev,
      updatedAt: res.updatedAt ?? 0,
      updatedBy: res.updatedBy ?? 'script',
      values: clonePref(res.values || {}),
      defaults: clonePref(res.defaults || {}),
      effective: clonePref(res.effective || {}),
      meta: clonePref(res.meta || {}),
    };
  }
  function pendingList(state) {
    return Object.keys(state?.pending || {}).filter(sec => Array.isArray(state.pending[sec]) && state.pending[sec].length > 0);
  }
  function applyPendingToSection(base, queue) {
    const copy = clonePref(base);
    copy.values = copy.values && typeof copy.values === 'object' ? copy.values : {};
    copy.defaults = copy.defaults && typeof copy.defaults === 'object' ? copy.defaults : {};
    copy.effective = { ...copy.defaults, ...copy.values };
    for (const op of queue) {
      if (op.op === 'reset') {
        copy.values = {};
        copy.effective = clonePref(copy.defaults);
      } else if (op.op === 'set' && op.values && typeof op.values === 'object') {
        for (const [k, v] of Object.entries(op.values)) {
          if (v === null) {
            delete copy.values[k];
            copy.effective[k] = clonePref(copy.defaults[k]);
          } else {
            copy.values[k] = clonePref(v);
            copy.effective[k] = clonePref(v);
          }
        }
      }
    }
    copy.pending = true;
    return copy;
  }
  function effectiveSnapshot(state) {
    const out = {};
    for (const [sec, data] of Object.entries(state?.sections || {})) {
      const q = state.pending?.[sec];
      out[sec] = Array.isArray(q) && q.length ? applyPendingToSection(data, q) : clonePref(data);
    }
    return out;
  }
  function enqueuePref(state, sec, op, values, serverRev) {
    state.pending ||= {};
    const q = state.pending[sec] ||= [];
    if (op === 'reset') {
      state.pending[sec] = [{ op: 'reset', section: sec, expectedRev: serverRev, operationId: crypto.randomUUID() }];
      return;
    }
    const last = q.at(-1);
    if (last && last.op === 'set') {
      const merged = { ...last.values, ...values };
      if (last.values?.features && values.features && typeof last.values.features === 'object' && typeof values.features === 'object') {
        merged.features = { ...last.values.features, ...values.features };
      }
      last.values = merged;
      last.operationId = crypto.randomUUID();
      return;
    }
    q.push({ op: 'set', section: sec, expectedRev: serverRev, operationId: crypto.randomUUID(), values: clonePref(values) });
  }
  function recordConflict(state, sec, op, message, serverRev) {
    state.conflicts ||= {};
    state.conflicts[sec] = {
      at: Date.now(),
      op: op.op,
      expectedRev: op.expectedRev,
      ...(op.op === 'set' ? { values: clonePref(op.values) } : {}),
      serverRev: serverRev ?? state.sections?.[sec]?.rev ?? 0,
      message,
    };
  }
  async function drainPrefSection(link, eid, state, sec, key) {
    let lastOk = null;
    while (Array.isArray(state.pending?.[sec]) && state.pending[sec].length > 0) {
      if (active()?.secret !== link.secret) return { stop: true, result: error('local', 'Подключение изменилось.') };
      const op = state.pending[sec][0];
      const payload = {
        op: op.op,
        employeeId: eid,
        section: sec,
        expectedRev: op.expectedRev,
        operationId: op.operationId,
        ...(op.op === 'set' ? { values: op.values } : {}),
      };
      const res = await send(link, payload, 'preferences');
      if (active()?.secret !== link.secret) return { stop: true, result: error('local', 'Подключение изменилось.') };
      if (res.ok && res.linked) {
        state.sections[sec] = sectionPayload(res);
        state.pending[sec].shift();
        if (state.pending[sec].length) state.pending[sec][0].expectedRev = res.rev;
        else delete state.pending[sec];
        GM_setValue(key, state);
        lastOk = res;
        continue;
      }
      if (res.code === 'conflict') {
        const srvRev = res.current?.rev ?? state.sections?.[sec]?.rev ?? 0;
        recordConflict(state, sec, op, PREF_CONFLICT_MSG, srvRev);
        if (res.current && typeof res.current === 'object') state.sections[sec] = clonePref(res.current);
        delete state.pending[sec];
        GM_setValue(key, state);
        return { conflict: true, result: res };
      }
      if (res.code === 'unlinked') {
        for (const pSec of Object.keys(state.pending || {})) {
          const pOp = state.pending[pSec]?.at(-1);
          if (pOp) recordConflict(state, pSec, pOp, messages.unlinked, 0);
        }
        state.pending = {};
        state.linked = false;
        state.sections = {};
        GM_setValue(key, state);
        return { unlinked: true, stop: true, result: res };
      }
      if (res.code === 'no_access') {
        recordConflict(state, sec, op, PREF_NO_ACCESS_MSG, 0);
        delete state.pending[sec];
        delete state.sections[sec];
        GM_setValue(key, state);
        return { noAccess: true, result: res };
      }
      if (res.code === 'operation_conflict' || res.code === 'invalid') {
        recordConflict(state, sec, op, messages[res.code] || 'Сервер отклонил изменение настроек.', state.sections?.[sec]?.rev ?? 0);
        state.pending[sec].shift();
        if (!state.pending[sec].length) delete state.pending[sec];
        GM_setValue(key, state);
        return { rejected: true, result: res };
      }
      if (res.code === 'upgrade') return { stop: true, upgrade: true, result: res };
      if (['offline', 'unavailable', 'response', 'server'].includes(res.code)) return { offline: true, stop: true, result: res };
      return { stop: true, result: res };
    }
    return { ok: true, lastOk };
  }
  async function userPreferences(m) {
    const link = active();
    if (!link || link.state !== 'connected') return error('local', 'Личные настройки хранятся на этом ПК.');
    const eid = typeof m?.employeeId === 'string' ? m.employeeId : '';
    if (eid!==link?.actor?.employee) return denied();
    if (!EMP_RE.test(eid)) return error('invalid', 'Не указан сотрудник SQNS.');
    if (m.op !== 'prefsPeek') lastPrefsEid = eid;
    const key = prefsKey(link, eid);
    if (m.op === 'prefsPeek') {
      const cached = normalizePrefState(GM_getValue(key, null));
      if (!cached) return error('empty', '');
      return {
        ok: true, cached: true, linked: cached.linked, syncedAt: cached.syncedAt,
        sections: effectiveSnapshot(cached), pendingSections: pendingList(cached), conflicts: clonePref(cached.conflicts),
      };
    }
    const run = async () => {
      if (active()?.secret !== link.secret) return error('local', 'Подключение изменилось.');
      let state = normalizePrefState(GM_getValue(key, null)) || { linked: false, syncedAt: 0, sections: {}, pending: {}, conflicts: {} };
      const cachedResponse = () => ({
        ok: true, linked: state.linked, source: 'cache', offline: true, syncedAt: state.syncedAt,
        sections: effectiveSnapshot(state), pendingSections: pendingList(state), conflicts: clonePref(state.conflicts),
      });
      if (m.op === 'prefsDismissConflict') {
        if (m.section && PREF_SECTIONS.includes(m.section)) delete state.conflicts[m.section];
        else state.conflicts = {};
        GM_setValue(key, state);
        return { ok: true, conflicts: clonePref(state.conflicts) };
      }
      if (m.op === 'prefsGet') {
        let hadConflict = false, stopped = null;
        for (const sec of pendingList(state)) {
          const out = await drainPrefSection(link, eid, state, sec, key);
          if (out.conflict) hadConflict = true;
          if (out.unlinked) return { ok: true, linked: false, source: 'server', sections: {}, pendingSections: [], conflicts: clonePref(state.conflicts) };
          if (out.stop) { stopped = out; break; }
        }
        if (stopped?.upgrade) return stopped.result;
        if (stopped?.offline) return cachedResponse();
        if (stopped) return stopped.result;
        const res = await send(link, { op: 'get', employeeId: eid }, 'preferences');
        if (active()?.secret !== link.secret) return error('local', 'Подключение изменилось.');
        if (res.ok) {
          state.linked = !!res.linked;
          state.sections = res.linked ? clonePref(res.sections || {}) : {};
          state.syncedAt = Date.now();
          GM_setValue(key, state);
          return {
            ok: true, linked: state.linked, source: 'server', syncedAt: state.syncedAt,
            sections: effectiveSnapshot(state), pendingSections: pendingList(state), conflicts: clonePref(state.conflicts),
            ...(hadConflict ? { conflictNotice: true } : {}),
          };
        }
        if (['offline', 'unavailable', 'response', 'server'].includes(res.code) && state.syncedAt > 0) return cachedResponse();
        return res;
      }
      if (m.op === 'prefsSet' || m.op === 'prefsReset') {
        const sec = m.section;
        if (!PREF_SECTIONS.includes(sec)) return error('invalid', messages.invalid);
        const values = m.op === 'prefsSet' ? cleanPrefValues(sec, m.values) : null;
        if (m.op === 'prefsSet' && !values) return error('invalid', messages.invalid);
        if (!state.sections?.[sec]) {
          const init = await send(link, { op: 'get', employeeId: eid }, 'preferences');
          if (active()?.secret !== link.secret) return error('local', 'Подключение изменилось.');
          if (!init.ok) return init;
          state.linked = !!init.linked;
          state.sections = init.linked ? clonePref(init.sections || {}) : {};
          state.syncedAt = Date.now();
          GM_setValue(key, state);
          if (!state.linked) return error('unlinked', messages.unlinked);
          if (!state.sections?.[sec]) return error('no_access', PREF_NO_ACCESS_MSG);
        }
        enqueuePref(state, sec, m.op === 'prefsReset' ? 'reset' : 'set', values, state.sections[sec].rev);
        GM_setValue(key, state);
        const out = await drainPrefSection(link, eid, state, sec, key);
        if (out.ok) {
          delete state.conflicts[sec];
          GM_setValue(key, state);
          return {
            ok: true, linked: true, source: 'server', section: sec, replayed: !!out.lastOk?.replayed,
            data: clonePref(state.sections[sec]), sections: effectiveSnapshot(state),
            pendingSections: pendingList(state), conflicts: clonePref(state.conflicts),
          };
        }
        if (out.offline) {
          return {
            ok: true, linked: true, pending: true, source: 'cache', offline: true, section: sec,
            sections: effectiveSnapshot(state), pendingSections: pendingList(state), conflicts: clonePref(state.conflicts),
          };
        }
        if (out.conflict) {
          return {
            ok: false, code: 'conflict', error: PREF_CONFLICT_MSG, section: sec,
            current: clonePref(out.result.current), sections: effectiveSnapshot(state),
            pendingSections: pendingList(state), conflicts: clonePref(state.conflicts),
          };
        }
        if (out.unlinked) return error('unlinked', messages.unlinked);
        if (out.noAccess) return error('no_access', PREF_NO_ACCESS_MSG);
        return out.result;
      }
      return error('bad_op', 'Неизвестная операция настроек.');
    };
    return globalThis.navigator?.locks ? navigator.locks.request(ns + ':prefs:' + link.instance + ':' + eid, run) : run();
  }
  async function resumePreferences() {
    const link = active();
    if (!link || link.state !== 'connected' || !EMP_RE.test(lastPrefsEid) || resumingPrefs) return;
    const cached = normalizePrefState(GM_getValue(prefsKey(link, lastPrefsEid), null));
    if (!pendingList(cached).length) return;
    resumingPrefs = true;
    const eid = lastPrefsEid;
    try {
      await userPreferences({ op: 'prefsGet', employeeId: eid });
      if (typeof window !== 'undefined' && typeof window.postMessage === 'function') {
        window.postMessage({ sqnsgc: 'prefsUpdated', employeeId: eid }, location.origin);
      }
    } catch {} finally { resumingPrefs = false; }
  }
  async function recommendations(m) {
    const link = active();
    if (!link || link.state !== 'connected') return error('local', 'Рекомендации работают локально на этом ПК.');
    const key = cacheKey(link) + ':rec';
    const cached = GM_getValue(key, null);
    if (m?.op === 'recPeek') {
      return cached?.data ? { ok: true, data: cached.data, cachedAt: cached.cachedAt || 0 } : error('empty', '');
    }
    const run = async () => {
      if (active()?.secret !== link.secret) return error('local', 'Подключение изменилось.');
      if (m?.op === 'recGetCatalog') {
        const res = await send(link, { op: 'getCatalog' }, 'recommendations');
        if (active()?.secret !== link.secret) return error('local', 'Подключение изменилось.');
        if (res.ok) {
          const cachedAt = Date.now();
          GM_setValue(key, { data: res, cachedAt });
          return { ok: true, data: res, cachedAt };
        }
        if (['offline', 'unavailable', 'response', 'server'].includes(res.code) && cached?.data) {
          return { ok: true, offline: true, data: cached.data, cachedAt: cached.cachedAt || 0 };
        }
        return res;
      }
      if (m?.op === 'recSetClinic') {
        const clinicOp = m.clinicOp;
        if (!['setTemplate', 'resetTemplate', 'resetAll'].includes(clinicOp)) return error('bad_op', 'Неизвестная операция рекомендаций.');
        const payload = { op: clinicOp, expectedRev: m.expectedRev };
        if (clinicOp !== 'resetAll' && typeof m.templateId === 'string') payload.templateId = m.templateId;
        if (clinicOp === 'setTemplate') {
          if ('printText' in m) payload.printText = m.printText;
          if ('printFormat' in m) payload.printFormat = m.printFormat;
          if ('hidden' in m) payload.hidden = m.hidden;
        }
        const res = await send(link, payload, 'recommendations');
        if (active()?.secret !== link.secret) return error('local', 'Подключение изменилось.');
        if (res.ok && res.catalog) {
          GM_setValue(key, { data: res.catalog, cachedAt: Date.now() });
        }
        return res;
      }
      return error('bad_op', 'Неизвестная операция рекомендаций.');
    };
    return globalThis.navigator?.locks ? navigator.locks.request(ns + ':rec:' + link.instance, run) : run();
  }
  return {clinical,resumeClinical,active,connect,handle,manual,blocked,uncertain,current,printSettings,userPreferences,resumePreferences,recommendations};
})();
