// Only the pre-send probe can select direct Google. A lost write never triggers fallback.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const script=fs.readFileSync('gcal-server.js','utf8').replace('let connected=null;','let connected={};');
async function run(mode){
  const calls=[],store=new Map(),instance="local",secret="f".repeat(64),origin='https://app2.sqns.ru';
  const ns='personal-v1:'+origin;
  store.set(ns,{instance,secret});
  store.set(ns+':settings:'+instance+':'+secret.slice(0,16),{calendars:[{id:'src',write:true}]});
  const ctx=vm.createContext({crypto,TextEncoder,location:{origin},
    GM_getValue:(k,d)=>store.get(k)??d,GM_setValue:(k,v)=>store.set(k,v),GM_deleteValue:k=>store.delete(k),
    OMEGA_LINK:{config:()=>({instance}),valid:()=>true,post:async(_,q)=>{
      calls.push(q.op);
      if(mode==='denied')return {code:'no_access'};
      return q.op==='connect' && mode!=='down'?{ok:true}:{code:'offline'};
    }}});
  const server=vm.runInContext(script+'\nSQNS_GCAL_SERVER',ctx);
  const direct={profile:()=>null,status:()=>({mode:'clinic',connected:true}),getConfig:()=>({data:null}),
    handle:async m=>{calls.push('backup');return {ok:true};}};
  const m={op:'create',cal:'src',reqId:'ac5-'+'a'.repeat(64),title:'Синтетика'};
  const r=await server.handle(m,direct);
  if(mode==='lost'){
    assert.equal(r.code,'uncertain');
    assert.ok(await server.blocked(m));
  }
  return calls;
}
(async()=>{
  assert.deepEqual(await run('down'),['connect','backup']);
  assert.deepEqual(await run('denied'),['connect']);
  assert.deepEqual(await run('lost'),['connect','create']);
  console.log('AC5 backup PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
