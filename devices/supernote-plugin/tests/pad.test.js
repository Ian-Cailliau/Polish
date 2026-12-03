'use strict';
/* The pad flow (PAD-CONTRACT.md part C): write on the pad in the panel -> pause -> read -> check -> result in place. */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core/core.js');
const {createController} = require('../src/controller');
const {memoryFs} = require('../src/storage');
const {createPadHub} = require('../src/pad/hub');
const {fakePage, clock, rightAnswer, codecOf, fakePad, fakeRecognizer, settle} = require('./fakes');

function setup({fs = memoryFs({persistent: true}), recognizer = fakeRecognizer(), withRecognizer = true} = {}) {
  const page = fakePage(), pad = fakePad(), shown = [];
  const ui = {showPanel: async () => { shown.push('show'); return {ok: true}; }, closePanel: async () => { shown.push('close'); return {ok: true}; }};
  const c = createController({core, sdk: page.sdk, ui, fs, dir: async () => '/plugin', perm: async () => true, now: clock(),
    info: {stub: true, version: 'stub'}, pad: pad.hub, recognizer: withRecognizer ? recognizer : undefined,
    publicDirs: {exportDir: '/sd/EXPORT/Polski', importDirs: ['/sd/MyStyle/Polski']}});
  /* every distinct card the panel showed, in order (one entry = one screen change) */
  const cards = [];
  c.subscribe(() => { const v = c.view(), k = v.name === 'pad' ? v.name + ':' + v.card : v.name; if (cards[cards.length - 1] !== k) cards.push(k); });
  return {c, page, pad, rec: recognizer, shown, cards, fs};
}
const ans = v => rightAnswer(core, v.q);
const S = c => c._session().state();
const lastLog = c => { const L = codecOf(core).decode(c._session().exportData().answers).events; return L[L.length - 1]; };
async function start(o) { const t = setup(o); await t.c.init(); t.c.open(); await settle(); t.cards.length = 0; return t; }
/* write `text` on the pad and pause */
async function writeAndPause(t, text) { t.pad.write(text); t.pad.pause(); await settle(); }
/* move on (Nie wiem, Dalej) until the question shown satisfies pred */
async function skipTo(c, pred) {
  for (let i = 0; i < 80; i++) {
    const v = c.view();
    if (v.name === 'roundEnd' || v.name === 'empty') { await c.newRound(); continue; }
    if (v.name === 'pad' && v.card === 'question' && pred(v.q)) return v;
    if (v.card === 'result') { await c.next(); continue; }
    await c.dontKnow(); await c.next();
  }
  throw new Error('no such question in the rounds');
}
const nWords = s => String(s || '').trim().split(/\s+/).filter(Boolean).length;

test('the pad is the default: the panel opens on the question card with the pad active', async () => {
  const {c} = await start();
  const v = c.view();
  assert.equal(v.name, 'pad');
  assert.equal(v.card, 'question');
  assert.equal(v.padActive, true);
  assert.equal(v.pauseMs, 1200);
  assert.ok(v.q.prompt && v.q.mode);
  assert.ok(v.total > 0 && v.marks.length === v.total, 'round progress for the bottom bar');
});

test('the whole loop: write -> pause -> read -> result in place (one change) -> Dalej -> next question, clean pad', async () => {
  const t = await start();
  const {c, pad, rec, shown, cards} = t;
  const v0 = c.view(), id = v0.q.id;
  await writeAndPause(t, ans(v0));
  let v = c.view();
  assert.deepEqual(cards, ['pad:result'], 'straight from the question card to the result: nothing in between');
  assert.deepEqual(shown, [], 'the panel never closes or reopens');
  assert.equal(v.card, 'result');
  assert.equal(v.check.ok, true);
  assert.equal(v.given, ans(v0));
  assert.equal(v.padActive, true, 'the ink stays under the result, the pen can write again');
  assert.equal(v.marks.length, v.total, 'the bottom bar keeps the round progress on the result');
  assert.deepEqual(rec.calls[0].size, {width: 646, height: 456}, 'the pad size goes to the recogniser');
  assert.equal(S(c).S[id], undefined, 'nothing recorded before Dalej');
  const chk = S(c).diag.find(d => d.kind === 'check');
  assert.equal(chk.source, 'pad');
  assert.equal(chk.engine, 'sdk');
  assert.equal(chk.recogMs, 42);
  assert.ok(chk.totalMs > 0 && chk.strokes === 1 && chk.points === 2, 'Diagnostyka: engine, time, strokes');
  const cleared = pad.cleared;
  await c.next();
  v = c.view();
  assert.equal(v.card, 'question');
  assert.notEqual(v.q.id + ':' + v.q.seed, id + ':' + v0.q.seed);
  assert.equal(pad.cleared, cleared + 1, 'Dalej clears the pad');
  assert.equal(S(c).S[id].lr, 'r');
  const ev = lastLog(c);
  assert.equal(ev.res, 'right');
  assert.equal(ev.x.pad, 1);
  assert.equal(ev.x.pen, 1);
});

test('misread: a near miss offers Źle odczytane; it counts as right, is logged, and the pad is cleared', async () => {
  const t = await start();
  const {c, pad, rec} = t;
  const v0 = c.view(), id = v0.q.id, a = ans(v0).replace(/[.?!]+$/, '');
  rec.read = a.slice(0, -1) + (a.endsWith('q') ? 'x' : 'q');
  await writeAndPause(t, 'whatever');
  const v = c.view();
  assert.equal(v.card, 'result');
  assert.equal(v.check.ok, false);
  assert.equal(v.canMisread, true);
  const cleared = pad.cleared;
  await c.misread();
  assert.equal(S(c).S[id].lr, 'r');
  assert.equal(S(c).misreads.length, 1);
  assert.equal(lastLog(c).x.mr, 1);
  assert.equal(pad.cleared, cleared + 1);
  assert.equal(c.view().card, 'question');
});

test('Popraw: clean pad, same question (same variant); the first answer is what counts', async () => {
  const t = await start();
  const {c, pad} = t;
  const v0 = c.view(), id = v0.q.id;
  await writeAndPause(t, 'zupełnie coś innego niż odpowiedź');
  assert.equal(c.view().check.ok, false);
  const cleared = pad.cleared;
  await c.popraw();
  let v = c.view();
  assert.equal(v.card, 'question');
  assert.equal(v.q.id, id);
  assert.equal(v.q.seed, v0.q.seed, 'the same variant');
  assert.equal(pad.cleared, cleared + 1, 'Popraw clears the pad');
  assert.equal(S(c).S[id], undefined, 'Popraw records nothing');
  await writeAndPause(t, ans(v0));
  v = c.view();
  assert.equal(v.card, 'result');
  assert.equal(v.check.ok, true, 'the retry is checked and shown');
  assert.equal(v.retry, true);
  assert.equal(v.canMisread, false, 'Źle odczytane is for the first result only');
  await c.next();
  assert.equal(S(c).S[id].lr, 'w', 'recorded as the first answer: wrong');
  const ev = lastLog(c);
  assert.equal(ev.res, 'wrong');
  assert.equal(ev.x.tries, 2);
  assert.equal(ev.x.read, 'zupełnie coś innego niż odpowiedź');
});

test('writing again with the pen on a result = Popraw', async () => {
  const t = await start();
  const {c, pad, cards} = t;
  const id = c.view().q.id;
  await writeAndPause(t, 'zupełnie coś innego niż odpowiedź');
  const cleared = pad.cleared;
  pad.hub.emitPenDown();
  await settle();
  assert.equal(c.view().card, 'question');
  assert.equal(c.view().q.id, id);
  assert.equal(pad.cleared, cleared + 1);
  assert.deepEqual(cards, ['pad:result', 'pad:question']);
});

test('Nie wiem: the answer in place, the ink stays; Dalej records wrong and clears the pad', async () => {
  const t = await start();
  const {c, pad} = t;
  const id = c.view().q.id;
  pad.write('mów');                       // something on the pad, no pause yet
  const cleared = pad.cleared;
  await c.dontKnow();
  let v = c.view();
  assert.equal(v.name, 'pad');
  assert.equal(v.card, 'result');
  assert.equal(v.dontKnow, true);
  assert.ok(v.q.answer);
  assert.equal(pad.cleared, cleared, 'the ink stays under the answer');
  await c.next();
  assert.equal(S(c).S[id].lr, 'w');
  assert.equal(lastLog(c).x.dk, 1);
  assert.equal(lastLog(c).x.pad, 1);
  assert.equal(pad.cleared, cleared + 1);
  v = c.view();
  assert.equal(v.card, 'question');
});

test('Nie wiem, then Popraw to write the answer: practice, still recorded as Nie wiem (wrong)', async () => {
  const t = await start();
  const {c} = t;
  const v0 = c.view(), id = v0.q.id;
  await c.dontKnow();
  await c.popraw();
  assert.equal(c.view().card, 'question');
  await writeAndPause(t, ans(v0));
  assert.equal(c.view().check.ok, true);
  await c.next();
  assert.equal(S(c).S[id].lr, 'w');
  assert.equal(lastLog(c).x.dk, 1);
  assert.equal(lastLog(c).x.tries, 2);
});

test('Nie wiem while a read is running: the late reading is dropped', async () => {
  const t = await start();
  const {c, rec} = t;
  rec.hold();
  t.pad.write(ans(c.view())); t.pad.pause(); await settle();
  await c.dontKnow();
  rec.release(); await settle();
  assert.equal(c.view().dontKnow, true, 'still the Nie wiem answer');
});

test('the recogniser fails: "could not read, write again" in the card, the pad stays; the pen starts again', async () => {
  const t = await start();
  const {c, pad, rec, shown, cards} = t;
  const id = c.view().q.id;
  rec.fail = {code: 'nomodel', message: 'The Polish model is not downloaded yet.'};
  await writeAndPause(t, 'mówię');
  let v = c.view();
  assert.equal(v.name, 'pad', 'still on the pad');
  assert.equal(v.card, 'readError');
  assert.equal(v.err.code, 'nomodel');
  assert.match(v.err.text, /not downloaded/);
  assert.equal(v.q.id, id, 'the question is still there');
  assert.equal(v.padActive, true);
  assert.deepEqual(shown, []);
  assert.equal(S(c).pending, null, 'not counted as an answer');
  assert.ok(S(c).diag.some(d => d.kind === 'readError' && d.source === 'pad'));
  const cleared = pad.cleared;
  rec.fail = null;
  pad.write(ans(c.view()));               // the pen comes down again: a clean pad (this stroke stays), the question card back
  assert.equal(pad.cleared, cleared + 1);
  assert.equal(c.view().card, 'question');
  pad.pause(); await settle();
  v = c.view();
  assert.equal(v.card, 'result');
  assert.equal(v.check.ok, true);
  assert.deepEqual(cards, ['pad:readError', 'pad:question', 'pad:result']);
});

test('nothing read (empty text) is a read error too, never a wrong answer', async () => {
  const t = await start();
  t.rec.read = '   ';
  await writeAndPause(t, 'x');
  assert.equal(t.c.view().card, 'readError');
  assert.equal(t.c.view().err.code, 'empty');
});

test('no recogniser wired: the read error says so', async () => {
  const t = await start({withRecognizer: false});
  await writeAndPause(t, 'x');
  assert.equal(t.c.view().card, 'readError');
  assert.equal(t.c.view().err.code, 'none');
});

test('the pen comes back while a read is running: that read is dropped, the next pause reads everything', async () => {
  const t = await start();
  const {c, pad, rec, cards} = t;
  const a = ans(c.view());
  rec.hold();
  pad.write(a.slice(0, 2)); pad.pause(); await settle();
  pad.write(a.slice(2));                  // pen down while the first read waits
  rec.release(); await settle();
  assert.equal(c.view().card, 'question', 'the stale read showed nothing');
  assert.ok(S(c).diag.some(d => d.kind === 'stale'));
  pad.pause(); await settle();
  assert.equal(c.view().card, 'result');
  assert.equal(c.view().given, a);
  assert.equal(c.view().check.ok, true);
  assert.deepEqual(cards, ['pad:result']);
});

test('a pause mid-sentence: a shorter wrong reading is held, writing on continues the answer', async () => {
  const t = await start();
  const {c, pad} = t;
  const v0 = await skipTo(c, q => nWords(q.answer) >= 2 && nWords(ans({q})) >= 2);
  t.cards.length = 0;
  const a = ans(v0), first = a.split(' ')[0];
  pad.write(first); pad.pause(); await settle();
  let v = c.view();
  assert.equal(v.card, 'hold', 'not a result yet');
  assert.equal(v.hold.given, first);
  assert.equal(S(c).pending, null);
  pad.write(a.slice(first.length));      // the rest of the sentence
  assert.equal(c.view().card, 'question');
  pad.pause(); await settle();
  v = c.view();
  assert.equal(v.card, 'result');
  assert.equal(v.check.ok, true);
  assert.equal(v.given, a);
});

test('a held reading: Sprawdź shows its result at once (no new read)', async () => {
  const t = await start();
  const {c, pad, rec} = t;
  const v0 = await skipTo(c, q => nWords(q.answer) >= 2 && nWords(ans({q})) >= 2);
  pad.write(ans(v0).split(' ')[0]); pad.pause(); await settle();
  assert.equal(c.view().card, 'hold');
  const reads = rec.calls.length;
  await c.padCheck();
  assert.equal(c.view().card, 'result');
  assert.equal(c.view().check.ok, false);
  assert.equal(rec.calls.length, reads);
  assert.equal(S(c).diag.filter(d => d.kind === 'check').pop().held, 1);
});

test('Sprawdź with nothing held asks the pad for its strokes (flush), which is never held back', async () => {
  const t = await start();
  const {c, pad} = t;
  const v0 = await skipTo(c, q => nWords(q.answer) >= 2 && nWords(ans({q})) >= 2);
  pad.write(ans(v0).split(' ')[0]);
  await c.padCheck(); await settle();
  assert.equal(pad.flushed, 1);
  assert.equal(c.view().card, 'result', 'a flush is a deliberate check');
});

test('why: opened over the pad, the pad is off meanwhile and the pen does not count as Popraw', async () => {
  const t = await start();
  const {c, pad} = t;
  await writeAndPause(t, 'zupełnie coś innego niż odpowiedź');
  c.toggleWhy();
  assert.equal(c.view().whyOpen, true);
  assert.equal(c.view().padActive, false);
  pad.hub.emitPenDown();
  assert.equal(c.view().card, 'result');
  c.toggleWhy();
  assert.equal(c.view().padActive, true);
});

test('round end and a new round on the pad', async () => {
  const t = await start();
  const {c, pad} = t;
  for (let i = 0; i < 100 && c.view().name === 'pad'; i++) {
    pad.write(ans(c.view())); pad.pause(); await settle();
    assert.equal(c.view().card, 'result');
    await c.next();
  }
  const v = c.view();
  assert.equal(v.name, 'roundEnd');
  assert.equal(v.right, v.total);
  const cleared = pad.cleared;
  await c.newRound();
  assert.equal(c.view().name, 'pad');
  assert.equal(c.view().card, 'question');
  assert.equal(pad.cleared, cleared + 1);
  assert.equal(S(c).S._r > 0 || core.endRound == null, true, 'the round was ended in the core');
});

test('ink on a round-end screen or in the menu is ignored', async () => {
  const t = await start();
  const {c, rec} = t;
  c.go('menu');
  await writeAndPause(t, 'x');
  assert.equal(rec.calls.length, 0);
  assert.equal(c.view().name, 'menu');
});

test('Więcej › Pisz w notatce: the page flow as before (and back to the pad)', async () => {
  const t = await start();
  const {c, page, shown} = t;
  assert.equal(c.view().input, undefined);
  c.go('menu');
  assert.equal(c.view().input, 'pad');
  await c.setInput('note');
  let v = c.view();
  assert.equal(v.name, 'question', 'the old question panel');
  await c.write();
  assert.deepEqual(shown, ['close']);
  page.write(ans(v));
  await c.check('page');
  assert.equal(c.view().name, 'result');
  assert.equal(c.view().check.ok, true);
  await c.next();
  await c.setInput('pad');
  v = c.view();
  assert.equal(v.name, 'pad');
  assert.equal(S(c).settings.input, 'pad');
});

test('the choice of pad or note is stored', async () => {
  const fs = memoryFs({persistent: true});
  const a = await start({fs});
  await a.c.setInput('note');
  const b = setup({fs}); await b.c.init();
  assert.equal(b.c.view().name, 'question');
});

test('closing the panel on the pad: no page snapshot, a running read is dropped', async () => {
  const t = await start();
  const {c, page, rec} = t;
  rec.hold();
  t.pad.write(ans(c.view())); t.pad.pause(); await settle();
  await c.onClosed();
  rec.release(); await settle();
  assert.equal(page.calls.includes('elements'), false, 'the note page is not read');
  assert.equal(c.view().card, 'question');
  assert.equal(S(c).pending, null);
});

test('onReady: firmware ink or not shows in Więcej and Diagnostyka', async () => {
  const t = await start();
  t.pad.ready(false);
  t.c.go('menu');
  assert.deepEqual({ready: t.c.view().padInfo.ready, firmware: t.c.view().padInfo.firmware}, {ready: true, firmware: false});
  assert.ok(S(t.c).diag.some(d => d.kind === 'pad' && d.firmware === false));
  await settle();
  assert.deepEqual(t.c.view().engines.order, ['sdk', 'mlkit']);
});

test('the hub: native events are unwrapped; commands without a view do nothing', () => {
  const h = createPadHub();
  const got = [];
  const off = h.onInk(e => got.push(e));
  h.emitInk({nativeEvent: {strokes: [], width: 1, height: 2, reason: 'flush'}});
  h.emitInk({strokes: [], width: 3, height: 4, reason: 'pause'});
  assert.deepEqual(got.map(e => e.width), [1, 3]);
  off(); h.emitInk({strokes: []});
  assert.equal(got.length, 2);
  assert.equal(h.clear(), false);
  let n = 0; h.attach({clear: () => { n++; }}); assert.equal(h.clear(), true); assert.equal(n, 1);
  h.attach(null); assert.equal(h.attached(), false);
});
