#!/usr/bin/env node
/* Puts the shared core where the plugin imports it (src/core/core.js):
 *   1. $POLSKI_CORE, if set (CI points it at the core that src/build.py just emitted),
 *   2. the repo's dist/core.js (emitted by src/build.py, see DEVICES.md "Core API"),
 *   3. otherwise core-stub.js (a few real lesson 3-4 terms, same API).
 * Then loads it in Node and checks the API, so a broken core fails the build here and not on the device. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const HERE = path.resolve(__dirname, '..');
const candidates = [process.env.POLSKI_CORE, path.resolve(HERE, '../../dist/core.js')].filter(Boolean);
let src = candidates.find(p => fs.existsSync(p));
const stub = !src;
if (stub) src = path.join(HERE, 'core-stub.js');
const outDir = path.join(HERE, 'src/core');
fs.mkdirSync(outDir, {recursive: true});
const text = fs.readFileSync(src, 'utf8');
fs.writeFileSync(path.join(outDir, 'core.js'), text);

delete require.cache[path.join(outDir, 'core.js')];
const core = require(path.join(outDir, 'core.js'));
const need = ['items', 'item', 'check', 'plan', 'record', 'mergeS'];
const missing = need.filter(k => typeof core[k] !== 'function');
if (missing.length) {
  console.error(`prepare-core: ${src} has no ${missing.join(', ')} (Core API in DEVICES.md)`);
  process.exit(1);
}
const info = {
  source: stub ? 'core-stub.js' : path.relative(HERE, src),
  stub: stub || !!core.stub,
  version: String(core.version || ''),
  sha256: crypto.createHash('sha256').update(text).digest('hex').slice(0, 12),
  logCodec: !!(core.log && typeof core.log.encode === 'function' && typeof core.log.decode === 'function' && typeof core.log.merge === 'function'),
  items: (core.items() || []).length,
};
fs.writeFileSync(path.join(outDir, 'info.json'), JSON.stringify(info, null, 2) + '\n');

/* build info shown in the panel (Więcej): version from PluginConfig.json, the commit if git is there */
const cfg = JSON.parse(fs.readFileSync(path.join(HERE, 'PluginConfig.json'), 'utf8'));
let sha = process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 7) : '';
if (!sha) { try { sha = require('child_process').execSync('git rev-parse --short HEAD', {cwd: HERE, stdio: ['ignore', 'pipe', 'ignore']}).toString().trim(); } catch (e) { sha = ''; } }
fs.writeFileSync(path.join(outDir, 'build.json'), JSON.stringify({versionName: cfg.versionName, versionCode: cfg.versionCode, sha, builtAt: new Date().toISOString().slice(0, 16) + 'Z'}, null, 2) + '\n');
console.log(`prepare-core: ${info.stub ? 'STUB' : 'real core'} from ${info.source} (version ${info.version}, ${info.items} items, log codec ${info.logCodec ? 'yes' : 'no'})`);
