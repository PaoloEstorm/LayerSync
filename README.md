# LayerSync

<img width="384" height="384" alt="layerSync_Icon" src="https://github.com/user-attachments/assets/1ad6c738-9f5d-45ee-a44e-1683450cfcf3" />

Chromium extension to mirror [layerling](https://github.com/henmedia/layerling) projects and settings into a folder you choose, so you can pick up on another computer!

## Features

- **Saves everything to a folder:** all your designs, thumbnails and layerling settings are mirrored into a folder you pick.
- **Saves automatically:** a couple of seconds after you stop editing, LayerSync writes the changes to the folder. It also saves when you switch tab or minimise the window.
- **Smart save:** only the parts that really changed are rewritten, and nothing is written at all if nothing changed, so your cloud drive isn't kept busy.
- **Loads automatically:** open [layerling](https://layerling.com/) on another computer and LayerSync loads the newer data from the folder before [layerling](https://layerling.com/) starts.
- **Safe:** nothing is replaced until every file in the folder has been checked. If your cloud drive is still syncing, or both computers changed something, LayerSync stops and asks instead of guessing.
- **Built into layerling's toolbar:** a compact widget sits next to layerling's own controls, shows when the last save happened, and animates on every save.
- **Customisable:** save delay, Smart save and widget colour are all set from the extension's menu.

![widget-save-animation](Graphics/widget-save-animation.gif)

## Requirements and limitations

- **Browser:** Chrome or Edge **127 or newer**, or another Chromium browser (Vivaldi, Opera…). Brave works only with its File System Access flag enabled. Firefox and Safari are not supported, because they lack the folder-access API LayerSync relies on.
- **Operating systems:** Windows, macOS and Linux. Google offers no official Drive client for Linux; use rclone, Insync, Syncthing, Nextcloud or similar to keep a local folder in sync.
- **Sites:** layerling.com and local copies of layerling served from `localhost` or `127.0.0.1`. Each address has its own separate data, so use a different folder for each.
- **Whole-database saves:** when one design changes, the database that holds all designs is rewritten as a single file. With a normal number of designs this is not noticeable.

## Installation

1. **Download and unzip** `LayerSync.zip` into a folder you will keep, for example `Documents/LayerSync`. Chrome loads the extension from that folder every time it starts, so don't delete or move it afterwards.
2. **Open the extensions page:** type `chrome://extensions` in the address bar (in Edge: `edge://extensions`).
3. **Turn on Developer mode** with the switch in the top-right corner of the page (in Edge it's in the left sidebar).
4. **Click "Load unpacked"** and select the `LayerSync` folder, the one that contains `manifest.json`.
5. **Pin the icon (optional but handy):** click the puzzle-piece button in Chrome's toolbar and pin **LayerSync**, so its menu is one click away.
6. **Open or reload layerling.** The LayerSync widget appears in layerling's toolbar.

## First run

1. In [layerling](https://layerling.com/), click **set folder** in the widget.
2. Choose the folder to sync with, for example a `LayerSync` folder inside your Google Drive.
3. When Chrome asks for access, allow it. If Chrome offers **"Allow on every visit"**, choose it: LayerSync can then reconnect by itself after the browser restarts.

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
