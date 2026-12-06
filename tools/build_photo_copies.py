#!/usr/bin/env python3
"""Photos: make the lighter copies the website shows of the photos in each
photo folder, and write the index the map and editor read.

Run from the top of the project:   python3 tools/build_photo_copies.py
(GitHub runs it by itself on every push that changes the photos: see
.github/workflows/plan-images.yml.)

Needs Python 3 and Pillow (pip install Pillow).

Photo folders (FOLDERS below), under assets/images/:
  TownBoundaryMarkers/   photos of the town boundary markers

For each photo <name>.<ext> in a folder, writes:
  <folder>/screen/<name>.webp   copy the gallery shows (at most 2400 px, much smaller file)
  <folder>/thumbs/<name>.webp   small copy for tooltips and thumbnails
and app/data/Photos.json: every photo's size, by folder and file name.

Which photos belong to which feature isn't decided here: each feature lists its
own (its Photos and Photo fields, set in the editor).

Copies are only remade when a photo is new or has changed (each photo's
fingerprint is kept in the index) or the copy settings below have changed, and
copies whose photo has gone are deleted.
"""

import hashlib
import json
import os

from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES = os.path.join(ROOT, "assets", "images")
INDEX_FILE = os.path.join(ROOT, "app", "data", "Photos.json")

FOLDERS = ["TownBoundaryMarkers"]
IMAGE_TYPES = (".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff")
SCREEN_MAX = 2400      # Longest side of the screen copy, in pixels
SCREEN_QUALITY = 82
THUMB_MAX = 600        # Longest side of a thumbnail
THUMB_QUALITY = 75
COPY_SETTINGS = {"screenMax": SCREEN_MAX, "screenQuality": SCREEN_QUALITY,
                 "thumbMax": THUMB_MAX, "thumbQuality": THUMB_QUALITY}


def sha1(path):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def save_copy(img, path, longest, quality):
    copy = img.copy()
    copy.thumbnail((longest, longest), Image.LANCZOS)
    copy.save(path, "WEBP", quality=quality, method=6)


def main():
    old = {}
    if os.path.exists(INDEX_FILE):
        with open(INDEX_FILE, encoding="utf-8") as f:
            old = json.load(f)
    same_settings = old.get("copySettings") == COPY_SETTINGS
    index = {
        "note": "Made by tools/build_photo_copies.py: don't edit by hand.",
        "copySettings": COPY_SETTINGS,
        "folders": {}
    }
    made = 0
    for folder in FOLDERS:
        src = os.path.join(IMAGES, folder)
        screen = os.path.join(src, "screen")
        thumbs = os.path.join(src, "thumbs")
        os.makedirs(screen, exist_ok=True)
        os.makedirs(thumbs, exist_ok=True)
        before = old.get("folders", {}).get(folder, {})
        entries = {}
        names = set()
        for file in sorted(os.listdir(src)):
            path = os.path.join(src, file)
            stem, ext = os.path.splitext(file)
            if not os.path.isfile(path) or ext.lower() not in IMAGE_TYPES:
                continue
            if stem in names:
                print(f"Skipped {folder}/{file}: another photo has the same name")
                continue
            names.add(stem)
            fingerprint = sha1(path)
            prev = before.get(file)
            copies = [os.path.join(screen, stem + ".webp"), os.path.join(thumbs, stem + ".webp")]
            if prev and prev.get("sha1") == fingerprint and same_settings and all(map(os.path.exists, copies)):
                entries[file] = prev
                continue
            with Image.open(path) as img:
                img = ImageOps.exif_transpose(img)   # Photos taken sideways stand up
                if img.mode not in ("RGB", "RGBA"):
                    img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
                save_copy(img, copies[0], SCREEN_MAX, SCREEN_QUALITY)
                save_copy(img, copies[1], THUMB_MAX, THUMB_QUALITY)
                entries[file] = {"name": stem, "width": img.width, "height": img.height, "sha1": fingerprint}
            made += 1
        # Copies whose photo has gone
        for sub in (screen, thumbs):
            for copy in os.listdir(sub):
                if os.path.splitext(copy)[0] not in names:
                    os.remove(os.path.join(sub, copy))
        index["folders"][folder] = entries
    with open(INDEX_FILE, "w", encoding="utf-8") as f:
        json.dump(index, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"{made} photo{'s' if made != 1 else ''} copied; index: {os.path.relpath(INDEX_FILE, ROOT)}")


if __name__ == "__main__":
    main()
