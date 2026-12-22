# ALR-053 Dock portrait resolution research

## Findings

The current local portraits come from the JP `shipyardicon` endpoint. The importer stores the first successful candidate as `icon.<ext>` and tries `shipyardicon`, `paintingface`, then `squareicon`. It tries the skin prefab name, lowercase name, and `_n` / `_g` variants at each endpoint. The `painting` endpoint is not currently checked.

All ten sampled installed skins have a 216×288 PNG `icon.png`. Their local files were 249,259 bytes each. The corresponding JP `shipyardicon` requests returned the same dimensions and byte count. `paintingface` returned 404 for the importer’s candidate names across the sample. `squareicon` returned a 116×116 PNG of 54,013 bytes, so it has fewer pixels than the current portrait.

The Dock CSS gives the portrait an element box of 196.1875×255.765625 CSS pixels in headless Edge at a 1366×768 viewport. Edge reported `devicePixelRatio = 1`. Windows `GetDpiForSystem` returned 96 DPI. With `object-fit: cover`, the image scales by 0.9083 from its 216×288 raster, then crops about 5.8 CSS pixels vertically. At the measured DPR 1 the element downsamples the image. The Edge session used for browser measurement was headless, so it does not establish the devicePixelRatio of the owner's interactive monitor. At DPR 1.5 the same CSS size would cover about 1.36 physical pixels per source pixel, and at DPR 2 it would cover about 1.82. Those are projections.

The small source raster limits detail on high-DPI displays. The browser scale measured in headless Edge does not itself explain softness at DPR 1. The source PNG already has the appearance and detail available at 216×288.

## Measurements

The sample uses one installed skin for each of ten distinct ships. Napoli and Golden Hind use the exact Live2D skins requested in the task.

| Ship | shipId | skinCode | Current icon | JP `painting` image | Width kept by centered card crop |
| --- | ---: | --- | --- | --- | ---: |
| Napoli — Lost White Bird | 69902 | `nabulesi_3` | 216×288, 249,259 B | 3814×2544, 38,825,670 B | 51.2% |
| Golden Hind — The Pale Phantom’s Smile | 960003 | `jinluhao_3` | 216×288, 249,259 B | 3161×2451, 31,002,712 B | 59.5% |
| Allen M. Sumner — Charming Rabbit | 10145 | `ailunsamuna_2` | 216×288, 249,259 B | 1998×2048, 16,374,840 B | 78.6% |
| Alsace — Heat-Beating Summer Sacrament | 80503 | `aersasi_2` | 216×288, 249,259 B | 5650×3314, 74,922,103 B | 45.0% |
| Amagi — Red Kite Respite | 30405 | `tiancheng_3` | 216×288, 249,259 B | 2650×2025, 21,473,697 B | 58.6% |
| Amagi(CV) — The Mermaid of the Emerald Sea | 30715 | `tiancheng_cv_3` | 216×288, 249,259 B | 2904×1867, 21,696,077 B | 49.3% |
| Anchorage — Dolphins and Swim Lessons | 19903 | `ankeleiqi_2` | 216×288, 249,259 B | 2048×1426, 11,687,202 B | 53.4% |
| Bennington — Sunshine Chaser | 10720 | `benningdun_2` | 216×288, 249,259 B | 3196×1904, 24,350,330 B | 45.7% |
| Normandie — Who Shall be Conquered Tonight? | 80504 | `nuomandi_2` | 216×288, 249,259 B | 5294×3118, 66,049,833 B | 45.2% |
| U-2501 — Treasure Behind the Water Curtain | 40815 | `u2501_2` | 216×288, 249,259 B | 4796×2792, 53,581,372 B | 44.7% |

The CSS scale factor is the same for all ten because their source and displayed dimensions match. At the measured DPR 1, the physical-pixel/source-pixel factor is 0.9083. At other display densities it is `0.9083 × devicePixelRatio`.

### Equal byte length check

Each path below was resolved from a different installed skin folder. Each PNG is 216×288 and 249,259 bytes, but the SHA-256 values differ.

| shipId | Relative local path | Size | SHA-256 prefix |
| ---: | --- | ---: | --- |
| 69902 | `assets/nabulesi_3/icon.png` | 249,259 B | `59f42a39b039528c` |
| 960003 | `assets/golden_hind_the_pale_phantom_s_smile/icon.png` | 249,259 B | `7ed39564f8217245` |
| 10145 | `assets/allen_m_sumner_charming_rabbit/icon.png` | 249,259 B | `748ed52ff91b516e` |
| 80503 | `assets/alsace_heat_beating_summer_sacrament/icon.png` | 249,259 B | `614026cc9eaf86e2` |
| 30405 | `assets/amagi_red_kite_respite/icon.png` | 249,259 B | `86b2add24d15a84c` |
| 30715 | `assets/amagi_cv_the_mermaid_of_the_emerald_sea/icon.png` | 249,259 B | `877471316b691cb7` |
| 19903 | `assets/anchorage_dolphins_and_swim_lessons/icon.png` | 249,259 B | `5ef5f9a84e6859f6` |
| 10720 | `assets/bennington_sunshine_chaser/icon.png` | 249,259 B | `c6e2e23d24e7df57` |
| 80504 | `assets/normandie_who_shall_be_conquered_tonight/icon.png` | 249,259 B | `46e5539e7df6c3c9` |
| 40815 | `assets/u_2501_treasure_behind_the_water_curtain/icon.png` | 249,259 B | `dc16daeaf7e14601` |

PNG chunk inspection found the same layout in all ten checked local portraits: one 13-byte IHDR, three IDAT chunks of 65,536 bytes, a final IDAT chunk of 52,558 bytes, and IEND. The IDAT payload lengths and IHDR length total 249,179 bytes. Six PNG chunks add 72 bytes of chunk framing, and the PNG signature adds 8 bytes, producing the exact 249,259-byte total. This fixed-size segmentation explains the matching file sizes. The IDAT payloads differ, as confirmed by the SHA-256 hashes and the visible illustrations.

Three independent full HTTP GETs from the source matched their local files byte-for-byte. The response `Content-Type` was `image/png` and the body length was 249,259 bytes in each case.

| skinCode | JP shipyardicon URL | Local SHA-256 prefix | JP body SHA-256 prefix | Match |
| --- | --- | --- | --- | --- |
| `nabulesi_3` | `https://azlassets.nagami.moe/JP/shipyardicon/nabulesi_3.png` | `59f42a39b039528c` | `59f42a39b039528c` | yes |
| `jinluhao_3` | `https://azlassets.nagami.moe/JP/shipyardicon/jinluhao_3.png` | `7ed39564f8217245` | `7ed39564f8217245` | yes |
| `ailunsamuna_2` | `https://azlassets.nagami.moe/JP/shipyardicon/ailunsamuna_2.png` | `748ed52ff91b516e` | `748ed52ff91b516e` | yes |

Napoli, Golden Hind, Allen M. Sumner, Alsace, Amagi and Amagi(CV) were inspected visually. They show different characters, costumes and crop positions. The equal byte length is not evidence of a repeated portrait or placeholder.

## Alternative JP artwork

The JP endpoint `https://azlassets.nagami.moe/JP/painting/<skinCode>.png` returned an original PNG for each of the ten tested skin codes. Widths range from 1998 to 5650 pixels, heights from 1426 to 3314 pixels, and file sizes from 11.7 MB to 74.9 MB. The sample mean is 36.0 MB per image. Linear extrapolation to the 241 installed Live2D skins is about 8.68 GB of source paintings. This is a planning estimate from ten samples, not a full-library measurement.

The `painting` resources show the full skin illustration and scene. They do not have the tight 3:4 framing of `shipyardicon`. A centered crop matching the Dock portrait box retains 44.7% to 78.6% of source width in this sample. Visual checks of Napoli and Golden Hind showed a smaller character within the scene, with room/background details and scene elements visible. The current `icon.png` uses close framing around the character. Directly assigning `painting` to the current portrait element would therefore change composition and cover much of the decorative card background. The center crops are unsuitable as fidelity replacements.

As a storage comparison, temporary 392×512 center-crop PNGs made from the Napoli and Golden Hind paintings were 402,109 B and 476,720 B. Their mean projects to about 106 MB for 241 skins. This estimate describes cropped, downsampled files with the full scene still visible. It does not account for per-skin crop tuning or transparent portrait extraction, and the visual samples do not preserve the current close-up framing.

The verified sources are:

- `https://azlassets.nagami.moe/JP/shipyardicon/nabulesi_3.png` — 216×288 current Napoli portrait.
- `https://azlassets.nagami.moe/JP/painting/nabulesi_3.png` — 3814×2544 Napoli full painting.
- `https://azlassets.nagami.moe/JP/shipyardicon/jinluhao_3.png` — 216×288 current Golden Hind portrait.
- `https://azlassets.nagami.moe/JP/painting/jinluhao_3.png` — 3161×2451 Golden Hind full painting.

## Recommendation

Treat `painting/<skinCode>.png` only as a source for a conditional extraction experiment. A generic center crop does not preserve the approved `shipyardicon` composition. A next-stage prototype would need per-skin crop coordinates and scale, or subject segmentation with a transparent output, followed by owner visual review. If it cannot reproduce the tight character framing without introducing background or scene elements, keep the current `shipyardicon` portrait. The two 392×512 crop files were storage probes, not proof that this process can produce a faithful replacement.

Any prototype should compare a candidate with the current icon at DPR 1 and at an explicitly selected high-DPI setting. The current browser measurement used headless Edge at DPR 1. The 1.5 and 2 DPR values in this report are projections. The source and storage range are confirmed, while the temporary center crops demonstrate that direct cropping changes the composition.

## Verification

- Inspected `get_skin.py` icon route and filename precedence and the `.dock-card-visual` / `.dock-card-portrait` CSS rules in `index.html`.
- Read PNG dimensions and SHA-256 from ten distinct local paths, confirmed ten unique hashes, and inspected the PNG chunk layout.
- Downloaded three full JP `shipyardicon` responses and compared each body byte-for-byte with its local counterpart. Checked response type and body length.
- Queried the high-resolution JP painting route with HTTP byte ranges and recorded the declared total image lengths and PNG dimensions.
- Measured the live local Dock in Microsoft Edge at 1366×768 and recorded `devicePixelRatio`, the portrait element rectangle, and the loaded image dimensions.
- Viewed six local `shipyardicon` portraits and the local Napoli and Golden Hind portraits beside temporary previews of their JP painting artwork and center-cropped samples. Temporary image files remained under the system temp directory.
