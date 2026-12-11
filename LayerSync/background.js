// LayerSync background: opens the toolbar popup for the widget, checks github for new versions

importScripts('common.js');

const CHECK_EVERY_MIN = 6 * 60;                      // periodic check
const RECHECK_AFTER_MS = 60 * 60 * 1000;             // popup opening rechecks at most once an hour

async function badge() {
  const { latest } = await chrome.storage.local.get({ latest: null });
  const on = !!latest && lsyncNewer(latest, chrome.runtime.getManifest().version);
  await chrome.action.setBadgeBackgroundColor({ color: '#2f9be0' });
  await chrome.action.setBadgeText({ text: on ? ' ' : '' });   // a blank badge draws as a small dot
}

async function check() {
  try {
    const r = await fetch(LSYNC_MANIFEST_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (r.ok) {
      const v = (await r.json()).version;
      if (/^\d+(\.\d+)*$/.test(v || '')) await chrome.storage.local.set({ latest: v });
    }
  } catch (e) { /* offline, next time */ }
  await chrome.storage.local.set({ checkedAt: Date.now() });
  await badge();
}

chrome.runtime.onInstalled.addListener(() => {       // also runs after every update or reload
  chrome.alarms.create('lsync-update', { periodInMinutes: CHECK_EVERY_MIN });
  check();
});
chrome.runtime.onStartup.addListener(check);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'lsync-update') check(); });

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg) return;
  if (msg.lsync === 'openPopup') {
    chrome.action.openPopup(sender.tab ? { windowId: sender.tab.windowId } : {})   // same place as clicking the icon
      .then(() => reply({ ok: true }))
      .catch((e) => reply({ error: String(e && e.message ? e.message : e) }));
    return true;                                     // reply comes later
  }
  if (msg.lsync === 'checkUpdate') {                 // popup opened
    chrome.storage.local.get({ checkedAt: 0 })
      .then((s) => (Date.now() - s.checkedAt > RECHECK_AFTER_MS ? check() : badge()))
      .then(() => reply({ ok: true }));
    return true;
  }
});
