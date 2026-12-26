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
| `photos/index.html` | `/photos/` | Preset `photos`: the photo locations (cameras), with the browser (Map view to start) |
| `catalog/index.html` | `/catalog/` | Preset `catalog`: the same, opening in the photo browser without the map |
| `edit/index.html` | `/edit/` | The editor for walls and plans (preset `edit`; not linked from the site). See "Editing the walls and plans" below |

| File | What it holds |
|---|---|
| `app/boot.js` | Shared start-up: loads the map libraries, styles and code, adds the map and controls to the page. Holds the `VERSION` number |
| `app/js/presets.js` | How each page is set up (starting basemap, LiDAR, blend, opacity, walls, plans) |
| `app/js/main.js` | Starting point of the map code; loads the others |
| `app/js/settings.js` | Saved settings: each page remembers its own choices; the map position is shared |
| `app/js/utils.js` | Small shared helpers (`fetchJSON`; closing pop-out panels on a tap elsewhere or a pause) |
| `app/js/map.js` | The Leaflet map, saved view, zooming (smooth glide; half a level per wheel notch or +/- press, a tenth with Ctrl; trackpads and pinches as far as moved; drag to zoom: right-drag or Ctrl+left-drag (up = in), and on phones double-tap and slide (down = in); tiled layers keep their tile level while enlarging) and the zoom / locate / home buttons |
| `app/js/basemaps.js` | Grouped basemap list (Basic, Satellite/Aerial, Topo, Terrain), NH GRANIT layer helper (aerials, and the Hampstead Topo 1893/1935/1947/1956 maps from GRANIT's scanned USGS quads: the Hampstead–Haverhill quad). "Overlay basemaps" stacks several: ticked ones move to the top, in drawing order (drag the ⠿ grip to reorder), each above the bottom one with a see-through slider (0–100%). Unticking Overlay keeps the bottom one |
| `app/js/lidar.js` | NH GRANIT LiDAR hillshade (NW/NE), opacity, blend mode |
| `app/js/walls.js` | Stone walls drawn by survey status (Mono or Color), legend entries |
| `app/js/plans.js` | Survey plans: outlines, the year range slider and the plan details card |
| `app/js/panel.js` | Opacity slider, LiDAR/Blend/Bounds/Walls/NH Walls (editor)/Plans/Parcels buttons, phone gear button, fitting the map buttons and year slider around the panel |
| `app/js/highlight.js` | The shared highlight colors: orange under the mouse, blue when chosen; bright edge with a see-through middle for see-through features (plans), a darker solid middle for solid ones (markers) |
| `app/js/markers.js` | Town boundary markers and the town line drawn through them, by stretch (one per neighbouring town); their details card (with clockwise / anticlockwise buttons to step round the line) and photos (double-click: gallery); a marker's stretches glow yellow under the mouse or when chosen; searched by neighbouring town on the map page |
| `app/js/parcels.js` | Today's tax parcels, read live from the NH Parcel Mosaic (NH DRA, served by NH GRANIT): Hampstead's, or (All) every town's from zoom 14 in (loaded in blocks, several at once). Drawn on one canvas from compact outlines, since there can be tens of thousands. Card: tax ID (e.g. 12-19), address (and town, with All), acres. Not our own historic parcels (`app/data/HampsteadParcels.geojson`) |
| `app/js/nhwalls.js` | Editor only: the NH Stone Wall Mapper's walls (NH GRANIT, read live), anywhere in the state from zoom 12 in (loaded by area), as thin violet lines for comparing with ours; pointing at one shows all its fields |
| `app/js/canvaslayer.js` | Draws many shapes on one canvas from compact outlines (parcels, NH walls); stretches with the map while zooming, redraws when it ends |
| `tools/build_photo_copies.py` | Makes website copies of the photos in `assets/images/TownBoundaryMarkers/` and lists them in `app/data/Photos.json` (run by the GitHub Action) |
| `app/js/photocatalog.js` | Photo details (`app/data/PhotoCatalog.json`): each photo's title, year, type, source, page, contributor, description and tags, and the photo folders' names, order, covers and descriptions. A photo not listed gets what its file name suggests. The gallery shows a photo's title and details under it |
| `app/js/catalogedit.js` | The editor's "Photo details…" window (and the ⓘ on each tile in the photos panel): fills in the photo details; saved with the editor's Save |
| `app/js/browse.js` | The browser down the left of `/photos/` and `/landmarks/`: photos grouped by folder, decade, type or source; landmarks by type, era or status. Views: Browse (no map), Browse + map, Map. Its search box drives the map's search. In the gallery, the arrows go on from one group to the next |
| `app/js/edit.js` | The editor (only on `/edit/`): selecting, editing, snapping (to walls, plans, markers, and parcel corners when Parcels is on), drawing, the details form and its rules, "Check all", saving to your folder with backups. Uses Leaflet-Geoman (MIT) |
| `app/js/offline.js` | Starts `sw.js` (which never lets a full or broken browser storage stop a file loading, and keeps only the newest copy of each site file). If the map's code still fails to load, `boot.js` switches `sw.js` off and reloads once |
| `app/js/loading.js` | "Loading map…" / "Loading… 3/12" notice, in line with the lowest bottom-right buttons |
| `app/js/search.js` | Search button (left of the panel) opens a search bubble: finds plans by name, owner or number (and, in the editor, walls by plan number or status), with suggestions as you type. Three joined buttons beside it show matches highlighted (green), the rest grayed, or the rest hidden; the match count floats below; × turns it off. Layers sign up with `registerSearch()` |
| `app/js/pick.js` | Picking among overlapping features (map pages): the smallest under the pointer wins (markers before plans, small plans before big); clicking the same spot again chooses the next one down. Layers sign up with `registerPick()` and draw their biggest features first |
| `app/js/share.js` | Share button (top left, right of the basemap button): a link to the view on screen (position, basemaps and overlays, LiDAR, walls, plans, bounds, parcels, plan years, open card); `settings.js` reads such links |
| `app/css/` | Styles, split the same way |
| `app/data/` | GeoJSON data |
| `assets/gallery/` | The site's image gallery (`gallery.js`, `gallery.css`): tiles, one image at a time with a thumbnail ribbon, docked beside the page or floating over it, full screen. Uses Viewer.js (MIT) for zoom and pan |
| `assets/images/plans/deeds/` | Scanned Registry of Deeds survey plans (the originals), with `screen/` and `thumbs/` copies made by the script below. Their pictures show only on `/map/` and in the editor |
| `assets/images/plans/NHDOT/` | NHDOT road plan sheets, made from NHDOT's PDFs |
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

## Editing the walls and plans

Open `/edit/` in **Chrome or Edge** on a computer (other browsers can edit, but Save downloads the files instead).

1. **Choose folder…** and pick your website folder (`C:\HampsteadHistoryWebsite`), then allow editing. The walls and plans are then read from its `app/data/`. The browser remembers the folder; on a later visit click **Reconnect folder**.
2. **Editing:** picks Walls or Plans. The settings panel still turns layers on and off (the year slider filters plans).
3. Walls or plans under the mouse light up orange; click one to edit it. Its name shows with icon buttons on the right: **Undo** (Ctrl+Z, steps back through its changes), **Revert** (undoes all of them), **Delete** and **Done** (Esc).
   - Drag a point to move it. It snaps to nearby points and edges of the walls and plans on show, when zoomed in to 15 or closer; while dragging or drawing, the points of the wall or plan nearby show faintly.
   - Drag a **+** between two points to add a point.
   - Click a point (it turns red) and press **Delete** (or Backspace, or the Delete button), or right-click it, to delete it. With no point picked, Delete removes the whole wall or plan, after asking.
   - On a wall, click the **+** just past either end to add points to that end (double-click the last one).
   - The form below edits its details; problems show in red.
4. **New:** the **+** beside the Editing list draws a new wall or plan: click to add points, double-click to finish (Esc or the same button cancels).
5. **Check all** lists every wall or plan that breaks the rules; click one to go to it.
6. **Save** writes every changed file. Changed walls and plans must pass their rules first. The old file is kept first in `app/data/backups/` with the date and time in its name. Wall MILES are worked out for changed walls (and any with none).

Unsaved changes are kept in the browser, so closing the page loses nothing; **Discard all** undoes them. After saving, publish as usual (push to the sandbox, then copy to the live site). If you edit in GIS instead, copy the file back into `app/data/` before editing here again.

## Adding plan images

1. Put the scan in `assets/images/plans/deeds/`, named by its plan number as it appears in the plans data (`D-12345.png`). Case, spaces, dashes and brackets don't matter. A multi-page plan gets one file per page: `D-12345-pg1of3.png`, `D-12345-pg2of3.png`, …
2. Push it to GitHub. The "Plan images" action makes the screen copy and thumbnail, updates the index and the report, and commits them (a minute or two). The plan's number then becomes a link in its card on the map.
3. Check `PLAN-IMAGES-REPORT.md` for any image that didn't match a plan.

To do the same by hand: `python3 tools/build_plan_images.py` (needs Pillow: `pip install Pillow`).

## Updating

When any file in `app/` changes, bump `VERSION` in `app/boot.js` so browsers fetch the new copies.

`sw.js` has its own `VERSION`; bump it only to clear the stored site files (stored tiles are kept). Browsers check `sw.js` for changes on every visit.

Pages load data with `fetch`, so open them through a web server rather than as `file://`.

## Going live

This repo (hampsteadhistory-sandbox) is the test site. The live site is the
`hampsteadhistory.com` repo, uploaded to the live server (the friend's server
behind hampsteadhistory.com) by its own workflow:

1. Copy this repo's files to `hampsteadhistory.com` (everything but `.github`;
   that repo keeps its own `CNAME` and `.github/workflows/deploy.yml`).
2. In `hampsteadhistory.com` on GitHub: Actions > "Deploy to live server" >
   Run workflow. It uploads over SFTP the files whose size or date differs from
   the server's copy (`tools/restore_mtimes.py` gives files their commit times,
   and the server copies get the same dates), and deletes files the site no longer has, apart from the server's own
   (`.htaccess`, `.well-known`, `cgi-bin`…). "Dry run" lists the changes without
   making them. The password is the `SFTP_PASSWORD` secret in that repo.
