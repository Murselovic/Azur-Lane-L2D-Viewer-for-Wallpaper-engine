# ALR-050 Dock prototype

The Dock prototype applies confirmed Nagami JP card decoration to Napoli (69902) and Golden Hind (960003) only. Each card keeps its existing local skin portrait and adds optional local layers for the card background, frame, rarity icon, hull icon and faction icon. Missing layers are removed without hiding the card or affecting Live2D.

The preparation command downloads the small confirmed set once into the ignored assets/dock-ui directory:

    py get_dock_assets.py

Use py get_dock_assets.py --dry-run to inspect routes without downloading. The generated assets/dock-ui/manifest.json records the source URL and local status. The viewer reads only these local paths when opening Dock, so an offline restart does not request the Nagami origin for decoration layers.

The prototype is deliberately limited to the two confirmed ship IDs. Other ships retain their existing card layout. Portrait choice, selected skin, navigation, animations and voice handling use their existing paths. Card labels use `assets/dock-names-ja.json` when present and fall back to the local English metadata.

To prepare Japanese names without keeping the full JP `ships.json`, run `py get_dock_names.py --ships-json <local JP ships.json>`. The script filters strictly by `groupId` for ship IDs in the local catalog and writes only the small ignored name map.

The available local JP metadata was `JP/sharecfgdata/ship_data_statistics.json`, whose records expose `id` and `name` rather than `groupId`. A temporary local normalization selected the installed ship IDs and emitted 155 `{groupId, name}` rows from 165 catalog ships. Running `py get_dock_names.py --ships-json C:\Projects\jp-ships-normalized.json` produced 155 names. Confirmed samples are Napoli `ナポリ`, Golden Hind `ゴールデン・ハインド`, and Allen M. Sumner `アレン・M・サムナー`. The normalized file and the source metadata remain outside Git. Ten catalog IDs have no matching JP name and keep their English fallback.

Napoli had two local folders claiming `skinId=699022`. The imported `napoli_lost_white_bird` package had `icon.png`, a JP marker and the complete model, while the old curated `nabulesi_3` package had no portrait. The old folder was quarantined before replacement at `C:\Projects\NagamiNapoliMVP-AL050-nabulesi_3-backup-20261220-234431`. Restore it by copying that directory back to `assets/nabulesi_3` if rollback is needed. The imported package now occupies `assets/nabulesi_3`, with the existing local voice manifest and WAV banks preserved.
