# ALR-052 JP metadata recovery

The source used by ALR-051 was the older local `JP/sharecfgdata/ship_data_statistics.json` snapshot. It had 3,944 rows but no entries for ten installed groups. Current Nagami data is schema version 4 at `https://data.nagami.moe/ships/JP/ships.json`, selected by `datasets.ships` in `https://data.nagami.moe/current.json`. It has 913 ship records and carries explicit `groupId`, `name`, `rarity`, `hullType`, `nationality` and `handbookType` fields.

Preparation is reproducible with one command. It fetches the current JP data only when explicitly run, caches the source locally under ignored assets, and joins metadata strictly by `groupId` to installed `dock-catalog.json` ship IDs:

    py get_dock_assets.py --fetch-current

For an already downloaded current file, use `py get_dock_assets.py --metadata assets/dock-source/ships-JP.json`. Dock runtime reads only local generated metadata and PNG paths.

The run matched all 165 installed ship groups, including all ten that were unmatched in ALR-051. Names, rarity metadata, frame, background, class and faction routes were generated from the explicit JP fields and the verified Nagami route tables. Existing shared PNG cache was reused. No downloaded JP catalogue or game images are tracked.

## Follow-up verification

The full local preparation was run with `py get_dock_assets.py --fetch-current` against the installed catalog. The manifest contains 165 ships and 660 expected decoration layers. It reports 659 layers as `cached`, each backed by an existing local PNG, and one unavailable layer. There are 34 unique local PNG files shared across the ships, confirming that common resources were reused instead of copied per ship.

The one skipped layer is Marie Rose (`1060001`) faction icon. The current JP row has no nationality mapped to a confirmed Nagami faction route, so the importer omitted only that icon. It did not block the background, frame, or class decoration.

Verified restored cards in the generated manifests and in an Edge-rendered Dock page:

| shipId | Japanese name | Local layers present |
| --- | --- | --- |
| 30409 | 安土 | background, frame, class, faction |
| 960017 | メルクーリィ | background, frame, class, faction |
| 80504 | ノルマンディー | background, frame, class, faction |
| 40815 | U-2501 | background, frame, class, faction |

The local Edge page returned HTTP 200 for the catalog, all three generated metadata files, and each distinct PNG used by these four cards. A 1366×768 Edge screenshot showed the generated Dock grid. The rendered DOM for each of the four cards referenced its expected four local decoration layers.

Regression checks completed after the full preparation:

- `py -m unittest discover -s tests -p "test_*.py"` — 36 passed.
- `node --test tests/*.test.cjs` — 17 passed.
- `py -m py_compile get_dock_assets.py tests/test_dock_assets.py` — passed.
- `git diff --check` — passed.

Recovered IDs and Japanese names

| shipId | JP name | rarity | hullType | nationality |
| --- | --- | --- | ---: | ---: |
| 30409 | 安土 | 6 | 4 | 3 |
| 10720 | ベニントン | 5 | 7 | 1 |
| 81801 | シェルブール | 5 | 18 | 8 |
| 40507 | ゲッツ・フォン・ベルリヒンゲン | 6 | 5 | 4 |
| 80110 | ル・ファンタスク | 6 | 1 | 8 |
| 960017 | メルクーリィ | 5 | 23 | 96 |
| 70213 | モロトフ | 5 | 2 | 7 |
| 80504 | ノルマンディー | 6 | 5 | 8 |
| 960019 | セリミエ | 5 | 24 | 96 |
| 40815 | U-2501 | 6 | 8 | 4 |
