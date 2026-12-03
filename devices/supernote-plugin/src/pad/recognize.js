/* Recognition for the writing pad (part B of PAD-CONTRACT.md): strokes written in the plugin's own pad -> text.
 *
 *   const r = createRecognizer(deps);
 *   await r.available()            -> {sdk, mlkit, order, why: {sdk, mlkit}, mlkitStatus}
 *   await r.recognize(strokes, {width, height}[, {preContext}])
 *                                  -> {text, candidates, engine: 'sdk'|'mlkit', ms, tried}
 *                                     or throws RecognizeError {code, message, tried}
 *   await r.recognizeWith('sdk'|'mlkit', strokes, size)   one engine, no fallback (the Diagnostyka probe)
 *   r.setOrder(['mlkit', 'sdk']), r.order(), r.reset() (forget that an engine was switched off),
 *   r.setRecognPoints(true) (sdk: fill the elements' recognition points too; a device experiment, off by default)
 *
 * `strokes` are the pad's: [{points: [{x, y, p, t}]}], x/y in the view's own density-independent points (origin top
 * left), p = pressure 0-1, t = ms since that stroke's pen down. Nothing here touches React Native or the SDK: all of
 * it comes in through `deps` (src/pad/recognize-device.js on the Nomad, fakes in tests/recognize.test.js):
 *
 *   sdk    the Nomad's own recogniser, fed with stroke elements the plugin builds itself (or null):
 *            createStroke()                  -> {ok, value: element} | {ok: false, code, message}  (createElement(0))
 *            writePoints(el, {points, pressures, recogn})  -> {ok} | {ok: false, code, message}
 *                                            points in page pixels [{x, y}] (integers), pressures [n], recogn optional
 *            recognize(elements, pageSize)   -> {ok, value: text} | {ok: false, code, message}   (recognizeElements)
 *            recycle(el)                     frees the element in the SDK's native cache (every one, always)
 *            pageSize()                      -> {width, height}: a real page size of this device (the recogniser
 *                                            refuses sizes it doesn't know: "getRealMaxX, unknown pageSize")
 *   mlkit  Google ML Kit Digital Ink, model pl, through the native module PolskiInkRecognizer (or null):
 *            status()                        -> {available, model: 'ready'|'absent'|'downloading'|'unavailable'|..., why?}
 *            recognize(inkStrokes, area, preContext) -> {candidates: [{text, score}]}; rejects {code, message}
 *              inkStrokes = [{x: [], y: [], t: []}] in view points, t increasing across the whole answer (ms)
 *   pxPerDp     view points -> physical pixels (PixelRatio.get()): ink keeps the size it has on the glass, which on
 *               the Nomad is also its size on a note page (the page is shown 1:1)
 *   order       ['sdk', 'mlkit'] (the default) or a function returning it (a setting)
 *   timeoutMs   per engine call ({sdk, mlkit}), default 6000 / 6000
 *   now         clock (Date.now)
 *   log         event => void: one {kind: 'recog', engine, ok, ms, code?, why?, chars?} per engine tried
 *
 * The sdk engine fails fast: an error that says the firmware will never take such elements (createElement or the
 * point writes fail, parameters refused) switches it off for the session at once, and so do three failures in a row
 * before it has read anything at all. available() then reports it off with the reason; reset() turns it on again.
 */
'use strict';

const ENGINES = ['sdk', 'mlkit'];
const DEFAULT_ORDER = ['sdk', 'mlkit'];

class RecognizeError extends Error {
  constructor(code, message, tried) {
    super(message);
    this.name = 'RecognizeError';
    this.code = code;
    this.tried = tried || [];
  }
}

/* sdk error codes after which the firmware won't take our elements (SDK-NOTES: 100/107 validation, 102 API not
   allowed here, 105 no note bound, 106 invalid parameters, 206 element cache full, 207 bad element number) */
const SDK_FATAL = new Set([100, 102, 105, 106, 107, 206, 207, 'create', 'points', 'no-accessor', 'no-sdk']);
const SDK_GIVE_UP_AFTER = 3;

const finite = v => typeof v === 'number' && isFinite(v);

function boundsOf(strokes) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity, n = 0;
  for (const s of strokes || []) {
    for (const p of (s && s.points) || []) {
      if (!p || !finite(p.x) || !finite(p.y)) continue;
      n++;
      if (p.x < l) l = p.x; if (p.x > r) r = p.x; if (p.y < t) t = p.y; if (p.y > b) b = p.y;
    }
  }
  return n ? {left: l, top: t, right: r, bottom: b, points: n} : null;
}

/* Lays the pad's strokes out on a virtual note page, in page pixels.
   Scale: pxPerDp (the ink keeps its size on the glass). If it would not fit the writing area of the page (margins,
   and above 80 % of the height: on an A5X the recogniser failed with 117 for ink near the bottom of the page), it is
   scaled down to fit. Placed with its top-left at (margin, top). Pressures 0-1 -> 0-pressureMax (shorts). */
function layoutForPage(strokes, page, {pxPerDp = 1, margin = 120, topFrac = 0.12, bottomFrac = 0.8, pressureMax = 4095} = {}) {
  const box = boundsOf(strokes);
  if (!box || !page || !(page.width > 0) || !(page.height > 0)) return null;
  const availW = page.width - 2 * margin, top = Math.round(page.height * topFrac), availH = page.height * bottomFrac - top;
  const w = (box.right - box.left) * pxPerDp, h = (box.bottom - box.top) * pxPerDp;
  let k = pxPerDp > 0 ? pxPerDp : 1;
  const fit = Math.min(w > availW ? availW / w : 1, h > availH ? availH / h : 1);
  k *= fit;
  const ox = margin - box.left * k, oy = top - box.top * k;
  const out = [];
  for (const s of strokes) {
    const pts = [], pressures = [];
    let last = null;
    for (const p of (s && s.points) || []) {
      if (!p || !finite(p.x) || !finite(p.y)) continue;
      const x = Math.round(p.x * k + ox), y = Math.round(p.y * k + oy);
      if (last && last.x === x && last.y === y) continue;          // the same pixel twice adds nothing
      last = {x, y};
      pts.push(last);
      const pr = finite(p.p) ? Math.max(0, Math.min(1, p.p)) : 0.5;
      pressures.push(Math.round(pr * pressureMax));
    }
    if (pts.length) out.push({points: pts, pressures});
  }
  return {strokes: out, scale: k, fitted: fit < 1, box: {left: margin, top, right: Math.round(margin + w * fit), bottom: Math.round(top + h * fit)}};
}

/* The pad's strokes in ML Kit's shape: per stroke x[], y[], t[] (view points). ML Kit wants times that increase over
   the whole answer, while the pad's t restarts at 0 for every stroke: each stroke is placed after the last one with a
   short gap (its own t0, an absolute pen-down time, is used when the pad gives one). */
function toInkStrokes(strokes, gapMs = 120) {
  const out = [];
  let clock = 0;
  for (const s of strokes || []) {
    const xs = [], ys = [], ts = [];
    const base = finite(s && s.t0) && s.t0 >= clock ? s.t0 : clock;
    let lastT = -1;
    for (const p of (s && s.points) || []) {
      if (!p || !finite(p.x) || !finite(p.y)) continue;
      let t = base + (finite(p.t) && p.t >= 0 ? p.t : (lastT < 0 ? 0 : lastT - base + 8));
      if (t <= lastT) t = lastT + 1;                                 // strictly increasing
      xs.push(p.x); ys.push(p.y); ts.push(Math.round(t));
      lastT = Math.round(t);
    }
    if (xs.length) { out.push({x: xs, y: ys, t: ts}); clock = lastT + gapMs; }
  }
  return out;
}

function withTimeout(promise, ms, onLate) {
  if (!(ms > 0)) return promise;
  let timer = null, timedOut = false;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(Object.assign(new Error(`no answer in ${ms} ms`), {code: 'timeout'})); }, ms);
  });
  return Promise.race([promise, guard]).then(
    v => { clearTimeout(timer); return v; },
    e => { clearTimeout(timer); if (timedOut && onLate) Promise.resolve(promise).then(onLate, onLate); throw e; },
  );
}

const cleanText = t => String(t == null ? '' : t).replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim();

function createRecognizer(deps = {}) {
  const now = deps.now || Date.now;
  const log = typeof deps.log === 'function' ? deps.log : () => {};
  const timeouts = Object.assign({sdk: 6000, mlkit: 6000}, deps.timeoutMs || {});
  let orderSetting = deps.order || DEFAULT_ORDER;
  const sdkState = {disabled: false, why: null, fails: 0, reads: 0};
  let recognPoints = !!deps.recognPoints;          // also fill the elements' recognition points (a device experiment)

  const order = () => {
    const o = typeof orderSetting === 'function' ? orderSetting() : orderSetting;
    const clean = (Array.isArray(o) ? o : DEFAULT_ORDER).filter(e => ENGINES.includes(e));
    for (const e of ENGINES) if (!clean.includes(e)) clean.push(e);   // an engine left out still comes last
    return clean.filter((e, i) => clean.indexOf(e) === i);
  };

  const sdkFailure = (code, why) => {
    if (code === 116) return;                                       // needs Wi-Fi once to activate: Ian can fix that
    sdkState.fails++;
    if (SDK_FATAL.has(code)) { sdkState.disabled = true; sdkState.why = `${why} (${code}): the firmware does not take elements built by the plugin`; }
    else if (sdkState.reads === 0 && sdkState.fails >= SDK_GIVE_UP_AFTER) {
      sdkState.disabled = true;
      sdkState.why = `${sdkState.fails} failures in a row and nothing read yet (last: ${code})`;
    }
  };

  /* ---- engine 1: the Nomad's recogniser on elements built from the pad's strokes ---- */
  async function runSdk(strokes) {
    const sdk = deps.sdk;
    if (!sdk) throw Object.assign(new Error('no SDK'), {code: 'no-sdk'});
    let page;
    try { page = await sdk.pageSize(); } catch (e) { page = null; }
    if (!page || !(page.width > 0)) throw Object.assign(new Error('no page size'), {code: 'page-size'});
    const lay = layoutForPage(strokes, page, {pxPerDp: deps.pxPerDp || 1, pressureMax: deps.pressureMax});
    if (!lay || !lay.strokes.length) throw Object.assign(new Error('no points'), {code: 'empty'});
    const els = [];
    let late = false;
    const freeAll = async () => { for (const el of els) { try { await sdk.recycle(el); } catch (e) { /* already freed */ } } els.length = 0; };
    try {
      /* all strokes at once: the bridge queues the calls, nobody waits for a round trip per stroke */
      const made = await Promise.all(lay.strokes.map(async s => {
        const c = await sdk.createStroke();
        if (!c || !c.ok || !c.value) return {fail: {code: (c && c.code) || 'create', why: (c && c.message) || 'createElement(0) failed'}};
        els.push(c.value);
        const w = await sdk.writePoints(c.value, {points: s.points, pressures: s.pressures, recogn: recognPoints ? s.points : null});
        if (!w || !w.ok) return {fail: {code: (w && w.code) || 'points', why: (w && w.message) || 'point data not written'}};
        return {el: c.value};
      }));
      const bad = made.find(m => m.fail);
      if (bad) throw Object.assign(new Error(bad.fail.why), {code: bad.fail.code});
      const ordered = made.map(m => m.el);                             // writing order, as the pad gave it
      const call = sdk.recognize(ordered, {width: page.width | 0, height: page.height | 0});
      const r = await withTimeout(call, timeouts.sdk, () => { freeAll(); });
      if (!r || !r.ok) throw Object.assign(new Error((r && r.message) || 'recognizeElements failed'), {code: (r && r.code) != null ? r.code : 'sdk'});
      const text = cleanText(r.value);
      if (!text) throw Object.assign(new Error('the recogniser returned nothing'), {code: 'blank'});
      return {text, candidates: [text], scale: lay.scale};
    } catch (e) {
      if (e && e.code === 'timeout') late = true;                    // the elements are freed when the call returns
      throw e;
    } finally {
      if (!late) await freeAll();
    }
  }

  /* ---- engine 2: ML Kit Digital Ink (pl) in the native module ---- */
  async function runMlkit(strokes, size, opts) {
    const ml = deps.mlkit;
    if (!ml) throw Object.assign(new Error('the native module PolskiInkRecognizer is not in this build'), {code: 'no-module'});
    const ink = toInkStrokes(strokes);
    if (!ink.length) throw Object.assign(new Error('no points'), {code: 'empty'});
    const area = size && size.width > 0 && size.height > 0 ? {width: size.width, height: size.height} : null;
    let r;
    try { r = await withTimeout(Promise.resolve(ml.recognize(ink, area, (opts && opts.preContext) || '')), timeouts.mlkit); }
    catch (e) { throw Object.assign(new Error((e && e.message) || String(e)), {code: (e && e.code) || 'mlkit'}); }
    const cands = ((r && r.candidates) || []).map(c => cleanText(typeof c === 'string' ? c : c && c.text)).filter(Boolean);
    const uniq = cands.filter((c, i) => cands.indexOf(c) === i);
    if (!uniq.length) throw Object.assign(new Error('ML Kit returned no candidate'), {code: 'blank'});
    return {text: uniq[0], candidates: uniq};
  }

  async function attempt(engine, strokes, size, opts) {
    const t0 = now();
    try {
      const r = engine === 'sdk' ? await runSdk(strokes) : await runMlkit(strokes, size, opts);
      const ms = now() - t0;
      if (engine === 'sdk') { sdkState.reads++; sdkState.fails = 0; }
      log({kind: 'recog', engine, ok: true, ms, chars: r.text.length});
      return {ok: true, engine, ms, text: r.text, candidates: r.candidates};
    } catch (e) {
      const ms = now() - t0, code = e && e.code != null ? e.code : 'error', why = String((e && e.message) || e);
      if (engine === 'sdk' && code !== 'empty') sdkFailure(code, why);
      log({kind: 'recog', engine, ok: false, ms, code, why});
      return {ok: false, engine, ms, code, why};
    }
  }

  const skipReason = engine => {
    if (engine === 'sdk') return !deps.sdk ? 'no SDK' : sdkState.disabled ? 'switched off: ' + sdkState.why : null;
    return !deps.mlkit ? 'the native module PolskiInkRecognizer is not in this build' : null;
  };

  async function recognize(strokes, size, opts = {}) {
    const t0 = now();
    if (!boundsOf(strokes)) throw new RecognizeError('empty', 'Nothing written yet.', []);
    const tried = [];
    for (const engine of order()) {
      const skip = skipReason(engine);
      if (skip) { tried.push({engine, skipped: true, why: skip}); continue; }
      const r = await attempt(engine, strokes, size, opts);
      tried.push(r.ok ? {engine, ok: true, ms: r.ms} : {engine, ok: false, ms: r.ms, code: r.code, why: r.why});
      if (r.ok) return {text: r.text, candidates: r.candidates, engine, ms: now() - t0, tried};
    }
    if (tried.every(t => t.skipped)) throw new RecognizeError('none', 'No recogniser is available: ' + tried.map(t => `${t.engine}: ${t.why}`).join('; '), tried);
    throw new RecognizeError('unreadable', 'Nie mogę odczytać: ' + tried.filter(t => !t.skipped).map(t => `${t.engine} ${t.code}`).join(', '), tried);
  }

  /* one engine, no fallback, also when it was switched off (the probe wants to see it fail) */
  async function recognizeWith(engine, strokes, size, opts = {}) {
    if (!ENGINES.includes(engine)) throw new RecognizeError('engine', 'Unknown engine ' + engine, []);
    if (!boundsOf(strokes)) throw new RecognizeError('empty', 'Nothing written yet.', []);
    const r = await attempt(engine, strokes, size, opts);
    const tried = [r.ok ? {engine, ok: true, ms: r.ms} : {engine, ok: false, ms: r.ms, code: r.code, why: r.why}];
    if (r.ok) return {text: r.text, candidates: r.candidates, engine, ms: r.ms, tried};
    throw new RecognizeError(r.code, r.why, tried);
  }

  async function available() {
    let mlkitStatus = null, mlkit = false;
    if (deps.mlkit) {
      try { mlkitStatus = await withTimeout(Promise.resolve(deps.mlkit.status()), 4000); } catch (e) { mlkitStatus = {available: false, model: 'unknown', why: String((e && e.message) || e)}; }
      mlkit = !!(mlkitStatus && mlkitStatus.available && mlkitStatus.model === 'ready');
    }
    const sdk = !!deps.sdk && !sdkState.disabled;
    return {
      sdk, mlkit, order: order(), mlkitStatus,
      why: {
        sdk: sdk ? (sdkState.reads ? `read ${sdkState.reads}×` : 'not tried yet') : skipReason('sdk'),
        mlkit: !deps.mlkit ? skipReason('mlkit') : mlkit ? 'model pl ready' : (mlkitStatus && (mlkitStatus.why || 'model ' + mlkitStatus.model)) || 'unknown',
      },
    };
  }

  return {
    available, recognize, recognizeWith, order,
    setOrder(o) { orderSetting = Array.isArray(o) ? o.slice() : DEFAULT_ORDER; return order(); },
    reset() { sdkState.disabled = false; sdkState.why = null; sdkState.fails = 0; },
    setRecognPoints(on) { recognPoints = !!on; return recognPoints; },
    recognPoints: () => recognPoints,
    state: () => ({sdk: {...sdkState}}),
  };
}

module.exports = {createRecognizer, RecognizeError, layoutForPage, toInkStrokes, boundsOf, ENGINES, DEFAULT_ORDER};
