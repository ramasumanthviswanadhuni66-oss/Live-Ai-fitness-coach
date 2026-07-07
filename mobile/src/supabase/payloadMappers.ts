import type {
  AuditLogPayload,
  DailyActivityPayload,
  DataExportRequestPayload,
  LongTermMetricPayload,
  LiveCoachEventPayload,
  LiveCoachSessionPayload,
  OrganizationMembershipPayload,
  OrganizationPayload,
  PoseProviderDiagnosticsPayload,
  SubscriptionEntitlementPayload,
  TrainerClientRelationshipPayload,
  TrainingProgramPayload,
  WellnessSummaryPayload,
  WorkoutCompletionPayload,
  WorkoutPlanPayload
} from "./types";

export function workoutPlanRow(userId: string, payload: WorkoutPlanPayload) {
  return {
    user_id: userId,
    plan: payload.plan,
    status: payload.status ?? "active",
    source: payload.source ?? "mobile_deterministic_mvp",
    plan_version: payload.planVersion ?? String(payload.plan.planVersion ?? "2.0")
  };
}

export function dailyActivityRow(userId: string, activity: DailyActivityPayload) {
  return {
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
  };
}

export function liveCoachSessionRow(userId: string, payload: LiveCoachSessionPayload) {
  return {
    id: payload.sessionId,
    user_id: userId,
    workout_plan_id: payload.workoutPlanId ?? null,
    status: payload.status,
    started_at: payload.startedAt,
    completed_at: payload.completedAt ?? null,
    summary: payload.summary ?? {},
    report: payload.report ?? null,
    updated_at: new Date().toISOString()
  };
}

export function liveCoachEventRow(userId: string, payload: LiveCoachEventPayload) {
  return {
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
  };
}

export function workoutCompletionRow(userId: string, payload: WorkoutCompletionPayload) {
  return {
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
  };
}

export function poseProviderDiagnosticsRow(userId: string, payload: PoseProviderDiagnosticsPayload) {
  return {
    user_id: userId,
    workout_plan_id: payload.workoutPlanId ?? null,
    session_id: payload.sessionId,
    provider_name: payload.providerName,
    provider_version: payload.providerVersion,
    platform: payload.platform,
    status: payload.status,
    permission_state: payload.permissionState,
    camera_active: payload.cameraActive,
    frame_count: payload.frameCount,
    average_fps: payload.averageFps,
    average_latency_ms: payload.averageLatencyMs,
    max_latency_ms: payload.maxLatencyMs,
    dropped_frames: payload.droppedFrames,
    low_confidence_frames: payload.lowConfidenceFrames,
    stale_frames: payload.staleFrames,
    missing_joint_counts: payload.missingJointCounts,
    last_failure_reason: payload.lastFailureReason ?? null,
    diagnostics: payload.diagnostics,
    context: payload.context ?? {},
    created_at: payload.createdAt
  };
}

export function subscriptionEntitlementRow(userId: string, payload: SubscriptionEntitlementPayload) {
  return {
    user_id: userId,
    tier: payload.tier,
    status: payload.status,
    provider: payload.provider,
    current_period_ends_at: payload.currentPeriodEndsAt ?? null,
    capabilities: payload.capabilities,
    raw: payload.raw ?? {},
    updated_at: new Date().toISOString()
  };
}

export function organizationRow(ownerUserId: string, payload: OrganizationPayload) {
  return {
    owner_user_id: ownerUserId,
    name: payload.name,
    mode: payload.mode,
    settings: payload.settings ?? {},
    updated_at: new Date().toISOString()
  };
}

export function organizationMembershipRow(userId: string, payload: OrganizationMembershipPayload) {
  return {
    organization_id: payload.organizationId,
    user_id: userId,
    role: payload.role,
    status: payload.status,
    permissions: payload.permissions ?? [],
    updated_at: new Date().toISOString()
  };
}

export function trainerClientRelationshipRow(payload: TrainerClientRelationshipPayload) {
  return {
    trainer_user_id: payload.trainerUserId,
    client_user_id: payload.clientUserId,
    status: payload.status,
    permissions: payload.permissions,
    updated_at: new Date().toISOString()
  };
}

export function trainingProgramRow(authorUserId: string, payload: TrainingProgramPayload) {
  return {
    author_user_id: authorUserId,
    program: payload.program,
    visibility: payload.visibility,
    source: payload.source,
    author_role: payload.authorRole,
    status: payload.status ?? "active",
    updated_at: new Date().toISOString()
  };
}

export function longTermMetricRow(userId: string, payload: LongTermMetricPayload) {
  return {
    user_id: userId,
    metric_date: payload.metricDate,
    metric_type: payload.metricType,
    value: payload.value,
    unit: payload.unit ?? null,
    source: payload.source,
    context: payload.context ?? {}
  };
}

export function wellnessSummaryRow(userId: string, payload: WellnessSummaryPayload) {
  return {
    user_id: userId,
    summary_date: payload.summaryDate,
    nutrition: payload.nutrition ?? {},
    recovery: payload.recovery ?? {},
    sleep: payload.sleep ?? {},
    wearable: payload.wearable ?? {},
    readiness_adjustment: payload.readinessAdjustment,
    next_action: payload.nextAction,
    updated_at: new Date().toISOString()
  };
}

export function auditLogRow(userId: string, payload: AuditLogPayload) {
  return {
    user_id: userId,
    actor_user_id: payload.actorUserId ?? userId,
    event_type: payload.eventType,
    entity_type: payload.entityType,
    entity_id: payload.entityId ?? null,
    payload: payload.payload ?? {}
  };
}

export function dataExportRequestRow(userId: string, payload: DataExportRequestPayload) {
  return {
    id: payload.requestId,
    user_id: userId,
    export_format: payload.exportFormat,
    status: payload.status ?? "requested",
    scope: payload.scope,
    requested_at: payload.requestedAt
  };
}
