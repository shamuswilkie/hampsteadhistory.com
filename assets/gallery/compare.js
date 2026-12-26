// Then & Now: two photos of the same view, years apart, shown three ways.
//
//   import { mountCompare } from ".../assets/gallery/compare.js";
//   const view = mountCompare(container, {
//       then: "then.webp", now: "now.webp",   // the two pictures (the same view, lined up)
//       width: 1688, height: 1140,            // their shape (only the ratio counts)
//       mode: "fade",                         // one of COMPARE_MODES (below)
//       hold: 1.6, fade: 4,                   // seconds, for "fade"
//       onSwipe: dir => ...                   // optional: a finger swiped it (1 next, -1 previous)
//   });
//   view.setMode("vertical");   view.destroy();
//
//   "fade":       starts on Then, fades to Now, holds, fades back, holds, and
//                 so on (like the GIFs). A click pauses or plays it.
//   "vertical":   Then on the left of a slider, Now on the right: drag it (or
//                 anywhere on the picture) left to see more of Now, right to
//                 see more of Then. It starts in the middle.
//   "horizontal": the same with the line across: Then above, Now below.
//   "peek":       Then, and Now while the picture is pressed (or Space held).
//   "spotlight":  Then, with Now seen through a circle that follows the
//                 mouse (the wheel sizes it); while the mouse button is held
//                 the two swap (Now, with Then in the circle). On a touch
//                 screen a finger on the circle drags it; two fingers pinch to
//                 size it; a tap on the circle swaps the two (and back).
//   "blend":      a slider under the picture fades it from Then to Now by hand.
//   With three or more pictures (opts.frames: Then, Then2..., Now, oldest
//   first): fade goes through them all in turn; blend's slider runs through
//   them; side by side and over/under have a strip each, with a line between
//   each two; press to switch shows the next one at each press; spotlight
//   has buttons along the top to choose what's in the circle.
//   The arrow keys move the sliders too.
//   With onSwipe, a finger dragged sideways moves the picture along with it
//   and, let go far or fast enough (swipeGoes), swipes to the next or previous
//   picture, in the ways where a sideways drag means nothing else: fade,
//   horizontal, peek and blend (not vertical or spotlight, which drag).
//
// The container must be positioned (relative or absolute); the pictures are
// fitted inside it, centred, keeping their shape. Used by the gallery
// (gallery.js) and the editor's Then & Now dialog (app/js/edit.js), which
// makes GIFs with the same timing.

export const DEFAULT_TIMING = { hold: 1.6, fade: 4 };

// Whether a sideways drag let go is a swipe to the next picture: a fifth of
// the width (at most 90 px), or a quick flick. The gallery uses it too.
export function swipeGoes(dx, ms, width) {
    const a = Math.abs(dx);
    return a > Math.min(90, width * 0.18) || (a > 25 && a / Math.max(ms, 1) > 0.35);
}
const SWIPE_MODES = ["fade", "vertical", "horizontal", "spotlight", "peek", "blend"];

export function mountCompare(container, options) {
    const opts = Object.assign({ mode: "fade" }, DEFAULT_TIMING, options);
    // The pictures, oldest first: Then (Then2, Then3...) and Now (opts.frames:
    // [{ src, label }], or else opts.then and opts.now)
    const pics = Array.isArray(opts.frames) && opts.frames.length >= 2 ? opts.frames
        : [{ src: opts.then, label: "Then" }, { src: opts.now, label: "Now" }];
    const n = pics.length, many = n > 2;
    const q = t => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const labelClass = i => i === 0 ? "tn-label-then" : i === n - 1 ? "tn-label-now" : "tn-label-mid";
    const root = document.createElement("div");
    root.className = "tn" + (many ? " tn-many" : "");
    root.innerHTML = `
        <div class="tn-frame" tabindex="0">
            ${pics.map((p, i) => `<img class="tn-pic${i === 0 ? " tn-then" : ""}${i === n - 1 ? " tn-now" : ""}" alt="${q(p.label)}" draggable="false">`).join("")}
            ${pics.slice(1).map(() => `<div class="tn-line"><span class="tn-knob"></span></div>`).join("")}
            ${pics.map((p, i) => `<span class="tn-label ${labelClass(i)}">${q(p.label)}</span>`).join("")}
            <span class="tn-paused" hidden>Paused: click to play</span>
            <span class="tn-ring"></span>
            <span class="tn-hint"></span>
            <div class="tn-chips" role="group" aria-label="In the circle">${pics.map((p, i) => `<button type="button" data-pic="${i}">${q(p.label)}</button>`).join("")}</div>
            <label class="tn-blend"><span>${q(pics[0].label)}</span><span class="tn-blend-track"><input type="range" min="0" max="100" step="1" value="50" aria-label="${q(pics[0].label)} to ${q(pics[n - 1].label)}">${pics.slice(1, -1).map((p, i) => `<span class="tn-blend-mid" style="left:${((i + 1) * 100 / (n - 1)).toFixed(2)}%">${q(p.label)}</span>`).join("")}</span><span>${q(pics[n - 1].label)}</span></label>
        </div>`;
    container.appendChild(root);
    const frame = root.querySelector(".tn-frame");
    const imgs = [...root.querySelectorAll(".tn-pic")];
    const thenImg = imgs[0];
    const labels = [...root.querySelectorAll(".tn-label")];
    const lines = [...root.querySelectorAll(".tn-line")];
    const chips = [...root.querySelectorAll(".tn-chips button")];
    const pausedNote = root.querySelector(".tn-paused");
    const ring = root.querySelector(".tn-ring");
    const hint = root.querySelector(".tn-hint");
    const blendInput = root.querySelector(".tn-blend input");
    imgs.forEach((im, i) => { im.src = pics[i].src; });

    // What each picture shows: states[i] = { op, clip, z } (left out: hidden)
    function show(states) {
        imgs.forEach(function (im, i) {
            const st = states[i] || {};
            im.style.opacity = st.op == null ? 0 : st.op;
            im.style.clipPath = st.clip || "";
            im.style.zIndex = st.z || 0;
        });
    }
    function showLabel(k) {
        labels.forEach((l, i) => { l.style.opacity = i === k ? 1 : 0; });
    }

    let ratio = opts.width && opts.height ? opts.width / opts.height : 0;
    let mode = null;
    let splits = [];         // Percent: where each slider line is (from the left, or the top), one fewer than the pictures
    let activeLine = 0;      // The line being dragged
    let peekAt = 0, peekNext = null;   // Press to switch, three or more: the picture showing, and the one a press shows
    let spotBase = 0, spotCircle = n - 1;   // Spotlight: the picture all round, and the one in the circle
    let spot = { x: 50, y: 50, r: 18 };   // The spotlight: its centre (percent of the frame) and radius (percent of the width)
    let spotSwap = false;   // Swapped: Now, with Then in the circle (else Then, with Now in it)
    let spotTap = null;     // A finger down on the circle that may be a tap (swaps): { id, x, y, t }
    let raf = 0, start = 0, paused = false, pausedAt = 0;

    // The frame: as big as fits, keeping the pictures' shape
    function fit() {
        if (!ratio && thenImg.naturalWidth) ratio = thenImg.naturalWidth / thenImg.naturalHeight;
        if (!ratio) return;
        const w = container.clientWidth, h = container.clientHeight;
        let fw = w, fh = w / ratio;
        if (fh > h) { fh = h; fw = h * ratio; }
        frame.style.width = Math.round(fw) + "px";
        frame.style.height = Math.round(fh) + "px";
        if (mode === "spotlight") showSpot();
    }
    const sizer = new ResizeObserver(fit);
    sizer.observe(container);
    thenImg.addEventListener("load", fit);
    fit();

    // ---------- Fade ----------
    // Each picture held, then faded into the next (after Now, back to Then)
    function tick(now) {
        if (!start) start = now;
        const { hold, fade } = opts;
        const seg = hold + fade;
        const t = ((now - start) / 1000) % (n * seg);
        const k = Math.floor(t / seg), next = (k + 1) % n;
        const u = t - k * seg;
        const o = u < hold ? 0 : (u - hold) / fade;
        show({ [k]: { op: 1, z: 1 }, [next]: { op: o, z: 2 } });
        showLabel(o > 0.5 ? next : k);
        raf = requestAnimationFrame(tick);
    }
    function play() {
        paused = false;
        pausedNote.hidden = true;
        start = performance.now() - pausedAt;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(tick);
    }
    function pause() {
        paused = true;
        pausedAt = performance.now() - start;
        cancelAnimationFrame(raf);
        pausedNote.hidden = false;
    }

    // ---------- Sliders ----------
    // Each picture in its own strip, between the lines (Then first: left, or top)
    function showSplit() {
        const v = mode === "vertical";
        const states = {};
        for (let i = 0; i < n; i++) {
            const a = i ? splits[i - 1] : 0, b = i < n - 1 ? splits[i] : 100;
            states[i] = { op: 1, z: 1, clip: v ? `inset(0 ${(100 - b).toFixed(2)}% 0 ${a.toFixed(2)}%)` : `inset(${a.toFixed(2)}% 0 ${(100 - b).toFixed(2)}% 0)` };
            // A label shows while there's room for it in its strip
            labels[i].style.opacity = b - a > 12 ? 1 : 0;
            if (many) {   // Each at the start of its strip (two: the stylesheet places them)
                // All four set (auto: not used), so the stylesheet's places for Then
                // and Now don't add a second edge and stretch the label's box
                const l = labels[i].style;
                l.left = l.right = l.top = l.bottom = "auto";
                if (v) { l.left = `calc(${a.toFixed(2)}% + 10px)`; l.bottom = "10px"; }
                else { l.left = "10px"; l.top = `calc(${a.toFixed(2)}% + 10px${i ? "" : " + var(--tn-top-clear, 0px)"})`; }
            }
        }
        show(states);
        lines.forEach(function (line, i) {
            line.style.left = v ? splits[i].toFixed(2) + "%" : "";
            line.style.top = v ? "" : splits[i].toFixed(2) + "%";
        });
    }
    // The line nearest a point (percent along), and how far off it is (px)
    function nearestLine(e) {
        const r = frame.getBoundingClientRect();
        const v = mode === "vertical";
        const at = v ? e.clientX - r.left : e.clientY - r.top, size = v ? r.width : r.height;
        let best = 0, dist = Infinity;
        splits.forEach(function (sp, i) {
            const d = Math.abs(at - sp / 100 * size);
            // Lines on top of each other (one pushed onto the next): the one on the side pressed
            if (d < dist || (d === dist && at > sp / 100 * size)) { dist = d; best = i; }
        });
        return { index: best, dist: dist };
    }
    // A press on (or near) the slider's line, in over/under or side by side:
    // that drags the line, never a swipe to the next picture
    function onSplitter(e) {
        const r = frame.getBoundingClientRect();
        if (mode === "horizontal" || mode === "vertical") return nearestLine(e).dist < 44;
        if (mode === "spotlight") {   // On or near the circle: that drags it
            const cx = r.left + spot.x / 100 * r.width, cy = r.top + spot.y / 100 * r.height;
            return Math.hypot(e.clientX - cx, e.clientY - cy) < spot.r / 100 * r.width + 30;
        }
        return false;
    }

    // pick: the line nearest the pointer moves (a press, a tap); else the one being dragged
    function splitAt(e, pick) {
        const r = frame.getBoundingClientRect();
        if (pick) activeLine = nearestLine(e).index;
        const v = mode === "vertical" ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
        moveLine(activeLine, v * 100);
    }
    // A line pushes the ones it runs into along with it (and leaves them
    // there when it goes back)
    function moveLine(i, to) {
        const x = Math.max(0, Math.min(100, to));
        splits[i] = x;
        for (let j = i + 1; j < splits.length; j++) splits[j] = Math.max(splits[j], x);
        for (let j = i - 1; j >= 0; j--) splits[j] = Math.min(splits[j], x);
        showSplit();
    }

    // ---------- Peek, spotlight, blend ----------
    function showOne(i) {
        show({ [i]: { op: 1, z: 1 } });
        showLabel(i);
    }
    // on: pressed. Two pictures: Now while pressed, Then otherwise. More: a
    // press shows the next one, which stays (after Now, back to Then);
    // cancel: a press that turned into a swipe
    function showPeek(on, cancel) {
        if (!many) {
            showOne(on ? 1 : 0);
        } else if (on) {
            peekNext = (peekAt + 1) % n;
            showOne(peekNext);
        } else {
            if (peekNext != null && !cancel) peekAt = peekNext;
            peekNext = null;
            showOne(peekAt);
        }
        hint.style.opacity = on ? 0 : 1;
    }
    function showSpot() {
        const w = frame.clientWidth || 1, h = frame.clientHeight || 1;
        const rpx = spot.r / 100 * w;
        // One picture all round, another (on top) in the circle; swapped while held (or after a tap)
        const base = spotSwap ? spotCircle : spotBase, inner = spotSwap ? spotBase : spotCircle;
        show({ [base]: { op: 1, z: 1 }, [inner]: { op: 1, z: 2, clip: `circle(${rpx.toFixed(1)}px at ${spot.x.toFixed(2)}% ${spot.y.toFixed(2)}%)` } });
        showLabel(base);
        chips.forEach((c, i) => c.classList.toggle("on", i === inner));
        ring.style.width = ring.style.height = (2 * rpx).toFixed(1) + "px";
        ring.style.left = (spot.x / 100 * w - rpx).toFixed(1) + "px";
        ring.style.top = (spot.y / 100 * h - rpx).toFixed(1) + "px";
    }
    // Touch: the circle moves with the finger(s), from wherever they start
    const touches = new Map();   // Pointer id -> { x, y }
    let pinch = null;
    function spotTouchDown(e) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) {
            const [a, b] = [...touches.values()];
            pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, r: spot.r };
        }
    }
    function spotTouchMove(e) {
        const was = touches.get(e.pointerId);
        if (!was) return;
        if (spotTap && (e.pointerId !== spotTap.id || Math.hypot(e.clientX - spotTap.x, e.clientY - spotTap.y) > 8)) spotTap = null;
        const now = { x: e.clientX, y: e.clientY };
        touches.set(e.pointerId, now);
        if (touches.size >= 2 && pinch) {
            const [a, b] = [...touches.values()];
            spot.r = Math.max(5, Math.min(60, pinch.r * Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist));
        } else {
            const r = frame.getBoundingClientRect();
            spot.x = Math.max(0, Math.min(100, spot.x + (now.x - was.x) / r.width * 100));
            spot.y = Math.max(0, Math.min(100, spot.y + (now.y - was.y) / r.height * 100));
        }
        showSpot();
    }
    function spotTouchUp(e) {
        touches.delete(e.pointerId);
        if (touches.size < 2) pinch = null;
    }

    function spotAt(e) {
        const r = frame.getBoundingClientRect();
        spot.x = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100));
        spot.y = Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100));
        showSpot();
    }
    // The slider runs through the pictures in turn, fading each into the next
    function showBlend() {
        const p = Number(blendInput.value) / 100 * (n - 1);
        const k = Math.min(Math.floor(p), n - 2), f = p - k;
        show({ [k]: { op: 1, z: 1 }, [k + 1]: { op: f, z: 2 } });
        showLabel(f < 0.5 ? k : k + 1);
    }
    // Spotlight, three or more: the buttons along the top choose what's in the circle
    root.querySelector(".tn-chips").addEventListener("click", function (e) {
        const b = e.target.closest("[data-pic]");
        if (!b) return;
        const i = Number(b.dataset.pic);
        if (i === spotBase) spotBase = spotCircle;   // The other way round
        spotCircle = i;
        spotSwap = false;
        setHint();
        showSpot();
    });
    blendInput.addEventListener("input", showBlend);
    blendInput.addEventListener("keydown", e => e.stopPropagation());   // Its own arrows, not the gallery's

    // Presses, drags and pinches count anywhere in the view, not only on the
    // picture (a pinch's fingers can start or end beside it)
    let dragging = false;
    let swipe = null;   // A finger that may be swiping: { id, x, y, t, dx, on }
    root.addEventListener("pointerdown", function (e) {
        if (e.button !== 0 || e.target.closest(".tn-blend, .tn-chips")) return;
        const touch = e.pointerType !== "mouse";
        if (touch && opts.onSwipe && SWIPE_MODES.includes(mode) && !swipe && !onSplitter(e)) {
            swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), dx: 0, on: false };
            root.style.transition = "";
            try { root.setPointerCapture(e.pointerId); } catch (err) { /* Not a live pointer */ }
        } else if (swipe) {
            // A second finger: not a swipe (a spotlight's pinch: the first finger counts too)
            if (mode === "spotlight") touches.set(swipe.id, { x: swipe.x + swipe.dx, y: swipe.y });
            swipe = null;
            root.style.transform = "";
        }
        if (mode === "fade") {
            if (!touch) { if (paused) play(); else pause(); }   // A finger: on letting go, if it wasn't a swipe
            return;
        }
        if (mode === "blend") return;
        e.preventDefault();
        if ((mode === "horizontal" || mode === "vertical" || mode === "spotlight") && swipe) {   // Off the line (circle): which way the finger goes decides (pointermove)
            swipe.split = true;
            return;
        }
        dragging = true;
        try { root.setPointerCapture(e.pointerId); } catch (err) { /* Not a live pointer */ }
        if (mode === "peek") showPeek(true);
        else if (mode === "spotlight") {
            if (e.pointerType === "mouse") { spotSwap = true; spotAt(e); }   // Held: Now, with Then in the circle
            else {
                spotTap = touches.size ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
                spotTouchDown(e);
            }
        }
        else splitAt(e, true);
    });
    root.addEventListener("pointermove", function (e) {
        if (swipe && e.pointerId === swipe.id) {
            const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
            if (!swipe.on && swipe.split && mode === "horizontal" && Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
                swipe = null;   // Up or down, in over/under: it moves the line after all
                root.style.transform = "";
                dragging = true;
                splitAt(e, true);
                return;
            }
            if (!swipe.on && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                swipe.on = true;
                dragging = false;
                if (mode === "peek") showPeek(false, true);
            }
            if (swipe.on) {
                swipe.dx = dx;
                root.style.transform = `translateX(${dx}px)`;   // Follows the finger
                return;
            }
        }
        if (mode === "spotlight") {
            if (e.pointerType === "mouse") spotAt(e);   // A mouse just hovers
            else spotTouchMove(e);
        } else if (dragging && (mode === "vertical" || mode === "horizontal")) splitAt(e);
    });
    // A swipe let go: on to the next picture, or back into place
    root.addEventListener("pointerup", function (e) {
        if (!swipe || e.pointerId !== swipe.id) return;
        const s = swipe;
        swipe = null;
        if (!s.on) {
            if (mode === "fade" && e.type === "pointerup") { if (paused) play(); else pause(); }   // A tap
            if (s.split) { if (mode === "spotlight") spotAt(e); else splitAt(e, true); }   // A tap off the line (circle): it (the nearest) comes there
            return;
        }
        if (swipeGoes(s.dx, performance.now() - s.t, root.clientWidth)) {
            opts.onSwipe(s.dx < 0 ? 1 : -1);   // Left: the next one (it slides on from here: gallery.js)
        } else {
            root.style.transition = "transform 0.2s ease-out";
            root.style.transform = "";
        }
    }, true);
    root.addEventListener("pointercancel", function () {
        if (!swipe) return;
        swipe = null;
        root.style.transition = "transform 0.2s ease-out";
        root.style.transform = "";
    }, true);
    const stopDrag = function (e) {
        if (mode === "spotlight" && e && e.pointerType === "mouse" && spotSwap) { spotSwap = false; showSpot(); }   // Let go: back
        if (mode === "spotlight" && e && e.pointerType !== "mouse" && e.type === "pointerup" && spotTap && spotTap.id === e.pointerId &&
            performance.now() - spotTap.t < 400 && touches.size <= 1) {
            spotSwap = !spotSwap;   // A tap on the circle: the two swap
            showSpot();
        }
        if (e && e.pointerId === (spotTap && spotTap.id)) spotTap = null;
        if (e && e.pointerType !== "mouse") spotTouchUp(e);
        if (mode === "spotlight" && touches.size) return;   // A finger still down
        const wasDragging = dragging;
        dragging = false;
        if (mode === "peek" && (wasDragging || !many)) showPeek(false, e && e.type === "pointercancel");
    };
    root.addEventListener("pointerup", stopDrag);
    root.addEventListener("pointercancel", stopDrag);
    root.addEventListener("lostpointercapture", stopDrag);
    root.addEventListener("wheel", function (e) {
        if (mode !== "spotlight") return;
        e.preventDefault();
        spot.r = Math.max(5, Math.min(60, spot.r * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
        showSpot();
    }, { passive: false });
    frame.addEventListener("keyup", function (e) {
        if (mode === "peek" && e.key === " ") { e.preventDefault(); e.stopPropagation(); showPeek(false); }
    });
    frame.addEventListener("keydown", function (e) {
        if (mode === "fade") {
            if (e.key === " " || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (paused) play(); else pause(); }
            return;
        }
        if (mode === "peek") {
            if (e.key === " ") { e.preventDefault(); e.stopPropagation(); showPeek(true); }
            return;
        }
        if (mode === "blend") {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                e.stopPropagation();
                blendInput.value = Number(blendInput.value) + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 2);
                showBlend();
            }
            return;
        }
        if (mode === "spotlight") {
            const moves = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] };
            if (!moves[e.key]) return;
            e.preventDefault();
            e.stopPropagation();
            const k = e.shiftKey ? 5 : 1;
            spot.x = Math.max(0, Math.min(100, spot.x + moves[e.key][0] * k));
            spot.y = Math.max(0, Math.min(100, spot.y + moves[e.key][1] * k));
            showSpot();
            return;
        }
        const back = mode === "vertical" ? "ArrowLeft" : "ArrowUp";
        const fwd = mode === "vertical" ? "ArrowRight" : "ArrowDown";
        if (e.key !== back && e.key !== fwd) return;
        e.preventDefault();
        e.stopPropagation();   // Not the gallery's next/previous
        moveLine(activeLine, splits[activeLine] + (e.key === fwd ? 1 : -1) * (e.shiftKey ? 10 : 2));
    });

    function setMode(next) {
        mode = next;
        root.dataset.mode = mode;
        cancelAnimationFrame(raf);
        pausedNote.hidden = true;
        dragging = false;
        touches.clear();
        pinch = null;
        show({});
        labels.forEach(function (l) { l.style.left = l.right = l.top = l.bottom = ""; });
        setHint();
        hint.style.opacity = 1;
        if (mode === "fade") {
            pausedAt = 0;
            play();
        } else if (mode === "peek") {
            peekAt = 0;
            peekNext = null;
            showPeek(false);
        } else if (mode === "spotlight") {
            spot = { x: 50, y: 50, r: spot.r };
            spotSwap = false;
            spotTap = null;
            spotBase = 0;
            spotCircle = n - 1;
            setHint();
            showSpot();
        } else if (mode === "blend") {
            blendInput.value = 50;
            showBlend();
        } else {
            splits = pics.slice(1).map((p, i) => (i + 1) * 100 / n);   // Evenly spaced: 50; 33, 67...
            activeLine = 0;
            showSplit();
        }
    }
    function setHint() {
        const hover = window.matchMedia("(hover: hover)").matches;
        const inner = pics[spotCircle].label;
        hint.textContent = mode === "peek" ? (many ? "Press to see the next picture" : "Press and hold to see Now") :
            mode === "spotlight" ? (hover ? `Move to see ${inner} · Hold the button to swap · Wheel: size` :
                "Drag the circle · Tap it to swap · Pinch: size") : "";
    }
    setMode(opts.mode);

    return {
        setMode: setMode,
        get mode() { return mode; },
        setTiming: function (timing) {
            Object.assign(opts, timing);
            if (mode === "fade") { pausedAt = 0; play(); }
        },
        destroy: function () {
            cancelAnimationFrame(raf);
            sizer.disconnect();
            root.remove();
        }
    };
}

// The ways, in the order their buttons show, with icons (24x24 paths) and titles
export const COMPARE_MODES = ["fade", "blend", "vertical", "horizontal", "spotlight", "peek"];
export const COMPARE_ICONS = {
    fade: "M8 5v14l11-7z",
    vertical: "M3 4h18v16H3zm2 2v12h6V6zm8 0v12h6V6z",
    horizontal: "M3 4h18v16H3zm2 2v5h14V6zm0 7v5h14v-5z",
    peek: "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    spotlight: "M3 4h18v16H3zm2 2v12h14V6zm7 2.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z",
    blend: "M3 17h18v2H3zm0-6h18v2H3zm6-5h6v4h-6zM14 15h4v6h-4z"
};
export const COMPARE_TITLES = {
    fade: "Animated fade",
    blend: "Fade with slider",
    vertical: "Side by side",
    horizontal: "Over/under",
    spotlight: "Spotlight",
    peek: "Press to switch"
};
