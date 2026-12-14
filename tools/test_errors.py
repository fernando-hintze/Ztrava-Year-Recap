#!/usr/bin/env python3
"""Concurrency + error-path checks."""
import http.cookiejar
import io
import json
import os
import threading
import time
import urllib.request
import zipfile

BASE = os.environ.get("BASE", "http://127.0.0.1:8099")


def client():
    cj = http.cookiejar.CookieJar()
    return cj, urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))


def upload(op, name, data):
    req = urllib.request.Request(f"{BASE}/upload?name={name}", data=data,
                                 headers={"Content-Type": "application/zip"})
    try:
        with op.open(req) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def wait(op, tmax=120):
    t0 = time.time()
    while time.time() - t0 < tmax:
        s = json.loads(op.open(BASE + "/api/session").read())
        if s["state"] in ("ready", "error"):
            return s
        time.sleep(1)
    return {"state": "timeout"}


# --- error paths
cj, op = client()
print("txt as zip     :", upload(op, "nota.zip", b"hola que tal, esto no es un zip"))
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w") as z:
    z.writestr("readme.txt", "sin activities")
print("zip sin csv    :", upload(op, "vacio.zip", buf.getvalue()))
s = wait(op)
print("  -> state:", s["state"], "|", s.get("error"))

buf = io.BytesIO()
with zipfile.ZipFile(buf, "w") as z:
    z.writestr("activities.csv", "a,b,c\n1,2,3\n")
print("csv inválido   :", upload(op, "malo.zip", buf.getvalue()))
s = wait(op)
print("  -> state:", s["state"], "|", s.get("error"))

# --- 3 concurrent sessions with the mini export
mini = open("/tmp/mini.zip", "rb").read()
results = [None] * 3


def job(i):
    cj, op = client()
    st, body = upload(op, f"mini{i}.zip", mini)
    s = wait(op)
    ok = False
    if s["state"] == "ready":
        tok = [c.value for c in cj if c.name == "wrapped_sid"][0]
        d = json.loads(op.open(f"{BASE}/s/{tok}/data.json").read())
        ok = d["totals"]["count"] == 4
    results[i] = (st, s["state"], s.get("athlete"), ok)


ts = [threading.Thread(target=job, args=(i,)) for i in range(3)]
for t in ts:
    t.start()
for t in ts:
    t.join()
print("concurrentes   :", results)
print("sesiones en disco:", sorted(os.listdir("sessions")))
