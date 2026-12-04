// Saved settings: remembered in this browser between visits (localStorage).
// Storage can be unavailable (private browsing, blocked by settings), so every
// read and write is wrapped in try/catch and the map falls back to the defaults.
//
// Each map page (preset) remembers its own choices (basemap, LiDAR, walls...),
// while the map position and zoom are shared, so moving between pages keeps
// you looking at the same place.

import { presetName } from "./presets.js";

// The full map keeps the key it has always used, so its saved choices carry over
const SETTINGS_KEY = presetName === "full" ? "hampsteadHistory.settings" : "hampsteadHistory.settings." + presetName;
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
        (VIEW_FIELDS.includes(k) ? view : page)[k] = changes[k];
    });
    if (Object.keys(page).length) write(SETTINGS_KEY, page);
    if (Object.keys(view).length) write(VIEW_KEY, view);
}

// The settings as they were when the page loaded
export const saved = loadSettings();
