"""Offline GM, real assistant transport, player and UI, fragmented T3 PCM."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
src='\n'.join((root/f).read_text() for f in ('omega-logo.js','sqns-tts.js','sqns-assistant.js','sqns-assistant-ui.js'))
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME'))
 p=b.new_page(viewport={'width':620,'height':520})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.route('**/*',lambda r:r.fulfill(body='<body></body>',content_type='text/html'))
 p.goto('https://app2.sqns.ru/admin')
 ev=p.evaluate
 ev("""()=>{
 const actor={employee:'1',user:'2',org:'3'}, OMEGA_LINK={actor:()=>actor,config:()=>({instance:'a'}),valid:()=>true,verify:async()=>actor};
 Object.assign(window,{calls:[],all:false,ended:0});
 const SQNS_GCAL_SERVER={userPreferences:async()=>({ok:true,sections:{assistant:{effective:{ttsEnabled:false,ttsVoiceOnly:!all,voiceAutoSend:false}}}})};
 const SQNS_VOICE={record:(d,h)=>{setTimeout(()=>h.ready(),10);
 return {cancel(){h.cancel()},finish(){h.final('Покажи расписание',true)}}}};
 function GM_xmlhttpRequest(r){
   const {command:c,tab}=JSON.parse(r.data);
   calls.push(c.op||r.headers['X-Omega-Audio']||'silent');
   const json=x=>r.onload({status:200,responseText:JSON.stringify(x)});
   if(c.op==='start')json({task:'test',revision:0,answer_protocol:'1'});
   else if(c.op==='audio_replay')json({id:'replay'});
   else if(c.op==='audio'){
     if(window.refused){
       r.onloadstart({status:0,response:new ReadableStream()});
       r.onreadystatechange({status:409});return;
     }
     const buf=new Uint8Array(96032),v=new DataView(buf.buffer);
     v.setUint32(0,c.body.revision);v.setUint32(8,24000);v.setUint32(12,96000);
     v.setUint32(96016,c.body.revision);v.setUint32(96020,1);
     r.onloadstart({status:0,response:new ReadableStream({start(s){
       s.enqueue(Array.from(buf.slice(0,7)));
       const w=document.body.appendChild(document.createElement('iframe')).contentWindow;
       s.enqueue(new w.Uint8Array(buf.buffer,7,9));
       s.enqueue(buf.slice(16).buffer);s.close();
     }})});
   }else if(c.op)json({ok:true});
   else{
     const {task,request,revision}=c,text='Вот ваше расписание.';
     r.onloadstart({response:new ReadableStream({start(s){
       const send=(seq,kind,x)=>s.enqueue(new TextEncoder().encode(JSON.stringify({seq,kind,task,request,revision,...x})+String.fromCharCode(10)));
       send(1,'answer_start');send(2,'answer_delta',{part:0,text});
       setTimeout(()=>{ended++;send(3,'end',{status:200,value:{task,request,revision:revision+1,text}});s.close()},500);
     }})});
   }
   return {abort(){}};
 }
 """+src.replace("return {init,hide};","return {init,hide,show};").replace("mode:'closed'","mode:'open'")+"""
 window.ui=SQNS_ASSISTANT_UI;window.tt=SQNS_TTS;ui.init();ui.show();
 }""")
 def snap(n):
  if os.getenv('SNAPS'):p.screenshot(path='/tmp/'+n+'.png')
 p.wait_for_timeout(370)
 f=p.locator('textarea');m=p.locator('.mic');t=p.locator('[data-a=tts-toggle]')
 snap('off')
 t.click()
 p.wait_for_function('tt.armed')
 def dictate():
  m.click();p.wait_for_timeout(240);m.locator('.nav-well').click();p.wait_for_timeout(100)
  assert f.input_value()=='Покажи расписание',f.input_value()
 dictate();f.fill('Покажи расписание на завтра');f.press('Enter')
 p.wait_for_function('tt.playing',timeout=2500)
 assert ev("ended===0 && calls.includes('audio')")
 p.wait_for_timeout(330);snap('sound')
 p.wait_for_function('ended===1')
 p.locator('.hide').click();assert ev('tt.playing');ev('ui.show()')
 m.click();assert not ev('tt.playing');p.keyboard.press('Escape')
 assert ev("calls.includes('audio_cancel')")
 dictate();f.fill('');f.fill('Печатный вопрос');f.press('Enter')
 p.wait_for_function('ended===2');assert ev("calls.at(-1)==='silent'")
 ev('all=true');f.fill('Ещё');f.press('Enter');p.wait_for_function('tt.playing')
 t.click();p.wait_for_function('ended===3');assert not ev('tt.armed')
 t.click();p.wait_for_function('tt.playing');assert ev("calls.includes('audio_replay')")
 t.click();ev('refused=true');t.click()
 p.wait_for_function("tt.status.includes('http_409')",timeout=2000)
 snap('error')
 assert not errors,errors
 print('AC73 PASS',ev('calls'))
