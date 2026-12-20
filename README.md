# HAVEN — Humanitarian Assistance, Verification, Evacuation & Navigation Network

> *"When civilization falls, finding safety becomes our greatest technology."*

HAVEN is a full-stack emergency intelligence, shelter coordination, and **3D geospatial evacuation command platform** built for **Mission 01: Survival, Shelter & Evacuation**. It combines real Greater Seattle / Puget Sound geography (**MapLibre GL JS**, **OpenFreeMap** vector tiles with 3D extruded buildings, **AWS Open Data Terrarium** DEM terrain relief, and live **OSRM** road routing) with clearly labeled **simulated** disaster containment prisms, shelter capacities, alerts, and displaced-group records.

---

## Architecture

- **Frontend (`frontend/`)**:
  - React 19, TypeScript, Vite 8, React Router, **MapLibre GL JS v6**, **Motion** (`motion/react` with `<MotionConfig reducedMotion="user">`), Recharts, Lucide icons.
  - Design system ("The Citadel Theater"): slim precision icon rail + razor 48px telemetry topbar, obsidian (`#080B0A`), deep forest (`#071C16`), signature emerald (`#063D2E`), metallic silver (`#A8B0AD`), antique gold (`#B69A62`), emergency red (`#C83D3D`), and warning amber (`#D5A342`) with `Cormorant Garamond`, `IBM Plex Sans`, and `IBM Plex Mono` (`tabular-nums`).
  - Zero `dangerouslySetInnerHTML` or `innerHTML`; MapLibre popups and custom hexagonal markers are built strictly with DOM nodes (`document.createElement` / `document.createElementNS` / `textContent`).
- **Backend (`backend/`)**:
  - Python 3.12, FastAPI, Pydantic v2 (`extra="forbid"`), SQLAlchemy 2.x, SQLite (WAL mode, `foreign_keys=ON`, `CHECK` constraints, `BEGIN IMMEDIATE` atomic capacity locking), `httpx` (OSRM road router), and `shapely` (exact polygon-intersection geometry audits).
- **Documentation**:
  - [Detailed Project Documentation](docs/PROJECT_DOCUMENTATION.md)
  - [API Reference](docs/API.md)
  - [Security Architecture & Review](docs/SECURITY.md)

### Modules

1. **Command Center (`/`)** — Map-first asymmetric 3D theater with extruded Seattle buildings, AWS terrain relief, 3D translucent hazard prisms, smoked-obsidian bottom 5-metric telemetry bar, and tabbed right intelligence feed (`Alerts`, `Capacity` district chart, `Activity` ledger).
2. **Crisis Intelligence (`/map`)** — Full-screen 3D MapLibre atlas with floating search & layer dock (`Hazard Prisms`, `Emergency Shelters`, `Safe Zones`, `Displaced Density`), Quick Sector Focus (all 5 hazards sorted by severity), `2D / 3D` camera toggle, terrain & building toggles, zoom, rotate, reset, fullscreen, legend, and click-to-inspect hazard/shelter cards (including computed approximate area in `km²`).
3. **Evacuation Planner (`/evacuation`)** — Full-height split workbench with live OSRM road routing, click-on-3D-map origin placement, Shapely hazard-polygon intersection audits, perpendicular avoidance detours, animated dashed route progression (paused automatically under `prefers-reduced-motion`), multi-leg detour step cleanup, and honest unavailability fallback reporting.
4. **Shelter Network (`/shelters`)** — Inline reconciled summary strip, search & availability filters, keyboard-accessible table rows, animated `motion` slide-over detail drawer, atomic group registration, and operator-protected occupancy overrides.
5. **Displaced Registry (`/populations`)** — Minimal-data intake with anonymous reference codes (`HVN-XXXX`), public PII masking (`E. V.`) while unauthenticated, and operator status updates that atomically release/reserve shelter capacity.
6. **Advisory Console (`/assistant`)** — Classified terminal console grounded in live SQLite queries. Explicitly labeled `RULE_BASED_LOCAL` (never misrepresented as a generative AI model) with a strict medical-safety boundary.

---

## 3D Geospatial Data Providers (Free, Zero API Keys)

- **Vector Tiles & Buildings:** OpenFreeMap Dark style (`https://tiles.openfreemap.org/styles/dark`) + OpenFreeMap Planet (`openmaptiles` `building` layer using real `render_height` and `render_min_height`).
- **Elevation / Terrain DEM:** AWS Open Data Terrain Tiles (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, `encoding: "terrarium"`). If elevation tiles fail to load, HAVEN gracefully disables terrain relief while preserving 3D building extrusions and camera perspective.
- **Road Routing:** Public OSRM endpoint (`https://router.project-osrm.org`, configurable via `HAVEN_OSRM_BASE_URL` on the backend). Best-effort demo service; clearing simulated hazard polygons does **not** guarantee real-world safety.

---

## Local Setup & Run Instructions

### Single-origin demo start

From the repository root on Windows PowerShell:

```powershell
.\start.ps1
```

The script builds the React application and starts FastAPI on `http://127.0.0.1:8000`. FastAPI serves both the API and the built frontend, so production-style local access uses only one origin.

With Docker:

```bash
docker build -t haven-command .
docker run --rm -p 8000:8000 \
  -e HAVEN_ENV=development \
  -e HAVEN_OPERATOR_USER=commander \
  -e HAVEN_OPERATOR_PASSWORD='change-me-demo-password' \
  -e HAVEN_SESSION_SECRET='replace-with-at-least-32-random-characters' \
  haven-command
```

For demo deployment, `render.yaml` provides a Docker service definition. Set `HAVEN_CORS_ORIGINS` to the final public HTTPS origin before production use.

### Prerequisites

- Python **3.12+** (tested on Python 3.12.0)
- Node.js **20+** and npm (tested on Node v24.22.3 / npm 11.19.1)

### 1. Backend (FastAPI + SQLite)

```bash
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1   # Windows PowerShell (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
# Optional dev/security tools:
pip install -r requirements-dev.txt
cp .env.example .env         # optional in development
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

- In `HAVEN_ENV=development`, leaving `HAVEN_OPERATOR_PASSWORD` blank generates a random ephemeral passcode printed to backend stderr on startup.
- In `HAVEN_ENV=production`, `HAVEN_SESSION_SECRET` (≥32 chars), `HAVEN_OPERATOR_PASSWORD` (≥12 chars), and explicit `HAVEN_CORS_ORIGINS` are mandatory (fail-closed).

### Demo operator account

- Development environment variable: `HAVEN_OPERATOR_USER=commander`
- Development environment variable: `HAVEN_OPERATOR_PASSWORD=<your demo password>`
- If `HAVEN_OPERATOR_PASSWORD` is left blank in development, HAVEN prints a generated one-time passcode to backend stderr.
- Production and deployment environments must set a strong password explicitly. Never put a real production operator password in frontend code or repository files.

### Phase 4 demo role accounts

| Role | Username | Password source |
| --- | --- | --- |
| Commander | `HAVEN_OPERATOR_USER` (default `commander`) | `HAVEN_OPERATOR_PASSWORD` |
| Shelter Manager | `HAVEN_SHELTER_USER` (default `shelter_mgr`) | `HAVEN_SHELTER_PASSWORD` |
| Field Team | `HAVEN_FIELD_USER` (default `field_team`) | `HAVEN_FIELD_PASSWORD` |
| Citizen | `citizen` | `HAVEN_CITIZEN_PASSWORD` |

In development, blank role passwords generate separate random passcodes and are printed to backend stderr. Use the login modal's role switcher for demos.

### 2. Frontend (React + Vite 8 + MapLibre GL JS v6)

```bash
cd frontend
npm install
cp .env.example .env         # optional; defaults to http://127.0.0.1:8000
npm run dev
```

Open `http://127.0.0.1:5173`.

> **Vite 8 + MapLibre GL v6 Note:** `frontend/vite.config.ts` excludes `maplibre-gl` from `optimizeDeps` and `MapLibre3DCanvas.tsx` wires `maplibre-gl/dist/maplibre-gl-worker.mjs?url` via `maplibregl.setWorkerUrl(...)` so the standalone worker loads cleanly in both dev server and production builds (`dist/assets/maplibre-gl-worker-*.mjs`).

---

## Operation Doomfall — Repeatable 14-Step Demo Flow

1. Open **HAVEN** at `http://127.0.0.1:5173` (Command Center).
2. Explore the 3D Seattle skyline (drag/rotate/pitch, toggle `2D / 3D`, click any extruded building to inspect height and hazard containment).
3. Switch the topbar scenario selector to **Tsunami / Flood Emergency**.
4. Inspect the translucent azure water inundation sheet, cyan shoreline boundary, and clipped animated wavefront bands over Elliott Bay / Waterfront / Lower Duwamish (`37,300` est. affected, `2` Smart 911 calls).
5. Open **Evacuation Planner** (`/evacuation`) and select origin **Alaskan Way Pier 56 (Tsunami Zone)** → **SHL-001** to demonstrate strict **`NO SAFE ROUTE`** blocking (all crossing paths marked `REJECTED`, never recommended).
6. Switch origin to **Stadium District / SODO Edge** → **SHL-007 (West Seattle Ridge Shelter)** and click **Plan Hazard-Aware Route**.
7. Review the **4 rejected unsafe routes** crossing `SIM-TSU-01` / `SIM-TSU-02` (with 120m water buffers and exact overlap km).
8. Inspect the recommended **`VALID · CLEAR`** road detour (emerald animated route clearing the flooded Duwamish estuary via Georgetown / 1st Ave S Bridge).
9. Open **Shelter Network** (`/shelters`), pick an open facility (e.g. `SHL-008` or `SHL-003`).
10. Register an anonymous displaced group and verify atomic remaining-capacity decrement.
11. Open **Smart 911 Dispatch** (`/dispatch`) and inspect or submit a **Water Rescue** request (explicitly labeled *Simulated — Not Real 911*).
12. Click **Allocate** on `SOS-T101`, select **`BOT-01`**, set **`4` personnel** and **`6` supply kits**, and click **Dispatch Selected Resources**.
13. Verify live inventory decrement (`2/3` boats, `20/24` personnel, `144/150` kits) and `BOT-01` marked `DEPLOYED`.
14. Click **Complete & Release** to return `BOT-01` and personnel to the available pool, or click **Reset scenario** in the top bar to restore the pristine demo baseline (`8/8` vehicles, `4/4` medical teams, `3/3` boats, `24/24` personnel, `150/150` kits).

---

## Testing & Verification Summary

- **Backend:**
  - `pytest -v`: **14/14 passed** (security headers, SQLi, `extra="forbid"`, `401` auth enforcement, PII masking, `409` full shelter, 8-thread concurrent shelter capacity race, strict hazard-aware `VALID_CLEAR` vs `REJECTED_HAZARD` & `NO_SAFE_ROUTE`, all 5 Doomfall scenarios & reset, 6-thread Smart 911 boat double-allocation race & release + `SHORTAGE` warning, fail-closed prod config, medical boundary, XSS storage/JSON header).
  - `ruff check app tests`: **All checks passed**.
  - `bandit -r app -ll`: **Exit 0** (0 medium/high issues).
- **Frontend:**
  - `tsc -b && vite build`: clean production build with standalone MapLibre worker emitted into `dist/assets/`.
  - `oxlint`: **0 warnings, 0 errors**.
  - `npm audit --audit-level=low`: **0 vulnerabilities**.
- **Live Browser Verification (Operation Doomfall):**
  - Verified Tsunami inundation + wave bands, Earthquake real OSM 3D extruded buildings colored **crimson / orange / amber / emerald** inside `SIM-EQK-01` at `Z15.8`, Wildfire glowing ember perimeters (`SIM-FIR-01`, `SIM-FIR-02`), Combined Disaster rendering all 5 hazards together, live OSRM `NO_SAFE_ROUTE` (`Alaskan Way -> SHL-001`, 5 rejected) & `VALID · CLEAR` detour (`Stadium -> SHL-007`, 21.77 km clear detour, 4 rejected), Smart 911 `BOT-01` allocation/release/reset, zero console errors, and clean banner clearing on reset.
- **Security review & honest limitations:** See [docs/SECURITY.md](docs/SECURITY.md).
