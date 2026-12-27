// LayerSync helpers shared by bridge, popup and background

// true when version a is newer than b, e.g. 0.6.10 > 0.6.9
globalThis.lsyncNewer = (a, b) => {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0;
  }
  return false;
};

globalThis.LSYNC_MANIFEST_URL = 'https://raw.githubusercontent.com/PaoloEstorm/LayerSync/main/LayerSync/manifest.json';
globalThis.lsyncZipUrl = (v) => 'https://github.com/PaoloEstorm/LayerSync/releases/download/LayerSync_v' + v + '/LayerSync.zip';
