/* Landing: subida del export + progreso + reanudar sesión */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const file = $("#file");
  const drop = $("#drop");
  const go = $("#go");
  const bar = $("#bar");
  const barFill = $("#barFill");
  const msg = $("#msg");
  const info = $("#fileInfo");
  const busy = { v: false };
  let picked = null;
  let pollT = 0;

  const MAX_BYTES = 3 * 1024 * 1024 * 1024;
  const human = (b) => {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
    return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };

  function setPct(p, label) {
    bar.hidden = false;
    barFill.style.width = `${Math.max(0, Math.min(100, p))}%`;
    bar.classList.toggle("pulse", p > 0 && p < 100);
    if (label) setMsg(label);
  }

  function setMsg(text, cls) {
    msg.textContent = text || "";
    msg.className = `msg ${cls || ""}`;
  }

  function pick(f) {
    if (!f) return;
    if (!/\.zip$/i.test(f.name)) {
      setMsg("Ese archivo no es un .zip. Sube el export tal cual lo envía Strava.", "err");
      return;
    }
    if (f.size > MAX_BYTES) {
      setMsg(`El archivo pesa ${human(f.size)}: el máximo es ${human(MAX_BYTES)}.`, "err");
      return;
    }
    picked = f;
    info.hidden = false;
    info.innerHTML = `<b>${f.name.replace(/[<>&]/g, "")}</b> · ${human(f.size)}`;
    go.disabled = false;
    setMsg("");
    bar.hidden = true;
  }

  file.addEventListener("change", () => pick(file.files[0]));

  ["dragenter", "dragover"].forEach((ev) =>
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) =>
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) pick(f);
  });

  function upload(f) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/upload?name=${encodeURIComponent(f.name)}`);
      xhr.setRequestHeader("Content-Type", "application/zip");
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const p = (e.loaded / e.total) * 100;
        setPct(p * 0.5, `Subiendo… ${p.toFixed(0)} % (${human(e.loaded)} de ${human(e.total)})`);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText);
        else {
          let m = "No se pudo subir el archivo.";
          try { m = JSON.parse(xhr.responseText).error || m; } catch (e) { /* noop */ }
          reject(new Error(m));
        }
      };
      xhr.onerror = () => reject(new Error("Se cortó la conexión durante la subida."));
      xhr.onabort = () => reject(new Error("Subida cancelada."));
      xhr.send(f);
    });
  }

  async function poll() {
    clearTimeout(pollT);
    try {
      const r = await fetch("/api/session", { cache: "no-store" });
      const s = await r.json();
      if (s.state === "ready") {
        setPct(100, "Listo, abriendo tu año…");
        setTimeout(() => { location.href = "/app"; }, 350);
        return;
      }
      if (s.state === "processing" || s.state === "queued") {
        busy.v = true;
        go.disabled = true;
        const p = s.state === "queued" ? 52 : 50 + (s.pct || 0) * 0.5;
        setPct(p, s.msg || "Procesando tu export…");
        pollT = setTimeout(poll, 1200);
        return;
      }
      if (s.state === "error") {
        busy.v = false;
        bar.hidden = true;
        go.disabled = !picked;
        setMsg(s.error || "Hubo un problema con tu export.", "err");
        return;
      }
    } catch (e) {
      pollT = setTimeout(poll, 2500);
      return;
    }
    busy.v = false;
  }

  go.addEventListener("click", async () => {
    if (!picked || busy.v) return;
    busy.v = true;
    go.disabled = true;
    setMsg("");
    setPct(1, "Subiendo…");
    try {
      await upload(picked);
      setPct(50, "Procesando tu export…");
      poll();
    } catch (err) {
      busy.v = false;
      go.disabled = false;
      bar.hidden = true;
      setMsg(err.message, "err");
    }
  });

  // sesión ya abierta (recarga a mitad del proceso, o sesión lista)
  fetch("/api/session", { cache: "no-store" })
    .then((r) => r.json())
    .then((s) => {
      if (s.state === "ready") { location.href = "/app"; return; }
      if (s.state === "processing" || s.state === "queued") poll();
    })
    .catch(() => {});
})();
