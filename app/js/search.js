// Search: finds map features by the text in their details, and shows the
// matches (always green) one of three ways: just highlighted, the rest grayed
// ("ghosted"), or the rest hidden. Works together with the other filters (the plans' year slider,
// Deeds / NHDOT): those decide what's on the map, search only marks or thins it.
//
// The button sits left of the settings panel (left of the gear on phones). It
// opens a search bubble that suggests whole values as you type (plan names,
// owners, plan numbers...), with three buttons beside it for the three ways
// of showing the matches, and the number of matches floating below it. All of
// it stays while the search is on; × in the bubble turns it off.
//
// Each kind of feature signs up with registerSearch(), naming the fields that
// are searched, so new layers (parcels, markers, trails...) only need to do
// the same:
//   registerSearch({
//       key: "plans", one: "plan", many: "plans",
//       fields: [{ field: "PlanName", label: "Plan name" }, { field: "PLAN", label: "Plan number", list: true }],
//       features: () => [...],           // Every feature's properties
//       shown: props => true,            // Optional: on the map now (e.g. within the year range)
//       on: () => true,                  // Optional: the layer is turned on (the search shows only while one is)
//       editorOnly: true,                // Optional: searched on the editor page only
//       mapOnly: true,                   // Optional: not searched in the editor
//       hint: "Plan names, owners...",   // Optional: what to type, shown under the empty field
//       order: 1                         // Optional: where it's listed among the kinds (default 0)
//   });
// The layer listens for "searchchange" on the map and restyles its features
// with searchState(props, key): null (no search), "match" or "other".
// Only the kinds whose layers are on are searched, suggested and counted.
//
// Searching a word matches it anywhere in any of the fields; several words
// must all match (in any of the fields). Dashes, spaces and brackets don't
// count when comparing, so D14309 finds D-14309, except in fields marked
// exact: true (a parcel's tax ID 12-19 shouldn't find 1-219).

import { map } from "./map.js";
import { presetName } from "./presets.js";
import { sharedSearch } from "./settings.js";
import { HIGHLIGHT } from "./highlight.js";

export const SEARCH_MODES = ["highlight", "ghost", "hide"];
const MODE_LABELS = { highlight: "Highlight", ghost: "Ghost others", hide: "Hide others" };
const MAX_SUGGESTIONS = 8;
const TYPE_DELAY_MS = 250;

const kinds = [];                 // Signed up with registerSearch()
let query = "";
let mode = "ghost";   // The others faded, to start
let words = [];                   // query, split up and lowered
let version = 0;                  // Goes up with each change, for the layers' caches

export function registerSearch(def) {
    kinds.push(def);
}

function activeKinds() {
    return kinds.filter(k => (!k.editorOnly || presetName === "edit") && (!k.mapOnly || presetName !== "edit"))
        .sort((a, b) => (a.order || 0) - (b.order || 0));
}

// The kinds whose layers are on now
function onKinds() {
    return activeKinds().filter(k => !k.on || k.on());
}

// ---------- Matching ----------

function compact(text) {
    return text.toLowerCase().replace(/[\s\-()\[\]_.,/]/g, "");
}

function fieldValues(props, f) {
    const raw = props[f.field];
    if (raw === null || raw === undefined || raw === "") return [];
    const text = String(raw).trim();
    if (!text || text.toLowerCase() === "null") return [];
    return f.list ? text.split(",").map(s => s.trim()).filter(Boolean) : [text];
}

const textCache = new WeakMap();   // props -> { plain, tight }

function searchText(props, def) {
    let t = textCache.get(props);
    if (!t || t.version !== dataVersion) {
        const values = def.fields.flatMap(f => fieldValues(props, f));
        // Dashes and spaces ignored only in fields that aren't `exact` (tax IDs: 12-19 isn't 1-219)
        const loose = def.fields.filter(f => !f.exact).flatMap(f => fieldValues(props, f));
        t = { plain: values.join(" | ").toLowerCase(), tight: compact(loose.join("|")), version: dataVersion };
        textCache.set(props, t);
    }
    return t;
}

function wordMatches(word, text) {
    if (text.plain.includes(word.plain)) return true;
    return word.tight.length > 0 && text.tight.includes(word.tight);
}

function matches(props, def) {
    const text = searchText(props, def);
    return words.every(w => wordMatches(w, text));
}

let dataVersion = 0;
// A layer's data changed (e.g. the editor drew new data): forget the cached text
export function searchDataChanged() {
    dataVersion++;
    valueIndex = null;
    if (query) announce();
}

// For a layer: null when there's no search, otherwise "match" or "other"
export function searchState(props, key) {
    if (!words.length) return null;
    const def = activeKinds().find(k => k.key === key);
    if (!def) return null;
    return matches(props, def) ? "match" : "other";
}

export function searchMode() {
    return words.length ? mode : null;
}

export function searchVersion() {
    return version;
}

// The search, for a shared link (share.js): { q, mode } or null
export function searchForLink() {
    return query ? { q: query, mode: mode } : null;
}

// ---------- Changing the search ----------

function setSearch(q, m) {
    query = (q || "").trim();
    if (SEARCH_MODES.includes(m)) mode = m;
    words = query.toLowerCase().split(/\s+/).filter(Boolean).map(w => ({ plain: w, tight: compact(w) }));
    announce();
}

function announce() {
    version++;
    map.fire("searchchange");
    updateButton();
    updateBox();
}

// ---------- Suggestions ----------

let valueIndex = null;   // [{ value, lower, tight, label, count }]

function buildIndex() {
    const byKey = new Map();
    onKinds().forEach(function (def) {
        def.features().forEach(function (props) {
            def.fields.forEach(function (f) {
                fieldValues(props, f).forEach(function (value) {
                    const k = f.label + "|" + value.toLowerCase();
                    const entry = byKey.get(k);
                    if (entry) entry.count++;
                    else byKey.set(k, { value: value, lower: value.toLowerCase(), tight: f.exact ? "" : compact(value), label: f.label, count: 1 });
                });
            });
        });
    });
    valueIndex = [...byKey.values()];
}

function suggestionsFor(text) {
    const lower = text.trim().toLowerCase();
    if (!lower) return [];
    if (!valueIndex) buildIndex();
    const tight = compact(lower);
    const scored = [];
    valueIndex.forEach(function (v) {
        let score = -1;
        if (v.lower.startsWith(lower)) score = 0;
        else if (v.lower.includes(" " + lower)) score = 1;
        else if (v.lower.includes(lower)) score = 2;
        else if (tight && v.tight.includes(tight)) score = 3;
        if (score >= 0 && v.lower !== lower) scored.push({ v: v, score: score });
    });
    scored.sort((a, b) => a.score - b.score || b.v.count - a.v.count || a.v.lower.localeCompare(b.v.lower));
    return scored.slice(0, MAX_SUGGESTIONS).map(s => s.v);
}

// ---------- The button and the search bubble ----------
// Closed: a search button. Open: a search bubble (field, and × to turn the
// search off and close it), with three joined buttons on its left for how the
// matches show. Below it float, as needed: the suggestions (over the map), the
// number of matches, and a hint while the field is empty. All of it stays
// until × (or until the field is left empty).

function esc(s) {
    return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" ' +
    'd="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>';

// Pictures for the three ways: a green match over two others, as they are,
// grayed, or gone
function modeIcon(m) {
    const other = m === "highlight" ? 'fill="#F2D21B" stroke="#9C8500"' : 'fill="#C4C4C4" stroke="#7A7A7A"';
    const others = m === "hide" ? "" :
        `<rect x="1.5" y="2.5" width="10" height="8" rx="1" ${other}/><rect x="12.5" y="8.5" width="10" height="8" rx="1" ${other}/>`;
    return `<svg viewBox="0 0 24 19" aria-hidden="true" focusable="false">${others}` +
        `<rect x="6.5" y="5.5" width="11" height="8.5" rx="1" fill="${HIGHLIGHT.match.edge}" stroke="${HIGHLIGHT.match.dark}" stroke-width="1.4"/></svg>`;
}

let root, button, bubble, input, clearBtn, list, countEl, hintEl, modeButtons;
let suggestions = [], picked = -1, typeTimer = null;
let open = false;

function whatIsSearched() {
    const names = (root ? onKinds() : activeKinds()).map(k => k.many);
    return names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0] || "";
}

function build() {
    const what = esc(whatIsSearched());
    root = document.createElement("div");
    root.className = "search-control";
    root.innerHTML = `
        <div class="search-row">
            <div class="search-modes" role="group" aria-label="Show the matches">
                ${SEARCH_MODES.map(m => `<button type="button" data-mode="${m}" title="${MODE_LABELS[m]}" aria-label="${MODE_LABELS[m]}">${modeIcon(m)}</button>`).join("")}
            </div>
            <div class="search-bubble">
                <input type="search" class="search-input" placeholder="Search ${what}" autocomplete="off" spellcheck="false"
                    enterkeyhint="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="Search ${what}">
                <button type="button" class="search-clear" aria-label="Turn the search off" title="Turn the search off">&times;</button>
            </div>
            <button type="button" class="search-toggle" aria-label="Search ${what}" title="Search ${what}">${SEARCH_ICON}</button>
        </div>
        <div class="search-below">
            <ul class="search-suggestions" role="listbox" hidden></ul>
            <div class="search-float search-count" role="status" aria-live="polite" hidden></div>
            <div class="search-float search-hint" hidden></div>
        </div>`;
    button = root.querySelector(".search-toggle");
    bubble = root.querySelector(".search-bubble");
    input = root.querySelector(".search-input");
    clearBtn = root.querySelector(".search-clear");
    list = root.querySelector(".search-suggestions");
    countEl = root.querySelector(".search-count");
    hintEl = root.querySelector(".search-hint");
    modeButtons = [...root.querySelectorAll("[data-mode]")];
    hintEl.textContent = "";   // checkWhatIsSearched

    L.DomEvent.disableClickPropagation(root);
    L.DomEvent.disableScrollPropagation(root);

    button.addEventListener("click", openSearch);
    clearBtn.addEventListener("click", closeSearch);
    modeButtons.forEach(function (b) {
        // Clicking one keeps the field focused (so an empty bubble stays open)
        b.addEventListener("pointerdown", e => e.preventDefault());
        b.addEventListener("click", () => setSearch(input.value, b.dataset.mode));
    });

    input.addEventListener("input", function () {
        showSuggestions();
        updateFloats();
        clearTimeout(typeTimer);
        typeTimer = setTimeout(() => setSearch(input.value, mode), TYPE_DELAY_MS);
    });
    input.addEventListener("keydown", onKey);
    input.addEventListener("focus", function () { showSuggestions(); updateFloats(); });
    input.addEventListener("blur", function (e) {
        // Moving to the bubble's own buttons (e.g. by Tab) isn't leaving it
        if (e.relatedTarget && root.contains(e.relatedTarget)) { hideSuggestions(); return; }
        hideSuggestions();
        clearTimeout(typeTimer);
        if (input.value.trim() !== query) setSearch(input.value, mode);
        if (!query) closeSearch();   // Left empty: back to the button
        else updateFloats();
    });
    // Leaving the bubble's buttons (after Tab) for elsewhere, with nothing searched: closes
    root.addEventListener("focusout", function (e) {
        if (e.target !== input && !root.contains(e.relatedTarget) && !query && !input.value.trim()) closeSearch();
    });
    list.addEventListener("pointerdown", function (e) {
        const li = e.target.closest("[data-i]");
        if (!li) return;
        e.preventDefault();   // Keep the field focused
        pick(Number(li.dataset.i));
    });

    place();
    show();
}

function onKey(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!suggestions.length) return;
        e.preventDefault();
        // Down from the field to the first, ... past the last back to the field
        picked += e.key === "ArrowDown" ? 1 : -1;
        if (picked >= suggestions.length) picked = -1;
        if (picked < -1) picked = suggestions.length - 1;
        drawSuggestions();
    } else if (e.key === "Enter") {
        e.preventDefault();
        if (picked >= 0) pick(picked);
        else { clearTimeout(typeTimer); hideSuggestions(); setSearch(input.value, mode); }
    } else if (e.key === "Escape") {
        if (!list.hidden) hideSuggestions();
        else if (!input.value.trim()) closeSearch();
        else input.blur();
    }
}

function pick(i) {
    const s = suggestions[i];
    if (!s) return;
    input.value = s.value;
    clearTimeout(typeTimer);
    hideSuggestions();
    setSearch(s.value, mode);
}

function showSuggestions() {
    suggestions = suggestionsFor(input.value);
    picked = -1;
    drawSuggestions();
}

function drawSuggestions() {
    if (!suggestions.length) return hideSuggestions();
    const lower = input.value.trim().toLowerCase();
    list.innerHTML = suggestions.map(function (s, i) {
        const at = s.lower.indexOf(lower);
        const text = at >= 0
            ? esc(s.value.slice(0, at)) + "<b>" + esc(s.value.slice(at, at + lower.length)) + "</b>" + esc(s.value.slice(at + lower.length))
            : esc(s.value);
        return `<li role="option" data-i="${i}"${i === picked ? ' class="picked" aria-selected="true"' : ""}>
            <span class="search-suggestion-text">${text}</span>
            <span class="search-suggestion-kind">${esc(s.label)}${s.count > 1 ? " · " + s.count : ""}</span></li>`;
    }).join("");
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
}

function hideSuggestions() {
    suggestions = [];
    if (!list) return;
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
}

function openSearch() {
    open = true;
    show();
    input.focus();
}

// × (or leaving the field empty): the search goes off and the bubble closes
function closeSearch() {
    clearTimeout(typeTimer);
    open = false;
    input.value = "";
    hideSuggestions();
    if (query) setSearch("", mode); else show();
}

function countText() {
    if (!words.length) return "";
    const parts = [], outside = [];
    onKinds().forEach(function (def) {
        let n = 0, hidden = 0;
        def.features().forEach(function (props) {
            if (!matches(props, def)) return;
            if (def.shown && !def.shown(props)) hidden++; else n++;
        });
        parts.push(`${n} ${n === 1 ? def.one : def.many}`);
        if (hidden) outside.push(`${hidden} more ${def.many} not showing (year range or other settings)`);
    });
    return parts.join(", ") + (outside.length ? "; " + outside.join("; ") : "");
}

// Something searchable is on the map (e.g. Plans isn't Off): otherwise the
// search is out of sight (a search that's on stays on, and shows again with it)
function anythingOn() {
    return onKinds().length > 0;
}

// What's searched changed (a layer turned on or off): new suggestions,
// placeholder and hint
let onSignature = "";
function checkWhatIsSearched() {
    const signature = onKinds().map(k => k.key).join(",");
    if (signature === onSignature) return;
    onSignature = signature;
    valueIndex = null;
    const what = whatIsSearched();
    input.placeholder = "Search " + what;
    input.setAttribute("aria-label", "Search " + what);
    button.setAttribute("aria-label", "Search " + what);
    button.title = "Search " + what;
    hintEl.textContent = onKinds().filter(k => k.hint).map(k => k.hint).join(". ");
}

// The button, or the bubble with its buttons
function show() {
    if (!root) return;
    root.hidden = !anythingOn();
    checkWhatIsSearched();
    const on = open || words.length > 0;
    root.classList.toggle("open", on);
    if (on && input.value.trim() !== query && document.activeElement !== input) input.value = query;
    modeButtons.forEach(function (b) {
        const active = b.dataset.mode === mode;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
    });
    updateFloats();
}

function updateFloats() {
    if (!countEl) return;
    const counting = words.length > 0;
    countEl.hidden = !counting;
    countEl.textContent = counting ? "Matches: " + countText() : "";
    hintEl.hidden = !(root.classList.contains("open") && document.activeElement === input && !input.value.trim());
}

// The search changed (or the data it looks in): redraw
function updateButton() { show(); }
function updateBox() { updateFloats(); }

// Desktop: top left, to the right of the Contribute button (beside Share);
// on the editor page (no Share or Contribute) in the controls row, just left
// of the panel. Phones and small
// screens (the gear's test): on its own beside the gear, since the row is
// hidden until the gear is tapped.
const smallScreen = window.matchMedia("(max-width: 768px), (hover: none) and (pointer: coarse)");

function place() {
    const panel = document.getElementById("map-tools");
    const corner = document.querySelector(".leaflet-top.leaflet-left");
    const besideContribute = !!document.querySelector(".contribute-control");   // Not on the editor page
    if (smallScreen.matches) {
        if (root.parentNode !== document.body) document.body.appendChild(root);
        root.classList.remove("top-left");
        root.classList.add("beside-gear");
    } else if (besideContribute && corner) {
        // Desktop map pages: top left, to the right of the Contribute button
        // (share.js places it there and keeps it lined up)
        root.classList.remove("beside-gear");
        root.classList.add("top-left");
        if (root.parentNode !== corner) corner.appendChild(root);
    } else {
        root.classList.remove("beside-gear", "top-left");
        if (panel && root.nextSibling !== panel) panel.parentNode.insertBefore(root, panel);
    }
    window.dispatchEvent(new Event("searchplaced"));
}

export function setupSearch() {
    if (!activeKinds().length) return;
    build();
    smallScreen.addEventListener("change", place);
    map.on("planschange wallschange markerschange parcelschange", show);   // Turned on or off, or fewer or more showing
    // A shared link's search (settings.js)
    if (sharedSearch) {
        input.value = sharedSearch.q;
        setSearch(sharedSearch.q, sharedSearch.mode);
    }
}

// The photo browser's search box (browse.js) drives the map's search: its
// words mark the matches on the map the same way (the map's own search
// button is hidden while the browser is beside the map)
export function setSearchText(q) {
    if (input) input.value = q || "";
    setSearch(q);
}

export function currentSearch() {
    return query;
}
