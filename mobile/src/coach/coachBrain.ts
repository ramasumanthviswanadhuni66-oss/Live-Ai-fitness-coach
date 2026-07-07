import type {
  AiCoachEvent,
  AiCoachEventType,
  CoachBrainContext,
  ExerciseAnalyzerState,
  LiveCoachFatigueState,
  LiveCoachExercisePlan,
  LiveCoachSafetyState,
  LiveCoachSessionPhase,
  LiveCoachVisibility
} from "./types";
import { matureCoachGuardrails } from "./aiCoachContract";

export function createAiCoachEvent(
  type: AiCoachEventType,
  description: string,
  priority: AiCoachEvent["priority"],
  timestampMs: number,
  payload?: AiCoachEvent["payload"]
): AiCoachEvent {
  return {
    id: `${timestampMs}-${type}`,
    type,
    timestampMs,
    priority,
    description,
    payload
  };
}

export function buildCoachBrainContext(params: {
  phase: LiveCoachSessionPhase;
  visibility: LiveCoachVisibility;
  exercise: LiveCoachExercisePlan;
  analyzer: ExerciseAnalyzerState;
  fatigue?: LiveCoachFatigueState;
  safety?: LiveCoachSafetyState;
  secondsLeft: number;
  userConfirmedReady: boolean;
  recentEvent: AiCoachEvent;
  workout?: CoachBrainContext["workout"];
}): CoachBrainContext {
  const { phase, visibility, exercise, analyzer, fatigue, safety, secondsLeft, userConfirmedReady, recentEvent, workout } = params;
  const fatigueSigns = fatigue?.signs.length
    ? fatigue.signs
    : analyzer.currentFaults.some((fault) => fault.code === "unstable_tempo")
      ? ["unstable_tempo"]
      : [];
  const postureStatus = analyzer.currentFaults.length
    ? analyzer.currentFaults.map((fault) => fault.label).join(", ")
    : "stable";

  return {
    guardrails: [
      ...matureCoachGuardrails(),
      "Do not start the workout unless the state machine says userConfirmedReady is true.",
      "If visibility is poor, coach camera placement before exercise guidance.",
      "Keep speech short, natural, specific, and non-repetitive."
    ],
    session: {
      phase,
      cameraActive: visibility.cameraActive,
      userConfirmedReady,
      remainingTimeSec: secondsLeft
    },
    workout: workout ?? {
      planId: "single-set",
      currentStepIndex: exercise.stepIndex,
      totalSteps: 1,
      currentExerciseIndex: exercise.exerciseIndex,
      totalExercises: exercise.totalExercises,
      currentSet: exercise.setNumber,
      totalSets: exercise.totalSets,
      completedSets: 0,
      completedExercises: 0,
      restSecondsRemaining: 0
    },
    visibility,
    exercise,
    movement: {
      phase: analyzer.phase,
      cleanReps: analyzer.cleanRepCount,
      partialReps: analyzer.partialRepCount,
      targetReps: exercise.targetReps,
      formScore: analyzer.formScore,
      postureStatus,
      faults: analyzer.currentFaults,
      fatigueSigns
    },
    fatigue: fatigue ?? {
      detected: false,
      restRecommended: false,
      extendedRestRecommended: false,
      signs: [],
      warningStreak: 0,
      partialRepStreak: 0,
      formScoreHistory: [],
      lastDetectedAtMs: null,
      lastRestRecommendedAtMs: null
    },
    safety: safety ?? {
      stopActive: false,
      reason: null,
      message: "",
      stoppedAtMs: null,
      reportedBy: null,
      nextAction: null
    },
    recentEvent
  };
}

export function buildRealtimeCoachInstruction(context: CoachBrainContext) {
  return [
    "You are only the voice of the deterministic fitness engine.",
    "Never invent reps, timers, exercise progress, form faults, fatigue, safety state, or workout status.",
    "Speak only from the provided context. If context is missing, say nothing.",
    "Respond like a real trainer beside the user, not like a scripted app.",
    "Use the structured context as source of truth.",
    "Never count reps, start exercises, skip rests, or invent progress beyond the context.",
    "Never diagnose injuries or make clinical claims.",
    "Use the user's requested language and personality only for wording, not truth.",
    "Explain corrections naturally and motivate without repeating the same wording.",
    "Keep cues short enough to say during movement.",
    `Context: ${JSON.stringify(context)}`
  ].join("\n");
}

export function fallbackCueForEvent(context: CoachBrainContext) {
  const { recentEvent, exercise, movement, visibility, session } = context;

  if (recentEvent.type === "camera_permission_needed") {
    return "Allow the camera first, then I will check your body position before we start.";
  }

  if (recentEvent.type === "full_body_not_visible") {
    const missing = visibility.missingParts.length ? visibility.missingParts.join(", ") : "your full body";
    return `I still need ${missing} in frame. Step back and keep the phone steady.`;
  }

  if (recentEvent.type === "full_body_visible") {
    return "Good, I can see you clearly now. Hold that camera position.";
  }

  if (recentEvent.type === "ready_prompt") {
    return "You are visible and trackable. Tap start when you are ready for today's workout.";
  }

  if (recentEvent.type === "user_confirmed_ready" || recentEvent.type === "exercise_started") {
    return `Let's begin ${exercise.name}, set ${exercise.setNumber} of ${exercise.totalSets}. Focus on ${exercise.coachingFocus[0] || "controlled movement"}.`;
  }

  if (recentEvent.type === "bad_form_detected") {
    const fault = movement.faults[0];
    return fault?.cue || "Reset your position and make the next rep cleaner.";
  }

  if (recentEvent.type === "fatigue_detected" || recentEvent.type === "rest_recommended") {
    return movement.fatigueSigns.includes("repeated_partial_reps")
      ? "Range is getting shorter. Take a controlled rest before the next reps."
      : "Movement quality is dropping. Slow down and take extra rest if you need it.";
  }

  if (recentEvent.type === "safety_stop") {
    return "Stop now. Sit or stand safely, breathe slowly, and do not continue this set.";
  }

  if (recentEvent.type === "visibility_lost" || recentEvent.type === "workout_paused") {
    return "I lost full-body tracking. Pause there, reset the camera, and wait for the body lock.";
  }

  if (recentEvent.type === "rep_completed") {
    return `${movement.cleanReps}. Stay smooth and keep the same range.`;
  }

  if (recentEvent.type === "halfway_complete") {
    return "Halfway there. Keep breathing and stay precise.";
  }

  if (recentEvent.type === "rest_started") {
    return `Good work. Rest for ${context.workout.restSecondsRemaining || exercise.restSec} seconds before the next set.`;
  }

  if (recentEvent.type === "rest_completed") {
    return "Rest is complete. Get back into position and confirm when you are ready.";
  }

  if (recentEvent.type === "next_exercise_started") {
    return `Next exercise is ${exercise.name}. Get set, then confirm when you are ready.`;
  }

  if (recentEvent.type === "set_completed") {
    return `Set ${exercise.setNumber} complete. Stay loose and prepare for rest.`;
  }

  if (recentEvent.type === "workout_completed" || recentEvent.type === "session_completed") {
    return "Workout complete. Excellent work today. Cool down and log how you feel.";
  }

  if (session.phase === "rest_period") return "Stay loose during the rest. Next effort starts soon.";

  return "Keep moving with control. I am watching your pace and form.";
}
