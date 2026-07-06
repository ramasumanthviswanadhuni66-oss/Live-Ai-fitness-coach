# Version 1.0 Launch QA Checklist

Use this checklist before marking the Launch-Quality MVP ready. Automated checks are necessary, but the native pose path still needs a physical iPhone development build.

## First Install And Auth

- Install a fresh iOS development build.
- Confirm the app opens without Supabase environment variables and enters local/demo mode without crashing.
- Configure Supabase environment variables and verify login/signup.
- Close and reopen the app; verify session restore lands in the app without forcing login.
- Verify failed login/signup shows a clear error and does not clear local plan/session state.

## Onboarding And Plan

- Complete onboarding from a fresh profile.
- Verify profile, metrics, onboarding, and motivation style persist to `user_profiles`.
- Verify plan generation produces strict weekly plan schema.
- Disconnect network during plan generation; verify deterministic local fallback appears and user sees a local/sync-failed message.
- Verify unsupported exercises become substituted or timer-only, never unsupported rep-counting.
- Verify plan version is `1.0` and revision history survives app reload after adaptation.

## Today Workout And Live Coach

- Start today’s workout from Home and Plan.
- Verify camera permission denial keeps the app in camera setup.
- Regrant permission and verify readiness gates recover.
- Verify full-body lock is required before the ready button enables.
- Confirm user-ready action starts the active exercise.
- Verify reps do not count during setup, waiting, rest, paused, completed, safety stop, stale tracking, or full-body loss.
- Verify visibility loss during an active set pauses and resumes the same set only after body lock plus user confirmation.

## Native iPhone Pose Session

- Follow `mobile/native/ios/AppleVisionPoseProvider/PHYSICAL_DEVICE_TEST_PLAN.md`.
- Verify Apple Vision frames feed the engine on a physical iPhone dev build.
- Verify Expo Go/web paths remain prototype/degraded and do not fake production tracking.
- Verify pose diagnostics persist to `pose_provider_diagnostics` for completed, stopped, and degraded sessions.

## Voice And Realtime Failure

- Verify Realtime voice speaks when session creation succeeds.
- Disable network before/during Realtime setup; verify Expo Speech fallback or silence without breaking workout.
- Verify cues are short, selective, and tied to engine/provider events.
- Verify camera/tracking drops produce setup guidance, not progress claims.

## Completion And Dashboard

- Finish a full workout.
- Verify `live_coach_sessions`, `live_coach_events`, `workout_completions`, `workout_adaptations`, and `workout_plan_revisions` are written best-effort.
- Verify Home shows completed activity and latest coach adjustment.
- Verify Progress shows clean reps, partial reps, missed reps, form score, fatigue/rest, safety, and next plan action.
- Verify tomorrow’s plan reflects conservative deterministic adaptation.
- Disconnect network before completion; verify completion/adaptation happens locally and the user sees a local/sync-failed message.

## Safety QA

- Trigger sharp pain, dizziness, chest tightness, and breathing distress safety stops.
- Verify rep counting and progression stop immediately.
- Verify next action is conservative and recommends rest/professional guidance for serious symptoms.
- Verify safety stop is visible in session report/progress and remote summary when sync is available.

## Supabase Data Verification

- Confirm RLS is enabled and user-owned for all public user data tables.
- Verify these tables contain expected records for a completed session:
  - `user_profiles`
  - `workout_plans`
  - `live_coach_sessions`
  - `live_coach_events`
  - `workout_completions`
  - `workout_adaptations`
  - `workout_plan_revisions`
  - `pose_provider_diagnostics`
  - `analytics_events`

## Required Commands

- `cd mobile`
- `npm run typecheck`
- `npm run test`
- `npx eas build --profile development --platform ios`

Do not mark native iOS pose tracking verified from Windows alone.
