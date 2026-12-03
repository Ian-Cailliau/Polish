/* What the plugin relies on from PolskiCore (DEVICES.md "Core API"). Runs against whatever scripts/prepare-core.js put in
 * src/core/core.js: the stub now, the real dist/core.js once it exists. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core/core.js');
const info = require('../src/core/info.json');
const {view} = require('../src/session');

test(`core API is complete (${info.stub ? 'stub' : 'real core'} ${info.version})`, () => {
  for (const k of ['items', 'item', 'check', 'plan', 'record', 'mergeS']) assert.equal(typeof core[k], 'function', k);
  assert.ok(core.version !== undefined);
});

test('every planned id is an item with an English prompt and an answer (what the panel shows)', () => {
  const ids = core.plan({}, Date.now());
  assert.ok(Array.isArray(ids) && ids.length > 0);
  for (const id of ids) {
    const v = view(core.item(id));
    assert.ok(v && v.prompt && v.answer, id);
    assert.ok(!/[ąćęłńóśźż]/i.test(v.prompt) || v.mode !== 'TŁUMACZENIE · NA POLSKI', `${id}: no Polish in an English cue`);
  }
});

test('check: {ok, near, verdict, why}; right for the answer, near for one letter off, not near when far', () => {
  const id = core.plan({}, Date.now())[0], a = view(core.item(id)).answer;
  const r = core.check(id, a);
  assert.equal(r.ok, true);
  for (const k of ['ok', 'near', 'verdict', 'why']) assert.ok(k in r, k);
  const bare = a.replace(/[.?!]+$/, '');
  const near = core.check(id, bare.slice(0, -1) + (bare.endsWith('x') ? 'y' : 'x'));
  assert.equal(near.ok, false);
  assert.equal(near.near, true, 'one letter off is near (Źle odczytane is offered)');
  assert.equal(core.check(id, 'qqqqqqqqqqqqqqqqqqqq').near, false);
});

test('check never "fixes" a deliberate mistake: a missing ogonek is not ok', () => {
  for (const it of core.items()) {
    const a = view(it).answer; if (!/[ąćęłńóśźż]/.test(a)) continue;
    const plain = a.replace(/[ąćęłńóśźż]/g, c => ({ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z'}[c]));
    assert.equal(core.check(it.id, plain).ok, false, `${it.id}: ${plain}`);
    return;
  }
});

test('record keeps every other term id and _ key; mergeS keeps ids from both sides', () => {
  const S = {'zz:keep': {b: 2, n: 4, w: 1}, _r: 3};
  const id = core.plan({}, Date.now())[0];
  const out = core.record(JSON.parse(JSON.stringify(S)), id, {res: 'right', ok: true, verdict: 'right', given: 'x'}) || S;
  assert.deepEqual(out['zz:keep'], S['zz:keep']);
  assert.equal(out._r, 3);
  assert.ok(out[id]);
  const m = core.mergeS({'a:1': {b: 1, n: 1, w: 0}}, {'b:2': {b: 1, n: 1, w: 0}});
  assert.ok(m['a:1'] && m['b:2']);
});
