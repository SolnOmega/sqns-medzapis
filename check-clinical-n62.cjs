// Node 22+, no network. Run from personal/check_clinical_n62.py.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const instance=process.argv[2], values=new Map(), dav=[], direct=[];
let actor={user:'2',employee:'1',org:'3'}, mode='warm', fail=true;
const profile={ok:true,key:'ab'.repeat(32),kid:'c'.repeat(32),
  access:{url:'https://test.invalid/root',user:'test',password:'test'}};
global.location={origin:'https://app2.sqns.ru'};
global.window={postMessage(){}};
global.GM_getValue=(k,d)=>structuredClone(values.get(k)??d);
global.GM_setValue=(k,v)=>values.set(k,structuredClone(v));
global.GM_deleteValue=k=>values.delete(k);
global.GM_xmlhttpRequest=r=>{
  assert.match(r.url,/^https:\/\/test\.invalid\/root\/omega-clinical-inbox\/[a-f0-9]{32}(\/(packet\.json|READY))?$/);
  if (fail && r.url.endsWith('packet.json')) return r.onerror();
  dav.push([r.method,r.url,r.data]);
  r.onload({status:201});
};
Object.defineProperty(navigator,'locks',{value:{request:async(...a)=>a.at(-1)(true)}});
global.OMEGA_LINK={config:()=>({instance}),actor:()=>actor,valid:a=>a===actor,verify:async()=>actor,
  post:async(path,p)=>{
    if (p.op==='delivery') return mode==='warm'?profile:{code:'offline'};
    assert.ok([...values.keys()].some(k=>k.endsWith(':clinical')));
    direct.push(p);
    if(mode==='wrong') return {ok:true,operation:'wrong',rev:1};
    if(mode==='conflict') return {code:'clinical_id_conflict'};
    if(mode==='ok') return {ok:true,operation:p.operation,rev:p.previous?2:1};
    return {code:'offline'};
  }};
const source=fs.readFileSync(__dirname+'/gcal-server.js','utf8');
function boot(){
  return Function(source.replace('return {clinical,resumeClinical,','return {vault,clinicalLink,drain,busy:()=>draining,clinical,resumeClinical,')+
    '\nreturn SQNS_GCAL_SERVER;')();
}
(async()=>{
  let server=boot();
  await server.clinical({op:'clinicalStatus'});
  mode='offline';
  server=boot();
  const status=await server.clinical({op:'clinicalStatus'});
  assert.ok(status.ok && status.plans && status.journals && status.prep && status.formula);
  const storage=await server.vault(server.clinicalLink());
  const plan=n=>({patient:'4',object:'5',block:'plan',saved:true,rows:[{title:'synthetic',date:'',created:'',
    active:true,fixed:false,status:'',total:null,discount:null,comment:'',recipe:null,
    stages:[{id:'1',name:String(n),after:''}],items:[]}]});
  const prep={patient:'4',object:'5',block:'prep',rows:[{title:'test',system:true,active:true,recipe:{items:[]}}]};
  async function queue(...items){
    const r=await server.clinical({op:'clinicalQueue',instance,items,actor,opened:1,session:'a'});
    assert.equal(r.conflicts,0);
    while(server.busy()) await new Promise(resolve=>setImmediate(resolve));
  }
  await queue(plan(1));
  assert.equal(dav.length,1);
  assert.ok(!JSON.stringify([...values]).includes('synthetic'));
  await queue(plan(2),prep,{...prep,object:'6',requires:'5'},
    ...['visit','journal'].map(block=>({patient:'4',object:'5',block,rows:[],saved:true})),
    {patient:'4',object:'4',block:'formula',saved:true,visit:'5',date:'31.12.2026',
      rows:[{teeth:{11:{view:{root:'nat'},label:'',states:[]}},links:[]}]});
  const pending=(await storage.read()).pending.map(x=>x.payload);
  assert.equal(pending.length,7);
  assert.deepEqual(direct[0],pending[0]);
  const first=actor;
  actor={...actor,employee:'9'};
  const calls=direct.length;
  await server.drain();
  assert.equal(direct.length,calls);
  actor=first;
  fail=false; dav.length=0; mode='wrong';
  await server.drain();
  assert.equal(dav.length,21);
  assert.ok((await storage.read()).pending.every(x=>x.uploaded));
  mode='ok';
  await server.drain();
  const state=await storage.read();
  assert.equal(state.pending.length,0);
  assert.equal(dav.length,21);
  const legacy={op:'clinical',patient:'4',object:'7',block:'visit',base:0,operation:'d'.repeat(32),rows:[]};
  state.pending.push({payload:legacy,objectKey:'legacy',author:actor});
  state.rejected={old:true};
  await storage.save(state);
  await server.drain();
  assert.deepEqual(direct.at(-1),legacy);
  mode='conflict';
  await queue({...plan(3),object:'8'},{...plan(4),object:'8'});
  const end=await storage.read();
  assert.equal(end.pending.length,0);
  assert.equal(end.quarantine[1].code,'dependency_conflict');
  assert.ok(end.rejected.old && end.quarantine[0].code==='clinical_id_conflict');
  console.log(JSON.stringify({dav,pending}));
})().catch(e=>{console.error(e);process.exitCode=1;});
