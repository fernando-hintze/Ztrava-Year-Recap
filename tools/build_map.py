#!/usr/bin/env python3
"""Build compact map geometry + simplified GPS polylines for the wrapped."""
from __future__ import annotations

import csv
import io
import json
import math
import os
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fitgpx import read_track  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "site", "data.json")
OUT = os.path.join(ROOT, "site", "mapdata.json")
RAW_DIR = os.path.join(ROOT, "raw")
ZIP_PATH = os.environ.get("STRAVA_ZIP") or os.path.join(ROOT, "export.zip")

# bbox to clip the local map: lat_min, lon_min, lat_max, lon_max (set in main)
CLIP = (-37.6, -72.6, -31.4, -68.4)


def rdp(points, eps):
    """Ramer-Douglas-Peucker on (lon, lat)."""
    if len(points) < 3:
        return points
    dmax, index = 0.0, 0
    a, b = points[0], points[-1]
    for i in range(1, len(points) - 1):
        p = points[i]
        dx, dy = b[0] - a[0], b[1] - a[1]
        if dx == 0 and dy == 0:
            d = math.hypot(p[0] - a[0], p[1] - a[1])
        else:
            t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)
            t = max(0.0, min(1.0, t))
            d = math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
        if d > dmax:
            dmax, index = d, i
    if dmax > eps:
        left = rdp(points[:index + 1], eps)
        right = rdp(points[index:], eps)
        return left[:-1] + right
    return [a, b]


def clip_ring(ring, bbox):
    """Sutherland-Hodgman clip of a polygon ring against a rectangle."""
    lat_min, lon_min, lat_max, lon_max = bbox

    def clip_edge(pts, inside, intersect):
        out = []
        for i, cur in enumerate(pts):
            prev = pts[i - 1]
            if inside(cur):
                if not inside(prev):
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(intersect(prev, cur))
        return out

    def clip_lat(pts, limit, keep_above):
        def inside(p):
            return p[1] >= limit if keep_above else p[1] <= limit

        def inter(p1, p2):
            t = (limit - p1[1]) / (p2[1] - p1[1])
            return (p1[0] + t * (p2[0] - p1[0]), limit)

        return clip_edge(pts, inside, inter)

    def clip_lon(pts, limit, keep_above):
        def inside(p):
            return p[0] >= limit if keep_above else p[0] <= limit

        def inter(p1, p2):
            t = (limit - p1[0]) / (p2[0] - p1[0])
            return (limit, p1[1] + t * (p2[1] - p1[1]))

        return clip_edge(pts, inside, inter)

    pts = [(lon, lat) for lon, lat in ring]
    pts = clip_lon(pts, lon_min, True)
    if not pts:
        return []
    pts = clip_lon(pts, lon_max, False)
    if not pts:
        return []
    pts = clip_lat(pts, lat_min, True)
    if not pts:
        return []
    pts = clip_lat(pts, lat_max, False)
    return pts


def polygons(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"][0]]
    if geom["type"] == "MultiPolygon":
        return [poly[0] for poly in geom["coordinates"]]
    return []


def round_ring(ring, nd):
    out = []
    last = None
    for lon, lat in ring:
        p = [round(lon, nd), round(lat, nd)]
        if p != last:
            out.append(p)
            last = p
    return out


def ring_bbox(ring):
    lons = [p[0] for p in ring]
    lats = [p[1] for p in ring]
    return min(lats), min(lons), max(lats), max(lons)


def overlaps(a, b):
    return not (a[2] < b[0] or a[0] > b[2] or a[3] < b[1] or a[1] > b[3])


def main():
    global CLIP
    data = json.load(open(DATA))
    bbox = data.get("bbox")

    # clip box for the detail map: bbox of the year's points + margin
    if bbox:
        lat0, lon0, lat1, lon1 = bbox
        pad_lat = max(0.25, (lat1 - lat0) * 0.35)
        pad_lon = max(0.25, (lon1 - lon0) * 0.35)
        CLIP = (round(lat0 - pad_lat, 4), round(lon0 - pad_lon, 4),
                round(lat1 + pad_lat, 4), round(lon1 + pad_lon, 4))
    else:
        CLIP = (0.0, 0.0, 0.0, 0.0)

    # ---------------- world ----------------
    world = json.load(open(os.path.join(ROOT, "tools", "data", "countries.geojson")))
    world_out = []
    for f in world["features"]:
        p = f["properties"]
        iso = p.get("ISO_A2") or ""
        if iso in ("-99", ""):
            iso = p.get("ISO_A2_EH") or ""
        rings = []
        for ring in polygons(f["geometry"]):
            r = round_ring(ring, 2)
            if len(r) >= 4:
                rings.append(r)
        if not rings:
            continue
        world_out.append({
            "iso": iso,
            "name": p.get("NAME_ES") or p.get("NAME") or p.get("ADMIN"),
            "rings": rings,
        })
    print("world features", len(world_out))

    # ---------------- local (only countries touching the user's box) ------
    local_out = []
    if bbox:
        local_src = json.load(open(os.path.join(ROOT, "tools", "data", "countries50.geojson")))
        for f in local_src["features"]:
            p = f["properties"]
            rings = []
            for ring in polygons(f["geometry"]):
                if not overlaps(ring_bbox(ring), CLIP):
                    continue
                clipped = clip_ring(ring, CLIP)
                if len(clipped) < 3:
                    continue
                clipped = rdp(clipped, 0.0006)
                r = round_ring(clipped, 3)
                if len(r) >= 4:
                    rings.append(r)
            if rings:
                local_out.append({
                    "iso": p.get("ISO_A2"),
                    "name": p.get("NAME_ES") or p.get("ADMIN"),
                    "rings": rings,
                })
    print("local features", [(f["name"], len(f["rings"])) for f in local_out])

    # ---------------- tracks ----------------
    tracks = []
    total_pts = 0
    activity_ids = {a["id"] for a in data.get("activities", [])}
    region_by_id = {a["id"]: a.get("region") for a in data.get("activities", [])}
    if activity_ids and bbox:
        z = zipfile.ZipFile(ZIP_PATH)
        rows = list(csv.reader(io.StringIO(z.read("activities.csv").decode("utf-8-sig"))))
        for r in rows[1:]:
            if len(r) < 45 or r[0] not in activity_ids:
                continue
            rel = r[12].strip()
            if not rel or not rel.startswith("activities/"):
                continue
            path = os.path.join(RAW_DIR, rel)
            if not os.path.exists(path):
                continue
            try:
                pts = read_track(path)
            except Exception:
                continue
            pts = [q for q in pts if CLIP[0] <= q["lat"] <= CLIP[2] and CLIP[1] <= q["lon"] <= CLIP[3]]
            if len(pts) < 10:
                continue
            coords = [(q["lon"], q["lat"]) for q in pts]
            simp = rdp(coords, 0.00035)
            if len(simp) > 220:
                step = len(simp) / 220
                simp = [simp[int(i * step)] for i in range(220)] + [simp[-1]]
            poly = [[round(x, 4), round(y, 4)] for x, y in simp]
            if len(poly) < 2:
                continue
            tracks.append({"id": r[0], "t": r[3], "r": region_by_id.get(r[0]), "p": poly})
            total_pts += len(poly)
    print("tracks", len(tracks), "points", total_pts)

    out = {
        "world": world_out,
        "local": local_out,
        "tracks": tracks,
        "clip": CLIP,
        "bbox": bbox or None,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("wrote", OUT, round(os.path.getsize(OUT) / 1024), "KB")
    return {"tracks": len(tracks), "local": len(local_out)}


if __name__ == "__main__":
    main()
