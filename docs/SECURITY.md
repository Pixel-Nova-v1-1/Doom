# HAVEN Security Architecture & Review Summary

## Controls Implemented

### Backend Hardening
- **Fail-closed configuration (`backend/app/config.py`)**:
  - In `HAVEN_ENV=production`, startup fails closed if `HAVEN_SESSION_SECRET` (< 32 chars), `HAVEN_OPERATOR_PASSWORD` (< 12 chars), or explicit `HAVEN_CORS_ORIGINS` are missing or use wildcard `*`.
  - In development, missing secrets generate cryptographically random ephemeral values (`secrets.token_bytes` / `secrets.token_urlsafe`); no weak hardcoded fallback secrets exist in source code.
- **Input validation & mass-assignment protection (`backend/app/schemas.py`)**:
  - All request models inherit `StrictBase` (`extra="forbid"`, `str_strip_whitespace=True`).
  - Numeric bounds (`group_size` 1..50, finite WGS-84 coordinates rejecting `NaN`/`Inf`), regex-validated shelter IDs (`^SHL-[0-9]{3,6}$`), and literal enum validation on all query/body statuses.
- **SQL injection prevention**:
  - All database reads/writes use SQLAlchemy 2.x parameterized queries; no string-concatenated SQL exists anywhere.
  - Tested explicitly against `' OR 1=1 --; DROP TABLE shelters; --`.
- **Race-free shelter capacity enforcement (`backend/app/services/capacity.py`)**:
  - SQLite runs in WAL mode with `PRAGMA foreign_keys = ON`, `busy_timeout = 5000`, and table-level `CHECK` constraints (`occupied_capacity >= 0 AND occupied_capacity <= total_capacity`).
  - Reservations run inside `BEGIN IMMEDIATE` with a conditional atomic `UPDATE ... WHERE (occupied_capacity + :n) <= total_capacity`.
  - Verified under 8 concurrent threads targeting 5 remaining beds: exactly 2 groups of 2 succeeded (`201`) and 6 received `409 Conflict`, leaving 1 remaining spot.
- **Authentication, authorization & privacy (`backend/app/security.py`)**:
  - Operator passwords derived via salted PBKDF2-HMAC-SHA256 (210,000 iterations) and compared with `hmac.compare_digest`.
  - Sessions use HMAC-SHA256 signed tokens stored in `HttpOnly`, `SameSite=Lax` cookies (`Secure=true` in production).
  - Protected endpoints (`PATCH /api/shelters/{id}`, `PATCH /api/registrations/{id}`, `PATCH /api/alerts/{id}/acknowledge`) return `401` without valid operator auth.
  - Public `GET /api/registrations` masks non-anonymous contact names (`E. V.`) while unauthenticated, and supports full anonymous registration (`HVN-XXXX`).
- **Response hardening & error handling (`backend/app/main.py`)**:
  - Strict CORS allowlist (no wildcard `*` with credentials).
  - Security headers on all responses: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Request-ID`, and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` on JSON API responses.
  - Centralized exception handlers suppress stack traces and return correlation IDs.
- **SSRF & external routing safety (`backend/app/services/routing.py`)**:
  - OSRM base URL is validated at startup as HTTPS from environment config (never user-supplied), redirects are disabled (`follow_redirects=False`), and requests enforce explicit timeouts.
- **Rate limiting**:
  - Thread-safe sliding-window rate limiter guards login (10/min), registration (30/min), route planning (20/min), and advisory queries (40/min).

### Frontend Hardening
- **XSS prevention**: Zero uses of `dangerouslySetInnerHTML`, `eval`, or `innerHTML` interpolation. MapLibre GL popups and custom SVG hexagonal markers are constructed exclusively with `document.createElement`, `document.createElementNS`, and `textContent`.
- **No secrets in frontend**: Only public `VITE_API_BASE_URL` and `VITE_APP_MODE` are read on the client. Operator login never ships default credentials in frontend code.
- **Map & font providers**: MapLibre uses keyless public OpenFreeMap vector tiles, AWS Open Data Terrarium elevation tiles, and Google Fonts CSS; zero untrusted third-party scripts or secret tokens.
- **Dependency hygiene**: Removed unused `leaflet` / `@types/leaflet` after migrating to `maplibre-gl` v6 and `motion`; `npm audit --audit-level=low` reports **0 vulnerabilities**.

## Automated Scan Results

| Tool | Scope | Result |
| --- | --- | --- |
| `pytest` | `backend/tests/test_api.py` | 12/12 passed (auth, SQLi, mass assignment, race condition, lifecycle, hazard audit, OSRM fallback, fail-closed config, medical boundary, XSS storage/JSON header). |
| `bandit -r app -ll` | `backend/app` | Exit code 0 — 0 medium/high severity findings. |
| `pip-audit -r requirements.txt` | Backend dependencies | No known vulnerabilities found. |
| `npm audit --audit-level=low` | Frontend dependencies | 0 vulnerabilities found. |
| `oxlint` | `frontend/src` | 0 warnings, 0 errors. |
| `ruff` | `backend/app` & `tests` | Configured in `backend/pyproject.toml`; style findings cleaned. |

*Note: Semgrep CLI was not installed in this environment, so Semgrep scanning did not run. Passing these checks does not guarantee zero vulnerabilities.*

## Known Limitations & Unresolved Risks (Documented Honestly)

1. **Prototype rate limiter is in-memory and per-process**: Under multi-worker deployment or behind a reverse proxy, replace with Redis-backed limiting and handle trusted `X-Forwarded-For` carefully.
2. **Single-operator credential model**: Prototype uses a single env-configured operator account without MFA, RBAC tiers, or password reset flows.
3. **CSRF hardening for production**: Cookie-authenticated mutations rely on `SameSite=Lax`, strict CORS allowlist, and JSON `Content-Type`; production deployment should add explicit double-submit CSRF tokens and origin-header verification.
4. **No HTTP CSP header on static Vite dev server**: Production static hosting (Nginx/CDN) should serve strict CSP headers allowing self, OpenStreetMap tile hosts, Google Fonts, and the API origin.
5. **Public registration abuse**: `POST /api/registrations` and `POST /api/shelters/{id}/register` are intentionally open for the hackathon intake workflow and protected only by rate limiting and capacity bounds; production civil deployments should add CAPTCHA/SMS verification or coordinator-only intake gating.
6. **External OSRM public demo server**: `router.project-osrm.org` is rate-limited and best-effort (not an SLA-backed emergency routing service); self-host OSRM/Valhalla for operational use.
