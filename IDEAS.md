# Ideas for later

A running list of things to add or fix. Check items off (`- [x]`) when done, or delete them.

## Offline and speed

- [ ] **"Download this area for offline use"**: choose layers and a maximum zoom, see a size estimate before starting, download a few tiles at a time so UNH's server isn't overloaded, and keep downloads in separate storage that the 3,000-tile browsing cap doesn't trim.
  - Rough size for the Hampstead area, one layer: ~1,900 tiles up to zoom 18 (about 100–400 MB); each further zoom level is 4× more.
- [ ] **Stop each aerial at its real level of detail**: the 1962, 1974 and 2012 imagery is about 1 m per pixel, so zoom 17 shows all of it. Beyond that, enlarge those tiles instead of downloading new ones (Leaflet's `maxNativeZoom`). Fewer downloads, both browsing and for offline.
- [ ] **Offline fallback for Esri basemaps**: when offline and the saved basemap is an Esri one (which can't be stored), switch to an NH aerial automatically.

## Basemaps

- [ ] **Instant switching back to Esri basemaps**: keep the last Esri basemap running in the background. Costs memory, which matters most on phones.

## Sandbox and live site

Two repos, because each repo publishes one GitHub Pages site:

| | Repo | Address | Purpose |
|---|---|---|---|
| Sandbox | `hampsteadhistory-sandbox` (this one) | https://shamuswilkie.github.io/hampsteadhistory-sandbox/ | Where work happens; every push to `main` is published here |
| Live | `hampsteadhistory.com` (created, empty) | hampsteadhistory.com | Only changes when deliberately published |

"Publishing" = copying the sandbox's current files into the live repo (one commit per published version, so going back is easy).

- [ ] **Keep the sandbox out of search engines**: add `<meta name="robots" content="noindex">` to the sandbox's pages, and make sure publishing leaves it out of the live copy.
- [ ] **First publish**: copy the sandbox into the `hampsteadhistory.com` repo and turn on its GitHub Pages (Settings → Pages → Deploy from a branch → `main`, `/ (root)`).

## Live site: hampsteadhistory.com

The live site will be **hampsteadhistory.com** (already owned), served by GitHub Pages from the `hampsteadhistory.com` repo, so the planned addresses become e.g. `hampsteadhistory.com/lidar/`.

- [ ] **Connect the domain** (GitHub's guide: "Managing a custom domain for your GitHub Pages site"):
  - In the **`hampsteadhistory.com` repo**: **Settings → Pages → Custom domain**: enter `hampsteadhistory.com` (this adds a `CNAME` file to the repo; keep it). Optionally verify the domain first (Settings → Pages in your GitHub account) to prevent takeovers.
  - At the domain's DNS provider: four **A** records for `hampsteadhistory.com` → 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153 (and optionally the matching AAAA records), plus a **CNAME** for `www` → `shamuswilkie.github.io`. GitHub then redirects between `www` and the bare domain.
  - Once DNS works, tick **Enforce HTTPS** (needed for the offline storage and location button).
- [ ] **Restrict the Esri API key** to `hampsteadhistory.com` (and `www.`) in the ArcGIS developer settings.
- [ ] After the switch, settings and stored tiles start fresh on the new address (browsers keep them per site). The code uses relative paths, so nothing else needs changing.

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

## Gallery

- [ ] **Galleries on history pages**: a simple way to mark up a set of pictures in a page (e.g. links with `data-gallery`) that opens `assets/gallery/`.
- [ ] **Limit what the service worker stores of plan images**: viewed screen copies are kept like any site file, with no cap (tiles are capped at 3,000).
- [ ] **Deep zoom for the largest scans** (e.g. OpenSeadragon tiles), if the screen copies aren't detailed enough.

## Trails

- [ ] **Bring the West Road conservation trails into the shared code** (the data is in `app/data`; the old plans map drew them).
- [ ] **Fix the "Green" trail color**: the old code drew it in blue.
