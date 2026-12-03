'use strict';
/* The pad's recogniser (src/pad/recognize.js) with fakes for the SDK element cache and the ML Kit module. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {createRecognizer, RecognizeError, layoutForPage, toInkStrokes} = require('../src/pad/recognize');

const NOMAD = {width: 1404, height: 1872};

/* a written word: n strokes of a few points each, in view points (dp) */
function word(n = 3, {x0 = 40, y0 = 60, w = 30, h = 40} = {}) {
  return Array.from({length: n}, (_, i) => ({
    points: [0, 1, 2, 3].map(j => ({x: x0 + i * w + j * 5, y: y0 + (j % 2) * h, p: 0.5, t: j * 10})),
  }));
}

/* the SDK side: createElement(0) cache, point writes, recognizeElements */
function fakeSdk({read = 'mówię', page = NOMAD} = {}) {
  let nextId = 1;
  const F = {
    live: new Map(), created: 0, recycled: 0, calls: [], sizes: [], written: {},
    read, page, failCreateAt: null, failWrite: null, recogResult: null, pending: null,
  };
  F.sdk = {
    pageSize: async () => F.page,
    createStroke: async () => {
      F.created++;
      if (F.failCreateAt && F.created >= F.failCreateAt) return {ok: false, code: 206, message: 'cache full'};
      const el = {uuid: 'u' + nextId++, type: 0, stroke: {}};
      F.live.set(el.uuid, el);
      return {ok: true, value: el};
    },
    writePoints: async (el, data) => {
      if (F.failWrite) return F.failWrite;
      F.written[el.uuid] = data;
      return {ok: true};
    },
    recognize: (els, size) => {
      F.calls.push(els.map(e => e.uuid));
      F.sizes.push(size);
      els.forEach(e => assert.ok(F.live.has(e.uuid), 'recognised elements are still in the cache'));
      if (F.pending) return F.pending;
      if (F.recogResult) return Promise.resolve(F.recogResult);
      return Promise.resolve({ok: true, value: F.read});
    },
    recycle: async el => { if (F.live.delete(el.uuid)) F.recycled++; },
  };
  return F;
}

function fakeMlkit({candidates = ['mówię', 'mowie'], status = {available: true, model: 'ready'}} = {}) {
  const M = {calls: [], candidates, status, reject: null};
  M.mlkit = {
    status: async () => M.status,
    recognize: async (ink, area, pre) => {
      M.calls.push({ink, area, pre});
      if (M.reject) throw M.reject;
      return {candidates: M.candidates.map((text, i) => ({text, score: i}))};
    },
  };
  return M;
}

/* a clock that moves only when told to */
function clock(start = 1000) { const c = {t: start, now: () => c.t}; return c; }

test('layout: view points become page pixels at the pixel ratio, top-left at the margin', () => {
  const lay = layoutForPage([{points: [{x: 10, y: 20, p: 1}, {x: 60, y: 70, p: 0}]}], NOMAD, {pxPerDp: 2, margin: 100, topFrac: 0.1});
  assert.equal(lay.scale, 2);
  assert.equal(lay.fitted, false);
  const top = Math.round(NOMAD.height * 0.1);
  assert.deepEqual(lay.strokes[0].points, [{x: 100, y: top}, {x: 200, y: top + 100}]);
  assert.deepEqual(lay.strokes[0].pressures, [4095, 0]);
  lay.strokes[0].points.forEach(p => { assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y)); });
});

test('layout: ink too big for the page is scaled down to fit above 80 % of the height', () => {
  const lay = layoutForPage([{points: [{x: 0, y: 0}, {x: 1000, y: 900}]}], NOMAD, {pxPerDp: 2, margin: 120});
  assert.ok(lay.fitted);
  for (const p of lay.strokes[0].points) {
    assert.ok(p.x >= 120 && p.x <= NOMAD.width - 120, 'inside the side margins: ' + p.x);
    assert.ok(p.y <= NOMAD.height * 0.8 + 1, 'above 80 % of the page: ' + p.y);
  }
  const [a, b] = lay.strokes[0].points;
  assert.ok(Math.abs((b.x - a.x) / (b.y - a.y) - 1000 / 900) < 0.01, 'proportions kept');
});

test('layout: drops repeated pixels and empty strokes, keeps the stroke order; missing pressure = 0.5', () => {
  const lay = layoutForPage([{points: [{x: 5, y: 5}, {x: 5.1, y: 5.1}, {x: 9, y: 9}]}, {points: []}, {points: [{x: 20, y: 5}]}], NOMAD, {pxPerDp: 1});
  assert.equal(lay.strokes.length, 2);
  assert.equal(lay.strokes[0].points.length, 2);
  assert.equal(lay.strokes[0].pressures[0], Math.round(0.5 * 4095));
  assert.ok(lay.strokes[1].points[0].x > lay.strokes[0].points[1].x);
  assert.equal(layoutForPage([], NOMAD), null);
});

test('ML Kit strokes: times increase across the whole answer although each stroke restarts at 0', () => {
  const ink = toInkStrokes(word(3));
  assert.equal(ink.length, 3);
  const all = ink.flatMap(s => s.t);
  for (let i = 1; i < all.length; i++) assert.ok(all[i] > all[i - 1], `t[${i}] ${all[i]} > ${all[i - 1]}`);
  assert.deepEqual(ink[0].x, [40, 45, 50, 55]);
  assert.equal(ink[1].t[0] - ink[0].t[3], 120, 'a 120 ms gap between strokes');
});

test('order: sdk first by default; it reads, every element is recycled, the page size goes along', async () => {
  const F = fakeSdk(), M = fakeMlkit();
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit, pxPerDp: 2});
  const out = await r.recognize(word(4), {width: 600, height: 400});
  assert.equal(out.engine, 'sdk');
  assert.equal(out.text, 'mówię');
  assert.deepEqual(out.candidates, ['mówię']);
  assert.equal(F.created, 4);
  assert.equal(F.live.size, 0, 'all recycled');
  assert.deepEqual(F.sizes[0], NOMAD);
  assert.equal(F.calls[0].length, 4);
  assert.equal(M.calls.length, 0, 'ML Kit not asked');
  assert.deepEqual(out.tried, [{engine: 'sdk', ok: true, ms: out.tried[0].ms}]);
});

test('elements go to recognizeElements in writing order, with the scaled points and pressures', async () => {
  const F = fakeSdk();
  const r = createRecognizer({sdk: F.sdk, pxPerDp: 2});
  await r.recognize(word(3), {width: 600, height: 400});
  const firstUuid = F.calls[0][0];
  const data = F.written[firstUuid];
  assert.equal(data.points.length, 4);
  assert.equal(data.pressures.length, 4);
  assert.equal(data.recogn, null, 'recognition points only when asked (deps.recognPoints)');
  assert.equal(data.points[1].x - data.points[0].x, 10, '5 dp at 2 px/dp');
  r.setRecognPoints(true);
  await r.recognize(word(1), {width: 600, height: 400});
  assert.deepEqual(F.written[F.calls[1][0]].recogn, F.written[F.calls[1][0]].points, 'the same page pixels');
  const xs = F.calls[0].map(u => F.written[u].points[0].x);
  assert.deepEqual(xs, xs.slice().sort((a, b) => a - b), 'strokes in the order written');
});

test('fallback: the Nomad reads nothing, ML Kit reads it; both tries are reported', async () => {
  const F = fakeSdk({read: '  '}), M = fakeMlkit();
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit, pxPerDp: 2});
  const out = await r.recognize(word(2), {width: 600, height: 400}, {preContext: 'Ja'});
  assert.equal(out.engine, 'mlkit');
  assert.equal(out.text, 'mówię');
  assert.deepEqual(out.candidates, ['mówię', 'mowie']);
  assert.equal(out.tried[0].engine, 'sdk');
  assert.equal(out.tried[0].code, 'blank');
  assert.equal(out.tried[1].ok, true);
  assert.deepEqual(M.calls[0].area, {width: 600, height: 400});
  assert.equal(M.calls[0].pre, 'Ja');
  assert.equal(F.live.size, 0);
});

test('order is a setting: ML Kit first; a function is read on every call; unknown names are ignored', async () => {
  const F = fakeSdk(), M = fakeMlkit();
  let setting = ['mlkit', 'sdk'];
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit, order: () => setting});
  assert.equal((await r.recognize(word(), {width: 1, height: 1})).engine, 'mlkit');
  setting = ['sdk'];
  assert.deepEqual(r.order(), ['sdk', 'mlkit'], 'an engine left out still comes last');
  assert.equal((await r.recognize(word(), {width: 1, height: 1})).engine, 'sdk');
  assert.deepEqual(r.setOrder(['bogus', 'mlkit']), ['mlkit', 'sdk']);
});

test('fails fast: when the firmware refuses our elements the sdk engine is switched off for the session', async () => {
  const F = fakeSdk(), M = fakeMlkit();
  F.failCreateAt = 2;                                  // the second createElement fails (206)
  const events = [];
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit, log: e => events.push(e)});
  const out = await r.recognize(word(3), {width: 1, height: 1});
  assert.equal(out.engine, 'mlkit');
  assert.equal(out.tried[0].code, 206);
  assert.equal(F.live.size, 0, 'the element that was made is recycled');
  const created = F.created;
  const again = await r.recognize(word(3), {width: 1, height: 1});
  assert.equal(F.created, created, 'no more elements built');
  assert.equal(again.tried[0].skipped, true);
  assert.match(again.tried[0].why, /switched off/);
  const av = await r.available();
  assert.equal(av.sdk, false);
  assert.match(av.why.sdk, /206/);
  assert.equal(events.filter(e => e.kind === 'recog').length, 3);
  r.reset();
  assert.equal((await r.available()).sdk, true);
});

test('fails fast: point data that does not land switches the sdk engine off too', async () => {
  const F = fakeSdk(), M = fakeMlkit();
  F.failWrite = {ok: false, code: 'points', message: 'wrote 4 points, the element has 0'};
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit});
  const out = await r.recognize(word(2), {width: 1, height: 1});
  assert.equal(out.engine, 'mlkit');
  assert.equal((await r.available()).sdk, false);
  assert.equal(F.live.size, 0);
});

test('three blank readings before any success switch the sdk engine off; after one success they do not', async () => {
  const F = fakeSdk({read: ''}), M = fakeMlkit();
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit});
  for (let i = 0; i < 3; i++) assert.equal((await r.recognize(word(), {width: 1, height: 1})).engine, 'mlkit');
  assert.equal((await r.available()).sdk, false);
  assert.match((await r.available()).why.sdk, /3 failures/);

  const G = fakeSdk({read: 'tak'});
  const r2 = createRecognizer({sdk: G.sdk, mlkit: M.mlkit});
  assert.equal((await r2.recognize(word(), {width: 1, height: 1})).engine, 'sdk');
  G.read = '';
  for (let i = 0; i < 5; i++) await r2.recognize(word(), {width: 1, height: 1});
  assert.equal((await r2.available()).sdk, true, 'it has read before: misses are just misses');
});

test('116 (recognition needs Wi-Fi once) is reported but never switches the engine off', async () => {
  const F = fakeSdk(), M = fakeMlkit();
  F.recogResult = {ok: false, code: 116, message: 'needs activation'};
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit});
  for (let i = 0; i < 4; i++) assert.equal((await r.recognize(word(), {width: 1, height: 1})).tried[0].code, 116);
  assert.equal((await r.available()).sdk, true);
});

test('errors: nothing written; no engine at all; every engine fails', async () => {
  const F = fakeSdk({read: ''}), M = fakeMlkit();
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit});
  await assert.rejects(r.recognize([], {width: 1, height: 1}), e => e instanceof RecognizeError && e.code === 'empty');
  await assert.rejects(r.recognize([{points: []}], {width: 1, height: 1}), e => e.code === 'empty');
  assert.equal(F.created, 0);

  const none = createRecognizer({sdk: null, mlkit: null});
  await assert.rejects(none.recognize(word(), {width: 1, height: 1}), e => e.code === 'none' && e.tried.length === 2 && e.tried.every(t => t.skipped));

  M.reject = Object.assign(new Error('the pl model is not downloaded yet'), {code: 'model_absent'});
  await assert.rejects(r.recognize(word(), {width: 1, height: 1}), e => {
    assert.equal(e.code, 'unreadable');
    assert.deepEqual(e.tried.map(t => [t.engine, t.code]), [['sdk', 'blank'], ['mlkit', 'model_absent']]);
    return true;
  });
  assert.equal(F.live.size, 0);
});

test('timing: ms per engine and in total from the clock', async () => {
  const c = clock();
  const F = fakeSdk({read: ''}), M = fakeMlkit();
  const slowSdk = {...F.sdk, recognize: async (els, size) => { c.t += 300; return F.sdk.recognize(els, size); }};
  const slowMl = {...M.mlkit, recognize: async (...a) => { c.t += 90; return M.mlkit.recognize(...a); }};
  const r = createRecognizer({sdk: slowSdk, mlkit: slowMl, now: c.now});
  const out = await r.recognize(word(), {width: 1, height: 1});
  assert.equal(out.tried[0].ms, 300);
  assert.equal(out.tried[1].ms, 90);
  assert.equal(out.ms, 390);
});

test('timeout: a recognizeElements that never answers falls back in time; its elements are freed when it returns', async () => {
  const F = fakeSdk(), M = fakeMlkit();
  let finish;
  F.pending = new Promise(res => { finish = res; });
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit, timeoutMs: {sdk: 30}});
  const out = await r.recognize(word(3), {width: 1, height: 1});
  assert.equal(out.engine, 'mlkit');
  assert.equal(out.tried[0].code, 'timeout');
  assert.equal(F.live.size, 3, 'not freed while the firmware may still read them');
  finish({ok: true, value: 'late'});
  await new Promise(res => setTimeout(res, 5));
  assert.equal(F.live.size, 0, 'freed after the late answer');
});

test('ML Kit: candidates cleaned (whitespace, duplicates), its error codes kept; available() reads its status', async () => {
  const M = fakeMlkit({candidates: [' Jestem  Polką. ', 'Jestem Polką.', 'Jestem Polka.', '']});
  const r = createRecognizer({sdk: null, mlkit: M.mlkit});
  const out = await r.recognize(word(), {width: 600, height: 300});
  assert.equal(out.text, 'Jestem Polką.');
  assert.deepEqual(out.candidates, ['Jestem Polką.', 'Jestem Polka.']);
  let av = await r.available();
  assert.deepEqual([av.sdk, av.mlkit], [false, true]);
  M.status = {available: true, model: 'absent'};
  av = await r.available();
  assert.equal(av.mlkit, false);
  assert.equal(av.why.mlkit, 'model absent');
  M.status = {available: false, model: 'unavailable', why: 'IllegalStateException: MlKitContext has not been initialized'};
  av = await r.available();
  assert.match(av.why.mlkit, /MlKitContext/);
  M.reject = Object.assign(new Error('x'), {code: 'mlkit_13'});
  await assert.rejects(r.recognize(word(), {width: 1, height: 1}), e => e.tried[1].code === 'mlkit_13');
});

test('recognizeWith: one engine, no fallback, even one that is switched off (for the probe)', async () => {
  const F = fakeSdk({read: ''}), M = fakeMlkit();
  const r = createRecognizer({sdk: F.sdk, mlkit: M.mlkit});
  for (let i = 0; i < 3; i++) await r.recognize(word(), {width: 1, height: 1});
  assert.equal((await r.available()).sdk, false);
  F.read = 'dom';
  const a = await r.recognizeWith('sdk', word(), {width: 1, height: 1});
  assert.equal(a.engine, 'sdk');
  assert.equal(a.text, 'dom');
  await assert.rejects(r.recognizeWith('mlkit', [], {width: 1, height: 1}), e => e.code === 'empty');
  M.reject = Object.assign(new Error('nope'), {code: 'model_absent'});
  await assert.rejects(r.recognizeWith('mlkit', word(), {width: 1, height: 1}), e => e.code === 'model_absent' && e.tried.length === 1);
  assert.equal(F.live.size, 0);
});
