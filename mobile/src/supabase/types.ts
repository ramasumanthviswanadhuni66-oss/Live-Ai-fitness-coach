import type {
  AdaptationDecision,
  AiCoachEvent,
  CoachBrainContext,
  CoachVoiceSource,
  PlanRevisionSummary,
  SessionReport,
  SpokenCoachCue
} from "../coach/types";
import type { PoseProviderDiagnosticsPersistencePayload } from "../pose";

export type JsonRecord = Record<string, unknown>;

export type AuthCredentials = {
  email: string;
  password: string;
};

export type UserProfilePayload = {
  profile: JsonRecord;
  metrics: JsonRecord;
  onboarding: JsonRecord;
  fitnessGoal?: string;
  fitnessLevel?: string;
  motivationStyle?: string;
};

export type WorkoutPlanPayload = {
  plan: JsonRecord;
  status?: "active" | "archived" | "draft";
  source?: string;
  planVersion?: string;
};

export type DailyActivityPayload = {
  id: string;
  activityDate: string;
  activityType: string;
  category?: string;
  durationMinutes: number;
  calories?: number;
  distance?: number;
  steps?: number;
  startTime?: string;
  endTime?: string;
  summary?: string;
  raw: JsonRecord;
};

export type LiveCoachSessionPayload = {
  sessionId: string;
  status: "setup" | "active" | "paused" | "completed";
  startedAt: string;
  completedAt?: string;
  workoutPlanId?: string;
  summary?: JsonRecord;
  report?: SessionReport;
};

export type LiveCoachEventPayload = {
  sessionId: string;
  event: AiCoachEvent;
  context?: CoachBrainContext;
  spokenText?: string;
  source?: "ai_brain" | "fallback" | CoachVoiceSource;
};

export type LiveCoachSpokenCuePayload = {
  sessionId: string;
  cue: SpokenCoachCue;
  event?: AiCoachEvent;
  context?: CoachBrainContext;
};

export type WorkoutCompletionPayload = {
  workoutPlanId?: string;
  completedOn: string;
  weekNumber?: number;
  dayNumber?: number;
  dayId?: string;
  sessionId?: string;
  planVersion?: string;
  status?: "completed" | "partial" | "skipped";
  summary?: JsonRecord;
};

export type WorkoutAdaptationPayload = {
  decision: AdaptationDecision;
  previousPlanVersion: string;
  nextPlanVersion: string;
  workoutPlanId?: string;
};

export type WorkoutPlanRevisionPayload = {
  workoutPlanId?: string;
  previousPlanVersion: string;
  nextPlanVersion: string;
  revision: PlanRevisionSummary;
  plan: JsonRecord;
};

export type PoseProviderDiagnosticsPayload = PoseProviderDiagnosticsPersistencePayload & {
  workoutPlanId?: string;
};

export type SubscriptionEntitlementPayload = {
  tier: string;
  status: string;
  provider: string;
  currentPeriodEndsAt?: string;
  capabilities: string[];
  raw?: JsonRecord;
};

export type OrganizationPayload = {
  name: string;
  mode: "family" | "trainer" | "enterprise";
  settings?: JsonRecord;
};

export type OrganizationMembershipPayload = {
  organizationId: string;
  role: string;
  status: string;
  permissions?: string[];
};

export type TrainerClientRelationshipPayload = {
  trainerUserId: string;
  clientUserId: string;
  status: string;
  permissions: string[];
};

export type TrainingProgramPayload = {
  program: JsonRecord;
  visibility: string;
  source: string;
  authorRole: string;
  status?: "draft" | "active" | "archived";
};

export type LongTermMetricPayload = {
  metricDate: string;
  metricType: string;
  value: number;
  unit?: string;
  source: string;
  context?: JsonRecord;
};

export type WellnessSummaryPayload = {
  summaryDate: string;
  nutrition?: JsonRecord;
  recovery?: JsonRecord;
  sleep?: JsonRecord;
  wearable?: JsonRecord;
  readinessAdjustment: number;
  nextAction: string;
};

export type AuditLogPayload = {
  eventType: string;
  actorUserId?: string;
  entityType: string;
  entityId?: string;
  payload?: JsonRecord;
};

export type DataExportRequestPayload = {
  requestId: string;
  exportFormat: "json" | "csv";
  status?: "requested" | "processing" | "completed" | "failed";
  scope: string[];
  requestedAt: string;
};
