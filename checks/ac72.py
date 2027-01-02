"""Chromium, synthetic voice hooks, no SQNS traffic."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
s=(Path(__file__).resolve().parents[1]/'sqns-tts.js').read_text()+'\n'+(Path(__file__).resolve().parents[1]/'sqns-assistant-ui.js').read_text()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME'))
 p=b.new_page(viewport={'width':620,'height':520})
 p.on('pageerror',lambda e: print('ERROR',e))
 p.route('**/*',lambda r:r.fulfill(body='<body></body>',content_type='text/html'))
 p.goto('https://app2.sqns.ru/admin')
 ev=p.evaluate
 ev("""()=>{const SQNS_OMEGA_LOGO='';
 Object.assign(window,{sent:[],auto:true,patient:1,starts:0,cancels:0});
 const OMEGA_LINK={actor:()=>({employee:'1'}),config:()=>({instance:'a'})};
 const SQNS_GCAL_SERVER={userPreferences:async()=>({ok:true,sections:{assistant:{effective:{voiceAutoSend:auto}}}})};
 const SQNS_ASSISTANT={capture:()=>({patient,visit:1,hidden:2}),start:async()=>({
 end:async()=>{},text:async m=>{sent.push(m);return new Promise(()=>{})},
 cancel:async()=>{cancels++;if(window.refuse)throw Error();return {text:'',cancelled:true}}})};
 const SQNS_VOICE={record:(d,h)=>{starts++;window.h=h;setTimeout(()=>h.ready(),10);
 return {cancel(){h.cancel()},finish(){if(!window.delay)h.final('Покажи расписание',!window.uncertain)}}}};
 """+s.replace("return {init,hide};","return {init,hide,show};").replace("mode:'closed'","mode:'open'")+"""
 SQNS_ASSISTANT_UI.init();SQNS_ASSISTANT_UI.show();}""")
 p.wait_for_timeout(400)
 m=p.locator('.mic');f=p.locator('textarea');mouse=p.mouse
 def snap(name):
  if os.getenv('SNAPS'):p.screenshot(path='/tmp/'+name+'.png',clip={'x':40,'y':230,'width':580,'height':290})
 def live():
  p.wait_for_timeout(60)
  ev("h.text({parts:['Покажи '],tail:'расписание на завтра',hasText:true})")
  assert f.input_value()=='Покажи расписание на завтра'
 def hold():
  m.hover();mouse.down();p.wait_for_timeout(340);live()
 def shift(dx,dy):
  a=m.bounding_box();mouse.move(a['x']+21+dx,a['y']+21+dy)
 m.click();live();p.wait_for_timeout(330);snap('lock');p.locator('.mic .nav-well').click();assert ev('sent.length')==1
 f.fill('Текст');hold();snap('hold');shift(-65,0);snap('cancel');mouse.up();assert f.input_value()=='Текст' and ev('cancels')==1
 hold();shift(58,0);snap('draft');mouse.up();assert f.input_value()=='Текст Покажи расписание'
 f.fill('');hold();shift(0,-65);mouse.up();assert p.locator('.voice-live.locked').is_visible()
 p.keyboard.press('Escape');assert f.input_value()=='' and not p.locator('.voice-live').is_visible()
 hold();ev('patient++');mouse.up();assert f.input_value()=='Покажи расписание' and ev('sent.length')==1
 f.fill('');ev('auto=false');hold();mouse.up();assert f.input_value()=='Покажи расписание'
 ev('auto=true');hold();mouse.up();assert f.input_value()=='Покажи расписание Покажи расписание'
 f.fill('');hold();mouse.up();assert ev('sent.length')==2
 n=ev('starts');ev('window.refuse=true');m.click();assert ev('starts')==n
 ev('window.refuse=false');m.click();live();p.locator('[data-a=voice-cancel-record]').click()
 assert f.input_value()=='' and ev('sent.length')==2
 ev('window.delay=true');hold();mouse.up();p.keyboard.press('Escape');ev("h.final('Поздний ответ',true);window.delay=false")
 assert f.input_value()=='' and ev('sent.length')==2
 ev('window.uncertain=true');m.click();live();p.locator('[data-a=voice-done]').click()
 assert f.input_value()=='Покажи расписание' and ev('sent.length')==2
 ev('window.uncertain=false');f.fill('');m.click();live();ev('h.error("device")');assert f.input_value()==''
 m.click();live();ev('auto=false');m.click();assert f.input_value()=='Покажи расписание' and ev('sent.length')==2
 f.fill('Черновик');m.hover();mouse.down();shift(55,0);mouse.up();assert p.locator('.confirm').is_visible()
 p.keyboard.press('Escape');f.press('Enter');assert ev('sent.at(-1)')=='Черновик'
 print('AC72 PASS')
