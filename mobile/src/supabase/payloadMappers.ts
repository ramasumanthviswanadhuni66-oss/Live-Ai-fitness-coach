import type {
  DailyActivityPayload,
  LiveCoachEventPayload,
  LiveCoachSessionPayload,
  PoseProviderDiagnosticsPayload,
  WorkoutCompletionPayload,
  WorkoutPlanPayload
} from "./types";

export function workoutPlanRow(userId: string, payload: WorkoutPlanPayload) {
  return {
    user_id: userId,
    plan: payload.plan,
    status: payload.status ?? "active",
    source: payload.source ?? "mobile_deterministic_mvp",
    plan_version: payload.planVersion ?? String(payload.plan.planVersion ?? "1.0")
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
