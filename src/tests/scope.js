// Study scope, textbook pages and the calendar (backend only: no screen uses them yet).
// Usage: node scope.js [PORT]  (exits 1 on any failure)
// Checks: LESSON_PAGES and pageOf() (every term has a page in its lesson, PG by id / family, an item's own pg wins, a family
// page outside the item's lesson is ignored), scopeOf() / inScope() for lesson and page scopes and the fallback to targetOf(),
// vis() keeping new terms inside the scope while met terms outside it stay in review, TGT() and readiness with a scope,
// _scope and _cal merging (newest set wins, tombstones, across a reset, order-independent), calEvents / nextEvents (weekly,
// skip, until) / testName / examEventOf, EXAM following the next test, and progress without _scope / _cal loading unchanged.
const {chromium}=require('playwright-core');const PORT=process.argv[2]||'8765';
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});const p=await b.newPage({viewport:{width:390,height:844}});
 const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.route('**/sw.js',r=>r.abort());
 await p.goto('http://127.0.0.1:'+PORT+'/');await p.evaluate(()=>{localStorage.clear()});await p.reload();await p.waitForTimeout(500);
 const R=await p.evaluate(()=>{const out=[];const F=(ok,m)=>out.push([!!ok,m]);const keep=JSON.stringify(S);const now0=Date.now();
  const byId=id=>ITEMS.find(i=>i.id===id),ids=a=>a.map(i=>i.id).sort().join(',');
  /* 1. pages */
  F(LESSON_PAGES.podr.length===21&&LESSON_PAGES.zesz.length===21,'LESSON_PAGES: 21 lessons in both books');
  F(['podr','zesz'].every(k=>LESSON_PAGES[k].every((r,l)=>r[0]<=r[1]&&(l===0||r[0]===LESSON_PAGES[k][l-1][1]+1))),'LESSON_PAGES: ranges ascend with no gaps (lesson n+1 starts after lesson n)');
  F(LESSON_PAGES.podr[2][0]===16&&LESSON_PAGES.podr[3].join()==='24,31'&&LESSON_PAGES.podr[4].join()==='32,41'&&LESSON_PAGES.podr[20].join()==='172,177','podręcznik: lesson 2 from p. 16, lesson 3 pp. 24–31, lesson 4 pp. 32–41, lesson 20 pp. 172–177');
  F(LESSON_PAGES.zesz[0][0]===4&&LESSON_PAGES.zesz[3].join()==='18,23'&&LESSON_PAGES.zesz[4].join()==='24,29'&&LESSON_PAGES.zesz[20].join()==='115,118','zeszyt: lesson 0 from p. 4, lesson 3 pp. 18–23, lesson 4 pp. 24–29, lesson 20 pp. 115–118');
  {const bad=ITEMS.filter(it=>{const pg=pageOf(it),r=lesPages(lesOf(it));return !(Number.isInteger(pg)&&pg>=r[0]&&pg<=r[1])});
   F(!bad.length,`every term (${ITEMS.length}) has a page inside its lesson`+(bad.length?': '+bad.slice(0,8).map(i=>i.id+'='+pageOf(i)).join(' '):''))}
  const PGx={'nar:Polak':24,'zaw:polityk':25,'zaw:lekarz':27,'v:mówić:3':29,'v:znać:0':24,'ins:mk':24,'tj3:adj':25,'rod:brat':34,'rod:wujek':32,'acc:f':38,'accp:na':39,'rodz:5':40,'mail:małpa':33,
   'rz:stół':16,'cz:wysoki':18,'n:3':12,'n:15':22,'qa:imie:en':10,'cl:13':7,'v:rozumieć:0':16,'kr:Polska:g':13};
  {const bad=Object.entries(PGx).filter(([id,pg])=>pageOf(id)!==pg);F(!bad.length,'pageOf by id and by family: '+Object.entries(PGx).map(([id,pg])=>`${id} p.${pageOf(id)}`).join(', '))}
  F(pageOf('nar:Polak')===pageOf(byId('nar:Polak')),'pageOf takes an id or an item');
  {const st4=STAGES.findIndex(s=>+s.les===4),st3=STAGES.findIndex(s=>+s.les===3);
   F(pageOf({id:'v:nowy:0',stage:st4})===32,'a family page outside the item\'s lesson is ignored (a new lesson 4 verb under v: gets p. 32, not p. 10)');
   F(pageOf({id:'nar:Polak',stage:st3,pg:27})===27&&pageOf({id:'x:y',stage:st4,lex:{pg:35}})===35,'an item\'s own pg (or its LEX entry\'s) wins over the table');
   F(pageOf({id:'zzz:1',stage:st3})===24,'an item without any page: its lesson\'s first page')}
  /* 2. scopeOf / inScope */
  const ctx={lessons:LES_IN_APP,DUE,LESSONS};
  let sc=scopeOf({_scope:{kind:'lessons',from:1,to:4,set:1}},now0,ctx);
  F(sc.kind==='lessons'&&sc.lessons.join()==='1,2,3,4'&&sc.label==='Lekcje 1–4'&&sc.upToPage===41&&!sc.auto,`lessons 1–4: ${JSON.stringify(sc)}`);
  sc=scopeOf({_scope:{kind:'lessons',from:4,to:4,set:1}},now0,ctx);F(sc.lessons.join()==='4'&&sc.label==='Lekcja 4','only lesson 4: “'+sc.label+'”');
  sc=scopeOf({_scope:{kind:'lessons',from:4,to:2,set:1}},now0,ctx);F(sc.lessons.join()==='2,3,4'&&sc.label==='Lekcje 2–4','from and to the wrong way round are swapped');
  sc=scopeOf({_scope:{kind:'page',book:'podr',upTo:45,set:1}},now0,ctx);
  F(sc.kind==='page'&&sc.upToPage===45&&sc.label==='Do strony 45'&&sc.lessons.join()==='0,1,2,3,4,5'&&sc.to===5,`up to page 45: ${JSON.stringify(sc)}`);
  {const T=targetOf({now:now0,lessons:LES_IN_APP,DUE,LESSONS,goal:{les:3,set:1}}).les;sc=scopeOf({_goal:{les:3,set:1}},now0,ctx);
   F(sc.auto&&T===3&&sc.lessons.join()==='0,1,2,3'&&sc.label==='Lekcje 0–3','no _scope: the target from targetOf() (_goal lesson 3 → lessons 0–3)');
   sc=scopeOf({_goal:{les:3,set:1}},now0,{...ctx,focus:'cur'});F(sc.auto&&sc.lessons.join()==='3'&&sc.label==='Lekcja 3','no _scope, focus “only the target lesson”: lesson 3');
   sc=scopeOf({_goal:{les:3,set:1},_scope:{kind:'auto',set:5}},now0,ctx);F(sc.auto&&sc.lessons.join()==='0,1,2,3','_scope {kind:auto} (back to automatic): the fallback again');
   sc=scopeOf({_scope:{kind:'page',upTo:0,set:5}},now0,ctx);F(sc.auto,'an invalid scope (page 0) falls back too')}
  {const L4={kind:'lessons',lessons:[4]},L01={kind:'lessons',lessons:[0,1]},L0={kind:'lessons',lessons:[0]};
   F(inScope(byId('rod:brat'),L4)&&!inScope(byId('nar:Polak'),L4)&&!inScope(byId('qa:imie:en'),L4),'inScope, lesson 4: rod:brat in, nar:Polak and qa:imie:en out');
   F(inScope(byId('qa:imie:en'),L01)&&inScope(byId('qa:imie:en'),L0)&&!inScope(byId('rz:stół'),L01),'inScope: lessons 0–1 are one block (lesson 0 alone takes them too)')}
  {const P29=scopeOf({_scope:{kind:'page',upTo:29,set:1}},now0,ctx),P30=scopeOf({_scope:{kind:'page',upTo:30,set:1}},now0,ctx);
   F(inScope(byId('nar:Polak'),P29)&&inScope(byId('v:mówić:0'),P29)&&!inScope(byId('cz3:inteligentny'),P29)&&inScope(byId('cz3:inteligentny'),P30)&&!inScope(byId('rod:brat'),P30)&&inScope(byId('rz:stół'),P29),
    'inScope, up to page 29: nar:Polak (24) and mówić (29) in, inteligentny (30) only from page 30, rod:brat (34) out, lesson 2 in')}
  /* 3. vis(): new terms only from the scope; met terms outside it stay */
  S={};SC_C=null;TGT_C=null;
  S._scope={kind:'lessons',from:4,to:4,set:Date.now()};S['nar:Polak']={b:2,n:3,w:0,f:dayKey(),due:0,lr:'r'};S['rz:stół']={b:0,n:1,w:1,f:dayKey(),due:0,lr:'w'};
  let v=vis(),P=piles(v);
  F(v.some(i=>i.id==='nar:Polak')&&v.some(i=>i.id==='rz:stół'),'scope lesson 4: terms met outside it (nar:Polak, rz:stół) stay in vis()');
  F(P.unseen.length>0&&P.unseen.every(i=>lesOf(i)===4),`scope lesson 4: every not-yet-met term in the pool is lesson 4 (${P.unseen.length})`);
  F(P.rev.some(i=>i.id==='nar:Polak')&&P.fix.some(i=>i.id==='rz:stół'),'met outside the scope: nar:Polak is a review, rz:stół a fix');
  F(!v.some(i=>!S[i.id]&&lesOf(i)!==4),'no unmet term outside the scope in vis()');
  {let ok=true,saw=false;for(let k=0;k<6;k++){const r=buildRound(vis());r.queue.forEach(e=>{if(e.slot==='new'&&lesOf(e.it)!==4)ok=false;if(e.it.id==='rz:stół')saw=true})}
   F(ok,'scope lesson 4: new rounds bring new terms only from lesson 4');F(saw,'…and the term to fix from lesson 2 still comes back')}
  F(TGT().les===4&&!TGT().auto,'TGT() with scope lesson 4: lesson 4');
  {S._t=null;const u0=today().u0,exp=ORDER.filter(it=>!S[it.id]&&!hidden(it)&&!paused(it)&&lesOf(it)===4).length;F(u0===exp,`daily goal: terms still to meet counted inside the scope (${u0})`)}
  S._scope={kind:'page',book:'podr',upTo:29,set:Date.now()};v=vis();P=piles(v);
  F(P.unseen.length>0&&P.unseen.every(i=>pageOf(i)<=29)&&P.unseen.some(i=>lesOf(i)===3)&&!P.unseen.some(i=>lesOf(i)===4),`scope up to page 29: new terms only from pages ≤ 29 (${P.unseen.length}, lesson 3 in, lesson 4 out)`);
  F(TGT().les===3,'TGT() with scope up to page 29: lesson 3');
  S._scope={kind:'lessons',from:21,to:22,set:Date.now()};F(TGT().les===Math.max(...LES_IN_APP.filter(l=>l<=22)),'TGT() with lessons not yet in the app: the highest lesson in the app');
  F(vis().every(i=>!!S[i.id]),'scope of lessons not in the app: only met terms stay (nothing new)');
  S._scope={kind:'lessons',from:4,to:4,set:Date.now()};refreshExam();
  {const rp=readyPool();F(rp.length&&rp.every(i=>lesOf(i)===4)&&!rp.some(i=>i.id==='nar:Polak'),'readiness with a scope: measured over the scope only (not the met terms outside it)')}
  F(inFocus(byId('rod:brat'))&&!inFocus(byId('nar:Polak')),'inFocus (deck pills) follows the scope');
  /* 4. no scope: exactly the old vis() */
  S={};SC_C=null;TGT_C=null;
  {let ok=true;const msg=[];for(const les of [2,3,4])for(const f of ['','cur']){S._goal={les,set:Date.now()};try{f?localStorage.setItem('pl-focus','cur'):localStorage.removeItem('pl-focus')}catch(e){}
    const T=TGT().les,cur=f==='cur',old=ITEMS.filter(it=>{const l=lesOf(it);return l<=T&&(!cur||l===T)&&!hidden(it)&&!paused(it)});
    if(ids(old)!==ids(vis())){ok=false;msg.push(les+f)};if(ids(readyPool())!==ids(vis())){ok=false;msg.push('ready'+les+f)}}
   try{localStorage.removeItem('pl-focus')}catch(e){}
   F(ok,'no _scope: vis() and readiness are exactly the old ones (target 2, 3, 4; with and without the focus)'+(msg.length?' ✗ '+msg.join(','):''))}
  S._scope={kind:'auto',set:Date.now()};S._goal={les:3,set:Date.now()};F(ids(vis())===ids(ITEMS.filter(it=>lesOf(it)<=3&&!hidden(it)&&!paused(it))),'_scope back to automatic: the target again');
  /* 5. merging */
  const s1={kind:'lessons',from:1,to:4,set:100},s2={kind:'page',book:'podr',upTo:45,set:200};
  F(mergeS({_scope:s1},{_scope:s2})._scope.upTo===45&&mergeS({_scope:s2},{_scope:s1})._scope.upTo===45,'_scope: the newest set wins, whichever device it is on');
  F(mergeS({_scope:s1},{})._scope.to===4&&mergeS({},{_scope:s1})._scope.to===4,'_scope: kept when only one device has it');
  {const t1={kind:'lessons',from:1,to:3,set:300},t2={kind:'lessons',from:2,to:3,set:300};F(JSON.stringify(mergeS({_scope:t1},{_scope:t2})._scope)===JSON.stringify(mergeS({_scope:t2},{_scope:t1})._scope),'_scope: the same set on two devices merges the same both ways')}
  {const a={'v:mieć:1':{b:2,n:3,w:0},_r:4,_goal:{les:2,set:5}},m=mergeS(a,JSON.parse(JSON.stringify(a)));F(!('_scope' in m)&&!('_cal' in m)&&JSON.stringify(m)===JSON.stringify(a),'progress without _scope / _cal merges as before (neither appears)')}
  const A={events:{e1:{kind:'test',date:'2026-12-14',from:2,to:4,set:100},e2:{kind:'homework',date:'2026-12-07',ex:['z3.1','z3.2'],set:100},e3:{kind:'lesson',date:'2026-12-07',repeat:'weekly',set:100}}};
  const B={events:{e1:{kind:'test',date:'2026-12-21',from:2,to:4,set:150},e2:{del:1,set:120},e4:{kind:'homework',date:'2026-12-10',set:90},e3:{del:1,set:50}}};
  {const m=mergeS({_cal:A},{_cal:B})._cal.events,m2=mergeS({_cal:B},{_cal:A})._cal.events;
   F(m.e1.date==='2026-12-21','_cal: the newer edit of an event wins (test moved to 21.12)');
   F(m.e2.del===1&&!calEvents({_cal:{events:m}}).some(e=>e.id==='e2'),'_cal: a newer tombstone deletes the event everywhere');
   F(!m.e3.del&&m.e3.repeat==='weekly','_cal: an older tombstone loses to a newer edit');
   F(m.e4&&m.e4.date==='2026-12-10','_cal: an event on one device only is kept');
   F(JSON.stringify(m)===JSON.stringify(m2),'_cal: merging gives the same calendar in either order');
   const mm=mergeS({_cal:{events:m}},{_cal:{events:m}})._cal.events;F(JSON.stringify(mm)===JSON.stringify(m),'_cal: merging with itself changes nothing')}
  {const x={kind:'test',date:'2026-12-14',les:3,set:400},y={del:1,set:400};F(mergeS({_cal:{events:{e:x}}},{_cal:{events:{e:y}}})._cal.events.e.del===1&&mergeS({_cal:{events:{e:y}}},{_cal:{events:{e:x}}})._cal.events.e.del===1,'_cal: on the same set a deletion wins, both ways')}
  {const m=mergeS({_z:9,'v:mieć:1':{b:1,n:1,w:0}},{_z:5,'v:mieć:1':{b:4,n:9,w:0},_cal:A,_scope:s2});
   F(m._z===9&&m['v:mieć:1'].n===1&&m._cal.events.e1&&m._scope&&m._scope.upTo===45,'after a reset the newer copy wins whole, but the calendar and the scope merge from both')}
  {const k=keepOnReset({_scope:s1,_cal:A,'v:mieć:1':{b:2},_r:3});F(k._scope.to===4&&k._cal.events.e1&&!('v:mieć:1' in k)&&!('_r' in k),'a reset keeps the scope and the calendar, nothing else')}
  /* 6. calendar functions */
  F(testName({kind:'test',les:3})==='Test · lekcja 3'&&testName({kind:'test',from:2,to:4})==='Test · lekcje 2–4'&&testName({kind:'test',from:4,to:2})==='Test · lekcje 2–4'&&testName({kind:'test',from:3,to:3})==='Test · lekcja 3'&&testName({kind:'test'})==='Test',
   'testName: “Test · lekcja 3”, “Test · lekcje 2–4”');
  const at=(y,m,d,h)=>new Date(y,m,d,h==null?9:h,0).getTime(),now=at(2026,11,3,12);
  const C={_cal:{events:{
   cls:{kind:'lesson',date:'2026-11-30',repeat:'weekly',skip:['2026-12-21'],until:'2027-01-11',set:1},
   hw:{kind:'homework',date:'2026-12-05',ex:['z4.3'],set:1},t1:{kind:'test',date:'2026-12-17',time:'10:30',from:3,to:4,set:1},
   old:{kind:'test',date:'2026-11-26',les:2,set:1},gone:{kind:'test',date:'2026-12-08',les:3,del:1,set:2},bad:{kind:'party',date:'2026-12-09',set:1},bad2:{kind:'test',date:'9.12',set:1}}}};
  {const ev=calEvents(C);F(ev.map(e=>e.id).join()==='old,cls,hw,t1','calEvents: live events by date, tombstones and invalid ones dropped ('+ev.map(e=>e.id).join()+')')}
  {const nx=nextEvents(C,now,8),s=nx.map(e=>e.id+'@'+e.date).join(' ');
   F(s==='hw@2026-12-05 cls@2026-12-07 cls@2026-12-14 t1@2026-12-17 cls@2026-12-28 cls@2027-01-04 cls@2027-01-11','nextEvents: weekly class expanded, 21.12 skipped, until 11.01 kept, past ones gone: '+s);
   F(nx.every((e,k)=>k===0||e.at>=nx[k-1].at)&&nx[0].at===at(2026,11,5)&&nx[3].at===at(2026,11,17,10)+30*6e4,'nextEvents: sorted by time, 9:00 by default, own time when given');
   F(nextEvents(C,now,2).length===2&&nextEvents({},now,3).length===0&&nextEvents({_cal:{events:{}}},now).length===0,'nextEvents: n limits, no calendar gives none')}
  {const e=examEventOf(C,now);F(e&&e.id==='t1','examEventOf: the nearest test, even with homework and classes before it')}
  {const C2={_cal:{events:{hw:C._cal.events.hw,cls:C._cal.events.cls}}};F(examEventOf(C2,now).id==='hw'&&examEventOf(C2,at(2026,11,6)).id==='cls','examEventOf without a test: the nearest homework or class')}
  F(examEventOf({},now)===null&&examEventOf({_cal:{events:{old:C._cal.events.old}}},now)===null,'examEventOf: nothing ahead → null (the target date is used)');
  /* 7. EXAM follows the calendar; readiness over the test's lessons */
  S={_goal:{les:3,set:Date.now()}};SC_C=null;TGT_C=null;refreshExam();const plain={...EXAM};
  F(!plain.test&&plain.at===TGT().at&&plain.ev===null&&/^pon\. /.test(plain.pl)===(new Date(plain.at).getDay()===1),'no calendar: EXAM is the target date, as before');
  {const d=new Date(Date.now()+10*864e5),ds=ymdStr(d);S._cal={events:{t:{kind:'test',date:ds,from:2,to:3,set:Date.now()},h:{kind:'homework',date:ymdStr(new Date(Date.now()+2*864e5)),set:Date.now()}}};refreshExam();
   F(EXAM.at===evAt(ds)&&EXAM.test&&EXAM.test.lessons.join()==='2,3'&&EXAM.name==='Test · lekcje 2–3'&&EXAM.what[0]==='test','a test ahead: EXAM is its date, named “'+EXAM.name+'”, over lessons 2–3');
   F(EXAM.pl.startsWith(WD_PL[d.getDay()])&&EXAM.gl===WD_GL[d.getDay()],'EXAM names the weekday of the event: “'+EXAM.pl+'”');
   const rp=readyPool();F(rp.length&&rp.every(i=>lesOf(i)===2||lesOf(i)===3)&&rp.some(i=>lesOf(i)===2)&&rp.some(i=>lesOf(i)===3),`readiness for the test: over its lessons only (${rp.length} terms)`);
   F(MEM.horizon(Date.now())<=EXAM.at,'the memory model measures readiness by the test date (or a week ahead)');
   S._cal.events.t={del:1,set:Date.now()+1};refreshExam();F(EXAM.ev&&EXAM.ev.kind==='homework'&&!EXAM.test&&EXAM.what[1]==='homework','test deleted: the homework is next');
   delete S._cal;refreshExam();F(EXAM.at===plain.at&&!EXAM.test,'no events: back to the target date')}
  S=JSON.parse(keep);SC_C=null;TGT_C=null;refreshExam();return out});
 const F=(ok,m)=>{console.log((ok?'✓ ':'✗ ')+m);return ok};let ok=R.map(([o,m])=>F(o,m)).every(Boolean);
 /* 8. saved progress: without _scope / _cal it loads unchanged; with them it survives a reload; the home screen still draws */
 const old={'qa:imie:en':{b:2,n:3,w:0,f:'2026-11-1',due:3,lr:'r'},'rz:stół':{b:1,n:2,w:1,f:'2026-11-2',due:4,lr:'w'},_r:4,_goal:{les:3,set:5}};
 await p.evaluate(o=>{localStorage.setItem('pl-test1',JSON.stringify(o))},old);await p.reload();await p.waitForTimeout(400);
 let got=await p.evaluate(()=>{const s=JSON.parse(JSON.stringify(S));return {s,vis:vis().length,les:TGT().les}});
 ok=F(!('_scope' in got.s)&&!('_cal' in got.s)&&JSON.stringify(got.s['qa:imie:en'])===JSON.stringify(old['qa:imie:en'])&&got.s._goal.les===3&&got.les===3,'old progress (no _scope, no _cal) loads unchanged')&&ok;
 await p.evaluate(()=>{S._scope={kind:'page',book:'podr',upTo:30,set:Date.now()};S._cal={events:{t:{kind:'test',date:ymdStr(new Date(Date.now()+5*864e5)),les:3,set:Date.now()}}};saveLocal()});
 await p.reload();await p.waitForTimeout(400);
 got=await p.evaluate(()=>({sc:S._scope,n:calEvents(S).length,lab:SCOPE().label,name:(refreshExam(),EXAM.name)}));
 ok=F(got.sc&&got.sc.upTo===30&&got.n===1&&got.lab==='Do strony 30'&&got.name==='Test · lekcja 3',`scope and calendar survive a reload (“${got.lab}”, “${got.name}”)`)&&ok;
 await p.evaluate(()=>home());const h1=await p.textContent('h1');ok=F(!!h1.trim(),`home screen still draws with a scope and a test (“${h1.trim()}”)`)&&ok;
 ok=F(!errs.length,'no errors'+(errs.length?': '+errs.join(' | '):''))&&ok;
 await p.evaluate(()=>localStorage.clear());await b.close();process.exitCode=ok?0:1})();
