import type { CoachEvent, FormFaultCode, RepRecord, SessionReport } from "../coach/types";

export type SupabaseSessionRows = {
  workout_session: {
    id: string;
    started_at: string;
    updated_at: string;
    readiness_adjustment: number;
    next_plan_action: string;
  };
  exercise_set: {
    session_id: string;
    exercise_id: string;
    target_reps: number;
    clean_reps: number;
    partial_reps: number;
    average_form_score: number;
  };
  rep_events: Array<{
    session_id: string;
    rep_number: number;
    clean: boolean;
    form_score: number;
    faults: FormFaultCode[];
    occurred_at_ms: number;
  }>;
  coach_events: Array<{
    session_id: string;
    event_id: string;
    type: string;
    message: string;
    payload: CoachEvent["payload"];
    occurred_at_ms: number;
  }>;
};

export function toSupabaseRows(report: SessionReport): SupabaseSessionRows {
  return {
    workout_session: {
      id: report.sessionId,
      started_at: report.startedAt,
      updated_at: report.updatedAt,
      readiness_adjustment: report.readinessAdjustment,
      next_plan_action: report.nextPlanAction
    },
    exercise_set: {
      session_id: report.sessionId,
      exercise_id: report.currentSet.exerciseId,
      target_reps: report.currentSet.targetReps,
      clean_reps: report.currentSet.cleanReps,
      partial_reps: report.currentSet.partialReps,
      average_form_score: report.currentSet.averageFormScore
    },
    rep_events: report.currentSet.reps.map((rep: RepRecord) => ({
      session_id: report.sessionId,
      rep_number: rep.repNumber,
      clean: rep.clean,
      form_score: rep.formScore,
      faults: rep.faults,
      occurred_at_ms: rep.timestampMs
    })),
    coach_events: report.events.map((item) => ({
      session_id: report.sessionId,
      event_id: item.id,
      type: item.type,
      message: item.message,
      payload: item.payload,
      occurred_at_ms: item.timestampMs
    }))
  };
}
