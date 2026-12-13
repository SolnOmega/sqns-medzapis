const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const script=fs.readFileSync('engine.js','utf8');
const code=script.slice(script.indexOf('  // Clinical reads'),script.indexOf('  function visitsBody()'));
let patient='7', sent=[], saved, changed=false;
const visit={id:3,clientInfoID:7,visitItems:[{id:1,name:'A test',teeth:['1.1']},{id:2,name:'A test',teeth:['12']}]};
const form=structuredClone(visit);
const ch={caseHistory:{visits:[visit]},selectedVisit:visit,pageEnd:false,
  clickLoadMore(){this.caseHistory.visits.push({...visit,id:4});this.pageEnd=true;if(changed)patient='8';},
  saveAll(_,ok){saved=ok;}};
const env={crypto,setInterval(){},localStorage:{getItem:()=>1},chScope:()=>ch,
  PATV:()=>({current:()=>({id:patient})}),meEid:()=>2,pageKey:()=>({form,vis:'3',clV:'7'}),
  visitsAll:x=>x.caseHistory.visits,apply:(_,fn)=>fn(),sleep:async()=>{},
  bridge:async(op,m)=>{if(m)sent.push(...m.items);return {ok:true,instance:'X',conflicts:0};}};
const api=vm.runInNewContext(code+'\nclinicalMessage=bridge; ({tick:clinicalTick,more:()=>collectClinical(clinicalCard,true)})',env);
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
  await api.more();
  assert.equal(sent[2].object,'4');
  ch.pageEnd=false;
  changed=true;
  await assert.rejects(api.more);
  assert.equal(sent.length,3);
  console.log('capture OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
