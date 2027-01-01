// Run from the repository root. Actual isolated bridge + UI, synthetic SQNS DOM and LAN.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class N {
  constructor(tag){
    this.tag=tag;this.children=[];this.dataset={};this.style={setProperty(){}};
    this.classList={add(){},remove(){},contains(){return false;}};
    this.isConnected=true;this.scrollTop=0;
  }
  set textContent(v){this.text=String(v);this.children=[];}
  get textContent(){return (this.text||'')+this.children.map(n=>n.textContent).join('');}
  prepend(...nodes){this.children.unshift(...nodes);}
  append(...nodes){this.children.push(...nodes);}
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
const ctx={
  window:{addEventListener:on},document:{body:new N(),createElement:t=>new N(t),getElementById:()=>({shadowRoot:page}),
    hasFocus:()=>!hidden,get hidden(){return hidden;},addEventListener:on},
  location:{origin:'https://app2.sqns.ru',pathname:'/admin/'},SQNS_ASSISTANT_UI:{hide(){chats++;}},
  localStorage:{getItem:k=>storage[k]},setTimeout(){},clearTimeout(){},setInterval(){},AbortSignal,
  requestAnimationFrame:f=>frames.push(f),fetch:async()=>({ok:true,json:async()=>({userID:'1',employeeInfo:{userID:'1'}})}),
  GM_xmlhttpRequest(r){
    const {command:c,actor,instance}=JSON.parse(r.data);calls.push(c);
    assert.equal(actor.employee,'2');assert.equal(instance,'a'.repeat(32));assert.equal(r.headers['X-Omega-Bridge'],'2');
    assert.match(r.url,/v1\/(tasks|notifications)$/);
    const data={context:{uid:'me',people:[],catalog:{categories:[{id:'general',name:'Общие',enabled:true}]}},
      feed:{latest,unread:1,items:[{id:latest,token:'token',source_key:'key',at:1710000000,details:{title:'Тест',relation:'received',participant:'Врач'}}]},
      get:task,seen:task,open:{state:'open',action:'task',id:'t'},read:{ok:true},
      list:{today_counts:{completed:4,upcoming:2,overdue:1},items:[task]}}[c.op];
    assert(data);const send=()=>r.onload({status:200,responseText:JSON.stringify(data)});
    if(hold)pending.push(send);else send();
  }
};
vm.runInNewContext(fs.readFileSync('sqns-link.js','utf8')+fs.readFileSync('sqns-tasks-ui.js','utf8')
  .replace('return {init};','return {init,refresh,notice,hide,show,state:()=>({body,banner,opened,card,counts,total,source})};')+';this.ui=SQNS_TASKS_UI;',ctx);
const ui=ctx.ui,step=()=>new Promise(r=>setImmediate(r)),paint=()=>{while(frames.length)frames.shift()();};
(async()=>{
  ui.init();await step();const bar=slot.nextElementSibling;
  assert.deepEqual(bar.badges.map(x=>x.textContent),['4','2','1']);assert.equal(bar.em.textContent,'1');
  assert(ui.state().banner.hidden);assert(!calls.some(x=>x.op==='seen'));
  const click=(button,isTrusted=true)=>fire('click',{isTrusted,composedPath:()=>[button,bar]});
  click(bar.lastElementChild,false);assert(!ui.state().opened);
  click(bar.lastElementChild);await step();assert.match(ui.state().body.textContent,/Тест/);
  latest++;await ui.refresh();assert(!ui.state().banner.hidden);
  for(const node of [ui.state().body,ui.state().banner])assert.match(node.textContent,/Вам поручено · Врач/);
  await ui.notice({id:2},true);await step();assert(calls.some(x=>x.op==='read'));
  await ui.notice({token:'token'});await step();assert.equal(ui.state().card,'t');
  hidden=true;paint();await step();assert(!calls.some(x=>x.op==='seen'));
  hidden=false;latest++;await ui.refresh();paint();await step();assert(ui.state().banner.hidden);
  assert(calls.some(x=>x.op==='seen'&&x.rev===7));
  ui.hide();ui.show('feed');await step();assert.equal(ui.state().card,'t');assert(chats>=2);
  hold=true;const stale=ui.refresh();await step();assert(pending.length);
  storage.currentEmployeeId='9';fire('storage',{key:'currentEmployeeId',oldValue:'2',newValue:'9'});
  pending.forEach(send=>send());await stale;
  assert.equal(ui.state().body.textContent,'');assert(!ui.state().opened);assert(!ui.state().counts);
  console.log('U8.2-A PASS · counts, notices, active seen, resume, actor switch');
})().catch(e=>{console.error(e);process.exitCode=1;});
