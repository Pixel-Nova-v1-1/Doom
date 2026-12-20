import type {
  AssistantResponse,
  AuthSession,
  DashboardSummary,
  DisasterIncident,
  DispatchOverview,
  EmergencyAlert,
  EvacuationZone,
  EmergencyType,
  GatheringPoint,
  PlannedRouteOption,
  PopulationOverlay,
  Registration,
  RegistrationCreateResponse,
  RegistrationStatus,
  RescueRequest,
  RescueSeverity,
  RoutePlanResponse,
  SafeZone,
  SavedRoute,
  ScenarioActivateResponse,
  ScenarioDescriptor,
  ScenarioKey,
  Shelter,
  ShelterStatus,
  SettlementRanking,
  TriageIncident,
} from "../types/haven";

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") ||
  "http://127.0.0.1:8000";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 22_000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: "include",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
    const text = await res.text();
    let payload: unknown = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }
    if (!res.ok) {
      const errObj = payload as { error?: { message?: string } } | null;
      const msg = errObj?.error?.message || `Request failed (${res.status}).`;
      throw new ApiError(msg, res.status);
    }
    return payload as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("Request timed out. Verify the backend server is reachable.", 504);
    }
    throw new ApiError("Unable to reach the HAVEN API server.", 0);
  } finally {
    window.clearTimeout(timer);
  }
}

export const havenApi = {
  getSession: () => request<AuthSession>("/api/auth/session"),
  login: (username: string, password: string) =>
    request<AuthSession>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<AuthSession>("/api/auth/logout", { method: "POST" }),

  getDashboard: () => request<DashboardSummary>("/api/dashboard"),
  getAlerts: (severity?: string) =>
    request<EmergencyAlert[]>(severity ? `/api/alerts?severity=${encodeURIComponent(severity)}` : "/api/alerts"),
  acknowledgeAlert: (alertId: string) =>
    request<EmergencyAlert>(`/api/alerts/${encodeURIComponent(alertId)}/acknowledge`, { method: "PATCH" }),

  getScenarios: () => request<ScenarioDescriptor[]>("/api/scenarios"),
  activateScenario: (key: ScenarioKey) =>
    request<ScenarioActivateResponse>(`/api/scenarios/${encodeURIComponent(key)}/activate`, {
      method: "POST",
    }),
  resetScenario: () =>
    request<ScenarioActivateResponse>("/api/scenarios/reset", { method: "POST" }),
  initDoomfallDemo: async () => {
    try {
      return await request<ScenarioActivateResponse>("/api/scenarios/doomfall-demo/init", {
        method: "POST",
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return request<ScenarioActivateResponse>("/api/scenarios/COMBINED/activate", {
          method: "POST",
        });
      }
      throw err;
    }
  },
  resetDoomfallDemo: async (restoreScenario = "INFRASTRUCTURE") => {
    try {
      return await request<ScenarioActivateResponse>(
        `/api/scenarios/doomfall-demo/reset?restore_scenario=${encodeURIComponent(restoreScenario)}`,
        { method: "POST" },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return request<ScenarioActivateResponse>(
          `/api/scenarios/${encodeURIComponent(restoreScenario)}/activate`,
          { method: "POST" },
        );
      }
      throw err;
    }
  },

  getZones: () => request<EvacuationZone[]>("/api/zones"),
  getCheckinPoint: (pointId: string) =>
    request<GatheringPoint>(`/api/checkin/${encodeURIComponent(pointId)}`),
  checkin: (pointId: string) =>
    request<GatheringPoint>(`/api/checkin/${encodeURIComponent(pointId)}`, { method: "POST" }),
  estimateCheckin: (pointId: string) =>
    request<GatheringPoint>(`/api/checkin/${encodeURIComponent(pointId)}/estimate`),
  surgeCheckin: (pointId: string, payload: { simulated_scanner_delta: number; checkin_delta: number }) =>
    request<GatheringPoint>(`/api/checkin/${encodeURIComponent(pointId)}/surge`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  submitFieldReport: (payload: {
    report_type: string;
    location: string;
    crowd_size: number;
    verified_sos: boolean;
    details: string;
  }) =>
    request<{ message: string }>(`/api/field/report`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getDispatchOverview: () => request<DispatchOverview>("/api/dispatch/overview"),
  getTriage: () => request<TriageIncident[]>("/api/dispatch/triage"),
  spamSosBurst: () =>
    request<{ created: number; collapsed_incidents: number; ranked_incidents: TriageIncident[] }>(
      "/api/dispatch/spam-burst",
      { method: "POST" },
    ),
  getSettlementRanking: () =>
    request<SettlementRanking[]>("/api/shelters/settlement/ranking"),
  submitRescueRequest: (payload: {
    caller_label?: string;
    anonymous: boolean;
    emergency_type: EmergencyType;
    severity: RescueSeverity;
    people_count: number;
    latitude: number;
    longitude: number;
    location_label: string;
    notes: string;
  }) =>
    request<RescueRequest>("/api/dispatch/requests", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  allocateRescueResources: (
    requestId: string,
    payload: { unit_ids: string[]; personnel_count: number; kits_count: number },
  ) =>
    request<RescueRequest>(`/api/dispatch/requests/${encodeURIComponent(requestId)}/allocate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  completeRescueRequest: (requestId: string, restoreKits = false) =>
    request<RescueRequest>(
      `/api/dispatch/requests/${encodeURIComponent(requestId)}/complete?restore_kits=${restoreKits}`,
      { method: "POST" },
    ),

  getShelters: (params?: { search?: string; availability?: string }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.availability && params.availability !== "ALL") q.set("availability", params.availability);
    const qs = q.toString();
    return request<Shelter[]>(`/api/shelters${qs ? `?${qs}` : ""}`);
  },
  registerAtShelter: (
    shelterId: string,
    payload: {
      display_name?: string;
      anonymous: boolean;
      group_size: number;
      origin_location: string;
      priority_needs: string;
    },
  ) =>
    request<RegistrationCreateResponse>(`/api/shelters/${encodeURIComponent(shelterId)}/register`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateShelter: (
    shelterId: string,
    payload: { occupied_capacity?: number; status?: ShelterStatus; notes?: string },
  ) =>
    request<Shelter>(`/api/shelters/${encodeURIComponent(shelterId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  getIncidents: () => request<DisasterIncident[]>("/api/incidents"),
  getSafeZones: () => request<SafeZone[]>("/api/safe-zones"),
  getPopulationOverlays: () => request<PopulationOverlay[]>("/api/population-overlays"),

  getRoutes: () => request<SavedRoute[]>("/api/routes"),
  planRoute: (payload: {
    origin_lat: number;
    origin_lon: number;
    origin_label: string;
    destination_shelter_id: string;
    avoid_hazards: boolean;
    save_corridor: boolean;
  }) =>
    request<RoutePlanResponse>("/api/routes/plan", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getRegistrations: (status?: string) =>
    request<Registration[]>(status ? `/api/registrations?status=${encodeURIComponent(status)}` : "/api/registrations"),
  createRegistration: (payload: {
    display_name?: string;
    anonymous: boolean;
    group_size: number;
    origin_location: string;
    shelter_id: string;
    priority_needs: string;
  }) =>
    request<RegistrationCreateResponse>("/api/registrations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateRegistration: (id: string, payload: { status: RegistrationStatus; shelter_id?: string }) =>
    request<Registration>(`/api/registrations/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  askAssistant: (message: string, origin_district?: string) =>
    request<AssistantResponse>("/api/assistant/query", {
      method: "POST",
      body: JSON.stringify({ message, ...(origin_district ? { origin_district } : {}) }),
    }),
};

export const SEATTLE_ORIGIN_PRESETS: Array<{ label: string; lat: number; lon: number }> = [
  { label: "Pioneer Square East (4th & Yesler)", lat: 47.6018, lon: -122.3292 },
  { label: "Stadium District / SODO Edge", lat: 47.5930, lon: -122.3250 },
  { label: "Alaskan Way Pier 56 (Tsunami Zone)", lat: 47.6062, lon: -122.3408 },
  { label: "Capitol Hill Light Rail", lat: 47.6196, lon: -122.3204 },
  { label: "First Hill (Madison & Boren)", lat: 47.6095, lon: -122.3230 },
  { label: "Ballard Market St", lat: 47.6687, lon: -122.3847 },
  { label: "Montlake / Husky Stadium", lat: 47.6496, lon: -122.3037 },
  { label: "West Seattle Junction", lat: 47.5612, lon: -122.3867 },
];

export type { PlannedRouteOption };
