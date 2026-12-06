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
//   panel.js     slider, LiDAR/Blend/Walls/Plans buttons, phone gear button
//   offline.js   starts sw.js, which stores viewed tiles and site files for offline use
//   loading.js   "Loading imagery…" notice while tiles load
//
// The version number for these files is in app/boot.js.

import "./basemaps.js";
import { setupPanel } from "./panel.js";
import { setupOffline } from "./offline.js";
import { setupLoadingIndicator } from "./loading.js";

setupLoadingIndicator();
setupPanel();
setupOffline();
