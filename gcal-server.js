// Workstation secrets and the short-lived bearer never enter the page.
const SQNS_GCAL_SERVER = (() => {
  'use strict';
  const ns = 'personal-v1:' + location.origin;
  const stored = () => GM_getValue(ns, null);
  const same = (a,b) => a && b && a.local === b.local && a.external === b.external && a.instance === b.instance;
  function addresses() {
    try {
      const c = JSON.parse(localStorage.getItem('sqnsmz.serverAddresses'));
      if (!/^[a-f0-9]{32}$/.test(c?.instance) || !(c.local || c.external)) return;
      for (const url of [c.local,c.external]) if (url && (new URL(url).origin !== url || !url.startsWith('https://'))) return;
      return {instance:c.instance,local:c.local,external:c.external};
    } catch {}
  }
  let clicked = 0, bearer, bearerSecret, until = 0;
  document.addEventListener('click', event => {
    if (event.isTrusted && event.composedPath().some(el => el.matches?.('[data-server-connect]')))
      clicked = Date.now();
  }, true);
  const current = () => {
    const link = stored();
    return same(link,addresses()) ? link : null;
  };
  const error = (code, message) => ({ok:false,code,error:message});
  const denied = () => error('no_access','Нет доступа к календарям. Проверьте разрешение в «Устройствах».');
  const uncertain = () => error('uncertain','Результат не подтверждён. Обновите календарь и проверьте запись перед повтором.');
  const offline = () => error('offline','Нет связи с сервером.');
  const messages = {
    no_access:'Нет прав на календарь или устройство отключено.',
    not_ours:'Подтвердите изменение записи, созданной вне SQNS.',
    changed:'Запись уже изменили. Обновите расписание.',
    conflict:'Настройки изменились на другом ПК.',
    server_source:'Включите прямой OAuth на сервере.',
    print_invalid:'Проверьте размер или формат логотипа и длину текстов печати.',
    first_boot:'Сначала откройте запись на первом одобренном ПК.',
    unsupported:'Перенос доступен для одиночных записей без участников.',
    scope:'Обновите разрешение Google на сервере для изменения событий.',
    unlinked:'Этот профиль врача не привязан к аккаунту ОМЕГИ.',
    operation_conflict:'Повтор конфликтующей операции настроек.',
    invalid:'Проверьте значения настроек.',
    uncertain:uncertain().error,
  };
  // Choose transport only on a public probe. Never retry a credential or mutation.
  const browserRoutes = new Set();
  async function browserRequest(url,body,timeout) {
    try {
      const response=await fetch(url,{method:'POST',credentials:'omit',cache:'no-store',
        redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(timeout),
        headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if (response.status===401 || response.status===403 || response.redirected) return denied();
      if ([502,503,504].includes(response.status)) return offline();
      const result=await response.json().catch(()=>null);
      if (response.status===200 && result?.ok===true) return result;
      const code=result?.code || 'response';
      return {...result,ok:false,code,error:messages[code] || 'Сервер отклонил запрос календаря.'};
    } catch { return offline(); }
  }
  function request(url, body, timeout) {
    if (browserRoutes.has(url)) return browserRequest(url,body,timeout);
    return new Promise(resolve => {
      GM_xmlhttpRequest({url,method:body?'POST':'GET',anonymous:true,redirect:'error',timeout,
        headers:body?{'Content-Type':'application/json'}:{},data:body?JSON.stringify(body):undefined,
        onload(r) {
          if (r.finalUrl && r.finalUrl !== url) return resolve(denied());
          if (r.status === 401 || r.status === 403) return resolve(denied());
          if ([502,503,504].includes(r.status)) return resolve(offline());
          try {
            const result = JSON.parse(r.responseText);
            if (r.status === 200 && result?.ok === true) return resolve(result);
            const code = result?.code || 'server';
            resolve({...result,ok:false,code,error:messages[code] || 'Сервер отклонил запрос календаря.'});
          } catch { resolve(error('response','Проверьте ответ сервера.')); }
        },
        ontimeout:()=>resolve(offline()), onerror:()=>resolve(offline()), onabort:()=>resolve(offline()),
      });
    });
  }
  async function route(link, target = 'calendar', externalOnly = false, clinicalBlock = null) {
    const mode = target === true ? 'print' : target || 'calendar';
    for (const url of new Set([externalOnly ? null : link.local,link.external])) {
      if (!url) continue;
      // The extension Origin is not a SQNS page Origin. Probe without credentials.
      const endpoint=url+'/api/server/v1/calendar';
      const probe={op:'status',origin:location.origin};
      let r=await browserRequest(endpoint,probe,2500);
      if (r.code==='offline') {
        browserRoutes.delete(endpoint);
        r=await request(endpoint,probe,2200).catch(offline);
      } else if (r.ok) browserRoutes.add(endpoint);
      if (r.code === 'offline') continue;
      if (!r.ok) return r.code==='invalid' ? error('upgrade','Обновите сервер.') : r;
      if (r.instance !== link.instance || r.service !== 'sqns-personal' || !r.scriptCalendar) return denied();
      if ((clinicalBlock && !r.clinicalVisits) || (clinicalBlock === 'journal' && !r.clinicalJournals) ||
          (clinicalBlock === 'plan' && !r.clinicalPlans) || (clinicalBlock === 'prep' && !r.clinicalPrep) ||
          (clinicalBlock === 'formula' && !r.clinicalFormula)) return error('upgrade','Обновите сервер.');
      if (mode === 'calendar') return endpoint;
      if (mode === 'print') {
        if (!r.printSettings) return error('upgrade','Обновите сервер для обмена настройками печати.');
        const print = url+'/api/server/v1/print';
        if (browserRoutes.has(endpoint)) browserRoutes.add(print);
        else browserRoutes.delete(print);
        return print;
      }
      if (mode === 'recommendations') {
        if (!r.recommendations) return error('upgrade','Обновите сервер для модуля рекомендаций.');
        const recs = url+'/api/server/v1/recommendations';
        if (browserRoutes.has(endpoint)) browserRoutes.add(recs);
        else browserRoutes.delete(recs);
        return recs;
      }
      if (!r.userPreferences) return error('upgrade','Обновите сервер для личных настроек.');
      const prefs = url+'/api/server/v1/preferences';
      if (browserRoutes.has(endpoint)) browserRoutes.add(prefs);
      else browserRoutes.delete(prefs);
      return prefs;
    }
    return offline();
  }
  async function handshake(link,url,manual) {
    const res = await request(url,{op:'connect',origin:location.origin,instance:link.instance,
      credential:link.secret,request:manual},6000);
    if (!same(link,current()) || stored().secret !== link.secret) return denied();
    if (res.code==='no_access' || (res.ok && res.state!=='approved'))
      GM_setValue(cacheKey(link)+'.denied',true);
    if (res.ok) {
      bearer = res.bearer;
      bearerSecret = link.secret;
      until = Date.now()+540000;
      GM_setValue(ns,{...link,state:res.state});
    }
    return {ok:res.ok,state:res.state,code:res.code,error:res.error};
  }
  async function connect(manual, notify) {
    const a=addresses();
    if (!a) return denied();
    let link=current();
    if (manual && clicked && Date.now()-clicked < 30000) {
      clicked=0;
      if (!link || link.state==='unknown') {
        const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), x=>x.toString(16).padStart(2,'0')).join('');
        link={...a,secret,state:'pending'};
        GM_setValue(ns,link);
        bearer=null;
      }
    } else manual=false;
    if (!link) return {ok:true,state:'unlinked'};
    const url=await route(link);
    if (typeof url!=='string') return url;
    const r=await handshake(link,url,manual);
    if (manual && r.state==='approved') GM_deleteValue(cacheKey(link)+'.denied');
    if (r.ok && r.state!==link.state) notify();
    if (r.state==='approved' && GM_getValue(cacheKey(link),null)?.dirty && active())
      void handle({op:'config'},SQNS_GCAL_DIRECT).catch(()=>{});
    return r;
  }
  async function send(link, payload, target = 'calendar', externalOnly = false) {
    const mode = target === true ? 'print' : target || 'calendar';
    const url=await route(link,mode,externalOnly,payload.op==='clinical' ? payload.block : null);
    if (typeof url!=='string') {
      if (mode==='calendar' && url.code==='no_access') GM_setValue(cacheKey(link)+'.denied',true);
      return url;
    }
    if (!bearer || bearerSecret!==link.secret || Date.now()>until) {
      const authUrl = mode==='calendar' ? url : url.replace(/\/(print|preferences|recommendations)$/,'/calendar');
      const auth=await handshake(link,authUrl,false);
      if (!auth.ok || auth.state!=='approved') return auth.code==='offline'?offline():denied();
    }
    if (current()?.secret!==link.secret) return denied();
    const timeout = mode==='print' ? 6000 : mode==='preferences' ? 8000 : mode==='recommendations' ? 12000 : 44000;
    const res=await request(url,{...payload,origin:location.origin,instance:link.instance,credential:bearer},timeout);
    if (['create','update','remove','move'].includes(payload.op) && ['offline','response','server','unavailable'].includes(res.code))
      return uncertain();
    if (mode==='calendar' && (res.code==='no_access' || res.code==='server_source')) GM_setValue(cacheKey(link)+'.denied',true);
    if (mode==='calendar' && res.ok && payload.op==='boot') GM_deleteValue(cacheKey(link)+'.denied');
    return res;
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
    if (!link || link.state!=='approved') return error('local','Настройки печати хранятся на этом ПК.');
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
    return link && ['approved','unknown'].includes(link.state) && !GM_getValue(ns+':manual',false) ? link : null;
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
    if (!link || link.state!=='approved') return denied();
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
  const clinicalLink = () => {
    const link = active();
    return link?.state === 'approved' && !GM_getValue(cacheKey(link)+'.denied',false) ? link : null;
  };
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
  let draining = false;
  async function drain() {
    const link = clinicalLink();
    if (!link || draining || !navigator.locks) return;
    draining = true;
    try {
      const storage = await vault(link);
      await navigator.locks.request(ns+':delivery:'+link.instance,{ifAvailable:true},async held => {
        if (!held) return;
        const unsupported = new Set();
        while (clinicalLink()?.secret === link.secret) {
          const item = await lock(link,async () => (await storage.read()).pending.find(
            x=>!unsupported.has(x.payload.block)));
          if (!item) break;
          const {payload,objectKey,hash,session,dependency} = item;
          const ready = !dependency || await lock(link,async () => {
            const {known} = await storage.read();
            return !known[dependency.key]?.conflict && known[dependency.key]?.hash === dependency.hash;
          });
          let result = ready ? await send(link,payload) : {code:'clinical_conflict'};
          if (result.code==='offline' && link.local && link.external && link.local!==link.external &&
              clinicalLink()?.secret===link.secret) result=await send(link,payload,false,true);
          if (clinicalLink()?.secret !== link.secret) break;
          if (result.code==='upgrade') {
            unsupported.add(payload.block);
            continue;
          }
          const conflict = result.code==='clinical_conflict' || result.code==='invalid';
          if (!conflict && (!result.ok || result.operation!==payload.operation)) break;
          await lock(link,async () => {
            const state = await storage.read();
            const index=state.pending.findIndex(x=>x.payload.operation===payload.operation);
            if (index<0) return;
            state.pending.splice(index,1);
            state.known[objectKey]={rev:result.rev ?? state.known[objectKey]?.rev ?? 0,
              hash:conflict?null:hash,session,at:Date.now(),conflict,saved:payload.saved===true};
            if (conflict) {
              state.rejected ||= {};
              state.rejected[objectKey]=state.pending.filter(x=>x.objectKey===objectKey).at(-1) || item;
              state.pending=state.pending.filter(x=>x.objectKey!==objectKey);
            }
            else {
              if (state.rejected) delete state.rejected[objectKey];
              const next=state.pending.find(x=>x.objectKey===objectKey);
              if (next && next.session===session) next.payload.base=result.rev;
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
    const link = clinicalLink();
    if (!link || !navigator.locks) return {ok:false};
    if (m.op==='clinicalStatus') return {ok:true,instance:link.instance,journals:true,plans:true,prep:true,formula:true};
    if (m.instance!==link.instance || !Array.isArray(m.items) || m.items.length>50) return {ok:false};
    const storage=await vault(link);
    const result=await lock(link,async () => {
      if (clinicalLink()?.secret!==link.secret) return {ok:false};
      const state=await storage.read();
      let conflicts=0;
      const accepted = new Map();
      for (const {patient,block,object,rows,saved,deleted,requires,visit,date} of m.items) {
        const objectKey=JSON.stringify([patient,block,object]);
        const hash=await clinicalHash(rows);
        const dependencyKey=requires && JSON.stringify([patient,block,requires]);
        const dependency=dependencyKey && {key:dependencyKey,hash:accepted.get(dependencyKey)};
        const previous=state.pending.findLast(x=>x.objectKey===objectKey);
        const known=state.known[objectKey];
        const refreshVisit = block==='visit' && saved===true;
        const confirmFormula = block==='formula' && saved===true && !!visit;
        if ((previous || (!confirmFormula && known))?.hash===hash &&
            (!refreshVisit || (previous ? previous.payload.saved : known.saved))) {
          accepted.set(objectKey,hash);
          continue;
        }
        if (dependency && (block!=='prep' || !dependency.hash)) {
          conflicts++;
          continue;
        }
        // A conflict needs a new SQNS card loaded after the rejection. Never rebase an old read.
        if (known && known.at>=m.opened && known.hash!==hash && (known.conflict || known.session!==m.session || !saved)) {
          conflicts++;
          continue;
        }
        const payload={op:'clinical',patient,block,object,rows,...(deleted ? {deleted:true} : {}),
          ...(refreshVisit || confirmFormula ? {saved:true} : {}),
          ...(confirmFormula ? {visit,date} : {}),base:known?.rev||0,
          operation:hex(crypto.getRandomValues(new Uint8Array(16)))};
        state.pending.push({payload,objectKey,hash,session:m.session,...(dependency ? {dependency} : {})});
        accepted.set(objectKey,hash);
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
      takeStr('voiceEngine'); takeStr('style');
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
    if (!link || link.state !== 'approved') return error('local', 'Личные настройки хранятся на этом ПК.');
    const eid = typeof m?.employeeId === 'string' ? m.employeeId : '';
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
    if (!link || link.state !== 'approved' || !EMP_RE.test(lastPrefsEid) || resumingPrefs) return;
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
    if (!link || link.state !== 'approved') return error('local', 'Рекомендации работают локально на этом ПК.');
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
