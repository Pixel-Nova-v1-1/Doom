import { useState, type FormEvent } from "react";
import { havenApi } from "../api/client";

export function FieldTeamPage() {
  const [location, setLocation] = useState("Central Waterfront");
  const [crowdSize, setCrowdSize] = useState(25);
  const [verifiedSos, setVerifiedSos] = useState(false);
  const [details, setDetails] = useState("");
  const [message, setMessage] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const result = await havenApi.submitFieldReport({
        report_type: "FIELD_REPORT",
        location,
        crowd_size: crowdSize,
        verified_sos: verifiedSos,
        details,
      });
      setMessage(result.message);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Report denied.");
    }
  }

  return (
    <main className="page-container">
      <div className="surface-header"><h1 className="surface-title">Field Team</h1></div>
      <p className="notice-banner notice-amber">All reports and SOS states are simulated.</p>
      <form className="surface-body" onSubmit={submit}>
        <div className="field-group"><label className="field-label">Location</label><input className="field-input" value={location} onChange={(e) => setLocation(e.target.value)} /></div>
        <div className="field-group"><label className="field-label">Crowd estimate</label><input className="field-input" type="number" min="0" value={crowdSize} onChange={(e) => setCrowdSize(Number(e.target.value))} /></div>
        <label><input type="checkbox" checked={verifiedSos} onChange={(e) => setVerifiedSos(e.target.checked)} /> Verified SOS</label>
        <div className="field-group"><label className="field-label">Details</label><textarea className="field-input" value={details} onChange={(e) => setDetails(e.target.value)} /></div>
        <button className="btn btn-primary" type="submit">Log Field Report</button>
      </form>
      {message && <div className="notice-banner">{message}</div>}
    </main>
  );
}
