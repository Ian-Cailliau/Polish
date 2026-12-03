'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/strokes');
const {fakePage} = require('./fakes');

test('the answer is what was written after the snapshot', async () => {
  const P = fakePage();
  P.write('notatki z lekcji', {left: 50, top: 200, right: 900, bottom: 260});
  const snap = await S.takeSnapshot(P.sdk);
  assert.equal(snap.count, 16);
  P.write('mówię');
  const got = await S.newStrokes(P.sdk, snap);
  assert.equal(got.method, 'uuid');
  assert.equal(got.strokes.length, 5);
  const r = await S.recognise(P.sdk, got.strokes, P.size);
  assert.equal(r.text, 'mówię');
  await S.recycleAll(P.sdk, got.strokes);
  assert.equal(P.live(), 0, 'every element recycled');
});

test('uuids that change between reads: falls back to numInPage', async () => {
  const P = fakePage({stableUuids: false});
  P.write('abc');
  const snap = await S.takeSnapshot(P.sdk);
  P.write('kochasz');
  const got = await S.newStrokes(P.sdk, snap);
  assert.match(got.method, /numInPage/);
  assert.equal(got.strokes.map(e => e._s.ch).join(''), 'kochasz');
});

test('numInPage fallback after the last answer was erased (and the note renumbered)', async () => {
  const P = fakePage({stableUuids: false});
  P.write('notes', {left: 50, top: 100, right: 400, bottom: 150});
  P.write('stara', {left: 100, top: 1000, right: 600, bottom: 1100});
  const snap = await S.takeSnapshot(P.sdk);
  P.remove(P.strokes().filter(s => s.y0 === 1000).map(s => s.id), true);  // erase the old answer, renumber
  snap.erased = 5;
  P.write('nowa');
  const got = await S.newStrokes(P.sdk, snap);
  assert.equal(got.strokes.map(e => e._s.ch).join(''), 'nowa');
});

test('another page: the whole page is the answer', async () => {
  const P = fakePage();
  P.write('xyz');
  const snap = await S.takeSnapshot(P.sdk);
  P.page = 1;
  const got = await S.newStrokes(P.sdk, snap);
  assert.match(got.method, /page changed/);
});

test('117 on a group: split in halves in writing order, words stay in order', async () => {
  const P = fakePage();
  P.write('mamsiostrę');
  P.fail[10] = 117;
  const els = (await S.newStrokes(P.sdk, null)).strokes;
  const r = await S.recognise(P.sdk, els, P.size);
  assert.equal(r.text, 'mamsi ostrę');
  assert.equal(r.stats.calls, 3);
  await S.recycleAll(P.sdk, els);
});

test('116 (recognition not activated) is reported, not swallowed', async () => {
  const P = fakePage();
  P.write('ab'); P.fail[2] = 116;
  const els = (await S.newStrokes(P.sdk, null)).strokes;
  await assert.rejects(S.recognise(P.sdk, els, P.size), e => e.code === 116 && /Wi-Fi/.test(S.READ_ERRORS[116]));
});

test('lasso mode reads exactly the lassoed strokes', async () => {
  const P = fakePage();
  P.write('pierwsza', {left: 100, top: 300, right: 500, bottom: 360});
  P.write('druga', {left: 100, top: 600, right: 500, bottom: 660});
  await P.sdk.lassoRect({left: 90, top: 590, right: 510, bottom: 670});
  const got = await S.lassoStrokes(P.sdk);
  assert.equal(got.strokes.map(e => e._s.ch).join(''), 'druga');
});

test('erase: deletes the answer when the lasso catches exactly it', async () => {
  const P = fakePage();
  P.write('notes', {left: 50, top: 100, right: 400, bottom: 150});
  P.write('czekają');
  const els = (await S.newStrokes(P.sdk, {path: P.path, page: 0, keys: ['u:s1', 'u:s2', 'u:s3', 'u:s4', 'u:s5'], maxNum: 5, count: 5})).strokes;
  const rect = await S.boundsOf(els);
  const last = {path: P.path, page: 0, rect, nums: els.map(e => e.numInPage)};
  await S.recycleAll(P.sdk, els);
  const r = await S.eraseAnswer(P.sdk, last, P.size);
  assert.equal(r.erased, true);
  assert.equal(r.count, 7);
  assert.equal(P.strokes().map(s => s.ch).join(''), 'notes');
});

test('erase: other ink inside the box is never deleted', async () => {
  const P = fakePage();
  P.write('czekają');
  const els = P.strokes().map(s => ({numInPage: s.num, type: 0, stroke: {points: {size: async () => 2, getRange: async () => [{x: s.x0, y: s.y0}, {x: s.x1, y: s.y1}]}}}));
  const rect = await S.boundsOf(els);
  P.other({left: 300, top: 1020, right: 320, bottom: 1040});        // Ian's own mark inside the answer's box
  const r = await S.eraseAnswer(P.sdk, {path: P.path, page: 0, rect, nums: els.map(e => e.numInPage)}, P.size);
  assert.equal(r.erased, false);
  assert.equal(P.strokes().length, 8);
  assert.ok(P.calls.includes('lassoClear'));
  assert.ok(!P.calls.includes('lassoDelete'));
});

test('erase: nothing when another page is open', async () => {
  const P = fakePage(); P.write('ab');
  const r = await S.eraseAnswer(P.sdk, {path: P.path, page: 3, rect: {left: 0, top: 0, right: 10, bottom: 10}, nums: [1]}, P.size);
  assert.equal(r.erased, false);
});
