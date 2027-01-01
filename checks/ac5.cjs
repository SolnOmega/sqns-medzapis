// Real scheduler, form rendering, workspace, GM stream and dialog with synthetic DOM and calendar.
process.env.TZ='Europe/Moscow';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {ctx,execute}=require('./ac4-node.cjs')();
 const listeners={},actions={},box={style:{},clientHeight:660,scrollTop:0,innerHTML:'',addEventListener:(k,fn)=>actions[k]=fn};
 const root={addEventListener(){},getElementById(id){return id==='root'||box.innerHTML.includes('id="'+id+'"')&&id!=='mn'?box:null;},
   querySelector(q){return q==='.gb'&&box.innerHTML.includes('class="gb"')?box:null;}};
 ctx.addEventListener=(k,f)=>listeners[k]=f;
 ctx.document.body.contains=()=>true;
 ctx.document.createElement=(fn=>name=>{const node=fn(name);node.attachShadow=()=>root;return node;})(ctx.document.createElement);
 ctx.innerHeight=880;ctx.clearInterval=clearInterval;
 const writes=[],posts=[],patient={id:'11',full:'Иванов Сергей',tel:'1234567890'};
 const send=m=>listeners.message({origin:ctx.location.origin,data:m});
 let busy=false;
 ctx.postMessage=m=>{
   const answer={id:m.id,sqnsgc:'a',ok:true};
   if(m.op==='hello')answer.data={configured:true,mode:'server'};
   else if(m.op==='boot')Object.assign(answer,{data:[{id:'src',name:'Врач',write:true}],config:{cals:{src:{week:{0:'12',1:'12',2:'12',3:'12',4:'12',5:'12',6:'12'}}}}});
   else if(m.op==='list')answer.data={src:{events:busy?[{start:'2035-01-07T12:00:00+03:00',end:'2035-01-07T13:00:00+03:00',title:'Занято'}]:[]}};
   else if(m.op==='create'){writes.push(m);answer.data={...m,id:'event',patient:m.patientId,ours:true};}
   else throw Error(m.op);
   send(answer);
 };
 execute(read('sched.js'));
 ctx.SQNSMZ_SCHED.init({ctx:()=>({patient,plans:[]}),employees:()=>[]});
 send({sqnsgc:'ready',configured:true,mode:'server'});
 let finish;
 const booking={patient,begin:'2035-01-07T12:00',minutes:60,source:'src',what:'осмотр',scanner:false};
 ctx.GM_xmlhttpRequest=o=>{
   const {command:c}=JSON.parse(o.data);posts.push(c);
   assert.equal(o.headers['X-Omega-Schedule'],'1');
   const reply=v=>o.onload({status:200,responseText:JSON.stringify(v)});
   if(c.op==='start')return reply({task:'t',revision:0,answer_protocol:'1'});
   if(c.op==='screen_ready')return reply({ok:true,remaining_ms:44000});
   if(c.op==='screen_ack'){finish({navigation:{confirmed:c.confirmed,minimized:c.confirmed}});return reply({ok:true});}
   if(c.op==='manual_booking'||c.op==='exception_shown')return reply({ok:true,status:c.status});
   const stream=new ReadableStream({start(controller){
     let seq=0;
     const frame=(kind,fields)=>controller.enqueue(new TextEncoder().encode(JSON.stringify({...c,seq:++seq,kind,...fields})+'\n'));
     finish=fields=>{frame('end',{status:200,value:{...c,text:'',revision:c.revision+1,...fields}});controller.close();};
     if(c.text==='предупреждение')return finish({cards:[{source:'find_windows',title:'Вне смены',ref:'warn'}],
       card_states:{warn:{warning:{token:'once',fields:[{label:'Пациент',value:patient.full}]}}}});
     if(c.text==='окна')return finish({cards:[{source:'find_windows',title:'Окна',selectable:true,ref:'r',rows:[{title:'12:00',id:'w',index:0}]}]});
     if(c.text==='итог')return finish({text:'Проверено'});
     const week=c.text==='неделя';
     frame('navigate',{action:week?'calendar':'booking',token:'tok'+c.revision,target:week?{sources:['src'],day:'2035-01-07'}:booking});
   }});
   o.onloadstart({status:200,response:stream});
 };
 const ask=async text=>execute("nodes.field.value="+JSON.stringify(text)+"; SQNS_ASSISTANT_UI.sendMessage()");
 execute('SQNS_ASSISTANT_UI.setup({...nodes,root})');
 await ask('неделя');
 assert.equal(posts.at(-1).confirmed,true,JSON.stringify(posts.at(-1)));
 assert.ok(box.innerHTML.includes('Врач'));
 await ask('окна');
 execute("nodes.thread.querySelectorAll().at(-1).listeners.click({isTrusted:true})");
 for(let i=0;i<100 && !box.innerHTML.includes('Новая запись');i++)await wait(10);
 assert.equal(posts.at(-1).confirmed,true,JSON.stringify(posts.at(-1)));
 assert.ok(posts.some(c=>c.selection?.id==='w'));
 assert.match(box.innerHTML,/Новая запись/);assert.match(box.innerHTML,/Иванов Сергей/);
 assert.match(box.innerHTML,/осмотр/);assert.match(box.innerHTML,/12:00–13:00/);
 assert.equal(writes.length,0);
 await ask('ещё');assert.equal(posts.at(-1).confirmed,false);
 assert.match(box.innerHTML,/Новая запись/);
 const click=(a,trusted=true)=>actions.click({isTrusted:trusted,target:{closest:k=>k==='[data-a]'?{dataset:{a}}:null}});
 click('save',false);assert.equal(writes.length,0);
 click('cclose');await ask('итог');
 assert.equal(posts.find(x=>x.op==='manual_booking').status,'cancelled_before_send');
 busy=true;await ask('запись');assert.equal(posts.at(-1).confirmed,false);
 busy=false;await ask('предупреждение');await wait(10);
 assert.equal(posts.at(-1).op,'exception_shown');
 execute("nodes.thread.querySelectorAll().at(-1).listeners.click({isTrusted:true})");
 await wait(60);
 assert.ok(posts.some(c=>c.op==='exception_confirm'&&c.warning==='once'));
 assert.equal(posts.at(-1).confirmed,true);
 busy=true;click('save');await wait(50);
 assert.equal(writes.length,0);assert.match(box.innerHTML,/Данные изменились/);
 busy=false;click('save');await wait(50);
 assert.equal(writes.length,0);
 click('save');await wait(50);
 assert.equal(writes.length,1);assert.equal(writes[0].patientId,'11');assert.equal(writes[0].cal,'src');
 await ask('итог');
 assert.equal(posts.filter(x=>x.op==='manual_booking').at(-1).status,'saved');
 assert.equal(writes.length,1);
 console.log('AC5 SQNS Node PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
