import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { havenApi } from "../api/client";
import type { EvacuationZone } from "../types/haven";

export function ZonePublicPage() {
  const { id } = useParams();
  const [zone, setZone] = useState<EvacuationZone | null>(null);

  useEffect(() => {
    void havenApi.getZones().then((zones) => setZone(zones.find((item) => item.id === id) ?? null));
  }, [id]);

  return (
    <main className="page-container">
      <div className="surface-header"><h1 className="surface-title">Public Zone Card</h1></div>
      {!zone ? <div className="notice-banner">Zone not found.</div> : (
        <article className="data-card">
          <div className="notice-banner notice-amber">SIMULATED evacuation instructions</div>
          <h2>{zone.name}</h2>
          <p>{zone.district} · Population {zone.population} · Vulnerable {zone.vulnerable_count}</p>
          <p>Status: <strong>{zone.status}</strong></p>
          <p>Comms: {zone.comms_reachable ? "Reachable" : "Field team required"}</p>
          <p>Leave only on the issued HAVEN command order. Follow the listed shelter and route.</p>
        </article>
      )}
    </main>
  );
}
