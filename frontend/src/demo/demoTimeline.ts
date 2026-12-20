import { DOOMFALL_TOTAL_SECONDS } from "./demoScenario";

export interface DemoStageDefinition {
  index: number; // 1..7
  id: string;
  startSec: number;
  endSec: number;
  shortTitle: string;
  headline: string;
  subheadline: string;
  description: string;
  narration: string;
}

export const DEMO_STAGES: DemoStageDefinition[] = [
  {
    index: 1,
    id: "crisis-initiation",
    startSec: 0,
    endSec: 15,
    shortTitle: "Crisis Initiation",
    headline: "OPERATION DOOMFALL",
    subheadline: "GLOBAL INFRASTRUCTURE COLLAPSE DETECTED",
    description:
      "Transitioning HAVEN into CRITICAL emergency mode, activating deterministic multi-hazard layers across Greater Seattle, and sweeping the 3D digital twin.",
    narration:
      "When DOOM destabilizes global infrastructure, every second decides survival. HAVEN enters Operation Doomfall — transitioning Greater Seattle into critical emergency status and activating real-time geospatial intelligence across our 3D architectural digital twin.",
  },
  {
    index: 2,
    id: "crisis-intelligence",
    startSec: 15,
    endSec: 40,
    shortTitle: "Crisis Intelligence",
    headline: "MULTIPLE HAZARDS DETECTED",
    subheadline: "SEISMIC, COASTAL SURGE & INFRASTRUCTURE TELEMETRY (SIMULATED)",
    description:
      "Zooming into affected downtown districts with buffered hazard polygons, selective building-damage triage, displaced-population density, and operational shelter discovery.",
    narration:
      "HAVEN fuses simulated seismic rupture polygons, coastal inundation zones, and infrastructure lockouts directly onto real OpenStreetMap building geometry. Operators immediately see selectively impacted structures, affected district populations, and nearby operational shelters.",
  },
  {
    index: 3,
    id: "intelligent-evacuation",
    startSec: 40,
    endSec: 70,
    shortTitle: "Intelligent Evacuation",
    headline: "EVACUATION ROUTE ANALYSIS",
    subheadline: "HAZARD-AWARE ROAD VALIDATION & ALTERNATIVE DETOUR",
    description:
      "Computing road-based routes from Capitol Hill to Seattle Center Armory, rejecting paths that violate buffered hazard polygons, and locking a validated clear detour.",
    narration:
      "Standard navigation sends civilians straight into danger. HAVEN validates live road geometry against every buffered hazard zone — automatically rejecting the shortest waterfront route that crosses the tsunami exclusion zone, and computing a clear inland road detour around the danger.",
  },
  {
    index: 4,
    id: "shelter-coordination",
    startSec: 70,
    endSec: 95,
    shortTitle: "Shelter Coordination",
    headline: "SHELTER ALLOCATION INITIATED",
    subheadline: "ATOMIC CAPACITY VERIFICATION & GROUP REGISTRATION",
    description:
      "Inspecting Seattle Center Armory Hub capacity, reserving 6 beds via an atomic SQLite backend transaction, and updating live command-center occupancy.",
    narration:
      "At Seattle Center Armory Emergency Hub, HAVEN verifies live bed availability before committing a displaced family group of six through an atomic, overcapacity-protected backend transaction — immediately synchronizing remaining capacity across the entire network.",
  },
  {
    index: 5,
    id: "smart-911-dispatch",
    startSec: 95,
    endSec: 125,
    shortTitle: "Smart 911 Dispatch",
    headline: "EMERGENCY SOS RECEIVED",
    subheadline: "PRIORITY TRIAGE & CONCURRENCY-SAFE RESOURCE RESERVATION",
    description:
      "Logging critical request SOS-001 for 4 trapped civilians, locating eligible rescue units, atomically reserving vehicle, medical team, personnel, and supply kits.",
    narration:
      "Simultaneously, a critical Smart 911 distress call — SOS-001 — arrives from First Hill with four civilians needing immediate extraction. HAVEN verifies the coordinates, locates eligible rescue units, and atomically locks a heavy rescue vehicle, medical team, personnel, and emergency kits without double-allocation.",
  },
  {
    index: 6,
    id: "population-coordination",
    startSec: 125,
    endSec: 145,
    shortTitle: "Population Coordination",
    headline: "HUMANITARIAN COORDINATION UPDATED",
    subheadline: "UNIFIED REGISTRY, SHELTER CAPACITY & FLEET INVENTORY",
    description:
      "Confirming the newly registered evacuee group inside the Displaced Population Registry alongside updated shelter beds, fleet inventory, and active rescue status.",
    narration:
      "Every action stays synchronized in one source of truth: the displaced population registry reflects the newly checked-in group, shelter occupancy updates across Seattle, and remaining rescue vehicles, boats, personnel, and kits remain transparently tracked.",
  },
  {
    index: 7,
    id: "final-reveal",
    startSec: 145,
    endSec: 160,
    shortTitle: "Command Reveal",
    headline: "HAVEN — OPERATIONAL STATUS",
    subheadline: "SURVIVAL · SHELTER · EVACUATION · RESCUE",
    description:
      "Returning to a wide 3D aerial view of Greater Seattle with unified hazards, shelters, clear evacuation corridors, and active rescue operations.",
    narration:
      "From hazard detection to clear evacuation corridors, atomic shelter allocation, and Smart 911 rescue dispatch — HAVEN unites survival intelligence in one command platform. When civilization falls, finding safety should never be left to chance.",
  },
];

export function formatClockMMSS(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function getStageForElapsed(elapsedSec: number): DemoStageDefinition {
  const clamped = Math.max(0, Math.min(DOOMFALL_TOTAL_SECONDS, elapsedSec));
  for (let i = DEMO_STAGES.length - 1; i >= 0; i--) {
    if (clamped >= DEMO_STAGES[i].startSec) {
      return DEMO_STAGES[i];
    }
  }
  return DEMO_STAGES[0];
}

export function getStageProgress(stage: DemoStageDefinition, elapsedSec: number): number {
  const span = Math.max(1, stage.endSec - stage.startSec);
  return Math.max(0, Math.min(1, (elapsedSec - stage.startSec) / span));
}

export function getOverallProgress(elapsedSec: number): number {
  return Math.max(0, Math.min(1, elapsedSec / DOOMFALL_TOTAL_SECONDS));
}

export function buildFullNarrationScript(): string {
  const header = "HAVEN — OPERATION DOOMFALL (160-SECOND NARRATION SCRIPT)\n" + "=".repeat(58) + "\n\n";
  const body = DEMO_STAGES.map(
    (s) =>
      `[STAGE ${s.index}: ${s.shortTitle.toUpperCase()} | ${formatClockMMSS(s.startSec)}–${formatClockMMSS(s.endSec)}]\n` +
      `Display: ${s.headline} — ${s.subheadline}\n` +
      `Narration: "${s.narration}"\n`,
  ).join("\n");
  return header + body;
}
