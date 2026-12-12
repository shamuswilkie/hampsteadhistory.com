// The editor (/edit/): change the stone walls and survey plans, and save them
// back over the files in your own copy of the website.
//
// Loaded by app/boot.js on the "edit" page only, after the map is set up, with
// Leaflet-Geoman (https://geoman.io, MIT licence) for editing, drawing and snapping.
//
// How it works:
//   - "Editing:" chooses the layer to work on (walls, plans, bound markers, or
//     the pins that fit old maps such as Chace's 1857 map to today's: each pin
//     goes from a spot on the old map to the same spot today; see basemaps.js).
//     The settings panel still controls which layers show.
//   - Walls or plans under the mouse light up orange; click one to edit it.
//     Drag its points to move them; drag or click a dot between two points to
//     add one; click a point (it turns red) and press Delete to delete it
//     (or right-click it: walls get a menu with Delete point and Split, and
//     right-clicking any wall sets its Status and Sparse). The + just past
//     each end of a wall adds points to that end. Anything failing its checks
//     is outlined in red.
//     Points snap to points and edges of the walls and plans on show, and to
//     the corners of today's tax parcels (parcels.js) when they're on; while
//     dragging or drawing, the points of the wall or plan nearby show faintly.
//   - Undo steps back through the changes to the one being edited; Revert
//     undoes all of its unsaved changes.
//   - The + beside "Editing:" draws a new one. The buttons beside the name of
//     the one being edited: Undo, Revert, Delete (the picked point, or else the
//     whole wall or plan, which asks first; the Delete key does the same), Done.
//   - The form under the buttons edits its details. Each layer's fields and
//     rules are in LAYERS below; a changed wall or plan can't be saved until
//     its form passes. "Check all" lists every one that breaks the rules.
//   - Changes are kept in this browser (localStorage) until saved, so closing
//     the page loses nothing.
//   - Save: in Chrome or Edge, choose your website folder (C:\HampsteadHistoryWebsite)
//     once. The files are then read from there, and saving first copies the
//     old file to app/data/backups/ with the date and time in its name, then
//     writes the new one over it. Other browsers download the files instead.
//
// The map's own files draw the walls and plans as usual; this file hands them
// the edited data (setWallsData, setPlansData) and draws the one being edited
// on top.

import { map } from "./map.js";
import { setWallsData, wallsShown, getStoneDiameter } from "./walls.js";
import { setPlansData, shownPlanIds, overridePlanChoice, setPlanHover, nhdotSheets, nhdotSheetImage, planImagesForMap,
         nhdotSheetName, nhdotRemovedSheets, setNhdotRemovedSheets, setNhdotLocalImages } from "./plans.js";
import { showPlanOnMap, hidePlanOnMap, planOnMapKey, setPlanFitEditing, planFitsText, planFitsSaved, unsavedPlanFits,
         setPlanAdjusting, keepPlanFit, discardPlanFits, setSavedPlanFits } from "./planoverlay.js";
import { openGallery, isGalleryOpen } from "../../assets/gallery/gallery.js";
import { highlight, HIGHLIGHT } from "./highlight.js";
import { nhWallAt, nhWallCardHtml } from "./nhwalls.js";
import { parcelCornersIn } from "./parcels.js";
import { setMarkersData, markersShown, overrideMarkerChoice, setMarkerTooltips, townLine, photosOf, photoUrls } from "./markers.js";
import { setOldMapPins, showOldMapPins, setOldMapFitted, OLD_MAPS } from "./basemaps.js";

// ---------- Rules ----------

function splitList(value) {
    return String(value == null ? "" : value).split(",").map(s => s.trim()).filter(Boolean);
}

// Plan numbers: D-123, C-123, B-123, 123, (D-)123, (C-)123, (B-)123 (the
// letter shown on the plan but not used in the Registry of Deeds search),
// D-123/4, 123B...
const PLAN_NUMBER = /^(?:\([BCD]-\)|[A-Z]-)?\d+(?:[A-Z]|[/-]\d+)?$/;
// Plans that aren't in the Registry of Deeds, such as NH DOT plans: NH:S-3187
const OTHER_PLAN = /^NH:[A-Z0-9][A-Z0-9()/-]*$/;
// Dates: M/YYYY, M/D/YYYY, or YYYY for old plans known only by year
const DATE = /^(?:(\d{1,2})\/(?:(\d{1,2})\/)?)?(\d{4})$/;

// optional: may be empty; also: other values allowed as they are (e.g. DFMP)
function planNumberProblem(value, optional, also) {
    const items = splitList(value);
    if (!items.length) return optional ? "" : "Enter at least one plan number";
    const bad = items.filter(n => !PLAN_NUMBER.test(n) && !OTHER_PLAN.test(n) && !(also || []).includes(n));
    if (bad.length) return `Not a plan number: ${bad.join(", ")} (e.g. D-12345, C-123, 1038, (D-)41017, (B-)43772, NH:S-3187; separate with commas)`;
    const seen = new Set(), twice = [];
    items.forEach(function (n) {
        const k = n.toUpperCase();
        if (seen.has(k) && !twice.includes(n)) twice.push(n);
        seen.add(k);
    });
    if (twice.length) return `Listed more than once: ${twice.join(", ")} (each plan number once)`;
    return "";
}

function dateProblem(value) {
    const items = splitList(value);
    if (!items.length) return "Enter at least one date";
    const bad = items.filter(function (d) {
        const m = d.match(DATE);
        if (!m) return true;
        const month = m[1] ? Number(m[1]) : 1, day = m[2] ? Number(m[2]) : 1, year = Number(m[3]);
        return month < 1 || month > 12 || day < 1 || day > 31 || year < 1700 || year > 2100;
    });
    if (bad.length) return `Not a date: ${bad.join(", ")} (use M/YYYY, M/D/YYYY or YYYY; separate with commas)`;
    return "";
}

// Wall statuses; "Deed" and "Not There Assumed" are still in the data, to be changed
const WALL_STATUSES = ["Walked", "Visual", "Plan", "Lidar", "Structure", "Not There"];

// ---------- The layers that can be edited ----------
//   file:   its file in app/data/
//   shape:  "Line" or "Polygon" (stored as MultiLineString / MultiPolygon)
//   fields: the form, in order. type: select, text, list (comma-separated),
//           checkbox, or shown (not editable)
//   order:  property order in the saved file
//   check:  { field: problem } for a feature's properties

const LAYERS = {
    walls: {
        label: "Walls", one: "wall", file: "StoneWalls.geojson", shape: "Line",
        fields: [
            { key: "STATUS", label: "Status", type: "select", options: WALL_STATUSES },
            { key: "Plan", label: "Plans", type: "list", hint: "Plan numbers, separated by commas (NH:S-3187 for non-deed plans; DFMP)" },
            { key: "Sparse", label: "Sparse (stones spaced apart)", type: "checkbox" },
            { key: "MILES", label: "Miles", type: "shown", hint: "Worked out when saved" }
        ],
        order: ["id", "STATUS", "MILES", "Plan", "Sparse"],
        blank: { STATUS: "", MILES: null, Plan: null, Sparse: false },
        check: function (p) {
            const problems = {};
            if (!WALL_STATUSES.includes(p.STATUS)) {
                problems.STATUS = p.STATUS ? `"${p.STATUS}" is no longer used: choose another status` : "Choose a status";
            }
            const plan = planNumberProblem(p.Plan, true, ["DFMP"]);
            if (plan) problems.Plan = plan;
            return problems;
        },
        name: function (p) { return `Wall ${p.id}` + (p.STATUS ? ` · ${p.STATUS}` : ""); },
        show: setWallsData,
        style: { color: "#00B7FF", weight: 4, opacity: 1 }
    },
    plans: {
        label: "Plans", one: "plan", file: "HampsteadPlans.geojson", shape: "Polygon",
        fields: [
            { key: "PLAN", label: "Plan numbers", type: "list", hint: "e.g. D-12345, C-123, (D-)41017" },
            { key: "Date", label: "Dates", type: "list", hint: "One per plan number: M/YYYY, M/D/YYYY or YYYY" },
            { key: "PlanName", label: "Plan name", type: "text" },
            { key: "Owner", label: "Owner", type: "text" }
        ],
        order: ["id", "Owner", "PlanName", "PLAN", "Date"],
        blank: { Owner: null, PlanName: null, PLAN: "", Date: "" },
        check: function (p) {
            const problems = {};
            const plan = planNumberProblem(p.PLAN);
            const date = dateProblem(p.Date);
            if (plan) problems.PLAN = plan;
            if (date) problems.Date = date;
            const n = splitList(p.PLAN).length, d = splitList(p.Date).length;
            if (!plan && !date && n !== d) {
                problems.Date = `${n} plan number${n > 1 ? "s" : ""} but ${d} date${d > 1 ? "s" : ""}: give one date per plan number, in the same order`;
            }
            return problems;
        },
        name: function (p) { return `Plan ${p.id}` + (p.PlanName ? ` · ${p.PlanName}` : p.PLAN ? ` · ${splitList(p.PLAN)[0]}` : ""); },
        show: setPlansData,
        style: Object.assign({ weight: 4, opacity: 1 }, highlight("chosen", false))   // As a chosen plan (highlight.js)
    },
    // NHDOT road plan sheets: one outline per sheet, File (the PDF, e.g.
    // S3187.POP) and Page saying which; PLAN and Date come from the project
    // (NHDOTSheets.json). Ids from 100001, apart from the deeds'.
    nhdot: {
        label: "NHDOT sheets", one: "sheet", file: "NHDOTPlans.geojson", shape: "Polygon", firstId: 100001,
        fields: [
            { key: "File", label: "NHDOT PDF", type: "select",
              get options() { return Array.from(nhdotSheets().keys()); },
              optionLabel: file => { const s = nhdotSheets().get(file); return s ? `${s.project.plan.replace(/^NH:/, "")} ${s.set.kind} (${s.project.year})` : file; } },
            { key: "Page", label: "Page in the PDF", type: "number", hint: "The PDF's page number (the sheet chooser above fills this in)" },
            { key: "Sheet", label: "Sheet number on the plan", type: "text", hint: "As printed on the sheet, if it has one (e.g. 5 or R-3)" },
            { key: "PlanName", label: "Name", type: "text", hint: "Optional: without one, the card shows the project's name and road" },
            { key: "PLAN", label: "Plan number", type: "shown", hint: "From the project" },
            { key: "Date", label: "Year", type: "shown", hint: "From the project" }
        ],
        order: ["id", "PLAN", "Date", "File", "Page", "Sheet", "PlanName"],
        blank: { PLAN: "", Date: "", File: "", Page: null, Sheet: null, PlanName: null },
        check: function (p) {
            const problems = {};
            const found = nhdotSheets().get(p.File);
            if (!p.File) problems.File = "Choose the PDF";
            else if (nhdotSheets().size && !found) problems.File = `${p.File} isn't one of the NHDOT PDFs`;
            const pages = found && found.set.pages ? found.set.pages.length : 0;
            if (!Number.isInteger(p.Page) || p.Page < 1) problems.Page = "Enter the page number (1 or more)";
            else if (pages && p.Page > pages) problems.Page = `That PDF has ${pages} pages`;
            return problems;
        },
        name: function (p) { return `Sheet ${p.id}` + (p.File ? ` · ${p.File} p. ${p.Page || "?"}` : ""); },
        show: function (fc) {
            fc.features.forEach(f => deriveNhdot(f.properties));
            setPlansData(fc, "nhdot");
        },
        style: Object.assign({ weight: 4, opacity: 1 }, highlight("chosen", false))
    },
    markers: {
        label: "Bound markers", one: "marker", file: "TownBoundaryMarkers.geojson", shape: "Point",
        photoFolder: "TownBoundaryMarkers",
        fields: [
            { key: "ID", label: "ID", type: "text", hint: "The towns' letters, with a number between three-town markers (e.g. AHP, HP3, AH5a)" },
            { key: "Towns", label: "Towns", type: "text", hint: "Two or three towns, separated by dashes (e.g. Hampstead-Plaistow)" },
            { key: "OffTownLine", label: "Off the town line", type: "checkbox" },
            { key: "Longitude", label: "GPS longitude", type: "number", hint: "Empty until measured. Entering both moves the marker there" },
            { key: "Latitude", label: "GPS latitude", type: "number" },
            { key: "Plans", label: "Plans", type: "list", hint: "Plan numbers, separated by commas" },
            { key: "ID-OLD", label: "Old ID", type: "text" },
            { key: "Notes", label: "Notes", type: "textarea" },
            { key: "Photos", label: "Photos", type: "photos", hint: "In gallery order; the starred one shows in the tooltip" }
        ],
        order: ["id", "Longitude", "Latitude", "ID", "Towns", "OffTownLine", "Plans", "Notes", "ID-OLD", "Photos", "Photo"],
        blank: { Longitude: null, Latitude: null, ID: "", Towns: "", OffTownLine: false, Plans: null, Notes: null, Photos: null, Photo: null },
        check: function (p, f) {
            const problems = {};
            const id = String(p.ID || "");
            if (!id) problems.ID = "Enter an ID";
            else if (!/^[A-Z][A-Za-z]*\d*[a-z]?$/.test(id)) problems.ID = "Letters for the towns, then a number if it's between three-town markers (e.g. HP3, AH5b, AHP)";
            else if (data.markers && data.markers.features.some(g => g !== f && !data.markers.removed.has(g.properties.id) && g.properties.ID === id)) problems.ID = `Another marker is also ${id}`;
            const towns = String(p.Towns || "").split("-").filter(Boolean);
            if (towns.length < 2 || towns.length > 3) problems.Towns = "Two or three towns, separated by dashes";
            else if (/\d/.test(id) === (towns.length === 3)) problems.Towns = towns.length === 3 ? "Three towns, but the ID has a number: is it a three-town marker?" : "Two towns, but the ID has no number: a three-town marker needs all three towns";
            const lng = p.Longitude, lat = p.Latitude;
            const hasLng = lng !== null && lng !== "" && lng !== undefined, hasLat = lat !== null && lat !== "" && lat !== undefined;
            if (hasLng && (typeof lng !== "number" || lng < -72 || lng > -70)) problems.Longitude = "Not a longitude around Hampstead (about -71.1 to -71.3)";
            if (hasLat && (typeof lat !== "number" || lat < 42 || lat > 43.5)) problems.Latitude = "Not a latitude around Hampstead (about 42.85 to 42.92)";
            if (hasLng !== hasLat) problems[hasLng ? "Latitude" : "Longitude"] = "Enter both, or neither until it's measured";
            if (hasLng && hasLat && !problems.Longitude && !problems.Latitude && f) {
                const c = f.geometry.coordinates[0];
                const off = L.latLng(c[1], c[0]).distanceTo(L.latLng(lat, lng));
                if (off > 1) problems.Longitude = `The marker is ${off.toFixed(1)} m from this GPS position: retype a value to move it there, or correct the position`;
            }
            const plan = planNumberProblem(p.Plans, true);
            if (plan) problems.Plans = plan;
            return problems;
        },
        name: function (p) { return `Marker ${p.ID || p.id}`; },
        show: setMarkersData,
        style: { color: "#00B7FF", weight: 3 }
    },
    // Pins fitting an old map (basemaps.js) to today's ground: a line of two
    // points, the spot on the old map (as its file places it), then the same
    // spot today. Shown only while they're being edited.
    pins: {
        label: "Old map pins", one: "pin", file: "OldMapPins.geojson", shape: "Line",
        twoPoints: true,      // Drawing stops at the second point; no + at the ends
        keepEdited: true,     // The map gets the one being edited too (the old map refits as it moves)
        fields: [   // Map: the old map chosen at the top of the panel
            { key: "Name", label: "What the spot is", type: "text", hint: "e.g. Wash Pond outlet, Main St and Emerson Ave, AHP corner" }
        ],
        order: ["id", "Map", "Name"],
        blank: { Map: OLD_MAPS[0], Name: "" },   // Map set to the one chosen (newBlank)
        check: function (p, f) {
            const problems = {};
            if (!OLD_MAPS.includes(p.Map)) problems.Map = "Choose the old map";
            if (!String(p.Name || "").trim()) problems.Name = "Say what the spot is";
            if (f && rings(f.geometry).some(r => r.length !== 2)) problems.Map = (problems.Map ? problems.Map + ". " : "") +
                "A pin is two points: the spot on the old map, then the same spot today";
            return problems;
        },
        name: function (p) { return `Pin ${p.id}` + (p.Name ? ` · ${p.Name}` : ""); },
        // The map gets all of them (each old map is bent by its own); only the
        // chosen map's are drawn and editable
        show: function (fc, hide) {
            const layer = data.pins;
            const all = layer ? layer.features.filter(f => !layer.removed.has(f.properties.id)) : fc.features;
            setOldMapPins(Object.assign({}, fc, { features: all }), hide, pinMap);
        },
        style: { color: "#FF6D00", weight: 3, opacity: 1 }
    }
};

// An NHDOT sheet's plan number and year, from its project
function deriveNhdot(p) {
    const found = nhdotSheets().get(p.File);
    if (!found) return;
    p.PLAN = found.project.plan;
    p.Date = String(found.project.year);
}

const LAYER_KEY = "hampsteadHistory.edit.layer";
const PIN_MAP_KEY = "hampsteadHistory.edit.pinMap";   // The old map whose pins are being edited
const EDITS_KEY = "hampsteadHistory.edits.";   // + layer: unsaved changes

// ---------- State ----------

// Per layer: { fc (the file as loaded, without features), features (in file
// order), byId, original (id -> JSON as loaded), removed (ids), lastModified, source }
const data = {};
let active = readLocal(LAYER_KEY) in LAYERS ? readLocal(LAYER_KEY) : "walls";
let selected = null;      // { key, id, layer, history (JSON of each state, for Undo) }
let drawing = null;       // "new" or "extend" while drawing
let extendTarget = null;  // { part, atStart } while adding points to an end of a wall
let pickedVertex = null;  // The point clicked (red), for the Delete key
let dragging = false;     // A point is being dragged
let pendingNew = {};      // Details chosen (right-click menu) for the wall being drawn
let saving = false;       // A Save is under way
let dataDir = null;       // The website folder's app/data (File System Access)
let rootDir = null;       // The folder chosen
let photosDir = null;     // The website's top folder (holds assets/images), if that's the one chosen

function readLocal(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (err) { return null; }
}

function writeLocal(key, value) {
    try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
        setNote("Couldn't keep changes in this browser (storage full or blocked): save soon.", true);
    }
}

// ---------- Panes ----------

map.createPane("hover").style.zIndex = 585;            // Orange: the wall or plan under the mouse
map.getPane("hover").style.pointerEvents = "none";
map.createPane("editing").style.zIndex = 590;          // The feature being edited, above walls (450)
const snapPane = map.createPane("snapping");
snapPane.style.display = "none";                       // Snap targets: never drawn

map.pm.setGlobalOptions({
    snappable: true,
    snapDistance: 15,
    snapSegment: true,
    allowSelfIntersection: true,
    removeVertexOn: "contextmenu",
    finishOn: "dblclick",
    panes: { layerPane: "editing", vertexPane: "markerPane", markerPane: "markerPane" },
    templineStyle: { color: "#00B7FF", weight: 3 },
    hintlineStyle: { color: "#00B7FF", dashArray: [5, 5] },
    pathOptions: { color: "#00B7FF", weight: 3, fillOpacity: 0.15 }
});

// ---------- The panel ----------

// Button icons (outline style, after Tabler Icons, MIT licence)
const icon = paths => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
    plus: icon('<path d="M12 5v14"/><path d="M5 12h14"/>'),
    undo: icon('<path d="M9 14l-4-4l4-4"/><path d="M5 10h11a4 4 0 1 1 0 8h-1"/>'),
    revert: icon('<path d="M12 8v4l2 2"/><path d="M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5"/>'),
    trash: icon('<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>'),
    check: icon('<path d="M5 12l5 5l10-10"/>'),
    cancel: icon('<path d="M18 6L6 18"/><path d="M6 6l12 12"/>')
};

const panel = document.createElement("div");
panel.className = "edit-panel";
panel.innerHTML = `
    <div class="edit-row edit-head">
        <label>Editing:
            <select class="edit-layer">
                ${Object.keys(LAYERS).map(k => `<option value="${k}">${LAYERS[k].label}</option>`).join("")}
                <option disabled>Parcels (later)</option>
            </select>
        </label>
        <button type="button" class="edit-icon" data-act="new"></button>
    </div>
    <div class="edit-hint"></div>
    <div class="edit-row edit-fitted" hidden>
        <label class="edit-pin-map-label">Old map: <select class="edit-pin-map">${OLD_MAPS.map(m => `<option>${esc(m)}</option>`).join("")}</select></label>
        <label><input type="checkbox" class="edit-fitted-box"> Show fitted (bent to fit the pins)</label>
    </div>
    <div class="edit-sheets" hidden>
        <div class="edit-sheets-head">
            <button type="button" class="edit-icon" data-act="sheet-prev" title="Previous sheet">&#9664;</button>
            <span class="edit-sheets-label"></span>
            <button type="button" class="edit-icon" data-act="sheet-next" title="Next sheet">&#9654;</button>
        </div>
        <div class="edit-sheets-count"></div>
        <img class="edit-sheets-thumb" alt="" title="Click to see it bigger">
        <div class="edit-sheets-choose">
            <div class="edit-sheets-row">
                <label title="Not a map sheet (title sheet, notes, cross sections...): on Save its pictures move to NHDOT/removed and it's left out of the gallery and this list"><input type="checkbox" class="edit-sheets-remove"> Remove this sheet</label>
                <button type="button" data-act="sheet-place" class="edit-primary">Place this sheet</button>
            </div>
            <div class="edit-sheets-row edit-sheets-options">
                <label><input type="checkbox" class="edit-sheets-unplaced" checked> Skip placed sheets</label>
                <label><input type="checkbox" class="edit-sheets-showremoved"> Show removed</label>
            </div>
        </div>
        <div class="edit-sheets-placing" hidden>
            <div class="edit-sheets-step"></div>
            <div class="edit-sheets-row">
                <button type="button" data-act="sheet-cancel">Cancel</button>
                <button type="button" data-act="sheet-outline" class="edit-primary">Draw outline</button>
            </div>
        </div>
    </div>
    <div class="edit-selected" hidden>
        <div class="edit-selected-head">
            <span class="edit-title"></span>
            <span class="edit-actions">
                <button type="button" class="edit-icon" data-act="undo" title="Undo the last change (Ctrl+Z)">${ICONS.undo}</button>
                <button type="button" class="edit-icon" data-act="revert">${ICONS.revert}</button>
                <button type="button" class="edit-icon" data-act="delete">${ICONS.trash}</button>
                <button type="button" class="edit-icon" data-act="done"></button>
            </span>
        </div>
        <form class="edit-form" autocomplete="off"></form>
    </div>
    <div class="edit-row edit-folder">
        <span class="edit-folder-name"></span>
        <button type="button" data-act="folder"></button>
    </div>
    <div class="edit-row edit-save">
        <span class="edit-count"></span>
        <button type="button" data-act="discard" title="Undo every unsaved change">Discard all</button>
        <button type="button" data-act="save" class="edit-primary">Save</button>
    </div>
    <div class="edit-note" role="status" aria-live="polite"></div>
    <details class="edit-check">
        <summary></summary>
        <ol></ol>
    </details>
    <div class="edit-version">Version ${new URL(import.meta.url).searchParams.get("v") || "?"}</div>
`;
document.body.appendChild(panel);
L.DomEvent.disableClickPropagation(panel);
L.DomEvent.disableScrollPropagation(panel);

const $ = sel => panel.querySelector(sel);
const layerSelect = $(".edit-layer");
const form = $(".edit-form");

// ---------- NHDOT sheet chooser ----------
// While editing NHDOT sheets: steps through every page of every NHDOT PDF
// (NHDOTSheets.json), with its picture (and the gallery shows it big as you
// step). "Remove this sheet" marks a page that isn't a map sheet; on Save its
// pictures move to assets/images/plans/NHDOT/removed/ and it's listed in
// NHDOTRemoved.json (untick it, with Show removed, to put it back).
// "Place this sheet" lays the sheet on the map with Adjust on: line it up,
// then Draw outline draws the plan around it (File and Page filled in). Save
// saves the outline and where the sheet goes (PlanImageFits.json).

const SHEET_KEY = "hampsteadHistory.edit.sheet";             // The sheet the chooser is on: "File#Page"
const REMOVE_KEY = "hampsteadHistory.edit.sheetRemovals";    // Unsaved: image name -> true (remove) / false (put back)

let sheetRemovals = readLocal(REMOVE_KEY) || {};
let placing = null;   // The sheet being placed

function allSheets() {
    const list = [];
    nhdotSheets().forEach(function (found, file) {
        (found.set.pages || []).forEach(pg => list.push({ file: file, page: pg.page, of: found.set.pages.length, size: pg, project: found.project, set: found.set }));
    });
    return list;
}

function sheetName(s) { return nhdotSheetName(s.file, s.page); }
function savedRemoved(s) { return nhdotRemovedSheets().has(sheetName(s)); }
function sheetRemoved(s) { const n = sheetName(s); return n in sheetRemovals ? sheetRemovals[n] : savedRemoved(s); }

function sheetFeature(sheet) {
    const layer = data.nhdot;
    return layer ? layer.features.find(f => !layer.removed.has(f.properties.id) && f.properties.File === sheet.file && Number(f.properties.Page) === sheet.page) || null : null;
}

function sheetPlaced(sheet) {
    return !!sheetFeature(sheet);
}

// Shown in the list: removed ones only with Show removed (or with an unsaved
// change), placed ones unless they're skipped
function sheetShown(s) {
    if (savedRemoved(s) && !(sheetName(s) in sheetRemovals) && !$(".edit-sheets-showremoved").checked) return false;
    return !($(".edit-sheets-unplaced").checked && sheetPlaced(s));
}

let sheetAt = readLocal(SHEET_KEY);

function currentSheetIndex(list) {
    const i = list.findIndex(s => `${s.file}#${s.page}` === sheetAt);
    return i < 0 ? 0 : i;
}

function currentSheet() {
    const list = allSheets();
    return list.length ? list[currentSheetIndex(list)] : null;
}

// Move by step (+1 / -1) to the next sheet shown; 0: stay unless this one
// isn't shown
function moveSheet(step) {
    const list = allSheets();
    if (!list.length) return;
    let i = currentSheetIndex(list);
    if (step === 0 && sheetShown(list[i])) return;
    const dir = step || 1;
    for (let n = 0; n < list.length; n++) {
        i = (i + dir + list.length) % list.length;
        if (sheetShown(list[i])) break;
    }
    sheetAt = `${list[i].file}#${list[i].page}`;
    writeLocal(SHEET_KEY, sheetAt);
}

function sheetLabel(s) {
    return `${s.project.plan.replace(/^NH:/, "")} ${s.set.kind}, page ${s.page} of ${s.of}`;
}

function sheetState(s) {
    const n = sheetName(s);
    if (sheetPlaced(s)) return "placed";
    if (n in sheetRemovals) return sheetRemovals[n] ? "removed when you Save" : "put back when you Save";
    return savedRemoved(s) ? "removed" : "";
}

let galleryAt = null;   // The sheet the gallery was last opened on
function refreshSheets() {
    const box = $(".edit-sheets");
    box.hidden = active !== "nhdot";
    if (box.hidden) { placing = null; return; }
    const list = allSheets();
    const label = $(".edit-sheets-label"), img = $(".edit-sheets-thumb");
    $(".edit-sheets-choose").hidden = !!placing;
    $(".edit-sheets-placing").hidden = !placing;
    if (!list.length) {
        label.textContent = "No NHDOT sheet pictures yet (they're made from the PDFs by tools/build_nhdot_sheets.py)";
        img.hidden = true;
        $('[data-act="sheet-place"]').disabled = true;
        return;
    }
    if (!placing) moveSheet(0);
    const s = placing || list[currentSheetIndex(list)];
    const state = sheetState(s);
    label.textContent = sheetLabel(s) + (state ? ` (${state})` : "");
    // Where it is in the list: removed sheets don't count unless they're shown
    const counted = list.filter(x => !savedRemoved(x) || sheetName(x) in sheetRemovals || $(".edit-sheets-showremoved").checked);
    const at = counted.findIndex(x => x.file === s.file && x.page === s.page);
    const placedCount = counted.filter(sheetPlaced).length;
    const removedCount = list.filter(sheetRemoved).length;
    $(".edit-sheets-count").textContent = (at >= 0 ? `Sheet ${at + 1} of ${counted.length}` : `${counted.length} sheets`) +
        ` · ${placedCount} placed · ${removedCount} removed`;
    img.hidden = false;
    img.classList.toggle("removed", sheetRemoved(s));
    const src = nhdotSheetImage(s.file, s.page, true);
    if (img.getAttribute("src") !== src) img.src = src;
    // A sheet moved to by itself (e.g. the next one after placing): the open gallery follows
    if (isGalleryOpen() && galleryAt && galleryAt !== `${s.file}#${s.page}`) showSheetInGallery(s);

    const remove = $(".edit-sheets-remove");
    remove.checked = sheetRemoved(s);
    remove.disabled = sheetPlaced(s) || !!drawing;
    remove.parentElement.title = sheetPlaced(s) ? "It's placed: delete its outline first to remove it" :
        "Not a map sheet (title sheet, notes, cross sections...): on Save its pictures move to NHDOT/removed and it's left out of the gallery and this list";
    const place = $('[data-act="sheet-place"]');
    place.disabled = !!drawing || sheetRemoved(s);
    place.textContent = sheetPlaced(s) ? "Place it again" : "Place this sheet";

    if (placing) {
        $(".edit-sheets-step").textContent = drawing === "new"
            ? "Draw the plan's outline around the area the sheet shows: click to add points, double-click to finish (Esc stops)."
            : "Line the sheet up with the map: drag it to move it, drag a corner to turn and scale it (Solid, in the box at the top, sees through it). Then Draw outline.";
        $('[data-act="sheet-outline"]').disabled = !!drawing;
    }
}
map.on("nhdotsheets", refreshPanel);

// The whole PDF in the gallery, at this sheet
function showSheetInGallery(s) {
    const pages = s.set.pages || [];
    galleryAt = `${s.file}#${s.page}`;
    openGallery({
        title: `${s.project.name}, ${s.project.route} (${s.project.year})`,
        items: pages.map(function (pg) {
            const one = { file: s.file, page: pg.page };
            const state = sheetRemoved(one) ? " (removed)" : sheetPlaced(one) ? " (placed)" : "";
            return {
                src: nhdotSheetImage(s.file, pg.page), thumb: nhdotSheetImage(s.file, pg.page, true),
                original: s.set.pdf + "#page=" + pg.page, originalTitle: "Open NHDOT's PDF at this page (in a new tab)",
                width: pg.width, height: pg.height, caption: `${s.set.kind}, page ${pg.page} of ${pages.length}${state}`
            };
        }),
        start: Math.max(0, pages.findIndex(pg => pg.page === s.page)),
        layout: "single"
    });
}

// The sheet as an image for the map (planoverlay.js), with its outline if placed
function sheetOnMapItem(s) {
    const f = sheetFeature(s);
    return {
        key: "NHDOT/" + sheetName(s),
        src: nhdotSheetImage(s.file, s.page),
        width: s.size.width, height: s.size.height,
        title: sheetLabel(s),
        geometry: f ? f.geometry : null
    };
}

function stopPlacing() {
    if (!placing) return;
    const s = placing;
    placing = null;
    if (drawing === "new") stopDrawing();
    if (!sheetPlaced(s)) discardPlanFits("NHDOT/" + sheetName(s));   // Never got an outline
    if (planOnMapKey() === "NHDOT/" + sheetName(s)) hidePlanOnMap();
}

panel.addEventListener("click", function (e) {
    const act = e.target.closest("[data-act]") && e.target.closest("[data-act]").dataset.act;
    if (act === "sheet-prev" || act === "sheet-next") {
        moveSheet(act === "sheet-next" ? 1 : -1);
        refreshSheets();
        const s = currentSheet();
        if (s) showSheetInGallery(s);
    }
    if (act === "sheet-place") {
        const s = currentSheet();
        if (!s) return;
        placing = s;
        showPlanOnMap(sheetOnMapItem(s), { adjust: true });
        refreshPanel();
    }
    if (act === "sheet-outline" && placing) {
        if (planOnMapKey() !== "NHDOT/" + sheetName(placing)) showPlanOnMap(sheetOnMapItem(placing));
        keepPlanFit();            // Where it is now is where it goes
        setPlanAdjusting(false);  // So the clicks reach the map
        const s = placing;
        startDrawing("new");
        pendingNew = { File: s.file, Page: s.page };
        placing = s;              // (startDrawing finishes what was selected)
        refreshPanel();
    }
    if (act === "sheet-cancel") { stopPlacing(); refreshPanel(); }
    if (e.target.closest(".edit-sheets-thumb")) {
        const s = placing || currentSheet();
        if (s) showSheetInGallery(s);
    }
});
$(".edit-sheets-unplaced").addEventListener("change", function () { refreshSheets(); });
$(".edit-sheets-showremoved").addEventListener("change", function () { refreshSheets(); });
$(".edit-sheets-remove").addEventListener("change", function () {
    const s = currentSheet();
    if (!s) return;
    const want = $(".edit-sheets-remove").checked;
    if (want === savedRemoved(s)) delete sheetRemovals[sheetName(s)];
    else sheetRemovals[sheetName(s)] = want;
    writeLocal(REMOVE_KEY, Object.keys(sheetRemovals).length ? sheetRemovals : null);
    if (want) moveSheet(1);   // On to the next sheet
    refreshPanel();
    const next = currentSheet();
    if (next) showSheetInGallery(next);
});

// Unsaved sheet removals and image fits (besides the layers' changes)
function unsavedExtras() {
    return Object.keys(sheetRemovals).length + unsavedPlanFits();
}
map.on("planfitchange", refreshPanel);

layerSelect.value = active;

function setHint(text) { $(".edit-hint").textContent = text; }

function setNote(text, warn) {
    const note = $(".edit-note");
    note.onclick = null;
    note.textContent = text || "";
    note.classList.toggle("warn", !!warn);
}

function defaultHint() {
    const cfg = LAYERS[active];
    if (pinsLocked()) return "Show fitted is on: the pins can only be looked at. Untick it to add, change or delete pins.";
    if (active === "pins") {
        return selected
            ? "Drag either end to move it: the first end is the spot on the old map, the second the same spot today. Tick \"Show fitted\" to see the old map bent to fit."
            : "Pins bend an old map to fit today's: each goes from a spot on the old map to the same spot today. Choose the old map below (and show it from the basemap list, overlaid on an aerial or topo). With \"Show fitted\" off, it shows where its source puts it: + then click the spot on the old map, then the same spot today. Click a pin to change it.";
    }
    if (!isLayerShown(active)) return `${cfg.label} are turned off in the settings panel: turn them on to edit them.`;
    if (selected && LAYERS[selected.key].shape === "Point") return "Drag the marker to move it (it snaps to nearby walls, plans and markers). Typing its GPS position moves it there.";
    return selected
        ? (selected.key === "walls"
            ? "Drag a point to move it; drag or click a dot between points to add one; click a point and press Delete to delete it. Right-click a point for Delete point or Split; right-click any wall for its Status and Sparse."
            : "Drag a point to move it; drag or click a dot between points to add one; click a point and press Delete (or right-click it) to delete it.") +
          (LAYERS[selected.key].shape === "Line" ? " The + past each end adds points to that end." : "") + " Points snap to nearby walls and plans (and parcel corners, with Parcels on)."
        : `Click a ${cfg.one} to edit it, or + (beside ${cfg.label}) to draw a new one.`;
}

// Buttons and counts, after anything changes
function refreshPanel() {
    const cfg = LAYERS[active];
    const newBtn = $('[data-act="new"]');
    newBtn.innerHTML = drawing === "new" ? ICONS.cancel : ICONS.plus;
    newBtn.title = drawing === "new" ? "Cancel the new " + cfg.one + " (Esc)" : "New " + cfg.one;
    newBtn.disabled = !data[active] || (!!drawing && drawing !== "new") || pinsLocked();
    if (pinsLocked()) newBtn.title = "Untick Show fitted to add pins";

    // The one being edited: its name, buttons and form
    $(".edit-selected").hidden = !selected;
    if (selected) {
        const one = LAYERS[selected.key].one;
        $(".edit-title").textContent = LAYERS[selected.key].name(data[selected.key].byId.get(selected.id).properties) +
            (isNew(selected.key, selected.id) ? " (new)" : "");
        $('[data-act="undo"]').disabled = !!drawing || selected.history.length < 2;
        $('[data-act="revert"]').disabled = !!drawing || !isChanged(selected.key, selected.id);
        $('[data-act="revert"]').title = `Undo all of this ${one}'s unsaved changes`;
        $('[data-act="delete"]').disabled = !!drawing;
        $('[data-act="delete"]').title = pickedVertex ? "Delete the selected point (Delete)" : `Delete this ${one} (Delete)`;
        $('[data-act="done"]').innerHTML = drawing ? ICONS.cancel : ICONS.check;
        $('[data-act="done"]').title = drawing ? "Stop adding points (Esc)" : "Done (Esc)";
    }

    const n = Object.keys(LAYERS).reduce((sum, k) => sum + changedIds(k).length, 0) + unsavedExtras();
    $(".edit-count").textContent = n ? `${n} unsaved change${n > 1 ? "s" : ""}` : "No unsaved changes";
    $('[data-act="save"]').disabled = !n || saving;
    $('[data-act="discard"]').disabled = !n || saving;

    $(".edit-folder-name").innerHTML = dataDir ? `<b>Folder:</b> ${esc(rootDir.name)}${photosDir ? "" : " (choose the top website folder for photos)"}` : "No folder chosen (saving needs one)";
    $('[data-act="folder"]').textContent = dataDir ? "Change…" : (savedHandle ? "Reconnect folder" : "Choose folder…");
    $('[data-act="folder"]').hidden = !("showDirectoryPicker" in window);
    if (!("showDirectoryPicker" in window)) $(".edit-folder-name").textContent = "This browser can't save to a folder: Save downloads the files instead (Chrome or Edge can save in place).";
    // Until a folder is chosen, only the folder button shows (where saving to a folder works)
    panel.classList.toggle("needs-folder", "showDirectoryPicker" in window && !dataDir);

    $(".edit-fitted").hidden = active !== "pins";
    refreshSheets();
    if (!drawing) setHint(defaultHint());
    refreshCheckList();
}

// ---------- Loading ----------

const SITE_DATA = new URL("../data/", import.meta.url);

async function loadLayer(key) {
    const cfg = LAYERS[key];
    let text, lastModified = null, source;
    if (dataDir) {
        const file = await (await dataDir.getFileHandle(cfg.file)).getFile();
        text = await file.text();
        lastModified = file.lastModified;
        source = "folder";
    } else {
        text = await (await fetch(new URL(cfg.file, SITE_DATA), { cache: "no-store" })).text();
        source = "site";
    }
    const fc = JSON.parse(text);
    const features = fc.features || [];
    delete fc.features;
    const layer = {
        fc: fc, features: features, byId: new Map(), original: new Map(),
        removed: new Set(), lastModified: lastModified, source: source
    };
    let next = features.reduce((max, f) => Math.max(max, Number(f.properties.id) || 0), 0);
    features.forEach(function (f) {
        toMulti(f.geometry);
        if (f.properties.id == null) f.properties = Object.assign({ id: ++next }, f.properties);   // Every feature needs one
        layer.byId.set(f.properties.id, f);
        layer.original.set(f.properties.id, JSON.stringify(f));
    });
    data[key] = layer;
    applyStoredEdits(key);
}

// Unsaved changes from earlier visits: { changes: { id: feature, or null if deleted } }
function applyStoredEdits(key) {
    const stored = readLocal(EDITS_KEY + key);
    if (!stored || !stored.changes) return 0;
    const layer = data[key];
    let n = 0;
    Object.keys(stored.changes).forEach(function (idText) {
        const id = Number(idText);
        const f = stored.changes[idText];
        if (f === null) {
            if (layer.byId.has(id)) { layer.removed.add(id); n++; }
            return;
        }
        if (!layer.byId.has(id)) layer.features.push(f);
        else layer.features[layer.features.indexOf(layer.byId.get(id))] = f;
        layer.byId.set(id, f);
        n++;
    });
    return n;
}

function storeEdits(key) {
    const layer = data[key];
    const changes = {};
    changedIds(key).forEach(function (id) {
        changes[id] = layer.removed.has(id) ? null : layer.byId.get(id);
    });
    writeLocal(EDITS_KEY + key, Object.keys(changes).length ? { changes: changes } : null);
}

// ---------- Changes ----------

function isChanged(key, id) {
    const layer = data[key];
    if (layer.removed.has(id)) return true;
    const f = layer.byId.get(id);
    return !!f && JSON.stringify(f) !== layer.original.get(id);
}

function changedIds(key) {
    const layer = data[key];
    if (!layer) return [];
    const ids = [];
    layer.byId.forEach(function (f, id) { if (isChanged(key, id)) ids.push(id); });
    return ids;
}

function nextId(key) {
    let max = (LAYERS[key].firstId || 1) - 1;
    data[key].byId.forEach(function (f, id) { if (id > max) max = id; });
    return max + 1;
}

function changed(key) {
    storeEdits(key);
    bboxCache.delete(key);
    refreshPanel();
    scheduleProblems();
}

// ---------- Drawing the layers ----------

// Hand the layer's features to the map's own drawing (walls.js / plans.js),
// leaving out deleted ones and the one being edited (drawn on top instead)
function redraw(key) {
    const layer = data[key];
    const hide = selected && selected.key === key ? selected.id : null;
    // Markers: the town line still goes through the one being edited, so all go, with its id
    const keep = LAYERS[key].shape === "Point" || LAYERS[key].keepEdited ? f => !layer.removed.has(f.properties.id)
        : f => !layer.removed.has(f.properties.id) && f.properties.id !== hide;
    LAYERS[key].show(Object.assign({}, layer.fc, { features: layer.features.filter(keep) }), hide);
    scheduleSnapTargets();
    scheduleProblems();
}

function isLayerShown(key) {
    if (key === "walls") return wallsShown();
    if (key === "markers") return markersShown();
    if (key === "pins") return active === "pins";
    return shownPlanIds().size > 0 || (selected && selected.key === key);
}

// Ids on show for a layer (null: all of them)
function shownIds(key) {
    if (key === "walls") return wallsShown() ? null : new Set();
    if (key === "markers") return markersShown() ? null : new Set();
    if (key === "pins") {
        if (active !== "pins" || !data.pins) return new Set();
        return new Set(data.pins.features.filter(f => f.properties.Map === pinMap).map(f => f.properties.id));
    }
    return shownPlanIds();
}

// GeoJSON Line/Polygon -> Multi (the files use Multi throughout)
function toMulti(geometry) {
    if (geometry.type === "LineString") { geometry.type = "MultiLineString"; geometry.coordinates = [geometry.coordinates]; }
    if (geometry.type === "Polygon") { geometry.type = "MultiPolygon"; geometry.coordinates = [geometry.coordinates]; }
    if (geometry.type === "Point") { geometry.type = "MultiPoint"; geometry.coordinates = [geometry.coordinates]; }
    return geometry;
}

// ---------- Finding what was clicked ----------

const bboxCache = new Map();   // key -> Map(id -> [west, south, east, north])

function bboxes(key) {
    if (bboxCache.has(key)) return bboxCache.get(key);
    const boxes = new Map();
    data[key].byId.forEach(function (f, id) {
        let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
        eachPoint(f.geometry, function (c) {
            if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0];
            if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1];
        });
        boxes.set(id, [w, s, e, n]);
    });
    bboxCache.set(key, boxes);
    return boxes;
}

function eachPoint(geometry, fn) {
    (function walk(c) {
        if (typeof c[0] === "number") fn(c);
        else c.forEach(walk);
    })(geometry.coordinates);
}

// Lines (or polygon rings) of a Multi geometry (none for points)
function rings(geometry) {
    if (geometry.type === "MultiPoint") return [];
    return geometry.type === "MultiPolygon" ? [].concat(...geometry.coordinates) : geometry.coordinates;
}

function segmentDistance(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function insideRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function insidePolygon(lng, lat, geometry) {
    return geometry.coordinates.some(function (polygon) {
        return insideRing(lng, lat, polygon[0]) && !polygon.slice(1).some(hole => insideRing(lng, lat, hole));
    });
}

// The feature of this layer at a point: the nearest line within a few pixels;
// for polygons, a nearby edge, or else the smallest one the point is inside
//   options: near (pixels; default 8), edgesOnly (not inside polygons), exclude (an id)
function featureAt(key, latlng, options) {
    options = options || {};
    const NEAR = options.near || 10;
    const layer = data[key];
    const shown = shownIds(key);
    const p = map.latLngToContainerPoint(latlng);
    const corner = map.containerPointToLatLng(p.add([NEAR, NEAR]));
    const tolLng = Math.abs(corner.lng - latlng.lng), tolLat = Math.abs(corner.lat - latlng.lat);
    let best = null, bestDistance = NEAR, inside = null, insideSize = Infinity;

    bboxes(key).forEach(function (box, id) {
        if (layer.removed.has(id) || id === options.exclude) return;
        if (shown && !shown.has(id) && !(selected && selected.key === key && selected.id === id)) return;
        if (latlng.lng < box[0] - tolLng || latlng.lng > box[2] + tolLng ||
            latlng.lat < box[1] - tolLat || latlng.lat > box[3] + tolLat) return;
        const f = layer.byId.get(id);
        if (f.geometry.type === "MultiPoint") {
            f.geometry.coordinates.forEach(function (c) {
                const d = map.latLngToContainerPoint([c[1], c[0]]).distanceTo(p);
                if (d < bestDistance + 4) { bestDistance = d - 4; best = id; }
            });
        }
        rings(f.geometry).forEach(function (line) {
            let prev = null;
            line.forEach(function (c) {
                const pt = map.latLngToContainerPoint([c[1], c[0]]);
                if (prev) {
                    const d = segmentDistance(p, prev, pt);
                    if (d < bestDistance) { bestDistance = d; best = id; }
                }
                prev = pt;
            });
        });
        if (!options.edgesOnly && LAYERS[key].shape === "Polygon" && insidePolygon(latlng.lng, latlng.lat, f.geometry)) {
            const size = (box[2] - box[0]) * (box[3] - box[1]);
            if (size < insideSize) { insideSize = size; inside = id; }
        }
    });
    return best !== null ? best : inside;
}

let lastDrag = 0;   // When a point was last dragged: the click that ends a drag isn't a pick

// Where the mouse button went down: a drag that starts in the panel (e.g.
// selecting text in a field) and lets go over the map isn't a click on the map
let downInPanel = false;
document.addEventListener("pointerdown", function (e) {
    downInPanel = !!(e.target.closest && e.target.closest(".edit-panel, .leaflet-control, .edit-menu"));
    // Selecting text in a field: the field keeps the mouse until it's let go,
    // wherever it goes (off either side of the panel), so nothing else reacts
    if (e.button === 0 && e.target.matches && e.target.matches(".edit-panel input[type=text], .edit-panel textarea")) {
        try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* Not supported: fine */ }
    }
}, true);

function onPick(latlng, target) {
    if (drawing || downInPanel || Date.now() - lastDrag < 400) return;
    // Clicks on the points of the one being edited are Geoman's
    if (target && target.closest && target.closest(".marker-icon, .edit-panel, .edit-end-plus")) return;
    pickVertex(null);
    if (pinsLocked()) return;
    if (!isLayerShown(active) && !selected) return;
    const id = featureAt(active, latlng);
    if (id === null) finish();
    else if (!selected || selected.key !== active || selected.id !== id) select(active, id);
}

map.on("click", function (e) { onPick(e.latlng, e.originalEvent.target); });
overridePlanChoice(function (e) { onPick(e.latlng, e.originalEvent.target); });
overrideMarkerChoice(function (e) { onPick(e.latlng, e.originalEvent.target); });
setMarkerTooltips(false);   // The form shows the details
setPlanHover(false);   // The editor does its own highlighting

// ---------- Editing one feature ----------

const EDIT_OPTIONS = { snappable: true, snapDistance: 15, allowSelfIntersection: true, removeVertexOn: "contextmenu" };
// Pins keep their two points: no + between them for adding more
// Walls: right-click opens the editor's menu (Delete point, Split, Status…), so
// Geoman's own right-click removal is moved to an event that never happens
const editOptions = key => LAYERS[key].twoPoints ? Object.assign({ hideMiddleMarkers: true }, EDIT_OPTIONS)
    : key === "walls" ? Object.assign({}, EDIT_OPTIONS, { removeVertexOn: "editNeverRemove" })
    : EDIT_OPTIONS;

// keepHistory: the same one again (after Undo, or adding points), keeping its Undo steps
function select(key, id, zoom, keepHistory) {
    if (key === "pins" && pinsLocked()) return;
    const history = keepHistory && selected && selected.key === key && selected.id === id ? selected.history : null;
    finish();
    const cfg = LAYERS[key];
    const f = data[key].byId.get(id);
    if (!f) return;
    const layer = cfg.shape === "Point"
        ? L.marker(L.latLng(f.geometry.coordinates[0][1], f.geometry.coordinates[0][0]), {
            icon: L.divIcon({ className: "edit-point", iconSize: [20, 20] }), snapIgnore: true
        })
        : L.geoJSON(f, { style: cfg.style, pane: "editing", snapIgnore: true }).getLayers()[0];
    selected = { key: key, id: id, layer: layer, history: history || [JSON.stringify(f)] };
    clearHover();
    layer.addTo(map);
    layer.pm.enable(editOptions(key));
    layer.on("pm:edit pm:vertexremoved pm:vertexadded pm:markerdragend", function () {
        geometryEdited();
        afterLayout();
    });
    layer.on("pm:markerdragstart", function () {
        lastDrag = Date.now();
        dragging = true;
        clearTimeout(recordTimer);   // The drag's end makes the Undo step
        pickVertex(null);
    });
    layer.on("pm:markerdragend", function () {
        lastDrag = Date.now();
        dragging = false;
        clearGhosts();
        record(true);
        refreshPanel();
    });
    layer.on("pm:markerdrag", function (e) {
        if (e.markerEvent && e.markerEvent.target) showGhosts(e.markerEvent.target.getLatLng());
        afterLayout();
    });
    layer.on("pm:vertexclick", function (e) { if (e.markerEvent) pickVertex(e.markerEvent.target); });
    layer.on("pm:dragstart", function () { lastDrag = Date.now(); dragging = true; clearTimeout(recordTimer); });
    layer.on("pm:drag", function () { showGhosts(layer.getLatLng()); });
    layer.on("pm:dragend", function () {
        lastDrag = Date.now();
        dragging = false;
        clearGhosts();
        geometryEdited();
        record(true);
        renderForm();   // A GPS position problem may show
        refreshPanel();
    });
    redraw(key);
    if (zoom && layer.getBounds) map.fitBounds(layer.getBounds(), { maxZoom: 19, padding: [80, 80] });
    else if (zoom) map.setView(layer.getLatLng(), Math.max(map.getZoom(), 17));
    renderForm();
    afterLayout();
    refreshPanel();
}

function geometryEdited() {
    if (!selected) return;
    const f = data[selected.key].byId.get(selected.id);
    f.geometry = toMulti(selected.layer.toGeoJSON(false).geometry);
    if (!dragging) record();
    changed(selected.key);
    if (LAYERS[selected.key].shape === "Point" || LAYERS[selected.key].keepEdited) redraw(selected.key);   // The town line follows; an old map refits
}

// Stop editing (keeping the changes)
function finish() {
    if (!selected) return;
    clearTimeout(recordTimer);
    const { key, layer } = selected;
    pickVertex(null);
    layer.pm.disable();
    map.removeLayer(layer);
    selected = null;
    endHandles.clearLayers();
    clearGhosts();
    form.innerHTML = "";
    redraw(key);
    refreshPanel();
}

// ---------- Undo ----------
// Each change to the one being edited adds a step (a copy of it as it now is)

// Changes close together (Geoman reports a few for one drag of a +) make one
// step: a step is taken after a short pause, or right away when now is true
let recordTimer = null;

function record(now) {
    clearTimeout(recordTimer);
    if (!now) {
        recordTimer = setTimeout(function () { record(true); refreshPanel(); }, 400);
        return;
    }
    if (!selected) return;
    const json = JSON.stringify(data[selected.key].byId.get(selected.id));
    if (json !== selected.history[selected.history.length - 1]) selected.history.push(json);
}

function replaceFeature(key, id, f) {
    const layer = data[key];
    layer.features[layer.features.indexOf(layer.byId.get(id))] = f;
    layer.byId.set(id, f);
}

function undo() {
    if (!selected || drawing) return;
    record(true);   // Any change still waiting to become a step
    if (selected.history.length < 2) return;
    const { key, id } = selected;
    selected.history.pop();
    replaceFeature(key, id, JSON.parse(selected.history[selected.history.length - 1]));
    changed(key);
    select(key, id, false, true);
}

// ---------- Points: picking one for Delete, + to add one, + at the ends ----------

function pickVertex(marker) {
    if (pickedVertex && pickedVertex._icon) pickedVertex._icon.classList.remove("edit-vertex-picked");
    pickedVertex = marker;
    if (marker && marker._icon) marker._icon.classList.add("edit-vertex-picked");
    if (selected) refreshPanel();   // The Delete button's tooltip
}

function deletePickedVertex() {
    if (!selected || !pickedVertex) return;
    const marker = pickedVertex;
    pickVertex(null);
    selected.layer.pm._removeMarker({ target: marker });   // As right-click does
}

// Geoman's in-between points: small dots (edit.css), with what they do
function decorateMiddles() {
    if (!selected || !selected.layer.pm._markerGroup) return;
    selected.layer.pm._markerGroup.eachLayer(function (m) {
        if (!m.leftM || !m.rightM || !m._icon || !m._icon.classList.contains("marker-icon-middle")) return;
        m._icon.title = "Drag to add point. Click to add point here.";
    });
}

// A + just past each end of each line of the wall being edited, joined to
// it by a dashed line: click it to add points to that end
const endHandles = L.layerGroup().addTo(map);
const END_OFFSET = 26;   // Pixels past the end

function drawEndHandles() {
    endHandles.clearLayers();
    labelPinEnds();
    if (!selected || drawing || LAYERS[selected.key].shape !== "Line" || LAYERS[selected.key].twoPoints) return;
    let parts = selected.layer.getLatLngs();
    if (!Array.isArray(parts[0])) parts = [parts];
    parts.forEach(function (part, index) {
        if (part.length < 2) return;
        [[0, 1, true], [part.length - 1, part.length - 2, false]].forEach(function ([end, next, atStart]) {
            const pe = map.latLngToLayerPoint(part[end]), pn = map.latLngToLayerPoint(part[next]);
            let d = pe.subtract(pn);
            const len = Math.hypot(d.x, d.y) || 1;
            const handle = map.layerPointToLatLng(pe.add(d.multiplyBy(END_OFFSET / len)));
            L.polyline([part[end], handle], {
                pane: "editing", interactive: false, color: "#00B7FF", weight: 2, opacity: 0.7,
                dashArray: "3,4", pmIgnore: true, snapIgnore: true
            }).addTo(endHandles);
            L.marker(handle, {
                icon: L.divIcon({ className: "edit-end-plus", html: "<span class=\"edit-plus\"></span>", iconSize: [20, 20] }),
                title: "Add points to this end", keyboard: false, pmIgnore: true, snapIgnore: true
            }).on("click", function (e) {
                L.DomEvent.stop(e);
                startExtend(index, atStart, part[end]);
            }).addTo(endHandles);
        });
    });
}

// A selected pin's two ends: "Old map" (open circle) and "Today" (dot), on
// Geoman's handles, so they follow a drag
function labelPinEnds() {
    if (!selected || !LAYERS[selected.key].twoPoints || !selected.layer.pm._markers) return;
    const handles = selected.layer.pm._markers.flat(Infinity).filter(m => m && m.getLatLng);
    if (handles.length !== 2) return;
    // Each label on the far side from the other end, so neither sits on the line
    const oldOnLeft = handles[0].getLatLng().lng <= handles[1].getLatLng().lng;
    [["Old map", "pin-end-old"], ["Today", "pin-end-today"]].forEach(function ([text, cls], i) {
        const m = handles[i];
        if (m._icon) m._icon.classList.add(cls);
        const left = (i === 0) === oldOnLeft;
        const tip = m.getTooltip();
        if (tip && tip.options.direction === (left ? "left" : "right")) return;
        if (tip) m.unbindTooltip();
        m.bindTooltip(text, { permanent: true, direction: left ? "left" : "right", offset: [left ? -10 : 10, 0], className: "pin-end-label" });
    });
}

// After the shape or the view changes: the + signs follow (once per frame)
let layoutFrame = null;
function afterLayout() {
    if (layoutFrame) return;
    layoutFrame = requestAnimationFrame(function () {
        layoutFrame = null;
        decorateMiddles();
        drawEndHandles();
    });
}
map.on("zoomend", afterLayout);

// ---------- Orange under the mouse, and faint points to aim at ----------

const hoverLayer = L.layerGroup().addTo(map);
let hoverId = null;
const HOVER = {
    Line: { color: HIGHLIGHT.hover.edge, weight: 6, opacity: 0.9 },
    Polygon: Object.assign({ weight: 4, opacity: 1 }, highlight("hover", false)),   // See-through, as plans (highlight.js)
    Point: Object.assign({ weight: 3, opacity: 1, pane: "hover", interactive: false }, highlight("hover", true))   // Solid, as markers
};

function clearHover() {
    hoverLayer.clearLayers();
    hoverId = null;
    map.getContainer().style.cursor = "";
    hoverCard.classList.remove("visible");
}

// The card beside the one under the mouse: its ID, its fields (as in the
// form), whether it has unsaved changes, and its Check all problems
const hoverCard = document.createElement("div");
hoverCard.className = "marker-tip edit-tip";
hoverCard.setAttribute("role", "tooltip");
document.body.appendChild(hoverCard);

function shownValue(field, value) {
    if (field.type === "checkbox") return value === true ? "Yes" : "";
    if (value == null || value === "") return "";
    if (field.type === "shown" && typeof value === "number") return value.toFixed(3);
    if (field.type === "list") return splitList(value).join(", ");
    return String(value);
}

function hoverCardHtml(key, f) {
    const cfg = LAYERS[key];
    const p = f.properties;
    let html = `<div class="marker-tip-title">${esc(cfg.name(p))}</div><div class="edit-tip-id">ID ${esc(p.id)}</div>`;
    let thumb = "";
    cfg.fields.forEach(function (field) {
        if (field.type === "photos") {
            const photos = photosOf(p);
            if (!photos.length) return;
            const star = p.Photo && photos.includes(p.Photo) ? p.Photo : null;
            html += `<div class="edit-tip-row"><b>Photos:</b> ${photos.length}${star ? ", ★ set" : ", none starred (the first shows)"}</div>`;
            const file = star || photos[0];
            thumb = `<img class="marker-tip-photo" src="${esc(photoUrls(file).thumb)}" data-folder="${esc(cfg.photoFolder)}" data-file="${esc(file)}" alt="">` +
                `<div class="edit-tip-offsite" hidden>Not on the website yet: shown here from your folder; it shows on the map once it's pushed live.</div>`;
            return;
        }
        const value = shownValue(field, p[field.key]);
        if (value) html += `<div class="edit-tip-row"><b>${esc(field.label)}:</b> ${esc(value)}</div>`;
    });
    html += thumb;
    if (isChanged(key, p.id)) html += `<div class="edit-tip-changed">Unsaved changes</div>`;
    const problems = problemsOf(key, f);
    if (problems.length) html += `<div class="edit-tip-problems">${problems.map(esc).join("<br>")}</div>`;
    return html;
}

function placeHoverCard(latlng) {
    const box = map.getContainer().getBoundingClientRect();
    const p = map.latLngToContainerPoint(latlng);
    const w = hoverCard.offsetWidth, h = hoverCard.offsetHeight, GAP = 16, EDGE = 8;
    let x = p.x + GAP;
    if (x + w > box.width - EDGE) x = p.x - GAP - w;
    x = Math.max(EDGE, Math.min(x, box.width - w - EDGE));
    const y = Math.max(EDGE, Math.min(p.y - h / 2, box.height - h - EDGE));
    hoverCard.style.left = Math.round(box.left + x) + "px";
    hoverCard.style.top = Math.round(box.top + y) + "px";
}

function showHover(latlng) {
    if (drawing || dragging) return clearHover();
    const editable = data[active] && isLayerShown(active);
    let id = editable ? featureAt(active, latlng, { exclude: selected && selected.key === active ? selected.id : null }) : null;
    // Nothing of ours here: an NH Stone Wall Mapper wall, if they're on (nhwalls.js)
    const nhWall = id === null ? nhWallAt(latlng) : null;
    if (nhWall) id = "nh:" + nhWall.feature.properties.OBJECTID;
    if (id === hoverId) { if (id !== null) placeHoverCard(latlng); return; }
    clearHover();
    if (id === null) return;
    hoverId = id;
    if (nhWall) {
        hoverCard.innerHTML = nhWallCardHtml(nhWall);
        hoverCard.classList.add("visible");
        placeHoverCard(latlng);
        L.geoJSON(nhWall.feature, { style: HOVER.Line, pane: "hover", interactive: false, pmIgnore: true, snapIgnore: true }).addTo(hoverLayer);
        return;
    }
    hoverCard.innerHTML = hoverCardHtml(active, data[active].byId.get(id));
    hoverCard.classList.add("visible");
    placeHoverCard(latlng);
    const img = hoverCard.querySelector("img");
    if (img) {
        img.addEventListener("load", function () { if (hoverId === id) placeHoverCard(latlng); });
        // Not on the website yet (added since the last push): from your folder, with a note
        img.addEventListener("error", function () {
            if (img.dataset.tried) { img.hidden = true; }
            else { img.dataset.tried = "1"; showLocalPhoto(img); }
            const note = hoverCard.querySelector(".edit-tip-offsite");
            if (note) {
                note.hidden = false;
                if (!photosDir) note.textContent = "Not on the website yet: it shows once it's pushed live (or choose the website's top folder to see it here now).";
            }
            if (!photosDir) img.hidden = true;
            if (hoverId === id) placeHoverCard(latlng);
        });
    }
    L.geoJSON(data[active].byId.get(id), {
        style: HOVER[LAYERS[active].shape], pane: "hover", interactive: false, pmIgnore: true, snapIgnore: true,
        pointToLayer: (f, ll) => L.circleMarker(ll, Object.assign({ radius: 10 }, HOVER.Point))
    }).addTo(hoverLayer);
    map.getContainer().style.cursor = "pointer";
}

// While dragging a point or drawing: the points of the walls and plans near
// the pointer, faintly, to make them easier to snap to
const ghostLayer = L.layerGroup().addTo(map);
let ghostIds = "";

function clearGhosts() {
    ghostLayer.clearLayers();
    ghostIds = "";
}

function showGhosts(latlng) {
    const found = [];
    Object.keys(LAYERS).forEach(function (key) {
        if (!data[key] || !isLayerShown(key)) return;
        const exclude = selected && selected.key === key ? selected.id : null;
        const id = featureAt(key, latlng, { near: 30, edgesOnly: true, exclude: exclude });
        if (id !== null) found.push([key, id]);
    });
    // Parcel corners within 30 pixels
    const p = map.latLngToContainerPoint(latlng);
    const corners = parcelCornersIn(L.latLngBounds(map.containerPointToLatLng(p.subtract([30, 30])), map.containerPointToLatLng(p.add([30, 30]))), 200);
    const ids = found.map(f => f.join(":")).join(",") + "|" + corners.length + (corners.length ? corners[0].join() : "");
    if (ids === ghostIds) return;
    clearGhosts();
    ghostIds = ids;
    corners.forEach(function (c) {
        L.circleMarker(c, {
            pane: "hover", radius: 4, weight: 1.5, color: "#ffffff", opacity: 0.8,
            fillColor: "#B8860B", fillOpacity: 0.5, interactive: false, pmIgnore: true, snapIgnore: true
        }).addTo(ghostLayer);
    });
    found.forEach(function ([key, id]) {
        eachPoint(data[key].byId.get(id).geometry, function (c) {
            L.circleMarker([c[1], c[0]], {
                pane: "hover", radius: 5, weight: 1.5, color: "#ffffff", opacity: 0.8,
                fillColor: "#00B7FF", fillOpacity: 0.35, interactive: false, pmIgnore: true, snapIgnore: true
            }).addTo(ghostLayer);
        });
    });
}

let moveFrame = null, moveLatLng = null;
map.on("mousemove", function (e) {
    moveLatLng = e.latlng;
    if (moveFrame) return;
    moveFrame = requestAnimationFrame(function () {
        moveFrame = null;
        if (drawing) showGhosts(moveLatLng);
        else if (!pinsLocked()) showHover(moveLatLng);
    });
});
map.on("mouseout", function () { clearHover(); if (!drawing) clearGhosts(); });

// ---------- The form ----------

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function renderForm() {
    if (!selected) { form.innerHTML = ""; return; }
    const cfg = LAYERS[selected.key];
    const p = data[selected.key].byId.get(selected.id).properties;
    let html = "";
    cfg.fields.forEach(function (field) {
        const value = p[field.key];
        let input;
        if (field.type === "select") {
            const options = field.options.includes(value) || !value ? field.options : [value].concat(field.options);
            input = `<select name="${field.key}">
                ${value ? "" : `<option value="" selected>Choose…</option>`}
                ${options.map(o => `<option value="${esc(o)}"${o === value ? " selected" : ""}>${esc(field.optionLabel ? field.optionLabel(o) : o)}${field.options.includes(o) ? "" : " (no longer used)"}</option>`).join("")}
            </select>`;
        } else if (field.type === "checkbox") {
            input = `<input type="checkbox" name="${field.key}"${value === true ? " checked" : ""}>`;
        } else if (field.type === "textarea") {
            input = `<textarea name="${field.key}" rows="3">${esc(value)}</textarea>`;
        } else if (field.type === "photos") {
            input = photosHtml(p);
        } else if (field.type === "shown") {
            input = `<span class="edit-value">${value == null || value === "" ? "–" : esc(typeof value === "number" ? value.toFixed(3) : value)}</span>`;
        } else {
            input = `<input type="text" name="${field.key}" value="${esc(value)}">`;
        }
        const checkbox = field.type === "checkbox";
        html += `<div class="edit-field${checkbox ? " edit-checkbox" : ""}" data-field="${field.key}">
            ${checkbox ? `<label>${input} ${esc(field.label)}</label>` : `<label>${esc(field.label)}${input}</label>`}
            ${field.hint ? `<div class="edit-field-hint">${esc(field.hint)}</div>` : ""}
            <div class="edit-problem"></div>
        </div>`;
    });
    html += onMapHtml(selected.key, p);
    form.innerHTML = html;
    showProblems();
}

// Plans and NHDOT sheets with images: buttons to lay each on the map
// (planoverlay.js: its box has Adjust, to line it up, and Save fits)
let onMapItems = [];
function onMapHtml(key, p) {
    onMapItems = [];
    if (key !== "plans" && key !== "nhdot") return "";
    const f = data[key].byId.get(selected.id);
    onMapItems = planImagesForMap(p, f.geometry);
    if (!onMapItems.length) return "";
    return `<div class="edit-onmap"><div class="edit-onmap-label">Image on the map</div><div class="edit-onmap-buttons">` +
        onMapItems.map((item, i) => `<button type="button" data-onmap-item="${i}"${planOnMapKey() === item.key ? ' class="on"' : ""}>${esc(item.title)}</button>`).join("") +
        `</div><div class="edit-field-hint">Lays it over the map; Adjust (in the box at the top) lines it up, then Save fits.</div></div>`;
}

form.addEventListener("click", function (e) {
    const b = e.target.closest("[data-onmap-item]");
    if (!b) return;
    const item = onMapItems[Number(b.dataset.onmapItem)];
    if (item) showPlanOnMap(item);
});
map.on("planonmapchange", function () {
    form.querySelectorAll("[data-onmap-item]").forEach(b => b.classList.toggle("on", onMapItems[Number(b.dataset.onmapItem)] && onMapItems[Number(b.dataset.onmapItem)].key === planOnMapKey()));
});

// "Save fits" in the plan image box: PlanImageFits.json into the website
// folder (old one kept in backups/), or downloaded
setPlanFitEditing(true, async function () {
    if (!unsavedPlanFits()) { setNote("No unsaved image fits."); return; }
    if (!dataDir && "showDirectoryPicker" in window) {
        setNote("Choose your website folder to save into.");
        if (!await chooseFolder()) return;
    }
    try {
        setNote("Saved " + await saveFits() + ". Publish it the usual way when ready.");
    } catch (err) {
        console.error(err);
        setNote(`Couldn't save PlanImageFits.json: ${err.message}`, true);
    }
});

// A data file into app/data, the old one kept in backups/ (or downloaded);
// says what it did
async function saveDataFile(name, text) {
    if (!dataDir) {
        download(name, text);
        return `${name} (downloaded)`;
    }
    const handle = await dataDir.getFileHandle(name, { create: true });
    const current = await (await handle.getFile()).text();
    const backups = await dataDir.getDirectoryHandle("backups", { create: true });
    const dot = name.lastIndexOf(".");
    const backupName = name.slice(0, dot) + "_" + stamp() + name.slice(dot);
    await writeFile(await backups.getFileHandle(backupName, { create: true }), current);
    await writeFile(handle, text);
    return `${name} (old one kept as backups/${backupName})`;
}

async function saveFits() {
    const done = await saveDataFile("PlanImageFits.json", planFitsText());
    planFitsSaved();
    return done;
}

// Removed NHDOT sheets: their pictures move between NHDOT/{screen,thumbs}
// and NHDOT/removed/{screen,thumbs}, then NHDOTRemoved.json is saved
async function saveRemovals() {
    if (!photosDir) throw new Error("removing sheets moves their pictures, which needs the website's top folder (Change… and choose C:\\HampsteadHistoryWebsite)");
    const nhdot = await (await (await (await photosDir.getDirectoryHandle("assets")).getDirectoryHandle("images")).getDirectoryHandle("plans")).getDirectoryHandle("NHDOT");
    const removedDir = await nhdot.getDirectoryHandle("removed", { create: true });
    // Start from the list in the folder as it is now (it may be newer than the one read)
    let names = new Set(nhdotRemovedSheets());
    try {
        names = new Set(JSON.parse(await (await (await dataDir.getFileHandle("NHDOTRemoved.json")).getFile()).text()).removed || []);
    } catch (err) { /* No list yet */ }
    for (const name of Object.keys(sheetRemovals)) {
        const remove = sheetRemovals[name];
        for (const sub of ["screen", "thumbs"]) {
            const from = remove ? await nhdot.getDirectoryHandle(sub) : await removedDir.getDirectoryHandle(sub, { create: true });
            const to = remove ? await removedDir.getDirectoryHandle(sub, { create: true }) : await nhdot.getDirectoryHandle(sub);
            await moveFile(from, to, name + ".webp");
        }
        if (remove) names.add(name); else names.delete(name);
    }
    const text = "{\n\"note\": \"NHDOT sheet pages not wanted (title sheets, notes, cross sections...), by image name; their images are in assets/images/plans/NHDOT/removed/. Saved by the editor.\",\n\"removed\": [\n" +
        Array.from(names).sort().map(n => JSON.stringify(n)).join(",\n") + "\n]\n}\n";
    const done = await saveDataFile("NHDOTRemoved.json", text);
    const count = Object.keys(sheetRemovals).length;
    setNhdotRemovedSheets(names);
    sheetRemovals = {};
    writeLocal(REMOVE_KEY, null);
    return `${done}; ${count} sheet${count > 1 ? "s'" : "'s"} pictures moved`;
}

// Copy a file to another folder and delete it from the first (skipped if
// it's already moved)
async function moveFile(fromDir, toDir, name) {
    let file;
    try { file = await (await fromDir.getFileHandle(name)).getFile(); } catch (err) { return; }
    const target = await toDir.getFileHandle(name, { create: true });
    const writable = await target.createWritable();
    await writable.write(file);
    await writable.close();
    await fromDir.removeEntry(name);
}

function showProblems() {
    if (!selected) return;
    const cfg = LAYERS[selected.key];
    const f = data[selected.key].byId.get(selected.id);
    const problems = cfg.check(f.properties, f);
    form.querySelectorAll(".edit-field").forEach(function (el) {
        const problem = problems[el.dataset.field] || "";
        el.querySelector(".edit-problem").textContent = problem;
        el.classList.toggle("bad", !!problem);
    });
}

function fieldValue(field, el) {
    if (field.type === "checkbox") return el.checked;
    const text = el.value.trim();
    if (!text) return field.key in LAYERS[selected.key].blank ? LAYERS[selected.key].blank[field.key] : null;
    if (field.type === "number") return isFinite(Number(text)) ? Number(text) : text;   // Not a number: kept, and flagged
    return field.type === "list" ? splitList(text).join(",") : text;
}

// ---------- Photos (a feature's Photos and Photo fields) ----------
// The files in the layer's photo folder (assets/images/<photoFolder>/): from the
// website folder when it's open, or else from the site's photo index. Read
// again whenever you come back to this window (e.g. after adding a photo in
// Explorer), so new files show in "Add a photo…". "…" opens the usual file
// picker in that folder (thumbnails etc.); a photo picked elsewhere is copied
// into the folder.

const photoFiles = {};    // Folder -> file names
const localPhotos = {};   // "folder/file" -> object URL of the file in the website folder

async function photoDir(folder) {
    return (await (await photosDir.getDirectoryHandle("assets")).getDirectoryHandle("images")).getDirectoryHandle(folder);
}

async function loadPhotoFiles() {
    const before = JSON.stringify(photoFiles);
    for (const key of Object.keys(LAYERS)) {
        const folder = LAYERS[key].photoFolder;
        if (!folder) continue;
        let names = null;
        if (photosDir) {
            try {
                const dir = await photoDir(folder);
                names = [];
                for await (const [name, handle] of dir.entries()) {
                    if (handle.kind === "file" && /\.(png|jpe?g|webp|tiff?)$/i.test(name)) names.push(name);
                }
            } catch (err) { names = null; }
        }
        if (!names) {
            try {
                const index = await (await fetch(new URL("../data/Photos.json", import.meta.url), { cache: "no-store" })).json();
                names = Object.keys((index.folders && index.folders[folder]) || {});
            } catch (err) { names = []; }
        }
        photoFiles[folder] = names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    }
    // Redrawn only when the list changed, so a field being typed in keeps its place
    if (JSON.stringify(photoFiles) !== before && selected && LAYERS[selected.key].photoFolder) renderForm();
}

window.addEventListener("focus", function () { loadPhotoFiles(); });

// "…": pick photos in the usual file picker, starting in the photo folder
async function browsePhotos() {
    const folder = LAYERS[selected.key].photoFolder;
    let dir;
    try { dir = await photoDir(folder); } catch (err) { setNote(`Couldn't find the photo folder assets\\images\\${folder} in ${photosDir.name} on your computer.`, true); return; }
    let handles;
    try {
        handles = await window.showOpenFilePicker({
            id: "hampsteadHistoryPhotos",
            startIn: dir,
            multiple: true,
            types: [{ description: "Photos", accept: { "image/*": [".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff"] } }]
        });
    } catch (err) { return; }   // Cancelled
    const picked = [], copied = [], skipped = [];
    for (const handle of handles) {
        const inFolder = await dir.resolve(handle);
        if (inFolder && inFolder.length === 1) { picked.push(handle.name); continue; }
        if (inFolder) { skipped.push(handle.name + " (in a folder inside it)"); continue; }
        // From elsewhere: copied in, unless a different file already has that name
        let existing = null;
        try { existing = await dir.getFileHandle(handle.name); } catch (err) { /* Not there */ }
        if (existing) { skipped.push(handle.name + " (a photo with that name is already in the folder)"); continue; }
        try {
            const out = await (await dir.getFileHandle(handle.name, { create: true })).createWritable();
            await out.write(await handle.getFile());
            await out.close();
            copied.push(handle.name);
            picked.push(handle.name);
        } catch (err) { skipped.push(handle.name + " (couldn't be copied)"); }
    }
    await loadPhotoFiles();
    const p = data[selected.key].byId.get(selected.id).properties;
    const have = photosOf(p);
    const photos = have.concat(picked.filter(f => !have.includes(f)));
    if (photos.length !== have.length) setPhotos(photos, p.Photo || photos[0]);
    const notes = [];
    if (copied.length) notes.push(`Copied into assets/images/${folder}: ${copied.join(", ")}.`);
    if (skipped.length) notes.push(`Not added: ${skipped.join("; ")}.`);
    if (notes.length) setNote(notes.join(" "), skipped.length > 0);
}

// A photo not on the site yet: shown from the website folder instead
async function showLocalPhoto(img) {
    const folder = img.dataset.folder, file = img.dataset.file, key = folder + "/" + file;
    if (!localPhotos[key] && photosDir) {
        try {
            const dir = await photoDir(folder);
            localPhotos[key] = URL.createObjectURL(await (await dir.getFileHandle(file)).getFile());
        } catch (err) { return; }
    }
    if (localPhotos[key]) img.src = localPhotos[key];
}

function photosHtml(p) {
    const folder = LAYERS[selected.key].photoFolder;
    const photos = photosOf(p);
    const star = p.Photo && photos.includes(p.Photo) ? p.Photo : photos[0];
    const others = (photoFiles[folder] || []).filter(f => !photos.includes(f));
    const id = String(p.ID || "");
    // Likely ones first: names starting with the ID
    others.sort((a, b) => (b.startsWith(id) - a.startsWith(id)) || a.localeCompare(b, undefined, { numeric: true }));
    return `<div class="edit-photos">
        ${photos.map((file, i) => `
            <div class="edit-photo">
                <img src="${esc(photoUrls(file).thumb)}" data-folder="${esc(folder)}" data-file="${esc(file)}" alt="" loading="lazy">
                <span class="edit-photo-name" title="${esc(file)}">${esc(file)}</span>
                <button type="button" class="edit-icon${file === star ? " on" : ""}" data-photo="star" data-i="${i}" title="${file === star ? "Shown in the tooltip" : "Show this one in the tooltip"}">${file === star ? "★" : "☆"}</button>
                <button type="button" class="edit-icon" data-photo="up" data-i="${i}" title="Earlier in the gallery"${i ? "" : " disabled"}>↑</button>
                <button type="button" class="edit-icon" data-photo="down" data-i="${i}" title="Later in the gallery"${i < photos.length - 1 ? "" : " disabled"}>↓</button>
                <button type="button" class="edit-icon" data-photo="remove" data-i="${i}" title="Remove from this ${LAYERS[selected.key].one} (the file stays)">✕</button>
            </div>`).join("")}
        <div class="edit-photo-add">
            <select data-photo="add">
                <option value="">${others.length ? "Add a photo…" : "No other photos in the folder"}</option>
                ${others.map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join("")}
            </select>
            ${"showOpenFilePicker" in window ? `<button type="button" class="edit-icon" data-photo="browse" title="${photosDir ? `Browse for photos (opens in assets\\images\\${esc(folder)} in your website folder; photos from elsewhere are copied there)` : "Choose the website's top folder (e.g. C:\\HampsteadHistoryWebsite) to browse for photos"}"${photosDir ? "" : " disabled"}>…</button>` : ""}
        </div>
    </div>`;
}

function setPhotos(photos, star) {
    const p = data[selected.key].byId.get(selected.id).properties;
    p.Photos = photos.length ? photos.join(",") : null;
    p.Photo = star && photos.includes(star) ? star : (photos[0] || null);
    changed(selected.key);
    record(true);
    renderForm();
    refreshPanel();
}

form.addEventListener("click", function (e) {
    const btn = e.target.closest("button[data-photo]");
    if (!btn || !selected) return;
    if (btn.dataset.photo === "browse") { browsePhotos(); return; }
    const p = data[selected.key].byId.get(selected.id).properties;
    const photos = photosOf(p);
    const i = Number(btn.dataset.i);
    let star = p.Photo && photos.includes(p.Photo) ? p.Photo : photos[0];
    if (btn.dataset.photo === "star") star = photos[i];
    if (btn.dataset.photo === "up" && i > 0) [photos[i - 1], photos[i]] = [photos[i], photos[i - 1]];
    if (btn.dataset.photo === "down" && i < photos.length - 1) [photos[i + 1], photos[i]] = [photos[i], photos[i + 1]];
    if (btn.dataset.photo === "remove") photos.splice(i, 1);
    setPhotos(photos, star);
});

form.addEventListener("change", function (e) {
    if (!selected || e.target.dataset.photo !== "add" || !e.target.value) return;
    const p = data[selected.key].byId.get(selected.id).properties;
    const photos = photosOf(p).concat(e.target.value);
    setPhotos(photos, p.Photo || photos[0]);
});

// A photo whose website copy isn't there: try the file in the website folder
form.addEventListener("error", function (e) {
    if (e.target.tagName === "IMG" && e.target.dataset.file && !e.target.dataset.tried) {
        e.target.dataset.tried = "1";
        showLocalPhoto(e.target);
    }
}, true);

form.addEventListener("input", function (e) {
    if (!selected) return;
    const field = LAYERS[selected.key].fields.find(f => f.key === e.target.name);
    if (!field) return;
    data[selected.key].byId.get(selected.id).properties[field.key] = fieldValue(field, e.target);
    showProblems();
    changed(selected.key);

});
form.addEventListener("change", function (e) {
    // Both GPS fields filled in: the marker moves there
    if (selected && (e.target.name === "Longitude" || e.target.name === "Latitude")) {
        const f = data[selected.key].byId.get(selected.id);
        const lng = f.properties.Longitude, lat = f.properties.Latitude;
        if (typeof lng === "number" && typeof lat === "number" && !LAYERS[selected.key].check(f.properties).Latitude &&
            lng > -72 && lng < -70 && lat > 42 && lat < 43.5) {
            f.geometry = { type: "MultiPoint", coordinates: [[lng, lat]] };
            selected.layer.setLatLng([lat, lng]);
            changed(selected.key);
            redraw(selected.key);
            showProblems();
        }
    }
    record(true);
    refreshPanel();
});   // An Undo step per field change
form.addEventListener("submit", function (e) { e.preventDefault(); });

function isNew(key, id) {
    return !data[key].original.has(id);
}

// ---------- New features and parts ----------

let pinTooltips = false;   // Geoman's tooltips are set for drawing a pin

function startDrawing(mode) {
    if (pinsLocked()) return;
    const cfg = LAYERS[active];
    if (mode === "new") pendingNew = {};
    if (mode === "new") finish();
    // Its points would catch the clicks meant for the new line; it can still be snapped to
    if (mode !== "new" && selected) { pickVertex(null); selected.layer.pm.disable(); }
    drawing = mode;
    clearHover();
    endHandles.clearLayers();
    if (cfg.twoPoints && mode === "new") {
        // Geoman's tooltips by the pointer, for pins (back to its own in stopDrawing)
        pinTooltips = true;
        map.pm.setLang("pins", { tooltips: {
            firstVertex: "Click the spot on the old map",
            continueLine: "Now click the same spot on today's map",
            finishLine: "Now click the same spot on today's map"
        } }, "en");
        // Done at the second point
        map.once("pm:drawstart", function (e) {
            e.workingLayer.on("pm:vertexadded", function () {
                if (e.workingLayer.getLatLngs().length >= 2) setTimeout(() => map.pm.Draw.Line._finishShape(), 0);
            });
        });
    }
    map.doubleClickZoom.disable();
    if (cfg.shape === "Point") {
        map.pm.enableDraw("Marker", { snappable: true, snapDistance: 15, continueDrawing: false,
            markerStyle: { icon: L.divIcon({ className: "edit-point", iconSize: [20, 20] }) } });
    } else {
        map.pm.enableDraw(cfg.shape, { snappable: true, snapDistance: 15, finishOn: "dblclick", allowSelfIntersection: true });
    }
    setHint(cfg.twoPoints ? "Click the spot on the old map, then the same spot today; Esc cancels."
        : cfg.shape === "Point" ? "Click where the new marker goes; Esc cancels."
        : mode === "extend"
        ? "Click to add points to this end, double-click the last one to finish; Esc cancels."
        : "Click to add points, double-click to finish; Esc cancels.");
    refreshPanel();
}

// Add points to one end of a wall: drawing starts from that end
function startExtend(part, atStart, latlng) {
    extendTarget = { part: part, atStart: atStart };
    startDrawing("extend");
    map.pm.Draw.Line._createVertex({ latlng: L.latLng(latlng) });   // The first point: the end itself
}

function stopDrawing() {
    if (!drawing) return;
    drawing = null;
    map.pm.disableDraw();
    if (pinTooltips) { pinTooltips = false; map.pm.setLang("en"); }
    clearGhosts();
    if (selected && !selected.layer.pm.enabled()) {
        selected.layer.pm.enable(editOptions(selected.key));
        afterLayout();
    }
    setTimeout(function () { map.doubleClickZoom.enable(); }, 300);   // After the finishing double-click
    refreshPanel();
}

map.on("pm:create", function (e) {
    const mode = drawing;
    const geometry = e.layer.toGeoJSON(false).geometry;
    map.removeLayer(e.layer);
    stopDrawing();
    if (mode === "new") {
        const id = nextId(active);
        const f = {
            type: "Feature",
            properties: Object.assign({ id: id }, LAYERS[active].blank, active === "pins" ? { Map: pinMap } : null, pendingNew),
            geometry: toMulti(geometry)
        };
        pendingNew = {};
        data[active].features.push(f);
        data[active].byId.set(id, f);
        if (placing) {
            placing = null;
            // The image on the map now goes with its outline
            if (planOnMapKey() === "NHDOT/" + nhdotSheetName(f.properties.File, f.properties.Page)) {
                const items = planImagesForMap(f.properties, f.geometry);
                if (items[0]) showPlanOnMap(items[0]);
            }
        }
        changed(active);
        select(active, id);
        setNote(`New ${LAYERS[active].one} ${id}: fill in its details below.`);
    } else if (mode === "extend" && selected && extendTarget) {
        const { key, id } = selected;
        const f = data[key].byId.get(id);
        const line = f.geometry.coordinates[extendTarget.part];
        const added = geometry.coordinates.slice(1);   // After the end it started from
        if (extendTarget.atStart) line.unshift(...added.reverse());
        else line.push(...added);
        const how = `Added ${added.length} point${added.length > 1 ? "s" : ""}.`;
        extendTarget = null;
        select(key, id, false, true);
        record(true);
        changed(key);
        setNote(how);
    }
});

map.on("pm:drawend", function () { if (drawing) stopDrawing(); });

// ---------- Delete, revert, discard ----------

function deleteSelected() {
    const { key, id } = selected;
    const cfg = LAYERS[key];
    if (!confirm(`Delete ${cfg.name(data[key].byId.get(id).properties)}? (It isn't gone from the file until you save; Discard all brings it back.)`)) return;
    finish();
    if (isNew(key, id)) {
        const f = data[key].byId.get(id);
        data[key].features.splice(data[key].features.indexOf(f), 1);
        data[key].byId.delete(id);
    } else {
        data[key].removed.add(id);
    }
    redraw(key);
    changed(key);
}

function revertOne(key, id) {
    const layer = data[key];
    layer.removed.delete(id);
    const f = layer.byId.get(id);
    const index = layer.features.indexOf(f);
    if (!layer.original.has(id)) {
        if (index >= 0) layer.features.splice(index, 1);
        layer.byId.delete(id);
    } else {
        const original = JSON.parse(layer.original.get(id));
        layer.features[index] = original;
        layer.byId.set(id, original);
    }
}

function revertSelected() {
    const { key, id } = selected;
    finish();
    revertOne(key, id);
    changed(key);
    redraw(key);
    if (data[key].byId.has(id)) select(key, id);   // Starts a fresh Undo list
}

function discardAll() {
    const n = Object.keys(LAYERS).reduce((sum, k) => sum + changedIds(k).length, 0) + unsavedExtras();
    if (!confirm(`Undo all ${n} unsaved change${n > 1 ? "s" : ""}? This can't be undone.`)) return;
    stopPlacing();
    finish();
    sheetRemovals = {};
    writeLocal(REMOVE_KEY, null);
    discardPlanFits();
    Object.keys(LAYERS).forEach(function (key) {
        changedIds(key).forEach(id => revertOne(key, id));
        changed(key);
        redraw(key);
    });
    setNote("All unsaved changes undone.");
}

// ---------- Check all ----------

function problemsOf(key, f) {
    const problems = Object.values(LAYERS[key].check(f.properties, f));
    const min = LAYERS[key].shape === "Line" ? 2 : 4;
    if (LAYERS[key].shape !== "Point" && rings(f.geometry).some(r => r.length < min)) problems.push("A part has too few points");
    return problems;
}

function refreshCheckList() {
    const key = active;
    const details = $(".edit-check");
    if (!data[key]) { details.hidden = true; return; }
    details.hidden = false;
    const rows = [];
    data[key].features.forEach(function (f) {
        if (data[key].removed.has(f.properties.id)) return;
        const problems = problemsOf(key, f);
        if (problems.length) rows.push({ id: f.properties.id, name: LAYERS[key].name(f.properties), problems: problems });
    });
    if (key === "markers") {
        townLine(data[key].features.filter(f => !data[key].removed.has(f.properties.id))).problems.forEach(function (text) {
            rows.push({ id: null, name: "Town line", problems: [text] });
        });
    }
    details.querySelector("summary").textContent = rows.length
        ? `Check all: ${rows.length} ${LAYERS[key].label.toLowerCase()} with problems`
        : `Check all: no problems in the ${LAYERS[key].label.toLowerCase()}`;
    if (!details.open) return;   // Listed when opened
    details.querySelector("ol").innerHTML = rows.map(r =>
        `<li>${r.id === null ? esc(r.name) : `<a href="#" data-id="${r.id}">${esc(r.name)}</a>`}<div>${r.problems.map(esc).join("<br>")}</div></li>`).join("");
}

$(".edit-check").addEventListener("toggle", refreshCheckList);
$(".edit-check ol").addEventListener("click", function (e) {
    const link = e.target.closest("[data-id]");
    if (!link) return;
    e.preventDefault();
    select(active, Number(link.dataset.id), true);
});

// ---------- Problems in red ----------
// Everything on show that fails its checks gets a red outline, so it's easy to
// find (the one being edited shows its problems in the form instead)

map.createPane("problems").style.zIndex = 460;   // Moved just above the layer being edited (drawProblems)
map.getPane("problems").style.pointerEvents = "none";
const problemsLayer = L.layerGroup().addTo(map);
const problemsRenderer = L.canvas({ pane: "problems", padding: 0.3 });
let problemsFrame = null;

function scheduleProblems() {
    if (problemsFrame) return;
    problemsFrame = requestAnimationFrame(function () { problemsFrame = null; drawProblems(); });
}

function drawProblems() {
    problemsLayer.clearLayers();
    const look = { renderer: problemsRenderer, pane: "problems", interactive: false, pmIgnore: true, snapIgnore: true, color: "#E53935" };
    // Just above the layer being edited, so other layers stay on top
    map.getPane("problems").style.zIndex = { plans: 436, walls: 452, markers: 461, pins: 581 }[active] || 460;
    [active].forEach(function (key) {   // Just the layer being edited
        const layer = data[key];
        if (!layer || !isLayerShown(key)) return;
        const shown = shownIds(key);
        layer.features.forEach(function (f) {
            const id = f.properties.id;
            if (layer.removed.has(id) || (shown && !shown.has(id)) || (selected && selected.key === key && selected.id === id)) return;
            if (!problemsOf(key, f).length) return;
            const shape = LAYERS[key].shape;
            if (shape === "Point") {
                eachPoint(f.geometry, c => L.circleMarker([c[1], c[0]], Object.assign({ radius: 9, weight: 2.5, fill: true, fillColor: "#FF8A80", fillOpacity: 0.85 }, look)).addTo(problemsLayer));
            } else if (shape === "Polygon") {
                // Shaded see-through red inside, red edge
                const polys = f.geometry.coordinates.map(poly => poly.map(r => r.map(c => [c[1], c[0]])));
                L.polygon(polys, Object.assign({ weight: 2.5, opacity: 1, fill: true, fillColor: "#E53935", fillOpacity: 0.3 }, look)).addTo(problemsLayer);
            } else {
                // Its stones (as walls.js draws them) in light red with red edges
                const d = getStoneDiameter();
                const dots = { dashArray: `0, ${f.properties.Sparse === true ? d * 1.5 : d}`, lineCap: "round", opacity: 1 };
                rings(f.geometry).forEach(function (r) {
                    const ll = r.map(c => [c[1], c[0]]);
                    L.polyline(ll, Object.assign({ weight: d + Math.max(2, d * 0.35) }, look, dots)).addTo(problemsLayer);
                    L.polyline(ll, Object.assign({ weight: Math.max(1, d - Math.max(1, d * 0.2)) }, look, dots, { color: "#FF9E99" })).addTo(problemsLayer);
                });
            }
        });
    });
}
map.on("wallschange planschange markerschange zoomend", scheduleProblems);   // Stones change size with the zoom

// ---------- Right-click menu (walls) ----------
// On the wall being edited: Delete point (on a point), Split here. On any wall,
// or anywhere for the wall being edited or drawn: its Status and Sparse.

const menu = document.createElement("div");
menu.className = "edit-menu";
menu.hidden = true;
menu.setAttribute("role", "menu");
document.body.appendChild(menu);
let menuActions = [];

function closeMenu() { menu.hidden = true; menuActions = []; }

function openMenu(x, y, items) {
    menuActions = [];
    menu.innerHTML = items.map(function (item) {
        if (item === "-") return `<div class="edit-menu-line"></div>`;
        if (item.heading) return `<div class="edit-menu-heading">${esc(item.heading)}</div>`;
        menuActions.push(item.run);
        return `<button type="button" role="menuitem" data-i="${menuActions.length - 1}"${item.disabled ? " disabled" : ""}>` +
            `<span class="edit-menu-check">${item.checked ? "✓" : ""}</span>${esc(item.label)}</button>`;
    }).join("");
    menu.hidden = false;
    // On the screen, next to the mouse
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.min(x, window.innerWidth - w - 4) + "px";
    menu.style.top = Math.min(y, window.innerHeight - h - 4) + "px";
}

menu.addEventListener("click", function (e) {
    const btn = e.target.closest("button[data-i]");
    if (!btn) return;
    const run = menuActions[Number(btn.dataset.i)];
    closeMenu();
    if (run) run();
});
document.addEventListener("pointerdown", function (e) { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
map.on("movestart zoomstart", closeMenu);

// The point of the wall being edited that was right-clicked, if any
function vertexAt(target) {
    const icon = target && target.closest && target.closest(".marker-icon:not(.marker-icon-middle)");
    if (!icon || !selected || !selected.layer.pm._markers) return null;
    return selected.layer.pm._markers.flat(Infinity).find(m => m && m._icon === icon) || null;
}

// Set a wall's Status or Sparse (the one being edited, another, or the one being drawn)
function setWallDetail(id, field, value) {
    if (id === "new") { pendingNew[field] = value; setNote(`The new wall will be ${field === "Sparse" ? (value ? "sparse" : "not sparse") : value}.`); return; }
    const f = data.walls.byId.get(id);
    if (!f) return;
    f.properties[field] = value;
    changed("walls");
    if (selected && selected.key === "walls" && selected.id === id) renderForm();
    else redraw("walls");
    setNote(`Wall ${id}: ${field === "Sparse" ? (value ? "sparse" : "not sparse") : value}.`);
}

// Split the wall being edited at a point: two walls with the same details
function splitWall(latlng, atVertex) {
    if (!selected || selected.key !== "walls") return;
    const key = "walls", id = selected.id;
    const f = data[key].byId.get(id);
    const parts = f.geometry.coordinates;
    const p = map.latLngToContainerPoint(latlng);
    // The nearest point (atVertex) or side, over all parts
    let best = null;
    parts.forEach(function (line, pi) {
        const pts = line.map(c => map.latLngToContainerPoint([c[1], c[0]]));
        if (atVertex) {
            pts.forEach(function (q, vi) {
                const d = q.distanceTo(p);
                if (!best || d < best.d) best = { d: d, part: pi, at: vi };
            });
        } else {
            for (let i = 0; i < pts.length - 1; i++) {
                const d = segmentDistance(p, pts[i], pts[i + 1]);
                if (!best || d < best.d) best = { d: d, part: pi, seg: i };
            }
        }
    });
    if (!best) return;
    const line = parts[best.part];
    let first, second;
    if (atVertex) {
        if (best.at === 0 || best.at === line.length - 1) { setNote("That's an end: split at a point between the ends."); return; }
        first = line.slice(0, best.at + 1);
        second = line.slice(best.at);
    } else {
        // The spot on the side nearest the click
        const a = line[best.seg], b = line[best.seg + 1];
        const pa = map.latLngToContainerPoint([a[1], a[0]]), pb = map.latLngToContainerPoint([b[1], b[0]]);
        const dx = pb.x - pa.x, dy = pb.y - pa.y, len2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((p.x - pa.x) * dx + (p.y - pa.y) * dy) / len2));
        const c = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        first = line.slice(0, best.seg + 1).concat([c]);
        second = [c].concat(line.slice(best.seg + 1));
    }
    finish();
    f.geometry = { type: "MultiLineString", coordinates: parts.slice(0, best.part).concat([first]) };
    const newId = nextId(key);
    const g = {
        type: "Feature",
        properties: Object.assign(JSON.parse(JSON.stringify(f.properties)), { id: newId }),
        geometry: { type: "MultiLineString", coordinates: [second].concat(parts.slice(best.part + 1)) }
    };
    data[key].features.push(g);
    data[key].byId.set(newId, g);
    changed(key);
    select(key, id);
    setNote(`Split wall ${id}: the other part is wall ${newId}, with the same details.`);
}

map.getContainer().addEventListener("contextmenu", function (e) {
    if (active !== "walls" || !data.walls) return;
    e.preventDefault();
    e.stopPropagation();   // Not Geoman's (or the map's) own right-click
    const latlng = map.mouseEventToLatLng(e);
    const items = [];
    const editingWall = selected && selected.key === "walls" && !drawing;
    const vertex = editingWall ? vertexAt(e.target) : null;
    const under = isLayerShown("walls") || editingWall ? featureAt("walls", latlng) : null;
    if (vertex) {
        items.push({ label: "Delete point", run: function () { selected.layer.pm._removeMarker({ target: vertex }); } });
        items.push({ label: "Split", run: function () { splitWall(vertex.getLatLng(), true); } });
    } else if (editingWall && under === selected.id) {
        items.push({ label: "Delete point", disabled: true });
        items.push({ label: "Split", run: function () { splitWall(latlng, false); } });
    }
    // Whose Status and Sparse: the wall under the mouse, else the one being edited or drawn
    let id = under;
    if (id === null && selected && selected.key === "walls") id = selected.id;
    if (id === null && drawing === "new") id = "new";
    if (id !== null) {
        const p = id === "new" ? Object.assign({}, LAYERS.walls.blank, pendingNew) : data.walls.byId.get(id).properties;
        if (items.length) items.push("-");
        items.push({ heading: id === "new" ? "New wall" : `Wall ${id}` + (selected && selected.key === "walls" && selected.id === id ? " (editing)" : "") });
        WALL_STATUSES.forEach(function (status) {
            items.push({ label: status, checked: p.STATUS === status, run: function () { setWallDetail(id, "STATUS", status); } });
        });
        items.push("-");
        items.push({ label: "Sparse", checked: p.Sparse === true, run: function () { setWallDetail(id, "Sparse", !(p.Sparse === true)); } });
    }
    if (items.length) openMenu(e.clientX, e.clientY, items);
    else closeMenu();
}, true);

// ---------- Snapping ----------
// Geoman snaps to every layer on the map unless told not to, which is slow
// with thousands of walls and plans. So the map's own walls and plans are
// marked snapIgnore, and copies of just those near the view (on show, and not
// the one being edited) go in a hidden layer that Geoman does snap to.

const snapTargets = L.layerGroup().addTo(map);
let snapTimer = null;

function scheduleSnapTargets() {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(updateSnapTargets, 150);
}

function updateSnapTargets() {
    snapTargets.clearLayers();
    if (map.getZoom() < 15) return;   // Too many to snap to when zoomed out
    const view = map.getBounds().pad(0.3);
    const w = view.getWest(), s = view.getSouth(), e = view.getEast(), n = view.getNorth();
    const options = { pane: "snapping", interactive: false, pmIgnore: true, snapIgnore: false };
    Object.keys(LAYERS).forEach(function (key) {
        if (!data[key]) return;
        const shown = shownIds(key);
        bboxes(key).forEach(function (box, id) {
            if (data[key].removed.has(id) || (shown && !shown.has(id))) return;
            if (selected && selected.key === key && selected.id === id) return;
            if (box[2] < w || box[0] > e || box[3] < s || box[1] > n) return;
            const f = data[key].byId.get(id);
            if (f.geometry.type === "MultiPoint") {
                f.geometry.coordinates.forEach(c => snapTargets.addLayer(L.circleMarker([c[1], c[0]], options)));
            }
            rings(f.geometry).forEach(function (line) {
                const latlngs = line.map(c => [c[1], c[0]]);
                snapTargets.addLayer(LAYERS[key].shape === "Line" ? L.polyline(latlngs, options) : L.polygon(latlngs, options));
            });
        });
    });
    // Today's tax parcels, if on (parcels.js): their corners only, not their edges
    parcelCornersIn(view, 8000).forEach(c => snapTargets.addLayer(L.circleMarker(c, options)));
}

map.on("moveend", scheduleSnapTargets);
map.on("wallschange planschange markerschange", function () { scheduleSnapTargets(); if (!drawing) setHint(defaultHint()); });
map.on("parcelschange", scheduleSnapTargets);

// ---------- Saving ----------

// Saved file: the usual layout (one feature per line), properties in the
// layer's order
function fileText(key) {
    const layer = data[key];
    const order = LAYERS[key].order;
    const head = Object.assign({}, layer.fc);
    delete head.type;
    const features = layer.features.filter(f => !layer.removed.has(f.properties.id)).map(function (f) {
        const props = {};
        order.forEach(k => { props[k] = k in f.properties ? f.properties[k] : null; });
        Object.keys(f.properties).forEach(k => { if (!(k in props)) props[k] = f.properties[k]; });
        return JSON.stringify({ type: "Feature", properties: props, geometry: f.geometry });
    });
    return "{\n\"type\": \"FeatureCollection\",\n" +
        Object.keys(head).map(k => `${JSON.stringify(k)}: ${JSON.stringify(head[k])},\n`).join("") +
        "\"features\": [\n" + features.join(",\n") + "\n]\n}\n";
}

// Wall length in miles, along the ground
function miles(geometry) {
    let metres = 0;
    geometry.coordinates.forEach(function (line) {
        for (let i = 1; i < line.length; i++) {
            metres += L.latLng(line[i - 1][1], line[i - 1][0]).distanceTo(L.latLng(line[i][1], line[i][0]));
        }
    });
    return Math.round(metres / 1609.344 * 1e11) / 1e11;
}

function stamp() {
    const d = new Date(), two = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
}

// While saving, Save and Discard all are off (a second Save would trip over
// the first's files): see saving, at the top
async function save() {
    if (saving) return;
    saving = true;
    const btn = $('[data-act="save"]');
    btn.textContent = "Saving…";
    refreshPanel();
    try {
        await saveAll();
    } finally {
        saving = false;
        btn.textContent = "Save";
        refreshPanel();
    }
}

async function saveAll() {
    const keys = Object.keys(LAYERS).filter(k => changedIds(k).length);
    if (!keys.length && !unsavedExtras()) return;
    setNote("Saving…");

    // Changed ones must pass their rules
    for (const key of keys) {
        const bad = changedIds(key).filter(id => !data[key].removed.has(id) && problemsOf(key, data[key].byId.get(id)).length);
        if (bad.length) {
            if (active !== key) setActive(key);
            select(key, bad[0], true);
            setNote(`Not saved: ${bad.length} changed ${LAYERS[key].one}${bad.length > 1 ? "s" : ""} still ${bad.length > 1 ? "have" : "has"} problems (see the form; "Check all" lists them).`, true);
            return;
        }
    }

    if (drawing === "new" && placing) { setNote("Finish (or cancel) the sheet's outline first.", true); return; }
    stopPlacing();
    finish();
    if (!dataDir && "showDirectoryPicker" in window) {
        setNote("Choose your website folder to save into.");
        if (!await chooseFolder()) return;
    }

    // Miles for changed walls, and for any that have none yet
    if (keys.includes("walls")) {
        data.walls.features.forEach(function (f) {
            if (isChanged("walls", f.properties.id) || f.properties.MILES == null) f.properties.MILES = miles(f.geometry);
        });
    }

    const saved = [];
    for (const key of keys) {
        const cfg = LAYERS[key];
        const text = fileText(key);
        try {
            if (dataDir) {
                const handle = await dataDir.getFileHandle(cfg.file, { create: true });
                const current = await handle.getFile();
                if (data[key].source === "folder" && current.lastModified !== data[key].lastModified &&
                    !confirm(`${cfg.file} in your folder has changed since the editor opened it (maybe edited elsewhere). Save over it anyway?`)) {
                    continue;
                }
                const backups = await dataDir.getDirectoryHandle("backups", { create: true });
                const backupName = cfg.file.replace(/\.geojson$/, "") + "_" + stamp() + ".geojson";
                await writeFile(await backups.getFileHandle(backupName, { create: true }), await current.text());
                await writeFile(handle, text);
                data[key].lastModified = (await handle.getFile()).lastModified;
                data[key].source = "folder";
                saved.push(`${cfg.file} (old one kept as backups/${backupName})`);
            } else {
                download(cfg.file, text);
                saved.push(`${cfg.file} (downloaded)`);
            }
        } catch (err) {
            console.error(err);
            setNote(`Couldn't save ${cfg.file}: ${err.message}`, true);
            return;
        }
        // What's saved is now the starting point
        const layer = data[key];
        layer.features = layer.features.filter(f => !layer.removed.has(f.properties.id));
        layer.removed.forEach(id => layer.byId.delete(id));   // Else they'd count as unsaved new ones
        layer.removed.clear();
        layer.original.clear();
        layer.features.forEach(f => layer.original.set(f.properties.id, JSON.stringify(f)));
        changed(key);
        redraw(key);
    }
    try {
        if (unsavedPlanFits()) saved.push(await saveFits());
    } catch (err) {
        console.error(err);
        setNote(`Couldn't save PlanImageFits.json: ${err.message}`, true);
        return;
    }
    if (Object.keys(sheetRemovals).length) {
        try {
            saved.push(await saveRemovals());
            await loadFolderExtras();   // The moved pictures, from the folder
        } catch (err) {
            console.error(err);
            setNote((saved.length ? "Saved " + saved.join("; ") + ", but " : "") + `couldn't save the removed sheets: ${err.message}`, true);
            refreshPanel();
            return;
        }
    }
    refreshPanel();
    if (saved.length) setNote("Saved " + saved.join("; ") + ". Publish them the usual way when ready.");
}

async function writeFile(handle, text) {
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
}

function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/geo+json" }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ---------- The website folder ----------
// The chosen folder is remembered (in IndexedDB); the browser asks again for
// permission on a later visit.

let savedHandle = null;

function idb(mode, fn) {
    return new Promise(function (resolve, reject) {
        const open = indexedDB.open("hampsteadHistoryEditor", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("handles");
        open.onerror = () => reject(open.error);
        open.onsuccess = function () {
            const tx = open.result.transaction("handles", mode);
            const req = fn(tx.objectStore("handles"));
            tx.oncomplete = () => resolve(req && req.result);
            tx.onerror = () => reject(tx.error);
        };
    });
}

// The folder's app/data (or the folder itself, if that's what was chosen)
// The website folder's app/data, from the folder chosen: the website's top
// folder, or (still works for the data) its app or app/data folder
async function findDataDir(root) {
    try {
        return await (await root.getDirectoryHandle("app")).getDirectoryHandle("data");
    } catch (err) {
        try { await root.getFileHandle(LAYERS.walls.file); return root; } catch (err2) { /* Not app/data */ }
        try {
            const data = await root.getDirectoryHandle("data");
            await data.getFileHandle(LAYERS.walls.file);
            return data;
        } catch (err3) { return null; }
    }
}

// How far below the top website folder the chosen folder is: [] (the top),
// ["app"] or ["app", "data"]
function belowTop(root, dir) {
    if (dir === root) return ["app", "data"];
    return dir.name === "data" && root.name === "app" ? ["app"] : [];
}

async function useFolder(root) {
    const dir = await findDataDir(root);
    if (!dir) {
        setNote(`"${root.name}" doesn't look like the website folder (no app/data/${LAYERS.walls.file} in it). Choose C:\\HampsteadHistoryWebsite.`, true);
        return false;
    }
    rootDir = root;
    dataDir = dir;
    const below = belowTop(root, dir);
    photosDir = below.length ? null : root;   // A folder inside the website: no way up to assets/images
    savedHandle = root;
    try { await idb("readwrite", store => store.put(root, "folder")); } catch (err) { /* Remembered for this visit only */ }
    await reload();
    loadPhotoFiles();
    if (photosDir) setNote(`Using ${root.name}: the files are read from there and saved back there.`);
    else offerTopFolder(root, below);
    return true;
}

// Chose app or app\data: offer to switch to the top folder. The browser can't
// step up from a folder by itself, so Yes opens the folder window in the one
// chosen, to go up from there; the pick is checked to hold that folder.
function offerTopFolder(root, below) {
    const note = $(".edit-note");
    note.classList.remove("warn");
    note.innerHTML = `You chose the <b>${esc(root.name)}</b> folder inside the website. The data works from there, but photos need the
        website's top folder (e.g. C:\\HampsteadHistoryWebsite). Use the top folder instead?
        <div class="edit-note-buttons">
            <button type="button" data-top="yes">Yes, choose it…</button>
            <button type="button" data-top="no">No</button>
        </div>`;
    note.onclick = async function (e) {
        const btn = e.target.closest("[data-top]");
        if (!btn) return;
        note.onclick = null;
        if (btn.dataset.top === "no") return noTopFolder(root);
        const up = below.length === 2 ? "two levels" : "one level";
        setNote(`In the folder window, go up ${up} (to the folder holding app and assets) and choose it.`);
        let top;
        try {
            top = await window.showDirectoryPicker({ id: "hampsteadHistory", mode: "readwrite", startIn: root });
        } catch (err) {
            if (err.name !== "AbortError") setNote("Couldn't use that folder: " + err.message, true);
            else noTopFolder(root);
            return;
        }
        const path = await top.resolve(root).catch(() => null);
        if (path && path.join("/") !== below.join("/")) {
            setNote(`That folder isn't the top of this website folder. Still using ${root.name}.`, true);
            return;
        }
        await useFolder(top);
    };
}

function noTopFolder(root) {
    setNote(`Using the ${root.name} folder: the data files are read and saved there, but photos can't be reached from it. ` +
        `For photos too, click Change… and choose the website's top folder (C:\\HampsteadHistoryWebsite).`, true);
}

async function chooseFolder() {
    try {
        const root = await window.showDirectoryPicker({ id: "hampsteadHistory", mode: "readwrite" });
        return await useFolder(root);
    } catch (err) {
        if (err.name !== "AbortError") setNote("Couldn't use that folder: " + err.message, true);
        return false;
    }
}

async function reconnect() {
    try {
        if (await savedHandle.requestPermission({ mode: "readwrite" }) === "granted") return await useFolder(savedHandle);
    } catch (err) { /* Fall through */ }
    return chooseFolder();
}

// Read both layers again (from the folder now), keeping unsaved changes
async function reload() {
    const key = selected && selected.key, id = selected && selected.id;
    finish();
    for (const k of Object.keys(LAYERS)) {
        storeEdits(k);
        await loadLayer(k);
        bboxCache.delete(k);
        redraw(k);
    }
    if (key && data[key].byId.has(id)) select(key, id);
    await loadFolderExtras();
    refreshPanel();
}

// From the website folder, not the site (which has them only once published):
// the removed NHDOT sheets (and their moved pictures) and the plan image fits
let localImageUrls = [];
async function loadFolderExtras() {
    if (!dataDir) return;
    const readJSON = async function (name) {
        try { return JSON.parse(await (await (await dataDir.getFileHandle(name)).getFile()).text()); } catch (err) { return null; }
    };
    const removed = await readJSON("NHDOTRemoved.json");
    if (removed) setNhdotRemovedSheets(removed.removed || []);
    // Unsaved removals that the folder already has (or put-backs it doesn't
    // need) aren't changes
    const saved = nhdotRemovedSheets();
    Object.keys(sheetRemovals).forEach(function (name) {
        if (sheetRemovals[name] === saved.has(name)) delete sheetRemovals[name];
    });
    writeLocal(REMOVE_KEY, Object.keys(sheetRemovals).length ? sheetRemovals : null);
    const fits = await readJSON("PlanImageFits.json");
    if (fits) setSavedPlanFits(fits.fits || {});
    if (photosDir) {
        localImageUrls.forEach(u => URL.revokeObjectURL(u));
        localImageUrls = [];
        const urls = new Map();
        try {
            const nhdot = await (await (await (await photosDir.getDirectoryHandle("assets")).getDirectoryHandle("images")).getDirectoryHandle("plans")).getDirectoryHandle("NHDOT");
            const removedDir = await nhdot.getDirectoryHandle("removed");
            for (const sub of ["screen", "thumbs"]) {
                const dir = await removedDir.getDirectoryHandle(sub).catch(() => null);
                if (!dir) continue;
                for await (const [name, handle] of dir.entries()) {
                    if (handle.kind !== "file") continue;
                    const url = URL.createObjectURL(await handle.getFile());
                    localImageUrls.push(url);
                    urls.set(`removed/${sub}/${name}`, url);
                }
            }
        } catch (err) { /* No removed pictures yet */ }
        setNhdotLocalImages(urls);
    }
}

// ---------- Buttons and keys ----------

function setActive(key) {
    if (drawing) stopDrawing();
    finish();
    setNote("");
    active = key;
    layerSelect.value = key;
    document.body.classList.toggle("editing-walls", key === "walls");
    showPins(key === "pins");
    writeLocal(LAYER_KEY, key);
    scheduleProblems();
    refreshPanel();
}

layerSelect.addEventListener("change", function () { setActive(layerSelect.value); });

// Old map pins: shown while they're being edited, with the old maps unfitted
// (so a click on one is its spot as its file places it) unless "Show fitted"
function showPins(on) {
    showOldMapPins(on);
    setOldMapFitted(!on || $(".edit-fitted-box").checked);
    if (data.pins) redraw("pins");
}
// Show fitted: the pins are only for looking at (their old-map ends are drawn
// where the unfitted map puts them, so edits would go to the wrong spots)
function pinsLocked() {
    return active === "pins" && $(".edit-fitted-box").checked;
}
$(".edit-fitted-box").addEventListener("change", function () {
    if (pinsLocked()) {
        if (drawing) stopDrawing();
        if (selected && selected.key === "pins") finish();
        clearHover();
    }
    showPins(active === "pins");
    if (!drawing) setHint(defaultHint());
    refreshPanel();
});

// The old map whose pins are shown and edited (pins of the others stay put)
let pinMap = readLocal(PIN_MAP_KEY) || OLD_MAPS[0];
if (!OLD_MAPS.includes(pinMap)) pinMap = OLD_MAPS[0];
$(".edit-pin-map").value = pinMap;
$(".edit-pin-map").addEventListener("change", function () {
    finish();
    pinMap = this.value;
    writeLocal(PIN_MAP_KEY, pinMap);
    if (data.pins) redraw("pins");
    refreshPanel();
});

panel.addEventListener("click", function (e) {
    const btn = e.target.closest("button[data-act]");
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    if (act.startsWith("sheet-")) return;   // The sheet chooser's (above)
    setNote("");
    if (act === "folder") (dataDir || !savedHandle ? chooseFolder() : reconnect());
    if (act === "new") { if (drawing === "new") stopDrawing(); else if (!drawing) startDrawing("new"); }
    if (act === "delete") { if (pickedVertex) deletePickedVertex(); else deleteSelected(); }
    if (act === "revert") revertSelected();
    if (act === "undo") undo();
    if (act === "done") { if (drawing) stopDrawing(); else finish(); }
    if (act === "save") save();
    if (act === "discard") discardAll();
});

document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !menu.hidden) { closeMenu(); return; }
    if (e.target.closest("input, select, textarea")) return;
    if (e.key === "Escape") {
        if (drawing) stopDrawing();
        else if (pickedVertex) pickVertex(null);
        else finish();
    } else if ((e.key === "Delete" || e.key === "Backspace") && selected && !drawing) {
        e.preventDefault();
        if (pickedVertex) deletePickedVertex();   // No need to ask: Undo brings it back
        else deleteSelected();                    // The whole one: asks first
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && selected) {
        e.preventDefault();
        undo();
    }
});

// The basemap list opens over the panel: the panel steps aside meanwhile (edit.css)

// ---------- Start ----------

document.body.classList.add("editing");
document.body.classList.toggle("editing-walls", active === "walls");
showPins(active === "pins");
refreshPanel();
setHint("Loading…");

(async function start() {
    try {
        savedHandle = await idb("readonly", store => store.get("folder"));
    } catch (err) { savedHandle = null; }
    if (savedHandle && await savedHandle.queryPermission({ mode: "readwrite" }) === "granted") {
        rootDir = savedHandle;
        dataDir = await findDataDir(savedHandle);
        photosDir = dataDir && !belowTop(savedHandle, dataDir).length ? savedHandle : null;
    }
    let restored = 0;
    for (const key of Object.keys(LAYERS)) {
        try {
            await loadLayer(key);
        } catch (err) {
            console.error(err);
            dataDir = null;   // Folder gone or unreadable: use the site's copy
            await loadLayer(key);
        }
        restored += changedIds(key).length;
        redraw(key);
    }
    await loadFolderExtras();   // Removed sheets and image fits, from the folder too
    refreshPanel();
    loadPhotoFiles();
    if (restored) setNote(`${restored} unsaved change${restored > 1 ? "s" : ""} from last time ${restored > 1 ? "are" : "is"} still here.`);
    else if (!dataDir) setNote(savedHandle ? "Click Reconnect folder to read and save the files in your website folder." :
        "Showing the site's copy of the files. Choose your website folder to edit and save the files there.");
})();

// For checking things from the browser's console
window.hhEditor = { data: data, featureAt: featureAt, select: select, finish: finish, fileText: fileText, miles: miles, get selected() { return selected; } };
