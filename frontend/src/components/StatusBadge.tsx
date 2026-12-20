export function StatusBadge({ value, label }: { value: string; label?: string }) {
  const norm = value.toLowerCase();
  let cls = "badge";
  if (norm === "operational" || norm === "no_known_simulated_hazards" || norm === "ok") {
    cls += " badge-operational";
  } else if (
    norm === "limited" ||
    norm === "warning" ||
    norm === "moderate" ||
    norm === "in_transit" ||
    norm === "pending"
  ) {
    cls += " badge-limited";
  } else if (
    norm === "full" ||
    norm === "critical" ||
    norm === "closed" ||
    norm === "high" ||
    norm === "intersects_hazard"
  ) {
    cls += " badge-full";
  } else if (norm === "advisory" || norm === "info" || norm === "checked_in") {
    cls += " badge-advisory";
  } else if (norm === "cancelled" || norm === "relocated") {
    cls += " badge-cancelled";
  }
  const text = label ?? value.replace(/_/g, " ");
  return <span className={cls}>{text}</span>;
}

export function CapacityBar({ percent, status }: { percent: number; status?: string }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const tone =
    status === "FULL" || clamped >= 100
      ? "full"
      : status === "LIMITED" || clamped >= 85
        ? "limited"
        : "";
  return (
    <div
      className="capacity-bar-track"
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`capacity-bar-fill ${tone}`}
        style={{ transform: `scaleX(${clamped / 100})` }}
      />
    </div>
  );
}
