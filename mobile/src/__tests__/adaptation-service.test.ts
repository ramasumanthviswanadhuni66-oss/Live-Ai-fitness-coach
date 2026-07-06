import { describe, expect, test } from "vitest";

import {
  adaptPlanAfterSession,
  adaptationDecisionToSummary,
  summarizeSessionForAdaptation
} from "../workouts/adaptationService";
import { normalizeWeeklyWorkoutPlan } from "../workouts/planService";
import type { CoachEvent, ExerciseAnalyzerSupport, ExerciseId, FormFaultCode, SessionReport, SetSummary, WeeklyWorkoutPlan } from "../coach/types";

const FAULT_CODES: FormFaultCode[] = [
  "low_visibility",
  "partial_depth",
  "hips_sagging",
  "neck_not_neutral",
  "elbows_flared",
  "knees_caving",
  "torso_folding",
  "unstable_tempo"
];

function emptyFaults(overrides: Partial<Record<FormFaultCode, number>> = {}): Record<FormFaultCode, number> {
  return FAULT_CODES.reduce<Record<FormFaultCode, number>>((faults, code) => {
    faults[code] = overrides[code] ?? 0;
    return faults;
  }, {} as Record<FormFaultCode, number>);
}

function weeklyPlan(kind: "rep" | "timer" = "rep"): WeeklyWorkoutPlan {
  const exercise = kind === "timer"
    ? { name: "Mountain climbers", section: "Stamina", durationOrReps: "30 sec", sets: 1, restSeconds: 30 }
    : { name: "Incline push-up", section: "Strength", durationOrReps: "8 reps", sets: 1, restSeconds: 30 };

  return normalizeWeeklyWorkoutPlan({
    planVersion: "0.6",
    planLengthWeeks: 1,
    generatedAt: "2026-07-05T00:00:00Z",
    source: "test",
    goal: "strength",
    level: "Beginner",
    daysPerWeek: 2,
    weeks: [{
      weekNumber: 1,
      days: [
        {
          dayId: "day-1",
          dayNumber: 1,
          title: "Completed day",
          focus: "Baseline",
          status: "completed",
          exercises: [exercise]
        },
        {
          dayId: "day-2",
          dayNumber: 2,
          title: "Tomorrow",
          focus: "Adapted target",
          status: "planned",
          exercises: [exercise]
        }
      ]
    }]
  });
}

function setSummary(params: {
  cleanReps?: number;
  partialReps?: number;
  targetReps?: number;
  durationSec?: number;
  averageFormScore?: number;
  faults?: Partial<Record<FormFaultCode, number>>;
  restExtensions?: number;
  analyzerSupport?: ExerciseAnalyzerSupport;
  stableExerciseId?: string;
  exerciseId?: ExerciseId;
  exerciseName?: string;
  completed?: boolean;
} = {}): SetSummary {
  const analyzerSupport = params.analyzerSupport ?? "supported";
  const targetReps = analyzerSupport === "timer_only" ? 0 : params.targetReps ?? 8;
  return {
    stepIndex: 0,
    exerciseIndex: 0,
    exerciseId: params.exerciseId ?? (analyzerSupport === "timer_only" ? "plank" : "incline-push-up"),
    stableExerciseId: params.stableExerciseId ?? (analyzerSupport === "timer_only" ? "mountain-climbers" : "incline-push-up"),
    exerciseName: params.exerciseName ?? (analyzerSupport === "timer_only" ? "Mountain Climbers" : "Incline push-up"),
    section: analyzerSupport === "timer_only" ? "Stamina" : "Strength",
    analyzerSupport,
    setNumber: 1,
    totalSets: 1,
    targetReps,
    durationSec: params.durationSec ?? (analyzerSupport === "timer_only" ? 30 : 35),
    restSec: 30,
    cleanReps: params.cleanReps ?? targetReps,
    partialReps: params.partialReps ?? 0,
    averageFormScore: params.averageFormScore ?? 94,
    faults: emptyFaults(params.faults),
    reps: [],
    restExtensions: params.restExtensions ?? 0,
    restSkipped: false,
    regressed: false,
    completed: params.completed ?? true,
    planVersion: "0.6",
    dayId: "day-1",
    weekNumber: 1,
    dayNumber: 1,
    workoutTitle: "Completed day",
    workoutFocus: "Baseline"
  };
}

function event(type: CoachEvent["type"], payload: CoachEvent["payload"] = {}): CoachEvent {
  return {
    id: `${type}-event`,
    timestampMs: 1000,
    type,
    exerciseId: "incline-push-up",
    message: type,
    payload
  };
}

function report(set: SetSummary, params: { safetyStop?: boolean; safetyReason?: string; events?: CoachEvent[] } = {}): SessionReport {
  return {
    sessionId: "session-v06",
    startedAt: "2026-07-05T10:00:00Z",
    updatedAt: "2026-07-05T10:10:00Z",
    currentSet: set,
    setResults: [set],
    exerciseResults: [],
    events: params.events ?? [],
    completed: !params.safetyStop,
    stoppedReason: params.safetyStop ? params.safetyReason ?? "safety_stop" : "completed",
    readinessAdjustment: 0,
    nextPlanAction: "deterministic test action",
    safetyStop: params.safetyStop ?? false,
    safetyStopReason: params.safetyReason
  };
}

function targetExercise(plan: WeeklyWorkoutPlan) {
  return plan.weeks[0].days[1].exercises[0];
}

describe("adaptation service", () => {
  test("high form with all targets met allows only a small rep progression", () => {
    const result = adaptPlanAfterSession(weeklyPlan(), report(setSummary({ averageFormScore: 96 })), {
      completedDayId: "day-1",
      createdAt: "2026-07-05T10:10:00Z"
    });

    expect(result.decision.ruleId).toBe("high_quality_progression");
    expect(result.decision.severity).toBe("small_progression");
    expect(targetExercise(result.plan).targetReps).toBe(9);
    expect(result.plan.revisionNumber).toBe(1);
    expect(result.plan.revisionHistory).toHaveLength(1);
  });

  test("acceptable form repeats the next workout without changing targets", () => {
    const result = adaptPlanAfterSession(weeklyPlan(), report(setSummary({ averageFormScore: 87 })), {
      completedDayId: "day-1",
      createdAt: "2026-07-05T10:10:00Z"
    });

    expect(result.decision.ruleId).toBe("repeat_quality");
    expect(result.decision.changedItems[0].field).toBe("noChange");
    expect(targetExercise(result.plan).targetReps).toBe(8);
  });

  test("poor form regresses the target and extends rest", () => {
    const result = adaptPlanAfterSession(weeklyPlan(), report(setSummary({ averageFormScore: 74 })), {
      completedDayId: "day-1",
      createdAt: "2026-07-05T10:10:00Z"
    });

    expect(result.decision.ruleId).toBe("poor_form_regress");
    expect(targetExercise(result.plan).targetReps).toBe(7);
    expect(targetExercise(result.plan).restSec).toBe(45);
  });

  test("missed reps reduce the next related target conservatively", () => {
    const result = adaptPlanAfterSession(weeklyPlan(), report(setSummary({ cleanReps: 6, targetReps: 8, averageFormScore: 90 })), {
      completedDayId: "day-1",
      createdAt: "2026-07-05T10:10:00Z"
    });

    expect(result.decision.ruleId).toBe("missed_reps_reduce");
    expect(result.decision.sessionSummary.missedReps).toBe(2);
    expect(targetExercise(result.plan).targetReps).toBe(7);
  });

  test("fatigue extends rest without progressing reps", () => {
    const result = adaptPlanAfterSession(
      weeklyPlan(),
      report(setSummary({ restExtensions: 15, averageFormScore: 88 }), {
        events: [event("rest_recommended", { extended: true, extensionSec: 15 })]
      }),
      { completedDayId: "day-1", createdAt: "2026-07-05T10:10:00Z" }
    );

    expect(result.decision.ruleId).toBe("fatigue_extend_rest");
    expect(result.decision.sessionSummary.fatigueDetected).toBe(true);
    expect(targetExercise(result.plan).targetReps).toBe(8);
    expect(targetExercise(result.plan).restSec).toBe(45);
  });

  test("repeated visibility issue asks for camera repositioning instead of progression", () => {
    const result = adaptPlanAfterSession(
      weeklyPlan(),
      report(setSummary({ averageFormScore: 90, faults: { low_visibility: 3 } })),
      { completedDayId: "day-1", createdAt: "2026-07-05T10:10:00Z" }
    );

    expect(result.decision.ruleId).toBe("visibility_reposition");
    expect(result.decision.safetyNotes.join(" ")).toContain("camera");
    expect(result.decision.changedItems[0].field).toBe("noChange");
  });

  test("safety stop blocks progression and swaps the next related exercise to recovery work", () => {
    const result = adaptPlanAfterSession(
      weeklyPlan(),
      report(setSummary({ averageFormScore: 92 }), { safetyStop: true, safetyReason: "chest_tightness" }),
      { completedDayId: "day-1", createdAt: "2026-07-05T10:10:00Z", safetyReason: "chest_tightness" }
    );

    expect(result.decision.ruleId).toBe("safety_stop");
    expect(result.decision.severity).toBe("safety_stop");
    expect(targetExercise(result.plan).displayName).toBe("Recovery plank");
    expect(targetExercise(result.plan).targetReps).toBe(0);
    expect(targetExercise(result.plan).restSec).toBeGreaterThanOrEqual(45);
    expect(result.decision.safetyNotes.join(" ")).toContain("professional guidance");
  });

  test("timer-only sessions progress duration only after clean completion", () => {
    const result = adaptPlanAfterSession(
      weeklyPlan("timer"),
      report(setSummary({ analyzerSupport: "timer_only", averageFormScore: 96 })),
      { completedDayId: "day-1", createdAt: "2026-07-05T10:10:00Z" }
    );

    expect(result.decision.ruleId).toBe("timer_only_progress");
    expect(targetExercise(result.plan).analyzerSupport).toBe("timer_only");
    expect(targetExercise(result.plan).durationSec).toBe(35);
  });

  test("summarizes session metrics for the post-workout view", () => {
    const summary = summarizeSessionForAdaptation(report(setSummary({
      cleanReps: 5,
      partialReps: 2,
      targetReps: 8,
      averageFormScore: 82,
      faults: { partial_depth: 2 }
    })));

    expect(summary.cleanReps).toBe(5);
    expect(summary.partialReps).toBe(2);
    expect(summary.missedReps).toBe(3);
    expect(summary.faultCounts.partial_depth).toBe(2);
  });

  test("summary text is derived from the deterministic decision", () => {
    const result = adaptPlanAfterSession(weeklyPlan(), report(setSummary({ averageFormScore: 96 })), {
      completedDayId: "day-1",
      createdAt: "2026-07-05T10:10:00Z"
    });
    const summary = adaptationDecisionToSummary(result.decision);

    expect(summary.title).toContain("upward");
    expect(summary.metrics.averageFormScore).toBe(96);
    expect(summary.changeText).toContain("targetReps");
  });
});
