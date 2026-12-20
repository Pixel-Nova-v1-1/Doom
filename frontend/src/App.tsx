import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { MotionConfig } from "motion/react";
import { ApiError, havenApi } from "./api/client";
import { AppShell } from "./components/AppShell";
import { OperatorModal } from "./components/OperatorModal";
import { AssistantPage } from "./pages/AssistantPage";
import { CommandDashboardPage } from "./pages/CommandDashboardPage";
import { CrisisMapPage } from "./pages/CrisisMapPage";
import { DispatchPage } from "./pages/DispatchPage";
import { EvacuationPlannerPage } from "./pages/EvacuationPlannerPage";
import { PopulationsPage } from "./pages/PopulationsPage";
import { SheltersPage } from "./pages/SheltersPage";
import { ShelterManagerPage } from "./pages/ShelterManagerPage";
import { FieldTeamPage } from "./pages/FieldTeamPage";
import { ZonePublicPage } from "./pages/ZonePublicPage";
import { CheckInPage } from "./pages/CheckInPage";
import type {
  AuthSession,
  DashboardSummary,
  DisasterIncident,
  DispatchOverview,
  PopulationOverlay,
  SafeZone,
  ScenarioDescriptor,
  ScenarioKey,
  Shelter,
} from "./types/haven";

const DEFAULT_SESSION: AuthSession = {
  authenticated: false,
  username: null,
  role: null,
  expires_at: null,
  auth_mode: "HMAC_SESSION_COOKIE",
};

export function App() {
  const [session, setSession] = useState<AuthSession>(DEFAULT_SESSION);
  const [opModalOpen, setOpModalOpen] = useState(false);

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [incidents, setIncidents] = useState<DisasterIncident[]>([]);
  const [safeZones, setSafeZones] = useState<SafeZone[]>([]);
  const [overlays, setOverlays] = useState<PopulationOverlay[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioDescriptor[]>([]);
  const [dispatch, setDispatch] = useState<DispatchOverview | null>(null);
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [dash, shl, inc, sz, ov, scen, disp, sess] = await Promise.all([
        havenApi.getDashboard(),
        havenApi.getShelters(),
        havenApi.getIncidents(),
        havenApi.getSafeZones(),
        havenApi.getPopulationOverlays(),
        havenApi.getScenarios(),
        havenApi.getDispatchOverview(),
        havenApi.getSession().catch(() => DEFAULT_SESSION),
      ]);
      setDashboard(dash);
      setShelters(shl);
      setIncidents(inc);
      setSafeZones(sz);
      setOverlays(ov);
      setScenarios(scen);
      setDispatch(disp);
      setSession(sess);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load operational data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      havenApi.getDashboard(),
      havenApi.getShelters(),
      havenApi.getIncidents(),
      havenApi.getSafeZones(),
      havenApi.getPopulationOverlays(),
      havenApi.getScenarios(),
      havenApi.getDispatchOverview(),
      havenApi.getSession().catch(() => DEFAULT_SESSION),
    ])
      .then(([dash, shl, inc, sz, ov, scen, disp, sess]) => {
        if (!active) return;
        setDashboard(dash);
        setShelters(shl);
        setIncidents(inc);
        setSafeZones(sz);
        setOverlays(ov);
        setScenarios(scen);
        setDispatch(disp);
        setSession(sess);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : "Failed to load operational data.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSelectScenario(key: ScenarioKey) {
    setScenarioBusy(true);
    setError(null);
    try {
      await havenApi.activateScenario(key);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Scenario activation failed.");
    } finally {
      setScenarioBusy(false);
    }
  }

  async function handleResetScenario() {
    setScenarioBusy(true);
    setError(null);
    try {
      await havenApi.resetScenario();
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Scenario reset failed.");
    } finally {
      setScenarioBusy(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <AppShell
          crisisLevel={dashboard?.crisis_level ?? (error ? "OFFLINE" : "SYNCING")}
          activeScenario={dashboard?.active_scenario ?? "INFRASTRUCTURE"}
          scenarios={scenarios}
          scenarioBusy={scenarioBusy}
          onSelectScenario={(key) => void handleSelectScenario(key)}
          onResetScenario={() => void handleResetScenario()}
          unackAlerts={dashboard?.unacknowledged_alerts ?? 0}
          openRescueCount={dashboard?.open_rescue_requests ?? 0}
          session={session}
          onOpenOperatorModal={() => setOpModalOpen(true)}
        >
          {error && (
            <div style={{ padding: "12px 16px" }}>
              <div className="notice-banner notice-red">
                <div style={{ flex: 1 }}>
                  <strong>Operational warning:</strong> {error}
                </div>
                <button type="button" className="btn btn-sm" onClick={() => void loadAll()}>
                  Retry
                </button>
              </div>
            </div>
          )}

          <Routes>
            <Route
              path="/"
              element={
                <CommandDashboardPage
                  dashboard={dashboard}
                  incidents={incidents}
                  safeZones={safeZones}
                  overlays={overlays}
                  rescueRequests={dispatch?.requests ?? []}
                  dispatch={dispatch}
                  loading={loading}
                  error={error}
                  session={session}
                  onRefresh={loadAll}
                  onRequestAuth={() => setOpModalOpen(true)}
                />
              }
            />
            <Route
              path="/map"
              element={
                <CrisisMapPage
                  shelters={shelters}
                  incidents={incidents}
                  safeZones={safeZones}
                  overlays={overlays}
                  rescueRequests={dispatch?.requests ?? []}
                />
              }
            />
            <Route
              path="/evacuation"
              element={
                <EvacuationPlannerPage
                  shelters={shelters}
                  incidents={incidents}
                  safeZones={safeZones}
                  overlays={overlays}
                  rescueRequests={dispatch?.requests ?? []}
                />
              }
            />
            <Route
              path="/dispatch"
              element={
                <DispatchPage
                  key={dispatch?.active_scenario ?? "init"}
                  dispatch={dispatch}
                  loading={loading}
                  onRefresh={() => void loadAll()}
                />
              }
            />
            <Route
              path="/shelters"
              element={
                <SheltersPage
                  shelters={shelters}
                  session={session}
                  onRefresh={() => void loadAll()}
                  onRequestAuth={() => setOpModalOpen(true)}
                />
              }
            />
            <Route
              path="/populations"
              element={
                <PopulationsPage
                  shelters={shelters}
                  session={session}
                  onRefreshGlobal={() => void loadAll()}
                  onRequestAuth={() => setOpModalOpen(true)}
                />
              }
            />
            <Route path="/shelter" element={<ShelterManagerPage />} />
            <Route path="/field" element={<FieldTeamPage />} />
            <Route path="/zone/:id" element={<ZonePublicPage />} />
            <Route path="/checkin/:pointId" element={<CheckInPage />} />
            <Route path="/assistant" element={<AssistantPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>

        <OperatorModal
          open={opModalOpen}
          session={session}
          onClose={() => setOpModalOpen(false)}
          onSessionChange={(next) => {
            setSession(next);
            void loadAll();
          }}
        />
      </BrowserRouter>
    </MotionConfig>
  );
}

export default App;
