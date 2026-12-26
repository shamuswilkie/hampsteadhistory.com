// Hampstead survey plans: the plan outlines, the year range slider down the
// right-hand side, and the card with a plan's details.
// The Plans On/Off buttons are in panel.js.
//
// The details cards:
//   - With a mouse, pointing at a plan highlights it (orange) and shows a
//     short card beside the pointer.
//   - Clicking or tapping a plan chooses it (blue): its full card, with every
//     plan listed, docks in the bottom-left corner and stays while you point
//     at other plans. The x on the card, a tap on empty map, or turning
//     Plans off closes it.
//   - Plan numbers with scanned images (assets/images/plans/deeds/, indexed in
//     app/data/PlanImages.json by tools/build_plan_images.py) are links in the
//     full card: one opens the gallery (assets/gallery/) at that plan, with the
//     area's other plans a step away; "View all" opens them all as tiles.
//     "On map" beside a plan number lays its first page on the map, lined up
//     with the outline (planoverlay.js); the gallery's map button does the
//     same for the page showing.
//
// Plan sets, each in its own file in app/data/ (PLAN_SETS): the deeds (the
// Registry of Deeds plans, HampsteadPlans.geojson) and NHDOT's road plans
// (NHDOTPlans.geojson): one plan per sheet, with File (the PDF, e.g.
// S3187.POP) and Page; its images and PDF link come from NHDOTSheets.json
// (tools/build_nhdot_sheets.py). NHDOT plans' ids start at 100001, so they
// never clash with the deeds' (shared links name a plan by its id). Pages
// that aren't wanted (title sheets, notes...) are listed in NHDOTRemoved.json
// by the editor, which moves their images into NHDOT/removed/; they're left
// out of the gallery.

import { highlight } from "./highlight.js";
import { map } from "./map.js";
import { saved, saveSettings, sharedPick } from "./settings.js";
import { fetchJSON } from "./utils.js";
import { isMapDark } from "./lidar.js";
import { preset } from "./presets.js";
import { openGallery, isGalleryOpen, showGalleryMessage } from "../../assets/gallery/gallery.js";
import { registerSearch, searchState, searchMode, searchDataChanged } from "./search.js";
import { registerPick, pickClick, pickDouble, pickingOn, insideGeometry, measureGeometry } from "./pick.js";
import { showPlanOnMap, hidePlanOnMap, planOnMapKey } from "./planoverlay.js";

// ---------- Settings ----------

// Year range on the slider. The plans run from 1911 to 2023; with Landmarks
// on (landmarks.js), the slider reaches back to the town's settlement.
const FIRST_YEAR = 1910;
const EARLIEST_YEAR = 1720;
const LAST_YEAR = 2030;
let firstYear = FIRST_YEAR;   // The slider's top: FIRST_YEAR, or EARLIEST_YEAR with Landmarks on

function isYearRange(y) {
    return Array.isArray(y) && y.length === 2 &&
           y.every(n => Number.isInteger(n) && n >= EARLIEST_YEAR && n <= LAST_YEAR) && y[0] <= y[1];
}

// Saved choices, or this page's defaults (presets.js)
// Plans: "ALL", "DEEDS", "NHDOT" (one set only) or "OFF". "ON" and "IMAGES" (the
// old "w/PNGs") count as "ALL".
function planChoice(val) {
    if (val === "ON" || val === "IMAGES") return "ALL";
    return ["ALL", "DEEDS", "NHDOT", "OFF"].includes(val) ? val : null;
}
export const startPlans = planChoice(saved.plans) || planChoice(preset.defaults.plans) || "OFF";
let onlySet = setOf(startPlans);   // "deeds" or "nhdot" when only one set shows

function setOf(val) {
    return val === "DEEDS" ? "deeds" : val === "NHDOT" ? "nhdot" : null;
}
let [yearFrom, yearTo] = isYearRange(saved.planYears) ? saved.planYears : [FIRST_YEAR, LAST_YEAR];
const savedFrom = yearFrom;   // Kept for when Landmarks reach back (setYearFloor)
if (yearFrom < FIRST_YEAR) yearFrom = FIRST_YEAR;   // Until then
if (yearTo < FIRST_YEAR) yearTo = FIRST_YEAR;

// ---------- Plan outlines ----------

// Plain, under the mouse, and chosen (clicked or tapped; its card is docked)
const planStyle     = { color: "yellow",  weight: 2, opacity: 0.7, fillColor: "yellow",  fillOpacity: 0.3 };
const nhdotStyle    = { color: "#a64dff", weight: 2, opacity: 0.8, fillColor: "#a64dff", fillOpacity: 0.3 };   // NHDOT's road plans: purple
const hoverStyle    = Object.assign({ weight: 4, opacity: 1 }, highlight("hover", false));    // See highlight.js
const selectedStyle = Object.assign({ weight: 4, opacity: 1 }, highlight("chosen", false));
// Search (search.js): a match (green, however the matches show); the others when ghosting (gray)
const matchStyle    = Object.assign({ weight: 3, opacity: 1 }, highlight("match", false));
const ghostStyle    = { color: "#A0A0A0", weight: 1.5, opacity: 0.7, fillColor: "#A0A0A0", fillOpacity: 0.2 };

// Plans get their own pane: above the LiDAR (420), below the walls (450).
// The outline of the plan under the mouse or chosen is drawn again just above
// all the plans, so it shows whole without moving that plan to the top (which
// would cover smaller plans and make them hard to reach; see pick.js).
map.createPane("plans").style.zIndex = 430;
const outlinePane = map.createPane("planOutlines");
outlinePane.style.zIndex = 435;
outlinePane.style.pointerEvents = "none";
const outlineLayer = L.layerGroup().addTo(map);

const plansLayer = L.featureGroup();  // The plans within the year range
const allPlans = [];                  // { layer, years, inFilters } for every plan
const planOf = new WeakMap();         // A plan's properties -> its entry above

// Year from one date as written in the data: "3/1980", "1911", "8/20/90", "12/73"
function yearOf(text) {
    const four = text.match(/\b(1[89]\d\d|20\d\d)\b/);
    if (four) return Number(four[1]);
    const two = text.match(/\/(\d\d)\s*$/);
    if (two) {
        const yy = Number(two[1]);
        return yy <= 30 ? 2000 + yy : 1900 + yy;
    }
    return null;
}

// Every year a plan was drawn or revised (from its Date field)
function planYears(props) {
    return splitList(props.Date).map(yearOf).filter(Boolean);
}

// A plan shows when any of its years is within the range (and, with
// Deeds or NHDOT, when it's in that set, and with a search set to "Hide
// others", when it matches)
function applyYears() {
    const hideOthers = searchMode() === "hide";
    allPlans.forEach(function (plan) {
        const props = plan.layer.feature.properties;
        plan.inFilters = plan.years.some(y => y >= yearFrom && y <= yearTo) &&
                         (!onlySet || plan.set === onlySet);
        const show = plan.inFilters && !(hideOthers && searchState(props, "plans") === "other");
        if (show && !plansLayer.hasLayer(plan.layer)) { plansLayer.addLayer(plan.layer); restyle(plan.layer); }
        if (!show && plansLayer.hasLayer(plan.layer)) plansLayer.removeLayer(plan.layer);
    });
    if (hovered && !plansLayer.hasLayer(hovered)) endHover();
    if (pinned && !plansLayer.hasLayer(pinned)) unpin();
    map.fire("planschange");   // For the editor (edit.js)
}

function addPlans(data, set) {
    L.geoJSON(data, {
        pane: "plans",
        style: planStyle,
        snapIgnore: true,   // The editor (edit.js) has its own layer to snap to
        pmIgnore: true,
        onEachFeature: function (feature, layer) {
            const plan = Object.assign({ layer: layer, set: set, years: planYears(feature.properties) }, measureGeometry(feature.geometry));
            allPlans.push(plan);
            planOf.set(feature.properties, plan);
            layer.plan = plan;
            layer.on({ click: onChoose, dblclick: onDoubleClick });
        }
    });
    // Biggest first, across the sets, so smaller plans are drawn on top of the
    // ones around them
    allPlans.sort((a, b) => b.area - a.area);
    plansLayer.clearLayers();
    applyYears();
    // A shared link's plan (settings.js): its card opens, if it's showing
    if (sharedPick && sharedPick.kind === "plan" && !replacedSets.size && !pinned) {
        plansLayer.eachLayer(function (layer) {
            if (layer.feature.properties.id === sharedPick.id) pin(layer);
        });
    }
}

export const PLAN_SETS = { deeds: "HampsteadPlans.geojson", nhdot: "NHDOTPlans.geojson" };
const replacedSets = new Set();   // Sets the editor has handed its own copy of
Object.keys(PLAN_SETS).forEach(function (set) {
    fetchJSON(new URL("../data/" + PLAN_SETS[set], import.meta.url), function (data) {
        if (!replacedSets.has(set)) addPlans(data, set);
    });
});

// ---------- For the editor (edit.js) ----------

// Draw these plans instead of the ones loaded from the site, for a set
// ("deeds" or "nhdot")
export function setPlansData(data, set) {
    set = set || "deeds";
    replacedSets.add(set);
    endHover();
    unpin();
    for (let i = allPlans.length - 1; i >= 0; i--) {
        if (allPlans[i].set !== set) continue;
        plansLayer.removeLayer(allPlans[i].layer);
        allPlans.splice(i, 1);
    }
    addPlans(data, set);
    searchDataChanged();
}

// ---------- Search (search.js) ----------

registerSearch({
    key: "plans", one: "plan", many: "plans",
    hint: "Plans: names, owners or numbers",
    fields: [
        { field: "PlanName", label: "Plan name" },
        { field: "Owner", label: "Owner" },
        { field: "PLAN", label: "Plan number", list: true }
    ],
    features: () => allPlans.map(plan => plan.layer.feature.properties),
    on: () => map.hasLayer(plansLayer),
    shown: props => { const plan = planOf.get(props); return !plan || plan.inFilters !== false; }
});

map.on("searchchange", function () {
    applyYears();
    allPlans.forEach(function (plan) { if (plansLayer.hasLayer(plan.layer)) restyle(plan.layer); });
});

// The ids of the plans on show (Plans on, within the year range)
export function shownPlanIds() {
    const ids = new Set();
    if (!map.hasLayer(plansLayer)) return ids;
    plansLayer.eachLayer(function (layer) { ids.add(layer.feature.properties.id); });
    return ids;
}

// While set, a click or tap on a plan goes to this function (with the
// Leaflet event) instead of choosing the plan
let chooseOverride = null;
export function overridePlanChoice(fn) {
    chooseOverride = fn;
}

// Highlighting and the short card under the mouse (off in the editor)
let hoverOn = true;
export function setPlanHover(on) {
    hoverOn = on;
    if (!on) endHover();
}

// ---------- Details cards ----------
// Two cards: a short one beside the mouse pointer while pointing at a plan,
// and the full one docked in the bottom-left corner for the chosen plan.
// Both can show at once.

function makeCard(kind) {
    const el = document.createElement("div");
    el.className = "plan-info " + kind;
    document.body.appendChild(el);
    return el;
}

const previewCard = makeCard("preview");
const dockedCard = makeCard("pinned");
dockedCard.setAttribute("role", "status");

const PREVIEW_ROWS = 5;     // Plans listed in the short (pointer) card
let hovered = null;         // Plan under the mouse
let pinned = null;          // Chosen plan, whose card is docked

function splitList(value) {
    return String(value ?? "").split(",").map(s => s.trim()).filter(Boolean);
}

function clean(value) {
    const s = String(value ?? "").trim();
    return s && s.toLowerCase() !== "null" ? s : "";
}

function esc(s) {
    return s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// ---------- Plan images ----------

const IMAGES_DIR = new URL("../../assets/images/plans/deeds/", import.meta.url);
let planImages = {};   // Match key -> { label, pages: [{ name, file, page, of }] }

// Only on pages whose preset has deedImages (the full map and the editor): on
// the others the deed plans show without pictures, and no plan number links to them
if (preset.deedImages) fetchJSON(new URL("../data/PlanImages.json", import.meta.url), function (data) {
    planImages = data.images || {};
    if (pinned) showDocked();   // Its plan numbers can become links now
});

// Plan number or file name reduced for matching (same rule as tools/build_plan_images.py):
// case, spaces, dashes and brackets don't count
function matchKey(text) {
    return text.toLowerCase().replace(/[\s\-()]/g, "");
}

function imagesFor(number) {
    return planImages[matchKey(number)] || null;
}

function imageUrl(folder, name) {
    return new URL(folder + encodeURIComponent(name), IMAGES_DIR).href;
}

// The gallery's images for a plan area: every page of every plan number that
// has images, in the card's order; starts[number] is where that plan begins.
// With the plan's outline (geometry), each can be shown on the map too.
function galleryItems(numbers, geometry) {
    const items = [];
    const starts = {};
    numbers.forEach(function (number) {
        const entry = imagesFor(number);
        if (!entry || number in starts) return;
        starts[number] = items.length;
        entry.pages.forEach(function (p) {
            items.push({
                src: imageUrl("screen/", p.name + ".webp"),
                thumb: imageUrl("thumbs/", p.name + ".webp"),
                original: imageUrl("", p.file),
                width: p.width,
                height: p.height,
                caption: entry.pages.length > 1 || p.of > 1 ? `${number}, page ${p.page} of ${p.of}` : number,
                onMap: geometry ? () => toggleOnMap(deedPageOnMap(numbers, p.name, geometry), true) : undefined
            });
        });
    });
    return { items: items, starts: starts };
}

// A plan number, with how many pages it has (full card)
function numberHtml(number, full) {
    const entry = imagesFor(number);
    if (!entry || !full || entry.pages.length < 2) return esc(number);
    return `${esc(number)} <span class="plan-info-pages">${entry.pages.length} pages</span>`;
}

// A plan number's buttons (full card only): open it in the gallery, or on the
// map, when it has images here; and look it up at the Registry of Deeds
function buttonsHtml(number, full) {
    if (!full) return "";
    const entry = imagesFor(number);
    const onMap = !!entry && !!pinned && entry.pages.some(p => p.name === planOnMapKey());
    const doc = SHOW_REGISTRY ? registryNumber(number) : "";
    return `<span class="plan-info-buttons">` +
        (entry ?
            `<a href="#" class="plan-info-onmap" data-plan="${esc(number)}" title="Open it in the gallery">${GALLERY_ICON}Gallery</a>` +
            `<a href="#" class="plan-info-onmap${onMap ? " on" : ""}" data-onmap="${esc(number)}" title="${onMap ? "Take it off the map" : "Show it on the map, lined up with the outline"}">${MAP_ICON}On map</a>` : "") +
        (doc ? `<a href="${REGISTRY_URL}" target="_blank" rel="noopener" class="plan-info-onmap" data-registry="${esc(doc)}" ` +
            `title="Look it up at the Rockingham County Registry of Deeds: opens its search in a new tab, with the document number ${esc(doc)} copied to paste into Document Number">${LINK_ICON}Reg. of Deeds</a>` : "") +
        `</span>`;
}

// The Rockingham County Registry of Deeds' search. It can't be handed a
// document number in its address, so the button copies the number to paste in.
// Off for now (pasting the number in by hand isn't good enough); kept for later:
// set SHOW_REGISTRY to true to bring the "Reg. of Deeds" button back.
const SHOW_REGISTRY = false;
const REGISTRY_URL = "https://ava.fidlar.com/NHRockingham/AvaWeb/#/search";

// A plan number as the registry's Document Number: "(D-)41432" is just
// 41432; "D-8245/6" (two plans) looks up the first. Others as they are.
function registryNumber(number) {
    let n = String(number || "").trim();
    n = n.replace(/^\([A-Za-z]+-?\)\s*/, "");
    n = n.replace(/\/.*$/, "").trim();
    return n;
}

const GALLERY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg>';

const PDF_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm-1 7V3.5L18.5 9H13zM8 13h8v1.5H8V13zm0 3h8v1.5H8V16zm0-6h3v1.5H8V10z"/></svg>';

const LINK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>';

const MAP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.5 3l-.16.03L15 5.1 9 3 3.36 4.9c-.21.07-.36.25-.36.48V20.5c0 .28.22.5.5.5l.16-.03L9 18.9l6 2.1 5.64-1.9c.21-.07.36-.25.36-.48V3.5c0-.28-.22-.5-.5-.5zM15 19l-6-2.11V5l6 2.11z"/></svg>';

// ---------- On the map (planoverlay.js) ----------

// Every page of these plan numbers for the map, in the card's order; each
// knows the others (pages, pageIndex: the box's arrows step through them)
function deedPagesOnMap(numbers, geometry) {
    const pages = [];
    const seen = new Set();
    numbers.forEach(function (number) {
        const entry = imagesFor(number);
        if (!entry || seen.has(entry)) return;
        seen.add(entry);
        entry.pages.forEach(function (pg) {
            pages.push({
                key: pg.name,
                src: imageUrl("screen/", pg.name + ".webp"),
                width: pg.width, height: pg.height,
                title: entry.pages.length > 1 || pg.of > 1 ? `${number}, page ${pg.page} of ${pg.of}` : number,
                geometry: geometry
            });
        });
    });
    pages.forEach((item, i) => { item.pages = pages; item.pageIndex = i; });
    return pages;
}

// One page (by its image name) of a plan area's pages, or the first
function deedPageOnMap(numbers, name, geometry) {
    const pages = deedPagesOnMap(numbers, geometry);
    return pages.find(item => item.key === name) || pages[0] || null;
}

// The first image of a plan for the map, or null if it has none
function firstImageOnMap(layer) {
    const props = layer.feature.properties;
    if (props.File) return sheetOnMap(props.File, Number(props.Page), layer);
    return deedPagesOnMap(splitList(props.PLAN), layer.feature.geometry)[0] || null;
}

// Show it, or take it off if it's the one showing (unless keep)
function toggleOnMap(item, keep) {
    if (!item) return;
    if (planOnMapKey() === item.key && !keep) hidePlanOnMap();
    else showPlanOnMap(item);
    if (pinned) showDocked();
}

map.on("planonmapchange", function () { if (pinned) showDocked(); });

// ---------- NHDOT sheets ----------

const NHDOT_DIR = new URL("../../assets/images/plans/NHDOT/", import.meta.url);
const nhdotFiles = new Map();   // PDF file name (e.g. S3187.POP) -> { project, set }

fetchJSON(new URL("../data/NHDOTSheets.json", import.meta.url), function (data) {
    (data.projects || []).forEach(function (project) {
        (project.sets || []).forEach(set => nhdotFiles.set(set.file, { project: project, set: set }));
    });
    if (pinned) showDocked();
    map.fire("nhdotsheets");   // For the editor
});

// Removed pages, by image name (e.g. "2323.POP-p001")
let removedSheets = new Set();
let removedFromFolder = false;   // The editor read the list from the website folder
fetchJSON(new URL("../data/NHDOTRemoved.json", import.meta.url), function (data) {
    if (removedFromFolder) return;
    removedSheets = new Set(data.removed || []);
    if (pinned) showDocked();
    map.fire("nhdotsheets");
});

export function nhdotSheetName(file, page) {
    return `${file}-p${String(page).padStart(3, "0")}`;
}

// The removed pages (for the editor), and the list after it saves
export function nhdotRemovedSheets() {
    return removedSheets;
}

export function setNhdotRemovedSheets(names) {
    removedFromFolder = true;
    removedSheets = new Set(names);
}

// Pictures in the website folder that the site doesn't have yet (the editor:
// removed pages, moved there but not published): "removed/screen/<name>.webp" -> URL
let localSheetImages = new Map();
export function setNhdotLocalImages(urls) {
    localSheetImages = urls;
}

// The images of a plan that can go on the map (for the editor): the first
// page of each plan number with images, or the NHDOT sheet
export function planImagesForMap(props, geometry) {
    if (props.File) {
        const sheet = sheetOf(props);
        if (!sheet || !sheet.page) return [];
        const file = props.File, page = Number(props.Page);
        return [{
            key: `NHDOT/${file}-p${String(page).padStart(3, "0")}`,
            src: sheetImage(file, page, "screen/"),
            width: sheet.page.width, height: sheet.page.height,
            title: sheetCaption(sheet.project, sheet.set, page),
            geometry: geometry
        }];
    }
    const pages = deedPagesOnMap(splitList(props.PLAN), geometry);
    return splitList(props.PLAN).map(imagesFor).filter((entry, i, all) => entry && all.indexOf(entry) === i)
        .map(entry => pages.find(item => item.key === entry.pages[0].name));
}

// The NHDOT projects and their sets and pages (for the editor)
export function nhdotSheets() {
    return nhdotFiles;
}

// A plan's NHDOT sheet: { project, set, page (null if that page isn't there) }
function sheetOf(props) {
    const found = nhdotFiles.get(props.File);
    if (!found) return null;
    const page = (found.set.pages || []).find(p => p.page === Number(props.Page)) || null;
    return { project: found.project, set: found.set, page: page };
}

function sheetImage(file, page, folder) {
    const name = nhdotSheetName(file, page);
    const rel = (removedSheets.has(name) ? "removed/" : "") + folder + name + ".webp";
    return localSheetImages.get(rel) || new URL(rel.replace(name + ".webp", encodeURIComponent(name + ".webp")), NHDOT_DIR).href;
}

export function nhdotSheetImage(file, page, thumb) {
    return sheetImage(file, page, thumb ? "thumbs/" : "screen/");
}

function sheetCaption(project, set, page) {
    return `${project.plan} ${set.kind}, page ${page} of ${(set.pages || []).length}`;
}

// The plan placed for a sheet, if any
function planForSheet(file, page) {
    const found = allPlans.find(plan => plan.set === "nhdot" && plan.layer.feature.properties.File === file &&
                                        Number(plan.layer.feature.properties.Page) === page);
    return found ? found.layer : null;
}

function sheetOnMap(file, page, layer) {
    const found = nhdotFiles.get(file);
    const pg = found && (found.set.pages || []).find(p => p.page === page);
    if (!pg || !layer) return null;
    return {
        key: `NHDOT/${file}-p${String(page).padStart(3, "0")}`,
        src: sheetImage(file, page, "screen/"),
        width: pg.width, height: pg.height,
        title: sheetCaption(found.project, found.set, page),
        geometry: layer.feature.geometry
    };
}

// Every page of the sheet's PDF, starting at the sheet; pages that have
// been placed can go on the map
function sheetGallery(props) {
    const sheet = sheetOf(props);
    if (!sheet || !sheet.page) return null;
    // Only the pages that are placed (have a plan): the live site has only
    // their pictures; the PDF link opens the whole set
    const pages = (sheet.set.pages || []).filter(pg => pg === sheet.page || planForSheet(props.File, pg.page));
    return {
        title: clean(props.PlanName) || `${sheet.project.name}, ${sheet.project.route} (${sheet.project.year})`,
        items: pages.map(function (pg) {
            const placed = planForSheet(props.File, pg.page);
            return {
                src: sheetImage(props.File, pg.page, "screen/"),
                thumb: sheetImage(props.File, pg.page, "thumbs/"),
                original: sheet.set.pdf + "#page=" + pg.page,
                originalTitle: "Open NHDOT's PDF at this page (in a new tab)",
                width: pg.width, height: pg.height,
                caption: sheetCaption(sheet.project, sheet.set, pg.page),
                onMap: placed ? () => toggleOnMap(sheetOnMap(props.File, pg.page, placed), true) : undefined
            };
        }),
        start: Math.max(0, pages.indexOf(sheet.page))
    };
}

function nhdotCardHtml(props, full) {
    const sheet = sheetOf(props);
    const project = sheet ? sheet.project : null;
    const name = clean(props.PlanName) || (project ? `${project.name}, ${project.route}` : "NHDOT plan");
    let html = `<div class="plan-info-title">${esc(name)}</div>`;
    html += `<div class="plan-info-owner">NHDOT project ${esc(project ? project.plan.replace(/^NH:/, "") : clean(props.PLAN))}` +
        `${project ? " · " + esc(project.route) : ""} · ${esc(clean(props.Date) || (project ? String(project.year) : ""))}</div>`;
    if (sheet) {
        const of = (sheet.set.pages || []).length;
        const label = `${sheet.set.kind}, page ${props.Page}${of ? " of " + of : ""}` + (clean(props.Sheet) ? ` (sheet ${esc(clean(props.Sheet))})` : "");
        html += `<table class="plan-info-plans"><tr><th>Sheet</th><td>${esc(label)}</td></tr></table>`;
        if (full && sheet.page) {
            const key = `NHDOT/${props.File}-p${String(props.Page).padStart(3, "0")}`;
            const onMap = planOnMapKey() === key;
            html += `<div class="plan-info-actions">` +
                `<a href="#" class="plan-info-onmap" data-sheet-view title="Open it in the gallery">${GALLERY_ICON}Gallery</a>` +
                `<a href="#" class="plan-info-onmap${onMap ? " on" : ""}" data-sheet-onmap title="${onMap ? "Take it off the map" : "Show it on the map, lined up with the outline"}">${MAP_ICON}On map</a>` +
                `<a href="${esc(sheet.set.pdf + "#page=" + props.Page)}" target="_blank" rel="noopener" class="plan-info-onmap" title="NHDOT's PDF, at this page (new tab)">${PDF_ICON}Original PDF</a>` +
                `</div>`;
        } else if (full) {
            html += `<div class="plan-info-images"><a href="${esc(sheet.set.pdf)}" target="_blank" rel="noopener">NHDOT's PDF</a> (no picture of this page yet)</div>`;
        } else if (sheet.page) {
            html += `<div class="plan-info-images">Click the plan to view the sheet</div>`;
        }
    }
    if (full) html += `<button type="button" class="plan-info-close" aria-label="Close">&times;</button>`;
    return html;
}

// Show the chosen plan's images in the gallery: one plan number's pages
// (number), all of them as tiles (no number), or keeping the gallery's
// current layout (layout "same"). Returns false if the plan has none.
let galleryPlan = null;   // The plan whose images the gallery is showing
function openPlanImages(number, layout) {
    if (!pinned) return false;
    const props = pinned.feature.properties;
    if (props.File) {
        const g = sheetGallery(props);
        if (!g) return false;
        openGallery({ title: g.title, items: g.items, start: g.start, layout: layout || "single" });
        galleryPlan = pinned;
        return true;
    }
    const { items, starts } = galleryItems(splitList(props.PLAN), pinned.feature.geometry);
    if (!items.length) return false;
    openGallery({
        title: clean(props.PlanName) || "Survey plan",
        items: items,
        start: number && number in starts ? starts[number] : 0,
        layout: layout || (number ? "single" : "tiles")
    });
    galleryPlan = pinned;
    return true;
}

// While the gallery is open, choosing another plan shows that plan's images
// instead (in the same layout), or a note that it has none (the gallery stays
// open, so choosing one with images shows them again)
function followChoice() {
    if (!isGalleryOpen() || galleryPlan === pinned) return;
    if (!openPlanImages(null, "same")) {
        const props = pinned && pinned.feature ? pinned.feature.properties : {};
        showGalleryMessage(clean(props.PlanName) || "Survey plan", "No images for this plan yet.");
        galleryPlan = pinned;
    }
}

// Card contents: only the details this plan has. Plan numbers and dates are
// paired up row by row when the data has one date per plan; otherwise
// they're listed separately.
function cardHtml(props, full) {
    if (props.File) return nhdotCardHtml(props, full);
    const name = clean(props.PlanName);
    const owner = clean(props.Owner);
    const numbers = splitList(props.PLAN);
    const dates = splitList(props.Date);

    let html = `<div class="plan-info-title">${esc(name || "Survey plan")}</div>`;
    if (owner) html += `<div class="plan-info-owner">${esc(owner)}</div>`;

    let rows;
    if (numbers.length && numbers.length === dates.length) {
        rows = numbers.map((n, i) => `<tr><td>${numberHtml(n, full)}</td><td>${esc(dates[i])}</td><td>${buttonsHtml(n, full)}</td></tr>`);
    } else {
        rows = [];
        if (numbers.length) rows.push(`<tr><th>${numbers.length > 1 ? "Plans" : "Plan"}</th><td>${numbers.map(n => numberHtml(n, full) + " " + buttonsHtml(n, full)).join("<br>")}</td></tr>`);
        if (dates.length) rows.push(`<tr><th>${dates.length > 1 ? "Dates" : "Date"}</th><td>${esc(dates.join(", "))}</td></tr>`);
    }

    const shown = full ? rows : rows.slice(0, PREVIEW_ROWS);
    if (shown.length) html += `<table class="plan-info-plans">${shown.join("")}</table>`;
    if (shown.length < rows.length) {
        html += `<div class="plan-info-more">+ ${rows.length - shown.length} more (click to see all)</div>`;
    }

    const imageCount = galleryItems(numbers).items.length;
    if (imageCount > 1 && full) {
        html += `<a href="#" class="plan-info-view-all" data-view-all>View all ${imageCount} image${imageCount > 1 ? "s" : ""} in gallery</a>`;
    } else if (imageCount && !full) {
        html += `<div class="plan-info-images">${imageCount} image${imageCount > 1 ? "s" : ""}: click the plan to view</div>`;
    }
    if (full) html += `<button type="button" class="plan-info-close" aria-label="Close">&times;</button>`;
    return html;
}

// Color a plan by its state: chosen, under the mouse, or plain
function restyle(layer) {
    if (!layer) return;
    layer.setStyle(layer === pinned ? selectedStyle : layer === hovered ? hoverStyle : plainStyle(layer));
    drawOutlines();
}

// The chosen plan's and the hovered plan's outlines, drawn whole above the others
function drawOutlines() {
    outlineLayer.clearLayers();
    [pinned, hovered].forEach(function (layer) {
        if (!layer || !plansLayer.hasLayer(layer)) return;
        const style = layer === pinned ? selectedStyle : hoverStyle;
        L.geoJSON(layer.feature, {
            pane: "planOutlines", interactive: false, pmIgnore: true, snapIgnore: true,
            style: { color: style.color, weight: style.weight, opacity: 1, fill: false }
        }).addTo(outlineLayer);
    });
}

// A plan that isn't chosen or under the mouse: as it is, or as the search shows it
function plainStyle(layer) {
    const state = searchState(layer.feature.properties, "plans");
    const m = searchMode();
    if (state === "match") return matchStyle;   // Green in every way of showing
    if (state === "other" && m === "ghost") return ghostStyle;
    return layer.plan && layer.plan.set === "nhdot" ? nhdotStyle : planStyle;
}

function placePreview(e) {
    const OFFSET = 16;
    const x = e.originalEvent.clientX, y = e.originalEvent.clientY;
    const w = previewCard.offsetWidth, h = previewCard.offsetHeight;
    // Below-right of the pointer, flipped to the other side near the screen's edges
    previewCard.style.left = (x + OFFSET + w > innerWidth ? Math.max(0, x - OFFSET - w) : x + OFFSET) + "px";
    previewCard.style.top = (y + OFFSET + h > innerHeight ? Math.max(0, y - OFFSET - h) : y + OFFSET) + "px";
}

// Mouse pointing at a plan (pick.js decides which one, when they overlap;
// touch screens skip straight to choosing). No short card for the chosen
// plan: its full card is already docked.
function pointAt(layer, e) {
    if (!canHover.matches || !hoverOn) return;
    if (hovered === layer) {
        if (previewCard.classList.contains("visible")) placePreview(e);
        return;
    }
    endHover();
    hovered = layer;
    restyle(hovered);
    if (hovered === pinned) {
        previewCard.classList.remove("visible");
    } else {
        previewCard.innerHTML = cardHtml(hovered.feature.properties, false);
        previewCard.classList.add("visible");
        placePreview(e);
    }
}

// The mouse has left the plan (or the map, or the window)
function endHover() {
    if (!hovered) return;
    const old = hovered;
    hovered = null;
    restyle(old);
    previewCard.classList.remove("visible");
}

// The mouse leaving the map or the window losing focus ends the hover (pick.js)
map.getContainer().addEventListener("mouseleave", endHover);
window.addEventListener("blur", endHover);
document.addEventListener("visibilitychange", endHover);

// Click or tap on a plan: pick.js chooses among everything there; the editor
// does its own choosing
function onChoose(e) {
    L.DomEvent.stopPropagation(e);   // Not a click on empty map
    if (chooseOverride) return chooseOverride(e);
    pickClick(e);
}

function choosePlan(layer) {
    pin(layer);
    followChoice();
}

function pin(layer) {
    const old = pinned;
    pinned = layer;
    restyle(old);
    restyle(pinned);
    previewCard.classList.remove("visible");
    // With a plan's image on the map, choosing another plan shows that
    // plan's first image instead, or takes the image off if it has none
    if (old !== layer && planOnMapKey()) {
        const item = firstImageOnMap(layer);
        if (item) showPlanOnMap(item);
        else hidePlanOnMap();
    }
    showDocked();
    dockedCard.scrollTop = 0;
    // A marker's card closes (markers.js); an open history lists the histories (history.js)
    const props = layer && layer.feature ? layer.feature.properties : {};
    map.fire("planchosen", { historyTitle: clean(props.PlanName) || "Survey plan" });
}

// Double click or double tap on a plan: chosen as by a single click (which
// has already happened), and its images open in the gallery if it has any.
// It doesn't zoom the map.
function onDoubleClick(e) {
    L.DomEvent.stopPropagation(e);
    if (chooseOverride) return;
    pickDouble(e);
}

function openPlan(layer) {
    if (pinned !== layer) choosePlan(layer);
    if (isGalleryOpen() && galleryPlan === pinned) return;
    openPlanImages(null, isGalleryOpen() ? "same" : "tiles");
}

// ---------- Picking (pick.js) ----------

registerPick({
    key: "plans",
    on: () => pickingOn && map.hasLayer(plansLayer),
    hits: function (latlng) {
        const found = [];
        allPlans.forEach(function (plan) {
            const b = plan.box;
            if (latlng.lng < b[0] || latlng.lng > b[2] || latlng.lat < b[1] || latlng.lat > b[3]) return;
            if (!plansLayer.hasLayer(plan.layer)) return;
            if (insideGeometry(latlng.lng, latlng.lat, plan.layer.feature.geometry)) found.push({ item: plan.layer, size: plan.area });
        });
        return found;
    },
    hover: (layer, e) => (layer ? pointAt(layer, e) : endHover()),
    choose: choosePlan,
    open: openPlan,
    chosen: () => pinned
});

function showDocked() {
    dockedCard.innerHTML = cardHtml(pinned.feature.properties, true);
    dockedCard.classList.add("visible");
    checkCardCovered();
}

function unpin() {
    const old = pinned;
    pinned = null;
    restyle(old);
    dockedCard.classList.remove("visible");
}

// ---------- For the boundary markers (markers.js) ----------

// The gallery's images for these plan numbers (and where each plan starts)
export function planGalleryItems(numbers) {
    return galleryItems(numbers);
}

export function planHasImages(number) {
    return !!imagesFor(number);
}

// The plan whose card is open, for a shared link (share.js)
export function chosenPlanId() {
    return pinned ? pinned.feature.properties.id : null;
}

// Close this card when a marker's card opens (they share the corner)
export function unpinPlan() {
    if (pinned) unpin();
}

// ---------- For the landmarks' histories (history.js) ----------

// A plan: [words](plan:D-12345). Zooms to it; if it's showing, its card
// opens; its images open in the gallery. False if no plan has that number.
export function openPlanByNumber(number) {
    const key = matchKey(number);
    const plan = allPlans.find(p => splitList(p.layer.feature.properties.PLAN).some(n => matchKey(n) === key));
    if (!plan) return false;
    map.fitBounds(plan.layer.getBounds(), { maxZoom: 18, padding: [60, 60] });
    if (plansLayer.hasLayer(plan.layer) && map.hasLayer(plansLayer)) {
        pin(plan.layer);
        openPlanImages(null, "tiles");
    } else {
        // Plans are off (or it's outside the years): its outline shows for a while
        const outline = L.geoJSON(plan.layer.feature, { style: Object.assign({ weight: 4, opacity: 1, fillOpacity: 0.1 }, highlight("chosen", false)), interactive: false, pmIgnore: true });
        outline.addTo(map);
        setTimeout(() => map.removeLayer(outline), 6000);
        const { items, starts } = galleryItems([number].concat(splitList(plan.layer.feature.properties.PLAN)), plan.layer.feature.geometry);
        if (items.length) openGallery({ title: clean(plan.layer.feature.properties.PlanName) || "Survey plan " + number, items: items, start: starts[number] || 0, layout: "tiles" });
    }
    return true;
}

const canHover = window.matchMedia("(hover: hover)");

dockedCard.addEventListener("click", function (e) {
    if (e.target.closest(".plan-info-close")) unpin();
    if (!pinned) return;
    const registry = e.target.closest("[data-registry]");
    if (registry) {   // Opens the registry's search (its own link); the number goes on the clipboard
        copyRegistryNumber(registry);
        return;
    }
    const props = pinned.feature.properties;
    const onMap = e.target.closest("[data-onmap]");
    if (onMap) {
        e.preventDefault();
        const entry = imagesFor(onMap.dataset.onmap);
        if (entry) toggleOnMap(deedPageOnMap(splitList(props.PLAN), entry.pages[0].name, pinned.feature.geometry));
        return;
    }
    if (e.target.closest("[data-sheet-onmap]")) {
        e.preventDefault();
        toggleOnMap(sheetOnMap(props.File, Number(props.Page), pinned));
        return;
    }
    if (e.target.closest("[data-sheet-view]")) {
        e.preventDefault();
        openPlanImages(null, "single");
        return;
    }
    const link = e.target.closest("[data-plan], [data-view-all]");
    if (link) {
        e.preventDefault();
        openPlanImages(link.dataset.plan || null);
    }
});

function copyRegistryNumber(btn) {
    const doc = btn.dataset.registry;
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(doc).then(function () {
        const label = btn.lastChild;
        if (!label || label.nodeType !== 3) return;
        label.textContent = doc + " copied";
        btn.classList.add("on");
        setTimeout(function () { label.textContent = "Reg. of Deeds"; btn.classList.remove("on"); }, 4000);
    }).catch(() => { /* Not copied: they can type it */ });
}

// A tap or click on empty map closes the docked card, except a tap that
// just closes the open basemap list (the list closes as the tap starts, so
// note whether it was open before that)
let tapClosedList = false;
window.addEventListener("pointerdown", function () {
    tapClosedList = layersBox.classList.contains("leaflet-control-layers-expanded");
}, true);

map.on("click", function () {
    if (tapClosedList) return;
    if (pinned) unpin();
    if (planOnMapKey() && !chooseOverride) hidePlanOnMap();   // Not in the editor
});

// The open basemap list can reach down over the docked card (mostly on
// phones); then the card steps out of the way until the list closes
const layersBox = document.querySelector(".leaflet-control-layers");

function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function checkCardCovered() {
    const listOpen = layersBox.classList.contains("leaflet-control-layers-expanded");
    const covered = listOpen && dockedCard.classList.contains("visible") &&
                    overlaps(layersBox.getBoundingClientRect(), dockedCard.getBoundingClientRect());
    dockedCard.classList.toggle("covered", covered);
}

new MutationObserver(checkCardCovered).observe(layersBox, { attributes: true, attributeFilter: ["class"] });
map.on("resize", checkCardCovered);

// ---------- Year range slider ----------

const yearSlider = document.createElement("div");
yearSlider.className = "plan-years map-slider";
document.body.appendChild(yearSlider);

let builtLabelStep = 0;   // Years between labelled marks on the slider as built

// Label every decade when there's room, otherwise every 20 years (every 50
// or 100 over the longer range)
function labelStep() {
    const tall = yearSlider.clientHeight >= 300;
    return LAST_YEAR - firstYear > 150 ? (tall ? 50 : 100) : (tall ? 10 : 20);
}

function buildYearSlider() {
    const step = labelStep();
    if (yearSlider.noUiSlider) yearSlider.noUiSlider.destroy();
    builtLabelStep = step;

    const decades = [];
    for (let y = firstYear; y <= LAST_YEAR; y += 10) decades.push(y);

    noUiSlider.create(yearSlider, {
        range: { min: firstYear, max: LAST_YEAR },
        orientation: "vertical",          // Oldest at the top
        start: [yearFrom, yearTo],
        step: 1,
        connect: true,
        tooltips: true,                   // Styled as big year labels beside the handles (plans.css)
        format: { to: v => String(Math.round(v)), from: Number },
        pips: {
            mode: "values",
            values: decades,
            density: 100,
            filter: v => (v % step === 0 ? 1 : 0)   // 1: labelled mark, 0: mark only
        }
    });

    yearSlider.noUiSlider.on("update", function (values) {
        yearFrom = Number(values[0]);
        yearTo = Number(values[1]);
        applyYears();
        hideLabelsNearHandles();
        map.fire("yearschange");   // Landmarks (landmarks.js)
    });

    // Remember the range once the user lets go
    yearSlider.noUiSlider.on("change", function () {
        saveSettings({ planYears: [yearFrom, yearTo] });
    });
}

// The handles' big year labels sit where the decade labels are; hide decade
// labels they'd overlap
function hideLabelsNearHandles() {
    const CLEARANCE = 20;   // Pixels between a handle's label and a decade label
    const yearsNear = CLEARANCE * (LAST_YEAR - firstYear) / Math.max(1, yearSlider.clientHeight);
    yearSlider.querySelectorAll(".noUi-value").forEach(function (el) {
        const v = Number(el.textContent);
        el.classList.toggle("near-handle", Math.abs(v - yearFrom) < yearsNear || Math.abs(v - yearTo) < yearsNear);
    });
}

// Build when first shown, and again if its height changes which marks get labels
// (it's hidden while Plans is off, and on phones while the settings are open)
new ResizeObserver(function () {
    requestAnimationFrame(function () {   // After this layout pass
        if (!yearSlider.clientHeight) return;
        if (labelStep() !== builtLabelStep) buildYearSlider();
        else hideLabelsNearHandles();         // Spacing changed
    });
}).observe(yearSlider);

// Year labels: dark text over light maps, light text over dark maps (same test as the mono walls)
function updateContrast() {
    yearSlider.classList.toggle("on-dark", isMapDark());
}
map.on("baselayerchange", updateContrast);
map.on("lidarchange", updateContrast);
updateContrast();

// The years on the slider now
export function yearRange() {
    return [yearFrom, yearTo];
}

// Reach back to EARLIEST_YEAR (Landmarks on) or not. A handle at the old top
// moves to the new one; handles above the new top come down to it.
export function setYearFloor(early) {
    const floor = early ? EARLIEST_YEAR : FIRST_YEAR;
    if (floor === firstYear) return;
    if (yearFrom === firstYear) yearFrom = early && savedFrom < FIRST_YEAR ? savedFrom : floor;
    if (yearFrom < floor) yearFrom = floor;
    if (yearTo < floor) yearTo = floor;
    firstYear = floor;
    if (yearSlider.noUiSlider) buildYearSlider();
    applyYears();
    map.fire("yearschange");
}

// ---------- On / off ----------

// Plans: "ALL", "DEEDS", "NHDOT" or "OFF"
export function setPlans(val) {
    val = planChoice(val) || "OFF";
    const on = (val !== "OFF");
    onlySet = setOf(val);
    applyYears();
    if (on && !map.hasLayer(plansLayer)) plansLayer.addTo(map);
    if (!on && map.hasLayer(plansLayer)) {
        map.removeLayer(plansLayer);
        endHover();
        unpin();
    }
    document.body.classList.toggle("plans-on", on);
    map.fire("planschange");   // Shows the year slider (plans.css)
    saveSettings({ plans: val });
}
