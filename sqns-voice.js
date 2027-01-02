// AC7.1. Isolated GM scope. No page RPC, text logging or persistent microphone.
const SQNS_VOICE = (() => {
  'use strict';
  const client = {};
/* G7 v1/v2: one authenticated operation per socket; no gesture/UI dependencies. */
(function (root) {
  'use strict';
  const LIMIT = 960000;
  const encoder = new TextEncoder();
  const byteLength = value => encoder.encode(value).length;
  const fitsBody = payload => byteLength(JSON.stringify(payload)) <= 65536;
  // Pure receiver: no socket, DOM, cookie, storage or UI state.
  function assembler(id, model) {
    let version = 0, committed = 0, revision = null, terminal = false;
    const parts = [];
    let tail = '';
    function apply(event, samples, finished) {
      const bad = () => { throw new Error('protocol'); };
      if (!event || terminal || event.id !== id || event.version !== version+1 || !fitsBody(event)) bad();
      const kind = event.type;
      const keys = ['type','id','version'];
      let next = committed, append = '', nextTail = tail;
      if (kind === 'ready') {
        keys.push('protocol','model','revision','committed');
        if (revision !== null || event.protocol !== 2 || event.model !== model || typeof event.revision !== 'string') bad();
      } else if (['partial','segment','final'].includes(kind)) {
        if (revision === null) bad();
        keys.push('committed');
        if (kind === 'partial' || (kind === 'segment' && Object.hasOwn(event,'tail'))) {
          keys.push('tail');
          if (typeof event.tail !== 'string') bad();
        }
        if (kind === 'segment' || (kind === 'final' && Object.hasOwn(event,'append'))) {
          keys.push('base','append','start_sample','end_sample');
          if (event.base !== committed || typeof event.append !== 'string' || !event.append ||
              !Number.isSafeInteger(event.start_sample) || !Number.isSafeInteger(event.end_sample) ||
              event.start_sample < 0 || event.start_sample >= event.end_sample || event.end_sample > samples) bad();
          append = event.append; next += byteLength(append);
        }
        nextTail = event.tail ?? '';
        if (kind === 'final') {
          keys.push('samples','model','revision','auto_send');
          if (!finished || event.samples !== samples || event.model !== model || event.revision !== revision ||
              typeof event.auto_send !== 'boolean' || (event.auto_send && !next)) bad();
          nextTail = '';
        }
      } else if (kind === 'error') {
        keys.push('code','committed');
        if (typeof event.code !== 'string') bad();
      } else if (kind !== 'cancelled') bad();
      if (Object.keys(event).length !== keys.length || keys.some(k => !Object.hasOwn(event,k)) ||
          (keys.includes('committed') && event.committed !== next)) bad();
      // Commit only after every check succeeds.
      if (append) parts.push(append);
      committed = next; tail = nextTail; version++;
      if (kind === 'ready') revision = event.revision;
      terminal = ['final','error','cancelled'].includes(kind);
      return kind;
    }
    return {apply, parts, get tail(){return tail;}, get committed(){return committed;},
      get hasText(){return !!(committed || tail);}, stable:()=>parts.join(''),
      text:()=>parts.join('')+tail};
  }
  function open({model, credentials, ticket, current, onText, onFinal, onError, onCancel, protocol=2}) {
    const id = crypto.randomUUID();
    const uuid = Uint8Array.from(id.replaceAll('-', '').match(/../g), byte => parseInt(byte, 16));
    const url = new URL('/api/voice/stream', OMEGA_LINK.base);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url.href, ['omega-v1', ticket]);
    const assembly = protocol === 2 ? assembler(id,model) : null;
    let version = 0, revision = null, prefix = '', done = false, started = false, finishing = false;
    let seq = 0, samples = 0, queued = [], queuedBytes = 0;
    // Temporary numeric diagnostics only, no text, account, UUID or audio.
    const diagnostic = (() => { try { return root.localStorage.getItem('omegaVoiceG51') === '1'; } catch { return false; } })();
    const clock = () => root.performance.now();
    const t0 = diagnostic ? clock() : 0;
    let firstPCM = null, firstText = null, stopAt = null, previousVisible = null;
    let count = 0, domMs = 0, rafMs = 0, rafCount = 0;
    const report = outcome => {
      if (!diagnostic) return;
      console.info('VOICE_G51_PWA', JSON.stringify({model,outcome,first_ms:firstText===null?null:Math.round(firstText-t0),
        pcm_first_ms:firstText===null||firstPCM===null?null:Math.round(firstText-firstPCM),
        finish_ms:stopAt===null?null:Math.round(clock()-stopAt),updates:count,
        dom_mean_ms:count?domMs/count:null,raf_mean_ms:rafCount?rafMs/rafCount:null}));
      previousVisible = null;
    };
    let timer = setTimeout(() => fail('connection'), 10000);

    function close() {
      done = true;
      clearTimeout(timer);
      for (const packet of queued) if (packet instanceof ArrayBuffer) new Uint8Array(packet).fill(0);
      queued = []; queuedBytes = 0;
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      socket.close();
    }
    function fail(code) {
      if (done) return;
      const valid = current();
      const saved = valid && code !== 'context' ? (assembly ? assembly.stable() : prefix) : '';
      report('error'); close();
      onError(valid ? code : 'context', saved);
    }
    function send(data) {
      if (done) return;
      if (!current()) { fail('context'); return; }
      const size = typeof data === 'string' ? data.length : data.byteLength;
      if (queuedBytes + socket.bufferedAmount + size > LIMIT) { fail('busy'); return; }
      try {
        if (started) socket.send(data);
        else { queued.push(data); queuedBytes += size; }
      } catch { fail('connection'); }
    }
    socket.onopen = () => {
      if (!current()) { fail('context'); return; }
      try {
        socket.send(JSON.stringify({type:'start', id, model, ...credentials, ...(protocol===2?{protocol:2}:{})}));
        started = true;
        clearTimeout(timer);
        timer = null;
        const pending = queued;
        queued = []; queuedBytes = 0;
        for (const packet of pending) {
          if (!done) send(packet);
          if (packet instanceof ArrayBuffer) new Uint8Array(packet).fill(0);
        }
        if (finishing && !done) timer = setTimeout(() => fail('timeout'), 75000);
      } catch { fail('connection'); }
    };
    socket.onmessage = ({data}) => {
      if (done) return;
      if (!current()) { fail('context'); return; }
      let event;
      try { event = JSON.parse(data); } catch { fail('connection'); return; }
      if (typeof data !== 'string' || byteLength(data)>65536) { fail('connection'); return; }
      if (assembly) {
        let kind;
        try { kind = assembly.apply(event,samples,finishing && started); }
        catch { fail('connection'); return; }
        if (kind === 'ready') return;
        if (kind === 'partial' || kind === 'segment') {
          const received=diagnostic?clock():0;
          if (diagnostic && firstText===null && assembly.hasText) firstText=received;
          onText(null,null,assembly);
          if (diagnostic) {
            count++; domMs+=clock()-received;
            if (root.requestAnimationFrame) root.requestAnimationFrame(() => { rafCount++; rafMs+=clock()-received; });
          }
          return;
        }
        if (kind==='final') { const text=assembly.stable(); report('final'); close(); onFinal(text,event.auto_send); return; }
        if (kind==='error') { fail(event.code); return; }
        if (kind==='cancelled') { report('cancelled'); close(); onCancel(); return; }
      }
      if (!event || event.id !== id || event.version !== version + 1) { fail('connection'); return; }
      version++;
      const extendsPrefix = value => typeof value === 'string' &&
        (!prefix || value === prefix || value.startsWith(prefix + ' '));
      switch (event.type) {
        case 'ready':
          if (revision !== null || (event.protocol ?? 1)!==1 || event.model !== model || typeof event.revision !== 'string') break;
          revision = event.revision; return;
        case 'partial':
        case 'segment':
          if (revision === null || !extendsPrefix(event.prefix) || typeof event.tail !== 'string' ||
              (event.type === 'partial' && event.prefix !== prefix)) break;
          prefix = event.prefix;
          if (diagnostic) {
            const visible = [prefix,event.tail].filter(Boolean).join(' ');
            if (visible !== previousVisible) {
              previousVisible=visible;
              const received=clock();
              if (firstText===null && visible.trim()) firstText=received;
              onText(prefix,event.tail);
              count++; domMs+=clock()-received;
              if (root.requestAnimationFrame) root.requestAnimationFrame(() => { rafCount++; rafMs+=clock()-received; });
              return;
            }
          }
          onText(prefix, event.tail); return;
        case 'final':
          if (!finishing || !started || revision === null || event.model !== model || event.revision !== revision ||
              !extendsPrefix(event.text) || typeof event.auto_send !== 'boolean') break;
          report("final"); close(); onFinal(event.text, event.auto_send); return;
        case 'error':
          fail(typeof event.code === 'string' ? event.code : 'connection'); return;
        case 'cancelled':
          report('cancelled'); close(); onCancel(); return;
      }
      fail('connection');
    };
    socket.onerror = socket.onclose = () => fail('connection');
    return {
      audio(pcm) {
        if (done || finishing) return;
        if (diagnostic && firstPCM===null) firstPCM=clock();
        const count = pcm.byteLength / 2;
        if (!Number.isInteger(count) || count < 1 || count > 512) { fail('connection'); return; }
        const packet = new ArrayBuffer(28 + pcm.byteLength);
        const bytes = new Uint8Array(packet), view = new DataView(packet);
        bytes.set(uuid); view.setUint32(16, seq++); view.setBigUint64(20, BigInt(samples));
        bytes.set(pcm, 28); samples += count;
        send(packet);
        if (started || done) bytes.fill(0);
      },
      finish() {
        if (done || finishing) return;
        finishing = true;
        if (diagnostic) stopAt=clock();
        send(JSON.stringify({type:'finish', id, last:seq-1, samples}));
        if (started && !done) {
          clearTimeout(timer);
          timer = setTimeout(() => fail('timeout'), 75000);
        }
      },
      cancel() {
        if (done) return;
        if (started) { try { socket.send(JSON.stringify({type:'cancel', id})); } catch {} }
        report("cancelled"); close();
      },
    };
  }

  // Weighted continuous 16 kHz sample windows. Flush the fractional final
  // window and the short packet without waiting for more microphone input.
  function pcm(rate, emit) {
    const bytes = new Uint8Array(1024), view = new DataView(bytes.buffer);
    const step = rate / 16000;
    let remaining = step, sum = 0, length = 0, stopped = false;
    function write(value) {
      value = Math.max(-1, Math.min(1, value));
      view.setInt16(length, Math.round(value * (value < 0 ? 32768 : 32767)), true);
      length += 2;
      if (length === bytes.length) { emit(bytes); length = 0; bytes.fill(0); }
    }
    return {
      push(samples) {
        if (stopped) return;
        for (const sample of samples) {
          let weight = 1;
          while (weight > 1e-8 && !stopped) {
            const take = Math.min(weight, remaining);
            sum += sample * take; weight -= take; remaining -= take;
            if (remaining <= 1e-8) {
              write(sum / step); remaining = step; sum = 0;
            }
          }
        }
      },
      flush() {
        if (stopped) return;
        if (step - remaining > 1e-8) write(sum / (step - remaining));
        if (!stopped && length) emit(bytes.subarray(0, length));
        this.clear();
      },
      clear() { stopped = true; bytes.fill(0); sum = 0; length = 0; },
    };
  }
  root.OmegaVoiceStream = {open, pcm, assembler, fitsBody};
})(client);

  const processor = function () {
class OmegaVoiceCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.chunkSize = Math.round(sampleRate * (options?.processorOptions?.streaming ? .032 : 1 / 12));
    this.samples = new Float32Array(this.chunkSize);
    this.length = 0;
    this.stopped = false;
    this.port.onmessage = ({data}) => {
      if (data !== 'flush' || this.stopped) return;
      this.stopped = true;
      if (this.length) {
        const tail = this.samples.slice(0, this.length);
        this.port.postMessage(tail, [tail.buffer]);
      }
      this.length = 0;
      this.port.postMessage('flushed');
    };
  }

  process(inputs) {
    if (this.stopped) return true;
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (let offset = 0; offset < channel.length;) {
      const count = Math.min(channel.length - offset, this.samples.length - this.length);
      this.samples.set(channel.subarray(offset, offset + count), this.length);
      this.length += count;
      offset += count;
      if (this.length === this.samples.length) {
        this.port.postMessage(this.samples, [this.samples.buffer]);
        this.samples = new Float32Array(this.chunkSize);
        this.length = 0;
      }
    }
    return true;
  }
}

registerProcessor('omega-voice-capture', OmegaVoiceCapture);

  };
  let active=false;
  function record(dialogue, hooks) {
    if (active || document.hidden) throw Error('busy');
    const ctx=new AudioContext();
    active=true;
    let input,node,stream,pcm,grant,watch,flushTimer,source,done=false,stopping=false,started=false;
    const valid=()=>!done && !document.hidden && (!grant || grant.current());
    function release(){
      if(input) { for(const t of input.getTracks()) { t.onended=null; t.stop(); } input=null; }
      source?.disconnect();
      node?.disconnect();
      if(node) node.port.onmessage=null;
      if(ctx.state!=='closed') ctx.close().catch(()=>{});
    }
    function end(kind,...args){
      if(done) return;
      done=true; active=false;
      clearInterval(watch); clearTimeout(flushTimer);
      document.removeEventListener('visibilitychange',hidden);
      window.removeEventListener('pagehide',hidden);
      release();
      stream?.cancel();
      hooks[kind]?.(...args);
    }
    const hidden=()=>end('error','hidden');
    const fail=code=>end('error',code);
    document.addEventListener('visibilitychange',hidden);
    window.addEventListener('pagehide',hidden);
    watch=setInterval(()=>{if(!valid()) fail('context');},250);
    async function begin(){
      const blob=new Blob(['(',processor.toString(),')();'],{type:'text/javascript'});
      const url=URL.createObjectURL(blob);
      try {
        await Promise.all([ctx.resume(),ctx.audioWorklet.addModule(url),
          navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}})
            .then(m=>{
              if(done) {m.getTracks().forEach(t=>t.stop());return;}
              input=m;
              m.getAudioTracks()[0].onended=()=>fail('device');
            })]);
      } finally { URL.revokeObjectURL(url); }
      if(!valid()) return fail('context');
      grant=await dialogue.voiceTicket();
      if(!valid()) return fail('context');
      stream=client.OmegaVoiceStream.open({model:grant.model,ticket:grant.ticket,
        credentials:{context:grant.tab,csrf:grant.csrf}, current:valid,
        onText:(_a,_b,assembly)=>hooks.text?.(assembly),
        onFinal:(text,auto)=>end('final',text,auto),onCancel:()=>end('cancel'),onError:fail});
      pcm=client.OmegaVoiceStream.pcm(ctx.sampleRate,data=>stream.audio(data));
      source=ctx.createMediaStreamSource(input);
      node=new AudioWorkletNode(ctx,'omega-voice-capture',{numberOfOutputs:0,processorOptions:{streaming:true}});
      node.port.onmessage=({data})=>{
        if(!valid()) return fail('context');
        if(data==='flushed'){
          clearTimeout(flushTimer);
          pcm.flush(); release(); stream.finish();
        } else pcm.push(data);
      };
      node.onprocessorerror=()=>fail('processor');
      source.connect(node);
      started=true;
      hooks.ready?.();
    }
    begin().catch(e=>fail(/^(http_\d+|busy|no_access|changed_actor|protocol)$/.test(e.message)?e.message:e.name));
    return {cancel:()=>end('cancel'),finish(){
      if(done || stopping) return;
      if(!started) return end('cancel');
      stopping=true;
      flushTimer=setTimeout(()=>fail('flush'),2000);
      node.port.postMessage('flush');
    }};
  }

  async function probe(){
    if(active || !confirm('Проверка микрофона ОМЕГИ. После разрешения доступа произнесите «Омега, проверка связи, один два три». Запись длится 6 секунд. Команда не будет выполнена.')) return;
    let chat,updates=0,live=0,recording=false,timeout,stop;
    let result;
    try {
      chat=await SQNS_ASSISTANT.start();
      result=await new Promise((resolve,reject)=>{
        const rec=record(chat,{
          ready(){recording=true;stop=setTimeout(()=>{recording=false;rec.finish();},6000);},
          text(a){updates++;if(recording && a.hasText) live++;},
          final(text){resolve(text.trim()?'FINAL':'EMPTY');},
          error(code){resolve('ERROR '+(/^[a-zA-Z0-9_-]{1,40}$/.test(code)?code:'unknown'));},
          cancel(){resolve('CANCEL');}
        });
        timeout=setTimeout(()=>rec.cancel(),90000);
      });
    } catch(e){result='ERROR '+(/^http_\d+$/.test(e.message)?e.message:e.name);}
    finally {
      clearTimeout(timeout); clearTimeout(stop);
      if(chat) await chat.end().catch(()=>{});
    }
    const report='AC71 '+result+' updates='+updates+' live='+live;
    GM_setClipboard(report,'text');
    alert(report+'\nРезультат скопирован.');
  }
  return {record,probe};
})();
