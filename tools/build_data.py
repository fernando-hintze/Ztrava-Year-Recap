#!/usr/bin/env python3
"""Build the Wrapped dataset from the Strava export.

Everything shown in the frontend comes from this file: no invented numbers.
"""
from __future__ import annotations

import csv
import io
import json
import math
import os
import re
import statistics
import sys
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fitgpx import read_track  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIP = os.environ.get("STRAVA_ZIP") or os.path.join(ROOT, "export.zip")
RAW_ROOT = os.path.join(ROOT, "raw")
RAW = os.path.join(RAW_ROOT, "activities")
OUT = os.path.join(ROOT, "site", "data.json")
YEAR = None          # None = detect (current year if present, else the latest)
ATHLETE = None       # None = read from profile.csv
EXPORT_NAME = None   # None = use the zip file name

MONTHS = {
    # francés
    "janv": 1, "févr": 2, "fevr": 2, "mars": 3, "avr": 4, "mai": 5, "juin": 6,
    "juil": 7, "août": 8, "aout": 8, "sept": 9, "oct": 10, "nov": 11, "déc": 12,
    # inglés
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7,
    "aug": 8, "sep": 9, "nov": 11, "dec": 12,
    # español
    "ene": 1, "abr": 4, "ago": 8, "dic": 12,
    # portugués
    "fev": 2, "set": 9, "out": 10, "dez": 12,
    # alemán
    "mär": 3, "okt": 10,
    # italiano
    "gen": 1, "mag": 5, "giu": 6, "lug": 7, "ott": 10,
    # neerlandés
    "mrt": 3, "mei": 5,
}

TYPES = {
    # francés
    "Vélo": ("Bici", "🚴"), "Course à pied": ("Running", "🏃"), "Marche": ("Caminata", "🚶"),
    "Randonnée": ("Senderismo", "🥾"), "Entraînement aux poids": ("Fuerza", "🏋️"),
    "Entraînement": ("Entrenamiento", "💪"), "Elliptique": ("Elíptica", "🌀"),
    "Simulateur d'escalier": ("Escaleras", "🪜"), "Yoga": ("Yoga", "🧘"),
    # inglés
    "Ride": ("Bici", "🚴"), "Run": ("Running", "🏃"), "Walk": ("Caminata", "🚶"),
    "Hike": ("Senderismo", "🥾"), "Weight Training": ("Fuerza", "🏋️"),
    "Workout": ("Entrenamiento", "💪"), "Elliptical": ("Elíptica", "🌀"),
    "StairStepper": ("Escaleras", "🪜"), "VirtualRide": ("Bici", "🚴"),
    "TrailRun": ("Running", "🏃"), "Swim": ("Natación", "🏊"),
    "WeightTraining": ("Fuerza", "🏋️"), "HighIntensityIntervalTraining": ("HIIT", "🔥"),
    "Crossfit": ("Crossfit", "🏋️"), "Pilates": ("Pilates", "🧘"),
    "RockClimbing": ("Escalada", "🧗"), "Kayaking": ("Kayak", "🛶"),
    "Rowing": ("Remo", "🚣"), "Canoeing": ("Canoa", "🛶"),
    "AlpineSki": ("Esquí", "⛷️"), "NordicSki": ("Esquí de fondo", "⛷️"),
    "BackcountrySki": ("Esquí de travesía", "⛷️"), "Snowboard": ("Snowboard", "🏂"),
    "Snowshoe": ("Raquetas", "🥾"), "IceSkate": ("Patinaje", "⛸️"),
    "RollerSki": ("Esquí sobre ruedas", "⛷️"), "InlineSkate": ("Patinaje", "🛼"),
    "Skateboard": ("Skate", "🛹"), "StandUpPaddling": ("Paddle surf", "🏄"),
    "Surfing": ("Surf", "🏄"), "Windsurf": ("Windsurf", "🏄"),
    "Golf": ("Golf", "⛳"), "Soccer": ("Fútbol", "⚽"), "Tennis": ("Tenis", "🎾"),
    "Badminton": ("Bádminton", "🏸"), "Squash": ("Squash", "🎾"),
    "TableTennis": ("Ping pong", "🏓"), "Volleyball": ("Voleibol", "🏐"),
    "Basketball": ("Básquet", "🏀"), "Handball": ("Balonmano", "🤾"),
    "Aerobics": ("Aeróbic", "🤸"), "VirtualRun": ("Running", "🏃"),
    "EBikeRide": ("Bici", "🚴"), "GravelRide": ("Bici", "🚴"),
    "MountainBikeRide": ("Bici", "🚴"), "EMountainBikeRide": ("Bici", "🚴"),
    "Sailing": ("Vela", "⛵"), "Wheelchair": ("Silla de ruedas", "♿"),
    # español
    "Ciclismo": ("Bici", "🚴"), "Carrera": ("Running", "🏃"), "Caminata": ("Caminata", "🚶"),
    "Senderismo": ("Senderismo", "🥾"), "Entrenamiento con pesas": ("Fuerza", "🏋️"),
    "Entrenamiento": ("Entrenamiento", "💪"), "Elíptica": ("Elíptica", "🌀"),
    "Escaladora": ("Escaleras", "🪜"), "Natación": ("Natación", "🏊"),
    # portugués
    "Pedalada": ("Bici", "🚴"), "Corrida": ("Running", "🏃"), "Caminhada": ("Caminata", "🚶"),
    "Trilha": ("Senderismo", "🥾"), "Musculação": ("Fuerza", "🏋️"),
    # alemán
    "Radfahren": ("Bici", "🚴"), "Laufen": ("Running", "🏃"), "Gehen": ("Caminata", "🚶"),
    "Wandern": ("Senderismo", "🥾"), "Krafttraining": ("Fuerza", "🏋️"),
    "Workout": ("Entrenamiento", "💪"),
    # italiano
    "Ciclismo": ("Bici", "🚴"), "Corsa": ("Running", "🏃"), "Camminata": ("Caminata", "🚶"),
    "Escursionismo": ("Senderismo", "🥾"), "Allenamento con i pesi": ("Fuerza", "🏋️"),
    # neerlandés
    "Fietsen": ("Bici", "🚴"), "Hardlopen": ("Running", "🏃"), "Wandelen": ("Caminata", "🚶"),
}

REGION_ES = {
    "Santiago Metropolitan": "Región Metropolitana",
    "Valparaiso": "Valparaíso",
    "Maule": "Maule",
    "O'Higgins": "O'Higgins",
    "Biobio": "Biobío",
}

COUNTRY_ES = {
    "CL": "Chile", "ES": "España", "AR": "Argentina", "PE": "Perú", "BO": "Bolivia",
    "US": "Estados Unidos", "BR": "Brasil", "UY": "Uruguay", "PY": "Paraguay",
    "CO": "Colombia", "MX": "México", "EC": "Ecuador", "VE": "Venezuela",
    "FR": "Francia", "PT": "Portugal", "IT": "Italia", "DE": "Alemania",
    "GB": "Reino Unido", "CH": "Suiza", "AT": "Austria", "NL": "Países Bajos",
    "BE": "Bélgica", "MA": "Marruecos", "ZA": "Sudáfrica", "AU": "Australia",
    "NZ": "Nueva Zelanda", "CA": "Canadá", "JP": "Japón", "TH": "Tailandia",
}


def num(v):
    if v is None:
        return None
    v = v.strip()
    if not v:
        return None
    v = v.replace("\u00a0", "").replace(" ", "")
    v = v.replace(",", ".")
    try:
        return float(v)
    except ValueError:
        return None


def intnum(v):
    n = num(v)
    return int(n) if n is not None else None


DATE_DMY = re.compile(
    r"(\d{1,2})\s+(?:de\s+)?([A-Za-zÀ-ÿ]+\.?)\s+(?:de\s+)?(\d{4})[,;\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?",
    re.I)
DATE_MDY = re.compile(
    r"([A-Za-zÀ-ÿ]+\.?)\s+(\d{1,2}),?\s+(\d{4})[,;\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?",
    re.I)


def _month(token):
    key = token.lower().strip().rstrip(".")
    return MONTHS.get(key) or MONTHS.get(key[:4]) or MONTHS.get(key[:3])


def parse_date(s):
    """Understands "13 déc. 2026, 18:16:24" and "Dec 13, 2026, 6:16:24 PM"."""
    s = (s or "").strip()
    m = DATE_DMY.match(s)
    if m:
        day, mon, year, hh, mm, ss, ampm = m.groups()
        month = _month(mon)
    else:
        m = DATE_MDY.match(s)
        if not m:
            return None
        mon, day, year, hh, mm, ss, ampm = m.groups()
        month = _month(mon)
    if not month:
        return None
    h = int(hh)
    if ampm:
        h = h % 12 + (12 if ampm.upper() == "PM" else 0)
    try:
        return datetime(int(year), month, int(day), h, int(mm), int(ss or 0))
    except ValueError:
        return None


def load_rows():
    z = zipfile.ZipFile(ZIP)
    raw = z.read("activities.csv").decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(raw)))
    hdr, body = rows[0], rows[1:]
    out = []
    seen = set()
    for r in body:
        if len(r) < 45:
            continue
        aid = r[0]
        if aid in seen:
            continue
        seen.add(aid)
        dt = parse_date(r[1])
        if not dt:
            continue
        typ = r[3].strip()
        label, emoji = TYPES.get(typ, (typ or "Otro", "•"))
        out.append({
            "id": aid,
            "dt": dt,
            "name": r[2].strip(),
            "type_raw": typ,
            "type": label,
            "emoji": emoji,
            "elapsed_s": intnum(r[5]),
            "distance_km": num(r[6]),
            "max_hr": intnum(r[7]),
            "relative_effort": intnum(r[8]),
            "file": r[12].strip(),
            "moving_s": intnum(r[16]),
            "distance_m": num(r[17]),
            "elev_gain": num(r[20]),
            "avg_speed_ms": num(r[19]),
            "max_speed_ms": num(r[18]),
            "avg_hr": intnum(r[31]),
            "calories": intnum(r[34]),
            "gear": (r[11] or r[68] or r[69] or "").strip(),
            "start_time": r[45].strip(),
        })
    return out


def track_path(rel):
    if not rel:
        return None
    p = os.path.join(RAW_ROOT, rel)
    return p if os.path.exists(p) else None


def sample_points(pts, n=7):
    if not pts:
        return []
    if len(pts) <= n:
        return pts
    step = (len(pts) - 1) / (n - 1)
    return [pts[int(round(i * step))] for i in range(n)]


def haversine(a, b):
    R = 6371.0
    dlat = math.radians(b[0] - a[0])
    dlon = math.radians(b[1] - a[1])
    la1, la2 = math.radians(a[0]), math.radians(b[0])
    h = math.sin(dlat / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dlon / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def hr_zones(pts, max_hr):
    """Time in HR zones, using real timestamps when available."""
    best = max_hr or 190
    bounds = [0.60, 0.70, 0.80, 0.90]
    zones = [0.0] * 5
    have_t = [p for p in pts if "hr" in p and isinstance(p.get("t"), (int, float))]
    have_t.sort(key=lambda p: p["t"])
    if len(have_t) < 10:
        return None
    total = 0.0
    for i in range(1, len(have_t)):
        dt = have_t[i]["t"] - have_t[i - 1]["t"]
        if dt <= 0 or dt > 60:
            dt = 5
        total += dt
        frac = have_t[i]["hr"] / best
        idx = 0
        for b_i, b in enumerate(bounds):
            if frac >= b:
                idx = b_i + 1
        zones[idx] += dt
    if total <= 0:
        return None
    return {"zones": [z / total for z in zones], "seconds": total}


def zip_name():
    return EXPORT_NAME or os.path.basename(ZIP)


def athlete_name(zip_path):
    """First name from profile.csv (works for any language: same column)."""
    try:
        with zipfile.ZipFile(zip_path) as z:
            raw = z.read("profile.csv").decode("utf-8-sig")
        rows = list(csv.reader(io.StringIO(raw)))
        if len(rows) > 1 and len(rows[1]) > 2:
            name = rows[1][2].strip()
            if name:
                return name[:24]
    except Exception:
        pass
    return "Tú"


def pick_year(rows):
    years = [r["dt"].year for r in rows]
    if not years:
        return datetime.now().year
    cur_year = datetime.now().year
    return cur_year if cur_year in years else max(years)


def main(year=None, athlete=None):
    global YEAR, ATHLETE
    rows = load_rows()
    if not rows:
        raise ValueError("El export no tiene actividades legibles")
    YEAR = year or YEAR or pick_year(rows)
    ATHLETE = athlete or ATHLETE or athlete_name(ZIP)
    print(f"rows parsed: {len(rows)}")
    cur = [r for r in rows if r["dt"].year == YEAR]
    prev = [r for r in rows if r["dt"].year == YEAR - 1]
    if not cur:
        raise ValueError(f"No hay actividades en {YEAR}")
    print(f"{YEAR}: {len(cur)} activities | {YEAR-1}: {len(prev)}")

    # ---- tracks, countries, hr zones -------------------------------------
    geo_cache = {}
    all_coords = []
    for r in cur + prev:
        p = track_path(r["file"])
        if not p:
            continue
        pts = read_track(p)
        # keep only plausible points
        pts = [q for q in pts if -90 <= q["lat"] <= 90 and -180 <= q["lon"] <= 180
               and not (abs(q["lat"]) < 0.001 and abs(q["lon"]) < 0.001)]
        if not pts:
            continue
        geo_cache[r["id"]] = pts
        for q in sample_points(pts, 5):
            all_coords.append((q["lat"], q["lon"]))

    print(f"tracks with GPS: {len(geo_cache)} | points to geocode: {len(all_coords)}")

    import reverse_geocoder as rg
    results = rg.search(all_coords, mode="1") if all_coords else []
    for r, res in zip((r for r in cur + prev if r["id"] in geo_cache), [None]):
        pass  # placeholder; assignment below uses an index walk

    # walk in the same order used to build all_coords
    idx = 0
    for r in cur + prev:
        pts = geo_cache.get(r["id"])
        if not pts:
            continue
        cc = Counter()
        sample = sample_points(pts, 5)
        for i, _ in enumerate(sample):
            cc[results[idx]["cc"]] += 1
            if i == 0:
                r["city"] = results[idx]["name"]
                r["region"] = results[idx]["admin1"]
            idx += 1
        r["country"] = cc.most_common(1)[0][0]
        r["start"] = [round(pts[0]["lat"], 4), round(pts[0]["lon"], 4)]
        r["end"] = [round(pts[-1]["lat"], 4), round(pts[-1]["lon"], 4)]
        r["geo_points"] = len(pts)

    # countries for activities without GPS: nearest GPS activity within 12 h
    gps = [r for r in cur if r.get("country")]
    gps.sort(key=lambda r: r["dt"])
    for r in cur:
        if r.get("country"):
            continue
        best = None
        for g in gps:
            d = abs((g["dt"] - r["dt"]).total_seconds())
            if d <= 12 * 3600 and (best is None or d < best[0]):
                best = (d, g)
        if best:
            r["country"] = best[1]["country"]
            r["country_inferred"] = True

    # HR zones (needs the year max)
    max_hr_all = max([r["max_hr"] for r in cur if r["max_hr"]] or [190])
    for r in cur:
        pts = geo_cache.get(r["id"])
        if pts:
            z = hr_zones(pts, max_hr_all)
            if z:
                r["hr_zones"] = z

    # ---- aggregates ------------------------------------------------------
    def agg(items):
        mov = sum((r["moving_s"] or r["elapsed_s"] or 0) for r in items)
        dist = sum((r["distance_km"] or 0) for r in items)
        elev = sum((r["elev_gain"] or 0) for r in items)
        return {
            "count": len(items),
            "moving_s": mov,
            "elapsed_s": sum((r["elapsed_s"] or 0) for r in items),
            "km": dist,
            "elev": elev,
            "calories": sum((r["calories"] or 0) for r in items),
            "days": len({r["dt"].date() for r in items}),
        }

    totals = agg(cur)
    totals_prev = agg(prev)

    by_type = {}
    for label in sorted({r["type"] for r in cur}, key=lambda t: -sum(
            (r["distance_km"] or 0) for r in cur if r["type"] == t)):
        items = [r for r in cur if r["type"] == label]
        a = agg(items)
        b = agg([r for r in prev if r["type"] == label])
        a["emoji"] = items[0]["emoji"]
        a["prev"] = b
        a["best"] = max((r["distance_km"] or 0) for r in items)
        by_type[label] = a

    # monthly
    monthly = []
    for m in range(1, 13):
        items = [r for r in cur if r["dt"].month == m]
        a = agg(items)
        a["month"] = m
        monthly.append(a)

    # countries
    countries = {}
    for r in cur:
        cc = r.get("country")
        if not cc:
            continue
        c = countries.setdefault(cc, {"code": cc, "count": 0, "km": 0.0, "seconds": 0,
                                      "elev": 0.0, "dates": set(), "inferred": 0,
                                      "coords": [], "types": Counter()})
        c["count"] += 1
        c["km"] += r["distance_km"] or 0
        c["seconds"] += r["moving_s"] or r["elapsed_s"] or 0
        c["elev"] += r["elev_gain"] or 0
        c["dates"].add(r["dt"].date())
        c["types"][r["type"]] += 1
        if r.get("country_inferred"):
            c["inferred"] += 1
        if r.get("start"):
            c["coords"].append(r["start"])
    countries_out = []
    for c in countries.values():
        name = COUNTRY_ES.get(c["code"], c["code"])
        med_lat = statistics.median(x[0] for x in c["coords"]) if c["coords"] else None
        med_lon = statistics.median(x[1] for x in c["coords"]) if c["coords"] else None
        countries_out.append({
            "code": c["code"], "name": name, "count": c["count"],
            "km": round(c["km"], 1), "seconds": c["seconds"], "elev": round(c["elev"]),
            "days": len(c["dates"]), "inferred": c["inferred"],
            "top_type": c["types"].most_common(1)[0][0],
            "center": [round(med_lat, 3), round(med_lon, 3)] if med_lat is not None else None,
        })
    countries_out.sort(key=lambda c: -c["count"])

    # heat points for the map (start location of every geo activity)
    heat = []
    for r in cur:
        if r.get("start"):
            heat.append({"lat": r["start"][0], "lon": r["start"][1], "t": r["type"]})

    # regions (admin level 1) of the geolocated sessions
    regions = {}
    for r in cur:
        reg = r.get("region")
        if not reg:
            continue
        g = regions.setdefault(reg, {"code": reg, "name": REGION_ES.get(reg, reg), "count": 0,
                                     "km": 0.0, "elev": 0.0, "coords": []})
        g["count"] += 1
        g["km"] += r["distance_km"] or 0
        g["elev"] += r["elev_gain"] or 0
        if r.get("start"):
            g["coords"].append(r["start"])
    regions_out = []
    for g in regions.values():
        g["km"] = round(g["km"], 1)
        g["elev"] = round(g["elev"])
        if g["coords"]:
            g["center"] = [round(statistics.median(c[0] for c in g["coords"]), 3),
                           round(statistics.median(c[1] for c in g["coords"]), 3)]
        g.pop("coords")
        regions_out.append(g)
    regions_out.sort(key=lambda g: -g["count"])

    # "home" window: bounding box of every GPS point within 30 km of the median
    home_view = None
    allpts = []
    for r in cur:
        allpts.extend((geo_cache.get(r["id"]) or [])[::3])
    if len(allpts) >= 200:
        clat = statistics.median(p["lat"] for p in allpts)
        clon = statistics.median(p["lon"] for p in allpts)
        near = [p for p in allpts if haversine((clat, clon), (p["lat"], p["lon"])) <= 30]
        if near:
            home_view = [round(min(p["lat"] for p in near), 3), round(min(p["lon"] for p in near), 3),
                         round(max(p["lat"] for p in near), 3), round(max(p["lon"] for p in near), 3)]

    # bounding box of every geolocated point of the year
    bbox = None
    if geo_cache:
        lats, lons = [], []
        for r in cur:
            for q in sample_points(geo_cache.get(r["id"]) or [], 3):
                lats.append(q["lat"])
                lons.append(q["lon"])
        if lats:
            bbox = [round(min(lats), 3), round(min(lons), 3),
                    round(max(lats), 3), round(max(lons), 3)]

    # ---- HR summary ------------------------------------------------------
    hr_items = [r for r in cur if r.get("avg_hr") and (r.get("moving_s") or r.get("elapsed_s"))]
    hr_weight = sum(((r["moving_s"] or r["elapsed_s"]) * r["avg_hr"]) for r in hr_items)
    hr_total = sum((r["moving_s"] or r["elapsed_s"]) for r in hr_items)
    zones_total = [0.0] * 5
    zones_seconds = 0.0
    for r in cur:
        z = r.get("hr_zones")
        if z:
            for i in range(5):
                zones_total[i] += z["zones"][i] * z["seconds"]
            zones_seconds += z["seconds"]
    zones_pct = [round(x / zones_seconds * 100, 1) for x in zones_total] if zones_seconds else None
    hr = {
        "avg": round(hr_weight / hr_total) if hr_total else None,
        "max": max_hr_all,
        "max_activity": None,
        "sessions": len(hr_items),
        "zones_pct": zones_pct,
        "zones_hours": [round(x / 3600, 1) for x in zones_total] if zones_seconds else None,
    }
    mx = max((r for r in cur if r["max_hr"]), key=lambda r: r["max_hr"], default=None)
    if mx:
        hr["max_activity"] = {"name": mx["name"], "date": mx["dt"].date().isoformat(),
                              "type": mx["type"], "hr": mx["max_hr"]}

    # ---- records ---------------------------------------------------------
    def pick(items, key, minimum=0):
        items = [r for r in items if (key(r) or 0) >= minimum]
        if not items:
            return None
        r = max(items, key=lambda x: key(x) or 0)
        return {"value": key(r), "name": r["name"],
                "date": r["dt"].date().isoformat(), "type": r["type"], "id": r["id"]}

    rides = [r for r in cur if r["type"] == "Bici"]
    runs = [r for r in cur if r["type"] == "Running"]
    walks = [r for r in cur if r["type"] in ("Caminata", "Senderismo")]

    def kmh(r):
        secs = r["moving_s"] or r["elapsed_s"]
        if not r["distance_km"] or not secs:
            return 0
        return r["distance_km"] / (secs / 3600)

    records = {
        "longest_ride": pick(rides, lambda r: r["distance_km"]),
        "fastest_ride": pick(rides, lambda r: kmh(r) if (r["distance_km"] or 0) >= 15 else 0),
        "biggest_climb": pick(cur, lambda r: r["elev_gain"]),
        "longest_run": pick(runs, lambda r: r["distance_km"]),
        "longest_session": pick(cur, lambda r: (r["moving_s"] or r["elapsed_s"]) / 3600),
        "longest_walk": pick(walks, lambda r: r["distance_km"]),
        "max_effort": pick(cur, lambda r: r["relative_effort"]),
    }

    # per-day / per-week bests
    day_km = defaultdict(float)
    day_elev = defaultdict(float)
    day_count = Counter()
    day_secs = defaultdict(float)
    for r in cur:
        d = r["dt"].date().isoformat()
        day_km[d] += r["distance_km"] or 0
        day_elev[d] += r["elev_gain"] or 0
        day_secs[d] += r["moving_s"] or r["elapsed_s"] or 0
        day_count[d] += 1
    week_km = defaultdict(float)
    for r in cur:
        iso = r["dt"].isocalendar()
        week_km[f"{iso[0]}-W{iso[1]:02d}"] += r["distance_km"] or 0

    best_day = max(day_km.items(), key=lambda kv: kv[1])
    best_day_elev = max(day_elev.items(), key=lambda kv: kv[1])
    best_week = max(week_km.items(), key=lambda kv: kv[1])
    records["best_day_km"] = {"date": best_day[0], "value": round(best_day[1], 1),
                              "count": day_count[best_day[0]]}
    records["best_day_elev"] = {"date": best_day_elev[0], "value": round(best_day_elev[1])}
    records["best_week_km"] = {"week": best_week[0], "value": round(best_week[1], 1)}

    # streaks
    days = sorted({r["dt"].date() for r in cur})
    best_streak = cur_streak = 1 if days else 0
    for a, b in zip(days, days[1:]):
        if (b - a).days == 1:
            cur_streak += 1
            best_streak = max(best_streak, cur_streak)
        else:
            cur_streak = 1
    # weeks with any activity
    weeks = {r["dt"].isocalendar()[:2] for r in cur}
    streak = {"best_days": best_streak, "active_days": len(days), "weeks": len(weeks)}

    # biggest month by km
    best_month = max(monthly, key=lambda m: m["km"])

    # ---- hero visuals: real elevation profile + real HR trace -----------
    def elevation_profile(pts, n=160):
        pts = [p for p in pts if "alt" in p]
        if len(pts) < 30:
            return None
        cum = [0.0]
        for a, b in zip(pts, pts[1:]):
            cum.append(cum[-1] + haversine((a["lat"], a["lon"]), (b["lat"], b["lon"])))
        total = cum[-1]
        if total <= 0:
            return None
        out = []
        j = 0
        for i in range(n):
            target = total * i / (n - 1)
            while j < len(cum) - 2 and cum[j + 1] < target:
                j += 1
            out.append([round(cum[j], 2), round(pts[j]["alt"])])
        return {"points": out, "km": round(total, 1),
                "min_alt": round(min(p[1] for p in out)),
                "max_alt": round(max(p[1] for p in out))}

    def hr_trace(pts, n=180):
        pts = [p for p in pts if "hr" in p and "t" in p]
        if len(pts) < 40:
            return None
        pts.sort(key=lambda p: p["t"])
        t0, t1 = pts[0]["t"], pts[-1]["t"]
        if t1 - t0 < 60:
            return None
        out = []
        j = 0
        for i in range(n):
            target = t0 + (t1 - t0) * i / (n - 1)
            while j < len(pts) - 2 and pts[j + 1]["t"] < target:
                j += 1
            out.append(pts[j]["hr"])
        return {"bpm": out, "minutes": round((t1 - t0) / 60, 1)}

    elevation = None
    climb = records.get("biggest_climb")
    if climb:
        act = next((r for r in cur if r["id"] == climb["id"]), None)
        if act:
            prof = elevation_profile(geo_cache.get(act["id"], []))
            if prof:
                prof.update({"name": act["name"], "date": act["dt"].date().isoformat(),
                             "type": act["type"], "gain": round(act["elev_gain"] or 0)})
                elevation = prof

    hr["trace"] = None
    if mx:
        tr = hr_trace(geo_cache.get(mx["id"], []))
        if tr:
            tr["name"] = mx["name"]
            tr["max"] = mx["max_hr"]
            hr["trace"] = tr

    # ---- output ----------------------------------------------------------
    def slim(r):
        out = {
            "id": r["id"],
            "date": r["dt"].isoformat(),
            "name": r["name"],
            "type": r["type"],
            "emoji": r["emoji"],
            "km": round(r["distance_km"], 2) if r["distance_km"] is not None else None,
            "moving_s": r["moving_s"],
            "elapsed_s": r["elapsed_s"],
            "elev": round(r["elev_gain"]) if r["elev_gain"] is not None else None,
            "avg_hr": r["avg_hr"],
            "max_hr": r["max_hr"],
            "speed": round(r["distance_km"] / ((r["moving_s"] or r["elapsed_s"]) / 3600), 1)
            if r["distance_km"] and (r["moving_s"] or r["elapsed_s"]) else None,
            "vmax": round(r["max_speed_ms"] * 3.6, 1) if r.get("max_speed_ms") else None,
            "kcal": r.get("calories"),
            "effort": r.get("relative_effort"),
            "gear": r.get("gear") or None,
            "country": r.get("country"),
            "region": r.get("region"),
        }
        return out

    activities = sorted(cur, key=lambda r: -r["dt"].timestamp())

    # export metadata (for the "everything comes from this export" line)
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", zip_name())
    export_date = f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else \
        max(r["dt"] for r in cur).date().isoformat()

    data = {
        "generated": datetime.now(timezone.utc).isoformat(),
        "year": YEAR,
        "athlete": ATHLETE,
        "export": {"date": export_date, "total_activities": len(rows),
                   "filename": zip_name()},
        "totals": {
            "count": totals["count"],
            "hours": round(totals["moving_s"] / 3600, 1),
            "elapsed_hours": round(totals["elapsed_s"] / 3600, 1),
            "km": round(totals["km"], 1),
            "elev": round(totals["elev"]),
            "calories": totals["calories"],
            "active_days": totals["days"],
        },
        "prev": {
            "count": totals_prev["count"],
            "hours": round(totals_prev["moving_s"] / 3600, 1),
            "km": round(totals_prev["km"], 1),
            "elev": round(totals_prev["elev"]),
            "active_days": totals_prev["days"],
        },
        "by_type": by_type,
        "monthly": monthly,
        "countries": countries_out,
        "regions": regions_out,
        "geo_sessions": len(heat),
        "bbox": bbox,
        "home_view": home_view,
        "period": {
            "first": min(r["dt"] for r in cur).date().isoformat(),
            "last": max(r["dt"] for r in cur).date().isoformat(),
            "days_elapsed": (max(r["dt"] for r in cur).date() - datetime(YEAR, 1, 1).date()).days + 1,
        },
        "heat": heat,
        "hr": hr,
        "elevation": elevation,
        "records": records,
        "streak": streak,
        "best_month": {"month": best_month["month"], "km": round(best_month["km"], 1),
                       "hours": round(best_month["moving_s"] / 3600, 1)},
        "activities": [slim(r) for r in activities],
    }

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print("wrote", OUT, round(os.path.getsize(OUT) / 1024), "KB")
    print(json.dumps({k: data[k] for k in ("totals", "prev", "streak")}, indent=2, ensure_ascii=False))
    print("countries:", [(c["name"], c["count"]) for c in countries_out])
    print("types:", {k: (v["count"], round(v["km"]), round(v["prev"]["km"])) for k, v in by_type.items()})
    return {
        "year": YEAR,
        "athlete": ATHLETE,
        "rows": len(rows),
        "activities": len(cur),
        "totals": data["totals"],
        "export_date": export_date,
        "types": {k: v["count"] for k, v in by_type.items()},
    }


if __name__ == "__main__":
    main()
