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
//   - Plan numbers with scanned images (assets/images/plans/, indexed in
//     app/data/PlanImages.json by tools/build_plan_images.py) are links in the
//     full card: one opens the gallery (assets/gallery/) at that plan, with the
//     area's other plans a step away; "View all" opens them all as tiles.

import { highlight } from "./highlight.js";
import { map } from "./map.js";
import { saved, saveSettings, sharedPick } from "./settings.js";
import { fetchJSON } from "./utils.js";
import { isMapDark } from "./lidar.js";
import { preset } from "./presets.js";
import { openGallery, isGalleryOpen, showGalleryMessage } from "../../assets/gallery/gallery.js";
import { registerSearch, searchState, searchMode, searchDataChanged } from "./search.js";
import { registerPick, pickClick, pickDouble, pickingOn, insideGeometry, measureGeometry } from "./pick.js";

// ---------- Settings ----------

// Year range on the slider. The plans run from 1911 to 2023.
const FIRST_YEAR = 1910;
const LAST_YEAR = 2030;

function isYearRange(y) {
    return Array.isArray(y) && y.length === 2 &&
           y.every(n => Number.isInteger(n) && n >= FIRST_YEAR && n <= LAST_YEAR) && y[0] <= y[1];
}

// Saved choices, or this page's defaults (presets.js)
// Plans: "ALL", "IMAGES" (only plans with images) or "OFF". "ON" is the old name for "ALL".
function planChoice(val) {
    if (val === "ON") return "ALL";
    return ["ALL", "IMAGES", "OFF"].includes(val) ? val : null;
}
export const startPlans = planChoice(saved.plans) || planChoice(preset.defaults.plans) || "OFF";
let onlyWithImages = (startPlans === "IMAGES");
let [yearFrom, yearTo] = isYearRange(saved.planYears) ? saved.planYears : [FIRST_YEAR, LAST_YEAR];

// ---------- Plan outlines ----------

// Plain, under the mouse, and chosen (clicked or tapped; its card is docked)
const planStyle     = { color: "yellow",  weight: 2, opacity: 0.7, fillColor: "yellow",  fillOpacity: 0.3 };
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
// "w/PNGs", when at least one of its plan numbers has images, and with a
// search set to "Hide others", when it matches)
function applyYears() {
    const hideOthers = searchMode() === "hide";
    allPlans.forEach(function (plan) {
        const props = plan.layer.feature.properties;
        plan.inFilters = plan.years.some(y => y >= yearFrom && y <= yearTo) &&
                         (!onlyWithImages || hasImages(props));
        const show = plan.inFilters && !(hideOthers && searchState(props, "plans") === "other");
        if (show && !plansLayer.hasLayer(plan.layer)) { plansLayer.addLayer(plan.layer); restyle(plan.layer); }
        if (!show && plansLayer.hasLayer(plan.layer)) plansLayer.removeLayer(plan.layer);
    });
    if (hovered && !plansLayer.hasLayer(hovered)) endHover();
    if (pinned && !plansLayer.hasLayer(pinned)) unpin();
    map.fire("planschange");   // For the editor (edit.js)
}

function addPlans(data) {
    // Biggest first, so smaller plans are drawn on top of the ones around them
    const sized = (data.features || []).map(f => ({ f: f, area: f.geometry ? measureGeometry(f.geometry).area : 0 }));
    sized.sort((a, b) => b.area - a.area);
    data = Object.assign({}, data, { features: sized.map(s => s.f) });
    L.geoJSON(data, {
        pane: "plans",
        style: planStyle,
        snapIgnore: true,   // The editor (edit.js) has its own layer to snap to
        pmIgnore: true,
        onEachFeature: function (feature, layer) {
            const plan = Object.assign({ layer: layer, years: planYears(feature.properties) }, measureGeometry(feature.geometry));
            allPlans.push(plan);
            planOf.set(feature.properties, plan);
            layer.plan = plan;
            layer.on({ click: onChoose, dblclick: onDoubleClick });
        }
    });
    applyYears();
    // A shared link's plan (settings.js): its card opens, if it's showing
    if (sharedPick && sharedPick.kind === "plan" && !dataReplaced) {
        plansLayer.eachLayer(function (layer) {
            if (layer.feature.properties.id === sharedPick.id) pin(layer);
        });
    }
}

let dataReplaced = false;
fetchJSON(new URL("../data/HampsteadPlans.geojson", import.meta.url), function (data) {
    if (!dataReplaced) addPlans(data);
});

// ---------- For the editor (edit.js) ----------

// Draw these plans instead of the ones loaded from the site
export function setPlansData(data) {
    dataReplaced = true;
    endHover();
    unpin();
    allPlans.forEach(function (plan) { plansLayer.removeLayer(plan.layer); });
    allPlans.length = 0;
    addPlans(data);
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

const IMAGES_DIR = new URL("../../assets/images/plans/", import.meta.url);
let planImages = {};   // Match key -> { label, pages: [{ name, file, page, of }] }

fetchJSON(new URL("../data/PlanImages.json", import.meta.url), function (data) {
    planImages = data.images || {};
    if (onlyWithImages) applyYears();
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

function hasImages(props) {
    return splitList(props.PLAN).some(imagesFor);
}

function imageUrl(folder, name) {
    return new URL(folder + encodeURIComponent(name), IMAGES_DIR).href;
}

// The gallery's images for a plan area: every page of every plan number that
// has images, in the card's order; starts[number] is where that plan begins
function galleryItems(numbers) {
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
                caption: entry.pages.length > 1 || p.of > 1 ? `${number}, page ${p.page} of ${p.of}` : number
            });
        });
    });
    return { items: items, starts: starts };
}

// A plan number, as a link to its images when it has any (full card only)
function numberHtml(number, full) {
    const entry = imagesFor(number);
    if (!entry || !full) return esc(number);
    const pages = entry.pages.length > 1 ? ` <span class="plan-info-pages">${entry.pages.length} pages</span>` : "";
    return `<a href="#" class="plan-info-link" data-plan="${esc(number)}" title="View this plan">${esc(number)}</a>${pages}`;
}

// Show the chosen plan's images in the gallery: one plan number's pages
// (number), all of them as tiles (no number), or keeping the gallery's
// current layout (layout "same"). Returns false if the plan has none.
let galleryPlan = null;   // The plan whose images the gallery is showing
function openPlanImages(number, layout) {
    if (!pinned) return false;
    const props = pinned.feature.properties;
    const { items, starts } = galleryItems(splitList(props.PLAN));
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
    const name = clean(props.PlanName);
    const owner = clean(props.Owner);
    const numbers = splitList(props.PLAN);
    const dates = splitList(props.Date);

    let html = `<div class="plan-info-title">${esc(name || "Survey plan")}</div>`;
    if (owner) html += `<div class="plan-info-owner">${esc(owner)}</div>`;

    let rows;
    if (numbers.length && numbers.length === dates.length) {
        rows = numbers.map((n, i) => `<tr><td>${numberHtml(n, full)}</td><td>${esc(dates[i])}</td></tr>`);
    } else {
        rows = [];
        if (numbers.length) rows.push(`<tr><th>${numbers.length > 1 ? "Plans" : "Plan"}</th><td>${numbers.map(n => numberHtml(n, full)).join(", ")}</td></tr>`);
        if (dates.length) rows.push(`<tr><th>${dates.length > 1 ? "Dates" : "Date"}</th><td>${esc(dates.join(", "))}</td></tr>`);
    }

    const shown = full ? rows : rows.slice(0, PREVIEW_ROWS);
    if (shown.length) html += `<table class="plan-info-plans">${shown.join("")}</table>`;
    if (shown.length < rows.length) {
        html += `<div class="plan-info-more">+ ${rows.length - shown.length} more (click to see all)</div>`;
    }

    const imageCount = galleryItems(numbers).items.length;
    if (imageCount > 1 && full) {
        html += `<a href="#" class="plan-info-view-all" data-view-all>View all ${imageCount} image${imageCount > 1 ? "s" : ""}</a>`;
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
    return planStyle;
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
    showDocked();
    dockedCard.scrollTop = 0;
    map.fire("planchosen");   // A marker's card closes (markers.js)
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

const canHover = window.matchMedia("(hover: hover)");

dockedCard.addEventListener("click", function (e) {
    if (e.target.closest(".plan-info-close")) unpin();
    const link = e.target.closest("[data-plan], [data-view-all]");
    if (link) {
        e.preventDefault();
        openPlanImages(link.dataset.plan || null);
    }
});

// A tap or click on empty map closes the docked card, except a tap that
// just closes the open basemap list (the list closes as the tap starts, so
// note whether it was open before that)
let tapClosedList = false;
window.addEventListener("pointerdown", function () {
    tapClosedList = layersBox.classList.contains("leaflet-control-layers-expanded");
}, true);

map.on("click", function () {
    if (pinned && !tapClosedList) unpin();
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

// Label every decade when there's room, otherwise every 20 years
function labelStep() {
    return yearSlider.clientHeight >= 300 ? 10 : 20;
}

function buildYearSlider() {
    const step = labelStep();
    if (yearSlider.noUiSlider) yearSlider.noUiSlider.destroy();
    builtLabelStep = step;

    const decades = [];
    for (let y = FIRST_YEAR; y <= LAST_YEAR; y += 10) decades.push(y);

    noUiSlider.create(yearSlider, {
        range: { min: FIRST_YEAR, max: LAST_YEAR },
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
    const yearsNear = CLEARANCE * (LAST_YEAR - FIRST_YEAR) / Math.max(1, yearSlider.clientHeight);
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

// ---------- On / off ----------

// Plans: "ALL", "IMAGES" or "OFF"
export function setPlans(val) {
    val = planChoice(val) || "OFF";
    const on = (val !== "OFF");
    onlyWithImages = (val === "IMAGES");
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
