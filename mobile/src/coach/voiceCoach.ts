import type { CoachEvent, ExerciseAnalyzerState } from "./types";

export type VoiceCue = {
  text: string;
  priority: "low" | "normal" | "high";
  interrupt: boolean;
};

export type VoiceCoachBridge = {
  connect: () => Promise<void>;
  speak: (cue: VoiceCue) => Promise<void>;
  disconnect: () => Promise<void>;
};

export const REALTIME_SESSION_FUNCTION = "realtime-session";

export function cueFromEvents(events: CoachEvent[], state: ExerciseAnalyzerState, fallbackCue: string): VoiceCue {
  const safety = events.find((item) => item.type === "safety_stop");
  if (safety) return { text: safety.message, priority: "high", interrupt: true };

  const critical = events.find((item) => item.type === "form_warning" && item.payload?.severity === "critical");
  if (critical) return { text: critical.message, priority: "high", interrupt: true };

  const rest = events.find((item) => item.type === "rest_recommended");
  if (rest) return { text: rest.message, priority: "high", interrupt: true };

  const warning = events.find((item) => item.type === "form_warning");
  if (warning) return { text: warning.message, priority: "normal", interrupt: false };

  const rep = events.find((item) => item.type === "rep_completed");
  if (rep) return { text: `${state.cleanRepCount}. ${fallbackCue}`, priority: "normal", interrupt: false };

  const partial = events.find((item) => item.type === "partial_rep");
  if (partial) return { text: partial.message, priority: "normal", interrupt: false };

  const fatigue = events.find((item) => item.type === "fatigue_detected");
  if (fatigue) return { text: "Tempo is slowing. Take control of the next rep.", priority: "normal", interrupt: false };

  return { text: fallbackCue, priority: "low", interrupt: false };
}

export function createSilentVoiceBridge(): VoiceCoachBridge {
  return {
    connect: async () => undefined,
    speak: async () => undefined,
    disconnect: async () => undefined
  };
}
