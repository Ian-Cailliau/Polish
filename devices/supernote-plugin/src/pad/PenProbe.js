/**
 * "Test pióra" (Więcej › Diagnostyka): the pen pad alone, to judge the ink on the Nomad before the pad flow exists.
 * Shows whether the firmware ink was claimed, counts strokes and onInk events, and times them: the bridge (native emit →
 * JS), pen-up → onInk (the pause plus the bridge), and pen-down → JS. Buttons switch the pad off and on (the pen must
 * go back to the note and come back), the ink area (the pad only / the whole panel) and the pen width.
 * The screen is updated once per onInk, never per stroke: a redraw while the pen writes would paint over its ink.
 * Its own little store, so App.js needs only a hook line and a button.
 * @format
 */
import React, {useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import InkPad, {inkPadAvailable} from './InkPad';

const {inkStats} = require('./ink');

let open = false;
const subs = new Set();
const tell = () => subs.forEach(f => f());
export function openPenProbe() { open = true; tell(); }
function closePenProbe() { open = false; tell(); }

/* App.js: `const probe = usePenProbeScreen(); if (probe) return probe;` */
export function usePenProbeScreen() {
  const [isOpen, setOpen] = useState(open);
  useEffect(() => {
    const f = () => setOpen(open);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  return isOpen ? <PenProbe onClose={closePenProbe} /> : null;
}

const WIDTHS = [2, 3, 4.5];

function Btn({label, onPress, primary}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[s.btn, primary ? s.btnPrimary : s.btnPlain]}>
      <Text style={[s.btnText, primary && s.btnTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

export default function PenProbe({onClose}) {
  const pad = useRef(null);
  const downs = useRef({n: 0, lastBridge: null});
  const [active, setActive] = useState(true);
  const [area, setArea] = useState('view');
  const [width, setWidth] = useState(3);
  const [ready, setReady] = useState(null);
  const [st, setSt] = useState({inks: 0, last: null, log: []});

  const onInk = ink => {
    const got = inkStats(ink, Date.now());
    const line = `${ink.reason} · ${got.strokes} kreski · ${got.points} pkt · most ${got.bridgeMs ?? '?'} ms · od podniesienia ${got.sincePenUpMs ?? '?'} ms · ${ink.firmware ? 'firmware' : 'software'}`;
    setSt(p => ({inks: p.inks + 1, last: {...got, pad: `${Math.round(ink.width)}×${Math.round(ink.height)}`}, log: [line, ...p.log].slice(0, 5)}));
  };
  const onPenDown = e => {
    downs.current.n += 1;
    if (typeof e.at === 'number') downs.current.lastBridge = Math.max(0, Date.now() - e.at);
  };
  const clear = () => { pad.current && pad.current.clear(); downs.current = {n: 0, lastBridge: null}; setSt({inks: 0, last: null, log: []}); };

  const fw = ready ? (ready.firmware ? 'TAK (firmware pióra)' : `NIE — rysuje sam (${ready.why || '?'})`) : inkPadAvailable() ? 'czekam…' : 'brak widoku natywnego';
  const L = st.last;
  return (
    <View style={s.page}>
      <View style={s.top}>
        <Text style={s.h1}>Test pióra</Text>
        <View style={{flex: 1}} />
        <Btn primary label="← Wróć" onPress={onClose} />
      </View>
      <View style={s.info}>
        <Text style={s.small}>Szybki atrament: {fw}</Text>
        <Text style={s.small}>
          onInk: {st.inks} · dotknięcia pióra: {downs.current.n}{downs.current.lastBridge != null ? ` (most ${downs.current.lastBridge} ms)` : ''}
          {L ? ` · kreski ${L.strokes}, punkty ${L.points}, pisanie ${L.writeMs} ms, pad ${L.pad} dp` : ''}
        </Text>
        {L ? <Text style={s.small}>Ostatnie onInk: most (natywne → JS) {L.bridgeMs ?? '?'} ms · od podniesienia pióra {L.sincePenUpMs ?? '?'} ms (z pauzą 1200 ms)</Text> : <Text style={s.small}>Pisz piórem w ramce. Po 1,2 s przerwy przychodzi onInk.</Text>}
        {st.log.map((l, i) => <Text key={i} style={s.mono} numberOfLines={1}>{l}</Text>)}
      </View>
      <View style={s.row}>
        <Btn label="Wyczyść" onPress={clear} />
        <Btn label="Wyślij teraz" onPress={() => pad.current && pad.current.flush()} />
        <Btn label={`Pióro: ${active ? 'wł.' : 'wył.'}`} onPress={() => setActive(a => !a)} />
        <Btn label={`Obszar: ${area === 'view' ? 'ramka' : 'cały panel'}`} onPress={() => setArea(a => (a === 'view' ? 'window' : 'view'))} />
        <Btn label={`Grubość ${width}`} onPress={() => setWidth(w => WIDTHS[(WIDTHS.indexOf(w) + 1) % WIDTHS.length])} />
      </View>
      {/* the border on a wrapper: RN draws borders on its own views only, not on a native one */}
      <View style={s.frame}>
        <InkPad ref={pad} style={s.pad} active={active} inkArea={area} penWidth={width} onInk={onInk} onPenDown={onPenDown} onReady={setReady} />
      </View>
    </View>
  );
}

const BLACK = '#000000', WHITE = '#FFFFFF';
const s = StyleSheet.create({
  page: {flex: 1, backgroundColor: WHITE, paddingHorizontal: 28, paddingTop: 20, paddingBottom: 20, gap: 14},
  top: {flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 54},
  h1: {fontFamily: 'serif', fontSize: 36, fontWeight: '700', color: BLACK},
  info: {borderWidth: 1, borderColor: BLACK, borderRadius: 10, padding: 12, gap: 4},
  small: {fontSize: 16, lineHeight: 22, color: BLACK},
  mono: {fontFamily: 'monospace', fontSize: 13, lineHeight: 18, color: BLACK},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 10},
  btn: {minHeight: 54, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14},
  btnPrimary: {backgroundColor: BLACK},
  btnPlain: {backgroundColor: WHITE, borderWidth: 2, borderColor: BLACK},
  btnText: {fontSize: 17, fontWeight: '700', color: BLACK, textAlign: 'center'},
  btnTextPrimary: {color: WHITE},
  frame: {flex: 1, borderWidth: 3, borderColor: BLACK, borderRadius: 10, padding: 3},
  pad: {flex: 1, backgroundColor: WHITE},
});
