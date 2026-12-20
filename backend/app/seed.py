"""Geographically grounded demonstration seed data (Greater Seattle / Puget Sound metro)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    DisplacedRegistration,
    EvacuationZone,
    GatheringPoint,
    PopulationOverlay,
    SafeZone,
    Shelter,
    SimState,
    SystemActivity,
)
from app.services.scenarios import (
    DEFAULT_SCENARIO,
    activate_scenario,
    seed_dispatch_inventory,
)


def _ts(minutes_ago: int) -> datetime:
    return datetime.now(UTC) - timedelta(minutes=minutes_ago)


def _square_polygon(lat: float, lon: float, size: float = 0.018) -> str:
    half = size
    return json.dumps(
        {
            "type": "Polygon",
            "coordinates": [
                [
                    [lon - half, lat - half],
                    [lon + half, lat - half],
                    [lon + half, lat + half],
                    [lon - half, lat + half],
                    [lon - half, lat - half],
                ]
            ],
        }
    )


def seed_evacuation_zones(db: Session) -> None:
    """Idempotently seed seven simulated Seattle-area population zones."""
    zones = [
        ("EVZ-01", "Central Waterfront", "Belltown", 47.6092, -122.3408, 2800, 520, 1),
        ("EVZ-02", "Capitol Hill High Ridge", "Capitol Hill", 47.6245, -122.3182, 1900, 310, 1),
        ("EVZ-03", "University Corridor", "University District", 47.6598, -122.3145, 2200, 440, 1),
        ("EVZ-04", "Northgate Transit Sector", "Northgate", 47.7056, -122.3231, 1600, 280, 1),
        ("EVZ-05", "West Seattle Junction", "West Seattle", 47.5612, -122.3867, 2400, 590, 0),
        ("EVZ-06", "Rainier and Georgetown", "South Seattle", 47.5415, -122.3208, 2100, 460, 1),
        ("EVZ-07", "Lake City North", "Lake City", 47.7072, -122.2955, 1750, 250, 1),
    ]
    for zone_id, name, district, lat, lon, population, vulnerable, comms in zones:
        if db.get(EvacuationZone, zone_id) is None:
            db.add(
                EvacuationZone(
                    id=zone_id,
                    name=name,
                    district=district,
                    polygon_geojson=_square_polygon(lat, lon),
                    latitude=lat,
                    longitude=lon,
                    population=population,
                    vulnerable_count=vulnerable,
                    status="MONITOR",
                    comms_reachable=comms,
                    is_simulated=1,
                )
            )
    db.commit()


def seed_database(db: Session) -> None:
    """Idempotently populate shelters, safe zones, overlays, scenario data & rescue inventory."""
    existing = db.scalar(select(Shelter.id).limit(1))
    if existing is None:
        shelters = [
            Shelter(
                id="SHL-001", name="Seattle Center Armory Command Shelter", district="Queen Anne",
                address="305 Harrison St, Seattle, WA 98109", latitude=47.6215, longitude=-122.3509,
                total_capacity=650, occupied_capacity=482,
                facilities_json=json.dumps(["Medical Triage", "Backup Power", "Potable Water", "Comms Relay", "Accessible Entry"]),
                status="OPERATIONAL", power_source="Diesel Microgrid (72h)", contact_channel="VHF Ch 16 / 156.8 MHz",
                updated_at=_ts(6),
            ),
            Shelter(
                id="SHL-002", name="Volunteer Park Conservatory Staging Hub", district="Capitol Hill",
                address="1400 E Galer St, Seattle, WA 98112", latitude=47.6324, longitude=-122.3149,
                total_capacity=380, occupied_capacity=334,
                facilities_json=json.dumps(["First Aid", "Potable Water", "Solar Battery Array", "Family Zone"]),
                status="LIMITED", power_source="Solar + Battery Bank", contact_channel="VHF Ch 12",
                updated_at=_ts(11),
            ),
            Shelter(
                id="SHL-003", name="UW Husky Union Relief Facility", district="University District",
                address="4001 E Stevens Way NE, Seattle, WA 98195", latitude=47.6553, longitude=-122.3052,
                total_capacity=900, occupied_capacity=615,
                facilities_json=json.dumps(["Medical Triage", "Backup Power", "Food Service", "Potable Water", "Comms Relay", "ADA Support"]),
                status="OPERATIONAL", power_source="Campus Cogeneration Grid", contact_channel="VHF Ch 09",
                updated_at=_ts(4),
            ),
            Shelter(
                id="SHL-004", name="Northgate Civic Evacuation Center", district="Northgate",
                address="10510 5th Ave NE, Seattle, WA 98125", latitude=47.7056, longitude=-122.3231,
                total_capacity=520, occupied_capacity=298,
                facilities_json=json.dumps(["Potable Water", "Backup Power", "Transit Shuttle Bay", "Pet Friendly"]),
                status="OPERATIONAL", power_source="Natural Gas Generator", contact_channel="VHF Ch 14",
                updated_at=_ts(9),
            ),
            Shelter(
                id="SHL-005", name="Ballard High School Refuge Annex", district="Ballard",
                address="1418 NW 65th St, Seattle, WA 98117", latitude=47.6763, longitude=-122.3746,
                total_capacity=410, occupied_capacity=362,
                facilities_json=json.dumps(["First Aid", "Food Service", "Family Zone", "Potable Water"]),
                status="LIMITED", power_source="Dual Fuel Generator", contact_channel="VHF Ch 18",
                updated_at=_ts(15),
            ),
            Shelter(
                id="SHL-006", name="Jefferson Park Beacon Safe Haven", district="Beacon Hill",
                address="3801 Beacon Ave S, Seattle, WA 98108", latitude=47.5701, longitude=-122.3114,
                total_capacity=440, occupied_capacity=440,
                facilities_json=json.dumps(["Medical Triage", "Potable Water", "Food Service"]),
                status="FULL", power_source="Backup Microgrid", contact_channel="VHF Ch 22",
                updated_at=_ts(3),
            ),
            Shelter(
                id="SHL-007", name="West Seattle Ridge Shelter", district="West Seattle",
                address="3000 California Ave SW, Seattle, WA 98116", latitude=47.5758, longitude=-122.3865,
                total_capacity=460, occupied_capacity=244,
                facilities_json=json.dumps(["Medical Triage", "Backup Power", "Potable Water", "Ferry Liaison", "Accessible Entry"]),
                status="OPERATIONAL", power_source="Marine Diesel Gen", contact_channel="VHF Ch 16",
                updated_at=_ts(8),
            ),
            Shelter(
                id="SHL-008", name="Bellevue Meydenbauer Primary Citadel", district="Bellevue",
                address="11100 NE 6th St, Bellevue, WA 98004", latitude=47.6152, longitude=-122.1932,
                total_capacity=1100, occupied_capacity=542,
                facilities_json=json.dumps(["Medical Triage", "Surgical Unit", "Backup Power", "Food Service", "Comms Relay", "Helipad"]),
                status="OPERATIONAL", power_source="Isolated Eastside Grid", contact_channel="VHF Ch 06 / Satlink",
                updated_at=_ts(2),
            ),
            Shelter(
                id="SHL-009", name="Mercer Island Civic Shelter", district="Mercer Island",
                address="8236 SE 24th St, Mercer Island, WA 98040", latitude=47.5889, longitude=-122.2266,
                total_capacity=340, occupied_capacity=188,
                facilities_json=json.dumps(["Potable Water", "Backup Power", "First Aid", "Bridge Staging"]),
                status="OPERATIONAL", power_source="Diesel Microgrid", contact_channel="VHF Ch 11",
                updated_at=_ts(19),
            ),
            Shelter(
                id="SHL-010", name="Rainier Beach South Corridor Hub", district="Rainier Beach",
                address="8825 Rainier Ave S, Seattle, WA 98118", latitude=47.5236, longitude=-122.2797,
                total_capacity=500, occupied_capacity=295,
                facilities_json=json.dumps(["Food Service", "Potable Water", "Backup Power", "Accessible Entry", "Family Zone"]),
                status="OPERATIONAL", power_source="Solar + Diesel Hybrid", contact_channel="VHF Ch 20",
                updated_at=_ts(14),
            ),
            Shelter(
                id="SHL-011", name="Shoreline North Regional Complex", district="Shoreline",
                address="17500 Midvale Ave N, Shoreline, WA 98133", latitude=47.7565, longitude=-122.3422,
                total_capacity=680, occupied_capacity=212,
                facilities_json=json.dumps(["Medical Triage", "Backup Power", "Food Service", "Logistics Depot", "Pet Friendly"]),
                status="OPERATIONAL", power_source="Redundant Substation", contact_channel="VHF Ch 08",
                updated_at=_ts(7),
            ),
            Shelter(
                id="SHL-012", name="Renton Highland Emergency Depot", district="Renton",
                address="1715 Maple Valley Hwy, Renton, WA 98057", latitude=47.4841, longitude=-122.1984,
                total_capacity=560, occupied_capacity=145,
                facilities_json=json.dumps(["Food Service", "Logistics Depot", "Potable Water", "Backup Power"]),
                status="OPERATIONAL", power_source="Diesel Microgrid", contact_channel="VHF Ch 24",
                updated_at=_ts(21),
            ),
        ]

        safe_zones = [
            SafeZone(id="SZ-001", name="Eastside Primary Citadel Perimeter", district="Bellevue", latitude=47.6152, longitude=-122.1932, radius_meters=850, security_tier="TIER_1", description="Isolated power microgrid, primary triage center, and eastbound logistics air-link staging."),
            SafeZone(id="SZ-002", name="Seattle Center North Campus Zone", district="Queen Anne", latitude=47.6215, longitude=-122.3509, radius_meters=520, security_tier="TIER_1", description="Reinforced urban assembly plaza with medical triage and municipal radio relay."),
            SafeZone(id="SZ-003", name="Shoreline North Corridor Staging", district="Shoreline", latitude=47.7565, longitude=-122.3422, radius_meters=720, security_tier="TIER_2", description="Low-density northern perimeter connected to SR-99 supply convoys."),
            SafeZone(id="SZ-004", name="West Seattle Ferry Evacuation Pier", district="West Seattle", latitude=47.5815, longitude=-122.3895, radius_meters=480, security_tier="STAGING", description="Secondary maritime egress point supporting auxiliary transport across Elliott Bay."),
        ]

        overlays = [
            PopulationOverlay(id="POP-001", label="Belltown & Pioneer Square Displacement", latitude=47.6092, longitude=-122.3408, estimated_displaced=4200, density_level="HIGH", radius_meters=850),
            PopulationOverlay(id="POP-002", label="Capitol Hill Residential Outflow", latitude=47.6245, longitude=-122.3182, estimated_displaced=3150, density_level="HIGH", radius_meters=780),
            PopulationOverlay(id="POP-003", label="Georgetown & South Park Shelter-Seeking", latitude=47.5415, longitude=-122.3208, estimated_displaced=1850, density_level="MEDIUM", radius_meters=740),
            PopulationOverlay(id="POP-004", label="University District Student Transit Cluster", latitude=47.6598, longitude=-122.3145, estimated_displaced=2640, density_level="MEDIUM", radius_meters=820),
            PopulationOverlay(id="POP-005", label="Lake City & Meadowbrook Sector", latitude=47.7072, longitude=-122.2955, estimated_displaced=1490, density_level="LOW", radius_meters=760),
        ]

        registrations = [
            DisplacedRegistration(id="REG-1001", public_ref="HVN-4A19", display_name="Elena Vance", is_anonymous=0, group_size=4, origin_location="Belltown, 3rd Ave & Bell St", shelter_id="SHL-001", status="CHECKED_IN", priority_needs="Infant supplies, potable water", capacity_held=1, registered_at=_ts(110), updated_at=_ts(82)),
            DisplacedRegistration(id="REG-1002", public_ref="HVN-7C04", display_name="Anonymous Group 7C04", is_anonymous=1, group_size=6, origin_location="First Hill, Madison St", shelter_id="SHL-008", status="IN_TRANSIT", priority_needs="Mobility access, insulin refrigeration", capacity_held=1, registered_at=_ts(65), updated_at=_ts(24)),
            DisplacedRegistration(id="REG-1003", public_ref="HVN-2E88", display_name="Marcus Chen", is_anonymous=0, group_size=3, origin_location="South Lake Union, Mercer St", shelter_id="SHL-003", status="CHECKED_IN", priority_needs="General Shelter", capacity_held=1, registered_at=_ts(52), updated_at=_ts(35)),
            DisplacedRegistration(id="REG-1004", public_ref="HVN-9D51", display_name="Priya Nair", is_anonymous=0, group_size=5, origin_location="Montlake, E Roanoke St", shelter_id="SHL-008", status="CHECKED_IN", priority_needs="Medical Triage, elderly assistance", capacity_held=1, registered_at=_ts(44), updated_at=_ts(18)),
            DisplacedRegistration(id="REG-1005", public_ref="HVN-5B32", display_name="Anonymous Group 5B32", is_anonymous=1, group_size=8, origin_location="Georgetown, Airport Way S", shelter_id="SHL-010", status="IN_TRANSIT", priority_needs="Respiratory screening, blankets", capacity_held=1, registered_at=_ts(28), updated_at=_ts(10)),
            DisplacedRegistration(id="REG-1006", public_ref="HVN-8F10", display_name="David Kowalski", is_anonymous=0, group_size=2, origin_location="Ballard, Market St", shelter_id="SHL-004", status="PENDING", priority_needs="Transit shuttle", capacity_held=1, registered_at=_ts(16), updated_at=_ts(16)),
        ]

        activity = [
            SystemActivity(event_type="SYSTEM_BOOT", actor="HAVEN-CORE", summary="Initialized Greater Seattle sector with Operation Doomfall engine & Smart 911 inventory.", entity_ref=None, severity="INFO", created_at=_ts(145)),
        ]

        db.add_all(shelters)
        db.add_all(safe_zones)
        db.add_all(overlays)
        db.add_all(registrations)
        db.add_all(activity)
        db.commit()

        seed_dispatch_inventory(db)
        activate_scenario(db, DEFAULT_SCENARIO, actor="HAVEN-BOOT")
    else:
        # Upgrading existing v1 DB: preserve shelters & registrations, ensure new inventory exists
        seed_dispatch_inventory(db)

    seed_evacuation_zones(db)
    if db.get(SimState, "SIMULATION") is None:
        db.add(SimState(id="SIMULATION", tick=0, threat_level=1, auto_tick=0))
        db.commit()
    gathering_points = [
        ("GP-01", "Seattle Center Assembly Point", 47.6215, -122.3509, 480, 210),
        ("GP-02", "Bellevue Civic Gathering Point", 47.6152, -122.1932, 650, 320),
        ("GP-03", "West Seattle Ferry Staging", 47.5815, -122.3895, 420, 180),
    ]
    for point_id, name, lat, lon, capacity, scanner_count in gathering_points:
        if db.get(GatheringPoint, point_id) is None:
            db.add(
                GatheringPoint(
                    id=point_id,
                    name=name,
                    latitude=lat,
                    longitude=lon,
                    check_ins=0,
                    scanner_count=scanner_count,
                    detection_rate=0.75,
                    capacity=capacity,
                )
            )
    db.commit()
