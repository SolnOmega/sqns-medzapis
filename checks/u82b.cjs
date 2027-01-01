// Run from the repository root. Actual isolated bridge + UI, synthetic SQNS DOM and LAN.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class N {
  constructor(tag){
    this.tag=tag;this.value='';this.children=[];this.dataset={};this.style={setProperty(){}};
    this.classList={add(){},remove(){},contains(){return false;}};
    this.isConnected=true;this.scrollTop=0;
  }
  set textContent(v){this.text=String(v);this.children=[];}
  get textContent(){return (this.text||'')+this.children.map(n=>n.textContent).join('');}
  addEventListener(k,f){this[k]=f;}
  setAttribute(){}
  prepend(...nodes){this.children.unshift(...nodes);}
  append(...nodes){for(const n of nodes)n.parentElement=this;this.children.push(...nodes);}
  replaceChildren(...nodes){this.text='';this.children=nodes;}
  attachShadow(){return new N();}
  getClientRects(){return [1];}
  after(n){this.nextElementSibling=n;}
  get lastElementChild(){return this.children.at(-1);}
  set innerHTML(v){assert.equal(this.id,'u82');this.append(new N('button'),new N('button'));this.badges=[1,2,3].map(()=>new N('i'));this.em=new N('em');}
  querySelectorAll(){return this.badges;}
  querySelector(q){return q==='em'?this.em:null;}
}
const slot=new N(),dock=new N(),page=new N(),events={},frames=[],calls=[];
page.getElementById=k=>({'omega-slot':slot,dock})[k];
const storage={currentUserId:'1',currentEmployeeId:'2',currentOrgId:'3', 'sqnsmz.serverAddresses':JSON.stringify({instance:'a'.repeat(32),version:2,local:'https://app.omega-stom.ru'})};
const on=(k,f)=>(events[k]??=[]).push(f);
const fire=(k,e={})=>events[k].forEach(f=>f(e));
const task={title:'Проверить КТ',id:'t',source_key:'key',assignee:'me',rev:7,category:'general',mode:'task'};
let latest=1,hidden=false,hold=false,pending=[],chats=0,sound=0;
let outcome=0,agree=false;
Object.assign(task,{author:'me',state:'active',at_rev:3,available:true,history:[{action:'edit',actor:'me',at:10}]});
const ctx={crypto:require('node:crypto'),confirm:()=>agree,
  unsafeWindow:{SQNSMZ_WORKSPACE:{findPatients:async()=>[{id:123,ln:'Иванов',birth:'1990-07-12'},{id:124,ln:'Иванова'}]}},
  window:{addEventListener:on},document:{body:new N(),createElement:t=>new N(t),getElementById:()=>({shadowRoot:page}),
    hasFocus:()=>!hidden,get hidden(){return hidden;},addEventListener:on},
  location:{origin:'https://app2.sqns.ru',pathname:'/admin/'},SQNS_ASSISTANT_UI:{hide(){chats++;}},
  localStorage:{getItem:k=>storage[k]},setTimeout(f,ms){if(ms===220)f();},clearTimeout(){},setInterval(){},AbortSignal,
  requestAnimationFrame:f=>frames.push(f),fetch:async()=>({ok:true,json:async()=>({userID:'1',employeeInfo:{userID:'1'}})}),
  GM_xmlhttpRequest(r){
    const {command:c,actor,instance}=JSON.parse(r.data);calls.push(c);
    assert.equal(actor.employee,'2');assert.equal(instance,'a'.repeat(32));assert.equal(r.headers['X-Omega-Bridge'],'2');
    assert.match(r.url,/v1\/(tasks|notifications)$/);
    if(c.operation){
      if(!outcome)return r.ontimeout();
      return r.onload({status:outcome,responseText:JSON.stringify(outcome===409?{current:{rev:8}}:{task})});
    }
    const data={calculate:{...c.spec,due:'2030-05-01',raw:'2030-05-01'},context:{uid:'me',patients:true,visits:true,assign:true,people:[{id:'b',name:'Другой',available:true}],catalog:{quick:[3],shift:'auto',categories:['general','ct','control','custom'].map((id,i)=>({id,name:['Общие','КТ','Контроль','Своя'][i],enabled:true,color:i}))}},
      feed:{latest,unread:1,items:[{id:latest,token:'token',source_key:'key',details:{title:'Тест'}}]},
      get:task,seen:task,open:{state:'open',action:'task',id:'t'},read:{ok:true},
      list:{today_counts:{completed:4,upcoming:2,overdue:1},items:[task]}}[c.op];
    assert(data);const send=()=>r.onload({status:200,responseText:JSON.stringify(data)});
    if(hold)pending.push(send);else send();
  }
};
vm.runInNewContext(fs.readFileSync('sqns-link.js','utf8')+fs.readFileSync('sqns-tasks-ui.js','utf8')
  .replace('return {init};','return {init,parent,refresh,notice,hide,show,state:()=>({body,error,banner,opened,card,counts,total,source})};')+';this.ui=SQNS_TASKS_UI;',ctx);
const ui=ctx.ui,step=()=>new Promise(r=>setImmediate(r)),paint=()=>{while(frames.length)frames.shift()();};
const walk=n=>[n,...n.children.flatMap(walk)];
const nodes=()=>walk(ui.state().body);
const find=(tag,type)=>nodes().find(n=>n.tag===tag&&(!type||n.type===type));
const click=async text=>{
  const n=[...nodes(),...walk(ui.state().error)].find(n=>n.tag==='button'&&n.textContent===text);
  assert(n,text+' missing: '+ui.state().body.textContent);
  n.onclick({isTrusted:true});await step();
};
const submit=async()=>{find('form').onsubmit({isTrusted:true,preventDefault(){}});await step();};
const last=()=>calls.filter(c=>c.operation).at(-1);
(async()=>{
  ui.init();await step();ui.show('today');await step();
  if(process.argv.includes('--visits')){
    // U8.2-В. Exercise the real workspace over a synthetic SQNS visit history.
    vm.runInNewContext(fs.readFileSync('sqns-workspace.js','utf8'),ctx);
    let patient='123',visit='9';
    const ch={caseHistory:{visits:[{id:'9',date:'2026-12-28'}]},pageEnd:false,clickLoadMore:true};
    const w=ctx.unsafeWindow.SQNSMZ_WORKSPACE=ctx.SQNSMZ_createWorkspace({
      patients:{current:()=>({id:patient,full:'Иванов Иван Иванович',name:'Иванов И. И.'})},
      screen:()=>({card:true,section:'visit',patient,visit,date:visit==='9'?'2026-12-28':'2026-11-02'}),
      dirty:()=>false,busy:()=>false,editor:()=>false,history(){},historyReady:()=>ch,rows:c=>c.caseHistory.visits,
      selected:()=>visit,select:(c,v)=>visit=v.id,visitLabel:()=>({doctor:'Петров П. А.',service:'Лечение кариеса 1.6',kind:'ther',start:'10:30',color:'#123456'}),
      more(){ch.pageEnd=true;ch.caseHistory.visits.push({id:'8',date:'2026-11-02',raw:{id:'8'}});}
    });
    await ui.refresh();await click('Активные · 1');await click('История');
    assert(calls.some(c=>c.patient==='123'&&c.tab==='history'));
    await click('+ По карте');
    find('input','text').value='Осмотр';
    await click('Выбрать визит');
    const current=nodes().find(n=>n.className==='he k-ther open');
    assert.match(current.textContent,/28.12.202610:30Лечение кариеса 1.6текущийПетров/);
    assert.equal(nodes().find(n=>n.className==='hdd').style.backgroundColor,'#123456');
    await click('▾ Загрузить ещё');
    nodes().find(n=>n.tag==='button'&&n.textContent.startsWith('02.11.2026')).onclick({isTrusted:true});
    patient='456';await submit();assert(!last());assert.equal(find('input','text').value,'Осмотр');
    patient='123';agree=true;outcome=200;
    Object.assign(task,{patient_id:patient,details:{patient:'Иванов',visit:'8',visit_date:'2026-11-02'}});
    await submit();assert.equal(last().details.visit,'8');assert.equal(last().details.visit_date,'2026-11-02');
    assert.equal(last().due,null);
    await click('Открыть визит · 02.11.2026');
    assert.equal(visit,'8');assert(!ui.state().opened);assert.equal(ui.state().card,'t');
    ui.show('tasks');await step();assert.equal(ui.state().card,'t');
    ui.parent();await step();await click('+ Создать');await click('Использовать открытого пациента · Иванов И. И.');
    await click('Текущий визит · 02.11.2026');
    assert.match(ui.state().body.textContent,/Визит · 02.11.2026/);
    console.log('U8.2-В PASS');
    return;
  }
  await click('+ Создать');
  const title=find('input','text');title.value='Черновик';find('form').input();
  await ui.refresh();ui.hide();ui.show('today');await step();ui.parent();
  assert.equal(find('input','text'),title);
  await submit();const first=last();assert(first.operation&&first.title===title.value);
  outcome=200;await click('Повторить тот же запрос');assert.deepEqual(last(),first);
  assert.match(ui.state().body.textContent,/Изменена/);
  await click('Редактировать');find('textarea').value='Описание';find('form').input();
  outcome=409;await submit();assert.equal(last().rev,7);
  assert.match(ui.state().error.textContent,/версия 8/);
  await ui.refresh();assert.equal(find('textarea').value,'Описание');
  assert.equal(calls.filter(c=>c.op==='edit').length,1);
  agree=true;outcome=200;await click('Обновить');
  await click('Напомнить позже');await submit();assert.equal(last().rev,3);
  await click('✓ Выполнено');await click('Отметить выполненной');assert.equal(last().op,'complete');
  ui.parent();await step();await click('+ Создать');await click('Контроль');
  const q=find('input','search');q.value='Ива';q.oninput();await step();
  const rows=nodes().filter(n=>n.className==='prow');
  assert.equal(rows.length,2);
  assert.equal(rows[1].children.length,1); // no empty date row
  await click('Иванов12.07.1990');
  assert(q.parentElement.hidden);
  assert.match(nodes().find(n=>n.className==='pnow').textContent,/Иванов12.07.1990Карта привязана/);
  assert(!nodes().some(n=>n.className==='prow'));
  await click('3 мес');await submit();
  assert(!JSON.stringify(last()).includes('1990'));
  assert.equal(last().patient_id,'123');assert.equal(last().details.calc.n,3);
  ui.parent();await step();await click('+ Создать');await click('Общие');
  const only=nodes().find(n=>n.type==='checkbox'&&n.change);
  only.checked=true;only.change();find('input','text').value='Тест';find('input','date').value='2030-05-01';
  await submit();assert.equal(last().mode,'reminder');assert.equal(last().patient_id,null);
  task.author='b';await ui.refresh();
  await click('Перенести срок');await click('Дата');await submit();
  assert.deepEqual(Object.keys(last().fields),['due']);
  await click('Отклонить');await click('Отклонить задачу');
  assert.equal(last().op,'edit');
  find('textarea').value='Причина';await click('Отклонить задачу');assert.equal(last().op,'reject');
  task.author='me';task.state='done';await ui.refresh();await click('Вернуть в активные');
  assert.equal(last().op,'reopen');
  task.state='active';await ui.refresh();await click('Отменить');await click('Отменить задачу');
  assert.equal(last().op,'cancel');
  task.state='cancelled';await ui.refresh();await click('Создать копию');await submit();
  assert.equal(last().op,'create');assert(!last().id);
  task.state='active';task.locked=true;await ui.refresh();assert(!find('button'));
  task.locked=false;await ui.refresh();
  await click('Редактировать');storage.currentEmployeeId='4';fire('storage',{key:'currentEmployeeId',oldValue:'2',newValue:'4'});
  assert.equal(ui.state().body.textContent,'');assert(!ui.state().card);
  console.log('U8.2-Б PASS');
})();
