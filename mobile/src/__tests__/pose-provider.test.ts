import { describe, expect, test } from "vitest";

import {
  createPoseProviderDiagnostics,
  createTrackingFailurePoseFrame,
  evaluatePoseFrameTracking,
  isAppleVisionPoseProviderAvailable,
  normalizeIOSPoseLandmark,
  normalizeIOSPoseResult,
  poseSnapshotToDiagnosticsPayload,
  updatePoseDiagnosticsWithFrame
} from "../pose";
import type { PoseFrame, PoseLandmarkName } from "../coach/types";

const criticalJoints: PoseLandmarkName[] = [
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

function fullBodyFrame(timestampMs = 1000, confidence = 0.9): PoseFrame {
  return {
    timestampMs,
    source: "camera",
    landmarks: criticalJoints.reduce<PoseFrame["landmarks"]>((landmarks, joint, index) => {
      landmarks[joint] = {
        x: 0.1 + index * 0.08,
        y: 0.1 + index * 0.07,
        z: 0,
        visibility: confidence,
        score: confidence
      };
      return landmarks;
    }, {})
  };
}

describe("iOS pose provider bridge", () => {
  test("normalizes Apple Vision landmarks into app pose frames", () => {
    const frame = normalizeIOSPoseResult({
      timestampMs: 123,
      landmarks: {
        nose: { x: 0.5, y: 0.1, confidence: 0.9 },
        leftShoulder: { x: 0.35, y: 0.25, confidence: 0.8 },
        rightShoulder: { x: 0.65, y: 0.25, confidence: 0.8 }
      }
    });

    expect(frame.source).toBe("camera");
    expect(frame.landmarks.nose?.visibility).toBe(0.9);
    expect(frame.landmarks.left_shoulder?.x).toBe(0.35);
  });

  test("clamps and mirrors native landmark coordinates deterministically", () => {
    const point = normalizeIOSPoseLandmark({ x: -0.2, y: 1.4, confidence: 0.8 }, { mirrorX: true });

    expect(point?.x).toBe(1);
    expect(point?.y).toBe(1);
    expect(point?.visibility).toBe(0.8);
  });

  test("filters native landmarks below minimum confidence", () => {
    const point = normalizeIOSPoseLandmark({ x: 0.5, y: 0.5, confidence: 0.1 });

    expect(point).toBeNull();
  });

  test("evaluates full-body lock from critical joints and confidence", () => {
    const evaluation = evaluatePoseFrameTracking(fullBodyFrame(1000, 0.9), 1100);

    expect(evaluation.trackingActive).toBe(true);
    expect(evaluation.fullBodyVisible).toBe(true);
    expect(evaluation.failureReason).toBeUndefined();
  });

  test("marks missing critical joints as inactive tracking", () => {
    const frame = fullBodyFrame();
    delete frame.landmarks.left_ankle;

    const evaluation = evaluatePoseFrameTracking(frame, 1100);

    expect(evaluation.trackingActive).toBe(false);
    expect(evaluation.fullBodyVisible).toBe(false);
    expect(evaluation.missingParts).toContain("Feet");
    expect(evaluation.failureReason).toBe("missing_critical_joints");
  });

  test("detects stale frames before they can drive the engine", () => {
    const evaluation = evaluatePoseFrameTracking(fullBodyFrame(1000, 0.9), 3000);

    expect(evaluation.trackingActive).toBe(false);
    expect(evaluation.stale).toBe(true);
    expect(evaluation.failureReason).toBe("stale_frame");
  });

  test("updates diagnostics with FPS, latency, and low confidence counts", () => {
    let diagnostics = createPoseProviderDiagnostics({ startedAtMs: 1000, updatedAtMs: 1000 });
    diagnostics = updatePoseDiagnosticsWithFrame(diagnostics, fullBodyFrame(1000, 0.4), 12, 1010);
    diagnostics = updatePoseDiagnosticsWithFrame(diagnostics, fullBodyFrame(1100, 0.9), 18, 1120);

    expect(diagnostics.frameCount).toBe(2);
    expect(diagnostics.lowConfidenceFrameCount).toBe(1);
    expect(diagnostics.averageLatencyMs).toBe(15);
    expect(diagnostics.averageFps).toBeGreaterThan(0);
  });

  test("creates empty failure frames instead of placeholder successful tracking", () => {
    const frame = createTrackingFailurePoseFrame(1234);

    expect(frame.source).toBe("camera");
    expect(Object.keys(frame.landmarks)).toHaveLength(0);
    expect(evaluatePoseFrameTracking(frame, 1234).failureReason).toBe("missing_critical_joints");
  });

  test("builds diagnostics persistence payload shape", () => {
    const diagnostics = createPoseProviderDiagnostics({
      frameCount: 20,
      averageFps: 14.5,
      averageLatencyMs: 18,
      maxLatencyMs: 36,
      droppedFrameCount: 2,
      missingJointCounts: { Feet: 3 },
      lastFailureReason: "missing_critical_joints"
    });
    const payload = poseSnapshotToDiagnosticsPayload("session-1", {
      providerName: "AppleVisionPoseProvider",
      providerVersion: "0.7.0",
      platform: "ios",
      status: "tracking",
      cameraPermissionGranted: true,
      trackingActive: false,
      fullBodyVisible: false,
      confidence: 0.4,
      missingParts: ["Feet"],
      failureReason: "missing_critical_joints",
      diagnostics
    }, { outcome: "stopped" }, "2026-07-05T10:00:00Z");

    expect(payload.sessionId).toBe("session-1");
    expect(payload.providerName).toBe("AppleVisionPoseProvider");
    expect(payload.frameCount).toBe(20);
    expect(payload.missingJointCounts.Feet).toBe(3);
    expect(payload.lastFailureReason).toBe("missing_critical_joints");
    expect(payload.context?.outcome).toBe("stopped");
  });

  test("does not report Apple Vision as available when native module is missing", () => {
    expect(isAppleVisionPoseProviderAvailable()).toBe(false);
  });
});
