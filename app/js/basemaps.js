// Basemaps: the grouped basemap list (top-left button) and the saved choice.

import { map } from "./map.js";
import { saved, saveSettings } from "./settings.js";
import { preset } from "./presets.js";
import { autoClose } from "./utils.js";

// ESRI Basemaps

const apiKey = "AAPK2c931d6d2e7446b0b0e94be61e215b65pUaSLONFZnSdiBijCSI6pJck6ve_7CGCdQcO0-tE58DZlFz1tuy5E9bd1ccm0lIB";

function getV2Basemap(style) {
    return L.esri.Vector.vectorBasemapLayer(style, {
        apikey: apiKey,
        version: 2
    });
}

// NH GRANIT image services (aerials and LiDAR hillshades); also used by lidar.js
//
// These services aren't stored as tiles; the server draws whatever area it's
// asked for. Asking for one image of the whole screen (as L.esri.imageMapLayer
// does) means a new, never-repeated request after every pan or zoom. Instead
// we ask for fixed tiles on the standard web-map grid, so each tile's address
// is always the same and the browser can reuse tiles it has already loaded
// (the server allows keeping them for 12 hours).
const nhBase = "https://nhgeodata.unh.edu/image/rest/services/ImageServices";

// Roughly New Hampshire, with a margin; no tiles are requested outside it
const NH_BOUNDS = L.latLngBounds([42.6, -72.7], [45.4, -70.5]);

const NHImageTiles = L.TileLayer.extend({
    getTileUrl: function (coords) {
        // The tile's corners in web-map (EPSG:3857) metres
        const [nw, se] = this._tileCoordsToNwSe(coords);
        const crs = this._map.options.crs;
        const topLeft = crs.project(nw);
        const bottomRight = crs.project(se);
        const size = this.getTileSize();

        return this._url + "/exportImage" +
            "?bbox=" + [topLeft.x, bottomRight.y, bottomRight.x, topLeft.y].join(",") +
            "&bboxSR=3857&imageSR=3857" +
            "&size=" + size.x + "," + size.y +
            "&format=" + this.options.format + "&f=image" +
            (this.options.extraParams || "");
    }
});

// Image format "jpgpng": the server sends JPEG tiles, except tiles with "no
// data" areas, which come as (larger) PNG so those areas stay see-through and
// show the map's gray background instead of black.
export function nhImageLayer(service, attribution, options) {
    return new NHImageTiles(nhBase + "/" + service + "/ImageServer", Object.assign({
        attribution: attribution,
        format: "jpgpng",
        bounds: NH_BOUNDS,
        tileSize: 512,     // Larger tiles: about a quarter as many requests as 256px tiles
        maxZoom: 20
    }, options));
}

const DEFAULT_BASEMAP = preset.defaults.basemap; // This page's starting basemap (presets.js)

// These names must match the labels in basemapLayers below exactly.
// Mono walls draw white on these and black on everything else.
const darkBasemaps = new Set([
    "ArcGIS Imagery (2022-2024)",
    "USGS Imagery (2017-2021)",
    "NH Aerial (2021/2022:6in)",
    "NH Aerial (2018:60cm)",
    "NH Aerial (2012:1m)",
    "NH Aerial (2010–2011:1ft)",
    "NH Aerial (1974)",
    "NH Aerial (1962)",
    "ArcGIS Dark Gray",
    "ArcGIS Hillshade (dark)",
    "NH LiDAR Bare Earth (NW)",
    "NH LiDAR Bare Earth (NE)"
]);

// Basemaps, grouped under the headings in basemapGroupStarts below.
// Keep each group's entries together and in this order.
const basemapLayers = {
    // --- Basic ---
    "ArcGIS Navigation": getV2Basemap("arcgis/navigation"),
    "OpenStreetMaps": getV2Basemap("osm/streets"),
    "ArcGIS Light Gray": getV2Basemap("arcgis/light-gray"),
    "ArcGIS Dark Gray": getV2Basemap("arcgis/dark-gray"),
    // --- Satellite/Aerial ---
    "ArcGIS Imagery (2022-2024)": getV2Basemap("arcgis/imagery"),
    "USGS Imagery (2017-2021)": L.tileLayer.wms(
        "https://basemap.nationalmap.gov/arcgis/services/USGSImageryOnly/MapServer/WMSServer",
        {
            layers: "0",
            format: "image/png",
            minZoom: 0,
            maxZoom: 20,
            transparent: false,
            attribution: "USGS The National Map"
        }
    ),
    "NH Aerial (2021/2022:6in)": nhImageLayer("NH_2021_2022_6in_RGB", "NH GRANIT / USGS"),
    "NH Aerial (2018:60cm)":     nhImageLayer("NH_NAIP_2018_RGB", "NH GRANIT / USDA"),
    // This service doesn't mark its "no data" areas, so they'd come back black;
    // treat pixels that are black in every band as "no data" (see-through)
    "NH Aerial (2012:1m)":       nhImageLayer("NH_NAIP_2012", "NH GRANIT / USDA",
                                     { extraParams: "&noData=0&noDataInterpretation=esriNoDataMatchAll" }),
    "NH Aerial (2010–2011:1ft)": nhImageLayer("NH_2010_2011_1ft_RGB", "NH GRANIT / UNH"),
    "NH Aerial (1974)":          nhImageLayer("Regional1974Pan", "NH GRANIT / UNH"),
    "NH Aerial (1962)":          nhImageLayer("Regional1962Pan", "NH GRANIT / UNH"),
    // --- Topo/Terrain ---
    "USA Scanned Topo": L.esri.tiledMapLayer({
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/MapServer",
        maxNativeZoom: 15,
        maxZoom: 18,
        attribution: "Esri, National Geographic, USGS"
    }),
    "ArcGIS Topo": getV2Basemap("arcgis/topographic"),
    "ArcGIS Terrain": getV2Basemap("arcgis/terrain"),
    "ArcGIS Hillshade (light)": getV2Basemap("arcgis/hillshade/light"),
    "ArcGIS Hillshade (dark)": getV2Basemap("arcgis/hillshade/dark"),
    "NH LiDAR Bare Earth (NW)": nhImageLayer("LiDAR_Bare_Earth_NW_HS_NH_2022_img", "NH GRANIT / UNH"),
    "NH LiDAR Bare Earth (NE)": nhImageLayer("LiDAR_Bare_Earth_NE_HS_NH_2022_img", "NH GRANIT / UNH")
};

// Heading shown in the basemap list just above each named basemap
const basemapGroupStarts = {
    "ArcGIS Navigation": "Basic",
    "ArcGIS Imagery (2022-2024)": "Satellite/Aerial",
    "USA Scanned Topo": "Topo/Terrain"
};

// Show the saved basemap (if it still exists), otherwise the default
let currentBasemapName = Object.prototype.hasOwnProperty.call(basemapLayers, saved.basemap)
    ? saved.basemap : DEFAULT_BASEMAP;
basemapLayers[currentBasemapName].addTo(map);

// True when the basemap now showing is dark (see darkBasemaps)
export function isDarkBasemap() {
    return darkBasemaps.has(currentBasemapName);
}

// Remember the basemap when it changes. This file is loaded before walls.js,
// so this runs before the walls' own "baselayerchange" handler recolors them.
map.on("baselayerchange", function (e) {
    currentBasemapName = e.name;
    saveSettings({ basemap: e.name });
});

// Leaflet's layer control with category headings added to the basemap list.
// Leaflet rebuilds the list in _update(), so the headings are re-added there.
const GroupedLayersControl = L.Control.Layers.extend({
    _update: function () {
        L.Control.Layers.prototype._update.call(this);
        const starts = this.options.groupStarts || {};
        const list = this._baseLayersList;
        list.querySelectorAll("label").forEach(function (label) {
            const heading = starts[label.textContent.trim()];
            if (heading) {
                const h = L.DomUtil.create("div", "basemap-group-header");
                h.textContent = heading;
                list.insertBefore(h, label);
            }
        });
        return this;
    }
});

// Basemap-only Layer Control (no overlay checkboxes)
const layersControl = new GroupedLayersControl(basemapLayers, null, {
    position: "topleft",
    groupStarts: basemapGroupStarts
}).addTo(map);

// Like the settings panel, the open list closes on a tap elsewhere or after
// a pause (see autoClose in utils.js); opening it starts the countdown
const layersBox = layersControl.getContainer();
const restartLayersTimer = autoClose(
    [layersBox],
    function () { layersControl.collapse(); },
    function () { return layersBox.classList.contains("leaflet-control-layers-expanded"); }
);
new MutationObserver(restartLayersTimer).observe(layersBox, { attributes: true, attributeFilter: ["class"] });

// Leaflet sizes the open list to fit the screen only as it opens, so size it
// again when the screen changes (e.g. the phone is turned) while it's open
map.on("resize", function () {
    if (layersBox.classList.contains("leaflet-control-layers-expanded")) layersControl.expand();
});
