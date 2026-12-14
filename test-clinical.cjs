const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const values = new Map(), writes=[];
const link = {instance:'a'.repeat(32),secret:'b'.repeat(64),state:'approved',local:'https://local',external:'https://external'};
const origin='https://test.sqns.ru';
values.set('personal-v1:'+origin,link);
let offline=true, clinicalJournals=false, clinicalPlans=false, clinicalPrep=false, clinicalFormula=false, conflictObject=null;
const context = {location:{origin},document:{addEventListener(){}},window:{postMessage(){}},
  crypto,TextEncoder,TextDecoder,URL,AbortSignal,localStorage:{getItem:()=>JSON.stringify(link)},
  GM_getValue:(k,d)=>values.get(k)??d, GM_setValue:(k,v)=>values.set(k,v),
  navigator:{locks:{request:(name,...args)=>args.at(-1)(true)}},
  GM_xmlhttpRequest:r=>r.onerror(),
  fetch:async(url,params)=>{
    if (offline || url.startsWith(link.local)) throw Error();
    const m=JSON.parse(params.body);
    if(m.op==='clinical') writes.push(m);
    if(m.op==='clinical' && m.object===conflictObject)
      return {status:200,json:async()=>({ok:false,code:'clinical_conflict',rev:9})};
    return {status:200,json:async()=>({ok:true,service:'sqns-personal',instance:link.instance,scriptCalendar:true,clinicalVisits:true,clinicalJournals,clinicalPlans,clinicalPrep,clinicalFormula,
      state:'approved',bearer:'test',operation:m.operation,rev:writes.length})};
  }};
const server=vm.runInNewContext(fs.readFileSync('gcal-server.js','utf8')+'\nSQNS_GCAL_SERVER',context);
const msg={op:'clinicalQueue',instance:link.instance,session:'one',opened:1,items:[
  {patient:'1',block:'visit',object:'2',rows:[{name:'Private service'}]}]};
const wait=()=>new Promise(r=>setTimeout(r,60));
(async()=>{
  assert.equal((await server.clinical(msg)).pending,1);
  await wait();
  assert.equal(writes.length,0);
  assert(!JSON.stringify([...values.values()]).includes('Private service'));
  assert.equal((await server.clinical(msg)).pending,1);
  await wait();
  offline=false;
  server.resumeClinical();
  await wait();
  assert.equal(writes.length,1);
  assert.equal(writes[0].base,0);
  msg.items[0].rows=[];
  msg.items[0].saved=true;
  await server.clinical(msg);
  await wait();
  assert.equal(writes[1].base,1);
  assert.equal(writes[1].saved,true);
  msg.items=[
    {patient:'1',block:'plan',object:'2',rows:[{title:'Treatment plan'}]},
    {patient:'1',block:'journal',object:'2',rows:[{title:'Diary'}]},
    {patient:'1',block:'visit',object:'3',rows:[]}];
  await server.clinical(msg);
  await wait();
  assert.equal(writes.length,3);
  assert.equal(writes[2].block,'visit');
  clinicalJournals=true;
  server.resumeClinical();
  await wait();
  assert.equal(writes.length,4);
  assert.equal(writes[3].block,'journal');
  clinicalPlans=true;
  server.resumeClinical();
  await wait();
  assert.equal(writes.length,5);
  assert.equal(writes[4].block,'plan');
  msg.items=[{patient:'1',block:'plan',object:'2',rows:[],saved:true,deleted:true}];
  await server.clinical(msg);
  await wait();
  assert.equal(writes[5].base,5);
  assert.equal(writes[5].deleted,true);
  const move = (from, to) => [
    {patient:'1',block:'prep',object:to,rows:[{recipe:{items:[]}}]},
    {patient:'1',block:'prep',object:from,requires:to,rows:[{recipe:{items:[],moved:to}}]}
  ];
  msg.items=move('41','42');
  await server.clinical(msg);
  await wait();
  assert.equal(writes.length,6);
  clinicalPrep=true;
  server.resumeClinical();
  await wait();
  assert.deepEqual(writes.slice(6).map(item=>item.object),['42','41']);
  conflictObject='44';
  msg.items=move('43','44');
  await server.clinical(msg);
  await wait();
  assert.deepEqual(writes.slice(8).map(item=>item.object),['44']);
  const formula = {patient:'1',block:'formula',object:'1',rows:[{teeth:{},links:[]}]};
  msg.items=[formula];
  await server.clinical(msg);
  await wait();
  assert.equal(writes.length,9);
  clinicalFormula=true;
  server.resumeClinical();
  await wait();
  assert.equal(writes.at(-1).block,'formula');
  msg.items=[{...formula,saved:true,visit:'42',date:'14.12.2026'}];
  await server.clinical(msg);
  await wait();
  assert.equal(writes.at(-1).visit,'42');
  assert.equal(writes.at(-1).date,'14.12.2026');
  assert.equal(writes.at(-1).base,10);
  values.get('personal-v1:'+origin).state='revoked';
  assert.equal((await server.clinical(msg)).ok,false);
  console.log('clinical outbox OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
