// LayerSync background: opens the toolbar popup when the widget asks for it

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.lsync !== 'openPopup') return;
  chrome.action.openPopup(sender.tab ? { windowId: sender.tab.windowId } : {})   // same place as clicking the icon
    .then(() => reply({ ok: true }))
    .catch((e) => reply({ error: String(e && e.message ? e.message : e) }));
  return true;                                       // reply comes later
});
