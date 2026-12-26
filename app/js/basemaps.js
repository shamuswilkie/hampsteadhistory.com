// Basemaps: the grouped basemap list (top-left button), overlaying several
// basemaps (each see-through, in an order you choose), and the saved choice.

import { map, bottomButtonsRow } from "./map.js";
import { saved, saveSettings, basemapSlug } from "./settings.js";
import { preset } from "./presets.js";
import { autoClose } from "./utils.js";
import { serverDown, serverOf, storedShare } from "./loading.js";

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

// Old USGS 7.5-minute topographic maps from Esri's collection of every scanned
// USGS topo map, one edition at a time: each layer names the scanned sheets
// (the service's own ids) that together cover Hampstead, top one first.
// Esri draws them on request, like the GRANIT ones.
const ESRI_HISTORIC_TOPO = "https://historical1.arcgis.com/arcgis/rest/services/USA_Historical_Topo_Maps/ImageServer";

function usgsTopo(sheetIds, bounds) {
    return new NHImageTiles(ESRI_HISTORIC_TOPO, {
        attribution: "USGS Historical Topographic Map Collection, Esri",
        exportPath: "exportImage",
        format: "jpgpng",
        extraParams: "&mosaicRule=" + encodeURIComponent(JSON.stringify({ mosaicMethod: "esriMosaicLockRaster", lockRasterIds: sheetIds })),
        bounds: L.latLngBounds(bounds),
        tileSize: 512,
        maxZoom: 20,
        updateWhenZooming: false,
        keepBuffer: 3
    });
}

// ---------- Old maps kept as Cloud-Optimized GeoTIFFs ----------
// A single big image file on someone else's server, already laid out on the
// web map's grid (EPSG:3857) at one zoom level with smaller copies for zooming
// out, each in 256-pixel blocks. Each map tile is read straight out of the file
// (only the bytes it needs) with the geotiff library, which is loaded the first
// time one of these is shown. The file's "mask" images say which pixels are map.
const GEOTIFF_LIBRARY = "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/+esm";
let geotiffLibrary = null;
const WORLD_HALF = 20037508.342789244;   // Half the web map's width, in metres

const GeoTiffTiles = L.GridLayer.extend({
    options: {
        tileSize: 256,
        updateWhenZooming: false,
        keepBuffer: 3,
        maxZoom: 22
    },

    initialize: function (url, options) {
        this._fileUrl = url;
        L.setOptions(this, options);
    },

    // The file's images (largest first) and their masks, opened once
    _open: function () {
        if (!this._file) {
            if (!geotiffLibrary) geotiffLibrary = import(GEOTIFF_LIBRARY);
            this._file = geotiffLibrary.then(async lib => {
                const tiff = await lib.fromUrl(this._fileUrl);
                const count = await tiff.getImageCount();
                const images = [], masks = [];
                for (let i = 0; i < count; i++) {
                    const image = await tiff.getImage(i);
                    ((image.fileDirectory.NewSubfileType || 0) & 4 ? masks : images).push(image);
                }
                if (this.options.pins) await loadOldMapPins();
                return { images, masks, origin: images[0].getOrigin(), size: images[0].getResolution()[0] };
            });
            this._file.catch(() => { this._file = null; });   // Try again next time
        }
        return this._file;
    },

    // Waiting on the server (vs. working out the drawing): loading.js tells
    // a slow server from a slow fit by this
    _fetchWait: function (promise) {
        this._fetching = (this._fetching || 0) + 1;
        return promise.finally(() => { this._fetching--; });
    },
    isFetching: function () {
        return (this._fetching || 0) > 0;
    },

    createTile: function (coords, done) {
        const tile = document.createElement("canvas");
        tile.width = tile.height = this.getTileSize().x;
        this._draw(coords, tile).then(() => done(null, tile), err => done(err, tile));
        return tile;
    },

    _draw: async function (coords, tile) {
        const file = await this._fetchWait(this._open());
        const level = this.options.maxNativeZoom - coords.z;   // 0: the file's full size
        const image = file.images[level];
        if (!image) return;
        const size = tile.width;
        const pixel = file.size * Math.pow(2, level);           // The file's metres per pixel
        const tileMetres = 2 * WORLD_HALF / Math.pow(2, coords.z);
        const tileLeft = -WORLD_HALF + coords.x * tileMetres, tileTop = WORLD_HALF - coords.y * tileMetres;

        // Where in the file each point of the tile comes from (file pixels), on
        // a grid every STEP pixels; the points between are interpolated
        const STEP = 32, n = size / STEP + 1;
        const from = new Float64Array(n * n * 2);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                const [mx, my] = this._source(tileLeft + i * STEP * tileMetres / size, tileTop - j * STEP * tileMetres / size);
                const fx = (mx - file.origin[0]) / pixel, fy = (file.origin[1] - my) / pixel;
                from[(j * n + i) * 2] = fx;
                from[(j * n + i) * 2 + 1] = fy;
                minX = Math.min(minX, fx); maxX = Math.max(maxX, fx);
                minY = Math.min(minY, fy); maxY = Math.max(maxY, fy);
            }
        }
        const win = [Math.max(0, Math.floor(minX) - 1), Math.max(0, Math.floor(minY) - 1),
                     Math.min(image.getWidth(), Math.ceil(maxX) + 1), Math.min(image.getHeight(), Math.ceil(maxY) + 1)];
        const w = win[2] - win[0], h = win[3] - win[1];
        if (w <= 0 || h <= 0) return;
        const [rgb, mask] = await this._fetchWait(Promise.all([
            image.readRGB({ window: win, interleave: true }),
            file.masks[level] ? file.masks[level].readRasters({ window: win, interleave: true }) : null
        ]));
        const pixels = new ImageData(size, size);
        const out = pixels.data;
        for (let y = 0; y < size; y++) {
            const gj = Math.min(n - 2, Math.floor(y / STEP)), ty = (y - gj * STEP) / STEP;
            for (let x = 0; x < size; x++) {
                const gi = Math.min(n - 2, Math.floor(x / STEP)), tx = (x - gi * STEP) / STEP;
                const a = (gj * n + gi) * 2, b = a + 2, c = a + n * 2, d = c + 2;
                const fx = (from[a] * (1 - tx) + from[b] * tx) * (1 - ty) + (from[c] * (1 - tx) + from[d] * tx) * ty;
                const fy = (from[a + 1] * (1 - tx) + from[b + 1] * tx) * (1 - ty) + (from[c + 1] * (1 - tx) + from[d + 1] * tx) * ty;
                const sx = Math.floor(fx) - win[0], sy = Math.floor(fy) - win[1];
                if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
                const k = sy * w + sx;
                if (mask && !mask[k]) continue;
                const o = (y * size + x) * 4;
                out[o] = rgb[k * 3];
                out[o + 1] = rgb[k * 3 + 1];
                out[o + 2] = rgb[k * 3 + 2];
                out[o + 3] = 255;
            }
        }
        tile.getContext("2d").putImageData(pixels, 0, 0);
    },

    // Where a point on the ground (web map metres) is drawn in the file: the
    // file's own placement, bent by this map's pins (see fitWarp), unless the
    // editor is showing it unfitted
    _source: function (mx, my) {
        if (!this.options.pins || !oldMapFitted) return [mx, my];
        if (this._warpPins !== pinsVersion) {
            const points = pinsOf(this.options.pins);
            this._warp = points.length ? fitWarp({ points: points, keepRadius: this.options.keepRadius, keepCount: this.options.keepCount }) : null;
            this._warpPins = pinsVersion;
        }
        return this._warp ? this._warp(mx, my) : [mx, my];
    }
});

// Rubber-sheeting an old map onto the ground. `points` are matching spots:
// [lng, lat on the ground today, lng, lat where the old map (as placed by its
// file) shows it]. Returns a function from ground metres to old-map metres that
// lands every point exactly on its match and bends smoothly in between (a thin-
// plate spline). A ring of points keepRadius (web map metres) out stays put,
// and past it the bending fades away over another half keepRadius, leaving the
// rest of the map where its file puts it.
function fitWarp({ points, keepRadius, keepCount }) {
    const crs = L.CRS.EPSG3857;
    const m = (lng, lat) => crs.project(L.latLng(lat, lng));
    const ground = [], shift = [];
    points.forEach(([lng, lat, oldLng, oldLat]) => {
        const g = m(lng, lat), o = m(oldLng, oldLat);
        ground.push([g.x, g.y]);
        shift.push([o.x - g.x, o.y - g.y]);
    });
    const cx = ground.reduce((s, p) => s + p[0], 0) / ground.length;
    const cy = ground.reduce((s, p) => s + p[1], 0) / ground.length;
    for (let i = 0; i < keepCount; i++) {
        const a = 2 * Math.PI * i / keepCount;
        ground.push([cx + keepRadius * Math.cos(a), cy + keepRadius * Math.sin(a)]);
        shift.push([0, 0]);
    }
    // Spline: shift(p) = a0 + a1·x + a2·y + Σ wᵢ·U(|p − pᵢ|), U(r) = r² log r,
    // in kilometres from the middle so the numbers stay small
    const P = ground.map(([x, y]) => [(x - cx) / 1000, (y - cy) / 1000]);
    const N = P.length, U = r => r > 0 ? r * r * Math.log(r) : 0;
    const A = [];
    for (let i = 0; i < N + 3; i++) A.push(new Float64Array(N + 3));
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) A[i][j] = U(Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]));
        A[i][N] = A[N][i] = 1;
        A[i][N + 1] = A[N + 1][i] = P[i][0];
        A[i][N + 2] = A[N + 2][i] = P[i][1];
    }
    const solve = values => {   // Gaussian elimination with partial pivoting
        const M = A.map((row, i) => { const r = Array.from(row); r.push(i < N ? values[i] : 0); return r; });
        const size = N + 3;
        for (let c = 0; c < size; c++) {
            let best = c;
            for (let r = c + 1; r < size; r++) if (Math.abs(M[r][c]) > Math.abs(M[best][c])) best = r;
            [M[c], M[best]] = [M[best], M[c]];
            for (let r = c + 1; r < size; r++) {
                const f = M[r][c] / M[c][c];
                for (let k = c; k <= size; k++) M[r][k] -= f * M[c][k];
            }
        }
        const x = new Float64Array(size);
        for (let r = size - 1; r >= 0; r--) {
            let v = M[r][size];
            for (let k = r + 1; k < size; k++) v -= M[r][k] * x[k];
            x[r] = v / M[r][r];
        }
        return x;
    };
    const wx = solve(shift.map(s => s[0])), wy = solve(shift.map(s => s[1]));
    const fadeFrom = keepRadius / 1000, fadeTo = 1.5 * keepRadius / 1000;
    return function (mx, my) {
        const x = (mx - cx) / 1000, y = (my - cy) / 1000;
        const r = Math.hypot(x, y);
        if (r >= fadeTo) return [mx, my];
        let dx = wx[N] + wx[N + 1] * x + wx[N + 2] * y, dy = wy[N] + wy[N + 1] * x + wy[N + 2] * y;
        for (let i = 0; i < N; i++) {
            const u = U(Math.hypot(x - P[i][0], y - P[i][1]));
            dx += wx[i] * u;
            dy += wy[i] * u;
        }
        if (r > fadeFrom) {
            const t = (r - fadeFrom) / (fadeTo - fadeFrom), keep = 1 - t * t * (3 - 2 * t);
            dx *= keep;
            dy *= keep;
        }
        return [mx + dx, my + dy];
    };
}

// ---------- Bent old maps from other sources ----------
// Both use GeoTiffTiles' _source (the ground spot to its place on the old map,
// bent by the map's pins) and draw each tile point by point the same way:
// where each point comes from, on a grid every STEP pixels, in between
// interpolated.

const STEP = 32;

// The grid: for each grid point, toPixel(old-map web metres) gives [x, y] in
// the source's own pixels
function sourceGrid(layer, coords, size, toPixel) {
    const tileMetres = 2 * WORLD_HALF / Math.pow(2, coords.z);
    const tileLeft = -WORLD_HALF + coords.x * tileMetres, tileTop = WORLD_HALF - coords.y * tileMetres;
    const n = size / STEP + 1;
    const from = new Float64Array(n * n * 2);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            const m = layer._source(tileLeft + i * STEP * tileMetres / size, tileTop - j * STEP * tileMetres / size);
            const [fx, fy] = toPixel(m[0], m[1]);
            from[(j * n + i) * 2] = fx;
            from[(j * n + i) * 2 + 1] = fy;
            minX = Math.min(minX, fx); maxX = Math.max(maxX, fx);
            minY = Math.min(minY, fy); maxY = Math.max(maxY, fy);
        }
    }
    return { from, n, minX, minY, maxX, maxY };
}

// Fill a tile: sample(sx, sy, out, o) writes one pixel (RGBA) from source
// pixel (sx, sy), or leaves it see-through
function paintTile(tile, grid, sample) {
    const size = tile.width, { from, n } = grid;
    const pixels = new ImageData(size, size), out = pixels.data;
    for (let y = 0; y < size; y++) {
        const gj = Math.min(n - 2, Math.floor(y / STEP)), ty = (y - gj * STEP) / STEP;
        for (let x = 0; x < size; x++) {
            const gi = Math.min(n - 2, Math.floor(x / STEP)), tx = (x - gi * STEP) / STEP;
            const a = (gj * n + gi) * 2, b = a + 2, c = a + n * 2, d = c + 2;
            const fx = (from[a] * (1 - tx) + from[b] * tx) * (1 - ty) + (from[c] * (1 - tx) + from[d] * tx) * ty;
            const fy = (from[a + 1] * (1 - tx) + from[b + 1] * tx) * (1 - ty) + (from[c + 1] * (1 - tx) + from[d + 1] * tx) * ty;
            sample(Math.floor(fx), Math.floor(fy), out, (y * size + x) * 4);
        }
    }
    tile.getContext("2d").putImageData(pixels, 0, 0);
}

// A photo of an old map: one image (with see-through edges), placed by a
// cubic polynomial from the old map's own placement (web metres, in km from
// `centre`) to the photo's pixels (`cu`, `cv`; `pixelScale` × that), less the
// crop's corner. The photo is matched to a scanned copy of the same map, so
// that map's pins (options.pins) bend it the same way.
const PhotoTiles = GeoTiffTiles.extend({
    _open: function () {
        if (!this._file) {
            this._file = (async () => {
                const img = new Image();
                img.crossOrigin = "anonymous";
                img.src = this._fileUrl;
                await img.decode();
                const canvas = document.createElement("canvas");
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext("2d", { willReadFrequently: true });
                ctx.drawImage(img, 0, 0);
                const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                if (this.options.pins) await loadOldMapPins();
                return { data, w: canvas.width, h: canvas.height };
            })();
            this._file.catch(() => { this._file = null; });
        }
        return this._file;
    },

    _draw: async function (coords, tile) {
        const file = await this._fetchWait(this._open());
        const o = this.options.photo;
        const toPixel = (mx, my) => {
            const x = (mx - o.centre[0]) / 1000, y = (my - o.centre[1]) / 1000;
            const t = [1, x, y, x * x, x * y, y * y, x * x * x, x * x * y, x * y * y, y * y * y];
            let u = 0, v = 0;
            for (let i = 0; i < 10; i++) { u += t[i] * o.cu[i]; v += t[i] * o.cv[i]; }
            return [u * o.pixelScale - o.crop[0], v * o.pixelScale - o.crop[1]];
        };
        const grid = sourceGrid(this, coords, tile.width, toPixel);
        if (grid.maxX < 0 || grid.maxY < 0 || grid.minX >= file.w || grid.minY >= file.h) return;
        const { data, w, h } = file;
        paintTile(tile, grid, function (sx, sy, out, k) {
            if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
            const s = (sy * w + sx) * 4;
            out[k] = data[s]; out[k + 1] = data[s + 1]; out[k + 2] = data[s + 2]; out[k + 3] = data[s + 3];
        });
    }
});

// An old map served as web map tiles (e.g. Old Maps Online), bent by its pins:
// each tile is drawn from the source tiles it needs, at the matching detail.
// options.sourceTileSize: the source's tile pixels (512: each covers what a
// 256 tile one zoom level up would); options.sourceMinZoom / sourceMaxZoom:
// the levels it serves.
const WarpedTiles = GeoTiffTiles.extend({
    _open: function () {
        if (!this._file) this._file = this.options.pins ? loadOldMapPins().then(() => ({})) : Promise.resolve({});
        return this._file;
    },

    _sourceTile: function (z, x, y) {
        this._cache = this._cache || new Map();
        const key = z + "/" + x + "/" + y;
        if (!this._cache.has(key)) {
            const url = this._fileUrl.replace("{z}", z).replace("{x}", x).replace("{y}", y);
            // null: the server has no tile there (past the map's edge). A
            // failed request is tried once more, then counts as an error
            const get = async tries => {
                try {
                    const r = await fetch(url);
                    if (r.status === 400 || r.status === 404 || r.status === 204) return null;
                    if (!r.ok) throw new Error("HTTP " + r.status);
                    return await createImageBitmap(await r.blob());
                } catch (err) {
                    if (!tries) throw err;
                    await new Promise(wake => setTimeout(wake, 1500));
                    return get(tries - 1);
                }
            };
            const loaded = this._fetchWait(get(1));
            loaded.catch(() => { if (this._cache.get(key) === loaded) this._cache.delete(key); });   // Ask again next time
            this._cache.set(key, loaded);
            if (this._cache.size > 120) this._cache.delete(this._cache.keys().next().value);   // Oldest out
        }
        return this._cache.get(key);
    },

    _draw: async function (coords, tile) {
        await this._open();
        const ts = this.options.sourceTileSize || 256;
        // The source level whose detail matches this tile's
        const z = Math.max(this.options.sourceMinZoom || 0, Math.min(this.options.sourceMaxZoom, coords.z - Math.log2(ts / 256)));
        const world = ts * Math.pow(2, z);   // Source pixels across the world
        const toPixel = (mx, my) => [(mx + WORLD_HALF) / (2 * WORLD_HALF) * world, (WORLD_HALF - my) / (2 * WORLD_HALF) * world];
        const grid = sourceGrid(this, coords, tile.width, toPixel);
        const x0 = Math.floor(grid.minX / ts), x1 = Math.floor(grid.maxX / ts);
        const y0 = Math.floor(grid.minY / ts), y1 = Math.floor(grid.maxY / ts);
        if ((x1 - x0 + 1) * (y1 - y0 + 1) > 16) return;   // Bent too far out to draw (shouldn't happen)
        const b = this.options.sourceBounds;   // Only ask for tiles the map covers
        const wanted = [];
        for (let ty = y0; ty <= y1; ty++) {
            for (let tx = x0; tx <= x1; tx++) {
                if (b) {
                    const west = tx / Math.pow(2, z) * 360 - 180, east = (tx + 1) / Math.pow(2, z) * 360 - 180;
                    const lat = t => Math.atan(Math.sinh(Math.PI * (1 - 2 * t / Math.pow(2, z)))) * 180 / Math.PI;
                    if (east < b.getWest() || west > b.getEast() || lat(ty) < b.getSouth() || lat(ty + 1) > b.getNorth()) continue;
                }
                wanted.push([tx, ty, this._sourceTile(z, tx, ty)]);
            }
        }
        if (!wanted.length) return;
        const scratch = document.createElement("canvas");
        scratch.width = (x1 - x0 + 1) * ts;
        scratch.height = (y1 - y0 + 1) * ts;
        const sctx = scratch.getContext("2d", { willReadFrequently: true });
        // Tiles the server has no copy of are left blank; only tiles it
        // couldn't send make this tile fail (and then only if none came)
        let any = false, problem = null;
        const results = await Promise.allSettled(wanted.map(w => w[2]));
        results.forEach(function (res, i) {
            if (res.status === "rejected") { problem = res.reason; return; }
            if (res.value) { sctx.drawImage(res.value, (wanted[i][0] - x0) * ts, (wanted[i][1] - y0) * ts); any = true; }
        });
        if (!any && problem) throw problem;
        if (!any) return;
        const sw = scratch.width, sh = scratch.height;
        const data = sctx.getImageData(0, 0, sw, sh).data;
        const ox = x0 * ts, oy = y0 * ts;
        paintTile(tile, grid, function (sx, sy, out, k) {
            sx -= ox; sy -= oy;
            if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) return;
            const s = (sy * sw + sx) * 4;
            out[k] = data[s]; out[k + 1] = data[s + 1]; out[k + 2] = data[s + 2]; out[k + 3] = data[s + 3];
        });
    }
});

// An old map image cut into 256-pixel tiles in its own pixels
// ({level}/{x}_{y}.webp: level 0 full size, each level half the one before),
// placed on the web map by a turn, scale and shift (options.place: web metres
// = a × (x − i·y) + b, as complex numbers), then bent by its pins
const ImageTiles = WarpedTiles.extend({
    _draw: async function (coords, tile) {
        await this._open();
        const o = this.options, ts = 256;
        const [ar, ai] = o.place.a, [br, bi] = o.place.b;
        const scale = Math.hypot(ar, ai), d = ar * ar + ai * ai;
        // The level whose pixels best match this tile's
        const tileRes = 2 * WORLD_HALF / (256 * Math.pow(2, coords.z));
        const level = Math.max(0, Math.min(o.levels - 1, Math.floor(Math.log2(tileRes / scale) + 0.3)));
        const k = Math.pow(2, level);
        const toPixel = (mx, my) => {
            // (m − b) / a, then (x, −y)
            const ur = mx - br, ui = my - bi;
            return [(ur * ar + ui * ai) / d / k, -(ui * ar - ur * ai) / d / k];
        };
        const grid = sourceGrid(this, coords, tile.width, toPixel);
        const w = Math.ceil(o.size[0] / k), h = Math.ceil(o.size[1] / k);
        const x0 = Math.max(0, Math.floor(grid.minX / ts)), x1 = Math.min(Math.ceil(w / ts) - 1, Math.floor(grid.maxX / ts));
        const y0 = Math.max(0, Math.floor(grid.minY / ts)), y1 = Math.min(Math.ceil(h / ts) - 1, Math.floor(grid.maxY / ts));
        if (x1 < x0 || y1 < y0 || (x1 - x0 + 1) * (y1 - y0 + 1) > 16) return;
        const wanted = [];
        for (let ty = y0; ty <= y1; ty++) {
            for (let tx = x0; tx <= x1; tx++) wanted.push([tx, ty, this._sourceTile(level, tx, ty)]);
        }
        const scratch = document.createElement("canvas");
        scratch.width = (x1 - x0 + 1) * ts;
        scratch.height = (y1 - y0 + 1) * ts;
        const sctx = scratch.getContext("2d", { willReadFrequently: true });
        let any = false, problem = null;
        const results = await Promise.allSettled(wanted.map(t => t[2]));
        results.forEach(function (res, i) {
            if (res.status === "rejected") { problem = res.reason; return; }
            if (res.value) { sctx.drawImage(res.value, (wanted[i][0] - x0) * ts, (wanted[i][1] - y0) * ts); any = true; }
        });
        if (!any && problem) throw problem;
        if (!any) return;
        const sw = scratch.width, sh = scratch.height;
        const data = sctx.getImageData(0, 0, sw, sh).data;
        const ox = x0 * ts, oy = y0 * ts;
        paintTile(tile, grid, function (sx, sy, out, k4) {
            if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
            sx -= ox; sy -= oy;
            if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) return;
            const s = (sy * sw + sx) * 4;
            out[k4] = data[s]; out[k4 + 1] = data[s + 1]; out[k4 + 2] = data[s + 2]; out[k4 + 3] = data[s + 3];
        });
    }
});

// Web map (EPSG:3857) metres to a latitude/longitude box
function boundsFromMetres(xmin, ymin, xmax, ymax) {
    const crs = L.CRS.EPSG3857;
    return L.latLngBounds(crs.unproject(L.point(xmin, ymin)), crs.unproject(L.point(xmax, ymax)));
}

// J. Chace's 1857 map of Rockingham County (landowners' names), as scanned and
// fitted to the ground by the Harvard Map Collection; sheet 3 of 4 (the
// southwest part) covers Hampstead. Full detail at zoom 14.
//
// Harvard's fit is off by up to about 700 m around Hampstead, and not by the
// same amount everywhere, so it's bent to fit here by the pins in
// app/data/OldMapPins.geojson (see "Old maps: pins" below), placed in the editor.

// Hampstead from a photo of the Chace map at the Hampstead Historical Society
// (sharper than Harvard's scan), the other towns faded out beyond about
// 1050-1950 m from the town line. Matched to Harvard's scan (333 points,
// about 12 m apart on average), so the Chace pins bend it the same way.
function chaceHampstead1857() {
    return new PhotoTiles(new URL("../../assets/oldmaps/chace-hampstead-1857.webp", import.meta.url).href, {
        attribution: "Hampstead Historical Society (Chace, 1857)",
        maxNativeZoom: 18,
        bounds: L.latLngBounds([42.825, -71.255], [42.935, -71.075]),
        pins: "Chace 1857",
        keepRadius: 12000,
        keepCount: 16,
        photo: {
            centre: [-7922051.562303315, 5293724.4233221635],
            cu: [1150.6211, 107.38067, 16.847573, -0.028772156, 0.67171516, 0.063139557, 0.014385129, -0.012293779, 0.0086050053, -0.0047437032],
            cv: [716.09239, 15.09097, -103.60847, 0.0064728229, 0.08002407, -0.73579314, 0.0017931007, -0.033478781, 0.018597707, -0.042876367],
            pixelScale: 2,       // Fitted on the photo at half size
            crop: [827, 0]       // Where the saved image starts in the photo
        }
    });
}

function chace1857() {
    return new GeoTiffTiles("https://hgl.harvard.edu/data/public/G3743_R6_1857_C4_SH3.tif", {
        attribution: "Harvard Map Collection, Harvard College Library",
        minNativeZoom: 8,
        maxNativeZoom: 14,
        bounds: boundsFromMetres(-7969018.82, 5261313.53, -7905423.21, 5342031.03),
        pins: "Chace 1857",
        keepRadius: 12000,
        keepCount: 16
    });
}

// ---------- Old maps: pins ----------
// Pins fit an old map to today's ground: each one is a line from a spot on the
// old map (where its file places it) to the same spot today. They're kept in
// app/data/OldMapPins.geojson (Map: which old map; Name: what the spot is) and
// placed in the editor, which hands its unsaved changes here as they happen.

export const OLD_MAPS = ["Chace 1857", "Hurd 1892", "HSS Pin Map"];   // The Map values pins can have

let pinFeatures = [];          // The pins' features
let pinsVersion = 0;           // Goes up when they change (layers then fit again)
let pinsLoading = null;
let oldMapFitted = true;       // False: old maps drawn as their files place them

function loadOldMapPins() {
    if (!pinsLoading) {
        pinsLoading = fetch(new URL("../data/OldMapPins.geojson", import.meta.url), { cache: "no-cache" })   // See fetchJSON (utils.js)
            .then(r => r.json())
            .then(fc => { if (!pinsVersion) { pinFeatures = fc.features || []; pinsVersion++; } })
            .catch(err => console.error("Old map pins couldn't be loaded", err));
    }
    return pinsLoading;
}

// [ground lng, lat, old-map lng, lat] for each of a map's pins
function pinsOf(mapName) {
    const points = [];
    pinFeatures.forEach(function (f) {
        if (f.properties.Map !== mapName || !f.geometry) return;
        const line = f.geometry.type === "MultiLineString" ? f.geometry.coordinates[0] : f.geometry.coordinates;
        if (!line || line.length !== 2) return;
        points.push([line[1][0], line[1][1], line[0][0], line[0][1]]);
    });
    return points;
}

// Draw the old maps that have pins again (once things settle)
let refitTimer = null;
function refitOldMaps() {
    clearTimeout(refitTimer);
    refitTimer = setTimeout(function () {
        Object.values(basemapLayers).forEach(function (layer) {
            if (layer.options && layer.options.pins && map.hasLayer(layer)) layer.redraw();
        });
    }, 250);
}

// The pins, drawn in the editor: an orange line from the old-map spot (open
// circle) to today's spot (dot). Not interactive: the editor finds them itself.
map.createPane("oldMapPins").style.zIndex = 580;
map.getPane("oldMapPins").style.pointerEvents = "none";
const pinsLayer = L.layerGroup();
let pinsHidden = null;
let pinsMap = OLD_MAPS[0];   // Whose pins are drawn (the old map being fitted)

function drawPins() {
    pinsLayer.clearLayers();
    const look = { pane: "oldMapPins", interactive: false, pmIgnore: true, snapIgnore: true };
    pinFeatures.forEach(function (f) {
        if (f.properties.id === pinsHidden || !f.geometry || f.properties.Map !== pinsMap) return;
        const line = f.geometry.type === "MultiLineString" ? f.geometry.coordinates[0] : f.geometry.coordinates;
        if (!line || !line.length) return;
        const ll = line.map(c => [c[1], c[0]]);
        if (!oldMapFitted && ll.length > 1) {
            L.polyline(ll, Object.assign({ color: "#FF6D00", weight: 2, dashArray: "4,4" }, look)).addTo(pinsLayer);
            L.circleMarker(ll[0], Object.assign({ radius: 5, color: "#FF6D00", weight: 2, fill: false }, look)).addTo(pinsLayer);
        }
        L.circleMarker(ll[ll.length - 1], Object.assign({ radius: 4, color: "#ffffff", weight: 1.5, fillColor: "#FF6D00", fillOpacity: 1 }, look))
            .bindTooltip(f.properties.Name || "", { direction: "top", offset: [0, -6] })
            .addTo(pinsLayer);
    });
}

// From the editor: all the pins as they now are (hide: the one it's drawing
// itself; mapName: the old map whose pins to draw)
export function setOldMapPins(fc, hide, mapName) {
    pinFeatures = fc.features || [];
    pinsHidden = hide == null ? null : hide;
    if (mapName) pinsMap = mapName;
    pinsVersion++;
    pinsLoading = Promise.resolve();
    drawPins();
    if (oldMapFitted) refitOldMaps();
}

// From the editor: show the pins (while editing them)
export function showOldMapPins(visible) {
    if (visible) pinsLayer.addTo(map); else pinsLayer.remove();
}

// From the editor: old maps fitted by their pins (true), or as their files
// place them (false: for placing pins, whose old-map ends are in the file's places)
export function setOldMapFitted(fitted) {
    if (oldMapFitted === fitted) return;
    oldMapFitted = fitted;
    drawPins();
    refitOldMaps();
}

const DEFAULT_BASEMAP = preset.defaults.basemap; // This page's starting basemap (presets.js)

// These names must match the labels in basemapLayers below exactly.
// Mono walls draw white on these and black on everything else.
const darkBasemaps = new Set([
    "ArcGIS 30cm Satellite (2025)",
    "NH 30cm Aerial (2023)",
    "NH 6in Aerial (2021/2022, leaf off)",
    "NH 60cm Aerial (2021)",
    "NH 60cm Aerial (2018)",
    "NH 60cm Aerial (2016)",
    "NH 1ft Aerial (2015, leaf off)",
    "NH 1m Aerial (2014)",
    "NH 1m Aerial (2012)",
    "NH 1m Aerial (2011)",
    "NH 1ft Aerial (2010–2011, leaf off)",
    "NH 1m Aerial (2009)",
    "NH 1m Aerial (2008)",
    "NH 1ft Aerial (2005, leaf off)",
    "NH 1m Aerial (2003)",
    "NH 1m Aerial (1992–1998)",
    "NH 3ft Aerial (1974)",
    "NH 3ft Aerial (1962)",
    "ArcGIS Dark Gray",
    "ArcGIS Hillshade (Dark)",
    "NH LiDAR Bare Earth NW (2022)",
    "NH LiDAR Bare Earth NE (2022)"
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
    "ArcGIS 30cm Satellite (2025)": getV2Basemap("arcgis/imagery"),
    "NH 30cm Aerial (2023)":     nhImageLayer("NH_NAIP_2023_30cm", "NH GRANIT / USDA"),
    "NH 6in Aerial (2021/2022, leaf off)": nhImageLayer("NH_2021_2022_6in_RGB", "NH GRANIT / USGS"),
    // Four-band (with infrared) services: show the first three, red, green and blue
    "NH 60cm Aerial (2021)":     nhImageLayer("NH_NAIP_2021", "NH GRANIT / USDA", { extraParams: "&bandIds=0,1,2" }),
    "NH 60cm Aerial (2018)":     nhImageLayer("NH_NAIP_2018_RGB", "NH GRANIT / USDA"),
    "NH 60cm Aerial (2016)":     nhImageLayer("NH_NAIP_2016_RGB", "NH GRANIT / USDA", { extraParams: "&bandIds=0,1,2" }),
    "NH 1ft Aerial (2015, leaf off)":      nhImageLayer("NH_2015_1ft_RGB", "NH GRANIT"),
    "NH 1m Aerial (2014)":       nhImageLayer("NH_NAIP_2014_RGB", "NH GRANIT / USDA", { extraParams: "&bandIds=0,1,2" }),
    // This service doesn't mark its "no data" areas, so they'd come back black;
    // treat pixels that are black in every band as "no data" (see-through)
    "NH 1m Aerial (2012)":       nhImageLayer("NH_NAIP_2012", "NH GRANIT / USDA",
                                     { extraParams: "&noData=0&noDataInterpretation=esriNoDataMatchAll" }),
    "NH 1m Aerial (2011)":       nhImageLayer("NH_NAIP_2011_RGB", "NH GRANIT / USDA", { extraParams: "&bandIds=0,1,2" }),
    "NH 1ft Aerial (2010–2011, leaf off)": nhImageLayer("NH_2010_2011_1ft_RGB", "NH GRANIT / UNH"),
    "NH 1m Aerial (2009)":       nhImageLayer("NH_NAIP_2009_RGB", "NH GRANIT / USDA"),
    "NH 1m Aerial (2008)":       nhImageLayer("NH_NAIP_2008_RGB", "NH GRANIT / USDA"),
    "NH 1ft Aerial (2005, leaf off)":      nhImageLayer("Regional_2005_1ft_RGB", "NH GRANIT"),
    "NH 1m Aerial (2003)":       nhImageLayer("NH_NAIP_2003_RGB", "NH GRANIT / USDA"),
    // Black-and-white: the 1998 photos where there are some, else 1995 or 1992
    "NH 1m Aerial (1992–1998)":  nhImageLayer("NH_DOQs_92_98", "NH GRANIT / USGS"),
    "NH 3ft Aerial (1974)":          nhImageLayer("Regional1974Pan", "NH GRANIT / UNH"),
    "NH 3ft Aerial (1962)":          nhImageLayer("Regional1962Pan", "NH GRANIT / UNH"),
    // --- Topographic ---
    // Esri's seamless USA topo: National Geographic's TOPO! scans of the USGS
    // 7.5' quads (here the 1979-1988 editions)
    "USA USGS 7.5′ Topo (1979–1988)": L.esri.tiledMapLayer({
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/USA_Topo_Maps/MapServer",
        maxNativeZoom: 15,
        maxZoom: 22,   // Stretched beyond its own detail (15) to the map's deepest zoom, rather than vanishing
        attribution: "Esri, National Geographic, USGS"
    }),
    // 1:24,000 sheets: Sandown and Kingston (1981, the north half of town) and
    // Salem Depot (1979, the south half), with the 1:25,000 Haverhill sheet
    // (1985) under them for the town's southeast corner
    "Hampstead Area USGS 7.5′ Topo (1979–1985)": usgsTopo([7027, 6871, 7019, 5171], [[42.75, -71.25], [43.0, -71.0]]),
    "Hampstead Area USGS 15′ Topo (1956)": hampsteadTopo(249),
    "Hampstead Area USGS 15′ Topo (1947)": hampsteadTopo(250),
    "Hampstead Area USGS 15′ Topo (1935)": hampsteadTopo(251),
    "Hampstead Area USGS 15′ Topo (1893)": hampsteadTopo(252),
    // --- Old Maps ---
    // D. H. Hurd's 1892 Town and City Atlas of New Hampshire: the "E. Kingston,
    // Danville, Hampstead" page (David Rumsey collection), fitted on Old Maps
    // Online / Georeferencer; tiles from Shamus's own account (its key)
    // Bent further by its own pins ("Hurd 1892")
    "Hurd Hampstead (1892)": new WarpedTiles(
        "https://wmts.oldmapsonline.org/maps/c033cfc2-70d7-51be-82bc-0170f4262132/2017-09-13T11:02:41.490467Z/{z}/{x}/{y}.png?key=WEF0ayWZCTB92s6m7mpU", {
            attribution: "David Rumsey Map Collection; Old Maps Online",
            sourceTileSize: 512,   // Each 512-pixel tile covers a 256 tile's area
            sourceMinZoom: 13,     // It serves 13 to 16
            sourceMaxZoom: 16,
            minZoom: 11,
            maxNativeZoom: 18,
            sourceBounds: L.latLngBounds([42.8511, -71.2388], [42.9200, -71.1026]),
            bounds: L.latLngBounds([42.835, -71.26], [42.935, -71.08]),
            pins: "Hurd 1892",
            keepRadius: 12000,
            keepCount: 16
        }),
    "Chace Hampstead (1857)": chaceHampstead1857(),
    "Chace Rockingham County (1857)": chace1857(),
    // A road survey map at the Hampstead Historical Society, cleaned up from
    // a scan. Placed at first by Phillips Pond and Angle Pond only: its pins
    // ("HSS Pin Map", without the year, so the pins stay its when the year is
    // known) do the rest
    "HSS Pin Map (18??)": new ImageTiles(new URL("../../assets/oldmaps/hss-pin-map/", import.meta.url).href + "{z}/{x}_{y}.webp", {
        attribution: "Hampstead Historical Society",
        place: { a: [2.2288008688813186, 2.6571231451392263], b: [-7938396.999291516, 5297987.313387968] },
        size: [5580, 12984],
        levels: 7,
        minZoom: 10,
        maxNativeZoom: 18,
        bounds: L.latLngBounds([42.66, -71.38], [43.06, -70.80]),
        pins: "HSS Pin Map",
        keepRadius: 30000,
        keepCount: 16
    }),
    // --- Terrain ---
    "ArcGIS Terrain": getV2Basemap("arcgis/terrain"),
    "ArcGIS Hillshade (Light)": getV2Basemap("arcgis/hillshade/light"),
    "ArcGIS Hillshade (Dark)": getV2Basemap("arcgis/hillshade/dark"),
    "NH LiDAR Bare Earth NW (2022)": nhImageLayer("LiDAR_Bare_Earth_NW_HS_NH_2022_img", "NH GRANIT / UNH"),
    "NH LiDAR Bare Earth NE (2022)": nhImageLayer("LiDAR_Bare_Earth_NE_HS_NH_2022_img", "NH GRANIT / UNH"),
    // Lit from several directions at once, so no slope direction is hidden in shadow
    "NH LiDAR Bare Earth Multi (2022)": nhImageLayer("LiDAR_Bare_Earth_multi_HS_NH_2022", "NH GRANIT / UNH"),
    // Steepness: white is flat, black is 30° or steeper
    "NH LiDAR Slope (2020)": nhImageLayer("LiDAR_Derived_Slope_Degree_NH", "NH GRANIT / UNH", {
        format: "png",
        extraParams: "&renderingRule=" + encodeURIComponent(JSON.stringify({
            rasterFunction: "Stretch",
            rasterFunctionArguments: { StretchType: 5, Min: 255, Max: 0, Statistics: [[0, 30, 8, 5]], DRA: false }
        }))
    }),
    // First returns: the tops of trees and buildings, not the ground
    "NH LiDAR Surface Multi (2020)": nhImageLayer("DSM_Multi_HS_NH", "NH GRANIT / UNH"),
    // Height above the ground (surface minus bare earth): trees and buildings on flat ground
    "NH LiDAR Above Ground Multi (2020)": nhImageLayer("nDSM_Multi_HS_NH", "NH GRANIT / UNH"),
    // The older (2011) seacoast LiDAR, coarser
    "NH LiDAR Seacoast (2011)": nhImageLayer("Southeast_LiDAR_HS", "NH GRANIT / UNH")
};

// Basemaps just added, still being tried out: listed in red (none now)
const NEW_BASEMAPS = new Set([]);

// The clearest for seeing the ground (walls, cellar holes, paths): fine detail,
// flown in spring before the leaves came out. Starred in the list.
const BEST_BASEMAPS = new Set([
    "NH 6in Aerial (2021/2022, leaf off)", "NH 1ft Aerial (2015, leaf off)",
    "NH 1ft Aerial (2010–2011, leaf off)", "NH 1ft Aerial (2005, leaf off)"
]);

// Heading shown in the basemap list just above each named basemap
const basemapGroupStarts = {
    "ArcGIS Navigation": "Basic",
    "ArcGIS 30cm Satellite (2025)": "Satellite/Aerial",
    "USA USGS 7.5′ Topo (1979–1988)": "Topographic",
    "Hurd Hampstead (1892)": "Old Maps",
    "ArcGIS Terrain": "Terrain"
};

// Basemaps that have been renamed: old saved settings and shared links still find them
const RENAMED = {
    "Hurd Hampstead–Danville–E. Kingston (1892)": "Hurd Hampstead (1892)",
    "ArcGIS Topo": "ArcGIS Terrain",
    "ArcGIS Topographic": "ArcGIS Terrain",
    "USGS Imagery (2017-2021)": "NH 60cm Aerial (2021)",
    "USGS Quads (1968)": "Hampstead Area USGS 7.5′ Topo (1979–1985)",
    "USGS Quads (1955)": "Hampstead Area USGS 7.5′ Topo (1979–1985)",
    "ArcGIS Imagery (2022-2024)": "ArcGIS 30cm Satellite (2025)",
    "NH Aerial (2023:30cm)": "NH 30cm Aerial (2023)",
    "NH Aerial (2021/2022:6in)": "NH 6in Aerial (2021/2022, leaf off)",
    "NH Aerial (2021:60cm)": "NH 60cm Aerial (2021)",
    "NH Aerial (2018:60cm)": "NH 60cm Aerial (2018)",
    "NH Aerial (2016:60cm)": "NH 60cm Aerial (2016)",
    "NH Aerial (2015:1ft)": "NH 1ft Aerial (2015, leaf off)",
    "NH Aerial (2014:1m)": "NH 1m Aerial (2014)",
    "NH Aerial (2012:1m)": "NH 1m Aerial (2012)",
    "NH Aerial (2011:1m)": "NH 1m Aerial (2011)",
    "NH Aerial (2010–2011:1ft)": "NH 1ft Aerial (2010–2011, leaf off)",
    "NH Aerial (2009:1m)": "NH 1m Aerial (2009)",
    "NH Aerial (2008:1m)": "NH 1m Aerial (2008)",
    "NH Aerial (2005:1ft)": "NH 1ft Aerial (2005, leaf off)",
    "NH Aerial (2003:1m)": "NH 1m Aerial (2003)",
    "NH Aerial (1992–1998:1m)": "NH 1m Aerial (1992–1998)",
    "NH Aerial (1974)": "NH 3ft Aerial (1974)",
    "NH Aerial (1962)": "NH 3ft Aerial (1962)",
    "USA Scanned Topo": "USA USGS 7.5′ Topo (1979–1988)",
    "USGS Quads (1979–1985)": "Hampstead Area USGS 7.5′ Topo (1979–1985)",
    "Hampstead Topo (1956)": "Hampstead Area USGS 15′ Topo (1956)",
    "Hampstead Topo (1947)": "Hampstead Area USGS 15′ Topo (1947)",
    "Hampstead Topo (1935)": "Hampstead Area USGS 15′ Topo (1935)",
    "Hampstead Topo (1893)": "Hampstead Area USGS 15′ Topo (1893)",
    "Chace Rockingham Co. (1857)": "Chace Rockingham County (1857)",
    "ArcGIS Hillshade (light)": "ArcGIS Hillshade (Light)",
    "ArcGIS Hillshade (dark)": "ArcGIS Hillshade (Dark)",
    "NH LiDAR Bare Earth (NW)": "NH LiDAR Bare Earth NW (2022)",
    "NH LiDAR Bare Earth (NE)": "NH LiDAR Bare Earth NE (2022)",
    "NH LiDAR Bare Earth (multi)": "NH LiDAR Bare Earth Multi (2022)",
    "NH LiDAR Slope": "NH LiDAR Slope (2020)",
    "NH LiDAR Surface (multi)": "NH LiDAR Surface Multi (2020)",
    "NH LiDAR Above Ground (multi)": "NH LiDAR Above Ground Multi (2020)",
    "NH Aerial (2010-2011:1ft)": "NH 1ft Aerial (2010–2011, leaf off)"
};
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

// A basemap's name in the list, with a star for the clearest
function nameHtml(name) {
    return esc(name) + (BEST_BASEMAPS.has(name) ? ' <span class="basemap-star" title="Among the clearest: fine detail, flown with the leaves off">★</span>' : "") +
        serviceMarkHtml(name);
}

// ---------- A server that's down (loading.js) ----------
// Its basemaps are marked: "down" (can't load here), "partly saved" (some of
// this view's tiles are stored in this browser) or "saved here" (all of them
// are, so it still shows). Worked out again as the map moves, while it's down.
const serviceMarks = {};   // Basemap name -> "down", "partly" or "saved"
const MARK_TEXT = {
    down: ["down", "isn't responding: this can't load right now"],
    partly: ["partly saved", "isn't responding: only the parts of this view you've seen before (saved in this browser) will show"],
    saved: ["saved here", "isn't responding, but this view is saved in this browser, so it still shows"]
};
function serviceMarkHtml(name) {
    const mark = serviceMarks[name];
    if (!mark) return "";
    const server = serverOf(basemapLayers[name]);
    return ` <span class="basemap-svc basemap-svc-${mark}" title="${esc(server + " " + MARK_TEXT[mark][1])}">${MARK_TEXT[mark][0]}</span>`;
}

let marksRun = 0;
async function updateServiceMarks() {
    const run = ++marksRun;
    const next = {};
    for (const name of Object.keys(basemapLayers)) {
        const layer = basemapLayers[name];
        if (!(layer instanceof L.TileLayer) || !serverDown(serverOf(layer))) continue;
        const share = await storedShare(layer);
        if (run !== marksRun) return;   // The map moved on meanwhile
        next[name] = share >= 0.999 ? "saved" : share > 0 ? "partly" : "down";
    }
    const changed = Object.keys(next).length !== Object.keys(serviceMarks).length || Object.keys(next).some(n => next[n] !== serviceMarks[n]);
    if (!changed) return;
    Object.keys(serviceMarks).forEach(n => delete serviceMarks[n]);
    Object.assign(serviceMarks, next);
    layersControl._render();
    if (layersControl._container.classList.contains("leaflet-control-layers-expanded")) layersControl.expand();
}
let marksTimer = null;
function scheduleServiceMarks() {
    clearTimeout(marksTimer);
    marksTimer = setTimeout(updateServiceMarks, 300);
}
map.on("servicestatus", scheduleServiceMarks);
map.on("moveend", function () { if (Object.keys(serviceMarks).length) scheduleServiceMarks(); });

let listHeld = false;   // True: the list stays open (a tour is showing it; tour.js)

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
        // Not when the mouse leaves the window (e.g. off the left edge); the
        // margin around the open list counts as the list too (basemaps.css)
        box.addEventListener("mouseleave", e => { if (canHover.matches && e.relatedTarget) this.collapse(); });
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
        if (listHeld) return this;   // Kept open while a tour shows it (tour.js)
        this._container.classList.remove("leaflet-control-layers-expanded");
        return this;
    },

    _row: function (name, type, checked) {
        return `<label class="basemap-row${NEW_BASEMAPS.has(name) ? " basemap-new" : ""}"><input type="${type}" name="basemap" value="${esc(name)}"${checked ? " checked" : ""}> <span>${nameHtml(name)}</span></label>`;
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
                        <label class="basemap-row${NEW_BASEMAPS.has(name) ? " basemap-new" : ""}"><input type="checkbox" name="basemap" value="${esc(name)}" checked${stack.length === 1 ? " disabled" : ""}> <span>${nameHtml(name)}</span></label>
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
        let group = "";
        Object.keys(basemapLayers).forEach(function (name) {
            if (basemapGroupStarts[name]) {
                // A heading, unless all of its basemaps are up in the stack
                group = `<div class="basemap-group-header">${esc(basemapGroupStarts[name])}</div>`;
            }
            if (overlay && stack.includes(name)) return;   // Shown at the top instead
            html += group + this._row(name, type, !overlay && name === currentBasemapName);
            group = "";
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

    // While a see-through slider is held, hide the list below the line. The
    // width is held as it was, so the slider doesn't stretch or shrink under
    // the mouse when the hidden list was what set the width
    _startAdjusting: function () {
        const box = this._container;
        box.style.width = getComputedStyle(box).width;
        box.classList.add("basemap-adjusting");
        const done = () => {
            box.classList.remove("basemap-adjusting");
            box.style.width = "";
            window.removeEventListener("pointerup", done);
            window.removeEventListener("pointercancel", done);
        };
        window.addEventListener("pointerup", done);
        window.addEventListener("pointercancel", done);
    },

    // Drag a basemap up or down the stack by its grip; the map follows as it
    // passes the others. The list below the stack hides meanwhile, as for the
    // sliders, so more of the map shows
    _startDrag: function (row, e) {
        e.preventDefault();
        this._startAdjusting();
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

// ---------- For the tours (tour.js) ----------


// The basemap choices, to put back after a tour
export function basemapState() {
    return { overlay: overlay, stack: stack.slice(), current: currentBasemapName, opacity: Object.assign({}, opacity) };
}

export function setBasemapState(state) {
    overlay = state.overlay;
    stack = state.stack.slice();
    currentBasemapName = state.current;
    opacity = Object.assign({}, state.opacity);
    apply();
    layersControl._render();
}

// Open the list and keep it open (on), or let it close again (off)
export function holdBasemapList(on) {
    if (on) {
        layersControl.expand();
        listHeld = true;
    } else {
        listHeld = false;
        layersControl.collapse();
    }
}

export function basemapControlElement() {
    return layersControl.getContainer();
}

// ---------- For the landmarks' histories (history.js) ----------

// [words](basemap:Chace Hampstead (1857)): that basemap alone (Overlay off).
// Its name as in the list (any case), an old name, or its link name
// (chace-hampstead-1857). False if there's none by that name.
export function showBasemap(name) {
    const want = String(name || "").trim();
    let found = known(newName(want)) ? newName(want) : null;
    if (!found) {
        const slug = basemapSlug(want);
        found = Object.keys(basemapLayers).find(n => basemapSlug(n) === slug) ||
                (Object.keys(RENAMED).find(old => basemapSlug(old) === slug) && RENAMED[Object.keys(RENAMED).find(old => basemapSlug(old) === slug)]) || null;
    }
    if (!found) return false;
    overlay = false;
    stack = [found];
    currentBasemapName = found;
    apply();
    layersControl._render();
    return true;
}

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
