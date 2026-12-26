#!/usr/bin/env python3
"""Photos: make the lighter copies the website shows of the photos in each
photo folder, and write the index the map and editor read.

Run from the top of the project:   python3 tools/build_photo_copies.py
(GitHub runs it by itself on every push that changes the photos: see
.github/workflows/plan-images.yml.)

Needs Python 3 and Pillow (pip install Pillow).

Photo folders (FOLDERS below), under assets/images/:
  TownBoundaryMarkers/   photos of the town boundary markers
  photos/                photos of the landmarks (houses, schools, churches...)
  articles/              newspaper articles and clippings, shown in histories
                         (article:Name.jpg), not in the photo collection

Photos can be sorted into subfolders of a photo folder (e.g.
photos/Schools/, photos/Houses/Smith farm/): they're named by their path
within it, e.g. "Schools/District 4.jpg", and the same file name can be used in
different subfolders.

For each photo <path>/<name>.<ext> in a folder, writes:
  <folder>/screen/<path>/<name>.webp   copy the gallery shows (at most 2400 px, much smaller file)
  <folder>/thumbs/<path>/<name>.webp   small copy for tooltips and thumbnails
and app/data/Photos.json: every photo's size, by folder and path, and the
date it first turned up here ("added", YYYY-MM-DD; for showing what's new).
Photos already listed before dates were kept have none.

Which photos belong to which feature isn't decided here: each feature lists its
own (its Photos and Photo fields, set in the editor).

Copies are only remade when a photo is new or has changed (each photo's
fingerprint is kept in the index) or the copy settings below have changed, and
copies whose photo has gone are deleted.
"""

import datetime
import hashlib
import json
import os

from PIL import Image, ImageOps, ImageSequence

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES = os.path.join(ROOT, "assets", "images")
INDEX_FILE = os.path.join(ROOT, "app", "data", "Photos.json")

FOLDERS = ["TownBoundaryMarkers", "photos", "articles"]
IMAGE_TYPES = (".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".gif")
# Animations (an animated GIF): their copies are animated WebPs, smaller than
# still copies as every frame counts, and their index entry says "animated"
ANIM_SCREEN_MAX = 1600
ANIM_SCREEN_QUALITY = 75
ANIM_THUMB_MAX = 600
ANIM_THUMB_QUALITY = 70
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
    os.makedirs(os.path.dirname(path), exist_ok=True)
    copy = img.copy()
    copy.thumbnail((longest, longest), Image.LANCZOS)
    copy.save(path, "WEBP", quality=quality, method=6)


def animation_frames(img):
    """An animation's frames (RGB) and how long each shows (ms), with runs of
    identical frames joined into one"""
    frames, durations = [], []
    for frame in ImageSequence.Iterator(img):
        rgb = frame.convert("RGB")
        ms = frame.info.get("duration", img.info.get("duration", 100)) or 100
        if frames and rgb.tobytes() == frames[-1].tobytes():
            durations[-1] += ms
        else:
            frames.append(rgb)
            durations.append(ms)
    return frames, durations


def save_animated(frames, durations, path, longest, quality):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    small = []
    for frame in frames:
        copy = frame.copy()
        copy.thumbnail((longest, longest), Image.LANCZOS)
        small.append(copy)
    small[0].save(path, "WEBP", save_all=True, append_images=small[1:], duration=durations,
                  loop=0, quality=quality, method=4)


def photos_in(src):
    """Every photo in a photo folder and its subfolders (not the copies), as
    paths within it with / between folders, sorted."""
    found = []
    for here, dirs, files in os.walk(src):
        rel = os.path.relpath(here, src)
        if rel == ".":
            dirs[:] = [d for d in dirs if d not in ("screen", "thumbs")]   # The copies
        dirs.sort()
        for file in files:
            if os.path.splitext(file)[1].lower() in IMAGE_TYPES:
                found.append(file if rel == "." else rel.replace(os.sep, "/") + "/" + file)
    return sorted(found)


def remove_gone(top, keep):
    """Delete the copies (under screen/ or thumbs/) whose photo has gone, and
    any subfolders left empty."""
    for here, dirs, files in os.walk(top, topdown=False):
        rel = os.path.relpath(here, top)
        for copy in files:
            path = copy if rel == "." else rel.replace(os.sep, "/") + "/" + copy
            if os.path.splitext(path)[0] not in keep:
                os.remove(os.path.join(here, copy))
        if here != top and not os.listdir(here):
            os.rmdir(here)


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
    today = datetime.date.today().isoformat()
    for folder in FOLDERS:
        src = os.path.join(IMAGES, folder)
        screen = os.path.join(src, "screen")
        thumbs = os.path.join(src, "thumbs")
        os.makedirs(screen, exist_ok=True)
        os.makedirs(thumbs, exist_ok=True)
        before = old.get("folders", {}).get(folder, {})
        entries = {}
        names = set()
        for file in photos_in(src):
            path = os.path.join(src, *file.split("/"))
            stem = os.path.splitext(file)[0]
            if stem in names:
                print(f"Skipped {folder}/{file}: another photo has the same name")
                continue
            names.add(stem)
            fingerprint = sha1(path)
            prev = before.get(file)
            copies = [os.path.join(screen, *(stem + ".webp").split("/")), os.path.join(thumbs, *(stem + ".webp").split("/"))]
            if prev and prev.get("sha1") == fingerprint and same_settings and all(map(os.path.exists, copies)):
                entries[file] = prev
                continue
            with Image.open(path) as img:
                if getattr(img, "is_animated", False):
                    frames, durations = animation_frames(img)
                    save_animated(frames, durations, copies[0], ANIM_SCREEN_MAX, ANIM_SCREEN_QUALITY)
                    save_animated(frames, durations, copies[1], ANIM_THUMB_MAX, ANIM_THUMB_QUALITY)
                    entries[file] = {"name": stem, "width": img.width, "height": img.height, "sha1": fingerprint,
                                     "animated": True, "frames": len(frames)}
                    added = prev.get("added") if prev else today
                    if added:
                        entries[file]["added"] = added
                    print(f"Copied {folder}/{file} (animated, {len(frames)} frames)")
                    made += 1
                    continue
                img = ImageOps.exif_transpose(img)   # Photos taken sideways stand up
                if img.mode not in ("RGB", "RGBA"):
                    img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
                save_copy(img, copies[0], SCREEN_MAX, SCREEN_QUALITY)
                save_copy(img, copies[1], THUMB_MAX, THUMB_QUALITY)
                entries[file] = {"name": stem, "width": img.width, "height": img.height, "sha1": fingerprint}
                # When it first turned up: kept when the photo is changed; new ones today
                added = prev.get("added") if prev else today
                if added:
                    entries[file]["added"] = added
            print(f"Copied {folder}/{file}")
            made += 1
        # Copies whose photo has gone
        for sub in (screen, thumbs):
            remove_gone(sub, names)
        index["folders"][folder] = entries
    with open(INDEX_FILE, "w", encoding="utf-8") as f:
        json.dump(index, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"{made} photo{'s' if made != 1 else ''} copied; index: {os.path.relpath(INDEX_FILE, ROOT)}")


if __name__ == "__main__":
    main()
