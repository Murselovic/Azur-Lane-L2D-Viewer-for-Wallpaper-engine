# Azur Lane All-in-One Viewer (Wallpaper Engine)

A local interactive **Live2D, Dynamic (Spine 3.8–4.3), Static, and Dual-Form** web wallpaper for Wallpaper Engine. This repository contains only the viewer code, offline engine sync, and asset download scripts — no copyrighted models, textures, audio files, or backgrounds are included.

## Quick Start

1. **Requirements:** Windows 10 or Windows 11 (uses preinstalled `curl.exe` as a fallback) and Python 3 (standard library only, no `pip install` needed; enable `Add python.exe to PATH` during installation).
2. **Download or extract** this repository into your Wallpaper Engine projects folder (`...\wallpaper_engine\projects\myprojects\Azur lane Live 2D Viewer`).
3. **Sync skins & backgrounds:** Double-click `update.bat` or run `py get_all_skins.py` / `python get_all_skins.py`. Choose any combination of skin types (`1 = Live2D`, `2 = Dynamic`, `3 = Dual-Form`, `4 = Static`, or `all`), or pass CLI flags (`--l2d`, `--dynamic`, `--dualform`, `--static`, `--all`).
4. **Download a single skin:** Run `py get_skin.py` (or `python get_skin.py`) inside the project folder to search across all skin types (`[L2D]`, `[DYNAMIC]`, `[STATIC]`, `[DUAL]`) for any ship.
5. **Open in Wallpaper Engine:** Select the project under *My Projects* or open `project.json` in the editor.

> **Troubleshooting:** If voice audio is silent in Wallpaper Engine, open display settings (*Choose Display*) and make sure the active monitor is not muted.

## Updating the Viewer (Existing Users)

- Double-click `update_viewer.bat` (or run `git pull`) to update all viewer scripts and offline engine bundles from GitHub without touching your downloaded `assets/` folder.
- Afterward, run `update.bat` (or `py get_all_skins.py`) if you want to download newly added Dynamic, Static, or Dual-Form skins.

## 1. Project and Folder Structure

- `index.html`: Base layout, `#charModal` selector with `#skinTypeFilterRow` type bar, alphabet bar, 4-column `.selectCharacter` grid, and playback/scale controls.
- `js/main.js`: Manages the `Viewer` class, PIXI setup, Live2D loading, JP voice/subtitle playback with Oath/alias mapping, favorites sorting, and mouse follow.
- `js/spine-offline-player.js`: Offline Spine 3.8–4.3 renderer (`window.SpineOfflinePlayer`) for Dynamic skins with full-screen cover/contain scaling and live Size/X/Y slider binding.
- `js/all-in-one-bridge.js`: Integrates Live2D, Dynamic Spine, Static, and Dual-Form (`Live2D <-> Dynamic` / `Dynamic <-> Static`) modes, type filters (`ALL TYPES`, `LIVE2D`, `DYNAMIC`, `STATIC`, `DUAL-FORM`, `★ FAVORITES`), and `localStorage` favorites protection on reset.
- `js/charData.js`, `js/extraSkinsData.js`, `js/backgroundData.js`: Locally generated skin, extra-mode metadata, and background indexes.
- `update.bat`, `get_all_skins.py`, `get_skin.py`: Windows launcher and unified Python downloaders (100% JP server assets/voicelines + EN subtitles).
- `update_engine.py` & `lib/nagami-engine/`: Mirrors and bundles the Live2D (`nagami-bundle.js`) and Spine 3.7–4.3 (`nagami-spine-bundle.js`) runtimes for offline `file://` execution.
- `assets/<folder>/` & `assets/bg/`: Local skin folders (`<folder>.model3.json`, `spine_bundle.js`, `painting.png`, `states.json`, `subtitles.json`, `sounds/*.ogg`, `icon.*`, `meta.json`) and background images.

## 2. Features & Architecture

- **JP Server Assets & EN Subtitles:** Fetches all models, Spine paintings, static artworks, backgrounds, icons, and `/JP/voicelines/<cue>.ogg` files from `azlassets.nagami.moe/JP/` while loading English dialogue texts from `data.nagami.moe`.
- **Offline Spine Bundling:** Packages each Dynamic skin's `.atlas`, `.skel` (Base64), and `.png` textures into `spine_bundle.js` so Spine animations run cleanly under `file://` without CORS issues.
- **Unified Selector & Protected Favorites:** Combines type filters, alphabet filtering, and search; keeps `favoriteSkins` sorted at the top and preserves them across *Reset All Settings*.
- **Full-Viewport Scaling:** Automatically adapts 16:9 scene artworks (`cover`) and portrait artworks (`contain`) to the viewport with live Size, X, and Y adjustments.

## Credits & License

- Based on the original web viewer project: `N1ades (GitHub: https://github.com | Website: https://github.io | Steam Workshop: https://steamcommunity.com)`.
- Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see `LICENSE` for details.