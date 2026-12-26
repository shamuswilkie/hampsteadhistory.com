// Hampstead Stone Walls
// Each wall is drawn as a row of touching round "stones": a dotted line whose
// dots are as wide as their spacing. Sparse walls (Sparse: true in the data)
// have a half-stone gap between stones. A second, slightly larger dark dot drawn
// underneath each stone gives it an outline. Small stones (zoomed out) get a
// thin, see-through outline instead, so the dark doesn't swamp the stone's
// color (yellow and white walls looked black). "Not There" (and "Not There Assumed") walls are drawn solid
// on their own layer, and that whole layer is faded (see restyleWalls).
// The Mono/Color/Off buttons and the legend are in panel.js.

import { map } from "./map.js";
import { saved, saveSettings } from "./settings.js";
import { fetchJSON } from "./utils.js";
import { isMapDark } from "./lidar.js";
import { preset } from "./presets.js";
import { registerSearch, searchState, searchMode, searchDataChanged } from "./search.js";
import { HIGHLIGHT } from "./highlight.js";

// Saved choice, or this page's default (presets.js)
export const startWalls = ["MONO", "COLOR", "OFF"].includes(saved.walls) ? saved.walls : preset.defaults.walls;

let stonewallUseMono = false;

// Mono walls are white over dark basemaps or a strong LiDAR overlay, otherwise black
function getMonoWallColor() {
    return isMapDark() ? "#FFFFFF" : walkedColor;   // Black walls: gray with a black edge
}

// Customize "Not There" fill color, outline color, and overall transparency
const notThereFillColor        = "#848484";
const notThereOutlineColor     = "#333333"; // Change to any hex color (e.g., "#555555", "#8B0000", etc.)
const notThereOpacity          = 0.45;      // Used in Color mode
const notThereMonoWhiteOpacity = 0.25;      // Used in Mono mode when walls are white
const notThereMonoBlackOpacity = 0.35;      // Used in Mono mode when walls are black
const walkedColor              = "#6E6E6E"; // Walked stones: gray with a black edge
const blackOutlineColor        = "#555555"; // Outline for black (Mono) stones
const stoneOutlineColor        = "#111111"; // Outline for all other stones

function StonewallColor(s) {
    if (stonewallUseMono) return getMonoWallColor();

    // "Deed" and "Not There Assumed" are being cleaned up; until then they're
    // drawn like Plan and Not There
    return s === "Walked"            ? walkedColor :
           s === "Visual"            ? "yellow" :
           s === "Plan"              ? "white" :
           s === "Lidar"             ? "cyan" :
           s === "Deed"              ? "white" :
           isNotThereStatus(s)       ? notThereFillColor :
           s === "Structure"         ? "magenta" :
           "#FF8C00";                        // Not a known status (not in the legend): orange
}

// Legend rows for Color mode (drawn by panel.js); keep in step with StonewallColor
export const legendEntries = [
    { label: "Walked",       color: walkedColor, outline: "#000000" },
    { label: "Visual",       color: "yellow" },
    { label: "Plan",         color: "white" },
    { label: "LiDAR",        color: "cyan" },
    { label: "Not There",    color: notThereFillColor, outline: notThereOutlineColor, opacity: notThereOpacity },
    { label: "Structure",    color: "magenta" }
];

// Stone diameter in pixels for the current zoom: doubles with each zoom level
// (50px at zoom 18), clamped between 1.5px when zoomed out and 8px close in.
// The 8px maximum is reached a little above zoom 15.
function getStoneDiameter() {
    const diameter = 50 * Math.pow(2, map.getZoom() - 18);
    return Math.max(1.5, Math.min(8, diameter));
}

function isNotThereStatus(s) {
    return s === "Not There" || s === "Not There Assumed";
}

function isNotThere(feature) {
    return isNotThereStatus(feature.properties.STATUS);
}

// Style shared by the stones and their outlines: round dots spaced one stone
// apart (touching), or one and a half apart for sparse walls
// Below this diameter (pixels) a stone's outline is thin and see-through
const SMALL_STONE_PX = 6;

function stoneStyle(feature, isOutline) {
    const d = getStoneDiameter();
    const spacing = feature.properties.Sparse === true ? d * 1.5 : d;
    const small = d < SMALL_STONE_PX;
    // Outline: a ring of "rim" pixels around a stone "inner" wide. Small
    // stones: the whole stone, with half a pixel of half-dark around it
    const rim = small ? 0.5 : Math.max(1, d * 0.2);
    const inner = small ? d : Math.max(0.5, d - rim);
    const rimOpacity = small ? 0.5 : 1;
    const color = StonewallColor(feature.properties.STATUS);
    const isBlack = (color === "black" || color === "#000000");
    const isGray = color === walkedColor;   // Walked, or Mono on a light map

    let outlineColor = (isNotThere(feature) && !stonewallUseMono) ? notThereOutlineColor :
                         isGray ? "#000000" : isBlack ? blackOutlineColor : stoneOutlineColor;

    // Search (search.js, editor only): a match gets a thick green rim (however
    // the matches show); the others turn gray (ghost) or go (hide)
    const found = searchState(feature.properties, "walls");
    const how = searchMode();
    let opacity = 1, outlineWeight = small ? d + 2 * rim : d + rim, stoneColor = color;
    if (found === "match") { outlineColor = HIGHLIGHT.match.edge; outlineWeight = d + Math.max(3, d * 0.6); }
    if (found === "other" && how === "ghost") { stoneColor = "#BDBDBD"; outlineColor = "#7A7A7A"; opacity = 0.7; }
    if (found === "other" && how === "hide") opacity = 0;

    return {
        color: isOutline ? outlineColor : stoneColor,
        weight: isOutline ? outlineWeight : inner,  // Dot sizes
        dashArray: `0, ${spacing}`,              // Zero-length dashes = dots, spacing apart
        lineCap: "round",
        opacity: isOutline && found !== "match" ? opacity * rimOpacity : opacity,
        interactive: false                       // No mouse hit-testing
    };
}

function StoneOutlineStyle(feature) { return stoneStyle(feature, true); }
function StoneStyle(feature)        { return stoneStyle(feature, false); }

// Walls get their own panes, above the LiDAR and the plans. Walls don't
// respond to the mouse, so taps and hovers pass through them to the plans.
["walls", "wallsNotThere"].forEach(function (name, i) {
    const pane = map.createPane(name);
    pane.style.zIndex = 450 + i;
    pane.style.pointerEvents = "none";
});

// Outlines + stones for the walls that pass the filter, drawn on one canvas in
// the given pane. Outlines are listed first so the stones draw on top of them.
function makeWallLayers(pane, filter) {
    const renderer = L.canvas({ pane: pane });
    return [
        L.geoJSON(null, { style: StoneOutlineStyle, renderer: renderer, filter: filter, snapIgnore: true, pmIgnore: true }),
        L.geoJSON(null, { style: StoneStyle,        renderer: renderer, filter: filter, snapIgnore: true, pmIgnore: true })
    ];
}

const wallLayers = [
    ...makeWallLayers("walls", function (f) { return !isNotThere(f); }),
    ...makeWallLayers("wallsNotThere", isNotThere)
];
const stonewallLayer = L.featureGroup(wallLayers);

// The GeoJSON is fetched once; the walls start hidden until Mono or Color is chosen
// (The address is relative to this file, so it works from any page)
let dataReplaced = false;
fetchJSON(new URL("../data/StoneWalls.geojson", import.meta.url), function (data) {
    if (!dataReplaced) wallLayers.forEach(function (layer) { layer.addData(data); });
});

// For the editor (edit.js): draw these walls instead of the ones loaded from the site
export { getStoneDiameter };

export function setWallsData(data) {
    dataReplaced = true;
    wallLayers.forEach(function (layer) {
        layer.clearLayers();
        layer.addData(data);
    });
    searchDataChanged();
}

// Search (search.js): walls are searched in the editor only
registerSearch({
    key: "walls", one: "wall", many: "walls", editorOnly: true, order: 1,
    hint: "Walls: plan numbers, status",
    fields: [
        { field: "Plan", label: "Wall plan number", list: true },
        { field: "STATUS", label: "Wall status" }
    ],
    features: function () {
        const all = [];
        [wallLayers[0], wallLayers[2]].forEach(layer => layer.eachLayer(l => all.push(l.feature.properties)));
        return all;
    },
    shown: () => map.hasLayer(stonewallLayer),
    on: () => map.hasLayer(stonewallLayer)
});

map.on("searchchange", function () {
    if (map.hasLayer(stonewallLayer)) restyleWalls();
});

export function wallsShown() {
    return map.hasLayer(stonewallLayer);
}

// Mono color the walls were last drawn with, so Mono walls are only redrawn
// when they actually need to switch between black and white
let drawnMonoColor = null;

// Re-apply colors and sizes (after a mode, basemap, LiDAR, opacity or zoom change)
function restyleWalls() {
    wallLayers.forEach(function (layer) { layer.setStyle(layer.options.style); });
    drawnMonoColor = getMonoWallColor();

    // Fade the "Not There" layer as a whole, so each stone keeps its outline
    map.getPane("wallsNotThere").style.opacity =
        !stonewallUseMono ? notThereOpacity :
        drawnMonoColor !== "#FFFFFF" ? notThereMonoBlackOpacity : notThereMonoWhiteOpacity;
}

// Re-apply Mono color whenever the basemap, LiDAR, or its opacity changes
function refreshMonoWalls() {
    if (stonewallUseMono && map.hasLayer(stonewallLayer) && getMonoWallColor() !== drawnMonoColor) {
        restyleWalls();
    }
}

map.on("baselayerchange", refreshMonoWalls);
map.on("lidarchange", refreshMonoWalls);

// Recalculate stone size and spacing whenever zoom changes
map.on("zoomend", function () {
    if (map.hasLayer(stonewallLayer)) restyleWalls();
});

// Stone walls: "MONO", "COLOR" or "OFF"
export function setWalls(val) {
    if (val === "OFF") {
        if (map.hasLayer(stonewallLayer)) map.removeLayer(stonewallLayer);
    } else {
        stonewallUseMono = (val === "MONO");
        restyleWalls();
        if (!map.hasLayer(stonewallLayer)) stonewallLayer.addTo(map);
    }
    saveSettings({ walls: val });
    map.fire("wallschange");   // For the editor (edit.js)
}
