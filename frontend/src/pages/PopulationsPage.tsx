import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Lock, ShieldCheck, UserPlus } from "lucide-react";
import { ApiError, havenApi } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import type { AuthSession, Registration, RegistrationStatus, Shelter } from "../types/haven";

interface PopulationsPageProps {
  shelters: Shelter[];
  session: AuthSession;
  onRefreshGlobal: () => void;
  onRequestAuth: () => void;
}

export function PopulationsPage({
  shelters,
  session,
  onRefreshGlobal,
  onRequestAuth,
}: PopulationsPageProps) {
  const [rows, setRows] = useState<Registration[]>([]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [anon, setAnon] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [groupSize, setGroupSize] = useState(2);
  const [origin, setOrigin] = useState("");
  const [shelterId, setShelterId] = useState("");
  const [needs, setNeeds] = useState("General Shelter");
  const [submitting, setSubmitting] = useState(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const loadRows = useCallback(async () => {
    setError(null);
    try {
      const data = await havenApi.getRegistrations(filter || undefined);
      setRows(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load registrations.");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    let active = true;
    havenApi
      .getRegistrations(filter || undefined)
      .then((data) => {
        if (active) {
          setRows(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : "Failed to load registrations.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter, session.authenticated]);

  const effectiveShelterId =
    shelterId || shelters.find((s) => s.remaining_capacity > 0 && s.status !== "FULL")?.id || "";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormErr(null);
    setFormMsg(null);
    try {
      const res = await havenApi.createRegistration({
        display_name: anon ? undefined : displayName.trim(),
        anonymous: anon,
        group_size: groupSize,
        origin_location: origin.trim(),
        shelter_id: effectiveShelterId,
        priority_needs: needs.trim() || "General Shelter",
      });
      setFormMsg(res.message);
      setDisplayName("");
      setOrigin("");
      await loadRows();
      onRefreshGlobal();
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : "Registration failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusChange(regId: string, nextStatus: RegistrationStatus) {
    if (!session.authenticated) {
      onRequestAuth();
      return;
    }
    try {
      await havenApi.updateRegistration(regId, { status: nextStatus });
      await loadRows();
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update group status.");
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Displaced Registry</h1>
          <p className="page-subtitle">
            Minimal-data intake with anonymous reference codes, automatic public PII masking, and
            capacity-coupled lifecycle tracking.
          </p>
        </div>
        <span className={`status-blade ${session.authenticated ? "emerald" : "gold"}`}>
          {session.authenticated ? <ShieldCheck size={12} /> : <Lock size={12} />}
          {session.authenticated ? "OPERATOR UNMASKED" : "PRIVACY MASKED"}
        </span>
      </div>

      <div className="split-workbench">
        <form className="surface" onSubmit={handleSubmit}>
          <div className="surface-header">
            <h2 className="surface-title">
              <UserPlus size={14} color="#22b383" />
              New Group Intake
            </h2>
            <span className="surface-meta">MINIMAL PII</span>
          </div>
          <div className="surface-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <label className="toggle-row">
              <span>Register anonymously</span>
              <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} />
            </label>
            {!anon && (
              <div className="field-group">
                <label htmlFor="pop-name" className="field-label">
                  Contact name
                </label>
                <input
                  id="pop-name"
                  className="field-input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={100}
                  required={!anon}
                />
                <span className="field-hint">Masked publicly (e.g., E. V.). Revealed only to operators.</span>
              </div>
            )}
            <div className="field-group">
              <label htmlFor="pop-size" className="field-label">
                Number of people
              </label>
              <input
                id="pop-size"
                type="number"
                min={1}
                max={50}
                className="field-input"
                value={groupSize}
                onChange={(e) => setGroupSize(Number(e.target.value))}
                required
              />
            </div>
            <div className="field-group">
              <label htmlFor="pop-origin" className="field-label">
                Current location
              </label>
              <input
                id="pop-origin"
                className="field-input"
                placeholder="Cross street or district"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                required
                minLength={2}
                maxLength={160}
              />
            </div>
            <div className="field-group">
              <label htmlFor="pop-shelter" className="field-label">
                Assigned shelter
              </label>
              <select
                id="pop-shelter"
                className="field-select"
                value={effectiveShelterId}
                onChange={(e) => setShelterId(e.target.value)}
                required
              >
                {shelters.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.status === "FULL" || s.status === "CLOSED"}>
                    {s.id} — {s.district} ({s.remaining_capacity} open)
                  </option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="pop-needs" className="field-label">
                Priority needs
              </label>
              <input
                id="pop-needs"
                className="field-input"
                value={needs}
                onChange={(e) => setNeeds(e.target.value)}
                maxLength={200}
              />
            </div>
            {formErr && <div className="notice-banner notice-red">{formErr}</div>}
            {formMsg && <div className="notice-banner notice-emerald">{formMsg}</div>}
            <button type="submit" className="btn btn-primary" disabled={submitting || !effectiveShelterId}>
              {submitting ? "Registering..." : "Register Group"}
            </button>
          </div>
        </form>

        <section className="surface">
          <div className="surface-header">
            <h2 className="surface-title">Registered Groups ({rows.length})</h2>
            <select
              aria-label="Filter registrations by status"
              className="field-select"
              style={{ width: "152px", minHeight: "28px", padding: "2px 8px", fontSize: "12px" }}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="IN_TRANSIT">IN TRANSIT</option>
              <option value="CHECKED_IN">CHECKED IN</option>
              <option value="RELOCATED">RELOCATED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
          {error && (
            <div style={{ padding: "12px 14px" }}>
              <div className="notice-banner notice-red">{error}</div>
            </div>
          )}
          <div className="table-scroll">
            <table className="haven-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Identifier</th>
                  <th>People</th>
                  <th>Origin</th>
                  <th>Shelter</th>
                  <th>Status</th>
                  <th>Update</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="state-box mono">Loading registry...</div>
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="state-box">No registrations found for this filter.</div>
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id}>
                      <td className="mono" style={{ color: "var(--color-gold-bright)", whiteSpace: "nowrap" }}>
                        {r.public_ref}
                      </td>
                      <td>
                        <div style={{ color: "var(--color-silver-bright)", fontWeight: 500 }}>
                          {r.display_name}
                        </div>
                        <div style={{ fontSize: "11px", color: "var(--color-silver-dim)" }}>
                          {r.is_anonymous ? "Anonymous" : r.is_masked ? "Masked PII" : "Operator view"} · {r.priority_needs}
                        </div>
                      </td>
                      <td className="mono">{r.group_size}</td>
                      <td style={{ fontSize: "12px", color: "var(--color-silver)" }}>{r.origin_location}</td>
                      <td className="mono" style={{ fontSize: "11.5px" }}>{r.shelter_id}</td>
                      <td>
                        <StatusBadge value={r.status} />
                      </td>
                      <td>
                        <select
                          aria-label={`Change status for ${r.public_ref}`}
                          className="field-select"
                          style={{ minHeight: "28px", padding: "2px 6px", fontSize: "11.5px", width: "124px" }}
                          value={r.status}
                          onChange={(e) => handleStatusChange(r.id, e.target.value as RegistrationStatus)}
                        >
                          <option value="PENDING">PENDING</option>
                          <option value="IN_TRANSIT">IN TRANSIT</option>
                          <option value="CHECKED_IN">CHECKED IN</option>
                          <option value="RELOCATED">RELOCATED</option>
                          <option value="CANCELLED">CANCELLED</option>
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {!session.authenticated && (
            <div style={{ padding: "10px 14px", borderTop: "1px solid var(--border-subtle)", fontSize: "12px", color: "var(--color-silver-muted)" }}>
              Status changes and capacity release require operator authentication.{" "}
              <button type="button" className="btn btn-sm btn-ghost" onClick={onRequestAuth} style={{ color: "var(--color-gold-bright)" }}>
                Sign in
              </button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
