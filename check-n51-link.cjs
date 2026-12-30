const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const crypto=require('node:crypto'), origin='https://app2.sqns.ru',instance='a'.repeat(32);
const events=[],gm=new Map(),storage=new Map(Object.entries({currentOrgId:'1',currentEmployeeId:'2',currentUserId:'3'}));
const win={addEventListener:(k,f)=>{if(k==='message')events.push(f);},removeEventListener(k,f){const i=events.indexOf(f);if(i>=0)events.splice(i,1);},
 postMessage(data){setImmediate(()=>{for(const f of [...events])f({origin,source:win,data});});}};
let corrupt=false,switched=false;
function make(...files){
 const context=vm.createContext({window:win,location:{origin,hostname:'app2.sqns.ru',pathname:'/admin/'},
   localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
   document:{visibilityState:'visible',addEventListener(){}},navigator:{locks:{request:(k,f,cb)=>cb?cb(null):f()}},
   SQNS_GCAL_DIRECT:{status:()=>({mode:'clinic'}),initialize(){}},GM_getValue:(k,d)=>gm.get(k)??d,
   GM_setValue:(k,v)=>gm.set(k,v),GM_deleteValue:k=>gm.delete(k),GM_registerMenuCommand(){},
   fetch:async()=>({ok:true,json:async()=>({model:{employeeInfo:{userID:3}}})}),
   crypto:crypto.webcrypto,console,URL,AbortSignal,AbortController,atob,TextDecoder,TextEncoder,
   setTimeout:(f,n)=>setTimeout(f,n).unref(),clearTimeout,setInterval:()=>{},
   GM_xmlhttpRequest:r=>{
     const reply=v=>r.onload({status:200,responseText:JSON.stringify({ok:true,...v})});
     if(r.method==='GET')return reply({instance,lanBridge:2,service:'sqns-personal',version:1});
     const m=JSON.parse(r.data);
     assert.deepEqual(m.actor,{user:'3',employee:'2',org:'1'});
     assert.equal(m.instance,instance);
     if(m.op==='connect')return reply({state:'connected',instance});
     assert(['read','recent'].includes(m.op));
     if(switched)storage.set('currentUserId','4');
     reply({request:m.id,source:'NAS',data:'e30=',sha256:corrupt?'x':crypto.createHash('sha256').update('{}').digest('hex')});
   }});
 for(const name of files)vm.runInContext(fs.readFileSync(__dirname+'/'+name+'.js','utf8'),context);
 return context;
}
(async()=>{
 make('sqns-link','gcal-server','sqns-gcal-bridge.user');
 make('sqns-link','sqns-photo-bridge.user');
 const page=make('general-settings');
 const wait=()=>new Promise(resolve=>setTimeout(resolve,10));
 for(let i=0;i<80 && !page.SQNSMZ_GENERAL.statusHtml.includes('Сервер подключён');i++)await wait();
 assert.match(page.SQNSMZ_GENERAL.statusHtml,/Сервер подключён/);
 const photo=async(op='nasRead')=>new Promise(resolve=>{
   const f=e=>{if(e.data.sqnsph==='a'){win.removeEventListener('message',f);resolve(e.data);}};
   win.addEventListener('message',f);
   win.postMessage({sqnsph:'q',op,path:'p10/index.json',id:'1',operation:'f'.repeat(32),as:'text'});
 });
 assert.equal((await photo()).data,'{}');
 assert.equal((await photo('nasRecent')).data,'{}');
 assert.equal((await photo('nasWrite')).ok,false);
 corrupt=true;assert.match((await photo()).error,/Контрольная сумма/);
 corrupt=false;switched=true;assert.equal((await photo()).ok,false);
 console.log('N5.1 LAN handshake, photo proof, write denial and in-flight switch PASS');
})().catch(err=>{console.error(err);process.exitCode=1;});
