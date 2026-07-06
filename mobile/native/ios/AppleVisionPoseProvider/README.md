# Apple Vision Pose Provider

This folder contains the native iOS bridge scaffold for the production Live Coach pose provider.

The JavaScript app consumes this module through `src/pose/appleVisionPoseProvider.ts`.
Until this native module is linked into an Expo Development Build, the provider reports `not_available`
instead of faking pose landmarks.

## Build target

- iOS only
- Expo Development Build, not Expo Go
- Apple Vision body pose request on-device
- Emits normalized body landmark frames to JavaScript as `AppleVisionPoseFrame`
- Emits camera/tracking status as `AppleVisionPoseStatus`
- Emits diagnostics for FPS, latency, dropped frames, missing joints, confidence, permission state, and thermal state
- Sends empty camera pose frames when tracking is unreliable so the deterministic engine pauses instead of counting stale movement

## Integration note

This source needs to be linked during the iOS native setup phase after `npx expo prebuild --platform ios`
or through a local Expo module/config plugin. The current Windows workspace cannot compile or run the
iOS native target, so physical-device verification still has to happen on EAS/Xcode.

Use `PHYSICAL_DEVICE_TEST_PLAN.md` before claiming Version 0.7 native tracking is verified.
