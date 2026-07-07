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

export type ExerciseAnalyzerSupport = "supported" | "timer_only" | "substituted";

export type WorkoutDayStatus = "planned" | "in_progress" | "completed" | "skipped" | "revised";

export type AdaptationRuleId =
  | "safety_stop"
  | "high_quality_progression"
  | "repeat_quality"
  | "poor_form_regress"
  | "fatigue_extend_rest"
  | "missed_reps_reduce"
  | "visibility_reposition"
  | "timer_only_progress"
  | "timer_only_repeat"
  | "insufficient_data_repeat";

export type AdaptationSeverity = "none" | "small_progression" | "repeat" | "regress" | "safety_stop";

export type AdaptationChangedItem = {
  itemId: string;
  dayId: string;
  exerciseStableId?: string;
  exerciseName?: string;
  field: "targetReps" | "durationSec" | "restSec" | "exercise" | "dayStatus" | "noChange";
  before: string | number | boolean | null;
  after: string | number | boolean | null;
  reason: string;
};

export type AdaptationSessionSummary = {
  sessionId: string;
  dayId?: string;
  planVersion?: string;
  cleanReps: number;
  partialReps: number;
  missedReps: number;
  attemptedReps: number;
  averageFormScore: number;
  completedSets: number;
  targetSets: number;
  allTargetsMet: boolean;
  restExtensions: number;
  fatigueDetected: boolean;
  safetyStop: boolean;
  safetyReason?: string;
  faultCounts: Record<FormFaultCode, number>;
};

export type PlanRevisionSummary = {
  previousPlanVersion: string;
  nextPlanVersion: string;
  revisionNumber: number;
  createdAt: string;
  sessionId: string;
  dayId: string;
  targetDayId?: string;
  changedItems: AdaptationChangedItem[];
  explanation: string;
};

export type AdaptationDecision = {
  decisionId: string;
  sessionId: string;
  planVersion: string;
  nextPlanVersion: string;
  dayId: string;
  targetDayId?: string;
  createdAt: string;
  ruleId: AdaptationRuleId;
  severity: AdaptationSeverity;
  reasonCodes: string[];
  explanation: string;
  changedItems: AdaptationChangedItem[];
  safetyNotes: string[];
  sessionSummary: AdaptationSessionSummary;
  revision: PlanRevisionSummary;
  persisted?: boolean;
  deterministic: true;
};

export type WeeklyWorkoutExercise = {
  stableExerciseId: string;
  exerciseId: ExerciseId;
  displayName: string;
  section: string;
  targetReps: number;
  durationSec: number;
  sets: number;
  restSec: number;
  coachingFocus: string[];
  analyzerSupport: ExerciseAnalyzerSupport;
  originalName?: string;
  substitutionReason?: string;
  adaptationNote?: string;
  revisedFrom?: Partial<Pick<WeeklyWorkoutExercise, "targetReps" | "durationSec" | "restSec" | "stableExerciseId" | "displayName">>;
};

export type WeeklyWorkoutDay = {
  dayId: string;
  date?: string;
  dayNumber: number;
  weekNumber: number;
  title: string;
  focus: string;
  status: WorkoutDayStatus;
  exercises: WeeklyWorkoutExercise[];
  completedAt?: string;
  sessionId?: string;
  revisionNote?: string;
  adaptationDecisionId?: string;
};

export type WeeklyWorkoutPlan = {
  planVersion: string;
  planLengthWeeks: number;
  generatedAt: string;
  source: string;
  goal: string;
  level: string;
  daysPerWeek: number;
  revisionNumber?: number;
  revisionHistory?: PlanRevisionSummary[];
  weeks: Array<{
    weekNumber: number;
    days: WeeklyWorkoutDay[];
  }>;
  validationWarnings: string[];
};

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
  | "exercise_started"
  | "phase_changed"
  | "rep_completed"
  | "partial_rep"
  | "form_warning"
  | "fatigue_detected"
  | "rest_recommended"
  | "set_completed"
  | "rest_started"
  | "rest_completed"
  | "next_exercise_started"
  | "workout_paused"
  | "visibility_lost"
  | "safety_stop"
  | "workout_completed"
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
  stepIndex: number;
  exerciseIndex: number;
  exerciseId: ExerciseId;
  stableExerciseId: string;
  exerciseName: string;
  section: string;
  analyzerSupport: ExerciseAnalyzerSupport;
  originalName?: string;
  substitutionReason?: string;
  planVersion?: string;
  dayId?: string;
  weekNumber?: number;
  dayNumber?: number;
  workoutTitle?: string;
  workoutFocus?: string;
  setNumber: number;
  totalSets: number;
  targetReps: number;
  durationSec: number;
  restSec: number;
  cleanReps: number;
  partialReps: number;
  averageFormScore: number;
  faults: Record<FormFaultCode, number>;
  reps: RepRecord[];
  restExtensions: number;
  restSkipped: boolean;
  regressed: boolean;
  completed: boolean;
};

export type ExerciseSummary = {
  exerciseIndex: number;
  exerciseId: ExerciseId;
  name: string;
  section: string;
  totalSets: number;
  completedSets: number;
  sets: SetSummary[];
};

export type SessionReport = {
  sessionId: string;
  startedAt: string;
  updatedAt: string;
  currentSet: SetSummary;
  setResults: SetSummary[];
  exerciseResults: ExerciseSummary[];
  events: CoachEvent[];
  completed: boolean;
  stoppedReason?: string;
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
  nextAction: "stop_session" | "regress_exercise" | "extend_rest" | "end_workout" | null;
};

export type LiveWorkoutStep = {
  stepIndex: number;
  exerciseIndex: number;
  totalExercises: number;
  id: ExerciseId;
  stableExerciseId: string;
  name: string;
  section: string;
  analyzerSupport: ExerciseAnalyzerSupport;
  originalName?: string;
  substitutionReason?: string;
  planVersion?: string;
  dayId?: string;
  weekNumber?: number;
  dayNumber?: number;
  workoutTitle?: string;
  workoutFocus?: string;
  targetReps: number;
  durationSec: number;
  restSec: number;
  setNumber: number;
  totalSets: number;
  coachingFocus: string[];
};

export type LiveWorkoutPlan = {
  id: string;
  name: string;
  generatedAt: string;
  source: "today_plan" | "weekly_plan" | "custom_program" | "assigned_program" | "deterministic_fallback" | "safe_fallback" | "test";
  planVersion?: string;
  dayId?: string;
  weekNumber?: number;
  dayNumber?: number;
  title?: string;
  focus?: string;
  validationWarnings?: string[];
  steps: LiveWorkoutStep[];
};

export type LiveCoachRestState = {
  active: boolean;
  secondsRemaining: number;
  baseRestSec: number;
  extendedBySec: number;
  canSkip: boolean;
  nextStepIndex: number | null;
  reason: "target_reps_met" | "timer_complete" | "fatigue_extension" | "manual" | null;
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
  workoutPlan: LiveWorkoutPlan;
  currentStepIndex: number;
  currentExerciseIndex: number;
  currentSet: number;
  totalSets: number;
  completedExercises: number;
  completedSets: number;
  rest: LiveCoachRestState;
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
  stepIndex: number;
  exerciseIndex: number;
  totalExercises: number;
  id: ExerciseId;
  stableExerciseId: string;
  name: string;
  section: string;
  analyzerSupport: ExerciseAnalyzerSupport;
  originalName?: string;
  substitutionReason?: string;
  planVersion?: string;
  dayId?: string;
  weekNumber?: number;
  dayNumber?: number;
  workoutTitle?: string;
  workoutFocus?: string;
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
  | "rest_completed"
  | "next_exercise_started"
  | "workout_paused"
  | "visibility_lost"
  | "safety_stop"
  | "workout_completed"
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
  workout: {
    planId: string;
    currentStepIndex: number;
    totalSteps: number;
    currentExerciseIndex: number;
    totalExercises: number;
    currentSet: number;
    totalSets: number;
    completedSets: number;
    completedExercises: number;
    restSecondsRemaining: number;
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

export type CoachVoiceStyle = "calm" | "balanced" | "high_energy";

export type CoachVoiceSource = "realtime" | "expo_speech" | "muted" | "skipped";

export type CoachVoiceCuePriority = "low" | "normal" | "high" | "critical";

export type CoachVoiceConnectionStatus = "connecting" | "realtime" | "fallback" | "muted" | "unavailable";

export type CoachVoiceContextSnapshot = {
  phase: LiveCoachSessionPhase;
  exerciseId: ExerciseId;
  exerciseName: string;
  setNumber: number;
  totalSets: number;
  cleanReps: number;
  partialReps: number;
  targetReps: number;
  remainingReps: number | null;
  remainingDurationSec: number | null;
  restRemainingSec: number;
  activeFaults: FormFaultCode[];
  safetyStop: boolean;
  safetyReason: LiveCoachSafetyReason | null;
};

export type SpokenCoachCue = {
  id: string;
  cueId: string;
  eventId: string;
  eventType: AiCoachEventType;
  text: string;
  priority: CoachVoiceCuePriority;
  interrupt: boolean;
  style: CoachVoiceStyle;
  source: CoachVoiceSource;
  selectedAtMs: number;
  spokenAtMs?: number;
  reason: string;
  context: CoachVoiceContextSnapshot;
  deterministic: true;
};

export type LiveCoachBrainState = {
  pendingCue: PendingCoachCue | null;
  lastEventByType: Partial<Record<AiCoachEventType, number>>;
  lastSpokenText: string;
  aiMode: "realtime" | "fallback" | "unavailable";
};
