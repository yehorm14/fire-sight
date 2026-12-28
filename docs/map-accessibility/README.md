# Glasgow street map and ward contrast

The ward map these notes describe was removed with [ADR-008](../decisions/ADR-008-one-maplibre-map.md). They are kept as the record of how its colours and patterns were checked.

The production preview was checked in Chromium at 1440 × 920 and at a 390 × 844 touch viewport using live OpenFreeMap tiles and the local Glasgow model release. Switching day and night at city extent and with Anderston/City/Yorkhill selected retained the map geometry and zoom, forecast year, forecast colouring, patterns, premises, open evidence and keyboard focus on the theme control. The live map showed 23 wards. In the dark street view, River Clyde, Clydeside Expressway, Govan Road and ward boundaries were visible. A premises marker opened its labelled details above the fills.

| View | Light | Dark |
| --- | --- | --- |
| City extent, model | [Desktop](desktop-light-city.jpg) | [Desktop](desktop-dark-city.jpg) |
| Selected ward and forecast patterns | [Phone](phone-light-ward.jpg) | [Phone](phone-dark-ward.jpg) |
| Alidade Smooth raster prototype at the same Glasgow viewport | [Light](raster-prototype-light.jpg) | [Dark](raster-prototype-dark.jpg) |
| Simulated colour-vision difference with baseline patterns | [Deuteranopia](fixture-light-texture-deuteranopia.jpg) | [Tritanopia](fixture-dark-texture-tritanopia.jpg) |

[Dark street detail with River Clyde and sample premises](desktop-dark-streets.jpg) · [Forced colours](desktop-forced-colors.jpg) · [No-WebGL boundaries](phone-boundaries-only.jpg)

## Provider and loading

- Both Stadia Alidade Smooth variants loaded in the same Glasgow raster prototype. Stadia permits unauthenticated localhost development. Public hosting needs domain authentication or an API key and a plan that fits the use and request volume. The free tier lists 200,000 monthly credits for noncommercial use. [Authentication](https://docs.stadiamaps.com/authentication/) · [Pricing](https://stadiamaps.com/pricing/)
- OpenFreeMap publishes both vector styles through a keyless public service and permits commercial usage. The linked credits identify OpenFreeMap, OpenMapTiles and OpenStreetMap, plus CARTO for the Dark Matter-derived night style. The night style lightens labels, gives water a separate colour and labels named rivers. [OpenFreeMap quick start](https://openfreemap.org/quick_start/) · [Usage FAQ](https://openfreemap.org/) · [Style origins](https://github.com/hyperknot/openfreemap-styles)
- The local production-preview theme switch took about 1.9 s on desktop and 1.6 s in Chromium's phone viewport, including a fixed 700 ms pause after initial tile load to let the map settle. These are local measurements with software WebGL and an already-loaded renderer. The first street-map view also downloads its lazy renderer, worker and stylesheet, roughly 458 kB combined with gzip. The overview and the boundaries-only build do not request those assets.
- With browser WebGL disabled on the phone viewport, the map offered retry and ward boundaries. The boundary view retained its ward geometry and zoom controls with no browser exception. Forced colours hid the street layer and showed system-colour outlines, controls and selection. A controlled late tile failure kept Retry visible while the affected tiles were in view and cleared after zooming to a healthy view. A delayed dark style request was cancelled on switching back to light, leaving one renderer.

## Colour-vision simulations

The live model does not supply every baseline band in the same view. For the simulation captures only, the browser fixture reused all 23 Glasgow ward geometries, changed Anderston/City/Yorkhill to a high score and cleared neighbouring Govan's score. The forecasts and released model data were left intact. Chromium displayed greyscale, protanopia, deuteranopia and tritanopia for both themes, with and without textures. Simulations capture rendering behaviour and do not replace user testing.

| Mode | Observation in both themes |
| --- | --- |
| Greyscale | Adjacent fills had an ordered lightness ramp, but could be confused over different tiles. Dots, rising dashes and paired bars stayed distinct. |
| Protanopia | The warm colours shifted toward similar hues. The pattern shapes and the text values under Ranking identified the bands. |
| Deuteranopia | Low and medium could be confused with each other or map details at small sizes. The contrasting dot and rising-dash glyphs remained different. |
| Tritanopia | Low and medium became less distinct on dark. Texture, outline and list cues remained available. |

Govan's missing data retained a dashed boundary and falling dashes when textures were enabled. Selected Anderston had a thicker two-tone outline independently of its band or whether the band was missing. The forecast key uses the same texture glyphs as the map with a separate cross for 30 or more and labels zero independently from unavailable. At city extent the fills of some narrow ward sections are too small to fit a full glyph. The ward list gives the value and band for each of the 23 wards for the map's current measure.

## Contrast samples

The values below use the WCAG relative luminance calculation. Polygon fills were composited at 46% over the style's land and water colours and each theme's boundaries-only canvas. Fill differences alone range from 1.37:1 to 2.74:1 in these samples. Patterns, dashed missing-data boundaries, and text labels provide independent cues. Individual map pixels vary with terrain and antialiasing. [WCAG 2.2 contrast criteria](https://www.w3.org/WAI/WCAG22/quickref/#contrast-minimum)

| Canvas | Background | Low | Medium | High | Lowest outline contrast in sample |
| --- | --- | --- | --- | --- | --- |
| Liberty land | `#f8f4f0` | `#fbd985` | `#f1af83` | `#ce8585` | 5.52:1 |
| Liberty water | `#9ebdff` | `#cbbc8d` | `#c0918c` | `#9e678d` | 3.60:1 |
| Light boundaries only | `#e4e9e9` | `#f0d382` | `#e6a980` | `#c37f82` | 5.03:1 |
| Dark land | `#0c0c0c` | `#7c6e4a` | `#7c472e` | `#5d1629` | 4.79:1 |
| Dark water | `#21435a` | `#878c74` | `#876558` | `#693353` | 3.33:1 |
| Dark boundaries only | `#202a37` | `#877e61` | `#875845` | `#682640` | 3.87:1 |

| UI pair | Minimum | Light | Dark |
| --- | --- | --- | --- |
| Explorer heading and body ink on page | 4.5:1 normal and 3:1 large | 15.61:1 | 15.30:1 |
| Secondary text on evidence card | 4.5:1 | 7.15:1 | 8.48:1 |
| Ranking score on card | 4.5:1 | 17.06:1 | 12.66:1 |
| Linked attribution on credits strip | 4.5:1 | 7.23:1 | 11.02:1 |
| Explorer control border on secondary surface | 3:1 | 3.39:1 | 4.05:1 |
| Zoom symbol against button | 3:1 | 21.00:1 | 13.98:1 |
| Selected outline against its casing | 3:1 | 12.39:1 | 15.68:1 |
| Premises marker ring against its outer edge | 3:1 | 17.85:1 | 17.85:1 |

Raw night label paints were 18.04:1 for a street label over dark land and 7.93:1 for a river label over water. Actual text appearance depends on the translucent ward overlay, road features and small glyphs at a given zoom.

## Five-step ward scale retest

The fixed baseline scale uses cut points at 28, 36, 44 and 52. The five bands contain 1, 4, 5, 7 and 6 wards in the model release. The colour scale spans 20–60 while the displayed score remains absolute out of 100. Areas with no score use a dashed boundary and a falling-dash pattern when patterns are enabled. A real zero remains in the first numeric band.

Chromium captured the same 1440 × 900 Glasgow city extent with the live OpenFreeMap Liberty and Dark styles. Each comparison includes ordinary colour, greyscale, protanopia, deuteranopia and tritanopia, with plain fills and with patterns. All six legend glyphs matched the map glyphs for the five bands and missing data. The band fills can be close, particularly where neighbouring wards cover different tile features. In the dark greyscale sample, two of five composited fills both measured RGB 100/100/100. The optional glyphs and the ward list provide independent ways to identify the values. The 320 px map exposed all 23 ward names, scores, bands and concentration counts in the list without horizontal overflow.

| Evidence | Captures |
| --- | --- |
| Live tiles, Glasgow city extent, all five model bands | [Light simulations](ward-scale-light-vision.jpg) and [dark simulations](ward-scale-dark-vision.jpg) |
| Boundaries only, selected ward with an injected absent baseline | [Light and forced-colours comparisons](ward-scale-boundaries-missing.jpg) |
| High DataZone marks on live street styles and in forced colours | [Concentration marks and selected ward](ward-scale-concentration.jpg) |

The missing-data screenshots deliberately suppress Calton's score and counts in the browser response. Its dashed boundary, selected outline and unavailable label remained distinct. The optional concentration layer adds a sparse outlined H over the fill of each of the nine wards that has a mapped DataZone scoring at least 75/100. The layer works with ordinal patterns off or on, including in forced colours. Ward details and the ranking list show the exact numerator and denominator.

For each theme, the normal-colour measurements sample rendered legend backgrounds alongside the text at the same height and compare the browser's text colour after alpha compositing. The selected outline and casing values use the declared stroke colours. The fill comparisons pair one rendered polygon interior per band with the same pixel on the live tile underneath.

| Pair | Light | Dark |
| --- | ---: | ---: |
| Legend heading against background | 17.85:1 | 15.32:1 |
| Legend subtitle against background | 7.58:1 | 9.09:1 |
| Baseline band label against legend background | 10.35:1 | 11.78:1 |
| Explorer heading against header background | 12.86:1 | 12.86:1 |
| Selected outline against its casing | 12.39:1 | 15.68:1 |
| Stronger selection stroke against each sampled fill, lowest result | 4.06:1 | 4.31:1 |
| Texture and concentration glyph, white inner stroke against ink casing | 17.85:1 | 17.85:1 |
| Plain polygon fill against tile across five samples | 1.07–3.71:1 | 2.07–3.98:1 |

The sampled text and outline pairs meet the applicable WCAG thresholds. Several plain fills fall below 3:1 against the underlying tile, so use the patterns, outlined selection and text list to distinguish them. Street label legibility and pixel colours vary with tile content and zoom. These simulations cover rendering and do not establish how a person with a colour-vision difference experiences the map. [WCAG text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [WCAG non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

### Selected ward key in forced colours

After the full-bleed Explorer update, Night mode could leave the selected-ward key pale yellow on a white system canvas (1.14:1) even though the selected polygon used the system highlight. The legend and polygon now use `Highlight` in forced colours in either Fire Sight theme.

Chromium's light and dark forced-colour palettes were checked with Anderston/City/Yorkhill selected, ward patterns on and street tiles off. The key and selected polygon had the same computed highlight in all four combinations of Fire Sight theme and system palette. Compositing the key's border colour over its `Canvas` background gave 11.30:1 with the light palette and 8.73:1 with the dark palette. The [WCAG non-text contrast threshold](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) for these indicators is 3:1.
