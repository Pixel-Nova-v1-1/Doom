"""Strict hazard-aware road-based evacuation routing via OSRM & buffered Shapely validation.

Workflow:
1. Fetch candidate road routes from OSRM.
2. Buffer every active block_routing hazard polygon using its hazard-type-specific buffer:
   - TSUNAMI: 120m coastal exclusion
   - EARTHQUAKE: 80m structural debris buffer
   - WILDFIRE: 350m thermal/smoke exclusion
   - INFRASTRUCTURE: 60m corridor closure
3. Reject ANY route intersecting prohibited buffered polygons (REJECTED_HAZARD).
4. If no initial route is valid, probe multi-ring avoidance waypoints outside the hazard union.
5. Rank strictly VALID_CLEAR routes by travel duration.
6. If zero valid routes exist, return status='NO_SAFE_ROUTE' and recommended_route_id=None.
   Never recommend a route crossing a prohibited hazard; never fabricate an alternative.
"""

from __future__ import annotations

import hashlib
import json
import math
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from shapely import transform as shapely_transform_coords
from shapely.geometry import LineString, shape
from shapely.ops import unary_union
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import DisasterIncident, EvacuationRoute, RouteCache, Shelter, SystemActivity
from app.schemas import HazardIntersection, PlannedRouteOption, RoutePlanResponse
from app.services.scenarios import get_active_scenario

METERS_PER_DEG_LAT = 111_132.0


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Straight-line distance strictly for reference display when OSRM is unavailable."""
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)), 2)


def _to_local_meters_transform(ref_lat: float):
    cos_lat = math.cos(math.radians(ref_lat))

    def _proj(coords):
        out = coords.copy()
        out[:, 0] = coords[:, 0] * METERS_PER_DEG_LAT * cos_lat
        out[:, 1] = coords[:, 1] * METERS_PER_DEG_LAT
        return out

    return _proj


def _check_hazard_intersections(
    route_coords_lonlat: list[list[float]],
    incidents: list[DisasterIncident],
) -> list[HazardIntersection]:
    """Validate route LineString against hazard-type-buffered Shapely polygons."""
    if len(route_coords_lonlat) < 2:
        return []
    line = LineString(route_coords_lonlat)
    ref_lat = route_coords_lonlat[0][1]
    proj = _to_local_meters_transform(ref_lat)
    line_m = shapely_transform_coords(line, proj)

    hits: list[HazardIntersection] = []
    for inc in incidents:
        if inc.status not in {"ACTIVE", "MONITORING"} or not inc.block_routing:
            continue
        try:
            poly = shape(json.loads(inc.polygon_geojson))
        except (json.JSONDecodeError, ValueError, TypeError):
            continue
        if not poly.is_valid:
            poly = poly.buffer(0)
        poly_m = shapely_transform_coords(poly, proj)
        buf_m = max(0, int(inc.buffer_meters or 0))
        buffered_m = poly_m.buffer(buf_m) if buf_m > 0 else poly_m
        if line_m.intersects(buffered_m):
            overlap_m = line_m.intersection(buffered_m).length
            hits.append(
                HazardIntersection(
                    incident_id=inc.id,
                    code=inc.code,
                    title=inc.title,
                    hazard_type=inc.hazard_type,
                    severity=inc.severity,
                    buffer_meters=buf_m,
                    overlap_km=round(overlap_m / 1000.0, 2),
                )
            )
    return hits


def _call_osrm(
    coords: list[tuple[float, float]],
    *,
    alternatives: bool = True,
    timeout: float | None = None,
) -> list[dict[str, Any]]:
    coord_path = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in coords)
    url = f"{settings.osrm_base_url}/route/v1/driving/{coord_path}"
    params = {
        "overview": "full",
        "geometries": "geojson",
        "alternatives": "true" if alternatives else "false",
        "steps": "true",
    }
    headers = {"User-Agent": "HAVEN-Evacuation-Doomfall/2.0"}
    with httpx.Client(timeout=timeout or settings.osrm_timeout_seconds, follow_redirects=False) as client:
        resp = client.get(url, params=params, headers=headers)
        resp.raise_for_status()
        payload = resp.json()

    if not isinstance(payload, dict) or payload.get("code") != "Ok":
        raise RuntimeError(
            f"OSRM returned status: {payload.get('code') if isinstance(payload, dict) else 'invalid'}"
        )
    routes = payload.get("routes")
    if not isinstance(routes, list) or not routes:
        raise RuntimeError("OSRM returned no drivable routes.")
    return routes


def _extract_steps(route_obj: dict[str, Any]) -> list[dict[str, Any]]:
    steps_out: list[dict[str, Any]] = []
    legs = route_obj.get("legs", [])[:4]
    last_leg_idx = len(legs) - 1
    for leg_idx, leg in enumerate(legs):
        for step in leg.get("steps", [])[:20]:
            maneuver = step.get("maneuver") or {}
            name = step.get("name") or "Connector road"
            m_type = maneuver.get("type") or "continue"
            mod = maneuver.get("modifier") or ""
            dist_m = float(step.get("distance") or 0.0)
            if m_type == "arrive":
                if leg_idx < last_leg_idx:
                    continue
                text = "Arrive at destination shelter"
            elif m_type == "depart":
                text = f"Continue detour via {name}" if leg_idx > 0 else f"Depart via {name}"
            else:
                direction = f" {mod}" if mod else ""
                text = f"{m_type.capitalize()}{direction} onto {name}"
            steps_out.append({"instruction": text, "distance_m": round(dist_m)})
    return steps_out[:16]


def _build_option(
    raw_route: dict[str, Any],
    incidents: list[DisasterIncident],
    *,
    label: str,
    is_alternative: bool,
    waypoints_used: list[dict[str, float]] | None = None,
) -> PlannedRouteOption | None:
    geom = raw_route.get("geometry")
    if not isinstance(geom, dict) or geom.get("type") != "LineString":
        return None
    coords = geom.get("coordinates")
    if not isinstance(coords, list) or len(coords) < 2:
        return None

    hits = _check_hazard_intersections(coords, incidents)
    distance_km = round(float(raw_route.get("distance", 0.0)) / 1000.0, 2)
    duration_min = round(float(raw_route.get("duration", 0.0)) / 60.0, 1)

    if hits:
        hazard_status = "INTERSECTS_HAZARD"
        validation_status = "REJECTED_HAZARD"
        details = ", ".join(
            f"{h.code} ({h.hazard_type}, {h.buffer_meters}m buffer, {h.overlap_km} km overlap)"
            for h in hits
        )
        rejection_reason = f"Rejected: enters prohibited simulated hazard zone — {details}."
        hazard_note = f"UNSAFE — {rejection_reason}"
    else:
        hazard_status = "NO_KNOWN_SIMULATED_HAZARDS"
        validation_status = "VALID_CLEAR"
        rejection_reason = None
        hazard_note = (
            "Cleared all active simulated hazard polygons and type-specific buffers. "
            "This is NOT a guarantee of real-world road safety."
        )

    return PlannedRouteOption(
        id=f"RTE-{secrets.token_hex(4).upper()}",
        label=label,
        is_alternative=is_alternative,
        distance_km=distance_km,
        duration_minutes=duration_min,
        hazard_status=hazard_status,  # type: ignore[arg-type]
        validation_status=validation_status,  # type: ignore[arg-type]
        rejection_reason=rejection_reason,
        hazard_note=hazard_note,
        intersecting_incidents=hits,
        geometry=geom,
        routing_provider="OSRM",
        waypoints_used=waypoints_used or [],
        steps=_extract_steps(raw_route),
    )


def _compute_avoidance_waypoints(
    origin_lat: float,
    origin_lon: float,
    dest_lat: float,
    dest_lon: float,
    blocking_incidents: list[DisasterIncident],
) -> list[tuple[float, float]]:
    """Compute candidate multi-ring detour waypoints around intersecting hazard polygons."""
    polys = []
    for inc in blocking_incidents:
        try:
            p = shape(json.loads(inc.polygon_geojson))
            if not p.is_valid:
                p = p.buffer(0)
            polys.append(p)
        except (json.JSONDecodeError, ValueError, TypeError):
            continue
    if not polys:
        return []

    combined = unary_union(polys)
    minx, miny, maxx, maxy = combined.bounds
    cx = (minx + maxx) / 2.0
    cy = (miny + maxy) / 2.0
    dx = dest_lon - origin_lon
    dy = dest_lat - origin_lat

    pad_x = max(0.012, (maxx - minx) * 0.45)
    pad_y = max(0.012, (maxy - miny) * 0.45)

    # Generate perpendicular + outer-ring waypoints prioritizing land-side Seattle corridors (east/north/south)
    if abs(dy) >= abs(dx):
        return [
            (maxx + pad_x, cy),
            (maxx + pad_x * 1.9, cy),
            (minx - pad_x, cy),
            (maxx + pad_x, (origin_lat + dest_lat) / 2.0),
        ]
    return [
        (cx, miny - pad_y),
        (cx, maxy + pad_y),
        (cx, miny - pad_y * 1.9),
        (cx, maxy + pad_y * 1.9),
    ]


def _hazard_version(incidents: list[DisasterIncident]) -> str:
    """Build a deterministic cache invalidation key from active hazard state."""
    parts = [
        f"{inc.id}:{inc.status}:{inc.polygon_geojson}:{inc.buffer_meters}:{inc.updated_at.isoformat()}"
        for inc in sorted(incidents, key=lambda row: row.id)
        if inc.status in {"ACTIVE", "MONITORING"} and inc.block_routing
    ]
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()


def _route_cache_key(
    origin_lat: float,
    origin_lon: float,
    destination_shelter_id: str,
    hazard_version: str,
) -> str:
    return (
        f"{origin_lat:.5f},{origin_lon:.5f}:"
        f"{destination_shelter_id}:{hazard_version}"
    )


def _read_route_cache(
    db: Session,
    key: str,
    hazard_version: str,
) -> RoutePlanResponse | None:
    row = db.scalar(select(RouteCache).where(RouteCache.key == key))
    if row is None or row.hazard_version != hazard_version:
        return None
    expires_at = row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if expires_at <= datetime.now(UTC):
        db.delete(row)
        db.commit()
        return None
    try:
        return RoutePlanResponse.model_validate_json(row.response_json)
    except (ValueError, TypeError):
        return None


def _write_route_cache(
    db: Session,
    key: str,
    hazard_version: str,
    response: RoutePlanResponse,
) -> None:
    expires_at = datetime.now(UTC) + timedelta(minutes=20)
    row = db.get(RouteCache, key)
    payload = response.model_dump_json()
    if row is None:
        db.add(
            RouteCache(
                key=key,
                hazard_version=hazard_version,
                response_json=payload,
                expires_at=expires_at,
            )
        )
    else:
        row.hazard_version = hazard_version
        row.response_json = payload
        row.expires_at = expires_at
    db.commit()


def _demo_unavailable_fallback(
    *,
    scenario: str,
    origin_label: str,
    origin_lat: float,
    origin_lon: float,
    shelter: Shelter,
    straight_km: float,
    disclaimer: str,
) -> RoutePlanResponse:
    """Precomputed demo fallback; it is explicitly not a drivable route."""
    return RoutePlanResponse(
        status="UNAVAILABLE",
        active_scenario=scenario,
        routing_provider="OSRM",
        fallback_mode=True,
        disclaimer=disclaimer,
        origin_label=origin_label,
        origin_lat=origin_lat,
        origin_lon=origin_lon,
        destination_shelter_id=shelter.id,
        destination_label=shelter.name,
        destination_lat=shelter.latitude,
        destination_lon=shelter.longitude,
        straight_line_reference_km=straight_km,
        recommended_route_id=None,
        routes=[],
        rejected_routes=[],
        unavailable_reason=(
            "Precomputed demo fallback is active because OSRM is unavailable. "
            f"The reference straight-line distance is {straight_km} km, NOT a drivable road route."
        ),
    )


def plan_evacuation_route(
    db: Session,
    *,
    origin_lat: float,
    origin_lon: float,
    origin_label: str,
    shelter: Shelter,
    incidents: list[DisasterIncident],
    avoid_hazards: bool = True,
    save_corridor: bool = False,
) -> RoutePlanResponse:
    """Strictly validate candidate road routes against buffered hazard polygons."""
    scenario = get_active_scenario(db)
    disclaimer = (
        "Routes use live OpenStreetMap road geometry via OSRM strictly validated against simulated "
        "hazard polygons with type-specific exclusion buffers. Rejected routes cross prohibited zones "
        "and are shown ONLY for operator explanation. Clearing simulated hazards does NOT guarantee "
        "real-world road safety."
    )
    straight_km = haversine_km(origin_lat, origin_lon, shelter.latitude, shelter.longitude)
    hazard_version = _hazard_version(incidents)
    cache_key = _route_cache_key(
        origin_lat,
        origin_lon,
        shelter.id,
        hazard_version,
    )
    cached = _read_route_cache(db, cache_key, hazard_version)
    if cached is not None:
        return cached

    try:
        primary_raw_list = _call_osrm(
            [(origin_lon, origin_lat), (shelter.longitude, shelter.latitude)],
            alternatives=True,
        )
    except (httpx.HTTPError, RuntimeError, ValueError):
        return _demo_unavailable_fallback(
            scenario=scenario,
            origin_label=origin_label,
            origin_lat=origin_lat,
            origin_lon=origin_lon,
            shelter=shelter,
            straight_km=straight_km,
            disclaimer=disclaimer,
        )

    candidates: list[PlannedRouteOption] = []
    seen_signatures: set[tuple[int, float]] = set()

    for idx, raw in enumerate(primary_raw_list[:3]):
        label = "Primary Road Route" if idx == 0 else f"OSRM Alternate {idx}"
        opt = _build_option(raw, incidents, label=label, is_alternative=(idx > 0))
        if opt is None:
            continue
        sig = (len(opt.geometry.get("coordinates", [])), opt.distance_km)
        if sig in seen_signatures:
            continue
        seen_signatures.add(sig)
        candidates.append(opt)

    valid_routes = [o for o in candidates if o.validation_status == "VALID_CLEAR"]

    # If no valid direct/alternate route exists and avoidance requested, probe detour waypoints.
    if avoid_hazards and not valid_routes and candidates:
        hit_ids = {h.incident_id for opt in candidates for h in opt.intersecting_incidents}
        hit_incs = [i for i in incidents if i.id in hit_ids]
        waypoints = _compute_avoidance_waypoints(
            origin_lat, origin_lon, shelter.latitude, shelter.longitude, hit_incs
        )
        for wp_idx, (wp_lon, wp_lat) in enumerate(waypoints):
            try:
                detour_raw = _call_osrm(
                    [
                        (origin_lon, origin_lat),
                        (wp_lon, wp_lat),
                        (shelter.longitude, shelter.latitude),
                    ],
                    alternatives=False,
                    timeout=min(5.0, settings.osrm_timeout_seconds),
                )
                d_opt = _build_option(
                    detour_raw[0],
                    incidents,
                    label=f"Hazard-Avoidance Detour {chr(65 + wp_idx)}",
                    is_alternative=True,
                    waypoints_used=[{"lat": round(wp_lat, 5), "lon": round(wp_lon, 5)}],
                )
                if d_opt is None:
                    continue
                sig = (len(d_opt.geometry.get("coordinates", [])), d_opt.distance_km)
                if sig in seen_signatures:
                    continue
                seen_signatures.add(sig)
                candidates.append(d_opt)
                if d_opt.validation_status == "VALID_CLEAR":
                    valid_routes.append(d_opt)
                    # Stop after finding 2 clean valid detours to keep latency fast
                    if len(valid_routes) >= 2:
                        break
            except (httpx.HTTPError, RuntimeError, ValueError):
                continue

    valid_routes.sort(key=lambda o: (o.duration_minutes, o.distance_km))
    rejected_routes = [o for o in candidates if o.validation_status == "REJECTED_HAZARD"]
    rejected_routes.sort(key=lambda o: (len(o.intersecting_incidents), o.duration_minutes))

    recommended = valid_routes[0] if valid_routes else None
    overall_status = "OK" if recommended is not None else "NO_SAFE_ROUTE"
    no_safe_reason = None
    if recommended is None:
        hit_codes = sorted({h.code for r in rejected_routes for h in r.intersecting_incidents})
        no_safe_reason = (
            "No valid road route could avoid active prohibited simulated hazard zones "
            f"({', '.join(hit_codes) or 'unknown'}) and their safety buffers. "
            "All candidate paths were rejected. Do NOT dispatch along rejected routes — request rescue "
            "extraction or select a different origin/destination."
        )

    now = datetime.now(UTC)
    if recommended is not None:
        db.add(
            EvacuationRoute(
                id=recommended.id,
                label=recommended.label,
                origin_label=origin_label[:120],
                origin_lat=origin_lat,
                origin_lon=origin_lon,
                destination_shelter_id=shelter.id,
                destination_label=shelter.name,
                distance_km=recommended.distance_km,
                duration_minutes=recommended.duration_minutes,
                hazard_status=recommended.hazard_status,
                validation_status=recommended.validation_status,
                rejection_reason=None,
                intersecting_incidents_json="[]",
                geometry_geojson=json.dumps(recommended.geometry),
                routing_provider="OSRM",
                is_alternative=1 if recommended.is_alternative else 0,
                is_saved_corridor=1 if save_corridor else 0,
                created_at=now,
            )
        )
        db.add(
            SystemActivity(
                event_type="ROUTE_VALIDATED",
                actor="ROUTE-GUARD",
                summary=(
                    f"Validated {recommended.distance_km} km clear corridor to {shelter.id} "
                    f"({len(rejected_routes)} unsafe candidate(s) rejected)."
                ),
                entity_ref=recommended.id,
                severity="INFO",
                created_at=now,
            )
        )
        db.commit()
    else:
        db.add(
            SystemActivity(
                event_type="NO_SAFE_ROUTE",
                actor="ROUTE-GUARD",
                summary=f"Rejected all {len(rejected_routes)} route(s) from {origin_label[:50]} to {shelter.id}.",
                entity_ref=shelter.id,
                severity="CRITICAL",
                created_at=now,
            )
        )
        db.commit()

    response = RoutePlanResponse(
        status=overall_status,  # type: ignore[arg-type]
        active_scenario=scenario,
        routing_provider="OSRM",
        fallback_mode=False,
        disclaimer=disclaimer,
        origin_label=origin_label,
        origin_lat=origin_lat,
        origin_lon=origin_lon,
        destination_shelter_id=shelter.id,
        destination_label=shelter.name,
        destination_lat=shelter.latitude,
        destination_lon=shelter.longitude,
        straight_line_reference_km=straight_km,
        recommended_route_id=recommended.id if recommended else None,
        routes=valid_routes,
        rejected_routes=rejected_routes,
        no_safe_route_reason=no_safe_reason,
    )
    _write_route_cache(db, cache_key, hazard_version, response)
    return response
