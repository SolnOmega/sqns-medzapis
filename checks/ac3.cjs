// CHROMIUM=/usr/bin/chromium node checks/ac3.cjs
// Actual AC2 transport, synthetic GM and real Chromium UI/DOM. No SQNS data.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:840}});
    page.on('pageerror',e=>console.error('page error',e.message));
    await page.route('https://app2.sqns.ru/admin/**',route=>route.fulfill({contentType:'text/html',body:'<button id="outside">Рабочий экран</button><div id="sqns-medzapis"></div>'}));
    await page.goto('https://app2.sqns.ru/admin/test');
    await page.evaluate(()=>{
      // Test-only access to the actual closed shadow. Production has no hook.
      const attach=Element.prototype.attachShadow;
      Element.prototype.attachShadow=function(o){return attach.call(this,{...o,mode:'open'});};
      const root=document.querySelector('#sqns-medzapis').attachShadow({mode:'open'});
      root.innerHTML='<div id="dock-items"><button data-dk="assistant">Ω Омега</button></div>';
      window.clicked=0;document.querySelector('#outside').onclick=()=>window.clicked++;
      window.mock={employee:'1',rate:125,posts:[],mode:'normal',receipts:new Map(),rev:0};
      window.OMEGA_LINK={actor:()=>({employee:mock.employee,user:'2',org:'3'}),config:()=>({instance:'local'}),verify:async()=>OMEGA_LINK.actor(),valid:a=>a.employee===mock.employee,base:'https://app.omega-stom.ru'};
      window.SQNS_GCAL_SERVER={userPreferences:async()=>({ok:true,sections:{assistant:{effective:{answerDisplaySpeed:mock.rate}}}})};
      window.GM_xmlhttpRequest=o=>{
        const {tab,command:c}=JSON.parse(o.data);
        mock.posts.push(c);
        const respond=(v,status=200)=>o.onload({status,responseText:JSON.stringify(v)});
        if(c.op==='start'){mock.rev=0;return respond({task:tab,revision:0,answer_protocol:'1'});}
        if(c.op==='end')return respond({ended:true});
        if(c.op==='receipt'){
          if(mock.mode==='uncertain')return o.onerror();
          return respond(mock.receipts.get(c.request));
        }
        if(c.op==='cancel'){
          const value={task:tab,request:c.request,revision:c.revision+1,route:'omega',cancelled:true,text:'Начало'};
          mock.receipts.set(c.request,value);return respond(value);
        }
        let text=mock.mode==='long'?('Начало '+('длинный ответ **важно**. '.repeat(130))):
          mock.mode==='short'?'Короткий ответ':mock.mode==='stop'?'Начало':'**Маяк**\n- море <img src=x onerror=alert(1)>';
        const value={task:tab,request:c.request,revision:c.revision+1,route:'omega',text};
        if(mock.mode==='draft')value.cards=[{kind:'draft',title:'Черновик',fields:[{label:'',value:'Текст черновика'}],copy_text:'Текст черновика'}];
        mock.receipts.set(c.request,value);
        const mode=mock.mode;
        const frame=(seq,kind,fields)=>new TextEncoder().encode(JSON.stringify({...c,seq,kind,...fields})+'\n');
        const stream=new ReadableStream({async start(controller){
          controller.enqueue(frame(1,'open',{}));
          const first=mode==='stop'?'Начало':text.slice(0,7);
          controller.enqueue(frame(2,'answer_delta',{part:0,text:first}));
          await new Promise(r=>setTimeout(r,mode==='stop'?800:80));
          if(mode!=='stop')controller.enqueue(frame(3,'answer_delta',{part:1,text:text.slice(first.length)}));
          if(!['loss','uncertain'].includes(mode))controller.enqueue(frame(mode==='stop'?3:4,'end',{status:200,value:mock.receipts.get(c.request)}));
          controller.close();
        }});
        o.onloadstart({status:200,response:stream});o.onload({status:200});
      };
    });
    for(const name of ['sqns-assistant.js','omega-logo.js','sqns-assistant-ui.js'])await page.addScriptTag({content:fs.readFileSync(name,'utf8')});
    await page.evaluate(()=>SQNS_ASSISTANT_UI.init());
    const dock=page.locator('#sqns-medzapis [data-dk=assistant]'), host=page.locator('#sqns-omega-assistant');
    const panel=host.locator('.panel'), input=host.locator('textarea'), send=host.locator('.send'), reply=host.locator('.reply'), jump=host.locator('.jump');
    const msg=async text=>{await input.fill(text);await input.press('Enter');};
    await dock.click();
    await panel.waitFor({state:'visible'});
    assert.equal(Math.round((await panel.boundingBox()).width),560);
    await page.locator('#outside').click();assert.equal(await page.evaluate(()=>clicked),1);
    await msg('Первая реплика');
    await reply.last().locator('strong').waitFor();
    assert.equal(await reply.last().locator('strong').textContent(),'Маяк');
    assert.equal(await reply.last().locator('img').count(),0);
    await page.waitForFunction(()=>mock.posts.filter(x=>x.text).length===1);
    await input.fill('Черновик');
    await host.locator('.hide').click();
    await page.waitForFunction(()=>!document.querySelector('#sqns-omega-assistant').shadowRoot.querySelector('.panel').classList.contains('open'));
    await dock.click();assert.equal(await input.inputValue(),'Черновик');
    await page.evaluate(()=>{mock.mode='draft';});
    await msg('Создай черновик');
    await host.getByText('Текст черновика',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>mock.posts.filter(x=>x.op==='start').length),1);
    await page.evaluate(()=>{mock.rate=35;mock.mode='long';});
    await msg('Длинный ответ');
    await jump.and(host.locator('.ready')).waitFor({timeout:5000});
    assert.equal(await send.getAttribute('aria-label'),'Отправить');
    const before=await reply.last().textContent();assert(before.length<3000);
    await jump.click();
    assert((await reply.last().textContent()).length>3000);
    assert.equal(await jump.isVisible(),false);
    // Loss of final frame: receipt, no repeat text POST.
    await page.evaluate(()=>{mock.rate=125;mock.mode='loss';});
    await msg('Потеря конца');
    await page.waitForFunction(()=>mock.posts.some(x=>x.op==='receipt'));
    await page.waitForFunction(()=>!document.querySelector('#sqns-omega-assistant').shadowRoot.querySelector('.send').classList.contains('stoppable'));
    assert.equal(await page.evaluate(()=>mock.posts.filter(x=>x.text==='Потеря конца').length),1);
    await page.evaluate(()=>{mock.mode='uncertain';});
    await msg('Неизвестный результат');
    await host.getByRole('button',{name:'Проверить результат'}).waitFor();
    await page.evaluate(()=>mock.mode='normal');
    await host.getByRole('button',{name:'Проверить результат'}).click();
    await host.getByRole('button',{name:'Проверить результат'}).waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>mock.posts.filter(x=>x.text==='Неизвестный результат').length),1);
    // Real AC2 cancel, race between cancel receipt and delayed stream end.
    await page.evaluate(()=>mock.mode='stop');
    await msg('Останови');
    await reply.last().getByText('Начало',{exact:true}).waitFor();
    await send.click();
    await host.getByText('Запрос остановлен',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>mock.posts.filter(x=>x.op==='cancel').length),1);
    await page.waitForTimeout(900);
    assert.equal(await host.getByText('Запрос остановлен',{exact:true}).count(),1);
    await host.locator('.new').click();
    await host.getByRole('button',{name:'Начать новый',exact:true}).click();
    assert.equal(await reply.count(),0);
    await page.evaluate(()=>mock.mode='stop');
    await msg('Смена врача');
    await reply.last().getByText('Начало',{exact:true}).waitFor();
    await page.evaluate(()=>mock.employee='4');
    await page.waitForFunction(()=>!document.querySelector('#sqns-omega-assistant').shadowRoot.querySelector('.panel').classList.contains('open'));
    assert.equal(await reply.count(),0);
    await dock.click();assert.equal(await reply.count(),0);
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.querySelector('#sqns-omega-assistant').shadowRoot.querySelector('.panel').classList.contains('open'));
    console.log('AC3 Chromium PASS');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
