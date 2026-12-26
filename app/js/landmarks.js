// Landmarks: historic houses, schools, churches and meetinghouses, town
// buildings, mills, stores, taverns, cemeteries, monuments...
//
// They're points in app/data/Landmarks.geojson, each with a Type (which picks
// its icon and colour, TYPES below) and these details:
//   Name, Built, Gone ("c. 1745", "1850"...: the year is read from the text),
//   GoneHow (burned, razed, moved...), LaterUse (what it became), Address,
//   Summary (a sentence or two for the card), Sources, Photos and Photo (as
//   for the boundary markers: its photos, in assets/images/landmarks/, in
//   gallery order, and the one on its card), Access (Public, Road: private
//   but can be seen from the road, Private; empty: not known) and AccessNote
//   (e.g. "open Saturdays 1-4"). Seed: true marks one entered from published
//   sources, still to be checked ("Still to be checked" in the editor; search
//   finds them with "to check"); Test: true a made-up one.
// A landmark is kept as its original use (an old school that's now a house
// is a School), with LaterUse saying what it became. One that was moved is
// "gone" from where it stood (GoneHow: moved).
//
// The year slider (plans.js; it reaches back to 1720 while Landmarks are on)
// decides how each looks, as of its later year:
//   - not built yet: hidden
//   - gone by then: gray
//   - otherwise: in its type's colour
// The Landmarks buttons (panel.js): All, Standing (the gray ones hidden), Off.
// Shown on the main map only (presets.js gives the others no landmarks).
//
// Zoomed out, nearby icons gather into a circle with their number
// (Leaflet.markercluster, loaded by boot.js); click it to zoom in. Zoomed in
// (LABEL_ZOOM), their names show under them. Hovering one shows its name,
// years, access, address, summary, later use and its photo; clicking it opens
// its card in the bottom-left corner, like the plans' and markers' (the same
// details, then a row of buttons: Read History, Open N photos, and Open Both
// beside the page on wide screens; each shows only while there's one to open
// that isn't open already). Double-clicking one opens its history (or its
// details, where none is written) and its photos together, and the map moves
// if the panels would hide it. Search (search.js) finds them by name, type, address
// and access. A private one has a small badge on its pin (an eye: view from
// the road; a lock: no public access), and says so on its card and hover.
//
// In the editor (edit.js) they're edited like the boundary markers: it hands
// them over with setLandmarksData, and they aren't gathered.

import { map } from "./map.js";
import { saved, saveSettings, sharedPick } from "./settings.js";
import { fetchJSON } from "./utils.js";
import { preset, presetName } from "./presets.js";
import { openGallery, galleryKey, galleryCoversPage, isGalleryOpen, showGalleryMessage } from "../../assets/gallery/gallery.js";
import { compareFor, pairFadeHtml } from "./photopairs.js";
import { yearRange, setYearFloor, unpinPlan } from "./plans.js";
import { registerSearch, searchState, searchMode } from "./search.js";
import { openHistory, closeHistory, historyOpenId, isHistoryOpen } from "./history.js";
import { loadCatalog, photoDetails, photoTitle, detailsLine, detailsParts, pairLabel } from "./photocatalog.js";

// ---------- Types ----------

// Icons: simple symbols drawn for the site (24 x 24)
const ICONS = {
    house:    "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z",
    school:   "M5 13.2v4L12 21l7-3.8v-4L12 17l-7-3.8zM12 3L1 9l11 6 9-4.9V17h2V9L12 3z",
    church:   "M11 1h2v2h2v2h-2v2.6l5 3.4V22h-5v-5h-2v5H6V11l5-3.4V5H9V3h2z",
    town:     "M4 10v7h3v-7H4zm6 0v7h3v-7h-3zM2 22h19v-3H2v3zm14-12v7h3v-7h-3zm-4.5-9L2 6v2h19V6l-9.5-5z",
    mill:     "M2 22V10l6 3V10l6 3V4h4l1 7h3v11z",
    railroad: "M12 2C8 2 4 2.5 4 6v9.5C4 17.4 5.6 19 7.5 19L6 20.5v.5h2.2l2-2h3.6l2 2H18v-.5L16.5 19c1.9 0 3.5-1.6 3.5-3.5V6c0-3.5-3.6-4-8-4zM7.5 17a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM11 10H6V6h5zm2 0V6h5v4zm3.5 7a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z",
    store:    "M20 4H4v2h16V4zm1 10v-2l-1-5H4l-1 5v2h1v6h10v-6h4v6h2v-6h1zm-9 4H6v-4h6v4z",
    tavern:   "M5 4h11v3h1.5A2.5 2.5 0 0 1 20 9.5v4a2.5 2.5 0 0 1-2.5 2.5H16v4H5zm11 5v5h1.5c.3 0 .5-.2.5-.5v-4c0-.3-.2-.5-.5-.5z",
    cemetery: "M12 2C8.1 2 5 5.1 5 9v13h14V9c0-3.9-3.1-7-7-7zm1 5v3h3v2h-3v6h-2v-6H8v-2h3V7z",
    monument: "M12 1l-2 2-1 14H7v2H5v3h14v-3h-2v-2h-2L14 3z",
    other:    "M12 2a7 7 0 0 0-7 7c0 5.3 7 13 7 13s7-7.7 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"
};

export const TYPES = {
    House:    { label: "House",                icon: "house",    color: "#a0522d" },
    School:   { label: "School",               icon: "school",   color: "#d32f2f" },
    Church:   { label: "Church / meetinghouse", icon: "church",  color: "#3949ab" },
    Town:     { label: "Town building",        icon: "town",     color: "#00897b" },
    Mill:     { label: "Mill / industry",      icon: "mill",     color: "#6d4c41" },
    Railroad: { label: "Railroad",             icon: "railroad", color: "#455a64" },
    Store:    { label: "Store",                icon: "store",    color: "#ef6c00" },
    Tavern:   { label: "Tavern",               icon: "tavern",   color: "#ad1457" },
    Cemetery: { label: "Cemetery",             icon: "cemetery", color: "#2e7d32" },
    Monument: { label: "Monument / memorial",  icon: "monument", color: "#1e88e5" },
    Other:    { label: "Other",                icon: "other",    color: "#8e24aa" }
};
const GONE_COLOR = "#9e9e9e";

// Access: can you go and see it? (Access field; empty means not known yet)
//   badge: a small symbol on the pin's corner (none for Public)
const BADGES = {
    eye:  "M12 5C6.5 5 2.7 9.3 1.5 12c1.2 2.7 5 7 10.5 7s9.3-4.3 10.5-7C21.3 9.3 17.5 5 12 5zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm0-6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
    lock: "M17 9V7A5 5 0 0 0 7 7v2H5v12h14V9h-2zm-8-2a3 3 0 0 1 6 0v2H9V7zm4 9.7V19h-2v-2.3a2 2 0 1 1 2 0z"
};
export const ACCESS = {
    Public:  { label: "Public", text: "Open to the public", badge: null },
    Road:    { label: "View from road", text: "Private property: please view it from the road", badge: "eye" },
    Private: { label: "Private", text: "Private property: no public access", badge: "lock" }
};

function accessOf(props) {
    return ACCESS[props.Access] || null;
}

// The access line for the card and hover: its text, and the note if there is one
function accessText(props) {
    const a = accessOf(props);
    const note = props.AccessNote ? String(props.AccessNote) : "";
    if (!a) return note;
    return note ? `${a.text} (${note})` : a.text;
}
const SMALL_SCREEN = window.matchMedia("(max-width: 768px), (hover: none) and (pointer: coarse)");   // As the gallery's
const LABEL_ZOOM = 16.5;          // Names beside the icons from this zoom in
const CLUSTER_RADIUS = 45;        // Pixels: icons closer than this gather (zoomed out)

function typeOf(props) {
    return TYPES[props.Type] || TYPES.Other;
}

export function landmarkIconSvg(type, size) {
    const t = TYPES[type] || TYPES.Other;
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="${ICONS[t.icon]}"/></svg>`;
}

// ---------- Settings ----------

const available = preset.defaults.landmarks !== undefined;   // The main map only, for now

function landmarksChoice(val) {
    return ["ALL", "STANDING", "OFF"].includes(val) ? val : null;
}
export const startLandmarks = available ? (landmarksChoice(saved.landmarks) || landmarksChoice(preset.defaults.landmarks) || "ALL") : "OFF";
export const landmarksAvailable = available;
let choice = "OFF";

// ---------- Photos (as for the boundary markers) ----------

const PHOTO_FOLDER = "photos";
const PHOTOS_DIR = new URL(`../../assets/images/${PHOTO_FOLDER}/`, import.meta.url);
let photoSizes = {};
let articleSizes = {};
fetchJSON(new URL("../data/Photos.json", import.meta.url), function (data) {
    photoSizes = (data.folders && data.folders[PHOTO_FOLDER]) || {};
    articleSizes = (data.folders && data.folders[ARTICLE_FOLDER]) || {};
});

// Newspaper articles and other clippings (assets/images/articles/): not photos
// of their own in the collection, but shown in histories: ![caption](article:Name.jpg)
const ARTICLE_FOLDER = "articles";
const ARTICLES_DIR = new URL(`../../assets/images/${ARTICLE_FOLDER}/`, import.meta.url);

export function articleUrls(file) {
    const info = articleSizes[file];
    const url = (sub, name) => new URL(sub + String(name).split("/").map(encodeURIComponent).join("/"), ARTICLES_DIR).href;
    const stem = file.replace(/\.[^.]+$/, "");
    return info ? { screen: url("screen/", stem + ".webp"), thumb: url("thumbs/", stem + ".webp"), original: url("", file), width: info.width, height: info.height }
        : { screen: url("", file), thumb: url("", file), original: url("", file) };
}

export function articleGalleryItem(file, caption) {
    const u = articleUrls(file);
    const name = caption || file.split("/").pop().replace(/\.[^.]+$/, "");
    return { src: u.screen, thumb: u.thumb, original: u.original, width: u.width, height: u.height, caption: name,
             info: { title: name, line: "Article" } };
}

function photoUrl(sub, file) {
    // A photo in a subfolder is named by its path, e.g. "Schools/District 4.jpg"
    return new URL(sub + String(file).split("/").map(encodeURIComponent).join("/"), PHOTOS_DIR).href;
}

export function landmarkPhotoUrls(file) {
    const info = photoSizes[file];
    const stem = file.replace(/\.[^.]+$/, "");
    return info ? {
        screen: photoUrl("screen/", stem + ".webp"), thumb: photoUrl("thumbs/", stem + ".webp"),
        original: photoUrl("", file), width: info.width, height: info.height
    } : { screen: photoUrl("", file), thumb: photoUrl("", file), original: photoUrl("", file) };
}

function splitList(value) {
    return String(value == null ? "" : value).split(/[;,]/).map(s => s.trim()).filter(Boolean);
}

// Its photos as shown: in its order, without the ones hidden in the editor
// (HiddenPhotos: e.g. one of its cameras' photos it doesn't show)
export function landmarkPhotos(props) {
    const hidden = new Set(splitList(props.HiddenPhotos));
    return splitList(props.Photos).filter(f => !hidden.has(f));
}

function thumbnailOf(props) {
    const photos = landmarkPhotos(props);
    return props.Photo && photos.includes(props.Photo) ? props.Photo : photos[0] || null;
}

// A photo's gallery item, with its Then & Now pair if it has one (photopairs.js),
// and its title and details (photocatalog.js) under it
export function landmarkGalleryItem(file) {
    const u = landmarkPhotoUrls(file);
    const d = photoDetails(file), title = photoTitle(file);
    return { src: u.screen, thumb: u.thumb, original: u.original, width: u.width, height: u.height, caption: title,
             info: { title: title, line: detailsLine(d), parts: detailsParts(d),
                     // "Send a correction" under it (gallery.js), not in the editor
                     correction: document.documentElement.dataset.preset === "edit" ? null : title + " (" + file + ")" }, file: file,
             compare: compareFor(file, photoSizes, landmarkPhotoUrls, (tag, inNames) => pairLabel(file, tag, inNames)) };
}
loadCatalog();

// The gallery's key for a landmark's photos (history.js opens them the same way)
export function landmarkGalleryKey(props) {
    return "landmark:" + props.id;
}

// more: other gallery options (the photo browser's next and prev, browse.js)
function showPhotos(props, start, layout, more) {
    const photos = landmarkPhotos(props);
    if (!photos.length) return;
    openGallery(Object.assign({
        title: props.Name || "Landmark",
        key: landmarkGalleryKey(props),
        items: photos.map(landmarkGalleryItem),
        start: start || 0,
        layout: layout || (start === undefined && photos.length > 1 ? "tiles" : "single")
    }, more || {}));
}

// Chosen with the history or the gallery open: they show this one instead
// (as for boundary markers and plans). With no photos the gallery stays open
// with a note; with no history the panel shows what its card says.
function followChoice(props) {
    if (isHistoryOpen() && historyOpenId() !== props.id) readHistory(props);
    if (isGalleryOpen() && galleryKey() !== landmarkGalleryKey(props)) {
        if (landmarkPhotos(props).length) showPhotos(props, undefined, "same");
        else showGalleryMessage(props.Name || "Landmark", "No photos for this landmark yet.");
    }
}

// The tooltip's photo, its size set from the start (Photos.json) so the
// tooltip, placed above the pin, doesn't grow down over it as the photo loads
const TIP_PHOTO_MAX = { width: 220, height: 180 };   // As .marker-tip-photo (markers.css)
function tipPhotoHtml(file) {
    const pair = landmarkGalleryItem(file).compare;
    if (pair) return pairFadeHtml(pair, `class="marker-tip-photo"${tipSize(pair.width, pair.height)} alt=""`, true);
    const u = landmarkPhotoUrls(file);
    let size = "";
    if (u.width && u.height) {
        const scale = Math.min(TIP_PHOTO_MAX.width / u.width, TIP_PHOTO_MAX.height / u.height);
        size = ` width="${Math.round(u.width * scale)}" height="${Math.round(u.height * scale)}"`;
    }
    return `<img class="marker-tip-photo" src="${esc(u.thumb)}"${size} alt="">`;
}

function tipSize(width, height) {
    if (!width || !height) return "";
    const scale = Math.min(TIP_PHOTO_MAX.width / width, TIP_PHOTO_MAX.height / height);
    return ` width="${Math.round(width * scale)}" height="${Math.round(height * scale)}"`;
}

// The card's photo (a Then & Now pair fades)
function cardPhotoHtml(file, name) {
    const pair = landmarkGalleryItem(file).compare;
    const alt = `alt="Photo of ${esc(name)}"`;
    return pair ? pairFadeHtml(pair, `class="marker-tip-photo" ${alt}`, true)
        : `<img class="marker-tip-photo" src="${esc(landmarkPhotoUrls(file).thumb)}" ${alt}>`;
}

// ---------- Years ----------

export function yearOf(text) {
    const m = /\b(1[6-9]\d\d|20\d\d)\b/.exec(String(text == null ? "" : text));
    return m ? Number(m[1]) : null;
}

// As of the slider's later year: "hidden" (not built yet), "gone" or "standing"
function stateOf(props) {
    const to = yearRange()[1];
    const built = yearOf(props.Built), gone = yearOf(props.Gone);
    if (built && built > to) return "hidden";
    if (gone && gone <= to) return "gone";
    return "standing";
}

function yearsText(props) {
    const built = props.Built ? String(props.Built) : "", gone = props.Gone ? String(props.Gone) : "";
    const how = props.GoneHow ? ` (${props.GoneHow})` : "";
    if (built && gone) return `${built}–${gone}${how}`;
    if (built) return `Built ${built}`;
    if (gone) return `Gone ${gone}${how}`;
    return "";
}

// ---------- Look ----------

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function iconFor(props, look) {
    const t = typeOf(props);
    const cls = ["lm-icon", "lm-" + look.state];
    if (look.chosen) cls.push("lm-chosen");
    if (look.search) cls.push("lm-" + look.search);
    return L.divIcon({
        className: cls.join(" "),
        html: `<div class="lm-pin" style="--lm-color:${look.state === "gone" ? GONE_COLOR : t.color}">` +
              `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${ICONS[t.icon]}"/></svg></div>` +
              (accessOf(props) && accessOf(props).badge
                  ? `<span class="lm-badge lm-badge-${accessOf(props).badge}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${BADGES[accessOf(props).badge]}"/></svg></span>` : "") +
              `<span class="lm-label">${esc(props.Name)}</span>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13]
    });
}

// The one being edited (edit.js): its pin, ringed, as of the slider's years
export function landmarkEditIcon(props) {
    const icon = iconFor(props, { state: stateOf(props) === "gone" ? "gone" : "standing", chosen: true });
    icon.options.className += " lm-editing";
    return icon;
}

// ---------- The layer ----------

const canHover = window.matchMedia("(hover: hover)");
const editing = presetName === "edit";   // The editor: no gathering (every pin can be clicked), no hover labels
const cluster = L.markerClusterGroup && !editing ? L.markerClusterGroup({
    maxClusterRadius: CLUSTER_RADIUS,
    disableClusteringAtZoom: 16,       // No gathering from here in
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    iconCreateFunction: function (c) {
        const n = c.getChildCount();
        return L.divIcon({ className: "lm-cluster" + clusterSearchClass(c), html: `<div>${n}</div>`, iconSize: [34, 34] });
    }
}) : L.featureGroup();   // The add-on didn't load: no gathering

const all = [];                  // { marker, props, look }

// A numbered circle while a search is on: " cl-match" if a match is in it
// (ringed green), " cl-ghost" if everything in it is faded (landmarks.css);
// each marker carries its own look (searchLook, set by refresh)
export function clusterSearchClass(c) {
    const looks = c.getAllChildMarkers().map(m => m.searchLook || "");
    if (looks.includes("match")) return " cl-match";
    if (looks.length && looks.every(l => l === "ghost")) return " cl-ghost";
    return "";
}
let chosen = null;               // The entry whose card is open

function lookKey(look) {
    return [look.state, look.chosen, look.search].join("|");
}

function searchLook(entry) {
    const s = searchState(entry.search, "landmarks");
    if (s === "match") return "match";
    if (s === "other") return searchMode() === "hide" ? "hidden" : searchMode() === "ghost" ? "ghost" : null;
    return null;
}

// Which landmarks are on the map now, and how each looks
function refresh() {
    const keep = [];
    let looksChanged = false;
    all.forEach(function (entry) {
        const state = stateOf(entry.props);
        const search = searchLook(entry);
        const show = choice !== "OFF" && state !== "hidden" && !(choice === "STANDING" && state === "gone") && search !== "hidden";
        const look = { state: state, chosen: entry === chosen, search: search };
        if (lookKey(look) !== lookKey(entry.look)) {
            if (look.search !== entry.look.search) looksChanged = true;
            entry.look = look;
            entry.marker.setIcon(iconFor(entry.props, look));
        }
        entry.marker.searchLook = look.search;
        if (show) keep.push(entry.marker);
        else if (entry === chosen) unchoose();
    });
    // Only the ones showing go into the gathering, so its numbers count only those
    const now = new Set(keep);
    const out = [];
    cluster.eachLayer(m => { if (!now.has(m)) out.push(m); });
    if (out.length) cluster.removeLayers ? cluster.removeLayers(out) : out.forEach(m => cluster.removeLayer(m));
    const add = keep.filter(m => !cluster.hasLayer(m));
    if (add.length) cluster.addLayers ? cluster.addLayers(add) : add.forEach(m => cluster.addLayer(m));
    // Their circles' rings and fading (only while on the map: markercluster has no circles otherwise)
    if (looksChanged && cluster.refreshClusters && map.hasLayer(cluster)) cluster.refreshClusters();
    map.fire("landmarkschange");   // Search's count (search.js)
}

function pointOf(geometry) {
    if (!geometry) return null;
    if (geometry.type === "Point") return geometry.coordinates;
    if (geometry.type === "MultiPoint" && geometry.coordinates.length) return geometry.coordinates[0];   // As the editor saves them
    return null;
}

function draw(data) {
    const chosenId = chosen ? chosen.props.id : null;
    all.forEach(e => cluster.removeLayer(e.marker));
    all.length = 0;
    chosen = null;
    (data.features || []).forEach(function (f) {
        const point = pointOf(f.geometry);
        if (!point) return;
        const [lng, lat] = point;
        const props = f.properties || {};
        // What search looks through (a copy: the editor's data stays as it is)
        const search = Object.assign({}, props, {
            TypeLabel: typeOf(props).label,
            AccessLabel: accessOf(props) ? accessOf(props).label : null,
            Review: props.Seed ? "to check" : null
        });
        const entry = { props: props, search: search, look: {} };
        const marker = L.marker([lat, lng], { icon: iconFor(props, { state: "standing" }), keyboard: true, title: "" , riseOnHover: true });
        marker.feature = f;
        entry.marker = marker;
        if (canHover.matches && !editing) {
            marker.bindTooltip(function () {
                const years = yearsText(props);
                const access = accessText(props);
                const thumb = thumbnailOf(props);
                return `<b>${esc(props.Name)}</b><br>${esc(typeOf(props).label)}${years ? " · " + esc(years) : ""}` +
                       (access ? `<br><span class="lm-tip-access">${esc(access)}</span>` : "") +
                       (props.Address ? `<div class="lm-tip-address">${esc(props.Address)}</div>` : "") +
                       (props.Summary ? `<div class="lm-tip-summary">${esc(props.Summary)}</div>` : "") +
                       (props.LaterUse ? `<div class="lm-tip-later"><b>Later:</b> ${esc(props.LaterUse)}</div>` : "") +
                       (thumb ? tipPhotoHtml(thumb) : "");
            }, { direction: "top", offset: [0, -12], className: "lm-tip" });
            // A photo whose size wasn't known: the tooltip moves up to fit it once it's in
            marker.on("tooltipopen", function (e) {
                const img = e.tooltip.getElement().querySelector("img.marker-tip-photo");
                if (img && !img.complete) img.addEventListener("load", () => e.tooltip.update(), { once: true });
            });
        }
        marker.on("click", function (e) {
            if (choiceOverride) { choiceOverride(e); return; }   // The editor picks it instead (edit.js)
            // A second click soon after: a double-click (counted here, as the
            // first click redraws its icon, so the browser sees two single clicks)
            const now = Date.now();
            const double = lastClick.entry === entry && now - lastClick.time < DOUBLE_CLICK_MS;
            lastClick = double ? {} : { entry: entry, time: now };
            holdDoubleClickZoom();
            choose(entry);
            if (!double) passClicksThroughCard();
            if (double) openBoth(entry.props);
            else followChoice(entry.props);
        });
        marker.on("dblclick", e => L.DomEvent.stopPropagation(e));   // Not the map's zoom
        all.push(entry);
        if (props.id === chosenId) chosen = entry;
    });
    refresh();
    if (chosen) card.innerHTML = cardHtml(chosen.props);
    if (sharedPick && sharedPick.kind === "landmark" && !chosen && !sharedDone) {
        sharedDone = true;
        const found = all.find(e => e.props.id === sharedPick.id);
        if (found && sharedPick.history && found.props.History) readHistory(found.props);
        if (found) choose(found);
    }
}

let choiceOverride = null;
const DOUBLE_CLICK_MS = 450;
let lastClick = {};

// The card opens on the first click of a double-click and may cover the pin
// (bottom left): the second click goes through it, to the pin, meanwhile
let cardPass = null;
function passClicksThroughCard() {
    card.classList.add("lm-card-passing");
    clearTimeout(cardPass);
    cardPass = setTimeout(() => card.classList.remove("lm-card-passing"), DOUBLE_CLICK_MS);
}

// The browser sends a double-click on a landmark to the map (its icon is
// redrawn by the first click): the map's double-click zoom waits a moment
let zoomHold = null;
function holdDoubleClickZoom() {
    if (!map.doubleClickZoom) return;
    if (zoomHold) clearTimeout(zoomHold);
    else if (map.doubleClickZoom.enabled()) map.doubleClickZoom.disable();
    else return;   // Off anyway
    zoomHold = setTimeout(function () { zoomHold = null; map.doubleClickZoom.enable(); }, DOUBLE_CLICK_MS + 150);
}
let sharedDone = false;   // A shared link's landmark is opened once
if (!editing) fetchJSON(new URL("../data/Landmarks.geojson", import.meta.url), draw);   // The editor hands them over (setLandmarksData)

// ---------- For the editor (edit.js) ----------

// The landmarks to draw (the editor's, with its unsaved changes)
export function setLandmarksData(data) {
    draw(data);
}

// Clicking a landmark calls this instead of opening its card
export function overrideLandmarkChoice(fn) {
    choiceOverride = fn;
}

// Whether they're on, and which are showing now (by the year slider and Standing)
export function landmarksShown() {
    return choice !== "OFF";
}

export function shownLandmarkIds() {
    const ids = new Set();
    all.forEach(e => { if (cluster.hasLayer(e.marker)) ids.add(e.props.id); });
    return ids;
}

// Names beside the icons, zoomed in
function updateLabels() {
    map.getContainer().classList.toggle("lm-labels", map.getZoom() >= LABEL_ZOOM);
}
map.on("zoomend", updateLabels);
updateLabels();

map.on("yearschange searchchange", refresh);

// ---------- The card (bottom-left corner, like the plans' and markers') ----------

const card = document.createElement("div");
card.className = "plan-info pinned marker-card landmark-card";
card.setAttribute("role", "status");
document.body.appendChild(card);

function cardHtml(props) {
    const t = typeOf(props);
    const years = yearsText(props);
    const photos = landmarkPhotos(props);
    const thumb = thumbnailOf(props);
    const gone = stateOf(props) === "gone";
    return `
        <div class="lm-card-head">
            <span class="lm-card-icon" style="--lm-color:${gone ? GONE_COLOR : t.color}">${landmarkIconSvg(props.Type, 16)}</span>
            <div>
                <div class="plan-info-title">${esc(props.Name || "Landmark")}</div>
                <div class="plan-info-owner">${esc(t.label)}${years ? " · " + esc(years) : ""}</div>
            </div>
        </div>
        ${accessText(props) ? `<div class="lm-card-access${accessOf(props) && accessOf(props).badge ? " lm-card-private" : ""}">${esc(accessText(props))}</div>` : ""}
        ${props.Address ? `<div class="lm-card-address">${esc(props.Address)}</div>` : ""}
        ${props.Summary ? `<div class="lm-card-summary">${esc(props.Summary)}</div>` : ""}
        ${props.LaterUse ? `<div class="lm-card-later"><b>Later:</b> ${esc(props.LaterUse)}</div>` : ""}
        ${thumb ? `<a href="#" data-lm-photos="${photos.indexOf(thumb)}" title="View the photo${photos.length > 1 ? "s" : ""}">${cardPhotoHtml(thumb, props.Name)}</a>` : ""}
        <div class="lm-card-buttons">${buttonsHtml(props)}</div>
        ${props.Sources ? `<div class="lm-card-sources"><b>Sources:</b> ${esc(props.Sources)}</div>` : ""}
        ${props.Test ? `<div class="lm-card-seed">Test entry: delete before going live.</div>` :
          props.Seed ? `<div class="lm-card-seed">Entered from published sources: its place and dates are still to be checked.</div>` : ""}
        <button type="button" class="plan-info-close" aria-label="Close">&times;</button>
    `;
}

// The buttons under its photo: each only while there's one to open that isn't
// open already; Open Both only where the two sit side by side
function buttonsHtml(props) {
    const history = Boolean(props.History) && historyOpenId() !== props.id;
    const count = landmarkPhotos(props).length;
    const photos = count > 0 && galleryKey() !== landmarkGalleryKey(props);
    const both = history && photos && !SMALL_SCREEN.matches && !galleryCoversPage();
    return (history ? `<button type="button" data-lm-history>Read History</button>` : "") +
        (photos ? `<button type="button" data-lm-photos>Open ${count} photo${count > 1 ? "s" : ""}</button>` : "") +
        (both ? `<button type="button" data-lm-both>Open Both</button>` : "");
}

function refreshButtons() {
    if (!chosen) return;
    const row = card.querySelector(".lm-card-buttons");
    if (row) row.innerHTML = buttonsHtml(chosen.props);
}
window.addEventListener("gallerychange", refreshButtons);
map.on("historychange", refreshButtons);
SMALL_SCREEN.addEventListener("change", refreshButtons);

// Its history and photos together: the history first, then the gallery over it
// (beside each other on wide screens)
function openBoth(props) {
    if (historyOpenId() !== props.id) readHistory(props);   // Its details there, if no history is written
    if (landmarkPhotos(props).length && galleryKey() !== landmarkGalleryKey(props)) showPhotos(props);
    keepInView(props);
}

// After a panel opens beside the map (which narrows to make room), the
// landmark may be under it or off the edge: the map moves to show it.
// Not on phones, where the panels cover the map anyway.
function keepInView(props) {
    const entry = all.find(x => x.props.id === props.id);
    if (!entry || window.matchMedia("(max-width: 768px)").matches) return;
    setTimeout(function () {
        map.invalidateSize({ pan: false });   // The map's new width (the panels' docking)
        map.panInside(entry.marker.getLatLng(), { padding: [70, 70] });
    }, 350);
}

card.addEventListener("click", function (e) {
    if (e.target.closest(".plan-info-close")) { e.preventDefault(); unchoose(); return; }
    if (e.target.closest("[data-lm-history]") && chosen) { readHistory(chosen.props); keepInView(chosen.props); return; }
    if (e.target.closest("[data-lm-both]") && chosen) { openBoth(chosen.props); return; }
    const photos = e.target.closest("[data-lm-photos]");
    if (photos && chosen) {
        e.preventDefault();
        const at = photos.dataset.lmPhotos;
        showPhotos(chosen.props, at === "" ? undefined : Number(at));
        keepInView(chosen.props);
    }
});

function choose(entry) {
    const was = chosen;
    chosen = entry;
    unpinPlan();
    map.fire("landmarkchosen");   // A marker's or parcel's card closes (markers.js, parcels.js)
    card.innerHTML = cardHtml(entry.props);
    card.classList.add("visible");
    card.scrollTop = 0;
    if (was && was !== entry) refreshOne(was);
    refreshOne(entry);
}

function refreshOne(entry) {
    const look = Object.assign({}, entry.look, { chosen: entry === chosen });
    if (lookKey(look) !== lookKey(entry.look)) { entry.look = look; entry.marker.setIcon(iconFor(entry.props, look)); }
}

function unchoose() {
    const was = chosen;
    chosen = null;
    card.classList.remove("visible");
    if (was) refreshOne(was);
}
map.on("click planchosen markerchosen parcelchosen", unchoose);   // Empty map, or another card opened

export function chosenLandmarkId() {
    return chosen ? chosen.props.id : null;
}

// ---------- Histories (history.js) ----------

// What the reading panel needs to know about landmarks
export const HISTORY_HELPERS = {
    photos: landmarkPhotos,
    photoUrls: landmarkPhotoUrls,
    galleryKey: landmarkGalleryKey,
    galleryItem: landmarkGalleryItem,
    articleUrls: articleUrls,
    articleItem: articleGalleryItem,
    details: function (props) {
        return (props.Summary ? `<p>${esc(props.Summary)}</p>` : "") +
            (props.LaterUse ? `<p><b>Later:</b> ${esc(props.LaterUse)}</p>` : "") +
            (props.Test ? `<div class="lm-card-seed">Test entry: delete before going live.</div>` :
             props.Seed ? `<div class="lm-card-seed">Entered from published sources: its place and dates are still to be checked.</div>` : "");
    },
    subtitle: function (props) {
        const years = yearsText(props);
        const access = accessText(props);
        return [typeOf(props).label, years, props.Address, access].filter(Boolean).join(" · ");
    }
};

function readHistory(props) {
    openHistory(props, HISTORY_HELPERS);
}

// [words](landmark:12) in a history: go there and open its card (and its
// history or photos, where those are open)
map.on("historylandmark", function (e) {
    const entry = all.find(x => x.props.id === e.id);
    if (!entry) return;
    if (choice === "OFF" || !cluster.hasLayer(entry.marker)) {
        // Turned off, or outside the years: its card still opens, where it is
        map.setView(entry.marker.getLatLng(), Math.max(map.getZoom(), 17));
    } else if (cluster.zoomToShowLayer) {
        cluster.zoomToShowLayer(entry.marker, () => {});
        if (map.getZoom() < 17) map.setView(entry.marker.getLatLng(), 17);
    } else {
        map.setView(entry.marker.getLatLng(), Math.max(map.getZoom(), 17));
    }
    choose(entry);
    followChoice(entry.props);
});


// ---------- For the landmark browser (browse.js) ----------

export function allLandmarks() {
    return all.map(e => e.props);
}

export function landmarkType(props) {
    return typeOf(props);
}

export function landmarkYears(props) {
    return yearsText(props);
}

// Opens its history (or details) and its photos; onMap: shows it on the map
// too and opens its card; photos: false leaves the gallery be (phones);
// more: the gallery's other options (next, prev)
export function browseLandmark(id, options) {
    const o = options || {};
    const entry = all.find(x => x.props.id === id);
    if (!entry) return;
    if (o.onMap) {
        if (cluster.hasLayer(entry.marker) && cluster.zoomToShowLayer && map.getZoom() < 17) cluster.zoomToShowLayer(entry.marker, () => {});
        else if (map.getZoom() < 15) map.setView(entry.marker.getLatLng(), 17);
        choose(entry);
        keepInView(entry.props);
    }
    if (historyOpenId() !== id) readHistory(entry.props);
    if (o.photos === false) return;
    if (landmarkPhotos(entry.props).length) showPhotos(entry.props, 0, "single", o.more);
    else if (isGalleryOpen()) showGalleryMessage(entry.props.Name || "Landmark", "No photos for this landmark yet.");
}

// ---------- Search (search.js) ----------

registerSearch({
    key: "landmarks", one: "landmark", many: "landmarks", mapOnly: true, order: 2,
    hint: "Landmarks: names, types or addresses (\"to check\" finds the ones still to be checked)",
    fields: [
        { field: "Name", label: "Name" },
        { field: "TypeLabel", label: "Type" },
        { field: "Address", label: "Address" },
        { field: "AccessLabel", label: "Access" },
        { field: "Review", label: "Review" }      // "to check": the ones entered from sources (Seed)
    ],
    features: () => all.map(e => e.search),
    on: () => choice !== "OFF",
    shown: props => { const s = stateOf(props); return s !== "hidden" && !(choice === "STANDING" && s === "gone"); }
});

// ---------- On / off ----------

// "ALL", "STANDING" or "OFF"
export function setLandmarks(val) {
    choice = available ? (landmarksChoice(val) || "OFF") : "OFF";
    const on = choice !== "OFF";
    if (on && !map.hasLayer(cluster)) cluster.addTo(map);
    if (!on && map.hasLayer(cluster)) { map.removeLayer(cluster); unchoose(); }
    document.body.classList.toggle("landmarks-on", on);   // Shows the year slider (plans.css)
    setYearFloor(on);   // The landmarks' early years
    refresh();
    if (available) saveSettings({ landmarks: choice });
}
