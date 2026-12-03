// Mistake explainer: realistic wrong answers and the explanation each must get. Usage: node diagnose.js [PORT]  (exits 1 on any failure)
// Each case: the term (an id from the app, or a made-up question {prompt, accept}), the wrong answer, and two patterns
// the explanation must match: its label (case, verb person, gender…) and its text. Patterns ignore upper / lower case.
const {chromium}=require('playwright-core');const PORT=process.argv[2]||'8765';
const S=(prompt,...accept)=>({prompt,accept});
/* 1. the 12 original cases, on the real terms (third value: text the answer must contain, to pick a variant) */
const TERMS=[
 ['qa:imie:en','Jaki masz na imię','','jaki / jak','jak = how'],
 ['qa:adres:en','Jak masz adres','','jak / jaki','adres, which is masculine'],
 ['qa:adres:en','Jaka masz adres','','^gender$','jaka is feminine; it agrees with adres, which is masculine'],
 ['qa:imie:form','Jak masz pan na imię','pan ','verb person','subject is pan.*on / ona-form'],
 ['qa:ma:en','Jak masz się','','word order','się'],
 ['qa:nazywa:en','Jak nazywasz','','missing się','nazywać się'],
 ['qa:skad:a3','Ona jest z Polski','On ','he / she','on = he'],
 ['oni:1','One','','oni / one','Jacek is a man'],
 ['qa:adres:a3','On ma adres ulica Mickiewicza 7','','^phrase$','Jego adres to'],  // feedback #5
 ['v:mieć:1','mam','','verb person','ja-form mam.*ty-form'],  // English prompt (you have): no ty on screen to name
 ['qa:gdzie:a3','Ona mieszka w Warszawa','','^case$','Warszawa is the nominative.*after w .*locative'],
 ['kr:Polska:g','Polska','','^case$','Polska is the nominative.*after z .*genitive'],
 ['cl:21','Miło ja','','^case$','ja \\(I\\) is the nominative.*miło.*dative'],
 /* more real terms */
 ['kr:Belgia:g','Belgia','','^case$','Belgia is the nominative.*genitive'],
 ['kr:Hiszpania:g','Hiszpanji','','-ii / -ji','Hiszpania → z Hiszpanii'],
 ['city:Wrocław','Mieszkam w Wrocławiu','Mieszkam','z / ze, w / we','we Wrocławiu'],
 ['city:Kraków','Mieszkam w Krakówie','Mieszkam','stem change','ó becomes o'],
 ['vs:13','Michael teraz mieszkam w Krakowie.','Krakowie','verb person','Michael is one person'],  // whole-sentence translation
 ['vs:18','Jak się pani nazywasz?','pani','verb person','subject is pani'],
 ['vs:2','One jesteście z Polski.','Polski','verb person','subject is One'],
 ['oni:0','Oni','','oni / one','no man in the group'],
 ['oni:6','Oni','','oni / one','no man in the group'],
 ['qa:skad:form','Skąd pani jesteś?','pani','verb person','subject is pani'],
 ['qa:tel:en','Jaki masz numer telefon?','','^case$','telefon is the nominative.*genitive: numer telefonu'],
 ['cl:14','Do widzenie','','^case$','widzenie is the nominative.*do.*genitive'],
 ['cl:5','Prosze mowić wolniej','','accents','ę, not e'],
 /* lesson 2 */
 ['zg:fk','polski tradycja','tradycja','^gender$','polski is masculine; it agrees with tradycja, which is feminine → polska'],
 ['zg:n','nowy okno','okno','^gender$','nowy is masculine; it agrees with okno, which is neuter → nowe'],
 ['zg:fk','polski restauracja','włoska','different word','polski means “Polish”; here you need włoska'],
 ['jk:f','Jaki to rzeka?','rzeka','^gender$','Jaki is masculine; it agrees with rzeka, which is feminine → Jaka'],
 ['op:ona','Ona jest wysoki i ładna.','wysoka i ładna','^gender$','wysoki is masculine; here it has to be feminine: wysoka'],
 ['tj:pl','To jest okulary.','okulary','verb number','jest.*są'],
 ['vs:20','Czy rozumiem po polsku?','','verb person','ja-form rozumiem.*ty-form'],
 ['n:15','pietnascie','','accents','piętnaście'],
 /* lesson 3 */
 ['tj3:to','Kraków to polskim miastem','Kraków to','^case$','miastem is the instrumental; with to the noun stays in the nominative'],
 ['tj3:jest','Kraków jest polskie miasto','Kraków jest','^case$','miasto is the nominative.*after jest a noun that says who someone is goes into the instrumental'],
 ['tj3:adj','Pan Kowalski jest sympatycznym','Kowalski','^case$','an adjective on its own after jest stays in the nominative'],
 ['cech:m','On jest dobry nauczycielem','dobrym nauczycielem','^case$','dobry is the nominative.*agrees with nauczycielem, which is in the instrumental'],
 ['cech:ma','On jest wysoką mężczyzną','wysokim mężczyzną','^gender$','wysoką is feminine; it agrees with mężczyzną, which is masculine'],
 ['insp:m','Oni są Francuzi','Francuzami','^case$','Francuzi is the nominative plural.*instrumental'],
 ['insp:m','Oni są Francuzem','Francuzami','number','Francuzem is singular; here it is more than one'],
 ['fr3:0','Kto jesteś?','','^case$','Kto is the nominative.*instrumental'],
 ['fr3:4','Co się interesujesz?','','^case$','Co is the nominative.*interesować się takes the instrumental'],
 ['nj:','Już nie pracuję','Jeszcze','już / jeszcze','Już nie = no longer.*not yet'],
 ['v:mówić:0','mówie','','accents','ę, not e'],
 ['v:uczyć się:1','uczę się','','verb person','ja-form uczę'],
 ['vs3:13','Studiujecie w Polsce.','','verb person','wy-form.*my-form'],
 /* lesson 4 */
 ['rodz:0','Mam jeden brat.','','number word|case','jednego'],
 ['accp:na','Czekam na on.','niego','^case$','czekać na.*accusative'],
 ['v:kochać:0','kochasz','','verb person','ty-form kochasz'],
 ['s4:12','Nasz syn ma osiem lata.','osiem lat','^case$','after osiem the years are lat'],
 /*L05:dterms*/
 /* lesson 5 */
 ['hob5:grać w tenisa','grać w tenis','','^case$','grać w \\+ the accusative.*tenisa'],
 ['hob5:grać na gitarze','grać na gitara','','^case$','instrument goes with grać na \\+ the locative'],
 ['hob5:grać na gitarze','grać w gitarze','','^phrase$','instrument goes with na'],
 ['hob5:chodzić po górach','chodzić po góry','','^case$','po means around'],
 ['hob5:słuchać muzyki','słuchać muzykę','','^case$','słuchać is always in the genitive'],
 ['jc5:nigdy','Nigdy chodzimy do kina','kina','^phrase$','nigdy.*keeps nie'],
 ['v:móc:1','może','','verb person','ty-form'],
 ['v:jeździć:0','jeździę','','stem change','Here you need the ja-form'],
 ['s5:4','Oni gra w tenisa','','verb number','oni / one-form'],
 /*L05:dterms:end*/
 /*L06:dterms*/
 /* lesson 6 */
 ['na6:pije','Do obiad piję kawę','obiadu','^case$','with a meal: do \\+ the genitive'],
 ['z6:f','Proszę herbatę z cytryna','cytryną','^case$','after z meaning “with” you need the instrumental'],
 ['v:płacić:0','płacie','','.','płacę'],
 ['s6:9','Ja nie jem mięso','','^case$','after nie, the object goes into the genitive'],
 /*L06:dterms:end*/
 /*L07:dterms*/
 /* lesson 7 */
 ['ruch7:isc','Dzisiaj chodzę do kina','kina','^phrase$','chodzić</b> = going on foot, regularly; here it is <b>iść|chodzić = going on foot, regularly; here it is iść'],
 ['ruch7:jezdz','Codziennie jadę do pracy tramwajem','tramwajem','^phrase$','here it is jeździć'],
 ['czym7:f','Jeżdżę do pracy taksówka','Jeżdżę','^case$','instrumental, without a preposition'],
 ['zegar7:wpol','Jest wpół do trzecia','','^(case|gender)$|.','.'],
 ['v:iść:0','idzie','','verb person','ja-form'],
 /*L07:dterms:end*/
 /*L08:dterms*/
 /* lesson 8 */
 ['ok8:wpol','o wpół do ósma','ósmej','^case$','-ej'],
 ['dok8:f','Może pójdziemy do szkoła?','szkoły','^case$','after do you need the genitive.*-y'],
 ['nie8:f','Nie lubię herbatę.','herbaty','^case$','after nie, the object goes into the genitive'],
 ['gp8:sh','Nie lubię ją.','jej','^case$','genitive'],
 /*L08:dterms:end*/
 /*L09:dterms*/
 /* lesson 9 */
 ['ile9:pl','Proszę kilo pomidory.','pomidorów','^case$','quantity \\(kilo\\).*genitive.*-ów.*pomidor → pomidorów'],
 ['ile9:pl','Proszę kilo jabłka.','jabłek','^case$','an e slips in.*jabłko → jabłek'],
 ['nm9:pl','Nie ma banany.','bananów','^case$','nie ma \\(there is no …\\).*genitive'],
 ['nl9:adj','Nie noszę niebieskie spódnice.','niebieskich','^case$','-ych \\(-ich after k and g\\)'],
 ['pod9:pl','Podoba mi się te buty.','Podobają mi się te buty','verb person','thing you like is the subject.*more than one thing'],
 ['v:nosić:5','nosią','','^phrase$','s → sz'],
 ['s9:14','Ile kosztuje te buty?','','verb number','oni / one-form'],
 /*L09:dterms:end*/
 /*L10:dterms*/
 /* lesson 10 */
 ['vp10:być:3','byłem','','past tense','ja \\(a man\\).*ja \\(a woman\\).*-łam → byłam'],
 ['vp10:mieć:9','miały','','past tense','-eć verbs keep the e only for men'],
 ['vp10:robić:0','robię','','past tense','present.*past form for ja \\(a man\\)'],
 ['vp10:jeść:9','jadli','','^phrase$','jedli'],
 ['pt10:ec','One mieli problem.','One miały','past tense','one \\(no men\\).*-ły'],
 ['s10:10','Pogoda był bardzo ładna.','','past tense','subject is Pogoda.*-ła → była'],
 ['s10:16','One byli w Berlinie trzy dni.','','past tense','subject is One'],
 ['s10:5','W marzec mój tata był bardzo chory.','','^case$','after w a month is in the locative'],
 ['s10:18','Kiedy byłem szesnaście lat, chciałem być muzykiem.','','^phrase$','mieć'],
 /*L10:dterms:end*/
 /*L11:dterms*/
 /* lesson 11 */
 ['vfb11:0','będziesz','','verb person','future of być'],
 ['vf11:ja','Będę robię zakupy.','robić zakupy','future','infinitive'],
 ['vfm11:móc:1','będę mogę','','future','past form'],
 ['s11:13','W niedzielę odpoczywam.','odpoczywać','future','future needs'],
 ['s11:4','Przepraszam, ale nie jestem dziś na imprezie.','','future','present.*future'],
 /*L11:dterms:end*/
 /*L12:dterms*/
 /* lesson 12 */
 ['loc12:ie','w sklep','w sklepie','^case$','locative.*-ie'],
 ['loc12:e','na stół','na stole','^case$','locative.*ł → le'],
 ['loc12:u','w dom','w domu','^case$','locative.*-u'],
 ['loc12:adj','w stary domu','starym domu','^case$','agrees with domu.*locative.*-ym'],
 ['zl12:ty','o ty','','^phrase$','o tobie'],
 /*L12:dterms:end*/
 /*L13:dterms*/
 /* lesson 13: Gdzie? or Dokąd? */
 ['dk13:nad','Jadę nad morzem.','Jadę nad morze.','^phrase$','Jadę.*Dokąd\\?.*nad morze.*nad morzem.*Gdzie\\?'],
 ['gd13:u','Jestem do kolegi.','Jestem u kolegi','^phrase$','Jestem.*Gdzie\\?.*u kolegi.*do kolegi.*Dokąd\\?'],
 ['dk13:w','Idę w kinie.','Idę do kina','^phrase$','idę.*Dokąd\\?.*do kina'],
 ['dk13:gory','Jadę w górach.','Jadę w góry','^phrase$','Dokąd\\?.*w góry'],
 ['gd13:na','Jestem na pocztę.','Jestem na poczcie','^phrase$','Gdzie\\?.*na poczcie'],
 ['gd13:nad','Jestem nad morzu.','Jestem nad morzem','^case$','morzu is the locative.*nad.*instrumental'],
 ['dk13:u','Idę do kolega.','Idę do kolegi','^case$','kolega is the nominative.*do.*genitive'],
 ['urq13:za','Jedziemy na urlop na tydzień.','za tydzień','^phrase$','za.*in.*na.*for'],
 ['urq13:jak','Jedziemy na urlop za tydzień.','na tydzień','^phrase$','na.*for.*za.*in'],
 ['urq13:czym','Jedziemy pociąg.','pociągiem','^case$','pociąg is the nominative.*instrumental'],
 ['urq13:zkim','Jadę na urlop z rodzina.','z rodziną','^case$','rodzina is the nominative.*z meaning “with”.*instrumental'],
 ['v:nocować:3','nocuje','','verb person','on / ona-form nocuje.*my-form'],
 ['v:lecieć:0','leci','','verb person','on / ona-form leci.*ja-form'],
 ['s13:9','Kraków i Warszawa leży nad Wisłą.','','verb','leżą'],
 ['s13:2','Renata była w fryzjera.','','.','u'],
 /*L13:dterms:end*/
 /*L14:dterms*/
 /* lesson 14: plural of things, prepositions of place, stoi / leży / wisi */
 ['pp14:gen','Garaż jest obok domem.','Garaż jest obok domu','^case$','domem is the instrumental.*obok.*genitive'],
 ['pp14:ins','Kot jest pod łóżko.','Kot jest pod łóżkiem','^case$','łóżko is the nominative.*pod.*instrumental'],
 ['pp14:miedzy','Stolik jest między sofa a fotelem.','Stolik jest między sofą','^case$','sofa is the nominative.*między.*instrumental'],
 ['pp14:loc','Biurko jest przy ścianę.','Biurko jest przy ścianie','^case$','ścianę is the accusative.*przy.*locative'],
 ['slw14:wisiec','Lampa stoi na suficie.','Lampa wisi na suficie','different verb','stać.*wisieć'],
 ['slw14:lezec','Dywan wisi na podłodze.','Dywan leży','different verb','wisieć.*leżeć'],
 ['lm14:te','Te lustra są bardzo drogi.','lustra','.','drogie'],
 ['lm14:y','te sofa','sofy','number','sofa is singular'],
 ['v:wisieć:0','wisi','','verb person','on / ona-form wisi.*ja-form'],
 ['s14:6','Książki stoi na regale.','','verb','stoją'],
 /*L14:dterms:end*/
 /*L15:dterms*/
 /* lesson 15: adverb, weather, boli / bolą, symptoms */
 ['pog15:jest','Dziś jest zimny.','Dziś jest zimno','^phrase$','adverb.*Jest zimno'],
 ['jak15:s','Mój mąż jeździ bardzo szybki.','jeździ bardzo szybko','szybki / szybko','adjective.*adverb szybko'],
 ['bol15:pl','Boli mnie oczy.','Bolą mnie oczy','boli / bolą','oczy is plural.*bolą'],
 ['bol15:sg','Boli mnie głowę.','głowa','^case$','nominative: głowa'],
 ['bol15:sg','Moja głowa boli.','głowa','^phrase$','Boli mnie głowa'],
 ['lek15:mam','Mam gorączka.','Mam gorączkę','^case$','gorączka is the nominative.*mieć.*accusative'],
 ['lek15:nie','Nie mam grypę.','grypy','^case$','grypę is the accusative.*nie.*genitive'],
 ['v:czuć się:0','czujesz się','','verb person','ty-form czujesz.*ja-form'],
 ['pr15:kiedy','W grudzień jest zimno.','W grudniu','^case$','grudzień is the nominative.*w.*locative'],
 /*L15:dterms:end*/
 /*L16:dterms*/
 /* lesson 16: aspect, past forms, kilka + genitive plural */
 ['asc16:pf','czytałem','przeczytałem','^aspect$','czytać.*imperfective.*przeczytać.*perfective.*wreszcie'],
 ['asc16:ipf','przeczytał','czytał','^aspect$','perfective.*czytać.*imperfective.*godziny'],
 ['asc16:pf','dzwonił','zadzwonił','^aspect$','dzwonić.*imperfective.*zadzwonić.*perfective'],
 ['pf16:wziąć','Wzięłam prysznic.','Wziąłem prysznic','gender|verb|past tense','wziąłem'],
 ['pf16:pójść','Ona poszedła do pracy.','Ona poszła do pracy','.','poszła'],
 ['kil16:0','kilka książki','kilka książek','case','after kilka.*genitive plural'],
 ['s16:12','W zeszłym roku czytałem piętnaście książek.','','^aspect$','przeczytać'],
 /*L16:dterms:end*/
 /*L17:dterms*/
 /* lesson 17 */
 ['gw17:w','Gram w tenis.','Gram w tenisa','^case$','tenis is the nominative.*grać w.*accusative.*tenis takes -a'],
 ['gw17:na','Jeżdżę na narty.','Jeżdżę na nartach','^case$','jeździć na.*locative'],
 ['kto17:f','Ona jest siatkarka.','Ona jest siatkarką','^case$','instrumental'],
 ['kto17:f','Ona jest siatkarzem.','Ona jest siatkarką','man / woman','word for a man'],
 ['zaj17:mi','Sprzątanie zajmuje mnie godzinę.','Sprzątanie zajmuje mi godzinę','^phrase$','dative'],
 ['zaj17:mi','Sprzątanie zajmuje mi godzina.','Sprzątanie zajmuje mi godzinę','^case$','godzina is the nominative.*accusative'],
 ['zaj17:ile','Co zajmuje pan najwięcej czasu?','Co zajmuje panu','^case$','zajmuje.*dative'],
 ['v:trenować:0','trenujesz','','verb person','ty-form trenujesz'],
 ['v:przegrywać:5','przegrywa','','verb (person|number)','on / ona-form przegrywa.*oni / one-form'],
 ['vs17:10','Pływać jest zdrowe.','','^phrase$','pływanie'],
 ['vs17:7','W drużynie jest jedenaście zawodników.','jedenastu','number word','jedenastu'],
 /*L17:dterms:end*/
 /*L18:dterms*/
 /* lesson 18 */
 ['ucz18:ucz','Uczę się historię.','Uczę się historii','^case$','uczyć się.*genitive'],
 ['ucz18:stud','Studiuję historii.','Studiuję historię','^case$','studiować.*accusative'],
 ['rek18:ins','Zajmujemy się projekty europejskie.','projektami','^case$','instrumental'],
 ['rek18:loc','Często rozmawiamy o polska gramatyka.','gramatyce','^case$','locative'],
 ['pyt18:1','Co się uczysz?','','^case$','genitive'],
 ['trz18:','Trzeba często powtarzam nowe słowa.','powtarzać','verb form','infinitive'],
 ['v:zajmować się:0','zajmujesz się','','verb person','ty-form'],
 ['kg18:','kurs taniec','tańca','^case$|stem change','tańca'],
 /*L18:dterms:end*/
 /*L19:dterms*/
 /* lesson 19 */
 ['zyc19:czego','Życzę ci dużo zdrowie!','dużo zdrowia','^case$','genitive'],
 ['zyc19:komu','Życzę ty wszystkiego najlepszego!','Życzę ci wszystkiego najlepszego','^case$','dative'],
 ['okaz19:','Wszystkiego najlepszego z okazji urodziny!','urodzin','^case$','z okazji.*genitive'],
 ['wol19:pan','Szanowny Panie Profesor','Profesorze','^case$','vocative'],
 ['wsz19:Szczęśliwego Nowego Roku!','Szczęśliwy Nowy Rok!','','^phrase$','genitive'],
 ['v:życzyć:1','życzę','','verb person','ja-form życzę'],
 ['v:dzielić się:3','dzielimy','','missing się','dzielić się'],
 /*L19:dterms:end*/
 /*L20:dterms*/
 /* lesson 20 */
 ['zep20:zepsul','Drukarka się zepsuł.','Drukarka','^gender$','drukarka.*feminine.*zepsuła'],
 ['zep20:jest','Drukarka jest zepsuty.','Drukarka','^gender$','zepsuta'],
 ['zep20:nie','Komputer nie pracuje.','Komputer','^phrase$','nie działa'],
 ['obce20:nie','Nie mam skaner.','skanera','^case$','genitive'],
 ['v:eksportować:3','eksportujecie','','verb person','wy-form'],
 /*L20:dterms:end*/
];
/* 2. one or more wrong answers for every grammatical feature, on made-up questions */
const SYN=[
 // from the review: animate forms on a thing, adjectives agreeing with their noun
 [S('x','Jaki masz adres?'),'Jakiego masz adres','^gender$','person or an animal.*adres is a thing'],
 [S('x','Dzień dobry.'),'Dzień dobrego','case','agrees with Dzień, which is in the nominative'],
 // case: prepositions
 [S("I'm from Belgium.",'Jestem z Belgii.'),'Jestem z Belgia','^case$','Belgia is the nominative.*genitive: z Belgii'],
 [S("I'm from Belgium.",'Jestem z Belgii.'),'Jestem w Belgii','z / w|w / z','z = from'],
 [S('Skąd jesteś?','Jestem z Polski.'),'Jestem w Polsce','w / z|z / w','Skąd'],
 [S("I'm from Poland.",'Jestem z Polski.'),'Jestem z Polskę','^case$','Polskę is the accusative.*genitive'],
 [S('Mieszkam ___ (Gandawa).','w Gandawie'),'w Gandawy','^case$','Gandawy is the genitive.*locative'],
 [S('He is from Germany.','On jest z Niemiec.'),'On jest z Niemcy','^case$','Niemcy is the nominative.*genitive: z Niemiec'],
 [S('x','Do widzenia.'),'Do widzenie','^case$','widzenie is the nominative.*do.*genitive'],
 [S('x','Wszystko w porządku.'),'Wszystko w porządek','^case$','porządek is the nominative.*locative'],
 // case: noun + genitive, mieć + accusative, nie + genitive
 [S("What's your phone number?",'Jaki masz numer telefonu?'),'Jaki masz numer telefon','^case$','telefon is the nominative.*“of …”.*genitive: numer telefonu'],
 [S('I have a sister.','Mam siostrę.'),'Mam siostra','^case$','siostra is the nominative.*mieć.*accusative'],
 [S("I don't have a problem.",'Nie mam problemu.'),'Nie mam problem','^case$','problem is the accusative.*nie.*genitive'],
 [S("I don't have a question.",'Nie mam pytania.'),'Nie mam pytanie','^case$','pytanie is the accusative.*nie.*genitive'],
 [S("I don't have coffee.",'Nie mam kawy.'),'Nie mam kawę','^case$','kawę is the accusative.*nie.*genitive'],
 // 2–4 / 5+
 [S('two houses','dwa domy'),'dwa dom','number','dom is singular.*2, 3, 4.*nominative plural'],
 [S('five houses','pięć domów'),'pięć domy','^case$','domy is the nominative plural.*5 and up.*genitive plural'],
 [S('five houses','pięć domów'),'pięć dom','case \\+ number','dom is the nominative singular.*genitive plural'],
 [S('three questions','trzy pytania'),'trzy pytań','^case$','pytań is the genitive plural.*nominative plural'],
 // subject and verb
 [S('Skąd pani jest?','Skąd pani jest?'),'Skąd pani jesteś','verb person','ty-form jesteś; the subject is pani'],
 [S('Jak się pani ___?','nazywa'),'nazywasz','verb person','subject is pani'],
 [S('Michael teraz ___ w Krakowie.','mieszka'),'mieszkam','verb person','Michael is one person'],
 [S('One ___ z Niemiec.','są'),'jesteście','verb person','subject is One'],
 [S('(my) ___ dom w Krakowie.','mamy'),'masz','verb person','ty-form masz; the subject is my'],
 [S('ty ___','masz'),'macie','verb number|verb person','wy-form macie'],
 [S('Skąd państwo ___?','są'),'jest','verb (person|number)','państwo, panowie and panie take'],
 [S('(Magda i Dominika) ___ są z Polski.','One'),'Oni','oni / one','no man in the group'],
 [S('(pan Kamil i pani Grażyna) ___ są z Polski.','Oni'),'One','oni / one','Kamil is a man'],
 // agreement
 [S('Do you have a new car?','Czy macie nowe auto?'),'Czy macie nowy auto','^gender$','nowy is masculine; it agrees with auto, which is neuter'],
 [S('x','Jakie masz imię?'),'Jaki masz imię','^gender$','agrees with imię, which is neuter'],
 [S('x','Jaka to ulica?'),'Jaki to ulica','^gender$','ulica, which is feminine'],
 // word order, się
 [S('x','Nazywam się Jan.'),'Się nazywam Jan','word order','się never comes first'],
 [S('x','Miło mi.'),'Mi miło','word order','mi never comes first'],
 [S('x','Mam na imię Jan.'),'Mam się na imię Jan','extra się','does not take'],
 // jak / jaki / co · być / mieć · dobry / dobrze
 [S('x','Jak masz na imię?'),'Co masz na imię','co / jak','co = what'],
 [S('x','Mam na imię Jan.'),'Jestem na imię Jan','być / mieć','I have as first name'],
 [S('x','Mam się dobrze.'),'Mam się dobry','dobry / dobrze','adverb'],
 [S('Please speak more slowly.','Proszę mówić wolniej.'),'Proszę mówisz wolniej','verb form','after proszę.*infinitive'],
 [S('Please repeat.','Proszę powtórzyć.'),'Proszę powtórz','ending','infinitive'],
 // z / ze, w / we
 [S('I live in Wrocław.','Mieszkam we Wrocławiu.'),'Mieszkam w Wrocławiu','z / ze, w / we','we Wrocławiu'],
 [S('x','Mieszkam w Gandawie.'),'Mieszkam we Gandawie','z / ze, w / we','w becomes we'],
 [S('USA','ze Stanów Zjednoczonych'),'z Stanów Zjednoczonych','z / ze, w / we','ze Stanów'],
 // missing words
 [S('x','Jestem z Belgii.'),'Jestem Belgii','missing z','genitive'],
 [S('x','Mieszkam w Gandawie.'),'Mieszkam Gandawie','missing w','locative'],
 [S('x','Mam na imię Jan.'),'Mam imię Jan','missing na','I have as first name'],
 [S('x','On jest z Polski.'),'On z Polski','missing verb','keeps the verb'],
 [S('ja ___','mam'),'ja mam','extra word','already in the sentence'],
 // spelling fallback
 [S('x','Dziękuję.'),'Dziekuje','accents','ę, not e'],
 [S('x','Mieszkam w Krakowie.'),'Mieszkam w Krakówie','stem change','ó becomes o'],
 [S('x','Mieszkam w Łodzi.'),'Mieszkam w Łódzi','stem change','ó becomes o'],
 [S('x','Kraków'),'Krakuw','ó / u','written with ó'],
 [S('x','Przepraszam.'),'Pszepraszam','rz / sz','rz'],
 [S('x','chleb'),'hleb','ch / h','written with ch'],
 [S('x','Jestem z Francji.'),'Jestem z Francii','-ii / -ji','Francja → z Francji'],
 [S('x','Jestem z Belgii.'),'Jestem z Belgji','-ii / -ji','Belgia → z Belgii'],
 [S('x','Mieszkam w Warszawie.'),'Mieszkam w Warszawu','ending','Right word, wrong ending.*locative'],
 [S('x','Mieszkam w Krakowie.'),'Mieszkam w Krakow','^case$','Kraków'],
 [S('x','Dziękuję.'),'Dźękuję','ci / ć','before a vowel'],
 [S('x','Mam pytanie!'),'Mam qqqq','different word','not a word from the course'],
 [S('x','Mieszkam w Gandawie.'),'Mieszkam w Brukseli','different word','means'],
 // lesson 3: być + instrumental, to + nominative, adjectives on their own, interesować się, languages, man / woman
 [S('He is a Pole.','On jest Polakiem.'),'On jest Polak','^case$','Polak is the nominative.*after jest a noun that says who someone is goes into the instrumental'],
 [S('She is a Pole.','Ona jest Polką.'),'Ona jest Polka','^case$','Polka is the nominative.*instrumental'],
 [S('She is a Pole.','Ona jest Polką.'),'Ona jest Polakiem','man / woman','Polakiem is the word for a man \\(Polak\\); here it is a woman: Polka → Polką'],
 [S('This is a Pole.','To jest Polak.'),'To jest Polakiem','^case$','with to the noun stays in the nominative'],
 [S('He is a German.','On jest Niemcem.'),'On jest Niemiecem','stem change','the e drops out'],
 [S('He is a driver.','On jest kierowcą.'),'On jest kierowcem','ending','instrumental'],
 [S('I am unemployed.','Jestem bezrobotny.'),'Jestem bezrobotnym','^case$','bezrobotnym is the instrumental; an adjective on its own'],
 [S('I am interested in sport.','Interesuję się sportem.'),'Interesuję się sport','^case$','sport is the nominative.*interested in.*instrumental'],
 [S('She is interested in Polish history.','Ona interesuje się polską historią.'),'Ona interesuje się polska historia','^case$','historia is the nominative.*instrumental'],
 [S('I am learning Polish.','Uczę się polskiego.'),'Uczę się polski','^case$','polski is the nominative.*genitive'],
 [S('I speak English.','Mówię po angielsku.'),'Mówię angielski','^phrase$','po \\+ the -sku form'],
 [S('I speak English.','Mówię po angielsku.'),'Mówię po angielski','^phrase$','After po the language takes the -sku form'],
 [S('I know English.','Znam angielski.'),'Znam po angielsku','^phrase$','language itself'],
 [S('They are ambitious students.','One są ambitnymi studentkami.'),'One są ambitnymi studentami','man / woman','word for a man'],
 [S('They are tall men.','Oni są wysokimi mężczyznami.'),'Oni są wysokie mężczyznami','^case$','agrees with mężczyznami, which is in the instrumental'],
 [S('Piotrek and Magda are nice children.','Piotrek i Magda są sympatycznymi dziećmi.'),'Piotrek i Magda są sympatycznymi dzieckami','stem change','irregular'],
 // lesson 4: the accusative (Mam brata, Mam siostrę), adjectives and mój / ten with it, pronouns, czekać na, Kogo?, lat / lata
 [S('I have a brother.','Mam brata.'),'Mam brat','^case$','brat is the nominative.*mieć.*accusative.*masculine and a person, so it takes -a.*brat → brata'],
 [S('I have a dog.','Mam psa.'),'Mam pies','^case$','pies is masculine and an animal, so it takes -a.*pies → psa'],
 [S('I have a sister.','Mam siostrę.'),'Mam siostra','^case$','Nouns in -a take -ę: siostra → siostrę'],
 [S('I have a friend.','Mam kolegę.'),'Mam kolega','^case$','kolega is a man, but it ends in -a, so it takes -ę'],
 [S('I have a computer.','Mam komputer.'),'Mam komputera','^case$','komputera is the genitive.*a thing, so the accusative is the dictionary form'],
 [S('I have a father.','Mam ojca.'),'Mam ojcieca','stem change','the ie drops out'],
 [S('I have a nice brother.','Mam sympatycznego brata.'),'Mam sympatyczny brata','^case$','agrees with brata, which is in the accusative.*-ego'],
 [S('I have an intelligent dog.','Mam inteligentnego psa.'),'Mam inteligentny psa','^case$','inteligentnego.*-ego'],
 [S('I love my family.','Kocham moją rodzinę.'),'Kocham moja rodzinę','^case$','moja is the nominative.*agrees with rodzinę, which is in the accusative'],
 [S('I know this book.','Znam tę książkę.'),'Znam ta książkę','^case$','tę for feminine'],
 [S('I have a sister.','Mam siostrę.'),'Mam brata','man / woman','word for a man \\(brat\\); here it is a woman: siostra → siostrę'],
 [S('This is my sister.','To jest moja siostra.'),'To jest mój siostra','^gender$','mój is masculine; it agrees with siostra, which is feminine'],
 [S('I love you.','Kocham cię.'),'Kocham ty','^case$','ty .* is the nominative.*accusative.*The accusative of ty is cię'],
 [S('I know him.','Znam go.'),'Znam on','^case$','The accusative of on is go'],
 [S('I know him.','Znam go.'),'Znam jego','pronoun form','short form'],
 [S('I am waiting for you.','Czekam na ciebie.'),'Czekam na ty','^case$','czekać na.*accusative'],
 [S('I am waiting for him.','Czekam na niego.'),'Czekam na go','^phrase$','n- form: na niego'],
 [S('Who do you like?','Kogo lubisz?'),'Kto lubisz?','^case$','takes the accusative.*Kogo\\? for a person'],
 [S('What kind of dog do you have?','Jakiego psa masz?'),'Jaki psa masz?','^case$','agrees with psa.*-ego'],
 [S('I am 24.','Mam dwadzieścia cztery lata.','Mam 24 lata.'),'Mam dwadzieścia cztery lat','^case$','after dwadzieścia cztery the years are lata'],
 [S('I am 21.','Mam dwadzieścia jeden lat.','Mam 21 lat.'),'Mam dwadzieścia jeden lata','^case$','after dwadzieścia jeden the years are lat'],
 [S('I am 21.','Mam dwadzieścia jeden lat.','Mam 21 lat.'),'Mam 21 lata','^case$','after 21 the years are lat'],
 [S('She is 14.','Ona ma czternaście lat.'),'Ona ma czternaście lata','^case$','not 12–14'],
 [S('This child is two.','To dziecko ma dwa lata.'),'To dziecko ma dwa rok','^number$','rok is singular; after dwa the years are lata'],
 [S('I am 24.','Mam dwadzieścia cztery lata.','Mam 24 lata.'),'Jestem 24','^phrase$','age goes with mieć'],
 [S('I am 24.','Mam dwadzieścia cztery lata.'),'Jestem dwadzieścia cztery lata','być / mieć','Mam 30 lat'],
 [S('I have two brothers.','Mam dwóch braci.'),'Mam dwa brata','number word','men are counted with dwóch'],
 [S('I have three children.','Mam troje dzieci.'),'Mam trzy dzieci','number word','dwoje, troje, czworo'],
 [S('What is your e-mail address?','Jaki masz adres e-mailowy?'),'Jaki masz adres e-mailowa?','^gender$','e-mailowa is feminine; it agrees with adres'],

 /*L05:dsyn*/
 // lesson 5: lubić + infinitive / accusative, interesować się + instrumental, nigdy nie, chcieć / móc + infinitive, hobby phrases
 [S('I like reading books.','Lubię czytać książki.'),'Lubię czytam książki','verb form','after lubię the second verb stays in the infinitive'],
 [S('I want to study economics.','Chcę studiować ekonomię.'),'Chcę studiuję ekonomię','verb form','after chcę the second verb stays in the infinitive'],
 [S('Can you speak more slowly?','Czy możesz mówić wolniej?'),'Czy możesz mówisz wolniej','verb form','after możesz.*infinitive'],
 [S('I like music.','Lubię muzykę.'),'Lubię muzyką','^phrase$','instrumental.*interesować się'],
 [S('I am interested in music.','Interesuję się muzyką.'),'Interesuję się muzykę','^case$','muzykę is the accusative.*instrumental'],
 [S('She never watches television.','Ona nigdy nie ogląda telewizji.'),'Ona nigdy nie ogląda telewizję','^case$','after nie, the object goes into the genitive'],
 [S('We never go to the cinema.','Nigdy nie chodzimy do kina.'),'Nigdy chodzimy do kina','^phrase$','keeps nie'],
 [S('I like skiing.','Lubię jeździć na nartach.'),'Lubię jeździć na narty','^case$','jeździć na takes the locative'],
 [S('I like going to the disco.','Lubię chodzić na dyskotekę.'),'Lubię chodzić na dyskoteka','^case$','event goes with chodzić na \\+ the accusative'],
 [S('Do you play tennis?','Czy grasz w tenisa?'),'Czy grasz na tenisa','^phrase$','A game goes with w'],
 [S('Could you speak more slowly?','Czy może pan mówić wolniej?'),'Czy możesz pan mówić wolniej','verb person','subject is pan'],
 [S('I meet up with friends.','Spotykam się z kolegami.'),'Spotykam się z koledzy','^case$','after z meaning “with” you need the instrumental'],
 /*L05:dsyn:end*/
 /*L06:dsyn*/
 // lesson 6: Proszę + accusative, na śniadanie / do obiadu, z + instrumental, the plural, prices, płacić kartą
 [S('A tomato soup, please.','Proszę zupę pomidorową.'),'Proszę zupa pomidorowa','^case$','proszę.*accusative'],
 [S('Chicken with potatoes, please.','Proszę kurczaka z ziemniakami.'),'Proszę kurczak z ziemniakami','^case$','kurczak is masculine and an animal'],
 [S('Coffee with milk, please.','Proszę kawę z mlekiem.'),'Proszę kawę z mleko','^case$','after z meaning “with” you need the instrumental'],
 [S('Tea with lemon, please.','Proszę herbatę z cytryną.'),'Proszę herbatę z cytrynę','^case$','after z meaning “with” you need the instrumental'],
 [S('For breakfast I eat bread.','Na śniadanie jem chleb.'),'Na śniadania jem chleb','^case$','for a meal: na \\+ the accusative'],
 [S('With supper I drink tea.','Do kolacji piję herbatę.'),'Do kolacja piję herbatę','^case$','with a meal: do \\+ the genitive'],
 [S('I drink tea without sugar.','Piję herbatę bez cukru.'),'Piję herbatę bez cukier','^case$','bez.*genitive'],
 [S('The potatoes cost 2 zł.','Ziemniaki kosztują dwa złote.'),'Ziemniaki kosztują dwa złotych','^case$','numbers that end in 2, 3, 4'],
 [S('The ham costs 25 zł.','Szynka kosztuje dwadzieścia pięć złotych.'),'Szynka kosztuje dwadzieścia pięć złote','^case$','every number that ends in 0, 1 or 5–9'],
 [S('We pay by card.','Płacimy kartą.'),'Płacimy kartę','^case$','płacić'],
 [S('I am thirsty.','Chce mi się pić.'),'Chcę mi się pić','^phrase$','on-form chce'],
 [S('fresh tomatoes','świeże pomidory'),'świeży pomidory','^(case|number|gender)','agrees with pomidory'],
 /*L06:dsyn:end*/
 /*L07:dsyn*/
 // lesson 7: iść / chodzić, jechać / jeździć, czym, umieć, ze mną, w poniedziałek, the hours
 [S('Today I am going to the cinema.','Dzisiaj idę do kina.'),'Dzisiaj chodzę do kina','^phrase$','going on foot, regularly; here it is iść'],
 [S('I go to work by tram every day.','Codziennie jeżdżę do pracy tramwajem.'),'Codziennie jadę do pracy tramwajem','^phrase$','here it is jeździć'],
 [S('I go to work by tram.','Jeżdżę do pracy tramwajem.'),'Jeżdżę do pracy tramwaj','^case$','instrumental, without a preposition'],
 [S('Can you swim?','Czy umiesz pływać?'),'Czy umiesz pływasz','verb form','after umiesz|infinitive'],
 [S('Are you coming with us?','Idziesz z nami?'),'Idziesz z my','^case$','instrumental'],
 [S('On Monday I am going to Warsaw.','W poniedziałek jadę do Warszawy.'),'W poniedziałku jadę do Warszawy','^case$','w takes the accusative'],
 [S('It is twenty past four.','Jest dwadzieścia po czwartej.'),'Jest dwadzieścia po czwarta','^(case|gender)$','after po.*-ej'],
 [S('He gets up.','On wstaje.'),'On wstawa','.','wstaje'],
 /*L07:dsyn:end*/
 /*L08:dsyn*/
 // lesson 8: o + hour, od … do …, do + genitive (endings), na + accusative, nie + genitive, genitive pronouns
 [S('I get up at seven.','Wstaję o siódmej.'),'Wstaję o siódma','^case$','after o \\(at\\) the hour is in the -ej form'],
 [S('from nine to one','od dziewiątej do trzynastej'),'od dziewiąta do trzynastej','^case$','after od \\(from\\)'],
 [S('Shall we go to the club?','Może pójdziemy do klubu?'),'Może pójdziemy do klub?','^case$','Most masculine things take -u'],
 [S('I am going to my cousin’s.','Idę do kuzyna.'),'Idę do kuzyn','^case$','A man or an animal takes -a'],
 [S('Shall we go to the disco?','Może pójdziemy do dyskoteki?'),'Może pójdziemy do dyskoteka?','^case$','-i after k, g'],
 [S('Shall we go to the cinema?','Może pójdziemy do kina?'),'Może pójdziemy na kino?','^phrase$','A place takes do'],
 [S('Shall we go for a coffee?','Może pójdziemy na kawę?'),'Może pójdziemy do kawy?','^phrase$','na \\+ the accusative'],
 [S('Shall we go for a coffee?','Może pójdziemy na kawę?'),'Może pójdziemy na kawa?','^case$','accusative'],
 [S('I do not like French cuisine.','Nie lubię francuskiej kuchni.'),'Nie lubię francuską kuchnię','^case$','after nie, the object goes into the genitive'],
 [S('I am not interested in sport.','Nie interesuję się sportem.'),'Nie interesuję się sportu','^case$','instrumental'],
 [S('I do not like her.','Nie lubię jej.'),'Nie lubię ona','^case$','genitive'],
 [S('This is for him.','To jest dla niego.'),'To jest dla go','^phrase$','n- form'],
 /*L08:dsyn:end*/
 /*L09:dsyn*/
 // lesson 9: a quantity + the genitive, nie ma, nie + the genitive plural, Proszę + the accusative, mam na sobie, podobać się
 [S('A bottle of mineral water, please.','Proszę butelkę wody mineralnej.'),'Proszę butelkę woda mineralna','^case$','quantity \\(butelkę\\).*genitive'],
 [S('A bottle of mineral water, please.','Proszę butelkę wody mineralnej.'),'Proszę butelka wody mineralnej','^case$','after proszę.*accusative.*-ę'],
 [S('A kilo of lemons, please.','Proszę kilo cytryn.'),'Proszę kilo cytryny','^case$','Feminine nouns drop their ending.*cytryna → cytryn'],
 [S('There is no bread.','Nie ma chleba.'),'Nie ma chleb','^case$','nie ma.*genitive'],
 [S('There is no bread.','Nie ma chleba.'),'Nie jest chleba','^phrase$','nie ma'],
 [S('There are no cheap tomatoes.','Nie ma tanich pomidorów.'),'Nie ma tanie pomidorów','^case$','agrees with pomidorów.*genitive.*-ych'],
 [S('I don’t eat fish.','Nie jem ryb.'),'Nie jem ryby','^case$','after nie.*genitive.*ryba → ryb'],
 [S('I am wearing a white blouse.','Mam na sobie białą bluzkę.'),'Mam na sobie białą bluzka','^case$','mam na sobie.*accusative.*bluzka → bluzkę'],
 [S('I like this sweater.','Podoba mi się ten sweter.'),'Podoba ja się ten sweter','^case$','podobać się.*dative'],
 [S('I like these shoes.','Podobają mi się te buty.'),'Podoba mi się te buty','verb person','buty is more than one thing.*podobają'],
 [S('I like this sweater.','Podoba mi się ten sweter.'),'Podobają mi się ten sweter','verb person','sweter is one thing.*podoba się'],
 [S('Six eggs, please.','Proszę sześć jajek.'),'Proszę sześć jajka','^case$','after sześć.*genitive plural.*an e slips in'],
 /*L09:dsyn:end*/
 /*L10:dsyn*/
 // lesson 10: the past tense (person, gender, -eć, irregular), w + months, temu
 [S('Yesterday I watched TV. (a woman)','Wczoraj oglądałam telewizję.'),'Wczoraj oglądałem telewizję','past tense','ja \\(a man\\).*ja \\(a woman\\).*-łam'],
 [S('Anna and Ewa lived in Gdańsk.','Anna i Ewa mieszkały w Gdańsku.'),'Anna i Ewa mieszkali w Gdańsku','past tense','no man in the group.*-ły'],
 [S('Jan and Anna lived in Gdańsk.','Jan i Anna mieszkali w Gdańsku.'),'Jan i Anna mieszkały w Gdańsku','past tense','a man is in the group.*-li'],
 [S('They had a problem. (men)','Oni mieli problem.'),'Oni miali problem','.','.'],
 [S('He could not sleep.','On nie mógł spać.'),'On nie może spać','past tense','present.*past form for on'],
 [S('I was in Kraków. (a man)','Byłem w Krakowie.'),'Jestem w Krakowie','past tense','present.*past'],
 [S('In January.','W styczniu.'),'W styczeń','^case$','styczeń is the nominative.*a month is in the locative'],
 [S('in January','w styczniu'),'w stycznia','^case$','locative'],
 [S('We walked to school. (women)','Szłyśmy do szkoły.'),'Szedłyśmy do szkoły','^phrase$','szł-'],
 [S('He could not sleep.','On nie mógł spać.'),'On nie mogłem spać','past tense','ja \\(a man\\).*on'],
 /*L10:dsyn:end*/
 /*L11:dsyn*/
 // lesson 11: the future (będę …, będę + the infinitive, będę mógł / mogła), za + time, lata after a number
 [S('I will be at home.','Będę w domu.'),'Będziesz w domu','verb person','future of być for ty-form'],
 [S('She will work at home.','Ona będzie pracować w domu.','Ona będzie pracowała w domu.'),'Ona będzie pracuje w domu','future','infinitive'],
 [S('She will work at home.','Ona będzie pracowała w domu.'),'Ona będzie pracował w domu','future','subject is Ona'],
 [S('I will be able to work. (a woman)','Będę mogła pracować.'),'Będę mogę pracować','future','past form'],
 [S('I will be able to work. (a man)','Będę mógł pracować.'),'Będę móc pracować','^phrase$','będę mógł'],
 [S('I am 24.','Mam dwadzieścia cztery lata.','Mam 24 lata.'),'Mam dwadzieścia cztery lat','^case$','after dwadzieścia cztery the years are lata'],
 [S('Three years ago we lived in Gdańsk.','Trzy lata temu mieszkaliśmy w Gdańsku.'),'Trzy lat temu mieszkaliśmy w Gdańsku','^case$','lata'],
 /*L11:dsyn:end*/
 /*L12:dsyn*/
 // lesson 12: the locative after w, na, przy, po, o; adjectives; the plural; pronouns; po prawej stronie
 [S('I work at the university.','Pracuję na uniwersytecie.'),'Pracuję na uniwersytet','^case$','after na .*locative.*t → cie'],
 [S('I live in the town.','Mieszkam w mieście.'),'Mieszkam w miasto','^case$','locative.*st → ście'],
 [S('I am at work.','Jestem w pracy.'),'Jestem w praca','^case$','locative.*-y'],
 [S('We talk about sport.','Rozmawiamy o sporcie.'),'Rozmawiamy o sport','^case$','after o \\(about\\).*locative'],
 [S('After work I go home.','Po pracy idę do domu.'),'Po praca idę do domu','^case$','after po \\(after · around\\).*locative'],
 [S('He lives in a Polish company.','On pracuje w polskiej firmie.'),'On pracuje w polska firmie','^case$','agrees with firmie.*locative.*-ej'],
 [S('We were in the Polish mountains.','Byliśmy w polskich górach.'),'Byliśmy w polskich góry','^case$','-ach'],
 [S('I am thinking about you.','Myślę o tobie.'),'Myślę o ciebie','^case$','o mnie, o tobie'],
 [S('The hotel is on the right.','Hotel jest po prawej stronie.'),'Hotel jest po prawej strona','^case$','po prawej / lewej stronie.*locative'],
 /*L12:dsyn:end*/
 /*L13:dsyn*/
 /* lesson 13 */
 [S('I am going to the theatre.','Idę do teatru.'),'Idę w teatrze.','^phrase$','Dokąd\\?.*do teatru'],
 [S('We were at the seaside.','Byliśmy nad morzem.'),'Byliśmy do morza.','^phrase$','Gdzie\\?.*nad morzem'],
 [S('They live in the countryside.','Oni mieszkają na wsi.'),'Oni mieszkają na wieś.','^case$','na \\(on, at\\), saying where.*locative: na wsi'],
 [S('We are going to the lake.','Jedziemy nad jezioro.'),'Jedziemy nad jeziorem.','^phrase$','Dokąd\\?.*nad jezioro'],
 /*L13:dsyn:end*/
 /*L14:dsyn*/
 /* lesson 14 */
 [S('There is a garage next to the house.','Obok domu jest garaż.'),'Obok dom jest garaż.','^case$','dom is the nominative.*obok.*genitive'],
 [S('The lamp is above the table.','Lampa jest nad stołem.'),'Lampa jest nad stół.','^case$','nad.*instrumental'],
 /*L14:dsyn:end*/
 /*L15:dsyn*/
 /* lesson 15 */
 [S('It is sunny today.','Dziś jest słonecznie.'),'Dziś jest słoneczny.','^phrase$','adverb'],
 [S('Mum has a headache.','Mamę boli głowa.'),'Mama boli głowa.','^case$','mama is the nominative.*accusative'],
 /*L15:dsyn:end*/
 /*L16:dsyn*/
 /* lesson 16 */
 [S('I was reading the paper and suddenly the phone rang.','Czytałam gazetę i nagle zadzwonił telefon.'),'Czytałam gazetę i nagle dzwonił telefon.','^aspect$','zadzwonić.*nagle'],
 [S('Yesterday I studied for two hours.','Wczoraj uczyłem się dwie godziny.'),'Wczoraj nauczyłem się dwie godziny.','^aspect$','uczyć się.*imperfective'],
 /*L16:dsyn:end*/
 /*L17:dsyn*/
 // lesson 17: grać w / jeździć na, the word for a woman, verbal nouns, zajmuje mi
 [S('He plays chess.','On gra w szachy.'),'On gra szachy','missing w','w'],
 [S('I play tennis.','Gram w tenisa.'),'Gram na tenisa','^phrase$','grać w tenisa.*instrument'],
 [S('She is a volleyball player.','Ona jest siatkarką.'),'Ona jest siatkarzem','man / woman','word for a man'],
 [S('Swimming is healthy.','Pływanie jest zdrowe.'),'Pływanie jest zdrowy','^gender$','neuter'],
 [S('Smoking harms your health.','Palenie szkodzi zdrowiu.'),'Palić szkodzi zdrowiu','^phrase$','palenie'],
 [S('Work takes me a lot of time.','Praca zajmuje mi dużo czasu.'),'Praca zajmuje ja dużo czasu','^phrase$','dative'],
 /*L17:dsyn:end*/
 /*L18:dsyn*/
 // lesson 18: uczyć się / studiować, rekcja, question words, trzeba + infinitive
 [S('I am learning maths.','Uczę się matematyki.'),'Uczę się matematykę','^case$','uczyć się.*genitive'],
 [S('She studies philosophy (at university).','Ona studiuje filozofię.'),'Ona studiuje filozofia','^case$','studiować.*accusative'],
 [S('He works in politics.','On zajmuje się polityką.'),'On zajmuje się polityka','^case$','zajmować się.*instrumental'],
 [S('What are you learning?','Czego się uczysz?'),'Co się uczysz?','^case$','genitive'],
 [S('It is worth going to courses.','Warto chodzić na kursy.'),'Warto chodzę na kursy','verb form','infinitive'],
 /*L18:dsyn:end*/
 /*L19:dsyn*/
 // lesson 19: życzyć + dative + genitive, short wishes, z okazji, the vocative
 [S('I wish you lots of health!','Życzę ci dużo zdrowia!'),'Życzę ci dużo zdrowie','^case$','genitive'],
 [S('I wish you all the best!','Życzę ci wszystkiego najlepszego!','Życzę Ci wszystkiego najlepszego!'),'Życzę cię wszystkiego najlepszego','^case$','dative'],
 [S('Merry Christmas!','Wesołych Świąt!'),'Wesołych Święta','^case$','genitive'],
 [S('All the best on your name day!','Wszystkiego najlepszego z okazji imienin!'),'Wszystkiego najlepszego z okazji imieniny','^case$','z okazji.*genitive'],
 [S('Dear Professor, (to a man)','Szanowny Panie Profesorze'),'Szanowny Pan Profesorze','^case$','vocative'],
 /*L19:dsyn:end*/
 /*L20:dsyn*/
 // lesson 20: machines that broke, borrowed nouns and verbs, the speech
 [S('The printer has broken down.','Drukarka się zepsuła.'),'Drukarka się zepsuło','^gender$','feminine'],
 [S('The printer is broken.','Drukarka jest zepsuta.'),'Drukarka jest zepsuła','^phrase$','jest'],
 [S('I don’t have a smartphone.','Nie mam smartfona.'),'Nie mam smartfon','^case$','genitive'],
 [S('Thank you for your attention.','Dziękuję Państwu za uwagę.'),'Dziękuję Państwu za uwaga','^case$','accusative'],
 [S('We fax the document.','Faksujemy dokument.'),'Faksuję dokument','verb (person|number)','my-form|we'],
 /*L20:dsyn:end*/
];
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||'/opt/pw-browsers/chromium'});const p=await b.newPage();
 const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto('http://127.0.0.1:'+PORT+'/');await p.waitForTimeout(400);
 const R=await p.evaluate(([TERMS,SYN])=>{const plain=ns=>ns.map(x=>[x[0],x[1].replace(/<[^>]+>/g,'')]);const out=[];
  const check=(label,q,given,key,txt)=>{let ns;try{ns=plain(diagnose(given,q))}catch(e){out.push({label,given,ok:false,notes:['CRASH '+e.message]});return}
   const ok=ns.some(([k,t])=>new RegExp(key,'i').test(k)&&new RegExp(txt,'i').test(t));out.push({label,given,exp:(q.accept||[q.answer])[0],ok,notes:ns.map(([k,t])=>'['+k+'] '+t)})};
  TERMS.forEach(([id,given,need,key,txt])=>{const it=ITEMS.find(x=>x.id===id);if(!it){out.push({label:id,given,ok:false,notes:['TERM MISSING']});return}
   let q;for(let k=0;k<200;k++){q=it.make('write');if(!need||String((q.accept||[q.answer])[0]).includes(need))break}check(id,q,given,key,txt)});
  SYN.forEach(([q,given,key,txt])=>check('—',q,given,key,txt));
  /* 3. sweep: every term, typical slips made automatically; nothing may crash, and each slip must be named */
  const sweep={n:0,crash:[],miss:[]};const seen=new Set();
  ITEMS.forEach(it=>{for(let r=0;r<6;r++){const q=it.make('write');if(q.open||q.check||q.reveal||!q.accept)continue;const a=q.accept[0];if(seen.has(it.id+a))continue;seen.add(it.id+a);
   const T=tokens(a.replace(/[.!?]$/,''));const ctx=ctxOf(q,T.map(t=>t.w));const A=analyse(ctx.toks);
   const tries=[];
   if(strip(a)!==a)tries.push([strip(a),'accents|stem change|ó / u|.']);
   A.slice(ctx.off,ctx.off+T.length).forEach((x,k)=>{const an=x.an;if(!an||!an.e)return;const raw=T[k].raw;
    if((an.pos==='noun'||an.pos==='name')&&an.case!=='nom'&&x.rule&&!an.e.indecl&&lo(an.e.lemma)!==lo(raw)){const nomf=an.e.g==='pl'||an.num==='pl'?an.e.pl[0]:an.e.sg[0];if(lo(nomf)!==lo(raw))tries.push([a.replace(raw,nomf),'case']);}
    if(an.pos==='verb'&&an.vf==='fin'){const f=an.e.f[(pi(an)+1)%6];if(lo(f)!==lo(raw)&&!q.accept.some(z=>norm(z)===norm(a.replace(raw,f))))tries.push([a.replace(raw,f),'verb']);}});
   tries.forEach(([given,key])=>{sweep.n++;let ns;try{ns=plain(diagnose(given,q))}catch(e){sweep.crash.push(`${it.id} ${given}: ${e.message}`);return}
    if(!ns.some(([k])=>new RegExp(key,'i').test(k)))sweep.miss.push(`${it.id} “${given}” → ${a}: ${ns.map(n=>'['+n[0]+'] '+n[1]).join(' ')||'(nothing)'}`)})}});
  return {out,sweep}},[TERMS,SYN]);
 let bad=0;R.out.forEach(r=>{if(!r.ok)bad++;if(!r.ok||process.env.VERBOSE)console.log((r.ok?'✓ ':'✗ ')+r.label.padEnd(14)+JSON.stringify(r.given).padEnd(30)+' → '+(r.exp||'')+'\n    '+(r.notes.join('\n    ')||'(no explanation)'))});
 console.log(`${R.out.length-bad} of ${R.out.length} wrong answers explained as expected`);
 console.log(`sweep: ${R.sweep.n} automatic slips over every term · ${R.sweep.crash.length} crashes · ${R.sweep.miss.length} not named`);
 [...R.sweep.crash,...R.sweep.miss].slice(0,30).forEach(m=>console.log('  ✗ '+m));
 console.log('errors',errs);await b.close();process.exitCode=bad||R.sweep.crash.length||R.sweep.miss.length||errs.length?1:0})();
