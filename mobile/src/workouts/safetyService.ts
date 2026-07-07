import type { WeeklyWorkoutExercise } from "../coach/types";
import { getExerciseRegistryEntry } from "../coach/exerciseRegistry";

export type SafetyPreferenceProfile = {
  avoidedMovements: string[];
  injuryAreas: string[];
  painFlags: string[];
  contraindicatedExerciseTags: string[];
};

export type SafeNextAction = "keep" | "regress_exercise" | "reduce_reps" | "extend_rest" | "timer_only" | "stop_session";

export type ExerciseSafetyDecision = {
  action: SafeNextAction;
  reasonCodes: string[];
  explanation: string;
  exercise: WeeklyWorkoutExercise;
};

const SERIOUS_PAIN_FLAGS = new Set(["sharp_pain", "dizziness", "chest_tightness", "breathing_distress"]);

export function createSafetyPreferenceProfile(input: {
  avoidedMovements?: string[];
  injuryAreas?: string[];
  painFlags?: string[];
  contraindicatedExerciseTags?: string[];
}): SafetyPreferenceProfile {
  return {
    avoidedMovements: normalizeList(input.avoidedMovements),
    injuryAreas: normalizeList(input.injuryAreas),
    painFlags: normalizeList(input.painFlags),
    contraindicatedExerciseTags: normalizeList(input.contraindicatedExerciseTags)
  };
}

export function evaluateExerciseSafety(exercise: WeeklyWorkoutExercise, profile: SafetyPreferenceProfile): ExerciseSafetyDecision {
  const registry = getExerciseRegistryEntry(exercise.stableExerciseId);
  const tags = new Set([...(registry?.tags ?? []), exercise.section.toLowerCase(), exercise.displayName.toLowerCase()]);
  const reasonCodes: string[] = [];

  if (profile.painFlags.some((flag) => SERIOUS_PAIN_FLAGS.has(flag))) {
    reasonCodes.push("serious_symptom");
    return {
      action: "stop_session",
      reasonCodes,
      explanation: "Stop the session and rest. Seek professional guidance for serious or persistent symptoms.",
      exercise
    };
  }

  const avoided = profile.avoidedMovements.some((movement) => tags.has(movement) || exercise.displayName.toLowerCase().includes(movement));
  const contraindicated = profile.contraindicatedExerciseTags.some((tag) => tags.has(tag));
  const injuryConflict = profile.injuryAreas.some((area) => {
    if (area === "knee") return tags.has("knee") || tags.has("squat") || tags.has("legs");
    if (area === "shoulder") return tags.has("shoulder") || tags.has("push");
    if (area === "back" || area === "spine") return tags.has("spine") || tags.has("core");
    return tags.has(area);
  });

  if (avoided || contraindicated) {
    reasonCodes.push(avoided ? "avoided_movement" : "contraindicated_tag");
    return {
      action: "timer_only",
      reasonCodes,
      explanation: "Movement is flagged by the safety profile; switch to timer-only coaching without rep pressure.",
      exercise: toTimerOnly(exercise, "Safety profile requested timer-only coaching.")
    };
  }

  if (injuryConflict) {
    reasonCodes.push("injury_area_conflict");
    return {
      action: exercise.targetReps > 0 ? "reduce_reps" : "extend_rest",
      reasonCodes,
      explanation: "Exercise touches a reported injury area; reduce the dose and extend rest.",
      exercise: {
        ...exercise,
        targetReps: exercise.targetReps > 0 ? Math.max(1, exercise.targetReps - 2) : 0,
        durationSec: exercise.targetReps > 0 ? exercise.durationSec : Math.max(10, exercise.durationSec - 5),
        restSec: Math.max(exercise.restSec, 45),
        adaptationNote: "Reduced for reported injury area."
      }
    };
  }

  return {
    action: "keep",
    reasonCodes: [],
    explanation: "No deterministic safety conflict found.",
    exercise
  };
}

export function applySafetyPreferencesToExercises(exercises: WeeklyWorkoutExercise[], profile: SafetyPreferenceProfile) {
  return exercises.map((exercise) => evaluateExerciseSafety(exercise, profile).exercise);
}

function toTimerOnly(exercise: WeeklyWorkoutExercise, reason: string): WeeklyWorkoutExercise {
  return {
    ...exercise,
    targetReps: 0,
    durationSec: Math.max(exercise.durationSec, Math.max(20, exercise.targetReps * 3)),
    restSec: Math.max(exercise.restSec, 45),
    analyzerSupport: "timer_only",
    originalName: exercise.originalName ?? exercise.displayName,
    substitutionReason: reason,
    adaptationNote: reason
  };
}

function normalizeList(values: string[] | undefined) {
  return (values ?? [])
    .map((value) => value.toLowerCase().replace(/\s+/g, "_"))
    .filter((value) => value && value !== "none");
}
