const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const engine = fs.readFileSync('engine.js', 'utf8');
const code = engine.slice(engine.indexOf('  // Clinical reads'), engine.indexOf('  function visitsBody()'));
const clone = structuredClone;
let patient = '7', sent = [], savedVisit, savedPlan, responseWait, doctor = '2';
const timers = [];
const visit = {id:3, clientInfoID:7, visitItems:[{id:1, name:'Услуга', treatmentPlanID:21}]};
const visitForm = clone(visit);
const ch = {caseHistory:{visits:[visit]}, selectedVisit:visit, pageEnd:true,
  saveAll(_, ok) { savedVisit = ok; }};
const raw = {id:21, clientInfoID:7, title:'Ортопедический план', applied:1, totalPrice:90, totalDiscount:10,
  comment:'Комментарий\n[sqnsmz-plan:v1]{"stages":[{"after":"2 недели","blocks":[]}]}\n[sqnsmz-prep:v1]{"items":[]}',
  treatmentPlanStages:[{id:24, name:'Примерка', sortOrder:1}],
  treatmentPlanItems:[{id:25, serviceID:12, treatmentPlanID:21, stageID:24, type:'service',
    name:'Услуга', qty:2, discount:10, price:50, sum:90, providedQty:0, teeth:['1.6']}]};
let response = clone(raw);
const form = clone(raw);
const scope = {getForm:()=>form, save(_, ok) { savedPlan = ok; }};
const tab = {getClientInfo:()=>({id:patient}), selectedTreatmentPlan:form, treatmentPlans:[form]};
const env = {root:null, window:{addEventListener(){}}, crypto, AbortSignal, TextEncoder,
  setInterval(){}, setTimeout:(callback,delay)=>timers.push({callback,delay}),
  localStorage:{getItem:()=>1}, chScope:()=>ch, PATV:()=>({current:()=>({id:patient})}),
  meEid:()=>doctor, pageKey:()=>({form:visitForm,vis:'3',clV:patient}), visitsAll:x=>x.caseHistory.visits,
  sleep:async()=>{}, findWid:()=>null, document:{querySelector:()=>null},
  fetch:async ()=>({ok:true,json:async()=>{
    if (responseWait) await responseWait;
    return {data:clone(response)};
  }}),
  SQNSMZ_SVCVIEW:{plan:{}}, SQNSMZ_PREP:{isSys: p=>p.title === 'Служебный НЕ УДАЛЯТЬ'},
  PLANV:()=>env.SQNSMZ_PLANVIEW,
  bridge:async(op,m)=>{
    if (m) sent.push(...m.items);
    return {ok:true,instance:'X',plans:true,conflicts:0};
  }};
vm.createContext(env);
vm.runInContext(fs.readFileSync('plan.js','utf8'),env);
const sq = env.SQNSMZ_PLANVIEW.sq;
Object.assign(sq, {tabScope:()=>tab, formScope:()=>scope});
const api = vm.runInContext(code + '\nclinicalMessage=bridge; ({tick:clinicalTick, more:()=>collectClinical(clinicalCard,true), read:()=>readClinicalPlan(clinicalCard,"21",false,true)})',env);
const wait = () => new Promise(resolve=>setImmediate(resolve));
const plans = () => sent.filter(item=>item.block === 'plan');
(async()=>{
  await api.tick();
  await wait();
  assert.equal(plans().length,1);
  const first = plans()[0].rows[0];
  assert.equal(first.comment,'Комментарий');
  assert.equal(first.recipe.stages[0].after,'2 недели');
  assert.equal(first.items[0].teeth[0],'16');
  assert.equal(first.items[0].sum,'90');

  form.title = 'Черновик';
  scope.save();
  timers.shift().callback();
  await wait();
  assert.equal(plans().length,1);
  response.title = form.title;
  savedPlan();
  await wait();
  assert.equal(plans().at(-1).rows[0].title,'Черновик');
  assert.equal(plans().at(-1).saved,true);

  form.title = 'Подтверждён перечитыванием';
  scope.save();
  response.title = form.title;
  timers.shift().callback();
  await wait();
  assert.equal(plans().at(-1).rows[0].title,form.title);

  response.treatmentPlanItems[0].providedQty = 2;
  ch.saveAll();
  savedVisit();
  await wait();
  assert.equal(plans().at(-1).rows[0].items[0].provided,'2');
  const manual = await api.more();
  assert.equal(manual.count,1);
  assert.equal(manual.plans.count,1);

  const count = plans().length;
  response = {...raw, clientInfoID:8};
  assert.equal(await api.read(), null);
  response = {...raw, title:'Служебный НЕ УДАЛЯТЬ'};
  assert.equal(await api.read(), null);
  response = {...raw, treatmentPlanItems:undefined};
  assert.equal(await api.read(), null);
  assert.equal(plans().length,count);

  response = {id:21,clientInfoID:7,deleted:true};
  await api.read();
  assert.equal(plans().at(-1).deleted,true);
  assert.equal(plans().at(-1).rows.length,0);

  response = raw;
  let resume;
  responseWait = new Promise(resolve=>{resume=resolve;});
  const reading = api.read();
  await wait();
  doctor = '9';
  resume();
  assert.equal(await reading,null);
  assert.equal(plans().length,count+1);
  console.log('plan capture OK');
})().catch(error=>{console.error(error);process.exitCode=1;});
