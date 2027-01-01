// Reuse Chromium fixtures with a minimal Angular/DOM surface when Chromium is unavailable.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const fixture=fs.readFileSync('checks/ac4.cjs','utf8');
const read=name=>fs.readFileSync(name+'.js','utf8');
const noop=()=>{};
let dirty=false;
const slot={
  querySelector(q){return this[q];},
  set innerHTML(html){
    this.a={parentElement:{classList:{contains:()=>true}}};
    this.div={};
    this['div div']={getClientRects:()=>[1],matches:()=>dirty,querySelector:()=>null,classList:{add(){dirty=true;}}};
  },
  replaceChildren(){delete this.a;delete this.div;delete this['div div'];dirty=false;}
};
const ctx={performance,setTimeout,clearTimeout,console,TextEncoder,TextDecoder,ReadableStream,crypto,queueMicrotask,
  location:{origin:'https://app2.sqns.ru',pathname:'/admin/clientInfo'},localStorage:{getItem(k){return this[k];}},
  XMLHttpRequest:class{},setInterval:noop,addEventListener:noop,
  document:{addEventListener:noop,createElement:()=>({}),body:{appendChild:()=>slot},
    querySelector(q){return q.includes('VisitFormController')?slot['div div']:q.includes('CaseHistory')?slot.div:q.includes('#caseHistory')?slot.a:null;},
    querySelectorAll(q){return [this.querySelector(q)].filter(Boolean);}}};
ctx.window=ctx;
vm.createContext(ctx);
const execute=code=>vm.runInContext(code,ctx);
function setup(){
  execute(fixture.slice(fixture.indexOf('window.mock='),fixture.indexOf('    });\n    for(const name')));
  for(const name of ['templates','patients','sqns-workspace','engine','sqns-assistant']){
    execute(read(name).replace('  start();\n  setInterval(start, 2000);',''));
  }
  const ac3=fs.readFileSync('checks/ac3-state.cjs','utf8');
  execute(ac3.slice(ac3.indexOf('class Node'),ac3.indexOf("let actor="))+
    ac3.slice(ac3.indexOf('const nodes='),ac3.indexOf('context=vm.createContext'))+`
    Node.prototype.querySelectorAll=function(){
      return [...(this.className?.includes('patient-choice')?[this]:[]), ...this.children.flatMap(n=>n.querySelectorAll())];
    };
    Node.prototype.focus=function(){};
    nodes.panel.classList.remove=()=>{};
    document.getElementById=()=>null;
    document.createElement=n=>new Node(n);
    document.createTextNode=s=>new Node('#text',s);
  `);
  execute(read('sqns-assistant-ui').replace('  return {init,hide};',
    '  return {init,sendMessage,opened:()=>opened,setup:n=>{({panel,thread,field,send,jump,confirmation,globalNotice,root}=n);opened=true;scope=identity();}};'));
  return {ctx,execute};
}
module.exports=setup;
if(require.main===module)(async()=>{
  const {ctx,execute}=setup();
  await execute(`(async()=>{
    SQNS_ASSISTANT_UI.setup({...nodes,root});
    nodes.field.value='Открой Иванова';
    await SQNS_ASSISTANT_UI.sendMessage();
    const rows=nodes.thread.querySelectorAll();
    if(rows.length!==2 || !rows[1].textContent.includes('Сергей'))throw Error('cards');
    rows[1].listeners.click({isTrusted:true});
    for(let i=0;i<80 && SQNS_ASSISTANT_UI.opened();i++)await new Promise(r=>setTimeout(r,20));
    if(SQNS_ASSISTANT_UI.opened())throw Error('minimize');
  })()`);
  assert.equal(ctx.mock.posts.at(-1).confirmed,true);
  assert.deepEqual(Array.from(ctx.mock.posts,x=>x.op||x.selection?.id||x.text),['start','Открой Иванова','opt1','screen_ready','screen_ack']);
  const tests=fixture.split('await page.evaluate(async()=>{')[1].split('    });\n    console.log')[0];
  await execute('(async()=>{'+tests+'})()');
  console.log('AC4 Node PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
