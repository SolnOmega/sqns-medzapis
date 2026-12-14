const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const script=fs.readFileSync('engine.js','utf8');
const code=script.slice(script.indexOf('  // The background scan'),script.indexOf('  function visitsBody()'));
const drawing={SQNSMZ_SVCVIEW:{fx:{toothOf:(formula,tooth)=>formula.permanentTeeth[tooth]}}};
vm.createContext(drawing);
for (const path of ['teeth-draw.js','formula.js']) vm.runInContext(fs.readFileSync(path,'utf8'),drawing);
const {clinicalSnapshot}=drawing.SQNSMZ_FORMULA;
const active=()=>({isActive:true});
const example=clinicalSnapshot({
  stateNames:{endodontically_treated:'Запломбирован'},
  permanentTeeth:{
    16:{locations:{canalPalatine:{states:{endodontically_treated:active(),pulpitis:{isActive:false}}}}},
    15:{locations:{crown:{states:{artificial_crown:active()}}}},
    14:{locations:{crown:{states:{bridge_intermediate:active()}}}}
  }
});
assert.equal(example.teeth['16'].view.endo.join(','),'P');
assert.equal(example.teeth['16'].states.length,1);
assert.equal(example.teeth['16'].states[0][1],'Запломбирован · нёбный канал');
assert.equal(example.links.join(','),'15-14');
assert.equal(clinicalSnapshot({permanentTeeth:{}}),null);
let patient='7', sent=[], saved, changed=false, formula=false, liveFormula;
const visit={id:3,clientInfoID:7,visitItems:[{id:1,name:'A test',teeth:['1.1']},{id:2,name:'A test',teeth:['12']}]};
const form=structuredClone(visit);
let currentForm=form, currentVisit='3', editors=[];
const ch={caseHistory:{visits:[visit]},selectedVisit:visit,pageEnd:false,
  clickLoadMore(){this.caseHistory.visits.push({...visit,id:4});this.pageEnd=true;if(changed)patient='8';},
  saveAll(_,ok){saved=ok;}};
const env={root:null,window:{addEventListener(){}},crypto,setInterval(){},localStorage:{getItem:()=>1},chScope:()=>ch,
  PRIMV:()=>({clinicalSnapshot:json=>json && structuredClone(json)}),
  SVCV:()=>({fx:{fComp:()=>({form:currentForm}),fJson:()=>liveFormula}}),
  vDate:v=>v.date ? new Date(v.date) : null,hDate:()=>({s:'14.12.2026',t:0}),
  PATV:()=>({current:()=>({id:patient})}),meEid:()=>2,pageKey:()=>({form:currentForm,vis:currentVisit,clV:'7'}),
  TextEncoder,journalHtml:value=>value,hLabel:()=> 'Лечение',allJournals:()=>editors,
  describeJournal:(_,j)=>({date:'01.01.2026',time:'09:00',title:'Дневник',sub:'',kind:'ther',mkb:[],items:j.journalItems}),
  visitsAll:x=>x.caseHistory.visits,apply:(_,fn)=>fn(),sleep:async()=>{},
  bridge:async(op,m)=>{if(m)sent.push(...m.items);return {ok:true,instance:'X',conflicts:0,journals:true,formula};}};
const api=vm.runInNewContext(code+'\nclinicalMessage=bridge; ({bind:bindClinicalButton,tick:clinicalTick,more:()=>collectClinical(clinicalCard,true)})',env);
(async()=>{
  await api.tick();
  assert.equal(sent.length,1);
  assert.equal(sent[0].rows.length,2);
  assert.equal(sent[0].rows[0].teeth[0],'11');
  form.visitItems[0].teeth=['23'];
  ch.saveAll();
  await api.tick();
  assert.equal(sent.length,1);
  saved();
  assert.equal(sent[1].rows[0].teeth[0],'23');
  const buttons=[];
  env.document={createElement:()=>({dataset:{},setAttribute(){}})};
  env.root={querySelectorAll:()=>buttons,querySelector:()=>null};
  env.isOpen=false;
  env.toast=()=>{};
  for(const header of [true,false]) api.bind({before:b=>buttons.push(b)},header);
  assert.deepEqual(buttons.map(b=>b.className),['x','link']);
  const loading=buttons[0].onclick();
  assert(buttons.every(b=>b.disabled && !b.hidden));
  await buttons[1].onclick();
  await loading;
  assert(buttons.every(b=>!b.disabled));
  assert.equal(sent[2].object,'4');
  env.document.createElement=()=>({append(html){this.innerHTML=html;}});
  const section={handle:'treatment',name:'Лечение'};
  const draft={clientInfoID:7,visitItems:[{name:'Этап плана',teeth:['36'],qty:1,treatmentPlanID:12}],
    journals:[{journalItems:[{section,content:'Содержание на момент сохранения'}]}]};
  currentForm=draft;
  currentVisit='new';
  ch.selectedVisit={__id__:'draft',clientInfoID:7};
  let callbackCalled=false;
  ch.saveAll(undefined,()=>{callbackCalled=true;});
  assert.equal(sent.length,3);
  // SQNS has confirmed the save but applies the new ID and restores the editor in its next digest.
  env.sleep=async()=>{
    env.sleep=async()=>{};
    currentForm={id:5,clientInfoID:7,visitItems:[{id:71,name:'Этап плана',teeth:['36'],qty:1,price:50,treatmentPlanID:12}],
      journals:[{id:72,journalItems:[{section,content:'Следующая правка, ещё не сохранена'}]}]};
    currentVisit='5';
    ch.selectedVisit=structuredClone(currentForm);
    ch.caseHistory.visits.unshift(ch.selectedVisit);
  };
  saved();
  assert.equal(callbackCalled,true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent.slice(-2).map(item=>[item.block,item.object,item.saved]),[['visit','5',true],['journal','5',true]]);
  assert.equal(sent.at(-1).rows[0].sections[0].html,'Содержание на момент сохранения');
  assert.equal(sent.at(-2).rows[0].planId,'12');
  // The text is still in the diary editor and the visit-level array is empty.
  currentForm={id:6,clientInfoID:7,visitItems:[],journals:[]};
  currentVisit='6';
  ch.selectedVisit={...currentForm,journals:[]};
  ch.caseHistory.visits.unshift(ch.selectedVisit);
  editors=[{sc:{form:currentForm},j:{id:'local-draft',journalItems:[{section,content:'Новый дневник из редактора'}]}}];
  ch.saveAll();
  saved();
  assert.equal(sent.at(-1).block,'journal');
  assert.equal(sent.at(-1).object,'6');
  assert.equal(sent.at(-1).rows[0].id,null);
  assert.equal(sent.at(-1).rows[0].sections[0].html,'Новый дневник из редактора');

  // A different visit receives its persisted diary after the save callback, not after a second save.
  editors=[];
  currentForm={id:7,clientInfoID:7,visitItems:[],journals:[]};
  currentVisit='7';
  const stored={...currentForm,journals:[]};
  ch.selectedVisit=stored;
  ch.caseHistory.visits.unshift(stored);
  env.sleep=async()=>{stored.journals=[{id:80,journalItems:[{section,content:'Дневник после загрузки истории'}]}];};
  ch.saveAll();
  saved();
  assert.equal(sent.at(-1).block,'visit');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.at(-1).block,'journal');
  assert.equal(sent.at(-1).object,'7');
  assert.equal(sent.at(-1).rows[0].id,'80');

  // An unrelated editor must not be used, and a patient change cancels a late read.
  currentForm={id:8,clientInfoID:7,visitItems:[],journals:[]};
  currentVisit='8';
  const switching={...currentForm,journals:[]};
  ch.selectedVisit=switching;
  ch.caseHistory.visits.unshift(switching);
  editors=[{sc:{form:{id:8,clientInfoID:999}},j:{id:81,journalItems:[{section,content:'Пациент из другой карты'}]}}];
  env.sleep=async()=>{patient='8';switching.journals=stored.journals;};
  ch.saveAll();
  saved();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.at(-1).block,'visit');
  assert.equal(sent.at(-1).object,'8');
  assert(!sent.some(item=>item.block==='journal' && item.object==='8'));
  patient='7';
  env.sleep=async()=>{};
  ch.pageEnd=false;
  changed=true;
  await assert.rejects(api.more);
  assert.equal(sent.length,10);

  patient='7';
  changed=false;
  formula=true;
  ch.pageEnd=true;
  const baseline={teeth:{36:{states:['caries']}}};
  const filling={teeth:{36:{states:['filling']}}};
  const draftFormula={teeth:{36:{states:['draft']}}};
  const latest={id:99,clientInfoID:7,date:'2026-12-14',visitItems:[],dentalFormula:baseline};
  currentForm=structuredClone(latest);
  currentVisit='99';
  ch.selectedVisit=latest;
  ch.caseHistory.visits=[latest];
  liveFormula=draftFormula;
  await api.tick();
  await api.more();
  const forFormula=()=>sent.filter(item=>item.block==='formula');
  assert.deepEqual(forFormula()[0].rows[0],baseline);
  ch.saveAll();
  assert.equal(forFormula().length,1);
  liveFormula=filling;
  ch.saveAll();
  liveFormula=draftFormula;
  saved();
  assert.equal(forFormula().length,2);
  assert.equal(forFormula()[1].visit,'99');
  assert.deepEqual(forFormula()[1].rows[0],filling);

  currentForm={id:65,clientInfoID:7,visitItems:[],dentalFormula:baseline};
  currentVisit='65';
  ch.selectedVisit=structuredClone(currentForm);
  ch.caseHistory.visits.push(ch.selectedVisit);
  liveFormula=baseline;
  ch.saveAll();
  saved();
  assert.equal(forFormula().length,2);

  currentForm=structuredClone(latest);
  currentVisit='99';
  ch.selectedVisit=latest;
  liveFormula=filling;
  ch.saveAll();
  patient='8';
  saved();
  assert.equal(forFormula().length,2);
  console.log('capture OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
