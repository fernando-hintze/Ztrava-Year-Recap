/* 2026 Wrapped — everything rendered from data.json / mapdata.json */
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const DECK = $("#deck");
  const BASE = typeof window.__BASE === "string" ? window.__BASE : "";
  const nf0 = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = (v, d = 0) => (d === 0 ? nf0.format(v) : d === 1 ? nf1.format(v) : nf2.format(v));

  const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const MONTHS_LONG = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
    "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ses = (n) => `${fmt(n)} ${n === 1 ? "sesión" : "sesiones"}`;
  const pctVs = (cur, ref) => (ref ? ((cur - ref) / ref) * 100 : null);
  const deltaSpan = (d, label) => (d == null
    ? `<span class="delta new">sin datos de ${label}</span>`
    : `<span class="delta ${d >= 0 ? "up" : "same"}">${d >= 0 ? "+" : ""}${fmt(d)} % vs ${label}</span>`);

  function exportDateEs() {
    const d = (DATA && DATA.export && DATA.export.date) || (DATA && DATA.period && DATA.period.last) || "";
    return d.split("-").reverse().join("/");
  }

  function exportTotal() {
    return (DATA && DATA.export && DATA.export.total_activities) ||
      (DATA && DATA.activities ? DATA.activities.length : 0);
  }

  function dur(sec) {
    sec = Math.round(sec || 0);
    const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    if (h && m) return `${h} h ${m} min`;
    if (h) return `${h} h`;
    return `${m} min`;
  }

  function dateEs(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return `${d} ${MONTHS[m - 1]}`;
  }

  function dateTimeEs(iso) {
    const [d, t] = iso.split("T");
    const [y, m, dd] = d.split("-").map(Number);
    return `${dd} ${MONTHS[m - 1]} ${y} · ${t ? t.slice(0, 5) : ""}`.trim();
  }

  function rangeEs(a, b) {
    const [ya, ma, da] = a.split("-").map(Number);
    const [yb, mb, db] = b.split("-").map(Number);
    if (ma === mb && ya === yb) return `${da} – ${db} ${MONTHS[mb - 1]}`;
    if (ya === yb) return `${da} ${MONTHS[ma - 1]} – ${db} ${MONTHS[mb - 1]}`;
    return `${da} ${MONTHS[ma - 1]} ${ya} – ${db} ${MONTHS[mb - 1]} ${yb}`;
  }

  function rangeEsLong(a, b) {
    const [ya, ma, da] = a.split("-").map(Number);
    const [yb, mb, db] = b.split("-").map(Number);
    if (ma === mb && ya === yb) return `del ${da} al ${db} de ${MONTHS_LONG[mb - 1]}`;
    return `del ${da} de ${MONTHS_LONG[ma - 1]} al ${db} de ${MONTHS_LONG[mb - 1]}`;
  }

  // ---------------------------------------------------------- aggregates ---
  const REC_LABELS = {
    longest_ride: "Salida más larga",
    biggest_climb: "Desnivel en una salida",
    fastest_ride: "Media más rápida",
    longest_run: "Carrera más larga",
    longest_session: "Sesión más larga",
    max_effort: "Esfuerzo relativo",
  };

  function computeStreaks() {
    const days = [...new Set(DATA.activities.map((a) => a.date.slice(0, 10)))].sort();
    const dayMs = 86400000;
    const runs = [];
    let start = null, prevT = null, prevS = null;
    for (const d of days) {
      const t = Date.parse(d + "T00:00:00Z");
      if (prevT !== null && t - prevT === dayMs) {
        prevT = t;
        prevS = d;
        continue;
      }
      if (start) runs.push({ start, end: prevS, days: Math.round((prevT - Date.parse(start + "T00:00:00Z")) / dayMs) + 1 });
      start = d;
      prevT = t;
      prevS = d;
    }
    if (start) runs.push({ start, end: prevS, days: Math.round((prevT - Date.parse(start + "T00:00:00Z")) / dayMs) + 1 });
    runs.sort((a, b) => b.days - a.days || a.start.localeCompare(b.start));
    return runs;
  }

  function weekInfo(weekStr) {
    const [y, w] = weekStr.split("-W").map(Number);
    const jan4 = new Date(Date.UTC(y, 0, 4));
    const dow = jan4.getUTCDay() || 7;
    const mon = new Date(jan4);
    mon.setUTCDate(jan4.getUTCDate() - dow + 1 + (w - 1) * 7);
    const sun = new Date(mon);
    sun.setUTCDate(mon.getUTCDate() + 6);
    const iso = (d) => d.toISOString().slice(0, 10);
    const monIso = iso(mon), sunIso = iso(sun);
    const acts = DATA.activities
      .filter((a) => { const d = a.date.slice(0, 10); return d >= monIso && d <= sunIso; })
      .sort((a, b) => a.date.localeCompare(b.date));
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(mon);
      d.setUTCDate(mon.getUTCDate() + i);
      const k = iso(d);
      const da = acts.filter((a) => a.date.slice(0, 10) === k);
      days.push({ iso: k, km: da.reduce((s, a) => s + (a.km || 0), 0), n: da.length });
    }
    return {
      week: w, monIso, sunIso, acts, days,
      km: acts.reduce((s, a) => s + (a.km || 0), 0),
      secs: acts.reduce((s, a) => s + (a.moving_s || a.elapsed_s || 0), 0),
    };
  }

  function regionLabel(code) {
    if (!code || !DATA.regions) return "";
    const r = DATA.regions.find((x) => x.code === code);
    return r ? r.name : code;
  }

  // ------------------------------------------------------------- sheet ----
  function openSheet(html) {
    const sh = $("#sheet");
    if (!sh) return;
    $("#sheetBody").innerHTML = html;
    $("#sheetBody").scrollTop = 0;
    sh.classList.add("open");
    sh.setAttribute("aria-hidden", "false");
  }

  function closeSheet() {
    const sh = $("#sheet");
    if (!sh) return;
    sh.classList.remove("open");
    sh.setAttribute("aria-hidden", "true");
  }

  function openRecord(key) {
    const [kind, val] = String(key || "").split(":");
    if (kind === "act") sheetActivity(val);
    else if (kind === "week") sheetWeek();
    else if (kind === "streak") sheetStreak();
  }

  function sheetActivity(id) {
    const a = DATA.activities.find((x) => x.id === id);
    if (!a) return;
    const track = MAP.tracks.find((t) => t.id === id);
    const recKey = Object.keys(REC_LABELS).find((k) => DATA.records[k] && DATA.records[k].id === id);
    const cells = [
      ["Distancia", a.km != null ? `${fmt(a.km, 2)}<small>km</small>` : "—"],
      ["En movimiento", dur(a.moving_s || a.elapsed_s)],
      ["Velocidad media", a.speed != null ? `${fmt(a.speed, 1)}<small>km/h</small>` : "—"],
      ["Vel. máxima", a.vmax != null ? `${fmt(a.vmax, 1)}<small>km/h</small>` : "—"],
      ["Desnivel", a.elev != null ? `${fmt(a.elev)}<small>m</small>` : "—"],
      ["Calorías", a.kcal != null ? `${fmt(a.kcal)}<small>kcal</small>` : "—"],
      ["Pulso medio", a.avg_hr ? `${a.avg_hr}<small>lpm</small>` : "—"],
      ["Pulso máximo", a.max_hr ? `${a.max_hr}<small>lpm</small>` : "—"],
    ];
    const reg = regionLabel(a.region);
    openSheet(`
      <div class="sh-kicker">Récord · ${esc(REC_LABELS[recKey] || "Actividad")}</div>
      <h3 class="sh-title">${esc(a.name)}</h3>
      <p class="sh-meta">${a.emoji} ${esc(a.type)} · ${dateTimeEs(a.date)}${reg ? " · " + esc(reg) : ""}</p>
      ${track ? `<canvas class="sh-map" id="sheetMap"></canvas>` : `<p class="fine">Esta sesión no tiene datos de GPS.</p>`}
      <div class="sh-grid">${cells.map(([k, v]) =>
        `<div class="sh-cell"><span class="k">${k}</span><span class="v">${v}</span></div>`).join("")}</div>
      ${a.gear ? `<p class="fine">Material: ${esc(a.gear)}</p>` : ""}
    `);
    if (track) {
      requestAnimationFrame(() => {
        const cv = $("#sheetMap");
        if (!cv) return;
        drawActivityMap(cv, track.p, track.id);
        preloadTiles(track.id, () => {
          const c2 = $("#sheetMap");
          if (c2) drawActivityMap(c2, track.p, track.id);
        });
      });
    }
  }

  function sheetWeek() {
    if (!DATA.records || !DATA.records.best_week_km) return;
    const wk = weekInfo(DATA.records.best_week_km.week);
    const max = Math.max(...wk.days.map((d) => d.km), 0.001);
    const LET = ["L", "M", "X", "J", "V", "S", "D"];
    const rows = wk.acts.map((a) => `<div class="sh-row">
        <span class="em">${a.emoji}</span>
        <span class="nm">${esc(a.name)}<i>${dateEs(a.date.slice(0, 10))}</i></span>
        <span class="vv">${a.km ? `<b>${fmt(a.km, 1)} km</b>` : ""}${dur(a.moving_s || a.elapsed_s)}</span>
      </div>`).join("");
    openSheet(`
      <div class="sh-kicker">Récord · Mejor semana</div>
      <h3 class="sh-title">Semana ${wk.week} · ${rangeEs(wk.monIso, wk.sunIso)}</h3>
      <p class="sh-meta">${fmt(wk.km, 1)} km · ${fmt(wk.secs / 3600, 1)} h · ${ses(wk.acts.length)}</p>
      <div class="sh-days">${wk.days.map((d, i) => `<div class="d">
          <span class="dv">${d.km ? fmt(d.km, 0) : ""}</span>
          <b>${d.km ? `<i style="height:${Math.max(3, (d.km / max) * 100)}%"></i>` : ""}</b>
          <span>${LET[i]}</span>
        </div>`).join("")}</div>
      <div class="sh-sub">Actividades de esa semana</div>
      <div class="sh-list">${rows}</div>
    `);
  }

  function sheetStreak() {
    const runs = computeStreaks();
    const best = runs[0];
    if (!best) return;
    const inBest = DATA.activities.filter((a) => {
      const d = a.date.slice(0, 10);
      return d >= best.start && d <= best.end;
    });
    const kmBest = inBest.reduce((s, a) => s + (a.km || 0), 0);
    const rows = runs.slice(0, 6).map((r, i) => `<div class="sh-streak ${i === 0 ? "hot" : ""}">
        <div class="sh-streak-top">
          <b>${r.days} ${r.days === 1 ? "día" : "días"}</b>
          <span>${rangeEsLong(r.start, r.end)}</span>
        </div>
        <div class="sh-bar"><i style="width:${(r.days / best.days) * 100}%"></i></div>
      </div>`).join("");
    openSheet(`
      <div class="sh-kicker">Récord · Racha más larga</div>
      <h3 class="sh-title">${best.days} días seguidos</h3>
      <p class="sh-meta">${rangeEsLong(best.start, best.end)} · ${ses(inBest.length)} · ${fmt(kmBest, 1)} km</p>
      <div class="sh-sub">Las rachas más largas del año</div>
      <div class="sh-list">${rows}</div>
    `);
  }

  // ---------------------------------------------------- activity map ------
  const tileCache = new Map();
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const invMercY = (y) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
  let terrT = 0;
  let terrWarm = false;

  function isTerritoryTile(z, x, y) {
    const t = TILES && TILES.territory;
    if (!t) return false;
    for (const lv of t) {
      if (lv.z === z && x >= lv.x0 && x <= lv.x1 && y >= lv.y0 && y <= lv.y1) return true;
    }
    return false;
  }

  function terrDirty() {
    if (terrT) return;
    terrT = setTimeout(() => {
      terrT = 0;
      if (mapView && $("#localCanvas")) drawLocal();
    }, 160);
  }

  function tileImg(z, x, y) {
    const key = `${z}_${x}_${y}`;
    let img = tileCache.get(key);
    if (!img) {
      img = new Image();
      img.src = `${BASE}tiles/${key}.${(TILES && TILES.ext) || "jpg"}`;
      if (isTerritoryTile(z, x, y)) {
        img.addEventListener("load", () => terrDirty(), { once: true });
      }
      tileCache.set(key, img);
    }
    return img;
  }

  function warmTerritory() {
    if (terrWarm) return;
    const t = TILES && TILES.territory;
    if (!t || !t.length) return;
    terrWarm = true;
    for (const lv of t) {
      for (let x = lv.x0; x <= lv.x1; x++) {
        for (let y = lv.y0; y <= lv.y1; y++) tileImg(lv.z, x, y);
      }
    }
  }

  function preloadTiles(id, done) {
    const t = TILES && TILES.maps && TILES.maps[id];
    if (!t) { done(); return; }
    let pending = 0, fired = false;
    const fire = () => { if (!fired) { fired = true; done(); } };
    for (let x = t.x0; x <= t.x1; x++) {
      for (let y = t.y0; y <= t.y1; y++) {
        const img = tileImg(t.z, x, y);
        if (!img.complete) {
          pending++;
          const dec = () => { if (--pending <= 0) fire(); };
          img.addEventListener("load", dec, { once: true });
          img.addEventListener("error", dec, { once: true });
        }
      }
    }
    if (pending === 0) fire();
  }

  function drawActivityMap(cv, poly, id) {
    if (!cv || !poly || poly.length < 2) return;
    const r = cv.getBoundingClientRect();
    const W = r.width, H = r.height;
    if (!W || !H) return;
    const c = ctx2d(cv, W, H);

    const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    let la0 = 90, lo0 = 180, la1 = -90, lo1 = -180;
    for (const p of poly) {
      if (p[1] < la0) la0 = p[1];
      if (p[1] > la1) la1 = p[1];
      if (p[0] < lo0) lo0 = p[0];
      if (p[0] > lo1) lo1 = p[0];
    }
    // Web Mercator view: track bbox + 28% padding, fitted to the canvas aspect
    const wx = Math.max(((lo1 - lo0) * Math.PI) / 180, 1e-5) * 1.28;
    const wy = Math.max(merc(la1) - merc(la0), 1e-5) * 1.28;
    const vw = Math.max(wx, wy * (W / H));
    const vh = vw / (W / H);
    const lonC = (((lo0 + lo1) / 2) * Math.PI) / 180;
    const mercC = (merc(la0) + merc(la1)) / 2;
    const latCdeg = (2 * Math.atan(Math.exp(mercC)) - Math.PI / 2) * 180 / Math.PI;

    const px = (lon) => ((((lon * Math.PI) / 180) - (lonC - vw / 2)) / vw) * W;
    const py = (lat) => ((mercC + vh / 2 - merc(lat)) / vh) * H;

    // ---- real base map (pre-downloaded raster tiles) ----
    const t = TILES && TILES.maps && TILES.maps[id];
    let drewTiles = false;
    if (t) {
      const n = 256 * Math.pow(2, t.z);
      const cxw = (((lonC * 180) / Math.PI + 180) / 360) * n;
      const cyw = ((1 - mercC / Math.PI) / 2) * n;
      const scale = W / (((vw / (2 * Math.PI)) * n));
      c.save();
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = "high";
      for (let x = t.x0; x <= t.x1; x++) {
        for (let y = t.y0; y <= t.y1; y++) {
          const img = tileImg(t.z, x, y);
          if (!img.complete || !img.naturalWidth) continue;
          const dw = 256 * scale;
          c.drawImage(img, Math.floor((x * 256 - cxw) * scale + W / 2), Math.floor((y * 256 - cyw) * scale + H / 2),
            Math.ceil(dw) + 1, Math.ceil(dw) + 1);
          drewTiles = true;
        }
      }
      c.restore();
      if (drewTiles) {
        // lift the dark base a touch, then a soft vignette so the route pops
        c.fillStyle = "rgba(255,238,220,.035)";
        c.fillRect(0, 0, W, H);
        const g = c.createRadialGradient(W / 2, H / 2, H * 0.22, W / 2, H / 2, W * 0.75);
        g.addColorStop(0, "rgba(8,4,3,0)");
        g.addColorStop(1, "rgba(8,4,3,.38)");
        c.fillStyle = g;
        c.fillRect(0, 0, W, H);
      }
    }

    if (!drewTiles) {
      // fallback: light grid when there is no tile coverage
      c.strokeStyle = "rgba(255,255,255,.05)";
      c.lineWidth = 1;
      for (let x = 0; x < W; x += 44) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
      for (let y = 0; y < H; y += 44) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    }

    const line = () => {
      c.beginPath();
      poly.forEach((p, i) => {
        const x = px(p[0]), y = py(p[1]);
        if (i) c.lineTo(x, y); else c.moveTo(x, y);
      });
    };
    c.lineJoin = "round";
    c.lineCap = "round";

    // dark casing → glow → crisp line
    line();
    c.strokeStyle = "rgba(8,4,2,.62)";
    c.lineWidth = 8;
    c.stroke();
    line();
    c.strokeStyle = "rgba(255,106,0,.34)";
    c.lineWidth = 6;
    c.stroke();
    line();
    c.strokeStyle = "#ffe2bd";
    c.lineWidth = 2.1;
    c.stroke();

    // start / end
    const s = poly[0], e = poly[poly.length - 1];
    const dot = (x, y, fill) => {
      c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2);
      c.fillStyle = "rgba(8,4,2,.75)"; c.fill();
      c.beginPath(); c.arc(x, y, 4, 0, Math.PI * 2);
      c.fillStyle = fill; c.fill();
      c.strokeStyle = "rgba(255,242,230,.85)"; c.lineWidth = 1.2; c.stroke();
    };
    dot(px(s[0]), py(s[1]), "#fff2e6");
    dot(px(e[0]), py(e[1]), "#ff6a00");

    // scale bar
    const kmPx = (6371 * Math.cos((latCdeg * Math.PI) / 180) * vw) / W;
    const nice = [200, 100, 50, 25, 20, 10, 5, 2, 1, 0.5].find((x) => x / kmPx < W * 0.3) || 0.2;
    const barW = nice / kmPx;
    const by = H - 14, bx = 12;
    c.strokeStyle = "rgba(255,242,230,.75)";
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(bx, by); c.lineTo(bx + barW, by);
    c.moveTo(bx, by - 4); c.lineTo(bx, by + 1);
    c.moveTo(bx + barW, by - 4); c.lineTo(bx + barW, by + 1);
    c.stroke();
    c.font = "700 9px Manrope, sans-serif";
    c.fillStyle = "rgba(255,242,230,.8)";
    c.fillText(`${nice} km`, bx + barW + 6, by + 3);

    if (drewTiles && TILES.attribution) {
      c.font = "600 7.5px Manrope, sans-serif";
      c.textAlign = "right";
      c.shadowColor = "rgba(0,0,0,.85)";
      c.shadowBlur = 3;
      c.fillStyle = "rgba(255,242,230,.58)";
      c.fillText(TILES.attribution, W - 7, 12);
      c.shadowBlur = 0;
      c.textAlign = "left";
    }
  }

  // ------------------------------------------------------------- state ----
  let DATA = null, MAP = null, TILES = null;
  let audio = null;
  const sections = [];
  let active = -1;

  // ------------------------------------------------------------- boot -----
  async function boot() {
    const EMPTY = { world: [], local: [], tracks: [], clip: [0, 0, 0, 0], bbox: null };
    const [d, m, tl] = await Promise.all([
      fetch(`${BASE}data.json`).then((r) => {
        if (!r.ok) throw new Error("Tu sesión ha caducado. Vuelve a subir tu export.");
        return r.json();
      }),
      fetch(`${BASE}mapdata.json`).then((r) => (r.ok ? r.json() : EMPTY)).catch(() => EMPTY),
      fetch(`${BASE}tiles.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    DATA = d;
    MAP = m || EMPTY;
    TILES = tl;
    if (!Array.isArray(MAP.world)) MAP.world = [];
    if (!Array.isArray(MAP.local)) MAP.local = [];
    if (!Array.isArray(MAP.tracks)) MAP.tracks = [];
    MAP.clip = Array.isArray(MAP.clip) && MAP.clip.length >= 4 ? MAP.clip : [0, 0, 0, 0];
    if (MAP.clip && !Array.isArray(MAP.clip)) MAP.clip = [0, 0, 0, 0];
    if (TILES && Array.isArray(TILES.territory)) {
      TILES.territory.sort((a, b) => a.z - b.z);
    } else if (TILES) {
      TILES.territory = [];
    }
    DATA.countries = DATA.countries || [];
    DATA.regions = DATA.regions || [];
    DATA.records = DATA.records || {};
    DATA.activities = DATA.activities || [];
    DATA.by_type = DATA.by_type || {};
    DATA.hr = DATA.hr || { sessions: 0, avg: null, max: null, zones_pct: null };
    DATA.streak = DATA.streak || { best_days: 0, weeks: 0 };
    DATA.monthly = DATA.monthly || [];
    DATA.prev = DATA.prev || { count: 0, hours: 0, km: 0, elev: 0, active_days: 0 };
    build();
    await document.fonts.ready;
    drawAll();
    observeResize();
    setActive(0, true);
    window.addEventListener("scroll", () => {}, { passive: true });
  }

  // ------------------------------------------------------------- build ----
  function build() {
    const t = DATA.totals, p = DATA.prev, s = DATA.streak;
    const PY = DATA.year - 1;
    const lastM = Number(String(DATA.period.last).slice(5, 7));
    const lastDay = Number(String(DATA.period.last).slice(8, 10));
    const partialMonth = lastM < 12 || lastDay < 28;

    // weekly contribution grid (Mon-first), colour = sessions that day
    const dayCount = {};
    DATA.activities.forEach((a) => {
      const k = a.date.slice(0, 10);
      dayCount[k] = (dayCount[k] || 0) + 1;
    });
    const lastD = DATA.period.last;
    let calHtml = "";
    for (let m = 1; m <= 12; m++) {
      const dim = new Date(Date.UTC(DATA.year, m, 0)).getUTCDate();
      for (let d = 1; d <= 31; d++) {
        if (d > dim) { calHtml += `<i class="off"></i>`; continue; }
        const iso = `${DATA.year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const n = dayCount[iso] || 0;
        if (iso > lastD) calHtml += `<i class="off"></i>`;
        else calHtml += `<i class="${n ? "on lv" + Math.min(3, n) : ""}"></i>`;
      }
    }

    const kmDelta = pctVs(t.km, p.km);
    const hRatio = p.hours ? t.hours / p.hours : null;

    // --- sports bars
    const barTypes = Object.entries(DATA.by_type)
      .filter(([, v]) => v.km > 0)
      .sort((a, b) => b[1].km - a[1].km);
    const maxKm = barTypes.length ? barTypes[0][1].km : 1;
    const topType = barTypes.length ? barTypes[0][1] : null;
    const topTypeName = barTypes.length ? barTypes[0][0] : "";
    const barsHtml = barTypes.length ? barTypes.map(([name, v], i) => {
      const d = pctVs(v.km, v.prev && v.prev.km);
      const delta = d === null
        ? `<span class="delta new">${v.prev && v.prev.count ? "nuevo en " + DATA.year : "sin " + PY}</span>`
        : `<span class="delta ${d >= 0 ? "up" : "same"}">${d >= 0 ? "+" : ""}${fmt(d)} % vs ${PY}</span>`;
      return `<div class="bar-row reveal" style="--d:${i * 70}ms">
        <div class="bar-top">
          <span class="bar-name"><span class="em">${v.emoji}</span>${esc(name)}</span>
          <span class="bar-val"><b>${fmt(v.km)}</b> km · ${fmt(v.moving_s / 3600, 1)} h</span>
        </div>
        <div class="bar-track"><div class="bar-fill" data-w="${(v.km / maxKm) * 100}"></div></div>
        <div class="bar-top" style="margin-top:-2px">${delta}<span class="bar-val">${ses(v.count)}</span></div>
      </div>`;
    }).join("") : `<p class="fine">Este a\u00f1o no hay actividades con distancia registrada.</p>`;

    const chips = Object.entries(DATA.by_type)
      .sort((a, b) => b[1].count - a[1].count)
      .map(([name, v], i) => `<span class="chip ${i === 0 ? "hot" : ""}">${v.emoji} ${v.count} · ${esc(name)}</span>`)
      .join("");

    // --- monthly chart
    const monthly = DATA.monthly.length ? DATA.monthly
      : Array.from({ length: 12 }, (_, i) => ({ month: i + 1, moving_s: 0, km: 0, count: 0, days: 0 }));
    const maxMonth = Math.max(1, ...monthly.map((m) => m.moving_s / 3600));
    const bestHours = monthly.reduce((a, m) => (m.moving_s > a.moving_s ? m : a), monthly[0]);
    const monthsHtml = monthly.map((m, i) => {
      const h = m.moving_s / 3600;
      const isBest = m.month === bestHours.month && bestHours.moving_s > 0;
      const partial = m.month === lastM && partialMonth;
      return `<div class="col ${isBest ? "best" : ""} ${partial ? "partial" : ""}">
        <div class="plot"><div class="cb" data-h="${((h / maxMonth) * 100).toFixed(1)}"><span class="cv">${fmt(h, 1)}</span></div></div>
        <div class="cl">${MONTHS[i]}</div>
      </div>`;
    }).join("");

    // --- regions
    const regionChips = DATA.regions.map((r, i) => `<button type="button" class="chip chip-btn ${i === 0 ? "hot" : ""}" data-region="${i}">${esc(r.name)} · ${ses(r.count)} · ${fmt(r.km)} km</button>`).join("");

    // --- records (cada tarjeta abre su detalle)
    const R = DATA.records;
    const streaks = computeStreaks();
    const bestStreak = streaks[0];
    const bestWeek = R.best_week_km && R.best_week_km.week ? weekInfo(R.best_week_km.week) : null;
    const rec = (label, value, unit, note, open) => `<button type="button" class="rec reveal" data-open="${open}" aria-label="${esc(label)}: abrir detalle">
      <span class="rl">${label}</span>
      <span class="rv">${value}<small>${unit || ""}</small></span>
      <span class="rn">${note}</span>
      <span class="chev" aria-hidden="true">›</span>
    </button>`;
    const recCards = [];
    if (R.longest_ride) recCards.push(rec("Salida más larga", fmt(R.longest_ride.value, 1), " km", `${esc(R.longest_ride.name)} · ${dateEs(R.longest_ride.date)}`, `act:${R.longest_ride.id}`));
    if (R.biggest_climb) recCards.push(rec("Desnivel en una salida", fmt(R.biggest_climb.value), " m", `${esc(R.biggest_climb.name)} · ${dateEs(R.biggest_climb.date)}`, `act:${R.biggest_climb.id}`));
    if (bestWeek) recCards.push(rec("Mejor semana", fmt(R.best_week_km.value, 1), " km", `semana ${bestWeek.week} · ${rangeEs(bestWeek.monIso, bestWeek.sunIso)}`, "week"));
    if (bestStreak) recCards.push(rec("Racha más larga", fmt(bestStreak.days), bestStreak.days === 1 ? " día" : " días", `${rangeEsLong(bestStreak.start, bestStreak.end)}`, "streak"));
    if (R.fastest_ride) recCards.push(rec("Media más rápida", fmt(R.fastest_ride.value, 1), " km/h", `${esc(R.fastest_ride.name)} · ${dateEs(R.fastest_ride.date)}`, `act:${R.fastest_ride.id}`));
    if (R.longest_run) recCards.push(rec("Carrera más larga", fmt(R.longest_run.value, 1), " km", dateEs(R.longest_run.date), `act:${R.longest_run.id}`));
    if (R.longest_session) recCards.push(rec("Sesión más larga", dur(R.longest_session.value * 3600), "", `${esc(R.longest_session.name)} · ${dateEs(R.longest_session.date)}`, `act:${R.longest_session.id}`));
    if (R.max_effort) recCards.push(rec("Esfuerzo relativo", fmt(R.max_effort.value), "", `${esc(R.max_effort.name)} · ${dateEs(R.max_effort.date)}`, `act:${R.max_effort.id}`));
    const recordsHtml = recCards.length ? recCards.join("") : `<p class="fine">Sin r\u00e9cords que mostrar este a\u00f1o.</p>`;

    const countries = DATA.countries.length;
    const geoHas = DATA.activities.filter((a) => a.region).length;
    const inferred = DATA.countries.reduce((a, c) => a + (c.inferred || 0), 0);
    const geoTotal = DATA.countries.reduce((a, c) => a + (c.count || 0), 0);
    const hasMap = DATA.regions.length > 0 && MAP.tracks.length > 0;
    const countryNames = DATA.countries.map((c) => c.name);
    const countryTxt = !countries ? "Sin datos de GPS este año"
      : countries === 1 ? `Un solo país: <b>${esc(countryNames[0])}</b>`
      : `${countries} países: <b>${esc(countryNames.slice(0, 4).join(", "))}${countries > 4 ? "…" : ""}</b>`;

    sections.push(
      // 0 -------------------------------------------------------------- cover
      {
        glow: "255, 106, 0",
        cls: "cover",
        html: `<div class="inner">
          <div class="cover-badge reveal">Wrapped personal</div>
          <h1 id="coverYear" class="reveal" style="--d:60ms">${DATA.year}</h1>
          <div class="cover-line reveal" style="--d:140ms">Un año en movimiento</div>
          <div class="cover-period reveal" style="--d:200ms">${esc(DATA.athlete)} · ${rangeEs(DATA.period.first, DATA.period.last)}</div>
          <button class="cta reveal" id="startBtn" style="--d:280ms">▶ Empezar</button>
          <div class="cover-hint reveal" style="--d:360ms">Sube el volumen · música generada en tu navegador</div>
        </div>
        <div class="scroll-hint"><i></i>Desliza</div>`,
      },
      // 1 -------------------------------------------------------------- hours
      {
        glow: "255, 122, 20",
        html: `<div class="inner">
          <div class="kicker reveal">01 · El año en horas</div>
          <div class="num reveal" style="--d:60ms;font-size:clamp(62px,18vw,112px)">
            <span class="cv" data-count="${t.hours}" data-dec="1">0</span><span class="unit">h</span>
          </div>
          <p class="lead reveal" style="--d:130ms">Tu racha más larga: <b>${fmt(s.best_days)} ${s.best_days === 1 ? "día seguido" : "días seguidos"}</b> en movimiento. Con las pausas, el reloj llegó a <b>${fmt(t.elapsed_hours, 1)} h</b>.</p>
          <div class="cal reveal" style="--d:190ms" aria-label="Días con actividad, de enero a diciembre">${calHtml}</div>
          <div class="stat-grid reveal" style="--d:250ms">
            <div class="stat"><span class="v">${t.count}</span><span class="k">Sesiones</span></div>
            <div class="stat"><span class="v">${t.active_days}</span><span class="k">Días activos</span></div>
            <div class="stat"><span class="v">${s.weeks}</span><span class="k">Semanas con actividad</span></div>
            <div class="stat"><span class="v">${hRatio != null ? "×" + fmt(hRatio, 1) : "—"}</span><span class="k">Horas vs ${PY}</span></div>
          </div>
          <p class="fine reveal" style="--d:300ms">Cada cuadro es un día de ${DATA.year} hasta el ${dateEs(DATA.period.last)}; una fila por mes. Cuanto más naranja, más sesiones.</p>
        </div>`,
      },
      // 2 -------------------------------------------------------------- km
      {
        glow: "255, 90, 0",
        html: `<div class="inner">
          <div class="kicker reveal">02 · Kilómetros</div>
          <div class="num reveal" style="--d:60ms;font-size:clamp(56px,16vw,104px)">
            <span class="cv" data-count="${t.km}" data-dec="1">0</span><span class="unit">km</span>
          </div>
          <p class="lead reveal" style="--d:130ms">${kmDelta == null
            ? `Sin kilómetros en ${PY} para comparar.`
            : `Un <b>${kmDelta >= 0 ? "+" : ""}${fmt(kmDelta)} %</b> frente a los ${fmt(p.km)} km de ${PY}.`} ${topType && t.km ? `Lo que más suma: <b>${esc(topTypeName)}</b>, con el ${fmt((topType.km / t.km) * 100)} % del total.` : ""}</p>
          <div class="bars">${barsHtml}</div>
          <div class="chip-row reveal" style="--d:320ms">${chips}</div>
        </div>`,
      },
      // 3 -------------------------------------------------------------- rhythm
      {
        glow: "255, 138, 40",
        html: `<div class="inner">
          <div class="kicker reveal">03 · Ritmo</div>
          <h2 class="h2 reveal" style="--d:60ms">El año, mes a mes</h2>
          <p class="lead reveal" style="--d:120ms">Horas en movimiento cada mes. Tu mes más fuerte fue <b>${MONTHS_LONG[bestHours.month - 1]}</b>, con ${fmt(bestHours.moving_s / 3600, 1)} h.</p>
          <div class="chart reveal" style="--d:180ms">${monthsHtml}</div>
          <div class="stat-grid reveal" style="--d:240ms">
            <div class="stat"><span class="v">${fmt(bestHours.moving_s / 3600, 1)} h</span><span class="k">Mejor mes · ${MONTHS[bestHours.month - 1]}</span></div>
            <div class="stat"><span class="v">${R.best_week_km ? fmt(R.best_week_km.value, 1) + " km" : "—"}</span><span class="k">Mejor semana</span></div>
            <div class="stat"><span class="v">${fmt(s.best_days)} ${s.best_days === 1 ? "día" : "días"}</span><span class="k">Racha más larga</span></div>
            <div class="stat"><span class="v">${s.weeks ? fmt(t.active_days / s.weeks, 1) : "—"}</span><span class="k">Días activos por semana</span></div>
          </div>
          ${partialMonth ? `<p class="fine reveal" style="--d:300ms">${MONTHS_LONG[lastM - 1].charAt(0).toUpperCase() + MONTHS_LONG[lastM - 1].slice(1)} solo cuenta hasta el día ${lastDay} (${DATA.period.last.slice(8)}/${DATA.period.last.slice(5, 7)}), por eso va rayado.</p>` : ""}
        </div>`,
      },
      // 4 -------------------------------------------------------------- map
      {
        glow: "255, 116, 32",
        html: `<div class="inner">
          <div class="kicker reveal">04 · Territorio</div>
          <h2 class="h2 reveal" style="--d:40ms">Dónde entrené</h2>
          <p class="lead reveal" style="--d:90ms">${countryTxt}. ${DATA.regions.length ? `${DATA.regions.length} ${DATA.regions.length === 1 ? "región" : "regiones"} y ` : ""}<b>${geoTotal} ${geoTotal === 1 ? "sesión localizada" : "sesiones localizadas"}</b> (${geoHas} con GPS).</p>
          <div class="world-wrap reveal" style="--d:140ms;position:relative">
            <canvas id="worldCanvas"></canvas>
            <div id="worldMarker" class="pin"></div>
          </div>
          ${hasMap ? `<div class="map-wrap reveal" style="--d:190ms;position:relative">
            <canvas id="localCanvas" aria-label="Mapa de rutas"></canvas>
            <div id="localMarker" class="pin small"></div>
            <div class="map-ctl">
              <button type="button" data-act="in" aria-label="Acercar">+</button>
              <button type="button" data-act="out" aria-label="Alejar">–</button>
              <button type="button" data-act="all" aria-label="Ver todas las rutas">TODO</button>
            </div>
            <div class="map-cap" id="mapCap"></div>
          </div>
          <div class="chip-row reveal" style="--d:220ms">${regionChips}</div>` : `<p class="sub reveal" style="--d:190ms">Este año no hay rutas con GPS que dibujar.</p>`}
          ${hasMap && TILES && TILES.territory && TILES.territory.length && TILES.attribution
            ? `<p class="fine reveal" style="--d:250ms">Mapa base: ${esc(TILES.attribution)}.</p>` : ""}
          ${inferred ? `<p class="fine reveal" style="--d:270ms">${hasMap ? "Arrastra el mapa para moverte; rueda, pellizco o los botones para el zoom. " : ""}Las ${fmt(inferred)} sesiones sin GPS se asignaron al país de la sesión geolocalizada más cercana del mismo día.</p>`
            : (hasMap ? `<p class="fine reveal" style="--d:270ms">Arrastra el mapa para moverte; rueda, pellizco o los botones para el zoom.</p>` : "")}
        </div>`,
      },
      // 5 -------------------------------------------------------------- climb
      {
        glow: "255, 84, 24",
        html: `<div class="inner">
          <div class="kicker reveal">05 · Desnivel</div>
          <div class="num reveal" style="--d:60ms;font-size:clamp(52px,15vw,98px)">
            <span class="cv" data-count="${t.elev}" data-dec="0">0</span><span class="unit">m</span>
          </div>
          <p class="lead reveal" style="--d:130ms">${fmt(t.elev / 8849, 1)} veces el Everest. ${p.elev ? `<b>${pctVs(t.elev, p.elev) >= 0 ? "+" : ""}${fmt(pctVs(t.elev, p.elev))} %</b> que en ${PY} (${fmt(p.elev)} m).` : `Sin datos de ${PY} para comparar.`}</p>
          <div class="eq-row reveal" style="--d:180ms">
            <span class="chip hot">×${fmt(t.elev / 8849, 1)} el Everest</span>
            <span class="chip">${fmt(t.elev / 1000, 1)} km hacia arriba</span>
          </div>
          ${DATA.elevation ? `<canvas id="elevCanvas" class="reveal" style="--d:230ms"></canvas>
          <p class="sub reveal" style="--d:290ms">Tu salida con más desnivel: <b>${esc(DATA.elevation.name)}</b>, ${dateEs(DATA.elevation.date)} — ${fmt(DATA.elevation.gain)} m en ${fmt(DATA.elevation.km, 1)} km, de ${fmt(DATA.elevation.min_alt)} a ${fmt(DATA.elevation.max_alt)} m.</p>` : `<p class="sub reveal" style="--d:230ms">Este año no hay perfiles de altitud en tus archivos GPS.</p>`}
        </div>`,
      },
      // 6 -------------------------------------------------------------- heart
      {
        glow: "255, 70, 40",
        html: `<div class="inner">
          <div class="kicker reveal">06 · Corazón</div>
          ${DATA.hr.avg ? `<div class="num reveal" style="--d:60ms;font-size:clamp(56px,16vw,104px)">
            <span class="cv" data-count="${DATA.hr.avg}" data-dec="0">0</span><span class="unit">lpm</span>
          </div>` : `<div class="num reveal" style="--d:60ms;font-size:clamp(56px,16vw,104px)"><span class="cv">—</span></div>`}
          <p class="lead reveal" style="--d:130ms">${DATA.hr.avg
            ? `Pulso medio en las <b>${fmt(DATA.hr.sessions)} ${DATA.hr.sessions === 1 ? "sesión" : "sesiones"}</b> con pulsómetro. El pico fueron <b>${DATA.hr.max} lpm</b>${DATA.hr.max_activity ? " en " + esc(DATA.hr.max_activity.name) : ""}.`
            : "Este año no hay sesiones con pulsómetro. Sube un export que incluya archivos FIT/GPX con frecuencia cardíaca."}</p>
          ${DATA.hr.trace ? `<canvas id="hrCanvas" class="reveal" style="--d:190ms"></canvas>` : ""}
          ${DATA.hr.avg ? `<div class="reveal" style="--d:250ms">
            <div class="zones" id="zones"></div>
            <div class="zone-legend" id="zoneLegend"></div>
          </div>` : ""}
          ${DATA.hr.avg ? `<p class="fine reveal" style="--d:310ms">Zonas calculadas sobre tu máximo observado (${DATA.hr.max} lpm) a partir de las series de pulso de los archivos FIT.</p>` : ""}
        </div>`,
      },
      // 7 -------------------------------------------------------------- records
      {
        glow: "255, 150, 40",
        html: `<div class="inner">
          <div class="kicker reveal">07 · Récords</div>
          <h2 class="h2 reveal" style="--d:50ms">Lo mejor del año</h2>
          <div class="records">${recordsHtml}</div>
          <p class="fine reveal" style="--d:200ms">Toca cualquier tarjeta para ver el detalle: el mapa y los datos de la sesión, o las actividades de la semana y las rachas del año.</p>
        </div>`,
      },
      // 8 -------------------------------------------------------------- share
      {
        glow: "255, 130, 30",
        html: `<div class="inner">
          <div class="kicker reveal">08 · Para compartir</div>
          <h2 class="h2 reveal" style="--d:50ms">Llévate el año</h2>
          <div class="share-grid reveal" style="--d:110ms">
            <div class="card-preview"><canvas id="shareCanvas"></canvas></div>
            <div class="btn-row">
              <button class="btn primary" id="dlBtn">Descargar historia</button>
              <button class="btn" id="shareBtn">Compartir</button>
              <p class="fine">1080 × 1920 px<br>listo para historias</p>
            </div>
          </div>
          <p class="sub reveal" style="--d:200ms">${fmt(t.count)} actividades · ${fmt(t.km)} km · ${fmt(t.hours, 1)} h · ${fmt(t.elev)} m de desnivel · ${countries} ${countries === 1 ? "país" : "países"}.</p>
          <p class="fine reveal" style="--d:260ms">Todo calculado con tu export del ${exportDateEs()} (${fmt(exportTotal())} actividades en total, ${fmt(t.count)} de ${DATA.year}) y los archivos FIT/GPX de cada sesión.</p>
          <div class="reveal" style="--d:300ms;margin-top:18px">
            <button class="btn" id="newExportBtn" type="button">Subir otro export</button>
          </div>
        </div>`,
      }
    );

    DECK.innerHTML = sections.map((s, i) =>
      `<section class="sec ${s.cls || ""}" id="sec${i}" data-i="${i}" style="--glow:${s.glow}">${s.html}</section>`
    ).join("");

    sections.forEach((s, i) => { s.el = document.getElementById(`sec${i}`); });

    // dots
    const dots = $("#dots");
    dots.innerHTML = sections.map((_, i) => `<button data-i="${i}" aria-label="Sección ${i + 1}"></button>`).join("");
    dots.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      ensureAudio();
      goTo(+b.dataset.i);
    });

    // start
    $("#startBtn").addEventListener("click", () => {
      ensureAudio();
      goTo(1);
    });

    // zones
    const zc = ["#ffb066", "#ff8a2b", "#ff6a00", "#ff3d00", "#c92200"];
    const z = DATA.hr.zones_pct || [0, 0, 0, 0, 0];
    const zh = DATA.hr.zones_hours || [0, 0, 0, 0, 0];
    const zEl = $("#zones"), zlEl = $("#zoneLegend");
    if (zEl) zEl.innerHTML = z.map((v, i) => `<i data-w="${v}" style="background:${zc[i]}"></i>`).join("");
    if (zlEl) zlEl.innerHTML = z.map((v, i) =>
      `<div><b>${fmt(v, 1)} %</b><span>Z${i + 1} · ${fmt(zh[i], 1)} h</span></div>`).join("");

    // subir otro export
    const nx = $("#newExportBtn");
    if (nx) nx.addEventListener("click", async () => {
      nx.disabled = true;
      nx.textContent = "Borrando tu sesión\u2026";
      try { await fetch("/api/logout", { method: "POST" }); } catch (e) { /* ignore */ }
      location.href = "/";
    });

    // share buttons
    const cv = $("#shareCanvas");
    $("#dlBtn").addEventListener("click", async () => {
      const blob = cv._blob || (await drawShare());
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `wrapped-${DATA.year}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
    $("#shareBtn").addEventListener("click", async () => {
      const blob = cv._blob || (await drawShare());
      if (!blob) return;
      const file = new File([blob], `wrapped-${DATA.year}.png`, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: `Mi ${DATA.year} en movimiento` });
        } catch (e) { /* cancelled */ }
      } else {
        $("#dlBtn").click();
      }
    });
  }

  // ------------------------------------------------------------- navigation
  function goTo(i) {
    const el = sections[i] && sections[i].el;
    if (el) DECK.scrollTo({ top: el.offsetTop, behavior: "smooth" });
  }

  function onScroll() {
    const probe = DECK.scrollTop + DECK.clientHeight * 0.45;
    let idx = 0;
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].el.offsetTop <= probe) idx = i;
    }
    setActive(idx);
    const max = DECK.scrollHeight - DECK.clientHeight;
    $("#progress i").style.width = `${max > 0 ? (DECK.scrollTop / max) * 100 : 0}%`;
  }

  function setActive(i, force) {
    if (i === active && !force) return;
    active = i;
    sections.forEach((s) => s.el.classList.add("in"));
    document.querySelectorAll("#dots button").forEach((b, k) => b.classList.toggle("on", k === i));
    const btn = $("#audioBtn");
    if (audio && audio.started) {
      audio.setMood(i);
      $(".trk", btn).textContent = audio.muted ? "Sonido off" : audio.trackName;
    } else if (i > 0) {
      btn.classList.add("show", "prompt");
      $(".trk", btn).textContent = "Activar sonido";
    }
    playSection(i);
  }

  function playSection(i) {
    const s = sections[i];
    if (!s || s.played) return;
    s.played = true;
    const el = s.el;
    el.querySelectorAll("[data-count]").forEach((n, k) => {
      setTimeout(() => countUp(n, +n.dataset.count, +n.dataset.dec), k * 90);
    });
    requestAnimationFrame(() => {
      el.querySelectorAll(".bar-fill").forEach((b, k) => {
        setTimeout(() => { b.style.width = `${b.dataset.w}%`; }, k * 90);
      });
      el.querySelectorAll(".chart .cb").forEach((b, k) => {
        setTimeout(() => { b.style.height = `${b.dataset.h}%`; }, k * 25);
      });
      el.querySelectorAll(".zones i").forEach((b, k) => {
        setTimeout(() => { b.style.width = `${b.dataset.w}%`; }, k * 60);
      });
    });
    if (i === 4) {
      drawWorld();
      initMap();
      animateLocal();
    }
    if (i === 5) animateElevation();
    if (i === 6) animateHR();
    if (i === 8) drawShare();
  }

  function countUp(el, to, dec) {
    const t0 = performance.now();
    const durMs = dec > 0 ? 1500 : 1300;
    function frame(now) {
      const p = Math.min(1, (now - t0) / durMs);
      const e = 1 - Math.pow(1 - p, 4);
      el.textContent = fmt(to * e, dec);
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    // safety net: rAF is throttled when the tab is in the background
    setTimeout(() => { el.textContent = fmt(to, dec); }, durMs + 120);
  }

  // ------------------------------------------------------------- audio ----
  async function ensureAudio() {
    const btn = $("#audioBtn");
    if (!audio) audio = new window.WrappedAudio();
    audio.moodIndex = Math.max(0, active);
    await audio.start();
    audio.setMood(Math.max(0, active));
    btn.classList.add("show");
    btn.classList.remove("muted", "prompt");
    $(".trk", btn).textContent = audio.muted ? "Sonido off" : audio.trackName;
  }

  // ------------------------------------------------------------- canvas ---
  function ctx2d(cv, cssW, cssH) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.max(1, Math.round(cssW * dpr));
    cv.height = Math.max(1, Math.round(cssH * dpr));
    const c = cv.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, cssW, cssH);
    return c;
  }

  function sizeOf(cv) {
    const r = cv.getBoundingClientRect();
    return { w: r.width, h: r.height };
  }

  function drawWorld() {
    const cv = $("#worldCanvas");
    if (!cv) return;
    const { w: W, h: H } = sizeOf(cv);
    if (!W) return;
    const c = ctx2d(cv, W, H);
    const latMin = -57, latMax = 76;
    const px = (lon) => ((lon + 180) / 360) * W;
    const py = (lat) => ((latMax - lat) / (latMax - latMin)) * H;
    const myIsos = new Set((DATA.countries || []).map((x) => x.code));

    // faint graticule
    c.strokeStyle = "rgba(255,255,255,.035)";
    c.lineWidth = 1;
    for (let lon = -150; lon <= 150; lon += 30) {
      c.beginPath(); c.moveTo(px(lon), 0); c.lineTo(px(lon), H); c.stroke();
    }
    for (let lat = -45; lat <= 60; lat += 15) {
      c.beginPath(); c.moveTo(0, py(lat)); c.lineTo(W, py(lat)); c.stroke();
    }

    for (const f of MAP.world) {
      c.beginPath();
      for (const ring of f.rings) {
        ring.forEach(([lon, lat], i) => {
          const x = px(lon), y = py(lat);
          if (i) c.lineTo(x, y); else c.moveTo(x, y);
        });
        c.closePath();
      }
      const isCL = myIsos.has(f.iso);
      c.fillStyle = isCL ? "rgba(255,106,0,.85)" : "rgba(255,255,255,.055)";
      c.strokeStyle = isCL ? "rgba(255,196,140,.95)" : "rgba(255,255,255,.10)";
      c.lineWidth = isCL ? 1.1 : 0.6;
      c.fill();
      c.stroke();
    }

    // locator points
    for (const co of (DATA.countries || []).slice(0, 6)) {
      if (!co.center) continue;
      const x = px(co.center[1]), y = py(co.center[0]);
      const g = c.createRadialGradient(x, y, 0, x, y, 26);
      g.addColorStop(0, "rgba(255,138,43,.55)");
      g.addColorStop(1, "rgba(255,138,43,0)");
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, 26, 0, Math.PI * 2); c.fill();
      if (co === DATA.countries[0]) {
        const m = $("#worldMarker");
        if (m) { m.style.left = `${(x / W) * 100}%`; m.style.top = `${(y / H) * 100}%`; }
      }
    }
  }

  // ---------------------------------------------------------- local map ----
  // Small view engine: { lat, lon, span } = centre + visible degrees of
  // latitude. Longitude follows the canvas aspect and cos(lat).
  let mapView = null;
  let mapRegionIdx = 0;
  let mapAnim = 0;
  let mapWired = false;
  let mapRevealed = false;
  const regionBoxes = {};

  function mapSize() {
    const cv = $("#localCanvas");
    if (!cv) return { cv: null, W: 0, H: 0 };
    const r = cv.getBoundingClientRect();
    return { cv, W: r.width, H: r.height };
  }

  function regionBBox(code) {
    if (regionBoxes[code] !== undefined) return regionBoxes[code];
    let a = 90, b = 180, c = -90, d = -180, n = 0;
    for (const t of MAP.tracks) {
      if (t.r !== code) continue;
      for (const p of t.p) {
        if (p[0] < b) b = p[0];
        if (p[0] > d) d = p[0];
        if (p[1] < a) a = p[1];
        if (p[1] > c) c = p[1];
        n++;
      }
    }
    regionBoxes[code] = n ? [a, b, c, d] : null;
    return regionBoxes[code];
  }

  function allTracksBBox() {
    let a = 90, b = 180, c = -90, d = -180, n = 0;
    for (const t of MAP.tracks) {
      for (const p of t.p) {
        if (p[0] < b) b = p[0];
        if (p[0] > d) d = p[0];
        if (p[1] < a) a = p[1];
        if (p[1] > c) c = p[1];
        n++;
      }
    }
    return n ? [a, b, c, d] : [-33.6, -70.95, -33.2, -70.3];
  }

  function fitView(bb, W, H, pad = 1.12) {
    const latC = (bb[0] + bb[2]) / 2;
    const lonC = (bb[1] + bb[3]) / 2;
    const latSpan = Math.max(bb[2] - bb[0], 0.03);
    const lonSpan = Math.max(bb[3] - bb[1], 0.03);
    const cos = Math.cos((latC * Math.PI) / 180);
    const span = Math.max(latSpan, (lonSpan * cos * H) / W) * pad;
    return { lat: latC, lon: lonC, span: Math.max(span, 0.03) };
  }

  function clampView() {
    const c = MAP.clip;
    mapView.lat = Math.min(c[2] - 0.01, Math.max(c[0] + 0.01, mapView.lat));
    mapView.lon = Math.min(c[3] - 0.01, Math.max(c[1] + 0.01, mapView.lon));
    mapView.span = Math.min(8, Math.max(0.015, mapView.span));
  }

  function initMap() {
    if (!DATA || !MAP) return;
    const { W, H } = mapSize();
    if (!W || !H) return;
    const reg = DATA.regions[mapRegionIdx] || DATA.regions[0];
    if (!reg || !MAP.tracks || !MAP.tracks.length) return;
    const bb = regionBBox(reg.code) || DATA.home_view || allTracksBBox();
    mapView = fitView(bb, W, H, 1.1);
    clampView();
    if (!mapWired) {
      wireMap();
      mapWired = true;
    }
    updateMapUI();
    drawLocal();
  }

  function setCaption(txt) {
    const cap = $("#mapCap");
    if (cap) cap.textContent = txt;
  }

  function updateMapUI() {
    const reg = DATA.regions[mapRegionIdx];
    if (reg) setCaption(`${reg.name} · ${reg.count} ${reg.count === 1 ? "ruta real" : "rutas reales"}`);
    document.querySelectorAll("#sec4 .chip-btn").forEach((b, i) =>
      b.classList.toggle("hot", i === mapRegionIdx));
  }

  function applyRegion(i, animate = true) {
    const reg = DATA.regions[i];
    if (!reg) return;
    mapRegionIdx = i;
    const { W, H } = mapSize();
    const bb = regionBBox(reg.code) || DATA.home_view || allTracksBBox();
    const target = fitView(bb, W, H, 1.1);
    updateMapUI();
    if (!mapView || !animate) {
      mapView = target;
      drawLocal();
    } else {
      animateTo(target);
    }
  }

  function animateTo(target) {
    cancelAnimationFrame(mapAnim);
    const from = { ...mapView };
    const t0 = performance.now();
    const loop = (now) => {
      const p = Math.min(1, (now - t0) / 640);
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      mapView = {
        lat: from.lat + (target.lat - from.lat) * e,
        lon: from.lon + (target.lon - from.lon) * e,
        span: Math.exp(Math.log(from.span) + (Math.log(target.span) - Math.log(from.span)) * e),
      };
      drawLocal();
      if (p < 1) mapAnim = requestAnimationFrame(loop);
    };
    mapAnim = requestAnimationFrame(loop);
  }

  function zoomAt(px, py, factor) {
    const { W, H } = mapSize();
    if (!W) return;
    const v = mapView;
    const cos = Math.cos((v.lat * Math.PI) / 180);
    const lonSpan = (v.span * (W / H)) / cos;
    const lon = v.lon + (px / W - 0.5) * lonSpan;
    const lat = v.lat + (0.5 - py / H) * v.span;
    const span = Math.min(8, Math.max(0.015, v.span / factor));
    const cos2 = Math.cos((lat * Math.PI) / 180);
    const lonSpan2 = (span * (W / H)) / cos2;
    mapView = {
      lat: lat - (0.5 - py / H) * span,
      lon: lon - (px / W - 0.5) * lonSpan2,
      span,
    };
    clampView();
  }

  function panBy(dx, dy, base) {
    const { W, H } = mapSize();
    const v = base || mapView;
    const cos = Math.cos((v.lat * Math.PI) / 180);
    const lonSpan = (v.span * (W / H)) / cos;
    mapView = {
      lat: v.lat + (dy / H) * v.span,
      lon: v.lon - (dx / W) * lonSpan,
      span: v.span,
    };
    clampView();
  }

  function wireMap() {
    const cv = $("#localCanvas");
    if (!cv) return;
    const pointers = new Map();
    let drag = null, pinch = null;

    cv.addEventListener("pointerdown", (e) => {
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, view: { ...mapView } };
      } else if (pointers.size === 2) {
        drag = null;
        const [a, b] = [...pointers.values()];
        pinch = {
          d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          view: { ...mapView },
          mx: (a.x + b.x) / 2,
          my: (a.y + b.y) / 2,
        };
      }
    });

    cv.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinch) {
        e.preventDefault();
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const r = cv.getBoundingClientRect();
        mapView = { ...pinch.view };
        zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / pinch.d);
        panBy((a.x + b.x) / 2 - pinch.mx, (a.y + b.y) / 2 - pinch.my, mapView);
        drawLocal();
      } else if (pointers.size === 1 && drag) {
        panBy(e.clientX - drag.x, e.clientY - drag.y, drag.view);
        drawLocal();
      }
    });

    const end = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) drag = null;
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);

    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top,
        Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.035 : 0.0018)));
      drawLocal();
    }, { passive: false });

    cv.addEventListener("dblclick", (e) => {
      const r = cv.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, 1.9);
      drawLocal();
    });

    document.querySelectorAll(".map-ctl button").forEach((b) => {
      b.addEventListener("click", () => {
        const { W, H } = mapSize();
        const act = b.dataset.act;
        if (act === "in") zoomAt(W / 2, H / 2, 1.55);
        else if (act === "out") zoomAt(W / 2, H / 2, 1 / 1.55);
        else if (act === "all") {
          mapRegionIdx = -1;
          document.querySelectorAll("#sec4 .chip-btn").forEach((x) => x.classList.remove("hot"));
          setCaption(`Todas las rutas de ${DATA.year} · ${MAP.tracks.length}`);
          animateTo(fitView(allTracksBBox(), W, H, 1.06));
          return;
        }
        drawLocal();
      });
    });

    document.querySelectorAll("#sec4 .chip-btn").forEach((b) => {
      b.addEventListener("click", () => applyRegion(+b.dataset.region, true));
    });
  }

  function drawLocal(progress = 1) {
    const { cv, W, H } = mapSize();
    if (!cv || !W) return;
    if (!mapView) { initMap(); if (!mapView) return; }
    const c = ctx2d(cv, W, H);
    const v = mapView;
    const cos = Math.cos((v.lat * Math.PI) / 180);
    const lonSpan = (v.span * (W / H)) / cos;
    const lat1 = v.lat + v.span / 2;
    const lat0 = v.lat - v.span / 2;
    const lon0 = v.lon - lonSpan / 2;
    const lon1 = v.lon + lonSpan / 2;
    const px = (lon) => ((lon - lon0) / lonSpan) * W;
    const py = (lat) => ((lat1 - lat) / v.span) * H;

    // ---- real base map behind the routes (territory tiles, Esri dark gray) --
    const terr = TILES && TILES.territory;
    let drewTiles = false;
    if (terr && terr.length) {
      c.save();
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = "high";
      // the Esri dark base is very dim: lift it and tint it towards the palette
      c.filter = "brightness(1.32) contrast(1.28) sepia(.18) hue-rotate(-8deg) saturate(1.1)";
      const drawn = new Set();
      for (const lv of terr) {                 // ascending zoom: deeper on top
        const tn = Math.pow(2, lv.z);
        const tx0 = Math.max(lv.x0, Math.floor(((lon0 + 180) / 360) * tn) - 1);
        const tx1 = Math.min(lv.x1, Math.floor(((lon1 + 180) / 360) * tn) + 1);
        const ty0 = Math.max(lv.y0, Math.floor(((1 - mercY(lat1) / Math.PI) / 2) * tn) - 1);
        const ty1 = Math.min(lv.y1, Math.floor(((1 - mercY(lat0) / Math.PI) / 2) * tn) + 1);
        for (let x = tx0; x <= tx1; x++) {
          for (let y = ty0; y <= ty1; y++) {
            const tk = `${lv.z}_${x}_${y}`;
            if (drawn.has(tk)) continue;
            drawn.add(tk);
            const img = tileImg(lv.z, x, y);
            if (!img.complete || !img.naturalWidth) continue;
            const tLon0 = (x / tn) * 360 - 180;
            const tLon1 = ((x + 1) / tn) * 360 - 180;
            const tLat1 = invMercY(Math.PI * (1 - (2 * y) / tn));
            const tLat0 = invMercY(Math.PI * (1 - (2 * (y + 1)) / tn));
            const X0 = px(tLon0), Y0 = py(tLat1);
            const X1 = px(tLon1), Y1 = py(tLat0);
            if (X1 < -2 || X0 > W + 2 || Y1 < -2 || Y0 > H + 2) continue;
            c.drawImage(img, Math.floor(X0), Math.floor(Y0),
              Math.ceil(X1 - X0) + 1, Math.ceil(Y1 - Y0) + 1);
            drewTiles = true;
          }
        }
      }
      c.restore();
      if (drewTiles) {
        // lift the dark base a touch + soft vignette, like in the record maps
        c.fillStyle = "rgba(255,238,220,.035)";
        c.fillRect(0, 0, W, H);
        const vg = c.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.8);
        vg.addColorStop(0, "rgba(8,4,3,0)");
        vg.addColorStop(1, "rgba(8,4,3,.42)");
        c.fillStyle = vg;
        c.fillRect(0, 0, W, H);
      }
    }

    // land
    const myIsos = new Set((DATA.countries || []).map((x) => x.code));
    for (const f of MAP.local) {
      c.beginPath();
      for (const ring of f.rings) {
        ring.forEach(([lon, lat], i) => {
          const x = px(lon), y = py(lat);
          if (i) c.lineTo(x, y); else c.moveTo(x, y);
        });
        c.closePath();
      }
      const isCL = myIsos.has(f.iso);
      c.fillStyle = isCL
        ? (drewTiles ? "rgba(255,120,20,.045)" : "rgba(255,120,20,.13)")
        : (drewTiles ? "rgba(255,255,255,.012)" : "rgba(255,255,255,.03)");
      c.strokeStyle = isCL ? "rgba(255,190,140,.45)" : "rgba(255,255,255,.10)";
      c.lineWidth = 1.1;
      c.fill();
      c.stroke();
    }

    // graticule (adaptive)
    const step = v.span > 3 ? 1 : v.span > 1.2 ? 0.5 : v.span > 0.45 ? 0.2 : v.span > 0.18 ? 0.05 : 0.02;
    c.strokeStyle = "rgba(255,255,255,.045)";
    c.lineWidth = 1;
    for (let lon = Math.ceil(lon0 / step) * step; lon < lon1; lon += step) {
      c.beginPath(); c.moveTo(px(lon), 0); c.lineTo(px(lon), H); c.stroke();
    }
    for (let lat = Math.ceil(lat0 / step) * step; lat < lat1; lat += step) {
      c.beginPath(); c.moveTo(0, py(lat)); c.lineTo(W, py(lat)); c.stroke();
    }

    const tracks = MAP.tracks;
    const n = Math.ceil(tracks.length * progress);
    c.lineJoin = "round";
    c.lineCap = "round";

    // glow pass
    c.strokeStyle = "rgba(255,106,0,.20)";
    c.lineWidth = 2.8;
    for (let k = 0; k < n; k++) {
      const p = tracks[k].p;
      c.beginPath();
      for (let i = 0; i < p.length; i++) {
        const x = px(p[i][0]), y = py(p[i][1]);
        if (i) c.lineTo(x, y); else c.moveTo(x, y);
      }
      c.stroke();
    }
    // crisp pass
    c.strokeStyle = "rgba(255,210,160,.72)";
    c.lineWidth = 0.95;
    for (let k = 0; k < n; k++) {
      const p = tracks[k].p;
      c.beginPath();
      for (let i = 0; i < p.length; i++) {
        const x = px(p[i][0]), y = py(p[i][1]);
        if (i) c.lineTo(x, y); else c.moveTo(x, y);
      }
      c.stroke();
    }

    // home marker
    const home = DATA.regions[0] && DATA.regions[0].center;
    const m = $("#localMarker");
    if (home && m) {
      const hx = px(home[1]), hy = py(home[0]);
      const visible = hx > -10 && hx < W + 10 && hy > -10 && hy < H + 10;
      m.style.display = visible ? "" : "none";
      if (visible) {
        m.style.left = `${(hx / W) * 100}%`;
        m.style.top = `${(hy / H) * 100}%`;
      }
    }

    // scale bar (bottom-right, above the caption line)
    const kmPx = (v.span * 111.32) / H;
    const nice = [200, 100, 50, 25, 20, 10, 5, 2, 1].find((x) => x / kmPx < W * 0.3) || 1;
    const barW = nice / kmPx;
    const by = 17;
    const bx = 14;
    c.strokeStyle = "rgba(255,242,230,.5)";
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(bx, by); c.lineTo(bx + barW, by);
    c.moveTo(bx, by - 4); c.lineTo(bx, by + 1);
    c.moveTo(bx + barW, by - 4); c.lineTo(bx + barW, by + 1);
    c.stroke();
    c.font = "700 9px Manrope, sans-serif";
    c.fillStyle = "rgba(255,242,230,.6)";
    c.textAlign = "left";
    c.fillText(`${nice} km`, bx + barW + 6, by + 3);
    c.textAlign = "left";
  }

  let localRaf = 0;
  function animateLocal() {
    warmTerritory();
    if (mapRevealed) { drawLocal(1); return; }
    mapRevealed = true;
    cancelAnimationFrame(localRaf);
    const t0 = performance.now();
    const loop = (now) => {
      const p = Math.min(1, (now - t0) / 1500);
      drawLocal(p * p * (3 - 2 * p));
      if (p < 1) localRaf = requestAnimationFrame(loop);
    };
    localRaf = requestAnimationFrame(loop);
  }

  function elevationPath(c, pts, W, H, padT, padB, minA, maxA) {
    const maxD = pts[pts.length - 1][0] || 1;
    const x = (d) => (d / maxD) * W;
    const y = (a) => H - padB - ((a - minA) / (maxA - minA || 1)) * (H - padT - padB);
    c.beginPath();
    pts.forEach(([d, a], i) => (i ? c.lineTo(x(d), y(a)) : c.moveTo(x(d), y(a))));
    return { x, y };
  }

  function drawElevation(progress = 1) {
    const cv = $("#elevCanvas");
    if (!cv || !DATA.elevation) return;
    const { w: W, h: H } = sizeOf(cv);
    if (!W) return;
    const c = ctx2d(cv, W, H);
    const pts = DATA.elevation.points;
    const padT = 18, padB = 16;
    const minA = Math.min(...pts.map((p) => p[1]));
    const maxA = Math.max(...pts.map((p) => p[1]));
    const cut = Math.max(2, Math.ceil(pts.length * progress));
    const slice = pts.slice(0, cut);

    // baseline grid
    c.strokeStyle = "rgba(255,255,255,.06)";
    c.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const yy = padT + ((H - padT - padB) / 4) * i;
      c.beginPath(); c.moveTo(0, yy); c.lineTo(W, yy); c.stroke();
    }

    const { x, y } = elevationPath(c, slice, W, H, padT, padB, minA, maxA);
    // fill
    c.lineTo(x(slice[slice.length - 1][0]), H - padB);
    c.lineTo(x(slice[0][0]), H - padB);
    c.closePath();
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "rgba(255,140,40,.55)");
    g.addColorStop(1, "rgba(255,60,0,.02)");
    c.fillStyle = g;
    c.fill();

    // line
    c.beginPath();
    slice.forEach(([d, a], i) => (i ? c.lineTo(x(d), y(a)) : c.moveTo(x(d), y(a))));
    c.strokeStyle = "#ffc48a";
    c.lineWidth = 2;
    c.shadowColor = "rgba(255,120,0,.7)";
    c.shadowBlur = 12;
    c.stroke();
    c.shadowBlur = 0;

    // end dot
    const last = slice[slice.length - 1];
    c.fillStyle = "#fff3e6";
    c.beginPath(); c.arc(x(last[0]), y(last[1]), 3, 0, Math.PI * 2); c.fill();
  }

  function drawHR(progress = 1) {
    const cv = $("#hrCanvas");
    if (!cv || !DATA.hr.trace) return;
    const { w: W, h: H } = sizeOf(cv);
    if (!W) return;
    const c = ctx2d(cv, W, H);
    const bpm = DATA.hr.trace.bpm;
    const padT = 14, padB = 12;
    const minA = Math.min(...bpm) - 4;
    const maxA = Math.max(...bpm) + 4;
    const n = Math.max(2, Math.floor(bpm.length * progress));
    const x = (i) => (i / (bpm.length - 1)) * W;
    const y = (v) => H - padB - ((v - minA) / (maxA - minA)) * (H - padT - padB);

    c.beginPath();
    for (let i = 0; i < n; i++) (i ? c.lineTo(x(i), y(bpm[i])) : c.moveTo(x(i), y(bpm[i])));
    c.lineTo(x(n - 1), H);
    c.lineTo(0, H);
    c.closePath();
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "rgba(255,70,40,.42)");
    g.addColorStop(1, "rgba(255,40,0,.01)");
    c.fillStyle = g;
    c.fill();

    c.beginPath();
    for (let i = 0; i < n; i++) (i ? c.lineTo(x(i), y(bpm[i])) : c.moveTo(x(i), y(bpm[i])));
    c.strokeStyle = "#ff8a5c";
    c.lineWidth = 1.6;
    c.shadowColor = "rgba(255,50,20,.8)";
    c.shadowBlur = 10;
    c.stroke();
    c.shadowBlur = 0;

    // max marker
    let mi = 0;
    for (let i = 0; i < n; i++) if (bpm[i] > bpm[mi]) mi = i;
    c.fillStyle = "#fff3e6";
    c.beginPath(); c.arc(x(mi), y(bpm[mi]), 2.6, 0, Math.PI * 2); c.fill();
    if (progress > 0.98) {
      c.font = "700 9px Manrope, sans-serif";
      c.fillStyle = "rgba(255,235,220,.85)";
      c.textAlign = "right";
      c.fillText(`${bpm[mi]}`, x(mi) - 5, Math.max(10, y(bpm[mi]) - 6));
      c.textAlign = "left";
    }
  }

  function animateElevation() {
    const t0 = performance.now();
    const loop = (now) => {
      const p = Math.min(1, (now - t0) / 1400);
      drawElevation(p);
      if (p < 1) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  function animateHR() {
    const t0 = performance.now();
    const loop = (now) => {
      const p = Math.min(1, (now - t0) / 1500);
      drawHR(p);
      if (p < 1) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------- share card
  function spaced(c, text, cx, y, gap) {
    const chars = [...text];
    const total = chars.reduce((a, ch) => a + c.measureText(ch).width, 0) + gap * (chars.length - 1);
    let x = cx - total / 2;
    for (const ch of chars) {
      c.fillText(ch, x, y);
      x += c.measureText(ch).width + gap;
    }
  }

  function drawShare() {
    const cv = $("#shareCanvas");
    if (!cv) return;
    const W = 1080, H = 1920;
    cv.width = W; cv.height = H;
    const c = cv.getContext("2d");
    const t = DATA.totals;

    const bg = c.createLinearGradient(0, 0, W * 0.6, H);
    bg.addColorStop(0, "#180903");
    bg.addColorStop(0.45, "#2d0d02");
    bg.addColorStop(1, "#090302");
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // glows
    const glow = (x, y, r, a) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,106,0,${a})`);
      g.addColorStop(1, "rgba(255,106,0,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    };
    glow(W * 0.5, H * 0.2, 720, 0.34);
    glow(W * 0.1, H * 0.9, 620, 0.18);
    glow(W * 0.95, H * 0.62, 520, 0.14);

    // rings
    c.strokeStyle = "rgba(255,180,120,.10)";
    c.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.arc(W / 2, 430, 240 + i * 62, 0, Math.PI * 2);
      c.stroke();
    }

    c.textAlign = "left";
    c.textBaseline = "alphabetic";

    // top label
    c.font = "700 28px Manrope, sans-serif";
    c.fillStyle = "rgba(255,214,180,.7)";
    spaced(c, "MI AÑO EN MOVIMIENTO", W / 2, 150, 9);

    // year — shrink to fit
    c.textAlign = "center";
    let ySize = 300;
    c.font = `700 ${ySize}px 'Space Grotesk', sans-serif`;
    let yw = c.measureText(String(DATA.year)).width;
    if (yw > 830) {
      ySize = Math.floor((ySize * 830) / yw);
      c.font = `700 ${ySize}px 'Space Grotesk', sans-serif`;
    }
    const yg = c.createLinearGradient(0, 200, 0, 510);
    yg.addColorStop(0, "#fff6ea");
    yg.addColorStop(0.45, "#ffb257");
    yg.addColorStop(1, "#ff3d00");
    c.fillStyle = yg;
    c.fillText(String(DATA.year), W / 2, 480);

    // name + period
    c.font = "700 54px Manrope, sans-serif";
    c.fillStyle = "#fff2e6";
    c.fillText(DATA.athlete, W / 2, 570);
    c.font = "500 28px Manrope, sans-serif";
    c.fillStyle = "rgba(255,242,230,.5)";
    c.fillText(`${rangeEs(DATA.period.first, DATA.period.last)}${DATA.countries[0] ? " · " + DATA.countries[0].name : ""}`, W / 2, 618);

    // divider
    c.strokeStyle = "rgba(255,255,255,.14)";
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(120, 680); c.lineTo(W - 120, 680); c.stroke();

    // stats
    const stat = (y, value, unit, label) => {
      c.textAlign = "center";
      c.font = "700 126px 'Space Grotesk', sans-serif";
      const g2 = c.createLinearGradient(W * 0.2, 0, W * 0.8, 0);
      g2.addColorStop(0, "#ffd7ab");
      g2.addColorStop(1, "#ff6a00");
      c.fillStyle = g2;
      const vw = c.measureText(value).width;
      c.fillText(value, W / 2 - 34, y);
      c.font = "600 42px Manrope, sans-serif";
      c.fillStyle = "rgba(255,242,230,.6)";
      c.textAlign = "left";
      c.fillText(unit, W / 2 - 34 + vw / 2 + 10, y);
      c.textAlign = "center";
      c.font = "700 23px Manrope, sans-serif";
      c.fillStyle = "rgba(255,242,230,.5)";
      spaced(c, label, W / 2, y + 74, 7);
    };
    stat(880, fmt(t.hours, 1), "h", "EN MOVIMIENTO");
    stat(1140, fmt(t.km, 1), "km", "RECORRIDOS");
    stat(1400, fmt(t.elev), "m", "DE DESNIVEL");

    // sports row
    const sports = Object.entries(DATA.by_type)
      .filter(([, v]) => v && v.km > 0)
      .sort((a, b) => b[1].km - a[1].km)
      .slice(0, 3);
    const colW = sports.length ? (W - 140) / sports.length : 1;
    sports.forEach(([k, v], i) => {
      const cx = 70 + colW * i + colW / 2;
      c.textAlign = "center";
      c.font = "700 42px 'Space Grotesk', sans-serif";
      c.fillStyle = "#fff2e6";
      c.fillText(`${fmt(v.km)} km`, cx, 1552);
      c.font = "700 21px Manrope, sans-serif";
      c.fillStyle = "rgba(255,242,230,.4)";
      c.fillText(k.toUpperCase(), cx, 1592);
    });

    // footer
    c.strokeStyle = "rgba(255,255,255,.12)";
    c.beginPath(); c.moveTo(120, 1660); c.lineTo(W - 120, 1660); c.stroke();

    c.textAlign = "center";
    c.font = "600 25px Manrope, sans-serif";
    c.fillStyle = "rgba(255,242,230,.6)";
    c.fillText(`${t.count} sesiones · ${t.active_days} días activos · ${DATA.streak.best_days} días de racha`, W / 2, 1712);

    c.font = "500 21px Manrope, sans-serif";
    c.fillStyle = "rgba(255,242,230,.42)";
    c.fillText(`Datos reales de mi export del ${exportDateEs()}`, W / 2, 1800);
    c.fillText(`sin datos inventados`, W / 2, 1832);

    // little mark
    c.fillStyle = "rgba(255,106,0,.9)";
    c.beginPath(); c.arc(W / 2, 1892, 4, 0, Math.PI * 2); c.fill();

    return new Promise((resolve) => {
      cv.toBlob((b) => { cv._blob = b; resolve(b); }, "image/png");
    });
  }

  // ------------------------------------------------------------- misc -----
  function drawAll() {
    if (!DATA) return;
    drawWorld();
    drawLocal();
    drawElevation(1);
    drawHR(1);
    drawShare();
  }

  let resizeT = 0;
  function observeResize() {
    const fn = () => {
      clearTimeout(resizeT);
      resizeT = setTimeout(() => {
        drawWorld();
        drawLocal();
        drawElevation(1);
        drawHR(1);
        drawShare();
      }, 180);
    };
    window.addEventListener("resize", fn);
    window.addEventListener("orientationchange", fn);
  }

  // audio button
  function init() {
    const btn = $("#audioBtn");
    btn.addEventListener("click", async () => {
      if (!audio || !audio.started) {
        await ensureAudio();
        return;
      }
      const m = audio.toggleMute();
      btn.classList.toggle("muted", m);
      $(".trk", btn).textContent = m ? "Sonido off" : audio.trackName;
    });

    DECK.addEventListener("scroll", () => {
      if (DECK._raf) return;
      DECK._raf = requestAnimationFrame(() => { DECK._raf = 0; onScroll(); });
    }, { passive: true });

    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) { closeSheet(); return; }
      const el = e.target.closest("[data-open]");
      if (el) openRecord(el.dataset.open);
    });

    document.addEventListener("keydown", (e) => {
      const sheet = $("#sheet");
      if (e.key === "Escape") { closeSheet(); return; }
      if (sheet && sheet.classList.contains("open")) return;
      const next = e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "PageDown";
      const prev = e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "PageUp";
      if (next) { e.preventDefault(); goTo(Math.min(sections.length - 1, active + 1)); }
      else if (prev) { e.preventDefault(); goTo(Math.max(0, active - 1)); }
    });

    boot().catch((err) => {
      console.error(err);
      DECK.innerHTML = `<section class="sec"><div class="inner"><p class="lead">No se pudieron cargar los datos.<br><span class="fine">${esc(err.message)}</span></p></div></section>`;
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.__wrapped = { get data() { return DATA; }, get audio() { return audio; } };
})();
