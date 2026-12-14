#!/usr/bin/env python3
"""End-to-end check of the multi-user flow against a running server."""
import http.cookiejar
import json
import os
import sys
import time
import urllib.request

BASE = os.environ.get("BASE", "http://127.0.0.1:8099")
ZIP = sys.argv[1] if len(sys.argv) > 1 else "export.zip"

cj = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))


def get(path):
    with op.open(BASE + path) as r:
        return r.status, r.read()


# 1. upload
size = os.path.getsize(ZIP)
print("uploading", ZIP, round(size / 1e6, 1), "MB")
t0 = time.time()
req = urllib.request.Request(f"{BASE}/upload?name={os.path.basename(ZIP)}", data=open(ZIP, "rb"),
                             headers={"Content-Type": "application/zip"})
with op.open(req) as r:
    print("  ->", r.status, r.read().decode(), f"({round(time.time()-t0,1)} s)")
print("  cookies:", [c.name + "=" + c.value[:8] + "…" for c in cj])

# 2. poll
deadline = time.time() + 600
last = None
while time.time() < deadline:
    st, body = get("/api/session")
    s = json.loads(body)
    key = (s.get("state"), s.get("pct"), s.get("msg"))
    if key != last:
        print("  ", s.get("state"), s.get("pct"), "·", s.get("msg") or s.get("error"))
        last = key
    if s.get("state") in ("ready", "error"):
        break
    time.sleep(1.5)
print("final:", json.dumps({k: s.get(k) for k in ("state", "athlete", "year", "activities", "error")}, ensure_ascii=False))

# 3. pages
for p in ("/", "/app", "/s/<tok>/data.json", "/s/<tok>/mapdata.json", "/s/<tok>/tiles.json"):
    if p.startswith("/s/<tok>"):
        tok = [c.value for c in cj if c.name == "wrapped_sid"][0]
        p = p.replace("<tok>", tok)
    try:
        st, body = get(p)
        print(f"  GET {p[:40]:42s} {st} {len(body)} B")
    except Exception as e:
        print(f"  GET {p[:40]:42s} ERR {e}")

# 4. without cookie the session must be forbidden
try:
    with urllib.request.urlopen(BASE + f"/s/{tok}/data.json") as r:
        print("  !! no-cookie access allowed", r.status)
except Exception as e:
    print("  no-cookie access:", e)

# 5. logout
st, body = get("/api/session")
req = urllib.request.Request(BASE + "/api/logout", data=b"", method="POST")
with op.open(req) as r:
    print("logout ->", r.status, r.read().decode())
st, body = get("/api/session")
print("after logout:", body.decode())
print("session dir exists:", os.path.isdir(os.path.join("sessions", tok)))
