const assert=require('node:assert/strict'),fs=require('fs');
const OMEGA_LINK={base:'https://app.omega-stom.ru'};
const document=new EventTarget(),window=new EventTarget();
let stopped=0,ws,node;
const navigator={mediaDevices:{async getUserMedia(){const t={stop(){stopped++;}};return {getTracks:()=>[t],getAudioTracks:()=>[t]};}}};
class AudioContext{
  sampleRate=48000; audioWorklet={addModule:async()=>{}};
  resume(){} close(){this.state='closed';return Promise.resolve();}
  createMediaStreamSource(){return {connect(){},disconnect(){}};}
}
class AudioWorkletNode{
  constructor(){node=this;}
  disconnect(){}
  port={postMessage:s=>{assert.equal(s,'flush');node.port.onmessage({data:'flushed'});}};
}
class WebSocket{
  bufferedAmount=0; packets=[];
  constructor(url,p){assert.equal(url,'wss://app.omega-stom.ru/api/voice/stream');assert.deepEqual(p,['omega-v1','ticket']);ws=this;}
  send(v){this.packets.push(typeof v==='string'?JSON.parse(v):v.slice(0));}
  close(){this.closed=true;}
  event(v){this.onmessage({data:JSON.stringify({id:this.packets[0].id,...v})});}
}
const voice=eval(fs.readFileSync(__dirname+'/../sqns-voice.js','utf8')+'\nSQNS_VOICE');
(async()=>{
  let valid=true,final,partial,error;
  const chat={voiceTicket:async()=>({tab:'tab',csrf:'proof',ticket:'ticket',model:'test',current:()=>valid})};
  const hooks={error:e=>error=e,text:a=>partial=a.text(),final:t=>final=t};
  const tick=()=>new Promise(r=>setImmediate(r));
  const rec=voice.record(chat,hooks);
  await tick();
  node.port.onmessage({data:new Float32Array(1542)});
  ws.onopen();
  assert.equal(ws.packets[0].context,'tab');assert.equal(ws.packets[0].csrf,'proof');
  assert.equal(ws.packets[1].byteLength,1052);
  ws.event({type:'ready',protocol:2,version:1,model:'test',revision:'r',committed:0});
  ws.event({type:'partial',version:2,committed:0,tail:'да'});
  assert.equal(partial,'да');
  rec.finish();
  assert.equal(ws.packets[3].samples,514);
  ws.event({type:'final',version:3,committed:4,base:0,append:'да',start_sample:0,end_sample:514,samples:514,model:'test',revision:'r',auto_send:true});
  assert.equal(final,'да');assert.equal(error,undefined);
  voice.record(chat,hooks);await tick();ws.onopen();valid=false;
  node.port.onmessage({data:new Float32Array(1536)});
  assert.equal(error,'context'); assert(ws.closed);
  valid=true;voice.record(chat,hooks);await tick();window.dispatchEvent(new Event('pagehide'));
  assert.equal(error,'hidden'); assert(ws.closed);assert(stopped>=3);
  console.log('AC71 Node PASS');
})().catch(e=>{console.error(e);process.exit(1);});
