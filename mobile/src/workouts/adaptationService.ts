import type {
  AdaptationChangedItem,
  AdaptationDecision,
  AdaptationRuleId,
  AdaptationSessionSummary,
  AdaptationSeverity,
  FormFaultCode,
  PlanRevisionSummary,
  SessionReport,
  SetSummary,
  WeeklyWorkoutDay,
  WeeklyWorkoutExercise,
  WeeklyWorkoutPlan
} from "../coach/types";

type AdaptationOptions = {
  completedDayId?: string;
  createdAt?: string;
  safetyReason?: string;
};

type AdaptationResult = {
  decision: AdaptationDecision;
  plan: WeeklyWorkoutPlan;
};

const HIGH_FORM_SCORE = 92;
const ACCEPTABLE_FORM_SCORE = 84;
const POOR_FORM_SCORE = 78;

export function summarizeSessionForAdaptation(report: SessionReport): AdaptationSessionSummary {
  const sets = decisionSets(report);
  const faultCounts = emptyFaultCounts();
  let cleanReps = 0;
  let partialReps = 0;
  let targetReps = 0;
  let completedSets = 0;
  let restExtensions = 0;
  let formTotal = 0;

  for (const set of sets) {
    cleanReps += set.cleanReps;
    partialReps += set.partialReps;
    targetReps += set.targetReps;
    completedSets += set.completed ? 1 : 0;
    restExtensions += set.restExtensions;
    formTotal += set.averageFormScore;
    for (const [code, count] of Object.entries(set.faults)) {
      faultCounts[code as FormFaultCode] += count;
    }
  }

  const attemptedReps = cleanReps + partialReps;
  const missedReps = Math.max(0, targetReps - cleanReps);
  const averageFormScore = sets.length ? Math.round(formTotal / sets.length) : Math.round(report.currentSet.averageFormScore || 0);
  const manyPartials = partialReps >= 3 || (attemptedReps > 0 && partialReps / attemptedReps > 0.25);
  const fatigueDetected = restExtensions > 0 ||
    faultCounts.unstable_tempo > 0 ||
    manyPartials ||
    report.events.some((event) => {
      const signs = Array.isArray(event.payload?.signs) ? event.payload.signs : [];
      return event.type === "fatigue_detected" ||
        event.type === "rest_recommended" ||
        signs.some((sign) => sign === "falling_form_score" || sign === "repeated_partial_reps" || sign === "repeated_warnings" || sign === "unstable_tempo");
    });

  return {
    sessionId: report.sessionId,
    dayId: report.currentSet.dayId,
    planVersion: report.currentSet.planVersion,
    cleanReps,
    partialReps,
    missedReps,
    attemptedReps,
    averageFormScore,
    completedSets,
    targetSets: sets.length,
    allTargetsMet: sets.length > 0 && sets.every((set) => set.targetReps ? set.cleanReps >= set.targetReps : set.completed),
    restExtensions,
    fatigueDetected,
    safetyStop: report.safetyStop,
    safetyReason: report.safetyStopReason,
    faultCounts
  };
}

export function createAdaptationDecision(
  plan: WeeklyWorkoutPlan,
  report: SessionReport,
  options: AdaptationOptions = {}
): AdaptationDecision {
  const createdAt = options.createdAt ?? new Date().toISOString();
  const sessionSummary = summarizeSessionForAdaptation(report);
  const completedDayId = options.completedDayId ?? sessionSummary.dayId ?? firstReportDayId(report) ?? "";
  const targetDay = findNextWorkoutDay(plan, completedDayId);
  const targetExercise = targetDay ? findTargetExercise(targetDay, report) : null;
  const previousPlanVersion = plan.planVersion;
  const nextPlanVersion = nextRevisionVersion(previousPlanVersion, plan.revisionNumber ?? 0);
  const revisionNumber = (plan.revisionNumber ?? 0) + 1;
  const base = {
    sessionId: report.sessionId,
    planVersion: previousPlanVersion,
    nextPlanVersion,
    dayId: completedDayId,
    targetDayId: targetDay?.dayId,
    createdAt,
    sessionSummary
  };

  const manyPartials = sessionSummary.partialReps >= 3 || (sessionSummary.attemptedReps > 0 && sessionSummary.partialReps / sessionSummary.attemptedReps > 0.25);
  const visibilityDominant = sessionSummary.faultCounts.low_visibility >= 2 && sessionSummary.faultCounts.low_visibility >= totalNonVisibilityFaults(sessionSummary.faultCounts);
  const safetyReason = options.safetyReason ?? report.safetyStopReason ?? sessionSummary.safetyReason;

  let ruleId: AdaptationRuleId;
  let severity: AdaptationSeverity;
  let reasonCodes: string[];
  let explanation: string;
  let safetyNotes: string[] = [];
  let changedItems: AdaptationChangedItem[] = [];

  if (report.safetyStop || safetyReason) {
    ruleId = "safety_stop";
    severity = "safety_stop";
    reasonCodes = ["safety_stop", safetyReason ?? "safety_concern"];
    explanation = "No progression. The next workout is reduced to protect safety after a reported concern.";
    safetyNotes = [
      "Stop progression after a safety concern.",
      "Rest now and seek professional guidance if symptoms persist, feel severe, or involve chest tightness or breathing distress."
    ];
    if (targetDay && targetExercise) changedItems = safetyChanges(targetDay, targetExercise);
  } else if (visibilityDominant) {
    ruleId = "visibility_reposition";
    severity = "repeat";
    reasonCodes = ["low_visibility"];
    explanation = "No difficulty change. Camera visibility limited the session, so reposition the camera before changing targets.";
    safetyNotes = ["Reposition the camera before the next Live Coach workout."];
    if (targetDay) changedItems = [noChange(targetDay, targetExercise, "Camera visibility issue; repeat the same targets.")];
  } else if (sessionSummary.fatigueDetected) {
    ruleId = targetExercise?.analyzerSupport === "timer_only" ? "timer_only_repeat" : "fatigue_extend_rest";
    severity = "repeat";
    reasonCodes = ["fatigue_detected"];
    explanation = "No rep progression. Rest is extended because fatigue signals showed up during the session.";
    if (targetDay && targetExercise) changedItems = [restChange(targetDay, targetExercise, 15, "Fatigue detected; extend rest before progressing.")];
  } else if (manyPartials || sessionSummary.missedReps > 0) {
    ruleId = "missed_reps_reduce";
    severity = "regress";
    reasonCodes = manyPartials ? ["repeated_partial_reps"] : ["missed_reps"];
    explanation = "Targets are reduced or repeated because the set was not completed cleanly.";
    if (targetDay && targetExercise) changedItems = [reduceExerciseTarget(targetDay, targetExercise, "Missed or partial reps; reduce the next target conservatively.")];
  } else if (sessionSummary.averageFormScore < POOR_FORM_SCORE) {
    ruleId = "poor_form_regress";
    severity = "regress";
    reasonCodes = ["poor_form"];
    explanation = "The next workout is regressed because form dropped below the safe threshold.";
    if (targetDay && targetExercise) changedItems = [
      reduceExerciseTarget(targetDay, targetExercise, "Poor form; reduce target before progressing."),
      restChange(targetDay, targetExercise, 15, "Poor form; add recovery time.")
    ];
  } else if (sessionSummary.averageFormScore >= HIGH_FORM_SCORE && sessionSummary.allTargetsMet && sessionSummary.completedSets === sessionSummary.targetSets && targetExercise?.analyzerSupport === "timer_only") {
    ruleId = "timer_only_progress";
    severity = "small_progression";
    reasonCodes = ["high_form", "timer_only_complete"];
    explanation = "Timed exercise progressed slightly because the session was completed cleanly.";
    if (targetDay && targetExercise) changedItems = [durationProgression(targetDay, targetExercise, "Clean timer-only completion; add five seconds.")];
  } else if (sessionSummary.averageFormScore >= HIGH_FORM_SCORE && sessionSummary.allTargetsMet && sessionSummary.completedSets === sessionSummary.targetSets) {
    ruleId = "high_quality_progression";
    severity = "small_progression";
    reasonCodes = ["high_form", "all_targets_met"];
    explanation = "Small progression only: clean performance earned one added rep on the next related exercise.";
    if (targetDay && targetExercise) changedItems = [repProgression(targetDay, targetExercise, "High form and all targets met; add one rep only.")];
  } else if (sessionSummary.averageFormScore >= ACCEPTABLE_FORM_SCORE) {
    ruleId = "repeat_quality";
    severity = "repeat";
    reasonCodes = ["acceptable_form"];
    explanation = "Repeat the same targets. Performance was solid, but not clean enough for progression.";
    if (targetDay) changedItems = [noChange(targetDay, targetExercise, "Good but not perfect; repeat the same target.")];
  } else {
    ruleId = "insufficient_data_repeat";
    severity = "repeat";
    reasonCodes = ["insufficient_or_mixed_data"];
    explanation = "Repeat the same targets because there is not enough clean evidence to progress safely.";
    if (targetDay) changedItems = [noChange(targetDay, targetExercise, "Insufficient clean data; repeat the same target.")];
  }

  if (!changedItems.length) {
    changedItems = [{
      itemId: `${completedDayId || "session"}-no-future-workout`,
      dayId: completedDayId,
      field: "noChange",
      before: null,
      after: null,
      reason: "No future workout was available to adapt."
    }];
  }

  const revision: PlanRevisionSummary = {
    previousPlanVersion,
    nextPlanVersion,
    revisionNumber,
    createdAt,
    sessionId: report.sessionId,
    dayId: completedDayId,
    targetDayId: targetDay?.dayId,
    changedItems,
    explanation
  };

  return {
    decisionId: `${report.sessionId}-${ruleId}-${stableHash(`${createdAt}:${changedItems.map((item) => `${item.field}:${item.before}:${item.after}`).join("|")}`)}`,
    ...base,
    ruleId,
    severity,
    reasonCodes,
    explanation,
    changedItems,
    safetyNotes,
    revision,
    deterministic: true
  };
}

export function applyAdaptationDecision(plan: WeeklyWorkoutPlan, decision: AdaptationDecision): WeeklyWorkoutPlan {
  const revisionHistory = [...(plan.revisionHistory ?? []), decision.revision];
  return {
    ...plan,
    planVersion: decision.nextPlanVersion,
    revisionNumber: decision.revision.revisionNumber,
    revisionHistory,
    weeks: plan.weeks.map((week) => ({
      ...week,
      days: week.days.map((day) => applyDecisionToDay(day, decision))
    }))
  };
}

export function adaptPlanAfterSession(
  plan: WeeklyWorkoutPlan,
  report: SessionReport,
  options: AdaptationOptions = {}
): AdaptationResult {
  const decision = createAdaptationDecision(plan, report, options);
  return {
    decision,
    plan: applyAdaptationDecision(plan, decision)
  };
}

export function adaptationDecisionToSummary(decision: AdaptationDecision) {
  const changeText = decision.changedItems
    .map((item) => {
      if (item.field === "noChange") return item.reason;
      return `${item.exerciseName ?? "Workout"} ${item.field} ${item.before ?? "none"} -> ${item.after ?? "none"}`;
    })
    .join("; ");

  return {
    title: decision.severity === "small_progression"
      ? "Tomorrow adjusted upward"
      : decision.severity === "safety_stop"
        ? "Tomorrow reduced for safety"
        : decision.severity === "regress"
          ? "Tomorrow made easier"
          : "Tomorrow repeats safely",
    explanation: decision.explanation,
    metrics: {
      averageFormScore: decision.sessionSummary.averageFormScore,
      cleanReps: decision.sessionSummary.cleanReps,
      partialReps: decision.sessionSummary.partialReps,
      missedReps: decision.sessionSummary.missedReps,
      fatigueDetected: decision.sessionSummary.fatigueDetected,
      safetyStop: decision.sessionSummary.safetyStop
    },
    changeText,
    safetyNotes: decision.safetyNotes
  };
}

function applyDecisionToDay(day: WeeklyWorkoutDay, decision: AdaptationDecision): WeeklyWorkoutDay {
  if (day.dayId !== decision.targetDayId) return day;
  const changedItems = decision.changedItems.filter((item) => item.dayId === day.dayId);
  if (!changedItems.length) return day;

  return {
    ...day,
    status: "revised",
    revisionNote: decision.explanation,
    adaptationDecisionId: decision.decisionId,
    exercises: day.exercises.map((exercise) => applyChangesToExercise(day, exercise, changedItems))
  };
}

function applyChangesToExercise(day: WeeklyWorkoutDay, exercise: WeeklyWorkoutExercise, changedItems: AdaptationChangedItem[]): WeeklyWorkoutExercise {
  const exerciseChanges = changedItems.filter((item) => item.exerciseStableId === exercise.stableExerciseId);
  if (!exerciseChanges.length) return exercise;

  return exerciseChanges.reduce<WeeklyWorkoutExercise>((next, change) => {
    const revisedFrom = {
      ...(next.revisedFrom ?? {}),
      targetReps: exercise.targetReps,
      durationSec: exercise.durationSec,
      restSec: exercise.restSec,
      stableExerciseId: exercise.stableExerciseId,
      displayName: exercise.displayName
    };
    if (change.field === "targetReps" && typeof change.after === "number") {
      return { ...next, targetReps: change.after, adaptationNote: change.reason, revisedFrom };
    }
    if (change.field === "durationSec" && typeof change.after === "number") {
      return { ...next, durationSec: change.after, adaptationNote: change.reason, revisedFrom };
    }
    if (change.field === "restSec" && typeof change.after === "number") {
      return { ...next, restSec: change.after, adaptationNote: change.reason, revisedFrom };
    }
    if (change.field === "exercise" && typeof change.after === "string") {
      return {
        ...next,
        stableExerciseId: "plank",
        exerciseId: "plank",
        displayName: change.after,
        targetReps: 0,
        durationSec: Math.min(30, Math.max(15, next.durationSec)),
        restSec: Math.max(next.restSec, 45),
        analyzerSupport: "substituted",
        originalName: next.displayName,
        substitutionReason: change.reason,
        adaptationNote: change.reason,
        revisedFrom
      };
    }
    if (change.field === "noChange") return { ...next, adaptationNote: change.reason };
    return next;
  }, exercise);
}

function safetyChanges(day: WeeklyWorkoutDay, exercise: WeeklyWorkoutExercise): AdaptationChangedItem[] {
  return [
    {
      itemId: `${day.dayId}-${exercise.stableExerciseId}-safety-swap`,
      dayId: day.dayId,
      exerciseStableId: exercise.stableExerciseId,
      exerciseName: exercise.displayName,
      field: "exercise",
      before: exercise.displayName,
      after: "Recovery plank",
      reason: "Safety concern; swap next related exercise to a lower-risk recovery hold."
    },
    {
      itemId: `${day.dayId}-${exercise.stableExerciseId}-safety-rest`,
      dayId: day.dayId,
      exerciseStableId: exercise.stableExerciseId,
      exerciseName: exercise.displayName,
      field: "restSec",
      before: exercise.restSec,
      after: Math.max(exercise.restSec, 45),
      reason: "Safety concern; add recovery time."
    }
  ];
}

function repProgression(day: WeeklyWorkoutDay, exercise: WeeklyWorkoutExercise, reason: string): AdaptationChangedItem {
  if (exercise.analyzerSupport === "timer_only" || exercise.targetReps <= 0) return durationProgression(day, exercise, reason);
  return {
    itemId: `${day.dayId}-${exercise.stableExerciseId}-rep-plus-one`,
    dayId: day.dayId,
    exerciseStableId: exercise.stableExerciseId,
    exerciseName: exercise.displayName,
    field: "targetReps",
    before: exercise.targetReps,
    after: Math.min(40, exercise.targetReps + 1),
    reason
  };
}

function durationProgression(day: WeeklyWorkoutDay, exercise: WeeklyWorkoutExercise, reason: string): AdaptationChangedItem {
  return {
    itemId: `${day.dayId}-${exercise.stableExerciseId}-duration-plus-five`,
    dayId: day.dayId,
    exerciseStableId: exercise.stableExerciseId,
    exerciseName: exercise.displayName,
    field: "durationSec",
    before: exercise.durationSec,
    after: Math.min(600, exercise.durationSec + 5),
    reason
  };
}

function restChange(day: WeeklyWorkoutDay, exercise: WeeklyWorkoutExercise, addSec: number, reason: string): AdaptationChangedItem {
  return {
    itemId: `${day.dayId}-${exercise.stableExerciseId}-rest-plus-${addSec}`,
    dayId: day.dayId,
    exerciseStableId: exercise.stableExerciseId,
    exerciseName: exercise.displayName,
    field: "restSec",
    before: exercise.restSec,
    after: Math.min(120, exercise.restSec + addSec),
    reason
  };
}

function reduceExerciseTarget(day: WeeklyWorkoutDay, exercise: WeeklyWorkoutExercise, reason: string): AdaptationChangedItem {
  if (exercise.analyzerSupport === "timer_only" || exercise.targetReps <= 0) {
    return {
      itemId: `${day.dayId}-${exercise.stableExerciseId}-duration-minus-five`,
      dayId: day.dayId,
      exerciseStableId: exercise.stableExerciseId,
      exerciseName: exercise.displayName,
      field: "durationSec",
      before: exercise.durationSec,
      after: Math.max(10, exercise.durationSec - 5),
      reason
    };
  }
  return {
    itemId: `${day.dayId}-${exercise.stableExerciseId}-target-minus-one`,
    dayId: day.dayId,
    exerciseStableId: exercise.stableExerciseId,
    exerciseName: exercise.displayName,
    field: "targetReps",
    before: exercise.targetReps,
    after: Math.max(1, exercise.targetReps - 1),
    reason
  };
}

function noChange(day: WeeklyWorkoutDay, exercise: WeeklyWorkoutExercise | null, reason: string): AdaptationChangedItem {
  return {
    itemId: `${day.dayId}-${exercise?.stableExerciseId ?? "workout"}-no-change`,
    dayId: day.dayId,
    exerciseStableId: exercise?.stableExerciseId,
    exerciseName: exercise?.displayName,
    field: "noChange",
    before: null,
    after: null,
    reason
  };
}

function findNextWorkoutDay(plan: WeeklyWorkoutPlan, completedDayId: string): WeeklyWorkoutDay | null {
  const days = plan.weeks.flatMap((week) => week.days);
  const completedIndex = days.findIndex((day) => day.dayId === completedDayId);
  const searchStart = completedIndex >= 0 ? completedIndex + 1 : 0;
  return days.slice(searchStart).find((day) => day.status !== "completed" && day.status !== "skipped") ??
    days.find((day) => day.status !== "completed" && day.status !== "skipped") ??
    null;
}

function findTargetExercise(day: WeeklyWorkoutDay, report: SessionReport): WeeklyWorkoutExercise | null {
  const sets = decisionSets(report);
  const primarySet = sets.find((set) => set.targetReps > 0 || set.durationSec > 0) ?? sets[0] ?? report.currentSet;
  if (!primarySet) return day.exercises[0] ?? null;
  return day.exercises.find((exercise) => exercise.stableExerciseId === primarySet.stableExerciseId) ??
    day.exercises.find((exercise) => exercise.section === primarySet.section) ??
    day.exercises[0] ??
    null;
}

function firstReportDayId(report: SessionReport) {
  return report.setResults.find((set) => set.dayId)?.dayId ?? report.currentSet.dayId;
}

function decisionSets(report: SessionReport): SetSummary[] {
  const setResults = [...report.setResults];
  if (report.currentSet.completed && !setResults.some((set) => set.stepIndex === report.currentSet.stepIndex)) {
    setResults.push(report.currentSet);
  }
  return setResults.length ? setResults : [report.currentSet].filter(Boolean);
}

function totalNonVisibilityFaults(faults: Record<FormFaultCode, number>) {
  return Object.entries(faults)
    .filter(([code]) => code !== "low_visibility")
    .reduce((sum, [, count]) => sum + count, 0);
}

function emptyFaultCounts(): Record<FormFaultCode, number> {
  return {
    low_visibility: 0,
    partial_depth: 0,
    hips_sagging: 0,
    neck_not_neutral: 0,
    elbows_flared: 0,
    knees_caving: 0,
    torso_folding: 0,
    unstable_tempo: 0
  };
}

function nextRevisionVersion(version: string, currentRevision: number) {
  const base = version.replace(/-r\d+$/, "");
  return `${base}-r${currentRevision + 1}`;
}

function stableHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash).toString(36);
}
