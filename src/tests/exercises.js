// The book exercises backend (EXERCISES in app.html; tools/encrypt_exercises.py). Usage: node exercises.js [PORT]  (exits 1 on failure)
// Needs python3 with `cryptography` (the real encryption tool makes the test file). The fixture below is made up for the
// test (no book text), so it can live in the public repo.
//  1. the committed data/exercises.enc: header (PLEX v1, PBKDF2 ≥ 200 000 iterations), no plain text in it, the plain JSON
//     is not tracked by git
//  2. without a passphrase the app is as before: the file is never fetched, nothing is added to the progress
//  3. decrypt round trip on the fixture: the tool's file opens in the page (and with Node's crypto), a wrong passphrase and
//     a changed header do not, the passphrase is stored normalised in S._exk and on the device, the data is cached for offline
//  4. the checker: exact, accept list, several gaps (one text per gap, the whole phrase, '; '), gaps inside a word, no ending,
//     case-sensitive items, ogonki, not answered, self-check items, the why-text from diagnose()
//  5. progress: answer-log events, an item's latest result, exDone, exProgress, self-check marks, kept when the log is trimmed
//  6. two devices through a fake gist: the passphrase reaches the second device and unlocks it, results from both add up,
//     forgetting the passphrase reaches the other device
//  7. the Popraw błędy hook: off by default; on, a missed word that is a met term goes on the list (an unmet term is left alone)
const {chromium}=require('playwright-core');const fs=require('fs'),path=require('path'),os=require('os'),cp=require('child_process'),crypto=require('crypto');
const PORT=process.argv[2]||'8765',ROOT=path.join(__dirname,'..','..');
const PASS='Tęczowy kot - ŁĄKA 42',PASS_N='tęczowy kot łąka 42';
const FIX={v:1,made:'test',lessons:[{lesson:1,title:'Test one'},{lesson:2,title:'Test two'}],exercises:[
 {id:'z1-t1',lesson:1,book:'zeszyt',page:1,number:'1',instruction_pl:'Proszę uzupełnić.',instruction_en:'Verb forms.',type:'fill-gap',doable:true,checkable:'accept-list',items:[
  {prompt:'Ona ___ w Gdańsku. (mieszkać)',gaps:1,answer:[['mieszka']]},
  {prompt:'Czy pan ___ Adam? (nazywać się)',gaps:1,answer:[['nazywa się'],['się nazywa']]},
  {prompt:'(my) ___ w Polsce i ___ dom. (mieszkać, mieć)',gaps:2,answer:[['mieszkamy','mamy']]}]},
 {id:'z1-t2',lesson:1,book:'zeszyt',page:2,number:'2',instruction_pl:'Proszę wpisać litery.',instruction_en:'Letters.',type:'fill-gap',doable:true,checkable:'exact',items:[
  {prompt:'stu___ent',gaps:1,answer:[['d']]},
  {prompt:'s___ud___nt',gaps:2,answer:[['t','e']]},
  {prompt:'Mam brat___.',gaps:1,answer:[['a']]},
  {prompt:'Mam samochód___.',gaps:1,answer:[['']]},
  {prompt:'Godzina ___:___',gaps:2,answer:[['17','30']]}]},
 {id:'z1-t3',lesson:1,book:'zeszyt',page:2,number:'3',instruction_pl:'Proszę poprawić.',instruction_en:'Capitals and ogonki.',type:'transform',doable:true,checkable:'exact',items:[
  {prompt:'warszawa',gaps:0,answer:[['Warszawa']],note:'compare case-sensitively',cs:true},
  {prompt:'dziekuje',gaps:0,answer:[['dziękuję']]}]},
 {id:'p1-t4',lesson:1,book:'podrecznik',page:3,number:'4',instruction_pl:'Proszę odpowiedzieć.',instruction_en:'Answer.',type:'answer',doable:true,checkable:'self-check',transcript:'– Gdzie mieszkasz? – W Gdańsku.',items:[
  {prompt:'Gdzie mieszkasz?',gaps:0,answer:[['Mieszkam w Gdańsku.']]}]},
 {id:'p1-t5',lesson:1,book:'podrecznik',page:3,number:'5',instruction_pl:'Proszę powtórzyć.',instruction_en:'Repeat.',type:'speaking',doable:false,checkable:'self-check',why_not:'audio',items:[]},
 {id:'z2-t6',lesson:2,book:'zeszyt',page:9,number:'1',instruction_pl:'Proszę uzupełnić.',instruction_en:'Numbers.',type:'write-number',doable:true,checkable:'accept-list',items:[
  {prompt:'2 + 2 = ___',gaps:1,answer:[['cztery'],['4']]}]}]};

(async()=>{const fails=[];const F=(ok,m)=>{console.log((ok?'✓ ':'✗ ')+m);if(!ok)fails.push(m)};
 /* ---- 1. the committed file ---- */
 const real=fs.readFileSync(path.join(ROOT,'data','exercises.enc'));
 const it=real.readUInt32BE(6);
 F(real.slice(0,4).toString()==='PLEX'&&real[4]===1&&real[5]===1&&it>=200000&&real.length>100000,`data/exercises.enc: PLEX v1, PBKDF2-SHA256 × ${it}, ${real.length} bytes`);
 const leak=['"exercises"','instruction','Proszę','prompt','lekcja'].filter(w=>real.includes(Buffer.from(w,'utf8')));
 F(!leak.length,'no plain text in the encrypted file'+(leak.length?': '+leak.join(', '):''));
 let tracked='';try{tracked=cp.execSync('git ls-files data tools',{cwd:ROOT}).toString()}catch(e){}
 F(tracked.includes('data/exercises.enc')&&!/exercises\.json/.test(tracked),'git tracks data/exercises.enc, never data/exercises.json');
 /* ---- the fixture, encrypted by the real tool ---- */
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'extest-'));fs.writeFileSync(tmp+'/fix.json',JSON.stringify(FIX));
 cp.execFileSync('python3',[path.join(ROOT,'tools','encrypt_exercises.py'),tmp+'/fix.json',tmp+'/fix.enc'],{env:{...process.env,EXK:PASS}});
 const enc=fs.readFileSync(tmp+'/fix.enc');
 {/* Node's own crypto opens the tool's file too (the format is what the header says) */
  const salt=enc.slice(10,26),iv=enc.slice(26,38),body=enc.slice(38,enc.length-16),tag=enc.slice(enc.length-16);
  const k=crypto.pbkdf2Sync(Buffer.from(PASS_N,'utf8'),salt,enc.readUInt32BE(6),32,'sha256');const d=crypto.createDecipheriv('aes-256-gcm',k,iv);d.setAAD(enc.slice(0,38));d.setAuthTag(tag);
  let ok=false;try{ok=JSON.parse(Buffer.concat([d.update(body),d.final()]).toString()).exercises.length===FIX.exercises.length}catch(e){}
  F(ok,'the tool\'s file opens with Node\'s crypto (PBKDF2-SHA256 → AES-256-GCM, header as additional data)')}
 const bad=Buffer.from(enc);bad.writeUInt32BE(enc.readUInt32BE(6)+1,6);   // more iterations: still allowed, but the header no longer matches
 let serve=enc,offline=false,fetches=0;
 const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});const errs=[];
 /* the fake gist (as in sync.js) */
 const G={id:'g1',exists:false,files:{},patches:0};
 async function device(name){const ctx=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});const p=await ctx.newPage();p.on('pageerror',e=>errs.push(name+': '+e.message));
  await p.route('**/sw.js',r=>r.abort());
  await ctx.route('**/data/exercises.enc',r=>{fetches++;return offline?r.abort():r.fulfill({status:200,contentType:'application/octet-stream',body:serve})});
  await p.route('https://api.github.com/**',async r=>{const u=new URL(r.request().url()),m=r.request().method(),body=r.request().postData();
   const view=()=>({id:G.id,description:'polski-test-1 progress',files:Object.fromEntries(Object.entries(G.files).map(([k,v])=>[k,{content:v,truncated:false}]))});
   if(u.pathname==='/gists'&&m==='GET')return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(G.exists?[{id:G.id,description:'polski-test-1 progress'}]:[])});
   if(u.pathname==='/gists'&&m==='POST'){G.exists=true;Object.entries(JSON.parse(body).files).forEach(([k,v])=>G.files[k]=v.content);return r.fulfill({status:201,contentType:'application/json',body:JSON.stringify(view())})}
   if(u.pathname==='/gists/'+G.id&&m==='GET')return r.fulfill({status:G.exists?200:404,contentType:'application/json',body:JSON.stringify(G.exists?view():{})});
   if(u.pathname==='/gists/'+G.id&&m==='PATCH'){G.patches++;Object.entries(JSON.parse(body).files).forEach(([k,v])=>G.files[k]=v.content);return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(view())})}
   return r.fulfill({status:404,body:'{}'})});
  await p.goto('http://127.0.0.1:'+PORT+'/');await p.evaluate(()=>{localStorage.clear();indexedDB.deleteDatabase('pl-ex')});await p.reload();await p.waitForTimeout(500);
  return {p,ctx}}
 const sync=async p=>{await p.reload();await p.waitForTimeout(1300)};

 /* ---- 2. no passphrase: as before ---- */
 const A=await device('A');
 {const r=await A.p.evaluate(()=>({st:EX.status().state,k:'_exk' in S,ls:localStorage.getItem('pl-exk'),pr:exProgress(1),list:EX.list().length,home:!!document.querySelector('#app')}));
  F(r.st==='off'&&!r.k&&r.ls===null&&r.pr===null&&r.list===0&&r.home&&fetches===0,`no passphrase: nothing fetched (${fetches}), state ${r.st}, no _exk in the progress, no data`)}

 /* ---- 3. round trip ---- */
 {const r=await A.p.evaluate(async([P])=>{const o={};o.bad=await EX.setKey('falsch');o.afterBad=[EX.status().state,'_exk' in S];
   o.good=await EX.setKey(P);o.st=EX.status();o.k=S._exk&&S._exk.k;o.set=S._exk&&S._exk.set>0;o.ls=localStorage.getItem('pl-exk');
   o.ex=EX.get('p1-t4');o.list1=EX.list(1).length;o.list2=EX.list(2).length;return o},[PASS]);
  F(r.bad.ok===false&&r.bad.reason==='key'&&r.afterBad[0]==='off'&&!r.afterBad[1],'a wrong passphrase does not open the file and is not stored');
  F(r.good.ok&&r.good.n===FIX.exercises.length&&r.st.state==='ready',`the right one (other case and separators) opens it: ${r.good.n} exercises, state ${r.st.state}`);
  F(r.k===PASS_N&&r.set&&r.ls===PASS_N,`stored normalised in S._exk ({k, set}) and on the device: “${r.k}”`);
  F(r.ex&&r.ex.transcript&&r.ex.items[0].answer[0][0]==='Mieszkam w Gdańsku.'&&r.list1===5&&r.list2===1,'the data is all there (transcript kept separate; EX.list per lesson)')}
 offline=true;fetches=0;await A.p.reload();await A.p.waitForTimeout(800);
 {const r=await A.p.evaluate(()=>({st:EX.status().state,n:EX.status().n,ok:!!EX.get('z1-t1')}));
  F(r.st==='ready'&&r.n===FIX.exercises.length&&r.ok&&fetches===1,`offline after a reload: the decrypted data comes from the device cache (state ${r.st})`)}
 offline=false;serve=bad;
 {const r=await A.p.evaluate(async([P])=>{localStorage.removeItem('pl-exk');S._exk=null;delete S._exk;saveLocal();EX._reset();return await EX.setKey(P)},[PASS]);
  F(r.ok===false&&r.reason==='key','a file with a changed header does not open')}
 serve=enc;
 await A.p.evaluate(async([P])=>{await EX.setKey(P)},[PASS]);

 /* ---- 4. the checker ---- */
 const C=await A.p.evaluate(()=>{const c=(id,a)=>exCheck(id,a).map(x=>({res:x.res,ok:x.ok,near:x.near,exp:x.expected,why:String(x.why||'').replace(/<[^>]+>/g,''),gaps:x.gaps,self:!!x.self,parts:x.parts}));
  return {
   t1:c('z1-t1',['mieszka','się nazywa',['mieszkamy','mamy']]),
   t1b:c('z1-t1',['Mieszka.','nazywa się','mieszkamy mamy']),
   t1c:c('z1-t1',['mieszkam','nazywam się',['mieszkamy','mam']]),
   t1d:c('z1-t1',[null,'',' mieszkamy ; mamy ']),
   t2:c('z1-t2',['d',['t','e'],'brata','','17:30']),
   t2b:c('z1-t2',['student','student','a','samochód',['17','30']]),
   t2c:c('z1-t2',['t',['t','a'],'brat','-',['17','00']]),
   t3:c('z1-t3',['Warszawa','dziękuję']),t3b:c('z1-t3',['warszawa','dziekuje']),
   t4:c('p1-t4',['W Gdańsku.']),t6:c('z2-t6',['4']),t6b:c(EX.get('z2-t6'),['cztery']),
   score:exScore(exCheck('z1-t2',['d',['t','x'],'brąta']))}});
 const R=(rs,s)=>rs.map(r=>r.res).join('')===s;
 F(R(C.t1,'rrr')&&C.t1.every(x=>x.ok&&!x.near),'exact and accept list: mieszka · się nazywa (one of two) · one text per gap');
 F(R(C.t1b,'rrr'),'case and punctuation do not count; several gaps also as one text (mieszkamy mamy)');
 F(R(C.t1c,'www')&&C.t1c[2].gaps.join('')==='rw',`wrong answers are wrong, and each gap is marked (${C.t1c[2].gaps})`);
 F(C.t1c[0].exp==='mieszka'&&/on \/ ona|ona/i.test(C.t1c[0].why),`why from diagnose(): “${C.t1c[0].why}”`);
 F(C.t1c[2].why.length>0,`…also for one gap of several: “${C.t1c[2].why}”`);
 F(R(C.t1d,'--r'),'not answered: res “-” (not ok, not near); gaps given as “a ; b”');
 F(R(C.t2,'rrrrr'),'gaps inside a word: the letters (d · t, e · a · no ending · 17:30 as one text)');
 F(R(C.t2b,'rrrrr')&&C.t2b[0].exp==='student'&&C.t2b[2].exp==='brata',`…or the whole word (student, brata, samochód); expected shows the word (${C.t2b[0].exp}, ${C.t2b[2].exp})`);
 F(R(C.t2c,'wwwrw'),'wrong letters are wrong (brat for brat___ too); “-” counts as no ending');
 F(R(C.t3,'rr')&&R(C.t3b,'ca')&&C.t3b.every(x=>x.near&&!x.ok),'case-sensitive item: warszawa is near (capitals, “c”); dziekuje is near (ogonki, “a”)');
 F(/capital/i.test(C.t3b[0].why)&&C.t3b[1].why.length>0,`…with a why: “${C.t3b[0].why}” · “${C.t3b[1].why}”`);
 F(C.t4[0].self&&C.t4[0].ok===null&&C.t4[0].res==='s'&&C.t4[0].exp==='Mieszkam w Gdańsku.','self-check: the model answer, ok = null');
 F(R(C.t6,'r')&&R(C.t6b,'r'),'accept list with digits or words; an exercise object or an id');
 F(C.score.n===5&&C.score.ok===1&&C.score.near===1&&C.score.wrong===1&&C.score.blank===2,`exScore: ${JSON.stringify(C.score)}`);

 /* ---- 5. progress ---- */
 {const r=await A.p.evaluate(()=>{const o={};const before=JSON.stringify(Object.keys(S).filter(k=>k[0]!=='_'));
   o.p0=exProgress(1);
   const r1=exRecord('z1-t1',exCheck('z1-t1',['mieszka','zle',['mieszkamy','mamy']]));o.ev=r1.ev&&{term:r1.ev.term,ev:r1.ev.ev,x:r1.ev.x};
   o.r1=exResult('z1-t1');
   exRecord('z1-t1',exCheck('z1-t1',[null,'nazywa się',null]));o.r2=exResult('z1-t1');
   const t4=exCheck('p1-t4',['']);exRecord('p1-t4',t4,{0:false});o.self1=exResult('p1-t4').done;exRecord('p1-t4',t4,{0:true});o.self2=exResult('p1-t4').done;
   o.p1=exProgress(1);o.same=before===JSON.stringify(Object.keys(S).filter(k=>k[0]!=='_'));
   o.model=MEM.state('ex:z1-t1');
   /* trimming the log keeps the exercise results */
   const L={v:1,resetAt:0,events:[...AL.events(),...Array.from({length:50},(_,i)=>({id:'q'+i,t:Date.now()+i,term:'n:1',ev:'answer',kind:'type',res:'right'}))]};
   o.trim=ENGINE.log.trim(L,10).events.filter(e=>e.ev==='ex').length===AL.events().filter(e=>e.ev==='ex').length;
   o.wire=ENGINE.log.decode(JSON.parse(JSON.stringify(AL.wire()))).events.filter(e=>e.ev==='ex').map(e=>e.x.r).join(',');return o});
  F(r.p0&&r.p0.n===4&&r.p0.done===0&&r.p0.started===0&&r.p0.books.zeszyt.n===3&&r.p0.books.podrecznik.n===1,`exProgress(1) before: ${r.p0&&r.p0.n} doable exercises (zeszyt 3, podręcznik 1; the not-doable one is left out)`);
  F(r.ev&&r.ev.term==='ex:z1-t1'&&r.ev.ev==='ex'&&r.ev.x.n===3&&r.ev.x.r==='rwr','exRecord: one answer-log event {term:"ex:z1-t1", ev:"ex", x:{n:3, r:"rwr"}}');
  F(!r.r1.done&&r.r1.right===2&&r.r1.wrong===1&&r.r2.done&&r.r2.tries===2&&r.r2.items.join('')==='rrr','an item\'s latest result counts: a second check of only the missed item makes the exercise done');
  F(!r.self1&&r.self2,'self-check: marked wrong → not done, marked right → done');
  F(r.p1.done===2&&r.p1.started===2&&r.p1.books.zeszyt.done===1&&r.p1.books.podrecznik.done===1,`exProgress(1) after: ${r.p1.done} done, ${r.p1.started} started`);
  F(r.same&&!r.model,'checking exercises adds no term to the progress and nothing to the memory model');
  F(r.trim,'trimming the answer log keeps the exercise results (like seeds)');
  F(r.wire==='rwr,-r-,n,y','the events go over the wire unchanged (encode / decode)')}

 /* ---- 6. two devices through the gist ---- */
 await A.p.evaluate(()=>{localStorage.setItem('pl-gh-token','ghp_fake')});await sync(A.p);
 const B=await device('B');await B.p.evaluate(()=>{localStorage.setItem('pl-gh-token','ghp_fake')});
 fetches=0;await sync(B.p);await B.p.waitForTimeout(500);
 {const r=await B.p.evaluate(()=>({st:EX.status().state,k:S._exk&&S._exk.k,ls:localStorage.getItem('pl-exk'),r:exResult('z1-t1'),n:EX.list().length}));
  F(r.st==='ready'&&r.k===PASS_N&&r.ls===PASS_N&&r.n===FIX.exercises.length,`the second device gets the passphrase by sync and unlocks by itself (state ${r.st}, ${r.n} exercises)`);
  F(r.r.done&&r.r.tries===2,'…and sees the first device\'s results')}
 await A.p.evaluate(()=>{exRecord('z1-t2',exCheck('z1-t2',['d','x','brata','','17:30']))});
 await B.p.evaluate(()=>{exRecord('z1-t2',exCheck('z1-t2',[null,['t','e'],null,null,null]))});
 await sync(A.p);await sync(B.p);await sync(A.p);
 {const ra=await A.p.evaluate(()=>exResult('z1-t2')),rb=await B.p.evaluate(()=>exResult('z1-t2'));
  F(ra.done&&rb.done&&ra.tries===2&&JSON.stringify(ra)===JSON.stringify(rb),`results from both devices add up (union of the logs): done on both, ${ra.tries} checks, identical`);
  const pa=await A.p.evaluate(()=>exProgress(1)),pb=await B.p.evaluate(()=>exProgress(1));
  F(JSON.stringify(pa)===JSON.stringify(pb)&&pa.done===3,`exProgress(1) is the same on both devices (${pa.done} done)`)}
 {const m=await A.p.evaluate(()=>{const a={_exk:{k:'a',set:1}},b={_exk:{k:'b',set:2}};const o={};
   o.newest=mergeS(a,b)._exk.k==='b'&&mergeS(b,a)._exk.k==='b';o.one=mergeS(a,{})._exk.k==='a'&&mergeS({},a)._exk.k==='a';
   o.none=!('_exk' in mergeS({'n:1':{b:1,n:1,w:0}},{'n:1':{b:1,n:1,w:0}}));o.fix=mergeS({_exfix:{on:true,set:5}},{_exfix:{on:false,set:3}})._exfix.on===true;return o});
  F(m.newest&&m.one&&m.none&&m.fix,'mergeS: _exk and _exfix, the one set last wins; progress without them merges as before')}
 await A.p.evaluate(async()=>{await EX.forget()});await sync(A.p);await sync(B.p);await B.p.waitForTimeout(300);
 {const r=await B.p.evaluate(async()=>({st:EX.status().state,k:EX.key(),ls:localStorage.getItem('pl-exk'),
   c:await new Promise(res=>{const q=indexedDB.open('pl-ex',1);q.onsuccess=()=>{const g=q.result.transaction('kv').objectStore('kv').get('data');g.onsuccess=()=>res(!!g.result);g.onerror=()=>res('err')};q.onerror=()=>res('err')})}));
  F(r.st==='off'&&r.k===''&&r.ls===null,`forgetting the passphrase on one device reaches the other: locked again (state ${r.st})`);
  F(r.c===false,'…and the other device drops its cached copy too')}

 /* ---- 7. Popraw błędy hook ---- */
 {const r=await B.p.evaluate(()=>{const it=ITEMS.find(i=>{const k=answerKey(i);return k&&/^[a-z]+$/.test(k)&&k.length>3&&!hidden(i)}),other=ITEMS.find(i=>i!==it&&answerKey(i)&&!hidden(i)&&!S[i.id]&&/^[a-z]+$/.test(answerKey(i)));
   const q=it.make('write'),ans=(q.accept&&q.accept[0])||q.answer,ans2=(()=>{const q2=other.make('write');return (q2.accept&&q2.accept[0])||q2.answer})();
   const ex={id:'z1-tfix',lesson:1,doable:true,checkable:'exact',items:[{prompt:'___',gaps:1,answer:[[ans]]},{prompt:'___',gaps:1,answer:[[ans2]]}]};
   S[it.id]={b:3,n:4,w:0,f:dayKey(),due:round()+5,lr:'r'};save();const o={};
   o.def=EX.fix();exRecord(ex,exCheck(ex,['xyz','xyz']));o.off=S[it.id].w===0&&!S[other.id];
   EX.setFix(true);const res=exRecord(ex,exCheck(ex,['xyz','xyz']));const s=S[it.id];
   o.on=s.w===1&&s.ws===1&&s.b===3&&s.n===4&&s.due<=round()&&res.fixed.includes(it.id)&&weakItems().some(x=>x.id===it.id);
   o.unmet=!S[other.id];o.right=(()=>{const w=S[it.id].w;exRecord(ex,exCheck(ex,[ans,'xyz']));return S[it.id].w===w})();
   o.id=it.id;EX.setFix(false);return o});
  F(r.def===false&&r.off,'Popraw błędy hook: off by default (a missed word changes no term)');
  F(r.on,`on: the missed word's term (${r.id}) gets a mistake and is due now (level and count kept), so it is in Popraw błędy`);
  F(r.unmet&&r.right,'a term not met yet is left alone; a right answer pushes nothing')}

 F(!errs.length,'no errors'+(errs.length?': '+errs.join(' | '):''));
 await b.close();fs.rmSync(tmp,{recursive:true,force:true});
 console.log(fails.length?`\n${fails.length} FAILED`:'\nall passed');process.exit(fails.length?1:0)})().catch(e=>{console.error(e);process.exit(1)});
