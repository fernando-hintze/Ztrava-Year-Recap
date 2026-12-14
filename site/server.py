#!/usr/bin/env python3
"""Multi-user server for the "año en movimiento" wrapped.

  /                landing (subir export) o redirige a /app si hay sesión
  /app             la aplicación (usa /s/<token>/... según la cookie)
  /s/<token>/*     datos de la sesión (data.json, mapdata.json, tiles...)
  POST /upload     sube el ZIP (cuerpo binario) -> procesa en segundo plano
  GET  /api/session estado de la sesión actual
  POST /api/logout borra la sesión y la cookie

Cada sesión vive en ../sessions/<token>/ y se borra sola a las 24 h.
"""
from __future__ import annotations

import argparse
import gzip
import json
import mimetypes
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))          # site/
PROJECT = os.path.dirname(ROOT)
APP_DIR = os.path.join(ROOT, "app")
LANDING_DIR = os.path.join(ROOT, "landing")
TOOLS_DIR = os.path.join(PROJECT, "tools")
SESSIONS = os.environ.get("WRAPPED_SESSIONS") or os.path.join(PROJECT, "sessions")


# el pipeline necesita reverse_geocoder (venv del proyecto); cada trabajo corre en
# su propio proceso para que dos exports a la vez no se pisen entre ellos
def _pipeline_python() -> str:
    venv_py = os.path.join(PROJECT, ".venv", "bin", "python")
    return venv_py if os.path.exists(venv_py) else sys.executable


PIPELINE_PY = _pipeline_python()
PIPELINE_SCRIPT = os.path.join(TOOLS_DIR, "pipeline.py")

COOKIE = "wrapped_sid"
TTL = 24 * 3600                 # la sesión (y el export) viven 24 h
MAX_UPLOAD = 3 * 1024 ** 3      # 3 GB
MAX_SESSIONS = 40
MAX_CONCURRENT_JOBS = 2
COMPRESSIBLE = {".html", ".css", ".js", ".json", ".svg", ".txt"}
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
SESS_LOCK = threading.Lock()
PROC_SEM = threading.Semaphore(MAX_CONCURRENT_JOBS)


# ------------------------------------------------------------------ sesiones
def _dir(tok: str) -> str:
    return os.path.join(SESSIONS, tok)


def _file(tok: str) -> str:
    return os.path.join(_dir(tok), "session.json")


def read_session(tok: str) -> dict | None:
    try:
        with open(_file(tok), "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def write_session(tok: str, **kw) -> dict:
    with SESS_LOCK:
        cur = read_session(tok) or {}
        cur.update(kw)
        cur["updated"] = time.time()
        tmp = _file(tok) + ".tmp"
        os.makedirs(_dir(tok), exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(cur, f, ensure_ascii=False)
        os.replace(tmp, _file(tok))
        return cur


def drop_session(tok: str) -> None:
    if not TOKEN_RE.match(tok or ""):
        return
    shutil.rmtree(_dir(tok), ignore_errors=True)


def list_sessions() -> list[tuple[str, dict]]:
    out = []
    try:
        names = os.listdir(SESSIONS)
    except OSError:
        return out
    for name in names:
        if not TOKEN_RE.match(name):
            continue
        s = read_session(name)
        if s:
            out.append((name, s))
    return out


def process_session(tok: str) -> None:
    """Thread: run the pipeline (subprocess) for one session."""
    with PROC_SEM:
        s = read_session(tok)
        if not s or s.get("state") not in ("queued", "processing", "uploading"):
            return
        zip_path = os.path.join(_dir(tok), "upload.zip")
        if not os.path.exists(zip_path):
            write_session(tok, state="error", error="No se encontró el archivo subido.")
            return
        write_session(tok, state="processing", pct=1, msg="Preparando el export…")
        work = os.path.join(_dir(tok), "raw")
        out = os.path.join(_dir(tok), "out")
        cmd = [PIPELINE_PY, "-u", PIPELINE_SCRIPT, zip_path,
               "--work", work, "--out", out,
               "--name", s.get("name") or "export.zip"]
        err = ""
        try:
            p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                 text=True, bufsize=1)
            for line in p.stdout:  # type: ignore[union-attr]
                line = line.rstrip()
                m = re.match(r"\[pipeline\s+(\d+)%\]\s*(.*)", line)
                if m:
                    write_session(tok, pct=int(m.group(1)), msg=m.group(2)[:160])
                elif line.startswith("ERROR:"):
                    err = line[6:].strip()
                if m or line.startswith("ERROR:") or line.startswith("  !"):
                    print("   ", line, flush=True)
            rc = p.wait()
            if rc == 0 and os.path.isfile(os.path.join(out, "data.json")):
                try:
                    with open(os.path.join(out, "data.json"), encoding="utf-8") as f:
                        d = json.load(f)
                    write_session(tok, state="ready", pct=100, msg="Listo",
                                  athlete=d.get("athlete"), year=d.get("year"),
                                  activities=d.get("totals", {}).get("count"))
                except (OSError, ValueError):
                    write_session(tok, state="error", error="El resultado quedó incompleto.")
            else:
                write_session(tok, state="error",
                              error=err or "No se pudo procesar el export. "
                                           "¿Es el ZIP completo de Strava?")
        except Exception as e:  # noqa: BLE001
            print(f"  ! pipeline crash ({tok[:8]}): {e!r}", flush=True)
            write_session(tok, state="error", error="No se pudo procesar el export.")
        finally:
            # el ZIP y las trazas ya no hacen falta: solo queda el resultado
            for victim in (zip_path, work):
                try:
                    if os.path.isdir(victim):
                        shutil.rmtree(victim, ignore_errors=True)
                    elif os.path.exists(victim):
                        os.remove(victim)
                except OSError:
                    pass


def cleanup_loop() -> None:
    """Borra sesiones caducadas (y restos de subidas) cada minuto."""
    while True:
        now = time.time()
        for tok, s in list_sessions():
            created = s.get("created") or s.get("updated") or now
            expires = s.get("expires") or (created + TTL)
            if expires < now:
                print(f"  · sesión caducada borrada: {tok[:8]}…", flush=True)
                drop_session(tok)
                continue
            z = os.path.join(_dir(tok), "upload.zip")
            if os.path.exists(z) and s.get("state") in ("ready", "error"):
                try:
                    os.remove(z)
                except OSError:
                    pass
        items = list_sessions()
        if len(items) > MAX_SESSIONS:
            finished = [(t, s) for t, s in items if s.get("state") in ("ready", "error")]
            finished.sort(key=lambda it: it[1].get("created") or 0)
            for tok, _ in finished[: len(items) - MAX_SESSIONS]:
                drop_session(tok)
        time.sleep(60)


def startup_sweep() -> None:
    """Sesiones a medio procesar de una ejecución anterior: fuera."""
    os.makedirs(SESSIONS, exist_ok=True)
    for tok, s in list_sessions():
        if s.get("state") in ("uploading", "queued", "processing"):
            print(f"  · sesión interrumpida borrada: {tok[:8]}…", flush=True)
            drop_session(tok)
        elif os.path.exists(os.path.join(_dir(tok), "upload.zip")):
            try:
                os.remove(os.path.join(_dir(tok), "upload.zip"))
            except OSError:
                pass


# -------------------------------------------------------------------- HTTP
@lru_cache(maxsize=128)
def read_gz(path: str, mtime: float):
    with open(path, "rb") as f:
        raw = f.read()
    return gzip.compress(raw, 6), raw


def cookie_token(header: str | None) -> str:
    if not header:
        return ""
    for part in header.split(";"):
        k, _, v = part.strip().partition("=")
        if k == COOKIE:
            tok = v.strip()
            return tok if TOKEN_RE.match(tok) else ""
    return ""


class Handler(BaseHTTPRequestHandler):
    server_version = "Wrapped/2.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # consola silenciosa
        pass

    # ------------------------------------------------------------- utils
    def _json(self, obj, code=200, extra_headers=None):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        for k, v in (extra_headers or []):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _redirect(self, to, extra_headers=None):
        self.send_response(302)
        self.send_header("Location", to)
        self.send_header("Content-Length", "0")
        for k, v in (extra_headers or []):
            self.send_header(k, v)
        self.end_headers()

    def _send_file(self, full: str, head_only: bool = False, max_age: int = 0):
        ext = os.path.splitext(full)[1].lower()
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ext in (".js", ".json", ".svg"):
            ctype += "; charset=utf-8"
        accept = self.headers.get("Accept-Encoding", "")
        use_gzip = ext in COMPRESSIBLE and "gzip" in accept
        if use_gzip:
            gz, _raw = read_gz(full, os.path.getmtime(full))
            body = gz
        else:
            with open(full, "rb") as f:
                body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", f"public, max-age={max_age}" if max_age else "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def _tok(self) -> str:
        return cookie_token(self.headers.get("Cookie"))

    def _session(self) -> dict | None:
        tok = self._tok()
        return read_session(tok) if tok else None

    # --------------------------------------------------------------- GET
    def do_GET(self) -> None:
        self._get(head_only=False)

    def do_HEAD(self) -> None:
        self._get(head_only=True)

    def _get(self, head_only: bool) -> None:
        url = urlparse(self.path)
        path = unquote(url.path)

        # --- landing / app
        if path in ("/", "/index.html"):
            s = self._session()
            if s and s.get("state") == "ready":
                return self._redirect("/app")
            return self._send_file(os.path.join(LANDING_DIR, "index.html"), head_only)

        if path in ("/landing.css", "/landing.js"):
            full = os.path.join(LANDING_DIR, path.lstrip("/"))
            return self._send_file(full, head_only) if os.path.isfile(full) else self.send_error(404)

        if path in ("/app", "/app/"):
            tok = self._tok()
            s = read_session(tok) if tok else None
            if not s or s.get("state") != "ready":
                return self._redirect("/")
            return self._app_html(f"/s/{tok}/", head_only)

        # --- api
        if path == "/api/session":
            s = self._session()
            if not s:
                return self._json({"state": "none"})
            return self._json({
                "state": s.get("state", "none"),
                "pct": s.get("pct", 0),
                "msg": s.get("msg", ""),
                "error": s.get("error", ""),
                "athlete": s.get("athlete"),
                "year": s.get("year"),
                "activities": s.get("activities"),
                "expires": s.get("expires"),
            })

        # --- session data
        if path.startswith("/s/"):
            return self._session_file(path, head_only)

        # --- app assets
        rel = path.lstrip("/")
        if rel in ("styles.css", "app.js", "audio.js", "index.html"):
            return self._send_file(os.path.join(APP_DIR, rel), head_only)
        if rel.startswith("fonts/"):
            full = os.path.normpath(os.path.join(APP_DIR, rel))
            if full.startswith(APP_DIR) and os.path.isfile(full):
                return self._send_file(full, head_only, max_age=86400)
        if path == "/favicon.ico":
            self.send_response(204)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        self.send_error(404, "Not found")

    def _app_html(self, base: str, head_only: bool) -> None:
        with open(os.path.join(APP_DIR, "index.html"), "r", encoding="utf-8") as f:
            html = f.read().replace("__BASE__", base)
        body = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def _session_file(self, path: str, head_only: bool) -> None:
        rest = path[len("/s/"):]
        tok, _, rel = rest.partition("/")
        if not rel:
            return self.send_error(404)
        if not TOKEN_RE.match(tok) or tok != self._tok():
            return self.send_error(403, "Sesión no válida")
        base = os.path.normpath(os.path.join(_dir(tok), "out"))
        full = os.path.normpath(os.path.join(base, rel))
        if not full.startswith(base + os.sep) or not os.path.isfile(full):
            return self.send_error(404)
        self._send_file(full, head_only)

    # -------------------------------------------------------------- POST
    def do_POST(self) -> None:
        url = urlparse(self.path)
        path = unquote(url.path)
        if path == "/upload":
            return self._upload(url)
        if path == "/api/logout":
            tok = self._tok()
            if tok:
                drop_session(tok)
            return self._json({"ok": True}, extra_headers=[
                ("Set-Cookie", f"{COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax")])
        self.send_error(404)

    def _upload(self, url) -> None:
        name = (parse_qs(url.query).get("name") or ["export.zip"])[0]
        name = os.path.basename(name)[:120] or "export.zip"
        chunked = "chunked" in (self.headers.get("Transfer-Encoding", "") or "").lower()
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if not chunked:
            if length <= 0:
                return self._json({"error": "El navegador no envió el tamaño del archivo."}, 411)
            if length > MAX_UPLOAD:
                return self._json({"error":
                                   f"El archivo pesa {length / 1024 ** 3:.1f} GB y el máximo es "
                                   f"{MAX_UPLOAD / 1024 ** 3:.0f} GB."}, 413)

        old = self._tok()
        if old:
            s = read_session(old)
            if s and s.get("state") in ("processing", "queued"):
                return self._json({"error": "Ya se está procesando un export. Espera a que termine."}, 409)
            drop_session(old)

        try:
            free = shutil.disk_usage(SESSIONS if os.path.isdir(SESSIONS) else PROJECT).free
        except OSError:
            free = 0
        if free and free < length * 1.2 + 1024 ** 3:
            return self._json({"error": "No hay espacio suficiente en el servidor ahora mismo."}, 507)

        tok = secrets.token_urlsafe(24)
        os.makedirs(_dir(tok), exist_ok=True)
        dest = os.path.join(_dir(tok), "upload.zip")
        received = 0
        try:
            with open(dest, "wb") as f:
                if chunked:
                    received, ok = self._read_chunked(f)
                    if not ok:
                        drop_session(tok)
                        return self._json({"error":
                                           f"El archivo supera el máximo de "
                                           f"{MAX_UPLOAD / 1024 ** 3:.0f} GB."}, 413)
                else:
                    while received < length:
                        chunk = self.rfile.read(min(1024 * 1024, length - received))
                        if not chunk:
                            break
                        f.write(chunk)
                        received += len(chunk)
        except (OSError, ValueError):
            drop_session(tok)
            return
        if not chunked and received != length:
            drop_session(tok)
            return self._json({"error": "La subida se cortó antes de terminar. Inténtalo otra vez."}, 400)
        try:
            with open(dest, "rb") as f:
                head = f.read(4)
        except OSError:
            head = b""
        if head[:2] != b"PK":
            drop_session(tok)
            return self._json({"error": "El archivo no es un ZIP. Sube el export sin descomprimir."}, 400)

        now = time.time()
        write_session(tok, state="queued", pct=0, msg="En cola…", name=name,
                      created=now, expires=now + TTL, bytes=received)
        threading.Thread(target=process_session, args=(tok,), daemon=True).start()
        self._json({"ok": True}, extra_headers=[
            ("Set-Cookie", f"{COOKIE}={tok}; Max-Age={TTL}; Path=/; HttpOnly; SameSite=Lax")])

    def _read_chunked(self, f):
        """Read a Transfer-Encoding: chunked body into f. Returns (bytes, ok)."""
        total = 0
        while True:
            line = self.rfile.readline(65540)
            if not line:
                return total, False
            try:
                size = int((line.split(b";")[0].strip() or b"0"), 16)
            except ValueError:
                return total, False
            if size == 0:
                while True:  # trailers
                    l = self.rfile.readline(65540)
                    if l in (b"", b"\r\n", b"\n"):
                        break
                return total, True
            if total + size > MAX_UPLOAD:
                return total, False
            left = size
            while left:
                chunk = self.rfile.read(min(1024 * 1024, left))
                if not chunk:
                    return total, False
                f.write(chunk)
                left -= len(chunk)
                total += len(chunk)
            self.rfile.read(2)  # CRLF


def check_pipeline_env() -> bool:
    """Aviso claro si al intérprete del pipeline le falta reverse_geocoder."""
    try:
        subprocess.run([PIPELINE_PY, "-c", "import reverse_geocoder"],
                       check=True, capture_output=True, timeout=60)
        return True
    except Exception:  # noqa: BLE001
        print("  ! Falta la dependencia del pipeline: pip install -r requirements.txt")
        print(f"    (intérprete usado: {PIPELINE_PY})")
        return False


def lan_ip() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8099)
    ap.add_argument("--host", default="0.0.0.0")
    args = ap.parse_args()

    startup_sweep()
    threading.Thread(target=cleanup_loop, daemon=True).start()
    check_pipeline_env()

    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    httpd.daemon_threads = True
    ip = lan_ip()
    print("\n  Tu año en movimiento · servidor multiusuario\n")
    print(f"  Local   http://localhost:{args.port}")
    if args.host == "0.0.0.0":
        print(f"  LAN     http://{ip}:{args.port}")
    print(f"  Sesiones en {SESSIONS} (se borran a las 24 h)")
    print("  Ctrl+C para parar\n", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Hasta luego.")


if __name__ == "__main__":
    main()
