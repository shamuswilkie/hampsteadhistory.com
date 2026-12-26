#!/usr/bin/env python3
"""Plan images: match the Registry of Deeds scans in assets/images/plans/deeds/ to the plan numbers in
the plans data, make the lighter copies the website shows, and write the
index the map reads plus a report of what didn't match.

Run from the top of the project:   python3 tools/build_plan_images.py
(GitHub runs it by itself on every push that changes the images or the plans
data: see .github/workflows/plan-images.yml.)

Needs Python 3 and Pillow (pip install Pillow).

Reads:
  assets/images/plans/deeds/*.png (also .jpg, .jpeg, .webp, .tif, .tiff)  the original scans
  app/data/HampsteadPlans.geojson                                  the plans data

Writes:
  assets/images/plans/deeds/screen/<name>.webp   copy the gallery shows (full size, much smaller file)
  assets/images/plans/deeds/thumbs/<name>.webp   small copy for thumbnails
  app/data/PlanImages.json                 which images belong to which plan number
  PLAN-IMAGES-REPORT.md                    images that match no plan, page-set problems,
                                           and plans in the data that have no images yet
  plans-without-images.csv                 the last list again, for a spreadsheet

How file names are matched to plan numbers
  - Case, spaces, dashes and brackets are ignored: "(D)-41246", "(D-)41246" and
    "d-41246" all match plan "(D-)41246" or "D-41246".
  - A page suffix at the end groups pages of one plan, in page order:
    "-pg1of3", "pg2of3", "-pg01of11", "pg1-2of4" (pages 1-2 of 4), "pg1-2"
    (page 1 of 2). "pg10f4" (a zero typed for the letter o) is read as page 1 of 4.
Copies are only remade when an original is new or has changed (each original's
fingerprint is kept in the index) or the copy settings below have changed, and
copies whose original has gone are deleted.
"""

import csv
import hashlib
import json
import os
import re
import sys
from collections import defaultdict, OrderedDict

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLANS_DIR = os.path.join(ROOT, "assets", "images", "plans", "deeds")
SCREEN_DIR = os.path.join(PLANS_DIR, "screen")
THUMBS_DIR = os.path.join(PLANS_DIR, "thumbs")
DATA_FILE = os.path.join(ROOT, "app", "data", "HampsteadPlans.geojson")
INDEX_FILE = os.path.join(ROOT, "app", "data", "PlanImages.json")
REPORT_FILE = os.path.join(ROOT, "PLAN-IMAGES-REPORT.md")
MISSING_CSV = os.path.join(ROOT, "plans-without-images.csv")

IMAGE_TYPES = (".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff")
SCREEN_MAX = 3000      # Longest side of the screen copy, in pixels (the scans are smaller)
SCREEN_QUALITY = 82
THUMB_MAX = 600        # Longest side of a thumbnail (sharp in the gallery's largest tiles)
THUMB_QUALITY = 75

# "-pg1of3", "pg01of11", "pg1-2of4", "pg1-2", "pg10f4" at the end of a name
PAGE = re.compile(r"[-\s]?pg\s*(\d+)(?:-(\d+))?(?:\s*(?:of|0f)\s*(\d+))?$", re.I)


def match_key(text):
    """Plan number or file name reduced for matching (same rule as app/js/plans.js)."""
    return re.sub(r"[\s\-()]", "", text.lower())


def digits(text):
    return re.sub(r"\D", "", text).lstrip("0")


def split_pages(stem):
    """'D-8894-pg2of4' -> ('D-8894', first page, last page, total pages, note)."""
    m = PAGE.search(stem)
    if not m:
        return stem, 1, 1, 1, None
    base = stem[:m.start()]
    first, last, total = int(m.group(1)), m.group(2), m.group(3)
    note = None
    raw = m.group(0).lower()
    if "0f" in raw:
        # "pg10f4": the zero is a typo for the letter o; the pattern already reads it as page 1 of 4
        note = '"0f" typed for "of" (a zero instead of the letter o)'
    if last is not None and total is None:
        # "pg1-2": page 1 of 2
        total, last = int(last), first
    last = int(last) if last is not None else first
    total = int(total) if total is not None else last
    return base, first, last, total, note


def edit_distance(a, b):
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def plan_sort_key(number):
    """Sort plan numbers by series letter, then number: B-1038 < B-2260 < C-615 < D-916."""
    letter = re.sub(r"[^A-Za-z]", "", number.split("-")[0] if "-" in number else "")[:1].upper()
    n = digits(number)
    return (letter or "~", int(n) if n else 0, number)


def fingerprint(path):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def make_copy(src, dest, max_side, quality, unchanged):
    if unchanged and os.path.exists(dest):
        return False
    with Image.open(src) as im:
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            # Scans are shown on white: flatten any transparency
            im = im.convert("RGBA")
            white = Image.new("RGB", im.size, "white")
            white.paste(im, mask=im.split()[-1])
            im = white
        else:
            im = im.convert("RGB")
        im.thumbnail((max_side, max_side), Image.LANCZOS)
        im.save(dest, "WEBP", quality=quality, method=6)
    return True


def main():
    os.makedirs(SCREEN_DIR, exist_ok=True)
    os.makedirs(THUMBS_DIR, exist_ok=True)

    # ---------- The plans data ----------
    with open(DATA_FILE, encoding="utf-8") as f:
        features = json.load(f)["features"]
    plans = OrderedDict()          # plan number as written in the data -> details of each area it's on
    for feat in features:
        p = feat["properties"]
        for n in str(p.get("PLAN") or "").split(","):
            n = n.strip()
            if n:
                plans.setdefault(n, []).append({
                    "name": (p.get("PlanName") or "").strip(),
                    "owner": (p.get("Owner") or "").strip(),
                    "dates": str(p.get("Date") or "").strip(),
                })
    keys = defaultdict(list)       # match key -> plan numbers in the data
    for n in plans:
        keys[match_key(n)].append(n)

    # ---------- The images ----------
    # Fingerprints of the originals the copies were last made from
    known = {}
    settings = {"screen": [SCREEN_MAX, SCREEN_QUALITY], "thumb": [THUMB_MAX, THUMB_QUALITY]}
    if os.path.exists(INDEX_FILE):
        try:
            with open(INDEX_FILE, encoding="utf-8") as f:
                previous = json.load(f)
            if previous.get("copySettings") == settings:    # Otherwise every copy is remade
                for entry in previous.get("images", {}).values():
                    for page in entry.get("pages", []):
                        known[page["file"]] = page.get("sha1")
        except (ValueError, KeyError):
            pass

    originals = sorted(f for f in os.listdir(PLANS_DIR)
                       if os.path.isfile(os.path.join(PLANS_DIR, f)) and f.lower().endswith(IMAGE_TYPES))
    groups = OrderedDict()         # base name -> its pages
    page_notes = defaultdict(list)
    made = 0
    for fn in originals:
        stem = os.path.splitext(fn)[0]
        base, first, last, total, note = split_pages(stem)
        if note:
            page_notes[base].append(f"{fn}: {note}")
        src = os.path.join(PLANS_DIR, fn)
        sha1 = fingerprint(src)
        unchanged = known.get(fn) == sha1
        made += make_copy(src, os.path.join(SCREEN_DIR, stem + ".webp"), SCREEN_MAX, SCREEN_QUALITY, unchanged)
        made += make_copy(src, os.path.join(THUMBS_DIR, stem + ".webp"), THUMB_MAX, THUMB_QUALITY, unchanged)
        with Image.open(os.path.join(SCREEN_DIR, stem + ".webp")) as im:
            w, h = im.size
        groups.setdefault(base, []).append({"file": fn, "name": stem, "first": first, "last": last,
                                            "total": total, "width": w, "height": h, "sha1": sha1})

    # Copies whose original has gone
    stems = {os.path.splitext(f)[0] for f in originals}
    removed = 0
    for folder in (SCREEN_DIR, THUMBS_DIR):
        for f in os.listdir(folder):
            if os.path.splitext(f)[0] not in stems:
                os.remove(os.path.join(folder, f))
                removed += 1

    # ---------- Index for the website ----------
    index = OrderedDict()
    for base, pages in groups.items():
        pages.sort(key=lambda p: (p["first"], p["name"]))
        index[match_key(base)] = {
            "label": base,
            "pages": [{"name": p["name"], "file": p["file"], "width": p["width"], "height": p["height"],
                       "page": (f"{p['first']}" if p["first"] == p["last"] else f"{p['first']}–{p['last']}"),
                       "of": p["total"], "sha1": p["sha1"]} for p in pages],
        }
    with open(INDEX_FILE, "w", encoding="utf-8") as f:
        json.dump({"note": "Made by tools/build_plan_images.py; do not edit by hand.",
                   "copySettings": settings, "images": index}, f, ensure_ascii=False, indent=1)

    # ---------- Report ----------
    matched = {b for b in groups if match_key(b) in keys}
    unmatched = [b for b in groups if b not in matched]
    by_digits = defaultdict(list)
    for n in plans:
        by_digits[digits(n)].append(n)

    def describe(n):
        a = plans[n][0]
        when = a["dates"]
        return f"{n}: {a['name'] or 'Survey plan'} ({a['owner'] or 'owner not given'}; {when})"

    rows = []
    for b in unmatched:
        same = [n for n in by_digits.get(digits(b), []) if n != b]
        if same:
            kind, cands = "Series letter differs", same
        else:
            k = match_key(b)
            cands = sorted((n for n in plans if len(k) > 3 and edit_distance(match_key(n), k) <= 1),
                           key=lambda n: edit_distance(match_key(n), k))
            kind = "One character off (a typo, or just a neighbouring number)" if cands else "No similar plan number"
        rows.append((b, kind, cands[:3], groups[b]))
    order = {"Series letter differs": 0}
    rows.sort(key=lambda r: (order.get(r[1], 1 if r[2] else 2), plan_sort_key(r[0])))

    # Page sets with gaps
    for base, pages in groups.items():
        total = max(p["total"] for p in pages)
        have = set()
        for p in pages:
            have.update(range(p["first"], p["last"] + 1))
        missing = sorted(set(range(1, total + 1)) - have)
        if total > 1 and missing:
            page_notes[base].append(f"missing page{'s' if len(missing) > 1 else ''} {', '.join(map(str, missing))} of {total}")

    image_keys = {match_key(b) for b in groups}
    without = [n for n in plans if match_key(n) not in image_keys]
    without.sort(key=plan_sort_key)

    def cell(text):
        return str(text).replace("|", "\\|").replace("\n", " ")

    lines = [
        "# Plan images report",
        "",
        "Made by `tools/build_plan_images.py` each time the plan images or the plans data change; "
        "do not edit by hand. Fix a problem by renaming the image file in `assets/images/plans/deeds/` "
        "or correcting the plan number in the plans data.",
        "",
        f"- **{len(originals)}** image files, making up **{len(groups)}** plans (multi-page plans count once)",
        f"- **{len(matched)}** of those plans match a plan number in the data",
        f"- **{len(unmatched)}** match no plan number in the data (first list below)",
        f"- **{sum(1 for b in page_notes)}** with page problems (second list)",
        f"- **{len(without)}** of the **{len(plans)}** plan numbers in the data have no image yet (third list, "
        f"and `plans-without-images.csv` for a spreadsheet)",
        "",
        "## Images that match no plan in the data",
        "",
        "| Image | What looks wrong | Closest plan numbers in the data | Image files |",
        "|---|---|---|---|",
    ]
    for b, kind, cands, pages in rows:
        lines.append(f"| {cell(b)} | {cell(kind)} | {cell('<br>'.join(describe(c) for c in cands)) or '–'} "
                     f"| {cell(', '.join(p['file'] for p in pages))} |")
    lines += ["", "## Page problems", ""]
    if page_notes:
        lines += ["| Plan | Problem |", "|---|---|"]
        for base in sorted(page_notes, key=plan_sort_key):
            lines.append(f"| {cell(base)} | {cell('; '.join(page_notes[base]))} |")
    else:
        lines.append("None.")
    lines += ["", "## Plans in the data with no image yet", "",
              "| Plan | Plan name | Owner | Dates |", "|---|---|---|---|"]
    for n in without:
        a = plans[n][0]
        lines.append(f"| {cell(n)} | {cell(a['name'] or '–')} | {cell(a['owner'] or '–')} | {cell(a['dates'])} |")
    with open(REPORT_FILE, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    with open(MISSING_CSV, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Plan", "Plan name", "Owner", "Dates", "Plan areas it's on"])
        for n in without:
            a = plans[n][0]
            w.writerow([n, a["name"], a["owner"], a["dates"], len(plans[n])])

    print(f"{len(originals)} images, {len(groups)} plans: {len(matched)} matched, {len(unmatched)} unmatched; "
          f"{len(without)} of {len(plans)} plan numbers have no image. "
          f"Copies made: {made}, removed: {removed}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
