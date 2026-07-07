import type { FormFaultCode, SessionReport, SetSummary } from "../coach/types";

export type BodyMetricEntry = {
  recordedOn: string;
  weight?: number;
  waist?: number;
  restingHeartRate?: number;
  notes?: string;
};

export type NutritionLogSummary = {
  date: string;
  mealsLogged: number;
  proteinEstimateGrams?: number;
  hydrationLiters?: number;
  notes?: string;
};

export type SleepEntry = {
  date: string;
  durationHours: number;
  quality: "poor" | "ok" | "good";
};

export type RecoveryCheckIn = {
  date: string;
  soreness: "none" | "mild" | "moderate" | "high";
  stress: "low" | "moderate" | "high";
  painFlags: string[];
};

export type WearableDailyMetrics = {
  date: string;
  provider: "apple_health" | "google_fit" | "manual";
  steps?: number;
  restingHeartRate?: number;
  sleepHours?: number;
  workoutMinutes?: number;
  syncedAt: string;
};

export type HealthProviderDiagnostics = {
  provider: "apple_health" | "google_fit";
  status: "unverified" | "available" | "unavailable" | "permission_denied";
  lastSyncAt?: string;
  message: string;
};

export type LongTermProgressSummary = {
  sessions: number;
  completedSessions: number;
  cleanReps: number;
  partialReps: number;
  missedReps: number;
  averageFormScore: number;
  formTrend: "improving" | "stable" | "declining" | "insufficient_data";
  fatigueSessions: number;
  safetyStops: number;
  readinessAverage: number;
  topFault: FormFaultCode | "none";
  nextFocus: string;
};

export type RecoveryReadinessSummary = {
  readinessAdjustment: number;
  riskFlags: string[];
  nextAction: "train_as_planned" | "extend_rest" | "reduce_intensity" | "swap_to_recovery" | "stop_and_seek_guidance";
  explanation: string;
};

export function summarizeLongTermProgress(reports: SessionReport[]): LongTermProgressSummary {
  const sessions = reports.length;
  const completedSessions = reports.filter((report) => report.completed).length;
  const sets = reports.flatMap(reportSets);
  const cleanReps = sets.reduce((sum, set) => sum + set.cleanReps, 0);
  const partialReps = sets.reduce((sum, set) => sum + set.partialReps, 0);
  const targetReps = sets.reduce((sum, set) => sum + set.targetReps, 0);
  const missedReps = Math.max(0, targetReps - cleanReps);
  const averageFormScore = sets.length ? Math.round(sets.reduce((sum, set) => sum + set.averageFormScore, 0) / sets.length) : 0;
  const fatigueSessions = reports.filter((report) => report.events.some((event) => event.type === "fatigue_detected" || event.type === "rest_recommended")).length;
  const safetyStops = reports.filter((report) => report.safetyStop).length;
  const readinessAverage = sessions ? Math.round(reports.reduce((sum, report) => sum + report.readinessAdjustment, 0) / sessions) : 0;
  const topFault = mostCommonFault(sets);

  return {
    sessions,
    completedSessions,
    cleanReps,
    partialReps,
    missedReps,
    averageFormScore,
    formTrend: formTrend(reports),
    fatigueSessions,
    safetyStops,
    readinessAverage,
    topFault,
    nextFocus: nextFocus({ averageFormScore, partialReps, missedReps, fatigueSessions, safetyStops, topFault })
  };
}

export function summarizeRecoveryReadiness(params: {
  sleep?: SleepEntry[];
  recovery?: RecoveryCheckIn[];
  wearable?: WearableDailyMetrics[];
  reports?: SessionReport[];
}): RecoveryReadinessSummary {
  const latestSleep = latestByDate(params.sleep ?? []);
  const latestRecovery = latestByDate(params.recovery ?? []);
  const latestWearable = latestByDate(params.wearable ?? []);
  const progress = summarizeLongTermProgress(params.reports ?? []);
  const riskFlags: string[] = [];
  let adjustment = 0;

  if (latestSleep && latestSleep.durationHours < 6) {
    riskFlags.push("short_sleep");
    adjustment -= 2;
  }
  if (latestSleep?.quality === "poor") {
    riskFlags.push("poor_sleep_quality");
    adjustment -= 1;
  }
  if (latestRecovery?.soreness === "high") {
    riskFlags.push("high_soreness");
    adjustment -= 3;
  } else if (latestRecovery?.soreness === "moderate") {
    riskFlags.push("moderate_soreness");
    adjustment -= 1;
  }
  if (latestRecovery?.stress === "high") {
    riskFlags.push("high_stress");
    adjustment -= 1;
  }
  if (latestRecovery?.painFlags.some((flag) => flag !== "None")) {
    riskFlags.push("pain_flag");
    adjustment -= 4;
  }
  if (latestWearable?.restingHeartRate && latestWearable.restingHeartRate > 90) {
    riskFlags.push("elevated_resting_heart_rate");
    adjustment -= 2;
  }
  if (progress.safetyStops > 0) {
    riskFlags.push("recent_safety_stop");
    adjustment -= 5;
  }
  if (progress.fatigueSessions >= 2) {
    riskFlags.push("repeated_fatigue");
    adjustment -= 2;
  }

  const nextAction = riskFlags.includes("pain_flag") || riskFlags.includes("recent_safety_stop")
    ? "stop_and_seek_guidance"
    : adjustment <= -5
      ? "swap_to_recovery"
      : adjustment <= -3
        ? "reduce_intensity"
        : adjustment < 0
          ? "extend_rest"
          : "train_as_planned";

  return {
    readinessAdjustment: adjustment,
    riskFlags,
    nextAction,
    explanation: recoveryExplanation(nextAction, riskFlags)
  };
}

export function defaultHealthProviderDiagnostics(provider: "apple_health" | "google_fit"): HealthProviderDiagnostics {
  return {
    provider,
    status: "unverified",
    message: `${provider === "apple_health" ? "Apple Health" : "Google Fit"} is modeled but not physically verified in this environment.`
  };
}

function reportSets(report: SessionReport): SetSummary[] {
  const sets = report.setResults.length ? report.setResults : [report.currentSet];
  return sets.filter(Boolean);
}

function formTrend(reports: SessionReport[]): LongTermProgressSummary["formTrend"] {
  const scores = reports
    .map((report) => reportSets(report))
    .map((sets) => sets.length ? Math.round(sets.reduce((sum, set) => sum + set.averageFormScore, 0) / sets.length) : 0)
    .filter((score) => score > 0);
  if (scores.length < 3) return "insufficient_data";
  const firstHalf = scores.slice(0, Math.floor(scores.length / 2));
  const secondHalf = scores.slice(Math.floor(scores.length / 2));
  const first = average(firstHalf);
  const second = average(secondHalf);
  if (second - first >= 4) return "improving";
  if (first - second >= 4) return "declining";
  return "stable";
}

function mostCommonFault(sets: SetSummary[]): FormFaultCode | "none" {
  const totals = new Map<FormFaultCode, number>();
  for (const set of sets) {
    for (const [code, count] of Object.entries(set.faults)) {
      totals.set(code as FormFaultCode, (totals.get(code as FormFaultCode) ?? 0) + count);
    }
  }
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  return sorted[0]?.[1] ? sorted[0][0] : "none";
}

function nextFocus(params: {
  averageFormScore: number;
  partialReps: number;
  missedReps: number;
  fatigueSessions: number;
  safetyStops: number;
  topFault: FormFaultCode | "none";
}) {
  if (params.safetyStops > 0) return "Stop progression and use recovery guidance before the next workout.";
  if (params.fatigueSessions >= 2) return "Extend rest and repeat targets until fatigue signals settle.";
  if (params.partialReps >= 3 || params.missedReps > 0) return "Repeat or regress targets until range of motion is clean.";
  if (params.averageFormScore >= 92) return "Allow only a small progression after another clean session.";
  if (params.topFault !== "none") return `Prioritize ${params.topFault.replace(/_/g, " ")} correction.`;
  return "Keep the current progression steady.";
}

function recoveryExplanation(nextAction: RecoveryReadinessSummary["nextAction"], riskFlags: string[]) {
  if (nextAction === "stop_and_seek_guidance") return "Stop progression today. Rest and seek professional guidance for serious or persistent symptoms.";
  if (nextAction === "swap_to_recovery") return "Use a recovery session today because recovery signals are stacked.";
  if (nextAction === "reduce_intensity") return "Reduce intensity and targets today; do not chase progression.";
  if (nextAction === "extend_rest") return "Train only with longer rests and conservative targets.";
  return riskFlags.length ? "Train conservatively." : "Train as planned.";
}

function latestByDate<T extends { date: string }>(items: T[]) {
  return [...items].sort((a, b) => b.date.localeCompare(a.date))[0];
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}
