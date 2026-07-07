import type { ExerciseAnalyzerSupport, ExerciseId } from "./types";

export type RequiredCameraView = "front" | "side" | "either";

export type ExerciseRegistryEntry = {
  stableExerciseId: string;
  exerciseId: ExerciseId;
  displayName: string;
  analyzerSupport: ExerciseAnalyzerSupport;
  analyzerMode: "pose" | "timer_only";
  requiredCameraView: RequiredCameraView;
  defaultTargetReps: number;
  defaultDurationSec: number;
  defaultRestSec: number;
  tags: string[];
  safetyNotes: string[];
};

export const EXERCISE_REGISTRY: ExerciseRegistryEntry[] = [
  {
    stableExerciseId: "incline-push-up",
    exerciseId: "incline-push-up",
    displayName: "Incline push-up",
    analyzerSupport: "supported",
    analyzerMode: "pose",
    requiredCameraView: "side",
    defaultTargetReps: 8,
    defaultDurationSec: 35,
    defaultRestSec: 30,
    tags: ["push", "chest", "shoulder", "core"],
    safetyNotes: ["Use an incline high enough to keep a straight body line."]
  },
  {
    stableExerciseId: "bodyweight-squat",
    exerciseId: "bodyweight-squat",
    displayName: "Bodyweight squat",
    analyzerSupport: "supported",
    analyzerMode: "pose",
    requiredCameraView: "front",
    defaultTargetReps: 10,
    defaultDurationSec: 40,
    defaultRestSec: 35,
    tags: ["legs", "squat", "knee", "hip"],
    safetyNotes: ["Keep range pain-free and reduce depth if knees or hips object."]
  },
  {
    stableExerciseId: "plank",
    exerciseId: "plank",
    displayName: "Plank",
    analyzerSupport: "supported",
    analyzerMode: "pose",
    requiredCameraView: "side",
    defaultTargetReps: 0,
    defaultDurationSec: 25,
    defaultRestSec: 20,
    tags: ["core", "hold", "shoulder"],
    safetyNotes: ["Stop the hold if low-back discomfort rises."]
  },
  timerOnly("jumping-jacks", "Jumping jacks", 30, ["cardio", "impact", "legs", "shoulder"], "Use timer-only mode until jump cadence tracking is validated."),
  timerOnly("mountain-climbers", "Mountain climbers", 25, ["cardio", "core", "shoulder", "hip"], "Use timer-only mode; do not infer reps from pose yet."),
  timerOnly("dead-bug", "Dead bug", 35, ["core", "spine", "low_impact"], "Use timer-only mode and cue slow bracing."),
  timerOnly("hollow-body-hold", "Hollow body hold", 25, ["core", "hold", "spine"], "Use timer-only mode until hold quality thresholds are validated."),
  timerOnly("low-impact-high-knees", "Low-impact high knees", 35, ["cardio", "legs", "low_impact"], "Use timer-only mode and keep impact low."),
  timerOnly("joint-prep-flow", "Joint prep flow", 300, ["warmup", "mobility", "low_impact"], "Use timer-only warm-up guidance."),
  timerOnly("breathing-stretch-reset", "Breathing stretch reset", 240, ["cooldown", "mobility", "breathing"], "Use timer-only cooldown guidance.")
];

export const SUPPORTED_ANALYZER_EXERCISE_IDS: ExerciseId[] = ["incline-push-up", "bodyweight-squat", "plank"];

export function getExerciseRegistryEntry(stableExerciseId: string) {
  const key = slugify(stableExerciseId);
  return EXERCISE_REGISTRY.find((entry) => entry.stableExerciseId === key) ?? null;
}

export function isPoseAnalyzerSupported(stableExerciseId: string) {
  return getExerciseRegistryEntry(stableExerciseId)?.analyzerMode === "pose";
}

export function resolveRegistryExercise(name: string, exerciseId?: string): ExerciseRegistryEntry {
  const rawName = name.trim() || "Timed exercise";
  const requestedId = slugify(exerciseId || rawName);
  const direct = getExerciseRegistryEntry(requestedId);
  if (direct) return direct;

  const lower = rawName.toLowerCase();
  if (lower.includes("push up") || lower.includes("push-up") || lower.includes("pushup")) return EXERCISE_REGISTRY[0];
  if (lower.includes("squat")) return EXERCISE_REGISTRY[1];
  if (lower.includes("plank")) return EXERCISE_REGISTRY[2];

  return {
    stableExerciseId: requestedId,
    exerciseId: "plank",
    displayName: titleCase(rawName),
    analyzerSupport: "timer_only",
    analyzerMode: "timer_only",
    requiredCameraView: "either",
    defaultTargetReps: 0,
    defaultDurationSec: 30,
    defaultRestSec: 30,
    tags: ["unsupported", "timer_only"],
    safetyNotes: ["No deterministic analyzer exists yet; run as timed coaching without rep or form claims."]
  };
}

function timerOnly(stableExerciseId: string, displayName: string, defaultDurationSec: number, tags: string[], note: string): ExerciseRegistryEntry {
  return {
    stableExerciseId,
    exerciseId: "plank",
    displayName,
    analyzerSupport: "timer_only",
    analyzerMode: "timer_only",
    requiredCameraView: "either",
    defaultTargetReps: 0,
    defaultDurationSec,
    defaultRestSec: 30,
    tags,
    safetyNotes: [note]
  };
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-") || "exercise";
}

function titleCase(value: string) {
  return value
    .replace(/[-_]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}
