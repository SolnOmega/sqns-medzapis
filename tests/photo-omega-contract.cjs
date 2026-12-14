// Synthetic v1 archive for the read-only OMEGA adapter. No bridge or WebDAV.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = {window:{addEventListener(){}}, TextEncoder,Blob,console};
vm.runInNewContext(fs.readFileSync(require.resolve('../photos.js'),'utf8'),context);
const {mergeIdx,caseList,readme} = context.SQNSMZ_PHOTOS._test;
const base = {id:'a',caseId:'c',visitId:'45',date:'2026-01-02',teeth:['16'],section:'before',
  doc:'Тест А. Б.',name:'a.jpg',view:true,ext:'jpg',added:100,upd:100};
const index = mergeIdx({patient:{sqnsId:'12',full:'Тест',upd:1},
  cases:[{id:'c',title:'Тест',teeth:['16'],created:100}],
  photos:[base,{...base,id:'b',section:'after',visitId:'46',date:'2026-01-03'},
    {...base,id:'x',type:'xray'},{...base,id:'deleted'}]},
  {photos:[{...base,id:'deleted',del:true,upd:200}]});
assert.equal(caseList(index,'photo')[0].n,2);
assert.equal(caseList(index,'xray')[0].n,1);
assert.equal(caseList(index)[0].last,'2026-01-03');
assert.match(readme('12',index),/orig\/a.jpg/);
assert.doesNotMatch(readme('12',index),/orig\/deleted/);
if(process.argv.includes('--json'))console.log(JSON.stringify(index));
