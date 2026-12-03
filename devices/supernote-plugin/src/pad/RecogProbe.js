/**
 * Więcej › Diagnostyka › Test rozpoznawania: write a word, see what each recogniser reads and how fast.
 * Shows both engines' state (the Nomad's recognizeElements on elements the plugin builds; ML Kit Digital Ink pl),
 * downloads the ML Kit model on request, reads every answer with BOTH engines (no fallback) and says which one the
 * pad would use in the current order. A diagnostic screen: Papier rules, but no design approval needed.
 *
 * The pad is part A's InkPad (src/pad/InkPad.js) once it is merged; until then a stand-in that takes the pen as plain
 * touches (dots, slow: only for this probe). The require below is optional (Metro: allowOptionalDependencies).
 * @format
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {recognizer, mlkitInk, hasMlkitModule, hasDirectPointOp} from './recognize-device';

let InkPad = null;
try {
  const m = require('./InkPad');
  InkPad = (m && (m.default || m.InkPad || m.PolskiInkPad)) || null;
} catch (e) { InkPad = null; }

function Btn({label, onPress, primary, disabled}) {
  return (
    <Pressable accessibilityRole="button" onPress={disabled ? undefined : onPress}
      style={[s.btn, primary ? s.btnPrimary : s.btnPlain, disabled && s.btnOff]}>
      <Text style={[s.btnText, primary && s.btnTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

/* stand-in pad: pen or finger as touches, drawn as dots; Czytaj reads it */
const TouchPad = React.forwardRef(function TouchPad({onInk, onPenDown, style}, ref) {
  const [strokes, setStrokes] = useState([]);
  const cur = useRef(null), all = useRef([]), size = useRef({width: 0, height: 0}), lastDraw = useRef(0);
  const redraw = force => { const t = Date.now(); if (force || t - lastDraw.current > 120) { lastDraw.current = t; setStrokes(all.current.slice()); } };
  React.useImperativeHandle(ref, () => ({
    clear: () => { all.current = []; cur.current = null; setStrokes([]); },
    flush: () => { if (all.current.length) onInk({strokes: all.current.map(x => ({points: x.points})), ...size.current, reason: 'flush'}); },
  }));
  const point = (e, t0) => ({x: e.nativeEvent.locationX, y: e.nativeEvent.locationY, p: e.nativeEvent.force || 0.5, t: Math.max(0, (e.nativeEvent.timestamp || Date.now()) - t0)});
  return (
    <View style={[s.pad, style]} onLayout={e => { size.current = {width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height}; }}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
      onResponderGrant={e => { const t0 = e.nativeEvent.timestamp || Date.now(); cur.current = {t0, points: [point(e, t0)]}; all.current.push(cur.current); if (onPenDown) onPenDown(); redraw(true); }}
      onResponderMove={e => { const c = cur.current; if (!c) return; const p = point(e, c.t0), q = c.points[c.points.length - 1]; if (Math.abs(p.x - q.x) + Math.abs(p.y - q.y) >= 2) { c.points.push(p); redraw(false); } }}
      onResponderRelease={() => { cur.current = null; redraw(true); }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {strokes.map((st, i) => st.points.map((p, j) => <View key={i + ':' + j} style={[s.dot, {left: p.x - 1.5, top: p.y - 1.5}]} />))}
      </View>
      {strokes.length ? null : <Text pointerEvents="none" style={s.padHint}>Pad zastępczy (dotyk): napisz słowo, potem Czytaj. Part A's ink pad replaces it once merged.</Text>}
    </View>
  );
});

const show = r => (r.ok ? `„${r.text}”` : `✗ ${r.code}${r.why ? ': ' + r.why : ''}`);

function engineLine(av, engine) {
  if (!av) return '…';
  if (engine === 'sdk') return `${av.sdk ? 'on' : 'OFF'} · ${av.why.sdk}${hasDirectPointOp ? '' : ' · no direct point op: slow writes'}`;
  const st = av.mlkitStatus || {};
  const bits = [av.mlkit ? 'ready' : `model: ${st.model || 'n/a'}`];
  if (!hasMlkitModule) bits.push('native module missing in this build');
  if (st.why) bits.push(st.why);
  if (st.init) bits.push('init ' + st.init);
  if (st.gms != null) bits.push(st.gms ? 'Play services present' : 'no Play services');
  return bits.join(' · ');
}

export default function RecogProbe() {
  const [open, setOpen] = useState(false);
  const [av, setAv] = useState(null);
  const [busy, setBusy] = useState('');
  const [runs, setRuns] = useState([]);
  const [padInfo, setPadInfo] = useState(null);
  const [msg, setMsg] = useState('');
  const [recognPts, setRecognPts] = useState(() => recognizer.recognPoints());
  const pad = useRef(null);

  const refresh = useCallback(async () => {
    try { setAv(await recognizer.available()); } catch (e) { setMsg('available(): ' + String(e && e.message || e)); }
  }, []);
  useEffect(() => { if (open) refresh(); }, [open, refresh]);

  const onInk = useCallback(async ({strokes, width, height, reason}) => {
    if (!strokes || !strokes.length) return;
    setBusy('Czytam…');
    const size = {width, height}, out = {at: Date.now(), reason, strokes: strokes.length, points: strokes.reduce((n, x) => n + ((x.points && x.points.length) || 0), 0), res: {}};
    for (const engine of ['sdk', 'mlkit']) {
      try { const r = await recognizer.recognizeWith(engine, strokes, size); out.res[engine] = {ok: true, text: r.text, candidates: r.candidates, ms: r.ms}; }
      catch (e) { out.res[engine] = {ok: false, code: e.code, why: e.message, ms: e.tried && e.tried[0] ? e.tried[0].ms : null}; }
    }
    out.pick = recognizer.order().find(e => out.res[e] && out.res[e].ok) || null;
    setRuns(r => [out].concat(r).slice(0, 6));
    setBusy('');
    refresh();
  }, [refresh]);

  const download = async () => {
    if (!mlkitInk) { setMsg('ML Kit is not in this build.'); return; }
    setBusy('Pobieram model pl (Wi-Fi, ~20 MB)…');
    const t0 = Date.now();
    try { await mlkitInk.download(); setMsg(`Model pl pobrany w ${Math.round((Date.now() - t0) / 1000)} s.`); }
    catch (e) { setMsg(`Pobieranie nieudane: ${e && e.code ? e.code + ': ' : ''}${String(e && e.message || e)}`); }
    setBusy('');
    refresh();
  };

  const swap = () => { recognizer.setOrder(recognizer.order().slice().reverse()); refresh(); };

  if (!open) return <Btn label="Test rozpoznawania" onPress={() => { setOpen(true); setMsg(''); }} />;

  const Pad = InkPad || TouchPad;
  const last = runs[0];
  const st = av && av.mlkitStatus;
  return (
    <>
      <Btn label="Test rozpoznawania" onPress={() => {}} />
      <View style={s.overlay}>
        <View style={s.top}>
          <Text style={s.h1}>Test rozpoznawania</Text>
          <View style={{flex: 1}} />
          <Btn label="← Wróć" onPress={() => setOpen(false)} />
        </View>
        <View style={s.box}>
          <Text style={s.small}><Text style={s.b}>Nomad (recognizeElements):</Text> {engineLine(av, 'sdk')}</Text>
          <Text style={s.small}><Text style={s.b}>ML Kit (pl):</Text> {engineLine(av, 'mlkit')}</Text>
          <Text style={s.small}><Text style={s.b}>Kolejność:</Text> {(av ? av.order : recognizer.order()).join(' → ')} · <Text style={s.b}>Pad:</Text> {InkPad ? `InkPad${padInfo ? (padInfo.firmware ? ' (firmware ink)' : ` (own ink${padInfo.why ? ': ' + padInfo.why : ''})`) : ''}` : 'zastępczy (dotyk)'}</Text>
        </View>
        <View style={s.row}>
          <Btn label="Zamień kolejność" onPress={swap} disabled={!!busy} />
          {st && st.available && st.model !== 'ready' ? <Btn label="Pobierz model pl" onPress={download} disabled={!!busy} /> : null}
          <Btn label="Włącz Nomad znowu" onPress={() => { recognizer.reset(); refresh(); }} disabled={!!busy || !av || av.sdk} />
          <Btn label={`Punkty rozpoznania: ${recognPts ? 'tak' : 'nie'}`} onPress={() => setRecognPts(recognizer.setRecognPoints(!recognPts))} disabled={!!busy} />
        </View>
        <Pad ref={pad} active={open} pauseMs={1200} style={s.padArea} onInk={onInk} onPenDown={() => setMsg('')} onReady={setPadInfo} />
        <View style={s.row}>
          <Btn primary label="Czytaj teraz" onPress={() => pad.current && pad.current.flush && pad.current.flush()} disabled={!!busy} />
          <Btn label="Wyczyść" onPress={() => pad.current && pad.current.clear && pad.current.clear()} disabled={!!busy} />
        </View>
        {busy || msg ? <Text style={s.flash}>{busy || msg}</Text> : null}
        {last ? (
          <View style={s.box}>
            {['sdk', 'mlkit'].map(e => {
              const r = last.res[e] || {};
              return (
                <Text key={e} style={s.result} numberOfLines={2}>
                  <Text style={s.b}>{e === 'sdk' ? 'Nomad' : 'ML Kit'}</Text> {show(r)}{r.ms != null ? `  ${r.ms} ms` : ''}
                  {r.ok && r.candidates && r.candidates.length > 1 ? `  (też: ${r.candidates.slice(1, 5).join(', ')})` : ''}
                </Text>
              );
            })}
            <Text style={s.small}>W kolejności: {last.pick ? (last.pick === 'sdk' ? 'Nomad' : 'ML Kit') : 'nic nie odczytano'} · {last.strokes} kresek, {last.points} punktów · {last.reason}</Text>
          </View>
        ) : null}
        {runs.slice(1).map((r, i) => (
          <Text key={i} style={s.mono} numberOfLines={1}>
            {['sdk', 'mlkit'].map(e => { const x = r.res[e] || {}; return `${e} ${x.ok ? x.text : '✗' + x.code} ${x.ms != null ? x.ms + 'ms' : ''}`; }).join(' | ')}
          </Text>
        ))}
      </View>
    </>
  );
}

const BLACK = '#000000', WHITE = '#FFFFFF';
const s = StyleSheet.create({
  overlay: {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 10, elevation: 10, backgroundColor: WHITE, paddingHorizontal: 28, paddingTop: 20, paddingBottom: 20, gap: 12},
  top: {flexDirection: 'row', alignItems: 'center', gap: 12},
  h1: {fontFamily: 'serif', fontSize: 30, fontWeight: '700', color: BLACK},
  box: {borderWidth: 1, borderColor: BLACK, borderRadius: 10, padding: 12, gap: 4},
  row: {flexDirection: 'row', gap: 12, flexWrap: 'wrap'},
  btn: {minHeight: 54, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16},
  btnPrimary: {backgroundColor: BLACK},
  btnPlain: {backgroundColor: WHITE, borderWidth: 2, borderColor: BLACK},
  btnOff: {borderStyle: 'dashed'},
  btnText: {fontSize: 18, fontWeight: '700', color: BLACK, textAlign: 'center'},
  btnTextPrimary: {color: WHITE},
  padArea: {flex: 1, minHeight: 240},
  pad: {borderWidth: 2, borderColor: BLACK, borderRadius: 10, backgroundColor: WHITE, overflow: 'hidden'},
  padHint: {position: 'absolute', left: 16, right: 16, top: 16, fontSize: 16, color: BLACK},
  dot: {position: 'absolute', width: 3, height: 3, backgroundColor: BLACK},
  b: {fontWeight: '700'},
  small: {fontSize: 16, lineHeight: 22, color: BLACK},
  result: {fontSize: 22, lineHeight: 30, color: BLACK},
  flash: {fontSize: 17, color: BLACK, borderLeftWidth: 6, borderColor: BLACK, paddingLeft: 12},
  mono: {fontFamily: 'monospace', fontSize: 14, lineHeight: 19, color: BLACK},
});
