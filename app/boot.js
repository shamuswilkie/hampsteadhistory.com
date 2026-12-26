// Shared start-up for every map page.
//
// A map page only needs to name its preset and include this file in <head>:
//
//     <html lang="en" data-preset="lidar">
//     <head>
//         <meta charset="utf-8">
//         <meta name="viewport" content="width=device-width, initial-scale=1">
//         <title>Hampstead History – LiDAR</title>
//         <script src="../app/boot.js?v=121"></script>
//     </head>
//     <body></body>
//     </html>
//
// (Use the right path to app/ for the page's folder; leave out data-preset for
// the full map.) This file then loads the map libraries, the styles, and the
// map code (app/js/main.js), and adds the map, its controls and the loading
// notice to the page. Presets are defined in app/js/presets.js.

(function () {

    // Bump this whenever any file in app/ changes, so browsers fetch the new copies.
    // Bump it in the pages' <script src="…/app/boot.js?v=…"> too (map/, lidar/,
    // plans/, edit/, landmarks/, photos/): browsers can keep an unversioned boot.js for hours
    const VERSION = "232";

    const app = new URL(".", document.currentScript.src).href; // This folder (…/app/)
    const site = new URL("../assets/", document.currentScript.src).href; // The site's shared parts (…/assets/)
    const v = "?v=" + VERSION;

    // Visitor counting (assets/count.js): counts only on the live site, never in the editor
    if (document.documentElement.dataset.preset !== "edit") {
        const counter = document.createElement("script");
        counter.src = site + "count.js" + v;
        counter.async = true;
        document.head.appendChild(counter);
    }

    // Map libraries, from CDNs (their addresses include their version numbers)
    const LIBRARY_STYLES = [
        { href: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", crossOrigin: "" },
        { href: "https://cdn.jsdelivr.net/npm/leaflet.locatecontrol@0.79.0/dist/L.Control.Locate.min.css" },
        { href: "https://cdnjs.cloudflare.com/ajax/libs/noUiSlider/15.7.1/nouislider.css" },
        { href: "https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css" }
    ];
    const LIBRARY_SCRIPTS = [ // Run in this order
        { src: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", crossOrigin: "" },
        { src: "https://unpkg.com/esri-leaflet@3.0.12/dist/esri-leaflet.js" },
        { src: "https://unpkg.com/esri-leaflet-vector@4.2.5/dist/esri-leaflet-vector.js" },
        { src: "https://cdn.jsdelivr.net/npm/leaflet.locatecontrol@0.79.0/dist/L.Control.Locate.min.js" },
        { src: "https://cdnjs.cloudflare.com/ajax/libs/noUiSlider/15.7.1/nouislider.min.js" },
        { src: "https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js" }   // Gathers the landmarks (landmarks.js)
    ];

    // The editing page (/edit/) also gets Leaflet-Geoman (drawing, editing and
    // snapping) and the editor itself (app/js/edit.js, app/css/edit.css)
    const editing = document.documentElement.dataset.preset === "edit";
    if (editing) {
        LIBRARY_STYLES.push({ href: "https://cdn.jsdelivr.net/npm/@geoman-io/leaflet-geoman-free@2.20.8/dist/leaflet-geoman.css" });
        LIBRARY_SCRIPTS.push({ src: "https://cdn.jsdelivr.net/npm/@geoman-io/leaflet-geoman-free@2.20.8/dist/leaflet-geoman.min.js" });
    }

    // Our own styles (app/css/) and code modules (app/js/)
    const APP_STYLES = ["base", "basemaps", "panel", "walls", "plans", "planoverlay", "markers", "landmarks", "photospots", "history", "loading", "share", "search", "pick", "tour", "browse"].concat(editing ? ["edit"] : []);
    const APP_MODULES = ["main", "presets", "settings", "utils", "map", "basemaps",
                         "lidar", "highlight", "walls", "plans", "planoverlay", "markers", "landmarks", "markdown", "history", "canvaslayer", "parcels", "nhwalls", "panel", "offline", "loading", "share", "search", "pick", "tour", "edit", "photopairs", "gifmaker", "gpsaccuracy", "photospots", "photocatalog", "catalogedit", "browse"];
    // Site-wide parts the map uses too (assets/), versioned the same way
    const SITE_STYLES = ["gallery/gallery", "contribute/contribute"];
    const SITE_MODULES = ["gallery/gallery", "gallery/compare", "contribute/contribute"];

    // The map, its controls and the loading notice
    const MARKUP = `
        <div id="map"></div>

        <!-- Gear button: shown only on phones/small screens, where it opens and closes the controls below -->
        <button type="button" id="settings-toggle" class="settings-toggle" aria-label="Map settings" aria-expanded="false" aria-controls="controls-stack">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path fill="currentColor" d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
            </svg>
        </button>

        <div id="controls-stack" class="controls-stack">
            <div id="slider" class="lidar-slider map-slider"></div>
            <div id="map-tools" class="lidar-toggle"></div>
        </div>

        <!-- Loading notice: "Loading map…" while starting up; app/js/loading.js then
             hides it, and shows it again ("Loading imagery…") whenever tiles load -->
        <div id="loading-indicator" class="loading-indicator" role="status" aria-live="polite">
            <span class="loading-spinner" aria-hidden="true"></span>
            <span class="loading-text">Loading map…</span>
        </div>
    `;


    function loaded(el) {
        return new Promise(function (resolve, reject) {
            el.onload = resolve;
            el.onerror = function () { reject(new Error("Couldn't load " + (el.src || el.href))); };
        });
    }

    function addStyle(href, crossOrigin) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        if (crossOrigin !== undefined) link.crossOrigin = crossOrigin;
        link.href = href;
        document.head.appendChild(link);
        return loaded(link);
    }

    function addScript(src, crossOrigin) {
        const script = document.createElement("script");
        if (crossOrigin !== undefined) script.crossOrigin = crossOrigin;
        script.async = false; // Run in the order added
        script.src = src;
        document.head.appendChild(script);
        return loaded(script);
    }

    // 1. Start loading the styles and libraries right away
    const styles = Promise.all(LIBRARY_STYLES.map(function (s) { return addStyle(s.href, s.crossOrigin); })
        .concat(APP_STYLES.map(function (name) { return addStyle(app + "css/" + name + ".css" + v); }))
        .concat(SITE_STYLES.map(function (name) { return addStyle(site + name + ".css" + v); })));
    const libraries = Promise.all(LIBRARY_SCRIPTS.map(function (s) { return addScript(s.src, s.crossOrigin); }));

    // 2. Import map: every module gets this VERSION, including when modules import each other
    const imports = {};
    APP_MODULES.forEach(function (name) {
        imports[app + "js/" + name + ".js"] = app + "js/" + name + ".js" + v;
    });
    SITE_MODULES.forEach(function (name) {
        imports[site + name + ".js"] = site + name + ".js" + v;
    });
    const importMap = document.createElement("script");
    importMap.type = "importmap";
    importMap.textContent = JSON.stringify({ imports: imports });
    document.head.appendChild(importMap);

    // 3. Once the page and styles are ready, add the map and controls (the
    //    "Loading map…" notice shows from here)
    const pageReady = new Promise(function (resolve) {
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", resolve);
        else resolve();
    });
    const markupAdded = Promise.all([pageReady, styles.catch(function () {})]).then(function () {
        document.body.insertAdjacentHTML("afterbegin", MARKUP);
    });

    // 4. Once the libraries have loaded too, start the map code
    Promise.all([markupAdded, libraries])
        .then(function () { return import(app + "js/main.js"); })
        .then(function () { if (editing) return import(app + "js/edit.js"); })
        .catch(function (err) {
            console.error(err);
            const text = document.querySelector("#loading-indicator .loading-text");
            // The offline helper (sw.js) may be what's stopping it: once per visit,
            // switch it off and try again without it (it starts again afterwards)
            const TRIED = "hampsteadHistory.retriedWithoutHelper";
            let tried = false;
            try { tried = sessionStorage.getItem(TRIED) === "1"; sessionStorage.setItem(TRIED, "1"); } catch (e) { tried = true; }
            if (!tried && navigator.serviceWorker && navigator.serviceWorker.controller) {
                if (text) text.textContent = "Trying again…";
                navigator.serviceWorker.getRegistrations()
                    .then(function (regs) { return Promise.all(regs.map(function (r) { return r.unregister(); })); })
                    .catch(function () {})
                    .then(function () { location.reload(); });
                return;
            }
            if (text) {
                text.textContent = "The map couldn't load. Check your connection and reload the page.";
                // The reason, small, for reporting the problem
                const detail = document.createElement("div");
                detail.className = "loading-error-detail";
                detail.style.cssText = "font-size:11px;color:#666;margin-top:4px;max-width:70vw;white-space:normal;user-select:text;";
                detail.textContent = String(err && (err.stack || err.message) || err).split("\n").slice(0, 3).join(" | ");
                text.appendChild(detail);
            }
        });
})();
