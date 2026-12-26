// Share button (top left, under the basemap button): makes a link to the view
// on screen, to send to someone. Opening the link shows them the same map:
// position and zoom, basemaps (with Overlay, their order and how solid each
// is), LiDAR, walls, plans, bounds, plan years, the open plan, marker or
// landmark card (and a landmark's history, if it's open)
// and the search. settings.js reads the links; its notes list what's in them.
//
// The button opens a small box with the link, a Copy button, and on phones
// (and other browsers that offer it) a Share… button for the system's share
// sheet. Not on the editor page.
//
// Beside it, the Contribute button (envelope) opens the site's feedback and
// photo form.

import { map } from "./map.js";
import { loadSettings } from "./settings.js";
import { preset, presetName, presetShows } from "./presets.js";
import { basemapsForLink } from "./basemaps.js";
import { chosenPlanId } from "./plans.js";
import { chosenMarkerId } from "./markers.js";
import { chosenLandmarkId, landmarksAvailable } from "./landmarks.js";
import { historyOpenId } from "./history.js";
import { autoClose } from "./utils.js";
import { searchForLink } from "./search.js";
import { openContribute } from "../../assets/contribute/contribute.js";

// The address for the view on screen
export function shareLink() {
    const s = loadSettings();
    const d = preset.defaults;
    const c = map.getCenter();
    const z = Math.round(map.getZoom() * 100) / 100;
    let parts = [
        "v=" + c.lat.toFixed(5) + "," + c.lng.toFixed(5) + "," + z,
        "b=" + basemapsForLink()
    ];
    // Only the rows this page has (presets.js "only")
    const lidar = (s.lidar || d.lidar || "OFF").toLowerCase();
    if (presetShows("lidar")) parts.push("l=" + (lidar === "off" ? "off" :
        [lidar, Math.round(s.opacity ?? d.opacity ?? 80), s.blend || d.blend || "normal"].join(",")));
    if (presetShows("walls")) parts.push("w=" + (s.walls || d.walls || "OFF").toLowerCase());
    if (presetShows("plans")) parts.push("p=" + (s.plans || d.plans || "OFF").toLowerCase());
    const markers = (s.markers || d.markers || "ALL").toUpperCase();
    if (presetShows("markers")) parts.push("m=" + (markers === "ON" ? "all" : markers.toLowerCase()));
    const parcels = (s.parcels || d.parcels || "OFF").toLowerCase();
    if (parcels !== "off" && presetShows("parcels")) parts.push("t=" + parcels);
    if (landmarksAvailable) parts.push("k=" + (s.landmarks || d.landmarks || "ALL").toLowerCase());
    if (Array.isArray(s.planYears) && s.planYears.length === 2) parts.push("y=" + s.planYears.join("-"));
    const plan = chosenPlanId(), marker = chosenMarkerId(), landmark = chosenLandmarkId();
    if (plan !== null) parts.push("s=plan-" + plan);
    else if (marker !== null) parts.push("s=marker-" + marker);
    else if (landmark !== null && landmark !== undefined) parts.push("s=landmark-" + landmark);
    const history = historyOpenId();
    if (history !== null) {
        if (landmark === null || landmark === undefined || landmark !== history || plan !== null || marker !== null) {
            parts = parts.filter(part => !/^s=/.test(part));
            parts.push("s=landmark-" + history);
        }
        parts.push("h=1");   // Its history open too
    }
    const search = searchForLink();
    if (search) parts.push("q=" + encodeURIComponent(search.q) + "&qm=" + search.mode);
    return location.origin + location.pathname + "?" + parts.join("&");
}

const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" ' +
    'd="M18 16.1c-.8 0-1.5.3-2 .8l-7.1-4.2c.1-.2.1-.5.1-.7s0-.5-.1-.7L16 7.2c.5.5 1.2.8 2 .8 1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3' +
    'c0 .2 0 .5.1.7L8 9.8C7.5 9.3 6.8 9 6 9c-1.7 0-3 1.3-3 3s1.3 3 3 3c.8 0 1.5-.3 2-.8l7.1 4.2c-.1.2-.1.4-.1.6 0 1.6 1.3 2.9 2.9 2.9' +
    's2.9-1.3 2.9-2.9-1.3-2.9-2.8-2.9z"/></svg>';

const ShareControl = L.Control.extend({
    options: { position: "topleft" },

    onAdd: function () {
        const bar = L.DomUtil.create("div", "leaflet-bar leaflet-control share-control");
        const button = L.DomUtil.create("a", "share-button", bar);
        button.href = "#";
        button.title = "Share this view";
        button.setAttribute("role", "button");
        button.setAttribute("aria-label", "Share this view");
        button.innerHTML = SHARE_ICON;

        const box = this._box = L.DomUtil.create("div", "share-box", bar);
        box.hidden = true;
        box.innerHTML = `
            <div class="share-title">Link to this view</div>
            <input type="text" class="share-url" readonly aria-label="Link to this view">
            <div class="share-buttons">
                <button type="button" data-share="copy">Copy link</button>
                ${navigator.share ? '<button type="button" data-share="system">Share…</button>' : ""}
            </div>
            <div class="share-note" role="status" aria-live="polite"></div>`;
        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.disableScrollPropagation(bar);

        L.DomEvent.on(button, "click", e => {
            L.DomEvent.preventDefault(e);
            if (box.hidden) this.open(); else this.close();
        });
        box.addEventListener("click", e => {
            const btn = e.target.closest("[data-share]");
            if (btn) this[btn.dataset.share === "copy" ? "copy" : "system"]();
        });
        box.querySelector(".share-url").addEventListener("focus", e => e.target.select());
        return bar;
    },

    open: function () {
        // Over the button, as wide as fits on the screen; above the phone gear too
        const left = this.getContainer().getBoundingClientRect().left;
        this._box.style.width = Math.max(200, Math.min(340, innerWidth - left - 10)) + "px";
        document.body.classList.add("share-open");
        const input = this._box.querySelector(".share-url");
        input.value = shareLink();
        this._box.querySelector(".share-note").textContent = "";
        this._box.hidden = false;
        // Selected, ready to copy (not on touch screens, where it'd bring up the keyboard)
        if (window.matchMedia("(hover: hover)").matches) { input.focus(); input.select(); }
        restartTimer();
    },

    close: function () {
        this._box.hidden = true;
        document.body.classList.remove("share-open");
    },

    copy: async function () {
        const input = this._box.querySelector(".share-url");
        const note = this._box.querySelector(".share-note");
        try {
            await navigator.clipboard.writeText(input.value);
            note.textContent = "Copied: paste it into an email or message.";
        } catch (err) {
            input.focus();
            input.select();
            try { document.execCommand("copy"); note.textContent = "Copied: paste it into an email or message."; }
            catch (err2) { note.textContent = "Select the link above and copy it."; }
        }
    },

    system: async function () {
        try {
            await navigator.share({ title: document.title, url: this._box.querySelector(".share-url").value });
            this.close();
        } catch (err) { /* Cancelled */ }
    }
});

// Contribute button (to the right of Share): opens the site's feedback and
// photo form (assets/contribute/contribute.js), with this view's link, so we
// can tell what they were looking at
const CONTRIBUTE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" ' +
    'd="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"/></svg>';

const ContributeControl = L.Control.extend({
    options: { position: "topleft" },
    onAdd: function () {
        const bar = L.DomUtil.create("div", "leaflet-bar leaflet-control share-control contribute-control");
        const button = L.DomUtil.create("a", "share-button", bar);
        button.href = "#";
        button.title = "Send feedback or share a photo";
        button.setAttribute("role", "button");
        button.setAttribute("aria-label", "Send feedback or share a photo");
        button.innerHTML = CONTRIBUTE_ICON;
        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.on(button, "click", e => {
            L.DomEvent.preventDefault(e);
            if (shareControl) shareControl.close();
            openContribute({ page: shareLink() });
        });
        return bar;
    }
});

let restartTimer = function () {};
let shareControl = null;

// Open the share box (a landmark's history has its own Share button: history.js)
export function openShare() {
    if (shareControl) shareControl.open();
}

if (presetName !== "edit") {
    const control = new ShareControl().addTo(map);
    shareControl = control;
    const bar = control.getContainer();
    // Closes like the other panels: a tap elsewhere, or a pause (utils.js)
    restartTimer = autoClose([bar], () => control.close(), () => !control._box.hidden);
    // The view changed: the box's link is out of date, so it closes
    map.on("movestart baselayerchange", () => { if (!control._box.hidden) control.close(); });

    // The button sits to the right of the basemap button (share.css), not under
    // it, where it was easy to hit by mistake. The LiDAR slider beside the
    // panel starts after it (panel.css uses --top-left-right).
    // Same size as the basemap button, and level with it.
    // The Contribute button goes to the right of Share, the same way
    const contribute = new ContributeControl().addTo(map).getContainer();
    const placeBeside = function () {
        const basemaps = document.querySelector(".basemap-control");
        if (!basemaps || basemaps.classList.contains("leaflet-control-layers-expanded")) return;   // Measured closed
        const corner = bar.parentElement.getBoundingClientRect();
        const t = basemaps.getBoundingClientRect();
        if (!t.width) return;
        [bar, contribute].forEach(function (b, i) {
            b.style.left = Math.round(t.right - corner.left + 10 + i * (t.width + 10)) + "px";
            b.style.top = Math.round(t.top - corner.top) + "px";
            b.style.width = Math.round(t.width) + "px";
            b.style.height = Math.round(t.height) + "px";
        });
        let right = t.right + 20 + 2 * t.width;
        // Desktop: the search button next, to the right of Contribute (search.js puts it in this corner)
        const search = document.querySelector(".search-control.top-left");
        if (search) {
            search.style.left = Math.round(right - corner.left + 10) + "px";
            search.style.top = Math.round(t.top - corner.top) + "px";
            search.style.setProperty("--top-button-size", Math.round(t.height) + "px");
            if (!search.hidden && !search.classList.contains("browse-hidden")) right += 10 + Math.round(t.height);
        }
        document.documentElement.style.setProperty("--top-left-right", Math.round(right) + "px");
    };
    placeBeside();
    window.addEventListener("resize", placeBeside);
    document.querySelector(".basemap-control").addEventListener("mouseleave", () => requestAnimationFrame(placeBeside));
    new ResizeObserver(() => requestAnimationFrame(placeBeside)).observe(document.querySelector(".basemap-control"));
    // The search button comes and goes (only when something searchable is on), and moves on resizing
    const searchPlaced = () => {
        requestAnimationFrame(placeBeside);
        const search = document.querySelector(".search-control.top-left");
        if (search && !search.dataset.watched) {
            search.dataset.watched = "1";
            new MutationObserver(() => requestAnimationFrame(placeBeside)).observe(search, { attributes: true, attributeFilter: ["hidden", "class"] });
        }
    };
    window.addEventListener("searchplaced", searchPlaced);
    searchPlaced();   // In case it was placed already
}
