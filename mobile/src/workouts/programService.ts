import type { ExerciseAnalyzerSupport, ExerciseId, WeeklyWorkoutDay, WeeklyWorkoutExercise, WeeklyWorkoutPlan, WorkoutDayStatus } from "../coach/types";
import { createDeterministicWorkoutPlan, normalizeWeeklyWorkoutPlan, resolveExerciseForLivePlan, selectTodayWorkout } from "./planService";

export type ProgramVisibility = "private" | "shared" | "public" | "marketplace";

export type ProgramAuthor = {
  id: string;
  displayName: string;
  role: "user" | "trainer" | "organization" | "system";
};

export type ProgramExerciseStep = {
  id: string;
  name: string;
  exerciseId?: string;
  section: string;
  targetReps?: number;
  durationSec?: number;
  sets: number;
  restSec: number;
  coachingFocus: string[];
  contraindicatedTags?: string[];
};

export type ProgramWorkoutDay = {
  dayId: string;
  weekNumber: number;
  dayNumber: number;
  title: string;
  focus: string;
  status: WorkoutDayStatus;
  exercises: ProgramExerciseStep[];
};

export type ProgramBlock = {
  id: string;
  title: string;
  order: number;
  days: ProgramWorkoutDay[];
};

export type TrainingProgram = {
  id: string;
  title: string;
  author: ProgramAuthor;
  visibility: ProgramVisibility;
  source: "custom" | "trainer_assigned" | "marketplace" | "system";
  planVersion: string;
  createdAt: string;
  updatedAt: string;
  safetyTags: string[];
  blocks: ProgramBlock[];
};

export type ProgramValidationResult = {
  valid: boolean;
  errors: string[];
  warnings: string[];
  program: TrainingProgram;
};

export type WorkoutSourceSelection = {
  day: WeeklyWorkoutDay | null;
  source: "assigned_program" | "custom_program" | "generated_weekly_plan" | "safe_fallback";
  reason: string;
  programId?: string;
};

export function normalizeTrainingProgram(input: unknown, fallbackAuthor: ProgramAuthor = { id: "system", displayName: "Live Coach", role: "system" }): ProgramValidationResult {
  const source = asRecord(input) ?? {};
  const warnings: string[] = [];
  const errors: string[] = [];
  const now = new Date().toISOString();
  const blocksInput = Array.isArray(source.blocks) ? source.blocks : [];
  if (!blocksInput.length) errors.push("Program must include at least one block.");

  const program: TrainingProgram = {
    id: stringValue(source.id, `program-${stableHash(JSON.stringify(source))}`),
    title: stringValue(source.title ?? source.name, "Custom training program"),
    author: normalizeAuthor(source.author, fallbackAuthor),
    visibility: normalizeVisibility(source.visibility),
    source: normalizeProgramSource(source.source),
    planVersion: stringValue(source.planVersion, "2.0"),
    createdAt: stringValue(source.createdAt, now),
    updatedAt: stringValue(source.updatedAt, now),
    safetyTags: arrayOfStrings(source.safetyTags),
    blocks: blocksInput.map((block, index) => normalizeBlock(block, index, warnings, errors)).filter((block): block is ProgramBlock => Boolean(block))
  };

  if (!program.blocks.some((block) => block.days.length)) errors.push("Program must include at least one workout day.");
  return { valid: errors.length === 0, errors, warnings, program };
}

export function programDayToWeeklyWorkoutDay(program: TrainingProgram, day: ProgramWorkoutDay): WeeklyWorkoutDay {
  return {
    dayId: day.dayId,
    weekNumber: day.weekNumber,
    dayNumber: day.dayNumber,
    title: day.title,
    focus: day.focus,
    status: day.status,
    revisionNote: program.source === "trainer_assigned" ? `Assigned by ${program.author.displayName}` : undefined,
    exercises: day.exercises.map((step) => programStepToWeeklyExercise(step))
  };
}

export function createWeeklyPlanFromProgram(program: TrainingProgram): WeeklyWorkoutPlan {
  const weekMap = new Map<number, WeeklyWorkoutDay[]>();
  for (const block of program.blocks) {
    for (const day of block.days) {
      const existing = weekMap.get(day.weekNumber) ?? [];
      existing.push(programDayToWeeklyWorkoutDay(program, day));
      weekMap.set(day.weekNumber, existing);
    }
  }
  const weeks = [...weekMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([weekNumber, days]) => ({
      weekNumber,
      days: days.sort((a, b) => a.dayNumber - b.dayNumber)
    }));

  return {
    planVersion: program.planVersion,
    planLengthWeeks: Math.max(1, weeks.length),
    generatedAt: program.updatedAt,
    source: program.source,
    goal: program.title,
    level: "Program",
    daysPerWeek: Math.max(...weeks.map((week) => week.days.length), 1),
    weeks,
    validationWarnings: []
  };
}

export function selectWorkoutFromSources(params: {
  generatedPlan?: WeeklyWorkoutPlan | null;
  customProgram?: TrainingProgram | null;
  assignedProgram?: TrainingProgram | null;
  now?: Date;
}): WorkoutSourceSelection {
  const now = params.now ?? new Date();

  if (params.assignedProgram) {
    const selected = selectTodayWorkout(createWeeklyPlanFromProgram(params.assignedProgram), now, { allowCompletedRollover: true });
    if (selected.day) return { day: selected.day, source: "assigned_program", reason: selected.reason, programId: params.assignedProgram.id };
  }

  if (params.customProgram) {
    const selected = selectTodayWorkout(createWeeklyPlanFromProgram(params.customProgram), now, { allowCompletedRollover: true });
    if (selected.day) return { day: selected.day, source: "custom_program", reason: selected.reason, programId: params.customProgram.id };
  }

  if (params.generatedPlan) {
    const selected = selectTodayWorkout(params.generatedPlan, now, { allowCompletedRollover: true });
    if (selected.day) return { day: selected.day, source: "generated_weekly_plan", reason: selected.reason };
  }

  const fallback = normalizeWeeklyWorkoutPlan(createDeterministicWorkoutPlan({}, {}, 72));
  const selected = selectTodayWorkout(fallback, now, { allowCompletedRollover: true });
  return { day: selected.day, source: "safe_fallback", reason: "fallback_plan" };
}

function normalizeBlock(input: unknown, index: number, warnings: string[], errors: string[]): ProgramBlock | null {
  const block = asRecord(input);
  if (!block) {
    errors.push(`Block ${index + 1} was not an object.`);
    return null;
  }
  const daysInput = Array.isArray(block.days) ? block.days : [];
  if (!daysInput.length) warnings.push(`Block ${index + 1} has no workout days.`);
  return {
    id: stringValue(block.id, `block-${index + 1}`),
    title: stringValue(block.title ?? block.name, `Block ${index + 1}`),
    order: numberValue(block.order, index + 1, 1, 100),
    days: daysInput.map((day, dayIndex) => normalizeProgramDay(day, dayIndex, warnings, errors)).filter((day): day is ProgramWorkoutDay => Boolean(day))
  };
}

function normalizeProgramDay(input: unknown, index: number, warnings: string[], errors: string[]): ProgramWorkoutDay | null {
  const day = asRecord(input);
  if (!day) {
    errors.push(`Program day ${index + 1} was not an object.`);
    return null;
  }
  const exercisesInput = Array.isArray(day.exercises) ? day.exercises : [];
  if (!exercisesInput.length) warnings.push(`Program day ${index + 1} has no exercises.`);
  const weekNumber = numberValue(day.weekNumber, 1, 1, 52);
  const dayNumber = numberValue(day.dayNumber, index + 1, 1, 7);
  return {
    dayId: stringValue(day.dayId ?? day.id, `program-week-${weekNumber}-day-${dayNumber}`),
    weekNumber,
    dayNumber,
    title: stringValue(day.title, `Program day ${dayNumber}`),
    focus: stringValue(day.focus, "Training"),
    status: normalizeStatus(day.status),
    exercises: exercisesInput.map((exercise, exerciseIndex) => normalizeProgramStep(exercise, exerciseIndex, warnings)).filter((exercise): exercise is ProgramExerciseStep => Boolean(exercise))
  };
}

function normalizeProgramStep(input: unknown, index: number, warnings: string[]): ProgramExerciseStep | null {
  const step = asRecord(input);
  if (!step) return null;
  const name = stringValue(step.name ?? step.displayName, `Exercise ${index + 1}`);
  const mapping = resolveExerciseForLivePlan(name, typeof step.exerciseId === "string" ? step.exerciseId : typeof step.id === "string" ? step.id : undefined);
  if (mapping.analyzerSupport === "timer_only") warnings.push(`${name} will run in timer-only mode; no reps or form quality will be invented.`);

  return {
    id: stringValue(step.id, mapping.stableExerciseId),
    name,
    exerciseId: typeof step.exerciseId === "string" ? step.exerciseId : mapping.stableExerciseId,
    section: stringValue(step.section, "Workout"),
    targetReps: numberValue(step.targetReps, mapping.analyzerSupport === "timer_only" ? 0 : 8, 0, 50),
    durationSec: numberValue(step.durationSec, mapping.analyzerSupport === "timer_only" ? 30 : 35, 5, 900),
    sets: numberValue(step.sets, 1, 1, 8),
    restSec: numberValue(step.restSec, 30, 0, 180),
    coachingFocus: arrayOfStrings(step.coachingFocus).slice(0, 4),
    contraindicatedTags: arrayOfStrings(step.contraindicatedTags)
  };
}

function programStepToWeeklyExercise(step: ProgramExerciseStep): WeeklyWorkoutExercise {
  const mapping = resolveExerciseForLivePlan(step.name, step.exerciseId);
  const analyzerSupport: ExerciseAnalyzerSupport = mapping.analyzerSupport;
  const exerciseId: ExerciseId = mapping.exerciseId;
  return {
    stableExerciseId: mapping.stableExerciseId,
    exerciseId,
    displayName: mapping.displayName,
    section: step.section,
    targetReps: analyzerSupport === "timer_only" || exerciseId === "plank" ? 0 : step.targetReps ?? 8,
    durationSec: step.durationSec ?? 30,
    sets: step.sets,
    restSec: step.restSec,
    coachingFocus: step.coachingFocus.length ? step.coachingFocus : ["controlled movement"],
    analyzerSupport,
    originalName: mapping.originalName,
    substitutionReason: mapping.substitutionReason
  };
}

function normalizeAuthor(value: unknown, fallback: ProgramAuthor): ProgramAuthor {
  const author = asRecord(value);
  if (!author) return fallback;
  return {
    id: stringValue(author.id, fallback.id),
    displayName: stringValue(author.displayName ?? author.name, fallback.displayName),
    role: author.role === "trainer" || author.role === "organization" || author.role === "system" ? author.role : "user"
  };
}

function normalizeVisibility(value: unknown): ProgramVisibility {
  return value === "shared" || value === "public" || value === "marketplace" ? value : "private";
}

function normalizeProgramSource(value: unknown): TrainingProgram["source"] {
  return value === "trainer_assigned" || value === "marketplace" || value === "system" ? value : "custom";
}

function normalizeStatus(value: unknown): WorkoutDayStatus {
  return value === "in_progress" || value === "completed" || value === "skipped" || value === "revised" ? value : "planned";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function stringValue(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function arrayOfStrings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function numberValue(value: unknown, fallback: number, min: number, max: number) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value.match(/\d+/)?.[0]) : NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function stableHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash).toString(36);
}
