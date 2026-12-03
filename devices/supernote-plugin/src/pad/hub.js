/* The bridge between the writing pad on screen (App.js mounts the PolskiInkPad view, part A) and the controller.
 * The controller gets the hub through deps (deps.pad), like the other device calls, so the whole pad loop runs in the
 * Node tests: they emit the pad's events on a hub and attach a fake view that records clear() / flush().
 *
 *   view side (App.js)        attach(ref) on mount, attach(null) on unmount; emitInk / emitPenDown / emitReady from the
 *                             InkPad's onInk / onPenDown / onReady props
 *   controller side           onInk(f) / onPenDown(f) / onReady(f) -> unsubscribe; clear(), flush(), attached()
 *
 * Events are taken as the contract (PAD-CONTRACT.md) gives them: onInk({strokes, width, height, reason}),
 * onPenDown(), onReady({firmware, why}). A native event wrapper ({nativeEvent: …}) is unwrapped, so the view may pass
 * either. Plain CommonJS, no React.
 */
'use strict';

function createPadHub() {
  let ref = null;
  const subs = {ink: new Set(), down: new Set(), ready: new Set()};
  const on = k => f => { subs[k].add(f); return () => subs[k].delete(f); };
  const fire = (k, e) => subs[k].forEach(f => { try { f(e); } catch (err) { /* a listener error must not break the pad */ } });
  const unwrap = e => (e && e.nativeEvent && typeof e.nativeEvent === 'object' ? e.nativeEvent : e) || {};
  const cmd = name => { try { if (ref && typeof ref[name] === 'function') { ref[name](); return true; } } catch (e) { /* view gone */ } return false; };
  return {
    attach(r) { ref = r || null; },
    attached: () => !!ref,
    emitInk: e => fire('ink', unwrap(e)),
    emitPenDown: e => fire('down', unwrap(e)),
    emitReady: e => fire('ready', unwrap(e)),
    onInk: on('ink'), onPenDown: on('down'), onReady: on('ready'),
    /* commands to the view: true when a view was there to take them */
    clear: () => cmd('clear'),
    flush: () => cmd('flush'),
  };
}

module.exports = {createPadHub};
