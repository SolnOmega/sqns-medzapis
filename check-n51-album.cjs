const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const origin='https://app2.sqns.ru',paths=[];
let click,patient=null;
function album(pid,date){
 return {pid,name:'Test '+pid,patient:{full:'Test '+pid},cases:[{id:'one',title:'Test',teeth:[pid]}],
 photos:[{id:'p',caseId:'one',date,view:true,ext:'jpg',section:'before',teeth:[pid]},
 {id:'r',caseId:'one',type:'xray',date:pid==='11'?'2026-12-30':'2026-12-03',view:true,ext:'jpg',section:'process',teeth:[pid]}]};
}
const albums=[album('11','2026-12-05'),album('12','2026-12-15')];
const noop=()=>{},element={addEventListener:noop,classList:{add:noop,remove:noop}};
const W={querySelector:s=>s==='.md'||s==='#sh'?element:null,querySelectorAll:s=>s==='[data-a]'?[{addEventListener:(k,fn)=>click=fn}]:[]};
const shadow={getElementById:id=>id==='w'?W:null,addEventListener:noop};
const document={body:{appendChild:noop,contains:()=>true},createElement:()=>({attachShadow:()=>shadow})};
const window={addEventListener:(k,fn)=>{if(k==='message')window.receive=fn;},
 postMessage:m=>{
  paths.push(m.path||m.op);
  const data=m.op==='hello'?{configured:true,v:'1.0.6'}:m.op==='nasRecent'?JSON.stringify({albums}):m.as==='text'?JSON.stringify(albums[0]):null;
  window.receive({origin,source:window,data:{sqnsph:'a',id:m.id,ok:true,request:m.operation,source:'NAS',data}});
 }};
const ctx=vm.createContext({window,location:{origin},document,crypto:require('node:crypto').webcrypto,console,URL,TextEncoder,TextDecoder,Blob,setTimeout,clearTimeout});
vm.runInContext(fs.readFileSync(__dirname+'/photos.js','utf8'),ctx);
const api=ctx.SQNSMZ_PHOTOS;
const tap=(a,props={},pid)=>click({stopPropagation:noop,currentTarget:{dataset:{a,...props},closest:()=>pid?{dataset:{pid}}:null}});
(async()=>{
 api.init({ctx:()=>patient});
 await api.openAlbum();
 assert.match(W.innerHTML,/data-pid="12" data-key="12:one" open/);
 assert.doesNotMatch(W.innerHTML,/data-a="talbum"/);
 assert.match(W.innerHTML,/p12\/thumb\/p.jpg/);
 await tap('kind',{k:'xray'});
 assert.match(W.innerHTML,/data-pid="11" data-key="11:one" open/);
 await tap('showfilter');
 assert.match(W.innerHTML,/data-ft="12"/);
 await tap('close');
 patient={pid:'11',patient:{name:'First'},visits:[]};
 await api.openAlbum();
 assert.match(W.innerHTML,/data-a="talbum" class="on"/);
 await tap('trecent');
 await tap('lb',{id:'p'},'12');
 assert(paths.includes('p12/view/p.jpg'));
 await tap('dl',{id:'p'});
 assert(paths.includes('p12/orig/p.jpg'));
 await tap('lbclose');
 await tap('talbum');
 assert.match(W.innerHTML,/Фото · First/);
 assert.match(W.innerHTML,/p11\/thumb\/p.jpg/);
 assert.equal(api._test.UI.pid,'11');
 console.log('N5.1 album UI logic PASS');
})().catch(err=>{console.error(err);process.exitCode=1;});
