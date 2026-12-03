/**
 * The plugin panel. Papier rules (DEVICES.md): black on white, no colour, no animation, one redraw per change, prompts
 * 36 px, body 17–19 px, targets ≥ 54 px. Question and result follow the Nomad artboards on the design canvas
 * (Question, Result).
 * The pad (default): the question card on top, the writing pad under it, a slim bottom bar. The card slot has one fixed
 * height, so the result replaces the question in place with no layout jump, and the pad stays mounted (its ink stays
 * under the result). The page flow (write on the NOTE page) is the fallback: Więcej › Pisz w notatce.
 * Sizes are in dp; the Nomad design frame is 702 × 936.
 * @format
 */
import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import {controller, padHub} from './src/instance';
import {ui} from './src/device';
import {usePenProbeScreen, openPenProbe} from './src/pad/PenProbe'; // PAD-INK: pen test (Diagnostyka › Test pióra)
import RecogProbe from './src/pad/RecogProbe'; // part B: Diagnostyka › Test rozpoznawania
import {InkPad} from './src/pad/adapter';

const C = controller;

function useView() {
  const [v, setV] = useState(() => C.view());
  useEffect(() => C.subscribe(() => setV(C.view())), []);
  return v;
}

function Btn({label, onPress, primary, small, disabled, flex}) {
  return (
    <Pressable accessibilityRole="button" onPress={disabled ? undefined : onPress}
      style={[s.btn, primary ? s.btnPrimary : s.btnPlain, small && s.btnSmall, flex ? {flexGrow: flex, flexBasis: 0} : null, disabled && s.btnOff]}>
      <Text style={[s.btnText, primary && s.btnTextPrimary, small && s.btnTextSmall]}>{label}</Text>
    </Pressable>
  );
}

/* segmented progress: filled = right, hatched-looking (half) = ogonki, outlined thin = to do, thick outline = now */
function Beads({marks}) {
  return (
    <View style={s.beads} accessibilityElementsHidden>
      {marks.map((m, i) => (
        <View key={i} style={[s.bead, m === 'r' ? s.beadRight : m === 'a' ? s.beadAccent : m === 'w' ? s.beadWrong : m === 'cur' ? s.beadCur : s.beadTodo]}>
          {m === 'w' ? <Text style={s.beadX}>×</Text> : null}
        </View>
      ))}
    </View>
  );
}

function TopBar({v}) {
  return (
    <View style={s.top}>
      <Pressable accessibilityLabel="Zamknij panel" onPress={() => ui.closePanel()} style={s.close}><Text style={s.closeText}>✕</Text></Pressable>
      {v.marks ? <Beads marks={v.marks} /> : <View style={{flex: 1}} />}
      {v.total ? <Text style={s.count}>{v.n} / {v.total}</Text> : null}
    </View>
  );
}

function StatusLine({v}) {
  const st = v.status || {};
  const t = st.syncAt ? new Date(st.syncAt) : null;
  const when = t ? `${t.getDate()}.${t.getMonth() + 1}. ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}` : null;
  return (
    <View style={s.status}>
      <Text style={s.statusText} numberOfLines={2}>
        {st.persistent ? 'Saved on this Nomad' : 'NOT saved on the device (no file storage in this build)'}
        {' · '}{st.hasToken ? (when ? `Synced ${when}` : 'Not synced yet') : 'Sync off'}
        {st.stub ? ' · STUB core (sample terms)' : ''}
      </Text>
      <Btn small label="Więcej" onPress={() => C.go('menu')} />
    </View>
  );
}

function Flash({v}) { return v.flash ? <Text style={s.flash}>{v.flash}</Text> : null; }

function Question({v}) {
  const q = v.q || {};
  return (
    <View style={s.page}>
      <TopBar v={v} />
      <View style={s.card}>
        <Text style={s.mode}>{q.mode}</Text>
        <Text style={s.prompt}>{q.prompt}</Text>
        {q.sub ? <Text style={s.sub}>{q.sub}</Text> : null}
      </View>
      <View style={s.how}>
        <Text style={s.howText}>
          {v.status.writing ? 'Writing started. ' : ''}Write the Polish answer on the page. Then tap <Text style={s.b}>✓ Sprawdź</Text> in the toolbar, or lasso the answer and tap <Text style={s.b}>Sprawdź</Text>.
        </Text>
      </View>
      <View style={s.row}>
        <Btn primary flex={2} label="Piszę na stronie ✎" onPress={() => C.write()} />
        {v.status.writing ? <Btn flex={1} label="Sprawdź" onPress={() => C.check('page')} disabled={v.busy} /> : null}
        <Btn flex={1} label="Nie wiem" onPress={() => C.dontKnow()} />
      </View>
      <Flash v={v} />
      <View style={{flex: 1}} />
      <StatusLine v={v} />
    </View>
  );
}

/* letters of a that are not in the longest common subsequence with b */
function unmatched(a, b) {
  const n = a.length, m = b.length, L = Array.from({length: n + 1}, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = new Array(n).fill(true); let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { out[i] = false; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  return out;
}
function Marked({text, other, kind, style, numberOfLines}) {
  if (!other && other !== '') return <Text style={style} numberOfLines={numberOfLines}>{text}</Text>;
  const bare = t => t.toLowerCase().replace(/[.,!?;:…]/g, '');
  const a = bare(text), off = unmatched(a, bare(other));
  let k = 0; const parts = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], isPunct = /[.,!?;:…]/.test(ch);
    const bad = !isPunct && off[k] && ch !== ' '; if (!isPunct) k++;
    parts.push(bad ? <Text key={i} style={kind === 'missed' ? s.missed : s.wrongLetter}>{ch}</Text> : ch);
  }
  return <Text style={style} numberOfLines={numberOfLines}>{parts}</Text>;
}

const VERDICT = {right: 'Dobrze!', accent: 'Prawie! Uwaga na ogonki.', hint: 'Dobrze, z podpowiedzią.', wrong: 'Niestety…'};

function Result({v}) {
  const q = v.q || {}, c = v.check || {};
  const ok = c.ok, verdict = v.dontKnow ? 'Odpowiedź:' : VERDICT[c.verdict] || (ok ? VERDICT.right : VERDICT.wrong);
  return (
    <View style={s.page}>
      <TopBar v={v} />
      <Text style={s.recap} numberOfLines={2}><Text style={s.recapMode}>{q.mode}</Text> · {q.prompt}{q.sub ? ` (${q.sub})` : ''}</Text>
      <View style={s.verdictRow}>
        <View style={[s.verdictDot, !ok && s.verdictDotWrong]}><Text style={[s.verdictMark, !ok && s.verdictMarkWrong]}>{ok ? '✓' : '×'}</Text></View>
        <Text style={s.verdict}>{verdict}</Text>
      </View>
      <View style={s.pair}>
        <View style={[s.box, s.boxStrong]}>
          <Text style={s.label}>POPRAWNIE</Text>
          <Marked style={s.answer} text={q.answer || ''} other={ok ? null : v.given || ''} kind="missed" />
        </View>
        {v.dontKnow ? null : (
          <View style={s.box}>
            <Text style={s.label}>ODCZYTANO Z PISMA</Text>
            <Marked style={s.read} text={v.given || '—'} other={ok ? null : q.answer || ''} kind="wrong" />
          </View>
        )}
      </View>
      {c.why ? (
        <View style={s.why}>
          <Text style={s.label}>DLACZEGO · WHY</Text>
          <Text style={s.whyText}>{c.why}</Text>
        </View>
      ) : null}
      {v.canMisread ? (
        <View style={s.misread}>
          <View style={{flex: 1}}>
            <Text style={s.misreadTitle}>Pismo odczytane jako „{v.given}”.</Text>
            <Text style={s.misreadText}>Wrote it right and the Nomad misread it? It counts as right, and the case is logged.</Text>
          </View>
          <Btn label="Źle odczytane" onPress={() => C.misread()} />
        </View>
      ) : null}
      <View style={{flex: 1}} />
      <Btn primary label="Dalej →" onPress={() => C.next()} />
      <Flash v={v} />
    </View>
  );
}

function ReadError({v}) {
  const q = v.q || {}, e = v.err || {};
  return (
    <View style={s.page}>
      <TopBar v={v} />
      <View style={s.card}>
        <Text style={s.mode}>{q.mode}</Text>
        <Text style={s.prompt}>{q.prompt}</Text>
        {q.sub ? <Text style={s.sub}>{q.sub}</Text> : null}
      </View>
      <Text style={s.h1}>Nie mogę odczytać</Text>
      <Text style={s.body}>{e.text}{e.code != null && e.code !== 'none' ? ` (code ${e.code})` : ''}</Text>
      <View style={s.row}>
        <Btn primary flex={2} label="Spróbuj jeszcze raz" onPress={() => C.retry()} />
        <Btn flex={1} label="Nie wiem" onPress={() => C.dontKnow()} />
      </View>
      <View style={{flex: 1}} />
      <StatusLine v={v} />
    </View>
  );
}

/* ---------------- the pad ---------------- */

const attachPad = r => padHub.attach(r);      // stable, so React does not detach and re-attach on every render
const syncShort = st => {
  if (!st.persistent) return 'NOT saved';
  if (!st.hasToken) return 'Sync off';
  const t = st.syncAt ? new Date(st.syncAt) : null;
  return t ? `Sync ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}` : 'Not synced';
};

function BottomBar({v}) {
  const st = v.status || {};
  return (
    <View style={s.bar}>
      <Pressable accessibilityLabel="Zamknij panel" onPress={() => ui.closePanel()} style={s.close}><Text style={s.closeText}>✕</Text></Pressable>
      {v.marks ? <Beads marks={v.marks} /> : <View style={{flex: 1}} />}
      {v.total ? <Text style={s.count}>{v.n}/{v.total}</Text> : null}
      <Text style={s.barSync} numberOfLines={1}>{v.flash || syncShort(st)}{st.stub ? ' · STUB' : ''}</Text>
      <Btn small label="Więcej" onPress={() => C.go('menu')} />
    </View>
  );
}

function QuestionCard({v}) {
  const q = v.q || {};
  return (
    <View style={s.slotCard}>
      <Text style={s.mode} numberOfLines={1}>{q.mode}</Text>
      <Text style={s.prompt} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.6}>{q.prompt}</Text>
      {q.sub ? <Text style={s.sub} numberOfLines={2}>{q.sub}</Text> : null}
      <View style={{flex: 1}} />
      <View style={s.foot}>
        {v.card === 'hold' ? (
          <>
            <Text style={s.footText} numberOfLines={2}>Read so far: <Text style={s.b}>„{v.hold.given}”</Text>. Write on, or</Text>
            <Btn small label="Sprawdź" onPress={() => C.padCheck()} />
          </>
        ) : (
          <Text style={s.footText} numberOfLines={2}>Write the Polish answer below ✎. It is checked when you pause.</Text>
        )}
        <Btn small label="Nie wiem" onPress={() => C.dontKnow()} />
      </View>
    </View>
  );
}

function ResultCard({v}) {
  const q = v.q || {}, c = v.check || {}, ok = !!c.ok;
  const verdict = v.dontKnow ? 'Odpowiedź:' : VERDICT[c.verdict] || (ok ? VERDICT.right : VERDICT.wrong);
  return (
    <View style={s.slotCard}>
      <View style={s.rHead}>
        <View style={[s.verdictDot, !ok && s.verdictDotWrong]}><Text style={[s.verdictMark, !ok && s.verdictMarkWrong]}>{ok ? '✓' : '×'}</Text></View>
        <Text style={s.rVerdict} numberOfLines={1}>{verdict}</Text>
        <Text style={s.rRecap} numberOfLines={2}>{v.retry ? 'Poprawka: the first answer counts.' : q.prompt}</Text>
      </View>
      <View style={s.pair}>
        {v.dontKnow ? null : (
          <View style={s.rBox}>
            <Text style={s.label}>ODCZYTANO</Text>
            <Marked style={s.rRead} numberOfLines={2} text={v.given || '—'} other={ok ? null : q.answer || ''} kind="wrong" />
          </View>
        )}
        <View style={[s.rBox, s.boxStrong]}>
          <Text style={s.label}>POPRAWNIE</Text>
          <Marked style={s.rAnswer} numberOfLines={2} text={q.answer || ''} other={ok || v.dontKnow ? null : v.given || ''} kind="missed" />
        </View>
      </View>
      {c.why ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Dlaczego: cały tekst" onPress={() => C.toggleWhy()} style={s.rWhy}>
          <Text style={s.label}>DLACZEGO · WHY  ›</Text>
          <Text style={s.rWhyText} numberOfLines={2}>{c.why}</Text>
        </Pressable>
      ) : <View style={s.rWhy} />}
      <View style={{flex: 1}} />
      <View style={s.row}>
        <Btn primary flex={2} label="Dalej →" onPress={() => C.next()} />
        {v.canMisread ? <Btn flex={1.6} label="Źle odczytane" onPress={() => C.misread()} /> : null}
        <Btn flex={1} label="Popraw" onPress={() => C.popraw()} />
      </View>
    </View>
  );
}

function ErrorCard({v}) {
  const q = v.q || {}, e = v.err || {};
  return (
    <View style={s.slotCard}>
      <Text style={s.mode} numberOfLines={1}>{q.mode}</Text>
      <Text style={s.rPrompt} numberOfLines={2}>{q.prompt}</Text>
      <View style={s.errBox}>
        <Text style={s.errTitle}>Nie mogę odczytać</Text>
        <Text style={s.small} numberOfLines={3}>{e.text}{e.code != null && e.code !== '?' ? ` (${e.code})` : ''} Write again: the pen clears the pad.</Text>
      </View>
      <View style={{flex: 1}} />
      <View style={s.row}>
        <Btn flex={1.4} label="Pisz w notatce" onPress={() => C.setInput('note')} />
        <Btn flex={1} label="Nie wiem" onPress={() => C.dontKnow()} />
      </View>
    </View>
  );
}

function WhyOverlay({v}) {
  const c = v.check || {};
  return (
    <View style={s.whyOver}>
      <Text style={s.label}>DLACZEGO · WHY</Text>
      <Text style={s.whyText}>{c.why}</Text>
      {(c.notes || []).map((n, i) => <Text key={i} style={s.small}>{typeof n === 'string' ? n : n && (n.text || n.msg) || ''}</Text>)}
      <View style={{flex: 1}} />
      <Btn primary label="Zamknij" onPress={() => C.toggleWhy()} />
    </View>
  );
}

function PadScreen({v}) {
  return (
    <View style={s.padPage}>
      <View style={s.slot}>
        {v.card === 'result' ? <ResultCard v={v} /> : v.card === 'readError' ? <ErrorCard v={v} /> : <QuestionCard v={v} />}
      </View>
      <View style={s.padArea}>
        <InkPad ref={attachPad} style={s.ink} active={!!v.padActive} pauseMs={v.pauseMs} penWidth={3}
          onInk={padHub.emitInk} onPenDown={padHub.emitPenDown} onReady={padHub.emitReady} />
        {v.whyOpen ? <WhyOverlay v={v} /> : null}
      </View>
      <BottomBar v={v} />
    </View>
  );
}

function RoundEnd({v}) {
  return (
    <View style={s.page}>
      <TopBar v={v} />
      <Text style={s.h1}>Koniec rundy</Text>
      <Text style={s.big}>{v.right} / {v.total} dobrze</Text>
      <View style={s.row}>
        <Btn primary flex={2} label="Nowa runda" onPress={() => C.newRound()} />
        <Btn flex={1} label="Zamknij" onPress={() => ui.closePanel()} />
      </View>
      <Flash v={v} />
      <View style={{flex: 1}} />
      <StatusLine v={v} />
    </View>
  );
}

function Empty({v}) {
  return (
    <View style={s.page}>
      <TopBar v={v} />
      <Text style={s.h1}>Nic do nauki teraz</Text>
      <Text style={s.body}>No question in the current study scope.</Text>
      <Btn primary label="Nowa runda" onPress={() => C.newRound()} />
      <View style={{flex: 1}} />
      <StatusLine v={v} />
    </View>
  );
}

function Menu({v}) {
  const st = v.status;
  return (
    <View style={s.page}>
      <View style={s.top}><Text style={s.h1}>Więcej</Text></View>
      <View style={s.menuRow}><Btn flex={1} label="Synchronizuj teraz" onPress={() => C.syncNow()} disabled={v.busy} /><Btn flex={1} label="GitHub token…" onPress={() => C.go('token')} /></View>
      <Text style={s.small}>{st.hasToken ? (st.syncMsg || 'Not synced yet.') : 'No token: sync is off.'}{v.gist ? ` · gist ${v.gist.slice(0, 8)}…` : ''}</Text>
      <View style={s.menuRow}><Btn flex={1} label="Eksport → EXPORT/Polski" onPress={() => C.exportNow()} /><Btn flex={1} label="Import ← MyStyle, EXPORT" onPress={() => C.importNow()} /></View>
      <View style={s.menuRow}><Btn flex={1} label={`Wymaż odpowiedź po Dalej: ${st.erase ? 'tak' : 'nie'}`} onPress={() => C.toggleErase()} /><Btn flex={1} label="Diagnostyka" onPress={() => C.go('diag')} /></View>
      <View style={s.menuRow}><Btn flex={1} label="Sprawdź aktualizację treści" onPress={() => C.checkCore()} disabled={v.busy} />
        {v.input ? <Btn flex={1} label={v.input === 'pad' ? 'Pisz w notatce' : 'Pisz w panelu ✎'} onPress={() => C.setInput(v.input === 'pad' ? 'note' : 'pad')} /> : null}</View>
      <Flash v={v} />
      <View style={s.infoBox}>
        <Text style={s.small}>Core: {st.coreVersion} ({st.coreSource === 'live' ? 'updated over Wi-Fi' : 'came with the plugin'}){st.corePending ? ` · ${st.corePending} from the next round` : ''}{st.stub ? ' (STUB: sample terms only; progress is not sent to the gist)' : ''}</Text>
        {st.coreMsg ? <Text style={s.small}>{st.coreMsg}</Text> : null}
        <Text style={s.small}>Answer log: {v.logCodec ? `${v.logCount} events (answers.json)` : 'no log codec in this core: answers go to supernote-answers.json'}</Text>
        <Text style={s.small}>Misreads logged: {v.misreads} · Storage: {st.persistent ? 'file in the plugin folder' : 'memory only'}</Text>
        {v.input ? <Text style={s.small}>Writing: {v.input === 'pad' ? 'in the panel (pad)' : 'on the note page'} · Pad ink: {!v.padInfo || !v.padInfo.ready ? 'not opened yet' : v.padInfo.firmware ? 'firmware (fast)' : 'drawn by the view (slow)'}{v.padInfo && v.padInfo.why ? ` (${v.padInfo.why})` : ''}</Text> : null}
        {v.input && v.engines ? <Text style={s.small}>Recognition: {v.engines.error ? v.engines.error : `sdk ${v.engines.sdk ? 'yes' : 'no'} · mlkit ${v.engines.mlkit ? 'yes' : 'no'} · order ${(v.engines.order || []).join(' → ') || '—'}`}</Text> : null}
        {v.build ? <Text style={s.small}>Build {v.build.versionName} ({v.build.versionCode}) {v.build.sha} {v.build.builtAt}</Text> : null}
      </View>
      <View style={{flex: 1}} />
      <Btn primary label="← Wróć" onPress={() => C.go('main')} />
    </View>
  );
}

function Token({v}) {
  const [token, setToken] = useState('');
  const [gist, setGist] = useState(v.gist || '');
  return (
    <View style={s.page}>
      <View style={s.top}><Text style={s.h1}>GitHub token</Text></View>
      <Text style={s.body}>The same token as in the web app (a classic token with only “gist” ticked). Easier than typing it: put <Text style={s.b}>polski-sync.json</Text> with {'{"token": "…"}'} in MyStyle/Polski and tap Import; the file is deleted after reading.</Text>
      <Text style={s.label}>TOKEN</Text>
      <TextInput style={s.input} value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="ghp_…" />
      <Text style={s.label}>GIST ID (optional: found by its name otherwise)</Text>
      <TextInput style={s.input} value={gist} onChangeText={setGist} autoCapitalize="none" autoCorrect={false} />
      <View style={s.row}>
        <Btn primary flex={2} label="Zapisz" onPress={() => C.setToken(token, gist)} />
        <Btn flex={1} label="Usuń token" onPress={() => C.setToken('', '')} />
        <Btn flex={1} label="Wróć" onPress={() => C.go('menu')} />
      </View>
    </View>
  );
}

const fmt = d => {
  const t = new Date(d.t); const hh = `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
  const rest = Object.keys(d).filter(k => k !== 't' && k !== 'kind').map(k => `${k}=${typeof d[k] === 'object' ? JSON.stringify(d[k]) : d[k]}`).join(' ');
  return `${hh} ${d.kind} ${rest}`;
};

function Diag({v}) {
  const sp = v.speed;
  return (
    <View style={s.page}>
      <View style={s.top}><Text style={s.h1}>Diagnostyka</Text></View>
      <View style={s.menuRow}><Btn flex={1} label="Test szybkości (core)" onPress={() => C.speedTest()} /><Btn flex={1} label="← Wróć" onPress={() => C.go('menu')} /></View>
      <View style={s.menuRow}><Btn flex={1} label="Test pióra" onPress={openPenProbe} /></View>{/* PAD-INK */}
      <RecogProbe />
      {sp ? <Text style={s.small}>check {sp.checkMs} ms · plan {sp.planMs} ms · mergeS {sp.mergeMs} ms · save {sp.saveMs} ms ({sp.items} items, {sp.logEvents} log events)</Text> : null}
      <Text style={s.label}>LAST EVENTS (newest first)</Text>
      {v.diag.slice(0, 14).map((d, i) => <Text key={i} style={s.mono} numberOfLines={2}>{fmt(d)}</Text>)}
      {v.misreads.length ? <Text style={s.label}>MISREADS</Text> : null}
      {v.misreads.slice(0, 5).map((m, i) => <Text key={'m' + i} style={s.mono} numberOfLines={1}>{m.id}: read „{m.read}” for „{m.answer}”</Text>)}
    </View>
  );
}

export default function App() {
  const v = useView();
  const probe = usePenProbeScreen(); if (probe) return probe; // PAD-INK: the pen test screen over everything while open
  switch (v.name) {
    case 'pad': return <PadScreen v={v} />;
    case 'question': return <Question v={v} />;
    case 'result': return <Result v={v} />;
    case 'readError': return <ReadError v={v} />;
    case 'roundEnd': return <RoundEnd v={v} />;
    case 'empty': return <Empty v={v} />;
    case 'menu': return <Menu v={v} />;
    case 'token': return <Token v={v} />;
    case 'diag': return <Diag v={v} />;
    default: return <View style={s.page}><Text style={s.body}>Polski…</Text></View>;
  }
}

const BLACK = '#000000', WHITE = '#FFFFFF';
const CARD_H = 360, BAR_H = 60;
const s = StyleSheet.create({
  page: {flex: 1, backgroundColor: WHITE, paddingHorizontal: 28, paddingTop: 20, paddingBottom: 20, gap: 18},
  top: {flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 48},
  close: {width: 54, height: 54, borderWidth: 2, borderColor: BLACK, borderRadius: 10, alignItems: 'center', justifyContent: 'center'},
  closeText: {fontSize: 22, color: BLACK, fontWeight: '700'},
  beads: {flex: 1, flexDirection: 'row', gap: 4},
  bead: {flex: 1, height: 14, borderColor: BLACK, alignItems: 'center', justifyContent: 'center'},
  beadRight: {backgroundColor: BLACK},
  beadAccent: {borderWidth: 2, borderBottomWidth: 7},
  beadWrong: {borderWidth: 2},
  beadX: {fontSize: 12, lineHeight: 12, color: BLACK, fontWeight: '900'},
  beadCur: {borderWidth: 3},
  beadTodo: {borderWidth: 1},
  count: {fontSize: 18, fontWeight: '700', color: BLACK},
  card: {borderWidth: 2, borderTopWidth: 6, borderColor: BLACK, borderRadius: 10, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 22, gap: 12},
  mode: {fontSize: 14, fontWeight: '900', letterSpacing: 1.7, color: BLACK},
  prompt: {fontFamily: 'serif', fontSize: 36, fontWeight: '700', lineHeight: 44, color: BLACK},
  sub: {fontSize: 19, color: BLACK},
  how: {borderWidth: 2, borderStyle: 'dashed', borderColor: BLACK, borderRadius: 10, padding: 16},
  howText: {fontSize: 18, lineHeight: 26, color: BLACK},
  b: {fontWeight: '700'},
  row: {flexDirection: 'row', gap: 12},
  menuRow: {flexDirection: 'row', gap: 12},
  btn: {minHeight: 64, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16},
  btnPrimary: {backgroundColor: BLACK},
  btnPlain: {backgroundColor: WHITE, borderWidth: 2, borderColor: BLACK},
  btnSmall: {minHeight: 54, paddingHorizontal: 14},
  btnOff: {borderStyle: 'dashed'},
  btnText: {fontSize: 20, fontWeight: '700', color: BLACK, textAlign: 'center'},
  btnTextPrimary: {color: WHITE, fontSize: 22},
  btnTextSmall: {fontSize: 17},
  status: {flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 2, borderColor: BLACK, paddingTop: 12},
  statusText: {flex: 1, fontSize: 16, color: BLACK},
  flash: {fontSize: 17, color: BLACK, borderLeftWidth: 6, borderColor: BLACK, paddingLeft: 12},
  recap: {fontSize: 17, color: BLACK, borderBottomWidth: 2, borderColor: BLACK, paddingBottom: 12},
  recapMode: {fontSize: 14, fontWeight: '900', letterSpacing: 1.4},
  verdictRow: {flexDirection: 'row', alignItems: 'center', gap: 14},
  verdictDot: {width: 48, height: 48, borderRadius: 24, borderWidth: 3, borderColor: BLACK, alignItems: 'center', justifyContent: 'center'},
  verdictDotWrong: {backgroundColor: BLACK},
  verdictMark: {fontSize: 28, fontWeight: '900', color: BLACK, lineHeight: 32},
  verdictMarkWrong: {color: WHITE},
  verdict: {fontFamily: 'serif', fontSize: 40, fontWeight: '700', color: BLACK, flexShrink: 1},
  pair: {flexDirection: 'row', gap: 14},
  box: {flex: 1, borderWidth: 1, borderColor: BLACK, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 14, gap: 6},
  boxStrong: {borderWidth: 3},
  label: {fontSize: 13, fontWeight: '900', letterSpacing: 1.5, color: BLACK},
  answer: {fontSize: 30, fontWeight: '700', color: BLACK},
  read: {fontSize: 30, color: BLACK},
  missed: {backgroundColor: BLACK, color: WHITE},
  wrongLetter: {textDecorationLine: 'underline', fontWeight: '900'},
  why: {borderLeftWidth: 6, borderColor: BLACK, paddingLeft: 16, paddingVertical: 4, gap: 6},
  whyText: {fontSize: 19, lineHeight: 27, color: BLACK},
  misread: {flexDirection: 'row', alignItems: 'center', gap: 16, borderWidth: 2, borderStyle: 'dashed', borderColor: BLACK, borderRadius: 10, padding: 14},
  misreadTitle: {fontSize: 17, fontWeight: '700', color: BLACK},
  misreadText: {fontSize: 15, color: BLACK},
  h1: {fontFamily: 'serif', fontSize: 36, fontWeight: '700', color: BLACK},
  big: {fontSize: 30, fontWeight: '700', color: BLACK},
  body: {fontSize: 18, lineHeight: 26, color: BLACK},
  small: {fontSize: 16, lineHeight: 22, color: BLACK},
  infoBox: {borderWidth: 1, borderColor: BLACK, borderRadius: 10, padding: 14, gap: 4},
  input: {height: 64, borderWidth: 3, borderColor: BLACK, borderRadius: 10, paddingHorizontal: 16, fontSize: 22, color: BLACK},
  mono: {fontFamily: 'monospace', fontSize: 14, lineHeight: 19, color: BLACK},
  /* the pad screen: a fixed card slot (question, result and error cards all have its size), the pad, the bar */
  padPage: {flex: 1, backgroundColor: WHITE, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, gap: 10},
  slot: {height: CARD_H},
  slotCard: {flex: 1, overflow: 'hidden', borderWidth: 2, borderTopWidth: 6, borderColor: BLACK, borderRadius: 10, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12, gap: 8},
  foot: {flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54},
  footText: {flex: 1, fontSize: 17, lineHeight: 23, color: BLACK},
  rHead: {flexDirection: 'row', alignItems: 'center', gap: 12, height: 48},
  rVerdict: {fontFamily: 'serif', fontSize: 30, fontWeight: '700', color: BLACK},
  rRecap: {flex: 1, fontSize: 15, lineHeight: 19, color: BLACK, textAlign: 'right'},
  rBox: {flex: 1, borderWidth: 1, borderColor: BLACK, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, gap: 4, height: 96},
  rRead: {fontSize: 23, lineHeight: 29, color: BLACK},
  rAnswer: {fontSize: 23, lineHeight: 29, fontWeight: '700', color: BLACK},
  rWhy: {borderLeftWidth: 6, borderColor: BLACK, paddingLeft: 12, gap: 2, height: 66},
  rWhyText: {fontSize: 17, lineHeight: 23, color: BLACK},
  rPrompt: {fontFamily: 'serif', fontSize: 26, lineHeight: 32, fontWeight: '700', color: BLACK},
  errBox: {borderWidth: 2, borderStyle: 'dashed', borderColor: BLACK, borderRadius: 10, padding: 12, gap: 4},
  errTitle: {fontFamily: 'serif', fontSize: 28, fontWeight: '700', color: BLACK},
  padArea: {flex: 1, borderWidth: 2, borderColor: BLACK, borderRadius: 10, overflow: 'hidden', backgroundColor: WHITE},
  ink: {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0},
  whyOver: {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: WHITE, padding: 18, gap: 10},
  bar: {flexDirection: 'row', alignItems: 'center', gap: 10, height: BAR_H},
  barSync: {fontSize: 15, color: BLACK, maxWidth: 150},
});
