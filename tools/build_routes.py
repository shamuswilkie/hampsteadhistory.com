#!/usr/bin/env python3
"""Routes through the photo locations (cameras): app/data/Routes.json.

A route is a named, ordered list of cameras (their ids). The photo browser lists
the cameras in the "Whole town" route's order (each camera's photos together, in
its own order), so stepping through photos goes from one camera to the next
nearest; a tour can follow a route too, either way, or just the part of it in an
area.

Routes marked "auto": true are made here, every time the cameras change (the
"Plan images" workflow runs this): nearest camera next, starting from the
westernmost, then improved by undoing crossings (2-opt), by straight-line
distance. Routes without "auto" (made or reordered by hand) are kept as they
are; a camera that's gone is dropped from them.
"""
import json, math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAMERAS = os.path.join(ROOT, "app", "data", "PhotoLocations.geojson")
ROUTES = os.path.join(ROOT, "app", "data", "Routes.json")


def point(geom):
    c = (geom or {}).get("coordinates")
    while isinstance(c, list) and c and isinstance(c[0], list):
        c = c[0]
    return (float(c[0]), float(c[1])) if c and len(c) >= 2 else None


def cameras():
    with open(CAMERAS, encoding="utf-8") as fh:
        feats = json.load(fh).get("features", [])
    out = []
    for f in feats:
        p, pid = point(f.get("geometry")), (f.get("properties") or {}).get("id")
        if p and pid is not None:
            out.append((pid, p))
    return out


def metres(a, b):
    """Straight-line distance between two (lng, lat) points, in metres (near enough at town scale)"""
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * k, a[1] - b[1]) * 111320


def auto_route(cams):
    if len(cams) < 3:
        return [c[0] for c in sorted(cams, key=lambda c: c[1][0])]
    pts = {pid: p for pid, p in cams}
    # Nearest next, from the westernmost (ties: the lowest id), so the order is the same every time
    start = min(cams, key=lambda c: (c[1][0], c[0]))[0]
    order, left = [start], set(pts) - {start}
    while left:
        here = pts[order[-1]]
        nxt = min(left, key=lambda q: (metres(here, pts[q]), q))
        order.append(nxt)
        left.remove(nxt)
    # 2-opt for an open path: reverse a stretch when that makes the path shorter
    d = lambda i, j: metres(pts[order[i]], pts[order[j]])
    improved, n = True, len(order)
    while improved:
        improved = False
        for i in range(n - 2):
            for j in range(i + 2, n):
                before = d(i, i + 1) + (d(j, j + 1) if j + 1 < n else 0)
                after = d(i, j) + (d(i + 1, j + 1) if j + 1 < n else 0)
                if after < before - 0.01:
                    order[i + 1:j + 1] = reversed(order[i + 1:j + 1])
                    improved = True
    return order


def main():
    cams = cameras()
    ids = {pid for pid, _ in cams}
    old = {}
    if os.path.exists(ROUTES):
        with open(ROUTES, encoding="utf-8") as fh:
            old = json.load(fh)
    routes = [r for r in old.get("routes", []) if not r.get("auto")]
    for r in routes:
        r["cameras"] = [c for c in r.get("cameras", []) if c in ids]
    order = auto_route(cams)
    pts = dict(cams)
    length = sum(metres(pts[a], pts[b]) for a, b in zip(order, order[1:]))
    town = {"id": "town", "name": "Whole town", "auto": True,
            "description": "Every camera, in an order that keeps each step to the next one short (made automatically)",
            "lengthKm": round(length / 1000, 1), "cameras": order}
    data = {"note": "Made by tools/build_routes.py (routes with \"auto\": true are remade when the cameras change; others are kept).",
            "routes": [town] + routes}
    text = json.dumps(data, indent=1, ensure_ascii=False) + "\n"
    if not os.path.exists(ROUTES) or open(ROUTES, encoding="utf-8").read() != text:
        with open(ROUTES, "w", encoding="utf-8") as fh:
            fh.write(text)
    print(f"Routes: Whole town, {len(order)} cameras, {length / 1000:.1f} km; {len(routes)} other route(s)")


if __name__ == "__main__":
    main()
