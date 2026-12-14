#!/usr/bin/env python3
"""Create a session (upload + wait) and print the cookie token. For manual testing."""
import http.cookiejar
import json
import sys
import time
import urllib.request

BASE = os.environ.get("BASE", "http://127.0.0.1:8099")
ZIP = sys.argv[1] if len(sys.argv) > 1 else "export.zip"
cj = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
req = urllib.request.Request(f"{BASE}/upload?name={ZIP}", data=open(ZIP, "rb"),
                             headers={"Content-Type": "application/zip"})
print("upload:", op.open(req).read().decode())
while True:
    s = json.loads(op.open(BASE + "/api/session").read())
    if s["state"] in ("ready", "error"):
        print("state:", s["state"], s.get("error") or "")
        break
    time.sleep(2)
tok = [c.value for c in cj if c.name == "wrapped_sid"][0]
print("TOKEN", tok)
print("expires", s.get("expires"))
