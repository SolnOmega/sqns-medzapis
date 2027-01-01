const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync('sqns-tasks-ui.js','utf8');
const source=code.match(/  function markRelation[\s\S]*?\n  }/)[0];
const document={createElement:()=>({style:{}})};
const mark=vm.runInNewContext(source+';markRelation',{document});
for(const [relation,label] of [['sent','Вы поручили'],['received','Вам поручено'],['reminder','Напоминание'],[undefined,'']]){
  const wrapper={style:{}},children=[];
  const participant=relation==='reminder'?'':'<имя>';
  mark(wrapper,{append:x=>children.push(x)},{details:{relation,participant}});
  assert.equal(children.length,label?1:0);
  if(label)assert.equal(children[0].textContent,label+(participant?' · '+participant:''));
  assert.equal(!!wrapper.style.backgroundImage,relation==='sent');
}
assert.equal(code.match(/markRelation\(/g).length,3);
console.log('U8.2-A.2 PASS');
