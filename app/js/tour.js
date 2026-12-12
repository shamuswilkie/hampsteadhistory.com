// Tours: short walk-throughs that play on the real map. A pointer moves to
// each button or choice and "clicks" it, while a see-through bubble beside it
// explains what is happening. A bar at the bottom has Pause, Next (skip the
// wait) and Stop; Esc stops.
// When a tour stops, the basemaps and the view go back to how they were, unless
// at the end you choose to keep them.
//
// Start one from the ? button (bottom right; a list of the tours) or with a
// link: …/map/?tour=basemaps (?tour=oldmaps, its first name, still works).
// Not on the editor page.
//
// Each tour is a list of steps: { text, run }. run() does the step's actions
// (moving the pointer, clicking) with the helpers below; the caption shows
// while it runs, then stays up long enough to read.

import { map, showWholeTown } from "./map.js";
import { basemapState, setBasemapState, holdBasemapList, basemapControlElement } from "./basemaps.js";
import { presetName } from "./presets.js";
import { smallScreen } from "./utils.js";

// ---------- The tours ----------

const NAVIGATION = "ArcGIS Navigation";
const SATELLITE = "ArcGIS 30cm Satellite (2025)";
const LEAF_OFF = "NH 6in Aerial (2021/2022, leaf off)";
const HURD = "Hurd Hampstead (1892)";
const CHACE = "Chace Hampstead (1857)";
const HSS = "HSS Pin Map (18??)";

const TOURS = {
    basemaps: {
        title: "Basemaps and Overlays",
        // Starts from the Navigation map alone (no Overlay)
        start: { overlay: false, stack: [NAVIGATION], current: NAVIGATION, opacity: {} },
        steps: [
            { text: "This tour shows how to change the main map (the basemap) and how to overlap maps over one another.",
              run: async () => { showWholeTown(); await wait(1200); } },
            { text: "The basemap button, at the top left, opens the list of basemaps.",
              run: async () => { await openList(); await pointAt(basemapInput(NAVIGATION)); } },
            { text: "You're on ArcGIS Navigation, which shows today's roads and place names.",
              run: async () => { await openList(); await pointAt(basemapInput(NAVIGATION).closest("label")); } },
            { text: "You can pick any map from the list to show as the basemap. For instance, ArcGIS 30cm Satellite (2025) is the clearest recent aerial map.",
              run: () => chooseBasemap(SATELLITE) },
            { text: "The aerial maps with the yellow stars are high resolution and taken in spring or fall without leaves, so more of the ground features are visible.",
              run: () => chooseBasemap(LEAF_OFF) },
            { text: "Hurd Hampstead is an atlas image from 1892. Old map images are bent slightly to line up with today's roads.",
              run: () => chooseBasemap(HURD) },
            { text: "Chace Hampstead is taken from a restored 1857 map of Rockingham County that is hanging on the wall at the Hampstead Historical Society Museum.",
              run: () => chooseBasemap(CHACE) },
            { text: "I'll switch back to the Navigation map to demonstrate overlay maps.",
              run: () => chooseBasemap(NAVIGATION) },
            { text: "Tick Overlay basemaps at the top of the panel to show more than one map at once, stacked on top of each other.",
              run: () => clickInput(listInput("[data-overlay]")) },
            { text: "I'll choose to overlay Hurd Hampstead (1892) on top of the current Navigation map.",
              run: () => chooseBasemap(HURD) },
            { text: "Its slider sets how solid it is. Slide left to see through it to the map underneath, right to make it solid.",
              run: async () => {
                  // Held down the whole time, pauses included, so the list
                  // stays hidden below the slider
                  await slide(HURD, 15, true);
                  await wait(1500);
                  await slide(HURD, 90, true);
                  await wait(900);
                  // Still held at the end, so the map shows while the words are
                  // read; let go when the pointer next moves
                  await slide(HURD, 55, true);
              } },
            { text: "Untick to turn a map off again.",
              run: () => untick(HURD) },
            { text: "Next I'll choose to overlay Chace Hampstead (1857).",
              run: () => chooseBasemap(CHACE) },
            { text: "…and untick it to take it off.",
              run: () => untick(CHACE) },
            { text: "The same for the HSS Pin Map, an old hand-drawn map on display at the Hampstead Historical Society Museum.",
              run: () => chooseBasemap(HSS) },
            { text: "…and off again. You can tick several at once to stack them and adjust their transparency. The highest in the list is drawn on top, and its ⠿ handle drags it up or down.",
              run: async () => {
                  await untick(HSS);
                  await wait(1200);
                  // Stack the satellite and the pin map over Navigation, then
                  // drag Navigation above the satellite
                  await chooseBasemap(SATELLITE);
                  await wait(700);
                  await chooseBasemap(HSS);
                  await wait(900);
                  await dragRow(NAVIGATION, SATELLITE);
                  // Off the list, which then closes (as it does when the mouse
                  // leaves it), so the map shows
                  await moveOffPanel();
                  await wait(400);
                  holdBasemapList(false);
                  placeBubble(null);
              } },
            { text: "That's the tour. Use the buttons down here to start over or exit and keep the maps as they are now, or exit and put your maps back to how they were before the tour started.", last: true,
              run: async () => {
                  holdBasemapList(false);
                  const buttons = running.ui.querySelector(".tour-buttons");
                  buttons.classList.add("tour-attention");
                  pointer.classList.add("tour-hidden");   // It would cover the buttons
                  placeBubble(buttons);
              } }
        ]
    }
};

// ---------- Finding things on the page ----------

function basemapButton() {
    return basemapControlElement().querySelector(".leaflet-control-layers-toggle");
}

function listInput(selector) {
    return basemapControlElement().querySelector(".leaflet-control-layers-list " + selector);
}

function basemapInput(name) {
    return listInput(`input[name=basemap][value="${CSS.escape(name)}"]`);
}

function stackRow(name, selector) {
    const row = basemapControlElement().querySelector(`.basemap-stack-row[data-name="${CSS.escape(name)}"]`);
    return row && row.querySelector(selector);
}

// ---------- Acting on the page ----------

function listOpen() {
    return basemapControlElement().classList.contains("leaflet-control-layers-expanded");
}

// Open the basemap list with its button (if it isn't open) and keep it open
async function openList() {
    releaseSlider();   // (a held slider hides most of the list)
    if (listOpen()) { holdBasemapList(true); return; }
    await pointAt(basemapButton());
    await tap();
    holdBasemapList(true);
    await wait(350);
}

// On a phone the open list covers the map: close it for a moment after a
// change, so the map underneath shows (the next step opens it again)
async function showMap() {
    if (!smallScreen.matches) return;
    await wait(700);
    holdBasemapList(false);
    await pointAway();
}

async function chooseBasemap(name) {
    await openList();
    const input = basemapInput(name);
    if (!input) return;
    if (input.checked && input.type === "radio") { await pointAt(input.closest("label") || input); return; }
    const stacking = input.type === "checkbox";
    await clickInput(input);
    if (stacking) {
        // Ticked: it moves up into the stack at the top of the list. Show the
        // stack from the middle of the line under it (so it doesn't look like
        // a click on one of its rows is coming)
        await wait(250);
        const stackEl = basemapControlElement().querySelector(".basemap-stack");
        if (stackEl) {
            await scrollListTo(listInput("[data-overlay]") || stackEl);   // Right to the top
            placeBubble(stackEl);
            const r = stackEl.getBoundingClientRect();
            await moveTo({ x: r.left + r.width / 2, y: r.bottom - 1 });
        }
    }
    await showMap();
}

async function untick(name) {
    await openList();
    await clickInput(stackRow(name, "input[name=basemap]"));
    await showMap();
}

// The list scrolls, so it shows el: slowly enough to see, with the pointer
// on the list showing it's being scrolled (on a phone, dragged like a finger)
async function scrollListTo(el) {
    const list = el.closest(".leaflet-control-layers-list");
    if (!list) return;
    const r = el.getBoundingClientRect();
    let lr = list.getBoundingClientRect();
    if (smallScreen.matches && running) {
        // On a phone the bubble and bar cover the bottom of the list
        const cover = running.ui.querySelector(".tour-bubble").getBoundingClientRect().top - 8;
        if (cover < lr.bottom) lr = { left: lr.left, width: lr.width, top: lr.top, bottom: cover, height: cover - lr.top };
    }
    const margin = 24;
    let goal = list.scrollTop;
    if (r.top < lr.top + margin) goal += r.top - lr.top - margin;
    else if (r.bottom > lr.bottom - margin) goal += r.bottom - lr.bottom + Math.min(margin + 40, lr.height / 3);
    goal = Math.max(0, Math.min(list.scrollHeight - list.clientHeight, goal));
    const from = list.scrollTop, d = goal - from;
    if (Math.abs(d) < 4) return;
    const touch = smallScreen.matches;
    const x = lr.left + lr.width * 0.6;
    const y0 = touch ? lr.top + lr.height / 2 + Math.sign(d) * Math.min(90, lr.height / 4) : lr.top + lr.height / 2;
    await moveTo({ x: x, y: y0 });
    pointer.classList.add(touch ? "tour-dragging" : "tour-scrolling", d > 0 ? "tour-down" : "tour-up");
    const ms = Math.max(500, Math.min(1400, Math.abs(d) * 1.4));
    const t0 = performance.now();
    for (;;) {
        const t = Math.min(1, (performance.now() - t0) / ms);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        list.scrollTop = from + d * e;
        // A finger drags the list the other way to how it moves
        if (touch) place({ x: x, y: y0 - Math.sign(d) * Math.min(180, lr.height / 2) * e }, false);
        if (t >= 1) break;
        await wait(16);
    }
    pointer.classList.remove("tour-dragging", "tour-scrolling", "tour-down", "tour-up");
    await wait(200);
}

async function clickInput(input) {
    if (!input) return;
    if (basemapControlElement().contains(input)) await openList();   // On a phone it may have closed to show the map
    await pointAt(input.closest("label") || input, input);
    await tap();
    input.click();   // The list's own change handler does the rest
    await wait(400);
}

// Move a basemap's see-through slider to pct, as if dragged
// keepHeld: stay pressed afterwards (the next slide() carries on from there)
let sliderHeld = false;

async function slide(name, pct, keepHeld) {
    if (!sliderHeld) await openList();
    const input = stackRow(name, "input[data-opacity]");
    if (!input) return;
    const at = value => {
        const r = input.getBoundingClientRect();
        return { x: r.left + 8 + (r.width - 16) * value / 100, y: r.top + r.height / 2 };
    };
    const from = Number(input.value);
    if (!sliderHeld) {
        placeBubble(input.closest(".basemap-stack-row") || input);
        await moveTo(at(from));
        input.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));   // The list hides below the slider while it's held
        pointer.classList.add("tour-pressed");
        sliderHeld = true;
    }
    const steps = Math.max(8, Math.round(Math.abs(pct - from) / 2));
    for (let i = 1; i <= steps; i++) {
        const value = Math.round(from + (pct - from) * i / steps);
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        place(at(value), false);
        await wait(28);
    }
    if (!keepHeld) releaseSlider();
}

function releaseSlider() {
    if (!sliderHeld) return;
    sliderHeld = false;
    if (pointer) pointer.classList.remove("tour-pressed");
    window.dispatchEvent(new PointerEvent("pointerup"));
}

// Drag a basemap in the stack by its ⠿ handle until it's above another
async function dragRow(name, aboveName) {
    await openList();
    const grip = stackRow(name, "[data-grip]");
    const target = basemapControlElement().querySelector(`.basemap-stack-row[data-name="${CSS.escape(aboveName)}"]`);
    if (!grip || !target) return;
    await pointAt(grip, grip);
    const g = grip.getBoundingClientRect();
    const x = g.left + g.width / 2, y0 = g.top + g.height / 2;
    const id = 77;   // Its own pointer, so a real mouse moving doesn't count
    pointer.classList.add("tour-pressed");
    grip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: id, clientX: x, clientY: y0 }));
    try {
        const t = target.getBoundingClientRect();
        const y1 = t.top + t.height * 0.25;
        const steps = 30;
        for (let i = 1; i <= steps; i++) {
            const e = i / steps, y = y0 + (y1 - y0) * (e < 0.5 ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2);
            window.dispatchEvent(new PointerEvent("pointermove", { pointerId: id, clientX: x, clientY: y }));
            place({ x: x, y: y }, false);
            await wait(30);
        }
        await wait(250);
    } finally {
        window.dispatchEvent(new PointerEvent("pointerup", { pointerId: id }));
        pointer.classList.remove("tour-pressed");
    }
}

// Off the basemap list onto the map, so the map can be seen
async function moveOffPanel() {
    if (smallScreen.matches) return pointAway();
    const r = basemapControlElement().getBoundingClientRect();
    await moveTo({ x: Math.min(window.innerWidth - 60, r.right + 160), y: pointerAt ? pointerAt.y : r.top + 120 });
}

// ---------- The pointer ----------

let pointer = null;
let pointerAt = null;

function place(p, animate, ms) {
    pointer.style.transition = animate ? "" : "none";
    if (ms) pointer.style.transitionDuration = ms + "ms";
    pointer.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
    pointerAt = p;
}

async function moveTo(p) {
    releaseSlider();   // A slider the tour held lets go when the pointer moves on
    const d = pointerAt ? Math.hypot(p.x - pointerAt.x, p.y - pointerAt.y) : 0;
    const ms = Math.round(Math.min(900, 250 + d));
    place(p, true, ms);
    await wait(ms + 80);
}

// Point at an element (its middle; a checkbox or radio: the box itself)
async function pointAt(el, box) {
    if (!el) return;
    await scrollListTo(el);
    placeBubble(el);
    const r = (box || el).getBoundingClientRect();
    const x = box ? r.left + r.width / 2 : r.left + Math.min(r.width / 2, 40);
    await moveTo({ x: x, y: r.top + r.height / 2 });
}

async function pointAway() {
    placeBubble(null);
    await moveTo({ x: window.innerWidth / 2, y: window.innerHeight * 0.62 });
}

async function tap() {
    const ring = document.createElement("div");
    ring.className = "tour-tap";
    ring.style.transform = pointer.style.transform;
    document.body.appendChild(ring);
    setTimeout(() => ring.remove(), 700);
    pointer.classList.add("tour-pressed");
    await wait(160);
    pointer.classList.remove("tour-pressed");
}

// ---------- Running a tour ----------

let running = null;   // { tour, step, paused, stopped, skip, back, again, before, view, ui, target }

class Stopped extends Error {}
class Back extends Error {}    // Previous: go back a step
class Again extends Error {}   // Replay: from the start again

// Waits ms, longer while paused; Next cuts the wait short; Stop ends the tour
function wait(ms) {
    return new Promise(function (resolve, reject) {
        let left = ms, last = performance.now();
        const run = running;
        (function tick() {
            if (!run || run.stopped) return reject(new Stopped());
            if (run.back) return reject(new Back());
            if (run.again) return reject(new Again());
            const now = performance.now();
            if (!run.paused) left -= now - last;
            last = now;
            if (left <= 0 || run.skip) return resolve();
            setTimeout(tick, 40);
        })();
    });
}

function readingTime(text) {
    return 1800 + text.length * 45;
}

export function startTour(id) {
    const tour = TOURS[id];
    if (!tour || running) return;
    running = {
        tour: tour, step: 0, paused: false, stopped: false, skip: false,
        before: basemapState(),
        view: { center: map.getCenter(), zoom: map.getZoom() }
    };
    if (tour.start) setBasemapState(tour.start);
    buildUI();
    play(running);
}

async function play(run) {
    const before = [];   // How things stood at the start of each step
    let i = 0;
    try {
        while (i < run.tour.steps.length) {
            const step = run.tour.steps[i];
            run.step = i;
            before[i] = snapshot();
            run.skip = false;
            showCaption(step);
            try {
                await step.run();
                await wait(step.last ? Infinity : readingTime(step.text));   // The last step waits for a choice
                i++;
            } catch (err) {
                if (err instanceof Back) {
                    i = Math.max(0, i - 1);
                    restore(before[i]);
                } else if (err instanceof Again) {
                    i = 0;
                    restore({ basemaps: run.tour.start || before[0].basemaps, open: false, scroll: 0 });
                } else {
                    throw err;
                }
                run.back = run.again = run.paused = false;
                await wait(300);
            }
        }
    } catch (err) {
        if (!(err instanceof Stopped)) { console.error("Tour stopped", err); endTour(false); }
    }
}

// How things stood at the start of a step, to run it again from there
function snapshot() {
    const list = basemapControlElement().querySelector(".leaflet-control-layers-list");
    return { basemaps: basemapState(), open: listOpen(), scroll: list.scrollTop };
}

function restore(snap) {
    releaseSlider();
    pointer.classList.remove("tour-dragging", "tour-scrolling", "tour-down", "tour-up");
    setBasemapState(snap.basemaps);
    holdBasemapList(snap.open);
    basemapControlElement().querySelector(".leaflet-control-layers-list").scrollTop = snap.scroll;
}

function endTour(keep) {
    const run = running;
    if (!run) return;
    run.stopped = true;
    running = null;
    releaseSlider();
    holdBasemapList(false);
    if (!keep) {
        setBasemapState(run.before);
        map.setView(run.view.center, run.view.zoom);
    }
    run.ui.remove();
    pointer.remove();
    pointer = null;
    document.removeEventListener("keydown", onKey, true);
}

function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); endTour(false); }
}

// ---------- The bar and the guidance bubble ----------
// The bar (bottom middle) has the tour's name, the step and the buttons; the
// step's words show in a see-through bubble beside what's being pointed at

function buildUI() {
    const ui = document.createElement("div");
    ui.className = "tour";
    ui.innerHTML = `
        <div class="tour-shield"></div>
        <div class="tour-bubble" aria-live="polite"><div class="tour-text"></div></div>
        <div class="tour-bar" role="dialog" aria-label="Tour">
            <span class="tour-title"></span><span class="tour-count"></span>
            <span class="tour-buttons"></span>
        </div>`;
    document.body.appendChild(ui);
    running.ui = ui;
    pointer = document.createElement("div");
    pointer.className = "tour-pointer";
    pointer.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2l16 11-7 1.3 4 7.2-2.8 1.5-4-7.3L5 20z"/></svg>';
    document.body.appendChild(pointer);
    place({ x: window.innerWidth / 2, y: window.innerHeight * 0.62 }, false);
    ui.querySelector(".tour-title").textContent = running.tour.title + " tour";
    ui.querySelector(".tour-buttons").addEventListener("click", onButton);
    // Clicking the tour's own buttons (Pause…) mustn't let go of a slider
    // the tour is holding: the page would take it as the slider let go
    for (const type of ["pointerup", "pointercancel"]) {
        ui.addEventListener(type, function (e) { if (sliderHeld) e.stopPropagation(); });
    }
    document.addEventListener("keydown", onKey, true);
}

function showCaption(step) {
    const ui = running.ui;
    ui.querySelector(".tour-count").textContent = (running.step + 1) + " / " + running.tour.steps.length;
    ui.querySelector(".tour-text").textContent = step.text;
    ui.querySelector(".tour-buttons").classList.remove("tour-attention");   // Only the last step's pulse
    ui.querySelector(".tour-bar").classList.toggle("tour-last", !!step.last);
    pointer.classList.remove("tour-hidden");
    const previous = iconButton("previous", "Previous step", running.step ? "" : " disabled");
    ui.querySelector(".tour-buttons").innerHTML = step.last
        ? previous + iconButton("replay", "Start over") +
          `<button type="button" data-tour="keep">Keep these maps</button><button type="button" data-tour="putback" class="tour-main">Put my maps back</button>`
        : previous + pauseButton() + iconButton("next", "Next step", "", "tour-main") + iconButton("stop", "Stop the tour");
    placeBubble(running.target === undefined ? null : running.target);   // After the buttons: the bar's size can change
}

// The bar's buttons are icons (their names show on hover, and to screen readers)
const ICONS = {
    previous: '<path d="M6 5h2.5v14H6zM20 5v14L9.5 12z"/>',
    next: '<path d="M15.5 5H18v14h-2.5zM4 5l10.5 7L4 19z"/>',
    pause: '<path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/>',
    play: '<path d="M7 4.5v15L19.5 12z"/>',
    stop: '<path d="M6 6h12v12H6z"/>',
    replay: '<path d="M12 4.5a7.5 7.5 0 1 1-7.1 5.1l2.3.8A5.1 5.1 0 1 0 12 6.9V10L7 5.7 12 1.5z"/>'
};

function iconButton(what, label, extra, cls) {
    return `<button type="button" class="tour-icon ${cls || ""}" data-tour="${what}" title="${label}" aria-label="${label}"${extra || ""}>` +
        `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[what]}</svg></button>`;
}

function pauseButton() {
    const paused = running && running.paused;
    return iconButton("pause", paused ? "Play" : "Pause").replace(ICONS.pause, paused ? ICONS.play : ICONS.pause);
}

// Beside el: to its right (past the basemap list, when it's in the list), or
// under it when there's no room; with no el, in the middle above the bar
function placeBubble(el) {
    if (!running) return;
    running.target = el;
    const bubble = running.ui.querySelector(".tour-bubble");
    const vw = window.innerWidth, vh = window.innerHeight, gap = 16;
    bubble.classList.remove("tour-bubble-left", "tour-bubble-up", "tour-bubble-none", "tour-bubble-down");
    bubble.style.maxWidth = (smallScreen.matches ? vw - 16 : Math.min(340, vw - 24)) + "px";
    const b = bubble.getBoundingClientRect();
    let x, y, arrowAt = null;
    const bar = running.ui.querySelector(".tour-bar").getBoundingClientRect();
    if (el && el.isConnected && el.closest(".tour-bar")) {
        // The bar's own buttons: just above them, pointing down
        const r = el.getBoundingClientRect();
        bubble.classList.add("tour-bubble-down");
        x = r.left + r.width / 2 - b.width / 2;
        y = bar.top - 14 - b.height;
        bubble.style.left = "0";
        bubble.style.transform = `translate(${Math.round(Math.max(8, Math.min(vw - b.width - 8, x)))}px, ${Math.round(y)}px)`;
        bubble.style.setProperty("--arrow-x", Math.round(r.left + r.width / 2 - Math.max(8, Math.min(vw - b.width - 8, x))) + "px");
        return;
    }
    if (smallScreen.matches) {
        // A phone: always just above the bar, the whole width (the list
        // fills the side of the screen, so there's no room beside it)
        bubble.classList.add("tour-bubble-none");
        bubble.style.transform = `translate(${Math.round((vw - b.width) / 2)}px, ${Math.round(bar.top - 10 - b.height)}px)`;
        return;
    }
    if (!el || !el.isConnected) {
        bubble.classList.add("tour-bubble-none");
        x = (vw - b.width) / 2;
        y = vh * 0.42 - b.height / 2;
    } else {
        const r = el.getBoundingClientRect();
        const list = el.closest(".basemap-control");
        const right = list ? list.getBoundingClientRect().right : r.right;
        if (right + gap + b.width <= vw - 8) {
            x = right + gap;
            y = r.top + r.height / 2 - b.height / 2;
            arrowAt = r.top + r.height / 2;
        } else {
            bubble.classList.add("tour-bubble-up");
            x = r.left + r.width / 2 - b.width / 2;
            y = r.bottom + gap;
            if (y + b.height > vh - 70) { y = r.top - gap - b.height; }
        }
    }
    x = Math.max(8, Math.min(vw - b.width - 8, x));
    y = Math.max(8, Math.min(vh - b.height - 70, y));
    if (arrowAt !== null) bubble.style.setProperty("--arrow-y", Math.round(Math.max(12, Math.min(b.height - 12, arrowAt - y))) + "px");
    else bubble.classList.add("tour-bubble-left");   // No side arrow
    bubble.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function onButton(e) {
    const button = e.target.closest("[data-tour]");
    if (!button || !running) return;
    const what = button.dataset.tour;
    if (what === "previous") {
        running.back = true;
    } else if (what === "replay") {
        running.again = true;
    } else if (what === "pause") {
        running.paused = !running.paused;
        button.outerHTML = pauseButton();
    } else if (what === "next") {
        running.skip = true;
        running.paused = false;
        const pause = running.ui.querySelector("[data-tour=pause]");
        if (pause) pause.outerHTML = pauseButton();
    } else if (what === "stop" || what === "putback") {
        endTour(false);
    } else if (what === "keep") {
        endTour(true);
    }
}

// ---------- The ? button and the link ----------

const TourControl = L.Control.extend({
    options: { position: "bottomright" },

    onAdd: function () {
        const bar = L.DomUtil.create("div", "leaflet-bar leaflet-control tour-control");
        const button = L.DomUtil.create("a", "tour-button", bar);
        button.href = "#";
        button.title = "Tours: see how the map works";
        button.setAttribute("role", "button");
        button.setAttribute("aria-label", "Tours");
        button.textContent = "?";
        const menu = L.DomUtil.create("div", "tour-menu", bar);
        menu.hidden = true;
        menu.innerHTML = `<div class="tour-menu-title">Tours</div>` +
            Object.keys(TOURS).map(id => `<button type="button" data-start="${id}">${TOURS[id].title}</button>`).join("");
        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.disableScrollPropagation(bar);
        L.DomEvent.on(button, "click", function (e) {
            L.DomEvent.preventDefault(e);
            menu.hidden = !menu.hidden;
        });
        menu.addEventListener("click", function (e) {
            const b = e.target.closest("[data-start]");
            if (!b) return;
            menu.hidden = true;
            startTour(b.dataset.start);
        });
        document.addEventListener("pointerdown", function (e) {
            if (!menu.hidden && !bar.contains(e.target)) menu.hidden = true;
        });
        return bar;
    }
});

if (presetName !== "edit") {
    new TourControl().addTo(map);
    let asked = null;
    try { asked = new URLSearchParams(location.search).get("tour"); } catch (err) { /* No tour */ }
    if (asked === "oldmaps") asked = "basemaps";   // Its first name
    if (asked && TOURS[asked]) {
        // Out of the address, so reloading the page doesn't play it again
        try {
            const url = new URL(location.href);
            url.searchParams.delete("tour");
            history.replaceState(history.state, "", url.href);
        } catch (err) { /* Left as it is */ }
        // Once the map has drawn its first view
        const go = () => setTimeout(() => startTour(asked), 800);
        if (document.readyState === "complete") go(); else window.addEventListener("load", go);
    }
}
