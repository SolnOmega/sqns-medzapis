const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const key = 'sqnsmz.serverAddresses', instance = '1'.repeat(32);
const local = 'https://app.omega-stom.ru', origin = 'https://app2.sqns.ru';
const ns = 'personal-v1:' + origin;
const old = {local:'https://old.invalid', external:'https://outside.invalid', instance};
const stored = {...old, secret:'a'.repeat(64),state:'approved'};
const gm = new Map([[ns,stored]]);
const data = new Map([['unrelated','stay']]);
const ctx = vm.createContext({
  localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},
  location:{origin,hostname:'app2.sqns.ru',pathname:'/admin/'},
  document:{visibilityState:'hidden',addEventListener(){}},window:{addEventListener(){}},
  URL,TextEncoder,TextDecoder,crypto:require('node:crypto').webcrypto,
  GM_getValue:k=>gm.get(k), GM_setValue:(k,v)=>gm.set(k,v)
});
const run = name=>vm.runInContext(fs.readFileSync(__dirname+'/'+name+'.js','utf8'),ctx);
(async()=>{
  run('general-settings');
  assert.deepEqual(JSON.parse(data.get(key)),{version:2,local,instance:''});
  const html=ctx.SQNSMZ_GENERAL.render('server');
  assert.equal(html.match(/data-address=/g).length,1);
  assert.match(html,/Адрес сервера/);
  assert.doesNotMatch(html,/Подключить|Заявка|Внешний адрес/);
  data.set(key,JSON.stringify(old));
  run('general-settings');
  run('general-settings');
  assert.deepEqual(JSON.parse(data.get(key)),{version:2,local,instance});
  assert.equal(data.get(key+'.beforeDNS'),JSON.stringify(old));
  assert.equal(data.get('unrelated'),'stay');
  data.set('currentUserId','123');
  data.set('currentEmployeeId','456');
  data.set('currentOrgId','789');
  Object.assign(ctx,{AbortSignal,GM_deleteValue:k=>gm.delete(k),
    navigator:{locks:{request:(name,f,cb)=>cb?cb(null):f()}},
    fetch:async()=>({ok:true,json:async()=>({model:{employeeInfo:{userID:123}}})}),
    GM_xmlhttpRequest:r=>{
      assert.equal(r.anonymous,true);
      assert.equal(r.headers['X-Omega-Bridge'],'2');
      assert(!r.data.includes(stored.secret));
      assert.equal(JSON.parse(r.data).actor.employee,'456');
      r.onload({status:200,responseText:JSON.stringify({ok:true,state:'connected',instance})});
    }});
  run('sqns-link');
  run('gcal-server');
  const bridge=vm.runInContext('SQNS_GCAL_SERVER',ctx);
  assert.equal(bridge.current(),null);
  assert.equal((await bridge.connect(false,()=>{})).state,'connected');
  const link=bridge.current();
  assert.equal(link.local,local);
  assert.equal(link.secret,stored.secret);
  assert.equal(gm.get(ns),stored);
  const queue={pending:[{payload:{operation:'one'}}],known:{two:{rev:5}}};
  const vaultName=ns+':settings:'+instance+':'+stored.secret.slice(0,16)+':clinical';
  const crypto=ctx.crypto, enc=new TextEncoder();
  const raw=await crypto.subtle.digest('SHA-256',enc.encode(vaultName+stored.secret));
  const aes=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(vaultName)},aes,enc.encode(JSON.stringify(queue)));
  gm.set(vaultName,{iv:[...iv],body:[...new Uint8Array(body)]});
  const code=fs.readFileSync(__dirname+'/gcal-server.js','utf8').replace('return {clinical,resumeClinical','return {vault,clinical,resumeClinical');
  const test=vm.runInContext('(()=>{'+code+';return SQNS_GCAL_SERVER})()',ctx);
  assert.equal(JSON.stringify(await (await test.vault(link)).read()),JSON.stringify(queue));
  for (const change of [{instance:'2'.repeat(32)},{local:'https://unrelated.invalid'}]){
    data.set(key,JSON.stringify({version:2,local,instance,...change}));
    assert.equal(bridge.current(),null);
  }
  assert.equal(gm.size,2);
  data.set(key,JSON.stringify({version:2,local,instance}));
  gm.delete(ns);
  assert.equal((await bridge.connect(false,()=>{})).state,'connected');
  assert.match(gm.get(ns).secret,/^[a-f0-9]{64}$/);
  data.set('currentEmployeeId','457');
  assert.equal(bridge.current(),null);
  assert.equal((await bridge.connect(false,()=>{})).ok,false);
  console.log('N5.1 new PC, DNS, encrypted outbox, receipts and doctor switch PASS');
})().catch(err=>{console.error(err);process.exitCode=1;});
