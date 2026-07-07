import { generateWorkoutPlanWithSupabase } from "../supabase/edgeFunctions";
import { fetchActiveWorkoutPlan, saveWorkoutPlan } from "../supabase/repositories";
import { SUPPORTED_ANALYZER_EXERCISE_IDS } from "../coach/exerciseRegistry";
import type {
  AdaptationChangedItem,
  ExerciseAnalyzerSupport,
  ExerciseId,
  LiveWorkoutPlan,
  LiveWorkoutStep,
  PlanRevisionSummary,
  WeeklyWorkoutDay,
  WeeklyWorkoutExercise,
  WeeklyWorkoutPlan,
  WorkoutDayStatus
} from "../coach/types";
import type { WorkoutCompletionPayload } from "../supabase/types";

export type FitnessProfileInput = Record<string, unknown>;
export type FitnessMetricsInput = Record<string, unknown>;

export type WorkoutPlanResult = {
  plan: Record<string, unknown>;
  remoteId?: string;
  source: "supabase_saved" | "supabase_edge_function" | "mobile_deterministic_fallback" | "local_offline_fallback";
  syncError?: string;
};

export type TodayWorkoutSelection = {
  day: WeeklyWorkoutDay | null;
  reason: "date_match" | "day_number_match" | "first_available" | "all_completed";
};

export type LoadOrGeneratePlanRemote = {
  fetchActiveWorkoutPlan: typeof fetchActiveWorkoutPlan;
  generateWorkoutPlanWithSupabase: typeof generateWorkoutPlanWithSupabase;
  saveWorkoutPlan: typeof saveWorkoutPlan;
};

type LoadOrGeneratePlanParams = {
  userId: string;
  profile: FitnessProfileInput;
  metrics: FitnessMetricsInput;
  readinessScore: number;
  remote?: Partial<LoadOrGeneratePlanRemote>;
};

const WORKOUT_PLAN_VERSION = "2.0";
const SUPPORTED_EXERCISE_IDS: ExerciseId[] = SUPPORTED_ANALYZER_EXERCISE_IDS;

type RawExerciseInput = {
  name: string;
  exerciseId?: string;
  section: string;
  targetReps: number;
  durationSec: number;
  sets: number;
  restSec: number;
  coachingFocus: string[];
};

export async function loadOrGenerateWorkoutPlan(params: LoadOrGeneratePlanParams): Promise<WorkoutPlanResult> {
  const remote = {
    fetchActiveWorkoutPlan: params.remote?.fetchActiveWorkoutPlan ?? fetchActiveWorkoutPlan,
    generateWorkoutPlanWithSupabase: params.remote?.generateWorkoutPlanWithSupabase ?? generateWorkoutPlanWithSupabase,
    saveWorkoutPlan: params.remote?.saveWorkoutPlan ?? saveWorkoutPlan
  };
  let syncError = "";
  try {
    const saved = await remote.fetchActiveWorkoutPlan(params.userId);
    if (saved?.plan) {
      return {
        plan: normalizeWeeklyWorkoutPlan(saved.plan) as unknown as Record<string, unknown>,
        remoteId: saved.id,
        source: "supabase_saved"
      };
    }
  } catch (error) {
    syncError = errorMessage(error);
  }

  const fallbackPlan = createDeterministicWorkoutPlan(params.profile, params.metrics, params.readinessScore);

  try {
    const generated = await remote.generateWorkoutPlanWithSupabase({
      profile: params.profile,
      metrics: params.metrics,
      readinessScore: params.readinessScore,
      requirements: {
        planVersion: WORKOUT_PLAN_VERSION,
        weeks: 12,
        daysPerWeek: inferTrainingDays(params.profile),
        blocks: ["warmup", "stamina", "strength", "core", "cooldown"],
        architecture: "deterministic truth on-device, AI expression in cloud",
        output: "strict schema-valid JSON only"
      }
    });
    const extracted = extractPlanFromEdgeResponse(generated);
    const plan = extracted ? normalizeWeeklyWorkoutPlan(extracted) : normalizeWeeklyWorkoutPlan(fallbackPlan);
    let savedPlan: { id?: string } | null = null;
    try {
      savedPlan = await remote.saveWorkoutPlan(params.userId, {
        plan: plan as unknown as Record<string, unknown>,
        source: extracted ? "supabase_edge_function" : "mobile_deterministic_fallback",
        planVersion: plan.planVersion
      });
    } catch (error) {
      syncError = errorMessage(error);
    }
    return {
      plan: plan as unknown as Record<string, unknown>,
      remoteId: savedPlan?.id,
      source: extracted ? "supabase_edge_function" : "mobile_deterministic_fallback",
      syncError: syncError || undefined
    };
  } catch (error) {
    const plan = normalizeWeeklyWorkoutPlan(fallbackPlan);
    let savedPlan: { id?: string } | null = null;
    try {
      savedPlan = await remote.saveWorkoutPlan(params.userId, {
        plan: plan as unknown as Record<string, unknown>,
        source: "mobile_deterministic_fallback",
        planVersion: plan.planVersion
      });
    } catch (saveError) {
      syncError = errorMessage(saveError);
    }
    return {
      plan: plan as unknown as Record<string, unknown>,
      remoteId: savedPlan?.id,
      source: savedPlan?.id ? "mobile_deterministic_fallback" : "local_offline_fallback",
      syncError: syncError || errorMessage(error)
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

  const rawPlan = {
    planVersion: WORKOUT_PLAN_VERSION,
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

  return normalizeWeeklyWorkoutPlan(rawPlan) as unknown as Record<string, unknown>;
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
          if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

export function normalizeWeeklyWorkoutPlan(source: unknown): WeeklyWorkoutPlan {
  const warnings: string[] = [];
  const record = asRecord(source);
  if (!record) return createFallbackWeeklyWorkoutPlan(["Plan was not an object; deterministic fallback was used."]);

  const rawWeeks = Array.isArray(record.weeks)
    ? record.weeks
    : Array.isArray(record.days)
      ? [{ weekNumber: 1, days: record.days }]
      : [];

  if (!rawWeeks.length) return createFallbackWeeklyWorkoutPlan(["Plan had no weeks/days; deterministic fallback was used."]);

  const normalizedWeeks: WeeklyWorkoutPlan["weeks"] = rawWeeks.map((rawWeek, index) => {
    const week = asRecord(rawWeek) ?? {};
    const weekNumber = clampNumber(toNumber(week.weekNumber, index + 1), 1, 52);
    const days = Array.isArray(week.days) ? week.days : [];
    if (!days.length) warnings.push(`Week ${weekNumber} had no days and was skipped.`);
    return {
      weekNumber,
      days: days
        .map((rawDay, dayIndex) => normalizeWorkoutDay(rawDay, weekNumber, dayIndex + 1, warnings))
        .filter((day): day is WeeklyWorkoutDay => Boolean(day))
    };
  }).filter((week) => week.days.length);

  if (!normalizedWeeks.length) return createFallbackWeeklyWorkoutPlan([...warnings, "No valid workout days remained after validation."]);

  const daysPerWeek = clampNumber(toNumber(record.daysPerWeek, Math.max(...normalizedWeeks.map((week) => week.days.length))), 1, 7);
  const plan: WeeklyWorkoutPlan = {
    planVersion: String(record.planVersion || WORKOUT_PLAN_VERSION),
    planLengthWeeks: clampNumber(toNumber(record.planLengthWeeks, normalizedWeeks.length), 1, 52),
    generatedAt: String(record.generatedAt || new Date().toISOString()),
    source: String(record.source || "normalized_plan"),
    goal: String(record.goal || record.userGoal || "body transformation"),
    level: String(record.level || record.fitnessLevel || "Beginner"),
    daysPerWeek,
    revisionNumber: toOptionalNumber(record.revisionNumber),
    revisionHistory: normalizeRevisionHistory(record.revisionHistory),
    weeks: normalizedWeeks,
    validationWarnings: warnings
  };

  return plan;
}

export function selectTodayWorkout(
  plan: WeeklyWorkoutPlan,
  now: Date = new Date(),
  options: { allowCompletedRollover?: boolean } = {}
): TodayWorkoutSelection {
  const days = plan.weeks.flatMap((week) => week.days);
  if (!days.length) return { day: null, reason: "all_completed" };

  const today = dateKey(now);
  const dateMatch = days.find((day) => day.date === today);
  if (dateMatch) return { day: dateMatch, reason: "date_match" };

  const dayNumber = ((now.getDay() + 6) % 7) + 1;
  const dayNumberMatch = days.find((day) => day.weekNumber === 1 && day.dayNumber === dayNumber);
  if (dayNumberMatch) return { day: dayNumberMatch, reason: "day_number_match" };

  const available = days.find((day) => day.status === "in_progress" || day.status === "planned" || day.status === "revised");
  if (available) return { day: available, reason: "first_available" };

  if (options.allowCompletedRollover) return { day: days[0], reason: "first_available" };
  return { day: null, reason: "all_completed" };
}

export function markWorkoutDayCompleted(
  plan: WeeklyWorkoutPlan,
  dayId: string,
  params: { completedAt?: string; sessionId?: string } = {}
): WeeklyWorkoutPlan {
  const completedAt = params.completedAt ?? new Date().toISOString();
  return {
    ...plan,
    weeks: plan.weeks.map((week) => ({
      ...week,
      days: week.days.map((day) => day.dayId === dayId
        ? {
          ...day,
          status: "completed",
          completedAt,
          sessionId: params.sessionId ?? day.sessionId
        }
        : day)
    }))
  };
}

export function markWorkoutDayInProgress(plan: WeeklyWorkoutPlan, dayId: string): WeeklyWorkoutPlan {
  return {
    ...plan,
    weeks: plan.weeks.map((week) => ({
      ...week,
      days: week.days.map((day) => day.dayId === dayId && (day.status === "planned" || day.status === "revised")
        ? { ...day, status: "in_progress" }
        : day)
    }))
  };
}

export function buildWorkoutCompletionPayload(params: {
  plan: WeeklyWorkoutPlan;
  day: WeeklyWorkoutDay;
  workoutPlanId?: string;
  sessionId: string;
  completedAt?: string;
  reportSummary?: Record<string, unknown>;
}): WorkoutCompletionPayload {
  const completedAt = params.completedAt ?? new Date().toISOString();
  return {
    workoutPlanId: params.workoutPlanId,
    completedOn: completedAt.slice(0, 10),
    weekNumber: params.day.weekNumber,
    dayNumber: params.day.dayNumber,
    dayId: params.day.dayId,
    sessionId: params.sessionId,
    planVersion: params.plan.planVersion,
    status: "completed",
    summary: {
      dayId: params.day.dayId,
      title: params.day.title,
      focus: params.day.focus,
      planVersion: params.plan.planVersion,
      analyzerSupport: params.day.exercises.map((exercise) => ({
        stableExerciseId: exercise.stableExerciseId,
        displayName: exercise.displayName,
        analyzerSupport: exercise.analyzerSupport,
        originalName: exercise.originalName ?? null,
        substitutionReason: exercise.substitutionReason ?? null
      })),
      report: params.reportSummary ?? {}
    }
  };
}

export function createDefaultLiveWorkoutPlan(): LiveWorkoutPlan {
  return buildLiveWorkoutPlan([
    {
      id: "incline-push-up",
      stableExerciseId: "incline-push-up",
      name: "Incline push-up",
      section: "Strength",
      analyzerSupport: "supported",
      targetReps: 10,
      durationSec: 35,
      totalSets: 2,
      restSec: 30,
      coachingFocus: ["shoulder, hip, and ankle alignment", "controlled depth", "steady breathing"]
    },
    {
      id: "bodyweight-squat",
      stableExerciseId: "bodyweight-squat",
      name: "Bodyweight squat",
      section: "Strength",
      analyzerSupport: "supported",
      targetReps: 12,
      durationSec: 40,
      totalSets: 2,
      restSec: 35,
      coachingFocus: ["knees tracking over toes", "chest tall", "controlled depth"]
    },
    {
      id: "plank",
      stableExerciseId: "plank",
      name: "Plank",
      section: "Core",
      analyzerSupport: "supported",
      targetReps: 0,
      durationSec: 25,
      totalSets: 1,
      restSec: 20,
      coachingFocus: ["ribs down", "glutes squeezed", "steady breathing"]
    }
  ], "deterministic_fallback");
}

export function createLiveWorkoutPlanFromWorkoutPlan(sourcePlan?: Record<string, unknown>, now: Date = new Date()): LiveWorkoutPlan {
  const normalized = normalizeWeeklyWorkoutPlan(sourcePlan);
  const selected = selectTodayWorkout(normalized, now, { allowCompletedRollover: true });
  if (!selected.day) return createDefaultLiveWorkoutPlan();
  return createLiveWorkoutPlanFromWeeklyDay(selected.day, normalized);
}

export function createLiveWorkoutPlanFromWeeklyDay(day: WeeklyWorkoutDay, plan?: WeeklyWorkoutPlan): LiveWorkoutPlan {
  return buildLiveWorkoutPlan(day.exercises.map((exercise) => ({
    id: exercise.exerciseId,
    stableExerciseId: exercise.stableExerciseId,
    name: exercise.displayName,
    section: exercise.section,
    analyzerSupport: exercise.analyzerSupport,
    originalName: exercise.originalName,
    substitutionReason: exercise.substitutionReason,
    targetReps: exercise.analyzerSupport === "timer_only" ? 0 : exercise.targetReps,
    durationSec: exercise.durationSec,
    totalSets: exercise.sets,
    restSec: exercise.restSec,
    coachingFocus: exercise.coachingFocus,
    planVersion: plan?.planVersion ?? WORKOUT_PLAN_VERSION,
    dayId: day.dayId,
    weekNumber: day.weekNumber,
    dayNumber: day.dayNumber,
    workoutTitle: day.title,
    workoutFocus: day.focus
  })), "weekly_plan", day.title, {
    planVersion: plan?.planVersion ?? WORKOUT_PLAN_VERSION,
    dayId: day.dayId,
    weekNumber: day.weekNumber,
    dayNumber: day.dayNumber,
    title: day.title,
    focus: day.focus,
    validationWarnings: plan?.validationWarnings ?? []
  });
}

export function buildLiveWorkoutPlan(
  exercises: Array<{
    id: ExerciseId;
    stableExerciseId?: string;
    name: string;
    section: string;
    analyzerSupport?: ExerciseAnalyzerSupport;
    originalName?: string;
    substitutionReason?: string;
    targetReps: number;
    durationSec: number;
    totalSets: number;
    restSec: number;
    coachingFocus: string[];
    planVersion?: string;
    dayId?: string;
    weekNumber?: number;
    dayNumber?: number;
    workoutTitle?: string;
    workoutFocus?: string;
  }>,
  source: LiveWorkoutPlan["source"] = "test",
  name = "Today's deterministic live workout",
  metadata: Partial<Omit<LiveWorkoutPlan, "id" | "name" | "generatedAt" | "source" | "steps">> = {}
): LiveWorkoutPlan {
  const supported = exercises.filter((item) => item.totalSets > 0);
  const totalExercises = supported.length;
  const steps: LiveWorkoutStep[] = [];

  supported.forEach((exercise, exerciseIndex) => {
    const analyzerSupport = exercise.analyzerSupport ?? "supported";
    for (let setNumber = 1; setNumber <= exercise.totalSets; setNumber += 1) {
      steps.push({
        stepIndex: steps.length,
        exerciseIndex,
        totalExercises,
        id: exercise.id,
        stableExerciseId: exercise.stableExerciseId ?? exercise.id,
        name: exercise.name,
        section: exercise.section,
        analyzerSupport,
        originalName: exercise.originalName,
        substitutionReason: exercise.substitutionReason,
        planVersion: exercise.planVersion ?? metadata.planVersion,
        dayId: exercise.dayId ?? metadata.dayId,
        weekNumber: exercise.weekNumber ?? metadata.weekNumber,
        dayNumber: exercise.dayNumber ?? metadata.dayNumber,
        workoutTitle: exercise.workoutTitle ?? metadata.title,
        workoutFocus: exercise.workoutFocus ?? metadata.focus,
        targetReps: analyzerSupport === "timer_only" || exercise.id === "plank" ? 0 : Math.max(1, exercise.targetReps),
        durationSec: Math.max(1, exercise.durationSec),
        restSec: Math.max(0, exercise.restSec),
        setNumber,
        totalSets: exercise.totalSets,
        coachingFocus: exercise.coachingFocus.length ? exercise.coachingFocus : ["controlled movement"]
      });
    }
  });

  return {
    id: `live-plan-${source}-${metadata.dayId ?? (steps.map((step) => `${step.stableExerciseId}-${step.totalSets}`).join("-") || "fallback")}`,
    name,
    generatedAt: new Date().toISOString(),
    source,
    planVersion: metadata.planVersion,
    dayId: metadata.dayId,
    weekNumber: metadata.weekNumber,
    dayNumber: metadata.dayNumber,
    title: metadata.title,
    focus: metadata.focus,
    validationWarnings: metadata.validationWarnings,
    steps: steps.length ? steps : createDefaultLiveWorkoutPlan().steps
  };
}

export function resolveExerciseForLivePlan(name: string, exerciseId?: string) {
  return resolveExerciseMapping(name, exerciseId);
}

function normalizeWorkoutDay(rawDay: unknown, weekNumber: number, fallbackDayNumber: number, warnings: string[]): WeeklyWorkoutDay | null {
  const day = asRecord(rawDay);
  if (!day) {
    warnings.push(`Week ${weekNumber} day ${fallbackDayNumber} was not an object.`);
    return null;
  }

  const dayNumber = clampNumber(toNumber(day.dayNumber, fallbackDayNumber), 1, 7);
  const title = String(day.title || day.focus || `Day ${dayNumber} workout`);
  const focus = String(day.focus || title);
  const dayId = String(day.dayId || `week-${weekNumber}-day-${dayNumber}-${slugify(title)}`);
  const rawExercises = rawExercisesFromDay(day);
  const exercises = rawExercises
    .map((rawExercise, index) => normalizeWorkoutExercise(rawExercise, index + 1, warnings))
    .filter((exercise): exercise is WeeklyWorkoutExercise => Boolean(exercise));

  if (!exercises.length) {
    warnings.push(`${dayId} had no valid exercises and was skipped.`);
    return null;
  }

  return {
    dayId,
    date: typeof day.date === "string" ? day.date.slice(0, 10) : undefined,
    dayNumber,
    weekNumber,
    title,
    focus,
    status: normalizeDayStatus(day.status ?? day.completionStatus),
    exercises,
    completedAt: typeof day.completedAt === "string" ? day.completedAt : undefined,
    sessionId: typeof day.sessionId === "string" ? day.sessionId : undefined,
    revisionNote: typeof day.revisionNote === "string" ? day.revisionNote : undefined,
    adaptationDecisionId: typeof day.adaptationDecisionId === "string" ? day.adaptationDecisionId : undefined
  };
}

function normalizeWorkoutExercise(rawExercise: unknown, index: number, warnings: string[]): WeeklyWorkoutExercise | null {
  const raw = asRecord(rawExercise);
  if (!raw) return null;

  const parsed = rawExerciseInput(raw, index);
  const mapping = normalizeExerciseMapping(raw, parsed);
  const sets = clampNumber(parsed.sets, 1, 5);
  const restSec = clampNumber(parsed.restSec, 0, 120);
  const durationSec = mapping.analyzerSupport === "timer_only"
    ? clampNumber(parsed.durationSec || parsed.targetReps * 4 || 30, 10, 600)
    : clampNumber(parsed.durationSec || (mapping.exerciseId === "plank" ? 30 : 40), 5, 600);
  const targetReps = mapping.analyzerSupport === "timer_only" || mapping.exerciseId === "plank"
    ? 0
    : clampNumber(parsed.targetReps || 10, 1, 40);

  if (mapping.analyzerSupport === "timer_only") {
    warnings.push(`${parsed.name} has no deterministic analyzer yet and will run in timer-only coaching mode.`);
  } else if (mapping.analyzerSupport === "substituted") {
    warnings.push(`${parsed.name} was mapped to ${mapping.displayName} for deterministic tracking.`);
  }

  return {
    stableExerciseId: mapping.stableExerciseId,
    exerciseId: mapping.exerciseId,
    displayName: mapping.displayName,
    section: parsed.section,
    targetReps,
    durationSec,
    sets,
    restSec,
    coachingFocus: parsed.coachingFocus.length ? parsed.coachingFocus.slice(0, 3) : ["controlled movement"],
    analyzerSupport: mapping.analyzerSupport,
    originalName: mapping.originalName,
    substitutionReason: mapping.substitutionReason,
    adaptationNote: typeof raw.adaptationNote === "string" ? raw.adaptationNote : undefined,
    revisedFrom: normalizeRevisedFrom(raw.revisedFrom)
  };
}

function normalizeExerciseMapping(raw: Record<string, unknown>, parsed: RawExerciseInput): {
  stableExerciseId: string;
  exerciseId: ExerciseId;
  displayName: string;
  analyzerSupport: ExerciseAnalyzerSupport;
  originalName?: string;
  substitutionReason?: string;
} {
  const mapping = resolveExerciseMapping(parsed.name, parsed.exerciseId);
  const analyzerSupport = raw.analyzerSupport === "timer_only" || raw.analyzerSupport === "substituted" || raw.analyzerSupport === "supported"
    ? raw.analyzerSupport
    : undefined;
  const stableExerciseId = typeof raw.stableExerciseId === "string" ? raw.stableExerciseId : undefined;

  if (!analyzerSupport || !stableExerciseId) return mapping;
  if (analyzerSupport === "timer_only") {
    return {
      stableExerciseId,
      exerciseId: isSupportedExerciseId(String(raw.exerciseId)) ? String(raw.exerciseId) as ExerciseId : "plank",
      displayName: String(raw.displayName || raw.name || parsed.name),
      analyzerSupport,
      originalName: typeof raw.originalName === "string" ? raw.originalName : String(raw.displayName || raw.name || parsed.name),
      substitutionReason: typeof raw.substitutionReason === "string"
        ? raw.substitutionReason
        : "No deterministic analyzer exists yet; using timed coaching mode without rep counting."
    };
  }

  return {
    ...mapping,
    stableExerciseId,
    analyzerSupport,
    originalName: typeof raw.originalName === "string" ? raw.originalName : mapping.originalName,
    substitutionReason: typeof raw.substitutionReason === "string" ? raw.substitutionReason : mapping.substitutionReason
  };
}

function rawExerciseInput(raw: Record<string, unknown>, index: number): RawExerciseInput {
  const name = String(raw.displayName || raw.name || raw.exerciseName || `Exercise ${index}`);
  const targetReps = toNumber(raw.targetReps, parseTargetReps(String(raw.durationOrReps || raw.reps || ""), name));
  const durationSec = toNumber(raw.durationSec, parseDurationSec(String(raw.durationOrReps || raw.duration || ""), name));
  return {
    name,
    exerciseId: typeof raw.exerciseId === "string" ? raw.exerciseId : typeof raw.id === "string" ? raw.id : undefined,
    section: String(raw.section || raw.category || "Workout"),
    targetReps,
    durationSec,
    sets: toNumber(raw.sets, toNumber(raw.totalSets, toNumber(raw.rounds, 1))),
    restSec: toNumber(raw.restSec, toNumber(raw.restSeconds, 30)),
    coachingFocus: Array.isArray(raw.coachingFocus)
      ? raw.coachingFocus.map(String)
      : Array.isArray(raw.coachingCues)
        ? raw.coachingCues.map(String)
        : []
  };
}

function rawExercisesFromDay(day: Record<string, unknown>) {
  if (Array.isArray(day.exercises)) return day.exercises;
  const sections = day.sections && typeof day.sections === "object" ? day.sections as Record<string, unknown> : {};
  const flattened: unknown[] = [];
  for (const [sectionName, value] of Object.entries(sections)) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      const record = asRecord(item);
      flattened.push(record ? { ...record, section: record.section ?? record.category ?? sectionName } : item);
    }
  }
  return flattened;
}

function resolveExerciseMapping(name: string, exerciseId?: string): {
  stableExerciseId: string;
  exerciseId: ExerciseId;
  displayName: string;
  analyzerSupport: ExerciseAnalyzerSupport;
  originalName?: string;
  substitutionReason?: string;
} {
  const rawName = name.trim() || "Timed exercise";
  const requestedId = slugify(exerciseId || rawName);
  const lower = rawName.toLowerCase();
  const normalizedName = slugify(rawName);

  if (isSupportedExerciseId(requestedId)) {
    return {
      stableExerciseId: requestedId,
      exerciseId: requestedId,
      displayName: displayExerciseName(requestedId),
      analyzerSupport: "supported",
      originalName: rawName === displayExerciseName(requestedId) ? undefined : rawName,
      substitutionReason: rawName === displayExerciseName(requestedId) ? undefined : "Generated stable ID matched a supported analyzer."
    };
  }

  if (normalizedName.includes("push-up") || normalizedName.includes("pushup") || lower.includes("push up")) {
    const exact = normalizedName === "incline-push-up";
    return {
      stableExerciseId: "incline-push-up",
      exerciseId: "incline-push-up",
      displayName: "Incline push-up",
      analyzerSupport: exact ? "supported" : "substituted",
      originalName: exact ? undefined : rawName,
      substitutionReason: exact ? undefined : "Push-up variation mapped to incline push-up for deterministic tracking."
    };
  }

  if (normalizedName.includes("squat")) {
    const exact = normalizedName === "bodyweight-squat";
    return {
      stableExerciseId: "bodyweight-squat",
      exerciseId: "bodyweight-squat",
      displayName: "Bodyweight squat",
      analyzerSupport: exact ? "supported" : "substituted",
      originalName: exact ? undefined : rawName,
      substitutionReason: exact ? undefined : "Squat variation mapped to bodyweight squat for deterministic tracking."
    };
  }

  if (normalizedName.includes("plank")) {
    const exact = normalizedName === "plank";
    return {
      stableExerciseId: "plank",
      exerciseId: "plank",
      displayName: "Plank",
      analyzerSupport: exact ? "supported" : "substituted",
      originalName: exact ? undefined : rawName,
      substitutionReason: exact ? undefined : "Plank variation mapped to plank hold for deterministic tracking."
    };
  }

  return {
    stableExerciseId: requestedId || `timer-only-${stableHash(rawName)}`,
    exerciseId: "plank",
    displayName: titleCase(rawName),
    analyzerSupport: "timer_only",
    originalName: rawName,
    substitutionReason: "No deterministic analyzer exists yet; using timed coaching mode without rep counting."
  };
}

function createFallbackWeeklyWorkoutPlan(warnings: string[]): WeeklyWorkoutPlan {
  return {
    planVersion: WORKOUT_PLAN_VERSION,
    planLengthWeeks: 1,
    generatedAt: new Date().toISOString(),
    source: "deterministic_fallback",
    goal: "body transformation",
    level: "Beginner",
    daysPerWeek: 3,
    validationWarnings: warnings,
    weeks: [{
      weekNumber: 1,
      days: [{
        dayId: "fallback-week-1-day-1",
        dayNumber: 1,
        weekNumber: 1,
        title: "Fallback live workout",
        focus: "Safe full-body basics",
        status: "planned",
        exercises: [
          {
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
          },
          {
            stableExerciseId: "bodyweight-squat",
            exerciseId: "bodyweight-squat",
            displayName: "Bodyweight squat",
            section: "Strength",
            targetReps: 10,
            durationSec: 40,
            sets: 2,
            restSec: 35,
            coachingFocus: ["knees track"],
            analyzerSupport: "supported"
          },
          {
            stableExerciseId: "plank",
            exerciseId: "plank",
            displayName: "Plank",
            section: "Core",
            targetReps: 0,
            durationSec: 25,
            sets: 1,
            restSec: 20,
            coachingFocus: ["hips up"],
            analyzerSupport: "supported"
          }
        ]
      }]
    }]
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
    dayId: `week-1-day-${dayNumber}-${slugify(focus)}`,
    dayNumber,
    title: focus,
    focus,
    sessionDurationMinutes: isRecovery ? Math.max(22, sessionMinutes - 10) : sessionMinutes,
    estimatedCalories: isRecovery ? 140 : 260,
    difficulty: isRecovery ? "Light" : difficulty,
    status: "planned",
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

function normalizeDayStatus(value: unknown): WorkoutDayStatus {
  if (value === "in_progress" || value === "completed" || value === "skipped" || value === "revised") return value;
  return "planned";
}

function normalizeRevisionHistory(value: unknown): PlanRevisionSummary[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const revisions: PlanRevisionSummary[] = [];
  for (const item of value) {
    const record = asRecord(item);
    if (!record) continue;
    revisions.push({
      previousPlanVersion: String(record.previousPlanVersion || ""),
      nextPlanVersion: String(record.nextPlanVersion || ""),
      revisionNumber: clampNumber(toNumber(record.revisionNumber, 0), 0, 1000),
      createdAt: String(record.createdAt || new Date().toISOString()),
      sessionId: String(record.sessionId || ""),
      dayId: String(record.dayId || ""),
      targetDayId: typeof record.targetDayId === "string" ? record.targetDayId : undefined,
      changedItems: Array.isArray(record.changedItems) ? record.changedItems as AdaptationChangedItem[] : [],
      explanation: String(record.explanation || "")
    });
  }
  return revisions.length ? revisions : undefined;
}

function normalizeRevisedFrom(value: unknown): WeeklyWorkoutExercise["revisedFrom"] {
  const record = asRecord(value);
  if (!record) return undefined;
  return {
    targetReps: toOptionalNumber(record.targetReps),
    durationSec: toOptionalNumber(record.durationSec),
    restSec: toOptionalNumber(record.restSec),
    stableExerciseId: typeof record.stableExerciseId === "string" ? record.stableExerciseId : undefined,
    displayName: typeof record.displayName === "string" ? record.displayName : undefined
  };
}

function parseTargetReps(value: string, name: string) {
  if (name.toLowerCase().includes("plank")) return 0;
  const lower = value.toLowerCase();
  if (lower.includes("sec") || lower.includes("min") || lower.includes("hold")) return 0;
  const numbers = value.match(/\d+/g)?.map(Number) ?? [];
  if (!numbers.length) return 0;
  return clampNumber(numbers[numbers.length - 1], 1, 40);
}

function parseDurationSec(value: string, name: string) {
  const lower = value.toLowerCase();
  const numbers = value.match(/\d+/g)?.map(Number) ?? [];
  if (lower.includes("min")) return clampNumber((numbers[0] ?? 1) * 60, 5, 600);
  if (lower.includes("sec") || lower.includes("hold") || name.toLowerCase().includes("plank")) return clampNumber(numbers[0] ?? 30, 5, 600);
  return 0;
}

function isSupportedExerciseId(value: string): value is ExerciseId {
  return SUPPORTED_EXERCISE_IDS.includes(value as ExerciseId);
}

function displayExerciseName(id: ExerciseId) {
  const names: Record<ExerciseId, string> = {
    "incline-push-up": "Incline push-up",
    "bodyweight-squat": "Bodyweight squat",
    plank: "Plank"
  };
  return names[id];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function toNumber(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value.match(/\d+/)?.[0]) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toOptionalNumber(value: unknown) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value.match(/\d+/)?.[0]) : NaN;
  return Number.isFinite(parsed) ? Math.round(parsed) : undefined;
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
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

function stableHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash).toString(36);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Remote workout plan sync failed.";
}
