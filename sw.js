// Service worker: keeps map tiles and the site's own files in the browser, so
// places you've already viewed load instantly and work offline.
//
// What it keeps:
//   - Tiles: NH GRANIT aerials, LiDAR and old topo maps, and USGS imagery. Every tile you view
//     is stored and then always served from storage (whatever the server's
//     caching headers say), up to MAX_TILES; the oldest are removed first.
//   - The site's own files (page, code, styles, data): always fetched fresh when
//     online (checked with the server past the browser's own short-term cache,
//     so a refresh shows a new version right away), and the stored copy is
//     used when offline.
//   - The map libraries from the CDNs (Leaflet etc.): their addresses include
//     version numbers, so a stored copy is always correct.
// Not kept: Esri basemaps (ArcGIS Imagery, Topo, Gray, OpenStreetMaps, USA
// Scanned Topo). Esri's terms don't allow storing their tiles for offline use,
// so these are left to the browser as normal and only work online.
//
// js/offline.js registers this file and sends it the list of what the page has
// already loaded, so the first visit is stored too.

const VERSION = "2";                    // Bump to replace all stored site files
const APP_CACHE = "hh-app-v" + VERSION; // The site's files and the map libraries
const TILE_CACHE = "hh-tiles";          // Tiles; kept when VERSION changes
const MAX_TILES = 3000;                 // Roughly 150-400 MB, depending on the layers

// Storing is never allowed to stop a page from getting what it asked for: if
// the browser refuses (storage full, or broken), the download is still used,
// and the tile storage is cut back.
async function store(cacheName, key, response) {
    try {
        const cache = await caches.open(cacheName);
        await cache.put(key, response);
        return true;
    } catch (err) {
        trimTiles(MAX_TILES / 4);
        return false;
    }
}

// Requests for map tiles that may be stored
function isTile(url) {
    return (url.hostname === "nhgeodata.unh.edu" &&
            (url.pathname.endsWith("/exportImage") || url.pathname.endsWith("/NHHistoricDRGs/MapServer/export"))) ||
           url.hostname === "basemap.nationalmap.gov";
}

// Map libraries; their addresses include version numbers
const LIBRARY_HOSTS = ["unpkg.com", "cdn.jsdelivr.net", "cdnjs.cloudflare.com"];

function isLibrary(url) {
    return LIBRARY_HOSTS.includes(url.hostname);
}

function isOwnFile(url) {
    return url.origin === self.location.origin;
}


// ---------- Install / activate ----------

self.addEventListener("install", function () {
    self.skipWaiting(); // Start using a new version of this file right away
});

self.addEventListener("activate", function (event) {
    event.waitUntil((async function () {
        // Remove site files stored by older versions (tiles are kept)
        for (const name of await caches.keys()) {
            if (name.startsWith("hh-app-") && name !== APP_CACHE) await caches.delete(name);
        }
        await self.clients.claim(); // Take over pages that are already open
    })());
});


// ---------- Handling requests ----------

self.addEventListener("fetch", function (event) {
    const request = event.request;
    if (request.method !== "GET") return;

    const url = new URL(request.url);
    if (isTile(url)) {
        event.respondWith(tileFromStorageFirst(request));
    } else if (isOwnFile(url)) {
        event.respondWith(ownFileFromNetworkFirst(request));
    } else if (isLibrary(url)) {
        event.respondWith(libraryFromStorageFirst(request));
    }
    // Anything else (Esri basemaps, fonts, etc.) is left to the browser as normal
});

// Tiles: use the stored copy if there is one; otherwise download and store it
async function tileFromStorageFirst(request) {
    const stored = await caches.match(request.url, { cacheName: TILE_CACHE }).catch(() => null);
    if (stored) return stored;

    let response;
    try {
        // Ask for a readable (CORS) copy: it can be stored at its real size
        response = await fetch(request.url, { mode: "cors", credentials: "omit" });
    } catch (err) {
        // Offline, or the server refused; let the browser try as it normally would
        return fetch(request);
    }
    if (response.ok && await store(TILE_CACHE, request.url, response.clone())) tileStored();
    return response;
}

// The site's own files: download fresh when online, use the stored copy offline
async function ownFileFromNetworkFirst(request) {
    const key = storageKey(request);
    try {
        // Past the browser's short-term cache (the server's answer is "not
        // changed" when it hasn't). Pages themselves are fetched as asked:
        // their requests can't be altered, and redirects must stay theirs.
        const fresh = request.mode === "navigate" ? request : new Request(request, { cache: "no-cache" });
        const response = await fetch(fresh);
        if (response.ok && await store(APP_CACHE, key, response.clone())) ownFileStored();
        return response;
    } catch (err) {
        // Offline: the stored copy; for the page itself, also try the site's main address
        try {
            const cache = await caches.open(APP_CACHE);
            const stored = await cache.match(key) ||
                (request.mode === "navigate" && await cache.match(new URL("./", self.registration.scope).href));
            if (stored) return stored;
        } catch (err2) { /* Storage not readable */ }
        return fetch(request);   // Not stored: let the browser try as it normally would
    }
}

// Map libraries: use the stored copy if there is one; otherwise download and store it
async function libraryFromStorageFirst(request) {
    const stored = await caches.match(request.url, { cacheName: APP_CACHE }).catch(() => null);
    if (stored) return stored;

    let response;
    try {
        // A readable (CORS) copy; the CDNs allow this
        response = await fetch(request.url, { mode: "cors", credentials: "omit" });
    } catch (err) {
        return fetch(request);
    }
    if (response.ok) await store(APP_CACHE, request.url, response.clone());
    return response;
}

// The page itself is stored under one key, whatever is after the "?" in its
// address, so it opens offline from any link to it
function storageKey(request) {
    if (request.mode === "navigate") {
        const url = new URL(request.url);
        return url.origin + url.pathname;
    }
    return request.url;
}


// ---------- Keeping the tile storage under MAX_TILES ----------

// Checked every 50 new tiles (and after each first-visit batch), so storage can
// briefly run up to about 50 tiles over MAX_TILES
let tilesSinceCheck = 0;
let trimming = Promise.resolve();

function tileStored() {
    tilesSinceCheck++;
    if (tilesSinceCheck >= 50) trimTiles();
}

// Remove the oldest tiles beyond `keep` (MAX_TILES unless given); one clean-up at a time
function trimTiles(keep) {
    tilesSinceCheck = 0;
    const limit = keep === undefined ? MAX_TILES : keep;
    trimming = trimming.then(async function () {
        const cache = await caches.open(TILE_CACHE);
        const keys = await cache.keys(); // Oldest first
        const extra = keys.length - limit;
        for (let i = 0; i < extra; i++) await cache.delete(keys[i]);
    }).catch(function () {});
    return trimming;
}


// ---------- Removing old copies of the site's files ----------
// Each version of the site asks for its files with a new ?v=, so older
// copies pile up: keep only the newest copy of each file.

let ownSinceCheck = 0;

function ownFileStored() {
    if (++ownSinceCheck >= 40) trimOldVersions();
}

function trimOldVersions() {
    ownSinceCheck = 0;
    trimming = trimming.then(async function () {
        const cache = await caches.open(APP_CACHE);
        const keys = await cache.keys();   // Oldest first
        const newest = new Map();          // File (without ?v=) -> its newest key
        keys.forEach(function (request) {
            const url = new URL(request.url);
            if (url.origin !== self.location.origin || !url.searchParams.has("v")) return;
            newest.set(url.pathname, request.url);
        });
        for (const request of keys) {
            const url = new URL(request.url);
            if (url.origin !== self.location.origin || !url.searchParams.has("v")) continue;
            if (newest.get(url.pathname) !== request.url) await cache.delete(request);
        }
    }).catch(function () {});
    return trimming;
}


// ---------- Storing what the page loaded before this file took over ----------

// js/offline.js sends the addresses of everything the page has loaded so far,
// so the first visit is stored even though it happened before this file was running.
self.addEventListener("message", function (event) {
    if (!event.data || event.data.type !== "store" || !Array.isArray(event.data.urls)) return;
    event.waitUntil(storeAll(event.data.urls, event.data.page));
});

async function storeAll(urls, page) {
    const requests = urls.map(function (u) { return new Request(u); });
    if (page) requests.push(new Request(page, { mode: "same-origin" }));

    // Store up to 6 at a time (the same number of downloads a browser runs at once per server)
    const queue = requests.slice();
    async function worker() {
        while (queue.length) await storeOne(queue.shift(), page);
    }
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
    await trimTiles();
    await trimOldVersions();
}

async function storeOne(request, page) {
    const url = new URL(request.url);
    try {
        if (isTile(url)) {
            await tileFromStorageFirst(request);
        } else if (isLibrary(url)) {
            await libraryFromStorageFirst(request);
        } else if (isOwnFile(url)) {
            const cache = await caches.open(APP_CACHE);
            const key = request.url === page ? url.origin + url.pathname : request.url;
            if (!(await cache.match(key))) {
                const response = await fetch(request);
                if (response.ok) await store(APP_CACHE, key, response);
            }
        }
    } catch (err) {
        // Skip anything that can't be fetched right now
    }
}
