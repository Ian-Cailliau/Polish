/**
 * <InkPad>: the writing pad with the Nomad's own fast pen ink (native view PolskiInkPad, android/…/pad/InkPadView.kt).
 * Contract: /home/claude/work/PAD-CONTRACT.md, part A.
 *
 * Props: active (firmware ink on inside the pad; off and the pen given back to the note when false), pauseMs (1200),
 *   penWidth (3, dp), style; inkArea 'view' (default: the firmware inks only inside the pad) | 'window' (sn-canvas's
 *   way: anywhere in the panel; for the probe, in case 'view' does not ink on the device).
 * Events: onReady({firmware, why?}) after each claim whose outcome changed (false: the view draws the strokes itself);
 *   onPenDown({strokesBefore, at}); onInk({strokes, width, height, reason, firmware, penUpAt, emittedAt}),
 *   see src/pad/ink.js for the shape.
 * Ref commands: clear() wipes the ink and the buffer (a stroke being written stays, so clear() inside onPenDown is
 *   "write again"); flush() sends onInk now if there are strokes.
 * The pen is only the pen: fingers never ink. Avoid re-rendering the screen on every onPenDown while the firmware
 * inks: a redraw that covers the pad paints over the ink of the stroke being written.
 * @format
 */
import React, {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {StyleSheet, Text, UIManager, View, findNodeHandle, requireNativeComponent} from 'react-native';
import {notePen} from '../device';

const {NATIVE_NAME, parseInk} = require('./ink');

let Native = null;
/* The native view, or null in a package built without native code (npm run build:js). */
function nativeView() {
  if (Native) return Native;
  let has = false;
  try {
    has = UIManager.hasViewManagerConfig ? UIManager.hasViewManagerConfig(NATIVE_NAME) : !!(UIManager.getViewManagerConfig && UIManager.getViewManagerConfig(NATIVE_NAME));
  } catch (e) { has = false; }
  if (has) Native = requireNativeComponent(NATIVE_NAME);
  return Native;
}

export const inkPadAvailable = () => !!nativeView();

const NO_NATIVE = 'no native pad in this package (built without native code)';

const InkPad = forwardRef(function InkPad({active = false, pauseMs = 1200, penWidth = 3, inkArea = 'view', style, onInk, onPenDown, onReady}, ref) {
  const node = useRef(null);
  const [pen, setPen] = useState(null);
  const N = nativeView();

  // The note's pen, read each time the pad turns on, so the pad can set it back as it gives the pen back.
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    notePen().then(p => { if (live && p) setPen(p); });
    return () => { live = false; };
  }, [active]);

  useImperativeHandle(ref, () => {
    const command = name => {
      const tag = findNodeHandle(node.current);
      if (tag != null) UIManager.dispatchViewManagerCommand(tag, name, []);
    };
    return {clear: () => command('clear'), flush: () => command('flush')};
  }, []);

  useEffect(() => { if (!N && onReady) onReady({firmware: false, why: NO_NATIVE}); }, [N]);

  if (!N) {
    return <View style={[style, s.missing]}><Text style={s.missingText}>Pisanie w panelu wymaga pełnej paczki (z kodem natywnym). {NO_NATIVE}.</Text></View>;
  }
  return (
    <N
      ref={node}
      style={style}
      active={!!active}
      pauseMs={pauseMs}
      penWidth={penWidth}
      inkArea={inkArea === 'window' ? 'window' : 'view'}
      notePen={pen}
      onInk={e => { const ink = parseInk(e && e.nativeEvent); if (ink && onInk) onInk(ink); }}
      onPenDown={e => { if (onPenDown) onPenDown((e && e.nativeEvent) || {}); }}
      onReady={e => {
        const b = (e && e.nativeEvent) || {};
        if (onReady) onReady(b.why ? {firmware: !!b.firmware, why: String(b.why)} : {firmware: !!b.firmware});
      }}
    />
  );
});

export default InkPad;

const s = StyleSheet.create({
  missing: {borderWidth: 2, borderStyle: 'dashed', borderColor: '#000000', alignItems: 'center', justifyContent: 'center', padding: 20},
  missingText: {fontSize: 18, lineHeight: 26, color: '#000000', textAlign: 'center'},
});
