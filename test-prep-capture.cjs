const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const engine = fs.readFileSync('engine.js', 'utf8');
const code = engine.slice(engine.indexOf('  // Clinical reads'), engine.indexOf('  function visitsBody()'));
const mark = '[sqnsmz-prep:v1]', memory = '[sqnsmz-mem:v1]';
const item = {id:'p1', k:'endo', t:'16', st:'prog', note:'Контроль', d:'14.12.2026', by:'А. В.'};
const sys = {id:21, __id__:1, clientInfoID:7, title:'Служебный НЕ УДАЛЯТЬ',
  treatmentPlanStages:[], treatmentPlanItems:[{id:25, serviceID:12, name:'Телемедицинская консультация'}],
  comment:memory+'{"dis":{"private":"must not be sent"}}\n'+mark+JSON.stringify({v:1,sys:true,items:[item]})};
const target = {id:22, __id__:2, clientInfoID:7, title:'План', applied:1, comment:'Комментарий',
  treatmentPlanStages:[], treatmentPlanItems:[{id:26, serviceID:12, name:'Пломба'}]};
const persisted = new Map([[21,structuredClone(sys)],[22,structuredClone(target)]]);
const sent = [];
let doctor = '2', ignoreSave = false, responseWait;
const tab = {$$phase:true, getClientInfo:()=>({id:7}), treatmentPlans:[sys,target], selectedTreatmentPlan:sys,
  selectTreatmentPlan(key) { this.selectedTreatmentPlan = this.treatmentPlans.find(plan=>plan.__id__===key); }};
const form = {$$phase:true, getForm:()=>tab.selectedTreatmentPlan, save(_, callback) {
  const plan = this.getForm();
  if (!ignoreSave) persisted.set(plan.id,structuredClone(plan));
  callback();
}};
const env = {root:null,SQNSMZ_SVCVIEW:{plan:{}},window:{addEventListener(){}},crypto,AbortSignal,TextEncoder,
  setInterval:(fn,delay)=>setInterval(fn,delay).unref(),clearInterval,setTimeout,clearTimeout,localStorage:{getItem:key=>key==='currentEmployeeId'?null:'1'},
  chScope:()=>null,PATV:()=>({current:()=>({id:7})}),meEid:()=>doctor,pageKey:()=>({clT:'7'}),
  sleep:async()=>{},findWid:()=>null,performance:{getEntriesByType:()=>[]},
  document:{querySelector:()=>null},PLANV:()=>env.SQNSMZ_PLANVIEW,
  fetch:async url=>{
    const id = Number(url.match(/\/id\/(\d+)/)?.[1]);
    return {ok:persisted.has(id),json:async()=>{
      if (responseWait) await responseWait;
      return {data:structuredClone(persisted.get(id))};
    }};
  },
  bridge:async(op,m)=>{
    if (m) sent.push(...m.items);
    return {ok:true,instance:'X',plans:true,prep:true,conflicts:0};
  }};
vm.createContext(env);
for (const path of ['plan.js','prep.js']) vm.runInContext(fs.readFileSync(path,'utf8'),env);
Object.assign(env.SQNSMZ_PLANVIEW.sq,{tabScope:()=>tab,formScope:()=>form});
const api = vm.runInContext(code + '\nclinicalMessage=bridge; ({tick:clinicalTick, read:entries=>readClinicalPrep(clinicalCard,entries), more:()=>collectClinical(clinicalCard,true)})',env);
const prep = () => sent.filter(item=>item.block==='prep');
const write = env.SQNSMZ_PREP._test.write;
const wait = () => new Promise(resolve=>setImmediate(resolve));

(async()=>{
  await api.tick();
  await wait();
  assert.equal(prep()[0].object,'21');
  assert.equal(prep()[0].rows[0].recipe.items[0].id,'p1');
  assert(!JSON.stringify(sent).includes('must not be sent'));
  assert(!sent.some(item=>item.block==='plan' && item.object==='21'));

  await write(recipe=>{ recipe.items[0].st='done'; },{plan:sys});
  await wait();
  assert.equal(prep().at(-1).rows[0].recipe.items[0].st,'done');
  const before = prep().length;
  ignoreSave = true;
  await write(recipe=>{ recipe.note='Несохранённый черновик'; },{plan:sys});
  await wait();
  assert.equal(prep().length,before);
  ignoreSave = false;

  const transfer = {};
  await write(recipe=>{recipe.items=[item];},{plan:target,transfer});
  await wait();
  assert.equal(prep().length,before);
  await write(recipe=>{recipe.moved=target.id;},{plan:sys,transfer});
  await wait();
  const moved = prep().slice(before);
  assert.deepEqual(moved.map(entry=>entry.object),['22','21']);
  assert.equal(moved[1].requires,'22');
  assert.equal(moved[1].rows[0].recipe.moved,22);

  await write(recipe=>{recipe.__drop=true;},{plan:target});
  await wait();
  assert.equal(prep().at(-1).object,'22');
  assert.equal(prep().at(-1).rows.length,0);
  assert.equal(persisted.get(22).comment,'Комментарий');
  assert.equal(persisted.get(22).treatmentPlanItems.length,1);
  assert(!sent.some(item=>item.block==='plan' && item.deleted));

  const manual = await api.more();
  assert.equal(manual.plans.count,1);
  assert.equal(manual.plans.skipped,0);
  const technical = {...target.treatmentPlanItems[0],id:99,name:'Телемедицинская консультация'};
  persisted.get(22).treatmentPlanItems.push(technical);
  await api.more();
  assert.equal(sent.filter(item=>item.block==='plan').at(-1).rows[0].items.length,1);

  let resume;
  responseWait = new Promise(resolve=>{resume=resolve;});
  const reading = api.read([{id:'21'}]);
  await wait();
  doctor = '9';
  resume();
  assert.equal(await reading,null);
  console.log('prep capture OK');
})().catch(error=>{console.error(error);process.exitCode=1;});
