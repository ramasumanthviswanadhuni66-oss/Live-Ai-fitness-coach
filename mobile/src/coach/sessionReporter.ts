import type { CoachEvent, ExerciseId, ExerciseSummary, FormFaultCode, LiveWorkoutStep, RepRecord, SessionReport, SetSummary } from "./types";

export function createSessionReport(
  sessionId: string,
  startedAt: string,
  exerciseOrStep: ExerciseId | LiveWorkoutStep = "incline-push-up",
  targetReps = 12
): SessionReport {
  const currentSet = typeof exerciseOrStep === "string"
    ? createLegacySetSummary(exerciseOrStep, targetReps)
    : createSetSummaryFromStep(exerciseOrStep);

  return {
    sessionId,
    startedAt,
    updatedAt: startedAt,
    currentSet,
    setResults: [],
    exerciseResults: [],
    events: [
      {
        id: `${Date.now()}-session-started`,
        timestampMs: Date.now(),
        type: "session_started",
        exerciseId: currentSet.exerciseId,
        message: "Session started. Camera calibration and deterministic form scoring are active.",
        payload: setPayload(currentSet)
      }
    ],
    completed: false,
    readinessAdjustment: 0,
    nextPlanAction: "Continue planned live workout with deterministic progression.",
    safetyStop: false
  };
}

export function recordEvents(report: SessionReport, events: CoachEvent[], formScore: number): SessionReport {
  let currentSet = { ...report.currentSet, faults: { ...report.currentSet.faults }, reps: [...report.currentSet.reps] };
  let setResults = [...report.setResults];
  let completed = report.completed;
  let stoppedReason = report.stoppedReason;
  let safetyStop = report.safetyStop;
  let safetyStopReason = report.safetyStopReason;

  if (!events.length) {
    currentSet = {
      ...currentSet,
      averageFormScore: averageScore(currentSet.reps, formScore)
    };
    return finishReport(report, currentSet, setResults, completed, stoppedReason, safetyStop, safetyStopReason, []);
  }

  for (const item of events) {
    if (startsNewSet(item, currentSet)) {
      if (currentSet.completed) setResults = upsertSetResult(setResults, currentSet);
      currentSet = createSetSummaryFromEvent(item, currentSet);
    }

    const faultCode = typeof item.payload?.fault === "string" ? (item.payload.fault as FormFaultCode) : null;
    if (faultCode && faultCode in currentSet.faults) currentSet.faults[faultCode] += 1;

    if (item.type === "safety_stop") {
      safetyStop = true;
      safetyStopReason = typeof item.payload?.reason === "string" ? item.payload.reason : "safety_stop";
      stoppedReason = safetyStopReason;
    }

    if (item.type === "rest_recommended" && item.payload?.extended === true) {
      currentSet.restExtensions += typeof item.payload.extensionSec === "number" ? item.payload.extensionSec : 15;
      currentSet.faults.unstable_tempo += 1;
    }

    if (item.type === "rest_completed" && item.payload?.skipped === true) {
      currentSet.restSkipped = true;
    }

    if (item.type === "rep_completed" || item.type === "partial_rep") {
      const repNumber = typeof item.payload?.repCount === "number" ? item.payload.repCount : currentSet.reps.length + 1;
      const clean = item.type === "rep_completed" && item.payload?.clean !== false;
      const rep: RepRecord = {
        repNumber,
        clean,
        formScore: typeof item.payload?.formScore === "number" ? item.payload.formScore : formScore,
        tempoMs: typeof item.payload?.tempoMs === "number" && item.payload.tempoMs > 0 ? item.payload.tempoMs : undefined,
        faults: repFaultsFromEvent(item, currentSet.faults),
        timestampMs: item.timestampMs
      };
      currentSet.reps.push(rep);
      currentSet.cleanReps += clean ? 1 : 0;
      currentSet.partialReps += clean ? 0 : 1;
    }

    if (item.type === "set_completed") {
      currentSet = {
        ...currentSet,
        completed: true,
        averageFormScore: averageScore(currentSet.reps, formScore)
      };
      setResults = upsertSetResult(setResults, currentSet);
    }

    if (item.type === "workout_completed" || item.type === "session_completed") {
      completed = true;
      stoppedReason = "completed";
    }
  }

  currentSet = {
    ...currentSet,
    averageFormScore: averageScore(currentSet.reps, formScore)
  };

  return finishReport(report, currentSet, setResults, completed, stoppedReason, safetyStop, safetyStopReason, events);
}

export function insightCards(report: SessionReport) {
  const topFault = Object.entries(report.currentSet.faults).sort((a, b) => b[1] - a[1])[0];
  const formInsight =
    report.currentSet.averageFormScore >= 88
      ? "Technique is stable enough to keep the planned progression."
      : "Technique needs another clean set before progression.";
  const faultInsight = topFault && topFault[1] > 0 ? `Most repeated cue: ${labelFault(topFault[0] as FormFaultCode)}.` : "No repeated form fault dominated the set.";
  const planInsight = report.nextPlanAction;
  return { formInsight, faultInsight, planInsight };
}

function finishReport(
  report: SessionReport,
  currentSet: SetSummary,
  setResults: SetSummary[],
  completed: boolean,
  stoppedReason: string | undefined,
  safetyStop: boolean,
  safetyStopReason: string | undefined,
  events: CoachEvent[]
): SessionReport {
  const decisionSets = decisionSetList(currentSet, setResults);
  const nextReport: SessionReport = {
    ...report,
    updatedAt: new Date().toISOString(),
    currentSet,
    setResults,
    exerciseResults: exerciseResultsFromSets(setResults),
    events: events.length ? [...report.events, ...events].slice(-240) : report.events,
    completed,
    stoppedReason,
    readinessAdjustment: readinessAdjustment(decisionSets, safetyStop, completed),
    nextPlanAction: nextPlanAction(decisionSets, safetyStop, safetyStopReason, completed),
    safetyStop,
    safetyStopReason
  };
  return nextReport;
}

function startsNewSet(item: CoachEvent, currentSet: SetSummary) {
  if (item.type !== "exercise_started" && item.type !== "next_exercise_started") return false;
  const nextStepIndex = typeof item.payload?.stepIndex === "number" ? item.payload.stepIndex : currentSet.stepIndex;
  return nextStepIndex !== currentSet.stepIndex || currentSet.completed;
}

function createLegacySetSummary(exerciseId: ExerciseId, targetReps: number): SetSummary {
  return {
    stepIndex: 0,
    exerciseIndex: 0,
    exerciseId,
    stableExerciseId: exerciseId,
    exerciseName: displayExerciseName(exerciseId),
    section: "Strength",
    analyzerSupport: "supported",
    setNumber: 1,
    totalSets: 1,
    targetReps,
    durationSec: 35,
    restSec: 30,
    cleanReps: 0,
    partialReps: 0,
    averageFormScore: 100,
    faults: emptyFaultCounts(),
    reps: [],
    restExtensions: 0,
    restSkipped: false,
    regressed: false,
    completed: false
  };
}

function createSetSummaryFromStep(step: LiveWorkoutStep): SetSummary {
  return {
    stepIndex: step.stepIndex,
    exerciseIndex: step.exerciseIndex,
    exerciseId: step.id,
    stableExerciseId: step.stableExerciseId,
    exerciseName: step.name,
    section: step.section,
    analyzerSupport: step.analyzerSupport,
    originalName: step.originalName,
    substitutionReason: step.substitutionReason,
    planVersion: step.planVersion,
    dayId: step.dayId,
    weekNumber: step.weekNumber,
    dayNumber: step.dayNumber,
    workoutTitle: step.workoutTitle,
    workoutFocus: step.workoutFocus,
    setNumber: step.setNumber,
    totalSets: step.totalSets,
    targetReps: step.targetReps,
    durationSec: step.durationSec,
    restSec: step.restSec,
    cleanReps: 0,
    partialReps: 0,
    averageFormScore: 100,
    faults: emptyFaultCounts(),
    reps: [],
    restExtensions: 0,
    restSkipped: false,
    regressed: false,
    completed: false
  };
}

function createSetSummaryFromEvent(item: CoachEvent, previous: SetSummary): SetSummary {
  const exerciseId = typeof item.payload?.exerciseId === "string" ? item.payload.exerciseId as ExerciseId : item.exerciseId;
  return {
    stepIndex: typeof item.payload?.stepIndex === "number" ? item.payload.stepIndex : previous.stepIndex,
    exerciseIndex: typeof item.payload?.exerciseIndex === "number" ? item.payload.exerciseIndex : previous.exerciseIndex,
    exerciseId,
    stableExerciseId: typeof item.payload?.stableExerciseId === "string" ? item.payload.stableExerciseId : exerciseId,
    exerciseName: typeof item.payload?.exerciseName === "string" ? item.payload.exerciseName : displayExerciseName(exerciseId),
    section: typeof item.payload?.section === "string" ? item.payload.section : previous.section,
    analyzerSupport: item.payload?.analyzerSupport === "timer_only" || item.payload?.analyzerSupport === "substituted" ? item.payload.analyzerSupport : "supported",
    originalName: typeof item.payload?.originalName === "string" ? item.payload.originalName : undefined,
    substitutionReason: typeof item.payload?.substitutionReason === "string" ? item.payload.substitutionReason : undefined,
    planVersion: typeof item.payload?.planVersion === "string" ? item.payload.planVersion : previous.planVersion,
    dayId: typeof item.payload?.dayId === "string" ? item.payload.dayId : previous.dayId,
    weekNumber: typeof item.payload?.weekNumber === "number" ? item.payload.weekNumber : previous.weekNumber,
    dayNumber: typeof item.payload?.dayNumber === "number" ? item.payload.dayNumber : previous.dayNumber,
    workoutTitle: typeof item.payload?.workoutTitle === "string" ? item.payload.workoutTitle : previous.workoutTitle,
    workoutFocus: typeof item.payload?.workoutFocus === "string" ? item.payload.workoutFocus : previous.workoutFocus,
    setNumber: typeof item.payload?.setNumber === "number" ? item.payload.setNumber : previous.setNumber,
    totalSets: typeof item.payload?.totalSets === "number" ? item.payload.totalSets : previous.totalSets,
    targetReps: typeof item.payload?.targetReps === "number" ? item.payload.targetReps : previous.targetReps,
    durationSec: typeof item.payload?.durationSec === "number" ? item.payload.durationSec : previous.durationSec,
    restSec: typeof item.payload?.restSec === "number" ? item.payload.restSec : previous.restSec,
    cleanReps: 0,
    partialReps: 0,
    averageFormScore: 100,
    faults: emptyFaultCounts(),
    reps: [],
    restExtensions: 0,
    restSkipped: false,
    regressed: false,
    completed: false
  };
}

function upsertSetResult(results: SetSummary[], set: SetSummary) {
  const existingIndex = results.findIndex((item) => item.stepIndex === set.stepIndex);
  const snapshot = {
    ...set,
    faults: { ...set.faults },
    reps: [...set.reps]
  };
  if (existingIndex < 0) return [...results, snapshot];
  return results.map((item, index) => index === existingIndex ? snapshot : item);
}

function exerciseResultsFromSets(setResults: SetSummary[]): ExerciseSummary[] {
  const groups = new Map<number, ExerciseSummary>();
  for (const set of setResults) {
    const existing = groups.get(set.exerciseIndex);
    if (existing) {
      existing.completedSets = set.completed ? existing.completedSets + 1 : existing.completedSets;
      existing.sets.push(set);
      continue;
    }
    groups.set(set.exerciseIndex, {
      exerciseIndex: set.exerciseIndex,
      exerciseId: set.exerciseId,
      name: set.exerciseName,
      section: set.section,
      totalSets: set.totalSets,
      completedSets: set.completed ? 1 : 0,
      sets: [set]
    });
  }
  return [...groups.values()].sort((a, b) => a.exerciseIndex - b.exerciseIndex);
}

function decisionSetList(currentSet: SetSummary, setResults: SetSummary[]) {
  if (currentSet.reps.length || currentSet.completed || currentSet.restExtensions || Object.values(currentSet.faults).some(Boolean)) {
    return upsertSetResult(setResults, currentSet);
  }
  return setResults;
}

function averageScore(reps: RepRecord[], fallback: number) {
  if (!reps.length) return Math.round(fallback);
  return Math.round(reps.reduce((sum, rep) => sum + rep.formScore, 0) / reps.length);
}

function readinessAdjustment(sets: SetSummary[], safetyStop: boolean, completed: boolean) {
  if (safetyStop) return -10;
  if (!sets.length) return 0;
  const averageForm = averageSetForm(sets);
  const partials = sets.reduce((sum, set) => sum + set.partialReps, 0);
  const visibilityFaults = sets.reduce((sum, set) => sum + set.faults.low_visibility, 0);
  const targetSetsMet = sets.filter((set) => set.targetReps ? set.cleanReps >= set.targetReps : set.completed).length;
  if (visibilityFaults >= 2) return -4;
  if (partials >= 3 || averageForm < 78) return -5;
  if (averageForm < 84) return -2;
  if (completed && averageForm >= 92 && targetSetsMet === sets.length && partials <= 1) return 3;
  return 0;
}

function nextPlanAction(sets: SetSummary[], safetyStop: boolean, safetyStopReason: string | undefined, completed: boolean) {
  if (safetyStop) {
    const reason = safetyStopReason ? safetyStopReason.replace(/_/g, " ") : "a safety concern";
    return `Stop progression after ${reason}. Rest now and seek professional guidance if symptoms persist or feel severe.`;
  }
  if (!sets.length) return "Complete the first tracked live session before changing progression.";

  const totals = sets.reduce((acc, set) => {
    acc.clean += set.cleanReps;
    acc.partial += set.partialReps;
    acc.visibility += set.faults.low_visibility;
    acc.restExtensions += set.restExtensions;
    acc.hips += set.faults.hips_sagging;
    acc.squatFaults += set.faults.knees_caving + set.faults.torso_folding;
    return acc;
  }, { clean: 0, partial: 0, visibility: 0, restExtensions: 0, hips: 0, squatFaults: 0 });
  const averageForm = averageSetForm(sets);
  const allTargetsMet = sets.every((set) => set.targetReps ? set.cleanReps >= set.targetReps : set.completed);

  if (totals.visibility >= 2) return "Ask for camera repositioning before the next workout starts.";
  if (totals.partial >= 3 || totals.partial > totals.clean * 0.35) return "Repeat this exercise level and reduce targets or regress variations until range is consistent.";
  if (totals.restExtensions > 0 || averageForm < 78) return "Extend rest and regress the hardest exercise until form returns above the safe threshold.";
  if (totals.hips > 2) return "Add extra core activation before push-ups and keep the same incline level.";
  if (totals.squatFaults > 2) return "Repeat the squat level and prioritize slower tempo with knee and torso control.";
  if (allTargetsMet && averageForm >= 92) return "Allow a small progression next time, such as one added rep or a slightly harder variation.";
  return "Keep the current progression until two clean sessions are logged.";
}

function averageSetForm(sets: SetSummary[]) {
  if (!sets.length) return 100;
  return Math.round(sets.reduce((sum, set) => sum + set.averageFormScore, 0) / sets.length);
}

function repFaultsFromEvent(item: CoachEvent, faults: Record<FormFaultCode, number>): FormFaultCode[] {
  const eventFault = typeof item.payload?.fault === "string" && item.payload.fault in faults ? [item.payload.fault as FormFaultCode] : [];
  if (eventFault.length) return eventFault;
  if (Array.isArray(item.payload?.faults)) {
    return item.payload.faults.filter((code): code is FormFaultCode => typeof code === "string" && code in faults);
  }
  return [];
}

function setPayload(set: SetSummary): CoachEvent["payload"] {
  return {
    stepIndex: set.stepIndex,
    exerciseIndex: set.exerciseIndex,
    exerciseId: set.exerciseId,
    stableExerciseId: set.stableExerciseId,
    exerciseName: set.exerciseName,
    section: set.section,
    analyzerSupport: set.analyzerSupport,
    originalName: set.originalName ?? "",
    substitutionReason: set.substitutionReason ?? "",
    planVersion: set.planVersion ?? "",
    dayId: set.dayId ?? "",
    weekNumber: set.weekNumber ?? 0,
    dayNumber: set.dayNumber ?? 0,
    workoutTitle: set.workoutTitle ?? "",
    workoutFocus: set.workoutFocus ?? "",
    setNumber: set.setNumber,
    totalSets: set.totalSets,
    targetReps: set.targetReps,
    durationSec: set.durationSec,
    restSec: set.restSec
  };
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

function displayExerciseName(id: ExerciseId) {
  const labels: Record<ExerciseId, string> = {
    "incline-push-up": "Incline push-up",
    "bodyweight-squat": "Bodyweight squat",
    plank: "Plank"
  };
  return labels[id];
}

function labelFault(code: FormFaultCode) {
  const labels: Record<FormFaultCode, string> = {
    low_visibility: "camera visibility",
    partial_depth: "range of motion",
    hips_sagging: "hips dropping",
    neck_not_neutral: "neck position",
    elbows_flared: "elbow angle",
    knees_caving: "knee tracking",
    torso_folding: "torso position",
    unstable_tempo: "tempo control"
  };
  return labels[code];
}
