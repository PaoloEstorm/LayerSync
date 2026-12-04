// LayerSync popup: settings live in chrome.storage, folder actions go to the layerling tab

const URLS = ['https://layerling.com/*', 'https://www.layerling.com/*', 'http://localhost/*', 'http://127.0.0.1/*'];
const DEFAULTS = { delay: 2000, onlyChanged: true, color: '#fefaf5' };
const $ = (id) => document.getElementById(id);

$('ver').textContent = 'v' + chrome.runtime.getManifest().version;   // always matches manifest.json

async function findTab() {
  const tabs = await chrome.tabs.query({ url: URLS });
  if (!tabs.length) return null;
  tabs.sort((a, b) => (b.active - a.active) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)));   // active first, then most recent
  return tabs[0];
}

async function ask(cmd, args) {
  const tab = await findTab();
  if (!tab) return { error: 'notab' };
  try {
    return { tab, ...(await chrome.tabs.sendMessage(tab.id, { lsync: true, cmd, args })) };
  } catch (e) {
    return { error: 'notab' };                       // tab opened before the extension, needs a reload
  }
}

function show(r) {
  const off = r.error === 'notab';
  for (const id of ['save', 'load', 'choose']) $(id).disabled = off;
  if (off) {
    $('folder').textContent = '–';
    $('last').textContent = '–';
    $('msg').textContent = 'open (or reload) layerling to use the folder actions';
    return;
  }
  const s = r.status || {};
  const usable = s.linked && !s.missing;
  $('folder').textContent = !s.linked ? 'not set' : s.missing ? 'not found' : s.folder;
  $('choose').textContent = usable ? 'Change folder' : 'Set folder';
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

// ---- settings

function paint(s) {
  for (const b of $('delay').children) b.classList.toggle('on', Number(b.dataset.v) === s.delay);
  $('onlyChanged').checked = s.onlyChanged;
  $('color').value = s.color;
  for (const b of $('swatches').children) b.classList.toggle('on', b.dataset.c === s.color);
}

chrome.storage.local.get(DEFAULTS, paint);

$('delay').addEventListener('click', (e) => {
  const v = Number(e.target.dataset.v);
  if (!v) return;
  chrome.storage.local.set({ delay: v });            // bridge.js forwards it to the page
  chrome.storage.local.get(DEFAULTS, paint);
});

$('onlyChanged').addEventListener('change', (e) => chrome.storage.local.set({ onlyChanged: e.target.checked }));

// ---- widget colour, applied live while picking

function setColor(c) {
  chrome.storage.local.set({ color: c });
  chrome.storage.local.get(DEFAULTS, paint);
}

$('color').addEventListener('input', (e) => setColor(e.target.value));
$('swatches').addEventListener('click', (e) => { if (e.target.dataset.c) setColor(e.target.dataset.c); });
$('resetColor').addEventListener('click', () => setColor(DEFAULTS.color));

// ---- folder actions

$('save').addEventListener('click', async () => {
  note('saving…');
  const r = await ask('save');
  note(r.error ? 'error: ' + r.error : 'saved');
  show(r);
});

$('load').addEventListener('click', async () => {
  const tab = await findTab();
  if (!tab) return;
  chrome.tabs.sendMessage(tab.id, { lsync: true, cmd: 'load' }).catch(() => {});   // page reloads, no reply
  note('reloading data from the folder…');
});

$('choose').addEventListener('click', async () => {
  const r = await ask('choose');
  if (r.error) return note('error: ' + r.error);
  await chrome.tabs.update(r.tab.id, { active: true });
  await chrome.windows.update(r.tab.windowId, { focused: true });
  note('click "set folder" at the top of the layerling page');   // picker needs a click in the page
});

refresh();
setInterval(refresh, 1500);                          // keep status fresh while the popup is open
