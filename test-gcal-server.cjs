const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const gm=new Map(),storage=new Map(), origin='https://app2.sqns.ru';
const address={instance:'a'.repeat(32),local:'https://local.invalid',external:'https://external.invalid'};
let click,network='ok',fallback=0,mutations=0,config,rev=1;
const calls=[];
const ctx=vm.createContext({
  location:{origin},URL,TextEncoder,GM_deleteValue:k=>gm.delete(k),crypto:require('node:crypto').webcrypto,
  document:{addEventListener(_,fn){click=fn;}},
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  GM_getValue:(k,d)=>structuredClone(gm.get(k)??d),GM_setValue:(k,v)=>gm.set(k,structuredClone(v)),
  GM_xmlhttpRequest(q){
    const body=JSON.parse(q.data||'{}');
    calls.push(q.url);
    const reply=obj=>q.onload({status:200,finalUrl:q.url,responseText:JSON.stringify(obj)});
    if (network==='down'||q.url.startsWith(address.local)) return q.onerror();
    if (!q.data) return reply({ok:true,instance:address.instance,service:'sqns-personal',scriptCalendar:true});
    if (body.op==='connect') return reply({ok:true,state:'approved',code:'0000000000',bearer:'b'.repeat(64)});
    assert.equal(body.credential,'b'.repeat(64));
    if (network==='deny') return q.onload({status:403});
    if (body.op==='boot') {
      config ||= body.seed;
      return reply({ok:true,config,rev,data:[{id:'one',write:true}]});
    }
    if (body.op==='setConfig') { config=body.config; rev++; return reply({ok:true,data:config,rev}); }
    if (body.op==='create') { mutations++; return q.ontimeout(); }
    return reply({ok:true,data:config,rev});
  },
});
const bridge=vm.runInContext(fs.readFileSync(__dirname+'/gcal-server.js','utf8')+';SQNS_GCAL_SERVER',ctx);
const direct={getConfig:()=>({data:{v:1,cals:{one:{color:'11',reception:{secret:true}}}}}),profile:()=>({}),
  status:()=>({mode:'clinic',connected:true}),handle:async()=>{fallback++;return {ok:true};}};
(async()=>{
  assert.equal(bridge.active(),null);
  storage.set('sqnsmz.serverAddresses',JSON.stringify(address));
  await bridge.connect(true,()=>{});
  assert.equal(calls.length,0);
  click({isTrusted:true,composedPath:()=>[{matches:()=>true}]});
  const r=await bridge.connect(true,()=>{});
  assert.equal(r.bearer,undefined);
  assert.ok(calls[0].startsWith(address.local)&&calls[1].startsWith(address.external));
  const b=await bridge.handle({op:'boot'},direct);
  assert.equal(config.cals.one.reception,undefined);
  assert.equal(b.config.cals.one.color,'11');
  assert.equal((await bridge.handle({op:'create',cal:'one'},direct)).code,'uncertain');
  assert.equal(mutations,1);
  network='deny';
  assert.equal((await bridge.handle({op:'list',cals:['one']},direct)).code,'no_access');
  assert.equal(fallback,0);
  network='down';
  bridge.manual(false,true);
  assert.equal((await bridge.handle({op:'list',cals:['one']},direct)).code,'offline');
  assert.equal(fallback,0);
  bridge.manual(false);
  assert.equal((await bridge.handle({op:'create',cal:'one'},direct)).code,'uncertain');
  assert.equal(fallback,0);
  await bridge.handle({op:'list',cals:['one']},direct);
  assert.equal(fallback,1);
  b.config.cals.one.color='7';
  assert.ok((await bridge.handle({op:'setConfig',config:b.config,rev:b.rev},direct)).pending);
  network='ok';
  await bridge.handle({op:'boot'},direct);
  assert.equal(config.cals.one.color,'7');
  assert.ok(!JSON.stringify([...storage]).includes('b'.repeat(64)));
  storage.clear();
  assert.equal(bridge.active(),null);
})().catch(err=>{console.error(err);process.exitCode=1;});
