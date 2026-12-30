// Exercise the pilot modules in the same order as Tampermonkey.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const origin = 'https://app2.sqns.ru';
const profile = { origin, device:'0123456789', key:'00'.repeat(32), patients:'*' };
const events = [], paths = [];
global.location = {origin};
global.window = global;
global.addEventListener = (name,fn) => { if (name==='message') events.push(fn); };
global.postMessage = data => queueMicrotask(() => events.forEach(fn => fn({source:window, origin, data:structuredClone(data)})));
global.GM_getValue = (k,d) => k==='omegaPhotoLink' ? profile.device+'.'+profile.key : d;
global.indexedDB = {open(){throw Error('cache access')}};
const idx = {cases:[{id:'case',teeth:[]}],photos:[789,'789','000789',null,789].map((visitId,i)=>({
  id:'f'+i,caseId:'case',visitId,section:'before',type:i===1?'xray':'photo',del:i===4,view:true,ext:'jpg'
}))};
let fail = '';
global.GM_xmlhttpRequest = r => {
  assert.equal(r.method,'POST');
  assert.equal(r.url,'https://app.omega-stom.ru/api/photos/bridge');
  const obj=JSON.parse(JSON.parse(r.data).body);
  assert.equal(obj.op,'read');
  paths.push(obj.path);
  if (fail==='offline') return r.onerror();
  const data=Buffer.from(obj.path.endsWith('json') ? JSON.stringify(idx) : 'media');
  const sha256=require('node:crypto').createHash('sha256').update(data).digest('hex');
  r.onload({status:200,responseText:JSON.stringify({ok:true,request:fail==='stale'?'old':obj.id,
    source:fail==='mirror'?'mirror':'NAS',sha256:fail==='bad'?'bad':sha256,data:data.toString('base64')})});
};
const read = p => fs.readFileSync(__dirname+'/'+p,'utf8');
vm.runInThisContext(read('sqns-photo-bridge.user.js').replace('  announce();','  globalThis.bridgeTest = handle; announce();'));
vm.runInThisContext(read('photos.js').replace('_test: { readme','_test: { getBin, upload, loadIdx, caseList, thumbUrl, viewUrl, UI, readme'));
async function main(){
  const api=SQNSMZ_PHOTOS, t=api._test;
  api.init({ctx:()=>({pid:'42'})});
  t.UI.pid='42';
  t.IDX.set('42',{d:{photos:[]},t:Date.now()});
  const data=await t.loadIdx('42');
  assert.deepEqual(data,idx);
  assert.equal(api.count('42',789),2);
  assert.equal(api.count('42','000789'),1);
  assert.equal(api.count('42'),4);
  assert.equal(t.caseList(data,'xray')[0].n,1);
  assert.equal(t.caseList(data,'photo')[0].n,3);
  const elements=[];
  global.IntersectionObserver=class {observe(){}};
  global.document={createElement:tag=>({tag,dataset:{},append(...args){elements.push(...args)}})};
  await api.historyPhotos({isConnected:true,replaceChildren(){},append(){},closest(){}},'42',789);
  assert.equal(elements.filter(e=>e.tag==='button').length,2);
  for(let i=0;i<2;i++){
    assert(await t.thumbUrl('p42/thumb/f0.jpg'));
    assert(await t.viewUrl(data.photos[0]));
    assert.equal((await t.getBin('p42/orig/f0.jpg')).byteLength,5);
  }
  assert.equal(paths.length,8);
  for(const op of ['put','move','mkcol','get','nasWrite']) await assert.rejects(bridgeTest({op}));
  await assert.rejects(t.upload({}));
  for(fail of ['offline','stale','mirror','bad']){
    await assert.rejects(t.loadIdx('42'));
    assert.equal(api.count('42',789),null);
  }
  console.log('N5.1 script PASS');
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
