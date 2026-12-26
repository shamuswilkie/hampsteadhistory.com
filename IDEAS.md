# Ideas for later

A running list of things to add or fix. Check items off (`- [x]`) when done, or delete them.

## Offline and speed

- [ ] **"Download this area for offline use"**: choose layers and a maximum zoom, see a size estimate before starting, download a few tiles at a time so UNH's server isn't overloaded, and keep downloads in separate storage that the 3,000-tile browsing cap doesn't trim.
  - Rough size for the Hampstead area, one layer: ~1,900 tiles up to zoom 18 (about 100–400 MB); each further zoom level is 4× more.
- [ ] **Stop each aerial at its real level of detail**: the 1962, 1974 and 2012 imagery is about 1 m per pixel, so zoom 17 shows all of it. Beyond that, enlarge those tiles instead of downloading new ones (Leaflet's `maxNativeZoom`). Fewer downloads, both browsing and for offline.
- [ ] **Offline fallback for Esri basemaps**: when offline and the saved basemap is an Esri one (which can't be stored), switch to an NH aerial automatically.

## Search

- [ ] **Choose what to search**: limit a search to one field (only owners, only plan names...) or one layer, e.g. a small "in: All / Plan names / Owners / Plan numbers" choice in the search box.
- [ ] **Linked matches**: a search that finds plans also marks the walls (and later parcels) whose plan numbers point to those plans.
- [ ] **More layers**: boundary markers (ID, towns, notes), parcels, trails; each signs up with `registerSearch()` and its fields.
- [ ] **Zoom to the matches**, and step through them one at a time (next / previous), opening each one's card.
- [ ] **Search by wall ID** in the editor (numbers only, so "18" doesn't match every ID with an 18 in it).
- [ ] **Dates and years in a search**, e.g. "Smith 1960-1980".

## Picking overlapping features

- [ ] **"What's here" list**: a click where several features overlap shows a small list of them (e.g. "D-14308 · C-15367 · Wall 1809") to pick from, instead of (or as well as) clicking again to step through them.
- [ ] **Click again to step through, in the editor too** (it picks the nearest edge or smallest plan, but can't reach the next one down).

## Sharing

- [ ] **Keep the address bar up to date** as the view changes (position, basemaps, LiDAR, panel choices, years, open card), using the same address format as the Share button. Then the address itself is the share link, bookmarks keep a view, and Back/Forward don't jump between views.
  - Replace the address rather than adding history entries (`history.replaceState`), so Back still leaves the site instead of stepping through every pan.
  - Update after a pause (e.g. half a second after a pan, zoom or slider stops), not on every movement.
  - Opening a plain address keeps working as now (saved settings); with this, a reload shows the address's view, which is the same thing.
  - The service worker already stores pages without what's after the "?", so offline use isn't affected.
  - Keep the Share button (Copy / the phone's share sheet are handier than copying from the address bar, especially on phones).
- [ ] **Gallery in shared links**: open the same photo or plan image in the gallery.

## Basemaps

- [ ] **Decide which of the trial basemaps to keep** (listed in red): more NH aerials (NAIP 2003–2023, 2005, 1992–98 DOQs), USGS quads 1955/1968/1979–85 (Esri), the Chace 1857 county map (Harvard), and more LiDAR views (multi-direction, slope, surface, above-ground, 2011 seacoast). Then take off the red.
- [ ] **Hurd 1892 atlas** (Hampstead page, David Rumsey): Rumsey's Georeferencer gives tile links only after signing in to a (free) account; with that link it could be added like the others.
- [ ] **Chace 1857, other sheets**: only sheet 3 of 4 (southwest, covers Hampstead) is used; sheets 1, 2 and 4 cover the rest of Rockingham County.
- [ ] **More old topo quads**: other years and neighbouring quads from GRANIT's scanned USGS maps (each quad has its own set of years, so it would need a quad-then-year chooser).

## Parcels and NH walls

- [x] **Search parcels** by tax ID, address or town.
- [ ] **Parcel cards with more**: land use code, plans that cover the parcel. (Hampstead's card 1 tax card link is done.)
- [ ] **All of a parcel's tax cards** (some lots have many; the count can't be read from CAI's server from our site, so it would need a list made ahead).
- [ ] **Owner names** for Hampstead parcels from an assessor's export, joined by map-lot.
- [ ] **Open the parcel in AxisGIS**: AxisGIS takes CamaIdName / CamaIdValue in its address, but only from sites the town has approved with CAI (ask to add hampsteadhistory.com).
- [ ] **Parcels in shared links**: the open parcel card (the Parcels choice is already in links).
- [ ] **NH walls in their own colors** (by type and status, as the Stone Wall Mapper shows them), a legend, and on the public map once we decide what to show of each wall (the layer has each volunteer's name and email).
- [ ] **Snap to NH walls** while drawing our own walls in the editor.

- [ ] **Instant switching back to Esri basemaps**: keep the last Esri basemap running in the background. Costs memory, which matters most on phones.

## Sandbox and live site

Two repos, because each repo publishes one GitHub Pages site:

| | Repo | Address | Purpose |
|---|---|---|---|
| Sandbox | `hampsteadhistory-sandbox` (this one) | https://shamuswilkie.github.io/hampsteadhistory-sandbox/ | Where work happens; every push to `main` is published here |
| Live | `hampsteadhistory.com` | hampsteadhistory.com | Only changes when deliberately published |

"Publishing" = copying the sandbox's current files into the live repo (one commit per published version, so going back is easy).

- [ ] **Keep the sandbox out of search engines**: add `<meta name="robots" content="noindex">` to the sandbox's pages, and make sure publishing leaves it out of the live copy.
- [x] **First publish**: the site is copied into the `hampsteadhistory.com` repo (one starting commit; later changes are copied over when it's time to go live).

## Live site: hampsteadhistory.com

The live site is **hampsteadhistory.com**, hosted on a friend's server (the domain is at Namecheap and already points there). GitHub Pages is not used for it, so no DNS changes are needed. The files were first copied up by hand.

- [x] **Automatic deployment**: the "Deploy to live server" workflow in the `hampsteadhistory.com` repo uploads over SFTP (run it from the Actions tab; "Dry run" to preview). See README "Going live".
- [ ] The `CNAME` file in the live repo is only for GitHub Pages; it can be removed (the deploy doesn't upload it).
- [ ] **Restrict the Esri API key** to `hampsteadhistory.com` (and `www.`) in the ArcGIS developer settings.
- [ ] Settings and stored tiles start fresh on the new address (browsers keep them per site). The code uses relative paths, so nothing else needs changing.

## Page structure (planned site layout)

Goal: the main page becomes a landing page with Hampstead history content (linking into the map), and easy-to-remember addresses open the map set up for a particular use.

| Address | What it is |
|---|---|
| `/` | Landing page: history content, links into the map |
| `/history/...` (or similar) | More history pages |
| `/map/` | The full map, every feature |
| `/lidar/`, `/trails/`, `/plans/` | The same map with a preset for that use |
| `/app/` | Shared map code, styles and data used by all the map pages |

- [x] **Make data paths relative to the code files**, not the page (e.g. `new URL("../data/StoneWalls.geojson", import.meta.url)`), so map pages in different folders all work. First step before moving files.
- [x] **Shared code, styles and data in `/app/`**, started by `app/boot.js`; the service worker stays at the site root so it covers every page.
- [x] **Full map at `/map/`.**
- [x] **Presets** (`presets.js`): for each setup, which features and controls appear, the starting basemap and layers, maybe a starting view. Feature files check the preset to decide whether to show their controls; `/map/` turns everything on. *(Done: starting choices. Still to do: hiding controls per preset.)*
- [x] **`/lidar/` page** (ArcGIS Navigation, LiDAR NW, Normal blend, walls off).
- [x] **`/plans/` page** (preset `plans`).
- [ ] **`/trails/` page**, once trails are in the shared code.
- [x] **Landing page** at `/` with big picture buttons for Map and LiDAR (pictures from NH GRANIT layers, in `assets/images/`).
- [ ] **History content** on the landing page and history pages.
- [x] Decided: **each page remembers its own choices; the map position is shared.** (Alternative if wanted: a page always starts with its preset's choices.)
- [ ] Decide: **how to write history pages**: plain HTML, or Markdown that GitHub Pages turns into pages with a shared header/menu (Jekyll, built in).

## Plans map

- [x] **Bring the plans map into the main page** as its own feature file (`app/js/plans.js`); the old `plans/js` and `plans/data` are gone, so `app/data` is the only copy of the data.
- [ ] **Plans in a single year** instead of a range, if the range turns out to be more than people need.

## Photo browser

- [ ] **"Show only what's in current map view"** in the photo browser (Browse + map): list only the photos whose camera is in the area on screen, updating as the map moves.

## Gallery

- [ ] **Galleries on history pages**: a simple way to mark up a set of pictures in a page (e.g. links with `data-gallery`) that opens `assets/gallery/`.
- [ ] **Limit what the service worker stores of plan images**: viewed screen copies are kept like any site file, with no cap (tiles are capped at 3,000).
- [ ] **Deep zoom for the largest scans** (e.g. OpenSeadragon tiles), if the screen copies aren't detailed enough.

## Trails

- [ ] **Bring the West Road conservation trails into the shared code** (the data is in `app/data`; the old plans map drew them).
- [ ] **Fix the "Green" trail color**: the old code drew it in blue.

## Editing (walls now; plans and parcels later)

**Built 2026-12-05** as `/edit/` (`app/js/edit.js`) for walls and plans; see "Editing the walls and plans" in README.md. Still to do: parcels (add an entry to LAYERS in edit.js once the parcel data is in), edit-mode visibility controls, and bulk fixes noted below. The notes below were the plan.

One unlinked `/edit/` page for all editable layers (not part of the public site).

- **Choosing the layer:** an "Editing:" picker at the top (Walls / Plans / Parcels). Only that layer can be edited; the others stay visible as reference. Points snap to points on **any** visible layer (walls to plan corners, plans to walls, and so on); with ~3,800 features, snapping only looks at features near the pointer so it stays quick.
- **Visibility:** to start, the existing settings panel controls which layers show. Later maybe edit-mode controls, e.g. each other layer's transparency set separately. The picker, the toolbar's tools (lines for walls, shapes for plans and parcels) and the attribute form all come from one settings entry per layer (file, geometry type, fields, style), like the page presets.
- **Tools:** move a point, add a point in the middle, continue a line from either end, delete a point, draw a new wall or shape, delete a feature, and edit its attributes in a form (walls: STATUS, Plan, Sparse; plans: PLAN, Date, PlanName, Owner).
- **Form rules** (a feature can't be saved until its form passes; problems shown next to the field):
  - Walls: Plan field: plan numbers like the plans', or NH:S-3187 (non-deed plans), or DFMP; may be empty. Bulk-fixed 2026-12-05: missing commas and dashes, NH S-3187 -> NH:S-3187.
  - Walls: STATUS picked from a fixed list: Plan, Walked, Visual, Not There, Lidar, Structure. "Deed" (11 walls) and "Not There Assumed" (2) are still in the data, to be cleaned up in the editor (flag them in "check all"). Sparse is a checkbox (true/false column). 174 walls have no MILES yet; fill in when saved.
  - Plans: PLAN and Date are comma-separated lists in set formats, and must have the same number of entries.
  - Existing data that breaks the rules is flagged when opened, not blocked; plus a "check all" list (like the plan-images report) to work through.
  - Data cleanup done 2026-12-05: two-digit years made four-digit, a run-together date split, spaces after commas removed, DECADE dropped, D14309-style numbers given their dash, and a stable `id` (1, 2, 3...) on every wall and plan (new features get the next free number).
  - Plan date formats: M/YYYY, M/D/YYYY, and YYYY for old plans known only by year. Still for "check all": plans whose plan-number and date counts differ, and one date list ending "...2015".
  - Plan number forms: D-, C-, B- or bare numbers, plus `(D-)123` (newer plans: the D- is drawn on the plan but not used when searching the Registry of Deeds), D-123/4 and the like.
- **Data notes:** walls are MultiLineString (2,705), plans MultiPolygon (1,090); `id` is empty in both, so give every feature a stable id first. Recalculate wall MILES when a wall changes.
- **Saving:** "Save" overwrites the original file in the local folder and first keeps the old one as a timestamped backup, e.g. `app/data/backups/StoneWalls_2026-12-05_04-29.geojson`. Uses the browser's file access (Chrome or Edge on a computer): pick the local folder once; the page then opens the files from there and saves back to the same place. Warn before saving if the file changed since it was opened. Edits are kept in the browser as you go until saved. Fallback in other browsers: download the file.
- **Publishing:** saved files reach the site the usual way (push to the sandbox, then go live). Keep `backups/` out of the deploy.
