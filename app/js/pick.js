// Picking: which feature the mouse is over, or a click or tap chooses, when
// features overlap (a plan inside a bigger plan, a marker on a plan...).
//
// The browser only reports the shape drawn on top, which may not be the one
// you mean. Instead, every kind of feature that can be chosen signs up here
// with registerPick(), and this looks at all of them under the pointer:
//   - the smallest one wins (points before shapes, small shapes before big),
//     for the mouse-over highlight and card, and for a click;
//   - clicking the same spot again chooses the next one down (and round
//     again), with a note "2 of 3 here" by the pointer;
//   - a double click opens the one the first click chose.
// Layers also draw their biggest features first, so small ones are on top
// and reachable anyway.
//
//   registerPick({
//       key: "plans",
//       on: () => true,                   // Can be picked now (e.g. the layer is showing)
//       hits: (latlng, point) => [{ item, size }],   // Everything under the pointer
//       hover: (item, e) => {},           // Mouse over item (null: over none of these)
//       choose: (item, e) => {},          // Click or tap
//       open: (item, e) => {},            // Double click
//       chosen: () => item                // Optional: the one chosen now (or null)
//   });
// Layers send their click and double-click events here (pickClick,
// pickDouble); the mouse-over comes from the map's own mouse movements.
// Not used by the editor, which has its own picking (edit.js).

import { map } from "./map.js";
import { presetName } from "./presets.js";

const kinds = [];
const DOUBLE_CLICK_MS = 350;   // A second click sooner than this is half of a double click
const SAME_SPOT_PX = 6;

export const pickingOn = presetName !== "edit";

export function registerPick(def) {
    kinds.push(def);
}

// Everything under the pointer, smallest first
function hitsAt(latlng) {
    const point = map.latLngToContainerPoint(latlng);
    const hits = [];
    kinds.forEach(function (kind) {
        if (kind.on && !kind.on()) return;
        kind.hits(latlng, point).forEach(h => hits.push({ kind: kind, item: h.item, size: h.size }));
    });
    return hits.sort((a, b) => a.size - b.size);
}

// ---------- Mouse over ----------

const canHover = window.matchMedia("(hover: hover)");
let hovered = null;   // { kind, item }
let frame = null, lastMove = null;

function setHover(hit, e) {
    if (hovered && (!hit || hit.item !== hovered.item)) hovered.kind.hover(null, e);
    hovered = hit ? { kind: hit.kind, item: hit.item } : null;
    if (hovered) hovered.kind.hover(hovered.item, e);
    map.getContainer().classList.toggle("pick-pointer", !!hovered);
}

function endHover() {
    if (hovered) setHover(null, null);
}

if (pickingOn) {
    map.on("mousemove", function (e) {
        if (!canHover.matches) return;
        lastMove = e;
        if (frame) return;
        frame = requestAnimationFrame(function () {
            frame = null;
            const hits = hitsAt(lastMove.latlng);
            setHover(hits[0] || null, lastMove);
        });
    });
    map.getContainer().addEventListener("mouseleave", endHover);
    window.addEventListener("blur", endHover);
    document.addEventListener("visibilitychange", endHover);
    map.on("movestart zoomstart", endHover);
}

// ---------- Click, click again, double click ----------

let last = null;   // { point, ids, index, time, hit }
const note = document.createElement("div");
note.className = "pick-note";
note.setAttribute("role", "status");
note.hidden = true;
document.body.appendChild(note);
let noteTimer = null;

function showNote(text, e) {
    note.textContent = text;
    note.hidden = false;
    const x = e.originalEvent ? e.originalEvent.clientX : 0, y = e.originalEvent ? e.originalEvent.clientY : 0;
    note.style.left = Math.min(x + 14, innerWidth - note.offsetWidth - 6) + "px";
    note.style.top = Math.min(y + 18, innerHeight - note.offsetHeight - 6) + "px";
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { note.hidden = true; }, 2500);
}

function idsOf(hits) {
    return hits.map(h => h.kind.key + ":" + L.stamp(h.item)).join(",");
}

// A click or tap on a feature (sent by its layer)
export function pickClick(e) {
    L.DomEvent.stopPropagation(e);   // Not a click on empty map
    const hits = hitsAt(e.latlng);
    if (!hits.length) return;
    const now = Date.now();
    const point = e.containerPoint;
    const ids = idsOf(hits);
    const sameSpot = last && last.ids === ids && point.distanceTo(last.point) <= SAME_SPOT_PX;
    if (sameSpot && now - last.time < DOUBLE_CLICK_MS) { last.time = now; return; }   // Half of a double click
    // Still chosen from last time: the next one down; otherwise the top one
    const stillChosen = sameSpot && (!last.hit.kind.chosen || last.hit.kind.chosen() === last.hit.item);
    const index = stillChosen ? (last.index + 1) % hits.length : 0;
    const hit = hits[index];
    last = { point: point, ids: ids, index: index, time: now, hit: hit };
    if (hovered && hovered.item !== hit.item) endHover();
    hit.kind.choose(hit.item, e);
    if (hits.length > 1) showNote(`${index + 1} of ${hits.length} here: click again for the next`, e);
    else note.hidden = true;
}

// A double click or tap on a feature: opens the one the first click chose
export function pickDouble(e) {
    L.DomEvent.stopPropagation(e);   // Not a zoom
    const hit = last && last.hit;
    if (!hit) return;
    hit.kind.open(hit.item, e);
}

// ---------- Shared tests for the layers ----------

// Is the point (lng, lat) inside this GeoJSON Polygon or MultiPolygon?
export function insideGeometry(lng, lat, geometry) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] :
                     geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    return polygons.some(p => insideRing(lng, lat, p[0]) && !p.slice(1).some(hole => insideRing(lng, lat, hole)));
}

function insideRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

// Box and area of a GeoJSON Polygon or MultiPolygon: { box: [w, s, e, n], area }
// (area in square degrees, only for comparing sizes)
export function measureGeometry(geometry) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] :
                     geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    let area = 0;
    polygons.forEach(function (p) {
        p.forEach(function (ring, r) {
            let a = 0;
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
                if (r === 0) {
                    box[0] = Math.min(box[0], ring[i][0]); box[1] = Math.min(box[1], ring[i][1]);
                    box[2] = Math.max(box[2], ring[i][0]); box[3] = Math.max(box[3], ring[i][1]);
                }
            }
            area += (r === 0 ? 1 : -1) * Math.abs(a) / 2;
        });
    });
    return { box: box, area: area };
}
