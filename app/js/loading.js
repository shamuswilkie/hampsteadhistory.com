// Loading notice (bottom-left, in line with the lowest bottom-right buttons).
// boot.js shows it as "Loading map…" while the page starts up; once the map
// is set up this hides it, and shows it again as "Loading… 3/12" (tiles)
// whenever basemap or LiDAR tiles are loading.
// The CSS fades it in after 0.3 s, so quick loads don't make it flicker.
//
// Covers tile layers (NH aerials, LiDAR, USGS imagery, USA Scanned Topo). The
// Esri basemaps draw with a different engine and aren't counted.

import { map, bottomButtonsRow } from "./map.js";

const indicator = document.getElementById("loading-indicator");
const text = indicator.querySelector(".loading-text");
const loadingLayers = new Set(); // Tile layers that are currently loading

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
    if (loadingLayers.size === 0) {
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

function watch(layer) {
    if (!(layer instanceof L.GridLayer) || layer._loadingWatched) return;
    layer._loadingWatched = true;

    layer.on("loading", function () { loadingLayers.add(layer); update(); });
    layer.on("tileload tileerror", update);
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
