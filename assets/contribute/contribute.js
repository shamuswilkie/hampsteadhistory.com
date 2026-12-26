// "Contribute" form: feedback, corrections, and photos or postcards to share.
//
// One form for the whole site. The landing page opens it from its buttons
// (data-contribute), the map pages from the envelope button beside Share
// (app/js/share.js). Opening it: openContribute({ kind, about, page }).
//
// What it collects: name, email, optional phone, then either
//   • feedback or a correction (a message, and what it's about), or
//   • a photo or postcard: up to 3 files (front and back, say) and what's
//     known about it, in the photo catalog's terms (what it shows, address,
//     year, type, where it came from, the "Contributed by" credit, what's
//     printed or written on it), with permission to show it.
//
// Where it goes: a Google Apps Script web app in the site owner's Google
// account (tools/contribute-apps-script/Code.gs, set up as its README says).
// It adds a row to a Google Sheet, saves the files in a private Drive folder,
// and emails the owner. Its web app address goes in ENDPOINT below; until
// then the form says submissions aren't switched on yet.
//
// The files go as text inside the message (base64), so a submission can be
// about 30 MB at most; bigger files: the form asks them to say so in a
// message, and we send them a link to upload to.
//
// Spam: a hidden field people don't see and bots fill in, and a minimum time
// on the form (checked by the script). No outside CAPTCHA script.
//
// Name, email and phone are remembered in this browser for next time.

const ENDPOINT = "https://script.google.com/macros/s/AKfycbwbAmXTcd0xA_VQGgReLm0CcqEzDKwOXVejo547Z7Nupp3IaULC7XDzDBA_-hdVxD6tiw/exec";   // The Apps Script web app address (…/exec)

const MAX_FILES = 3;
const MAX_BYTES = 30 * 1024 * 1024;   // All files together
const TYPES = ["Photograph", "Postcard", "Book or booklet page", "Newspaper clipping", "Portrait", "Drawing or painting", "Map", "Document", "Other"];
const REMEMBER = "hampsteadHistory.contributor";

let dialog = null;
let opened = 0;
let sending = false;

function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function remembered() {
    try { return JSON.parse(localStorage.getItem(REMEMBER)) || {}; } catch (err) { return {}; }
}

function build() {
    dialog = document.createElement("dialog");
    dialog.className = "contribute";
    dialog.setAttribute("aria-labelledby", "contribute-title");
    dialog.innerHTML = `
        <form class="contribute-form" novalidate>
            <div class="contribute-head">
                <h2 id="contribute-title">Contribute to Hampstead History</h2>
                <button type="button" class="contribute-close" data-close aria-label="Close">×</button>
            </div>
            <div class="contribute-body">
                <p class="contribute-intro">Send us a comment or correction, or contribute an old photo or postcard of Hampstead.</p>

                <fieldset class="contribute-you">
                    <legend>About you</legend>
                    <label>Name <span class="req">*</span><input name="name" autocomplete="name" required></label>
                    <label>Email <span class="req">*</span><input name="email" type="email" autocomplete="email" required></label>
                    <label>Phone <span class="opt">(optional)</span><input name="phone" type="tel" autocomplete="tel"></label>
                </fieldset>

                <fieldset class="contribute-kind">
                    <legend>What are you sending?</legend>
                    <label class="contribute-choice"><input type="radio" name="kind" value="feedback" checked> Feedback or a correction</label>
                    <label class="contribute-choice"><input type="radio" name="kind" value="photo"> A photo or postcard to contribute</label>
                </fieldset>

                <div class="contribute-part" data-part="feedback">
                    <label>What is it about? <span class="opt">(a photo, place or page; optional)</span><input name="about"></label>
                    <label>Your message <span class="req">*</span><textarea name="message" rows="6"></textarea></label>
                </div>

                <div class="contribute-part" data-part="photo" hidden>
                    <div class="contribute-note">
                        <strong>Please send the highest-resolution copy you have.</strong>
                        Scan at 600 dpi or more if you can (a phone photo is fine if that's what you have), and include the back of a postcard or photo if anything is written or printed on it.
                        Up to ${MAX_FILES} files, ${MAX_BYTES / 1024 / 1024} MB in all. Files too big for this form? Say so in the notes and we'll send you a link to upload them.
                    </div>
                    <label>Files <span class="req">*</span><input name="files" type="file" multiple accept="image/*,.tif,.tiff,.pdf,.heic"></label>
                    <div class="contribute-files" aria-live="polite"></div>

                    <label>What does it show? <span class="req">*</span><input name="subject" placeholder="e.g. Randall's Store, looking north on Main Street"></label>
                    <div class="contribute-row">
                        <label>Address or location<input name="address" placeholder="e.g. 54 Main Street"></label>
                        <label>Year or rough date<input name="year" placeholder="e.g. 1906, c. 1920s"></label>
                    </div>
                    <div class="contribute-row">
                        <label>Type<select name="type"><option value="">Choose…</option>${TYPES.map(t => `<option>${esc(t)}</option>`).join("")}</select></label>
                        <label>Photographer or publisher <span class="opt">(if known)</span><input name="publisher"></label>
                    </div>
                    <label>Where did it come from?<input name="origin" placeholder="e.g. my grandmother's album, bought at a yard sale"></label>
                    <label>"Contributed by" credit <span class="opt">(as you'd like it shown)</span><input name="credit" placeholder="e.g. the Smith family"></label>
                    <label>Anything written or printed on it?<textarea name="printed" rows="2"></textarea></label>
                    <label>Anything else we should know?<textarea name="notes" rows="3"></textarea></label>
                    <label class="contribute-check"><input type="checkbox" name="permission"> <span>I own this image or have permission to share it, and I give Hampstead History permission to show it on hampsteadhistory.com with the credit above. <span class="req">*</span></span></label>
                </div>

                <label class="contribute-trap" aria-hidden="true">Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label>
                <p class="contribute-privacy">We use your name, email and phone only to contact you about what you send. They are never shown on the site.</p>
            </div>
            <div class="contribute-foot">
                <div class="contribute-status" role="status" aria-live="polite"></div>
                <button type="button" data-close>Cancel</button>
                <button type="submit" class="contribute-send">Send</button>
            </div>
        </form>`;
    document.body.appendChild(dialog);

    const form = dialog.querySelector("form");
    form.addEventListener("change", e => {
        if (e.target.name === "kind") showKind(e.target.value);
        if (e.target.name === "files") listFiles();
    });
    form.addEventListener("submit", e => { e.preventDefault(); send(); });
    dialog.addEventListener("click", e => {
        if (e.target.closest("[data-close]")) close();
        else if (e.target === dialog) close();   // The backdrop
    });
    dialog.addEventListener("cancel", e => { if (sending) e.preventDefault(); });
}

function showKind(kind) {
    dialog.querySelectorAll("[data-part]").forEach(p => { p.hidden = p.dataset.part !== kind; });
}

function filesOf() {
    return [...dialog.querySelector('[name="files"]').files];
}

function sizeText(n) {
    return n > 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
}

function listFiles() {
    const files = filesOf();
    const total = files.reduce((n, f) => n + f.size, 0);
    const box = dialog.querySelector(".contribute-files");
    box.innerHTML = files.map(f => `<div>${esc(f.name)} <span>${sizeText(f.size)}</span></div>`).join("") +
        (files.length > MAX_FILES ? `<div class="bad">Please choose at most ${MAX_FILES} files.</div>` : "") +
        (total > MAX_BYTES ? `<div class="bad">That's ${sizeText(total)}, more than this form can take (${MAX_BYTES / 1024 / 1024} MB). Send fewer or smaller files, or tell us in the notes and we'll send you an upload link.</div>` : "");
}

export function openContribute(options = {}) {
    if (!dialog) build();
    const form = dialog.querySelector("form");
    if (!dialog.open) {
        form.reset();
        const me = remembered();
        ["name", "email", "phone"].forEach(k => { if (me[k]) form.elements[k].value = me[k]; });
        dialog.querySelector(".contribute-files").innerHTML = "";
        status("");
        form.hidden = false;
        dialog.querySelector(".contribute-done")?.remove();
    }
    const kind = options.kind === "photo" ? "photo" : "feedback";
    form.querySelector(`[name="kind"][value="${kind}"]`).checked = true;
    showKind(kind);
    if (options.about) form.elements.about.value = options.about;
    dialog.dataset.page = options.page || location.href;
    opened = Date.now();
    if (!ENDPOINT) status("Submissions aren't switched on yet. Please check back soon.", true);
    if (!dialog.open) dialog.showModal();
    (form.elements.name.value ? (kind === "photo" ? form.elements.files : form.elements.message) : form.elements.name).focus();
}

function close() {
    if (sending) return;
    dialog.close();
}

function status(text, bad) {
    const el = dialog.querySelector(".contribute-status");
    el.textContent = text;
    el.classList.toggle("bad", !!bad);
}

function readFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

async function send() {
    if (sending) return;
    const form = dialog.querySelector("form");
    const v = name => (form.elements[name].value || "").trim();
    const kind = form.querySelector('[name="kind"]:checked').value;
    const problem = (field, text) => { status(text, true); form.elements[field].focus(); return false; };

    if (!v("name")) return problem("name", "Please give your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("email"))) return problem("email", "Please give an email address we can reach you at.");
    const files = filesOf();
    if (kind === "feedback" && !v("message")) return problem("message", "Please write your message.");
    if (kind === "photo") {
        if (!files.length) return problem("files", "Please choose the photo's file (or files).");
        if (files.length > MAX_FILES) return problem("files", `Please choose at most ${MAX_FILES} files.`);
        if (files.reduce((n, f) => n + f.size, 0) > MAX_BYTES) return problem("files", `The files are more than ${MAX_BYTES / 1024 / 1024} MB together. Send fewer or smaller ones, or tell us in the notes and we'll send an upload link.`);
        if (!v("subject")) return problem("subject", "Please say what the photo shows (as best you know).");
        if (!form.elements.permission.checked) return problem("permission", "Please tick the permission box, if you can.");
    }
    if (!ENDPOINT) { status("Submissions aren't switched on yet. Please check back soon.", true); return; }

    try { localStorage.setItem(REMEMBER, JSON.stringify({ name: v("name"), email: v("email"), phone: v("phone") })); } catch (err) { /* Private browsing */ }

    sending = true;
    const controls = [...form.querySelectorAll("button, input, select, textarea")];
    const wasDisabled = controls.map(el => el.disabled);
    controls.forEach(el => { el.disabled = true; });
    status(kind === "photo" ? "Sending… (big files can take a minute)" : "Sending…");
    try {
        const payload = {
            kind, name: v("name"), email: v("email"), phone: v("phone"),
            website: v("website"), seconds: Math.round((Date.now() - opened) / 1000),
            page: dialog.dataset.page || location.href, browser: navigator.userAgent
        };
        if (kind === "feedback") Object.assign(payload, { about: v("about"), message: v("message") });
        else {
            Object.assign(payload, {
                subject: v("subject"), address: v("address"), year: v("year"), type: v("type"),
                publisher: v("publisher"), origin: v("origin"), credit: v("credit"),
                printed: v("printed"), notes: v("notes"), permission: true
            });
            payload.files = [];
            for (const f of files) payload.files.push({ name: f.name, type: f.type || "application/octet-stream", data: await readFile(f) });
        }
        // Sent as plain text, so the browser sends it straight to Google without asking first
        const response = await fetch(ENDPOINT, { method: "POST", body: JSON.stringify(payload) });
        const result = await response.json();
        if (!result.ok) throw new Error(result.error || "Not accepted");
        done(kind);
    } catch (err) {
        status("Sorry, that didn't go through (" + (err.message || err) + "). Please try again in a little while.", true);
    } finally {
        sending = false;
        controls.forEach((el, i) => { el.disabled = wasDisabled[i]; });
    }
}

function done(kind) {
    const form = dialog.querySelector("form");
    form.hidden = true;
    const box = document.createElement("div");
    box.className = "contribute-done";
    box.innerHTML = `
        <h2>Thank you!</h2>
        <p>${kind === "photo" ? "We've received your photo. We'll be in touch if we have questions, and let you know when it's on the site." : "We've received your message. We'll be in touch if we need to follow up."}</p>
        <div class="contribute-foot"><button type="button" data-close>Close</button></div>`;
    dialog.appendChild(box);
    box.querySelector("button").focus();
}

// Buttons on content pages: <button data-contribute="photo">…</button>
document.addEventListener("click", e => {
    const button = e.target.closest("[data-contribute]");
    if (!button) return;
    e.preventDefault();
    openContribute({ kind: button.dataset.contribute });
});

window.HHContribute = { open: openContribute };
