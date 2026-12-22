# ALR-055 Dock density and display measurements

## Implementation

The Dock now offers Large, Medium, and Compact card density buttons. Compact is the default and each selection is saved as `dockDensity` in local storage. The control exposes its selected state through `aria-pressed`.

The centered grid has mode-specific maximum widths of 1430 CSS px for Large, 1550 CSS px for Medium, and 1540 CSS px for Compact. The minimum card widths are 230 CSS px, 185 CSS px, and 145 CSS px respectively. At the requested LG C3 target of 2560×1440 CSS px and DPR 1.5, these caps yield 6, 8, and 10 columns. The Compact grid stays bounded near 1540 CSS px instead of expanding across the screen. On narrower viewports, auto-fit reduces the column count. Card labels scale with their card using container query units. Portraits, backgrounds, frames, and class and faction icons keep their percentage based positioning and sizing inside the card visual.

The Dock continues to use local `icon.png` portraits. No ALR-054 HD portrait paths were added to the main branch implementation. No original image or importer file was changed.

## Browser measurements

An isolated Edge headless session initially reported `innerWidth=500`, `innerHeight=320`, and `devicePixelRatio=1.5`. Its default headless window is only 500×320 CSS px, so it does not represent the configured monitor. The Windows display API in this session reported 2560×1440. For the requested monitor configurations, DevTools device metrics were set to the four specified CSS viewport sizes and DPR values, then the browser's `innerWidth`, `innerHeight`, `devicePixelRatio`, computed card rectangles, column positions, and loaded image natural dimensions were read from the live DOM.

The previous measurements below show the full-width grid before owner feedback. In the available local catalog, Edge decoded 164 portrait sources at 216×288 pixels and one at 204×256 pixels. The following table reports the updated Compact mode. Portrait box dimensions are for the first card, whose source is 216×288. Physical dimensions are the measured CSS dimensions multiplied by the browser DPR.

| CSS viewport | DPR | Columns | Card size in CSS px | Decorated portrait box in CSS px | Portrait box in physical px |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2560×1440 | 1.5 | 10 | 145.94×194.14 | 130.14×169.66 | 195.20×254.48 |
| 3840×2160 | 1 | 10 | 145.00×192.89 | 129.29×168.56 | 129.29×168.56 |
| 1920×1080 | 2 | 10 | 147.95×196.83 | 131.95×172.02 | 263.90×344.04 |
| 1366×768 | 1 | 8 | 157.95×210.17 | 140.95×183.75 | 140.95×183.75 |

At the target viewport, the portrait box is about 0.767:1 while the first card's source is 0.75:1. Its measured physical dimensions are 195.20×254.48 px. With `object-fit: cover`, this source is scaled to the box width and about 1.93 CSS px are clipped from the top and bottom of the rendered image. This is about 3.21 source pixels per edge. The 204×256 source has a wider aspect ratio than the box, so it is cropped horizontally. All source images remain unchanged.

At 2560×1440 CSS px and DPR 1.5, Large measured 6 columns at 230.86×307.39 CSS px per card. Medium measured 8 columns at 185.91×247.44 CSS px. Compact measured 10 columns at 145.94×194.14 CSS px. The Compact grid's measured width is 1540 CSS px and it is centered in the available viewport area. Compact Japanese labels computed to 10.12 CSS px and none of the 165 labels overflowed their label boxes. The longest tested label was `アウグスト・フォン・パーセヴァル`.

Before the cap, Compact displayed 16, 24, and 12 columns at 2560, 3840, and 1920 CSS px respectively. The revised layout displays 10 at all three sizes while retaining 8 columns at 1366 CSS px. Edge finished decoding all 165 portraits with zero incomplete or broken images. Browser layout reported no horizontal overflow at any tested size.

## Verification

- Dock Node tests check the Compact default, valid mode selection, persistence across catalog rebuilds, and fallback for an invalid stored mode. A CSS regression test reads the actual density minimums and grid maximums from `index.html`, applies the viewport gap value, and checks target columns of 6, 8, and 10 plus the narrower 1366px layout.
- Live Edge DOM measurements covered all four requested viewport and DPR combinations in Compact and all three density modes at the primary target. Target measurements confirmed 6 Large, 8 Medium, and 10 Compact columns with no horizontal overflow.
- Edge loaded the existing local portrait files, 164 at 216×288 and one at 204×256. No source images were added to Git or edited.
