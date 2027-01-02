// AC3 · isolated GM UI. The page can only trigger a real click on the dock.
const SQNS_ASSISTANT_UI = (() => {
  'use strict';
  // Only trusted, fixed DOM elements. Keep delimiters in textContent so the
  // receipt, cancellation and reconnection always compare the exact wire text.
  function replyMarker(parent, text) {
    const marker = document.createElement('span');
    marker.hidden = true;
    marker.textContent = text;
    parent.append(marker);
  }

  function replyInline(parent, text) {
    const tags = {'**':'strong','__':'strong','*':'em','_':'em','~~':'s','`':'code'};
    const tokens = /\*\*|__|~~|`|\*|_/g;
    let offset = 0, match;
    while ((match = tokens.exec(text))) {
      const key = match[0], start = tokens.lastIndex;
      if (text[match.index-1]==='\\' || /\s/.test(text[start] || '') ||
          (key[0]==='_' && /[\p{L}\p{N}]/u.test(text[match.index-1] || ''))) continue;
      const end = text.indexOf(key,start);
      if (end<=start || /\s/.test(text[end-1]) || text[end-1]==='\\') continue;
      parent.append(text.slice(offset,match.index));
      replyMarker(parent,key);
      const element = document.createElement(tags[key]);
      element.textContent = text.slice(start,end);
      parent.append(element);
      replyMarker(parent,key);
      offset = tokens.lastIndex = end+key.length;
    }
    parent.append(text.slice(offset));
  }

  function replyLine(row, source, fenced) {
    row.replaceChildren();
    row.className = '';
    row.removeAttribute('role');
    row.removeAttribute('aria-level');
    if (fenced ? /^ {0,3}```\s*$/.test(source) : /^ {0,3}```[\w.+#-]*\s*$/.test(source)) {
      replyMarker(row,source);
      return !fenced;
    }
    if (fenced) {
      row.className = 'omega-code-line';
      row.textContent = source;
      return true;
    }
    if (/^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(source)) {
      row.className = 'omega-rule';
      row.setAttribute('role','separator');
      replyMarker(row,source);
      return false;
    }
    const prefix = /^( *)(#{1,6}|[-+*]|>)[ \t]+/.exec(source);
    if (prefix) {
      const [,indent,mark] = prefix;
      row.append(indent);
      replyMarker(row,prefix[0].slice(indent.length));
      if (mark[0]==='#') {
        row.className = 'omega-title';
        row.setAttribute('role','heading');
        row.setAttribute('aria-level',String(mark.length));
      } else row.className = mark==='>' ? 'omega-quote' : 'omega-bullet';
      source = source.slice(prefix[0].length);
    }
    replyInline(row,source);
    return false;
  }

  // A new chunk can close Markdown only on the current line. Never rebuild
  // completed lines while reading the stream, or wait for the full answer.
  function appendReply(node, text) {
    if (!text) return;
    let state = node._omegaLine;
    if (!state || !node.firstChild) state = node._omegaLine = {fenced:false,row:null,source:''};
    const lines = text.split('\n');
    for (let i=0; i<lines.length; i++) {
      if (!state.row) {
        state.row = document.createElement('span');
        node.append(state.row);
      }
      const line = lines[i];
      const plain = state.source.trimStart().length>0 && !/[*_`~]/.test(line) &&
        !/^\s*(?:#{1,6}|[-+*>]|`{1,3}|[-*_]{2,})\s*$/.test(state.source) &&
        !/^ {0,3}```/.test(state.source);
      state.source += line;
      if (plain && state.row.lastChild?.nodeType===Node.TEXT_NODE) {
        state.row.lastChild.appendData(line);
      } else {
        state.next = replyLine(state.row,state.source,state.fenced);
      }
      if (i<lines.length-1) {
        if (state.fenced!==state.next) replyMarker(state.row,'\n');
        else node.append('\n');
        state.fenced = state.next;
        state.row = null;
        state.source = '';
      }
    }
  }

  const CSS = `
  :host{all:initial;position:fixed;inset:0;z-index:2147483008;pointer-events:none}
  *{box-sizing:border-box;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
  [hidden]{display:none!important}
  .panel{position:absolute;top:12px;right:12px;bottom:12px;width:min(560px,calc(100vw - 24px));background:#f8fafc;border-radius:20px;
    box-shadow:0 24px 64px rgba(15,23,42,.28);display:flex;flex-direction:column;overflow:hidden;transform:translateX(110%);
    visibility:hidden;transition:transform .3s cubic-bezier(.2,.8,.2,1),visibility 0s .3s;color:#0f172a;pointer-events:none}
  .panel.open{transform:none;visibility:visible;pointer-events:auto;transition:transform .3s cubic-bezier(.2,.8,.2,1)}
  .hd [data-a=tts-toggle]{display:grid;place-items:center;width:40px;height:40px;border-radius:13px;touch-action:none;
    color:#fff;background:#ffffff2e;border:1.5px solid #ffffff40;flex:none;
    transition:background-color 310ms,border-color 310ms,color 310ms,transform 310ms cubic-bezier(.22,.72,.24,1)}
  .hd [data-a=tts-toggle] svg{width:25px;height:25px}
  .hd [data-a=tts-toggle]:active{transform:scale(.94)}
  .hd [data-a=tts-toggle].armed{color:#e4bd70;border-color:#e4bd70;background:#e4bd701a}
  .hd [data-a=tts-toggle].audible{background:#e4bd70;color:#142331;animation:omega-answer-ready 1.8s ease-in-out infinite}
  @media(prefers-reduced-motion:reduce){.hd [data-a=tts-toggle]{animation:none;transition:none;transform:none}}
  .hd{padding:16px 18px;background:linear-gradient(135deg,#0ea5a3,#6366f1);color:#fff;display:flex;align-items:center;gap:8px;flex:none}
  .brand{display:flex;align-items:center;gap:9px;flex:1;min-width:0}.brand img{width:34px;height:34px;border-radius:9px;flex:none}.brand strong{font-size:17px;font-weight:700}
  button{font:inherit;cursor:pointer}button:disabled{opacity:.45;cursor:default}
  button:focus-visible{outline:2px solid #6366f1;outline-offset:2px}.hd button:focus-visible{outline-color:#fff}
  .icon{display:grid;place-items:center;flex:none;width:38px;height:38px;border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:12px;padding:0}
  .icon svg{width:20px;height:20px}.hd .icon{width:32px;height:32px;border:0;background:rgba(255,255,255,.18);color:#fff;border-radius:10px}
  .hd .icon:not(:disabled):hover{background:rgba(255,255,255,.3)}
  .thread-wrap{position:relative;display:flex;flex:1;min-height:0;flex-direction:column;overflow:hidden}
  .thread{overflow-anchor:none;flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:16px 14px 22px;display:flex;flex-direction:column;gap:17px}
  .exchange{display:flex;flex-direction:column;gap:11px;flex:none;min-width:0}
  .user{align-self:flex-end;background:#e1edff;border:1px solid #cbdcf5;border-radius:15px 15px 4px 15px;max-width:85%;padding:10px 12px}
  .user,.reply{font-size:14px;line-height:1.5;overflow-wrap:anywhere;white-space:pre-wrap;color:#0f172a}
  .answer{width:100%;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
  .author{font-size:12px;font-weight:700;color:#4f46e5}.reply{max-width:100%}.reply:empty{display:none}
  .notice,.progress{font-size:12px;color:#64748b;line-height:1.45;overflow-wrap:anywhere}
  .progress i{display:inline-block;font-style:normal;animation:omega-pulse 1.1s ease-in-out infinite alternate}
  .progress i+i{animation-delay:160ms}.progress i:last-child{animation-delay:320ms}
  @keyframes omega-pulse{from{opacity:.4}to{opacity:1}}
  .reply .omega-title{font-size:1.09em;font-weight:700;line-height:1.6}.reply .omega-title:is([aria-level="1"],[aria-level="2"]){font-size:1.19em}
  .reply .omega-bullet:before{content:"• ";color:#6366f1}.reply .omega-quote{border-left:3px solid #6366f1;padding-left:8px;font-style:italic}
  .reply .omega-rule{display:inline-block;width:100%;border-top:1px solid #e2e8f0;vertical-align:middle}
  .reply code,.reply .omega-code-line{font:0.91em/1.5 ui-monospace,Consolas,monospace;background:#eef2ff;border-radius:4px;padding:1px 3px}
  .cards{display:grid;gap:5px;width:100%}.cards:empty{display:none}
  .omega-proposal{--bg2:#fff;--bg:#f8fafc;--tx:#0f172a;--tx2:#475569;--tx3:#64748b;--inb:#e2e8f0;--edge:#bdbbf7;--tint:#ecebfd;--soft:#f0effd;--tone:#4f46e5;--fill:#4f46e5;--ink:#fff;--face:var(--bg2);width:100%;max-width:100%;min-width:0;margin:6px 0;padding:14px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;background:var(--face);color:var(--tx);border:1px solid var(--edge);border-radius:17px;font-size:15px;line-height:1.35;overflow-wrap:anywhere;white-space:normal;text-align:left;container-type:inline-size}
  .omega-proposal.signal{--edge:#a5cec9;--tint:#e4f2ef;--soft:#e9f5f3;--tone:#08766d;--fill:#08766d;--ink:#fff}
  .omega-proposal .op-head,.omega-proposal .op-time,.omega-proposal .op-row,.omega-proposal button{display:flex;align-items:center;gap:8px;min-width:0}
  .omega-proposal .op-head{font-size:14px;font-weight:650;color:var(--tone);flex-wrap:wrap}
  .omega-proposal .op-head,.omega-proposal button,.omega-proposal .op-time{gap:0}
  .op-icon{display:flex;margin-right:8px}.omega-proposal.done button .op-icon{margin:0 0 0 8px}
  .omega-proposal svg{height:18px;width:18px;flex:none}
  .omega-proposal .op-tag{margin-left:auto;background:var(--tint);border-radius:8px;padding:3px 8px;font-size:13px}
  .omega-proposal .op-title{font-size:18px;font-weight:650;line-height:1.25}
  .omega-proposal .op-desc{white-space:pre-wrap;color:var(--tx2)}
  .omega-proposal .op-time{background:var(--soft);padding:10px 12px;border-radius:12px;gap:0;flex-wrap:wrap}
  .omega-proposal .op-time b{margin-right:12px;font-size:29px;font-weight:700;letter-spacing:-.7px;font-variant-numeric:tabular-nums;color:var(--tone)}
  .omega-proposal .op-time small{display:block;color:var(--tx2);font-size:13px}
  .omega-proposal .op-list{display:grid;gap:7px;border-top:1px solid var(--inb);padding-top:10px}
  .omega-proposal .op-row{align-items:flex-start;justify-content:space-between;gap:12px}
  .omega-proposal .op-row span{color:var(--tx3);font-size:14px;flex:none}
  .omega-proposal .op-row b{font-weight:550;text-align:right}
  .omega-proposal .op-detail{color:var(--tx2);font-size:14px;padding:9px 11px;background:var(--soft);border-radius:10px}
  .omega-proposal .op-detail b{display:block;margin-bottom:3px;color:var(--tx);font-weight:600}
  .omega-proposal .op-buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:2px}
  .omega-proposal button{justify-content:center;cursor:pointer;min-height:44px;padding:7px 8px;border:1px solid var(--inb);border-radius:11px;background:var(--bg);color:var(--tx);font-size:14px;font-weight:550;line-height:1.25;white-space:normal;overflow-wrap:anywhere;touch-action:manipulation}
  .omega-proposal button.op-main{grid-column:1/-1;background:var(--fill);color:var(--ink);border-color:transparent;font-size:16px;font-weight:650}
  .omega-proposal button:active{filter:brightness(.91)}
  .omega-proposal button:focus-visible{outline:2px solid var(--tone);outline-offset:2px}
  .omega-proposal .op-state{font-size:14px;color:var(--tx2);grid-column:1/-1}
  .omega-proposal.done{gap:5px;padding:11px 13px}
  .omega-proposal.done button{border:0;background:transparent;padding:0;justify-content:space-between;text-align:left;font-size:15px}
  @container (max-width:240px){.omega-proposal .op-row{display:grid;gap:2px}.omega-proposal .op-row b{text-align:left}.omega-proposal .op-buttons button:not(.op-main) svg{display:none}}
  .omega-proposal button{transition:filter .3s cubic-bezier(.2,.8,.2,1)}
  .omega-proposal button:hover:not(:disabled){filter:brightness(.95)}
  .omega-proposal button:active:not(:disabled){filter:brightness(.91)}
  .omega-proposal button:disabled{opacity:.55;cursor:default}
  .omega-proposal .op-state:empty{display:none}
  .omega-proposal .op-row b{min-width:0}
  .choice{display:flex;align-items:flex-start;gap:10px;width:100%;padding:10px 11px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;min-height:50px}
  .choice-sign{display:grid;place-items:center;width:34px;height:34px;flex:none;border-radius:10px;background:#eef2ff;color:#4f46e5}
  .choice-sign svg{width:19px;height:19px}.choice-text{flex:1;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.45}
  .patient-choice{cursor:pointer;text-align:left;color:inherit;transition:background .3s cubic-bezier(.2,.8,.2,1)}
  .patient-choice:hover,.patient-choice[aria-pressed=true]{background:#eff6ff;border-color:#93c5fd}
  .patient-choice:disabled{opacity:.55;cursor:default}
  .patient-choice .choice-text span{font-size:12px;color:#64748b}
  .choice-text span{display:block}.card-title{font-size:12px;font-weight:600;color:#64748b}
  .plain{background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:7px 10px;color:#334155;font-size:12px;font-weight:600}
  .plain:hover{background:#eef2ff}.copy{justify-self:end;display:flex;align-items:center;gap:6px}.copy svg{width:16px;height:16px}
  .jump{position:absolute;right:13px;bottom:9px;box-shadow:0 3px 14px #06101a38;z-index:1}
  .jump.ready{background:#e4bd70;border-color:#e4bd70;color:#142331;animation:omega-answer-ready 1.8s ease-in-out infinite}
  @keyframes omega-answer-ready{0%,100%{box-shadow:0 3px 14px #06101a38,0 0 0 1px #e4bd7055}50%{box-shadow:0 3px 14px #06101a38,0 0 0 5px #e4bd7033,0 0 14px #e4bd7055}}
  .composer{flex:none;padding:10px 12px 12px;background:#fff;border-top:1px solid #e2e8f0}.actions{display:flex;align-items:flex-end;gap:9px}
  textarea{flex:1;min-width:0;display:block;width:100%;min-height:42px;max-height:min(132px,24dvh);font-size:14px;line-height:21px;padding:9px 11px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;resize:none;overflow:auto;outline:none}
  textarea:focus{border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.15)}
  .actions .icon{width:42px;height:42px}.send{background:linear-gradient(135deg,#0ea5a3,#6366f1);border:0;color:#fff}
  .send svg>*{transition:opacity .3s cubic-bezier(.2,.8,.2,1)}.send:not(.stoppable) rect,.send.stoppable path{opacity:0}
  .confirm{position:absolute;inset:0;z-index:2;display:grid;place-items:center;background:rgba(15,23,42,.18);padding:16px}
  .confirm-box{background:#fff;border:1px solid #e2e8f0;border-radius:16px;width:min(100%,340px);padding:18px;box-shadow:0 12px 48px rgba(15,23,42,.28)}
  .confirm-box strong{font-size:17px}.confirm-box p{font-size:14px;line-height:1.45;color:#334155;margin:10px 0 16px}
  .confirm-actions{display:flex;justify-content:flex-end;gap:8px}.confirm-actions .yes{background:linear-gradient(135deg,#0ea5a3,#6366f1);border:0;color:#fff}
  @media(prefers-reduced-motion:reduce){.panel,.panel.open,.send svg>*{transition:none}.progress i,.jump.ready{animation:none}}
  .actions [data-a=voice] .nav-well,.actions [data-a=voice][aria-pressed=true] .nav-well{width:var(--nav-disc);height:var(--nav-disc);border:1px solid #e4bd70;border-radius:50%;background:radial-gradient(circle at 30% 23%,#dab16e,#8c6141 58%,#503b58);color:#fff3dc;box-shadow:0 0 13px #d4a25740;transition:transform 310ms cubic-bezier(.22,.72,.24,1)}
  .actions .voice-held .nav-well,.actions .recording .nav-well,.actions .voice-locked .nav-well{transform:translateY(var(--voice-rise,0px)) scale(1.55)}
  .actions .voice-held .nav-well{box-shadow:0 0 0 3px #ffd68f55,0 0 23px #ffd68f80}
  .actions .recording .nav-well{animation:voice-glow 880ms ease-in-out infinite alternate}
  @keyframes voice-glow{from{box-shadow:0 0 0 2px #ffd68f88,0 0 12px #ffcf7e85}to{box-shadow:0 0 0 5px #ffd68f45,0 0 30px #dfa58c,0 0 17px #e6a8efb0 inset}}
  .voice-live{position:absolute;inset:auto 8px calc(var(--mobile-bar-height) + 6px);z-index:34;border:1px solid var(--inb);border-radius:16px;background:var(--bg3);color:var(--tx);box-shadow:0 6px 32px #06101aaa;padding:12px}
  .voice-live{z-index:35;pointer-events:none;bottom:calc(var(--mobile-bar-height) + 8px);display:flex;flex-direction:column}.voice-live small{display:block;color:var(--gold);margin-bottom:3px;flex:1}.voice-live span{overflow-wrap:anywhere}
  .voice-live-head{display:flex;align-items:center;flex:none}.voice-live-scroll{min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;overflow-anchor:none}.voice-live.locked .voice-live-scroll{pointer-events:auto}
  .voice-live .voice-hypothesis-tail{animation:voice-hypothesis-in 110ms cubic-bezier(.22,.72,.24,1) both}
  @keyframes voice-hypothesis-in{from{opacity:.76}to{opacity:1}}
  @media(prefers-reduced-motion:reduce){.voice-live .voice-hypothesis-tail{animation:none}}
  .voice-live.raised{bottom:calc(var(--mobile-bar-height) + 52px)}
  .voice-live button{pointer-events:auto;flex:none;margin-left:10px}
  .voice-live button[hidden]{display:none}
  .voice-live .voice-hint{clear:both;display:block;margin:6px 0 0;color:var(--tx3);font-size:11px}
  .voice-live .voice-hint[hidden]{display:none}
  @media(prefers-reduced-motion:reduce){.actions .recording .nav-well{animation:none}.actions [data-a=voice] .nav-well{transition:none}}
  .voice-icon{display:grid;place-items:center;flex:none;width:38px;height:38px;border:1px solid var(--inb);background:var(--bg2);color:var(--tx2);border-radius:12px;cursor:pointer;padding:0}
.voice-live [data-a=voice-cancel-record]{width:30px;height:30px;margin-left:6px}
  .voice-live{max-height:min(35dvh,200px);overflow:hidden}
  .actions [data-a=voice] .nav-well{position:relative;transform:translateX(var(--voice-shift,0px));isolation:isolate}
  .actions [data-a=voice].voice-side .nav-well{transition:none}
  .actions [data-a=voice].voice-held .nav-well,.actions [data-a=voice].recording .nav-well,.actions [data-a=voice].voice-locked .nav-well{transform:translateY(var(--voice-rise,0px)) scale(1.55)}
  .voice-gesture{position:absolute;bottom:calc(var(--mobile-bar-height) + 26px);left:50%;transform:translateX(-50%);z-index:37;white-space:nowrap;pointer-events:none;border:1px solid var(--chrome-border);border-radius:20px;background:var(--chrome-bg);color:var(--chrome-muted);font-size:12px;padding:8px 14px;box-shadow:0 4px 14px #06101a55}
  .voice-gesture.ready{color:var(--chrome-gold);border-color:var(--chrome-gold)}

  .composer{position:relative;--bg3:#fff;--bg2:#f8fafc;--inb:#cbd5e1;--tx:#0f172a;--tx2:#334155;--tx3:#475569;--gold:#4338ca;--chrome-gold:#4338ca;--chrome-bg:#fff;--chrome-border:#cbd5e1;--chrome-muted:#475569;--mobile-bar-height:100%;--nav-disc:38px}
  .actions .mic{background:transparent;border:none;touch-action:none;user-select:none;position:relative;z-index:36}
  .mic .nav-well{display:grid;place-items:center}
  .mic.voice-locked .nav-well{pointer-events:auto}
  .actions [data-a=voice] .nav-well{background:linear-gradient(135deg,#0ea5a3,#6366f1);border-color:#6366f1;color:white}
  .actions .mic.voice-side .nav-well{transform:translate(clamp(-76px,var(--voice-shift,0px),52px),-42px)}
  .voice-live,.voice-gesture{box-shadow:0 6px 24px #0f172a29}
  .voice-live [data-a=voice-done]{font-size:13px;padding:6px 10px;max-width:48%;white-space:normal}
  .voice-live small{min-width:0;overflow-wrap:anywhere}
  .voice-live .voice-icon{padding:0}
  .voice-live[hidden],.voice-gesture[hidden]{display:none}
  `;
  const lineIcon = shape => '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shape+'</svg>';
  const icons = {
    new:'<path d="M10 3v14M3 10h14"/>', hide:'<path d="M5 10h10"/>', end:'<path d="M5 5l10 10M15 5L5 15"/>',
    mic:'<rect x="7" y="2" width="6" height="10" rx="3"/><path d="M4 10a6 6 0 0 0 12 0M10 16v3m-3 0h6"/>',
    send:'<path d="M10 16V4M5 9l5-5 5 5"/><rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
    bottom:'<path d="M10 3v14m-5-5 5 5 5-5"/>',
    file:'<path d="M5 2h7l4 4v12H5zM11 2v5h5M8 11h5m-5 3h5"/>',
    copy:'<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/>'
  };
  const button = (action,label,icon,extra='') => '<button type="button" class="icon '+action+'" data-action="'+action+'" aria-label="'+label+'" title="'+label+'" '+extra+'>'+lineIcon(icons[icon])+'</button>';
  const make = (name,cls,value) => {
    const node=document.createElement(name); if(cls) node.className=cls;
    if(value!==undefined) node.textContent=value; return node;
  };
  const validRate = v => Number.isInteger(v) && v>=15 && v<=125 && v%5===0 ? v : 125;
  const segmenter = typeof Intl.Segmenter==='function' ? new Intl.Segmenter('ru',{granularity:'grapheme'}) : null;
  const graphemes = text => segmenter ? segmenter.segment(text) : Array.from(text);
  let host,root,panel,thread,field,send,jump,confirmation,globalNotice;
  let opened=false,unread=false,stick=true,rate=125,epoch=0,scope='',chat=null,active=null,last=null,confirmMode='',requiresReset=false;
  const identity = () => {
    const a=OMEGA_LINK.actor(), c=OMEGA_LINK.config();
    return a && c ? JSON.stringify([a,c.instance,localStorage.getItem('sqnsmz.doctorTick')]) : '';
  };
  // Stable launch slot in the main script; previous loader remains compatible during update.
  const dock = () => document.getElementById('sqns-medzapis')?.shadowRoot?.querySelector('#omega-slot [data-dk=assistant], #dock-items [data-dk=assistant]');
  function dockState() {
    const node=dock();
    if (!node) return;
    const busy=!!active && active.phase!=='uncertain', dialogue=!!(chat || last);
    const value=busy?'busy':unread?'unread':'';
    if(node.dataset.omegaState!==value) node.dataset.omegaState=value;
    if(node.dataset.omegaDialog!==String(dialogue)) node.dataset.omegaDialog=String(dialogue);
    if(node.dataset.omegaUnread!==String(unread)) node.dataset.omegaUnread=String(unread);
    const label=opened?'Свернуть диалог':unread?'Омега: новый ответ':dialogue?'Вернуться к диалогу':'Омега';
    if(node.getAttribute('aria-label')!==label){node.setAttribute('aria-label',label);node.title=label;}
    if(node.getAttribute('aria-expanded')!==String(opened))node.setAttribute('aria-expanded',String(opened));
    // Keep the external button visible next to the open panel, without touching its content
    // or reflowing the other dock items. On a narrow viewport keep the normal position.
    const slot=node.parentElement;
    if(slot?.id==='omega-slot'){
      let shift=0;
      if(opened && panel && !slot.hidden){
        const rect=slot.getBoundingClientRect(), left=innerWidth-12-panel.offsetWidth;
        const candidate=Math.min(0,left-4-rect.right);
        if(rect.left+candidate>=0)shift=candidate;
      }
      const px=shift+'px';
      if(node.style.getPropertyValue('--omega-shift')!==px)node.style.setProperty('--omega-shift',px);
    }
  }
  function scrollState() {
    if (opened && thread.clientHeight) stick=thread.scrollHeight-thread.scrollTop-thread.clientHeight<32;
    syncJump();
  }
  function scrollChange(fn) {
    const top=thread.scrollTop;
    if(opened) stick=thread.scrollHeight-top-thread.clientHeight<32;
    fn();
    if(opened) thread.scrollTop=stick?thread.scrollHeight:top;
    syncJump();
  }
  function syncJump() {
    if(!jump) return;
    const ready=!!last?.reveal && last.offset<last.source.length;
    jump.classList.toggle('ready',ready);
    jump.hidden=!ready && stick;
    const label=ready?'Ответ готов. Показать весь ответ':'К последнему сообщению';
    jump.title=label; jump.setAttribute('aria-label',label);
  }
  function layoutInput() {
    field.style.height='auto';
    field.style.height=(field.scrollHeight+2)+'px';
  }
  function setStatus(text='') { globalNotice.textContent=text; globalNotice.hidden=!text; }
  function sync() {
    if(!root) return;
    const pending=!!active, stoppable=pending && active.phase==='text' && !active.cancelling;
    send.classList.toggle('stoppable',pending && ['text','cancel'].includes(active.phase));
    const recording=!!VOICE.session;
    root.querySelector('[data-a=tts-toggle]').disabled=recording || !!confirmMode || requiresReset;
    thread.inert=recording;
    root.querySelector('.mic').disabled=!!confirmMode || requiresReset || (!recording && pending && !stoppable);
    send.disabled=recording || !!confirmMode || (pending?!stoppable:requiresReset || !field.value.trim());
    const label=send.classList.contains('stoppable')?'Остановить запрос':'Отправить';
    send.title=label; send.setAttribute('aria-label',label);
    for(const action of ['new','end']) root.querySelector('[data-action='+action+']').disabled=recording || !!confirmMode || pending && active.phase!=='uncertain';
    dockState(); syncJump();
  }
  function guarded(turn) {
    if (turn.epoch!==epoch || turn.scope!==scope) return false;
    if (identity()!==scope) { reset(false,true); return false; }
    return true;
  }
  function stopClock(turn) {
    clearTimeout(turn.timer);turn.timer=null;turn.credit=0;turn.clock=0;
  }
  function available(turn) {return !turn.ended && /[\uD800-\uDBFF]$/.test(turn.source)?turn.source.length-1:turn.source.length;}
  function paint(turn,end) {
    if(!guarded(turn) || end<=turn.offset) return;
    scrollChange(()=>{appendReply(turn.reply,turn.source.slice(turn.offset,end));turn.offset=end;turn.progress.hidden=true;});
  }
  function flush(turn) {
    if(!turn) return;
    stopClock(turn);turn.fast=true;paint(turn,available(turn));syncJump();
  }
  function tick(turn) {
    turn.timer=null;
    if(!guarded(turn)) return;
    if(turn.fast || rate>=125 || !opened || document.hidden) {flush(turn);return;}
    const now=performance.now();turn.credit+=Math.min(100,now-turn.clock)*rate/1000;turn.clock=now;
    const limit=available(turn);let count=Math.floor(turn.credit),end=turn.offset;
    for(const item of graphemes(turn.source.slice(turn.offset,limit))) {
      if(count<=0) break;
      end+=(typeof item==='string'?item:item.segment).length;count--;turn.credit--;
    }
    paint(turn,end);
    if(turn.offset<limit) turn.timer=setTimeout(()=>tick(turn),40);
    else stopClock(turn);
  }
  function receive(turn,text) {
    if(!guarded(turn)) return;
    turn.source+=text;
    if(turn.fast || rate>=125 || !opened || document.hidden) {stopClock(turn);paint(turn,available(turn));return;}
    if(!turn.offset) paint(turn,available(turn));
    if(turn.offset<available(turn) && turn.timer===null) {turn.clock=performance.now();turn.timer=setTimeout(()=>tick(turn),40);}
  }
  function offerReveal(turn) {
    if(turn.fast || rate>=125) return;
    const minimum=Math.max(160,rate*3);let n=0;
    for(const _ of graphemes(turn.source.slice(turn.offset))) if(++n>=minimum){turn.reveal=true;break;}
    syncJump();
  }
  function turnNotice(turn,text='') {
    scrollChange(()=>{turn.notice.textContent=text;turn.notice.hidden=!text;});
  }
  function showCards(turn,cards,states={}) {
    const labels=values=>(values||[]).map(f=>(f.label?f.label+' ':'')+f.value).join(' · ');
    const color=(node,value)=>{
      const hex=/^#[a-f0-9]{6}$/i.test(value)?value:unsafeWindow.SQNSMZ_SCHED?.calendarColor?.(value);
      if(/^#[a-f0-9]{6}$/i.test(hex))node.style.borderLeft='4px solid '+hex;
    };

    for(const card of Array.isArray(cards)?cards:[]) {
      if(['find_doctors','list_calendars','read_schedule','read_busy','read_shifts','find_windows','get_context'].includes(card?.source)){
        const header=make('div','choice-text');
        header.append(make('strong','',[card.title,card.heading].filter(Boolean).join(' · ')));
        const summary=labels([...(card.summary||[]),...(card.fields||[])]);
        if(summary)header.append(make('span','card-title',summary));
        turn.cards.append(header);
        let group='';
        for(const item of card.rows||[]){
          if(item.group_title && group!==item.group_day+item.group_title){
            group=item.group_day+item.group_title;
            turn.cards.append(make('strong','card-title',[item.group_day,item.group_title].join(' · ')));
          }
          const row=make(card.selectable?'button':'div',card.selectable?'choice patient-choice':'choice');
          const body=make('span','choice-text');
          body.append(make('strong','',item.title));
          if(item.fields?.length)body.append(make('span','card-title',labels(item.fields)));
          color(row,item.color||card.color);
          if(card.selectable){
            row.type='button';row.dataset.ref=card.ref;row.dataset.index=String(item.index);
            row.append(make('span','choice-sign',String(item.index+1)));
            row.addEventListener('click',e=>{
              if(e.isTrusted && guarded(turn) && !active && !row.disabled)
                void sendMessage({ref:card.ref,index:item.index,id:item.id},item.title);
            });
          }
          row.append(body);turn.cards.append(row);
        }
        if(card.partial)turn.cards.append(make('span','card-title','Показана часть результатов'));
        const warning=states[card.ref]?.warning;
        if(warning){
          const btn=make('button','choice patient-choice'),body=make('span','choice-text');
          btn.type='button';btn.disabled=true;
          body.append(make('strong','','Открыть форму с предупреждением'),make('span','',labels(warning.fields)));
          btn.append(body);turn.cards.append(btn);
          btn.addEventListener('click',e=>{
            if(e.isTrusted && guarded(turn) && last===turn && !active && !btn.disabled){
              btn.disabled=true;
              void sendMessage({warning:warning.token},'Открыть форму с предупреждением');
            }
          });
          chat.shown(warning.token).then(ok=>{if(guarded(turn)&&last===turn)btn.disabled=!ok;})
            .catch(()=>turnNotice(turn,'Не удалось подтвердить предупреждение. Повторите проверку времени.'));
        }
        continue;
      }
      if(['find_patients','find_patient_visits'].includes(card?.source) && card.selectable && Array.isArray(card.rows)){
        turn.cards.append(make('span','card-title',card.title||'Пациенты'));
        for(const item of card.rows){
          const row=make('button','choice patient-choice'), body=make('span','choice-text');
          row.type='button';
          const sign=make('span','choice-sign',String(item.index+1));
          body.append(make('strong','',item.title));
          body.append(make('span','',item.fields.map(f=>f.label+' '+f.value).join(' · ')));
          row.dataset.ref=card.ref;row.dataset.index=String(item.index);
          row.addEventListener('click',e=>{
            if(!e.isTrusted || !guarded(turn) || active || row.disabled)return;
            void sendMessage({ref:card.ref,index:item.index,id:item.id},item.title);
          });
          row.append(sign,body);turn.cards.append(row);
        }
        continue;
      }
      if(card?.kind!=='draft' || card.selectable) continue;
      const title=make('span','card-title',String(card.title||'Черновик'));
      const row=make('div','choice'),sign=make('span','choice-sign'),body=make('span','choice-text');
      sign.innerHTML=lineIcon(icons.file);
      for(const f of Array.isArray(card.fields)?card.fields:[]) {
        if(typeof f?.value==='string' || typeof f?.value==='number' || typeof f?.value==='boolean')
          body.append(make('span','', (f.label?String(f.label)+': ':'')+String(f.value)));
      }
      row.append(sign,body);turn.cards.append(title,row);
      if(typeof card.copy_text==='string' && card.copy_text) {
        const copy=make('button','plain copy');copy.type='button';copy.innerHTML=lineIcon(icons.copy);
        const label=make('span','','Копировать');copy.append(label);
        copy.addEventListener('click',async e=>{
          if(!e.isTrusted || !guarded(turn))return;
          try{await navigator.clipboard.writeText(card.copy_text);if(guarded(turn))label.textContent='Скопировано';}
          catch{if(guarded(turn))label.textContent='Не удалось скопировать';}
        });
        turn.cards.append(copy);
      }
    }
  }
  // AC6.1 · personal/site/sched.js voiceTaskLinks. Only fixed SVG uses HTML.
  function taskCards(turn,value){
    const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    const WDL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
    const icons={
      signal:'<path d="M3 14h14l-2-3V8a5 5 0 0 0-10 0v3l-2 3ZM8 17q2 2 4 0M10 2v1"/>',
      task:'<rect x="3" y="3" width="14" height="14" rx="4"/><path d="m6.5 10 2.5 2.5 4.5-5"/>',
      yes:'<path d="m3.5 10 4 4 9-9"/>',
      edit:'<path d="m4 12 9-9q1-1 2 0l2 2q1 1 0 2l-9 9-5 1Z M11 5l4 4"/>',
      no:'<path d="m5 5 10 10M15 5 5 15"/>',open:'<path d="m7 4 6 6-6 6"/>'
    };
    const date=value=>{
      if(!value)return '';
      const [ymd,at]=value.split(' '),[year,month,d]=ymd.split('-');
      return +d+' '+MONTHS[+month-1]+' '+year+(at?' · '+at:'');
    };

    const icon=key=>{
      const node=make('span','op-icon');
      node.innerHTML=lineIcon(icons[key]);
      return node;
    };
    for(const card of value.task_cards||[]){
      const signal=card.mode==='reminder', f=card.facts||{}, c=card.calculation;
      const box=make('section','omega-proposal '+(signal?'signal':'task'));
      const head=make('div','op-head'),note=make('div','op-state');
      note.setAttribute('role','status');
      head.append(icon(signal?'signal':'task'),card.kind||(signal?'Напоминание':'Задача'));
      const tag=[card.important?'Важно':'',signal?'':card.category].filter(Boolean).join(' · ');
      if(tag)head.append(make('span','op-tag',tag));
      box.append(head);
      const controls=make('div','op-buttons');
      const open=id=>{
        box.classList.toggle('done',true);
        const title=card.title||card.label?.replace(/ · (\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)$/,(_,due)=>' · '+date(due));
        const label=[card.status,title,card.patient,date(card.due)].filter(Boolean).join(' · ');
        const row=make('button','',label||card.label);
        row.append(icon('open'));
        row.type='button';
        row.addEventListener('click',e=>{
          if(!e.isTrusted||!guarded(turn)||active)return;
          if(!SQNS_TASKS_UI.fromChat(id))note.textContent='Не удалось открыть задачу. Проверьте панель задач.';
        });
        note.textContent='';
        box.textContent='';box.append(head,row,note);
      };
      if(card.id)open(card.id);
      else if(card.token){
        const [ymd,clock]=(card.due||'').split(' ');
        if(signal&&clock){
          const time=make('div','op-time'),day=make('div','',date(ymd));
          day.append(make('small','',WDL[new Date(ymd+'T00:00:00Z').getUTCDay()]+' · МСК'));
          time.append(make('b','',clock),day);box.append(time);
        }
        box.append(make('div','op-title',card.title||card.label));
        if(card.description)box.append(make('div','op-desc',card.description));
        const list=make('div','op-list');
        function row(key,text){
          if(!text)return;
          const line=make('div','op-row');
          line.append(make('span','',key),make('b','',text));list.append(line);
        }
        if(card.patient)row('Пациент',card.patient+(card.manual?' · без карты':''));
        if(!signal)row('Исполнитель',card.assignee);
        row('Процедура',f.procedure);row('Цель',f.purpose);row('Область',f.area);
        row('Исследование',date(f.study_date));
        if(!signal)row('Срок',date(card.due)||'Без срока');
        if(list.childElementCount)box.append(list);
        if(c||f.operation_date){
          const origin=card.services?'Визит':f.operation_date?'Операция':'От сегодня';
          const period=c?c.n+' '+({days:'дн.',weeks:'нед.',months:'мес.',years:'г.'}[c.unit]||c.unit):'';
          const detail=make('div','op-detail');
          detail.append(make('b','',[origin,date(f.operation_date||c?.base)].filter(Boolean).join(' · ')),
            [card.services,period].filter(Boolean).join(' · '));
          if(c&&c.raw!==c.due)detail.append(make('div','','Перенос с '+date(c.raw)+' · '+c.reason));
          box.append(detail);
        }
        box.append(controls);note.textContent=card.status||'';
        if(!card.status){
          const action=signal?'Создать напоминание':card.delegated?'Поручить':'Создать задачу';
          for(const [mode,label] of [['yes',action],['edit','Изменить'],['no','Отменить']]){
            const accept=mode==='yes';
            const button=make('button',accept?'op-main':'');
            button.append(icon(mode),label);
            button.type='button';
            button.addEventListener('click',async e=>{
              if(!e.isTrusted||!guarded(turn)||active||button.disabled||confirmMode)return;
              if(turn!==last||requiresReset){note.textContent='Черновик устарел. Подготовьте новый.';return;}
              active=turn;turn.phase='decision';sync();note.textContent='Проверяю…';
              try{
                const r=await chat.decide(card,value.revision,accept,turn.context);
                if(!guarded(turn))return;
                if(r.status==='saved'&&r.id){card.status=card.delegated?'Поручено':'Создано';open(r.id);}
                else if(r.status==='cancelled'){controls.replaceChildren(note);note.textContent=mode==='edit'?'Напишите, что изменить':'Отменено';if(mode==='edit')field.focus();}
                else throw Error('unknown');
              }catch(err){
                if(!guarded(turn))return;
                if(accessError(err.message)){reset(false,true);return;}
                if(err.message==='screen_changed')note.textContent='Вернитесь в исходную карту или визит. Черновик сохранён.';
                else if(['http_409','http_400','stale'].includes(err.message)){
                  controls.replaceChildren(note);note.textContent='Проверьте список задач. Черновик устарел.';
                }else{
                  for(const child of controls.children)if(child!==note)child.disabled=child!==button;
                  button.textContent='Проверить результат';
                  note.textContent='Ответ не получен. Проверьте результат перед новым поручением.';
                }
              }finally{
                if(guarded(turn)&&active===turn){active=null;sync();}
              }
            });
            controls.append(button);
          }
        }
      }else continue;
      if(!card.id)controls.append(note);
      turn.cards.append(box);
    }
  }
  function makeTurn(message) {
    const exchange=make('div','exchange'),user=make('div','user',message),answer=make('div','answer');
    const author=make('span','author','Омега'),cards=make('div','cards'),reply=make('div','reply');
    const progress=make('span','progress');progress.setAttribute('role','status');
    progress.append(document.createTextNode('Обрабатываю запрос'));
    for(let i=0;i<3;i++)progress.append(make('i','','.'));
    const notice=make('span','notice');notice.hidden=true;notice.setAttribute('role','status');
    const recover=make('button','plain','Проверить результат');recover.type='button';recover.hidden=true;
    answer.append(author,cards,reply,progress,notice,recover);exchange.append(user,answer);
    const turn={epoch,scope,reply,progress,notice,cards,recover,source:'',offset:0,credit:0,clock:0,timer:null,phase:'starting',ended:false,fast:false,reveal:false,cancelling:false,settled:false};
    recover.addEventListener('click',e=>{if(e.isTrusted)void recoverTurn(turn);});
    stick=true;thread.append(exchange);thread.scrollTop=thread.scrollHeight;return turn;
  }
  function complete(turn,value) {
    if(!guarded(turn) || active!==turn || turn.settled) return;
    turn.confirmed=true;turn.settled=true;turn.recover.hidden=true;turn.progress.hidden=true;
    const answer=value?.text ?? '';
    if(typeof answer!=='string' || !answer.startsWith(turn.source)){
      turn.ended=true;flush(turn);
      requiresReset=true;
      turnNotice(turn,'Результат не подтверждён: полученный текст не совпадает с квитанцией. Начните новый диалог.');
    } else {
      if(answer && !value.cancelled && !value.incomplete && !value.transport_error && !value.recovered)
        audioReply={task:value.task,request:value.request,revision:value.revision};
      receive(turn,answer.slice(turn.source.length));turn.ended=true;receive(turn,'');
      scrollChange(()=>{showCards(turn,value?.cards,value?.card_states);taskCards(turn,value);});
      for(const row of thread.querySelectorAll?.('.patient-choice')||[]){
        const state=value.card_states?.[row.dataset.ref];
        if(state){
          row.disabled=!!state.changed;
          row.setAttribute('aria-pressed',String(state.selected?.index===Number(row.dataset.index)));
        }
      }
      if(value.navigation?.confirmed===false){
        const reasons={declined:'Переход отменён.',hidden:'Переход отменён при смене вкладки.',
          edited:'Появились новые изменения. Переход остановлен.',changed:'Рабочий экран изменился. Переход не подтверждён.',
          calendar_open:'Закройте расписание перед переходом к карте.',
          timezone:'Для расписания требуется московское время на ПК.',calendar:'Проверьте доступ к календарю.',
          slot:'Доступность времени изменилась. Проверьте расписание.',patient:'Пациент не подтверждён в SQNS.',
          busy:'SQNS занят. Дождитесь окончания операции.',missing:'Визит не найден в истории SQNS.'};
        turnNotice(turn,reasons[value.screenProblem]||'Открытие не подтверждено. Проверьте экран SQNS.');
      } else if(value.selection?.ok===false)turnNotice(turn,'Выбор устарел. Повторите поиск.');
      else if(value.navigation?.confirmed && !answer)turnNotice(turn,'Переход выполнен.');
      else if(value.selection?.ok && !answer)turnNotice(turn,'Выбор подтверждён.');
      if(value?.cancelled || value?.incomplete || value?.transport_error) {
        flush(turn);
        turnNotice(turn,value.cancelled?'Запрос остановлен':value.transport_error==='decision_in_answer'?
          'Ответ прерван. Команда, выведенная текстом, не выполнена.':'Ответ прерван. Полученный текст сохранён.');
      } else if(turn.cancelling) flush(turn);
      else offerReveal(turn);
    }
    active=null;
    if(value?.navigation?.confirmed && value.navigation.minimized && !value.cancelled)hide();
    else if(!opened)unread=true;
    sync();
  }
  function accessError(code) {return ['changed_actor','closed','no_access','http_401','http_403','end_401','end_403'].includes(code);}
  function failed(turn,error) {
    if(!guarded(turn) || active!==turn || turn.settled)return;
    const code=error?.message;
    if(accessError(code)) {
      reset(opened,true);
      setStatus('Нет доступа к Омеге. Проверьте вход в SQNS и подключение к локальному серверу.');
      return;
    }
    turn.progress.hidden=true;flush(turn);
    if(chat?.hasPending() && code!=='http_409') {
      turn.phase='uncertain';turn.cancelling=false;turn.recover.hidden=false;turn.recover.disabled=false;
      turnNotice(turn,'Результат не подтверждён. Проверьте квитанцию; запрос повторно не отправляется.');
    } else {
      turn.ended=true;turn.settled=true;active=null;
      if(code==='http_409'){requiresReset=true;turnNotice(turn,'Диалог больше недоступен. Начните новый диалог.');}
      else if(code==='too_large')turnNotice(turn,'Сообщение слишком длинное. Сократите текст.');
      else if(code==='not_committed')turnNotice(turn,'Запрос не был зафиксирован. Можно отправить новое сообщение.');
      else turnNotice(turn,'Не удалось получить ответ Омеги. Проверьте подключение и повторите вручную.');
    }
    if(!opened)unread=true;sync();
  }
  async function recoverTurn(turn) {
    if(!guarded(turn) || active!==turn || turn.phase!=='uncertain' || turn.recover.disabled)return;
    turn.recover.disabled=true;turnNotice(turn,'Проверяю квитанцию…');
    try{complete(turn,await chat.receipt());}catch(e){failed(turn,e);}
  }
  async function cancelTurn(turn) {
    if(!guarded(turn) || active!==turn || turn.phase!=='text' || turn.cancelling)return;
    SQNS_TTS.stop();turn.cancelling=true;turn.phase='cancel';flush(turn);turnNotice(turn,'Останавливаю запрос…');sync();
    try{complete(turn,await chat.cancel());}
    catch(e){
      if(!guarded(turn) || active!==turn)return;
      if(accessError(e.message) || turn.textError) failed(turn,accessError(e.message)?e:turn.textError);
      else {turn.cancelling=false;turn.phase='text';turnNotice(turn,'Отмена не подтверждена. Можно повторить остановку.');sync();}
    }
  }
  async function sendMessage(selection=null,title="") {
    if(VOICE.session || active || requiresReset || confirmMode || (!selection && !field.value.trim()))return;
    if(!identity()){setStatus('Омега доступна после входа в SQNS и подключения к локальному серверу.');return;}
    if(scope!==identity()){reset(true,true);scope=identity();}
    const message=selection?title:field.value.trim();if(!message)return;
    const context=SQNS_ASSISTANT.capture?.();
    const spoken=!selection && dictated;
    if(!selection)dictated=false;
    SQNS_TTS.stop();audioReply=null;
    const prefs=readSpeed();
    flush(last);setStatus();if(!selection)field.value='';layoutInput();
    const turn=active=last=makeTurn(message);turn.context=context;sync();
    try{
      if(!chat) {
        const fresh=await SQNS_ASSISTANT.start();
        if(!guarded(turn) || active!==turn){void fresh.end().catch(()=>{});return;}
        chat=fresh;
      }
      await prefs;
      if(active!==turn || !guarded(turn))return;
      turn.phase='text';sync();
      if(spoken || !voiceOnly)turn.audio=SQNS_TTS.begin(chat.audio);
      const result=await chat.text(message,text=>{
        if(active===turn && !turn.cancelling && guarded(turn)) receive(turn,text);
      },undefined,selection,context,turn.audio);
      complete(turn,result);
    }catch(e){
      if(!guarded(turn) || active!==turn)return;
      if(turn.cancelling && !accessError(e.message))turn.textError=e;
      else failed(turn,e);
    }finally{SQNS_TTS.finish(turn.audio);}
  }
  async function readSpeed() {
    const key=identity(),generation=epoch,a=OMEGA_LINK.actor();
    if(!a || !key)return;
    const apply=res=>{
      if(epoch!==generation || identity()!==key || !res?.ok)return;
      const eff=res.sections?.assistant?.effective;
      rate=validRate(eff?.answerDisplaySpeed);
      voiceOnly=eff?.ttsVoiceOnly!==false;
      if(dialogueSound===null && typeof eff?.ttsEnabled==='boolean'){
        dialogueSound=eff.ttsEnabled;
        if(dialogueSound && !document.hidden)void SQNS_TTS.enable();
      }
    };
    try{
      const cached=await SQNS_GCAL_SERVER.userPreferences({op:'prefsPeek',employeeId:a.employee});
      if(cached?.ok)await apply(cached);
      else void SQNS_GCAL_SERVER.userPreferences({op:'prefsGet',employeeId:a.employee}).then(apply).catch(()=>{});
    }catch{}
  }
  function show() {
    mount();
    const key=identity();
    if(scope!==key){reset(false,true);scope=key;}
    opened=true;unread=false;panel.inert=false;panel.classList.add('open');
    if(stick) thread.scrollTop=thread.scrollHeight;
    layoutInput();sync();void readSpeed();field.focus({preventScroll:true});
  }
  function hide() {
    if(!opened)return;
    abortVoice();scrollState();flush(last);opened=false;confirmMode='';confirmation.hidden=true;
    panel.classList.remove('open');panel.inert=true;sync();
    const d=dock(),launcher=d?.getRootNode().querySelector('.dock[data-layout=launcher]:not(.expanded) .dock-launch');
    (d?.classList.contains('omega-launch')?d:launcher||d)?.focus({preventScroll:true});
  }
  function reset(showPanel,invalid=false) {
    SQNS_TTS.disable();audioReply=dialogueSound=null;dictated=false;voiceOnly=true;
    abortVoice();epoch++;const old=chat;chat=null;scope=identity();requiresReset=false;
    if(last)stopClock(last);
    active=last=null;unread=false;stick=true;rate=125;confirmMode='';
    if(root){
      thread.replaceChildren();field.value='';confirmation.hidden=true;setStatus();layoutInput();
      opened=!!showPanel;panel.classList.toggle('open',opened);panel.inert=!opened;sync();
      if(opened){field.focus({preventScroll:true});void readSpeed();}
    }
    if(old && !invalid)void old.end().catch(()=>{});
  }
  function ask(mode) {
    if(VOICE.session || active && active.phase!=='uncertain')return;
    if(!chat && !thread.childElementCount && !field.value.trim()){reset(mode==='new');return;}
    confirmMode=mode;confirmation.hidden=false;
    root.querySelector('.confirm-title').textContent=mode==='new'?'Начать новый диалог?':'Завершить диалог?';
    root.querySelector('.yes').textContent=mode==='new'?'Начать новый':'Завершить';
    sync();root.querySelector('[data-action=keep]').focus({preventScroll:true});
  }
  function action(e) {
    if(!e.isTrusted)return;
    const key=e.target.closest('button')?.dataset.action;
    if(key==='hide'){hide();return;}
    if(key==='new'||key==='end'){ask(key);return;}
    if(key==='keep'){confirmMode='';confirmation.hidden=true;sync();field.focus({preventScroll:true});return;}
    if(key==='yes' && confirmMode){reset(confirmMode==='new');return;}
    if(key==='bottom'){
      if(last?.reveal)flush(last);stick=true;thread.scrollTop=thread.scrollHeight;syncJump();return;
    }
    if(key==='send'){if(active)void cancelTurn(active);else void sendMessage();}
  }
  function voiceIcon(action, label, shape, hidden = false) {
    return '<button type="button" class="voice-icon" data-a="' + action + '" aria-label="' + label +
      '" title="' + label + '"' + (hidden ? ' hidden' : '') + '>' + voiceSVG(shape) + '</button>';
  }
  function voiceSVG(shape, cls = '') {
    return '<svg class="' + cls + '" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + shape + '</svg>';
  }
  function voiceMarkup(){
    return '<div class="voice-live" hidden><div class="voice-live-head"><small></small><button class="b bs plain" data-a="voice-done" hidden>Остановить</button>' + voiceIcon('voice-cancel-record','Отменить диктовку','<path d="M5 5l10 10M15 5L5 15"/>',true) + '</div>' +
      '<div class="voice-live-scroll"><span></span></div><i class="voice-hint" hidden>↑ Зафиксировать · ← Отменить · → В черновик</i></div>' +
      '<div class="voice-gesture" hidden></div>';
  }
  function voiceText(session) {
    return session.assembly ? session.assembly.text() : [...session.parts, session.partial].filter(Boolean).join(' ');
  }

  // The actual hypothesis is available immediately. Only the changed suffix
  // gets a short opacity transition; no queued characters or delayed results.
  function updateVoiceLiveText(node, text, session = null) {
    if (!node) return false;
    const key = session ? (session.hypothesisVisualKey ||= Symbol()) : null;
    const previous = key && node._voiceHypothesisKey === key ? node.textContent : '';
    node._voiceHypothesisKey = key;
    if (node.textContent === text) return false;
    if (!session || !text || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.textContent = text;
      return true;
    }
    let common = 0;
    while (common < previous.length && common < text.length && previous[common] === text[common]) common++;
    if (common === text.length) {
      node.textContent = text;
      return true;
    }
    // When the model changes part of a word, fade that entire changed word.
    while (common > 0 && !/\s/.test(text[common - 1]) &&
      !/\s/.test(text[common] || ' ') && !/\s/.test(previous[common] || ' ')) common--;
    const tail = document.createElement('span');
    tail.className = 'voice-hypothesis-tail';
    tail.textContent = text.slice(common);
    node.replaceChildren(document.createTextNode(text.slice(0, common)), tail);
    return true;
  }

  // Stable nodes are appended once; only the hypothesis tail is replaced.
  function updateVoiceV2(node, field, session, status) {
    const value = session.assembly;
    let changed = false;
    if (node) {
      if (node._voiceAssembly !== value) {
        node._voiceAssembly = value;
        node._voiceParts = 0;
        node._voiceTail = document.createElement('span');
        node.replaceChildren(node._voiceTail);
        changed = true;
      }
      while (node._voiceParts < value.parts.length) {
        node.insertBefore(document.createTextNode(value.parts[node._voiceParts++]),node._voiceTail);
        changed = true;
      }
      changed = updateVoiceLiveText(node._voiceTail,value.hasText ? value.tail : status,session) || changed;
    }
    if (field) {
      if (field._voiceAssembly !== value) {
        field._voiceAssembly = value; field._voiceParts = 0; field._voiceOffset = 0; field._voiceTail = '';
        field.value = '';
      }
      const added = value.parts.slice(field._voiceParts).join('');
      const oldTail = field._voiceTail;
      if (added || oldTail !== value.tail) {
        field.setRangeText(added+value.tail,field._voiceOffset,field._voiceOffset+oldTail.length,'end');
        field._voiceOffset += added.length; field._voiceParts = value.parts.length;
        field._voiceTail = value.tail;
        layoutInput();
      }
    }
    return changed;
  }

  // Follow new text until the reader scrolls away from the bottom. Keep the
  // position across panel repaints, independently from the conversation thread.
  function voiceLiveScrollState(scroll) {
    const session = VOICE.session;
    if (!session || scroll._voiceScrollSession !== session) return;
    const state = session.liveScroll;
    if (!state) return;
    state.top = scroll.scrollTop;
    state.stick = scroll.scrollHeight - scroll.clientHeight - state.top <= 12;
  }
  function renderVoiceLive(live, session, status, layout = false) {
    const scroll = live.querySelector('.voice-live-scroll');
    const node = scroll.querySelector('span');
    const state = session ? (session.liveScroll ||= {stick:true,top:0}) : null;
    const fresh = scroll._voiceScrollSession !== session;
    scroll._voiceScrollSession = session;
    let changed;
    if (session?.assembly) changed = updateVoiceV2(node,null,session,status);
    else {
      const text = session && voiceText(session);
      node._voiceAssembly = null;
      changed = updateVoiceLiveText(node,text || status,text ? session : null);
    }
    if (state && (changed || fresh || layout)) {
      if (state.stick) scroll.scrollTop = scroll.scrollHeight;
      else if (fresh) scroll.scrollTop = state.top;
    }
  }
  function voiceCue(context, start) {
    try {
      if (!context || context.state !== 'running') return 0;
      const now = context.currentTime, duration = .10;
      const oscillator = context.createOscillator(), gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(start ? 660 : 880, now);
      oscillator.frequency.exponentialRampToValueAtTime(start ? 880 : 550, now + duration);
      gain.gain.setValueAtTime(.001, now);
      gain.gain.exponentialRampToValueAtTime(.075, now + .012);
      gain.gain.exponentialRampToValueAtTime(.001, now + duration);
      oscillator.connect(gain); gain.connect(context.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(now); oscillator.stop(now + duration + .005);
      return 110;
    } catch { return 0; }
  }
  function endVoiceCue(session) {
    if (!session.listening || session.endCueAt) return;
    session.endCueAt = performance.now() + voiceCue(session.context, false);
  }
  // AC7.2. One session owns the original draft, including during async startup.
  const VOICE={session:null,press:null};
  function voiceContext(){
    const c=SQNS_ASSISTANT.capture?.();
    return !c || c.busy || c.section==='loading' ? null :
      JSON.stringify([c.employee,c.patient,c.visit,c.card,c.hidden,c.revision,c.calendar?.revision]);
  }
  async function autoAllowed(op){
    const a=OMEGA_LINK.actor();
    try{
      const res=await SQNS_GCAL_SERVER.userPreferences({op,employeeId:a.employee});
      return res?.ok && (op!=='prefsGet' || !res.cached) && !res.conflicts?.assistant && !res.pendingSections?.includes('assistant') &&
        res.sections?.assistant?.effective?.voiceAutoSend===true;
    }catch{return false;}
  }
  function refreshVoice(){
    const session=VOICE.session,press=VOICE.press,held=!!press?.held,locked=!!session?.locked;
    const live=root.querySelector('.voice-live'),button=root.querySelector('.mic');
    const listening=session?.listening && !session.stopping;
    const status=session?.stopping?'Завершаю распознавание…':listening?'Слушаю…':
      active?'Останавливаю запрос…':'Подключаю микрофон…';
    live.hidden=!session;
    const rise=locked?40:press?.rise||0;
    live.classList.toggle('raised',rise>0);
    live.classList.toggle('locked',locked);
    if(session){
      live.querySelector('small').textContent=listening?(locked?'● Запись зафиксирована':'● Запись'):'Ассистент';
      const done=live.querySelector('[data-a=voice-done]');
      done.hidden=!locked || session.stopping;
      done.textContent=session.auto&&!session.changed?'Остановить и выполнить':'Остановить';
      live.querySelector('[data-a=voice-cancel-record]').hidden=!locked&&!session.stopping;
      live.querySelector('.voice-hint').hidden=!(held&&!locked);
      renderVoiceLive(live,session,status,true);
    }
    button.style.setProperty('--voice-rise',-rise+'px');
    button.style.setProperty('--voice-shift',(press?.side?press.shift:0)+'px');
    button.classList.toggle('voice-side',!!press?.side);
    button.classList.toggle('voice-held',held&&!press?.side);
    button.classList.toggle('voice-locked',locked);
    button.classList.toggle('recording',!!listening);
    button.title=locked?'Завершить диктовку':'Диктовать';
    button.setAttribute('aria-label',button.title);
    const gesture=root.querySelector('.voice-gesture');
    gesture.hidden=!press?.side || !(press.cancelRecord||press.saveRecord||press.ending);
    gesture.classList.toggle('ready',!!press?.ready);
    if(press?.side)gesture.textContent=(press.ready&&!press.saveRecord?'Отпустите · ':'')+
      (press.cancelRecord?'Отменить диктовку':press.saveRecord?'Оставить черновик':'Завершить диалог');
  }
  function finishVoice(s,text='',message='',allow=false){
    if(!s || VOICE.session!==s)return;
    VOICE.session=null;
    clearInterval(s.watch);
    s.rec?.cancel();
    endVoiceCue(s);
    if(s.context)setTimeout(()=>s.context.close().catch(()=>{}),Math.max(0,(s.endCueAt||0)-performance.now()));
    field._voiceAssembly=null;
    if(text)dictated=true;
    field.value=text?[s.draft.trimEnd(),text].filter(Boolean).join(' '):s.draft;
    field.readOnly=false;
    setStatus(message);layoutInput();refreshVoice();sync();
    if(allow && opened && !document.hidden && identity()===scope)void sendMessage();
  }
  function stopVoice(manual=false){
    const s=VOICE.session;
    if(!s || s.stopping)return;
    if(!s.listening){finishVoice(s,'','Запись ещё не началась. Дождитесь сигнала.');return;}
    s.stopping=true;s.manual=manual;
    endVoiceCue(s);refreshVoice();s.rec.finish();
  }
  async function startVoice(locked){
    if(VOICE.session || !opened || requiresReset || confirmMode || document.hidden || (active && active.phase!=='text'))return;
    if(!identity() || identity()!==scope){reset(true,true);setStatus('Проверьте вход в SQNS.');return;}
    SQNS_TTS.stop();
    const s=VOICE.session={locked,parts:[],partial:'',draft:field.value,origin:voiceContext(),auto:false};
    const current=()=>VOICE.session===s && opened && identity()===scope && !document.hidden;
    function observe(){
      if(!current()){finishVoice(s);return;}
      if(!s.changed && (!s.origin || voiceContext()!==s.origin)){s.changed=true;refreshVoice();}
    }
    s.watch=setInterval(observe,200);
    field.readOnly=true;setStatus();refreshVoice();sync();
    try{
      s.context=new AudioContext();void s.context.resume().catch(()=>{});
      const pref=autoAllowed('prefsGet');
      if(active){
        const previous=active;
        await cancelTurn(previous);
        if(!current())return;
        if(!previous.confirmed || active || requiresReset){finishVoice(s,'','Остановка ответа не подтверждена.');return;}
      }
      flush(last);
      if(!chat){
        const fresh=await SQNS_ASSISTANT.start();
        if(!current()){void fresh.end().catch(()=>{});return;}
        chat=fresh;
      }
      s.auto=await pref && !s.draft.trim();
      if(!current())return;
      s.rec=SQNS_VOICE.record(chat,{
        ready(){if(current()){s.listening=true;voiceCue(s.context,true);refreshVoice();}},
        text(assembly){
          if(!current() || !assembly)return;
          s.assembly=assembly;
          updateVoiceV2(null,field,s,'');
          renderVoiceLive(root.querySelector('.voice-live'),s,'Слушаю…');
        },
        async final(value,auto){
          if(!current()){finishVoice(s);return;}
          endVoiceCue(s);
          const text=value.trim();
          if(!text){finishVoice(s,'','Не расслышал речь. Попробуйте ещё раз.');return;}
          const send=s.stopping && !s.manual && auto && s.auto && await autoAllowed('prefsPeek');
          if(!current()){finishVoice(s);return;}
          observe();
          finishVoice(s,text,s.changed?'Карта или визит изменились. Проверьте черновик.':
            !s.stopping?'Достигнут лимит записи. Проверьте черновик.':
            !send?'Проверьте черновик.':'',send&&!s.changed);
        },
        cancel(){finishVoice(s);},
        error(code){finishVoice(s,'',code==='NotAllowedError'?'Разрешите доступ к микрофону в браузере.':
          code==='NotFoundError'?'Микрофон не найден.':'Диктовка прервана. Проверьте микрофон и подключение.');}
      });
    }catch(e){finishVoice(s,'',accessError(e.message)?'Нет доступа к Омеге.':'Не удалось начать диктовку. Проверьте подключение и микрофон.');}
  }
  function abortVoice(){
    clearTimeout(VOICE.press?.timer);VOICE.press=null;
    if(VOICE.session)finishVoice(VOICE.session);
    else if(root)refreshVoice();
  }
  function bindVoice(){
    const mic=root.querySelector('.mic');
    mic.addEventListener('contextmenu',e=>e.preventDefault());
    root.querySelector('.voice-live-scroll').addEventListener('scroll',e=>voiceLiveScrollState(e.target));
    root.addEventListener('click',e=>{
      if(!e.isTrusted)return;
      const a=e.target.closest('button')?.dataset.a;
      if(a==='voice-cancel-record')abortVoice();
      if(a==='voice-done')stopVoice();
      if(a==='voice' && e.detail===0 && !mic.disabled)VOICE.session?stopVoice():void startVoice(true);
    });
    mic.addEventListener('pointerdown',e=>{
      if(!e.isTrusted || !e.isPrimary || e.button!==0 || mic.disabled || VOICE.press)return;
      e.preventDefault();
      if(VOICE.session){stopVoice();return;}
      mic.setPointerCapture(e.pointerId);
      const p=VOICE.press={id:e.pointerId,x:e.clientX,y:e.clientY,rise:0,held:false};
      p.timer=setTimeout(()=>hold(p),290);
    });
    function hold(p){
      if(VOICE.press!==p || p.held || p.side)return;
      clearTimeout(p.timer);p.held=true;void startVoice(false);
    }
    mic.addEventListener('pointermove',event=>{
      const press=VOICE.press;
      if(!press || press.id!==event.pointerId || VOICE.session?.locked)return;
      const travel=press.y-event.clientY,dx=event.clientX-press.x;
      if(!press.held && (press.side || Math.abs(dx)>=12 && Math.abs(dx)>Math.abs(travel)*1.25)){
        clearTimeout(press.timer);press.side=true;press.shift=Math.max(0,Math.min(76,dx));
        press.ending=dx>0 && !active && !!(chat || last || field.value.trim());
        press.ready=dx>=52 && press.ending;refreshVoice();return;
      }
      if(!press.held && travel>=18)hold(press);
      if(!press.held)return;
      if(press.saveRecord || !press.cancelRecord && dx>=52 && dx>Math.abs(travel)*1.25){
        if(!press.saveRecord){press.saveRecord=press.side=press.ready=true;stopVoice(true);}
        press.shift=Math.min(76,Math.max(0,dx));press.rise=0;
      }else if(press.cancelRecord || dx<=-52 && -dx>Math.abs(travel)*1.25){
        press.cancelRecord=press.side=press.ready=true;
        finishVoice(VOICE.session);press.shift=Math.max(-76,Math.min(0,dx));press.rise=0;
      }else{
        press.rise=Math.max(0,Math.min(40,travel/1.4));
        if(VOICE.session && travel>=56)VOICE.session.locked=true;
      }
      refreshVoice();
    });
    function release(e){
      const p=VOICE.press;
      if(!p || p.id!==e.pointerId)return;
      clearTimeout(p.timer);VOICE.press=null;
      if(e.type!=='pointerup'){if(!p.saveRecord)abortVoice();}
      else if(p.side){if(p.ready && p.ending)ask('end');}
      else if(!p.held)void startVoice(true);
      else if(!VOICE.session?.locked)stopVoice();
      refreshVoice();
    }
    for(const name of ['pointerup','pointercancel','lostpointercapture'])mic.addEventListener(name,release);
    window.addEventListener('blur',()=>{if(VOICE.press)abortVoice();});
  }
  let dictated=false,voiceOnly=true,dialogueSound=null,audioReply=null;
  function refreshTTS(){
    const tts = SQNS_TTS, toggle = root?.querySelector('[data-a=tts-toggle]');
    if (!toggle || !tts) return;
    const pending = tts.busy && !tts.playing;
    toggle.classList.toggle('audible',!!tts.playing);
    toggle.classList.toggle('armed',!!(tts.armed || tts.busy));
    toggle.setAttribute('aria-pressed',String(!!tts.armed));
    toggle.setAttribute('aria-busy',String(!!pending));
    const label = tts.busy ? (pending ? 'Отменить подготовку звука' : 'Остановить озвучку') :
      tts.armed ? 'Автоозвучка включена. Удерживайте для выключения' :
      'Озвучить ответ. Удерживайте для автоозвучки';
    toggle.title=label;
    toggle.setAttribute('aria-label',label+'. Синтезированный голос ИИ');
  }


  function bindTTS(){
    const tts=SQNS_TTS,button=root.querySelector('[data-a=tts-toggle]');
    let timer,held=false;
    function soundAction(hold){
      if(!opened || document.hidden || !scope || identity()!==scope || VOICE.session || confirmMode)return;
      if((tts.busy && !hold) || tts.armed){
        if(!tts.busy && !hold)return;
        dialogueSound=false;tts.disable();return;
      }
      if(tts.busy)tts.stop();
      if(!hold && audioReply && chat && !active)return void tts.replay(audioReply,chat.audio);
      dialogueSound=true;void tts.enable();
    }
    button.addEventListener('pointerdown',e=>{
      if(!e.isTrusted || !e.isPrimary || e.button!==0)return;
      held=false;button.setPointerCapture(e.pointerId);
      timer=setTimeout(()=>{held=true;soundAction(true);},450);
    });
    for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,()=>clearTimeout(timer));
    button.addEventListener('contextmenu',e=>e.preventDefault());
    button.addEventListener('click',e=>{if(e.isTrusted && (!held || !e.detail))soundAction(false);});
    window.addEventListener('omega-tts-state',()=>{
      refreshTTS();
      if(tts.status && tts.status!=='Озвучка…')setStatus(tts.status);
    });
    window.addEventListener('omega-sound-notice',()=>setStatus('Синтезированный голос ИИ. Ответ могут услышать окружающие.'));
    refreshTTS();
  }
  function mount() {
    if(host){if(!host.isConnected)document.body.append(host);return;}
    host=document.createElement('div');host.id='sqns-omega-assistant';
    root=host.attachShadow({mode:'closed'});
    root.innerHTML='<style>'+CSS+'</style><section class="panel" role="region" aria-label="Диалог с Омегой" inert>'+
      '<header class="hd"><div class="brand"><img alt="" draggable="false"><strong>ОМЕГА</strong></div>'+
      voiceIcon('tts-toggle','Озвучка','<path d="M3 8h3l4-4v12l-4-4H3zM13 7q3 3 0 6m2-8q5 5 0 10"/>')+
      button('new','Новый диалог','new')+button('hide','Свернуть диалог','hide')+button('end','Завершить диалог','end')+'</header>'+
      '<div class="thread-wrap"><div class="thread" role="log" aria-label="Переписка" aria-live="polite"></div>'+
      button('bottom','К последнему сообщению','bottom','hidden').replace('icon bottom','icon jump')+'</div>'+
      '<div class="composer">'+voiceMarkup()+'<div class="notice global" role="status" hidden></div><div class="actions"><textarea rows="1" placeholder="Напишите сообщение…" aria-label="Сообщение Омеге"></textarea>'+
      '<button type="button" class="icon mic" data-a="voice" data-action="mic" aria-label="Диктовать" disabled><span class="nav-well">'+voiceSVG('<path d="M3 9v2m3-4v6m4-10v14m4-10v6m3-4v2"/>')+'<i class="voice-indicator" hidden></i></span></button>' +button('send','Отправить','send','disabled')+'</div></div>'+
      '<div class="confirm" role="dialog" aria-labelledby="confirm-title" hidden><div class="confirm-box"><strong id="confirm-title" class="confirm-title"></strong>'+
      '<p>История текущего разговора и его контекст будут очищены.</p><div class="confirm-actions"><button type="button" class="plain" data-action="keep">Продолжить</button><button type="button" class="plain yes" data-action="yes"></button></div></div></div></section>';
    root.querySelector('.brand img').src=SQNS_OMEGA_LOGO;
    panel=root.querySelector('.panel');thread=root.querySelector('.thread');field=root.querySelector('textarea');send=root.querySelector('.send');
    jump=root.querySelector('.jump');confirmation=root.querySelector('.confirm');globalNotice=root.querySelector('.global');
    bindTTS();bindVoice();refreshVoice();root.addEventListener('click',action);
    root.addEventListener('keydown',e=>e.stopPropagation());
    field.addEventListener('input',()=>{if(!field.value.trim())dictated=false;layoutInput();sync();});
    field.addEventListener('keydown',e=>{
      if(e.isTrusted && e.key==='Enter' && !e.shiftKey && !e.isComposing){e.preventDefault();if(!active && !confirmMode)void sendMessage();}
    });
    thread.addEventListener('scroll',scrollState,{passive:true});
    document.body.append(host);sync();
  }
  function init() {
    if(location.origin!=='https://app2.sqns.ru' || !/^\/admin(?:\/|$)/.test(location.pathname))return;
    window.addEventListener('click',e=>{
      const control=dock();
      if(e.isTrusted && control && e.composedPath().includes(control)){
        if(opened)hide();else show();
      }
    },true);
    window.addEventListener('keydown',e=>{
      if(!opened || !e.isTrusted || e.key!=='Escape')return;
      e.preventDefault();e.stopImmediatePropagation();
      if(VOICE.session || VOICE.press){abortVoice();return;}
      if(confirmMode){confirmMode='';confirmation.hidden=true;sync();field.focus({preventScroll:true});}
      else hide();
    },true);
    document.addEventListener('visibilitychange',()=>{if(document.hidden){abortVoice();flush(last);}});
    window.addEventListener('pagehide',()=>reset(false,true));
    window.addEventListener('storage',()=>{if(scope && identity()!==scope)reset(false,true);});
    setInterval(()=>{
      if(scope && identity()!==scope)reset(false,true);
      if(host && !host.isConnected && document.body)document.body.append(host);
      dockState();
    },500);
  }
  return {init,hide};
})();
