#!/usr/bin/env python3
"""Build a tiny synthetic Strava export (no GPS, no HR) to test edge cases."""
import csv
import io
import sys
import zipfile

NCOL = 104


def row(**kw):
    r = [""] * NCOL
    r[0] = kw["id"]
    r[1] = kw["date"]
    r[2] = kw["name"]
    r[3] = kw["type"]
    r[4] = kw.get("desc", "")
    r[6] = kw.get("km", "")
    r[7] = kw.get("max_hr", "")
    r[8] = kw.get("effort", "")
    r[11] = kw.get("gear", "")
    r[12] = kw.get("file", "")
    r[16] = kw.get("moving", "")
    r[17] = kw.get("dist_m", "")
    r[18] = kw.get("vmax", "")
    r[19] = kw.get("vavg", "")
    r[20] = kw.get("elev", "")
    r[31] = kw.get("avg_hr", "")
    r[34] = kw.get("kcal", "")
    r[45] = kw.get("start", "")
    return r


out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/mini.zip"
rows = [
    row(id="1", date="3 feb. 2026, 18:10:00", name="Pesas", type="WeightTraining",
        moving="3600", elev="0", kcal="220", effort="42", start="3 feb. 2026, 18:10:00"),
    row(id="2", date="10 mar. 2026, 07:30:00", name="Yoga", type="Yoga",
        moving="2700", elev="0", kcal="130", effort="18", start="10 mar. 2026, 07:30:00"),
    row(id="3", date="19 mar. 2026, 19:00:00", name="Pesas", type="WeightTraining",
        moving="3900", elev="0", kcal="260", effort="55", start="19 mar. 2026, 19:00:00"),
    row(id="4", date="2 abr. 2026, 08:00:00", name="Caminata", type="Walk",
        km="6.2", dist_m="6200", moving="4200", elev="45", kcal="300", effort="30",
        start="2 abr. 2026, 08:00:00"),
]
hdr = ["Activity ID", "Activity Date", "Activity Name", "Activity Type", "Activity Description"]
hdr += [f"c{i}" for i in range(len(hdr), NCOL)]
buf = io.StringIO()
w = csv.writer(buf)
w.writerow(hdr)
for r in rows:
    w.writerow(r)

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("activities.csv", buf.getvalue())
    z.writestr("profile.csv", "Header,1\n1,Alex,Demo\n")
print("wrote", out)
