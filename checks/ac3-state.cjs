// node checks/ac3-state.cjs — isolated UI state/presentation with synthetic DOM, no browser/LLM.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
class Node {
  constructor(tag='span',value=''){this.tag=tag;this.value='';this.children=[];this._text=value;this.hidden=false;this.disabled=false;this.style={};this.dataset={};this.attributes={};this.classes=new Set();this.classList={toggle:(k,on)=>on?this.classes.add(k):this.classes.delete(k),contains:k=>this.classes.has(k)};this.scrollTop=0;this.clientHeight=100;this.listeners={};}
  get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
  set textContent(v){this._text=String(v);this.children=[];}
  get childElementCount(){return this.children.length;}
  get scrollHeight(){return Math.max(this.clientHeight,this.textContent.length);}
  get firstChild(){return this.children[0];}get lastChild(){return this.children.at(-1);}
  append(...items){this.children.push(...items.map(x=>typeof x==='string'?new Node('#text',x):x));}
  replaceChildren(...items){this._text='';this.children=[];this.append(...items);}
  appendData(s){this._text+=s;}
  get nodeType(){return this.tag==='#text'?3:1;}
  setAttribute(k,v){this.attributes[k]=v;} removeAttribute(k){delete this.attributes[k];}
  addEventListener(k,v){this.listeners[k]=v;} focus(){}
}
Node.TEXT_NODE=3;
let actor='1',speed=35,mode='normal',posts=0,resolveText,receipts=0,closed=0,pending=false;
let context;
const chat={
  async text(message,delta){posts++;pending=true;delta(mode==='long'?'Начало':'Привет');
    if(mode==='stop')return new Promise(r=>{resolveText=r;});
    if(mode==='uncertain')throw Error('offline');
    pending=false;return {text:mode==='long'?'Начало'+(' продолжение'.repeat(80)):'Привет'};
  },hasPending:()=>pending,
  async receipt(){receipts++;pending=false;return {text:'Привет снова'};},
  async cancel(){pending=false;const result={cancelled:true,text:'Привет'};resolveText(result);return result;},
  async end(){closed++;}
};
const nodes=Object.fromEntries(['panel','thread','field','send','jump','confirmation','globalNotice','new','end'].map(k=>[k,new Node()]));
const root={querySelector:s=>nodes[s.includes('new')?'new':'end']};
context=vm.createContext({console,Intl,performance,setTimeout,clearTimeout,Node,localStorage:{getItem:()=>null},document:{hidden:false,createElement:n=>new Node(n),createTextNode:s=>new Node('#text',s),getElementById:()=>null},OMEGA_LINK:{actor:()=>({employee:actor}),config:()=>({instance:'local'})},SQNS_ASSISTANT:{start:async()=>chat},SQNS_GCAL_SERVER:{userPreferences:async()=>({ok:true,sections:{assistant:{effective:{answerDisplaySpeed:speed}}}})}});
const source=fs.readFileSync('sqns-assistant-ui.js','utf8').replace('  return {init,hide};', '  return {init,sendMessage,cancelTurn,recoverTurn,reset,flush,hide,readSpeed,scrollState,inspect:()=>({active,last,opened,requiresReset,stick}),setup:n=>{({panel,thread,field,send,jump,confirmation,globalNotice,root}=n);opened=true;scope=identity();}};');
const ui=vm.runInContext(source+'\nSQNS_ASSISTANT_UI',context);
ui.setup({...nodes,root});
(async()=>{
  await ui.readSpeed();
  mode='long';nodes.field.value='длинный';await ui.sendMessage();
  let state=ui.inspect();
  assert.equal(state.active,null);assert(state.last.reveal);assert(state.last.offset<state.last.source.length);
  assert.equal(nodes.jump.attributes['aria-label'],'Ответ готов. Показать весь ответ');
  assert.equal(nodes.send.attributes['aria-label'],'Отправить');
  ui.flush(state.last);assert.equal(state.last.offset,state.last.source.length);
  assert(nodes.jump.hidden);
  mode='uncertain';nodes.field.value='потеря';await ui.sendMessage();
  state=ui.inspect();assert.equal(state.active.phase,'uncertain');assert(!state.active.recover.hidden);
  await ui.recoverTurn(state.active);assert.equal(ui.inspect().active,null);assert.equal(receipts,1);assert.equal(posts,2);
  mode='stop';nodes.field.value='остановка';const running=ui.sendMessage();await wait(5);
  state=ui.inspect();assert.equal(state.active.phase,'text');await ui.cancelTurn(state.active);await running;
  assert.equal(state.active.notice.textContent,'Запрос остановлен');assert.equal(ui.inspect().active,null);
  assert.equal(posts,3);
  ui.reset(true);assert.equal(nodes.thread.childElementCount,0);assert.equal(closed,1);
  mode='stop';nodes.field.value='смена';const next=ui.sendMessage();await wait(5);actor='4';resolveText({text:'Привет'});
  await next;assert.equal(ui.inspect().opened,false);assert.equal(nodes.thread.childElementCount,0);
  console.log('AC3 state PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
