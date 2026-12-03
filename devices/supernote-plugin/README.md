# Polski for the Supernote Nomad (plugin trial)

You answer by writing **in the Polski panel itself**, on a writing pad under the question (the default since 3 Dec).
The plugin reads your handwriting, checks it with the shared core (`PolskiCore.check`), shows the result in the same
screen, and keeps your progress in the web app's format, so it syncs through the same private gist. Writing on a NOTE
page instead (the first version, below) stays available as a fallback: Więcej › **Pisz w notatce**.

**This is a trial.** It has not run on a device yet. The device test checklists are at the end of this file.

## The pad (default)

One screen, no jumping between the panel and a note page:

- **Top: the question card** (mode, the English cue, the person or form), with **Nie wiem**.
- **Under it: the pad.** Write the Polish answer with the pen. When the pen rests for 1.2 s, the answer is read,
  checked, and **the result replaces the question card in place**: ✓ or ×, what was read (ODCZYTANO, wrong letters
  underlined), the right answer (POPRAWNIE, missed letters inverted) and the why (tap it for the whole text). No
  "reading…" screen in between, and the card keeps its size, so nothing else on the screen moves. Your ink stays
  visible under the result.
- **Dalej →** records the answer, clears the pad and shows the next question. **Źle odczytane** (only for a near miss
  on the first answer) counts it as right and logs the misread. **Popraw** clears the pad for the same question;
  touching the pad with the pen on a result does the same.
- **The first answer counts**, as in the app: after Popraw the new writing is read and checked (practice), but Dalej
  records the first result (`x.tries` in the answer log). After **Nie wiem**, Popraw lets you write the answer once;
  it stays recorded as Nie wiem (wrong).
- **A pause in the middle of a sentence** does not give away the answer: a wrong reading with fewer words than the
  answer is held. The card then says *Read so far: „Mam”. Write on, or* **Sprawdź**. Writing on continues the same
  answer; Sprawdź shows the result at once.
- **Could not read** (no engine, model missing, nothing read): *Nie mogę odczytać* in the card, with the reason; you
  stay on the pad. Touch it with the pen to start again on a clean pad. **Pisz w notatce** switches to the page flow.
- **Bottom bar:** ✕ (close), the round's progress, sync state, Więcej. Więcej shows the pad's ink (firmware or drawn
  by the view) and the recognition engines; Diagnostyka lists each check with `engine`, `recogMs`, `waitMs`,
  `totalMs`, `strokes`, `points`, and `hold` / `stale` / `readError` lines.

**Ian has not approved this screen on the design canvas yet** (it follows PAD-CONTRACT part C and the Nomad Question
and Result artboards, squeezed into one fixed-height card).

Parts: the ink view `PolskiInkPad` (`src/pad/InkPad.js`) and the recogniser (`src/pad/recognize.js`) are built
separately (PAD-CONTRACT). Until they are merged, `src/pad/stubs.js` stands in for both (the stub view draws its own
slow ink; the stub recogniser always says *could not read*), through `src/pad/adapter.js`, the only file that imports
them.

## Pisz w notatce (the page flow, fallback)

1. Open a note. A dedicated "Polski" note is best: the plugin erases its own answers, but never other ink (see step 5).
2. In the toolbar, tap **Polski** (the ą icon). A panel shows the next question: the mode, the English cue, and the
   person or form when the English is ambiguous (*one person, informal · ty*). This works like the app: the mode line
   follows the app's question head (TŁUMACZENIE, ROZMOWA · PEŁNYM ZDANIEM for a Polish question you answer in Polish,
   PRZEKSZTAŁCENIE, KONIUGACJA, DEKLINACJA). Only questions answered by writing Polish are asked (the core's
   `input: 'write'`): the Dźwięki choices (they need audio), tables and Polish → English cards stay in the app.
3. Tap **Piszę na stronie ✎**. The panel closes. Write the Polish answer anywhere on the page.
4. Check your answer in one of three ways:
   - tap **✓ Sprawdź** in the toolbar;
   - lasso the answer, then tap **Sprawdź** in the lasso toolbar;
   - open **Polski** again and tap **Sprawdź** in the panel.

   The plugin reads the strokes you wrote since the panel closed (or only the lassoed ones), recognises them and runs the
   check. Only then does it open the panel, straight on the result, with no "reading…" screen in between:
   - **POPRAWNIE**: the answer. Letters you missed are shown inverted.
   - **ODCZYTANO Z PISMA**: what the recogniser read. Wrong letters are underlined.
   - **DLACZEGO · WHY**: the core's explanation.
   - **Źle odczytane**: shown only when a wrong reading is a near miss (`near` from the core, within two letters). Tap it
     if you wrote the answer correctly and the Nomad misread it. The answer then counts as right, and the case is logged
     (`x.mr = 1` in the answer log, plus a list under Więcej › Diagnostyka).
5. **Dalej →** records the answer and shows the next question in the same panel. When you tap **Piszę** again, the last
   answer is erased first. The plugin lassoes the answer's bounding box and deletes only if the lasso caught exactly the
   answer's strokes. If any other ink is inside the box, nothing is deleted. You can turn erasing off under Więcej.

The panel follows the Nomad Question and Result artboards on the design canvas, with one change: the typed answer box is
replaced by "write on the page". **Ian has not approved that adapted question panel yet.**

**Nothing is recorded until Dalej or Źle odczytane.** If the recogniser returns nothing, you get "Nie mogę odczytać" with
**Spróbuj jeszcze raz**. That is not counted as a wrong answer, and what is already written still counts. **Nie wiem**
shows the answer and records the question as wrong.

## Progress and sync

- **On the device.** The plugin stores everything in one file, `state.json`, in its own folder. It writes the file
  atomically and keeps a daily backup, `state.bak.json`. This needs `react-native-fs` (a native module), because the SDK
  cannot write text files. A package built without the native step says *NOT saved on the device* in the panel.
- **Format.** `S` (term id → state) is changed only through `PolskiCore.record`, `PolskiCore.endRound` (once at the end
  of each round, as the app does) and `PolskiCore.mergeS`. Term ids the plugin doesn't know are kept unchanged, and so are
  `_` keys (`mergeS` keeps `_scope`, `_cal`, `_exk`). Nothing is ever renamed or dropped. `record` gets what `check`
  returned (right / accent / wrong); Źle odczytane records `right`, Nie wiem `wrong`.
- **Answer log.** Answers go into the app's own answer log (`answers.json` wire form) through the core's log codec
  (`PolskiCore.engine.log`, the app's `ENGINE.log`), so they sync through the gist like the browser's: one `answer`
  event per question, `kind: 'type'`, `mode: 'learn'`, with `x.pen = 1`, `x.read` (what was read), `x.mr = 1` for
  Źle odczytane and `x.dk = 1` for Nie wiem; from the pad also `x.pad = 1`, and `x.tries` when Popraw was used
  (`x.read` is then the first, counted reading). If the core has no codec (the stub without `log`), or the log comes from a
  newer app version, answers go to `supernote-answers.json` instead, and the newer log is never written over.
- **Question variants.** The core draws one of several variants per term (another noun, another person). Each place in
  the round gets a seed, so the question checked is exactly the one shown, also after a restart.
- **Gist sync** (Więcej › Synchronizuj teraz; also automatic at the end of each round):
  - It uses the same gist as the web app (description `polski-test-1 progress`). It pulls and merges first, then writes
    only the files whose content changed.
  - Requests go through `XMLHttpRequest` with `withCredentials = false`, so the token never touches the host app's
    cookie store. The plugin needs the INTERNET permission.
  - The plugin never creates the gist. Sync once in the web app first.
  - With the real core (`dist/core.js`) it pulls and pushes. **With the stub core it only pulls**, because the stub's
    `mergeS` doesn't know newer synced keys such as `_scope`, `_cal` and `_exk`.
- **Token.** Either type it under Więcej › GitHub token, or put `polski-sync.json` with `{"token": "ghp_…"}` in
  `MyStyle/Polski/` and tap Import. The plugin deletes that file after reading it.
- **Files.**
  - **Eksport** writes `progress.json` and `answers.json`, the same files as in the gist, to `EXPORT/Polski/`. This also
    happens automatically after each round once file writing is allowed.
  - **Import** merges whatever of these it finds in `MyStyle/Polski/` or `EXPORT/Polski/`. It never replaces anything.
  - A fresh install with an empty plugin folder imports the last export by itself.

## Content updates over Wi-Fi

The terms, the checking and the explanations (the shared core, `dist/core.js`) update themselves, so new lessons and fixes
reach the Nomad without reinstalling the plugin (`src/coreupdate.js`):
- After the first screen, and after each round (at most every 6 hours), the plugin fetches
  `https://ian-cailliau.github.io/Polish/dist/core.json` (version, api, length; written by `src/build.py`). When the
  version differs and the api is the one this plugin speaks, it fetches `dist/core.js`, loads it, and tests it (the API
  is there, the version is the one named, `item()` and `check()` answer on a real term). Only then is it kept as
  `core-live.js` + `core-live.json` in the plugin folder. A cut-short or broken download is never kept.
- A new core comes in between rounds (at the round's end, or when you start a new round), never in the middle of a
  question. Your progress stays: it is the same state, now read by the new core.
- At start the bundled core runs at once; the kept one is loaded in the background (the runtime compiles it from
  source, which takes a moment on the Nomad). A kept core that no longer loads is deleted, so the bundled one stays.
- A core with a higher api (one that needs new plugin code) is left alone until you install a new `.snplg`.
- Więcej shows the core in use (came with the plugin / updated over Wi-Fi) and has **Sprawdź aktualizację treści**.
- The plugin's own screens still come with a new `.snplg` (Add Plugin).

## Install

1. Get `PolskiSupernote.snplg`:
   1. On GitHub, open Actions › **Supernote plugin** › the latest green run › Artifacts.
   2. Download `PolskiSupernote-<version>-<code>`.
   3. Unzip the download once to get `PolskiSupernote.snplg`. **Don't unzip the `.snplg` itself.**
2. Copy `PolskiSupernote.snplg` into the `MyStyle/` folder on the Nomad (USB or Supernote Cloud).
3. On the Nomad, go to **Settings › Apps › Plugins › Add Plugin** and choose `PolskiSupernote.snplg`.
   - Use Add Plugin for updates too: Reinstall uses a stale copy in `MyStyle/Plugins/`.
   - Every CI build has a higher `versionCode` (1000 + run number). A package with an equal or lower code is refused
     ("The plugin version is too low").
4. Open a note. The toolbar now has **Polski** and **✓ Sprawdź**, and the lasso toolbar has **Sprawdź**.
5. On first use, allow the requests: reading the note (FILE:READ), files for export/import (FILE:WRITE, FILE:DELETE)
   and network for sync (INTERNET).

Needs firmware Chauvet 3.30.45 or later (plugins). Builds made for older firmware don't run on newer firmware, and the
reverse is also true.

## Build

```bash
cd devices/supernote-plugin
npm ci
npm test          # Node tests: quiz flow, stroke diff, erase safety, gist sync, core contract (no device needed)
POLSKI_CORE=$PWD/core-stub.js npm test   # the same tests against the stub (they must pass with both cores)
npm run build     # the real package: bundle + native react-native-fs (Android SDK, NDK, Gradle) -> build/outputs/PolskiSupernote.snplg
npm run build:js  # same package WITHOUT native code (no saving on the device): for machines without the Android SDK
```

- **`npm run build`:**
  - First it runs `scripts/prepare-core.js`. That script copies the shared core to `src/core/core.js`, taking the first
    of these that exists: `$POLSKI_CORE`, the repo's `dist/core.js` (emitted by `src/build.py`), or else
    **`core-stub.js`**. The stub has 15 real lesson 3–4 terms with the same API, and the panel then shows "STUB core".
  - Then it runs the official `buildPlugin.sh` from `sn-plugin-template` 1.0.13, unchanged.
  - Last, `scripts/verify-package.js` checks the result. buildPlugin.sh exits 0 even when Gradle fails, so the verify
    script fails the build if `app.npk` with `com.rnfs.RNFSPackage` is missing.
- **`VERSION_CODE=1234 npm run build`** stamps the version code into `PluginConfig.json`. CI does this.
- **Don't change `pluginID` in `PluginConfig.json`**, or the device treats the package as a different plugin and the
  stored progress is lost (an export or sync brings it back).
- **CI:** `.github/workflows/supernote-plugin.yml` runs on changes under `devices/supernote-plugin/`, `src/app.html` and
  `src/build.py`. It builds the core when `src/build.py` emits one, tests, builds, verifies and uploads the `.snplg`.

## Layout

| File | What it does |
|---|---|
| `index.js` | Entry point: registers the panel, `PluginManager.init()`, the buttons (toolbar 100 Polski `showType 1`, toolbar 101 Sprawdź `showType 0`, lasso 200 Sprawdź `showType 0`) and the listeners. |
| `App.js` | The panel. Papier rules: black on white, no animation, 36 px prompts, ≥ 54 px targets, 702 × 936 frame. |
| `src/controller.js` | Buttons → snapshot / read / recognise / check / show / record / erase; menu actions. |
| `src/session.js` | The quiz without React or the SDK: round, check, record, misreads, merge, export. |
| `src/strokes.js` | Which strokes are the answer, recognition (with the 117 split), safe erasing. |
| `src/sync.js` | Gist sync. |
| `src/storage.js` | `state.json`, export and import files. |
| `src/device.js` | The only file that touches `sn-plugin-lib`, `react-native-fs` and `XMLHttpRequest`. |
| `src/pad/hub.js` | The bridge between the pad view on screen and the controller (its events in, clear / flush out). |
| `src/pad/adapter.js` | The one import point for parts A (ink view) and B (recognition); stubs until they are merged. |
| `src/pad/stubs.js` | Stand-ins for parts A and B with the contract's interface. Removed from use by the adapter's two lines. |
| `core-stub.js` | The stand-in for `dist/core.js`. |

## Device test checklist (Nomad, Chauvet 3.30.45+)

Note the firmware version and the build (Więcej shows version, code, commit and core). Use the real core, not the
stub, for the language tests.

**Install and start**
- [ ] Add Plugin installs it. Polski and ✓ Sprawdź appear in the NOTE toolbar, and Sprawdź appears in the lasso toolbar.
- [ ] The permission prompts appear when expected. Więcej says *file in the plugin folder* (react-native-fs works).
- [ ] Progress survives closing the note, a reboot and a plugin **update** (Add Plugin with a higher code). If the
      plugin folder is emptied on update, the auto-import from `EXPORT/Polski` should bring the progress back.

**Recognition language (must be Polish).** Settings › Handwriting recognition language set to Polish (pl_PL), with
the device language both English and Polish.
- [ ] Write `mówię`, `się`, `źle`, `żółć`, `Łódź`, `pięć`, `są`, `dziękuję`. Does `recognizeElements` keep every
      ogonek (ą ę ó ś ł ż ź ć ń)?
- [ ] Switch the recognition language to English: do the ogonki disappear? That tells us which setting
      `recognizeElements` follows.
- [ ] Capitals and punctuation: `Jestem Polką.`, `Czy mówisz po polsku?`
- [ ] Short single-letter words and numbers: `a`, `i`, `w`, `z`, `43 lata`.
- [ ] Two lines of writing come back as one answer, in order.
- [ ] Error 116 on first use ("needs Wi-Fi once"), and whether it goes away after one read with Wi-Fi on.

**Deliberate mistakes are not "fixed".** Write these exactly; ODCZYTANO must show the mistake:
- [ ] `Krakowe` (not Krakowie), `mieszkąm`, `z Polska`, `Mam siostre` (no ogonek), `pracujemi`, `Jestem studentam`.
- [ ] If the recogniser corrects any of them, note which ones. That is a pedagogical blocker for that kind of mistake.
- [ ] Źle odczytane appears for a one- or two-letter misread and not for a really wrong answer. Check the list under
      Diagnostyka.

**Time per question.** Więcej › Diagnostyka lists each check with `writeMs`, `readMs`, `recogMs`, `checkMs` and
`totalMs`, plus each erase and snapshot with `ms`.
- [ ] Sprawdź → result on screen (`totalMs`) for a word, and for a sentence (`s4:0`). The Manta measured 0.8–1 s per
      word; the Nomad has never been measured.
- [ ] The whole loop: Dalej → Piszę → panel closes → old answer erased → write → Sprawdź → result. Count the screen
      flashes per question; the target is one per step.
- [ ] The erase: does `deleteLassoElements` persist on the Nomad? (On a Manta, another plugin saw it report success
      without persisting.) Does the lasso box disappear? Is erasing skipped when other ink is inside the box?
- [ ] Is the first page write after opening the panel dropped on the Nomad (seen by another plugin)? Watch for answers
      that were not erased.
- [ ] Undo after the plugin erased an answer: does it still work for your own strokes?
- [ ] Writing within one second of tapping Piszę: is the whole answer read? (The snapshot is taken before the panel
      closes.)
- [ ] Re-open Polski in the middle of an answer to read the cue again, close it, and finish writing. Is everything read?
- [ ] Which stroke-diff method the diagnostics show: `uuid`, or `numInPage (uuids not stable)`.

**JS speed of the core in the plugin runtime (JIT off).** Run Diagnostyka › Test szybkości:
- [ ] `check` ms per call, `plan` ms per round, `mergeS` ms, and `save` ms (JSON of the whole state) with a real log of
      several thousand events.
- [ ] Is anything over ~200 ms? If so, note it. The core's model fit should run on another device and sync.
- [ ] The first Sprawdź of a session: the core builds two caches on its first wrong-sentence check (~0.3 s in Node
      without JIT). The plugin does that once while you write (`warm` in Diagnostyka, with `ms`); is the first
      `checkMs` then no slower than the later ones? In Node without JIT a wrong answer takes 35–120 ms to explain.

**Sync and files**
- [ ] Gist sync with the token (XMLHttpRequest, HTTPS): the first pull, then a push after a round.
- [ ] Do the web app and the plugin then see the same progress and answer log?
- [ ] Eksport writes to `EXPORT/Polski/`. Import from `MyStyle/Polski/` merges. `polski-sync.json` is deleted after
      import.
- [ ] Do `setTimeout` stalls after showing the panel affect anything? (The flow uses none for anything that matters.)

## Device test checklist: the pad screen and flow (part C)

Photograph the screen at each **[photo]**. Note in Więcej which ink the pad got (firmware or view) and which engines
are listed; with the stubs (before parts A and B are merged) only the layout and the error path can be tested.

**Layout (Papier rules)**
- [ ] Opening Polski shows the pad screen straight away: question card on top, the empty pad, the bottom bar. **[photo]**
- [ ] Nothing is grey; the card, pad and bar edges are black; the buttons are big enough to hit with a finger.
- [ ] A long sentence prompt fits the card (it shrinks rather than being cut). Find a `vs:` sentence. **[photo]**
- [ ] The bottom bar: ✕, the round's beads, `n/total`, sync state, Więcej all readable on one line.

**The loop** (time each step on a phone stopwatch, or read Diagnostyka)
- [ ] Write a one-word answer, lift the pen: the result replaces the card after the pause. Count the screen flashes
      between lifting the pen and the result: the target is one. **[photo of the result with the ink under it]**
- [ ] The card and the pad do not move or change size when the result appears, nor when the next question comes.
- [ ] Dalej: the pad is empty and the next question is there, in one change. How long from tap to clean pad?
- [ ] A sentence written with a pause of 2–3 s in the middle: *Read so far …* appears, and writing on finishes the
      same answer (the result reads the whole sentence). **[photo of the held card]**
- [ ] A deliberately wrong short answer to a sentence question: the held card, then Sprawdź shows the result.
- [ ] Popraw: clean pad, same question; write the right answer; the result says *Poprawka: the first answer counts*.
- [ ] On a result, touch the pad with the pen: does it go back to the question, and is the stroke you started kept
      in full, cut, or lost? (Depends on how `clear()` treats a stroke in progress.) **[photo]**
- [ ] Nie wiem: the answer shows, your ink stays; Dalej moves on.
- [ ] Źle odczytane appears for a one- or two-letter misread and not otherwise; it shows up in Diagnostyka › MISREADS.
- [ ] Tap the why: the whole text covers the pad, Zamknij brings the pad back with the ink still there. Does the
      firmware ink draw over the overlay while it is open? **[photo]**
- [ ] Finish a round: Koniec rundy, Nowa runda brings back the pad, empty.

**Errors and edges**
- [ ] With the stub recogniser (or Wi-Fi off before the Polish model is downloaded): *Nie mogę odczytać* with a
      reason, still on the pad; touching it with the pen clears it. **[photo]**
- [ ] Pisz w notatce in the error card or in Więcej: the old question panel with *Piszę na stronie*. Więcej › Pisz w
      panelu brings the pad back. The choice survives closing the note.
- [ ] Write, and close the panel (✕ or back) before the result: reopening shows the question again, nothing recorded.
- [ ] Open Więcej and come back: the pad is empty again (the view is remounted). Is that acceptable on a result?
- [ ] After closing the panel, the note's own pen works normally (the pad released the firmware pen).
- [ ] Diagnostyka: each pad check shows `engine`, `recogMs`, `waitMs`, `totalMs`. Note the typical `totalMs` for a
      word and for a sentence, and how much of it is the 1.2 s pause on top.

## Open questions

- Which language `recognizeElements` uses, and whether it keeps ogonki and mistakes. This decides the trial: if it is not
  Polish, use Route A or C from the research.
- Whether the plugin's own folder survives a plugin update.
- Whether `getElements` uuids are stable between two reads. If not, the numInPage fallback is used; it is weaker if you
  erase older ink while answering.
- The core on Hermes. The whole bundle with the real core compiles with the Hermes compiler of RN 0.79
  (`hermesc -emit-binary`, which also validates the regex literals: `\p{L}`, `\p{Lu}`, `\p{Ll}` and lookbehind
  compile). The core's `class Date extends …` is turned into a `Reflect.construct` call by Metro's Babel preset (raw
  `dist/core.js` does not compile with `hermesc`: no classes). Not run in a Hermes VM yet: the device test is the first
  run. The runtime-built regexes (`new RegExp(…, 'u')` with `\p{L}` and `(?<=…)`) use the same regex engine.
