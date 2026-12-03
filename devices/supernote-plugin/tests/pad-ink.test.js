'use strict';
/* Part A of the pad (PAD-CONTRACT.md): the onInk body, the note's pen, the probe's timing, and that the JS and the
 * native side agree on names (the Kotlin is only built in CI, so its names are checked from the source here). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {NATIVE_NAME, parseInk, inkStats, penOf} = require('../src/pad/ink');

const body = {
  strokes: [
    {t0: 0, points: [{x: 10.5, y: 20, p: 0.4, t: 0}, {x: 12, y: 21.25, p: 0.6, t: 8}, {x: 14, y: 23, p: 1.7, t: 16}]},
    {t0: 420, points: [{x: 30, y: 20, p: 0.5, t: 0}, {x: 31, y: 40, p: 0.5, t: 90}]},
  ],
  width: 640.5, height: 512, reason: 'pause', firmware: true, penUpAt: 1000, emittedAt: 2210,
};

test('onInk body: the contract shape, pressure clamped to 0–1', () => {
  const ink = parseInk(body);
  assert.equal(ink.strokes.length, 2);
  assert.deepEqual(ink.strokes[0].points[0], {x: 10.5, y: 20, p: 0.4, t: 0});
  assert.equal(ink.strokes[0].points[2].p, 1);
  assert.equal(ink.strokes[1].t0, 420);
  assert.equal(ink.width, 640.5);
  assert.equal(ink.height, 512);
  assert.equal(ink.reason, 'pause');
  assert.equal(ink.firmware, true);
});

test('onInk body: malformed points and empty strokes are dropped; nothing usable is null', () => {
  const ink = parseInk({strokes: [{points: [{x: 1, y: 2}, {x: 'a', y: 2}, null]}, {points: []}, null, {}], reason: 'flush'});
  assert.equal(ink.strokes.length, 1);
  assert.deepEqual(ink.strokes[0], {t0: 0, points: [{x: 1, y: 2, p: 0.5, t: 0}]});
  assert.equal(ink.reason, 'flush');
  assert.equal(ink.penUpAt, null);
  assert.equal(parseInk({strokes: []}), null);
  assert.equal(parseInk({strokes: [{points: [{x: NaN, y: 1}]}]}), null);
  assert.equal(parseInk(null), null);
  assert.equal(parseInk({}), null);
});

test('probe timing: bridge, since pen-up, writing time, counts', () => {
  const got = inkStats(parseInk(body), 2250);
  assert.deepEqual(got, {strokes: 2, points: 5, writeMs: 510, bridgeMs: 40, sincePenUpMs: 1250});
  const noTimes = inkStats(parseInk({...body, penUpAt: undefined, emittedAt: undefined}), 2250);
  assert.equal(noTimes.bridgeMs, null);
  assert.equal(noTimes.sincePenUpMs, null);
});

test("the note's pen from getPenInfo: envelope or bare, all three codes or null", () => {
  assert.deepEqual(penOf({success: true, result: {type: 14, width: 2400, color: 157, extra: 1}}), {type: 14, width: 2400, color: 157});
  assert.deepEqual(penOf({type: 1, width: 300, color: 0}), {type: 1, width: 300, color: 0});
  assert.equal(penOf({success: false, error: {code: 1}}), null);
  assert.equal(penOf({success: true, result: {type: 1, width: 300}}), null);
  assert.equal(penOf(null), null);
  assert.equal(penOf('x'), null);
});

const ROOT = path.join(__dirname, '..');
const KT = path.join(ROOT, 'android/app/src/main/java/com/polskisupernote');
const read = p => fs.readFileSync(path.join(KT, p), 'utf8');

test('native and JS agree: view name, props, events, commands', () => {
  const mgr = read('pad/InkPadViewManager.kt');
  assert.match(mgr, new RegExp(`const val NAME = "${NATIVE_NAME}"`));
  for (const prop of ['active', 'pauseMs', 'penWidth', 'inkArea', 'notePen']) assert.match(mgr, new RegExp(`@ReactProp\\(name = "${prop}"`), prop);
  for (const ev of ['onReady', 'onPenDown', 'onInk']) assert.match(mgr, new RegExp(`"registrationName" to "${ev}"`), ev);
  for (const cmd of ['clear', 'flush']) assert.match(mgr, new RegExp(`"${cmd}" ->`), cmd);
  const js = fs.readFileSync(path.join(ROOT, 'src/pad/InkPad.js'), 'utf8');
  for (const name of ['active=', 'pauseMs=', 'penWidth=', 'inkArea=', 'notePen=', 'onInk=', 'onPenDown=', 'onReady=', "command('clear')", "command('flush')"]) assert.ok(js.includes(name), name);
});

test('the pad package is registered on one line, the way buildPlugin.sh reads it into reactPackages', () => {
  const app = read('MainApplication.kt').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const adds = [...app.matchAll(/\badd\(\s*([A-Za-z0-9_.]+)\s*\(/g)].map(m => m[1]);
  assert.ok(adds.includes('com.polskisupernote.pad.InkPadPackage'), adds.join(', '));
  assert.match(read('pad/InkPadPackage.kt'), /class InkPadPackage : ReactPackage/);
  assert.match(read('pad/InkPadPackage.kt'), /listOf\(InkPadViewManager\(\)\)/);
});

test('the sn-canvas MIT notice travels with the ported code', () => {
  const notice = read('pad/SN-CANVAS-LICENSE.txt');
  assert.match(notice, /MIT License/);
  assert.match(notice, /Copyright \(c\) 2026 JRaghavan/);
  for (const f of ['FirmwareInk.kt', 'FirmwarePen.kt', 'InkPadView.kt', 'InkPadViewManager.kt']) assert.match(read('pad/' + f), /sn-canvas[\s\S]*MIT License/, f);
});
