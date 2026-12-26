// Town boundary markers and the town line
//
// The markers (app/data/TownBoundaryMarkers.geojson) are the stones and posts
// along Hampstead's town line. Their ID says where they are:
//   - three towns' letters (AHP, DaHK, ADH...) for a marker where three towns meet;
//   - two towns' letters and a number (HP1, HP2...) for the markers in between,
//     numbered from one three-town marker to the next ("AH5a" comes after "AH5").
// A marker with OffTownLine: true (set in the editor) isn't on the line: it's
// drawn, but the line doesn't go through it.
// The town line is drawn straight from marker to marker in that order, all the
// way round, so it always follows the markers.
//
// Markers with Longitude/Latitude filled in have been located with GPS; the
// others are where they're thought to be, still to be measured (a yellow rim).
//
// Photos: a marker's Photos field lists its photos (in assets/images/TownBoundaryMarkers/)
// in gallery order, and Photo names the one shown in its tooltip (the first if
// empty). Both are set in the editor. Copies for the website are made by
// tools/build_photo_copies.py, which lists them in app/data/Photos.json.
//
// Hovering a marker shows a short card with its photo (and turns it orange).
// Clicking (or tapping) it shows its full card in the bottom-left corner, like
// the plans', with links to its photos and its plans' images; double-clicking
// opens them all in the gallery (photos first, then the plans), and while the
// gallery is open a single click shows that marker's instead. The full card's
// arrow buttons step to the next marker round the line, clockwise or
// anticlockwise. Under the mouse or chosen, a marker's stretches of the town
// line (the towns it's on, other than Hampstead) glow yellow, and so does a
// stretch with the mouse on it (it isn't clickable), with its town's name.
//
// On the map page (not the editor), search (search.js) finds markers and
// stretches of the line by the neighbouring town's name.
// The All / Lines / Off buttons are in panel.js (Lines: the town line without the markers).

import { map } from "./map.js";
import { saved, saveSettings, sharedPick } from "./settings.js";
import { fetchJSON } from "./utils.js";
import { preset } from "./presets.js";
import { openGallery, isGalleryOpen, showGalleryMessage } from "../../assets/gallery/gallery.js";
import { compareFor, pairFadeHtml } from "./photopairs.js";
import { pairLabel } from "./photocatalog.js";
import { planGalleryItems, planHasImages, unpinPlan } from "./plans.js";
import { highlight, HIGHLIGHT } from "./highlight.js";
import { registerPick, pickClick, pickDouble, pickingOn } from "./pick.js";
import { registerSearch, searchState, searchMode } from "./search.js";

// "ALL", "LINES" or "OFF" ("ON" is the old name for "ALL")
function markersChoice(val) {
    if (val === "ON") return "ALL";
    return ["ALL", "LINES", "OFF"].includes(val) ? val : null;
}
export const startMarkers = markersChoice(saved.markers) || markersChoice(preset.defaults.markers) || "ALL";

const PHOTO_FOLDER = "TownBoundaryMarkers";
const PHOTOS_DIR = new URL(`../../assets/images/${PHOTO_FOLDER}/`, import.meta.url);

map.createPane("townline").style.zIndex = 445;   // Above the plans (430), below the walls (450)
const labelPane = map.createPane("townlineLabels");   // Glowing stretches' town names: above the walls, below the markers
labelPane.style.zIndex = 455;
labelPane.style.pointerEvents = "none";
map.createPane("markers").style.zIndex = 460;    // Above the walls

// ---------- Look ----------

const LINE_COLOR = "#000000";         // The town line, over a gray band
const LINE_HALO = "#9e9e9e";
const MARKER_FILL = "#8a8a8a";
const MEASURED_RIM = "#ffffff";       // Located with GPS
const UNMEASURED_RIM = "#ffd54f";     // Still to be measured
const OFF_LINE_RIM = "#d32f2f";       // Not on the town line
// A marker's stretches of the line: the gray band turns yellow; at a corner
// marker (three towns), the stretch the clockwise arrow leads into is yellow
// and the anticlockwise one green (the card's arrows match). Each glowing
// stretch is labelled with its town's name, in its colour, beside the line
// on that town's side.
const GLOW_CW = "#FFDD27";
const GLOW_CCW = "#4FA83A";
const GLOW_OPACITY = 0.78;
const HOME_TOWN = "Hampstead";
// Under the mouse, and with its card open: the shared highlight (highlight.js)
// for a solid feature: bright rim, darker solid middle
const HOVER = highlight("hover", true);
const HIGHLIGHT_MATCH = HIGHLIGHT.match;
const CHOSEN = highlight("chosen", true);

function markerStyle(props, state) {
    const triple = townsOf(props).length > 2;
    const offLine = isExtra(props);
    const found = state ? null : searchLook(markerSearch.get(props));
    return Object.assign({
        pane: "markers",
        radius: triple ? 8 : 6,
        color: offLine ? OFF_LINE_RIM : isMeasured(props) ? MEASURED_RIM : UNMEASURED_RIM,
        weight: 2.5,
        opacity: 1,
        fillColor: MARKER_FILL,
        fillOpacity: 1,
        snapIgnore: true,   // The editor (edit.js) has its own layer to snap to
        pmIgnore: true
    }, state === "chosen" ? CHOSEN : state === "hover" ? HOVER : {}, state ? { weight: 3 } : {}, found || {});
}

// ---------- Search (search.js) ----------
// By the neighbouring towns (not Hampstead: every marker is on its line)

const markerSearch = new WeakMap();   // A marker's properties -> what search looks in

export function neighboursOf(props) {
    return townsOf(props).filter(t => t.toLowerCase() !== HOME_TOWN.toLowerCase());
}

// Extra style for a marker or stretch from the search: green if it matches;
// grayed or hidden otherwise, as chosen
const GHOSTED = { color: "#A0A0A0", fillColor: "#C4C4C4" };
const HIDDEN = { opacity: 0, fillOpacity: 0 };
function searchState_(searchProps) {
    return searchProps ? searchState(searchProps, "bounds") : null;
}
function searchLook(searchProps) {
    const state = searchState_(searchProps);
    if (state === "match") return highlight("match", true);
    if (state === "other") return searchMode() === "hide" ? HIDDEN : searchMode() === "ghost" ? GHOSTED : null;
    return null;
}
function hiddenBySearch(searchProps) {
    return searchMode() === "hide" && searchState_(searchProps) === "other";
}

registerSearch({
    key: "bounds", one: "boundary marker", many: "boundary markers", mapOnly: true, order: 1,
    hint: "Boundary markers: neighbouring towns",
    fields: [{ field: "towns", label: "Neighbouring town", list: true }],
    features: function () {
        const out = [];
        markersLayer.eachLayer(m => { const sp = markerSearch.get(m.feature.properties); if (sp) out.push(sp); });
        return out;
    },
    on: () => map.hasLayer(lineLayer),
    shown: () => map.hasLayer(markersLayer)
});

map.on("searchchange", function () {
    markersLayer.eachLayer(m => m.setStyle(markerStyle(m.feature.properties, m === chosen ? "chosen" : m === hoveredMarker ? "hover" : null)));
    stretches.forEach(styleStretch);
});

// ---------- Reading the data ----------

export function isMeasured(props) {
    return props.Longitude != null && props.Latitude != null && props.Longitude !== "" && props.Latitude !== "";
}

export function townsOf(props) {
    return String(props.Towns || "").split("-").map(s => s.trim()).filter(Boolean);
}

// ID ending: number and letter ("AH5b" -> 5, "b")
function idParts(id) {
    const m = String(id || "").match(/(\d+)([a-z]?)$/);
    return m ? { number: Number(m[1]), letter: m[2] } : { number: 0, letter: "" };
}

// Not on the town line (the editor's "Off the town line" box)
export function isExtra(props) {
    return props.OffTownLine === true;
}

function splitList(value) {
    return String(value == null ? "" : value).split(",").map(s => s.trim()).filter(Boolean);
}

function latlngOf(feature) {
    const c = feature.geometry.type === "MultiPoint" ? feature.geometry.coordinates[0] : feature.geometry.coordinates;
    return L.latLng(c[1], c[0]);
}

// The town line: the markers on it, in order all the way round. Each stretch
// between two towns runs from one three-town marker to the next; its markers
// go in number order, from the three-town marker nearer to number 1.
// Returns { ring: [features], problems: [text] }.
export function townLine(features) {
    const problems = [];
    const onLine = features.filter(f => !isExtra(f.properties) && townsOf(f.properties).length >= 2);
    const triples = onLine.filter(f => townsOf(f.properties).length > 2);
    const stretches = new Map();   // "Atkinson|Hampstead" -> markers
    onLine.filter(f => townsOf(f.properties).length === 2).forEach(function (f) {
        const key = townsOf(f.properties).slice().sort().join("|");
        if (!stretches.has(key)) stretches.set(key, []);
        stretches.get(key).push(f);
    });

    // Each stretch: its two end markers and the markers between, in order
    const links = [];   // { a, b, between: [features from a to b] }
    const pairs = new Set(stretches.keys());
    // Stretches with no markers between still join their two three-town markers
    triples.forEach(function (t1, i) {
        triples.slice(i + 1).forEach(function (t2) {
            const shared = townsOf(t1.properties).filter(t => townsOf(t2.properties).includes(t));
            if (shared.length === 2) pairs.add(shared.slice().sort().join("|"));
        });
    });
    pairs.forEach(function (key) {
        const towns = key.split("|");
        const ends = triples.filter(t => towns.every(town => townsOf(t.properties).includes(town)));
        const between = (stretches.get(key) || []).slice().sort(function (x, y) {
            const a = idParts(x.properties.ID), b = idParts(y.properties.ID);
            return a.number - b.number || a.letter.localeCompare(b.letter);
        });
        if (ends.length !== 2) {
            problems.push(`The ${towns.join("–")} line needs two three-town markers at its ends; found ${ends.length}`);
            return;
        }
        let [a, b] = ends;
        if (between.length && latlngOf(between[0]).distanceTo(latlngOf(b)) < latlngOf(between[0]).distanceTo(latlngOf(a))) {
            [a, b] = [b, a];   // Number 1 is next to a
        }
        links.push({ a: a, b: b, between: between });
    });

    // Walk round from one three-town marker to the next
    if (!links.length) return { ring: [], problems: problems };
    const ring = [];
    const used = new Set();
    let at = links[0].a;
    for (let guard = 0; guard < links.length; guard++) {
        const link = links.find((l, i) => !used.has(i) && (l.a === at || l.b === at));
        if (!link) break;
        used.add(links.indexOf(link));
        const forward = link.a === at;
        ring.push(at);
        ring.push(...(forward ? link.between : link.between.slice().reverse()));
        at = forward ? link.b : link.a;
    }
    if (at !== links[0].a) problems.push("The town line doesn't close: a three-town marker or a stretch of the line is missing");
    if (used.size < links.length) problems.push("Some stretches of the town line aren't joined to the rest");
    return { ring: ring, problems: problems };
}

// ---------- Photos ----------

let photoSizes = {};   // File name -> { name, width, height } (from app/data/Photos.json)

fetchJSON(new URL("../data/Photos.json", import.meta.url), function (data) {
    photoSizes = (data.folders && data.folders[PHOTO_FOLDER]) || {};
});

function photoUrl(sub, file) {
    // A photo in a subfolder is named by its path, e.g. "Schools/District 4.jpg"
    return new URL(sub + String(file).split("/").map(encodeURIComponent).join("/"), PHOTOS_DIR).href;
}

// URLs for a photo: the website copies if they've been made, else the photo itself
export function photoUrls(file) {
    const info = photoSizes[file];
    const stem = file.replace(/\.[^.]+$/, "");
    return info ? {
        screen: photoUrl("screen/", stem + ".webp"),
        thumb: photoUrl("thumbs/", stem + ".webp"),
        original: photoUrl("", file), width: info.width, height: info.height
    } : { screen: photoUrl("", file), thumb: photoUrl("", file), original: photoUrl("", file) };
}

// A photo not on the website (e.g. listed before the photo itself was put
// live): hidden in the marker cards instead of a broken picture. The editor's
// cards handle this themselves (edit.js), so they're left alone.
document.addEventListener("error", function (e) {
    const img = e.target;
    if (img.tagName === "IMG" && img.classList.contains("marker-tip-photo") && !img.closest(".edit-tip")) {
        (img.closest("a[data-photos]") || img).hidden = true;
    }
}, true);

export function photosOf(props) {
    return splitList(props.Photos);
}

function thumbnailOf(props) {
    const photos = photosOf(props);
    return props.Photo && photos.includes(props.Photo) ? props.Photo : photos[0] || null;
}

// The gallery's images for a marker: its photos, then its plans' images.
// starts: where its photos and each plan begin.
function galleryFor(props) {
    const items = photosOf(props).map(function (file) {
        const u = photoUrls(file);
        return { src: u.screen, thumb: u.thumb, original: u.original, width: u.width, height: u.height, caption: file.split("/").pop(),
                 compare: compareFor(file, photoSizes, photoUrls, (tag, inNames) => pairLabel(file, tag, inNames)) };   // A Then & Now pair (photopairs.js)
    });
    const starts = { photos: 0 };
    const plans = planGalleryItems(splitList(props.Plans));
    Object.keys(plans.starts).forEach(n => { starts[n] = items.length + plans.starts[n]; });
    return { items: items.concat(plans.items), starts: starts };
}

// In the open gallery: this marker's images, or a note that it has none (the
// gallery stays open, so stepping on to one with images shows them again)
function showImagesOrNone(props) {
    if (!showImages(props, null, "same")) {
        showGalleryMessage(`Boundary marker ${props.ID}`, "No photos or plan images for this marker yet.");
    }
}

// at: "photos", a plan number, or nothing (all, as tiles)
function showImages(props, at, layout) {
    const { items, starts } = galleryFor(props);
    if (!items.length) return false;
    openGallery({
        title: `Boundary marker ${props.ID}`,
        items: items,
        start: at && at in starts ? starts[at] : 0,
        layout: layout || (at ? "single" : "tiles")
    });
    return true;
}

// ---------- Tooltip ----------

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// GPS-located or not (with the position), and the old ID
function whereHtml(props) {
    const gps = isMeasured(props)
        ? `Located with GPS: ${Number(props.Latitude).toFixed(6)}, ${Number(props.Longitude).toFixed(6)}`
        : "Still to be measured (position approximate)";
    return `<div class="marker-tip-where ${isMeasured(props) ? "measured" : "unmeasured"}">${esc(gps)}</div>` +
        (props["ID-OLD"] != null && props["ID-OLD"] !== "" ? `<div class="marker-tip-old">Old ID: ${esc(props["ID-OLD"])}</div>` : "");
}

// A marker's photo in its tooltip and card (a Then & Now pair fades)
function markerPhotoHtml(file, props) {
    const pair = compareFor(file, photoSizes, photoUrls);
    const alt = `alt="Photo of marker ${esc(props.ID)}"`;
    return pair ? pairFadeHtml(pair, `class="marker-tip-photo" ${alt}`, true)
        : `<img class="marker-tip-photo" src="${esc(photoUrls(file).thumb)}" ${alt}>`;
}

function tooltipHtml(props) {
    const thumb = thumbnailOf(props);
    const photos = photosOf(props);
    const towns = townsOf(props);
    const rows = [];
    if (props.Plans) rows.push(`<div class="marker-tip-plans">Plans: ${esc(splitList(props.Plans).join(", "))}</div>`);
    if (props.Notes) rows.push(`<div class="marker-tip-notes">${esc(props.Notes)}</div>`);
    return `
        <div class="marker-tip-title">${esc(props.ID)}</div>
        <div class="marker-tip-towns">${esc(towns.join(" · "))}${isExtra(props) ? " (not on the town line)" : ""}</div>
        ${whereHtml(props)}
        ${rows.join("")}
        ${thumb ? markerPhotoHtml(thumb, props) : ""}
        ${photos.length ? `<div class="marker-tip-more">${photos.length} photo${photos.length > 1 ? "s" : ""}: double-click to view</div>` : ""}
    `;
}

// The details card: beside the marker, kept inside the map
const canHover = window.matchMedia("(hover: hover)");
const card = document.createElement("div");
card.className = "marker-tip";
card.setAttribute("role", "tooltip");
document.body.appendChild(card);
let cardMarker = null;

function placeCard() {
    if (!cardMarker) return;
    const box = map.getContainer().getBoundingClientRect();
    const p = map.latLngToContainerPoint(cardMarker.getLatLng());
    const w = card.offsetWidth, h = card.offsetHeight, GAP = 14, EDGE = 8;
    let x = p.x + GAP;
    if (x + w > box.width - EDGE) x = p.x - GAP - w;                       // No room on the right
    x = Math.max(EDGE, Math.min(x, box.width - w - EDGE));
    const y = Math.max(EDGE, Math.min(p.y - h / 2, box.height - h - EDGE));
    card.style.left = Math.round(box.left + x) + "px";
    card.style.top = Math.round(box.top + y) + "px";
}

function showCard(marker) {
    cardMarker = marker;
    card.innerHTML = tooltipHtml(marker.feature.properties);
    card.classList.add("visible");
    placeCard();
    const img = card.querySelector("img");
    if (img) img.addEventListener("load", placeCard);   // Taller once the photo is in
}

function hideCard() {
    cardMarker = null;
    card.classList.remove("visible");
}

map.on("click movestart zoomstart", hideCard);   // The short card
map.getContainer().addEventListener("mouseleave", hideCard);

// ---------- Drawing ----------

const markersLayer = L.featureGroup();
const lineLayer = L.featureGroup();

let tooltipsOn = true;
let chooseOverride = null;
let current = null;   // The data on show

let hiddenId = null;   // The marker the editor is moving (drawn by the editor instead)

function draw(data) {
    current = data;
    markersLayer.clearLayers();
    lineLayer.clearLayers();
    const features = (data.features || []).filter(f => f.geometry && f.geometry.coordinates && f.geometry.coordinates.length);
    const { ring } = townLine(features);
    ringOrder = ring;
    ringClockwise = isClockwise(ring.map(latlngOf));
    stretches = stretchesOf(ring);
    stretches.forEach(function (stretch) {
        const options = { pane: "townline", interactive: false, snapIgnore: true, pmIgnore: true };
        stretch.halo = L.polyline(stretch.latlngs, options).addTo(lineLayer);
        stretch.line = L.polyline(stretch.latlngs, options).addTo(lineLayer);
        styleStretch(stretch);
    });
    features.forEach(function (f) {
        markerSearch.set(f.properties, { towns: neighboursOf(f.properties).join(", ") });
        if (hiddenId !== null && f.properties.id === hiddenId) return;
        const marker = L.circleMarker(latlngOf(f), markerStyle(f.properties));
        marker.feature = f;
        if (chosen && chosen.feature.properties.id === f.properties.id) {
            chosen = marker;
            marker.setStyle(markerStyle(f.properties, "chosen"));
        }
        marker.on("click", onClick);
        marker.on("dblclick", onDoubleClick);
        marker.addTo(markersLayer);
    });
}

// ---------- The town line, by stretch ----------
// Each stretch runs between Hampstead and one neighbouring town, from
// marker to marker round the line.

let ringOrder = [];          // The markers on the line, in order round it (features)
let ringClockwise = true;    // Which way round that order goes
let stretches = [];          // { town, latlngs, halo, line, search }

function stretchesOf(ring) {
    const out = [];
    if (ring.length < 3) return out;
    for (let i = 0; i < ring.length; i++) {   // The last runs back to the first: all the way round
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const shared = neighboursOf(a.properties).filter(t => neighboursOf(b.properties).includes(t));
        const town = shared[0] || "";
        const last = out[out.length - 1];
        if (last && last.town === town) last.latlngs.push(latlngOf(b));
        else out.push({ town: town, latlngs: [latlngOf(a), latlngOf(b)], search: { towns: town } });
    }
    return out;
}

function styleStretch(stretch) {
    const state = searchState_(stretch.search);
    const how = searchMode();
    const hidden = state === "other" && how === "hide";
    const gray = state === "other" && how === "ghost";
    const green = state === "match";
    stretch.halo.setStyle({
        color: stretch.glow || (green ? HIGHLIGHT_MATCH.dark : LINE_HALO),
        weight: 7, opacity: hidden ? 0 : stretch.glow ? GLOW_OPACITY : gray ? 0.4 : 0.8
    });
    stretch.line.setStyle({
        color: green ? HIGHLIGHT_MATCH.edge : gray ? "#A0A0A0" : LINE_COLOR,
        weight: 2.5, opacity: hidden ? 0 : 1, dashArray: "14 5 3 5"
    });
}

// Shoelace sum over the screen-like coordinates (x east, y south): positive when clockwise
function isClockwise(latlngs) {
    let sum = 0;
    for (let i = 0; i < latlngs.length; i++) {
        const a = latlngs[i], b = latlngs[(i + 1) % latlngs.length];
        sum += (b.lng - a.lng) * (b.lat + a.lat);
    }
    return sum > 0;
}

// A corner marker's two towns: which stretch the clockwise arrow leads into,
// and which the anticlockwise ({ cw, ccw }), or null for other markers
function sidesOf(props) {
    const towns = neighboursOf(props);
    if (towns.length !== 2) return null;
    const i = ringOrder.findIndex(f => f.properties.id === props.id);
    if (i < 0 || ringOrder.length < 2) return { cw: towns[0], ccw: towns[1] };   // Not on the line: either way
    const step = ringClockwise ? 1 : ringOrder.length - 1;
    const next = ringOrder[(i + step) % ringOrder.length];
    const cw = towns.find(t => neighboursOf(next.properties).includes(t)) || towns[0];
    return { cw: cw, ccw: towns.find(t => t !== cw) };
}

// The colour each of a marker's towns glows in
function glowColours(props) {
    const sides = sidesOf(props);
    const out = {};
    if (sides) { out[sides.cw] = GLOW_CW; out[sides.ccw] = GLOW_CCW; }
    else neighboursOf(props).forEach(t => { out[t] = GLOW_CW; });
    return out;
}

// A marker's stretches glow (their gray band) while it's under the mouse or chosen
function updateGlow() {
    const marker = hoveredMarker || chosen;
    const colours = marker ? glowColours(marker.feature.properties) : {};
    // A stretch under the mouse glows too (yellow, unless a marker's already colouring it)
    if (hoveredStretch && !colours[hoveredStretch.town]) colours[hoveredStretch.town] = GLOW_CW;
    let changed = false;
    stretches.forEach(function (s) {
        const glow = (!hiddenBySearch(s.search) && colours[s.town]) || null;
        if (glow !== (s.glow || null)) { s.glow = glow; styleStretch(s); changed = true; }
    });
    if (changed) updateLabels();
}

// ---------- A stretch under the mouse ----------
// Pointing at the town line (with or without the markers) makes that stretch
// glow and shows its town's name. Only that: the line isn't clickable.

const LINE_HOVER_PX = 6;   // This close to the line counts as on it
let hoveredStretch = null;

function setHoveredStretch(stretch) {
    if (stretch === hoveredStretch) return;
    hoveredStretch = stretch;
    updateGlow();
}

function stretchAt(point) {
    let best = null, bestDistance = LINE_HOVER_PX;
    stretches.forEach(function (s) {
        if (!s.town || hiddenBySearch(s.search)) return;
        let prev = null;
        s.latlngs.forEach(function (ll) {
            const p = map.latLngToContainerPoint(ll);
            if (prev) {
                const d = L.LineUtil.pointToSegmentDistance(point, prev, p);
                if (d < bestDistance) { bestDistance = d; best = s; }
            }
            prev = p;
        });
    });
    return best;
}

map.on("mousemove", function (e) {
    if (!canHover.matches || !tooltipsOn || !map.hasLayer(lineLayer)) return setHoveredStretch(null);
    setHoveredStretch(stretchAt(e.containerPoint));
});
map.getContainer().addEventListener("mouseleave", () => setHoveredStretch(null));

// ---------- Town names on glowing stretches ----------
// Sized with the map (LABEL_PX at LABEL_ZOOM), on the straight run of the
// stretch nearest its middle that fits the whole name, turned to follow it,
// on that town's side of the line.

const labelLayer = L.layerGroup().addTo(map);
const LABEL_ZOOM = 12.92;    // At this zoom the names are LABEL_PX tall...
const LABEL_PX = 16;
const LABEL_MIN_PX = 7;      // ...and hidden when they'd be smaller than this
const STRAIGHT_DEG = 20;     // A run of the line counts as straight while it strays less than this

const measure = document.createElement("canvas").getContext("2d");
measure.font = `bold ${LABEL_PX}px sans-serif`;

// The names' size for the current zoom, in --town-label (town-label in markers.css)
function sizeLabels() {
    const px = LABEL_PX * Math.pow(2, map.getZoom() - LABEL_ZOOM);
    labelPane.style.setProperty("--town-label", px.toFixed(2) + "px");
    labelPane.style.display = px < LABEL_MIN_PX ? "none" : "";
}
map.on("zoom zoomend viewreset", sizeLabels);
sizeLabels();

const LABEL_GAP = 3;          // Clear space between the line's band and the name, in pixels at LABEL_ZOOM
const HALF_BOX = 0.58;       // Half the name's box height, as a share of its size (normal line height)

function updateLabels() {
    labelLayer.clearLayers();
    if (!map.hasLayer(lineLayer)) return;
    stretches.filter(s => s.glow && s.town).forEach(function (s) {
        // The town's side: outside Hampstead, on the left of the way round if
        // that's clockwise, else on the right (+1: below the name's baseline direction)
        const place = labelPlace(s.latlngs, measure.measureText(s.town).width, ringClockwise ? -1 : 1);
        if (!place) return;
        // From the line's middle: half its band (on screen), then the gap, how far the
        // line strays toward the name under it, and half the name's height (with the map)
        const k = ((LABEL_GAP + place.stray) / LABEL_PX + HALF_BOX).toFixed(3);
        const html = `<span class="town-label" style="color:${s.glow};transform:rotate(${place.angle.toFixed(1)}deg) ` +
            `translate(-50%, calc(-50% + ${place.side} * (3.5px + ${k} * var(--town-label))))">${esc(s.town)}</span>`;
        L.marker(place.latlng, {
            pane: "townlineLabels", interactive: false, keyboard: false,
            icon: L.divIcon({ className: "town-label-anchor", html: html, iconSize: [0, 0] })
        }).addTo(labelLayer);
    });
}

// Where a name `width` pixels long (at LABEL_ZOOM) goes on a line, on the
// given side of it (+1 right of the way the line runs, -1 left):
//   - centred on the straight run nearest the line's middle that has room for it
//     (else the longest run), at a point on the line itself;
//   - turned to the line's direction over the length the name covers, kept upright;
//   - stray: how far (pixels at LABEL_ZOOM) the line bulges toward the name under it.
function labelPlace(latlngs, width, side) {
    const pts = latlngs.map(ll => map.project(ll, LABEL_ZOOM));
    if (pts.length < 2) return null;
    const along = [0];
    for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const total = along[along.length - 1];
    if (!total) return null;
    const heading = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

    // The point on the line at a distance along it
    function pointAt(d) {
        d = Math.max(0, Math.min(total, d));
        let i = 1;
        while (i < pts.length - 1 && along[i] < d) i++;
        const a = pts[i - 1], b = pts[i], seg = along[i] - along[i - 1];
        const t = seg ? (d - along[i - 1]) / seg : 0;
        return L.point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    }

    // Straight runs: from point i to point j, straying less than STRAIGHT_DEG from the run's first segment
    const runs = [];
    for (let i = 0; i < pts.length - 1;) {
        const first = heading(pts[i], pts[i + 1]);
        let j = i + 1;
        while (j < pts.length - 1 && turn(heading(pts[j], pts[j + 1]), first) < STRAIGHT_DEG) j++;
        runs.push({ i: i, j: j, length: along[j] - along[i], middle: (along[i] + along[j]) / 2 });
        i = j;
    }
    const fits = runs.filter(r => r.length >= width * 1.4);   // With room to spare
    const run = fits.length
        ? fits.reduce((a, b) => Math.abs(b.middle - total / 2) < Math.abs(a.middle - total / 2) ? b : a)
        : runs.reduce((a, b) => b.length > a.length ? b : a);

    // The stretch of line under the name, its direction, and the name's middle on the line
    const from = run.middle - width / 2, to = run.middle + width / 2;
    const start = pointAt(from), end = pointAt(to), centre = pointAt(run.middle);
    let angle = heading(start, end);
    if (angle > 90 || angle < -90) { angle += angle > 0 ? -180 : 180; side = -side; }   // Kept upright
    // How far the line comes toward the name's side of that direction, under the name
    const r = angle * Math.PI / 180, nx = -Math.sin(r), ny = Math.cos(r);   // The name's "below"
    const under = [start, end];
    for (let i = 0; i < pts.length; i++) if (along[i] > from && along[i] < to) under.push(pts[i]);
    let stray = 0;
    under.forEach(p => { stray = Math.max(stray, side * ((p.x - centre.x) * nx + (p.y - centre.y) * ny)); });
    return { latlng: map.unproject(centre, LABEL_ZOOM), angle: angle, side: side, stray: stray };
}

// A colour, see-through like the glow, as a background
function tint(colour) {
    const n = parseInt(colour.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${GLOW_OPACITY})`;
}

// The next marker round the line from this one: "cw" or "ccw" (null if it's not on the line)
function stepFrom(marker, way) {
    const i = ringOrder.findIndex(f => f.properties.id === marker.feature.properties.id);
    if (i < 0 || ringOrder.length < 2) return null;
    const forward = (way === "cw") === ringClockwise;
    const next = ringOrder[(i + (forward ? 1 : ringOrder.length - 1)) % ringOrder.length];
    let found = null;
    markersLayer.eachLayer(m => { if (m.feature.properties.id === next.properties.id) found = m; });
    return found;
}

// A click or double click on a marker: pick.js chooses among everything
// there (a marker on a plan...); the editor does its own choosing
function onClick(e) {
    L.DomEvent.stopPropagation(e);
    if (chooseOverride) return chooseOverride(e);
    pickClick(e);
}

function onDoubleClick(e) {
    L.DomEvent.stopPropagation(e);   // Not a zoom
    if (chooseOverride) return;
    pickDouble(e);
}

function clickMarker(marker) {
    hideCard();
    choose(marker);
    // With the gallery open, a click shows this marker's images instead
    if (isGalleryOpen()) showImagesOrNone(marker.feature.properties);
}

function openMarker(marker) {
    choose(marker);
    showImages(marker.feature.properties, null, isGalleryOpen() ? "same" : null);
}

// Mouse over a marker (pick.js decides which, when things overlap)
let hoveredMarker = null;
function hoverMarker(marker) {
    if (!canHover.matches || !tooltipsOn) marker = null;   // Off in the editor, which highlights for itself
    if (hoveredMarker === marker) return;
    if (hoveredMarker && hoveredMarker !== chosen) hoveredMarker.setStyle(markerStyle(hoveredMarker.feature.properties));
    hoveredMarker = marker;
    updateGlow();
    if (!marker) return hideCard();
    if (marker !== chosen) marker.setStyle(markerStyle(marker.feature.properties, "hover"));
    showCard(marker);
}

// ---------- Picking (pick.js) ----------

const PICK_SLACK_PX = 4;   // A little beyond a marker's edge still counts

registerPick({
    key: "markers",
    on: () => pickingOn && map.hasLayer(markersLayer),
    hits: function (latlng, point) {
        const found = [];
        markersLayer.eachLayer(function (marker) {
            const d = map.latLngToContainerPoint(marker.getLatLng()).distanceTo(point);
            if (hiddenBySearch(markerSearch.get(marker.feature.properties))) return;   // Hidden by the search
            if (d <= marker.getRadius() + PICK_SLACK_PX) found.push({ item: marker, size: d / 1e9 });   // Points before shapes; nearest first
        });
        return found;
    },
    hover: marker => hoverMarker(marker),
    choose: clickMarker,
    open: openMarker,
    chosen: () => chosen
});

// ---------- The full card (bottom-left corner, where the plans' card goes) ----------

const fullCard = document.createElement("div");
fullCard.className = "plan-info pinned marker-card";
fullCard.setAttribute("role", "status");
document.body.appendChild(fullCard);
let chosen = null;   // The marker whose card is open

function fullCardHtml(props) {
    const photos = photosOf(props);
    const thumb = thumbnailOf(props);
    const plans = splitList(props.Plans);
    const plansHtml = plans.map(n => planHasImages(n)
        ? `<a href="#" class="plan-info-link" data-plan="${esc(n)}" title="View this plan">${esc(n)}</a>`
        : esc(n)).join(", ");
    const count = galleryFor(props).items.length;
    const onLine = ringOrder.some(f => f.properties.id === props.id);
    const sides = onLine ? sidesOf(props) : null;   // A corner marker: arrows tinted like its stretches
    return `
        <div class="plan-info-title">Boundary marker ${esc(props.ID)}</div>
        <div class="plan-info-owner">${esc(townsOf(props).join(" · "))}${isExtra(props) ? " (not on the town line)" : ""}</div>
        ${whereHtml(props)}
        ${props.Notes ? `<div class="marker-tip-notes">${esc(props.Notes)}</div>` : ""}
        ${plans.length ? `<table class="plan-info-plans"><tr><th>${plans.length > 1 ? "Plans" : "Plan"}</th><td>${plansHtml}</td></tr></table>` : ""}
        ${thumb ? `<a href="#" data-photos title="View the photo${photos.length > 1 ? "s" : ""}">${markerPhotoHtml(thumb, props)}</a>` : ""}
        ${photos.length ? `<a href="#" class="plan-info-view-all" data-photos>${photos.length} photo${photos.length > 1 ? "s" : ""}</a>` : ""}
        ${count > photos.length && count > 1 ? `<a href="#" class="plan-info-view-all" data-view-all>View all ${count} images</a>` : ""}
        ${onLine ? `<div class="marker-step" role="group" aria-label="Next marker round the town line">
            <button type="button" data-step="cw" title="Next marker clockwise" aria-label="Next marker clockwise"${sides ? ` style="background:${tint(GLOW_CW)}"` : ""}>${CW_ICON}</button>
            <button type="button" data-step="ccw" title="Next marker anticlockwise" aria-label="Next marker anticlockwise"${sides ? ` style="background:${tint(GLOW_CCW)}"` : ""}>${CCW_ICON}</button>
        </div>` : ""}
        <button type="button" class="plan-info-close" aria-label="Close">&times;</button>
    `;
}

// Round arrows, mirror images: clockwise from 5 o'clock the long way round to 2;
// anticlockwise from 7 o'clock the long way round to 10
const ARROW_SVG = '<svg viewBox="-1 -1 26 26" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">';
const CW_ICON = ARROW_SVG + '<path d="M16 18.93A8 8 0 1 1 18.93 8"/><polyline points="14.15 6.72 18.93 8 20.21 3.22"/></svg>';
const CCW_ICON = ARROW_SVG + '<path d="M8 18.93A8 8 0 1 0 5.07 8"/><polyline points="9.85 6.72 5.07 8 3.79 3.22"/></svg>';

function choose(marker) {
    if (chosen && chosen !== marker) chosen.setStyle(markerStyle(chosen.feature.properties));
    chosen = marker;
    marker.setStyle(markerStyle(marker.feature.properties, "chosen"));
    unpinPlan();
    // A parcel's card closes (parcels.js); an open history lists the histories (history.js)
    map.fire("markerchosen", { historyTitle: `Boundary marker ${marker.feature.properties.ID}` });
    fullCard.innerHTML = fullCardHtml(marker.feature.properties);
    fullCard.classList.add("visible");
    fullCard.scrollTop = 0;
    updateGlow();
}

function unchoose() {
    if (chosen) chosen.setStyle(markerStyle(chosen.feature.properties));
    chosen = null;
    fullCard.classList.remove("visible");
    updateGlow();
}

fullCard.addEventListener("click", function (e) {
    if (e.target.closest(".plan-info-close")) return unchoose();
    const step = e.target.closest("[data-step]");
    if (step && chosen) {
        const next = stepFrom(chosen, step.dataset.step);
        if (next) {
            choose(next);
            if (!map.getBounds().pad(-0.1).contains(next.getLatLng())) map.panTo(next.getLatLng());
            if (isGalleryOpen()) showImagesOrNone(next.feature.properties);
        }
        return;
    }
    const link = e.target.closest("[data-plan], [data-photos], [data-view-all]");
    if (!link || !chosen) return;
    e.preventDefault();
    showImages(chosen.feature.properties, link.dataset.plan || (link.hasAttribute("data-photos") ? "photos" : null));
});

map.on("click planchosen parcelchosen landmarkchosen", unchoose);   // Empty map, or a plan, parcel or landmark chosen

let dataReplaced = false;
fetchJSON(new URL("../data/TownBoundaryMarkers.geojson", import.meta.url), function (data) {
    if (dataReplaced) return;
    draw(data);
    // A shared link's marker (settings.js): its card opens, if markers are showing
    if (sharedPick && sharedPick.kind === "marker" && map.hasLayer(markersLayer)) {
        markersLayer.eachLayer(function (marker) {
            if (marker.feature.properties.id === sharedPick.id) choose(marker);
        });
    }
});

// The marker whose card is open, for a shared link (share.js)
export function chosenMarkerId() {
    return chosen ? chosen.feature.properties.id : null;
}

// "ALL" (line and markers), "LINES" (just the line) or "OFF"
export function setMarkers(val) {
    val = markersChoice(val) || "OFF";
    if (val === "OFF") map.removeLayer(lineLayer); else lineLayer.addTo(map);
    if (val === "ALL") markersLayer.addTo(map); else { map.removeLayer(markersLayer); hideCard(); unchoose(); }
    if (val === "OFF") hoveredStretch = null;
    updateGlow();
    updateLabels();
    saveSettings({ markers: val });
    map.fire("markerschange");   // For the editor (edit.js)
}

// ---------- For the editor (edit.js) ----------

// hide: the id of a marker to leave out (the line still goes through it)
export function setMarkersData(data, hide) {
    dataReplaced = true;
    hiddenId = hide == null ? null : hide;
    draw(data);
}

export function markersShown() {
    return map.hasLayer(markersLayer);
}

// While set, a click on a marker goes to this function instead
export function overrideMarkerChoice(fn) {
    chooseOverride = fn;
}

// The short card and orange highlight on or off (off in the editor, which
// highlights only the layer being edited, and whose form shows the details)
export function setMarkerTooltips(on) {
    tooltipsOn = on;
    if (!on) { hideCard(); unchoose(); }
}
