import { describe, expect, test, vi } from "vitest";
import {
  createInitialCoachVoiceOrchestratorState,
  deliverCoachVoiceCue,
  selectCoachVoiceCue
} from "../coach/coachVoiceOrchestrator";
import { buildCoachBrainContext, createAiCoachEvent } from "../coach/coachBrain";
import { createInitialLiveCoachState } from "../coach/liveCoachRuntime";
import { buildLiveWorkoutPlan } from "../workouts/planService";
import type { AiCoachEvent, AiCoachEventType, FormFault, LiveCoachState, PendingCoachCue } from "../coach/types";

const hipsSaggingFault: FormFault = {
  code: "hips_sagging",
  label: "Hips sagging",
  severity: "warning",
  penalty: 18,
  cue: "Lift your hips."
};

function liveState(params: {
  cleanReps?: number;
  partialReps?: number;
  targetReps?: number;
  faults?: FormFault[];
  safetyStop?: boolean;
} = {}): LiveCoachState {
  const targetReps = params.targetReps ?? 6;
  const plan = buildLiveWorkoutPlan([{
    id: "incline-push-up",
    name: "Incline push-up",
    section: "Strength",
    targetReps,
    durationSec: 30,
    totalSets: 1,
    restSec: 30,
    coachingFocus: ["clean range"]
  }], "test");
  const state = createInitialLiveCoachState(plan);
  return {
    ...state,
    sessionPhase: params.safetyStop ? "safety_stop" : "exercise_active",
    userConfirmedReady: !params.safetyStop,
    visibility: {
      cameraPermissionGranted: true,
      cameraActive: true,
      userVisible: true,
      fullBodyVisible: true,
      trackingActive: true,
      confidence: 0.96,
      missingParts: []
    },
    analyzer: {
      ...state.analyzer,
      cleanRepCount: params.cleanReps ?? 0,
      partialRepCount: params.partialReps ?? 0,
      currentFaults: params.faults ?? []
    },
    safety: {
      ...state.safety,
      stopActive: params.safetyStop ?? false,
      reason: params.safetyStop ? "dizziness" : null,
      message: params.safetyStop ? "Dizziness reported. Stop the workout now." : "",
      nextAction: params.safetyStop ? "end_workout" : null
    }
  };
}

function pendingCue(
  state: LiveCoachState,
  type: AiCoachEventType,
  priority: AiCoachEvent["priority"],
  timestampMs: number,
  payload: AiCoachEvent["payload"] = {}
): PendingCoachCue {
  const event = createAiCoachEvent(type, type, priority, timestampMs, payload);
  const context = buildCoachBrainContext({
    phase: state.sessionPhase,
    visibility: state.visibility,
    exercise: state.activeExercise,
    analyzer: state.analyzer,
    fatigue: state.fatigue,
    safety: state.safety,
    secondsLeft: state.secondsLeft,
    userConfirmedReady: state.userConfirmedReady,
    recentEvent: event,
    workout: {
      planId: state.workoutPlan.id,
      currentStepIndex: state.currentStepIndex,
      totalSteps: state.workoutPlan.steps.length,
      currentExerciseIndex: state.currentExerciseIndex,
      totalExercises: state.activeExercise.totalExercises,
      currentSet: state.currentSet,
      totalSets: state.totalSets,
      completedSets: state.completedSets,
      completedExercises: state.completedExercises,
      restSecondsRemaining: state.rest.secondsRemaining
    }
  });
  return {
    id: event.id,
    event,
    context,
    fallbackText: type,
    interrupt: priority === "critical" || priority === "high",
    source: "fallback"
  };
}

describe("CoachVoiceOrchestrator", () => {
  test("chooses safety over rep and form cues", () => {
    const state = liveState({ cleanReps: 1, faults: [hipsSaggingFault], safetyStop: true });
    const decision = selectCoachVoiceCue({
      pendingCues: [
        pendingCue(state, "rep_completed", "normal", 10_000, { cleanReps: 1, targetReps: 6 }),
        pendingCue(state, "bad_form_detected", "high", 10_001, { fault: "hips_sagging" }),
        pendingCue(state, "safety_stop", "critical", 10_002, { reason: "dizziness", nextAction: "end_workout" })
      ],
      liveState: state,
      voiceState: createInitialCoachVoiceOrchestratorState(),
      nowMs: 10_002
    });

    expect(decision.action).toBe("speak");
    expect(decision.cue?.eventType).toBe("safety_stop");
    expect(decision.cue?.priority).toBe("critical");
    expect(decision.cue?.interrupt).toBe(true);
  });

  test("suppresses repeated form cues inside cooldown", () => {
    const state = liveState({ faults: [hipsSaggingFault] });
    let voiceState = createInitialCoachVoiceOrchestratorState();
    const first = selectCoachVoiceCue({
      pendingCue: pendingCue(state, "bad_form_detected", "high", 10_000, { fault: "hips_sagging" }),
      liveState: state,
      voiceState,
      nowMs: 10_000
    });
    voiceState = first.nextState;
    const second = selectCoachVoiceCue({
      pendingCue: pendingCue(state, "bad_form_detected", "high", 11_000, { fault: "hips_sagging" }),
      liveState: state,
      voiceState,
      nowMs: 11_000
    });

    expect(first.action).toBe("speak");
    expect(second.action).toBe("record_only");
    expect(second.reason).toBe("cooldown");
    expect(second.cue?.source).toBe("skipped");
  });

  test("lets safety cues bypass cooldown and interruption limits", () => {
    const state = liveState({ safetyStop: true });
    let voiceState = createInitialCoachVoiceOrchestratorState();
    const first = selectCoachVoiceCue({
      pendingCue: pendingCue(state, "safety_stop", "critical", 20_000, { reason: "dizziness", nextAction: "end_workout" }),
      liveState: state,
      voiceState,
      nowMs: 20_000
    });
    voiceState = first.nextState;
    const second = selectCoachVoiceCue({
      pendingCue: pendingCue(state, "safety_stop", "critical", 20_050, { reason: "dizziness", nextAction: "end_workout" }),
      liveState: state,
      voiceState,
      nowMs: 20_050
    });

    expect(first.action).toBe("speak");
    expect(second.action).toBe("speak");
    expect(second.cue?.interrupt).toBe(true);
  });

  test("falls back to Expo Speech when realtime delivery fails", async () => {
    const state = liveState({ cleanReps: 1, targetReps: 10 });
    const decision = selectCoachVoiceCue({
      pendingCue: pendingCue(state, "rep_completed", "normal", 30_000, { cleanReps: 1, targetReps: 10 }),
      liveState: state,
      voiceState: createInitialCoachVoiceOrchestratorState(),
      style: "high_energy",
      nowMs: 30_000
    });
    const realtimeSpeak = vi.fn(() => Promise.reject(new Error("disconnected")));
    const expoSpeak = vi.fn(() => Promise.resolve());

    const delivered = await deliverCoachVoiceCue(decision.cue!, {
      nowMs: 30_100,
      realtime: {
        source: "realtime",
        isAvailable: () => true,
        speak: realtimeSpeak
      },
      expoSpeech: {
        source: "expo_speech",
        speak: expoSpeak
      }
    });

    expect(realtimeSpeak).toHaveBeenCalledTimes(1);
    expect(expoSpeak).toHaveBeenCalledTimes(1);
    expect(delivered.source).toBe("expo_speech");
  });

  test("records muted cues without speaking", () => {
    const state = liveState({ cleanReps: 1, targetReps: 10 });
    const decision = selectCoachVoiceCue({
      pendingCue: pendingCue(state, "rep_completed", "normal", 40_000, { cleanReps: 1, targetReps: 10 }),
      liveState: state,
      voiceState: createInitialCoachVoiceOrchestratorState(),
      enabled: false,
      nowMs: 40_000
    });

    expect(decision.action).toBe("record_only");
    expect(decision.reason).toBe("muted");
    expect(decision.cue?.source).toBe("muted");
  });

  test("coach style changes cue frequency without changing truth context", () => {
    const countSpoken = (style: "calm" | "high_energy") => {
      let voiceState = createInitialCoachVoiceOrchestratorState();
      let spoken = 0;
      for (let rep = 1; rep <= 6; rep += 1) {
        const state = liveState({ cleanReps: rep, targetReps: 12 });
        const decision = selectCoachVoiceCue({
          pendingCue: pendingCue(state, "rep_completed", "normal", 50_000 + rep * 10_000, { cleanReps: rep, targetReps: 12 }),
          liveState: state,
          voiceState,
          style,
          nowMs: 50_000 + rep * 10_000
        });
        voiceState = decision.nextState;
        if (decision.action === "speak") spoken += 1;
        expect(decision.cue?.context.cleanReps).toBe(rep);
      }
      return spoken;
    };

    const calmCount = countSpoken("calm");
    const highEnergyCount = countSpoken("high_energy");

    expect(highEnergyCount).toBeGreaterThan(calmCount);
    expect(calmCount).toBeLessThan(6);
  });

  test("uses deterministic remaining reps without inventing progress", () => {
    const state = liveState({ cleanReps: 3, targetReps: 5 });
    const decision = selectCoachVoiceCue({
      pendingCue: pendingCue(state, "rep_completed", "normal", 70_000, { cleanReps: 3, targetReps: 5 }),
      liveState: state,
      voiceState: createInitialCoachVoiceOrchestratorState(),
      style: "balanced",
      nowMs: 70_000
    });

    expect(decision.cue?.context.cleanReps).toBe(3);
    expect(decision.cue?.context.targetReps).toBe(5);
    expect(decision.cue?.context.remainingReps).toBe(2);
    expect(decision.cue?.text.toLowerCase()).toContain("two");
    expect(decision.cue?.text.toLowerCase()).not.toContain("three more");
  });

  test("full rep flow emits selective cues instead of speaking on every low-priority event", () => {
    let voiceState = createInitialCoachVoiceOrchestratorState();
    let spoken = 0;
    for (let rep = 1; rep <= 6; rep += 1) {
      const state = liveState({ cleanReps: rep, targetReps: 12 });
      const decision = selectCoachVoiceCue({
        pendingCue: pendingCue(state, "rep_completed", "normal", 80_000 + rep * 10_000, { cleanReps: rep, targetReps: 12 }),
        liveState: state,
        voiceState,
        style: "balanced",
        nowMs: 80_000 + rep * 10_000
      });
      voiceState = decision.nextState;
      if (decision.action === "speak") spoken += 1;
    }

    expect(spoken).toBeGreaterThan(0);
    expect(spoken).toBeLessThan(6);
  });
});
