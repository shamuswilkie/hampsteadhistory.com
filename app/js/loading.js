// Loading notice (bottom-left). index.html shows it as "Loading map…" while the
// page starts up; once the map is set up this hides it, and shows it again as
// "Loading imagery… 3 of 12 tiles" whenever basemap or LiDAR tiles are loading.
// The CSS fades it in after 0.3 s, so quick loads don't make it flicker.
//
// Covers tile layers (NH aerials, LiDAR, USGS imagery, USA Scanned Topo). The
// Esri basemaps draw with a different engine and aren't counted.

import { map } from "./map.js";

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
    text.textContent = c.total ? `Loading imagery… ${c.loaded} of ${c.total} tiles` : "Loading imagery…";
    indicator.hidden = false;
}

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
