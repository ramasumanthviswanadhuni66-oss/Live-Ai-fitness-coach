import { NativeEventEmitter, NativeModules, Platform } from "react-native";
import type { EmitterSubscription } from "react-native";

import { createUnavailablePoseSnapshot, type PoseProvider, type PoseProviderListener, type PoseProviderSnapshot } from "./PoseProvider";
import { normalizeIOSPoseResult, type IOSPoseResult } from "./iosPoseAdapter";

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
  private snapshot: PoseProviderSnapshot = createUnavailablePoseSnapshot("Apple Vision pose provider is waiting for the iOS native module.");
  private frameSubscription: EmitterSubscription | null = null;
  private statusSubscription: EmitterSubscription | null = null;

  async start(listener: PoseProviderListener) {
    const nativeModule = getNativeModule();
    if (Platform.OS !== "ios" || !nativeModule?.startSession) {
      this.snapshot = createUnavailablePoseSnapshot("Apple Vision pose detection requires an iOS development build with the native module linked.");
      listener.onStatusChange?.(this.snapshot);
      return;
    }

    const emitter = new NativeEventEmitter(nativeModule as any);
    this.frameSubscription = emitter.addListener(FRAME_EVENT, (result: IOSPoseResult) => {
      listener.onPoseFrame(normalizeIOSPoseResult(result));
    });
    this.statusSubscription = emitter.addListener(STATUS_EVENT, (partial: Partial<PoseProviderSnapshot>) => {
      this.snapshot = {
        ...this.snapshot,
        ...partial
      };
      listener.onStatusChange?.(this.snapshot);
    });

    try {
      this.snapshot = {
        status: "requesting_permission",
        cameraPermissionGranted: false,
        trackingActive: false,
        fullBodyVisible: false,
        confidence: 0,
        missingParts: ["Head", "Shoulders", "Hips", "Knees", "Feet"],
        message: "Starting Apple Vision pose tracking."
      };
      listener.onStatusChange?.(this.snapshot);
      await nativeModule.startSession();
      const nativeStatus = await nativeModule.getStatus?.();
      this.snapshot = {
        ...this.snapshot,
        status: "tracking",
        cameraPermissionGranted: true,
        trackingActive: true,
        ...(nativeStatus ?? {})
      };
      listener.onStatusChange?.(this.snapshot);
    } catch (error) {
      this.snapshot = {
        ...this.snapshot,
        status: "error",
        trackingActive: false,
        message: error instanceof Error ? error.message : "Apple Vision pose tracking failed to start."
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
    this.snapshot = createUnavailablePoseSnapshot("Apple Vision pose provider stopped.");
  }

  getSnapshot() {
    return this.snapshot;
  }
}
