# Polski for Boox Go 10.3 (Android shell)

A thin native Android app around the same web app that runs on the iPhone and laptop. The core is not
forked: the APK carries a copy of the built GitHub Pages files (`index.html`, `sw.js`, `data/` …, written by
`python3 src/build.py`) and shows them in a full-screen WebView. The native part adds one thing the browser
cannot do well on e-ink: a **writing pad with fast firmware ink** (Onyx Pen SDK) and **offline Polish handwriting
recognition** (Google ML Kit Digital Ink, model `pl`), offered to the page as `window.PolskiPen`.

The web app uses the bridge: inside the shell it switches to **pen mode** (every written answer is written with the
pen on the native pad; multiple choice stays tap) and to the **Papier** e-ink look for the round screens; see
[The page in the shell](#the-page-in-the-shell-pen-mode-papier-updates) below. Without the shell nothing changes.

| | |
|---|---|
| Package | `app.polski.boox`, Kotlin, one Activity, no AppCompat |
| Android | minSdk 29 (Android 10+: covers the Go 10.3 on Android 12 and the Gen II on Android 15), target/compile SDK 36 |
| Page | the live site `https://ian-cailliau.github.io/Polish/` (default: updates itself, offline through its service worker), or the bundled copy at `https://appassets.androidplatform.net/assets/web/index.html` |
| Pen | Onyx `TouchHelper` raw drawing on a Boox; a plain Android canvas pad anywhere else (emulator, phone) or if the SDK fails |
| Recognition | ML Kit Digital Ink `pl`, ~20 MB, downloaded once on first launch (Wi-Fi), offline afterwards |

## Files

- `app/src/main/java/app/polski/boox/`
  - `MainActivity.kt`: WebView (JavaScript, localStorage/IndexedDB, service worker served from the APK), immersive
    full screen, Back (closes the pad, then sends the app to the background), source bundled/live.
  - `PenBridge.kt`: `@JavascriptInterface` methods and the small JS wrapper that defines `window.PolskiPen`.
  - `PadController.kt`: places the pad over the answer box, the two buttons, pause detection, results to the page.
  - `OnyxPad.kt`: TouchHelper raw drawing over a SurfaceView (set up as in Onyx's pen demo and Notable).
  - `InkPad.kt`: stroke types and the canvas fallback pad.
  - `InkRecognizer.kt`: ML Kit model download and recognition.
  - `Eink.kt`: Onyx detection and refresh-mode hints (handwriting mode for the pad, as Notable does).
  - `PolskiApp.kt`: Onyx SDK start-up on a Boox (RxManager, ResManager, hidden-API exemption).
- `app/build.gradle.kts`: dependencies, and the `copyWebApp` task that copies the built web app into the assets.
- `../../.github/workflows/boox-android.yml`: builds the debug APK on GitHub.

## Building

**On GitHub (normal way).** Every push that touches `devices/boox-android/`, `src/` or the workflow (or *Run
workflow* on the Actions tab, "Boox Android APK") runs `python src/build.py`, then `./gradlew assembleDebug`, and
attaches `polski-boox-debug.apk` to the run as the artifact **polski-boox-debug** (kept 30 days).

**Locally.** JDK 17+ and the Android SDK (Android Studio is easiest). From the repository root:

    python3 src/build.py                 # the web app, into the repo root
    cd devices/boox-android
    ./gradlew assembleDebug              # → app/build/outputs/apk/debug/app-debug.apk

Gradle properties (in `gradle.properties` or `-P…`): `polskiWebDir` (where the built web app is, default the repo
root), `polskiSource` (`bundled` | `live`, the default page), `polskiLiveUrl`.

**Same signing key for every build (recommended).** Android only installs an update over an app signed with the
same key. GitHub's runners make a new debug key each time, so without a fixed key every new APK must be installed
after uninstalling the old one, which **wipes the app's storage** (progress comes back from the gist, but the sync
token must be pasted again). Make a key once and store it as two repository secrets:

    keytool -genkeypair -v -keystore polski.keystore -alias androiddebugkey -keyalg RSA -keysize 2048 \
            -validity 10000 -storepass <password> -keypass <password> -dname "CN=Polski"
    base64 -w0 polski.keystore     # → secret BOOX_KEYSTORE_B64; the password → secret BOOX_KEYSTORE_PASSWORD

Keep `polski.keystore` out of the repository (it is in `.gitignore`).

## Sideloading on the Boox

1. Download the artifact zip from the Actions run and unzip it: `polski-boox-debug.apk`.
2. Either `adb install -r polski-boox-debug.apk` (USB debugging on under Settings › Apps / Developer options), or
   copy the APK to the Boox (USB, Send to device, Drive) and open it in the file manager; allow installing from
   that source when asked.
3. Open **Polski** once on Wi-Fi: the Polish handwriting model downloads in the background (about 20 MB).
4. Boox settings for the app: E-Ink Center › app profile (try the default first, then *Speed* / *Fast Refresh*
   with High Contrast); in the app's settings turn off freezing / battery optimisation so the Boox does not kill it.
5. In the web app, set up sync with the gist as on any new device (paste the token). The bundled page and the live
   page are different origins, so each keeps its own storage and needs the token once.

Choosing the page: in the app, **Ustawienia › Wersja aplikacji** (*z sieci* = live / *wbudowana* = bundled; it syncs
first when a token is set, because the two keep separate storage), or `PolskiPen.setSource('live')` / `('bundled')`
from the WebView console via `chrome://inspect`, or over adb:

    adb shell am start -n app.polski.boox/.MainActivity --es source live

The default is **live**: the app updates itself from GitHub Pages and its service worker keeps it for offline use
(the first launch needs Wi-Fi). If the live site cannot be reached and its service worker has not cached it yet, the shell falls back to the
bundled copy. Debug builds can be inspected from a computer's Chrome at `chrome://inspect` (console, storage).

## The bridge: `window.PolskiPen`

Present only inside the shell (`window.PolskiPen?.available === true`; it also fires `polskipen:ready`). All
geometry is in CSS pixels of the page.

| Call | What it does |
|---|---|
| `open(box, lang = 'pl', opts)` | Shows the native pad exactly over `box` (an element, a `DOMRect`, or `{x, y, w, h}`), with **Wyczyść** and **Gotowe** 8 px under it (above if there is no room), 60 px high, right-aligned. Starts empty. Calling it again moves/re-creates the pad. |
| `clear()` | Wipes the pad (the pen's eraser end does the same). |
| `done()` | Same as tapping Gotowe: recognise now, `final: true`. |
| `close()` | Removes the pad. |
| `info()` | `{shell, version, onyx, engine: 'onyx'|'canvas', source, liveUrl, model: 'checking'|'downloading'|'ready'|'failed'|…}` |
| `setSource('live'|'bundled')` | Reloads from the other page. |

Options: `pauseMs` (900: recognise after the pen has been lifted this long; `0` = only on Gotowe),
`preContext` (the text just before the gap, up to 20 characters, e.g. `"Mieszkam w "`; it helps word boundaries
but also pulls towards likely words), `buttons` (true; `false` if the page draws its own and calls `clear()` /
`done()`), `keep` (false), `engine` (`'auto'` | `'canvas'`), `refreshOnClose` (false: one full e-ink refresh after
closing, if ghosting stays).

Callbacks (each also fires a `polskipen:<type>` event with the same object in `event.detail`):

- `window.onPenResult({candidates, scores, ink, final, lang, engine, error?})`: after every pause and on Gotowe.
  `candidates` are ML Kit's ranked texts (best first), `scores` the matching scores or `null`. `final` is true for
  Gotowe / `done()`. `error`: `'model-not-ready'` (still downloading; the download is retried),
  `'recognition-failed'`, `'unsupported-language'`. Only the newest pause result arrives; older ones are dropped.
- `window.onPenStatus({lang, model} | {engine, reason} | {error})`: model download progress, a fall-back to the
  canvas pad, a bridge error.
- `window.onPenClose({reason})`: the pad was closed by the shell (`'back'`, `'layout'` after rotation) rather
  than by the page.

`ink` keeps the written word so the app could store or redraw it:
`{w, h, s: [[x, y, t, x, y, t, …], …]}`: one flat array per stroke, x/y in CSS pixels inside the box (one
decimal), t in ms since the first point.

## The page in the shell: pen mode, Papier, updates

What `src/app.html` does with the bridge (tests: `src/tests/boox.js`, with a fake `window.PolskiPen`):

- **Detection.** `window.PolskiPen.available` (or `__PolskiPenNative`, already there at document start) → the page
  sets `data-shell` and `data-paper` on `<html>` before the first paint. A late `polskipen:ready` (WebViews without
  document-start scripts) switches both on and gives the open question its pad.
- **Pen mode** (Ustawienia › Pisanie › *Pole do pisania*, on by default; `localStorage['pl-pen'] = '0'` turns it
  off on this device). Every question with a text field (and each line of the copybook, *Napisz 3×* / *Nie wiem*)
  gets a frame in the page: right under the question card, 230 px high in Papier, with a 68 px strip under it for
  the shell's Wyczyść / Gotowe (the strip's left part holds the status line and **⌨ Klawiatura**). The frame is in
  the top half of the 1248 px screen; the copybook's frame sits under its lines (lower down, still on screen).
  - `open(frame, 'pl', {pauseMs: 900 | 0})`: `pauseMs` is 0 when *Odczytaj po przerwie* is off. No `preContext`
    by default (it pulls towards likely words, i.e. it can turn a mistake into the right form); for the device test,
    `localStorage['pl-pen-ctx'] = '1'` (WebView console) sends the Polish just before a gap.
  - Every non-final result (`onPenResult`, `final: false`) puts top-1 in the answer box: the live "read as" line.
  - Gotowe, or the page's **Sprawdź** (which calls `done()`), gives the final result: its top-1 goes into the answer
    box and the form is submitted exactly as if it had been typed (`judge()`), so the recogniser never decides the
    grade. If no final result arrives within 5 s, the newest reading counts.
  - **Źle odczytane** on the result, only when the answer was not right and one of candidates 2–5 is a right
    answer: it counts as right (like *Była dobra*) and the log gets an `amend` event with
    `x: {mr: 1, rd: <what was read>, ok: <the right candidate>}`, so it syncs; the answer event of a pen answer has
    `x.pen = 1`. The result also shows the ink (redrawn from `ink`; the ink itself is not stored).
  - **⌨ Klawiatura**: closes the pad and brings back the text field and the ogonki keys for this one answer (for
    the rest of the copybook); the next question uses the pen again.
  - `onPenStatus({model})`: `checking` / `downloading` → "Pobieram model pisma… Na razie: ⌨ Klawiatura.",
    `failed` → "Model pisma nie jest pobrany…", `ready` → the usual line; `error: 'model-not-ready'` on Gotowe
    submits nothing and shows the same message. Typing always works meanwhile.
  - `onPenClose({reason: 'back'})` → "Pole zamknięte · dotknij ramki…" (tapping the frame opens it again);
    `'layout'` → the page opens the pad again where the frame is now.
  - The page calls `close()` before anything moves the frame: on every result, when the frame leaves the page (next
    question, home: a MutationObserver), and when the page scrolls or resizes (it then opens the pad again, empty,
    where the frame is, 250 ms after it settles).
- **Papier** (`:root[data-paper]` in the CSS): black on white, no grey fills for states (thick or dashed borders),
  no transitions or animations, the round's progress as a segmented bar, prompts 40 px, answer box 88 px, buttons
  76 px, the result laid out in the page under the question (not a sliding sheet), missed letters boxed, wrong
  letters with a wavy underline. On in the shell and on any screen `device()` calls e-ink; Ustawienia › Motyw
  (*Papier* / *Kraków*, `pl-paper`) overrides it on this device. The phone and laptop look is unchanged.
- **Ustawienia in the shell**: Motyw; Pisanie (pen mode, *Odczytaj po przerwie*, the model's state and engine, the
  number of misreads logged); **Wersja aplikacji** *z sieci (aktualizuje się) / wbudowana (offline)* with the note
  that the two keep separate storage and sync brings progress over: with a token it runs a sync first (and does
  not switch if the sync fails, unless tapped again), without one it warns once; then `setSource()`. It says so
  when the live site was chosen but the bundled copy is open (the fallback), and offers *Odśwież* when the service
  worker has a new version (`swUpdateReady`).
- **Offline**: none of this needs the network. After the first visit the live page comes from its service worker
  (stale-while-revalidate; a new build shows after the next start or *Odśwież*); `boox.js` checks a pen answer in
  Papier with the network off.

## Device test checklist (Go 10.3)

Write down the answers; the first three decide whether anything needs changing.

- [ ] **Which device:** Settings › About: Go 10.3 (2024, Android 12) or Go 10.3 Gen II (2026, Android 15);
      firmware version; Android System WebView version. `PolskiPen.info()` shows `onyx: true, engine: 'onyx'`.
- [ ] **Pen latency in the pad:** ink appears under the nib at once, as in the Boox Notes app (firmware raw
      drawing), with no trail of lag; strokes stay after lifting the pen; nothing is drawn outside the box;
      Wyczyść clears; the eraser end clears; a finger on the pad does nothing; Wyczyść/Gotowe react to a pen tap.
      If the pen pans or nothing is drawn, note it and try `engine: 'canvas'` (the fallback pad).
- [ ] **ML Kit Polish offline after the first download:** first launch on Wi-Fi → `info().model === 'ready'`;
      then flight mode, force-stop, reopen: recognition still works and is quick (< 0.5 s per word).
- [ ] **Ogonki:** ą ę ó ś ł ż ź ć ń in short words (*mąż, ręka, ósmy, śnieg, łóżko, żaba, źle, ćma, koń*),
      capitals (*Łódź, Śląsk*), single letters and short answers (*w, z, i, są*): is top-1 right, is the right
      answer among the candidates?
- [ ] **Deliberate mistakes are not "fixed":** write *Krakowe*, *mieszkąm*, *z Polska*, *prosze*, *dziekuje*,
      *jestem student*: top-1 must be exactly what was written. Note every case where the correct form comes back
      instead (that is the main risk for learning). Also try with and without `preContext` (`localStorage['pl-pen-ctx'] = '1'` in the WebView console, then a gap question).
- [ ] **Pause:** with 900 ms, does recognition start before a word is finished (e.g. between ł and ó)? Note a
      better `pauseMs`.
- [ ] **WebView storage survives restarts:** set up the gist sync, answer a few questions, force-stop, then reboot
      the Boox: progress, the open round and the sync token are still there; the sync line shows a fresh sync;
      the other devices get the answers.
- [ ] **Offline page:** flight mode, reopen: the bundled page loads; the live page (`setSource('live')`) loads from
      its service worker cache after one online visit, or falls back to the bundled copy.
- [ ] **E-ink:** no animations or fades in the shell; the pad area has no ghosting after closing (else try
      `refreshOnClose: true`); compare the E-Ink Center profiles (default vs Speed) for the page itself.
- [ ] **System:** full screen without status/navigation bars (swipe shows them briefly); Back closes the pad, then
      backgrounds the app; rotating closes the pad (`onPenClose({reason: 'layout'})`); the app is not killed in
      the background after 30 min.
- [ ] **Comparison:** the Boox keyboard's handwriting input in a normal text field: is Polish there, how does it
      compare in speed and accuracy?

### Pen mode in the web app (Go 10.3)

- [ ] **It switches on:** Ustawienia shows Motyw = Papier, Pisanie (Pole do pisania on, model *gotowy · Onyx*) and
      Wersja aplikacji with the copy that is open. Rounds are black on white, no animations.
- [ ] **The frame and the pad line up:** on a written question the pad lies exactly over the frame under the
      question card; Wyczyść / Gotowe sit in the strip under it, right of ⌨ Klawiatura and the status line, and
      cover nothing else. Try a short word, a long sentence (does it fit on one line of the frame?), a gap sentence.
- [ ] **Live line while writing:** after a pause the answer box shows the reading. Does the WebView redraw that line
      while raw drawing is on (the Onyx SDK may hold back screen updates outside the pad)? If not, note it.
- [ ] **Gotowe and Sprawdź:** both grade what was read; the pad closes and the result appears in one redraw, with
      no ghost of the ink (else try `refreshOnClose`). Dalej → the next question opens the pad again.
- [ ] **Źle odczytane:** write something the pad tends to misread (ogonki, ł, ó); when the right answer is among the
      other candidates the result offers Źle odczytane, it counts as right, Ustawienia's misread count goes up,
      and after a sync the other devices have the answer as right.
- [ ] **Deliberate mistakes stay mistakes:** *Krakowe*, *mieszkąm*, *jestem student* are graded wrong (and, with
      the right form among the candidates, only *offered* Źle odczytane).
- [ ] **⌨ Klawiatura:** the Boox keyboard comes up, the ogonki keys are back, the next question is pen again.
- [ ] **First launch without the model** (clear the app's data, start offline): the strip says *Pobieram model
      pisma…*, Gotowe submits nothing, ⌨ Klawiatura works; on Wi-Fi the line changes by itself once it is ready.
- [ ] **Back / rotation:** Back closes the pad (*Pole zamknięte*; tap the frame to write again); rotating closes it
      and the page opens it again in the new place.
- [ ] **Copybook:** *Nie wiem* → three lines written with the pen (the frame under the lines), Przerwij works.
- [ ] **Wersja aplikacji:** with sync set up, switching syncs first and the other copy shows the same progress
      after its own sync; without a token it warns first. In flight mode the live copy still opens and pen mode
      works (service worker).


## Known limits

- The page's file downloads (e.g. Model pamięci › download the log) do nothing in the WebView yet.
- The ink is shown on the result but not stored (a word is a few kB of points; the log and the gist stay small).
- The frame is one line high: ML Kit reads one line of writing best, so long sentences must be written small.
- Android WebView has no `speechSynthesis`, so the listen buttons stay hidden (as the page already does without a
  Polish voice).
- The Onyx SDK is poorly documented; the pad follows Notable (onyxsdk-pen 1.5.9) and Onyx's demo. It needs the
  device test above.
- ML Kit's language model can prefer real words; the page must grade top-1 and treat "expected answer further down
  the candidates" as a possible misread, never as correct.
