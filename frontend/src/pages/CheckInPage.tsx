import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { havenApi } from "../api/client";
import type { GatheringPoint } from "../types/haven";

export function CheckInPage() {
  const { pointId } = useParams();
  const [point, setPoint] = useState<GatheringPoint | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pointId) return;
    void havenApi.getCheckinPoint(pointId).then(setPoint).catch(() => setPoint(null));
  }, [pointId]);

  async function checkin() {
    if (!pointId) return;
    setBusy(true);
    try { setPoint(await havenApi.checkin(pointId)); } finally { setBusy(false); }
  }

  async function simulateSurge() {
    if (!pointId) return;
    setBusy(true);
    try {
      setPoint(await havenApi.surgeCheckin(pointId, {
        simulated_scanner_delta: 260,
        checkin_delta: 80,
      }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-container">
      <div className="surface-header"><h1 className="surface-title">I'm Here — Simulated Check-In</h1></div>
      {point ? (
        <>
          <div className="notice-banner notice-amber">Simulation only · {point.name}</div>
          <div className="data-card" style={{ textAlign: "center" }}>
            <div className="mono" style={{ fontSize: "48px" }}>{point.check_ins}</div>
            <div>live simulated headcount</div>
            <div className="notice-banner notice-amber" style={{ marginTop: "12px" }}>
              Crowd estimate: <strong>{point.crowd_estimate.value}</strong>
              {" "} · range <strong>{point.crowd_estimate.low}–{point.crowd_estimate.high}</strong>
              {" "} · detection {Math.round(point.detection_rate * 100)}%
            </div>
            <button className="btn btn-primary" style={{ marginTop: "20px", minHeight: "64px", fontSize: "18px" }} onClick={() => void checkin()} disabled={busy}>
              {busy ? "Checking in..." : "I'm Here"}
            </button>
            <button className="btn btn-gold" style={{ marginTop: "10px" }} onClick={() => void simulateSurge()} disabled={busy}>
              Simulate Crowd Surge
            </button>
          </div>
        </>
      ) : <div className="notice-banner">Gathering point not found.</div>}
    </main>
  );
}
