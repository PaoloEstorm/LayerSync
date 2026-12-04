// LayerSync bridge, isolated world: relays between the popup and content.js in the page

const DEFAULTS = { delay: 2000, onlyChanged: true, color: '#fefaf5' };
const waiting = new Map();                           // pending popup requests by id
let seq = 0;

function toPage(cmd, args) {
  const id = 'b' + (++seq);
  window.postMessage({ __lsync: 'toPage', id, cmd, args }, '*');
  return id;
}

function sendSettings() {
  chrome.storage.local.get(DEFAULTS, (s) => toPage('settings', s));
}

window.addEventListener('message', (e) => {
  const d = e.data;
  if (e.source !== window || !d || d.__lsync !== 'toExt') return;
  if (d.id === 'openSettings') {                    // widget gear: open the toolbar popup
    chrome.runtime.sendMessage({ lsync: 'openPopup' })
      .then((r) => { if (r && r.error) toPage('popupFailed', { error: r.error }); })
      .catch((e) => toPage('popupFailed', { error: String(e && e.message ? e.message : e) }));
    return;
  }
  if (d.id === 'hello') {                           // page script ready, hand over settings and icon url
    toPage('assets', { base: chrome.runtime.getURL('icons/') });
    return sendSettings();
  }
  const reply = waiting.get(d.id);
  if (reply) {
    waiting.delete(d.id);
    reply({ result: d.result, error: d.error, status: d.status });
  }
});

chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'local') sendSettings();              // popup changed a setting
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.lsync !== true) return;
  const id = toPage(msg.cmd, msg.args);
  waiting.set(id, reply);
  setTimeout(() => { if (waiting.delete(id)) reply({ error: 'layerling is not responding' }); }, 20000);
  return true;                                       // reply comes later
});
