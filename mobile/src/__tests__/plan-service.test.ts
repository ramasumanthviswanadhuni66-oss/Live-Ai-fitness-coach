import { describe, expect, test } from "vitest";

import { createDeterministicWorkoutPlan, extractPlanFromEdgeResponse } from "../workouts/planService";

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
});
