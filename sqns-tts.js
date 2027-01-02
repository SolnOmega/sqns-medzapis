/* Ephemeral, per-tab audio. No audio or admission IDs in history/storage. */
const SQNS_TTS = (() => {
  'use strict';
  let context, gain, armed = false, generation = 0, current, activeTicket, status = '';


  const sources = new Set();
  function notify(value) {
    status = value;
    window.dispatchEvent(new Event('omega-tts-state'));
  }
  function cancel(ticket) {
    if(ticket.route) void ticket.route('audio_cancel',ticket.key,ticket.id).catch(()=>{});
  }
  function stop(expected) {
    if (expected && expected.generation !== generation) return;
    generation++;
    playing = opening = waiting = false;
    current?.abort();
    current = null;
    const ticket = activeTicket; activeTicket = null;
    if (gain) gain.gain.value = 0;
    for (const node of sources) {
      try { node.stop(); } catch {}
      node.disconnect();
    }
    sources.clear();
    if (ticket) cancel(ticket);
    notify('');
  }
  function disable() { armed = false; stop(); }
  let warned = false, playing = false, opening = false, waiting = false;
  function warn() {
    if (warned) return;
    warned = true;
    window.dispatchEvent(new CustomEvent('omega-sound-notice',{detail:
      'Синтезированный голос ИИ. Ответ могут услышать окружающие.'}));
  }
  async function enable(once=false) {
    const version = generation;
    opening = true;
    warn();
    notify('');
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!context || context.state === 'closed') {
        context = new Audio();
        gain = context.createGain();
        gain.connect(context.destination);
        context.addEventListener?.('statechange',()=>{
          if (current && context.state !== 'running') disable();
        });
      }
      await context.resume();
      if (version !== generation) return false;
      opening = false;
      const ok = context.state === 'running' && !document.hidden;
      armed = ok && !once;
      notify(ok ? '' : 'Нажмите для включения звука');
      return ok;
    } catch {
      if (version === generation) { disable(); notify('Звук недоступен'); }
      return false;
    }
  }
  function begin(route) {
    stop();
    if (!armed || document.hidden || context?.state !== 'running') return null;
    waiting=true; notify('Озвучка…');
    return makeTicket(route);
  }
  function makeTicket(route) {
    const start = performance.now();
    return {generation,route,elapsed:()=>Math.round(performance.now()-start),
      stats:{publicMs:null,pcmMs:null,playingMs:null,serverGeneratedMs:null,endedMs:null,scheduled:0,played:0,gapMs:0}};
  }
  async function replay(value,route) {
    disable();
    const ticket = makeTicket(route);
    ticket.key = value;
    if (!await enable(true) || ticket.generation !== generation) return;
    const ctrl = current = new AbortController();
    notify('Озвучка…');
    try {
      const {id} = await route('audio_replay',value);
      if (!id) throw Error();
      if (current !== ctrl || document.hidden) { cancel({...ticket,id}); return; }
      return play({...ticket,id,once:true},value);
    } catch {
      if (current === ctrl) { stop(); notify('Этот ответ уже недоступен для озвучки'); }
    }
  }
  function stream(ticket,value) {
    const id="live";ticket.key=value;
    if (ticket.used) return;
    // Stop can precede answer_start while the model is still using tools.
    if (ticket.generation !== generation || !armed || document.hidden) {
      cancel({...ticket,id});
      return;
    }
    waiting=false;
    ticket.used = true;
    void play({...ticket,id},value);
  }
  function finish(ticket) {
    if(ticket && !ticket.used && ticket.generation===generation)stop();
  }
  async function play(t,value) {
    const ctrl = current = new AbortController();
    activeTicket = t;
    const alive = () => current === ctrl && generation === t.generation && (armed || t.once) && !document.hidden &&
      context.state === 'running' && !ctrl.signal.aborted;
    gain.gain.value = 1;
    notify('Озвучка…');
    let primer;
    function releasePrimer() {
      if (!primer) return;
      try { primer.stop(); } catch {}
      primer.disconnect();
      primer = null;
    }
    ctrl.signal.addEventListener('abort',releasePrimer,{once:true});
    let reader, seq = 0, end = 0, complete = false, draining = false;
    const drain = async () => {
      while (alive() && sources.size) await new Promise(resolve=>setTimeout(resolve,30));
    };
    try {
      // Start rendering while the first phrase is being synthesized. Never wait
      // for silence to finish, or count this node against the two speech slots.
      try {
        primer = context.createBufferSource();
        primer.buffer = context.createBuffer(1,128,context.sampleRate);
        primer.loop = true;
        primer.connect(gain);
        primer.start();
        primer.stop(context.currentTime+10);
      } catch { releasePrimer(); }
      const glitches = () => {
        try {
          const n = (context.playbackStats ?? context.playoutStats)?.underrunEvents;
          return Number.isSafeInteger(n) ? n : null;
        } catch { return null; }
      };
      let baseline;
      reader = await t.route('audio',value,t.id,ctrl.signal);
      if(!alive())throw Error();
      // Incremental fixed-size reads, including headers split across network chunks.
      let chunk = new Uint8Array();
      async function take(size) {
        const out = new Uint8Array(size);
        for (let i=0;i<size;) {
          if (!chunk.length) {
            draining = true;
            const result = await reader.read();
            if (result.done) throw Error('eof');
            draining = false;
            // GM may wrap buffers in another JS realm. Preserve offset and length.
            const v=result.value;
            if(ArrayBuffer.isView(v))chunk=new Uint8Array(v.buffer,v.byteOffset,v.byteLength);
            else if(Array.isArray(v))chunk=Uint8Array.from(v);
            else if(Object.prototype.toString.call(v)==='[object ArrayBuffer]')chunk=new Uint8Array(v);
            else throw Error(typeof v==='string'?'string':'binary');
          }
          if (!alive()) throw Error();
          const n = Math.min(chunk.length,size-i);
          out.set(chunk.subarray(0,n),i);
          chunk = chunk.subarray(n);
          i += n;
        }
        return new DataView(out.buffer);
      }
      while (alive()) {
        const head = await take(16);
        const rev = head.getUint32(0), order = head.getUint32(4), rate = head.getUint32(8), bytes = head.getUint32(12);
        if (rev !== value.revision || order !== seq) throw Error('frame');
        if (!bytes) {
          if (rate || chunk.length) {
            draining = rate===2;
            throw Error(rate===1 ? 'revoked' : rate===2 ? 'ct' : 'frame');
          }
          complete = true;
          break;
        }
        if (![24000,44100].includes(rate) || bytes%2 || bytes>rate*60) throw Error('pcm');
        // Keep at most one scheduled phrase in front of the currently audible phrase.
        while (sources.size >= 2 && alive()) await new Promise(resolve=>setTimeout(resolve,30));
        if (!alive()) return;
        const pcm = await take(bytes);
        if (!alive()) return;
        t.stats.pcmMs ??= t.elapsed();
        const buffer = context.createBuffer(1,bytes/2,rate);
        const channel = buffer.getChannelData(0);
        for (let i=0;i<channel.length;i++) channel[i] = pcm.getInt16(i*2,true)/32768;
        if (!seq) {
          const limit = Math.min(channel.length,3*rate);
          let clipped = 0;
          for (let i=0;i<limit;i++) if (Math.abs(channel[i]) >= 32767/32768) clipped++;
          baseline = glitches();
          Object.assign(t.stats,{firstRate:rate,contextRate:context.sampleRate,
            firstDurationMs:Math.round(buffer.duration*1000),clipped,
            outputMs:Math.round((context.outputLatency || 0)*1000),underruns:null});
        } else if (seq===1) t.stats.secondMs = t.elapsed();
        // Suppress discontinuities at clip edges without trimming or overlapping speech.
        const ramp = Math.min(Math.round(rate*0.003), Math.floor(channel.length/2));
        for (let i=0;i<ramp;i++) {
          channel[i] *= i/ramp;
          channel[channel.length-1-i] *= i/ramp;
        }
        const node = context.createBufferSource();
        node.buffer = buffer;
        node.connect(gain);
        sources.add(node);
        node.onended = () => {
          sources.delete(node);
          node.disconnect();
          if (alive()) {
            if (!sources.size) { playing=false; notify(status); }
            if (!t.stats.played) {
              const n = glitches();
              if (baseline!=null && n!=null) t.stats.underruns = Math.max(0,n-baseline);
            }
            t.stats.played++;
            t.stats.endedMs = t.elapsed();
          }
        };
        // Lead time is for a fresh start only. A queued phrase can still
        // meet its deadline with less than 20 ms left on the previous one.
        const now = context.currentTime;
        const at = end > now ? end : now+0.02;
        if (seq===1) t.stats.firstGapMs = Math.round((at-end)*1000);
        if (seq && at > end+0.001) t.stats.gapMs += Math.round((at-end)*1000);
        node.start(at); end = at+buffer.duration;
        releasePrimer();
        if (!playing) {
          // Observe the output clock crossing the first non-silent sample.
          const offset = channel.findIndex(x=>Math.abs(x)>0.0001);
          const first = at+Math.max(0,offset)/rate;
          const observe = () => {
            if (!alive()) return;
            const stamp = context.getOutputTimestamp?.();
            const output = stamp?.contextTime || context.currentTime-(context.outputLatency || 0);
            if (output >= first) {
              if (sources.has(node)) { playing=true; t.stats.playingMs ??= t.elapsed(); notify(status); }
            }
            else setTimeout(observe,10);
          };
          observe();
        }
        t.stats.scheduled = ++seq;
      }
      if (!complete) return;
      await drain();
      if (alive()) {
        t.stats.result = 'ok';
        notify('');
      }
    } catch (error) {
      if (draining) await drain();
      if (alive()) {
        t.stats.result = draining ? 'incomplete' : error.message==='revoked' ? 'revoked' : 'error';
        stop(t);
        const code=reader?.failure?.() || error?.message;
        const reason=/^(http_[1-5][0-9]{2}|redirect|network|timeout|no_stream|read|binary|string|frame|eof|revoked|ct|pcm|changed_actor)$/.test(code)
          ? code : 'player';
        t.stats.reason=reason;
        notify('Ответ доступен текстом · T3 '+reason+' / '+seq);
      }
    } finally {
      releasePrimer();
      console.info('OMEGA T3',JSON.stringify({result:'stopped',...t.stats}));
      if (reader) reader.cancel().catch(()=>{});
      if (current === ctrl) {
        if (!alive()) stop();
        else {current = null; activeTicket = null; playing=false; notify('');}
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden) stop();});
  window.addEventListener('pagehide',disable);
  return {enable,disable,stop,begin,stream,finish,
    resumePending() {
      if (opening && context && context.state !== 'running' && !document.hidden) {
        try { void context.resume().catch(()=>{}); } catch {}
      }
    },
    replay,get busy(){return !!current || opening || waiting;},get playing(){return playing;},

    get running(){return armed && context?.state==='running';},
    get armed(){return armed;},get status(){return status;}};
})();
