// The browser: a panel down the left side of /photos/ and /landmarks/ for
// finding photos or landmarks by subject rather than by place.
//
//   /photos/:    every photo, grouped by folder, decade, type or source
//                (photocatalog.js); open a group for its thumbnails, click
//                one for the gallery
//   /landmarks/: every landmark, grouped by type, era or whether it's still
//                standing; click one for its history and photos (side by side)
//
// Three views (the buttons at the top of the panel, remembered):
//   Browse        the panel and the gallery (and history), without the map
//   Browse + map  the panel, then the map, then the gallery; the photo or
//                 landmark showing is shown on the map, and clicking the map
//                 shows things in the panels as usual
//   Map           the map alone (the Browse button over the map brings the panel back)
// Phones: the panel over the whole page, or the map.
//
// In the gallery, the arrows go on past the last photo (or landmark) of a
// group into the next group, and back.
//
// The search box at the top of the panel narrows the list and marks the
// matches on the map (search.js setSearchText), in place of the map's own
// search button. "Show only Then & Now images" lists just the photos with a
// pair; their thumbnails carry a half-filled circle.

import { map } from "./map.js";
import { openGallery, galleryKey } from "../../assets/gallery/gallery.js";
import { openContribute } from "../../assets/contribute/contribute.js";
import { loadCatalog, onCatalogChange, catalogPhotos, photoDetails, photoTitle, folderOf, folderInfo, orderedFolders,
         decadeOf, yearSortKey, photoMatches } from "./photocatalog.js";
import { landmarkGalleryItem, landmarkPhotoUrls, allLandmarks, landmarkType, landmarkYears, browseLandmark,
         chosenLandmarkId, yearOf, TYPES, landmarkPhotos } from "./landmarks.js";
import { photoSpotsWithPhotos, setBrowsedPhoto } from "./photospots.js";
import { setSearchText, currentSearch } from "./search.js";
import { historyOpenId } from "./history.js";
import { smallScreen } from "./utils.js";
import { preset, presetName } from "./presets.js";

const VIEW_KEY = "hampsteadHistory.browse.";   // + page (preset): { view, group, open: [...] }

const GROUPS = {
    photos: [
        { key: "folder", label: "Folder", next: "Next folder", prev: "Previous folder" },
        { key: "decade", label: "Decade", next: "Next decade", prev: "Previous decade" },
        { key: "type", label: "Type", next: "Next type", prev: "Previous type" },
        { key: "source", label: "Source", next: "Next source", prev: "Previous source" },
        { key: "publisher", label: "Publisher", next: "Next publisher", prev: "Previous publisher" }
    ],
    landmarks: [
        { key: "type", label: "Type", next: "Next type", prev: "Previous type" },
        { key: "era", label: "Era", next: "Next era", prev: "Previous era" },
        { key: "status", label: "Status", next: "Next", prev: "Previous" }
    ]
};

const ICON = paths => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
    browse: ICON('<path d="M4 6h16M4 12h16M4 18h10"/>'),
    close: ICON('<path d="M18 6L6 18"/><path d="M6 6l12 12"/>'),
    chevron: ICON('<path d="M9 6l6 6-6 6"/>'),
    search: ICON('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
    pair: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>'
};

let kind = null;          // "photos" or "landmarks"
let prefs = null;
let panel = null, stage = null, mapButton = null;
let photoSizes = {};      // Photos.json's photos folder
let cameraOrder = new Map();   // Photo -> [its camera's place in the route, its place on the camera]

// The order photos are listed in, within a group: camera by camera, the cameras
// in the "Whole town" route's order (tools/build_routes.py: each one near the
// last, so stepping through doesn't send the map back and forth), each camera's
// photos in its own order (the editor's sorter). Photos on no camera come after.
function orderByCamera(cameras, routes) {
    const route = ((routes && routes.routes) || []).find(r => r.id === "town") || { cameras: [] };
    const rank = new Map(route.cameras.map((id, i) => [id, i]));
    const feats = ((cameras && cameras.features) || []).map(f => f.properties || {})
        .sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 1e6 + Number(a.id || 0)) - (rank.has(b.id) ? rank.get(b.id) : 1e6 + Number(b.id || 0)));
    const out = new Map();
    feats.forEach(function (p, i) {
        String(p.Photos || "").split(/[;,]/).map(x => x.trim()).filter(Boolean).forEach(function (file, j) {
            if (!out.has(file)) out.set(file, [i, j]);   // On two cameras: with the first one in the route
        });
    });
    return out;
}

function byCameraThenYear(a, b) {
    const ca = cameraOrder.get(a), cb = cameraOrder.get(b);
    if (ca && cb) return ca[0] - cb[0] || ca[1] - cb[1];
    if (ca || cb) return ca ? -1 : 1;
    return yearSortKey(photoDetails(a).year) - yearSortKey(photoDetails(b).year) || photoTitle(a).localeCompare(photoTitle(b));
}
let groups = [];          // [{ key, name, items: [path or props], note }]
let current = null;       // { group, index } of the photo or landmark showing
let query = "";
let pairsOnly = false;    // "Show only Then & Now images"

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// Each page its own (/photos/ starts on the map, /catalog/ in the browser: preset browseView)
function readPrefs() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(VIEW_KEY + presetName)); } catch (err) { p = null; }
    return Object.assign({ view: preset.browseView || "map", group: GROUPS[kind][0].key, open: [] }, p || {});
}

function savePrefs() {
    try { localStorage.setItem(VIEW_KEY + presetName, JSON.stringify(prefs)); } catch (err) { /* Just for now */ }
}

export function setupBrowse(which) {
    kind = which;
    document.body.classList.add("browse-" + kind);
    prefs = readPrefs();
    build();
    if (kind === "photos") {
        Promise.all([
            fetch(new URL("../data/Photos.json", import.meta.url)).then(r => r.json()).catch(() => ({})),
            loadCatalog(),
            fetch(new URL("../data/PhotoLocations.geojson", import.meta.url)).then(r => r.json()).catch(() => ({})),
            fetch(new URL("../data/Routes.json", import.meta.url)).then(r => r.json()).catch(() => ({}))
        ]).then(function ([index, , cameras, routes]) {
            photoSizes = (index.folders && index.folders.photos) || {};
            cameraOrder = orderByCamera(cameras, routes);
            regroup();
        });
        onCatalogChange(regroup);
    } else {
        map.on("landmarkschange", regroup);
        map.on("landmarkchosen", function () { markCurrent(); });
    }
    window.addEventListener("galleryitem", onGalleryItem);
    window.addEventListener("gallerychange", placeStage);
    map.on("historychange", placeStage);
    smallScreen.addEventListener("change", () => setView(prefs.view, true));
    setView(prefs.view, true);
}

// ---------- The panel ----------

function build() {
    panel = document.createElement("aside");
    panel.className = "browse-panel";
    panel.setAttribute("aria-label", kind === "photos" ? "Browse photos" : "Browse landmarks");
    panel.innerHTML = `
        <div class="browse-head">
            <b class="browse-title">${kind === "photos" ? "Photos" : "Landmarks"}</b>
            <div class="browse-views" role="group" aria-label="View">
                <button type="button" data-view="browse">Browse</button>
                <button type="button" data-view="both">Browse + map</button>
                <button type="button" data-view="map">Map</button>
            </div>
        </div>
        <label class="browse-search">${ICONS.search}<span class="browse-sr">Search</span>
            <input type="search" placeholder="${kind === "photos" ? "Search photos: places, years, sources…" : "Search landmarks…"}">
        </label>
        <div class="browse-group">
            <span>Group by</span>
            <div class="browse-groups" role="group" aria-label="Group by">
                ${GROUPS[kind].map(g => `<button type="button" data-group="${g.key}">${g.label}</button>`).join("")}
            </div>
            <select class="browse-group-select" aria-label="Group by">
                ${GROUPS[kind].map(g => `<option value="${g.key}">${g.label}</option>`).join("")}
            </select>
        </div>
        <label class="browse-pairs"><input type="checkbox"> Show only Then &amp; Now images</label>
        ${kind === "photos" ? `<button type="button" class="browse-contribute" title="Send us an old photo or postcard of Hampstead">＋ Contribute a photo or postcard</button>` : ""}
        <div class="browse-list"></div>
        <div class="browse-foot"></div>
        <div class="browse-resize" role="separator" aria-orientation="vertical" aria-label="Resize the browser"
            title="Drag to make the browser wider or narrower (double-click: back to its usual width)"></div>`;
    document.body.appendChild(panel);
    L.DomEvent.disableClickPropagation(panel);
    L.DomEvent.disableScrollPropagation(panel);

    // Where the map would be, in the Browse view: the gallery fills it, or this says what to do
    stage = document.createElement("div");
    stage.className = "browse-stage";
    stage.innerHTML = `<p></p>`;
    document.body.appendChild(stage);

    // Over the map, in the Map view: brings the panel back
    const Control = L.Control.extend({
        options: { position: "topleft" },
        onAdd: function () {
            const div = L.DomUtil.create("div", "leaflet-bar browse-map-button");
            div.innerHTML = `<a href="#" role="button" title="Browse ${kind}" aria-label="Browse ${kind}">${ICONS.browse}<span>Browse</span></a>`;
            L.DomEvent.disableClickPropagation(div);
            div.querySelector("a").addEventListener("click", function (e) {
                e.preventDefault();
                setView(smallScreen.matches ? "browse" : (prefs.lastPanelView || "both"));
            });
            return div;
        }
    });
    mapButton = new Control().addTo(map);

    // "Contribute a photo or postcard": the site's Contribute form
    panel.querySelector(".browse-contribute")?.addEventListener("click", () => openContribute({ kind: "photo" }));

    const input = panel.querySelector(".browse-search input");
    let timer = null;
    input.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
            query = input.value.trim();
            setSearchText(query);   // Marks the matches on the map too
            regroup();
        }, 200);
    });
    query = currentSearch() || "";
    input.value = query;

    panel.querySelector(".browse-pairs input").addEventListener("change", function (e) {
        pairsOnly = e.target.checked;
        regroup();
    });

    panel.querySelector(".browse-group-select").addEventListener("change", function (e) { chooseGroup(e.target.value); });
    document.documentElement.style.setProperty("--browse-width", Math.min(prefs.width || USUAL_WIDTH, maxWidth()) + "px");
    setupResize();

    panel.addEventListener("click", function (e) {
        const view = e.target.closest("[data-view]");
        if (view) { setView(view.dataset.view); return; }
        const g = e.target.closest("[data-group]");
        if (g) { chooseGroup(g.dataset.group); return; }
        const head = e.target.closest(".browse-cat-head");
        if (head) { toggleGroup(head.dataset.cat); return; }
        const item = e.target.closest("[data-item]");
        if (item) {
            const gi = groups.findIndex(x => x.key === item.closest(".browse-cat").dataset.cat);
            openItem(gi, Number(item.dataset.item));
        }
    });
}

function chooseGroup(key) {
    prefs.group = key;
    savePrefs();
    regroup();
    // The gallery follows: the first group's first photo (else it shows a group no longer listed)
    // (Not on phones, where the gallery would cover the browser)
    if (kind === "photos" && groups.length && prefs.view !== "map" && !smallScreen.matches && galleryKey()) openItem(0, 0);
    panel.querySelector(".browse-list").scrollTop = 0;
}

// "Group by": its buttons when they fit across the panel, else a drop-down list
function fitGroups() {
    if (!panel || panel.hidden) return;
    panel.classList.remove("browse-groups-compact");
    const row = panel.querySelector(".browse-groups");
    if (row.scrollWidth > row.clientWidth + 1) panel.classList.add("browse-groups-compact");
}

// The panel's width: dragged at its right edge, kept for next time (wide screens only)
const MIN_WIDTH = 260, USUAL_WIDTH = 320;
function maxWidth() { return Math.max(MIN_WIDTH, Math.min(900, Math.round(window.innerWidth * 0.6))); }
function applyWidth(w, settle) {
    w = Math.round(Math.min(maxWidth(), Math.max(MIN_WIDTH, w || USUAL_WIDTH)));
    document.documentElement.style.setProperty("--browse-width", w + "px");
    if (!panel.hidden && !smallScreen.matches) document.documentElement.style.setProperty("--browse-dock", panel.offsetWidth + "px");
    fitGroups();
    if (settle) {
        placeStage();
        map.invalidateSize({ pan: false });
        window.dispatchEvent(new Event("resize"));
    }
    return w;
}
function setupResize() {
    const grip = panel.querySelector(".browse-resize");
    let frame = 0;
    grip.addEventListener("pointerdown", function (e) {
        if (smallScreen.matches || e.button !== 0) return;
        e.preventDefault();
        grip.setPointerCapture(e.pointerId);
        document.body.classList.add("browse-resizing");
        const move = function (ev) {
            const x = ev.clientX;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(function () { prefs.width = applyWidth(x); window.dispatchEvent(new Event("resize")); });
        };
        const up = function () {
            grip.removeEventListener("pointermove", move);
            grip.removeEventListener("pointerup", up);
            grip.removeEventListener("pointercancel", up);
            document.body.classList.remove("browse-resizing");
            cancelAnimationFrame(frame);
            savePrefs();
            applyWidth(prefs.width, true);
        };
        grip.addEventListener("pointermove", move);
        grip.addEventListener("pointerup", up);
        grip.addEventListener("pointercancel", up);
    });
    grip.addEventListener("dblclick", function () {
        prefs.width = USUAL_WIDTH;
        savePrefs();
        applyWidth(USUAL_WIDTH, true);
    });
    window.addEventListener("resize", function () {
        if (document.body.classList.contains("browse-resizing")) return;
        const w = Math.min(prefs.width || USUAL_WIDTH, maxWidth());
        document.documentElement.style.setProperty("--browse-width", w + "px");
        fitGroups();
    });
}

function setView(view, quiet) {
    if (smallScreen.matches && view === "both") view = "browse";
    prefs.view = view;
    if (view !== "map") prefs.lastPanelView = view;
    savePrefs();
    const open = view !== "map";
    panel.hidden = !open;
    document.body.classList.toggle("browse-open", open);
    document.body.classList.toggle("browse-docked", open && !smallScreen.matches);
    document.body.classList.toggle("browse-nomap", view === "browse" && !smallScreen.matches);
    document.documentElement.style.setProperty("--browse-dock", open && !smallScreen.matches ? panel.offsetWidth + "px" : "0px");
    panel.querySelectorAll("[data-view]").forEach(b => b.classList.toggle("on", b.dataset.view === view));
    panel.querySelector('[data-view="both"]').hidden = smallScreen.matches;
    panel.querySelector(".browse-pairs").hidden = kind !== "photos";
    mapButton.getContainer().style.display = open && !smallScreen.matches ? "none" : "";
    // The browser's search box stands in for the map's search while it's beside the map
    const search = document.querySelector(".search-control");
    if (search) search.classList.toggle("browse-hidden", open && !smallScreen.matches);
    if (!quiet || open) regroup();
    fitGroups();
    placeStage();
    map.invalidateSize({ pan: false });
    window.dispatchEvent(new Event("resize"));
    if (view === "both" && current) showCurrentOnMap();
}

// The Browse view's empty space, where the map isn't: a note until something's open
function placeStage() {
    const nomap = document.body.classList.contains("browse-nomap");
    stage.hidden = !nomap;
    if (!nomap) return;
    const p = stage.querySelector("p");
    p.textContent = kind === "photos" ? "Choose a photo on the left to see it here." :
        (historyOpenId() != null ? "No photos for this landmark yet." : "Choose a landmark on the left to read about it and see its photos.");
}

// ---------- Groups ----------

// Whether a photo has a Then & Now pair (photopairs.js)
function hasPair(p) {
    return Boolean(landmarkGalleryItem(p).compare);
}

function photoGroups() {
    const photos = catalogPhotos(Object.keys(photoSizes)).filter(p => photoMatches(p, query) && (!pairsOnly || hasPair(p)));
    const by = {};
    const add = (k, p) => (by[k] = by[k] || []).push(p);
    photos.forEach(function (p) {
        const d = photoDetails(p);
        if (prefs.group === "folder") add(folderOf(p), p);
        else if (prefs.group === "decade") add(decadeOf(d.year) || "~", p);
        else if (prefs.group === "type") add(d.type || "~", p);
        else if (prefs.group === "publisher") add(d.publisher || "~", p);
        else add(d.source || "~", p);
    });
    let keys = Object.keys(by);
    if (prefs.group === "folder") keys = orderedFolders(keys);
    else keys.sort((a, b) => (a === "~") - (b === "~") || a.localeCompare(b, undefined, { numeric: true }));
    const unknown = { decade: "Date not known", type: "Type not known", source: "Source not known", publisher: "Publisher not known" };
    return keys.map(function (k) {
        const items = by[k].sort(byCameraThenYear);
        const info = prefs.group === "folder" ? folderInfo(k) : null;
        return { key: k, name: info ? info.name : k === "~" ? unknown[prefs.group] : k, items: items,
                 note: info ? info.description : "", cover: info && info.cover && items.includes(info.cover) ? info.cover : items[0] };
    });
}

function eraOf(props) {
    const y = yearOf(props.Built);
    return y ? Math.floor(y / 100) * 100 + "s" : "~";
}

function landmarkGroups() {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const list = allLandmarks().filter(function (p) {
        if (p.Test) return false;
        const text = [p.Name, landmarkType(p).label, p.Address, p.Summary, p.LaterUse, p.Built, p.Gone].join(" ").toLowerCase();
        if (!words.every(w => text.includes(w))) return false;
        return true;
    });
    const by = {};
    list.forEach(function (p) {
        const k = prefs.group === "type" ? (TYPES[p.Type] ? p.Type : "Other") : prefs.group === "era" ? eraOf(p) : (p.Gone ? "gone" : "standing");
        (by[k] = by[k] || []).push(p);
    });
    let keys = Object.keys(by);
    if (prefs.group === "type") keys.sort((a, b) => Object.keys(TYPES).indexOf(a) - Object.keys(TYPES).indexOf(b));
    else if (prefs.group === "era") keys.sort((a, b) => (a === "~") - (b === "~") || a.localeCompare(b));
    else keys.sort((a, b) => (a === "gone") - (b === "gone"));
    const names = { standing: "Still standing", gone: "Gone", "~": "Date not known" };
    return keys.map(k => ({
        key: k,
        name: prefs.group === "type" ? TYPES[k].label : names[k] || k,
        items: by[k].sort((x, y) => (yearOf(x.Built) || 9999) - (yearOf(y.Built) || 9999) || String(x.Name).localeCompare(String(y.Name)))
    }));
}

function regroup() {
    if (!panel || panel.hidden) return;
    groups = kind === "photos" ? photoGroups() : landmarkGroups();
    panel.querySelectorAll("[data-group]").forEach(b => b.classList.toggle("on", b.dataset.group === prefs.group));
    panel.querySelector(".browse-group-select").value = prefs.group;
    const opened = new Set(query ? groups.map(g => g.key) : prefs.open);   // A search opens them all
    panel.querySelector(".browse-list").innerHTML = groups.map(g => `
        <div class="browse-cat${opened.has(g.key) ? " open" : ""}" data-cat="${esc(g.key)}">
            <button type="button" class="browse-cat-head" data-cat="${esc(g.key)}" aria-expanded="${opened.has(g.key)}">
                <span class="browse-chevron">${ICONS.chevron}</span>
                ${kind === "photos" && prefs.group === "folder" && g.cover ? `<img class="browse-cover" src="${esc(landmarkPhotoUrls(g.cover).thumb)}" alt="" loading="lazy">` : ""}
                <span class="browse-cat-name">${esc(g.name)}</span>
                <span class="browse-cat-count">${g.items.length}</span>
            </button>
            ${opened.has(g.key) ? groupBody(g) : ""}
        </div>`).join("") || `<p class="browse-none">${query ? "Nothing matches the search." : "Nothing to show."}</p>`;
    const n = groups.reduce((sum, g) => sum + g.items.length, 0);
    panel.querySelector(".browse-foot").textContent = kind === "photos"
        ? `${n} photo${n === 1 ? "" : "s"} in ${groups.length} group${groups.length === 1 ? "" : "s"}`
        : `${n} landmark${n === 1 ? "" : "s"}`;
    markCurrent();
}

function groupBody(g) {
    const note = g.note ? `<p class="browse-cat-note">${esc(g.note)}</p>` : "";
    if (kind === "photos") {
        return note + `<div class="browse-thumbs">${g.items.map((p, i) => {
            const d = photoDetails(p);
            const label = [photoTitle(p), d.year].filter(Boolean).join(", ");
            const pair = hasPair(p);
            return `<button type="button" class="browse-thumb" data-item="${i}" data-file="${esc(p)}" title="${esc(label + (pair ? " (Then & Now)" : ""))}" aria-label="${esc(label + (pair ? ", Then and Now" : ""))}">` +
                `<img src="${esc(landmarkPhotoUrls(p).thumb)}" alt="" loading="lazy">` +
                (pair ? `<span class="browse-pair-mark" aria-hidden="true">${ICONS.pair}</span>` : "") + `</button>`;
        }).join("")}</div>`;
    }
    return note + `<div class="browse-rows">${g.items.map((p, i) => {
        const t = landmarkType(p);
        const n = landmarkPhotos(p).length;
        return `<button type="button" class="browse-row" data-item="${i}" data-id="${esc(p.id)}">` +
            `<span class="browse-dot" style="background:${p.Gone ? "#9a958c" : t.color}"></span>` +
            `<span class="browse-row-name">${esc(p.Name || "Landmark")}<small>${esc([landmarkYears(p), n ? `${n} photo${n > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · "))}</small></span></button>`;
    }).join("")}</div>`;
}

function toggleGroup(key, forceOpen) {
    const open = new Set(prefs.open);
    if (forceOpen || !open.has(key)) open.add(key); else open.delete(key);
    prefs.open = [...open];
    savePrefs();
    if (query && !forceOpen) return;   // All open while searching
    regroup();
}

// ---------- Opening ----------

function galleryKeyFor(gi) {
    return `browse:${kind}:${prefs.group}:${groups[gi].key}`;
}

// The group before or after, for the gallery's arrows past either end
function neighbour(gi, dir) {
    const j = gi + dir;
    if (j < 0 || j >= groups.length) return null;
    const label = GROUPS[kind].find(g => g.key === prefs.group)[dir > 0 ? "next" : "prev"];
    return { label: label, name: groups[j].name, go: () => openItem(j, dir > 0 ? 0 : groups[j].items.length - 1) };
}

// Within a group of landmarks: the next landmark (or the next group's first)
function landmarkStep(gi, i, dir) {
    let g = gi, j = i + dir;
    if (j < 0 || j >= groups[g].items.length) {
        g = gi + dir;
        if (g < 0 || g >= groups.length) return null;
        j = dir > 0 ? 0 : groups[g].items.length - 1;
    }
    const props = groups[g].items[j];
    return { label: dir > 0 ? "Next landmark" : "Previous landmark", name: props.Name || "Landmark", go: () => openItem(g, j) };
}

function openItem(gi, i) {
    const g = groups[gi];
    if (!g || !g.items[i]) return;
    current = { group: g.key, index: i, item: g.items[i] };
    if (!new Set(prefs.open).has(g.key)) toggleGroup(g.key, true);
    if (kind === "photos") {
        openGallery({
            title: g.name,
            key: galleryKeyFor(gi),
            items: g.items.map(function (p) {
                const item = landmarkGalleryItem(p);
                const spot = photoSpotsWithPhotos().find(s => s.photos.includes(p));
                if (spot) {
                    item.onMap = () => { if (prefs.view === "browse" || smallScreen.matches) setView(smallScreen.matches ? "map" : "both"); setBrowsedPhoto(p, true); };
                    item.onMapTitle = "Show where it was taken, on the map";
                }
                return item;
            }),
            start: i,
            layout: "single",
            next: neighbour(gi, 1),
            prev: neighbour(gi, -1)
        });
    } else {
        const props = g.items[i];
        browseLandmark(props.id, {
            onMap: prefs.view === "both",
            photos: !smallScreen.matches,
            more: { next: landmarkStep(gi, i, 1), prev: landmarkStep(gi, i, -1) }
        });
        // A landmark with only one photo, or none: its neighbours are a click away in the list
    }
    markCurrent(true);
    placeStage();
}

// The gallery moved on: the panel and map follow
function onGalleryItem(e) {
    const key = e.detail && e.detail.key;
    if (kind !== "photos" || !key || !key.startsWith(`browse:${kind}:`)) return;
    const gi = groups.findIndex((g, i) => galleryKeyFor(i) === key);
    if (gi < 0) return;
    current = { group: groups[gi].key, index: e.detail.index, item: groups[gi].items[e.detail.index] };
    markCurrent(true);
    if (prefs.view === "both") showCurrentOnMap();
}

function showCurrentOnMap() {
    if (kind === "photos" && current) setBrowsedPhoto(current.item, true);
}

function markCurrent(scroll) {
    if (!panel) return;
    let el = null;
    if (kind === "photos") {
        const file = current && current.item;
        const showing = galleryKey() && galleryKey().startsWith("browse:");
        panel.querySelectorAll(".browse-thumb").forEach(function (b) {
            const on = showing && b.dataset.file === file && b.closest(".browse-cat").dataset.cat === (current && current.group);
            b.classList.toggle("current", Boolean(on));
            if (on) el = b;
        });
        if (!showing) setBrowsedPhoto(null);
    } else {
        const id = historyOpenId() != null ? historyOpenId() : chosenLandmarkId();
        panel.querySelectorAll(".browse-row").forEach(function (b) {
            const on = id != null && String(b.dataset.id) === String(id);
            b.classList.toggle("current", on);
            if (on && !el) el = b;
        });
    }
    if (scroll && el) el.scrollIntoView({ block: "nearest" });
}
window.addEventListener("gallerychange", () => markCurrent());
map.on("historychange", () => markCurrent(true));
