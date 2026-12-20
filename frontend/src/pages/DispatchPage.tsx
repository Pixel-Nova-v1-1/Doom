import { useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, LifeBuoy, Package, Radio, ShieldAlert, Truck, Users } from "lucide-react";
import { ApiError, havenApi, SEATTLE_ORIGIN_PRESETS } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import type {
  DispatchOverview,
  EmergencyType,
  RescueRequest,
  RescueSeverity,
  TriageIncident,
} from "../types/haven";

interface DispatchPageProps {
  dispatch: DispatchOverview | null;
  loading: boolean;
  onRefresh: () => void;
}

export function DispatchPage({ dispatch, loading, onRefresh }: DispatchPageProps) {
  // New emergency request intake state
  const [caller, setCaller] = useState("");
  const [anon, setAnon] = useState(true);
  const [eType, setEType] = useState<EmergencyType>("WATER_RESCUE");
  const [severity, setSeverity] = useState<RescueSeverity>("CRITICAL");
  const [people, setPeople] = useState(4);
  const [locationLabel, setLocationLabel] = useState(SEATTLE_ORIGIN_PRESETS[2].label);
  const [lat, setLat] = useState(SEATTLE_ORIGIN_PRESETS[2].lat);
  const [lon, setLon] = useState(SEATTLE_ORIGIN_PRESETS[2].lon);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  // Resource allocation modal/panel state
  const [selectedReq, setSelectedReq] = useState<RescueRequest | null>(null);
  const [pickedUnits, setPickedUnits] = useState<string[]>([]);
  const [allocPersonnel, setAllocPersonnel] = useState(4);
  const [allocKits, setAllocKits] = useState(6);
  const [allocBusy, setAllocBusy] = useState(false);
  const [allocErr, setAllocErr] = useState<string | null>(null);
  const [allocMsg, setAllocMsg] = useState<string | null>(null);
  const [triage, setTriage] = useState<TriageIncident[]>([]);
  const [burstMsg, setBurstMsg] = useState("");

  function applyPreset(label: string) {
    const p = SEATTLE_ORIGIN_PRESETS.find((x) => x.label === label);
    if (!p) return;
    setLocationLabel(p.label);
    setLat(p.lat);
    setLon(p.lon);
  }

  async function handleSubmitRequest(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormErr(null);
    setFormMsg(null);
    try {
      const created = await havenApi.submitRescueRequest({
        caller_label: anon ? undefined : caller.trim(),
        anonymous: anon,
        emergency_type: eType,
        severity,
        people_count: people,
        latitude: lat,
        longitude: lon,
        location_label: locationLabel.trim(),
        notes: notes.trim(),
      });
      setFormMsg(
        created.status === "SHORTAGE"
          ? `Logged ${created.public_ref} with SHORTAGE warning: ${created.shortage_warning}`
          : `Simulated Smart 911 request ${created.public_ref} registered (${created.status}).`,
      );
      setCaller("");
      setNotes("");
      onRefresh();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : "Failed to submit rescue request.");
    } finally {
      setSubmitting(false);
    }
  }

  function openAllocate(req: RescueRequest) {
    setSelectedReq(req);
    setAllocErr(null);
    setAllocMsg(null);
    // Suggest best matching available unit type automatically
    const preferredType =
      req.emergency_type === "WATER_RESCUE"
        ? "BOAT"
        : req.emergency_type === "MEDICAL_ASSIST" || req.emergency_type === "STRUCTURAL_COLLAPSE"
          ? "MEDICAL_TEAM"
          : "VEHICLE";
    const firstAvail = dispatch?.units.find((u) => u.unit_type === preferredType && u.status === "AVAILABLE");
    setPickedUnits(firstAvail ? [firstAvail.id] : []);
    setAllocPersonnel(Math.min(4, dispatch?.available_personnel ?? 0));
    setAllocKits(Math.min(req.people_count * 2, dispatch?.available_kits ?? 0));
  }

  function toggleUnit(uid: string) {
    setPickedUnits((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  }

  async function handleAllocate(e: FormEvent) {
    e.preventDefault();
    if (!selectedReq) return;
    setAllocBusy(true);
    setAllocErr(null);
    setAllocMsg(null);
    try {
      const updated = await havenApi.allocateRescueResources(selectedReq.id, {
        unit_ids: pickedUnits,
        personnel_count: allocPersonnel,
        kits_count: allocKits,
      });
      setAllocMsg(`Dispatched resources to ${updated.public_ref}. Double-allocation lock verified.`);
      setSelectedReq(null);
      onRefresh();
    } catch (err) {
      setAllocErr(err instanceof ApiError ? err.message : "Allocation failed.");
    } finally {
      setAllocBusy(false);
    }
  }

  async function handleComplete(reqId: string) {
    setAllocErr(null);
    setAllocMsg(null);
    try {
      const done = await havenApi.completeRescueRequest(reqId, false);
      setAllocMsg(`Completed ${done.public_ref}. Deployed units and personnel returned to available pool.`);
      onRefresh();
    } catch (err) {
      setAllocErr(err instanceof ApiError ? err.message : "Unable to complete request.");
    }
  }

  if (loading && !dispatch) {
    return (
      <div className="state-box">
        <div className="mono">Loading Smart 911 rescue inventory...</div>
      </div>
    );
  }

  if (!dispatch) return null;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Smart 911 &amp; Rescue Dispatch</h1>
          <p className="page-subtitle">
            Simulated emergency intake and concurrency-safe unit allocation with strict
            double-allocation prevention and live inventory pools.
          </p>
        </div>
        <span className="status-blade amber">
          <ShieldAlert size={12} />
          SIMULATED — NOT REAL 911
        </span>
      </div>

      {/* Resource Inventory Strip */}
      <div className="summary-strip" aria-label="Available rescue resource inventory">
        <div className="summary-kv">
          <Truck size={15} color="#22b383" />
          <span className="summary-k">Vehicles</span>
          <span className="summary-v">{dispatch.available_vehicles}/8</span>
        </div>
        <div className="summary-kv">
          <Radio size={15} color="#d4ba83" />
          <span className="summary-k">Medical teams</span>
          <span className="summary-v">{dispatch.available_medical_teams}/4</span>
        </div>
        <div className="summary-kv">
          <LifeBuoy size={15} color="#5ad2ff" />
          <span className="summary-k">Rescue boats</span>
          <span className="summary-v" style={{ color: dispatch.available_boats === 0 ? "var(--color-red-bright)" : "#5ad2ff" }}>
            {dispatch.available_boats}/3
          </span>
        </div>
        <div className="summary-kv">
          <Users size={15} color="#a8b0ad" />
          <span className="summary-k">Personnel</span>
          <span className="summary-v">{dispatch.available_personnel}/24</span>
        </div>
        <div className="summary-kv">
          <Package size={15} color="#d5a342" />
          <span className="summary-k">Supply kits</span>
          <span className="summary-v">{dispatch.available_kits}/150</span>
        </div>
      </div>

      <div className="surface" style={{ marginBottom: "12px" }}>
        <div className="surface-header">
          <h2 className="surface-title">Ranked SOS Triage</h2>
          <button
            type="button"
            className="btn btn-sm btn-gold"
            onClick={async () => {
              const result = await havenApi.spamSosBurst();
              setBurstMsg(`${result.created} fake reports collapsed into ${result.collapsed_incidents} ranked incidents.`);
              setTriage(result.ranked_incidents);
              onRefresh();
            }}
          >
            Simulate 1000-Report Spam Burst
          </button>
        </div>
        {burstMsg && <div className="notice-banner notice-amber">{burstMsg}</div>}
        {triage.length > 0 && (
          <div className="surface-body">
            {triage.slice(0, 6).map((item) => (
              <div key={item.id} className="ledger-item">
                <strong>{item.public_ref}</strong> · urgency {item.urgency_score}
                {" "} · merged {item.merged_count} · people {item.people_count}
                {" "} · trust {Math.round(item.source_trust * 100)}%
              </div>
            ))}
          </div>
        )}
      </div>

      {allocMsg && (
        <div className="notice-banner notice-emerald">
          <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>{allocMsg}</div>
        </div>
      )}
      {allocErr && (
        <div className="notice-banner notice-red">
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>{allocErr}</div>
        </div>
      )}

      <div className="split-workbench">
        {/* Left: Emergency Request Registration */}
        <form className="surface" onSubmit={handleSubmitRequest}>
          <div className="surface-header">
            <h2 className="surface-title">Submit Rescue Request</h2>
            <span className="surface-meta">SIMULATED 911</span>
          </div>
          <div className="surface-body" style={{ display: "flex", flexDirection: "column", gap: "11px" }}>
            <label className="toggle-row">
              <span>Anonymous emergency report</span>
              <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} />
            </label>
            {!anon && (
              <div className="field-group">
                <label htmlFor="r911-caller" className="field-label">Caller identifier</label>
                <input
                  id="r911-caller"
                  className="field-input"
                  value={caller}
                  onChange={(e) => setCaller(e.target.value)}
                  maxLength={100}
                  required={!anon}
                />
              </div>
            )}
            <div className="form-grid">
              <div className="field-group">
                <label htmlFor="r911-type" className="field-label">Classification</label>
                <select
                  id="r911-type"
                  className="field-select"
                  value={eType}
                  onChange={(e) => setEType(e.target.value as EmergencyType)}
                >
                  <option value="WATER_RESCUE">Water Rescue</option>
                  <option value="STRUCTURAL_COLLAPSE">Structural Collapse</option>
                  <option value="WILDFIRE_EVAC">Wildfire Evac</option>
                  <option value="MEDICAL_ASSIST">Medical Assist</option>
                  <option value="STRANDED_GROUP">Stranded Group</option>
                  <option value="SUPPLY_DROP">Supply Drop</option>
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="r911-sev" className="field-label">Severity</label>
                <select
                  id="r911-sev"
                  className="field-select"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as RescueSeverity)}
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MODERATE">MODERATE</option>
                </select>
              </div>
            </div>
            <div className="field-group">
              <label htmlFor="r911-preset" className="field-label">Location</label>
              <select
                id="r911-preset"
                className="field-select"
                value={SEATTLE_ORIGIN_PRESETS.some((p) => p.label === locationLabel) ? locationLabel : ""}
                onChange={(e) => applyPreset(e.target.value)}
              >
                {SEATTLE_ORIGIN_PRESETS.map((p) => (
                  <option key={p.label} value={p.label}>{p.label}</option>
                ))}
              </select>
              <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-silver-dim)" }}>
                {lat.toFixed(4)}°N, {Math.abs(lon).toFixed(4)}°W
              </span>
            </div>
            <div className="field-group">
              <label htmlFor="r911-people" className="field-label">People requiring assistance</label>
              <input
                id="r911-people"
                type="number"
                min={1}
                max={200}
                className="field-input"
                value={people}
                onChange={(e) => setPeople(Number(e.target.value))}
                required
              />
            </div>
            <div className="field-group">
              <label htmlFor="r911-notes" className="field-label">Situation notes</label>
              <textarea
                id="r911-notes"
                className="field-textarea"
                placeholder="Water level rising, access blocked, elderly evacuees..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={400}
              />
            </div>
            {formErr && <div className="notice-banner notice-red">{formErr}</div>}
            {formMsg && <div className="notice-banner notice-emerald">{formMsg}</div>}
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Submitting..." : "Log Simulated Rescue Request"}
            </button>
          </div>
        </form>

        {/* Right: Active Requests Queue + Allocation Panel + Fleet Status */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px", minWidth: 0 }}>
          {selectedReq && (
            <form className="surface" style={{ borderColor: "var(--border-gold)" }} onSubmit={handleAllocate}>
              <div className="surface-header">
                <h2 className="surface-title">
                  Allocate Resources → {selectedReq.public_ref} ({selectedReq.emergency_type.replace(/_/g, " ")})
                </h2>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelectedReq(null)}>
                  Cancel
                </button>
              </div>
              <div className="surface-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ fontSize: "12px", color: "var(--color-silver)" }}>
                  Select available rescue unit(s). Backend locks units atomically (`BEGIN IMMEDIATE`) to prevent double allocation.
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(175px, 1fr))", gap: "6px" }}>
                  {dispatch.units.map((u) => {
                    const checked = pickedUnits.includes(u.id);
                    const disabled = u.status !== "AVAILABLE";
                    return (
                      <label
                        key={u.id}
                        className="toggle-row"
                        style={{
                          opacity: disabled ? 0.45 : 1,
                          borderColor: checked ? "var(--color-gold)" : undefined,
                          cursor: disabled ? "not-allowed" : "pointer",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="mono" style={{ fontSize: "11px", color: "var(--color-silver-bright)" }}>{u.id}</div>
                          <div style={{ fontSize: "10px", color: "var(--color-silver-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {u.unit_type.replace(/_/g, " ")} · {u.status}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={checked}
                          onChange={() => toggleUnit(u.id)}
                        />
                      </label>
                    );
                  })}
                </div>
                <div className="form-grid">
                  <div className="field-group">
                    <label htmlFor="alloc-pers" className="field-label">
                      Rescue personnel ({dispatch.available_personnel} avail.)
                    </label>
                    <input
                      id="alloc-pers"
                      type="number"
                      min={0}
                      max={24}
                      className="field-input"
                      value={allocPersonnel}
                      onChange={(e) => setAllocPersonnel(Number(e.target.value))}
                    />
                  </div>
                  <div className="field-group">
                    <label htmlFor="alloc-kits" className="field-label">
                      Emergency supply kits ({dispatch.available_kits} avail.)
                    </label>
                    <input
                      id="alloc-kits"
                      type="number"
                      min={0}
                      max={150}
                      className="field-input"
                      value={allocKits}
                      onChange={(e) => setAllocKits(Number(e.target.value))}
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary" disabled={allocBusy}>
                  {allocBusy ? "Reserving atomically..." : "Dispatch Selected Resources"}
                </button>
              </div>
            </form>
          )}

          <section className="surface">
            <div className="surface-header">
              <h2 className="surface-title">Rescue Dispatch Queue ({dispatch.requests.length})</h2>
              <span className="surface-meta">SCENARIO: {dispatch.active_scenario}</span>
            </div>
            <div className="table-scroll">
              <table className="haven-table">
                <thead>
                  <tr>
                    <th>Ref</th>
                    <th>Type &amp; Location</th>
                    <th>People</th>
                    <th>Status</th>
                    <th>Assigned</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {dispatch.requests.length === 0 ? (
                    <tr>
                      <td colSpan={6}>
                        <div className="state-box">No active simulated rescue calls in this scenario.</div>
                      </td>
                    </tr>
                  ) : (
                    dispatch.requests.map((r) => (
                      <tr key={r.id}>
                        <td className="mono" style={{ color: "var(--color-gold-bright)", whiteSpace: "nowrap" }}>
                          {r.public_ref}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: "12.5px", color: "var(--color-silver-bright)" }}>
                            {r.emergency_type.replace(/_/g, " ")} · {r.location_label}
                          </div>
                          {r.shortage_warning && (
                            <div style={{ fontSize: "11px", color: "var(--color-red-bright)" }}>{r.shortage_warning}</div>
                          )}
                          {!r.shortage_warning && r.notes && (
                            <div style={{ fontSize: "11px", color: "var(--color-silver-muted)" }}>{r.notes}</div>
                          )}
                        </td>
                        <td className="mono">{r.people_count}</td>
                        <td>
                          <StatusBadge value={r.status === "SHORTAGE" ? "FULL" : r.status === "DISPATCHED" ? "OPERATIONAL" : r.severity} label={r.status} />
                        </td>
                        <td className="mono" style={{ fontSize: "11px", color: "var(--color-silver)" }}>
                          {r.allocations.length > 0
                            ? r.allocations
                                .filter((a) => a.status === "ACTIVE")
                                .map((a) => `${a.unit_ids.join(",")} (${a.personnel_count}p/${a.kits_count}k)`)
                                .join("; ") || "Released"
                            : "—"}
                        </td>
                        <td>
                          {r.status === "PENDING" || r.status === "SHORTAGE" ? (
                            <button type="button" className="btn btn-sm btn-gold" onClick={() => openAllocate(r)}>
                              Allocate
                            </button>
                          ) : r.status === "DISPATCHED" ? (
                            <button type="button" className="btn btn-sm" onClick={() => void handleComplete(r.id)}>
                              Complete &amp; Release
                            </button>
                          ) : (
                            <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-silver-dim)" }}>
                              DONE
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface">
            <div className="surface-header">
              <h2 className="surface-title">Rescue Fleet Inventory ({dispatch.units.length} units)</h2>
            </div>
            <div className="table-scroll">
              <table className="haven-table">
                <thead>
                  <tr>
                    <th>Unit</th>
                    <th>Callsign</th>
                    <th>Type</th>
                    <th>Base</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {dispatch.units.map((u) => (
                    <tr key={u.id}>
                      <td className="mono" style={{ color: "var(--color-gold-bright)", whiteSpace: "nowrap" }}>{u.id}</td>
                      <td style={{ color: "var(--color-silver-bright)", fontWeight: 500 }}>{u.callsign}</td>
                      <td className="mono" style={{ fontSize: "11px", color: "var(--color-silver-muted)" }}>
                        {u.unit_type.replace(/_/g, " ")}
                      </td>
                      <td style={{ fontSize: "12px", color: "var(--color-silver)" }}>{u.base_district}</td>
                      <td>
                        <StatusBadge value={u.status === "AVAILABLE" ? "OPERATIONAL" : "LIMITED"} label={u.status} />
                        {u.assigned_request_id && (
                          <span className="mono" style={{ fontSize: "10px", color: "var(--color-silver-dim)", marginLeft: 8 }}>
                            → {u.assigned_request_id}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      <div className="notice-banner notice-amber" style={{ fontSize: "11.5px" }}>
        <ShieldAlert size={14} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>{dispatch.disclaimer}</div>
      </div>
    </>
  );
}
