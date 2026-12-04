// Presets: how each map page is set up. A page names its preset on its <html>
// tag, e.g. <html data-preset="lidar">; a page with no preset gets "full".
//
// "defaults" are the starting choices on a first visit to that page; after
// that, each page remembers its own choices (see settings.js).
//   basemap: a label from basemapLayers in basemaps.js
//   lidar:   "NW", "NE" or "OFF"
//   blend:   "normal", "multiply" or "soft-light"
//   opacity: LiDAR opacity, 0-100
//   walls:   "MONO", "COLOR" or "OFF"
//   plans:   "ALL", "IMAGES" (only plans with images) or "OFF"
//
// Later, presets can also say which controls a page shows (e.g. a trails page
// without the LiDAR buttons).

export const PRESETS = {
    // The full map: every feature (the site's main page for now)
    full: {
        defaults: { basemap: "ArcGIS Imagery (2022-2024)", lidar: "OFF", blend: "normal", opacity: 80, walls: "OFF", plans: "OFF" }
    },

    // /lidar/: set up for looking at the LiDAR hillshade
    lidar: {
        defaults: { basemap: "ArcGIS Navigation", lidar: "NW", blend: "normal", opacity: 80, walls: "OFF", plans: "OFF" }
    },

    // /plans/: set up for looking at the survey plans
    plans: {
        defaults: { basemap: "ArcGIS Imagery (2022-2024)", lidar: "OFF", blend: "normal", opacity: 80, walls: "OFF", plans: "ALL" }
    }
};

const requested = document.documentElement.dataset.preset;

export const presetName = Object.prototype.hasOwnProperty.call(PRESETS, requested) ? requested : "full";
export const preset = PRESETS[presetName];
