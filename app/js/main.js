// Hampstead History map: starting point.
//
// Loaded by app/boot.js, which each map page includes.
//
// Each feature is its own file, loaded in the order its imports need:
//   presets.js   how each page is set up (its starting choices)
//   settings.js  saved settings (localStorage)
//   map.js       the map, saved view, zoom/locate buttons
//   basemaps.js  grouped basemap list
//   lidar.js     LiDAR hillshade overlay, opacity, blend mode
//   walls.js     stone walls and their legend entries
//   plans.js     survey plans, their year slider and details card
//   markers.js   town boundary markers, the town line, their tooltips and photos
//   canvaslayer.js  many shapes drawn on one canvas (parcels, NH walls)
//   parcels.js   today's tax parcels (NH Parcel Mosaic), read live
//   nhwalls.js   NH Stone Wall Mapper walls, read live (editor only)
//   panel.js     slider, LiDAR/Blend/Walls/Plans buttons, phone gear button
//   offline.js   starts sw.js, which stores viewed tiles and site files for offline use
//   loading.js   "Loading…" notice while tiles load
//   share.js     Share button: a link to the view on screen
//   search.js    Search button: find plans (and walls, in the editor) by their details
//   pick.js      Which plan or marker the mouse or a click means, when they overlap
//   tour.js      Tours: walk-throughs that play on the map (? button, ?tour= links)
//   browse.js    /photos/ and /landmarks/: the browser down the left (photocatalog.js: photo details)
//
// The version number for these files is in app/boot.js.

import "./basemaps.js";
import { setupPanel } from "./panel.js";
import { setupOffline } from "./offline.js";
import { setupLoadingIndicator } from "./loading.js";
import "./share.js";
import { setupSearch } from "./search.js";
import "./tour.js";
import { preset } from "./presets.js";

setupLoadingIndicator();
setupPanel();
setupOffline();
setupSearch();
// /photos/ and /landmarks/: the browser down the left (browse.js)
if (preset.browse) import("./browse.js").then(m => m.setupBrowse(preset.browse)).catch(err => console.error(err));
