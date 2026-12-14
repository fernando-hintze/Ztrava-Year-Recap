# Ztrava Year Recap

**Tu año de Strava, convertido en un *wrapped* tipo historia.** Cualquiera sube su
export de Strava (el `.zip` que envía Strava por correo) y obtiene una presentación
vertical a pantalla completa con sus horas, kilómetros, mapa de rutas, desnivel,
pulso, récords y una tarjeta 1080×1920 para compartir. Todo calculado con sus datos
reales, con música sintetizada en el navegador y **sin dependencias externas en
tiempo de ejecución**.

> **English (short):** self-hosted, multi-user "Strava Wrapped". Users upload their
> Strava export ZIP; a Python pipeline builds a per-user dataset (and caches the
> base-map tiles it needs) inside an anonymous 24-hour session identified by a
> cookie; a static vanilla-JS canvas app renders a 9-section vertical story with
> generative Web Audio music. Docker image included. No accounts, no database, no
> third-party JS/CSS, no data kept after the session expires.

---

## Contenido

1. [Qué incluye](#qué-incluye)
2. [Arranque rápido](#arranque-rápido)
3. [Conseguir tu export de Strava](#conseguir-tu-export-de-strava)
4. [Privacidad y sesiones](#privacidad-y-sesiones)
5. [Cómo funciona](#cómo-funciona)
6. [Configuración](#configuración)
7. [Estructura del repositorio](#estructura-del-repositorio)
8. [Pipeline por línea de comandos](#pipeline-por-línea-de-comandos)
9. [Metodología de los datos](#metodología-de-los-datos)
10. [Notas de despliegue](#notas-de-despliegue)
11. [Créditos y licencias](#créditos-y-licencias)

---

## Qué incluye

| Sección | Dato |
|---|---|
| 01 · Horas | horas en movimiento, sesiones, días activos y calendario del año |
| 02 · Kilómetros | km por deporte y comparación con el año anterior |
| 03 · Ritmo | horas por mes, mejor mes, mejor semana, racha más larga |
| 04 · Territorio | mapa mundial + mapa **navegable** (zoom y arrastre) con mapa base real bajo tus rutas, filtros por región |
| 05 · Desnivel | metros acumulados + perfil de altitud real de la salida más dura |
| 06 · Corazón | pulso medio y máximo, traza real y tiempo por zonas |
| 07 · Récords | los mejores del año; cada tarjeta abre su detalle (mapa + datos, actividades de la mejor semana, ranking de rachas) |
| 08 · Compartir | ficha 1080×1920 lista para historias (descargar o compartir) |

- **Multiusuario:** varias personas pueden subir su export a la vez; cada una tiene su
  sesión privada.
- **Sin cuentas, sin base de datos:** el estado es una carpeta + una cookie.
- **Frontend sin dependencias:** HTML + CSS + JS *vanilla* y `<canvas>`. Fuentes
  auto-hospedadas. Cero CDN.
- **Música generativa:** cada sección tiene su pieza sintetizada en tiempo real con la
  Web Audio API (no hay archivos de audio).
- **Mapa base offline:** las teselas del mapa se descargan una vez al procesar el
  export y se sirven desde el propio servidor.
- **Se adapta a lo que haya:** sin GPS, sin pulsómetro, sin año anterior o sin
  distancia, las secciones muestran su estado vacío en lugar de romperse.

## Arranque rápido

### Docker (recomendado)

```bash
git clone https://github.com/fernando-hintze/Ztrava-Year-Recap.git
cd Ztrava-Year-Recap
docker compose up -d --build
```

Abre <http://localhost:8099>. Para parar: `docker compose down`.
Las sesiones (los datos ya procesados) viven en el volumen `ztrava-sessions`, que se
borra solo con `docker compose down -v`.

Sin compose:

```bash
docker build -t ztrava-year-recap .
docker run -d --name ztrava -p 8099:8099 -v ztrava-sessions:/data/sessions ztrava-year-recap
```

> Si prefieres montar una carpeta del host (`-v ./data:/data/sessions`), dale permiso
> al usuario del contenedor (uid 10001): `sudo chown -R 10001:10001 ./data`.

### Local (Python 3.11+)

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt       # solo reverse_geocoder (+ numpy, scipy)
python3 site/server.py --port 8099             # o .venv/bin/python site/server.py
```

- En el ordenador: <http://localhost:8099>
- En el móvil (misma wifi): `http://<ip-de-tu-máquina>:8099`
- Parar: `Ctrl+C` (o `pkill -f site/server.py` si quedó en segundo plano)
- En segundo plano: `nohup python3 -u site/server.py > site-server.log 2>&1 &`

Consejo en el móvil: menú del navegador → **Añadir a pantalla de inicio**: se abre a
pantalla completa, como una app.

## Conseguir tu export de Strava

1. Entra en <https://www.strava.com/athlete/download_my_account> (o en Strava:
   *Ajustes → Mi cuenta → Descargar mi cuenta / datos*).
2. Pide el export. Strava te envía un correo con un enlace de descarga (puede tardar
   desde minutos hasta unas horas si tienes muchas actividades).
3. Descarga el `.zip` y súbelo **tal cual, sin descomprimir**.

El ZIP debe contener `activities.csv` en la raíz y la carpeta `activities/` con los
archivos `.fit.gz` / `.gpx` / `.tcx`. Es exactamente lo que entrega Strava.

## Privacidad y sesiones

- Al subir el ZIP se crea una **sesión anónima** con un token aleatorio
  (`secrets.token_urlsafe(24)`) y una cookie `HttpOnly`.
- El servidor **borra el ZIP y las trazas GPS extraídas en cuanto termina de
  procesarlo**. Solo guarda el resultado ya agregado (`data.json`, `mapdata.json`,
  teselas del mapa).
- La sesión se **borra sola a las 24 horas** (hilo de limpieza cada minuto). También
  se borra al instante con el botón «Subir otro export».
- Mientras la sesión siga viva, entrar en `/` abre directamente tu resumen: no hay
  que volver a subir nada.
- Los datos de una sesión solo se sirven si la cookie coincide con el token: una URL
  de sesión sin cookie responde `403`.
- Un barrido al arrancar elimina sesiones que quedaron a medias.

## Cómo funciona

```
                         POST /upload (ZIP, 1 petición)
   navegador ────────────────────────────────────────────────► server.py
                                                               │  guarda sessions/<token>/upload.zip
                                                               │  crea cookie + session.json
                                                               ▼
                                                     subproceso pipeline.py
                                                     build_data → build_map → build_tiles
                                                               │
   GET /api/session (polling) ◄─── session.json (estado, %) ────┘
   GET /app ──► app.html con window.__BASE = "/s/<token>/"
   GET /s/<token>/data.json, mapdata.json, tiles.json, tiles/*.jpg
```

Estados de la sesión: `none` → `queued` → `processing` → `ready` | `error`.

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/` | landing, o `302` a `/app` si la sesión ya está lista |
| GET | `/app` | aplicación (redirige a `/` si no hay sesión) |
| GET | `/s/<token>/<archivo>` | datos de la sesión (`403` si la cookie no coincide) |
| POST | `/upload?name=...` | cuerpo = ZIP (hasta 3 GB); responde JSON y crea la cookie |
| GET | `/api/session` | `{state, pct, msg, error, athlete, year, activities, expires}` |
| POST | `/api/logout` | borra la sesión y la cookie |
| GET | `/styles.css`, `/app.js`, `/audio.js`, `/fonts/*` | recursos de `site/app/` |
| GET | `/landing.css`, `/landing.js` | recursos de `site/landing/` |

Detalles de la implementación:

- El pipeline corre en un **subproceso** (no importado) para que dos exports
  simultáneos no compartan estado, y con un semáforo de 2 trabajos en paralelo.
- El navegador sube el archivo con `XMLHttpRequest` (para tener progreso real de
  subida) y luego hace *polling* de `/api/session` para el progreso del servidor.
- Las teselas del mapa base (Esri World Dark Gray) se descargan con 4 hilos y
  presupuesto acotado (~320 fichas por sesión): una vista general, un nivel por
  región y un detalle de ciudad alrededor de la zona con más actividad. Se cachean
  por `{z}_{x}_{y}.jpg` y las comparten la hoja 04 y las fichas de la hoja 07.
- El servidor es `ThreadingHTTPServer` de la biblioteca estándar, con `gzip` para
  texto/JSON.

## Configuración

Variables de entorno:

| Variable | Por defecto | Uso |
|---|---|---|
| `WRAPPED_SESSIONS` | `<raíz del repo>/sessions` | carpeta donde viven las sesiones |

Constantes en `site/server.py`:

| Constante | Valor | Uso |
|---|---|---|
| `TTL` | `24 * 3600` | vida de la sesión (y de la cookie), en segundos |
| `MAX_UPLOAD` | `3 GB` | tamaño máximo del ZIP |
| `MAX_SESSIONS` | `40` | sesiones simultáneas (las más viejas terminadas se van) |
| `MAX_CONCURRENT_JOBS` | `2` | pipelines en paralelo |
| `COOKIE` | `wrapped_sid` | nombre de la cookie |

Otros puntos que quizá quieras tocar:

- `tools/build_tiles.py`: `MAX_TILES` (teselas por ficha de récord), `TERR_TOTAL`,
  `TERR_BUDGETS`, `TERR_CORE_BOX` (mapa de la hoja 04).
- `site/app/app.js`: textos de las secciones, `PAD`/zoom del mapa, etc.
- `site/app/audio.js`: los `MOODS` (una pieza por sección).

## Estructura del repositorio

```
Dockerfile · docker-compose.yml · .dockerignore · requirements.txt
site/
  landing/        index.html · landing.css · landing.js   (subida + progreso)
  app/            index.html · app.js · audio.js · styles.css · fonts/
  server.py       servidor HTTP multiusuario
tools/
  pipeline.py     ZIP de Strava → data.json + mapdata.json + tiles/
  build_data.py   agregados, récords, zonas de pulso, geocodificación
  build_map.py    países (Natural Earth) + rutas simplificadas
  build_tiles.py  teselas del mapa base (Esri)
  fitgpx.py       lector mínimo de FIT y GPX, sin dependencias
  data/           countries.geojson · countries50.geojson (Natural Earth)
  make_mini.py    genera un export sintético para probar sin datos reales
  new_session.py  sube un ZIP por HTTP y espera el resultado (imprime el token)
  test_errors.py  prueba de errores + sesiones concurrentes
  test_upload.py  prueba end-to-end de subida y sesión
sessions/         sesiones de usuario (ignorada por git; se borran solas)
```

## Pipeline por línea de comandos

Puedes generar un wrapped completo sin levantar el servidor:

```bash
.venv/bin/python tools/pipeline.py mi_export.zip --work /tmp/w --out /tmp/out
```

- `--work`: carpeta temporal (traza extraída del ZIP; se puede borrar después)
- `--out`: donde quedan `data.json`, `mapdata.json`, `tiles.json` y `tiles/`
- `--name`: nombre a mostrar como archivo de origen
- `--year 2025`: fuerza un año concreto (por defecto: el actual si tiene
  actividades, si no el último con datos)
- `--no-tiles`: no descarga mapa base (el mapa dibuja igualmente la grilla y las rutas)

Pruebas rápidas sin datos personales:

```bash
.venv/bin/python tools/make_mini.py /tmp/mini.zip     # export sintético
python3 site/server.py --port 8099 &
.venv/bin/python tools/new_session.py /tmp/mini.zip   # imprime el token de sesión
```

## Metodología de los datos

- **Todo** sale de `activities.csv` y de los archivos FIT/GPX del propio export.
- **Horas** = tiempo en movimiento; el tiempo con pausas se muestra aparte.
- **Comparaciones** = mismas métricas del mismo tipo de deporte en el año anterior.
- **Países y regiones**: geocodificación offline (`reverse_geocoder`) del primer
  punto de cada ruta. Las sesiones sin GPS (fuerza, elíptica…) se asignan al país de
  la sesión geolocalizada más cercana **del mismo día** y se indica en la propia
  sección.
- **Zonas de pulso**: porcentaje del máximo observado en el año, calculadas con las
  series de pulso de los archivos FIT.
- **Récords**: salida más larga, mayor desnivel en una salida, mejor semana, racha
  más larga, media más rápida, carrera más larga, sesión más larga y esfuerzo
  relativo (campo de Strava, cuando existe).
- **Año**: el actual si tiene actividades; si no, el último con datos. El último mes
  solo cuenta hasta la fecha del export y se marca como parcial.
- **Idioma de fechas**: el parser entiende meses en fr, en, es, pt, de, it y nl
  (Strava exporta el CSV en el idioma del atleta).

## Notas de despliegue

- **HTTPS / internet**: el servidor habla HTTP simple. Si lo expones, ponlo detrás
  de un *reverse proxy* (Caddy, nginx, Traefik) que termine TLS. Si añades HTTPS,
  considera marcar la cookie con `Secure` (`site/server.py`).
- **No hay autenticación**: cualquiera que abra la URL puede subir un ZIP. Si lo
  pones en internet, limita el acceso (lista de IPs, *basic auth* en el proxy) o
  reduce `MAX_SESSIONS` y `MAX_UPLOAD`.
- **Recursos**: un export de ~460 actividades (269 MB) tarda ~30 s en procesarse y
  usa ~2 MB de teselas. Con `MAX_CONCURRENT_JOBS=2` el pico de CPU es de dos
  procesos.
- **Red**: al procesar se descargan teselas de Esri y nada más. Si el servidor no
  tiene internet, usa `--no-tiles` en el pipeline (las rutas se dibujan igual, sin
  mapa base).
- **Volúmenes**: `sessions/` puede crecer hasta `MAX_SESSIONS` × (resultado +
  teselas). La limpieza de 24 h se encarga.

## Créditos y licencias

- **Mapa base**: [Esri World Dark Gray
  Base](https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer)
  — atribución requerida y visible en la app (*Esri, HERE, Garmin, © OpenStreetMap
  contributors*).
- **Fronteras**: [Natural Earth](https://www.naturalearthdata.com/) (dominio
  público), incluido en `tools/data/`.
- **Tipografías**: [Manrope](https://github.com/sharanda/manrope) y [Space
  Grotesk](https://github.com/floriankarsten/space-grotesk), ambas bajo *SIL Open
  Font License 1.1* (textos en `site/app/fonts/OFL-*.txt`).
- **Geocodificación**: [reverse_geocoder](https://github.com/thampiman/reverse-geocoder)
  (base de ciudades GeoNames, offline).
- **Lector FIT/GPX**: propio, sin dependencias (`tools/fitgpx.py`).
- **Datos del usuario**: los genera y los sube el propio usuario; el servidor no
  guarda nada más allá de la sesión de 24 h.

Código bajo licencia [MIT](LICENSE).
