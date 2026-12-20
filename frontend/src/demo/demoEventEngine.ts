import { havenApi } from "../api/client";
import type {
  DispatchOverview,
  Registration,
  RegistrationCreateResponse,
  RescueRequest,
  RoutePlanResponse,
  Shelter,
} from "../types/haven";
import {
  DEMO_ORIGIN,
  DEMO_REGISTRATION_PAYLOAD,
  DEMO_SHELTER_ID,
  DEMO_SOS_PAYLOAD,
  PRECOMPUTED_FALLBACK_ROUTE_PLAN,
} from "./demoScenario";

export interface DemoStageArtifacts {
  initialized: boolean;
  routePlan: RoutePlanResponse | null;
  routeUsedPrecomputed: boolean;
  preShelterSnapshot: Shelter | null;
  postShelterSnapshot: Shelter | null;
  registrationResult: RegistrationCreateResponse | null;
  sosRequest: RescueRequest | null;
  sosAllocated: RescueRequest | null;
  sosShortageMessage: string | null;
  dispatchOverview: DispatchOverview | null;
  recentRegistrations: Registration[];
  lastError: string | null;
}

export function createEmptyArtifacts(): DemoStageArtifacts {
  return {
    initialized: false,
    routePlan: null,
    routeUsedPrecomputed: false,
    preShelterSnapshot: null,
    postShelterSnapshot: null,
    registrationResult: null,
    sosRequest: null,
    sosAllocated: null,
    sosShortageMessage: null,
    dispatchOverview: null,
    recentRegistrations: [],
    lastError: null,
  };
}

export async function runStage1Init(onRefreshApp: () => Promise<void>): Promise<void> {
  await havenApi.initDoomfallDemo();
  await onRefreshApp();
}

export async function runStage3RoutePlan(): Promise<{
  plan: RoutePlanResponse;
  usedPrecomputed: boolean;
}> {
  try {
    const plan = await havenApi.planRoute({
      origin_lat: DEMO_ORIGIN.lat,
      origin_lon: DEMO_ORIGIN.lon,
      origin_label: DEMO_ORIGIN.label,
      destination_shelter_id: DEMO_SHELTER_ID,
      avoid_hazards: true,
      save_corridor: true,
    });
    if (plan.status === "UNAVAILABLE" || (plan.routes.length === 0 && plan.rejected_routes.length === 0)) {
      return { plan: PRECOMPUTED_FALLBACK_ROUTE_PLAN, usedPrecomputed: true };
    }
    return { plan, usedPrecomputed: false };
  } catch {
    return { plan: PRECOMPUTED_FALLBACK_ROUTE_PLAN, usedPrecomputed: true };
  }
}

export async function runStage4ShelterRegistration(
  onRefreshApp: () => Promise<void>,
): Promise<{
  pre: Shelter | null;
  post: Shelter | null;
  result: RegistrationCreateResponse;
}> {
  const beforeList = await havenApi.getShelters();
  const pre = beforeList.find((s) => s.id === DEMO_SHELTER_ID) ?? null;

  const result = await havenApi.registerAtShelter(DEMO_SHELTER_ID, DEMO_REGISTRATION_PAYLOAD);
  await onRefreshApp();

  const afterList = await havenApi.getShelters();
  const post = afterList.find((s) => s.id === DEMO_SHELTER_ID) ?? null;
  return { pre, post, result };
}

export async function runStage5Smart911Dispatch(
  onRefreshApp: () => Promise<void>,
): Promise<{
  request: RescueRequest;
  allocated: RescueRequest | null;
  shortageMessage: string | null;
  overview: DispatchOverview;
}> {
  const created = await havenApi.submitRescueRequest(DEMO_SOS_PAYLOAD);
  const overviewBefore = await havenApi.getDispatchOverview();

  const availVehicle = overviewBefore.units.find(
    (u) => u.unit_type === "VEHICLE" && u.status === "AVAILABLE",
  );
  const availMed = overviewBefore.units.find(
    (u) => u.unit_type === "MEDICAL_TEAM" && u.status === "AVAILABLE",
  );

  const chosenUnits: string[] = [];
  if (availVehicle) chosenUnits.push(availVehicle.id);
  if (availMed) chosenUnits.push(availMed.id);

  let allocated: RescueRequest | null = null;
  let shortageMessage: string | null = null;

  if (chosenUnits.length === 0 || overviewBefore.available_personnel < 4) {
    shortageMessage =
      "No eligible rescue vehicle/team or personnel currently available — request remains PENDING (honest shortage state).";
  } else {
    try {
      allocated = await havenApi.allocateRescueResources(created.id, {
        unit_ids: chosenUnits,
        personnel_count: Math.min(4, overviewBefore.available_personnel),
        kits_count: Math.min(6, overviewBefore.available_kits),
      });
    } catch (err) {
      shortageMessage = err instanceof Error ? err.message : "Unable to allocate rescue units.";
    }
  }

  await onRefreshApp();
  const overviewAfter = await havenApi.getDispatchOverview();
  return {
    request: created,
    allocated,
    shortageMessage,
    overview: overviewAfter,
  };
}

export async function runStage6PopulationSync(): Promise<{
  registrations: Registration[];
  overview: DispatchOverview;
}> {
  const [registrations, overview] = await Promise.all([
    havenApi.getRegistrations(),
    havenApi.getDispatchOverview(),
  ]);
  return { registrations, overview };
}
