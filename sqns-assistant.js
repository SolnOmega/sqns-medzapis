// AC2. Runs only in the privileged userscript. No page RPC or shared storage.
const SQNS_ASSISTANT = (() => {
  'use strict';
  const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
    b => b.toString(16).padStart(2,'0')).join('');
  const need = (condition, code='protocol') => { if (!condition) throw Error(code); };
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));

  const bridge=data=>unsafeWindow.SQNSMZ_WORKSPACE.bridge(JSON.stringify(data));
  const calendar=data=>unsafeWindow.SQNSMZ_SCHED.assistant(JSON.stringify(data));
  function capture(){
    try{
      const ctx=JSON.parse(bridge({op:'read'}));
      if(unsafeWindow.SQNSMZ_SCHED?.assistant)ctx.calendar=JSON.parse(calendar({op:'read'}));
      return ctx;
    }catch{return null;}
  }
  async function start() {
    const first=capture(),workspace=!!first,schedule=!!first?.calendar;
    const forms=new Map();
    const link = OMEGA_LINK, instance = link.config()?.instance, actor = await link.verify();
    const tab = id(), url = link.base+'/api/server/v1/assistant/agent';
    let ending=false, closed = false, pending = null, last = null, revision = 0;
    function check() {
      if (!actor || !instance || !link.valid(actor,instance)) closed = true;
      need(!closed,'changed_actor');
    }
    // Same local endpoint and actor as the text stream. GM can deliver the
    // reader before the HTTP status. T3 validates every binary frame.
    async function audio(op,key,id,signal){
      check();
      const body={tab,task,request:key.request,revision:key.revision,id};
      const command={op,task,body};
      if(op!=='audio')return send(command,null,true);
      const headers={'Content-Type':'application/json','X-Omega-Bridge':'2','X-Omega-Answer':'1'};
      if(workspace)headers['X-Omega-Screen']='1';
      if(schedule)headers['X-Omega-Schedule']=headers['X-Omega-Tasks']='1';
      return new Promise((resolve,reject)=>{
        let handle,reader,failure='';
        function fail(code){
          if(failure)return;
          failure=code;
          reject(Error(code));
          reader?.cancel().catch(()=>{});
        }
        function read(r){
          if(signal.aborted || failure)return;
          if(r.finalUrl && r.finalUrl!==url)return fail('redirect');
          if(r.status && r.status!==200)return fail('http_'+r.status);
          if(reader || !r.response?.getReader)return;
          try{reader=r.response.getReader();}catch{return fail('no_stream');}
          resolve({async read(){
            check();
            let part;
            try{part=await reader.read();}catch{throw Error(failure||'read');}
            if(failure)throw Error(failure);
            check();return part;
          },failure:()=>failure,cancel:()=>reader.cancel()});
        }
        if(signal.aborted)return fail('abort');
        handle=GM_xmlhttpRequest({url,method:'POST',anonymous:true,redirect:'error',headers,
          data:JSON.stringify({origin:location.origin,actor,instance,tab,command}),
          responseType:'stream',fetch:true,onloadstart:read,onreadystatechange:read,
          onload:r=>{read(r);if(!reader)fail('no_stream');},
          onabort:()=>fail('abort'),onerror:()=>fail('network'),ontimeout:()=>fail('timeout')});
        signal.addEventListener('abort',()=>{fail('abort');handle?.abort();},{once:true});
      });
    }
    async function send(command, stream, verified=false) {
      check();
      if (!verified && command.op !== 'start') {
        need(await link.verify(),'no_access');
        check();
      }
      const headers = {'Content-Type':'application/json','X-Omega-Bridge':'2','X-Omega-Answer':'1'};
      if(schedule)headers['X-Omega-Tasks']='1';
      if(schedule)headers['X-Omega-Schedule']='1';
      if(workspace)headers['X-Omega-Screen']='1';
      if(stream?.audio)Object.assign(headers,{'X-Omega-Audio':'3','X-Omega-TTS':tab,'X-Omega-TTS-Mode':'dialogue'});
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
                if(event.kind==='answer_start' && stream.audio)SQNS_TTS.stream(stream.audio,stream.turn.key);
                if (event.kind==='end') {
                  need(event.status===200,'end_'+event.status);
                  stream.end(batch);
                  finish(event.value);
                  reader.releaseLock();
                  return;
                }
                if (event.kind==='navigate' && workspace)await navigate(stream.turn,event);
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
    async function navigate(turn,event) {
      const key={...turn.key,token:event.token}, target=event.target;
      let sent=false;
      const live=()=>{
        check();
        need(!ending && pending===turn && !turn.stopping,'changed');
        need(!document.hidden,'hidden');
      };
      try{
        live();
        if(schedule && event.action==='notifications'){
          need(target?.panel==='feed','target');
          const ready=await send({...key,op:'screen_ready'});
          live();
          need(ready.ok && ready.remaining_ms>0,'timeout');
          need(SQNS_TASKS_UI.fromChat(null,actor,instance),'declined');
          sent=true;
          need((await send({...key,op:'screen_ack',confirmed:true,target})).ok);
          return;
        }
        if(schedule && ['calendar','booking'].includes(event.action)){
          const old=turn.old, booking=event.action==='booking';
          function same(){
            live();
            const ctx=capture();
            need(old?.employee===[actor.employee,actor.user,actor.org].join('/') &&
              ctx?.employee===old.employee && ctx.hidden===old.hidden && ctx.revision===old.revision &&
              !ctx.busy && ctx.section!=='loading','changed');
          }
          same();
          const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key.token));
          const reqId='ac5-'+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
          const args={target,old:old.calendar,reqId};
          need(await calendar({...args,op:'prepare'})==='ready','changed');
          same();
          const started=Date.now(),ready=await send({...key,op:'screen_ready'});
          same();
          need(ready.ok && ready.remaining_ms>Date.now()-started+1500,'timeout');
          need(calendar({...args,op:'run'})==='ok','changed');
          need(await link.verify(),'no_access');
          same();
          need(calendar({...args,op:'verify'})==='ok','changed');
          turn.old=capture();
          sent=true;
          if(booking)forms.set(key.token,reqId);
          need((await send({...key,op:'screen_ack',confirmed:true,target},null,true)).ok);
          return;
        }
        need(!schedule || !capture()?.calendar?.schedule,'calendar_open');
        need(event.action==='patient'||event.action==='visit' && target.visit && target.date,'target');
        const old=turn.old, args={old,target:event.action==='visit'?
          {id:target.id,visit:target.visit,date:target.date}:{id:target.id}};
        need(old && old.employee===[actor.employee,actor.user,actor.org].join('/'),'changed');
        need(bridge({op:'prepare',...args})==='ready','changed');
        live();
        const started=Date.now();
        const ready=await send({...key,op:'screen_ready'});
        live();
        const ms=ready.remaining_ms-(Date.now()-started)-1500;
        need(ready.ok && ms>0,'timeout');
        await bridge({op:'run',...args,ms});
        live();
        need(await link.verify(),'no_access');
        live();
        const now=capture();
        need(now?.card && now.patient===target.id && now.section!=='loading' &&
          (event.action!=='visit'||now.visit===target.visit && now.date===target.date),'changed');
        turn.old=now;
        sent=true;
        need((await send({...key,op:'screen_ack',confirmed:true,target},null,true)).ok);
      }catch(e){
        turn.problem=e.message;
        if(!sent && !closed)await send({...key,op:'screen_ack',confirmed:false,target}).catch(()=>{});
      }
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
        turn.result=turn.problem?{...value,screenProblem:turn.problem}:value;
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
    async function text(message,onText=()=>{},onEnd=()=>{},selection=null,old=capture(),audio=null) {
      check();
      need(!pending && !ending,'busy');
      need(typeof message==='string' && message.trim(),'empty');
      if(schedule){
        need(old?.calendar && old.employee===[actor.employee,actor.user,actor.org].join('/'),'changed');
        for(const [token,reqId] of forms){
          const {status,source}=JSON.parse(calendar({op:'outcome',reqId}));
          if(status==='open')continue;
          try{
            const r=await send({op:'manual_booking',task,token,status,source});
            if(r.status==='saved'||r.status==='cancelled_before_send')forms.delete(token);
          }catch(e){
            if(e.message!=='http_409')throw e;
            forms.delete(token);
          }
        }
        need(!pending&&!ending,'busy');
      }
      const fields=selection?.warning?{op:'exception_confirm',warning:selection.warning}:selection?{selection,followup:true}:{text:message};
      if(workspace){
        const {section,patient,visit}=old||{section:'loading',patient:'',visit:''};
        fields.view={section,patient,visit};
        if(schedule){
          const {schedule:shown,form,source}=old.calendar;
          Object.assign(fields.view,{schedule:shown,form,source});
        }
      }
      const turn=pending={old,key:{task,revision,request:id()}};
      try {
        const value=await send({...turn.key,...fields},{turn,audio,
          delta:(s,b)=>{ if (!ending && pending===turn && !turn.stopping) onText(s,b); },
          end:onEnd
        });
        return commit(turn,value);
      } catch(e) {
        check();
        if (turn.result) return turn.result;
        if (['too_large','no_access','http_400','http_401','http_403','http_409'].includes(e.message)) {
          if (pending===turn) pending=null;
          throw e;
        }
        // Never repeat a text POST. A failed receipt leaves the turn recoverable.
        const reason=/^(http_\d+|end_\d+|probe_loss|redirect|protocol|truncated|timeout|offline|no_stream)$/.test(e.message)?e.message:e.name;
        return {...await query(turn),recovered:true,recoveryReason:reason};
      }
    }
    return {text,audio, async voiceTicket(){
        need(!ending && !pending,'busy');
        const result=await send({op:'voice_ticket',task});
        check();
        need(!ending && !pending && /^[a-f0-9]{64}$/.test(result.ticket) &&
          /^[a-f0-9]{64}$/.test(result.csrf) && typeof result.model==='string');
        return {...result,tab,current:()=>!closed && !ending && link.valid(actor,instance)};
      },async decide(card,rev,accept,origin){
        need(await link.verify(),'no_access');
        check();
        need(schedule&&!pending&&!ending&&revision===rev,'stale');
        const now=capture();
        if(accept && card.from_screen){
          need(origin?.patient && now?.card && now.patient===origin.patient &&
            now.visit===origin.visit && now.section===origin.section &&
            now.employee===[actor.employee,actor.user,actor.org].join('/'),'screen_changed');
        }
        const {patient,visit,section}=now||{patient:'',visit:'',section:'loading'};
        return send({task,revision,op:'task_decision',token:card.token,accept,
          view:{patient,visit,section}},null,true);
      },async shown(warning){
        const result=await send({task,revision,request:id(),op:'exception_shown',warning,epoch:0});
        return result.ok;
      },hasPending:()=>!!pending,receipt:()=>query(pending || last),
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
  return {start,capture};
})();
