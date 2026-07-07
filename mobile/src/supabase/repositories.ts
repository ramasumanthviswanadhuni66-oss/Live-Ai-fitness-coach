import { supabase } from "./client";
import {
  auditLogRow,
  dailyActivityRow,
  dataExportRequestRow,
  liveCoachEventRow,
  liveCoachSessionRow,
  longTermMetricRow,
  organizationMembershipRow,
  organizationRow,
  poseProviderDiagnosticsRow,
  subscriptionEntitlementRow,
  trainerClientRelationshipRow,
  trainingProgramRow,
  wellnessSummaryRow,
  workoutCompletionRow,
  workoutPlanRow
} from "./payloadMappers";
import type {
  AuditLogPayload,
  DailyActivityPayload,
  DataExportRequestPayload,
  LongTermMetricPayload,
  LiveCoachEventPayload,
  LiveCoachSpokenCuePayload,
  LiveCoachSessionPayload,
  OrganizationMembershipPayload,
  OrganizationPayload,
  PoseProviderDiagnosticsPayload,
  SubscriptionEntitlementPayload,
  TrainerClientRelationshipPayload,
  TrainingProgramPayload,
  UserProfilePayload,
  WellnessSummaryPayload,
  WorkoutAdaptationPayload,
  WorkoutCompletionPayload,
  WorkoutPlanRevisionPayload,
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
    .insert(workoutPlanRow(userId, payload))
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
    .upsert(dailyActivityRow(userId, activity))
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveLiveCoachSession(userId: string, payload: LiveCoachSessionPayload) {
  const { data, error } = await supabase
    .from("live_coach_sessions")
    .upsert(liveCoachSessionRow(userId, payload))
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveLiveCoachEvent(userId: string, payload: LiveCoachEventPayload) {
  const { data, error } = await supabase
    .from("live_coach_events")
    .insert(liveCoachEventRow(userId, payload))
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
    .insert(workoutCompletionRow(userId, payload))
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveWorkoutAdaptation(userId: string, payload: WorkoutAdaptationPayload) {
  const { data, error } = await supabase
    .from("workout_adaptations")
    .insert({
      user_id: userId,
      workout_plan_id: payload.workoutPlanId ?? null,
      session_id: payload.decision.sessionId,
      day_id: payload.decision.dayId,
      target_day_id: payload.decision.targetDayId ?? null,
      decision_id: payload.decision.decisionId,
      rule_id: payload.decision.ruleId,
      severity: payload.decision.severity,
      previous_plan_version: payload.previousPlanVersion,
      next_plan_version: payload.nextPlanVersion,
      reason_codes: payload.decision.reasonCodes,
      changed_items: payload.decision.changedItems,
      safety_notes: payload.decision.safetyNotes,
      summary: payload.decision.sessionSummary,
      explanation: payload.decision.explanation,
      created_at: payload.decision.createdAt
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveWorkoutPlanRevision(userId: string, payload: WorkoutPlanRevisionPayload) {
  const { data, error } = await supabase
    .from("workout_plan_revisions")
    .insert({
      user_id: userId,
      workout_plan_id: payload.workoutPlanId ?? null,
      previous_plan_version: payload.previousPlanVersion,
      next_plan_version: payload.nextPlanVersion,
      revision_number: payload.revision.revisionNumber,
      session_id: payload.revision.sessionId,
      day_id: payload.revision.dayId,
      target_day_id: payload.revision.targetDayId ?? null,
      changed_items: payload.revision.changedItems,
      revised_plan: payload.plan,
      explanation: payload.revision.explanation,
      created_at: payload.revision.createdAt
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function savePoseProviderDiagnostics(userId: string, payload: PoseProviderDiagnosticsPayload) {
  const { data, error } = await supabase
    .from("pose_provider_diagnostics")
    .insert(poseProviderDiagnosticsRow(userId, payload))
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

export async function saveSubscriptionEntitlement(userId: string, payload: SubscriptionEntitlementPayload) {
  const { data, error } = await supabase
    .from("subscription_entitlements")
    .upsert(subscriptionEntitlementRow(userId, payload), { onConflict: "user_id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveOrganization(ownerUserId: string, payload: OrganizationPayload) {
  const { data, error } = await supabase
    .from("organizations")
    .insert(organizationRow(ownerUserId, payload))
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveOrganizationMembership(userId: string, payload: OrganizationMembershipPayload) {
  const { data, error } = await supabase
    .from("organization_memberships")
    .upsert(organizationMembershipRow(userId, payload), { onConflict: "organization_id,user_id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveTrainerClientRelationship(payload: TrainerClientRelationshipPayload) {
  const { data, error } = await supabase
    .from("trainer_client_relationships")
    .upsert(trainerClientRelationshipRow(payload), { onConflict: "trainer_user_id,client_user_id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveTrainingProgram(authorUserId: string, payload: TrainingProgramPayload) {
  const { data, error } = await supabase
    .from("training_programs")
    .insert(trainingProgramRow(authorUserId, payload))
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveLongTermMetric(userId: string, payload: LongTermMetricPayload) {
  const { data, error } = await supabase
    .from("long_term_metrics")
    .insert(longTermMetricRow(userId, payload))
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveWellnessSummary(userId: string, payload: WellnessSummaryPayload) {
  const { data, error } = await supabase
    .from("wellness_summaries")
    .upsert(wellnessSummaryRow(userId, payload), { onConflict: "user_id,summary_date" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveAuditLog(userId: string, payload: AuditLogPayload) {
  const { data, error } = await supabase
    .from("audit_logs")
    .insert(auditLogRow(userId, payload))
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveDataExportRequest(userId: string, payload: DataExportRequestPayload) {
  const { data, error } = await supabase
    .from("data_export_requests")
    .upsert(dataExportRequestRow(userId, payload), { onConflict: "id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}
