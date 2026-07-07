import { describe, expect, test } from "vitest";

import { buildCoachBrainContext, createAiCoachEvent } from "../coach/coachBrain";
import { buildReadonlyAiCoachContext, validateAiPlanEditRequest } from "../coach/aiCoachContract";
import { EXERCISE_REGISTRY, isPoseAnalyzerSupported, resolveRegistryExercise } from "../coach/exerciseRegistry";
import type { SessionReport, WeeklyWorkoutPlan } from "../coach/types";
import {
  canAccessOrganizationDashboard,
  canManageTrainerClient,
  hasCapability,
  resolveAccountAccess,
  type UserAccountProfile
} from "../workouts/accountService";
import {
  createWeeklyPlanFromProgram,
  normalizeTrainingProgram,
  selectWorkoutFromSources
} from "../workouts/programService";
import { defaultHealthProviderDiagnostics, summarizeLongTermProgress, summarizeRecoveryReadiness } from "../workouts/progressService";
import { createSafetyPreferenceProfile, evaluateExerciseSafety } from "../workouts/safetyService";
import { normalizeWeeklyWorkoutPlan } from "../workouts/planService";

describe("Version 2.0 platform foundation", () => {
  test("gates capabilities by entitlement tier and expiry", () => {
    const plusAccess = resolveAccountAccess({
      userId: "user-1",
      accountMode: "individual",
      roles: ["user"],
      entitlement: {
        userId: "user-1",
        tier: "plus",
        status: "active",
        provider: "local",
        currentPeriodEndsAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-07-06T00:00:00Z"
      }
    }, new Date("2026-07-06T00:00:00Z"));

    const expiredAccess = resolveAccountAccess({
      userId: "user-1",
      accountMode: "individual",
      roles: ["user"],
      entitlement: {
        userId: "user-1",
        tier: "enterprise",
        status: "active",
        provider: "local",
        currentPeriodEndsAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-07-06T00:00:00Z"
      }
    }, new Date("2026-07-06T00:00:00Z"));

    expect(hasCapability(plusAccess, "custom_programs")).toBe(true);
    expect(hasCapability(plusAccess, "organization_dashboards")).toBe(false);
    expect(expiredAccess.tier).toBe("free");
    expect(hasCapability(expiredAccess, "organization_dashboards")).toBe(false);
  });

  test("checks trainer and organization permissions deterministically", () => {
    const profile: UserAccountProfile = {
      userId: "trainer-1",
      accountMode: "organization_member",
      roles: ["trainer", "organization_admin"],
      entitlement: {
        userId: "trainer-1",
        tier: "enterprise",
        status: "active",
        provider: "local",
        updatedAt: "2026-07-06T00:00:00Z"
      },
      organizationMemberships: [{ organizationId: "org-1", userId: "trainer-1", role: "admin", status: "active" }],
      trainerRelationships: [{ trainerUserId: "trainer-1", clientUserId: "client-1", status: "active", permissions: ["view_progress", "assign_programs"] }]
    };

    expect(canAccessOrganizationDashboard(profile, "org-1")).toBe(true);
    expect(canManageTrainerClient(profile, "client-1")).toBe(true);
    expect(canManageTrainerClient(profile, "client-2")).toBe(false);
  });

  test("exposes analyzer registry metadata and timer-only fallback", () => {
    expect(isPoseAnalyzerSupported("incline-push-up")).toBe(true);
    expect(isPoseAnalyzerSupported("mountain-climbers")).toBe(false);
    expect(EXERCISE_REGISTRY.find((entry) => entry.stableExerciseId === "bodyweight-squat")?.requiredCameraView).toBe("front");

    const unsupported = resolveRegistryExercise("Kettlebell swing");
    expect(unsupported.analyzerSupport).toBe("timer_only");
    expect(unsupported.exerciseId).toBe("plank");
    expect(unsupported.safetyNotes.join(" ")).toContain("No deterministic analyzer");
  });

  test("normalizes custom programs and selects assigned workouts before generated plans", () => {
    const assigned = normalizeTrainingProgram({
      id: "assigned-1",
      title: "Trainer starter",
      source: "trainer_assigned",
      author: { id: "trainer-1", displayName: "Coach", role: "trainer" },
      blocks: [{
        id: "block-1",
        days: [{
          dayId: "assigned-day",
          weekNumber: 1,
          dayNumber: 1,
          title: "Assigned day",
          focus: "Trainer plan",
          exercises: [{ name: "Mountain climbers", section: "Core", durationSec: 30, sets: 1, restSec: 20 }]
        }]
      }]
    });
    const generated = normalizeWeeklyWorkoutPlan({
      planVersion: "2.0",
      planLengthWeeks: 1,
      daysPerWeek: 1,
      weeks: [{
        weekNumber: 1,
        days: [{
          dayId: "generated-day",
          dayNumber: 1,
          title: "Generated day",
          focus: "Generated",
          status: "planned",
          exercises: [{ name: "Incline push-up", section: "Strength", durationOrReps: "8 reps", sets: 1, restSeconds: 20 }]
        }]
      }]
    });

    expect(assigned.valid).toBe(true);
    const programPlan = createWeeklyPlanFromProgram(assigned.program);
    expect(programPlan.weeks[0].days[0].exercises[0].analyzerSupport).toBe("timer_only");

    const selection = selectWorkoutFromSources({
      assignedProgram: assigned.program,
      generatedPlan: generated,
      now: new Date("2026-07-06T10:00:00Z")
    });
    expect(selection.source).toBe("assigned_program");
    expect(selection.day?.dayId).toBe("assigned-day");
  });

  test("summarizes long-term progress and conservative recovery actions", () => {
    const report = createReport({
      completed: true,
      cleanReps: 8,
      partialReps: 3,
      averageFormScore: 76,
      restExtensions: 15,
      safetyStop: false
    });
    const progress = summarizeLongTermProgress([report]);
    const recovery = summarizeRecoveryReadiness({
      reports: [report],
      sleep: [{ date: "2026-07-06", durationHours: 5.5, quality: "poor" }],
      recovery: [{ date: "2026-07-06", soreness: "high", stress: "high", painFlags: [] }]
    });

    expect(progress.cleanReps).toBe(8);
    expect(progress.partialReps).toBe(3);
    expect(progress.nextFocus).toContain("Repeat or regress");
    expect(recovery.nextAction).toBe("swap_to_recovery");
    expect(defaultHealthProviderDiagnostics("apple_health").status).toBe("unverified");
  });

  test("applies injury-aware substitutions and blocks serious symptoms", () => {
    const plan = normalizeWeeklyWorkoutPlan({
      planVersion: "2.0",
      planLengthWeeks: 1,
      daysPerWeek: 1,
      weeks: [{
        weekNumber: 1,
        days: [{
          dayId: "day-1",
          dayNumber: 1,
          title: "Leg day",
          focus: "Squat",
          status: "planned",
          exercises: [{ name: "Bodyweight squat", section: "Strength", durationOrReps: "10 reps", sets: 1, restSeconds: 30 }]
        }]
      }]
    });
    const squat = plan.weeks[0].days[0].exercises[0];
    const kneeDecision = evaluateExerciseSafety(squat, createSafetyPreferenceProfile({ injuryAreas: ["knee"] }));
    const seriousDecision = evaluateExerciseSafety(squat, createSafetyPreferenceProfile({ painFlags: ["chest_tightness"] }));

    expect(kneeDecision.action).toBe("reduce_reps");
    expect(kneeDecision.exercise.targetReps).toBeLessThan(squat.targetReps);
    expect(seriousDecision.action).toBe("stop_session");
    expect(seriousDecision.explanation).toContain("professional guidance");
  });

  test("AI context is read-only and plan edits cannot invent engine truth", () => {
    const event = createAiCoachEvent("rep_completed", "Rep completed", "normal", 1000, { repCount: 1 });
    const context = buildCoachBrainContext({
      phase: "exercise_active",
      visibility: { cameraPermissionGranted: true, cameraActive: true, userVisible: true, fullBodyVisible: true, trackingActive: true, confidence: 0.95, missingParts: [] },
      exercise: {
        stepIndex: 0,
        exerciseIndex: 0,
        totalExercises: 1,
        id: "incline-push-up",
        stableExerciseId: "incline-push-up",
        name: "Incline push-up",
        section: "Strength",
        analyzerSupport: "supported",
        targetReps: 8,
        durationSec: 35,
        restSec: 30,
        setNumber: 1,
        totalSets: 1,
        roundNumber: 1,
        totalRounds: 1,
        coachingFocus: ["controlled depth"]
      },
      analyzer: {
        exerciseId: "incline-push-up",
        phase: "top",
        repCount: 1,
        cleanRepCount: 1,
        partialRepCount: 0,
        formScore: 95,
        currentFaults: [],
        bottomReachedThisRep: false,
        minPrimaryAngle: 180,
        lastPrimaryAngle: 170,
        lastTimestampMs: 1000,
        lastRepAtMs: 1000,
        tempoMs: [],
        consecutivePartialReps: 0,
        consecutiveFaultFrames: 0,
        formScoreHistory: [95],
        fatigueDetected: false,
        restRecommended: false
      },
      secondsLeft: 30,
      userConfirmedReady: true,
      recentEvent: event
    });
    const readonly = buildReadonlyAiCoachContext(context);
    const plan: WeeklyWorkoutPlan = normalizeWeeklyWorkoutPlan({ planVersion: "2.0", weeks: [{ weekNumber: 1, days: [{ dayId: "day", dayNumber: 1, title: "Day", focus: "Focus", exercises: [{ name: "Plank", section: "Core", durationOrReps: "20 sec", sets: 1 }] }] }] });
    const validation = validateAiPlanEditRequest({
      requestedBy: "ai",
      language: "en",
      personality: "balanced",
      patch: { cleanReps: 99, goal: "Build consistency" }
    }, plan);

    expect(readonly.engineTruth.cleanReps).toBe(1);
    expect(validation.accepted).toBe(false);
    expect(validation.sanitizedPatch.cleanReps).toBeUndefined();
    expect(validation.reasons.join(" ")).toContain("cleanReps");
  });
});

function createReport(params: {
  completed: boolean;
  cleanReps: number;
  partialReps: number;
  averageFormScore: number;
  restExtensions: number;
  safetyStop: boolean;
}): SessionReport {
  return {
    sessionId: "session-1",
    startedAt: "2026-07-06T10:00:00Z",
    updatedAt: "2026-07-06T10:20:00Z",
    currentSet: {
      stepIndex: 0,
      exerciseIndex: 0,
      exerciseId: "incline-push-up",
      stableExerciseId: "incline-push-up",
      exerciseName: "Incline push-up",
      section: "Strength",
      analyzerSupport: "supported",
      setNumber: 1,
      totalSets: 1,
      targetReps: 12,
      durationSec: 35,
      restSec: 30,
      cleanReps: params.cleanReps,
      partialReps: params.partialReps,
      averageFormScore: params.averageFormScore,
      faults: {
        low_visibility: 0,
        partial_depth: params.partialReps,
        hips_sagging: 0,
        neck_not_neutral: 0,
        elbows_flared: 0,
        knees_caving: 0,
        torso_folding: 0,
        unstable_tempo: params.restExtensions ? 1 : 0
      },
      reps: [],
      restExtensions: params.restExtensions,
      restSkipped: false,
      regressed: false,
      completed: params.completed
    },
    setResults: [],
    exerciseResults: [],
    events: params.restExtensions ? [{ id: "fatigue", timestampMs: 1, type: "fatigue_detected", exerciseId: "incline-push-up", message: "Fatigue" }] : [],
    completed: params.completed,
    readinessAdjustment: -2,
    nextPlanAction: "Extend rest.",
    safetyStop: params.safetyStop
  };
}
