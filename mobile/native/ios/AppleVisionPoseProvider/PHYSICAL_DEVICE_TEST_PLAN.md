# Version 0.7 Physical iPhone Pose Tracking Test Plan

This Windows workspace cannot compile or verify the native iOS Apple Vision module directly. Run this plan on a physical iPhone using an Expo development build or Xcode after prebuild.

## Build

1. From `mobile`, run `npm run typecheck` and `npm run test`.
2. Create an iOS development build:
   - `npx eas build --profile development --platform ios`
3. Install the development build on a physical iPhone.
4. Confirm Expo Go is not being used.

## Device Scenarios

1. Normal full-body workout:
   - Start Live Coach.
   - Grant camera permission.
   - Stand fully in frame under normal lighting.
   - Confirm body lock, user-ready gating, rep counting, rest, and completion events.

2. Long session:
   - Run at least 20 minutes of live tracking.
   - Watch provider diagnostics for average FPS, average/max latency, dropped frames, and thermal state.
   - Confirm the app remains responsive and does not count stale frames.

3. Bad lighting:
   - Dim the room or place bright backlight behind the user.
   - Confirm low confidence prevents full-body lock or pauses active coaching.
   - Confirm voice does not claim reps/progress while tracking is degraded.

4. Partial body:
   - Move ankles, knees, hips, shoulders, or head out of frame during an active set.
   - Confirm engine returns to full-body check and preserves completed reps.

5. Front camera mirroring:
   - Raise left/right arms and compare overlay/diagnostics with body side.
   - Confirm Apple Vision frame normalization still gives coherent left/right landmarks.

6. Phone rotation and angle:
   - Test portrait, slight tilt, and landscape accidental rotation.
   - Confirm provider reports stable or degraded tracking deterministically and does not produce inverted coordinates.

7. Network drop:
   - Disable network during a workout.
   - Confirm local coaching continues and diagnostics/session persistence fails silently.
   - Re-enable network and confirm later sessions still persist.

8. Thermal/performance:
   - Run while the phone is warm or after other heavy apps.
   - Confirm low FPS/dropped-frame diagnostics appear if processing slows.
   - Confirm rep counting pauses or degrades instead of using stale frames.

9. Permission denial/regrant:
   - Deny camera permission.
   - Confirm the app stays in camera setup and records permission diagnostics.
   - Regrant permission in iOS Settings and confirm tracking starts after reopening Live Coach.

10. Tracking drop and recovery:
    - During active exercise, step out of frame for 3 seconds, then return.
    - Confirm active set pauses, no reps are counted while missing, full-body lock returns, and user confirmation resumes the same set.

## Pass Criteria

- Real Apple Vision frames feed `ingestCameraPoseFrame`.
- Coordinates are normalized between `0..1`.
- Full-body lock only appears when head, shoulders, hips, knees, and feet are visible with sufficient confidence.
- Active exercise does not count reps from stale, missing, low-confidence, or placeholder frames.
- Provider diagnostics are populated and persisted best-effort for completed/degraded/stopped sessions.
- Voice cues degrade to camera/tracking guidance when tracking drops.
