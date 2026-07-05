import { describe, test, expect } from 'vitest';
import { clamp, distance, angleDegrees, averageConfidence } from '../coach/math';
import { createInitialExerciseState, analyzePoseFrame } from '../coach/exerciseAnalyzers';
import {
  advanceLiveCoachTime,
  confirmLiveCoachReady,
  createInitialLiveCoachState,
  ingestCameraPoseFrame,
  openLiveCoachSession,
  reportLiveCoachSafetyConcern,
  updateLiveCoachCameraPermission
} from '../coach/liveCoachRuntime';
import { createSessionReport, recordEvents } from '../coach/sessionReporter';
import { cueFromEvents } from '../coach/voiceCoach';
import { toSupabaseRows } from '../storage/sessionStore';
import { buildLiveWorkoutPlan, createLiveWorkoutPlanFromWeeklyDay, normalizeWeeklyWorkoutPlan } from '../workouts/planService';
import type { CoachEvent, LiveWorkoutPlan, PoseFrame, PoseLandmark } from '../coach/types';

function point(x: number, y: number, visibility = 0.96): PoseLandmark {
  return { x, y, z: 0, visibility, score: visibility };
}

function createFrame(timestampMs: number, overrides: Partial<Record<string, Partial<PoseLandmark>>> = {}): PoseFrame {
  const base: Record<string, PoseLandmark> = {
    nose: point(0.5, 0.25),
    left_shoulder: point(0.42, 0.35),
    right_shoulder: point(0.58, 0.35),
    left_elbow: point(0.36, 0.5),
    right_elbow: point(0.64, 0.5),
    left_wrist: point(0.3, 0.65),
    right_wrist: point(0.7, 0.65),
    left_hip: point(0.44, 0.58),
    right_hip: point(0.56, 0.58),
    left_knee: point(0.445, 0.72),
    right_knee: point(0.555, 0.72),
    left_ankle: point(0.45, 0.85),
    right_ankle: point(0.55, 0.85)
  };

  for (const [name, partial] of Object.entries(overrides)) {
    base[name] = { ...base[name], ...partial };
  }

  return {
    timestampMs,
    source: 'test',
    landmarks: base
  };
}

function pushupTop(timestampMs: number) {
  return createFrame(timestampMs, {
    left_shoulder: { x: 0.42, y: 0.35 },
    left_elbow: { x: 0.36, y: 0.5 },
    left_wrist: { x: 0.3, y: 0.65 },
    right_shoulder: { x: 0.58, y: 0.35 },
    right_elbow: { x: 0.64, y: 0.5 },
    right_wrist: { x: 0.7, y: 0.65 }
  });
}

function pushupBottom(timestampMs: number) {
  return createFrame(timestampMs, {
    left_shoulder: { x: 0.42, y: 0.35 },
    left_elbow: { x: 0.36, y: 0.5 },
    left_wrist: { x: 0.46, y: 0.56 },
    right_shoulder: { x: 0.58, y: 0.35 },
    right_elbow: { x: 0.64, y: 0.5 },
    right_wrist: { x: 0.54, y: 0.56 }
  });
}

function pushupPartial(timestampMs: number) {
  return createFrame(timestampMs, {
    left_shoulder: { x: 0.42, y: 0.35 },
    left_elbow: { x: 0.36, y: 0.5 },
    left_wrist: { x: 0.4, y: 0.62 },
    right_shoulder: { x: 0.58, y: 0.35 },
    right_elbow: { x: 0.64, y: 0.5 },
    right_wrist: { x: 0.6, y: 0.62 }
  });
}

function squatTop(timestampMs: number) {
  return createFrame(timestampMs, {
    left_hip: { x: 0.44, y: 0.58 },
    right_hip: { x: 0.56, y: 0.58 },
    left_knee: { x: 0.445, y: 0.72 },
    right_knee: { x: 0.555, y: 0.72 },
    left_ankle: { x: 0.45, y: 0.85 },
    right_ankle: { x: 0.55, y: 0.85 }
  });
}

function squatBottom(timestampMs: number) {
  return createFrame(timestampMs, {
    left_shoulder: { x: 0.42, y: 0.45 },
    right_shoulder: { x: 0.58, y: 0.45 },
    left_hip: { x: 0.56, y: 0.67 },
    right_hip: { x: 0.44, y: 0.67 },
    left_knee: { x: 0.46, y: 0.75 },
    right_knee: { x: 0.54, y: 0.75 },
    left_ankle: { x: 0.56, y: 0.86 },
    right_ankle: { x: 0.44, y: 0.86 }
  });
}

function lowVisibilityFrame(timestampMs: number) {
  return createFrame(timestampMs, {
    left_knee: { visibility: 0.1, score: 0.1 },
    right_knee: { visibility: 0.1, score: 0.1 },
    left_ankle: { visibility: 0.1, score: 0.1 },
    right_ankle: { visibility: 0.1, score: 0.1 }
  });
}

function twoExerciseTwoSetPlan(): LiveWorkoutPlan {
  return buildLiveWorkoutPlan([
    {
      id: 'incline-push-up',
      name: 'Incline push-up',
      section: 'Strength',
      targetReps: 1,
      durationSec: 30,
      totalSets: 2,
      restSec: 2,
      coachingFocus: ['clean depth']
    },
    {
      id: 'bodyweight-squat',
      name: 'Bodyweight squat',
      section: 'Strength',
      targetReps: 1,
      durationSec: 30,
      totalSets: 2,
      restSec: 2,
      coachingFocus: ['knees track']
    }
  ], 'test', 'Two exercise test plan');
}

function readyLiveCoachState(plan?: LiveWorkoutPlan) {
  let state = createInitialLiveCoachState(plan);
  state = updateLiveCoachCameraPermission(state, true);
  state = ingestCameraPoseFrame(state, pushupTop(1000));
  return state;
}

function activeLiveCoachState(plan?: LiveWorkoutPlan) {
  return confirmLiveCoachReady(readyLiveCoachState(plan));
}

function completePushupRep<T extends { sessionPhase: string }>(state: any, startMs: number): T {
  state = ingestCameraPoseFrame(state, pushupTop(startMs));
  state = ingestCameraPoseFrame(state, pushupBottom(startMs + 300));
  state = ingestCameraPoseFrame(state, pushupTop(startMs + 700));
  return state;
}

function completeSquatRep<T extends { sessionPhase: string }>(state: any, startMs: number): T {
  state = ingestCameraPoseFrame(state, squatTop(startMs));
  state = ingestCameraPoseFrame(state, squatBottom(startMs + 300));
  state = ingestCameraPoseFrame(state, squatTop(startMs + 700));
  return state;
}

function coachEvent(type: CoachEvent['type'], timestampMs: number, payload: CoachEvent['payload'] = {}, message = type): CoachEvent {
  return {
    id: `${timestampMs}-${type}`,
    timestampMs,
    type,
    exerciseId: 'incline-push-up',
    message,
    payload
  };
}

describe('Live AI Fitness Coach deterministic engine', () => {
  describe('Math library', () => {
    test('clamp() locks values inside bounds', () => {
      expect(clamp(15, 0, 10)).toBe(10);
      expect(clamp(-5, 0, 10)).toBe(0);
      expect(clamp(5, 0, 10)).toBe(5);
    });

    test('distance() computes 3D Euclidean distance', () => {
      expect(distance({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBe(5);
    });

    test('angleDegrees() calculates joint angles', () => {
      const shoulder = { x: 0, y: 1, z: 0 };
      const elbow = { x: 0, y: 0, z: 0 };
      const wrist = { x: 1, y: 0, z: 0 };
      expect(angleDegrees(shoulder, elbow, wrist)).toBeCloseTo(90, 1);
    });

    test('averageConfidence() evaluates visibility index', () => {
      const frame: PoseFrame = {
        timestampMs: 100,
        source: 'test',
        landmarks: {
          nose: { x: 0.5, y: 0.5, visibility: 0.9 },
          left_shoulder: { x: 0.4, y: 0.6, visibility: 0.8 }
        }
      };
      expect(averageConfidence(frame, ['nose', 'left_shoulder'])).toBeCloseTo(0.85, 2);
    });
  });

  describe('Pose analysis', () => {
    test('flags camera setup when full body is not visible', () => {
      const state = createInitialExerciseState('bodyweight-squat');
      const analysis = analyzePoseFrame(state, lowVisibilityFrame(1000));

      expect(analysis.state.currentFaults.some((fault) => fault.code === 'low_visibility')).toBe(true);
      expect(analysis.state.formScore).toBeLessThan(100);
      expect(analysis.events.some((event) => event.type === 'form_warning')).toBe(true);
      expect(analysis.cue).toContain('Step back');
    });

    test('keeps form score at 100 when the visible squat setup is clean', () => {
      const state = createInitialExerciseState('bodyweight-squat');
      const analysis = analyzePoseFrame(state, createFrame(1000));

      expect(analysis.state.formScore).toBe(100);
      expect(analysis.cue).not.toContain('Step back');
    });

    test('counts a clean push-up only after a valid phase cycle and sufficient range', () => {
      let state = createInitialExerciseState('incline-push-up');
      for (const frame of [pushupTop(1000), pushupBottom(1300), pushupTop(1700)]) {
        const result = analyzePoseFrame(state, frame);
        state = result.state;
      }

      expect(state.cleanRepCount).toBe(1);
      expect(state.partialRepCount).toBe(0);
    });

    test('records partial reps separately when depth is short', () => {
      let state = createInitialExerciseState('incline-push-up');
      let result = analyzePoseFrame(state, pushupTop(1000));
      state = result.state;
      result = analyzePoseFrame(state, pushupPartial(1300));
      state = result.state;
      result = analyzePoseFrame(state, pushupTop(1700));

      expect(result.events.some((event) => event.type === 'partial_rep')).toBe(true);
      expect(result.state.cleanRepCount).toBe(0);
      expect(result.state.partialRepCount).toBe(1);
      expect(result.state.currentFaults.some((fault) => fault.code === 'partial_depth')).toBe(true);
    });

    test('flags squat torso folding and knee caving faults', () => {
      const frame = createFrame(1000, {
        left_shoulder: { x: 0.55, y: 0.7 },
        right_shoulder: { x: 0.45, y: 0.7 },
        left_hip: { x: 0.44, y: 0.65 },
        right_hip: { x: 0.56, y: 0.65 },
        left_knee: { x: 0.52, y: 0.75 },
        right_knee: { x: 0.48, y: 0.75 },
        left_ankle: { x: 0.45, y: 0.86 },
        right_ankle: { x: 0.55, y: 0.86 }
      });
      const result = analyzePoseFrame(createInitialExerciseState('bodyweight-squat'), frame);

      expect(result.state.currentFaults.some((fault) => fault.code === 'torso_folding')).toBe(true);
      expect(result.state.currentFaults.some((fault) => fault.code === 'knees_caving')).toBe(true);
    });

    test('flags plank hips sagging fault', () => {
      const frame = createFrame(1000, {
        left_shoulder: { x: 0.3, y: 0.35 },
        right_shoulder: { x: 0.7, y: 0.35 },
        left_hip: { x: 0.55, y: 0.65 },
        right_hip: { x: 0.45, y: 0.65 },
        left_ankle: { x: 0.85, y: 0.7 },
        right_ankle: { x: 0.15, y: 0.7 }
      });
      const result = analyzePoseFrame(createInitialExerciseState('plank'), frame);

      expect(result.state.currentFaults.some((fault) => fault.code === 'hips_sagging')).toBe(true);
      expect(result.cue).toContain('glutes');
    });
  });

  describe('Live Coach state machine', () => {
    test('cannot start without camera permission', () => {
      const state = confirmLiveCoachReady(createInitialLiveCoachState());

      expect(state.userConfirmedReady).toBe(false);
      expect(state.sessionPhase).toBe('camera_setup');
      expect(state.coachBrain.pendingCue?.event.type).toBe('camera_permission_needed');
    });

    test('cannot start without full-body lock', () => {
      let state = createInitialLiveCoachState();
      state = updateLiveCoachCameraPermission(state, true);
      state = ingestCameraPoseFrame(state, lowVisibilityFrame(1000));
      state = confirmLiveCoachReady(state);

      expect(state.userConfirmedReady).toBe(false);
      expect(state.sessionPhase).toBe('full_body_check');
      expect(state.coachBrain.pendingCue?.event.type).toBe('full_body_not_visible');
    });

    test('starts only after explicit confirmLiveCoachReady', () => {
      let state = readyLiveCoachState();

      expect(state.visibility.fullBodyVisible).toBe(true);
      expect(state.sessionPhase).toBe('waiting_for_user_ready');
      expect(state.userConfirmedReady).toBe(false);

      state = confirmLiveCoachReady(state);

      expect(state.userConfirmedReady).toBe(true);
      expect(state.sessionPhase).toBe('exercise_active');
      expect(state.coachBrain.pendingCue?.event.type).toBe('exercise_started');
    });

    test('opens Live Coach with the selected weekly plan day instead of fallback', () => {
      const weeklyPlan = normalizeWeeklyWorkoutPlan({
        planVersion: '0.5',
        planLengthWeeks: 1,
        daysPerWeek: 1,
        weeks: [{
          weekNumber: 1,
          days: [{
            dayId: 'selected-live-day',
            dayNumber: 1,
            title: 'Selected squat day',
            focus: 'Lower body',
            status: 'planned',
            exercises: [
              { name: 'Bodyweight squat', section: 'Strength', durationOrReps: '1 rep', sets: 1, restSeconds: 0 },
              { name: 'Plank', section: 'Core', durationOrReps: '10 sec', sets: 1, restSeconds: 0 }
            ]
          }]
        }]
      });
      const livePlan = createLiveWorkoutPlanFromWeeklyDay(weeklyPlan.weeks[0].days[0], weeklyPlan);
      const state = openLiveCoachSession(createInitialLiveCoachState(), livePlan);

      expect(state.workoutPlan.dayId).toBe('selected-live-day');
      expect(state.activeExercise.id).toBe('bodyweight-squat');
      expect(state.activeExercise.name).toBe('Bodyweight squat');
      expect(state.activeExercise.workoutTitle).toBe('Selected squat day');
    });

    test('does not count reps while waiting for readiness', () => {
      let state = readyLiveCoachState();
      state = ingestCameraPoseFrame(state, pushupBottom(1300));
      state = ingestCameraPoseFrame(state, pushupTop(1700));

      expect(state.userConfirmedReady).toBe(false);
      expect(state.analyzer.cleanRepCount).toBe(0);
      expect(state.report.currentSet.cleanReps).toBe(0);
    });

    test('updates runtime and report on a clean push-up rep', () => {
      let state = activeLiveCoachState();
      state = ingestCameraPoseFrame(state, pushupTop(1100));
      state = ingestCameraPoseFrame(state, pushupBottom(1400));
      state = ingestCameraPoseFrame(state, pushupTop(1800));

      expect(state.analyzer.cleanRepCount).toBe(1);
      expect(state.analyzer.partialRepCount).toBe(0);
      expect(state.report.currentSet.cleanReps).toBe(1);
      expect(state.report.currentSet.partialReps).toBe(0);
      expect(state.coachBrain.pendingCue?.event.type).toBe('rep_completed');
    });

    test('updates runtime and report on partial reps without clean rep credit', () => {
      let state = activeLiveCoachState();
      state = ingestCameraPoseFrame(state, pushupTop(1100));
      state = ingestCameraPoseFrame(state, pushupPartial(1400));
      state = ingestCameraPoseFrame(state, pushupTop(1800));

      expect(state.analyzer.cleanRepCount).toBe(0);
      expect(state.analyzer.partialRepCount).toBe(1);
      expect(state.report.currentSet.partialReps).toBe(1);
      expect(state.report.currentSet.faults.partial_depth).toBe(1);
      expect(state.coachBrain.pendingCue?.event.type).toBe('bad_form_detected');
    });

    test('visibility loss during active session pauses and returns to full_body_check', () => {
      let state = activeLiveCoachState();
      state = ingestCameraPoseFrame(state, lowVisibilityFrame(1400));

      expect(state.sessionPhase).toBe('full_body_check');
      expect(state.userConfirmedReady).toBe(false);
      expect(state.report.currentSet.faults.low_visibility).toBe(1);
      expect(state.coachBrain.pendingCue?.event.type).toBe('visibility_lost');
    });

    test('fatigue emits a rest recommendation after repeated partial reps', () => {
      let state = activeLiveCoachState();
      state = ingestCameraPoseFrame(state, pushupTop(1100));
      state = ingestCameraPoseFrame(state, pushupPartial(1400));
      state = ingestCameraPoseFrame(state, pushupTop(1800));
      state = ingestCameraPoseFrame(state, pushupPartial(2200));
      state = ingestCameraPoseFrame(state, pushupTop(2600));

      expect(state.fatigue.detected).toBe(true);
      expect(state.fatigue.restRecommended).toBe(true);
      expect(state.report.events.some((event) => event.type === 'rest_recommended')).toBe(true);
      expect(state.coachBrain.pendingCue?.event.type).toBe('fatigue_detected');
    });

    test('safety stop blocks future rep counting', () => {
      let state = activeLiveCoachState();
      state = reportLiveCoachSafetyConcern(state, 'dizziness');
      state = ingestCameraPoseFrame(state, pushupTop(1100));
      state = ingestCameraPoseFrame(state, pushupBottom(1400));
      state = ingestCameraPoseFrame(state, pushupTop(1800));

      expect(state.sessionPhase).toBe('safety_stop');
      expect(state.safety.stopActive).toBe(true);
      expect(state.analyzer.cleanRepCount).toBe(0);
      expect(state.report.currentSet.cleanReps).toBe(0);
      expect(state.report.safetyStop).toBe(true);
      expect(state.coachBrain.pendingCue?.event.type).toBe('safety_stop');
    });

    test('target reps move exercise_active to rest_period', () => {
      let state = activeLiveCoachState(twoExerciseTwoSetPlan());
      state = completePushupRep(state, 1100);

      expect(state.sessionPhase).toBe('rest_period');
      expect(state.rest.active).toBe(true);
      expect(state.rest.secondsRemaining).toBe(2);
      expect(state.completedSets).toBe(1);
      expect(state.report.setResults).toHaveLength(1);
      expect(state.report.events.some((event) => event.type === 'set_completed')).toBe(true);
      expect(state.report.events.some((event) => event.type === 'rest_started')).toBe(true);
    });

    test('timer_only weekly exercise completes by timer without rep counting', () => {
      const weeklyPlan = normalizeWeeklyWorkoutPlan({
        planVersion: '0.5',
        planLengthWeeks: 1,
        daysPerWeek: 1,
        weeks: [{
          weekNumber: 1,
          days: [{
            dayId: 'timer-day',
            dayNumber: 1,
            title: 'Timer-only day',
            focus: 'Stamina',
            status: 'planned',
            exercises: [
              { name: 'Mountain climbers', section: 'Stamina', durationOrReps: '10 sec', sets: 1, restSeconds: 0 }
            ]
          }]
        }]
      });
      let state = readyLiveCoachState(createLiveWorkoutPlanFromWeeklyDay(weeklyPlan.weeks[0].days[0], weeklyPlan));
      state = confirmLiveCoachReady(state);

      expect(state.activeExercise.analyzerSupport).toBe('timer_only');
      state = ingestCameraPoseFrame(state, pushupBottom(1100));
      state = advanceLiveCoachTime(state, 10, 4100);

      expect(state.sessionPhase).toBe('completed');
      expect(state.analyzer.cleanRepCount).toBe(0);
      expect(state.report.setResults[0].cleanReps).toBe(0);
      expect(state.report.setResults[0].analyzerSupport).toBe('timer_only');
    });

    test('rest countdown moves to the next set and requires user confirmation', () => {
      let state = activeLiveCoachState(twoExerciseTwoSetPlan());
      state = completePushupRep(state, 1100);
      state = advanceLiveCoachTime(state, 1, 2100);

      expect(state.sessionPhase).toBe('rest_period');
      expect(state.rest.secondsRemaining).toBe(1);

      state = advanceLiveCoachTime(state, 1, 3100);

      expect(state.sessionPhase).toBe('waiting_for_user_ready');
      expect(state.currentSet).toBe(2);
      expect(state.userConfirmedReady).toBe(false);
      expect(state.analyzer.cleanRepCount).toBe(0);

      state = confirmLiveCoachReady(state);
      expect(state.sessionPhase).toBe('exercise_active');
    });

    test('full workout with 2 exercises x 2 sets completes', () => {
      let state = activeLiveCoachState(twoExerciseTwoSetPlan());

      state = completePushupRep(state, 1100);
      state = advanceLiveCoachTime(state, 2, 2200);
      state = confirmLiveCoachReady(state);
      state = completePushupRep(state, 3100);
      state = advanceLiveCoachTime(state, 2, 4200);

      expect(state.sessionPhase).toBe('next_exercise');
      expect(state.activeExercise.id).toBe('bodyweight-squat');
      state = confirmLiveCoachReady(state);
      state = completeSquatRep(state, 5100);
      state = advanceLiveCoachTime(state, 2, 6200);
      state = confirmLiveCoachReady(state);
      state = completeSquatRep(state, 7100);

      expect(state.sessionPhase).toBe('completed');
      expect(state.completedSets).toBe(4);
      expect(state.completedExercises).toBe(2);
      expect(state.report.completed).toBe(true);
      expect(state.report.setResults).toHaveLength(4);
      expect(state.report.exerciseResults).toHaveLength(2);
      expect(state.report.exerciseResults.every((exercise) => exercise.completedSets === 2)).toBe(true);
      expect(state.report.events.some((event) => event.type === 'workout_completed')).toBe(true);
      expect(state.coachBrain.pendingCue?.event.type).toBe('workout_completed');
    });

    test('reps are ignored during rest, completed, and safety_stop', () => {
      let restState = activeLiveCoachState(twoExerciseTwoSetPlan());
      restState = completePushupRep(restState, 1100);
      const restCleanReps = restState.analyzer.cleanRepCount;
      restState = completePushupRep(restState, 2100);
      expect(restState.sessionPhase).toBe('rest_period');
      expect(restState.analyzer.cleanRepCount).toBe(restCleanReps);

      let completed = activeLiveCoachState(buildLiveWorkoutPlan([{
        id: 'incline-push-up',
        name: 'Incline push-up',
        section: 'Strength',
        targetReps: 1,
        durationSec: 30,
        totalSets: 1,
        restSec: 0,
        coachingFocus: ['clean depth']
      }], 'test'));
      completed = completePushupRep(completed, 1100);
      completed = completePushupRep(completed, 2100);
      expect(completed.sessionPhase).toBe('completed');
      expect(completed.analyzer.cleanRepCount).toBe(1);

      let safety = activeLiveCoachState(twoExerciseTwoSetPlan());
      safety = reportLiveCoachSafetyConcern(safety, 'sharp_pain');
      safety = completePushupRep(safety, 1100);
      expect(safety.sessionPhase).toBe('safety_stop');
      expect(safety.analyzer.cleanRepCount).toBe(0);
    });

    test('visibility loss pauses active set and resume preserves completed reps', () => {
      let state = activeLiveCoachState(buildLiveWorkoutPlan([{
        id: 'incline-push-up',
        name: 'Incline push-up',
        section: 'Strength',
        targetReps: 2,
        durationSec: 30,
        totalSets: 1,
        restSec: 0,
        coachingFocus: ['clean depth']
      }], 'test'));
      state = completePushupRep(state, 1100);
      expect(state.analyzer.cleanRepCount).toBe(1);

      state = ingestCameraPoseFrame(state, lowVisibilityFrame(2100));
      expect(state.sessionPhase).toBe('full_body_check');
      expect(state.userConfirmedReady).toBe(false);

      state = confirmLiveCoachReady(state);
      expect(state.sessionPhase).toBe('full_body_check');

      state = ingestCameraPoseFrame(state, pushupTop(2500));
      expect(state.sessionPhase).toBe('waiting_for_user_ready');
      state = confirmLiveCoachReady(state);
      state = completePushupRep(state, 3100);

      expect(state.sessionPhase).toBe('completed');
      expect(state.analyzer.cleanRepCount).toBe(2);
      expect(state.report.setResults[0].cleanReps).toBe(2);
    });

    test('fatigue extends rest and blocks rest skipping', () => {
      let state = activeLiveCoachState(twoExerciseTwoSetPlan());
      state = ingestCameraPoseFrame(state, pushupTop(1100));
      state = ingestCameraPoseFrame(state, pushupPartial(1400));
      state = ingestCameraPoseFrame(state, pushupTop(1800));
      state = ingestCameraPoseFrame(state, pushupPartial(2200));
      state = ingestCameraPoseFrame(state, pushupTop(2600));
      state = completePushupRep(state, 3100);

      expect(state.sessionPhase).toBe('rest_period');
      expect(state.fatigue.restRecommended).toBe(true);
      expect(state.rest.extendedBySec).toBeGreaterThan(0);
      expect(state.rest.secondsRemaining).toBeGreaterThan(2);
      expect(state.rest.canSkip).toBe(false);
      expect(state.report.currentSet.restExtensions).toBeGreaterThan(0);
    });

    test('safety_stop blocks workout progression', () => {
      let state = activeLiveCoachState(twoExerciseTwoSetPlan());
      state = reportLiveCoachSafetyConcern(state, 'chest_tightness');
      state = advanceLiveCoachTime(state, 60, 3000);
      state = completePushupRep(state, 4000);

      expect(state.sessionPhase).toBe('safety_stop');
      expect(state.currentStepIndex).toBe(0);
      expect(state.completedSets).toBe(0);
      expect(state.safety.nextAction).toBe('stop_session');
      expect(state.report.safetyStop).toBe(true);
      expect(state.report.stoppedReason).toBe('chest_tightness');
    });
  });

  describe('Coaching cues and session reporting', () => {
    test('cueFromEvents() prioritizes critical safety and form warnings', () => {
      const events: CoachEvent[] = [
        coachEvent('form_warning', 200, { severity: 'critical', fault: 'low_visibility' }, 'Step back to bring your full body into view'),
        coachEvent('rep_completed', 300, { repCount: 1, clean: true, formScore: 95 }, 'Rep 1. Clean.')
      ];
      const state = createInitialExerciseState('incline-push-up');

      const cue = cueFromEvents(events, state, 'Stay tall');

      expect(cue.priority).toBe('high');
      expect(cue.interrupt).toBe(true);
      expect(cue.text).toBe('Step back to bring your full body into view');
    });

    test('recordEvents() computes average form score and readiness adjustment', () => {
      let report = createSessionReport('session-99', '2026-05-23T12:00:00Z');
      const events: CoachEvent[] = [
        coachEvent('rep_completed', 200, { repCount: 1, clean: true, formScore: 95 }),
        coachEvent('rep_completed', 400, { repCount: 2, clean: true, formScore: 91 })
      ];

      report = recordEvents(report, events, 93);

      expect(report.currentSet.cleanReps).toBe(2);
      expect(report.currentSet.averageFormScore).toBe(93);
      expect(report.readinessAdjustment).toBe(0);
    });

    test('session report computes conservative nextPlanAction decisions', () => {
      let progression = createSessionReport('progression', '2026-05-23T12:00:00Z', 'incline-push-up', 2);
      progression = recordEvents(progression, [
        coachEvent('rep_completed', 100, { repCount: 1, clean: true, formScore: 95 }),
        coachEvent('rep_completed', 200, { repCount: 2, clean: true, formScore: 94 })
      ], 94);
      expect(progression.nextPlanAction).toContain('small progression');

      let partials = createSessionReport('partials', '2026-05-23T12:00:00Z');
      partials = recordEvents(partials, [
        coachEvent('partial_rep', 100, { repCount: 1, clean: false, formScore: 78, fault: 'partial_depth' }),
        coachEvent('partial_rep', 200, { repCount: 2, clean: false, formScore: 76, fault: 'partial_depth' }),
        coachEvent('partial_rep', 300, { repCount: 3, clean: false, formScore: 74, fault: 'partial_depth' })
      ], 74);
      expect(partials.nextPlanAction).toContain('Repeat this exercise level');

      let visibility = createSessionReport('visibility', '2026-05-23T12:00:00Z');
      visibility = recordEvents(visibility, [
        coachEvent('form_warning', 100, { fault: 'low_visibility', severity: 'critical' }),
        coachEvent('form_warning', 200, { fault: 'low_visibility', severity: 'critical' })
      ], 80);
      expect(visibility.nextPlanAction).toContain('camera repositioning');

      let safety = createSessionReport('safety', '2026-05-23T12:00:00Z');
      safety = recordEvents(safety, [coachEvent('safety_stop', 100, { reason: 'chest_tightness' })], 90);
      expect(safety.nextPlanAction).toContain('Stop progression');
      expect(safety.nextPlanAction).toContain('professional guidance');
    });

    test('toSupabaseRows() maps session metrics to relational schemas', () => {
      const report = createSessionReport('session-99', '2026-05-23T12:00:00Z');
      report.currentSet.cleanReps = 12;
      report.currentSet.averageFormScore = 94;

      const rows = toSupabaseRows(report);

      expect(rows.workout_session.id).toBe('session-99');
      expect(rows.exercise_set.clean_reps).toBe(12);
      expect(rows.exercise_set.average_form_score).toBe(94);
    });
  });
});
