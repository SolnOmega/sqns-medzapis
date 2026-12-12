// Run with node test-schedule-color.cjs. No Google or SQNS account involved.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const storage = new Map();
const context = vm.createContext({
  location:{origin:'https://example.invalid'}, document:{addEventListener(){}},
  window:{addEventListener(){}}, GM_getValue:(k,d)=>storage.get(k) ?? d,
  GM_setValue:(k,v)=>storage.set(k,structuredClone(v)),
  localStorage:{getItem(){return null}}, crypto:require('node:crypto').webcrypto,
});
function run(file, suffix='') {
  return vm.runInContext(fs.readFileSync(__dirname+'/'+file,'utf8')+suffix,context);
}
const direct = run('gcal-direct.js',';SQNS_GCAL_DIRECT');
run('sched.js');
const schedule=context.SQNSMZ_SCHED;
const {UI,normCfg}=schedule._test;
UI.cals=[{id:'test',name:'Test',color:'#abcdef'}];
let rev;
for (const [color,expected] of [['11','#d50000'],['10','#0b8043'],['','#abcdef']]) {
  const cfg=normCfg({cals:{test:{color}}});
  const result=direct.saveConfig('clinic',{},cfg,rev);
  assert.equal(result.ok,true);
  rev=result.rev;
  UI.cfg=normCfg(direct.getConfig('clinic',{}).data);
  assert.equal(schedule.ticketCalendars()[0].color,expected);
}
assert.equal(direct.saveConfig('clinic',{},UI.cfg,'old').code,'conflict');
