// The Leaflet map: saved view, and the zoom / locate / home buttons.
//
// Map layers ("panes") stack in this order, lowest first. Each feature file
// creates its own pane:
//   basemaps (all tiles, including the NH aerials) 200 -> lidar 420 -> plans 430
//   -> walls 450 -> wallsNotThere 451

import { saved, saveSettings } from "./settings.js";

// The whole town of Hampstead, NH: the box around its boundary (NH DOT town
// boundaries, from NH GRANIT). A first visit and the home button show all of
// it, at whatever zoom fits the screen (about 13 on a desktop, 12 on a phone).
const TOWN_BOUNDS = L.latLngBounds([42.8535, -71.2194], [42.9123, -71.1065]);
const TOWN_PADDING = [10, 10];   // Pixels kept clear around the town

function showWholeTown() {
    map.fitBounds(TOWN_BOUNDS, { padding: TOWN_PADDING });
}

const hasSavedView = Array.isArray(saved.center) && saved.center.length === 2 &&
                     saved.center.every(Number.isFinite) && Number.isFinite(saved.zoom);

export const map = L.map("map", {
    maxZoom: 20,
    zoomControl: false,   // Added below in the bottom-right corner instead
    fadeAnimation: false  // Show tiles as soon as they load (no fade-in), so switching
                          // to a basemap that's already stored in the browser is instant
});

// Last saved view, or the whole town
if (hasSavedView) map.setView(saved.center, saved.zoom);
else showWholeTown();

// Remember the map position and zoom whenever the user pans or zooms
map.on("moveend", function () {
    const c = map.getCenter();
    saveSettings({ center: [c.lat, c.lng], zoom: map.getZoom() });
});

// Home button: back to the whole town
const HomeControl = L.Control.extend({
    options: { position: "bottomright" },

    onAdd: function () {
        const bar = L.DomUtil.create("div", "leaflet-bar leaflet-control home-control");
        const button = L.DomUtil.create("a", "home-button", bar);
        button.href = "#";
        button.title = "Back to Hampstead";
        button.setAttribute("role", "button");
        button.setAttribute("aria-label", "Back to Hampstead");
        button.innerHTML =
            '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
            '<path fill="currentColor" d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>';

        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.on(button, "click", function (e) {
            L.DomEvent.preventDefault(e);
            showWholeTown();
        });
        return bar;
    }
});

// Bottom-right corner, stacked above the attribution, from the top:
// + / -, then "show me where I am", then home.
// (Leaflet stacks bottom-corner controls upward, so they're added bottom first.)
// On phones and small screens base.css lays them out in one row instead:
// - +, home, then "show me where I am" in the corner.
new HomeControl().addTo(map);
L.control.locate({ position: "bottomright" }).addTo(map);
L.control.zoom({ position: "bottomright" }).addTo(map);
