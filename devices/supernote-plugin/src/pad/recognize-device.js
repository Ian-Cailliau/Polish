/* The recogniser's deps on the Nomad (src/pad/recognize.js gets everything through these): the SDK calls that build
 * stroke elements and run recognizeElements, and the native module PolskiInkRecognizer (ML Kit Digital Ink, pl).
 * Like src/device.js, this is one of the files that touch sn-plugin-lib and native modules; the logic is in
 * recognize.js (Node tests).
 *
 * SDK facts used (sn-plugin-lib 0.2.3 source, CommAPIModule.java):
 *   - createElement(0) puts a new stroke Element (uuid, numInPage 1, empty Stroke) into the plugin's native element
 *     cache and returns its map with ElementDataAccessors for the point arrays;
 *   - opElementPointData(uuid, dataType, op, index, subIndex, values) edits that cached element: dataType 2 sample
 *     points (int x/y, page px), 3 pressures (short), 7 recognition points ({x, y, flag, timestamp}, lower case: the
 *     Java reader ignores the X/Y/Flag keys of the TS type); op 1 ADD appends all `values` in one call, 0 = size;
 *   - recognizeElements(elements, size) hands the element maps and the plugin app to the host, which finds the
 *     elements in that same cache by uuid (as insertElements does for createElement elements); a page size the
 *     firmware doesn't know is refused (getRealMaxX, unknown pageSize);
 *   - recycleElement(uuid) removes it from the cache (else the cache fills: 206).
 */
import {Dimensions, NativeModules, PixelRatio, TurboModuleRegistry} from 'react-native';
import {PluginCommAPI, PluginFileAPI} from 'sn-plugin-lib';
const {createRecognizer} = require('./recognize');

const NATIVE_SDK = (() => {
  try { return NativeModules.NativePluginAPI || (TurboModuleRegistry.get && TurboModuleRegistry.get('NativePluginAPI')) || null; } catch (e) { return null; }
})();
const POINTS = 2, PRESSURES = 3, RECOGN = 7;
const OP_SIZE = 0, OP_ADD = 1;

const res = r => {
  if (r && typeof r === 'object' && 'success' in r) return r.success ? {ok: true, value: r.result} : {ok: false, code: r.error && r.error.code, message: r.error && r.error.message};
  return {ok: r !== false && r != null, value: r};
};
const call = async f => { try { return res(await f()); } catch (e) { return {ok: false, code: e && e.code, message: String(e && e.message || e)}; } };

/* Known page sizes (portrait, px). The Nomad (A6 X2) and the A5 X2 share 1404 × 1872; the Manta is 1920 × 2560. */
const PAGES = [{width: 1404, height: 1872}, {width: 1920, height: 2560}];
function screenPage() {
  const s = Dimensions.get('screen'), k = PixelRatio.get();
  const w = Math.round(Math.min(s.width, s.height) * k), h = Math.round(Math.max(s.width, s.height) * k);
  const best = PAGES.map(p => ({p, d: Math.abs(p.width - w) + Math.abs(p.height - h)})).sort((a, b) => a.d - b.d)[0];
  return best.d < 200 ? best.p : PAGES[0];
}

let pageCache = null;
async function pageSize() {
  if (pageCache) return pageCache;
  /* the open note's page (exactly what the firmware knows), else the screen's (the page is shown 1:1) */
  const path = await call(() => PluginCommAPI.getCurrentFilePath());
  const page = await call(() => PluginCommAPI.getCurrentPageNum());
  if (path.ok && path.value && page.ok) {
    const sz = await call(() => PluginFileAPI.getPageSize(path.value, page.value | 0));
    if (sz.ok && sz.value && sz.value.width > 0) { pageCache = {width: sz.value.width | 0, height: sz.value.height | 0, from: 'note'}; return pageCache; }
  }
  pageCache = {...screenPage(), from: 'screen'};
  return pageCache;
}

let verified = false;
export const sdkInk = {
  createStroke: async () => {
    const r = await call(() => PluginCommAPI.createElement(0));
    if (r.ok && r.value && r.value.stroke) { r.value.stroke.penType = 10; r.value.stroke.penColor = 0; }   // fineliner, black
    return r.ok && !r.value ? {ok: false, code: 'create', message: 'createElement(0) returned nothing'} : r;
  },
  writePoints: async (el, {points, pressures, recogn}) => {
    try {
      const op = NATIVE_SDK && NATIVE_SDK.opElementPointData;
      if (op) {
        const a = await op(el.uuid, POINTS, OP_ADD, [], [], points);
        if (a !== true) return {ok: false, code: 'points', message: 'opElementPointData(ADD) refused the points'};
        if (pressures && pressures.length) await op(el.uuid, PRESSURES, OP_ADD, [], [], pressures);
        if (recogn && recogn.length) await op(el.uuid, RECOGN, OP_ADD, [], [], recogn.map((p, i) => ({x: p.x, y: p.y, flag: 0, timestamp: i * 8})));
        if (!verified) {                                       // once: did the write really land in the cache?
          const n = await op(el.uuid, POINTS, OP_SIZE, [], [], []);
          if (n !== points.length) return {ok: false, code: 'points', message: `wrote ${points.length} points, the element has ${n}`};
          verified = true;
        }
        return {ok: true};
      }
      /* no direct module: the element's own accessor, one point per call (slow, but the same native op) */
      const acc = el.stroke && el.stroke.points;
      if (!acc || typeof acc.add !== 'function') return {ok: false, code: 'no-accessor', message: 'the element has no point accessor'};
      for (let i = 0; i < points.length; i++) if (!(await acc.add(i, points[i]))) return {ok: false, code: 'points', message: `point ${i} not written`};
      return {ok: true};
    } catch (e) { return {ok: false, code: 'points', message: String(e && e.message || e)}; }
  },
  recognize: (els, size) => call(() => PluginCommAPI.recognizeElements(els, size)),
  recycle: async el => { try { if (el && el.uuid) PluginCommAPI.recycleElement(el.uuid); } catch (e) { /* already gone */ } },
  pageSize,
};

/* ML Kit Digital Ink (pl) in our native module; null when the package was built without it */
const ML = NativeModules.PolskiInkRecognizer || null;
export const mlkitInk = ML ? {
  status: () => ML.status(),
  download: () => ML.download(),
  recognize: (strokes, area, preContext) => ML.recognize(strokes, area, preContext || ''),
} : null;

export function createDeviceRecognizer(opts = {}) {
  return createRecognizer({sdk: sdkInk, mlkit: mlkitInk, pxPerDp: PixelRatio.get(), ...opts});
}

/* one shared recogniser for the pad and the probe (the order is a setting: setOrder) */
export const recognizer = createDeviceRecognizer();
export const hasMlkitModule = !!ML;
export const hasDirectPointOp = !!(NATIVE_SDK && NATIVE_SDK.opElementPointData);
