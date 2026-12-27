# LayerSync

<img width="384" height="384" alt="layerSync_Icon" src="https://github.com/user-attachments/assets/1ad6c738-9f5d-45ee-a44e-1683450cfcf3" />

Chromium extension to mirror [layerling](https://github.com/henmedia/layerling) projects and settings into a folder you choose, so you can pick up on another computer!

## Features

- **Saves everything to a folder:** your designs, thumbnails and layerling settings are mirrored into a folder you pick, for example one synced by your cloud service.
- **Saves automatically:** the first change starts a countdown (8 s by default), and any change made meanwhile joins the same save. LayerSync also saves right away when you go back to the home page, rename a design, switch or close the tab, or press **Save now**.
- **Writes only what changed:** unchanged files are left alone, and nothing is written if nothing changed, so your cloud isn't kept busy.
- **Loads automatically:** open [layerling](https://layerling.com/) on another computer and LayerSync loads the newer data from the folder, even if layerling is already open, as long as no design was changed on that computer.
- **Safe:** nothing is replaced until every file in the folder has been checked. If your cloud hasn't delivered every file yet, or both computers changed a design, LayerSync stops and asks instead of guessing.
- **Self-repairing:** missing or damaged files in the folder are rewritten when layerling opens, and saves that were cut short are recovered.
- **Built into layerling's toolbar:** a compact widget sits next to layerling's own controls, shows a countdown ring before each save and animates while writing.
- **Update notice:** when a new version is out, a blue dot appears on the toolbar icon and on the widget, with a download link in the extension's menu.
- **Customisable:** save interval, widget colour and language (English, Italiano, Français, Español, Deutsch, Čeština) are set from the extension's menu.

![widget-save-animation](Graphics/widget-save-animation.gif)

## Requirements and limitations

- **Browser:** Chrome or Edge **127 or newer**, or another Chromium browser (Vivaldi, Opera…). Brave works only with its File System Access flag enabled. Firefox and Safari are not supported, because they lack the folder-access API LayerSync relies on.
- **Operating systems:** Windows, macOS and Linux. Any service that keeps a local folder in sync works (Google Drive, iCloud Drive, Dropbox, OneDrive, Syncthing, Nextcloud, rclone…).
- **Sites:** layerling.com and local copies of layerling served from `localhost` or `127.0.0.1`. Each address has its own separate data, so use a different folder for each.

## Installation

1. **Download and unzip** `LayerSync.zip` from the [latest release](https://github.com/PaoloEstorm/LayerSync/releases/latest) into a folder you will keep, for example `Documents/LayerSync`. Chrome loads the extension from that folder every time it starts, so don't delete or move it afterwards.
2. **Open the extensions page:** type `chrome://extensions` in the address bar (in Edge: `edge://extensions`).
3. **Turn on Developer mode** with the switch in the top-right corner of the page (in Edge it's in the left sidebar).
4. **Click "Load unpacked"** and select the `LayerSync` folder, the one that directly contains `manifest.json`. On macOS unzipping can create a folder inside another one: pick the inner one.
5. **Pin the icon (recommended):** Chrome hides new extensions inside the puzzle-piece menu in the toolbar. Open it and pin **LayerSync**, so its menu is one click away.
6. **Open or reload layerling.** The LayerSync widget appears in layerling's toolbar.

## First run

1. In [layerling](https://layerling.com/), click **set folder** in the widget.
2. Choose the folder to sync with, for example a `LayerSync` folder inside your cloud drive.
3. When Chrome asks for access, allow it. If Chrome offers **"Allow on every visit"**, choose it: LayerSync can then reconnect by itself after the browser restarts.

## Updating

1. Download the new `LayerSync.zip` from the link in the extension's menu, or from the [releases page](https://github.com/PaoloEstorm/LayerSync/releases).
2. Replace the content of your LayerSync folder with the new one.
3. In `chrome://extensions`, press the reload button on the LayerSync card, then reload layerling.

> [!IMPORTANT]
> **Use the same version on every computer.** 0.8.0 changed the folder layout: data from older versions is migrated automatically, but update all your computers before syncing again.

## Tips

- **One computer at a time.** Before switching computer, wait for the widget to show the new save time and let your cloud finish uploading.
- **Close layerling on the computer you leave.** A tab left open keeps saving and makes conflicts more likely.
- **Keep every computer on the same version.** Unzip LayerSync into a folder synced by your cloud and load it from there on each computer. Update it once and the others get the new files too; they switch to it the next time Chrome starts.
- **Don't edit the folder by hand.** LayerSync checks every file before loading, and a file changed by hand is seen as damaged.

## Folder contents

| Item | What it is |
| --- | --- |
| `layersync.json` | The index: version, last save and list of files. Always written last, so the set is complete when it changes. |
| `data/` | Your layerling data. Large records get their own files. |
| `old_data/` | Files from versions before 0.8.0, kept after the migration. You can delete it once everything works. |
| `LayerSync-log.txt` | Only when **Debug log** is on. |

## Troubleshooting

- **The icon doesn't show up:** open the puzzle-piece menu in Chrome's toolbar and pin LayerSync. If LayerSync isn't listed in `chrome://extensions` at all, check the folder you selected (step 4) and your Chrome version (`chrome://version`).
- **"Sync not completed":** your cloud hasn't delivered every file from the other computer yet. Nothing has been changed; wait a moment and press **Retry**.
- **Conflict:** a design was changed on both computers. Choose which version to keep; the other one is overwritten.
- **Folder not found:** the folder was moved, renamed or deleted. Click **set folder** in the widget and choose it again.

## Reporting a bug

1. In the extension's menu, turn on **Debug log**.
2. Reproduce the problem.
3. [Open an issue](https://github.com/PaoloEstorm/LayerSync/issues) and attach `LayerSync-log.txt` from your sync folder, with your browser, operating system and cloud service.

> [!NOTE]
> **LayerSync is an independent project.** It is not made, endorsed or supported by layerling or its developer.
> It only saves and loads layerling's data; it does not change how layerling itself works.
>
> **Issue here only if LayerSync is involved:** saving, loading, the sync folder, the widget or the extension's menu.
>
> For anything about layerling itself please use [layerling's own issue tracker](https://github.com/henmedia/layerling/issues).
>
> Not sure which one is at fault? Turn LayerSync off in `chrome://extensions` and try again:
> if the problem is still there, it belongs to layerling.
