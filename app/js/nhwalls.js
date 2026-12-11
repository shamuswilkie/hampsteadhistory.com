// NH Walls (editor only): the stone walls volunteers have mapped for the NH
// Stone Wall Mapper (NH GRANIT's public layer on ArcGIS Online), read live,
// for comparing with our own walls (walls.js). Drawn as thin violet lines.
// Pointing at one in the editor shows its details (edit.js uses nhWallAt and
// nhWallCardHtml); all the layer's fields are shown for now.
// The On/Off buttons are in panel.js.
//
// The whole state has about 372,000, so they load by area, in blocks
// ("cells") around what's on screen, from zoom MIN_ZOOM in; ones far away are
// let go once there are many. Drawn on one canvas from compact lines
// (canvaslayer.js), and hidden while a zoom is under way, as the Stone Wall
// Mapper does.

import { map } from "./map.js";
import { serviceProblem, fetchWithin } from "./loading.js";
import { saved, saveSettings } from "./settings.js";
import { presetName } from "./presets.js";
import { canvasLayer, worldX, worldY, latOf, flatten, unflatten, tracePath } from "./canvaslayer.js";

const SERVICE = "https://services9.arcgis.com/wnvDDrXX8EouLkZP/arcgis/rest/services/NH_Stone_Wall_Layer_Public_View/FeatureServer/0/query";
const PAGE = 1000;          // The most the service sends at once
const MIN_ZOOM = 12;        // Shown and loaded from this zoom in
const CELL = 0.1;           // Blocks they load in, in degrees (about 8-11 km)
const AT_ONCE = 4;          // Blocks loading at the same time
const MAX_WALLS = 80000;    // Kept; past this, those far away go

export const nhWallsAvailable = presetName === "edit";
export const startNhWalls = saved.nhWalls === "ON" ? "ON" : "OFF";
let on = false;

// Their coded fields, as the layer names them
const CODES = {
    FEATURE_TYPE: { 1: "Stone Wall", 2: "Road", 3: "Other", 9: "None" },
    FEATURE_TYPOLOGY: { 1: "Stone Band", 2: "Single Wall", 3: "Double Wall", 4: "Broad Wall", 6: "Retaining Wall",
                        10: "Dam", 11: "Dike", 12: "Ring Walls", 13: "Stone Midden", 14: "Causeway", 15: "Other", 16: "Unknown" },
    FEATURE_MAPPING_SOURCE: { 1: "LiDAR Hillshade", 2: "Orthophotography", 3: "Other" },
    FEATURE_STATUS: { 1: "Unverified", 2: "Screened", 3: "Verified" },
    SYM_CODE: { 11: "Stone Wall, unverified", 21: "Road, unverified", 31: "Other, unverified",
                12: "Stone Wall, screened", 22: "Road, screened", 32: "Other, screened",
                13: "Stone Wall, verified", 23: "Road, verified", 33: "Other, verified", 93: "None" }
};

// The card's rows: field, label
const ROWS = [
    ["FEATURE_TYPE", "Type"],
    ["FEATURE_TYPOLOGY", "Typology"],
    ["FEATURE_STATUS", "Status"],
    ["FEATURE_MAPPING_SOURCE", "Mapped from"],
    ["FEATURE_MAPPING_NOTES", "Mapping notes"],
    ["GENERAL_NOTES", "Notes"],
    ["TOWN", "Town"],
    ["SYM_CODE", "Symbol"],
    ["USER_", "Mapped by"],
    ["USER_EMAIL", "Email"],
    ["GlobalID", "Global ID"]
];

// ---------- The walls ----------

// OBJECTID -> { id, props, lines: [Float64Array x,y...], box: [minX, minY, maxX, maxY], length (feet) }
const walls = new Map();
const FEET_PER_WORLD_UNIT = 40075016.686 / 256 * 3.28084;   // At the equator; times cos(latitude)

function addFeatures(features) {
    features.forEach(function (f) {
        const g = f.geometry, id = f.properties && f.properties.OBJECTID;
        if (!g || id == null || walls.has(id)) return;
        const parts = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        const lines = parts.filter(p => p.length > 1).map(p => flatten(p, box));
        if (!lines.length) return;
        const cos = Math.cos(latOf((box[1] + box[3]) / 2) * Math.PI / 180);
        let length = 0;
        lines.forEach(function (flat) {
            for (let i = 2; i < flat.length; i += 2) length += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]);
        });
        walls.set(id, { id: id, props: f.properties, lines: lines, box: box, length: length * FEET_PER_WORLD_UNIT * cos });
    });
    layer.redraw();
}

function shownNow() {
    return on && map.getZoom() >= MIN_ZOOM;
}

// ---------- Drawing ----------

// Above our plans (430) and town line (445), just below our walls (450)
const layer = canvasLayer("nhWalls", 448, function (ctx, view) {
    if (!shownNow() || view.zooming) return;   // Hidden while zooming
    ctx.beginPath();
    walls.forEach(function (w) {
        const b = w.box;
        if (b[2] < view.minX || b[0] > view.maxX || b[3] < view.minY || b[1] > view.maxY) return;
        w.lines.forEach(flat => tracePath(ctx, flat, view.scale, view.origin));
    });
    ctx.strokeStyle = "#7C4DFF";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.globalAlpha = 0.95;
    ctx.stroke();
});

// ---------- Loading ----------

const loadedCells = new Set(), loadingCells = new Set();
let queue = [];

async function loadCell([ix, iy]) {
    const key = ix + "," + iy;
    loadingCells.add(key);
    try {
        for (let offset = 0; ; offset += PAGE) {
            const params = new URLSearchParams({
                where: "1=1",
                geometry: [ix * CELL, iy * CELL, (ix + 1) * CELL, (iy + 1) * CELL].join(","),
                geometryType: "esriGeometryEnvelope", inSR: "4326",
                spatialRel: "esriSpatialRelIntersects",
                outFields: "*", outSR: "4326", geometryPrecision: "6",
                orderByFields: "OBJECTID", resultOffset: String(offset), resultRecordCount: String(PAGE),
                f: "geojson"
            });
            const data = await fetchWithin(SERVICE + "?" + params, 30).then(r => r.json());
            if (data.error) throw new Error("NH Walls: " + (data.error.message || "error"));
            const features = data.features || [];
            addFeatures(features);
            if (features.length < PAGE && !(data.properties && data.properties.exceededTransferLimit)) break;
        }
        loadedCells.add(key);
    } catch (err) {
        console.error(err);   // Not marked loaded: tried again next time it's in view
        serviceProblem("NH GRANIT", "nhwalls");
    }
    loadingCells.delete(key);
    if (walls.size > MAX_WALLS) trim();
    while (loadingCells.size < AT_ONCE && queue.length) loadCell(queue.shift());
}

function loadInView() {
    if (!shownNow()) { queue = []; return; }
    const view = map.getBounds().pad(0.25), centre = map.getCenter();
    const cells = [];
    for (let iy = Math.floor(view.getSouth() / CELL); iy * CELL < view.getNorth(); iy++) {
        for (let ix = Math.floor(view.getWest() / CELL); ix * CELL < view.getEast(); ix++) {
            if (!loadedCells.has(ix + "," + iy) && !loadingCells.has(ix + "," + iy)) cells.push([ix, iy]);
        }
    }
    const away = ([ix, iy]) => Math.hypot((ix + 0.5) * CELL - centre.lng, (iy + 0.5) * CELL - centre.lat);
    queue = cells.sort((a, b) => away(a) - away(b));
    while (loadingCells.size < AT_ONCE && queue.length) loadCell(queue.shift());
}

// Too many: let go of those (and their cells) well away from the view
function trim() {
    const keep = map.getBounds().pad(1);
    const k = [worldX(keep.getWest()), worldY(keep.getNorth()), worldX(keep.getEast()), worldY(keep.getSouth())];
    walls.forEach(function (w, id) {
        const b = w.box;
        if (b[2] < k[0] || b[0] > k[2] || b[3] < k[1] || b[1] > k[3]) walls.delete(id);
    });
    loadedCells.forEach(function (key) {
        const [ix, iy] = key.split(",").map(Number);
        if (!keep.intersects([[iy * CELL, ix * CELL], [(iy + 1) * CELL, (ix + 1) * CELL]])) loadedCells.delete(key);
    });
    layer.redraw();
}

let moveTimer = null;
map.on("moveend", function () {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(loadInView, 200);
});

// ---------- Pointing at one (edit.js) ----------

export function nhWallsShown() {
    return shownNow();
}

function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// The NH wall nearest the point, within `near` pixels (or null). It has a
// GeoJSON `feature` (for its highlight and card).
export function nhWallAt(latlng, near) {
    if (!shownNow()) return null;
    near = near || 8;
    const scale = Math.pow(2, map.getZoom());
    const px = worldX(latlng.lng), py = worldY(latlng.lat), tol = near / scale;
    let best = null, bestDistance = tol;
    walls.forEach(function (w) {
        const b = w.box;
        if (px < b[0] - tol || px > b[2] + tol || py < b[1] - tol || py > b[3] + tol) return;
        w.lines.forEach(function (flat) {
            for (let i = 2; i < flat.length; i += 2) {
                const d = segmentDistance(px, py, flat[i - 2], flat[i - 1], flat[i], flat[i + 1]);
                if (d < bestDistance) { bestDistance = d; best = w; }
            }
        });
    });
    if (!best) return null;
    return {
        feature: { type: "Feature", properties: best.props, geometry: { type: "MultiLineString", coordinates: best.lines.map(unflatten) } },
        length: best.length
    };
}

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// The card for one (from nhWallAt)
export function nhWallCardHtml(wall) {
    const p = wall.feature.properties;
    let html = `<div class="marker-tip-title">NH Stone Wall Mapper</div><div class="edit-tip-id">OBJECTID ${esc(p.OBJECTID)}</div>`;
    ROWS.forEach(function ([field, label]) {
        let value = p[field];
        if (value == null || value === "") return;
        if (CODES[field] && CODES[field][value] !== undefined) value = CODES[field][value];
        html += `<div class="edit-tip-row"><b>${esc(label)}:</b> ${esc(value)}</div>`;
    });
    html += `<div class="edit-tip-row"><b>Length:</b> ${Math.round(wall.length).toLocaleString()} ft</div>`;
    return html;
}

// "ON" or "OFF"
export function setNhWalls(val) {
    if (!nhWallsAvailable) return;
    on = val === "ON";
    loadInView();
    layer.redraw();
    saveSettings({ nhWalls: on ? "ON" : "OFF" });
}
