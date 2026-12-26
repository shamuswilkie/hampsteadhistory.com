// The editor's "Photo details" window: every photo in the photos folder, with
// its title, year, type, source, contributor, description and tags
// (photocatalog.js), and the folders' names, order, covers and descriptions.
//
// Opened from the editor panel's "Photo details…" button, or a photo's ⓘ in
// the photos panel. Photos on the left (grouped by folder; a dot marks one
// whose details were guessed from its file name and not checked yet), the
// chosen photo's details on the right. "Show" narrows the list to the ones
// still to check, marked "Needs review", or missing a year, type or source.
// A guessed photo stays "not checked yet" until its "It's right" is pressed,
// even after changes; "Needs review" is set and cleared only by hand.
//
// "Delete photo…" says what shows the photo (landmarks, cameras, histories,
// a folder cover, its Then & Now photos), then takes it off all of them and
// moves its files to "Deleted photos" in the website folder.
//
// Changes are kept in this browser until the editor's Save, which writes
// app/data/PhotoCatalog.json (the old one kept in backups/), like the rest.

import { CATALOG_FILE, normalize, catalogText, setCatalog, photoDetails, guessDetails, folderOf, fileOf, folderInfo,
         guessFolderName, orderedFolders, yearSpan, yearSortKey, catalogPhotos, searchText, decadeOf,
         sourceBase, isArchiveBook, sourceLink, pageLabel } from "./photocatalog.js";

const STORE_KEY = "hampsteadHistory.edit.catalog";   // Unsaved: { base, data }

let api = null;          // From edit.js: see setupCatalogEditor
let original = "";       // PhotoCatalog.json as read (its text)
let working = null;      // The catalog with unsaved changes
let el = null;           // The window, while open
let view = { folder: "", show: "all", q: "", photo: null, folderForm: false, group: "folder" };

// "Group by": the field the photos are grouped by (and what a group with none is called)
// (its "all" choice in the list beside it, which shows just one of them)
const GROUP_BY = [
    { key: "folder", label: "Folder", all: "All folders" },
    { key: "source", label: "Source", all: "All sources", none: "No source" },
    { key: "type", label: "Type", all: "All types", none: "No type" },
    { key: "decade", label: "Decade", all: "All decades", none: "No year" },
    { key: "publisher", label: "Publisher", all: "All publishers", none: "No publisher" },
    { key: "photographer", label: "Photographer", all: "All photographers", none: "No photographer" },
    { key: "process", label: "Process", all: "All processes", none: "No process" },
    { key: "contributor", label: "Contributor", all: "All contributors", none: "No contributor" }
];
const NONE = "__none__";   // That list's choice for photos with nothing in the field

// Whether a photo is in the group chosen in that list (view.folder: "" for all)
function inChosen(path) {
    if (!view.folder) return true;
    const v = groupOf(path);
    return view.folder === NONE ? v === "" : v === view.folder;
}

// The list beside Group by: the groups of the field chosen there, with how many photos each has
function renderFilter() {
    const by = GROUP_BY.find(g => g.key === view.group) || GROUP_BY[0];
    el.querySelector(".cat-filter-label").textContent = by.label;
    const sel = el.querySelector('[data-cat="folder"]');
    let opts;
    if (by.key === "folder") {
        opts = folders().map(f => `<option value="${esc(f)}">${esc(folderInfo(f).name)}</option>`).join("");
    } else {
        const counts = {};
        allPhotos().forEach(p => { const v = groupOf(p); counts[v] = (counts[v] || 0) + 1; });
        const keys = Object.keys(counts).sort((a, b) => (a === "") - (b === "") || a.localeCompare(b, undefined, { numeric: true }));
        opts = keys.map(k => `<option value="${esc(k || NONE)}">${esc(k || by.none)} (${counts[k]})</option>`).join("");
    }
    sel.innerHTML = `<option value="">${esc(by.all)}</option>` + opts;
    sel.value = view.folder;
    if (sel.value !== view.folder) { view.folder = ""; sel.value = ""; }
}

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// api: { readData(name) -> text or null, saveDataFile(name, text) -> what it did,
//        files() -> the photo folder's paths, imgAttrs(path, longest, which),
//        openFull(path) (the original, full size, in a window of its own),
//        fillImages(root), usedBy(path) -> ["Old Meetinghouse (landmark)", ...],
//        changed() (the panel's counts) }
export async function setupCatalogEditor(theApi) {
    api = theApi;
    await reloadCatalog();
}

// From the folder (or the website), with any unsaved changes kept from before
export async function reloadCatalog() {
    original = (await api.readData(CATALOG_FILE)) || "{}";
    let base;
    try { base = normalize(JSON.parse(original)); } catch (err) { base = normalize({}); }
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (err) { stored = null; }
    working = stored && stored.data ? normalize(stored.data) : base;
    if (stored && stored.data && stored.base !== original) {
        // The file changed under the unsaved edits (saved or updated elsewhere since): keep
        // only what was edited here, on top of the file as it is now, so its newer changes stay
        working = mergeDraft(base, stored);
        console.warn("PhotoCatalog.json changed since these unsaved photo details were made: kept just the edits");
    }
    original = catalogText(base);
    setCatalog(working);
}

// Unsaved edits made on an older copy of the file, laid over the file as it is now:
// a photo (or the folders, types, sources) edited in the draft takes the draft's
// version; anything not edited there takes the file's
function mergeDraft(now, stored) {
    let then;
    try { then = normalize(JSON.parse(stored.base)); } catch (err) { then = normalize({}); }
    const draft = normalize(stored.data);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const out = normalize(JSON.parse(catalogText(now)));
    new Set(Object.keys(draft.photos).concat(Object.keys(then.photos))).forEach(function (k) {
        if (same(draft.photos[k], then.photos[k])) return;   // Not edited in the draft
        if (draft.photos[k]) out.photos[k] = draft.photos[k];
        else delete out.photos[k];
    });
    ["folders", "types", "sources", "sourceLinks", "processes"].forEach(function (key) {
        if (!same(draft[key], then[key])) out[key] = draft[key];
    });
    return out;
}

function store() {
    const unsaved = catalogUnsaved();
    try {
        if (unsaved) localStorage.setItem(STORE_KEY, JSON.stringify({ base: original, data: working }));
        else localStorage.removeItem(STORE_KEY);
    } catch (err) { /* Kept for now only */ }
    setCatalog(working);
    api.changed();
}

// How many photos and folders have unsaved changes (0: none)
export function catalogUnsaved() {
    if (!working) return 0;
    const text = catalogText(working);
    if (text === original) return 0;
    let base;
    try { base = JSON.parse(original); } catch (err) { return 1; }
    const now = JSON.parse(text);
    let n = 0;
    new Set(Object.keys(base.photos || {}).concat(Object.keys(now.photos))).forEach(function (k) {
        if (JSON.stringify((base.photos || {})[k]) !== JSON.stringify(now.photos[k])) n++;
    });
    if (JSON.stringify(base.folders) !== JSON.stringify(now.folders)) n++;
    if (JSON.stringify(base.types) !== JSON.stringify(now.types) || JSON.stringify(base.sources) !== JSON.stringify(now.sources)) n++;
    if (JSON.stringify(base.sourceLinks || {}) !== JSON.stringify(now.sourceLinks || {})) n++;
    return Math.max(n, 1);
}

export async function saveCatalog() {
    // The file changed since it was read here (saved or updated elsewhere, e.g. a page left
    // open from before): save just the edits made here on top of it, not this older copy
    let onDisk = null;
    try { onDisk = await api.readData(CATALOG_FILE); } catch (err) { onDisk = null; }
    if (onDisk) {
        let now = null;
        try { now = normalize(JSON.parse(onDisk)); } catch (err) { now = null; }
        if (now && catalogText(now) !== original) {
            working = mergeDraft(now, { base: original, data: working });
            console.warn("PhotoCatalog.json changed since it was read: saved just the edits made here on top of it");
        }
    }
    const text = catalogText(working);
    const done = await api.saveDataFile(CATALOG_FILE, text);
    original = text;
    try { localStorage.removeItem(STORE_KEY); } catch (err) { /* Fine */ }
    setCatalog(working);
    if (el) render();
    return done;
}

export function discardCatalog() {
    try { localStorage.removeItem(STORE_KEY); } catch (err) { /* Fine */ }
    working = normalize(JSON.parse(original));
    setCatalog(working);
    if (el) render();
}

// ---------- The photos ----------

function allPhotos() {
    return catalogPhotos(api.files());
}

// A photo's entry in the working copy, made from its guess the first time it's changed
function entry(path) {
    if (!working.photos[path]) working.photos[path] = Object.assign(guessDetails(path), { guessed: true });
    return working.photos[path];
}

function folders() {
    const names = new Set(allPhotos().map(folderOf));
    working.folders.forEach(f => names.add(f.folder));
    return orderedFolders([...names]);
}

function problemOf(d, show) {
    if (show === "check") return d.guessed;
    if (show === "review") return d.review;
    if (show === "year") return !d.year;
    if (show === "type") return !d.type;
    if (show === "source") return !d.source && !d.contributor;
    if (show === "publisher") return d.type === "Postcard" && !d.publisher;
    if (show === "page") return /book|booklet|report/i.test(d.source || "") && !d.page;
    return true;
}

function listed() {
    const q = view.q.toLowerCase().split(/\s+/).filter(Boolean);
    return allPhotos().filter(function (p) {
        if (!inChosen(p)) return false;
        if (!problemOf(photoDetails(p), view.show)) return false;
        if (q.length) { const t = searchText(p); if (!q.every(w => t.includes(w))) return false; }
        return true;
    });
}

// ---------- The window ----------

export function openCatalogEditor(path) {
    if (!working) return;
    if (!el) build();
    el.hidden = false;
    document.body.classList.add("cat-open");
    if (path) { view.photo = path; view.folderForm = false; if (el && !inChosen(path)) view.folder = ""; }
    render();
    if (path) scrollToCurrent();
}

// For the Book pictures window (bookpictures.js): the photo details with unsaved changes,
// and a new photo's details, made before its scan is in the photos folder (they wait under
// the file name it will be saved as)
export function catalogWorking() {
    return working;
}
export function addCatalogEntry(path, details) {
    working.photos[path] = Object.assign({}, details);
    store();
    if (el && !el.hidden) render();
}

export function closeCatalogEditor() {
    if (!el) return;
    el.hidden = true;
    document.body.classList.remove("cat-open");
}

function build() {
    el = document.createElement("div");
    el.className = "cat-window";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Photo details");
    el.innerHTML = `
        <div class="cat-bar">
            <b class="cat-heading">Photo details</b>
            <label>Group by <select data-cat="group">${GROUP_BY.map(g => `<option value="${g.key}">${g.label}</option>`).join("")}</select></label>
            <label><span class="cat-filter-label">Folder</span> <select data-cat="folder"></select></label>
            <label>Show <select data-cat="show">
                <option value="all">All photos</option>
                <option value="check">Not checked yet</option>
                <option value="review">Needs review</option>
                <option value="year">No year</option>
                <option value="type">No type</option>
                <option value="source">No source or contributor</option>
                <option value="publisher">Postcards with no publisher</option>
                <option value="page">From a book or booklet, no page</option>
            </select></label>
            <label class="cat-search"><span class="cat-sr">Search</span><input type="search" data-cat="q" placeholder="Search titles, years, sources…"></label>
            <span class="cat-count"></span>
            <button type="button" data-cat="folders">Folders…</button>
            <button type="button" data-cat="close" class="cat-close" title="Close (Esc)" aria-label="Close">✕</button>
        </div>
        <div class="cat-body">
            <div class="cat-grid"></div>
            <form class="cat-form" autocomplete="off"></form>
        </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", onClick);
    el.addEventListener("pointerdown", onGripDown);
    el.addEventListener("input", onInput);
    el.addEventListener("change", onChange);
    document.addEventListener("keydown", function (e) {
        if (!el || el.hidden) return;
        if (e.key === "Escape") { closeCatalogEditor(); e.stopPropagation(); }
        if (e.target.closest("input, textarea, select")) return;
        const grip = e.target.closest(".cat-folder-grip");
        if (grip && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            const f = grip.closest("[data-folder]").dataset.folder;
            const order = folders(), i = order.indexOf(f), j = i + (e.key === "ArrowUp" ? -1 : 1);
            if (j >= 0 && j < order.length) { order.splice(i, 1); order.splice(j, 0, f); setFolderOrder(order, f); }
            e.preventDefault();
            return;
        }
        if (e.key === "ArrowRight") { move(1); e.preventDefault(); }
        if (e.key === "ArrowLeft") { move(-1); e.preventDefault(); }
    }, true);
}

function render() {
    el.querySelector('[data-cat="group"]').value = view.group;
    renderFilter();
    el.querySelector('[data-cat="show"]').value = view.show;
    el.querySelector('[data-cat="group"]').value = view.group;
    el.querySelector('[data-cat="q"]').value = view.q;
    renderGrid();
    renderForm();
}

function renderGrid() {
    renderFilter();   // Its counts follow edits
    const list = listed();
    const all = allPhotos();
    const toCheck = all.filter(p => photoDetails(p).guessed).length;
    const toReview = all.filter(p => photoDetails(p).review).length;
    el.querySelector(".cat-count").textContent = `${list.length} of ${all.length} photos` + (toCheck ? ` · ${toCheck} not checked yet` : " · all checked") +
        (toReview ? ` · ${toReview} need${toReview === 1 ? "s" : ""} review` : "");
    const groups = {};
    list.forEach(p => (groups[groupOf(p)] = groups[groupOf(p)] || []).push(p));
    let html;
    if (view.group === "folder") {
        html = folders().filter(f => groups[f]).map(f => `
        <div class="cat-group">
            <button type="button" class="cat-group-head" data-folder="${esc(f)}" title="This folder's name, cover and description">
                ${esc(folderInfo(f).name)} <span>${groups[f].length} · ${esc(f || "(top folder)")}</span>
            </button>
            <div class="cat-tiles">${groups[f].sort(byYear).map(tileHtml).join("")}</div>
        </div>`).join("");
    } else {
        const by = GROUP_BY.find(g => g.key === view.group);
        // A–Z (numbers in order: 1900s before 1910s), with "none" last
        const keys = Object.keys(groups).sort((a, b) => (a === "") - (b === "") || a.localeCompare(b, undefined, { numeric: true }));
        // In a source, by page (so going through a book follows it); else oldest first
        const sort = view.group === "source" ? byPage : byYear;
        html = keys.map(k => `
        <div class="cat-group">
            <div class="cat-group-head cat-group-plain">${esc(k || by.none)} <span>${groups[k].length}</span></div>
            <div class="cat-tiles">${groups[k].sort(sort).map(tileHtml).join("")}</div>
        </div>`).join("");
    }
    el.querySelector(".cat-grid").innerHTML = html || `<p class="cat-none">No photos here.</p>`;
    api.fillImages(el.querySelector(".cat-grid"));
}

function groupOf(path) {
    if (view.group === "folder") return folderOf(path);
    const d = photoDetails(path);
    if (view.group === "decade") return decadeOf(d.year);
    return String(d[view.group] || "").trim();
}

// By page (42, "Following p. 80"; none last), then oldest first
function byPage(a, b) {
    const num = p => { const m = /(\d+)/.exec(photoDetails(p).page || ""); return m ? Number(m[1]) : Infinity; };
    const na = num(a), nb = num(b);
    return (na === nb ? 0 : na < nb ? -1 : 1) || byYear(a, b);
}

function byYear(a, b) {
    const da = photoDetails(a), db = photoDetails(b);
    return yearSortKey(da.year) - yearSortKey(db.year) || (da.title || "").localeCompare(db.title || "");
}

function tileHtml(path) {
    const d = photoDetails(path);
    return `<button type="button" class="cat-tile${path === view.photo && !view.folderForm ? " current" : ""}" data-photo="${esc(path)}" title="${esc(fileOf(path))}">
        <img ${api.imgAttrs(path, 300, "thumb")} alt="">
        <span class="cat-tile-title">${tileTitleHtml(d, path)}</span>
        <span class="cat-tile-line">${esc((view.group === "source" ? [pageLabel(d.page) || "no page yet", d.year] : [d.year, d.type, d.source]).filter(Boolean).join(" · ") || "—")}</span>
    </button>`;
}

// A tile's title, after its marks: ⚑ needs review, • not checked yet
function tileTitleHtml(d, path) {
    return (d.review ? `<i class="cat-flag" title="Needs review${d.reviewNote ? ": " + esc(d.reviewNote) : ""}">⚑</i>` : "") +
        (d.guessed ? `<i class="cat-dot" title="Guessed from the file name: not checked yet"></i>` : "") +
        esc(d.title || fileOf(path));
}

// The values already used for a field, for its suggestions
function listOf(field) {
    return [...new Set(Object.values(working.photos).map(p => p[field]).filter(Boolean))].sort();
}

function optionsHtml(list, value, blank) {
    const all = list.slice();
    if (value && !all.includes(value)) all.push(value);
    return (blank ? `<option value="">${esc(blank)}</option>` : "") +
        all.map(v => `<option${v === value ? " selected" : ""}>${esc(v)}</option>`).join("") +
        `<option value="+">Add…</option>`;
}

function renderForm() {
    const form = el.querySelector(".cat-form");
    if (view.folderForm) { form.innerHTML = foldersFormHtml(); api.fillImages(form); return; }
    const path = view.photo && allPhotos().includes(view.photo) ? view.photo : null;
    if (!path) { form.innerHTML = `<p class="cat-none">Choose a photo on the left to see and change its details.</p>`; return; }
    const d = photoDetails(path);
    const used = api.usedBy(path);
    const contributors = [...new Set(Object.values(working.photos).map(p => p.contributor).filter(Boolean))].sort();
    const span = d.year ? yearSpan(d.year) : true;
    form.innerHTML = `
        <div class="cat-preview" data-full="${esc(path)}" title="Click to see it full size in its own window"><img ${api.imgAttrs(path, 900, "screen")} alt=""></div>
        <div class="cat-file">${esc(path)}</div>
        <div class="cat-review${d.review ? " on" : ""}">
            <label class="cat-check"><input type="checkbox" name="review"${d.review ? " checked" : ""}> Needs review</label>
            <input name="reviewNote" value="${esc(d.reviewNote)}" placeholder="What to check (at the museum, say)"${d.review ? "" : " hidden"}>
        </div>
        ${d.guessed ? `<div class="cat-guessed">Guessed from the file name. Check it, then
            <button type="button" data-cat="checked">It's right</button></div>` : ""}
        <label>Title <input name="title" value="${esc(d.title)}"></label>
        <label>Today's address <input name="address" value="${esc(d.address)}" placeholder="122 Main Street" title="Where what it shows is today: its street address"></label>
        <label>Year <input name="year" value="${esc(d.year)}" placeholder="1906, c. 1906, 1920s, 1909-1910, before 1899">
            <small class="cat-hint${span ? "" : " warn"}">${span ? "As exact as is known: 1906, c. 1906, 1920s, 1909-1910, before 1899, 6/8/1906" : "Not a year the browser understands (try 1906, c. 1906, 1920s, 1909-1910, before 1899)"}</small></label>
        <label>Type <select name="type">${optionsHtml(working.types, d.type, "—")}</select></label>
        <div class="cat-row">
            <label class="cat-grow">Source <select name="source">${optionsHtml(working.sources, d.source, "— (none)")}</select></label>
            <label class="cat-num">Page # <input name="page" value="${esc(d.page)}" placeholder="42" title="Its page in the source: just the number (shown as p. 42), or where it is when the page has no number (Following p. 80)"></label>
            <label class="cat-num">ID # <input name="itemNo" value="${esc(d.itemNo)}" placeholder="315" title="Its ID number in the source's collection (Images of America), apart from its page and any number on the card. Not shown on the site"></label>
        </div>
        <div class="cat-online"${d.source || d.onlinePage ? "" : " hidden"}>${onlineHtml(d)}</div>
        <label>Contributor <input name="contributor" value="${esc(d.contributor)}" list="cat-contributors" placeholder="Who lent or gave it, e.g. Inez Wilson collection, donated by…">
            <datalist id="cat-contributors">${contributors.map(c => `<option value="${esc(c)}">`).join("")}</datalist></label>
        <div class="cat-row">
            <label class="cat-grow">Publisher <input name="publisher" value="${esc(d.publisher)}" list="cat-publishers" placeholder="On a card: Published by…">
                <datalist id="cat-publishers">${listOf("publisher").map(c => `<option value="${esc(c)}">`).join("")}</datalist></label>
            <label class="cat-grow">Photographer <input name="photographer" value="${esc(d.photographer)}" list="cat-photographers" placeholder="Photo by…">
                <datalist id="cat-photographers">${listOf("photographer").map(c => `<option value="${esc(c)}">`).join("")}</datalist></label>
        </div>
        <div class="cat-row">
            <label class="cat-grow">Process <select name="process">${optionsHtml(working.processes, d.process, "—")}</select></label>
            <label class="cat-page">Card or series no. <input name="cardNo" value="${esc(d.cardNo)}" placeholder="S 196 / 403" title="A number printed or written on it by its publisher"></label>
        </div>
        <label>Printed text <textarea name="printedText" rows="2" placeholder="Its caption and other printed words, as printed">${esc(d.printedText)}</textarea></label>
        <label>Handwritten <textarea name="handwritten" rows="2" placeholder="A message, name or date written on it">${esc(d.handwritten)}</textarea></label>
        <label>Dating notes <textarea name="dateNotes" rows="2" placeholder="How the year is known: postmark, message, cars, signs, card style…">${esc(d.dateNotes)}</textarea></label>
        <label>Description <textarea name="description" rows="4">${esc(d.description)}</textarea></label>
        <label>Tags <input name="tags" value="${esc((d.tags || []).join(", "))}" placeholder="Colorized, Winter… (separate with commas)"></label>
        <div class="cat-used">${used.length ? `<b>Shown with:</b> ${used.map(esc).join(", ")}` : "Not shown with any landmark or camera yet."}</div>
        <div class="cat-buttons">
            <button type="button" data-cat="prev">‹ Previous</button>
            <button type="button" data-cat="next">Next ›</button>
            <span class="cat-grow"></span>
            <button type="button" data-cat="cover" title="Show this photo for its folder in the browser">${folderInfo(folderOf(path)).cover === path ? "Folder's cover ✓" : "Use as folder cover"}</button>
            <button type="button" data-cat="guess" title="Fill in the details again from the file name (replaces what's here)">From file name</button>
            <button type="button" data-cat="delete" class="cat-delete" title="Delete this photo from the website, and from every landmark, camera and history showing it (says what first)">Delete photo…</button>
        </div>`;
    api.fillImages(form);
}

// ---------- Deleting a photo ----------
// Says everything that shows it first; then the editor takes it off them and
// moves its files out of the website (edit.js deletePhotoEverywhere), and its
// details go from the catalog. The files can be had back from "Deleted photos"
// in the website folder; the rest are unsaved changes until Save.
async function deletePhoto(path) {
    if (!path) return;
    const refs = await api.references(path);
    const covers = working.folders.filter(f => f.cover === path).map(f => f.name || f.folder || "(top folder)");
    const list = (label, items) => items.length ? `\n${label}:\n${items.map(x => "   • " + x).join("\n")}\n` : "";
    const shown = refs.landmarks.length + refs.cameras.length + refs.histories.length + covers.length;
    const text = `Delete this photo?\n\n${path}\n` +
        (shown ? "\nIt's taken off everything that shows it:\n" : "\nNothing else shows it.\n") +
        list("Landmarks", refs.landmarks) + list("Cameras", refs.cameras) + list("Written histories (the picture or link to it)", refs.histories) +
        list("Folder cover of", covers) +
        list("Its Then & Now photos, deleted with it", refs.pair) +
        "\nIts photo details are deleted. Its file" + (refs.pair.length ? "s go" : " goes") +
        " to \"Deleted photos\" in your website folder (get " + (refs.pair.length ? "them" : "it") + " back from there if need be). The rest are unsaved changes until you Save.";
    if (!api.canDelete()) {
        alert(text.replace("Delete this photo?", "To delete this photo, choose your website folder first (Folder… in the editor panel): its file is moved out of the website.\n\nWhat deleting it would do:"));
        return;
    }
    if (!confirm(text)) return;
    const list2 = [...el.querySelectorAll(".cat-tile")].map(b => b.dataset.photo);
    const next = list2[list2.indexOf(path) + 1] || list2[list2.indexOf(path) - 1] || null;
    let problem = "";
    try { problem = await api.deletePhoto(path); } catch (err) { alert(err.message); return; }
    [path].concat(refs.pair).forEach(p => delete working.photos[p]);
    working.folders.forEach(f => { if (f.cover === path) f.cover = ""; });
    store();
    view.photo = next;
    renderGrid();
    renderForm();
    scrollToCurrent();
    api.changed();
    if (problem) alert(problem);
}

// ---------- A photo's Then & Now years (the editor's Then & Now window) ----------

// { Then, Then2, Now } as set (blank: not set)
export function catalogPairYears(path) {
    const e = working && working.photos[path];
    return Object.assign({}, e && e.pairYears);
}

// Sets them (unsaved, as any photo detail), and the labels follow at once
export function setCatalogPairYears(path, years) {
    const e = entry(path);
    const clean = {};
    Object.keys(years).forEach(k => { const v = String(years[k] || "").trim(); if (v) clean[k] = v; });
    if (Object.keys(clean).length) e.pairYears = clean; else delete e.pairYears;
    store();
    if (el) render();
}

function foldersFormHtml() {
    const fs = folders();
    return `<h3 class="cat-folders-head">Folders <small>in the order the photo browser lists them; drag ⋮⋮ to move one</small></h3>` + fs.map((f) => {
        const info = folderInfo(f);
        return `<div class="cat-folder" data-folder="${esc(f)}">
            <div class="cat-folder-cover">${info.cover ? `<img ${api.imgAttrs(info.cover, 200, "thumb")} alt="">` : `<span>No cover: the first photo shows</span>`}</div>
            <div class="cat-folder-fields">
                <label>Name <input name="fname" value="${esc(info.name)}" placeholder="${esc(guessFolderName(f))}"></label>
                <label>Description <textarea name="fdesc" rows="2">${esc(info.description)}</textarea></label>
                <small>Folder: ${esc(f || "(top folder)")}</small>
            </div>
            <button type="button" class="cat-folder-grip" title="Drag up or down to move it in the list (or use the ↑ ↓ keys)" aria-label="Move ${esc(info.name || f)}: drag, or press up or down">⋮⋮</button>
        </div>`;
    }).join("");
}

// Puts the folders in this order (every folder, as folders() lists them) and
// redraws; `focus` is the folder whose drag handle gets the keyboard focus after
function setFolderOrder(order, focus) {
    order.forEach(f => folderEntry(f));
    working.folders.sort((a, b) => order.indexOf(a.folder) - order.indexOf(b.folder));
    store(); renderForm(); renderGrid();
    if (focus) el.querySelector(`.cat-folder[data-folder="${CSS.escape(focus)}"] .cat-folder-grip`)?.focus();
}

// Dragging a folder by its ⋮⋮ handle (mouse, pen or finger): the folder moves
// through the list as it's dragged, and the new order is kept when it's let go.
// Near the top or bottom of the list it scrolls.
function onGripDown(e) {
    const grip = e.target.closest(".cat-folder-grip");
    if (!grip || e.button > 0) return;
    e.preventDefault();
    const box = grip.closest(".cat-folder"), list = box.parentElement;
    const scroller = list.closest(".cat-form") || list;
    const start = [...list.querySelectorAll(".cat-folder")].map(b => b.dataset.folder).join("\n");
    let y = e.clientY, scrollTimer = null;
    box.classList.add("dragging");
    try { grip.setPointerCapture(e.pointerId); } catch (err) { /* Still follows the pointer over the handle */ }

    function place() {
        const others = [...list.querySelectorAll(".cat-folder")].filter(b => b !== box);
        const before = others.find(b => { const r = b.getBoundingClientRect(); return y < r.top + r.height / 2; });
        if (before) { if (box.nextElementSibling !== before) list.insertBefore(box, before); }
        else if (others.length && others[others.length - 1].nextElementSibling !== box) others[others.length - 1].after(box);
    }
    function edgeScroll() {
        const r = scroller.getBoundingClientRect(), edge = 50;
        const step = y < r.top + edge ? -12 : y > r.bottom - edge ? 12 : 0;
        if (step) { scroller.scrollTop += step; place(); }
    }
    function moveTo(ev) { y = ev.clientY; place(); }
    function done() {
        clearInterval(scrollTimer);
        grip.removeEventListener("pointermove", moveTo);
        grip.removeEventListener("pointerup", done);
        grip.removeEventListener("pointercancel", done);
        box.classList.remove("dragging");
        const order = [...list.querySelectorAll(".cat-folder")].map(b => b.dataset.folder);
        if (order.join("\n") !== start) setFolderOrder(order, box.dataset.folder);
    }
    grip.addEventListener("pointermove", moveTo);
    grip.addEventListener("pointerup", done);
    grip.addEventListener("pointercancel", done);
    scrollTimer = setInterval(edgeScroll, 30);
}

function scrollToCurrent() {
    const cur = el.querySelector(".cat-tile.current");
    if (cur) cur.scrollIntoView({ block: "nearest" });
}

// ---------- Changes ----------

function folderEntry(f) {
    let e = working.folders.find(x => x.folder === f);
    if (!e) {
        // Every folder listed, in today's order, the first time one is changed
        folders().forEach(function (name) {
            if (!working.folders.find(x => x.folder === name)) working.folders.push({ folder: name, name: guessFolderName(name), description: "", cover: "" });
        });
        e = working.folders.find(x => x.folder === f);
    }
    return e;
}

// The source's online copy and this photo's place in it
function onlineHtml(d) {
    const base = sourceBase(d.source);
    const pdf = base && !isArchiveBook(base);
    const href = sourceLink(d);
    return `
        ${d.source ? `<label>Online copy of ${esc(d.source)} <input name="sourceLink" value="${esc(base)}" placeholder="Its link: a PDF or an archive.org book (blank: none)"
            title="Where this source can be read online. One link for every photo from it: change it here for all of them."></label>` : ""}
        <label>Online page <input name="onlinePage" value="${esc(d.onlinePage)}" placeholder="${pdf ? "The PDF's page number, e.g. 5" : "n119, or paste the page's link"}"
            title="Where the online copy shows it. Not shown on the site: readers see the page above, linked to the online copy."></label>
        <small class="cat-hint">${pdf
            ? "In a PDF, the page number the PDF viewer shows (often not the printed page): readers see the page above, and the link opens the PDF at this page."
            : base ? "Readers see the page above, linked to the online copy. Blank: links to the page number above. For pages with no number, open the book online, find the picture and paste its link here (or just n119)."
            : "Add the source's online copy above to link to it."}
            <a class="cat-online-link" target="_blank" rel="noopener"${href ? ` href="${esc(href)}"` : " hidden"}>Check the link ↗</a></small>`;
}

function setField(name, value) {
    if (name === "sourceLink") {
        // The source's, not this photo's: for every photo from it
        const source = photoDetails(view.photo).source;
        if (!source) return;
        working.sourceLinks = working.sourceLinks || {};
        if (value.trim()) working.sourceLinks[source] = value.trim(); else delete working.sourceLinks[source];
        store();
        showOnlineLink(entry(view.photo), true);
        return;
    }
    const e = entry(view.photo);
    if (name === "tags") e.tags = value.split(",").map(s => s.trim()).filter(Boolean);
    else if (name === "onlinePage") e.onlinePage = shortOnlinePage(value, e.source);
    else if (name === "review") { if (value) e.review = true; else { delete e.review; delete e.reviewNote; } }
    else e[name] = value;
    store();
    if (name === "source") showOnlineLink(e);
    else if (name === "page" || name === "onlinePage") showOnlineLink(e, true);
}

// A link pasted into Online page kept as just its page (n119, or a PDF's 5) when it's to the source's own online copy
function shortOnlinePage(value, source) {
    const v = value.trim(), base = sourceBase(source);
    if (!base) return v;
    if (isArchiveBook(base)) {
        const m = /\/page\/(n?\d+)(?:[\/?#].*)?$/i.exec(v);
        return m && v.toLowerCase().startsWith(base.toLowerCase().replace(/\/+$/, "") + "/") ? m[1].toLowerCase() : v;
    }
    const m = /#page=(\d+)/i.exec(v);
    return m && v.replace(/#.*$/, "") === base.replace(/#.*$/, "") ? m[1] : v;
}

// The online copy, the photo's page in it and its Check the link (redrawn when the source
// changes; while its link is typed, only the hint and the link follow)
function showOnlineLink(e, keepInputs) {
    const box = el.querySelector(".cat-online");
    if (!box) return;
    const d = Object.assign({}, e);
    box.hidden = !(d.source || d.onlinePage);
    if (!keepInputs) { box.innerHTML = onlineHtml(d); return; }
    const fresh = document.createElement("div");
    fresh.innerHTML = onlineHtml(d);
    box.querySelector(".cat-hint").replaceWith(fresh.querySelector(".cat-hint"));
    box.querySelector('[name="onlinePage"]').placeholder = fresh.querySelector('[name="onlinePage"]').placeholder;
}

function onInput(e) {
    const t = e.target;
    if (t.dataset.cat === "q") { view.q = t.value; renderGrid(); return; }
    if (!t.name || !el.querySelector(".cat-form").contains(t)) return;
    if (t.name === "fname" || t.name === "fdesc") {
        const f = folderEntry(t.closest("[data-folder]").dataset.folder);
        if (t.name === "fname") f.name = t.value; else f.description = t.value;
        store();
        return;
    }
    if (t.tagName === "SELECT") return;   // onChange
    if (t.name === "review") {
        setField("review", t.checked);
        const note = el.querySelector('.cat-form [name="reviewNote"]');
        note.hidden = !t.checked;
        if (t.checked) note.focus(); else note.value = "";
        t.closest(".cat-review").classList.toggle("on", t.checked);
        renderGrid();
        return;
    }
    setField(t.name, t.value);
    // The tile follows (title, year...) without redrawing the form being typed in
    const tile = el.querySelector(`.cat-tile[data-photo="${CSS.escape(view.photo)}"]`);
    if (tile) {
        const d = photoDetails(view.photo);
        tile.querySelector(".cat-tile-title").innerHTML = tileTitleHtml(d, view.photo);
        tile.querySelector(".cat-tile-line").textContent = [d.year, d.type, d.source].filter(Boolean).join(" · ") || "—";
    }
    if (t.name === "year") {
        const hint = el.querySelector(".cat-hint");
        const ok = !t.value || yearSpan(t.value);
        hint.classList.toggle("warn", !ok);
        hint.textContent = ok ? "As exact as is known: 1906, c. 1906, 1920s, 1909-1910, before 1899, 6/8/1906" : "Not a year the browser understands (try 1906, c. 1906, 1920s, 1909-1910, before 1899)";
    }
}

function onChange(e) {
    const t = e.target;
    if (t.dataset.cat === "folder") { view.folder = t.value; renderGrid(); return; }
    if (t.dataset.cat === "group") { view.group = t.value; view.folder = ""; renderFilter(); renderGrid(); scrollToCurrent(); return; }
    if (t.dataset.cat === "show") { view.show = t.value; renderGrid(); return; }
    if (t.tagName !== "SELECT" || !t.name) return;
    if (t.value === "+") {
        const listName = t.name === "type" ? "types" : t.name === "process" ? "processes" : "sources";
        const added = (prompt(t.name === "type" ? "New type (e.g. Glass negative):" : t.name === "process" ? "New process (e.g. Tintype):" :
            "New source (a book, a collection, the museum…):") || "").trim();
        if (added && !working[listName].includes(added)) working[listName].push(added);
        if (added) setField(t.name, added);
        renderForm();
        renderGrid();
        return;
    }
    setField(t.name, t.value);
    renderGrid();
}

function move(step) {
    const list = [];
    el.querySelectorAll(".cat-tile").forEach(b => list.push(b.dataset.photo));
    if (!list.length) return;
    const i = list.indexOf(view.photo);
    view.photo = list[(i + step + list.length) % list.length];
    view.folderForm = false;
    el.querySelectorAll(".cat-tile").forEach(b => b.classList.toggle("current", b.dataset.photo === view.photo));
    renderForm();
    scrollToCurrent();
}

function onClick(e) {
    const full = e.target.closest(".cat-preview[data-full]");
    if (full) { api.openFull(full.dataset.full); return; }
    const tile = e.target.closest(".cat-tile");
    if (tile) {
        view.photo = tile.dataset.photo;
        view.folderForm = false;
        el.querySelectorAll(".cat-tile").forEach(b => b.classList.toggle("current", b === tile));
        renderForm();
        return;
    }
    const head = e.target.closest(".cat-group-head");
    if (head) {
        view.folderForm = true;
        renderForm();
        const box = el.querySelector(`.cat-folder[data-folder="${CSS.escape(head.dataset.folder)}"]`);
        if (box) { box.scrollIntoView({ block: "nearest" }); box.classList.add("flash"); setTimeout(() => box.classList.remove("flash"), 1200); }
        return;
    }
    const act = e.target.closest("[data-cat]")?.dataset.cat;
    if (!act) return;
    if (act === "close") closeCatalogEditor();
    if (act === "folders") { view.folderForm = !view.folderForm; renderForm(); renderGrid(); }
    if (act === "prev") move(-1);
    if (act === "next") move(1);
    if (act === "checked") {
        // On to the next one (which, showing only the ones to check, takes this one's place)
        const list = [...el.querySelectorAll(".cat-tile")].map(b => b.dataset.photo);
        const next = list[list.indexOf(view.photo) + 1] || null;
        delete entry(view.photo).guessed;
        store();
        if (view.show === "check" && next) view.photo = next;
        renderGrid();
        renderForm();
        scrollToCurrent();
    }
    if (act === "delete") deletePhoto(view.photo);
    if (act === "guess") {
        if (!confirm("Fill this photo's details in again from its file name? What's here now is replaced.")) return;
        working.photos[view.photo] = Object.assign(guessDetails(view.photo), { guessed: true });
        store(); renderForm(); renderGrid();
    }
    if (act === "cover") {
        const f = folderEntry(folderOf(view.photo));
        f.cover = f.cover === view.photo ? "" : view.photo;
        store(); renderForm();
    }
}
