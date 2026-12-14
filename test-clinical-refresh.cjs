const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const engine = fs.readFileSync('engine.js', 'utf8');
const code = engine.slice(engine.indexOf('  // The background scan'), engine.indexOf('  function visitsBody()'));
const newest = {id: 20, date: '2026-12-14'};
const older = {id: 10, date: '2026-12-01', visitItems: [], journals: []};
const previous = {id: 15, date: '2026-12-10', visitItems: [], journals: []};
const diary = {id: 61, journalItems: [{section: {handle: 'treatment', name: 'Лечение'}, content: 'Тест'}]};
const storedFormula = {teeth: {36: {states: [['crown:filling', 'Пломба']]}}};
const plan = {id: 31, clientInfoID: 7, title: 'План', comment: '[prep]entry'};
let tab = 'info', patient = '7', selected = previous, form = {...previous};
let pendingVisit, saves = 0, pages = 0;
const visited = [], sent = [], switches = [], readPlans = [];
const ch = {
  caseHistory: {visits: [newest, previous]}, pageEnd: false,
  get selectedVisit() { return selected; },
  clickLoadMore() { pages++; this.caseHistory.visits.push(older); this.pageEnd = true; },
  clickSelectVisit(visit) { visited.push(visit.id); pendingVisit = visit; },
  saveAll() { saves++; }
};
function link(name) {
  return {
    isConnected: true,
    closest: () => ({querySelector: () => links[tab]}),
    parentElement: {classList: {contains: () => tab === name}},
    click() { tab = name; switches.push(name); }
  };
}
const links = Object.fromEntries(['info','history','plans'].map(name=>[name,link(name)]));
const context = {
  root: null, PAGE_QUIET: 0, window: {addEventListener() {}}, crypto, TextEncoder,
  document: {
    querySelector(selector) {
      return ({'a[href="#caseHistory"]':links.history,'a[href="#treatmentPlan"]':links.plans})[selector] || null;
    },
    createElement: () => ({append(value) { this.innerHTML = value; }})
  },
  chScope: () => tab === 'history' ? ch : null,
  scopeOf: () => null,
  pageKey: () => ({form:tab === 'history' ? form : null,vis:tab==='history' ? String(form.id) : null,clV:null}),
  PATV: () => ({current: () => ({id:patient, src:'card'})}),
  meEid: () => '8',
  localStorage: {getItem: () => '9'},
  visitsAll: scope => scope.caseHistory.visits,
  apply: (_,fn) => fn(),
  sleep: async () => {
    if (!pendingVisit) return;
    selected = pendingVisit;
    pendingVisit = null;
    form = {...selected,visitItems:[{id:80,name:'Услуга',teeth:['36']}],journals:selected===newest ? [diary] : []};
  },
  vDate: visit => new Date(visit.date),
  hDate: () => ({s:'14.12.2026',t:0}),
  PRIMV: () => ({clinicalSnapshot: json => json && structuredClone(json)}),
  SVCV: () => ({fx:{
    fComp: () => selected === newest ? {$parent:{form},getDentalFormulaFromService:()=>storedFormula} : null,
    fJson: source => source.getDentalFormulaFromService()
  }}),
  PLANV: () => ({sq:{
    tabScope: () => tab==='plans' ? {treatmentPlans:[plan]} : null,
    formScope: () => null, clientOf: scope => scope && 7,
    showPlanTab: async () => links.plans.click(),
    readPlanJson: async (id,pick,stillOpen) => {
      assert.equal(tab,'plans');
      assert(stillOpen());
      readPlans.push(id);
      return pick(plan);
    },
    clinicalPlanIn: () => [{title:'План'}],
    clinicalPlanModel: (data,id,owner,accept) => accept(data) ? data : null,
    clinicalPlanDeleted: () => false
  }}),
  SQNSMZ_PREP: {MARK:'[prep]',writing:()=>false,isSys:()=>false,parsePrep:()=>({items:[]})},
  findWid: () => null,
  setInterval() {}, journalHtml: x => x, hLabel: () => 'Лечение', allJournals: () => [],
  describeJournal: (_,j) => ({date:'14.12.2026',time:'10:00',title:'Дневник',sub:'',kind:'ther',mkb:[],items:j.journalItems}),
  bridge: async (op,message) => {
    if (message) sent.push(...message.items);
    return {ok:true,instance:'X',conflicts:0,journals:true,formula:true,plans:true,prep:true};
  }
};
const api = vm.runInNewContext(code + '\nclinicalMessage=bridge; ({tick:clinicalTick,refresh:()=>collectClinical(clinicalCard,true)})',context);

(async () => {
  await api.tick();
  assert.equal(tab,'info');
  assert.equal(sent.length,0);
  const result = await api.refresh();
  assert.equal(result.formula,true);
  assert.equal(result.skipped,0);
  assert.equal(result.plans.count,1);
  assert.equal(result.plans.carriers,1);
  assert.equal(result.plans.skipped,0);
  assert.deepEqual(switches,['history','plans','info']);
  assert.deepEqual(visited,[20,15]);
  assert.equal(pages,1);
  assert.equal(saves,0);
  assert.deepEqual(readPlans,['31','31']);
  assert.deepEqual(sent.find(item=>item.block==='formula').rows[0],storedFormula);
  assert(sent.some(item=>item.block==='journal' && item.object==='20' && item.rows[0].id==='61'));
  assert(sent.some(item=>item.block==='visit' && item.object==='10'));
  assert(sent.some(item=>item.block==='prep' && item.object==='31'));

  tab='history';
  selected=previous;
  form={...previous};
  await api.refresh();
  assert.equal(selected,previous);
  assert.deepEqual(visited.slice(-2),[20,15]);
  assert.equal(tab,'history');

  form={...previous,needToSaveDentalFormula:true};
  const beforeDraft = visited.length;
  const blocked = await api.refresh();
  assert.equal(blocked.formula,false);
  assert.equal(visited.length,beforeDraft);
  assert.equal(tab,'history');

  selected=previous;
  form={...previous};
  context.sleep=async()=>{ patient='8'; };
  const count=sent.filter(item=>item.block==='formula').length;
  await assert.rejects(api.refresh);
  assert.equal(sent.filter(item=>item.block==='formula').length,count);
  assert.equal(saves,0);
  console.log('one-click clinical refresh OK');
})().catch(error=>{console.error(error);process.exitCode=1;});
