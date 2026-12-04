# Hampstead History

Interactive Leaflet map of historical features in Hampstead, NH.

This is the **sandbox**: work in progress, published at https://shamuswilkie.github.io/hampsteadhistory-sandbox/ (every push to `main` goes live there). The public site will be **hampsteadhistory.com**, published from the separate `hampsteadhistory.com` repo; see "Sandbox and live site" in [IDEAS.md](IDEAS.md).

## Layout

The site's main page is a landing page (history content and big buttons into the maps). One set of map code (`app/`) is shared by every map page; each map page names a **preset** (its starting choices; later also which controls it shows) and includes `app/boot.js`.

| Page | Address | What it is |
|---|---|---|
| `index.html` | `/` | Landing page; styles in `assets/site.css`, button pictures in `assets/images/` |
| `map/index.html` | `/map/` | The full map, every feature (preset `full`) |
| `lidar/index.html` | `/lidar/` | Preset `lidar`: ArcGIS Navigation, LiDAR NW, Normal blend, walls off |
| `plans/index.html` | `/plans/` | Preset `plans`: ArcGIS Imagery, survey plans on, LiDAR and walls off |

| File | What it holds |
|---|---|
| `app/boot.js` | Shared start-up: loads the map libraries, styles and code, adds the map and controls to the page. Holds the `VERSION` number |
| `app/js/presets.js` | How each page is set up (starting basemap, LiDAR, blend, opacity, walls, plans) |
| `app/js/main.js` | Starting point of the map code; loads the others |
| `app/js/settings.js` | Saved settings: each page remembers its own choices; the map position is shared |
| `app/js/utils.js` | Small shared helpers (`fetchJSON`; closing pop-out panels on a tap elsewhere or a pause) |
| `app/js/map.js` | The map, saved view, zoom / "show me where I am" / home buttons |
| `app/js/basemaps.js` | Grouped basemap list (Basic, Satellite/Aerial, Topo/Terrain), NH GRANIT layer helper |
| `app/js/lidar.js` | NH GRANIT LiDAR hillshade (NW/NE), opacity, blend mode |
| `app/js/walls.js` | Stone walls drawn by survey status (Mono or Color), legend entries |
| `app/js/plans.js` | Survey plans: outlines, the year range slider and the plan details card |
| `app/js/panel.js` | Opacity slider, LiDAR/Blend/Walls/Plans buttons, phone gear button, fitting the map buttons and year slider around the panel |
| `app/js/offline.js` | Starts `sw.js` |
| `app/js/loading.js` | "Loading map…" / "Loading imagery…" notice |
| `app/css/` | Styles, split the same way |
| `app/data/` | GeoJSON data |
| `assets/gallery/` | The site's image gallery (`gallery.js`, `gallery.css`): tiles, one image at a time with a thumbnail ribbon, docked beside the page or floating over it, full screen. Uses Viewer.js (MIT) for zoom and pan |
| `assets/images/plans/` | Scanned survey plans (the originals), with `screen/` and `thumbs/` copies made by the script below |
| `tools/build_plan_images.py` | Matches plan images to plan numbers, makes the copies, writes `app/data/PlanImages.json` and the report |
| `PLAN-IMAGES-REPORT.md`, `plans-without-images.csv` | Images that match no plan, page problems, and plans with no image yet (made by the script; don't edit) |
| `.github/workflows/plan-images.yml` | Runs the script on GitHub whenever plan images or the plans data change |
| `sw.js` | Service worker (at the top level so it covers every page): stores viewed NH GRANIT and USGS tiles (up to 3,000) and the site's files, so viewed areas load instantly and work offline. Esri basemaps are not stored (Esri's terms) and only work online |
| `assets/` | Landing page (and later history pages) styles and images |

### Adding a map page

1. Add a preset to `app/js/presets.js`.
2. Create `<name>/index.html` like `lidar/index.html`, with `data-preset="<name>"` and a `<title>`.

## Ideas

Future ideas and fixes are listed in [IDEAS.md](IDEAS.md).

## Adding plan images

1. Put the scan in `assets/images/plans/`, named by its plan number as it appears in the plans data (`D-12345.png`). Case, spaces, dashes and brackets don't matter. A multi-page plan gets one file per page: `D-12345-pg1of3.png`, `D-12345-pg2of3.png`, …
2. Push it to GitHub. The "Plan images" action makes the screen copy and thumbnail, updates the index and the report, and commits them (a minute or two). The plan's number then becomes a link in its card on the map.
3. Check `PLAN-IMAGES-REPORT.md` for any image that didn't match a plan.

To do the same by hand: `python3 tools/build_plan_images.py` (needs Pillow: `pip install Pillow`).

## Updating

When any file in `app/` changes, bump `VERSION` in `app/boot.js` so browsers fetch the new copies.

`sw.js` has its own `VERSION`; bump it only to clear the stored site files (stored tiles are kept). Browsers check `sw.js` for changes on every visit.

Pages load data with `fetch`, so open them through a web server rather than as `file://`.
