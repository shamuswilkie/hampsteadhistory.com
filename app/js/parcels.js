// Tax parcels: today's property lines, read live from the state's Parcel
// Mosaic (compiled by the NH Department of Revenue Administration, served by
// NH GRANIT). Not the plans' historic parcels, which are our own (plans.js).
//
//   "HAMPSTEAD": Hampstead's parcels (about 3,500), loaded once
//   "ALL":       those, plus every other town's parcels in view, from zoom 14
//                in (hidden while a zoom is under way)
//   "OFF"
//
// There can be tens of thousands of parcels, so they're drawn on one canvas
// from compact outlines (canvaslayer.js). Other towns' parcels load in blocks ("cells"), several at a time, nearest
// the middle of the screen first.
//
// Pointing at a parcel shows a card: its tax ID (map-block-lot, as the town
// writes it), street address (and town, with All on) and area in acres. A
// click or tap keeps the card docked; for Hampstead's, it links to the tax card. Parcels come last when picking (pick.js):
// a plan or marker in the same place wins, and clicking again reaches the parcel.
// In the editor, points being drawn or dragged snap to parcel corners
// (parcelCornersIn). The Parcels buttons are in panel.js.

import { map } from "./map.js";
import { isMapDark } from "./lidar.js";
import { serviceProblem, fetchWithin } from "./loading.js";
import { saved, saveSettings } from "./settings.js";
import { preset } from "./presets.js";
import { registerPick, pickClick, pickingOn } from "./pick.js";
import { highlight, HIGHLIGHT } from "./highlight.js";
import { registerSearch, searchState, searchMode, searchDataChanged, searchVersion } from "./search.js";
import { unpinPlan } from "./plans.js";
import { canvasLayer, worldX, worldY, lngOf, latOf, flatten, unflatten, tracePath } from "./canvaslayer.js";

const SERVICE = "https://nhgeodata.unh.edu/hosting/rest/services/Hosted/CAD_ParcelMosaic/FeatureServer/1/query";
const FIELDS = "objectid,displayid,pid,streetaddress,town,SHAPE__Area";

// Hampstead's tax cards (Avitar property cards, on the town's AxisGIS site, run
// by CAI): named by the state's parcel ID (pid, e.g. 000001000048000000 for
// 1-48) and the card number (01 for the first). Linked as they are, card 1 only.
const TAX_CARD_URL = "https://api.axisgis.com/node/axisapi/document-view/HampsteadNH?path=Docs/Batch/Avitar%20Property%20Card/";
const PAGE = 2000;               // The most the service sends at once
const ALL_MIN_ZOOM = 14;         // Other towns' parcels load and show from this zoom in
const CELL_LAT = 0.015, CELL_LNG = 0.02;   // Blocks other towns' parcels load in (about 1.6 km)
const AT_ONCE = 4;               // Blocks loading at the same time
const MAX_OTHERS = 25000;        // Other towns' parcels kept; past this, those far away go

function choice(val) {
    return ["ALL", "HAMPSTEAD", "OFF"].includes(val) ? val : null;
}
export const startParcels = choice(saved.parcels) || choice(preset.defaults.parcels) || "OFF";
let mode = "OFF";

// ---------- The parcels ----------

// objectid -> { id, props, hampstead, polys: [[Float64Array x,y,x,y...]], box: [minX, minY, maxX, maxY], size }
const parcels = new Map();
let othersCount = 0;

function addFeatures(features, hampstead) {
    features.forEach(function (f) {
        const g = f.geometry;
        if (!g || parcels.has(f.id)) return;
        const polygons = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        let size = 0;
        const polys = polygons.map(p => p.map(function (ring, r) {
            const flat = flatten(ring, box);
            let a = 0;
            for (let i = 2; i < flat.length; i += 2) a += flat[i - 2] * flat[i + 1] - flat[i] * flat[i - 1];
            size += (r ? -1 : 1) * Math.abs(a) / 2;
            return flat;
        }));
        if (!polys.length) return;
        const p = f.properties || {};
        const entry = {
            id: f.id, hampstead: hampstead, polys: polys, box: box, size: size,
            props: { displayid: p.displayid, pid: p.pid, streetaddress: p.streetaddress, town: p.town, area: p.SHAPE__Area },
            // What search looks in, as the cards show it
            search: { taxid: taxId(p.displayid), address: titleCase(p.streetaddress), town: titleCase(p.town) }
        };
        parcels.set(f.id, entry);
        entryOf.set(entry.search, entry);
        if (!hampstead) othersCount++;
    });
    layer.redraw();
    map.fire("parcelschange");   // The editor's snap points (edit.js), search (search.js)
    clearTimeout(searchTimer);
    searchTimer = setTimeout(searchDataChanged, 300);   // New parcels to search
}
let searchTimer = null;
const entryOf = new WeakMap();   // entry.search -> entry

function othersVisible() {
    return mode === "ALL" && map.getZoom() >= ALL_MIN_ZOOM;
}

function isShown(entry) {
    return mode !== "OFF" && (entry.hampstead || othersVisible());
}

// ---------- Drawing (canvaslayer.js) ----------

const outlinePane = map.createPane("parcelOutlines");
outlinePane.style.zIndex = 426;
outlinePane.style.pointerEvents = "none";

const HAMPSTEAD_LINE = { color: "#B8860B", width: 2.6 };   // Dark gold
const OTHERS_LINE    = { color: "#F5CF5B", width: 2.4 };   // Light gold
const MATCH_LINE     = { color: HIGHLIGHT.match.edge, width: 4 };   // Search matches: green, as everywhere
const GHOST_LINE     = { color: "#A0A0A0", width: 2 };     // The rest, grayed

// Above the LiDAR (420), below the plans (430)
const layer = canvasLayer("parcels", 425, function (ctx, view) {
    if (mode === "OFF") return;
    ctx.lineJoin = "round";
    ctx.globalAlpha = 0.95;
    const others = othersVisible() && !view.zooming;   // Other towns' parcels hide while zooming
    const how = searchMode();
    // Sorted into how they're drawn: plain (Hampstead's, other towns'), and
    // with a search on, its matches (green, on top) and the rest (as they
    // are, grayed or left out)
    const groups = { hampstead: [], others: [], ghost: [], match: [] };
    parcels.forEach(function (entry) {
        if (!entry.hampstead && !others) return;
        const b = entry.box;
        if (b[2] < view.minX || b[0] > view.maxX || b[3] < view.minY || b[1] > view.maxY) return;
        const state = searchStateOf(entry);
        if (state === "match") groups.match.push(entry);
        else if (state === "other" && how === "hide") return;
        else if (state === "other" && how === "ghost") groups.ghost.push(entry);
        else groups[entry.hampstead ? "hampstead" : "others"].push(entry);
    });
    // Full width zoomed in (17 and up), halving with each zoom level out, down to 40%
    const thick = Math.max(0.4, Math.min(1, Math.pow(2, map.getZoom() - 17)));
    // On a dark map (dark basemap or strong LiDAR, as for Mono walls) the
    // golds swap: Hampstead light, the other towns dark
    const dark = isMapDark();
    const hampsteadLine = dark ? { color: OTHERS_LINE.color, width: HAMPSTEAD_LINE.width } : HAMPSTEAD_LINE;
    const othersLine = dark ? { color: HAMPSTEAD_LINE.color, width: OTHERS_LINE.width } : OTHERS_LINE;
    [[groups.others, othersLine], [groups.hampstead, hampsteadLine], [groups.ghost, GHOST_LINE], [groups.match, MATCH_LINE]]
        .forEach(function ([list, line]) {
            if (!list.length) return;
            ctx.beginPath();
            list.forEach(entry => entry.polys.forEach(rings => rings.forEach(flat => tracePath(ctx, flat, view.scale, view.origin))));
            ctx.strokeStyle = line.color;
            ctx.lineWidth = line.width * thick;
            ctx.stroke();
        });
});

// Search (search.js): by tax ID, address and town
registerSearch({
    key: "parcels", one: "parcel", many: "parcels", order: 2,
    hint: "Parcels: tax IDs (e.g. 12-19), addresses or towns",
    fields: [
        { field: "taxid", label: "Tax ID", exact: true },
        { field: "address", label: "Address" },
        { field: "town", label: "Town" }
    ],
    features: () => [...parcels.values()].map(e => e.search),
    on: () => mode !== "OFF",
    shown: props => { const e = entryOf.get(props); return !!e && isShown(e); }
});

// Its state for the current search, worked out once per search
function searchStateOf(entry) {
    const v = searchVersion();
    if (entry.searchVersion !== v) {
        entry.searchVersion = v;
        entry.searchState = searchState(entry.search, "parcels");
    }
    return entry.searchState;
}

map.on("searchchange", () => layer.redraw());

map.on("zoom", function () {
    if (hovered && !isShown(hovered)) setHovered(null);
});

// ---------- Loading ----------

function queryUrl(params) {
    return SERVICE + "?" + new URLSearchParams(Object.assign({
        outFields: FIELDS,
        outSR: "4326",
        geometryPrecision: "6",   // About 10 cm
        orderByFields: "objectid",
        resultRecordCount: String(PAGE),
        f: "geojson"
    }, params)).toString();
}

// Every page of a query, as each one arrives
// Stops the loads in progress when parcels are turned off (setParcels)
let stopLoads = new AbortController();

async function fetchPages(params, onPage) {
    const cancel = stopLoads.signal;
    try {
        await fetchAllPages(params, onPage, cancel);
    } catch (err) {
        if (cancel.aborted) err.stopped = true;   // Turned off: not a server problem
        throw err;
    }
}

async function fetchAllPages(params, onPage, cancel) {
    for (let offset = 0; ; offset += PAGE) {
        if (cancel.aborted) throw new DOMException("Stopped", "AbortError");
        const response = await fetchWithin(queryUrl(Object.assign({ resultOffset: String(offset) }, params)), 30, cancel);
        if (!response.ok) throw new Error("Parcels: " + response.status);
        const data = await response.json();
        if (data.error) throw new Error("Parcels: " + (data.error.message || "error"));
        const features = data.features || [];
        onPage(features);
        if (features.length < PAGE && !(data.properties && data.properties.exceededTransferLimit)) return;
    }
}

let hampsteadLoad = null;   // Started once (again if stopped or failed)
let hampsteadDone = false;  // All of Hampstead's parcels are in

function loadHampstead() {
    if (hampsteadLoad) return;
    const load = hampsteadLoad = fetchPages({ where: "town='HAMPSTEAD'" }, f => addFeatures(f, true))
        .then(function () { hampsteadDone = true; })
        .catch(function (err) {
            if (hampsteadLoad === load) hampsteadLoad = null;
            if (err.stopped) return;
            console.error(err);
            serviceProblem("NH GRANIT", "parcels");   // Try again next time they're turned on
        });
}

// Other towns' parcels, by cell
const loadedCells = new Set();    // "ix,iy"
const loadingCells = new Set();
let queue = [];                   // Cells waiting, nearest the middle of the screen first

function cellsAround(bounds) {
    const out = [];
    for (let iy = Math.floor(bounds.getSouth() / CELL_LAT); iy * CELL_LAT < bounds.getNorth(); iy++) {
        for (let ix = Math.floor(bounds.getWest() / CELL_LNG); ix * CELL_LNG < bounds.getEast(); ix++) out.push([ix, iy]);
    }
    return out;
}

function loadOthersInView() {
    if (!othersVisible()) { queue = []; return; }
    const centre = map.getCenter();
    queue = cellsAround(map.getBounds().pad(0.25))
        .filter(([ix, iy]) => !loadedCells.has(ix + "," + iy) && !loadingCells.has(ix + "," + iy))
        .sort((a, b) => cellDistance(a, centre) - cellDistance(b, centre));
    while (loadingCells.size < AT_ONCE && queue.length) loadCell(queue.shift());
}

function cellDistance([ix, iy], centre) {
    return Math.hypot((ix + 0.5) * CELL_LNG - centre.lng, (iy + 0.5) * CELL_LAT - centre.lat);
}

function loadCell([ix, iy]) {
    const key = ix + "," + iy;
    loadingCells.add(key);
    fetchPages({
        where: "town<>'HAMPSTEAD'",
        geometry: [ix * CELL_LNG, iy * CELL_LAT, (ix + 1) * CELL_LNG, (iy + 1) * CELL_LAT].join(","),
        geometryType: "esriGeometryEnvelope",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects"
    }, f => addFeatures(f, false))
        .then(() => loadedCells.add(key))
        .catch(err => { if (!err.stopped) { console.error(err); serviceProblem("NH GRANIT", "parcels"); } })   // Not marked loaded: tried again next time it's in view
        .finally(function () {
            loadingCells.delete(key);
            if (othersCount > MAX_OTHERS) trimOthers();
            while (loadingCells.size < AT_ONCE && queue.length) loadCell(queue.shift());
        });
}

// Too many other towns' parcels: drop those (and their cells) well away from the view
function trimOthers() {
    const keep = map.getBounds().pad(1);
    const k = [worldX(keep.getWest()), worldY(keep.getNorth()), worldX(keep.getEast()), worldY(keep.getSouth())];
    parcels.forEach(function (e, id) {
        if (e.hampstead || e === chosen) return;
        const b = e.box;
        if (b[2] < k[0] || b[0] > k[2] || b[3] < k[1] || b[1] > k[3]) { parcels.delete(id); othersCount--; }
    });
    loadedCells.forEach(function (key) {
        const [ix, iy] = key.split(",").map(Number);
        if (!keep.intersects([[iy * CELL_LAT, ix * CELL_LNG], [(iy + 1) * CELL_LAT, (ix + 1) * CELL_LNG]])) loadedCells.delete(key);
    });
    layer.redraw();
}

let moveTimer = null;
map.on("moveend", function () {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(loadOthersInView, 200);
});

// ---------- Geometry helpers ----------

function insideRing(x, y, flat) {
    let inside = false;
    for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
        const xi = flat[i], yi = flat[i + 1], xj = flat[j], yj = flat[j + 1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function contains(entry, x, y) {
    const b = entry.box;
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
    return entry.polys.some(rings => insideRing(x, y, rings[0]) && !rings.slice(1).some(hole => insideRing(x, y, hole)));
}

// The parcel's outline as GeoJSON (for its highlight)
function toGeoJSON(entry) {
    return {
        type: "Feature", properties: {},
        geometry: {
            type: "MultiPolygon",
            coordinates: entry.polys.map(rings => rings.map(unflatten))
        }
    };
}

// ---------- Cards ----------

// "012-019-0000" -> "12-19", "009-024-0095" -> "9-24-95", "08A-086-0000" -> "8A-86":
// leading zeros off each part, and all-zero parts off the end
export function taxId(displayId) {
    if (!displayId) return "";
    const parts = String(displayId).trim().split("-").map(p => p.replace(/^0+(?=.)/, ""));
    while (parts.length > 1 && /^0*$/.test(parts[parts.length - 1])) parts.pop();
    return parts.join("-");
}

// "233 EMERSON AVE" -> "233 Emerson Ave"; "1ST" -> "1st"; other words with
// numbers in them ("12B") stay as they are
function titleCase(text) {
    return String(text || "").trim().toLowerCase().split(/\s+/).map(function (w) {
        if (/^\d+(st|nd|rd|th)$/.test(w)) return w;
        if (/\d/.test(w)) return w.toUpperCase();
        return w.replace(/(^|[-'(])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    }).join(" ");
}

function acres(squareFeet) {
    const a = Number(squareFeet) / 43560;   // The layer is in NH State Plane feet
    if (!Number.isFinite(a) || a <= 0) return "";
    return (a < 10 ? a.toFixed(2) : a < 100 ? a.toFixed(1) : Math.round(a).toLocaleString()) + " acres";
}

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function cardHtml(entry, full) {
    const p = entry.props;
    const address = titleCase(p.streetaddress);
    const town = mode === "ALL" ? titleCase(p.town) : "";
    const where = [address, town].filter(Boolean).join(", ");
    const size = acres(p.area);
    return `<div class="plan-info-title">${esc(taxId(p.displayid) || "No tax ID")}</div>` +
        (where ? `<div>${esc(where)}</div>` : "") +
        (size ? `<div class="plan-info-owner">${esc(size)}</div>` : "") +
        (full && taxCardUrl(entry) ? `<a class="plan-info-view-all" href="${esc(taxCardUrl(entry))}" target="_blank" rel="noopener" title="The town's property card for this parcel (opens in a new tab)">Tax card</a>` : "") +
        (full ? `<button type="button" class="plan-info-close" aria-label="Close">&times;</button>` : "");
}

// A Hampstead parcel's first tax card, or null
function taxCardUrl(entry) {
    const pid = String(entry.props.pid || "");
    if (!entry.hampstead || !/^[0-9A-Z]{18}$/.test(pid) || /^0+$/.test(pid)) return null;
    return TAX_CARD_URL + pid + "01.pdf";
}

function makeCard(kind) {
    const el = document.createElement("div");
    el.className = "plan-info parcel-info " + kind;
    document.body.appendChild(el);
    return el;
}
const previewCard = makeCard("preview");
const dockedCard = makeCard("pinned");
dockedCard.setAttribute("role", "status");

const hoverStyle  = Object.assign({ weight: 4.5, opacity: 1, interactive: false }, highlight("hover", false));
const chosenStyle = Object.assign({ weight: 4.5, opacity: 1, interactive: false }, highlight("chosen", false));
const outlineLayer = L.layerGroup().addTo(map);   // The one under the mouse, and the chosen one

let hovered = null, chosen = null;

function restyleOutlines() {
    outlineLayer.clearLayers();
    [[chosen, chosenStyle], [hovered !== chosen ? hovered : null, hoverStyle]].forEach(function ([entry, style]) {
        if (!entry || (entry !== chosen && !isShown(entry))) return;   // The chosen one stays, zoomed out too
        L.geoJSON(toGeoJSON(entry), { style: style, pane: "parcelOutlines", interactive: false, pmIgnore: true, snapIgnore: true }).addTo(outlineLayer);
    });
}

function placePreview(e) {
    const OFFSET = 16;
    const x = e.originalEvent.clientX, y = e.originalEvent.clientY;
    const w = previewCard.offsetWidth, h = previewCard.offsetHeight;
    previewCard.style.left = (x + OFFSET + w > innerWidth ? Math.max(0, x - OFFSET - w) : x + OFFSET) + "px";
    previewCard.style.top = (y + OFFSET + h > innerHeight ? Math.max(0, y - OFFSET - h) : y + OFFSET) + "px";
}

function setHovered(entry, e) {
    if (entry === hovered) {
        if (entry && e && previewCard.classList.contains("visible")) placePreview(e);
        return;
    }
    hovered = entry;
    restyleOutlines();
    if (entry && entry !== chosen && e) {
        previewCard.innerHTML = cardHtml(entry, false);
        previewCard.classList.add("visible");
        placePreview(e);
    } else {
        previewCard.classList.remove("visible");
    }
}

function choose(entry) {
    unpinPlan();
    // A marker's card closes (markers.js); an open history lists the histories (history.js)
    map.fire("parcelchosen", { historyTitle: `Parcel ${taxId(entry.props.displayid) || ""}`.trim() });
    chosen = entry;
    if (hovered === entry) previewCard.classList.remove("visible");
    restyleOutlines();
    dockedCard.innerHTML = cardHtml(entry, true);
    dockedCard.classList.add("visible");
}

function unchoose() {
    if (!chosen) return;
    chosen = null;
    dockedCard.classList.remove("visible");
    restyleOutlines();
}

dockedCard.addEventListener("click", function (e) {
    if (e.target.closest(".plan-info-close")) unchoose();
});
map.on("planchosen markerchosen landmarkchosen", unchoose);

// ---------- Picking (pick.js) ----------

// The parcels shown at a point
function parcelHits(latlng) {
    if (mode === "OFF") return [];
    const x = worldX(latlng.lng), y = worldY(latlng.lat);
    const others = othersVisible();
    const found = [];
    parcels.forEach(function (entry) {
        if (!entry.hampstead && !others) return;
        if (searchMode() === "hide" && searchStateOf(entry) === "other") return;   // Hidden by the search
        // After every plan and marker (whatever their size), then smallest first
        if (contains(entry, x, y)) found.push({ item: entry, size: 1000 + entry.size });
    });
    return found;
}

registerPick({
    key: "parcels",
    on: () => pickingOn && mode !== "OFF",
    hits: parcelHits,
    hover: (entry, e) => setHovered(entry, e),
    choose: choose,
    open: function (entry) {
        const b = entry.box;
        map.fitBounds([[latOf(b[3]), lngOf(b[0])], [latOf(b[1]), lngOf(b[2])]], { padding: [60, 60], maxZoom: 19 });
    },
    chosen: () => chosen
});

// A click on the map away from plans and markers (which send their own) may be on a parcel
map.on("click", function (e) {
    if (!pickingOn || mode === "OFF") return;
    if (parcelHits(e.latlng).length) pickClick(e);
    else unchoose();   // Empty map: the card closes
});

map.getContainer().addEventListener("mouseleave", () => setHovered(null));

// ---------- Corners, for snapping in the editor (edit.js) ----------

// Each corner of the parcels on show within the bounds, once (neighbours share
// corners): [lat, lng]. At most `limit`.
export function parcelCornersIn(bounds, limit) {
    if (mode === "OFF") return [];
    const w = worldX(bounds.getWest()), e = worldX(bounds.getEast());
    const n = worldY(bounds.getNorth()), s = worldY(bounds.getSouth());
    const others = othersVisible();
    const seen = new Set(), out = [];
    for (const entry of parcels.values()) {
        if (!entry.hampstead && !others) continue;
        const b = entry.box;
        if (b[2] < w || b[0] > e || b[3] < n || b[1] > s) continue;
        for (const rings of entry.polys) {
            for (const flat of rings) {
                for (let i = 0; i < flat.length - 2; i += 2) {   // The last repeats the first
                    const x = flat[i], y = flat[i + 1];
                    if (x < w || x > e || y < n || y > s) continue;
                    const key = x.toFixed(9) + "," + y.toFixed(9);
                    if (seen.has(key)) continue;
                    seen.add(key);
                    out.push([latOf(y), lngOf(x)]);
                    if (out.length >= limit) return out;
                }
            }
        }
    }
    return out;
}

// ---------- The buttons (panel.js) ----------

let wasOthers = false;
map.on("zoomend", function () {
    if (othersVisible() !== wasOthers) { wasOthers = othersVisible(); map.fire("parcelschange"); }
});

export function setParcels(val) {
    mode = choice(val) || "OFF";
    if (mode === "OFF") {
        stopLoads.abort();                  // Loads in progress stop (and their "Loading…")
        stopLoads = new AbortController();
        queue.length = 0;
        if (!hampsteadDone) hampsteadLoad = null;   // Load them again next time
        setHovered(null);
        unchoose();
    } else {
        loadHampstead();
    }
    wasOthers = othersVisible();
    loadOthersInView();
    if (chosen) dockedCard.innerHTML = cardHtml(chosen, true);   // Town shown or not
    restyleOutlines();
    layer.redraw();
    map.fire("parcelschange");
    saveSettings({ parcels: mode });
}

// Map turned dark or light: the golds swap
map.on("mapdarkchange", function () { if (mode !== "OFF") map.fire("overlaysredraw"); });
