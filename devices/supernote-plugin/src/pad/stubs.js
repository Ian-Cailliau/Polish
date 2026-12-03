/* STUBS for parts A and B of the writing pad, used ONLY until those parts are merged (see ./adapter.js, the one file
 * that imports this). They follow PAD-CONTRACT.md exactly, so the panel, the flow and the bundle work before then:
 *
 *   InkPad (part A stand-in)   a plain React Native view: draws the strokes itself as short line segments (slow on
 *                              e-ink: no firmware ink), reports onReady({firmware: false, why}), onPenDown(), and
 *                              onInk({strokes, width, height, reason}) after `pauseMs` without the pen, or on flush().
 *                              It cannot tell a pen from a finger (plain RN touches), so a finger inks here too.
 *   createRecognizer (part B)  has no engine: available() says so, recognize() throws a RecognizeError, so the panel
 *                              shows its "could not read" state (and offers "Pisz w notatce").
 */
import React, {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {PanResponder, View} from 'react-native';

export const IS_STUB = true;

/* ---------------- part A stand-in ---------------- */

export const InkPad = forwardRef(function InkPadStub({active = true, pauseMs = 1200, penWidth = 3, style, onInk, onPenDown, onReady}, ref) {
  const strokes = useRef([]);          // [{points: [{x, y, p, t}]}]
  const cur = useRef(null);
  const size = useRef({width: 0, height: 0});
  const timer = useRef(null);
  const [, setVer] = useState(0);
  const redraw = () => setVer(v => v + 1);
  const props = useRef({}); props.current = {active, pauseMs, onInk, onPenDown};

  const stopTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  const emit = reason => {
    stopTimer();
    if (!strokes.current.length || !props.current.onInk) return;
    props.current.onInk({strokes: strokes.current.map(s => ({points: s.points.slice()})), width: size.current.width, height: size.current.height, reason});
  };
  useImperativeHandle(ref, () => ({
    clear: () => { stopTimer(); strokes.current = []; cur.current = null; redraw(); },
    flush: () => emit('flush'),
  }), []);

  useEffect(() => { if (onReady) onReady({firmware: false, why: 'stub view (part A not merged yet)'}); return stopTimer; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!active) { stopTimer(); cur.current = null; } }, [active]);

  const pt = (e, t0) => {
    const n = e.nativeEvent;
    return {x: n.locationX, y: n.locationY, p: typeof n.force === 'number' && n.force > 0 ? Math.min(1, n.force) : 0.5, t: Date.now() - t0};
  };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !!props.current.active,
    onMoveShouldSetPanResponder: () => !!props.current.active,
    onPanResponderGrant: e => {
      stopTimer();
      const t0 = Date.now();
      cur.current = {t0, points: [pt(e, t0)]};
      strokes.current.push(cur.current);
      if (props.current.onPenDown) props.current.onPenDown();
      redraw();
    },
    onPanResponderMove: e => { if (cur.current) { cur.current.points.push(pt(e, cur.current.t0)); redraw(); } },
    onPanResponderRelease: () => {
      cur.current = null;
      stopTimer();
      timer.current = setTimeout(() => emit('pause'), props.current.pauseMs || 1200);
    },
    onPanResponderTerminate: () => { cur.current = null; },
  })).current;

  const segs = [];
  strokes.current.forEach((s, si) => {
    const P = s.points;
    if (P.length === 1) segs.push(<View key={si + ':0'} style={{position: 'absolute', left: P[0].x - penWidth / 2, top: P[0].y - penWidth / 2, width: penWidth, height: penWidth, backgroundColor: '#000'}} />);
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], dx = b.x - a.x, dy = b.y - a.y, len = Math.max(1, Math.hypot(dx, dy));
      segs.push(<View key={si + ':' + i} style={{position: 'absolute', left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - penWidth / 2, width: len, height: penWidth,
        backgroundColor: '#000', transform: [{rotate: Math.atan2(dy, dx) + 'rad'}]}} />);
    }
  });
  return (
    <View style={style} collapsable={false} onLayout={e => { size.current = {width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height}; }} {...responder.panHandlers}>
      <View style={{position: 'absolute', left: 0, top: 0, right: 0, bottom: 0}} pointerEvents="none">{segs}</View>
    </View>
  );
});

/* ---------------- part B stand-in ---------------- */

export class RecognizeError extends Error {
  constructor(code, message) { super(message); this.name = 'RecognizeError'; this.code = code; }
}

export function createRecognizer(/* deps */) {
  return {
    available: async () => ({sdk: false, mlkit: false, order: ['sdk', 'mlkit']}),
    recognize: async () => { throw new RecognizeError('stub', 'No handwriting engine in this build yet (part B not merged).'); },
  };
}
