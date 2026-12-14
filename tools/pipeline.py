#!/usr/bin/env python3
"""Run the whole wrapped build for ONE Strava export.

Used by site/server.py (per-user sessions) and usable from the CLI:

    python3 tools/pipeline.py export.zip --work /tmp/w --out /tmp/out
"""
from __future__ import annotations

import csv
import io
import os
import sys
import time
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_data  # noqa: E402
import build_map   # noqa: E402
import build_tiles # noqa: E402

MAX_ACTIVITIES_CSV = 60 * 1024 * 1024      # 60 MB
MAX_TRACK_BYTES = 2_000_000_000            # 2 GB of GPS files
MIN_COLUMNS = 46


class ExportError(Exception):
    """Friendly, user-facing problem with the uploaded export."""


def read_csv_rows(zip_path):
    """Validate the zip and return the parsed activities.csv rows."""
    if not zipfile.is_zipfile(zip_path):
        raise ExportError("El archivo no es un ZIP válido. Sube el ZIP original de Strava.")
    try:
        with zipfile.ZipFile(zip_path) as z:
            real = next((n for n in z.namelist() if n.lower() == "activities.csv"), None)
            if not real:
                raise ExportError("El ZIP no contiene activities.csv. "
                                  "Sube el export completo de Strava sin descomprimir.")
            info = z.getinfo(real)
            if info.file_size > MAX_ACTIVITIES_CSV:
                raise ExportError("activities.csv es demasiado grande.")
            raw = z.read(real).decode("utf-8-sig", "replace")
    except zipfile.BadZipFile:
        raise ExportError("El ZIP está dañado o incompleto. Vuelve a descargarlo desde Strava.")
    rows = list(csv.reader(io.StringIO(raw)))
    if not rows or len(rows) < 2:
        raise ExportError("activities.csv está vacío: el export no tiene actividades.")
    if len(rows[0]) < MIN_COLUMNS:
        raise ExportError("El formato de activities.csv no parece el de Strava.")
    body = [r for r in rows[1:] if len(r) >= MIN_COLUMNS]
    if not body:
        raise ExportError("No hay actividades legibles en este export.")
    return body


def extract_tracks(zip_path, work_dir, rows):
    """Extract ONLY the GPS files referenced by activities.csv."""
    os.makedirs(work_dir, exist_ok=True)
    wanted = []
    seen = set()
    for r in rows:
        rel = (r[12] or "").strip()
        if not rel or rel in seen:
            continue
        rel = rel.replace("\\", "/")
        if not rel.startswith("activities/") or ".." in rel:
            continue
        seen.add(rel)
        wanted.append(rel)
    total = 0
    got = 0
    with zipfile.ZipFile(zip_path) as z:
        names = set(z.namelist())
        for rel in wanted:
            if rel not in names:
                continue
            info = z.getinfo(rel)
            if total + info.file_size > MAX_TRACK_BYTES:
                break
            dest = os.path.join(work_dir, rel)
            if os.path.exists(dest) and os.path.getsize(dest) == info.file_size:
                total += info.file_size
                got += 1
                continue
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with z.open(info) as src, open(dest, "wb") as dst:
                while True:
                    chunk = src.read(1 << 20)
                    if not chunk:
                        break
                    dst.write(chunk)
            total += info.file_size
            got += 1
    return got


def process_export(zip_path, work_dir, out_dir, export_name=None, progress=None,
                   tiles=True, tile_budget=90.0, athlete=None, year=None):
    """Build data.json + mapdata.json (+ tiles) for one export.

    progress(pct:int, message:str) is optional.
    Returns the summary dict from build_data.main().
    """
    def step(pct, msg):
        if progress:
            try:
                progress(pct, msg)
            except Exception:
                pass
        print(f"[pipeline {pct:3d}%] {msg}", flush=True)

    t0 = time.time()
    step(4, "Comprobando el archivo…")
    rows = read_csv_rows(zip_path)

    step(10, f"Extrayendo {len(rows)} actividades…")
    n_files = extract_tracks(zip_path, work_dir, rows)
    step(22, f"{len(rows)} actividades · {n_files} archivos GPS")

    os.makedirs(out_dir, exist_ok=True)

    # ---- build_data ----
    build_data.ZIP = zip_path
    build_data.RAW_ROOT = work_dir
    build_data.OUT = os.path.join(out_dir, "data.json")
    build_data.EXPORT_NAME = export_name
    build_data.ATHLETE = athlete
    build_data.YEAR = year
    step(28, "Procesando actividades…")
    summary = build_data.main()
    step(58, "Calculando territorios y trazas…")

    # ---- build_map ----
    build_map.ZIP_PATH = zip_path
    build_map.RAW_DIR = work_dir
    build_map.DATA = build_data.OUT
    build_map.OUT = os.path.join(out_dir, "mapdata.json")
    build_map.main()
    step(76, "Preparando mapas…")

    # ---- build_tiles (best effort, time-boxed) ----
    if tiles:
        build_tiles.DATA = build_data.OUT
        build_tiles.MAP = build_map.OUT
        build_tiles.OUT_DIR = os.path.join(out_dir, "tiles")
        build_tiles.OUT = os.path.join(out_dir, "tiles.json")
        build_tiles.TIME_BUDGET = tile_budget
        build_tiles.FETCH_SLEEP = 0.02
        try:
            os.makedirs(build_tiles.OUT_DIR, exist_ok=True)
            build_tiles.main()
        except Exception as e:  # never fail the build for the base maps
            print("  ! tiles failed:", e)
            with open(build_tiles.OUT, "w", encoding="utf-8") as f:
                f.write('{"attribution":"","ext":"jpg","maps":{}}')
    else:
        os.makedirs(os.path.join(out_dir, "tiles"), exist_ok=True)
        with open(os.path.join(out_dir, "tiles.json"), "w", encoding="utf-8") as f:
            f.write('{"attribution":"","ext":"jpg","maps":{}}')

    step(100, f"Listo en {round(time.time() - t0)} s")
    summary = dict(summary)
    summary["seconds"] = round(time.time() - t0, 1)
    summary["tracks"] = n_files
    return summary


def main():
    import argparse
    import json
    ap = argparse.ArgumentParser()
    ap.add_argument("zip")
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--name", default=None)
    ap.add_argument("--no-tiles", action="store_true")
    ap.add_argument("--year", type=int, default=None)
    ap.add_argument("--athlete", default=None)
    a = ap.parse_args()
    try:
        s = process_export(a.zip, a.work, a.out, export_name=a.name,
                           tiles=not a.no_tiles, year=a.year, athlete=a.athlete)
    except ExportError as e:
        print(f"ERROR: {e}", flush=True)
        sys.exit(2)
    print(json.dumps(s, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
