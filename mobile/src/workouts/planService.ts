import { generateWorkoutPlanWithSupabase } from "../supabase/edgeFunctions";
import { fetchActiveWorkoutPlan, saveWorkoutPlan } from "../supabase/repositories";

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
