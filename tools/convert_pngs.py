#!/usr/bin/env python3
"""PNG images to JPEG: converts every PNG in the image folders to a
high-quality JPEG of the same name, deletes the PNG, and points everything
that named the PNG at the JPEG instead.

PNG scans and photos are often several times larger than a JPEG that looks the
same, and the originals go up to the website (anyone opening an original
downloads it). Keep your own originals somewhere else: the PNGs are deleted
here.

Run from the top of the project:   python3 tools/convert_pngs.py
(GitHub runs it by itself before making the website's copies, on every push
that changes the images: see .github/workflows/plan-images.yml. The editor can
also convert photos as they're added.) Add --dry-run to only list what would
change.

Needs Python 3 and Pillow (pip install Pillow).

Image folders (FOLDERS below), under assets/images/:
  plans/deeds/           the Registry of Deeds plan scans (only the folder
                         itself: not its screen/ or thumbs/ folders)
  TownBoundaryMarkers/   boundary marker photos, and their subfolders
  photos/                the photos (landmarks and photo locations), and their subfolders

What's updated to name the JPEG:
  app/data/TownBoundaryMarkers.geojson, app/data/Landmarks.geojson,
  app/data/PhotoLocations.geojson
                         the features' Photos and Photo fields
  content/landmarks/*.md photo: links and pictures in the histories
  app/data/Photos.json, app/data/PlanImages.json
                         the indexes of the website's copies (with the JPEG's
                         fingerprint, so the copies already made from the PNG
                         are kept rather than made again from the JPEG)

A PNG whose JPEG name is already taken by another file isn't converted, and is
listed at the end.
"""

import hashlib
import json
import os
import re
import sys

from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES = os.path.join(ROOT, "assets", "images")
DATA = os.path.join(ROOT, "app", "data")
HISTORIES = os.path.join(ROOT, "content", "landmarks")

# Folder -> (look in subfolders?, the data files whose Photos/Photo name its photos)
FOLDERS = {
    "plans/deeds": (False, []),   # The Registry of Deeds plan scans
    "TownBoundaryMarkers": (True, ["TownBoundaryMarkers.geojson"]),
    "photos": (True, ["Landmarks.geojson", "PhotoLocations.geojson"]),   # Photo locations show the landmarks' photos
    "articles": (True, []),       # Newspaper articles (named in histories: article:Name.jpg)
}
SKIP_DIRS = {"screen", "thumbs", "NHDOT", "removed", "backups"}   # Copies and such, at a folder's top
JPEG_QUALITY = 92        # Looks the same as the PNG
JPEG_SUBSAMPLING = 0     # Full colour detail (4:4:4): keeps fine coloured lines crisp


def sha1(path):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def pngs_in(folder, deep):
    """The PNGs in an image folder, as paths within it with / between folders."""
    top = os.path.join(IMAGES, folder)
    found = []
    if not os.path.isdir(top):
        return found
    for here, dirs, files in os.walk(top):
        rel = os.path.relpath(here, top)
        if rel == ".":
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS] if deep else []
        for file in files:
            if file.lower().endswith(".png"):
                found.append(file if rel == "." else rel.replace(os.sep, "/") + "/" + file)
    return sorted(found)


def convert(src, dst):
    with Image.open(src) as img:
        img = ImageOps.exif_transpose(img)
        icc = img.info.get("icc_profile")
        if img.mode in ("RGBA", "LA", "P", "PA") or "transparency" in img.info:
            img = img.convert("RGBA")
            flat = Image.new("RGB", img.size, "white")   # JPEGs have no see-through parts
            flat.paste(img, mask=img.getchannel("A"))
            img = flat
        elif img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        extra = {"icc_profile": icc} if icc else {}
        img.save(dst, "JPEG", quality=JPEG_QUALITY, subsampling=JPEG_SUBSAMPLING, optimize=True, **extra)


def rename_in_list(value, renames):
    """A Photos field ("a.png,b.jpg") with renamed items; unchanged if none."""
    if not isinstance(value, str):
        return value
    items = [s.strip() for s in re.split(r"[;,]", value)]
    if not any(s in renames for s in items):
        return value
    return ",".join(renames.get(s, s) for s in items if s)


def update_geojson(path, renames):
    """Photos and Photo fields, changed in place in the file's own layout (one
    feature per line, as the editor writes it)."""
    if not renames or not os.path.exists(path):
        return 0
    with open(path, encoding="utf-8") as f:
        text = f.read()
    changed = 0

    def fix(m):
        nonlocal changed
        key, sep, value = m.group(1), m.group(2), json.loads(m.group(3))
        new = rename_in_list(value, renames) if key == "Photos" else renames.get(value, value)
        if new == value:
            return m.group(0)
        changed += 1
        return f'"{key}"{sep}' + json.dumps(new, ensure_ascii=False)

    text = re.sub(r'"(Photos|Photo)"(\s*:\s*)("(?:[^"\\]|\\.)*")', fix, text)
    if changed and not DRY:
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(text)
    return changed


def update_histories(renames):
    """photo:name links and pictures in the landmarks' histories."""
    if not renames or not os.path.isdir(HISTORIES):
        return 0
    changed = 0
    for file in sorted(os.listdir(HISTORIES)):
        if not file.endswith(".md"):
            continue
        path = os.path.join(HISTORIES, file)
        with open(path, encoding="utf-8") as f:
            text = f.read()
        new = text
        for old, to in renames.items():
            # Also with #then or #now after it (just that one of its Then & Now pair)
            new = re.sub(r"\(\s*(photo|article):" + re.escape(old) + r"(#[A-Za-z]+)?\s*\)", lambda m: "(" + m.group(1) + ":" + to + (m.group(2) or "") + ")", new)
        if new != text:
            changed += 1
            if not DRY:
                with open(path, "w", encoding="utf-8", newline="") as f:
                    f.write(new)
    return changed


def update_indexes(done):
    """The copies' indexes: the JPEG's name and fingerprint in place of the
    PNG's, so the copies made from the PNG are kept."""
    photos_file = os.path.join(DATA, "Photos.json")
    if os.path.exists(photos_file):
        with open(photos_file, encoding="utf-8") as f:
            index = json.load(f)
        touched = False
        for folder, renames in done.items():
            entries = index.get("folders", {}).get(folder)
            if not entries:
                continue
            for old, (new, fingerprint) in renames.items():
                if old in entries:
                    entry = entries.pop(old)
                    entry["sha1"] = fingerprint
                    entries[new] = entry
                    touched = True
            index["folders"][folder] = dict(sorted(entries.items()))
        if touched and not DRY:
            with open(photos_file, "w", encoding="utf-8") as f:
                json.dump(index, f, indent=1, ensure_ascii=False)
                f.write("\n")
    plans_file = os.path.join(DATA, "PlanImages.json")
    if done.get("plans/deeds") and os.path.exists(plans_file):
        with open(plans_file, encoding="utf-8") as f:
            text = f.read()
        index = json.loads(text)
        touched = False
        for plan in index.get("images", {}).values():
            for page in plan.get("pages", []):
                if page.get("file") in done["plans/deeds"]:
                    page["file"], page["sha1"] = done["plans/deeds"][page["file"]]
                    touched = True
        if touched and not DRY:
            # In the layout build_plan_images.py writes (see its end)
            with open(plans_file, "w", encoding="utf-8") as f:
                f.write(dump_like(text, index))


def dump_like(old_text, data):
    """JSON in the same indentation as the file had."""
    m = re.search(r'\n( +)"', old_text)
    indent = len(m.group(1)) if m else 1
    return json.dumps(data, indent=indent, ensure_ascii=False) + "\n"


DRY = "--dry-run" in sys.argv


def main():
    done, skipped = {}, []
    before = after = 0
    for folder, (deep, data_files) in FOLDERS.items():
        renames = {}
        for rel in pngs_in(folder, deep):
            src = os.path.join(IMAGES, folder, *rel.split("/"))
            new_rel = rel[:-4] + ".jpg"
            dst = os.path.join(IMAGES, folder, *new_rel.split("/"))
            if os.path.exists(dst) or os.path.exists(dst[:-4] + ".jpeg") or os.path.exists(dst[:-4] + ".JPG"):
                skipped.append(f"{folder}/{rel} (a JPEG with that name is already there)")
                continue
            size = os.path.getsize(src)
            if DRY:
                print(f"Would convert {folder}/{rel} ({size / 1048576:.1f} MB)")
                renames[rel] = (new_rel, "")
                continue
            try:
                convert(src, dst)
            except Exception as err:   # A file Pillow can't read: left as it is
                skipped.append(f"{folder}/{rel} ({err})")
                if os.path.exists(dst):
                    os.remove(dst)
                continue
            before += size
            after += os.path.getsize(dst)
            renames[rel] = (new_rel, sha1(dst))
            os.remove(src)
            print(f"Converted {folder}/{rel}: {size / 1048576:.1f} MB -> {os.path.getsize(dst) / 1048576:.1f} MB")
        if renames:
            done[folder] = renames
            names = {old: new for old, (new, _) in renames.items()}
            for data_file in data_files:
                n = update_geojson(os.path.join(DATA, data_file), names)
                if n:
                    print(f"  {data_file}: {n} field{'s' if n != 1 else ''} updated")
            if folder == "photos":
                n = update_histories(names)
                if n:
                    print(f"  content/landmarks: {n} histor{'ies' if n != 1 else 'y'} updated")
    update_indexes(done)
    count = sum(len(r) for r in done.values())
    if DRY:
        print(f"{count} PNG{'s' if count != 1 else ''} would be converted (nothing changed: --dry-run)")
    elif count:
        print(f"{count} PNG{'s' if count != 1 else ''} converted to JPEG: {before / 1048576:.0f} MB -> {after / 1048576:.0f} MB")
    else:
        print("No PNGs to convert.")
    for s in skipped:
        print("Not converted: " + s)


if __name__ == "__main__":
    main()
