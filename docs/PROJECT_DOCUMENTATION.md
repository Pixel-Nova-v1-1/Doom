# HAVEN Project Documentation

## 1. Executive Summary

HAVEN (**Humanitarian Assistance, Verification, Evacuation & Navigation Network**) is a full-stack crisis-intelligence and evacuation-coordination prototype for the Greater Seattle / Puget Sound region. It presents disaster zones, shelters, population estimates, evacuation routes, rescue requests, and operator actions in a map-first command interface.

The project is designed as an operational demonstration rather than a production emergency-management system. Its most important design rule is that **all disaster geography, affected populations, incident records, shelter records, and dispatch activity are either simulated or explicitly labeled**. Live map, terrain, and road data are used only for presentation and routing support.

### Primary objectives

- Visualize emergency conditions on a real 3D Seattle map.
- Coordinate shelter capacity and displaced-group registrations.
- Calculate and validate road evacuation routes against simulated hazard zones.
- Demonstrate scenario switching and reset behavior.
- Track simulated Smart 911 rescue requests and rescue resources.
- Separate public intake operations from authenticated operator actions.
- Provide transparent fallback behavior when external routing is unavailable.

### Core principles

1. **Simulation transparency:** Every simulated hazard and dispatch record is identified in the UI and API data model.
2. **Fail-safe routing:** A route crossing an active simulated hazard or configured exclusion buffer is never presented as a recommended route.
3. **Atomic capacity control:** Shelter and dispatch resources are reserved within database transactions.
4. **Public/private separation:** Public users can perform intake, while sensitive updates require operator authentication.
5. **Local determinism:** The advisory console is a rule-based SQLite query engine, not a generative AI service.

---

## 2. Product Scope

### Included capabilities

| Area | Capability |
| --- | --- |
| Command Center | Real-time dashboard, 3D map theater, shelter KPIs, alerts, activity, and scenario status |
| Crisis Intelligence | 3D incidents, safe zones, population density, building data, terrain, and layer controls |
| Evacuation Planner | OSRM candidate routes, hazard buffers, route rejection, detours, route steps, and unavailable-state handling |
| Shelter Network | Shelter search, occupancy status, filters, detail drawer, public registration, and operator overrides |
| Displaced Registry | Anonymous or named intake, public PII masking, reassignment, cancellation, and status lifecycle |
| Smart 911 | Simulated requests, unit and inventory allocation, shortage detection, completion, and resource release |
| Advisory Console | Rule-based answers grounded in live shelter, incident, and alert data |
| Operation Doomfall | Five deterministic disaster scenarios with scenario-specific hazards, alerts, shelters, and rescue state |

### Explicit exclusions

- No direct integration with real 911 dispatch systems.
- No real-time emergency-service verification or official incident feeds.
- No guarantee that OSRM road geometry is safe or currently accessible.
- No medical diagnosis, dosing advice, or clinical decision-making.
- No production identity platform, MFA, role hierarchy, or production incident-management workflow.

---

## 3. Technology Stack

### Frontend

- React 19
- TypeScript
- Vite 8
- React Router 7
- MapLibre GL JS 6
- Motion / `motion/react`
- Recharts
- Lucide React
- OpenFreeMap vector tiles
- AWS Open Data Terrarium terrain tiles

The frontend is a single-page application. [App.tsx](../frontend/src/App.tsx) owns global operational state and loads the dashboard, shelters, incidents, safe zones, population overlays, scenarios, dispatch overview, and operator session in parallel.

### Backend

- Python 3.12
- FastAPI
- Pydantic v2
- SQLAlchemy 2
- SQLite with WAL mode
- HTTPX
- Shapely

The backend is a REST API with strict request schemas, parameterized database operations, transaction-oriented services, environment configuration, and centralized JSON error responses.

### External providers

| Provider | Purpose | Configuration |
| --- | --- | --- |
| OpenFreeMap | Vector basemap and real building extrusions | Public keyless service |
| AWS Open Data | Terrarium elevation raster terrain | Public keyless service |
| OSRM public demo | Road route candidates | `HAVEN_OSRM_BASE_URL` |
| Google Fonts | Typography resources | Public CSS provider |

The public OSRM service is a best-effort development provider, not an emergency routing SLA.

---

## 4. System Architecture

```text
                         ┌──────────────────────┐
                         │ React / TypeScript   │
                         │ Browser Application  │
                         └──────────┬───────────┘
                                    │ REST / JSON
                                    ▼
                         ┌──────────────────────┐
                         │ FastAPI Application  │
                         │ Routers + Schemas    │
                         └──────────┬───────────┘
                  ┌─────────────────┼──────────────────┐
                  ▼                 ▼                  ▼
          Domain Services   Security Services   External OSRM
          ┌──────────────┐  ┌───────────────┐  ┌─────────────┐
          │ capacity     │  │ auth/session  │  │ road routes │
          │ routing      │  │ rate limiting │  └─────────────┘
          │ dispatch     │  │ PII masking   │
          │ scenarios    │  │ validation    │
          └──────┬───────┘  └───────────────┘
                 │
                 ▼
        ┌───────────────────┐
        │ SQLite  / SQLAlchemy │
        │ WAL + transactions   │
        └───────────────────┘
```

### Frontend architecture

- [App.tsx](../frontend/src/App.tsx) defines routes and application-level state.
- [AppShell.tsx](../frontend/src/components/AppShell.tsx) provides the topbar, navigation rail, scenario selector, alerts, session controls, and responsive shell.
- [client.ts](../frontend/src/api/client.ts) is the typed REST client and owns API error and timeout handling.
- [haven.ts](../frontend/src/types/haven.ts) defines shared frontend response and domain types.
- [MapLibre3DCanvas.tsx](../frontend/src/components/MapLibre3DCanvas.tsx) renders 3D terrain, buildings, hazards, shelters, safe zones, overlays, and interactive cards.
- Page components under [frontend/src/pages](../frontend/src/pages) implement each operational surface.

### Backend architecture

- [main.py](../backend/app/main.py) initializes FastAPI, middleware, CORS, security headers, exception handlers, and routers.
- [database.py](../backend/app/database.py) creates and upgrades the SQLite database.
- [models.py](../backend/app/models.py) contains SQLAlchemy models and database constraints.
- [schemas.py](../backend/app/schemas.py) contains strict Pydantic request and response models.
- [routers](../backend/app/routers) translate HTTP requests into domain operations.
- [services](../backend/app/services) implement capacity, routing, dispatch, scenario, serializing, and advisory behavior.
- [security.py](../backend/app/security.py) implements credentials, sessions, PII masking, neutralization, and in-process rate limiting.

---

## 5. Data Model

SQLite is the system of record. Core tables include:

| Table | Purpose |
| --- | --- |
| `app_state` | Singleton active scenario state |
| `shelters` | Shelter location, occupancy, capacity, facilities, and operational status |
| `disaster_incidents` | Simulated GeoJSON hazard polygons, severity, scenario, and routing buffer |
| `safe_zones` | Security-tier assembly and staging zones |
| `population_overlays` | Simulated displaced-density circles |
| `displaced_registrations` | Displaced groups and capacity-held lifecycle |
| `evacuation_routes` | Planned and saved road corridors |
| `emergency_alerts` | Operational advisories and acknowledgement state |
| `system_activity` | Append-oriented operational audit ledger |
| `resource_pools` | Personnel and supply-kit inventory |
| `rescue_units` | Vehicles, medical teams, and boats |
| `rescue_requests` | Simulated Smart 911 requests |
| `dispatch_allocations` | Immutable resource assignment and release history |

### Important state invariants

- A shelter's `occupied_capacity` cannot be negative or exceed `total_capacity`.
- Capacity reservation is performed inside `BEGIN IMMEDIATE`.
- A capacity-holding registration status is `PENDING`, `IN_TRANSIT`, or `CHECKED_IN`.
- Cancelled or relocated registrations release capacity according to their lifecycle transition.
- Rescue units and resource pools are reserved together in one dispatch transaction.
- Dispatch allocation records remain in the database after units and pools are released.
- Active or monitoring incidents are eligible for route validation.

---

## 6. Operation and User Workflows

### 6.1 Dashboard and scenario switching

The frontend loads scenario descriptors and current dashboard data. Selecting a scenario calls `POST /api/scenarios/{key}/activate`, then reloads all operational aggregates. Reset calls `POST /api/scenarios/reset`.

Scenario activation swaps:

- Active disaster incidents.
- Emergency alerts.
- Shelter scenario overrides.
- Rescue requests.
- Other scenario-dependent demo state.
- Rescue inventory baseline.

The five scenarios are `NORMAL`, `INFRASTRUCTURE`, `EARTHQUAKE`, `TSUNAMI`, and `COMBINED`.

### 6.2 Shelter registration

1. A public or operator user selects a shelter.
2. The backend validates group size, origin, and optional display name.
3. `BEGIN IMMEDIATE` acquires the SQLite write lock.
4. The shelter row is conditionally updated only if status and remaining capacity permit it.
5. A displaced registration is inserted.
6. The shelter status is derived as `OPERATIONAL`, `LIMITED`, or `FULL`.
7. Capacity, registration, and activity changes are committed together.

In concurrent use, a conditional update prevents overselling. A failed update rolls back and returns `409` or `404`.

### 6.3 Registration lifecycle

Operator-protected lifecycle updates can:

- Mark a group as pending, in transit, checked in, relocated, or cancelled.
- Reassign the group to another shelter.
- Reserve capacity when an inactive registration becomes active.
- Release capacity when a registration becomes inactive.
- Prevent reassignment if the target shelter lacks capacity.

Public registration responses mask non-anonymous names for unauthenticated callers.

### 6.4 Evacuation routing

The route planner:

1. Validates the destination shelter.
2. Loads active or monitoring incidents.
3. Requests direct and alternate road routes from OSRM.
4. Converts route and incident geometry to a local meter projection.
5. Buffers each hazard according to its configured meter value.
6. Rejects routes that intersect an active hazard buffer.
7. Attempts perpendicular or outer-ring detours when no direct route is clear.
8. Sorts valid routes by travel duration and distance.
9. Returns `NO_SAFE_ROUTE` when no valid candidate remains.
10. Stores only a recommended valid route in route history.

Successful route plans are cached for 20 minutes using origin coordinates, destination shelter ID, and an active-hazard content version. If the external OSRM request fails, HAVEN first serves a matching cached plan. Otherwise it retains the existing `UNAVAILABLE` response with a straight-line reference and no drivable-route claim.

Response states:

- `OK`: at least one clear route was found.
- `NO_SAFE_ROUTE`: candidates existed, but all were rejected.
- `UNAVAILABLE`: OSRM or route processing did not produce a usable road route.

`UNAVAILABLE` responses include straight-line distance only as a reference and explicitly identify it as not drivable.

### 6.5 Smart 911 dispatch

1. A user submits a simulated emergency request.
2. The service assigns a public reference and selects the scenario.
3. A shortage warning is added if no suitable recommended unit type is available.
4. Allocation atomically reserves units, personnel, and kits.
5. The request transitions to `DISPATCHED`.
6. Completing the request returns deployed units and personnel.
7. Kits are optionally restored.
8. Allocation history is retained with released status and timestamp.

No allocation endpoint should be able to reserve an unavailable unit or exceed a resource pool.

### 6.6 Whole-city evacuation planning

HAVEN can propose and issue evacuation plans for seven seeded simulated population zones. A proposal splits the population into vulnerable-first and general-population waves, selects three nearest open shelters, and scores each shelter using availability, route risk, ETA, projected load, and facility needs match.

Every placed wave reserves seats using the existing `BEGIN IMMEDIATE` shelter capacity service. The reservation is stored as a `PENDING` registration until ETA plus a 15-minute grace period. Expired or unissued reservations release their seats. A plan issue is operator-protected and creates a simulated evacuation alert or field-team assignment for unreachable communications zones.

### 6.7 Deterministic simulation adaptation

The simulation clock stores tick, threat level, and auto-tick state in SQLite. Advancing a tick deterministically grows simulated hazard polygons, applies threat-level effects, expires pending reservations, and checks whether shelter fullness or hazard/route intersections require re-planning.

When re-planning triggers, not-yet-departed waves are cancelled and their seats released. Existing plans are marked `SUPERSEDED`, replacement plans are proposed, and the reason is appended to the activity ledger. `/api/stream` and `/api/sim/stream` provide Server-Sent Events snapshots for live UI polling or stream consumers.

### 6.8 Role and field workflows

HAVEN supports four demo roles: commander, shelter manager, field team, and citizen. The login modal provides a role switcher and signed HMAC session cookies carry the role and optional shelter scope. Shelter managers may update only their configured shelter; commanders retain all mutation permissions; field teams may submit field reports; citizens can read public zone and check-in information.

The shelter manager, field team, public zone, and check-in pages use the existing single-origin frontend. Gathering-point check-ins are explicitly simulated and update a persisted point headcount.

### 6.9 Crowd estimation and alert outbox

Gathering points track check-ins and simulated scanner detections. The estimate is the maximum of check-ins and scanner detections divided by the configured detection rate, with low/high bounds at 85% and 115% of the estimate. When projected crowd exceeds 85% of gathering-point capacity, HAVEN creates a single unacknowledged simulated overflow alert and suggests routing the next arrivals to overflow capacity.

The command alert tab is presented as an **Alert Outbox**. The public check-in page shows crowd ranges and can simulate a surge.

### 6.10 SOS triage and settlement ranking

SOS submissions carry injury, trapped, children, elderly, and source-trust signals. HAVEN merges reports within 300 meters and 15 minutes into the highest-urgency representative incident and aggregates people and vulnerable counts. The spam-burst demo creates 1000 clearly labeled simulated reports and collapses them into ranked incidents.

Settlement ranking is calculated for every shelter using water access, food access, energy, distance from active hazards, expansion room, and communications connectivity. The result is labeled simulated and shown as a ranked rebuild list.

### 6.11 Advisory console

The assistant accepts a free-text query and searches for known topics, live shelters, incidents, and alerts. It labels every response:

- Engine: `RULE_BASED_LOCAL`
- Not a generative model
- Not for diagnosis or dosing

The engine should refuse or redirect medical, diagnostic, and treatment requests.

---

## 7. 3D Geospatial Presentation

The crisis map is built from:

- OpenFreeMap dark vector basemap.
- OpenFreeMap building geometry.
- `render_height` and `render_min_height` extrusions.
- AWS Terrain Terrarium DEM.
- Simulated hazard polygons.
- Scenario-specific visual treatments.
- Shelter, safe-zone, population-density, and rescue-request overlays.

Hazard representations vary by type:

| Hazard | Typical presentation |
| --- | --- |
| Tsunami | Water sheet, shoreline boundary, and animated wave bands |
| Earthquake | Building and polygon emphasis with structural-debris coloring |
| Wildfire | Ember-like perimeter and heat-oriented visual treatment |
| Infrastructure | Corridor and affected-area overlay |
| Combined | Multiple active incident visualizations together |

The frontend avoids `dangerouslySetInnerHTML`, `innerHTML`, and unsafe HTML interpolation. Map popups and SVG markers are created through DOM APIs with `textContent`.

---

## 8. API Overview

The complete endpoint reference is maintained in [API.md](API.md).

### Route groups

| Prefix | Responsibility |
| --- | --- |
| `/api/auth` | Operator login, logout, and session status |
| `/api/dashboard`, `/api/alerts`, `/api/activity` | Dashboard and alerts |
| `/api/shelters` | Shelter inventory and capacity operations |
| `/api/incidents`, `/api/safe-zones`, `/api/population-overlays` | Geospatial intelligence |
| `/api/routes` | Route history and hazard-aware planning |
| `/api/registrations` | Displaced-group lifecycle |
| `/api/scenarios` | Scenario activation and reset |
| `/api/dispatch` | Rescue requests and resource allocation |
| `/api/assistant` | Rule-based advisory queries |

### Error format

Application errors are returned as structured JSON:

```json
{
  "error": {
    "code": 409,
    "message": "Insufficient capacity.",
    "request_id": "a1b2c3d4e5f6"
  }
}
```

Validation errors are `422`; authentication failures are `401`; insufficient state or inventory is usually `409`; missing resources are `404`; and external route unavailability is represented in the route response rather than as a generic `500`.

---

## 9. Security Architecture

Detailed security analysis is available in [SECURITY.md](SECURITY.md).

### Implemented controls

- Strict Pydantic `extra="forbid"` request schemas.
- Parameterized SQLAlchemy queries.
- SQLite constraints for capacity, status, and allocation invariants.
- HMAC-SHA256 signed operator sessions.
- PBKDF2-HMAC-SHA256 password derivation with 210,000 iterations.
- Constant-time credential and session comparisons.
- `HttpOnly` and `SameSite=Lax` session cookies.
- Operator authorization on protected mutations.
- Public PII masking for named displaced registrations.
- Content-neutralized display text.
- Strict CORS allowlisting.
- API security and request-ID headers.
- Centralized stack-trace suppression.
- In-process sliding-window rate limits.
- HTTPS-only OSRM configuration with redirect disabling.
- Client and server coordinate bounds.
- DOM-based frontend rendering without HTML injection.

### Operator authentication

In development, an ephemeral operator password is generated when `HAVEN_OPERATOR_PASSWORD` is absent. The password is printed to backend stderr.

In production, startup is fail-closed unless all of the following are explicitly configured:

- `HAVEN_SESSION_SECRET` of at least 32 characters.
- `HAVEN_OPERATOR_PASSWORD` of at least 12 characters.
- Explicit `HAVEN_CORS_ORIGINS`, with no wildcard origin.

---

## 10. Configuration

Configuration is environment-driven and loaded from `backend/.env`.

| Variable | Purpose | Default / behavior |
| --- | --- | --- |
| `HAVEN_ENV` | Environment mode | `development` |
| `HAVEN_DB_PATH` | SQLite file path | `backend/haven.db` |
| `HAVEN_CORS_ORIGINS` | Allowed frontend origins | Localhost ports in development |
| `HAVEN_SESSION_SECRET` | Session HMAC signing secret | Random in development |
| `HAVEN_SESSION_TTL_SECONDS` | Session lifetime | 7200 seconds |
| `HAVEN_COOKIE_SECURE` | Secure session cookie flag | True in production |
| `HAVEN_OPERATOR_USER` | Operator username | `commander` |
| `HAVEN_OPERATOR_PASSWORD` | Operator password | Ephemeral in development |
| `HAVEN_OSRM_BASE_URL` | OSRM HTTPS base URL | `https://router.project-osrm.org` |
| `HAVEN_OSRM_TIMEOUT_SECONDS` | OSRM timeout | 8 seconds |
| `HAVEN_LLM_PROVIDER` | Advisory provider setting | `none`; current mode remains rule-based |
| `VITE_API_BASE_URL` | Frontend API origin | `http://127.0.0.1:8000` |
| `VITE_APP_MODE` | Optional frontend label | Environment-specific |

`HAVEN_LLM_PROVIDER`, API key, and model fields are configuration placeholders. The implementation does not treat them as proof that an external LLM is active.

---

## 11. Local Setup

### Single-origin deployment

Run `.\start.ps1` from the repository root to build the frontend and start FastAPI on port 8000. In packaged deployments, FastAPI serves the React build from the same origin, while `/api/*` routes remain JSON API endpoints.

A Docker image is provided by `Dockerfile`, and `render.yaml` defines a Docker-based Render web service. The container honors the `PORT` environment variable.

### Prerequisites

- Python 3.12 or later
- Node.js 20 or later
- npm
- Internet access for map, terrain, font, and OSRM resources

### Backend

```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Optional environment file:

```powershell
Copy-Item .env.example .env
```

API documentation is available at:

- Swagger UI: `http://127.0.0.1:8000/docs`
- ReDoc: `http://127.0.0.1:8000/redoc`

### Frontend

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

Open `http://127.0.0.1:5173`.

### Production-like build

```powershell
cd frontend
npm run build
```

The frontend build bundles the MapLibre GL worker so it can run outside the development server.

---

## 12. Test Strategy

### Backend

The focused API suite is [test_api.py](../backend/tests/test_api.py). It covers:

- Health, headers, and dashboard aggregates.
- SQL injection and strict input validation.
- Mass-assignment rejection.
- Operator authentication.
- Public PII masking.
- Full-shelter rejection.
- Concurrent shelter registration races.
- Registration lifecycle capacity release and restoration.
- Hazard-aware routing and OSRM fallback behavior.
- Rule-based advisory behavior and medical boundaries.
- Production configuration fail-closed behavior.
- Stored XSS payload and JSON response handling.
- Scenario activation and reset.
- Smart 911 double-allocation races and resource release.

Run it with:

```powershell
cd backend
pytest -v
```

Run focused static checks:

```powershell
ruff check app tests
bandit -r app -ll
pip-audit -r requirements.txt
```

### Frontend

Run:

```powershell
cd frontend
npm run build
npm run lint
npm audit --audit-level=low
```

`npm run build` combines TypeScript build checks and the Vite production build.

---

## 13. Operation Doomfall Demo

The repository README documents a repeatable 14-step demo. It should be run with the backend and frontend both active.

The key demonstration sequence is:

1. Open the Command Center.
2. Explore 3D terrain and buildings.
3. Activate a disaster scenario.
4. Inspect hazard and shelter layers.
5. Demonstrate a blocked tsunami route.
6. Demonstrate a valid hazard-aware detour.
7. Register a displaced group.
8. Inspect Smart 911 requests.
9. Allocate rescue resources.
10. Verify inventory decrements.
11. Complete an operation and release resources.
12. Reset the scenario to the baseline.

All disaster geography and Smart 911 actions are demonstration behavior and must not be presented as real emergency coordination.

---

## 14. Deployment Considerations

A prototype deployment should use:

- A reverse proxy for TLS termination.
- Environment variables injected through a secrets manager.
- A persistent SQLite volume or migration to a supported production database.
- Redis or another shared store for rate limiting.
- Static CSP headers for Vite production assets.
- Explicit CSRF origin and token controls for cookie-authenticated mutations.
- A self-hosted OSRM, Valhalla, or equivalent routing service.
- Monitoring for route-provider latency and database lock contention.
- Separate operator identities and role-based authorization.

SQLite remains suitable for the local demo and limited single-process deployments. It is not a drop-in production datastore for a high-concurrency multi-region emergency operation.

---

## 15. Known Limitations

1. The rate limiter is in-memory and process-local.
2. Authentication supports one environment-configured operator account.
3. Cookie authentication still needs stronger production CSRF controls.
4. The public registration portal is intentionally open and only rate-limited.
5. OSRM is a public best-effort provider.
6. Map data and external providers can change or become unavailable.
7. SQLite concurrency is tested for a prototype workload but is not distributed transaction infrastructure.
8. Hazard polygons are deterministic simulation content, not official danger areas.
9. The advisory engine is keyword/rule-based and has limited natural-language understanding.
10. No production privacy governance, retention policy, export audit, or evidence chain is implemented.

These limitations are intentional prototype boundaries and should be documented in demonstrations and integrations.

---

## 16. Recommended Future Roadmap

### Near term

- Add structured API and frontend component tests.
- Replace public OSRM with an operationally managed routing provider.
- Add Redis-backed rate limiting.
- Add explicit CSRF protection.
- Add a production database migration strategy.
- Improve route explanations and detour confidence reporting.

### Medium term

- Introduce multi-role operators and MFA.
- Add official incident-feed adapters with provenance and freshness metadata.
- Add audit exports and immutable event history.
- Add privacy retention and anonymous-id governance.
- Add offline basemap and route caching.
- Integrate monitoring and alerting.

### Operational deployment

- Separate public, shelter, and dispatch services if throughput grows.
- Add geospatial index support or a spatial database.
- Implement data reconciliation and source-quality indicators.
- Establish service-level agreements for every external data provider.
- Obtain appropriate legal, privacy, accessibility, and emergency-management review.

---

## 17. Repository Map

```text
Doom/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── models.py
│   │   ├── schemas.py
│   │   ├── security.py
│   │   ├── routers/
│   │   └── services/
│   ├── tests/
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── api/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── styles/
│   │   └── types/
│   ├── public/
│   └── package.json
├── docs/
│   ├── API.md
│   ├── SECURITY.md
│   └── PROJECT_DOCUMENTATION.md
└── README.md
```

---

## 18. Final Statement of Scope

HAVEN demonstrates how a map-first crisis interface, strict API, transactional capacity control, hazard-aware routing, and scenario-driven dispatch state can fit together in a compact full-stack prototype.

It is a simulation and research/hackathon platform. It must not be used to make real-world life-safety, medical, routing, shelter, or emergency-dispatch decisions without independent validation and integration with authoritative systems.
