#!/usr/bin/env python3
"""NHDOT plan sheets: turn each page of the NHDOT drawing PDFs into the images
the website shows, and write the list of sheets the map and the editor read.

Run from the top of the project:
    python3 tools/build_nhdot_sheets.py <folder with the PDFs>
e.g.  python3 tools/build_nhdot_sheets.py C:/HampsteadHistoryPDFs/NHDOT

Needs Python 3, Pillow (pip install Pillow) and poppler's pdfinfo and pdftoppm
(on Windows: https://github.com/oschwartz10612/poppler-windows, its bin folder
on the PATH).

Reads:
  tools/nhdot_projects.json        the projects and their drawing sets (PDF links)
  <folder>/<file>.pdf              each set's PDF, named as on the NHDOT site
                                   (e.g. S3187.POP.pdf); missing ones are skipped

Writes:
  assets/images/plans/NHDOT/screen/<file>-p<page>.webp   each page, as the gallery
                                                          and the map show it
  assets/images/plans/NHDOT/thumbs/<file>-p<page>.webp   small copy for thumbnails
  app/data/NHDOTSheets.json                               every sheet: project, set,
                                                          page, image size, PDF link

The PDFs themselves stay where they are (the site links to NHDOT's copies).
Pages are only remade when a PDF has changed (its fingerprint is kept in the
list) or the settings below have changed. Every page is listed, including
title sheets, notes and cross sections: the editor lets you mark the ones
that aren't map sheets.
"""

import hashlib
import json
import os
import subprocess
import sys
import tempfile

from PIL import Image

Image.MAX_IMAGE_PIXELS = None   # Big sheets are expected

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROJECTS_FILE = os.path.join(ROOT, "tools", "nhdot_projects.json")
OUT_DIR = os.path.join(ROOT, "assets", "images", "plans", "NHDOT")
SCREEN_DIR = os.path.join(OUT_DIR, "screen")
THUMBS_DIR = os.path.join(OUT_DIR, "thumbs")
INDEX_FILE = os.path.join(ROOT, "app", "data", "NHDOTSheets.json")
REMOVED_FILE = os.path.join(ROOT, "app", "data", "NHDOTRemoved.json")   # Pages removed in the editor
REMOVED_DIR = os.path.join(OUT_DIR, "removed")                         # Their images

RENDER_DPI = 150       # Pages are drawn at this resolution, then shrunk
SCREEN_MAX = 3600      # Longest side of the screen copy, in pixels (a 22x34" sheet at about 105 dpi)
SCREEN_QUALITY = 72
THUMB_MAX = 600
THUMB_QUALITY = 70
SETTINGS = [RENDER_DPI, SCREEN_MAX, SCREEN_QUALITY, THUMB_MAX, THUMB_QUALITY]


def sha1(path):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def page_count(pdf):
    out = subprocess.run(["pdfinfo", pdf], capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        if line.startswith("Pages:"):
            return int(line.split()[1])
    raise ValueError(f"No page count for {pdf}")


def shrink(img, longest):
    w, h = img.size
    scale = min(1.0, longest / max(w, h))
    if scale < 1:
        img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
    return img


def render_pages(pdf, stem, pages):
    """Each page to screen and thumbnail copies; returns [{page, width, height}]."""
    removed = set()
    if os.path.exists(REMOVED_FILE):
        removed = set(json.load(open(REMOVED_FILE, encoding="utf-8")).get("removed", []))
    out = []
    with tempfile.TemporaryDirectory() as tmp:
        for n in range(1, pages + 1):
            base = os.path.join(tmp, "p")
            subprocess.run(["pdftoppm", "-r", str(RENDER_DPI), "-f", str(n), "-l", str(n),
                            "-png", "-singlefile", pdf, base], check=True)
            img = Image.open(base + ".png")
            img = img.convert("L") if img.mode in ("1", "L", "LA") else img.convert("RGB")
            name = f"{stem}-p{n:03d}.webp"
            base_dir = REMOVED_DIR if name[:-5] in removed else OUT_DIR   # Removed pages stay in removed/
            screen_dir, thumbs_dir = os.path.join(base_dir, "screen"), os.path.join(base_dir, "thumbs")
            os.makedirs(screen_dir, exist_ok=True)
            os.makedirs(thumbs_dir, exist_ok=True)
            screen = shrink(img, SCREEN_MAX)
            screen.save(os.path.join(screen_dir, name), "WEBP", quality=SCREEN_QUALITY, method=6)
            shrink(img, THUMB_MAX).save(os.path.join(thumbs_dir, name), "WEBP", quality=THUMB_QUALITY, method=6)
            out.append({"page": n, "width": screen.width, "height": screen.height})
            os.remove(base + ".png")
            print(f"  page {n} of {pages}")
    return out


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    pdf_dir = sys.argv[1]
    projects = json.load(open(PROJECTS_FILE, encoding="utf-8"))["projects"]
    old = {}
    if os.path.exists(INDEX_FILE):
        for p in json.load(open(INDEX_FILE, encoding="utf-8")).get("projects", []):
            for s in p.get("sets", []):
                old[s["file"]] = s

    index = []
    made = kept = missing = 0
    for p in projects:
        sets = []
        for s in p["sets"]:
            pdf = os.path.join(pdf_dir, s["file"] + ".pdf")
            entry = dict(s)
            if not os.path.exists(pdf):
                if s["file"] in old and old[s["file"]].get("pages"):
                    entry.update({k: old[s["file"]][k] for k in ("sha1", "settings", "pages") if k in old[s["file"]]})
                    print(f"{s['file']}.pdf: not in the folder; keeping its pages from before")
                else:
                    print(f"{s['file']}.pdf: not in the folder; skipped")
                    missing += 1
                sets.append(entry)
                continue
            fingerprint = sha1(pdf)
            before = old.get(s["file"])
            if before and before.get("sha1") == fingerprint and before.get("settings") == SETTINGS and before.get("pages"):
                entry.update(sha1=fingerprint, settings=SETTINGS, pages=before["pages"])
                kept += 1
            else:
                pages = page_count(pdf)
                print(f"{s['file']}.pdf: {pages} pages")
                entry.update(sha1=fingerprint, settings=SETTINGS, pages=render_pages(pdf, s["file"], pages))
                made += 1
            sets.append(entry)
        index.append(dict(p, sets=sets))

    with open(INDEX_FILE, "w", encoding="utf-8") as f:
        json.dump({"note": "Made by tools/build_nhdot_sheets.py; do not edit by hand. Images: assets/images/plans/NHDOT/.",
                   "projects": index}, f, indent=1)
        f.write("\n")
    print(f"Done: {made} PDFs made, {kept} unchanged, {missing} missing. Wrote {os.path.relpath(INDEX_FILE, ROOT)}.")


if __name__ == "__main__":
    main()
