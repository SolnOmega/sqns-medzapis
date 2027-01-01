// AC2. Runs only in the privileged userscript. No page RPC or shared storage.
const SQNS_ASSISTANT = (() => {
  'use strict';
  const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
    b => b.toString(16).padStart(2,'0')).join('');
  const need = (condition, code='protocol') => { if (!condition) throw Error(code); };
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));

  async function start() {
    const link = OMEGA_LINK, instance = link.config()?.instance, actor = await link.verify();
    const tab = id(), url = link.base+'/api/server/v1/assistant/agent';
    let ending=false, closed = false, pending = null, last = null, revision = 0;
    function check() {
      if (!actor || !instance || !link.valid(actor,instance)) closed = true;
      need(!closed,'changed_actor');
    }
    async function send(command, stream) {
      check();
      if (command.op !== 'start') {
        need(await link.verify(),'no_access');
        check();
      }
      const headers = {'Content-Type':'application/json','X-Omega-Bridge':'2','X-Omega-Answer':'1'};
      if (stream) Object.assign(headers,{Accept:'application/x-ndjson','X-Omega-Preview':'1','X-Omega-Text':'1'});
      const data = JSON.stringify({origin:location.origin,actor,instance,tab,command});
      need(new TextEncoder().encode(data).length <= 65536,'too_large');
      return new Promise((resolve,reject) => {
        let handle, reading=false, done=false;
        function fail(code='offline') {
          if (done) return;
          done=true;
          clearTimeout(timer);
          reject(Error(code));
          handle?.abort();
        }
        const timer=setTimeout(()=>fail('timeout'),stream?180000:15000);
        function accept(r) {
          check();
          need(!r.finalUrl || r.finalUrl===url,'redirect');
          need(r.status===200,'http_'+r.status);
        }
        function finish(value) {
          if (done) return;
          check();
          done=true;
          clearTimeout(timer);
          resolve(value);
        }
        async function read(r) {
          try {
            if (done || reading) return;
            check();
            need(!r.finalUrl || r.finalUrl===url,'redirect');
            if (r.status) accept(r);
            // GM can hand off the reader before HTTP headers are available.
            if (typeof r.response?.getReader!=='function') return;
            reading=true;
            const reader=r.response.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
            let buffer='', seq=0, part=0, batch=0;
            while (!done) {
              const chunk=await reader.read();
              if (done) return;
              check();
              need(!chunk.done,'truncated');
              batch++;
              const bytes=chunk.value;
              buffer+=typeof bytes==='string'?bytes:decoder.decode(
                Array.isArray(bytes)?Uint8Array.from(bytes):bytes,{stream:true});
              need(buffer.length<=2097152);
              let pos;
              while ((pos=buffer.indexOf('\n'))>=0) {
                const event=JSON.parse(buffer.slice(0,pos));
                buffer=buffer.slice(pos+1);
                check();
                need(['task','request','revision'].every(k=>event[k]===command[k]) && event.seq===++seq);
                if (event.kind==='end') {
                  need(event.status===200,'end_'+event.status);
                  stream.end(batch);
                  finish(event.value);
                  reader.releaseLock();
                  return;
                }
                if (event.kind==='answer_delta') {
                  need(event.part===part++ && typeof event.text==='string');
                  stream.delta(event.text,batch);
                }
              }
            }
          } catch (e) { fail(e instanceof SyntaxError?'protocol':e.message); }
        }
        handle=GM_xmlhttpRequest({url,method:'POST',anonymous:true,redirect:'error',headers,data,
          ...(stream?{responseType:'stream',fetch:true,onloadstart:read,onreadystatechange:read}:{}),
          onload(r) {
            if (stream) {
              try { accept(r); } catch(e) { fail(e.message); return; }
              if (!reading) read(r);
              if (!reading) fail('no_stream');
              return;
            }
            try { accept(r); finish(JSON.parse(r.responseText)); }
            catch(e) { fail(e instanceof SyntaxError?'protocol':e.message); }
          },
          onerror:()=>fail(),onabort:()=>fail(),ontimeout:()=>fail('timeout')});
      });
    }
    const init=await send({op:'start'});
    const task=init.task;
    need(typeof task==='string' && task && init.revision===0 && init.answer_protocol==='1');

    function commit(turn,value) {
      check();
      need(value?.task===task && value.request===turn.key.request && (value.revision===turn.key.revision+1 || (value.cancelled===true && value.revision===turn.key.revision)));
      if (pending===turn) {
        revision=value.revision;
        pending=null;
        last=turn;
        turn.result=value;
      }
      return turn.result;
    }
    async function query(turn,op='receipt') {
      need(turn,'no_turn');
      for (let n=0;n<75;n++) {
        check();
        if (turn.result && turn!==last) return turn.result;
        const value=await send({...turn.key,op});
        if (value.pending===false) {
          if (pending===turn) pending=null;
          throw Error('not_committed');
        }
        if (value.pending!==true) return commit(turn,value);
        op='receipt';
        await wait(Math.min(1500,150+n*100));
      }
      throw Error('pending');
    }
    async function text(message,onText=()=>{},onEnd=()=>{}) {
      check();
      need(!pending && !ending,'busy');
      need(typeof message==='string' && message.trim(),'empty');
      const turn=pending={key:{task,revision,request:id()}};
      try {
        const value=await send({...turn.key,text:message},{
          delta:(s,b)=>{ if (!ending && pending===turn && !turn.stopping) onText(s,b); },
          end:onEnd
        });
        return commit(turn,value);
      } catch(e) {
        check();
        if (turn.result) return turn.result;
        if (['too_large','no_access','http_400','http_403','http_409'].includes(e.message)) {
          if (pending===turn) pending=null;
          throw e;
        }
        // Never repeat a text POST. A failed receipt leaves the turn recoverable.
        const reason=/^(http_\d+|end_\d+|probe_loss|redirect|protocol|truncated|timeout|offline|no_stream)$/.test(e.message)?e.message:e.name;
        return {...await query(turn),recovered:true,recoveryReason:reason};
      }
    }
    return {text,receipt:()=>query(pending || last),
      cancel() {
        check();
        need(pending,'no_turn');
        pending.stopping=true;
        return query(pending,'cancel');
      },
      async end() {
        check();
        need(!ending,'busy');
        ending=true;
        try { need((await send({op:'end',task})).ended); }
        finally { closed=true; }
      }};
  }
  return {start};
})();

// Temporary fixed synthetic console probe. No interaction with the SQNS page.
if (location.origin==='https://app2.sqns.ru' && /^\/admin(?:\/|$)/.test(location.pathname)) {
  let running=false;
  GM_registerMenuCommand('ОМЕГА · АС2',async ()=>{
    if (running) return;
    running=true;
    let chat;
    const log=(...args)=>console.info('AC2',...args);
    try {
      chat=await SQNS_ASSISTANT.start();
      let first=0, end=0, prefix='', t=performance.now();
      const elapsed=()=>Math.round(performance.now()-t);
      const a=await chat.text('Запомни кодовое слово «Маяк». Напиши 8 предложений о море.',(s,b)=>{
        if (!first && s.trim()) { first=b; log('FIRST',elapsed(),b); }
        prefix+=s;
      },b=>{ end=b; log('END',elapsed()); });
      const live=!!first && end>first && prefix===a.text && !a.incomplete && !a.transport_error;
      log('STREAM',live,'batches',first,end,'match',prefix===a.text,'fallback',a.recoveryReason || 'none');
      if (!live) return;
      const b=await chat.text('Какое было кодовое слово? Ответь одним словом.',()=>{},()=>{
        // Lose only the final frame locally, then recover by receipt.
        throw Error('probe_loss');
      });
      log('CONTEXT',/маяк/i.test(b.text),'RECEIPT',b.recoveryReason==='probe_loss' && b.revision===a.revision+1);
      let stop;
      const c=await chat.text('Напиши длинный рассказ о море из 40 предложений.',()=>{
        if (!stop) stop=chat.cancel().catch(e=>{log('STOP_ERROR',e.message);return null;});
      });
      const stopped=await stop;
      log('CANCEL',!!stopped?.cancelled && !!c.cancelled && !!(await chat.receipt()).cancelled);
    } catch(e) { log('ERROR',e.message); }
    finally {
      if (chat) await chat.end().catch(()=>log('END failed'));
      running=false;
    }
  });
}
