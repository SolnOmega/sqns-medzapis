/* Талоны следующего визита. Размер рабочей области 52 × 34 мм, 8 точек/мм. */
(() => {
  'use strict';
  const key = 'sqnsmz.ticket.settings';
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
  const clean = s => String(s || '').trim().replace(/\s+/g, ' ');
  const patients = () => globalThis.SQNSMZ_PATIENTS;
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
    add(greeting(patient),23,false);
    add('Ваш следующий визит',25,true);
    add(date.toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'}),24,false);
    add(date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}),58,true);
    if (doctor && visible(cfg,doctor)) add('Врач: '+doctor.name,23,false);
    add(contacts(cfg),22,false);
    const note = clean(cfg.note);
    if (note) {
      ctx.font = '20px Arial';
      let line = '';
      for (const word of note.split(' ')) {
        if (line && ctx.measureText(line+' '+word).width > 408) { add(line,20,false); line = ''; }
        line = clean(line+' '+word);
      }
      add(line,20,false);
    }
    for (const row of rows) {
      do {
        ctx.font = row.weight+' '+row.size+'px Arial';
        if (ctx.measureText(row.value).width <= 408) break;
        row.size--;
      } while (row.size >= 16);
      if (row.size < 16) throw Error('Строка не помещается на этикетке: '+row.value);
    }
    const height = rows.reduce((n,r) => n+r.size+4,0);
    if (height > 272) throw Error('Сократите завершающий текст, чтобы он поместился на этикетке.');
    let y = (272-height)/2;
    for (const r of rows) {
      ctx.font = r.weight+' '+r.size+'px Arial';
      ctx.fillText(r.value,208,y+(r.size+4)/2);
      y += r.size+4;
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
  function dialog(title) {
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({mode:'open'});
    root.innerHTML = '<style>dialog{font:14px Arial,sans-serif;color:#0f172a;width:min(365px,80vw);border:1px solid #cbd5e1;border-radius:16px;padding:18px;box-shadow:0 12px 40px #0f172a33;max-height:80vh}dialog::backdrop{background:#0f172a50}header,.actions{display:flex;align-items:center;justify-content:space-between;gap:6px}header{font-weight:700;font-size:17px;margin-bottom:12px}label{display:block;color:#475569;margin:9px 0 3px}input,select,button{box-sizing:border-box;font:inherit;border:1px solid #cbd5e1;border-radius:9px;padding:7px;background:white;color:#0f172a}input:not([type=checkbox]),select{width:100%}button{cursor:pointer;background:#f1f5f9}.actions{margin-top:9px}.main{background:#4f46e5;color:white}output{color:#991b1b}.results button{display:block;width:100%;text-align:left}</style><dialog><header><span></span><button aria-label="Закрыть">×</button></header><main></main></dialog>';
    const d = root.querySelector('dialog');
    d.querySelector('span').textContent = title;
    d.querySelector('button').onclick = () => d.close();
    d.onclose = () => host.remove();
    d.showModal();
    return {d, body:d.querySelector('main')};
  }
  function settings() {
    const {d,body} = dialog('Настройки талонов');
    const cfg = read(key);
    body.innerHTML = '<b>Печатать ФИО врача</b><div id="docs"></div><label><input id="on" type="checkbox"> Печатать контакты</label><label>Телефон<input id="phone" maxlength="24"></label><label>Второй телефон или Telegram<input id="extra" maxlength="24"></label><label>Завершающий текст<input id="note" maxlength="75"></label><label>Логотип талонов<input id="image" type="file" accept="image/png,image/jpeg"></label><span id="logo"></span> <button id="inherit">Из настроек печати</button><output></output><div class="actions"><button class="main">Сохранить</button></div>';
    const get = id=>body.querySelector('#'+id);
    let logo = cfg.logo || '';
    const describe = () => {get('logo').textContent = logo ? 'Выбран отдельный логотип' : read('sqnsmz.print').logo ? 'Используется логотип печати' : 'Логотип не задан';};
    describe();
    get('inherit').onclick=()=>{logo='';get('image').value='';describe();};
    get('image').onchange=async()=>{
      const file=get('image').files[0]; if(!file) return;
      const save=body.querySelector('button.main'); save.disabled=true;
      try {
        const image=await createImageBitmap(file), canvas=document.createElement('canvas');
        const ratio=Math.min(1,400/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*ratio)); canvas.height=Math.max(1,Math.round(image.height*ratio));
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height); image.close();
        logo=canvas.toDataURL(); describe();
      } catch {body.querySelector('output').textContent='Не удалось прочитать изображение';}
      finally {save.disabled=false;}
    };
    const rows = doctors();
    for (const doc of rows) {
      const label = document.createElement('label'), box = document.createElement('input');
      box.type='checkbox'; box.checked=visible(cfg,doc); box.dataset.key=doc.key;
      label.append(box,' '+doc.name); get('docs').append(label);
    }
    get('on').checked=!!cfg.phoneOn;
    for (const k of ['phone','extra','note']) get(k).value=cfg[k] || '';
    body.querySelector('button.main').onclick=()=>{
      try {
        const next={...cfg,logo,show:{...cfg.show},phoneOn:get('on').checked};
        for (const k of ['phone','extra','note']) next[k]=clean(get(k).value);
        for (const box of get('docs').querySelectorAll('input')) next.show[box.dataset.key]=box.checked;
        const ctx=document.createElement('canvas').getContext('2d'); ctx.font='20px Arial';
        if (ctx.measureText(contacts({...next,phoneOn:true})).width>408) throw Error('Сократите дополнительный контакт: строка слишком широкая.');
        raster(new Date(),{fn:'Имя',pn:'Отчество'},{key:'sample',name:'Фамилия Имя Отчество'},next);
        localStorage.setItem(key,JSON.stringify(next)); d.close();
      } catch(e) { body.querySelector('output').textContent=e.message; }
    };
  }
  function open() {
    const {d,body}=dialog('Печать талона');
    body.innerHTML='<label>Пациент<input id="patient" placeholder="Поиск по ФИО или телефону" autocomplete="off"></label><button id="clear">Без пациента</button><div class="results"></div><label>Врач<select><option value="">Без врача</option></select></label><label>Дата<input type="date" required></label><div class="actions"><button id="today">Сегодня</button><button id="tomorrow">Завтра</button></div><label>Время<input type="time" required></label><div class="actions"><button id="settings">Настройки</button><button class="main">Печать</button></div>';
    const q=s=>body.querySelector(s), field=q('#patient'), results=q('.results'), day=q('[type=date]'), time=q('[type=time]');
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
          if(n!==seq || !d.open) return;
          for(const p of list) {
            const b=document.createElement('button'), name=clean([p.ln,p.fn,p.pn].join(' ')) || p.full;
            b.textContent=[name,p.birth].filter(Boolean).join(' · ');
            b.onclick=()=>{selected=p; field.value=name; results.replaceChildren();}; results.append(b);
          }
          if(!list.length) results.textContent='Пациент не найден';
        } catch { if(n===seq) results.textContent='Не удалось загрузить список пациентов'; }
      },200);
    };
    const rows=doctors(), active=globalThis.SQNSMZ_DOCTORS.current()?.doc?.eid;
    for(const doc of rows) q('select').add(new Option(doc.name,doc.key));
    q('select').value=rows.find(r=>r.eid===String(active))?.key || '';
    function setDay(offset) {const dt=new Date(); dt.setDate(dt.getDate()+offset); day.value=[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-');}
    setDay(0); q('#today').onclick=()=>setDay(0); q('#tomorrow').onclick=()=>setDay(1);
    q('#settings').onclick=settings;
    q('.main').onclick=()=>{
      if(!day.reportValidity() || !time.reportValidity()) return;
      if(field.value.trim() && !selected) {field.setCustomValidity('Выберите пациента из списка или нажмите «Без пациента».'); field.reportValidity();field.setCustomValidity('');return;}
      print({s:day.value+'T'+time.value,selected,doctor:rows.find(r=>r.key===q('select').value)});
    };
  }
  globalThis.SQNSMZ_TICKET={open,settings,print};
})();
