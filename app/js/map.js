// The Leaflet map: saved view, zooming (wheel, buttons, drag to zoom), and the
// zoom / locate / home buttons.
//
// Map layers ("panes") stack in this order, lowest first. Each feature file
// creates its own pane:
//   basemaps (all tiles, including the NH aerials) 200 -> lidar 420 -> plans 430
//   -> walls 450 -> wallsNotThere 451

import { saved, saveSettings } from "./settings.js";

// The whole town of Hampstead, NH: the box around its boundary (NH DOT town
// boundaries, from NH GRANIT). A first visit and the home button show all of
// it, at whatever zoom fits the screen (about 13 on a desktop, 12 on a phone).
const TOWN_BOUNDS = L.latLngBounds([42.8535, -71.2194], [42.9123, -71.1065]);
const TOWN_PADDING = [10, 10];   // Pixels kept clear around the town

export function showWholeTown() {
    map.fitBounds(TOWN_BOUNDS, { padding: TOWN_PADDING });
}

const hasSavedView = Array.isArray(saved.center) && saved.center.length === 2 &&
                     saved.center.every(Number.isFinite) && Number.isFinite(saved.zoom);

// ---------- Zoom steps ----------
// The map can stop between whole zoom levels (one whole level doubles or
// halves the scale). A mouse wheel notch, the + / - buttons and the keyboard's
// + / - move ZOOM_STEP; with Ctrl held, a wheel notch or a button press moves
// FINE_STEP. Trackpads and pinches zoom smoothly, as far as you move.
export const ZOOM_STEP = 0.5;
export const FINE_STEP = 0.1;

// Tiled layers (aerials, LiDAR, topo...) come in whole zoom levels. Between
// levels Leaflet would switch to the nearest level, dropping the tiles on
// screen (and any still loading) and asking for a new set every other half
// step, which flashes. Instead a layer keeps its tile level, enlarging its
// tiles, while the map is up to TILE_STRETCH levels closer in than that
// level; otherwise it takes the level just below the map's zoom (rounding up
// from .6). Tiles are never shrunk, which would need more of them.
const TILE_STRETCH = 0.6;   // Tiles shown up to about 1.5 times their size

function tileLevelFor(zoom, current) {
    if (current !== undefined && zoom >= current && zoom - current <= TILE_STRETCH) return current;
    return Math.floor(zoom + 0.4);
}
const originalSetView = L.GridLayer.prototype._setView;
const originalClampZoom = L.GridLayer.prototype._clampZoom;
L.GridLayer.include({
    _setView: function (center, zoom, noPrune, noUpdate) {
        this._viewZoom = zoom;
        try { return originalSetView.call(this, center, zoom, noPrune, noUpdate); }
        finally { this._viewZoom = undefined; }
    },
    _clampZoom: function (tileZoom) {
        const z = this._viewZoom;
        if (z !== undefined) tileZoom = tileLevelFor(z, this._tileZoom);
        return originalClampZoom.call(this, tileZoom);
    }
});

export const map = L.map("map", {
    maxZoom: 20,
    zoomSnap: 0,             // Any zoom, not only whole levels
    zoomDelta: ZOOM_STEP,    // + / - buttons and keys; also double click
    scrollWheelZoom: false,  // The wheel is handled below
    zoomControl: false,   // Added below in the bottom-right corner instead
    fadeAnimation: false  // Show tiles as soon as they load (no fade-in), so switching
                          // to a basemap that's already stored in the browser is instant
});

// Last saved view, or the whole town
if (hasSavedView) map.setView(saved.center, saved.zoom);
else showWholeTown();

// Remember the map position and zoom whenever the user pans or zooms
map.on("moveend", function () {
    const c = map.getCenter();
    saveSettings({ center: [c.lat, c.lng], zoom: map.getZoom() });
});

// Home button: back to the whole town
const HomeControl = L.Control.extend({
    options: { position: "bottomright" },

    onAdd: function () {
        const bar = L.DomUtil.create("div", "leaflet-bar leaflet-control home-control");
        const button = L.DomUtil.create("a", "home-button", bar);
        button.href = "#";
        button.title = "Back to Hampstead";
        button.setAttribute("role", "button");
        button.setAttribute("aria-label", "Back to Hampstead");
        button.innerHTML =
            '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
            '<path fill="currentColor" d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>';

        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.on(button, "click", function (e) {
            L.DomEvent.preventDefault(e);
            showWholeTown();
        });
        return bar;
    }
});

// The lowest row of the bottom-right buttons, on screen (the home button on a
// desktop, the whole row on a phone): the loading notice lines up with it
// (loading.js) and the basemap list stops above it (basemaps.js)
export function bottomButtonsRow() {
    const controls = [...document.querySelectorAll(".leaflet-bottom.leaflet-right .leaflet-control")]
        .filter(el => !el.classList.contains("leaflet-control-attribution") && el.offsetParent !== null)
        .map(el => el.getBoundingClientRect())
        .filter(r => r.height > 0);
    if (!controls.length) return null;
    const lowest = Math.max(...controls.map(r => r.bottom));
    const row = controls.filter(r => r.bottom > lowest - 4);
    return {
        top: Math.min(...row.map(r => r.top)),
        bottom: lowest,
        left: Math.min(...row.map(r => r.left))
    };
}

// Bottom-right corner, stacked above the attribution, from the top:
// + / -, then "show me where I am", then home.
// (Leaflet stacks bottom-corner controls upward, so they're added bottom first.)
// On phones and small screens base.css lays them out in one row instead:
// - +, home, then "show me where I am" in the corner.
new HomeControl().addTo(map);
// The device's GPS (or a receiver feeding it through mock locations): without
// enableHighAccuracy, browsers may give a rough Wi-Fi/cell-tower position instead;
// maximumAge 0, a fresh fix each time rather than a remembered one
L.control.locate({
    position: "bottomright",
    locateOptions: { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
}).addTo(map);

// + / -: ZOOM_STEP a press, FINE_STEP with Ctrl (or ⌘ on a Mac)
const zoomButtons = L.control.zoom({
    position: "bottomright",
    zoomInTitle: "Zoom in (Ctrl: a little)",
    zoomOutTitle: "Zoom out (Ctrl: a little)"
});
zoomButtons._zoomIn = function (e) {
    if (!this._disabled && this._map._zoom < this._map.getMaxZoom()) this._map.zoomIn(e && (e.ctrlKey || e.metaKey) ? FINE_STEP : ZOOM_STEP);
};
zoomButtons._zoomOut = function (e) {
    if (!this._disabled && this._map._zoom > this._map.getMinZoom()) this._map.zoomOut(e && (e.ctrlKey || e.metaKey) ? FINE_STEP : ZOOM_STEP);
};
zoomButtons.addTo(map);

// ---------- Mouse wheel, trackpad and pinch ----------
// Zooming glides smoothly toward a goal: each wheel notch moves the goal
// ZOOM_STEP (FINE_STEP with Ctrl, which otherwise would zoom the whole page),
// trackpad scrolling moves it in proportion, and a trackpad pinch (which
// browsers send as a Ctrl-wheel with small steps) as far as you pinch. The map
// eases toward the goal frame by frame, keeping the spot under the pointer
// still, the way a pinch on a phone does: everything moves together, and
// tiles are only rebuilt once it stops. (Done as Leaflet's own pinch zoom
// does, with its _moveStart / _move / _moveEnd.)
const NOTCH_PX = 100;       // A wheel notch, in the browser's units (lines are about 33)
const EASE = 0.3;           // Share of the way to the goal moved each frame
const SETTLE_MS = 200;      // Done this long after the last wheel step, once at the goal
const REDRAW_MS = 150;      // While zooming out, overlays are redrawn this often
let goal = null, wheelPoint = null, wheelLatLng = null, lastWheel = 0, frame = null, moved = false;
let lastRedraw = 0, redrawZoom = null;

// Walls, plans and markers are drawn for the area on screen (plus a margin)
// and only shrink with the map while zooming out, leaving the rest of the
// screen empty until the zoom ends. While gliding out they're redrawn for the
// whole screen every REDRAW_MS. (Leaflet's own redraw at the end of a zoom.)
function redrawOverlays() {
    Object.values(map._layers).forEach(function (layer) {
        if (!(layer instanceof L.Renderer)) return;
        const pane = layer.options.pane && map.getPane(layer.options.pane);
        if (pane && pane.style.display === "none") return;   // Hidden while zooming (nhwalls.js)
        layer._onZoomEnd();
        layer._update();
    });
    map.fire("overlaysredraw");   // For layers drawn their own way (parcels.js)
}

map.getContainer().addEventListener("wheel", function (e) {
    e.preventDefault();   // No page scrolling, and no page zoom with Ctrl
    let dy = e.deltaY || (e.shiftKey ? e.deltaX : 0);
    if (e.deltaMode === 1) dy *= 33;          // Lines
    else if (e.deltaMode === 2) dy *= 300;    // Pages
    if (!dy) return;
    const notch = e.deltaMode !== 0 || Math.abs(dy) >= NOTCH_PX / 2;
    const change = e.ctrlKey && !notch
        ? -dy / 100 / Math.LN2                                                 // Pinch: as far as pinched
        : -dy / NOTCH_PX * (e.ctrlKey || e.metaKey ? FINE_STEP : ZOOM_STEP);  // Notches, trackpad scrolling

    const point = map.mouseEventToContainerPoint(e);
    if (goal === null) {
        // A new glide: stop any other movement, and remember the spot under the pointer
        map.stop();
        goal = map.getZoom();
        moved = false;
    }
    if (!wheelPoint || point.distanceTo(wheelPoint) > 2) {
        wheelPoint = point;
        wheelLatLng = map.containerPointToLatLng(point);
    }
    goal = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), goal + change));
    lastWheel = performance.now();
    if (!frame) frame = requestAnimationFrame(glide);
}, { passive: false });

function glide() {
    frame = null;
    const now = map.getZoom();
    let zoom = now + (goal - now) * EASE;
    if (Math.abs(goal - zoom) < 0.002) zoom = goal;
    if (zoom !== now) {
        // Keep wheelLatLng under the pointer
        const offset = wheelPoint.subtract(map.getSize().divideBy(2));
        const center = map.unproject(map.project(wheelLatLng, zoom).subtract(offset), zoom);
        if (!moved) { map._moveStart(true, false); moved = true; }
        // As a pinch: layers only shift and scale what they have, without
        // starting their tiles over each frame
        map._move(center, zoom, { pinch: true });
        const t = performance.now();
        if (redrawZoom === null) redrawZoom = now;
        if (zoom < redrawZoom - 0.2 && t - lastRedraw > REDRAW_MS) {
            redrawOverlays();
            lastRedraw = t;
            redrawZoom = zoom;
        }
    }
    if (zoom !== goal || performance.now() - lastWheel < SETTLE_MS) {
        frame = requestAnimationFrame(glide);
        return;
    }
    // Arrived, and the wheel has stopped: finish (tiles load, overlays redraw, the view is saved)
    goal = null;
    wheelPoint = null;
    redrawZoom = null;
    if (moved) map._moveEnd(true);
}

// Dragging the map takes over from a glide
map.on("dragstart", function () {
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    if (goal !== null && moved) map._moveEnd(true);
    goal = null;
    wheelPoint = null;
    redrawZoom = null;
});

// ---------- Drag to zoom ----------
// Smooth zooming by dragging, about the spot first pressed, using the glide
// above:
//   - right mouse button drag (as in ArcGIS and other GIS programs), or Ctrl
//     (⌘ on a Mac) + left drag: up zooms in, down zooms out;
//   - phones and tablets: tap twice and keep the finger down, then slide:
//     down zooms in, up zooms out (as in Google and Apple Maps).
// A press that doesn't move does what it did before (a right click, a Ctrl
// click, a double tap that zooms in).
const DRAG_PX_PER_LEVEL = 150;     // Mouse: pixels of dragging for one zoom level
const TOUCH_PX_PER_LEVEL = 120;    // Finger: the same
const DRAG_START_PX = 4;           // Moving less than this is still a click
const DOUBLE_TAP_MS = 300, DOUBLE_TAP_PX = 30;

// Aim the glide at a zoom, about a point (container pixels)
function aimZoom(point, latlng, zoom) {
    if (goal === null) { map.stop(); moved = false; }
    wheelPoint = point;
    wheelLatLng = latlng;
    goal = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zoom));
    lastWheel = performance.now();
    if (!frame) frame = requestAnimationFrame(glide);
}

// After a drag-zoom, the click (or right-click menu) that ends it is dropped
function swallowNext(type) {
    const stop = e => { e.preventDefault(); e.stopPropagation(); };
    window.addEventListener(type, stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener(type, stop, { capture: true }), 400);
}

const mapBox = map.getContainer();

mapBox.addEventListener("pointerdown", function (e) {
    if (e.pointerType !== "mouse") return;
    const right = e.button === 2;
    const ctrlLeft = e.button === 0 && (e.ctrlKey || e.metaKey);
    if (!right && !ctrlLeft) return;
    if (e.target.closest(".leaflet-control, .leaflet-marker-icon, .leaflet-popup")) return;   // Buttons, the editor's points...
    const start = map.mouseEventToContainerPoint(e);
    const startLatLng = map.containerPointToLatLng(start);
    const startZoom = map.getZoom();
    let zooming = false;
    const panning = map.dragging.enabled();
    if (ctrlLeft && panning) map.dragging.disable();   // Not a pan

    function onMove(ev) {
        const dy = start.y - map.mouseEventToContainerPoint(ev).y;
        if (!zooming && Math.abs(dy) < DRAG_START_PX) return;
        zooming = true;
        aimZoom(start, startLatLng, startZoom + dy / DRAG_PX_PER_LEVEL);
    }
    function onUp() {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        if (ctrlLeft && panning) map.dragging.enable();
        if (zooming) swallowNext(right ? "contextmenu" : "click");
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
});

// One finger: tap, then press again and slide
let lastTap = null;   // { time, x, y }

mapBox.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1) { lastTap = null; return; }
    const t = e.touches[0];
    const now = performance.now();
    const second = lastTap && now - lastTap.time < DOUBLE_TAP_MS &&
                   Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < DOUBLE_TAP_PX;
    lastTap = { time: now, x: t.clientX, y: t.clientY };
    if (!second || e.target.closest(".leaflet-control")) return;
    lastTap = null;

    const start = map.mouseEventToContainerPoint(t);
    const startLatLng = map.containerPointToLatLng(start);
    const startZoom = map.getZoom();
    const startY = t.clientY;
    let zooming = false;

    function onMove(ev) {
        if (ev.touches.length !== 1) return onEnd();
        const dy = ev.touches[0].clientY - startY;   // Down: in
        if (!zooming && Math.abs(dy) < DRAG_START_PX * 2) return;
        if (!zooming) {
            zooming = true;
            map.dragging.disable();
            map.doubleClickZoom.disable();   // The double tap that started this isn't also a zoom-in
        }
        ev.preventDefault();
        aimZoom(start, startLatLng, startZoom + dy / TOUCH_PX_PER_LEVEL);
    }
    function onEnd() {
        mapBox.removeEventListener("touchmove", onMove);
        mapBox.removeEventListener("touchend", onEnd);
        mapBox.removeEventListener("touchcancel", onEnd);
        if (zooming) {
            map.dragging.enable();
            setTimeout(() => map.doubleClickZoom.enable(), DOUBLE_TAP_MS + 100);
        }
    }
    mapBox.addEventListener("touchmove", onMove, { passive: false });
    mapBox.addEventListener("touchend", onEnd);
    mapBox.addEventListener("touchcancel", onEnd);
}, { passive: true });
