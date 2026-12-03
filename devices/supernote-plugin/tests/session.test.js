'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core/core.js');
const {createSession, emptyState, cleanRead, view, askable} = require('../src/session');
const {clock, rightAnswer, codecOf} = require('./fakes');

const fresh = (state) => createSession({core, now: clock(), state: state || emptyState('dev01')});
const questionId = s => s.screen().q.id;
/* an accepted answer for the question the session shows now */
const answerNow = s => rightAnswer(core, s.screen().q);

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
  const r = s.submit(answerNow(s), {source: 'page'});
  assert.equal(r.check.ok, true);
  assert.equal(s.state().S[id], undefined, 'not recorded before Dalej');
  s.resolve('next');
  assert.equal(s.state().S[id].lr, 'r');
  assert.equal(s.state().marks[0], 'r');
  assert.notEqual(s.screen().q.id, id);
});

test('Źle odczytane: only for a near miss; counts as right and is logged', () => {
  const s = fresh(); s.newRound();
  const id = questionId(s), ans = answerNow(s).replace(/[.?!]+$/, '');
  const near = ans.slice(0, -1) + (ans.endsWith('x') ? 'y' : 'x');           // one letter off
  const r = s.submit(near, {source: 'page'});
  assert.equal(r.check.ok, false);
  assert.equal(r.canMisread, true);
  s.resolve('misread');
  assert.equal(s.state().S[id].lr, 'r');
  assert.equal(s.state().misreads.length, 1);
  assert.equal(s.state().misreads[0].read, near);
  const ev = s.exportData().answers;
  const decoded = codecOf(core).decode(ev).events.find(e => e.term === id);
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
  const id = questionId(s); s.submit(answerNow(s)); s.resolve('next');
  const out = s.exportData().progress;
  for (const k of Object.keys(S0)) assert.deepEqual(out[k], S0[k], k + ' unchanged');
  s.mergeRemote({S: {'zz:another': {b: 2, n: 2, w: 0}}});
  const out2 = s.exportData().progress;
  assert.ok(out2['zz:another'] && out2['zz:future-term'] && out2['qa:imie:ans'] && out2[id]);
});

test('merging the gist copy never loses a term or an answer, and is idempotent', () => {
  const a = fresh(); a.newRound(); const ida = questionId(a); a.submit(answerNow(a)); a.resolve('next');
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
  const {log, engine, ...noLog} = core;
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
  for (let i = 0; i < total; i++) { s.submit(answerNow(s)); s.resolve('next'); }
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

test('the mode line follows the app (a Polish question to answer in Polish is Rozmowa, not Tłumaczenie)', () => {
  assert.equal(view({id: 'qa:imie:ans', input: 'write', prompt: 'Jak ma pan / pani na imię?', answer: 'For example: Mam na imię Jan.'}).mode, 'ROZMOWA · PEŁNYM ZDANIEM');
  assert.equal(view({id: 'qa:ma:form', input: 'write', prompt: 'Jak się masz?', answer: 'Jak się pani ma?'}).mode, 'PRZEKSZTAŁCENIE · NA PANI');
  assert.equal(view({id: 'v:mówić:0', input: 'write', prompt: 'I speak', answer: 'mówię'}).mode, 'KONIUGACJA');
  assert.equal(view({id: 'cl:13', input: 'write', prompt: 'Hello', answer: 'Dzień dobry.'}).mode, 'TŁUMACZENIE · NA POLSKI');
  assert.equal(view({id: 'x', mode: 'Koniugacja', prompt: 'I speak', answer: 'mówię'}).mode, 'KONIUGACJA');   // the stub's field
});

test('only questions answered by writing Polish are asked (no choosing, tables or Polish → English cards)', () => {
  assert.equal(askable({id: 'dz:rz', input: 'choose', prompt: 'kole___anka'}), false);
  assert.equal(askable({id: 'x:t', input: 'table', prompt: 'Odmień'}), false);
  assert.equal(askable({id: 'x:r', input: 'reveal', prompt: 'dom'}), false);
  assert.equal(askable({id: 'x:m', input: 'write', eyebrow: 'What does it mean?', prompt: 'dom'}), false);
  assert.equal(askable({id: 'ab:np', input: 'write', eyebrow: 'Skróty', prompt: 'np.'}), true);
  assert.equal(askable({id: 'cl:13', input: 'write', prompt: 'Hello'}), true);
  const s = fresh(); s.newRound();
  for (let i = 0; i < s.state().queue.length; i++) {
    const it = core.item(s.state().queue[i], {seed: s.state().seeds[i]});
    assert.ok(it.input == null || it.input === 'write', it.id);
  }
});

test('the question checked is the variant that was shown (same seed), even after another item() call or a restart', () => {
  const s = fresh(); s.newRound();
  const q = s.screen().q, a = rightAnswer(core, q);
  for (let k = 0; k < 5; k++) core.item(q.id, {seed: 1000 + k});     // other variants drawn in between
  const saved = JSON.parse(JSON.stringify(s.snapshotState()));
  const t = fresh(saved);
  assert.equal(t.screen().q.prompt, q.prompt);
  assert.equal(t.submit(a).check.ok, true);
});

test('record gets what check() returned: an ogonek slip is accent (no level change), and is offered as a misread', () => {
  const s = fresh(); s.newRound();
  let q = s.screen().q;
  for (let i = 0; i < 40 && !/[ąćęłńóśźż]/.test(rightAnswer(core, q)); i++) { s.submit(rightAnswer(core, q)); s.resolve('next'); q = s.screen().q; if (!q) break; }
  if (!q || !/[ąćęłńóśźż]/.test(rightAnswer(core, q))) return;           // nothing with an ogonek in this round
  const plain = rightAnswer(core, q).replace(/[ąćęłńóśźż]/g, c => ({ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z'}[c]));
  const r = s.submit(plain);
  assert.equal(r.check.verdict, 'accent');
  assert.equal(r.canMisread, true);
  s.resolve('next');
  const ev = codecOf(core).decode(s.exportData().answers).events.find(e => e.term === q.id);
  assert.equal(ev.res, 'accent');
  assert.equal(s.state().marks[s.state().qi - 1], 'a');
});

test('pen answers go into the app\'s own answer log (answers.json), with the misread mark', () => {
  const s = fresh(); s.newRound();
  const id = questionId(s); s.submit(answerNow(s)); s.resolve('next');
  const wire = s.exportData().answers;
  assert.ok(wire && Array.isArray(wire.e) && Array.isArray(wire.terms), 'the wire form of answers.json');
  const ev = codecOf(core).decode(wire).events[0];
  assert.deepEqual([ev.term, ev.ev, ev.kind, ev.res, ev.mode, ev.att, ev.x.pen], [id, 'answer', 'type', 'right', 'learn', 1, 1]);
  assert.equal(s.state().extra.length, 0, 'nothing in supernote-answers.json when the log codec is there');
});

test('a finished round moves the core\'s round counter on (endRound), once', {skip: typeof core.endRound !== 'function' && 'this core has no endRound'}, () => {
  const s = fresh(); s.newRound();
  const r0 = s.state().S._r || 0, total = s.screen().total;
  for (let i = 0; i < total; i++) { s.submit(answerNow(s)); s.resolve('next'); }
  assert.equal(s.state().S._r, r0 + 1);
  assert.deepEqual(s.state().S._acc, {ok: total, n: total});
  s.resolve('next');
  assert.equal(s.state().S._r, r0 + 1);
});

test('merging the gist copy keeps the synced settings the app adds (_scope, _cal, _exk)', {skip: !!core.stub && 'the stub mergeS predates them (the stub never pushes)'}, () => {
  const s = fresh(); s.newRound(); s.submit(answerNow(s)); s.resolve('next');
  const remote = {_scope: {kind: 'lessons', from: 1, to: 3, set: 5}, _cal: {events: {e1: {kind: 'test', date: '2026-12-14', set: 4}}}, _exk: {k: 'secret', set: 3}};
  s.mergeRemote({S: remote});
  const out = s.exportData().progress;
  assert.deepEqual(out._scope, remote._scope);
  assert.deepEqual(out._cal, remote._cal);
  assert.deepEqual(out._exk, remote._exk);
});
