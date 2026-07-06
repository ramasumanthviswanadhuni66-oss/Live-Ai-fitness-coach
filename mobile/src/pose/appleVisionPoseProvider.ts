import { NativeEventEmitter, NativeModules, Platform } from "react-native";
import type { EmitterSubscription } from "react-native";

import { createUnavailablePoseSnapshot, type PoseProvider, type PoseProviderListener, type PoseProviderSnapshot } from "./PoseProvider";
import { normalizeIOSPoseResult, type IOSPoseResult } from "./iosPoseAdapter";
import {
  createPoseProviderDiagnostics,
  createTrackingFailurePoseFrame,
  poseProviderStatusMessage,
  updatePoseDiagnosticsFromSnapshot,
  updatePoseDiagnosticsWithFrame
} from "./poseDiagnostics";

type NativeAppleVisionPoseModule = {
  startSession?: () => Promise<void>;
  stopSession?: () => Promise<void>;
  getStatus?: () => Promise<Partial<PoseProviderSnapshot>>;
};

const MODULE_NAME = "AppleVisionPoseProvider";
const FRAME_EVENT = "AppleVisionPoseFrame";
const STATUS_EVENT = "AppleVisionPoseStatus";

function getNativeModule(): NativeAppleVisionPoseModule | null {
  return (NativeModules[MODULE_NAME] as NativeAppleVisionPoseModule | undefined) ?? null;
}

export function isAppleVisionPoseProviderAvailable() {
  return Platform.OS === "ios" && Boolean(getNativeModule()?.startSession);
}

export class AppleVisionPoseProvider implements PoseProvider {
  readonly id = "apple-vision-pose-provider";
  readonly platform = "ios";
  private snapshot: PoseProviderSnapshot = {
    ...createUnavailablePoseSnapshot("Apple Vision pose provider is waiting for the iOS native module."),
    diagnostics: createPoseProviderDiagnostics()
  };
  private frameSubscription: EmitterSubscription | null = null;
  private statusSubscription: EmitterSubscription | null = null;
  private lastFailureFrameAtMs = 0;

  async start(listener: PoseProviderListener) {
    const nativeModule = getNativeModule();
    if (Platform.OS !== "ios" || !nativeModule?.startSession) {
      this.snapshot = {
        ...createUnavailablePoseSnapshot("Apple Vision pose detection requires an iOS development build with the native module linked."),
        failureReason: "provider_unavailable",
        diagnostics: createPoseProviderDiagnostics({
          permissionState: "not_requested",
          cameraActive: false,
          lastFailureReason: "provider_unavailable"
        })
      };
      listener.onStatusChange?.(this.snapshot);
      return;
    }

    const emitter = new NativeEventEmitter(nativeModule as any);
    this.frameSubscription = emitter.addListener(FRAME_EVENT, (result: IOSPoseResult) => {
      const receivedAtMs = Date.now();
      const frame = normalizeIOSPoseResult(result);
      const diagnostics = result.diagnostics ?? updatePoseDiagnosticsWithFrame(
        this.snapshot.diagnostics ?? createPoseProviderDiagnostics(),
        frame,
        Math.max(0, receivedAtMs - result.timestampMs),
        receivedAtMs
      );
      this.snapshot = {
        ...this.snapshot,
        status: "tracking",
        cameraPermissionGranted: true,
        diagnostics
      };
      listener.onPoseFrame(frame);
    });
    this.statusSubscription = emitter.addListener(STATUS_EVENT, (partial: Partial<PoseProviderSnapshot>) => {
      const diagnostics = updatePoseDiagnosticsFromSnapshot(
        this.snapshot.diagnostics ?? createPoseProviderDiagnostics(),
        partial
      );
      this.snapshot = {
        ...this.snapshot,
        ...partial,
        diagnostics,
        failureReason: partial.failureReason ?? diagnostics.lastFailureReason
      };
      if (this.shouldEmitTrackingFailureFrame(this.snapshot)) {
        listener.onPoseFrame(createTrackingFailurePoseFrame());
      }
      listener.onStatusChange?.(this.snapshot);
    });

    try {
      this.snapshot = {
        providerName: "AppleVisionPoseProvider",
        providerVersion: "0.7.0",
        platform: "ios",
        status: "requesting_permission",
        cameraPermissionGranted: false,
        trackingActive: false,
        fullBodyVisible: false,
        confidence: 0,
        missingParts: ["Head", "Shoulders", "Hips", "Knees", "Feet"],
        message: "Starting Apple Vision pose tracking.",
        diagnostics: createPoseProviderDiagnostics({
          permissionState: "not_requested",
          cameraActive: false
        })
      };
      listener.onStatusChange?.(this.snapshot);
      await nativeModule.startSession();
      const nativeStatus = await nativeModule.getStatus?.();
      const diagnostics = updatePoseDiagnosticsFromSnapshot(this.snapshot.diagnostics ?? createPoseProviderDiagnostics(), nativeStatus ?? {});
      this.snapshot = {
        ...this.snapshot,
        status: nativeStatus?.status ?? "camera_ready",
        cameraPermissionGranted: true,
        trackingActive: false,
        ...(nativeStatus ?? {}),
        diagnostics
      };
      listener.onStatusChange?.(this.snapshot);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Apple Vision pose tracking failed to start.";
      this.snapshot = {
        ...this.snapshot,
        status: "error",
        cameraPermissionGranted: false,
        trackingActive: false,
        failureReason: message.toLowerCase().includes("permission") ? "permission_denied" : "native_error",
        message,
        diagnostics: createPoseProviderDiagnostics({
          permissionState: message.toLowerCase().includes("permission") ? "denied" : "unknown",
          lastFailureReason: message.toLowerCase().includes("permission") ? "permission_denied" : "native_error"
        })
      };
      listener.onStatusChange?.(this.snapshot);
      listener.onError?.(error instanceof Error ? error : new Error(this.snapshot.message));
    }
  }

  async stop() {
    this.frameSubscription?.remove();
    this.statusSubscription?.remove();
    this.frameSubscription = null;
    this.statusSubscription = null;
    await getNativeModule()?.stopSession?.();
    this.snapshot = {
      ...createUnavailablePoseSnapshot("Apple Vision pose provider stopped."),
      status: "idle",
      diagnostics: this.snapshot.diagnostics
    };
  }

  getSnapshot() {
    return this.snapshot;
  }

  private shouldEmitTrackingFailureFrame(snapshot: PoseProviderSnapshot) {
    const nowMs = Date.now();
    if (!snapshot.cameraPermissionGranted) return false;
    if (snapshot.status !== "camera_ready" && snapshot.status !== "tracking" && snapshot.status !== "error") return false;
    if (snapshot.trackingActive && snapshot.fullBodyVisible) return false;
    if (nowMs - this.lastFailureFrameAtMs < 750) return false;
    this.lastFailureFrameAtMs = nowMs;
    return true;
  }
}

export { poseProviderStatusMessage };
