// node checks/ac3-button.cjs — external launcher only; no assistant actions / no network.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const engine=fs.readFileSync('engine.js','utf8'), ui=fs.readFileSync('sqns-assistant-ui.js','utf8');
assert(engine.includes('id="omega-slot" hidden><button class="omega-launch"'));
assert(engine.indexOf('id="omega-slot" hidden') < engine.indexOf('class="di dock-launch" type="button"'));
assert(engine.includes('D.classList.toggle(\'has-omega\', assistant)'));
assert(engine.includes('root.getElementById(\'omega-slot\').hidden = !assistant'));
assert(engine.includes('omega-dock-pulse 1.7s ease-in-out infinite alternate'));
assert(engine.includes('omega-dock-orbit 3.2s linear infinite'));
assert(engine.includes('[data-omega-state=busy] .omega-well::after{animation-duration:1s}'));
assert(engine.includes('M3 9v2m3-4v6m4-10v14m4-10v6m3-4v2'));
const attrs={}, values={};
let rect={left:1210,right:1280};
const slot={id:'omega-slot',hidden:false,getBoundingClientRect:()=>rect};
const node={dataset:{},parentElement:slot,style:{getPropertyValue:k=>values[k]||'',setProperty:(k,v)=>values[k]=v},getAttribute:k=>attrs[k],setAttribute:(k,v)=>attrs[k]=v};
const context=vm.createContext({document:{getElementById:()=>({shadowRoot:{querySelector:()=>node}})},innerWidth:1280,panel:{offsetWidth:560},active:null,chat:null,last:null,unread:false,opened:false});
const start=ui.indexOf('  const dock = () =>'),end=ui.indexOf('  function scrollState()',start);
vm.runInContext(ui.slice(start,end),context);
function update(changes){Object.assign(context,changes);vm.runInContext('dockState()',context);}
update({});assert.equal(node.dataset.omegaDialog,'false');assert.equal(node.dataset.omegaState,'');assert.equal(attrs['aria-label'],'Омега');assert.equal(values['--omega-shift'],'0px');
update({chat:{},last:{},active:{phase:'text'},opened:true});assert.equal(node.dataset.omegaDialog,'true');assert.equal(node.dataset.omegaState,'busy');assert.equal(attrs['aria-expanded'],'true');assert.equal(values['--omega-shift'],'-576px');
update({opened:false,active:null,unread:true});assert.equal(node.dataset.omegaDialog,'true');assert.equal(node.dataset.omegaUnread,'true');assert.equal(node.dataset.omegaState,'unread');assert.equal(values['--omega-shift'],'0px');
update({opened:true,unread:false});assert.equal(node.dataset.omegaUnread,'false');assert.equal(node.dataset.omegaDialog,'true');
update({active:{phase:'uncertain'}});assert.notEqual(node.dataset.omegaState,'busy');
rect={left:260,right:330};update({});assert.equal(values['--omega-shift'],'0px'); // header already outside panel
rect={left:400,right:470};update({innerWidth:470,panel:{offsetWidth:446}});assert.equal(values['--omega-shift'],'0px'); // narrow window
update({opened:false,active:null,chat:null,last:null,unread:false});assert.equal(node.dataset.omegaDialog,'false');
console.log('AC3 launcher PASS');
