// Image gallery for the whole site (map pages and, later, history pages).
//
//   import { openGallery } from ".../assets/gallery/gallery.js";
//   openGallery({
//       title: "Randall Woods Estate",
//       items: [{ src: "big.webp", thumb: "small.webp", original: "scan.png",
//                 caption: "D-11220", width: 1800, height: 1200 }, ...],
//       (also, per item: originalTitle, the "open the original" link's tooltip
//        (e.g. "Open the NHDOT PDF at this page"); onMap, a function: a "Show
//        on the map" button calls it for the picture showing; compare:
//        { then, now, width, height, thenThumb, nowThumb }, a Then & Now pair
//        for this picture: in the single view it starts fading from one to
//        the other (compare.js), with buttons for the other ways and ✕ for
//        the photo itself; its thumbnails fade between the pair's too, and
//        get a badge; embed: { url, title }, a page to show in place of the
//        picture (Google Street View: an <iframe>, single view only; the
//        picture in src is its stand-in, and its tile); badge, a word on its
//        thumbnail, e.g. "Street View"; thumbFallback, a picture for the
//        thumbnail if its own fails to load)
//       (also, per item: info: { title, line, parts }, its title and a line of
//        details, shown under the picture in the single view; onMapTitle,
//        the map button's tooltip)
//       next: { label: "Next folder", name: "East Road", go: fn },   // optional: past the
//       prev: { ... },        // last (first) picture, the arrows go on to another set (go opens it)
//       start: 0,             // which image to show first
//       key: "landmark:12",   // optional: what's showing (galleryKey(), below)
//       layout: "single"      // "single": one big image with arrows, zoom buttons and a thumbnail ribbon
//                             // "tiles":  all the images as thumbnails (size set by a slider)
//                             // "same":   if the gallery is already open, keep its layout (else "single")
//   });
// width and height (any unit, only their ratio counts) let thumbnails take
// their true shape before they load; they're optional.
//
//   showGalleryMessage("Boundary marker AH7", "No photos ...");
// keeps an open gallery open with just a title and a message (something
// chosen that has no images), so it doesn't close and reopen while stepping
// through things; the next openGallery with layout "same" picks up where it was.
//
// How it shows:
//   - Wide screens: docked as a panel down the right-hand side of the page (drag
//     its left edge to resize), or floating over the whole page; the button in
//     its top bar switches, and the choice is remembered.
//   - Phones and small screens: always over the whole page; the phone's Back
//     button closes it.
//   - Full screen (the browser's own), from its top bar.
//   - The thumbnail ribbon under the big image scrolls, and its top edge drags
//     to make it taller or shorter; the tile size has a slider. Both are remembered.
// galleryKey() is the key of what's showing (null when closed, or for a gallery
// opened without one); a window "gallerychange" event says when it changes.
//
// While docked, it sets --gallery-dock on the page (its width) and adds the
// class "gallery-docked" to <body>, so a page can make room for it; it also
// sends a window "resize" event whenever it changes size, so maps redraw.
//
// The big image (zoom, pan, rotate) is Viewer.js (MIT licence,
// https://github.com/fengyuanchen/viewerjs), loaded the first time a gallery
// opens. Its own toolbar and thumbnail strip are replaced by the gallery's.

import { openContribute } from "../contribute/contribute.js";
import { mountCompare, swipeGoes, COMPARE_MODES, COMPARE_ICONS, COMPARE_TITLES } from "./compare.js";

const VIEWER_VERSION = "1.15.2";
const VIEWER_BASE = `https://cdn.jsdelivr.net/npm/viewerjs@${VIEWER_VERSION}/dist/`;
const STORE_KEY = "hampsteadHistory.gallery";
const SMALL_SCREEN = window.matchMedia("(max-width: 768px), (hover: none) and (pointer: coarse)");

const TILE_SIZES = { min: 100, max: 400, step: 20, initial: 200 };   // Tile height, in pixels
const RIBBON_SIZES = { min: 60, initialWide: 130, initialSmall: 96 }; // Ribbon height, in pixels

const ICONS = {
    tiles: "M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z",
    single: "M3 3h18v12H3zm2 2v8h14V5zM3 17h5v4H3zm6.5 0h5v4h-5zm6.5 0h5v4h-5z",   // One image over a strip of thumbnails
    dock: "M3 4h18v16H3zm2 2v12h8V6zm10 0v12h4V6z",
    float: "M19 7h-8v6h8zm2-4H3a2 2 0 0 0-2 2v14c0 1.1.9 1.98 2 1.98h18c1.1 0 2-.88 2-1.98V5a2 2 0 0 0-2-2zm0 16.01H3V4.98h18z",
    fullscreen: "M7 14H5v5h5v-2H7zm-2-4h2V7h3V5H5zm12 7h-3v2h5v-5h-2zM14 5v2h3v3h2V5z",
    exitFullscreen: "M5 16h3v3h2v-5H5zm3-8H5v2h5V5H8zm6 11h2v-3h3v-2h-5zm2-11V5h-2v5h5V8z",
    onMap: "M20.5 3l-.16.03L15 5.1 9 3 3.36 4.9c-.21.07-.36.25-.36.48V20.5c0 .28.22.5.5.5l.16-.03L9 18.9l6 2.1 5.64-1.9c.21-.07.36-.25.36-.48V3.5c0-.28-.22-.5-.5-.5zM15 19l-6-2.11V5l6 2.11z",
    original: "M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3z",
    close: "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
    prev: "M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z",
    next: "M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z",
    zoomIn: "M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zm.5-7H9v2H7v1h2v2h1v-2h2V9h-2z",
    zoomOut: "M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zM7 9h5v1H7z",
    fit: "M5 5h5V3H3v7h2zm5 14H5v-5H3v7h7zm11-5h-2v5h-5v2h7zm-2-4h2V3h-7v2h5z",
    rotateLeft: "M7.11 8.53 5.7 7.11C4.8 8.27 4.24 9.61 4.07 11h2.02c.14-.87.49-1.72 1.02-2.47zM6.09 13H4.07c.17 1.39.72 2.73 1.62 3.89l1.41-1.42c-.52-.75-.87-1.59-1.01-2.47zm1.01 5.32c1.16.9 2.51 1.44 3.9 1.61V17.9c-.87-.15-1.71-.49-2.46-1.03zM13 4.07V1L8.45 5.55 13 10V6.09c2.84.48 5 2.94 5 5.91s-2.16 5.43-5 5.91v2.02c3.95-.49 7-3.85 7-7.93s-3.05-7.44-7-7.93z",
    rotateRight: "M15.55 5.55 11 1v3.07C7.06 4.56 4 7.92 4 12s3.05 7.44 7 7.93v-2.02c-2.84-.48-5-2.94-5-5.91s2.16-5.43 5-5.91V10zM19.93 11a7.9 7.9 0 0 0-1.62-3.89l-1.42 1.42c.54.75.88 1.6 1.02 2.47zM13 17.9v2.02c1.39-.17 2.74-.71 3.9-1.61l-1.44-1.44c-.75.54-1.59.89-2.46 1.03zm3.89-2.42 1.42 1.41c.9-1.16 1.45-2.5 1.62-3.89h-2.02c-.14.87-.48 1.72-1.02 2.48z"
};

function icon(name) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="${ICONS[name]}"/></svg>`;
}

function iconButton(act, name, label) {
    return `<button type="button" data-act="${act}" title="${label}" aria-label="${label}">${icon(name)}</button>`;
}

// ---------- Remembered choices (docked or floating, panel width, tile and ribbon sizes) ----------

function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
}

function savePrefs(changes) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(Object.assign(loadPrefs(), changes))); } catch (e) { /* not saved */ }
}

// ---------- Viewer.js, loaded once ----------

let viewerLoading = null;

function loadViewer() {
    if (!viewerLoading) {
        viewerLoading = new Promise(function (resolve, reject) {
            const css = document.createElement("link");
            css.rel = "stylesheet";
            css.href = VIEWER_BASE + "viewer.min.css";
            document.head.appendChild(css);
            const script = document.createElement("script");
            script.src = VIEWER_BASE + "viewer.min.js";
            script.onload = function () { patchViewer(window.Viewer); resolve(window.Viewer); };
            script.onerror = function () { viewerLoading = null; reject(new Error("Viewer.js didn't load")); };
            document.head.appendChild(script);
        });
    }
    return viewerLoading;
}

// A finger swiping a picture that fits the stage: Viewer.js moves the picture
// with the finger, but only changes picture when it's let go past half the
// stage's width (a long way on a phone held sideways), and then the new one
// just appears. Instead, a swipe goes on as the gallery's own swipes do
// (compare.js swipeGoes: a fifth of the width, or a flick), and the gallery
// slides the pictures across (slideTo). Its handlers are bound when a viewer
// is made, so this changes them for every viewer.
function patchViewer(V) {
    if (!V || V.prototype.galleryPatched) return;
    V.prototype.galleryPatched = true;
    const down = V.prototype.pointerdown, up = V.prototype.pointerup;
    V.prototype.pointerdown = function (event) {
        this.swipeStart = performance.now();
        return down.call(this, event);
    };
    V.prototype.pointerup = function (event) {
        const onSwipe = this.options.onSwipe;
        if (onSwipe && this.action === "switch" && this.switching) {
            const dx = this.imageData.x - this.switching.x;
            if (swipeGoes(dx, performance.now() - (this.swipeStart || 0), this.viewerData.width)) {
                this.switching = false;   // Viewer.js leaves the picture where the finger left it...
                up.call(this, event);
                onSwipe(dx < 0 ? 1 : -1);   // ...and it slides on from there
                return;
            }
        }
        return up.call(this, event);
    };
}

// ---------- The panel ----------

let el = null;          // The gallery's root element, made on first use
let viewer = null;      // The Viewer.js instance for the current set
let state = null;       // { title, items, index, layout }
let historyPushed = false;
let settleTimer = null;

function esc(s) {
    return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// Thumbnail <img>, with its true shape known before it loads
function thumbHtml(item) {
    const c = item.compare;
    if (c && c.thenThumb && c.nowThumb) {
        // The pair's own thumbnails, Then fading into Now and back (gallery.css)
        const size = c.width && c.height ? ` width="${c.width}" height="${c.height}"` : "";
        return `<span class="gallery-tn-thumb${c.then2Thumb ? " gallery-tn-thumb-3" : ""}">` +
            `<img src="${esc(c.nowThumb)}"${size} alt="${esc(item.alt || item.caption || "")}" loading="lazy" draggable="false">` +
            (c.then2Thumb ? `<img class="gallery-tn-then2" src="${esc(c.then2Thumb)}" alt="" loading="lazy" draggable="false">` : "") +
            `<img class="gallery-tn-then" src="${esc(c.thenThumb)}" alt="" loading="lazy" draggable="false"></span>` +
            `<span class="gallery-tn-badge" title="Has a Then &amp; Now pair">Then &amp; Now</span>`;
    }
    const size = item.width && item.height ? ` width="${item.width}" height="${item.height}"` : "";
    return `<img src="${esc(item.thumb || item.src)}"${size}${fallbackAttr(item)} alt="${esc(item.alt || item.caption || "")}" loading="lazy" draggable="false">` +
        (c ? `<span class="gallery-tn-badge" title="Has a Then &amp; Now pair">Then &amp; Now</span>` :
         item.badge ? `<span class="gallery-tn-badge">${esc(item.badge)}</span>` : "");
}

// A thumbnail that fails to load shows item.thumbFallback instead
function fallbackAttr(item) {
    if (!item.thumbFallback) return "";
    return ` onerror="this.onerror=null;this.src='${esc(item.thumbFallback).replace(/'/g, "%27")}'"`;
}

// ---------- A page in place of the picture (item.embed: Street View) ----------

let embedding = null;   // The url showing, while it shows

function autoEmbed() {
    const item = state && state.items[state.index];
    if (!item || !item.embed || state.layout !== "single") { stopEmbed(); return; }
    const box = el.querySelector(".gallery-embed");
    if (embedding !== item.embed.url) {
        box.innerHTML = `<iframe src="${esc(item.embed.url)}" title="${esc(item.embed.title || "")}" loading="lazy" allowfullscreen ` +
            `referrerpolicy="no-referrer-when-downgrade"></iframe>`;
        embedding = item.embed.url;
    }
    box.hidden = false;
    el.classList.add("gallery-embedding");
    placeOriginal();
}

function stopEmbed() {
    if (!el) return;
    const box = el.querySelector(".gallery-embed");
    if (embedding) { box.innerHTML = ""; embedding = null; }
    box.hidden = true;
    el.classList.remove("gallery-embedding");
}

// ---------- Then & Now (compare.js) ----------

let compare = null;   // The Then & Now view over the single view's picture, while it shows
let compareOff = -1;  // The picture whose Then & Now was closed (✕, Esc): it stays the photo until another is chosen

// A picture with a pair starts on the way last chosen (remembered in this
// browser), else its fade, in the single view
function autoCompare() {
    const item = state && state.items[state.index];
    if (!item || !item.compare || compare || state.layout !== "single" || state.index === compareOff) return;
    const last = loadPrefs().compareMode;
    startCompare(COMPARE_MODES.includes(last) ? last : "fade", true);
}

function startCompare(mode, quietly) {
    const item = state && state.items[state.index];
    if (!item || !item.compare) return;
    const box = el.querySelector(".gallery-compare");
    if (compare) compare.setMode(mode);
    else {
        box.hidden = false;
        compare = mountCompare(box, Object.assign({ mode: mode, onSwipe: dir => slideTo(dir) }, item.compare));
        el.classList.add("gallery-comparing");
        clearTopLabels();
    }
    markCompareButtons();
    if (!quietly) box.querySelector(".tn-frame").focus({ preventScroll: true });
}

// A label at the picture's top left goes below the Then & Now buttons when
// the picture reaches up under them (compare.js --tn-top-clear)
let clearWatch = null;
function clearTopLabels() {
    const box = el.querySelector(".gallery-compare");
    const frame = box.querySelector(".tn-frame");
    if (!frame) return;
    const fit = function () {
        const buttons = el.querySelector(".gallery-tn-buttons");
        const b = buttons && !buttons.hidden ? buttons.getBoundingClientRect() : null;
        const f = frame.getBoundingClientRect();
        const clear = b && b.width && b.left < f.left + 200 ? Math.max(0, Math.round(b.bottom + 4 - f.top - 10)) : 0;
        box.style.setProperty("--tn-top-clear", clear + "px");
        placeOriginal();   // Over the picture's top right
    };
    if (clearWatch) clearWatch.disconnect();
    clearWatch = new ResizeObserver(fit);
    clearWatch.observe(frame);
    fit();
}

function stopCompare() {
    if (!compare) return;
    if (clearWatch) { clearWatch.disconnect(); clearWatch = null; }
    compare.destroy();
    compare = null;
    el.querySelector(".gallery-compare").hidden = true;
    el.classList.remove("gallery-comparing");
    markCompareButtons();
    if (el && state) placeOriginal();
}

// The buttons show over a picture that has a pair (the single view)
function markCompareButtons() {
    const item = state && state.items[state.index];
    const bar = el.querySelector(".gallery-tn-buttons");
    bar.hidden = !(state && state.layout === "single" && item && item.compare);
    bar.querySelectorAll("[data-act^='tn-']").forEach(function (b) {
        const m = b.dataset.act.slice(3);
        if (m === "off") b.hidden = !compare;
        else b.classList.toggle("on", Boolean(compare && compare.mode === m));
    });
}

function build() {
    el = document.createElement("section");
    el.className = "gallery";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Image gallery");
    el.hidden = true;
    el.innerHTML = `
        <div class="gallery-resize" title="Drag to resize"></div>
        <header class="gallery-bar">
            <div class="gallery-heading">
                <div class="gallery-title"></div>
                <div class="gallery-caption"></div>
            </div>
            <label class="gallery-tile-size" title="Tile size">
                <span class="gallery-sr">Tile size</span>
                <input type="range" min="${TILE_SIZES.min}" max="${TILE_SIZES.max}" step="${TILE_SIZES.step}">
            </label>
            <div class="gallery-buttons">
                <button type="button" data-act="layout"></button>
                <button type="button" data-act="dock" class="gallery-dock-button"></button>
                <button type="button" data-act="fullscreen"></button>
                ${iconButton("close", "close", "Close (Esc)")}
            </div>
        </header>
        <div class="gallery-body">
            <p class="gallery-empty"></p>
            <div class="gallery-tiles"></div>
            <div class="gallery-single">
                <div class="gallery-stage-area">
                    <div class="gallery-stage"></div>
                    <button type="button" class="gallery-arrow gallery-prev" data-act="prev" title="Previous (←)" aria-label="Previous">${icon("prev")}</button>
                    <button type="button" class="gallery-arrow gallery-next" data-act="next" title="Next (→)" aria-label="Next">${icon("next")}</button>
                    <button type="button" class="gallery-original-link gallery-onmap-link" data-act="onmap" title="Show it on the map, lined up with its outline"
                       aria-label="Show it on the map">${icon("onMap")}</button>
                    <a class="gallery-original-link gallery-original" data-act="original" target="_blank" rel="noopener" title="Open the original in a new tab"
                       aria-label="Open the original in a new tab">${icon("original")}</a>
                    <div class="gallery-compare" hidden></div>
                    <div class="gallery-embed" hidden></div>
                    <button type="button" class="gallery-tn-fs" data-act="fullscreen"></button>
                    <div class="gallery-tn-buttons" hidden>
                        <span class="gallery-tn-label">Then &amp; Now</span>
                        ${COMPARE_MODES.map(m => `<button type="button" data-act="tn-${m}" title="${COMPARE_TITLES[m]}" aria-label="${COMPARE_TITLES[m]}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${COMPARE_ICONS[m]}"/></svg></button>`).join("")}
                        <button type="button" data-act="tn-off" class="gallery-tn-off" title="Back to the photo" aria-label="Back to the photo">${icon("close")}</button>
                    </div>
                    <div class="gallery-tools">
                        ${iconButton("zoomOut", "zoomOut", "Zoom out")}
                        ${iconButton("zoomIn", "zoomIn", "Zoom in")}
                        <button type="button" data-act="actual" title="Actual size" aria-label="Actual size" class="gallery-text-button">1:1</button>
                        ${iconButton("fit", "fit", "Fit to the panel")}
                        ${iconButton("rotateLeft", "rotateLeft", "Rotate left")}
                        ${iconButton("rotateRight", "rotateRight", "Rotate right")}
                    </div>
                </div>
                <div class="gallery-info" hidden>
                    <div class="gallery-info-title"></div>
                    <div class="gallery-info-line"></div>
                </div>
                <div class="gallery-ribbon">
                    <div class="gallery-ribbon-resize" title="Drag to resize the thumbnails"></div>
                    <div class="gallery-ribbon-strip"></div>
                </div>
            </div>
        </div>`;
    document.body.appendChild(el);

    el.addEventListener("click", function (e) {
        const act = e.target.closest("[data-act]")?.dataset.act;
        if (act === "close") closeGallery();
        if (act === "onmap") {
            // The single view's button (the image showing), or a tile's
            const tile = e.target.closest("[data-map-index]");
            const item = state.items[tile ? Number(tile.dataset.mapIndex) : state.index];
            if (item && item.onMap) item.onMap();
            return;
        }
        if (act && act.startsWith("tn-")) {
            if (act === "tn-off") { compareOff = state.index; stopCompare(); }
            else {
                savePrefs({ compareMode: act.slice(3) });   // The way the next ones start too
                startCompare(act.slice(3));
            }
            return;
        }
        if (act === "prev") step(-1);
        if (act === "next") step(1);
        if (act === "next-set" && state.next) state.next.go();
        if (act === "prev-set" && state.prev) state.prev.go();
        if (act === "layout") setLayout(state.layout === "tiles" ? "single" : "tiles");
        if (act === "dock") setDocked(!isDocked());
        if (act === "fullscreen") toggleFullscreen();
        if (viewer) {
            if (act === "zoomIn") viewer.zoom(0.25);
            if (act === "zoomOut") viewer.zoom(-0.25);
            if (act === "actual") viewer.zoomTo(1);
            if (act === "fit") viewer.reset();
            if (act === "rotateLeft") viewer.rotate(-90);
            if (act === "rotateRight") viewer.rotate(90);
        }
        const thumb = e.target.closest("[data-index]");
        if (thumb) {
            const index = Number(thumb.dataset.index);
            if (state.layout === "tiles") { state.index = index; setLayout("single"); }
            else show(index);   // Leaves Then & Now, as the arrows do
        }
    });

    const tileSize = el.querySelector(".gallery-tile-size input");
    tileSize.addEventListener("input", function () {
        setTileSize(Number(tileSize.value));
    });
    tileSize.addEventListener("change", function () {
        savePrefs({ tileSize: Number(tileSize.value) });
    });

    // The single view's "open the original" link: shown with the pointer on the image
    const area = el.querySelector(".gallery-stage-area");
    area.addEventListener("mousemove", function (e) {
        const img = shownPicture();
        const r = img && img.getBoundingClientRect();
        const on = Boolean(r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) ||
            Boolean(e.target.closest(".gallery-original, .gallery-onmap-link"));
        if (on !== pointerOnImage || on) { pointerOnImage = on; placeOriginal(); }
    });
    area.addEventListener("mouseleave", function () { pointerOnImage = false; placeOriginal(); });

    // Ctrl + mouse wheel over the tiles makes them bigger or smaller, keeping
    // the tile under the pointer where it is (the plain wheel scrolls them)
    const tiles = el.querySelector(".gallery-tiles");
    let saveTimer = null;
    tiles.addEventListener("wheel", function (e) {
        if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return;
        e.preventDefault();
        const now = Number(tileSize.value);
        const next = Math.max(TILE_SIZES.min, Math.min(TILE_SIZES.max, now + (e.deltaY < 0 ? TILE_SIZES.step : -TILE_SIZES.step)));
        if (next === now) return;
        const anchor = e.target.closest(".gallery-tile");
        const before = anchor && anchor.getBoundingClientRect().top;
        tileSize.value = next;
        setTileSize(next);
        if (anchor) tiles.scrollTop += anchor.getBoundingClientRect().top - before;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => savePrefs({ tileSize: next }), 400);
    }, { passive: false });

    document.addEventListener("keydown", function (e) {
        if (!isOpen() || e.target.closest("input, textarea, select")) return;
        if (e.key === "Escape" && compare) { compareOff = state.index; stopCompare(); return; }   // Back to the photo first
        if (e.key === "Escape" && !document.fullscreenElement) closeGallery();
        if (state.layout === "single" && e.key === "ArrowLeft") step(-1);
        if (state.layout === "single" && e.key === "ArrowRight") step(1);
    });

    document.addEventListener("fullscreenchange", function () {
        updateButtons();
        resized();
    });

    // Phones: the Back button closes the gallery
    window.addEventListener("popstate", function () {
        if (historyPushed) {
            historyPushed = false;
            closeGallery();
        }
    });

    SMALL_SCREEN.addEventListener("change", function () {
        if (isOpen()) applyPlacement();
    });

    setupDrag(el.querySelector(".gallery-resize"), function (ev) {
        setDockWidth(window.innerWidth - ev.clientX);
    }, function () {
        savePrefs({ width: el.offsetWidth });
    });

    setupDrag(el.querySelector(".gallery-ribbon-resize"), function (ev) {
        const bottom = el.querySelector(".gallery-single").getBoundingClientRect().bottom;
        setRibbonHeight(bottom - ev.clientY);
    }, function () {
        savePrefs({ ribbon: el.querySelector(".gallery-ribbon").offsetHeight });
    });
}

// A drag handle: onMove while dragging, onEnd once let go; then everything redraws
function setupDrag(handle, onMove, onEnd) {
    handle.addEventListener("pointerdown", function (e) {
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        el.classList.add("resizing");
        function up() {
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", up);
            handle.removeEventListener("pointercancel", up);
            el.classList.remove("resizing");
            onEnd();
            resized();
        }
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", up);
        handle.addEventListener("pointercancel", up);
    });
}

function setDockWidth(px) {
    const width = Math.round(Math.max(320, Math.min(px, window.innerWidth - 320)));
    document.documentElement.style.setProperty("--gallery-width", width + "px");
    if (isDocked()) document.documentElement.style.setProperty("--gallery-dock", width + "px");
}

// Taller or shorter thumbnail ribbon (at most half the gallery)
function setRibbonHeight(px) {
    const most = Math.max(RIBBON_SIZES.min, el.querySelector(".gallery-body").offsetHeight / 2);
    const height = Math.round(Math.max(RIBBON_SIZES.min, Math.min(px, most)));
    el.style.setProperty("--ribbon-height", height + "px");
}

function setTileSize(px) {
    el.style.setProperty("--tile-size", px + "px");
}

function isOpen() {
    return Boolean(el && !el.hidden);
}

function isDocked() {
    return Boolean(el && el.classList.contains("docked"));
}

// Docked beside the page (wide screens, if chosen) or over the whole page
function applyPlacement() {
    const prefs = loadPrefs();
    const dock = !SMALL_SCREEN.matches && prefs.docked !== false;
    el.classList.toggle("docked", dock);
    el.classList.toggle("floating", !dock);
    document.body.classList.toggle("gallery-docked", dock && isOpen());
    setDockWidth(prefs.width || Math.min(720, window.innerWidth * 0.45));
    if (!dock || !isOpen()) document.documentElement.style.setProperty("--gallery-dock", "0px");
    setRibbonHeight(prefs.ribbon || (SMALL_SCREEN.matches ? RIBBON_SIZES.initialSmall : RIBBON_SIZES.initialWide));
    const tile = prefs.tileSize || TILE_SIZES.initial;
    el.querySelector(".gallery-tile-size input").value = tile;
    setTileSize(tile);
    updateButtons();
    resized();
}

function setDocked(dock) {
    savePrefs({ docked: dock });
    applyPlacement();
    changed();   // Whether it sits beside the page (the landmark card's buttons)
}

function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().catch(function () { /* not allowed */ });
}

function updateButtons() {
    const tiles = state && state.layout === "tiles";
    const layoutBtn = el.querySelector('[data-act="layout"]');
    layoutBtn.innerHTML = icon(tiles ? "single" : "tiles");
    layoutBtn.title = tiles ? "Show one at a time" : "Show all as tiles";
    layoutBtn.setAttribute("aria-label", layoutBtn.title);
    layoutBtn.hidden = !state || state.items.length < 2;

    el.querySelector(".gallery-tile-size").hidden = !tiles;

    const dockBtn = el.querySelector('[data-act="dock"]');
    dockBtn.hidden = Boolean(document.fullscreenElement);   // Does nothing in full screen
    dockBtn.innerHTML = icon(isDocked() ? "float" : "dock");
    dockBtn.title = isDocked() ? "Float over the page" : "Dock beside the page";
    dockBtn.setAttribute("aria-label", dockBtn.title);

    // No ✕ in full screen (it's easily taken for leaving full screen)
    el.querySelector('.gallery-buttons [data-act="close"]').hidden = Boolean(document.fullscreenElement);

    // The top bar's, and the one over Then & Now (top right, phones held sideways)
    el.querySelectorAll('[data-act="fullscreen"]').forEach(function (fsBtn) {
        fsBtn.innerHTML = icon(document.fullscreenElement ? "exitFullscreen" : "fullscreen");
        fsBtn.title = document.fullscreenElement ? "Leave full screen" : "Full screen";
        fsBtn.setAttribute("aria-label", fsBtn.title);
        fsBtn.hidden = !document.fullscreenEnabled;   // iPhones can't, for a page
    });
}

// Maps and the big image redraw for the new size
function resized() {
    window.dispatchEvent(new Event("resize"));
}

// ---------- Contents ----------

function showCaption() {
    const item = state.items[state.index];
    const position = `${state.index + 1} of ${state.items.length}`;
    // "3 of 11", unless the caption already says it ("D-12707, page 3 of 11")
    const count = state.items.length > 1 && !(item.caption || "").endsWith(position) ? ` · ${position}` : "";
    el.querySelector(".gallery-caption").textContent = state.layout === "tiles"
        ? `${state.items.length} images`
        : item.info ? (state.items.length > 1 ? position : "") : (item.caption || "") + count;
    // Its title and details under the picture (item.info: { title, line })
    const info = el.querySelector(".gallery-info");
    info.hidden = !(item.info && state.layout === "single");
    if (item.info) {
        info.querySelector(".gallery-info-title").textContent = item.info.title || "";
        // The line: parts (text, and { text, href, title } for a link) if given
        const line = info.querySelector(".gallery-info-line");
        line.textContent = item.info.parts ? "" : item.info.line || "";
        (item.info.parts || []).forEach(function (part) {
            if (!part.href) { line.append(part.text || part); return; }
            const a = document.createElement("a");
            a.href = part.href; a.target = "_blank"; a.rel = "noopener";
            a.textContent = part.text;
            if (part.title) a.title = part.title;
            line.append(a);
        });
        // item.info.correction: what the "Send a correction" link (the site's
        // Contribute form) says it's about
        if (item.info.correction) {
            const a = document.createElement("a");
            a.href = "#";
            a.className = "gallery-correction";
            a.textContent = "Send a correction";
            a.title = "Know more about this photo, or see a mistake? Tell us";
            a.addEventListener("click", function (e) { e.preventDefault(); openContribute({ kind: "feedback", about: item.info.correction }); });
            if (line.textContent) line.append(" · ");
            line.append(a);
        }
    }
    const original = el.querySelector('[data-act="original"]');
    original.href = item.original || item.src;
    original.title = item.originalTitle || "Open the original in a new tab";
    // Past either end: the set before or after it (options.prev, options.next), where there is one
    const prevSet = beyond(-1), nextSet = beyond(1);
    el.querySelector(".gallery-prev").hidden = state.items.length < 2 && !state.prev;
    el.querySelector(".gallery-next").hidden = state.items.length < 2 && !state.next;
    el.querySelector(".gallery-prev").title = prevSet ? `${prevSet.label}: ${prevSet.name} (←)` : "Previous (←)";
    el.querySelector(".gallery-next").title = nextSet ? `${nextSet.label}: ${nextSet.name} (→)` : "Next (→)";
    window.dispatchEvent(new CustomEvent("galleryitem", { detail: { key: state.key, index: state.index } }));
    placeOriginal();   // Its map button comes and goes with the item
    markCompareButtons();
}

// "Open the original" over a picture's top-right corner, shown when the pointer
// is on it; "Show it on the map" to its left, for items that can (onMap)
function originalLink(item, className) {
    const title = esc(item.originalTitle || "Open the original in a new tab");
    return `<a class="gallery-original-link ${className}" href="${esc(item.original || item.src)}" target="_blank" rel="noopener" ` +
        `title="${title}" aria-label="${title}">${icon("original")}</a>`;
}

function onMapButton(item, i, className) {
    if (!item.onMap) return "";
    return `<button type="button" class="gallery-original-link ${className}" data-act="onmap" data-map-index="${i}" ` +
        `title="Show it on the map, lined up with its outline" aria-label="Show it on the map">${icon("onMap")}</button>`;
}

// Single view: the link sits at the big image's top-right corner (kept inside
// the window), shown while the pointer is over the image or the link
let pointerOnImage = false;
// The picture showing: the photo, or Then & Now's (the original is the photo's)
function shownPicture() {
    return compare ? el.querySelector(".gallery-compare .tn-frame") : el.querySelector(".gallery-stage .viewer-canvas img");
}
function placeOriginal() {
    const link = el.querySelector(".gallery-original");
    const img = shownPicture();
    const area = el.querySelector(".gallery-stage-area");
    const touch = !window.matchMedia("(hover: hover)").matches;
    const show = state && state.layout === "single" && img && (compare || !el.querySelector(".gallery-stage").classList.contains("gallery-settling")) &&
        (pointerOnImage || touch) && !embedding;
    const mapLink = el.querySelector(".gallery-onmap-link");
    const item = state && state.items[state.index];
    link.classList.toggle("visible", Boolean(show));
    mapLink.classList.toggle("visible", Boolean(show && item && item.onMap));
    if (item && item.onMap) {
        mapLink.title = item.onMapTitle || "Show it on the map, lined up with its outline";
        mapLink.setAttribute("aria-label", mapLink.title);
    }
    if (!show) return;
    const r = img.getBoundingClientRect(), a = area.getBoundingClientRect();
    const size = link.offsetWidth || 40, GAP = 6;
    const left = Math.max(GAP + size + GAP, Math.min(r.right, a.right) - a.left - size - GAP);
    const top = Math.min(a.height - size - GAP, Math.max(r.top, a.top) - a.top + GAP);
    link.style.left = left + "px";
    link.style.top = top + "px";
    mapLink.style.left = (left - size - GAP) + "px";
    mapLink.style.top = top + "px";
}

function renderTiles() {
    el.querySelector(".gallery-tiles").innerHTML = state.items.map((item, i) => `
        <div class="gallery-tile-wrap">
            <button type="button" class="gallery-tile${i === state.index ? " current" : ""}" data-index="${i}">
                ${thumbHtml(item)}
                <span>${esc(item.caption || "")}</span>
            </button>
            ${onMapButton(item, i, "gallery-tile-original gallery-tile-onmap")}
            ${originalLink(item, "gallery-tile-original")}
        </div>`).join("");
    const current = el.querySelector(".gallery-tile.current");
    if (current) current.scrollIntoView({ block: "nearest" });
}

function renderRibbon() {
    const ribbon = el.querySelector(".gallery-ribbon");
    ribbon.hidden = state.items.length < 2 && !state.next && !state.prev;
    const set = (s, act) => s ? `<button type="button" class="gallery-set" data-act="${act}" title="${esc(s.label + ": " + s.name)}">` +
        `<span class="gallery-set-label">${esc(s.label)}</span>${act === "prev-set" ? "‹ " : ""}${esc(s.name)}${act === "next-set" ? " ›" : ""}</button>` : "";
    el.querySelector(".gallery-ribbon-strip").innerHTML = set(state.prev, "prev-set") + state.items.map((item, i) => `
        <button type="button" class="gallery-thumb" data-index="${i}" title="${esc(item.caption || "")}">${thumbHtml(item)}</button>`).join("") +
        set(state.next, "next-set");
    markRibbon();
}

// Highlight the current image in the ribbon and scroll it into view
function markRibbon() {
    el.querySelectorAll(".gallery-thumb").forEach(function (b) {
        const current = Number(b.dataset.index) === state.index;
        b.classList.toggle("current", current);
        if (current) b.scrollIntoView({ block: "nearest", inline: "center" });
    });
}

async function renderSingle() {
    const stage = el.querySelector(".gallery-stage");
    // Hidden until the viewer has sized and centred the image (see "viewed"),
    // so nothing shows at the top of the stage meanwhile
    stage.classList.add("gallery-settling");
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => stage.classList.remove("gallery-settling"), 4000);   // In case the image never loads
    if (viewer) { viewer.destroy(); viewer = null; }
    renderRibbon();
    stage.innerHTML = `<ul class="gallery-list">${state.items.map(item =>
        `<li><img src="${esc(item.thumb || item.src)}" data-src="${esc(item.src)}"${fallbackAttr(item)} alt="${esc(item.alt || item.caption || "")}"></li>`).join("")}</ul>`;
    const list = stage.querySelector(".gallery-list");

    let Viewer;
    try {
        Viewer = await loadViewer();
    } catch (err) {
        stage.classList.remove("gallery-settling");
        stage.innerHTML = `<p class="gallery-error">The image viewer couldn't load. Check your connection and try again.</p>`;
        return;
    }
    if (!isOpen() || !stage.contains(list)) return;   // Closed or changed while loading

    viewer = new Viewer(list, {
        inline: true,
        initialViewIndex: state.index,
        url: "data-src",               // Big image (the list holds thumbnails)
        navbar: false,                 // The gallery's own ribbon instead
        toolbar: false,                // The gallery's own, bigger buttons instead
        title: false,                  // The gallery's own top bar has the title
        button: false,
        backdrop: false,
        keyboard: false,               // The gallery handles the arrow keys and Esc
        transition: false,
        loop: true,
        rotateOnTouch: false,          // Pinching zooms without turning the image
        onSwipe: dir => slideTo(dir),  // A finger swiped it (patchViewer)
        zoomRatio: 0.2,
        moved: () => placeOriginal(),
        zoomed: () => placeOriginal(),
        rotated: () => placeOriginal(),
        viewed: function (e) {
            stage.classList.remove("gallery-settling");
            if (slideReady) slideReady();
            requestAnimationFrame(placeOriginal);
            state.index = e.detail.index;
            showCaption();
            markRibbon();
            preloadAround();
        }
    });
}

function show(index) {
    if (index !== state.index) { stopCompare(); compareOff = -1; }
    state.index = index;
    if (viewer) viewer.view(index);
    showCaption();
    markRibbon();
    autoCompare();
    autoEmbed();
    preloadAround();
}

// The pictures either side, fetched ahead, so a swipe slides them in at once
const preloaded = new Set();
function preloadAround() {
    if (!state || state.layout !== "single" || state.items.length < 2) return;
    [1, -1].forEach(function (d) {
        const item = state.items[(state.index + d + state.items.length) % state.items.length];
        [item.src].concat(item.compare ? (item.compare.frames || [item.compare.then, item.compare.now]).map(f => f.src || f) : []).forEach(function (url) {
            if (!url || preloaded.has(url)) return;
            preloaded.add(url);
            new Image().src = url;
        });
    });
}

// The set to go to past the first or last picture (options.prev / options.next), or null
function beyond(dir) {
    if (!state || state.layout !== "single") return null;
    if (dir > 0 && state.next && state.index === state.items.length - 1) return state.next;
    if (dir < 0 && state.prev && state.index === 0) return state.prev;
    return null;
}

function step(delta) {
    const set = beyond(delta);
    if (set) { set.go(); return; }
    if (!state || state.items.length < 2) return;
    if (state.layout === "single") slideTo(delta);
    else show((state.index + delta + state.items.length) % state.items.length);
}

// ---------- Sliding to the next picture ----------
// The picture showing (the photo, or its Then & Now) carries on out the way
// it was swiped (or the arrow pointed), from wherever the finger left it, and
// the next one comes in behind it from the other side, as if they were side by
// side. A copy of the outgoing one slides out over the stage while the stage
// itself (or the Then & Now over it) brings the new one in; that waits until
// the new picture is ready (a moment at most), so it slides in whole.

const SLIDE_MS = 280;
let slideReady = null;   // Starts the slide once the new photo is ready (the viewer's "viewed")
let sliding = null;      // { ghost, incoming, timer } while a slide runs

function endSlide() {
    if (!sliding) return;
    clearTimeout(sliding.timer);
    if (sliding.ghost) sliding.ghost.remove();
    if (sliding.incoming) { sliding.incoming.style.transition = ""; sliding.incoming.style.transform = ""; }
    sliding = null;
    slideReady = null;
}

// dir: 1 the next picture (the old one leaves to the left), -1 the previous one
function slideTo(dir) {
    const set = beyond(dir);
    if (set) { endSlide(); set.go(); return; }
    if (!state || state.items.length < 2) return;
    const index = (state.index + dir + state.items.length) % state.items.length;
    const area = el.querySelector(".gallery-stage-area");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    endSlide();
    if (still || !area || state.layout !== "single") { show(index); return; }
    const width = area.clientWidth;

    // A copy of what's showing, where it is now
    let ghost = null;
    const box = el.querySelector(".gallery-compare");
    if (compare && !box.hidden) {
        ghost = box.cloneNode(true);   // The Then & Now as it is (moved along by the finger, or not)
        ghost.querySelectorAll("[id]").forEach(n => n.removeAttribute("id"));
        // Where it is now (its place can change once the new picture shows)
        ghost.style.cssText = `left:${box.offsetLeft}px;top:${box.offsetTop}px;width:${box.offsetWidth}px;height:${box.offsetHeight}px;right:auto;bottom:auto`;
    } else {
        const img = el.querySelector(".gallery-stage .viewer-canvas img");
        if (img && img.complete) {
            const a = area.getBoundingClientRect(), r = img.getBoundingClientRect();
            ghost = document.createElement("div");
            const copy = img.cloneNode(false);
            copy.removeAttribute("class");
            copy.style.cssText = `position:absolute;left:${r.left - a.left}px;top:${r.top - a.top}px;width:${r.width}px;height:${r.height}px;max-width:none;margin:0;transform:none`;
            ghost.appendChild(copy);
        }
    }
    if (ghost) {
        ghost.classList.add("gallery-slide-ghost");
        ghost.hidden = false;
        area.appendChild(ghost);
    }

    // The viewer can say it's ready while show() runs (a photo it already has)
    let ready = false, go = null;
    slideReady = function () { ready = true; if (go) go(); };
    show(index);

    // What brings the new one in: its Then & Now, or the stage
    const incoming = compare ? el.querySelector(".gallery-compare") : el.querySelector(".gallery-stage");
    incoming.style.transition = "none";
    incoming.style.transform = `translateX(${dir * width}px)`;
    sliding = { ghost: ghost, incoming: incoming, timer: 0 };
    const run = function () {
        if (!sliding || sliding.incoming !== incoming) return;
        slideReady = null;
        clearTimeout(sliding.timer);
        incoming.getBoundingClientRect();   // Its start, before the move
        const ease = `transform ${SLIDE_MS}ms cubic-bezier(0.2, 0.7, 0.3, 1)`;
        incoming.style.transition = ease;
        incoming.style.transform = "";
        if (ghost) {
            ghost.style.transition = ease;
            ghost.style.transform = `translateX(${-dir * width}px)`;
        }
        sliding.timer = setTimeout(endSlide, SLIDE_MS + 60);
    };
    // The new photo ready: the viewer says so ("viewed"); a Then & Now once its pictures load
    if (compare) {
        const imgs = [...incoming.querySelectorAll("img")];
        const wait = imgs.filter(i => !i.complete);
        if (!wait.length) run();
        else {
            let n = wait.length;
            wait.forEach(i => i.addEventListener("load", () => { if (--n === 0) run(); }, { once: true }));
            setTimeout(run, 150);   // Fetched ahead (preloadAround), so this is only a moment
        }
    } else if (ready) {
        run();
    } else {
        go = run;
    }
    sliding.timer = setTimeout(run, 300);   // Not ready by now: slide anyway
}

function setLayout(layout) {
    endSlide();
    stopCompare();
    state.layout = layout;
    el.dataset.layout = layout;
    if (layout === "tiles") {
        if (viewer) { viewer.destroy(); viewer = null; }
        renderTiles();
    } else {
        renderSingle();
    }
    showCaption();
    updateButtons();
    autoCompare();
    autoEmbed();
}

// ---------- Opening and closing ----------

export function openGallery(options) {
    if (!el) build();
    const items = (options.items || []).filter(item => item && item.src);
    if (!items.length) return;
    const wasOpen = isOpen();
    const layout = options.layout === "same" ? (wasOpen && state ? state.layout : "single") : options.layout;
    compareOff = -1;
    state = {
        title: options.title || "",
        key: options.key || null,
        items: items,
        index: Math.max(0, Math.min(options.start || 0, items.length - 1)),
        layout: layout === "tiles" && items.length > 1 ? "tiles" : "single",
        next: options.next || null,
        prev: options.prev || null
    };
    el.querySelector(".gallery-title").textContent = state.title;
    el.hidden = false;
    if (!wasOpen) {
        applyPlacement();
        if (el.classList.contains("floating") && SMALL_SCREEN.matches) {
            history.pushState({ gallery: true }, "");
            historyPushed = true;
        }
    }
    setLayout(state.layout);
    changed();
}

function changed() {
    window.dispatchEvent(new Event("gallerychange"));
}

// An open gallery shows a title and a message instead of images (see the top)
export function showGalleryMessage(title, message) {
    if (!isOpen()) return;
    stopCompare();
    stopEmbed();
    if (viewer) { viewer.destroy(); viewer = null; }
    state = { title: title || "", key: null, items: [], index: 0, layout: state ? state.layout : "single", empty: true };
    el.querySelector(".gallery-title").textContent = state.title;
    el.querySelector(".gallery-caption").textContent = "";
    el.querySelector(".gallery-empty").textContent = message || "No images";
    el.querySelector(".gallery-tiles").innerHTML = "";
    el.querySelector(".gallery-stage").innerHTML = "";
    el.querySelector(".gallery-ribbon-strip").innerHTML = "";
    el.dataset.layout = "empty";
    updateButtons();
    markCompareButtons();
    el.querySelector(".gallery-tile-size").hidden = true;
    changed();
}

export function closeGallery() {
    endSlide();
    if (!isOpen()) return;
    if (document.fullscreenElement) document.exitFullscreen();
    stopCompare();
    stopEmbed();
    if (viewer) { viewer.destroy(); viewer = null; }
    el.hidden = true;
    el.querySelector(".gallery-stage").innerHTML = "";
    el.querySelector(".gallery-tiles").innerHTML = "";
    el.querySelector(".gallery-ribbon-strip").innerHTML = "";
    document.body.classList.remove("gallery-docked");
    document.documentElement.style.setProperty("--gallery-dock", "0px");
    resized();
    if (historyPushed) {
        historyPushed = false;
        history.back();
    }
    changed();
}

export function isGalleryOpen() {
    return isOpen();
}

// The key it was opened with (openGallery), while it's open
export function galleryKey() {
    return isOpen() && state ? state.key : null;
}

// Whether it covers the whole page when open (phones, or floating), rather
// than sitting beside the page
export function galleryCoversPage() {
    return SMALL_SCREEN.matches || loadPrefs().docked === false;
}
