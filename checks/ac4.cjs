// CHROMIUM=/usr/bin/chromium node checks/ac4.cjs
// AC4 patient cards, actual page adapter and transport, synthetic GM and real Chromium UI/DOM. No SQNS data.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:840}});
    page.setDefaultTimeout(4000);
    page.on('pageerror',e=>console.error('page error',e.message));
    await page.route('https://app2.sqns.ru/admin/**',route=>route.fulfill({contentType:'text/html',body:'<button id="outside">Рабочий экран</button><div id="sqns-medzapis"></div>'}));
    await page.goto('https://app2.sqns.ru/admin/clientInfo');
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
      Object.assign(localStorage,{currentEmployeeId:'1',currentUserId:'2',currentOrgId:'3'});
      window.unsafeWindow=window;
      const slot=document.body.appendChild(document.createElement('main'));
      const controller={
        editModel(type,id){
          mock.opens=(mock.opens||0)+1;
          slot.innerHTML='<a href="#caseHistory">История</a><div ng-controller="CaseHistory"><div ng-controller="VisitFormController">Визит</div></div>';
          const make=(key,day)=>({id:key,date:'2026-12-'+day,clientInfoID:id,visitItems:[]});
          const v=make(42,22);
          const card={getClientInfo:()=>({id}),close:()=>slot.replaceChildren()};
          const ch={caseHistory:{visits:[v]},selectedVisit:v,selectedVisitID:42,pageEnd:false,
            $apply:fn=>fn(),clickAddVisit(){},clickLoadMore(){this.caseHistory.visits.push(make(41,21));this.pageEnd=true;},
            clickSelectVisit(row){this.selectedVisit=row;this.selectedVisitID=row.id;if(!mock.stale)editor.form=row;}};
          const editor={form:v};
          slot.querySelector('a').sc=card;slot.querySelector('div').sc=ch;slot.querySelector('div div').sc=editor;
        }
      };
      window.angular={element:el=>({scope:()=>el.sc,injector:()=>({get:()=>controller})}),equals:(a,b)=>a===b};
      window.GM_xmlhttpRequest=o=>{
        const {tab,command:c}=JSON.parse(o.data);
        mock.posts.push(c);
        const respond=v=>o.onload({status:200,responseText:JSON.stringify(v)});
        if(c.op==='start')return respond({task:tab,revision:0,answer_protocol:'1'});
        if(c.op==='screen_ready')return respond({ok:true,remaining_ms:44000});
        if(c.op==='screen_ack'){mock.finish(c.confirmed);return respond({ok:true});}
        if(o.headers['X-Omega-Screen']!=='1')throw Error('missing workspace');
        const stream=new ReadableStream({start(controller){
          let seq=0;
          const frame=(kind,fields)=>controller.enqueue(new TextEncoder().encode(JSON.stringify({...c,seq:++seq,kind,...fields})+'\n'));
          const end=fields=>{
            frame('end',{status:200,value:{...c,text:'',revision:c.revision+1,...fields}});controller.close();
          };
          frame('open',{});
          if(!c.selection)return end({cards:[{kind:'list',title:'Пациенты',source:'find_patients',selectable:true,ref:'r',
            rows:['Иванов Олег','Иванов Сергей'].map((title,index)=>({id:'opt'+index,index,title,fields:[{label:'Карта',value:index+3}]}))}]});
          mock.finish=confirmed=>end({navigation:{confirmed,minimized:confirmed}});
          frame('navigate',{action:'patient',token:'abc',target:{id:'11',full:'Иванов Сергей'},minimize:true});
        }});
        o.onloadstart({status:200,response:stream});o.onload({status:200});
      };
    });
    for(const name of ['templates.js','patients.js','sqns-workspace.js','engine.js','sqns-assistant.js','omega-logo.js','sqns-assistant-ui.js']){
      const src=fs.readFileSync(name,'utf8').replace('  start();\n  setInterval(start, 2000);','');
      await page.addScriptTag({content:src});
    }
    await page.evaluate(()=>SQNS_ASSISTANT_UI.init());
    const host=page.locator('#sqns-omega-assistant');
    await page.locator('#sqns-medzapis [data-dk=assistant]').click();
    await host.locator('textarea').fill('Открой Иванова');
    await host.locator('textarea').press('Enter');
    await host.locator('.patient-choice').nth(1).click();
    await page.waitForFunction(()=>mock.posts.some(x=>x.op==='screen_ack'));
    const posts=await page.evaluate(()=>mock.posts);
    assert.deepEqual(posts.map(x=>x.op||x.selection?.id||x.text),['start','Открой Иванова','opt1','screen_ready','screen_ack']);
    assert.equal(posts.at(-1).confirmed,true);
    await page.waitForFunction(()=>!document.querySelector('#sqns-omega-assistant').shadowRoot.querySelector('.panel').classList.contains('open'));
    await page.evaluate(async()=>{
      const w=SQNSMZ_WORKSPACE;
      const expect=(condition,msg)=>{if(!condition)throw Error(msg);};
      const rejects=async(p,why)=>{try{await p;}catch(e){if(e.message===why)return;throw e;}throw Error(why);};
      const start=w.getContext();
      expect(start.visit==='42','actual editor');
      const now=await w.openVisit('11','41','2026-12-21');
      expect(now.visit==='41' && w.getVisits().complete,'pagination');
      expect(!w.verifyContext(start),'revision');
      await rejects(Promise.resolve().then(()=>w.openPatient('13',start)),'changed');
      const editor=document.querySelector('[ng-controller=VisitFormController]');
      editor.classList.add('ng-dirty');
      window.confirm=()=>false;
      await rejects(Promise.resolve().then(()=>w.openPatient('13')),'declined');
      expect(mock.opens===1,'decline');
      window.confirm=()=>true;
      expect((await w.openPatient('13')).patient==='13','accepted');
      const before=w.getContext();
      localStorage.currentEmployeeId='4';
      expect(!w.verifyContext(before),'employee');
      localStorage.currentEmployeeId='1';
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      await rejects(Promise.resolve().then(()=>w.openPatient('11')),'hidden');
      delete document.hidden;
      expect(mock.opens===2,'no repeats');
      mock.stale=true;
      const args={target:{id:'13',visit:'41'},old:w.getContext()};
      w.bridge(JSON.stringify({...args,op:'prepare'}));
      await rejects(w.bridge(JSON.stringify({...args,op:'run',ms:220})),'timeout');
      expect(w.getContext().section==='loading','stale editor');
    });
    console.log('AC4 Chromium PASS');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
