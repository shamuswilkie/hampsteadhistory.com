// GPS accuracy: while "show me where I am" is on (the locate button, map.js),
// the lower-left corner shows how accurate each position is, as the device
// reports it:
//
//   Δh 1.42 cm   Δv 2.87 cm
//
// Δh is the horizontal accuracy and Δv the vertical, in centimetres to two
// places (the browser's coords.accuracy and coords.altitudeAccuracy, both
// given in metres). With a survey-grade receiver feeding the phone through
// mock locations, these are the receiver's own figures. Δv shows "—" when the
// device gives no vertical accuracy (many phones don't, without altitude).
//
// It sits in line with the lowest bottom-right buttons (bottomButtonsRow), as
// the loading notice does; the loading notice moves up above it meanwhile
// (loading.js, gpsBadgeSpace).

import { map, bottomButtonsRow } from "./map.js";

const badge = document.createElement("div");
badge.className = "gps-accuracy";
badge.hidden = true;
badge.setAttribute("aria-live", "polite");
badge.innerHTML = `<span class="gps-h"></span><span class="gps-v"></span>`;
document.body.appendChild(badge);
const hText = badge.querySelector(".gps-h");
const vText = badge.querySelector(".gps-v");

const cm = metres => Number.isFinite(metres) ? (metres * 100).toFixed(2) + " cm" : "—";

let staleTimer = null;
map.on("locationfound", function (e) {
    hText.textContent = "Δh " + cm(e.accuracy);
    vText.textContent = "Δv " + cm(e.altitudeAccuracy);
    badge.title = "GPS accuracy: horizontal " + cm(e.accuracy) + ", vertical " + cm(e.altitudeAccuracy);
    badge.classList.remove("stale");
    const was = badge.hidden;
    badge.hidden = false;
    place();
    if (was) window.dispatchEvent(new Event("gpsbadgechange"));
    // No new position for a while: the figures grey out (they're old)
    clearTimeout(staleTimer);
    staleTimer = setTimeout(() => badge.classList.add("stale"), 10000);
});

function hide() {
    clearTimeout(staleTimer);
    if (badge.hidden) return;
    badge.hidden = true;
    window.dispatchEvent(new Event("gpsbadgechange"));
}
map.on("locatedeactivate", hide);   // The locate button turned off (leaflet.locatecontrol)

function place() {
    const row = bottomButtonsRow();
    if (!row) return;
    badge.style.bottom = Math.round(window.innerHeight - row.bottom) + "px";
    badge.style.height = Math.round(row.bottom - row.top) + "px";
    // Not enough room beside the buttons (a phone held upright): Δh over Δv
    badge.classList.remove("stacked");
    if (badge.offsetWidth > row.left - 10 - 8) badge.classList.add("stacked");
}
window.addEventListener("resize", function () { if (!badge.hidden) place(); });

// How far above its usual place the loading notice goes while this shows (px)
export function gpsBadgeSpace() {
    return badge.hidden ? 0 : badge.offsetHeight + 6;
}
