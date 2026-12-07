// Basemaps: the grouped basemap list (top-left button), overlaying several
// basemaps (each see-through, in an order you choose), and the saved choice.

import { map, bottomButtonsRow } from "./map.js";
import { saved, saveSettings, basemapSlug } from "./settings.js";
import { preset } from "./presets.js";
import { autoClose } from "./utils.js";

// ESRI Basemaps

const apiKey = "AAPK2c931d6d2e7446b0b0e94be61e215b65pUaSLONFZnSdiBijCSI6pJck6ve_7CGCdQcO0-tE58DZlFz1tuy5E9bd1ccm0lIB";

// Esri's vector basemaps are drawn with WebGL. A browser can have WebGL
// switched off (Chrome does that by itself after its graphics crash), so
// then each one is swapped for Esri's plain image-tile version of the same map.
const WEBGL = (function () {
    try {
        const canvas = document.createElement("canvas");
        return !!(window.WebGLRenderingContext && (canvas.getContext("webgl2") || canvas.getContext("webgl")));
    } catch (err) {
        return false;
    }
})();

const ESRI_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const RASTER_STAND_INS = {    // Vector style: [tile service, most detailed zoom]
    "arcgis/navigation":       ["World_Street_Map", 19],
    "osm/streets":             [null, 19],   // OpenStreetMap's own tiles
    "arcgis/light-gray":       ["Canvas/World_Light_Gray_Base", 16],
    "arcgis/dark-gray":        ["Canvas/World_Dark_Gray_Base", 16],
    "arcgis/imagery":          ["World_Imagery", 19],
    "arcgis/topographic":      ["World_Topo_Map", 19],
    "arcgis/terrain":          ["World_Terrain_Base", 13],
    "arcgis/hillshade/light":  ["Elevation/World_Hillshade", 16],
    "arcgis/hillshade/dark":   ["Elevation/World_Hillshade_Dark", 16]
};

function getV2Basemap(style) {
    if (!WEBGL) {
        const [service, nativeZoom] = RASTER_STAND_INS[style] || ["World_Street_Map", 19];
        const url = service ? ESRI_TILES + service + "/MapServer/tile/{z}/{y}/{x}" : "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
        return L.tileLayer(url, {
            maxNativeZoom: nativeZoom, maxZoom: 22,
            attribution: service ? "Esri" : "&copy; OpenStreetMap contributors"
        });
    }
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

        return this._url + "/" + this.options.exportPath +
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
        exportPath: "exportImage",
        format: "jpgpng",
        bounds: NH_BOUNDS,
        tileSize: 512,     // Larger tiles: about a quarter as many requests as 256px tiles
        maxZoom: 20,
        // The server draws each tile on request, which is slow: ask only once a
        // zoom has finished, not for every in-between level on the way
        updateWhenZooming: false,
        keepBuffer: 3
    }, options));
}

// Old USGS topographic maps (GRANIT's scanned quads), one year at a time: the
// "Hampstead-Haverhill" 15-minute quad, which covers the whole town. Drawn by
// the server like the aerials, from its map service (one sublayer per year).
const QUAD_57_BOUNDS = L.latLngBounds([42.73, -71.27], [43.02, -70.98]);

function hampsteadTopo(sublayer) {
    return new NHImageTiles("https://nhgeodata.unh.edu/nhgeodata/rest/services/EDP/NHHistoricDRGs/MapServer", {
        attribution: "NH GRANIT / USGS",
        exportPath: "export",
        format: "png",
        extraParams: "&transparent=true&layers=show:" + sublayer,
        bounds: QUAD_57_BOUNDS,
        tileSize: 512,
        maxZoom: 20,
        updateWhenZooming: false,
        keepBuffer: 3
    });
}

const DEFAULT_BASEMAP = preset.defaults.basemap; // This page's starting basemap (presets.js)

// These names must match the labels in basemapLayers below exactly.
// Mono walls draw white on these and black on everything else.
const darkBasemaps = new Set([
    "ArcGIS Imagery (2022-2024)",
    "USGS Imagery (2017-2021)",
    "NH Aerial (2021/2022:6in)",
    "NH Aerial (2018:60cm)",
    "NH Aerial (2015:1ft)",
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
    "NH Aerial (2015:1ft)":      nhImageLayer("NH_2015_1ft_RGB", "NH GRANIT"),
    // This service doesn't mark its "no data" areas, so they'd come back black;
    // treat pixels that are black in every band as "no data" (see-through)
    "NH Aerial (2012:1m)":       nhImageLayer("NH_NAIP_2012", "NH GRANIT / USDA",
                                     { extraParams: "&noData=0&noDataInterpretation=esriNoDataMatchAll" }),
    "NH Aerial (2010–2011:1ft)": nhImageLayer("NH_2010_2011_1ft_RGB", "NH GRANIT / UNH"),
    "NH Aerial (1974)":          nhImageLayer("Regional1974Pan", "NH GRANIT / UNH"),
    "NH Aerial (1962)":          nhImageLayer("Regional1962Pan", "NH GRANIT / UNH"),
    // --- Topo ---
    "USA Scanned Topo": L.esri.tiledMapLayer({
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/MapServer",
        maxNativeZoom: 15,
        maxZoom: 18,
        attribution: "Esri, National Geographic, USGS"
    }),
    "Hampstead Topo (1956)": hampsteadTopo(249),
    "Hampstead Topo (1947)": hampsteadTopo(250),
    "Hampstead Topo (1935)": hampsteadTopo(251),
    "Hampstead Topo (1893)": hampsteadTopo(252),
    // --- Terrain ---
    "ArcGIS Topographic": getV2Basemap("arcgis/topographic"),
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
    "USA Scanned Topo": "Topo",
    "ArcGIS Topographic": "Terrain"
};

// Basemaps that have been renamed: old saved settings and shared links still find them
const RENAMED = { "ArcGIS Topo": "ArcGIS Topographic" };
const newName = name => RENAMED[name] || name;

// ---------- Which basemaps show ----------
// One basemap, or (with Overlay ticked) several stacked: `stack` lists them
// from the top down; each but the bottom one has its own see-through setting
// (percent, in `opacity`). The bottom one is always solid.

const DEFAULT_OVERLAY_OPACITY = 60;
const known = name => Object.prototype.hasOwnProperty.call(basemapLayers, name);

let currentBasemapName = known(newName(saved.basemap)) ? newName(saved.basemap) : DEFAULT_BASEMAP;
let overlay = saved.basemapOverlay === true;
let stack = (Array.isArray(saved.basemapStack) ? saved.basemapStack : []).map(newName).filter(known);
if (!stack.length) stack = [currentBasemapName];
let opacity = {};
Object.entries(saved.basemapOpacity || {}).forEach(([name, value]) => { opacity[newName(name)] = value; });

// A shared link's basemaps (settings.js): one, or several stacked (Overlay)
if (saved.sharedBasemaps) {
    const bySlug = {};
    Object.keys(basemapLayers).forEach(name => { bySlug[basemapSlug(name)] = name; });
    Object.keys(RENAMED).forEach(old => { bySlug[basemapSlug(old)] = RENAMED[old]; });
    const list = saved.sharedBasemaps.filter(b => bySlug[b.slug]);
    if (list.length) {
        stack = list.map(b => bySlug[b.slug]);
        list.forEach(b => { if (b.opacity !== null) opacity[bySlug[b.slug]] = b.opacity; });
        overlay = stack.length > 1;
        currentBasemapName = overlay ? stack[stack.length - 1] : stack[0];
    }
}

// What the Share button (share.js) puts in a link: top first, with how solid
// each one above the bottom is
export function basemapsForLink() {
    const list = shown();
    return list.map((name, i) => basemapSlug(name) + (i < list.length - 1 ? ":" + opacityOf(name, i, list) : "")).join(",");
}

function shown() {
    return overlay ? stack : [currentBasemapName];
}

function opacityOf(name, index, list) {
    return index === list.length - 1 ? 100 : (opacity[name] != null ? opacity[name] : DEFAULT_OVERLAY_OPACITY);
}

// See-through and stacking for every kind of basemap: image tiles have
// setOpacity/setZIndex; Esri's vector basemaps are drawn by MapLibre in a
// canvas of their own
function setLayerLook(layer, percent, z) {
    const gl = layer._maplibreGL;
    if (gl) {
        if (gl.setOpacity) gl.setOpacity(percent / 100);
        const box = gl.getContainer && gl.getContainer();
        // Positioned, so its stacking order counts against the image tiles'
        if (box) { box.style.position = "absolute"; box.style.zIndex = z; box.style.opacity = percent / 100; }
    } else {
        if (layer.setOpacity) layer.setOpacity(percent / 100);
        if (layer.setZIndex) layer.setZIndex(z);
    }
}

// True when the map under everything else reads as dark: the highest basemap
// that's at least half solid decides (see darkBasemaps)
export function isDarkBasemap() {
    const list = shown();
    const decider = list.find((name, i) => opacityOf(name, i, list) >= 50) || list[list.length - 1];
    return darkBasemaps.has(decider);
}

let lastSignal = "";

// Put the chosen basemaps on the map, in order, and tell the other layers
// ("baselayerchange": walls, LiDAR, plans recolor for dark or light maps)
function apply() {
    const list = shown();
    Object.keys(basemapLayers).forEach(function (name) {
        if (!list.includes(name) && map.hasLayer(basemapLayers[name])) map.removeLayer(basemapLayers[name]);
    });
    list.slice().reverse().forEach(function (name, fromBottom) {
        const layer = basemapLayers[name];
        if (!map.hasLayer(layer)) {
            try {
                layer.addTo(map);
            } catch (err) {
                console.error("Basemap " + name + " couldn't be shown", err);
                return;
            }
        }
        const look = () => setLayerLook(layer, opacityOf(name, list.length - 1 - fromBottom, list), fromBottom + 1);
        look();
        setTimeout(look, 0);   // MapLibre's canvas may only be there once it's added
    });
    if (!overlay) stack = [currentBasemapName];
    saveSettings({ basemap: currentBasemapName, basemapOverlay: overlay, basemapStack: stack, basemapOpacity: opacity });
    const signal = list[0] + "|" + isDarkBasemap();
    if (signal !== lastSignal) {
        lastSignal = signal;
        map.fire("baselayerchange", { name: list[0], layer: basemapLayers[list[0]] });
    }
}

apply();

// ---------- The basemap list (top-left button) ----------
// Basemaps under their category headings. Unticked "Overlay": one basemap,
// chosen with round buttons. Ticked: tick boxes; ticked basemaps move up to
// the top, above a line, in stacking order (top of the list on top), each with
// a grip (⠿) to drag it up or down and, but for the bottom one, a see-through
// slider. While a slider is being dragged, the list below the line hides so
// more of the map shows. Unticking one puts it back in its category. Keeps Leaflet's layer control classes, so
// its look and the other files' checks ("leaflet-control-layers-expanded")
// still apply.

function esc(text) {
    return String(text).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

const BasemapControl = L.Control.extend({
    options: { position: "topleft" },

    onAdd: function () {
        const box = this._container = L.DomUtil.create("div", "leaflet-control-layers basemap-control");
        box.setAttribute("aria-haspopup", "true");
        L.DomEvent.disableClickPropagation(box);
        L.DomEvent.disableScrollPropagation(box);

        const toggle = L.DomUtil.create("a", "leaflet-control-layers-toggle", box);
        toggle.href = "#";
        toggle.title = "Basemaps";
        toggle.setAttribute("role", "button");

        this._section = L.DomUtil.create("section", "leaflet-control-layers-list", box);
        this._section.addEventListener("change", this._onChange.bind(this));
        this._section.addEventListener("input", this._onInput.bind(this));
        this._section.addEventListener("pointerdown", this._onPointerDown.bind(this));
        this._render();

        // Like Leaflet's: opens on hover (mouse) or a tap/click on the button
        const canHover = window.matchMedia("(hover: hover)");
        box.addEventListener("mouseenter", () => { if (canHover.matches) this.expand(); });
        box.addEventListener("mouseleave", () => { if (canHover.matches) this.collapse(); });
        toggle.addEventListener("click", e => { e.preventDefault(); this.expand(); });
        toggle.addEventListener("focus", () => this.expand());
        return box;
    },

    expand: function () {
        this._container.classList.add("leaflet-control-layers-expanded");
        // Fit the list on the screen, above the lowest row of bottom-right
        // buttons and the loading notice beside them (scrolls if it's longer)
        const row = bottomButtonsRow();
        const bottom = row ? row.top - 8 : this._map.getContainer().getBoundingClientRect().bottom - 50;
        const room = Math.max(120, Math.round(bottom - this._section.getBoundingClientRect().top));
        this._section.style.maxHeight = room + "px";
        this._section.classList.toggle("leaflet-control-layers-scrollbar", room < this._section.scrollHeight);
        return this;
    },

    collapse: function () {
        this._container.classList.remove("leaflet-control-layers-expanded");
        return this;
    },

    _row: function (name, type, checked) {
        return `<label class="basemap-row"><input type="${type}" name="basemap" value="${esc(name)}"${checked ? " checked" : ""}> <span>${esc(name)}</span></label>`;
    },

    _render: function () {
        const type = overlay ? "checkbox" : "radio";
        let html = `<label class="basemap-overlay"><input type="checkbox" data-overlay${overlay ? " checked" : ""}> <span>Overlay basemaps</span></label>`;

        if (overlay) {
            html += `<div class="basemap-stack">` + stack.map(function (name, i) {
                const bottom = i === stack.length - 1;
                const pct = opacityOf(name, i, stack);
                return `<div class="basemap-stack-row" data-name="${esc(name)}">
                    <div class="basemap-stack-top">
                        <span class="basemap-grip" data-grip title="Drag up or down (higher is drawn on top)" aria-hidden="true">⠿</span>
                        <label class="basemap-row"><input type="checkbox" name="basemap" value="${esc(name)}" checked${stack.length === 1 ? " disabled" : ""}> <span>${esc(name)}</span></label>
                    </div>
                    ${bottom ? `<div class="basemap-solid">Bottom: solid</div>` : `
                    <div class="basemap-opacity">
                        <input type="range" min="0" max="100" step="1" value="${pct}" data-opacity aria-label="How solid ${esc(name)} is">
                        <span class="basemap-opacity-value">${pct}%</span>
                    </div>`}
                </div>`;
            }).join("") + `</div>`;
        }

        html += `<div class="leaflet-control-layers-base">`;
        Object.keys(basemapLayers).forEach(function (name) {
            if (basemapGroupStarts[name]) html += `<div class="basemap-group-header">${esc(basemapGroupStarts[name])}</div>`;
            if (overlay && stack.includes(name)) return;   // Shown at the top instead
            html += this._row(name, type, !overlay && name === currentBasemapName);
        }, this);
        html += `</div>`;
        this._section.innerHTML = html;
    },

    _onChange: function (e) {
        const input = e.target;
        if (input.hasAttribute("data-overlay")) {
            overlay = input.checked;
            if (overlay) stack = [currentBasemapName];   // Starts from the basemap showing
            else currentBasemapName = stack[stack.length - 1];   // Back to one: the bottom one
        } else if (input.name === "basemap") {
            const name = input.value;
            if (!overlay) {
                currentBasemapName = name;
            } else if (input.checked) {
                stack = [name].concat(stack.filter(n => n !== name));   // Onto the top
            } else if (stack.length > 1) {
                stack = stack.filter(n => n !== name);
            }
        } else {
            return;
        }
        apply();
        this._render();
        if (this._container.classList.contains("leaflet-control-layers-expanded")) this.expand();
    },

    _onInput: function (e) {
        if (!e.target.hasAttribute("data-opacity")) return;
        const name = e.target.closest("[data-name]").dataset.name;
        opacity[name] = Number(e.target.value);
        e.target.nextElementSibling.textContent = opacity[name] + "%";
        apply();
    },

    _onPointerDown: function (e) {
        if (e.target.hasAttribute("data-opacity")) return this._startAdjusting();
        const grip = e.target.closest("[data-grip]");
        if (grip && stack.length > 1) this._startDrag(grip.closest("[data-name]"), e);
    },

    // While a see-through slider is held, hide the list below the line
    _startAdjusting: function () {
        const box = this._container;
        box.classList.add("basemap-adjusting");
        const done = () => {
            box.classList.remove("basemap-adjusting");
            window.removeEventListener("pointerup", done);
            window.removeEventListener("pointercancel", done);
        };
        window.addEventListener("pointerup", done);
        window.addEventListener("pointercancel", done);
    },

    // Drag a basemap up or down the stack by its grip; the map follows as it
    // passes the others
    _startDrag: function (row, e) {
        e.preventDefault();
        const list = row.parentNode;
        const grabOffset = e.clientY - row.getBoundingClientRect().top;
        const order = () => [...list.children].map(r => r.dataset.name);
        const before = order().join("|");
        row.classList.add("basemap-dragging");
        // Listened for on the window: moving the row in the page would drop a
        // pointer capture on it

        const move = ev => {
            if (ev.pointerId !== e.pointerId) return;
            const y = ev.clientY;
            const others = [...list.children].filter(r => r !== row);
            const next = others.find(r => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
            if ((next || null) !== row.nextElementSibling || (!next && list.lastElementChild !== row)) {
                list.insertBefore(row, next || null);
                stack = order();
                apply();
            }
            row.style.transform = "none";
            const shift = y - grabOffset - row.getBoundingClientRect().top;
            row.style.transform = `translateY(${shift}px)`;
        };
        const end = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", end);
            window.removeEventListener("pointercancel", end);
            row.classList.remove("basemap-dragging");
            row.style.transform = "";
            if (order().join("|") !== before) { stack = order(); apply(); }
            this._render();   // Slider for the new bottom one, etc.
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", end);
    }
});

const layersControl = new BasemapControl().addTo(map);

// Like the settings panel, the open list closes on a tap elsewhere or after
// a pause (see autoClose in utils.js); opening it starts the countdown
const layersBox = layersControl.getContainer();
const restartLayersTimer = autoClose(
    [layersBox],
    function () { layersControl.collapse(); },
    function () { return layersBox.classList.contains("leaflet-control-layers-expanded"); }
);
new MutationObserver(restartLayersTimer).observe(layersBox, { attributes: true, attributeFilter: ["class"] });

// The other buttons along the top (share, search, the phone gear) match the
// basemap button's size and line up with it: its size, top and right edge go
// in --top-button-size, --top-button-top and --basemap-right
function measureBasemapButton() {
    if (layersBox.classList.contains("leaflet-control-layers-expanded")) return;   // Measured closed
    const r = layersBox.getBoundingClientRect();
    if (!r.width) return;
    const root = document.documentElement.style;
    root.setProperty("--top-button-size", Math.round(r.height) + "px");
    root.setProperty("--top-button-top", Math.round(r.top) + "px");
    root.setProperty("--basemap-right", Math.round(r.right) + "px");
}
measureBasemapButton();
window.addEventListener("resize", measureBasemapButton);
new ResizeObserver(() => requestAnimationFrame(measureBasemapButton)).observe(layersBox);

// The open list is sized to fit the screen, so size it again when the screen
// changes (e.g. the phone is turned) while it's open
map.on("resize", function () {
    if (layersBox.classList.contains("leaflet-control-layers-expanded")) layersControl.expand();
});
