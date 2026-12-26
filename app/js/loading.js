// Loading notice (bottom-left, in line with the lowest bottom-right buttons).
// boot.js shows it as "Loading map…" while the page starts up; once the map
// is set up this hides it, and shows it again as "Loading… 3/12" (tiles)
// whenever basemap or LiDAR tiles are loading.
// The CSS fades it in after 0.3 s, so quick loads don't make it flicker.
//
// Covers tile layers (NH aerials, LiDAR, the USGS topos). The
// Esri basemaps draw with a different engine and aren't counted.

import { map, bottomButtonsRow } from "./map.js";
import { gpsBadgeSpace } from "./gpsaccuracy.js";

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
    indicator.style.bottom = Math.round(window.innerHeight - row.bottom + gpsBadgeSpace()) + "px";   // Above the GPS accuracy, if it shows
    indicator.style.height = Math.round(row.bottom - row.top) + "px";
    indicator.style.maxWidth = Math.max(60, Math.round(row.left - 10 - 8)) + "px";
}

window.addEventListener("resize", function () { if (!indicator.hidden) place(); });
window.addEventListener("gpsbadgechange", function () { if (!indicator.hidden) place(); });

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
    markDown(server, turnedOff);
    const now = Date.now();
    if (lastSaid[server] && now - lastSaid[server] < 60000 && !turnedOff) return;
    lastSaid[server] = now;
    notice.textContent = `${server} isn't responding right now, so ` + (turnedOff
        ? `${ROW_NAMES[turnedOff]} can't be shown and ${turnedOff === "parcels" ? "were" : "was"} turned off. ` +
          (PROBES[server] ? `You'll be offered to turn ${turnedOff === "parcels" ? "them" : "it"} back on when it's back.` : `Try turning ${turnedOff === "parcels" ? "them" : "it"} on again later.`)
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
export function serverOf(layer) {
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

// ---------- A server that's down, until it answers again ----------
// The first sign that a server is down (one of its layers' tiles mostly
// failing, or its data not arriving) marks the whole server down, not just
// that layer: every layer drawn from it is marked in the basemap list and the
// panel (basemaps.js and panel.js, on the map's "servicestatus" event), with
// the ones whose tiles for the view on screen are stored in this browser
// (sw.js) marked as still showing (storedShare). A chip stays at the bottom
// while it's down. A small request every 2 minutes (and when the connection
// or the page comes back) asks whether it's back; when it is, the marks go and
// a note offers to turn back on the rows it switched off (LiDAR, Parcels, NH
// Walls: panel.js, on "featurerestore").
// Only the servers with a way to ask (PROBES) are followed like this.

const PROBES = {
    // Any answer at all will do (it sends none while down): its list of image services
    "NH GRANIT": "https://nhgeodata.unh.edu/image/rest/services/ImageServices?f=json"
};
const PROBE_EVERY_MS = 120000;
const ROW_LABELS = { lidar: "the LiDAR overlay", parcels: "Parcels", nhwalls: "NH Walls" };
const down = new Map();   // Server -> { off: [rows it switched off], timer }

export function serverDown(server) {
    return down.has(server);
}

export function serversDown() {
    return [...down.keys()];
}

function markDown(server, turnedOff) {
    if (!PROBES[server]) return;
    let d = down.get(server);
    if (!d) {
        d = { off: [], timer: setInterval(() => probe(server), PROBE_EVERY_MS) };
        down.set(server, d);
        showChip();
        map.fire("servicestatus", { server: server, down: true });
    }
    if (turnedOff && !d.off.includes(turnedOff)) d.off.push(turnedOff);
}

let probing = new Set();
async function probe(server) {
    if (!down.has(server) || probing.has(server)) return;
    probing.add(server);
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10000);
    try {
        // Not a tile (sw.js leaves it alone), never from a cache; "no-cors": an answer is all that's needed
        await fetch(PROBES[server] + "&_=" + Date.now(), { mode: "no-cors", cache: "no-store", signal: stop.signal });
    } catch (err) {
        return;   // Still not answering
    } finally {
        clearTimeout(timer);
        probing.delete(server);
    }
    back(server);
}
window.addEventListener("online", () => down.forEach((d, server) => probe(server)));
document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") down.forEach((d, server) => probe(server));
});

function back(server) {
    const d = down.get(server);
    if (!d) return;
    clearInterval(d.timer);
    down.delete(server);
    showChip();
    map.fire("servicestatus", { server: server, down: false });
    offerRestore(server, d.off);
}

// The chip while a server is down; a click explains
const chip = document.createElement("button");
chip.type = "button";
chip.className = "service-chip";
chip.hidden = true;
document.body.appendChild(chip);
chip.addEventListener("click", function () {
    const server = serversDown()[0];
    if (!server) return;
    showNote(`${server} isn't responding, so its layers (the NH aerials, LiDAR, the old USGS topos, Parcels and NH Walls) can't load. ` +
        `Places you've viewed before may still show from this browser's saved copies: the basemap list says which. Checking again every 2 minutes.`, 15000);
});
function showChip() {
    const servers = serversDown();
    chip.hidden = !servers.length;
    chip.textContent = servers.length ? `⚠ ${servers.join(", ")} down` : "";
    chip.title = servers.length ? "Click for what this means" : "";
}

function showNote(html, ms) {
    notice.innerHTML = html;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    if (ms) noticeTimer = setTimeout(function () { notice.hidden = true; }, ms);
}

// Back: offer to turn on again the rows it had switched off
function offerRestore(server, off) {
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    if (!off.length) {
        showNote(`${esc(server)} is back: its layers can be shown again.`, 8000);
        return;
    }
    const names = off.map(g => ROW_LABELS[g] || g);
    const list = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
    showNote(`${esc(server)} is back. Turn ${esc(list)} on again?` +
        `<span class="service-notice-buttons"><button type="button" data-restore="yes">Turn on</button><button type="button" data-restore="no">No thanks</button></span>`, 0);
    notice.dataset.restore = off.join(",");
}
notice.addEventListener("click", function (e) {
    const b = e.target.closest("[data-restore]");
    if (b && b.dataset.restore === "yes" && notice.dataset.restore) {
        map.fire("featurerestore", { groups: notice.dataset.restore.split(",") });
    }
    delete notice.dataset.restore;
}, true);

// How much of a tile layer's tiles for the view on screen are stored in this
// browser (sw.js keeps every NH GRANIT and USGS tile viewed): 0 to 1, or 0
// where there's no storage
const TILE_CACHE = "hh-tiles";   // As sw.js
export async function storedShare(layer) {
    if (!("caches" in window) || !(layer instanceof L.TileLayer)) return 0;
    const urls = viewTileUrls(layer);
    if (!urls.length) return 0;
    let cache;
    try { cache = await caches.open(TILE_CACHE); } catch (err) { return 0; }
    let n = 0;
    for (const url of urls) if (await cache.match(url).catch(() => null)) n++;
    return n / urls.length;
}

// The addresses of the tiles a tile layer would load for the view on screen
function viewTileUrls(layer) {
    const had = layer._map, hadZoom = layer._tileZoom;
    if (!had) layer._map = map;   // Its tile addresses need the map and the tiles' zoom (both put back below)
    try {
        const z = layer._clampZoom ? layer._clampZoom(Math.round(map.getZoom())) : Math.round(map.getZoom());
        if (!had) layer._tileZoom = z;
        const size = layer.getTileSize();
        const scale = map.getZoomScale(z, map.getZoom());
        const pixels = map.getPixelBounds();
        const min = pixels.min.multiplyBy(scale).unscaleBy(size).floor();
        const max = pixels.max.multiplyBy(scale).unscaleBy(size).ceil().subtract([1, 1]);
        const bounds = layer.options.bounds ? L.latLngBounds(layer.options.bounds) : null;
        const urls = [];
        for (let y = min.y; y <= max.y; y++) {
            for (let x = min.x; x <= max.x; x++) {
                const coords = L.point(x, y);
                coords.z = z;
                if (bounds && !bounds.intersects(layer._tileCoordsToBounds(coords))) continue;
                urls.push(new URL(layer.getTileUrl(coords), location.href).href);
            }
        }
        return urls.length > 60 ? [] : urls;   // Not for a huge view (zoomed far out)
    } catch (err) {
        return [];
    } finally {
        if (!had) { delete layer._map; layer._tileZoom = hadZoom; }
    }
}

export function setupLoadingIndicator() {
    map.eachLayer(watch);
    map.on("layeradd", function (e) { watch(e.layer); });
    update(); // Replace "Loading map…": hide it, or show tile progress
}
