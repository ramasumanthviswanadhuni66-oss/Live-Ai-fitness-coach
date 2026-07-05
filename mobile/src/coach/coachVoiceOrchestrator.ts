import type {
  AiCoachEventType,
  CoachVoiceContextSnapshot,
  CoachVoiceCuePriority,
  CoachVoiceSource,
  CoachVoiceStyle,
  FormFaultCode,
  LiveCoachState,
  PendingCoachCue,
  SpokenCoachCue
} from "./types";

type CueCategory = "safety" | "visibility" | "structure" | "form" | "fatigue" | "rep" | "encouragement";

type VoiceCandidate = {
  text: string;
  category: CueCategory;
  cueKey: string;
  priority: CoachVoiceCuePriority;
  interrupt: boolean;
};

export type CoachVoiceOrchestratorState = {
  sequence: number;
  lastHandledEventId: string | null;
  lastSelectedText: string;
  lastSelectedAtMs: number;
  lastSpokenAtByKey: Record<string, number>;
  lastSpokenAtByCategory: Partial<Record<CueCategory, number>>;
};

export type CoachVoiceDecision = {
  action: "speak" | "record_only" | "ignore";
  reason: "selected" | "muted" | "cooldown" | "style_suppressed" | "duplicate_event" | "no_pending_cue";
  cue: SpokenCoachCue | null;
  nextState: CoachVoiceOrchestratorState;
};

export type VoiceSpeechProvider = {
  source: Extract<CoachVoiceSource, "realtime" | "expo_speech">;
  isAvailable?: () => boolean;
  stop?: () => Promise<void> | void;
  speak: (cue: SpokenCoachCue) => Promise<void> | void;
};

export type CoachVoiceDeliveryProviders = {
  realtime?: VoiceSpeechProvider;
  expoSpeech?: VoiceSpeechProvider;
  nowMs?: number;
};

const PRIORITY_RANK: Record<CoachVoiceCuePriority, number> = {
  low: 1,
  normal: 2,
  high: 3,
  critical: 4
};

const STYLE_REP_EVERY: Record<CoachVoiceStyle, number> = {
  calm: 5,
  balanced: 3,
  high_energy: 2
};

const CATEGORY_COOLDOWN_MS: Record<CoachVoiceStyle, Record<CueCategory, number>> = {
  calm: {
    safety: 0,
    visibility: 5000,
    structure: 2000,
    form: 9000,
    fatigue: 14000,
    rep: 7000,
    encouragement: 24000
  },
  balanced: {
    safety: 0,
    visibility: 4000,
    structure: 1200,
    form: 6000,
    fatigue: 11000,
    rep: 3500,
    encouragement: 16000
  },
  high_energy: {
    safety: 0,
    visibility: 3000,
    structure: 1000,
    form: 4500,
    fatigue: 9000,
    rep: 1800,
    encouragement: 10000
  }
};

const FAULT_CUE_FAMILIES: Record<FormFaultCode, string[]> = {
  low_visibility: ["Step back for body lock.", "Full body in frame.", "Reset the camera."],
  partial_depth: ["Use full range.", "A little deeper.", "Finish the depth."],
  hips_sagging: ["Hips up.", "Lift your hips.", "Brace and lift."],
  neck_not_neutral: ["Neutral neck.", "Look slightly ahead.", "Keep your neck long."],
  elbows_flared: ["Tuck elbows.", "Elbows closer.", "Keep elbows tight."],
  knees_caving: ["Knees out.", "Track your knees.", "Push knees out."],
  torso_folding: ["Chest up.", "Stay tall.", "Brace and lift chest."],
  unstable_tempo: ["Slow it down.", "Control tempo.", "Steady pace."]
};

export function createInitialCoachVoiceOrchestratorState(): CoachVoiceOrchestratorState {
  return {
    sequence: 0,
    lastHandledEventId: null,
    lastSelectedText: "",
    lastSelectedAtMs: 0,
    lastSpokenAtByKey: {},
    lastSpokenAtByCategory: {}
  };
}

export function selectCoachVoiceCue(params: {
  pendingCue?: PendingCoachCue | null;
  pendingCues?: PendingCoachCue[];
  liveState: LiveCoachState;
  voiceState: CoachVoiceOrchestratorState;
  style?: CoachVoiceStyle;
  enabled?: boolean;
  nowMs?: number;
}): CoachVoiceDecision {
  const style = params.style ?? "balanced";
  const enabled = params.enabled ?? true;
  const nowMs = params.nowMs ?? Date.now();
  const pendingCue = selectHighestPriorityCue(params.pendingCues ?? (params.pendingCue ? [params.pendingCue] : []));

  if (!pendingCue) {
    return {
      action: "ignore",
      reason: "no_pending_cue",
      cue: null,
      nextState: params.voiceState
    };
  }

  const sequence = params.voiceState.sequence + 1;
  const snapshot = createVoiceContextSnapshot(params.liveState);
  const candidate = buildCandidate(pendingCue, snapshot, style, sequence);
  const critical = candidate.priority === "critical";

  if (pendingCue.event.id === params.voiceState.lastHandledEventId && !critical) {
    return {
      action: "record_only",
      reason: "duplicate_event",
      cue: createSpokenCue(pendingCue, candidate, snapshot, style, "skipped", nowMs),
      nextState: advanceState(params.voiceState, pendingCue.event.id, sequence)
    };
  }

  if (!enabled) {
    return {
      action: "record_only",
      reason: "muted",
      cue: createSpokenCue(pendingCue, candidate, snapshot, style, "muted", nowMs),
      nextState: advanceState(params.voiceState, pendingCue.event.id, sequence)
    };
  }

  if (!critical && !styleAllowsCandidate(candidate, snapshot, pendingCue.event.type, style)) {
    return {
      action: "record_only",
      reason: "style_suppressed",
      cue: createSpokenCue(pendingCue, candidate, snapshot, style, "skipped", nowMs),
      nextState: advanceState(params.voiceState, pendingCue.event.id, sequence)
    };
  }

  if (!critical && isCoolingDown(params.voiceState, candidate, style, nowMs)) {
    return {
      action: "record_only",
      reason: "cooldown",
      cue: createSpokenCue(pendingCue, candidate, snapshot, style, "skipped", nowMs),
      nextState: advanceState(params.voiceState, pendingCue.event.id, sequence)
    };
  }

  const cue = createSpokenCue(pendingCue, candidate, snapshot, style, "expo_speech", nowMs);
  return {
    action: "speak",
    reason: "selected",
    cue,
    nextState: markSelected(params.voiceState, pendingCue.event.id, candidate, sequence, nowMs)
  };
}

export async function deliverCoachVoiceCue(
  cue: SpokenCoachCue,
  providers: CoachVoiceDeliveryProviders
): Promise<SpokenCoachCue> {
  if (cue.source === "muted" || cue.source === "skipped") return cue;

  const nowMs = providers.nowMs ?? Date.now();
  const realtime = providers.realtime;
  if (realtime && providerAvailable(realtime)) {
    try {
      if (cue.interrupt) await realtime.stop?.();
      await realtime.speak(cue);
      return { ...cue, source: "realtime", spokenAtMs: nowMs };
    } catch {
      // Realtime is best effort. The deterministic cue should still be spoken locally.
    }
  }

  const expoSpeech = providers.expoSpeech;
  if (expoSpeech && providerAvailable(expoSpeech)) {
    try {
      if (cue.interrupt) await expoSpeech.stop?.();
      await expoSpeech.speak(cue);
      return { ...cue, source: "expo_speech", spokenAtMs: nowMs };
    } catch {
      return { ...cue, source: "skipped" };
    }
  }

  return { ...cue, source: "skipped" };
}

export function createVoiceContextSnapshot(state: LiveCoachState): CoachVoiceContextSnapshot {
  const targetReps = state.activeExercise.targetReps;
  return {
    phase: state.sessionPhase,
    exerciseId: state.activeExercise.id,
    exerciseName: state.activeExercise.name,
    setNumber: state.activeExercise.setNumber,
    totalSets: state.activeExercise.totalSets,
    cleanReps: state.analyzer.cleanRepCount,
    partialReps: state.analyzer.partialRepCount,
    targetReps,
    remainingReps: targetReps > 0 ? Math.max(0, targetReps - state.analyzer.cleanRepCount) : null,
    remainingDurationSec: targetReps > 0 ? null : Math.max(0, state.secondsLeft),
    restRemainingSec: state.rest.secondsRemaining,
    activeFaults: state.analyzer.currentFaults.map((fault) => fault.code),
    safetyStop: state.safety.stopActive,
    safetyReason: state.safety.reason
  };
}

function selectHighestPriorityCue(cues: PendingCoachCue[]): PendingCoachCue | null {
  if (!cues.length) return null;
  return [...cues].sort((left, right) => cueRank(right) - cueRank(left))[0];
}

function cueRank(cue: PendingCoachCue) {
  return PRIORITY_RANK[toVoicePriority(cue.event.priority)] * 100 + categoryRank(categoryForEvent(cue.event.type));
}

function categoryRank(category: CueCategory) {
  const ranks: Record<CueCategory, number> = {
    safety: 70,
    visibility: 60,
    structure: 50,
    form: 40,
    fatigue: 30,
    rep: 20,
    encouragement: 10
  };
  return ranks[category];
}

function buildCandidate(
  pendingCue: PendingCoachCue,
  snapshot: CoachVoiceContextSnapshot,
  style: CoachVoiceStyle,
  sequence: number
): VoiceCandidate {
  const eventType = pendingCue.event.type;
  const category = categoryForEvent(eventType);
  const priority = eventType === "safety_stop" ? "critical" : toVoicePriority(pendingCue.event.priority);
  const seed = stableHash(`${pendingCue.event.id}:${style}:${sequence}:${snapshot.cleanReps}:${snapshot.remainingReps ?? "none"}`);
  const payloadFault = pendingCue.event.payload?.fault;
  const fault = isFormFaultCode(payloadFault) ? payloadFault : snapshot.activeFaults[0];

  if (eventType === "safety_stop") {
    const action = typeof pendingCue.event.payload?.nextAction === "string" ? pendingCue.event.payload.nextAction : "";
    const family = action === "regress_exercise"
      ? ["Stop here. We will regress.", "Back this off for safety.", "Stop now. Easier option next."]
      : action === "end_workout"
        ? ["Stop now. End workout.", "Workout stops here.", "Stop and recover safely."]
        : ["Stop now. Rest safely.", "Stop here. Do not continue.", "Pause now. Safety first."];
    return createCandidate(pick(family, seed), category, `safety:${snapshot.safetyReason ?? action}`, priority, true);
  }

  if (eventType === "visibility_lost" || eventType === "workout_paused") {
    return createCandidate(pick(["Pause. Body lock lost.", "Reset the camera.", "Full body back in frame."], seed), category, "visibility:lost", "critical", true);
  }

  if (eventType === "camera_permission_needed") {
    return createCandidate(pick(["Enable camera to start.", "Camera access first.", "Turn camera on."], seed), category, "visibility:permission", "high", true);
  }

  if (eventType === "full_body_not_visible") {
    return createCandidate(pick(["Step back for body lock.", "Full body in frame.", "Hold still for tracking."], seed), category, "visibility:not_visible", priority, pendingCue.interrupt);
  }

  if (eventType === "full_body_visible") {
    return createCandidate(pick(["Body lock is ready.", "Tracking looks good.", "Good frame. Hold it."], seed), category, "visibility:visible", priority, false);
  }

  if (eventType === "ready_prompt") {
    return createCandidate(pick(["Confirm when ready.", "Get set, then confirm.", "Ready when you are."], seed), category, "structure:ready", priority, false);
  }

  if (eventType === "exercise_started" || eventType === "user_confirmed_ready") {
    return createCandidate(pick([
      `Start ${snapshot.exerciseName}. Set ${snapshot.setNumber}.`,
      `${snapshot.exerciseName}. Set ${snapshot.setNumber} starts.`,
      `Begin set ${snapshot.setNumber}.`
    ], seed), category, `structure:start:${snapshot.exerciseId}:${snapshot.setNumber}`, priority, false);
  }

  if (eventType === "next_exercise_started") {
    return createCandidate(pick([
      `Next: ${snapshot.exerciseName}.`,
      `${snapshot.exerciseName} is next.`,
      `New move: ${snapshot.exerciseName}.`
    ], seed), category, `structure:next:${snapshot.exerciseId}`, priority, false);
  }

  if (eventType === "set_completed") {
    return createCandidate(pick(["Set complete.", "Set done.", "Good set. Breathe."], seed), category, `structure:set_done:${snapshot.exerciseId}:${snapshot.setNumber}`, priority, false);
  }

  if (eventType === "rest_started") {
    const restText = snapshot.restRemainingSec > 0 ? `${snapshot.restRemainingSec} seconds` : "now";
    return createCandidate(pick([
      `Rest ${restText}.`,
      "Set done. Breathe.",
      "Take your rest."
    ], seed), category, `structure:rest:${snapshot.exerciseId}:${snapshot.setNumber}`, priority, false);
  }

  if (eventType === "rest_completed") {
    return createCandidate(pick(["Rest done. Get set.", "Rest complete. Reset.", "Back to position."], seed), category, "structure:rest_done", priority, false);
  }

  if (eventType === "workout_completed" || eventType === "session_completed") {
    return createCandidate(pick(["Workout complete. Cool down.", "Session complete. Breathe.", "Done for today. Recover."], seed), category, "structure:complete", "critical", false);
  }

  if (eventType === "bad_form_detected" || eventType === "tempo_too_fast") {
    const family = fault ? FAULT_CUE_FAMILIES[fault] : ["Reset your form.", "Clean up the next rep.", "Control the next rep."];
    return createCandidate(pick(family, seed), category, `form:${fault ?? "general"}`, priority, pendingCue.interrupt);
  }

  if (eventType === "fatigue_detected" || eventType === "rest_recommended") {
    return createCandidate(pick([
      "Control the next rep.",
      "Slow it down.",
      "Quality first.",
      "Take extra rest."
    ], seed), category, "fatigue:quality", "high", true);
  }

  if (eventType === "halfway_complete") {
    return createCandidate(pick(["Halfway. Stay smooth.", "Halfway there.", "Keep the rhythm."], seed), "encouragement", "encouragement:halfway", priority, false);
  }

  if (eventType === "rep_completed") {
    const remaining = snapshot.remainingReps;
    if (remaining !== null && remaining > 0 && remaining <= 3) {
      const word = numberWord(remaining);
      const lowerWord = word.toLowerCase();
      return createCandidate(pick([
        `${word} more.`,
        `Only ${lowerWord} left.`,
        `Finish these ${lowerWord}.`
      ], seed), category, `rep:remaining:${remaining}`, priority, false);
    }
    return createCandidate(pick(["Clean rep.", "That counted.", "Nice rep.", "Good rep."], seed), category, "rep:clean", priority, false);
  }

  return createCandidate(pick(["Stay controlled.", "Keep moving well.", "Smooth and steady."], seed), "encouragement", `encouragement:${eventType}`, "low", false);
}

function createCandidate(
  text: string,
  category: CueCategory,
  cueKey: string,
  priority: CoachVoiceCuePriority,
  interrupt: boolean
): VoiceCandidate {
  return { text, category, cueKey, priority, interrupt: interrupt || priority === "critical" };
}

function styleAllowsCandidate(
  candidate: VoiceCandidate,
  snapshot: CoachVoiceContextSnapshot,
  eventType: AiCoachEventType,
  style: CoachVoiceStyle
) {
  if (candidate.priority === "critical" || candidate.category !== "rep" || eventType !== "rep_completed") return true;
  const remaining = snapshot.remainingReps;
  if (remaining !== null && remaining <= 2) return true;
  if (snapshot.cleanReps <= 0) return false;
  if (style !== "calm" && snapshot.cleanReps === 1) return true;
  return snapshot.cleanReps % STYLE_REP_EVERY[style] === 0;
}

function isCoolingDown(
  state: CoachVoiceOrchestratorState,
  candidate: VoiceCandidate,
  style: CoachVoiceStyle,
  nowMs: number
) {
  const cooldownMs = CATEGORY_COOLDOWN_MS[style][candidate.category];
  const lastKeyAt = state.lastSpokenAtByKey[candidate.cueKey] ?? 0;
  const lastCategoryAt = state.lastSpokenAtByCategory[candidate.category] ?? 0;
  if (candidate.text === state.lastSelectedText && nowMs - state.lastSelectedAtMs < cooldownMs) return true;
  return nowMs - lastKeyAt < cooldownMs || nowMs - lastCategoryAt < Math.min(cooldownMs, 2500);
}

function createSpokenCue(
  pendingCue: PendingCoachCue,
  candidate: VoiceCandidate,
  snapshot: CoachVoiceContextSnapshot,
  style: CoachVoiceStyle,
  source: CoachVoiceSource,
  selectedAtMs: number
): SpokenCoachCue {
  return {
    id: `${pendingCue.id}-voice-${stableHash(`${candidate.text}:${selectedAtMs}`)}`,
    cueId: pendingCue.id,
    eventId: pendingCue.event.id,
    eventType: pendingCue.event.type,
    text: candidate.text,
    priority: candidate.priority,
    interrupt: candidate.interrupt,
    style,
    source,
    selectedAtMs,
    reason: candidate.cueKey,
    context: snapshot,
    deterministic: true
  };
}

function markSelected(
  state: CoachVoiceOrchestratorState,
  eventId: string,
  candidate: VoiceCandidate,
  sequence: number,
  nowMs: number
): CoachVoiceOrchestratorState {
  return {
    sequence,
    lastHandledEventId: eventId,
    lastSelectedText: candidate.text,
    lastSelectedAtMs: nowMs,
    lastSpokenAtByKey: {
      ...state.lastSpokenAtByKey,
      [candidate.cueKey]: nowMs
    },
    lastSpokenAtByCategory: {
      ...state.lastSpokenAtByCategory,
      [candidate.category]: nowMs
    }
  };
}

function advanceState(
  state: CoachVoiceOrchestratorState,
  eventId: string,
  sequence: number
): CoachVoiceOrchestratorState {
  return {
    ...state,
    sequence,
    lastHandledEventId: eventId
  };
}

function categoryForEvent(type: AiCoachEventType): CueCategory {
  if (type === "safety_stop") return "safety";
  if (type === "visibility_lost" || type === "workout_paused" || type === "camera_permission_needed" || type === "full_body_not_visible" || type === "full_body_visible") return "visibility";
  if (type === "bad_form_detected" || type === "tempo_too_fast") return "form";
  if (type === "fatigue_detected" || type === "rest_recommended") return "fatigue";
  if (type === "rep_completed") return "rep";
  if (type === "halfway_complete") return "encouragement";
  return "structure";
}

function toVoicePriority(priority: "low" | "normal" | "high" | "critical"): CoachVoiceCuePriority {
  return priority;
}

function pick(values: string[], seed: number) {
  return values[Math.abs(seed) % values.length];
}

function stableHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

function numberWord(value: number) {
  const words: Record<number, string> = {
    1: "One",
    2: "Two",
    3: "Three"
  };
  return words[value] ?? String(value);
}

function isFormFaultCode(value: unknown): value is FormFaultCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(FAULT_CUE_FAMILIES, value);
}

function providerAvailable(provider: VoiceSpeechProvider) {
  return provider.isAvailable ? provider.isAvailable() : true;
}
