import { generateWorkoutPlanWithSupabase } from "../supabase/edgeFunctions";
import { fetchActiveWorkoutPlan, saveWorkoutPlan } from "../supabase/repositories";
import type { ExerciseId, LiveWorkoutPlan, LiveWorkoutStep } from "../coach/types";

export type FitnessProfileInput = Record<string, unknown>;
export type FitnessMetricsInput = Record<string, unknown>;

export type WorkoutPlanResult = {
  plan: Record<string, unknown>;
  remoteId?: string;
  source: "supabase_saved" | "supabase_edge_function" | "mobile_deterministic_fallback";
};

type LoadOrGeneratePlanParams = {
  userId: string;
  profile: FitnessProfileInput;
  metrics: FitnessMetricsInput;
  readinessScore: number;
};

export async function loadOrGenerateWorkoutPlan(params: LoadOrGeneratePlanParams): Promise<WorkoutPlanResult> {
  const saved = await fetchActiveWorkoutPlan(params.userId);
  if (saved?.plan) {
    return {
      plan: saved.plan as Record<string, unknown>,
      remoteId: saved.id,
      source: "supabase_saved"
    };
  }

  const fallbackPlan = createDeterministicWorkoutPlan(params.profile, params.metrics, params.readinessScore);

  try {
    const generated = await generateWorkoutPlanWithSupabase({
      profile: params.profile,
      metrics: params.metrics,
      readinessScore: params.readinessScore,
      requirements: {
        weeks: 12,
        daysPerWeek: inferTrainingDays(params.profile),
        blocks: ["warmup", "stamina", "strength", "core", "cooldown"],
        architecture: "deterministic truth on-device, AI expression in cloud"
      }
    });
    const plan = extractPlanFromEdgeResponse(generated) ?? fallbackPlan;
    const savedPlan = await saveWorkoutPlan(params.userId, {
      plan,
      source: extractPlanFromEdgeResponse(generated) ? "supabase_edge_function" : "mobile_deterministic_fallback"
    });
    return {
      plan,
      remoteId: savedPlan?.id,
      source: extractPlanFromEdgeResponse(generated) ? "supabase_edge_function" : "mobile_deterministic_fallback"
    };
  } catch {
    const savedPlan = await saveWorkoutPlan(params.userId, {
      plan: fallbackPlan,
      source: "mobile_deterministic_fallback"
    });
    return {
      plan: fallbackPlan,
      remoteId: savedPlan?.id,
      source: "mobile_deterministic_fallback"
    };
  }
}

export function createDeterministicWorkoutPlan(
  profile: FitnessProfileInput,
  metrics: FitnessMetricsInput,
  readinessScore: number
): Record<string, unknown> {
  const daysPerWeek = inferTrainingDays(profile);
  const level = String(profile.fitnessLevel || profile.level || "Beginner");
  const goal = String(profile.mainGoal || profile.focus || "body transformation");
  const sessionMinutes = clampNumber(Number(metrics.minutes || 35), 25, 60);
  const baseDifficulty = readinessScore >= 82 ? "Intermediate" : "Beginner";
  const trainingDays = Array.from({ length: daysPerWeek }, (_, dayIndex) => buildTrainingDay(dayIndex + 1, sessionMinutes, baseDifficulty));

  return {
    planLengthWeeks: 12,
    generatedAt: new Date().toISOString(),
    source: "mobile_deterministic_fallback",
    goal,
    level,
    daysPerWeek,
    progression: [
      { weeks: "1-2", focus: "movement standards, joint prep, easy consistency" },
      { weeks: "3-6", focus: "stamina density, cleaner reps, added core volume" },
      { weeks: "7-10", focus: "harder progressions, controlled tempo, reduced rest" },
      { weeks: "11-12", focus: "retest, deload where needed, next-cycle readiness" }
    ],
    weeks: Array.from({ length: 12 }, (_, weekIndex) => ({
      weekNumber: weekIndex + 1,
      overload: weekIndex < 2 ? "learn" : weekIndex < 6 ? "add one round or reduce rest" : weekIndex < 10 ? "harder variation" : "retest and consolidate",
      days: trainingDays.map((day) => ({
        ...day,
        weekNumber: weekIndex + 1,
        difficulty: weekIndex < 2 ? baseDifficulty : weekIndex < 7 ? "Moderate" : "Challenging"
      }))
    })),
    safety: [
      "Stop immediately for sharp pain, chest tightness, dizziness, faintness, or unusual shortness of breath.",
      "The AI coach can explain cues, but deterministic timers, pose tracking, and safety flags remain the source of truth.",
      "Use easier variations when form score drops or range of motion is incomplete."
    ]
  };
}

export function extractPlanFromEdgeResponse(response: unknown): Record<string, unknown> | null {
  if (!response || typeof response !== "object") return null;
  const record = response as Record<string, unknown>;
  if (record.plan && typeof record.plan === "object") return record.plan as Record<string, unknown>;

  const output = record.output;
  if (Array.isArray(output)) {
    for (const item of output) {
      if (!item || typeof item !== "object") continue;
      const content = (item as Record<string, unknown>).content;
      if (!Array.isArray(content)) continue;
      for (const part of content) {
        if (!part || typeof part !== "object") continue;
        const text = (part as Record<string, unknown>).text;
        if (typeof text !== "string") continue;
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === "object") return parsed;
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

export function createDefaultLiveWorkoutPlan(): LiveWorkoutPlan {
  return buildLiveWorkoutPlan([
    {
      id: "incline-push-up",
      name: "Incline push-up",
      section: "Strength",
      targetReps: 10,
      durationSec: 35,
      totalSets: 2,
      restSec: 30,
      coachingFocus: ["shoulder, hip, and ankle alignment", "controlled depth", "steady breathing"]
    },
    {
      id: "bodyweight-squat",
      name: "Bodyweight squat",
      section: "Strength",
      targetReps: 12,
      durationSec: 40,
      totalSets: 2,
      restSec: 35,
      coachingFocus: ["knees tracking over toes", "chest tall", "controlled depth"]
    },
    {
      id: "plank",
      name: "Plank",
      section: "Core",
      targetReps: 0,
      durationSec: 25,
      totalSets: 1,
      restSec: 20,
      coachingFocus: ["ribs down", "glutes squeezed", "steady breathing"]
    }
  ], "deterministic_fallback");
}

export function createLiveWorkoutPlanFromWorkoutPlan(sourcePlan?: Record<string, unknown>): LiveWorkoutPlan {
  const normalized = supportedExercisesFromPlan(sourcePlan);
  if (!normalized.length) return createDefaultLiveWorkoutPlan();
  return buildLiveWorkoutPlan(normalized, "today_plan");
}

export function buildLiveWorkoutPlan(
  exercises: Array<{
    id: ExerciseId;
    name: string;
    section: string;
    targetReps: number;
    durationSec: number;
    totalSets: number;
    restSec: number;
    coachingFocus: string[];
  }>,
  source: LiveWorkoutPlan["source"] = "test",
  name = "Today's deterministic live workout"
): LiveWorkoutPlan {
  const supported = exercises.filter((item) => item.totalSets > 0);
  const totalExercises = supported.length;
  const steps: LiveWorkoutStep[] = [];

  supported.forEach((exercise, exerciseIndex) => {
    for (let setNumber = 1; setNumber <= exercise.totalSets; setNumber += 1) {
      steps.push({
        stepIndex: steps.length,
        exerciseIndex,
        totalExercises,
        id: exercise.id,
        name: exercise.name,
        section: exercise.section,
        targetReps: exercise.id === "plank" ? 0 : Math.max(1, exercise.targetReps),
        durationSec: Math.max(1, exercise.durationSec),
        restSec: Math.max(0, exercise.restSec),
        setNumber,
        totalSets: exercise.totalSets,
        coachingFocus: exercise.coachingFocus.length ? exercise.coachingFocus : ["controlled movement"]
      });
    }
  });

  return {
    id: `live-plan-${source}-${steps.map((step) => `${step.id}-${step.totalSets}`).join("-") || "fallback"}`,
    name,
    generatedAt: new Date().toISOString(),
    source,
    steps: steps.length ? steps : createDefaultLiveWorkoutPlan().steps
  };
}

function inferTrainingDays(profile: FitnessProfileInput) {
  const raw = String(profile.workoutFrequency || profile.daysPerWeek || "5 days").toLowerCase();
  const explicit = Number(raw.match(/\d+/)?.[0]);
  if (Number.isFinite(explicit)) return clampNumber(explicit, 3, 6);
  if (raw.includes("daily")) return 6;
  if (raw.includes("twice")) return 2;
  return 5;
}

function buildTrainingDay(dayNumber: number, sessionMinutes: number, difficulty: string) {
  const focus = ["Push + core", "Lower body + stamina", "Mobility cardio", "Pull/posture + core", "Full-body circuit", "Recovery mobility"][dayNumber - 1] ?? "Recovery mobility";
  const isRecovery = focus.includes("Recovery") || focus.includes("Mobility cardio");
  const strengthExercise = dayNumber % 2 === 0 ? "Bodyweight squat" : "Incline push-up";
  const staminaExercise = isRecovery ? "Brisk walk intervals" : "Low-impact high knees";

  return {
    dayNumber,
    focus,
    sessionDurationMinutes: isRecovery ? Math.max(22, sessionMinutes - 10) : sessionMinutes,
    estimatedCalories: isRecovery ? 140 : 260,
    difficulty: isRecovery ? "Light" : difficulty,
    completionStatus: "planned",
    sections: {
      warmup: [
        exercise("Joint prep flow", "Warm-up", "5 min", 1, 20, "Open ankles, hips, shoulders, and wrists before training.", ["Move smoothly", "Breathe through the nose"], ["rushing the warm-up"], "None", ["full body"])
      ],
      stamina: [
        exercise(staminaExercise, "Stamina", "35 sec work", 4, 25, "Build aerobic capacity without breaking posture.", ["Stay tall", "Keep the rhythm steady"], ["holding breath", "landing heavy"], "None", ["legs", "heart"])
      ],
      strength: [
        exercise(strengthExercise, "Strength", "8-12 reps", 3, 45, "Build clean reps before increasing difficulty.", ["Full range", "Controlled tempo"], ["partial reps", "neck tension"], "Chair or bench optional", ["chest", "legs", "core"])
      ],
      core: [
        exercise("Dead bug", "Core", "8 each side", 3, 30, "Train bracing and spinal control.", ["Ribs down", "Slow exhale"], ["arching low back"], "None", ["core"])
      ],
      cooldown: [
        exercise("Breathing stretch reset", "Cool down", "4 min", 1, 0, "Bring heart rate down and restore mobility.", ["Long exhales", "Relax shoulders"], ["skipping recovery"], "None", ["hips", "back"])
      ]
    }
  };
}

function supportedExercisesFromPlan(sourcePlan?: Record<string, unknown>) {
  const exercises: Array<{
    id: ExerciseId;
    name: string;
    section: string;
    targetReps: number;
    durationSec: number;
    totalSets: number;
    restSec: number;
    coachingFocus: string[];
  }> = [];

  const weeks = Array.isArray(sourcePlan?.weeks) ? sourcePlan.weeks : [];
  const firstWeek = weeks.find((week) => week && typeof week === "object") as Record<string, unknown> | undefined;
  const days = Array.isArray(firstWeek?.days) ? firstWeek.days : [];
  const firstDay = days.find((day) => day && typeof day === "object") as Record<string, unknown> | undefined;
  const sections = firstDay?.sections && typeof firstDay.sections === "object" ? firstDay.sections as Record<string, unknown> : {};

  for (const [sectionName, rawSection] of Object.entries(sections)) {
    if (!Array.isArray(rawSection)) continue;
    for (const rawExercise of rawSection) {
      if (!rawExercise || typeof rawExercise !== "object") continue;
      const record = rawExercise as Record<string, unknown>;
      const name = String(record.name || "");
      const id = supportedExerciseId(name);
      if (!id) continue;
      const durationOrReps = String(record.durationOrReps || "");
      exercises.push({
        id,
        name: displayExerciseName(id),
        section: String(record.category || sectionName || "Workout"),
        targetReps: id === "plank" ? 0 : parseTargetReps(durationOrReps, id),
        durationSec: parseDurationSec(durationOrReps, id),
        totalSets: clampNumber(Number(record.sets || record.rounds || 1), 1, 5),
        restSec: clampNumber(Number(record.restSeconds ?? 30), 0, 90),
        coachingFocus: Array.isArray(record.coachingCues) ? record.coachingCues.map(String).slice(0, 3) : []
      });
    }
  }

  return exercises;
}

function supportedExerciseId(name: string): ExerciseId | null {
  const lower = name.toLowerCase();
  if (lower.includes("push-up") || lower.includes("pushup")) return "incline-push-up";
  if (lower.includes("squat")) return "bodyweight-squat";
  if (lower.includes("plank")) return "plank";
  return null;
}

function displayExerciseName(id: ExerciseId) {
  const names: Record<ExerciseId, string> = {
    "incline-push-up": "Incline push-up",
    "bodyweight-squat": "Bodyweight squat",
    plank: "Plank"
  };
  return names[id];
}

function parseTargetReps(value: string, exerciseId: ExerciseId) {
  if (exerciseId === "plank") return 0;
  const numbers = value.match(/\d+/g)?.map(Number) ?? [];
  if (!numbers.length) return exerciseId === "bodyweight-squat" ? 12 : 10;
  return clampNumber(numbers[numbers.length - 1], 1, 30);
}

function parseDurationSec(value: string, exerciseId: ExerciseId) {
  const lower = value.toLowerCase();
  const numbers = value.match(/\d+/g)?.map(Number) ?? [];
  if (lower.includes("min")) return clampNumber((numbers[0] ?? 1) * 60, 5, 600);
  if (lower.includes("sec") || lower.includes("hold")) return clampNumber(numbers[0] ?? 30, 5, 180);
  if (exerciseId === "plank") return 25;
  return 40;
}

function exercise(
  name: string,
  category: string,
  durationOrReps: string,
  sets: number,
  restSeconds: number,
  explanation: string,
  coachingCues: string[],
  commonMistakes: string[],
  requiredEquipment: string,
  targetMuscles: string[]
) {
  return {
    name,
    category,
    durationOrReps,
    sets,
    restSeconds,
    estimatedCalories: Math.max(20, sets * 18),
    explanation,
    coachingCues,
    commonMistakes,
    difficulty: "progressive",
    circuitBased: sets > 1,
    rounds: sets,
    requiredEquipment,
    targetMuscles,
    regression: "Reduce range or slow the pace.",
    progression: "Add a round, reduce rest, or move to a harder variation only after clean form."
  };
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}
