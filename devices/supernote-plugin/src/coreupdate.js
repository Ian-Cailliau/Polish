/* The core updates itself over Wi-Fi, so new lessons, fixes and explanations reach the Nomad without reinstalling the
 * plugin. Only the core (dist/core.js: the terms, the checking and the explanations) is updated this way; the plugin's
 * own screens still come with a new .snplg.
 *
 *   check   fetch BASE/dist/core.json (version, api, length); when the version differs from the core in use and the
 *           api is the one this plugin speaks, fetch BASE/dist/core.js, load it, test it (it must answer items(),
 *           item() and check() on a real term and report the version the manifest named), then keep it as
 *           core-live.js + core-live.json in the plugin folder (written as .tmp first, then moved).
 *   load    at start the bundled core runs at once; the kept core is loaded after that, tested the same way, and
 *           swapped in at the next round. A kept core that fails to load is deleted, so the bundled core stays.
 *
 * `evaluate` turns the UMD text into the module (new Function; the plugin runtime compiles it from source, which takes
 * a moment on the Nomad, so it never blocks the first screen).
 */
'use strict';

const BASE = 'https://ian-cailliau.github.io/Polish/';
const LIVE = 'core-live.js', META = 'core-live.json';
const EVERY_MS = 6 * 3600 * 1000;

function evaluate(text) {
  const module = {exports: {}};
  // eslint-disable-next-line no-new-func
  const f = new Function('module', 'exports', 'define', String(text));
  f.call(undefined, module, module.exports, undefined);
  return module.exports;
}

/* a core is usable when it has the API and answers on a real term */
function verify(core, {api, version} = {}) {
  const need = ['items', 'item', 'check', 'plan', 'record', 'mergeS'];
  if (!core || need.some(k => typeof core[k] !== 'function')) return 'not a PolskiCore';
  if (api != null && core.api !== api) return `api ${core.api}, the plugin speaks ${api}`;
  if (version != null && String(core.version) !== String(version)) return `version ${core.version}, expected ${version}`;
  const items = core.items() || [];
  if (!items.length) return 'no terms';
  const it = items.find(x => x && x.id && !x.drillOnly) || items[0];
  const q = core.item(it.id, {seed: 7});
  if (!q || !q.id) return 'item() gave nothing';
  const r = core.check(q, String(q.answer == null ? '' : q.answer));
  if (!r || !r.verdict) return 'check() gave nothing';
  return null;
}

function createUpdater({http, fs, dir, bundled, now = Date.now, base = BASE, perm = async () => true}) {
  const api = bundled.api != null ? bundled.api : 1;
  let lastCheck = 0;
  const path = name => dir + '/' + name;

  async function readMeta() {
    try { if (!(await fs.exists(path(META)))) return null; return JSON.parse(await fs.readFile(path(META), 'utf8')); } catch (e) { return null; }
  }

  /* the kept core, if there is one that is not the bundled one and still works; else null */
  async function loadKept() {
    const meta = await readMeta();
    if (!meta || meta.api !== api || String(meta.version) === String(bundled.version)) return null;
    const t0 = now();
    try {
      const text = await fs.readFile(path(LIVE), 'utf8');
      if (meta.chars && text.length !== meta.chars) throw new Error('the kept file is cut short');
      const core = evaluate(text);
      const bad = verify(core, {api, version: meta.version});
      if (bad) throw new Error(bad);
      return {core, version: String(core.version), at: meta.at, ms: now() - t0};
    } catch (e) {
      await fs.unlink(path(LIVE)).catch(() => {}); await fs.unlink(path(META)).catch(() => {});
      return {error: String(e && e.message || e)};
    }
  }

  /* looks for a newer core; returns {status: 'new' | 'same' | 'skip' | 'error', version, core?, msg} */
  async function check({current, force = false} = {}) {
    if (!http) return {status: 'skip', msg: 'no network here'};
    if (!force && now() - lastCheck < EVERY_MS) return {status: 'skip', msg: 'checked recently'};
    if (!(await perm('INTERNET'))) return {status: 'skip', msg: 'no network permission'};
    lastCheck = now();
    const bust = '?t=' + now();
    try {
      const m = await http('GET', base + 'dist/core.json' + bust, {timeout: 15000});
      if (m.status !== 200) throw new Error('core.json: HTTP ' + m.status);
      const meta = JSON.parse(m.text);
      const inUse = String(current && current.version || bundled.version);
      if (meta.api !== api) return {status: 'skip', version: meta.version, msg: `the new core needs a new plugin (api ${meta.api})`};
      if (String(meta.version) === inUse) return {status: 'same', version: inUse, msg: 'up to date'};
      const r = await http('GET', base + 'dist/core.js' + bust, {timeout: 120000});
      if (r.status !== 200) throw new Error('core.js: HTTP ' + r.status);
      if (meta.chars && r.text.length !== meta.chars) throw new Error(`core.js came in cut short (${r.text.length} of ${meta.chars})`);
      const core = evaluate(r.text);
      const bad = verify(core, {api, version: meta.version});
      if (bad) throw new Error('the new core does not work: ' + bad);
      await fs.mkdir(dir).catch(() => {});
      await fs.writeFile(path(LIVE + '.tmp'), r.text, 'utf8');
      if (await fs.exists(path(LIVE))) await fs.unlink(path(LIVE));
      await fs.moveFile(path(LIVE + '.tmp'), path(LIVE));
      await fs.writeFile(path(META), JSON.stringify({version: String(meta.version), api, chars: r.text.length, at: now()}), 'utf8');
      return {status: 'new', version: String(meta.version), core, msg: 'new content: ' + meta.version};
    } catch (e) {
      return {status: 'error', msg: String(e && e.message || e)};
    }
  }

  /* back to the core that came with the plugin */
  async function forget() { await fs.unlink(path(LIVE)).catch(() => {}); await fs.unlink(path(META)).catch(() => {}); }

  return {loadKept, check, forget};
}

module.exports = {createUpdater, evaluate, verify, BASE, EVERY_MS};
