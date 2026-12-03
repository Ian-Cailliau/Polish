/* The quiz, without React or the SDK: which question is up, checking what was read, recording, merging progress.
 * Plain CommonJS so `node --test` runs it as it is.
 *
 * State (stored by src/storage.js as one JSON file in the plugin's own folder):
 *   S        progress in the web app's format (term id -> state, plus _ keys). Only ever changed through PolskiCore.record
 *            and PolskiCore.mergeS, so no term id is renamed, dropped or reordered here, and ids this plugin does not know
 *            (other lessons, newer app versions) pass through untouched.
 *   log      the answer log in the app's wire form (answers.json), when the core has the log codec; else null
 *   extra    this plugin's answer events when the core has no log codec (synced as supernote-answers.json, never mixed in)
 *   queue/qi the round (ids from PolskiCore.plan) and the position in it; marks: per position r / a / w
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
    queue: [], qi: 0, marks: [], sid: '', cur: null, pending: null, snap: null, lastAnswer: null,
    misreads: [], settings: {erase: true}, sync: {token: '', gist: '', lastAt: 0, msg: ''}, diag: [],
  };
}

const MODE_LABEL = {
  'tłumaczenie': 'TŁUMACZENIE · NA POLSKI', 'koniugacja': 'KONIUGACJA', 'deklinacja': 'DEKLINACJA',
  'rozmowa': 'ROZMOWA', 'przekształcenie': 'PRZEKSZTAŁCENIE', 'znaczenie': 'ZNACZENIE',
};

/* the real core's item shape is not fixed yet: take the fields from the item or from its write question */
function view(item) {
  if (!item) return null;
  const q = item.q || (Array.isArray(item.qs) ? item.qs.find(x => x.st === 'write') || item.qs[0] : null) || {};
  const pick = k => item[k] != null ? item[k] : q[k] != null ? q[k] : null;
  const mode = String(pick('mode') || (String(item.id).startsWith('v:') ? 'Koniugacja' : 'Tłumaczenie'));
  const accept = pick('accept');
  return {
    id: item.id, mode: MODE_LABEL[mode.toLowerCase()] || mode.toUpperCase(),
    eyebrow: pick('eyebrow') || '', prompt: pick('prompt') || pick('en') || String(item.id), sub: pick('sub') || '',
    answer: pick('answer') || (Array.isArray(accept) && accept[0]) || '',
  };
}

/* what the recogniser returned, as one line. Letters are never changed (no case folding, no spelling help): the core
   must see exactly what was written, mistakes included. */
function cleanRead(text) {
  return String(text == null ? '' : text).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function createSession({core, now = Date.now, state}) {
  const codec = core.log && typeof core.log.encode === 'function' && typeof core.log.decode === 'function' && typeof core.log.merge === 'function' ? core.log : null;
  let st = state && state.v === STATE_VERSION ? state : emptyState(state && state.dev);
  if (!st.settings) st.settings = {erase: true};
  if (!st.sync) st.sync = {token: '', gist: '', lastAt: 0, msg: ''};
  ['extra', 'misreads', 'diag', 'marks', 'queue'].forEach(k => { if (!Array.isArray(st[k])) st[k] = []; });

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

  function usable(id) { const v = view(core.item(id)); return v && v.prompt ? v : null; }

  function newRound() {
    const t0 = now();
    let ids = [];
    try { ids = core.plan(st.S, now()) || []; } catch (e) { diag({kind: 'error', where: 'plan', msg: String(e && e.message || e)}); }
    ids = ids.filter((id, i) => ids.indexOf(id) === i && usable(id));
    st.queue = ids; st.qi = 0; st.marks = []; st.sid = 'sn' + Math.max(0, now() - 1.7e12).toString(36);
    st.cur = ids.length ? {id: ids[0], shownAt: now()} : null;
    st.pending = null;
    diag({kind: 'plan', ms: now() - t0, n: ids.length});
    return st.cur;
  }

  /* the question to show (starting a round when there is none) */
  function current() {
    if (!st.cur && !st.pending) { if (st.qi >= st.queue.length) return null; st.cur = {id: st.queue[st.qi], shownAt: now()}; }
    return st.cur;
  }

  function screen() {
    if (st.pending) return {name: 'result', ...resultView()};
    const c = current();
    if (!c) return st.queue.length ? {name: 'roundEnd', ...roundView()} : {name: 'empty'};
    return {name: 'question', q: usable(c.id), ...roundView()};
  }

  function roundView() {
    const marks = st.queue.map((_, i) => i < st.qi ? (st.marks[i] || 'w') : i === st.qi ? 'cur' : 'todo');
    const right = st.marks.filter(m => m === 'r').length;
    return {n: Math.min(st.qi + 1, st.queue.length), total: st.queue.length, marks, right, done: Math.min(st.qi, st.queue.length)};
  }

  function resultView() {
    const p = st.pending; const q = usable(p.id) || {id: p.id, prompt: p.id, answer: ''};
    return {q, read: p.read, given: p.given, check: p.check, canMisread: !p.check.ok && !!p.check.near && !p.dontKnow, dontKnow: !!p.dontKnow, source: p.source};
  }

  /* text read from the strokes -> checked, shown, not yet recorded */
  function submit(text, meta) {
    const c = current(); if (!c) return null;
    const given = cleanRead(text);
    const t0 = now(); let check;
    try { check = core.check(c.id, given) || {}; } catch (e) { check = {ok: false, near: false, verdict: 'wrong', why: 'The core failed on this answer: ' + String(e && e.message || e)}; }
    const checkMs = now() - t0;
    check = {ok: !!check.ok, near: !!check.near, verdict: String(check.verdict || (check.ok ? 'right' : 'wrong')), why: check.why || ''};
    st.pending = {id: c.id, read: String(text == null ? '' : text), given, check, at: now(), source: meta && meta.source || 'page'};
    diag({kind: 'check', id: c.id, source: st.pending.source, read: given, verdict: check.verdict, checkMs, ...(meta && meta.timing || {})});
    return resultView();
  }

  /* Nie wiem: shown as wrong with the answer, recorded on Dalej */
  function dontKnow() {
    const c = current(); if (!c) return null;
    let check; try { check = core.check(c.id, '') || {}; } catch (e) { check = {}; }
    st.pending = {id: c.id, read: '', given: '', check: {ok: false, near: false, verdict: 'wrong', why: check.why || ''}, at: now(), source: 'dontknow', dontKnow: true};
    return resultView();
  }

  function addEvent(ev) {
    if (codec && logMem && !logFrozen) logMem = codec.merge(logMem, {v: codec.VERSION || 1, resetAt: 0, events: [ev]});
    else { st.extra.push(ev); if (st.extra.length > MAX_EXTRA) st.extra.splice(0, st.extra.length - MAX_EXTRA); }
  }

  /* Dalej ('next') or Źle odczytane ('misread'): record, log, move on */
  function resolve(choice) {
    const p = st.pending; if (!p) return null;
    const misread = choice === 'misread' && !p.check.ok && p.check.near && !p.dontKnow;
    const res = misread ? 'right' : RESULTS.includes(p.check.verdict) ? p.check.verdict : p.check.ok ? 'right' : 'wrong';
    const t0 = now();
    const result = {...p.check, res, given: p.given, misread, kind: 'type', mode: 'pen'};
    try {
      const out = core.record(st.S, p.id, result);
      if (out && typeof out === 'object') st.S = out;          // a core that changes S in place and returns nothing is fine too
    } catch (e) { diag({kind: 'error', where: 'record', msg: String(e && e.message || e)}); }
    const att = st.queue.slice(0, st.qi).filter(id => id === p.id).length + 1;
    addEvent({id: newId(), t: now(), term: p.id, ev: 'answer', kind: 'type', res, sid: st.sid || undefined, att, mode: 'learn',
      x: {pen: 1, read: p.given.slice(0, 120), ...(misread ? {mr: 1} : {}), ...(p.dontKnow ? {dk: 1} : {})}});
    if (misread) { st.misreads.push({t: now(), id: p.id, read: p.given, answer: (usable(p.id) || {}).answer || ''}); if (st.misreads.length > MAX_MISREADS) st.misreads.shift(); }
    st.marks[st.qi] = res === 'right' ? 'r' : res === 'accent' ? 'a' : 'w';
    diag({kind: 'record', id: p.id, res, misread, ms: now() - t0});
    st.pending = null; st.qi++; st.cur = null;
    return current();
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

  /* the whole state to store */
  function snapshotState() { if (codec && logMem && !logFrozen) st.log = codec.encode(logMem); return st; }

  return {
    state: () => st, screen, current, newRound, submit, dontKnow, resolve, mergeRemote, exportData, snapshotState, diag,
    hasLogCodec: !!codec, logFrozen: () => logFrozen, logCount: () => (logMem ? logMem.events.length : 0),
  };
}

module.exports = {createSession, emptyState, cleanRead, view, STATE_VERSION};
