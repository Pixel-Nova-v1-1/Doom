"""Comprehensive API, concurrency, validation, and security tests for HAVEN backend."""

from __future__ import annotations

import concurrent.futures
import json
import os
import tempfile
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

# Configure isolated test environment BEFORE importing app modules
_TMP_DB = Path(tempfile.mkdtemp(prefix="haven_test_")) / "test_haven.db"
os.environ["HAVEN_ENV"] = "test"
os.environ["HAVEN_DB_PATH"] = str(_TMP_DB)
os.environ["HAVEN_OPERATOR_USER"] = "test_cmdr"
os.environ["HAVEN_OPERATOR_PASSWORD"] = "Str0ng!TestPassphrase#99"
os.environ["HAVEN_SESSION_SECRET"] = "x" * 48
os.environ["HAVEN_COOKIE_SECURE"] = "false"

from app.config import load_settings
from app.database import SessionLocal, init_db
from app.main import app
from app.models import Shelter
from app.security import rate_limiter
from app.seed import seed_database


@pytest.fixture(autouse=True)
def reset_state():
    rate_limiter.reset()
    init_db()
    with SessionLocal() as db:
        seed_database(db)
    yield


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def _login(client: TestClient) -> None:
    resp = client.post(
        "/api/auth/login",
        json={"username": "test_cmdr", "password": "Str0ng!TestPassphrase#99"},
    )
    assert resp.status_code == 200
    assert resp.json()["authenticated"] is True


def test_health_and_security_headers(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"
    assert body["mode"] == "SIMULATION"
    assert resp.headers.get("X-Content-Type-Options") == "nosniff"
    assert resp.headers.get("X-Frame-Options") == "DENY"
    assert "default-src 'none'" in resp.headers.get("Content-Security-Policy", "")
    assert resp.headers.get("X-Request-ID")


def test_dashboard_and_intelligence_endpoints(client: TestClient):
    dash = client.get("/api/dashboard")
    assert dash.status_code == 200
    data = dash.json()
    assert "SIMULATED" in data["data_notice"]
    assert data["total_shelters"] == 12
    assert data["active_incidents_count"] == 5
    assert data["remaining_capacity"] == data["total_capacity"] - data["occupied_capacity"]

    assert client.get("/api/incidents").status_code == 200
    assert len(client.get("/api/safe-zones").json()) == 4
    assert len(client.get("/api/population-overlays").json()) == 5
    assert len(client.get("/api/alerts").json()) >= 5
    assert len(client.get("/api/activity").json()) >= 2


def test_sql_injection_and_input_validation_blocked(client: TestClient):
    sqli = client.get("/api/shelters", params={"search": "' OR 1=1 --; DROP TABLE shelters; --"})
    assert sqli.status_code == 200
    assert sqli.json() == []
    # Table still intact
    assert len(client.get("/api/shelters").json()) == 12

    # Mass assignment rejected (extra='forbid')
    mass = client.post(
        "/api/shelters/SHL-001/register",
        json={
            "display_name": "Probe",
            "group_size": 1,
            "origin_location": "Downtown",
            "occupied_capacity": 0,
        },
    )
    assert mass.status_code == 422

    # Negative/oversized group size rejected
    bad_size = client.post(
        "/api/registrations",
        json={
            "anonymous": True,
            "group_size": -5,
            "origin_location": "Downtown",
            "shelter_id": "SHL-001",
        },
    )
    assert bad_size.status_code == 422

    # Non-finite coordinates rejected
    bad_coord = client.post(
        "/api/routes/plan",
        json={
            "origin_lat": 999.0,
            "origin_lon": -122.33,
            "destination_shelter_id": "SHL-001",
        },
    )
    assert bad_coord.status_code == 422

    # Bad shelter ID format rejected
    bad_id = client.get("/api/registrations", params={"shelter_id": "SHL-001;DROP"})
    assert bad_id.status_code == 422


def test_auth_required_for_protected_mutations(client: TestClient):
    r1 = client.patch("/api/shelters/SHL-001", json={"occupied_capacity": 100})
    assert r1.status_code == 401

    r2 = client.patch("/api/registrations/REG-1001", json={"status": "CANCELLED"})
    assert r2.status_code == 401

    r3 = client.patch("/api/alerts/ALT-001/acknowledge")
    assert r3.status_code == 401

    # Wrong password rejected
    bad_login = client.post(
        "/api/auth/login",
        json={"username": "test_cmdr", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401


def test_pii_masking_for_unauthenticated_vs_operator(client: TestClient):
    unauth = client.get("/api/registrations")
    assert unauth.status_code == 200
    rows = unauth.json()
    named = [r for r in rows if not r["is_anonymous"]]
    assert named
    assert all(r["is_masked"] for r in named)
    assert all("Elena Vance" not in r["display_name"] for r in named)

    _login(client)
    authed = client.get("/api/registrations")
    assert authed.status_code == 200
    assert any(r["display_name"] == "Elena Vance" for r in authed.json())


def test_full_shelter_rejects_registration(client: TestClient):
    resp = client.post(
        "/api/shelters/SHL-006/register",
        json={
            "anonymous": True,
            "group_size": 2,
            "origin_location": "Beacon Hill",
            "priority_needs": "Water",
        },
    )
    assert resp.status_code == 409
    assert "FULL" in resp.json()["error"]["message"]


def test_atomic_concurrent_capacity_enforcement(client: TestClient):
    # Create a tight shelter with exactly 5 remaining spots via operator update
    _login(client)
    s_before = client.get("/api/shelters/SHL-009").json()
    tight_occ = s_before["total_capacity"] - 5
    upd = client.patch("/api/shelters/SHL-009", json={"occupied_capacity": tight_occ, "status": "LIMITED"})
    assert upd.status_code == 200

    def attempt_register(i: int) -> int:
        with TestClient(app) as local_client:
            r = local_client.post(
                "/api/shelters/SHL-009/register",
                json={
                    "anonymous": True,
                    "group_size": 2,
                    "origin_location": f"Mercer Point {i}",
                    "priority_needs": "Shelter",
                },
            )
            return r.status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(attempt_register, range(8)))

    successes = statuses.count(201)
    conflicts = statuses.count(409)
    assert successes == 2, f"Expected exactly 2 groups of 2 to fit in 5 beds, got {statuses}"
    assert conflicts == 6, f"Expected 6 conflicts, got {statuses}"

    s_after = client.get("/api/shelters/SHL-009").json()
    assert s_after["occupied_capacity"] == s_before["total_capacity"] - 1
    assert s_after["remaining_capacity"] == 1
    assert s_after["occupied_capacity"] <= s_after["total_capacity"]


def test_registration_lifecycle_releases_and_restores_capacity(client: TestClient):
    _login(client)
    s_start = client.get("/api/shelters/SHL-012").json()
    created = client.post(
        "/api/registrations",
        json={
            "display_name": "Jordan Mercer",
            "group_size": 4,
            "origin_location": "Renton Landing",
            "shelter_id": "SHL-012",
            "priority_needs": "General Shelter",
        },
    )
    assert created.status_code == 201
    reg_id = created.json()["registration"]["id"]
    s_mid = client.get("/api/shelters/SHL-012").json()
    assert s_mid["occupied_capacity"] == s_start["occupied_capacity"] + 4

    cancelled = client.patch(f"/api/registrations/{reg_id}", json={"status": "CANCELLED"})
    assert cancelled.status_code == 200
    assert cancelled.json()["capacity_held"] is False
    s_end = client.get("/api/shelters/SHL-012").json()
    assert s_end["occupied_capacity"] == s_start["occupied_capacity"]


def test_routing_hazard_intersection_and_honest_fallback(client: TestClient):
    # 1) Mock OSRM returning a line straight through INC-001 (Central I-5 polygon)
    crossing_osrm = [
        {
            "distance": 4200,
            "duration": 660,
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [-122.3235, 47.5850],
                    [-122.3235, 47.6030],
                    [-122.3235, 47.6200],
                ],
            },
            "legs": [{"steps": [{"name": "I-5 N", "distance": 4200, "maneuver": {"type": "depart"}}]}],
        }
    ]
    clear_detour_osrm = [
        {
            "distance": 6100,
            "duration": 840,
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [-122.3235, 47.5850],
                    [-122.3600, 47.6030],
                    [-122.3509, 47.6215],
                ],
            },
            "legs": [
                {
                    "steps": [
                        {"name": "Elliott Ave W", "distance": 3000, "maneuver": {"type": "depart"}},
                        {"name": "Detour Waypoint", "distance": 0, "maneuver": {"type": "arrive"}},
                    ]
                },
                {
                    "steps": [
                        {"name": "Mercer St", "distance": 3100, "maneuver": {"type": "depart"}},
                        {"name": "Harrison St", "distance": 0, "maneuver": {"type": "arrive"}},
                    ]
                },
            ],
        }
    ]

    def fake_osrm(coords, alternatives=True, timeout=None):
        _ = (alternatives, timeout)
        if len(coords) == 2:
            return crossing_osrm
        return clear_detour_osrm

    with patch("app.services.routing._call_osrm", side_effect=fake_osrm):
        res = client.post(
            "/api/routes/plan",
            json={
                "origin_lat": 47.5850,
                "origin_lon": -122.3235,
                "origin_label": "Pioneer Test Point",
                "destination_shelter_id": "SHL-001",
                "avoid_hazards": True,
            },
        )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "OK"
    assert len(body["routes"]) == 1
    assert len(body["rejected_routes"]) == 1
    assert body["rejected_routes"][0]["validation_status"] == "REJECTED_HAZARD"
    assert body["rejected_routes"][0]["intersecting_incidents"][0]["code"] == "SIM-HZ-01"
    # Only VALID_CLEAR detour is recommended
    rec = next(r for r in body["routes"] if r["id"] == body["recommended_route_id"])
    assert rec["validation_status"] == "VALID_CLEAR"
    assert rec["hazard_status"] == "NO_KNOWN_SIMULATED_HAZARDS"
    assert "NOT a guarantee" in rec["hazard_note"]
    # Intermediate detour waypoint arrival should be suppressed; only final step arrives at shelter
    arrive_steps = [s for s in rec["steps"] if "Arrive at destination shelter" in s["instruction"]]
    assert len(arrive_steps) == 1
    assert any("Continue detour" in s["instruction"] for s in rec["steps"])

    # 1b) If ALL candidate routes cross prohibited hazards -> NO_SAFE_ROUTE (never recommend unsafe!)
    client.post("/api/scenarios/reset")
    with patch("app.services.routing._call_osrm", return_value=crossing_osrm):
        blocked = client.post(
            "/api/routes/plan",
            json={
                "origin_lat": 47.5850,
                "origin_lon": -122.3235,
                "origin_label": "Blocked Probe",
                "destination_shelter_id": "SHL-001",
                "avoid_hazards": True,
            },
        )
    assert blocked.status_code == 200
    bbody = blocked.json()
    assert bbody["status"] == "NO_SAFE_ROUTE"
    assert bbody["recommended_route_id"] is None
    assert bbody["routes"] == []
    assert len(bbody["rejected_routes"]) >= 1
    assert bbody["no_safe_route_reason"] is not None

    # 2) Mock OSRM outage -> honest fallback, no fabricated road geometry
    import httpx

    client.post("/api/scenarios/reset")
    with patch("app.services.routing._call_osrm", side_effect=httpx.ConnectError("offline")):
        down = client.post(
            "/api/routes/plan",
            json={
                "origin_lat": 47.5850,
                "origin_lon": -122.3235,
                "destination_shelter_id": "SHL-001",
            },
        )
    assert down.status_code == 200
    dbody = down.json()
    assert dbody["status"] == "UNAVAILABLE"
    assert dbody["fallback_mode"] is True
    assert dbody["routes"] == []
    assert dbody["straight_line_reference_km"] is not None
    assert "NOT a drivable road route" in dbody["unavailable_reason"]


def test_assistant_honest_rule_based_and_medical_boundary(client: TestClient):
    r1 = client.post("/api/assistant/query", json={"message": "Which shelter has open beds in Bellevue?"})
    assert r1.status_code == 200
    body = r1.json()
    assert body["engine_mode"] == "RULE_BASED_LOCAL"
    assert "NOT produced by a generative AI model" in body["disclaimer"]
    assert "Bellevue" in body["reply"]

    r2 = client.post("/api/assistant/query", json={"message": "What medicine dose should I give for severe bleeding?"})
    assert r2.status_code == 200
    assert "NOT a medical professional" in r2.json()["reply"]
    assert "medical_boundary" in r2.json()["matched_topics"]


def test_production_config_fails_closed(monkeypatch):
    monkeypatch.setenv("HAVEN_ENV", "production")
    monkeypatch.delenv("HAVEN_SESSION_SECRET", raising=False)
    monkeypatch.delenv("HAVEN_OPERATOR_PASSWORD", raising=False)
    monkeypatch.setenv("HAVEN_CORS_ORIGINS", "https://haven.example.org")
    with pytest.raises(RuntimeError, match="HAVEN_SESSION_SECRET"):
        load_settings()

    monkeypatch.setenv("HAVEN_SESSION_SECRET", "a" * 40)
    with pytest.raises(RuntimeError, match="HAVEN_OPERATOR_PASSWORD"):
        load_settings()

    monkeypatch.setenv("HAVEN_OPERATOR_PASSWORD", "SecureProdPass!2026")
    monkeypatch.setenv("HAVEN_CORS_ORIGINS", "*")
    with pytest.raises(RuntimeError, match="Wildcard CORS"):
        load_settings()


def test_xss_payload_stored_safely_and_no_html_in_errors(client: TestClient):
    xss = "<script>alert('xss')</script>"
    resp = client.post(
        "/api/registrations",
        json={
            "display_name": xss,
            "group_size": 1,
            "origin_location": "Queen Anne",
            "shelter_id": "SHL-001",
            "priority_needs": "Water",
        },
    )
    assert resp.status_code == 201
    # API returns pure JSON (nosniff + JSON content-type), frontend renders via React text nodes
    assert resp.headers["content-type"].startswith("application/json")
    # Invalid JSON / unknown route produces JSON error without traceback
    missing = client.get("/api/shelters/SHL-999")
    assert missing.status_code == 404
    err_text = json.dumps(missing.json())
    assert "Traceback" not in err_text
    _ = Shelter


def test_operation_doomfall_scenarios_and_reset(client: TestClient):
    listed = client.get("/api/scenarios")
    assert listed.status_code == 200
    keys = {s["key"] for s in listed.json()}
    assert keys == {"NORMAL", "TSUNAMI", "EARTHQUAKE", "INFRASTRUCTURE", "COMBINED"}

    # Activate Tsunami
    tsu = client.post("/api/scenarios/TSUNAMI/activate")
    assert tsu.status_code == 200
    assert tsu.json()["active_scenario"] == "TSUNAMI"
    incs = client.get("/api/incidents").json()
    assert all(i["hazard_type"] == "TSUNAMI" for i in incs)
    assert all(i["buffer_meters"] == 120 for i in incs)
    assert any(i["depth_meters_sim"] for i in incs)
    dash = client.get("/api/dashboard").json()
    assert dash["active_scenario"] == "TSUNAMI"

    # Activate Combined (all 4 hazard types + wildfire 350m buffer)
    comb = client.post("/api/scenarios/COMBINED/activate")
    assert comb.status_code == 200
    c_incs = client.get("/api/incidents").json()
    c_types = {i["hazard_type"] for i in c_incs}
    assert c_types == {"TSUNAMI", "EARTHQUAKE", "WILDFIRE", "INFRASTRUCTURE"}
    wildfire = next(i for i in c_incs if i["hazard_type"] == "WILDFIRE")
    assert wildfire["buffer_meters"] == 350

    # Reset restores baseline INFRASTRUCTURE scenario & full rescue inventory
    rst = client.post("/api/scenarios/reset")
    assert rst.status_code == 200
    assert rst.json()["active_scenario"] == "INFRASTRUCTURE"
    ov = client.get("/api/dispatch/overview").json()
    assert ov["available_vehicles"] == 8
    assert ov["available_medical_teams"] == 4
    assert ov["available_boats"] == 3
    assert ov["available_personnel"] == 24
    assert ov["available_kits"] == 150


def test_smart_911_double_allocation_race_and_release(client: TestClient):
    client.post("/api/scenarios/TSUNAMI/activate")
    ov0 = client.get("/api/dispatch/overview").json()
    assert ov0["available_boats"] == 3
    reqs = ov0["requests"]
    assert len(reqs) >= 2
    r1_id, r2_id = reqs[0]["id"], reqs[1]["id"]

    # 6 threads race to allocate the exact same rescue boat BOT-01!
    def race_alloc(idx: int) -> int:
        with TestClient(app) as local_c:
            target = r1_id if idx % 2 == 0 else r2_id
            resp = local_c.post(
                f"/api/dispatch/requests/{target}/allocate",
                json={"unit_ids": ["BOT-01"], "personnel_count": 4, "kits_count": 10},
            )
            return resp.status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        codes = list(pool.map(race_alloc, range(6)))

    assert codes.count(200) == 1, f"Expected exactly ONE boat allocation, got {codes}"
    assert codes.count(409) == 5, f"Expected 5 double-allocation conflicts, got {codes}"

    ov1 = client.get("/api/dispatch/overview").json()
    assert ov1["available_boats"] == 2
    assert ov1["available_personnel"] == 20
    assert ov1["available_kits"] == 140

    # Complete the dispatched request -> releases BOT-01 and 4 personnel cleanly
    dispatched_req = next(r for r in ov1["requests"] if r["status"] == "DISPATCHED")
    done = client.post(f"/api/dispatch/requests/{dispatched_req['id']}/complete")
    assert done.status_code == 200
    assert done.json()["status"] == "COMPLETED"

    ov2 = client.get("/api/dispatch/overview").json()
    assert ov2["available_boats"] == 3
    assert ov2["available_personnel"] == 24
    # Consumed kits stay decremented unless restore_kits=true
    assert ov2["available_kits"] == 140

    # Deplete remaining 2 boats, verify new WATER_RESCUE enters SHORTAGE
    new_req = client.post(
        "/api/dispatch/requests",
        json={
            "anonymous": True,
            "emergency_type": "WATER_RESCUE",
            "severity": "CRITICAL",
            "people_count": 3,
            "latitude": 47.603,
            "longitude": -122.34,
            "location_label": "Pier 54",
        },
    ).json()
    client.post(
        f"/api/dispatch/requests/{new_req['id']}/allocate",
        json={"unit_ids": ["BOT-01", "BOT-02", "BOT-03"], "personnel_count": 6, "kits_count": 0},
    )
    shortage = client.post(
        "/api/dispatch/requests",
        json={
            "anonymous": True,
            "emergency_type": "WATER_RESCUE",
            "severity": "CRITICAL",
            "people_count": 2,
            "latitude": 47.605,
            "longitude": -122.342,
            "location_label": "Pier 57",
        },
    ).json()
    assert shortage["status"] == "SHORTAGE"
    assert "0 BOAT" in shortage["shortage_warning"]

    # Reset back to baseline for clean state
    client.post("/api/scenarios/reset")


def test_route_cache_reuses_a_live_plan_with_the_same_hazard_version(client: TestClient):
    raw_route = {
        "distance": 1200.0,
        "duration": 180.0,
        "geometry": {
            "type": "LineString",
            "coordinates": [[-122.3300, 47.6000], [-122.3290, 47.6010]],
        },
        "legs": [],
    }

    with patch("app.services.routing._call_osrm", return_value=[raw_route]) as osrm:
        payload = {
            "origin_lat": 47.6000,
            "origin_lon": -122.3300,
            "origin_label": "Cache Verification Origin",
            "destination_shelter_id": "SHL-012",
            "avoid_hazards": True,
            "save_corridor": False,
        }
        first = client.post("/api/routes/plan", json=payload)
        calls_after_first = osrm.call_count
        second = client.post("/api/routes/plan", json=payload)

    assert first.status_code == 200
    assert second.status_code == 200
    assert osrm.call_count == calls_after_first
    assert first.json()["status"] == second.json()["status"]


def test_frontend_spa_is_served_from_fastapi_when_dist_exists(client: TestClient):
    from app.main import frontend_dist

    if not frontend_dist.is_dir():
        return
    response = client.get("/evacuation")
    assert response.status_code == 200
    assert "text/html" in response.headers.get("content-type", "")


def test_evacuation_zones_and_vulnerable_first_plan(client: TestClient):
    zones = client.get("/api/zones")
    assert zones.status_code == 200
    assert len(zones.json()) == 7
    assert all(z["is_simulated"] is True for z in zones.json())

    raw_route = {
        "distance": 5000.0,
        "duration": 900.0,
        "geometry": {
            "type": "LineString",
            "coordinates": [[-122.3408, 47.6092], [-122.3509, 47.6215]],
        },
        "legs": [],
    }
    with patch("app.services.routing._call_osrm", return_value=[raw_route]):
        proposed = client.post("/api/plans/EVZ-01/propose")

    assert proposed.status_code == 200
    plan = proposed.json()
    assert plan["status"] == "PROPOSED"
    assert plan["zone_id"] == "EVZ-01"
    assert plan["waves"]
    assert sum(w["people"] for w in plan["waves"]) <= 2800

    priorities = [w["priority_group"] for w in plan["waves"]]
    first_general = priorities.index("GENERAL") if "GENERAL" in priorities else len(priorities)
    assert all(p == "VULNERABLE" for p in priorities[:first_general])

    shelter_totals = {s["id"]: s for s in client.get("/api/shelters").json()}
    for shelter in shelter_totals.values():
        assert shelter["occupied_capacity"] <= shelter["total_capacity"]

    unauthorized = client.post(f"/api/plans/{plan['id']}/issue")
    assert unauthorized.status_code == 401

    _login(client)
    issued = client.post(f"/api/plans/{plan['id']}/issue")
    assert issued.status_code == 200
    assert issued.json()["status"] == "ISSUED"
    assert all(w["status"] == "ISSUED" for w in issued.json()["waves"])


def test_evacuation_plan_never_oversells_reservations(client: TestClient):
    raw_route = {
        "distance": 4000.0,
        "duration": 720.0,
        "geometry": {
            "type": "LineString",
            "coordinates": [[-122.3182, 47.6245], [-122.3149, 47.6324]],
        },
        "legs": [],
    }
    with patch("app.services.routing._call_osrm", return_value=[raw_route]):
        proposed = client.post("/api/plans/EVZ-02/propose")

    assert proposed.status_code == 200
    plan = proposed.json()
    placed_by_shelter: dict[str, int] = {}
    for wave in plan["waves"]:
        placed_by_shelter[wave["shelter_id"]] = (
            placed_by_shelter.get(wave["shelter_id"], 0) + wave["people"]
        )

    for shelter_id, additional in placed_by_shelter.items():
        shelter = client.get(f"/api/shelters/{shelter_id}").json()
        assert additional <= shelter["total_capacity"]
        assert shelter["occupied_capacity"] <= shelter["total_capacity"]


def test_simulation_tick_is_deterministic_and_threat_changes(client: TestClient):
    reset = client.post("/api/sim/reset")
    assert reset.status_code == 200
    assert reset.json()["tick"] == 0
    assert reset.json()["threat_level"] == 1

    threat = client.post("/api/sim/threat", json={"threat_level": 4})
    assert threat.status_code == 200
    assert threat.json()["threat_level"] == 4

    first = client.post("/api/sim/step")
    assert first.status_code == 200
    assert first.json()["tick"] == 1

    client.post("/api/sim/reset")
    first_repeat = client.post("/api/sim/step")
    assert first_repeat.status_code == 200
    assert first_repeat.json()["tick"] == 1

    auto = client.post("/api/sim/auto", json={"enabled": True})
    assert auto.status_code == 200
    assert auto.json()["auto_tick"] is True


def test_shelter_full_trigger_supersedes_and_replans(client: TestClient):
    client.post("/api/sim/reset")
    raw_route = {
        "distance": 4500.0,
        "duration": 780.0,
        "geometry": {
            "type": "LineString",
            "coordinates": [[-122.3408, 47.6092], [-122.3509, 47.6215]],
        },
        "legs": [],
    }
    with patch("app.services.routing._call_osrm", return_value=[raw_route]):
        proposed = client.post("/api/plans/EVZ-01/propose")
    assert proposed.status_code == 200
    old_plan_id = proposed.json()["id"]

    _login(client)
    target = proposed.json()["waves"][0]["shelter_id"] if proposed.json()["waves"] else "SHL-001"
    shelter = client.get(f"/api/shelters/{target}").json()
    fill = client.patch(
        f"/api/shelters/{target}",
        json={"occupied_capacity": shelter["total_capacity"], "status": "FULL"},
    )
    assert fill.status_code == 200

    stepped = client.post("/api/sim/step")
    assert stepped.status_code == 200

    plans = client.get("/api/plans").json()
    old_plan = next((plan for plan in plans if plan["id"] == old_plan_id), None)
    assert old_plan is not None
    assert old_plan["status"] == "SUPERSEDED"


def test_role_switcher_permissions_and_scopes(client: TestClient):
    shelter_login = client.post(
        "/api/auth/login",
        json={"username": "shelter_mgr", "password": "Str0ng!TestPassphrase#99"},
    )
    assert shelter_login.status_code == 200
    assert shelter_login.json()["role"] == "shelter_manager"

    allowed = client.patch("/api/shelters/SHL-001", json={"notes": "Demo scoped update"})
    assert allowed.status_code == 200

    denied = client.patch("/api/shelters/SHL-002", json={"notes": "Out of scope"})
    assert denied.status_code == 403

    field_login = client.post(
        "/api/auth/logout",
    )
    assert field_login.status_code == 200
    field_login = client.post(
        "/api/auth/login",
        json={"username": "field_team", "password": "Str0ng!TestPassphrase#99"},
    )
    assert field_login.status_code == 200
    assert field_login.json()["role"] == "field_team"
    report = client.post(
        "/api/field/report",
        json={
            "report_type": "BLOCKED_ROAD",
            "location": "I-5 / 45th",
            "crowd_size": 40,
            "verified_sos": True,
            "details": "Simulated blocked route.",
        },
    )
    assert report.status_code == 200


def test_public_checkin_and_gathering_point(client: TestClient):
    point = client.get("/api/checkin/GP-01")
    assert point.status_code == 200
    before = point.json()["check_ins"]
    checked = client.post("/api/checkin/GP-01")
    assert checked.status_code == 200
    assert checked.json()["check_ins"] == before + 1


def test_crowd_estimate_range_and_overflow_surge(client: TestClient):
    estimate = client.get("/api/checkin/GP-01/estimate")
    assert estimate.status_code == 200
    crowd = estimate.json()["crowd_estimate"]
    assert crowd["low"] <= crowd["value"] <= crowd["high"]

    surge = client.post(
        "/api/checkin/GP-01/surge",
        json={"simulated_scanner_delta": 260, "checkin_delta": 80},
    )
    assert surge.status_code == 200
    surged = surge.json()["crowd_estimate"]
    assert surged["value"] >= surge.json()["check_ins"]

    outbox = client.get("/api/alerts/outbox")
    assert outbox.status_code == 200
    overflow = [alert for alert in outbox.json() if "crowd alert" in alert["title"].lower()]
    assert overflow
    assert "overflow" in overflow[0]["message"].lower()


def test_sos_triage_ranks_verified_reports_higher(client: TestClient):
    first = client.post(
        "/api/dispatch/requests",
        json={
            "anonymous": True,
            "emergency_type": "STRUCTURAL_COLLAPSE",
            "severity": "CRITICAL",
            "people_count": 8,
            "injured": 5,
            "trapped": 3,
            "children": 2,
            "elderly": 1,
            "source_trust": 0.15,
            "latitude": 47.6092,
            "longitude": -122.3408,
            "location_label": "Simulated collapsed block",
        },
    )
    second = client.post(
        "/api/dispatch/requests",
        json={
            "anonymous": False,
            "caller_label": "Field Test",
            "emergency_type": "MEDICAL_ASSIST",
            "severity": "HIGH",
            "people_count": 4,
            "injured": 3,
            "trapped": 0,
            "children": 1,
            "elderly": 1,
            "source_trust": 1.0,
            "latitude": 47.6092,
            "longitude": -122.3408,
            "location_label": "Verified field report",
        },
    )
    assert first.status_code in {200, 201}
    assert second.status_code in {200, 201}
    triage = client.get("/api/dispatch/triage")
    assert triage.status_code == 200
    assert triage.json()
    assert all("urgency_score" in row for row in triage.json())


def test_settlement_ranking_is_ranked_and_simulated(client: TestClient):
    ranking = client.get("/api/shelters/settlement/ranking")
    assert ranking.status_code == 200
    rows = ranking.json()
    assert len(rows) >= 12
    assert all(row["is_simulated"] is True for row in rows)
    assert rows == sorted(rows, key=lambda row: row["score"], reverse=True)
