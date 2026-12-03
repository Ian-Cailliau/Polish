/* PolskiCore: the device-independent part of the Polski app, for the Supernote plugin and the Boox shell.
   build.py makes dist/core.js from this file: the part above @REGIONS@ comes first, then every CORE region of app.html
   (between the CORE:BEGIN name and CORE:END name markers) in file order (word list, rules, grammar, explanations, items, the learning engine,
   scoring, merging, the target, the round planner, meanings), then the stubs, then the API below. No DOM: it runs in Node,
   React Native (Hermes) or a WebView.
   Randomness and the clock can be fixed per call: a question is drawn from its term with a seed, so item(id, {seed}) and
   check(id, answer, {seed}) see the same question, and plan(S, now) plans as if it were `now`. */

/* the shared code reads Math.random and the clock: both are swapped in here, for one call at a time */
const _G=typeof globalThis!=='undefined'?globalThis:typeof self!=='undefined'?self:this;
const _M=_G.Math,_D=_G.Date;let _rng=null,_now=null;
const Math=Object.create(_M);Math.random=()=>_rng?_rng():_M.random();
class Date extends _D{constructor(...a){if(a.length===0&&_now!=null)super(_now);else super(...a)}static now(){return _now!=null?_now:_D.now()}}
/* the progress the shared code works on (the app's S): set for one call from the caller's copy */
let S={};

/*@REGIONS@*/

/*@STUBS@*/

/* ======================================================================
   API
   ====================================================================== */
const VERSION='@VERSION@';
const SEEDS={keys:1,index:2};
const clone=x=>x==null?x:JSON.parse(JSON.stringify(x));
const newSeed=()=>(_M.random()*4294967296)>>>0;
const BY_ID=new Map(ITEMS.map(it=>[it.id,it]));
const termOf=id=>{const it=BY_ID.get(id);if(!it)throw new Error('PolskiCore: no term '+id);return it};
/* one call with a seed (Math.random), a time (the clock) and a progress copy (S); everything is put back afterwards */
function withEnv(o,f){const r0=_rng,n0=_now,s0=S;
 try{if(o.seed!=null)_rng=ENGINE.pick.rng(o.seed);if(o.now!=null)_now=+o.now;if(o.S)S=o.S;return f()}finally{_rng=r0;_now=n0;S=s0}}
/* the answer of every term (no two terms with the same answer in one round) and the index of every answer in the course
   (an answer that belongs to another term): both depend on which variant a term draws, so they are built once with a fixed
   seed. The browser app builds them as it goes; tests/core.js builds them there with the same seeds to compare. */
let warmKeys=false,warmIndex=false;
function keysReady(){if(warmKeys)return;warmKeys=true;withEnv({seed:SEEDS.keys},()=>{AKEY.clear();AIDX=null;ITEMS.forEach(answerKey)})}
function indexReady(){if(warmIndex)return;warmIndex=true;withEnv({seed:SEEDS.index},()=>{ANS=null;answerIndex()})}
/* html of an explanation → plain text */
const text=h=>h==null?null:String(h).replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();

/* the terms in a study scope, in learning order: undefined = all; a number n = lessons up to n;
   {kind:'lessons', from, to} (lessons 0–1 count as 1); {kind:'page', book:'podr', upTo} = terms whose textbook page (pg) is
   at most upTo (terms get pg with the study scope; without it none match) */
function coreInScope(it,sc){if(sc==null)return true;const l=lesOf(it);if(typeof sc==='number')return l<=sc;
 if(sc.kind==='lessons')return l>=(sc.from==null?0:+sc.from)&&l<=(sc.to==null?Infinity:+sc.to);
 if(sc.kind==='page'){const p=typeof pageOf==='function'?pageOf(it):it.pg;return p!=null&&+p<=+sc.upTo}return true}
const summary=it=>({id:it.id,deck:it.deck,lesson:lesOf(it),stage:it.stage,stageName:STAGES[it.stage]?STAGES[it.stage].n:null,kind:it.kind,
 group:it.group||null,block:it.block||null,pg:(typeof pageOf==='function'?pageOf(it):it.pg)??null,drillOnly:DRILL_ONLY.test(it.id),hiddenByDefault:DEFAULT_HIDE.test(it.id)});
function items(scope){return ORDER.filter(it=>coreInScope(it,scope)).map(summary)}

/* a question as plain data (no functions): what to show, and how it is answered (input: write / choose / table / reveal) */
const LAST=new Map();
function plainQ(q){const o={};Object.keys(q).forEach(k=>{const v=q[k];if(typeof v==='function'||v instanceof RegExp||v===undefined)return;o[k]=clone(v)});return o}
const inputOf=q=>q.table?'table':q.reveal?'reveal':q.choose||!(q.accept||q.check)?'choose':'write';
function item(id,opt){opt=opt||{};const it=termOf(id),seed=opt.seed==null?newSeed():opt.seed>>>0,stage=opt.stage||'write';
 const q=withEnv({seed,S:opt.S?clone(opt.S):null,now:opt.now},()=>it.make(stage));LAST.set(id,{seed,stage,q});
 let hints=q.hints||null;if(!hints&&inputOf(q)==='write'){try{hints=[hintOf(q)]}catch(e){hints=null}}
 return {...plainQ(q),id,seed,stage,input:inputOf(q),lesson:lesOf(it),deck:it.deck,kind:it.kind,en:enRef(q)||null,hints}}
/* the question a check is about: the one item() made last for this term (same seed), else drawn again from the seed */
function questionFor(ref,opt){let id,seed,stage;if(ref&&typeof ref==='object'){id=ref.id;seed=ref.seed;stage=ref.stage}else{id=ref;seed=opt.seed;stage=opt.stage}
 const it=termOf(id),last=LAST.get(id);stage=stage||'write';
 if(last&&(seed==null||(last.seed===seed>>>0&&last.stage===stage)))return {it,q:last.q,seed:last.seed};
 if(seed==null)seed=newSeed();seed>>>=0;const q=withEnv({seed,S:opt.S?clone(opt.S):null},()=>it.make(stage));LAST.set(id,{seed,stage,q});return {it,q,seed}}
const editDist=(a,b)=>editOps([...norm(a)],[...norm(b)]).dist;
/* check an answer: {ok, near, verdict, why, …}
   verdict  'right' | 'accent' (only ogonki differ) | 'wrong'
   near     not right, but at most two letters from a correct answer (on a pen answer: maybe misread, “Źle odczytane”)
   why      the explanation the app's result sheet gives (one line per note), or null
   notes    the explanation per point [{k, text}] · said: what your answer means {text, want} · msg: an open question's message
   answer   the correct answer closest to yours · answers: every accepted answer · given: your answer
   A table takes an array of answers (one per row; undefined = not asked) or one text with commas. */
function check(ref,answer,opt){opt=opt||{};const {it,q,seed}=questionFor(ref,opt),id=it.id;
 return withEnv({seed:seed^0x9e3779b9,S:opt.S?clone(opt.S):null},()=>{
  const base={id,seed,given:answer};
  if(q.table){const vals=Array.isArray(answer)?answer:String(answer==null?'':answer).split(/\s*,\s*/);const J=judgeTable(q,vals);
   const asked=J.rows.filter(x=>x!=null).length,bad=q.rows.filter((r,i)=>J.rows[i]!=null&&J.rows[i]!=='right');
   const why=J.res==='right'?null:`${bad.length} of ${asked} to fix: `+bad.map(r=>`${r.label} ${r.answer}`).join(' · ');
   return {...base,ok:J.res==='right',near:J.res==='accent',verdict:J.res,why,notes:[],said:null,msg:null,rows:J.rows,answer:q.rows.map(r=>r.answer).join(', '),answers:q.rows.map(r=>r.answer)}}
  const given=String(answer==null?'':answer);
  if(inputOf(q)==='choose'||inputOf(q)==='reveal'){const right=q.mcAnswer||q.answer,opts=q.options||[right];
   const pickd=opts.find(o=>norm(o)===norm(given))||given,ok=q.valid?q.valid.includes(pickd):pickd===right;
   const mn=ok?null:meaningOf(pickd,q);
   return {...base,ok,near:!ok&&editDist(given,right)<=2&&!!norm(given),verdict:ok?'right':'wrong',why:mn?`${pickd} = ${text(mn)}`:null,notes:[],said:null,msg:null,answer:right,answers:q.valid||[right]}}
  const r=judge(q,given),verdict=r.res,ok=verdict==='right';
  const answers=[...(q.accept||[]),...(q.valid||[])],cands=answers.length?answers:[q.answer].filter(Boolean);
  const best=cands.reduce((b,c)=>{const d=editDist(given,c);return d<b.d?{d,c}:b},{d:1e9,c:cands[0]||null});
  const typedMiss=!ok&&!!given.trim();
  /* as the result sheet: an answer that is another term's answer gets its meaning and no word-by-word notes */
  let conf=null;if(typedMiss&&norm(given).includes(' ')){indexReady();const c0=confusedWith(given,{...q,id});conf=c0&&c0.en?c0:null}
  const confEn=conf&&(conf.en||String(conf.mean||'').replace(/ \(word by word\)$/,''));
  const ns=conf?[]:typedMiss?diagnose(given,q):[];
  let said=null;
  if(conf){if(confEn)said={kind:'meaning',text:cap(confEn),want:enRef(q)?cap(enRef(q)):null}}
  else if(typedMiss&&verdict==='wrong'){const ys=youSaid(given,q);if(ys)said={kind:ys.kind,text:text(ys.html),want:ys.want?text(ys.want):null}}
  const notes=ns.map(([k,h])=>({k,text:text(h)}));
  const why=notes.length?notes.map(n=>n.text).join('\n'):r.msg?r.msg:!ok&&q.note?q.note:null;
  return {...base,ok,near:!ok&&(verdict==='accent'||(typedMiss&&best.d<=2)),verdict,why,notes,said,msg:r.msg||null,answer:best.c,answers:cands}})}

/* the next round: term ids in the order they are asked (a set's other members right after its first). Same planner as the
   app's “Ucz się” round: new terms (cut when things go badly), terms to fix, reviews that are due; only terms up to the
   target lesson, not hidden, not paused. opt.seed fixes the shuffles; opt.detail → {ids, entries: [{id, st, slot}],
   target, cut, why} where st is intro (teaching card) / pick (warm-up) / write. */
function plan(S0,now,opt){opt=opt||{};keysReady();
 return withEnv({S:clone(S0||{}),now:now==null?_D.now():+now,seed:opt.seed==null?newSeed():opt.seed},()=>{
  const R0=planRound(vis()),A=assembleRound(R0,{bursts:false}),ids=[],seen=new Set(),push=id=>{if(!seen.has(id)){seen.add(id);ids.push(id)}};
  A.queue.forEach(e=>{push(e.it.id);if(e.st==='intro'&&e.it.group)R0.fresh.filter(x=>x.group===e.it.group).forEach(x=>push(x.id))});
  return opt.detail?{ids,entries:A.queue.map(e=>({id:e.it.id,st:e.st,slot:e.slot})),target:TGT().les,cut:!!R0.cut,why:R0.why||null}:ids})}

/* an answer counted: returns the new progress (the input is not changed). result: 'right' | 'wrong' | 'accent' | 'hint', or
   what check() returned. Right: a level up and spaced out; wrong: back next round, a level down after 3 wrong in a row;
   accent / hint: no change in level. opt.now, opt.given (the answer, credits other terms with the same answer) */
function recordS(S0,id,result,opt){opt=opt||{};termOf(id);
 const res=typeof result==='string'?result:result&&(result.verdict||(result.ok?'right':'wrong'));
 if(!/^(right|wrong|accent|hint)$/.test(res||''))throw new Error('PolskiCore: record needs right, wrong, accent or hint');
 const given=opt.given!=null?opt.given:result&&typeof result==='object'&&result.given!=null?String(result.given):undefined;
 keysReady();return withEnv({S:clone(S0||{}),now:opt.now,seed:opt.seed==null?1:opt.seed},()=>{record(id,res,given);return S})}
/* the end of a round (not of a drill): the round counter moves on (spacing counts rounds) and the share right on first
   answers is kept (a weak round cuts new terms next time). Returns the new progress. */
function endRound(S0,score,opt){opt=opt||{};
 return withEnv({S:clone(S0||{}),now:opt.now},()=>{S._r=round()+1;today().r++;if(score&&score.n>0)S._acc={ok:score.ok|0,n:score.n|0};return S})}
/* progress from two devices: the more-practised copy of each term wins, a reset (_z) reaches both, settings merge */
function merge(a,b,opt){opt=opt||{};return withEnv({now:opt.now},()=>mergeS(clone(a||{}),clone(b||{})))}

return {version:VERSION,api:1,items,item,check,plan,record:recordS,endRound,mergeS:merge,engine:ENGINE,seeds:SEEDS,
 lessons:LES_IN_APP.slice(),target:(S0,now)=>withEnv({S:clone(S0||{}),now:now==null?_D.now():+now},()=>({...TGT()}))};
