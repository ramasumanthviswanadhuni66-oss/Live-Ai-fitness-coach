import type { PoseFrame, PoseLandmarkName } from "../coach/types";

import type { PoseProviderSnapshot, PoseProviderStatus } from "./PoseProvider";

export type PoseProviderPermissionState = "unknown" | "not_requested" | "granted" | "denied";

export type PoseProviderFailureReason =
  | "provider_unavailable"
  | "permission_denied"
  | "camera_inactive"
  | "missing_critical_joints"
  | "low_confidence"
  | "stale_frame"
  | "low_fps"
  | "native_error"
  | "thermal_pressure"
  | "unknown";

export type PoseProviderDiagnostics = {
  providerName: string;
  providerVersion: string;
  platform: "ios" | "mock";
  permissionState: PoseProviderPermissionState;
  cameraActive: boolean;
  frameCount: number;
  emittedFrameCount: number;
  droppedFrameCount: number;
  lowConfidenceFrameCount: number;
  staleFrameCount: number;
  missingJointCounts: Record<string, number>;
  averageFps: number;
  averageLatencyMs: number;
  maxLatencyMs: number;
  lastFrameTimestampMs?: number;
  lastFrameAgeMs: number;
  lastFailureReason?: PoseProviderFailureReason;
  thermalState?: string;
  startedAtMs: number;
  updatedAtMs: number;
  recentFrameIntervalsMs: number[];
};

export type PoseTrackingThresholds = {
  minConfidence: number;
  staleFrameMs: number;
  minFps: number;
};

export type PoseTrackingEvaluation = {
  status: PoseProviderStatus;
  trackingActive: boolean;
  fullBodyVisible: boolean;
  confidence: number;
  missingParts: string[];
  stale: boolean;
  lowFps: boolean;
  failureReason?: PoseProviderFailureReason;
};

export type PoseProviderDiagnosticsPersistencePayload = {
  sessionId: string;
  providerName: string;
  providerVersion: string;
  platform: string;
  status: PoseProviderStatus;
  permissionState: PoseProviderPermissionState;
  cameraActive: boolean;
  frameCount: number;
  averageFps: number;
  averageLatencyMs: number;
  maxLatencyMs: number;
  droppedFrames: number;
  lowConfidenceFrames: number;
  staleFrames: number;
  missingJointCounts: Record<string, number>;
  lastFailureReason?: PoseProviderFailureReason;
  diagnostics: Record<string, unknown>;
  context?: Record<string, unknown>;
  createdAt: string;
};

export const PRODUCTION_POSE_THRESHOLDS: PoseTrackingThresholds = {
  minConfidence: 0.55,
  staleFrameMs: 750,
  minFps: 8
};

const CRITICAL_JOINTS: PoseLandmarkName[] = [
  "nose",
  "left_shoulder",
  "right_shoulder",
  "left_hip",
  "right_hip",
  "left_knee",
  "right_knee",
  "left_ankle",
  "right_ankle"
];

const BODY_PARTS: Array<{ label: string; joints: PoseLandmarkName[] }> = [
  { label: "Head", joints: ["nose"] },
  { label: "Shoulders", joints: ["left_shoulder", "right_shoulder"] },
  { label: "Hips", joints: ["left_hip", "right_hip"] },
  { label: "Knees", joints: ["left_knee", "right_knee"] },
  { label: "Feet", joints: ["left_ankle", "right_ankle"] }
];

export function createPoseProviderDiagnostics(
  overrides: Partial<PoseProviderDiagnostics> = {}
): PoseProviderDiagnostics {
  const nowMs = Date.now();
  return {
    providerName: "AppleVisionPoseProvider",
    providerVersion: "0.7.0",
    platform: "ios",
    permissionState: "unknown",
    cameraActive: false,
    frameCount: 0,
    emittedFrameCount: 0,
    droppedFrameCount: 0,
    lowConfidenceFrameCount: 0,
    staleFrameCount: 0,
    missingJointCounts: {},
    averageFps: 0,
    averageLatencyMs: 0,
    maxLatencyMs: 0,
    lastFrameAgeMs: 0,
    startedAtMs: nowMs,
    updatedAtMs: nowMs,
    recentFrameIntervalsMs: [],
    ...overrides
  };
}

export function updatePoseDiagnosticsWithFrame(
  diagnostics: PoseProviderDiagnostics,
  frame: PoseFrame,
  latencyMs = 0,
  nowMs = Date.now(),
  thresholds: PoseTrackingThresholds = PRODUCTION_POSE_THRESHOLDS
): PoseProviderDiagnostics {
  const evaluation = evaluatePoseFrameTracking(frame, nowMs, thresholds, diagnostics);
  const previousFrameCount = diagnostics.frameCount;
  const nextFrameCount = previousFrameCount + 1;
  const nextIntervals = diagnostics.lastFrameTimestampMs
    ? [...diagnostics.recentFrameIntervalsMs, Math.max(0, frame.timestampMs - diagnostics.lastFrameTimestampMs)].slice(-20)
    : diagnostics.recentFrameIntervalsMs;
  const nextLatencyAverage = Math.round(((diagnostics.averageLatencyMs * previousFrameCount) + latencyMs) / nextFrameCount);
  const missingJointCounts = { ...diagnostics.missingJointCounts };
  for (const part of evaluation.missingParts) {
    missingJointCounts[part] = (missingJointCounts[part] ?? 0) + 1;
  }

  return {
    ...diagnostics,
    permissionState: "granted",
    cameraActive: true,
    frameCount: nextFrameCount,
    emittedFrameCount: diagnostics.emittedFrameCount + 1,
    lowConfidenceFrameCount: diagnostics.lowConfidenceFrameCount + (evaluation.confidence < thresholds.minConfidence ? 1 : 0),
    staleFrameCount: diagnostics.staleFrameCount + (evaluation.stale ? 1 : 0),
    missingJointCounts,
    averageFps: estimateAverageFps(nextIntervals, diagnostics.startedAtMs, nowMs, nextFrameCount),
    averageLatencyMs: nextLatencyAverage,
    maxLatencyMs: Math.max(diagnostics.maxLatencyMs, Math.round(latencyMs)),
    lastFrameTimestampMs: frame.timestampMs,
    lastFrameAgeMs: Math.max(0, nowMs - frame.timestampMs),
    lastFailureReason: evaluation.failureReason ?? diagnostics.lastFailureReason,
    updatedAtMs: nowMs,
    recentFrameIntervalsMs: nextIntervals
  };
}

export function updatePoseDiagnosticsFromSnapshot(
  diagnostics: PoseProviderDiagnostics,
  snapshot: Partial<PoseProviderSnapshot>,
  nowMs = Date.now()
): PoseProviderDiagnostics {
  const permissionState = snapshot.cameraPermissionGranted === true
    ? "granted"
    : snapshot.status === "error" && snapshot.message?.toLowerCase().includes("permission")
      ? "denied"
      : diagnostics.permissionState;

  return {
    ...diagnostics,
    permissionState,
    cameraActive: snapshot.status === "camera_ready" || snapshot.status === "tracking" || diagnostics.cameraActive,
    droppedFrameCount: snapshot.diagnostics?.droppedFrameCount ?? diagnostics.droppedFrameCount,
    lowConfidenceFrameCount: snapshot.diagnostics?.lowConfidenceFrameCount ?? diagnostics.lowConfidenceFrameCount,
    staleFrameCount: snapshot.diagnostics?.staleFrameCount ?? diagnostics.staleFrameCount,
    averageFps: snapshot.diagnostics?.averageFps ?? diagnostics.averageFps,
    averageLatencyMs: snapshot.diagnostics?.averageLatencyMs ?? diagnostics.averageLatencyMs,
    maxLatencyMs: snapshot.diagnostics?.maxLatencyMs ?? diagnostics.maxLatencyMs,
    missingJointCounts: snapshot.diagnostics?.missingJointCounts ?? diagnostics.missingJointCounts,
    thermalState: snapshot.diagnostics?.thermalState ?? diagnostics.thermalState,
    lastFailureReason: snapshot.failureReason ?? snapshot.diagnostics?.lastFailureReason ?? diagnostics.lastFailureReason,
    updatedAtMs: nowMs
  };
}

export function evaluatePoseFrameTracking(
  frame: PoseFrame,
  nowMs = Date.now(),
  thresholds: PoseTrackingThresholds = PRODUCTION_POSE_THRESHOLDS,
  diagnostics?: PoseProviderDiagnostics
): PoseTrackingEvaluation {
  const confidence = averageCriticalJointConfidence(frame);
  const missingParts = missingBodyParts(frame);
  const stale = Math.max(0, nowMs - frame.timestampMs) > thresholds.staleFrameMs;
  const lowFps = diagnostics ? diagnostics.frameCount >= 4 && diagnostics.averageFps > 0 && diagnostics.averageFps < thresholds.minFps : false;
  const fullBodyVisible = missingParts.length === 0 && confidence >= thresholds.minConfidence && !stale && !lowFps;
  const trackingActive = confidence >= thresholds.minConfidence && !stale && missingParts.length === 0 && !lowFps;
  const failureReason = stale
    ? "stale_frame"
    : lowFps
      ? "low_fps"
      : missingParts.length
        ? "missing_critical_joints"
        : confidence < thresholds.minConfidence
          ? "low_confidence"
          : undefined;

  return {
    status: trackingActive ? "tracking" : "camera_ready",
    trackingActive,
    fullBodyVisible,
    confidence,
    missingParts,
    stale,
    lowFps,
    failureReason
  };
}

export function createTrackingFailurePoseFrame(timestampMs = Date.now()): PoseFrame {
  return {
    timestampMs,
    source: "camera",
    landmarks: {}
  };
}

export function poseProviderStatusMessage(snapshot: PoseProviderSnapshot) {
  if (snapshot.status === "not_available") return snapshot.message ?? "Apple Vision native provider is not available in this build.";
  if (snapshot.status === "error") return snapshot.message ?? "Apple Vision pose tracking reported an error.";
  if (snapshot.failureReason === "stale_frame") return "Pose tracking is stale. Hold still in frame while tracking recovers.";
  if (snapshot.failureReason === "low_fps") return "Pose tracking frame rate is low. Close other apps or let the phone cool down.";
  if (snapshot.failureReason === "missing_critical_joints") return `Still need: ${snapshot.missingParts.join(", ")}.`;
  if (snapshot.failureReason === "low_confidence") return "Lighting or angle is reducing pose confidence.";
  if (snapshot.trackingActive) return "Apple Vision pose tracking active.";
  return snapshot.message ?? "Apple Vision is checking body visibility.";
}

export function poseSnapshotToDiagnosticsPayload(
  sessionId: string,
  snapshot: PoseProviderSnapshot,
  context: Record<string, unknown> = {},
  createdAt = new Date().toISOString()
): PoseProviderDiagnosticsPersistencePayload {
  const diagnostics = snapshot.diagnostics ?? createPoseProviderDiagnostics({
    providerName: snapshot.providerName,
    providerVersion: snapshot.providerVersion,
    platform: snapshot.platform
  });
  return {
    sessionId,
    providerName: snapshot.providerName,
    providerVersion: snapshot.providerVersion,
    platform: snapshot.platform,
    status: snapshot.status,
    permissionState: diagnostics.permissionState,
    cameraActive: diagnostics.cameraActive,
    frameCount: diagnostics.frameCount,
    averageFps: diagnostics.averageFps,
    averageLatencyMs: diagnostics.averageLatencyMs,
    maxLatencyMs: diagnostics.maxLatencyMs,
    droppedFrames: diagnostics.droppedFrameCount,
    lowConfidenceFrames: diagnostics.lowConfidenceFrameCount,
    staleFrames: diagnostics.staleFrameCount,
    missingJointCounts: diagnostics.missingJointCounts,
    lastFailureReason: snapshot.failureReason ?? diagnostics.lastFailureReason,
    diagnostics: diagnostics as unknown as Record<string, unknown>,
    context,
    createdAt
  };
}

function missingBodyParts(frame: PoseFrame) {
  return BODY_PARTS
    .filter((part) => part.joints.some((joint) => !frame.landmarks[joint] || (frame.landmarks[joint]?.visibility ?? frame.landmarks[joint]?.score ?? 0) <= 0))
    .map((part) => part.label);
}

function averageCriticalJointConfidence(frame: PoseFrame) {
  const values = CRITICAL_JOINTS
    .map((joint) => frame.landmarks[joint])
    .filter(Boolean)
    .map((point) => point?.visibility ?? point?.score ?? 0);
  if (!values.length) return 0;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
}

function estimateAverageFps(intervals: number[], startedAtMs: number, nowMs: number, frameCount: number) {
  if (intervals.length) {
    const averageInterval = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
    return Math.round((1000 / Math.max(1, averageInterval)) * 10) / 10;
  }
  const elapsedSec = Math.max(1, (nowMs - startedAtMs) / 1000);
  return Math.round((frameCount / elapsedSec) * 10) / 10;
}
