'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core/core.js');
const {createController} = require('../src/controller');
const {memoryFs} = require('../src/storage');
const {fakePage, fakeGist, clock, rightAnswer, codecOf} = require('./fakes');

function setup({fs = memoryFs({persistent: true}), page = fakePage(), info = {stub: true, version: 'stub'}, perm, gist} = {}) {
  const shown = [];
  const ui = {showPanel: async () => { shown.push('show'); return {ok: true}; }, closePanel: async () => { shown.push('close'); return {ok: true}; }};
  const c = createController({core, sdk: page.sdk, ui, fs, dir: async () => '/plugin', perm: perm || (async () => true), http: gist && gist.http, now: clock(), info,
    publicDirs: {exportDir: '/sd/EXPORT/Polski', importDirs: ['/sd/MyStyle/Polski', '/sd/EXPORT/Polski']}});
  return {c, page, shown, fs};
}
const ans = v => rightAnswer(core, v.q);

test('the whole loop: Polski -> Piszę -> write -> Sprawdź (one panel change) -> Dalej -> erase on the next Piszę', async () => {
  const {c, page, shown} = setup();
  page.write('Lekcja 4, notatki', {left: 40, top: 150, right: 1300, bottom: 220});
  await c.init();
  c.open();
  let v = c.view();
  assert.equal(v.name, 'question');
  await c.write();
  assert.deepEqual(shown, ['close']);
  assert.equal(c.view().status.writing, true);
  page.write(ans(v));
  shown.length = 0;
  await c.check('page');
  assert.deepEqual(shown, ['show'], 'exactly one screen change: straight to the result');
  v = c.view();
  assert.equal(v.name, 'result');
  assert.equal(v.check.ok, true);
  assert.equal(v.given, v.read);
  assert.equal(page.live(), 0, 'all elements recycled');
  await c.next();
  v = c.view();
  assert.equal(v.name, 'question');
  await c.write();
  assert.ok(page.calls.includes('lassoDelete'), 'last answer erased');
  assert.equal(page.strokes().map(s => s.ch).join(''), 'Lekcja 4, notatki', 'the notes stay');
  const diag = c._session().state().diag;
  const chk = diag.find(d => d.kind === 'check');
  assert.ok(chk.totalMs > 0 && chk.recogMs >= 0 && chk.writeMs > 0, 'timings recorded');
  assert.equal(chk.method, 'uuid');
});

test('opening the panel again to re-read the cue does not reset what is written', async () => {
  const {c, page} = setup();
  await c.init(); c.open();
  await c.write();
  page.write('mów');
  c.open();                        // Polski again
  await c.onClosed();              // panel closed by back
  page.write('ię');
  await c.check('page');
  assert.equal(c.view().given, 'mówię');
});

test('lasso Sprawdź reads the lassoed strokes', async () => {
  const {c, page} = setup();
  await c.init(); c.open(); await c.write();
  const v = c.view();
  page.write('bazgroły', {left: 100, top: 300, right: 500, bottom: 360});
  page.write(ans(v), {left: 100, top: 700, right: 600, bottom: 780});
  await page.sdk.lassoRect({left: 90, top: 690, right: 610, bottom: 790});
  await c.check('lasso');
  assert.equal(c.view().check.ok, true);
  assert.equal(c._session().state().diag.find(d => d.kind === 'check').source, 'lasso');
});

test('nothing written: a read error screen, not a wrong answer; retry keeps the snapshot', async () => {
  const {c, page, shown} = setup();
  await c.init(); c.open(); await c.write();
  shown.length = 0;
  await c.check('page');
  assert.equal(c.view().name, 'readError');
  assert.equal(c.view().err.code, 'none');
  assert.deepEqual(shown, ['show']);
  await c.retry();
  page.write(ans(c.view()));
  await c.check('page');
  assert.equal(c.view().check.ok, true);
});

test('a near miss offers Źle odczytane; it counts as right', async () => {
  const {c, page} = setup();
  await c.init(); c.open(); await c.write();
  const v = c.view(), id = v.q.id, a = ans(v).replace(/[.?!]+$/, '');
  page.read = a.slice(0, -1) + (a.endsWith('q') ? 'x' : 'q');
  page.write('x');
  await c.check('page');
  assert.equal(c.view().canMisread, true);
  await c.misread();
  assert.equal(c._session().state().S[id].lr, 'r');
  assert.equal(c._session().state().misreads.length, 1);
});

test('progress is stored and comes back after a restart (same fs)', async () => {
  const fs = memoryFs({persistent: true});
  const a = setup({fs});
  await a.c.init(); a.c.open(); await a.c.write();
  const id = a.c.view().q.id;
  a.page.write(ans(a.c.view())); await a.c.check('page'); await a.c.next();
  assert.ok(fs.files.has('/plugin/state.json'));
  const b = setup({fs});
  await b.c.init();
  assert.equal(b.c._session().state().S[id].lr, 'r');
});

test('export writes the web app files; a fresh install imports them and a polski-sync.json token (then deletes it)', async () => {
  const fs = memoryFs({persistent: true});
  const a = setup({fs});
  await a.c.init(); a.c.open(); await a.c.write();
  const id = a.c.view().q.id;
  a.page.write(ans(a.c.view())); await a.c.check('page'); await a.c.next();
  await a.c.exportNow();
  assert.ok(fs.files.has('/sd/EXPORT/Polski/progress.json') && fs.files.has('/sd/EXPORT/Polski/answers.json'));
  assert.deepEqual(JSON.parse(fs.files.get('/sd/EXPORT/Polski/progress.json'))[id].lr, 'r');
  // a new install (empty plugin folder) on the same device
  fs.files.delete('/plugin/state.json'); fs.files.delete('/plugin/state.bak.json');
  fs.files.set('/sd/MyStyle/Polski/polski-sync.json', JSON.stringify({token: 'tok', gist: 'g123'}));
  const b = setup({fs});
  await b.c.init();
  assert.equal(b.c._session().state().S[id].lr, 'r', 'progress came back from EXPORT/Polski');
  assert.equal(b.c._session().logCount(), 1);
  assert.equal(b.c.view().status.hasToken, true);
  assert.ok(!fs.files.has('/sd/MyStyle/Polski/polski-sync.json'), 'token file removed');
});

test('sync from the menu: pulls; with the stub core nothing is sent', async () => {
  const G = fakeGist({files: {'progress.json': JSON.stringify({'zz:x': {b: 1, n: 1, w: 0}})}});
  const {c} = setup({gist: G});
  await c.init();
  await c.setToken('tok', '');
  await c.syncNow();
  assert.equal(G.patches.length, 0);
  assert.ok(c._session().state().S['zz:x']);
  assert.match(c.view().status.syncMsg, /Not sent with the stub core/);
});

test('sync with a real core sends; refused permission says so', async () => {
  const G = fakeGist({files: {'progress.json': '{}'}});
  const {c, page} = setup({gist: G, info: {stub: false, version: 'x'}});
  await c.init(); c.open(); await c.write(); page.write(ans(c.view())); await c.check('page'); await c.next();
  await c.setToken('tok', ''); await c.syncNow();
  assert.deepEqual(G.patches[0].sort(), ['answers.json', 'progress.json']);
  assert.equal(codecOf(core).decode(JSON.parse(G.files['answers.json'])).events.length, 1);
  const d = setup({gist: G, info: {stub: false}, perm: async p => p !== 'INTERNET'});
  await d.c.init(); await d.c.setToken('tok', ''); await d.c.syncNow();
  assert.match(d.c.view().flash, /network permission/);
});

test('speed test runs the core in this engine and reports per-call times', async () => {
  const {c} = setup();
  await c.init();
  c.speedTest();
  const sp = c.view().name && c._session().state().diag.find(d => d.kind === 'speed');
  assert.ok(sp && sp.checkMs >= 0 && sp.planMs >= 0);
});
