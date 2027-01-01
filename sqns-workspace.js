// AC4. Page-side, per document. No model, server credentials or privileged callbacks.
globalThis.SQNSMZ_createWorkspace = function createWorkspace(api) {
  'use strict';
  const patients=api.patients, listeners=new Set();
  const validId=x=>typeof x==='string' && /^[1-9]\d{0,13}$/.test(x);
  const actor=()=>['currentEmployeeId','currentUserId','currentOrgId'].map(k=>localStorage.getItem(k)||'').join('/');
  let revision=0, signature='', active=null, input=0, hidden=0;
  const fail=reason=>{throw Error(reason);};
  function snapshot() {
    const screen=api.screen(), employee=actor();
    const key=JSON.stringify([employee,screen.section,screen.patient,screen.visit,screen.card]);
    if(key!==signature){
      signature=key;revision++;
      for(const listener of listeners)queueMicrotask(()=>listener(getContext()));
    }
    return {...screen,employee,revision,hidden};
  }
  function getContext() {return {...snapshot(),dirty:!!api.dirty(),busy:!!api.busy()};}
  function verifyContext(old) {
    const now=snapshot();
    return !!old && old.employee===now.employee && old.revision===now.revision && now.section!=='loading';
  }
  const visible=old=>!document.hidden && old.hidden===hidden;
  function check(old) {
    if(!old)fail('changed');
    if(!visible(old))fail('hidden');
    if(!verifyContext(old) || !/^\d+\/\d+\/\d+$/.test(old.employee))fail('changed');
    if(api.busy() || active)fail('busy');
  }
  function matches(s,t){
    return s.card && s.patient===t.id && s.section!=='loading' &&
      (!t.visit || s.visit===t.visit && s.section==='visit' && (!t.date || s.date===t.date));
  }
  function prepare(t,old){
    check(old);
    if(!validId(t.id) || (t.visit!==undefined && !validId(t.visit)))fail('target');
    const risk=!matches(snapshot(),t) && api.dirty();
    if(risk && !window.confirm('Есть несохранённые изменения. При переходе они могут пропасть.\nПродолжить переход?'))fail('declined');
    check(old);
    return {old,t,input,risk};
  }
  async function execute(plan,ms=40000) {
    const {old,t}=plan;
    check(old);
    if(matches(snapshot(),t))return snapshot();
    if(input!==plan.input || (!plan.risk && api.dirty()))fail('edited');
    const deadline=Date.now()+Math.max(0,Math.min(ms,40000));
    active=plan;
    function guard(){
      if(active!==plan || old.employee!==actor() || input!==plan.input || api.busy())fail('changed');
      if(!visible(old))fail('hidden');
      if(Date.now()>=deadline)fail('timeout');
    }
    async function until(fn){
      while(true){
        guard();
        const value=fn();
        if(value)return value;
        await new Promise(resolve=>setTimeout(resolve,100));
      }
    }
    try{
      guard();
      if(!old.card || old.patient!==t.id){
        const opened=await patients.openCard(t.id,{toast(){}},phase=>{
          guard();
          const c=snapshot();
          if(phase==='close' && c.revision!==old.revision)fail('changed');
          if(phase==='open' && c.card && c.patient!==t.id)fail('changed');
          if(phase==='wait' && c.card && c.patient && c.patient!==t.id && c.patient!==old.patient)fail('changed');
        });
        if(!opened)fail('card');
      }
      const atCard=()=>{
        const c=snapshot();
        if(!c.card || c.section!=='loading' && c.patient!==t.id || String(patients.current()?.id)!==t.id)fail('changed');
        return c;
      };
      guard();
      atCard();
      if(t.visit){
        api.history();
        const ch=await until(()=>{atCard();return api.historyReady(t.id);});
        const start=api.selected(ch);
        const still=()=>{
          guard();atCard();
          if(api.historyReady(t.id)!==ch || api.selected(ch)!==start)fail('changed');
        };
        let row;
        while(true){
          still();
          const rows=api.rows(ch);
          row=rows.find(v=>v.id===t.visit);
          if(row)break;
          if(ch.pageEnd!==false || !ch.clickLoadMore)fail('missing');
          const count=ch.caseHistory.visits.length;
          api.more(ch);
          await until(()=>{still();return ch.caseHistory.visits.length>count || ch.pageEnd===true;});
        }
        if(row.owner && row.owner!==t.id || t.date && row.date && row.date!==t.date)fail('target');
        still();
        if(start!==t.visit){
          if(!plan.risk && api.dirty())fail('edited');
          api.select(ch,row.raw);
        }
        await until(()=>{
          const selected=api.selected(ch);
          if(selected && selected!==start && selected!==t.visit)fail('changed');
          return matches(atCard(),t);
        });
      }
      await until(()=>matches(atCard(),t));
      return snapshot();
    } finally {active=null;}
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hidden++;});
  document.addEventListener('input',e=>{if(e.isTrusted && api.editor(e))input++;},true);
  document.addEventListener('pointerdown',e=>{
    if(active && e.isTrusted && !e.target.closest?.('#sqns-omega-assistant, [role=dialog], .modal, .ui-dialog'))input++;
  },true);
  window.addEventListener('storage',e=>{
    if(!e.key || ['currentEmployeeId','currentUserId','currentOrgId','sqnsmz.doctorTick'].includes(e.key)){
      input++;revision++;snapshot();
    }
  });
  // Only strings cross the userscript boundary. No page-initiated GM requests.
  let pending=null;
  function bridge(command){
    const {op,old,target,ms}=JSON.parse(command);
    if(op==='read')return JSON.stringify(getContext());
    if(op==='prepare'){
      pending=prepare(target,old);
      return 'ready';
    }
    if(op==='run'){
      const plan=pending;pending=null;
      if(!plan || JSON.stringify(plan.t)!==JSON.stringify(target) || plan.old.revision!==old.revision)fail('changed');
      return execute(plan,ms).then(JSON.stringify);
    }
    fail('target');
  }
  return Object.freeze({getContext,verifyContext,bridge,refresh:snapshot,
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
    findPatients:(q,signal)=>patients.find(q,signal),
    cardPatient(old){
      const p=patients.current();
      if(!verifyContext(old)||!old.card||!validId(old.patient)||String(p?.id)!==old.patient)return null;
      return {id:old.patient,full:p.full||p.name,name:p.name||p.full};
    },
    async visitPage(old,more=false){
      check(old);
      if(!old.card||!validId(old.patient))fail('changed');
      const ready=()=>api.historyReady(old.patient);
      let ch=ready();
      if(!ch){
        if(api.dirty()&&!window.confirm('Открыть историю визитов? Несохранённые изменения могут пропасть.'))fail('declined');
        check(old);
        api.history();
      }
      const count=ch?.caseHistory.visits.length;
      const loading=more&&ch&&ch.pageEnd===false&&ch.clickLoadMore;
      if(loading)api.more(ch);
      for(let i=0;i<100;i++){
        check(old);
        const current=ready();
        if(current&&(!loading||current===ch&&(current.caseHistory.visits.length>count||current.pageEnd===true))){
          const items=api.rows(current).filter(v=>validId(v.id)&&v.date&&(!v.owner||v.owner===old.patient))
            .map(v=>({id:v.id,date:v.date,...api.visitLabel(v.raw)}));
          return {items,more:current.pageEnd===false&&!!current.clickLoadMore};
        }
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      fail('timeout');
    },
    getVisits(old=getContext()){
      if(!verifyContext(old))fail('changed');
      const ch=api.historyReady(old.patient);
      return {items:ch?api.rows(ch).filter(v=>v.id && (!v.owner || v.owner===old.patient)).map(({id,date})=>({id,date})):[],
              complete:ch?.pageEnd===true};
    },
    canNavigate(old){check(old);return {dirty:!!api.dirty()};},
    openPatient(id,old=getContext()){return execute(prepare({id},old));},
    openVisit(id,visit,date,old=getContext()){return execute(prepare({id,visit,date},old));}
  });
};
