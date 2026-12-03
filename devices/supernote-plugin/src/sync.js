/* Sync with Ian's private gist, the same one the web app uses (description 'polski-test-1 progress'):
 *   progress.json  = S (merged with PolskiCore.mergeS, as the web app does)
 *   answers.json   = the answer log's wire form (merged as a union of events with the core's log codec); left alone when
 *                    the core has no codec, or the gist's log is from a newer app version
 *   supernote-answers.json = this plugin's own events when the core has no log codec (the web app ignores the file)
 * Pull always; push only what changed, and never with the stub core (its mergeS is the e890ca7 copy and would drop
 * synced keys added since, such as _scope, _cal or _exk).
 * `http(method, url, {headers, body, timeout})` -> {status, text}; on the device it is an XMLHttpRequest with
 * withCredentials = false (src/device.js), so the token never meets the host app's cookie store.
 */
'use strict';

const API = 'https://api.github.com', DESC = 'polski-test-1 progress';

const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, key) => { o[key] = x[key]; return o; }, {}) : x);

class SyncError extends Error { constructor(message, status) { super(message); this.status = status; } }

function sayStatus(status) {
  if (status === 401) return 'The token was not accepted. Make a new one with the “gist” box ticked.';
  if (status === 403 || status === 404) return 'The token has no access to gists (tick the “gist” box).';
  if (!status) return 'No connection. Is Wi-Fi on?';
  return `GitHub answered ${status}.`;
}

async function syncGist({http, token, gistId, session, allowPush, timeout = 20000}) {
  if (!token) throw new SyncError('No GitHub token yet (Więcej › Synchronizacja).');
  const headers = {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json'};
  async function gh(method, path, body) {
    let r;
    try { r = await http(method, API + path, {headers, body: body ? JSON.stringify(body) : undefined, timeout}); }
    catch (e) { throw new SyncError(sayStatus(0), 0); }
    if (r.status < 200 || r.status >= 300) throw new SyncError(sayStatus(r.status), r.status);
    try { return JSON.parse(r.text); } catch (e) { throw new SyncError('GitHub sent something that is not JSON.', r.status); }
  }
  async function fileText(f) {
    if (!f) return null;
    if (!f.truncated) return f.content;
    let r; try { r = await http('GET', f.raw_url, {headers: {}, timeout}); } catch (e) { throw new SyncError(sayStatus(0), 0); }
    if (r.status < 200 || r.status >= 300) throw new SyncError(sayStatus(r.status), r.status);
    return r.text;
  }
  const parse = t => { if (t == null) return null; try { return JSON.parse(t); } catch (e) { return null; } };

  let id = gistId, g = null;
  if (id) { try { g = await gh('GET', '/gists/' + id); } catch (e) { if (e.status !== 404) throw e; id = ''; } }
  if (!g) {
    const list = await gh('GET', '/gists?per_page=100');
    const found = Array.isArray(list) ? list.find(x => x && x.description === DESC) : null;
    if (!found) throw new SyncError('No Polski gist found. Sync once in the web app first; it creates the gist.');
    id = found.id; g = await gh('GET', '/gists/' + id);
  }
  const files = g.files || {};
  const pTxt = await fileText(files['progress.json']), aTxt = await fileText(files['answers.json']), xTxt = await fileText(files['supernote-answers.json']);
  const merged = session.mergeRemote({S: parse(pTxt) || {}, answers: parse(aTxt), extra: parse(xTxt)});

  /* a file is written only when its content differs (key order aside), so a sync with nothing new writes nothing */
  const out = session.exportData(), patch = {};
  const same = (obj, txt) => txt != null && canon(obj) === canon(parse(txt));
  if (!same(out.progress, pTxt)) patch['progress.json'] = {content: JSON.stringify(out.progress)};
  if (out.answers && !merged.remoteLogNewer && !same(out.answers, aTxt)) patch['answers.json'] = {content: JSON.stringify(out.answers)};
  if (out.extra.length && !same(out.extra, xTxt)) patch['supernote-answers.json'] = {content: JSON.stringify(out.extra)};

  const names = Object.keys(patch);
  let pushed = [];
  if (names.length && allowPush) { await gh('PATCH', '/gists/' + id, {files: patch}); pushed = names; }
  return {gistId: id, pulled: merged, pushed, held: allowPush ? [] : names};
}

module.exports = {syncGist, SyncError, DESC};
