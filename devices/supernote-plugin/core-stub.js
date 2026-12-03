/* PolskiCore STUB for the Supernote plugin.
 *
 * The real core is dist/core.js, emitted by src/build.py from the CORE regions of src/app.html (DEVICES.md, "Core API").
 * Until it exists, scripts/prepare-core.js copies this file to src/core/core.js so the plugin builds and runs.
 * Same API: items(scope), item(id), check(id, answer) -> {ok, near, verdict, why}, plan(S, now) -> [ids],
 * record(S, id, result) -> S, mergeS(a, b), version. Extra: `stub: true`, and `log` (the answer-log codec, a copy of
 * ENGINE.log from app.html) so the plugin's answers.json sync can be tried.
 *
 * The items are real lesson 3-4 terms copied by hand from src/tests/terms-fixture.json (their write question): same ids,
 * prompts and accepted answers. The checking here is deliberately simple (exact, ogonki, within two letters); the real core
 * brings analyse / diagnose / youSaid.
 *
 * The plugin never pushes progress to the gist with this stub loaded (see src/sync.js): its mergeS is a copy of the app's
 * from e890ca7 and would not know newer synced keys.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PolskiCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ITEMS = [
    {id: 'v:mówić:0', les: 3, stage: 18, eyebrow: 'mówić · to speak · -ę / -isz family', prompt: 'I speak', sub: null, answer: 'mówię', accept: ['ja mówię', 'mówię'], note: 'Model verb of the -ę / -isz family: mówię, mówisz, mówi, mówimy, mówicie, mówią.'},
    {id: 'v:mówić:1', les: 3, stage: 18, eyebrow: 'mówić · to speak · -ę / -isz family', prompt: 'you speak', sub: 'one person, informal · ty', answer: 'mówisz', accept: ['mówisz', 'ty mówisz'], note: 'Model verb of the -ę / -isz family: mówię, mówisz, mówi, mówimy, mówicie, mówią.'},
    {id: 'v:pracować:3', les: 3, stage: 21, eyebrow: 'pracować · to work · -ować: -uję, -ujesz', prompt: 'we work', sub: null, answer: 'pracujemy', accept: ['my pracujemy', 'pracujemy'], note: '-ować verb: drop -ować, add -uję, -ujesz, -uje, -ujemy, -ujecie, -ują (like dziękować → dziękuję).'},
    {id: 'v:uczyć się:2', les: 3, stage: 18, eyebrow: 'uczyć się · to learn · -ę / -isz family', prompt: 'he learns', sub: null, answer: 'uczy się', accept: ['on się uczy', 'on uczy się', 'uczy się'], note: '-ę / -isz family, but after cz the i is written y: uczę się, uczysz się, uczy się, uczymy się, uczycie się, uczą się.'},
    {id: 'ins:m', les: 3, stage: 16, eyebrow: 'Kim jesteś? · translate', prompt: 'I am a student.', sub: 'you are a man · noun: student', answer: 'Jestem studentem.', accept: ['ja jestem studentem', 'jestem studentem'], note: 'student → studentem (-em)'},
    {id: 'ins:f', les: 3, stage: 16, eyebrow: 'Kim jesteś? · translate', prompt: 'I am a Pole.', sub: 'you are a woman · noun: Polka', answer: 'Jestem Polką.', accept: ['ja jestem polką', 'jestem polką'], note: 'Polka → Polką (-a → -ą)'},
    {id: 'jez3:mow', les: 3, stage: 20, eyebrow: 'Języki · translate', prompt: 'We speak Polish.', sub: null, answer: 'Mówimy po polsku.', accept: ['my mówimy po polsku', 'mówimy po polsku'], note: 'mówić po polsku: po + the -sku form'},
    {id: 'vs3:0', les: 3, stage: 23, eyebrow: 'mówić · translate the sentence', prompt: 'Do you speak Polish?', sub: 'to one friend · ty', answer: 'Czy mówisz po polsku?', accept: ['czy mówisz po polsku', 'czy ty mówisz po polsku', 'mówisz po polsku', 'ty mówisz po polsku'], note: 'mówić po polsku = to speak Polish.'},
    {id: 'fr3:0', les: 3, stage: 17, eyebrow: 'Say it in Polish', prompt: 'Who are you? (your nationality or job, to a friend)', sub: null, answer: 'Kim jesteś?', accept: ['kim jesteś'], note: null},
    {id: 'v:kochać:1', les: 4, stage: 28, eyebrow: 'kochać · to love · -am / -asz family', prompt: 'you love', sub: 'one person, informal · ty', answer: 'kochasz', accept: ['kochasz', 'ty kochasz'], note: '-am / -asz family, exactly like mieszkać: -am, -asz, -a, -amy, -acie, -ają.'},
    {id: 'v:czekać:5', les: 4, stage: 28, eyebrow: 'czekać · to wait (for) · -am / -asz family', prompt: 'they wait', sub: 'men, or a mixed group · oni', answer: 'czekają', accept: ['czekają', 'oni czekają'], note: 'czekać na + accusative: Czekam na ciebie, na niego.'},
    {id: 'acc:f', les: 4, stage: 29, eyebrow: 'Kogo? Co? · translate', prompt: 'I have a sister.', sub: 'noun: siostra', answer: 'Mam siostrę.', accept: ['ja mam siostrę', 'mam siostrę'], note: 'siostra → siostrę (-a → -ę)'},
    {id: 'wiek:lata', les: 4, stage: 25, eyebrow: 'Ile masz lat? · translate', prompt: 'I am 43.', sub: 'the number as a word or in digits', answer: 'Mam czterdzieści trzy lata.', accept: ['ja mam 43 lata', 'ja mam czterdzieści trzy lata', 'mam 43 lata', 'mam czterdzieści trzy lata'], note: '43 lata: numbers that end in 2, 3, 4 (not 12–14) take lata'},
    {id: 'pos:moj', les: 4, stage: 27, eyebrow: 'Mój, twój, nasz · translate', prompt: 'This is my brother.', sub: 'mój + brat', answer: 'To jest mój brat.', accept: ['to jest mój brat', 'to mój brat'], note: 'mój → mój: it agrees with brat'},
    {id: 's4:0', les: 4, stage: 32, eyebrow: 'być · translate the sentence', prompt: 'My father is a doctor and my mother is a teacher.', sub: null, answer: 'Mój ojciec jest lekarzem, a moja matka jest nauczycielką.', accept: ['mój ojciec jest lekarzem a matka jest nauczycielką', 'mój ojciec jest lekarzem a moja matka jest nauczycielką', 'mój ojciec jest lekarzem a moja matka nauczycielką', 'mój ojciec jest lekarzem i moja matka jest nauczycielką', 'mój tata jest lekarzem a moja mama jest nauczycielką'], note: null},
  ];
  ITEMS.forEach(it => { it.mode = it.id.startsWith('v:') ? 'Koniugacja' : 'Tłumaczenie'; });
  const BY_ID = new Map(ITEMS.map(it => [it.id, it]));

  /* the app's norm(), plus ogonki folded for the "accent" verdict */
  const norm = s => String(s || '').toLowerCase().replace(/[.,!?;:…]/g, '').replace(/\s+/g, ' ').trim();
  const FOLD = {ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z'};
  const fold = s => s.replace(/[ąćęłńóśźż]/g, c => FOLD[c]);
  function lev(a, b) {
    const m = a.length, n = b.length; let prev = Array.from({length: n + 1}, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }

  function items(scope) {
    if (!scope) return ITEMS.slice();
    if (scope.kind === 'lessons') return ITEMS.filter(it => it.les >= (scope.from || 0) && it.les <= (scope.to || 99));
    return ITEMS.slice();
  }
  const item = id => BY_ID.get(id) || null;

  function check(id, answer) {
    const it = item(id);
    if (!it) return {ok: false, near: false, verdict: 'wrong', why: 'Unknown question.'};
    const a = norm(answer), acc = it.accept.map(norm);
    if (acc.includes(a)) return {ok: true, near: false, verdict: 'right', why: ''};
    if (acc.map(fold).includes(fold(a))) return {ok: false, near: true, verdict: 'accent', why: `Check the ogonki: ${it.answer}`};
    const d = Math.min(...acc.map(x => lev(a, x)));
    const near = a.length > 0 && d <= 2;
    return {ok: false, near, verdict: 'wrong', why: (near ? `Close: ${d === 1 ? 'one letter' : 'two letters'} off. ` : '') + (it.note || `The answer is ${it.answer}`)};
  }

  /* next round: last answer wrong first, then new terms in book order, then the least practised */
  function plan(S, now) {
    S = S || {};
    const wrong = [], fresh = [], rest = [];
    ITEMS.forEach(it => { const t = S[it.id]; if (!t) fresh.push(it.id); else if (t.lr === 'w') wrong.push(it.id); else rest.push(it.id); });
    rest.sort((a, b) => (S[a].n || 0) - (S[b].n || 0));
    return [...wrong, ...fresh, ...rest].slice(0, 10);
  }

  /* app.html record(id, res, given) without the DOM: right up a level, wrong down only after 3 in a row, accent no change.
     result: a string ('right' | 'wrong' | 'accent' | 'hint') or an object with .res */
  const GAP = [0, 1, 2, 4, 7, 12, 20];
  const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  function record(S, id, result) {
    const res = typeof result === 'string' ? result : result && result.res;
    const out = {...(S || {})}, round = out._r || 0;
    const s = {...(out[id] || {b: 0, n: 0, w: 0, f: dayKey()})}; s.n++;
    if (res === 'right') { s.b = Math.min(s.b + 1, 6); s.ws = 0; s.dr = 0; s.due = round + 1 + GAP[s.b]; s.lr = 'r'; }
    else if (res === 'wrong') { s.w++; s.ws = (s.ws || 0) + 1; if (s.ws >= 3) { s.b = Math.max(0, s.b - 1); s.ws = 0; s.dr = 1; } s.due = round; s.lr = 'w'; }
    else { s.due = round + 1; s.lr = 'w'; }
    out[id] = s;
    const t = dayKey(); out._d = {d: t, n: (out._d && out._d.d === t ? out._d.n : 0) + 1};
    return out;
  }

  /* app.html mergeS (e890ca7), unchanged apart from the DOM-free dayKey */
  function mergeS(a, b) {
    a = a || {}; b = b || {};
    const za = a._z || 0, zb = b._z || 0; if (za !== zb) return JSON.parse(JSON.stringify(za > zb ? a : b)); const out = {}; if (za) out._z = za;
    new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => { if (k[0] === '_') return; const x = a[k], y = b[k];
      out[k] = !x ? {...y} : !y ? {...x} : (y.n > x.n || (y.n === x.n && y.b > x.b)) ? {...y} : {...x}; });
    const t = dayKey(), da = a._d && a._d.d === t ? a._d.n : 0, db_ = b._d && b._d.d === t ? b._d.n : 0;
    if (da || db_) out._d = {d: t, n: Math.max(da, db_)};
    const r = Math.max(a._r || 0, b._r || 0); if (r) out._r = r;
    const ta = a._t && a._t.d === t ? a._t : null, tb = b._t && b._t.d === t ? b._t : null;
    if (tb || ta) out._t = {...(tb || ta), r: Math.max(ta ? ta.r : 0, tb ? tb.r : 0)}; const pc = a._p || b._p; if (pc) out._p = pc; const mx = a._mix || b._mix; if (mx) out._mix = mx;
    { const pa = (a._pauseAt || 0) >= (b._pauseAt || 0) ? a : b, pb = pa === a ? b : a, src = pa._pause ? pa : pb; if (src._pause) { out._pause = {...src._pause}; out._pauseAt = src._pauseAt || 0; } }
    if (a._rm || b._rm) { const rm = {...(b._rm || {})}; Object.entries(a._rm || {}).forEach(([k, v]) => rm[k] = Math.max(rm[k] || 0, v)); out._rm = rm; }
    ['_hide', '_show'].forEach(k => { if (a[k] || b[k]) out[k] = {...(b[k] || {}), ...(a[k] || {})}; }); const ac = a._acc || b._acc; if (ac) out._acc = ac;
    if (a._bk || b._bk) out._bk = {...(a._bk || {}), ...(b._bk || {})}; const sd = a._seed || b._seed; if (sd) out._seed = sd;
    { const ga = a._goal, gb = b._goal, g = !ga ? gb : !gb ? ga : (gb.set || 0) > (ga.set || 0) ? gb : ga; if (g) out._goal = {...g}; }
    return out;
  }

  /* ENGINE.log from app.html (e890ca7): the answer log and its wire form (answers.json) */
  const log = (() => {
    const LOG_VERSION = 1, MAX_EVENTS = 15000;
    const FIELDS = ['id', 't', 'term', 'ev', 'kind', 'res', 'sid', 'att', 'mode', 'ref', 'x'];
    const CODES = {ev: {answer: 'a', seen: 's', known: 'k', easy: 'e', seed: 'd', amend: 'm'}, kind: {type: 't', table: 'b', mc: 'm', reveal: 'r'},
      res: {right: 'r', wrong: 'w', accent: 'a', hint: 'h'}, mode: {learn: 'n', nut: 'o', test: 't', fix: 'f', drill: 'd', again: 'g', deck: 'k'}};
    const DECODE = {}; Object.keys(CODES).forEach(f => { DECODE[f] = {}; Object.keys(CODES[f]).forEach(k => { DECODE[f][CODES[f][k]] = k; }); });
    const emptyLog = () => ({v: LOG_VERSION, resetAt: 0, events: []});
    const validEvent = e => !!e && typeof e.id === 'string' && e.id.length > 0 && typeof e.t === 'number' && isFinite(e.t) && typeof e.term === 'string' && e.term.length > 0 && typeof e.ev === 'string';
    const byTime = (a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    function better(a, b) { const na = a.x && a.x.n || 0, nb = b.x && b.x.n || 0; if (na !== nb) return na > nb ? a : b; if (a.t !== b.t) return a.t < b.t ? a : b;
      return JSON.stringify(a) >= JSON.stringify(b) ? a : b; }
    function trim(lg, max) { max = max || MAX_EVENTS; if (lg.events.length <= max) return lg;
      const seeds = lg.events.filter(e => e.ev === 'seed'), rest = lg.events.filter(e => e.ev !== 'seed');
      return {...lg, events: [...seeds, ...rest.slice(Math.max(0, rest.length - Math.max(0, max - seeds.length)))].sort(byTime)}; }
    function merge(a, b) { a = a || emptyLog(); b = b || emptyLog(); const resetAt = Math.max(a.resetAt || 0, b.resetAt || 0), m = new Map();
      for (const e of [...a.events, ...b.events]) { if (!validEvent(e) || e.t < resetAt) continue; const o = m.get(e.id); m.set(e.id, o ? better(o, e) : e); }
      return trim({v: LOG_VERSION, resetAt, events: [...m.values()].sort(byTime)}); }
    function encode(lg) { const terms = [], ix = new Map();
      const e = lg.events.map(ev => { const row = FIELDS.map(f => { const v = ev[f]; if (v === undefined || v === null) return null;
        if (f === 'term') { if (!ix.has(v)) { ix.set(v, terms.length); terms.push(v); } return ix.get(v); }
        return CODES[f] && CODES[f][v] !== undefined ? CODES[f][v] : v; });
        while (row.length && row[row.length - 1] === null) row.pop(); return row; });
      return {v: LOG_VERSION, resetAt: lg.resetAt || 0, terms, e}; }
    function decode(o) { if (!o || typeof o !== 'object' || !Array.isArray(o.e) || !Array.isArray(o.terms)) return null; if ((o.v | 0) > LOG_VERSION) return null;
      const events = []; for (const row of o.e) { if (!Array.isArray(row)) continue; const ev = {};
        FIELDS.forEach((f, i) => { let v = row[i]; if (v === undefined || v === null) return; if (f === 'term') v = o.terms[v]; else if (DECODE[f] && typeof v === 'string' && DECODE[f][v] !== undefined) v = DECODE[f][v]; if (v !== undefined) ev[f] = v; });
        if (validEvent(ev)) events.push(ev); }
      return merge({v: LOG_VERSION, resetAt: +o.resetAt || 0, events}, null); }
    return {empty: emptyLog, valid: validEvent, merge, encode, decode, trim, MAX_EVENTS, VERSION: LOG_VERSION};
  })();

  return {version: 'stub-0.1 (lessons 3-4 sample, e890ca7)', stub: true, items, item, check, plan, record, mergeS, log};
});
