/* The quiz, without React or the SDK: which question is up, checking what was read, recording, merging progress.
 * Plain CommonJS so `node --test` runs it as it is.
 *
 * State (stored by src/storage.js as one JSON file in the plugin's own folder):
 *   S        progress in the web app's format (term id -> state, plus _ keys). Only ever changed through PolskiCore.record,
 *            PolskiCore.endRound and PolskiCore.mergeS, so no term id is renamed, dropped or reordered here, and ids this
 *            plugin does not know (other lessons, newer app versions) pass through untouched.
 *   log      the answer log in the app's wire form (answers.json), through the core's log codec (PolskiCore.engine.log);
 *            else null
 *   extra    this plugin's answer events when the core has no log codec (synced as supernote-answers.json, never mixed in)
 *   queue/qi the round (ids from PolskiCore.plan) and the position in it; seeds: the question variant per position;
 *            marks: per position r / a / w; ended: PolskiCore.endRound has run for this round
 *   cur      the question shown · pending: read and checked, not recorded yet (recorded by Dalej or Źle odczytane)
 *   snap     what was on the page when writing started (src/strokes.js) · lastAnswer: where the last answer is, to erase it
 *   misreads every Źle odczytane: what was read and what was expected
 *   settings, sync, diag
 */
'use strict';

const STATE_VERSION = 1;
const MAX_EXTRA = 15000, MAX_DIAG = 60, MAX_MISREADS = 500;
const RESULTS = ['right', 'wrong', 'accent', 'hint'];

function emptyState(dev) {
  return {
    v: STATE_VERSION, dev: dev || 'sn000', S: {}, log: null, extra: [],
    queue: [], seeds: [], qi: 0, marks: [], ended: false, sid: '', cur: null, pending: null, snap: null, lastAnswer: null,
    misreads: [], settings: {erase: true}, sync: {token: '', gist: '', lastAt: 0, msg: ''}, diag: [],
  };
}

/* the mode line, as the app's question head (modeOf() in app.html, which is UI and not in the core) */
const MODE_LABEL = {
  rozmowa: 'ROZMOWA', tlum: 'TŁUMACZENIE · NA POLSKI', przeksz: 'PRZEKSZTAŁCENIE', konj: 'KONIUGACJA',
  dekl: 'DEKLINACJA', znacz: 'ZNACZENIE', sluch: 'SŁUCHAJ',
};
const STUB_MODE = {'tłumaczenie': 'tlum', 'koniugacja': 'konj', 'deklinacja': 'dekl', 'rozmowa': 'rozmowa', 'przekształcenie': 'przeksz', 'znaczenie': 'znacz'};
function modeOf(q) {
  const id = String(q.id), eb = String(q.eyebrow || '');
  if (q.mode) { const m = STUB_MODE[String(q.mode).toLowerCase()]; return m ? {m} : {label: String(q.mode).toUpperCase()}; }
  if (q.input === 'choose' || q.choose) return {m: 'sluch'};
  if (q.input === 'reveal' || q.reveal || /^What does it mean|which number\?/.test(eb)) return {m: 'znacz'};
  if (/^ab:/.test(id)) return {m: 'znacz', d: 'skrót'};
  if (/^qa:[a-z]+:ans$|^qa:slychac$|^ile:/.test(id)) return {m: 'rozmowa', d: /:ans$/.test(id) ? 'pełnym zdaniem' : null};
  if (/^qa:[a-z]+:a3$/.test(id)) return {m: 'rozmowa', d: 'o kimś'};
  if (/^qa:[a-z]+:form$/.test(id)) return {m: 'przeksz', d: /\bpani\b/i.test(String(q.answer)) ? 'na pani' : 'na pan'};
  if (/^(qa:[a-z]+:inf$|tmp:inf:)/.test(id)) return {m: 'przeksz', d: 'na ty'};
  if (/^v:/.test(id)) return {m: 'konj'};
  if (/^vs:/.test(id)) return {m: 'tlum', d: 'całe zdanie'};
  if (/^kr:/.test(id)) return {m: 'dekl', d: 'z + dopełniacz'};
  if (/^oni:/.test(id)) return {m: 'dekl', d: 'oni czy one?'};
  if (/^zg:/.test(id)) return {m: 'dekl', d: 'zgoda'};
  if (/^fem:/.test(id)) return {m: 'przeksz', d: 'dla kobiety'};
  if (/^tj:nie$|^ile2:/.test(id)) return {m: 'rozmowa'};
  return {m: 'tlum'};
}

/* Only questions answered by writing Polish are asked here: the core's `input` is 'write' (the stub has no `input`).
   Choosing (Dźwięki, which also needs audio), tables, and reveal cards ("What does it mean?": Polish → English, not
   wanted) are left to the app. */
function askable(item) {
  if (!item || !item.prompt) return false;
  if (item.input != null && item.input !== 'write') return false;
  return modeOf(item).m !== 'znacz' || /^ab:/.test(String(item.id));
}

/* what the panel shows of a question: the core's item() (or the stub's item) */
function view(item) {
  if (!item) return null;
  const q = item.q || (Array.isArray(item.qs) ? {...item, ...(item.qs.find(x => x.st === 'write') || item.qs[0])} : item);
  const M = modeOf({...q, id: item.id});
  const accept = q.accept;
  return {
    id: item.id, seed: item.seed != null ? item.seed : null, input: q.input || 'write',
    mode: M.label || (MODE_LABEL[M.m] + (M.d ? ' · ' + M.d.toUpperCase() : '')),
    eyebrow: q.eyebrow || '', prompt: q.prompt || q.en || String(item.id), sub: q.sub || '',
    answer: q.answer || (Array.isArray(accept) && accept[0]) || '',
  };
}

/* what the recogniser returned, as one line. Letters are never changed (no case folding, no spelling help): the core
   must see exactly what was written, mistakes included. */
function cleanRead(text) {
  return String(text == null ? '' : text).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/* the answer-log codec: PolskiCore.engine.log (the app's ENGINE.log), or the stub's PolskiCore.log */
function logCodec(core) {
  const c = core && (core.log || (core.engine && core.engine.log));
  return c && ['encode', 'decode', 'merge', 'empty'].every(k => typeof c[k] === 'function') ? c : null;
}

/* what is kept of check(): plain data, small enough to store with the state */
function keepCheck(c) {
  c = c || {};
  return {
    ok: !!c.ok, near: !!c.near, verdict: String(c.verdict || (c.ok ? 'right' : 'wrong')), why: c.why || '',
    said: c.said || null, notes: Array.isArray(c.notes) ? c.notes.slice(0, 8) : [], msg: c.msg || null,
    answer: c.answer || null, answers: Array.isArray(c.answers) ? c.answers.slice(0, 10) : null,
  };
}

const newSeed = () => (Math.random() * 4294967296) >>> 0;
/* a seed from a text (states saved before seeds): FNV-1a */
function seedOf(text) { let h = 0x811c9dc5; for (const ch of String(text)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }

function createSession({core, now = Date.now, state}) {
  const codec = logCodec(core);
  let st = state && state.v === STATE_VERSION ? state : emptyState(state && state.dev);
  if (!st.settings) st.settings = {erase: true};
  if (!st.sync) st.sync = {token: '', gist: '', lastAt: 0, msg: ''};
  ['extra', 'misreads', 'diag', 'marks', 'queue', 'seeds'].forEach(k => { if (!Array.isArray(st[k])) st[k] = []; });

  /* the log stays decoded in memory; encoded only when saved. A log from a newer app version (decode -> null) is frozen:
     it is kept as it is and never written over; answers then go to `extra`. */
  let logMem = null, logFrozen = false;
  if (codec) {
    if (st.log) { logMem = codec.decode(st.log); if (!logMem) { logFrozen = (st.log.v | 0) > (codec.VERSION || 1); if (!logFrozen) logMem = codec.empty(); } }
    else logMem = codec.empty();
  }
  let ctr = 0, lastMs = 0;
  const newId = () => { const ms = now(); ctr = ms === lastMs ? ctr + 1 : 0; lastMs = ms; return st.dev + Math.max(0, ms - 1.7e12).toString(36) + ctr.toString(36); };

  function diag(line) { st.diag.push({t: now(), ...line}); if (st.diag.length > MAX_DIAG) st.diag.splice(0, st.diag.length - MAX_DIAG); }

  /* The core draws one of several variants of a term (another noun, another person): the same id and seed always give the
     same question, so each place in the round has its seed, and item() and check() get it. One item() per question. */
  const seedAt = i => st.seeds[i] != null ? st.seeds[i] >>> 0 : seedOf(st.sid + ':' + i);
  const qCache = new Map();
  function question(id, seed) {
    const key = id + '|' + seed;
    if (qCache.has(key)) return qCache.get(key);
    let it = null;
    try { it = core.item(id, {seed, S: st.S}); } catch (e) { diag({kind: 'error', where: 'item', id, msg: String(e && e.message || e)}); }
    const v = it && askable(it) ? view(it) : null;
    if (qCache.size > 200) qCache.clear();
    qCache.set(key, v);
    return v;
  }
  const shown = c => c ? question(c.id, c.seed != null ? c.seed : seedAt(st.qi)) : null;

  function newRound() {
    const t0 = now();
    let ids = [];
    try { ids = core.plan(st.S, now()) || []; } catch (e) { diag({kind: 'error', where: 'plan', msg: String(e && e.message || e)}); }
    qCache.clear();
    const seeds = [];
    ids = ids.filter((id, i) => { if (ids.indexOf(id) !== i) return false; const sd = newSeed(); if (!question(id, sd)) return false; seeds.push(sd); return true; });
    st.queue = ids; st.seeds = seeds; st.qi = 0; st.marks = []; st.ended = false; st.sid = 'sn' + Math.max(0, now() - 1.7e12).toString(36);
    st.cur = ids.length ? {id: ids[0], seed: seeds[0], shownAt: now()} : null;
    st.pending = null;
    diag({kind: 'plan', ms: now() - t0, n: ids.length});
    return st.cur;
  }

  /* the question to show (starting a round when there is none) */
  function current() {
    if (!st.cur && !st.pending) {
      /* a round stored by an older version can hold questions that are not asked here (not written): skipped, not counted */
      while (st.qi < st.queue.length && !question(st.queue[st.qi], seedAt(st.qi))) st.qi++;
      if (st.qi >= st.queue.length) { endRound(); return null; }
      st.cur = {id: st.queue[st.qi], seed: seedAt(st.qi), shownAt: now()};
    }
    if (st.cur && st.cur.seed == null) st.cur.seed = seedAt(st.qi);          // a state saved before seeds
    return st.cur;
  }

  function screen() {
    if (st.pending) return {name: 'result', ...roundView(), ...resultView()};
    const c = current();
    if (!c) return st.queue.length ? {name: 'roundEnd', ...roundView()} : {name: 'empty'};
    return {name: 'question', q: shown(c), ...roundView()};
  }

  function roundView() {
    const marks = st.queue.map((_, i) => i < st.qi ? (st.marks[i] || 'w') : i === st.qi ? 'cur' : 'todo');
    const right = st.marks.filter(m => m === 'r').length;
    return {n: Math.min(st.qi + 1, st.queue.length), total: st.queue.length, marks, right, done: Math.min(st.qi, st.queue.length)};
  }

  function resultView() {
    const p = st.pending; const q0 = question(p.id, p.seed) || {id: p.id, mode: '', prompt: p.id, sub: '', answer: ''};
    /* the correct answer closest to what was written (check().answer), as the app's result sheet shows it */
    const q = p.check.answer ? {...q0, answer: p.check.answer} : q0;
    const first = st.cur && st.cur.id === p.id && st.cur.first || null;
    return {q, read: p.read, given: p.given, check: p.check, canMisread: !p.check.ok && !!p.check.near && !p.dontKnow && !first, dontKnow: !!p.dontKnow, source: p.source,
      retry: !!first, tries: p.tries || 1, first};
  }

  /* text read from the strokes -> checked (nothing changes: the pad looks at it before showing it) */
  function checkText(text) {
    const c = current(); if (!c) return null;
    const given = cleanRead(text);
    const t0 = now(); let check;
    try { check = core.check(c.id, given, {seed: c.seed, S: st.S}) || {}; } catch (e) { check = {ok: false, near: false, verdict: 'wrong', why: 'The core failed on this answer: ' + String(e && e.message || e)}; }
    return {id: c.id, seed: c.seed, text: String(text == null ? '' : text), given, check: keepCheck(check), checkMs: now() - t0};
  }

  /* text read from the strokes -> checked, shown, not yet recorded. `pre`: what checkText() already returned for it */
  function submit(text, meta, pre) {
    const c = current(); if (!c) return null;
    const k = pre && pre.id === c.id && pre.seed === c.seed ? pre : checkText(text);
    const tries = (c.tries | 0) + 1;
    st.pending = {id: c.id, seed: c.seed, read: k.text, given: k.given, check: k.check, at: now(), source: meta && meta.source || 'page', ...(c.first ? {retry: true, tries} : {})};
    diag({kind: 'check', id: c.id, source: st.pending.source, read: k.given, verdict: k.check.verdict, checkMs: k.checkMs, ...(c.first ? {try: tries} : {}), ...(meta && meta.timing || {})});
    return resultView();
  }

  /* Popraw: the result is put away and the same question (same variant) is written again. As in the app, the FIRST
     answer is what counts (a retry is practice: the answer was already shown), so the first result is kept on the
     question and recorded on Dalej, whatever the retries read. Źle odczytane is for the first result only. */
  function retake() {
    const p = st.pending, c = st.cur; if (!p || !c || p.id !== c.id) return null;
    if (!c.first) c.first = p.dontKnow ? {dontKnow: true, given: '', verdict: 'wrong'} : {given: p.given, verdict: p.check.verdict, ok: p.check.ok, near: p.check.near, answer: p.check.answer || null};
    c.tries = (c.tries | 0) + 1;
    st.pending = null;
    diag({kind: 'retake', id: c.id, tries: c.tries});
    return c;
  }

  /* Nie wiem: shown as wrong with the answer, recorded on Dalej */
  function dontKnow(meta) {
    const c = current(); if (!c) return null;
    let check; try { check = core.check(c.id, '', {seed: c.seed, S: st.S}) || {}; } catch (e) { check = {}; }
    const answer = (question(c.id, c.seed) || {}).answer || null;      // the question's own answer, not the one closest to ''
    st.pending = {id: c.id, seed: c.seed, read: '', given: '', check: {...keepCheck(check), ok: false, near: false, verdict: 'wrong', said: null, notes: [], answer}, at: now(), source: 'dontknow', dontKnow: true,
      ...(meta && meta.pad ? {pad: true} : {}), ...(c.first ? {retry: true, tries: (c.tries | 0) + 1} : {})};
    return resultView();
  }

  function addEvent(ev) {
    if (codec && logMem && !logFrozen) logMem = codec.merge(logMem, {v: codec.VERSION || 1, resetAt: 0, events: [ev]});
    else { st.extra.push(ev); if (st.extra.length > MAX_EXTRA) st.extra.splice(0, st.extra.length - MAX_EXTRA); }
  }

  /* Dalej ('next') or Źle odczytane ('misread'): record, log, move on.
     PolskiCore.record gets what check() returned (verdict right / accent / wrong); Źle odczytane records 'right' and
     Nie wiem 'wrong', as the app's “Nie wiem”. The answer goes into the app's own answer log (ENGINE.log), so it syncs
     through answers.json like the browser's answers; x.pen marks a pen answer, x.mr a misread, x.dk “Nie wiem”. */
  function resolve(choice) {
    const p = st.pending; if (!p) return null;
    /* after Popraw the first answer counts (retake()) */
    const first = st.cur && st.cur.id === p.id && st.cur.first || null;
    const misread = !first && choice === 'misread' && !p.check.ok && p.check.near && !p.dontKnow;
    const dk = first ? !!first.dontKnow : !!p.dontKnow;
    const verdict = first ? first.verdict : p.check.verdict, okv = first ? !!first.ok : p.check.ok;
    const res = misread ? 'right' : dk ? 'wrong' : RESULTS.includes(verdict) ? verdict : okv ? 'right' : 'wrong';
    const t0 = now();
    const result = misread || dk ? res : first ? res : {...p.check, res, given: p.given};
    /* given credits other terms with the same answer: on a misread, what was meant (the answer), not what was read */
    const given = misread ? (p.check.answer || undefined) : first ? (first.given || undefined) : p.given;
    try {
      const out = core.record(st.S, p.id, result, {now: now(), given});
      if (out && typeof out === 'object') st.S = out;          // a core that changes S in place and returns nothing is fine too
    } catch (e) { diag({kind: 'error', where: 'record', msg: String(e && e.message || e)}); }
    const att = st.queue.slice(0, st.qi).filter(id => id === p.id).length + 1;
    addEvent({id: newId(), t: now(), term: p.id, ev: 'answer', kind: 'type', res, sid: st.sid || undefined, att, mode: 'learn',
      x: {pen: 1, read: (first ? first.given || '' : p.given).slice(0, 120), ...(misread ? {mr: 1} : {}), ...(dk ? {dk: 1} : {}),
        ...(first ? {tries: p.tries || 2} : {}), ...(p.source === 'pad' || p.pad ? {pad: 1} : {})}});
    if (misread) { st.misreads.push({t: now(), id: p.id, read: p.given, answer: p.check.answer || (question(p.id, p.seed) || {}).answer || ''}); if (st.misreads.length > MAX_MISREADS) st.misreads.shift(); }
    st.marks[st.qi] = res === 'right' ? 'r' : res === 'accent' ? 'a' : 'w';
    diag({kind: 'record', id: p.id, res, misread, ...(first ? {tries: p.tries || 2} : {}), ms: now() - t0});
    st.pending = null; st.qi++; st.cur = null;
    if (st.qi >= st.queue.length) endRound();
    return current();
  }

  /* the round is done: the core's round counter moves on (spacing counts rounds) and the first-answer score is kept,
     as at the end of an app round. Once per round. */
  function endRound() {
    if (st.ended || !st.queue.length) return;
    st.ended = true;
    if (typeof core.endRound !== 'function') return;
    const n = st.marks.filter(Boolean).length, ok = st.marks.filter(m => m === 'r').length;
    try { const out = core.endRound(st.S, {ok, n}, {now: now()}); if (out && typeof out === 'object') st.S = out; }
    catch (e) { diag({kind: 'error', where: 'endRound', msg: String(e && e.message || e)}); }
  }

  /* merge another copy (gist, import file). Never replaces: mergeS for S, union of events for the logs. */
  function mergeRemote({S, answers, extra} = {}) {
    const before = JSON.stringify(st.S);
    if (S && typeof S === 'object') st.S = core.mergeS(st.S, S) || st.S;
    let remoteLogNewer = false, logChanged = false;
    if (codec && answers) {
      const r = codec.decode(answers);
      if (!r) remoteLogNewer = (answers.v | 0) > (codec.VERSION || 1);
      else if (logMem && !logFrozen) {
        const m = codec.merge(logMem, r);
        logChanged = m.events.length !== logMem.events.length || m.resetAt !== logMem.resetAt;
        logMem = m;
      }
    }
    let extraAdded = 0;
    if (Array.isArray(extra)) {
      const have = new Set(st.extra.map(e => e.id));
      extra.forEach(e => { if (e && typeof e.id === 'string' && !have.has(e.id)) { st.extra.push(e); have.add(e.id); extraAdded++; } });
      st.extra.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
    }
    return {progressChanged: JSON.stringify(st.S) !== before, logChanged, extraAdded, remoteLogNewer};
  }

  /* the web app's files: progress.json = S, answers.json = the log's wire form */
  function exportData() {
    return {progress: st.S, answers: codec && logMem && !logFrozen ? codec.encode(logMem) : null, extra: st.extra.slice()};
  }

  /* The real core builds two caches on its first check of a wrong sentence (every answer in the course, ~0.3 s in Node
     without JIT). Done once while the panel is closed and the answer is being written, so the first Sprawdź does not pay. */
  let warmed = false;
  function warm() {
    const c = current(); if (warmed || !c || st.pending) return null;
    warmed = true;
    const t0 = now();
    try { core.check(c.id, 'zz zz', {seed: c.seed, S: st.S}); } catch (e) { /* only a warm-up */ }
    diag({kind: 'warm', ms: now() - t0});
    return now() - t0;
  }

  /* the whole state to store */
  function snapshotState() { if (codec && logMem && !logFrozen) st.log = codec.encode(logMem); return st; }

  return {
    state: () => st, screen, current, newRound, checkText, submit, retake, dontKnow, resolve, mergeRemote, exportData, snapshotState, diag, warm,
    hasLogCodec: !!codec, logFrozen: () => logFrozen, logCount: () => (logMem ? logMem.events.length : 0),
  };
}

module.exports = {createSession, emptyState, cleanRead, view, askable, logCodec, STATE_VERSION};
