# ALR-056 full JP Dock catalogue

## Metadata and scope

Current Nagami JP metadata was fetched separately from `https://data.nagami.moe/current.json` and its versioned JP ships dataset. The schema 4 dataset contained 913 records and 913 unique `groupId` values. The existing local Live2D Dock has 165 installed ship groups, leaving 748 JP groups without an installed model.

The new `prepare_full_dock.py` preparation tool writes a separate `assets/dock-catalog-full.json`, full JP name and rarity files, a decoration manifest, and shipyardicon portraits under ignored `assets/dock-full/portraits/`. Portrait routes are recorded with the exact `painting` name and SHA-256 hash. A cached portrait is reused only when the current groupId and painting name match and the PNG fully passes CRC and bounded decompression validation. The downloader tries only the exact Nagami `painting` field. It does not rewrite `assets/dock-catalog.json`, existing ship packages, voice data, portrait preferences, or selected skin preferences. Preparation is separate from app startup.

The full catalogue contains the 165 installed groups with `modelAvailable=true` and the remaining static entries with `modelAvailable=false`. The viewer keeps the existing 165 Live2D cards and their existing controls. Additional entries render as static cards with local JP portrait, JP name, optional local decorations, and a Live2D unavailable notice. Portrait and decoration images use browser lazy loading and asynchronous decode. Dock startup fetches local JSON only.

## Original portrait source check

Before full preparation, ten distinct non-Live2D ships were checked against `https://azlassets.nagami.moe/JP/shipyardicon/<painting>.png`. All ten returned PNG signatures and 216×288 IHDR dimensions.

| groupId | JP name | painting | verified result |
| ---: | --- | --- | --- |
| 10103 | カッシン | kaxin | 216×288 PNG, 249,259 bytes |
| 10201 | オマハ | aomaha | 216×288 PNG, 249,259 bytes |
| 10301 | ペンサコーラ | pengsakela | 216×288 PNG, 249,259 bytes |
| 10401 | コンステレーション | xingzuo | 216×288 PNG, 249,259 bytes |
| 10501 | ネバダ | neihuada | 216×288 PNG, 249,259 bytes |
| 10601 | ロング・アイランド | changdao | 216×288 PNG, 249,259 bytes |
| 10702 | レキシントン | liekexingdun | 216×288 PNG, 249,259 bytes |
| 10802 | アルバコア | daqinghuayu | 216×288 PNG, 249,259 bytes |
| 20101 | アマゾン | nvjiang | 216×288 PNG, 249,259 bytes |
| 50101 | 鞍山 | anshan | 216×288 PNG, 249,259 bytes |

## Full preparation result

After correcting the portrait host to `azlassets.nagami.moe`, full preparation completed. The separate catalogue contains all 913 groups. All 748 non-Live2D groups have a validated local PNG portrait and there are zero missing portraits. Dimensions are 745 at 216×288, one at 216×282, one at 204×256, and one at 196×256. JP name and rarity manifests contain 913 entries each. The decoration manifest contains 913 ship entries and 3,559 successfully downloaded asset references over 44 unique Nagami routes, with zero missing downloadable resources. The current confirmed route table has no faction route for 93 metadata rows, so those cards retain their other available layers and omit only the unmapped faction icon. Rarity remains in the numeric metadata, while static cards omit large rarity glyph artwork, matching the existing installed Live2D Dock presentation.

Run `python prepare_full_dock.py --metadata assets/dock-source/ships-JP.json` to prepare the local catalogue and resources. Use `--dry-run` to inspect the catalogue count and portrait plan without downloading artwork. The script limits PNG size, checks each chunk CRC and fully decompresses the bounded pixel stream, deduplicates shared decoration routes, and stores all generated gameplay resources under ignored `assets/` paths.

## Verification

- Metadata count: 913 unique groups, 165 installed Live2D groups, 748 groups without Live2D.
- Decoration coverage: 3,559 valid local files, zero failed downloads, and 93 unsupported faction route values omitted by the existing confirmed route table.
- Original shipyardicon probes: 10 of 10 valid 216×288 PNG responses.
- Unit coverage includes separate full catalogue generation, installed-model preservation, stale `modelAvailable` values in both directions, rendering with zero installed models, decorated static layer order and portrait insets, no rarity glyph, no static model load, exact JP source paths, decoration deduplication, PNG CRC and bounded decode failure, and painting-provenance cache invalidation.
- The full local preparation was rerun with exact `painting` URLs only. It verified 748 static portraits, their PNG CRCs and decompressed pixel data, source names, and SHA-256 hashes. There are zero missing portraits. No `_n` or `_g` guesses are attempted.
- Edge full-catalog smoke at 2560×1440 CSS px / DPR 1.5: 913 cards rendered with 10 columns and 145.94 CSS px card width. The DOM contained 748 static cards and 748 Live2D unavailable notices. A decorated static portrait uses the same 130.14×169.66 CSS px box as an installed decorated portrait. Background, portrait, frame, class, and faction images decoded successfully in the inspected static card. Static rarity glyph count was zero. All image elements use lazy loading. Dock startup made zero external requests. Horizontal overflow was false.
- Full Python and Node suites and syntax checks passed. `git diff --check` passed. Generated image resources remain local and ignored by Git.
