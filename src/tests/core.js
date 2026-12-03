// dist/core.js (PolskiCore, for the Supernote plugin and the Boox shell) without a browser, and against the browser app.
// Usage: node core.js [PORT]   (serve the built folder first; exits 1 on any failure)
//  1. core.js loads in a bare JavaScript context (no window, no document, no localStorage) and has the API of DEVICES.md
//  2. items(scope): every term of the app, in its learning order; scopes by lesson
//  3. item(id, {seed}) draws the same question as the app's own term with the same seed, for every term
//  4. check(): right / accent / wrong with a why-text; the verdict, the notes, “you said” are the app's, for every term
//  5. plan(S, now): the next round, the same ids as the app's planner for the same progress, time and seed
//  6. record(S, id, result) and mergeS(a, b): the same progress as the app's record() and mergeS()
const fs=require('fs'),vm=require('vm'),{chromium}=require('playwright-core');const PORT=process.argv[2]||'8765',BASE='http://127.0.0.1:'+PORT+'/';
const fails=[];const F=(ok,m)=>{console.log((ok?'✓ ':'✗ ')+m);if(!ok)fails.push(m);return ok};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
(async()=>{
 /* 1. a bare context: only what JavaScript itself has */
 const code=await (await fetch(BASE+'dist/core.js')).text();
 const box={module:{exports:{}}};box.exports=box.module.exports;vm.createContext(box);
 let C=null,err=null,t0=Date.now();try{vm.runInContext(code,box,{filename:'core.js'});C=box.module.exports}catch(e){err=e}
 F(C&&!err,`core.js loads with no window, document or localStorage (${Date.now()-t0} ms)${err?': '+err.message:''}`);if(!C)return done();
 F(['items','item','check','plan','record','mergeS'].every(k=>typeof C[k]==='function')&&/^[0-9a-f]{10}$/.test(C.version),`PolskiCore has items, item, check, plan, record, mergeS and version (${C.version})`);
 F(/^\/\* PolskiCore/.test(code)&&/module\.exports=factory\(\)/.test(code)&&/root\.PolskiCore=factory\(\)/.test(code),'UMD wrapper: CommonJS, AMD and a global PolskiCore');
 const S0={};let leaked=null;try{C.record(S0,'v:być:0','right');leaked=Object.keys(S0).length}catch(e){leaked='threw '+e.message}
 F(leaked===0,'record() leaves the progress it was given unchanged (returns a new one)');

 const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});const p=await b.newPage();
 const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.route('**/sw.js',r=>r.abort());
 await p.goto(BASE);await p.waitForTimeout(500);

 /* 2. items */
 const app=await p.evaluate(()=>({ids:ITEMS.map(i=>i.id),order:ORDER.map(i=>i.id),les:Object.fromEntries(ITEMS.map(i=>[i.id,lesOf(i)])),
  concept:Object.keys(BLOCKS).filter(k=>BLOCKS[k].concept).sort()}));
 const all=C.items();
 F(same(all.map(x=>x.id),app.order),`items() lists all ${all.length} terms in the app's learning order`);
 F(all.every(x=>x.lesson===app.les[x.id]),'and each term with the app\'s lesson');
 const l3=C.items({kind:'lessons',from:3,to:3}),u2=C.items(2);
 F(l3.length>0&&l3.every(x=>x.lesson===3)&&u2.length>0&&u2.every(x=>x.lesson<=2)&&C.items({kind:'lessons',from:1,to:4}).length===all.filter(x=>x.lesson<=4).length,
  `scopes: lesson 3 alone (${l3.length} terms), lessons up to 2 (${u2.length}), lessons 1–4 = every term of lessons 0–4`);
 const stub=(code.match(/const BLOCKS=(\{.*?\});/)||[])[1];
 F(!!stub&&same(Object.keys(JSON.parse(stub)).sort(),app.concept),`the concept cards known to core.js are the app's (${app.concept.length})`);

 /* 3. every term's question: the app's make() under the same seed */
 const SEED=4242;
 /* caches the app fills on first use (the answer of every term; the Dźwięki word pool) depend on the draws made while they
    are filled: core.js filled them at its first record() above, with seeds.keys; the app fills them the same way here */
 const appQ=await p.evaluate(([seed,seeds])=>{const R=Math.random,S1=S;S={};const out={};
  Math.random=ENGINE.pick.rng(seeds.keys);AKEY.clear();AIDX=null;DZW_ALL=null;DZW_SEEN=null;DZW_AT=-1;ITEMS.forEach(answerKey);
  ITEMS.forEach((it,k)=>{Math.random=ENGINE.pick.rng(seed+k);const q=it.make('write');out[it.id]={prompt:q.prompt,sub:q.sub||null,answer:q.answer||null,accept:q.accept||null,valid:q.valid||null,options:q.options||null,hints:q.hints||null,note:q.note||null}});
  Math.random=R;S=S1;return out},[SEED,C.seeds]);
 let qbad=[];app.ids.forEach((id,k)=>{const q=C.item(id,{seed:SEED+k}),a=appQ[id];
  const c={prompt:q.prompt,sub:q.sub||null,answer:q.answer||null,accept:q.accept||null,valid:q.valid||null,options:q.options||null,hints:q.input==='write'&&!a.hints?a.hints:q.hints||null,note:q.note||null};
  if(!same(c,a))qbad.push(id)});
 F(!qbad.length,`item(id, {seed}) asks what the app asks, for all ${app.ids.length} terms${qbad.length?': differs for '+qbad.slice(0,8).join(', '):''}`);
 const qa=C.item('vs:3',{seed:5});
 F(qa.input==='write'&&qa.prompt&&qa.accept&&qa.accept.length&&!Object.values(qa).some(v=>typeof v==='function')&&same(C.item('vs:3',{seed:5}).accept,qa.accept),
  `item() is plain data, the same for the same seed (“${qa.prompt}” → ${qa.accept[0]})`);

 /* 4. check(): verdicts and why-texts */
 const strip=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/ł/g,'l');
 const r1=C.check('vs:3','Mieszkasz w Polska',{seed:5});
 F(r1.verdict==='wrong'&&!r1.ok&&/być/.test(r1.why||'')&&r1.notes.length>=2,`a wrong sentence: wrong, with why: “${(r1.why||'').split('\n')[0]}”`);
 const qz=C.item('rz:słońce',{seed:1}),zz=qz.accept[0],r2=C.check(qz,strip(zz));
 F(r2.verdict==='accent'&&r2.near&&!r2.ok,`ogonki missing (${strip(zz)} for ${zz}): accent, near`);
 F(C.check(qz,zz).ok&&C.check(qz,zz).verdict==='right','the accepted answer: right');
 const r3=C.check(qz,zz.slice(0,-1)+(zz.slice(-1)==='a'?'o':'a'));F(r3.verdict==='wrong'&&r3.near,`one letter off (${r3.given}): wrong but near (maybe misread)`);
 const r4=C.check('v:mieć:1','mam',{seed:2});F(r4.verdict==='wrong'&&!!r4.why,`a wrong person: “${(r4.why||'').split('\n')[0]}”`);
 /* every term, three answers each (right, without ogonki, a slip), against the app's own result sheet logic (finish) */
 /* every term of lessons 0–4, and every third term of the later lessons (all ≈ 3,000 terms take more than half an hour) */
 const cases=[];app.ids.forEach((id,k)=>{if(app.les[id]>4&&k%3)return;const q=C.item(id,{seed:SEED+k});
  const ans=q.input==='choose'?(q.options||[q.answer]):(q.accept||q.valid||[q.answer]).slice(0,1).flatMap(a=>{a=String(a).replace(/^For example: /,'');const w=a.split(' ');return [a,strip(a),w.length>1?w.slice(0,-1).join(' ')+' '+w[w.length-1].slice(0,-1)+'y':a+'y','jest '+a]});
  ans.forEach(g=>cases.push({id,seed:SEED+k,given:g}))});
 const coreR=cases.map(c=>{const r=C.check(c.id,c.given,{seed:c.seed});return {v:r.verdict,notes:r.notes.map(n=>n.k+'|'+n.text),said:r.said?r.said.text:null}});
 const appR=await p.evaluate(({cases,seeds})=>{const R=Math.random,S1=S;S={};
  /* the answer index (another term's answer) is built once with core.js's seed, so both see the same index */
  Math.random=ENGINE.pick.rng(seeds.index);ANS=null;answerIndex();
  const text=h=>h==null?null:String(h).replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
  const out=cases.map(c=>{const it=ITEMS.find(x=>x.id===c.id);Math.random=ENGINE.pick.rng(c.seed);const q=it.make('write');const g=c.given;
   if(q.choose||!(q.accept||q.check)){const right=q.mcAnswer||q.answer;return {v:(q.valid?q.valid.includes(g):g===right)?'right':'wrong',notes:[],said:null}}
   const res=judge(q,g).res,typedMiss=res!=='right'&&res!=='hint'&&!!String(g||'').trim();
   const conf0=typedMiss&&norm(g).includes(' ')?confusedWith(g,{...q,id:c.id}):null,conf=conf0&&conf0.en?conf0:null,confEn=conf&&(conf.en||String(conf.mean||'').replace(/ \(word by word\)$/,''));
   const ns=conf?[]:typedMiss?diagnose(g,q):[];const ys=conf?(confEn?{html:esc(cap(confEn))}:null):typedMiss&&res==='wrong'?youSaid(g,q):null;
   return {v:res,notes:ns.map(([k,h])=>k+'|'+text(h)),said:ys?text(ys.html):null}});
  Math.random=R;S=S1;return out},{cases,seeds:C.seeds});
 let cbad=[];cases.forEach((c,i)=>{if(!same(coreR[i],appR[i]))cbad.push(`${c.id} “${c.given}”: ${JSON.stringify(coreR[i])} ≠ ${JSON.stringify(appR[i])}`)});
 const kinds={right:0,accent:0,wrong:0};coreR.forEach(r=>kinds[r.v]=(kinds[r.v]||0)+1);
 F(!cbad.length,`check() gives the app's verdict, notes and “you said” for ${cases.length} answers (${kinds.right} right, ${kinds.accent} accent, ${kinds.wrong} wrong)${cbad.length?'; first differences: '+cbad.slice(0,3).join(' · '):''}`);

 /* 5. plan(): the same round as the app's planner */
 const ids=app.order,now=Date.now();
 const mid={};ids.slice(0,90).forEach((id,k)=>{mid[id]={b:k%5,n:2+k%3,w:k%4===0?2:0,ws:k%4===0?1:0,f:'2026-11-20',due:k%9,lr:k%4===0?'w':'r'}});Object.assign(mid,{_r:6,_acc:{ok:6,n:10}});
 const fixtures=[['new learner',{}],['mid-way',mid],['a chosen target (lesson 4)',{...mid,_goal:{les:4,set:1}}],['a weak last round',{...mid,_acc:{ok:2,n:10}}]];
 for(const [name,S1] of fixtures){const seed=77;const c=C.plan(S1,now,{seed});
  const a=await p.evaluate(({S1,now,seed,seeds})=>{const R=Math.random,dn=Date.now,S0=S;
   S={};Math.random=ENGINE.pick.rng(seeds.keys);AKEY.clear();AIDX=null;ITEMS.forEach(answerKey);
   S=JSON.parse(JSON.stringify(S1));Date.now=()=>now;Math.random=ENGINE.pick.rng(seed);
   try{const R0=planRound(vis()),A=assembleRound(R0,{bursts:false}),ids=[],seen=new Set(),push=id=>{if(!seen.has(id)){seen.add(id);ids.push(id)}};
    A.queue.forEach(e=>{push(e.it.id);if(e.st==='intro'&&e.it.group)R0.fresh.filter(x=>x.group===e.it.group).forEach(x=>push(x.id))});return {ids,tgt:TGT().les}}
   finally{Math.random=R;Date.now=dn;S=S0}},{S1,now,seed,seeds:C.seeds});
  const lesOk=c.every(id=>app.les[id]<=a.tgt);
  F(c.length>0&&same(c,a.ids)&&lesOk,`plan() for a ${name}: ${c.length} terms, the same as the app's (target lesson ${a.tgt})${same(c,a.ids)?'':' — core '+c.slice(0,6).join(',')+' · app '+a.ids.slice(0,6).join(',')}`)}
 const pd=C.plan(mid,now,{seed:3,detail:true});F(pd.entries.length>0&&pd.entries.every(e=>/^(intro|pick|write)$/.test(e.st))&&same(C.plan(mid,now,{seed:3}),pd.ids),`plan(…, {detail:true}): entries with intro / pick / write (${pd.entries.length})`);

 /* 6. record() and mergeS(): the app's own functions on the same progress */
 const steps=[[ids[0],'right'],[ids[0],'right'],[ids[1],'wrong'],[ids[1],'wrong'],[ids[1],'wrong'],[ids[2],'accent'],[ids[3],'hint'],[ids[4],'right']];
 let cs=JSON.parse(JSON.stringify(mid));steps.forEach(([id,r])=>{cs=C.record(cs,id,r,{now})});
 const as=await p.evaluate(({mid,steps,now,seeds})=>{const R=Math.random,dn=Date.now,S0=S;
  S={};Math.random=ENGINE.pick.rng(seeds.keys);AKEY.clear();AIDX=null;ITEMS.forEach(answerKey);
  S=JSON.parse(JSON.stringify(mid));Date.now=()=>now;try{steps.forEach(([id,r])=>record(id,r));return JSON.parse(JSON.stringify(S))}finally{Math.random=R;Date.now=dn;S=S0;saveLocal()}},{mid,steps,now,seeds:C.seeds});
 F(same(cs,as),`record(): ${steps.length} answers leave the same progress as the app's record() (levels, mistakes, due rounds)`);
 const rr=C.record({},ids[5],C.check(ids[5],'zzz'));F(rr[ids[5]]&&rr[ids[5]].w===1&&rr[ids[5]].lr==='w','record() also takes what check() returned');
 const A={...mid,_z:0,_goal:{les:3,set:10},[ids[0]]:{b:3,n:9,w:1}},B={[ids[0]]:{b:1,n:4,w:0},[ids[200]]:{b:2,n:2,w:0},_goal:{les:4,set:20},_hide:{[ids[7]]:1}};
 const cm=C.mergeS(A,B),am=await p.evaluate(([a,b])=>mergeS(a,b),[A,B]);
 F(same(cm,am)&&cm._goal.les===4&&cm[ids[0]].b===3&&!!cm[ids[200]],'mergeS(): the same merge as the app (the more-practised term wins, the newest goal wins)');
 const z=C.mergeS({...A,_z:5},B);F(z._z===5&&!z[ids[200]],'mergeS(): a reset on one side wins whole');
 F(!errs.length,'no errors in the app'+(errs.length?': '+errs.join(' | '):''));
 await b.close();done()})().catch(e=>{console.log('✗ crashed:',e&&e.stack||e);process.exitCode=1});
function done(){console.log(fails.length?`✗ ${fails.length} core checks failed`:'✓ core checks hold');process.exitCode=fails.length?1:0}
