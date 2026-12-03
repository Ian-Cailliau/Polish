'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core/core.js');
const {createSession, emptyState, cleanRead, view} = require('../src/session');
const {clock} = require('./fakes');

const fresh = (state) => createSession({core, now: clock(), state: state || emptyState('dev01')});
const questionId = s => s.screen().q.id;
const answerOf = id => view(core.item(id)).answer;

test('a round comes from PolskiCore.plan and shows the English cue, the person and the mode', () => {
  const s = fresh(); s.newRound();
  const sc = s.screen();
  assert.equal(sc.name, 'question');
  assert.ok(sc.q.prompt && sc.q.mode);
  assert.deepEqual(sc.marks.slice(0, 2), ['cur', 'todo']);
  assert.equal(sc.total, core.plan({}, Date.now()).length);
});

test('the reading is checked as written: no case folding or spelling help before the core', () => {
  assert.equal(cleanRead('  Mam\nsiostre  '), 'Mam siostre');
  assert.equal(cleanRead('Krakowe'), 'Krakowe');
});

test('right answer: result first, recorded only on Dalej', () => {
  const s = fresh(); s.newRound();
  const id = questionId(s);
  const r = s.submit(answerOf(id), {source: 'page'});
  assert.equal(r.check.ok, true);
  assert.equal(s.state().S[id], undefined, 'not recorded before Dalej');
  s.resolve('next');
  assert.equal(s.state().S[id].lr, 'r');
  assert.equal(s.state().marks[0], 'r');
  assert.notEqual(s.screen().q.id, id);
});

test('Źle odczytane: only for a near miss; counts as right and is logged', () => {
  const s = fresh(); s.newRound();
  const id = questionId(s), ans = answerOf(id);
  const near = ans.slice(0, -1) + (ans.endsWith('x') ? 'y' : 'x');           // one letter off
  const r = s.submit(near, {source: 'page'});
  assert.equal(r.check.ok, false);
  assert.equal(r.canMisread, true);
  s.resolve('misread');
  assert.equal(s.state().S[id].lr, 'r');
  assert.equal(s.state().misreads.length, 1);
  assert.equal(s.state().misreads[0].read, near);
  const ev = s.exportData().answers;
  const decoded = core.log.decode(ev).events.find(e => e.term === id);
  assert.equal(decoded.res, 'right');
  assert.equal(decoded.x.mr, 1);
  assert.equal(decoded.x.pen, 1);
});

test('a far-off answer gets no Źle odczytane, and asking for it anyway records wrong', () => {
  const s = fresh(); s.newRound();
  const id = questionId(s);
  const r = s.submit('zupełnie coś innego niż odpowiedź', {source: 'page'});
  assert.equal(r.canMisread, false);
  s.resolve('misread');
  assert.equal(s.state().S[id].lr, 'w');
  assert.equal(s.state().misreads.length, 0);
});

test('Nie wiem shows the answer and records wrong on Dalej', () => {
  const s = fresh(); s.newRound();
  const id = questionId(s);
  const r = s.dontKnow();
  assert.equal(r.dontKnow, true);
  assert.equal(r.canMisread, false);
  s.resolve('next');
  assert.equal(s.state().S[id].lr, 'w');
});

test('progress keyed by term id never breaks: unknown ids and _ keys pass through record, merge and export', () => {
  const S0 = {'qa:imie:ans': {b: 3, n: 5, w: 1, f: '2026-11-1', lr: 'r'}, 'zz:future-term': {b: 1, n: 1, w: 0}, _r: 7, _goal: {les: 4, set: 5}};
  const st = emptyState('dev01'); st.S = JSON.parse(JSON.stringify(S0));
  const s = fresh(st); s.newRound();
  const id = questionId(s); s.submit(answerOf(id)); s.resolve('next');
  const out = s.exportData().progress;
  for (const k of Object.keys(S0)) assert.deepEqual(out[k], S0[k], k + ' unchanged');
  s.mergeRemote({S: {'zz:another': {b: 2, n: 2, w: 0}}});
  const out2 = s.exportData().progress;
  assert.ok(out2['zz:another'] && out2['zz:future-term'] && out2['qa:imie:ans'] && out2[id]);
});

test('merging the gist copy never loses a term or an answer, and is idempotent', () => {
  const a = fresh(); a.newRound(); const ida = questionId(a); a.submit(answerOf(ida)); a.resolve('next');
  const b = fresh(emptyState('dev02')); b.newRound(); b.dontKnow(); b.resolve('next');
  const fromB = b.exportData();
  const r1 = a.mergeRemote({S: fromB.progress, answers: fromB.answers});
  assert.equal(r1.logChanged, true);
  const n = a.logCount();
  assert.equal(n, 2);
  const r2 = a.mergeRemote({S: fromB.progress, answers: fromB.answers});
  assert.equal(r2.logChanged, false);
  assert.equal(r2.progressChanged, false);
  assert.equal(a.logCount(), n);
});

test('a log from a newer app version is never written over; answers then go to supernote-answers', () => {
  const st = emptyState('dev01'); st.log = {v: 99, resetAt: 0, terms: [], e: []};
  const s = fresh(st); s.newRound();
  assert.equal(s.logFrozen(), true);
  s.submit('x'); s.resolve('next');
  assert.equal(s.exportData().answers, null);
  assert.equal(s.state().extra.length, 1);
  assert.deepEqual(s.snapshotState().log, {v: 99, resetAt: 0, terms: [], e: []});
  assert.equal(s.mergeRemote({answers: {v: 99, terms: [], e: []}}).remoteLogNewer, true);
});

test('a core without the log codec: answers kept in extra, merged by id', () => {
  const {log, ...noLog} = core;
  const s = createSession({core: noLog, now: clock(), state: emptyState('dev01')});
  s.newRound(); s.submit('x'); s.resolve('next');
  assert.equal(s.hasLogCodec, false);
  const ex = s.exportData();
  assert.equal(ex.answers, null);
  assert.equal(ex.extra.length, 1);
  assert.equal(s.mergeRemote({extra: ex.extra.concat([{id: 'other1', t: 1, term: 'x', ev: 'answer'}])}).extraAdded, 1);
});

test('round end after the last question, and a new round', () => {
  const s = fresh(); s.newRound();
  const total = s.screen().total;
  for (let i = 0; i < total; i++) { s.submit(answerOf(questionId(s))); s.resolve('next'); }
  const end = s.screen();
  assert.equal(end.name, 'roundEnd');
  assert.equal(end.right, total);
  s.newRound();
  assert.equal(s.screen().name, 'question');
});

test('state survives a save / load (JSON) mid-question and mid-result', () => {
  const s = fresh(); s.newRound(); const id = questionId(s);
  s.submit('Mam siostre');
  const saved = JSON.parse(JSON.stringify(s.snapshotState()));
  const t = fresh(saved);
  assert.equal(t.screen().name, 'result');
  assert.equal(t.screen().q.id, id);
  t.resolve('next');
  assert.equal(t.state().S[id].n, 1);
});
