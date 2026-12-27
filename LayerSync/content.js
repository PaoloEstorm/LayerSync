// LayerSync, chrome extension
// mirror layerling browser storage (localStorage + indexeddb) into a user chosen folder
// injected in the page world at document_start, before the app boots

(() => {
  'use strict';

  if (!/^\/(index\.html)?$/.test(location.pathname)) return;   // only the app page (home and editor), not support or guide pages

  const P = 'lsync.';                                  // prefix of our own localStorage keys, never mirrored
  const HDB = 'lsync-handles';                         // our own db, holds the folder handle
  const EXCLUDED_DB = new Set([HDB, 'layerling-file-backups', 'layerling-storage-probe']);
  const RESTORE_FLAG = P + 'restore';                 // sessionStorage, next load is a restore
  const RESTORE_FAILED = P + 'rfail';                  // sessionStorage, last restore failed: ask, never loop
  const INCOMPLETE = P + 'incomplete';                 // sessionStorage, last restore found files not arrived yet
  const HIST_MAX = 50;                                 // revisions remembered in the manifest
  const MANIFEST = 'layersync.json';                   // index of the folder, written last
  const DATA_DIR = 'data';                             // one file per localStorage, per db, per big record
  const OLD_DIR = 'old_data';                          // files of the old single file per db format end up here
  const LEGACY_MAN = 'manifest.json';                  // old format, up to 0.7.2
  const LEGACY_RE = /^(manifest|localstorage|idb_.+?)( \d+| ?\(\d+\))?\.json$/;   // old files and their cloud copies
  const BIG = 64 * 1024;                               // records larger than this get a file of their own
  const LS_PART = 'ls';
  const SOFT = ['layerling.designView.', 'layerling.lastSeenVersion'];   // camera of each design, app version seen: travel with real saves, never start one
  const soft = (k) => SOFT.some((p) => String(k).startsWith(p));
  // only this computer: interface state, never written to the folder, never replaced by a load
  const LOCAL = ['layerling.clipboard', 'layerling.editor.', 'layerling.lastFolderBackupAt', 'layerling.lastFullBackupAt',
    'layerling.backupReminder.', 'layerling.announcementsClosed', 'layerling.openingDesign'];
  const local = (k) => LOCAL.some((p) => String(k).startsWith(p));
  // designs are what counts: in localStorage only which designs exist and their names, the rest is low priority
  const DESIGN_LIST = 'layerling.projects';
  const SOFT_DB = 'layerling-design-thumbnails';        // thumbnails: travel with real saves and on the way home, never start one
  const softPart = (part) => part === 'idb:' + SOFT_DB;
  let pushDelay = 8000;                                // save clock: one beat every pushDelay ms, set from the popup
  let lastSave = null;                                 // time of the last write to the folder
  let lastMsg = '';                                    // what the widget shows, for the popup

  const ls = window.localStorage;
  const lsGet = (k) => ls.getItem(k);
  const lsSet = (k, v) => {
    ls.setItem(k, String(v));
    try { dbg('self:ls', { key: k, val: prev(String(v), 300) }); } catch (e) { /* too early in boot, log not ready */ }
  };
  const lsRev = () => parseInt(lsGet(P + 'rev'), 10) || 0;
  const lsHashes = () => JSON.parse(lsGet(P + 'hashes') || '{}');   // old format: hash per part
  const fHashes = () => JSON.parse(lsGet(P + 'fhashes') || '{}');   // per part, per file: hash
  const staleList = () => JSON.parse(lsGet(P + 'stale') || '[]');   // files written by a save that did not finish

  const I18N = globalThis.__lsyncI18n;                // i18n.js, loaded just before us
  let lang = lsGet(P + 'lang') || 'en';               // kept locally so restore mode speaks it too
  const t = (k, v) => I18N.t(lang, k, v);

  let device = lsGet(P + 'device');
  if (!device) {
    device = (navigator.platform || 'pc') + '-' + Math.random().toString(36).slice(2, 7);
    lsSet(P + 'device', device);
  }

  // ---- debug log, on from the popup: every event, shared text file in the sync folder

  const VERSION = '0.8.0';
  let logOn = lsGet(P + 'log') === '1';              // kept locally so a load logs from its first line
  const DBG_DB = 'lsync-debug';
  EXCLUDED_DB.add(DBG_DB);
  const DBG_MAX = 40000;                               // log entries kept, oldest dropped
  const T0 = performance.now();
  let dbgQ = [];
  let dbgDbP = null;
  let dbgFlushes = 0;
  let phase = 'boot';                                  // boot: before start(), app writes here happen on load
  let baseline = null;                                 // per key / per record fingerprints of the last sync
  let timerAt = 0;                                     // when the pending automatic save was scheduled

  function prev(v, n = 160) {
    let x;
    try { x = typeof v === 'string' ? v : JSON.stringify(v); } catch (e) { x = String(v); }
    if (x === undefined) x = String(v);
    return x.length > n ? x.slice(0, n) + '…(' + x.length + ')' : x;
  }

  // detailed trace: every step and every app write, kept in the code, off unless lsync.logVerbose is '1'
  const LOG_VERBOSE = lsGet(P + 'logVerbose') === '1';

  function queue(e) {
    dbgQ.push(e);
    if (dbgQ.length === 1) setTimeout(dbgFlush, 1000);
  }

  function dbg(ev, d) {
    if (!logOn || !LOG_VERBOSE) return;
    queue({ t: new Date().toISOString(), ms: Math.round(performance.now() - T0), dev: device, phase,
      page: location.search.includes('editor') ? 'editor' : 'home', ev, d });
    console.debug('[LayerSync]', ev, d);
  }

  // essential log: one plain english line per thing layersync does with the folder, or that goes wrong
  // lv: 'error', 'conflict', 'warn' or nothing
  function say(text, lv) {
    if (!logOn) return;
    queue({ t: new Date().toISOString(), ev: 'say', lv, d: text });
  }

  const who = (m) => (m && (m.by || m.device)) || '?';
  const mb = (n) => (n / 1048576).toFixed(n < 1048576 ? 2 : 1) + ' MB';
  const secs = (t0) => ((performance.now() - t0) / 1000).toFixed(1) + ' s';

  function dbgOpen() {
    if (!dbgDbP) dbgDbP = new Promise((ok, ko) => {
      const r = indexedDB.open(DBG_DB, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('log', { autoIncrement: true });
        r.result.createObjectStore('kv');
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    return dbgDbP;
  }

  async function dbgFlush() {
    if (!dbgQ.length) return;
    const batch = dbgQ;
    dbgQ = [];
    try {
      const db = await dbgOpen();
      const tx = db.transaction('log', 'readwrite');
      const st = tx.objectStore('log');
      for (const e of batch) st.add(e);
      await done(tx);
      if (++dbgFlushes % 30 === 0) await dbgTrim(db);
    } catch (e) {
      dbgQ = batch.concat(dbgQ);                       // keep them for the next try
    }
  }

  async function dbgTrim(db) {
    const st = db.transaction('log', 'readwrite').objectStore('log');
    const n = await req(st.count());
    if (n <= DBG_MAX) return;
    let drop = n - DBG_MAX;
    const cur = st.openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c || drop-- <= 0) return;
      c.delete();
      c.continue();
    };
  }

  async function dbgKv(key, val) {                     // get, or set when val is given
    const db = await dbgOpen();
    if (val === undefined) return req(db.transaction('kv').objectStore('kv').get(key));
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(val, key);
    return done(tx);
  }

  // fast string fingerprint, enough to tell values apart
  function fnv(x) {
    let h = 0x811c9dc5;
    for (let i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  // per key (localStorage) or per record (indexeddb) fingerprints of a dumped part
  function detail(part, data) {
    if (!data) return null;
    const o = {};
    if (part === LS_PART) {
      for (const [k, v] of Object.entries(data)) o[k] = [fnv(v), prev(v, 200)];
      return o;
    }
    o['#version'] = [String(data.version), String(data.version)];
    for (const st of data.stores) {
      o['#store ' + st.name] = [fnv(JSON.stringify([st.keyPath, st.autoIncrement, st.indexes])), prev(st.indexes, 120)];
      for (const [k, v] of st.records) {
        const vs = JSON.stringify(v);
        o[st.name + ' ' + JSON.stringify(k)] = [fnv(vs), prev(vs, 200)];
      }
    }
    return o;
  }

  function diffDetail(a, b) {                         // a: baseline, b: now
    const out = [];
    a = a || {};
    b = b || {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) out.push({ k, change: 'added', now: b[k][1] });
      else if (!(k in b)) out.push({ k, change: 'removed', was: a[k][1] });
      else if (a[k][0] !== b[k][0]) out.push({ k, change: 'changed', was: a[k][1], now: b[k][1] });
    }
    return out;
  }

  const baselineP = !logOn ? Promise.resolve() : dbgKv('baseline').then((b) => { baseline = b || null; }).catch(() => {});

  async function saveBaseline() {
    try { await dbgKv('baseline', baseline); } catch (e) { dbg('error:baseline', prev(e && e.message)); }
  }

  // compare every part with the stored hashes and the baseline, log exactly what differs
  async function dbgDiff(label) {
    await baselineP;
    const res = {};
    for (const part of await allParts(knownParts())) {
      const s = await snap(part);
      res[part] = await differs(part, s);
      const changes = res[part] ? diffDetail(baseline && baseline.parts ? baseline.parts[part] : null, s ? detail(part, s.data) : null) : [];
      dbg('diff:' + label, { part, differs: res[part], files: s ? s.files.length : 0,
        baselineRev: baseline ? baseline.rev : null, nChanges: changes.length, changes: changes.slice(0, 60) });
    }
    return res;
  }

  const manSum = (m) => (m ? { rev: m.rev, device: m.device, time: m.time, format: m.format || 1,
    parts: m.format === 2 ? Object.fromEntries(Object.entries(m.parts).map(([k, v]) => [k, v.length])) : m.parts } : null);

  // every entry of the folder and of its data folders, with size and date, icloud / drive copies flagged
  const KNOWN = /^(layersync\.json|LayerSync-log\.txt|data|old_data|data\/.*|old_data\/.*)$/;
  const COPY = /( \d+|\(\d+\)| \(\d+\)|-\d+| copy.*)\.(json|txt)$/i;
  async function folderFiles() {
    const out = [];
    const walk = async (d, pre) => {
      for await (const [name, h] of d.entries()) {
        const e = { name: pre + name, kind: h.kind };
        if (h.kind === 'file') {
          try {
            const f = await h.getFile();
            e.bytes = f.size;
            e.modified = new Date(f.lastModified).toISOString();
          } catch (err) { e.err = err.name; }
          if (!KNOWN.test(pre + name)) e.unknown = true;
          if (COPY.test(name)) e.conflictCopy = true;  // cloud made a copy, same file written from two places
        } else if (!pre && (name === DATA_DIR || name === OLD_DIR)) await walk(h, name + '/');
        out.push(e);
      }
    };
    await walk(dir, '');
    return out.sort((a, b) => (a.name < b.name ? -1 : 1));
  }

  async function dbgListFolder(label) {
    try {
      const files = await folderFiles();
      const copies = files.filter((f) => f.conflictCopy).map((f) => f.name);
      dbg('folder:list', { label, n: files.length, copies, files });
    } catch (e) { dbg('folder:listError', { label, err: e && e.name, msg: prev(e && e.message, 300) }); }
  }

  // part by part: what the folder holds, what is here, and what differs between them
  async function dbgFolderDiff(man, label) {
    const out = [];
    for (const part of await allParts(Object.keys(man.parts || {}))) {
      const inFolder = !!(man.parts || {})[part];
      let f = null, ferr = null;
      if (inFolder) try { f = await readFolderPart(part, man, true); } catch (e) { ferr = e.name + ': ' + prev(e.message, 200); }
      const s = await snap(part);
      const changes = diffDetail(f ? detail(part, f) : null, s ? detail(part, s.data) : null);
      out.push({ part, inFolder, fileErr: ferr,
        localChangedSinceLastSync: await differs(part, s),
        folderChangedSinceLastSync: folderMoved(part, man),
        nDiff: changes.length, folderToLocal: changes.slice(0, 80) });
    }
    dbg('folderDiff:' + label, { localRev: lsRev(), folder: manSum(man), parts: out });
    return out;
  }

  // the reason of a conflict, in plain words plus every detail
  async function dbgWhy(man) {
    const rev = lsRev();
    const parts = await dbgFolderDiff(man, 'conflict');
    const localCh = parts.filter((p) => p.localChangedSinceLastSync).map((p) => p.part);
    const folderCh = parts.filter((p) => p.folderChangedSinceLastSync).map((p) => p.part);
    const why = [];
    if (man.rev > rev) why.push('folder rev ' + man.rev + ' is newer than local rev ' + rev + ' (written by ' + man.device + ' at ' + man.time + ')');
    else if (man.rev < rev) why.push('folder rev ' + man.rev + ' is lower than local rev ' + rev + ': folder was reset, replaced or rolled back by the cloud');
    else why.push('same rev ' + rev + ' but the folder changed while saving (push saw a different manifest)');
    if (localCh.length) why.push('local data changed since the last sync in: ' + localCh.join(', '));
    else why.push('no local change found now (it may have been saved meanwhile)');
    const said = { added: 'only here', removed: 'only in folder', changed: 'different' };
    for (const p of parts) {
      if (p.localChangedSinceLastSync) {             // what was written here after the last sync
        const s = await snap(p.part);
        const ch = diffDetail(baseline && baseline.parts ? baseline.parts[p.part] : null, s ? detail(p.part, s.data) : null);
        why.push('changed here since the last sync, ' + p.part + ': ' + (ch.length ? ch.slice(0, 20).map((c) => c.change + ' ' + c.k).join('; ') : 'unknown, no baseline'));
      }
      if (p.nDiff) why.push('here vs folder, ' + p.part + ': ' + p.folderToLocal.slice(0, 20).map((c) => said[c.change] + ' ' + c.k).join('; '));
    }
    if (!folderCh.length && man.rev !== rev) why.push('folder files hold the same data as the last sync here, only the rev moved');
    for (const w of why.slice(1)) say(w, 'conflict');
    const sinceSync = await dbgDiff('conflict');
    dbg('conflict:why', { localRev: rev, folderRev: man.rev, folderDevice: man.device, folderTime: man.time, thisDevice: device,
      lastSyncHere: baseline && baseline.at, localChanged: localCh, folderChanged: folderCh, why, sinceSync });
    await dbgListFolder('conflict');
    await dbgFlush();
  }

  // ---- shared text log: one file in the sync folder, every browser appends its own lines
  // line: 15.23.55 - 15/12/2026 - win_ch55: event {details}, kept in time order across computers

  const LOG_FILE = 'LayerSync-log.txt';
  const LOG_COPY = /^LayerSync-log.+\.txt$/i;       // copies made by the cloud
  const LINE_T = /^(\d\d)\.(\d\d)\.(\d\d) - (\d\d)\/(\d\d)\/(\d{4}) - /;
  const NAME_RE = /^\d\d\.\d\d\.\d\d - \d\d\/\d\d\/\d{4} - ([^:]+):/gm;
  const p2 = (n) => String(n).padStart(2, '0');
  let logBusy = false;
  let logAgain = false;

  function stampOf(iso) {
    const d = new Date(iso);
    return p2(d.getHours()) + '.' + p2(d.getMinutes()) + '.' + p2(d.getSeconds()) + ' - ' +
      p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  function lineTime(l) {                               // seconds, null when the line has no stamp
    const m = LINE_T.exec(l);
    return m ? new Date(+m[6], m[5] - 1, +m[4], +m[1], +m[2], +m[3]).getTime() : null;
  }

  // one entry as text, conflicts and errors spelled out
  function fmt(e) {
    if (e.ev === 'say' || e.ev === 'ext:say') {
      return [({ error: 'ERROR ', conflict: 'CONFLICT ', warn: 'WARN ' }[e.lv] || '') + e.d];
    }
    const d = e.d === undefined ? '' : ' ' + (typeof e.d === 'string' ? e.d : JSON.stringify(e.d));
    const where = e.page ? '[' + e.page + '] ' : '';
    if (e.ev === 'conflict:why') return [...e.d.why.map((w) => 'CONFLICT reason: ' + w), where + 'conflict:why' + d];
    const tag = /error|rejection|readError|writeError/i.test(e.ev) ? 'ERROR ' : (/conflict/i.test(e.ev) ? 'CONFLICT ' : '');
    return [tag + where + e.ev + d];
  }

  // short name of this chrome profile, unique among the names already in the log
  function logName(text) {
    let n = lsGet(P + 'logName');
    if (n) return n;
    const used = new Set([...(text || '').matchAll(NAME_RE)].map((m) => m[1]));
    const pl = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    const os = /win/i.test(pl) ? 'win' : /mac/i.test(pl) ? 'mac' : /linux/i.test(pl) ? 'linux' : 'pc';
    for (let i = 0; i < 500 && (!n || used.has(n)); i++) n = os + '_ch' + (i < 200 ? 10 + Math.floor(Math.random() * 90) : 100 + i);
    lsSet(P + 'logName', n);
    return n;
  }

  async function readText(h) {
    try { return await (await h.getFile()).text(); } catch (e) { if (e.name === 'NotFoundError') return ''; throw e; }
  }

  // new entries of this browser and of the extension go to the end of the file,
  // older ones (left from a closed page) or cloud copies make it merge and sort the whole file
  async function dbgToFolder(reason) {
    if (!logOn || !dir || missing) return;             // no usable folder, no log
    if (logBusy) { logAgain = true; return; }          // write again when the current one ends
    logBusy = true;
    logAgain = false;
    try {
      if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') return;
      await dbgFlush();
      const db = await dbgOpen();
      const upTo = (await dbgKv('flushedUpTo')) || 0;
      const st = db.transaction('log').objectStore('log');
      const range = IDBKeyRange.lowerBound(upTo, true);
      const [keys, vals] = await Promise.all([req(st.getAllKeys(range)), req(st.getAll(range))]);
      const bgUp = (await dbgKv('bgUpTo')) || '';
      const bg = await bgLog();
      const bgNew = Array.isArray(bg) ? bg.filter((e) => e.t > bgUp) : [];
      if (!vals.length && !bgNew.length) return;
      const fh = await dir.getFileHandle(LOG_FILE, { create: true });
      const file = await fh.getFile();
      const old = await file.text();
      const named = !lsGet(P + 'logName');
      const name = logName(old);
      const items = [...vals, ...bgNew.map((e) => ({ ...e, ev: 'ext:' + e.ev }))];
      if (named) items.unshift({ t: new Date().toISOString(), ev: 'name', d: 'this chrome is ' + name + ', device ' + device + ', ' + navigator.userAgent });
      items.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
      const lines = [];
      for (const e of items) for (const l of fmt(e)) lines.push(stampOf(e.t) + ' - ' + name + ': ' + l);
      // cloud copies of the log, their lines come back in
      const copies = [];
      for await (const [n, h] of dir.entries()) if (h.kind === 'file' && n !== LOG_FILE && LOG_COPY.test(n)) copies.push([n, h]);
      const oldLines = old ? old.replace(/\n$/, '').split('\n') : [];
      let lastT = null;
      for (let i = oldLines.length - 1; i >= 0 && lastT === null; i--) lastT = lineTime(oldLines[i]);
      const firstNew = Math.floor(new Date(items[0].t).getTime() / 1000) * 1000;
      if (!copies.length && (lastT === null || firstNew >= lastT)) {
        const w = await fh.createWritable({ keepExistingData: true });
        await w.seek(file.size);                      // append, the rest of the file stays as it is
        await w.write((old && !old.endsWith('\n') ? '\n' : '') + lines.join('\n') + '\n');
        await w.close();
      } else {
        const seen = new Set(oldLines);
        let all = oldLines.slice();
        for (const [, h] of copies) for (const l of (await readText(h)).split('\n')) if (l && !seen.has(l)) { seen.add(l); all.push(l); }
        all = all.concat(lines);
        let t = 0;                                     // lines without a stamp keep the time of the one before
        const keyed = all.map((l, i) => { const x = lineTime(l); if (x !== null) t = x; return [t, i, l]; });
        keyed.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const w = await fh.createWritable();
        await w.write(keyed.map((k) => k[2]).join('\n') + '\n');
        await w.close();
        for (const [n] of copies) await dir.removeEntry(n).catch(() => {});
        dbg('log:merged', { reason, copies: copies.map((c) => c[0]), late: firstNew < (lastT || 0) });
      }
      if (keys.length) await dbgKv('flushedUpTo', keys[keys.length - 1]);
      if (bgNew.length) await dbgKv('bgUpTo', bgNew[bgNew.length - 1].t);
    } catch (e) {
      dbg('log:writeError', { reason, err: e && e.name, msg: prev(e && e.message, 300) });
    } finally {
      logBusy = false;
      if (logAgain) setTimeout(() => dbgToFolder('again'), 500);
    }
  }

  // log of the extension side (background, settings changes from the popup), kept by background.js
  let bgWait = null;
  let bgP = null;
  function bgLog() {
    if (bgP) return bgP;                               // one request at a time
    bgP = new Promise((ok) => {
      bgWait = (l) => { bgWait = null; bgP = null; ok(l); };
      window.postMessage({ __lsync: 'toExt', id: 'getBgLog' }, '*');
      setTimeout(() => { if (bgWait) bgWait('no answer from the extension'); }, 2000);
    });
    return bgP;
  }

  let dir = null;                                      // folder handle
  let live = false;                                    // folder linked and in sync, changes get pushed
  let busy = false;
  let timer = 0;
  const dirty = new Set();                             // parts touched since last push
  const softDirty = new Set();                         // thumbnails touched, go with the next save

  // ---- reloads we start ourselves skip the app "leave site?" question

  let reloading = false;

  const pd = Event.prototype.preventDefault;
  BeforeUnloadEvent.prototype.preventDefault = function () {
    try { dbg('beforeunload', { reloading, appAsked: true, live, busy, dirty: [...dirty] }); } catch (e) { /* log not ready */ }
    if (!reloading) pd.call(this);                     // user closing the tab still gets asked
  };
  const rv = Object.getOwnPropertyDescriptor(BeforeUnloadEvent.prototype, 'returnValue');
  if (rv && rv.set) {
    Object.defineProperty(BeforeUnloadEvent.prototype, 'returnValue', {
      ...rv,
      set(v) { if (!reloading) rv.set.call(this, v); },
    });
  }

  function reload() {
    reloading = true;
    location.reload();
    setTimeout(() => { reloading = false; }, 2000);    // reload cancelled somehow, guard back on
  }

  // ---- no closing while a save or a restore is under way, chrome asks "leave site?"

  window.addEventListener('beforeunload', (e) => {
    if (reloading) return;
    const saving = live && (busy || dirty.size > 0);
    const restoring = phase === 'restore' && touched;
    if (!saving && !restoring) return;
    if (live && !busy && dirty.size) { disarm(); run(() => push(false, false, 'leave')); }   // waiting changes go out now
    dbg('closeGuard', { busy, dirty: [...dirty], restoring });
    say('close held: ' + (restoring ? 'load from folder' : 'save') + ' in progress', 'warn');
    pd.call(e);                                        // original preventDefault, our hook is for the app
    if (rv && rv.set) rv.set.call(e, '');
  });

  // ---- small helpers

  const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const done = (tx) => new Promise((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => ko(tx.error); });
  const dbPart = (name) => 'idb:' + name;
  const partFile = (part) => (part === LS_PART ? 'localstorage.json' : 'idb_' + encodeURIComponent(part.slice(4)) + '.json');   // old format
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function b64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }

  function unb64(s) {
    const b = atob(s);
    const u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }

  async function sha(text) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return b64(new Uint8Array(d)).slice(0, 22);
  }

  // ---- structured clone values <-> json

  function enc(v, blobs) {
    if (v === undefined) return { $t: 'u' };
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : { $t: 'n', v: String(v) };
    if (typeof v === 'bigint') return { $t: 'bi', v: String(v) };
    if (Array.isArray(v)) return v.map((x) => enc(x, blobs));
    if (v instanceof Date) return { $t: 'd', v: v.getTime() };
    if (v instanceof ArrayBuffer) return { $t: 'ab', v: b64(new Uint8Array(v)) };
    if (ArrayBuffer.isView(v)) return { $t: 'ta', k: v.constructor.name, v: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    if (v instanceof Blob) {
      const o = v instanceof File ? { $t: 'f', type: v.type, name: v.name, lm: v.lastModified, v: '' } : { $t: 'b', type: v.type, v: '' };
      blobs.push([o, v]);                              // bytes filled in later, blob reads are async
      return o;
    }
    if (v instanceof Map) return { $t: 'm', v: [...v].map(([k, x]) => [enc(k, blobs), enc(x, blobs)]) };
    if (v instanceof Set) return { $t: 's', v: [...v].map((x) => enc(x, blobs)) };
    if (v instanceof RegExp) return { $t: 're', v: v.source, f: v.flags };
    if (typeof FileSystemHandle !== 'undefined' && v instanceof FileSystemHandle) return { $t: 'u' };   // machine bound, dropped
    const o = {};
    for (const k of Object.keys(v)) o[k] = enc(v[k], blobs);
    return '$t' in o ? { $t: 'o', v: o } : o;         // escape objects that already own a $t key
  }

  async function encode(v) {
    const blobs = [];
    const out = enc(v, blobs);
    for (const [o, b] of blobs) o.v = b64(new Uint8Array(await b.arrayBuffer()));
    return out;
  }

  function dec(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(dec);
    switch (v.$t) {
      case undefined: { const o = {}; for (const k of Object.keys(v)) o[k] = dec(v[k]); return o; }
      case 'u': return undefined;
      case 'n': return Number(v.v);
      case 'bi': return BigInt(v.v);
      case 'd': return new Date(v.v);
      case 'ab': return unb64(v.v).buffer;
      case 'ta': return new globalThis[v.k](unb64(v.v).buffer);
      case 'b': return new Blob([unb64(v.v)], { type: v.type });
      case 'f': return new File([unb64(v.v)], v.name, { type: v.type, lastModified: v.lm });
      case 'm': return new Map(v.v.map(([k, x]) => [dec(k), dec(x)]));
      case 's': return new Set(v.v.map(dec));
      case 're': return new RegExp(v.v, v.f);
      case 'o': { const o = {}; for (const k of Object.keys(v.v)) o[k] = dec(v.v[k]); return o; }
    }
    return v;
  }

  // ---- local dumps

  function dumpLs() {
    const keys = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k.startsWith(P) && !local(k)) keys.push(k);
    }
    keys.sort();
    const o = {};
    for (const k of keys) o[k] = ls.getItem(k);
    return o;
  }

  async function dbNames() {
    return (await indexedDB.databases()).map((d) => d.name).filter((n) => n && !EXCLUDED_DB.has(n));
  }

  async function dumpDb(name) {
    const db = await req(indexedDB.open(name));        // no version, never upgrades the app db
    db.onversionchange = () => db.close();             // app upgrading, get out of the way
    try {
      const out = { name, version: db.version, stores: [] };
      const names = [...db.objectStoreNames];
      if (!names.length) return out;
      const tx = db.transaction(names, 'readonly');
      const pending = [];
      for (const s of names) {
        const st = tx.objectStore(s);
        const indexes = [...st.indexNames].map((i) => {
          const x = st.index(i);
          return { name: i, keyPath: x.keyPath, unique: x.unique, multiEntry: x.multiEntry };
        });
        out.stores.push({ name: s, keyPath: st.keyPath, autoIncrement: st.autoIncrement, indexes, records: null });
        pending.push(Promise.all([req(st.getAllKeys()), req(st.getAll())]));
      }
      const raw = await Promise.all(pending);
      for (let i = 0; i < raw.length; i++) {
        const [keys, vals] = raw[i];
        out.stores[i].records = await encode(keys.map((k, j) => [k, vals[j]]));
      }
      return out;
    } finally {
      db.close();
    }
  }

  // a part (localStorage, or one db) as the files that hold it: the db file keeps the schema and the
  // small records, every record bigger than BIG (a design, a thumbnail) has a file of its own
  async function snap(part) {
    let data;
    if (part === LS_PART) data = dumpLs();
    else {
      const name = part.slice(4);
      if (!(await dbNames()).includes(name)) return null;   // db gone
      data = await dumpDb(name);
    }
    return { data, files: await split(part, data) };
  }

  const safe = (h) => h.slice(0, 12).replace(/\+/g, '-').replace(/\//g, '_');

  async function split(part, data) {
    if (part === LS_PART) {
      const text = JSON.stringify(data);
      const hard = {};
      for (const k in data) if (!soft(k)) hard[k] = data[k];
      return [{ name: 'ls.json', text, hash: await sha(JSON.stringify(hard)), full: await sha(text) }];
    }
    const base = 'db.' + encodeURIComponent(data.name);
    const files = [];
    const main = { name: data.name, version: data.version, stores: [] };
    for (const st of data.stores) {
      const recs = [];
      for (const r of st.records) {
        const rt = JSON.stringify(r);
        if (rt.length > BIG) {                         // own file, named after store and key
          const name = base + '~' + safe(await sha(st.name + '\u0000' + JSON.stringify(r[0]))) + '.json';
          files.push({ name, text: rt, hash: await sha(rt) });
          recs.push({ $r: name });
        } else recs.push(r);
      }
      main.stores.push({ ...st, records: recs });
    }
    const text = JSON.stringify(main);
    files.unshift({ name: base + '.json', text, hash: await sha(text) });
    return files;
  }

  // parts this browser knows it synced
  const knownParts = () => Object.keys(Object.keys(fHashes()).length ? fHashes() : lsHashes());

  async function allParts(known) {
    const s = new Set([LS_PART, ...(await dbNames()).map(dbPart), ...known]);
    return [...s];
  }

  // changed here since the last sync? old format browsers still compare one hash per part
  async function designHash(o) {                       // which designs exist and their names, nothing else of the list
    let list = [];
    try { list = JSON.parse(o[DESIGN_LIST] || '[]').map((p) => [String(p.id), String(p.name)]).sort(); } catch (e) { list = []; }
    return sha(JSON.stringify(list));
  }

  async function differs(part, s) {
    if (softPart(part)) return false;                  // a thumbnail behind is fine, never a conflict
    if (part === LS_PART) {                            // settings are low priority: only a design added, removed or renamed counts
      const was = lsGet(P + 'dhash');
      return was !== null && was !== undefined && (await designHash(s ? s.data : {})) !== was;
    }
    const fh = fHashes();
    if (Object.keys(fh).length || !Object.keys(lsHashes()).length) {
      const st = fh[part];
      if (!s) return !!st;
      if (!st) return true;
      if (s.files.length !== Object.keys(st).length) return true;
      return s.files.some((f) => st[f.name] !== f.hash && !(f.full && st[f.name] === f.full));   // full: hash from 0.7.4
    }
    const lh = lsHashes()[part];
    if (!s) return !!lh;
    return (await sha(JSON.stringify(s.data))) !== lh;
  }

  // the folder holds other data for this part than the last sync here
  function folderMoved(part, man) {
    if (man.format !== 2) return ((man.parts[part] || {}).hash) !== lsHashes()[part];
    const st = fHashes()[part] || {};
    const names = man.parts[part] || [];
    if (names.length !== Object.keys(st).length) return true;
    return names.some((n) => (man.files[n] || {}).hash !== st[n]);
  }

  async function localChanged() {
    if (logOn) {                                       // same answer, with every difference written down
      const res = await dbgDiff('localChanged');
      const changed = Object.keys(res).filter((p) => res[p]);
      dbg('localChanged', { changed });
      return changed.length > 0;
    }
    for (const part of await allParts(knownParts())) if (await differs(part, await snap(part))) return true;
    return false;
  }

  // ---- folder io

  async function readJson(name, quiet, d = dir) {
    const t0 = performance.now();
    let f = null;
    try {
      f = await (await d.getFileHandle(name)).getFile();
      const j = JSON.parse(await f.text());
      if (!quiet) dbg('file:read', { name, bytes: f.size, modified: new Date(f.lastModified).toISOString(),
        rev: j && j.rev, hash: j && j.hash, device: j && j.device, ms: Math.round(performance.now() - t0) });
      return j;
    } catch (e) {
      if (e.name === 'NotFoundError') {
        if (!quiet) dbg('file:read', { name, missing: true, ms: Math.round(performance.now() - t0) });
        return null;
      }
      dbg('file:readError', { name, bytes: f && f.size, err: e.name, msg: prev(e.message, 300), ms: Math.round(performance.now() - t0) });
      say('read failed ' + name + ': ' + e.name + ' ' + e.message, 'error');
      throw e;
    }
  }

  // icloud / drive may hold a file just written while uploading it: wait and try again before giving up
  async function writeText(name, text, d = dir) {
    for (let i = 0; ; i++) {
      const t0 = performance.now();
      try {
        const w = await (await d.getFileHandle(name, { create: true })).createWritable();
        await w.write(text);
        await w.close();                               // swap file committed here
        dbg('file:write', { name, bytes: text.length, ms: Math.round(performance.now() - t0), tries: i + 1 });
        return;
      } catch (e) {
        const busyFile = e.name === 'InvalidStateError' || e.name === 'NoModificationAllowedError';
        const again = busyFile && i < 3;               // a retry is not an error yet
        dbg(again ? 'file:retry' : 'file:writeError', { name, bytes: text.length, err: e.name, msg: prev(e.message, 300),
          ms: Math.round(performance.now() - t0), try: i + 1 });
        if (again) say('retry ' + (i + 1) + ' ' + name + ', file busy (' + e.name + ')', 'warn');
        else say('write failed ' + name + ': ' + e.name + ' ' + e.message, 'error');
        if (!busyFile || i >= 3) throw e;
        await sleep(1000 << i);                        // 1, 2, 4 s
      }
    }
  }

  const ddir = () => dir.getDirectoryHandle(DATA_DIR, { create: true });

  async function exists(name, d = dir) {
    try { await d.getFileHandle(name); return true; } catch (e) { if (e.name === 'NotFoundError') return false; throw e; }
  }

  // header of a data file: is the copy in the folder the one the manifest names?
  // folder index older than ours and written by this browser: the cloud brought back an index of ours,
  // nobody else wrote meanwhile, so it is rebuilt from here instead of asking
  function ownOld(man) {
    return !!man && man.format === 2 && man.device === device && man.rev < lsRev();
  }

  async function dataOk(dd, name, info) {
    try {
      const f = await (await dd.getFileHandle(name)).getFile();
      const m = /^\{"rev":(\d+),"hash":"([^"]+)"/.exec(await f.slice(0, 200).text());
      return !!m && m[2] === info.hash;
    } catch (e) { return false; }
  }

  // a part as it is in the folder, every file checked against the manifest by its hash
  async function readFolderPart(part, man, quiet) {
    if (man.format !== 2) {                            // old format, one file per part
      const info = man.parts[part];
      const f = await readJson(partFile(part), quiet);
      if (!quiet) dbg('restore:file', { part, file: partFile(part), expectRev: info.rev, fileRev: f ? f.rev : null, fileHash: f ? f.hash : null, expectHash: info.hash });
      if (!f || (f.rev !== info.rev && f.hash !== info.hash)) throw new Error(t('not_up_to_date', { file: partFile(part) }));
      return f.data;
    }
    const dd = await ddir();
    const body = {};
    for (const name of man.parts[part]) {
      const info = man.files[name] || {};
      const f = await readJson(name, quiet, dd);
      if (!quiet) dbg('restore:file', { part, file: name, expectRev: info.rev, fileRev: f ? f.rev : null, fileHash: f ? f.hash : null, expectHash: info.hash });
      if (!f || f.hash !== info.hash) {
        if (softPart(part) || part === LS_PART) {      // low priority out of step: take what is there, else keep the browser's
          if (!quiet) say((part === LS_PART ? 'settings' : 'thumbnail') + ' file ' + name + ' out of step with the index, ' + (f ? 'taken as it is' : 'left out, this browser keeps its own'), 'warn');
          if (f) body[name] = f.body;
          continue;
        }
        lateFiles.push(name);                          // not arrived yet: counted, the load stops once all parts are read
        continue;
      }
      body[name] = f.body;
    }
    if (part === LS_PART) return body['ls.json'] || null;
    const main = body[man.parts[part][0]];
    if (!main) return null;                            // thumbnails db missing: left to the app
    for (const st of main.stores) st.records = st.records.map((r) => (r && r.$r ? body[r.$r] : r)).filter((r) => r !== undefined);
    return main;
  }

  function hdb() {
    const r = indexedDB.open(HDB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('h');
    return req(r);
  }

  async function loadHandle() {
    const db = await hdb();
    try { return (await req(db.transaction('h').objectStore('h').get('dir'))) || null; } finally { db.close(); }
  }

  async function saveHandle(h) {
    const db = await hdb();
    const tx = db.transaction('h', 'readwrite');
    tx.objectStore('h').put(h, 'dir');
    await done(tx);
    db.close();
  }

  // ---- push: local -> folder

  // save clock: the first waiting change starts a full interval, later changes join it and never move it

  function schedule() {
    if (timerAt) return;                               // interval already running
    dbg('schedule', { delay: pushDelay, dirty: [...dirty] });
    timerAt = Date.now();
    if (live) ringStart(pushDelay, pushDelay);         // stroke always from empty
    timer = setTimeout(beat, pushDelay);
  }

  function beat() {
    timerAt = 0;
    if (dirty.size) run(() => push(false));
  }

  function disarm() {                                  // a save outside the clock covers the waiting beat
    clearTimeout(timer);
    timerAt = 0;
  }

  function touch(part) {
    const home = homeUntil > Date.now();
    if (home) soon('home', 1500);                      // on the way home: one save once the app settles
    if (softPart(part)) { softDirty.add(part); return; }
    dirty.add(part);
    if (live && !home) schedule();
  }

  // ---- saves that do not wait for the clock: back to the home dashboard, a design renamed

  let soonT = 0, soonWhy = '', homeUntil = 0, homeCap = 0;

  function soon(why, ms) {                             // waits for the app writes to settle, then saves
    soonWhy = why;
    clearTimeout(soonT);
    soonT = setTimeout(() => {
      soonT = 0;
      homeUntil = 0;
      clearTimeout(homeCap);
      if (!live || (!dirty.size && !softDirty.size)) return;
      disarm();
      ringOff();
      run(() => push(false, false, soonWhy));
    }, ms);
  }

  const isEditor = () => new URLSearchParams(location.search).get('editor') === '1';

  function homeReturn() {
    dbg('home', { dirty: [...dirty], soft: [...softDirty] });
    homeUntil = Date.now() + 8000;                     // the app writes the design and its thumbnail on the way out
    disarm();                                          // the waiting beat goes with the home save
    ringOff();
    clearTimeout(homeCap);
    homeCap = setTimeout(() => { if (soonT) { clearTimeout(soonT); soon('home', 0); } }, 8000);   // never waits longer
    soon('home', 1500);
  }

  for (const m of ['pushState', 'replaceState']) {    // the app moves between editor and home without loading a page
    const orig = history[m];
    history[m] = function (...a) {
      const was = isEditor();
      const r = orig.apply(this, a);
      if (was && !isEditor()) homeReturn();
      return r;
    };
  }
  window.addEventListener('popstate', () => { if (!isEditor() && lastEditor) homeReturn(); lastEditor = isEditor(); });
  let lastEditor = isEditor();

  let projNames = names();

  function names() {                                   // design id → name, from the app list
    try { return Object.fromEntries(JSON.parse(lsGet('layerling.projects') || '[]').map((p) => [p.id, p.name])); } catch (e) { return {}; }
  }

  function renameCheck() {
    const now = names();
    const was = projNames;
    projNames = now;
    for (const id in now) {
      if (id in was && now[id] !== was[id]) {
        dbg('rename', { id, from: was[id], to: now[id] });
        soon('rename', 800);
        return;
      }
    }
  }

  // force (save now): what is waiting plus the open design and its thumbnail, their files written even if unchanged
  // why: 'open' (also checks the folder files), 'home', 'rename', 'leave', or nothing for the clock
  async function push(full, force, why) {
    if (!live) { dbg('push:skip', { why: 'not live', full: !!full, force: !!force }); return; }
    if (busy) {
      dbg('push:busy', { full: !!full, force: !!force, why });
      if (why) setTimeout(() => run(() => push(full, force, why)), 300);   // out of the clock: right after this one
      else schedule();
      return;
    }
    busy = true;
    const verify = why === 'open';
    const cur = force ? openDesign() : null;           // save now: design open in the editor
    let ok = false, fixed = 0;
    const softParts = [...softDirty];
    softDirty.clear();
    const pt0 = performance.now();
    let parts = [];
    try {
      const man = await readJson(MANIFEST);
      dbg('push:start', { full: !!full, force: !!force, dirty: [...dirty], localRev: lsRev(), folder: manSum(man) });
      const repair = man && man.rev !== lsRev() && ownOld(man);
      if (repair) {
        say('folder index went back to rev ' + man.rev + ' (our rev ' + lsRev() + ' undone by the cloud): rebuilding it', 'warn');
        full = true;                                   // every file checked against what is here
      } else if (man && man.rev !== lsRev()) {         // someone else wrote the folder meanwhile
        dbg('push:conflict', { localRev: lsRev(), folder: manSum(man) });
        live = false;
        ringOff();
        if (!(await localChanged())) {                 // nothing of the designs changed here: the folder wins
          say('folder changed by ' + who(man) + ' (rev ' + man.rev + '), no design changed here: loading from folder');
          for (const p of [...dirty]) dirty.delete(p);
          return autoRestore(man);
        }
        conflict(man);
        return;
      }
      const fh = fHashes();
      const stale = new Set(staleList());
      parts = full ? await allParts(man ? Object.keys(man.parts) : Object.keys(fh)) : [...new Set([...dirty, ...softParts])];
      if (cur) {
        const have = await dbNames();
        for (const db of ['layerling.projectShapes', SOFT_DB]) if (have.includes(db) && !parts.includes(dbPart(db))) parts.push(dbPart(db));
      }
      dirty.clear();                                   // changes during the dump mark again
      const rev = lsRev() + 1;
      // hist: last revisions and who wrote them, proves later that a save cut short did reach the folder
      const hist = ((man && man.hist) || migrateHist || []).concat([{ rev, device }]).slice(-HIST_MAX);
      const summary = [];                              // what changed, names only, for the log
      let wroteBytes = 0;
      const next = { format: 2, rev, device, by: lsGet(P + 'logName') || undefined, time: new Date().toISOString(),
        parts: { ...(man ? man.parts : {}) }, files: { ...(man ? man.files : {}) }, hist };
      const gone = [];                                 // files no longer needed, deleted once the manifest is out
      const dd = await ddir();
      let changed = repair;                            // repair: a new index goes out in any case
      let lsDh = null;
      for (const part of parts) {
        const s = await snap(part);
        if (s && part === LS_PART) lsDh = await designHash(s.data);
        const before = next.parts[part] || [];
        if (!s) {                                      // db deleted locally
          dbg('push:part', { part, action: 'db gone' });
          if (next.parts[part]) {
            for (const n of before) { delete next.files[n]; gone.push(n); }
            delete next.parts[part];
            changed = true;
          }
          delete fh[part];
          continue;
        }
        const mine = fh[part] || {};
        const now = {};
        let wrote = 0, kept = 0, bytes = 0;
        for (const f of s.files) {
          now[f.name] = f.hash;
          const info = next.files[f.name];
          let need = !info || info.hash !== f.hash || mine[f.name] !== f.hash || stale.has(f.name);
          if (repair) {                                // folder file already as here: kept, only the index is rebuilt
            need = !(await dataOk(dd, f.name, { hash: f.hash }));
            if (need) fixed++;
            else next.files[f.name] = { rev: info && info.hash === f.hash ? info.rev : rev, hash: f.hash };
          } else if (!need && verify && !(await dataOk(dd, f.name, info))) { need = true; fixed++; }   // folder copy missing or damaged
          if (!need && cur && f.text.includes(cur)) need = true;   // save now: files holding the open design
          if (!need) { kept++; continue; }
          if (!spinOn) spinStart();                    // arrows turn while it writes
          bytes += f.text.length;
          wroteBytes += f.text.length;
          await writeText(f.name, '{"rev":' + rev + ',"hash":"' + f.hash + '","body":' + f.text + '}', dd);
          stale.add(f.name);                           // written but not yet in a manifest
          lsSet(P + 'stale', JSON.stringify([...stale]));
          next.files[f.name] = { rev, hash: f.hash };
          wrote++;
          changed = true;
        }
        const names = s.files.map((f) => f.name);
        for (const n of before) if (!(n in now)) { delete next.files[n]; gone.push(n); changed = true; }
        if (before.join('\n') !== names.join('\n')) changed = true;
        next.parts[part] = names;
        fh[part] = now;
        if (logOn) {
          const ch = wrote ? diffDetail(baseline && baseline.parts ? baseline.parts[part] : null, detail(part, s.data)) : [];
          if (wrote) summary.push(changeSummary(part, ch, !(baseline && baseline.parts && baseline.parts[part])));
          dbg('push:part', { part, action: wrote ? 'write' : 'skip, same hash', rev, files: names.length, wrote, kept,
            bytes, nChanges: ch.length, changes: ch.slice(0, 40) });
          if (wrote) {
            if (!baseline) baseline = { rev: 0, parts: {} };
            baseline.parts[part] = detail(part, s.data);
          }
        }
      }
      if (changed) {
        lsSet(P + 'pending', JSON.stringify({ v: 2, rev, fh }));   // written at once, survives a page closed mid save
        await writeText(MANIFEST, JSON.stringify(next, null, 1));   // manifest last, marks the set complete
        lsSet(P + 'rev', rev);
        lsSet(P + 'fhashes', JSON.stringify(fh));
        if (lsDh) lsSet(P + 'dhash', lsDh);
        ls.removeItem(P + 'stale');
        ls.removeItem(P + 'pending');
        migrateHist = null;
        lastSave = new Date();
        if (logOn && baseline) {
          baseline.rev = rev;
          baseline.at = lastSave.toISOString();
          await saveBaseline();
        }
        for (const n of gone) {
          try { await dd.removeEntry(n); dbg('file:remove', { name: n }); } catch (e) { dbg('file:removeError', { name: n, err: e.name }); }
        }
        checkLater(rev);                               // the cloud may still bring back an older index
        if (fixed && !repair) say((force ? 'save now' : 'open check') + ': ' + fixed + (fixed === 1 ? ' file' : ' files') + ' missing or damaged in the folder, written again', 'warn');
        if (repair) say('index rebuilt as rev ' + rev + ', ' + fixed + (fixed === 1 ? ' file' : ' files') + ' written again' + (summary.length ? ': ' + summary.join('; ') : '') + ' (' + secs(pt0) + ')');
        else say((force ? 'save now, ' : why ? why + ', ' : '') + 'saved rev ' + rev + ': ' + (summary.join('; ') || 'index') + ' (' + mb(wroteBytes) + ', ' + secs(pt0) + ')');
      } else if (force) say(cur ? 'save now: folder already up to date' : 'save now: nothing waiting');
      dbg('push:done', { changed, rev: changed ? rev : lsRev(), ms: Math.round(performance.now() - pt0), dirtyAfter: [...dirty] });
      ok = true;
      if (chipMode !== 'idle' || panelKind === 'msg') idle();   // back to normal after an error or a first save
      else if (panelKind === 'menu' && changed) menu();       // open menu shows the new time
      spinStop(() => { if (!timerAt) ringEnd(); });   // stroke fades once the arrows rest, a new countdown keeps it
    } catch (e) {
      dbg('push:error', { msg: prev(e && e.message ? e.message : e, 400), name: e && e.name, parts });
      say('save failed: ' + (e && e.message ? e.message : e), 'error');
      if (e && typeof e === 'object') e.lsyncLogged = true;
      ringOff();
      for (const p of parts) (softPart(p) ? softDirty : dirty).add(p);   // retry these next time
      throw e;
    } finally {
      busy = false;
      if (!ok) {
        spinStop();                                    // error or conflict: arrows rest, no stroke
        for (const p of softParts) softDirty.add(p);
      }
      if (live && dirty.size) schedule();
    }
  }

  // index read again 15 s and 60 s after a save: if the cloud brought back an older one, rebuild at once
  let checkT = [];

  function checkLater(rev) {
    for (const t of checkT) clearTimeout(t);
    checkT = [15000, 60000].map((ms) => setTimeout(async () => {
      if (!live || busy || lsRev() !== rev) return;     // a newer save checks for itself
      const man = await readJson(MANIFEST, true).catch(() => null);
      if (ownOld(man)) { dbg('check:old', { folder: manSum(man), localRev: rev }); run(() => push(true, false, 'repair')); }
    }, ms));
  }

  // one log item for a part written: which settings or which designs, by name
  function changeSummary(part, ch, first) {
    const PN = { 'layerling.projectShapes': 'designs', 'layerling-design-thumbnails': 'thumbnails' };
    if (first) return (part === LS_PART ? 'settings' : PN[part.slice(4)] || part.slice(4)) + ' (first save)';
    const keys = ch.map((c) => c.k).filter((k) => !k.startsWith('#'));
    if (!keys.length && ch.length === 0) return (part === LS_PART ? 'settings' : PN[part.slice(4)] || part.slice(4)) + ' (file written again)';
    if (part === LS_PART) {
      const names = keys.map((k) => k.replace(/^layerling\./, ''));
      return 'settings ' + names.length + (names.length === 1 ? ' key' : ' keys') + (names.length ? ' (' + names.slice(0, 4).join(', ') + (names.length > 4 ? ', …' : '') + ')' : '');
    }
    const db = part.slice(4);
    const ids = keys.map((k) => {                      // record key after the store name, last string of a compound key
      try {
        const v = JSON.parse(k.slice(k.indexOf(' ') + 1));
        return Array.isArray(v) ? String(v.filter((x) => typeof x === 'string').pop() || v.join('/')) : String(v);
      } catch (e) { return k; }
    });
    if (db === 'layerling.projectShapes') {
      let names = {};
      try { for (const p of JSON.parse(lsGet('layerling.projects') || '[]')) names[p.id] = p.name; } catch (e) { names = {}; }
      const list = [...new Set(ids)].map((id) => (names[id] ? '"' + names[id] + '"' : id.slice(0, 8)));
      return (list.length === 1 ? 'design ' : 'designs ') + list.join(', ');
    }
    if (db === 'layerling-design-thumbnails') return ids.length + (ids.length === 1 ? ' thumbnail' : ' thumbnails');
    return db + ' ' + ids.length + (ids.length === 1 ? ' record' : ' records');
  }

  async function forcePush(man) {
    if (man && man.format !== 2) return migrate(man, true);   // old format folder: this browser's data wins, new format
    dbg('forcePush', { folder: manSum(man), localRevBefore: lsRev() });
    lsSet(P + 'rev', man ? man.rev : 0);
    lsSet(P + 'fhashes', '{}');                        // rewrite every file
    live = true;
    await push(true);
  }

  // ---- old format (up to 0.7.2): loaded as usual, then saved in the new format, old files go to old_data

  let migrateHist = null;                              // revisions of the old manifest, carried into the new one

  async function migrate(lman, overwrite) {
    dbg('migrate:start', { overwrite: !!overwrite, folder: manSum(lman), localRev: lsRev() });
    lsSet(P + 'rev', Math.max(lsRev(), lman.rev));     // new revisions follow the old ones
    lsSet(P + 'fhashes', '{}');
    ls.removeItem(P + 'stale');
    migrateHist = lman.hist || null;
    live = true;
    phase = 'live';
    await push(true);                                  // the new format is complete before anything old moves
    if (!(await exists(MANIFEST))) throw new Error('migration not written');
    await moveLegacy('migrated');
    ls.removeItem(P + 'hashes');
    dbg('migrate:done', { rev: lsRev() });
    say('old format folder converted (rev ' + lsRev() + '), old files moved to ' + OLD_DIR);
    ui(t('migrated'), [['×', rest]]);
  }

  // old files in the root go to old_data, also cloud copies of them; copied first, then deleted
  async function moveLegacy(reason) {
    const list = [];
    for await (const [n, h] of dir.entries()) if (h.kind === 'file' && LEGACY_RE.test(n)) list.push([n, h]);
    if (!list.length) return;
    let old = await dir.getDirectoryHandle(OLD_DIR, { create: true });
    if (reason !== 'migrated') {                       // never over the copy taken at the conversion
      const d = new Date();
      old = await old.getDirectoryHandle('leftovers ' + d.toISOString().slice(0, 19).replace(/[:T]/g, '-'), { create: true });
    }
    for (const [n, h] of list) {
      await writeText(n, await (await h.getFile()).text(), old);
      await dir.removeEntry(n);
    }
    dbg('legacy:moved', { reason, files: list.map((x) => x[0]) });
    if (reason !== 'migrated') say('old format files found in the folder (' + list.map((x) => x[0]).join(', ') + '), moved to ' + OLD_DIR, 'warn');
  }

  // ---- restore: folder -> local, runs on a load where the app is kept from starting

  async function requestRestore() {
    dbg('restore:request', { localRev: lsRev(), stack: prev(new Error().stack, 400) });
    say('loading from folder');
    if (!dir) return noFolder();
    if (!(await folderOk())) return folderGone();     // never stop the app for a folder that isn't there
    live = false;
    sessionStorage.setItem(RESTORE_FLAG, '1');
    await dbgToFolder('before restore');
    reload();
  }

  // ---- folder presence

  let missing = false;                                 // linked folder moved or deleted

  async function folderOk() {
    try {
      for await (const k of dir.keys()) break;         // a moved folder throws here
      return true;
    } catch (e) {
      if (e && e.name === 'NotFoundError') return false;
      throw e;
    }
  }

  function noFolder() {                                // resting state without a usable folder
    live = false;
    dbgDiscard();
    gate(() => {
      setChip('nofolder');
      closePanel();
      lastMsg = 'LayerSync';
    });
  }

  function folderGone() {
    dbg('folderGone', {});
    missing = true;
    noFolder();
    ui(t('folder_gone'));
    setTimeout(() => { if (missing) noFolder(); }, 2500);
  }

  function rest() {                                    // back to whatever the normal state is
    if (!dir || missing) noFolder();
    else idle();
  }

  async function loadDb(d) {
    const r = indexedDB.open(d.name, d.version);
    r.onupgradeneeded = () => {
      for (const s of d.stores) {
        const st = r.result.createObjectStore(s.name, { keyPath: s.keyPath, autoIncrement: s.autoIncrement });
        for (const i of s.indexes) st.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multiEntry });
      }
    };
    const db = await req(r);
    try {
      if (!d.stores.length) return;
      const tx = db.transaction(d.stores.map((s) => s.name), 'readwrite');
      for (const s of d.stores) {
        const st = tx.objectStore(s.name);
        for (const [k, v] of s.records) {
          if (s.keyPath === null) st.put(dec(v), dec(k));   // out of line keys
          else st.put(dec(v));
        }
      }
      await done(tx);
    } finally {
      db.close();
    }
  }

  // thumbnails missing from the folder come back from the browser, old or not; none at all is left to the app
  async function keepThumbs(here, folder) {
    const have = new Set();
    if (folder) for (const st of folder.stores) for (const r of st.records) if (r) have.add(st.name + JSON.stringify(r[0]));
    const add = { name: here.name, version: folder ? folder.version : here.version, stores: here.stores.map((st) => ({
      ...st, records: st.records.filter((r) => r && !have.has(st.name + JSON.stringify(r[0]))) })) };
    const n = add.stores.reduce((a, st) => a + st.records.length, 0);
    if (!n) return;
    await loadDb(add);
    say(n + (n === 1 ? ' thumbnail' : ' thumbnails') + ' missing in the folder, kept from this browser', 'warn');
  }

  async function doRestore() {
    const rt0 = performance.now();
    const v2 = await exists(MANIFEST);
    const man = await readJson(v2 ? MANIFEST : LEGACY_MAN);
    dbg('restore:manifest', { folder: manSum(man), localRev: lsRev() });
    if (!man) throw new Error(t('folder_empty'));
    // read and check everything first, nothing local is touched if drive is still syncing
    const files = {};
    lateFiles = [];
    for (const part of Object.keys(man.parts)) files[part] = await readFolderPart(part, man);
    if (lateFiles.length) {                            // nothing touched yet: the local data stays as it is
      say('sync not completed: ' + lateFiles.length + (lateFiles.length === 1 ? ' file' : ' files') + ' from ' + who(man) + ' not arrived yet (' + lateFiles.join(', ') + ')', 'warn');
      throw Object.assign(new Error('sync not completed'), { late: { n: lateFiles.length, device: who(man) } });
    }
    if (logOn) await dbgFolderDiff(man, 'beforeRestore');   // what is about to be replaced here
    const thumbsHere = (await dbNames()).includes(SOFT_DB) ? await dumpDb(SOFT_DB).catch(() => null) : null;
    touched = true;                                    // from here local data is being replaced
    for (const n of await dbNames()) {
      await new Promise((ok, ko) => {
        const r = indexedDB.deleteDatabase(n);
        r.onsuccess = ok;
        r.onerror = () => ko(r.error);
        r.onblocked = () => ko(new Error(t('close_tabs')));
      });
    }
    for (const part of Object.keys(files)) if (part !== LS_PART && files[part]) await loadDb(files[part]);
    if (thumbsHere) await keepThumbs(thumbsHere, files[dbPart(SOFT_DB)]);
    const keep = [];
    if (files[LS_PART]) {                              // settings file left out: this browser keeps its own
      for (let i = 0; i < ls.length; i++) if (ls.key(i).startsWith(P) || local(ls.key(i))) keep.push([ls.key(i), ls.getItem(ls.key(i))]);
      ls.clear();
      for (const [k, v] of keep) ls.setItem(k, v);
      for (const [k, v] of Object.entries(files[LS_PART])) if (!local(k)) ls.setItem(k, v);
    }
    lsSet(P + 'dhash', await designHash(files[LS_PART] || dumpLs()));
    lsSet(P + 'rev', man.rev);
    if (v2) {
      const fh = {};
      for (const [part, names] of Object.entries(man.parts)) fh[part] = Object.fromEntries(names.map((n) => [n, man.files[n].hash]));
      lsSet(P + 'fhashes', JSON.stringify(fh));
      ls.removeItem(P + 'hashes');
    } else {
      lsSet(P + 'hashes', JSON.stringify(Object.fromEntries(Object.entries(man.parts).map(([p, i]) => [p, i.hash]))));
      ls.removeItem(P + 'fhashes');
    }
    ls.removeItem(P + 'pending');
    ls.removeItem(P + 'stale');
    if (logOn) {
      baseline = { rev: man.rev, at: new Date().toISOString(), from: 'restore', parts: {} };
      for (const part of Object.keys(files)) if (files[part]) baseline.parts[part] = detail(part, files[part]);
      await saveBaseline();
    }
    say('loaded rev ' + man.rev + ' by ' + who(man) + (v2 ? '' : ' (old format)') + ' (' + Object.values(man.parts).reduce((a, n) => a + (Array.isArray(n) ? n.length : 1), 0) + ' files, ' + secs(rt0) + ')');
    dbg('restore:done', { rev: man.rev, format: v2 ? 2 : 1, parts: Object.keys(files), lsKeys: Object.keys(files[LS_PART] || {}).length,
      dbs: Object.keys(files).filter((p) => p !== LS_PART) });
    await dbgFlush();
  }

  let touched = false;
  let lateFiles = [];

  // nothing touched yet: give the app back its untouched data
  function failRestore(msg) {
    sessionStorage.setItem(RESTORE_FAILED, '1');       // the next load asks instead of trying again by itself
    ui(t('back_to_app', { msg }));
    setTimeout(reload, 2500);
  }

  async function finishRestore() {
    ui(t('restoring'));
    if (!(await folderOk())) return failRestore(t('folder_missing'));
    try {
      await doRestore();
    } catch (e) {
      dbg('restore:error', { touched, msg: prev(e && e.message ? e.message : e, 400) });
      if (e && e.late && !touched) {                   // files on their way: say so after the reload, retry only on request
        sessionStorage.setItem(INCOMPLETE, JSON.stringify(e.late));
        await dbgFlush();
        await dbgToFolder('restore incomplete');
        return reload();
      }
      say('load failed: ' + (e && e.message ? e.message : e) + (touched ? ' (local data partly replaced, retry offered)' : ' (nothing changed here)'), 'error');
      await dbgFlush();
      await dbgToFolder('restore error');
      if (!touched) return failRestore(t('restore_failed', { err: e && e.message ? e.message : e }));
      return ui(t('restore_failed', { err: e && e.message ? e.message : e }), [[t('retry'), finishRestore]]);   // half done, folder still intact
    }
    await dbgToFolder('restored');
    reload();
  }

  async function restoreMode() {
    sessionStorage.removeItem(RESTORE_FLAG);           // a failed restore never loops
    phase = 'restore';
    dbg('restoreMode', { url: location.href });
    window.stop();                                     // keep the app from booting
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes) if (n.tagName === 'SCRIPT') n.remove();
    }).observe(document, { childList: true, subtree: true });
    uiReady = true;
    dir = await loadHandle();
    if (!dir) return failRestore(t('no_folder_set'));
    if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      return ui(t('allow_access'), [[t('allow'), async () => {
        if ((await dir.requestPermission({ mode: 'readwrite' })) === 'granted') await finishRestore();
      }]]);
    }
    await finishRestore();
  }

  // ---- sync decision

  async function sync(auto) {
    live = false;
    phase = 'sync';
    const v2 = await exists(MANIFEST);
    const lman = await readJson(LEGACY_MAN, true);
    if (!v2 && lman) return legacySync(auto, lman);    // old format folder, converted once in step
    if (v2 && lman) await moveLegacy('leftovers');     // written by an old LayerSync or left by a cut short conversion
    const man = v2 ? await readJson(MANIFEST) : null;
    recoverPending(man);
    const rev = lsRev();
    dbg('sync', { auto: !!auto, localRev: rev, folder: manSum(man), knownParts: knownParts() });
    if (man && man.time && !lastSave) lastSave = new Date(man.time);   // last save in the folder, from any computer
    say((auto ? 'open ' + VERSION + ', ' : 'check, ') + 'folder ' + dir.name + ', local rev ' + rev + ', folder rev ' + (man ? man.rev + ' by ' + who(man) : 'none'));
    if (logOn) await sayCopies();
    if (logOn) {
      await dbgListFolder('sync');
      if (man && man.rev !== rev) await dbgFolderDiff(man, 'sync');
    }
    // empty folder or already in step, just push whatever is new here
    if (!man || man.rev === rev) {
      dbg('decision', { path: man ? 'in sync, push local news' : 'empty folder, seed it' });
      if (!man) say('empty folder: first save from here');
      live = true;
      phase = 'live';
      return push(true, false, 'open');               // also checks every file is really in the folder
    }
    // last load found files not arrived yet: tell it, retry only when asked
    const late = sessionStorage.getItem(INCOMPLETE);
    if (late) {
      sessionStorage.removeItem(INCOMPLETE);
      sessionStorage.removeItem(RESTORE_FAILED);
      let l = {};
      try { l = JSON.parse(late); } catch (e) { l = {}; }
      dbg('decision', { path: 'restore incomplete, ask', late: l });
      return ui(t(l.n === 1 ? 'sync_incomplete_1' : 'sync_incomplete', { n: l.n, device: l.device || who(man) }),
        [[t('retry'), () => { say('retry load from folder'); return requestRestore(); }]]);
    }
    // our own index brought back by the cloud: rebuild it, no question
    if (ownOld(man)) {
      dbg('decision', { path: 'own index gone back, rebuild', localRev: rev, folder: manSum(man) });
      live = true;
      phase = 'live';
      return push(true, false, 'repair');
    }
    // first link of this browser to a folder that already has data, take it
    if (rev === 0) { dbg('decision', { path: 'first link, restore' }); say('first link of this browser: load from folder'); return autoRestore(man); }
    // folder is newer and nothing changed here, take it
    if (man.rev > rev && !(await localChanged())) {
      dbg('decision', { path: auto ? 'folder newer, local clean, restore' : 'folder newer, local clean, ask' });
      say('folder newer, nothing changed here: ' + (auto ? 'load from folder' : 'asking to load'));
      if (auto) return autoRestore(man);
      return ui(t('folder_updated', { device: who(man) }), [[t('load'), () => { say('choice: load from folder'); return requestRestore(); }]]);
    }
    dbg('decision', { path: man.rev > rev ? 'CONFLICT: folder newer and local changed' : 'CONFLICT: folder rev lower than local rev', localRev: rev, folderRev: man.rev });
    conflict(man);
  }

  async function legacySync(auto, lman) {
    recoverPending(lman);
    const rev = lsRev();
    dbg('sync', { auto: !!auto, legacy: true, localRev: rev, folder: manSum(lman), storedHashes: lsHashes() });
    say((auto ? 'open ' + VERSION + ', ' : 'check, ') + 'folder ' + dir.name + ' (old format), local rev ' + rev + ', folder rev ' + lman.rev + ' by ' + who(lman));
    if (logOn) await dbgListFolder('sync');
    if (lman.rev === rev) { dbg('decision', { path: 'old format, in step: convert' }); say('old format folder in step: converting'); return migrate(lman); }
    if (rev === 0) { dbg('decision', { path: 'old format, first link: restore' }); say('first link of this browser: load from folder'); return autoRestore(lman); }
    if (lman.rev > rev && !(await localChanged())) {
      dbg('decision', { path: 'old format, folder newer, local clean: restore' });
      say('folder newer, nothing changed here: ' + (auto ? 'load from folder' : 'asking to load'));
      if (auto) return autoRestore(lman);
      return ui(t('folder_updated', { device: who(lman) }), [[t('load'), () => { say('choice: load from folder'); return requestRestore(); }]]);
    }
    dbg('decision', { path: 'CONFLICT (old format)', localRev: rev, folderRev: lman.rev });
    conflict(lman);
  }

  // a restore that failed on the last load is not tried again by itself: no reload loop
  function autoRestore(man) {
    if (sessionStorage.getItem(RESTORE_FAILED)) {
      sessionStorage.removeItem(RESTORE_FAILED);
      dbg('restore:held', { why: 'last restore failed', folder: manSum(man) });
      say('last load failed: asking before trying again', 'warn');
      return ui(t('folder_updated', { device: who(man) }), [[t('load'), () => { say('choice: load from folder'); return requestRestore(); }]]);
    }
    return requestRestore();
  }

  // the last save here was cut short (tab closed mid save): if the folder shows it arrived,
  // this browser takes it as done, so its own data no longer looks like unsaved changes
  function recoverPending(man) {
    let pend = null;
    try { pend = JSON.parse(lsGet(P + 'pending') || 'null'); } catch (e) { /* broken, drop it */ }
    ls.removeItem(P + 'pending');
    if (!pend || !(pend.rev > lsRev())) return;
    const arrived = !!man && ((man.rev === pend.rev && man.device === device) ||
      (man.hist || []).some((h) => h.rev === pend.rev && h.device === device));
    dbg('pending', { rev: pend.rev, localRev: lsRev(), folder: manSum(man), arrived });
    say(arrived ? 'last save here (rev ' + pend.rev + ') was cut short but reached the folder: taken as done'
      : 'last save here (rev ' + pend.rev + ') was cut short before reaching the folder', 'warn');
    if (!arrived) return;                              // never reached the folder: local changes are real
    lsSet(P + 'rev', pend.rev);
    if (pend.v === 2) lsSet(P + 'fhashes', JSON.stringify(pend.fh));
    else lsSet(P + 'hashes', JSON.stringify(pend.hashes));
    ls.removeItem(P + 'stale');
  }

  function conflict(man) {
    dbg('conflict:shown', { localRev: lsRev(), folder: manSum(man) });
    ringOff();
    const behind = man.rev < lsRev();                  // folder from another history (reset, restored, other numbering)
    say('folder rev ' + man.rev + ' by ' + who(man) + ', local rev ' + lsRev() + ': ' +
      (behind ? 'folder has a different history than this browser' : 'folder changed and this browser has changes of its own'), 'conflict');
    if (logOn) dbgWhy(man).catch((e) => say('conflict details failed: ' + (e && e.message), 'error')).then(() => dbgToFolder('conflict'));
    const msg = behind ? t('conflict_history', { device: who(man), folder: man.rev, local: lsRev() })
      : t('conflict', { device: who(man), time: man.time });
    ui(msg, [[t('load_from_folder'), () => { say('choice: load from folder'); return requestRestore(); }],
      [t('overwrite_folder'), () => { say('choice: overwrite folder'); return forcePush(man); }]]);
  }

  // cloud copies of our files in the folder: two places wrote the same file
  async function sayCopies() {
    try {
      const copies = (await folderFiles()).filter((f) => f.conflictCopy).map((f) => f.name);
      if (copies.length) say('cloud copies in the folder: ' + copies.join(', '), 'warn');
    } catch (e) { /* listing is only a check */ }
  }

  async function choose() {
    dbg('folder:pick', { old: dir && dir.name });
    const h = await window.showDirectoryPicker({ id: 'lsync', mode: 'readwrite' });
    dbg('folder:picked', { name: h.name, sameAsOld: dir ? await dir.isSameEntry(h).catch(() => null) : null });
    say('sync folder set: ' + h.name);
    await saveHandle(h);
    dir = h;
    lsSet(P + 'rev', 0);                               // new folder, forget the old sync state
    lsSet(P + 'hashes', '{}');
    lsSet(P + 'fhashes', '{}');
    ls.removeItem(P + 'pending');
    ls.removeItem(P + 'stale');
    missing = false;
    await sync(false);
  }

  async function start() {
    phase = 'start';
    dir = await loadHandle();
    dbg('start', { version: VERSION, linked: !!dir, folder: dir && dir.name, localRev: lsRev(), knownParts: knownParts(),
      pushDelay, lang, lastSync: lsGet(P + 'dbgLastSync') });
    if (!dir) return noFolder();                       // first run, no error
    dbg('permission', { state: await dir.queryPermission({ mode: 'readwrite' }) });
    if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') say('folder access needs permission again', 'warn');
    if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      return ui(t('reconnect_msg'), [[t('reconnect'), async () => {
        const st = await dir.requestPermission({ mode: 'readwrite' });
        dbg('permission:asked', { state: st });
        if (st !== 'granted') return;
        if (!(await folderOk())) return folderGone();
        await sync(true);
      }], [t('set_folder'), choose]]);
    }
    if (!(await folderOk())) return folderGone();
    missing = false;
    if (logOn) {
      dbgToFolder('start');                            // lines left from the last visit
      await dbgListFolder('start');
      await dbgDiff('start');                          // what changed here since the last sync, before deciding
    }
    await sync(true);
  }

  async function recheck() {
    dbg('recheck', { live, busy, localRev: lsRev() });
    if (!live || busy) return;
    if (!(await folderOk())) return folderGone();      // folder moved while the tab was in background
    const man = await readJson(MANIFEST);
    dbg('recheck:folder', { localRev: lsRev(), folder: manSum(man) });
    if (man && man.rev !== lsRev()) await sync(false);  // another computer pushed meanwhile
  }

  // ---- tiny ui, shadow dom so the app css never leaks in
  // chip: compact widget inside layerling's top bar, floats if the bar isn't found
  // panel: menu and messages, a dropdown under the chip

  const POS_HOME = ['calc(33.3% - 200px)', '16px'];    // floating fallback, centre x and top on the start page
  const POS_EDITOR = ['calc(50% + 50px)', '3px'];      // floating fallback in the editor
  let uiReady = false;
  let pendingUi = null;
  let chipHost = null;
  let chipRoot = null;
  let chipMode = null;                                 // idle | nofolder
  let panelHost = null;
  let panelRoot = null;
  let panelKind = null;                                // null | menu | msg

  let widgetBg = '#fefaf5';                            // widget background, set from the popup
  let arrowsFile = 'anim_arrows_light.png';            // light arrows on dark backgrounds
  let assetBase = null;                                // extension url of the icons, from bridge.js

  const GEAR_LABEL = 'settings';
  const GEAR = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>' +
    '<circle cx="12" cy="12" r="3"/></svg>';

  const CSS = '<style>.w{font:12px system-ui,sans-serif;background:var(--bg);color:var(--fg);padding:5px 8px;border-radius:6px;' +
    'display:flex;gap:6px;align-items:center;border:1px solid var(--bd);opacity:.9;white-space:nowrap}' +
    '.p{max-width:460px;white-space:normal;flex-wrap:wrap}' +
    '.c{padding:2px 7px}.c button{padding:0 6px;line-height:13px}' +   // chip: 28 px tall like the toolbar buttons, flat button
    'button{font:inherit;line-height:14px;background:var(--btn);color:var(--bfg);border:0;border-radius:4px;padding:3px 7px;cursor:pointer;white-space:nowrap;' +
    'display:inline-flex;align-items:center;justify-content:center}' +   // text centred in height on every system font
    'button:hover{background:var(--hov)}' +
    'button{position:relative}.dot{position:absolute;top:-3px;right:-3px;width:7px;height:7px;border-radius:50%;background:#2f9be0;border:1.5px solid var(--bg)}' +
    '.g{padding:3px 5px;display:inline-flex;align-items:center}.g svg{display:block}' +
    '.ic{position:relative;width:22px;height:22px;flex:none}.ic img{position:absolute;inset:0;width:100%;height:100%}' +
    '.spin{animation:r 2s cubic-bezier(.45,0,.55,1)}@keyframes r{to{transform:rotate(360deg)}}' +
    '.c{position:relative}.ring{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}' +
    '.ring path{fill:none;stroke:var(--ring);stroke-width:2;stroke-dasharray:100 100;stroke-dashoffset:100;opacity:0}</style>';

  // buttons and hover derived from the background, text flips dark on light colours
  function applyColors() {
    const c = [1, 3, 5].map((i) => parseInt(widgetBg.slice(i, i + 2), 16));
    const lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
    const light = lum > 0.6;
    arrowsFile = lum < 0.45 ? 'anim_arrows_light.png' : 'anim_arrows.png';
    const a = chipRoot && chipRoot.querySelector('.arrows');
    if (a && assetBase) a.src = assetBase + arrowsFile;   // swap in place, a running spin keeps going
    const mix = (k) => '#' + c.map((v) => Math.round(light ? v * (1 - k) : v + (255 - v) * k).toString(16).padStart(2, '0')).join('');
    for (const h of [chipHost, panelHost]) {
      if (!h) continue;
      h.style.setProperty('--bg', widgetBg);
      h.style.setProperty('--bd', '#' + c.map((v) => Math.round(v * 0.8).toString(16).padStart(2, '0')).join(''));   // border, same hue darker
      h.style.setProperty('--btn', mix(0.12));
      h.style.setProperty('--hov', mix(0.25));
      h.style.setProperty('--fg', light ? '#1b2224' : '#eef4f4');
      h.style.setProperty('--bfg', light ? '#111' : '#fff');
      h.style.setProperty('--ring', light ? mix(0.32) : mix(0.5));   // countdown stroke, same hue
    }
  }

  // run now, or once the app has settled
  function gate(fn) {
    if (uiReady) fn();
    else pendingUi = fn;
  }

  function buildChip() {
    if (!chipHost) {
      chipHost = document.createElement('div');
      chipRoot = chipHost.attachShadow({ mode: 'open' });
    }
    applyColors();
    chipRoot.innerHTML = CSS + '<div class="w c"><span>LayerSync</span></div>';
    const w = chipRoot.querySelector('.w');
    const nofolder = chipMode === 'nofolder';
    if (!nofolder && assetBase) {                      // logo stays, arrows spin on every save
      const i = document.createElement('span');
      i.className = 'ic';
      i.innerHTML = '<img alt="" src="' + assetBase + 'anim_logo.png"><img alt="" class="arrows" src="' + assetBase + arrowsFile + '">';
      w.appendChild(i);
    }
    const b = document.createElement('button');
    b.textContent = nofolder ? t('set_folder') : '⋯';
    if (!nofolder && updateAvail) b.insertAdjacentHTML('beforeend', '<i class="dot"></i>');   // new version out
    b.onclick = () => { dbg('ui:click', { button: nofolder ? 'set folder (chip)' : '⋯ (chip)' }); return run(nofolder ? choose : () => (panelKind === 'menu' ? idle() : menu())); };
    w.appendChild(b);
    if (!nofolder) w.insertAdjacentHTML('beforeend', '<svg class="ring"><path pathLength="100"/><path pathLength="100"/></svg>');
    place();
  }

  function setChip(mode, force) {
    if (mode === chipMode && chipHost && !force) return;
    if (mode !== chipMode) dbg('ui:chip', { from: chipMode, to: mode });
    chipMode = mode;
    buildChip();
  }

  function showPanel(msg, btns, kind) {
    if (!chipMode) setChip(dir && !missing ? 'idle' : 'nofolder');
    if (!panelHost) {
      panelHost = document.createElement('div');
      panelHost.style.cssText = 'position:fixed;z-index:2147483647';
      panelRoot = panelHost.attachShadow({ mode: 'open' });
    }
    if (kind !== 'menu' || panelKind !== 'menu') dbg('ui:panel', { kind, msg: prev(msg, 300), buttons: btns.map((x) => x[0]) });
    applyColors();
    panelRoot.innerHTML = CSS + '<div class="w p"><span></span></div>';
    panelRoot.querySelector('span').textContent = msg;
    for (const [label, fn] of btns) {
      const b = document.createElement('button');
      if (label === GEAR_LABEL) {                      // icon button, name shown on hover
        b.className = 'g';
        b.title = t('settings');
        b.innerHTML = GEAR + (updateAvail ? '<i class="dot"></i>' : '');
      } else b.textContent = label;
      b.onclick = () => { dbg('ui:click', { button: label, panel: kind, msg: prev(msg, 200) }); return run(fn); };
      panelRoot.querySelector('.w').appendChild(b);
    }
    if (!panelHost.isConnected) (document.body || document.documentElement).appendChild(panelHost);
    const wasOpen = panelKind;
    panelKind = kind;
    placePanel();
    if (!wasOpen) follow();
  }

  function closePanel() {
    if (panelKind) dbg('ui:close', { kind: panelKind });
    panelKind = null;
    if (panelHost) panelHost.remove();
  }

  // under the chip, right edges aligned, kept inside the window
  function placePanel() {
    if (!panelKind || !panelHost || !chipHost || !chipHost.isConnected) return;
    const r = chipHost.getBoundingClientRect();
    const pw = panelHost.offsetWidth;
    let left = r.right - pw;
    if (left < 8) left = Math.min(r.left, window.innerWidth - pw - 8);
    panelHost.style.left = Math.max(8, left) + 'px';
    panelHost.style.top = (r.bottom + 6) + 'px';
  }

  function follow() {                                  // the focus bar can be dragged, the panel tags along
    if (!panelKind) return;
    placePanel();
    requestAnimationFrame(follow);
  }

  // messages and questions go to the panel, the chip stays put
  function ui(msg, btns = []) {
    gate(() => {
      lastMsg = msg;
      showPanel(msg, btns, 'msg');
    });
  }

  const inEditor = () => new URLSearchParams(location.search).has('editor');
  const shown = (el) => el && el.getClientRects().length > 0;

  // where the chip lives: focus bar, else right before "System", else nowhere (float)
  function anchor() {
    const bar = document.querySelector('.focus-mode-bar');
    if (shown(bar)) return [bar, null];
    const theme = document.querySelector('.theme-switch');
    if (shown(theme)) return [theme.parentElement, theme];
    return null;
  }

  function place() {
    if (!chipHost) return;
    const loading = shown(document.querySelector('.editor-loading-screen'));   // project opening, layerling shows its skeleton
    const a = loading ? null : anchor();
    const s = chipHost.style;
    if (a) {
      const [parent, before] = a;
      if (chipHost.parentElement !== parent || chipHost.nextSibling !== before) parent.insertBefore(chipHost, before);   // react re-renders can drop us
      s.position = 'relative';
      s.left = s.top = s.transform = s.zIndex = '';
      s.alignItems = 'center';
      s.flex = 'none';
      s.margin = '0 6px';
    } else {
      if (chipHost.parentElement !== document.body) (document.body || document.documentElement).appendChild(chipHost);
      const [x, y] = inEditor() ? POS_EDITOR : POS_HOME;
      s.position = 'fixed';
      s.left = x;
      s.top = y;
      s.transform = 'translateX(-50%)';
      s.zIndex = '2147483647';
      s.margin = '0';
    }
    s.display = loading ? 'none' : 'flex';             // hidden until the project is open
    if (panelHost) panelHost.style.display = loading ? 'none' : '';
    placePanel();
  }

  // page changed: re-place once per frame, catches the loading skeleton and react re-renders at once
  let placeQueued = false;

  function queuePlace() {
    if (placeQueued) return;
    placeQueued = true;
    requestAnimationFrame(() => {
      placeQueued = false;
      place();
    });
  }

  const stamp = () => (live ? ' ✓ ' + (lastSave || new Date()).toTimeString().slice(0, 5) : '');

  function idle() {
    gate(() => {
      setChip('idle');
      closePanel();
      lastMsg = 'LayerSync' + stamp();                 // popup shows the full status
    });
  }

  let updateAvail = false;                             // dots on ⋯ and the gear

  // language or update flag changed: redraw what is on screen
  function relabel() {
    if (chipHost) setChip(chipMode, true);
    if (panelKind === 'menu') menu();
  }

  // ---- countdown to the next save: a stroke fills the chip border from the left, top and bottom together

  let ringAnims = [];
  let ringFade = 0;

  function ringPaths() {
    return chipRoot ? [...chipRoot.querySelectorAll('.ring path')] : [];
  }

  function ringShape() {                               // concentric with the 6 px chip corners
    const w = chipRoot.querySelector('.c');
    const W = w.clientWidth, H = w.clientHeight, i = 1, r = 4, m = H / 2;
    const x0 = i, x1 = W - i, y0 = i, y1 = H - i;
    const [t, b] = ringPaths();
    t.ownerSVGElement.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    t.setAttribute('d', 'M' + x0 + ' ' + m + 'V' + (y0 + r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (x0 + r) + ' ' + y0 + 'H' + (x1 - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + x1 + ' ' + (y0 + r) + 'V' + m);
    b.setAttribute('d', 'M' + x0 + ' ' + m + 'V' + (y1 - r) + 'A' + r + ' ' + r + ' 0 0 0 ' + (x0 + r) + ' ' + y1 + 'H' + (x1 - r) + 'A' + r + ' ' + r + ' 0 0 0 ' + x1 + ' ' + (y1 - r) + 'V' + m);
  }

  function ringOff() {
    clearTimeout(ringFade);
    for (const a of ringAnims) a.cancel();
    ringAnims = [];
  }

  function ringStart(ms, period) {                     // fills up to the next beat, part filled when it is near
    const ps = ringPaths();
    ringOff();
    if (!ps.length || !ps[0].animate) return;
    ringShape();
    const from = 100 * Math.min(1, ms / period);
    ringAnims = ps.map((p) => p.animate([{ strokeDashoffset: from, opacity: 0.75 }, { strokeDashoffset: 0, opacity: 0.75 }],
      { duration: ms, easing: 'linear', fill: 'forwards' }));
  }

  function ringFinish() {                              // running stroke completes in 0.2 s
    const ps = ringPaths();
    if (!ringAnims.length || !ps.length) return Promise.resolve();
    const off = parseFloat(getComputedStyle(ps[0]).strokeDashoffset) || 0;
    for (const a of ringAnims) a.cancel();
    ringAnims = ps.map((p) => p.animate([{ strokeDashoffset: off, opacity: 0.75 }, { strokeDashoffset: 0, opacity: 0.75 }],
      { duration: 200, easing: 'ease-out', fill: 'forwards' }));
    return new Promise((r) => setTimeout(r, 200));
  }

  function ringEnd() {                                 // full stroke fades, the arrows have stopped
    clearTimeout(ringFade);
    if (!ringAnims.length) return;
    ringFade = setTimeout(() => {
      const ps = ringPaths();
      for (const a of ringAnims) a.cancel();
      ringAnims = ps.map((p) => p.animate([{ strokeDashoffset: 0, opacity: 0.75 }, { strokeDashoffset: 0, opacity: 0 }],
        { duration: 1500, easing: 'ease-out', fill: 'forwards' }));
    }, 0);
  }

  // ---- arrows: the 0.7.0 turn (2 s), one more for as long as the save still writes

  let spinOn = false, spinWant = false, spinCb = null;

  function turn(a) {
    a.classList.remove('spin');
    void a.offsetWidth;                                // restart the css animation
    a.classList.add('spin');
    a.addEventListener('animationend', () => turned(a), { once: true });
  }

  function turned(a) {
    if (spinWant && a.isConnected) return turn(a);     // still writing: one more full turn
    a.classList.remove('spin');
    spinOn = false;
    const cb = spinCb;
    spinCb = null;
    if (cb) cb();
  }

  function spinStart() {
    spinWant = true;
    if (spinOn) return;
    const a = chipRoot && chipRoot.querySelector('.arrows');
    if (!a) return;
    spinOn = true;
    turn(a);
  }

  function spinStop(cb) {                              // the current turn ends, then cb
    spinWant = false;
    if (!spinOn) { if (cb) cb(); return; }
    spinCb = cb || null;
  }


  function menu() {
    gate(() => {
      lastMsg = 'LayerSync' + stamp();
      showPanel(live ? '✓ ' + (lastSave || new Date()).toTimeString().slice(0, 5) : t('not_syncing'), [
        [t('save_now'), saveNow],
        [t('reload_data'), () => { say('reload data'); return requestRestore(); }],
        [GEAR_LABEL, openSettings],
        ['×', idle],
      ], 'menu');
    });
  }

  function openSettings() {                            // extension popup, where clicking its icon opens it
    dbg('ui:openSettings', {});
    idle();
    window.postMessage({ __lsync: 'toExt', id: 'openSettings' }, '*');
  }

  // the user wants certainty: everything, right now, whatever the settings
  // whole log plus current state, downloaded as a json file
  async function buildDump(maxEntries) {
    await dbgFlush();
    const db = await dbgOpen();
    let log = await req(db.transaction('log').objectStore('log').getAll());
    const total = log.length;
    if (maxEntries && log.length > maxEntries) log = log.slice(-maxEntries);
    let folder = null;
    try { folder = dir ? await readJson(MANIFEST, true) : null; } catch (e) { folder = 'error: ' + (e && e.message); }
    let files = null;
    try { files = dir ? await folderFiles() : null; } catch (e) { files = 'error: ' + (e && e.message); }
    return {
      exportedAt: new Date().toISOString(), version: VERSION, device, ua: navigator.userAgent,
      state: { phase, live, busy, missing, localRev: lsRev(), knownParts: knownParts(), folder: dir && dir.name,
        pushDelay, lang, color: widgetBg, dirty: [...dirty], lastSave: lastSave && lastSave.toISOString() },
      folderManifest: manSum(folder), folderFiles: files, baseline, extension: await bgLog(), entries: total, log,
    };
  }

  async function exportLog() {
    dbg('export', {});
    const dump = await buildDump(0);
    const log = dump.log;
    dbgToFolder('export');
    const blob = new Blob([JSON.stringify(dump, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'layersync-debug-' + device + '-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json';
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return { entries: log.length };
  }

  // empties the shared log in the folder, and what this browser still had to write into it
  async function clearLog() {
    if (!logOn) throw new Error('log is off');
    dbgQ = [];
    ls.removeItem(P + 'dbgPending');
    const db = await dbgOpen();
    const tx = db.transaction('log', 'readwrite');
    tx.objectStore('log').clear();
    await done(tx);
    await dbgKv('bgUpTo', new Date().toISOString());
    if (dir && !missing && (await dir.queryPermission({ mode: 'readwrite' })) === 'granted') {
      while (logBusy) await sleep(100);                // a write of the log is under way
      logBusy = true;
      try {
        for await (const [n, h] of dir.entries()) if (h.kind === 'file' && LOG_COPY.test(n)) await dir.removeEntry(n).catch(() => {});
        const name = logName('');
        await writeText(LOG_FILE, stampOf(new Date().toISOString()) + ' - ' + name + ': log cleared\n');
      } finally {
        logBusy = false;
        logAgain = false;                              // lines from before the clear are gone anyway
      }
    }
    return { ok: true };
  }

  // no usable folder: what happened meanwhile is not kept for the log
  async function dbgDiscard() {
    if (!logOn) return;
    try {
      await dbgFlush();
      const db = await dbgOpen();
      const keys = await req(db.transaction('log').objectStore('log').getAllKeys());
      if (keys.length) await dbgKv('flushedUpTo', keys[keys.length - 1]);
      await dbgKv('bgUpTo', new Date().toISOString());
    } catch (e) { /* nothing to drop */ }
  }

  // design open in the editor, as the json key its records are stored under
  function openDesign() {
    const id = isEditor() && new URLSearchParams(location.search).get('project');
    return id ? JSON.stringify(id) : null;
  }

  async function saveNow() {
    window.dispatchEvent(new Event('layerling:save-now'));   // app flushes pending edits first
    if (!live) throw new Error(t('not_active'));
    const running = !!timerAt;
    disarm();                                          // this save covers the waiting interval
    if (running) await ringFinish();                   // stroke runs to the end at once
    else ringOff();
    await new Promise((r) => setTimeout(r, 150));      // let the app's flush land
    while (busy) await new Promise((r) => setTimeout(r, 50));   // an automatic save is running, wait for it
    await push(false, true);
  }

  // ---- popup bridge: the extension talks to us through bridge.js with window messages

  // date and time of a save, in the widget language (22/12/2026 21:30)
  const LOCALE = { en: 'en-GB', it: 'it-IT', fr: 'fr-FR', es: 'es-ES', de: 'de-DE', cs: 'cs-CZ' };

  function saveStamp(d) {
    const loc = LOCALE[lang] || 'en-GB';
    return d.toLocaleDateString(loc, { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' +
      d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function status() {
    return { linked: !!dir, missing, folder: dir ? dir.name : null, live, rev: lsRev(), device,
      lastSave: lastSave && !isNaN(lastSave) ? saveStamp(lastSave) : null,
      msg: lastMsg.startsWith('LayerSync') ? '' : lastMsg };   // only warnings, plain status is already shown
  }

  const commands = {
    settings: (a) => {
      const was = { delay: pushDelay, lang, color: widgetBg };
      const ch = {};
      for (const k of Object.keys(was)) if (a[k] !== undefined && a[k] !== was[k]) ch[k] = [was[k], a[k]];
      if (a.log !== undefined && !!a.log !== logOn) {
        if (!a.log) dbg('log', { on: false });
        logOn = !!a.log;
        lsSet(P + 'log', logOn ? '1' : '0');
        if (logOn) {
          dbg('log', { on: true, version: VERSION, device, localRev: lsRev() });
          say('logging from LayerSync ' + VERSION + ', local rev ' + lsRev());
          setTimeout(() => dbgToFolder('log on'), 1500);
        }
      }
      dbg('settings', { received: a, changes: ch });
      const d = [4000, 8000, 12000, 16000].includes(a.delay) ? a.delay : 8000;   // older intervals (1 s, 2 s) become 8 s
      if (d !== pushDelay) {
        pushDelay = d;
        if (timerAt) { disarm(); ringOff(); schedule(); }   // waiting changes follow the new beat
      }
      if (I18N.LANGS.some(([c]) => c === a.lang) && a.lang !== lang) {
        lang = a.lang;
        lsSet(P + 'lang', lang);
        relabel();
      }
      if (/^#[0-9a-f]{6}$/i.test(a.color || '')) {
        widgetBg = a.color;
        applyColors();
      }
    },
    status: () => status(),
    update: (a) => {                                   // newer version on github, from bridge.js
      if (updateAvail === !!a.available) return;
      updateAvail = !!a.available;
      relabel();
    },
    assets: (a) => {
      assetBase = a.base;
      if (chipHost) setChip(chipMode, true);           // icons arrived after the widget
    },
    save: () => saveNow(),
    exportLog: () => exportLog(),
    bgLog: (a) => { if (bgWait) bgWait(a.log || []); },
    clearLog: () => clearLog(),
    popupFailed: () => ui(t('popup_failed'), [['×', rest]]),   // chrome refused to open it
    load: () => requestRestore(),
    choose: () => ui(t('choose_folder'), [[t('set_folder'), choose], ['×', rest]]),   // picker needs a click in the page
  };

  window.addEventListener('message', async (e) => {
    const d = e.data;
    if (e.source !== window || !d || d.__lsync !== 'toPage' || !commands[d.cmd]) return;
    let result = null, error = null;
    const c0 = performance.now();
    if (d.cmd !== 'settings' && d.cmd !== 'bgLog' && d.cmd !== 'status') dbg('cmd', { cmd: d.cmd, args: d.args });   // status: popup polling
    try { result = await commands[d.cmd](d.args || {}); } catch (err) { error = String(err && err.message ? err.message : err); }
    if (d.cmd !== 'settings' && d.cmd !== 'bgLog' && d.cmd !== 'status') dbg('cmd:done', { cmd: d.cmd, error, ms: Math.round(performance.now() - c0) });
    window.postMessage({ __lsync: 'toExt', id: d.id, result: result === undefined ? null : result, error, status: status() }, '*');
  });
  window.postMessage({ __lsync: 'toExt', id: 'hello' }, '*');   // ask bridge.js for the saved settings

  async function run(fn) {
    try {
      await fn();
    } catch (e) {
      dbg('error', { msg: prev(e && e.message ? e.message : e, 400), name: e && e.name, stack: prev(e && e.stack, 600) });
      if (!(e && e.lsyncLogged) && !(e && e.name === 'AbortError')) say('error: ' + (e && e.message ? e.message : e), 'error');
      dbgToFolder('error');
      if (e && e.name === 'AbortError') return rest();   // picker closed
      if (dir && e && e.name === 'NotFoundError' && !(await folderOk().catch(() => true))) return folderGone();
      ui(t('sync_error', { err: e && e.message ? e.message : e }), [[t('retry'), start]]);
    }
  }

  // ---- hooks: every write the app makes marks the part as dirty

  function installHooks() {
    const S = Storage.prototype;
    for (const m of ['setItem', 'removeItem', 'clear']) {
      const orig = S[m];
      S[m] = function (...a) {
        const r = orig.apply(this, a);
        if (this === ls && !(m !== 'clear' && (String(a[0]).startsWith(P) || soft(a[0]) || local(a[0])))) {
          dbg('app:ls', { op: m, key: a[0], val: m === 'setItem' ? prev(a[1], 160) : undefined });
          if (a[0] === 'layerling.projects') renameCheck();
          touch(LS_PART);
        }
        return r;
      };
    }
    const mark = (name) => { if (!EXCLUDED_DB.has(name)) touch(dbPart(name)); };
    const keyOf = (st, a) => {                         // key of a put/add, inline or explicit
      if (a[1] !== undefined) return prev(a[1], 100);
      const kp = st.keyPath;
      if (kp == null || a[0] == null) return '?';
      const get = (p) => p.split('.').reduce((o, k) => (o == null ? o : o[k]), a[0]);
      return prev(Array.isArray(kp) ? kp.map(get) : get(kp), 100);
    };
    for (const m of ['put', 'add', 'delete', 'clear']) {
      const orig = IDBObjectStore.prototype[m];
      IDBObjectStore.prototype[m] = function (...a) {
        const r = orig.apply(this, a);
        const db = this.transaction.db.name;
        if (!EXCLUDED_DB.has(db)) dbg('app:idb', { op: m, db, store: this.name, key: m === 'clear' ? undefined : (m === 'delete' ? prev(a[0], 100) : keyOf(this, a)) });
        mark(db);
        return r;
      };
    }
    for (const m of ['update', 'delete']) {
      const orig = IDBCursor.prototype[m];
      IDBCursor.prototype[m] = function (...a) {
        const r = orig.apply(this, a);
        const src = this.source;
        const st = src.objectStore || src;             // source can be an index
        if (!EXCLUDED_DB.has(st.transaction.db.name)) dbg('app:idb', { op: 'cursor.' + m, db: st.transaction.db.name, store: st.name, key: prev(this.primaryKey, 100) });
        mark(st.transaction.db.name);
        return r;
      };
    }
    for (const m of ['createObjectStore', 'deleteObjectStore']) {
      const orig = IDBDatabase.prototype[m];
      IDBDatabase.prototype[m] = function (...a) {
        const r = orig.apply(this, a);
        mark(this.name);
        return r;
      };
    }
    const origDel = IDBFactory.prototype.deleteDatabase;
    IDBFactory.prototype.deleteDatabase = function (name) {
      if (!EXCLUDED_DB.has(name)) dbg('app:idb', { op: 'deleteDatabase', db: name });
      const r = origDel.call(this, name);
      mark(name);
      return r;
    };
  }

  // ---- boot

  try {                                                // entries saved synchronously at the last close
    const pend = lsGet(P + 'dbgPending');
    if (pend) {
      dbgQ = JSON.parse(pend).concat(dbgQ);
      ls.removeItem(P + 'dbgPending');
    }
  } catch (e) { /* broken, drop it */ }
  dbg('boot', { version: VERSION, device, name: lsGet(P + 'logName'), url: location.href, restoreFlag: !!sessionStorage.getItem(RESTORE_FLAG), ua: navigator.userAgent });
  window.addEventListener('pagehide', (e) => {
    dbg('pagehide', { persisted: e.persisted, live, busy, dirty: [...dirty], savePendingSinceMs: timerAt ? Date.now() - timerAt : null,
      lastSave: lastSave && lastSave.toISOString(), localRev: lsRev() });
    if (logOn) try {                                   // the page is going away, idb writes may not finish
      const pend = JSON.parse(lsGet(P + 'dbgPending') || '[]').concat(dbgQ);
      ls.setItem(P + 'dbgPending', JSON.stringify(pend.slice(-3000)));
      dbgQ = [];
    } catch (err) { /* quota, nothing to do */ }
  });
  let nErr = 0;
  window.addEventListener('error', (e) => {
    if (++nErr > 500 || !e.message) return;          // resource errors have no message
    dbg('page:error', { msg: prev(e.message, 400), file: e.filename, line: e.lineno, col: e.colno, stack: prev(e.error && e.error.stack, 600) });
  });
  window.addEventListener('unhandledrejection', (e) => {
    if (++nErr > 500) return;
    const r = e.reason;
    dbg('page:rejection', { msg: prev(r && r.message ? r.message : r, 400), name: r && r.name, stack: prev(r && r.stack, 600) });
  });
  window.addEventListener('storage', (e) => {        // another tab of this browser wrote localStorage
    if (e.storageArea !== ls) return;
    dbg('otherTab:ls', { key: e.key, was: prev(e.oldValue, 160), now: prev(e.newValue, 160) });
  });
  window.addEventListener('pageshow', (e) => dbg('pageshow', { persisted: e.persisted }));   // persisted: back from bfcache, no boot
  window.addEventListener('online', () => dbg('network', { online: true }));
  window.addEventListener('offline', () => dbg('network', { online: false }));
  let otherTabSaid = false;
  try {                                              // other layerling tabs open in this browser
    const tabId = Math.random().toString(36).slice(2, 7);
    const bc = new BroadcastChannel('lsync-dbg');
    bc.onmessage = (e) => {
      const m = e.data || {};
      dbg('otherTab', { type: m.type, tab: m.tab, url: m.url, phase: m.phase });
      if ((m.type === 'hello' || m.type === 'here') && !otherTabSaid) {
        otherTabSaid = true;
        say('another layerling tab is open in this browser', 'warn');
      }
      if (m.type === 'hello') bc.postMessage({ type: 'here', tab: tabId, url: location.href, phase });
    };
    bc.postMessage({ type: 'hello', tab: tabId, url: location.href, phase });
    window.addEventListener('pagehide', () => bc.postMessage({ type: 'bye', tab: tabId, url: location.href, phase }));
  } catch (e) { /* no broadcast channel */ }
  setInterval(() => dbgToFolder('periodic'), 30 * 1000);   // shared log in the folder, every 30 s when there is news
  if (sessionStorage.getItem(RESTORE_FLAG)) {
    run(restoreMode);
    return;
  }
  installHooks();
  setInterval(place, 500);                             // app changes the address without a reload
  new MutationObserver(queuePlace).observe(document.documentElement, { childList: true, subtree: true });
  // the menu closes on a click outside it or on esc, questions stay until answered
  document.addEventListener('pointerdown', (e) => {
    if (panelKind !== 'menu') return;
    const path = e.composedPath();
    if (!path.includes(chipHost) && !path.includes(panelHost)) idle();   // the click still reaches layerling
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panelKind === 'menu') idle();
  }, true);
  window.addEventListener('load', () => setTimeout(() => {
    uiReady = true;
    if (pendingUi) pendingUi();
    run(start);
  }, 800));
  document.addEventListener('visibilitychange', () => {
    dbg('visibility', { hidden: document.hidden, live, busy, dirty: [...dirty], savePendingSinceMs: timerAt ? Date.now() - timerAt : null });
    if (document.hidden) dbgToFolder('hidden');       // tab left or closing, write the log while we can
    if (!live) return;
    if (document.hidden) {
      if (dirty.size) { disarm(); run(() => push(false, false, 'leave')); }   // flush when leaving the tab
    } else run(recheck);
  });
})();
