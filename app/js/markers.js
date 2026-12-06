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
// gallery is open a single click shows that marker's instead. The All / Lines / Off buttons are in panel.js
// (Lines: the town line without the markers).

import { map } from "./map.js";
import { saved, saveSettings, sharedPick } from "./settings.js";
import { fetchJSON } from "./utils.js";
import { preset } from "./presets.js";
import { openGallery, closeGallery, isGalleryOpen } from "../../assets/gallery/gallery.js";
import { planGalleryItems, planHasImages, unpinPlan } from "./plans.js";
import { highlight } from "./highlight.js";
import { registerPick, pickClick, pickDouble, pickingOn } from "./pick.js";

// "ALL", "LINES" or "OFF" ("ON" is the old name for "ALL")
function markersChoice(val) {
    if (val === "ON") return "ALL";
    return ["ALL", "LINES", "OFF"].includes(val) ? val : null;
}
export const startMarkers = markersChoice(saved.markers) || markersChoice(preset.defaults.markers) || "ALL";

const PHOTO_FOLDER = "TownBoundaryMarkers";
const PHOTOS_DIR = new URL(`../../assets/images/${PHOTO_FOLDER}/`, import.meta.url);

map.createPane("townline").style.zIndex = 445;   // Above the plans (430), below the walls (450)
map.createPane("markers").style.zIndex = 460;    // Above the walls

// ---------- Look ----------

const LINE_COLOR = "#000000";         // The town line, over a gray band
const LINE_HALO = "#9e9e9e";
const MARKER_FILL = "#8a8a8a";
const MEASURED_RIM = "#ffffff";       // Located with GPS
const UNMEASURED_RIM = "#ffd54f";     // Still to be measured
const OFF_LINE_RIM = "#d32f2f";       // Not on the town line
// Under the mouse, and with its card open: the shared highlight (highlight.js)
// for a solid feature: bright rim, darker solid middle
const HOVER = highlight("hover", true);
const CHOSEN = highlight("chosen", true);

function markerStyle(props, state) {
    const triple = townsOf(props).length > 2;
    const offLine = isExtra(props);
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
    }, state === "chosen" ? CHOSEN : state === "hover" ? HOVER : {}, state ? { weight: 3 } : {});
}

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
    return new URL(sub + encodeURIComponent(file), PHOTOS_DIR).href;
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
        return { src: u.screen, thumb: u.thumb, original: u.original, width: u.width, height: u.height, caption: file };
    });
    const starts = { photos: 0 };
    const plans = planGalleryItems(splitList(props.Plans));
    Object.keys(plans.starts).forEach(n => { starts[n] = items.length + plans.starts[n]; });
    return { items: items.concat(plans.items), starts: starts };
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
        ${thumb ? `<img class="marker-tip-photo" src="${esc(photoUrls(thumb).thumb)}" alt="Photo of marker ${esc(props.ID)}">` : ""}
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
    if (ring.length > 1) {
        const latlngs = ring.map(latlngOf);
        latlngs.push(latlngs[0]);   // All the way round
        const options = { pane: "townline", interactive: false, snapIgnore: true, pmIgnore: true };
        L.polyline(latlngs, Object.assign({ color: LINE_HALO, weight: 7, opacity: 0.8 }, options)).addTo(lineLayer);
        L.polyline(latlngs, Object.assign({ color: LINE_COLOR, weight: 2.5, opacity: 1, dashArray: "14 5 3 5" }, options)).addTo(lineLayer);
    }
    features.forEach(function (f) {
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
    if (isGalleryOpen() && !showImages(marker.feature.properties, null, "same")) closeGallery();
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
    return `
        <div class="plan-info-title">Boundary marker ${esc(props.ID)}</div>
        <div class="plan-info-owner">${esc(townsOf(props).join(" · "))}${isExtra(props) ? " (not on the town line)" : ""}</div>
        ${whereHtml(props)}
        ${props.Notes ? `<div class="marker-tip-notes">${esc(props.Notes)}</div>` : ""}
        ${plans.length ? `<table class="plan-info-plans"><tr><th>${plans.length > 1 ? "Plans" : "Plan"}</th><td>${plansHtml}</td></tr></table>` : ""}
        ${thumb ? `<a href="#" data-photos title="View the photo${photos.length > 1 ? "s" : ""}"><img class="marker-tip-photo" src="${esc(photoUrls(thumb).thumb)}" alt="Photo of marker ${esc(props.ID)}"></a>` : ""}
        ${photos.length ? `<a href="#" class="plan-info-view-all" data-photos>${photos.length} photo${photos.length > 1 ? "s" : ""}</a>` : ""}
        ${count > photos.length && count > 1 ? `<a href="#" class="plan-info-view-all" data-view-all>View all ${count} images</a>` : ""}
        <button type="button" class="plan-info-close" aria-label="Close">&times;</button>
    `;
}

function choose(marker) {
    if (chosen && chosen !== marker) chosen.setStyle(markerStyle(chosen.feature.properties));
    chosen = marker;
    marker.setStyle(markerStyle(marker.feature.properties, "chosen"));
    unpinPlan();
    fullCard.innerHTML = fullCardHtml(marker.feature.properties);
    fullCard.classList.add("visible");
    fullCard.scrollTop = 0;
}

function unchoose() {
    if (chosen) chosen.setStyle(markerStyle(chosen.feature.properties));
    chosen = null;
    fullCard.classList.remove("visible");
}

fullCard.addEventListener("click", function (e) {
    if (e.target.closest(".plan-info-close")) return unchoose();
    const link = e.target.closest("[data-plan], [data-photos], [data-view-all]");
    if (!link || !chosen) return;
    e.preventDefault();
    showImages(chosen.feature.properties, link.dataset.plan || (link.hasAttribute("data-photos") ? "photos" : null));
});

map.on("click planchosen", unchoose);   // Empty map, or a plan chosen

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
