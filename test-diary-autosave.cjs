const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const engine = fs.readFileSync('engine.js', 'utf8');
const code = engine.slice(engine.indexOf('  function snapshot(ctx)'), engine.indexOf('  async function createDiary()'));
const section = {handle:'treatment'};
const form = {id:5};
const vf = {};
const j = {id:8,journalItems:[{section,content:'<p>Прежний текст</p>'}]};
const ctx = {sc:{},j,d:null,idx:0};
let resolveSave, scope = vf, stored = j.journalItems[0].content;
let saves = 0, toasts = [];
const env = {
  undoSnap:null, diarySaving:false, JPICK:null, isOpen:true, render(){},
  pageKey:()=>({form,vis:'5',clV:'7'}), clinicalId:value=>value ? String(value) : null,
  DIARY_MAP:{treatment:'treatment'}, LS:{set(){}}, S:{mode:'replace',duration:15},
  getCtx:()=>ctx, compose:()=>({diary:{treatment:'Текст дневника'},diags:[]}),
  positionInfo:()=>({}),timeInfo:()=>null,textToHtml:value=>'<p>'+value+'</p>',
  apply:(_,fn)=>fn(), toast:(text,kind)=>toasts.push([text,kind]),
  SVCV:()=>({visit:{
    visitForm:()=>scope,
    saveVisit(expected){
      assert.equal(expected,scope);
      const submitted = ctx.j.journalItems[0].content;
      saves++;
      return new Promise(resolve=>{resolveSave=ok=>{if(ok)stored=submitted;resolve(ok);};});
    }
  }})
};
const api = vm.runInNewContext(code + '\n({insert:doInsert,undo:doUndo})',env);
(async()=>{
  const saving = api.insert();
  assert.equal(saves,1);
  assert.equal(j.journalItems[0].content,'<p>Текст дневника</p>');
  assert.equal(stored,'<p>Прежний текст</p>');
  await api.insert();
  await api.undo();
  assert.equal(saves,1);
  ctx.j=structuredClone(j); // SQNS can reconstruct the editor after persisting.
  resolveSave(true);
  await saving;
  assert.equal(stored,'<p>Текст дневника</p>');
  assert.equal(toasts.at(-1)[1],'ok');

  const undo=api.undo();
  assert.equal(saves,2);
  assert.equal(ctx.j.journalItems[0].content,'<p>Прежний текст</p>');
  resolveSave(true);
  await undo;
  assert.equal(stored,'<p>Прежний текст</p>');

  const rejected=api.insert();
  resolveSave(false);
  await rejected;
  assert.equal(stored,'<p>Прежний текст</p>');
  assert.equal(toasts.at(-1)[1],'warn');
  assert.match(toasts.at(-1)[0],/Автосохранение не подтверждено/);
  assert.equal(saves,3);
  assert.equal(ctx.j.journalItems[0].content,'<p>Текст дневника</p>');
  console.log('diary insert and undo use SQNS save');
})().catch(error=>{console.error(error);process.exitCode=1;});
