// The editor (/edit/): change the stone walls and survey plans, and save them
// back over the files in your own copy of the website.
//
// Loaded by app/boot.js on the "edit" page only, after the map is set up, with
// Leaflet-Geoman (https://geoman.io, MIT licence) for editing, drawing and snapping.
//
// How it works:
//   - "Editing:" chooses the layer to work on (walls, plans, bound markers,
//     landmarks (landmarks.js: their details, Access and photos), or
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
import { setLandmarksData, overrideLandmarkChoice, landmarksShown, shownLandmarkIds, landmarkPhotos, landmarkPhotoUrls,
         landmarkEditIcon, yearOf, TYPES as LANDMARK_TYPES, ACCESS, HISTORY_HELPERS } from "./landmarks.js";
import { historyHtml } from "./history.js";
import { setPhotoSpotsData, overridePhotoSpotChoice, photoSpotsShown, shownPhotoSpotIds, photoSpotPhotos, photoSpotEditIcon, setLocalPhotoNames } from "./photospots.js";
import { isPairPhoto, pairFor, pairNames, yearInName } from "./photopairs.js";
import { mountCompare, COMPARE_MODES, COMPARE_ICONS, COMPARE_TITLES, DEFAULT_TIMING } from "../../assets/gallery/compare.js";
import { makeFadeGif } from "./gifmaker.js";
import { streetViewOn, streetViewAt, streetViewDate, streetViewEmbedUrl, streetViewMapsUrl } from "./streetview.js";
import { setupBookPictures, openBookPictures } from "./bookpictures.js";
import { setupCatalogEditor, reloadCatalog, catalogUnsaved, saveCatalog, discardCatalog, openCatalogEditor, catalogPairYears, setCatalogPairYears } from "./catalogedit.js";
import { photoTitle, photoDetails, pairLabelOf, pairYearsOf, PAIR_TAGS } from "./photocatalog.js";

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
    // Landmarks (landmarks.js): houses, schools, churches, mills, cemeteries...
    landmarks: {
        label: "Landmarks", one: "landmark", file: "Landmarks.geojson", shape: "Point",
        photoFolder: "photos", photos: p => splitList(p.Photos), photoUrls: landmarkPhotoUrls,   // All of them, the hidden too (👁)
        editIcon: p => landmarkEditIcon(p),   // The one being edited looks like itself
        fields: [
            { key: "Name", label: "Name", type: "text", hint: "e.g. Hampstead Meetinghouse, District No. 4 schoolhouse, Isaac Smith house" },
            { key: "Type", label: "Type", type: "select", options: Object.keys(LANDMARK_TYPES), optionLabel: t => LANDMARK_TYPES[t].label,
              hint: "Its original use (an old school that's now a house is a School: say what it became under Later use)" },
            { key: "Built", label: "Built", type: "text", hint: "As you'd write it: 1790, c. 1790, by 1857... The year in it decides when it appears on the year slider; leave empty if not known" },
            { key: "Gone", label: "Gone", type: "text", hint: "When it burned, was razed or moved away (empty if it's still there). From then on its pin is gray" },
            { key: "GoneHow", label: "How it went", type: "text", hint: "e.g. burned, razed, moved (a moved building: add it again where it went)" },
            { key: "LaterUse", label: "Later use", type: "textarea", hint: "What it became, e.g. a house since 1920; the town hall since 1958" },
            { key: "Address", label: "Address", type: "text" },
            { key: "Access", label: "Access", type: "select", options: Object.keys(ACCESS), optionLabel: a => ACCESS[a].label, empty: "Not known",
              hint: "Public: open to visit. View from road: on private land, but it can be seen from a public road. Private: no public access" },
            { key: "AccessNote", label: "Access note", type: "text", hint: "Optional, e.g. open Saturdays 1–4; ask at the town office" },
            { key: "Summary", label: "Summary", type: "textarea", hint: "A sentence or two for its card" },
            { key: "Sources", label: "Sources", type: "textarea", hint: "Where the facts come from, separated by semicolons" },
            { key: "Seed", label: "Still to be checked", type: "checkbox", hint: "Ticked on the ones Claude entered from published sources and the 1892 atlas: untick it once you've checked its place and details" },
            { key: "Cameras", label: "Cameras", type: "cameras",
              hint: "The photo locations whose photos it shows: they're added to its photos (and kept added as the cameras change). The likeliest first; point at one to see it on the map" },
            { key: "Photos", label: "Photos", type: "photos", hint: "In gallery order; the starred one shows on its card. 👁 hides one on the website (and shows it again); 📷: from one of its cameras" }
        ],
        order: ["id", "Name", "Type", "Built", "Gone", "GoneHow", "LaterUse", "Address", "Access", "AccessNote", "Summary", "Sources", "Cameras", "Photos", "Photo", "HiddenPhotos", "History", "Seed", "Test"],
        // The hover card's order (as on the map's hover and card); the photo last
        tipOrder: ["Name", "Type", "Built", "Gone", "GoneHow", "Access", "AccessNote", "Address", "Summary", "LaterUse", "Sources", "Seed", "Photos"],
        blank: { Name: "", Type: "", Built: null, Gone: null, GoneHow: null, LaterUse: null, Address: null, Access: null, AccessNote: null,
                 Summary: null, Sources: null, Cameras: null, Photos: null, Photo: null, HiddenPhotos: null, Seed: false },
        check: function (p) {
            const problems = {};
            if (!String(p.Name || "").trim()) problems.Name = "Enter its name";
            if (!LANDMARK_TYPES[p.Type]) problems.Type = p.Type ? `"${p.Type}" isn't one of the types: choose one` : "Choose its type";
            const built = yearOf(p.Built), gone = yearOf(p.Gone);
            if (p.Built && !built) problems.Built = "Put a year in it (e.g. 1790 or c. 1790), or leave it empty";
            if (p.Gone && !gone) problems.Gone = "Put a year in it (e.g. 1931), or leave it empty if it's still there";
            if (built && gone && gone < built) problems.Gone = `Gone (${gone}) before it was built (${built})`;
            if (p.GoneHow && !p.Gone) problems.Gone = "Say when it went (or clear How it went)";
            if (p.Access && !ACCESS[p.Access]) problems.Access = `"${p.Access}" isn't one of the choices`;
            return problems;
        },
        name: function (p) { return p.Name ? String(p.Name) : `Landmark ${p.id}`; },
        show: setLandmarksData,
        style: { color: "#00B7FF", weight: 3 }
    },
    // Photo locations (photospots.js): where photos were taken from, and
    // which way the camera pointed (the round handle turns it: aimHandle)
    photospots: {
        label: "Photo locations", one: "photo location", file: "PhotoLocations.geojson", shape: "Point",
        photoFolder: "photos", photos: photoSpotPhotos, photoUrls: landmarkPhotoUrls,
        editIcon: p => photoSpotEditIcon(p),
        fields: [
            { key: "Description", label: "Description", type: "textarea", hint: "Shown on hover with its main photo, e.g. The Meetinghouse from Emerson Avenue" },
            { key: "Type", label: "Type", type: "select", options: Object.keys(LANDMARK_TYPES), optionLabel: t => LANDMARK_TYPES[t].label, empty: "Not set",
              hint: "What the photos show, from the landmarks' types (optional): shown on hover, and found by search" },
            { key: "Direction", label: "Direction", type: "number", hint: "Which way the camera pointed, in degrees clockwise from north (0 north, 90 east). Or drag the round handle on the map" },
            { key: "Photos", label: "Photos", type: "photos", hint: "In gallery order; the starred one shows on hover. A photo with a Then & Now pair (◐) makes it a video camera" },
            { key: "NoStreetView", label: "No Street View", type: "checkbox",
              hint: "Leave Google's Street View out of this camera's gallery, e.g. when it's near a road but the photos weren't taken from it" }
        ],
        order: ["id", "Description", "Type", "Direction", "Photos", "Photo", "NoStreetView"],
        dropped: ["Year"],   // No longer used: left out when saving
        blank: { Description: "", Type: null, Direction: 0, Photos: null, Photo: null },
        check: function (p) {
            const problems = {};
            if (p.Type && !LANDMARK_TYPES[p.Type]) problems.Type = `"${p.Type}" isn't one of the types: choose one`;
            const d = p.Direction;
            if (d !== null && d !== undefined && d !== "" && (typeof d !== "number" || d < 0 || d >= 360)) problems.Direction = "Degrees from 0 to 359";
            if (!photoSpotPhotos(p).length) problems.Photos = "Add the photos taken from here";
            return problems;
        },
        name: function (p) { return p.Description ? String(p.Description).slice(0, 50) : `Photo location ${p.id}`; },
        show: setPhotoSpotsData,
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

// ---------- Added and Last updated ----------
// Landmarks, photo locations and boundary markers keep when each was put on
// the website (Added) and when it last changed meaningfully (Updated), as
// YYYY-MM-DD, for showing visitors what's new. Added is set when one is made;
// Updated by its 📅 button, or when you finish with one whose details, photos
// or history you changed without touching Updated, the editor asks
// (askUpdated). Moving it, aiming it, its photos' order or star don't count.
// Both can be typed in too; ones made before these dates were kept have none.
const DATED = { landmarks: [], photospots: ["Direction"], markers: ["Longitude", "Latitude"] };   // Kind -> its fields that don't count
const DATE_FIELDS = [
    { key: "Added", label: "Added", type: "date", hint: "When it was put on the website: set by itself when it's made" },
    { key: "Updated", label: "Last updated", type: "date", today: true,
      hint: "When its details, photos or history last changed meaningfully (for showing what's new). 📅 sets today's; the editor asks when you finish with one you changed" }
];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
Object.keys(DATED).forEach(function (key) {
    const cfg = LAYERS[key];
    cfg.dated = true;
    cfg.minorFields = DATED[key];
    cfg.fields = cfg.fields.concat(DATE_FIELDS);
    cfg.order = cfg.order.concat(["Added", "Updated"]);
    cfg.blank = Object.assign({}, cfg.blank, { Added: null, Updated: null });
    const check = cfg.check;
    cfg.check = function (p, f) {
        const problems = check(p, f);
        DATE_FIELDS.forEach(function (d) {
            if (p[d.key] && !DATE_PATTERN.test(String(p[d.key]))) problems[d.key] = "A date as YYYY-MM-DD (or leave it empty)";
        });
        return problems;
    };
});

function today() {
    const d = new Date(), two = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// What counts as a meaningful change: everything but its dates, its starred
// photo, its photos' order (or a PNG becoming a JPEG) and the kind's minor fields
function majorSig(key, p) {
    const skip = new Set(["Added", "Updated", "Photo", "HiddenPhotos"].concat(LAYERS[key].minorFields || []));
    const out = {};
    Object.keys(p).sort().forEach(function (k) {
        if (skip.has(k)) return;
        let v = p[k];
        if (k === "Photos") v = layerPhotos(key, p).map(f => f.replace(/\.[^./]+$/, "")).sort().join(",");
        out[k] = v === "" || v === undefined ? null : v;
    });
    return JSON.stringify(out);
}

function makeBaseline(key, id) {
    const p = data[key].byId.get(id).properties;
    return { sig: majorSig(key, p), updated: p.Updated || null };
}

// Changed meaningfully since it was chosen, with Updated left as it was: ask
// whether Updated should be today (not for one added today)
function askUpdated() {
    if (!selected || !LAYERS[selected.key].dated || !selected.baseline) return;
    const { key, id } = selected;
    const f = data[key].byId.get(id);
    if (!f || data[key].removed.has(id)) return;
    const p = f.properties, t = today();
    const writing = typeof writerOpenText === "string" && !writer.hidden && writerId === id && writerText.value !== writerOpenText;
    const major = majorSig(key, p) !== selected.baseline.sig || selected.historyChanged || writing;
    if (major && (p.Updated || null) === selected.baseline.updated && p.Updated !== t && p.Added !== t) {
        if (confirm(`You changed ${LAYERS[key].name(p)}. Set its "Last updated" date to today (${t})?\n\n` +
            `OK: yes (it'll show as updated). Cancel: leave it ${p.Updated ? "at " + p.Updated : "empty"} (a small fix, say).`)) {
            p.Updated = t;
            changed(key);
            record(true);
        }
    }
    selected.baseline = makeBaseline(key, id);
    selected.historyChanged = false;
    if (writing) writerOpenText = writerText.value;
}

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
    <div class="edit-row edit-catalog">
        <button type="button" data-act="catalog" title="Every photo's title, year, type, source and contributor, and the folders' names and order">Photo details…</button>
        <button type="button" data-act="bookpictures" title="Every picture in the Noyes books, and which are in the catalog yet: start a new photo's details from one">Book pictures…</button>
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
    return Object.keys(sheetRemovals).length + unsavedPlanFits() + unsavedHistories().length + catalogUnsaved();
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
    if (selected && selected.key === "landmarks") return "Drag it to move it. Unsaved changes show on the map as you type.";
    if (selected && selected.key === "photospots") return "Drag the camera to move it, and the round handle to aim it (or type its Direction). Unsaved changes show on the map as you type.";
    if (active === "photospots") return "Click a camera to edit it, or + (beside Photo locations) to add one where you stood. Only those shown for the year slider's years (and the Photos choice) can be clicked.";
    if (selected && LAYERS[selected.key].shape === "Point") return "Drag the marker to move it (it snaps to nearby walls, plans and markers). Typing its GPS position moves it there.";
    if (active === "landmarks") return "Click a landmark to edit it, or + (beside Landmarks) to add one. Only those shown for the year slider's years (and Standing) can be clicked: widen the years to reach the rest. \"Check all\" lists any with problems.";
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
    let handle = null;
    if (dataDir) handle = await dataDir.getFileHandle(cfg.file).catch(() => null);   // A layer newer than the folder's files: the website's copy
    if (handle) {
        const file = await handle.getFile();
        text = await file.text();
        lastModified = file.lastModified;
        source = "folder";
    } else {
        const r = await fetch(new URL(cfg.file, SITE_DATA), { cache: "no-store" }).catch(() => null);
        text = r && r.ok ? await r.text() : '{"type":"FeatureCollection","features":[]}';   // None yet: an empty one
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
    if (key === "photospots") queueStreetView();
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
    const keep = (LAYERS[key].shape === "Point" && !LAYERS[key].editIcon) || LAYERS[key].keepEdited ? f => !layer.removed.has(f.properties.id)
        : f => !layer.removed.has(f.properties.id) && f.properties.id !== hide;
    LAYERS[key].show(Object.assign({}, layer.fc, { features: layer.features.filter(keep) }), hide);
    scheduleSnapTargets();
    scheduleProblems();
}

function isLayerShown(key) {
    if (key === "walls") return wallsShown();
    if (key === "markers") return markersShown();
    if (key === "landmarks") return landmarksShown();
    if (key === "photospots") return photoSpotsShown();
    if (key === "pins") return active === "pins";
    return shownPlanIds().size > 0 || (selected && selected.key === key);
}

// Ids on show for a layer (null: all of them)
function shownIds(key) {
    if (key === "walls") return wallsShown() ? null : new Set();
    if (key === "markers") return markersShown() ? null : new Set();
    if (key === "landmarks") return landmarksShown() ? shownLandmarkIds() : new Set();   // By the year slider and Standing
    if (key === "photospots") return photoSpotsShown() ? shownPhotoSpotIds() : new Set();   // By the year slider and Then & Now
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

// A click on another kind of thing than "Editing" is set to switches to that
// kind and picks it, in one click (whatever was being edited is let go):
// points first (the one the click came from, if a landmark, photo location or
// marker), then lines, then shapes. While something is being edited, a shape
// counts only when the click is on its edge: a click inside one just lets go
// (as a click on empty map does).
const PICK_ORDER = ["landmarks", "photospots", "markers", "walls", "plans", "nhdot"];

function otherAt(latlng, first) {
    const keys = first ? [first].concat(PICK_ORDER.filter(k => k !== first)) : PICK_ORDER;
    for (const key of keys) {
        if (key === active || !data[key] || !isLayerShown(key)) continue;
        const id = featureAt(key, latlng, selected ? { edgesOnly: true } : undefined);
        if (id !== null) return { key: key, id: id };
    }
    return null;
}

function onPick(latlng, target, from) {
    // While a drag is still finishing: letting go of a dragged marker or
    // landmark clicks the map before Geoman reports the drop (it waits 10 ms),
    // and that click mustn't deselect it (it would go back where it was)
    if (drawing || dragging || downInPanel || Date.now() - lastDrag < 400) return;
    if (target && selected && selected.layer.getElement && selected.layer.getElement() &&
        selected.layer.getElement().contains(target)) return;   // On the one being edited
    // Clicks on the points of the one being edited are Geoman's
    if (target && target.closest && target.closest(".marker-icon, .edit-panel, .edit-end-plus")) return;
    pickVertex(null);
    if (pinsLocked()) return;
    if (cameraPicking && selected && selected.key === "landmarks") {   // Picking its cameras: a click on one ticks or unticks it
        const cam = isLayerShown("photospots") ? featureAt("photospots", latlng) : null;
        if (cam !== null) toggleCamera(cam, !landmarkCameras(data.landmarks.byId.get(selected.id).properties).includes(cam));
        return;
    }
    const id = isLayerShown(active) || selected ? featureAt(active, latlng) : null;
    if (id === null && !drawing) {
        const other = otherAt(latlng, from);
        if (other) { setActive(other.key); select(other.key, other.id); return; }   // setActive lets go of the one being edited
    }
    if (!isLayerShown(active) && !selected) return;
    if (id === null) finish();
    else if (!selected || selected.key !== active || selected.id !== id) select(active, id);
}

map.on("click", function (e) { onPick(e.latlng, e.originalEvent.target); });
overridePlanChoice(function (e) { onPick(e.latlng, e.originalEvent.target); });
overrideMarkerChoice(function (e) { onPick(e.latlng, e.originalEvent.target, "markers"); });
overrideLandmarkChoice(function (e) { onPick(e.latlng, null, "landmarks"); });
overridePhotoSpotChoice(function (e) { onPick(e.latlng, null, "photospots"); });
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
    const same = keepHistory && selected && selected.key === key && selected.id === id;
    const history = same ? selected.history : null;
    const baseline = same ? selected.baseline : null;   // The same one again: no asking about Updated yet
    const cameraStart = same ? selected.cameraStart : null;
    finish(same ? { quiet: true } : undefined);
    const cfg = LAYERS[key];
    const f = data[key].byId.get(id);
    if (!f) return;
    const layer = cfg.shape === "Point"
        ? L.marker(L.latLng(f.geometry.coordinates[0][1], f.geometry.coordinates[0][0]), {
            icon: cfg.editIcon ? cfg.editIcon(f.properties) : L.divIcon({ className: "edit-point", iconSize: [20, 20] }),
            snapIgnore: true, zIndexOffset: 1000
        })
        : L.geoJSON(f, { style: cfg.style, pane: "editing", snapIgnore: true }).getLayers()[0];
    selected = { key: key, id: id, layer: layer, history: history || [JSON.stringify(f)] };
    if (cfg.dated) selected.baseline = baseline || makeBaseline(key, id);
    if (key === "photospots") selected.cameraStart = cameraStart || photoSpotPhotos(f.properties).slice();   // For its landmarks (syncCamera)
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
    layer.on("pm:drag", function () { showGhosts(layer.getLatLng()); placeAimHandle(); });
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
    if (key === "photospots") showAimHandle();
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

// ---------- Aiming a photo location ----------
// The one being edited has a round handle out in front of its lens: dragging
// it round turns the camera (its Direction: degrees clockwise from north).
const AIM_REACH = 74;   // Pixels from the camera to the handle
let aim = null;         // { handle, line }

function aimPoint() {
    const props = data.photospots.byId.get(selected.id).properties;
    const a = (Number(props.Direction) || 0) * Math.PI / 180;
    const c = map.latLngToLayerPoint(selected.layer.getLatLng());
    return map.layerPointToLatLng(c.add([Math.sin(a) * AIM_REACH, -Math.cos(a) * AIM_REACH]));
}

function showAimHandle() {
    hideAimHandle();
    if (!selected || selected.key !== "photospots") return;
    const handle = L.marker(aimPoint(), {
        icon: L.divIcon({ className: "ps-aim", iconSize: [16, 16] }),
        draggable: true, zIndexOffset: 1100, pmIgnore: true, snapIgnore: true, title: "Drag round to aim the camera"
    }).addTo(map);
    const line = L.polyline([selected.layer.getLatLng(), handle.getLatLng()], {
        color: "#ffb300", weight: 2, dashArray: "4 4", interactive: false, pmIgnore: true, snapIgnore: true, className: "ps-aim-line"
    }).addTo(map);
    handle.on("dragstart", function () { lastDrag = Date.now(); dragging = true; clearTimeout(recordTimer); });
    handle.on("drag", function () {
        if (!selected) return;
        const c = map.latLngToContainerPoint(selected.layer.getLatLng());
        const h = map.latLngToContainerPoint(handle.getLatLng());
        let deg = Math.round(Math.atan2(h.x - c.x, -(h.y - c.y)) * 180 / Math.PI);
        if (deg < 0) deg += 360;
        const props = data.photospots.byId.get(selected.id).properties;
        props.Direction = deg % 360;
        selected.layer.setIcon(photoSpotEditIcon(props));
        line.setLatLngs([selected.layer.getLatLng(), handle.getLatLng()]);
        const input = form.querySelector('[name="Direction"]');
        if (input) input.value = props.Direction;
        changed("photospots");
    });
    handle.on("dragend", function () {
        lastDrag = Date.now();
        dragging = false;
        placeAimHandle();   // Back out to its reach, in line with the lens
        record(true);
        showProblems();
        refreshPanel();
    });
    aim = { handle: handle, line: line };
}

function placeAimHandle() {
    queueStreetView();
    if (!aim || !selected || selected.key !== "photospots") return;
    const at = aimPoint();
    aim.handle.setLatLng(at);
    aim.line.setLatLngs([selected.layer.getLatLng(), at]);
}

function hideAimHandle() {
    queueStreetView();
    if (!aim) return;
    map.removeLayer(aim.handle);
    map.removeLayer(aim.line);
    aim = null;
}
map.on("zoomend", placeAimHandle);   // The handle keeps its distance on screen

// ---------- Street View while placing a camera (streetview.js) ----------
// In the map's lower right corner while a photo location is being edited: the
// Street View panorama nearest the camera, facing its Direction, following it
// (a moment after it's moved or turned). Looking around in it doesn't move the
// camera. It can be made bigger, or folded down to its title bar (remembered).
const SV_STORE = "hampsteadHistory.edit.streetview";
const svPrefs = (function () { try { return JSON.parse(localStorage.getItem(SV_STORE)) || {}; } catch (err) { return {}; } })();
const svBox = document.createElement("div");
svBox.className = "edit-streetview";
svBox.hidden = true;
svBox.innerHTML = `<div class="edit-sv-bar">
        <button type="button" class="edit-sv-title" data-sv="fold" title="Fold it down, or open it again">Street View</button>
        <a class="edit-sv-maps" target="_blank" rel="noopener" title="Open it in Google Maps, in a new tab">Google Maps ↗</a>
        <button type="button" data-sv="size" title="Bigger or smaller">⤢</button>
        <button type="button" data-sv="fold" class="edit-sv-fold" title="Fold it down, or open it again">▾</button>
    </div>
    <div class="edit-sv-body"></div>`;
map.getContainer().appendChild(svBox);
L.DomEvent.disableClickPropagation(svBox);
L.DomEvent.disableScrollPropagation(svBox);
let svTimer = 0, svUrl = null;

function svMark() {
    svBox.classList.toggle("folded", Boolean(svPrefs.folded));
    svBox.classList.toggle("big", Boolean(svPrefs.big));
    svBox.querySelector(".edit-sv-fold").textContent = svPrefs.folded ? "▴" : "▾";
}
svMark();

svBox.addEventListener("click", function (e) {
    const btn = e.target.closest("[data-sv]");
    if (!btn) return;
    if (btn.dataset.sv === "fold") svPrefs.folded = !svPrefs.folded;
    if (btn.dataset.sv === "size") { svPrefs.big = !svPrefs.big; svPrefs.folded = false; }
    try { localStorage.setItem(SV_STORE, JSON.stringify(svPrefs)); } catch (err) { /* Just for now */ }
    svMark();
    updateStreetView();
});

function queueStreetView() {
    clearTimeout(svTimer);
    svTimer = setTimeout(updateStreetView, 500);
}

function updateStreetView() {
    clearTimeout(svTimer);
    const props = selected && selected.key === "photospots" && data.photospots && data.photospots.byId.get(selected.id);
    if (!props || !selected.layer.getLatLng) {
        svBox.hidden = true;
        return;
    }
    const p = props.properties;
    const ll = selected.layer.getLatLng();
    svBox.hidden = false;
    svBox.querySelector(".edit-sv-maps").href = streetViewMapsUrl(ll.lat, ll.lng, p.Direction);
    const body = svBox.querySelector(".edit-sv-body");
    if (svPrefs.folded) return;
    if (p.NoStreetView === true) {   // Ticked off for this camera
        svBox.querySelector(".edit-sv-title").textContent = "Street View";
        if (svUrl !== "off") body.innerHTML = `<p class="edit-sv-note">Turned off for this camera ("No Street View" is ticked), so its gallery won't have one.</p>`;
        svUrl = "off";
        svAsked = {};
        return;
    }
    if (!streetViewOn) {
        if (svUrl !== "none") body.innerHTML = `<p class="edit-sv-note">Street View needs a Google API key: see the top of app/js/streetview.js. ` +
            `Meanwhile, Google Maps (above) opens it in a new tab.</p>`;
        svUrl = "none";
        return;
    }
    const asked = svAsked = {};
    streetViewAt(ll.lat, ll.lng).then(function (found) {
        if (asked !== svAsked || svPrefs.folded) return;   // Moved on since
        const title = svBox.querySelector(".edit-sv-title");
        const when = found.ok && streetViewDate(found.date);
        title.textContent = when ? "Street View · " + when : "Street View";
        if (!found.ok) {
            if (svUrl !== "nothing") body.innerHTML = `<p class="edit-sv-note">No Street View within 50 m of here, so this camera's gallery won't have one. ` +
                `Move the camera near a road with Street View and it shows here.</p>`;
            svUrl = "nothing";
            return;
        }
        const url = streetViewEmbedUrl(ll.lat, ll.lng, p.Direction, found.pano);
        if (url === svUrl && body.querySelector("iframe")) return;
        svUrl = url;
        body.innerHTML = `<iframe src="${esc(url)}" title="Google Street View" allowfullscreen referrerpolicy="no-referrer-when-downgrade"></iframe>`;
    });
}
let svAsked = null;

// Stop editing (keeping the changes); options.quiet: without asking about Updated
function finish(options) {
    closeWriter();
    endCameraPick();
    if (!selected) return;
    if (!(options && options.quiet)) askUpdated();
    const offer = !(options && options.quiet) && selected.key === "photospots" ? syncCamera(selected.id, selected.cameraStart) : null;
    if (offer) setTimeout(offer, 0);   // Once it's let go: offer to go to its landmark
    clearCameraLinks();
    clearTimeout(recordTimer);
    const { key, layer } = selected;
    pickVertex(null);
    layer.pm.disable();
    map.removeLayer(layer);
    hideAimHandle();
    selected = null;
    endHandles.clearLayers();
    clearGhosts();
    form.innerHTML = "";
    closePhotoDock();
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
    const fields = cfg.tipOrder ? cfg.tipOrder.map(k => cfg.fields.find(f => f.key === k)).filter(Boolean) : cfg.fields;
    fields.forEach(function (field) {
        if (field.type === "photos") {
            const photos = layerPhotos(key, p);
            if (!photos.length) return;
            const star = p.Photo && photos.includes(p.Photo) ? p.Photo : null;
            html += `<div class="edit-tip-row"><b>Photos:</b> ${photos.length}${star ? ", ★ set" : ", none starred (the first shows)"}</div>`;
            const file = star || photos[0];
            thumb = `<img class="marker-tip-photo" ${photoSrc(key, file, 400)} data-folder="${esc(cfg.photoFolder)}" data-file="${esc(file)}" alt="">` +
                `<div class="edit-tip-offsite"${layerPhotoUrls(key, file).width ? " hidden" : ""}>Not on the website yet: shown here from your folder; it shows on the map once it's pushed live.</div>`;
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
    // Picking a landmark's cameras: only cameras light up
    const picking = cameraPicking && selected && selected.key === "landmarks";
    const key = picking ? "photospots" : active;
    const editable = data[key] && isLayerShown(key);
    let id = editable ? featureAt(key, latlng, { exclude: selected && selected.key === key ? selected.id : null }) : null;
    // Nothing of ours here: an NH Stone Wall Mapper wall, if they're on (nhwalls.js)
    const nhWall = id === null && !picking ? nhWallAt(latlng) : null;
    if (nhWall) id = "nh:" + nhWall.feature.properties.OBJECTID;
    const fid = id;
    if (id !== null) id = key + ":" + id;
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
    hoverCard.innerHTML = hoverCardHtml(key, data[key].byId.get(fid));
    fillLocalPhotos(hoverCard);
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
    L.geoJSON(data[key].byId.get(fid), {
        style: HOVER[LAYERS[key].shape], pane: "hover", interactive: false, pmIgnore: true, snapIgnore: true,
        pointToLayer: (f, ll) => L.circleMarker(ll, Object.assign({ radius: key === "landmarks" ? 18 : 10 }, HOVER.Point))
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
    if (!selected) { form.innerHTML = ""; syncPhotoDock(); return; }
    const cfg = LAYERS[selected.key];
    const p = data[selected.key].byId.get(selected.id).properties;
    let html = "";
    cfg.fields.forEach(function (field) {
        const value = p[field.key];
        let input;
        if (field.type === "select") {
            const options = field.options.includes(value) || !value ? field.options : [value].concat(field.options);
            input = `<select name="${field.key}">
                ${field.empty ? `<option value=""${value ? "" : " selected"}>${esc(field.empty)}</option>` : value ? "" : `<option value="" selected>Choose…</option>`}
                ${options.map(o => `<option value="${esc(o)}"${o === value ? " selected" : ""}>${esc(field.optionLabel ? field.optionLabel(o) : o)}${field.options.includes(o) ? "" : " (no longer used)"}</option>`).join("")}
            </select>`;
        } else if (field.type === "checkbox") {
            input = `<input type="checkbox" name="${field.key}"${value === true ? " checked" : ""}>`;
        } else if (field.type === "textarea") {
            input = `<textarea name="${field.key}" rows="3">${esc(value)}</textarea>`;
        } else if (field.type === "photos") {
            input = photosHtml(p);
        } else if (field.type === "cameras") {
            input = camerasHtml(p);
        } else if (field.type === "date") {
            input = `<span class="edit-date"><input type="date" name="${field.key}" value="${esc(value || "")}">` +
                (field.today ? `<button type="button" class="edit-icon edit-today" data-today="${field.key}" title="Set to today">📅</button>` : "") + `</span>`;
        } else if (field.type === "shown") {
            input = `<span class="edit-value">${value == null || value === "" ? "–" : esc(typeof value === "number" ? value.toFixed(3) : value)}</span>`;
        } else {
            input = `<input type="text" name="${field.key}" value="${esc(value)}">`;
        }
        const checkbox = field.type === "checkbox";
        html += `<div class="edit-field${checkbox ? " edit-checkbox" : ""}" data-field="${field.key}">
            ${checkbox ? `<label>${input} ${esc(field.label)}</label>` : field.type === "cameras" ? `<div class="edit-field-title">${esc(field.label)}</div>${input}` : `<label>${esc(field.label)}${input}</label>`}
            ${field.hint ? `<div class="edit-field-hint">${esc(field.hint)}</div>` : ""}
            <div class="edit-problem"></div>
        </div>`;
    });
    html += onMapHtml(selected.key, p);
    html += historyFormHtml(selected.key, p);
    form.innerHTML = html;
    fillLocalPhotos(form);
    showProblems();
    drawCameraLinks();
    syncPhotoDock();   // The photos panel down the right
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

async function photoDir(folder) {   // A folder under assets/images/, e.g. "photos" or "plans/deeds"
    let dir = await (await photosDir.getDirectoryHandle("assets")).getDirectoryHandle("images");
    for (const part of folder.split("/")) dir = await dir.getDirectoryHandle(part);
    return dir;
}

// Photos can be sorted into subfolders of the photo folder: they're named by
// their path within it, e.g. "Schools/District 4.jpg" (tools/build_photo_copies.py
// makes their copies the same way). Every photo in a folder, as such paths:
async function photoPaths(dir, prefix) {
    const out = [];
    for await (const [name, handle] of dir.entries()) {
        if (handle.kind === "file" && /\.(png|jpe?g|webp|tiff?|gif)$/i.test(name)) out.push(prefix + name);
        else if (handle.kind === "directory" && !(prefix === "" && (name === "screen" || name === "thumbs"))) {
            out.push(...await photoPaths(handle, prefix + name + "/"));
        }
    }
    return out;
}

// A photo's file, from its path
async function photoFileHandle(folder, path) {
    let dir = await photoDir(folder);
    const parts = String(path).split("/");
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    return dir.getFileHandle(parts[parts.length - 1]);
}

async function loadPhotoFiles() {
    const before = JSON.stringify(photoFiles);
    for (const key of Object.keys(LAYERS)) {
        const folder = LAYERS[key].photoFolder;
        if (!folder) continue;
        let names = null;
        if (photosDir) {
            try {
                names = await photoPaths(await photoDir(folder), "");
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
    if (JSON.stringify(photoFiles) === before) return;
    // Cameras with a Then & Now pair among the folder's photos show as video cameras at once
    setLocalPhotoNames(photoFiles.photos);
    if (data.photospots) redraw("photospots");
    if (selected && selected.key === "photospots") selected.layer.setIcon(photoSpotEditIcon(data.photospots.byId.get(selected.id).properties));
    if (selected && LAYERS[selected.key].photoFolder) renderForm();
}

window.addEventListener("focus", function () { loadPhotoFiles(); });

// "…": pick photos in the usual file picker, starting in the photo folder
async function browsePhotos() {
    const folder = LAYERS[selected.key].photoFolder;
    const found = await pickPhotoFiles(folder);
    if (!found) return;
    const p = data[selected.key].byId.get(selected.id).properties;
    const have = layerPhotos(selected.key, p);
    const added = await offerConversion(folder, found.picked.filter(f => !have.includes(f)), have);
    const photos = have.concat(added.filter(f => !have.includes(f)));
    if (photos.length !== have.length) setPhotos(photos, p.Photo || photos[0]);
    pickedNote(folder, found);
}

function pickedNote(folder, found) {
    const notes = [];
    if (found.copied.length) notes.push(`Copied into assets/images/${folder}: ${found.copied.join(", ")}.`);
    if (found.skipped.length) notes.push(`Not added: ${found.skipped.join("; ")}.`);
    if (notes.length) setNote(notes.join(" "), found.skipped.length > 0);
}

// Where the photo pickers open: in the folder the last photo was chosen from
// (kept in this browser, so it lasts after a reload), or else the photo folder
const PICKER_DB = "hampsteadHistoryEditorPicker";
let lastPickedPhoto = null;   // A file handle: a picker given it opens in its folder

function pickerStore(mode, fn) {
    return new Promise(function (resolve, reject) {
        const open = indexedDB.open(PICKER_DB, 1);
        open.onupgradeneeded = () => open.result.createObjectStore("last");
        open.onerror = () => reject(open.error);
        open.onsuccess = function () {
            const tx = open.result.transaction("last", mode);
            const req = fn(tx.objectStore("last"));
            tx.oncomplete = () => { resolve(req && req.result); open.result.close(); };
            tx.onerror = () => reject(tx.error);
        };
    });
}
pickerStore("readonly", st => st.get("photo")).then(h => { if (h && !lastPickedPhoto) lastPickedPhoto = h; }).catch(() => { /* Fine: the photo folder */ });

function rememberPicked(handle) {
    if (!handle) return;
    lastPickedPhoto = handle;
    pickerStore("readwrite", st => st.put(handle, "photo")).catch(() => { /* Fine: remembered until a reload */ });
}

// A photo picker (showOpenFilePicker's options, without startIn), opening where
// the last photo came from, or else in `fallback`; the files, or null if cancelled
async function openPhotoPicker(options, fallback) {
    const tries = [lastPickedPhoto, fallback].filter(Boolean);
    for (const start of tries) {
        try {
            const handles = await window.showOpenFilePicker(Object.assign({ startIn: start }, options));
            rememberPicked(handles[handles.length - 1]);
            return handles;
        } catch (err) {
            if (err && err.name === "AbortError") return null;   // Cancelled
            if (start === lastPickedPhoto) { lastPickedPhoto = null; continue; }   // That folder has gone: the photo folder
        }
    }
    try {
        const handles = await window.showOpenFilePicker(options);
        rememberPicked(handles[handles.length - 1]);
        return handles;
    } catch (err) { return null; }
}

// The file picker, in the photo folder: { picked (paths in the folder),
// copied, skipped }, or null if cancelled. Photos from elsewhere are copied in.
async function pickPhotoFiles(folder) {
    let dir;
    try { dir = await photoDir(folder); } catch (err) { setNote(`Couldn't find the photo folder assets\\images\\${folder} in ${photosDir.name} on your computer.`, true); return null; }
    const handles = await openPhotoPicker({
        id: "hampsteadHistoryPhotos",
        multiple: true,
        types: [{ description: "Photos", accept: { "image/*": [".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".gif"] } }]
    }, dir);
    if (!handles) return null;   // Cancelled
    const picked = [], copied = [], skipped = [];
    for (const handle of handles) {
        const inFolder = await dir.resolve(handle);
        if (inFolder && (inFolder[0] === "screen" || inFolder[0] === "thumbs") && inFolder.length > 1) {
            skipped.push(handle.name + " (that's one of the website's copies: choose the photo itself)");
            continue;
        }
        if (inFolder) { picked.push(inFolder.join("/")); continue; }   // In the folder, or a subfolder of it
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
    return { picked: picked, copied: copied, skipped: skipped };
}

// A photo not on the site yet: shown from the website folder instead
async function showLocalPhoto(img) {
    const url = await photoThumb(img.dataset.folder, img.dataset.file, Number(img.dataset.local) || 160);
    if (url) img.src = url;
}

// ---------- The editor's own small copies of photos ----------
// The website's lighter copies of photos (tools/build_photo_copies.py) are
// made on GitHub, so photos added since aren't there yet, and the files
// themselves can be very large (a 60 MB scan as a 44-pixel thumbnail makes the
// list slow to draw and drag). The editor makes its own small copy of each,
// once, from the website folder (or else the website), and keeps it in this
// browser for next time (remade when the file changes).

const THUMB_DB = "hampsteadHistoryEditorThumbs";
const thumbUrls = {};        // "folder/file|size" -> object URL
let thumbQueue = Promise.resolve();   // One at a time: big photos take a lot of memory to read

function thumbStore(mode, fn) {
    return new Promise(function (resolve, reject) {
        const open = indexedDB.open(THUMB_DB, 1);
        open.onupgradeneeded = () => open.result.createObjectStore("thumbs");
        open.onerror = () => reject(open.error);
        open.onsuccess = function () {
            const tx = open.result.transaction("thumbs", mode);
            const req = fn(tx.objectStore("thumbs"));
            tx.oncomplete = () => { resolve(req && req.result); open.result.close(); };
            tx.onerror = () => reject(tx.error);
        };
    });
}

// An object URL of a copy of the photo at most `longest` pixels wide, or null
function photoThumb(folder, file, longest) {
    const key = `${folder}/${file}|${longest}`;
    if (thumbUrls[key]) return Promise.resolve(thumbUrls[key]);
    const job = thumbQueue.then(async function () {
        if (thumbUrls[key]) return thumbUrls[key];
        let source = null, stamp = "site";
        if (photosDir) {
            try {
                source = await (await photoFileHandle(folder, file)).getFile();
                stamp = source.lastModified + ":" + source.size;
            } catch (err) { source = null; }
        }
        let cached = null;
        try { cached = await thumbStore("readonly", store => store.get(key)); } catch (err) { /* No store */ }
        if (cached && cached.stamp === stamp && cached.blob && !/\.gif$/i.test(file)) return (thumbUrls[key] = URL.createObjectURL(cached.blob));
        if (!source) {
            try {
                const r = await fetch(new URL(`../../assets/images/${folder}/${String(file).split("/").map(encodeURIComponent).join("/")}`, import.meta.url));
                if (r.ok) source = await r.blob();
            } catch (err) { /* Not there */ }
        }
        if (!source) return null;
        // An animation (GIF) is shown as it is, so it moves here too
        if (/\.gif$/i.test(file)) return (thumbUrls[key] = URL.createObjectURL(source));
        let bitmap;
        try { bitmap = await createImageBitmap(source, { resizeWidth: longest, resizeQuality: "high" }); }
        catch (err) {
            try { bitmap = await createImageBitmap(source); } catch (err2) { return null; }
        }
        const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
        if (!blob) return null;
        thumbStore("readwrite", store => store.put({ stamp: stamp, blob: blob }, key)).catch(() => {});
        return (thumbUrls[key] = URL.createObjectURL(blob));
    });
    thumbQueue = job.catch(() => null);
    return job;
}

// An <img>'s source for a photo: the website's copy if it has one; otherwise
// none yet (data-local: the editor's own copy, filled in by fillLocalPhotos)
function photoSrc(key, file, longest, which) {
    const u = layerPhotoUrls(key, file);
    if (u.width) return `src="${esc(u[which || "thumb"])}"`;   // Copies made (Photos.json)
    return `data-local="${longest}"`;
}

function fillLocalPhotos(root) {
    root.querySelectorAll("img[data-local]:not([src])").forEach(function (img) {
        photoThumb(img.dataset.folder, img.dataset.file, Number(img.dataset.local)).then(function (url) {
            if (url) img.src = url;
            else img.classList.add("edit-photo-missing");
        });
    });
}

// A feature's photos and their addresses, by layer (markers.js, landmarks.js)
function layerPhotos(key, p) {
    return (LAYERS[key].photos || photosOf)(p);
}

function layerPhotoUrls(key, file) {
    return (LAYERS[key].photoUrls || photoUrls)(file);
}

function photosHtml(p) {
    const folder = LAYERS[selected.key].photoFolder;
    const camPhotos = selected.key === "landmarks" ? fromCameras(p) : new Set();
    const hiddenSet = selected.key === "landmarks" ? new Set(hiddenOf(p)) : new Set();
    const photos = layerPhotos(selected.key, p);
    const star = p.Photo && photos.includes(p.Photo) ? p.Photo : photos[0];
    const others = (photoFiles[folder] || []).filter(f => !photos.includes(f) && !isPairPhoto(f));   // A Then & Now pair isn't a photo of its own
    const id = String(p.ID || "");
    // Likely ones first: names starting with the ID
    others.sort((a, b) => (b.startsWith(id) - a.startsWith(id)) || a.localeCompare(b, undefined, { numeric: true }));
    return `<div class="edit-photos">
        ${photos.map((file, i) => `
            <div class="edit-photo${hiddenSet.has(file) ? " edit-photo-hidden" : ""}" data-file="${esc(file)}" title="Drag up or down to change the gallery's order">
                <span class="edit-photo-grip" aria-hidden="true">⠿</span>
                <img ${photoSrc(selected.key, file, 120)} data-folder="${esc(folder)}" data-file="${esc(file)}" alt="">
                ${camPhotos.has(file) ? `<span class="edit-photo-cam" title="From one of its cameras (kept as the camera changes)">📷</span>` : ""}
                <span class="edit-photo-name" title="${esc(file)}">${esc(file)}</span>
                <button type="button" class="edit-icon${file === star ? " on" : ""}" data-photo="star" data-i="${i}" title="${file === star ? "Shown in the tooltip" : "Show this one in the tooltip"}">${file === star ? "★" : "☆"}</button>
                <button type="button" class="edit-icon edit-photo-tn${filePair(folder, file) ? " on" : ""}" data-photo="tn" data-i="${i}" title="${filePair(folder, file) ? "Then &amp; Now: this photo has a pair (see it, replace it, make a GIF)" : "Then &amp; Now: add a pair of photos for this one"}">◐</button>
                ${selected.key === "landmarks" ? `<button type="button" class="edit-icon edit-photo-eye${hiddenSet.has(file) ? " off" : ""}" data-photo="eye" data-i="${i}" title="${hiddenSet.has(file) ? "Hidden on the website: show it again" : "Hide it on the website (it stays here, to show again)"}">👁</button>` : ""}
                ${camPhotos.has(file) ? "" : `<button type="button" class="edit-icon" data-photo="remove" data-i="${i}" title="Remove from this ${LAYERS[selected.key].one} (the file stays)">✕</button>`}
            </div>`).join("")}
        ${pngsOf(folder, photos).length && photosDir ? `<button type="button" class="edit-photo-convert" data-photo="convert" title="Make a JPEG of each PNG here (the photos and their Then &amp; Now pairs), delete the PNGs from the website folder, and use the JPEGs instead">${convertLabel(pngsOf(folder, photos).length)}</button>` : ""}
        <div class="edit-photo-add">
            <select data-photo="add">
                <option value="">${others.length ? "Add a photo…" : "No other photos in the folder"}</option>
                ${photoOptions(others)}
            </select>
            ${"showOpenFilePicker" in window ? `<button type="button" class="edit-icon" data-photo="browse" title="${photosDir ? `Browse for photos (opens where you last chose one, at first assets\\images\\${esc(folder)} in your website folder; photos from elsewhere are copied there)` : "Choose the website's top folder (e.g. C:\\HampsteadHistoryWebsite) to browse for photos"}"${photosDir ? "" : " disabled"}>…</button>` : ""}
        </div>
    </div>`;
}

// ---------- PNG photos to JPEG ----------
// PNG scans can be huge (tens of MB) and every visitor who opens the original
// downloads it. Adding PNG photos (or the Convert button under a feature's PNG
// photos) offers to make a high-quality JPEG of each, in the same folder with
// the same name, delete the PNG from the website folder (keep your originals
// somewhere else), and use the JPEG instead, here and in any other feature
// that shows the same photo. The files change on disk at once; the features'
// new photo names are unsaved changes like any other, until Save.

const CONVERTIBLE = /\.png$/i;
const JPEG_QUALITY = 0.92;

// Photos about to be added: the PNGs among them, and in their Then & Now pairs
// (◐), converted if wanted. When there's something to ask, the feature's other
// PNGs (existing: its photos and their pairs) are in the same question.
// Returns the names to add (the JPEGs' in place of converted PNGs).
async function offerConversion(folder, files, existing) {
    if (!photosDir) return files;
    if (!pngsOf(folder, files).length) return files;   // Nothing new to ask about
    const own = files.filter(f => CONVERTIBLE.test(f));
    const pngs = pngsOf(folder, files.concat(existing || []));
    const others = pngs.length - own.length;
    const where = selected && selected.key === "photospots" ? "camera" : "feature";
    const parts = [];
    if (own.length) parts.push(own.length === 1 ? `"${own[0].split("/").pop()}" is a PNG` : `${own.length} of these photos are PNGs`);
    if (others) parts.push(`${own.length ? "and " : ""}${others}${own.length ? " more" : ""} picture${others > 1 ? "s" : ""} for this ${where} ` +
        `(Then & Now pictures, or photos already on it) ${others > 1 ? "are PNGs" : "is a PNG"}${own.length ? " too" : ""}`);
    const it = pngs.length === 1 ? "it" : pngs.length === 2 ? "both" : `all ${pngs.length}`;
    if (!confirm(`${parts.join(", ")}. Convert ${it} to JPEG?\n\n` +
        `OK: a high-quality JPEG is made of each, the PNG is deleted from the website folder (keep your original elsewhere), and the JPEG is used instead.\n` +
        `Cancel: leave ${pngs.length === 1 ? "it as it is" : "them as they are"} (the Convert button can do it later).`)) return files;
    const map = await convertPngs(folder, pngs);
    return files.map(f => map[f] || f);
}

// The PNGs among these photos and their Then & Now pairs (◐): what Convert converts
function pngsOf(folder, photos) {
    const out = photos.filter(f => CONVERTIBLE.test(f));
    photos.forEach(function (f) {
        const pair = filePair(folder, f);
        if (pair) [pair.then, pair.now].concat(pair.more.map(m => m.file)).filter(Boolean).forEach(p => { if (CONVERTIBLE.test(p) && !out.includes(p)) out.push(p); });
    });
    return out;
}

function convertLabel(n) {
    return `Convert ${n} PNG${n > 1 ? "s" : ""} to JPEG…`;
}

// The Convert button: this feature's PNG photos (and PNGs in their Then & Now pairs)
async function convertAttached() {
    const { key } = selected;
    const folder = LAYERS[key].photoFolder;
    const pngs = pngsOf(folder, layerPhotos(key, data[key].byId.get(selected.id).properties));
    if (!pngs.length) return;
    if (!confirm(`Convert ${pngs.length} PNG photo${pngs.length > 1 ? "s" : ""} to JPEG?\n\n` +
        `A high-quality JPEG is made of each in the same folder, the PNG${pngs.length > 1 ? "s are" : " is"} deleted from the website folder (keep your originals elsewhere), and every feature showing ${pngs.length > 1 ? "them" : "it"} uses the JPEG instead (unsaved changes until you Save).`)) return;
    await convertPngs(folder, pngs);
}

// Converts the PNGs (one at a time: big ones take a lot of memory) and points
// every feature showing them at the JPEGs. Returns { png path: jpeg path }.
async function convertPngs(folder, pngs) {
    const map = {}, failed = [];
    let before = 0, after = 0;
    for (let i = 0; i < pngs.length; i++) {
        setNote(`Converting ${i + 1} of ${pngs.length}: ${pngs[i].split("/").pop()}…`);
        try {
            const result = await convertOne(folder, pngs[i]);
            map[pngs[i]] = result.path;
            before += result.before;
            after += result.after;
        } catch (err) {
            console.error(err);
            failed.push(`${pngs[i].split("/").pop()} (${err.message})`);
        }
    }
    renamePhotoEverywhere(folder, map);
    await renameInHistories(folder, map);
    await loadPhotoFiles();
    if (selected) renderForm();
    refreshPanel();
    const n = Object.keys(map).length;
    const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0);
    const done = n ? `Converted ${n} photo${n > 1 ? "s" : ""} to JPEG: ${mb(before)} MB down to ${mb(after)} MB. The PNGs are deleted from the website folder; Save keeps the new names.` : "";
    setNote([done, failed.length ? `Not converted: ${failed.join("; ")}.` : ""].filter(Boolean).join(" "), failed.length > 0);
    return map;
}

async function convertOne(folder, path) {
    const parts = path.split("/");
    let dir = await photoDir(folder);
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    const name = parts[parts.length - 1];
    const file = await (await dir.getFileHandle(name)).getFile();
    // A free name: Name.jpg, or Name-2.jpg... if that's taken
    const stem = name.replace(/\.[^.]+$/, "");
    let jpeg = stem + ".jpg";
    for (let n = 2; await dir.getFileHandle(jpeg).then(() => true, () => false); n++) jpeg = `${stem}-${n}.jpg`;
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";   // JPEGs have no see-through parts
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    canvas.width = canvas.height = 0;   // Frees its memory now
    if (!blob) throw new Error("too big for the browser to convert");
    const out = await (await dir.getFileHandle(jpeg, { create: true })).createWritable();
    await out.write(blob);
    await out.close();
    await dir.removeEntry(name);
    return { path: parts.slice(0, -1).concat(jpeg).join("/"), before: file.size, after: blob.size };
}

// Every feature (in the layers using this photo folder) showing a renamed
// photo shows it under its new name; unsaved changes, kept until Save
function renamePhotoEverywhere(folder, map) {
    if (!Object.keys(map).length) return;
    Object.keys(LAYERS).filter(key => LAYERS[key].photoFolder === folder).forEach(function (key) {
        let touched = false;
        data[key].features.forEach(function (f) {
            const p = f.properties;
            const photos = layerPhotos(key, p);
            if (!photos.some(x => map[x]) && !map[p.Photo] && !hiddenOf(p).some(x => map[x])) return;
            const renamed = photos.map(x => map[x] || x);
            p.Photos = renamed.length ? renamed.join(",") : null;
            if (p.HiddenPhotos) p.HiddenPhotos = hiddenOf(p).map(x => map[x] || x).join(",");
            if (p.Photo) p.Photo = map[p.Photo] || p.Photo;
            touched = true;
            if (selected && selected.key === key && selected.id === p.id) record(true);
        });
        if (touched) { changed(key); redraw(key); }
    });
}

// The landmarks' written histories (content/landmarks/<id>.md) showing or
// linking a renamed photo (photo:…) name the new one: unsaved changes, kept
// until Save, as if typed in the writing panel
async function renameInHistories(folder, map) {
    if (folder !== LAYERS.landmarks.photoFolder || !Object.keys(map).length || !data.landmarks) return;
    const ids = new Set(data.landmarks.features.map(f => String(f.properties.id)).concat(Object.keys(historyEdits)));
    const pattern = new RegExp("photo:(" + Object.keys(map).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?=[)\\s\"'#]|$)", "g");
    let n = 0;
    for (const id of ids) {
        const text = id in historyEdits ? historyEdits[id] : await loadHistoryText(id);
        if (!text) continue;
        const renamed = text.replace(pattern, (m, old) => "photo:" + map[old]);
        if (renamed === text) continue;
        historyEdits[id] = renamed;
        n++;
        if (writerId !== null && String(writerId) === id) {   // Open in the writing panel: it shows the new text
            writerText.value = renamed;
            writerText.dispatchEvent(new Event("input"));
        }
    }
    if (!n) return;
    writeLocal(HISTORY_KEY, historyEdits);
    refreshPanel();
}

// PNGs already converted: the website converts any PNG scans and photos to
// JPEG as it builds (tools/convert_pngs.py), and the JPEGs come back to the
// website folder beside the PNGs. When the editor finds a PNG with its JPEG
// beside it, it offers to delete the PNG (keep your originals elsewhere).
const LEFTOVER_KEY = "hampsteadHistory.edit.keptPngs";   // The ones you chose to keep

async function leftoverPngs() {
    const found = [];
    const look = async function (dir, path, deep, top) {
        const names = new Set(), subdirs = [];
        for await (const [name, handle] of dir.entries()) {
            if (handle.kind === "file") names.add(name);
            else if (deep && !(top && ["screen", "thumbs", "NHDOT", "removed", "backups"].includes(name))) subdirs.push([name, handle]);
        }
        names.forEach(function (name) {
            if (!/\.png$/i.test(name)) return;
            const stem = name.slice(0, -4);
            if (names.has(stem + ".jpg") || names.has(stem + ".jpeg") || names.has(stem + ".JPG")) found.push({ dir: dir, name: name, path: path + name });
        });
        for (const [name, handle] of subdirs) await look(handle, path + name + "/", deep, false);
    };
    for (const [folder, deep] of [["plans/deeds", false], ["TownBoundaryMarkers", true], ["photos", true]]) {
        try { await look(await photoDir(folder), folder + "/", deep, true); } catch (err) { /* No such folder */ }
    }
    return found;
}

async function checkLeftoverPngs() {
    if (!photosDir) return;
    let kept = [];
    try { kept = JSON.parse(localStorage.getItem(LEFTOVER_KEY) || "[]"); } catch (err) { kept = []; }
    const found = (await leftoverPngs()).filter(f => !kept.includes(f.path));
    if (!found.length) return;
    const list = found.slice(0, 8).map(f => "  " + f.path).join("\n") + (found.length > 8 ? `\n  …and ${found.length - 8} more` : "");
    if (!confirm(`${found.length} PNG${found.length > 1 ? "s have" : " has"} been converted to JPEG for the website, and the JPEG${found.length > 1 ? "s are" : " is"} now beside ${found.length > 1 ? "them" : "it"} in your website folder:\n\n${list}\n\n` +
        `Delete the PNG${found.length > 1 ? "s" : ""} from the website folder? (Keep your originals somewhere else.)\nCancel keeps them, and won't ask about these again.`)) {
        try { localStorage.setItem(LEFTOVER_KEY, JSON.stringify(kept.concat(found.map(f => f.path)))); } catch (err) { /* Fine */ }
        return;
    }
    const failed = [];
    for (const f of found) {
        try { await f.dir.removeEntry(f.name); } catch (err) { failed.push(f.path); }
    }
    setNote(failed.length ? `Couldn't delete: ${failed.join(", ")}.` : `Deleted ${found.length} converted PNG${found.length > 1 ? "s" : ""} from the website folder.`, failed.length > 0);
    loadPhotoFiles();
}

// The site's smaller copies (screen/ and thumbs/, made by the Plan images
// workflow) of photos that are gone from the website folder (deleted or
// renamed there): offered for deleting, so the folder matches the site
async function orphanCopies() {
    const found = [];
    // Every original's path (without its extension) under a photo folder, and its copies
    const walk = async function (dir, path, originals, copies, copyTop) {
        for await (const [name, handle] of dir.entries()) {
            if (handle.kind === "file") {
                if (copyTop) { if (/\.webp$/i.test(name)) copies.push({ dir: dir, name: name, key: path + name.replace(/\.webp$/i, "") }); }
                else if (/\.(png|jpe?g|webp|tiff?|gif)$/i.test(name)) originals.add(path + name.replace(/\.[^.]+$/, ""));
            } else if (!path && ["screen", "thumbs"].includes(name)) await walk(handle, "", originals, copies, name);
            else if (!["backups", "NHDOT", "removed"].includes(name)) await walk(handle, path + name + "/", originals, copies, copyTop);
        }
    };
    for (const folder of ["TownBoundaryMarkers", "photos", "articles"]) {
        let top;
        try { top = await photoDir(folder); } catch (err) { continue; }   // No such folder
        const originals = new Set(), copies = [];
        await walk(top, "", originals, copies, null);
        // Windows doesn't tell names apart by case: LakeView.webp is Lakeview.jpg's
        const have = new Set([...originals].map(k => k.toLowerCase()));
        copies.filter(c => !have.has(c.key.toLowerCase())).forEach(c => found.push(Object.assign(c, { path: folder + "/…/" + c.key + ".webp" })));
    }
    return found;
}

async function checkOrphanCopies() {
    if (!photosDir) return;
    const found = await orphanCopies().catch(() => []);
    if (!found.length) return;
    const shown = [...new Set(found.map(f => f.path))];
    const list = shown.slice(0, 8).map(p => "  " + p).join("\n") + (shown.length > 8 ? `\n  …and ${shown.length - 8} more` : "");
    if (!confirm(`${found.length} of the site's smaller copies (in screen and thumbs) are of photos no longer in your website folder (deleted or renamed):\n\n${list}\n\n` +
        "Delete these copies from the website folder? (The site's own are removed when it next builds them.)")) return;
    const failed = [];
    for (const f of found) {
        try { await f.dir.removeEntry(f.name); } catch (err) { failed.push(f.name); }
    }
    setNote(failed.length ? `Couldn't delete: ${failed.join(", ")}.` : `Deleted ${found.length} copies of photos no longer in the folder.`, failed.length > 0);
}

// A list of photos for a <select>, those in subfolders grouped by subfolder
function photoOptions(files) {
    const top = files.filter(f => !f.includes("/"));
    const groups = new Map();
    files.filter(f => f.includes("/")).forEach(function (f) {
        const sub = f.slice(0, f.lastIndexOf("/"));
        if (!groups.has(sub)) groups.set(sub, []);
        groups.get(sub).push(f);
    });
    const option = f => `<option value="${esc(f)}">${esc(f.split("/").pop())}</option>`;
    return top.map(option).join("") +
        [...groups.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
            .map(sub => `<optgroup label="${esc(sub)}">${groups.get(sub).map(option).join("")}</optgroup>`).join("");
}

function setPhotos(photos, star) {
    const p = data[selected.key].byId.get(selected.id).properties;
    if (selected.key === "landmarks") setHidden(p, hiddenOf(p).filter(f => photos.includes(f)));   // Only ones it still has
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
    if (btn.dataset.photo === "convert") { convertAttached(); return; }
    if (btn.dataset.photo === "tn") {
        const files = layerPhotos(selected.key, data[selected.key].byId.get(selected.id).properties);
        openThenNow(LAYERS[selected.key].photoFolder, files[Number(btn.dataset.i)]);
        return;
    }
    const p = data[selected.key].byId.get(selected.id).properties;
    const photos = layerPhotos(selected.key, p);
    const i = Number(btn.dataset.i);
    let star = p.Photo && photos.includes(p.Photo) ? p.Photo : photos[0];
    if (btn.dataset.photo === "star") star = photos[i];
    if (btn.dataset.photo === "eye") {   // Hidden on the website, or shown again (a landmark's)
        const hidden = hiddenOf(p), file = photos[i];
        setHidden(p, hidden.includes(file) ? hidden.filter(x => x !== file) : hidden.concat(file));
    }
    if (btn.dataset.photo === "remove") photos.splice(i, 1);
    setPhotos(photos, star);
});

// ---------- A landmark's cameras ----------
// A landmark lists the photo locations (cameras) whose photos it shows
// (Cameras: their ids). Their photos are put in its own photo list, which
// stays the one the website shows, in the order you give it: ticking a camera
// adds its photos at the end; a camera's new photos are added to its
// landmarks when you finish with the camera (which then offers to go to the
// landmark to put them in order); photos taken off a camera are offered for
// taking off its landmarks. In a landmark's list, 📷 marks a camera's photo
// (no ✕: it comes with the camera), and 👁 on any photo hides it on the
// website and shows it again (HiddenPhotos: it keeps its place in the list).
// The Cameras list: the likeliest first (sharing its photos, a name like
// its, close by and pointing at it); pointing at one shows it on the map;
// "Pick on map" lets a click on a camera tick or untick it.

function listOf(v) {
    return String(v == null ? "" : v).split(",").map(s => s.trim()).filter(Boolean);
}
function landmarkCameras(p) {
    return listOf(p.Cameras).map(Number).filter(id => data.photospots && data.photospots.byId.has(id) && !data.photospots.removed.has(id));
}
function cameraPhotos(id) {
    const f = data.photospots && data.photospots.byId.get(id);
    return f && !data.photospots.removed.has(id) ? photoSpotPhotos(f.properties) : [];
}
function fromCameras(p) {
    return new Set(landmarkCameras(p).flatMap(cameraPhotos));
}
function hiddenOf(p) {
    return listOf(p.HiddenPhotos);
}
function setHidden(p, list) {
    p.HiddenPhotos = list.length ? list.join(",") : null;
}
function pointLatLng(f) {
    const c = f.geometry.coordinates[0];
    return L.latLng(c[1], c[0]);
}
function setLandmarkPhotos(p, photos) {
    p.Photos = photos.length ? photos.join(",") : null;
    if (!p.Photo || !photos.includes(p.Photo)) p.Photo = photos[0] || null;
}

// The candidates for a landmark, likeliest first
const STOP_WORDS = new Set(["from", "the", "with", "hampstead", "north", "south", "east", "west", "view", "front", "back", "side", "and", "now", "the"]);
const words = t => new Set(String(t || "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP_WORDS.has(w)));
function cameraCandidates(f) {
    const p = f.properties, here = pointLatLng(f);
    const mine = new Set(layerPhotos("landmarks", p)), name = words(p.Name);
    return data.photospots.features.filter(c => !data.photospots.removed.has(c.properties.id)).map(function (c) {
        const q = c.properties, at = pointLatLng(c);
        const dist = map.distance(here, at);
        // Which way the landmark is from the camera, against which way it points
        const dx = (here.lng - at.lng) * Math.cos(at.lat * Math.PI / 180), dy = here.lat - at.lat;
        const bearing = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
        const off = Math.abs(((Number(q.Direction) || 0) - bearing + 540) % 360 - 180);
        const shares = photoSpotPhotos(q).filter(x => mine.has(x)).length;
        const named = [...words(q.Description)].filter(w => name.has(w)).length;
        const score = shares * 10 + named * 4 + (dist < 100 ? 4 : dist < 250 ? 2 : dist < 600 ? 1 : 0) + (dist < 600 ? (off < 30 ? 3 : off < 60 ? 1 : 0) : 0);
        return { id: q.id, label: q.Description || `Photo location ${q.id}`, dist: dist, off: off, shares: shares, score: score, at: at };
    }).sort((a, b) => b.score - a.score || a.dist - b.dist);
}

let camerasShowAll = false;
function camerasHtml(p) {
    if (!data.photospots) return "";
    const f = data.landmarks.byId.get(selected.id);
    const linked = new Set(landmarkCameras(p));
    const all = cameraCandidates(f);
    const list = all.filter(c => linked.has(c.id)).concat(all.filter(c => !linked.has(c.id)));
    const shown = camerasShowAll ? list : list.filter((c, i) => linked.has(c.id) || i < linked.size + 6);
    const distText = d => d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(1) + " km";
    const rows = shown.map(function (c) {
        const meta = [distText(c.dist), c.shares ? `shares ${c.shares} photo${c.shares > 1 ? "s" : ""}` : "", c.dist < 600 && c.off < 30 ? "points at it" : ""].filter(Boolean).join(" · ");
        return `<label class="edit-cam${linked.has(c.id) ? " on" : ""}" data-cam="${c.id}"><input type="checkbox" data-camera="${c.id}"${linked.has(c.id) ? " checked" : ""}>` +
            `<span class="edit-cam-name">${esc(c.label)}</span><span class="edit-cam-meta">${esc(meta)}</span></label>`;
    }).join("");
    const missing = [...fromCameras(p)].filter(x => !layerPhotos("landmarks", p).includes(x));
    return `<div class="edit-cams">${rows || `<div class="edit-field-hint">No photo locations yet.</div>`}
        <div class="edit-cams-buttons">
            ${list.length > shown.length || camerasShowAll ? `<button type="button" data-cams="all">${camerasShowAll ? "Fewer" : `Show all ${list.length}`}</button>` : ""}
            <button type="button" data-cams="pick" class="${cameraPicking ? "on" : ""}" title="Click cameras on the map to tick or untick them (Esc to stop)">${cameraPicking ? "Done picking" : "Pick on map"}</button>
        </div>
        ${missing.length ? `<div class="edit-cams-note">${missing.length} photo${missing.length > 1 ? "s" : ""} on its cameras ${missing.length > 1 ? "aren't" : "isn't"} in its photos: <button type="button" data-cams="add">Add ${missing.length > 1 ? "them" : "it"}</button></div>` : ""}
    </div>`;
}

// Ticking or unticking a camera (or clicking one while picking)
function toggleCamera(id, on) {
    if (!selected || selected.key !== "landmarks") return;
    const p = data.landmarks.byId.get(selected.id).properties;
    let cams = listOf(p.Cameras).map(Number).filter(c => c !== id);
    let photos = layerPhotos("landmarks", p);
    if (on) {
        cams.push(id);
        photos = photos.concat(cameraPhotos(id).filter(x => !photos.includes(x)));
    } else {
        const others = new Set(cams.flatMap(cameraPhotos));
        const only = cameraPhotos(id).filter(x => !others.has(x));
        const onIt = only.filter(x => photos.includes(x));
        if (onIt.length && confirm(`Also take this camera's ${onIt.length} photo${onIt.length > 1 ? "s" : ""} off ${LAYERS.landmarks.name(p)}?\n\nOK: take ${onIt.length > 1 ? "them" : "it"} off. Cancel: keep ${onIt.length > 1 ? "them" : "it"} as photos of its own.`)) {
            photos = photos.filter(x => !onIt.includes(x));
        }
        setHidden(p, hiddenOf(p).filter(x => photos.includes(x)));
    }
    p.Cameras = cams.length ? cams.join(",") : null;
    setLandmarkPhotos(p, photos);
    changed("landmarks");
    record(true);
    renderForm();
    refreshPanel();
}

form.addEventListener("change", function (e) {
    if (e.target.dataset && e.target.dataset.camera) toggleCamera(Number(e.target.dataset.camera), e.target.checked);
});
form.addEventListener("click", function (e) {
    const b = e.target.closest("[data-cams]");
    if (!b || !selected || selected.key !== "landmarks") return;
    e.preventDefault();
    const p = data.landmarks.byId.get(selected.id).properties;
    const act = b.dataset.cams;
    if (act === "all") { camerasShowAll = !camerasShowAll; renderForm(); return; }
    if (act === "pick") {
        if (cameraPicking) endCameraPick();
        else {
            cameraPicking = true;
            map.getContainer().classList.add("edit-picking-cameras");
            clearHover();
            setNote(isLayerShown("photospots") ? "Click cameras on the map to tick or untick them for this landmark. Done picking (or Esc) when finished."
                : "Turn on Photos in the settings panel to see the cameras, then click them to tick or untick them.");
        }
        renderForm();
        return;
    }
    const photos = layerPhotos("landmarks", p);
    const missing = [...fromCameras(p)].filter(x => !photos.includes(x));
    if (act === "add") setLandmarkPhotos(p, photos.concat(missing));
    changed("landmarks");
    record(true);
    renderForm();
    refreshPanel();
});

// Picking cameras on the map
let cameraPicking = false;
function endCameraPick() {
    if (!cameraPicking) return;
    cameraPicking = false;
    map.getContainer().classList.remove("edit-picking-cameras");
    clearHover();
    setNote("");
}

// The links on the map while a landmark is being edited: a line to each of
// its cameras; pointing at one in the list: it ringed, with a line to it
const cameraLinks = L.layerGroup().addTo(map);
const cameraHint = L.layerGroup().addTo(map);
function clearCameraLinks() {
    cameraLinks.clearLayers();
    cameraHint.clearLayers();
}
function drawCameraLinks() {
    cameraLinks.clearLayers();
    if (!selected || selected.key !== "landmarks" || !data.photospots) return;
    const f = data.landmarks.byId.get(selected.id);
    landmarkCameras(f.properties).forEach(function (id) {
        L.polyline([pointLatLng(f), pointLatLng(data.photospots.byId.get(id))], { color: "#00E25B", weight: 2, dashArray: "4 6", interactive: false }).addTo(cameraLinks);
    });
}
form.addEventListener("mouseover", function (e) {
    const row = e.target.closest("[data-cam]");
    cameraHint.clearLayers();
    if (!row || !selected || selected.key !== "landmarks") return;
    const cam = data.photospots.byId.get(Number(row.dataset.cam));
    if (!cam) return;
    const here = pointLatLng(data.landmarks.byId.get(selected.id)), at = pointLatLng(cam);
    L.polyline([here, at], { color: "#FF8F00", weight: 3, dashArray: "6 6", interactive: false }).addTo(cameraHint);
    L.circleMarker(at, { radius: 22, color: "#FF8F00", weight: 3, fill: false, interactive: false, className: "edit-cam-ring" }).addTo(cameraHint);
});
form.addEventListener("mouseleave", () => cameraHint.clearLayers());

// A camera let go: its landmarks get its new photos (at the end), and are
// offered to lose the ones taken off it. Returns the offer to go to its
// landmark to put the new ones in order (to run once it's let go), or null.
function syncCamera(id, before) {
    if (!data.landmarks || !before) return null;
    const after = cameraPhotos(id);
    const added = after.filter(x => !before.includes(x)), removed = before.filter(x => !after.includes(x));
    if (!added.length && !removed.length) return null;
    const linked = data.landmarks.features.filter(f => !data.landmarks.removed.has(f.properties.id) && landmarkCameras(f.properties).includes(id));
    if (!linked.length) return null;
    const gotNew = [], loseOld = [];
    linked.forEach(function (f) {
        const p = f.properties, photos = layerPhotos("landmarks", p);
        const add = added.filter(x => !photos.includes(x));
        if (add.length) { setLandmarkPhotos(p, photos.concat(add)); gotNew.push(f); }
        const others = new Set(landmarkCameras(p).filter(c => c !== id).flatMap(cameraPhotos));
        const lose = removed.filter(x => photos.includes(x) && !others.has(x));
        if (lose.length) loseOld.push({ f: f, lose: lose });
    });
    const names = list => list.map(f => LAYERS.landmarks.name(f.properties)).join(", ");
    if (loseOld.length) {
        const n = new Set(loseOld.flatMap(x => x.lose)).size;
        if (confirm(`You took ${n} photo${n > 1 ? "s" : ""} off this camera. Take ${n > 1 ? "them" : "it"} off ${names(loseOld.map(x => x.f))} too?\n\nOK: yes. Cancel: keep ${n > 1 ? "them" : "it"} there.`)) {
            loseOld.forEach(function (x) {
                const p = x.f.properties;
                setLandmarkPhotos(p, layerPhotos("landmarks", p).filter(y => !x.lose.includes(y)));
                setHidden(p, hiddenOf(p).filter(y => !x.lose.includes(y)));
            });
        }
    }
    if (gotNew.length || loseOld.length) { changed("landmarks"); redraw("landmarks"); }
    if (!gotNew.length) return null;
    return function () {
        if (!confirm(`${added.length} new photo${added.length > 1 ? "s" : ""} from this camera ${added.length > 1 ? "were" : "was"} added to the end of ${names(gotNew)}'s photos.\n\nGo to ${LAYERS.landmarks.name(gotNew[0].properties)} now to put ${added.length > 1 ? "them" : "it"} in order?`)) return;
        setActive("landmarks");
        select("landmarks", gotNew[0].properties.id, true);   // Its photos panel opens with it
    };
}

// ---------- Then & Now ----------
// A photo's ◐ button opens its Then & Now pair (photopairs.js): two extra
// photos of the same view, years apart, named after it with -Then and -Now,
// in the same folder, and optionally a third between them (-Then2). Each
// picture's year is its label (catalog pairYears: Photo details' Save keeps
// them); Now's is this year when the pair is first saved. The dialog shows the pair as the website does (fading,
// or with a slider: assets/gallery/compare.js), adds or replaces it (each
// photo chosen is saved as a JPEG under its pair name), and makes a GIF of the
// fade to download (gifmaker.js), at the size and timing chosen. The pair
// shows on the website once it's built (its copies made).
const TN_KEY = "hampsteadHistory.edit.thenNow";   // The GIF and timing settings last used

function filePair(folder, file) {
    const pair = pairFor(file, photoFiles[folder] || []);
    if (pair) pair.then2 = pair.more.length ? pair.more[0].file : null;
    return pair;
}
const TN_WHICH = ["then", "then2", "now"];
const TN_TAG = { then: "Then", then2: "Then2", now: "Now" };

let tn = null;   // The open dialog

function tnSettings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(TN_KEY)) || {}; } catch (err) { saved = {}; }
    return Object.assign({ hold: DEFAULT_TIMING.hold, fade: DEFAULT_TIMING.fade, width: 800, fps: 5, dither: false, mode: "fade" }, saved);
}
function saveTnSettings() {
    try { localStorage.setItem(TN_KEY, JSON.stringify(tn.settings)); } catch (err) { /* Not kept */ }
}

function openThenNow(folder, file) {
    if (tn || !file) return;
    const settings = tnSettings();
    const el = document.createElement("div");
    el.className = "edit-sorter edit-tn";
    el.innerHTML = `
        <div class="edit-sorter-bar">
            <b class="edit-sorter-title">Then &amp; Now · ${esc(file.split("/").pop())}</b>
            <span class="edit-tn-modes">
                ${COMPARE_MODES.map(m => `<button type="button" class="edit-tn-mode" data-tn="mode" data-mode="${m}" title="${COMPARE_TITLES[m]}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${COMPARE_ICONS[m]}"/></svg></button>`).join("")}
            </span>
            <span class="edit-sorter-hint"></span>
            <button type="button" class="edit-sorter-done" data-tn="close">Close</button>
        </div>
        <div class="edit-tn-body">
            <div class="edit-tn-view"><p class="edit-tn-empty"></p></div>
            <div class="edit-tn-side">
                <section>
                    <h3>The pair</h3>
                    <p class="edit-tn-note">The same view years apart, the same size and lined up (as for a GIF). Saved beside the photo as
                        <code>${esc(pairNames(file).then.split("/").pop())}</code>, <code>${esc(pairNames(file).then2.split("/").pop())}</code> (optional) and <code>${esc(pairNames(file).now.split("/").pop())}</code>
                        (as JPEGs; a Then with either of the others is enough). A chosen file whose name ends in a year keeps it
                        (<code>…-Then-1889.jpg</code>), and that's its label. They don't show in the gallery themselves.</p>
                    <div class="edit-tn-pick"><span>Then</span><b data-name="then"></b><button type="button" data-tn="choose" data-which="then">Choose…</button></div>
                    <div class="edit-tn-pick"><span>Then2</span><b data-name="then2"></b><button type="button" data-tn="choose" data-which="then2">Choose…</button>
                        <button type="button" data-tn="drop2" title="No Then2: takes it out of this Then &amp; Now (deletes its file)">Remove</button></div>
                    <div class="edit-tn-pick"><span>Now</span><b data-name="now"></b><button type="button" data-tn="choose" data-which="now">Choose…</button></div>
                    <p class="edit-tn-warn" hidden></p>
                    <div class="edit-tn-row"><button type="button" class="edit-tn-primary" data-tn="save" hidden>Save the pair</button>
                        <button type="button" data-tn="revert" hidden>Undo choices</button>
                        <button type="button" class="edit-tn-primary" data-tn="jpeg" hidden title="Make JPEGs of the pair's other files under the pair's names, and delete those files from the website folder">Save as JPEG</button></div>
                </section>
                <section>
                    <h3>Years</h3>
                    <div class="edit-tn-years">
                        <label>Then <input name="year-Then" maxlength="20"></label>
                        <label class="edit-tn-year2">Then2 <input name="year-Then2" maxlength="20"></label>
                        <label>Now <input name="year-Now" maxlength="20"></label>
                    </div>
                    <p class="edit-tn-note edit-tn-years-note"></p>
                </section>
                <section>
                    <h3>Timing</h3>
                    <label>Hold each <input type="number" name="hold" min="0.2" max="20" step="0.1" value="${settings.hold}"> seconds</label>
                    <label>Fade over <input type="number" name="fade" min="0.2" max="20" step="0.1" value="${settings.fade}"> seconds</label>
                    <p class="edit-tn-note">For the preview and the GIF. The website uses ${DEFAULT_TIMING.hold} and ${DEFAULT_TIMING.fade} seconds.</p>
                </section>
                <section>
                    <h3>GIF</h3>
                    <label>Width <select name="width">${[480, 640, 800, 1080, 1280, 0].map(w => `<option value="${w}"${w === settings.width ? " selected" : ""}>${w ? w + " px" : "Full size"}</option>`).join("")}</select></label>
                    <label>Frames a second <select name="fps">${[4, 5, 8, 10].map(f => `<option value="${f}"${f === settings.fps ? " selected" : ""}>${f}</option>`).join("")}</select></label>
                    <label class="edit-tn-check"><input type="checkbox" name="dither"${settings.dither ? " checked" : ""}> Smoother fades (bigger file)</label>
                    <div class="edit-tn-row"><button type="button" class="edit-tn-primary" data-tn="gif">Make GIF</button></div>
                    <p class="edit-tn-gif-status"></p>
                </section>
            </div>
        </div>`;
    document.body.appendChild(el);
    tn = { el: el, folder: folder, file: file, settings: settings, view: null, chosen: {}, urls: [], busy: false, years: catalogPairYears(file) };
    // A new Then & Now: Now is this year (stored when the pair is saved)
    if (!filePair(folder, file) && !PAIR_TAGS.some(k => tn.years[k])) tn.years.Now = String(new Date().getFullYear());
    PAIR_TAGS.forEach(k => { el.querySelector(`[name="year-${k}"]`).value = tn.years[k] || ""; });
    el.addEventListener("click", tnClick);
    el.addEventListener("change", tnChange);
    el.addEventListener("input", tnChange);
    el.addEventListener("keydown", function (e) {
        e.stopPropagation();   // Not the editor's own keys (Delete, Undo...)
        if (e.key === "Escape" && !e.defaultPrevented) closeThenNow();
    });
    tnRefresh();
    el.querySelector('[data-tn="close"]').focus();
}

function closeThenNow() {
    if (!tn) return;
    if (tn.busy) return;   // Saving or making a GIF: wait for it
    if (tn.view) tn.view.destroy();
    tn.urls.forEach(u => URL.revokeObjectURL(u));
    tn.el.remove();
    tn = null;
    if (sorter) { sorterLabels(); sorterAddList(); }   // Its ◐ buttons and Convert, after a pair was saved
}

// What to show: the chosen photos (not saved yet), else the saved pair
async function tnRefresh() {
    const { folder, file } = tn;
    const pair = filePair(folder, file);
    const names = {};
    TN_WHICH.forEach(w => { names[w] = tn.chosen[w] ? tn.chosen[w].name : pair && pair[w] ? pair[w].split("/").pop() : ""; });
    TN_WHICH.forEach(w => { tn.el.querySelector(`[data-name="${w}"]`).textContent = names[w] ? names[w] + (tn.chosen[w] ? " (not saved yet)" : "") : (w === "then2" ? "none (optional)" : "none yet"); });
    tn.el.querySelector('[data-tn="drop2"]').hidden = !names.then2;
    const pending = Boolean(tn.chosen.then || tn.chosen.then2 || tn.chosen.now);
    // A Then and one more (Then2 or Now)
    tn.el.querySelector('[data-tn="save"]').hidden = !(pending && names.then && (names.then2 || names.now));
    tn.el.querySelector('[data-tn="revert"]').hidden = !pending;
    // A saved pair that isn't all JPEG (a PNG put in the folder by hand, say)
    const notJpeg = pair && !pending && photosDir ? TN_WHICH.filter(w => pair[w] && !/\.jpe?g$/i.test(pair[w])) : [];
    const jpeg = tn.el.querySelector('[data-tn="jpeg"]');
    jpeg.hidden = !notJpeg.length;
    jpeg.textContent = notJpeg.length > 1 ? "Save them as JPEG" : `Save ${TN_TAG[notJpeg[0]] || ""} as JPEG`;
    // The years: what each label will say
    const photoYear = photoDetails(file).year;
    tn.inNames = {};
    TN_WHICH.forEach(w => { const y = yearInName(names[w]); if (y) tn.inNames[TN_TAG[w]] = y; });
    tn.el.querySelector('[name="year-Then"]').placeholder = tn.inNames.Then || photoYear || "Then";
    tn.el.querySelector('[name="year-Then2"]').placeholder = tn.inNames.Then2 || "Then2";
    tn.el.querySelector('[name="year-Now"]').placeholder = tn.inNames.Now || "Now";
    tn.el.querySelector(".edit-tn-year2").hidden = !names.then2;
    tn.el.querySelector(".edit-tn-years-note").textContent = "The pictures' labels. A blank one uses the year its file's name ends in" +
        (photoYear ? `, and a blank Then otherwise the photo's own year (${photoYear}). ` : ", and a blank Then otherwise the photo's own year (it has none yet). ") +
        "With no year anywhere, they're Then, Then2 and Now. Kept with the photo details (the editor's Save).";
    tn.el.querySelectorAll('[data-tn="choose"]').forEach(b => { b.disabled = !photosDir; b.title = photosDir ? "" : "Choose the website's top folder first (Use folder…)"; });

    // The pictures: chosen files, the folder's files, or the website's copies
    const src = {};
    for (const w of TN_WHICH) {
        if (tn.chosen[w]) src[w] = tnUrl(tn.chosen[w]);
        else if (pair && pair[w]) src[w] = await tnPairUrl(folder, pair[w]);
    }
    if (!tn) return;
    const view = tn.el.querySelector(".edit-tn-view");
    const empty = view.querySelector(".edit-tn-empty");
    if (tn.view) { tn.view.destroy(); tn.view = null; }
    const ready = src.then && src.now;
    empty.hidden = Boolean(ready);
    empty.textContent = ready ? "" : (photosDir ? "Choose a Then photo and a Now photo for this one (right)." :
        "This photo has no pair yet. To add one, choose the website's top folder first (Use folder… in the editor).");
    tn.el.querySelectorAll(".edit-tn-mode").forEach(b => { b.disabled = !ready; });
    tn.el.querySelector('[data-tn="gif"]').disabled = !ready;
    if (!ready) return;
    const which = TN_WHICH.filter(w => src[w]);
    const sizes = await Promise.all(which.map(w => imageSize(src[w])));
    if (!tn) return;
    const warn = tn.el.querySelector(".edit-tn-warn");
    const shape = s => s ? s.w / s.h : 0;
    const differ = sizes[0] && sizes.some(s => s && Math.abs(shape(s) - shape(sizes[0])) > 0.01);
    warn.hidden = !differ;
    if (differ) warn.textContent = `They aren't all the same shape (${which.map((w, i) => `${TN_TAG[w]} ${sizes[i] ? sizes[i].w + "×" + sizes[i].h : "?"}`).join(", ")}): ` +
        "the others are stretched to Then's shape. Crop them to the same size for a clean fade.";
    const frames = which.map(w => ({ src: src[w], label: pairLabelOf(pairYearsOf(tn.years, tn.inNames), photoYear, TN_TAG[w]) }));
    tn.view = mountCompare(view, { frames: frames, then: src.then, now: src.now, width: sizes[0] && sizes[0].w, height: sizes[0] && sizes[0].h,
        mode: tn.settings.mode, hold: tn.settings.hold, fade: tn.settings.fade });
    tnMarkModes();
}

function tnUrl(blob) {
    const u = URL.createObjectURL(blob);
    tn.urls.push(u);
    return u;
}

// A saved pair photo: the folder's file (a good-sized copy of it), else the website's
async function tnPairUrl(folder, name) {
    if (photosDir) {
        const url = await photoThumb(folder, name, 1800);
        if (url) return url;
    }
    const u = layerPhotoUrlsFor(folder, name);
    return u.screen;
}

function layerPhotoUrlsFor(folder, file) {
    const key = Object.keys(LAYERS).find(k => LAYERS[k].photoFolder === folder);
    return key ? layerPhotoUrls(key, file) : { screen: "", original: "" };
}

function imageSize(url) {
    return new Promise(function (resolve) {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve(null);
        img.src = url;
    });
}

function tnMarkModes() {
    tn.el.querySelectorAll(".edit-tn-mode").forEach(b => b.classList.toggle("on", Boolean(tn.view && tn.view.mode === b.dataset.mode)));
    const m = tn.view && tn.view.mode;
    tn.el.querySelector(".edit-sorter-hint").textContent = m === "fade" ? "Click the picture to pause (the GIF is this one)" :
        m === "vertical" || m === "horizontal" ? "Drag across the picture to move the slider" : "";
}

async function tnClick(e) {
    const btn = e.target.closest("[data-tn]");
    if (!btn || !tn || btn.disabled) return;
    const act = btn.dataset.tn;
    if (act === "close") closeThenNow();
    if (act === "mode" && tn.view) {
        tn.view.setMode(btn.dataset.mode);
        tn.settings.mode = btn.dataset.mode;
        saveTnSettings();
        tnMarkModes();
    }
    if (act === "choose") {
        try {
            let dir;
            try { dir = photosDir ? await photoDir(tn.folder) : undefined; } catch (err) { dir = undefined; }
            const handles = await openPhotoPicker({
                id: "hampsteadHistoryPhotos",
                types: [{ description: "Photos", accept: { "image/*": [".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".gif"] } }]
            }, dir);
            if (handles) {
                tn.chosen[btn.dataset.which] = await handles[0].getFile();
                tnRefresh();
            }
        } catch (err) { /* Couldn't read it */ }
    }
    if (act === "revert") { tn.chosen = {}; tnRefresh(); }
    if (act === "drop2") tnDropThen2();
    if (act === "save") tnSave();
    if (act === "jpeg") tnToJpeg();
    if (act === "gif") tnGif();
}

function tnChange(e) {
    if (!tn) return;
    const t = e.target;
    if (t.name === "hold" || t.name === "fade") {
        const v = Number(t.value);
        if (!(v > 0)) return;
        tn.settings[t.name] = v;
        if (tn.view && e.type === "change") tn.view.setTiming({ hold: tn.settings.hold, fade: tn.settings.fade });
    }
    if (t.name && t.name.startsWith("year-")) {
        tn.years[t.name.slice(5)] = t.value.trim();
        if (e.type === "change") {
            // Stored once there's a pair (a new one's are stored when it's saved)
            if (filePair(tn.folder, tn.file)) setCatalogPairYears(tn.file, tn.years);
            tnRefresh();
        }
        return;
    }
    if (t.name === "width" || t.name === "fps") tn.settings[t.name] = Number(t.value);
    if (t.name === "dither") tn.settings.dither = t.checked;
    saveTnSettings();
}

// The chosen photos, saved beside the photo under their pair names (as JPEGs)
async function tnSave() {
    const { folder, file } = tn;
    const old = filePair(folder, file);
    // A year in a chosen file's name goes in its new name (else the one replaced keeps its year)
    const years = {};
    TN_WHICH.forEach(w => { years[w] = tn.chosen[w] ? yearInName(tn.chosen[w].name) || (old && old.years[TN_TAG[w]]) || "" : ""; });
    const names = pairNames(file, years);
    const parts = file.split("/");
    tn.busy = true;
    const status = tn.el.querySelector(".edit-tn-warn");
    try {
        let dir = await photoDir(folder);
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
        for (const w of TN_WHICH) {
            const chosen = tn.chosen[w];
            if (!chosen) continue;
            const target = names[w].split("/").pop();
            const blob = /^image\/jpeg$/i.test(chosen.type) ? chosen : await toJpeg(chosen);
            const out = await (await dir.getFileHandle(target, { create: true })).createWritable();
            await out.write(blob);
            await out.close();
            // A pair photo saved before under another name (e.g. a PNG): this one replaces it
            if (old && old[w] && old[w].split("/").pop() !== target) await dir.removeEntry(old[w].split("/").pop()).catch(() => {});
        }
        tn.chosen = {};
        // A new pair: Now's year is this year (unless set), and the years are kept
        if (!old) {
            if (!tn.years.Now && !years.now) tn.years.Now = String(new Date().getFullYear());
            setCatalogPairYears(file, tn.years);
            tn.el.querySelector('[name="year-Now"]').value = tn.years.Now;
        }
        await loadPhotoFiles();
        if (selected) renderForm();
        setNote(`Saved the Then & Now pair for ${file.split("/").pop()}. It shows on the website once it's built.`);
    } catch (err) {
        console.error(err);
        status.hidden = false;
        status.textContent = `Couldn't save the pair: ${err.message}`;
    }
    tn.busy = false;
    if (tn) tnRefresh();
}

// No Then2: a chosen one forgotten, a saved one's file deleted (after asking)
async function tnDropThen2() {
    if (tn.chosen.then2) { delete tn.chosen.then2; tnRefresh(); return; }
    const pair = filePair(tn.folder, tn.file);
    if (!pair || !pair.then2) return;
    const name = pair.then2.split("/").pop();
    if (!confirm(`Take Then2 out of this Then & Now?\n\nThis deletes ${name} from the website folder.`)) return;
    try {
        let dir = await photoDir(tn.folder);
        for (const part of pair.then2.split("/").slice(0, -1)) dir = await dir.getDirectoryHandle(part);
        await dir.removeEntry(name);
        if (tn.years.Then2) { delete tn.years.Then2; tn.el.querySelector('[name="year-Then2"]').value = ""; setCatalogPairYears(tn.file, tn.years); }
        await loadPhotoFiles();
        setNote(`Deleted ${name}.`);
    } catch (err) {
        setNote(`Couldn't delete ${name}: ${err.message}`, true);
    }
    if (tn) tnRefresh();
}

// The saved pair's non-JPEG files, saved again as JPEGs under the pair's names
// (tnSave deletes the old files)
async function tnToJpeg() {
    const pair = filePair(tn.folder, tn.file);
    if (!pair) return;
    try {
        for (const w of TN_WHICH) {
            if (pair[w] && !/\.jpe?g$/i.test(pair[w])) tn.chosen[w] = await (await photoFileHandle(tn.folder, pair[w])).getFile();
        }
    } catch (err) {
        tn.chosen = {};
        setNote(`Couldn't read the pair's files: ${err.message}`, true);
        return;
    }
    await tnSave();
}

async function toJpeg(file) {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error("too big for the browser to convert");
    return blob;
}

// The GIF: from the full-size photos (the folder's, or the website's originals)
async function tnGif() {
    const { folder, file, settings } = tn;
    const status = tn.el.querySelector(".edit-tn-gif-status");
    const button = tn.el.querySelector('[data-tn="gif"]');
    const pair = filePair(folder, file);
    tn.busy = true;
    button.disabled = true;
    status.textContent = "Reading the photos…";
    try {
        const sources = {};
        for (const w of TN_WHICH) {
            if (tn.chosen[w]) sources[w] = tn.chosen[w];
            else if (!pair || !pair[w]) continue;   // No Then2
            else if (photosDir) sources[w] = await (await photoFileHandle(folder, pair[w])).getFile();
            else sources[w] = await (await fetch(layerPhotoUrlsFor(folder, pair[w]).original)).blob();
        }
        const bitmaps = [];
        for (const w of TN_WHICH) if (sources[w]) bitmaps.push(await createImageBitmap(sources[w]));
        const thenBitmap = bitmaps[0];
        const width = settings.width && settings.width < thenBitmap.width ? settings.width : thenBitmap.width;
        const height = Math.round(width * thenBitmap.height / thenBitmap.width);
        const pixels = function (bitmap) {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(bitmap, 0, 0, width, height);
            return ctx.getImageData(0, 0, width, height);
        };
        const images = bitmaps.map(pixels);
        bitmaps.forEach(b => b.close());
        const blob = await makeFadeGif(images, {
            width: width, height: height, hold: settings.hold, fade: settings.fade, fps: settings.fps, dither: settings.dither,
            onProgress: f => { status.textContent = `Making the GIF… ${Math.round(f * 100)}%`; }
        });
        if (!tn) return;
        const name = file.split("/").pop().replace(/\.[^.]+$/, "") + "-ThenAndNow.gif";
        const url = tnUrl(blob);
        status.innerHTML = `${width}×${height}, ${(blob.size / 1e6).toFixed(1)} MB. <a href="${url}" download="${esc(name)}">Download ${esc(name)}</a>` +
            (blob.size > 8e6 ? `<br><span class="edit-tn-warn-inline">Large for Facebook: try a smaller width or fewer frames a second.</span>` : "");
        status.querySelector("a").click();
    } catch (err) {
        console.error(err);
        status.textContent = `Couldn't make the GIF: ${err.message}`;
    }
    tn.busy = false;
    if (tn) button.disabled = false;
}

// ---------- Photos panel ----------
// While a feature with photos is being edited, its photos sit in a panel down
// the right-hand side of the map (as the gallery docks there), in a grid as
// large as the Size slider says, to drag into order (left to right, then
// down). The star picks the tooltip's photo; ◐ its Then & Now; ✕ takes one off
// (the file stays) or, on a landmark, 👁 hides a camera's photo; the bar adds
// more (from the folder's list, or Browse…, which copies in photos from
// elsewhere); a click on a photo shows it as large as the page allows (arrow
// keys for the next one, Esc back). Every change counts at once, as in the
// form's photo list (they follow each other); Undo takes it back. Its left edge
// drags to make it wider or narrower (remembered).
const SORTER_SIZE_KEY = "hampsteadHistory.edit.sorterSize";
const DOCK_WIDTH_KEY = "hampsteadHistory.edit.photoDockWidth";
const DOCK_FLOAT_KEY = "hampsteadHistory.edit.photoDockFloat";   // "1": over the whole page instead
const DOCK_ICONS = {   // As the gallery's (assets/gallery/gallery.js)
    dock: "M3 4h18v16H3zm2 2v12h8V6zm10 0v12h4V6z",
    float: "M19 7h-8v6h8zm2-4H3a2 2 0 0 0-2 2v14c0 1.1.9 1.98 2 1.98h18c1.1 0 2-.88 2-1.98V5a2 2 0 0 0-2-2zm0 16.01H3V4.98h18z"
};
let sorter = null;

function dockWidth(px) {
    const w = Math.round(Math.max(260, Math.min(px, window.innerWidth - 480)));
    document.documentElement.style.setProperty("--gallery-dock", w + "px");
    return w;
}

// Opened, refreshed or closed to suit what's being edited (after the form is drawn)
function syncPhotoDock() {
    const key = selected && selected.key;
    if (!key || !LAYERS[key].photoFolder || !data[key] || !data[key].byId.get(selected.id)) { closePhotoDock(); return; }
    const p = data[key].byId.get(selected.id).properties;
    if (sorter && (sorter.key !== key || sorter.id !== selected.id)) closePhotoDock();
    if (!sorter) { openPhotoDock(); return; }
    if (sorter.drag) return;
    sorter.el.querySelector(".edit-sorter-title").textContent = LAYERS[key].name(p) || "Photos";
    const photos = layerPhotos(key, p);
    sorter.star = p.Photo && photos.includes(p.Photo) ? p.Photo : photos[0];
    if (sorterOrder().join("\n") !== photos.join("\n")) {   // Changed in the form (or Undo): its tiles again
        sorter.grid.innerHTML = photos.map(file => sorterTileHtml(key, LAYERS[key].photoFolder, file)).join("");
        fillLocalPhotos(sorter.el);
    }
    sorterLabels();
    sorterAddList();
}

function openPhotoDock() {
    const { key, id } = selected;
    const folder = LAYERS[key].photoFolder;
    const p = data[key].byId.get(id).properties;
    const photos = layerPhotos(key, p);
    let size = Number(localStorage.getItem(SORTER_SIZE_KEY)) || 200;
    const el = document.createElement("div");
    el.className = "edit-sorter edit-photo-dock";
    el.innerHTML = `
        <div class="edit-dock-resize" title="Drag to make the panel wider or narrower"></div>
        <div class="edit-sorter-bar">
            <b class="edit-sorter-title">${esc(LAYERS[key].name(p) || "Photos")}</b>
            <button type="button" class="edit-dock-toggle" data-sorter="place"></button>
            <label class="edit-sorter-size" title="Photo size">Size <input type="range" min="120" max="560" step="20" value="${size}"></label>
            <span class="edit-sorter-add">
                <select data-sorter-add></select>
                ${"showOpenFilePicker" in window ? `<button type="button" data-sorter="browse"${photosDir ? "" : ` disabled title="Choose the website's top folder first (Use folder…)"`}>Browse…</button>` : ""}
            </span>
            <button type="button" data-sorter="convert" hidden title="Make a JPEG of each PNG here (the photos and their Then &amp; Now pairs), delete the PNGs from the website folder, and use the JPEGs instead"></button>
            <span class="edit-sorter-hint">Drag to reorder · ☆ tooltip photo · ◐ Then &amp; Now · ✕ take off · click to see larger</span>
        </div>
        <div class="edit-sorter-grid">${photos.map(file => sorterTileHtml(key, folder, file)).join("")}</div>
        <p class="edit-sorter-empty" hidden>No photos yet: add some from the list or Browse… above.</p>
        <div class="edit-sorter-view" hidden><img alt=""><div class="edit-sorter-view-name"></div></div>`;
    document.body.appendChild(el);
    sorter = {
        el: el, key: key, id: id,
        star: p.Photo && photos.includes(p.Photo) ? p.Photo : photos[0],
        grid: el.querySelector(".edit-sorter-grid"),
        view: el.querySelector(".edit-sorter-view"),
        viewing: -1, drag: null
    };
    el.style.setProperty("--tile", size + "px");
    el.querySelector(".edit-sorter-size input").addEventListener("input", function (e) {
        size = Number(e.target.value);
        el.style.setProperty("--tile", size + "px");
        try { localStorage.setItem(SORTER_SIZE_KEY, String(size)); } catch (err) { /* Not kept */ }
    });
    el.addEventListener("click", sorterClick);
    el.querySelector("[data-sorter-add]").addEventListener("change", function (e) {
        if (e.target.value) sorterAdd([e.target.value]);
    });
    // Its width: dragged by its left edge
    dockWidth(Number(localStorage.getItem(DOCK_WIDTH_KEY)) || 440);
    const handle = el.querySelector(".edit-dock-resize");
    handle.addEventListener("pointerdown", function (e) {
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        const move = ev => { dockWidth(window.innerWidth - ev.clientX); map.invalidateSize(); };
        const up = function () {
            handle.removeEventListener("pointermove", move);
            handle.removeEventListener("pointerup", up);
            const w = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--gallery-dock"), 10);
            try { localStorage.setItem(DOCK_WIDTH_KEY, String(w)); } catch (err) { /* Not kept */ }
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
    });
    placePhotoDock();
    sorter.grid.addEventListener("pointerdown", sorterDown);
    sorter.grid.addEventListener("pointermove", sorterMove);
    sorter.grid.addEventListener("pointerup", sorterUp);
    sorter.grid.addEventListener("pointercancel", sorterUp);
    sorterLabels();
    sorterAddList();
    fillLocalPhotos(el);
}

// Docked beside the map, or over the whole page (its button; remembered)
function placePhotoDock() {
    let float = false;
    try { float = localStorage.getItem(DOCK_FLOAT_KEY) === "1"; } catch (err) { /* Docked */ }
    sorter.el.classList.toggle("edit-photo-dock", !float);
    sorter.el.classList.toggle("edit-photo-float", float);
    document.body.classList.toggle("gallery-docked", !float);
    document.body.classList.toggle("edit-photos-docked", !float);
    if (float) document.documentElement.style.setProperty("--gallery-dock", "0px");
    else dockWidth(Number(localStorage.getItem(DOCK_WIDTH_KEY)) || 440);
    const btn = sorter.el.querySelector(".edit-dock-toggle");
    btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${float ? DOCK_ICONS.dock : DOCK_ICONS.float}"/></svg>`;
    btn.title = float ? "Dock beside the map" : "Float over the page";
    btn.setAttribute("aria-label", btn.title);
    map.invalidateSize();
}

function closePhotoDock() {
    if (!sorter) return;
    sorter.el.remove();
    sorter = null;
    document.body.classList.remove("gallery-docked", "edit-photos-docked");
    document.documentElement.style.setProperty("--gallery-dock", "0px");
    map.invalidateSize();
}

// The panel's order and star, for the feature (the form follows)
function sorterCommit() {
    if (!sorter || !selected || selected.key !== sorter.key || selected.id !== sorter.id) return;
    const p = data[sorter.key].byId.get(sorter.id).properties;
    const before = layerPhotos(sorter.key, p);
    const oldStar = p.Photo && before.includes(p.Photo) ? p.Photo : before[0];
    const after = sorterOrder();
    if (after.join("\n") === before.join("\n") && sorter.star === oldStar) return;
    setPhotos(after, sorter.star);
}

// A tile's picture: the photo, or its Then & Now fading through its pictures
// as on the site (markers.css .pair-fade); redrawn when that changes
function sorterPicture(tile, folder, file, pair) {
    const seq = pair ? [pair.then].concat(pair.more.map(m => m.file), pair.now ? [pair.now] : []) : [file];
    const sig = seq.join("|");
    if (tile.dataset.pics === sig) return;
    tile.dataset.pics = sig;
    const img = (f, cls) => `<img ${photoSrc(sorter.key, f, 800, "screen")}${cls ? ` class="${cls}"` : ""} data-folder="${esc(folder)}" data-file="${esc(f)}" alt="" draggable="false">`;
    tile.querySelector(".edit-sorter-pic").innerHTML = !pair ? img(file)
        : `<span class="pair-fade${seq.length > 2 ? " pair-fade-3" : ""}">${img(seq[seq.length - 1])}` +
          (seq.length > 2 ? img(seq[1], "pair-fade-then2") : "") + img(seq[0], "pair-fade-then") + "</span>";
    fillLocalPhotos(tile);
}

function sorterTileHtml(key, folder, file) {
    return `
        <div class="edit-sorter-tile" data-file="${esc(file)}" data-pics="${esc(file)}">
            <div class="edit-sorter-pic"><img ${photoSrc(key, file, 800, "screen")} data-folder="${esc(folder)}" data-file="${esc(file)}" alt="" draggable="false"></div>
            <div class="edit-sorter-foot">
                <span class="edit-sorter-num"></span>
                <span class="edit-sorter-name" title="${esc(file)}">${esc(folder === "photos" ? photoTitle(file) : file.split("/").pop())}</span>
                ${folder === "photos" ? `<button type="button" class="edit-sorter-info" data-sorter="info" title="Its title, year, source…">ⓘ</button>` : ""}
                <button type="button" class="edit-sorter-tn" data-sorter="tn"></button>
                <button type="button" class="edit-sorter-star" data-sorter="star"></button>
                <button type="button" class="edit-sorter-remove" data-sorter="remove" title="Take this one off (the file stays in the folder)">✕</button>
            </div>
        </div>`;
}

// The bar's list: the folder's photos not shown here (pairs aren't photos of their own)
function sorterAddList() {
    const folder = LAYERS[sorter.key].photoFolder;
    const order = sorterOrder();
    const others = (photoFiles[folder] || []).filter(f => !order.includes(f) && !isPairPhoto(f));
    sorter.el.querySelector("[data-sorter-add]").innerHTML =
        `<option value="">${others.length ? "Add a photo…" : "No other photos in the folder"}</option>` + photoOptions(others);
    sorter.el.querySelector(".edit-sorter-empty").hidden = order.length > 0;
}

// Convert: the PNGs here (and in their pairs) to JPEG (convertPngs renames them
// in the features too, this one included)
async function sorterConvert() {
    const folder = LAYERS[sorter.key].photoFolder;
    const pngs = pngsOf(folder, sorterOrder());
    if (!pngs.length || !confirm(`Convert ${pngs.length} PNG${pngs.length > 1 ? "s" : ""} to JPEG?\n\n` +
        `A high-quality JPEG is made of each in the same folder, the PNG${pngs.length > 1 ? "s are" : " is"} deleted from the website folder (keep your originals elsewhere), and every feature showing ${pngs.length > 1 ? "them" : "it"} uses the JPEG instead (unsaved changes until you Save).`)) return;
    await convertPngs(folder, pngs);
    if (!sorter) return;
    renderForm();   // The panel follows (syncPhotoDock)
}

// Photos added at the end (PNGs offered for converting first, as in the form)
async function sorterAdd(files) {
    const folder = LAYERS[sorter.key].photoFolder;
    let names = files.filter(f => !sorterOrder().includes(f));
    names = await offerConversion(folder, names, sorterOrder());
    if (!sorter) return;
    const order = sorterOrder();
    names = names.filter(f => !order.includes(f));
    if (!names.length) { sorterAddList(); return; }
    if (!sorter.star) sorter.star = names[0];
    const grid = sorter.grid;
    names.forEach(function (file) {
        grid.insertAdjacentHTML("beforeend", sorterTileHtml(sorter.key, folder, file));
    });
    sorterLabels();             // A Then & Now's fade
    fillLocalPhotos(grid);      // Photos not on the site yet: the editor's own copies
    sorterCommit();
    const last = grid.lastElementChild;
    if (last) last.scrollIntoView({ block: "nearest" });
}

function sorterOrder() {
    return [...sorter.grid.querySelectorAll(".edit-sorter-tile")].map(t => t.dataset.file);
}

// Their numbers, stars, Then & Now buttons and (a landmark's camera photos) eyes,
// and the Convert button
function sorterLabels() {
    const folder = LAYERS[sorter.key].photoFolder;
    const convert = sorter.el.querySelector('[data-sorter="convert"]');
    const pngs = photosDir ? pngsOf(folder, sorterOrder()) : [];
    convert.hidden = !pngs.length;
    convert.textContent = convertLabel(pngs.length);
    const p = data[sorter.key].byId.get(sorter.id).properties;
    const landmark = sorter.key === "landmarks";
    const cams = landmark ? fromCameras(p) : new Set();
    const hidden = landmark ? hiddenOf(p) : [];
    sorter.grid.querySelectorAll(".edit-sorter-tile").forEach(function (tile, i) {
        const file = tile.dataset.file;
        const pair = filePair(folder, file);
        sorterPicture(tile, folder, file, pair);
        const tnButton = tile.querySelector(".edit-sorter-tn");
        tnButton.textContent = "◐";
        tnButton.classList.toggle("on", Boolean(pair));
        tnButton.title = pair ? "Then & Now: this photo has a pair (see it, replace it, make a GIF)" : "Then & Now: add a pair of photos for this one";
        const on = file === sorter.star;
        if (folder === "photos") tile.querySelector(".edit-sorter-name").textContent = photoTitle(file);
        tile.querySelector(".edit-sorter-num").textContent = (cams.has(file) ? "📷 " : "") + (i + 1);
        const star = tile.querySelector(".edit-sorter-star");
        star.textContent = on ? "★" : "☆";
        star.classList.toggle("on", on);
        star.title = on ? "Shown in the tooltip" : "Show this one in the tooltip";
        // A landmark: every photo can be hidden on the site; a camera's can't be taken off
        const remove = tile.querySelector(".edit-sorter-remove");
        let eye = tile.querySelector(".edit-sorter-eye");
        if (landmark && !eye) {
            remove.insertAdjacentHTML("beforebegin", `<button type="button" class="edit-sorter-eye" data-sorter="eye"></button>`);
            eye = tile.querySelector(".edit-sorter-eye");
        }
        if (eye) {
            const off = hidden.includes(file);
            eye.textContent = "👁";
            eye.classList.toggle("off", off);
            eye.title = off ? "Hidden on the website: show it" : "Hide it on the website (it stays here)";
            tile.classList.toggle("hidden-photo", off);
        }
        remove.hidden = cams.has(file);
    });
}

function sorterClick(e) {
    const btn = e.target.closest("[data-sorter]");
    if (btn && btn.dataset.sorter === "place") {
        const float = !sorter.el.classList.contains("edit-photo-float");
        try { localStorage.setItem(DOCK_FLOAT_KEY, float ? "1" : "0"); } catch (err) { /* Just for now */ }
        placePhotoDock();
        return;
    }
    if (btn && btn.dataset.sorter === "tn") {
        openThenNow(LAYERS[sorter.key].photoFolder, btn.closest(".edit-sorter-tile").dataset.file);
        return;
    }
    if (btn && btn.dataset.sorter === "convert") { sorterConvert(); return; }
    if (btn && btn.dataset.sorter === "info") { openCatalogEditor(btn.closest(".edit-sorter-tile").dataset.file); return; }
    if (btn && btn.dataset.sorter === "remove") {
        const tile = btn.closest(".edit-sorter-tile");
        tile.remove();
        if (sorter.star === tile.dataset.file) sorter.star = sorterOrder()[0];
        sorterCommit();
        return;
    }
    if (btn && btn.dataset.sorter === "eye") {
        const file = btn.closest(".edit-sorter-tile").dataset.file;
        const p = data[sorter.key].byId.get(sorter.id).properties;
        const hidden = hiddenOf(p);
        setHidden(p, hidden.includes(file) ? hidden.filter(f => f !== file) : hidden.concat(file));
        changed(sorter.key);
        record(true);
        renderForm();
        refreshPanel();
        return;
    }
    if (btn && btn.dataset.sorter === "browse") {
        const folder = LAYERS[sorter.key].photoFolder;
        pickPhotoFiles(folder).then(function (found) {
            if (!found || !sorter) return;
            pickedNote(folder, found);
            sorterAdd(found.picked);
        });
        return;
    }
    if (btn && btn.dataset.sorter === "star") {
        sorter.star = btn.closest(".edit-sorter-tile").dataset.file;
        sorterCommit();
        return;
    }
    if (e.target.closest(".edit-sorter-view")) showSorterPhoto(-1);
}

// A tile is dragged among the others; a tile let go where it was picked up
// (a click) is shown larger
function sorterDown(e) {
    const tile = e.target.closest(".edit-sorter-tile");
    if (!tile || e.button !== 0 || e.target.closest("button")) return;
    e.preventDefault();
    tile.setPointerCapture(e.pointerId);
    sorter.drag = { tile: tile, x: e.clientX, y: e.clientY, moved: false };
}

function sorterMove(e) {
    const drag = sorter && sorter.drag;
    if (!drag) return;
    if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        drag.moved = true;
        drag.tile.classList.add("dragging");
    }
    // Near the top or bottom: scroll
    const box = sorter.grid.getBoundingClientRect();
    if (e.clientY < box.top + 40) sorter.grid.scrollTop -= 20;
    else if (e.clientY > box.bottom - 40) sorter.grid.scrollTop += 20;
    // Before the tile it's over (its left half) or after it (its right half)
    const over = [...sorter.grid.querySelectorAll(".edit-sorter-tile")].find(function (t) {
        if (t === drag.tile) return false;
        const r = t.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    });
    if (!over) return;
    const r = over.getBoundingClientRect();
    const target = e.clientX < r.left + r.width / 2 ? over : over.nextElementSibling;
    if (target !== drag.tile && drag.tile.nextElementSibling !== target) {
        sorter.grid.insertBefore(drag.tile, target);
        sorterLabels();
    }
}

function sorterUp() {
    const drag = sorter && sorter.drag;
    if (!drag) return;
    sorter.drag = null;
    drag.tile.classList.remove("dragging");
    if (!drag.moved) showSorterPhoto(sorterOrder().indexOf(drag.tile.dataset.file));
    else sorterCommit();
}

// One photo as large as the page allows (i: its place in the order; -1 closes)
function showSorterPhoto(i) {
    const order = sorterOrder();
    sorter.viewing = i;
    sorter.view.hidden = i < 0;
    if (i < 0) return;
    const file = order[i];
    const img = sorter.view.querySelector("img");
    const tileImg = sorter.grid.querySelector(`.edit-sorter-tile[data-file="${CSS.escape(file)}"] img`);
    img.src = tileImg && tileImg.src ? tileImg.src : "";   // The tile's for now
    sorter.view.querySelector(".edit-sorter-view-name").textContent = `${i + 1} of ${order.length} · ${file.split("/").pop()}`;
    const u = layerPhotoUrls(sorter.key, file);
    if (u.width) {
        img.src = u.screen;
    } else {
        photoThumb(LAYERS[sorter.key].photoFolder, file, 1800).then(function (url) {
            if (url && sorter && sorter.viewing === i) img.src = url;
        });
    }
}

// A photo shown large: Esc back, arrows to the next (the editor's own keys otherwise)
window.addEventListener("keydown", function (e) {
    if (!sorter || tn || sorter.viewing < 0) return;   // The Then & Now dialog has its own
    e.stopPropagation();
    const n = sorterOrder().length;
    if (e.key === "Escape") {
        e.preventDefault();
        showSorterPhoto(-1);
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        showSorterPhoto((sorter.viewing + (e.key === "ArrowRight" ? 1 : n - 1)) % n);
    }
}, true);

// Photos: dragged up or down to change their order (the gallery's order). The
// row moves among the others as it's dragged; letting go keeps the new order.
let photoDrag = null;

form.addEventListener("pointerdown", function (e) {
    const row = e.target.closest(".edit-photo");
    if (!row || e.button !== 0 || e.target.closest("button, select, input") || !selected) return;
    e.preventDefault();
    row.setPointerCapture(e.pointerId);
    photoDrag = { row: row, list: row.parentElement, before: photoOrder(row.parentElement) };
    row.classList.add("dragging");
});

form.addEventListener("pointermove", function (e) {
    if (!photoDrag) return;
    const { row, list } = photoDrag;
    const others = [...list.querySelectorAll(".edit-photo")].filter(r => r !== row);
    const next = others.find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
    if (next) {
        if (row.nextElementSibling !== next) list.insertBefore(row, next);
    } else if (others.length && others[others.length - 1].nextElementSibling !== row) {
        others[others.length - 1].after(row);
    }
});

function photoOrder(list) {
    return [...list.querySelectorAll(".edit-photo")].map(r => r.dataset.file);
}

function endPhotoDrag() {
    if (!photoDrag) return;
    const { row, list, before } = photoDrag;
    photoDrag = null;
    row.classList.remove("dragging");
    const after = photoOrder(list);
    if (after.join("\n") === before.join("\n") || !selected) return;
    const p = data[selected.key].byId.get(selected.id).properties;
    setPhotos(after, p.Photo && after.includes(p.Photo) ? p.Photo : after[0]);
}
form.addEventListener("pointerup", endPhotoDrag);
form.addEventListener("pointercancel", endPhotoDrag);

form.addEventListener("change", async function (e) {
    if (!selected || e.target.dataset.photo !== "add" || !e.target.value) return;
    const value = e.target.value;
    const { key, id } = selected;
    const added = await offerConversion(LAYERS[key].photoFolder, [value], layerPhotos(key, data[key].byId.get(id).properties));
    if (!selected || selected.key !== key || selected.id !== id) return;
    const p = data[key].byId.get(id).properties;
    const have = layerPhotos(key, p);
    const photos = have.concat(added.filter(f => !have.includes(f)));
    setPhotos(photos, p.Photo || photos[0]);
});

// A photo whose website copy isn't there: try the file in the website folder
form.addEventListener("error", function (e) {
    if (e.target.tagName === "IMG" && e.target.dataset.file && !e.target.dataset.tried && !e.target.dataset.local) {
        e.target.dataset.tried = "1";
        showLocalPhoto(e.target);
    }
}, true);

// 📅: Last updated set to today
form.addEventListener("click", function (e) {
    const b = e.target.closest("[data-today]");
    if (!b || !selected) return;
    e.preventDefault();
    const input = form.querySelector(`input[name="${b.dataset.today}"]`);
    if (!input) return;
    input.value = today();
    input.dispatchEvent(new Event("input", { bubbles: true }));
});

form.addEventListener("input", function (e) {
    if (!selected) return;
    const field = LAYERS[selected.key].fields.find(f => f.key === e.target.name);
    if (!field) return;
    const props = data[selected.key].byId.get(selected.id).properties;
    props[field.key] = fieldValue(field, e.target);
    if (LAYERS[selected.key].editIcon) selected.layer.setIcon(LAYERS[selected.key].editIcon(props));   // Its type, access...
    if (field.key === "Direction") placeAimHandle();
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
        : cfg.shape === "Point" ? `Click where the new ${cfg.one} goes; Esc cancels.`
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
        if (LAYERS[active].dated) f.properties.Added = today();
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
    if (key === "landmarks" && id in historyEdits) { delete historyEdits[id]; writeLocal(HISTORY_KEY, Object.keys(historyEdits).length ? historyEdits : null); }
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
    historyEdits = {};
    writeLocal(HISTORY_KEY, null);
    discardCatalog();
    Object.keys(LAYERS).forEach(function (key) {
        changedIds(key).forEach(id => revertOne(key, id));
        changed(key);
        redraw(key);
    });
    setNote("All unsaved changes undone.");
}

// ---------- Photo details (catalogedit.js) ----------

const CATALOG_API = {
    readData: async function (name) {
        if (dataDir) {
            try { return await (await (await dataDir.getFileHandle(name)).getFile()).text(); } catch (err) { /* None there yet */ }
        }
        const r = await fetch(new URL(name, SITE_DATA), { cache: "no-store" }).catch(() => null);
        return r && r.ok ? r.text() : null;
    },
    saveDataFile: saveDataFile,
    files: () => photoFiles.photos || [],
    // The original file, full size, in a window of its own: from the folder (so a photo not
    // on the website yet shows too), else the website's copy. The window opens at once (a
    // pop-up blocker allows that) and gets the picture when it's read.
    openFull: async function (path) {
        const win = window.open("about:blank", "_blank");
        let url = new URL("../../assets/images/photos/" + String(path).split("/").map(encodeURIComponent).join("/"), import.meta.url).href;
        if (photosDir) {
            try {
                const file = await (await photoFileHandle("photos", path)).getFile();
                url = URL.createObjectURL(file);
                setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
            } catch (err) { /* Not in the folder: the website's copy */ }
        }
        if (win) win.location.href = url;
        else window.open(url, "_blank");
    },
    imgAttrs: (file, longest, which) => `${photoSrc("landmarks", file, longest, which)} data-folder="photos" data-file="${esc(file)}"`,
    fillImages: root => fillLocalPhotos(root),
    usedBy: function (file) {
        const out = [];
        ["landmarks", "photospots"].forEach(function (key) {
            if (!data[key]) return;
            data[key].features.forEach(function (f) {
                if (data[key].removed.has(f.properties.id)) return;
                if (layerPhotos(key, f.properties).includes(file)) out.push(`${LAYERS[key].name(f.properties)} (${key === "landmarks" ? "landmark" : "camera"})`);
            });
        });
        return out;
    },
    changed: function () {
        refreshPanel();
        if (sorter) sorterLabels();
    },
    references: photoReferences,
    deletePhoto: deletePhotoEverywhere,
    canDelete: () => !!photosDir
};

// ---------- Deleting a photo (Photo details: Delete photo…) ----------
// What shows a photo: the landmarks and cameras with it among their photos
// (shown, hidden or starred), its Then & Now files, and the landmarks'
// written histories that show or link it (photo:…)
async function photoReferences(file) {
    const out = { landmarks: [], cameras: [], pair: [], histories: [] };
    ["landmarks", "photospots"].forEach(function (key) {
        if (!data[key]) return;
        data[key].features.forEach(function (f) {
            const p = f.properties;
            if (data[key].removed.has(p.id)) return;
            if (layerPhotos(key, p).includes(file) || p.Photo === file || hiddenOf(p).includes(file)) {
                out[key === "landmarks" ? "landmarks" : "cameras"].push(LAYERS[key].name(p));
            }
        });
    });
    const pair = filePair("photos", file);
    if (pair) out.pair = [pair.then, ...pair.more.map(m => m.file), pair.now].filter(Boolean);
    if (data.landmarks) {
        const ids = new Set(data.landmarks.features.map(f => String(f.properties.id)).concat(Object.keys(historyEdits)));
        const pattern = photoLinkPattern(file);
        for (const id of ids) {
            const text = id in historyEdits ? historyEdits[id] : await loadHistoryText(id);
            if (!text || !pattern.test(text)) continue;
            pattern.lastIndex = 0;
            const f = data.landmarks.byId.get(Number(id)) || data.landmarks.byId.get(id);
            out.histories.push(f ? LAYERS.landmarks.name(f.properties) : "landmark " + id);
        }
    }
    return out;
}

function photoLinkPattern(file) {
    return new RegExp("photo:" + file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:#\\w+)?(?=[)\\s\"'#]|$)", "g");
}

// Deletes the photo: off every landmark and camera and out of the histories
// (unsaved changes, kept until Save, like any other), and its file and its
// Then & Now files moved out of the website, to "Deleted photos" in the website
// folder (same subfolders), with the site's smaller copies of them deleted.
// Returns a note of what was done.
async function deletePhotoEverywhere(file) {
    if (!photosDir) throw new Error("Choose your website folder first (Folder… in the editor panel)");
    const pair = filePair("photos", file);
    const files = [file].concat(pair ? [pair.then, ...pair.more.map(m => m.file), pair.now].filter(Boolean) : []);
    const gone = new Set(files);
    // Off the landmarks and cameras
    ["landmarks", "photospots"].forEach(function (key) {
        if (!data[key]) return;
        let touched = false;
        data[key].features.forEach(function (f) {
            const p = f.properties;
            const photos = layerPhotos(key, p);
            if (!photos.some(x => gone.has(x)) && !gone.has(p.Photo) && !hiddenOf(p).some(x => gone.has(x))) return;
            const kept = photos.filter(x => !gone.has(x));
            p.Photos = kept.length ? kept.join(",") : null;
            if (p.HiddenPhotos) { const h = hiddenOf(p).filter(x => !gone.has(x)); p.HiddenPhotos = h.length ? h.join(",") : null; }
            if (p.Photo && (gone.has(p.Photo) || !kept.includes(p.Photo))) p.Photo = kept[0] || null;
            touched = true;
            if (selected && selected.key === key && selected.id === p.id) record(true);
        });
        if (touched) { changed(key); redraw(key); }
    });
    // Out of the histories: a picture of it goes (its line), a link to it keeps its words
    if (data.landmarks) {
        const ids = new Set(data.landmarks.features.map(f => String(f.properties.id)).concat(Object.keys(historyEdits)));
        const esc = file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const picture = new RegExp("!\\[[^\\]]*\\]\\(photo:" + esc + "(?:#\\w+)?\\)[ \\t]*\\n?", "g");
        const link = new RegExp("\\[([^\\]]*)\\]\\(photo:" + esc + "(?:#\\w+)?\\)", "g");
        for (const id of ids) {
            const text = id in historyEdits ? historyEdits[id] : await loadHistoryText(id);
            if (!text) continue;
            const out = text.replace(picture, "").replace(link, "$1").replace(/\n{3,}/g, "\n\n");
            if (out === text) continue;
            historyEdits[id] = out;
            if (writerId !== null && String(writerId) === id) { writerText.value = out; writerText.dispatchEvent(new Event("input")); }
        }
        writeLocal(HISTORY_KEY, historyEdits);
    }
    // The files: moved to Deleted photos/, their screen and thumbs copies deleted
    const top = await photoDir("photos");
    const bin = await photosDir.getDirectoryHandle("Deleted photos", { create: true });
    const failed = [];
    for (const path of files) {
        const parts = path.split("/");
        try {
            let from = top, to = bin;
            for (const part of parts.slice(0, -1)) { from = await from.getDirectoryHandle(part); to = await to.getDirectoryHandle(part, { create: true }); }
            await moveFile(from, to, parts[parts.length - 1]);
        } catch (err) { failed.push(path); }
        for (const copies of ["screen", "thumbs"]) {
            try {
                let dir = await top.getDirectoryHandle(copies);
                for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
                await dir.removeEntry(parts[parts.length - 1].replace(/\.[^.]+$/, "") + ".webp");
            } catch (err) { /* No copy */ }
        }
    }
    await loadPhotoFiles();
    if (selected) renderForm();
    refreshPanel();
    return failed.length ? `Couldn't move ${failed.join(", ")} (not in the website folder?).` : "";
}

// ---------- Landmark histories (history.js) ----------
// A landmark's written history is a Markdown file, content/landmarks/<id>.md
// in the website folder (markdown.js says what it can hold). "Write the
// history…" in a landmark's form opens the writing panel beside the editor:
// the text on the left, how it will read on the right (or either alone), and
// buttons for bold, headings, lists, footnotes and links to photos, other
// landmarks, plans and basemaps. What's typed is kept in this browser until
// Save, which writes the file (the old one copied to content/landmarks/backups/
// first) and sets the landmark's History field, which gives its card the
// "Read its history" button. An emptied history's file is deleted on Save.

const HISTORY_KEY = "hampsteadHistory.edit.histories";   // Unsaved: id -> text
var historyEdits = readLocal(HISTORY_KEY) || {};          // (var: counted by refreshPanel, which can run earlier)
var historyOriginal = {};   // id -> text as saved (read when first needed)

async function contentDir(create) {
    return (await photosDir.getDirectoryHandle("content", { create: create })).getDirectoryHandle("landmarks", { create: create });
}

// A history as saved: from the website folder, or else the website
async function loadHistoryText(id) {
    if (id in historyOriginal) return historyOriginal[id];
    let text = "";
    try {
        if (photosDir) {
            const dir = await contentDir(false);
            text = await (await (await dir.getFileHandle(id + ".md")).getFile()).text();
        } else {
            const r = await fetch(new URL(`../../content/landmarks/${encodeURIComponent(id)}.md`, import.meta.url), { cache: "no-store" });
            text = r.ok ? await r.text() : "";
        }
    } catch (err) { text = ""; }   // None yet
    historyOriginal[id] = text;
    return text;
}

// The saved texts of the ones with unsaved changes (after a folder is chosen,
// they're read again from it); unchanged ones stop counting
async function loadHistoryOriginals() {
    historyOriginal = {};
    for (const id of Object.keys(historyEdits)) await loadHistoryText(id);
    Object.keys(historyEdits).forEach(function (id) { if (historyEdits[id] === historyOriginal[id]) delete historyEdits[id]; });
    writeLocal(HISTORY_KEY, Object.keys(historyEdits).length ? historyEdits : null);
    refreshPanel();
}

function unsavedHistories() {
    if (!historyEdits || !historyOriginal) return [];   // Not set up yet
    return Object.keys(historyEdits).filter(id => historyEdits[id] !== historyOriginal[id]);
}

function historyText(id) {
    return id in historyEdits ? historyEdits[id] : (historyOriginal[id] || "");
}

const writer = document.createElement("div");
writer.className = "edit-writer";
writer.hidden = true;
writer.innerHTML = `
    <div class="edit-writer-head">
        <span class="edit-writer-title"></span>
        <span class="edit-writer-modes" role="group" aria-label="Show">
            <button type="button" data-wmode="write">Write</button>
            <button type="button" data-wmode="both">Both</button>
            <button type="button" data-wmode="preview">Preview</button>
        </span>
        <button type="button" data-wact="close" class="edit-primary" title="Close the writing panel (what you wrote is kept until you Save or Discard)">Done</button>
    </div>
    <div class="edit-writer-tools">
        <button type="button" data-wtool="bold" title="Bold (Ctrl+B)"><b>B</b></button>
        <button type="button" data-wtool="italic" title="Italic (Ctrl+I)"><i>I</i></button>
        <button type="button" data-wtool="h1" title="Heading">H1</button>
        <button type="button" data-wtool="h2" title="Smaller heading">H2</button>
        <button type="button" data-wtool="ul" title="List">• List</button>
        <button type="button" data-wtool="ol" title="Numbered list">1. List</button>
        <button type="button" data-wtool="quote" title="Quotation">“ ”</button>
        <button type="button" data-wtool="footnote" title="Footnote: a number here, and its note at the end">Note¹</button>
        <button type="button" data-wtool="link" title="Link to another website">Web link</button>
        <button type="button" data-wtool="photo" title="Put a photo in the text, or link to one: choose it in the photos folder">Photo…</button>
        <select data-wtool="landmark" title="Link to another landmark"></select>
        <button type="button" data-wtool="plan" title="Link to a survey plan (shows it on the map)">Plan link</button>
        <button type="button" data-wtool="basemap" title="Link that switches the map to a basemap">Basemap link</button>
        <button type="button" data-wtool="help" title="How to mark the text">?</button>
    </div>
    <div class="edit-writer-help" hidden>
        <b>How to mark the text</b> (the buttons above do it for you):
        <code># Heading</code>, <code>## Smaller heading</code>, <code>**bold**</code>, <code>*italic*</code>,
        <code>- list item</code>, <code>1. numbered item</code>, <code>&gt; quotation</code>, <code>---</code> a dividing line.
        A blank line starts a new paragraph.
        Links: <code>[words](https://…)</code>, <code>[words](photo:Name.jpg)</code>, <code>[words](landmark:12)</code>,
        <code>[words](plan:D-12345)</code>, <code>[words](basemap:Chace Hampstead (1857))</code>.
        A photo in the text: <code>![caption](photo:Name.jpg)</code>; one with a Then &amp; Now pair fades between them,
        or add <code>#then</code> or <code>#now</code> after its name for just that one, still: <code>![caption](photo:Name.jpg#then)</code>.
        A newspaper article or clipping (kept in <code>assets/images/articles/</code>, not with the photos): <code>![caption](article:Name.jpg)</code>.
        A footnote: <code>text[^1]</code>, and anywhere on its own line <code>[^1]: the note</code>.
    </div>
    <div class="edit-writer-body">
        <textarea class="edit-writer-text" spellcheck="true" placeholder="Write the landmark's history here…"></textarea>
        <div class="edit-writer-preview"><article class="history-article md-preview"></article></div>
    </div>
    <div class="edit-writer-foot"><span class="edit-writer-count"></span><span class="edit-writer-status"></span></div>
    <form class="edit-writer-photo" hidden>
        <b>Photo</b>
        <div class="edit-writer-photo-pick"></div>
        <fieldset><legend>Put in</legend>
            <label><input type="radio" name="wp-use" value="text" checked> The photo itself, with a caption under it</label>
            <label><input type="radio" name="wp-use" value="link"> A link to it (opens it in the gallery)</label>
        </fieldset>
        <fieldset class="edit-writer-photo-pair" hidden><legend>It has a Then &amp; Now pair: show</legend>
            <label><input type="radio" name="wp-show" value="" checked> Then and Now, fading into each other</label>
            <label><input type="radio" name="wp-show" value="then"> Just Then, still</label>
            <label><input type="radio" name="wp-show" value="now"> Just Now, still</label>
        </fieldset>
        <div class="edit-writer-photo-buttons"><button type="button" data-wphoto="cancel">Cancel</button><button type="submit" class="edit-primary">Insert</button></div>
    </form>
`;
document.body.appendChild(writer);
var writerReady = true;   // (var: finish() can run before this point while the page sets up)
L.DomEvent.disableClickPropagation(writer);
L.DomEvent.disableScrollPropagation(writer);

const writerText = writer.querySelector(".edit-writer-text");
const writerPreview = writer.querySelector(".edit-writer-preview article");
const WRITER_MODE_KEY = "hampsteadHistory.edit.writerMode";
let writerId = null;      // The landmark being written about
var writerOpenText = null;   // Its text when the panel opened (var: askUpdated can run before this point)
let previewTimer = null;

function setWriterMode(mode) {
    writer.dataset.mode = mode;
    writer.querySelectorAll("[data-wmode]").forEach(b => b.classList.toggle("on", b.dataset.wmode === mode));
    try { localStorage.setItem(WRITER_MODE_KEY, mode); } catch (err) { /* Fine */ }
    if (mode !== "write") renderPreview();
}

// Beside the editor's panel, over the rest of the map
function placeWriter() {
    writer.style.left = Math.round(panel.getBoundingClientRect().right + 10) + "px";
}
window.addEventListener("resize", function () { if (!writer.hidden) placeWriter(); });

async function openWriter() {
    if (!selected || selected.key !== "landmarks") return;
    const id = selected.id;
    const p = data.landmarks.byId.get(id).properties;
    writerId = id;
    writer.querySelector(".edit-writer-title").textContent = "History: " + (p.Name || `Landmark ${id}`);
    writerText.value = "";
    writerText.disabled = true;
    writer.hidden = false;
    placeWriter();
    let mode = "both";
    try { mode = localStorage.getItem(WRITER_MODE_KEY) || "both"; } catch (err) { /* Fine */ }
    fillWriterLists(p);
    await loadHistoryText(id);
    if (writerId !== id) return;
    writerText.value = historyText(id);
    writerOpenText = writerText.value;   // A change to it counts toward Updated (askUpdated)
    writerText.disabled = false;
    setWriterMode(mode);
    writerStatus();
    writerText.focus();
    writerText.setSelectionRange(0, 0);   // From the top
    writerText.scrollTop = 0;
}

function closeWriter() {
    if (!writerReady || writer.hidden) return;
    if (selected && selected.key === "landmarks" && selected.id === writerId && writerText.value !== writerOpenText) selected.historyChanged = true;
    writer.hidden = true;
    writerId = null;
    if (selected && selected.key === "landmarks") renderForm();   // Its history line
}

// ---------- A photo for the history (the Photo… button) ----------
// The usual file picker, opening in the photos folder (photos from
// elsewhere are copied in, PNGs offered for converting, as for a landmark's
// photos); without the website folder chosen, a list of the website's photos
// instead. Then a small form: the photo in the text or a link to it, and for
// one with a Then & Now pair, whether it fades or shows just Then or Now
// (#then, #now after its name: history.js).
const photoForm = writer.querySelector(".edit-writer-photo");
let photoChoice = [];   // The photos chosen, waiting for the form

async function choosePhoto() {
    const folder = LAYERS.landmarks.photoFolder;
    if (photosDir && "showOpenFilePicker" in window) {
        const found = await pickPhotoFiles(folder);
        if (!found) return;
        pickedNote(folder, found);
        const files = await offerConversion(folder, found.picked);
        if (files.length) openPhotoForm(files);
    } else {
        openPhotoForm([]);   // Chosen from the list in the form
    }
}

function openPhotoForm(files) {
    photoChoice = files;
    const pick = photoForm.querySelector(".edit-writer-photo-pick");
    if (files.length) {
        pick.innerHTML = files.map(f => `<div class="edit-writer-photo-name">${esc(f)}</div>`).join("");
    } else {
        const p = writerId !== null && data.landmarks.byId.get(writerId) ? data.landmarks.byId.get(writerId).properties : {};
        const mine = layerPhotos("landmarks", p);
        const others = (photoFiles.Landmarks || []).filter(f => !mine.includes(f) && !isPairPhoto(f));
        pick.innerHTML = `<select name="wp-file"><option value="">Choose a photo…</option>` +
            (mine.length ? `<optgroup label="This landmark's photos">${mine.map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join("")}</optgroup>` : "") +
            (others.length ? `<optgroup label="Other photos">${photoOptions(others)}</optgroup>` : "") + `</select>` +
            `<div class="edit-writer-photo-note">Choose the website folder (Use folder…) to browse for photos instead.</div>`;
    }
    photoForm.querySelector('[name="wp-use"][value="text"]').checked = true;
    photoForm.querySelector('[name="wp-show"][value=""]').checked = true;
    showPairChoice();
    photoForm.hidden = false;
    (photoForm.querySelector("select") || photoForm.querySelector('[type="submit"]')).focus();
}

function chosenPhotos() {
    const sel = photoForm.querySelector('[name="wp-file"]');
    return sel ? (sel.value ? [sel.value] : []) : photoChoice;
}

// The fade / Then / Now choice: for a photo in the text with a pair
function showPairChoice() {
    const folder = LAYERS.landmarks.photoFolder;
    const inText = photoForm.querySelector('[name="wp-use"]:checked').value === "text";
    photoForm.querySelector(".edit-writer-photo-pair").hidden = !(inText && chosenPhotos().some(f => filePair(folder, f)));
}
photoForm.addEventListener("change", showPairChoice);
photoForm.addEventListener("keydown", function (e) {
    e.stopPropagation();   // Not the writer's or editor's keys
    if (e.key === "Escape") { e.preventDefault(); photoForm.hidden = true; writerText.focus(); }
});
photoForm.addEventListener("click", function (e) {
    if (e.target.closest('[data-wphoto="cancel"]')) { photoForm.hidden = true; writerText.focus(); }
});
photoForm.addEventListener("submit", function (e) {
    e.preventDefault();
    const files = chosenPhotos();
    if (!files.length) return;
    const folder = LAYERS.landmarks.photoFolder;
    const inText = photoForm.querySelector('[name="wp-use"]:checked').value === "text";
    const show = photoForm.querySelector('[name="wp-show"]:checked').value;
    photoForm.hidden = true;
    writerText.focus();
    if (!inText) { insertLink("photo:" + files[0], "the photo"); return; }
    const caption = selectedText() || "Caption";
    const before = writerText.value.slice(0, writerText.selectionStart);
    const lead = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const text = lead + files.map(function (f, i) {
        const suffix = show && filePair(folder, f) ? "#" + show : "";
        return `![${i ? "Caption" : caption}](photo:${f}${suffix})\n\n`;
    }).join("");
    replaceSelection(text, lead.length + 2, lead.length + 2 + caption.length);   // The first caption, selected to type over
});

// The landmark list in the toolbar
function fillWriterLists(p) {
    const all = data.landmarks.features.filter(f => !data.landmarks.removed.has(f.properties.id) && f.properties.id !== p.id)
        .map(f => f.properties).sort((a, b) => String(a.Name || "").localeCompare(String(b.Name || "")));
    writer.querySelector('[data-wtool="landmark"]').innerHTML = `<option value="">Landmark link…</option>` +
        all.map(q => `<option value="${q.id}">${esc(q.Name || `Landmark ${q.id}`)}</option>`).join("");
}

function writerStatus() {
    const text = writerText.value;
    const words = (text.match(/[A-Za-z0-9'’]+/g) || []).length;
    writer.querySelector(".edit-writer-count").textContent = `${words} word${words === 1 ? "" : "s"}`;
    const unsaved = writerId !== null && historyEdits[writerId] !== undefined && historyEdits[writerId] !== historyOriginal[writerId];
    writer.querySelector(".edit-writer-status").textContent = unsaved ? "Unsaved: kept in this browser until you Save" : "Saved";
}

function renderPreview() {
    if (writer.hidden || writer.dataset.mode === "write" || writerId === null) return;
    const f = data.landmarks.byId.get(writerId);
    if (!f) return;
    writerPreview.innerHTML = historyHtml(f.properties, writerText.value, WRITER_HELPERS);
    writerPreview.querySelectorAll("img[data-file]").forEach(function (img) {
        img.dataset.folder = "photos";
        if (!img.getAttribute("src")) { img.removeAttribute("src"); img.dataset.local = "1200"; }   // No website copy yet
    });
    fillLocalPhotos(writerPreview);
}

// Photos not on the website yet: from the website folder
writerPreview.addEventListener("error", function (e) {
    const img = e.target;
    if (img.tagName !== "IMG" || !img.dataset.file || img.dataset.tried || img.dataset.local) return;
    img.dataset.tried = "1";
    img.dataset.folder = "photos";
    showLocalPhoto(img).then(function () {
        if (!img.src.startsWith("blob:")) img.closest(".md-figure, .history-lead")?.classList.add("md-missing");
    });
}, true);
writerPreview.addEventListener("click", e => { if (e.target.closest("a")) e.preventDefault(); });

// What's typed: kept, counted as unsaved, and the landmark's History set
// (on when there's text, off when there's none)
function historyTyped() {
    if (writerId === null) return;
    const id = writerId, text = writerText.value;
    if (text === historyOriginal[id]) delete historyEdits[id];
    else historyEdits[id] = text;
    writeLocal(HISTORY_KEY, Object.keys(historyEdits).length ? historyEdits : null);
    const f = data.landmarks.byId.get(id);
    const want = text.trim() ? true : null;
    if (f && (f.properties.History || null) !== want) {
        if (want) f.properties.History = true;
        else delete f.properties.History;
        changed("landmarks");
        if (selected && selected.key === "landmarks" && selected.id === id) record(true);
        redraw("landmarks");
    }
    refreshPanel();
    writerStatus();
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 150);
}
writerText.addEventListener("input", historyTyped);

// The preview's photos: the website's copies, or (none yet) left empty for the
// editor's own copy (fillLocalPhotos), not the full-size file
const WRITER_HELPERS = Object.assign({}, HISTORY_HELPERS, {
    noGalleryButton: true,
    photoUrls: function (file) {
        const u = landmarkPhotoUrls(file);
        return u.width ? u : { thumb: "", screen: "", original: "" };
    }
});

// ---------- The toolbar ----------

function replaceSelection(text, selectFrom, selectTo) {
    const start = writerText.selectionStart, end = writerText.selectionEnd;
    writerText.focus();
    writerText.setSelectionRange(start, end);
    // Kept in the box's own undo list (Ctrl+Z) where the browser allows
    if (!document.execCommand || !document.execCommand("insertText", false, text)) {
        writerText.setRangeText(text, start, end, "end");
    }
    if (selectFrom !== undefined) writerText.setSelectionRange(start + selectFrom, start + (selectTo === undefined ? selectFrom : selectTo));
    historyTyped();
}

function selectedText() {
    return writerText.value.slice(writerText.selectionStart, writerText.selectionEnd);
}

// **text** etc. around the selection (or a word to type over)
function wrapSelection(mark, placeholder) {
    const sel = selectedText() || placeholder;
    replaceSelection(mark + sel + mark, mark.length, mark.length + sel.length);
}

// "# ", "- "... at the start of each selected line
function prefixLines(prefix) {
    const v = writerText.value;
    let start = writerText.selectionStart, end = writerText.selectionEnd;
    start = v.lastIndexOf("\n", start - 1) + 1;
    const nl = v.indexOf("\n", end);
    end = nl === -1 ? v.length : nl;
    writerText.setSelectionRange(start, end);
    const lines = v.slice(start, end).split("\n");
    const out = lines.map((line, i) => (typeof prefix === "function" ? prefix(i) : prefix) + line.replace(/^(#{1,3} |[-*] |\d+\. |> )/, "")).join("\n");
    replaceSelection(out, out.length);
}

function insertLink(href, fallbackWords) {
    const words = selectedText() || fallbackWords;
    const text = `[${words}](${href})`;
    replaceSelection(text, 1, 1 + words.length);
}

function addFootnote() {
    const v = writerText.value;
    let n = 1;
    while (v.includes(`[^${n}]`)) n++;
    const at = writerText.selectionEnd;
    writerText.setSelectionRange(at, at);
    replaceSelection(`[^${n}]`);
    const end = writerText.value.length;
    writerText.setSelectionRange(end, end);
    const lead = writerText.value.endsWith("\n\n") ? "" : writerText.value.endsWith("\n") ? "\n" : "\n\n";
    replaceSelection(`${lead}[^${n}]: `);
    writerText.scrollTop = writerText.scrollHeight;
}

writer.addEventListener("click", function (e) {
    const mode = e.target.closest("[data-wmode]");
    if (mode) { setWriterMode(mode.dataset.wmode); return; }
    if (e.target.closest('[data-wact="close"]')) { closeWriter(); return; }
    const tool = e.target.closest("button[data-wtool]");
    if (!tool || writerText.disabled) return;
    const t = tool.dataset.wtool;
    if (t === "bold") wrapSelection("**", "bold words");
    if (t === "italic") wrapSelection("*", "italic words");
    if (t === "h1") prefixLines("# ");
    if (t === "h2") prefixLines("## ");
    if (t === "ul") prefixLines("- ");
    if (t === "ol") prefixLines(i => `${i + 1}. `);
    if (t === "quote") prefixLines("> ");
    if (t === "footnote") addFootnote();
    if (t === "photo") choosePhoto();
    if (t === "link") {
        const url = prompt("The website's address (starting https://):", "https://");
        if (url && /^(https?:\/\/|mailto:)\S+$/i.test(url.trim())) insertLink(url.trim(), "words to click");
    }
    if (t === "plan") {
        const n = prompt("The plan number (as on its card, e.g. D-12345 or C-123):");
        if (n && n.trim()) insertLink("plan:" + n.trim(), "plan " + n.trim());
    }
    if (t === "basemap") {
        const name = prompt("The basemap's name, as in the basemap list (e.g. Chace Hampstead (1857) or Hurd Hampstead (1892)):");
        if (name && name.trim()) insertLink("basemap:" + name.trim(), name.trim());
    }
    if (t === "help") writer.querySelector(".edit-writer-help").hidden = !writer.querySelector(".edit-writer-help").hidden;
});

writer.addEventListener("change", function (e) {
    const t = e.target.dataset.wtool;
    if (!t || !e.target.value) return;
    const value = e.target.value;
    e.target.value = "";
    if (t === "landmark") {
        const q = data.landmarks.byId.get(Number(value));
        insertLink("landmark:" + value, q ? (q.properties.Name || "the landmark") : "the landmark");
    }
});

writerText.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "b") { e.preventDefault(); wrapSelection("**", "bold words"); }
        if (k === "i") { e.preventDefault(); wrapSelection("*", "italic words"); }
    }
    if (e.key === "Escape") { e.preventDefault(); closeWriter(); }
});

// The landmark form's history line and button (renderForm)
function historyFormHtml(key, p) {
    if (key !== "landmarks") return "";
    const id = p.id;
    let status;
    if (!(id in historyOriginal) && !(id in historyEdits)) {
        status = p.History ? "Has a history" : "No history yet";
        loadHistoryText(id).then(function () { if (selected && selected.key === "landmarks" && selected.id === id && writer.hidden) renderForm(); });
    } else {
        const text = historyText(id);
        const words = (text.match(/[A-Za-z0-9'’]+/g) || []).length;
        status = text.trim() ? `${words} word${words === 1 ? "" : "s"}` : "No history yet";
        if (unsavedHistories().includes(String(id))) status += " (unsaved changes)";
    }
    return `<div class="edit-onmap edit-history"><div class="edit-onmap-label">History</div>
        <div class="edit-history-row"><span class="edit-history-status">${esc(status)}</span>
        <button type="button" data-history="open" class="edit-primary">${p.History || historyText(id).trim() ? "Edit the history…" : "Write the history…"}</button></div>
        <div class="edit-field-hint">A longer write-up, read from its card ("Read its history"). Saved as content\\landmarks\\${esc(id)}.md in the website folder.</div></div>`;
}

form.addEventListener("click", function (e) {
    if (e.target.closest('[data-history="open"]')) openWriter();
});

// Saving: each changed history into content/landmarks (old one copied to its
// backups/ first; an emptied one's file deleted), or downloaded
async function saveHistories() {
    const ids = unsavedHistories();
    if (!ids.length) return null;
    if (!photosDir) {
        ids.forEach(function (id) {
            if (historyEdits[id].trim()) download(id + ".md", historyEdits[id]);
            historyOriginal[id] = historyEdits[id];
            delete historyEdits[id];
        });
        writeLocal(HISTORY_KEY, Object.keys(historyEdits).length ? historyEdits : null);
        return `${ids.length} histor${ids.length > 1 ? "ies" : "y"} (downloaded: put ${ids.length > 1 ? "them" : "it"} in content\\landmarks)`;
    }
    const dir = await contentDir(true);
    let backups = null;
    for (const id of ids) {
        const name = id + ".md", text = historyEdits[id];
        let existing = null;
        try { existing = await (await dir.getFileHandle(name)).getFile(); } catch (err) { /* New */ }
        if (existing) {
            backups = backups || await dir.getDirectoryHandle("backups", { create: true });
            await writeFile(await backups.getFileHandle(`${id}_${stamp()}.md`, { create: true }), await existing.text());
        }
        if (text.trim()) await writeFile(await dir.getFileHandle(name, { create: true }), text);
        else if (existing) await dir.removeEntry(name);
        historyOriginal[id] = text.trim() ? text : "";
        delete historyEdits[id];
        writeLocal(HISTORY_KEY, Object.keys(historyEdits).length ? historyEdits : null);
    }
    return `${ids.length} histor${ids.length > 1 ? "ies" : "y"} (content/landmarks${backups ? ", old ones kept in its backups folder" : ""})`;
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
    map.getPane("problems").style.zIndex = { plans: 436, walls: 452, markers: 461, pins: 581, landmarks: 605, photospots: 606 }[active] || 460;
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
                const ring = key === "landmarks" ? { radius: 17, weight: 3, fill: false } : { radius: 9, weight: 2.5, fill: true, fillColor: "#FF8A80", fillOpacity: 0.85 };
                eachPoint(f.geometry, c => L.circleMarker([c[1], c[0]], Object.assign(ring, look)).addTo(problemsLayer));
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
map.on("wallschange planschange markerschange landmarkschange zoomend", scheduleProblems);   // Stones change size with the zoom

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
        Object.keys(f.properties).forEach(k => { if (!(k in props) && !(LAYERS[key].dropped || []).includes(k)) props[k] = f.properties[k]; });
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
    askUpdated();   // The one being edited, before it's saved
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
        const histories = await saveHistories();
        if (histories) saved.push(histories);
    } catch (err) {
        console.error(err);
        setNote((saved.length ? "Saved " + saved.join("; ") + ", but " : "") + `couldn't save the histories: ${err.message}`, true);
        refreshPanel();
        return;
    }
    try {
        if (catalogUnsaved()) saved.push(await saveCatalog());
    } catch (err) {
        console.error(err);
        setNote((saved.length ? "Saved " + saved.join("; ") + ", but " : "") + `couldn't save the photo details: ${err.message}`, true);
        refreshPanel();
        return;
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
    await loadHistoryOriginals();
    await reloadCatalog().catch(err => console.error(err));   // Histories with unsaved changes: their saved text, from the folder now
    checkLeftoverPngs().then(checkOrphanCopies);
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
    if (act === "catalog") openCatalogEditor();
    if (act === "bookpictures") openBookPictures();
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
    if (e.key === "Escape" && cameraPicking) { endCameraPick(); renderForm(); return; }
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
    await setupCatalogEditor(CATALOG_API).catch(err => console.error(err));
    setupBookPictures(CATALOG_API);
    await loadFolderExtras();   // Removed sheets and image fits, from the folder too
    refreshPanel();
    loadPhotoFiles();
    if (restored) setNote(`${restored} unsaved change${restored > 1 ? "s" : ""} from last time ${restored > 1 ? "are" : "is"} still here.`);
    else if (!dataDir) setNote(savedHandle ? "Click Reconnect folder to read and save the files in your website folder." :
        "Showing the site's copy of the files. Choose your website folder to edit and save the files there.");
})();

// For checking things from the browser's console
window.hhEditor = { data: data, featureAt: featureAt, select: select, finish: finish, fileText: fileText, miles: miles, get selected() { return selected; } };
