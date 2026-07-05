import type { Session } from "@supabase/supabase-js";

import { requireSupabaseConfig, supabase } from "./client";
import type { AuthCredentials } from "./types";

export async function getActiveSession() {
  requireSupabaseConfig();
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export function onAuthSessionChange(callback: (session: Session | null) => void) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(session));
  return () => data.subscription.unsubscribe();
}

export async function signUpWithEmail({ email, password }: AuthCredentials) {
  requireSupabaseConfig();
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
  if (error) throw error;
  return data;
}

export async function signInWithEmail({ email, password }: AuthCredentials) {
  requireSupabaseConfig();
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  requireSupabaseConfig();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
