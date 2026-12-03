#!/usr/bin/env node
/* Sets versionCode (and versionName from package.json) in PluginConfig.json when VERSION_CODE is given. The device
 * refuses an update whose versionCode is not higher than the installed one ("The plugin version is too low"), so CI
 * passes 1000 + the run number. Without VERSION_CODE nothing changes (local builds keep the committed value). */
'use strict';
const fs = require('fs'), path = require('path');
const HERE = path.resolve(__dirname, '..');
const code = process.env.VERSION_CODE;
if (!code) { console.log('stamp-version: no VERSION_CODE, PluginConfig.json unchanged'); process.exit(0); }
if (!/^\d+$/.test(code)) { console.error('stamp-version: VERSION_CODE must be a whole number'); process.exit(1); }
const p = path.join(HERE, 'PluginConfig.json');
const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
cfg.versionCode = code;
cfg.versionName = require(path.join(HERE, 'package.json')).version;
fs.writeFileSync(p, JSON.stringify(cfg, null, 2) + '\n');
console.log(`stamp-version: ${cfg.versionName} (${cfg.versionCode})`);
