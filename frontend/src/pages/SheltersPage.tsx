import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { Lock, Navigation, Search, ShieldCheck, X } from "lucide-react";
import { ApiError, havenApi } from "../api/client";
import { CapacityBar, StatusBadge } from "../components/StatusBadge";
import type { AuthSession, Shelter, ShelterStatus } from "../types/haven";
import type { SettlementRanking } from "../types/haven";

interface SheltersPageProps {
  shelters: Shelter[];
  session: AuthSession;
  onRefresh: () => void;
  onRequestAuth: () => void;
}

export function SheltersPage({
  shelters,
  session,
  onRefresh,
  onRequestAuth,
}: SheltersPageProps) {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [availability, setAvailability] = useState("ALL");
  const [selected, setSelected] = useState<Shelter | null>(null);
  const [settlement, setSettlement] = useState<SettlementRanking[]>([]);

  useEffect(() => {
    void havenApi.getSettlementRanking().then(setSettlement).catch(() => setSettlement([]));
  }, []);

  const [regName, setRegName] = useState("");
  const [regAnon, setRegAnon] = useState(true);
  const [regSize, setRegSize] = useState(2);
  const [regOrigin, setRegOrigin] = useState("");
  const [regNeeds, setRegNeeds] = useState("General Shelter");
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);

  const [opOccupied, setOpOccupied] = useState("");
  const [opStatus, setOpStatus] = useState<ShelterStatus>("OPERATIONAL");
  const [opNotes, setOpNotes] = useState("");
  const [opBusy, setOpBusy] = useState(false);
  const [opMsg, setOpMsg] = useState<string | null>(null);
  const [opError, setOpError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shelters.filter((s) => {
      const matchesAvail =
        availability === "ALL"
          ? true
          : availability === "AVAILABLE"
            ? (s.status === "OPERATIONAL" || s.status === "LIMITED") && s.remaining_capacity > 0
            : s.status === availability;
      if (!matchesAvail) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.district.toLowerCase().includes(q) ||
        s.facilities.some((f) => f.toLowerCase().includes(q))
      );
    });
  }, [shelters, search, availability]);

  const totals = useMemo(() => {
    const totalCap = filtered.reduce((acc, s) => acc + s.total_capacity, 0);
    const totalRem = filtered.reduce((acc, s) => acc + s.remaining_capacity, 0);
    const openCount = filtered.filter((s) => s.remaining_capacity > 0 && s.status !== "CLOSED").length;
    return { totalCap, totalRem, openCount };
  }, [filtered]);

  function openDrawer(s: Shelter) {
    setSelected(s);
    setRegError(null);
    setRegSuccess(null);
    setOpMsg(null);
    setOpError(null);
    setOpOccupied(String(s.occupied_capacity));
    setOpStatus(s.status);
    setOpNotes("");
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setRegBusy(true);
    setRegError(null);
    setRegSuccess(null);
    try {
      const res = await havenApi.registerAtShelter(selected.id, {
        display_name: regAnon ? undefined : regName.trim(),
        anonymous: regAnon,
        group_size: regSize,
        origin_location: regOrigin.trim(),
        priority_needs: regNeeds.trim() || "General Shelter",
      });
      const newOccupied = selected.total_capacity - res.shelter_remaining_capacity;
      setRegSuccess(res.message);
      setRegName("");
      setRegOrigin("");
      setOpOccupied(String(newOccupied));
      setOpStatus(res.shelter_status);
      onRefresh();
      setSelected((prev) =>
        prev
          ? {
              ...prev,
              occupied_capacity: newOccupied,
              remaining_capacity: res.shelter_remaining_capacity,
              status: res.shelter_status,
              occupancy_percent: Math.round((newOccupied / prev.total_capacity) * 1000) / 10,
            }
          : null,
      );
    } catch (err) {
      setRegError(err instanceof ApiError ? err.message : "Registration failed.");
    } finally {
      setRegBusy(false);
    }
  }

  async function handleOperatorUpdate(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    if (!session.authenticated) {
      onRequestAuth();
      return;
    }
    setOpBusy(true);
    setOpMsg(null);
    setOpError(null);
    try {
      const parsed = Number.parseInt(opOccupied, 10);
      const updated = await havenApi.updateShelter(selected.id, {
        occupied_capacity: Number.isNaN(parsed) ? undefined : parsed,
        status: opStatus,
        notes: opNotes.trim() || undefined,
      });
      setSelected(updated);
      setOpMsg(`Updated ${updated.id} (${updated.occupied_capacity}/${updated.total_capacity}).`);
      onRefresh();
    } catch (err) {
      setOpError(err instanceof ApiError ? err.message : "Update failed.");
    } finally {
      setOpBusy(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Shelter Network</h1>
          <p className="page-subtitle">
            Browse verified-coordinate facilities, filter by capacity, and execute atomic
            reservations backed by SQLite transaction locking.
          </p>
        </div>
      </div>

      {settlement.length > 0 && (
        <div className="surface" style={{ marginBottom: "12px" }}>
          <div className="surface-header">
            <h2 className="surface-title">Where to Rebuild — Simulated Settlement Ranking</h2>
          </div>
          <div className="surface-body" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "8px" }}>
            {settlement.slice(0, 6).map((item) => (
              <div className="data-card" key={item.shelter_id}>
                <strong>{item.name}</strong>
                <div className="mono">Score {item.score}/100</div>
                <div>Hazard distance {item.hazard_distance_km} km</div>
                <div>Expansion {Math.round(item.expansion_room * 100)}%</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Inline reconciled summary strip */}
      <div className="summary-strip" aria-label="Filtered shelter totals">
        <div className="summary-kv">
          <span className="summary-k">Matching facilities</span>
          <span className="summary-v">{filtered.length}</span>
        </div>
        <div className="summary-kv">
          <span className="summary-k">Accepting arrivals</span>
          <span className="summary-v" style={{ color: "var(--color-emerald-signal)" }}>
            {totals.openCount}
          </span>
        </div>
        <div className="summary-kv">
          <span className="summary-k">Open spots</span>
          <span className="summary-v" style={{ color: "var(--color-gold-bright)" }}>
            {totals.totalRem.toLocaleString()}
          </span>
        </div>
        <div className="summary-kv">
          <span className="summary-k">Total capacity</span>
          <span className="summary-v">{totals.totalCap.toLocaleString()}</span>
        </div>
      </div>

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "flex-end" }}>
        <div className="field-group" style={{ flex: "1 1 280px" }}>
          <label htmlFor="shelter-search" className="field-label">
            Search shelters, districts, or facilities
          </label>
          <div style={{ position: "relative" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "var(--color-silver-dim)" }} />
            <input
              id="shelter-search"
              className="field-input"
              style={{ paddingLeft: 32 }}
              placeholder="e.g. Medical Triage, Bellevue, SHL-003"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="field-group" style={{ width: "210px" }}>
          <label htmlFor="shelter-filter" className="field-label">
            Status filter
          </label>
          <select
            id="shelter-filter"
            className="field-select"
            value={availability}
            onChange={(e) => setAvailability(e.target.value)}
          >
            <option value="ALL">All statuses</option>
            <option value="AVAILABLE">Accepting arrivals</option>
            <option value="OPERATIONAL">Operational only</option>
            <option value="LIMITED">Limited (&ge;85%)</option>
            <option value="FULL">Full (0 remaining)</option>
          </select>
        </div>
      </div>

      <section className="surface">
        <div className="table-scroll">
          <table className="haven-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Facility &amp; District</th>
                <th>Status</th>
                <th>Occupancy</th>
                <th>Open</th>
                <th>Facilities</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <div className="state-box">No shelters match the active search and filter.</div>
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr
                    key={s.id}
                    className="clickable"
                    tabIndex={0}
                    onClick={() => openDrawer(s)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openDrawer(s);
                      }
                    }}
                  >
                    <td className="mono" style={{ color: "var(--color-gold-bright)", whiteSpace: "nowrap" }}>
                      {s.id}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: "var(--color-silver-bright)" }}>{s.name}</div>
                      <div style={{ fontSize: "11.5px", color: "var(--color-silver-muted)" }}>
                        {s.district} — {s.address}
                      </div>
                    </td>
                    <td>
                      <StatusBadge value={s.status} />
                    </td>
                    <td style={{ minWidth: "146px" }}>
                      <div className="mono" style={{ fontSize: "11.5px", marginBottom: "4px" }}>
                        {s.occupied_capacity}/{s.total_capacity} ({s.occupancy_percent}%)
                      </div>
                      <CapacityBar percent={s.occupancy_percent} status={s.status} />
                    </td>
                    <td
                      className="mono"
                      style={{
                        fontWeight: 600,
                        color: s.remaining_capacity === 0 ? "var(--color-red-bright)" : "var(--color-emerald-signal)",
                      }}
                    >
                      {s.remaining_capacity}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", maxWidth: "240px" }}>
                        {s.facilities.slice(0, 3).map((f) => (
                          <span key={f} className="badge">
                            {f}
                          </span>
                        ))}
                        {s.facilities.length > 3 && <span className="badge">+{s.facilities.length - 3}</span>}
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDrawer(s);
                        }}
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AnimatePresence>
        {selected && (
          <motion.div
            className="overlay-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-shelter-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setSelected(null)}
          >
            <motion.div
              className="drawer-panel"
              initial={{ x: 40, opacity: 0.7 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 40, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.25, 1, 0.5, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="surface-header" style={{ position: "sticky", top: 0, zIndex: 2, background: "#060a09" }}>
                <div>
                  <div className="mono" style={{ fontSize: "10.5px", color: "var(--color-gold-bright)" }}>
                    {selected.id} · {selected.district}
                  </div>
                  <h2 id="drawer-shelter-title" className="surface-title" style={{ marginTop: "2px" }}>
                    {selected.name}
                  </h2>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(null)} aria-label="Close details">
                  <X size={16} />
                </button>
              </div>

              <div className="surface-body" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <StatusBadge value={selected.status} />
                  <button
                    type="button"
                    className="btn btn-sm btn-gold"
                    onClick={() => navigate(`/evacuation?shelter=${encodeURIComponent(selected.id)}`)}
                  >
                    <Navigation size={13} />
                    Plan route here
                  </button>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "8px", paddingBottom: "14px", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px" }}>
                    <span style={{ color: "var(--color-silver-muted)" }}>Capacity</span>
                    <span className="mono">
                      {selected.occupied_capacity} / {selected.total_capacity} ({selected.remaining_capacity} left)
                    </span>
                  </div>
                  <CapacityBar percent={selected.occupancy_percent} status={selected.status} />
                  <div className="mono" style={{ fontSize: "11px", color: "var(--color-silver-dim)" }}>
                    {selected.latitude.toFixed(5)}, {selected.longitude.toFixed(5)}
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--color-silver)" }}>
                    Power: {selected.power_source} · Comms: {selected.contact_channel}
                  </div>
                  <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
                    {selected.facilities.map((f) => (
                      <span key={f} className="badge badge-operational">
                        {f}
                      </span>
                    ))}
                  </div>
                </div>

                <form onSubmit={handleRegister} style={{ display: "flex", flexDirection: "column", gap: "10px", paddingBottom: "14px", borderBottom: "1px solid var(--border-subtle)" }}>
                  <h3 className="surface-title">Register Incoming Group</h3>
                  <label className="toggle-row">
                    <span>Anonymous registration (no personal name)</span>
                    <input type="checkbox" checked={regAnon} onChange={(e) => setRegAnon(e.target.checked)} />
                  </label>
                  {!regAnon && (
                    <div className="field-group">
                      <label htmlFor="shl-reg-name" className="field-label">
                        Contact name
                      </label>
                      <input
                        id="shl-reg-name"
                        className="field-input"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        maxLength={100}
                        required={!regAnon}
                      />
                    </div>
                  )}
                  <div className="form-grid">
                    <div className="field-group">
                      <label htmlFor="shl-reg-size" className="field-label">
                        Group size
                      </label>
                      <input
                        id="shl-reg-size"
                        type="number"
                        min={1}
                        max={50}
                        className="field-input"
                        value={regSize}
                        onChange={(e) => setRegSize(Number(e.target.value))}
                        required
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor="shl-reg-needs" className="field-label">
                        Priority needs
                      </label>
                      <input
                        id="shl-reg-needs"
                        className="field-input"
                        value={regNeeds}
                        onChange={(e) => setRegNeeds(e.target.value)}
                        maxLength={200}
                      />
                    </div>
                  </div>
                  <div className="field-group">
                    <label htmlFor="shl-reg-origin" className="field-label">
                      Current / origin location
                    </label>
                    <input
                      id="shl-reg-origin"
                      className="field-input"
                      placeholder="e.g. Belltown, 3rd & Pike"
                      value={regOrigin}
                      onChange={(e) => setRegOrigin(e.target.value)}
                      required
                      minLength={2}
                      maxLength={160}
                    />
                  </div>
                  {regError && <div className="notice-banner notice-red">{regError}</div>}
                  {regSuccess && <div className="notice-banner notice-emerald">{regSuccess}</div>}
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={regBusy || selected.remaining_capacity <= 0 || selected.status === "CLOSED"}
                  >
                    {regBusy
                      ? "Reserving..."
                      : selected.remaining_capacity <= 0
                        ? "Shelter Full"
                        : "Confirm Registration"}
                  </button>
                </form>

                <form onSubmit={handleOperatorUpdate} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <h3 className="surface-title">
                    {session.authenticated ? <ShieldCheck size={14} color="#22b383" /> : <Lock size={14} color="#b69a62" />}
                    Operator Capacity Control
                  </h3>
                  <div className="form-grid">
                    <div className="field-group">
                      <label htmlFor="op-occ" className="field-label">
                        Occupied count
                      </label>
                      <input
                        id="op-occ"
                        type="number"
                        min={0}
                        max={selected.total_capacity}
                        className="field-input"
                        value={opOccupied}
                        onChange={(e) => setOpOccupied(e.target.value)}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor="op-status" className="field-label">
                        Status
                      </label>
                      <select
                        id="op-status"
                        className="field-select"
                        value={opStatus}
                        onChange={(e) => setOpStatus(e.target.value as ShelterStatus)}
                      >
                        <option value="OPERATIONAL">OPERATIONAL</option>
                        <option value="LIMITED">LIMITED</option>
                        <option value="FULL">FULL</option>
                        <option value="STANDBY">STANDBY</option>
                        <option value="CLOSED">CLOSED</option>
                      </select>
                    </div>
                  </div>
                  <div className="field-group">
                    <label htmlFor="op-notes" className="field-label">
                      Audit note (optional)
                    </label>
                    <input
                      id="op-notes"
                      className="field-input"
                      placeholder="Manual headcount reconciliation"
                      value={opNotes}
                      onChange={(e) => setOpNotes(e.target.value)}
                      maxLength={240}
                    />
                  </div>
                  {opError && <div className="notice-banner notice-red">{opError}</div>}
                  {opMsg && <div className="notice-banner notice-emerald">{opMsg}</div>}
                  <button type="submit" className="btn btn-gold" disabled={opBusy}>
                    {session.authenticated ? (opBusy ? "Saving..." : "Update Occupancy") : "Sign in to update"}
                  </button>
                </form>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
