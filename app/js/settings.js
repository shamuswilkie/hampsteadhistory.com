// Saved settings: remembered in this browser between visits (localStorage).
// Storage can be unavailable (private browsing, blocked by settings), so every
// read and write is wrapped in try/catch and the map falls back to the defaults.
//
// Each map page (preset) remembers its own choices (basemap, LiDAR, walls...),
// while the map position and zoom are shared, so moving between pages keeps
// you looking at the same place.

import { preset, presetName, presetShows } from "./presets.js";

// The full map keeps the key it has always used, so its saved choices carry over.
// A page whose rows change can start its saved choices afresh: presets.js
// "settingsVersion" (a new key, so the old choices are left behind).
const SETTINGS_KEY = (presetName === "full" ? "hampsteadHistory.settings" : "hampsteadHistory.settings." + presetName) +
    (preset.settingsVersion ? ".v" + preset.settingsVersion : "");

// The panel row each setting belongs to: a page without that row doesn't save
// it (its feature is just off there), so the row's default still counts if the
// page gets the row later
const ROW_OF = { lidar: "lidar", blend: "lidar", opacity: "lidar", walls: "walls", plans: "plans", markers: "markers",
    parcels: "parcels", landmarks: "landmarks", photos: "photos" };
const VIEW_KEY = "hampsteadHistory.view";
const VIEW_FIELDS = ["center", "zoom"];

function read(key) {
    try {
        return JSON.parse(localStorage.getItem(key)) || {};
    } catch (err) {
        return {};
    }
}

function write(key, changes) {
    try {
        localStorage.setItem(key, JSON.stringify(Object.assign(read(key), changes)));
    } catch (err) {
        // Not saved; the map still works for this visit
    }
}

// This page's settings, plus the shared map position
export function loadSettings() {
    const page = read(SETTINGS_KEY);
    const view = read(VIEW_KEY);
    const settings = Object.assign({}, page);
    VIEW_FIELDS.forEach(function (f) {
        if (f in view) settings[f] = view[f];
    });
    return settings;
}

export function saveSettings(changes) {
    const page = {}, view = {};
    Object.keys(changes).forEach(function (k) {
        if (ROW_OF[k] && !presetShows(ROW_OF[k])) return;   // Not a row of this page
        (VIEW_FIELDS.includes(k) ? view : page)[k] = changes[k];
    });
    if (Object.keys(page).length) write(SETTINGS_KEY, page);
    if (Object.keys(view).length) write(VIEW_KEY, view);
}

// ---------- Shared links ----------
// A link made with the Share button (share.js) carries the view in its
// address, e.g. ?v=42.88,-71.17,16&b=nh-aerial-1962:60,arcgis-imagery-2022-2024
// &l=nw,80,multiply&w=color&p=all&m=lines&y=1950-1990&s=plan-123
//   v  map centre and zoom
//   b  basemaps, top first; ":60" is how solid one is (the bottom one is solid);
//      more than one means Overlay is on. Names as in basemapSlug() below
//   l  LiDAR: off, or nw/ne with opacity and blend
//   w  walls, p  plans, m  bounds (markers), t  tax parcels, k  landmarks:
//      the panel's choices
//   y  plan years, from-to
//   s  the open card: plan-N, marker-N or landmark-N; h=1 with a landmark
//      opens its history too (history.js)
//   q  a search (search.js), and qm how its matches show: highlight, ghost or hide
// Opening one shows that view and makes it this page's saved settings (as if
// you'd chosen it), then the address goes back to plain, so a reload doesn't
// undo later changes. The editor ignores them.

export function basemapSlug(name) {
    return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function readSharedLink() {
    if (presetName === "edit") return null;
    let q;
    try { q = new URLSearchParams(location.search); } catch (err) { return null; }
    const keys = ["v", "b", "l", "w", "p", "m", "t", "k", "y", "s", "q", "h"];
    if (!keys.some(k => q.has(k))) return null;
    const out = {};
    const lower = k => (q.get(k) || "").toLowerCase();

    const v = (q.get("v") || "").split(",").map(Number);
    if (v.length === 3 && v.every(Number.isFinite) && Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180) {
        out.center = [v[0], v[1]];
        out.zoom = Math.max(0, Math.min(20, v[2]));
    }
    if (q.has("b")) {
        // Kept as names-to-be (basemaps.js matches them to its list)
        out.sharedBasemaps = lower("b").split(",").filter(Boolean).map(function (part) {
            const [slug, pct] = part.split(":");
            return { slug: slug, opacity: pct === undefined ? null : Math.max(0, Math.min(100, Number(pct) || 0)) };
        });
    }
    if (q.has("l")) {
        const [which, pct, blend] = lower("l").split(",");
        if (["nw", "ne", "multi", "off"].includes(which)) out.lidar = which.toUpperCase();
        if (pct !== undefined && Number.isFinite(Number(pct))) out.opacity = Math.max(0, Math.min(100, Number(pct)));
        if (["normal", "multiply", "soft-light"].includes(blend)) out.blend = blend;
    }
    if (["mono", "color", "off"].includes(lower("w"))) out.walls = lower("w").toUpperCase();
    if (["all", "deeds", "nhdot", "images", "off"].includes(lower("p"))) out.plans = lower("p") === "images" ? "ALL" : lower("p").toUpperCase();
    if (["all", "lines", "off"].includes(lower("m"))) out.markers = lower("m").toUpperCase();
    if (["all", "hampstead", "off"].includes(lower("t"))) out.parcels = lower("t").toUpperCase();
    if (["all", "standing", "off"].includes(lower("k"))) out.landmarks = lower("k").toUpperCase();
    const y = (q.get("y") || "").split("-").map(Number);
    if (y.length === 2 && y.every(Number.isInteger) && y[0] <= y[1]) out.planYears = y;
    const s = /^(plan|marker|landmark)-(\d+)$/.exec(lower("s"));
    out.pick = s ? { kind: s[1], id: Number(s[2]), history: s[1] === "landmark" && q.get("h") === "1" } : null;
    const text = (q.get("q") || "").trim().slice(0, 100);
    out.search = text ? { q: text, mode: lower("qm") || "highlight" } : null;

    // Back to the plain address
    try { history.replaceState(history.state, "", location.origin + location.pathname + location.hash); } catch (err) { /* Fine as it is */ }
    return out;
}

const shared = readSharedLink();

// Saved, so later visits and reloads start from it; the basemaps and the
// open card are applied by basemaps.js, plans.js and markers.js
if (shared) {
    const toSave = Object.assign({}, shared);
    delete toSave.sharedBasemaps;
    delete toSave.pick;
    delete toSave.search;
    saveSettings(toSave);
}

// The plan or marker whose card a shared link opens, if any, and its search
export const sharedPick = shared ? shared.pick : null;
export const sharedSearch = shared ? shared.search : null;

// The settings as they were when the page loaded (a shared link's included)
export const saved = Object.assign(loadSettings(), shared && shared.sharedBasemaps ? { sharedBasemaps: shared.sharedBasemaps } : {});
