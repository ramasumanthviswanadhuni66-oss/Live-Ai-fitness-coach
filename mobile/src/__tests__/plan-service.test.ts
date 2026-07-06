import { describe, expect, test } from "vitest";

import {
  buildWorkoutCompletionPayload,
  createDeterministicWorkoutPlan,
  createLiveWorkoutPlanFromWeeklyDay,
  extractPlanFromEdgeResponse,
  loadOrGenerateWorkoutPlan,
  markWorkoutDayCompleted,
  normalizeWeeklyWorkoutPlan,
  resolveExerciseForLivePlan,
  selectTodayWorkout
} from "../workouts/planService";

describe("workout plan service", () => {
  test("creates a 12-week deterministic fallback plan without credentials", () => {
    const plan = createDeterministicWorkoutPlan(
      { mainGoal: "Lose fat", fitnessLevel: "Beginner", workoutFrequency: "5 days per week" },
      { minutes: "35" },
      78
    );

    expect(plan.planLengthWeeks).toBe(12);
    expect(plan.daysPerWeek).toBe(5);
    expect(Array.isArray(plan.weeks)).toBe(true);
    expect((plan.weeks as unknown[])).toHaveLength(12);
  });

  test("extracts structured plan JSON from OpenAI Responses output", () => {
    const plan = { planLengthWeeks: 12, daysPerWeek: 5, weeks: [] };
    const extracted = extractPlanFromEdgeResponse({
      output: [
        {
          content: [
            {
              text: JSON.stringify(plan)
            }
          ]
        }
      ]
    });

    expect(extracted).toEqual(plan);
  });

  test("normalizes schema-valid weekly plan JSON", () => {
    const plan = normalizeWeeklyWorkoutPlan({
      planVersion: "1.0",
      planLengthWeeks: 12,
      generatedAt: "2026-07-05T00:00:00Z",
      source: "test",
      goal: "strength",
      level: "Beginner",
      daysPerWeek: 3,
      weeks: [{
        weekNumber: 1,
        days: [{
          dayId: "week-1-day-1",
          date: "2026-07-05",
          dayNumber: 1,
          title: "Push day",
          focus: "Push + core",
          status: "planned",
          exercises: [{
            stableExerciseId: "incline-push-up",
            exerciseId: "incline-push-up",
            displayName: "Incline push-up",
            section: "Strength",
            targetReps: 8,
            durationSec: 35,
            sets: 2,
            restSec: 30,
            coachingFocus: ["controlled depth"],
            analyzerSupport: "supported"
          }]
        }]
      }]
    });

    expect(plan.planVersion).toBe("1.0");
    expect(plan.weeks[0].days[0].exercises[0].exerciseId).toBe("incline-push-up");
    expect(plan.validationWarnings).toHaveLength(0);
  });

  test("invalid generated plans fall back deterministically with validation warnings", () => {
    const plan = normalizeWeeklyWorkoutPlan({ planVersion: "1.0", weeks: [] });

    expect(plan.source).toBe("deterministic_fallback");
    expect(plan.weeks[0].days[0].exercises.length).toBeGreaterThan(0);
    expect(plan.validationWarnings.join(" ")).toContain("fallback");
  });

  test("maps exercise aliases and unsupported exercises deterministically", () => {
    const pushup = resolveExerciseForLivePlan("Push up");
    const squat = resolveExerciseForLivePlan("Bodyweight squat");
    const unsupported = resolveExerciseForLivePlan("Mountain climbers");

    expect(pushup.exerciseId).toBe("incline-push-up");
    expect(pushup.analyzerSupport).toBe("substituted");
    expect(squat.exerciseId).toBe("bodyweight-squat");
    expect(unsupported.stableExerciseId).toBe("mountain-climbers");
    expect(unsupported.analyzerSupport).toBe("timer_only");
  });

  test("selects today's workout by date before day number", () => {
    const plan = normalizeWeeklyWorkoutPlan({
      planVersion: "1.0",
      planLengthWeeks: 1,
      daysPerWeek: 2,
      weeks: [{
        weekNumber: 1,
        days: [
          {
            dayId: "wrong-day-number",
            date: "2026-07-04",
            dayNumber: 7,
            title: "Yesterday",
            focus: "Old",
            status: "planned",
            exercises: [{ name: "Squat", section: "Strength", durationOrReps: "8 reps", sets: 1, restSeconds: 10 }]
          },
          {
            dayId: "today-by-date",
            date: "2026-07-05",
            dayNumber: 1,
            title: "Today",
            focus: "Exact date",
            status: "planned",
            exercises: [{ name: "Plank", section: "Core", durationOrReps: "20 sec", sets: 1, restSeconds: 10 }]
          }
        ]
      }]
    });

    const selected = selectTodayWorkout(plan, new Date("2026-07-05T12:00:00"));

    expect(selected.reason).toBe("date_match");
    expect(selected.day?.dayId).toBe("today-by-date");
  });

  test("builds LiveWorkoutPlan from selected weekly day in exact order", () => {
    const plan = normalizeWeeklyWorkoutPlan({
      planVersion: "1.0",
      planLengthWeeks: 1,
      daysPerWeek: 1,
      weeks: [{
        weekNumber: 1,
        days: [{
          dayId: "ordered-day",
          dayNumber: 1,
          title: "Ordered live day",
          focus: "Order",
          status: "planned",
          exercises: [
            { name: "Bodyweight squat", section: "Strength", durationOrReps: "6 reps", sets: 2, restSeconds: 15 },
            { name: "Jumping jacks", section: "Stamina", durationOrReps: "20 sec", sets: 1, restSeconds: 10 },
            { name: "Plank", section: "Core", durationOrReps: "25 sec", sets: 1, restSeconds: 0 }
          ]
        }]
      }]
    });
    const day = plan.weeks[0].days[0];
    const livePlan = createLiveWorkoutPlanFromWeeklyDay(day, plan);

    expect(livePlan.dayId).toBe("ordered-day");
    expect(livePlan.steps.map((step) => step.name)).toEqual([
      "Bodyweight squat",
      "Bodyweight squat",
      "Jumping Jacks",
      "Plank"
    ]);
    expect(livePlan.steps[2].analyzerSupport).toBe("timer_only");
    expect(livePlan.steps[2].targetReps).toBe(0);
  });

  test("marks completed day locally and builds completion persistence payload", () => {
    const plan = normalizeWeeklyWorkoutPlan(createDeterministicWorkoutPlan({}, {}, 80));
    const day = plan.weeks[0].days[0];
    const completed = markWorkoutDayCompleted(plan, day.dayId, {
      completedAt: "2026-07-05T10:00:00Z",
      sessionId: "session-1"
    });
    const completedDay = completed.weeks[0].days[0];
    const payload = buildWorkoutCompletionPayload({
      plan: completed,
      day: completedDay,
      workoutPlanId: "plan-1",
      sessionId: "session-1",
      completedAt: "2026-07-05T10:00:00Z",
      reportSummary: { cleanReps: 12 }
    });

    expect(completedDay.status).toBe("completed");
    expect(completedDay.sessionId).toBe("session-1");
    expect(payload.dayId).toBe(day.dayId);
    expect(payload.sessionId).toBe("session-1");
    expect(payload.planVersion).toBe("1.0");
    expect(payload.summary?.dayId).toBe(day.dayId);
  });

  test("returns a deterministic local plan when remote plan sync is unavailable", async () => {
    const result = await loadOrGenerateWorkoutPlan({
      userId: "user-offline",
      profile: { mainGoal: "Keep fit", workoutFrequency: "3 days/week" },
      metrics: { minutes: "30" },
      readinessScore: 76,
      remote: {
        fetchActiveWorkoutPlan: async () => {
          throw new Error("network offline");
        },
        generateWorkoutPlanWithSupabase: async () => {
          throw new Error("edge function unavailable");
        },
        saveWorkoutPlan: async () => {
          throw new Error("save unavailable");
        }
      }
    });

    expect(result.source).toBe("local_offline_fallback");
    expect(result.syncError).toBeTruthy();
    expect(result.plan.planVersion).toBe("1.0");
    expect(Array.isArray(result.plan.weeks)).toBe(true);
  });

  test("selects revised workouts as the next launchable day after completion", () => {
    const plan = normalizeWeeklyWorkoutPlan({
      planVersion: "1.0",
      planLengthWeeks: 1,
      daysPerWeek: 2,
      weeks: [{
        weekNumber: 1,
        days: [
          {
            dayId: "completed-day",
            dayNumber: 1,
            title: "Completed",
            focus: "Done",
            status: "completed",
            exercises: [{ name: "Incline push-up", section: "Strength", durationOrReps: "8 reps", sets: 1, restSeconds: 10 }]
          },
          {
            dayId: "revised-day",
            dayNumber: 2,
            title: "Revised",
            focus: "Adapted next day",
            status: "revised",
            revisionNote: "Repeat safely",
            exercises: [{ name: "Bodyweight squat", section: "Strength", durationOrReps: "8 reps", sets: 1, restSeconds: 10 }]
          }
        ]
      }]
    });

    const selected = selectTodayWorkout(plan, new Date("2026-07-09T10:00:00"));

    expect(selected.reason).toBe("first_available");
    expect(selected.day?.dayId).toBe("revised-day");
  });
});
