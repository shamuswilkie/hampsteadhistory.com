#!/usr/bin/env python3
"""Photo counts on the landing page's Photo Catalog and Photo Map buttons.

Run by the "Plan images" workflow after build_photo_copies.py. Rewrites the
text inside <span ... data-count="catalog"> and data-count="map"> in
index.html as "x Photos, y with Then & Now's":
  catalog: every photo in assets/images/photos (Then & Now halves not counted)
  map:     the photos on the photo locations (cameras), each counted once
  y:       those with a Then & Now set (a Then plus a Then2 or a Now beside it,
           as app/js/photopairs.js decides)
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PHOTOS = os.path.join(ROOT, "assets", "images", "photos")
CAMERAS = os.path.join(ROOT, "app", "data", "PhotoLocations.geojson")
PAGE = os.path.join(ROOT, "index.html")

IMAGE = re.compile(r"\.(jpe?g|png|webp|tiff?|gif)$", re.I)
PAIR = re.compile(r"^(.*)-(then\d*|now)(?:-(\d{4}s?))?\.(jpe?g|png|webp|tiff?)$", re.I)


def photo_files():
    out = []
    for folder in sorted(os.listdir(PHOTOS)):
        path = os.path.join(PHOTOS, folder)
        if folder in ("screen", "thumbs") or not os.path.isdir(path):
            continue
        out += [f"{folder}/{name}" for name in os.listdir(path) if IMAGE.search(name)]
    return out


def main():
    files = photo_files()
    tags = {}   # photo stem (lower case) -> the Then/Then2/Now tags beside it
    for f in files:
        m = PAIR.match(f)
        if m:
            tags.setdefault(m.group(1).lower(), set()).add(m.group(2).lower())
    photos = [f for f in files if not PAIR.match(f)]

    def has_pair(p):
        t = tags.get(re.sub(r"\.[^.]+$", "", p).lower(), set())
        return "then" in t and len(t) > 1

    with open(CAMERAS, encoding="utf-8") as fh:
        cams = json.load(fh).get("features", [])
    on_map = set()
    for c in cams:
        for p in str((c.get("properties") or {}).get("Photos") or "").split(","):
            p = p.strip()
            if p and not PAIR.match(p):
                on_map.add(p)

    def text(ps):
        n, m = len(ps), sum(1 for p in ps if has_pair(p))
        return f"{n} Photo{'s' if n != 1 else ''}, {m} with Then &amp; Now&#8217;s"

    counts = {"catalog": text(photos), "map": text(sorted(on_map))}
    with open(PAGE, encoding="utf-8") as fh:
        html = fh.read()
    new = html
    for key, value in counts.items():
        new = re.sub(r'(<span[^>]*data-count="%s"[^>]*>)[^<]*(</span>)' % key, lambda m: m.group(1) + value + m.group(2), new)
    if new != html:
        with open(PAGE, "w", encoding="utf-8") as fh:
            fh.write(new)
    print("Landing page counts:", {k: v.replace("&amp;", "&").replace("&#8217;", "'") for k, v in counts.items()})


if __name__ == "__main__":
    main()
