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
//   plans:   "ALL", "DEEDS", "NHDOT" (one set only) or "OFF"
//   markers: "ALL" (town line and boundary markers; the "Markers" button),
//            "LINES" (town line only) or "OFF"
//   parcels: today's tax parcels: "ALL" (every town's, zoomed in), "HAMPSTEAD" or "OFF"
//   landmarks: "ALL", "STANDING" or "OFF"; photos: photo locations, "ALL",
//            "THENNOW" or "OFF" (a page without these has no such layer)
//
// "deedImages" (optional): the Registry of Deeds plans' pictures (Gallery, On
// map, and plan numbers that open them) are on this page. Without it, the
// deed plans show without pictures. NHDOT's sheets show either way.
//
// "only" (optional) lists the panel rows a page has: the rest are left out and
// their features stay off (presetShows below). Rows: "lidar" (with Blend and
// the opacity slider), "landmarks", "photos", "markers", "walls", "plans",
// "parcels". Without it, a page has them all.
//
// "settingsVersion" (optional): a number; raising it starts this page's saved
// choices afresh in every browser (settings.js), e.g. after a row is added.
//
// "browse" (optional): "photos" or "landmarks", the browser panel down the
// left (browse.js), with the Browse / Browse + map / Map views.
//
// "omit" (optional) lists buttons a page leaves out of its rows, as
// "row:VALUE", e.g. "markers:ALL" (Bounds without Markers: presetOmits below).

export const PRESETS = {
    // The full map: every feature (the site's main page for now)
    full: {
        defaults: { basemap: "ArcGIS 30cm Satellite (2025)", lidar: "OFF", blend: "normal", opacity: 80, walls: "OFF", plans: "OFF", markers: "ALL", parcels: "OFF", landmarks: "ALL", photos: "ALL" },
        deedImages: true
    },

    // /lidar/: set up for looking at the LiDAR hillshade
    lidar: {
        defaults: { basemap: "ArcGIS Navigation", lidar: "NW", blend: "normal", opacity: 80, walls: "OFF", plans: "OFF", markers: "LINES", parcels: "OFF" }
    },

    // /plans/: set up for looking at the survey plans
    plans: {
        defaults: { basemap: "ArcGIS 30cm Satellite (2025)", lidar: "OFF", blend: "normal", opacity: 80, walls: "OFF", plans: "ALL", markers: "LINES", parcels: "OFF" }
    },

    // /landmarks/: the basemaps and the landmarks, nothing else
    landmarks: {
        defaults: { basemap: "ArcGIS 30cm Satellite (2025)", lidar: "OFF", blend: "normal", opacity: 80, walls: "OFF", plans: "OFF", markers: "OFF", parcels: "OFF", landmarks: "ALL" },
        only: ["landmarks"],
        browse: "landmarks"   // The browser down the left (browse.js)
    },

    // /photos/: the basemaps, the photo locations and the town line (on to start;
    // no boundary markers), nothing else
    photos: {
        defaults: { basemap: "ArcGIS 30cm Satellite (2025)", lidar: "OFF", blend: "normal", opacity: 80, walls: "OFF", plans: "OFF", markers: "LINES", parcels: "OFF", photos: "ALL" },
        only: ["photos", "markers"],
        omit: ["markers:ALL"],
        settingsVersion: 2,   // Saved choices from before it had Bounds (saved as Off) left behind
        browse: "photos"      // The browser down the left (browse.js)
    },

    // /catalog/: the photos page, opening in the browser (Browse view, no map)
    catalog: {
        defaults: { basemap: "ArcGIS 30cm Satellite (2025)", lidar: "OFF", blend: "normal", opacity: 80, walls: "OFF", plans: "OFF", markers: "LINES", parcels: "OFF", photos: "ALL" },
        only: ["photos", "markers"],
        omit: ["markers:ALL"],
        browse: "photos",
        browseView: "browse"  // Where it starts (browse.js): "browse", "both" or "map"
    },

    // /edit/: the editor for walls, plans and boundary markers (not linked from the site)
    edit: {
        defaults: { basemap: "ArcGIS 30cm Satellite (2025)", lidar: "OFF", blend: "normal", opacity: 80, walls: "COLOR", plans: "ALL", markers: "ALL", parcels: "OFF", landmarks: "ALL", photos: "ALL" },
        deedImages: true
    }
};

const requested = document.documentElement.dataset.preset;

export const presetName = Object.prototype.hasOwnProperty.call(PRESETS, requested) ? requested : "full";
export const preset = PRESETS[presetName];

// Whether this page has a panel row (and its feature): see "only" above
export function presetShows(group) {
    return !preset.only || preset.only.includes(group);
}

// Whether this page leaves a row's button out: see "omit" above
export function presetOmits(group, value) {
    return Boolean(preset.omit) && preset.omit.includes(group + ":" + value);
}
