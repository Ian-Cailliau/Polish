'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fsn = require('fs'), path = require('path');
const {createUpdater, evaluate, verify} = require('../src/coreupdate');
const {createController} = require('../src/controller');
const {memoryFs} = require('../src/storage');
const {fakePage, clock} = require('./fakes');

const TEXT = fsn.readFileSync(path.join(__dirname, '../src/core/core.js'), 'utf8');
const bundled = evaluate(TEXT);
const real = !bundled.stub && /const VERSION='[^']+';/.test(TEXT);
/* the same core under another version: what a new build on GitHub Pages looks like */
const NEWV = 'test0newv1';
const NEW = TEXT.replace(/const VERSION='[^']+';/, `const VERSION='${NEWV}';`);
const BASE = 'https://pages.test/Polski/';

function server({manifest, text = NEW, status = 200}) {
  const hits = [];
  const http = async (method, url) => {
    hits.push(url.replace(/\?.*$/, ''));
    if (url.startsWith(BASE + 'dist/core.json')) return {status, text: JSON.stringify(manifest)};
    if (url.startsWith(BASE + 'dist/core.js')) return {status, text};
    return {status: 404, text: ''};
  };
  return {http, hits};
}
const mk = (o = {}) => ({version: NEWV, api: bundled.api, chars: NEW.length, ...o});

test('the bundled core loads through evaluate() and passes verify()', {skip: !real && 'stub core'}, () => {
  assert.equal(verify(bundled, {api: 1, version: bundled.version}), null);
  assert.match(verify({}, {}), /not a PolskiCore/);
  assert.match(verify(bundled, {api: 2}), /api/);
});

test('a newer core is fetched, tested, kept, and loaded again after a restart', {skip: !real && 'stub core'}, async () => {
  const fs = memoryFs({persistent: true});
  const {http, hits} = server({manifest: mk()});
  const u = createUpdater({http, fs, dir: '/plugin', bundled, base: BASE, now: clock()});
  const r = await u.check({force: true});
  assert.equal(r.status, 'new');
  assert.equal(r.core.version, NEWV);
  assert.deepEqual(hits, [BASE + 'dist/core.json', BASE + 'dist/core.js']);
  assert.equal(fs.files.get('/plugin/core-live.js'), NEW);
  assert.ok(!fs.files.has('/plugin/core-live.js.tmp'));
  /* a restart: a new updater finds the kept core */
  const kept = await createUpdater({http: null, fs, dir: '/plugin', bundled, base: BASE}).loadKept();
  assert.equal(kept.version, NEWV);
  assert.equal(typeof kept.core.check, 'function');
  /* the same version again: nothing downloaded */
  hits.length = 0;
  const again = await u.check({current: {version: NEWV}, force: true});
  assert.equal(again.status, 'same');
  assert.deepEqual(hits, [BASE + 'dist/core.json']);
  /* not more often than every 6 hours unless asked */
  assert.equal((await u.check({current: {version: NEWV}})).status, 'skip');
});

test('a cut-short or broken download is never kept', {skip: !real && 'stub core'}, async () => {
  for (const [text, why] of [[NEW.slice(0, 5000), /cut short/], [NEW.replace('lessons:LES_IN_APP.slice(),', 'lessons:LES_IN_APP.slice(),items:null,'), /does not work/]]) {
    const fs = memoryFs({persistent: true});
    const {http} = server({manifest: mk(why.source === 'cut short' ? {} : {chars: text.length}), text});
    const r = await createUpdater({http, fs, dir: '/plugin', bundled, base: BASE}).check({force: true});
    assert.equal(r.status, 'error');
    assert.match(r.msg, why);
    assert.ok(!fs.files.has('/plugin/core-live.js'));
  }
  /* a manifest that names another version than the file holds */
  const fs = memoryFs({persistent: true});
  const {http} = server({manifest: mk({version: 'other0001'})});
  const r = await createUpdater({http, fs, dir: '/plugin', bundled, base: BASE}).check({force: true});
  assert.equal(r.status, 'error');
  assert.ok(!fs.files.has('/plugin/core-live.js'));
});

test('a core for a newer plugin (another api) is left alone; a broken kept core is removed', {skip: !real && 'stub core'}, async () => {
  const fs = memoryFs({persistent: true});
  const {http, hits} = server({manifest: mk({api: 99})});
  const r = await createUpdater({http, fs, dir: '/plugin', bundled, base: BASE}).check({force: true});
  assert.equal(r.status, 'skip');
  assert.match(r.msg, /new plugin/);
  assert.deepEqual(hits, [BASE + 'dist/core.json']);
  await fs.writeFile('/plugin/core-live.js', 'this is not javascript (');
  await fs.writeFile('/plugin/core-live.json', JSON.stringify({version: NEWV, api: bundled.api}));
  const kept = await createUpdater({http: null, fs, dir: '/plugin', bundled, base: BASE}).loadKept();
  assert.ok(kept.error);
  assert.ok(!fs.files.has('/plugin/core-live.js') && !fs.files.has('/plugin/core-live.json'));
});

test('the controller swaps the new core in between rounds, never mid-question, and keeps the progress', {skip: !real && 'stub core'}, async () => {
  const fs = memoryFs({persistent: true});
  const {http} = server({manifest: mk()});
  const ui = {showPanel: async () => ({ok: true}), closePanel: async () => ({ok: true})};
  const c = createController({core: bundled, sdk: fakePage().sdk, ui, fs, dir: async () => '/plugin', http, now: clock(),
    info: {stub: false, version: bundled.version}, autoUpdate: true, updateBase: BASE,
    publicDirs: {exportDir: '/sd/EXPORT/Polski', importDirs: ['/sd/MyStyle/Polski']}});
  await c.init();
  await new Promise(r => setTimeout(r, 50));       // the background look runs after the first screen
  c.open();
  const before = c._session().state();
  assert.equal(c.view().name, 'question');
  /* found during a round: waits */
  assert.equal(c._core().version, bundled.version);
  assert.equal(c.view().status.corePending, NEWV);
  await c.newRound();
  assert.equal(c._core().version, NEWV);
  assert.equal(c.view().status.coreSource, 'live');
  assert.equal(c.view().status.corePending, null);
  assert.equal(c._session().state().dev, before.dev);
  assert.equal(c.view().name, 'question');
});
