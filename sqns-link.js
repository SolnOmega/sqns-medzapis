// Both isolated bridges use the same local-only protocol. No SQNS cookie leaves SQNS.
const OMEGA_LINK = (() => {
  'use strict';
  const base='https://app.omega-stom.ru', key='sqnsmz.serverAddresses';
  let bound='', closed=false, checking=null;
  function actor() {
    if (closed || location.origin!=='https://app2.sqns.ru' || !/^\/admin(?:\/|$)/.test(location.pathname)) return null;
    const user=localStorage.getItem('currentUserId'), employee=localStorage.getItem('currentEmployeeId'),
          org=localStorage.getItem('currentOrgId');
    if (![user,employee,org].every(v=>/^[1-9]\d{0,17}$/.test(v))) return null;
    return {user,employee,org};
  }
  function same(a) {
    const b=actor();
    return !!a && !!b && a.user===b.user && a.employee===b.employee && a.org===b.org;
  }
  function invalidate(){ closed=true; }
  window.addEventListener('storage',e=>{
    if (bound && (!e.key || ['currentUserId','currentEmployeeId','currentOrgId','sqnsmz.doctorTick'].includes(e.key))
        && e.newValue!==e.oldValue) invalidate();
  });
  window.addEventListener('pagehide',invalidate);
  window.addEventListener('pageshow',e=>{ if(e.persisted) location.reload(); });
  function config(){
    try {
      const c=JSON.parse(localStorage.getItem(key));
      if(c?.version===2 && c.local===base && /^[a-f0-9]{32}$/.test(c.instance)) return c;
    } catch {}
  }
  function valid(a,instance){ return same(a) && config()?.instance===instance && bound===JSON.stringify(a); }
  async function verify(){
    const a=actor();
    if (!a || (bound && bound!==JSON.stringify(a))) return null;
    if (!checking) checking=(async()=>{
      const r=await fetch(location.origin+'/admin/employee/getJson/id/'+a.employee,{
        credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000),
        headers:{'X-Requested-With':'XMLHttpRequest',Accept:'application/json'}});
      if(!r.ok || r.redirected) return null;
      const j=await r.json(), m=j?.model || j;
      if(!same(a) || String(m?.employeeInfo?.userID)!==a.user) return null;
      bound=JSON.stringify(a);
      return a;
    })().catch(()=>null).finally(()=>{checking=null;});
    return checking;
  }
  function status(){
    const url=base+'/api/server/v1/status';
    return new Promise(resolve=>{
      const fail=()=>resolve(null);
      GM_xmlhttpRequest({url,method:'GET',anonymous:true,redirect:'error',timeout:6000,
        onload(r){
          try{
            const j=JSON.parse(r.responseText);
            if(r.status===200 && (!r.finalUrl || r.finalUrl===url) && j.ok && j.service==='sqns-personal' &&
              j.version===1 && /^[a-f0-9]{32}$/.test(j.instance))
              return resolve({instance:j.instance,lanBridge:j.lanBridge});
          } catch {}
          fail();
        },onabort:fail,onerror:fail,ontimeout:fail});
    });
  }
  async function post(path,payload,instance,timeout,expected,verified=null){
    const a=verified || await verify();
    if(!a || !valid(a,instance) || (expected && !same(expected)) ||
        (payload.employeeId!==undefined && payload.employeeId!==a.employee)) return {code:'no_access'};
    const url=base+path;
    const response=await new Promise(resolve=>{
      const fail=()=>resolve({code:'offline'});
      GM_xmlhttpRequest({url,method:'POST',anonymous:true,redirect:'error',timeout,
        headers:{'Content-Type':'application/json','X-Omega-Bridge':'2'},
        data:JSON.stringify({...payload,actor:a,origin:location.origin,instance}),
        onload(r){
          if((r.finalUrl && r.finalUrl!==url) || [401,403].includes(r.status)) return resolve({code:'no_access'});
          if(!r.status || r.status>=500) return fail();
          try {
            const j=JSON.parse(r.responseText);
            if(path==='/api/server/v1/tasks' && [400,409].includes(r.status))return resolve({ok:false,code:r.status===409?'conflict':'invalid',current:j?.current});
            // U8.1 returns the resource itself, including on list/get.
            if(r.status===200 && (path==='/api/server/v1/tasks'||path==='/api/server/v1/notifications') &&
               j && typeof j==='object' && !Array.isArray(j) && !j.error && j.ok!==false)
              return resolve({...j,ok:true});
            resolve(r.status===200 && j?.ok===true ? j : { ...j,ok:false,code:j?.code || 'response' });
          } catch {resolve({code:'response'});}
        },onabort:fail,onerror:fail,ontimeout:fail});
    });
    if(!valid(a,instance)) return {ok:false,code:'changed_actor'};
    return {...response,ok:response.ok===true};
  }
  return {config,valid,verify,post,actor,base,status};
})();
