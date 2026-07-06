import type { PoseFrame, PoseLandmark, PoseLandmarkName } from "../coach/types";

import { createUnavailablePoseSnapshot, type PoseProvider, type PoseProviderListener, type PoseProviderSnapshot } from "./PoseProvider";
import type { PoseProviderDiagnostics } from "./poseDiagnostics";

export type IOSPoseLandmarkName =
  | "nose"
  | "leftShoulder"
  | "rightShoulder"
  | "leftElbow"
  | "rightElbow"
  | "leftWrist"
  | "rightWrist"
  | "leftHip"
  | "rightHip"
  | "leftKnee"
  | "rightKnee"
  | "leftAnkle"
  | "rightAnkle";

export type IOSPoseLandmark = {
  x: number;
  y: number;
  z?: number;
  confidence?: number;
};

export type IOSPoseResult = {
  timestampMs: number;
  landmarks: Partial<Record<IOSPoseLandmarkName, IOSPoseLandmark>>;
  diagnostics?: PoseProviderDiagnostics;
};

export type IOSPoseNormalizationOptions = {
  mirrorX?: boolean;
  minConfidence?: number;
};

const LANDMARK_MAP: Record<IOSPoseLandmarkName, PoseLandmarkName> = {
  nose: "nose",
  leftShoulder: "left_shoulder",
  rightShoulder: "right_shoulder",
  leftElbow: "left_elbow",
  rightElbow: "right_elbow",
  leftWrist: "left_wrist",
  rightWrist: "right_wrist",
  leftHip: "left_hip",
  rightHip: "right_hip",
  leftKnee: "left_knee",
  rightKnee: "right_knee",
  leftAnkle: "left_ankle",
  rightAnkle: "right_ankle"
};

export function normalizeIOSPoseLandmark(source: IOSPoseLandmark, options: IOSPoseNormalizationOptions = {}): PoseLandmark | null {
  const confidence = source.confidence ?? 0;
  if (confidence < (options.minConfidence ?? 0.2)) return null;
  const normalizedX = clampUnit(options.mirrorX ? 1 - source.x : source.x);
  return {
    x: normalizedX,
    y: clampUnit(source.y),
    z: source.z ?? 0,
    visibility: confidence,
    score: confidence
  };
}

export function normalizeIOSPoseResult(result: IOSPoseResult, options: IOSPoseNormalizationOptions = {}): PoseFrame {
  const landmarks: PoseFrame["landmarks"] = {};
  for (const [iosName, appName] of Object.entries(LANDMARK_MAP) as Array<[IOSPoseLandmarkName, PoseLandmarkName]>) {
    const source = result.landmarks[iosName];
    if (!source) continue;
    const point = normalizeIOSPoseLandmark(source, options);
    if (!point) continue;
    landmarks[appName] = point;
  }

  return {
    timestampMs: result.timestampMs,
    source: "camera",
    landmarks
  };
}

function clampUnit(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export class IOSPoseProviderPlaceholder implements PoseProvider {
  readonly id = "ios-pose-provider-placeholder";
  readonly platform = "ios";
  private snapshot: PoseProviderSnapshot = createUnavailablePoseSnapshot("Install a native iOS pose model adapter before enabling production tracking.");

  async start(listener: PoseProviderListener) {
    listener.onStatusChange?.(this.snapshot);
  }

  async stop() {
    this.snapshot = createUnavailablePoseSnapshot("Native iOS pose provider stopped.");
  }

  getSnapshot() {
    return this.snapshot;
  }
}
