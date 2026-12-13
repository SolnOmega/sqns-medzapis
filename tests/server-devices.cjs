const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../general-settings.js'),'utf8');
const URL_LOCAL = 'https://192.168.10.2:8444', URL_EXT = 'https://outside.test';
const KEY = 'sqnsmz.serverAddresses';
const PATH = '/api/server/v1/status';
const ID = 'a'.repeat(32), OTHER = 'b'.repeat(32);
const ok = instance => ({ok:true, redirected:false, json:async()=>({ok:true,service:'sqns-personal',version:1,instance})});
const settle = () => new Promise(resolve=>setImmediate(resolve));

function testBrowser(seed) {
  const values = new Map(Object.entries(seed || {}));
  const calls = [], queue = [], listeners = {}, docListeners = {};
  const timer = new Map(); let timerId = 0;
  const document = {visibilityState:'visible', addEventListener(name,fn){docListeners[name]=fn;}};
  const context = vm.createContext({
    SQNSMZ_PRINT:{},
    crypto:require("node:crypto").webcrypto, URL, document, AbortController, AbortSignal,
    window: {addEventListener(name,fn){listeners[name]=fn;}},
    localStorage: {
      getItem:key=>values.get(key) ?? null, setItem:(key,value)=>values.set(key,value), removeItem:key=>values.delete(key),
    },
    setTimeout(cb,delay){assert.equal(delay,60000); timer.set(++timerId,cb);return timerId;},
    clearTimeout(id){timer.delete(id);},
    fetch: async (url, opts) => {
      assert.equal(opts.credentials, 'omit');
      assert.equal(opts.redirect,'error');
      assert.equal(opts.referrerPolicy,'no-referrer');
      assert.equal(opts.cache,'no-store');
      if (url.endsWith('/device')) {
        const data = JSON.parse(opts.body);
        assert.equal(opts.method,'POST');
        assert.equal(data.instance,ID);
        assert.match(data.token,/^[0-9a-f]{64}$/);
        assert.deepEqual(Object.keys(data).sort(),data.schedule ? ['instance','request','schedule','token'] : ['instance','request','token']);
        calls.push(data);
      } else assert(!opts.headers && !opts.body);
      calls.push(url);
      assert(queue.length, 'Unexpected request');
      const answer=queue.shift();
      if(answer instanceof Error) throw answer;
      return typeof answer==='function' ? answer() : answer;
    },
  });
  const control = () => ({ value:'', focused:false, disabled:false, listeners:{}, addEventListener(name,f){this.listeners[name]=f;}, focus(){this.focused=true;}});
  function mount() {
    const local=Object.assign(control(),{dataset:{address:'local'}}), external=Object.assign(control(),{dataset:{address:'external'}});
    const save=control(), connect=control(), back=control(), error={textContent:''}, fields=[local,external], controls=[local,external,save,connect];
    let saved=0, backs=0;
    const form={
      querySelectorAll: sel=>sel.startsWith('[data') ? fields : controls,
      querySelector: sel=>sel.includes('back')?back:sel.includes('connect')?connect:error,
      addEventListener(name,fn){assert.equal(name,'submit');this.submit=fn;},
    };
    general.bind({querySelector:()=>form},()=>backs++,()=>saved++);
    return {
      local,external,save,connect,error,
      update(device,externalAddress){local.value=device; external.value=externalAddress; local.listeners.input();},
      submit(button){return form.submit({submitter:button,preventDefault(){}});},
      back:()=>back.onclick(), saved:()=>saved, backs:()=>backs,
    };
  }
  vm.runInContext(source,context);
  const general=context.SQNSMZ_GENERAL;
  const badge={dataset:{}};
  general.track({host:{isConnected:true},querySelectorAll:()=>[badge]});
  return {calls,queue,values,general,badge,mount,docListeners,listeners,
    tick:()=>{const id=[...timer.keys()][0];assert(id);const cb=timer.get(id);timer.delete(id);return cb();},
    timer, document, config:()=>JSON.parse(values.get(KEY) || '{}')};
}

(async () => {
  const browser = testBrowser({'sqnsmz.doctors':'sentinel'});
  const generalMenu = browser.general.render();
  assert.match(generalMenu, /data-general-server>Сервер/);
  assert.match(generalMenu, /data-general-print>Печать/);
  assert.doesNotMatch(generalMenu, /data-server-form/);
  const serverMenu = browser.general.render('server');
  assert.match(serverMenu, /data-server-form/);
  assert.match(serverMenu, /data-address="local"/);
  assert.match(serverMenu, /data-address="external"/);
  const view=browser.mount();
  assert.match(browser.general.statusHtml, /Локальный режим/);
  assert(view.connect.disabled);
  for (const invalid of ['http://192.168.10.2:8444','https://user@host.test','https://host.test/abc',
                         'https://host.test/?','javascript:alert(1)','https://exa mple.test']) {
    view.update(invalid,'');
    await view.submit(view.connect);
    assert.match(view.error.textContent,/Укажите HTTPS/);
    assert.equal(browser.values.has(KEY),false);
  }
  view.update(' '+URL_LOCAL+'/',URL_EXT);
  await view.submit(view.save);
  assert.equal(view.saved(),1);
  assert.equal(browser.config().local,URL_LOCAL);
  assert.deepEqual(browser.calls,[]);
  assert.equal(browser.timer.size,0);

  browser.queue.push(ok(ID));
  await view.submit(view.connect);
  assert.deepEqual(browser.calls,[URL_LOCAL+PATH]);
  assert.equal(browser.config().instance,ID);
  assert.equal(browser.badge.textContent,'Сервер подключён');
  assert.equal(browser.badge.title,'Локальный адрес');
  assert.equal(browser.timer.size,1);

  browser.queue.push(new TypeError('network'),ok(ID));
  browser.tick();
  await settle();
  assert.deepEqual(browser.calls.slice(-2),[URL_LOCAL+PATH,URL_EXT+PATH]);
  assert.equal(browser.badge.title,'Внешний адрес');

  browser.queue.push(ok(OTHER));
  const old=browser.calls.length;
  await view.submit(view.connect);
  assert.equal(browser.calls.length,old+1);
  assert.match(view.error.textContent,/другая установка/);
  assert.equal(browser.badge.textContent,'Сервер недоступен');
  assert.equal(browser.config().instance,ID);

  browser.queue.push(new Error('timeout'),{ok:true,redirected:false,json:async()=>({ok:true})});
  browser.tick();
  await settle();
  assert.equal(browser.badge.textContent,'Сервер недоступен');
  assert.equal(browser.timer.size,1);

  const otherTab = browser.mount();
  otherTab.update('','');
  await otherTab.submit(otherTab.save);
  assert.equal(browser.values.has(KEY),false);
  assert.equal(browser.timer.size,0);
  assert.equal(browser.badge.textContent,'Локальный режим');
  assert.equal(browser.values.get('sqnsmz.doctors'),'sentinel');
  assert(otherTab.connect.disabled);
  const savedOnly = testBrowser({[KEY]: JSON.stringify({local:URL_LOCAL,external:URL_EXT})});
  assert.deepEqual(savedOnly.calls,[]);
  assert.equal(savedOnly.timer.size,0);
  const firstFallback = savedOnly.mount();
  savedOnly.queue.push(new TypeError('network'),ok(ID));
  await firstFallback.submit(firstFallback.connect);
  assert.equal(savedOnly.config().instance,ID);
  assert.deepEqual(savedOnly.calls,[URL_LOCAL+PATH,URL_EXT+PATH]);

  let complete;
  savedOnly.queue.push(()=>new Promise(resolve=>{complete=resolve;}));
  const waiting = firstFallback.submit(firstFallback.connect);
  const editor = savedOnly.mount();
  editor.update('','');
  await editor.submit(editor.save);
  complete(ok(ID));
  await waiting;
  assert.equal(savedOnly.values.has(KEY),false);
  assert.equal(savedOnly.badge.textContent,'Локальный режим');
  assert.equal(savedOnly.timer.size,0);
  const pilot = testBrowser();
  const panel = pilot.mount();
  panel.update(URL_LOCAL,'');
  const status = {ok:true,json:async()=>({...await ok(ID).json(),devices:true})};
  const device = state=>({ok:true,json:async()=>({code:'ABCDEF1234',state})});
  pilot.queue.push(status,device('pending'));
  await panel.submit(panel.connect);
  assert.match(pilot.badge.textContent,/Заявка · ABCDEF1234/);
  const first = pilot.calls[1];
  assert.equal(first.request,true);
  for (const [state,caption] of [['approved',/Устройство разрешено/],['unknown',/Нет доступа/]]) {
    pilot.queue.push(status,device(state));
    await pilot.tick();
    assert.match(pilot.badge.textContent,caption);
    assert.deepEqual(pilot.calls.at(-2),{...first,request:false});
  }
  const value = {dur:45,sun:false,shifts:[{from:'08:00',to:'14:00'},{from:'14:00',to:'20:00'}]};
  const response = (rev,v)=>({ok:true,json:async()=>({code:'ABCDEF1234',state:'approved',schedule:{rev,value:v}})});
  const sync = testBrowser();
  const ui = sync.mount();
  ui.update(URL_LOCAL,'');
  sync.queue.push(status,device('approved'));
  await ui.submit(ui.connect);
  sync.queue.push(status,response(ID,value));
  sync.general.scheduleDefaults({...value,cals:{hidden:'secret'},phrases:{},patient:'secret'});
  await settle();
  assert.deepEqual(sync.calls.at(-2).schedule,{rev:'',value});
  assert.equal(sync.calls.at(-2).request,false);
  const local = () => JSON.parse(JSON.stringify(sync.general.scheduleDefaults(null)));
  assert.deepEqual(local(),value);
  sync.queue.push(new Error('offline'));
  await sync.tick();
  assert.equal(sync.general.scheduleDefaults({...value,dur:15}).dur,45);
  const edit = {...value,dur:30};
  sync.general.scheduleDefaults(edit,true);
  assert.deepEqual(local(),edit);
  const newer = {...value,dur:90};
  sync.queue.push(status,response(OTHER,newer));
  await sync.tick();
  assert.deepEqual(sync.calls.at(-2).schedule,{rev:ID,value:edit});
  assert.deepEqual(local(),newer);
  assert.deepEqual(JSON.parse(sync.values.get('sqnsmz.pilotSchedule.'+ID+'.conflict')).value,edit);
  const restarted = testBrowser(Object.fromEntries(sync.values));
  assert.equal(restarted.general.scheduleDefaults(null).dur,90);
  assert(!JSON.stringify([...sync.values]).includes('secret'));
  console.log('Schedule seed, offline edits, conflict, isolation and local restart OK');
  console.log('Local-first, fallback, server mismatch, no credentials, opt-in, cancellation, and saved addresses verified');
})().catch(err=>{console.error(err); process.exitCode=1;});
