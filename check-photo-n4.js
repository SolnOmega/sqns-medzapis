// Node 20+. No network. Exercise the real SQNS upload, bridge and visit selector.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const origin = 'https://app2.sqns.ru';
const actor={employee:'1',user:'2',org:'3'};
const key=require('node:crypto').createHmac('sha256',Buffer.alloc(32))
  .update('photo-v2:'+JSON.stringify(['test','3','2','1'])).digest('hex');
const profile={ok:true,key,access:{url:'https://example.invalid/vol',user:'fake',password:'fake'}};
global.OMEGA_LINK={actor:()=>actor,config:()=>({instance:'test'}),valid:()=>true,verify:async()=>actor,
  post:async(path,payload)=>{
    if(payload.op==='delivery') return profile;
    raw=payload.packet;
    return status===200?{ok:true,state:'saved',request:payload.id}:{code:status===0?'offline':'no_access'};
  }};
global.GM_setValue=global.GM_deleteValue=()=>{};
const copied=[];
global.GM_setClipboard=(text,type)=>{assert.equal(type,'text'); copied.push(text);};
let status = 200, offline = false, raw, header, stored;
const ops = [], listeners = [];
global.location = { origin };
global.window = global;
global.addEventListener = (name,f) => { if (name === 'message') listeners.push(f); };
global.postMessage = data => queueMicrotask(() => listeners.forEach(f => f({source:window, origin, data:structuredClone(data)})));
global.GM_xmlhttpRequest = r => {
  assert(r.url.includes('/omega-inbox/'));
  if (offline) return r.onerror({});
  ops.push(r.method + ' ' + r.url.split('/').pop());
  if (r.method === 'GET') return r.onload({status:200,response:stored});
  if (r.url.endsWith('packet.json')) stored = r.data;
  r.onload({status:201});
};
const source = fs.readFileSync(__dirname+'/photos.js','utf8');
assert(source.includes('const NAS = true;'));
const bridge = fs.readFileSync(__dirname+'/sqns-photo-bridge.user.js','utf8');
vm.runInThisContext(bridge.replace('const READ_ONLY = true;', 'const READ_ONLY = false;').replace('  async function handle','  globalThis.handleN4 = handle; async function handle'));
vm.runInThisContext(source.replace('const READ_ONLY = true;', 'const READ_ONLY = false;')
  .replace('_test: { readme', '_test: { upload, readme'));
async function main() {
  const api = SQNSMZ_PHOTOS;
  api.init({ctx:()=>({pid:'42'}), saveVisit:async ()=>'000789'});
  await new Promise(resolve=>setImmediate(resolve));
  const data = {cases:[{id:'case',teeth:[]}],photos:[
    {id:'a',caseId:'case',visitId:789},{id:'b',caseId:'case',visitId:'789'},
    {id:'c',caseId:'case',visitId:'789',del:1},{id:'d',caseId:'case',visitId:null}]};
  api._test.IDX.set('42',{d:data,t:Date.now()});
  assert.equal(api.count('42','789'),2);
  assert.equal(api.count('42','000789'),0);
  const it = {pid:'42', name:'n4.cr3', file:new File(['example'],'n4.cr3'),meta:{caseId:'case',section:'before',visitNew:true,doc:'test',date:'2026-12-30'}};
  await api._test.upload(it);
  assert.equal(it.msg,'Сохранено');
  assert.equal(api.count('42','000789'),1);
  assert.equal(api.count('42','789'),2);
  assert.equal(JSON.parse(JSON.parse(raw).body).changes.at(-1).after.visitId,'000789');
  assert.match(JSON.parse(raw).mac,/^[0-9a-f]{64}$/);
  const first = raw;
  const body=JSON.parse(JSON.parse(first).body);
  const req = {op:'nasWrite', operation:body.id,pid:'42',changes:body.changes,patient:body.patient,files:{orig:await new Blob(['example']).arrayBuffer()}};
  status = 403;
  await assert.rejects(handleN4(req));
  assert.equal(ops.length,0);
  status = 0;
  assert.equal((await handleN4(req)).state,'queued');
  assert.deepEqual(ops,['MKCOL ','PUT packet.json','GET packet.json','PUT READY']);
  assert.equal(new TextDecoder().decode(stored),first);
  offline = true;
  await assert.rejects(handleN4(req));
  await assert.rejects(handleN4({op:'put',path:'p42/index.json'}));
  if (process.argv.includes('--packet')) process.stdout.write(first);
  else {
    const rows=['a','b','c'].map((id,i)=>({id,caseId:'case',visitId:i?'789':789,view:true,ext:'jpg'}));
    const index=new TextEncoder().encode(JSON.stringify({cases:[{id:'case'}],photos:rows})).buffer;
    const jpeg=new Uint8Array([255,216,255,217]).buffer;
    const file=path=>path.endsWith('index.json')?index:jpeg;
    let failed=false,reads=0;
    global.GM_xmlhttpRequest=r=>{
      assert(r.nocache && r.revalidate && r.headers['Cache-Control'].includes('no-store'));
      assert(r.url.includes('/sqns-photo/') && r.method==='GET');
      if(!failed && r.url.includes('/thumb/')){ failed=true; return r.onerror(); }
      reads++;
      r.onload({status:200,response:file(r.url)});
    };
    const m={op:'nasRead',operation:'d'.repeat(32),path:'p42/index.json',as:'text'};
    const fallback=await handleN4(m);
    assert.equal(fallback.source,'Keenetic');
    assert.equal(JSON.parse(fallback.data).photos.length,3);
    global.OMEGA_LINK.post=async(_,q)=>({ok:true,request:q.id,source:'NAS',
      sha256:require('node:crypto').createHash('sha256').update(new Uint8Array(file(q.path))).digest('hex')});
    assert.equal(copied.length,0);
    const compare=()=>listeners[0]({origin,source:window,data:{...m,sqnsph:'q',id:'mirror-check',op:'compareVisit',pid:'42',visit:'789'}});
    await compare();
    assert.deepEqual(copied,['N5.2 MIRROR SHA256 PASS · visit photos 3 files 9 cases 1 xray 0']);
    assert(failed && reads===11);
    global.OMEGA_LINK.post=async()=>({ok:true,source:'NAS',request:m.operation,sha256:'bad'});
    await compare();
    assert.equal(copied[1],'N5.2 MIRROR STOP NAS');
    global.OMEGA_LINK.post=async()=>{throw Error('private data');};
    await compare();
    assert.equal(copied[2],'N5.2 MIRROR STOP read');
    console.log('N4 script PASS');
  }
}
main().catch(e=>{console.error(e);process.exit(1);});
