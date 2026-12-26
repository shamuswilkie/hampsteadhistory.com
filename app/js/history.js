// A landmark's written history (landmarks.js): the reading panel.
//
// Histories are Markdown files, content/landmarks/<id>.md (markdown.js says
// what they can hold), written in the editor (edit.js). A landmark with one
// has History: true, and its card has a "Read its history" button.
//
// The panel:
//   - Wide screens: docked down the left side of the page (the map makes room
//     for it); the full-screen button opens it over the whole page as a
//     column, for reading (the button again, or Esc, docks it again).
//   - Phones and narrow windows: always over the whole page.
//   - Share copies a link that opens the map at this view with the history
//     open (?s=landmark-12&h=1, see settings.js).
//   - A landmark with photos has an "Open Photo Gallery" button under its
//     heading, while its photos aren't already showing beside it.
//   - Links in the text: a photo opens in the gallery; a landmark, plan or
//     basemap shows on the map (leaving full screen so the map can be seen).
//     Footnote numbers jump to their note and back.
//   - It follows what's chosen on the map: another landmark shows its history
//     (landmarks.js), or, with none written yet, the details its card would
//     show (the card itself is hidden while the panel is open, body.history-open).
//     A boundary marker, plan or parcel shows a note that it has no history.

import { map } from "./map.js";
import { renderMarkdown, esc } from "./markdown.js";
import { pairFadeHtml } from "./photopairs.js";
import { openGallery, galleryKey, galleryCoversPage } from "../../assets/gallery/gallery.js";
import { openPlanByNumber } from "./plans.js";
import { showBasemap } from "./basemaps.js";
import { openShare } from "./share.js";

const CONTENT = new URL("../../content/landmarks/", import.meta.url);
const NARROW = window.matchMedia("(max-width: 768px)");
const FULL_KEY = "hampsteadHistory.historyFull";

const ICON = paths => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
    share: ICON('<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/>'),
    full: ICON('<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>'),
    dock: ICON('<path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/>'),
    close: ICON('<path d="M18 6L6 18"/><path d="M6 6l12 12"/>')
};

const panel = document.createElement("aside");
panel.className = "history-panel";
panel.hidden = true;
panel.setAttribute("aria-label", "History");
panel.innerHTML = `
    <div class="history-bar">
        <span class="history-bar-title"></span>
        <span class="history-buttons">
            <button type="button" data-act="share" title="Share a link to this history">${ICONS.share}</button>
            <button type="button" data-act="full"></button>
            <button type="button" data-act="close" title="Close (Esc)">${ICONS.close}</button>
        </span>
    </div>
    <div class="history-scroll">
        <article class="history-article"></article>
    </div>`;
document.body.appendChild(panel);
L.DomEvent.disableClickPropagation(panel);
L.DomEvent.disableScrollPropagation(panel);

const article = panel.querySelector(".history-article");
let current = null;   // { props, helpers }, or { title } for the list alone

let loadToken = 0;

function readFull() {
    try { return localStorage.getItem(FULL_KEY) === "1"; } catch (err) { return false; }
}

function saveFull(on) {
    try { localStorage.setItem(FULL_KEY, on ? "1" : "0"); } catch (err) { /* Fine */ }
}

// Docked beside the map, or over the whole page
function place() {
    const open = !panel.hidden;
    const full = open && (NARROW.matches || readFull());
    panel.classList.toggle("full", full);
    const docked = open && !full;
    const wasDocked = document.body.classList.contains("history-docked");
    document.body.classList.toggle("history-docked", docked);
    document.body.classList.toggle("history-full", full);
    document.body.classList.toggle("history-open", open);   // A landmark's own card hides meanwhile (landmarks.css)
    document.documentElement.style.setProperty("--history-dock", docked ? panel.offsetWidth + "px" : "0px");
    const btn = panel.querySelector('[data-act="full"]');
    btn.innerHTML = full ? ICONS.dock : ICONS.full;
    btn.title = full ? "Back beside the map (Esc)" : "Read it full screen";
    btn.hidden = NARROW.matches;
    if (wasDocked !== docked) {
        map.invalidateSize({ pan: false });
        window.dispatchEvent(new Event("resize"));   // The panels and buttons that fit around the edges
    }
}
NARROW.addEventListener("change", place);

// ---------- What's shown ----------

// helpers (from landmarks.js): photos(props), photoUrls(file), subtitle(props),
// galleryKey(props), galleryItem(file) (a photo as the gallery shows it, with
// any Then & Now pair), details(props) (what its card says, for one with no
// history written); noGalleryButton: true leaves out the gallery button (the
// editor's preview)
//
// A photo in the text, ![caption](photo:Name.jpg): with a Then & Now pair, its
// Then and Now fade into each other (photopairs.js); photo:Name.jpg#then or
// #now shows just that one, still. A click opens it in the gallery.
function imageHtml(helpers) {
    return function (target, caption, kind) {
        if (kind === "article") {
            // An article (assets/images/articles/): no Then & Now; a click opens it in the gallery
            const u = helpers.articleUrls ? helpers.articleUrls(target) : { screen: "" };
            return `<span class="md-figure md-article"><a href="#" data-link="article" data-target="${esc(target)}" title="See it bigger">` +
                `<img src="${esc(u.screen)}" data-file="${esc(target)}" alt="${esc(caption || target)}" loading="lazy"></a>` +
                (caption ? `<span class="md-caption">${esc(caption)}</span>` : "") + `</span>`;
        }
        const m = /^(.*?)(?:#(then|now))?$/i.exec(target);
        const file = m[1], only = m[2] ? m[2].toLowerCase() : null;
        const pair = helpers.galleryItem ? helpers.galleryItem(file).compare : null;
        const attrs = `data-file="${esc(file)}" alt="${esc(caption || file)}" loading="lazy"`;
        let picture;
        if (pair && !only) picture = pairFadeHtml(pair, attrs, false);
        else if (pair) picture = `<img src="${esc(only === "then" ? pair.then : pair.now)}" ${attrs}>`;
        else picture = `<img src="${esc(helpers.photoUrls(file).screen)}" ${attrs}>`;
        return `<span class="md-figure"><a href="#" data-link="photo" data-target="${esc(file)}" title="See it bigger">${picture}</a>` +
            (caption ? `<span class="md-caption">${esc(caption)}</span>` : "") + `</span>`;
    };
}

export function historyHtml(props, text, helpers) {
    const photos = helpers.photos(props);
    const body = text && text.trim() ? renderMarkdown(text, { image: imageHtml(helpers) }).html
        : `<p class="history-empty">No history has been written for this landmark yet.</p>`;
    return `
        <header class="history-head">
            <h1>${esc(props.Name || "Landmark")}</h1>
            <div class="history-sub">${esc(helpers.subtitle(props))}</div>
        </header>
        ${photos.length && !helpers.noGalleryButton ? `<button type="button" class="history-gallery-button" data-act="gallery">Open Photo Gallery (${photos.length})</button>` : ""}
        <div class="history-body">${body}</div>
        ${props.Sources && !(text && text.trim()) ? `<div class="history-sources"><b>Sources:</b> ${esc(props.Sources)}</div>` : ""}`;   // A written history gives its own (footnotes)
}

// Open a landmark's history (its file is read now)
export function openHistory(props, helpers) {
    current = { props: props, helpers: helpers };
    panel.querySelector(".history-bar-title").textContent = props.Name || "";
    panel.querySelector('[data-act="share"]').hidden = false;
    panel.hidden = false;
    place();
    panel.querySelector(".history-scroll").scrollTop = 0;
    const token = ++loadToken;
    if (!props.History) {
        // None written: what its card says, here instead of the card
        article.innerHTML = historyHtml(props, "", helpers)
            .replace(/<div class="history-body">[\s\S]*?<\/div>/, () => `<div class="history-body">${helpers.details(props)}` +
                `<p class="history-empty">No full history has been written for this landmark yet.</p></div>`);
        galleryButton();
        map.fire("historychange");
        return;
    }
    article.innerHTML = `<p class="history-loading">Loading…</p>`;
    fetch(new URL(encodeURIComponent(String(props.id)) + ".md", CONTENT), { cache: "no-cache" })
        .then(r => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
        .catch(() => "")
        .then(function (text) {
            if (token !== loadToken || !current || current.props !== props) return;
            article.innerHTML = historyHtml(props, text, helpers);
            galleryButton();
        });
    map.fire("historychange");
}

// Something without a history chosen on the map (a boundary marker, plan or
// parcel) while the panel is open: a note that there's none. Nothing happens
// while it's closed.
export function showHistoryNote(title, note) {
    if (panel.hidden) return;
    current = { props: null, helpers: null, title: title };
    loadToken++;
    panel.querySelector(".history-bar-title").textContent = title || "";
    panel.querySelector('[data-act="share"]').hidden = true;   // Nothing to share
    article.innerHTML = `<header class="history-head"><h1>${esc(title || "")}</h1></header>` +
        `<div class="history-body"><p class="history-empty">${esc(note || "There's no written history for this.")}</p></div>`;
    panel.querySelector(".history-scroll").scrollTop = 0;
    map.fire("historychange");
}

// A boundary marker, plan or parcel chosen on the map
let followingLink = false;
map.on("markerchosen planchosen parcelchosen", function (e) {
    if (!followingLink) showHistoryNote(e.historyTitle, "There's no written history for this.");
});

export function isHistoryOpen() {
    return !panel.hidden;
}

export function closeHistory() {
    if (panel.hidden) return;
    panel.hidden = true;
    current = null;
    loadToken++;
    place();
    map.fire("historychange");
}

// Its gallery button: hidden while its photos are showing beside it (on a
// phone, or a floating gallery, they cover it, so it stays)
function galleryButton() {
    const btn = article.querySelector(".history-gallery-button");
    if (!btn || !current || !current.props) return;
    btn.hidden = galleryKey() === current.helpers.galleryKey(current.props) && !galleryCoversPage();
}
window.addEventListener("gallerychange", galleryButton);

function showGallery(start, list) {
    const photos = current.helpers.photos(current.props);
    list = list || photos;
    openGallery({
        title: current.props.Name || "Landmark",
        key: list === photos ? current.helpers.galleryKey(current.props) : null,
        items: list.map(file => current.helpers.galleryItem(file)),
        start: start,
        layout: start === undefined && list.length > 1 ? "tiles" : "single"
    });
}

// The landmark whose history is open (for a shared link, share.js), or null
export function historyOpenId() {
    return current && current.props ? current.props.id : null;
}

// ---------- Buttons and links ----------

function leaveFull() {
    if (panel.classList.contains("full")) {
        if (NARROW.matches) closeHistory();   // On a phone the map is under it: close it to see the map
        else { saveFull(false); place(); }
    }
}

panel.addEventListener("click", function (e) {
    const act = e.target.closest("[data-act]");
    if (act) {
        if (act.dataset.act === "close") closeHistory();
        if (act.dataset.act === "full") { saveFull(!panel.classList.contains("full")); place(); }
        if (act.dataset.act === "share") openShare();
        if (act.dataset.act === "gallery" && current && current.props) showGallery();
        return;
    }
    const note = e.target.closest("[data-note]"), back = e.target.closest("[data-ref]");
    if (note || back) {
        e.preventDefault();
        const id = note ? "md-note-" + note.dataset.note : "md-ref-" + back.dataset.ref;
        const el = article.querySelector("#" + id);
        if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            el.classList.add("md-flash");
            setTimeout(() => el.classList.remove("md-flash"), 1200);
        }
        return;
    }
    const link = e.target.closest("[data-link]");
    if (!link || !current) return;
    e.preventDefault();
    let target = link.dataset.target;
    if (link.dataset.link === "photo") {
        target = target.replace(/#(then|now)$/i, "");   // A link written as photo:Name.jpg#then opens the photo
        if (!current.props) return;
        const photos = current.helpers.photos(current.props);
        const list = photos.includes(target) ? photos : [target];
        showGallery(Math.max(0, list.indexOf(target)), list);
    } else if (link.dataset.link === "article") {
        if (!current.props || !current.helpers.articleItem) return;
        const img = link.querySelector("img");
        openGallery({ title: current.props.Name || "Landmark", key: null, layout: "single", start: 0,
                      items: [current.helpers.articleItem(target, img && img.alt !== target ? img.alt : "")] });
    } else if (link.dataset.link === "landmark") {
        leaveFull();
        map.fire("historylandmark", { id: Number(target) });   // landmarks.js goes there
    } else if (link.dataset.link === "plan") {
        leaveFull();
        followingLink = true;   // Shown from the history: the history stays
        let found = false;
        try { found = openPlanByNumber(target); } finally { followingLink = false; }
        if (!found) flash(link, `Plan ${target} isn't on the map`);
    } else if (link.dataset.link === "basemap") {
        if (!showBasemap(target)) { flash(link, `There's no basemap called "${target}"`); return; }
        leaveFull();
    }
});

// A link that goes nowhere: says why, briefly
function flash(el, text) {
    el.classList.add("md-broken");
    el.title = text;
    const tip = document.createElement("span");
    tip.className = "md-tip";
    tip.textContent = text;
    el.after(tip);
    setTimeout(() => tip.remove(), 2500);
}

// A photo not on the website yet (e.g. in the editor's preview): hidden
article.addEventListener("error", function (e) {
    if (e.target.tagName === "IMG") e.target.closest(".md-figure, .history-lead")?.classList.add("md-missing");
}, true);

document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || panel.hidden) return;
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    if (panel.classList.contains("full") && !NARROW.matches) { saveFull(false); place(); }
    else closeHistory();
});

window.addEventListener("resize", function () {
    if (!panel.hidden && document.body.classList.contains("history-docked")) {
        document.documentElement.style.setProperty("--history-dock", panel.offsetWidth + "px");
    }
});
