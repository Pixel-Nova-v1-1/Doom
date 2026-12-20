# HAVEN REST API Reference

Base URL (local development): `http://127.0.0.1:8000`
Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`
ReDoc: `http://127.0.0.1:8000/redoc`

All responses are JSON (`application/json`). Error responses share a uniform envelope without stack traces:

```json
{
  "error": {
    "code": 409,
    "message": "Insufficient capacity at...",
    "request_id": "a1b2c3d4e5f6"
  }
}
```

## Authentication

Operator-protected mutations require an HMAC-SHA256 signed `HttpOnly`, `SameSite=Lax` cookie (`haven_session`) or `Authorization: Bearer <token>` issued by `/api/auth/login`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/session` | Public | Returns current session state (`authenticated`, `username`, `role`, `expires_at`). |
| `POST` | `/api/auth/login` | Public (rate limited: 10/min) | Validates `username` and `password` using PBKDF2-HMAC-SHA256 + constant-time comparison and sets session cookie. |
| `POST` | `/api/auth/logout` | Public | Clears the session cookie. |

## Operations & Dashboard

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Executes `SELECT 1` against SQLite and returns operational health status (`SIMULATION` mode). |
| `GET` | `/api/dashboard` | Public | Aggregated KPI summary, district occupancy breakdown, recent alerts, activity ledger, and shelter snapshot. |
| `GET` | `/api/alerts` | Public | Lists emergency alerts (optional `?severity=CRITICAL\|WARNING\|ADVISORY\|INFO`). |
| `PATCH` | `/api/alerts/{id}/acknowledge` | Operator | Marks an alert acknowledged and records an audit event. |
| `GET` | `/api/activity` | Public | Recent operational audit entries (`?limit=1..100`). |

## Shelters & Atomic Capacity

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/shelters` | Public | Lists shelters with `?search=`, `?availability=ALL\|AVAILABLE\|OPERATIONAL\|LIMITED\|FULL\|CLOSED\|STANDBY`, `?min_remaining=`. |
| `GET` | `/api/shelters/{id}` | Public | Returns details for a single shelter (e.g. `SHL-001`). |
| `POST` | `/api/shelters/{id}/register` | Public (rate limited: 30/min) | Atomically checks status + remaining capacity inside `BEGIN IMMEDIATE`, increments `occupied_capacity`, flips status (`LIMITED` ≥ 85%, `FULL` = 100%), creates a `displaced_registrations` row, and logs activity. |
| `PATCH` | `/api/shelters/{id}` | Operator | Manually updates `occupied_capacity` (bounds-checked `0..total_capacity`), `status`, and optional audit `notes`. |

## Geospatial Intelligence

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/incidents` | Public | Returns disaster-zone GeoJSON polygons (optional `?severity=` and `?status=`). All seeded records have `is_simulated: true`. |
| `GET` | `/api/safe-zones` | Public | Returns designated safe-zone perimeters (`TIER_1`, `TIER_2`, `STAGING`). |
| `GET` | `/api/population-overlays` | Public | Returns simulated displaced-population density circles. |

## Road-Based Evacuation Routing

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/routes` | Public | Returns recent calculated routes (`?limit=1..50`). |
| `POST` | `/api/routes/plan` | Public (rate limited: 20/min) | Queries OSRM for road-based driving route(s), audits every geometry against active hazard polygons using Shapely, attempts perpendicular avoidance detours if primary routes intersect hazards, and returns `NO_KNOWN_SIMULATED_HAZARDS` or `INTERSECTS_HAZARD`. If OSRM is unreachable, returns `status: "UNAVAILABLE"`, `fallback_mode: true`, and straight-line reference km clearly labeled as NOT a drivable route. |

## Displaced Population Registry

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/registrations` | Public (masked) / Operator (unmasked) | Lists displaced groups (optional `?status=` and `?shelter_id=`). Non-anonymous names are masked (e.g., `E. V.`) unless authenticated as an operator. |
| `POST` | `/api/registrations` | Public (rate limited: 30/min) | Same atomic shelter capacity reservation flow as `POST /api/shelters/{id}/register`. Supports anonymous intake (`anonymous: true`). |
| `PATCH` | `/api/registrations/{id}` | Operator | Updates group status (`PENDING`, `IN_TRANSIT`, `CHECKED_IN`, `RELOCATED`, `CANCELLED`) and optionally reassigns `shelter_id`, atomically releasing or reserving bed capacity as needed. |

## Operation Doomfall Scenarios

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/scenarios` | Public | Lists all 5 deterministic scenarios (`NORMAL`, `TSUNAMI`, `EARTHQUAKE`, `INFRASTRUCTURE`, `COMBINED`) and active flag. |
| `POST` | `/api/scenarios/{key}/activate` | Public (rate limited: 20/min) | Atomically swaps incidents, alerts, shelter overrides, rescue requests, routes, and resets resource inventory to the chosen scenario. |
| `POST` | `/api/scenarios/reset` | Public (rate limited: 20/min) | Restores baseline `INFRASTRUCTURE` scenario and full rescue inventory (`8` vehicles, `4` med teams, `3` boats, `24` personnel, `150` kits). |

## Smart 911 & Rescue Dispatch (Simulated)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/dispatch/overview` | Public | Returns rescue units, atomic pools, active requests, allocation history, and available counts. |
| `POST` | `/api/dispatch/requests` | Public (rate limited: 30/min) | Logs a simulated emergency request (anonymous supported). Marks `SHORTAGE` automatically when 0 recommended units remain. |
| `POST` | `/api/dispatch/requests/{id}/allocate` | Public (rate limited: 40/min) | Atomically reserves units, personnel, and supply kits (`BEGIN IMMEDIATE`); returns `409` on double allocation or pool shortage. |
| `POST` | `/api/dispatch/requests/{id}/complete` | Public (rate limited: 40/min) | Completes a request and atomically returns deployed units and personnel to available inventory (`?restore_kits=false`). |

## Simulated Evacuation Zones & Plans

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/zones` | Public | Lists six or more simulated Seattle-area evacuation zones and vulnerable populations. |
| `POST` | `/api/plans/{zone_id}/propose` | Public | Scores open shelters and reserves PENDING seats in vulnerable-first, then general-population waves. |
| `GET` | `/api/plans` | Public | Lists proposed, issued, and superseded evacuation plans, including route geometry and planned road flow. |
| `POST` | `/api/plans/{plan_id}/issue` | Operator / commander | Issues a proposed plan, changes pending waves to issued, and generates a simulated zone alert or field-team assignment. |

Plans use `PENDING` displaced registrations for reservation. Unchecked PENDING reservations expire after ETA plus a 15-minute grace period and release their seats. Proposal scoring is:

```text
0.35 * available_ratio
- 0.30 * route_risk
- 0.15 * normalized_eta
- 0.10 * projected_load
+ 0.10 * needs_match
```

## Deterministic Simulation Clock

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/sim` | Public | Returns simulation tick, threat level, auto-tick state, active scenario, and update time. |
| `POST` | `/api/sim/step` | Public | Advances one deterministic tick, grows simulated hazards, applies threat effects, expires reservations, and checks re-planning triggers. |
| `POST` | `/api/sim/threat` | Public | Sets threat level `1..5`. |
| `POST` | `/api/sim/auto` | Public | Enables or disables the auto-tick state flag. |
| `POST` | `/api/sim/reset` | Public | Resets simulation tick and threat state. |
| `GET` | `/api/sim/stream` or `/api/stream` | Public | Server-sent state snapshots every three seconds. |

## Roles and Gathering Check-In

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/login` | Public | Authenticates commander, shelter manager, field team, or citizen demo role. |
| `GET` | `/api/checkin/{point_id}` | Public | Returns simulated gathering-point headcount. |
| `POST` | `/api/checkin/{point_id}` | Public (rate limited) | Increments the simulated gathering-point headcount. |
| `GET` | `/api/checkin/{point_id}/estimate` | Public | Returns check-ins plus simulated scanner-derived crowd value and low/high range. |
| `POST` | `/api/checkin/{point_id}/surge` | Public | Adds simulated scanner detections and check-ins, raising an overflow alert when the threshold is crossed. |
| `POST` | `/api/field/report` | Field Team / Commander | Logs blocked-road, crowd, or verified-SOS information to the activity ledger. |
| `GET` | `/api/alerts/outbox` | Public | Lists unacknowledged alert-outbox entries, including crowd overflow suggestions. |

## SOS Triage and Settlement Ranking

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/dispatch/requests` | Public (rate limited) | Accepts injury, trapped, children, elderly, and source-trust fields and returns a ranked/merged request. |
| `GET` | `/api/dispatch/triage` | Public | Lists simulated SOS incidents ordered by urgency score and merged report count. |
| `POST` | `/api/dispatch/spam-burst` | Public (rate limited) | Creates approximately 1000 fake reports and collapses nearby reports into ranked incidents. |
| `GET` | `/api/shelters/settlement/ranking` | Public | Returns shelter rebuild suitability ranked from water, food, energy, hazard distance, expansion room, and connectivity. |

## Advisory Console (Assistant)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/assistant/query` | Public (rate limited: 40/min) | Deterministic rule-based query engine grounded in live SQLite shelter, hazard, and alert records. Explicitly returns `engine_mode: "RULE_BASED_LOCAL"` and enforces a medical-safety disclaimer refusing diagnosis/dosing. |
