import { useCallback, useEffect, useRef, useState } from "react";
import { havenApi } from "../api/client";
import type { ScenarioKey } from "../types/haven";
import {
  createEmptyArtifacts,
  runStage1Init,
  runStage3RoutePlan,
  runStage4ShelterRegistration,
  runStage5Smart911Dispatch,
  runStage6PopulationSync,
  type DemoStageArtifacts,
} from "./demoEventEngine";
import {
  DEMO_CAMERAS,
  DOOMFALL_TOTAL_SECONDS,
  type CameraKeyframe,
} from "./demoScenario";
import {
  DEMO_STAGES,
  getOverallProgress,
  getStageForElapsed,
  getStageProgress,
  type DemoStageDefinition,
} from "./demoTimeline";

export type DemoRunStatus = "IDLE" | "RUNNING" | "PAUSED" | "COMPLETED";

export interface DoomfallSimulationState {
  status: DemoRunStatus;
  active: boolean;
  elapsedSec: number;
  remainingSec: number;
  overallProgress: number;
  currentStage: DemoStageDefinition;
  stageProgress: number;
  busyStage: number | null;
  cameraTarget: CameraKeyframe | null;
  artifacts: DemoStageArtifacts;
  showBrandReveal: boolean;
  // Stage-specific visual reveal flags derived deterministically from elapsedSec
  showRejectedRoute: boolean;
  showClearRoute: boolean;
  dispatchSequenceStep: number; // 1..5 in Stage 5
  // Controls
  start: () => Promise<void>;
  pause: () => void;
  resume: () => void;
  reset: () => Promise<void>;
  replay: () => Promise<void>;
  exit: () => Promise<void>;
  jumpToStage: (stageIndex: number) => void;
}

export function useDoomfallSimulation(options: {
  currentScenario: string;
  onRefreshApp: () => Promise<void>;
}): DoomfallSimulationState {
  const { currentScenario, onRefreshApp } = options;

  const [status, setStatus] = useState<DemoRunStatus>("IDLE");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [busyStage, setBusyStage] = useState<number | null>(null);
  const [cameraTarget, setCameraTarget] = useState<CameraKeyframe | null>(null);
  const [artifacts, setArtifacts] = useState<DemoStageArtifacts>(() => createEmptyArtifacts());

  const runTokenRef = useRef(0);
  const preDemoScenarioRef = useRef<ScenarioKey>("INFRASTRUCTURE");
  const executedStagesRef = useRef<Set<number>>(new Set());
  const lastCameraStageRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const onRefreshRef = useRef(onRefreshApp);

  useEffect(() => {
    onRefreshRef.current = onRefreshApp;
  }, [onRefreshApp]);

  const elapsedSec = Math.min(DOOMFALL_TOTAL_SECONDS, elapsedMs / 1000);
  const remainingSec = Math.max(0, DOOMFALL_TOTAL_SECONDS - elapsedSec);
  const currentStage = getStageForElapsed(elapsedSec);
  const stageProgress = getStageProgress(currentStage, elapsedSec);
  const overallProgress = getOverallProgress(elapsedSec);
  const active = status !== "IDLE";

  // Single deterministic simulation clock driven by elapsedMs (source of truth)
  useEffect(() => {
    if (status !== "RUNNING") {
      lastFrameTsRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const totalMs = DOOMFALL_TOTAL_SECONDS * 1000;
    const tick = (now: number) => {
      if (lastFrameTsRef.current === null) {
        lastFrameTsRef.current = now;
      }
      const delta = Math.min(250, now - lastFrameTsRef.current);
      lastFrameTsRef.current = now;
      setElapsedMs((prev) => {
        const next = prev + delta;
        if (next >= totalMs) {
          setStatus("COMPLETED");
          return totalMs;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameTsRef.current = null;
    };
  }, [status]);

  // Trigger camera transitions strictly when running (never fights user interaction when paused!)
  useEffect(() => {
    if (status !== "RUNNING") return;
    const stageIdx = currentStage.index;
    if (lastCameraStageRef.current === stageIdx) return;
    lastCameraStageRef.current = stageIdx;
    const kf = DEMO_CAMERAS[stageIdx];
    if (kf) {
      setCameraTarget({ ...kf });
    }
  }, [status, currentStage.index]);

  // Execute each stage's real backend API side-effect exactly once per simulation run
  useEffect(() => {
    if (status !== "RUNNING") return;
    const stageIdx = currentStage.index;
    if (executedStagesRef.current.has(stageIdx)) return;
    executedStagesRef.current.add(stageIdx);

    const token = runTokenRef.current;

    const execute = async () => {
      if (stageIdx === 1) {
        setBusyStage(1);
        try {
          await runStage1Init(onRefreshRef.current);
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({ ...prev, initialized: true, lastError: null }));
        } catch (err) {
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            lastError: err instanceof Error ? err.message : "Failed to initialize demo scenario.",
          }));
        } finally {
          if (runTokenRef.current === token) setBusyStage(null);
        }
      } else if (stageIdx === 3) {
        setBusyStage(3);
        try {
          const { plan, usedPrecomputed } = await runStage3RoutePlan();
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            routePlan: plan,
            routeUsedPrecomputed: usedPrecomputed,
            lastError: null,
          }));
        } catch (err) {
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            lastError: err instanceof Error ? err.message : "Route planning failed.",
          }));
        } finally {
          if (runTokenRef.current === token) setBusyStage(null);
        }
      } else if (stageIdx === 4) {
        setBusyStage(4);
        try {
          const { pre, post, result } = await runStage4ShelterRegistration(onRefreshRef.current);
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            preShelterSnapshot: pre,
            postShelterSnapshot: post,
            registrationResult: result,
            lastError: null,
          }));
        } catch (err) {
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            lastError: err instanceof Error ? err.message : "Shelter registration failed.",
          }));
        } finally {
          if (runTokenRef.current === token) setBusyStage(null);
        }
      } else if (stageIdx === 5) {
        setBusyStage(5);
        try {
          const { request, allocated, shortageMessage, overview } = await runStage5Smart911Dispatch(
            onRefreshRef.current,
          );
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            sosRequest: request,
            sosAllocated: allocated,
            sosShortageMessage: shortageMessage,
            dispatchOverview: overview,
            lastError: null,
          }));
        } catch (err) {
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            lastError: err instanceof Error ? err.message : "Smart 911 dispatch failed.",
          }));
        } finally {
          if (runTokenRef.current === token) setBusyStage(null);
        }
      } else if (stageIdx === 6) {
        setBusyStage(6);
        try {
          const { registrations, overview } = await runStage6PopulationSync();
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            recentRegistrations: registrations,
            dispatchOverview: overview,
            lastError: null,
          }));
        } catch (err) {
          if (runTokenRef.current !== token) return;
          setArtifacts((prev) => ({
            ...prev,
            lastError: err instanceof Error ? err.message : "Registry synchronization failed.",
          }));
        } finally {
          if (runTokenRef.current === token) setBusyStage(null);
        }
      }
    };

    void execute();
  }, [status, currentStage.index]);

  const start = useCallback(async () => {
    const validKeys: ScenarioKey[] = ["NORMAL", "INFRASTRUCTURE", "EARTHQUAKE", "TSUNAMI", "COMBINED"];
    preDemoScenarioRef.current = validKeys.includes(currentScenario as ScenarioKey)
      ? (currentScenario as ScenarioKey)
      : "INFRASTRUCTURE";
    runTokenRef.current += 1;
    executedStagesRef.current = new Set();
    lastCameraStageRef.current = null;
    setArtifacts(createEmptyArtifacts());
    setElapsedMs(0);
    setCameraTarget({ ...DEMO_CAMERAS[1] });
    setStatus("RUNNING");
  }, [currentScenario]);

  const pause = useCallback(() => {
    setStatus((prev) => (prev === "RUNNING" ? "PAUSED" : prev));
  }, []);

  const resume = useCallback(() => {
    setStatus((prev) => (prev === "PAUSED" ? "RUNNING" : prev));
  }, []);

  const reset = useCallback(async () => {
    runTokenRef.current += 1;
    executedStagesRef.current = new Set();
    lastCameraStageRef.current = null;
    setStatus("PAUSED");
    setBusyStage(0);
    try {
      await havenApi.resetDoomfallDemo(preDemoScenarioRef.current);
      await onRefreshRef.current();
    } catch {
      // Non-fatal; allow clean UI reset
    } finally {
      setBusyStage(null);
      setArtifacts(createEmptyArtifacts());
      setElapsedMs(0);
      setCameraTarget({ ...DEMO_CAMERAS[1] });
    }
  }, []);

  const replay = useCallback(async () => {
    runTokenRef.current += 1;
    executedStagesRef.current = new Set();
    lastCameraStageRef.current = null;
    setArtifacts(createEmptyArtifacts());
    setElapsedMs(0);
    setCameraTarget({ ...DEMO_CAMERAS[1] });
    setStatus("RUNNING");
  }, []);

  const exit = useCallback(async () => {
    runTokenRef.current += 1;
    executedStagesRef.current = new Set();
    lastCameraStageRef.current = null;
    setBusyStage(0);
    try {
      await havenApi.resetDoomfallDemo(preDemoScenarioRef.current);
      await onRefreshRef.current();
    } catch {
      // Allow exiting cleanly even on network blip
    } finally {
      setBusyStage(null);
      setArtifacts(createEmptyArtifacts());
      setElapsedMs(0);
      setCameraTarget(null);
      setStatus("IDLE");
    }
  }, []);

  const jumpToStage = useCallback((stageIndex: number) => {
    const target = DEMO_STAGES.find((s) => s.index === stageIndex);
    if (!target) return;
    lastCameraStageRef.current = null;
    setElapsedMs(target.startSec * 1000 + 50);
    setCameraTarget({ ...DEMO_CAMERAS[target.index] });
  }, []);

  // Deterministic stage sub-beats computed purely from elapsedSec:
  // Stage 3 (40s-70s): 40s-52s highlights the dashed crimson REJECTED route; >=52s reveals the EMERALD alternative
  const showRejectedRoute = active && elapsedSec >= 40 && Boolean(artifacts.routePlan);
  const showClearRoute = active && elapsedSec >= 51 && Boolean(artifacts.routePlan);

  // Stage 5 (95s-125s): 5 crisp dispatch sequence beats across 30s
  const stage5Elapsed = Math.max(0, elapsedSec - 95);
  const dispatchSequenceStep =
    elapsedSec < 95
      ? 0
      : stage5Elapsed < 4
        ? 1
        : stage5Elapsed < 9
          ? 2
          : stage5Elapsed < 14
            ? 3
            : stage5Elapsed < 19
              ? 4
              : 5;

  // Stage 7 final brand presentation: 152s–160s (or COMPLETED)
  const showBrandReveal = active && (elapsedSec >= 152 || status === "COMPLETED");

  return {
    status,
    active,
    elapsedSec,
    remainingSec,
    overallProgress,
    currentStage,
    stageProgress,
    busyStage,
    cameraTarget,
    artifacts,
    showBrandReveal,
    showRejectedRoute,
    showClearRoute,
    dispatchSequenceStep,
    start,
    pause,
    resume,
    reset,
    replay,
    exit,
    jumpToStage,
  };
}
