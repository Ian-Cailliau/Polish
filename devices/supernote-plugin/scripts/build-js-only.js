#!/usr/bin/env node
/* The same package as buildPlugin.sh, without its native step: bundle -> build/generated (+ PluginConfig.json, icon)
 * -> zip -> build/outputs/PolskiSupernote.snplg. For machines without the Android SDK (this sandbox).
 * Such a package has NO react-native-fs: the plugin then keeps its state only in memory (the panel says so) and is
 * only good for trying the read -> check loop. The real package comes from `npm run build` (CI). */
'use strict';
const fs = require('fs'), path = require('path'), {execFileSync} = require('child_process');
const HERE = path.resolve(__dirname, '..');
const name = require(path.join(HERE, 'package.json')).name;
const gen = path.join(HERE, 'build/generated'), out = path.join(HERE, 'build/outputs');
fs.mkdirSync(gen, {recursive: true}); fs.mkdirSync(out, {recursive: true});
execFileSync('npx', ['react-native', 'bundle', '--entry-file', 'index.js', '--bundle-output', path.join(gen, name + '.bundle'),
  '--platform', 'android', '--assets-dest', gen, '--dev', 'false'], {cwd: HERE, stdio: 'inherit', env: {...process.env, CI: '1'}});
const cfg = JSON.parse(fs.readFileSync(path.join(HERE, 'PluginConfig.json'), 'utf8'));
if (cfg.iconPath) { const icon = path.join(HERE, cfg.iconPath); fs.copyFileSync(icon, path.join(gen, path.basename(icon))); cfg.iconPath = '/' + path.basename(icon); }
fs.writeFileSync(path.join(gen, 'PluginConfig.json'), JSON.stringify(cfg, null, 2));
const zip = path.join(out, name + '.snplg');
if (fs.existsSync(zip)) fs.unlinkSync(zip);
execFileSync('zip', ['-r', '-q', zip, '.'], {cwd: gen, stdio: 'inherit'});
console.log('build-js-only: ' + path.relative(HERE, zip) + ' (no native code: state is NOT kept on the device)');
