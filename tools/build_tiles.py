#!/usr/bin/env python3
"""Download raster base-map tiles (Esri World Dark Gray Base).

Two groups of tiles, both stored in the same folder as {z}_{x}_{y}.jpg:

  maps[]      one small set per record activity (sheet 07 detail sheets)
  territory[] a zoom ladder covering the whole year's tracks (sheet 04 map)

Tiles are cached: an existing file is never downloaded twice.
"""
from __future__ import annotations

import json
import math
import os
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "site", "data.json")
MAP = os.path.join(ROOT, "site", "mapdata.json")
OUT_DIR = os.path.join(ROOT, "site", "tiles")
OUT = os.path.join(ROOT, "site", "tiles.json")

BASE = ("https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/"
        "World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}")
ATTRIB = "Esri, HERE, Garmin, © OpenStreetMap contributors"

ASPECT = 16 / 10
PAD = 1.28
MAX_TILES = 32          # max tiles for one record activity
REC_KEYS = ("longest_ride", "biggest_climb", "fastest_ride",
            "longest_run", "longest_session", "max_effort")

# territory ladder (sheet 04)
TERR_ZOOM_MAX = 15      # hard ceiling for area detail levels
TERR_TOTAL = 320        # max tiles across the whole territory ladder
TERR_MARGIN = 0.08      # 8 % padding around each bbox
TERR_BUDGETS = [170, 90, 70, 50, 40, 30, 24, 20]   # tiles per area, busiest first
TERR_CORE_BOX = 0.12     # half-size (degrees) of the city detail box
TERR_CORE_BUDGET = 160   # tiles for the city detail level

TIME_BUDGET = 0.0       # seconds; 0 = no limit (set by pipeline)
FETCH_SLEEP = 0.0
WORKERS = 4


def merc(lat):
    lat = max(-85.0, min(85.0, lat))
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def inv_merc(y):
    return math.degrees(2 * math.atan(math.exp(y)) - math.pi / 2)


def view_bbox(poly):
    """Same fit the browser does: bbox + 1.28 padding, 16:10, Web Mercator."""
    lons = [p[0] for p in poly]
    lats = [p[1] for p in poly]
    lon0, lon1 = min(lons), max(lons)
    lat0, lat1 = min(lats), max(lats)
    wx = math.radians(lon1 - lon0)
    wy = merc(lat1) - merc(lat0)
    wx = max(wx, 1e-5) * PAD
    wy = max(wy, 1e-5) * PAD
    vw = max(wx, wy * ASPECT)
    vh = vw / ASPECT
    lonc = (lon0 + lon1) / 2
    my = (merc(lat0) + merc(lat1)) / 2
    return {
        "lon0": lonc - math.degrees(vw / 2),
        "lon1": lonc + math.degrees(vw / 2),
        "lat0": inv_merc(my - vh / 2),
        "lat1": inv_merc(my + vh / 2),
    }


def tile_range(bb, z):
    n = 2 ** z
    x0 = int(math.floor((bb["lon0"] + 180) / 360 * n))
    x1 = int(math.floor((bb["lon1"] + 180) / 360 * n))
    y0 = int(math.floor((1 - merc(bb["lat1"]) / math.pi) / 2 * n))
    y1 = int(math.floor((1 - merc(bb["lat0"]) / math.pi) / 2 * n))
    lim = n - 1
    x0, x1 = max(0, min(lim, x0)), max(0, min(lim, x1))
    y0, y1 = max(0, min(lim, y0)), max(0, min(lim, y1))
    return x0, y0, x1, y1


def fetch(url, path, tries=3):
    if os.path.exists(path) and os.path.getsize(path) > 200:
        return True
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "wrapped-local/1.0"})
            with urllib.request.urlopen(req, timeout=20) as r:
                data = r.read()
            if len(data) < 200:
                return False
            with open(path, "wb") as f:
                f.write(data)
            return True
        except Exception as e:
            if k == tries - 1:
                print("  !", e, url)
            time.sleep(0.6 * (k + 1))
    return False


def fetch_many(jobs):
    """jobs: list of (z, x, y). Returns how many tiles are available."""
    if not jobs:
        return 0
    if WORKERS <= 1:
        return sum(1 for z, x, y in jobs
                   if fetch(BASE.format(z=z, x=x, y=y),
                            os.path.join(OUT_DIR, f"{z}_{x}_{y}.jpg")))
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        res = list(ex.map(
            lambda j: fetch(BASE.format(z=j[0], x=j[1], y=j[2]),
                            os.path.join(OUT_DIR, f"{j[0]}_{j[1]}_{j[2]}.jpg")),
            jobs))
    return sum(1 for r in res if r)


def territory_bbox(tracks):
    xs, ys = [], []
    for t in tracks:
        for p in t.get("p", []):
            xs.append(p[0])
            ys.append(p[1])
    if not xs:
        return None
    lon0, lon1, lat0, lat1 = min(xs), max(xs), min(ys), max(ys)
    dx = (lon1 - lon0) * TERR_MARGIN
    dy = (lat1 - lat0) * TERR_MARGIN
    return {"lon0": lon0 - dx, "lon1": lon1 + dx,
            "lat0": max(-85.0, lat0 - dy), "lat1": min(85.0, lat1 + dy)}


def best_level(bb, budget, cap=TERR_ZOOM_MAX):
    """Deepest zoom whose tile grid for this area fits the budget."""
    for z in range(cap, 2, -1):
        x0, y0, x1, y1 = tile_range(bb, z)
        cnt = (x1 - x0 + 1) * (y1 - y0 + 1)
        if cnt <= budget:
            return {"z": z, "x0": x0, "y0": y0, "x1": x1, "y1": y1}
    return None


def main():
    data = json.load(open(DATA))
    recs = data.get("records") or {}
    os.makedirs(OUT_DIR, exist_ok=True)
    mp = json.load(open(MAP)) if os.path.exists(MAP) else {"tracks": []}
    tracks = {t["id"]: t for t in mp.get("tracks", [])}

    deadline = (time.time() + TIME_BUDGET) if TIME_BUDGET else None
    maps = {}
    total = 0

    # ---- sheet 07: one set per record activity -------------------------
    for key in REC_KEYS:
        if deadline and time.time() > deadline:
            print("  ! time budget reached, skipping records tiles")
            break
        rec = recs.get(key)
        if not rec:
            continue
        tid = rec["id"]
        tr = tracks.get(tid)
        if not tr or not tr.get("p"):
            continue
        bb = view_bbox(tr["p"])
        chosen = None
        for z in range(16, 8, -1):
            x0, y0, x1, y1 = tile_range(bb, z)
            cnt = (x1 - x0 + 1) * (y1 - y0 + 1)
            if cnt <= MAX_TILES:
                chosen = (z, x0, y0, x1, y1, cnt)
                break
        if not chosen:
            continue
        z, x0, y0, x1, y1, cnt = chosen
        jobs = [(z, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
        ok = fetch_many(jobs)
        total += ok
        if deadline and time.time() > deadline and ok < cnt:
            print(f"{key:16s} z{z} -> partial ({ok}/{cnt}), skipped")
            break
        maps[tid] = {"key": key, "z": z, "x0": x0, "y0": y0, "x1": x1, "y1": y1, "ok": ok}
        print(f"{key:16s} {tid} z{z} {x1-x0+1}x{y1-y0+1} = {ok}/{cnt}")

    # ---- sheet 04: zoom ladder for the whole year ----------------------
    terr = []
    if not (deadline and time.time() > deadline):
        seen = set()
        total_terr = 0

        def add_levels(levels):
            nonlocal total_terr
            for lv in levels:
                if deadline and time.time() > deadline:
                    print("  ! time budget reached, stopping territory ladder")
                    return False
                jobs = [(lv["z"], x, y)
                        for x in range(lv["x0"], lv["x1"] + 1)
                        for y in range(lv["y0"], lv["y1"] + 1)
                        if (lv["z"], x, y) not in seen]
                if not jobs:
                    continue
                if total_terr + len(jobs) > TERR_TOTAL:
                    return False
                ok = fetch_many(jobs)
                total_terr += len(jobs)
                seen.update(jobs)
                lv["ok"] = ok
                lv["n"] = len(jobs)
                terr.append(lv)
                print(f"territory z{lv['z']} {lv['x1']-lv['x0']+1}x{lv['y1']-lv['y0']+1}"
                      f" [{lv['x0']},{lv['y0']}] = {ok}/{len(jobs)}")
            return True

        # 1) overview of every track (the TODO / "all" view)
        all_tracks = list(tracks.values())
        bb = territory_bbox(all_tracks)
        if bb:
            lv = best_level(bb, 48, cap=11)
            if lv:
                add_levels([lv])

        # 2) per region (the chip views), busiest first
        areas = {}
        for t in all_tracks:
            code = t.get("r") or "_"
            areas.setdefault(code, []).append(t)
        ordered = sorted(areas.values(), key=lambda ts: -len(ts))
        for i, group in enumerate(ordered):
            if deadline and time.time() > deadline:
                break
            abb = territory_bbox(group)
            if not abb:
                continue
            budget = TERR_BUDGETS[min(i, len(TERR_BUDGETS) - 1)]
            lv = best_level(abb, budget)
            if not lv:
                continue
            if not add_levels([lv]):
                break

        # 3) city detail box around the busiest area's centre
        if ordered and not (deadline and time.time() > deadline):
            pts = [(p[1], p[0]) for t in ordered[0] for p in t.get("p", [])]
            if pts:
                pts.sort()
                latc = pts[len(pts) // 2][0]
                lons = sorted(p[1] for p in pts)
                lonc = lons[len(lons) // 2]
                core = {"lat0": latc - TERR_CORE_BOX, "lat1": latc + TERR_CORE_BOX,
                        "lon0": lonc - TERR_CORE_BOX, "lon1": lonc + TERR_CORE_BOX}
                lv = best_level(core, TERR_CORE_BUDGET, cap=15)
                if lv:
                    add_levels([lv])
    out = {
        "attribution": ATTRIB,
        "ext": "jpg",
        "maps": maps,
        "territory": sorted(terr, key=lambda lv: lv["z"]),
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    size = sum(os.path.getsize(os.path.join(OUT_DIR, f)) for f in os.listdir(OUT_DIR))
    print("maps:", len(maps), "territory levels:", len(terr),
          "tiles:", len(os.listdir(OUT_DIR)), f"{round(size/1024)} KB")
    return {"maps": len(maps), "territory": len(terr), "tiles": total}


if __name__ == "__main__":
    main()
