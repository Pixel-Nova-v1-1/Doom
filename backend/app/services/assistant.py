"""HAVEN Contextual Survival Advisory Engine.

Uses a transparent, rule-based local knowledge engine grounded in live SQLite shelter/hazard
records. Never misrepresents rule-based replies as LLM output, and never gives unverified
medical instructions as authoritative advice.
"""

from __future__ import annotations

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import DisasterIncident, EmergencyAlert, Shelter
from app.schemas import AssistantResponseOut

DEFAULT_SUGGESTIONS = [
    "Which shelters have the most capacity right now?",
    "What hazards should I avoid near Downtown or SR-520?",
    "What essential supplies should we pack in a go-bag?",
    "How do I register an anonymous evacuation group?",
]

GO_BAG_CHECKLIST = (
    "General emergency-preparedness kit checklist (refer to Ready.gov / local emergency management "
    "for official standards):\n"
    "- Potable water (at least 1 gallon / ~4 liters per person per day for 3 days)\n"
    "- Non-perishable food and manual can opener\n"
    "- Flashlight, extra batteries, and battery/hand-crank weather radio\n"
    "- Essential prescription medications and copies of key documents in a sealed pouch\n"
    "- Warm layered clothing, sturdy footwear, and emergency foil blankets\n"
    "- Basic first-aid kit (for injuries or severe symptoms, contact emergency medical services)"
)

EVAC_PROCEDURE = (
    "Standard evacuation workflow inside HAVEN:\n"
    "1. Review the Crisis Intelligence Map for active simulated hazard zones.\n"
    "2. Confirm an OPERATIONAL or LIMITED shelter with sufficient remaining spots.\n"
    "3. Use the Evacuation Planner to compute a road-based route and check for hazard intersections.\n"
    "4. Register your group (real name or anonymous reference) to reserve shelter capacity.\n"
    "5. Follow posted directions from local civil authorities — map advisories do not replace field orders."
)


def _match_district_hint(message: str, origin_district: str | None) -> str | None:
    if origin_district:
        return origin_district.lower()
    known = [
        "queen anne", "capitol hill", "university district", "uw", "northgate",
        "ballard", "beacon hill", "west seattle", "bellevue", "mercer island",
        "rainier beach", "shoreline", "renton", "downtown", "first hill", "sodo", "georgetown",
    ]
    lower = message.lower()
    for district in known:
        if district in lower:
            return district
    return None


def answer_query(db: Session, message: str, origin_district: str | None = None) -> AssistantResponseOut:
    """Answer user survival/shelter queries using live DB state and transparent deterministic rules."""
    text = message.lower().strip()
    tokens = set(re.findall(r"[a-z0-9-]+", text))

    shelters = list(db.scalars(select(Shelter).order_by((Shelter.total_capacity - Shelter.occupied_capacity).desc())))
    incidents = list(db.scalars(select(DisasterIncident).where(DisasterIncident.status.in_(["ACTIVE", "MONITORING"]))))
    alerts = list(db.scalars(select(EmergencyAlert).order_by(EmergencyAlert.issued_at.desc()).limit(5)))

    open_shelters = [s for s in shelters if s.status in {"OPERATIONAL", "LIMITED"} and (s.total_capacity - s.occupied_capacity) > 0]
    full_shelters = [s for s in shelters if s.status == "FULL"]

    matched_topics: list[str] = []
    sections: list[str] = []
    ref_shelters: list[dict] = []
    ref_incidents: list[dict] = []

    district_hint = _match_district_hint(message, origin_district)

    # Medical safety guard (never fabricate medical diagnosis or treatment)
    if tokens & {"bleeding", "burn", "fracture", "cpr", "chest", "medical", "medicine", "dose", "poison", "injury", "stroke", "unconscious"}:
        matched_topics.append("medical_boundary")
        sections.append(
            "Medical safety notice: This advisory engine is NOT a medical professional and cannot "
            "provide diagnosis, dosing, or treatment instructions. If someone is experiencing a medical "
            "emergency, contact local emergency services immediately (e.g., 911 in the US) or report to "
            "a staffed medical triage desk. Shelters currently tagged with Medical Triage in our demo network:"
        )
        triage = [s for s in open_shelters if "Medical Triage" in s.facilities_json][:4]
        for s in triage:
            rem = s.total_capacity - s.occupied_capacity
            sections.append(f"- {s.name} ({s.id}, {s.district}): {rem} spots open, {s.contact_channel}")
            ref_shelters.append({"id": s.id, "name": s.name, "remaining": rem, "status": s.status})

    # Shelter availability / recommendation
    if tokens & {"shelter", "shelters", "bed", "beds", "capacity", "open", "available", "stay", "safe", "where", "nearest", "recommend"}:
        matched_topics.append("shelter_lookup")
        if district_hint:
            matches = [s for s in open_shelters if district_hint in s.district.lower() or district_hint in s.name.lower()]
            if matches:
                s = matches[0]
                rem = s.total_capacity - s.occupied_capacity
                sections.append(f"Open shelter matching '{district_hint}': {s.name} ({s.id}) has {rem}/{s.total_capacity} spots available ({s.status}).")
                ref_shelters.append({"id": s.id, "name": s.name, "remaining": rem, "status": s.status})
            else:
                full_match = [s for s in full_shelters if district_hint in s.district.lower()]
                if full_match:
                    sections.append(f"Note: {full_match[0].name} ({full_match[0].id}) in {full_match[0].district} is currently FULL.")
        top = open_shelters[:4]
        if top:
            lines = ["Highest-availability shelters right now (simulated live DB):"]
            for s in top:
                rem = s.total_capacity - s.occupied_capacity
                lines.append(f"- {s.name} ({s.id}, {s.district}): {rem} open of {s.total_capacity} [{s.status}]")
                if not any(r["id"] == s.id for r in ref_shelters):
                    ref_shelters.append({"id": s.id, "name": s.name, "remaining": rem, "status": s.status})
            sections.append("\n".join(lines))
        if full_shelters:
            names = ", ".join(f"{s.name} ({s.id})" for s in full_shelters)
            sections.append(f"Currently FULL (do not dispatch new groups): {names}.")

    # Hazards / disasters / incidents
    if tokens & {"hazard", "hazards", "disaster", "incident", "avoid", "danger", "fire", "i-5", "i5", "520", "bridge", "duwamish", "ballard", "downtown", "plume", "zone", "blocked"} or "sr-520" in text or "lake city" in text:
        matched_topics.append("hazard_advisory")
        lines = [f"Active or monitored simulated hazard zones ({len(incidents)} total):"]
        for inc in incidents:
            lines.append(f"- [{inc.severity}] {inc.code} — {inc.title}: {inc.advisory}")
            ref_incidents.append({"id": inc.id, "code": inc.code, "title": inc.title, "severity": inc.severity})
        sections.append("\n".join(lines))

    # Supplies / go-bag
    if tokens & {"supply", "supplies", "pack", "bag", "go-bag", "kit", "water", "food", "battery", "radio", "prepare", "preparedness"}:
        matched_topics.append("preparedness_supplies")
        sections.append(GO_BAG_CHECKLIST)

    # Evacuation procedure / route
    if tokens & {"evacuate", "evacuation", "route", "routes", "plan", "escape", "corridor", "drive", "directions"}:
        matched_topics.append("evacuation_procedure")
        sections.append(EVAC_PROCEDURE)

    # Registration / privacy / anonymous
    if tokens & {"register", "registration", "anonymous", "privacy", "group", "family", "intake", "code"}:
        matched_topics.append("registration_help")
        sections.append(
            "Group registration & privacy: Open the Shelters or Displaced Populations tab to register "
            "a group of 1 to 50 people. You may enable 'Anonymous registration' to omit personal names "
            "entirely — HAVEN assigns a short reference code (e.g. HVN-XXXX) and stores only the minimum "
            "fields needed for capacity accounting. Personal names entered for non-anonymous records are "
            "masked in public views and revealed only to authenticated operators."
        )

    # Alerts
    if tokens & {"alert", "alerts", "warning", "status", "update", "briefing", "sitrep"}:
        matched_topics.append("active_alerts")
        unack = [a for a in alerts if not a.acknowledged]
        lines = [f"Latest operational alerts ({len(unack)} unacknowledged in top 5):"]
        for a in alerts[:3]:
            lines.append(f"- [{a.severity}] {a.title} ({a.sector})")
        sections.append("\n".join(lines))

    if not sections:
        matched_topics.append("overview")
        total_rem = sum(max(0, s.total_capacity - s.occupied_capacity) for s in open_shelters)
        sections.append(
            f"Current Greater Seattle simulation summary: {len(open_shelters)} shelters are accepting arrivals "
            f"with {total_rem:,} remaining spots across the network, and {len(incidents)} simulated hazard zones "
            "are active or monitored.\n\n"
            "You can ask about available shelters, specific districts (e.g. Bellevue, Ballard, West Seattle), "
            "active hazards to avoid, evacuation procedures, anonymous registration, or emergency supplies."
        )
        for s in open_shelters[:3]:
            rem = s.total_capacity - s.occupied_capacity
            ref_shelters.append({"id": s.id, "name": s.name, "remaining": rem, "status": s.status})

    return AssistantResponseOut(
        reply="\n\n".join(sections),
        engine_mode="RULE_BASED_LOCAL",
        engine_label="Structured Local Advisory Engine (Rule-Based)",
        disclaimer=(
            "Deterministic rule-based response generated from live HAVEN demo database records — "
            "NOT produced by a generative AI model. Informational only; follow official emergency "
            "services and authorities."
        ),
        matched_topics=matched_topics,
        referenced_shelters=ref_shelters[:5],
        referenced_incidents=ref_incidents[:5],
        suggested_prompts=DEFAULT_SUGGESTIONS,
    )
