// LayerSync background: opens the toolbar popup for the widget, checks github for new versions

importScripts('common.js');

// ---- debug log (popup switch): extension side events, kept in chrome.storage.local.dbgBg, collected by the page

const BG_MAX = 1500;
const LOG_VERBOSE = false;                             // detailed trace of the extension side, no switch in the ui
let bgQ = Promise.resolve();
function put(e) {
  bgQ = bgQ.then(async () => {                         // one write at a time, never loses entries
    const { dbgBg, log } = await chrome.storage.local.get({ dbgBg: [], log: false });
    if (!log) return;                                  // log switched off in the popup
    dbgBg.push(e);
    await chrome.storage.local.set({ dbgBg: dbgBg.slice(-BG_MAX) });
  }).catch(() => {});
}
function blog(ev, d) {
  if (LOG_VERBOSE) put({ t: new Date().toISOString(), src: 'background', ev, d });
}
function say(text, lv) {                               // essential line, same format as the page ones
  put({ t: new Date().toISOString(), ev: 'say', lv, d: text });
}

const LANG_NAMES = { en: 'English', it: 'Italiano', fr: 'Français', es: 'Español', de: 'Deutsch', cs: 'Čeština' };
const COLOR_NAMES = { '#fefaf5': 'cream', '#3a5053': 'petrol', '#2b2b2b': 'graphite', '#22384a': 'navy', '#4b3a52': 'plum', '#f07c1c': 'orange', '#d9dedf': 'light', '#ffd900': 'yellow', '#e4094b': 'red', '#e227a0': 'pink' };
const SHOW = {
  lang: (v) => LANG_NAMES[v] || v,
  delay: (v) => (v ? v / 1000 + ' s' : v),
  color: (v) => COLOR_NAMES[v] || v,
  log: (v) => (v ? 'on' : 'off'),
};
const DEFAULTS = { lang: 'en', delay: 8000, color: '#fefaf5', log: false };   // what a setting is before its first change
const LABEL = { lang: 'language', delay: 'save interval', color: 'widget colour', log: 'debug log' };

chrome.storage.onChanged.addListener((c, area) => {   // settings changed in the popup, in plain words
  for (const [k, v] of Object.entries(c)) {
    if (SHOW[k] && k !== 'log') say('setting changed, ' + LABEL[k] + ': ' + SHOW[k](v.oldValue === undefined ? DEFAULTS[k] : v.oldValue) + ' → ' + SHOW[k](v.newValue));
    else if (k === 'log') say('debug log ' + SHOW.log(v.newValue));
    if (k === 'latest' && v.newValue && v.newValue !== v.oldValue && lsyncNewer(v.newValue, chrome.runtime.getManifest().version)) {
      say('update available: ' + v.newValue);
    }
  }
  const ch = {};
  for (const [k, v] of Object.entries(c)) if (k !== 'dbgBg' && k !== 'checkedAt') ch[k] = [v.oldValue, v.newValue];
  if (Object.keys(ch).length) blog('storage', { area, changes: ch });
});
self.addEventListener('error', (e) => say('extension error: ' + e.message, 'error'));
self.addEventListener('unhandledrejection', (e) => say('extension error: ' + String(e.reason && e.reason.message ? e.reason.message : e.reason), 'error'));
blog('wake', { version: chrome.runtime.getManifest().version_name });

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
      blog('check', { status: r.status, version: v });
      if (/^\d+(\.\d+)*$/.test(v || '')) await chrome.storage.local.set({ latest: v });
    } else blog('check', { status: r.status });
  } catch (e) { blog('check', { error: String(e && e.message ? e.message : e) }); }
  await chrome.storage.local.set({ checkedAt: Date.now() });
  await badge();
}

chrome.runtime.onInstalled.addListener((info) => {   // also runs after every update or reload
  blog('installed', { reason: info.reason, previousVersion: info.previousVersion });
  chrome.alarms.create('lsync-update', { periodInMinutes: CHECK_EVERY_MIN });
  check();
});
chrome.runtime.onStartup.addListener(() => { blog('startup', {}); check(); });
chrome.alarms.onAlarm.addListener((a) => { blog('alarm', { name: a.name }); if (a.name === 'lsync-update') check(); });

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg) return;
  if (msg.lsync === 'openPopup') {
    chrome.action.openPopup(sender.tab ? { windowId: sender.tab.windowId } : {})   // same place as clicking the icon
      .then(() => { blog('openPopup', { ok: true }); reply({ ok: true }); })
      .catch((e) => { blog('openPopup', { error: String(e && e.message ? e.message : e) }); reply({ error: String(e && e.message ? e.message : e) }); });
    return true;                                     // reply comes later
  }
  if (msg.lsync === 'dbg') { blog(msg.ev, msg.d); return; }   // popup events
  if (msg.lsync === 'checkUpdate') {                 // popup opened
    blog('popup:open', {});
    chrome.storage.local.get({ checkedAt: 0 })
      .then((s) => (Date.now() - s.checkedAt > RECHECK_AFTER_MS ? check() : badge()))
      .then(() => reply({ ok: true }));
    return true;
  }
});
