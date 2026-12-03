// “You said”: the wrong answer read back in English. Usage: node yousaid.js [PORT]  (exits 1 on any failure)
// The examples from the design board, on the real terms where the app has one, and made-up questions otherwise.
// Each case: the term id (or a question {prompt, sub, accept}), the wrong answer, the text that picks a variant
// of the term, the kind ('meaning' | 'form' | 'spell') and the exact line (bold marks removed).
const {chromium}=require('playwright-core');const PORT=process.argv[2]||'8765';
const Q=(prompt,sub,...accept)=>({prompt,sub,accept,answer:accept[0]});
const CASES=[
 // the board
 [Q("I'm learning Polish.",null,'Uczę się polskiego.'),'Uczyć się Polska','','meaning','To learn Poland.'],
 ['city:Gandawa','Mieszkam z Gandawie','Mieszkam','meaning','I live from Ghent.'],
 [Q('Skąd jesteś?','Answer in Polish: “I\'m from Belgium.”','Jestem z Belgii.'),'Jestem w Belgii','','meaning',"I'm in Belgium."],
 ['qa:nazywa:en','Jak nazywasz','','meaning','How do you call?'],
 [Q('I speak Polish well.',null,'Mówię dobrze po polsku.','Mówię po polsku dobrze.'),'Mówię po polsku dobry','','meaning','I speak Polish good.'],
 ['cl:21','Miło ja','','meaning','Nice I.'],
 ['qa:skad:a3','Ona jest z Polski','On ','meaning','She is from Poland.'],
 ['oni:1','One','','meaning','They [no men] are from Poland.'],
 ['cl:5','Proszę mówisz wolniej','','meaning','Please you speak more slowly.'],
 ['qa:imie:ans','Jestem na imię Jan','','meaning','I am as first name Jan.'],
 ['qa:gdzie:a3','Ona mieszka w Warszawa','','form','Same meaning, only the ending.'],
 ['qa:gdzie:a3','Ona mieszka w Warsawie','','spell','Right word, one letter missing.'],
 // Ian's screenshot
 ['qa:gdzie:a3','Ona mieszka z Warszawie','','meaning','She lives from Warsaw.'],
 // more
 ['v:być:0','jesteś','','meaning','You are'],  // the card asks “I am” in English, so jesteś reads as itself
 ['pn:ja','ty','','meaning','you'],
 ['w:0','plac','','meaning','square'],
 ['kr:Polska:g','Polska','','form','Same meaning, only the ending.'],
 ['qa:imie:form','Jak masz pan na imię','pan ','form','Same meaning, only the form.'],
 ['oni:0','Oni','','meaning','They [incl. a man] are from Poland.'],
 ['city:Gandawa','Mieszkam Gandawie','Mieszkam','meaning','I live Ghent.'],
 // lesson 3
 [Q('She is a Pole.',null,'Ona jest Polką.'),'Ona jest Polakiem','','meaning','She is a Pole [a man].'],
 [Q('He is a Pole.',null,'On jest Polakiem.'),'On jest Polak','','form','Same meaning, only the ending.'],
 [{...Q('This is a student (a man).',null,'To jest student.'),en:'This is a student (a man).'},'To jest studentka','','meaning','This is a student [a woman].'],
 [Q('I know English.',null,'Znam angielski.'),'Znam po angielsku','','meaning','I know in English.'],
 [Q('Kraków is a Polish city.',null,'Kraków to polskie miasto.'),'Kraków to polskim miastem','Kraków to','form','Same meaning, only the ending.'],
 // lesson 4
 [Q('I have a brother.',null,'Mam brata.'),'Mam brat','','form','Same meaning, only the ending.'],
 [Q('This is his wife.',null,'To jest jego żona.'),'To jest jej żona','','meaning','This is her wife.'],
 [{...Q('I have a sister.',null,'Mam siostrę.'),en:'I have a sister.'},'Mam brata','','meaning','I have a brother.'],
 /*L05:ysaid*/
 // lesson 5
 [Q('I like music.',null,'Lubię muzykę.'),'Lubię muzyką','','form','Same meaning, only the ending.'],
 [Q('She never watches television.',null,'Ona nigdy nie ogląda telewizji.'),'Ona nigdy nie ogląda telewizję','','form','Same meaning, only the ending.'],
 [{...Q('I rarely go to the cinema.',null,'Rzadko chodzę do kina.'),en:'I rarely go to the cinema.'},'Często chodzę do kina','','meaning','I often go to the cinema.'],
 /*L05:ysaid:end*/
 /*L06:ysaid*/
 // lesson 6
 [Q('Coffee with milk, please.',null,'Proszę kawę z mlekiem.'),'Proszę kawa z mlekiem','','form','Same meaning, only the ending.'],
 [{...Q('Tea with lemon, please.',null,'Proszę herbatę z cytryną.'),en:'Tea with lemon, please.'},'Proszę herbatę bez cytryny','','meaning','Tea without lemon, please.'],
 /*L06:ysaid:end*/
 /*L07:ysaid*/
 // lesson 7
 [Q('I go to work by tram.',null,'Jeżdżę do pracy tramwajem.'),'Jeżdżę do pracy tramwaj','','form','Same meaning, only the ending.'],
 /*L07:ysaid:end*/
 /*L08:ysaid*/
 // lesson 8
 [Q('I do not like tea.',null,'Nie lubię herbaty.'),'Nie lubię herbatę','','form','Same meaning, only the ending.'],
 [{...Q('Shall we go to the cinema?',null,'Może pójdziemy do kina?'),en:'Shall we go to the cinema?'},'Może pójdziemy do teatru?','','meaning','Shall we go to the theatre?'],
 /*L08:ysaid:end*/
 /*L09:ysaid*/
 // lesson 9
 [Q('A kilo of tomatoes, please.',null,'Proszę kilo pomidorów.'),'Proszę kilo pomidory','','form','Same meaning, only the ending.'],
 [Q('There are no bananas.',null,'Nie ma bananów.'),'Nie ma banany','','form','Same meaning, only the ending.'],
 /*L09:ysaid:end*/
 /*L10:ysaid*/
 // lesson 10
 [Q('Yesterday I watched TV.',null,'Wczoraj oglądałem telewizję.'),'Wczoraj oglądam telewizję','','meaning','Yesterday I watch TV.'],
 [Q('They had a problem.',null,'Oni mieli problem.'),'Oni miały problem','','form','Same meaning, only the form.'],
 /*L10:ysaid:end*/
 /*L11:ysaid*/
 // lesson 11
 [Q('I will clean.',null,'Będę sprzątać.'),'Będziesz sprzątać','','meaning','You will clean.'],
 /*L11:ysaid:end*/
 /*L12:ysaid*/
 // lesson 12
 [Q('I work at school.',null,'Pracuję w szkole.'),'Pracuję w szkoła','','form','Same meaning, only the ending.'],
 /*L12:ysaid:end*/
 /*L13:ysaid*/
 // lesson 13
 [Q('I am going to the cinema.',null,'Idę do kina.'),'Idę w kinie','','meaning','I am going in the cinema.'],
 [Q('We are at the seaside.',null,'Jesteśmy nad morzem.'),'Jesteśmy nad morze','','meaning','We are to sea.'],
 [Q('I am at the cinema.',null,'Jestem w kinie.'),'Jestem do kina','','meaning','I am to cinema.'],
 /*L13:ysaid:end*/
 /*L14:ysaid*/
 // lesson 14
 [Q('The cat is under the bed.',null,'Kot jest pod łóżkiem.'),'Kot jest nad łóżkiem','','meaning','The cat is above the bed.'],
 [Q('The lamp is hanging from the ceiling.',null,'Lampa wisi na suficie.'),'Lampa stoi na suficie','','meaning','Lamp stands on ceiling.'],
 /*L14:ysaid:end*/
 /*L15:ysaid*/
 // lesson 15
 [Q('It is cold today.',null,'Dziś jest zimno.'),'Dziś jest ciepło','','meaning','It is warm today.'],
 [Q('My head hurts.',null,'Boli mnie głowa.'),'Boli mnie noga','','meaning','My leg hurts.'],
 /*L15:ysaid:end*/
 /*L16:ysaid*/
 // lesson 16
 [Q('I got up at six.',null,'Wstałem o szóstej.'),'Wstałam o szóstej','','form','Same meaning, only the form.'],
 /*L16:ysaid:end*/
 /*L17:ysaid*/
 // lesson 17
 [Q('She is a tennis player.',null,'Ona jest tenisistką.'),'Ona jest tenisistą','','meaning','She is a tennis player [a man].'],
 [Q('I play tennis.',null,'Gram w tenisa.'),'Gram w tenis','','form','Same meaning, only the ending.'],
 /*L17:ysaid:end*/
 /*L18:ysaid*/
 // lesson 18
 [Q('I am learning history.',null,'Uczę się historii.'),'Uczę się historię','','form','Same meaning, only the ending.'],
 /*L18:ysaid:end*/
 /*L19:ysaid*/
 // lesson 19
 [Q('I wish you lots of health!',null,'Życzę ci dużo zdrowia!'),'Życzę ci dużo zdrowie','','form','Same meaning, only the ending.'],
 /*L19:ysaid:end*/
 /*L20:ysaid*/
 // lesson 20
 [Q('I don’t have a scanner.',null,'Nie mam skanera.'),'Nie mam skaner','','form','Same meaning, only the ending.'],
 /*L20:ysaid:end*/
];
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});const p=await b.newPage();
 const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto('http://127.0.0.1:'+PORT+'/');await p.waitForTimeout(400);
 const R=await p.evaluate(CASES=>{const out=[];
  CASES.forEach(([id,given,need,kind,line])=>{let q=id;
   if(typeof id==='string'){const it=ITEMS.find(x=>x.id===id);if(!it){out.push({id,given,ok:false,got:'TERM MISSING'});return}
    for(let k=0;k<80;k++){q=it.make('write');if(!need||String((q.accept||q.valid||[q.answer])[0]).includes(need))break}}
   let r;try{r=youSaid(given,q)}catch(e){r={kind:'CRASH',html:e.message}}
   const got=r?r.html.replace(/<[^>]+>/g,''):'(none)';out.push({id:typeof id==='string'?id:'—',given,ok:!!r&&r.kind===kind&&got===line.replace(/&/g,'&amp;')||!!r&&r.kind===kind&&got.replace(/&#39;/g,"'")===line,got:(r?r.kind+' · ':'')+got,want:kind+' · '+line,html:r&&r.html})});
  /* answering with another phrase you are learning: the feedback says what that phrase means, in English */
  {const it=ITEMS.find(x=>x.id==='qa:nazywa:3');let q;for(let k=0;k<60;k++){q=it.make('write');if(q.accept[0].includes('on '))break}
   const c=confusedWith('Jak on ma na imię?',{...q,id:it.id});const got=c?cap(c.en||''):'(none)';
   out.push({id:'qa:nazywa:3',given:'Jak on ma na imię?',ok:got==="What's his first name?",got:'mixed up · '+got,want:"mixed up · What's his first name?"})}
  /* feedback #4: a real word that differs (ma for masz) is not a spelling slip of another phrase */
  {const it=ITEMS.find(x=>x.id==='qa:imie:3');let q;for(let k=0;k<60;k++){q=it.make('write');if(q.accept[0].includes('ona '))break}
   const c=confusedWith('Jak ma na imię',{...q,id:it.id});const got=c?cap(c.en||c.text||''):'(none)';
   out.push({id:'qa:imie:3',given:'Jak ma na imię',ok:got==='(none)',got:'mixed up · '+got,want:'mixed up · (none)'})}
  /* a genuine spelling slip of another phrase is still named */
  {const it=ITEMS.find(x=>x.id==='qa:nazywa:3');let q;for(let k=0;k<60;k++){q=it.make('write');if(q.accept[0].includes('on '))break}
   const c=confusedWith('Jak on ma na imje',{...q,id:it.id});const got=c?cap(c.en||''):'(none)';
   out.push({id:'qa:nazywa:3',given:'Jak on ma na imje',ok:got==="What's his first name?",got:'mixed up · '+got,want:"mixed up · What's his first name?"})}
  /* sweep: every term, automatic slips; nothing may crash, and a meaning line must never be empty */
  const sw={n:0,bad:[]};ITEMS.forEach(it=>{for(let k=0;k<4;k++){const q=it.make('write');if(!q.accept)continue;const a=q.accept[0];
   [strip(a),a.replace(/ę/g,'e'),a.split(' ').slice(1).join(' '),a.replace(/\bw\b/,'z'),a.replace(/\bz\b/,'w')].forEach(g=>{if(!g||norm(g)===norm(a))return;sw.n++;
    let r;try{r=youSaid0(g,q)}catch(e){sw.bad.push(`${it.id} “${g}”: CRASH ${e.message}`);return}
    if(r&&(!r.html||/undefined|null|\[object/.test(r.html)))sw.bad.push(`${it.id} “${g}”: ${r.html}`)})}});
  return {out,sw}},CASES);
 let bad=0;R.out.forEach(r=>{if(!r.ok)bad++;if(!r.ok||process.env.VERBOSE)console.log((r.ok?'✓ ':'✗ ')+r.id.padEnd(13)+JSON.stringify(r.given).padEnd(28)+' → '+r.got+(r.ok?'':'\n      want '+r.want))});
 console.log(`${R.out.length-bad} of ${R.out.length} “you said” lines as expected`);
 console.log(`sweep: ${R.sw.n} automatic slips · ${R.sw.bad.length} broken`);R.sw.bad.slice(0,20).forEach(m=>console.log('  ✗ '+m));
 console.log('errors',errs);await b.close();process.exitCode=bad||R.sw.bad.length||errs.length?1:0})();
