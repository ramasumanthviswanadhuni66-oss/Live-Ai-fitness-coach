import { createRealtimeCoachSession } from "../supabase/edgeFunctions";
import type { CoachBrainContext, SpokenCoachCue } from "./types";

export const REALTIME_VOICE_GUARDRAIL_PROMPT =
  "You are only the voice of the deterministic fitness engine. Never invent reps, timers, exercise progress, form faults, fatigue, safety state, or workout status. Speak only from the provided context. If context is missing, say nothing.";

export type RealtimeCoachSessionResult = {
  mode: "realtime" | "fallback" | "unavailable";
  clientSecret?: string;
  expiresAt?: number;
  model?: string;
  error?: string;
  raw?: unknown;
};

export type PrepareRealtimeCoachSessionParams = {
  userId?: string;
  motivationStyle?: string;
  context?: CoachBrainContext;
};

export async function prepareRealtimeCoachSession(
  params: PrepareRealtimeCoachSessionParams
): Promise<RealtimeCoachSessionResult> {
  if (!params.userId) {
    return {
      mode: "fallback",
      error: "Supabase session is missing; using local text-to-speech fallback."
    };
  }

  try {
    const response = await createRealtimeCoachSession({
      userId: params.userId,
      motivationStyle: params.motivationStyle ?? "friendly, precise, motivating",
      context: params.context ?? null,
      guardrailPrompt: REALTIME_VOICE_GUARDRAIL_PROMPT
    });
    const clientSecret = extractRealtimeClientSecret(response);
    if (!clientSecret?.value) {
      return {
        mode: "fallback",
        raw: response,
        error: "Realtime client secret was not returned; using text-to-speech fallback."
      };
    }

    return {
      mode: "realtime",
      clientSecret: clientSecret.value,
      expiresAt: clientSecret.expiresAt,
      model: extractRealtimeModel(response),
      raw: response
    };
  } catch (error) {
    return {
      mode: "fallback",
      error: error instanceof Error ? error.message : "Realtime session could not be created."
    };
  }
}

export function buildRealtimeCuePrompt(cue: SpokenCoachCue) {
  return [
    REALTIME_VOICE_GUARDRAIL_PROMPT,
    "Paraphrase the selected cue only if you can preserve every fact exactly.",
    "Keep the result short, natural, and suitable to say during movement.",
    `Selected cue: ${cue.text}`,
    `Deterministic context: ${JSON.stringify(cue.context)}`
  ].join("\n");
}

export function canUseRealtimeAudioTransport() {
  const runtime = globalThis as unknown as {
    RTCPeerConnection?: unknown;
    navigator?: { mediaDevices?: { getUserMedia?: unknown } };
  };
  return Boolean(runtime.RTCPeerConnection && runtime.navigator?.mediaDevices?.getUserMedia);
}

export async function speakRealtimeCoachCue(_cue: SpokenCoachCue): Promise<void> {
  if (!canUseRealtimeAudioTransport()) {
    throw new Error("Realtime audio transport is unavailable in this mobile runtime.");
  }

  throw new Error("Realtime audio transport requires the native/WebRTC bridge to be connected.");
}

function extractRealtimeClientSecret(response: unknown): { value?: string; expiresAt?: number } | null {
  if (!response || typeof response !== "object") return null;
  const record = response as Record<string, unknown>;
  const candidates = [
    record.client_secret,
    (record.session as Record<string, unknown> | undefined)?.client_secret
  ];

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const secret = candidate as Record<string, unknown>;
    const value = typeof secret.value === "string" ? secret.value : undefined;
    const expiresAt = typeof secret.expires_at === "number" ? secret.expires_at : undefined;
    if (value) return { value, expiresAt };
  }

  return null;
}

function extractRealtimeModel(response: unknown) {
  if (!response || typeof response !== "object") return undefined;
  const record = response as Record<string, unknown>;
  const session = record.session;
  if (!session || typeof session !== "object") return undefined;
  const model = (session as Record<string, unknown>).model;
  return typeof model === "string" ? model : undefined;
}
