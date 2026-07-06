import type { PoseFrame } from "../coach/types";

import type { PoseProviderDiagnostics, PoseProviderFailureReason } from "./poseDiagnostics";

export type PoseProviderStatus =
  | "idle"
  | "requesting_permission"
  | "camera_ready"
  | "tracking"
  | "not_available"
  | "error";

export type PoseProviderSnapshot = {
  providerName: string;
  providerVersion: string;
  platform: "ios" | "mock";
  status: PoseProviderStatus;
  cameraPermissionGranted: boolean;
  trackingActive: boolean;
  fullBodyVisible: boolean;
  confidence: number;
  missingParts: string[];
  failureReason?: PoseProviderFailureReason;
  diagnostics?: PoseProviderDiagnostics;
  message?: string;
};

export type PoseProviderListener = {
  onPoseFrame: (frame: PoseFrame) => void;
  onStatusChange?: (snapshot: PoseProviderSnapshot) => void;
  onError?: (error: Error) => void;
};

export interface PoseProvider {
  readonly id: string;
  readonly platform: "ios" | "mock";
  start(listener: PoseProviderListener): Promise<void>;
  stop(): Promise<void>;
  getSnapshot(): PoseProviderSnapshot;
}

export function createUnavailablePoseSnapshot(message = "Native iOS pose provider is not connected yet."): PoseProviderSnapshot {
  return {
    providerName: "AppleVisionPoseProvider",
    providerVersion: "0.7.0",
    platform: "ios",
    status: "not_available",
    cameraPermissionGranted: false,
    trackingActive: false,
    fullBodyVisible: false,
    confidence: 0,
    missingParts: ["Head", "Shoulders", "Hips", "Knees", "Feet"],
    message
  };
}
