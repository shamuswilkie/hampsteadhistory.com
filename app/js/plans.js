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

import { map } from "./map.js";
import { saved, saveSettings } from "./settings.js";
import { fetchJSON } from "./utils.js";
import { isMapDark } from "./lidar.js";
import { preset } from "./presets.js";
import { openGallery } from "../../assets/gallery/gallery.js";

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
const hoverStyle    = { color: "#FF8F00", weight: 4, opacity: 1,   fillColor: "#FF8F00", fillOpacity: 0.5 };
const selectedStyle = { color: "#00B7FF", weight: 4, opacity: 1,   fillColor: "#00B7FF", fillOpacity: 0.45 };

// Plans get their own pane: above the LiDAR (420), below the walls (450)
map.createPane("plans").style.zIndex = 430;

const plansLayer = L.featureGroup();  // The plans within the year range
const allPlans = [];                  // { layer, years } for every plan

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

// Every year a plan was drawn or revised (from its Date field; DECADE if none)
function planYears(props) {
    const years = splitList(props.Date).map(yearOf).filter(Boolean);
    if (!years.length && props.DECADE) years.push(Number(props.DECADE));
    return years;
}

// A plan shows when any of its years is within the range (and, with
// "w/PNGs", when at least one of its plan numbers has images)
function applyYears() {
    allPlans.forEach(function (plan) {
        const show = plan.years.some(y => y >= yearFrom && y <= yearTo) &&
                     (!onlyWithImages || hasImages(plan.layer.feature.properties));
        if (show && !plansLayer.hasLayer(plan.layer)) plansLayer.addLayer(plan.layer);
        if (!show && plansLayer.hasLayer(plan.layer)) plansLayer.removeLayer(plan.layer);
    });
    if (hovered && !plansLayer.hasLayer(hovered)) endHover();
    if (pinned && !plansLayer.hasLayer(pinned)) unpin();
}

fetchJSON(new URL("../data/HampsteadPlans.geojson", import.meta.url), function (data) {
    L.geoJSON(data, {
        pane: "plans",
        style: planStyle,
        onEachFeature: function (feature, layer) {
            allPlans.push({ layer: layer, years: planYears(feature.properties) });
            layer.on({ mouseover: onPointAt, mousemove: onPointerMove, click: onChoose });
        }
    });
    applyYears();
});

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

function openPlanImages(number) {
    if (!pinned) return;
    const props = pinned.feature.properties;
    const { items, starts } = galleryItems(splitList(props.PLAN));
    openGallery({
        title: clean(props.PlanName) || "Survey plan",
        items: items,
        start: number && number in starts ? starts[number] : 0,
        layout: number ? "single" : "tiles"
    });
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
    layer.setStyle(layer === pinned ? selectedStyle : layer === hovered ? hoverStyle : planStyle);
    if (layer === pinned || layer === hovered) layer.bringToFront();
}

function placePreview(e) {
    const OFFSET = 16;
    const x = e.originalEvent.clientX, y = e.originalEvent.clientY;
    const w = previewCard.offsetWidth, h = previewCard.offsetHeight;
    // Below-right of the pointer, flipped to the other side near the screen's edges
    previewCard.style.left = (x + OFFSET + w > innerWidth ? Math.max(0, x - OFFSET - w) : x + OFFSET) + "px";
    previewCard.style.top = (y + OFFSET + h > innerHeight ? Math.max(0, y - OFFSET - h) : y + OFFSET) + "px";
}

// Mouse pointing at a plan (touch screens skip straight to onChoose).
// No short card for the chosen plan: its full card is already docked.
function onPointAt(e) {
    if (!canHover.matches) return;
    if (hovered !== e.target) endHover();
    hovered = e.target;
    restyle(hovered);
    if (hovered === pinned) {
        previewCard.classList.remove("visible");
    } else {
        previewCard.innerHTML = cardHtml(hovered.feature.properties, false);
        previewCard.classList.add("visible");
        placePreview(e);
    }
}

function onPointerMove(e) {
    if (hovered && previewCard.classList.contains("visible")) placePreview(e);
}

// The mouse has left the plan (or the map, or the window)
function endHover() {
    if (!hovered) return;
    const old = hovered;
    hovered = null;
    restyle(old);
    previewCard.classList.remove("visible");
}

// Leaflet's "mouseout" can go missing (e.g. when the mouse leaves the window,
// or another app takes over), which left plans stuck highlighted. Instead,
// any mouse movement that isn't over the hovered plan ends the hover, as do
// the mouse leaving the map and the window losing focus.
map.on("mousemove", function (e) {
    if (hovered && e.originalEvent.target !== hovered.getElement()) endHover();
});
map.getContainer().addEventListener("mouseleave", endHover);
window.addEventListener("blur", endHover);
document.addEventListener("visibilitychange", endHover);

// Click or tap on a plan: choose it and dock its card
function onChoose(e) {
    L.DomEvent.stopPropagation(e);   // Not a click on empty map
    const old = pinned;
    pinned = e.target;
    restyle(old);
    restyle(pinned);
    previewCard.classList.remove("visible");
    showDocked();
    dockedCard.scrollTop = 0;
}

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
    document.body.classList.toggle("plans-on", on);   // Shows the year slider (plans.css)
    saveSettings({ plans: val });
}
