// The word list and the rules: checks that the grammar data is complete and consistent. Usage: node grammar.js [PORT]  (exits 1 on any failure)
//  · every verb's six forms have the endings of its pattern (-am / -asz, -em / -esz, -ę / -esz, -ę / -isz / -ysz)
//  · every noun has all its case forms, and the accusative behaves as its gender says (people and animals: = genitive, things: = nominative…)
//  · generated adjective forms are right (dobry, polski, jaki)
//  · every word in every term is in the word list, every rule a word or preposition points to exists
//  · every Polish word on the teaching screens gets a gloss (meaning | form | why), for lessons 3–4 also on the cards and the cheat sheet
const {chromium}=require('playwright-core');const PORT=process.argv[2]||'8765';
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});const p=await b.newPage();
 const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto('http://127.0.0.1:'+PORT+'/');await p.waitForTimeout(400);
 const R=await p.evaluate(()=>{const fail=[],info=[];const F=(ok,m)=>{if(!ok)fail.push(m)};
  /* verbs */
  const END={am:['am','asz','a','amy','acie','ają'],em:['em','esz','e','emy','ecie','eją'],esz:['ę','esz','e','emy','ecie','ą'],isz:['ę','[iy]sz','[iy]','[iy]my','[iy]cie','ą']};
  LEX.filter(e=>e.pos==='verb').forEach(e=>{F(e.f.length===6,`${e.lemma}: needs 6 forms`);F(VCLASS[e.cls],`${e.lemma}: unknown pattern ${e.cls}`);
   if(END[e.cls])e.f.forEach((f,k)=>F(new RegExp(END[e.cls][k]+'$').test(f),`${e.lemma} (${e.cls}): ${f} does not end in -${END[e.cls][k]}`))});
  /* nouns */
  const C=x=>CASES.indexOf(x);
  LEX.filter(e=>e.pos==='noun'&&!e.indecl).forEach(e=>{
   if(e.sg){F(e.sg.length===7,`${e.lemma}: needs 7 singular forms, has ${e.sg.length}`);F(lo(e.sg[0])===lo(e.lemma),`${e.lemma}: first form must be the dictionary form`);
    const acc=e.sg[C('acc')];
    if((e.g==='m1'||e.g==='m2')&&!/a$/.test(e.lemma))F(acc===e.sg[C('gen')],`${e.lemma} (${e.g}): accusative must equal genitive`);
    if(e.g==='m3'||e.g==='n')F(acc===e.sg[0],`${e.lemma} (${e.g}): accusative must equal nominative`);
    if(e.g==='f'||/a$/.test(e.lemma))F(/[ęą]$/.test(acc)||acc===e.sg[0],`${e.lemma} (f): accusative ${acc}`)}
   /* nouns that decline like an adjective (znajomy, złoty) have adjective endings in the plural: -ych, -ym */
   if(e.pl&&e.adjn){F(e.pl.length===6,`${e.lemma}: needs 6 plural forms`);return}
   if(e.pl){F(e.pl.length===6,`${e.lemma}: needs 6 plural forms, has ${e.pl.length}`);const vir=e.g==='m1'||e.vir;
    F(vir?e.pl[C('acc')]===e.pl[C('gen')]:e.pl[C('acc')]===e.pl[0],`${e.lemma}: plural accusative must equal ${vir?'genitive (men)':'nominative'}`);
    F(/ach$|ech$/.test(e.pl[C('loc')])||e.g==='pl'&&/ach$|ech$|u$/.test(e.pl[C('loc')]),`${e.lemma}: plural locative ${e.pl[C('loc')]}`);
    F(/(om|u)$/.test(e.pl[C('dat')]),`${e.lemma}: plural dative ${e.pl[C('dat')]}`)}
   F(['m1','m2','m3','f','n','pl'].includes(e.g),`${e.lemma}: gender ${e.g}`)});
  /* generated adjectives */
  const A=(l,c,g,a)=>{const r=adjTable(LEMMA.get(l)).find(x=>x[1]===c&&x[2]===g&&(!a||x[3]===a));return r&&r[0]};
  [['dobry','gen','m','dobrego'],['dobry','acc','f','dobrą'],['dobry','nom','vir','dobrzy'],['dobry','nom','nonvir','dobre'],['dobry','acc','m','dobrego','anim'],['dobry','acc','m','dobry','inan'],
   ['polski','gen','m','polskiego'],['polski','nom','n','polskie'],['polski','loc','f','polskiej'],['polski','nom','vir','polscy'],['jaki','nom','f','jaka'],['jaki','nom','n','jakie'],['nowy','loc','m','nowym'],['zjednoczony','gen','pl','zjednoczonych']]
   .forEach(([l,c,g,want,a])=>F(A(l,c,g,a)===want,`${l} ${c} ${g}${a?' '+a:''}: ${A(l,c,g,a)} ≠ ${want}`));
  /* rules */
  LEX.filter(e=>e.pos==='prep').forEach(e=>Object.values(e.cases).forEach(r=>F(RULES[r],`${e.lemma}: rule ${r} missing`)));
  Object.entries(RULES).forEach(([k,r])=>{F(r.sub?RULES[r.sub]:r.t&&r.x,`rule ${k}: needs a name and an explanation`);F(r.sub||r.L===1||r.L==='later',`rule ${k}: lesson`);F(r.sub||r.m,`rule ${k}: module`)});
  /* every word in every term is in the word list */
  const missing=new Map();const isEn=t=>/^(Say it|Zaimki ·|Formal|Ask a|Ask about|Skąd jesteś\? ·|Skąd on|Gdzie mieszka|Liczby · write)/.test(t||'');
  const chk=(t,id)=>tokens(String(t||'').replace(/^For example: /,'')).forEach(z=>{if(!lookup(z.w).length&&!/^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(z.raw)){if(!missing.has(z.w))missing.set(z.w,id)}});
  ITEMS.forEach(it=>{for(let k=0;k<12;k++)for(const st of ['write','pick']){const q=it.make(st);if(q.reveal)continue;
   /* listen-and-pick: the prompt is the word with a gap, the answer a letter group; the whole word must be known */
   if(q.choose){chk(q.full,it.id);continue}
   if(!isEn(q.eyebrow)&&!q.en)chk(q.prompt,it.id); /* q.en: the prompt is English */[...(q.accept||[]),...(q.valid||[]),q.mcAnswer,q.sayAns].forEach(a=>chk(a,it.id));if(q.also&&!/^Say /.test(q.also))chk(q.also.replace(/\[[^\]]*\]|\(\+ dziękuję\)|\+ (genitive|locative|name|number)/g,''),it.id)}});
  missing.forEach((id,w)=>fail.push(`not in the word list: “${w}” (term ${id})`));
  /* every Polish word on a teaching screen gets a gloss */
  const noGloss=new Set();
  [...QA.flatMap(q=>[q.inf,q.form,q.third,q.ans,q.ans3]),...SENT.map(x=>x[0].replace('___',x[1])),...COUNTRIES.map(c=>c[2]),...CITIES.map(c=>c[2]),...CLASS.map(c=>c[0]),...WORDS.map(w=>w[0]),...NUMS,
   /* lesson 2 */...THINGS.map(t=>t[0]),...PEOPLE2.map(t=>t[0]),...FEM.flat(),...NAT.map(t=>t[0]),...OPIS.map(t=>t[0]),...PHR.map(t=>t[0]),...NUMS2.map(t=>t[1]),...Object.values(ZG).flat().map(([a,n])=>agree(a,gOf(n))+' '+n),
   /* lesson 3 */...NAR.map(t=>t[0]),...ZAW.map(t=>t[0]),...LANG.map(l=>'po '+l[1]),...CZ3.map(t=>t[0]),...FR3.map(t=>t[0].replace('pan / pani','pani')),...SENT3.map(t=>t[0].replace('{M}','w Krakowie')),
   ...TJ3A.map(t=>t[0]),...NJ.map(t=>t[0]),...TJ3.flatMap(([x,a,n])=>[`${x} to ${agree(a,gN(n))} ${n}.`,`${x} jest ${agree(a,gN(n),'ins')} ${form(n,'ins')}.`]),
   ...Object.values(INS).flat().map(n=>`Jestem ${form(n,'ins')}.`),...Object.values(CECH).flat().map(([a,n],k)=>`${agree(a,LEMMA.get(n).g==='f'?'f':'m','ins')} ${form(n,'ins')}`),
   ...INT_N.map(([n])=>`Interesuję się ${form(n,'ins')}.`),...Object.values(INSP).flat().map(([n])=>form(n,'ins','pl')),
   /* lesson 4 */...FAM4.map(t=>t[0]),...MAIL4.map(t=>t[0]),...TENS4.map(t=>t[1]),...[21,34,45,57,68,79,99,101,117,145,155,199].map(numWord),...FR4.map(t=>t[0].replace('pan / pani','pani')),
   ...SENT4.map(t=>t[0]),...RODZ4.flatMap(f=>[0,1,2,3].map(()=>f()[0])),...ROK4.map(t=>t[0]),...[2,5,12,14,21,22,25,31,44,89].map(n=>`Mam ${numWord(n)} ${yrs(n)}.`),
   ...Object.values(POS4).flatMap(([p,,list])=>list.map(([n,,g])=>`${agree(p,g||gTag(n))} ${n}`)),...POS4J.map(([p,n])=>`To jest ${p} ${n}.`),
   ...Object.values(ACC4).flat().map(([s,,n])=>`${s} ${form(n,'acc')}`),...Object.values(ACCA4).flat().map(([s,,a,n])=>`${s} ${accAdj(a,n)} ${form(n,'acc')}`),
   ...Object.values(ACCP4).flat().map(t=>t[0]),...KOG4.map(t=>t[0]),...KOGJ4.map(t=>t[0]),
   /*L05:gltexts*/
   /*L05:gltexts:end*/
   /*L06:gltexts*/
   /*L06:gltexts:end*/
   /*L07:gltexts*/
   /*L07:gltexts:end*/
   /*L08:gltexts*/
   /*L08:gltexts:end*/
   /*L09:gltexts*/
   /*L09:gltexts:end*/
   /*L10:gltexts*/
   /*L10:gltexts:end*/
   /*L11:gltexts*/
   /*L11:gltexts:end*/
   /*L12:gltexts*/
   /*L12:gltexts:end*/
   /*L13:gltexts*/
   /*L13:gltexts:end*/
   /*L14:gltexts*/
   /*L14:gltexts:end*/
   /*L15:gltexts*/
   /*L15:gltexts:end*/
   /*L16:gltexts*/
   /*L16:gltexts:end*/
   /*L17:gltexts*/
   /* lesson 17 */...SP17.map(t=>t[0]),...MSC17.map(t=>t[0]),...OS17.map(t=>t[0]),...WYN17.map(t=>t[0]),...CECH17.map(t=>t[0]),...GRA17.map(t=>t[0]),...OS17F.flat(),...Object.values(VN17).flat().flat(),...VN17X.flatMap(t=>[t[0],t[1]]),
   ...Object.values(KTO17).flat().map(n=>`Jestem ${form(n,'ins')}.`),...GW17W.map(t=>'Gram '+t[0]),...GW17N.map(t=>'Jeżdżę '+t[0]),...ZAJ17A.map(t=>`${cap17(t[0])} zajmuje mi ${ZAJ17T[0][0]}.`),...ZAJ17T.map(t=>`Praca zajmuje mi ${t[0]}.`),
   ...PYT17.map(t=>t[0]),...SENT17.map(t=>t[0]),
   /*L17:gltexts:end*/
   /*L18:gltexts*/
   /* lesson 18 */...NAU18.map(t=>t[0]),...JAK18.map(t=>t[0]),...GDZ18.map(t=>t[0]),...SZK18.map(t=>t[0]),...POD18.map(t=>t[0]),...KG18.map(([w])=>'kurs '+genOf18(w)),
   ...UCZ18.flatMap(([n])=>[`Uczę się ${form(n,'gen')}.`,`Studiuję ${form(n,'acc')}.`]),...Object.values(REK18).flat().map(t=>t[0]),...PYT18.map(t=>t[0]),...TRZ18.map(t=>t[0]),...FR18.flatMap(t=>[t[0],t[4]].filter(Boolean)),...SENT18.map(t=>t[0]),
   /*L18:gltexts:end*/
   /*L19:gltexts*/
   /* lesson 19 */...SW19.map(t=>t[0]),...BN19.map(t=>t[0]),...WN19.map(t=>t[0]),...NZ19.map(t=>t[0]),...FR19.map(t=>t[0]),...WSZ19.map(t=>t[0]),...KOMU19.flatMap(([p])=>CZEGO19.map(([w])=>`Życzę ${p} ${w}!`)),
   ...OKAZ19.map(([n,g])=>`z okazji ${g}`),...WOL19['wol19:pan'].filter(x=>!/^[A-Z]/.test(x[0])||x[0]!=='Karol').map(x=>`Szanowny Panie ${x[1]}`),...POCZ19.map(t=>t[0]),...SENT19.map(t=>t[0]),
   /*L19:gltexts:end*/
   /*L20:gltexts*/
   /* lesson 20 */...BIU20.map(t=>t[0]),...FIR20.map(t=>t[0]),...FRF20.map(t=>t[0]),...NIE20.map(([n])=>`Nie mam ${form(n,'gen')}.`),...W20.map(t=>t[0]),...OW20.flatMap(([v])=>LEMMA.get(v).f),
   ...ZEP20.map(([n])=>`${n} się ${pastOf20('zepsuć się',n)}.`),...PROB20.map(t=>t[0]),...PRZ20.map(t=>t[0]),...SENT20.map(t=>t[0]),
   /*L20:gltexts:end*/
   ]
   .forEach(t=>{const d=document.createElement('div');d.innerHTML=gl(t);const n=tokens(t).length,g=d.querySelectorAll('.gw').length;if(g<n)tokens(t).forEach(z=>{if(!GLW(z.w)&&!/^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(z.raw))noGloss.add(z.w+' («'+t+'»)')})});
  /* lesson 3 teaching cards and the cheat sheet: every word that gl() wrapped sits next to Polish words that must have a gloss too */
  const cards=['cf:ins','cf:tj3','cf:cech','cf:insp','cf:int','cf:jez','cf:nj','jez','like:zaw',...VERBS3.flatMap(v=>[`verb:${v}:sg`,`verb:${v}:pl`]),
   /* lesson 4 */'n4:tens','cf:n4','mail','cf:wiek','cf:pos','cf:acc','cf:accadj','cf:accposs','cf:kog','cf:accp',...VERBS4.flatMap(v=>[`verb:${v}:sg`,`verb:${v}:pl`]),
   /*L05:glcards*/
   /*L05:glcards:end*/
   /*L06:glcards*/
   /*L06:glcards:end*/
   /*L07:glcards*/
   /*L07:glcards:end*/
   /*L08:glcards*/
   /*L08:glcards:end*/
   /*L09:glcards*/
   /*L09:glcards:end*/
   /*L10:glcards*/
   /*L10:glcards:end*/
   /*L11:glcards*/
   /*L11:glcards:end*/
   /*L12:glcards*/
   /*L12:glcards:end*/
   /*L13:glcards*/
   /*L13:glcards:end*/
   /*L14:glcards*/
   /*L14:glcards:end*/
   /*L15:glcards*/
   /*L15:glcards:end*/
   /*L16:glcards*/
   /*L16:glcards:end*/
   /*L17:glcards*/
   /* lesson 17 */'cf:os17f','cf:kto17','cf:gw17','cf:vn17','cf:vn17x','cf:zaj17','cf:pyt17',...VERBS17.flatMap(v=>[`verb:${v}:sg`,`verb:${v}:pl`]),
   /*L17:glcards:end*/
   /*L18:glcards*/
   /* lesson 18 */'cf:rek18','cf:pyt18','cf:trz18','cf:kg18',...VERBS18.flatMap(v=>[`verb:${v}:sg`,`verb:${v}:pl`]),
   /*L18:glcards:end*/
   /*L19:glcards*/
   /* lesson 19 */'cf:zyc19','cf:okaz19','cf:wol19',...VERBS19.flatMap(v=>[`verb:${v}:sg`,`verb:${v}:pl`]),
   /*L19:glcards:end*/
   /*L20:glcards*/
   /* lesson 20 */'cf:obce20','cf:zep20',...VERBS20.flatMap(v=>[`verb:${v}:sg`,`verb:${v}:pl`]),
   /*L20:glcards:end*/
].map(n=>blockDef(n).html);
  {const d=document.createElement('div');const T=(h,rows,pc)=>rows.map(r=>r.map((c,i)=>pc.includes(i)?`<span>${gl(c)}</span>`:'').join('')).join('');d.innerHTML=cards.join('')+sheet3(T)+sheet4(T)
   /*L05:glsheets*/
   /*L05:glsheets:end*/
   /*L06:glsheets*/
   /*L06:glsheets:end*/
   /*L07:glsheets*/
   /*L07:glsheets:end*/
   /*L08:glsheets*/
   /*L08:glsheets:end*/
   /*L09:glsheets*/
   /*L09:glsheets:end*/
   /*L10:glsheets*/
   /*L10:glsheets:end*/
   /*L11:glsheets*/
   /*L11:glsheets:end*/
   /*L12:glsheets*/
   /*L12:glsheets:end*/
   /*L13:glsheets*/
   /*L13:glsheets:end*/
   /*L14:glsheets*/
   /*L14:glsheets:end*/
   /*L15:glsheets*/
   /*L15:glsheets:end*/
   /*L16:glsheets*/
   /*L16:glsheets:end*/
   /*L17:glsheets*/
   +sheet17(T)
   /*L17:glsheets:end*/
   /*L18:glsheets*/
   +sheet18(T)
   /*L18:glsheets:end*/
   /*L19:glsheets*/
   +sheet19(T)
   /*L19:glsheets:end*/
   /*L20:glsheets*/
   +sheet20(T)
   /*L20:glsheets:end*/
   ;
   d.querySelectorAll('*').forEach(el=>{if(![...el.children].some(c=>c.classList.contains('gw')))return;const c=el.cloneNode(true);[...c.children].forEach(x=>{if(!x.classList.contains('gw'))x.remove()});
    tokens(c.textContent).forEach(z=>{if(!GLW(z.w)&&!/^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(z.raw))noGloss.add(z.w+' (lesson 3–4 card: «'+c.textContent.trim().slice(0,50)+'»)')})})}
  noGloss.forEach(w=>fail.push('no gloss: '+w));
  info.push(`${LEX.length} words · ${FORMS.size} distinct forms · ${LEX.filter(e=>e.L===1).length} in the app (${LEX.filter(e=>e.les===3).length} from lesson 3, ${LEX.filter(e=>e.les===4).length} from lesson 4) · ${Object.values(RULES).filter(r=>r.t).length} rules (${Object.values(RULES).filter(r=>r.t&&r.L===1).length} in the app)`);
  return {fail,info}});
 R.info.forEach(m=>console.log(m));R.fail.forEach(m=>console.log('✗ '+m));
 console.log(R.fail.length?`✗ ${R.fail.length} problems`:'✓ word list and rules consistent; every word of every term is in the word list and has a gloss');
 if(errs.length)console.log('errors',errs);await b.close();process.exitCode=R.fail.length||errs.length?1:0})();
