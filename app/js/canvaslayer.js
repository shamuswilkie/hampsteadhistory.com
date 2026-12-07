// A layer of many shapes drawn by our own code on one canvas: today's tax
// parcels (parcels.js) and the NH Stone Wall Mapper's walls (nhwalls.js).
// There can be tens of thousands of them, too many for Leaflet shapes (each
// keeps several copies of its points, and all are re-projected at every zoom
// step). Their points are kept once, as flat lists of world coordinates
// (worldX, worldY), and `paint` draws those in view.
//
// Drawn for the screen plus a margin around it. While zooming, the last
// drawing only stretches with the map (as Leaflet does with walls and plans,
// so everything keeps pace); it's drawn again when the zoom ends, and while
// gliding out ("overlaysredraw", map.js).

import { map } from "./map.js";

// ---------- World coordinates ----------
// Web Mercator at zoom 0 (the world is 256 across), as Leaflet's map.project(latlng, 0)

const R = 256 / 360;
export function worldX(lng) { return (lng + 180) * R; }
export function worldY(lat) {
    const s = Math.sin(lat * Math.PI / 180);
    return 128 - 128 / Math.PI * 0.5 * Math.log((1 + s) / (1 - s));
}
export function lngOf(x) { return x / R - 180; }
export function latOf(y) { return (2 * Math.atan(Math.exp((128 - y) / 128 * Math.PI)) - Math.PI / 2) * 180 / Math.PI; }

// A GeoJSON ring or line -> Float64Array x,y,x,y..., growing box ([minX, minY, maxX, maxY])
export function flatten(coords, box) {
    const flat = new Float64Array(coords.length * 2);
    coords.forEach(function (c, i) {
        const x = worldX(c[0]), y = worldY(c[1]);
        flat[2 * i] = x; flat[2 * i + 1] = y;
        if (box[0] > x) box[0] = x; if (box[2] < x) box[2] = x;
        if (box[1] > y) box[1] = y; if (box[3] < y) box[3] = y;
    });
    return flat;
}

// Float64Array x,y... -> GeoJSON coordinates
export function unflatten(flat) {
    const out = [];
    for (let i = 0; i < flat.length; i += 2) out.push([lngOf(flat[i]), latOf(flat[i + 1])]);
    return out;
}

// ---------- The layer ----------

const PAD = 0.25;   // Drawn this far past each side of the screen (a share of its size)

// paneName, zIndex: its own map pane (not mouse-sensitive: callers find
// shapes from the pointer's position). paint(ctx, view): draws; view has
// scale and origin (canvas x = world x * scale - origin.x), the world box
// drawn (minX, minY, maxX, maxY) and zooming (true while a zoom is under way).
// Returns { redraw }: draw again soon (after changing the shapes).
export function canvasLayer(paneName, zIndex, paint) {
    const pane = map.createPane(paneName);
    pane.style.zIndex = zIndex;
    pane.style.pointerEvents = "none";
    const canvas = L.DomUtil.create("canvas", "leaflet-zoom-animated", pane);
    const ctx = canvas.getContext("2d");
    let drawnCenter = null, drawnZoom = null, zooming = false, frame = null;

    function draw() {
        if (map._animatingZoom) return;   // updateTransform moves the last drawing meanwhile
        const size = map.getSize();
        const min = map.containerPointToLayerPoint(size.multiplyBy(-PAD)).round();
        const full = size.multiplyBy(1 + 2 * PAD).round();
        const ratio = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(full.x * ratio) || canvas.height !== Math.round(full.y * ratio)) {
            canvas.width = Math.round(full.x * ratio);
            canvas.height = Math.round(full.y * ratio);
            canvas.style.width = full.x + "px";
            canvas.style.height = full.y + "px";
        }
        L.DomUtil.setPosition(canvas, min);
        drawnCenter = map.getCenter();
        drawnZoom = map.getZoom();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const scale = Math.pow(2, drawnZoom);
        const origin = map.getPixelOrigin().add(min);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        paint(ctx, {
            scale: scale, origin: origin, zooming: zooming,
            minX: origin.x / scale, minY: origin.y / scale,
            maxX: (origin.x + full.x) / scale, maxY: (origin.y + full.y) / scale
        });
    }

    function redraw() {
        if (frame) return;
        frame = requestAnimationFrame(function () { frame = null; draw(); });
    }

    // Stretch and shift the last drawing to the view at (center, zoom), as Leaflet's L.Renderer does
    function updateTransform(center, zoom) {
        if (drawnZoom === null) return;
        const scale = map.getZoomScale(zoom, drawnZoom);
        const topLeft = map.getSize().multiplyBy(0.5 + PAD).multiplyBy(-scale)
            .add(map.project(drawnCenter, zoom))
            .subtract(map._getNewPixelOrigin(center, zoom));
        L.DomUtil.setTransform(canvas, topLeft, scale);
    }

    map.on("zoom", () => updateTransform(map.getCenter(), map.getZoom()));   // Each step of a glide or pinch
    map.on("zoomanim", e => updateTransform(e.center, e.zoom));               // Button and double-click zooms
    map.on("zoomstart", function () { zooming = true; draw(); });            // paint may leave things out meanwhile
    map.on("zoomend", function () { zooming = false; redraw(); });
    map.on("moveend viewreset resize", redraw);
    map.on("overlaysredraw", draw);
    return { redraw: redraw, pane: pane };
}

// Adds a flat line (or ring) to the canvas path
export function tracePath(ctx, flat, scale, origin) {
    ctx.moveTo(flat[0] * scale - origin.x, flat[1] * scale - origin.y);
    for (let i = 2; i < flat.length; i += 2) ctx.lineTo(flat[i] * scale - origin.x, flat[i + 1] * scale - origin.y);
}
