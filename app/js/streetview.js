// Google Street View from a photo location (camera): in the gallery as one
// more picture (photospots.js), and in the editor's corner while a camera is
// being placed (edit.js).
//
// It's Google's Maps Embed API: a Street View panorama in an <iframe>, no
// script of Google's in our pages. It's free with no usage limit, but needs an
// API key. Until STREET_VIEW_KEY is set, the site shows no Street View and the
// editor's corner says it needs one.
//
// Making the key (once): in the Google Cloud console (console.cloud.google.com),
// make a project, turn on the "Maps Embed API", then Credentials > Create
// credentials > API key. Restrict it: Application restrictions "Websites", with
// the site's addresses (hampsteadhistory.com/*, *.hampsteadhistory.com/*,
// shamuswilkie.github.io/*, rawcdn.githack.com/*); API restrictions: only the
// Maps Embed API. A key restricted like that is safe to have in the page, where
// anyone can read it (as with the map tiles' keys).

export const STREET_VIEW_KEY = "AIzaSyC7UTbo20u3NSa8ekcOB0-H_JTJ2PPc7QU";

export const streetViewOn = Boolean(STREET_VIEW_KEY);

const round = n => Math.round(n * 1e6) / 1e6;

// The panorama nearest the spot (or the one named by `pano`), facing `heading`
// (degrees clockwise from north)
export function streetViewEmbedUrl(lat, lng, heading, pano) {
    const h = ((Math.round(Number(heading) || 0) % 360) + 360) % 360;
    return "https://www.google.com/maps/embed/v1/streetview?key=" + encodeURIComponent(STREET_VIEW_KEY) +
        (pano ? "&pano=" + encodeURIComponent(pano) : `&location=${round(lat)},${round(lng)}`) +
        `&heading=${h}&pitch=0&fov=80`;
}

// Whether Google has Street View near a spot (within 50 m): its metadata
// service, which is free. A promise of { ok: true, pano, date ("2026-09") }, or
// { ok: false } where there's none; if Google can't be asked, { ok: true }
// (show it, as before). Remembered per spot while the page is open.
const lookups = new Map();
export function streetViewAt(lat, lng) {
    if (!streetViewOn) return Promise.resolve({ ok: false });
    const at = `${round(lat)},${round(lng)}`;
    if (!lookups.has(at)) {
        const url = `https://maps.googleapis.com/maps/api/streetview/metadata?location=${at}&key=` + encodeURIComponent(STREET_VIEW_KEY);
        const asked = Promise.race([
            fetch(url).then(r => r.json()).then(function (d) {
                if (d.status === "OK") return { ok: true, pano: d.pano_id, date: d.date };
                if (d.status === "ZERO_RESULTS" || d.status === "NOT_FOUND") return { ok: false };
                return { ok: true };   // Over a limit, or refused: as before
            }),
            new Promise(resolve => setTimeout(() => resolve({ ok: true, unsure: true }), 2500))
        ]).catch(() => ({ ok: true }));
        lookups.set(at, asked);
        asked.then(r => { if (r.unsure) lookups.delete(at); });   // Slow this time: ask again next time
    }
    return lookups.get(at);
}

// "2026-09" as "September 2026"
export function streetViewDate(date) {
    const m = /^(\d{4})-(\d{2})/.exec(date || "");
    if (!m) return "";
    return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

// A still picture of the same view, for the gallery's tile: Google's Street
// View Static API (turned on for the key separately; 10,000 a month free, then
// charged). With return_error_code, a spot with no imagery fails to load, and
// the tile falls back to the stand-in picture (as it does until that API is on).
export function streetViewStaticUrl(lat, lng, heading) {
    const h = ((Math.round(Number(heading) || 0) % 360) + 360) % 360;
    return `https://maps.googleapis.com/maps/api/streetview?size=640x480&location=${round(lat)},${round(lng)}` +
        `&heading=${h}&pitch=0&fov=80&source=outdoor&return_error_code=true&key=` + encodeURIComponent(STREET_VIEW_KEY);
}

// The same in Google Maps itself (a new tab; needs no key)
export function streetViewMapsUrl(lat, lng, heading) {
    const h = ((Math.round(Number(heading) || 0) % 360) + 360) % 360;
    return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${round(lat)},${round(lng)}&heading=${h}&pitch=0`;
}

const PICTURE = new URL("../../assets/gallery/streetview.svg", import.meta.url).href;

// The gallery's item for it (gallery.js shows item.embed in place of a picture);
// `found` is what streetViewAt found there (its panorama and date)
export function streetViewGalleryItem(lat, lng, heading, found) {
    const when = found && streetViewDate(found.date);
    return {
        src: PICTURE, thumb: streetViewStaticUrl(lat, lng, heading), thumbFallback: PICTURE, width: 4, height: 3,
        caption: when ? `Google Street View, ${when}` : "Google Street View today",
        original: streetViewMapsUrl(lat, lng, heading),
        originalTitle: "Open it in Google Maps, in a new tab",
        embed: { url: streetViewEmbedUrl(lat, lng, heading, found && found.pano), title: "Google Street View" },
        badge: "Google Street View"
    };
}
