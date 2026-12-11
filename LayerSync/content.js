// LayerSync, chrome extension
// mirror layerling browser storage (localStorage + indexeddb) into a user chosen folder
// injected in the page world at document_start, before the app boots

(() => {
  'use strict';

  const P = 'lsync.';                                  // prefix of our own localStorage keys, never mirrored
  const HDB = 'lsync-handles';                         // our own db, holds the folder handle
  const EXCLUDED_DB = new Set([HDB, 'layerling-file-backups', 'layerling-storage-probe']);
  const RESTORE_FLAG = P + 'restore';                  // sessionStorage, next load is a restore
  const MANIFEST = 'manifest.json';
  const LS_PART = 'ls';
  let pushDelay = 2000;                                // ms of quiet before writing to the folder, set from the popup
  let onlyChanged = true;                              // false: every save rewrites all files
  let lastSave = null;                                 // time of the last write to the folder
  let lastMsg = '';                                    // what the widget shows, for the popup

  const ls = window.localStorage;
  const lsGet = (k) => ls.getItem(k);
  const lsSet = (k, v) => ls.setItem(k, String(v));
  const lsRev = () => parseInt(lsGet(P + 'rev'), 10) || 0;
  const lsHashes = () => JSON.parse(lsGet(P + 'hashes') || '{}');

  const I18N = globalThis.__lsyncI18n;                // i18n.js, loaded just before us
  let lang = lsGet(P + 'lang') || 'en';               // kept locally so restore mode speaks it too
  const t = (k, v) => I18N.t(lang, k, v);

  let device = lsGet(P + 'device');
  if (!device) {
    device = (navigator.platform || 'pc') + '-' + Math.random().toString(36).slice(2, 7);
    lsSet(P + 'device', device);
  }

  let dir = null;                                      // folder handle
  let live = false;                                    // folder linked and in sync, changes get pushed
  let busy = false;
  let timer = 0;
  const dirty = new Set();                             // parts touched since last push

  // ---- reloads we start ourselves skip the app "leave site?" question

  let reloading = false;

  const pd = Event.prototype.preventDefault;
  BeforeUnloadEvent.prototype.preventDefault = function () {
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

  // ---- small helpers

  const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const done = (tx) => new Promise((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => ko(tx.error); });
  const dbPart = (name) => 'idb:' + name;
  const partFile = (part) => (part === LS_PART ? 'localstorage.json' : 'idb_' + encodeURIComponent(part.slice(4)) + '.json');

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
      if (!k.startsWith(P)) keys.push(k);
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

  async function snap(part) {
    let data;
    if (part === LS_PART) data = dumpLs();
    else {
      const name = part.slice(4);
      if (!(await dbNames()).includes(name)) return null;   // db gone
      data = await dumpDb(name);
    }
    const text = JSON.stringify(data);
    return { text, hash: await sha(text) };
  }

  async function allParts(known) {
    const s = new Set([LS_PART, ...(await dbNames()).map(dbPart), ...known]);
    return [...s];
  }

  async function localChanged() {
    const stored = lsHashes();
    for (const part of await allParts(Object.keys(stored))) {
      const s = await snap(part);
      if ((s ? s.hash : undefined) !== stored[part]) return true;
    }
    return false;
  }

  // ---- folder io

  async function readJson(name) {
    try {
      const f = await (await dir.getFileHandle(name)).getFile();
      return JSON.parse(await f.text());
    } catch (e) {
      if (e.name === 'NotFoundError') return null;
      throw e;
    }
  }

  async function writeText(name, text) {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(text);
    await w.close();                                   // swap file committed here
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

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => run(() => push(false)), pushDelay);
  }

  function touch(part) {
    dirty.add(part);
    if (live) schedule();
  }

  async function push(full, force) {                   // force: rewrite every file, smart save or not
    if (!live) return;
    if (busy) { schedule(); return; }
    busy = true;
    let parts = [];
    try {
      const man = await readJson(MANIFEST);
      if (man && man.rev !== lsRev()) {                // someone else wrote the folder meanwhile
        live = false;
        conflict(man);
        return;
      }
      const hashes = lsHashes();
      parts = full ? await allParts(man ? Object.keys(man.parts) : []) : [...dirty];
      dirty.clear();                                   // changes during the dump mark again
      const rev = lsRev() + 1;
      const next = { rev, device, time: new Date().toISOString(), parts: { ...(man ? man.parts : {}) } };
      let changed = false;
      for (const part of parts) {
        const s = await snap(part);
        if (!s) {                                      // db deleted locally
          if (next.parts[part]) {
            delete next.parts[part];
            delete hashes[part];
            try { await dir.removeEntry(partFile(part)); } catch (e) { /* already gone */ }
            changed = true;
          }
          continue;
        }
        if (onlyChanged && !force && hashes[part] === s.hash && next.parts[part]) continue;   // nothing new
        await writeText(partFile(part), '{"rev":' + rev + ',"hash":"' + s.hash + '","data":' + s.text + '}');
        next.parts[part] = { rev, hash: s.hash };
        hashes[part] = s.hash;
        changed = true;
      }
      if (changed) {
        await writeText(MANIFEST, JSON.stringify(next, null, 1));   // manifest last, marks the set complete
        lsSet(P + 'rev', rev);
        lsSet(P + 'hashes', JSON.stringify(hashes));
        lastSave = new Date();
      }
      if (chipMode !== 'idle' || panelKind === 'msg') idle();   // back to normal after an error or a first save
      else if (panelKind === 'menu' && changed) menu();       // open menu shows the new time
      if (changed) spin();
    } catch (e) {
      for (const p of parts) dirty.add(p);             // retry these next time
      throw e;
    } finally {
      busy = false;
      if (live && dirty.size) schedule();
    }
  }

  async function forcePush(man) {
    lsSet(P + 'rev', man ? man.rev : 0);
    lsSet(P + 'hashes', '{}');                         // rewrite every part
    live = true;
    await push(true);
  }

  // ---- restore: folder -> local, runs on a load where the app is kept from starting

  async function requestRestore() {
    if (!dir) return noFolder();
    if (!(await folderOk())) return folderGone();     // never stop the app for a folder that isn't there
    live = false;
    sessionStorage.setItem(RESTORE_FLAG, '1');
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
    gate(() => {
      setChip('nofolder');
      closePanel();
      lastMsg = 'LayerSync';
    });
  }

  function folderGone() {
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

  async function doRestore() {
    const man = await readJson(MANIFEST);
    if (!man) throw new Error(t('folder_empty'));
    // read and check everything first, nothing local is touched if drive is still syncing
    const files = {};
    for (const [part, info] of Object.entries(man.parts)) {
      const f = await readJson(partFile(part));
      if (!f || f.rev !== info.rev) throw new Error(t('not_up_to_date', { file: partFile(part) }));
      files[part] = f.data;
    }
    touched = true;                                    // from here local data is being replaced
    for (const n of await dbNames()) {
      await new Promise((ok, ko) => {
        const r = indexedDB.deleteDatabase(n);
        r.onsuccess = ok;
        r.onerror = () => ko(r.error);
        r.onblocked = () => ko(new Error(t('close_tabs')));
      });
    }
    for (const part of Object.keys(files)) if (part !== LS_PART) await loadDb(files[part]);
    const keep = [];
    for (let i = 0; i < ls.length; i++) if (ls.key(i).startsWith(P)) keep.push([ls.key(i), ls.getItem(ls.key(i))]);
    ls.clear();
    for (const [k, v] of keep) ls.setItem(k, v);
    for (const [k, v] of Object.entries(files[LS_PART] || {})) ls.setItem(k, v);
    lsSet(P + 'rev', man.rev);
    lsSet(P + 'hashes', JSON.stringify(Object.fromEntries(Object.entries(man.parts).map(([p, i]) => [p, i.hash]))));
  }

  let touched = false;

  // nothing touched yet: give the app back its untouched data
  function failRestore(msg) {
    ui(t('back_to_app', { msg }));
    setTimeout(reload, 2500);
  }

  async function finishRestore() {
    ui(t('restoring'));
    if (!(await folderOk())) return failRestore(t('folder_missing'));
    try {
      await doRestore();
    } catch (e) {
      if (!touched) return failRestore(t('restore_failed', { err: e && e.message ? e.message : e }));
      return ui(t('restore_failed', { err: e && e.message ? e.message : e }), [[t('retry'), finishRestore]]);   // half done, folder still intact
    }
    reload();
  }

  async function restoreMode() {
    sessionStorage.removeItem(RESTORE_FLAG);           // a failed restore never loops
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
    const man = await readJson(MANIFEST);
    const rev = lsRev();
    // empty folder or already in step, just push whatever is new here
    if (!man || man.rev === rev) {
      live = true;
      return push(true);
    }
    // first link of this browser to a folder that already has data, take it
    if (rev === 0) return requestRestore();
    // folder is newer and nothing changed here, take it
    if (man.rev > rev && !(await localChanged())) {
      if (auto) return requestRestore();
      return ui(t('folder_updated', { device: man.device }), [[t('load'), requestRestore]]);
    }
    conflict(man);
  }

  function conflict(man) {
    ui(t('conflict', { device: man.device, time: man.time }),
      [[t('load_from_folder'), requestRestore], [t('overwrite_folder'), () => forcePush(man)]]);
  }

  async function choose() {
    const h = await window.showDirectoryPicker({ id: 'lsync', mode: 'readwrite' });
    await saveHandle(h);
    dir = h;
    lsSet(P + 'rev', 0);                               // new folder, forget the old sync state
    lsSet(P + 'hashes', '{}');
    missing = false;
    await sync(false);
  }

  async function start() {
    dir = await loadHandle();
    if (!dir) return noFolder();                       // first run, no error
    if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      return ui(t('reconnect_msg'), [[t('reconnect'), async () => {
        if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
        if (!(await folderOk())) return folderGone();
        await sync(true);
      }], [t('set_folder'), choose]]);
    }
    if (!(await folderOk())) return folderGone();
    missing = false;
    await sync(true);
  }

  async function recheck() {
    if (!live || busy) return;
    if (!(await folderOk())) return folderGone();      // folder moved while the tab was in background
    const man = await readJson(MANIFEST);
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
    'button{font:inherit;background:var(--btn);color:var(--bfg);border:0;border-radius:4px;padding:3px 7px;cursor:pointer;white-space:nowrap}' +
    'button:hover{background:var(--hov)}' +
    'button{position:relative}.dot{position:absolute;top:-3px;right:-3px;width:7px;height:7px;border-radius:50%;background:#2f9be0;border:1.5px solid var(--bg)}' +
    '.g{padding:3px 5px;display:inline-flex;align-items:center}.g svg{display:block}' +
    '.ic{position:relative;width:22px;height:22px;flex:none}.ic img{position:absolute;inset:0;width:100%;height:100%}' +
    '.spin{animation:r 2s cubic-bezier(.45,0,.55,1)}@keyframes r{to{transform:rotate(360deg)}}</style>';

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
    b.onclick = () => run(nofolder ? choose : () => (panelKind === 'menu' ? idle() : menu()));
    w.appendChild(b);
    place();
  }

  function setChip(mode, force) {
    if (mode === chipMode && chipHost && !force) return;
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
      b.onclick = () => run(fn);
      panelRoot.querySelector('.w').appendChild(b);
    }
    if (!panelHost.isConnected) (document.body || document.documentElement).appendChild(panelHost);
    const wasOpen = panelKind;
    panelKind = kind;
    placePanel();
    if (!wasOpen) follow();
  }

  function closePanel() {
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

  function spin() {
    const a = chipRoot && chipRoot.querySelector('.arrows');
    if (!a) return;
    a.classList.remove('spin');
    void a.offsetWidth;                                // restart the animation if still running
    a.classList.add('spin');
    a.addEventListener('animationend', () => a.classList.remove('spin'), { once: true });   // ready for the next save
  }

  function menu() {
    gate(() => {
      lastMsg = 'LayerSync' + stamp();
      showPanel(live ? '✓ ' + (lastSave || new Date()).toTimeString().slice(0, 5) : t('not_syncing'), [
        [t('save_now'), saveNow],
        [t('reload_data'), requestRestore],
        [GEAR_LABEL, openSettings],
        ['×', idle],
      ], 'menu');
    });
  }

  function openSettings() {                            // extension popup, where clicking its icon opens it
    idle();
    window.postMessage({ __lsync: 'toExt', id: 'openSettings' }, '*');
  }

  // the user wants certainty: everything, right now, whatever the settings
  async function saveNow() {
    window.dispatchEvent(new Event('layerling:save-now'));   // app flushes pending edits first
    if (!live) throw new Error(t('not_active'));
    clearTimeout(timer);                               // this save covers the pending one
    await new Promise((r) => setTimeout(r, 150));      // let the app's flush land
    while (busy) await new Promise((r) => setTimeout(r, 50));   // an automatic save is running, wait for it
    await push(true, true);
  }

  // ---- popup bridge: the extension talks to us through bridge.js with window messages

  function status() {
    return { linked: !!dir, missing, folder: dir ? dir.name : null, live, rev: lsRev(), device,
      lastSave: lastSave ? lastSave.toTimeString().slice(0, 5) : null,
      msg: lastMsg.startsWith('LayerSync') ? '' : lastMsg };   // only warnings, plain status is already shown
  }

  const commands = {
    settings: (a) => {
      if ([1000, 2000, 4000, 8000].includes(a.delay)) pushDelay = a.delay;
      onlyChanged = a.onlyChanged !== false;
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
    popupFailed: () => ui(t('popup_failed'), [['×', rest]]),   // chrome refused to open it
    load: () => requestRestore(),
    choose: () => ui(t('choose_folder'), [[t('set_folder'), choose], ['×', rest]]),   // picker needs a click in the page
  };

  window.addEventListener('message', async (e) => {
    const d = e.data;
    if (e.source !== window || !d || d.__lsync !== 'toPage' || !commands[d.cmd]) return;
    let result = null, error = null;
    try { result = await commands[d.cmd](d.args || {}); } catch (err) { error = String(err && err.message ? err.message : err); }
    window.postMessage({ __lsync: 'toExt', id: d.id, result: result === undefined ? null : result, error, status: status() }, '*');
  });
  window.postMessage({ __lsync: 'toExt', id: 'hello' }, '*');   // ask bridge.js for the saved settings

  async function run(fn) {
    try {
      await fn();
    } catch (e) {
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
        if (this === ls && !(m !== 'clear' && String(a[0]).startsWith(P))) touch(LS_PART);
        return r;
      };
    }
    const mark = (name) => { if (!EXCLUDED_DB.has(name)) touch(dbPart(name)); };
    for (const m of ['put', 'add', 'delete', 'clear']) {
      const orig = IDBObjectStore.prototype[m];
      IDBObjectStore.prototype[m] = function (...a) {
        const r = orig.apply(this, a);
        mark(this.transaction.db.name);
        return r;
      };
    }
    for (const m of ['update', 'delete']) {
      const orig = IDBCursor.prototype[m];
      IDBCursor.prototype[m] = function (...a) {
        const r = orig.apply(this, a);
        const src = this.source;
        mark((src.objectStore || src).transaction.db.name);   // source can be an index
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
      const r = origDel.call(this, name);
      mark(name);
      return r;
    };
  }

  // ---- boot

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
    if (!live) return;
    if (document.hidden) {
      if (dirty.size) { clearTimeout(timer); run(() => push(false)); }   // flush when leaving the tab
    } else run(recheck);
  });
})();
