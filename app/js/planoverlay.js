// A plan's image on the map, lined up with the plan's outline ("On map" in a
// plan's card, or the map button in the gallery). One at a time.
//
// How it's placed (a "fit"): the image is turned, scaled and moved as a whole
// (plans are drawn to scale, so nothing bends). Saved fits are in
// app/data/PlanImageFits.json, by image:
//     "D-14945": { "c": [lng, lat], "s": 0.21, "a": -12.5 }
// c is where the image's middle goes, s the size of one image pixel in web
// map metres (EPSG:3857), a the turn in degrees (counterclockwise). An image
// with no saved fit is placed roughly: its long side along the outline's long
// side, upright as near north as it goes, the outline filling about 60% of it.
//
// In the editor (edit.js) the box at the top has "Adjust": drag the image to
// move it, drag a corner to turn and scale it. Fits are kept in this browser
// until saved (the editor saves PlanImageFits.json into the website folder).
//
// The image is pixel-exact: one CSS transform from its pixels to the map's,
// redone when the map zooms (hidden while it zooms).

import { map } from "./map.js";
import { fetchJSON } from "./utils.js";

const FITS_FILE = new URL("../data/PlanImageFits.json", import.meta.url);
const LOCAL_KEY = "hampsteadHistory.planFits";   // Fits changed in the editor, not saved yet
const ROUGH_SHARE = 0.6;   // A rough fit: the outline's long side is this share of the image's

let savedFits = {};
let fitsFromFolder = false;   // The editor read them from the website folder (newer than the site's)
let localFits = readLocal();
fetchJSON(FITS_FILE, function (data) {
    if (fitsFromFolder) return;
    savedFits = data.fits || {};
    if (shown && !localFits[shown.key]) place();
});

// The saved fits as the website folder has them (the editor)
export function setSavedPlanFits(fits) {
    fitsFromFolder = true;
    savedFits = fits || {};
    if (shown) place();
}

function readLocal() {
    try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || {}; } catch (err) { return {}; }
}

function writeLocal() {
    try {
        if (Object.keys(localFits).length) localStorage.setItem(LOCAL_KEY, JSON.stringify(localFits));
        else localStorage.removeItem(LOCAL_KEY);
    } catch (err) { /* Kept for this visit only */ }
    map.fire("planfitchange");   // The editor's count of unsaved changes
}

// ---------- Web map metres ----------

const crs = L.CRS.EPSG3857;
const toMetres = (lng, lat) => crs.project(L.latLng(lat, lng));
const toLatLng = p => crs.unproject(p);

// ---------- A rough fit from the outline ----------

function outlinePoints(geometry) {
    const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    const pts = [];
    polys.forEach(poly => (poly[0] || []).forEach(c => pts.push(toMetres(c[0], c[1]))));
    return pts;
}

function hull(points) {
    const p = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    if (p.length < 3) return p;
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower = [], upper = [];
    p.forEach(q => { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); });
    p.slice().reverse().forEach(q => { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); });
    return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// The smallest box around the outline, at any angle: { cx, cy, long, angle }
// (angle: of the long side, in radians)
function outlineBox(geometry) {
    const h = hull(outlinePoints(geometry));
    if (!h.length) return null;
    let best = null;
    const edges = h.length > 1 ? h.length : 1;
    for (let i = 0; i < edges; i++) {
        const a = h[i], b = h[(i + 1) % h.length];
        const t = h.length > 1 ? Math.atan2(b.y - a.y, b.x - a.x) : 0;
        const cos = Math.cos(t), sin = Math.sin(t);
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        h.forEach(function (p) {
            const u = p.x * cos + p.y * sin, v = -p.x * sin + p.y * cos;
            x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
        });
        const area = (x1 - x0) * (y1 - y0);
        if (!best || area < best.area) {
            const u = (x0 + x1) / 2, v = (y0 + y1) / 2;
            best = { area: area, cx: u * cos - v * sin, cy: u * sin + v * cos, w: x1 - x0, h: y1 - y0, t: t };
        }
    }
    const long = Math.max(best.w, best.h, 1);
    const angle = best.w >= best.h ? best.t : best.t + Math.PI / 2;
    return { cx: best.cx, cy: best.cy, long: long, angle: angle };
}

// Angle into (-pi/2, pi/2] (or (0, pi] with upright = false)
function wrap(a, from) {
    while (a <= from) a += Math.PI;
    while (a > from + Math.PI) a -= Math.PI;
    return a;
}

function roughFit(geometry, width, height) {
    const box = geometry && outlineBox(geometry);
    if (!box) return null;
    let turn;
    if (width >= height) {
        turn = wrap(box.angle, -Math.PI / 2);              // Image's width along the long side, top towards north
    } else {
        turn = wrap(box.angle, 0) - Math.PI / 2;           // Image's height along the long side
    }
    const c = toLatLng(L.point(box.cx, box.cy));
    return { c: [c.lng, c.lat], s: box.long / (ROUGH_SHARE * Math.max(width, height)), a: turn * 180 / Math.PI, rough: true };
}

// ---------- What's shown ----------

// { key, src, width, height, title, geometry, img, fit }
let shown = null;

map.createPane("planImage").style.zIndex = 425;   // Above the LiDAR (420), below the plans (430)

const box = document.createElement("div");
box.className = "plan-onmap";
box.hidden = true;
box.innerHTML = `
    <div class="plan-onmap-row">
        <span class="plan-onmap-title"></span>
        <button type="button" class="plan-onmap-page" data-act="page-prev" title="Previous image" aria-label="Previous image">&#9664;</button>
        <button type="button" class="plan-onmap-page" data-act="page-next" title="Next image" aria-label="Next image">&#9654;</button>
        <button type="button" class="plan-onmap-close" data-act="close" title="Take it off the map" aria-label="Take it off the map">&times;</button>
    </div>
    <div class="plan-onmap-row">
        <label class="plan-onmap-opacity" title="How solid the plan is">
            <span>Solid</span><input type="range" min="10" max="100" step="5" value="80"><output>80%</output>
        </label>
    </div>
    <div class="plan-onmap-note"></div>
    <div class="plan-onmap-row plan-onmap-edit" hidden>
        <button type="button" data-act="adjust">Adjust</button>
        <button type="button" data-act="rough" title="Back to the rough placing from the outline">Rough fit</button>
        <button type="button" data-act="save" title="Save the fits into app/data/PlanImageFits.json">Save fits</button>
    </div>`;
document.body.appendChild(box);
L.DomEvent.disableClickPropagation(box);
L.DomEvent.disableScrollPropagation(box);

const opacityInput = box.querySelector(".plan-onmap-opacity input");
opacityInput.addEventListener("input", function () {
    box.querySelector(".plan-onmap-opacity output").textContent = opacityInput.value + "%";
    if (shown) shown.img.style.opacity = opacityInput.value / 100;
});

box.addEventListener("click", function (e) {
    const act = e.target.closest("[data-act]") && e.target.closest("[data-act]").dataset.act;
    if (act === "close") hidePlanOnMap();
    if ((act === "page-prev" || act === "page-next") && shown && shown.pages) {
        const n = shown.pages.length;
        showPlanOnMap(shown.pages[(shown.pageIndex + (act === "page-next" ? 1 : -1) + n) % n]);
    }
    if (act === "adjust") setAdjusting(!adjusting);
    if (act === "rough" && shown) {
        delete localFits[shown.key];
        const rough = roughFit(shown.geometry, shown.width, shown.height);
        if (savedFits[shown.key] && rough) localFits[shown.key] = rough;   // Saved fit to be replaced on Save
        writeLocal();
        place();
    }
    if (act === "save" && saver) saver();
});

// Show an image on the map: { key, src, width, height, title, geometry }
// (width and height: the image's size as its fit counts pixels). With
// pages (the plan's other pages, as the same kind of item) and pageIndex,
// arrows beside the title step through them. An image with no outline
// (geometry null) and no fit yet starts in the middle of the map's view.
// Options: adjust (the editor): start with Adjust on.
export function showPlanOnMap(item, options) {
    hidePlanOnMap();
    const img = document.createElement("img");
    img.className = "plan-onmap-image";
    img.alt = "";
    img.draggable = false;
    img.src = item.src;
    img.style.width = item.width + "px";
    img.style.height = item.height + "px";
    img.style.opacity = opacityInput.value / 100;
    map.getPane("planImage").appendChild(img);
    dragOn(img, "move");   // While adjusting (otherwise clicks pass through it: planoverlay.css)
    shown = Object.assign({}, item, { img: img });
    if (!item.geometry && !fitOf(item.key)) shown.viewFit = viewFit(item);
    box.querySelector(".plan-onmap-title").textContent = item.title || "Plan";
    box.querySelectorAll(".plan-onmap-page").forEach(b => { b.hidden = !(item.pages && item.pages.length > 1); });
    box.hidden = false;
    box.querySelector(".plan-onmap-edit").hidden = !editing;
    document.body.classList.add("plan-on-map");
    place();
    // Bring it into view if it's off the screen
    const b = imageBounds();
    if (b && !map.getBounds().intersects(b)) map.fitBounds(b, { padding: [40, 40], maxZoom: 18 });
    if (options && options.adjust && editing) setAdjusting(true);
    map.fire("planonmapchange", { key: item.key });
}

// In the middle of the map's view (between the editor's panel and a docked
// gallery), upright, filling about 80% of it
function viewFit(item) {
    const size = map.getSize();
    const dock = parseFloat(getComputedStyle(document.body).getPropertyValue("--gallery-dock")) ||
                 parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gallery-dock")) || 0;
    const panel = document.querySelector(".edit-panel");
    let left = panel && panel.offsetParent ? panel.getBoundingClientRect().right - map.getContainer().getBoundingClientRect().left + 10 : 0;
    const right = size.x - dock;
    if (right - left < 150) left = 0;
    const a = crs.project(map.containerPointToLatLng([left, 0])), b = crs.project(map.containerPointToLatLng([right, size.y]));
    const c = map.containerPointToLatLng([(left + right) / 2, size.y / 2]);
    const s = 0.8 * Math.min(Math.abs(b.x - a.x) / item.width, Math.abs(b.y - a.y) / item.height);
    return { c: [c.lng, c.lat], s: s, a: 0, rough: true, inView: true };
}

export function hidePlanOnMap() {
    if (!shown) return;
    setAdjusting(false);
    shown.img.remove();
    shown = null;
    box.hidden = true;
    document.body.classList.remove("plan-on-map");
    map.fire("planonmapchange", { key: null });
}

export function planOnMapKey() {
    return shown ? shown.key : null;
}

function fitOf(key) {
    return localFits[key] || savedFits[key] || null;
}

function currentFit() {
    return fitOf(shown.key) || roughFit(shown.geometry, shown.width, shown.height) || shown.viewFit ||
        { c: [map.getCenter().lng, map.getCenter().lat], s: 0.3, a: 0, rough: true };
}

// Image pixel -> web map metres, for a fit
function pixelToMetres(fit, x, y) {
    const c = toMetres(fit.c[0], fit.c[1]);
    const t = fit.a * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t);
    const u = (x - shown.width / 2) * fit.s, v = -(y - shown.height / 2) * fit.s;   // Image y runs down
    return L.point(c.x + u * cos - v * sin, c.y + u * sin + v * cos);
}

function imageBounds() {
    if (!shown) return null;
    const fit = currentFit();
    return L.latLngBounds([[0, 0], [shown.width, 0], [0, shown.height], [shown.width, shown.height]]
        .map(p => toLatLng(pixelToMetres(fit, p[0], p[1]))));
}

// The image's CSS transform for a view (zoom and centre; now if not given)
function transformFor(zoom, center) {
    const fit = currentFit();
    const toLayer = p => {
        const ll = toLatLng(p);
        return zoom === undefined ? map.latLngToLayerPoint(ll) : map._latLngToNewLayerPoint(ll, zoom, center);
    };
    const p0 = toLayer(pixelToMetres(fit, 0, 0));
    const p1 = toLayer(pixelToMetres(fit, shown.width, 0));
    const p2 = toLayer(pixelToMetres(fit, 0, shown.height));
    const a = (p1.x - p0.x) / shown.width, b = (p1.y - p0.y) / shown.width;
    const c = (p2.x - p0.x) / shown.height, d = (p2.y - p0.y) / shown.height;
    return `matrix(${a}, ${b}, ${c}, ${d}, ${p0.x}, ${p0.y})`;
}

function place() {
    if (!shown) return;
    shown.img.style.transform = transformFor();
    const fit = currentFit();
    const note = fitOf(shown.key) && !fit.rough ? (localFits[shown.key] ? "Fitted (not saved yet)" : "") :
        (fit.inView ? "Placed in the middle of the map" : "Placed roughly from its outline") + (editing ? ": Adjust to line it up" : "");
    box.querySelector(".plan-onmap-note").textContent = note;
    box.querySelector(".plan-onmap-note").hidden = !note;
    if (adjusting) placeHandles();
}

// The image hides while the map zooms (any way: buttons, wheel, pinch) and
// comes back in its new place when the zoom ends
map.on("zoomstart", function () {
    document.body.classList.add("plan-zooming");
});
map.on("zoomend viewreset", function () {
    place();
    document.body.classList.remove("plan-zooming");
});

// ---------- Adjusting (editor) ----------

let editing = false;     // In the editor
let adjusting = false;
let saver = null;        // The editor's save, for "Save fits"
const handles = [];

// The editor turns on the Adjust / Rough fit / Save fits row, and gives its save
export function setPlanFitEditing(on, save) {
    editing = on;
    saver = save || null;
    box.querySelector(".plan-onmap-edit").hidden = !on || !shown;
}

// Fits changed here and not yet saved (for the editor's save)
export function unsavedPlanFits() {
    return Object.keys(localFits).length;
}

// The fits file's text with this browser's changes in it; after saving, the
// changes count as saved
export function planFitsText() {
    const all = Object.assign({}, savedFits);
    Object.keys(localFits).forEach(function (k) {
        const f = localFits[k];
        if (f.rough) delete all[k];
        else all[k] = { c: [round(f.c[0], 7), round(f.c[1], 7)], s: round(f.s, 6), a: round(f.a, 3) };
    });
    const keys = Object.keys(all).sort();
    return "{\n\"note\": \"Where plan images go on the map (app/js/planoverlay.js): c = middle [lng, lat], s = web map metres per image pixel, a = turn in degrees. Saved by the editor.\",\n\"fits\": {\n" +
        keys.map(k => `${JSON.stringify(k)}: ${JSON.stringify(all[k])}`).join(",\n") + "\n}\n}\n";
}

// Turn Adjust on or off (the editor: off while drawing an outline, so the
// clicks reach the map)
export function setPlanAdjusting(on) {
    setAdjusting(on);
}

// Keep the shown image where it is now as its fit (e.g. still where it
// started, before an outline is drawn for it)
export function keepPlanFit() {
    if (!shown || localFits[shown.key] || savedFits[shown.key]) return;
    const fit = Object.assign({}, currentFit());
    delete fit.rough;
    delete fit.inView;
    localFits[shown.key] = fit;
    writeLocal();
    place();
}

// Forget the unsaved fit changes: all, or one image's
export function discardPlanFits(key) {
    if (key) delete localFits[key];
    else localFits = {};
    writeLocal();
    if (shown) place();
}

export function planFitsSaved() {
    savedFits = JSON.parse(planFitsText()).fits;
    localFits = {};
    writeLocal();
    place();
}

function round(v, n) { const k = Math.pow(10, n); return Math.round(v * k) / k; }

function setAdjusting(on) {
    adjusting = on && !!shown;
    box.querySelector('[data-act="adjust"]').classList.toggle("on", adjusting);
    box.querySelector('[data-act="adjust"]').textContent = adjusting ? "Done" : "Adjust";
    if (shown) shown.img.classList.toggle("adjusting", adjusting);
    handles.forEach(h => h.remove());
    handles.length = 0;
    if (!adjusting) return;
    for (let i = 0; i < 4; i++) {
        const h = document.createElement("div");
        h.className = "plan-onmap-handle";
        h.title = "Drag to turn and scale";
        map.getContainer().appendChild(h);
        handles.push(h);
        dragOn(h, "corner");
    }
    placeHandles();
}

function placeHandles() {
    if (!adjusting || !shown) return;
    const fit = currentFit();
    [[0, 0], [shown.width, 0], [shown.width, shown.height], [0, shown.height]].forEach(function (p, i) {
        const pt = map.latLngToContainerPoint(toLatLng(pixelToMetres(fit, p[0], p[1])));
        handles[i].style.left = pt.x + "px";
        handles[i].style.top = pt.y + "px";
    });
}
map.on("move zoom", placeHandles);

// Dragging the image (move) or a corner (turn and scale), in web map metres
function dragOn(el, kind) {
    el.addEventListener("pointerdown", function (e) {
        if (!adjusting || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        const start = currentFit();
        const centre = toMetres(start.c[0], start.c[1]);
        const at = ev => crs.project(map.mouseEventToLatLng(ev));
        const p0 = at(e);
        const move = function (ev) {
            const p = at(ev);
            let fit;
            if (kind === "move") {
                const c = toLatLng(L.point(centre.x + p.x - p0.x, centre.y + p.y - p0.y));
                fit = { c: [c.lng, c.lat], s: start.s, a: start.a };
            } else {
                const v0 = { x: p0.x - centre.x, y: p0.y - centre.y }, v = { x: p.x - centre.x, y: p.y - centre.y };
                const r0 = Math.hypot(v0.x, v0.y) || 1;
                const turn = (Math.atan2(v.y, v.x) - Math.atan2(v0.y, v0.x)) * 180 / Math.PI;
                fit = { c: start.c, s: start.s * Math.hypot(v.x, v.y) / r0, a: start.a + turn };
            }
            localFits[shown.key] = fit;
            place();
        };
        const up = function () {
            el.removeEventListener("pointermove", move);
            el.removeEventListener("pointerup", up);
            el.removeEventListener("pointercancel", up);
            writeLocal();
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
    });
    // Not a click on the map (which would choose or unchoose things there)
    ["mousedown", "touchstart", "click", "dblclick", "contextmenu"].forEach(type => el.addEventListener(type, function (e) { if (adjusting) e.stopPropagation(); }));
}
