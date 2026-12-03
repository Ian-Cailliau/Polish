#!/usr/bin/env node
/* Checks build/outputs/PolskiSupernote.snplg. buildPlugin.sh exits 0 even when its Gradle step fails, so without this a
 * package without react-native-fs (no saving on the device) could slip through.
 *   --js-only  accept a package without native code (scripts/build-js-only.js) */
'use strict';
const fs = require('fs'), path = require('path'), {execFileSync} = require('child_process');
const HERE = path.resolve(__dirname, '..');
const jsOnly = process.argv.includes('--js-only');
const name = require(path.join(HERE, 'package.json')).name;
const app = require(path.join(HERE, 'app.json'));
const pkg = path.join(HERE, 'build/outputs', name + '.snplg');
const fail = m => { console.error('verify-package: ' + m); process.exit(1); };
if (!fs.existsSync(pkg)) fail('no ' + path.relative(HERE, pkg));
const list = execFileSync('unzip', ['-Z1', pkg]).toString().split('\n').filter(Boolean);
const cfg = JSON.parse(execFileSync('unzip', ['-p', pkg, 'PluginConfig.json']).toString());
const need = ['PluginConfig.json', name + '.bundle'];
need.forEach(f => { if (!list.includes(f)) fail('missing ' + f); });
if (cfg.pluginKey !== app.name || cfg.pluginKey !== name) fail(`pluginKey ${cfg.pluginKey} must equal app.json name and package.json name (${app.name}, ${name})`);
if (cfg.jsMainPath !== 'index') fail('jsMainPath must be "index"');
if (!/^[a-z0-9]{16}$/.test(cfg.pluginID || '')) fail('pluginID must stay the committed 16-character id');
if (!cfg.iconPath || !list.includes(cfg.iconPath.replace(/^\//, ''))) fail('icon missing: ' + cfg.iconPath);
['INTERNET', 'FILE:READ', 'FILE:WRITE'].forEach(p => { if (!(cfg['uses-permissions'] || []).includes('plugin.permission.' + p)) fail('permission not declared: ' + p); });
if (process.env.VERSION_CODE && cfg.versionCode !== process.env.VERSION_CODE) fail(`versionCode ${cfg.versionCode}, expected ${process.env.VERSION_CODE}`);
const bundle = execFileSync('unzip', ['-p', pkg, name + '.bundle'], {maxBuffer: 64 << 20}).toString();
const info = JSON.parse(fs.readFileSync(path.join(HERE, 'src/core/info.json'), 'utf8'));
if (!bundle.includes(info.version)) fail('the bundle does not contain the prepared core (' + info.version + ')');
if (!jsOnly) {
  if (!list.includes('app.npk')) fail('no app.npk: the native build (react-native-fs) did not run. Needs the Android SDK + NDK (CI has them).');
  if (cfg.nativeCodePackage !== '/app.npk') fail('nativeCodePackage is not /app.npk');
  if (!(cfg.reactPackages || []).includes('com.rnfs.RNFSPackage')) fail('reactPackages lacks com.rnfs.RNFSPackage');
  if (!(cfg.reactPackages || []).includes('com.polskisupernote.pad.InkPadPackage')) fail('reactPackages lacks com.polskisupernote.pad.InkPadPackage (the pen pad)'); // PAD-INK
  // pad part B: the ML Kit recogniser's package, and what ML Kit costs in app.npk (size and native libraries)
  if (!(cfg.reactPackages || []).includes('com.polskisupernote.ink.PolskiInkRecognizerPackage')) fail('reactPackages lacks com.polskisupernote.ink.PolskiInkRecognizerPackage');
  const npk = execFileSync('unzip', ['-p', pkg, 'app.npk'], {maxBuffer: 256 << 20});
  const tmp = path.join(HERE, 'build', 'verify-app.npk');
  fs.writeFileSync(tmp, npk);
  const libs = execFileSync('unzip', ['-Z1', tmp]).toString().split('\n').filter(f => /^lib\/.*\.so$/.test(f));
  console.log(`verify-package: app.npk ${(npk.length / 1048576).toFixed(2)} MB · native libs: ${libs.map(f => path.basename(f)).join(', ') || 'none'}`);
  fs.unlinkSync(tmp);
}
console.log(`verify-package: OK ${path.relative(HERE, pkg)} · ${list.length} files · version ${cfg.versionName} (${cfg.versionCode}) · core ${info.stub ? 'STUB' : 'real'} ${info.version}${jsOnly ? ' · JS ONLY (no file storage)' : ' · native app.npk with react-native-fs'}`);
