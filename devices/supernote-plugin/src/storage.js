/* Keeping the state on the device, and the export / import files.
 * `fs` is react-native-fs on the Supernote (the SDK itself cannot write a text file), an in-memory fake in the tests.
 * When react-native-fs is missing (a JS-only build), memoryFs keeps the state only until the plugin is restarted; the
 * panel says so.
 *
 * state.json is written as state.tmp.json first and then moved over, so a crash mid-write never leaves half a file;
 * the first save of every day also keeps the previous file as state.bak.json.
 */
'use strict';

function memoryFs({persistent = false} = {}) {
  const files = new Map();
  return {
    persistent,
    files,
    exists: async p => files.has(p) || [...files.keys()].some(k => k.startsWith(p.replace(/\/?$/, '/'))),
    readFile: async p => { if (!files.has(p)) throw new Error('ENOENT ' + p); return files.get(p); },
    writeFile: async (p, t) => { files.set(p, String(t)); },
    moveFile: async (a, b) => { if (!files.has(a)) throw new Error('ENOENT ' + a); files.set(b, files.get(a)); files.delete(a); },
    copyFile: async (a, b) => { if (!files.has(a)) throw new Error('ENOENT ' + a); files.set(b, files.get(a)); },
    unlink: async p => { files.delete(p); },
    mkdir: async () => {},
    stat: async p => ({mtime: new Date(0), size: (files.get(p) || '').length}),
  };
}

function createStore({fs, dir, now = Date.now}) {
  const main = dir + '/state.json', tmp = dir + '/state.tmp.json', bak = dir + '/state.bak.json';
  let lastBackupDay = '';
  const day = () => new Date(now()).toISOString().slice(0, 10);
  async function readJson(p) { try { if (!(await fs.exists(p))) return null; return JSON.parse(await fs.readFile(p, 'utf8')); } catch (e) { return null; } }
  return {
    persistent: fs.persistent !== false,
    async load() { return (await readJson(main)) || (await readJson(tmp)) || (await readJson(bak)); },
    async save(state) {
      const text = JSON.stringify(state);
      await fs.mkdir(dir).catch(() => {});
      await fs.writeFile(tmp, text, 'utf8');
      if (await fs.exists(main)) {
        if (lastBackupDay !== day()) { await fs.copyFile(main, bak).catch(() => {}); lastBackupDay = day(); }
        await fs.unlink(main);
      }
      await fs.moveFile(tmp, main);
      return text.length;
    },
  };
}

/* Export: the web app's two gist files (progress.json, answers.json), plus supernote-answers.json when the plugin's answers
   could not go into the log. Import: merges (never replaces) whatever of these it finds in the given folders. */
async function exportFiles(fs, dir, data) {
  await fs.mkdir(dir).catch(() => {});
  const written = [];
  await fs.writeFile(dir + '/progress.json', JSON.stringify(data.progress), 'utf8'); written.push('progress.json');
  if (data.answers) { await fs.writeFile(dir + '/answers.json', JSON.stringify(data.answers), 'utf8'); written.push('answers.json'); }
  if (data.extra && data.extra.length) { await fs.writeFile(dir + '/supernote-answers.json', JSON.stringify(data.extra), 'utf8'); written.push('supernote-answers.json'); }
  return written;
}

/* one entry per folder that holds any of the files: {dir, S, answers, extra, sync, from: [paths]} */
async function readImport(fs, dirs) {
  const sets = [];
  for (const dir of dirs) {
    const set = {dir, from: []};
    for (const [name, key] of [['progress.json', 'S'], ['answers.json', 'answers'], ['supernote-answers.json', 'extra'], ['polski-sync.json', 'sync']]) {
      const p = dir + '/' + name;
      try {
        if (!(await fs.exists(p))) continue;
        set[key] = JSON.parse(await fs.readFile(p, 'utf8'));
        set.from.push(p);
      } catch (e) { set.from.push(p + ' (unreadable)'); }
    }
    if (set.from.length) sets.push(set);
  }
  return sets;
}

module.exports = {memoryFs, createStore, exportFiles, readImport};
