// Histories (landmarks' written histories, history.js) are Markdown: plain text
// with a little marking, kept in content/landmarks/<id>.md. This turns it
// into HTML for the reading panel and the editor's preview.
//
// What it understands:
//   # Heading, ## Smaller heading, ### Smaller still
//   A blank line between paragraphs
//   **bold**, *italic* (or _italic_)
//   - a list item (or * item), 1. a numbered item
//   > a quotation
//   --- on a line of its own: a dividing line
//   [words](https://...)         a link to another website (opens in a new tab)
//   [words](photo:Name.jpg)      opens that photo of the landmark in the gallery
//   [words](landmark:12)         goes to landmark 12 on the map
//   [words](plan:D-12345)        shows that plan on the map, with its images
//   [words](basemap:Chace Hampstead (1857))   switches the map to that basemap
//   ![caption](photo:Name.jpg)   the photo itself, with its caption under it
//   ![caption](article:Name.jpg) a newspaper article or clipping (assets/images/articles/),
//                                the same way ([words](article:Name.jpg) opens it)
//   a footnote mark[^1], and anywhere (usually at the end) its note:
//   [^1]: Noyes, A Memorial of the Town of Hampstead (1899), p. 231.
//
// Everything else is shown as written: any HTML in the text is shown as text,
// never run. The special links come out as <a data-link="photo" data-target=...>
// for the page to act on.

const SPECIAL = ["photo", "article", "landmark", "plan", "basemap"];

export function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// A link's address: { kind, target } for the special ones and websites, or null
// (anything else, e.g. javascript:, is left as plain words)
function linkOf(href) {
    href = href.trim();
    const m = /^([a-z]+):(.*)$/i.exec(href);
    if (!m) return null;
    const kind = m[1].toLowerCase();
    if (SPECIAL.includes(kind)) return { kind: kind, target: m[2].trim() };
    if (kind === "http" || kind === "https" || kind === "mailto") return { kind: "web", target: href };
    return null;
}

// [text](href), allowing one level of brackets inside the address, e.g.
// basemap:Chace Hampstead (1857)
const LINK = /(!?)\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)/g;

// Bold, italic, links and footnote marks within one block's text
function inline(text, ctx) {
    // Links and images first, kept aside so their words aren't re-marked
    const kept = [];
    const keep = html => "\u0000" + (kept.push(html) - 1) + "\u0000";
    text = text.replace(LINK, function (all, bang, words, href) {
        const link = linkOf(href);
        if (bang) {
            if (link && (link.kind === "photo" || link.kind === "article")) return keep(ctx.image(link.target, words, link.kind));
            if (link && link.kind === "web" && /^https:/i.test(link.target)) {
                return keep(`<span class="md-figure"><img src="${esc(link.target)}" alt="${esc(words)}" loading="lazy">${words ? `<span class="md-caption">${inlineText(words, ctx)}</span>` : ""}</span>`);
            }
            return all;
        }
        if (!link) return all;
        const label = inlineText(words || link.target, ctx);
        if (link.kind === "web") return keep(`<a href="${esc(link.target)}" target="_blank" rel="noopener">${label}</a>`);
        return keep(`<a href="#" class="md-link md-link-${link.kind}" data-link="${link.kind}" data-target="${esc(link.target)}">${label}</a>`);
    });
    // Footnote marks
    text = text.replace(/\[\^([^\]\s]+)\]/g, (all, name) => keep(ctx.noteMark(name)));
    return inlineText(text, ctx).replace(/\u0000(\d+)\u0000/g, (all, i) => kept[Number(i)]);
}

function inlineText(text, ctx) {
    let html = esc(text);
    html = html.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/(^|[^*\w])\*(?=\S)([\s\S]*?\S)\*(?![*\w])/g, "$1<em>$2</em>");
    html = html.replace(/(^|[^_\w])_(?=\S)([\s\S]*?\S)_(?![_\w])/g, "$1<em>$2</em>");
    html = html.replace(/ {2,}\n|\\\n/g, "<br>");   // A line ending in two spaces (or \) breaks there
    return html;
}

// options:
//   image(file, caption): the HTML for ![caption](photo:file) (inline: it sits
//     in a paragraph, so a <span class="md-figure">, made a block by its CSS)
// Returns { html, words }
export function renderMarkdown(text, options) {
    options = options || {};
    const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");

    // Footnotes: "[^name]: text" (later lines indented by spaces carry on)
    const notes = new Map();
    const body = [];
    for (let i = 0; i < lines.length; i++) {
        const m = /^\[\^([^\]\s]+)\]:\s*(.*)$/.exec(lines[i]);
        if (!m) { body.push(lines[i]); continue; }
        let note = m[2];
        while (i + 1 < lines.length && /^ {2,}\S/.test(lines[i + 1])) note += " " + lines[++i].trim();
        notes.set(m[1], note);
    }
    const order = [];   // Footnotes in the order they're first marked
    const ctx = {
        image: options.image || ((file, caption) => esc(caption || file)),
        noteMark: function (name) {
            if (!notes.has(name)) return esc(`[^${name}]`);
            let n = order.indexOf(name) + 1;
            if (!n) n = order.push(name);
            return `<sup class="md-note-mark"><a href="#" data-note="${n}" id="md-ref-${n}">${n}</a></sup>`;
        }
    };

    // Blocks
    const out = [];
    let para = [], list = null, quote = [];
    const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join("\n"), ctx)}</p>`); para = []; } };
    const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.map(t => `<li>${inline(t, ctx)}</li>`).join("")}</${list.tag}>`); list = null; } };
    const flushQuote = () => {
        if (!quote.length) return;
        const paras = quote.join("\n").split(/\n\s*\n/).filter(t => t.trim());
        out.push(`<blockquote>${paras.map(t => `<p>${inline(t, ctx)}</p>`).join("")}</blockquote>`);
        quote = [];
    };
    const flushAll = () => { flushPara(); flushList(); flushQuote(); };

    body.forEach(function (line) {
        let m;
        if (/^\s*>/.test(line)) { flushPara(); flushList(); quote.push(line.replace(/^\s*> ?/, "")); return; }
        flushQuote();
        if (!line.trim()) { flushPara(); flushList(); return; }
        if ((m = /^(#{1,3})\s+(.*?)\s*#*\s*$/.exec(line))) {
            flushAll();
            const level = m[1].length + 1;   // # is the panel's biggest heading (h2), the landmark's name being h1
            out.push(`<h${level}>${inline(m[2], ctx)}</h${level}>`);
            return;
        }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flushAll(); out.push("<hr>"); return; }
        if ((m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
            flushPara();
            const tag = /\d/.test(m[1]) ? "ol" : "ul";
            if (list && list.tag !== tag) flushList();
            if (!list) list = { tag: tag, items: [] };
            list.items.push(m[2]);
            return;
        }
        if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += "\n" + line.trim(); return; }   // An item carried on
        flushList();
        para.push(line);
    });
    flushAll();

    // The notes, numbered as marked (notes never marked are left out)
    if (order.length) {
        out.push(`<section class="md-notes"><h2>Notes</h2><ol>${order.map((name, i) =>
            `<li id="md-note-${i + 1}">${inline(notes.get(name), Object.assign({}, ctx, { noteMark: n => esc(`[^${n}]`) }))} <a href="#" class="md-note-back" data-ref="${i + 1}" title="Back to the text">↩</a></li>`).join("")}</ol></section>`);
    }
    const words = (String(text || "").match(/[A-Za-z0-9'’]+/g) || []).length;
    return { html: out.join("\n"), words: words };
}
