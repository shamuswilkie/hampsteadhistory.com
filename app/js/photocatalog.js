// Photo details: what each photo in the photos folder is (title, year, type,
// source, contributor...) and how its folders are named and ordered, from
// app/data/PhotoCatalog.json. The gallery shows them under each photo, the
// photo browser (browse.js) groups and searches by them, and the editor
// (catalogedit.js) fills them in.
//
// PhotoCatalog.json:
//   types, sources, processes   the choices offered in the editor (more can be added there)
//   folders          [{ folder, name, description, cover }], in the order the
//                    browser lists them; folder is the subfolder of
//                    assets/images/photos/, name what it's called on the site
//   photos           { "Folder/File.jpg": { title, year, type, source, page,
//                    contributor, description, tags: [...], guessed } }
//     year         text: 1906, c. 1906, 1920s, 1909-1910, before 1899, 6/8/1906
//     source       where it comes from: a book, the museum, Facebook...
//     page         its page in the source: just the number (42), or where it is when its
//                  page has no number (Following p. 80); shown as "p. 42" (pageLabel)
//     bookItem     the picture in the book index this came from (app/data/BookPictures.json: 1899-n57-1)
//     onlinePage   where an online copy of the source shows it, when the page above
//                  isn't how the copy finds it: its page (n119, 741) or a whole link
//     address      today's street address of what it shows (122 Main Street)
//     contributor  who it came from (a lender, a donor, "Inez Wilson collection")
//     publisher    who published the card or print (I. Randall, J. R. Frost...)
//     photographer who took it, where known (McEvers, Goodrich Art Co....)
//     process      how it was made: Real photo postcard, Halftone... (processes)
//     cardNo       a number on it: a publisher's card or series number (S 196, 403)
//     itemNo       its ID number in the source's collection (Images of America: 315), apart
//                  from the page it's printed on and any number on the card
//     printedText  the words printed on it (its caption, publisher line...)
//     handwritten  what's written on it by hand (a message, a name, a date)
//     dateNotes    how its date was worked out (postmark, message, cars, signs...)
//     pairYears    the years of its Then & Now pictures, as their labels:
//                  { "Then": "1950", "Then2": "1952", "Now": "2025" } (set in
//                  the editor's Then & Now window; none set: Then, Then2, Now)
//     guessed      filled in from the file name and not checked yet
//     review       marked in the editor as needing review (something to check at
//                  the museum, say), with what to check in reviewNote; editor-only
//
// A photo that isn't listed (a new one) gets what its file name suggests
// (guessDetails), marked as guessed. A Then & Now pair's two halves
// (-Then/-Now, photopairs.js) aren't photos of their own: they go with their photo.

import { isPairPhoto } from "./photopairs.js";

export const CATALOG_FILE = "PhotoCatalog.json";

export const DEFAULT_TYPES = ["Photograph", "Postcard", "Book Scan", "Newspaper clipping", "Portrait", "Drawing", "Map", "Document"];
export const DEFAULT_PROCESSES = ["Real photo postcard", "Halftone", "Halftone, hand-colored", "Halftone, tinted", "Chromolithograph",
    "Collotype", "Photochrome (modern color)", "Photographic print", "Cyanotype", "Book or booklet reproduction"];
// The fields every photo's details have (blank when not known)
export const DETAIL_FIELDS = ["title", "address", "year", "type", "source", "page", "onlinePage", "bookItem", "contributor", "publisher", "photographer", "process",
    "cardNo", "itemNo", "printedText", "handwritten", "dateNotes", "description"];

let catalog = null;
let loading = null;
const listeners = [];

// The catalog, once read (with what's missing filled in empty)
export function loadCatalog() {
    if (!loading) {
        loading = fetch(new URL("../data/" + CATALOG_FILE, import.meta.url), { cache: "no-cache" })
            .then(r => r.ok ? r.json() : {})
            .catch(() => ({}))
            .then(function (data) {
                if (!catalog) catalog = normalize(data);
                return catalog;
            });
    }
    return loading;
}

export function normalize(data) {
    data = data || {};
    return {
        note: data.note || "",
        types: Array.isArray(data.types) && data.types.length ? data.types.slice() : DEFAULT_TYPES.slice(),
        sources: Array.isArray(data.sources) ? data.sources.slice() : [],
        sourceLinks: Object.assign({}, data.sourceLinks || {}),
        processes: Array.isArray(data.processes) && data.processes.length ? data.processes.slice() : DEFAULT_PROCESSES.slice(),
        folders: Array.isArray(data.folders) ? data.folders.map(f => Object.assign({ folder: "", name: "", description: "", cover: "" }, f)) : [],
        photos: Object.assign({}, data.photos || {})
    };
}

export function catalogNow() {
    return catalog;
}

// The editor's copy, with its unsaved changes, in place of the file's
export function setCatalog(data) {
    catalog = normalize(data);
    loading = Promise.resolve(catalog);
    listeners.forEach(fn => fn(catalog));
}

export function onCatalogChange(fn) {
    listeners.push(fn);
}

// The text saved as PhotoCatalog.json
export function catalogText(data) {
    const photos = {};
    Object.keys(data.photos).sort((a, b) => a.localeCompare(b)).forEach(function (k) {
        const p = data.photos[k], out = {};
        DETAIL_FIELDS.forEach(f => { if (p[f]) out[f] = p[f]; });
        if (p.tags && p.tags.length) out.tags = p.tags;
        const py = p.pairYears || {};
        if (PAIR_TAGS.some(k => py[k])) {
            out.pairYears = {};
            PAIR_TAGS.forEach(k => { if (py[k]) out.pairYears[k] = String(py[k]).trim(); });
        }
        if (p.guessed) out.guessed = true;
        if (p.review) out.review = true;
        if (p.review && p.reviewNote && String(p.reviewNote).trim()) out.reviewNote = String(p.reviewNote).trim();
        photos[k] = out;
    });
    return JSON.stringify({
        note: "Photo details (app/js/photocatalog.js says what each field is). Edit them in the editor: Photo details.",
        types: data.types,
        sources: data.sources,
        sourceLinks: Object.fromEntries(Object.keys(data.sourceLinks || {}).filter(k => data.sourceLinks[k]).sort().map(k => [k, data.sourceLinks[k]])),
        processes: data.processes,
        folders: data.folders.map(f => ({ folder: f.folder, name: f.name || "", description: f.description || "", cover: f.cover || "" })),
        photos: photos
    }, null, 2) + "\n";
}

// ---------- One photo ----------

export function folderOf(path) {
    const i = String(path).lastIndexOf("/");
    return i < 0 ? "" : path.slice(0, i);
}

export function fileOf(path) {
    return String(path).split("/").pop();
}

// Its details: the catalog's, or else what its name suggests (guessed)
export function photoDetails(path) {
    const listed = catalog && catalog.photos[path];
    if (listed) return Object.assign(Object.fromEntries(DETAIL_FIELDS.map(k => [k, ""])), { tags: [], reviewNote: "" }, listed);
    return Object.assign(guessDetails(path), { guessed: true, unlisted: true });
}

// What a picture of a photo's Then & Now is called: its year (pairYears, set
// in the editor's Then & Now window, else in its file's name: inNames; a Then
// without one has the photo's own year), else Then, Then2, Now. With no year
// set at all, all three are Then, Then2, Now.
export const PAIR_TAGS = ["Then", "Then2", "Now"];
export function pairLabel(path, tag, inNames) {
    const d = photoDetails(path);
    return pairLabelOf(pairYearsOf(d.pairYears, inNames), d.year, tag);
}
// The years in the names, those set in the editor over them
export function pairYearsOf(set, inNames) {
    const out = Object.assign({}, inNames);
    Object.keys(set || {}).forEach(k => { if (set[k]) out[k] = set[k]; });
    return out;
}
export function pairLabelOf(years, photoYear, tag) {
    const y = years || {};
    if (!PAIR_TAGS.some(k => y[k])) return tag;
    return y[tag] || (tag === "Then" && photoYear) || tag;
}

export function photoTitle(path) {
    return photoDetails(path).title || fileOf(path).replace(/\.[^.]+$/, "");
}

// Sources with a copy online, to link to: where it is. Set in the editor (the
// catalog's sourceLinks: a town report's PDF, say), or these built in. How a
// page is found in it depends on the kind of copy:
//   archive.org book: /page/741 for printed page 741, /page/n119 for the 119th
//     scanned page (which also finds unnumbered plates)
//   a PDF (or any other link): #page=5, the PDF's own page number, which can
//     differ from the printed page
export const SOURCE_LINKS = {
    "Noyes book (1899)": "https://archive.org/details/memorialoftownof01noye",
    "Noyes book (1902)": "https://archive.org/details/memorialoftown02noye"
};

// The online copy of a source ("" if none)
export function sourceBase(source) {
    if (!source) return "";
    const own = catalog && catalog.sourceLinks ? catalog.sourceLinks[source] : "";
    return String(own || SOURCE_LINKS[source] || "").trim();
}

export function isArchiveBook(url) {
    return /archive\.org\/details\//i.test(url || "");
}

// The online copy of a photo's source, at its page: its Online page (n119 or
// 741 in an archive.org book, the PDF page in a PDF, or a whole link), else in
// an archive.org book the last number in its Page ("p. 741", "Following p. 80");
// "" when its source has no copy online
export function sourceLink(d) {
    const online = (d.onlinePage || "").trim();
    if (/^https?:\/\//i.test(online)) return online;
    const base = sourceBase(d.source);
    if (!base) return "";
    const at = online.replace(/^.*\/page\//i, "").replace(/^(pdf\s*)?p(age)?\.?\s*/i, "");
    if (isArchiveBook(base)) {
        const page = /^n?\d+$/i.test(at) ? at.toLowerCase() : ((/(\d+)\D*$/.exec(d.page || "") || [])[1] || "");
        return page ? `${base.replace(/\/+$/, "")}/page/${page}` : base;
    }
    // A PDF: its own page numbers, which the printed page doesn't give
    return /^\d+$/.test(at) ? `${base.replace(/#.*$/, "")}#page=${at}` : base;
}

// A page as readers see it: "p. 42" for page 42 (as saved), else as written ("Following p. 80")
export function pageLabel(page) {
    const p = String(page || "").trim();
    return /^\d+$/.test(p) ? "p. " + p : p;
}

// "Randall book (1999), p. 42" / "Hampstead Historical Museum, courtesy of Jane Smith"
export function creditLine(d) {
    return creditParts(d).map(x => x.text || x).join("");
}
// The same in parts, its source and page as { text, href } when it's online
function creditParts(d) {
    const source = [d.source, pageLabel(d.page)].filter(Boolean).join(", ");
    const href = source && sourceLink(d);
    const linked = href ? { text: source, href: href, title: "Open the source online at this page (in a new tab)" } : source;
    if (source && d.contributor) return [linked, `, courtesy of ${d.contributor}`];
    if (d.contributor) return [`Courtesy of ${d.contributor}`];
    return source ? [linked] : [];
}

// The line under a photo's title: year · type · publisher · photographer · credit
export function detailsLine(d) {
    return detailsParts(d).map(x => x.text || x).join("");
}
// The same in parts, for the gallery: text, and { text, href } for a link
export function detailsParts(d) {
    const out = [];
    [d.year, d.type, d.address && "Today: " + d.address, d.publisher && "Pub. " + d.publisher, d.photographer && "Photo by " + d.photographer]
        .filter(Boolean).forEach(t => out.push(out.length ? " · " + t : t));
    const credit = creditParts(d);
    if (credit.length && out.length) out.push(" · ");
    return out.concat(credit);
}

// The photos a set of files holds (without Then & Now halves)
export function catalogPhotos(paths) {
    return paths.filter(p => !isPairPhoto(p));
}

// ---------- Folders ----------

const FOLDER_NAMES = { EastMain: "East Hampstead", Central: "Central Street", Emerson: "Emerson Avenue", OldMeetingHouse: "Old Meetinghouse" };

export function folderInfo(folder) {
    const listed = catalog && catalog.folders.find(f => f.folder === folder);
    return Object.assign({ folder: folder, name: "", description: "", cover: "" }, listed || {}, { name: (listed && listed.name) || guessFolderName(folder) });
}

export function guessFolderName(folder) {
    if (!folder) return "Other photos";
    if (FOLDER_NAMES[folder]) return FOLDER_NAMES[folder];
    return words(folder.replace(/-/g, " & "));
}

// Folders in their order: the catalog's first, then any others by name
export function orderedFolders(folders) {
    const order = catalog ? catalog.folders.map(f => f.folder) : [];
    return folders.slice().sort(function (a, b) {
        const ia = order.indexOf(a), ib = order.indexOf(b);
        if (ia >= 0 || ib >= 0) return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib);
        return guessFolderName(a).localeCompare(guessFolderName(b));
    });
}

// ---------- Years ----------

// { from, to } for a year's text, or null: 1906, c. 1906, 1920s, 1909-1910,
// 1909-10, before 1899, after 1950, 6/8/1906, 1906-06-08
export function yearSpan(text) {
    const t = String(text == null ? "" : text).trim().toLowerCase();
    if (!t) return null;
    let m;
    if ((m = /^(?:c\.?|ca\.?|circa|about)\s*(\d{4})s?$/.exec(t))) { const y = +m[1]; return { from: y - 5, to: y + 5, about: y }; }
    if ((m = /^(\d{3})0s$/.exec(t))) { const y = +m[1] * 10; return { from: y, to: y + 9 }; }
    if ((m = /^(\d{4})\s*[-–]\s*(\d{2,4})$/.exec(t)) && !/^\d{4}-\d{2}-\d{2}$/.test(t)) {
        const a = +m[1];
        let b = +m[2];
        if (m[2].length === 2) b = Math.floor(a / 100) * 100 + b;
        return b >= a ? { from: a, to: b } : null;
    }
    if ((m = /^(?:before|by)\s*(\d{4})$/.exec(t))) return { from: null, to: +m[1], before: true };
    if ((m = /^after\s*(\d{4})$/.exec(t))) return { from: +m[1], to: null, after: true };
    if ((m = /^(?:\d{1,2}\/(?:\d{1,2}\/)?)?(\d{4})$/.exec(t))) return { from: +m[1], to: +m[1] };
    if ((m = /^(\d{4})-\d{2}(?:-\d{2})?$/.exec(t))) return { from: +m[1], to: +m[1] };
    return null;
}

// The decade a photo goes under in the browser: "1900s", or "" (undated)
export function decadeOf(text) {
    const s = yearSpan(text);
    if (!s) return "";
    const y = s.about != null ? s.about : s.from != null && s.to != null ? Math.round((s.from + s.to) / 2) : s.to != null ? s.to : s.from;
    return y == null ? "" : Math.floor(y / 10) * 10 + "s";
}

// A number to sort by (undated last)
export function yearSortKey(text) {
    const s = yearSpan(text);
    if (!s) return 99999;
    return s.about != null ? s.about : s.from != null ? s.from : s.to - 0.5;
}

// ---------- Guessing from the file name ----------
//   EastMain203-MorseHouseN1-GeorgeEMorseHoldingHorse-Photo.jpg
//   OldMeetingHouse-1917-RandallBook1999.jpg
//   Library-c1935-3qtView-Colorized-Postcard.jpg

const STREETS = { EastMain: "East Main Street", Main: "Main Street", Central: "Central Street", East: "East Road", Emerson: "Emerson Avenue" };
const SMALL_WORDS = new Set(["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "the", "to", "with"]);

export function words(s) {
    return String(s)
        .replace(/&/g, " & ")
        .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
        .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
        .replace(/([0-9])(?!(?:st|nd|rd|th)\b)([A-Za-z]{2,})/g, "$1 $2")
        .replace(/\b([A-Z]) (?=[A-Z][a-z])/g, "$1. ")
        .replace(/\s+/g, " ")
        .trim();
}

function titleCase(s) {
    return s.split(" ").map((w, i) => i && SMALL_WORDS.has(w.toLowerCase()) ? w.toLowerCase() : w).join(" ")
        .replace(/\b[Ff]rom (East|West|North|South)\b/g, (m, d) => "from the " + d.toLowerCase())
        .replace(/\bLooking (East|West|North|South)\b/g, (m, d) => "looking " + d.toLowerCase())
        .replace(/\bMeeting House\b/g, "Meetinghouse");
}

export function guessDetails(path) {
    const folder = folderOf(path);
    const stem = fileOf(path).replace(/\.[^.]+$/, "");
    const d = { title: "", address: "", year: "", type: "", source: "", publisher: "", page: "", contributor: "", description: "", tags: [] };
    const tokens = stem.split("-");
    const parts = [];
    let address = "";
    let m;
    let lastName = null;   // The part just before (a name, maybe the contributor)
    let noyes = "";        // A Noyes book's year

    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (!t) continue;
        // A whole date: 1906-06-08
        if (/^(1[6-9]|20)\d\d$/.test(t) && /^\d\d$/.test(tokens[i + 1] || "") && /^\d\d$/.test(tokens[i + 2] || "")) {
            d.year = `${+tokens[i + 1]}/${+tokens[i + 2]}/${t}`;
            i += 2;
            continue;
        }
        // A range: 1909-10
        if (/^(1[6-9]|20)\d\d$/.test(t) && /^\d\d$/.test(tokens[i + 1] || "")) {
            d.year = `${t}-${t.slice(0, 2)}${tokens[i + 1]}`;
            i += 1;
            continue;
        }
        if (/^(1[6-9]\d\d|20[0-2]\d)$/.test(t)) { d.year = t; continue; }
        if ((m = /^(1[6-9]\d)0s$/.exec(t))) { d.year = t; continue; }
        if ((m = /^c(\d{4})$/i.exec(t))) { d.year = "c. " + m[1]; continue; }
        if (/^post-?cards?$/i.test(t)) { d.type = "Postcard"; continue; }
        if (/^photos?$/i.test(t)) { d.type = "Photograph"; continue; }
        if (/^colou?rized$/i.test(t)) { d.tags.push("Colorized"); continue; }
        if (/^color$/i.test(t)) { d.tags.push("Color"); continue; }
        if (/^bluetint$/i.test(t)) { d.tags.push("Blue tint"); continue; }
        if (/^facebook$/i.test(t)) { d.source = "Facebook"; continue; }
        // Someone's photo, from Facebook or AI enhanced: JulianMalcolm-FacebookPhoto,
        // RichardNoel-AIEnhancedPhoto (the name before it is the contributor)
        if ((m = /^(Facebook|AIEnhanced)Photo$/i.exec(t))) {
            d.type = "Photograph";
            if (/^facebook$/i.test(m[1])) d.source = "Facebook"; else d.tags.push("AI enhanced");
            if (lastName && parts[parts.length - 1] === lastName.text) { parts.pop(); d.contributor = lastName.text; }
            continue;
        }
        if (/^derrynews$/i.test(t)) { d.source = "Derry News"; d.type = "Newspaper clipping"; continue; }
        if (/^RandallPhotoCollection$/i.test(t)) { d.contributor = "Randall Photo Collection"; continue; }
        if (/^InezWilsonPostcardCollection$/i.test(t)) {
            d.source = "Hampstead Historical Museum"; d.contributor = "Inez Wilson collection"; d.type = d.type || "Postcard"; continue;
        }
        // From a book: a Book Scan (Noyes's books: the year of the book, as their pictures are dated by it)
        if ((m = /^RandallBook(\d{4})$/i.exec(t))) { d.source = `Randall book (${m[1]})`; d.type = "Book Scan"; d.publisher = "Maurice I. Randall"; continue; }
        if ((m = /^NoyesBook(\d{4})$/i.exec(t))) { d.source = `Noyes book (${m[1]})`; d.type = "Book Scan"; d.publisher = "Harriette E. Noyes"; noyes = m[1]; continue; }
        if ((m = /^ImagesOfAmerica(\d*)$/i.exec(t))) { d.source = "Images of America Collection"; if (m[1]) d.itemNo = m[1]; continue; }   // Its collection ID (not a page): the book's own photos get their source and page by hand
        if ((m = /^(\d+)(?:st|nd|rd|th)(Booklet|Celebration)(\d{4})$/i.exec(t))) {
            d.source = `${m[1]}th Anniversary Booklet (${m[3]})`; if (/booklet/i.test(m[2])) d.type = "Book Scan"; continue;
        }
        if ((m = /^TownReport(\d{4})$/i.exec(t))) { d.source = `Town Report (${m[1]})`; d.type = "Book Scan"; continue; }
        if ((m = /^([A-Z][a-z]+[A-Z][a-z]+)Photo$/.exec(t))) { d.contributor = words(m[1]); d.type = "Photograph"; continue; }
        // The first part can be an address: EastMain203, Central118, 66Main
        if (!parts.length && !address) {
            if ((m = /^([A-Za-z]+?)(\d{1,3})$/.exec(t)) && STREETS[m[1]]) { address = `${m[2]} ${STREETS[m[1]]}`; continue; }
            if ((m = /^(\d{1,3})([A-Za-z]+)$/.exec(t)) && STREETS[m[2]]) { address = `${m[1]} ${STREETS[m[2]]}`; continue; }
            if (STREETS[t] && tokens.length > 1) { address = STREETS[t]; continue; }
        }
        // A year on the end of a name: HotelWinthrop1935, HighSchool1880
        let text = t;
        if ((m = /^(.*[a-z])((?:1[6-9]|20)\d\d)$/.exec(text))) { text = m[1]; if (!d.year) d.year = m[2]; }
        text = text.replace(/^3q(?:tr?|rt)s?(\d?)$/i, "ThreeQuarterView$1");   // 3qrts1, 3qtr
        text = text.replace(/^3qtr?View/i, "ThreeQuarterView");
        text = text.replace(/ThreeQuarterView/, "Three-QuarterView");
        // A number told apart from its twin: UnionChurch1
        text = text.replace(/([a-z])\d$/, "$1");
        const w = titleCase(words(text)).replace(/\bMc ([A-Z])/g, "Mc$1");   // McKenney
        if (w) parts.push(w);
        lastName = w ? { text: w } : null;
    }

    if (noyes) d.year = noyes;
    if (folder === "Portraits" && !d.type) d.type = "Portrait";
    // The address goes in its own field (Today's address), not the title
    d.address = address;
    let title = parts.join(" – ");
    if (!title) title = guessFolderName(folder);
    d.title = title.charAt(0).toUpperCase() + title.slice(1);
    return d;
}

// ---------- Searching ----------

// The text a photo is found by
export function searchText(path) {
    const d = photoDetails(path);
    return [d.title, d.address, d.year, d.type, d.source, d.page, d.contributor, d.publisher, d.photographer, d.process, d.cardNo, d.itemNo && "ID " + d.itemNo,
            d.printedText, d.handwritten, d.dateNotes, d.description, (d.tags || []).join(" "),
            folderInfo(folderOf(path)).name, fileOf(path)].join(" ").toLowerCase();
}

// Whether a photo matches the words typed (all of them, anywhere)
export function photoMatches(path, query) {
    const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const text = searchText(path);
    return words.every(w => text.includes(w));
}
