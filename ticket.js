/* Талоны следующего визита. Размер рабочей области 52 × 34 мм, 8 точек/мм. */
(() => {
  'use strict';
  const key = 'sqnsmz.ticket.settings';
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
  const clean = s => String(s || '').trim().replace(/\s+/g, ' ');
  const patients = () => globalThis.SQNSMZ_PATIENTS;
  let loading;
  function refreshCalendars() {
    if(!loading) loading=globalThis.SQNSMZ_SCHED.loadTicketCalendars().then(items=>{
      localStorage.setItem('sqnsmz.ticket.calendars',JSON.stringify({items:items.map(({id,name,emp})=>({id,name,emp}))}));
    }).finally(()=>{loading=null;});
    return loading;
  }
  function doctors() {
    const list = globalThis.SQNSMZ_DOCTORS.list();
    const live = globalThis.SQNSMZ_SCHED?.ticketCalendars() || [];
    const calendars = live.length ? live.map(({id, name, emp}) => ({id, name, emp})) : read('sqnsmz.ticket.calendars').items || [];
    if (live.length) localStorage.setItem('sqnsmz.ticket.calendars', JSON.stringify({items:calendars}));
    const rows = calendars.map(c => ({key:'cal:'+c.id, eid:String(c.emp || ''), name:list.find(d => d.eid === String(c.emp))?.fio || c.name}));
    for (const d of list) if (!rows.some(r => r.eid === d.eid)) rows.push({key:'doc:'+d.eid, eid:d.eid, name:d.fio || d.name});
    return rows;
  }
  function greeting(p) {
    if (!p) return '';
    const name = clean([p.fn, p.pn].filter(Boolean).join(' ') || clean(p.full).split(' ').slice(1).join(' '));
    if (!name) return '';
    const g = clean(p.gender?.name || p.gender).toLowerCase();
    const prefix = /^(м|мужской|мужчина|male|m)$/.test(g) ? 'Уважаемый ' : /^(ж|женский|женщина|female|f)$/.test(g) ? 'Уважаемая ' : '';
    return prefix ? prefix + name + '!' : name + ',';
  }
  function contacts(cfg) { return cfg.phoneOn ? [clean(cfg.phone),clean(cfg.extra)].filter(Boolean).join('  ·  ') : ''; }
  function raster(date, patient, doctor, cfg) {
    const canvas = document.createElement('canvas');
    canvas.width = 416; canvas.height = 272;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white'; ctx.fillRect(0,0,416,272);
    ctx.fillStyle = 'black'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const rows = [];
    function add(value, size, bold) {
      if (!value) return;
      rows.push({value, size, weight:bold ? 700 : 400});
    }
    add(greeting(patient),28,false);
    add('Ваш следующий визит',30,false);
    const weekday = date.toLocaleDateString('ru-RU',{weekday:'long'});
    add(weekday[0].toUpperCase()+weekday.slice(1),46,true);
    add(date.toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}).replace(/\s*г\.$/,''),50,true);
    add(date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}),84,true);
    if (doctor && visible(cfg,doctor)) add('Врач: '+doctor.name,29,false);
    add(contacts(cfg),26,false);
    let line = '';
    ctx.font = '22px Arial';
    for (const word of clean(cfg.note).split(' ')) {
      if (line && ctx.measureText(line+' '+word).width > 408) { add(line,22,false); line = ''; }
      line = clean(line+' '+word);
    }
    add(line,22,false);
    // Fit ink bounds, including descenders. A width-limited row leaves height for the others.
    function layout(scale) {
      const dateRows=rows.filter(r=>r.weight===700 && r.size!==84);
      ctx.font='700 100px Arial';
      const dateLimit=Math.min(...dateRows.map(r=>Math.floor(40800/ctx.measureText(r.value).width)));
      return rows.map(r => {
        let size = Math.max(16,Math.min(Math.round(r.size*scale),r.weight===400 ? Math.floor(dateLimit*0.72) : r.size===84 ? Math.round(dateLimit*1.8) : dateLimit)), m;
        while (true) {
          ctx.font = r.weight+' '+size+'px Arial';
          m = ctx.measureText(r.value);
          if (Math.max(m.width,m.actualBoundingBoxLeft+m.actualBoundingBoxRight)<=408) break;
          if (--size<16) throw Error('Строка не помещается на этикетке: '+r.value);
        }
        return {value:r.value,font:ctx.font,top:m.actualBoundingBoxAscent,bottom:m.actualBoundingBoxDescent};
      });
    }
    const gap = 6;
    const height = arr => arr.reduce((n,r)=>n+r.top+r.bottom,0)+(arr.length-1)*gap;
    ctx.textBaseline='alphabetic';
    let lo=0, hi=4, fitted=layout(0);
    if (height(fitted)>268) throw Error('Сократите завершающий текст.');
    for(let i=0;i<12;i++){
      const mid=(lo+hi)/2, trial=layout(mid);
      if(height(trial)<=268){lo=mid; fitted=trial;} else hi=mid;
    }
    let y=(272-height(fitted))/2;
    for(const r of fitted){
      ctx.font=r.font;
      ctx.fillText(r.value,208,y+r.top);
      y+=r.top+r.bottom+gap;
    }
    const rgba = ctx.getImageData(0,0,416,272).data;
    const bits = new Uint8Array(14144);
    for (let i=0;i<416*272;i++) if (rgba[i*4]<150) bits[i>>3] |= 128>>(i%8);
    return btoa(String.fromCharCode(...bits));
  }
  function visible(cfg,d) { return (cfg.show?.[d.key] ?? cfg.show?.['doc:'+d.eid]) !== false; }
  let pending = false;
  async function print(a) {
    if (pending) return;
    pending = true;
    try {
      const bridge = globalThis.SQNSMZ_TICKET_BRIDGE;
      if (!bridge) throw Error('Обновите мост и его скрипт Tampermonkey для печати талонов.');
      const date = new Date(a.s);
      if (!Number.isFinite(date.getTime())) throw Error('Выберите дату и время.');
      let patient = a.selected;
      if (!patient && a.patientId) {
        const current = patients().ident();
        if (String(current?.id) === String(a.patientId)) patient = current;
        else {
          const name = clean(a.patient);
          const found = name ? await patients().find(name.split(' ')[0]) : [];
          patient = found.find(p => String(p.id) === String(a.patientId)) || (name ? {full:name} : null);
        }
      }
      const doctor = a.doctor || (a.cal && (doctors().find(d=>d.key==='cal:'+a.cal) || {key:'cal:'+a.cal,name:a.calName}));
      bridge.print(raster(date,patient,doctor,read(key)));
    } catch (e) { alert(e.message); } finally { pending = false; }
  }
  let showPanel, closePanel, page, manual, resume;
  function screen(html,footer) {
    const body=document.createElement('div'), foot=document.createElement('div');
    body.innerHTML=html; foot.innerHTML=footer; foot.style.display='contents';
    return {body,foot};
  }
  function mount(panel) {
    if (!page) return;
    panel.querySelector('.body').append(page.body);
    panel.querySelector('.ft').append(page.foot);
  }
  function leave() {
    page=null; manual=null;
    const back=resume; resume=null; if(back) back();
  }
  function back() {
    if(resume) {closePanel();return;}
    page=manual; showPanel();
  }
  const row=(label,input)=>'<div class="pr-sg"><label>'+label+'</label><div>'+input+'</div></div>';
  const section=(title,html)=>'<div class="sec"><h2>'+title+'</h2><div class="card">'+html+'</div></div>';
  function settings(onReturn) {
    if(typeof onReturn==='function') resume=onReturn;
    const cfg=read(key);
    page=screen('<div class="sec"><button class="link" id="back">← Назад</button></div>'+
      section('Печатать ФИО врача','<div id="docs"></div><div class="hint" id="status"></div>')+
      section('Контакты','<label><input id="on" type="checkbox"> Печатать контакты</label>'+row('Телефон','<input type="text" id="phone" maxlength="24">')+row('Дополнительно','<input type="text" id="extra" maxlength="24" placeholder="Второй номер или Telegram">'))+
      section('Завершающая строка','<input type="text" id="note" maxlength="75">')+
      section('Логотип','<div class="pr-logo"><div class="pr-lb" id="preview"></div><div><button class="pr-btn" id="upload">Загрузить…</button> <button class="link" id="inherit">Из настроек печати</button><input hidden id="image" type="file" accept="image/png,image/jpeg"><div class="hint" id="logo"></div></div></div>')+
      '<output role="alert"></output>','<span style="flex:1"></span><button class="btn pri main" style="flex:none">Сохранить</button>');
    const {body,foot}=page;
    body.querySelector('#back').onclick=back;
    body.querySelector('#upload').onclick=()=>body.querySelector('#image').click();
    const get = id=>body.querySelector('#'+id);
    let logo = cfg.logo || '';
    const describe = () => {
      const inherited=globalThis.SQNSMZ_PRINT?.getSet().logo || '';
      const src=logo || inherited;
      get('preview').replaceChildren(); if(src){const img=new Image();img.src=src;get('preview').append(img);} else get('preview').textContent='логотип';
      get('logo').textContent = logo ? 'Выбран отдельный логотип' : inherited ? 'Используется логотип печати' : 'Логотип не задан';};
    describe();
    get('inherit').onclick=()=>{logo='';get('image').value='';describe();};
    get('image').onchange=async()=>{
      const file=get('image').files[0]; if(!file) return;
      const save=foot.querySelector('button.main'); save.disabled=true;
      try {
        const image=await createImageBitmap(file), canvas=document.createElement('canvas');
        const ratio=Math.min(1,400/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*ratio)); canvas.height=Math.max(1,Math.round(image.height*ratio));
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height); image.close();
        logo=canvas.toDataURL(); describe();
      } catch {body.querySelector('output').textContent='Не удалось прочитать изображение';}
      finally {save.disabled=false;}
    };
    const edits=new Map();
    function drawDocs() {
    get('docs').replaceChildren();
    for (const doc of doctors()) {
      const label = document.createElement('label'), box = document.createElement('input');
      box.type='checkbox'; box.checked=edits.get(doc.key) ?? edits.get('doc:'+doc.eid) ?? visible(cfg,doc); box.onchange=()=>edits.set(doc.key,box.checked);label.style.display='block'; box.dataset.key=doc.key;
      label.append(box,' '+doc.name); get('docs').append(label);
    }
    }
    drawDocs();
    get('status').textContent='Обновляем список календарей…';
    refreshCalendars().then(()=>{drawDocs();get('status').textContent='';},()=>{get('status').textContent='Календарь недоступен. Показаны сохранённые календари и врачи этого ПК.';});
    get('on').checked=!!cfg.phoneOn;
    for (const k of ['phone','extra','note']) get(k).value=cfg[k] || '';
    foot.querySelector('button.main').onclick=async ()=>{
      try {
        const next={...cfg,logo,show:{...cfg.show},phoneOn:get('on').checked};
        for (const k of ['phone','extra','note']) next[k]=clean(get(k).value);
        for (const box of get('docs').querySelectorAll('input')) next.show[box.dataset.key]=box.checked;
        const ctx=document.createElement('canvas').getContext('2d'); ctx.font='20px Arial';
        if (ctx.measureText(contacts({...next,phoneOn:true})).width>408) throw Error('Сократите дополнительный контакт: строка слишком широкая.');
        raster(new Date(),{fn:'Имя',pn:'Отчество'},{key:'sample',name:'Фамилия Имя Отчество'},next);
        await globalThis.SQNSMZ_SCHED?.syncTicket?.(next);
        localStorage.setItem(key,JSON.stringify(next)); back();
      } catch(e) { body.querySelector('output').textContent=e.message; }
    };
    showPanel();
  }

  function open() {
    manual=page=screen(section('Пациент', '<input type="text" id="patient" placeholder="Поиск по ФИО или телефону" autocomplete="off"><button class="link" id="clear">Без пациента</button><div class="plist results"></div>')+
      section('Следующий визит',row('Врач','<select><option value="">Без врача</option></select>')+row('Дата','<input type="date" required> <button class="link" id="today">Сегодня</button> <button class="link" id="tomorrow">Завтра</button>')+row('Время','<input type="time" required>')),
      '<button class="btn sec2" id="settings">⚙ Настройки талонов</button><span style="flex:1"></span><button class="btn pri main" style="flex:none">Печать</button>');
    const {body,foot}=page;
    const q=s=>body.querySelector(s)||foot.querySelector(s), field=q('#patient'), results=q('.results'), day=q('[type=date]'), time=q('[type=time]');
    let selected=patients().ident(), seq=0, timer;
    field.value=selected?.full || '';
    q('#clear').onclick=()=>{seq++; clearTimeout(timer); selected=null; field.value=''; results.replaceChildren(); field.focus();};
    field.oninput=()=>{
      selected=null; results.replaceChildren(); clearTimeout(timer);
      const n=++seq, term=field.value.trim();
      if(term.length<2) return;
      timer=setTimeout(async()=>{
        try {
          const list=await patients().find(term);
          if(n!==seq || manual?.body!==body) return;
          for(const p of list) {
            const b=document.createElement('button'), name=clean([p.ln,p.fn,p.pn].join(' ')) || p.full;
            b.className='prow'; b.textContent=[name,p.birth].filter(Boolean).join(' · ');
            b.onclick=()=>{selected=p; field.value=name; results.replaceChildren();}; results.append(b);
          }
          if(!list.length) results.textContent='Пациент не найден';
        } catch { if(n===seq) results.textContent='Не удалось загрузить список пациентов'; }
      },200);
    };
    let rows=doctors(); const active=globalThis.SQNSMZ_DOCTORS.current()?.doc?.eid;
    for(const doc of rows) q('select').add(new Option(doc.name,doc.key));
    q('select').value=rows.find(r=>r.eid===String(active))?.key || '';
    let userChoice=false; q('select').onchange=()=>{userChoice=true;};
    refreshCalendars().then(()=>{
      const select=q('select'), prev=rows.find(r=>r.key===select.value);
      rows=doctors(); select.replaceChildren(new Option('Без врача',''));
      for(const doc of rows) select.add(new Option(doc.name,doc.key));
      select.value=rows.find(r=>r.key===prev?.key)?.key || rows.find(r=>r.eid && r.eid===(prev?.eid || (!userChoice && String(active))))?.key || '';
    }).catch(()=>{});
    function setDay(offset) {const dt=new Date(); dt.setDate(dt.getDate()+offset); day.value=[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-');}
    setDay(0); q('#today').onclick=()=>setDay(0); q('#tomorrow').onclick=()=>setDay(1);
    q('#settings').onclick=()=>{settings();};
    q('.main').onclick=()=>{
      if(!day.reportValidity() || !time.reportValidity()) return;
      if(field.value.trim() && !selected) {field.setCustomValidity('Выберите пациента из списка или нажмите «Без пациента».'); field.reportValidity();field.setCustomValidity('');return;}
      print({s:day.value+'T'+time.value,selected,doctor:rows.find(r=>r.key===q('select').value)});
    };
    showPanel();
  }
  globalThis.SQNSMZ_TICKET={open,settings,print,mount,leave,isMounted:panel=>!!page && panel.contains(page.body),init(show,close){showPanel=show;closePanel=close;}};
})();
