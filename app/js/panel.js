// The map's control panel: LiDAR opacity slider, LiDAR / Blend / Bounds / Walls /
// NH Walls (editor) / Plans / Parcels / Landmarks (main map) buttons,
// the walls legend, the gear button that shows them on phones, and moving the
// map buttons out of the panel's way.
// The panel lives in index.html (#controls-stack), outside the map, so it's set
// up directly rather than as a Leaflet control. The features it controls are in
// lidar.js and walls.js.

import { startLidar, startBlend, startOpacity, setLidar, setBlend, setLidarOpacity, saveLidarOpacity, isMapDark, lidarLayerFor } from "./lidar.js";
import { map } from "./map.js";
import { startWalls, setWalls, legendEntries } from "./walls.js";
import { startPlans, setPlans } from "./plans.js";
import { startMarkers, setMarkers } from "./markers.js";
import { startParcels, setParcels } from "./parcels.js";
import { startLandmarks, setLandmarks, landmarksAvailable } from "./landmarks.js";
import { startPhotoSpots, setPhotoSpots, photoSpotsAvailable } from "./photospots.js";
import { startNhWalls, setNhWalls, nhWallsAvailable } from "./nhwalls.js";
import { autoClose } from "./utils.js";
import { serverDown, storedShare } from "./loading.js";
import { preset, presetShows, presetOmits } from "./presets.js";

const slider = document.getElementById("slider");
const toolsPanel = document.getElementById("map-tools");
let legendEl, blendRow;

// LiDAR opacity slider (0-100). Lies flat beside the panel, or stands upright
// under it on narrow screens (same test as the CSS in app/css/panel.css);
// it's rebuilt, keeping its value, when the screen turns.
const narrowScreen = window.matchMedia("(max-width: 600px)");
let keepSettingsOpen = function () {}; // Set up by setupSettingsToggle()

function buildSlider(start) {
    const upright = narrowScreen.matches;
    noUiSlider.create(slider, {
        range: { min: [0], max: [100] },
        orientation: upright ? "vertical" : "horizontal",
        direction: upright ? "rtl" : "ltr",   // Upright: 100 at the top
        start: [start],
        step: 1,
        connect: [true, false],
        tooltips: { to: v => Math.round(v) + "%" }   // Shown as bold colored text (base.css)
    });

    // Update the LiDAR opacity live as the slider moves
    slider.noUiSlider.on("update", function (values) {
        setLidarOpacity(parseFloat(values[0]));
    });

    // Remember the opacity once the user lets go of the slider
    slider.noUiSlider.on("change", saveLidarOpacity);

    // A long drag still counts as using the controls
    slider.noUiSlider.on("slide", function () { keepSettingsOpen(); });
}

// The value's text: dark on light maps, light on dark ones (like the plans' year slider)
function updateSliderContrast() {
    slider.classList.toggle("on-dark", isMapDark());
}

function setupSlider() {
    buildSlider(startOpacity);
    map.on("baselayerchange lidarchange", updateSliderContrast);
    updateSliderContrast();
    narrowScreen.addEventListener("change", function () {
        const value = slider.noUiSlider.get();
        slider.noUiSlider.destroy();
        buildSlider(value);
    });
}

// Legend rows: three sample stones and a label for each wall status
function legendHtml() {
    return legendEntries.map(item => {
        const c = (item.color || "").trim().toLowerCase();
        const defaultBorder = (c === "#000000" || c === "black") ? "#FFFFFF" : "#111111";
        const borderColor = item.outline ?? defaultBorder;
        const dot = `<span class="legend-dot" style="background-color: ${item.color}; border-color: ${borderColor};"></span>`;

        return `
            <div class="legend-item">
                <span class="legend-swatch" style="opacity: ${item.opacity ?? 1};">${dot}${dot}${dot}</span>
                <span>${item.label}</span>
            </div>
        `;
    }).join("");
}

// Highlight the chosen button in a row
function markActive(group, val) {
    toolsPanel.querySelectorAll(`.control-row[data-group="${group}"] button`).forEach(function (b) {
        b.classList.toggle("active", b.getAttribute("data-val") === val);
    });
}

// Button handlers: change the feature, then update the panel to match

function chooseLidar(val) {
    setLidar(val);
    // The slider and Blend row only show while LiDAR is on
    const on = (val !== "OFF");
    slider.style.display = on ? "" : "none";
    blendRow.style.display = on ? "" : "none";
    markActive("lidar", val);
}

function chooseBlend(val) {
    setBlend(val);
    markActive("blend", val);
}

function chooseWalls(val) {
    setWalls(val);
    legendEl.classList.toggle("visible", val === "COLOR");
    markActive("walls", val);
}

function choosePlans(val) {
    setPlans(val);
    markActive("plans", val);
}

function chooseParcels(val) {
    setParcels(val);
    markActive("parcels", val);
}

function chooseNhWalls(val) {
    setNhWalls(val);
    markActive("nhwalls", val);
}

function chooseLandmarks(val) {
    setLandmarks(val);
    markActive("landmarks", val);
}

function choosePhotoSpots(val) {
    setPhotoSpots(val);
    markActive("photos", val);
}

function chooseMarkers(val) {
    setMarkers(val);
    markActive("markers", val === "ON" ? "ALL" : val);
}

// LiDAR / Blend / Walls buttons and the legend
function setupToolsPanel() {
    toolsPanel.innerHTML = `
        <div class="control-row" data-group="lidar">
            <span class="control-label">LiDAR:</span>
            <span class="lidar-directions">
                <button type="button" data-val="NW" title="Lit from the northwest">NW</button>
                <button type="button" data-val="NE" title="Lit from the northeast">NE</button>
                <button type="button" data-val="MULTI" title="Lit from several directions at once">Multi</button>
            </span>
            <button type="button" data-val="OFF">Off</button>
        </div>
        <div class="control-row" data-group="blend">
            <span class="control-label">Blend:</span>
            <button type="button" data-val="normal" title="Plain transparency">Normal</button>
            <button type="button" data-val="multiply" title="Darkens the basemap where the hillshade is dark">Multiply</button>
            <button type="button" data-val="soft-light" title="Adds relief while keeping the basemap's colors">Soft</button>
        </div>
        ${landmarksAvailable ? `<div class="control-row" data-group="landmarks">
            <span class="control-label">Landmarks:</span>
            <button type="button" data-val="ALL" title="Houses, schools, churches, mills, cemeteries, monuments... (gray once gone, by the year slider)">All</button>
            <button type="button" data-val="STANDING" title="Only those still standing in the slider's later year">Standing</button>
            <button type="button" data-val="OFF">Off</button>
        </div>` : ""}
        ${photoSpotsAvailable ? `<div class="control-row" data-group="photos">
            <span class="control-label">Photos:</span>
            <button type="button" data-val="ALL" title="Where photos were taken from, and which way the camera pointed">All</button>
            <button type="button" data-val="THENNOW" title="Only the ones with Then &amp; Now pairs (video cameras)">Then &amp; Now</button>
            <button type="button" data-val="OFF">Off</button>
        </div>` : ""}
        <div class="control-row" data-group="markers">
            <span class="control-label">Bounds:</span>
            <button type="button" data-val="ALL" title="Town line and boundary markers">Markers</button>
            <button type="button" data-val="LINES" title="Just the town line">Lines</button>
            <button type="button" data-val="OFF">Off</button>
        </div>
        <div class="control-row" data-group="walls">
            <span class="control-label">Walls:</span>
            <button type="button" data-val="MONO">Mono</button>
            <button type="button" data-val="COLOR">Color</button>
            <button type="button" data-val="OFF">Off</button>
        </div>
        ${nhWallsAvailable ? `<div class="control-row" data-group="nhwalls">
            <span class="control-label">NH Walls:</span>
            <button type="button" data-val="ON" title="Walls from the NH Stone Wall Mapper (NH GRANIT), anywhere in the state, once zoomed in">On</button>
            <button type="button" data-val="OFF">Off</button>
        </div>` : ""}
        <div class="control-row" data-group="plans">
            <span class="control-label">Plans:</span>
            <span class="lidar-directions plan-sets">
                <button type="button" data-val="ALL">All</button>
                <button type="button" data-val="DEEDS" title="The Registry of Deeds plans">Deeds</button>
                <button type="button" data-val="NHDOT" title="NHDOT's road plans (purple)">NHDOT</button>
            </span>
            <button type="button" data-val="OFF">Off</button>
        </div>
        <div class="control-row" data-group="parcels">
            <span class="control-label">Parcels:</span>
            <button type="button" data-val="ALL" title="Today's tax parcels: Hampstead's, and every town's once you zoom in">All</button>
            <button type="button" data-val="HAMPSTEAD" title="Today's tax parcels in Hampstead">Hampstead</button>
            <button type="button" data-val="OFF">Off</button>
        </div>
        <div class="wall-legend" id="wall-legend">
            <div class="wall-legend-title">Wall Status</div>
            ${legendHtml()}
        </div>
    `;

    legendEl = toolsPanel.querySelector("#wall-legend");
    blendRow = toolsPanel.querySelector('.control-row[data-group="blend"]');

    // A page with only some rows (presets.js "only"): the others go (Blend with LiDAR)
    toolsPanel.querySelectorAll(".control-row").forEach(function (row) {
        const group = row.getAttribute("data-group") === "blend" ? "lidar" : row.getAttribute("data-group");
        if (!presetShows(group)) row.remove();
        else {
            row.querySelectorAll("button[data-val]").forEach(function (btn) {   // presets.js "omit"
                if (presetOmits(group, btn.getAttribute("data-val"))) btn.remove();
            });
            // Left with one choice and Off (e.g. Bounds without Markers): it's just On
            const left = row.querySelectorAll("button[data-val]");
            if (left.length === 2 && left[1].getAttribute("data-val") === "OFF" && left[0].textContent !== left[0].dataset.label) {
                left[0].dataset.label = left[0].textContent;
                left[0].textContent = "On";
            }
        }
    });
    if (!presetShows("walls")) legendEl.remove();

    // A layer whose server isn't answering (loading.js serviceProblem): off,
    // remembering what it was, for when the server is back ("featurerestore",
    // from the note offering to turn it on again)
    const offBy = {};
    const choosers = { lidar: chooseLidar, parcels: chooseParcels, nhwalls: chooseNhWalls };
    const current = group => {
        const b = toolsPanel.querySelector(`.control-row[data-group="${group}"] button.active`);
        return b ? b.getAttribute("data-val") : null;
    };
    map.on("featureoff", function (e) {
        if (!choosers[e.group] || !toolsPanel.querySelector(`[data-group="${e.group}"]`)) return;
        const was = current(e.group);
        if (was && was !== "OFF") offBy[e.group] = was;
        choosers[e.group]("OFF");
    });
    map.on("featurerestore", function (e) {
        (e.groups || []).forEach(function (group) {
            if (offBy[group] && current(group) === "OFF") choosers[group](offBy[group]);   // Unless turned on again meanwhile
            delete offBy[group];
        });
    });

    // While NH GRANIT is down: its rows marked (LiDAR's choices by how much
    // of this view is saved in this browser, as in the basemap list)
    let marksRun = 0;
    async function markServerRows() {
        const run = ++marksRun;
        const isDown = serverDown("NH GRANIT");
        for (const val of ["NW", "NE", "MULTI"]) {
            const b = toolsPanel.querySelector(`.control-row[data-group="lidar"] button[data-val="${val}"]`);
            if (!b) continue;
            let mark = "";
            if (isDown) {
                const share = await storedShare(lidarLayerFor(val));
                if (run !== marksRun) return;
                mark = share >= 0.999 ? "saved" : share > 0 ? "partly" : "down";
            }
            setMark(b, mark);
        }
        ["parcels", "nhwalls"].forEach(function (group) {
            toolsPanel.querySelectorAll(`.control-row[data-group="${group}"] button:not([data-val="OFF"])`).forEach(b => setMark(b, isDown ? "down" : ""));
        });
    }
    const MARK_TITLES = {
        down: "NH GRANIT isn't responding: this can't load right now",
        partly: "NH GRANIT isn't responding: only the parts of this view you've seen before (saved in this browser) will show",
        saved: "NH GRANIT isn't responding, but this view is saved in this browser, so it still shows"
    };
    function setMark(b, mark) {
        ["down", "partly", "saved"].forEach(m => b.classList.toggle("svc-" + m, m === mark));
        if (mark) {
            if (!b.dataset.title) b.dataset.title = b.getAttribute("title") || "";
            b.title = MARK_TITLES[mark];
        } else if (b.dataset.title !== undefined) {
            b.title = b.dataset.title;
            delete b.dataset.title;
        }
    }
    let marksTimer = null;
    const scheduleMarks = () => { clearTimeout(marksTimer); marksTimer = setTimeout(markServerRows, 300); };
    map.on("servicestatus", scheduleMarks);
    map.on("moveend", function () { if (serverDown("NH GRANIT")) scheduleMarks(); });

    toolsPanel.addEventListener("click", function (e) {
        e.stopPropagation();
        const btn = e.target.closest("button");
        if (!btn) return;

        const group = btn.closest(".control-row").getAttribute("data-group");
        const val = btn.getAttribute("data-val");

        if (group === "lidar") chooseLidar(val);
        if (group === "blend") chooseBlend(val);
        if (group === "walls") chooseWalls(val);
        if (group === "plans") choosePlans(val);
        if (group === "markers") chooseMarkers(val);
        if (group === "landmarks") chooseLandmarks(val);
        if (group === "photos") choosePhotoSpots(val);
        if (group === "parcels") chooseParcels(val);
        if (group === "nhwalls") chooseNhWalls(val);
    });
}

// Gear button (phones/small screens only; the CSS hides it on desktop).
// Opens the slider and panel in its place; like the basemap list, they close
// on a tap elsewhere or after a pause (see autoClose in utils.js).
function setupSettingsToggle() {
    const toggleBtn = document.getElementById("settings-toggle");
    const stack = document.getElementById("controls-stack");

    function isOpen() {
        return document.body.classList.contains("settings-open");
    }

    function setOpen(open) {
        document.body.classList.toggle("settings-open", open);
        toggleBtn.setAttribute("aria-expanded", String(open));
        keepSettingsOpen();
    }

    keepSettingsOpen = autoClose([stack, toggleBtn], function () { setOpen(false); }, isOpen);

    toggleBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        setOpen(!isOpen());
    });
}

// Fitting things around the panel in the top-right corner:
//   - the map buttons in the bottom-right corner step left when the panel
//     would cover them (e.g. a phone turned sideways with the legend showing);
//     base.css moves them by --bump
//   - the plans' year slider starts below whatever is in that corner (the
//     panel, or the gear when the panel is closed) and ends above the map
//     buttons in the bottom-right corner (the tour's ? included); plans.css
//     uses --top-right-bottom and --bottom-right-clear
function setupLayoutAroundPanel() {
    const corner = document.querySelector(".leaflet-bottom.leaflet-right");
    const gear = document.getElementById("settings-toggle");

    function update() {
        corner.style.setProperty("--bump", "0px");   // Measure from where they normally sit
        const bars = [...corner.querySelectorAll(".leaflet-bar")].map(b => b.getBoundingClientRect());
        const panel = toolsPanel.getBoundingClientRect();
        const gearBox = gear.getBoundingClientRect();
        const topRightBottom = panel.width ? panel.bottom : gearBox.width ? gearBox.bottom : 10;
        document.documentElement.style.setProperty("--top-right-bottom", Math.round(topRightBottom) + "px");
        if (bars.length) {
            const barsTop = Math.min(...bars.map(r => r.top));
            document.documentElement.style.setProperty("--bottom-right-clear", Math.round(window.innerHeight - barsTop + 12) + "px");
        }
        if (!bars.length || !panel.width) return;     // Panel closed

        const left = Math.min(...bars.map(r => r.left));
        const right = Math.max(...bars.map(r => r.right));
        const top = Math.min(...bars.map(r => r.top));
        const GAP = 10;
        const covers = panel.bottom + GAP > top && panel.left - GAP < right && panel.right > left;
        const shift = right - panel.left + GAP;
        if (covers && left - shift >= 0) corner.style.setProperty("--bump", shift + "px"); // Only if they still fit on screen
    }

    // Runs whenever the panel opens, closes or changes size (legend on/off, screen turned)
    new ResizeObserver(function () { requestAnimationFrame(update); }).observe(toolsPanel);   // After this layout pass
    new ResizeObserver(function () { requestAnimationFrame(update); }).observe(corner);       // A button added there (the tour's ?)
    window.addEventListener("resize", update);
}

// Build the panel and apply the saved choices (or the defaults)
export function setupPanel() {
    setupSlider();
    setupToolsPanel();
    setupSettingsToggle();
    setupLayoutAroundPanel();

    // Rows the page doesn't have: their features stay off
    const start = (group, value) => presetShows(group) ? value : "OFF";
    chooseBlend(startBlend);
    chooseLidar(start("lidar", startLidar));
    chooseWalls(start("walls", startWalls));
    choosePlans(start("plans", startPlans));
    let markers = start("markers", startMarkers);
    if (presetOmits("markers", markers === "ON" ? "ALL" : markers)) markers = preset.defaults.markers;   // A choice this page hasn't
    chooseMarkers(markers);
    chooseParcels(start("parcels", startParcels));
    if (landmarksAvailable) chooseLandmarks(startLandmarks);
    if (photoSpotsAvailable) choosePhotoSpots(startPhotoSpots);
    if (nhWallsAvailable) chooseNhWalls(startNhWalls);
}
