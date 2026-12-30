// ==UserScript==
// @name         SQNS Медзапись — хранилище фото
// @namespace    sqns-medzapis
// @version      1.0.6
// @description  Н5.1 · чтение фото с NAS через локальный HTTPS ОМЕГИ. Прямая запись отключена.
// @match        https://app2.sqns.ru/*
// @match        https://*.sqns.ru/*
// @noframes
// @grant        GM_xmlhttpRequest
// @connect      app.omega-stom.ru
// @require      https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/2370582f912c2ab5f16757a7e801a3a9b098a3de/sqns-link.js?v=1.0.6
// @updateURL    https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-photo-bridge.user.js
// @downloadURL  https://raw.githubusercontent.com/SolnOmega/sqns-medzapis/shared-memory-stage5-pilot/sqns-photo-bridge.user.js
// ==/UserScript==

(function () {
  'use strict';
  const V = '1.0.6';
  if(location.origin!=='https://app2.sqns.ru') return;
  async function handle(m){
    if(m.op==='hello') return {ok:true,data:{v:V,configured:true}};
    const recent=m.op==='nasRecent';
    if(!recent && m.op!=='nasRead') throw Error('Доступно только чтение с NAS');
    const pid=/^p([1-9]\d{0,13})\/(?:index\.json|(?:thumb|orig|view)\/[\w-]+\.\w+)$/.exec(m.path)?.[1];
    if((!recent && !pid) || !/^[a-f0-9]{32}$/.test(m.operation)) throw Error('Некорректный запрос фото');
    const actor=OMEGA_LINK.actor();
    let config=OMEGA_LINK.config();
    if(!config){
      for(let i=0;i<50 && !config;i++){
        await new Promise(resolve=>setTimeout(resolve,150));
        config=OMEGA_LINK.config();
      }
    }
    if(!config || !actor) throw Error('Проверьте вход в SQNS и подключение к ОМЕГЕ');
    const answer=await OMEGA_LINK.post('/api/photos/bridge',
      recent ? {op:'recent',id:m.operation} : {op:'read',path:m.path,pid,id:m.operation},config.instance,45000,actor);
    if(!answer.ok) throw Error(answer.code==='no_access'?'Проверьте вход в SQNS и рабочую сеть':'NAS недоступен. Повторите запрос.');
    if(answer.source!=='NAS' || answer.request!==m.operation) throw Error('Источник NAS не подтверждён');
    const proof={source:'NAS',request:m.operation};
    if(answer.data===null && answer.sha256===null) return {...proof,ok:true,status:404,data:null};
    const data=Uint8Array.from(atob(answer.data),x=>x.charCodeAt(0));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
    if(hash!==answer.sha256) throw Error('Контрольная сумма NAS не совпала');
    if(!OMEGA_LINK.valid(actor,config.instance)) throw Error('Врач сменился');
    const part=recent?'recent':m.path.split('/')[1];
    console.info('N5.1 NAS SHA256 OK',part==='index.json'?'index':part);
    return {...proof,ok:true,status:200,data:m.as==='text'?new TextDecoder().decode(data):data.buffer};
  }

  window.addEventListener('message', async (e) => {
    const m = e.data;
    // в песочнице Tampermonkey window — обёртка, e.source с ним не совпадает; проверяем адрес страницы
    if (e.origin !== location.origin || !m || typeof m !== 'object' || m.sqnsph !== 'q' || m.id == null) return;
    let r;
    try { r = await handle(m); } catch (err) { r = { ok: false, status: 0, error: String((err && err.message) || err) }; }
    window.postMessage(Object.assign({ sqnsph: 'a', id: m.id }, r), location.origin);
  });
  window.postMessage({sqnsph:'ready',v:V,configured:true},location.origin);
})();
