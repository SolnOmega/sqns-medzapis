// Synthetic SQNS, real GM transport and assistant card handlers.
const assert=require('node:assert/strict');
const {ctx,execute}=require('./ac4-node.cjs')();
let screen={employee:'1/2/3',card:true,section:'visit',patient:'11',visit:'42'};
ctx.SQNSMZ_SCHED={assistant:()=>JSON.stringify({schedule:false,form:false,source:''})};
ctx.SQNSMZ_WORKSPACE={bridge:()=>JSON.stringify(screen)};
const opened=[],posts=[];
ctx.SQNS_TASKS_UI={fromChat:id=>{opened.push(id);return true;}};
const gm=ctx.GM_xmlhttpRequest;
ctx.GM_xmlhttpRequest=o=>{
  const c=JSON.parse(o.data).command;
  assert.equal(o.headers['X-Omega-Tasks'],'1');
  if(c.op==='task_decision'){
    posts.push(c);
    return o.onload({status:200,responseText:JSON.stringify(c.accept?{status:'saved',id:'t'}:{status:'cancelled'})});
  }
  if(c.op)return gm(o);
  const stream=new ReadableStream({start(controller){
    let seq=0;
    const frame=(kind,fields)=>controller.enqueue(new TextEncoder().encode(JSON.stringify({...c,seq:++seq,kind,...fields})+'\n'));
    const end=fields=>{
      frame('end',{status:200,value:{...c,text:'',revision:c.revision+1,...fields}});controller.close();
    };
    frame('open',{});
    if(c.text==='feed'){
      ctx.mock.finish=confirmed=>end({navigation:{confirmed,minimized:confirmed}});
      frame('navigate',{action:'notifications',token:'n',target:{panel:'feed'},minimize:true});
    }else end({task_cards:[{token:'token',from_screen:true,label:'Проверить',assignee:'Я'}]});
  }});
  o.onloadstart({status:200,response:stream});o.onload({status:200});
};
(async()=>{
  execute(`SQNS_ASSISTANT_UI.setup({...nodes,root});
    function findButton(n,label){
      if(n.tag==='button'&&n.textContent===label)return n;
      for(const child of n.children){const found=findButton(child,label);if(found)return found;}
    }
    function click(label){return findButton(nodes.thread,label).listeners.click({isTrusted:true});}
    function sendText(s){nodes.field.value=s;return SQNS_ASSISTANT_UI.sendMessage();}`);
  await execute("sendText('task')");
  screen.visit='43';
  await execute("click('Создать задачу')");
  assert.equal(posts.length,0);
  assert.match(execute('nodes.thread.textContent'),/Вернитесь/);
  screen.visit='42';
  await execute("click('Создать задачу')");
  assert.equal(posts.length,1);
  assert.equal(posts[0].view.visit,'42');
  execute("click('Создано · Проверить')");
  assert.deepEqual(opened,['t']);
  await execute("sendText('edit')");
  await execute("click('Изменить')");
  assert.equal(posts.at(-1).accept,false);
  assert.match(execute('nodes.thread.textContent'),/Напишите, что изменить/);
  await execute("sendText('cancel')");
  await execute("click('Отменить')");
  assert.equal(posts.at(-1).accept,false);
  assert.match(execute('nodes.thread.textContent'),/Отменено/);
  await execute("sendText('feed')");
  assert.deepEqual(opened,['t',null]);
  assert.equal(ctx.mock.posts.at(-1).confirmed,true);
  console.log('AC6 cards, context, confirmation and feed PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
