// Device infrastructure: offline first, sync hardening, device detection and the diagnostic page.
// Usage: node devices.js [PORT]   (serve the built folder first; exits 1 on any failure)
//  1. offline: sw.js saves the app, the diagnostic page and the icons on the first visit; both open with no network
//  2. stale-while-revalidate: a new build is not shown until it is saved; then swUpdateReady turns true and a reload shows it
//  3. sync: runs again when the network comes back (online event); pendingCount() = answers the gist does not have yet;
//     storage.persist() is asked for once; a setup link …/#token=… saves the token and leaves the address bar clean
//  4. device(): Supernote, Boox, phone, desktop from the user agent, the model and the screen; e-ink from (monochrome)
//  5. nomad-test.html: every check has a result, the handwriting checks judge exactly what was written, copy results,
//     black and white only, big targets
// The test serves the build through its own small server (same files), so it can put a “new build” in place for step 2.
const http=require('http'),{chromium}=require('playwright-core');const PORT=process.argv[2]||'8765',UP='http://127.0.0.1:'+PORT;
const fails=[];const F=(ok,m)=>{console.log((ok?'✓ ':'✗ ')+m);if(!ok)fails.push(m);return ok};
const over={};
const srv=http.createServer(async(req,res)=>{const path=req.url.split('?')[0];
 try{if(over[path]){res.writeHead(200,{'content-type':over[path].type,'cache-control':'no-cache'});return res.end(over[path].body)}
  const r=await fetch(UP+req.url);res.writeHead(r.status,{'content-type':r.headers.get('content-type')||'application/octet-stream','cache-control':'no-cache'});res.end(Buffer.from(await r.arrayBuffer()))}
 catch(e){res.writeHead(502);res.end(String(e))}});
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));const BASE='http://127.0.0.1:'+srv.address().port+'/';
 const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});
 const errs=[];const watch=p=>p.on('pageerror',e=>errs.push(e.message));
 /* GitHub is never reached: a fake gist (as in sync.js) */
 const G={exists:false,files:{},patches:0,down:false};
 const fakeGitHub=async ctx=>{await ctx.route('https://api.github.com/**',async r=>{if(G.down)return r.abort('internetdisconnected');const u=new URL(r.request().url()),m=r.request().method(),body=r.request().postData();
  const view=()=>({id:'g1',description:'polski-test-1 progress',files:Object.fromEntries(Object.entries(G.files).map(([k,v])=>[k,{content:v,truncated:false}]))});
  if(u.pathname==='/gists'&&m==='GET')return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(G.exists?[{id:'g1',description:'polski-test-1 progress'}]:[])});
  if(u.pathname==='/gists'&&m==='POST'){G.exists=true;Object.entries(JSON.parse(body).files).forEach(([k,v])=>G.files[k]=v.content);return r.fulfill({status:201,contentType:'application/json',body:JSON.stringify(view())})}
  if(u.pathname==='/gists/g1'&&m==='GET')return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(view())});
  if(u.pathname==='/gists/g1'&&m==='PATCH'){G.patches++;Object.entries(JSON.parse(body).files).forEach(([k,v])=>G.files[k]=v.content);return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(view())})}
  if(u.pathname==='/rate_limit')return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({rate:{limit:60,remaining:59}})});
  return r.fulfill({status:404,body:'{}'})});
  /* no real fonts in the test: the font requests get an empty answer */
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/,r=>r.fulfill({status:200,contentType:/css2/.test(r.request().url())?'text/css':'font/woff2',body:''}))};

 /* 1. offline */
 {const ctx=await b.newContext({viewport:{width:702,height:936}});await fakeGitHub(ctx);const p=await ctx.newPage();watch(p);
  await p.goto(BASE);await p.evaluate(()=>navigator.serviceWorker.ready);await p.reload();await p.waitForTimeout(800);
  const st=await p.evaluate(async()=>{const keys=await caches.keys();const c=await caches.open(keys.find(k=>/^polski-/.test(k)));const urls=(await c.keys()).map(r=>new URL(r.url).pathname.split('/').pop());
   return {ctl:!!navigator.serviceWorker.controller,keys,urls,ready:window.swUpdateReady}});
  F(st.ctl&&st.keys.length===1&&/^polski-[0-9a-f]{10}$/.test(st.keys[0]),`sw.js takes control after the first visit, with one versioned cache (${st.keys.join(', ')})`);
  F(['index.html','nomad-test.html','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png'].every(f=>st.urls.includes(f))&&st.urls.some(u=>/css2/.test(u)||u===''),`it saved the app, the diagnostic page, the icons, the manifest and the font stylesheet (${st.urls.length} files)`);
  F(st.ready===false,'swUpdateReady is false while nothing new is waiting');
  await ctx.setOffline(true);await p.reload();await p.waitForTimeout(600);
  const off=await p.evaluate(()=>({items:typeof ITEMS!=='undefined'&&ITEMS.length,home:!!document.querySelector('#app')&&document.querySelector('#app').innerText.length>50}));
  F(off.items>0&&off.home,`with no network the app opens from the saved copy (${off.items} terms, home screen drawn)`);
  await p.goto(BASE+'nomad-test.html');await p.waitForSelector('#c-off .st',{timeout:8000}).catch(()=>{});
  const nt=await p.evaluate(()=>({h1:document.querySelector('h1')&&document.querySelector('h1').textContent,off:document.querySelector('#c-off .st')&&document.querySelector('#c-off .st').textContent}));
  F(/device test/.test(nt.h1||'')&&nt.off==='PASS',`and the diagnostic page opens offline too, and says so (Opened offline: ${nt.off})`);
  await ctx.setOffline(false);

  /* 2. a new build: the saved copy is shown first, the new one is saved in the background and announced */
  await p.goto(BASE);await p.waitForTimeout(500);
  const html=await (await fetch(UP+'/index.html')).text(),sw=await (await fetch(UP+'/sw.js')).text();
  over['/index.html']=over['/']={type:'text/html; charset=utf-8',body:html.replace('</body>','<div id="new-build-mark" hidden></div></body>')};
  over['/sw.js']={type:'text/javascript',body:sw.replace(/const V="polski-[0-9a-f]+"/,'const V="polski-0000000001"')};
  await p.reload();await p.waitForTimeout(300);
  const first=await p.evaluate(()=>!!document.getElementById('new-build-mark'));
  F(!first,'after a new build, the next open still shows the saved copy at once (stale-while-revalidate)');
  let ready=false;for(let k=0;k<30&&!ready;k++){await p.waitForTimeout(200);ready=await p.evaluate(()=>window.swUpdateReady)}
  F(ready,'…and swUpdateReady turns true once the new version is saved (for “Nowa wersja · odśwież”)');
  await p.reload();await p.waitForTimeout(500);
  const second=await p.evaluate(async()=>({mark:!!document.getElementById('new-build-mark'),keys:await caches.keys()}));
  F(second.mark,'a reload then shows the new build');
  let keys=second.keys;for(let k=0;k<20&&!(keys.length===1&&keys[0]==='polski-0000000001');k++){await p.waitForTimeout(200);keys=await p.evaluate(()=>caches.keys())}
  F(keys.length===1&&keys[0]==='polski-0000000001',`the new version has its own cache and the old one is deleted (${keys.join(', ')})`);
  delete over['/index.html'];delete over['/'];delete over['/sw.js'];await ctx.close()}

 /* 3. sync hardening */
 {const ctx=await b.newContext();await fakeGitHub(ctx);
  await ctx.addInitScript(()=>{try{const st=navigator.storage,orig=st.persist.bind(st);st.persist=()=>{localStorage.setItem('t-persist',String(+(localStorage.getItem('t-persist')||0)+1));return orig()}}catch(e){}});
  const p=await ctx.newPage();watch(p);await p.route('**/sw.js',r=>r.abort());
  const TOKEN='ghp_'+'a1b2c3d4e5'.repeat(4);
  await p.goto(BASE+'#token='+TOKEN+'&x=1');await p.waitForTimeout(1500);
  const s1=await p.evaluate(()=>({tok:localStorage.getItem('pl-gh-token'),href:location.href,hash:location.hash}));
  F(s1.tok&&s1.tok.startsWith('ghp_a1b2')&&!/token|ghp_/.test(s1.href)&&s1.hash==='#x=1',`a setup link …/#token=… saves the token and takes it out of the address bar (${s1.href.replace(BASE,'…/')})`);
  F(G.exists&&!!G.files['answers.json'],'and the device syncs with it straight away');
  const pend=()=>p.evaluate(()=>pendingCount());
  F(await pend()===0,'after a sync, pendingCount() is 0');
  await p.evaluate(()=>{['v:być:0','v:być:1'].forEach(id=>{S[id]={b:1,n:1,w:0,f:dayKey(),due:0};AL.add({term:id,ev:'answer',kind:'type',res:'right',sid:'t',att:1,mode:'learn'})});saveLocal()});
  F(await pend()===2,'two answers on the device: pendingCount() is 2');
  /* (routed requests ignore the offline switch, so the fake GitHub is taken down with it) */
  G.down=true;await ctx.setOffline(true);await p.evaluate(()=>syncNow());await p.waitForTimeout(400);
  F(await pend()===2,'a sync with no network leaves them pending');
  const before=G.patches;G.down=false;await ctx.setOffline(false);await p.waitForTimeout(1500);
  const ev=G.files['answers.json']?JSON.parse(G.files['answers.json']).e.length:0;
  F(G.patches>before&&ev>=2&&await pend()===0,`when the network comes back, the online event syncs at once (${G.patches-before} write, ${ev} answers in the gist, 0 pending)`);
  const info=await p.evaluate(()=>{const i=syncInfo();return {on:i.on,pending:i.pending,busy:i.busy}});
  F(info.on===true&&info.pending===0&&info.busy===false,'syncInfo() reports the sync state for the sync line');
  await p.reload();await p.waitForTimeout(500);await p.reload();await p.waitForTimeout(500);
  const ps=await p.evaluate(()=>({calls:+(localStorage.getItem('t-persist')||0),kept:localStorage.getItem('pl-persist'),st:window.persistState}));
  F(ps.calls===1&&/^(granted|denied)$/.test(ps.kept||'')&&ps.st===ps.kept,`storage.persist() is asked for once over three loads (${ps.calls} call, answer “${ps.kept}” kept)`);
  await ctx.close()}

 /* 4. device() */
 {const ctx=await b.newContext();const p=await ctx.newPage();watch(p);await p.route('**/sw.js',r=>r.abort());await p.goto(BASE);await p.waitForTimeout(300);
  const R=await p.evaluate(()=>{const v=[{lang:'pl-PL'}],none=[{lang:'en-US'}];return {
   nomadUA:device({ua:'Mozilla/5.0 (Linux; Android 11; A6 X2 Build/RP1A; wv) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36',w:702,h:936,voices:none,force:null}),
   nomadScreen:device({ua:'Mozilla/5.0 (Linux; Android 11; K) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',w:702,h:936,voices:v,force:null}),
   booxModel:device({ua:'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',model:'Go103',w:1240,h:1653,voices:v,force:null}),
   booxScreen:device({ua:'Mozilla/5.0 (Linux; Android 12; K) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',w:936,h:1248,voices:none,force:null}),
   iphone:device({ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',w:390,h:844,voices:v,force:null}),
   ipad:device({ua:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',touch:5,w:820,h:1180,voices:v,force:null}),
   mac:device({ua:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',touch:0,w:1512,h:982,voices:none,force:null}),
   galaxyNote:device({ua:'Mozilla/5.0 (Linux; Android 13; SM-N986B Galaxy Note 20) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',w:412,h:915,voices:v,force:null}),
   monoDesk:device({ua:'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0',w:1200,h:1600,mono:true,voices:none,force:null}),
   here:device(),forced:(localStorage.setItem('pl-device-kind','boox'),device())}});
  const k=o=>`${o.kind}${o.eink?' e-ink':''}${o.polishVoice?' pl-voice':''}`;
  F(R.nomadUA.kind==='supernote'&&R.nomadUA.eink&&!R.nomadUA.polishVoice,`Nomad by its name: ${k(R.nomadUA)}`);
  F(R.nomadScreen.kind==='supernote'&&R.nomadScreen.polishVoice,`Nomad by its 702 × 936 screen: ${k(R.nomadScreen)}`);
  F(R.booxModel.kind==='boox'&&R.booxModel.eink&&R.booxModel.model==='Go103',`Boox by the model Chrome reports (Go103): ${k(R.booxModel)}`);
  F(R.booxScreen.kind==='boox',`Boox Go 10.3 by its 936 × 1248 screen: ${k(R.booxScreen)}`);
  F(R.iphone.kind==='phone'&&!R.iphone.eink&&R.ipad.kind==='phone'&&R.galaxyNote.kind==='phone'&&!R.galaxyNote.eink,`iPhone, iPad and a Galaxy Note: phone (${k(R.iphone)} · ${k(R.ipad)} · ${k(R.galaxyNote)})`);
  F(R.mac.kind==='desktop'&&!R.mac.eink&&R.monoDesk.eink,`a Mac: desktop; a monochrome screen counts as e-ink (${k(R.mac)} · ${k(R.monoDesk)})`);
  F(R.here.kind==='desktop'&&typeof R.here.why==='string'&&R.forced.kind==='boox','this test browser is a desktop, and pl-device-kind forces a kind');
  await ctx.close()}

 /* 5. the diagnostic page */
 {const ctx=await b.newContext({viewport:{width:702,height:936}});await fakeGitHub(ctx);const p=await ctx.newPage();watch(p);
  await ctx.grantPermissions(['clipboard-read','clipboard-write']);
  const settle=()=>p.waitForFunction(()=>document.querySelectorAll('[id^="c-"] .st').length===12&&document.querySelector('#c-cache .st').textContent!=='WAIT'&&document.querySelector('#c-gh .st').textContent!=='WAIT',null,{timeout:8000}).catch(()=>{});
  await p.goto(BASE+'nomad-test.html');await settle();
  const rows=()=>p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('[id^="c-"]')].map(d=>[d.id.slice(2),d.querySelector('.st')?d.querySelector('.st').textContent:null])));
  let r=await rows();
  F(Object.keys(r).length===12&&Object.values(r).every(v=>/^(PASS|FAIL|WAIT|INFO)$/.test(v)),`all 12 checks show a result (${Object.entries(r).map(([k,v])=>k+' '+v).join(', ')})`);
  F(r.gh==='PASS'&&r.ls==='WAIT'&&r.idb==='WAIT'&&r.screen==='INFO','GitHub reachable; storage markers written (survival shows on the next visit); screen facts listed');
  await p.reload();await settle();await p.waitForFunction(()=>document.querySelector('#c-sw .st').textContent!=='WAIT',null,{timeout:5000}).catch(()=>{});r=await rows();
  F(r.ls==='PASS'&&r.idb==='PASS'&&r.sw==='PASS',`second visit: localStorage and IndexedDB kept, service worker in control (${r.ls}, ${r.idb}, ${r.sw})`);
  const hw=async(k,v)=>{await p.fill('#'+k,v);await p.click('#'+k+'b');return p.evaluate(k=>[document.querySelector('#c-'+k+' .st').textContent,document.querySelector('#c-'+k+' .dt').textContent],k)};
  const a1=await hw('hw1','książka'),a2=await hw('hw1','książka'),a3=await hw('hw1','Książka'),b1=await hw('hw2','ksiazka'),b2=await hw('hw2','książka');
  F(a1[0]==='PASS'&&a2[0]==='FAIL'&&/decomposed/.test(a2[1])&&a3[0]==='FAIL'&&/capital/.test(a3[1]),'handwriting a): książka passes; decomposed ogonki and an added capital are named');
  F(b1[0]==='PASS'&&b2[0]==='FAIL'&&/corrected/.test(b2[1])&&/U\+0105/.test(b2[1]),'handwriting b): the mistake ksiazka must stay; a keyboard that corrects it fails, letter codes shown');
  const attrs=await p.evaluate(()=>[...document.querySelectorAll('input')].every(i=>i.getAttribute('autocorrect')==='off'&&i.getAttribute('autocapitalize')==='off'&&i.getAttribute('spellcheck')==='false'&&i.getAttribute('autocomplete')==='off'));
  F(attrs,'the handwriting boxes have autocorrect, autocapitalize, spellcheck and autocomplete off');
  await p.click('#copy');await p.waitForTimeout(200);
  const copied=await p.evaluate(async()=>{let c='';try{c=await navigator.clipboard.readText()}catch(e){}return {c,box:document.getElementById('out').value,msg:document.getElementById('copied').textContent}});
  const lines=copied.box.split('\n').filter(l=>/^(PASS|FAIL|WAIT|INFO)/.test(l));
  F(lines.length===12&&(copied.c===copied.box||/selected/.test(copied.msg))&&/Handwriting: książka/.test(copied.box),`“Copy results” copies one line per check (${lines.length} lines; ${copied.msg})`);
  const look=await p.evaluate(()=>{const bad=[],small=[];const grey=c=>{const m=c.match(/[\d.]+/g);if(!m)return true;const [r,g,b,a]=m.map(Number);return a===0||(r===g&&g===b)};
   document.querySelectorAll('body, body *').forEach(el=>{const s=getComputedStyle(el);['color','backgroundColor','borderTopColor'].forEach(k=>{if(!grey(s[k]))bad.push(el.tagName+' '+k+' '+s[k])})});
   document.querySelectorAll('button, input').forEach(el=>{const r=el.getBoundingClientRect();if(r.height<54||r.width<54)small.push(el.id||el.tagName)});return {bad,small}});
  F(!look.bad.length,'black and white only (no colour anywhere)'+(look.bad.length?': '+look.bad.slice(0,3).join(' · '):''));
  F(!look.small.length,'every button and box is at least 54 px'+(look.small.length?': '+look.small.join(', '):''));
  await ctx.close()}

 F(!errs.length,'no errors'+(errs.length?': '+[...new Set(errs)].join(' | '):''));
 await b.close();srv.close();console.log(fails.length?`✗ ${fails.length} device checks failed`:'✓ device checks hold');process.exitCode=fails.length?1:0})().catch(e=>{console.log('✗ crashed:',e&&e.stack||e);process.exitCode=1;srv.close()});
