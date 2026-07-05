export type PoseLandmarkName =
  | "nose"
  | "left_eye"
  | "right_eye"
  | "left_ear"
  | "right_ear"
  | "left_shoulder"
  | "right_shoulder"
  | "left_elbow"
  | "right_elbow"
  | "left_wrist"
  | "right_wrist"
  | "left_hip"
  | "right_hip"
  | "left_knee"
  | "right_knee"
  | "left_ankle"
  | "right_ankle";

export type PoseLandmark = {
  x: number;
  y: number;
  z?: number;
  score?: number;
  visibility?: number;
};

export type PoseFrame = {
  timestampMs: number;
  landmarks: Partial<Record<PoseLandmarkName, PoseLandmark>>;
  source: "camera" | "demo" | "test";
};

export type ExerciseId = "incline-push-up" | "bodyweight-squat" | "plank";

export type MovementPhase =
  | "calibrating"
  | "top"
  | "lowering"
  | "bottom"
  | "rising"
  | "hold"
  | "rest";

export type FormFaultCode =
  | "low_visibility"
  | "partial_depth"
  | "hips_sagging"
  | "neck_not_neutral"
  | "elbows_flared"
  | "knees_caving"
  | "torso_folding"
  | "unstable_tempo";

export type FormFault = {
  code: FormFaultCode;
  label: string;
  severity: "info" | "warning" | "critical";
  penalty: number;
  cue: string;
};

export type CoachEventType =
  | "session_started"
  | "phase_changed"
  | "rep_completed"
  | "partial_rep"
  | "form_warning"
  | "fatigue_detected"
  | "rest_recommended"
  | "rest_started"
  | "safety_stop"
  | "session_completed";

export type CoachEvent = {
  id: string;
  timestampMs: number;
  type: CoachEventType;
  message: string;
  exerciseId: ExerciseId;
  payload?: Record<string, number | string | boolean | string[]>;
};

export type ExerciseAnalyzerState = {
  exerciseId: ExerciseId;
  phase: MovementPhase;
  repCount: number;
  cleanRepCount: number;
  partialRepCount: number;
  formScore: number;
  currentFaults: FormFault[];
  bottomReachedThisRep: boolean;
  minPrimaryAngle: number;
  lastPrimaryAngle: number | null;
  lastTimestampMs: number | null;
  lastRepAtMs: number | null;
  tempoMs: number[];
  consecutivePartialReps: number;
  consecutiveFaultFrames: number;
  formScoreHistory: number[];
  fatigueDetected: boolean;
  restRecommended: boolean;
};

export type PoseAnalysisMetrics = {
  primaryAngle: number;
  bodyLineAngle: number;
  confidence: number;
  tempoMs?: number;
};

export type PoseAnalysisResult = {
  state: ExerciseAnalyzerState;
  metrics: PoseAnalysisMetrics;
  events: CoachEvent[];
  cue: string;
};

export type RepRecord = {
  repNumber: number;
  clean: boolean;
  formScore: number;
  tempoMs?: number;
  faults: FormFaultCode[];
  timestampMs: number;
};

export type SetSummary = {
  exerciseId: ExerciseId;
  targetReps: number;
  cleanReps: number;
  partialReps: number;
  averageFormScore: number;
  faults: Record<FormFaultCode, number>;
  reps: RepRecord[];
};

export type SessionReport = {
  sessionId: string;
  startedAt: string;
  updatedAt: string;
  currentSet: SetSummary;
  events: CoachEvent[];
  readinessAdjustment: number;
  nextPlanAction: string;
  safetyStop: boolean;
  safetyStopReason?: string;
};

export type FatigueSignal =
  | "unstable_tempo"
  | "repeated_partial_reps"
  | "falling_form_score"
  | "repeated_warnings";

export type LiveCoachFatigueState = {
  detected: boolean;
  restRecommended: boolean;
  extendedRestRecommended: boolean;
  signs: FatigueSignal[];
  warningStreak: number;
  partialRepStreak: number;
  formScoreHistory: number[];
  lastDetectedAtMs: number | null;
  lastRestRecommendedAtMs: number | null;
};

export type LiveCoachSafetyReason =
  | "sharp_pain"
  | "dizziness"
  | "chest_tightness"
  | "breathing_distress";

export type LiveCoachSafetyState = {
  stopActive: boolean;
  reason: LiveCoachSafetyReason | null;
  message: string;
  stoppedAtMs: number | null;
  reportedBy: "user" | "engine" | null;
};

export type LiveCoachState = {
  frameIndex: number;
  exerciseId: ExerciseId;
  secondsLeft: number;
  analyzer: ExerciseAnalyzerState;
  report: SessionReport;
  lastCue: string;
  avatarState: "idle" | "demo" | "counting" | "correcting" | "rest";
  sessionPhase: LiveCoachSessionPhase;
  userConfirmedReady: boolean;
  visibility: LiveCoachVisibility;
  activeExercise: LiveCoachExercisePlan;
  coachBrain: LiveCoachBrainState;
  fatigue: LiveCoachFatigueState;
  safety: LiveCoachSafetyState;
};

export type LiveCoachSessionPhase =
  | "idle"
  | "greeting"
  | "camera_setup"
  | "full_body_check"
  | "ready_to_start"
  | "waiting_for_user_ready"
  | "exercise_intro"
  | "exercise_active"
  | "rest_period"
  | "next_exercise"
  | "paused"
  | "completed"
  | "safety_stop";

export type LiveCoachVisibility = {
  cameraPermissionGranted: boolean;
  cameraActive: boolean;
  userVisible: boolean;
  fullBodyVisible: boolean;
  trackingActive: boolean;
  confidence: number;
  missingParts: string[];
};

export type LiveCoachExercisePlan = {
  id: ExerciseId;
  name: string;
  section: string;
  targetReps: number;
  durationSec: number;
  restSec: number;
  setNumber: number;
  totalSets: number;
  roundNumber: number;
  totalRounds: number;
  coachingFocus: string[];
};

export type AiCoachEventType =
  | "session_opened"
  | "camera_permission_needed"
  | "full_body_not_visible"
  | "full_body_visible"
  | "ready_prompt"
  | "user_confirmed_ready"
  | "exercise_started"
  | "rep_completed"
  | "bad_form_detected"
  | "fatigue_detected"
  | "rest_recommended"
  | "tempo_too_fast"
  | "halfway_complete"
  | "set_completed"
  | "rest_started"
  | "safety_stop"
  | "session_completed"
  | "user_voice_input";

export type AiCoachEvent = {
  id: string;
  type: AiCoachEventType;
  timestampMs: number;
  priority: "low" | "normal" | "high" | "critical";
  description: string;
  payload?: Record<string, number | string | boolean | string[]>;
};

export type CoachBrainContext = {
  guardrails: string[];
  session: {
    phase: LiveCoachSessionPhase;
    cameraActive: boolean;
    userConfirmedReady: boolean;
    remainingTimeSec: number;
  };
  visibility: LiveCoachVisibility;
  exercise: LiveCoachExercisePlan;
  movement: {
    phase: MovementPhase;
    cleanReps: number;
    partialReps: number;
    targetReps: number;
    formScore: number;
    postureStatus: string;
    faults: FormFault[];
    fatigueSigns: string[];
  };
  fatigue: LiveCoachFatigueState;
  safety: LiveCoachSafetyState;
  recentEvent: AiCoachEvent;
};

export type PendingCoachCue = {
  id: string;
  event: AiCoachEvent;
  context: CoachBrainContext;
  fallbackText: string;
  interrupt: boolean;
  source: "ai_brain" | "fallback";
};

export type LiveCoachBrainState = {
  pendingCue: PendingCoachCue | null;
  lastEventByType: Partial<Record<AiCoachEventType, number>>;
  lastSpokenText: string;
  aiMode: "realtime" | "fallback" | "unavailable";
};
