# Azur Lane Live2D Viewer (Wallpaper Engine)

A local interactive Live2D web wallpaper for Wallpaper Engine. This repository contains only the viewer code, offline engine sync, and asset download scripts — no copyrighted models, textures, audio files, or backgrounds are included.

## Quick Start

1. **Requirements:** Windows 10 or Windows 11 (uses preinstalled `curl.exe` as a fallback) and Python 3 (standard library only, no `pip install` needed; enable `Add python.exe to PATH` during installation).
2. **Download or extract** this repository into your Wallpaper Engine projects folder (`...\wallpaper_engine\projects\myprojects\Azur lane Live 2D Viewer`).
3. **Import JP skins:** Run `py get_skin.py --first 10 --jp` for a small batch, `py get_skin.py --select <code1> <code2> --jp` for selected skins, or `py get_all_skins.py --all --jp` for the full library. Repeat the same command after an interruption to resume.
4. **Open the local catalog:** Run `py run_local.py` to start the existing local viewer. Imported complete packages are added to its skin selector.
5. **Open in Wallpaper Engine:** Select the project under *My Projects* or open `project.json` in the editor.

> **Troubleshooting:** If voice audio is silent in Wallpaper Engine, open display settings (*Choose Display*) and make sure the active monitor is not muted.

For the separate local Windows setup for Napoli `nabulesi_3`, see [NAPOLI.md](NAPOLI.md). That setup uses the local HTTP launcher and is prepared from owner-supplied research files.

## 1. Project and Folder Structure

All frontend paths are relative to the project root so the wallpaper loads directly in Wallpaper Engine without a local web server:

- `index.html`: Base layout (background `<img>`, PIXI canvas, `#charModal` modal with alphabet bar and 4-column `.selectCharacter` grid, and settings such as `#lookAtPointerCheckbox`) plus skin card CSS.
- `js/main.js`: Manages the `Viewer` class (`window.viewerInstance`), PIXI setup, skin loading/switching, background assignment (`selectBG`), favorites, filtering, and mouse follow.
- `js/charData.js`: Locally generated mapping from `displayName` (`"Ship - Skin"`) to `folder`.
- `js/backgroundData.js`: Locally generated list of image files inside `assets/bg/`.
- `update.bat`: Windows launcher that explicitly starts the JP-only full-library import.
- `get_all_skins.py` and `get_skin.py`: Shared JP-only import pipeline with one/many selection, first-N, and full-library modes.
- `update_engine.py`: Mirrors and bundles the Live2D viewer engine scripts into `lib/nagami-engine/` for offline `file://` execution.
- `lib/nagami-engine/`: Stores synced engine chunks, `engine_manifest.json`, `engine-entry.js`, and the classic offline bundle `nagami-bundle.js`.
- `assets/bg/<folder>.<ext>`: Local background images (`png`, `webp`, `jpg`, `jpeg`).
- `assets/.last_changelog_run`: Stores the latest processed `data.nagami.moe` changelog run ID.
- `assets/<folder>/`: One directory per skin containing model, physics, textures, Animator, states, referenced motions, optional JP voices, and metadata.

## 2. Asset Fetching with Python (`get_all_skins.py` & `get_skin.py`)

### Server Separation

- **JP-only source selection:** The catalog, states, model, physics, textures, motions, icons, backgrounds, voice metadata, and voice media are requested from JP endpoints only. Missing JP files are reported. English, Chinese, and unprefixed resources are never substituted.

### Check and repair Japanese voices

Run from the project folder with network access for JP metadata and missing OGG files.

```powershell
py get_skin.py --voices-only --select ailunsamuna_2 aersasi_2 --jp
py get_skin.py --voices-only --all --jp --workers 4
```

The second command checks all installed packages with matching ready JP markers. Both commands skip incomplete models, unconfirmed folders and curated Napoli WAVs. Reruns reuse OGG files with an OggS header. They update local subtitles and voice indexes without downloading model resources. Restart `py run_local.py` and reload the skin. The launcher also indexes older packages offline on selection.

The latest `assets/voice-report.json` lists model readiness, local OGG file count (including older alias copies), linked action count and routes, unmapped motions, missing JP files and warnings. Idle variants and effect are excluded. A ready model can have zero voices. Metadata warnings mean missing-file coverage is unknown. Unmapped actions stay silent. Browser autoplay policy can block audio before the first user gesture.

### Download Mechanics & Incremental Updates

- **Resumable files:** Existing valid files are kept. New downloads go through a temporary file and are atomically installed after validation. A completed JP package has an ignored `.jp-origin.json` marker containing its region and skin identifiers. Repeating an import reuses only a confirmed JP marker, resumes a matching in-progress JP package, and stops on unknown or non-JP folders with a migration message. The run writes `assets/import-report.json` and continues to other skins after individual failures.
- **Background and card icon resolution:** Resolves `bg` values across plain names, `bg_<name>`, and `star_level_bg_<name>` (`png`, `webp`, `jpg`, `jpeg`). Card portraits (`icon.*`) prioritize `shipyardicon`, followed by `paintingface` and `squareicon`.
- **Catalog eligibility:** The generated `js/charData.js` includes packages with valid model, Animator, states, and all model-referenced files. Missing referenced files are listed in the import report and incomplete packages do not interrupt imports of subsequent skins.

Examples from the project folder:

```powershell
py get_skin.py --select aerbien_5 --jp
py get_skin.py --select aerbien_5 chicheng_5 --jp
py get_skin.py --first 10 --jp
py get_all_skins.py --all --jp
py get_skin.py --first 10 --jp --dry-run
```

## 3. Offline Engine Sync and Bundling (`update_engine.py`)

- **Entry node discovery (`discover_entry_nodes`):** Downloads `/live2d-viewer` via `curl.exe`, collects `_app/immutable/nodes/` and `_app/immutable/chunks/` references, and scans node files for `newMainOffset` or `live2d-viewer`.
- **Chunk download & path rewriting (`process_file`):** Rewrites relative `../chunks/` imports to `./` for local resolution and recursively downloads imported sub-chunks.
- **SHA-256 manifest & bundles:** Tracks file hashes in `lib/nagami-engine/engine_manifest.json`, removes obsolete chunks, writes `engine-entry.js` (`window.NagamiEngine`), and builds the classic IIFE bundle `nagami-bundle.js` (`window.NagamiCore`) for `file://` loading.

## 4. Rendering Pipeline, Selector UI, and Mouse Follow (`js/main.js`)

- **Transparent PIXI canvas:** Runs `new PIXI.Application(...)` with `backgroundAlpha: 0`, `resizeTo: window`, `antialias: true`, `stencil: true`, and `premultipliedAlpha: false`.
- **Background control (`selectBG(id)`):** Updates `#backgroundImage` with `./assets/bg/<id>` (`display: block`) or hides it when no background file exists.
- **4-column skin selector (`.selectCharacter`):** Renders `.skin-card-wrap` cards with `3:4` portrait thumbnails (`./assets/<folder>/icon.*`), `L2D` / `BG` badges, `localStorage` favorites (`favoriteSkins`), and `ALL` / `#` / `A`-`Z` filtering.
- **Mouse follow & parameter focus:** Normalizes pointer coordinates in `this.focusTarget`, smooths them with `smoothDamp(..., 0.15, dt)` while `#lookAtPointerCheckbox` is active, and re-applies `applyParaRangeFocus` after `this.nagamiController.update(...)` so idle motions do not override gaze parameters.

## Credits & License

- Based on the original web viewer project: `N1ades (GitHub: https://github.com/N1ades | Website: https://n1ades.github.io/ | Steam Workshop: https://steamcommunity.com/sharedfiles/filedetails/?id=3038726815)`.
- Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see `LICENSE` for details.
