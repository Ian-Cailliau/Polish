/* Fakes for the Node tests: a NOTE page with strokes, the SDK calls src/strokes.js uses, a gist on "GitHub". */
'use strict';

function fakePage({path = '/storage/emulated/0/Note/Polski.note', page = 0, stableUuids = true} = {}) {
  let strokes = [], nextNum = 1, uuidGen = 0, live = 0;
  const calls = [];
  const P = {
    path, page, size: {width: 1404, height: 1872}, calls,
    lasso: null, recognised: [], live: () => live,
    /* what the recogniser "reads" for a group of strokes: the text written with them, or a fixed answer */
    read: null, fail: {},
    write(text, rect = {left: 100, top: 1000, right: 600, bottom: 1100}) {
      const parts = String(text).split('');
      const w = (rect.right - rect.left) / Math.max(1, parts.length);
      parts.forEach((ch, i) => strokes.push({id: 's' + nextNum, num: nextNum++, ch, x0: rect.left + i * w, y0: rect.top, x1: rect.left + (i + 1) * w, y1: rect.bottom}));
    },
    other(rect) { strokes.push({id: 's' + nextNum, num: nextNum++, ch: '', x0: rect.left, y0: rect.top, x1: rect.right, y1: rect.bottom}); },
    strokes: () => strokes,
    remove(ids, renumber = true) { strokes = strokes.filter(s => !ids.includes(s.id)); if (renumber) strokes.forEach((s, i) => { s.num = i + 1; }); nextNum = strokes.length + 1; },
  };
  const el = s => {
    live++;
    return {
      type: 0, uuid: stableUuids ? s.id : 'c' + (++uuidGen), numInPage: s.num, _s: s,
      stroke: {points: {size: async () => 2, getRange: async () => [{x: s.x0, y: s.y0}, {x: s.x1, y: s.y1}]}},
      recycle: async () => { live--; },
    };
  };
  const ok = value => ({ok: true, value});
  P.sdk = {
    currentPath: async () => ok(P.path),
    currentPage: async () => ok(P.page),
    elements: async (pg, p) => { calls.push('elements'); return pg === P.page && p === P.path ? ok(strokes.map(el)) : ok([]); },
    pageSize: async () => ok(P.size),
    recognize: async (els, size) => {
      calls.push('recognize:' + els.length);
      if (!size || size.width !== P.size.width) return {ok: false, code: 106};
      const key = els.length;
      if (P.fail[key]) return {ok: false, code: P.fail[key]};
      const text = P.read != null ? P.read : els.map(e => e._s.ch).join('');
      P.recognised.push(text);
      return ok(text);
    },
    lassoElements: async () => (P.lasso ? ok(P.lasso.map(el)) : {ok: false, code: 900}),
    lassoRect: async rect => {
      calls.push('lassoRect');
      P.lasso = strokes.filter(s => s.x0 >= rect.left && s.x1 <= rect.right && s.y0 >= rect.top && s.y1 <= rect.bottom);
      return ok(true);
    },
    lassoDelete: async () => { calls.push('lassoDelete'); P.remove(P.lasso.map(s => s.id)); P.lasso = null; return ok(true); },
    lassoClear: async () => { calls.push('lassoClear'); P.lasso = null; return ok(true); },
    recycle: async e => { if (e && e.recycle) await e.recycle(); return ok(null); },
  };
  return P;
}

/* a GitHub gist API: GET /gists, GET/PATCH /gists/:id, raw_url for truncated files */
function fakeGist({files = {}, id = 'g123', truncate = []} = {}) {
  const G = {id, files: {...files}, patches: [], requests: []};
  G.http = async (method, url, {headers, body} = {}) => {
    G.requests.push(method + ' ' + url);
    if (url.startsWith('https://raw/')) { const name = url.slice('https://raw/'.length); return {status: 200, text: G.files[name]}; }
    if (!headers || headers.Authorization !== 'Bearer tok') return {status: 401, text: '{}'};
    const gistJson = () => {
      const f = {};
      Object.keys(G.files).forEach(n => { f[n] = truncate.includes(n) ? {truncated: true, raw_url: 'https://raw/' + n, content: G.files[n].slice(0, 10)} : {content: G.files[n]}; });
      return JSON.stringify({id: G.id, description: 'polski-test-1 progress', files: f});
    };
    if (method === 'GET' && url.endsWith('/gists?per_page=100')) return {status: 200, text: JSON.stringify([{id: 'other', description: 'x'}, {id: G.id, description: 'polski-test-1 progress'}])};
    if (method === 'GET' && url.endsWith('/gists/' + G.id)) return {status: 200, text: gistJson()};
    if (method === 'PATCH' && url.endsWith('/gists/' + G.id)) {
      const b = JSON.parse(body); G.patches.push(Object.keys(b.files));
      Object.keys(b.files).forEach(n => { G.files[n] = b.files[n].content; });
      return {status: 200, text: gistJson()};
    }
    return {status: 404, text: '{}'};
  };
  return G;
}

/* a clock that moves 7 ms per call, so durations are not all zero */
function clock(start = Date.UTC(2026, 11, 3, 9, 0)) { let t = start; return () => (t += 7); }

/* an answer the core accepts for the question the panel shows (q from session.view: id + seed): the first accepted
   answer of that very variant (the real core draws one of several per term), else the first valid one (open questions),
   else the shown answer */
function rightAnswer(core, q) {
  const it = core.item(q.id, q.seed != null ? {seed: q.seed} : undefined) || {};
  return (Array.isArray(it.accept) && it.accept[0]) || (Array.isArray(it.valid) && it.valid[0]) || q.answer;
}
/* the answer-log codec of whichever core is loaded (PolskiCore.engine.log, or the stub's .log) */
const codecOf = core => core.log || core.engine.log;

/* The writing pad: a hub (src/pad/hub.js) with a fake PolskiInkPad view attached. write(text) is one stroke that
   "says" text (the fake recogniser reads it back); pause() is the pen resting for pauseMs (the view's onInk). */
function fakePad() {
  const {createPadHub} = require('../src/pad/hub');
  const hub = createPadHub();
  const P = {hub, cleared: 0, flushed: 0, strokes: []};
  hub.attach({clear() { P.cleared++; P.strokes = []; }, flush() { P.flushed++; P.pause('flush'); }});
  P.write = text => {
    hub.emitPenDown();
    P.strokes.push({points: [{x: 10, y: 20, p: 0.5, t: 0}, {x: 40, y: 22, p: 0.6, t: 16}], _text: String(text)});
  };
  P.pause = (reason = 'pause') => { if (P.strokes.length) hub.emitInk({strokes: P.strokes.slice(), width: 646, height: 456, reason}); };
  P.text = () => P.strokes.map(s => s._text).join('');
  P.ready = (firmware = true) => hub.emitReady({nativeEvent: {firmware}});
  return P;
}

/* part B's recogniser: reads back what the fake pad's strokes say, or `read`; `fail` throws a RecognizeError;
   `hold()` keeps the next reads waiting until release() (a slow engine) */
function fakeRecognizer({engine = 'sdk'} = {}) {
  let gate = null, open = null;
  const R = {calls: [], read: null, fail: null};
  R.available = async () => ({sdk: true, mlkit: false, order: ['sdk', 'mlkit']});
  R.recognize = async (strokes, size) => {
    R.calls.push({n: strokes.length, size});
    if (gate) await gate;
    if (R.fail) { const e = new Error(R.fail.message || 'cannot read'); e.name = 'RecognizeError'; e.code = R.fail.code; throw e; }
    const text = R.read != null ? R.read : strokes.map(s => s._text || '').join('');
    return {text, candidates: [text], engine, ms: 42};
  };
  R.hold = () => { gate = new Promise(r => { open = r; }); };
  R.release = () => { const o = open; gate = null; open = null; if (o) o(); };
  return R;
}

/* let the pending promise chains (recognise, check, save) finish */
async function settle(n = 20) { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); }

module.exports = {fakePage, fakeGist, clock, rightAnswer, codecOf, fakePad, fakeRecognizer, settle};
