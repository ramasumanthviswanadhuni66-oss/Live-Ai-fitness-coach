import { angleDegrees, averageAngles, averageConfidence, clamp, distance, landmark } from "./math";
import type {
  CoachEvent,
  ExerciseAnalyzerState,
  ExerciseId,
  FormFault,
  FormFaultCode,
  MovementPhase,
  PoseAnalysisResult,
  PoseFrame,
  PoseLandmark,
  PoseLandmarkName
} from "./types";

const PUSHUP_POINTS: PoseLandmarkName[] = [
  "nose",
  "left_shoulder",
  "right_shoulder",
  "left_elbow",
  "right_elbow",
  "left_wrist",
  "right_wrist",
  "left_hip",
  "right_hip",
  "left_ankle",
  "right_ankle"
];

const SQUAT_POINTS: PoseLandmarkName[] = [
  "left_shoulder",
  "right_shoulder",
  "left_hip",
  "right_hip",
  "left_knee",
  "right_knee",
  "left_ankle",
  "right_ankle"
];

const PUSHUP_TOP_ANGLE = 154;
const PUSHUP_BOTTOM_ANGLE = 116;
const PUSHUP_PARTIAL_ANGLE = 142;
const SQUAT_TOP_ANGLE = 158;
const SQUAT_BOTTOM_ANGLE = 108;
const SQUAT_PARTIAL_ANGLE = 142;
const SAFE_FORM_SCORE = 72;

export function createInitialExerciseState(exerciseId: ExerciseId): ExerciseAnalyzerState {
  return {
    exerciseId,
    phase: exerciseId === "plank" ? "hold" : "calibrating",
    repCount: 0,
    cleanRepCount: 0,
    partialRepCount: 0,
    formScore: 100,
    currentFaults: [],
    bottomReachedThisRep: false,
    minPrimaryAngle: 180,
    lastPrimaryAngle: null,
    lastTimestampMs: null,
    lastRepAtMs: null,
    tempoMs: [],
    consecutivePartialReps: 0,
    consecutiveFaultFrames: 0,
    formScoreHistory: [],
    fatigueDetected: false,
    restRecommended: false
  };
}

export function analyzePoseFrame(previous: ExerciseAnalyzerState, frame: PoseFrame): PoseAnalysisResult {
  if (previous.exerciseId === "bodyweight-squat") return analyzeSquat(previous, frame);
  if (previous.exerciseId === "plank") return analyzePlank(previous, frame);
  return analyzePushUp(previous, frame);
}

function event(
  type: CoachEvent["type"],
  exerciseId: ExerciseId,
  timestampMs: number,
  message: string,
  payload?: CoachEvent["payload"]
): CoachEvent {
  const payloadText = payload ? JSON.stringify(payload) : "";
  return {
    id: `${timestampMs}-${exerciseId}-${type}-${stableHash(`${message}:${payloadText}`)}`,
    timestampMs,
    type,
    message,
    exerciseId,
    payload
  };
}

function stableHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash).toString(36);
}

function fault(code: FormFaultCode, severity: FormFault["severity"], penalty: number, label: string, cue: string): FormFault {
  return { code, severity, penalty, label, cue };
}

function addFault(faults: FormFault[], next: FormFault) {
  if (!faults.some((item) => item.code === next.code)) faults.push(next);
}

function scoreFromFaults(faults: FormFault[], confidence: number) {
  const uniquePenalty = faults.reduce((sum, item) => sum + item.penalty, 0);
  const visibilityPenalty = confidence < 0.8 ? Math.round((0.8 - confidence) * 38) : 0;
  return clamp(Math.round(100 - uniquePenalty - visibilityPenalty), 0, 100);
}

function phaseByAngle(
  current: MovementPhase,
  angle: number,
  previousAngle: number | null,
  topThreshold: number,
  bottomThreshold: number
): MovementPhase {
  if (!Number.isFinite(angle) || angle <= 0) return current;
  if (angle >= topThreshold) return "top";
  if (angle <= bottomThreshold) return "bottom";
  if (previousAngle === null || previousAngle <= 0) return current === "calibrating" ? "lowering" : current;
  if (angle < previousAngle - 2) return "lowering";
  if (angle > previousAngle + 2) return "rising";
  return current === "calibrating" ? "lowering" : current;
}

function isReturnedToTop(previousPhase: MovementPhase, nextPhase: MovementPhase) {
  return nextPhase === "top" && previousPhase !== "top" && previousPhase !== "calibrating";
}

function cycleWasAttempted(minAngle: number, partialThreshold: number) {
  return Number.isFinite(minAngle) && minAngle <= partialThreshold;
}

function historyWith(history: number[], score: number) {
  return [...history.slice(-5), score];
}

function detectFallingScore(history: number[]) {
  if (history.length < 4) return false;
  const first = history[0];
  const latest = history[history.length - 1];
  return first - latest >= 12 && latest < 85;
}

function detectUnstableTempo(tempos: number[]) {
  if (tempos.length < 3) return false;
  const latest = tempos[tempos.length - 1];
  const previous = tempos.slice(0, -1);
  const average = previous.reduce((sum, value) => sum + value, 0) / previous.length;
  return latest > average * 1.4 || latest < average * 0.55;
}

function fatigueEvents(params: {
  exerciseId: ExerciseId;
  timestampMs: number;
  faults: FormFault[];
  formScore: number;
  tempos: number[];
  history: number[];
  consecutivePartialReps: number;
  consecutiveFaultFrames: number;
  previousFatigueDetected: boolean;
  previousRestRecommended: boolean;
}) {
  const signs: string[] = [];
  if (params.faults.some((item) => item.code === "unstable_tempo") || detectUnstableTempo(params.tempos)) signs.push("unstable_tempo");
  if (params.consecutivePartialReps >= 2) signs.push("repeated_partial_reps");
  if (detectFallingScore(params.history)) signs.push("falling_form_score");
  if (params.consecutiveFaultFrames >= 3) signs.push("repeated_warnings");

  const detected = signs.length > 0;
  const restRecommended = detected && (params.consecutivePartialReps >= 2 || params.consecutiveFaultFrames >= 3 || params.formScore < 82 || signs.includes("unstable_tempo"));
  const events: CoachEvent[] = [];

  if (detected && !params.previousFatigueDetected) {
    events.push(event("fatigue_detected", params.exerciseId, params.timestampMs, "Fatigue pattern detected from movement quality.", { signs }));
  }

  if (restRecommended && (!params.previousRestRecommended || params.formScore < SAFE_FORM_SCORE)) {
    events.push(
      event("rest_recommended", params.exerciseId, params.timestampMs, params.formScore < SAFE_FORM_SCORE ? "Form dropped below the safe threshold. Extend rest before continuing." : "Rest is recommended before movement quality drops further.", {
        signs,
        extended: params.formScore < SAFE_FORM_SCORE,
        formScore: params.formScore
      })
    );
  }

  return { events, detected, restRecommended };
}

function warningFaults(faults: FormFault[]) {
  return faults.filter((item) => item.severity !== "info" && item.code !== "partial_depth");
}

function analyzePushUp(previous: ExerciseAnalyzerState, frame: PoseFrame): PoseAnalysisResult {
  const confidence = averageConfidence(frame, PUSHUP_POINTS);
  const leftElbow = angleDegrees(landmark(frame, "left_shoulder"), landmark(frame, "left_elbow"), landmark(frame, "left_wrist"));
  const rightElbow = angleDegrees(landmark(frame, "right_shoulder"), landmark(frame, "right_elbow"), landmark(frame, "right_wrist"));
  const primaryAngle = averageAngles([leftElbow, rightElbow]);
  const leftBody = angleDegrees(landmark(frame, "left_shoulder"), landmark(frame, "left_hip"), landmark(frame, "left_ankle"));
  const rightBody = angleDegrees(landmark(frame, "right_shoulder"), landmark(frame, "right_hip"), landmark(frame, "right_ankle"));
  const bodyLineAngle = averageAngles([leftBody, rightBody]);
  const shoulderWidth = distance(landmark(frame, "left_shoulder"), landmark(frame, "right_shoulder"));
  const wristWidth = distance(landmark(frame, "left_wrist"), landmark(frame, "right_wrist"));
  const handWidthRatio = shoulderWidth ? wristWidth / shoulderWidth : 1;

  const faults: FormFault[] = [];
  if (confidence < 0.55) addFault(faults, fault("low_visibility", "critical", 22, "Body not fully visible", "Step back until your head, hands, hips, and ankles are visible."));
  if (bodyLineAngle && bodyLineAngle < 158) addFault(faults, fault("hips_sagging", "warning", 12, "Hips dropping", "Brace your core and lift your hips into one long line."));
  if (handWidthRatio > 2.55) addFault(faults, fault("elbows_flared", "warning", 8, "Hands too wide", "Bring your hands slightly closer and keep elbows around 45 degrees."));

  const nextPhase = phaseByAngle(previous.phase, primaryAngle, previous.lastPrimaryAngle, PUSHUP_TOP_ANGLE, PUSHUP_BOTTOM_ANGLE);
  const attemptedMinAngle = nextPhase === "top" ? previous.minPrimaryAngle : Math.min(previous.minPrimaryAngle, primaryAngle || 180);
  const returnedToTop = isReturnedToTop(previous.phase, nextPhase);
  const events: CoachEvent[] = [];
  let cleanRepCount = previous.cleanRepCount;
  let partialRepCount = previous.partialRepCount;
  let repCount = previous.repCount;
  let bottomReachedThisRep = previous.bottomReachedThisRep || nextPhase === "bottom";
  let lastRepAtMs = previous.lastRepAtMs;
  let tempoMs: number | undefined;
  let tempos = previous.tempoMs;
  let consecutivePartialReps = previous.consecutivePartialReps;

  if (nextPhase !== previous.phase) {
    events.push(event("phase_changed", previous.exerciseId, frame.timestampMs, `Movement phase changed to ${nextPhase}.`, { phase: nextPhase }));
  }

  if (returnedToTop && cycleWasAttempted(attemptedMinAngle, PUSHUP_PARTIAL_ANGLE)) {
    tempoMs = previous.lastRepAtMs ? frame.timestampMs - previous.lastRepAtMs : undefined;
    const deepEnough = bottomReachedThisRep || attemptedMinAngle <= PUSHUP_BOTTOM_ANGLE;
    if (!deepEnough) {
      addFault(faults, fault("partial_depth", "warning", 10, "Range was short", "Lower until your elbows bend past ninety degrees before pressing up."));
    }
    const formScore = scoreFromFaults(faults, confidence);
    const clean = deepEnough && formScore >= 80;
    repCount += 1;
    cleanRepCount += clean ? 1 : 0;
    partialRepCount += clean ? 0 : 1;
    consecutivePartialReps = clean ? 0 : consecutivePartialReps + 1;
    bottomReachedThisRep = false;
    lastRepAtMs = frame.timestampMs;
    tempos = tempoMs ? [...previous.tempoMs.slice(-5), tempoMs] : previous.tempoMs;
    events.push(
      event(clean ? "rep_completed" : "partial_rep", previous.exerciseId, frame.timestampMs, clean ? `Rep ${repCount}. Clean.` : `Rep ${repCount}. Counted as partial.`, {
        repCount,
        clean,
        formScore,
        tempoMs: tempoMs ?? 0,
        fault: clean ? "" : "partial_depth"
      })
    );
  }

  if (detectUnstableTempo(tempos)) {
    addFault(faults, fault("unstable_tempo", "info", 6, "Tempo unstable", "Take two steady breaths before the next rep."));
  }

  const formScore = scoreFromFaults(faults, confidence);
  const nonVisibilityWarnings = warningFaults(faults).filter((item) => item.code !== "low_visibility").length;
  const consecutiveFaultFrames = nonVisibilityWarnings ? previous.consecutiveFaultFrames + 1 : 0;
  const formScoreHistory = historyWith(previous.formScoreHistory, formScore);
  const fatigue = fatigueEvents({
    exerciseId: previous.exerciseId,
    timestampMs: frame.timestampMs,
    faults,
    formScore,
    tempos,
    history: formScoreHistory,
    consecutivePartialReps,
    consecutiveFaultFrames,
    previousFatigueDetected: previous.fatigueDetected,
    previousRestRecommended: previous.restRecommended
  });
  events.push(...fatigue.events);

  for (const item of warningFaults(faults)) {
    events.push(event("form_warning", previous.exerciseId, frame.timestampMs, item.cue, { fault: item.code, severity: item.severity }));
  }

  const state: ExerciseAnalyzerState = {
    ...previous,
    phase: nextPhase,
    repCount,
    cleanRepCount,
    partialRepCount,
    formScore,
    currentFaults: faults,
    bottomReachedThisRep,
    minPrimaryAngle: returnedToTop ? 180 : attemptedMinAngle,
    lastPrimaryAngle: primaryAngle,
    lastTimestampMs: frame.timestampMs,
    lastRepAtMs,
    tempoMs: tempos,
    consecutivePartialReps,
    consecutiveFaultFrames,
    formScoreHistory,
    fatigueDetected: fatigue.detected,
    restRecommended: fatigue.restRecommended
  };

  return {
    state,
    metrics: { primaryAngle, bodyLineAngle, confidence, tempoMs },
    events,
    cue: chooseCue(previous.exerciseId, faults, formScore, repCount)
  };
}

function analyzeSquat(previous: ExerciseAnalyzerState, frame: PoseFrame): PoseAnalysisResult {
  const confidence = averageConfidence(frame, SQUAT_POINTS);
  const leftKnee = angleDegrees(landmark(frame, "left_hip"), landmark(frame, "left_knee"), landmark(frame, "left_ankle"));
  const rightKnee = angleDegrees(landmark(frame, "right_hip"), landmark(frame, "right_knee"), landmark(frame, "right_ankle"));
  const primaryAngle = averageAngles([leftKnee, rightKnee]);
  const torso = angleDegrees(landmark(frame, "left_shoulder"), landmark(frame, "left_hip"), landmark(frame, "left_knee"));
  const nextPhase = phaseByAngle(previous.phase, primaryAngle, previous.lastPrimaryAngle, SQUAT_TOP_ANGLE, SQUAT_BOTTOM_ANGLE);
  const faults: FormFault[] = [];

  if (confidence < 0.55) addFault(faults, fault("low_visibility", "critical", 22, "Body not fully visible", "Step back so shoulders, hips, knees, and ankles stay in frame."));
  if (torso && torso < 72) addFault(faults, fault("torso_folding", "warning", 10, "Chest folding", "Keep your chest tall and sit the hips back."));
  if (kneesCaving(frame)) addFault(faults, fault("knees_caving", "warning", 10, "Knees caving", "Drive your knees out so they track over your toes."));

  const attemptedMinAngle = nextPhase === "top" ? previous.minPrimaryAngle : Math.min(previous.minPrimaryAngle, primaryAngle || 180);
  const returnedToTop = isReturnedToTop(previous.phase, nextPhase);
  const events: CoachEvent[] = nextPhase !== previous.phase ? [event("phase_changed", previous.exerciseId, frame.timestampMs, `Movement phase changed to ${nextPhase}.`, { phase: nextPhase })] : [];
  let cleanRepCount = previous.cleanRepCount;
  let partialRepCount = previous.partialRepCount;
  let repCount = previous.repCount;
  let bottomReachedThisRep = previous.bottomReachedThisRep || nextPhase === "bottom";
  let lastRepAtMs = previous.lastRepAtMs;
  let tempoMs: number | undefined;
  let tempos = previous.tempoMs;
  let consecutivePartialReps = previous.consecutivePartialReps;

  if (returnedToTop && cycleWasAttempted(attemptedMinAngle, SQUAT_PARTIAL_ANGLE)) {
    tempoMs = previous.lastRepAtMs ? frame.timestampMs - previous.lastRepAtMs : undefined;
    const deepEnough = bottomReachedThisRep || attemptedMinAngle <= SQUAT_BOTTOM_ANGLE;
    if (!deepEnough) {
      addFault(faults, fault("partial_depth", "warning", 10, "Squat depth was short", "Sit lower with control before standing tall."));
    }
    const formScore = scoreFromFaults(faults, confidence);
    const clean = deepEnough && formScore >= 80;
    repCount += 1;
    cleanRepCount += clean ? 1 : 0;
    partialRepCount += clean ? 0 : 1;
    consecutivePartialReps = clean ? 0 : consecutivePartialReps + 1;
    bottomReachedThisRep = false;
    lastRepAtMs = frame.timestampMs;
    tempos = tempoMs ? [...previous.tempoMs.slice(-5), tempoMs] : previous.tempoMs;
    events.push(
      event(clean ? "rep_completed" : "partial_rep", previous.exerciseId, frame.timestampMs, clean ? `Squat ${repCount}. Clean.` : `Squat ${repCount}. Depth was short.`, {
        repCount,
        clean,
        formScore,
        tempoMs: tempoMs ?? 0,
        fault: clean ? "" : "partial_depth"
      })
    );
  }

  if (detectUnstableTempo(tempos)) {
    addFault(faults, fault("unstable_tempo", "info", 6, "Tempo unstable", "Take two steady breaths before the next rep."));
  }

  const formScore = scoreFromFaults(faults, confidence);
  const nonVisibilityWarnings = warningFaults(faults).filter((item) => item.code !== "low_visibility").length;
  const consecutiveFaultFrames = nonVisibilityWarnings ? previous.consecutiveFaultFrames + 1 : 0;
  const formScoreHistory = historyWith(previous.formScoreHistory, formScore);
  const fatigue = fatigueEvents({
    exerciseId: previous.exerciseId,
    timestampMs: frame.timestampMs,
    faults,
    formScore,
    tempos,
    history: formScoreHistory,
    consecutivePartialReps,
    consecutiveFaultFrames,
    previousFatigueDetected: previous.fatigueDetected,
    previousRestRecommended: previous.restRecommended
  });
  events.push(...fatigue.events);

  for (const item of warningFaults(faults)) {
    events.push(event("form_warning", previous.exerciseId, frame.timestampMs, item.cue, { fault: item.code, severity: item.severity }));
  }

  return {
    state: {
      ...previous,
      phase: nextPhase,
      repCount,
      cleanRepCount,
      partialRepCount,
      formScore,
      currentFaults: faults,
      bottomReachedThisRep,
      minPrimaryAngle: returnedToTop ? 180 : attemptedMinAngle,
      lastPrimaryAngle: primaryAngle,
      lastTimestampMs: frame.timestampMs,
      lastRepAtMs,
      tempoMs: tempos,
      consecutivePartialReps,
      consecutiveFaultFrames,
      formScoreHistory,
      fatigueDetected: fatigue.detected,
      restRecommended: fatigue.restRecommended
    },
    metrics: { primaryAngle, bodyLineAngle: torso, confidence, tempoMs },
    events,
    cue: chooseCue(previous.exerciseId, faults, formScore, repCount)
  };
}

function analyzePlank(previous: ExerciseAnalyzerState, frame: PoseFrame): PoseAnalysisResult {
  const confidence = averageConfidence(frame, PUSHUP_POINTS);
  const bodyLineAngle = averageAngles([
    angleDegrees(landmark(frame, "left_shoulder"), landmark(frame, "left_hip"), landmark(frame, "left_ankle")),
    angleDegrees(landmark(frame, "right_shoulder"), landmark(frame, "right_hip"), landmark(frame, "right_ankle"))
  ]);
  const faults: FormFault[] = [];
  if (confidence < 0.55) addFault(faults, fault("low_visibility", "critical", 22, "Body not fully visible", "Move the camera until your full plank line is visible."));
  if (bodyLineAngle < 158) addFault(faults, fault("hips_sagging", "warning", 12, "Hips dropping", "Squeeze glutes and pull ribs down."));

  const formScore = scoreFromFaults(faults, confidence);
  const consecutiveFaultFrames = warningFaults(faults).filter((item) => item.code !== "low_visibility").length ? previous.consecutiveFaultFrames + 1 : 0;
  const formScoreHistory = historyWith(previous.formScoreHistory, formScore);
  const fatigue = fatigueEvents({
    exerciseId: previous.exerciseId,
    timestampMs: frame.timestampMs,
    faults,
    formScore,
    tempos: previous.tempoMs,
    history: formScoreHistory,
    consecutivePartialReps: previous.consecutivePartialReps,
    consecutiveFaultFrames,
    previousFatigueDetected: previous.fatigueDetected,
    previousRestRecommended: previous.restRecommended
  });

  const events = [
    ...fatigue.events,
    ...warningFaults(faults).map((item) => event("form_warning", previous.exerciseId, frame.timestampMs, item.cue, { fault: item.code, severity: item.severity }))
  ];

  return {
    state: {
      ...previous,
      phase: "hold",
      formScore,
      currentFaults: faults,
      lastTimestampMs: frame.timestampMs,
      consecutiveFaultFrames,
      formScoreHistory,
      fatigueDetected: fatigue.detected,
      restRecommended: fatigue.restRecommended
    },
    metrics: { primaryAngle: bodyLineAngle, bodyLineAngle, confidence },
    events,
    cue: chooseCue(previous.exerciseId, faults, formScore, previous.repCount)
  };
}

function kneesCaving(frame: PoseFrame) {
  const leftHip = landmark(frame, "left_hip");
  const leftKnee = landmark(frame, "left_knee");
  const leftAnkle = landmark(frame, "left_ankle");
  const rightHip = landmark(frame, "right_hip");
  const rightKnee = landmark(frame, "right_knee");
  const rightAnkle = landmark(frame, "right_ankle");
  const leftCave = Boolean(
    leftHip &&
    leftKnee &&
    leftAnkle &&
    isPointVisible(leftHip) &&
    isPointVisible(leftKnee) &&
    isPointVisible(leftAnkle) &&
    leftKnee.x > Math.max(leftHip.x, leftAnkle.x) + 0.035
  );
  const rightCave = Boolean(
    rightHip &&
    rightKnee &&
    rightAnkle &&
    isPointVisible(rightHip) &&
    isPointVisible(rightKnee) &&
    isPointVisible(rightAnkle) &&
    rightKnee.x < Math.min(rightHip.x, rightAnkle.x) - 0.035
  );
  return leftCave || rightCave;
}

function isPointVisible(point: PoseLandmark | undefined) {
  if (!point) return false;
  return (point.visibility ?? point.score ?? 1) >= 0.55;
}

function chooseCue(exerciseId: ExerciseId, faults: FormFault[], formScore: number, repCount: number) {
  const priorityFault = faults.find((item) => item.severity === "critical") ?? faults.find((item) => item.severity === "warning");
  if (priorityFault) return priorityFault.cue;
  if (exerciseId === "bodyweight-squat") return formScore > 90 ? `Clean squat. Rep ${repCount}. Stay tall through the chest.` : "Control the descent and keep knees tracking over toes.";
  if (exerciseId === "plank") return formScore > 90 ? "Strong plank line. Breathe slowly through the hold." : "Reset the ribs and glutes before the line breaks.";
  return formScore > 90 ? `Rep ${repCount}. Good line. Press the floor away.` : "Lower one inch deeper and keep your neck neutral.";
}
