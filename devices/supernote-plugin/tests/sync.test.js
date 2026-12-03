'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core/core.js');
const {createSession, emptyState, view} = require('../src/session');
const {syncGist} = require('../src/sync');
const {fakeGist, clock} = require('./fakes');

function played(dev, n = 1) {
  const s = createSession({core, now: clock(), state: emptyState(dev)}); s.newRound();
  for (let i = 0; i < n; i++) { const id = s.screen().q.id; s.submit(view(core.item(id)).answer); s.resolve('next'); }
  return s;
}

test('pull merges the gist (unknown ids kept), push sends only what changed', async () => {
  const webS = {'qa:imie:ans': {b: 2, n: 3, w: 0}, 'zz:later': {b: 1, n: 1, w: 0}, _scope: {kind: 'lessons', from: 3, to: 4, set: 9}};
  const web = played('web01');
  const G = fakeGist({files: {'progress.json': JSON.stringify(webS), 'answers.json': JSON.stringify(web.exportData().answers)}});
  const s = played('sn001');
  const r = await syncGist({http: G.http, token: 'tok', gistId: '', session: s, allowPush: true});
  assert.equal(r.gistId, 'g123');
  assert.deepEqual(r.pushed.sort(), ['answers.json', 'progress.json']);
  const P = JSON.parse(G.files['progress.json']);
  assert.deepEqual(P['qa:imie:ans'], webS['qa:imie:ans']);
  assert.deepEqual(P['zz:later'], webS['zz:later']);
  const A = core.log.decode(JSON.parse(G.files['answers.json']));
  assert.equal(A.events.length, 2, 'both devices\' answers');
  // nothing new: nothing written
  const again = await syncGist({http: G.http, token: 'tok', gistId: r.gistId, session: s, allowPush: true});
  assert.deepEqual(again.pushed, []);
  assert.equal(G.patches.length, 1);
});

test('the stub core never pushes (it would not know newer synced keys)', async () => {
  const G = fakeGist({files: {'progress.json': '{}'}});
  const s = played('sn001');
  const r = await syncGist({http: G.http, token: 'tok', gistId: 'g123', session: s, allowPush: false});
  assert.deepEqual(r.pushed, []);
  assert.ok(r.held.includes('progress.json'));
  assert.equal(G.patches.length, 0);
});

test('long files are read from raw_url', async () => {
  const web = played('web01', 3);
  const G = fakeGist({files: {'progress.json': JSON.stringify(web.exportData().progress), 'answers.json': JSON.stringify(web.exportData().answers)}, truncate: ['answers.json']});
  const s = createSession({core, now: clock(), state: emptyState('sn001')});
  await syncGist({http: G.http, token: 'tok', gistId: 'g123', session: s, allowPush: true});
  assert.equal(s.logCount(), 3);
  assert.ok(G.requests.some(x => x.includes('https://raw/answers.json')));
});

test('a gist log from a newer app version is left alone', async () => {
  const newer = JSON.stringify({v: 2, resetAt: 0, terms: [], e: []});
  const G = fakeGist({files: {'progress.json': '{}', 'answers.json': newer}});
  const s = played('sn001');
  const r = await syncGist({http: G.http, token: 'tok', gistId: 'g123', session: s, allowPush: true});
  assert.equal(r.pulled.remoteLogNewer, true);
  assert.equal(G.files['answers.json'], newer);
  assert.ok(r.pushed.includes('progress.json'));
});

test('a stale gist id is found again by its description; a bad token gives a clear message', async () => {
  const G = fakeGist({files: {'progress.json': '{}'}});
  const s = played('sn001');
  const r = await syncGist({http: G.http, token: 'tok', gistId: 'gone', session: s, allowPush: true});
  assert.equal(r.gistId, 'g123');
  await assert.rejects(syncGist({http: G.http, token: 'bad', gistId: 'g123', session: s, allowPush: true}), /token was not accepted/);
});

test('no Polski gist yet: says to sync the web app first (the plugin does not create one)', async () => {
  const http = async (m, url) => url.endsWith('per_page=100') ? {status: 200, text: '[]'} : {status: 404, text: '{}'};
  await assert.rejects(syncGist({http, token: 'tok', gistId: '', session: played('sn001'), allowPush: true}), /Sync once in the web app/);
});
