/* Glue between the buttons, the panel, the page and the quiz. Everything it needs comes in through `deps`, so the
 * whole flow runs in the Node tests with fakes:
 *   core     PolskiCore            sdk     page / lasso / recognition calls (src/device.js `sdk`)
 *   fs       storage (or null)     dir     () -> the plugin's own folder
 *   ui       showPanel / closePanel        perm   name -> Promise<boolean> (asks when needed)
 *   http     for the gist          now     clock         info   core info (src/core/info.json) and build info
 *
 * The flow (one screen change per step where the SDK allows it):
 *   Polski (toolbar)  the host opens the panel: the question (or the result still waiting for Dalej)
 *   Piszę / closing   the panel closes; the last answer is erased (only if the lasso catches exactly its strokes);
 *                     a snapshot of the page is taken
 *   Sprawdź (toolbar, or in the panel, or on a lasso)
 *                     the new strokes are read and recognised, PolskiCore.check runs, and only then the panel opens on
 *                     the result: no "reading…" screen in between
 *   Dalej / Źle odczytane
 *                     recorded (Źle odczytane counts as right and is logged), the next question in the same panel
 */
'use strict';

const {createSession, emptyState} = require('./session');
const strokes = require('./strokes');
const {memoryFs, createStore, exportFiles, readImport} = require('./storage');
const {syncGist} = require('./sync');
const {createUpdater} = require('./coreupdate');

function createController(deps) {
  const {sdk, ui, perm = async () => true, http, now = Date.now, info = {}} = deps;
  let core = deps.core;
  const fs = deps.fs || memoryFs();
  const pub = deps.publicDirs || {exportDir: '/storage/emulated/0/EXPORT/Polski', importDirs: ['/storage/emulated/0/MyStyle/Polski', '/storage/emulated/0/EXPORT/Polski']};
  let store = null, session = null, route = 'main', readErr = null, busy = false, flash = '', speed = null, starting = false;
  /* the core in use: the bundled one, or a newer one fetched over Wi-Fi (src/coreupdate.js), swapped in between rounds */
  let updater = null, pendingCore = null;
  const coreState = {source: 'bundled', version: String(info.version || core.version || ''), msg: '', at: null};
  const subs = new Set();
  const emit = () => subs.forEach(f => { try { f(); } catch (e) { /* a view error must not stop the flow */ } });

  async function persist() {
    if (!store) return;
    try { await store.save(session.snapshotState()); }
    catch (e) { flash = 'Could not save: ' + String(e && e.message || e); }
  }

  let initP = null;
  const init = () => initP || (initP = doInit());
  async function doInit() {
    const dir = deps.dir ? await deps.dir() : '/polski';
    store = createStore({fs, dir, now});
    let saved = null; try { saved = await store.load(); } catch (e) { saved = null; }
    const dev = saved && saved.dev || 'sn' + Math.floor(Math.random() * 46656).toString(36).padStart(3, '0');
    session = createSession({core, now, state: saved || emptyState(dev)});
    /* nothing stored here yet (first install, or an update that emptied the plugin folder): take in the last export */
    if (!saved && store.persistent) { try { await importNow({quiet: true, ask: false}); } catch (e) { /* nothing to import */ } }
    if (!session.state().queue.length) session.newRound();
    await persist();
    emit();
    if (!info.stub && deps.autoUpdate !== false) {
      updater = createUpdater({http, fs, dir, bundled: core, now, perm, base: deps.updateBase});
      backgroundCore();
    }
  }

  /* after the first screen: the kept newer core, then a look for an even newer one (at most every 6 hours) */
  async function backgroundCore() {
    try {
      const kept = await updater.loadKept();
      if (kept && kept.core) { pendingCore = kept; session.diag({kind: 'core', loaded: kept.version, ms: kept.ms}); swapIfIdle(); }
      else if (kept && kept.error) { coreState.msg = 'kept core removed: ' + kept.error; session.diag({kind: 'error', where: 'core', msg: kept.error}); }
      await checkCore({quiet: true});
    } catch (e) { session.diag({kind: 'error', where: 'core', msg: String(e && e.message || e)}); }
  }

  async function checkCore({quiet = false, force = false} = {}) {
    if (!updater) { if (!quiet) { flash = 'Content updates are off in this build.'; emit(); } return null; }
    if (!quiet) { busy = true; emit(); }
    const r = await updater.check({current: pendingCore || {version: coreState.version}, force: force || !quiet});
    if (r.status === 'new') { pendingCore = {core: r.core, version: r.version, at: now()}; swapIfIdle(); }
    if (r.status !== 'skip' || !quiet) coreState.msg = r.status === 'new' ? (coreState.version === r.version ? 'Updated to ' + r.version : 'New content ' + r.version + ': from the next round') : r.msg;
    session.diag({kind: 'coreCheck', status: r.status, version: r.version || null, msg: r.msg});
    if (!quiet) { busy = false; flash = coreState.msg; }
    emit();
    return r;
  }

  /* only between rounds, so a question is never checked by another core than the one that asked it */
  function swapIfIdle(force = false) {
    if (!pendingCore || !session) return false;
    const name = session.screen().name;
    if (!force && name !== 'empty' && name !== 'roundEnd') return false;
    core = pendingCore.core;
    session = createSession({core, now, state: session.snapshotState()});
    coreState.source = 'live'; coreState.version = pendingCore.version; coreState.at = pendingCore.at || now();
    coreState.msg = 'Content ' + pendingCore.version + ' (updated over Wi-Fi)';
    pendingCore = null;
    emit();
    return true;
  }

  async function forgetCore() {
    if (updater) await updater.forget();
    flash = 'Back to the content that came with the plugin after a restart of the plugin.'; emit();
  }

  const st = () => session.state();

  /* ---- what the panel shows ---- */
  function view() {
    if (!session) return {name: 'loading'};
    const s = st();
    const base = {
      flash, busy,
      status: {
        persistent: !!store && store.persistent, stub: !!info.stub, coreVersion: coreState.version || String(core.version || ''), coreSource: coreState.source, coreMsg: coreState.msg, corePending: pendingCore ? pendingCore.version : null,
        syncAt: s.sync.lastAt, syncMsg: s.sync.msg, hasToken: !!s.sync.token, erase: s.settings.erase !== false,
        writing: !!(s.snap && s.cur && s.snap.q === s.cur.id && s.snap.qAt === s.cur.shownAt),
      },
    };
    if (route === 'menu') return {...base, name: 'menu', gist: s.sync.gist, logCount: session.logCount(), logCodec: session.hasLogCodec, misreads: s.misreads.length, build: info.build || null};
    if (route === 'diag') return {...base, name: 'diag', diag: s.diag.slice().reverse(), speed, info, misreads: s.misreads.slice(-20).reverse()};
    if (route === 'token') return {...base, name: 'token', gist: s.sync.gist};
    if (route === 'readError') return {...base, name: 'readError', err: readErr, q: session.screen().q};
    return {...base, ...session.screen()};
  }

  function setFlash(m) { flash = m || ''; }

  /* ---- buttons ---- */
  async function onButton(id) {
    await init();                  // a press can come before the stored progress is loaded
    if (id === 100) return open();
    if (id === 101) return check('page');
    if (id === 200) return check('lasso');
  }

  /* the host has opened the panel */
  function open() {
    route = 'main'; flash = '';
    const sc = session.screen();
    if (sc.name === 'empty') session.newRound();
    emit();
  }

  /* Piszę: snapshot the page while the panel still covers it (so nothing written in the first second is missed), close
     the panel, then erase the last answer */
  async function write() {
    if (!(await startWriting({panelOpen: true}))) await ui.closePanel();
  }

  /* Piszę, or the panel was closed (back, gesture). On a question: snapshot the page, erase the last answer (only if the
     lasso catches exactly its strokes). Once per question, so opening the panel again to re-read the cue does not hide
     what is already written. Returns true when it closed the panel itself. */
  async function startWriting({panelOpen = false} = {}) {
    if (!session || route !== 'main' || starting) return false;
    const s = st(), sc = session.screen();
    if (sc.name !== 'question' || !s.cur) return false;
    if (s.snap && s.snap.q === s.cur.id && s.snap.qAt === s.cur.shownAt) return false;
    starting = true;
    try { return await beginAnswer(s, panelOpen); } finally { starting = false; }
  }
  async function beginAnswer(s, panelOpen) {
    if (!(await perm('FILE:READ'))) { flash = 'The plugin needs permission to read the note.'; emit(); return false; }
    const t1 = now();
    try {
      const snap = await strokes.takeSnapshot(sdk, now);
      s.snap = {...snap, q: s.cur.id, qAt: s.cur.shownAt, erased: 0};
      session.diag({kind: 'snapshot', strokes: snap.count, ms: now() - t1});
    } catch (e) { session.diag({kind: 'error', where: 'snapshot', code: e.code, msg: String(e && e.message || e)}); }
    if (panelOpen) await ui.closePanel();
    /* lasso calls are unreliable while the panel is up (904 after a few seconds there), so the erase comes after closing */
    if (s.settings.erase !== false && s.lastAnswer) {
      const t0 = now();
      try {
        const size = await strokes.pageSize(sdk, s.lastAnswer.path, s.lastAnswer.page);
        const r = await strokes.eraseAnswer(sdk, s.lastAnswer, size);
        if (r.erased && s.snap) s.snap.erased = r.count || 0;
        session.diag({kind: 'erase', ...r, ms: now() - t0});
      } catch (e) { session.diag({kind: 'erase', erased: false, why: String(e && e.message || e), ms: now() - t0}); }
      s.lastAnswer = null;
    }
    session.warm();
    await persist();
    return panelOpen;
  }

  /* Sprawdź: read, recognise, check; then show the result in one go */
  async function check(source) {
    if (busy || !session) return;
    const sc = session.screen();
    if (sc.name !== 'question') { route = 'main'; emit(); await ui.showPanel(); return; }
    busy = true;
    const s = st(), t0 = now();
    let got = null;
    try {
      if (!(await perm('FILE:READ'))) throw new strokes.ReadError(1503, 'no read permission');
      got = source === 'lasso' ? await strokes.lassoStrokes(sdk) : await strokes.newStrokes(sdk, s.snap);
      if (!got.strokes.length) throw new strokes.ReadError('none', 'no strokes');
      const t1 = now();
      const size = await strokes.pageSize(sdk, got.path, got.page);
      const rec = await strokes.recognise(sdk, got.strokes, size);
      const t2 = now();
      session.submit(rec.text, {source, timing: {
        writeMs: s.snap && s.snap.q === s.cur.id ? t0 - s.snap.at : null, readMs: t1 - t0, recogMs: t2 - t1,
        calls: rec.stats.calls, strokes: got.strokes.length, method: got.method}});
      route = 'main'; readErr = null; flash = '';
      emit();
      await ui.showPanel();
      const last = s.diag[s.diag.length - 1]; if (last && last.kind === 'check') last.totalMs = now() - t0;
      /* while the result is read: where the answer is, to erase it when the next question starts */
      try {
        const rect = await strokes.boundsOf(got.strokes);
        s.lastAnswer = rect ? {path: got.path, page: got.page, rect, nums: got.strokes.map(el => el.numInPage | 0)} : null;
      } catch (e) { s.lastAnswer = null; }
      await persist();
    } catch (e) {
      readErr = {code: e && e.code != null ? e.code : '?', text: strokes.READ_ERRORS[e && e.code] || String(e && e.message || e), source};
      session.diag({kind: 'readError', code: readErr.code, msg: String(e && e.message || e), source, ms: now() - t0});
      route = 'readError';
      emit();
      await ui.showPanel();
      await persist();
    } finally {
      if (got) await strokes.recycleAll(sdk, got.strokes);
      busy = false;
      emit();
    }
  }

  /* after a read error: back to the page, the snapshot stays (so what is written still counts) */
  async function retry() { route = 'main'; readErr = null; emit(); await ui.closePanel(); }

  async function dontKnow() { route = 'main'; session.dontKnow(); emit(); await persist(); }

  async function resolve(choice) {
    session.resolve(choice);
    const sc = session.screen();
    emit();
    await persist();
    if (sc.name === 'roundEnd') {
      swapIfIdle();
      await autoExport();
      if (st().sync.token) syncNow({quiet: true});
      if (updater) checkCore({quiet: true});
    }
  }
  const next = () => resolve('next');
  const misread = () => resolve('misread');

  /* a new round drops the current question, so the new core can come in here */
  async function newRound() { route = 'main'; swapIfIdle(true); session.newRound(); emit(); await persist(); }

  /* ---- menu ---- */
  function go(r) { route = r; flash = ''; emit(); }

  async function syncNow({quiet} = {}) {
    const s = st();
    if (!s.sync.token) { if (!quiet) { flash = 'Add a GitHub token first.'; emit(); } return; }
    if (!(await perm('INTERNET'))) { flash = 'The plugin needs network permission to sync.'; emit(); return; }
    busy = true; emit();
    try {
      const r = await syncGist({http, token: s.sync.token, gistId: s.sync.gist, session, allowPush: !info.stub});
      s.sync.gist = r.gistId; s.sync.lastAt = now();
      s.sync.msg = r.held.length ? `Pulled. Not sent with the stub core: ${r.held.join(', ')}` : r.pushed.length ? `Synced (sent ${r.pushed.join(', ')})` : 'Synced, nothing new to send';
      if (r.pulled.remoteLogNewer) s.sync.msg += ' · the gist log is from a newer app: left alone';
      session.diag({kind: 'sync', pushed: r.pushed, held: r.held, ...r.pulled});
    } catch (e) {
      s.sync.msg = String(e && e.message || e);
      session.diag({kind: 'error', where: 'sync', msg: s.sync.msg});
    } finally {
      busy = false;
      if (!quiet) flash = s.sync.msg;
      await persist();
      emit();
    }
  }

  function setToken(token, gist) {
    const s = st();
    s.sync.token = String(token || '').trim(); s.sync.gist = String(gist || '').trim();
    route = 'menu'; flash = s.sync.token ? 'Token saved.' : 'Token removed.';
    emit(); return persist();
  }

  function toggleErase() { const s = st(); s.settings.erase = s.settings.erase === false; emit(); return persist(); }

  async function exportNow({quiet} = {}) {
    if (!(await perm('FILE:WRITE'))) { if (!quiet) { flash = 'The plugin needs permission to write files.'; emit(); } return null; }
    try {
      const written = await exportFiles(fs, pub.exportDir, session.exportData());
      if (!quiet) flash = `Saved to EXPORT/Polski: ${written.join(', ')}`;
      emit(); return written;
    } catch (e) { if (!quiet) { flash = 'Export failed: ' + String(e && e.message || e); emit(); } return null; }
  }
  /* after each round, if writing files is already allowed: a copy that survives a reinstall */
  const autoExport = () => exportNow({quiet: true});

  async function importNow({quiet, ask = true} = {}) {
    if (ask && !(await perm('FILE:READ'))) { flash = 'The plugin needs permission to read files.'; emit(); return null; }
    const sets = await readImport(fs, pub.importDirs);
    const done = [];
    for (const set of sets) {
      const r = session.mergeRemote({S: set.S, answers: set.answers, extra: set.extra});
      if (set.sync && set.sync.token) {
        st().sync.token = String(set.sync.token).trim(); if (set.sync.gist) st().sync.gist = String(set.sync.gist).trim();
        /* the token should not lie around in MyStyle */
        if (await perm('FILE:DELETE')) { try { await fs.unlink(set.dir + '/polski-sync.json'); } catch (e) { /* stays */ } }
        done.push('token');
      }
      done.push(...set.from.map(p => p.split('/').slice(-2).join('/')));
      session.diag({kind: 'import', from: set.from, ...r});
    }
    if (!quiet) flash = done.length ? 'Merged: ' + done.join(', ') : 'Nothing to import in MyStyle/Polski or EXPORT/Polski.';
    await persist(); emit();
    return done;
  }

  /* how fast the core runs in this JS engine (the plugin runtime has no JIT) */
  function speedTest() {
    const ids = (core.items() || []).map(it => it.id).slice(0, 50);
    const time = (n, f) => { const t0 = now(); for (let i = 0; i < n; i++) f(i); return (now() - t0) / n; };
    const answers = ['', 'mówię', 'Jestem studentem', 'Mam siostre', 'zupełnie źle'];
    speed = {
      at: now(), items: ids.length,
      checkMs: ids.length ? +time(200, i => core.check(ids[i % ids.length], answers[i % answers.length])).toFixed(2) : null,
      planMs: +time(10, () => core.plan(st().S, now())).toFixed(1),
      mergeMs: +time(10, () => core.mergeS(st().S, st().S)).toFixed(1),
      saveMs: +time(3, () => JSON.stringify(session.snapshotState())).toFixed(1),
      logEvents: session.logCount(),
    };
    session.diag({kind: 'speed', ...speed});
    emit();
  }

  return {
    init, view, subscribe: f => { subs.add(f); return () => subs.delete(f); },
    onButton, onClosed: () => startWriting({panelOpen: false}), open, write, check, retry, dontKnow, next, misread, newRound,
    go, syncNow, setToken, toggleErase, exportNow, importNow, speedTest, setFlash, checkCore, forgetCore,
    _core: () => core,
    _session: () => session,
  };
}

module.exports = {createController};
