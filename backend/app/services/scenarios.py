"""Deterministic Operation Doomfall scenario engine & Smart 911 baseline fleet."""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import HTTPException, status
from shapely import transform as shapely_transform_coords
from shapely.geometry import shape
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.models import (
    AppState,
    DisasterIncident,
    DisplacedRegistration,
    DispatchAllocation,
    EmergencyAlert,
    EvacuationRoute,
    RescueRequest,
    RescueUnit,
    ResourcePool,
    RouteCache,
    Shelter,
    SystemActivity,
)

DOOMFALL_DEMO_TAG = "[DOOMFALL-DEMO]"

METERS_PER_DEG_LAT = 111_132.0

HAZARD_DEFAULT_BUFFERS: dict[str, int] = {
    "TSUNAMI": 120,
    "EARTHQUAKE": 80,
    "WILDFIRE": 350,
    "INFRASTRUCTURE": 60,
}

# Baseline shelter occupancy & status (so scenario resets are 100% deterministic)
BASELINE_SHELTER_STATE: dict[str, tuple[int, str]] = {
    "SHL-001": (482, "OPERATIONAL"),
    "SHL-002": (334, "LIMITED"),
    "SHL-003": (615, "OPERATIONAL"),
    "SHL-004": (298, "OPERATIONAL"),
    "SHL-005": (362, "LIMITED"),
    "SHL-006": (440, "FULL"),
    "SHL-007": (244, "OPERATIONAL"),
    "SHL-008": (542, "OPERATIONAL"),
    "SHL-009": (188, "OPERATIONAL"),
    "SHL-010": (295, "OPERATIONAL"),
    "SHL-011": (212, "OPERATIONAL"),
    "SHL-012": (145, "OPERATIONAL"),
}

DEFAULT_SCENARIO = "INFRASTRUCTURE"

SCENARIO_META: dict[str, dict[str, Any]] = {
    "NORMAL": {
        "name": "Normal Operations",
        "tagline": "Baseline readiness monitoring with no active prohibited hazards.",
        "severity_level": "NOMINAL",
        "hazard_types": [],
    },
    "INFRASTRUCTURE": {
        "name": "Infrastructure Collapse",
        "tagline": "DOOM-triggered power cascades, rail breach, and SR-520 bridge lockout.",
        "severity_level": "CRITICAL",
        "hazard_types": ["INFRASTRUCTURE"],
    },
    "EARTHQUAKE": {
        "name": "Earthquake Emergency",
        "tagline": "Simulated M7.2 urban fault rupture with structural building-damage triage.",
        "severity_level": "CRITICAL",
        "hazard_types": ["EARTHQUAKE"],
    },
    "TSUNAMI": {
        "name": "Tsunami / Flood Emergency",
        "tagline": "Simulated Puget Sound coastal inundation surge along waterfront & Duwamish.",
        "severity_level": "CRITICAL",
        "hazard_types": ["TSUNAMI"],
    },
    "COMBINED": {
        "name": "Combined Disaster",
        "tagline": "Multi-vector Doomfall event: Tsunami + Earthquake + Wildfire + Grid collapse.",
        "severity_level": "CRITICAL",
        "hazard_types": ["TSUNAMI", "EARTHQUAKE", "WILDFIRE", "INFRASTRUCTURE"],
    },
}


def _ts(minutes_ago: int) -> datetime:
    return datetime.now(UTC) - timedelta(minutes=minutes_ago)


def _poly(coords: list[list[float]]) -> str:
    ring = list(coords)
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    return json.dumps({"type": "Polygon", "coordinates": [ring]})


def compute_area_km2(poly_geojson: str) -> float:
    try:
        geom = shape(json.loads(poly_geojson))
        if not geom.is_valid:
            geom = geom.buffer(0)
        ref_lat = geom.centroid.y
        cos_lat = math.cos(math.radians(ref_lat))

        def _proj(c):
            out = c.copy()
            out[:, 0] = c[:, 0] * METERS_PER_DEG_LAT * cos_lat
            out[:, 1] = c[:, 1] * METERS_PER_DEG_LAT
            return out

        m_geom = shapely_transform_coords(geom, _proj)
        return round(m_geom.area / 1_000_000.0, 2)
    except Exception:
        return 0.0


def _make_incident(
    *,
    inc_id: str,
    code: str,
    title: str,
    category: str,
    hazard_type: str,
    scenario_key: str,
    severity: str,
    status_val: str,
    coords: list[list[float]],
    est_pop: int,
    summary: str,
    advisory: str,
    minutes_ago: int,
    buffer_meters: int | None = None,
    depth_meters_sim: str | None = None,
    block_routing: bool = True,
) -> DisasterIncident:
    poly_str = _poly(coords)
    geom = shape(json.loads(poly_str))
    buf = buffer_meters if buffer_meters is not None else HAZARD_DEFAULT_BUFFERS.get(hazard_type, 60)
    return DisasterIncident(
        id=inc_id,
        code=code,
        title=title,
        category=category,
        hazard_type=hazard_type,
        scenario_key=scenario_key,
        severity=severity,
        status=status_val,
        center_lat=round(geom.centroid.y, 5),
        center_lon=round(geom.centroid.x, 5),
        polygon_geojson=poly_str,
        affected_area_km2=compute_area_km2(poly_str),
        estimated_affected_population=est_pop,
        buffer_meters=buf,
        depth_meters_sim=depth_meters_sim,
        block_routing=1 if block_routing else 0,
        summary=summary,
        advisory=advisory,
        is_simulated=1,
        reported_at=_ts(minutes_ago),
        updated_at=_ts(max(1, minutes_ago // 6)),
    )


def _scenario_incidents(key: str) -> list[DisasterIncident]:
    if key == "NORMAL":
        return []

    if key == "INFRASTRUCTURE":
        return [
            _make_incident(
                inc_id="INC-001", code="SIM-HZ-01",
                title="Central I-5 Grid Cascade & Substation Fire",
                category="Grid Destabilization", hazard_type="INFRASTRUCTURE", scenario_key=key,
                severity="CRITICAL", status_val="ACTIVE",
                coords=[[-122.3335, 47.6118], [-122.3135, 47.6118], [-122.3135, 47.5935], [-122.3335, 47.5935]],
                est_pop=18400, minutes_ago=142,
                summary="Simulated DOOM-triggered transformer surge across First Hill and downtown I-5 deck.",
                advisory="Avoid central I-5 corridor between James St and Pike St. Use inland surface detours.",
            ),
            _make_incident(
                inc_id="INC-002", code="SIM-HZ-02",
                title="Duwamish Industrial Rail & Chemical Breach",
                category="Hazmat Zone", hazard_type="INFRASTRUCTURE", scenario_key=key,
                severity="CRITICAL", status_val="ACTIVE",
                coords=[[-122.3520, 47.5730], [-122.3210, 47.5730], [-122.3190, 47.5460], [-122.3500, 47.5460]],
                est_pop=6200, minutes_ago=98,
                summary="Simulated automated freight derailment releasing particulate plume across SODO–Georgetown.",
                advisory="Maintain standoff outside exclusion zone. Route via Rainier Ave S or West Seattle upper deck.",
            ),
            _make_incident(
                inc_id="INC-003", code="SIM-HZ-03",
                title="SR-520 Bridge Signal Lockout",
                category="Transport Failure", hazard_type="INFRASTRUCTURE", scenario_key=key,
                severity="HIGH", status_val="ACTIVE",
                coords=[[-122.3045, 47.6462], [-122.2680, 47.6462], [-122.2680, 47.6352], [-122.3045, 47.6352]],
                est_pop=4500, minutes_ago=74,
                summary="Simulated rogue telemetry lockout immobilizing bridge lane signals near Montlake.",
                advisory="Cross-lake evacuation must route via I-90 corridor across Mercer Island.",
            ),
            _make_incident(
                inc_id="INC-004", code="SIM-HZ-04",
                title="Ballard Canal Crossing Power Anomaly",
                category="Power Outage", hazard_type="INFRASTRUCTURE", scenario_key=key,
                severity="MODERATE", status_val="MONITORING",
                coords=[[-122.3905, 47.6665], [-122.3680, 47.6665], [-122.3680, 47.6560], [-122.3905, 47.6560]],
                est_pop=3100, minutes_ago=55,
                summary="Simulated intermittent voltage collapse impacting Ballard Bridge draw controls.",
                advisory="Expect closures; detour via Fremont Ave N or NW 85th St.",
            ),
            _make_incident(
                inc_id="INC-005", code="SIM-HZ-05",
                title="Lake City Substation Thermal Overload",
                category="Infrastructure Fire", hazard_type="INFRASTRUCTURE", scenario_key=key,
                severity="HIGH", status_val="ACTIVE",
                coords=[[-122.2995, 47.7235], [-122.2790, 47.7235], [-122.2790, 47.7095], [-122.2995, 47.7095]],
                est_pop=5300, minutes_ago=41,
                summary="Simulated cooling-loop failure causing smoke and road closures in Lake City.",
                advisory="Evacuate west toward Northgate or north toward Shoreline via Aurora Ave N.",
            ),
        ]

    if key == "TSUNAMI":
        return [
            _make_incident(
                inc_id="TSU-001", code="SIM-TSU-01",
                title="Elliott Bay Waterfront & Pioneer Square Surge",
                category="Coastal Inundation", hazard_type="TSUNAMI", scenario_key=key,
                severity="CRITICAL", status_val="ACTIVE",
                # Covers waterfront, Alaskan Way, Colman Dock, Pioneer Square west edge; leaves I-5/4th Ave east open for inland detour!
                coords=[
                    [-122.3640, 47.6195],
                    [-122.3450, 47.6180],
                    [-122.3372, 47.6068],
                    [-122.3358, 47.5962],
                    [-122.3370, 47.5900],
                    [-122.3640, 47.5900],
                ],
                est_pop=22800, minutes_ago=18, buffer_meters=120,
                depth_meters_sim="2.4m – 4.6m (simulated)",
                summary="Simulated Puget Sound tsunami surge inundating Alaskan Way, ferry terminals, and low-lying waterfront blocks. NOT a scientific prediction.",
                advisory="Move inland immediately above 20m elevation. Avoid Alaskan Way, Colman Dock, and waterfront garages.",
            ),
            _make_incident(
                inc_id="TSU-002", code="SIM-TSU-02",
                title="Lower Duwamish & Harbor Island Flooding",
                category="Estuary Inundation", hazard_type="TSUNAMI", scenario_key=key,
                severity="CRITICAL", status_val="ACTIVE",
                coords=[
                    [-122.3660, 47.5900],
                    [-122.3320, 47.5900],
                    [-122.3270, 47.5600],
                    [-122.3330, 47.5470],
                    [-122.3620, 47.5470],
                ],
                est_pop=9400, minutes_ago=14, buffer_meters=120,
                depth_meters_sim="1.9m – 3.9m (simulated)",
                summary="Simulated tidal bore flooding Harbor Island industrial piers and lower Spokane St crossings.",
                advisory="Prohibited evacuation zone. Reroute away from Spokane St lower bridge; request boat rescue if stranded.",
            ),
            _make_incident(
                inc_id="TSU-003", code="SIM-TSU-03",
                title="Alki Point & Seacrest Shoreline Surge",
                category="Coastal Inundation", hazard_type="TSUNAMI", scenario_key=key,
                severity="HIGH", status_val="ACTIVE",
                coords=[
                    [-122.4230, 47.5860],
                    [-122.3980, 47.5860],
                    [-122.3930, 47.5710],
                    [-122.4190, 47.5690],
                ],
                est_pop=5100, minutes_ago=11, buffer_meters=120,
                depth_meters_sim="1.5m – 3.1m (simulated)",
                summary="Simulated shoreline run-up flooding Alki Ave SW beach corridor.",
                advisory="Evacuate uphill toward West Seattle Ridge Shelter (SHL-007).",
            ),
        ]

    if key == "EARTHQUAKE":
        return [
            _make_incident(
                inc_id="EQK-001", code="SIM-EQK-01",
                title="Downtown & First Hill Masonry Damage Zone",
                category="Structural Damage", hazard_type="EARTHQUAKE", scenario_key=key,
                severity="CRITICAL", status_val="ACTIVE",
                coords=[[-122.3405, 47.6145], [-122.3190, 47.6145], [-122.3190, 47.5960], [-122.3405, 47.5960]],
                est_pop=27500, minutes_ago=26, buffer_meters=80,
                summary="Simulated M7.2 Seattle Fault rupture causing severe unreinforced-masonry debris and overpass closures.",
                advisory="Stay clear of glass facades and damaged overpasses. Route around central core (80m debris buffer).",
            ),
            _make_incident(
                inc_id="EQK-002", code="SIM-EQK-02",
                title="SODO Liquefaction & Arterial Subsidence",
                category="Ground Failure", hazard_type="EARTHQUAKE", scenario_key=key,
                severity="HIGH", status_val="ACTIVE",
                coords=[[-122.3460, 47.5860], [-122.3230, 47.5860], [-122.3230, 47.5620], [-122.3460, 47.5620]],
                est_pop=8100, minutes_ago=22, buffer_meters=80,
                summary="Simulated soil liquefaction buckling industrial freight corridors and water mains.",
                advisory="Heavy vehicles prohibited. Use Rainier Valley elevated routes where structurally cleared.",
            ),
            _make_incident(
                inc_id="EQK-003", code="SIM-EQK-03",
                title="Ballard Canal Crossing Structural Hold",
                category="Bridge Inspection", hazard_type="EARTHQUAKE", scenario_key=key,
                severity="HIGH", status_val="ACTIVE",
                coords=[[-122.3910, 47.6675], [-122.3690, 47.6675], [-122.3690, 47.6565], [-122.3910, 47.6565]],
                est_pop=6400, minutes_ago=19, buffer_meters=80,
                summary="Simulated joint displacement requiring engineering lockout on Ballard Bridge approaches.",
                advisory="Route north via NW 85th St or east via Fremont pending inspection.",
            ),
        ]

    # COMBINED — Operation Doomfall Maximum Escalation
    return [
        _make_incident(
            inc_id="TSU-001", code="SIM-TSU-01",
            title="Elliott Bay Waterfront Tsunami Inundation",
            category="Coastal Inundation", hazard_type="TSUNAMI", scenario_key=key,
            severity="CRITICAL", status_val="ACTIVE",
            coords=[[-122.3640, 47.6195], [-122.3450, 47.6180], [-122.3372, 47.6068], [-122.3358, 47.5962], [-122.3370, 47.5900], [-122.3640, 47.5900]],
            est_pop=22800, minutes_ago=20, buffer_meters=120,
            depth_meters_sim="2.4m – 4.6m (simulated)",
            summary="Simulated coastal surge flooding Elliott Bay waterfront piers and Alaskan Way.",
            advisory="Seek immediate higher ground inland; avoid waterfront roads.",
        ),
        _make_incident(
            inc_id="EQK-001", code="SIM-EQK-01",
            title="First Hill & Downtown Seismic Structural Zone",
            category="Structural Damage", hazard_type="EARTHQUAKE", scenario_key=key,
            severity="CRITICAL", status_val="ACTIVE",
            coords=[[-122.3340, 47.6130], [-122.3160, 47.6130], [-122.3160, 47.5950], [-122.3340, 47.5950]],
            est_pop=21200, minutes_ago=28, buffer_meters=80,
            summary="Simulated seismic rupture triggering building-damage triage and highway closures.",
            advisory="Maintain 80m debris standoff from unreinforced structures.",
        ),
        _make_incident(
            inc_id="FIR-001", code="SIM-FIR-01",
            title="West Seattle / Lincoln Park Wildfire Perimeter",
            category="Urban-Interface Fire", hazard_type="WILDFIRE", scenario_key=key,
            severity="HIGH", status_val="ACTIVE",
            coords=[[-122.4040, 47.5540], [-122.3760, 47.5560], [-122.3700, 47.5350], [-122.3980, 47.5310]],
            est_pop=7800, minutes_ago=16, buffer_meters=350,
            summary="Simulated wind-driven brush fire creating dense smoke and 350m thermal exclusion buffer.",
            advisory="Evacuate east/north of fire line. Maintain 350m buffer for smoke and radiant heat.",
        ),
        _make_incident(
            inc_id="FIR-002", code="SIM-FIR-02",
            title="Discovery Park Bluff Wildfire Front",
            category="Urban-Interface Fire", hazard_type="WILDFIRE", scenario_key=key,
            severity="HIGH", status_val="ACTIVE",
            coords=[[-122.4350, 47.6690], [-122.4010, 47.6690], [-122.3980, 47.6490], [-122.4290, 47.6470]],
            est_pop=4900, minutes_ago=12, buffer_meters=350,
            summary="Simulated dry-bluff ignition threatening Magnolia hillside evacuation lanes.",
            advisory="Evacuate Magnolia east toward Queen Anne / Seattle Center.",
        ),
        _make_incident(
            inc_id="INF-001", code="SIM-INF-01",
            title="SR-520 Bridge Signal Lockout",
            category="Transport Failure", hazard_type="INFRASTRUCTURE", scenario_key=key,
            severity="HIGH", status_val="ACTIVE",
            coords=[[-122.3045, 47.6462], [-122.2680, 47.6462], [-122.2680, 47.6352], [-122.3045, 47.6352]],
            est_pop=4500, minutes_ago=32, buffer_meters=60,
            summary="Simulated DOOM telemetry lockout suspending eastbound SR-520 traffic.",
            advisory="Cross-lake evacuees must detour via I-90 corridor.",
        ),
    ]


def _scenario_alerts(key: str) -> list[EmergencyAlert]:
    if key == "NORMAL":
        return [
            EmergencyAlert(
                id="ALT-N01", severity="INFO", title="All Sector Systems Nominal",
                message="Normal operations drill active. No simulated hazard polygons are currently blocking evacuation routes.",
                sector="Greater Seattle", incident_id=None, acknowledged=1, is_simulated=1, issued_at=_ts(5),
            ),
        ]
    if key == "TSUNAMI":
        return [
            EmergencyAlert(
                id="ALT-T01", severity="CRITICAL", title="TSUNAMI WARNING: Elliott Bay Waterfront Surge",
                message="Simulated inundation active (2.4m–4.6m demo depth). Evacuate east above 20m elevation. Route planner enforces 120m water buffer.",
                sector="Waterfront / Pioneer Square", incident_id="TSU-001", acknowledged=0, is_simulated=1, issued_at=_ts(3),
            ),
            EmergencyAlert(
                id="ALT-T02", severity="CRITICAL", title="Lower Duwamish & Harbor Island Flooded",
                message="Spokane St lower crossing compromised in simulation. Rescue boat units requested for stranded pier personnel.",
                sector="Duwamish / SODO", incident_id="TSU-002", acknowledged=0, is_simulated=1, issued_at=_ts(7),
            ),
            EmergencyAlert(
                id="ALT-T03", severity="WARNING", title="Alki Coastal Run-Up Advisory",
                message="Residents along Alki Ave SW advised to relocate uphill to SHL-007 (West Seattle Ridge).",
                sector="West Seattle", incident_id="TSU-003", acknowledged=0, is_simulated=1, issued_at=_ts(11),
            ),
        ]
    if key == "EARTHQUAKE":
        return [
            EmergencyAlert(
                id="ALT-E01", severity="CRITICAL", title="M7.2 Urban Fault Rupture (Simulated)",
                message="Structural damage highlighting active over Downtown & First Hill. Routing enforces 80m debris buffer.",
                sector="Downtown / First Hill", incident_id="EQK-001", acknowledged=0, is_simulated=1, issued_at=_ts(4),
            ),
            EmergencyAlert(
                id="ALT-E02", severity="WARNING", title="Capitol Hill Staging Placed on Standby",
                message="Volunteer Park Hub (SHL-002) undergoing simulated structural inspection before resuming intake.",
                sector="Capitol Hill", incident_id=None, acknowledged=0, is_simulated=1, issued_at=_ts(9),
            ),
            EmergencyAlert(
                id="ALT-E03", severity="WARNING", title="Ballard & SODO Liquefaction Advisories",
                message="Heavy transport rerouted from SIM-EQK-02 and SIM-EQK-03 until bridge checks clear.",
                sector="SODO / Ballard", incident_id="EQK-002", acknowledged=0, is_simulated=1, issued_at=_ts(15),
            ),
        ]
    if key == "COMBINED":
        return [
            EmergencyAlert(
                id="ALT-C01", severity="CRITICAL", title="OPERATION DOOMFALL: Multi-Hazard Cascade",
                message="Simultaneous simulated Tsunami, Earthquake, Wildfire, and SR-520 lockout active. Strict hazard-aware route rejection enforced.",
                sector="Regional Command", incident_id="TSU-001", acknowledged=0, is_simulated=1, issued_at=_ts(2),
            ),
            EmergencyAlert(
                id="ALT-C02", severity="CRITICAL", title="Wildfire 350m Exclusion Buffers Active",
                message="Lincoln Park (SIM-FIR-01) and Discovery Park (SIM-FIR-02) smoke/heat corridors closed to civilian transit.",
                sector="West Seattle / Magnolia", incident_id="FIR-001", acknowledged=0, is_simulated=1, issued_at=_ts(6),
            ),
            EmergencyAlert(
                id="ALT-C03", severity="WARNING", title="Limited Rescue Boats — Prioritize Coastal Calls",
                message="Only 3 simulated rescue boats serve the metro sector. Allocate water assets via Smart 911 Dispatch.",
                sector="Dispatch Command", incident_id=None, acknowledged=0, is_simulated=1, issued_at=_ts(10),
            ),
        ]
    # INFRASTRUCTURE
    return [
        EmergencyAlert(
            id="ALT-001", severity="CRITICAL", title="Central I-5 Grid Corridor Suspended",
            message="Simulated cascade event affecting First Hill and downtown I-5 lanes. Route planner enforces 60m buffer around SIM-HZ-01.",
            sector="Downtown / First Hill", incident_id="INC-001", acknowledged=0, is_simulated=1, issued_at=_ts(5),
        ),
        EmergencyAlert(
            id="ALT-002", severity="CRITICAL", title="Duwamish Hazmat Standoff Active",
            message="Simulated particulate plume across SODO and Georgetown. Maintain standoff away from SIM-HZ-02.",
            sector="SODO / Duwamish", incident_id="INC-002", acknowledged=0, is_simulated=1, issued_at=_ts(12),
        ),
        EmergencyAlert(
            id="ALT-003", severity="WARNING", title="Beacon Hill Shelter at 100% Capacity",
            message="Jefferson Park Beacon Safe Haven (SHL-006) is FULL (440/440). Redirect arrivals to SHL-010 or SHL-009.",
            sector="Beacon Hill", incident_id=None, acknowledged=0, is_simulated=1, issued_at=_ts(17),
        ),
        EmergencyAlert(
            id="ALT-004", severity="WARNING", title="SR-520 Eastbound Lockout Advisory",
            message="Simulated signal failure on SR-520 floating bridge (SIM-HZ-03). Cross-lake traffic must use I-90 corridor.",
            sector="Montlake / Lake Washington", incident_id="INC-003", acknowledged=0, is_simulated=1, issued_at=_ts(24),
        ),
        EmergencyAlert(
            id="ALT-005", severity="ADVISORY", title="Eastside Citadel Microgrid Verified",
            message="Bellevue Meydenbauer Primary Citadel (SHL-008) reports nominal backup power and 558 open beds (demo telemetry).",
            sector="Bellevue", incident_id=None, acknowledged=1, is_simulated=1, issued_at=_ts(48),
        ),
    ]


def _scenario_rescue_requests(key: str) -> list[RescueRequest]:
    if key == "NORMAL":
        return []
    if key == "TSUNAMI":
        return [
            RescueRequest(
                id="911-T101", public_ref="SOS-T101", caller_label="Ferry Terminal Watch", is_anonymous=1,
                emergency_type="WATER_RESCUE", severity="CRITICAL", people_count=7,
                latitude=47.6026, longitude=-122.3388, location_label="Colman Dock Pier 52 (Simulated)",
                status="PENDING", notes="Stranded on upper loading platform; rising simulated surge. Boat + personnel requested.",
                scenario_key=key, is_simulated=1, created_at=_ts(9), updated_at=_ts(9),
            ),
            RescueRequest(
                id="911-T102", public_ref="SOS-T102", caller_label="Harbor Worker Group", is_anonymous=1,
                emergency_type="WATER_RESCUE", severity="HIGH", people_count=4,
                latitude=47.5812, longitude=-122.3522, location_label="Harbor Island North Slip (Simulated)",
                status="PENDING", notes="Cut off by flooded access road; requires water egress.",
                scenario_key=key, is_simulated=1, created_at=_ts(6), updated_at=_ts(6),
            ),
        ]
    if key == "EARTHQUAKE":
        return [
            RescueRequest(
                id="911-E101", public_ref="SOS-E101", caller_label="Anonymous Caller E101", is_anonymous=1,
                emergency_type="STRUCTURAL_COLLAPSE", severity="CRITICAL", people_count=6,
                latitude=47.6042, longitude=-122.3318, location_label="Pioneer Sq / 2nd Ave (Simulated)",
                status="PENDING", notes="Blocked stairwell in unreinforced brick building; medical team requested.",
                scenario_key=key, is_simulated=1, created_at=_ts(15), updated_at=_ts(15),
            ),
            RescueRequest(
                id="911-E102", public_ref="SOS-E102", caller_label="SODO Warehouse Crew", is_anonymous=1,
                emergency_type="MEDICAL_ASSIST", severity="HIGH", people_count=3,
                latitude=47.5762, longitude=-122.3340, location_label="SODO 1st Ave S (Simulated)",
                status="PENDING", notes="Minor crush injuries reported (demo); request rescue vehicle + supply kits.",
                scenario_key=key, is_simulated=1, created_at=_ts(11), updated_at=_ts(11),
            ),
        ]
    if key == "COMBINED":
        return [
            RescueRequest(
                id="911-C101", public_ref="SOS-C101", caller_label="Waterfront Pier Group", is_anonymous=1,
                emergency_type="WATER_RESCUE", severity="CRITICAL", people_count=8,
                latitude=47.6061, longitude=-122.3415, location_label="Bell St Pier 66 (Simulated)",
                status="PENDING", notes="Coastal inundation trapping civilians; request Rescue Boat.",
                scenario_key=key, is_simulated=1, created_at=_ts(14), updated_at=_ts(14),
            ),
            RescueRequest(
                id="911-C102", public_ref="SOS-C102", caller_label="First Hill Clinic Desk", is_anonymous=1,
                emergency_type="STRUCTURAL_COLLAPSE", severity="CRITICAL", people_count=12,
                latitude=47.6088, longitude=-122.3235, location_label="First Hill Madison St (Simulated)",
                status="PENDING", notes="Partial facade collapse blocking egress; request Medical Team + Vehicle.",
                scenario_key=key, is_simulated=1, created_at=_ts(10), updated_at=_ts(10),
            ),
            RescueRequest(
                id="911-C103", public_ref="SOS-C103", caller_label="Lincoln Park Trail Group", is_anonymous=1,
                emergency_type="WILDFIRE_EVAC", severity="HIGH", people_count=5,
                latitude=47.5390, longitude=-122.3880, location_label="Fauntleroy / Lincoln Park (Simulated)",
                status="PENDING", notes="Smoke isolation near west park edge; supply kits + vehicle extract requested.",
                scenario_key=key, is_simulated=1, created_at=_ts(7), updated_at=_ts(7),
            ),
        ]
    # INFRASTRUCTURE
    return [
        RescueRequest(
            id="911-I101", public_ref="SOS-I101", caller_label="Anonymous Group I101", is_anonymous=1,
            emergency_type="STRANDED_GROUP", severity="HIGH", people_count=5,
            latitude=47.6080, longitude=-122.3260, location_label="First Hill Boren Ave (Simulated)",
            status="PENDING", notes="Elderly residents stranded during elevator power failure; request Vehicle + 2 personnel.",
            scenario_key=key, is_simulated=1, created_at=_ts(19), updated_at=_ts(19),
        ),
    ]


def _scenario_shelter_overrides(key: str) -> dict[str, tuple[int, str]]:
    if key == "TSUNAMI":
        return {"SHL-007": (395, "LIMITED"), "SHL-001": (510, "OPERATIONAL")}
    if key == "EARTHQUAKE":
        return {"SHL-002": (210, "STANDBY"), "SHL-001": (540, "OPERATIONAL")}
    if key == "COMBINED":
        return {"SHL-002": (210, "STANDBY"), "SHL-007": (420, "LIMITED"), "SHL-005": (390, "LIMITED")}
    if key == "NORMAL":
        return {
            "SHL-001": (180, "OPERATIONAL"),
            "SHL-002": (120, "OPERATIONAL"),
            "SHL-003": (240, "OPERATIONAL"),
            "SHL-004": (110, "OPERATIONAL"),
            "SHL-005": (140, "OPERATIONAL"),
            "SHL-006": (160, "OPERATIONAL"),
            "SHL-007": (95, "OPERATIONAL"),
            "SHL-008": (210, "OPERATIONAL"),
            "SHL-009": (70, "OPERATIONAL"),
            "SHL-010": (105, "OPERATIONAL"),
            "SHL-011": (90, "OPERATIONAL"),
            "SHL-012": (60, "OPERATIONAL"),
        }
    return {}


def seed_dispatch_inventory(db: Session) -> None:
    """Idempotently seed exact demo inventory: 8 vehicles, 4 med teams, 3 boats, 24 personnel, 150 kits."""
    existing_unit = db.scalar(select(RescueUnit.id).limit(1))
    if existing_unit is None:
        units = [
            # 8 Rescue Vehicles
            RescueUnit(id="VEH-01", callsign="HAVEN-V1 (Heavy Rescue)", unit_type="VEHICLE", status="AVAILABLE", base_district="Queen Anne", current_lat=47.6222, current_lon=-122.3520),
            RescueUnit(id="VEH-02", callsign="HAVEN-V2 (4x4 Evac)", unit_type="VEHICLE", status="AVAILABLE", base_district="Capitol Hill", current_lat=47.6305, current_lon=-122.3160),
            RescueUnit(id="VEH-03", callsign="HAVEN-V3 (Utility)", unit_type="VEHICLE", status="AVAILABLE", base_district="University District", current_lat=47.6562, current_lon=-122.3075),
            RescueUnit(id="VEH-04", callsign="HAVEN-V4 (Transport)", unit_type="VEHICLE", status="AVAILABLE", base_district="Northgate", current_lat=47.7048, current_lon=-122.3245),
            RescueUnit(id="VEH-05", callsign="HAVEN-V5 (4x4 Evac)", unit_type="VEHICLE", status="AVAILABLE", base_district="Ballard", current_lat=47.6748, current_lon=-122.3755),
            RescueUnit(id="VEH-06", callsign="HAVEN-V6 (Heavy Rescue)", unit_type="VEHICLE", status="AVAILABLE", base_district="Bellevue", current_lat=47.6145, current_lon=-122.1950),
            RescueUnit(id="VEH-07", callsign="HAVEN-V7 (Transport)", unit_type="VEHICLE", status="AVAILABLE", base_district="Rainier Beach", current_lat=47.5245, current_lon=-122.2810),
            RescueUnit(id="VEH-08", callsign="HAVEN-V8 (Utility)", unit_type="VEHICLE", status="AVAILABLE", base_district="West Seattle", current_lat=47.5750, current_lon=-122.3850),
            # 4 Medical Response Teams
            RescueUnit(id="MED-01", callsign="MED-ALPHA", unit_type="MEDICAL_TEAM", status="AVAILABLE", base_district="Queen Anne", current_lat=47.6208, current_lon=-122.3490),
            RescueUnit(id="MED-02", callsign="MED-BRAVO", unit_type="MEDICAL_TEAM", status="AVAILABLE", base_district="Bellevue", current_lat=47.6160, current_lon=-122.1920),
            RescueUnit(id="MED-03", callsign="MED-CHARLIE", unit_type="MEDICAL_TEAM", status="AVAILABLE", base_district="University District", current_lat=47.6545, current_lon=-122.3030),
            RescueUnit(id="MED-04", callsign="MED-DELTA", unit_type="MEDICAL_TEAM", status="AVAILABLE", base_district="Shoreline", current_lat=47.7555, current_lon=-122.3410),
            # 3 Rescue Boats
            RescueUnit(id="BOT-01", callsign="MARINER-1 (Elliott Bay)", unit_type="BOAT", status="AVAILABLE", base_district="Waterfront", current_lat=47.6122, current_lon=-122.3568),
            RescueUnit(id="BOT-02", callsign="MARINER-2 (West Seattle)", unit_type="BOAT", status="AVAILABLE", base_district="West Seattle", current_lat=47.5842, current_lon=-122.3885),
            RescueUnit(id="BOT-03", callsign="MARINER-3 (Lake Wash.)", unit_type="BOAT", status="AVAILABLE", base_district="Mercer Island", current_lat=47.5905, current_lon=-122.2385),
        ]
        db.add_all(units)

    if db.get(ResourcePool, "personnel") is None:
        db.add(ResourcePool(key="personnel", label="Rescue Personnel", unit_label="responders", total=24, allocated=0))
    if db.get(ResourcePool, "supply_kits") is None:
        db.add(ResourcePool(key="supply_kits", label="Emergency Supply Kits", unit_label="kits", total=150, allocated=0))
    if db.get(AppState, "active_scenario") is None:
        db.add(AppState(key="active_scenario", value=DEFAULT_SCENARIO))

    existing_req = db.scalar(select(RescueRequest.id).limit(1))
    if existing_req is None:
        db.add_all(_scenario_rescue_requests(DEFAULT_SCENARIO))

    db.commit()


def get_active_scenario(db: Session) -> str:
    row = db.get(AppState, "active_scenario")
    if row is None or row.value not in SCENARIO_META:
        return DEFAULT_SCENARIO
    return row.value


def activate_scenario(db: Session, scenario_key: str, actor: str = "DEMO-CMD") -> dict[str, Any]:
    """Atomically swap incidents, alerts, shelter baselines, rescue inventory & requests."""
    if scenario_key not in SCENARIO_META:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown scenario '{scenario_key}'. Expected one of {sorted(SCENARIO_META)}.",
        )
    now = datetime.now(UTC)
    if db.in_transaction():
        db.commit()
    db.execute(text("BEGIN IMMEDIATE"))
    try:
        # 1. Update app_state
        state = db.get(AppState, "active_scenario")
        if state is None:
            db.add(AppState(key="active_scenario", value=scenario_key, updated_at=now))
        else:
            state.value = scenario_key
            state.updated_at = now

        # 2. Clear & repopulate alerts, incidents, allocations, requests, routes
        db.execute(delete(DispatchAllocation))
        db.execute(delete(RescueRequest))
        db.execute(delete(EmergencyAlert))
        db.execute(delete(DisasterIncident))
        db.execute(delete(EvacuationRoute))
        db.execute(delete(RouteCache))

        incidents = _scenario_incidents(scenario_key)
        alerts = _scenario_alerts(scenario_key)
        requests = _scenario_rescue_requests(scenario_key)
        db.add_all(incidents)
        db.add_all(alerts)
        db.add_all(requests)

        # 3. Reset rescue units & countable pools cleanly for deterministic replay
        for u in db.scalars(select(RescueUnit)):
            u.status = "AVAILABLE"
            u.assigned_request_id = None
            u.updated_at = now
        for pool in db.scalars(select(ResourcePool)):
            pool.allocated = 0
            pool.updated_at = now

        # 4. Reset shelters to deterministic baseline + scenario overrides
        overrides = _scenario_shelter_overrides(scenario_key)
        for shl in db.scalars(select(Shelter)):
            base_occ, base_stat = BASELINE_SHELTER_STATE.get(shl.id, (shl.occupied_capacity, "OPERATIONAL"))
            occ, stat = overrides.get(shl.id, (base_occ, base_stat))
            shl.occupied_capacity = min(shl.total_capacity, max(0, occ))
            shl.status = stat
            shl.updated_at = now

        meta = SCENARIO_META[scenario_key]
        db.add(
            SystemActivity(
                event_type="SCENARIO_ACTIVATED",
                actor=actor,
                summary=f"Operation Doomfall switched to {meta['name']} ({len(incidents)} hazard zone(s), {len(requests)} rescue call(s)).",
                entity_ref=scenario_key,
                severity="CRITICAL" if meta["severity_level"] == "CRITICAL" else "INFO",
                created_at=now,
            )
        )
        db.commit()

        affected_pop = sum(i.estimated_affected_population for i in incidents)
        return {
            "active_scenario": scenario_key,
            "name": meta["name"],
            "message": f"Activated scenario '{meta['name']}'. Map, shelters, routing, alerts, and Smart 911 inventory synchronized.",
            "active_incidents_count": len(incidents),
            "open_rescue_requests_count": len(requests),
            "affected_population_total": affected_pop,
        }
    except Exception:
        db.rollback()
        raise


def cleanup_doomfall_demo_registrations(db: Session) -> int:
    """Remove ONLY isolated [DOOMFALL-DEMO] registrations without touching unrelated records."""
    stmt = delete(DisplacedRegistration).where(
        DisplacedRegistration.origin_location.contains(DOOMFALL_DEMO_TAG)
        | DisplacedRegistration.priority_needs.contains(DOOMFALL_DEMO_TAG)
    )
    res = db.execute(stmt)
    return int(res.rowcount or 0)


def init_doomfall_demo(db: Session, actor: str = "DOOMFALL-DEMO") -> dict[str, Any]:
    """Idempotently initialize Operation Doomfall demonstration state (no duplicate records)."""
    if db.in_transaction():
        db.commit()
    removed = cleanup_doomfall_demo_registrations(db)
    db.commit()
    result = activate_scenario(db, "COMBINED", actor=actor)
    result["message"] = (
        f"Operation Doomfall simulation initialized ({result['active_incidents_count']} hazard zones, "
        f"cleaned {removed} prior demo registration(s))."
    )
    return result


def reset_doomfall_demo(
    db: Session,
    *,
    restore_scenario: str = DEFAULT_SCENARIO,
    actor: str = "DOOMFALL-DEMO",
) -> dict[str, Any]:
    """Cleanly restore pre-demo scenario, shelter capacities, rescue inventory, and remove demo rows."""
    target_key = restore_scenario if restore_scenario in SCENARIO_META else DEFAULT_SCENARIO
    if db.in_transaction():
        db.commit()
    removed = cleanup_doomfall_demo_registrations(db)
    db.commit()
    result = activate_scenario(db, target_key, actor=actor)
    result["message"] = (
        f"Operation Doomfall reset complete. Restored '{result['name']}', released rescue inventory, "
        f"and removed {removed} isolated demo registration(s)."
    )
    return result
