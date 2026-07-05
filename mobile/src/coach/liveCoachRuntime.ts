import { analyzePoseFrame, createInitialExerciseState } from "./exerciseAnalyzers";
import { buildCoachBrainContext, createAiCoachEvent, fallbackCueForEvent } from "./coachBrain";
import { recordEvents, createSessionReport } from "./sessionReporter";
import type {
  AiCoachEvent,
  AiCoachEventType,
  CoachEvent,
  ExerciseAnalyzerState,
  FatigueSignal,
  LiveCoachExercisePlan,
  LiveCoachFatigueState,
  LiveCoachSafetyReason,
  LiveCoachSafetyState,
  LiveCoachSessionPhase,
  LiveCoachState,
  LiveCoachVisibility,
  PoseAnalysisResult,
  PoseFrame,
  PoseLandmark,
  PoseLandmarkName
} from "./types";

const DEFAULT_EXERCISE: LiveCoachExercisePlan = {
  id: "incline-push-up",
  name: "Incline push-up",
  section: "Strength training",
  targetReps: 10,
  durationSec: 35,
  restSec: 30,
  setNumber: 1,
  totalSets: 3,
  roundNumber: 1,
  totalRounds: 1,
  coachingFocus: ["shoulder, hip, and ankle alignment", "controlled depth", "steady breathing"]
};

const VISIBILITY_POINTS: Array<[string, PoseLandmarkName[]]> = [
  ["Head", ["nose"]],
  ["Shoulders", ["left_shoulder", "right_shoulder"]],
  ["Hips", ["left_hip", "right_hip"]],
  ["Knees", ["left_knee", "right_knee"]],
  ["Feet", ["left_ankle", "right_ankle"]]
];

const COACH_EVENT_COOLDOWN_MS: Partial<Record<AiCoachEventType, number>> = {
  camera_permission_needed: 12000,
  full_body_not_visible: 8500,
  full_body_visible: 12000,
  ready_prompt: 20000,
  rep_completed: 1800,
  bad_form_detected: 5200,
  fatigue_detected: 12000,
  rest_recommended: 12000,
  tempo_too_fast: 9000,
  halfway_complete: 20000,
  rest_started: 15000,
  session_completed: 15000
};

const FATIGUE_SIGNALS: FatigueSignal[] = ["unstable_tempo", "repeated_partial_reps", "falling_form_score", "repeated_warnings"];
const SAFE_FORM_SCORE = 72;

export function createInitialLiveCoachState(): LiveCoachState {
  const startedAt = new Date().toISOString();
  const visibility = createInitialVisibility();
  const analyzer = createInitialExerciseState(DEFAULT_EXERCISE.id);
  const greeting = createAiCoachEvent("session_opened", "Live coach session opened.", "normal", Date.now());
  const baseState: LiveCoachState = {
    frameIndex: 0,
    exerciseId: DEFAULT_EXERCISE.id,
    secondsLeft: DEFAULT_EXERCISE.durationSec,
    analyzer,
    report: createSessionReport(`session-${Date.now()}`, startedAt, DEFAULT_EXERCISE.id, DEFAULT_EXERCISE.targetReps),
    lastCue: "Welcome back. I will check your camera view before any reps start.",
    avatarState: "idle",
    sessionPhase: "greeting",
    userConfirmedReady: false,
    visibility,
    activeExercise: DEFAULT_EXERCISE,
    coachBrain: {
      pendingCue: null,
      lastEventByType: {},
      lastSpokenText: "",
      aiMode: "fallback"
    },
    fatigue: createInitialFatigueState(),
    safety: createInitialSafetyState()
  };

  return emitCoachEvent(baseState, greeting);
}

export function openLiveCoachSession(current: LiveCoachState): LiveCoachState {
  const next: LiveCoachState = {
    ...current,
    secondsLeft: current.activeExercise.durationSec,
    sessionPhase: current.visibility.cameraPermissionGranted ? "full_body_check" : "camera_setup",
    userConfirmedReady: false,
    avatarState: "idle",
    analyzer: resetAnalyzerCycle(current.analyzer),
    fatigue: createInitialFatigueState()
  };
  return emitCoachEvent(
    next,
    createAiCoachEvent("session_opened", "Live coach session opened.", "normal", Date.now())
  );
}

export function updateLiveCoachCameraPermission(current: LiveCoachState, granted: boolean): LiveCoachState {
  const visibility: LiveCoachVisibility = {
    ...current.visibility,
    cameraPermissionGranted: granted,
    cameraActive: granted,
    userVisible: granted ? current.visibility.userVisible : false,
    fullBodyVisible: granted ? current.visibility.fullBodyVisible : false,
    trackingActive: granted ? current.visibility.trackingActive : false,
    confidence: granted ? current.visibility.confidence : 0,
    missingParts: granted ? current.visibility.missingParts : ["Camera", "Head", "Shoulders", "Hips", "Knees", "Feet"]
  };
  const next: LiveCoachState = {
    ...current,
    visibility,
    userConfirmedReady: granted ? current.userConfirmedReady : false,
    sessionPhase: current.safety.stopActive ? "safety_stop" : granted ? "full_body_check" : "camera_setup",
    avatarState: "idle"
  };

  if (current.safety.stopActive) {
    return emitCoachEvent(
      next,
      createAiCoachEvent("safety_stop", current.safety.message, "critical", Date.now(), {
        reason: current.safety.reason ?? ""
      })
    );
  }

  if (!granted) {
    return emitCoachEvent(
      next,
      createAiCoachEvent("camera_permission_needed", "Camera permission is required before live coaching.", "high", Date.now())
    );
  }

  return emitCoachEvent(
    next,
    createAiCoachEvent("full_body_not_visible", "Camera is active, but full body tracking is not confirmed yet.", "normal", Date.now(), {
      missingParts: visibility.missingParts
    })
  );
}

export function confirmLiveCoachReady(current: LiveCoachState): LiveCoachState {
  if (current.safety.stopActive) {
    return emitCoachEvent(
      { ...current, sessionPhase: "safety_stop", userConfirmedReady: false },
      createAiCoachEvent("safety_stop", current.safety.message, "critical", Date.now(), {
        reason: current.safety.reason ?? ""
      })
    );
  }

  if (!current.visibility.cameraPermissionGranted || !current.visibility.cameraActive) {
    return emitCoachEvent(
      {
        ...current,
        sessionPhase: "camera_setup",
        userConfirmedReady: false
      },
      createAiCoachEvent("camera_permission_needed", "Camera permission is required before live coaching.", "high", Date.now())
    );
  }

  if (!canStartFromVisibility(current.visibility)) {
    return emitCoachEvent(
      {
        ...current,
        sessionPhase: "full_body_check",
        userConfirmedReady: false
      },
      createAiCoachEvent("full_body_not_visible", "User tried to start before full-body pose lock.", "high", Date.now(), {
        missingParts: current.visibility.missingParts
      })
    );
  }

  const next: LiveCoachState = {
    ...current,
    analyzer: resetAnalyzerCycle(current.analyzer),
    fatigue: createInitialFatigueState(),
    userConfirmedReady: true,
    sessionPhase: "exercise_active",
    secondsLeft: current.activeExercise.durationSec,
    avatarState: "demo"
  };

  return emitCoachEvent(
    next,
    createAiCoachEvent("exercise_started", "User confirmed readiness and the exercise started.", "normal", Date.now(), {
      exercise: current.activeExercise.name
    })
  );
}

export function reportLiveCoachSafetyConcern(current: LiveCoachState, reason: LiveCoachSafetyReason): LiveCoachState {
  const now = Date.now();
  const message = safetyMessage(reason);
  const safety: LiveCoachSafetyState = {
    stopActive: true,
    reason,
    message,
    stoppedAtMs: now,
    reportedBy: "user"
  };
  const truthEvent = createTruthEvent("safety_stop", current.exerciseId, now, message, { reason });
  const next: LiveCoachState = {
    ...current,
    safety,
    userConfirmedReady: false,
    sessionPhase: "safety_stop",
    avatarState: "correcting",
    analyzer: resetAnalyzerCycle(current.analyzer),
    report: recordEvents(current.report, [truthEvent], current.analyzer.formScore)
  };

  return emitCoachEvent(
    next,
    createAiCoachEvent("safety_stop", message, "critical", now, {
      reason
    })
  );
}

export function markLiveCoachCueHandled(current: LiveCoachState, cueId: string): LiveCoachState {
  if (current.coachBrain.pendingCue?.id !== cueId) return current;
  return {
    ...current,
    coachBrain: {
      ...current.coachBrain,
      lastSpokenText: current.coachBrain.pendingCue.fallbackText,
      pendingCue: null
    }
  };
}

export function advanceDemoLiveCoach(current: LiveCoachState): LiveCoachState {
  const nextFrameIndex = current.frameIndex + 1;
  const frame = createDemoPushUpFrame(nextFrameIndex, Date.now());
  return ingestCameraPoseFrame(current, frame);
}

export function ingestCameraPoseFrame(current: LiveCoachState, frame: PoseFrame): LiveCoachState {
  const rawAnalysis = analyzePoseFrame(current.analyzer, frame);
  const visibility = visibilityFromFrame(frame, rawAnalysis, current.visibility);
  const readinessLostDuringActive = current.sessionPhase === "exercise_active" && current.userConfirmedReady && !canStartFromVisibility(visibility);
  const canCount = current.sessionPhase === "exercise_active" && current.userConfirmedReady && canStartFromVisibility(visibility) && !current.safety.stopActive;
  const analysis: PoseAnalysisResult = canCount
    ? rawAnalysis
    : {
      ...rawAnalysis,
      state: freezeAnalyzerCounting(current.analyzer, rawAnalysis.state),
      events: []
    };
  const truthEvents: CoachEvent[] = canCount ? [...analysis.events] : [];

  let secondsLeft = canCount ? Math.max(0, current.secondsLeft - 3) : current.secondsLeft;
  let userConfirmedReady = current.userConfirmedReady;
  let analyzer = analysis.state;

  if (current.safety.stopActive) {
    const next: LiveCoachState = {
      ...current,
      frameIndex: current.frameIndex + 1,
      visibility,
      analyzer,
      userConfirmedReady: false,
      sessionPhase: "safety_stop",
      avatarState: "correcting"
    };
    return next;
  }

  if (readinessLostDuringActive) {
    userConfirmedReady = false;
    analyzer = resetAnalyzerCycle(analyzer);
    truthEvents.push(
      createTruthEvent("form_warning", current.exerciseId, frame.timestampMs, "Full body visibility was lost during the active exercise.", {
        fault: "low_visibility",
        severity: "critical",
        missingParts: visibility.missingParts
      })
    );
  }

  const fatigue = updateFatigueState(current.fatigue, analyzer, truthEvents, frame.timestampMs, canCount);
  const targetReached = canCount && analyzer.cleanRepCount >= current.activeExercise.targetReps;
  const timerEnded = canCount && secondsLeft <= 0;
  const restDue = targetReached || timerEnded;

  if (restDue) {
    secondsLeft = current.activeExercise.restSec;
    truthEvents.push(
      createTruthEvent("rest_started", current.exerciseId, frame.timestampMs, targetReached ? "Target reps met. Rest period started." : "Exercise timer ended. Rest period started.", {
        restSec: current.activeExercise.restSec,
        targetReached
      })
    );
  }

  const report = recordEvents(current.report, truthEvents, analyzer.formScore);
  const sessionPhase = nextPhaseFromTruth(current, visibility, userConfirmedReady, restDue);
  let next: LiveCoachState = {
    ...current,
    frameIndex: current.frameIndex + 1,
    secondsLeft,
    analyzer,
    report,
    visibility,
    fatigue,
    userConfirmedReady,
    sessionPhase,
    avatarState: avatarStateFromTruth(sessionPhase, truthEvents, userConfirmedReady)
  };

  const event = selectAiCoachEvent(current, next, truthEvents, readinessLostDuringActive);
  if (!event) return next;
  next = emitCoachEvent(next, event);
  return next;
}

function createInitialVisibility(): LiveCoachVisibility {
  return {
    cameraPermissionGranted: false,
    cameraActive: false,
    userVisible: false,
    fullBodyVisible: false,
    trackingActive: false,
    confidence: 0,
    missingParts: ["Camera", "Head", "Shoulders", "Hips", "Knees", "Feet"]
  };
}

function createInitialFatigueState(): LiveCoachFatigueState {
  return {
    detected: false,
    restRecommended: false,
    extendedRestRecommended: false,
    signs: [],
    warningStreak: 0,
    partialRepStreak: 0,
    formScoreHistory: [],
    lastDetectedAtMs: null,
    lastRestRecommendedAtMs: null
  };
}

function createInitialSafetyState(): LiveCoachSafetyState {
  return {
    stopActive: false,
    reason: null,
    message: "",
    stoppedAtMs: null,
    reportedBy: null
  };
}

function visibilityFromFrame(frame: PoseFrame, analysis: PoseAnalysisResult, previous: LiveCoachVisibility): LiveCoachVisibility {
  const missingParts = VISIBILITY_POINTS
    .filter(([, names]) => names.some((name) => {
      const point = frame.landmarks[name];
      const score = point?.visibility ?? point?.score ?? 0;
      return score < 0.55;
    }))
    .map(([label]) => label);
  const confidence = analysis.metrics.confidence;
  const lowVisibility = analysis.state.currentFaults.some((fault) => fault.code === "low_visibility");
  return {
    cameraPermissionGranted: previous.cameraPermissionGranted,
    cameraActive: previous.cameraActive,
    userVisible: confidence >= 0.35,
    fullBodyVisible: missingParts.length === 0 && confidence >= 0.55 && !lowVisibility,
    trackingActive: confidence >= 0.55,
    confidence,
    missingParts
  };
}

function canStartFromVisibility(visibility: LiveCoachVisibility) {
  return visibility.cameraPermissionGranted && visibility.cameraActive && visibility.fullBodyVisible && visibility.trackingActive;
}

function nextPhaseFromTruth(current: LiveCoachState, visibility: LiveCoachVisibility, userConfirmedReady: boolean, restDue: boolean): LiveCoachSessionPhase {
  if (current.safety.stopActive) return "safety_stop";
  if (!visibility.cameraPermissionGranted || !visibility.cameraActive) return "camera_setup";
  if (!visibility.userVisible || !visibility.fullBodyVisible || !visibility.trackingActive) return "full_body_check";
  if (current.sessionPhase === "rest_period" || restDue) return "rest_period";
  if (!userConfirmedReady) return "waiting_for_user_ready";
  return "exercise_active";
}

function selectAiCoachEvent(current: LiveCoachState, next: LiveCoachState, events: CoachEvent[], readinessLostDuringActive: boolean): AiCoachEvent | null {
  const now = Date.now();

  if (next.safety.stopActive && current.sessionPhase !== "safety_stop") {
    return createAiCoachEvent("safety_stop", next.safety.message, "critical", now, {
      reason: next.safety.reason ?? ""
    });
  }

  if (!next.visibility.cameraPermissionGranted || !next.visibility.cameraActive) {
    return createAiCoachEvent("camera_permission_needed", "Camera permission is required before live coaching.", "high", now);
  }

  if (readinessLostDuringActive || !next.visibility.fullBodyVisible) {
    return createAiCoachEvent("full_body_not_visible", readinessLostDuringActive ? "Full body visibility was lost during active exercise." : "Full body is not visible or pose tracking is unstable.", readinessLostDuringActive ? "critical" : "normal", now, {
      missingParts: next.visibility.missingParts
    });
  }

  if (!current.visibility.fullBodyVisible && next.visibility.fullBodyVisible) {
    return createAiCoachEvent("full_body_visible", "Full body became visible and trackable.", "normal", now);
  }

  if (!current.userConfirmedReady && next.sessionPhase === "waiting_for_user_ready") {
    return createAiCoachEvent("ready_prompt", "Pose lock is stable. The coach should ask for user readiness.", "normal", now);
  }

  if (current.sessionPhase !== "rest_period" && next.sessionPhase === "rest_period") {
    return createAiCoachEvent("rest_started", "Exercise target or timer ended and rest started.", "normal", now, {
      restSec: next.activeExercise.restSec
    });
  }

  if (!next.userConfirmedReady || next.sessionPhase !== "exercise_active") return null;

  const restRecommended = events.find((item) => item.type === "rest_recommended");
  const fatigue = events.find((item) => item.type === "fatigue_detected");
  if (restRecommended || fatigue) {
    const source = restRecommended ?? fatigue;
    return createAiCoachEvent("fatigue_detected", "Movement quality suggests fatigue and rest should be considered.", "high", now, {
      analyzerMessage: source?.message ?? "",
      extended: restRecommended?.payload?.extended === true
    });
  }

  const formWarning = events.find((item) => item.type === "form_warning");
  const partial = events.find((item) => item.type === "partial_rep");
  if (formWarning || partial) {
    return createAiCoachEvent("bad_form_detected", formWarning ? "Movement analyzer detected a form issue." : "Movement analyzer detected a partial repetition.", formWarning?.payload?.severity === "critical" ? "critical" : "high", now, {
      analyzerMessage: formWarning?.message ?? partial?.message ?? "",
      fault: String(formWarning?.payload?.fault || partial?.payload?.fault || "")
    });
  }

  const repCompleted = events.find((item) => item.type === "rep_completed");
  if (repCompleted) {
    const halfway = next.analyzer.cleanRepCount >= Math.ceil(next.activeExercise.targetReps / 2) && current.analyzer.cleanRepCount < Math.ceil(current.activeExercise.targetReps / 2);
    if (halfway) return createAiCoachEvent("halfway_complete", "User reached the halfway point for this set.", "normal", now);
    return createAiCoachEvent("rep_completed", "Movement analyzer counted a clean repetition.", "normal", now, {
      cleanReps: next.analyzer.cleanRepCount,
      targetReps: next.activeExercise.targetReps
    });
  }

  return null;
}

function emitCoachEvent(current: LiveCoachState, event: AiCoachEvent): LiveCoachState {
  const lastEventAt = current.coachBrain.lastEventByType[event.type] ?? 0;
  const cooldown = COACH_EVENT_COOLDOWN_MS[event.type] ?? 0;
  const allowed = event.priority === "critical" || event.timestampMs - lastEventAt >= cooldown;
  if (!allowed) return current;

  const context = buildCoachBrainContext({
    phase: current.sessionPhase,
    visibility: current.visibility,
    exercise: current.activeExercise,
    analyzer: current.analyzer,
    fatigue: current.fatigue,
    safety: current.safety,
    secondsLeft: current.secondsLeft,
    userConfirmedReady: current.userConfirmedReady,
    recentEvent: event
  });
  const fallbackText = fallbackCueForEvent(context);
  return {
    ...current,
    lastCue: fallbackText,
    coachBrain: {
      ...current.coachBrain,
      pendingCue: {
        id: event.id,
        event,
        context,
        fallbackText,
        interrupt: event.priority === "critical" || event.priority === "high",
        source: current.coachBrain.aiMode === "realtime" ? "ai_brain" : "fallback"
      },
      lastEventByType: {
        ...current.coachBrain.lastEventByType,
        [event.type]: event.timestampMs
      }
    }
  };
}

function avatarStateFromTruth(phase: LiveCoachSessionPhase, events: CoachEvent[], userConfirmedReady: boolean): LiveCoachState["avatarState"] {
  if (phase === "rest_period") return "rest";
  if (phase === "safety_stop") return "correcting";
  if (events.some((item) => item.type === "form_warning" || item.type === "partial_rep" || item.type === "rest_recommended")) return "correcting";
  if (events.some((item) => item.type === "rep_completed")) return "counting";
  if (userConfirmedReady) return "demo";
  return "idle";
}

function resetAnalyzerCycle(analyzer: ExerciseAnalyzerState): ExerciseAnalyzerState {
  return {
    ...analyzer,
    phase: analyzer.exerciseId === "plank" ? "hold" : "calibrating",
    bottomReachedThisRep: false,
    minPrimaryAngle: 180,
    lastPrimaryAngle: null,
    lastRepAtMs: null,
    tempoMs: [],
    consecutivePartialReps: 0,
    consecutiveFaultFrames: 0,
    formScoreHistory: [],
    fatigueDetected: false,
    restRecommended: false
  };
}

function freezeAnalyzerCounting(previous: ExerciseAnalyzerState, observed: ExerciseAnalyzerState): ExerciseAnalyzerState {
  return {
    ...observed,
    repCount: previous.repCount,
    cleanRepCount: previous.cleanRepCount,
    partialRepCount: previous.partialRepCount,
    bottomReachedThisRep: false,
    minPrimaryAngle: 180,
    lastRepAtMs: previous.lastRepAtMs,
    tempoMs: previous.tempoMs,
    consecutivePartialReps: previous.consecutivePartialReps,
    consecutiveFaultFrames: previous.consecutiveFaultFrames,
    formScoreHistory: previous.formScoreHistory,
    fatigueDetected: previous.fatigueDetected,
    restRecommended: previous.restRecommended
  };
}

function updateFatigueState(previous: LiveCoachFatigueState, analyzer: ExerciseAnalyzerState, events: CoachEvent[], timestampMs: number, active: boolean): LiveCoachFatigueState {
  if (!active) return previous;

  const history = [...previous.formScoreHistory.slice(-5), analyzer.formScore];
  const partialRepStreak = events.some((item) => item.type === "partial_rep")
    ? previous.partialRepStreak + 1
    : events.some((item) => item.type === "rep_completed")
      ? 0
      : previous.partialRepStreak;
  const hasFormWarning = events.some((item) => item.type === "form_warning" && item.payload?.fault !== "low_visibility");
  const warningStreak = hasFormWarning ? previous.warningStreak + 1 : analyzer.formScore >= 88 ? 0 : previous.warningStreak;
  const signs = new Set<FatigueSignal>();

  for (const item of events) {
    const rawSigns = Array.isArray(item.payload?.signs) ? item.payload?.signs : [];
    for (const sign of rawSigns) {
      if (isFatigueSignal(sign)) signs.add(sign);
    }
  }

  if (analyzer.currentFaults.some((fault) => fault.code === "unstable_tempo")) signs.add("unstable_tempo");
  if (partialRepStreak >= 2) signs.add("repeated_partial_reps");
  if (history.length >= 4 && history[0] - history[history.length - 1] >= 12 && history[history.length - 1] < 85) signs.add("falling_form_score");
  if (warningStreak >= 3) signs.add("repeated_warnings");

  const detected = signs.size > 0;
  const restRecommended = detected && (events.some((item) => item.type === "rest_recommended") || partialRepStreak >= 2 || warningStreak >= 3 || analyzer.formScore < 82);
  const extendedRestRecommended = restRecommended && (analyzer.formScore < SAFE_FORM_SCORE || events.some((item) => item.type === "rest_recommended" && item.payload?.extended === true));

  return {
    detected,
    restRecommended,
    extendedRestRecommended,
    signs: [...signs],
    warningStreak,
    partialRepStreak,
    formScoreHistory: history,
    lastDetectedAtMs: detected ? timestampMs : previous.lastDetectedAtMs,
    lastRestRecommendedAtMs: restRecommended ? timestampMs : previous.lastRestRecommendedAtMs
  };
}

function isFatigueSignal(value: unknown): value is FatigueSignal {
  return typeof value === "string" && FATIGUE_SIGNALS.includes(value as FatigueSignal);
}

function createTruthEvent(type: CoachEvent["type"], exerciseId: CoachEvent["exerciseId"], timestampMs: number, message: string, payload?: CoachEvent["payload"]): CoachEvent {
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

function safetyMessage(reason: LiveCoachSafetyReason) {
  const messages: Record<LiveCoachSafetyReason, string> = {
    sharp_pain: "Sharp pain reported. Stop the workout now.",
    dizziness: "Dizziness reported. Stop the workout now.",
    chest_tightness: "Chest tightness reported. Stop the workout now.",
    breathing_distress: "Breathing distress reported. Stop the workout now."
  };
  return messages[reason];
}

function createDemoPushUpFrame(frameIndex: number, timestampMs: number): PoseFrame {
  const cycle = frameIndex % 5;
  const bendByCycle = [0, 0.45, 1, 0.55, 0] as const;
  const bend = bendByCycle[cycle];
  const sagging = frameIndex > 10 && frameIndex % 9 === 2;
  const hipY = sagging ? 0.67 : 0.58;
  const visibility = 0.96;

  const point = (x: number, y: number, z = 0): PoseLandmark => ({ x, y, z, score: visibility, visibility });
  const leftWrist = {
    x: lerp(0.36, 0.46, bend),
    y: lerp(0.65, 0.56, bend)
  };
  const rightWrist = {
    x: lerp(0.64, 0.54, bend),
    y: lerp(0.65, 0.56, bend)
  };

  return {
    timestampMs,
    source: "demo",
    landmarks: {
      nose: point(0.5, 0.28),
      left_shoulder: point(0.42, 0.35),
      right_shoulder: point(0.58, 0.35),
      left_elbow: point(0.36, 0.5),
      right_elbow: point(0.64, 0.5),
      left_wrist: point(leftWrist.x, leftWrist.y),
      right_wrist: point(rightWrist.x, rightWrist.y),
      left_hip: point(0.44, hipY),
      right_hip: point(0.56, hipY),
      left_knee: point(0.445, 0.72),
      right_knee: point(0.555, 0.72),
      left_ankle: point(0.45, 0.85),
      right_ankle: point(0.55, 0.85)
    }
  };
}

function lerp(start: number, end: number, progress: number) {
  return start + (end - start) * progress;
}
