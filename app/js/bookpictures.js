// The editor's "Book pictures" window: every picture in the Noyes books (the
// index in app/data/BookPictures.json, made from the archive.org copies), with
// a small copy of each, its caption, category and page, and whether it's in
// the photo catalog yet.
//
// Opened from the editor panel's "Book pictures…" button. Pictures on the
// left, the chosen one on the right. "Start catalog entry" fills in a new
// photo's details (title, year, Book Scan, source, page, online page,
// publisher, printed caption) under the file name its scan will be saved as,
// so when the scan goes in the photos folder its details are already there.
// Like other photo details, they're saved with the editor's Save.
//
// The small copies (assets/images/book-pictures/) are for finding a picture
// only: the photo itself is scanned from the book. Editor only, not published.

import { photoDetails, sourceLink, folderInfo, orderedFolders, folderOf, pageLabel } from "./photocatalog.js";
import { catalogWorking, addCatalogEntry, openCatalogEditor } from "./catalogedit.js";

const INDEX_FILE = "BookPictures.json";
const CATEGORIES = ["Portrait", "Residence", "School", "Church", "Business", "Scene", "Group", "Monument", "Several pictures", "Document"];

let api = null;          // From edit.js (the same as Photo details': readData, files, changed)
let index = null;        // BookPictures.json
let el = null;           // The window, while open
let view = { book: "", category: "", show: "all", q: "", group: "page", item: null };

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function setupBookPictures(theApi) {
    api = theApi;
}

async function load() {
    if (index) return index;
    const text = await api.readData(INDEX_FILE);
    index = text ? JSON.parse(text) : { books: {}, items: [] };
    return index;
}

// ---------- In the catalog ----------

// The catalog photos (and new entries waiting for their scan) that are this picture
function catalogPaths(item) {
    const photos = (catalogWorking() || { photos: {} }).photos;
    const out = new Set(item.catalog || []);
    Object.keys(photos).forEach(p => { if (photos[p].bookItem === item.id) out.add(p); });
    return [...out].filter(p => photos[p] || api.files().includes(p));
}
function inFolder(path) {
    return api.files().includes(path);
}

// ---------- The window ----------

export async function openBookPictures() {
    await load();
    if (!el) build();
    el.hidden = false;
    document.body.classList.add("cat-open");
    render();
}

function close() {
    if (!el) return;
    el.hidden = true;
    document.body.classList.remove("cat-open");
}

function build() {
    el = document.createElement("div");
    el.className = "cat-window bp-window";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Book pictures");
    const books = Object.keys(index.books || {});
    el.innerHTML = `
        <div class="cat-bar">
            <b class="cat-heading">Book pictures</b>
            <label>Group by <select data-bp="group">
                <option value="page">Book, in page order</option>
                <option value="category">Category</option>
            </select></label>
            <label>Book <select data-bp="book"><option value="">Both books</option>${books.map(b => `<option>${esc(b)}</option>`).join("")}</select></label>
            <label>Category <select data-bp="category"><option value="">All</option>${CATEGORIES.map(c => `<option>${esc(c)}</option>`).join("")}</select></label>
            <label>Show <select data-bp="show">
                <option value="all">All pictures</option>
                <option value="todo">Not in the catalog yet</option>
                <option value="waiting">Entry started, no scan yet</option>
                <option value="done">In the catalog</option>
            </select></label>
            <label class="cat-search"><span class="cat-sr">Search</span><input type="search" data-bp="q" placeholder="Search captions…"></label>
            <span class="cat-count"></span>
            <button type="button" data-bp="close" class="cat-close" title="Close (Esc)" aria-label="Close">✕</button>
        </div>
        <div class="cat-body">
            <div class="cat-grid"></div>
            <form class="cat-form" autocomplete="off"></form>
        </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", onClick);
    el.addEventListener("input", onInput);
    el.addEventListener("change", onChange);
    document.addEventListener("keydown", function (e) {
        if (!el || el.hidden) return;
        if (e.key === "Escape") { close(); e.stopPropagation(); }
        if (e.target.closest("input, textarea, select")) return;
        if (e.key === "ArrowRight") { move(1); e.preventDefault(); }
        if (e.key === "ArrowLeft") { move(-1); e.preventDefault(); }
    }, true);
}

function stateOf(item) {
    const paths = catalogPaths(item);
    if (!paths.length) return "todo";
    return paths.some(inFolder) ? "done" : "waiting";
}

function listed() {
    const q = view.q.toLowerCase().split(/\s+/).filter(Boolean);
    return index.items.filter(function (it) {
        if (view.book && it.book !== view.book) return false;
        if (view.category && it.category !== view.category) return false;
        if (view.show !== "all" && stateOf(it) !== view.show) return false;
        if (q.length) {
            const t = [it.caption, it.title, it.category, it.page, it.book].join(" ").toLowerCase();
            if (!q.every(w => t.includes(w))) return false;
        }
        return true;
    });
}

function imgUrl(item) {
    return new URL("../../" + item.image, import.meta.url).href;
}

function render() {
    el.querySelector('[data-bp="group"]').value = view.group;
    el.querySelector('[data-bp="book"]').value = view.book;
    el.querySelector('[data-bp="category"]').value = view.category;
    el.querySelector('[data-bp="show"]').value = view.show;
    el.querySelector('[data-bp="q"]').value = view.q;
    renderGrid();
    renderForm();
}

function renderGrid() {
    const list = listed();
    const todo = index.items.filter(it => stateOf(it) === "todo").length;
    el.querySelector(".cat-count").textContent = `${list.length} of ${index.items.length} pictures · ${todo} not in the catalog`;
    const groups = new Map();
    list.forEach(function (it) {
        const k = view.group === "category" ? it.category : it.book;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(it);
    });
    let keys = [...groups.keys()];
    if (view.group === "category") keys.sort((a, b) => CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b));
    el.querySelector(".cat-grid").innerHTML = keys.map(k => `
        <div class="cat-group">
            <div class="cat-group-head cat-group-plain">${esc(k)} <span>${groups.get(k).length}</span></div>
            <div class="cat-tiles">${groups.get(k).map(tileHtml).join("")}</div>
        </div>`).join("") || `<p class="cat-none">No pictures here.</p>`;
}

function tileHtml(it) {
    const state = stateOf(it);
    const mark = state === "done" ? `<i class="bp-mark done" title="In the catalog">✓</i>` : state === "waiting" ? `<i class="bp-mark waiting" title="Entry started: waiting for its scan">…</i>` : "";
    return `<button type="button" class="cat-tile${it.id === view.item ? " current" : ""}" data-item="${esc(it.id)}" title="${esc(it.caption)}">
        <img src="${esc(imgUrl(it))}" alt="" loading="lazy" class="bp-thumb">
        <span class="cat-tile-title">${mark}${esc(it.title)}</span>
        <span class="cat-tile-line">${esc([pageLabel(it.page), it.category].join(" · "))}</span>
    </button>`;
}

function itemNow() {
    return index.items.find(it => it.id === view.item) || null;
}

// Where it is in the online copy: its scanned page, else its printed page
function onlineLink(it) {
    return sourceLink({ source: it.book, page: it.page, onlinePage: it.onlinePage });
}

function foldersList() {
    const names = new Set(api.files().map(folderOf));
    Object.keys((catalogWorking() || { photos: {} }).photos).forEach(p => names.add(folderOf(p)));
    return orderedFolders([...names].filter(Boolean));
}

function renderForm() {
    const form = el.querySelector(".cat-form");
    const it = itemNow();
    if (!it) { form.innerHTML = `<p class="cat-none">Choose a picture on the left. Pictures with no ✓ aren't in the catalog yet: scan them from the book, and "Start catalog entry" fills in their details.</p>`; return; }
    const paths = catalogPaths(it);
    const link = onlineLink(it);
    const book = (index.books || {})[it.book] || {};
    form.innerHTML = `
        <div class="cat-preview bp-preview"><img src="${esc(imgUrl(it))}" alt=""></div>
        <div class="cat-file">A small copy from the online book, to find the picture: scan the photo from your book.</div>
        <div class="bp-caption">${esc(it.caption)}</div>
        <div class="bp-facts">
            <div><b>Book</b> ${esc(it.book)}${book.title ? ` <span class="cat-hint">${esc(book.title)}</span>` : ""}</div>
            <div><b>Page</b> ${esc(pageLabel(it.page))}${it.onlinePage ? ` <span class="cat-hint">(online: ${esc(it.onlinePage)})</span>` : ""}
                ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">Open the book at this page ↗</a>` : ""}</div>
            <div><b>Category</b> ${esc(it.category)}</div>
        </div>
        ${paths.length ? `<div class="bp-incat"><b>In the catalog</b>${paths.map(p => `
            <div>${inFolder(p) ? `<button type="button" data-bp="open" data-path="${esc(p)}" title="See its photo details">${esc(p)}</button>`
                : `<span class="bp-path">${esc(p)}</span> <span class="cat-hint warn">waiting for its scan: save it with this name</span>
                <button type="button" data-bp="copy" data-text="${esc(p.split("/").pop())}">Copy file name</button>`}</div>`).join("")}
        </div>` : ""}
        <fieldset class="bp-start">
            <legend>${paths.length ? "Start another catalog entry" : "Start catalog entry"}</legend>
            <label>Title <input name="title" value="${esc(it.title)}"></label>
            <label>Today's address <input name="address" placeholder="122 Main Street (if known)"></label>
            <div class="cat-row">
                <label class="cat-grow">Folder <select name="folder">${foldersList().map(f => `<option value="${esc(f)}"${f === it.folder ? " selected" : ""}>${esc(folderInfo(f).name)} (${esc(f)})</option>`).join("")}
                    ${it.folder && !foldersList().includes(it.folder) ? `<option value="${esc(it.folder)}" selected>${esc(it.folder)} (new)</option>` : ""}
                    ${it.folder ? "" : `<option value="" selected>— choose —</option>`}</select></label>
            </div>
            <label>File name <input name="name" value="${esc(it.name)}.jpg">
                <small class="cat-hint">Save your scan with this name in that folder. Put the street number first if it has one (Main29-…).</small></label>
            <div class="cat-actions"><button type="button" data-bp="start">Start catalog entry</button></div>
        </fieldset>`;
}

function scrollToCurrent() {
    const t = el.querySelector(".cat-tile.current");
    if (t) t.scrollIntoView({ block: "nearest" });
}

function move(step) {
    const list = [...el.querySelectorAll(".cat-tile")].map(b => b.dataset.item);
    if (!list.length) return;
    const i = list.indexOf(view.item);
    view.item = list[(i + step + list.length) % list.length];
    el.querySelectorAll(".cat-tile").forEach(b => b.classList.toggle("current", b.dataset.item === view.item));
    renderForm();
    scrollToCurrent();
}

// The new photo's details, as the book gives them (checked later, like any guess)
function startEntry() {
    const it = itemNow();
    const form = el.querySelector(".bp-start");
    const val = n => form.querySelector(`[name="${n}"]`).value.trim();
    const folder = val("folder");
    let name = val("name").replace(/[\\/:*?"<>|]/g, "");
    if (!folder) { alert("Choose the folder its scan will go in."); return; }
    if (!name) { alert("Give it a file name."); return; }
    if (!/\.(jpe?g|png|tiff?|webp|gif)$/i.test(name)) name += ".jpg";
    const path = folder + "/" + name;
    const photos = catalogWorking().photos;
    if (photos[path] && !confirm(`${path} already has photo details. Replace them with this picture's?`)) return;
    const signed = /\(signed\)/i.test(it.caption);
    const details = {
        title: val("title") || it.title,
        address: val("address"),
        year: it.year,
        type: "Book Scan",
        source: it.book,
        page: it.page,
        publisher: "Harriette E. Noyes",
        process: "Book or booklet reproduction",
        printedText: signed ? "" : it.caption.toUpperCase(),
        bookItem: it.id,
        guessed: true
    };
    if (it.onlinePage && !/^\d+$/.test(it.page)) details.onlinePage = it.onlinePage;
    Object.keys(details).forEach(k => { if (details[k] === "") delete details[k]; });
    addCatalogEntry(path, details);
    renderGrid();
    renderForm();
}

function onClick(e) {
    const tile = e.target.closest(".cat-tile");
    if (tile) {
        view.item = tile.dataset.item;
        el.querySelectorAll(".cat-tile").forEach(b => b.classList.toggle("current", b === tile));
        renderForm();
        return;
    }
    const btn = e.target.closest("[data-bp]");
    if (!btn) return;
    const act = btn.dataset.bp;
    if (act === "close") close();
    if (act === "start") startEntry();
    if (act === "copy") { try { navigator.clipboard.writeText(btn.dataset.text); btn.textContent = "Copied"; } catch (err) { /* Not allowed here */ } }
    if (act === "open") { close(); openCatalogEditor(btn.dataset.path); }
}

function onInput(e) {
    if (e.target.dataset.bp === "q") { view.q = e.target.value; renderGrid(); }
}

function onChange(e) {
    const k = e.target.dataset.bp;
    if (!k || k === "q") return;
    view[k] = e.target.value;
    renderGrid();
    scrollToCurrent();
}
