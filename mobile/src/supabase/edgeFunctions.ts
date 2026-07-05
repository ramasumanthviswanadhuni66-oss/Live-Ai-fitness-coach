import { supabase } from "./client";

export async function generateWorkoutPlanWithSupabase(payload: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("generate-plan", {
    body: payload
  });
  if (error) throw error;
  return data;
}

export async function createRealtimeCoachSession(payload: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("realtime-session", {
    body: payload
  });
  if (error) throw error;
  return data;
}
