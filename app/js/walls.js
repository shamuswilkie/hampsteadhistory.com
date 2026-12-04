// Hampstead Stone Walls
// Each wall is drawn as a row of touching round "stones": a dotted line whose
// dots are as wide as their spacing. A second, slightly larger dark dot drawn
// underneath each stone gives it an outline. "Not There" walls are drawn solid
// on their own layer, and that whole layer is faded (see restyleWalls).
// The Mono/Color/Off buttons and the legend are in panel.js.

import { map } from "./map.js";
import { saved, saveSettings } from "./settings.js";
import { fetchJSON } from "./utils.js";
import { isMapDark } from "./lidar.js";
import { preset } from "./presets.js";

// Saved choice, or this page's default (presets.js)
export const startWalls = ["MONO", "COLOR", "OFF"].includes(saved.walls) ? saved.walls : preset.defaults.walls;

let stonewallUseMono = false;

// Mono walls are white over dark basemaps or a strong LiDAR overlay, otherwise black
function getMonoWallColor() {
    return isMapDark() ? "#FFFFFF" : "#000000";
}

// Customize "Not There" fill color, outline color, and overall transparency
const notThereFillColor        = "#848484";
const notThereOutlineColor     = "#333333"; // Change to any hex color (e.g., "#555555", "#8B0000", etc.)
const notThereOpacity          = 0.45;      // Used in Color mode
const notThereMonoWhiteOpacity = 0.25;      // Used in Mono mode when walls are white
const notThereMonoBlackOpacity = 0.35;      // Used in Mono mode when walls are black
const blackOutlineColor        = "#555555"; // Outline for black stones
const stoneOutlineColor        = "#111111"; // Outline for all other stones

function StonewallColor(s) {
    if (stonewallUseMono) return getMonoWallColor();

    return s === "Walked"            ? "black" :
           s === "Walked-Plan"       ? "black" :
           s === "Walked-Sparse"     ? "black" :
           s === "Walked-Incomplete" ? "black" :
           s === "Large"             ? "black" :
           s === "Visual"            ? "yellow" :
           s === "Deed"              ? "white" :
           s === "Plan"              ? "white" :
           s === "Plan-Sparse"       ? "white" :
           s === "Lidar"             ? "white" :
           s === "Not There"         ? notThereFillColor :
           s === "Foundation"        ? "magenta" :
           "cyan";
}

// Legend rows for Color mode (drawn by panel.js); keep in step with StonewallColor
export const legendEntries = [
    { label: "Walked / Large",      color: "black" },
    { label: "Visual",              color: "yellow" },
    { label: "Deed / Plan / LiDAR", color: "white" },
    { label: "Not There",           color: notThereFillColor, outline: notThereOutlineColor, opacity: notThereOpacity },
    { label: "Foundation",          color: "magenta" },
    { label: "Other",               color: "cyan" }
];

// Stone diameter in pixels for the current zoom: doubles with each zoom level
// (50px at zoom 18), clamped between 1.5px when zoomed out and 8px close in.
// The 8px maximum is reached a little above zoom 15.
function getStoneDiameter() {
    const diameter = 50 * Math.pow(2, map.getZoom() - 18);
    return Math.max(1.5, Math.min(8, diameter));
}

function isNotThere(feature) {
    return feature.properties.STATUS === "Not There";
}

// Style shared by the stones and their outlines: round dots spaced one stone apart
function stoneStyle(feature, isOutline) {
    const d = getStoneDiameter();
    const rim = Math.max(1, d * 0.2);             // Outline thickness
    const color = StonewallColor(feature.properties.STATUS);
    const isBlack = (color === "black" || color === "#000000");

    const outlineColor = (isNotThere(feature) && !stonewallUseMono) ? notThereOutlineColor :
                         isBlack ? blackOutlineColor : stoneOutlineColor;

    return {
        color: isOutline ? outlineColor : color,
        weight: isOutline ? d + rim : Math.max(0.5, d - rim), // Dot sizes
        dashArray: `0, ${d}`,                    // Zero-length dashes = dots, d apart
        lineCap: "round",
        opacity: 1,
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
        L.geoJSON(null, { style: StoneOutlineStyle, renderer: renderer, filter: filter }),
        L.geoJSON(null, { style: StoneStyle,        renderer: renderer, filter: filter })
    ];
}

const wallLayers = [
    ...makeWallLayers("walls", function (f) { return !isNotThere(f); }),
    ...makeWallLayers("wallsNotThere", isNotThere)
];
const stonewallLayer = L.featureGroup(wallLayers);

// The GeoJSON is fetched once; the walls start hidden until Mono or Color is chosen
// (The address is relative to this file, so it works from any page)
fetchJSON(new URL("../data/StoneWalls.geojson", import.meta.url), function (data) {
    wallLayers.forEach(function (layer) { layer.addData(data); });
});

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
        drawnMonoColor === "#000000" ? notThereMonoBlackOpacity : notThereMonoWhiteOpacity;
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
}
