// The Boox shell: pen mode and the Papier look, with a fake window.PolskiPen. Usage: node boox.js [PORT]  (exits 1 on any failure)
//  1. without PolskiPen nothing changes: no Papier, no pen frame, the text field as before
//  2. with PolskiPen: Papier (white, black, no transitions), pen mode on, the pad opens over the frame (top half, room for the
//     shell's buttons under it); the live "read as" line; a right top-1 counts right (logged as a pen answer); the pad closes
//  3. a wrong top-1 with the right answer among the other candidates: Źle odczytane → counts as right, logged as a misread;
//     a wrong top-1 without it: no Źle odczytane; the recogniser never decides the grade
//  4. ⌨ Klawiatura types one answer; the next question uses the pen again
//  5. the model is not ready: a clear message, nothing submitted, typing still works; ready again → the usual line
//  6. the shell closes the pad (Back): a message, tapping the frame opens it again; scrolling closes and reopens
//  7. the copybook (Nie wiem → each line written with the pen)
//  8. Ustawienia: pen mode off → the keyboard; Motyw; Wersja aplikacji syncs first, then calls setSource
//  9. a late polskipen:ready switches pen mode and Papier on; the result is laid out in the page in Papier
// 10. offline: after one visit the live page (service worker) runs the pen and Papier code with no network
// 11. progress stays keyed by term id
const {chromium}=require('playwright-core');const PORT=process.argv[2]||'8765',BASE='http://127.0.0.1:'+PORT+'/';
const FAKE=`(()=>{const P=window.__pen={calls:[],model:'ready',source:'live',write:null};
 const rect=b=>{const r=b&&b.getBoundingClientRect?b.getBoundingClientRect():b||{};return {x:r.left!=null?r.left:r.x,y:r.top!=null?r.top:r.y,w:r.width!=null?r.width:r.w,h:r.height!=null?r.height:r.h}};
 const ink={w:600,h:200,s:[[10,100,0,50,40,30,90,120,60],[120,60,200,160,140,260]]};
 window.PolskiPen={available:true,_native:true,
  info(){return {shell:'boox-android',version:'test',onyx:true,engine:'onyx',source:P.source,liveUrl:'https://ian-cailliau.github.io/Polish/',model:P.model}},
  open(box,lang,opts){P.calls.push(['open',rect(box),lang,opts||{}])},close(){P.calls.push(['close'])},clear(){P.calls.push(['clear'])},
  done(){P.calls.push(['done']);if(P.write!==null){const c=P.write;setTimeout(()=>window.onPenResult&&window.onPenResult(P.model==='ready'?{candidates:c,scores:null,ink,final:true,lang:'pl',engine:'onyx'}:{candidates:[],scores:null,ink,final:true,lang:'pl',engine:'onyx',error:'model-not-ready'}),10)}},
  setSource(s){P.calls.push(['setSource',s])}};})();`;
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});const fails=[];const F=(ok,m)=>{console.log((ok?'✓ ':'✗ ')+m);if(!ok)fails.push(m)};const errs=[];
 const W=936,H=1248;
 const page=async(o={})=>{const ctx=o.ctx||await b.newContext({viewport:{width:W,height:H}});if(o.fake!==false&&!o.late)await ctx.addInitScript(FAKE);const p=await ctx.newPage();p.on('pageerror',e=>errs.push(e.message));
  if(!o.sw)await p.route('**/sw.js',r=>r.abort());await ctx.route(/fonts\.(googleapis|gstatic)\.com/,r=>r.fulfill({status:200,contentType:/css2/.test(r.request().url())?'text/css':'font/woff2',body:''}));
  await p.goto(BASE);await p.waitForTimeout(300);if(!o.keep){await p.evaluate(()=>{localStorage.clear();S={};saveLocal()});await p.reload();await p.waitForTimeout(300)}return {p,ctx}};
 const calls=p=>p.evaluate(()=>window.__pen?window.__pen.calls.slice():[]);
 const clearCalls=p=>p.evaluate(()=>{if(window.__pen)window.__pen.calls.length=0});
 const ask=(p,id,st)=>p.evaluate(([id,st])=>{const it=ITEMS.find(x=>x.id===id);start([{it,st:st||'write',slot:'fix'},{it:ITEMS.find(x=>x.id==='v:być:1'),st:'write',slot:'fix'}],'test',false)},[id,st]);
 const answer=p=>p.evaluate(()=>{const q=sess.queue[sess.i].q;return q.accept[0]});
 const last=p=>p.evaluate(()=>{const l=sess.log[sess.log.length-1],e=AL.events().slice(-1)[0];return {res:l&&l.res,given:l&&l.given,ev:e}});
 const fire=(p,r)=>p.evaluate(r=>window.onPenResult(r),r);
 const ID='v:mieć:1';

 // 1. no PolskiPen: nothing changes
 {const {p,ctx}=await page({fake:false});
  const r=await p.evaluate(()=>({paper:document.documentElement.dataset.paper||null,shell:document.documentElement.dataset.shell||null,bg:getComputedStyle(document.documentElement).getPropertyValue('--paper').trim().toLowerCase(),pen:PEN.on()}));
  F(!r.paper&&!r.shell&&r.bg==='#f2ede5'&&!r.pen,`without PolskiPen: no Papier, no shell, the cream page, pen mode off (${r.bg})`);
  await ask(p,ID);const q=await p.evaluate(()=>({box:!!document.querySelector('.penbox'),focus:document.activeElement&&document.activeElement.id,keys:!document.querySelector('#tf .keys').hidden,im:document.getElementById('ti').getAttribute('inputmode')}));
  F(!q.box&&q.focus==='ti'&&q.keys&&q.im===null,`…a written question has the text field, focused, with the ogonki keys, and no pen frame`);
  await p.fill('#ti',await answer(p));await p.click('#tf .check');const l=await last(p);
  F(l.res==='right'&&!l.ev.x,`…and a typed answer is graded and logged as before (${l.res}, x ${JSON.stringify(l.ev.x)})`);
  const sv=await p.evaluate(()=>{settingsView();return {pen:!!document.getElementById('pen-set'),src:!!document.getElementById('src-set'),theme:!!document.querySelector('[data-paper-k]')}});
  F(!sv.pen&&!sv.src&&!sv.theme,'…and Ustawienia has no Pisanie, Wersja aplikacji or Motyw');
  await ctx.close()}

 // 2. with PolskiPen
 const {p,ctx}=await page();
 {const r=await p.evaluate(()=>{const cs=getComputedStyle(document.documentElement);return {paper:document.documentElement.dataset.paper||null,shell:document.documentElement.dataset.shell||null,bg:cs.getPropertyValue('--paper').trim().toLowerCase(),ink:cs.getPropertyValue('--ink').trim().toLowerCase(),pen:PEN.on()}});
  F(r.paper==='1'&&r.shell==='1'&&r.bg==='#ffffff'&&r.ink==='#000000'&&r.pen,`in the shell: Papier (white page, black ink) and pen mode on (${r.bg}, ${r.ink})`);
  await clearCalls(p);await ask(p,ID);await p.waitForTimeout(150);
  const s=await p.evaluate(()=>{const bx=document.querySelector('#tf .penbox'),ti=document.getElementById('ti'),tr=getComputedStyle(document.querySelector('.check')).transitionDuration;
   return {box:!!bx,rect:bx&&bx.getBoundingClientRect().toJSON(),strip:document.querySelector('#tf .penstrip')&&document.querySelector('#tf .penstrip').getBoundingClientRect().toJSON(),im:ti.getAttribute('inputmode'),focus:document.activeElement===ti,keys:document.querySelector('#tf .keys').hidden,tr,bead:getComputedStyle(document.querySelector('.beads i')).borderRadius,vh:innerHeight}});
  const c=await calls(p),op=c.find(x=>x[0]==='open');
  F(s.box&&s.im==='none'&&!s.focus&&s.keys,`a written question gets the pen frame; the text field shows the reading (no keyboard, no ogonki keys)`);
  F(!!op&&op[2]==='pl'&&op[3].pauseMs===900&&Math.abs(op[1].y-s.rect.y)<1&&Math.abs(op[1].h-s.rect.height)<1,`the pad opens over the frame, Polish, reading after a 900 ms pause (${op&&JSON.stringify(op[1])})`);
  F(s.rect.y<s.vh/2&&s.rect.y+s.rect.height+68<=s.vh&&s.strip.top>=s.rect.bottom&&s.strip.bottom>=s.rect.bottom+68,`the frame starts in the top half, with the 68 px strip for the shell's buttons under it (frame ${Math.round(s.rect.y)}–${Math.round(s.rect.bottom)}, strip to ${Math.round(s.strip.bottom)}, screen ${s.vh})`);
  F(/^0s/.test(s.tr)&&s.bead==='0px','Papier: no transitions, the progress is a segmented bar');
  await fire(p,{candidates:['ma','mą'],scores:null,ink:{w:1,h:1,s:[]},final:false,lang:'pl',engine:'onyx'});
  F(await p.inputValue('#ti')==='ma','a pause gives the live reading in the answer line ("ma")');
  const A=await answer(p);await p.evaluate(a=>window.__pen.write=[a,'cos'],A);await clearCalls(p);await p.click('#tf .check');await p.waitForTimeout(150);
  const l=await last(p),c2=await calls(p);
  F(c2[0]&&c2[0][0]==='done'&&l.res==='right'&&l.given===A&&l.ev.x&&l.ev.x.pen===1,`Sprawdź asks for the final reading; a right top-1 ("${A}") counts right, logged as a pen answer (${l.res}, x ${JSON.stringify(l.ev.x)})`);
  F(c2.some(x=>x[0]==='close')&&await p.evaluate(()=>!document.querySelector('#misr')),'the pad closes on the result; no Źle odczytane on a right answer');
  const sh=await p.evaluate(()=>{const s=document.querySelector('.fb.sheet');return {pos:getComputedStyle(s).position,anim:getComputedStyle(s).animationName,pen:[...document.querySelectorAll('#tf .penbox')].every(x=>x.hidden||!x.offsetParent)}});
  F(sh.pos==='static'&&sh.anim==='none'&&sh.pen,`Papier: the result is in the page (not a sliding sheet), the frame is gone (${sh.pos}, ${sh.anim})`);
  // the next question: the pad opens again
  await clearCalls(p);await p.click('#nx');await p.waitForTimeout(150);F((await calls(p)).some(x=>x[0]==='open'),'Dalej → the next written question opens the pad again');
 }

 // 3. misread
 {await p.evaluate(id=>{S[id]={b:3,n:4,w:0,f:dayKey(),due:0,lr:'r'};save()},ID);await ask(p,ID);await p.waitForTimeout(120);const A=await answer(p);
  const wrongTop=A.replace(/m/,'n');await p.evaluate(([w,a])=>window.__pen.write=[w,'xyz',a],[wrongTop,A]);await p.click('#tf .check');await p.waitForTimeout(150);
  const l=await last(p);const m=await p.evaluate(()=>({btn:!!document.querySelector('#misr'),txt:(document.querySelector('.penres')||{}).textContent||'',svg:!!document.querySelector('.penres svg.ink polyline'),lvl:S['v:mieć:1'].b}));
  F(l.res!=='right'&&l.given===wrongTop,`a wrong top-1 is graded as read ("${wrongTop}": ${l.res}), even though the right answer is a candidate`);
  F(m.btn&&/Odczytane jako/.test(m.txt)&&m.txt.includes(wrongTop)&&m.svg,'…the result shows the ink, “Odczytane jako …” and Źle odczytane');
  const eid=l.ev.id;await p.click('#misr');await p.waitForTimeout(120);
  const after=await p.evaluate(eid=>{const e=AL.events().filter(x=>x.ev==='amend').slice(-1)[0],l=sess.log.find(x=>x.eid===eid);return {e,res:l&&l.res,lvl:S['v:mieć:1'].b,i:sess.i}},eid);
  F(after.res==='right'&&after.e&&after.e.ref===eid&&after.e.res==='right'&&after.e.x&&after.e.x.mr===1&&after.e.x.rd===wrongTop&&after.e.x.ok===A,`Źle odczytane → counts as right, logged as a misread (amend ${JSON.stringify(after.e&&after.e.x)})`);
  F(after.lvl===4,`…the level moves as for a right answer (3 → ${after.lvl})`);
  const wire=await p.evaluate(()=>{const w=AL.wire(),d=ENGINE.log.decode(JSON.parse(JSON.stringify(w)));return d.events.filter(e=>e.ev==='amend'&&e.x&&e.x.mr).length});
  F(wire>=1,'…and the misread survives the wire format (so it syncs)');
  await ask(p,ID);await p.waitForTimeout(120);await p.evaluate(()=>window.__pen.write=['qqq','zzz','www']);await p.click('#tf .check');await p.waitForTimeout(150);
  const n=await p.evaluate(()=>({btn:!!document.querySelector('#misr'),box:!!document.querySelector('.penres'),res:sess.log[sess.log.length-1].res}));
  F(n.res==='wrong'&&!n.btn&&n.box,'a wrong top-1 without the right answer among the candidates: wrong, no Źle odczytane');
 }

 // 4. keyboard
 {await ask(p,ID);await p.waitForTimeout(120);await clearCalls(p);await p.click('.penstrip .kbd');await p.waitForTimeout(60);
  const k=await p.evaluate(()=>({box:!!document.querySelector('#tf .penbox'),im:document.getElementById('ti').getAttribute('inputmode'),focus:document.activeElement&&document.activeElement.id,keys:!document.querySelector('#tf .keys').hidden}));
  F(!k.box&&k.im===null&&k.focus==='ti'&&k.keys&&(await calls(p)).some(x=>x[0]==='close'),'⌨ Klawiatura: the pad closes, the text field and the ogonki keys are back');
  await p.fill('#ti',await answer(p));await clearCalls(p);await p.click('#tf .check');const l=await last(p);
  F(l.res==='right'&&!l.ev.x&&!(await calls(p)).some(x=>x[0]==='done'),'…the typed answer is graded as typed (no pen mark, no reading asked)');
  await p.click('#nx');await p.waitForTimeout(150);F(await p.evaluate(()=>!!document.querySelector('#tf .penbox')),'…and the next question has the pen again');
 }

 // 5. model not ready
 {await p.evaluate(()=>window.__pen.model='downloading');await ask(p,ID);await p.waitForTimeout(120);
  const m1=await p.evaluate(()=>document.querySelector('#tf .penmsg').textContent);
  F(/Pobieram model pisma/.test(m1)&&/Klawiatura/.test(m1),`model downloading: the strip says so and points to the keyboard (“${m1}”)`);
  const n0=await p.evaluate(()=>sess.log.length);await p.evaluate(()=>window.__pen.write=['ma']);await p.click('#tf .check');await p.waitForTimeout(150);
  const m2=await p.evaluate(()=>({n:sess.log.length,msg:document.querySelector('#tf .penmsg').textContent,warn:document.querySelector('#tf .penmsg').classList.contains('warn')}));
  F(m2.n===n0&&/Pobieram/.test(m2.msg)&&m2.warn,'Gotowe while the model is not ready (error model-not-ready): nothing is submitted, the message stays');
  await p.evaluate(()=>{window.__pen.model='ready';window.onPenStatus({lang:'pl',model:'ready'})});
  const m3=await p.evaluate(()=>document.querySelector('#tf .penmsg').textContent);F(/Pisz rysikiem/.test(m3),`model ready (onPenStatus): the usual line (“${m3}”)`);
  await p.click('.penstrip .kbd');await p.fill('#ti',await answer(p));await p.click('#tf .check');F((await last(p)).res==='right','typing works meanwhile');
  await p.evaluate(()=>{window.onPenStatus({lang:'pl',model:'failed'})});await ask(p,ID);await p.waitForTimeout(120);
  F(/nie jest pobrany/.test(await p.evaluate(()=>document.querySelector('#tf .penmsg').textContent)),'model download failed: the strip says so');
  await p.evaluate(()=>window.onPenStatus({lang:'pl',model:'ready'}));
 }

 // 6. the shell closes the pad; scrolling
 {await ask(p,ID);await p.waitForTimeout(120);await p.evaluate(()=>window.onPenClose({reason:'back'}));
  const c=await p.evaluate(()=>({msg:document.querySelector('#tf .penmsg').textContent,open:document.querySelector('#tf .penbox').classList.contains('open')}));
  F(/Pole zamknięte/.test(c.msg)&&!c.open,'the shell closed the pad (Back): the strip says how to open it again');
  await clearCalls(p);await p.click('#tf .penbox');F((await calls(p)).some(x=>x[0]==='open'),'…tapping the frame opens the pad again');
  await clearCalls(p);await p.evaluate(()=>window.onPenClose({reason:'layout'}));await p.waitForTimeout(500);F((await calls(p)).some(x=>x[0]==='open'),'a rotation (reason layout): the pad opens again by itself');
  await clearCalls(p);await p.evaluate(()=>{document.body.style.minHeight='3000px';scrollTo(0,40)});await p.waitForTimeout(80);const c1=await calls(p);await p.waitForTimeout(400);const c2=await calls(p);
  const op=c2.filter(x=>x[0]==='open').pop(),y=await p.evaluate(()=>document.querySelector('#tf .penbox').getBoundingClientRect().top);
  F(c1[0]&&c1[0][0]==='close'&&op&&Math.abs(op[1].y-y)<1,`scrolling closes the pad at once and opens it again where the frame is now (y ${op&&Math.round(op[1].y)})`);
  await p.evaluate(()=>{scrollTo(0,0);document.body.style.minHeight=''});await p.waitForTimeout(400);
  // a gap sentence: the Polish before the gap goes to the shell as preContext; a whole sentence gets none
  const gid=await p.evaluate(()=>{const it=ITEMS.find(it=>{if(it.tmp)return false;try{const q=it.make('write');return !q.choose&&!q.table&&!q.reveal&&/\S ?___/.test(q.prompt)&&/^[A-ZŁŚŻŹĆ]/.test(q.prompt)}catch(e){return false}});return it&&it.id});
  if(gid){await clearCalls(p);await p.evaluate(id=>{S._bk={};ITEMS.forEach(x=>{if(x.block)S._bk[x.block]=1});S[id]={b:3,n:4,w:0,f:dayKey(),due:0};start([{it:ITEMS.find(x=>x.id===id),st:'write',slot:'fix'}],'test',false)},gid);await p.waitForTimeout(150);
   const g=await p.evaluate(()=>({pr:sess.queue[sess.i].q.prompt,kind:sess.queue[sess.i].q.kind}));const op2=(await calls(p)).filter(x=>x[0]==='open').pop();
   if(g.kind==='type')F(!!op2&&op2[3].preContext===undefined,`a gap sentence (“${g.pr}”): no preContext by default (it can pull a mistake towards the right word)`);
   await clearCalls(p);await p.evaluate(id=>{localStorage.setItem('pl-pen-ctx','1');start([{it:ITEMS.find(x=>x.id===id),st:'write',slot:'fix'}],'test',false)},gid);await p.waitForTimeout(150);
   const g2=await p.evaluate(()=>sess.queue[sess.i].q.prompt),op3=(await calls(p)).filter(x=>x[0]==='open').pop(),want=g2.split('___')[0].split('→').pop().replace(/^\s+/,'').slice(-20);
   F(!!op3&&op3[3].preContext===want,`…with pl-pen-ctx = 1 the Polish before the gap goes as preContext (“${op3&&op3[3].preContext}”)`);await p.evaluate(()=>localStorage.removeItem('pl-pen-ctx'))}
  await clearCalls(p);await p.evaluate(()=>home());await p.waitForTimeout(60);F((await calls(p)).some(x=>x[0]==='close')&&!(await p.evaluate(()=>PEN.cur())),'leaving the question (home) closes the pad');
 }

 // 7. the copybook
 {  // copybook
  await p.evaluate(id=>{S[id]={b:3,n:4,w:0,f:dayKey(),due:0};save()},ID);await ask(p,ID);await p.waitForTimeout(120);await p.click('#dunno');await p.waitForTimeout(200);
  const d0=await p.evaluate(()=>({box:!!document.querySelector('#fb .penbox'),di:!!document.getElementById('di'),im:document.getElementById('di')&&document.getElementById('di').getAttribute('inputmode'),t:document.querySelector('.cb')&&document.querySelector('.cb').dataset.t}));
  F(d0.box&&d0.di&&d0.im==='none',`Nie wiem → the copybook: each line is written on the pad (“${d0.t}”)`);
  await fire(p,{candidates:[d0.t],scores:null,ink:null,final:false});F(await p.evaluate(()=>document.getElementById('di').value)===d0.t,'…the live reading fills the line');
  await p.evaluate(t=>window.__pen.write=[t],d0.t);await p.click('#df .check');await p.waitForTimeout(150);
  const d1=await p.evaluate(()=>({ok:document.querySelectorAll('.cb .cbm.ok').length,box:!!document.querySelector('#fb .penbox')}));
  F(d1.ok===1&&d1.box,`…Sprawdź reads the line: line 1 right, the frame is there for line 2 (${d1.ok} right)`);
  for(let k=0;k<2;k++){await p.click('#df .check');await p.waitForTimeout(150)}
  await p.waitForTimeout(1300);F(await p.evaluate(()=>!document.getElementById('df')),'…three lines written with the pen finish the copybook');
 }

 // 8. Ustawienia
 {await p.evaluate(()=>{home();settingsView()});await p.waitForTimeout(100);
  const s=await p.evaluate(()=>({pen:!!document.getElementById('pen-on'),checked:document.getElementById('pen-on').checked,pause:document.getElementById('pen-pause').checked,model:document.getElementById('pen-model').textContent,src:[...document.querySelectorAll('[data-src-k]')].map(x=>x.dataset.srcK+':'+x.getAttribute('aria-pressed')).join(),txt:document.getElementById('src-set').textContent,mis:document.getElementById('pen-set').textContent}));
  F(s.pen&&s.checked&&s.pause&&/gotowy/.test(s.model)&&s.src==='live:true,bundled:false',`Ustawienia in the shell: Pisanie (pen on, read after a pause, model ${s.model}) and Wersja aplikacji (live chosen)`);
  F(/z sieci \(aktualizuje się\) \/ wbudowana \(offline\)/.test(s.txt)&&/separate storage/.test(s.txt)&&/1/.test(s.mis),'…with the line on the two copies (separate storage, sync brings progress over) and the misreads logged');
  await p.click('#pen-pause');F(await p.evaluate(()=>localStorage.getItem('pl-pen-pause'))==='0'&&await p.evaluate(()=>PEN.pauseMs())===0,'Odczytaj po przerwie off → the pad reads only on Gotowe (pauseMs 0)');await p.click('#pen-pause');
  await p.click('#pen-on');F(await p.evaluate(()=>localStorage.getItem('pl-pen'))==='0','pen mode off is kept on this device');
  await clearCalls(p);await ask(p,ID);await p.waitForTimeout(150);
  const k=await p.evaluate(()=>({box:!!document.querySelector('.penbox'),focus:document.activeElement&&document.activeElement.id}));
  F(!k.box&&k.focus==='ti'&&!(await calls(p)).some(x=>x[0]==='open'),'…then a written question has the text field and the pad never opens');
  await p.evaluate(()=>{localStorage.setItem('pl-pen','1');home();settingsView()});
  // source: no sync set up → asks to tap again; then switches
  await clearCalls(p);await p.evaluate(()=>{window.syncInfo=()=>({on:false,busy:false,msg:''})});await p.click('[data-src-k="bundled"]');await p.waitForTimeout(60);
  const s1=await p.evaluate(()=>document.getElementById('src-msg').textContent);F(!(await calls(p)).some(x=>x[0]==='setSource')&&/not set up/.test(s1),`no sync set up: the first tap warns (“${s1}”)`);
  await p.click('[data-src-k="bundled"]');await p.waitForTimeout(60);F((await calls(p)).some(x=>x[0]==='setSource'&&x[1]==='bundled'),'…the second tap switches (setSource bundled)');
  // with sync: sync first, then setSource
  await clearCalls(p);await p.evaluate(()=>{let busy=false;window.syncInfo=()=>({on:true,busy,msg:''});window.syncNow=async()=>{window.__pen.calls.push(['sync']);busy=true;await new Promise(r=>setTimeout(r,200));busy=false}});
  await p.click('[data-src-k="bundled"]');await p.waitForTimeout(500);let c=(await calls(p)).map(x=>x[0]+(x[1]?':'+x[1]:''));
  F(c.join()==='sync,setSource:bundled',`sync set up: Wersja aplikacji syncs first, then switches (${c.join(' → ')})`);
  await clearCalls(p);await p.evaluate(()=>{window.syncInfo=()=>({on:true,busy:false,msg:'Could not reach GitHub.'});window.syncNow=async()=>{window.__pen.calls.push(['sync'])}});
  await p.click('[data-src-k="bundled"]');await p.waitForTimeout(200);c=(await calls(p)).map(x=>x[0]);
  F(c.join()==='sync'&&/Sync did not work/.test(await p.evaluate(()=>document.getElementById('src-msg').textContent)),'a failed sync: no switch, the reason is shown; tapping again switches anyway');
  await p.click('[data-src-k="bundled"]');await p.waitForTimeout(200);F((await calls(p)).filter(x=>x[0]==='setSource').length===1,'…(second tap: setSource)');
  // Motyw
  await p.evaluate(()=>{home();settingsView()});await p.click('[data-paper-k="0"]');const t0=await p.evaluate(()=>({paper:document.documentElement.dataset.paper||null,bg:getComputedStyle(document.documentElement).getPropertyValue('--paper').trim().toLowerCase()}));
  await p.click('[data-paper-k="1"]');const t1=await p.evaluate(()=>document.documentElement.dataset.paper||null);
  F(!t0.paper&&t0.bg!=='#ffffff'&&t1==='1','Motyw: Kraków switches Papier off in the shell, Papier back on');
 }
 // 11. progress keyed by term id
 {const k=await p.evaluate(()=>{const ids=new Set(ITEMS.map(x=>x.id));return Object.keys(S).filter(k=>k[0]!=='_'&&!ids.has(k))});
  F(k.length===0,`progress only has term ids (and _ keys) after pen answers, misreads and the copybook (${k.join(',')||'none other'})`)}
 await ctx.close();

 // 9. a late polskipen:ready
 {const {p,ctx}=await page({late:true});await ask(p,ID);await p.waitForTimeout(100);
  const b0=await p.evaluate(()=>({box:!!document.querySelector('.penbox'),paper:document.documentElement.dataset.paper||null}));
  await p.evaluate(FAKE);await p.evaluate(()=>window.dispatchEvent(new Event('polskipen:ready')));await p.waitForTimeout(150);
  const b1=await p.evaluate(()=>({box:!!document.querySelector('#tf .penbox'),paper:document.documentElement.dataset.paper||null,shell:document.documentElement.dataset.shell||null,open:window.__pen.calls.some(x=>x[0]==='open')}));
  F(!b0.box&&!b0.paper&&b1.box&&b1.paper==='1'&&b1.shell==='1'&&b1.open,'the bridge arrives after the page (polskipen:ready): pen mode and Papier switch on, the open question gets the pad');
  await ctx.close()}

 // 10. offline: after one visit, the live page (service worker) runs pen mode with no network
 {const ctx=await b.newContext({viewport:{width:W,height:H}});await ctx.addInitScript(FAKE);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/,r=>r.fulfill({status:200,contentType:/css2/.test(r.request().url())?'text/css':'font/woff2',body:''}));
  const p=await ctx.newPage();p.on('pageerror',e=>errs.push(e.message));await p.goto(BASE);await p.evaluate(()=>navigator.serviceWorker.ready);await p.reload();await p.waitForTimeout(600);
  const ctl=await p.evaluate(()=>!!navigator.serviceWorker.controller);await ctx.setOffline(true);await p.reload();await p.waitForTimeout(600);
  await ask(p,ID);await p.waitForTimeout(150);const A=await answer(p);await p.evaluate(a=>window.__pen.write=[a],A);await p.click('#tf .check');await p.waitForTimeout(150);
  const o=await p.evaluate(()=>({paper:document.documentElement.dataset.paper,res:sess.log[sess.log.length-1].res,online:navigator.onLine}));
  F(ctl&&!o.online&&o.paper==='1'&&o.res==='right',`offline after one visit (service worker): Papier and a pen answer work with no network (${o.res})`);
  await ctx.setOffline(false);await ctx.close()}

 if(errs.length)console.log('errors',errs);F(!errs.length,'no page errors');
 await b.close();console.log(fails.length?`✗ ${fails.length} Boox checks failed`:'✓ Boox checks hold');process.exitCode=fails.length?1:0})();
