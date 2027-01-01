// node checks/ac2.cjs
const assert=require('node:assert/strict');
const fs=require('node:fs');
const location={origin:'https://app2.sqns.ru',pathname:'/admin/'};
let probe,valid=true,count=0,mode='',cancelled;
const tabs=new Set();
const OMEGA_LINK={config:()=>({instance:'local'}),verify:async()=>({employee:'1'}),valid:()=>valid,base:'https://app.omega-stom.ru'};
const GM_registerMenuCommand=(_,fn)=>probe=fn;
const client=eval(fs.readFileSync('sqns-assistant.js','utf8')+'\nSQNS_ASSISTANT');
const receipts=new Map();
function GM_xmlhttpRequest(o){
  const {tab,command:c}=JSON.parse(o.data);
  assert(o.anonymous && o.redirect==='error' && o.headers['X-Omega-Bridge']==='2');
  const reply=v=>o.onload({status:200,responseText:JSON.stringify(v)});
  if(c.op==='start'){
    assert.match(tab,/^[0-9a-f]{32}$/);
    assert(!tabs.has(tab)); tabs.add(tab);
    return reply({task:tab,revision:0,answer_protocol:'1'});
  }
  assert.equal(tab,c.task);
  if(c.op==='end')return reply({ended:true});
  if(c.op==='cancel'){
    cancelled={...c,cancelled:true,text:''};
    receipts.set(c.request,cancelled);
    return reply(cancelled);
  }
  if(c.op==='receipt')return reply(receipts.get(c.request));
  assert.equal(o.responseType,'stream');
  count++;
  const value={task:tab,revision:c.revision+1,request:c.request,text:'Маяк'};
  receipts.set(c.request,value);
  const frame=(seq,kind,fields)=>JSON.stringify({...c,seq,kind,...fields})+'\n';
  const enc=new TextEncoder();
  const stream=new ReadableStream({async start(controller){
    const data=enc.encode(frame(1,'open')+frame(2,'answer_delta',{part:0,text:'Маяк',task:mode==='wrong'?'foreign':tab}));
    if(mode==='change')valid=false;
    controller.enqueue(data.slice(0,-5));
    controller.enqueue(data.slice(-5));
    await new Promise(r=>setTimeout(r,10));
    if(mode!=='loss')controller.enqueue(enc.encode(frame(3,'end',{status:200,value:receipts.get(c.request)})));
    controller.close();
  }});
  if (count%2) o.onloadstart({status:0,response:stream});
  else {
    o.onloadstart({status:0});
    o.onreadystatechange({status:200,response:stream});
  }
  o.onload({status:200});
}
(async()=>{
  const a=await client.start(),b=await client.start();
  let seen='';
  const first=a.text('one',s=>seen+=s);
  await assert.rejects(a.text('busy'),/busy/);
  assert.equal((await first).text,seen);
  mode='loss';
  assert((await a.text('two')).recovered);
  assert.equal((await a.receipt()).revision,2);
  mode='wrong';
  let leaked=false;
  assert((await b.text('other',()=>leaked=true)).recovered);
  assert(!leaked);
  mode='';
  let stop;
  assert((await a.text('stop',()=>stop=a.cancel())).cancelled);
  assert((await stop).cancelled);
  await a.end();
  await assert.rejects(a.text('closed'));
  mode='change';
  await assert.rejects(b.text('late',()=>leaked=true),/changed_actor/);
  assert(!leaked);
  assert.equal(count,5);
  valid=true;mode='';
  await probe();
  assert.equal(count,8);
  console.log('AC2 synthetic PASS');
})().catch(e=>{ console.error(e);process.exitCode=1; });
