// Photo locations: where photos were taken from, and which way the camera
// pointed (app/data/PhotoLocations.geojson).
//
// Each location is a point with:
//   Description  shown on hover, with its main photo
//   Type         optional: what it shows, from the landmarks' types (a school,
//                a church...): on hover, and searched
//   Direction    which way the camera pointed, in degrees clockwise from
//                north (0 north, 90 east...)
//   Photos       its photos (from the landmarks' photo folder, the same files
//                the landmarks show), in gallery order; Photo, the main one
//
// On the map each is a camera seen from above, its lens pointing the way the
// camera pointed; one with a Then & Now pair among its photos (photopairs.js)
// is a video camera instead. They get smaller as the map zooms out, and
// zoomed out (below 16) ones near each other gather into a numbered circle,
// as the landmarks do (not in the editor). A faint cone shows what it saw while the pointer
// is on it or its photos are open. Clicking one opens its photos in the
// gallery (Then & Now buttons and all). The panel's Photos row: All, Then &
// Now (only those with a pair) or Off. Search (search.js) finds them by
// description, type, year or photo name.
//
// The editor (edit.js) places them, aims them (a handle to drag round) and
// fills in their details.

import { map } from "./map.js";
import { saved, saveSettings } from "./settings.js";
import { preset, presetName } from "./presets.js";
import { fetchJSON } from "./utils.js";
import { openGallery, galleryKey } from "../../assets/gallery/gallery.js";
import { landmarkPhotoUrls, landmarkGalleryItem, TYPES, clusterSearchClass } from "./landmarks.js";
import { registerSearch, searchState, searchMode, searchDataChanged } from "./search.js";
import { pairFor, pairFadeHtml } from "./photopairs.js";
import { streetViewOn, streetViewAt, streetViewGalleryItem } from "./streetview.js";
import { loadCatalog, photoTitle } from "./photocatalog.js";

const available = preset.defaults.photos !== undefined;
const editing = presetName === "edit";

function photosChoice(val) {
    return ["ALL", "THENNOW", "OFF"].includes(val) ? val : null;
}
export const startPhotoSpots = available ? (photosChoice(saved.photos) || photosChoice(preset.defaults.photos) || "ALL") : "OFF";
export const photoSpotsAvailable = available;
let choice = "OFF";

// ---------- Photos (the landmarks' folder) ----------

const PHOTO_FOLDER = "photos";
let photoSizes = null;   // Photos.json's entries for the folder, once read

function splitList(value) {
    return String(value == null ? "" : value).split(/[;,]/).map(s => s.trim()).filter(Boolean);
}

export function photoSpotPhotos(props) {
    return splitList(props.Photos);
}

function mainPhoto(props) {
    const photos = photoSpotPhotos(props);
    return props.Photo && photos.includes(props.Photo) ? props.Photo : photos[0] || null;
}

// Whether any of its photos has a Then & Now pair: in Photos.json, or (the
// editor) among the photos in the local folder, before Photos.json has them
let localPhotoNames = null;
function hasPair(props) {
    if (!photoSizes && !localPhotoNames) return false;
    return photoSpotPhotos(props).some(file => pairFor(file, photoSizes, localPhotoNames));
}

// The editor: the photos in the local folder (new ones aren't in Photos.json
// until they're pushed), so a camera turns into a video camera straight away
export function setLocalPhotoNames(names) {
    localPhotoNames = names && names.length ? new Set(names) : null;
}

function esc(s) {
    return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// ---------- The icon ----------
// 96 px square, the camera in the middle (the point), turned to its
// Direction; the cone (what it saw) shows on hover or while its photos are open

const SIZE = 96, MID = SIZE / 2;
const CAMERA = `
    <rect x="-10" y="-5" width="20" height="14" rx="3" class="ps-body"/>
    <rect x="-4.5" y="-11" width="9" height="7" rx="1.5" class="ps-body"/>
    <circle cx="0" cy="2" r="3.2" class="ps-glass"/>
    <rect x="5" y="-7.5" width="3.5" height="2.5" rx="0.8" class="ps-body"/>`;
// The video camera: the camera's body, with a flared lens in front, an
// eyepiece behind and a play symbol on top (and its own colour)
const VIDEO = `
    <rect x="-10" y="-5" width="20" height="14" rx="3" class="ps-body"/>
    <path d="M-4 -5 L-7.5 -12 L7.5 -12 L4 -5 Z" class="ps-body"/>
    <rect x="-3.5" y="9" width="7" height="3.5" rx="1" class="ps-body"/>
    <path d="M-2.6 -1.2 L3.8 2 L-2.6 5.2 Z" class="ps-glass"/>`;
const CAM_SCALE = 1.5;   // The camera's size (its shapes above are drawn at 1)
const CONE_ANGLE = 28, CONE_LENGTH = 52;   // Half the view's width (degrees), and its reach (px)
const CONE = (function () {
    const a = CONE_ANGLE * Math.PI / 180;
    const x = Math.sin(a) * CONE_LENGTH, y = -Math.cos(a) * CONE_LENGTH;
    return `<path d="M0 0 L${x.toFixed(1)} ${y.toFixed(1)} A${CONE_LENGTH} ${CONE_LENGTH} 0 0 0 ${(-x).toFixed(1)} ${y.toFixed(1)} Z" class="ps-cone"/>`;
}());

export function photoSpotIconSvg(props, size) {
    const direction = Number(props.Direction) || 0;
    const video = hasPair(props);
    const s = size || SIZE;
    return `<svg viewBox="0 0 ${SIZE} ${SIZE}" width="${s}" height="${s}" aria-hidden="true">
        <g transform="translate(${MID} ${MID}) rotate(${direction})"><g class="ps-scale">${CONE}<g class="ps-cam" transform="scale(${CAM_SCALE})">${video ? VIDEO : CAMERA}</g></g></g></svg>`;
}

// Its type's label (the landmarks' types), or null
function typeLabel(props) {
    return props.Type && TYPES[props.Type] ? TYPES[props.Type].label : null;
}

// How many photos it has, beside the camera when there's more than one (shown
// only zoomed well in: photospots.css, ps-counts on the map)
function countHtml(props) {
    const n = photoSpotPhotos(props).length;
    return n > 1 ? `<span class="ps-count" title="${n} photos">${n}</span>` : "";
}

function iconFor(props, look) {
    return L.divIcon({
        className: "ps-icon" + (hasPair(props) ? " ps-video" : "") + (look && look.on ? " ps-on" : "") + (look && look.edit ? " ps-edit" : "") +
            (look && look.search ? " ps-" + look.search : ""),
        html: photoSpotIconSvg(props) + countHtml(props),
        iconSize: [SIZE, SIZE],
        iconAnchor: [MID, MID]
    });
}

// The one being edited (edit.js): itself, with its cone showing
export function photoSpotEditIcon(props) {
    return iconFor(props, { on: true, edit: true });
}

// ---------- The layer ----------

const canHover = window.matchMedia("(hover: hover)");
// Zoomed out, ones near each other gather into a numbered circle (as the
// landmarks do); the editor shows every one, to click
const group = L.markerClusterGroup && !editing ? L.markerClusterGroup({
    maxClusterRadius: 45,
    disableClusteringAtZoom: 16,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    iconCreateFunction: function (c) {
        return L.divIcon({ className: "lm-cluster ps-cluster" + clusterSearchClass(c), html: `<div>${c.getChildCount()}</div>`, iconSize: [34, 34] });
    }
}) : L.featureGroup();

// Smaller as the map zooms out (photospots.css reads --ps-scale)
function scaleFor(zoom) {
    if (zoom >= 18) return 1;
    if (zoom >= 17) return 0.82;
    if (zoom >= 16) return 0.68;
    return 0.56;
}
const COUNTS_ZOOM = 18;   // The number of photos shows from here in
function updateScale() {
    map.getContainer().style.setProperty("--ps-scale", scaleFor(map.getZoom()));
    map.getContainer().classList.toggle("ps-counts", map.getZoom() >= COUNTS_ZOOM);
}
map.on("zoomend", updateScale);
updateScale();
const all = [];               // { marker, props }
let choiceOverride = null;    // The editor's click (edit.js)

function pointOf(geometry) {
    if (!geometry) return null;
    if (geometry.type === "Point") return geometry.coordinates;
    if (geometry.type === "MultiPoint" && geometry.coordinates.length) return geometry.coordinates[0];   // As the editor saves them
    return null;
}

const keyOf = props => "photospot:" + props.id;

function tooltipHtml(props) {
    const file = mainPhoto(props);
    let photo = "";
    const pair = file && landmarkGalleryItem(file).compare;
    if (pair) {
        const k = Math.min(220 / (pair.width || 220), 180 / (pair.height || 180));
        const size = pair.width && pair.height ? ` width="${Math.round(pair.width * k)}" height="${Math.round(pair.height * k)}"` : "";
        photo = pairFadeHtml(pair, `class="marker-tip-photo"${size} alt=""`, true);   // Its Then & Now, fading
    } else if (file) {
        const u = landmarkPhotoUrls(file);
        let size = "";
        if (u.width && u.height) {
            const k = Math.min(220 / u.width, 180 / u.height);
            size = ` width="${Math.round(u.width * k)}" height="${Math.round(u.height * k)}"`;   // Its size from the start: the tooltip doesn't grow over the icon
        }
        photo = `<img class="marker-tip-photo" src="${esc(u.thumb)}"${size} alt="">`;
    }
    const n = photoSpotPhotos(props).length;
    return (props.Description ? `<div class="ps-tip-text">${esc(props.Description)}</div>` : "") +
        (typeLabel(props) ? `<div class="ps-tip-year">${esc(typeLabel(props))}</div>` : "") +
        photo +
        `<div class="ps-tip-more">${n ? `${n} photo${n > 1 ? "s" : ""}${hasPair(props) ? ", with Then &amp; Now" : ""}: click to view` : "No photos yet"}</div>`;
}

// The tooltip goes on the side away from where the camera points, clear of its cone
function tipSide(props) {
    const d = ((Number(props.Direction) || 0) % 360 + 360) % 360;
    if (d >= 315 || d < 45) return { direction: "bottom", offset: [0, 24] };
    if (d < 135) return { direction: "left", offset: [-24, 0] };
    if (d < 225) return { direction: "top", offset: [0, -24] };
    return { direction: "right", offset: [24, 0] };
}

// Its photos, then Street View from where it stands, facing its way, if
// Google has any there (streetview.js)
async function showPhotos(props, latlng) {
    if (galleryKey() === keyOf(props)) return;   // Showing already
    const photos = photoSpotPhotos(props);
    const items = photos.map(landmarkGalleryItem);
    if (streetViewOn && latlng && props.NoStreetView !== true) {   // Unless turned off for this camera
        const found = await streetViewAt(latlng.lat, latlng.lng);
        if (found.ok) items.push(streetViewGalleryItem(latlng.lat, latlng.lng, props.Direction, found));
    }
    if (!items.length) return;
    if (galleryKey() === keyOf(props)) return;   // Opened while Google was asked
    const main = mainPhoto(props);
    openGallery({
        title: props.Description || "Photos",
        key: keyOf(props),
        items: items,
        start: Math.max(0, photos.indexOf(main)),
        layout: items.length > 1 ? "tiles" : "single"
    });
}

// Where a camera really is: while its numbered circle is opened out ("spiderfied")
// the marker is drawn moved along a line, but Street View and the rest go by its own spot
function homeOf(marker) {
    return marker._preSpiderfyLatlng || marker.getLatLng();
}

function draw(data) {
    group.clearLayers();
    all.length = 0;
    (data.features || []).forEach(function (f) {
        const point = pointOf(f.geometry);
        if (!point) return;
        const props = f.properties || {};
        const marker = L.marker([point[1], point[0]], { icon: iconFor(props), keyboard: true, riseOnHover: true });
        marker.feature = f;
        // What search looks through (a copy: the editor's data stays as it is)
        const search = Object.assign({}, props, {
            TypeLabel: typeLabel(props),
            PhotoNames: photoSpotPhotos(props).map(f => f.split("/").pop().replace(/\.[^.]+$/, "")).join(", ") || null,
            PhotoTitles: photoSpotPhotos(props).map(photoTitle).join(", ") || null
        });
        const entry = { marker: marker, props: props, search: search, look: "" };
        if (canHover.matches && !editing) {
            marker.bindTooltip(() => tooltipHtml(props), Object.assign({ className: "ps-tip" }, tipSide(props)));
            marker.on("tooltipopen", function () {   // Ask Google about Street View ahead of a click
                if (streetViewOn && props.NoStreetView !== true) streetViewAt(homeOf(marker).lat, homeOf(marker).lng);
            });
            marker.on("tooltipopen", function (e) {
                const img = e.tooltip.getElement().querySelector("img");
                if (img && !img.complete) img.addEventListener("load", () => e.tooltip.update(), { once: true });
            });
        }
        marker.on("click", function (e) {
            if (choiceOverride) { choiceOverride(e); return; }
            // To the middle of the map, and again once the gallery beside it has opened (the map narrower)
            const ll = marker.getLatLng();   // Where it's drawn (moved out, if its circle is opened out)
            map.panTo(ll);
            Promise.resolve(showPhotos(props, homeOf(marker))).then(() => setTimeout(function () {
                map.invalidateSize({ pan: false });   // The map's new width, the gallery docked beside it
                map.panTo(ll);
            }, 350));
        });
        marker.on("dblclick", e => L.DomEvent.stopPropagation(e));   // Not the map's zoom
        all.push(entry);
    });
    searchDataChanged();
    refresh();
}

// "match" or "ghost" while a search is on, "hidden" (Hide others), or ""
function searchLook(e) {
    const s = searchState(e.search, "photospots");
    if (s === "match") return "match";
    if (s === "other") return searchMode() === "hide" ? "hidden" : searchMode() === "ghost" ? "ghost" : "";
    return "";
}

// On the map, by the Photos row (search aside)
function shows(props) {
    if (choice === "OFF") return false;
    if (choice === "THENNOW" && !hasPair(props)) return false;
    return true;
}

function refresh() {
    const add = [], out = [];
    let looksChanged = false;
    all.forEach(function (e) {
        const look = searchLook(e);
        if (look !== e.look) {
            looksChanged = true;
            e.look = look;
            e.marker.setIcon(iconFor(e.props, { search: look === "hidden" ? "" : look }));
        }
        e.marker.searchLook = look;   // For the numbered circles (landmarks.js clusterSearchClass)
        const on = shows(e.props) && look !== "hidden";
        if (on && !group.hasLayer(e.marker)) add.push(e.marker);
        if (!on && group.hasLayer(e.marker)) out.push(e.marker);
    });
    // All at once: the numbered circles are worked out once
    if (out.length) group.removeLayers ? group.removeLayers(out) : out.forEach(m => group.removeLayer(m));
    if (add.length) group.addLayers ? group.addLayers(add) : add.forEach(m => group.addLayer(m));
    // Their circles' rings and fading (only while on the map: markercluster has no circles otherwise)
    if (looksChanged && group.refreshClusters && map.hasLayer(group)) group.refreshClusters();
    markOpen();
    map.fire("photospotschange");
}

// The one whose photos are open shows its cone (or the one that took the
// photo showing in the photo browser: setBrowsedPhoto)
let browsedFile = null;
let panTimer = null;
function markOpen() {
    const key = galleryKey();
    all.forEach(function (e) {
        const el = e.marker.getElement();
        if (el) el.classList.toggle("ps-on", key === keyOf(e.props) || Boolean(browsedFile && photoSpotPhotos(e.props).includes(browsedFile)));
    });
}

// ---------- For the photo browser (browse.js) ----------

// Where each camera is, and its photos
export function photoSpotsWithPhotos() {
    return all.map(e => ({ latlng: homeOf(e.marker), photos: photoSpotPhotos(e.props), props: e.props }));
}

// The camera that took this photo shows its cone; pan: the map moves to show it
export function setBrowsedPhoto(file, pan) {
    browsedFile = file || null;
    markOpen();
    if (!pan || !file) return;
    const e = all.find(x => photoSpotPhotos(x.props).includes(file));
    if (!e) return;
    // To the middle of the map, once the panels beside it have settled (as a click on a camera does)
    const ll = homeOf(e.marker);
    clearTimeout(panTimer);
    panTimer = setTimeout(function () {
        map.invalidateSize({ pan: false });
        if (map.getZoom() < 16) map.setView(ll, 17);
        // Only when it's near the edge or off the map: stepping between nearby cameras keeps the map still
        else if (!map.getBounds().pad(-0.2).contains(ll)) map.panTo(ll, { animate: true, duration: 0.6, easeLinearity: 0.3 });
        setTimeout(markOpen, 400);   // Out of a numbered circle by then
    }, 350);
}
window.addEventListener("gallerychange", markOpen);
map.on("yearschange searchchange", refresh);

// ---------- Search (search.js) ----------

registerSearch({
    key: "photospots", one: "photo location", many: "photo locations", mapOnly: true, order: 3,
    hint: "Photo locations: descriptions, types, years or photo names",
    fields: [
        { field: "Description", label: "Description" },
        { field: "TypeLabel", label: "Type" },
        { field: "PhotoNames", label: "Photo", list: true },
        { field: "PhotoTitles", label: "Photo title", list: true }
    ],
    features: () => all.map(e => e.search),
    on: () => choice !== "OFF",
    shown: props => shows(props)
});

// Photos.json first (which have pairs), then the locations
let sizesRead = false, spotsData = null;
fetchJSON(new URL("../data/Photos.json", import.meta.url), function (data) {
    photoSizes = (data.folders && data.folders[PHOTO_FOLDER]) || {};
    sizesRead = true;
    if (spotsData) draw(spotsData);
});
loadCatalog().then(() => { if (spotsData && sizesRead) draw(spotsData); });   // Photo titles to search by
if (!editing && available) {
    fetchJSON(new URL("../data/PhotoLocations.geojson", import.meta.url), function (data) {
        spotsData = data;
        if (sizesRead) draw(data);
    });
}

// ---------- For the editor (edit.js) ----------

export function setPhotoSpotsData(data) {
    spotsData = data;
    draw(data);
}

export function overridePhotoSpotChoice(fn) {
    choiceOverride = fn;
}

export function photoSpotsShown() {
    return choice !== "OFF";
}

export function shownPhotoSpotIds() {
    const ids = new Set();
    all.forEach(e => { if (group.hasLayer(e.marker)) ids.add(e.props.id); });
    return ids;
}

// ---------- On / off ----------

// "ALL", "THENNOW" (only those with a Then & Now pair) or "OFF"
export function setPhotoSpots(val) {
    choice = available ? (photosChoice(val) || "OFF") : "OFF";
    const on = choice !== "OFF";
    if (on && !map.hasLayer(group)) group.addTo(map);
    if (!on && map.hasLayer(group)) map.removeLayer(group);
    document.body.classList.toggle("photospots-on", on);
    refresh();
    if (available) saveSettings({ photos: choice });
}
