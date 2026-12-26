// Then & Now pairs: extra photos of the same view as one of a feature's
// photos, years apart, named after it with -Then, -Then2 or -Now added, and
// if wanted the picture's year after that (it's then its label):
//
//   OldMeetingHouse/OldMeetingHouse-Front-Postcard.jpg              the photo (in the gallery)
//   OldMeetingHouse/OldMeetingHouse-Front-Postcard-Then-1889.jpg    the old view...
//   OldMeetingHouse/OldMeetingHouse-Front-Postcard-Then2-1920.jpg   ...a later one (optional)...
//   OldMeetingHouse/OldMeetingHouse-Front-Postcard-Now.jpg          ...and the same view today
//
// A Then and at least one more make a set: Then and Now, Then and Then2, or
// all three (Then2, Then3... can go on, oldest first). They sit in the same
// folder as their photo, and should be the same size and lined up (as for a
// GIF). Nothing else needs setting: a photo with them gets Then & Now buttons
// in the gallery (assets/gallery/compare.js), each picture labelled with its
// year (from its name, or the editor's Then & Now window: photocatalog.js
// pairLabel), else Then, Then2, Now. They aren't listed among the feature's
// photos, and the editor leaves such files out of its photo lists. The
// editor's Then & Now dialog (a photo's ◐ button) adds or replaces them, as
// JPEGs, and makes GIFs.

// Name-tag, then a year (1889, 1920s) if given
const PAIR = /^(.*)-(then\d*|now)(?:-(\d{4}s?))?\.(jpe?g|png|webp|tiff?)$/i;

// Is this file part of a Then & Now (rather than a photo of its own)?
export function isPairPhoto(file) {
    return PAIR.test(String(file || ""));
}

// "then2" -> "Then2", "NOW" -> "Now"
function tagOf(t) {
    return t.toLowerCase() === "now" ? "Now" : "Then" + t.slice(4);
}

// Its year, from a name ending in one (…-1889.jpg, … 1920s.png), or ""
export function yearInName(name) {
    const m = /(?:^|[-_ ])(\d{4}s?)$/.exec(String(name || "").split("/").pop().replace(/\.[^.]+$/, ""));
    return m ? m[1] : "";
}

// The Then & Now files among some file names, by their photo's name (less
// its extension): kept for each collection of names while its size is the same
const indexes = new WeakMap();
function namesOf(source) {
    if (source instanceof Set || Array.isArray(source)) return source;
    return Object.keys(source);
}
function indexOf(source) {
    const size = source instanceof Set ? source.size : Array.isArray(source) ? source.length : Object.keys(source).length;
    const kept = indexes.get(source);
    if (kept && kept.size === size) return kept.index;
    const index = new Map();
    for (const name of namesOf(source)) {
        const m = PAIR.exec(name);
        if (!m) continue;
        const list = index.get(m[1]) || [];
        list.push({ tag: tagOf(m[2]), year: m[3] || "", file: name });
        index.set(m[1], list);
    }
    indexes.set(source, { size: size, index: index });
    return index;
}

// A photo's Then & Now, or null: { then, now (null if none), more: [{ tag,
// file }] (Then2...), years: { Then: "1889", ... } (from the names) }.
// sources: the file names there are (the photo index's object, a Set or a list;
// several together)
export function pairFor(file, ...sources) {
    if (!file || isPairPhoto(file)) return null;
    const stem = String(file).replace(/\.[^./]+$/, "");
    const found = {};
    sources.filter(Boolean).forEach(function (source) {
        (indexOf(source).get(stem) || []).forEach(function (e) { if (!found[e.tag]) found[e.tag] = e; });
    });
    if (!found.Then) return null;
    const more = [];
    for (let k = 2; k < 10 && found["Then" + k]; k++) more.push({ tag: "Then" + k, file: found["Then" + k].file });
    if (!found.Now && !more.length) return null;
    const years = {};
    Object.keys(found).forEach(t => { if (found[t].year) years[t] = found[t].year; });
    return { then: found.Then.file, now: found.Now ? found.Now.file : null, more: more, years: years };
}

// The names a new Then & Now's files get (always JPEG); years: a year to
// put in each name ({ then: "1889" })
export function pairNames(file, years) {
    const stem = String(file).replace(/\.[^./]+$/, "");
    const y = w => years && years[w] ? "-" + years[w] : "";
    return { then: `${stem}-Then${y("then")}.jpg`, then2: `${stem}-Then2${y("then2")}.jpg`, now: `${stem}-Now${y("now")}.jpg` };
}

// A photo with a pair, where it's shown small (tooltips, cards, a history's
// lead photo): the pair's Now with its Then fading in and out over it, on the
// gallery's timing (markers.css .pair-fade); with a Then2, Then fades to
// Then2, Then2 to Now and Now back to Then. attrs: the <img>'s other
// attributes (class, size, alt); thumb: the thumbnails rather than the larger copies
export function pairFadeHtml(compare, attrs, thumb) {
    const q = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const now = thumb ? compare.nowThumb : compare.now, then = thumb ? compare.thenThumb : compare.then;
    const then2 = thumb ? compare.then2Thumb : compare.then2;
    return `<span class="pair-fade${then2 ? " pair-fade-3" : ""}"><img src="${q(now)}" ${attrs || ""}>` +
        (then2 ? `<img class="pair-fade-then2" src="${q(then2)}" alt="" draggable="false">` : "") +
        `<img class="pair-fade-then" src="${q(then)}" alt="" draggable="false"></span>`;
}

// A gallery item's compare field for a photo (or nothing): urls(file) gives
// { screen, thumb, width, height } as the layer's photoUrls does; label(tag,
// yearsInNames), what each picture is called ("Then", "Then2", "Now" -> 1889,
// 1920, 2025: photocatalog.js pairLabel). then and now: the first and last
// pictures (Then2 is last when there's no Now); frames (compare.js) when
// there are three or the pictures have years; then2 for the small fades
export function compareFor(file, sources, urls, label) {
    const pair = pairFor(file, ...[].concat(sources));
    if (!pair) return undefined;
    const pics = [{ tag: "Then", file: pair.then }].concat(pair.more).concat(pair.now ? [{ tag: "Now", file: pair.now }] : []);
    pics.forEach(p => { p.u = urls(p.file); p.label = (label && label(p.tag, pair.years)) || pair.years[p.tag] || p.tag; });
    const first = pics[0].u, last = pics[pics.length - 1].u;
    const out = { then: first.screen, now: last.screen, thenThumb: first.thumb, nowThumb: last.thumb,
        width: first.width || last.width, height: first.height || last.height };
    if (pics.length > 2 || pics.some(p => p.label !== p.tag)) out.frames = pics.map(p => ({ src: p.u.screen, label: p.label }));
    if (pics.length > 2) {
        out.then2 = pics[1].u.screen;
        out.then2Thumb = pics[1].u.thumb;
    }
    return out;
}
