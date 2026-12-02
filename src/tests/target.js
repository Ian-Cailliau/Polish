// Targets: lessons are added ahead of the class, so new terms come only from lessons up to the target lesson.
// Usage: node target.js [PORT]  (exits 1 on any failure)
// Checks: targetOf() on its own (a lesson chosen by hand, a due date ahead, every due date passed, no due dates), the chosen
// target (_goal) merging between devices, lesOf(), vis() and a round keeping to the target, the lesson focus, EXAM and the home screen.
const {chromium}=require('playwright-core');const PORT=process.argv[2]||'8765';
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});const p=await b.newPage({viewport:{width:390,height:844}});
 const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.route('**/sw.js',r=>r.abort());
 await p.goto('http://127.0.0.1:'+PORT+'/');await p.evaluate(()=>{localStorage.clear()});await p.reload();await p.waitForTimeout(500);
 const R=await p.evaluate(()=>{const out=[];const F=(ok,m)=>out.push([!!ok,m]);
  const at=(y,m,d)=>new Date(y,m,d,9,0).getTime(),now=(y,m,d)=>new Date(y,m,d,12,0).getTime();
  const T=o=>targetOf({lessons:[1,2,3],DUE:{2:[2026,10,30]},LESSONS,goal:null,...o});
  const eq=(t,les,a,auto,due)=>t.les===les&&t.at===a&&t.auto===auto&&(due==null||t.due===due);
  const show=t=>`→ lesson ${t.les}, ${new Date(t.at).toDateString()}, ${t.auto?'auto':'chosen'}${t.due?', due date':''}`;
  /* 1. targetOf on its own */
  let t=T({now:now(2026,10,25)});F(eq(t,2,at(2026,10,30),true,true),`a due date still ahead (lesson 2, 30 Nov) wins ${show(t)}`);
  t=T({now:now(2026,11,2)});F(eq(t,3,at(2026,11,7),true,false),`every due date passed: the next lesson in the app, by the next class (Mon 7 Dec) ${show(t)}`);
  t=T({now:now(2026,11,8)});F(eq(t,3,at(2026,11,14),true,false),`…and the class date moves on with time (Mon 14 Dec) ${show(t)}`);
  t=T({now:now(2026,11,2),lessons:[1,2]});F(eq(t,2,at(2026,10,30),true,true),`no lesson after the passed one in the app: the highest lesson, its due date shows as late ${show(t)}`);
  t=T({now:now(2026,11,2),DUE:{2:[2026,10,30],3:[2026,11,7]}});F(eq(t,3,at(2026,11,7),true,true),`lesson 3 with its own due date ahead ${show(t)}`);
  t=T({now:now(2026,11,9),DUE:{2:[2026,10,30],3:[2026,11,7]}});F(eq(t,3,at(2026,11,7),true,true),`every due date passed and no lesson after it: the highest lesson, late ${show(t)}`);
  t=T({now:now(2026,10,25),DUE:{2:[2026,10,30],3:[2026,11,7]}});F(t.les===2,`two due dates ahead: the lowest lesson ${show(t)}`);
  t=T({now:now(2026,11,2),DUE:{}});F(eq(t,3,at(2026,11,7),true,false),`no due dates at all: the highest lesson, by the next class ${show(t)}`);
  t=T({now:now(2026,11,2),lessons:[1],DUE:{}});F(t.les===1,`only lessons 0–1 in the app: lesson 1 ${show(t)}`);
  t=T({now:now(2026,11,2),goal:{les:2,set:5}});F(eq(t,2,at(2026,10,30),false,true),`a lesson chosen by hand wins (lesson 2, its due date) ${show(t)}`);
  t=T({now:now(2026,10,25),goal:{les:3,at:at(2027,0,4),set:5}});F(eq(t,3,at(2027,0,4),false,false),`a chosen lesson with its own date keeps that date, even with a due date ahead ${show(t)}`);
  t=T({now:now(2026,11,2),goal:{les:3,set:5}});F(eq(t,3,at(2026,11,7),false,false),`a chosen lesson without a due date: the next class ${show(t)}`);
  /* 2. the chosen target syncs: the one set last wins; old progress without it loads unchanged */
  const g2={les:2,set:100},g3={les:3,set:200};
  F(mergeS({_goal:g2},{_goal:g3})._goal.les===3&&mergeS({_goal:g3},{_goal:g2})._goal.les===3,'_goal: the newest set wins, whichever device it is on');
  F(mergeS({_goal:g2},{})._goal.les===2&&mergeS({},{_goal:g2})._goal.les===2,'_goal: kept when only one device has it');
  {const a={'v:mieć:1':{b:2,n:3,w:0},_r:4},m=mergeS(a,JSON.parse(JSON.stringify(a)));F(!('_goal' in m)&&JSON.stringify(m['v:mieć:1'])===JSON.stringify(a['v:mieć:1'])&&m._r===4,'progress without _goal merges as before (no _goal appears)')}
  {const m=mergeS({_z:5,_goal:g3},{_z:9,_goal:g2});F(m._goal.les===2,'after a reset the newer copy wins whole, its _goal too')}
  /* 3. each term's lesson */
  const L=id=>lesOf(ITEMS.find(i=>i.id===id));
  F(L('qa:imie:en')===1&&L('v:czytać:0')===1&&L('rz:stół')===2&&L('v:rozumieć:0')===2&&L('nar:Polak')===3&&L('ins:mk')===3&&L('v:mówić:0')===3&&L('vs3:0')===3&&L('rod:brat')===4&&L('acc:m1')===4&&L('v:kochać:0')===4&&L('s4:0')===4,'lesOf: lessons 0–1 (and Bonus) = 1, lesson 2 = 2, lesson 3 = 3, lesson 4 = 4');
  F(ITEMS.every(it=>it.stage>=0),'every term has a stage');
  F(ORDER.findIndex(it=>lesOf(it)===3)<ORDER.findIndex(it=>STAGES[it.stage].bonus),'learning order: lesson 3 before Bonus');
  F(ORDER.findIndex(it=>lesOf(it)===4)>ORDER.map(it=>lesOf(it)).lastIndexOf(3)&&ORDER.map(it=>lesOf(it)).lastIndexOf(4)<ORDER.findIndex(it=>STAGES[it.stage].bonus),'learning order: lesson 4 after lesson 3, before Bonus');
  /* 4. rounds, counts and the test keep to the target */
  const keep=JSON.stringify(S);const n3=ITEMS.filter(it=>lesOf(it)===3&&!hidden(it)).length;
  S._goal={les:2,set:Date.now()};let v=vis();
  F(v.length>0&&v.every(it=>lesOf(it)<=2),`target lesson 2: vis() has no lesson 3 term (${v.length} terms)`);
  {let ok=true;for(let k=0;k<5;k++){const r=buildRound(vis());if(r.queue.some(x=>lesOf(x.it)>2))ok=false}F(ok,'target lesson 2: new rounds bring no lesson 3 term')}
  refreshExam();F(EXAM.les===2&&EXAM.at===at(2026,10,30)&&EXAM.what[0]==='termin','target lesson 2: EXAM is its due date (Mon 30 Nov)');
  S._goal={les:3,set:Date.now()};const v3=vis();
  F(v3.length-v.length===n3,`target lesson 3: vis() adds the ${n3} lesson 3 terms`);
  refreshExam();F(EXAM.les===3&&!isNaN(EXAM.at),'target lesson 3: EXAM follows');
  F(v3.every(it=>lesOf(it)<=3),`target lesson 3: vis() has no lesson 4 term`);
  {const n4=ITEMS.filter(it=>lesOf(it)===4&&!hidden(it)).length;S._goal={les:4,set:Date.now()};const v4=vis();
   F(n4>0&&v4.length-v3.length===n4,`target lesson 4: vis() adds the ${n4} lesson 4 terms`);S._goal={les:3,set:Date.now()}}
  try{localStorage.setItem('pl-focus','cur')}catch(e){}
  F(vis().length>0&&vis().every(it=>lesOf(it)===3),'focus “only the target lesson”: only lesson 3 terms');
  try{localStorage.setItem('pl-focus','2')}catch(e){}
  F(focusL()==='cur'&&vis().every(it=>lesOf(it)===3),'an old stored focus “2” means only the target lesson');
  try{localStorage.removeItem('pl-focus')}catch(e){}
  S=JSON.parse(keep);return out});
 const F=(ok,m)=>{console.log((ok?'✓ ':'✗ ')+m);return ok};let ok=R.map(([o,m])=>F(o,m)).every(Boolean);
 /* 5. the home screen and the cheat sheet name the target lesson */
 await p.evaluate(()=>{S._goal={les:2,set:Date.now()};saveLocal();home()});
 let eb=await p.textContent('.hd2 .eyebrow'),fc=await p.textContent('.focus2');
 ok=F(/0–2/.test(eb)&&/Tylko lekcja 2/.test(fc)&&!/0–3/.test(eb),`home, target lesson 2: “${eb.trim()}” · “${fc.trim()}”`)&&ok;
 await p.evaluate(()=>{S._goal={les:3,set:Date.now()};saveLocal();home()});
 eb=await p.textContent('.hd2 .eyebrow');fc=await p.textContent('.focus2');
 ok=F(/0–3/.test(eb)&&/Tylko lekcja 3/.test(fc),`home, target lesson 3: “${eb.trim()}” · “${fc.trim()}”`)&&ok;
 await p.click('.focus2 button[data-f="cur"]');const stored=await p.evaluate(()=>localStorage.getItem('pl-focus'));eb=await p.textContent('.hd2 .eyebrow');
 ok=F(stored==='cur'&&/Lekcja 3/.test(eb),`the focus button stores 'cur' (${stored}) and the eyebrow says “${eb.trim()}”`)&&ok;
 await p.evaluate(()=>{localStorage.removeItem('pl-focus');sheet()});const h1=await p.textContent('h1'),l3=await p.evaluate(()=>[...document.querySelectorAll('summary')].some(s=>/Lekcja 3/.test(s.textContent)));
 const l4=await p.evaluate(()=>[...document.querySelectorAll('summary')].some(s=>/Lekcja 4/.test(s.textContent)));
 ok=F(/0–3/.test(h1)&&l3&&!l4,`Ściąga: “${h1.trim()}”, with the lesson 3 sections and no lesson 4`)&&ok;
 await p.evaluate(()=>{S._goal={les:4,set:Date.now()};saveLocal();home()});eb=await p.textContent('.hd2 .eyebrow');fc=await p.textContent('.focus2');
 ok=F(/0–4/.test(eb)&&/Tylko lekcja 4/.test(fc),`home, target lesson 4: “${eb.trim()}” · “${fc.trim()}”`)&&ok;
 await p.evaluate(()=>sheet());const h4=await p.textContent('h1'),s4=await p.evaluate(()=>[...document.querySelectorAll('summary')].map(s=>s.textContent).join(' | '));
 ok=F(/0–4/.test(h4)&&/Lekcja 4/.test(s4)&&/Lekcja 3/.test(s4),`Ściąga for target lesson 4: “${h4.trim()}”, lessons 4 and 3`)&&ok;
 await p.evaluate(()=>rulesView());const r4=await p.evaluate(()=>[...document.querySelectorAll('.rsec')].map(x=>x.textContent).join(' | '));
 ok=F(/4/.test(r4),`Reguły for target lesson 4: ${r4}`)&&ok;
 await p.evaluate(()=>{S._goal={les:2,set:Date.now()};saveLocal();sheet()});const h2=await p.textContent('h1'),l3b=await p.evaluate(()=>[...document.querySelectorAll('summary')].some(s=>/Lekcja 3/.test(s.textContent)));
 ok=F(/0–2/.test(h2)&&!l3b,`Ściąga for target lesson 2: “${h2.trim()}”, no lesson 3`)&&ok;
 await p.evaluate(()=>rulesView());const rs=await p.evaluate(()=>[...document.querySelectorAll('.rsec')].map(x=>x.textContent).join(' | '));
 ok=F(!/3/.test(rs)&&/2/.test(rs),`Reguły for target lesson 2: ${rs}`)&&ok;
 ok=F(!errs.length,'no errors'+(errs.length?': '+errs.join(' | '):''))&&ok;
 await p.evaluate(()=>localStorage.clear());await b.close();process.exitCode=ok?0:1})();
