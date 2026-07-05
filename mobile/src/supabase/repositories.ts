import { supabase } from "./client";
import type {
  DailyActivityPayload,
  LiveCoachEventPayload,
  LiveCoachSpokenCuePayload,
  LiveCoachSessionPayload,
  UserProfilePayload,
  WorkoutCompletionPayload,
  WorkoutPlanPayload
} from "./types";

export async function fetchUserProfile(userId: string) {
  const { data, error } = await supabase
    .from("user_profiles")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function upsertUserProfile(userId: string, payload: UserProfilePayload) {
  const { data, error } = await supabase
    .from("user_profiles")
    .upsert({
      user_id: userId,
      profile: payload.profile,
      metrics: payload.metrics,
      onboarding: payload.onboarding,
      fitness_goal: payload.fitnessGoal ?? null,
      fitness_level: payload.fitnessLevel ?? null,
      motivation_style: payload.motivationStyle ?? "friendly coach",
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchActiveWorkoutPlan(userId: string) {
  const { data, error } = await supabase
    .from("workout_plans")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveWorkoutPlan(userId: string, payload: WorkoutPlanPayload) {
  const { data, error } = await supabase
    .from("workout_plans")
    .insert({
      user_id: userId,
      plan: payload.plan,
      status: payload.status ?? "active",
      source: payload.source ?? "mobile_deterministic_mvp",
      plan_version: payload.planVersion ?? String(payload.plan.planVersion ?? "0.5")
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchDailyActivities(userId: string) {
  const { data, error } = await supabase
    .from("daily_activities")
    .select("*")
    .eq("user_id", userId)
    .order("activity_date", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function saveDailyActivity(userId: string, activity: DailyActivityPayload) {
  const { data, error } = await supabase
    .from("daily_activities")
    .upsert({
      id: activity.id,
      user_id: userId,
      activity_date: activity.activityDate,
      activity_type: activity.activityType,
      category: activity.category ?? null,
      duration_minutes: activity.durationMinutes,
      calories: activity.calories ?? null,
      distance: activity.distance ?? null,
      steps: activity.steps ?? null,
      start_time: activity.startTime ?? null,
      end_time: activity.endTime ?? null,
      summary: activity.summary ?? null,
      raw: activity.raw
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveLiveCoachSession(userId: string, payload: LiveCoachSessionPayload) {
  const { data, error } = await supabase
    .from("live_coach_sessions")
    .upsert({
      id: payload.sessionId,
      user_id: userId,
      workout_plan_id: payload.workoutPlanId ?? null,
      status: payload.status,
      started_at: payload.startedAt,
      completed_at: payload.completedAt ?? null,
      summary: payload.summary ?? {},
      report: payload.report ?? null,
      updated_at: new Date().toISOString()
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveLiveCoachEvent(userId: string, payload: LiveCoachEventPayload) {
  const { data, error } = await supabase
    .from("live_coach_events")
    .insert({
      user_id: userId,
      session_id: payload.sessionId,
      event_id: payload.event.id,
      type: payload.event.type,
      priority: payload.event.priority,
      description: payload.event.description,
      payload: {
        ...(payload.event.payload ?? {}),
        context: payload.context ?? null,
        spokenText: payload.spokenText ?? null,
        source: payload.source ?? "fallback"
      },
      occurred_at_ms: payload.event.timestampMs
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveSpokenCoachCue(userId: string, payload: LiveCoachSpokenCuePayload) {
  const { data, error } = await supabase
    .from("live_coach_events")
    .insert({
      user_id: userId,
      session_id: payload.sessionId,
      event_id: payload.cue.eventId,
      type: payload.cue.eventType,
      priority: payload.cue.priority,
      description: payload.cue.text,
      payload: {
        spokenCue: {
          id: payload.cue.id,
          cueId: payload.cue.cueId,
          text: payload.cue.text,
          source: payload.cue.source,
          eventType: payload.cue.eventType,
          priority: payload.cue.priority,
          style: payload.cue.style,
          interrupt: payload.cue.interrupt,
          reason: payload.cue.reason,
          selectedAtMs: payload.cue.selectedAtMs,
          spokenAtMs: payload.cue.spokenAtMs ?? null,
          deterministic: payload.cue.deterministic
        },
        contextSnapshot: payload.cue.context,
        eventPayload: payload.event?.payload ?? null,
        brainContext: payload.context ?? null
      },
      occurred_at_ms: payload.cue.spokenAtMs ?? payload.cue.selectedAtMs
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchWorkoutCompletions(userId: string) {
  const { data, error } = await supabase
    .from("workout_completions")
    .select("*")
    .eq("user_id", userId)
    .order("completed_on", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function saveWorkoutCompletion(userId: string, payload: WorkoutCompletionPayload) {
  const { data, error } = await supabase
    .from("workout_completions")
    .insert({
      user_id: userId,
      workout_plan_id: payload.workoutPlanId ?? null,
      completed_on: payload.completedOn,
      week_number: payload.weekNumber ?? null,
      day_number: payload.dayNumber ?? null,
      day_id: payload.dayId ?? null,
      session_id: payload.sessionId ?? null,
      plan_version: payload.planVersion ?? null,
      status: payload.status ?? "completed",
      summary: payload.summary ?? {}
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function trackAnalyticsEvent(userId: string, name: string, payload: Record<string, unknown> = {}) {
  const { error } = await supabase
    .from("analytics_events")
    .insert({
      user_id: userId,
      name,
      payload
    });
  if (error) throw error;
}
