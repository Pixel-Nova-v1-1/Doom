import {
  DEMO_STAGES,
  formatClockMMSS,
  type DemoStageDefinition,
} from "../demo/demoTimeline";

interface DemoTimelineProps {
  currentStage: DemoStageDefinition;
  elapsedSec: number;
  remainingSec: number;
  overallProgress: number;
  stageProgress: number;
  onJumpToStage?: (stageIndex: number) => void;
}

const PIP_CODES: Record<number, string> = {
  1: "INIT",
  2: "INTEL",
  3: "ROUTE",
  4: "SHELTER",
  5: "911",
  6: "SYNC",
  7: "REVEAL",
};

export function DemoTimeline({
  currentStage,
  elapsedSec,
  remainingSec,
  overallProgress,
  stageProgress,
  onJumpToStage,
}: DemoTimelineProps) {
  return (
    <div className="demo-timeline" aria-label="Operation Doomfall simulation timeline">
      <div className="demo-timeline-meta">
        <span className="mono" style={{ color: "var(--color-holo)" }}>
          {formatClockMMSS(elapsedSec)}
        </span>
        <span className="mono" style={{ color: "var(--color-silver-muted)" }}>
          Stage {currentStage.index}/7 · {currentStage.shortTitle} ({Math.round(stageProgress * 100)}%)
        </span>
        <span className="mono" style={{ color: "var(--color-silver-dim)" }}>
          -{formatClockMMSS(remainingSec)}
        </span>
      </div>

      <div className="demo-timeline-track" role="progressbar" aria-valuenow={Math.round(overallProgress * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div
          className="demo-timeline-fill"
          style={{ transform: `scaleX(${Math.max(0.005, overallProgress)})` }}
        />
      </div>

      <div className="demo-timeline-stages">
        {DEMO_STAGES.map((stage) => {
          const isPast = elapsedSec >= stage.endSec;
          const isCurrent = stage.index === currentStage.index;
          return (
            <button
              key={stage.id}
              type="button"
              className={`demo-stage-pip ${isCurrent ? "current" : isPast ? "done" : ""}`}
              onClick={() => onJumpToStage?.(stage.index)}
              title={`Jump to Stage ${stage.index}: ${stage.shortTitle} (${formatClockMMSS(stage.startSec)}–${formatClockMMSS(stage.endSec)})`}
            >
              <span className="mono">{stage.index}</span>
              <span className="demo-stage-pip-label mono">{PIP_CODES[stage.index] ?? stage.shortTitle}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
