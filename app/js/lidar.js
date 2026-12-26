// LiDAR hillshade overlay (NH GRANIT 2022 bare earth: lit from the NW, the NE,
// or several directions at once), its opacity
// and its blend mode. The buttons and slider for these are in panel.js.
//
// Whenever LiDAR is turned on/off or its opacity changes, this fires a
// "lidarchange" event on the map so other features (walls.js, plans.js) can react.

import { map } from "./map.js";
import { saved, saveSettings } from "./settings.js";
import { nhImageLayer, isDarkBasemap } from "./basemaps.js";
import { preset } from "./presets.js";

// How the LiDAR combines with the basemap under it (CSS blend modes):
// "normal" (just transparency), "multiply" (darkens the basemap where the
// hillshade is dark) or "soft-light" (adds relief while keeping the basemap's colors)
const BLEND_MODES = ["normal", "multiply", "soft-light"];

// Saved choices, or this page's defaults (presets.js)
const defaults = preset.defaults;
export const startLidar = ["NW", "NE", "MULTI", "OFF"].includes(saved.lidar) ? saved.lidar : defaults.lidar;
export const startBlend = BLEND_MODES.includes(saved.blend) ? saved.blend : defaults.blend;
export const startOpacity = (typeof saved.opacity === "number" && saved.opacity >= 0 && saved.opacity <= 100)
    ? saved.opacity : defaults.opacity;

let opacity = startOpacity; // 0-100
let activeLidar = null;     // The LiDAR layer showing, or null when off

// LiDAR overlays are drawn in their own pane, above the basemap
map.createPane("lidar").style.zIndex = 420;

const lidarLayers = {
    NW: nhImageLayer("LiDAR_Bare_Earth_NW_HS_NH_2022_img", "NH GRANIT / UNH", { pane: "lidar", opacity: opacity / 100 }),
    NE: nhImageLayer("LiDAR_Bare_Earth_NE_HS_NH_2022_img", "NH GRANIT / UNH", { pane: "lidar", opacity: opacity / 100 }),
    MULTI: nhImageLayer("LiDAR_Bare_Earth_multi_HS_NH_2022", "NH GRANIT / UNH", { pane: "lidar", opacity: opacity / 100 })
};

// A choice's layer ("NW", "NE", "MULTI"), for marking it while its server is down (panel.js)
export function lidarLayerFor(val) {
    return lidarLayers[val] || null;
}

export function isLidarOn() {
    return Boolean(activeLidar);
}

export function getLidarOpacity() {
    return opacity;
}

// True when the map underneath is dark: a dark basemap, or a strong LiDAR
// overlay. Used to pick white or black marks on the map (mono walls, plan years).
export function isMapDark() {
    return isDarkBasemap() || (isLidarOn() && opacity > 70);
}

// "mapdarkchange" ({ dark }) fires on the map whenever isMapDark() flips, for
// anything that swaps colors on dark maps (parcels; walls and plans use the
// test directly)
let lastDark = null;
function checkDark() {
    const dark = isMapDark();
    if (dark === lastDark) return;
    lastDark = dark;
    map.fire("mapdarkchange", { dark });
}
map.on("baselayerchange lidarchange", checkDark);

// LiDAR: "NW", "NE", "MULTI" or "OFF"
export function setLidar(val) {
    if (activeLidar) {
        map.removeLayer(activeLidar);
        activeLidar = null;
    }
    if (val !== "OFF") {
        activeLidar = lidarLayers[val];
        activeLidar.setOpacity(opacity / 100);
        activeLidar.addTo(map);
    }
    saveSettings({ lidar: val });
    map.fire("lidarchange");
}

// Opacity 0-100, applied live (e.g. while the slider moves)
export function setLidarOpacity(value) {
    opacity = value;
    if (activeLidar) activeLidar.setOpacity(opacity / 100);
    map.fire("lidarchange");
}

// Remember the opacity (e.g. once the user lets go of the slider)
export function saveLidarOpacity() {
    saveSettings({ opacity: opacity });
}

// Blend: one of BLEND_MODES, applied to the whole LiDAR pane
export function setBlend(mode) {
    map.getPane("lidar").style.mixBlendMode = mode;
    saveSettings({ blend: mode });
}
