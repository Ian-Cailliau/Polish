"""Build the standalone (GitHub Pages) version of the Polski study app from the artifact page (src/app.html): index.html,
sw.js (offline first), the icons and manifest, nomad-test.html (device diagnostics) and dist/core.js (the shared core for
the Supernote plugin and the Boox shell)."""
import json, sys, re, os
from PIL import Image
HERE=os.path.dirname(os.path.abspath(__file__))+'/'
OUT=os.path.abspath(sys.argv[1] if len(sys.argv)>1 else HERE+'..')+'/'
os.makedirs(OUT,exist_ok=True)
src=open(HERE+'app.html').read()
# optional one-off import of progress (not needed any more: every device already merged it)
SEEDF=HERE+'seed.json'
seed=json.load(open(SEEDF)) if os.path.exists(SEEDF) else None
if seed: seed=seed.get('data',seed).get('s',{})
head='''<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="Polski">
<meta name="theme-color" content="#F2EDE5" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#161A24" media="(prefers-color-scheme: dark)">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="icon" type="image/png" href="icon-192.png">
<link rel="manifest" href="manifest.webmanifest">
<script>/* setup link …/#token=…(&gist=…): the sync token is saved on this device and taken out of the address bar at once */
(function(){try{var h=location.hash||'',m=/[#&]token=([^&]*)/.exec(h);if(!m)return;var t=decodeURIComponent(m[1]).trim(),g=/[#&]gist=([^&]*)/.exec(h);
 if(/^[A-Za-z0-9_-]{20,255}$/.test(t)){localStorage.setItem('pl-gh-token',t);localStorage.removeItem('pl-gh-synced');if(g&&/^[0-9a-f]{20,40}$/i.test(g[1]))localStorage.setItem('pl-gh-gist',g[1]);else localStorage.removeItem('pl-gh-gist')}
 var rest=h.replace(/^#/,'').split('&').filter(function(p){return p&&!/^(token|gist)=/.test(p)}).join('&');
 history.replaceState(history.state,'',location.pathname+location.search+(rest?'#'+rest:''))}catch(e){}})();</script>
<style>
:root{color-scheme:light;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
html{-webkit-text-size-adjust:100%;background:#F2EDE5}
@media (prefers-color-scheme: dark){html:not([data-theme="light"]){background:#161A24}}
html[data-theme="dark"]{background:#161A24}
body{margin:0;font:14px/1.4 system-ui,-apple-system,sans-serif}
img{max-width:100%}[hidden]{display:none!important}
</style>
</head><body>
'''
tail='''
<script>
/* ---------- sync between devices through a private GitHub gist ---------- */
(function(){
 const TK='pl-gh-token',GI='pl-gh-gist',DESC='polski-test-1 progress',API='https://api.github.com';
 const get=k=>{try{return localStorage.getItem(k)}catch(e){return null}},set=(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}};
 let state={msg:'',busy:false,last:null},timer=null,form=false,showTok=false;
 /* which answers the gist already has: after each sync, the newest answer time it holds and the answers at that time
    ('pl-gh-synced'); pendingCount() = answers on this device that are not in the gist yet */
 const SY='pl-gh-synced';
 const synced=()=>{try{return JSON.parse(get(SY)||'null')}catch(e){return null}};
 const markOf=evs=>{let t=-1;evs.forEach(e=>{if(e.t>t)t=e.t});return {t,ids:evs.filter(e=>e.t===t).map(e=>e.id)}};
 window.pendingCount=()=>{const ev=AL.events(),m=synced();if(!m)return ev.length;const at=new Set(m.ids||[]);return ev.filter(e=>e.t>m.t||(e.t===m.t&&!at.has(e.id))).length};
 const hdr=()=>({'Authorization':'Bearer '+get(TK),'Accept':'application/vnd.github+json','Content-Type':'application/json'});
 async function gh(path,opt){const r=await fetch(API+path,{...opt,headers:hdr()});if(!r.ok){const e=new Error(r.status===401?'The token was not accepted. Create a new one and paste it again.':r.status===403||r.status===404?'The token has no access to gists. Make sure the “gist” box is ticked.':'GitHub answered '+r.status+'.');e.status=r.status;throw e}return r.json()}
 async function findGist(){let id=get(GI);if(id)return id;
  const list=await gh('/gists?per_page=100');const g=list.find(x=>x.description===DESC);
  if(g){set(GI,g.id);return g.id}
  const c=await gh('/gists',{method:'POST',body:JSON.stringify({description:DESC,public:false,files:{'progress.json':{content:JSON.stringify(S)},'answers.json':{content:JSON.stringify(AL.wire())}}})});set(GI,c.id);return c.id}
 /* a gist file's text (GitHub cuts long files short in the API answer: the full text is at raw_url) */
 async function fileText(f){if(!f)return null;if(f.truncated){const r=await fetch(f.raw_url);if(!r.ok)throw new Error('GitHub answered '+r.status+'.');return r.text()}return f.content}
 async function syncNow(){if(!get(TK)||state.busy)return;state.busy=true;state.msg='Syncing…';draw();
  try{const id=await findGist();let g;try{g=await gh('/gists/'+id)}catch(e){if(e.status===404){set(GI,null);set(SY,null);state.busy=false;return syncNow()}throw e}
   const f=g.files&&g.files['progress.json'];let remote={};
   if(f){const txt=await fileText(f);try{remote=JSON.parse(txt)||{}}catch(e){remote={}}}
   /* the answer log (answers.json): merged as a union of events, so no answer is lost or counted twice */
   const fa=g.files&&g.files['answers.json'];let ra=null,raTxt=null;
   if(fa){raTxt=await fileText(fa);try{ra=JSON.parse(raTxt)}catch(e){ra=null}}
   const merged=mergeS(S,remote);
   /* always take in the other device's progress (the more-practised copy of each term wins, so a running round is safe) */
   {const before=JSON.stringify(S),logV=AL.version();S=merged;saveLocal();
    var aw=AL.mergeWire(ra);AL.seedFrom(S);if(aw)aw=AL.wire();var mk=aw?markOf(AL.events()):null;if(typeof exSynced==='function')exSynced();
    if((JSON.stringify(S)!==before||AL.version()!==logV)&&!sess&&view==='home')home()}
   const files={};
   if(JSON.stringify(merged)!==JSON.stringify(remote))files['progress.json']={content:JSON.stringify(merged)};
   /* aw is null when the remote log was written by a newer version of the app: it is left as it is */
   if(aw){const t=JSON.stringify(aw);if(t!==raTxt)files['answers.json']={content:t}}
   if(Object.keys(files).length)await gh('/gists/'+id,{method:'PATCH',body:JSON.stringify({files})});
   /* the gist now holds every answer that was on this device when the log was merged */
   if(mk)set(SY,JSON.stringify(mk));
   state.last=new Date();state.msg=''}
  catch(e){state.msg=e.message||'Could not reach GitHub. Progress is safe on this device and syncs next time.'}
  state.busy=false;draw()}
 window.onProgressSaved=()=>{if(!get(TK))return;clearTimeout(timer);timer=setTimeout(syncNow,4000)};
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')syncNow()});
 /* back online (the Nomad's Wi-Fi is often off): sync straight away */
 addEventListener('online',()=>syncNow());
 window.syncNow=syncNow;
 window.syncInfo=()=>({on:!!get(TK),busy:state.busy,last:state.last,msg:state.msg,pending:window.pendingCount()});
 function draw(){try{dispatchEvent(new Event('syncstate'))}catch(e){}const el=document.getElementById('sync');if(!el)return;const on=!!get(TK);
  if(form){el.innerHTML=`<span class="sy-box"><b>Sync between devices</b>
   <span>1. On GitHub, <a href="https://github.com/settings/tokens/new?scopes=gist&description=Polski%20sync" target="_blank" rel="noopener">create a token</a> with only the “gist” box ticked, then tap Generate token and copy it.</span>
   <span>2. Paste it here (it replaces any token saved before). Use the same token on your other device.</span>
   <input id="sy-in" type="password" autocomplete="off" placeholder="ghp_…" aria-label="GitHub token">
   <span class="sy-row"><button class="ghost" id="sy-save">Save and sync</button><button class="ghost" id="sy-x">Cancel</button></span></span>`;
   document.getElementById('sy-save').onclick=()=>{const v=document.getElementById('sy-in').value.trim();if(!v)return;set(TK,v);set(GI,null);set(SY,null);form=false;syncNow()};
   document.getElementById('sy-x').onclick=()=>{form=false;draw()};return}
  const t=state.last?state.last.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):null;
  el.innerHTML=on?`${state.msg&&state.msg!=='Syncing…'?L('Problem z synchronizacją','sync problem')+': '+esc(state.msg):state.msg==='Syncing…'?L('Synchronizuję…','syncing…','synchronizować, ja-form'):L('Zsynchronizowano','synced between your devices','past passive form')+(t?' · '+L('ostatnio','last')+' '+t:'')}<br><button class="sy-link" id="sy-now">${L('Synchronizuj teraz','sync now','synchronizować, imperative')}</button> · <button class="sy-link" id="sy-tok">${L('Pokaż token','show token for another device','pokazać, imperative')}</button> · <button class="sy-link" id="sy-chg">${L('Zmień token','change token','zmienić, imperative')}</button> · <button class="sy-link" id="sy-off">${L('Wyłącz','turn off','wyłączyć, imperative')}</button>
   ${showTok?`<span class="sy-box"><b>Your sync token</b><span>Paste it on your other device under “Sync between devices”. Keep it private: it gives access to your gists.</span><input id="sy-tokv" type="text" readonly value="${esc(get(TK))}"><span class="sy-row"><button class="ghost" id="sy-copy">Copy</button><button class="ghost" id="sy-hide">Hide</button></span></span>`:''}`
   :`${L('Postęp tylko na tym urządzeniu.','progress is saved on this device only','na + locative: tym urządzeniu = this device')} <button class="sy-link" id="sy-on">${L('Ustaw synchronizację','set up sync','ustawić, imperative · synchronizację = accusative')}</button>`;
  const b1=document.getElementById('sy-on');if(b1)b1.onclick=()=>{form=true;draw()};
  const b2=document.getElementById('sy-now');if(b2)b2.onclick=syncNow;
  const bt=document.getElementById('sy-tok');if(bt)bt.onclick=()=>{showTok=true;draw()};
  const bh=document.getElementById('sy-hide');if(bh)bh.onclick=()=>{showTok=false;draw()};
  const bc=document.getElementById('sy-copy');if(bc)bc.onclick=()=>{const v=document.getElementById('sy-tokv');navigator.clipboard&&navigator.clipboard.writeText(v.value).then(()=>{bc.textContent='Copied'},()=>{v.select()})||v.select()};
  const bg=document.getElementById('sy-chg');if(bg)bg.onclick=()=>{form=true;draw()};
  const b3=document.getElementById('sy-off');if(b3)b3.onclick=()=>{set(TK,null);set(GI,null);set(SY,null);state.last=null;state.msg='';draw()}}
 /* also sync each time the home screen is shown (at most every 20 s) */
 let lastHomeSync=0;const _home=window.home;window.home=function(){const r=_home.apply(this,arguments);
  if(!get(TK)){const a=document.getElementById('app');if(a&&!document.getElementById('sy-top')){a.insertAdjacentHTML('afterbegin','<button class="sybar" id="sy-top">'+ICON.nosync.replace('<svg','<svg class="sbi"')+L('Brak synchronizacji · ustaw','this device is not synced · set up sync','brak + genitive = no …, lack of …')+'</button>');document.getElementById('sy-top').onclick=()=>{settingsView();form=true;draw();const el=document.getElementById('sync');if(el)el.scrollIntoView({behavior:'smooth',block:'center'})}}}if(get(TK)&&Date.now()-lastHomeSync>20000){lastHomeSync=Date.now();setTimeout(syncNow,50)}return r};
 window.updSync=draw;if(!sess&&view==='home')window.home();draw();syncNow();
})();
</script>
<style>
.sy-link{background:none;border:0;padding:0;font:inherit;color:var(--blue);text-decoration:underline;cursor:pointer}
.sy-box{display:flex;flex-direction:column;gap:8px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;color:var(--ink)}
.sy-box a{color:var(--blue)}
.sy-box input{font:inherit;font-size:16px;padding:9px 10px;border-radius:9px;border:1.5px solid var(--line);background:var(--paper);color:var(--ink)}
.sy-row{display:flex;gap:8px}
.sybar{display:flex;align-items:center;gap:8px;width:100%;border:0;border-radius:12px;background:var(--pen-soft);color:var(--pen);font-weight:700;font-size:14px;padding:8px 12px;text-align:left}.sybar .sbi{width:20px;height:20px;flex:none}
#sy-top{border-color:var(--pen);color:var(--pen);background:var(--pen-soft)}
#sy-tokv{font-family:ui-monospace,Menlo,monospace;font-size:13px}
</style>
<script>
/* ---------- feedback: tap the button, tap anything, comment; sent as an issue to the app's GitHub repo ---------- */
(function(){
 const FQ='pl-fbq',REPO='Ian-Cailliau/Polish',API='https://api.github.com';
 const getQ=()=>{try{return JSON.parse(localStorage.getItem(FQ)||'[]')}catch(e){return []}},setQ=q=>{try{localStorage.setItem(FQ,JSON.stringify(q))}catch(e){}};
 const tok=()=>{try{return localStorage.getItem('pl-gh-token')}catch(e){return null}};
 const b=document.createElement('button');b.id='fbk';b.setAttribute('aria-label','Feedback');b.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M224,124h0a92,92,0,0,1-92,92H48a8,8,0,0,1-8-8V124a92,92,0,0,1,92-92h0A92,92,0,0,1,224,124Z" opacity="0.2"/><path d="M172,112a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h68A8,8,0,0,1,172,112Zm-8,24H96a8,8,0,0,0,0,16h68a8,8,0,0,0,0-16Zm68-12A100.11,100.11,0,0,1,132,224H48a16,16,0,0,1-16-16V124a100,100,0,0,1,200,0Zm-16,0a84,84,0,0,0-168,0v84h84A84.09,84.09,0,0,0,216,124Z"/></svg>';document.body.appendChild(b);
 const bar=document.createElement('div');bar.id='pickbar';bar.hidden=true;document.body.appendChild(bar);
 let picking=false,hov=null;
 const stopPick=()=>{picking=false;bar.hidden=true;document.body.classList.remove('picking');if(hov)hov.classList.remove('fbhov');hov=null};
 b.onclick=e=>{e.stopPropagation();if(picking)return stopPick();picking=true;document.body.classList.add('picking');
  bar.innerHTML=L('Wybierz, czego dotyczy uwaga','tap the thing you want to comment on','wybrać, imperative · uwaga = remark')+' <button class="sy-link" id="pick-x">'+L('Anuluj','cancel')+'</button>';bar.hidden=false;
  document.getElementById('pick-x').onclick=ev=>{ev.stopPropagation();stopPick()}};
 document.addEventListener('mouseover',e=>{if(!picking||e.target.closest('#fbk,#pickbar'))return;if(hov)hov.classList.remove('fbhov');hov=e.target;hov.classList.add('fbhov')});
 document.addEventListener('click',e=>{if(!picking||e.target.closest('#fbk,#pickbar,#fbsheet'))return;e.preventDefault();e.stopPropagation();const el=e.target;stopPick();openSheet(el)},true);
 function context(){const c=(typeof sess!=='undefined'&&sess&&sess.queue)?sess.queue[sess.i]:null,ti=document.getElementById('ti');
  return {screen:(sess&&c)?(sess.test?'mock test':sess.nut?'twardy orzech':'round'):view,round:sess?sess.title:null,item:c?c.it.id:null,prompt:c&&c.q?c.q.prompt:null,answer:c&&c.q?((c.q.accept&&c.q.accept[0])||c.q.mcAnswer||c.q.answer):null,typed:ti&&ti.value?ti.value:null,when:new Date().toISOString(),device:/iPhone|iPad/.test(navigator.userAgent)?'iPhone':/Mac|Windows|Linux/.test(navigator.userAgent)?'computer':'other'}}
 function openSheet(el){el.classList.add('fbsel');const snip=(el.innerText||el.textContent||'').trim().replace(/\\s+/g,' ').slice(0,240)||'(element without text)';const ctx=context();
  const sh=document.createElement('div');sh.id='fbsheet';sh.innerHTML=`<div class="fbs"><b>${L('Uwaga','feedback','lit. “remark”')}</b>
   <p class="fbsnip">${esc(snip)}</p><textarea id="fbtext" rows="4" placeholder="What is wrong, or what would you like? (English is fine)"></textarea>
   <p class="note" id="fbmsg"></p><div class="sy-row"><button class="check" id="fbsend">${L('Wyślij','send','wysłać, imperative')}</button><button class="ghost" id="fbcancel">${L('Anuluj','cancel')}</button></div></div>`;
  document.body.appendChild(sh);const close=()=>{sh.remove();el.classList.remove('fbsel')};
  document.getElementById('fbcancel').onclick=close;document.getElementById('fbtext').focus();
  document.getElementById('fbsend').onclick=async()=>{const txt=document.getElementById('fbtext').value.trim();if(!txt)return;
   const q=getQ();q.push({snip,txt,ctx});setQ(q);const m=await flush();document.getElementById('fbmsg').innerHTML=m;
   if(/^Sent/.test(m))setTimeout(close,900);else{document.getElementById('fbsend').hidden=true;document.getElementById('fbcancel').textContent='OK'}}}
 async function flush(){const q=getQ();if(!q.length)return '';const t=tok();
  if(!t)return 'Saved on this device. It is sent automatically once sync is set up (Ustawienia → Synchronizacja).';
  const left=[];let msg='Sent. Thanks!';
  for(const f of q){const body='**Selected:** '+f.snip+'\\n\\n**Comment:** '+f.txt+'\\n\\n```json\\n'+JSON.stringify(f.ctx,null,1)+'\\n```';
   const post=labels=>fetch(API+'/repos/'+REPO+'/issues',{method:'POST',headers:{'Authorization':'Bearer '+t,'Accept':'application/vnd.github+json','Content-Type':'application/json'},body:JSON.stringify({title:'Feedback: '+f.txt.slice(0,70),body,...(labels?{labels:['feedback']}:{})})});
   try{let r=await post(1);if(r.status===422)r=await post(0);
    if(!r.ok){left.push(f);msg=(r.status===401||r.status===403||r.status===404)?'Saved, not sent yet: your token cannot create issues. On GitHub open <a href="https://github.com/settings/tokens" target="_blank" rel="noopener">Settings → Tokens</a>, open your token, tick <b>public_repo</b> and tap Update token (the token itself stays the same). It is then sent automatically.':'Saved, not sent yet (GitHub answered '+r.status+'). It is retried automatically.'}}
   catch(e){left.push(f);msg='Saved, not sent yet: no connection. It is retried automatically.'}}
  setQ(left);return msg}
 setTimeout(flush,3000);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')flush()});
})();
</script>
<style>
#fbk{position:fixed;z-index:25;right:max(14px,env(safe-area-inset-right,0px));bottom:calc(86px + env(safe-area-inset-bottom,0px));width:46px;height:46px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--blue);display:grid;place-items:center;box-shadow:0 4px 14px rgba(0,0,0,.12);padding:0}
#fbk svg{width:24px;height:24px}#nav[hidden]~#fbk{bottom:calc(16px + env(safe-area-inset-bottom,0px))}
body.has-sheet #fbk,body.has-sheet #nav[hidden]~#fbk{bottom:calc(var(--sheet-h,0px) + 12px)}
body.picking #fbk{background:var(--blue);color:var(--on-blue)}
#pickbar{position:fixed;z-index:26;left:0;right:0;top:0;padding:calc(10px + env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px)) 10px max(16px,env(safe-area-inset-left,0px));background:var(--blue);color:var(--on-blue);font-weight:700;font-size:14.5px}
#pickbar .sy-link{color:inherit}
.fbhov{outline:2px dashed var(--blue)!important;outline-offset:2px}.fbsel{outline:3px solid var(--blue)!important;outline-offset:2px}
#fbsheet{position:fixed;z-index:30;inset:auto 0 0 0;padding:0 max(12px,env(safe-area-inset-right,0px)) calc(12px + env(safe-area-inset-bottom,0px)) max(12px,env(safe-area-inset-left,0px))}
.fbs{max-width:560px;margin:0 auto;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px;display:flex;flex-direction:column;gap:8px;box-shadow:0 -6px 30px rgba(0,0,0,.18)}
.fbsnip{margin:0;font-size:13.5px;color:var(--muted);background:var(--paper);border-radius:10px;padding:8px 10px;max-height:5.5em;overflow:auto}
#fbtext{font:inherit;font-size:16px;border:1.5px solid var(--line);border-radius:12px;padding:10px;background:var(--paper);color:var(--ink);resize:vertical}
</style>

<script>
/* persistent storage (the browser then never clears progress to make room): asked for once; the answer is kept in
   'pl-persist' and window.persistState (granted / denied / unsupported) */
(function(){const K='pl-persist',st=navigator.storage;let v=null;try{v=localStorage.getItem(K)}catch(e){}
 window.persistState=v||'unknown';if(!st||!st.persist||!st.persisted){window.persistState='unsupported';return}
 const keep=x=>{window.persistState=x;try{localStorage.setItem(K,x)}catch(e){}};
 st.persisted().then(p=>{if(p)return keep('granted');if(v)return;return st.persist().then(g=>keep(g?'granted':'denied'))}).catch(()=>{})})();
/* offline: sw.js serves the saved copy first and updates it in the background. window.swUpdateReady turns true (and a
   'swupdate' event fires) when a newer version has been saved: a reload shows it (window.swUpdate()) */
window.swUpdateReady=false;window.swUpdate=()=>location.reload();
if('serviceWorker' in navigator){const had=!!navigator.serviceWorker.controller;
 const ready=()=>{if(window.swUpdateReady)return;window.swUpdateReady=true;try{dispatchEvent(new Event('swupdate'))}catch(e){}};
 navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.type==='polski-update')ready()});
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had)ready()});
 addEventListener('load',()=>{navigator.serviceWorker.register('sw.js').then(reg=>{
  /* look for a new version when the app comes back to the front (at most hourly) and when the network returns */
  let at=Date.now();const look=()=>{if(Date.now()-at<36e5)return;at=Date.now();reg.update().catch(()=>{})};
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')look()});
  addEventListener('online',()=>{at=0;look()})}).catch(()=>{})})}
</script>
</body></html>
'''
body=src
a="drawNav();$('#t-home').onclick=()=>home();$('#t-sheet').onclick=sheet;$('#t-set').onclick=()=>settingsView();"
assert body.count(a)==1
import time
SEED_ID=str(int(time.time()))
if seed: body=body.replace(a,a+"\n/* progress carried over from the Claude version: merged once per seed, the more-practised copy of each term wins */\nconst SEED="+json.dumps(seed,ensure_ascii=False)+",SEED_ID='"+SEED_ID+"';\nif(S._seed!==SEED_ID){S=Object.keys(S).length?mergeS(S,SEED):JSON.parse(JSON.stringify(SEED));S._seed=SEED_ID;saveLocal()}")
import re as _re
body=_re.sub(r'<!--CLAUDE-ONLY-->.*?<!--/CLAUDE-ONLY-->','',body,flags=_re.S)
open(OUT+'index.html','w').write(head+body+tail)
im=Image.open(HERE+'icon.png').convert('RGB')
for n,sz in [('apple-touch-icon.png',180),('icon-192.png',192),('icon-512.png',512)]:
    im.resize((sz,sz),Image.LANCZOS).save(OUT+n,optimize=True)
json.dump({"name":"Polski · Hurra po polsku","short_name":"Polski","start_url":"./","scope":"./","display":"standalone",
 "background_color":"#F2EDE5","theme_color":"#3B4A79",
 "icons":[{"src":"icon-192.png","sizes":"192x192","type":"image/png"},{"src":"icon-512.png","sizes":"512x512","type":"image/png","purpose":"any maskable"}]},
 open(OUT+'manifest.webmanifest','w'),ensure_ascii=False,indent=1)
open(OUT+'.nojekyll','w').write('')
# the book exercises, encrypted (data/exercises.enc; the plain JSON is never built or committed): copied when building elsewhere
ENC=os.path.abspath(HERE+'../data/exercises.enc')
if os.path.exists(ENC) and os.path.abspath(OUT+'data/exercises.enc')!=ENC:
    import shutil
    os.makedirs(OUT+'data',exist_ok=True);shutil.copyfile(ENC,OUT+'data/exercises.enc')
pass  # README.md is maintained by hand

# ---------- dist/core.js: the device-independent part, for the Supernote plugin and the Boox shell ----------
# The regions of app.html marked /*CORE:BEGIN name*/ … /*CORE:END name*/ (whole sections, in file order) are wrapped by
# core-api.js into a UMD module that exposes PolskiCore. Names the regions use but the app defines elsewhere get stubs.
import hashlib
REG=re.compile(r'/\*CORE:BEGIN ([\w-]+)\*/\n(.*?)/\*CORE:END \1\*/',re.S)
regions=REG.findall(src)
names=[n for n,_ in regions]
assert len(names)==len(set(names)),'CORE region names must be unique'
assert src.count('/*CORE:BEGIN')==len(names)==src.count('/*CORE:END'),'every /*CORE:BEGIN name*/ needs its /*CORE:END name*/ (no nesting)'
for need in ['lex','rules','forms','explain','items','engine','merge','scoring','target','plan']:
    assert need in names,'CORE region missing: '+need
core_src='\n'.join('/* ---------- core region: %s ---------- */\n%s'%(n,c) for n,c in regions)
def decl(code):
    out=set(re.findall(r'^(?:const|let|var|function|class)\s+([\w$]+)',code,re.M))
    for l in re.findall(r'^(?:const|let|var)\s+(.*)$',code,re.M): out|=set(re.findall(r'(?:^|,)\s*([A-Za-z_$][\w$]*)\s*=',l))
    return out
have=decl(core_src)
# which teaching cards are concept cards (assembleRound: no warm-up for their sets); the cards themselves are UI
bsrc=src[src.index('const BLOCKS={'):src.index('const likeRows=')]
bkeys=[(m.group(1),m.start()) for m in re.finditer(r"(?m)^\s?'?([\w:.\-]+)'?\s*:\s*\{",bsrc)]
concept={k:{'concept':1} for i,(k,st) in enumerate(bkeys) if re.search(r'\bconcept:1\b',bsrc[st:(bkeys[i+1][1] if i+1<len(bkeys) else len(bsrc))])}
STUBS={'save':"const save=()=>{};  /* progress is not stored here: record() returns the new progress to the caller */",
 'BLOCKS':"const BLOCKS="+json.dumps(concept,ensure_ascii=False)+";  /* only which teaching cards are concept cards */",
 'PL_LETTER':"const PL_LETTER=WORD_RE;"}
stubs='\n'.join(v for k,v in STUBS.items() if k not in have)
api=open(HERE+'core-api.js').read()
pre,post=api.split('/*@REGIONS@*/')
mid,post=post.split('/*@STUBS@*/')
clash=(decl(pre+mid+post)-{'Math','Date','S','_G','_M','_D','_rng','_now'})&have
assert not clash,'core-api.js declares names the CORE regions use: %s'%sorted(clash)
VER=hashlib.sha1((src+api).encode()).hexdigest()[:10]
UMD=("/* PolskiCore "+VER+" · generated by src/build.py from the CORE regions of src/app.html and src/core-api.js. Do not edit:\n"
 "   change app.html (or core-api.js) and build again. UMD: require('./core.js') in Node / React Native, or a <script> tag\n"
 "   (window.PolskiCore). No DOM access. */\n"
 "(function(root,factory){if(typeof define==='function'&&define.amd)define([],factory);else if(typeof module==='object'&&module.exports)module.exports=factory();else root.PolskiCore=factory()})"
 "(typeof globalThis!=='undefined'?globalThis:typeof self!=='undefined'?self:this,function(){\n")
core=UMD+pre+core_src+'\n'+stubs+'\n'+mid+post.replace('@VERSION@',VER)+'\n});\n'
os.makedirs(OUT+'dist',exist_ok=True)
open(OUT+'dist/core.js','w').write(core)
# the manifest the Supernote plugin reads to update its core over Wi-Fi (devices/supernote-plugin/src/coreupdate.js)
API=int(re.search(r'\bapi:(\d+)',api).group(1))
open(OUT+'dist/core.json','w').write(json.dumps({'version':VER,'api':API,'chars':len(core),'sha1':hashlib.sha1(core.encode()).hexdigest()[:12]})+'\n')

# ---------- nomad-test.html: the diagnostic page for the Supernote Nomad and the Boox ----------
dev=re.search(r'/\*DEVICE:BEGIN\*/\n(.*?)/\*DEVICE:END\*/',src,re.S).group(1)
nt=open(HERE+'nomad-test.html').read().replace('/*@DEVICE@*/',dev).replace('@VERSION@',VER)
open(OUT+'nomad-test.html','w').write(nt)

# ---------- sw.js: offline first (the saved copy first, updated in the background), one cache per version ----------
FONT_CSS=re.search(r'href="(https://fonts\.googleapis\.com/css2\?[^"]+)"',src).group(1).replace('&amp;','&')
CORE_FILES=['./','index.html','nomad-test.html','manifest.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png']
OPTIONAL=[f for f in ['data/exercises.enc'] if os.path.exists(OUT+f)]
h=hashlib.sha1()
for f in CORE_FILES[1:]+OPTIONAL: h.update(open(OUT+f,'rb').read())
SWV='polski-'+h.hexdigest()[:10]
SW=open(HERE+'sw-template.js').read()
for k,v in {'@V@':SWV,'@FONT_CSS@':FONT_CSS,'@CORE@':CORE_FILES,'@OPTIONAL@':OPTIONAL}.items(): SW=SW.replace('"'+k+'"',json.dumps(v,ensure_ascii=False))
open(OUT+'sw.js','w').write(SW)
print('built', OUT+'index.html', '(progress import: %d terms)' % (len(seed) if seed else 0), '· dist/core.js', VER, '· sw', SWV)
