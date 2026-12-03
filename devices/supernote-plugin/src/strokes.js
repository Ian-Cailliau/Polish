/* Reading the answer from NOTE: which strokes are the answer, recognising them, erasing them afterwards.
 * Works through a small `sdk` object (src/device.js on the Supernote, fakes in the tests). Every sdk call answers
 * {ok, value} or {ok: false, code, message}.
 *
 * Answer strokes (page mode): the strokes on the page that were not there when writing started (the snapshot taken when
 * the question panel closed). Keys: the element uuid; if the uuids turn out not to be stable between two reads (every
 * stroke looks new), numInPage above the snapshot's highest number. Which way was used goes into the diagnostics.
 * Lasso mode: exactly the lassoed strokes.
 */
'use strict';

const STROKE = 0;
const isStroke = el => el && el.type === STROKE;
const keyOf = el => (el && el.uuid ? 'u:' + el.uuid : 'n:' + (el && el.numInPage));

async function recycleAll(sdk, els) {
  for (const el of els || []) { try { if (el && typeof el.recycle === 'function') await el.recycle(); else if (sdk.recycle) await sdk.recycle(el); } catch (e) { /* already freed */ } }
}

class ReadError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

async function where(sdk) {
  const p = await sdk.currentPath(); if (!p.ok || !p.value) throw new ReadError(p.code || 105, p.message || 'No note is open.');
  const g = await sdk.currentPage(); if (!g.ok) throw new ReadError(g.code, g.message || 'No current page.');
  return {path: p.value, page: g.value | 0};
}

async function pageElements(sdk, path, page) {
  const r = await sdk.elements(page, path);
  if (!r.ok) throw new ReadError(r.code, r.message || 'Could not read the page.');
  return Array.isArray(r.value) ? r.value : [];
}

/* what is on the page now (taken when writing starts) */
async function takeSnapshot(sdk, now = Date.now) {
  const {path, page} = await where(sdk);
  const els = await pageElements(sdk, path, page);
  const strokes = els.filter(isStroke);
  const snap = {path, page, keys: strokes.map(keyOf), maxNum: strokes.reduce((m, el) => Math.max(m, el.numInPage | 0), 0), count: strokes.length, at: now()};
  await recycleAll(sdk, els);
  return snap;
}

/* the strokes written since the snapshot. The caller recycles `strokes` when done. */
async function newStrokes(sdk, snap) {
  const {path, page} = await where(sdk);
  const els = await pageElements(sdk, path, page);
  const strokes = els.filter(isStroke);
  let picked, method;
  if (!snap || snap.path !== path || snap.page !== page) { picked = strokes; method = 'whole page (page changed)'; }
  else {
    const old = new Set(snap.keys || []);
    picked = strokes.filter(el => !old.has(keyOf(el)));
    method = 'uuid';
    if (snap.count > 0 && picked.length === strokes.length && strokes.length > 0) {
      /* the erased last answer held the highest numbers, so new strokes start above maxNum - erased whether or not the
         note renumbered after the delete */
      const floor = snap.maxNum - (snap.erased || 0);
      picked = strokes.filter(el => (el.numInPage | 0) > floor);
      method = 'numInPage (uuids not stable)';
    }
  }
  const keep = new Set(picked);
  await recycleAll(sdk, els.filter(el => !keep.has(el)));
  return {path, page, strokes: picked, method, onPage: strokes.length};
}

async function lassoStrokes(sdk) {
  const r = await sdk.lassoElements();
  if (!r.ok) throw new ReadError(r.code, r.message || 'Nothing lassoed.');
  const els = Array.isArray(r.value) ? r.value : [];
  const strokes = els.filter(isStroke);
  const keep = new Set(strokes);
  await recycleAll(sdk, els.filter(el => !keep.has(el)));
  const {path, page} = await where(sdk);
  return {path, page, strokes, method: 'lasso', onPage: null};
}

async function pageSize(sdk, path, page) {
  const r = await sdk.pageSize(path, page);
  if (!r.ok || !r.value || !r.value.width) throw new ReadError(r.code, r.message || 'No page size.');
  return {width: r.value.width | 0, height: r.value.height | 0};
}

/* recognizeElements with the page size; 117 (recognition failed) on a group is often fixed by splitting it, as Ink2Task
   does: halves in writing order, so the words stay in order */
async function recognise(sdk, strokes, size, depth = 0, stats = {calls: 0}) {
  stats.calls++;
  const r = await sdk.recognize(strokes, size);
  if (r.ok) return {text: String(r.value == null ? '' : r.value), stats};
  if (r.code === 117 && strokes.length > 1 && depth < 4) {
    const mid = Math.ceil(strokes.length / 2);
    const a = await recognise(sdk, strokes.slice(0, mid), size, depth + 1, stats);
    const b = await recognise(sdk, strokes.slice(mid), size, depth + 1, stats);
    return {text: [a.text, b.text].filter(Boolean).join(' '), stats};
  }
  throw new ReadError(r.code, r.message || 'Recognition failed.');
}

/* the answer's bounding box in page pixels (read after the result is on screen, to erase it later) */
async function boundsOf(strokes) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const el of strokes) {
    const pts = el.stroke && el.stroke.points; if (!pts) continue;
    const n = await pts.size(); if (!(n > 0)) continue;
    const arr = await pts.getRange(0, n);
    for (const p of arr || []) { if (!p) continue; if (p.x < l) l = p.x; if (p.x > r) r = p.x; if (p.y < t) t = p.y; if (p.y > b) b = p.y; }
  }
  return isFinite(l) ? {left: l, top: t, right: r, bottom: b} : null;
}

/* erases the last answer: lasso its box, and delete only if the lasso caught exactly the answer's strokes (never other
   ink that happens to sit inside the box). Never deletePageElements (it unbinds the plugin and clears Undo). */
async function eraseAnswer(sdk, last, size, margin = 10) {
  if (!last || !last.rect) return {erased: false, why: 'nothing to erase'};
  const {path, page} = await where(sdk);
  if (path !== last.path || page !== last.page) return {erased: false, why: 'another page is open'};
  const W = size ? size.width : Infinity, H = size ? size.height : Infinity;
  const rect = {
    left: Math.max(0, Math.floor(last.rect.left - margin)), top: Math.max(0, Math.floor(last.rect.top - margin)),
    right: Math.min(W - 1, Math.ceil(last.rect.right + margin)), bottom: Math.min(H - 1, Math.ceil(last.rect.bottom + margin)),
  };
  const sel = await sdk.lassoRect(rect);
  if (!sel.ok) return {erased: false, why: `lasso failed (${sel.code})`};
  const got = await sdk.lassoElements();
  const els = got.ok && Array.isArray(got.value) ? got.value : [];
  const nums = els.map(el => el.numInPage | 0).sort((a, b) => a - b).join(',');
  const want = (last.nums || []).slice().sort((a, b) => a - b).join(',');
  const exact = els.length > 0 && els.every(isStroke) && nums === want;
  await recycleAll(sdk, els);
  if (!exact) { await sdk.lassoClear(); return {erased: false, why: els.length ? 'other ink inside the box: left alone' : 'lasso caught nothing'}; }
  const d = await sdk.lassoDelete();
  return d.ok ? {erased: true, count: els.length} : {erased: false, why: `delete failed (${d.code})`};
}

const READ_ERRORS = {
  116: 'Handwriting recognition needs Wi-Fi once to activate. Turn on Wi-Fi and try again.',
  117: 'The recogniser could not read this. Write a bit larger or more slowly and try again.',
  900: 'Nothing is lassoed.',
  1503: 'The plugin may not read the note yet (permission).',
  none: 'No new writing found on this page since the question was shown.',
};

module.exports = {takeSnapshot, newStrokes, lassoStrokes, pageSize, recognise, boundsOf, eraseAnswer, recycleAll, keyOf, ReadError, READ_ERRORS};
