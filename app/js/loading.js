// Loading notice (bottom-left, in line with the lowest bottom-right buttons).
// boot.js shows it as "Loading map…" while the page starts up; once the map
// is set up this hides it, and shows it again as "Loading… 3/12" (tiles)
// whenever basemap or LiDAR tiles are loading.
// The CSS fades it in after 0.3 s, so quick loads don't make it flicker.
//
// Covers tile layers (NH aerials, LiDAR, the USGS topos). The
// Esri basemaps draw with a different engine and aren't counted.

import { map, bottomButtonsRow } from "./map.js";

const indicator = document.getElementById("loading-indicator");
const text = indicator.querySelector(".loading-text");
const loadingLayers = new Set(); // Tile layers that are currently loading
let dataLoads = 0;               // Data requests in progress (parcels, NH walls: fetchWithin)

// Tiles loaded so far, out of all tiles requested, across the loading layers
function tileCounts() {
    let total = 0, loaded = 0;
    loadingLayers.forEach(function (layer) {
        Object.values(layer._tiles || {}).forEach(function (tile) {
            total++;
            if (tile.loaded) loaded++;
        });
    });
    return { total: total, loaded: loaded };
}

function update() {
    if (loadingLayers.size === 0 && dataLoads === 0) {
        indicator.hidden = true;
        return;
    }
    const c = tileCounts();
    // The word gives way (CSS) before the count does, on a narrow screen
    text.innerHTML = c.total ? `<span class="loading-word">Loading</span><span class="loading-count">${c.loaded}/${c.total}</span>` :
        `<span class="loading-word">Loading…</span>`;
    indicator.hidden = false;
    place();
}

// Same height and height on the screen as the lowest row of the bottom-right
// buttons, and kept clear of them on the left
function place() {
    const row = bottomButtonsRow();
    if (!row) return;
    indicator.style.bottom = Math.round(window.innerHeight - row.bottom) + "px";
    indicator.style.height = Math.round(row.bottom - row.top) + "px";
    indicator.style.maxWidth = Math.max(60, Math.round(row.left - 10 - 8)) + "px";
}

window.addEventListener("resize", function () { if (!indicator.hidden) place(); });

// ---------- A data server not answering ----------
// A note above the loading notice for a few seconds, naming the server, so a
// blank layer isn't a mystery (e.g. NH GRANIT down: its aerials, LiDAR, topos,
// parcels and NH walls can't be shown). Said at most once a minute per server.
const notice = document.createElement("div");
notice.className = "service-notice";
notice.hidden = true;
notice.setAttribute("role", "status");
document.body.appendChild(notice);
let noticeTimer = null;
const lastSaid = {};

// fetch() for map data: shows "Loading…" while it waits (only noticed if it's
// slow: the notice fades in after 0.3 s), and gives up after `seconds` (a
// down server may never answer at all)
// `cancel`: an AbortSignal for stopping it early (e.g. the layer turned off)
export function fetchWithin(url, seconds, cancel) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), seconds * 1000);
    if (cancel) {
        if (cancel.aborted) stop.abort();
        else cancel.addEventListener("abort", () => stop.abort());
    }
    dataLoads++;
    update();
    return fetch(url, { signal: stop.signal }).finally(function () {
        clearTimeout(timer);
        dataLoads--;
        update();
    });
}

// turnedOff: the panel row ("lidar", "parcels", "nhwalls") to switch off,
// since it can't be shown; panel.js does it on the map's "featureoff" event
const ROW_NAMES = { lidar: "the LiDAR overlay", parcels: "Parcels", nhwalls: "NH Walls" };
export function serviceProblem(server, turnedOff) {
    if (turnedOff) map.fire("featureoff", { group: turnedOff });
    const now = Date.now();
    if (lastSaid[server] && now - lastSaid[server] < 60000 && !turnedOff) return;
    lastSaid[server] = now;
    notice.textContent = `${server} isn't responding right now, so ` + (turnedOff
        ? `${ROW_NAMES[turnedOff]} can't be shown and ${turnedOff === "parcels" ? "were" : "was"} turned off. Try turning it on again later.`
        : "some of its map layers can't be shown. Please try again later.");
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () { notice.hidden = true; }, 12000);
}
notice.addEventListener("click", function () { notice.hidden = true; });

// An old map taking long to bend to its pins (not a server problem)
function slowFit() {
    notice.textContent = "Still fitting the old map to its pins. It will appear when that's done.";
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () { notice.hidden = true; }, 8000);
}

// Whose server a tile layer's tiles come from
function serverOf(layer) {
    const url = layer._url || layer._fileUrl || (layer.options && layer.options.url) || "";
    if (/nhgeodata\.unh\.edu/.test(url)) return "NH GRANIT";
    if (/hgl\.harvard\.edu/.test(url)) return "Harvard's map library";
    if (/arcgis/.test(url)) return "Esri";
    if (/oldmapsonline\.org/.test(url)) return "Old Maps Online";
    return "A map server";
}

// A layer that couldn't load: the LiDAR overlay is turned off; a basemap stays
function failedLoad(layer) {
    serviceProblem(serverOf(layer), layer.options && layer.options.pane === "lidar" ? "lidar" : null);
}

function watch(layer) {
    if (!(layer instanceof L.GridLayer) || layer._loadingWatched) return;
    layer._loadingWatched = true;

    // Most of a load's tiles failing: the server's likely down
    // A down server may not answer at all: still mostly waiting after 20 s
    // counts as down too
    let failed = 0, done = 0, waitTimer = null;
    layer.on("loading", function () {
        failed = done = 0;
        loadingLayers.add(layer);
        update();
        clearTimeout(waitTimer);
        waitTimer = setTimeout(function () {
            const tiles = Object.values(layer._tiles || {});
            const loaded = tiles.filter(t => t.loaded).length;
            if (!(layer._map && layer.isLoading() && loaded < tiles.length / 2)) return;
            // An old map bent by its pins: if it's not waiting on its server,
            // it's still working out the bending, which is no server problem
            if (layer.isFetching && !layer.isFetching()) slowFit();
            else failedLoad(layer);
        }, 20000);
    });
    layer.on("load remove", function () { clearTimeout(waitTimer); });
    layer.on("tileload", function () { done++; update(); });
    layer.on("tileerror", function () { failed++; done++; update(); });
    layer.on("load", function () {
        if (failed && failed >= done / 2) failedLoad(layer);
    });
    layer.on("load remove", function () { loadingLayers.delete(layer); update(); });

    // Already loading (e.g. the basemap, added before this file ran)
    if (layer._map && layer.isLoading()) {
        loadingLayers.add(layer);
        update();
    }
}

export function setupLoadingIndicator() {
    map.eachLayer(watch);
    map.on("layeradd", function (e) { watch(e.layer); });
    update(); // Replace "Loading map…": hide it, or show tile progress
}
