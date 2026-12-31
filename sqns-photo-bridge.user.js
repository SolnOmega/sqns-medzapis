// ==UserScript==
// @name         SQNS Медзапись — хранилище фото
// @namespace    sqns-medzapis
// @version      1.0.9
// @description  Н5.2 · фото через ОМЕГУ, аварийная доставка на Keenetic.
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_setClipboard
// @connect      netcraze.link
// @connect      app.omega-stom.ru
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/2370582f912c2ab5f16757a7e801a3a9b098a3de/sqns-link.js?v=1.0.9
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-photo-bridge.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-photo-bridge.user.js
// ==/UserScript==

(function () {
  'use strict';
  const V = '1.0.9';
  if(location.origin!=='https://app2.sqns.ru') return;
  const utf8=new TextEncoder();
  const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
  const digest=async b=>hex(await crypto.subtle.digest('SHA-256',b));
  const nonce=()=>crypto.randomUUID().replaceAll('-','');
  function base64(bytes){
    let s='';
    for(let i=0;i<bytes.length;i+=24576) s+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));
    return s;
  }
  function check(actor,instance){
    if(!OMEGA_LINK.valid(actor,instance)) throw Error('Врач сменился');
  }
  const offline=r=>['offline','unavailable'].includes(r.code);
  const announceWriter=enabled=>window.postMessage({sqnsph:'photoWriter',enabled},location.origin);
  let current;
  async function delivery(actor,instance){
    check(actor,instance);
    const id=JSON.stringify([instance,actor.org,actor.user,actor.employee]);
    if(current?.id===id){ announceWriter(true); return current; }
    const r=await OMEGA_LINK.post('/api/photos/bridge',{op:'delivery'},instance,9000,actor,actor);
    check(actor,instance);
    if(r.ok){
      current={id,key:r.key,access:r.access};
      GM_setValue('photoDeliveryV2',current);
    }else if(offline(r)) current=GM_getValue('photoDeliveryV2',null);
    else {
      announceWriter(false);
      GM_deleteValue('photoDeliveryV2');
      throw Error('Запись фото недоступна для этого подключения');
    }
    if(!current || current.id!==id) throw Error('Сначала подключитесь к ОМЕГЕ в рабочей сети');
    announceWriter(true);
    return current;
  }
  function dav(profile,method,path,data){
    const c=profile.access;
    const read=method==='GET';
    const url=c.url.replace(/\/$/,'')+'/'+path;
    if(new URL(url).protocol!=='https:') throw Error('Неверный адрес хранилища');
    return new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('Keenetic не подтвердил операцию'));
      GM_xmlhttpRequest({url,method,data,anonymous:true,redirect:'error',timeout:180000,responseType:'arraybuffer',
        ...(read?{nocache:true,revalidate:true}:{}),
        headers:{...(read?{'Cache-Control':'no-cache, no-store, max-age=0',Pragma:'no-cache'}:{}),Authorization:'Basic '+base64(utf8.encode(c.user+':'+c.password))},
        onerror:fail,onabort:fail,ontimeout:fail,onload:r=>{
          if(r.finalUrl && r.finalUrl!==url) return fail();
          if([401,403].includes(r.status)) return reject(Object.assign(Error('Keenetic отказал в доступе'),{denied:true}));
          if(read && r.status===200 && !r.response?.byteLength) return fail();
          if(method==='GET' && r.status===404) return resolve(null);
          if(!(method==='GET'?[200]:method==='MKCOL'?[201]:[200,201,204]).includes(r.status)) return fail();
          resolve(r.response);
        }});
    });
  }
  async function mirrorRead(profile,path,actor,instance){
    const index=path.endsWith('/index.json');
    for(let i=0;i<2;i++){
      check(actor,instance);
      try{
        const buf=await dav(profile,'GET','sqns-photo/'+path);
        check(actor,instance);
        if(buf===null && index && i) return null;
        if(!buf?.byteLength) throw Error('Нет файла в зеркале');
        if(index){
          const j=JSON.parse(new TextDecoder().decode(buf));
          if(!Array.isArray(j.photos) || !Array.isArray(j.cases)) throw Error('Ошибка индекса');
        }else if(!path.includes('/orig/')){
          const bytes=new Uint8Array(buf);
          if(bytes[0]!==255 || bytes[1]!==216) throw Error('Ошибка миниатюры');
        }
        return buf;
      }catch(err){
        if(i || err.denied) throw err;
        await new Promise(resolve=>setTimeout(resolve,300));
      }
    }
  }

  // Explicit read-only comparison. Never send credential material, names or IDs to the console.
  async function compareVisit(m,actor,instance){
    const profile=await delivery(actor,instance);
    async function compare(path){
      const id=nonce();
      const r=await OMEGA_LINK.post('/api/photos/bridge',{op:'read',pid:m.pid,path,id},instance,45000,actor,actor);
      if(!r.ok || r.source!=='NAS' || r.request!==id || !r.sha256) throw Error('NAS');
      const buf=await mirrorRead(profile,path,actor,instance);
      if(!buf || await digest(buf)!==r.sha256) throw Error('SHA256');
      return buf;
    }
    const root='p'+m.pid+'/';
    const index=JSON.parse(new TextDecoder().decode(await compare(root+'index.json')));
    const rows=index.photos.filter(p=>!p.del && String(p.visitId)===m.visit);
    if(!rows.length) throw Error('visit');
    let files=0;
    for(const p of rows){
      if(!/^[a-zA-Z0-9_-]{1,100}$/.test(p.id) || !/^[a-zA-Z0-9]{1,8}$/.test(p.ext)) throw Error('path');
      for(const part of p.view?['thumb','view','orig']:['orig']){
        await compare(root+part+'/'+p.id+'.'+(part==='orig'?p.ext:'jpg'));
        files++;
      }
    }
    check(actor,instance);
    const report=['N5.2 MIRROR SHA256 PASS · visit photos',rows.length,'files',files,
      'cases',new Set(rows.map(p=>p.caseId)).size,'xray',rows.filter(p=>p.type==='xray').length].join(' ');
    return {ok:true,report};
  }
  async function packet(m,profile,actor,instance){
    const files={};
    for(const [name,buf] of Object.entries(m.files)){
      if(!['orig','thumb','view'].includes(name)) throw Error('Неверный вариант файла');
      files[name]={data:base64(new Uint8Array(buf)),sha256:await digest(buf)};
    }
    const body=JSON.stringify({v:2,op:'write',id:m.operation,origin:location.origin,instance,actor,
      pid:m.pid,patient:m.patient,changes:m.changes,files});
    const key=await crypto.subtle.importKey('raw',Uint8Array.from(profile.key.match(/../g),x=>parseInt(x,16)),
      {name:'HMAC',hash:'SHA-256'},false,['sign']);
    const mac=hex(await crypto.subtle.sign('HMAC',key,utf8.encode(body)));
    const raw=JSON.stringify({body,mac});
    if(utf8.encode(raw).length>128*1024*1024) throw Error('Фотопакет больше 128 МиБ');
    return raw;
  }
  async function write(m,actor,instance){
    const profile=await delivery(actor,instance);
    const raw=await packet(m,profile,actor,instance);
    check(actor,instance);
    const r=await OMEGA_LINK.post('/api/photos/bridge',{op:'write',id:m.operation,packet:raw},instance,110000,actor,actor);
    check(actor,instance);
    if(r.ok && r.request===m.operation && ['queued','saved'].includes(r.state)) return {ok:true,state:r.state,request:r.request};
    if(r.code==='no_access'){ current=null; GM_deleteValue('photoDeliveryV2'); announceWriter(false); }
    if(!offline(r)) throw Error('Запись отклонена. Обновите альбом и проверьте доступ');
    const dir='omega-inbox/'+nonce()+'/';
    const bytes=utf8.encode(raw), marker=await digest(bytes);
    await dav(profile,'MKCOL',dir);
    await dav(profile,'PUT',dir+'packet.json',bytes.buffer);
    if(await digest(await dav(profile,'GET',dir+'packet.json'))!==marker) throw Error('Ошибка сверки пакета');
    check(actor,instance);
    await dav(profile,'PUT',dir+'READY',utf8.encode(marker).buffer);
    check(actor,instance);
    return {ok:true,state:'queued',request:m.operation};
  }
  async function handle(m){
    if(m.op==='hello'){
      const cfg=OMEGA_LINK.config();
      if(cfg) OMEGA_LINK.verify().then(a=>a && delivery(a,cfg.instance)).catch(()=>{});
      return {ok:true,data:{v:V,configured:true}};
    }
    const recent=m.op==='nasRecent';
    const comparing=m.op==='compareVisit' && typeof m.pid==='string' && typeof m.visit==='string' && /^[1-9]\d{0,13}$/.test(m.pid) && /^\d+$/.test(m.visit);
    const writing=m.op==='nasWrite';
    if(!comparing && !recent && !writing && m.op!=='nasRead') throw Error('Недоступная операция');
    const pid=/^p([1-9]\d{0,13})\/(?:index\.json|(?:thumb|orig|view)\/[\w-]+\.\w+)$/.exec(m.path)?.[1];
    if((!comparing && !recent && (writing ? !/^[1-9]\d{0,13}$/.test(m.pid) : !pid)) || !/^[a-f0-9]{32}$/.test(m.operation)) throw Error('Некорректный запрос фото');
    const actor=OMEGA_LINK.actor();
    let config=OMEGA_LINK.config();
    if(!config){
      for(let i=0;i<50 && !config;i++){
        await new Promise(resolve=>setTimeout(resolve,150));
        config=OMEGA_LINK.config();
      }
    }
    if(!config || !actor) throw Error('Проверьте вход в SQNS и подключение к ОМЕГЕ');
    if(!await OMEGA_LINK.verify()) throw Error('Проверьте вход в SQNS');
    check(actor,config.instance);
    if(comparing) return compareVisit(m,actor,config.instance);
    if(writing) return write(m,actor,config.instance);
    const answer=await OMEGA_LINK.post('/api/photos/bridge',
      recent ? {op:'recent',id:m.operation} : {op:'read',path:m.path,pid,id:m.operation},config.instance,45000,actor,actor);
    if(!recent && offline(answer)){
      const profile=await delivery(actor,config.instance);
      const data=await mirrorRead(profile,m.path,actor,config.instance);
      console.info('N5.2 Keenetic GET',m.path.endsWith('/index.json')?'index':m.path.split('/')[1],data===null?404:200);
      check(actor,config.instance);
      return {ok:true,source:'Keenetic',request:m.operation,status:data===null?404:200,
        data:data!==null && m.as==='text'?new TextDecoder().decode(data):data};
    }
    if(answer.ok && !recent && m.path.endsWith('/index.json')) await delivery(actor,config.instance).catch(()=>{});
    if(!answer.ok) throw Error(answer.code==='no_access'?'Проверьте вход в SQNS и рабочую сеть':'NAS недоступен. Повторите запрос.');
    if(answer.source!=='NAS' || answer.request!==m.operation) throw Error('Источник NAS не подтверждён');
    const proof={source:'NAS',request:m.operation};
    if(answer.data===null && answer.sha256===null) return {...proof,ok:true,status:404,data:null};
    const data=Uint8Array.from(atob(answer.data),x=>x.charCodeAt(0));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
    if(hash!==answer.sha256) throw Error('Контрольная сумма NAS не совпала');
    if(!OMEGA_LINK.valid(actor,config.instance)) throw Error('Врач сменился');
    const part=recent?'recent':m.path.split('/')[1];
    console.info('N5.2 NAS SHA256 OK',part==='index.json'?'index':part);
    return {...proof,ok:true,status:200,data:m.as==='text'?new TextDecoder().decode(data):data.buffer};
  }

  window.addEventListener('message', async (e) => {
    const m = e.data;
    // в песочнице Tampermonkey window — обёртка, e.source с ним не совпадает; проверяем адрес страницы
    if (e.origin !== location.origin || !m || typeof m !== 'object' || m.sqnsph !== 'q' || m.id == null) return;
    let r;
    try { r = await handle(m); }
    catch (err) {
      r = { ok:false, status:0, error:String(err?.message || err) };
    }
    if(m.op==='compareVisit'){
      const reason=['NAS','SHA256','path','visit'].includes(r.error)?r.error:'read';
      const text=r.ok?r.report:'N5.2 MIRROR STOP '+reason;
      try { GM_setClipboard(text,'text'); } catch { r.clipboardFailed=true; }
      console.info(text);
    }
    window.postMessage(Object.assign({ sqnsph: 'a', id: m.id }, r), location.origin);
  });
  window.postMessage({sqnsph:'ready',v:V,configured:true},location.origin);
})();
