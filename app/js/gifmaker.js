// Then & Now GIFs (the editor's Then & Now dialog, edit.js): the same fade the
// website shows (assets/gallery/compare.js), as an animated GIF to post
// elsewhere (Facebook...). Made in the browser, nothing sent anywhere.
//
//   const blob = await makeFadeGif([thenPixels, (then2Pixels,) nowPixels], {
//       width, height,           // all ImageData at this size
//       hold: 1.6, fade: 4,      // seconds
//       fps: 5,                  // frames a second while fading
//       dither: false,           // smoother fades, bigger file
//       onProgress: f => ...     // 0 to 1
//   });
//
// Two pictures: starts on Then, fades to Now, holds, fades back, holds, and
// loops forever (the fade back reuses the fade's frames, so the file is about
// half what a frame-by-frame GIF is). Three (Then, Then2, Now): Then fades to
// Then2, Then2 to Now, Now back to Then. Each hold is one frame shown for the
// hold's time. One palette of 256 colours serves every frame, chosen (median
// cut) from the pictures and the blends between them.

export async function makeFadeGif(images, options) {
    if (!Array.isArray(images)) { images = [images, options]; options = arguments[2]; }   // (then, now, options)
    const o = Object.assign({ hold: 1.6, fade: 4, fps: 5, dither: false, onProgress: () => {} }, options);
    const w = o.width, h = o.height, n = w * h;
    const data = images.map(d => d.data);
    const steps = Math.max(1, Math.round(o.fade * o.fps));
    // The fades: Then to Now (and back by the same frames), or round the three
    const fades = data.length === 2 ? [[0, 1]] : data.map((d, i) => [i, (i + 1) % data.length]);

    // The palette: from samples of the pictures and of their blends
    const samples = [];
    const stride = Math.max(1, Math.floor(n / 25000 * fades.length));
    for (const [ia, ib] of fades) {
        const A = data[ia], B = data[ib];
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
            for (let p = 0; p < n; p += stride) {
                const i = p * 4;
                samples.push(
                    Math.round(A[i] + (B[i] - A[i]) * t),
                    Math.round(A[i + 1] + (B[i + 1] - A[i + 1]) * t),
                    Math.round(A[i + 2] + (B[i + 2] - A[i + 2]) * t));
            }
        }
    }
    const palette = medianCut(Int32Array.from(samples), 256);
    const nearest = nearestFinder(palette);

    // Frames: each picture (held), and each fade's in-betweens
    const frames = [];      // Encoded
    const still = [];       // Picture i's frame
    const between = [];     // Fade f's in-between frames, in order
    const pixels = new Uint8Array(n);
    const err = o.dither ? [new Float32Array((w + 2) * 3), new Float32Array((w + 2) * 3)] : null;
    const jobs = [];
    data.forEach((d, i) => jobs.push({ a: i, b: i, t: 0, still: i }));
    fades.forEach(([ia, ib], f) => { between[f] = []; for (let k = 1; k < steps; k++) jobs.push({ a: ia, b: ib, t: k / steps, fade: f }); });
    for (let j = 0; j < jobs.length; j++) {
        const job = jobs[j];
        const A = data[job.a], B = data[job.b], t = job.t;
        if (err) { err[0].fill(0); err[1].fill(0); }
        for (let y = 0; y < h; y++) {
            const cur = err && err[y & 1], next = err && err[(y + 1) & 1];
            if (next) next.fill(0);
            for (let x = 0; x < w; x++) {
                const p = y * w + x, i = p * 4;
                let r = A[i] + (B[i] - A[i]) * t;
                let g = A[i + 1] + (B[i + 1] - A[i + 1]) * t;
                let b = A[i + 2] + (B[i + 2] - A[i + 2]) * t;
                if (cur) {
                    const e = (x + 1) * 3;
                    r += cur[e]; g += cur[e + 1]; b += cur[e + 2];
                }
                const c = nearest(r, g, b);
                pixels[p] = c;
                if (cur) {
                    // Floyd-Steinberg: the rounding error spread to the pixels ahead
                    const er = r - palette[c * 3], eg = g - palette[c * 3 + 1], eb = b - palette[c * 3 + 2];
                    const e = (x + 1) * 3;
                    cur[e + 3] += er * 7 / 16; cur[e + 4] += eg * 7 / 16; cur[e + 5] += eb * 7 / 16;
                    next[e - 3] += er * 3 / 16; next[e - 2] += eg * 3 / 16; next[e - 1] += eb * 3 / 16;
                    next[e] += er * 5 / 16; next[e + 1] += eg * 5 / 16; next[e + 2] += eb * 5 / 16;
                    next[e + 3] += er / 16; next[e + 4] += eg / 16; next[e + 5] += eb / 16;
                }
            }
        }
        frames.push(lzwEncode(pixels, 8));
        if (job.still != null) still[job.still] = frames.length - 1;
        else between[job.fade].push(frames.length - 1);
        o.onProgress((j + 1) / jobs.length);
        await new Promise(r => setTimeout(r, 0));   // Lets the page show the progress
    }

    // Order and timing: each picture held, then the fade to the next
    const frameTime = Math.max(2, Math.round(100 / o.fps));   // Hundredths of a second
    const holdTime = Math.max(2, Math.round(o.hold * 100));
    const order = [];
    if (data.length === 2) {
        order.push([still[0], holdTime]);
        between[0].forEach(k => order.push([k, frameTime]));
        order.push([still[1], holdTime]);
        between[0].slice().reverse().forEach(k => order.push([k, frameTime]));
    } else {
        fades.forEach(([ia], f) => {
            order.push([still[ia], holdTime]);
            between[f].forEach(k => order.push([k, frameTime]));
        });
    }

    const parts = [];
    const bytes = arr => parts.push(arr instanceof Uint8Array ? arr : Uint8Array.from(arr));
    const word = v => [v & 255, (v >> 8) & 255];
    bytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);                     // GIF89a
    bytes([...word(w), ...word(h), 0xF7, 0, 0]);                      // Screen, with a 256-colour table
    const table = new Uint8Array(768);
    table.set(palette.subarray(0, 768));
    bytes(table);
    bytes([0x21, 0xFF, 0x0B, ...Array.from("NETSCAPE2.0", c => c.charCodeAt(0)), 0x03, 0x01, 0, 0, 0]);   // Loop forever
    for (const [k, delay] of order) {
        bytes([0x21, 0xF9, 0x04, 0x00, ...word(delay), 0, 0]);       // Its time on screen
        bytes([0x2C, 0, 0, 0, 0, ...word(w), ...word(h), 0x00]);      // The whole picture
        bytes(frames[k]);
    }
    bytes([0x3B]);
    return new Blob(parts, { type: "image/gif" });
}

// ---------- Palette ----------

// count colours that stand for the samples ([r, g, b, r, g, b...]): boxes of
// colours split at the median of their widest channel, each box's average.
// Returns 768 numbers (unused entries black).
function medianCut(samples, count) {
    const total = samples.length / 3;
    let boxes = [{ idx: Uint32Array.from({ length: total }, (_, i) => i) }];
    const range = function (box) {
        let best = -1, chan = 0;
        for (let c = 0; c < 3; c++) {
            let lo = 255, hi = 0;
            for (const i of box.idx) { const v = samples[i * 3 + c]; if (v < lo) lo = v; if (v > hi) hi = v; }
            if (hi - lo > best) { best = hi - lo; chan = c; }
        }
        box.range = best; box.chan = chan;
    };
    boxes.forEach(range);
    while (boxes.length < count) {
        // Split the box with the most spread (weighted by how many it holds)
        let pick = -1, score = 0;
        boxes.forEach((b, i) => { const s = b.range * Math.sqrt(b.idx.length); if (b.idx.length > 1 && s > score) { score = s; pick = i; } });
        if (pick < 0) break;
        const box = boxes[pick];
        const c = box.chan;
        const sorted = Array.from(box.idx).sort((a, b) => samples[a * 3 + c] - samples[b * 3 + c]);
        const mid = sorted.length >> 1;
        const a = { idx: Uint32Array.from(sorted.slice(0, mid)) }, b = { idx: Uint32Array.from(sorted.slice(mid)) };
        range(a); range(b);
        boxes.splice(pick, 1, a, b);
    }
    const out = new Uint8Array(768);
    boxes.forEach(function (box, k) {
        let r = 0, g = 0, b = 0;
        for (const i of box.idx) { r += samples[i * 3]; g += samples[i * 3 + 1]; b += samples[i * 3 + 2]; }
        const m = box.idx.length || 1;
        out[k * 3] = Math.round(r / m); out[k * 3 + 1] = Math.round(g / m); out[k * 3 + 2] = Math.round(b / m);
    });
    return out;
}

// The palette entry nearest a colour, remembered by its 6-bit-a-channel cell
function nearestFinder(palette) {
    const cache = new Int16Array(1 << 18).fill(-1);
    return function (r, g, b) {
        r = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        g = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        b = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
        let c = cache[key];
        if (c >= 0) return c;
        let best = Infinity;
        for (let k = 0; k < 256; k++) {
            const dr = palette[k * 3] - r, dg = palette[k * 3 + 1] - g, db = palette[k * 3 + 2] - b;
            const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;   // Green counts most to the eye
            if (d < best) { best = d; c = k; }
        }
        cache[key] = c;
        return c;
    };
}

// ---------- LZW (the GIF's compression) ----------

// A frame's colour indexes as GIF image data: the code size, then the codes
// in blocks of up to 255 bytes, then the end block
function lzwEncode(pixels, minCodeSize) {
    const HSIZE = 5003, BITS = 12, MAXMAX = 1 << BITS;
    const htab = new Int32Array(HSIZE), codetab = new Int32Array(HSIZE);
    const out = [minCodeSize];
    let block = [];
    let accum = 0, bits = 0;
    const initBits = minCodeSize + 1;
    const clearCode = 1 << minCodeSize, eofCode = clearCode + 1;
    let nBits = initBits, maxcode = (1 << nBits) - 1, freeEnt = clearCode + 2, clearFlag = false;

    const flushBlock = function () {
        if (!block.length) return;
        out.push(block.length);
        for (const v of block) out.push(v);
        block = [];
    };
    const byte = function (v) { block.push(v); if (block.length === 255) flushBlock(); };
    const output = function (code) {
        accum |= code << bits;
        bits += nBits;
        while (bits >= 8) { byte(accum & 255); accum >>>= 8; bits -= 8; }
        if (freeEnt > maxcode || clearFlag) {
            if (clearFlag) { nBits = initBits; maxcode = (1 << nBits) - 1; clearFlag = false; }
            else { nBits++; maxcode = nBits === BITS ? MAXMAX : (1 << nBits) - 1; }
        }
        if (code === eofCode) {
            while (bits > 0) { byte(accum & 255); accum >>>= 8; bits -= 8; }
            flushBlock();
        }
    };

    let hshift = 0;
    for (let f = HSIZE; f < 65536; f *= 2) hshift++;
    hshift = 8 - hshift;
    htab.fill(-1);
    output(clearCode);
    let ent = pixels[0];
    outer: for (let p = 1; p < pixels.length; p++) {
        const c = pixels[p];
        const fcode = (c << BITS) + ent;
        let i = (c << hshift) ^ ent;
        if (htab[i] === fcode) { ent = codetab[i]; continue; }
        if (htab[i] >= 0) {
            const disp = i === 0 ? 1 : HSIZE - i;
            do {
                i -= disp;
                if (i < 0) i += HSIZE;
                if (htab[i] === fcode) { ent = codetab[i]; continue outer; }
            } while (htab[i] >= 0);
        }
        output(ent);
        ent = c;
        if (freeEnt < MAXMAX) {
            codetab[i] = freeEnt++;
            htab[i] = fcode;
        } else {
            htab.fill(-1);
            freeEnt = clearCode + 2;
            clearFlag = true;
            output(clearCode);
        }
    }
    output(ent);
    output(eofCode);
    out.push(0);   // End of the image data
    return Uint8Array.from(out);
}
