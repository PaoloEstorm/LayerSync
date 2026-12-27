// LayerSync popup: settings live in chrome.storage, folder actions go to the layerling tab

const URLS = ['https://layerling.com/*', 'https://www.layerling.com/*', 'http://localhost/*', 'http://127.0.0.1/*'];
const DEFAULTS = { delay: 8000, color: '#fefaf5', lang: 'en', log: false };
const OWN = chrome.runtime.getManifest().version;
const I18N = globalThis.__lsyncI18n;
const $ = (id) => document.getElementById(id);

let lang = 'en';
let lastStatus = null;                               // last answer from the page, redrawn on language change
const tr = (k, v) => I18N.t(lang, k, v);

$('ver').textContent = 'v' + OWN;                    // always matches manifest.json

async function findTab() {
  const tabs = await chrome.tabs.query({ url: URLS });
  if (!tabs.length) return null;
  tabs.sort((a, b) => (b.active - a.active) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)));   // active first, then most recent
  return tabs[0];
}

const dlog = (ev, d) => chrome.runtime.sendMessage({ lsync: 'dbg', ev: 'popup:' + ev, d }).catch(() => {});   // kept only with the log on
document.addEventListener('click', (e) => {          // every button pressed in the popup
  const b = e.target.closest('button');
  if (b) dlog('click', { id: b.id || null, text: b.textContent.trim().slice(0, 40), v: b.dataset.v || b.dataset.c || null });
}, true);

async function ask(cmd, args) {
  const tab = await findTab();
  if (!tab) return { error: 'notab' };
  try {
    return { tab, ...(await chrome.tabs.sendMessage(tab.id, { lsync: true, cmd, args })) };
  } catch (e) {
    return { error: 'notab' };                       // tab opened before the extension, needs a reload
  }
}

const errText = (e) => (e === 'notab' ? tr('open_layerling') : tr('error', { err: e }));

function show(r) {
  lastStatus = r;
  const off = r.error === 'notab';
  for (const id of ['save', 'load', 'choose']) $(id).disabled = off;
  if (off) {
    $('folder').textContent = '–';
    $('last').textContent = '–';
    $('choose').textContent = tr('change_folder');
    $('msg').textContent = tr('open_layerling');
    return;
  }
  const s = r.status || {};
  const usable = s.linked && !s.missing;
  $('folder').textContent = !s.linked ? tr('not_set') : s.missing ? tr('not_found') : s.folder;
  $('choose').textContent = usable ? tr('change_folder') : tr('p_set_folder');
  $('last').textContent = s.lastSave ? (s.live ? '✓ ' : '') + s.lastSave : '–';
  $('msg').textContent = s.msg || '';
  $('save').disabled = !s.live;
  $('load').disabled = !usable;
}

function note(t) {
  $('note').textContent = t || '';
}

async function refresh() {
  show(await ask('status'));
}

// ---- language

function translate() {
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = tr(el.dataset.i18n);
  if (lastStatus) show(lastStatus);
}

for (const [code, name] of I18N.LANGS) $('lang').add(new Option(name, code));

$('lang').addEventListener('change', (e) => {
  lang = e.target.value;
  chrome.storage.local.set({ lang });                // bridge.js forwards it to the widget
  translate();
});

// ---- new version on github

async function showUpdate() {
  const { latest } = await chrome.storage.local.get({ latest: null });
  const on = !!latest && lsyncNewer(latest, OWN);
  $('upd').hidden = !on;
  if (!on) return;
  $('updVer').textContent = 'v' + latest;
  $('updLink').href = lsyncZipUrl(latest);
}

chrome.runtime.sendMessage({ lsync: 'checkUpdate' }).then(showUpdate).catch(showUpdate);   // background rechecks at most hourly
showUpdate();

// ---- settings

function paint(s) {
  if (![4000, 8000, 12000, 16000].includes(s.delay)) {   // interval from an older version: 8 s
    s.delay = 8000;
    chrome.storage.local.set({ delay: 8000 });
  }
  for (const b of $('delay').children) b.classList.toggle('on', Number(b.dataset.v) === s.delay);
  $('color').value = s.color;
  for (const b of $('swatches').children) b.classList.toggle('on', b.dataset.c === s.color);
  $('lang').value = s.lang;
  $('log').checked = s.log;
  $('logClear').disabled = !s.log;                   // only with the log on
  if (s.lang !== lang) {
    lang = s.lang;
    translate();
  }
}

chrome.storage.local.get(DEFAULTS, paint);

$('delay').addEventListener('click', (e) => {
  const v = Number(e.target.dataset.v);
  if (!v) return;
  chrome.storage.local.set({ delay: v });            // bridge.js forwards it to the page
  chrome.storage.local.get(DEFAULTS, paint);
});


// ---- debug log: shared text file in the sync folder

$('log').addEventListener('change', (e) => {
  chrome.storage.local.set({ log: e.target.checked });   // bridge.js forwards it to the page
  chrome.storage.local.get(DEFAULTS, paint);
});

$('logClear').addEventListener('click', async () => {
  const r = await ask('clearLog');                   // the page empties the file in the folder
  if (r.error) return note(errText(r.error));
  chrome.storage.local.set({ dbgBg: [] });           // extension side entries too
  note(tr('log_cleared'));
});

// ---- widget colour, applied live while picking

function setColor(c) {
  chrome.storage.local.set({ color: c });
  chrome.storage.local.get(DEFAULTS, paint);
}

$('color').addEventListener('input', (e) => setColor(e.target.value));
$('swatches').addEventListener('click', (e) => { if (e.target.dataset.c) setColor(e.target.dataset.c); });

// ---- folder actions

$('save').addEventListener('click', async () => {
  note(tr('saving'));
  const r = await ask('save');
  note(r.error ? errText(r.error) : tr('saved'));
  show(r);
});

$('load').addEventListener('click', async () => {
  const tab = await findTab();
  if (!tab) return;
  chrome.tabs.sendMessage(tab.id, { lsync: true, cmd: 'load' }).catch(() => {});   // page reloads, no reply
  note(tr('reloading'));
});

$('choose').addEventListener('click', async () => {
  const r = await ask('choose');
  if (r.error) return note(errText(r.error));
  await chrome.tabs.update(r.tab.id, { active: true });
  await chrome.windows.update(r.tab.windowId, { focused: true });
  note(tr('click_label', { label: tr('set_folder') }));   // picker needs a click in the page
});

translate();
refresh();
setInterval(refresh, 1500);                          // keep status fresh while the popup is open
