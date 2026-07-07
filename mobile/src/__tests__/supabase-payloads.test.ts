import { describe, expect, test } from "vitest";

import {
  auditLogRow,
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
} from "../supabase/payloadMappers";
import type { AiCoachEvent } from "../coach/types";

describe("Supabase launch payload mappers", () => {
  test("maps active workout plans with launch schema version fallback", () => {
    const row = workoutPlanRow("user-1", {
      plan: { planLengthWeeks: 12 },
      source: "mobile_deterministic_fallback"
    });

    expect(row.user_id).toBe("user-1");
    expect(row.status).toBe("active");
    expect(row.plan_version).toBe("2.0");
    expect(row.source).toBe("mobile_deterministic_fallback");
  });

  test("maps workout completion summary for dashboard recovery", () => {
    const row = workoutCompletionRow("user-1", {
      workoutPlanId: "plan-1",
      completedOn: "2026-07-06",
      weekNumber: 1,
      dayNumber: 2,
      dayId: "week-1-day-2",
      sessionId: "session-1",
      planVersion: "2.0",
      summary: {
        report: {
          cleanReps: 12,
          partialReps: 1,
          nextPlanAction: "Repeat safely"
        }
      }
    });

    expect(row.workout_plan_id).toBe("plan-1");
    expect(row.status).toBe("completed");
    expect(row.summary.report).toMatchObject({ cleanReps: 12, partialReps: 1 });
  });

  test("maps live coach session without requiring report payload", () => {
    const row = liveCoachSessionRow("user-1", {
      sessionId: "session-1",
      status: "completed",
      startedAt: "2026-07-06T10:00:00Z",
      completedAt: "2026-07-06T10:30:00Z",
      summary: { phase: "completed" }
    });

    expect(row.id).toBe("session-1");
    expect(row.user_id).toBe("user-1");
    expect(row.report).toBeNull();
    expect(row.summary.phase).toBe("completed");
  });

  test("maps live coach events with deterministic voice context", () => {
    const event: AiCoachEvent = {
      id: "event-1",
      type: "rep_completed",
      priority: "normal",
      timestampMs: 1234,
      description: "Clean rep",
      payload: { repCount: 1 }
    };
    const row = liveCoachEventRow("user-1", {
      sessionId: "session-1",
      event,
      spokenText: "Clean rep.",
      source: "expo_speech"
    });

    expect(row.event_id).toBe("event-1");
    expect(row.payload.spokenText).toBe("Clean rep.");
    expect(row.payload.source).toBe("expo_speech");
  });

  test("maps pose diagnostics for failed or degraded launch sessions", () => {
    const row = poseProviderDiagnosticsRow("user-1", {
      sessionId: "session-1",
      workoutPlanId: "plan-1",
      providerName: "AppleVisionPoseProvider",
      providerVersion: "0.7.0",
      platform: "ios",
      status: "tracking",
      permissionState: "granted",
      cameraActive: true,
      frameCount: 120,
      averageFps: 17.5,
      averageLatencyMs: 24,
      maxLatencyMs: 48,
      droppedFrames: 3,
      lowConfidenceFrames: 5,
      staleFrames: 1,
      missingJointCounts: { Feet: 2 },
      lastFailureReason: "missing_critical_joints",
      diagnostics: { thermalState: "nominal" },
      context: { outcome: "completed" },
      createdAt: "2026-07-06T10:30:00Z"
    });

    expect(row.provider_name).toBe("AppleVisionPoseProvider");
    expect(row.frame_count).toBe(120);
    expect(row.missing_joint_counts.Feet).toBe(2);
    expect(row.context.outcome).toBe("completed");
  });

  test("maps mature product entitlement and organization payloads", () => {
    const entitlement = subscriptionEntitlementRow("user-1", {
      tier: "pro",
      status: "active",
      provider: "local",
      capabilities: ["custom_programs", "long_term_analytics"]
    });
    const organization = organizationRow("owner-1", {
      name: "Family plan",
      mode: "family"
    });
    const membership = organizationMembershipRow("user-1", {
      organizationId: "org-1",
      role: "member",
      status: "active",
      permissions: ["view_progress"]
    });
    const trainerClient = trainerClientRelationshipRow({
      trainerUserId: "trainer-1",
      clientUserId: "client-1",
      status: "active",
      permissions: ["assign_programs"]
    });

    expect(entitlement.tier).toBe("pro");
    expect(entitlement.user_id).toBe("user-1");
    expect(organization.owner_user_id).toBe("owner-1");
    expect(membership.organization_id).toBe("org-1");
    expect(trainerClient.trainer_user_id).toBe("trainer-1");
  });

  test("maps mature product program, metrics, wellness, audit, and export payloads", () => {
    const program = trainingProgramRow("trainer-1", {
      visibility: "private",
      source: "trainer_assigned",
      authorRole: "trainer",
      program: { id: "program-1", title: "Foundation" }
    });
    const metric = longTermMetricRow("user-1", {
      metricDate: "2026-07-06",
      metricType: "average_form_score",
      value: 91,
      unit: "score",
      source: "live_coach"
    });
    const wellness = wellnessSummaryRow("user-1", {
      summaryDate: "2026-07-06",
      readinessAdjustment: -2,
      nextAction: "extend_rest",
      sleep: { durationHours: 5.5 }
    });
    const audit = auditLogRow("user-1", {
      eventType: "plan_revised",
      entityType: "workout_plan",
      entityId: "plan-1",
      payload: { reason: "fatigue" }
    });
    const exportRequest = dataExportRequestRow("user-1", {
      requestId: "export-1",
      exportFormat: "json",
      scope: ["profile", "sessions"],
      requestedAt: "2026-07-06T10:00:00Z"
    });

    expect(program.author_user_id).toBe("trainer-1");
    expect(metric.metric_type).toBe("average_form_score");
    expect(wellness.next_action).toBe("extend_rest");
    expect(audit.event_type).toBe("plan_revised");
    expect(exportRequest.status).toBe("requested");
  });
});
