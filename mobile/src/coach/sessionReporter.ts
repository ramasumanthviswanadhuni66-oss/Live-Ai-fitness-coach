import type { CoachEvent, ExerciseId, FormFaultCode, RepRecord, SessionReport, SetSummary } from "./types";

export function createSessionReport(sessionId: string, startedAt: string, exerciseId: ExerciseId = "incline-push-up", targetReps = 12): SessionReport {
  return {
    sessionId,
    startedAt,
    updatedAt: startedAt,
    currentSet: {
      exerciseId,
      targetReps,
      cleanReps: 0,
      partialReps: 0,
      averageFormScore: 100,
      faults: emptyFaultCounts(),
      reps: []
    },
    events: [
      {
        id: `${Date.now()}-session-started`,
        timestampMs: Date.now(),
        type: "session_started",
        exerciseId,
        message: "Session started. Camera calibration and deterministic form scoring are active."
      }
    ],
    readinessAdjustment: 0,
    nextPlanAction: "Continue planned incline push-up strength block.",
    safetyStop: false
  };
}

export function recordEvents(report: SessionReport, events: CoachEvent[], formScore: number): SessionReport {
  if (!events.length) {
    const currentSet = {
      ...report.currentSet,
      averageFormScore: averageScore(report.currentSet.reps, formScore)
    };
    return {
      ...report,
      updatedAt: new Date().toISOString(),
      currentSet,
      readinessAdjustment: readinessAdjustment(currentSet, report.safetyStop),
      nextPlanAction: nextPlanAction(currentSet, report.safetyStop, report.safetyStopReason)
    };
  }

  const reps = [...report.currentSet.reps];
  const faults = { ...report.currentSet.faults };
  let cleanReps = report.currentSet.cleanReps;
  let partialReps = report.currentSet.partialReps;
  let safetyStop = report.safetyStop;
  let safetyStopReason = report.safetyStopReason;

  for (const item of events) {
    const faultCode = typeof item.payload?.fault === "string" ? (item.payload.fault as FormFaultCode) : null;
    if (faultCode && faultCode in faults) faults[faultCode] += 1;

    if (item.type === "safety_stop") {
      safetyStop = true;
      safetyStopReason = typeof item.payload?.reason === "string" ? item.payload.reason : "safety_stop";
    }

    if (item.type === "rest_recommended" && item.payload?.extended === true) {
      const unstableTempo = "unstable_tempo" satisfies FormFaultCode;
      faults[unstableTempo] += 1;
    }

    if (item.type === "rep_completed" || item.type === "partial_rep") {
      const repNumber = typeof item.payload?.repCount === "number" ? item.payload.repCount : reps.length + 1;
      const clean = item.type === "rep_completed" && item.payload?.clean !== false;
      const repFaults = repFaultsFromEvent(item, faults);
      const rep: RepRecord = {
        repNumber,
        clean,
        formScore: typeof item.payload?.formScore === "number" ? item.payload.formScore : formScore,
        tempoMs: typeof item.payload?.tempoMs === "number" && item.payload.tempoMs > 0 ? item.payload.tempoMs : undefined,
        faults: repFaults,
        timestampMs: item.timestampMs
      };
      reps.push(rep);
      cleanReps += clean ? 1 : 0;
      partialReps += clean ? 0 : 1;
    }
  }

  const currentSet: SetSummary = {
    ...report.currentSet,
    cleanReps,
    partialReps,
    averageFormScore: averageScore(reps, formScore),
    faults,
    reps
  };

  return {
    ...report,
    updatedAt: new Date().toISOString(),
    currentSet,
    events: [...report.events, ...events].slice(-160),
    readinessAdjustment: readinessAdjustment(currentSet, safetyStop),
    nextPlanAction: nextPlanAction(currentSet, safetyStop, safetyStopReason),
    safetyStop,
    safetyStopReason
  };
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

function averageScore(reps: RepRecord[], fallback: number) {
  if (!reps.length) return Math.round(fallback);
  return Math.round(reps.reduce((sum, rep) => sum + rep.formScore, 0) / reps.length);
}

function readinessAdjustment(set: SetSummary, safetyStop: boolean) {
  if (safetyStop) return -10;
  if (set.faults.low_visibility >= 2) return -4;
  if (set.partialReps >= 3 || set.averageFormScore < 78) return -5;
  if (set.averageFormScore < 84) return -2;
  if (set.averageFormScore >= 92 && set.cleanReps >= set.targetReps && set.partialReps <= 1) return 3;
  return 0;
}

function nextPlanAction(set: SetSummary, safetyStop: boolean, safetyStopReason?: string) {
  if (safetyStop) {
    const reason = safetyStopReason ? safetyStopReason.replace(/_/g, " ") : "a safety concern";
    return `Stop progression after ${reason}. Rest now and seek professional guidance if symptoms persist or feel severe.`;
  }
  if (set.faults.low_visibility >= 2) return "Ask for camera repositioning before the next workout starts.";
  if (set.partialReps >= 3 || set.partialReps > set.cleanReps * 0.35) return "Repeat this exercise level and reduce the target or regress the variation until range is consistent.";
  if (set.averageFormScore >= 92 && set.cleanReps >= set.targetReps) return "Allow a small progression next time, such as one added rep or a slightly lower incline.";
  if (set.averageFormScore < 78) return "Regress the exercise and keep extra rest until form returns above the safe threshold.";
  if (set.faults.hips_sagging > 2) return "Add extra core activation before push-ups and keep the same incline level.";
  if (set.faults.knees_caving > 2 || set.faults.torso_folding > 2) return "Repeat the squat level and prioritize slower tempo with knee and torso control.";
  return "Keep the current progression until two clean sessions are logged.";
}

function repFaultsFromEvent(item: CoachEvent, faults: Record<FormFaultCode, number>): FormFaultCode[] {
  const eventFault = typeof item.payload?.fault === "string" && item.payload.fault in faults ? [item.payload.fault as FormFaultCode] : [];
  if (eventFault.length) return eventFault;
  if (Array.isArray(item.payload?.faults)) {
    return item.payload.faults.filter((code): code is FormFaultCode => typeof code === "string" && code in faults);
  }
  return [];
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
