import type { CoachBrainContext, WeeklyWorkoutPlan } from "./types";

export type AiCoachLanguage = "en" | "es" | "hi" | "te";

export type CoachPersonality = "calm" | "balanced" | "direct" | "high_energy";

export type AiPlanEditRequest = {
  requestedBy: "user" | "trainer" | "ai";
  language: AiCoachLanguage;
  personality: CoachPersonality;
  patch: Record<string, unknown>;
  explanation?: string;
};

export type AiPlanEditValidation = {
  accepted: boolean;
  reasons: string[];
  sanitizedPatch: Record<string, unknown>;
};

const FORBIDDEN_AI_TRUTH_FIELDS = new Set([
  "cleanReps",
  "partialReps",
  "repCount",
  "completedSets",
  "timer",
  "secondsLeft",
  "formScore",
  "safetyStop",
  "safetyStopReason",
  "sessionPhase",
  "completed"
]);

export function matureCoachGuardrails() {
  return [
    "The deterministic engine is the source of truth for reps, sets, timers, form, fatigue, safety, and completion.",
    "AI may explain, summarize, translate, and personalize tone, but must not invent progress.",
    "AI must never override a safety stop or tell the user to continue through serious symptoms.",
    "AI must not diagnose, treat, or claim medical certainty.",
    "Plan edits are proposals only until deterministic schema validation accepts them."
  ];
}

export function buildReadonlyAiCoachContext(context: CoachBrainContext) {
  return Object.freeze({
    guardrails: matureCoachGuardrails(),
    engineTruth: Object.freeze({
      phase: context.session.phase,
      cleanReps: context.movement.cleanReps,
      partialReps: context.movement.partialReps,
      targetReps: context.movement.targetReps,
      formScore: context.movement.formScore,
      restSecondsRemaining: context.workout.restSecondsRemaining,
      safetyStop: context.safety.stopActive,
      safetyReason: context.safety.reason,
      workout: context.workout,
      exercise: context.exercise
    }),
    recentEvent: context.recentEvent
  });
}

export function validateAiPlanEditRequest(request: AiPlanEditRequest, currentPlan: WeeklyWorkoutPlan): AiPlanEditValidation {
  const reasons: string[] = [];
  const sanitizedPatch: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(request.patch)) {
    if (FORBIDDEN_AI_TRUTH_FIELDS.has(key)) {
      reasons.push(`AI cannot edit engine truth field: ${key}.`);
      continue;
    }
    if (key === "planVersion") {
      reasons.push("Plan version is assigned by the deterministic adaptation service.");
      continue;
    }
    if (key === "weeks" && !Array.isArray(value)) {
      reasons.push("weeks must remain an array.");
      continue;
    }
    sanitizedPatch[key] = value;
  }

  if (typeof sanitizedPatch.goal === "string" && sanitizedPatch.goal.length > 120) {
    reasons.push("Goal edit is too long.");
    delete sanitizedPatch.goal;
  }

  if (request.explanation?.toLowerCase().includes("diagnose")) {
    reasons.push("AI explanations must not diagnose.");
  }

  return {
    accepted: reasons.length === 0 && Object.keys(sanitizedPatch).length > 0 && Boolean(currentPlan.planVersion),
    reasons,
    sanitizedPatch
  };
}
