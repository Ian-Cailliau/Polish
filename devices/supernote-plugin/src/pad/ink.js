/* The pad's data, without React or the SDK (so the Node tests run it): the onInk body as the contract has it, the
 * note's pen as getPenInfo reports it, and the timing the probe screen shows.
 *
 * onInk body from the native view (InkPadViewManager.kt):
 *   {strokes: [{t0, points: [{x, y, p, t}]}], width, height, reason, firmware, penUpAt, emittedAt}
 *   x, y: dp of the pad, origin top-left; p: pressure 0–1; t: ms since the stroke's first point;
 *   t0: ms from the first stroke's pen-down to this stroke's (an addition to the contract, for engines that want one
 *   time line, such as ML Kit); penUpAt, emittedAt: wall-clock ms (Date.now() on the device). */
'use strict';

const NATIVE_NAME = 'PolskiInkPad';
const REASONS = ['pause', 'flush'];
const num = v => typeof v === 'number' && Number.isFinite(v);

/* The onInk body checked and in the contract's shape; null when it has no usable stroke. */
function parseInk(body) {
  if (!body || !Array.isArray(body.strokes)) return null;
  const strokes = [];
  for (const s of body.strokes) {
    if (!s || !Array.isArray(s.points)) continue;
    const points = [];
    for (const q of s.points) {
      if (!q || !num(q.x) || !num(q.y)) continue;
      points.push({x: q.x, y: q.y, p: num(q.p) ? Math.min(1, Math.max(0, q.p)) : 0.5, t: num(q.t) ? q.t : 0});
    }
    if (points.length) strokes.push({t0: num(s.t0) ? s.t0 : 0, points});
  }
  if (!strokes.length) return null;
  return {
    strokes,
    width: num(body.width) ? body.width : 0,
    height: num(body.height) ? body.height : 0,
    reason: REASONS.includes(body.reason) ? body.reason : 'pause',
    firmware: body.firmware === true,
    penUpAt: num(body.penUpAt) ? body.penUpAt : null,
    emittedAt: num(body.emittedAt) ? body.emittedAt : null,
  };
}

/* What the probe shows for one onInk received at `receivedAt` (Date.now()). */
function inkStats(ink, receivedAt) {
  const points = ink.strokes.reduce((n, s) => n + s.points.length, 0);
  const last = ink.strokes[ink.strokes.length - 1];
  const writeMs = last.t0 + last.points[last.points.length - 1].t;
  const ms = at => (at == null || !num(receivedAt) ? null : Math.max(0, Math.round(receivedAt - at)));
  return {strokes: ink.strokes.length, points, writeMs, bridgeMs: ms(ink.emittedAt), sincePenUpMs: ms(ink.penUpAt)};
}

/* The note's pen from PluginCommAPI.getPenInfo() ({success, result} or the bare object); null unless it has all three codes. */
function penOf(r) {
  const p = r && typeof r === 'object' && 'success' in r ? (r.success ? r.result : null) : r;
  if (!p || typeof p !== 'object') return null;
  return ['type', 'width', 'color'].every(k => num(p[k])) ? {type: p.type, width: p.width, color: p.color} : null;
}

module.exports = {NATIVE_NAME, parseInk, inkStats, penOf};
