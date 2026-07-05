import { createRealtimeCoachSession } from "../supabase/edgeFunctions";
import type { CoachBrainContext } from "./types";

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
      context: params.context ?? null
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
