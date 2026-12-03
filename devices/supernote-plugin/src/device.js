/* The only file that touches sn-plugin-lib, react-native-fs and XMLHttpRequest. Everything else gets these as plain
 * objects (see src/controller.js), so it runs in Node tests too.
 * SDK facts used (sn-plugin-lib 0.2.3, docs.supernote.com, and sn-word-games' device notes):
 *   - most calls answer {success, result, error: {code, message}}; PluginManager calls answer plain values;
 *   - getElements(page, path) (page first!), getPageSize(path, page); coordinates are page pixels in 0.2.x;
 *   - every element sits in a native cache until recycle() (else error 206);
 *   - recognizeElements(elements, {width, height}) with the PAGE size;
 *   - lassoElements(rect) selects only strokes fully inside; setLassoBoxState(2) removes the box;
 *   - permissions: declared in PluginConfig.json uses-permissions, then requestPermission (1 once, 2 always = granted);
 *   - requests that carry the token use XMLHttpRequest with withCredentials = false (no shared cookie store).
 */
'use strict';
import {PluginManager, PluginCommAPI, PluginFileAPI, NativeUIUtils} from 'sn-plugin-lib';

let RNFS = null;
try { RNFS = require('react-native-fs'); if (!RNFS || !RNFS.writeFile || !RNFS.DocumentDirectoryPath) RNFS = null; } catch (e) { RNFS = null; }

const res = r => {
  if (r && typeof r === 'object' && 'success' in r) return r.success ? {ok: true, value: r.result} : {ok: false, code: r.error && r.error.code, message: r.error && r.error.message};
  return {ok: r !== false && r != null, value: r};
};
const call = async f => { try { return res(await f()); } catch (e) { return {ok: false, code: e && e.code, message: String(e && e.message || e)}; } };

export const sdk = {
  currentPath: () => call(() => PluginCommAPI.getCurrentFilePath()),
  currentPage: () => call(() => PluginCommAPI.getCurrentPageNum()),
  elements: (page, path) => call(() => PluginFileAPI.getElements(page, path)),
  pageSize: (path, page) => call(() => PluginFileAPI.getPageSize(path, page)),
  recognize: (els, size) => call(() => PluginCommAPI.recognizeElements(els, size)),
  lassoElements: () => call(() => PluginCommAPI.getLassoElements()),
  lassoRect: rect => call(() => PluginCommAPI.lassoElements(rect)),
  lassoDelete: () => call(() => PluginCommAPI.deleteLassoElements()),
  lassoClear: () => call(() => PluginCommAPI.setLassoBoxState(2)),
  recycle: el => call(() => (el && el.recycle ? el.recycle() : null)),
};

export const ui = {
  showPanel: () => call(() => PluginManager.showPluginView()),
  closePanel: () => call(() => PluginManager.closePluginView()),
  dialog: (text, ok = 'OK') => call(() => NativeUIUtils.showRattaDialog(text, '', ok, false)),
};

const PERM = p => 'plugin.permission.' + p;
export async function ensurePermission(name) {
  try {
    const has = await PluginManager.hasPermission(PERM(name));
    if (has === 1 || has === 2) return true;
    const got = await PluginManager.requestPermission(PERM(name));
    return got === 1 || got === 2;
  } catch (e) { return false; }
}

export async function pluginDir() {
  try { const d = await PluginManager.getPluginDirPath(); if (d) return String(d).replace(/\/$/, ''); } catch (e) { /* below */ }
  return RNFS ? RNFS.DocumentDirectoryPath + '/polski' : '/polski';
}

export async function deviceType() { try { return await PluginManager.getDeviceType(); } catch (e) { return -1; } }

/* PAD-INK: the note's pen ({type, width, color}) that the pad sets back as it gives the pen back; null when unknown */
export async function notePen() { try { return require('./pad/ink').penOf(await PluginCommAPI.getPenInfo()); } catch (e) { return null; } }

/* react-native-fs in the shape src/storage.js expects */
export const fs = RNFS ? {
  persistent: true,
  exists: p => RNFS.exists(p),
  readFile: p => RNFS.readFile(p, 'utf8'),
  writeFile: (p, t) => RNFS.writeFile(p, t, 'utf8'),
  moveFile: (a, b) => RNFS.moveFile(a, b),
  copyFile: (a, b) => RNFS.copyFile(a, b),
  unlink: p => RNFS.unlink(p),
  mkdir: p => RNFS.mkdir(p),
  stat: p => RNFS.stat(p),
} : null;

export const PUBLIC = {
  exportDir: '/storage/emulated/0/EXPORT/Polski',
  importDirs: ['/storage/emulated/0/MyStyle/Polski', '/storage/emulated/0/EXPORT/Polski'],
};

/* HTTPS through XMLHttpRequest: no cookies, native timeout (JS timers can stall after the panel was shown) */
export function http(method, url, {headers = {}, body, timeout = 20000} = {}) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(method, url);
    x.withCredentials = false;
    x.timeout = timeout;
    Object.keys(headers).forEach(k => x.setRequestHeader(k, headers[k]));
    x.onload = () => resolve({status: x.status, text: x.responseText || ''});
    x.onerror = () => reject(new Error('network'));       // never the headers: they hold the token
    x.ontimeout = () => reject(new Error('timeout'));
    x.onabort = () => reject(new Error('abort'));
    x.send(body == null ? null : body);
  });
}

export function registerButtons(icons) {
  const safe = (f, what) => { try { Promise.resolve(f()).catch(() => {}); } catch (e) { console.warn('registerButton ' + what, e); } };
  // toolbar: Polski opens the panel (the host shows it: showType 1)
  safe(() => PluginManager.registerButton(1, ['NOTE'], {id: 100, name: 'Polski', icon: icons.polski, showType: 1}), 'Polski');
  // toolbar: Sprawdź reads first and then shows the result itself (showType 0: one screen change)
  safe(() => PluginManager.registerButton(1, ['NOTE'], {id: 101, name: 'Sprawdź', icon: icons.check, showType: 0}), 'Sprawdź');
  // lasso toolbar: Sprawdź on the lassoed strokes
  safe(() => PluginManager.registerButton(2, ['NOTE'], {id: 200, name: 'Sprawdź', icon: icons.check, editDataTypes: [0], showType: 0}), 'Sprawdź (lasso)');
}

export function listen({onButton, onClosed}) {
  PluginManager.registerButtonListener({onButtonPress: e => onButton(e && e.id)});
  // 3 = stop, 4 = unmounted: the panel was closed (button, back or gesture)
  PluginManager.registerPluginLifeListener({onMsg: msg => { const s = msg && (msg.state != null ? msg.state : msg.data && msg.data.state); if (s === 3 || s === 4) onClosed(); }});
}

export const hasFs = !!RNFS;
