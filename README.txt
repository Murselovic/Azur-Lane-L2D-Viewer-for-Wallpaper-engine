Azur Lane All-in-One Viewer (Wallpaper Engine)
=============================================

Requirements
------------
- Windows 10 or Windows 11 (curl.exe is preinstalled)
- Python 3 (standard library only, no pip packages required)
  If Python is missing: https://python.org (enable "Add python.exe to PATH")

Download / Update Skins & Backgrounds
-------------------------------------
1. Double-click update.bat (or run: py get_all_skins.py)
2. Choose any combination of skin types: [1] Live2D, [2] Dynamic, [3] Dual-Form, [4] Static, or [all]
   (or pass flags directly, e.g.: py get_all_skins.py --l2d --dynamic --dualform)
3. All models, textures, states.json, JP voicelines, EN subtitles, and backgrounds are synced automatically.

Search & Download a Single Skin
-------------------------------
Run: py get_skin.py (searches Live2D, Dynamic, Static, and Dual-Form for any ship)

Notes Before Publishing
-----------------------
- Do not include old .bak* backup files or an old assets\.last_changelog_run if shipping with empty assets\.
- If voice lines are silent in Wallpaper Engine, check Display Settings ("Choose Display") to ensure the monitor is not muted.