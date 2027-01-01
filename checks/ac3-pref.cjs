// node checks/ac3-pref.cjs — script bridge's existing preference whitelist.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const context=vm.createContext({location:{origin:'https://app2.sqns.ru'},TextEncoder,TextDecoder,console});
const src=fs.readFileSync('gcal-server.js','utf8').replace('return {clinical,resumeClinical,active,','return {cleanPrefValues,clinical,resumeClinical,active,');
const bridge=vm.runInContext(src+'\nSQNS_GCAL_SERVER',context);
const result=v=>JSON.parse(JSON.stringify(bridge.cleanPrefValues('assistant',v)));
for(const rate of [15,35,50,120,125,null])assert.deepEqual(result({answerDisplaySpeed:rate}),{answerDisplaySpeed:rate});
for(const rate of [true,'50',10,17,126,{}])assert.equal(bridge.cleanPrefValues('assistant',{answerDisplaySpeed:rate}),null);
assert.deepEqual(result({style:'neutral',answerDisplaySpeed:50,ttsSpeed:1.2}),{style:'neutral',answerDisplaySpeed:50});
console.log('AC3 bridge preferences PASS');
