const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const gm=new Map(),storage=new Map(), origin='https://app2.sqns.ru';
const address={instance:'a'.repeat(32),local:'https://local.invalid',external:'https://external.invalid'};
let click,network='ok',fallback=0,mutations=0,config,rev=1;
const calls=[];
let printValue, printRevision=0;
const printWrites=[];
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
    if (network==='gateway') return q.onload({status:503,finalUrl:q.url,responseText:'Gateway offline'});
    assert.equal(q.method,'POST');
    if (body.op==='status') assert.equal(body.credential,undefined);
    if (body.op==='status') return reply({ok:true,instance:address.instance,service:'sqns-personal',scriptCalendar:true,printSettings:true});
    if (body.op==='connect') return reply({ok:true,state:'approved',code:'0000000000',bearer:'b'.repeat(64)});
    assert.equal(body.credential,'b'.repeat(64));
    if (network==='deny') return q.onload({status:403});
    if (q.url.endsWith('/print')) {
      if (body.op==='setPrint') {
        printWrites.push(body);
        if (body.rev!==String(printRevision))
          return reply({ok:false,code:'conflict',rev:String(printRevision),data:printValue});
        printValue=body.value;
        printRevision++;
      } else if (body.op==='getPrint' && body.seed && !printValue) {
        printValue=body.seed;
        printRevision++;
      }
      return reply({ok:true,rev:String(printRevision),data:printValue});
    }
    if (body.op==='boot') {
      config ||= body.seed;
      return reply({ok:true,config,rev,data:[{id:'one',write:true}]});
    }
    if (body.op==='setConfig' && network==='conflict') return reply({ok:false,code:'conflict',data:config,rev:++rev});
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
  network='down';
  assert.equal((await bridge.handle({op:'boot'},direct)).code,'offline');
  assert.equal(fallback,0);
  network='ok';
  const first=await bridge.handle({op:'config'},direct);
  assert.equal(first.data.cals.one.color,'11');
  assert.ok(first.data.cals.one.reception.secret);
  const seed={org:{name:'Клиника', patientId:'private'},logo:'data:image/png;base64,AAAA',
    logoColor:'data:image/png;base64,BBBB',
    fixed:{fio:'Тестовый'},sign:{formula:'doctor'},texts:{actNote:'Тест'}};
  const print=await bridge.printSettings({op:'getPrint',seed});
  assert.equal(print.data.org.name,'Клиника');
  assert.equal(print.data.org.patientId,undefined);
  assert.equal(print.data.logo,seed.logo);
  assert.equal(print.data.logoColor,seed.logoColor);
  assert.equal((await bridge.printSettings({op:'peekPrint'})).rev,print.rev);
  assert.equal(print.bearer,undefined);
  gm.set('personal-v1:'+origin+':strict',true);
  network='down';
  const offlinePrint=await bridge.printSettings({op:'setPrint',rev:print.rev,value:{...seed,logo:''}});
  assert.equal(offlinePrint.pending,true);
  network='ok';
  const synced=await bridge.printSettings({op:'getPrint'});
  assert.equal(printWrites.length,1);
  assert.equal(synced.data.logo,'');
  assert.equal(synced.data.logoColor,seed.logoColor);
  network='down';
  const edit={...seed,org:{name:'Офлайн'}};
  assert.ok((await bridge.printSettings({op:'setPrint',rev:synced.rev,value:edit})).pending);
  assert.equal((await bridge.printSettings({op:'setPrint',rev:synced.rev,value:seed})).code,'conflict');
  network='ok';
  printValue={...printValue,org:{name:'На другом ПК'}};
  printRevision++;
  assert.equal((await bridge.printSettings({op:'getPrint'})).code,'conflict');
  const snapshot=await bridge.printSettings({op:'peekPrint'});
  assert.equal(snapshot.data.org.name,'На другом ПК');
  assert.ok(snapshot.notice);
  assert.ok([...gm].some(([key,value])=>key.endsWith(':print.conflict') && value.value.org.name==='Офлайн'));
  network='deny';
  assert.equal((await bridge.printSettings({op:'getPrint'})).code,'no_access');
  assert.equal((await bridge.printSettings({op:'peekPrint'})).code,'empty');
  const requests=calls.length;
  bridge.manual(true);
  assert.equal((await bridge.printSettings({op:'getPrint'})).code,'local');
  assert.equal(calls.length,requests);
  bridge.manual(false);
  network='ok';
  const b=await bridge.handle({op:'boot'},direct);
  assert.equal(config.cals.one.reception,undefined);
  assert.equal(b.config.cals.one.color,'11');
  assert.equal((await bridge.handle({op:'create',cal:'one'},direct)).code,'uncertain');
  assert.equal(mutations,1);
  network='deny';
  assert.equal((await bridge.handle({op:'list',cals:['one']},direct)).code,'no_access');
  assert.equal(fallback,0);
  network='down';
  assert.equal((await bridge.handle({op:'list',cals:['one']},direct)).code,'no_access');
  assert.equal(fallback,0);
  network='ok';
  await bridge.handle({op:'boot'},direct);
  network='gateway';
  assert.equal((await bridge.handle({op:'boot'},direct)).config.cals.one.color,'11');
  assert.equal((await bridge.handle({op:'list',cals:['one']},direct)).ok,true);
  assert.equal(fallback,1);
  assert.equal((await bridge.handle({op:'create',cal:'one'},direct)).code,'uncertain');
  assert.equal(fallback,1);
  network='down';
  b.config.cals.one.color='7';
  assert.ok((await bridge.handle({op:'setConfig',config:b.config,rev:b.rev},direct)).pending);
  network='ok';
  await bridge.handle({op:'boot'},direct);
  assert.equal(config.cals.one.color,'7');
  assert.ok(!JSON.stringify([...storage]).includes('b'.repeat(64)));
  const latest=await bridge.handle({op:'boot'},direct);
  network='down';
  latest.config.cals.one.color='3';
  assert.ok((await bridge.handle({op:'setConfig',config:latest.config,rev:latest.rev},direct)).pending);
  network='conflict';
  assert.equal((await bridge.handle({op:'boot'},direct)).code,'conflict');
  assert.equal((await bridge.handle({op:'boot'},direct)).config.cals.one.color,'7');
  assert.ok([...gm].some(([k,v])=>k.endsWith('.conflict') && v.config?.cals.one.color==='3'));
  network='down';
  const lost={op:'create',cal:'one',title:'Test',reqId:'test'};
  direct.handle=async()=>({ok:false,code:'write_unknown'});
  assert.equal((await bridge.handle(lost,direct)).code,'uncertain');
  assert.ok(await bridge.blocked(lost));
  ctx.AbortSignal=AbortSignal;
  let sent=0;
  ctx.fetch=async (url,options)=>{
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    const body=JSON.parse(options.body);
    if (body.op==='status') return {status:200,json:async()=>({ok:true,instance:address.instance,service:'sqns-personal',scriptCalendar:true,printSettings:true})};
    if (body.op==='connect') return {status:200,json:async()=>({ok:true,state:'approved',bearer:'b'.repeat(64)})};
    sent++;
    throw Error('lost');
  };
  const old=calls.length;
  assert.equal((await bridge.connect(false,()=>{})).state,'approved');
  assert.equal((await bridge.handle({op:'create',cal:'one',title:'new',reqId:'new'},direct)).code,'uncertain');
  assert.equal(sent,1);
  assert.equal(calls.length,old);
  storage.clear();
  assert.equal(bridge.active(),null);
})().catch(err=>{console.error(err);process.exitCode=1;});
