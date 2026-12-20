import { useEffect, useState } from "react";
import { havenApi } from "../api/client";
import type { Shelter, ShelterStatus } from "../types/haven";

export function ShelterManagerPage() {
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [message, setMessage] = useState("");

  async function load() {
    setShelters(await havenApi.getShelters());
  }

  useEffect(() => {
    void havenApi.getShelters().then(setShelters).catch(() => setMessage("Unable to load shelters."));
  }, []);

  async function update(shelter: Shelter, status: ShelterStatus) {
    try {
      await havenApi.updateShelter(shelter.id, { occupied_capacity: shelter.occupied_capacity, status });
      setMessage(`Simulated status updated for ${shelter.id}.`);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Update denied.");
    }
  }

  return (
    <main className="page-container">
      <div className="surface-header"><h1 className="surface-title">Shelter Manager</h1></div>
      <p className="notice-banner notice-amber">Simulation workspace: scope is enforced for shelter managers.</p>
      {message && <div className="notice-banner">{message}</div>}
      <div className="data-grid">
        {shelters.map((s) => (
          <article className="data-card" key={s.id}>
            <strong>{s.name}</strong>
            <div>{s.id} · {s.district}</div>
            <div className="mono">{s.occupied_capacity}/{s.total_capacity} · {s.status}</div>
            <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
              <button className="btn btn-sm" onClick={() => void update(s, "OPERATIONAL")}>Operational</button>
              <button className="btn btn-sm btn-gold" onClick={() => void update(s, "LIMITED")}>Limited</button>
              <button className="btn btn-sm" onClick={() => void update(s, "FULL")}>Full</button>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
