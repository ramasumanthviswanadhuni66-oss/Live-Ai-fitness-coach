import { analyzePoseFrame, createInitialExerciseState } from "./exerciseAnalyzers";
import { buildCoachBrainContext, createAiCoachEvent, fallbackCueForEvent } from "./coachBrain";
import { recordEvents, createSessionReport } from "./sessionReporter";
import { createDefaultLiveWorkoutPlan } from "../workouts/planService";
import type {
  AiCoachEvent,
  AiCoachEventType,
  CoachEvent,
  ExerciseAnalyzerState,
  FatigueSignal,
  LiveCoachExercisePlan,
  LiveCoachFatigueState,
  LiveCoachRestState,
  LiveCoachSafetyReason,
  LiveCoachSafetyState,
  LiveCoachSessionPhase,
  LiveCoachState,
  LiveCoachVisibility,
  LiveWorkoutPlan,
  LiveWorkoutStep,
  PoseAnalysisResult,
  PoseFrame,
  PoseLandmark,
  PoseLandmarkName
} from "./types";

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
  exercise_started: 1500,
  rep_completed: 1800,
  bad_form_detected: 5200,
  fatigue_detected: 12000,
  rest_recommended: 12000,
  halfway_complete: 20000,
  set_completed: 1500,
  rest_started: 1500,
  rest_completed: 1500,
  next_exercise_started: 1500,
  workout_paused: 1500,
  visibility_lost: 0,
  workout_completed: 0,
  session_completed: 15000
};

const FATIGUE_SIGNALS: FatigueSignal[] = ["unstable_tempo", "repeated_partial_reps", "falling_form_score", "repeated_warnings"];
const SAFE_FORM_SCORE = 72;

export function createInitialLiveCoachState(plan: LiveWorkoutPlan = createDefaultLiveWorkoutPlan()): LiveCoachState {
  const workoutPlan = normalizeWorkoutPlan(plan);
  const startedAt = new Date().toISOString();
  const firstStep = workoutPlan.steps[0];
  const visibility = createInitialVisibility();
  const analyzer = createInitialExerciseState(firstStep.id);
  const greeting = createAiCoachEvent("session_opened", "Live coach session opened.", "normal", Date.now());
  const baseState: LiveCoachState = {
    frameIndex: 0,
    exerciseId: firstStep.id,
    secondsLeft: firstStep.durationSec,
    analyzer,
    report: createSessionReport(`session-${Date.now()}`, startedAt, firstStep),
    lastCue: "Welcome back. I will check your camera view before any reps start.",
    avatarState: "idle",
    sessionPhase: "greeting",
    userConfirmedReady: false,
    visibility,
    activeExercise: stepToExercisePlan(firstStep),
    workoutPlan,
    currentStepIndex: firstStep.stepIndex,
    currentExerciseIndex: firstStep.exerciseIndex,
    currentSet: firstStep.setNumber,
    totalSets: firstStep.totalSets,
    completedExercises: 0,
    completedSets: 0,
    rest: createInactiveRestState(),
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

export function openLiveCoachSession(current: LiveCoachState, plan: LiveWorkoutPlan = current.workoutPlan): LiveCoachState {
  const workoutPlan = normalizeWorkoutPlan(plan);
  const firstStep = workoutPlan.steps[0];
  const startedAt = new Date().toISOString();
  const next: LiveCoachState = {
    ...current,
    frameIndex: 0,
    exerciseId: firstStep.id,
    secondsLeft: firstStep.durationSec,
    analyzer: createInitialExerciseState(firstStep.id),
    report: createSessionReport(`session-${Date.now()}`, startedAt, firstStep),
    lastCue: "Welcome back. I will check your camera view before any reps start.",
    avatarState: "idle",
    sessionPhase: current.visibility.cameraPermissionGranted ? "full_body_check" : "camera_setup",
    userConfirmedReady: false,
    activeExercise: stepToExercisePlan(firstStep),
    workoutPlan,
    currentStepIndex: firstStep.stepIndex,
    currentExerciseIndex: firstStep.exerciseIndex,
    currentSet: firstStep.setNumber,
    totalSets: firstStep.totalSets,
    completedExercises: 0,
    completedSets: 0,
    rest: createInactiveRestState(),
    fatigue: createInitialFatigueState(),
    safety: createInitialSafetyState()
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
    return emitCoachEvent(next, createAiCoachEvent("safety_stop", current.safety.message, "critical", Date.now(), {
      reason: current.safety.reason ?? "",
      nextAction: current.safety.nextAction ?? ""
    }));
  }

  if (!granted) {
    return emitCoachEvent(next, createAiCoachEvent("camera_permission_needed", "Camera permission is required before live coaching.", "high", Date.now()));
  }

  return emitCoachEvent(next, createAiCoachEvent("full_body_not_visible", "Camera is active, but full body tracking is not confirmed yet.", "normal", Date.now(), {
    missingParts: visibility.missingParts
  }));
}

export function confirmLiveCoachReady(current: LiveCoachState): LiveCoachState {
  const now = Date.now();
  if (current.safety.stopActive) {
    return emitCoachEvent({ ...current, sessionPhase: "safety_stop", userConfirmedReady: false }, createAiCoachEvent("safety_stop", current.safety.message, "critical", now, {
      reason: current.safety.reason ?? "",
      nextAction: current.safety.nextAction ?? ""
    }));
  }

  if (current.sessionPhase === "completed") {
    return emitCoachEvent(current, createAiCoachEvent("workout_completed", "Workout is already complete.", "normal", now));
  }

  if (current.rest.active && current.rest.secondsRemaining > 0) {
    return emitCoachEvent(current, createAiCoachEvent("rest_started", "Rest is still active before the next set can start.", "normal", now, {
      restSec: current.rest.secondsRemaining,
      canSkip: current.rest.canSkip
    }));
  }

  if (!current.visibility.cameraPermissionGranted || !current.visibility.cameraActive) {
    return emitCoachEvent({ ...current, sessionPhase: "camera_setup", userConfirmedReady: false }, createAiCoachEvent("camera_permission_needed", "Camera permission is required before live coaching.", "high", now));
  }

  if (!canStartFromVisibility(current.visibility)) {
    return emitCoachEvent({ ...current, sessionPhase: "full_body_check", userConfirmedReady: false }, createAiCoachEvent("full_body_not_visible", "User tried to start before full-body pose lock.", "high", now, {
      missingParts: current.visibility.missingParts
    }));
  }

  const startEvent = createTruthEvent("exercise_started", current.exerciseId, now, `Started ${current.activeExercise.name} set ${current.activeExercise.setNumber}.`, {
    ...exercisePayload(current.activeExercise),
    completedSets: current.completedSets,
    completedExercises: current.completedExercises
  });
  const analyzer = resetAnalyzerCycle(current.analyzer);
  const next: LiveCoachState = {
    ...current,
    analyzer,
    fatigue: createInitialFatigueState(),
    rest: createInactiveRestState(),
    userConfirmedReady: true,
    sessionPhase: "exercise_active",
    secondsLeft: current.activeExercise.durationSec,
    avatarState: "demo",
    report: recordEvents(current.report, [startEvent], analyzer.formScore)
  };

  return emitCoachEvent(next, createAiCoachEvent("exercise_started", "User confirmed readiness and the exercise started.", "normal", now, {
    ...exercisePayload(current.activeExercise)
  }));
}

export function advanceLiveCoachTime(current: LiveCoachState, elapsedSec = 1, timestampMs = Date.now()): LiveCoachState {
  if (current.safety.stopActive || current.sessionPhase === "safety_stop") return current;
  if (current.sessionPhase === "completed") return current;

  const elapsed = Math.max(0, Math.round(elapsedSec));
  if (!elapsed) return current;

  if (current.sessionPhase === "rest_period" && current.rest.active) {
    const remaining = Math.max(0, current.rest.secondsRemaining - elapsed);
    if (remaining > 0) {
      return {
        ...current,
        secondsLeft: remaining,
        rest: {
          ...current.rest,
          secondsRemaining: remaining
        }
      };
    }
    return advanceToNextStepAfterRest({
      ...current,
      secondsLeft: 0,
      rest: {
        ...current.rest,
        secondsRemaining: 0
      }
    }, timestampMs, false);
  }

  if (current.sessionPhase === "exercise_active" && current.userConfirmedReady) {
    const secondsLeft = Math.max(0, current.secondsLeft - elapsed);
    const next = { ...current, secondsLeft };
    if (secondsLeft <= 0) return completeCurrentSet(next, [], timestampMs, "timer_complete");
    return next;
  }

  return current;
}

export function skipLiveCoachRest(current: LiveCoachState, timestampMs = Date.now()): LiveCoachState {
  if (current.sessionPhase !== "rest_period" || !current.rest.active) return current;
  if (!current.rest.canSkip || !canStartFromVisibility(current.visibility)) {
    return emitCoachEvent(current, createAiCoachEvent(!canStartFromVisibility(current.visibility) ? "full_body_not_visible" : "rest_recommended", "Rest cannot be skipped safely right now.", "high", timestampMs, {
      restSec: current.rest.secondsRemaining,
      missingParts: current.visibility.missingParts
    }));
  }
  return advanceToNextStepAfterRest({
    ...current,
    secondsLeft: 0,
    rest: {
      ...current.rest,
      secondsRemaining: 0
    }
  }, timestampMs, true);
}

export function reportLiveCoachSafetyConcern(current: LiveCoachState, reason: LiveCoachSafetyReason): LiveCoachState {
  const now = Date.now();
  const message = safetyMessage(reason);
  const safety: LiveCoachSafetyState = {
    stopActive: true,
    reason,
    message,
    stoppedAtMs: now,
    reportedBy: "user",
    nextAction: safetyNextAction(reason)
  };
  const truthEvent = createTruthEvent("safety_stop", current.exerciseId, now, message, {
    reason,
    nextAction: safety.nextAction ?? "",
    ...exercisePayload(current.activeExercise)
  });
  const next: LiveCoachState = {
    ...current,
    safety,
    userConfirmedReady: false,
    sessionPhase: "safety_stop",
    avatarState: "correcting",
    analyzer: resetAnalyzerCycle(current.analyzer),
    rest: createInactiveRestState(),
    report: recordEvents(current.report, [truthEvent], current.analyzer.formScore)
  };

  return emitCoachEvent(next, createAiCoachEvent("safety_stop", message, "critical", now, {
    reason,
    nextAction: safety.nextAction ?? ""
  }));
}

export function markLiveCoachCueHandled(current: LiveCoachState, cueId: string, spokenText?: string): LiveCoachState {
  if (current.coachBrain.pendingCue?.id !== cueId) return current;
  const text = spokenText?.trim() || current.coachBrain.pendingCue.fallbackText;
  return {
    ...current,
    lastCue: text,
    coachBrain: {
      ...current.coachBrain,
      lastSpokenText: text,
      pendingCue: null
    }
  };
}

export function advanceDemoLiveCoach(current: LiveCoachState): LiveCoachState {
  const nextFrameIndex = current.frameIndex + 1;
  const frame = createDemoFrameForExercise(current.activeExercise.id, nextFrameIndex, Date.now());
  return ingestCameraPoseFrame(current, frame);
}

export function ingestCameraPoseFrame(current: LiveCoachState, frame: PoseFrame): LiveCoachState {
  const timerOnly = current.activeExercise.analyzerSupport === "timer_only";
  const rawAnalysis = timerOnly ? observeTimerOnlyFrame(current.analyzer, frame) : analyzePoseFrame(current.analyzer, frame);
  const visibility = visibilityFromFrame(frame, rawAnalysis, current.visibility);
  const readinessLostDuringActive = current.sessionPhase === "exercise_active" && current.userConfirmedReady && !canStartFromVisibility(visibility);
  const canAdvanceActiveStep = current.sessionPhase === "exercise_active" && current.userConfirmedReady && canStartFromVisibility(visibility) && !current.safety.stopActive;
  const canCount = canAdvanceActiveStep && !timerOnly;
  const analysis: PoseAnalysisResult = canCount
    ? rawAnalysis
    : {
      ...rawAnalysis,
      state: freezeAnalyzerCounting(current.analyzer, rawAnalysis.state),
      events: []
    };
  const truthEvents: CoachEvent[] = canCount ? [...analysis.events] : [];

  let secondsLeft = canCount || (timerOnly && canAdvanceActiveStep) ? Math.max(0, current.secondsLeft - 3) : current.secondsLeft;
  let userConfirmedReady = current.userConfirmedReady;
  let analyzer = analysis.state;

  if (current.safety.stopActive) {
    return {
      ...current,
      frameIndex: current.frameIndex + 1,
      visibility,
      analyzer,
      userConfirmedReady: false,
      sessionPhase: "safety_stop",
      avatarState: "correcting"
    };
  }

  if (readinessLostDuringActive) {
    userConfirmedReady = false;
    analyzer = resetAnalyzerCycle(analyzer);
    truthEvents.push(
      createTruthEvent("visibility_lost", current.exerciseId, frame.timestampMs, "Full body visibility was lost during the active exercise.", {
        fault: "low_visibility",
        severity: "critical",
        missingParts: visibility.missingParts,
        ...exercisePayload(current.activeExercise)
      }),
      createTruthEvent("workout_paused", current.exerciseId, frame.timestampMs, "Workout paused until full-body tracking returns.", {
        reason: "visibility_lost",
        ...exercisePayload(current.activeExercise)
      })
    );
  }

  const fatigue = updateFatigueState(current.fatigue, analyzer, truthEvents, frame.timestampMs, canCount);
  const baseNext: LiveCoachState = {
    ...current,
    frameIndex: current.frameIndex + 1,
    secondsLeft,
    analyzer,
    visibility,
    fatigue,
    userConfirmedReady,
    sessionPhase: nextPhaseFromTruth(current, visibility, userConfirmedReady),
    avatarState: avatarStateFromTruth(nextPhaseFromTruth(current, visibility, userConfirmedReady), truthEvents, userConfirmedReady)
  };

  if (readinessLostDuringActive) {
    const paused = {
      ...baseNext,
      sessionPhase: "full_body_check" as LiveCoachSessionPhase,
      avatarState: "correcting" as LiveCoachState["avatarState"],
      report: recordEvents(current.report, truthEvents, analyzer.formScore)
    };
    return emitSelectedCoachEvent(current, paused, truthEvents, true);
  }

  const targetReached = canCount && current.activeExercise.targetReps > 0 && analyzer.cleanRepCount >= current.activeExercise.targetReps;
  const timerEnded = canAdvanceActiveStep && secondsLeft <= 0;
  if (targetReached || timerEnded) {
    return completeCurrentSet(baseNext, truthEvents, frame.timestampMs, targetReached ? "target_reps_met" : "timer_complete");
  }

  const report = recordEvents(current.report, truthEvents, analyzer.formScore);
  const next = {
    ...baseNext,
    report
  };
  return emitSelectedCoachEvent(current, next, truthEvents, false);
}

function completeCurrentSet(current: LiveCoachState, priorEvents: CoachEvent[], timestampMs: number, reason: LiveCoachRestState["reason"]): LiveCoachState {
  if (current.sessionPhase === "completed" || current.sessionPhase === "safety_stop") return current;
  const nextStep = current.workoutPlan.steps[current.currentStepIndex + 1] ?? null;
  const completedSets = current.completedSets + 1;
  const completedExercises = current.activeExercise.setNumber === current.activeExercise.totalSets ? current.completedExercises + 1 : current.completedExercises;
  const extensionSec = restExtensionSeconds(current.fatigue, current.analyzer);
  const setCompleted = createTruthEvent("set_completed", current.exerciseId, timestampMs, `${current.activeExercise.name} set ${current.activeExercise.setNumber} completed.`, {
    ...exercisePayload(current.activeExercise),
    cleanReps: current.analyzer.cleanRepCount,
    partialReps: current.analyzer.partialRepCount,
    formScore: current.analyzer.formScore,
    completedSets,
    completedExercises
  });
  const events = [...priorEvents, setCompleted];

  if (extensionSec > 0 && !events.some((item) => item.type === "rest_recommended")) {
    events.push(createTruthEvent("rest_recommended", current.exerciseId, timestampMs, "Rest extended because movement quality dropped.", {
      ...exercisePayload(current.activeExercise),
      extended: true,
      extensionSec,
      formScore: current.analyzer.formScore
    }));
  }

  if (!nextStep) {
    events.push(createTruthEvent("workout_completed", current.exerciseId, timestampMs, "All live workout steps completed.", {
      completedSets,
      completedExercises,
      totalSteps: current.workoutPlan.steps.length
    }));
    const report = recordEvents(current.report, events, current.analyzer.formScore);
    const next: LiveCoachState = {
      ...current,
      completedSets,
      completedExercises,
      secondsLeft: 0,
      rest: createInactiveRestState(),
      userConfirmedReady: false,
      sessionPhase: "completed",
      avatarState: "idle",
      report
    };
    return emitSelectedCoachEvent(current, next, events, false);
  }

  const baseRestSec = current.activeExercise.restSec;
  const restSeconds = baseRestSec + extensionSec;
  events.push(createTruthEvent("rest_started", current.exerciseId, timestampMs, "Rest period started after set completion.", {
    ...exercisePayload(current.activeExercise),
    restSec: restSeconds,
    baseRestSec,
    extensionSec,
    nextStepIndex: nextStep.stepIndex
  }));
  const report = recordEvents(current.report, events, current.analyzer.formScore);
  const next: LiveCoachState = {
    ...current,
    completedSets,
    completedExercises,
    secondsLeft: restSeconds,
    rest: {
      active: true,
      secondsRemaining: restSeconds,
      baseRestSec,
      extendedBySec: extensionSec,
      canSkip: extensionSec === 0 && !current.fatigue.restRecommended,
      nextStepIndex: nextStep.stepIndex,
      reason
    },
    userConfirmedReady: false,
    sessionPhase: "rest_period",
    avatarState: "rest",
    report
  };
  return emitSelectedCoachEvent(current, next, events, false);
}

function advanceToNextStepAfterRest(current: LiveCoachState, timestampMs: number, skipped: boolean): LiveCoachState {
  const nextStep = current.rest.nextStepIndex === null ? null : current.workoutPlan.steps[current.rest.nextStepIndex];
  if (!nextStep) {
    const completed = createTruthEvent("workout_completed", current.exerciseId, timestampMs, "Workout completed after final rest.", {
      completedSets: current.completedSets,
      completedExercises: current.completedExercises
    });
    const report = recordEvents(current.report, [completed], current.analyzer.formScore);
    const next = {
      ...current,
      secondsLeft: 0,
      rest: createInactiveRestState(),
      sessionPhase: "completed" as LiveCoachSessionPhase,
      report
    };
    return emitSelectedCoachEvent(current, next, [completed], false);
  }

  const restCompleted = createTruthEvent("rest_completed", current.exerciseId, timestampMs, skipped ? "Rest skipped by user." : "Rest countdown completed.", {
    ...exercisePayload(current.activeExercise),
    skipped,
    nextStepIndex: nextStep.stepIndex
  });
  const nextExerciseEvent = createTruthEvent(
    nextStep.exerciseIndex === current.currentExerciseIndex ? "exercise_started" : "next_exercise_started",
    nextStep.id,
    timestampMs,
    nextStep.exerciseIndex === current.currentExerciseIndex ? `Next set ready for ${nextStep.name}.` : `Next exercise ready: ${nextStep.name}.`,
    {
      ...stepPayload(nextStep),
      previousStepIndex: current.currentStepIndex
    }
  );
  const analyzer = createInitialExerciseState(nextStep.id);
  const report = recordEvents(current.report, [restCompleted, nextExerciseEvent], analyzer.formScore);
  const visibilityReady = canStartFromVisibility(current.visibility);
  const next: LiveCoachState = {
    ...current,
    exerciseId: nextStep.id,
    activeExercise: stepToExercisePlan(nextStep),
    currentStepIndex: nextStep.stepIndex,
    currentExerciseIndex: nextStep.exerciseIndex,
    currentSet: nextStep.setNumber,
    totalSets: nextStep.totalSets,
    analyzer,
    fatigue: createInitialFatigueState(),
    rest: createInactiveRestState(),
    secondsLeft: nextStep.durationSec,
    userConfirmedReady: false,
    sessionPhase: visibilityReady ? (nextStep.exerciseIndex === current.currentExerciseIndex ? "waiting_for_user_ready" : "next_exercise") : "full_body_check",
    avatarState: "idle",
    report
  };
  return emitSelectedCoachEvent(current, next, [restCompleted, nextExerciseEvent], false);
}

function emitSelectedCoachEvent(current: LiveCoachState, next: LiveCoachState, events: CoachEvent[], readinessLostDuringActive: boolean): LiveCoachState {
  const event = selectAiCoachEvent(current, next, events, readinessLostDuringActive);
  if (!event) return next;
  return emitCoachEvent(next, event);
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
    reportedBy: null,
    nextAction: null
  };
}

function createInactiveRestState(): LiveCoachRestState {
  return {
    active: false,
    secondsRemaining: 0,
    baseRestSec: 0,
    extendedBySec: 0,
    canSkip: false,
    nextStepIndex: null,
    reason: null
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

function observeTimerOnlyFrame(previous: ExerciseAnalyzerState, frame: PoseFrame): PoseAnalysisResult {
  const names = VISIBILITY_POINTS.flatMap(([, landmarkNames]) => landmarkNames);
  const scores = names.map((name) => {
    const point = frame.landmarks[name];
    return point?.visibility ?? point?.score ?? 0;
  });
  const confidence = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0;
  return {
    state: {
      ...previous,
      phase: "hold",
      currentFaults: [],
      lastTimestampMs: frame.timestampMs
    },
    metrics: {
      primaryAngle: 0,
      bodyLineAngle: 0,
      confidence
    },
    events: [],
    cue: "Timed coaching step active."
  };
}

function canStartFromVisibility(visibility: LiveCoachVisibility) {
  return visibility.cameraPermissionGranted && visibility.cameraActive && visibility.fullBodyVisible && visibility.trackingActive;
}

function nextPhaseFromTruth(current: LiveCoachState, visibility: LiveCoachVisibility, userConfirmedReady: boolean): LiveCoachSessionPhase {
  if (current.safety.stopActive) return "safety_stop";
  if (current.sessionPhase === "completed") return "completed";
  if (current.rest.active) return "rest_period";
  if (!visibility.cameraPermissionGranted || !visibility.cameraActive) return "camera_setup";
  if (!visibility.userVisible || !visibility.fullBodyVisible || !visibility.trackingActive) return "full_body_check";
  if (!userConfirmedReady) return current.sessionPhase === "next_exercise" ? "next_exercise" : "waiting_for_user_ready";
  return "exercise_active";
}

function selectAiCoachEvent(current: LiveCoachState, next: LiveCoachState, events: CoachEvent[], readinessLostDuringActive: boolean): AiCoachEvent | null {
  const now = Date.now();
  const eventPayload = {
    ...exercisePayload(next.activeExercise),
    completedSets: next.completedSets,
    completedExercises: next.completedExercises,
    restSec: next.rest.secondsRemaining
  };

  if (next.safety.stopActive && current.sessionPhase !== "safety_stop") {
    return createAiCoachEvent("safety_stop", next.safety.message, "critical", now, {
      reason: next.safety.reason ?? "",
      nextAction: next.safety.nextAction ?? ""
    });
  }

  if (events.some((item) => item.type === "workout_completed")) {
    return createAiCoachEvent("workout_completed", "All live workout steps are complete.", "critical", now, eventPayload);
  }

  if (events.some((item) => item.type === "visibility_lost") || readinessLostDuringActive) {
    return createAiCoachEvent("visibility_lost", "Full body visibility was lost during active exercise.", "critical", now, {
      ...eventPayload,
      missingParts: next.visibility.missingParts
    });
  }

  if (!next.visibility.cameraPermissionGranted || !next.visibility.cameraActive) {
    return createAiCoachEvent("camera_permission_needed", "Camera permission is required before live coaching.", "high", now);
  }

  if (!next.visibility.fullBodyVisible) {
    return createAiCoachEvent("full_body_not_visible", "Full body is not visible or pose tracking is unstable.", "normal", now, {
      missingParts: next.visibility.missingParts
    });
  }

  if (!current.visibility.fullBodyVisible && next.visibility.fullBodyVisible) {
    return createAiCoachEvent("full_body_visible", "Full body became visible and trackable.", "normal", now);
  }

  if (events.some((item) => item.type === "rest_completed")) {
    const nextExercise = events.find((item) => item.type === "next_exercise_started");
    if (nextExercise) return createAiCoachEvent("next_exercise_started", "Rest is complete and the next exercise is ready.", "normal", now, eventPayload);
    return createAiCoachEvent("rest_completed", "Rest is complete and the next set is ready.", "normal", now, eventPayload);
  }

  if (!current.userConfirmedReady && (next.sessionPhase === "waiting_for_user_ready" || next.sessionPhase === "next_exercise")) {
    return createAiCoachEvent("ready_prompt", "Pose lock is stable. The coach should ask for user readiness.", "normal", now);
  }

  if (events.some((item) => item.type === "rest_started")) {
    return createAiCoachEvent("rest_started", "Set completed and rest started.", "normal", now, eventPayload);
  }

  if (events.some((item) => item.type === "set_completed")) {
    return createAiCoachEvent("set_completed", "Movement analyzer completed the current set.", "normal", now, eventPayload);
  }

  if (!next.userConfirmedReady || next.sessionPhase !== "exercise_active") return null;

  const restRecommended = events.find((item) => item.type === "rest_recommended");
  const fatigue = events.find((item) => item.type === "fatigue_detected");
  if (restRecommended || fatigue) {
    const source = restRecommended ?? fatigue;
    return createAiCoachEvent("fatigue_detected", "Movement quality suggests fatigue and rest should be considered.", "high", now, {
      ...eventPayload,
      analyzerMessage: source?.message ?? "",
      extended: restRecommended?.payload?.extended === true
    });
  }

  const formWarning = events.find((item) => item.type === "form_warning");
  const partial = events.find((item) => item.type === "partial_rep");
  if (formWarning || partial) {
    return createAiCoachEvent("bad_form_detected", formWarning ? "Movement analyzer detected a form issue." : "Movement analyzer detected a partial repetition.", formWarning?.payload?.severity === "critical" ? "critical" : "high", now, {
      ...eventPayload,
      analyzerMessage: formWarning?.message ?? partial?.message ?? "",
      fault: String(formWarning?.payload?.fault || partial?.payload?.fault || "")
    });
  }

  const repCompleted = events.find((item) => item.type === "rep_completed");
  if (repCompleted) {
    const halfway = next.activeExercise.targetReps > 0 && next.analyzer.cleanRepCount >= Math.ceil(next.activeExercise.targetReps / 2) && current.analyzer.cleanRepCount < Math.ceil(current.activeExercise.targetReps / 2);
    if (halfway) return createAiCoachEvent("halfway_complete", "User reached the halfway point for this set.", "normal", now, eventPayload);
    return createAiCoachEvent("rep_completed", "Movement analyzer counted a clean repetition.", "normal", now, {
      ...eventPayload,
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
    recentEvent: event,
    workout: {
      planId: current.workoutPlan.id,
      currentStepIndex: current.currentStepIndex,
      totalSteps: current.workoutPlan.steps.length,
      currentExerciseIndex: current.currentExerciseIndex,
      totalExercises: current.activeExercise.totalExercises,
      currentSet: current.currentSet,
      totalSets: current.totalSets,
      completedSets: current.completedSets,
      completedExercises: current.completedExercises,
      restSecondsRemaining: current.rest.secondsRemaining
    }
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
  if (events.some((item) => item.type === "form_warning" || item.type === "partial_rep" || item.type === "rest_recommended" || item.type === "visibility_lost")) return "correcting";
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
  const signs = new Set<FatigueSignal>(previous.detected || previous.restRecommended ? previous.signs : []);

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

  const detected = signs.size > 0 || previous.detected;
  const restRecommended = previous.restRecommended || (detected && (events.some((item) => item.type === "rest_recommended") || partialRepStreak >= 2 || warningStreak >= 3 || analyzer.formScore < 82));
  const extendedRestRecommended = previous.extendedRestRecommended || (restRecommended && (analyzer.formScore < SAFE_FORM_SCORE || events.some((item) => item.type === "rest_recommended" && item.payload?.extended === true)));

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

function restExtensionSeconds(fatigue: LiveCoachFatigueState, analyzer: ExerciseAnalyzerState) {
  if (fatigue.extendedRestRecommended || analyzer.formScore < SAFE_FORM_SCORE) return 30;
  if (fatigue.restRecommended || fatigue.detected) return 15;
  return 0;
}

function normalizeWorkoutPlan(plan: LiveWorkoutPlan): LiveWorkoutPlan {
  return plan.steps.length ? plan : createDefaultLiveWorkoutPlan();
}

function stepToExercisePlan(step: LiveWorkoutStep): LiveCoachExercisePlan {
  return {
    stepIndex: step.stepIndex,
    exerciseIndex: step.exerciseIndex,
    totalExercises: step.totalExercises,
    id: step.id,
    stableExerciseId: step.stableExerciseId,
    name: step.name,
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
    targetReps: step.targetReps,
    durationSec: step.durationSec,
    restSec: step.restSec,
    setNumber: step.setNumber,
    totalSets: step.totalSets,
    roundNumber: 1,
    totalRounds: 1,
    coachingFocus: step.coachingFocus
  };
}

function exercisePayload(exercise: LiveCoachExercisePlan): CoachEvent["payload"] {
  return {
    stepIndex: exercise.stepIndex,
    exerciseIndex: exercise.exerciseIndex,
    totalExercises: exercise.totalExercises,
    exerciseId: exercise.id,
    stableExerciseId: exercise.stableExerciseId,
    exerciseName: exercise.name,
    section: exercise.section,
    analyzerSupport: exercise.analyzerSupport,
    originalName: exercise.originalName ?? "",
    substitutionReason: exercise.substitutionReason ?? "",
    planVersion: exercise.planVersion ?? "",
    dayId: exercise.dayId ?? "",
    weekNumber: exercise.weekNumber ?? 0,
    dayNumber: exercise.dayNumber ?? 0,
    workoutTitle: exercise.workoutTitle ?? "",
    workoutFocus: exercise.workoutFocus ?? "",
    targetReps: exercise.targetReps,
    durationSec: exercise.durationSec,
    restSec: exercise.restSec,
    setNumber: exercise.setNumber,
    totalSets: exercise.totalSets
  };
}

function stepPayload(step: LiveWorkoutStep): CoachEvent["payload"] {
  return {
    stepIndex: step.stepIndex,
    exerciseIndex: step.exerciseIndex,
    totalExercises: step.totalExercises,
    exerciseId: step.id,
    stableExerciseId: step.stableExerciseId,
    exerciseName: step.name,
    section: step.section,
    analyzerSupport: step.analyzerSupport,
    originalName: step.originalName ?? "",
    substitutionReason: step.substitutionReason ?? "",
    planVersion: step.planVersion ?? "",
    dayId: step.dayId ?? "",
    weekNumber: step.weekNumber ?? 0,
    dayNumber: step.dayNumber ?? 0,
    workoutTitle: step.workoutTitle ?? "",
    workoutFocus: step.workoutFocus ?? "",
    targetReps: step.targetReps,
    durationSec: step.durationSec,
    restSec: step.restSec,
    setNumber: step.setNumber,
    totalSets: step.totalSets
  };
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

function safetyNextAction(reason: LiveCoachSafetyReason): LiveCoachSafetyState["nextAction"] {
  if (reason === "sharp_pain") return "regress_exercise";
  if (reason === "dizziness" || reason === "breathing_distress") return "end_workout";
  return "stop_session";
}

function createDemoFrameForExercise(exerciseId: LiveCoachExercisePlan["id"], frameIndex: number, timestampMs: number): PoseFrame {
  if (exerciseId === "bodyweight-squat") return createDemoSquatFrame(frameIndex, timestampMs);
  return createDemoPushUpFrame(frameIndex, timestampMs);
}

function createDemoPushUpFrame(frameIndex: number, timestampMs: number): PoseFrame {
  const cycle = frameIndex % 5;
  const bendByCycle = [0, 0.45, 1, 0.55, 0] as const;
  const bend = bendByCycle[cycle];
  const sagging = frameIndex > 10 && frameIndex % 9 === 2;
  const hipY = sagging ? 0.67 : 0.58;
  const visibility = 0.96;

  const point = (x: number, y: number, z = 0): PoseLandmark => ({ x, y, z, score: visibility, visibility });
  const leftWrist = { x: lerp(0.36, 0.46, bend), y: lerp(0.65, 0.56, bend) };
  const rightWrist = { x: lerp(0.64, 0.54, bend), y: lerp(0.65, 0.56, bend) };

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

function createDemoSquatFrame(frameIndex: number, timestampMs: number): PoseFrame {
  const cycle = frameIndex % 5;
  const depthByCycle = [0, 0.45, 1, 0.55, 0] as const;
  const depth = depthByCycle[cycle];
  const visibility = 0.96;
  const point = (x: number, y: number, z = 0): PoseLandmark => ({ x, y, z, score: visibility, visibility });
  return {
    timestampMs,
    source: "demo",
    landmarks: {
      nose: point(0.5, 0.25),
      left_shoulder: point(0.42, 0.35 + depth * 0.08),
      right_shoulder: point(0.58, 0.35 + depth * 0.08),
      left_elbow: point(0.36, 0.5),
      right_elbow: point(0.64, 0.5),
      left_wrist: point(0.3, 0.65),
      right_wrist: point(0.7, 0.65),
      left_hip: point(0.44, 0.58 + depth * 0.12),
      right_hip: point(0.56, 0.58 + depth * 0.12),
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
