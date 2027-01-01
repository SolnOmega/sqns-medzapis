// Render the production task cards in Chromium. No external data or live calls.
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:590,height:860}});
  const source=fs.readFileSync('sqns-assistant-ui.js','utf8');
  await page.addScriptTag({content:source.replace('  return {init,hide};','  return {CSS,taskCards};')});
  await page.evaluate(()=>{
    document.body.innerHTML='<main class="panel open"><div class="thread"><div class="user">Создай задачу по этому пациенту — проверить снимки завтра</div><div class="answer"><span class="author">Омега</span><div class="cards"></div></div></div></main>';
    const style=document.createElement('style');style.textContent=SQNS_ASSISTANT_UI.CSS;document.head.append(style);
    const cards=document.querySelector('.cards');
    SQNS_ASSISTANT_UI.taskCards({cards},{task_cards:[
      {token:'1',kind:'Задача',category:'КТ',title:'Проверить снимки',patient:'Иванов Иван Иванович',assignee:'Я',due:'2027-01-03'},
      {token:'2',kind:'Напоминание',mode:'reminder',title:'Позвонить в лабораторию',due:'2027-01-02 14:30'},
      {id:'3',label:'Проверить снимки · Иванов Иван Иванович · 2027-01-03'}
    ]});
  });
  assert.equal(await page.locator('.omega-proposal').count(),3);
  assert.equal(await page.locator('.op-time b').innerText(),'14:30');
  assert.equal(await page.locator('.op-head svg').count(),3);
  assert.equal(await page.locator('.op-buttons button').count(),6);
  for(const width of [590,360]){
    await page.setViewportSize({width,height:860});
    await page.waitForTimeout(330);
    assert(await page.locator('.omega-proposal').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth)));
    if(process.env.PREVIEW)await page.screenshot({path:process.env.PREVIEW+width+'.png'});
  }
  console.log('AC6.1 Chromium PASS');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
