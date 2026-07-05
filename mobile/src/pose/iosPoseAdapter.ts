import type { PoseFrame, PoseLandmark, PoseLandmarkName } from "../coach/types";

import { createUnavailablePoseSnapshot, type PoseProvider, type PoseProviderListener, type PoseProviderSnapshot } from "./PoseProvider";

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

export function normalizeIOSPoseResult(result: IOSPoseResult): PoseFrame {
  const landmarks: PoseFrame["landmarks"] = {};
  for (const [iosName, appName] of Object.entries(LANDMARK_MAP) as Array<[IOSPoseLandmarkName, PoseLandmarkName]>) {
    const source = result.landmarks[iosName];
    if (!source) continue;
    const point: PoseLandmark = {
      x: source.x,
      y: source.y,
      z: source.z ?? 0,
      visibility: source.confidence ?? 0,
      score: source.confidence ?? 0
    };
    landmarks[appName] = point;
  }

  return {
    timestampMs: result.timestampMs,
    source: "camera",
    landmarks
  };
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
