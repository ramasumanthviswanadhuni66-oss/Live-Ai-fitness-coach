import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  type DimensionValue
} from "react-native";
import Constants from "expo-constants";
import * as Speech from "expo-speech";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import type { Session } from "@supabase/supabase-js";
import { Camera, useCameraDevice, useCameraPermission, usePreviewOutput } from "react-native-vision-camera";
import {
  createInitialCoachVoiceOrchestratorState,
  deliverCoachVoiceCue,
  selectCoachVoiceCue
} from "./src/coach/coachVoiceOrchestrator";
import {
  advanceLiveCoachTime,
  confirmLiveCoachReady,
  createInitialLiveCoachState,
  ingestCameraPoseFrame,
  markLiveCoachCueHandled,
  openLiveCoachSession,
  updateLiveCoachCameraPermission
} from "./src/coach/liveCoachRuntime";
import { insightCards } from "./src/coach/sessionReporter";
import { canUseRealtimeAudioTransport, prepareRealtimeCoachSession, speakRealtimeCoachCue } from "./src/coach/realtimeVoiceBridge";
import type { CoachVoiceStyle, LiveCoachState, PoseFrame, SessionReport, SpokenCoachCue, WeeklyWorkoutDay, WeeklyWorkoutPlan } from "./src/coach/types";
import { AppleVisionPoseProvider, isAppleVisionPoseProviderAvailable } from "./src/pose";
import { getActiveSession, onAuthSessionChange, signInWithEmail, signOut, signUpWithEmail } from "./src/supabase/auth";
import { supabaseConfigured } from "./src/supabase/client";
import {
  fetchActiveWorkoutPlan,
  fetchDailyActivities,
  fetchUserProfile,
  saveDailyActivity,
  saveLiveCoachEvent,
  saveLiveCoachSession,
  savePoseProviderDiagnostics,
  saveWorkoutAdaptation,
  saveWorkoutCompletion,
  saveWorkoutPlan,
  saveWorkoutPlanRevision,
  saveSpokenCoachCue,
  trackAnalyticsEvent,
  upsertUserProfile
} from "./src/supabase/repositories";
import {
  buildWorkoutCompletionPayload,
  createDeterministicWorkoutPlan,
  createLiveWorkoutPlanFromWeeklyDay,
  loadOrGenerateWorkoutPlan,
  markWorkoutDayCompleted,
  markWorkoutDayInProgress,
  normalizeWeeklyWorkoutPlan,
  selectTodayWorkout
} from "./src/workouts/planService";
import { adaptPlanAfterSession, adaptationDecisionToSummary } from "./src/workouts/adaptationService";
import { createDefaultEntitlement, resolveAccountAccess } from "./src/workouts/accountService";
import { summarizeLongTermProgress, summarizeRecoveryReadiness } from "./src/workouts/progressService";
import {
  createUnavailablePoseSnapshot,
  poseProviderStatusMessage,
  poseSnapshotToDiagnosticsPayload,
  type PoseProviderSnapshot
} from "./src/pose";

type Mode = "welcome" | "onboarding" | "planReady" | "app";
type Tab = "home" | "daily" | "account" | "plan" | "library" | "live" | "progress";
type AuthMode = "login" | "signup";

const EXPO_GO_LIVE_COACH_WARNING = "Live Coach production features require an iOS development build. Expo Go is not supported for real-time pose detection.";
const isExpoGoRuntime = Constants.appOwnership === "expo";
const COACH_VOICE_STYLES: CoachVoiceStyle[] = ["calm", "balanced", "high_energy"];
const COACH_VOICE_STYLE_LABELS: Record<CoachVoiceStyle, string> = {
  calm: "Calm",
  balanced: "Balanced",
  high_energy: "High energy"
};

function voiceStatusFromSource(source: SpokenCoachCue["source"]) {
  if (source === "realtime") return "Realtime voice";
  if (source === "expo_speech") return "Expo Speech fallback";
  if (source === "muted") return "Voice muted";
  return "Cue skipped";
}

type Profile = {
  gender: string;
  focusAreas: string[];
  mainGoal: string;
  motivation: string;
  currentShape: string;
  desiredShape: string;
  bellyType: string;
  idealBodyWhen: string;
  workoutFrequency: string;
  restNotifications: string;
  currentRole: string;
  injuries: string[];
  fitnessLevel: string;
  activityLevel: string;
  activities: string[];
  pastExperience: string;
  goals: string[];
  concerns: string[];
  pain: string[];
  bodyType: string;
  level: string;
  equipment: string[];
  planLength: string;
  focus: string;
  music: string;
  warmup: string;
  autoRest: string;
};

type Metrics = {
  age: string;
  height: string;
  weight: string;
  targetWeight: string;
  heightUnit: string;
  weightUnit: string;
  pushups: string;
  squats: string;
  plank: string;
  burpees: string;
  minutes: string;
};

type DailyActivity = {
  id: string;
  name: string;
  date: string;
  duration: number;
  distance?: number;
  pace?: string;
  calories?: number;
  steps?: number;
  startTime: string;
  endTime: string;
  effort?: string;
  sessionType?: string;
  summary: string;
  category: string;
  muscleGroups: string[];
};

type ActivityDraft = {
  activity: string;
  date: string;
  duration: string;
  distance: string;
  pace: string;
  calories: string;
  steps: string;
  startTime: string;
  endTime: string;
  effort: string;
  sessionType: string;
};

type ActivityDraftKey = keyof ActivityDraft;

type ActivityField = {
  key: ActivityDraftKey;
  label: string;
  suffix?: string;
  placeholder?: string;
  keyboard?: "default" | "number-pad" | "decimal-pad";
};

type DashboardSummary = ReturnType<typeof buildDashboardSummary>;
type AdaptationSummaryView = ReturnType<typeof adaptationDecisionToSummary>;
type PlatformOverview = {
  tier: string;
  capabilities: string;
  programSource: string;
  progress: string;
  recovery: string;
  safeNextAction: string;
};

const COLORS = {
  ink: "#091114",
  ink2: "#15262B",
  deep: "#081115",
  surface: "#F7FAF7",
  muted: "#6F8188",
  line: "rgba(9, 17, 20, 0.10)",
  white: "#FFFFFF",
  mint: "#B8F476",
  teal: "#2BD4A7",
  amber: "#FFB84D",
  blue: "#5C8DFF",
  coral: "#FF6B7F"
};

const ACTIVITY_OPTIONS = [
  "Running",
  "Walking",
  "Football",
  "Cycling",
  "Basketball",
  "Swimming",
  "Boxing",
  "Aerobic Gymnastics",
  "Dance",
  "Skipping Rope",
  "Archery",
  "Badminton",
  "Billiards",
  "Bowling",
  "Climbing",
  "Cricket",
  "Dodgeball",
  "Elliptical Trainer",
  "Fencing",
  "Fishing",
  "Floorball",
  "Golf",
  "Handball",
  "Hiking",
  "Hockey",
  "Ice Hockey",
  "Jogging",
  "Meditation",
  "Gymnastics",
  "Yoga",
  "Rock Climbing",
  "Rowing",
  "Rugby",
  "Skating",
  "Skiing",
  "Skateboarding",
  "Surfing",
  "Table Tennis",
  "Tai Chi",
  "Tennis",
  "Triathlon",
  "Volleyball",
  "Water Polo",
  "Water Skiing",
  "Wrestling",
  "Zorbing"
].sort((a, b) => a.localeCompare(b));

const WEEK_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const DISTANCE_ACTIVITIES = new Set([
  "Running",
  "Walking",
  "Cycling",
  "Swimming",
  "Jogging",
  "Hiking",
  "Rowing",
  "Skating",
  "Skiing",
  "Skateboarding",
  "Surfing",
  "Triathlon",
  "Water Skiing",
  "Elliptical Trainer"
]);

const PACE_ACTIVITIES = new Set(["Running", "Walking", "Jogging", "Cycling", "Swimming", "Rowing"]);
const STEP_ACTIVITIES = new Set(["Walking", "Hiking", "Jogging", "Running"]);
const EFFORT_ACTIVITIES = new Set(["Football", "Basketball", "Boxing", "Cricket", "Dodgeball", "Floorball", "Handball", "Hockey", "Ice Hockey", "Rugby", "Tennis", "Volleyball", "Water Polo", "Wrestling", "Badminton"]);
const SESSION_TYPE_ACTIVITIES = new Set(["Meditation", "Yoga", "Tai Chi", "Dance", "Gymnastics", "Aerobic Gymnastics"]);

const DEFAULT_PROFILE: Profile = {
  gender: "Male",
  focusAreas: ["Shoulder", "Chest", "Abs", "Leg", "Full body"],
  mainGoal: "Lose weight",
  motivation: "Look more attractive",
  currentShape: "Medium",
  desiredShape: "Toned",
  bellyType: "Normal belly",
  idealBodyWhen: "Right now",
  workoutFrequency: "4 days/week",
  restNotifications: "Enabled",
  currentRole: "Full-time employee",
  injuries: ["None"],
  fitnessLevel: "Beginner",
  activityLevel: "I sit at my desk all day",
  activities: ["At-home fitness", "Stretch", "Posture workout"],
  pastExperience: "Succeeded but didn't maintain",
  goals: ["Lose weight"],
  concerns: ["Belly fat", "Posture"],
  pain: ["None"],
  bodyType: "Athletic",
  level: "Beginner",
  equipment: ["Mat", "Chair"],
  planLength: "12 weeks",
  focus: "Calisthenics skill",
  music: "High energy",
  warmup: "Joint-care",
  autoRest: "Coach decides"
};

const DEFAULT_METRICS: Metrics = {
  age: "27",
  height: "176",
  weight: "74",
  targetWeight: "68",
  heightUnit: "cm",
  weightUnit: "kg",
  pushups: "14",
  squats: "32",
  plank: "55",
  burpees: "9",
  minutes: "35"
};

const onboarding = [
  {
    title: "What's your gender?",
    copy: "This helps your coach estimate starting ranges and personalize body-shape visuals.",
    type: "gender"
  },
  {
    title: "What's your focus area?",
    copy: "Choose any areas you want. Select Full body to automatically include every area.",
    type: "focusAreas"
  },
  {
    title: "What's your main goal?",
    copy: "The plan will tune intensity, nutrition prompts, and weekly progression around this.",
    type: "single",
    key: "mainGoal",
    options: ["Lose weight", "Build muscle", "Keep fit"]
  },
  {
    title: "What do you want the most?",
    copy: "Pick the outcome that will keep you motivated when workouts get difficult.",
    type: "single",
    key: "motivation",
    options: ["Look more attractive", "Gain confidence and vitality", "Relieve sedentary pain and sleep better"]
  },
  {
    title: "What's your current body shape?",
    copy: "This is only for personalization, not judgment. Choose the closest match.",
    type: "currentShape"
  },
  {
    title: "What's your desired body shape?",
    copy: "Choose the target look you want your plan to move toward.",
    type: "desiredShape"
  },
  {
    title: "What's your age?",
    copy: "Use the roller scale so the coach can set safe intensity and recovery pacing.",
    type: "age"
  },
  {
    title: "What's your height?",
    copy: "Switch between centimeters and feet/inches anytime.",
    type: "height"
  },
  {
    title: "What's your weight?",
    copy: "Choose your weight and see your current BMI immediately.",
    type: "weight"
  },
  {
    title: "What's your target weight?",
    copy: "The coach will estimate whether your goal looks achievable, moderate, or challenging.",
    type: "targetWeight"
  },
  {
    title: "Which belly type matches you?",
    copy: "This helps the plan choose core, posture, breathing, and recovery emphasis.",
    type: "belly"
  },
  {
    title: "When was the last time you had your ideal body?",
    copy: "This helps estimate habit rebuilding time and how fast changes may feel realistic.",
    type: "single",
    key: "idealBodyWhen",
    options: ["Right now", "One year ago", "1-3 years ago", "More than 3 years ago", "Never"]
  },
  {
    title: "How often would you like to work out?",
    copy: "Choose the minimum weekly rhythm you can realistically keep.",
    type: "single",
    key: "workoutFrequency",
    options: ["2 days/week", "3 days/week", "4 days/week", "5 days/week", "6 days/week", "Every day"]
  },
  {
    title: "Enable rest notifications?",
    copy: "Rest reminders help keep recovery consistent and prevent skipped cooldowns.",
    type: "single",
    key: "restNotifications",
    options: ["Enabled", "Only workout days", "Disabled"]
  },
  {
    title: "What's your current role?",
    copy: "Your daily schedule changes workout timing, reminder style, and fatigue assumptions.",
    type: "role"
  },
  {
    title: "Have you suffered any injuries recently?",
    copy: "Select any pain, pins and numbness, or joint areas the coach should protect.",
    type: "injuries"
  },
  {
    title: "Your safety adjustment",
    copy: "Based on your answer, the coach adapts warm-ups, exercise choices, and intensity.",
    type: "injuryFeedback"
  },
  {
    title: "Estimated visible change",
    copy: "This is a practical forecast, not a guarantee. Consistency and recovery still lead.",
    type: "timeline"
  },
  {
    title: "How would you rate your fitness level?",
    copy: "Choose the level that best matches your current ability.",
    type: "single",
    key: "fitnessLevel",
    options: ["Beginner", "Intermediate", "Advanced"]
  },
  {
    title: "What's your activity level?",
    copy: "Daily movement outside workouts changes your starting calorie burn and recovery needs.",
    type: "single",
    key: "activityLevel",
    options: [
      "I sit at my desk all day",
      "I occasionally exercise or walk for 30 minutes",
      "I spend an hour or more working out every day",
      "I love working out and want more exercises"
    ]
  },
  {
    title: "What activities do you enjoy?",
    copy: "Pick as many as you like. The coach will blend these into your plan.",
    type: "activities"
  },
  {
    title: "How was your past experience with keeping fit?",
    copy: "This helps your coach choose the right accountability style.",
    type: "single",
    key: "pastExperience",
    options: ["I have succeeded before", "Succeeded but didn't maintain", "I was fit, but not now", "I tried, then gave up"]
  }
];

const exercises = [
  {
    name: "Incline push-up",
    level: "Newbie",
    area: "Chest",
    gear: "Chair",
    dose: "3 x 10",
    cue: "Keep ribs down, neck neutral, and lower until elbows pass 90 degrees."
  },
  {
    name: "Squat to calf raise",
    level: "Newbie",
    area: "Legs",
    gear: "Mat",
    dose: "3 x 14",
    cue: "Track knees over toes and finish tall on the toes."
  },
  {
    name: "Hollow body hold",
    level: "Medium",
    area: "Core",
    gear: "Mat",
    dose: "4 x 25s",
    cue: "Press the low back down and breathe through the hold."
  },
  {
    name: "Pike push-up",
    level: "Advanced",
    area: "Upper",
    gear: "Mat",
    dose: "4 x 8",
    cue: "Stack hips high and move the head between the hands."
  }
];

function n(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function bodyWidth(value: string) {
  if (["Skinny", "Lean"].includes(value)) return 28;
  if (["Medium", "Toned", "Fit", "Normal belly"].includes(value)) return 36;
  if (["Flabby", "Curvy", "Chubby belly", "Stressed-out belly"].includes(value)) return 46;
  if (["Muscular", "Alcohol belly"].includes(value)) return 52;
  return 58;
}

function bmiValue(metrics: Metrics) {
  const heightM = n(metrics.height) / 100;
  if (!heightM) return 0;
  return n(metrics.weight) / (heightM * heightM);
}

function targetWeightInsight(metrics: Metrics) {
  const diff = Math.abs(n(metrics.weight) - n(metrics.targetWeight));
  if (diff < 2) return { title: "Maintenance goal", copy: "Your target is close to your current weight, so the plan will focus on body composition." };
  if (diff <= 6) return { title: "Achievable goal", copy: "This looks realistic with steady weekly workouts and recovery reminders." };
  if (diff <= 12) return { title: "Moderate challenge", copy: "This can work, but the app should pace progress over several phases." };
  return { title: "Challenging goal", copy: "This goal needs a longer plan, careful recovery, and progress checkpoints." };
}

function changeEstimate(profile: Profile, metrics: Metrics) {
  const weightDiff = Math.abs(n(metrics.weight) - n(metrics.targetWeight));
  const injuryDelay = profile.injuries.filter((item) => item !== "None").length * 2;
  const levelDelay = profile.fitnessLevel === "Beginner" ? 4 : profile.fitnessLevel === "Intermediate" ? 2 : 0;
  const targetDelay = ["Muscular", "Extra muscular"].includes(profile.desiredShape) ? 6 : 0;
  const baseWeeks = Math.min(32, Math.max(6, Math.round(weightDiff * 1.2 + injuryDelay + levelDelay + targetDelay)));
  return {
    range: `${baseWeeks}-${baseWeeks + 4} weeks`,
    copy: `With ${profile.workoutFrequency.toLowerCase()}, your first noticeable changes should be realistic around this window.`
  };
}

function readiness(metrics: Metrics, profile: Profile) {
  const strength = Math.min(30, n(metrics.pushups) * 1.2 + n(metrics.squats) * 0.3);
  const stamina = Math.min(28, n(metrics.plank) * 0.26 + n(metrics.burpees) * 1.1);
  const consistency = n(metrics.minutes) >= 35 ? 22 : 16;
  const concernPenalty = profile.concerns.length > 3 ? 5 : 0;
  const painPenalty = profile.pain.includes("None") ? 0 : 7;
  return Math.min(96, Math.max(48, Math.round(34 + strength + stamina + consistency - concernPenalty - painPenalty)));
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfWeek(date: Date) {
  const dayIndex = (date.getDay() + 6) % 7;
  return addDays(startOfDay(date), -dayIndex);
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return startOfDay(next);
}

function dateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function dateFromKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatShortDate(key: string) {
  return dateFromKey(key).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatWeekRange(days: Date[]) {
  return `${days[0].toLocaleDateString(undefined, { month: "short", day: "numeric" })} - ${days[6].toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function weekDaysFor(date: Date) {
  const start = startOfWeek(date);
  return WEEK_LABELS.map((label, index) => ({ label, date: addDays(start, index), key: dateKey(addDays(start, index)) }));
}

function relativeDateLabel(date: Date, today: Date) {
  const diff = Math.round((startOfDay(date).getTime() - startOfDay(today).getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === -1) return "Yesterday";
  if (diff === -2) return "Two days ago";
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function workoutFrequencyTarget(value: string) {
  if (value === "Every day") return 7;
  const match = value.match(/\d+/);
  return match ? Number(match[0]) : 4;
}

function activityCategory(name: string) {
  if (["Meditation", "Yoga", "Tai Chi"].includes(name)) return "Recovery";
  if (SESSION_TYPE_ACTIVITIES.has(name)) return "Mobility";
  if (["Boxing", "Fencing", "Wrestling"].includes(name)) return "Combat";
  if (EFFORT_ACTIVITIES.has(name)) return "Sport";
  if (DISTANCE_ACTIVITIES.has(name)) return "Cardio";
  return "Skill";
}

function muscleGroupsForActivity(name: string) {
  if (["Yoga", "Tai Chi", "Meditation"].includes(name)) return ["Mobility", "Core"];
  if (["Swimming", "Rowing", "Water Polo"].includes(name)) return ["Back", "Shoulders", "Cardio"];
  if (["Boxing", "Fencing", "Wrestling"].includes(name)) return ["Upper", "Core", "Conditioning"];
  if (["Basketball", "Football", "Rugby", "Tennis", "Badminton", "Volleyball", "Cricket", "Hockey", "Ice Hockey"].includes(name)) return ["Legs", "Core", "Agility"];
  if (["Climbing", "Rock Climbing", "Gymnastics", "Aerobic Gymnastics"].includes(name)) return ["Core", "Grip", "Shoulders"];
  if (DISTANCE_ACTIVITIES.has(name)) return ["Legs", "Cardio"];
  return ["Full body"];
}

function caloriesPerMinute(name: string) {
  if (["Running", "Skipping Rope", "Boxing", "Triathlon"].includes(name)) return 9;
  if (["Cycling", "Swimming", "Rowing", "Football", "Basketball", "Rugby"].includes(name)) return 8;
  if (["Jogging", "Hiking", "Tennis", "Badminton", "Dance", "Aerobic Gymnastics"].includes(name)) return 6;
  if (["Walking", "Yoga", "Tai Chi", "Meditation"].includes(name)) return 3;
  return 5;
}

function estimatedCalories(name: string, duration: number) {
  return Math.round(duration * caloriesPerMinute(name));
}

function activityFieldsFor(activity: string): ActivityField[] {
  const fields: ActivityField[] = [
    { key: "duration", label: "Duration", suffix: "min", keyboard: "number-pad" }
  ];

  if (activity === "Meditation") return fields;
  if (DISTANCE_ACTIVITIES.has(activity)) fields.push({ key: "distance", label: "Distance", suffix: "km", keyboard: "decimal-pad" });
  if (STEP_ACTIVITIES.has(activity)) fields.push({ key: "steps", label: "Steps", keyboard: "number-pad" });
  if (PACE_ACTIVITIES.has(activity)) fields.push({ key: "pace", label: "Pace", placeholder: "6:20 / km" });
  if (activity !== "Meditation") fields.push({ key: "calories", label: "Calories", suffix: "kcal", keyboard: "number-pad" });
  if (EFFORT_ACTIVITIES.has(activity)) fields.push({ key: "effort", label: "Effort level", placeholder: "Moderate" });
  if (SESSION_TYPE_ACTIVITIES.has(activity)) fields.push({ key: "sessionType", label: "Session type", placeholder: activity === "Yoga" ? "Mobility flow" : "Technique" });

  return fields;
}

function createActivityDraft(date = dateKey(startOfDay(new Date())), activity = "Running"): ActivityDraft {
  return {
    activity,
    date,
    duration: activity === "Meditation" ? "12" : "35",
    distance: activity === "Running" ? "5.2" : "",
    pace: activity === "Running" ? "6:25 / km" : "",
    calories: "",
    steps: "",
    startTime: "6:15 AM",
    endTime: "6:50 AM",
    effort: "Moderate",
    sessionType: activity === "Yoga" ? "Mobility flow" : ""
  };
}

function createActivityFromDraft(draft: ActivityDraft): DailyActivity {
  const duration = Math.max(1, n(draft.duration) || 30);
  const calories = n(draft.calories) || estimatedCalories(draft.activity, duration);
  const distance = n(draft.distance);
  const steps = n(draft.steps);
  const details = [
    distance ? `${distance} km` : "",
    steps ? `${steps} steps` : "",
    draft.pace ? `${draft.pace} pace` : "",
    draft.effort ? `${draft.effort} effort` : "",
    draft.sessionType ? draft.sessionType : ""
  ].filter(Boolean);

  return {
    id: `${draft.date}-${draft.activity}-${Date.now()}`,
    name: draft.activity,
    date: draft.date,
    duration,
    distance: distance || undefined,
    pace: draft.pace || undefined,
    calories,
    steps: steps || undefined,
    startTime: draft.startTime || "6:15 AM",
    endTime: draft.endTime || "6:50 AM",
    effort: draft.effort || undefined,
    sessionType: draft.sessionType || undefined,
    category: activityCategory(draft.activity),
    muscleGroups: muscleGroupsForActivity(draft.activity),
    summary: details.length ? details.join(" | ") : `${duration} minutes logged with steady effort.`
  };
}

function makeDemoActivity(offset: number, name: string, duration: number, calories: number, startTime: string, endTime: string, extra: Partial<DailyActivity> = {}): DailyActivity {
  const date = dateKey(addDays(new Date(), offset));
  return {
    id: `${date}-${name}-${offset}`,
    name,
    date,
    duration,
    calories,
    startTime,
    endTime,
    category: activityCategory(name),
    muscleGroups: muscleGroupsForActivity(name),
    summary: extra.summary || `${name} kept your ${activityCategory(name).toLowerCase()} rhythm moving.`,
    ...extra
  };
}

function createDemoActivities() {
  return [
    makeDemoActivity(0, "Running", 50, 420, "6:15 AM", "7:05 AM", { distance: 6.1, pace: "6:18 / km", summary: "Controlled aerobic run with a stronger final 10 minutes." }),
    makeDemoActivity(-1, "Yoga", 28, 96, "7:10 AM", "7:38 AM", { sessionType: "Mobility flow", summary: "Hip mobility and core breathing after yesterday's leg fatigue." }),
    makeDemoActivity(-2, "Cycling", 42, 310, "6:25 PM", "7:07 PM", { distance: 14.2, summary: "Moderate ride with steady cadence and low joint stress." }),
    makeDemoActivity(-4, "Boxing", 34, 285, "6:40 PM", "7:14 PM", { effort: "High", summary: "Sharp rounds, high effort, and good conditioning load." }),
    makeDemoActivity(-6, "Walking", 45, 170, "7:20 AM", "8:05 AM", { distance: 4.1, steps: 5600, summary: "Easy recovery walk to keep the week active." }),
    makeDemoActivity(-8, "Swimming", 38, 300, "6:35 AM", "7:13 AM", { distance: 1.1, summary: "Upper-body endurance session with low impact." }),
    makeDemoActivity(-10, "Basketball", 55, 430, "7:00 PM", "7:55 PM", { effort: "High", summary: "Explosive intervals, lateral movement, and high energy." }),
    makeDemoActivity(-13, "Meditation", 14, 42, "9:25 PM", "9:39 PM", { sessionType: "Breath reset", summary: "Short recovery practice to improve sleep readiness." }),
    makeDemoActivity(-16, "Jogging", 32, 240, "6:20 AM", "6:52 AM", { distance: 4.4, pace: "7:15 / km", summary: "Light jog focused on consistency instead of speed." }),
    makeDemoActivity(-20, "Dance", 40, 235, "6:50 PM", "7:30 PM", { sessionType: "Cardio dance", summary: "Fun conditioning session with full-body movement." }),
    makeDemoActivity(-23, "Rowing", 30, 255, "6:10 AM", "6:40 AM", { distance: 6.5, summary: "Back and cardio blend with even pacing." }),
    makeDemoActivity(-27, "Hiking", 75, 460, "8:15 AM", "9:30 AM", { distance: 6.8, steps: 9300, summary: "Longer outdoor session and solid weekly volume." })
  ];
}

function activityToSupabasePayload(activity: DailyActivity) {
  return {
    id: activity.id,
    activityDate: activity.date,
    activityType: activity.name,
    category: activity.category,
    durationMinutes: activity.duration,
    calories: activity.calories,
    distance: activity.distance,
    steps: activity.steps,
    startTime: activity.startTime,
    endTime: activity.endTime,
    summary: activity.summary,
    raw: activity as unknown as Record<string, unknown>
  };
}

function activityFromSupabaseRow(row: any): DailyActivity {
  const raw = (row.raw ?? {}) as Partial<DailyActivity>;
  return {
    id: row.id,
    name: row.activity_type,
    date: row.activity_date,
    duration: row.duration_minutes,
    calories: row.calories ?? raw.calories,
    distance: row.distance ?? raw.distance,
    pace: raw.pace,
    steps: row.steps ?? raw.steps,
    startTime: row.start_time ?? raw.startTime ?? "6:15 AM",
    endTime: row.end_time ?? raw.endTime ?? "6:50 AM",
    effort: raw.effort,
    sessionType: raw.sessionType,
    category: row.category ?? raw.category ?? activityCategory(row.activity_type),
    muscleGroups: raw.muscleGroups ?? muscleGroupsForActivity(row.activity_type),
    summary: row.summary ?? raw.summary ?? `${row.duration_minutes} minutes logged.`
  };
}

function buildWorkoutPlanSnapshot(profile: Profile, metrics: Metrics, score: number) {
  return {
    planLengthWeeks: 12,
    generatedAt: new Date().toISOString(),
    userGoal: profile.mainGoal,
    fitnessLevel: profile.fitnessLevel,
    readinessScore: score,
    equipment: profile.equipment,
    constraints: {
      injuries: profile.injuries,
      pain: profile.pain,
      concerns: profile.concerns
    },
    metrics,
    weeklyStructure: [
      "Foundation and movement standards",
      "Stamina and low-rest endurance",
      "Strength skill work",
      "Core and posture",
      "Recovery and mobility"
    ],
    safety: [
      "Stop for sharp pain, dizziness, chest tightness, or unusual shortness of breath.",
      "AI voice can explain cues but cannot override deterministic safety flags."
    ]
  };
}

function buildDashboardSummary(activities: DailyActivity[], profile: Profile, metrics: Metrics, score: number) {
  const today = startOfDay(new Date());
  const todayKey = dateKey(today);
  const weekDays = weekDaysFor(today);
  const weekKeys = weekDays.map((day) => day.key);
  const weeklyTarget = workoutFrequencyTarget(profile.workoutFrequency);
  const activityDates = new Set(activities.map((activity) => activity.date));
  const weekActivities = activities.filter((activity) => weekKeys.includes(activity.date));
  const monthActivities = activities.filter((activity) => {
    const date = dateFromKey(activity.date);
    return date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth();
  });
  const sorted = [...activities].sort((a, b) => dateFromKey(b.date).getTime() - dateFromKey(a.date).getTime());
  const activeWeekDays = new Set(weekActivities.map((activity) => activity.date));
  const activeMonthDays = new Set(monthActivities.map((activity) => activity.date));
  const currentDayIndex = (today.getDay() + 6) % 7;
  const expectedActiveDays = Math.max(1, currentDayIndex + 1);
  const todayActivities = activities.filter((activity) => activity.date === todayKey);
  const streak = calculateStreak(activityDates, today);
  const totalDuration = activities.reduce((sum, activity) => sum + activity.duration, 0);
  const totalCalories = activities.reduce((sum, activity) => sum + (activity.calories || estimatedCalories(activity.name, activity.duration)), 0);
  const goalCompletion = Math.min(100, Math.round((activeWeekDays.size / weeklyTarget) * 100));
  const consistency = Math.min(100, Math.round((activeWeekDays.size / expectedActiveDays) * 100));
  const monthlyGoal = Math.max(weeklyTarget * 4, 12);
  const monthlyCompletion = Math.min(100, Math.round((activeMonthDays.size / monthlyGoal) * 100));
  const missedWeekDays = weekDays
    .filter((day) => day.date.getTime() < today.getTime() && !activeWeekDays.has(day.key))
    .map((day) => day.label);
  const durationByDay = weekDays.map((day) => weekActivities.filter((activity) => activity.date === day.key).reduce((sum, activity) => sum + activity.duration, 0));
  const caloriesByDay = weekDays.map((day) => weekActivities.filter((activity) => activity.date === day.key).reduce((sum, activity) => sum + (activity.calories || 0), 0));
  const typeBreakdown = countBy(activities, (activity) => activity.category);
  const muscleGroups = countBy(activities.flatMap((activity) => activity.muscleGroups), (item) => item);
  const recent = sorted[0];
  const bestDuration = sorted.reduce((best, activity) => Math.max(best, activity.duration), 0);
  const bestCalories = sorted.reduce((best, activity) => Math.max(best, activity.calories || 0), 0);
  const weightDiff = n(metrics.weight) - n(metrics.targetWeight);

  return {
    today,
    todayKey,
    weekDays,
    weeklyTarget,
    totalWorkoutDays: new Set(activities.map((activity) => activity.date)).size,
    workoutsCompleted: activities.length,
    totalDuration,
    totalCalories,
    streak,
    goalCompletion,
    monthlyCompletion,
    consistency,
    activeWeekDays,
    missedWeekDays,
    durationByDay,
    caloriesByDay,
    typeBreakdown,
    muscleGroups,
    recent,
    todayActivities,
    plannedWorkout: {
      name: profile.focus === "Lose weight" ? "Low-impact intervals" : profile.focus,
      time: todayActivities.length ? "Done today" : "Tonight",
      copy: score > 82 ? "Add technique work only if energy stays high." : "Keep this session controlled and camera-check your first set."
    },
    bestDuration,
    bestCalories,
    bodyProgress: {
      currentWeight: `${metrics.weight} ${metrics.weightUnit}`,
      targetWeight: `${metrics.targetWeight} ${metrics.weightUnit}`,
      copy: Math.abs(weightDiff) < 1 ? "You are close to target. Shift attention to strength quality and consistency." : `${Math.abs(weightDiff).toFixed(0)} ${metrics.weightUnit} ${weightDiff > 0 ? "to target" : "below target"} with a steady weekly rhythm.`
    }
  };
}

function calculateStreak(activityDates: Set<string>, today: Date) {
  const startOffset = activityDates.has(dateKey(today)) ? 0 : -1;
  let streak = 0;
  for (let offset = startOffset; offset > -180; offset -= 1) {
    if (!activityDates.has(dateKey(addDays(today, offset)))) break;
    streak += 1;
  }
  return streak;
}

function countBy<T>(items: T[], getKey: (item: T) => string) {
  return items.reduce<Record<string, number>>((counts, item) => {
    const key = getKey(item);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

export default function App() {
  const [mode, setMode] = useState<Mode>("welcome");
  const [step, setStep] = useState(0);
  const [tab, setTab] = useState<Tab>("home");
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [metrics, setMetrics] = useState<Metrics>(DEFAULT_METRICS);
  const [activities, setActivities] = useState<DailyActivity[]>(() => createDemoActivities());
  const [favorites, setFavorites] = useState<string[]>(["Incline push-up"]);
  const [cached, setCached] = useState<string[]>(["Squat to calf raise"]);
  const [liveCoach, setLiveCoach] = useState<LiveCoachState>(() => createInitialLiveCoachState());
  const [workoutPlan, setWorkoutPlan] = useState<Record<string, unknown> | null>(null);
  const [workoutPlanId, setWorkoutPlanId] = useState<string | undefined>(undefined);
  const [workoutPlanSource, setWorkoutPlanSource] = useState("local");
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(supabaseConfigured);
  const [authError, setAuthError] = useState("");
  const [syncStatus, setSyncStatus] = useState("");
  const [latestAdaptationSummary, setLatestAdaptationSummary] = useState<AdaptationSummaryView | null>(null);
  const poseProviderSnapshotRef = useRef<PoseProviderSnapshot>(createUnavailablePoseSnapshot());
  const completedLiveSessionIds = useRef(new Set<string>());

  const score = useMemo(() => readiness(metrics, profile), [metrics, profile]);
  const fallbackWorkoutPlan = useMemo(
    () => createDeterministicWorkoutPlan(profile as unknown as Record<string, unknown>, metrics as unknown as Record<string, unknown>, score),
    [metrics, profile, score]
  );
  const normalizedWorkoutPlan = useMemo(
    () => normalizeWeeklyWorkoutPlan(workoutPlan ?? fallbackWorkoutPlan),
    [fallbackWorkoutPlan, workoutPlan]
  );
  const todayWorkoutSelection = useMemo(
    () => selectTodayWorkout(normalizedWorkoutPlan, new Date()),
    [normalizedWorkoutPlan]
  );
  const todayWorkout = todayWorkoutSelection.day;
  const platformAccess = useMemo(() => resolveAccountAccess({
    userId: authSession?.user.id ?? "local-user",
    accountMode: "individual",
    roles: ["user"],
    entitlement: createDefaultEntitlement(authSession?.user.id ?? "local-user"),
    privacy: {
      allowTrainerProgressSharing: false,
      allowOrganizationAnalytics: false,
      allowAiMemory: false,
      exportFormat: "json"
    }
  }), [authSession?.user.id]);
  const longTermProgress = useMemo(() => summarizeLongTermProgress(liveCoach.report.events.length > 1 || liveCoach.report.completed ? [liveCoach.report] : []), [liveCoach.report]);
  const recoveryReadiness = useMemo(() => summarizeRecoveryReadiness({ reports: liveCoach.report.events.length > 1 || liveCoach.report.completed ? [liveCoach.report] : [] }), [liveCoach.report]);
  const platformOverview = useMemo<PlatformOverview>(() => ({
    tier: `${platformAccess.tier.toUpperCase()} tier`,
    capabilities: platformAccess.capabilities.slice(0, 3).map((capability) => capability.replace(/_/g, " ")).join(", ") || "core coaching",
    programSource: workoutPlanSource.replace(/_/g, " "),
    progress: longTermProgress.sessions
      ? `${longTermProgress.completedSessions}/${longTermProgress.sessions} sessions | ${longTermProgress.cleanReps} clean reps | form ${longTermProgress.averageFormScore}% | ${longTermProgress.formTrend.replace(/_/g, " ")}.`
      : "Long-term trends unlock after completed Live Coach sessions.",
    recovery: `${recoveryReadiness.nextAction.replace(/_/g, " ")} | adjustment ${recoveryReadiness.readinessAdjustment}. ${recoveryReadiness.explanation}`,
    safeNextAction: latestAdaptationSummary?.changeText || liveCoach.report.nextPlanAction
  }), [latestAdaptationSummary?.changeText, liveCoach.report.nextPlanAction, longTermProgress, platformAccess.capabilities, platformAccess.tier, recoveryReadiness, workoutPlanSource]);

  const bestEffortRemoteWrite = useCallback((operation: Promise<unknown>, fallbackMessage: string) => {
    void operation.catch(() => {
      setSyncStatus(fallbackMessage);
    });
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) {
      setAuthLoading(false);
      return undefined;
    }

    let mounted = true;
    getActiveSession()
      .then((session) => {
        if (!mounted) return;
        setAuthSession(session);
        setAuthLoading(false);
      })
      .catch((error) => {
        if (!mounted) return;
        setAuthError(error instanceof Error ? error.message : "Could not load Supabase session.");
        setAuthLoading(false);
      });

    const unsubscribe = onAuthSessionChange((session) => {
      setAuthSession(session);
      if (!session) {
        setMode("welcome");
        setTab("home");
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const userId = authSession?.user.id;
    if (!supabaseConfigured || !userId) return;

    let cancelled = false;
    setSyncStatus("Syncing profile");
    Promise.all([fetchUserProfile(userId), fetchDailyActivities(userId), fetchActiveWorkoutPlan(userId)])
      .then(([remoteProfile, remoteActivities, remotePlan]) => {
        if (cancelled) return;
        if (remoteProfile?.profile) setProfile((current) => ({ ...current, ...(remoteProfile.profile as Partial<Profile>) }));
        if (remoteProfile?.metrics) setMetrics((current) => ({ ...current, ...(remoteProfile.metrics as Partial<Metrics>) }));
        if (remoteProfile?.onboarding && Object.keys(remoteProfile.onboarding as Record<string, unknown>).length) {
          setMode("app");
        }
        if (remotePlan?.plan) {
          setWorkoutPlan(normalizeWeeklyWorkoutPlan(remotePlan.plan) as unknown as Record<string, unknown>);
          setWorkoutPlanId(remotePlan.id);
          setWorkoutPlanSource(remotePlan.source ?? "supabase_saved");
        }
        if (remoteActivities.length) {
          setActivities(remoteActivities.map(activityFromSupabaseRow));
        }
        setSyncStatus("");
      })
      .catch((error) => {
        if (!cancelled) setSyncStatus(error instanceof Error ? error.message : "Supabase sync failed.");
      });

    return () => {
      cancelled = true;
    };
  }, [authSession?.user.id]);

  const toggleList = (key: keyof Profile, value: string) => {
    setProfile((current) => {
      const list = current[key] as string[];
      if (key === "focusAreas") {
        const allAreas = ["Shoulder", "Chest", "Abs", "Leg", "Full body"];
        const coreAreas = allAreas.filter((item) => item !== "Full body");
        if (value === "Full body") {
          return { ...current, focusAreas: list.includes("Full body") ? [] : allAreas };
        }
        const nextCore = list.includes(value)
          ? list.filter((item) => item !== value && item !== "Full body")
          : [...list.filter((item) => item !== "Full body"), value];
        return { ...current, focusAreas: coreAreas.every((item) => nextCore.includes(item)) ? [...nextCore, "Full body"] : nextCore };
      }
      const next = list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
      return { ...current, [key]: next };
    });
  };

  const togglePain = (value: string) => {
    setProfile((current) => {
      if (value === "None") return { ...current, pain: ["None"] };
      const clean = current.pain.filter((item) => item !== "None");
      const next = clean.includes(value) ? clean.filter((item) => item !== value) : [...clean, value];
      return { ...current, pain: next.length ? next : ["None"] };
    });
  };

  const submitAuth = useCallback(async () => {
    if (!authEmail.trim() || authPassword.length < 6) {
      setAuthError("Enter an email and a password with at least 6 characters.");
      return;
    }

    setAuthLoading(true);
    setAuthError("");
    try {
      const result = authMode === "signup"
        ? await signUpWithEmail({ email: authEmail, password: authPassword })
        : await signInWithEmail({ email: authEmail, password: authPassword });
      setAuthSession(result.session ?? null);
      if (authMode === "signup") setMode("onboarding");
      const authedUserId = result.user?.id ?? result.session?.user.id;
      if (authedUserId) await trackAnalyticsEvent(authedUserId, `auth_${authMode}`);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Authentication failed.");
    } finally {
      setAuthLoading(false);
    }
  }, [authEmail, authMode, authPassword]);

  const logout = useCallback(async () => {
    try {
      await signOut();
      setAuthSession(null);
      setMode("welcome");
      setTab("home");
    } catch (error) {
      Alert.alert("Logout failed", error instanceof Error ? error.message : "Please try again.");
    }
  }, []);

  const completeOnboarding = useCallback(async () => {
    if (step !== onboarding.length - 1) {
      setStep((value) => value + 1);
      return;
    }

    setMode("planReady");
    setWorkoutPlan(fallbackWorkoutPlan);
    setWorkoutPlanSource("mobile_deterministic_fallback");
    const userId = authSession?.user.id;
    if (!supabaseConfigured || !userId) return;

    try {
      setSyncStatus("Saving onboarding");
      await upsertUserProfile(userId, {
        profile: profile as unknown as Record<string, unknown>,
        metrics: metrics as unknown as Record<string, unknown>,
        onboarding: {
          completedAt: new Date().toISOString(),
          profile,
          metrics
        } as unknown as Record<string, unknown>,
        fitnessGoal: profile.mainGoal,
        fitnessLevel: profile.fitnessLevel,
        motivationStyle: profile.motivation
      });
      setSyncStatus("Generating 3-month plan");
      const planResult = await loadOrGenerateWorkoutPlan({
        userId,
        profile: profile as unknown as Record<string, unknown>,
        metrics: metrics as unknown as Record<string, unknown>,
        readinessScore: score
      });
      setWorkoutPlan(planResult.plan);
      setWorkoutPlanId(planResult.remoteId);
      setWorkoutPlanSource(planResult.source);
      bestEffortRemoteWrite(trackAnalyticsEvent(userId, "onboarding_completed", { readinessScore: score }), "Plan ready locally; analytics sync failed.");
      setSyncStatus(planResult.syncError ? "Plan ready locally; cloud plan sync failed." : "");
    } catch (error) {
      setSyncStatus(error instanceof Error ? `Saved locally; cloud onboarding sync failed. ${error.message}` : "Saved locally; cloud onboarding sync failed.");
    }
  }, [authSession?.user.id, bestEffortRemoteWrite, fallbackWorkoutPlan, metrics, profile, score, step]);

  const persistActivity = useCallback(async (activity: DailyActivity) => {
    setActivities((items) => [activity, ...items]);
    const userId = authSession?.user.id;
    if (!supabaseConfigured || !userId) return;
    try {
      await saveDailyActivity(userId, activityToSupabasePayload(activity));
      await trackAnalyticsEvent(userId, "daily_activity_saved", { activity: activity.name, date: activity.date });
    } catch (error) {
      Alert.alert("Activity saved locally", error instanceof Error ? error.message : "Supabase sync failed.");
    }
  }, [authSession?.user.id]);

  const openLiveCoach = useCallback(() => {
    const userId = authSession?.user.id;
    const livePlan = todayWorkout
      ? createLiveWorkoutPlanFromWeeklyDay(todayWorkout, normalizedWorkoutPlan)
      : createLiveWorkoutPlanFromWeeklyDay(normalizedWorkoutPlan.weeks[0].days[0], normalizedWorkoutPlan);
    if (livePlan.dayId) {
      setWorkoutPlan(markWorkoutDayInProgress(normalizedWorkoutPlan, livePlan.dayId) as unknown as Record<string, unknown>);
    }
    setLiveCoach((current) => {
      const next = openLiveCoachSession(current, livePlan);
      if (supabaseConfigured && userId) {
        bestEffortRemoteWrite(saveLiveCoachSession(userId, {
          sessionId: next.report.sessionId,
          status: "setup",
          startedAt: next.report.startedAt,
          workoutPlanId,
          summary: {
            phase: next.sessionPhase,
            source: "mobile_iOS_live_coach",
            planVersion: normalizedWorkoutPlan.planVersion,
            dayId: livePlan.dayId,
            title: livePlan.title,
            focus: livePlan.focus
          },
          report: next.report
        }), "Live session running locally; setup sync failed.");
      }
      return next;
    });
    if (supabaseConfigured && userId) {
      void prepareRealtimeCoachSession({
        userId,
        motivationStyle: profile.motivation
      }).then((result) => {
        const realtimeAudioReady = result.mode === "realtime" && canUseRealtimeAudioTransport();
        setLiveCoach((current) => ({
          ...current,
          coachBrain: {
            ...current.coachBrain,
            aiMode: realtimeAudioReady ? "realtime" : "fallback"
          }
        }));
      }).catch(() => undefined);
    }
    setTab("live");
  }, [authSession?.user.id, bestEffortRemoteWrite, normalizedWorkoutPlan, profile.motivation, todayWorkout, workoutPlanId]);

  const setLiveCameraPermission = useCallback((granted: boolean) => {
    setLiveCoach((current) => updateLiveCoachCameraPermission(current, granted));
  }, []);

  const confirmLiveReady = useCallback(() => {
    setLiveCoach((current) => {
      const next = confirmLiveCoachReady(current);
      const userId = authSession?.user.id;
      if (supabaseConfigured && userId && next.userConfirmedReady) {
        bestEffortRemoteWrite(saveLiveCoachSession(userId, {
          sessionId: next.report.sessionId,
          status: "active",
          startedAt: next.report.startedAt,
          workoutPlanId,
          summary: {
            phase: next.sessionPhase,
            exercise: next.activeExercise.name,
            planVersion: next.workoutPlan.planVersion,
            dayId: next.workoutPlan.dayId,
            title: next.workoutPlan.title,
            focus: next.workoutPlan.focus
          },
          report: next.report
        }), "Workout active locally; active-session sync failed.");
      }
      return next;
    });
  }, [authSession?.user.id, bestEffortRemoteWrite, workoutPlanId]);

  const markCoachCueSpoken = useCallback((cueId: string, spokenCue?: SpokenCoachCue) => {
    setLiveCoach((current) => {
      const cue = current.coachBrain.pendingCue;
      const next = markLiveCoachCueHandled(current, cueId, spokenCue?.text);
      const userId = authSession?.user.id;
      if (cue && cue.id === cueId && supabaseConfigured && userId) {
        if (spokenCue) {
          void saveSpokenCoachCue(userId, {
            sessionId: current.report.sessionId,
            cue: spokenCue,
            event: cue.event,
            context: cue.context
          }).catch(() => undefined);
        } else {
          void saveLiveCoachEvent(userId, {
            sessionId: current.report.sessionId,
            event: cue.event,
            context: cue.context,
            spokenText: cue.fallbackText,
            source: cue.source
          }).catch(() => undefined);
        }
      }
      return next;
    });
  }, [authSession?.user.id]);

  const ingestLivePoseFrame = useCallback((frame: PoseFrame) => {
    setLiveCoach((current) => ingestCameraPoseFrame(current, frame));
  }, []);

  const handlePoseProviderSnapshot = useCallback((snapshot: PoseProviderSnapshot) => {
    poseProviderSnapshotRef.current = snapshot;
  }, []);

  const persistPoseDiagnostics = useCallback((
    userId: string,
    sessionId: string,
    context: Record<string, unknown> = {}
  ) => {
    const snapshot = poseProviderSnapshotRef.current;
    bestEffortRemoteWrite(savePoseProviderDiagnostics(userId, {
      ...poseSnapshotToDiagnosticsPayload(sessionId, snapshot, {
        workoutPlanId,
        sessionPhase: liveCoach.sessionPhase,
        cameraPermissionGranted: liveCoach.visibility.cameraPermissionGranted,
        cameraActive: liveCoach.visibility.cameraActive,
        engineTrackingActive: liveCoach.visibility.trackingActive,
        engineFullBodyVisible: liveCoach.visibility.fullBodyVisible,
        ...context
      }),
      workoutPlanId
    }), "Workout saved locally; pose diagnostics cloud sync failed.");
  }, [bestEffortRemoteWrite, liveCoach.sessionPhase, liveCoach.visibility.cameraActive, liveCoach.visibility.cameraPermissionGranted, liveCoach.visibility.fullBodyVisible, liveCoach.visibility.trackingActive, workoutPlanId]);

  useEffect(() => {
    if (tab !== "live") return undefined;
    if (liveCoach.sessionPhase !== "rest_period" && liveCoach.sessionPhase !== "exercise_active") return undefined;
    const timer = setInterval(() => {
      setLiveCoach((current) => advanceLiveCoachTime(current, 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [liveCoach.sessionPhase, tab]);

  useEffect(() => {
    if (!liveCoach.report.completed || liveCoach.sessionPhase !== "completed") return;
    if (completedLiveSessionIds.current.has(liveCoach.report.sessionId)) return;
    completedLiveSessionIds.current.add(liveCoach.report.sessionId);

    const dayId = liveCoach.workoutPlan.dayId;
    if (!dayId) return;
    const completedAt = new Date().toISOString();
    const selectedDay = normalizedWorkoutPlan.weeks.flatMap((week) => week.days).find((day) => day.dayId === dayId);
    if (!selectedDay) return;
    const completedPlan = markWorkoutDayCompleted(normalizedWorkoutPlan, dayId, {
      completedAt,
      sessionId: liveCoach.report.sessionId
    });
    const adaptation = adaptPlanAfterSession(completedPlan, liveCoach.report, {
      completedDayId: dayId,
      createdAt: completedAt,
      safetyReason: liveCoach.report.safetyStopReason
    });
    const adaptedPlan = adaptation.plan;
    const adaptationSummary = adaptationDecisionToSummary(adaptation.decision);
    setLatestAdaptationSummary(adaptationSummary);
    setWorkoutPlan(adaptedPlan as unknown as Record<string, unknown>);
    setWorkoutPlanSource("mobile_adaptation_engine");
    setActivities((items) => {
      const date = completedAt.slice(0, 10);
      if (items.some((item) => item.id === liveCoach.report.sessionId)) return items;
      const duration = Math.max(5, Math.round(liveCoach.workoutPlan.steps.reduce((sum, step) => sum + step.durationSec, 0) / 60));
      return [{
        id: liveCoach.report.sessionId,
        date,
        name: selectedDay.title,
        category: "Live Coach",
        duration,
        calories: estimatedCalories(selectedDay.title, duration),
        muscleGroups: selectedDay.exercises.map((exercise) => exercise.section).slice(0, 4),
        startTime: "Live",
        endTime: "Complete",
        effort: liveCoach.report.readinessAdjustment >= 0 ? "Controlled" : "Regressed",
        sessionType: "Live Coach",
        summary: `Completed ${selectedDay.title} with ${liveCoach.completedSets} tracked sets.`
      }, ...items];
    });

    const userId = authSession?.user.id;
    if (supabaseConfigured && userId) {
      const payload = buildWorkoutCompletionPayload({
        plan: completedPlan,
        day: {
          ...selectedDay,
          status: "completed",
          completedAt,
          sessionId: liveCoach.report.sessionId
        },
        workoutPlanId,
        sessionId: liveCoach.report.sessionId,
        completedAt,
        reportSummary: {
          completedSets: liveCoach.completedSets,
          completedExercises: liveCoach.completedExercises,
          readinessAdjustment: liveCoach.report.readinessAdjustment,
          nextPlanAction: liveCoach.report.nextPlanAction,
          adaptation: adaptationSummary,
          adaptationDecision: {
            decisionId: adaptation.decision.decisionId,
            ruleId: adaptation.decision.ruleId,
            severity: adaptation.decision.severity,
            previousPlanVersion: adaptation.decision.planVersion,
            nextPlanVersion: adaptation.decision.nextPlanVersion,
            changedItems: adaptation.decision.changedItems
          }
        }
      });
      const syncFailureMessage = "Workout saved locally; cloud sync failed.";
      bestEffortRemoteWrite(saveWorkoutCompletion(userId, payload), syncFailureMessage);
      bestEffortRemoteWrite(saveWorkoutAdaptation(userId, {
        decision: adaptation.decision,
        previousPlanVersion: completedPlan.planVersion,
        nextPlanVersion: adaptedPlan.planVersion,
        workoutPlanId
      }), syncFailureMessage);
      bestEffortRemoteWrite(saveWorkoutPlanRevision(userId, {
        workoutPlanId,
        previousPlanVersion: completedPlan.planVersion,
        nextPlanVersion: adaptedPlan.planVersion,
        revision: adaptation.decision.revision,
        plan: adaptedPlan as unknown as Record<string, unknown>
      }), syncFailureMessage);
      bestEffortRemoteWrite(saveWorkoutPlan(userId, {
        plan: adaptedPlan as unknown as Record<string, unknown>,
        source: "mobile_adaptation_engine",
        planVersion: adaptedPlan.planVersion
      }).then((savedPlan) => {
        if (savedPlan?.id) setWorkoutPlanId(savedPlan.id);
      }), syncFailureMessage);
      bestEffortRemoteWrite(saveLiveCoachSession(userId, {
        sessionId: liveCoach.report.sessionId,
        status: "completed",
        startedAt: liveCoach.report.startedAt,
        completedAt,
        workoutPlanId,
        summary: {
          ...(payload.summary ?? {}),
          adaptation: adaptationSummary
        },
        report: liveCoach.report
      }), syncFailureMessage);
      persistPoseDiagnostics(userId, liveCoach.report.sessionId, {
        outcome: "completed",
        completedSets: liveCoach.completedSets,
        completedExercises: liveCoach.completedExercises
      });
    }
  }, [authSession?.user.id, bestEffortRemoteWrite, liveCoach, normalizedWorkoutPlan, persistPoseDiagnostics, workoutPlanId]);

  const stopLiveCoach = useCallback(() => {
    const userId = authSession?.user.id;
    if (supabaseConfigured && userId) {
      persistPoseDiagnostics(userId, liveCoach.report.sessionId, {
        outcome: liveCoach.sessionPhase === "completed" ? "completed" : "stopped",
        stoppedPhase: liveCoach.sessionPhase
      });
      bestEffortRemoteWrite(saveLiveCoachSession(userId, {
        sessionId: liveCoach.report.sessionId,
        status: liveCoach.sessionPhase === "completed" ? "completed" : "paused",
        startedAt: liveCoach.report.startedAt,
        completedAt: new Date().toISOString(),
        workoutPlanId,
        summary: {
          phase: liveCoach.sessionPhase,
          cleanReps: liveCoach.analyzer.cleanRepCount,
          formScore: liveCoach.analyzer.formScore,
          visibility: liveCoach.visibility
        },
        report: liveCoach.report
      }), "Workout saved locally; stopped-session cloud sync failed.");
    }
    setTab("home");
  }, [authSession?.user.id, bestEffortRemoteWrite, liveCoach, persistPoseDiagnostics, workoutPlanId]);

  const content = () => {
    if (supabaseConfigured && authLoading) return <LoadingScreen message="Checking secure Supabase session..." />;
    if (supabaseConfigured && !authSession) {
      return (
        <AuthScreen
          mode={authMode}
          email={authEmail}
          password={authPassword}
          loading={authLoading}
          error={authError}
          onChangeMode={setAuthMode}
          onChangeEmail={setAuthEmail}
          onChangePassword={setAuthPassword}
          onSubmit={submitAuth}
        />
      );
    }
    if (mode === "welcome") return <Welcome onStart={() => setMode("onboarding")} />;
    if (mode === "onboarding") {
      return (
        <Onboarding
          step={step}
          profile={profile}
          metrics={metrics}
          setMetrics={setMetrics}
          setProfile={setProfile}
          toggleList={toggleList}
          togglePain={togglePain}
          onBack={() => (step === 0 ? setMode("welcome") : setStep((value) => value - 1))}
          onNext={completeOnboarding}
        />
      );
    }
    if (mode === "planReady") {
      return <PlanReady score={score} profile={profile} metrics={metrics} onOpen={() => setMode("app")} />;
    }

    if (tab === "home") {
      return <Home score={score} profile={profile} metrics={metrics} activities={activities} todayWorkout={todayWorkout} todaySelectionReason={todayWorkoutSelection.reason} latestAdaptationSummary={latestAdaptationSummary} platformOverview={platformOverview} onStartLive={openLiveCoach} onOpenPlan={() => setTab("plan")} />;
    }
    if (tab === "daily") {
      return <Daily activities={activities} onActivitySaved={persistActivity} profile={profile} metrics={metrics} setMetrics={setMetrics} score={score} />;
    }
    if (tab === "account") {
      return (
        <Account
          profile={profile}
          metrics={metrics}
          activities={activities}
          score={score}
          favorites={favorites}
          cached={cached}
          onOpenTab={setTab}
          onStartLive={openLiveCoach}
          onLogout={supabaseConfigured && authSession ? logout : undefined}
        />
      );
    }
    if (tab === "plan") return <Plan profile={profile} workoutPlan={normalizedWorkoutPlan as unknown as Record<string, unknown>} normalizedPlan={normalizedWorkoutPlan} todayWorkout={todayWorkout} workoutPlanSource={workoutPlanSource} onStartLive={openLiveCoach} />;
    if (tab === "library") {
      return (
        <Library
          favorites={favorites}
          cached={cached}
          onToggleFavorite={(name) => setFavorites((items) => (items.includes(name) ? items.filter((item) => item !== name) : [...items, name]))}
          onToggleCache={(name) => setCached((items) => (items.includes(name) ? items.filter((item) => item !== name) : [...items, name]))}
        />
      );
    }
    if (tab === "live") {
      return (
        <LiveCoach
          state={liveCoach}
          gender={profile.gender}
          onCameraPermissionChange={setLiveCameraPermission}
          onConfirmReady={confirmLiveReady}
          onCueSpoken={markCoachCueSpoken}
          onPoseFrame={ingestLivePoseFrame}
          onPoseProviderSnapshot={handlePoseProviderSnapshot}
          onStop={stopLiveCoach}
        />
      );
    }
    return <Progress score={liveCoach.analyzer.formScore} report={liveCoach.report} adaptationSummary={latestAdaptationSummary} platformOverview={platformOverview} />;
  };

  return (
    <View style={styles.root}>
      <StatusBar translucent backgroundColor="transparent" barStyle={mode === "welcome" || tab === "live" || tab === "progress" ? "light-content" : "dark-content"} />
      <ExpoStatusBar style={mode === "welcome" || tab === "live" || tab === "progress" ? "light" : "dark"} />
      {isExpoGoRuntime ? <ExpoGoWarning /> : null}
      {content()}
      {syncStatus ? <SyncStatusBanner message={syncStatus} /> : null}
      {mode === "app" && tab !== "live" ? <BottomTabs tab={tab} onChange={setTab} /> : null}
    </View>
  );
}

function ExpoGoWarning() {
  return (
    <View style={styles.expoGoWarning}>
      <Text style={styles.expoGoWarningText}>{EXPO_GO_LIVE_COACH_WARNING}</Text>
    </View>
  );
}

function SyncStatusBanner({ message }: { message: string }) {
  return (
    <View style={styles.syncStatusBanner}>
      <Text style={styles.syncStatusText}>{message}</Text>
    </View>
  );
}

function LoadingScreen({ message }: { message: string }) {
  return (
    <View style={[styles.screen, styles.darkScreen, styles.centerScreen]}>
      <Text style={[styles.heroTitle, styles.welcomeHeroTitle]}>Live AI Fitness Coach</Text>
      <Text style={styles.heroCopy}>{message}</Text>
    </View>
  );
}

function AuthScreen({
  mode,
  email,
  password,
  loading,
  error,
  onChangeMode,
  onChangeEmail,
  onChangePassword,
  onSubmit
}: {
  mode: AuthMode;
  email: string;
  password: string;
  loading: boolean;
  error: string;
  onChangeMode: (mode: AuthMode) => void;
  onChangeEmail: (value: string) => void;
  onChangePassword: (value: string) => void;
  onSubmit: () => void;
}) {
  const signup = mode === "signup";
  return (
    <ScrollView style={styles.darkScreen} contentContainerStyle={styles.authScroll} showsVerticalScrollIndicator={false}>
      <TopBar dark />
      <Text style={[styles.heroTitle, styles.welcomeHeroTitle]}>{signup ? "Create your coaching account." : "Welcome back to your coach."}</Text>
      <Text style={styles.heroCopy}>
        Supabase securely stores your profile, onboarding answers, workout plan, daily activity, and Live Coach history.
      </Text>
      <View style={styles.authPanel}>
        <Text style={styles.authLabel}>Email</Text>
        <TextInput
          value={email}
          onChangeText={onChangeEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="you@example.com"
          placeholderTextColor="rgba(255,255,255,0.42)"
          style={styles.authInput}
        />
        <Text style={styles.authLabel}>Password</Text>
        <TextInput
          value={password}
          onChangeText={onChangePassword}
          secureTextEntry
          placeholder="Minimum 6 characters"
          placeholderTextColor="rgba(255,255,255,0.42)"
          style={styles.authInput}
        />
        {error ? <Text style={styles.authError}>{error}</Text> : null}
        <Pressable onPress={onSubmit} disabled={loading} style={[styles.authSubmit, loading && styles.liveDisabledAction]}>
          <Text style={styles.authSubmitText}>{loading ? "Please wait..." : signup ? "Create account" : "Log in"}</Text>
        </Pressable>
        <Pressable onPress={() => onChangeMode(signup ? "login" : "signup")} style={styles.authSwitch}>
          <Text style={styles.authSwitchText}>{signup ? "Already have an account? Log in" : "New here? Create account"}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <ScrollView style={styles.darkScreen} contentContainerStyle={styles.welcomeScroll} showsVerticalScrollIndicator={false}>
      <TopBar dark />
      <Text style={[styles.heroTitle, styles.welcomeHeroTitle]}>Your live AI coach for home workouts.</Text>
      <Text style={styles.heroCopy}>
        Calisthenics plans, camera-based form correction, rep counting, fatigue-aware breaks, music, cached workouts, and continuous motivation.
      </Text>
      <View style={[styles.avatarCard, styles.welcomeAvatarCard]}>
        <AvatarFigure />
        <View style={styles.metricRibbon}>
          <MiniMetric value="Live" label="pose coach" dark />
          <MiniMetric value="3x" label="daily phases" dark />
          <MiniMetric value="12w" label="plan" dark />
        </View>
      </View>
      <PrimaryButton label="Start assessment" onPress={onStart} />
    </ScrollView>
  );
}

function Onboarding(props: {
  step: number;
  profile: Profile;
  metrics: Metrics;
  setMetrics: React.Dispatch<React.SetStateAction<Metrics>>;
  setProfile: React.Dispatch<React.SetStateAction<Profile>>;
  toggleList: (key: keyof Profile, value: string) => void;
  togglePain: (value: string) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const item = onboarding[props.step];
  const progress = `${((props.step + 1) / onboarding.length) * 100}%` as DimensionValue;

  return (
    <View style={[styles.screen, styles.lightScreen]}>
      <View style={styles.headerRow}>
        <GhostButton label="Back" onPress={props.onBack} />
        <Text style={styles.stepLabel}>Step {props.step + 1} of {onboarding.length}</Text>
      </View>
      <View style={styles.progressRail}>
        <View style={[styles.progressFill, { width: progress }]} />
      </View>
      <Text style={styles.questionTitle}>{item.title}</Text>
      <Text style={styles.questionCopy}>{item.copy}</Text>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.onboardingScroll}>
        <OnboardingStepContent
          item={item}
          profile={props.profile}
          metrics={props.metrics}
          setMetrics={props.setMetrics}
          setProfile={props.setProfile}
          toggleList={props.toggleList}
        />
      </ScrollView>
      <PrimaryButton label={props.step === onboarding.length - 1 ? "Generate plan" : "Continue"} onPress={props.onNext} />
    </View>
  );
}

function OnboardingStepContent(props: {
  item: (typeof onboarding)[number];
  profile: Profile;
  metrics: Metrics;
  setProfile: React.Dispatch<React.SetStateAction<Profile>>;
  setMetrics: React.Dispatch<React.SetStateAction<Metrics>>;
  toggleList: (key: keyof Profile, value: string) => void;
}) {
  const item = props.item as { type: string; key?: keyof Profile; options?: string[] };
  if (item.type === "gender") return <GenderStep profile={props.profile} setProfile={props.setProfile} />;
  if (item.type === "focusAreas") return <ChipGrid values={["Shoulder", "Chest", "Abs", "Leg", "Full body"]} selected={props.profile.focusAreas} onPress={(value) => props.toggleList("focusAreas", value)} />;
  if (item.type === "single" && item.key && item.options) {
    return <ChoiceGrid values={item.options} selected={String(props.profile[item.key])} onPress={(value) => props.setProfile((current) => ({ ...current, [item.key as keyof Profile]: value, ...(item.key === "mainGoal" ? { goals: [value], focus: value } : {}), ...(item.key === "fitnessLevel" ? { level: value } : {}) }))} />;
  }
  if (item.type === "currentShape") return <BodyShapeStep values={["Medium", "Flabby", "Skinny", "Muscular"]} selected={props.profile.currentShape} onChange={(currentShape) => props.setProfile((current) => ({ ...current, currentShape }))} />;
  if (item.type === "desiredShape") return <BodyShapeStep values={["Lean", "Toned", "Fit", "Curvy", "Muscular", "Extra muscular"]} selected={props.profile.desiredShape} onChange={(desiredShape) => props.setProfile((current) => ({ ...current, desiredShape }))} />;
  if (item.type === "age") return <ScaleStep label="Age" value={n(props.metrics.age)} min={13} max={80} unit="years" onChange={(age) => props.setMetrics((current) => ({ ...current, age: String(age) }))} />;
  if (item.type === "height") return <HeightStep metrics={props.metrics} setMetrics={props.setMetrics} />;
  if (item.type === "weight") return <WeightStep metrics={props.metrics} setMetrics={props.setMetrics} />;
  if (item.type === "targetWeight") return <TargetWeightStep metrics={props.metrics} setMetrics={props.setMetrics} />;
  if (item.type === "belly") return <BellyStep profile={props.profile} setProfile={props.setProfile} />;
  if (item.type === "role") return <ChoiceGrid values={["Student", "Full-time employee", "Part-time worker", "Freelancer", "Homemaker", "Business owner", "Shift worker", "Exploring new chances", "On a break", "Entering a new life stage", "Other"]} selected={props.profile.currentRole} onPress={(currentRole) => props.setProfile((current) => ({ ...current, currentRole }))} />;
  if (item.type === "injuries") return <InjuriesStep profile={props.profile} setProfile={props.setProfile} />;
  if (item.type === "injuryFeedback") return <InjuryFeedbackStep profile={props.profile} />;
  if (item.type === "timeline") return <TimelineStep profile={props.profile} metrics={props.metrics} />;
  if (item.type === "activities") return <ChipGrid values={["At-home fitness", "Calisthenics", "Stretch", "Faster workout", "Chair exercises", "Running", "Dumbbell workout", "HIIT", "Posture workout", "Recovery", "Tabata", "Gym workout", "Bed workout", "Kegels", "Somatic", "Pilates", "Yoga", "Indoor walking", "Wall pilates"]} selected={props.profile.activities} onPress={(value) => props.toggleList("activities", value)} />;
  return (
    <View>
      <InsightCard title="Almost ready" copy="Your answers are shaping the plan." />
    </View>
  );
}

function GenderStep({ profile, setProfile }: { profile: Profile; setProfile: React.Dispatch<React.SetStateAction<Profile>> }) {
  return (
    <View style={styles.genderGrid}>
      {["Male", "Female"].map((gender) => (
        <Pressable key={gender} style={[styles.genderCard, profile.gender === gender && styles.selectedCard]} onPress={() => setProfile((current) => ({ ...current, gender }))}>
          <Silhouette wide={gender === "Male" ? 42 : 46} />
          <Text style={styles.bodyName}>{gender}</Text>
          <Text style={styles.cardCopy}>AI generated coach profile</Text>
        </Pressable>
      ))}
    </View>
  );
}

function ChoiceGrid({ values, selected, onPress }: { values: string[]; selected: string; onPress: (value: string) => void }) {
  return (
    <View style={styles.choiceGrid}>
      {values.map((value) => {
        const active = selected === value;
        return (
          <Pressable key={value} onPress={() => onPress(value)} style={[styles.choiceCard, active && styles.choiceCardActive]}>
            <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{value}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function BodyShapeStep({ values, selected, onChange }: { values: string[]; selected: string; onChange: (value: string) => void }) {
  return (
    <View style={styles.bodyGrid}>
      {values.map((bodyType) => (
        <Pressable key={bodyType} style={[styles.bodyCard, selected === bodyType && styles.selectedCard]} onPress={() => onChange(bodyType)}>
          <Silhouette wide={bodyWidth(bodyType)} />
          <Text style={styles.bodyName}>{bodyType}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function ScaleStep({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit: string; onChange: (value: number) => void }) {
  const safeValue = Math.min(max, Math.max(min, value));
  const values = [safeValue - 2, safeValue - 1, safeValue, safeValue + 1, safeValue + 2].filter((item) => item >= min && item <= max);
  return (
    <View style={styles.scaleCard}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.scaleValue}>{safeValue} {unit}</Text>
      <View style={styles.scaleRoller}>
        {values.map((item) => (
          <Pressable key={item} style={[styles.scaleTick, item === safeValue && styles.scaleTickActive]} onPress={() => onChange(item)}>
            <Text style={[styles.scaleTickText, item === safeValue && styles.scaleTickTextActive]}>{item}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.scaleActions}>
        <SmallButton label="-" onPress={() => onChange(Math.max(min, safeValue - 1))} />
        <SmallButton label="+" onPress={() => onChange(Math.min(max, safeValue + 1))} />
      </View>
    </View>
  );
}

function HeightStep({ metrics, setMetrics }: { metrics: Metrics; setMetrics: React.Dispatch<React.SetStateAction<Metrics>> }) {
  const isCm = metrics.heightUnit === "cm";
  const value = isCm ? n(metrics.height) : Math.round(n(metrics.height) / 2.54);
  return (
    <View>
      <UnitToggle value={metrics.heightUnit} values={["cm", "ft/in"]} onChange={(heightUnit) => setMetrics((current) => ({ ...current, heightUnit }))} />
      <ScaleStep label="Height" value={value} min={isCm ? 130 : 51} max={isCm ? 220 : 87} unit={isCm ? "cm" : "in"} onChange={(next) => setMetrics((current) => ({ ...current, height: String(isCm ? next : Math.round(next * 2.54)) }))} />
    </View>
  );
}

function WeightStep({ metrics, setMetrics }: { metrics: Metrics; setMetrics: React.Dispatch<React.SetStateAction<Metrics>> }) {
  const isKg = metrics.weightUnit === "kg";
  const value = isKg ? n(metrics.weight) : Math.round(n(metrics.weight) * 2.20462);
  return (
    <View>
      <UnitToggle value={metrics.weightUnit} values={["kg", "lb"]} onChange={(weightUnit) => setMetrics((current) => ({ ...current, weightUnit }))} />
      <ScaleStep label="Current weight" value={value} min={isKg ? 35 : 77} max={isKg ? 180 : 397} unit={metrics.weightUnit} onChange={(next) => setMetrics((current) => ({ ...current, weight: String(isKg ? next : Math.round(next / 2.20462)) }))} />
      <BmiCard metrics={metrics} />
    </View>
  );
}

function TargetWeightStep({ metrics, setMetrics }: { metrics: Metrics; setMetrics: React.Dispatch<React.SetStateAction<Metrics>> }) {
  const isKg = metrics.weightUnit === "kg";
  const value = isKg ? n(metrics.targetWeight) : Math.round(n(metrics.targetWeight) * 2.20462);
  const insight = targetWeightInsight(metrics);
  return (
    <View>
      <UnitToggle value={metrics.weightUnit} values={["kg", "lb"]} onChange={(weightUnit) => setMetrics((current) => ({ ...current, weightUnit }))} />
      <ScaleStep label="Target weight" value={value} min={isKg ? 35 : 77} max={isKg ? 180 : 397} unit={metrics.weightUnit} onChange={(next) => setMetrics((current) => ({ ...current, targetWeight: String(isKg ? next : Math.round(next / 2.20462)) }))} />
      <InsightCard title={insight.title} copy={insight.copy} />
    </View>
  );
}

function UnitToggle({ value, values, onChange }: { value: string; values: string[]; onChange: (value: string) => void }) {
  return (
    <View style={styles.unitToggle}>
      {values.map((item) => (
        <Pressable key={item} style={[styles.unitButton, value === item && styles.unitButtonActive]} onPress={() => onChange(item)}>
          <Text style={styles.unitButtonText}>{item}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function BmiCard({ metrics }: { metrics: Metrics }) {
  const bmi = bmiValue(metrics);
  const label = bmi < 18.5 ? "Underweight" : bmi < 25 ? "Healthy range" : bmi < 30 ? "Overweight" : "High BMI";
  return (
    <View style={styles.bmiCard}>
      <Text style={styles.fieldLabel}>Current BMI</Text>
      <Text style={styles.bmiValue}>{bmi.toFixed(1)}</Text>
      <Text style={styles.cardCopy}>{label}</Text>
    </View>
  );
}

function BellyStep({ profile, setProfile }: { profile: Profile; setProfile: React.Dispatch<React.SetStateAction<Profile>> }) {
  return <BodyShapeStep values={["Normal belly", "Chubby belly", "Alcohol belly", "Stressed-out belly"]} selected={profile.bellyType} onChange={(bellyType) => setProfile((current) => ({ ...current, bellyType }))} />;
}

function InjuriesStep({ profile, setProfile }: { profile: Profile; setProfile: React.Dispatch<React.SetStateAction<Profile>> }) {
  const toggle = (value: string) => {
    setProfile((current) => {
      if (value === "None") return { ...current, injuries: ["None"], pain: ["None"] };
      const clean = current.injuries.filter((item) => item !== "None");
      const injuries = clean.includes(value) ? clean.filter((item) => item !== value) : [...clean, value];
      return { ...current, injuries: injuries.length ? injuries : ["None"], pain: injuries.length ? injuries : ["None"], warmup: injuries.length ? "Joint-care" : "Standard" };
    });
  };
  return <ChipGrid values={["None", "Pins or numbness", "Shoulder", "Wrist", "Knee", "Ankle", "Lower back"]} selected={profile.injuries} onPress={toggle} />;
}

function InjuryFeedbackStep({ profile }: { profile: Profile }) {
  const injuries = profile.injuries.filter((item) => item !== "None");
  const title = injuries.length === 0 ? "No recent injury flags" : injuries.length === 1 ? `${injuries[0]}-aware plan` : "Multi-area safety plan";
  const copy = injuries.length === 0
    ? "The coach will still run camera calibration and stop if sharp pain appears during a set."
    : `The coach will lower starting intensity, extend warm-ups, and avoid advanced moves that stress ${injuries.join(", ").toLowerCase()}.`;
  return <InsightCard title={title} copy={copy} />;
}

function TimelineStep({ profile, metrics }: { profile: Profile; metrics: Metrics }) {
  const estimate = changeEstimate(profile, metrics);
  return (
    <View>
      <View style={styles.timelineCard}>
        <Text style={styles.fieldLabel}>Expected visible change</Text>
        <Text style={styles.timelineValue}>{estimate.range}</Text>
        <Text style={styles.cardCopy}>{estimate.copy}</Text>
      </View>
      <View style={styles.twoColumn}>
        <Tag label={profile.mainGoal} />
        <Tag label={profile.workoutFrequency} />
        <Tag label={profile.fitnessLevel} />
      </View>
    </View>
  );
}

function PlanReady({ score, profile, metrics, onOpen }: { score: number; profile: Profile; metrics: Metrics; onOpen: () => void }) {
  return (
    <View style={[styles.screen, styles.lightScreen]}>
      <TopBar />
      <Text style={styles.kicker}>Plan generated from your answers</Text>
      <Text style={styles.homeTitle}>{profile.planLength} calisthenics plan</Text>
      <ReadinessCard score={score} copy={`Best starting level: ${score > 82 ? "Intermediate" : "Beginner"}. The coach increases load only after clean reps.`} />
      <Text style={styles.sectionTitle}>Daily workout structure</Text>
      <PhaseRow code="01" title="Warm-up and mobility" copy="Joint prep, breath, light cardio" time="6m" />
      <PhaseRow code="02" title="Stamina and endurance" copy="Intervals, tempo holds, low-rest circuits" time="13m" />
      <PhaseRow code="03" title="Strength skill work" copy="Push, core, lower-body calisthenics" time={`${Math.max(8, n(metrics.minutes) - 19)}m`} />
      <PrimaryButton label="Open dashboard" onPress={onOpen} />
    </View>
  );
}

function Home({
  score,
  profile,
  metrics,
  activities,
  todayWorkout,
  todaySelectionReason,
  latestAdaptationSummary,
  platformOverview,
  onStartLive,
  onOpenPlan
}: {
  score: number;
  profile: Profile;
  metrics: Metrics;
  activities: DailyActivity[];
  todayWorkout: WeeklyWorkoutDay | null;
  todaySelectionReason: string;
  latestAdaptationSummary: AdaptationSummaryView | null;
  platformOverview: PlatformOverview;
  onStartLive: () => void;
  onOpenPlan: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const summary = useMemo(() => buildDashboardSummary(activities, profile, metrics, score), [activities, profile, metrics, score]);
  const todayTitle = todayWorkout?.title ?? summary.plannedWorkout.name;
  const todayFocus = todayWorkout?.focus ?? summary.plannedWorkout.copy;
  const todayStatus = todayWorkout?.status ?? (todaySelectionReason === "all_completed" ? "completed" : "planned");
  const todayDose = todayWorkout ? `${todayWorkout.exercises.length} moves | ${todayWorkout.exercises.reduce((sum, exercise) => sum + exercise.sets, 0)} sets` : "Plan complete";

  return (
    <ScrollView style={[styles.screen, styles.lightScreen]} contentContainerStyle={styles.tabContent}>
      <TopBar />
      <Text style={styles.kicker}>Logged-in home</Text>
      <Text style={styles.homeTitle}>Your training dashboard</Text>
      <View style={styles.dashboardCard}>
        <View style={styles.dashboardHeader}>
          <View>
            <Text style={styles.dashboardEyebrow}>This week</Text>
            <Text style={styles.dashboardTitle}>{summary.goalCompletion}% goal progress</Text>
          </View>
          <ProgressRing value={summary.goalCompletion} label="weekly goal" />
        </View>
        <View style={styles.dashboardMetricGrid}>
          <DashboardMetric value={`${summary.totalWorkoutDays}`} label="workout days" tone="mint" />
          <DashboardMetric value={`${summary.streak}`} label="day streak" tone="amber" />
          <DashboardMetric value={`${summary.workoutsCompleted}`} label="workouts" tone="teal" />
          <DashboardMetric value={`${Math.round(summary.totalDuration / 60)}h`} label="total time" tone="blue" />
        </View>
        <WeekProgressStrip weekDays={summary.weekDays} activeDays={summary.activeWeekDays} todayKey={summary.todayKey} />
        <View style={styles.compactFocusGrid}>
          <WorkoutFocusCard title="Recently completed" value={summary.recent?.name || "No session yet"} copy={summary.recent ? `${formatShortDate(summary.recent.date)} | ${summary.recent.duration} min | ${summary.recent.calories || estimatedCalories(summary.recent.name, summary.recent.duration)} kcal` : "Log the first session to unlock insights."} />
          <WorkoutFocusCard title="Up next" value={todayTitle} copy={`${todayStatus.replace(/_/g, " ")} | ${todayDose}`} />
        </View>
        <View style={styles.goalRow}>
          <View style={styles.goalBarShell}>
            <View style={[styles.goalBarFill, { width: `${summary.goalCompletion}%` as DimensionValue }]} />
          </View>
          <Text style={styles.goalText}>
            {summary.activeWeekDays.size}/{summary.weeklyTarget} active days | {Math.round(summary.totalCalories / 100) / 10}k kcal | monthly {summary.monthlyCompletion}% | body {metrics.weight} to {metrics.targetWeight} {metrics.weightUnit}
          </Text>
        </View>
        <Pressable style={styles.expandButton} onPress={() => setExpanded((value) => !value)}>
          <Text style={styles.expandButtonText}>{expanded ? "Collapse dashboard" : "View more analytics"}</Text>
        </Pressable>
      </View>
      {expanded ? <ExpandedDashboard summary={summary} score={score} /> : null}
      <InsightCard title="Platform status" copy={`${platformOverview.tier} | ${platformOverview.capabilities} | plan source: ${platformOverview.programSource}.`} />
      <InsightCard title="Recovery readiness" copy={platformOverview.recovery} />
      <Text style={styles.sectionTitle}>Today's session</Text>
      <PhaseRow code="TODAY" title={todayTitle} copy={todayFocus} time={todayStatus.replace(/_/g, " ")} />
      {latestAdaptationSummary ? (
        <View style={styles.planCard}>
          <Text style={styles.planRange}>Latest coach adjustment</Text>
          <Text style={styles.cardTitle}>{latestAdaptationSummary.title}</Text>
          <Text style={styles.cardCopy}>{latestAdaptationSummary.explanation}</Text>
          <Text style={styles.cardCopy}>
            Form {latestAdaptationSummary.metrics.averageFormScore} | clean {latestAdaptationSummary.metrics.cleanReps} | missed {latestAdaptationSummary.metrics.missedReps} | partial {latestAdaptationSummary.metrics.partialReps}
          </Text>
          <Text style={styles.cardCopy}>{latestAdaptationSummary.changeText}</Text>
        </View>
      ) : null}
      {todayWorkout?.exercises.slice(0, 3).map((exercise) => (
        <PhaseRow
          key={exercise.stableExerciseId}
          code={exercise.analyzerSupport === "timer_only" ? "TIME" : "POSE"}
          title={exercise.displayName}
          copy={exercise.analyzerSupport === "timer_only" ? "Timed coaching mode until analyzer support is added." : exercise.coachingFocus[0] || "Deterministic form tracking."}
          time={exercise.targetReps ? `${exercise.targetReps} reps` : `${exercise.durationSec}s`}
        />
      ))}
      <PrimaryButton label="View My 3-Month Workout Plan" onPress={onOpenPlan} />
      <PrimaryButton label={todayStatus === "completed" ? "Repeat today's live workout" : "Start today's live workout"} onPress={onStartLive} />
    </ScrollView>
  );
}

function ExpandedDashboard({ summary, score }: { summary: DashboardSummary; score: number }) {
  const typeTotal = Object.values(summary.typeBreakdown).reduce((sum, value) => sum + value, 0);
  const muscleTotal = Object.values(summary.muscleGroups).reduce((sum, value) => sum + value, 0);
  const recentSessions = summary.todayActivities.length ? summary.todayActivities : summary.recent ? [summary.recent] : [];

  return (
    <View style={styles.expandedDashboard}>
      <View style={styles.analyticsHeader}>
        <Text style={styles.sectionTitle}>Training analytics</Text>
        <Tag label={`${summary.consistency}% consistent`} />
      </View>
      <View style={styles.analyticsGrid}>
        <AnalyticsCard title="Weekly consistency" value={`${summary.consistency}%`} copy={`${summary.activeWeekDays.size} active days so far. ${summary.missedWeekDays.length ? `${summary.missedWeekDays.join(", ")} missed.` : "No missed days this week."}`} />
        <AnalyticsCard title="Monthly goal" value={`${summary.monthlyCompletion}%`} copy="Progress toward the month stays linked to active workout days, not random totals." />
      </View>
      <View style={styles.chartCard}>
        <Text style={styles.cardTitle}>Workout history by day</Text>
        <MiniBarChart values={summary.durationByDay} labels={WEEK_LABELS} unit="m" color={COLORS.teal} />
      </View>
      <View style={styles.chartCard}>
        <Text style={styles.cardTitle}>Calories and effort trend</Text>
        <MiniBarChart values={summary.caloriesByDay} labels={WEEK_LABELS} unit="k" color={COLORS.amber} />
      </View>
      <BreakdownList title="Workout type breakdown" values={summary.typeBreakdown} total={typeTotal} />
      <BreakdownList title="Muscle groups trained" values={summary.muscleGroups} total={muscleTotal} />
      <View style={styles.analyticsGrid}>
        <AnalyticsCard title="Personal record" value={`${summary.bestDuration}m`} copy={`Longest session. Best calorie burn: ${summary.bestCalories} kcal.`} />
        <AnalyticsCard title="Readiness" value={`${score}%`} copy="The coach can increase load when clean reps and recovery stay stable." />
      </View>
      <View style={styles.narrativeCard}>
        <Text style={styles.cardTitle}>Coach summary</Text>
        <Text style={styles.cardCopy}>
          You are building a useful base: {summary.streak} days on the current streak, {summary.goalCompletion}% of this week's target complete, and {Math.round(summary.totalDuration / 60)} total training hours logged. Next focus: protect consistency first, then add intensity only to sessions where form stays clean.
        </Text>
      </View>
      <View style={styles.chartCard}>
        <Text style={styles.cardTitle}>Recent workout session details</Text>
        {recentSessions.map((session) => (
          <SessionDetail key={session.id} activity={session} />
        ))}
      </View>
    </View>
  );
}

function DashboardMetric({ value, label, tone }: { value: string; label: string; tone: "mint" | "amber" | "teal" | "blue" }) {
  const toneStyle = tone === "mint" ? styles.metricToneMint : tone === "amber" ? styles.metricToneAmber : tone === "teal" ? styles.metricToneTeal : styles.metricToneBlue;
  return (
    <View style={styles.dashboardMetric}>
      <View style={[styles.metricDot, toneStyle]} />
      <Text style={styles.dashboardMetricValue}>{value}</Text>
      <Text style={styles.dashboardMetricLabel}>{label}</Text>
    </View>
  );
}

function ProgressRing({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.progressRingOuter}>
      <View style={styles.progressRingInner}>
        <Text style={styles.progressRingValue}>{value}%</Text>
        <Text style={styles.progressRingLabel}>{label}</Text>
      </View>
    </View>
  );
}

function WeekProgressStrip({ weekDays, activeDays, todayKey }: { weekDays: { label: string; key: string; date: Date }[]; activeDays: Set<string>; todayKey: string }) {
  const today = dateFromKey(todayKey);
  return (
    <View style={styles.weekStrip}>
      {weekDays.map((day) => {
        const isActive = activeDays.has(day.key);
        const isToday = day.key === todayKey;
        const isMissed = day.date.getTime() < today.getTime() && !isActive;
        return (
          <View key={day.key} style={[styles.weekPill, isActive && styles.weekPillDone, isToday && styles.weekPillToday, isMissed && styles.weekPillMissed]}>
            <Text style={[styles.weekPillLabel, (isActive || isToday) && styles.weekPillLabelActive]}>{day.label}</Text>
            <Text style={[styles.weekPillMark, (isActive || isToday) && styles.weekPillLabelActive]}>{isActive ? "Done" : isMissed ? "Miss" : isToday ? "Today" : "--"}</Text>
          </View>
        );
      })}
    </View>
  );
}

function WorkoutFocusCard({ title, value, copy }: { title: string; value: string; copy: string }) {
  return (
    <View style={styles.workoutFocusCard}>
      <Text style={styles.fieldLabel}>{title}</Text>
      <Text style={styles.workoutFocusValue}>{value}</Text>
      <Text style={styles.cardCopy}>{copy}</Text>
    </View>
  );
}

function AnalyticsCard({ title, value, copy }: { title: string; value: string; copy: string }) {
  return (
    <View style={styles.analyticsCard}>
      <Text style={styles.fieldLabel}>{title}</Text>
      <Text style={styles.analyticsValue}>{value}</Text>
      <Text style={styles.cardCopy}>{copy}</Text>
    </View>
  );
}

function MiniBarChart({ values, labels, unit, color }: { values: number[]; labels: string[]; unit: string; color: string }) {
  const max = Math.max(1, ...values);
  return (
    <View style={styles.barChart}>
      {values.map((value, index) => (
        <View key={`${labels[index]}-${index}`} style={styles.barColumn}>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { height: Math.max(8, Math.round((value / max) * 86)), backgroundColor: color }]} />
          </View>
          <Text style={styles.barValue}>{value ? `${Math.round(value)}${unit}` : "-"}</Text>
          <Text style={styles.barLabel}>{labels[index]}</Text>
        </View>
      ))}
    </View>
  );
}

function BreakdownList({ title, values, total }: { title: string; values: Record<string, number>; total: number }) {
  const entries = Object.entries(values).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <View style={styles.chartCard}>
      <Text style={styles.cardTitle}>{title}</Text>
      {entries.map(([label, value]) => (
        <View key={label} style={styles.breakdownRow}>
          <Text style={styles.breakdownLabel}>{label}</Text>
          <View style={styles.breakdownTrack}>
            <View style={[styles.breakdownFill, { width: `${Math.max(12, Math.round((value / Math.max(1, total)) * 100))}%` as DimensionValue }]} />
          </View>
          <Text style={styles.breakdownValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function SessionDetail({ activity }: { activity: DailyActivity }) {
  return (
    <View style={styles.sessionDetail}>
      <View>
        <Text style={styles.cardTitle}>{activity.name}</Text>
        <Text style={styles.cardCopy}>{formatShortDate(activity.date)} | {activity.startTime} - {activity.endTime}</Text>
      </View>
      <View style={styles.sessionDetailMetrics}>
        <Tag label={`${activity.duration} min`} />
        <Tag label={`${activity.calories || estimatedCalories(activity.name, activity.duration)} kcal`} />
      </View>
      <Text style={styles.cardCopy}>{activity.summary}</Text>
    </View>
  );
}

function Daily({ activities, onActivitySaved, profile, metrics, setMetrics, score }: { activities: DailyActivity[]; onActivitySaved: (activity: DailyActivity) => void; profile: Profile; metrics: Metrics; setMetrics: React.Dispatch<React.SetStateAction<Metrics>>; score: number }) {
  const [now, setNow] = useState(() => new Date());
  const todayKey = dateKey(startOfDay(now));
  const weekDays = useMemo(() => weekDaysFor(now), [todayKey]);
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [addingActivity, setAddingActivity] = useState(false);
  const [draft, setDraft] = useState<ActivityDraft>(() => createActivityDraft(todayKey));
  const summary = useMemo(() => buildDashboardSummary(activities, profile, metrics, score), [activities, profile, metrics, score]);
  const selectedActivities = activities
    .filter((activity) => activity.date === selectedDate)
    .sort((a, b) => b.startTime.localeCompare(a.startTime));

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!weekDays.some((day) => day.key === selectedDate)) {
      setSelectedDate(todayKey);
    }
  }, [selectedDate, todayKey, weekDays]);

  const beginActivity = () => {
    setDraft(createActivityDraft(selectedDate));
    setAddingActivity(true);
  };

  const saveActivity = () => {
    const saved = createActivityFromDraft(draft);
    onActivitySaved(saved);
    setSelectedDate(saved.date);
    setAddingActivity(false);
    Alert.alert("Activity saved", `${saved.name} was added for ${formatShortDate(saved.date)}.`);
  };

  return (
    <ScrollView style={[styles.screen, styles.lightScreen]} contentContainerStyle={styles.tabContent}>
      <TopBar />
      <StreakHero streak={summary.streak} consistency={summary.consistency} />
      <WeekDashboardCard
        now={now}
        weekDays={weekDays}
        selectedDate={selectedDate}
        activeDays={summary.activeWeekDays}
        todayKey={todayKey}
        onSelectDate={(key) => {
          setSelectedDate(key);
          setDraft((current) => ({ ...current, date: key }));
        }}
      />
      <DailyActivitySummary dateKeyValue={selectedDate} activities={selectedActivities} plannedWorkout={summary.plannedWorkout} />
      <WeightUpdateCard metrics={metrics} setMetrics={setMetrics} />
      <AddActivitySection
        adding={addingActivity}
        draft={draft}
        weekDays={weekDays}
        today={startOfDay(now)}
        onStart={beginActivity}
        onCancel={() => setAddingActivity(false)}
        onSave={saveActivity}
        onChangeDraft={setDraft}
      />
    </ScrollView>
  );
}

function StreakHero({ streak, consistency }: { streak: number; consistency: number }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 950, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 950, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.58, 0.96] });

  return (
    <View style={styles.streakHero}>
      <Animated.View style={[styles.flameGlow, { opacity, transform: [{ scale }] }]} />
      <Animated.View style={[styles.flameOuter, { transform: [{ scale }] }]}>
        <View style={styles.flameInner} />
      </Animated.View>
      <View style={styles.streakTextBlock}>
        <Text style={styles.streakTitle}>{streak} Day Streak</Text>
        <Text style={styles.streakCopy}>Workout consistency: {consistency}%</Text>
      </View>
      <View style={styles.streakBadge}>
        <Text style={styles.streakBadgeText}>ACTIVE</Text>
      </View>
    </View>
  );
}

function WeekDashboardCard({ now, weekDays, selectedDate, activeDays, todayKey, onSelectDate }: { now: Date; weekDays: { label: string; key: string; date: Date }[]; selectedDate: string; activeDays: Set<string>; todayKey: string; onSelectDate: (key: string) => void }) {
  return (
    <View style={styles.weekDashboardCard}>
      <View style={styles.weekCardTop}>
        <View>
          <Text style={styles.dashboardEyebrow}>{now.toLocaleDateString(undefined, { month: "long" })}</Text>
          <Text style={styles.weekRange}>{formatWeekRange(weekDays.map((day) => day.date))}</Text>
        </View>
        <View style={styles.timePill}>
          <Text style={styles.timePillText}>{now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</Text>
        </View>
      </View>
      <Text style={styles.weekTodayLine}>{now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</Text>
      <View style={styles.dailyWeekGrid}>
        {weekDays.map((day) => {
          const isSelected = selectedDate === day.key;
          const isToday = todayKey === day.key;
          const isActive = activeDays.has(day.key);
          const isMissed = day.date.getTime() < dateFromKey(todayKey).getTime() && !isActive;
          return (
            <Pressable key={day.key} onPress={() => onSelectDate(day.key)} style={[styles.dailyDay, isActive && styles.dailyDayDone, isToday && styles.dailyDayToday, isMissed && styles.dailyDayMissed, isSelected && styles.dailyDaySelected]}>
              <Text style={[styles.dailyDayLabel, (isActive || isToday || isSelected) && styles.dailyDayLabelActive]}>{day.label}</Text>
              <Text style={[styles.dailyDayNumber, (isActive || isToday || isSelected) && styles.dailyDayLabelActive]}>{day.date.getDate()}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.weekLegend}>
        <LegendDot color={COLORS.teal} label="Completed" />
        <LegendDot color={COLORS.mint} label="Today" />
        <LegendDot color={COLORS.coral} label="Missed" />
      </View>
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendDotRow}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function DailyActivitySummary({ dateKeyValue, activities, plannedWorkout }: { dateKeyValue: string; activities: DailyActivity[]; plannedWorkout: DashboardSummary["plannedWorkout"] }) {
  const primary = activities[0];
  const title = dateKeyValue === dateKey(startOfDay(new Date())) ? "Today's activity" : `${formatShortDate(dateKeyValue)} activity`;

  return (
    <View style={styles.todaySummary}>
      <View style={styles.analyticsHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Tag label={activities.length ? "Logged" : "Planned"} />
      </View>
      {primary ? (
        <>
          <View style={styles.todayWorkoutCard}>
            <Text style={styles.fieldLabel}>Workout</Text>
            <Text style={styles.todayWorkoutName}>{primary.name}</Text>
            <Text style={styles.cardCopy}>{primary.summary}</Text>
          </View>
          <View style={styles.todayMetricGrid}>
            <SummaryTile label="Duration" value={`${primary.duration} min`} />
            <SummaryTile label="Calories" value={`${primary.calories || estimatedCalories(primary.name, primary.duration)} kcal`} />
            <SummaryTile label="Started" value={primary.startTime} />
            <SummaryTile label="Ended" value={primary.endTime} />
            <SummaryTile label="Date" value={formatShortDate(primary.date)} />
            <SummaryTile label="Type" value={primary.category} />
          </View>
          {activities.length > 1 ? <Text style={styles.cardCopy}>{activities.length - 1} more activity log on this day.</Text> : null}
        </>
      ) : (
        <View style={styles.todayWorkoutCard}>
          <Text style={styles.fieldLabel}>Workout</Text>
          <Text style={styles.todayWorkoutName}>{plannedWorkout.name}</Text>
          <Text style={styles.cardCopy}>{plannedWorkout.copy}</Text>
        </View>
      )}
    </View>
  );
}

function SummaryTile({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryTile}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.summaryTileValue}>{value}</Text>
    </View>
  );
}

function WeightUpdateCard({ metrics, setMetrics }: { metrics: Metrics; setMetrics: React.Dispatch<React.SetStateAction<Metrics>> }) {
  const [editing, setEditing] = useState(false);
  const [weightDraft, setWeightDraft] = useState(metrics.weight);

  useEffect(() => {
    setWeightDraft(metrics.weight);
  }, [metrics.weight]);

  const saveWeight = () => {
    if (!n(weightDraft)) return;
    setMetrics((current) => ({ ...current, weight: weightDraft }));
    setEditing(false);
  };

  return (
    <View style={styles.weightCard}>
      <View>
        <Text style={styles.fieldLabel}>Today's Weight</Text>
        {editing ? (
          <TextInput value={weightDraft} onChangeText={setWeightDraft} keyboardType="decimal-pad" style={styles.weightInput} />
        ) : (
          <Text style={styles.weightValue}>{metrics.weight} {metrics.weightUnit}</Text>
        )}
      </View>
      <Pressable style={styles.weightButton} onPress={editing ? saveWeight : () => setEditing(true)}>
        <Text style={styles.weightButtonText}>{editing ? "Save" : "Update Weight"}</Text>
      </Pressable>
    </View>
  );
}

function AddActivitySection({ adding, draft, weekDays, today, onStart, onCancel, onSave, onChangeDraft }: { adding: boolean; draft: ActivityDraft; weekDays: { label: string; key: string; date: Date }[]; today: Date; onStart: () => void; onCancel: () => void; onSave: () => void; onChangeDraft: React.Dispatch<React.SetStateAction<ActivityDraft>> }) {
  const fields = activityFieldsFor(draft.activity);

  if (!adding) {
    return (
      <View style={styles.addActivityCard}>
        <View>
          <Text style={styles.cardTitle}>Add activity quickly</Text>
          <Text style={styles.cardCopy}>Backfill any workout from the current week and keep streak analytics honest.</Text>
        </View>
        <PrimaryButton label="+ Add New Activity" onPress={onStart} />
      </View>
    );
  }

  return (
    <View style={styles.activityFlowCard}>
      <View style={styles.activityFlowHeader}>
        <View>
          <Text style={styles.sectionTitle}>Add Activity</Text>
          <Text style={styles.cardCopy}>Only the useful fields appear for the selected activity.</Text>
        </View>
        <SmallButton label="Close" onPress={onCancel} />
      </View>
      <Text style={styles.fieldLabel}>Date</Text>
      <View style={styles.dateChoiceGrid}>
        {weekDays.map((day) => (
          <Pressable key={day.key} onPress={() => onChangeDraft((current) => ({ ...current, date: day.key }))} style={[styles.dateChoice, draft.date === day.key && styles.dateChoiceActive]}>
            <Text style={[styles.dateChoiceLabel, draft.date === day.key && styles.dateChoiceLabelActive]}>{relativeDateLabel(day.date, today)}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.fieldLabel}>Activity</Text>
      <View style={styles.activityOptionGrid}>
        {ACTIVITY_OPTIONS.map((activity) => {
          const active = draft.activity === activity;
          return (
            <Pressable key={activity} onPress={() => onChangeDraft((current) => ({ ...createActivityDraft(current.date, activity), startTime: current.startTime, endTime: current.endTime }))} style={[styles.activityOption, active && styles.activityOptionActive]}>
              <Text style={[styles.activityOptionText, active && styles.activityOptionTextActive]}>{activity}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.activityInputGrid}>
        {fields.map((field) => (
          <ActivityInput key={field.key} field={field} draft={draft} onChangeDraft={onChangeDraft} />
        ))}
        <ActivityInput field={{ key: "startTime", label: "Started", placeholder: "6:15 AM" }} draft={draft} onChangeDraft={onChangeDraft} />
        <ActivityInput field={{ key: "endTime", label: "Ended", placeholder: "7:05 AM" }} draft={draft} onChangeDraft={onChangeDraft} />
      </View>
      <PrimaryButton label="Save Activity" onPress={onSave} />
    </View>
  );
}

function ActivityInput({ field, draft, onChangeDraft }: { field: ActivityField; draft: ActivityDraft; onChangeDraft: React.Dispatch<React.SetStateAction<ActivityDraft>> }) {
  return (
    <View style={styles.activityInputCard}>
      <Text style={styles.fieldLabel}>{field.label}</Text>
      <View style={styles.inputInlineRow}>
        <TextInput
          value={String(draft[field.key] || "")}
          onChangeText={(value) => onChangeDraft((current) => ({ ...current, [field.key]: value }))}
          keyboardType={field.keyboard || "default"}
          placeholder={field.placeholder}
          placeholderTextColor="#9AA8AD"
          style={styles.activityTextInput}
        />
        {field.suffix ? <Text style={styles.inputSuffix}>{field.suffix}</Text> : null}
      </View>
    </View>
  );
}

function Account({ profile, metrics, activities, score, favorites, cached, onOpenTab, onStartLive, onLogout }: { profile: Profile; metrics: Metrics; activities: DailyActivity[]; score: number; favorites: string[]; cached: string[]; onOpenTab: (tab: Tab) => void; onStartLive: () => void; onLogout?: () => void }) {
  const summary = useMemo(() => buildDashboardSummary(activities, profile, metrics, score), [activities, profile, metrics, score]);

  return (
    <ScrollView style={[styles.screen, styles.lightScreen]} contentContainerStyle={styles.tabContent}>
      <TopBar />
      <Text style={styles.kicker}>Account</Text>
      <Text style={styles.homeTitle}>Your coaching profile</Text>
      <View style={styles.accountHero}>
        <View style={styles.accountAvatar}>
          <Text style={styles.accountAvatarText}>ID</Text>
        </View>
        <View style={styles.accountHeroText}>
          <Text style={styles.cardTitle}>{profile.mainGoal} plan</Text>
          <Text style={styles.cardCopy}>{profile.fitnessLevel} | {profile.workoutFrequency} | {profile.currentRole}</Text>
          <View style={styles.tagRow}>
            <Tag label={profile.focus} />
            <Tag label={profile.planLength} />
          </View>
        </View>
      </View>
      <View style={styles.analyticsGrid}>
        <AnalyticsCard title="Readiness" value={`${score}%`} copy="Used by the coach to pace today's session." />
        <AnalyticsCard title="Current weight" value={`${metrics.weight} ${metrics.weightUnit}`} copy={`Target: ${metrics.targetWeight} ${metrics.weightUnit}. ${summary.bodyProgress.copy}`} />
      </View>
      <View style={styles.chartCard}>
        <Text style={styles.cardTitle}>Training snapshot</Text>
        <View style={styles.accountStatGrid}>
          <SummaryTile label="Workout days" value={`${summary.totalWorkoutDays}`} />
          <SummaryTile label="Streak" value={`${summary.streak} days`} />
          <SummaryTile label="Favorites" value={`${favorites.length}`} />
          <SummaryTile label="Cached" value={`${cached.length}`} />
        </View>
      </View>
      <View style={styles.accountActionGrid}>
        <Pressable style={styles.accountAction} onPress={() => onOpenTab("daily")}>
          <Text style={styles.cardTitle}>Daily tracking</Text>
          <Text style={styles.cardCopy}>Log today's activity, weight, and current-week progress.</Text>
        </Pressable>
        <Pressable style={styles.accountAction} onPress={() => onOpenTab("plan")}>
          <Text style={styles.cardTitle}>Adaptive plan</Text>
          <Text style={styles.cardCopy}>Review your 12-week progression map and personal constraints.</Text>
        </Pressable>
        <Pressable style={styles.accountAction} onPress={() => onOpenTab("library")}>
          <Text style={styles.cardTitle}>Exercise library</Text>
          <Text style={styles.cardCopy}>Practice single exercises, favorites, cached drills, and video entries.</Text>
        </Pressable>
        <Pressable style={styles.accountAction} onPress={() => {
          onStartLive();
          onOpenTab("live");
        }}>
          <Text style={styles.cardTitle}>Live coach</Text>
          <Text style={styles.cardCopy}>Open camera coaching from your planned workout.</Text>
        </Pressable>
        <Pressable style={styles.accountAction} onPress={() => onOpenTab("progress")}>
          <Text style={styles.cardTitle}>Session progress</Text>
          <Text style={styles.cardCopy}>See form, fatigue, and plan updates from the live coach.</Text>
        </Pressable>
        {onLogout ? (
          <Pressable style={styles.accountAction} onPress={onLogout}>
            <Text style={styles.cardTitle}>Logout</Text>
            <Text style={styles.cardCopy}>End this secure Supabase session on the device.</Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Plan({
  profile,
  workoutPlan,
  normalizedPlan,
  todayWorkout,
  workoutPlanSource,
  onStartLive
}: {
  profile: Profile;
  workoutPlan: Record<string, unknown> | null;
  normalizedPlan: WeeklyWorkoutPlan;
  todayWorkout: WeeklyWorkoutDay | null;
  workoutPlanSource: string;
  onStartLive: () => void;
}) {
  const blocks = [
    ["Week 1-2", "Foundation", "Learn standards, reduce risk, and build consistency."],
    ["Week 3-6", "Capacity", "Increase density, tempo control, stamina, and bracing."],
    ["Week 7-10", "Strength", "Move into harder calisthenics progressions."],
    ["Week 11-12", "Peak", "Retest and generate the next cycle."]
  ];
  const revisions = normalizedPlan.revisionHistory ?? [];
  const latestRevision = revisions[revisions.length - 1];
  const revisedTargetDay = latestRevision?.targetDayId
    ? normalizedPlan.weeks.flatMap((week) => week.days).find((day) => day.dayId === latestRevision.targetDayId) ?? null
    : null;
  const todayPlan = revisedTargetDay ?? todayWorkout ?? normalizedPlan.weeks[0]?.days[0] ?? null;
  return (
    <ScrollView style={[styles.screen, styles.lightScreen]} contentContainerStyle={styles.tabContent}>
      <TopBar />
      <Text style={styles.kicker}>Adaptive plan</Text>
      <Text style={styles.homeTitle}>{profile.planLength} progression map</Text>
      {workoutPlan ? (
        <View style={styles.planCard}>
          <Text style={styles.planRange}>Current plan</Text>
          <Text style={styles.cardTitle}>{String(todayPlan?.title ?? workoutPlan.goal ?? "Today's workout")}</Text>
          <Text style={styles.cardCopy}>
            Source: {workoutPlanSource.replace(/_/g, " ")} | v{normalizedPlan.planVersion} | {String(normalizedPlan.planLengthWeeks ?? 12)} weeks | {String(normalizedPlan.daysPerWeek ?? 5)} days/week
          </Text>
          <Text style={styles.cardCopy}>
            {todayPlan ? `${todayPlan.focus} | ${todayPlan.status.replace(/_/g, " ")}` : "All workouts are complete."}
          </Text>
          {normalizedPlan.revisionHistory?.length ? (
            <Text style={styles.cardCopy}>
              Last revision: {normalizedPlan.revisionHistory[normalizedPlan.revisionHistory.length - 1].explanation}
            </Text>
          ) : null}
          {todayPlan?.exercises.map((exercise) => (
            <View key={`${todayPlan.dayId}-${exercise.stableExerciseId}`} style={styles.timelineCard}>
              <Text style={styles.fieldLabel}>{exercise.section.toUpperCase()}</Text>
              <Text style={styles.cardCopy}>
                {exercise.displayName} | {exercise.targetReps ? `${exercise.targetReps} reps` : `${exercise.durationSec}s`} | {exercise.sets} sets | rest {exercise.restSec}s
              </Text>
              <Text style={styles.cardCopy}>
                {exercise.analyzerSupport.replace(/_/g, " ")}{exercise.substitutionReason ? ` | ${exercise.substitutionReason}` : ""}
              </Text>
              {exercise.adaptationNote ? <Text style={styles.cardCopy}>{exercise.adaptationNote}</Text> : null}
            </View>
          ))}
          <PrimaryButton label={todayPlan?.status === "completed" ? "Repeat in Live Coach" : "Start this workout live"} onPress={onStartLive} />
        </View>
      ) : null}
      {blocks.map(([range, title, copy]) => (
        <View key={range} style={styles.planCard}>
          <Text style={styles.planRange}>{range}</Text>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.cardCopy}>{copy}</Text>
        </View>
      ))}
      <Text style={styles.sectionTitle}>Personal constraints</Text>
      <ChipGrid values={[...profile.concerns, ...profile.equipment]} selected={[...profile.concerns, ...profile.equipment]} onPress={() => undefined} />
    </ScrollView>
  );
}

function Library({ favorites, cached, onToggleFavorite, onToggleCache }: { favorites: string[]; cached: string[]; onToggleFavorite: (name: string) => void; onToggleCache: (name: string) => void }) {
  return (
    <ScrollView style={[styles.screen, styles.lightScreen]} contentContainerStyle={styles.tabContent}>
      <Text style={styles.kicker}>Calisthenics library</Text>
      <Text style={styles.homeTitle}>Practice single exercises.</Text>
      <View style={styles.searchBox}>
        <Text style={styles.searchText}>Search exercise, body part, gear</Text>
      </View>
      <ChipGrid values={["All", "Newbie", "Medium", "Advanced", "Core", "Chest", "Legs"]} selected={["All"]} onPress={() => undefined} />
      {exercises.map((exercise) => (
        <View key={exercise.name} style={styles.exerciseCard}>
          <View style={styles.exerciseArt}>
            <Silhouette wide={28} />
          </View>
          <View style={styles.exerciseText}>
            <Text style={styles.cardTitle}>{exercise.name}</Text>
            <Text style={styles.cardCopy}>{exercise.cue}</Text>
            <View style={styles.tagRow}>
              {[exercise.level, exercise.area, exercise.gear, exercise.dose].map((tag) => <Tag key={tag} label={tag} />)}
            </View>
            <View style={styles.cardActions}>
              <SmallButton label="Fav" active={favorites.includes(exercise.name)} onPress={() => onToggleFavorite(exercise.name)} />
              <SmallButton label="Cache" active={cached.includes(exercise.name)} onPress={() => onToggleCache(exercise.name)} />
              <SmallButton label="Video" onPress={() => Alert.alert("Exercise video", `${exercise.name} demonstration would open here.`)} />
            </View>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function LiveCoach({
  state,
  gender,
  onCameraPermissionChange,
  onConfirmReady,
  onCueSpoken,
  onPoseFrame,
  onPoseProviderSnapshot,
  onStop
}: {
  state: LiveCoachState;
  gender: string;
  onCameraPermissionChange: (granted: boolean) => void;
  onConfirmReady: () => void;
  onCueSpoken: (cueId: string, spokenCue?: SpokenCoachCue) => void;
  onPoseFrame: (frame: PoseFrame) => void;
  onPoseProviderSnapshot: (snapshot: PoseProviderSnapshot) => void;
  onStop: () => void;
}) {
  const cameraPermission = useCameraPermission();
  const cameraDevice = useCameraDevice("front");
  const previewOutput = usePreviewOutput();
  const avatarPulse = useRef(new Animated.Value(0)).current;
  const scanPulse = useRef(new Animated.Value(0)).current;
  const lastSpokenCue = useRef("");
  const voiceOrchestrator = useRef(createInitialCoachVoiceOrchestratorState());
  const lastReportedPermission = useRef<boolean | null>(null);
  const [poseProviderSnapshot, setPoseProviderSnapshot] = useState<PoseProviderSnapshot>(() => createUnavailablePoseSnapshot("Apple Vision pose provider will connect in the iOS development build."));
  const [coachVoiceStyle, setCoachVoiceStyle] = useState<CoachVoiceStyle>("balanced");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceSourceStatus, setVoiceSourceStatus] = useState("Expo Speech fallback");
  const hasPermission = cameraPermission.hasPermission;
  const { analyzer, report, visibility } = state;
  const activeFault = analyzer.currentFaults[0];
  const fullBodyVisible = hasPermission && visibility.fullBodyVisible;
  const missingParts = fullBodyVisible ? [] : hasPermission ? visibility.missingParts : ["Camera", "Head", "Feet"];
  const isResting = state.sessionPhase === "rest_period";
  const isCompleted = state.sessionPhase === "completed";
  const isSafetyStopped = state.sessionPhase === "safety_stop";
  const isPausedForVisibility = state.sessionPhase === "full_body_check" && state.completedSets > 0;
  const displayedTimer = isResting ? state.rest.secondsRemaining : state.secondsLeft;
  const targetLabel = state.activeExercise.targetReps > 0 ? `Target ${state.activeExercise.targetReps}` : `${state.activeExercise.durationSec}s hold`;
  const remainingLabel = state.activeExercise.targetReps > 0 ? `${Math.max(0, state.activeExercise.targetReps - analyzer.cleanRepCount)}` : `${Math.max(0, state.secondsLeft)}s`;
  const setLabel = `Set ${state.currentSet}/${state.totalSets}`;
  const exerciseLabel = `Exercise ${state.currentExerciseIndex + 1}/${state.activeExercise.totalExercises}`;
  const coachMode =
    isCompleted
      ? "Workout complete"
      : isSafetyStopped
        ? "Safety stop"
        : isResting
          ? "Rest timer"
          : isPausedForVisibility
            ? "Paused"
            : state.avatarState === "correcting"
      ? "Correcting form"
      : state.avatarState === "counting"
        ? "Counting reps"
        : state.sessionPhase === "waiting_for_user_ready"
          ? "Waiting for you"
          : state.sessionPhase === "full_body_check"
            ? "Checking camera"
            : "Voice coach ready";
  const pendingCue = state.coachBrain.pendingCue;
  const trainerLine = state.coachBrain.lastSpokenText || pendingCue?.fallbackText || state.lastCue;
  const voiceStatusLabel = voiceEnabled ? voiceSourceStatus : "Voice muted";
  const poseProviderMessage = poseProviderStatusMessage(poseProviderSnapshot);
  const providerDiagnostics = poseProviderSnapshot.diagnostics;
  const readyToStart = hasPermission && visibility.fullBodyVisible && visibility.trackingActive && !state.userConfirmedReady && !isResting && !isCompleted && !isSafetyStopped;
  const primaryDisabled = hasPermission && (!readyToStart || state.userConfirmedReady);

  const speakCoachLine = useCallback(
    async (text: string, interrupt = true) => {
      const clean = text.trim();
      if (!clean) return;
      try {
        if (interrupt) await Speech.stop();
        Speech.speak(clean, {
          language: "en-US",
          pitch: gender === "Female" ? 1.08 : 0.94,
          rate: 0.98,
          volume: 1
        });
      } catch {
        Alert.alert("Coach voice unavailable", "Speech could not start. Check device volume, silent mode, and Expo Go audio settings.");
      }
    },
    [gender]
  );

  const testCoachVoice = useCallback(async () => {
    lastSpokenCue.current = "voice-test";
    await speakCoachLine("Voice test successful. Your AI coach is ready.");
  }, [speakCoachLine]);

  useEffect(() => {
    if (lastReportedPermission.current === hasPermission) return;
    lastReportedPermission.current = hasPermission;
    onCameraPermissionChange(hasPermission);
  }, [hasPermission, onCameraPermissionChange]);

  useEffect(() => {
    const avatarLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(avatarPulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(avatarPulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true })
      ])
    );
    const scanLoop = Animated.loop(
      Animated.timing(scanPulse, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.ease), useNativeDriver: true })
    );
    avatarLoop.start();
    scanLoop.start();
    return () => {
      avatarLoop.stop();
      scanLoop.stop();
    };
  }, [avatarPulse, scanPulse]);

  useEffect(() => {
    if (!hasPermission) return undefined;
    if (!isAppleVisionPoseProviderAvailable()) {
      const unavailable = createUnavailablePoseSnapshot("Apple Vision native module is not linked yet. Real pose tracking requires the iOS development build.");
      setPoseProviderSnapshot(unavailable);
      onPoseProviderSnapshot(unavailable);
      return undefined;
    }

    const provider = new AppleVisionPoseProvider();
    let active = true;
    void provider.start({
      onPoseFrame: (frame) => {
        if (active) onPoseFrame(frame);
      },
      onStatusChange: (snapshot) => {
        setPoseProviderSnapshot(snapshot);
        onPoseProviderSnapshot(snapshot);
      },
      onError: (error) => {
        const failure = {
          ...createUnavailablePoseSnapshot(error.message),
          status: "error" as const,
          failureReason: "native_error" as const
        };
        setPoseProviderSnapshot(failure);
        onPoseProviderSnapshot(failure);
      }
    });

    return () => {
      active = false;
      void provider.stop();
    };
  }, [hasPermission, onPoseFrame, onPoseProviderSnapshot]);

  useEffect(() => {
    if (!pendingCue || lastSpokenCue.current === pendingCue.id) return;
    lastSpokenCue.current = pendingCue.id;
    const decision = selectCoachVoiceCue({
      pendingCue,
      liveState: state,
      voiceState: voiceOrchestrator.current,
      style: coachVoiceStyle,
      enabled: voiceEnabled
    });
    voiceOrchestrator.current = decision.nextState;
    if (!decision.cue) return;

    if (decision.action === "record_only") {
      setVoiceSourceStatus(voiceStatusFromSource(decision.cue.source));
      onCueSpoken(decision.cue.cueId, decision.cue);
      return;
    }

    void deliverCoachVoiceCue(decision.cue, {
      realtime: {
        source: "realtime",
        isAvailable: () => state.coachBrain.aiMode === "realtime" && canUseRealtimeAudioTransport(),
        speak: speakRealtimeCoachCue
      },
      expoSpeech: {
        source: "expo_speech",
        stop: () => Speech.stop(),
        speak: (cue) => speakCoachLine(cue.text, false)
      }
    }).then((delivered) => {
      setVoiceSourceStatus(voiceStatusFromSource(delivered.source));
      onCueSpoken(delivered.cueId, delivered);
    });
  }, [coachVoiceStyle, onCueSpoken, pendingCue, speakCoachLine, state, voiceEnabled]);

  useEffect(() => {
    return () => {
      void Speech.stop();
    };
  }, []);

  return (
    <View style={styles.liveScreen}>
      {hasPermission && cameraDevice ? (
        <Camera
          style={StyleSheet.absoluteFill}
          device={cameraDevice}
          outputs={[previewOutput]}
          isActive
          resizeMode="cover"
          mirrorMode="auto"
        />
      ) : (
        <View style={styles.cameraFallback}>
          <Text style={styles.cameraText}>Camera setup</Text>
          <Text style={styles.cameraSubtext}>{hasPermission ? "No front camera device was found." : "I need the camera before live posture checks can begin."}</Text>
          {!hasPermission ? (
            <Pressable onPress={cameraPermission.requestPermission} style={styles.cameraPermissionButton}>
              <Text style={styles.cameraPermissionText}>Allow camera</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      <View style={styles.cameraShade} />
      <BodyTrackerOverlay fullBodyVisible={fullBodyVisible} scanPulse={scanPulse} />

      <View style={styles.liveTopBar}>
        <Pressable onPress={onStop} style={styles.liveStopButton}>
          <Text style={styles.liveStopText}>Stop</Text>
        </Pressable>
        <View>
          <Text style={styles.liveTopKicker}>Live AI trainer</Text>
          <Text style={styles.liveTopTitle}>{isCompleted ? "Workout complete" : isSafetyStopped ? "Safety stopped" : isResting ? "Rest period" : state.userConfirmedReady ? "Workout in progress" : fullBodyVisible ? "Ready check" : "Camera setup"}</Text>
        </View>
      </View>

      <LiveCoachAvatar gender={gender} pulse={avatarPulse} mode={coachMode} />

      <View style={styles.liveModelStrip}>
        <Text style={styles.liveModelPill}>Pose {hasPermission ? `${Math.round(visibility.confidence * 100)}%` : "waiting"}</Text>
        <Text style={styles.liveModelPill}>{poseProviderSnapshot.providerVersion}</Text>
        <Text style={styles.liveModelPill}>AI {state.coachBrain.aiMode}</Text>
        <Text style={styles.liveModelPill}>{state.sessionPhase.replace(/_/g, " ")}</Text>
      </View>

      <View style={styles.visibilityPanel}>
        <View style={styles.visibilityCopy}>
          <Text style={styles.livePanelKicker}>{fullBodyVisible ? "Body lock" : "Setup guidance"}</Text>
          <Text style={styles.visibilityTitle}>{fullBodyVisible ? "Full body visible" : hasPermission ? "Move back slightly" : "Camera permission needed"}</Text>
          <Text style={styles.visibilityText}>
            {fullBodyVisible ? "Great. I can coach range, tempo, and alignment once you confirm readiness." : `${poseProviderMessage} Still need: ${missingParts.join(", ")}.`}
          </Text>
          {providerDiagnostics ? (
            <Text style={styles.visibilityText}>
              FPS {providerDiagnostics.averageFps} | latency {providerDiagnostics.averageLatencyMs}ms | dropped {providerDiagnostics.droppedFrameCount}
            </Text>
          ) : null}
        </View>
        <View style={styles.visibilityChecks}>
          {["Head", "Shoulders", "Hips", "Knees", "Feet"].map((part) => (
            <VisibilityBadge key={part} label={part} ready={fullBodyVisible || !missingParts.includes(part)} />
          ))}
        </View>
      </View>

      <View style={styles.voiceCoachCard}>
        <VoiceBars pulse={avatarPulse} />
        <View style={styles.voiceCoachCopy}>
          <Text style={styles.livePanelKicker}>{coachMode}</Text>
          <Text style={styles.voiceCoachText}>{trainerLine}</Text>
          <View style={styles.voiceControlRow}>
            <Pressable
              onPress={() => setVoiceEnabled((enabled) => !enabled)}
              style={[styles.voiceControlPill, voiceEnabled && styles.voiceControlPillActive]}
            >
              <Text style={[styles.voiceControlText, voiceEnabled && styles.voiceControlTextActive]}>{voiceEnabled ? "Voice on" : "Muted"}</Text>
            </Pressable>
            {COACH_VOICE_STYLES.map((style) => (
              <Pressable
                key={style}
                onPress={() => setCoachVoiceStyle(style)}
                style={[styles.voiceControlPill, coachVoiceStyle === style && styles.voiceControlPillActive]}
              >
                <Text style={[styles.voiceControlText, coachVoiceStyle === style && styles.voiceControlTextActive]}>{COACH_VOICE_STYLE_LABELS[style]}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.voiceStatusText}>{voiceStatusLabel}</Text>
        </View>
      </View>

      <View style={styles.liveRepDashboard}>
        <LiveMetricBlock value={`${analyzer.cleanRepCount}`} label="Clean reps" detail={targetLabel} />
        <LiveMetricBlock value={remainingLabel} label={state.activeExercise.targetReps > 0 ? "Remaining" : "Timer"} detail={setLabel} />
        <LiveMetricBlock value={`${analyzer.formScore}%`} label="Form" detail={activeFault?.label || (isCompleted ? "Completed" : isPausedForVisibility ? "Paused" : "Stable")} />
      </View>

      <View style={styles.liveExerciseCard}>
        <View style={styles.exerciseProgressHead}>
          <View>
            <Text style={styles.livePanelKicker}>{isCompleted ? "Session summary ready" : isResting ? "Rest countdown" : state.userConfirmedReady ? `Now training - ${setLabel}` : `Start gate active - ${setLabel}`}</Text>
            <Text style={styles.cueTitle}>{state.activeExercise.name}</Text>
          </View>
          <View style={styles.timerBubble}><Text style={styles.timerBubbleText}>{displayedTimer}s</Text></View>
        </View>
        <View style={styles.liveProgressTrack}>
          <View style={[styles.liveProgressFill, { width: `${Math.min(100, state.activeExercise.targetReps > 0 ? (analyzer.cleanRepCount / Math.max(1, report.currentSet.targetReps)) * 100 : ((state.activeExercise.durationSec - state.secondsLeft) / Math.max(1, state.activeExercise.durationSec)) * 100)}%` }]} />
        </View>
        <View style={styles.liveRules}>
          <Text style={styles.liveRulePill}>{state.activeExercise.coachingFocus[0]}</Text>
          <Text style={styles.liveRulePill}>{exerciseLabel}</Text>
          <Text style={styles.liveRulePill}>{isResting ? `${state.rest.secondsRemaining}s rest` : state.userConfirmedReady ? "Rep gate on" : isCompleted ? "Completed" : isPausedForVisibility ? "Paused" : "Awaiting ready"}</Text>
        </View>
      </View>

      <View style={styles.liveCoachActions}>
        <Pressable
          onPress={hasPermission ? (readyToStart ? onConfirmReady : undefined) : cameraPermission.requestPermission}
          style={[styles.livePrimaryAction, primaryDisabled && styles.liveDisabledAction]}
          disabled={primaryDisabled}
        >
          <Text style={styles.livePrimaryActionText}>{hasPermission ? (isCompleted ? "Workout complete" : isSafetyStopped ? "Safety stopped" : isResting ? `Rest ${state.rest.secondsRemaining}s` : state.userConfirmedReady ? "Tracking real movement" : readyToStart ? "I'm ready - start" : "Waiting for pose lock") : "Start camera"}</Text>
        </Pressable>
        <Pressable onPress={testCoachVoice} style={styles.liveSecondaryAction}>
          <Text style={styles.liveSecondaryActionText}>Test Coach Voice</Text>
        </Pressable>
        <Pressable onPress={onStop} style={[styles.liveSecondaryAction, styles.liveDangerAction]}>
          <Text style={styles.liveSecondaryActionText}>Stop</Text>
        </Pressable>
      </View>
    </View>
  );
}

function BodyTrackerOverlay({ fullBodyVisible, scanPulse }: { fullBodyVisible: boolean; scanPulse: Animated.Value }) {
  const scanTranslate = scanPulse.interpolate({ inputRange: [0, 1], outputRange: [0, 260] });
  const points = [
    { left: "50%" as DimensionValue, top: "8%" as DimensionValue },
    { left: "32%" as DimensionValue, top: "25%" as DimensionValue },
    { left: "68%" as DimensionValue, top: "25%" as DimensionValue },
    { left: "39%" as DimensionValue, top: "52%" as DimensionValue },
    { left: "61%" as DimensionValue, top: "52%" as DimensionValue },
    { left: "36%" as DimensionValue, top: "74%" as DimensionValue },
    { left: "64%" as DimensionValue, top: "74%" as DimensionValue },
    { left: "30%" as DimensionValue, top: "94%" as DimensionValue },
    { left: "70%" as DimensionValue, top: "94%" as DimensionValue }
  ];
  return (
    <View pointerEvents="none" style={styles.bodyTracker}>
      <View style={[styles.trackerAura, fullBodyVisible && styles.trackerAuraLocked]} />
      <View style={styles.bodySilhouette} />
      <Animated.View style={[styles.scanLine, { transform: [{ translateY: scanTranslate }] }]} />
      {points.map((point, index) => (
        <View key={index} style={[styles.trackerPoint, !fullBodyVisible && index > 4 && styles.trackerPointWarning, { left: point.left, top: point.top }]} />
      ))}
      <View style={styles.trackerLabel}>
        <Text style={styles.trackerLabelText}>{fullBodyVisible ? "Full body lock" : "Calibrating frame"}</Text>
      </View>
    </View>
  );
}

function LiveCoachAvatar({ gender, pulse, mode }: { gender: string; pulse: Animated.Value; mode: string }) {
  const lift = pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -4] });
  const mouthScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1.35] });
  const female = gender === "Female";
  return (
    <Animated.View style={[styles.liveAvatarPanel, { transform: [{ translateY: lift }] }]}>
      <Text style={styles.coachSpeakingPill}>Speaking</Text>
      <View style={[styles.livePortrait, female && styles.livePortraitFemale]}>
        <View style={[styles.coachHair, female && styles.coachHairFemale]} />
        <View style={styles.coachFace}>
          <View style={[styles.coachEye, styles.coachEyeLeft]} />
          <View style={[styles.coachEye, styles.coachEyeRight]} />
          <Animated.View style={[styles.coachMouth, { transform: [{ scaleY: mouthScale }] }]} />
        </View>
        <View style={styles.coachNeck} />
        <View style={styles.coachShirt} />
        <Animated.View style={[styles.coachGesture, styles.coachGestureLeft, { transform: [{ rotate: "27deg" }, { translateY: lift }] }]} />
        <Animated.View style={[styles.coachGesture, styles.coachGestureRight, { transform: [{ rotate: "-27deg" }, { translateY: lift }] }]} />
      </View>
      <Text style={styles.liveAvatarName}>{female ? "Female AI coach" : "Male AI coach"}</Text>
      <Text style={styles.liveAvatarMode}>{mode}</Text>
    </Animated.View>
  );
}

function VoiceBars({ pulse }: { pulse: Animated.Value }) {
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] });
  return (
    <View style={styles.voiceBarsBubble}>
      {[0, 1, 2].map((bar) => (
        <Animated.View key={bar} style={[styles.voiceBar, { transform: [{ scaleY: scale }] }]} />
      ))}
    </View>
  );
}

function LiveMetricBlock({ value, label, detail }: { value: string; label: string; detail: string }) {
  return (
    <View style={styles.liveMetricBlock}>
      <Text style={styles.liveMetricValue}>{value}</Text>
      <Text style={styles.liveMetricLabel}>{label}</Text>
      <Text style={styles.liveMetricDetail}>{detail}</Text>
    </View>
  );
}

function VisibilityBadge({ label, ready }: { label: string; ready: boolean }) {
  return (
    <View style={styles.visibilityBadge}>
      <View style={[styles.visibilityDot, ready && styles.visibilityDotReady]} />
      <Text style={styles.visibilityBadgeText}>{label}</Text>
    </View>
  );
}

function Progress({ score, report, adaptationSummary, platformOverview }: { score: number; report: SessionReport; adaptationSummary: AdaptationSummaryView | null; platformOverview: PlatformOverview }) {
  const insights = insightCards(report);
  const sets = report.setResults.length ? report.setResults : [report.currentSet];
  const cleanReps = sets.reduce((sum, set) => sum + set.cleanReps, 0);
  const partialReps = sets.reduce((sum, set) => sum + set.partialReps, 0);
  const missedReps = sets.reduce((sum, set) => sum + Math.max(0, set.targetReps - set.cleanReps), 0);
  const restExtensions = sets.reduce((sum, set) => sum + set.restExtensions, 0);
  const averageForm = sets.length ? Math.round(sets.reduce((sum, set) => sum + set.averageFormScore, 0) / sets.length) : score;
  const fatigueCopy = restExtensions > 0
    ? `Extra rest added: ${restExtensions}s. Tomorrow stays conservative.`
    : "No forced rest extension was needed.";
  const safetyCopy = report.safetyStop
    ? `Stopped for ${report.safetyStopReason?.replace(/_/g, " ") ?? "a safety concern"}. Progression is blocked.`
    : "No safety stop recorded.";

  return (
    <ScrollView style={[styles.screen, styles.darkScreen]} contentContainerStyle={styles.tabContent}>
      <TopBar dark />
      <Text style={[styles.kicker, styles.darkMuted]}>Session complete</Text>
      <Text style={[styles.homeTitle, styles.darkTitle]}>Your coach adjusted tomorrow.</Text>
      <View style={styles.scoreRing}>
        <View style={styles.scoreInner}>
          <Text style={styles.scoreRingText}>{score}</Text>
        </View>
      </View>
      <InsightCard dark title="Session numbers" copy={`Clean ${cleanReps} | partial ${partialReps} | missed ${missedReps} | average form ${averageForm}%.`} />
      <InsightCard dark title="Fatigue and rest" copy={fatigueCopy} />
      <InsightCard dark title="Safety" copy={safetyCopy} />
      <InsightCard dark title="Long-term trend" copy={platformOverview.progress} />
      <InsightCard dark title="Safe next action" copy={platformOverview.safeNextAction} />
      <InsightCard dark title="Form" copy={insights.formInsight} />
      <InsightCard dark title="Technique" copy={insights.faultInsight} />
      <InsightCard dark title="Plan update" copy={adaptationSummary ? `${adaptationSummary.explanation} ${adaptationSummary.changeText}` : insights.planInsight} />
      {adaptationSummary?.safetyNotes.length ? <InsightCard dark title="Safety" copy={adaptationSummary.safetyNotes.join(" ")} /> : null}
    </ScrollView>
  );
}

function TopBar({ dark = false }: { dark?: boolean }) {
  return (
    <View style={styles.topRow}>
      <View style={styles.brandMark}><Text style={styles.brandText}>AI</Text></View>
      <View style={[styles.profilePill, dark && styles.profilePillDark]}><Text style={[styles.profileText, dark && styles.profileTextDark]}>ID</Text></View>
    </View>
  );
}

function PrimaryButton({ label, onPress, compact = false }: { label: string; onPress: () => void; compact?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.primaryButton, compact && styles.compactButton]}>
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

function GhostButton({ label, onPress, dark = false }: { label: string; onPress?: () => void; dark?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.ghostButton, dark && styles.ghostButtonDark]}>
      <Text style={[styles.ghostButtonText, dark && styles.ghostButtonTextDark]}>{label}</Text>
    </Pressable>
  );
}

function ChipGrid({ values, selected, onPress }: { values: string[]; selected: string[]; onPress: (value: string) => void }) {
  return (
    <View style={styles.chipGrid}>
      {values.map((value) => {
        const active = selected.includes(value);
        return (
          <Pressable key={value} onPress={() => onPress(value)} style={[styles.chip, active && styles.chipActive]}>
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{value}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function NumberField({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} keyboardType="number-pad" style={styles.fieldInput} />
    </View>
  );
}

function Selector({ title, value, values, onChange }: { title: string; value: string; values: string[]; onChange: (value: string) => void }) {
  const index = values.indexOf(value);
  const next = () => onChange(values[(index + 1 + values.length) % values.length]);
  return (
    <Pressable style={styles.field} onPress={next}>
      <Text style={styles.fieldLabel}>{title}</Text>
      <Text style={styles.selectorText}>{value}</Text>
    </Pressable>
  );
}

function ReadinessCard({ score, copy }: { score: number; copy: string }) {
  return (
    <View style={styles.readinessCard}>
      <Text style={styles.readinessLabel}>Adaptive readiness</Text>
      <Text style={styles.readinessScore}>{score}%</Text>
      <Text style={styles.readinessCopy}>{copy}</Text>
    </View>
  );
}

function PhaseRow({ code, title, copy, time }: { code: string; title: string; copy: string; time: string }) {
  return (
    <View style={styles.phaseRow}>
      <View style={styles.phaseBadge}><Text style={styles.phaseCode}>{code}</Text></View>
      <View style={styles.phaseText}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardCopy}>{copy}</Text>
      </View>
      <Text style={styles.phaseTime}>{time}</Text>
    </View>
  );
}

function InsightCard({ title, copy, dark = false }: { title: string; copy: string; dark?: boolean }) {
  return (
    <View style={[styles.insightCard, dark && styles.insightCardDark]}>
      <View style={styles.insightDot} />
      <View style={styles.insightContent}>
        <Text style={[styles.cardTitle, dark && styles.darkTitle]}>{title}</Text>
        <Text style={[styles.cardCopy, dark && styles.darkMuted]}>{copy}</Text>
      </View>
    </View>
  );
}

function MiniMetric({ value, label, dark = false }: { value: string; label: string; dark?: boolean }) {
  return (
    <View style={[styles.miniMetric, dark && styles.miniMetricDark]}>
      <Text style={[styles.metricValue, dark && styles.darkTitle]}>{value}</Text>
      <Text style={[styles.metricLabel, dark && styles.darkMuted]}>{label}</Text>
    </View>
  );
}

function Tag({ label, dark = false }: { label: string; dark?: boolean }) {
  return (
    <View style={[styles.tag, dark && styles.tagDark]}>
      <Text style={[styles.tagText, dark && styles.tagTextDark]}>{label}</Text>
    </View>
  );
}

function SmallButton({ label, active = false, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.smallButton, active && styles.smallButtonActive]}>
      <Text style={styles.smallButtonText}>{label}</Text>
    </Pressable>
  );
}

function BottomTabs({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  const tabs: Tab[] = ["home", "daily", "account"];
  return (
    <View style={styles.bottomTabs}>
      {tabs.map((item) => {
        const active = tab === item || (!tabs.includes(tab) && item === "account");
        return (
        <Pressable key={item} onPress={() => onChange(item)} style={[styles.tabButton, active && styles.tabButtonActive]}>
          <Text style={[styles.tabText, active && styles.tabTextActive]}>{item[0].toUpperCase() + item.slice(1)}</Text>
        </Pressable>
        );
      })}
    </View>
  );
}

function AvatarFigure({ small = false }: { small?: boolean }) {
  const scale = small ? 0.56 : 1;
  return (
    <View style={[styles.avatarFigure, { transform: [{ scale }] }]}>
      <View style={styles.avatarHead} />
      <View style={styles.avatarTorso} />
      <View style={[styles.avatarLimb, styles.avatarArmLeft]} />
      <View style={[styles.avatarLimb, styles.avatarArmRight]} />
      <View style={[styles.avatarLimb, styles.avatarLegLeft]} />
      <View style={[styles.avatarLimb, styles.avatarLegRight]} />
    </View>
  );
}

function Silhouette({ wide }: { wide: number }) {
  return (
    <View style={styles.silhouette}>
      <View style={styles.silhouetteHead} />
      <View style={[styles.silhouetteBody, { width: wide, marginLeft: -wide / 2 }]} />
    </View>
  );
}

function PoseSkeleton() {
  return (
    <View pointerEvents="none" style={styles.poseLayer}>
      <View style={[styles.joint, { left: 183, top: 26 }]} />
      <View style={[styles.poseLine, { left: 188, top: 64, height: 150 }]} />
      <View style={[styles.poseLine, styles.poseArmLeft]} />
      <View style={[styles.poseLine, styles.poseArmRight]} />
      <View style={[styles.poseLine, styles.poseLegLeft]} />
      <View style={[styles.poseLine, styles.poseLegRight]} />
      {[{ left: 109, top: 132 }, { left: 258, top: 132 }, { left: 183, top: 213 }, { left: 145, top: 334 }, { left: 225, top: 334 }].map((pos, index) => (
        <View key={index} style={[styles.joint, pos]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.deep
  },
  centerScreen: {
    justifyContent: "center"
  },
  expoGoWarning: {
    position: "absolute",
    zIndex: 30,
    top: Platform.OS === "ios" ? 48 : 22,
    left: 14,
    right: 14,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: "#2b1608",
    borderWidth: 1,
    borderColor: "rgba(255,180,90,0.42)"
  },
  expoGoWarningText: {
    color: "#ffe0b3",
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 16
  },
  syncStatusBanner: {
    position: "absolute",
    zIndex: 28,
    left: 18,
    right: 18,
    bottom: 92,
    borderRadius: 15,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: "rgba(11, 29, 39, 0.92)",
    borderWidth: 1,
    borderColor: "rgba(92, 240, 199, 0.28)"
  },
  syncStatusText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "800"
  },
  authScroll: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: Platform.OS === "web" ? 32 : 56,
    paddingBottom: 32
  },
  authPanel: {
    gap: 12,
    marginTop: 22,
    padding: 18,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)"
  },
  authLabel: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 12,
    fontWeight: "900",
    textTransform: "uppercase"
  },
  authInput: {
    minHeight: 52,
    borderRadius: 16,
    paddingHorizontal: 14,
    color: COLORS.white,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    fontSize: 15,
    fontWeight: "800"
  },
  authError: {
    color: "#ffb4a8",
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "800"
  },
  authSubmit: {
    minHeight: 54,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint
  },
  authSubmitText: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: "900"
  },
  authSwitch: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center"
  },
  authSwitchText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800"
  },
  screen: {
    flex: 1,
    paddingHorizontal: 22,
    paddingTop: 56
  },
  darkScreen: {
    backgroundColor: COLORS.deep
  },
  welcomeScroll: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: Platform.OS === "web" ? 32 : 56,
    paddingBottom: 32
  },
  lightScreen: {
    backgroundColor: COLORS.surface
  },
  tabContent: {
    paddingBottom: 108
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 28
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint
  },
  brandText: {
    color: COLORS.ink,
    fontWeight: "900"
  },
  profilePill: {
    minWidth: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(9, 17, 20, 0.06)"
  },
  profilePillDark: {
    backgroundColor: "rgba(255, 255, 255, 0.12)"
  },
  profileText: {
    color: COLORS.ink,
    fontWeight: "900"
  },
  profileTextDark: {
    color: COLORS.white
  },
  heroTitle: {
    color: COLORS.white,
    fontSize: 42,
    lineHeight: 44,
    fontWeight: "900",
    letterSpacing: 0,
    marginTop: 18
  },
  welcomeHeroTitle: {
    fontSize: Platform.OS === "web" ? 34 : 42,
    lineHeight: Platform.OS === "web" ? 38 : 44
  },
  heroCopy: {
    color: "#B9C7CC",
    fontSize: 16,
    lineHeight: 24,
    marginTop: 18
  },
  avatarCard: {
    height: 260,
    borderRadius: 28,
    backgroundColor: "#152327",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    marginTop: 28,
    marginBottom: 22,
    overflow: "hidden",
    alignItems: "center"
  },
  welcomeAvatarCard: {
    height: Platform.OS === "web" ? 210 : 260,
    marginTop: Platform.OS === "web" ? 20 : 28,
    marginBottom: Platform.OS === "web" ? 14 : 22
  },
  metricRibbon: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    flexDirection: "row",
    gap: 8
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20
  },
  stepLabel: {
    color: COLORS.muted,
    fontWeight: "800"
  },
  progressRail: {
    height: 8,
    borderRadius: 99,
    backgroundColor: "#DDE7EB",
    overflow: "hidden",
    marginBottom: 22
  },
  progressFill: {
    height: 8,
    borderRadius: 99,
    backgroundColor: COLORS.teal
  },
  questionTitle: {
    color: COLORS.ink,
    fontSize: 32,
    lineHeight: 35,
    fontWeight: "900",
    letterSpacing: 0
  },
  questionCopy: {
    color: COLORS.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 10,
    marginBottom: 18
  },
  onboardingScroll: {
    paddingBottom: 20
  },
  chipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 16
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 99,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line
  },
  chipActive: {
    backgroundColor: COLORS.ink2,
    borderColor: COLORS.mint
  },
  chipText: {
    color: COLORS.ink,
    fontWeight: "800"
  },
  chipTextActive: {
    color: COLORS.white
  },
  choiceGrid: {
    gap: 10,
    marginBottom: 16
  },
  choiceCard: {
    minHeight: 58,
    borderRadius: 20,
    padding: 14,
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line
  },
  choiceCardActive: {
    backgroundColor: COLORS.ink2,
    borderColor: COLORS.teal
  },
  choiceText: {
    color: COLORS.ink,
    fontWeight: "900",
    fontSize: 15,
    lineHeight: 20
  },
  choiceTextActive: {
    color: COLORS.white
  },
  genderGrid: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 16
  },
  genderCard: {
    flex: 1,
    minHeight: 218,
    borderRadius: 24,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line
  },
  scaleCard: {
    borderRadius: 24,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginBottom: 16
  },
  scaleValue: {
    color: COLORS.ink,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: "900",
    marginBottom: 14
  },
  scaleRoller: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12
  },
  scaleTick: {
    flex: 1,
    minHeight: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EEF5F2"
  },
  scaleTickActive: {
    backgroundColor: COLORS.ink2
  },
  scaleTickText: {
    color: COLORS.muted,
    fontWeight: "900"
  },
  scaleTickTextActive: {
    color: COLORS.white,
    fontSize: 18
  },
  scaleActions: {
    flexDirection: "row",
    gap: 10
  },
  unitToggle: {
    width: 160,
    minHeight: 42,
    borderRadius: 99,
    padding: 4,
    flexDirection: "row",
    gap: 4,
    backgroundColor: "#DDE7E3",
    marginBottom: 14
  },
  unitButton: {
    flex: 1,
    borderRadius: 99,
    alignItems: "center",
    justifyContent: "center"
  },
  unitButtonActive: {
    backgroundColor: COLORS.white
  },
  unitButtonText: {
    color: COLORS.ink,
    fontWeight: "900"
  },
  twoColumn: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 4
  },
  field: {
    width: "48%",
    minHeight: 66,
    borderRadius: 20,
    padding: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line
  },
  fieldLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "900",
    marginBottom: 8
  },
  fieldInput: {
    color: COLORS.ink,
    fontSize: 19,
    fontWeight: "900",
    padding: 0
  },
  selectorText: {
    color: COLORS.ink,
    fontSize: 17,
    fontWeight: "900"
  },
  bodyGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 16
  },
  bodyCard: {
    width: "48%",
    minHeight: 128,
    borderRadius: 22,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: "center",
    justifyContent: "center"
  },
  selectedCard: {
    borderColor: COLORS.teal,
    borderWidth: 2
  },
  bodyName: {
    color: COLORS.ink,
    fontWeight: "900",
    marginTop: 8
  },
  bmiCard: {
    borderRadius: 24,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginBottom: 16
  },
  bmiValue: {
    color: COLORS.ink,
    fontSize: 42,
    lineHeight: 48,
    fontWeight: "900"
  },
  timelineCard: {
    borderRadius: 24,
    padding: 18,
    backgroundColor: COLORS.mint,
    marginBottom: 16
  },
  timelineValue: {
    color: COLORS.ink,
    fontSize: 40,
    lineHeight: 44,
    fontWeight: "900",
    marginBottom: 8
  },
  primaryButton: {
    minHeight: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint,
    marginTop: 14
  },
  compactButton: {
    flex: 1,
    marginTop: 0
  },
  primaryButtonText: {
    color: "#06100F",
    fontWeight: "900",
    fontSize: 15
  },
  ghostButton: {
    minHeight: 44,
    minWidth: 84,
    paddingHorizontal: 14,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(9,17,20,0.06)",
    borderWidth: 1,
    borderColor: COLORS.line
  },
  ghostButtonDark: {
    flex: 1,
    backgroundColor: "rgba(255,255,255,0.10)",
    borderColor: "rgba(255,255,255,0.14)"
  },
  ghostButtonText: {
    color: COLORS.ink,
    fontWeight: "900"
  },
  ghostButtonTextDark: {
    color: COLORS.white
  },
  kicker: {
    color: COLORS.muted,
    fontWeight: "900",
    marginBottom: 8
  },
  homeTitle: {
    color: COLORS.ink,
    fontSize: 32,
    lineHeight: 35,
    fontWeight: "900",
    letterSpacing: 0,
    marginBottom: 18
  },
  darkTitle: {
    color: COLORS.white
  },
  darkMuted: {
    color: "#B9C7CC"
  },
  readinessCard: {
    minHeight: 158,
    borderRadius: 28,
    padding: 20,
    backgroundColor: COLORS.teal,
    marginBottom: 20
  },
  readinessLabel: {
    color: COLORS.white,
    fontWeight: "900"
  },
  readinessScore: {
    color: COLORS.white,
    fontSize: 52,
    lineHeight: 58,
    fontWeight: "900"
  },
  readinessCopy: {
    color: COLORS.white,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 8
  },
  dashboardCard: {
    minHeight: 374,
    borderRadius: 28,
    padding: 18,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginBottom: 18,
    shadowColor: "#143037",
    shadowOpacity: 0.10,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 12 },
    elevation: 4
  },
  dashboardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    alignItems: "center",
    marginBottom: 14
  },
  dashboardEyebrow: {
    color: COLORS.teal,
    fontSize: 12,
    fontWeight: "900",
    textTransform: "uppercase"
  },
  dashboardTitle: {
    color: COLORS.ink,
    fontSize: 23,
    lineHeight: 28,
    fontWeight: "900",
    marginTop: 4
  },
  progressRingOuter: {
    width: 98,
    height: 98,
    borderRadius: 49,
    backgroundColor: COLORS.mint,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 8,
    borderColor: "#E9F7D9"
  },
  progressRingInner: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center"
  },
  progressRingValue: {
    color: COLORS.ink,
    fontSize: 18,
    fontWeight: "900"
  },
  progressRingLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: "900",
    textAlign: "center"
  },
  dashboardMetricGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 14
  },
  dashboardMetric: {
    width: "48%",
    minHeight: 76,
    borderRadius: 18,
    padding: 12,
    backgroundColor: "#F3F7F5",
    borderWidth: 1,
    borderColor: COLORS.line
  },
  metricDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    marginBottom: 8
  },
  metricToneMint: {
    backgroundColor: COLORS.mint
  },
  metricToneAmber: {
    backgroundColor: COLORS.amber
  },
  metricToneTeal: {
    backgroundColor: COLORS.teal
  },
  metricToneBlue: {
    backgroundColor: COLORS.blue
  },
  dashboardMetricValue: {
    color: COLORS.ink,
    fontSize: 24,
    lineHeight: 28,
    fontWeight: "900"
  },
  dashboardMetricLabel: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: "800",
    marginTop: 2
  },
  weekStrip: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 14
  },
  weekPill: {
    flex: 1,
    minHeight: 52,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EDF3F1"
  },
  weekPillDone: {
    backgroundColor: COLORS.teal
  },
  weekPillToday: {
    backgroundColor: COLORS.mint
  },
  weekPillMissed: {
    backgroundColor: "#FFE8EC"
  },
  weekPillLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "900"
  },
  weekPillLabelActive: {
    color: COLORS.ink
  },
  weekPillMark: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: "900",
    marginTop: 3
  },
  compactFocusGrid: {
    flexDirection: "row",
    gap: 10
  },
  workoutFocusCard: {
    flex: 1,
    minHeight: 112,
    borderRadius: 18,
    padding: 12,
    backgroundColor: "#F8FBF8",
    borderWidth: 1,
    borderColor: COLORS.line
  },
  workoutFocusValue: {
    color: COLORS.ink,
    fontSize: 17,
    lineHeight: 21,
    fontWeight: "900"
  },
  goalRow: {
    marginTop: 14
  },
  goalBarShell: {
    height: 10,
    borderRadius: 99,
    overflow: "hidden",
    backgroundColor: "#E2ECE8"
  },
  goalBarFill: {
    height: 10,
    borderRadius: 99,
    backgroundColor: COLORS.teal
  },
  goalText: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: "900",
    marginTop: 7
  },
  expandButton: {
    minHeight: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.ink2,
    marginTop: 14
  },
  expandButtonText: {
    color: COLORS.white,
    fontWeight: "900"
  },
  expandedDashboard: {
    marginBottom: 16
  },
  analyticsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  analyticsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 12
  },
  analyticsCard: {
    width: "48%",
    minHeight: 132,
    borderRadius: 22,
    padding: 14,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line
  },
  analyticsValue: {
    color: COLORS.ink,
    fontSize: 30,
    lineHeight: 34,
    fontWeight: "900",
    marginBottom: 4
  },
  chartCard: {
    borderRadius: 24,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginBottom: 12
  },
  barChart: {
    minHeight: 142,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    marginTop: 14
  },
  barColumn: {
    flex: 1,
    alignItems: "center"
  },
  barTrack: {
    height: 92,
    width: "100%",
    borderRadius: 12,
    justifyContent: "flex-end",
    backgroundColor: "#ECF3F1",
    overflow: "hidden"
  },
  barFill: {
    width: "100%",
    borderRadius: 12
  },
  barValue: {
    color: COLORS.ink,
    fontSize: 9,
    fontWeight: "900",
    marginTop: 7
  },
  barLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "900",
    marginTop: 2
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 12
  },
  breakdownLabel: {
    width: 86,
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: "900"
  },
  breakdownTrack: {
    flex: 1,
    height: 10,
    borderRadius: 99,
    overflow: "hidden",
    backgroundColor: "#E9F1EE"
  },
  breakdownFill: {
    height: 10,
    borderRadius: 99,
    backgroundColor: COLORS.mint
  },
  breakdownValue: {
    width: 24,
    textAlign: "right",
    color: COLORS.muted,
    fontWeight: "900"
  },
  narrativeCard: {
    borderRadius: 24,
    padding: 16,
    backgroundColor: "#EAF8F1",
    borderWidth: 1,
    borderColor: "rgba(43,212,167,0.25)",
    marginBottom: 12
  },
  sessionDetail: {
    gap: 10,
    borderRadius: 18,
    padding: 12,
    backgroundColor: "#F6FAF8",
    borderWidth: 1,
    borderColor: COLORS.line,
    marginTop: 12
  },
  sessionDetailMetrics: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  streakHero: {
    minHeight: 168,
    borderRadius: 30,
    padding: 18,
    backgroundColor: COLORS.ink2,
    overflow: "hidden",
    marginBottom: 16,
    flexDirection: "row",
    alignItems: "center"
  },
  flameGlow: {
    position: "absolute",
    width: 126,
    height: 126,
    borderRadius: 63,
    left: 8,
    top: 20,
    backgroundColor: "rgba(255,184,77,0.28)"
  },
  flameOuter: {
    width: 86,
    height: 106,
    borderTopLeftRadius: 54,
    borderTopRightRadius: 54,
    borderBottomLeftRadius: 46,
    borderBottomRightRadius: 12,
    backgroundColor: COLORS.amber,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 16,
    marginRight: 18
  },
  flameInner: {
    width: 34,
    height: 48,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 8,
    backgroundColor: COLORS.mint
  },
  streakTextBlock: {
    flex: 1
  },
  streakTitle: {
    color: COLORS.white,
    fontSize: 30,
    lineHeight: 34,
    fontWeight: "900"
  },
  streakCopy: {
    color: "#B9C7CC",
    fontSize: 14,
    fontWeight: "800",
    marginTop: 8
  },
  streakBadge: {
    position: "absolute",
    right: 14,
    top: 14,
    minHeight: 28,
    borderRadius: 99,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(184,244,118,0.16)"
  },
  streakBadgeText: {
    color: COLORS.mint,
    fontSize: 10,
    fontWeight: "900"
  },
  weekDashboardCard: {
    borderRadius: 28,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginBottom: 16
  },
  weekCardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    alignItems: "center"
  },
  weekRange: {
    color: COLORS.ink,
    fontSize: 22,
    fontWeight: "900",
    marginTop: 4
  },
  timePill: {
    minHeight: 38,
    borderRadius: 99,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.ink2
  },
  timePillText: {
    color: COLORS.white,
    fontWeight: "900",
    fontSize: 12
  },
  weekTodayLine: {
    color: COLORS.muted,
    fontWeight: "900",
    marginTop: 8,
    marginBottom: 14
  },
  dailyWeekGrid: {
    flexDirection: "row",
    gap: 6
  },
  dailyDay: {
    flex: 1,
    minHeight: 66,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EDF3F1",
    borderWidth: 1,
    borderColor: "transparent"
  },
  dailyDayDone: {
    backgroundColor: COLORS.teal
  },
  dailyDayToday: {
    backgroundColor: COLORS.mint
  },
  dailyDayMissed: {
    backgroundColor: "#FFE7EA"
  },
  dailyDaySelected: {
    borderColor: COLORS.ink,
    borderWidth: 2
  },
  dailyDayLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "900"
  },
  dailyDayLabelActive: {
    color: COLORS.ink
  },
  dailyDayNumber: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: "900",
    marginTop: 3
  },
  weekLegend: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 14
  },
  legendDotRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 5
  },
  legendText: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: "900"
  },
  todaySummary: {
    marginBottom: 16
  },
  todayWorkoutCard: {
    borderRadius: 24,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginBottom: 10
  },
  todayWorkoutName: {
    color: COLORS.ink,
    fontSize: 30,
    lineHeight: 34,
    fontWeight: "900"
  },
  todayMetricGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  summaryTile: {
    width: "48%",
    minHeight: 78,
    borderRadius: 18,
    padding: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line
  },
  summaryTileValue: {
    color: COLORS.ink,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: "900"
  },
  weightCard: {
    borderRadius: 24,
    padding: 16,
    backgroundColor: "#101D22",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    marginBottom: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  weightInput: {
    minWidth: 86,
    color: COLORS.white,
    fontSize: 26,
    fontWeight: "900",
    padding: 0
  },
  weightValue: {
    color: COLORS.white,
    fontSize: 28,
    fontWeight: "900"
  },
  weightButton: {
    minHeight: 42,
    borderRadius: 16,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint
  },
  weightButtonText: {
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: "900"
  },
  addActivityCard: {
    borderRadius: 26,
    padding: 16,
    backgroundColor: "#EAF8F1",
    borderWidth: 1,
    borderColor: "rgba(43,212,167,0.22)"
  },
  activityFlowCard: {
    borderRadius: 28,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line
  },
  activityFlowHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12
  },
  dateChoiceGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14
  },
  dateChoice: {
    minHeight: 38,
    borderRadius: 99,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EFF5F2",
    borderWidth: 1,
    borderColor: COLORS.line
  },
  dateChoiceActive: {
    backgroundColor: COLORS.ink2,
    borderColor: COLORS.mint
  },
  dateChoiceLabel: {
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: "900"
  },
  dateChoiceLabelActive: {
    color: COLORS.white
  },
  activityOptionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14
  },
  activityOption: {
    minHeight: 36,
    borderRadius: 99,
    paddingHorizontal: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F2F6F4",
    borderWidth: 1,
    borderColor: COLORS.line
  },
  activityOptionActive: {
    backgroundColor: COLORS.teal,
    borderColor: COLORS.ink
  },
  activityOptionText: {
    color: COLORS.ink,
    fontSize: 11,
    fontWeight: "900"
  },
  activityOptionTextActive: {
    color: COLORS.ink
  },
  activityInputGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  activityInputCard: {
    width: "48%",
    minHeight: 74,
    borderRadius: 18,
    padding: 12,
    backgroundColor: "#F7FAF8",
    borderWidth: 1,
    borderColor: COLORS.line
  },
  inputInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  activityTextInput: {
    flex: 1,
    color: COLORS.ink,
    fontSize: 17,
    fontWeight: "900",
    padding: 0
  },
  inputSuffix: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "900"
  },
  accountHero: {
    borderRadius: 28,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    flexDirection: "row",
    gap: 14,
    marginBottom: 14
  },
  accountAvatar: {
    width: 62,
    height: 62,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint
  },
  accountAvatarText: {
    color: COLORS.ink,
    fontSize: 20,
    fontWeight: "900"
  },
  accountHeroText: {
    flex: 1
  },
  accountStatGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 12
  },
  accountActionGrid: {
    gap: 10
  },
  accountAction: {
    borderRadius: 22,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line
  },
  sectionTitle: {
    color: COLORS.ink,
    fontSize: 19,
    fontWeight: "900",
    marginTop: 4,
    marginBottom: 12
  },
  phaseRow: {
    minHeight: 72,
    borderRadius: 20,
    padding: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10
  },
  phaseBadge: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint,
    marginRight: 12
  },
  phaseCode: {
    color: COLORS.ink,
    fontWeight: "900",
    fontSize: 12
  },
  phaseText: {
    flex: 1
  },
  phaseTime: {
    color: COLORS.ink,
    fontWeight: "900",
    fontSize: 16
  },
  cardTitle: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: "900"
  },
  cardCopy: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4
  },
  planCard: {
    borderRadius: 24,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginBottom: 12
  },
  planRange: {
    color: COLORS.teal,
    fontWeight: "900",
    marginBottom: 6
  },
  searchBox: {
    minHeight: 46,
    borderRadius: 18,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    justifyContent: "center",
    paddingHorizontal: 14,
    marginBottom: 12
  },
  searchText: {
    color: COLORS.muted,
    fontWeight: "800"
  },
  exerciseCard: {
    flexDirection: "row",
    gap: 12,
    borderRadius: 24,
    padding: 14,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginBottom: 12
  },
  exerciseArt: {
    width: 76,
    borderRadius: 20,
    backgroundColor: "#E9F2EF",
    alignItems: "center",
    justifyContent: "center"
  },
  exerciseText: {
    flex: 1
  },
  tagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 10
  },
  tag: {
    minHeight: 28,
    paddingHorizontal: 9,
    borderRadius: 99,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(9,17,20,0.06)"
  },
  tagDark: {
    backgroundColor: "rgba(0,0,0,0.34)"
  },
  tagText: {
    color: COLORS.muted,
    fontWeight: "900",
    fontSize: 11
  },
  tagTextDark: {
    color: COLORS.white
  },
  cardActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10
  },
  smallButton: {
    minHeight: 32,
    borderRadius: 12,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EFF4F2"
  },
  smallButtonActive: {
    backgroundColor: COLORS.mint
  },
  smallButtonText: {
    color: COLORS.ink,
    fontWeight: "900",
    fontSize: 12
  },
  liveScreen: {
    flex: 1,
    backgroundColor: COLORS.deep,
    overflow: "hidden"
  },
  cameraFallback: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 46,
    backgroundColor: "#17242A"
  },
  cameraText: {
    color: COLORS.white,
    fontSize: 24,
    fontWeight: "900",
    textAlign: "center"
  },
  cameraSubtext: {
    color: "#B9C7CC",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 8
  },
  cameraPermissionButton: {
    minHeight: 48,
    borderRadius: 18,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
    backgroundColor: COLORS.mint
  },
  cameraPermissionText: {
    color: COLORS.ink,
    fontWeight: "900"
  },
  cameraShade: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(8,17,21,0.42)"
  },
  bodyTracker: {
    position: "absolute",
    top: "20%",
    left: "23%",
    right: "23%",
    height: "43%",
    alignItems: "center"
  },
  trackerAura: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.20)",
    backgroundColor: "rgba(184,244,118,0.08)"
  },
  trackerAuraLocked: {
    borderColor: "rgba(184,244,118,0.52)",
    backgroundColor: "rgba(43,212,167,0.13)"
  },
  bodySilhouette: {
    position: "absolute",
    top: "8%",
    bottom: "8%",
    left: "26%",
    right: "26%",
    borderRadius: 90,
    backgroundColor: "rgba(255,255,255,0.12)"
  },
  scanLine: {
    position: "absolute",
    top: 12,
    left: 14,
    right: 14,
    height: 2,
    borderRadius: 99,
    backgroundColor: COLORS.mint
  },
  trackerPoint: {
    position: "absolute",
    width: 11,
    height: 11,
    marginLeft: -5,
    marginTop: -5,
    borderRadius: 99,
    backgroundColor: COLORS.mint,
    borderWidth: 2,
    borderColor: "rgba(6,16,15,0.48)"
  },
  trackerPointWarning: {
    backgroundColor: COLORS.amber
  },
  trackerLabel: {
    position: "absolute",
    bottom: -34,
    minHeight: 28,
    borderRadius: 999,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint
  },
  trackerLabelText: {
    color: COLORS.ink,
    fontSize: 11,
    fontWeight: "900"
  },
  liveTopBar: {
    position: "absolute",
    top: 56,
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10
  },
  liveStopButton: {
    minHeight: 42,
    borderRadius: 999,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.42)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)"
  },
  liveStopText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "900"
  },
  liveTopKicker: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 10,
    fontWeight: "900",
    textTransform: "uppercase"
  },
  liveTopTitle: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 2
  },
  liveModelStrip: {
    position: "absolute",
    top: 112,
    left: 16,
    right: 152,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6
  },
  liveModelPill: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 10,
    fontWeight: "900",
    paddingVertical: 7,
    paddingHorizontal: 9,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: "rgba(0,0,0,0.34)"
  },
  liveAvatarPanel: {
    position: "absolute",
    top: 104,
    right: 14,
    width: 130,
    minHeight: 186,
    borderRadius: 24,
    padding: 9,
    alignItems: "center",
    backgroundColor: "rgba(5,9,11,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)"
  },
  coachSpeakingPill: {
    color: COLORS.ink,
    fontSize: 9,
    fontWeight: "900",
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: COLORS.mint,
    marginBottom: 7
  },
  livePortrait: {
    width: "100%",
    height: 116,
    borderRadius: 20,
    overflow: "hidden",
    alignItems: "center",
    backgroundColor: "#4B899C"
  },
  livePortraitFemale: {
    backgroundColor: "#6FB1B6"
  },
  coachHair: {
    position: "absolute",
    top: 14,
    width: 58,
    height: 34,
    borderRadius: 28,
    backgroundColor: "#17242A",
    zIndex: 1
  },
  coachHairFemale: {
    top: 12,
    width: 70,
    height: 62,
    borderRadius: 35
  },
  coachFace: {
    position: "absolute",
    top: 24,
    width: 44,
    height: 50,
    borderRadius: 22,
    backgroundColor: "#E8B08E",
    zIndex: 2
  },
  coachEye: {
    position: "absolute",
    top: 20,
    width: 4,
    height: 4,
    borderRadius: 99,
    backgroundColor: "#15272C"
  },
  coachEyeLeft: {
    left: 12
  },
  coachEyeRight: {
    right: 12
  },
  coachMouth: {
    position: "absolute",
    left: 14,
    bottom: 10,
    width: 16,
    height: 7,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    backgroundColor: "#6E2C2E"
  },
  coachNeck: {
    position: "absolute",
    top: 68,
    width: 18,
    height: 22,
    borderRadius: 8,
    backgroundColor: "#C98B6A"
  },
  coachShirt: {
    position: "absolute",
    top: 84,
    width: 78,
    height: 58,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    backgroundColor: COLORS.teal
  },
  coachGesture: {
    position: "absolute",
    top: 83,
    width: 13,
    height: 46,
    borderRadius: 99,
    backgroundColor: "#D39A78",
    zIndex: 3
  },
  coachGestureLeft: {
    left: 18
  },
  coachGestureRight: {
    right: 18
  },
  liveAvatarName: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "900",
    marginTop: 8
  },
  liveAvatarMode: {
    color: "rgba(255,255,255,0.66)",
    fontSize: 10,
    fontWeight: "800",
    marginTop: 2
  },
  visibilityPanel: {
    position: "absolute",
    top: 304,
    left: 16,
    right: 16,
    borderRadius: 24,
    padding: 14,
    backgroundColor: "rgba(5,9,11,0.66)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)"
  },
  visibilityCopy: {
    marginBottom: 12
  },
  livePanelKicker: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 10,
    fontWeight: "900",
    textTransform: "uppercase"
  },
  visibilityTitle: {
    color: COLORS.white,
    fontSize: 18,
    lineHeight: 21,
    fontWeight: "900",
    marginTop: 3
  },
  visibilityText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4
  },
  visibilityChecks: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7
  },
  visibilityBadge: {
    minHeight: 28,
    borderRadius: 999,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.10)"
  },
  visibilityDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
    backgroundColor: COLORS.amber
  },
  visibilityDotReady: {
    backgroundColor: COLORS.mint
  },
  visibilityBadgeText: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 10,
    fontWeight: "900"
  },
  voiceCoachCard: {
    position: "absolute",
    top: 444,
    left: 16,
    right: 16,
    minHeight: 112,
    borderRadius: 24,
    padding: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(5,9,11,0.66)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)"
  },
  voiceBarsBubble: {
    width: 44,
    height: 44,
    borderRadius: 22,
    padding: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: COLORS.mint
  },
  voiceBar: {
    flex: 1,
    height: 22,
    borderRadius: 99,
    backgroundColor: COLORS.ink
  },
  voiceCoachCopy: {
    flex: 1
  },
  voiceCoachText: {
    color: "#D9E4E6",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
    marginTop: 3
  },
  voiceControlRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 9
  },
  voiceControlPill: {
    minHeight: 24,
    borderRadius: 999,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)"
  },
  voiceControlPillActive: {
    backgroundColor: COLORS.mint,
    borderColor: COLORS.mint
  },
  voiceControlText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 9,
    fontWeight: "900"
  },
  voiceControlTextActive: {
    color: COLORS.ink
  },
  voiceStatusText: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 9,
    fontWeight: "800",
    marginTop: 6
  },
  liveRepDashboard: {
    position: "absolute",
    top: 572,
    left: 16,
    right: 16,
    borderRadius: 22,
    padding: 8,
    flexDirection: "row",
    gap: 8,
    backgroundColor: "rgba(5,9,11,0.66)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)"
  },
  liveMetricBlock: {
    flex: 1,
    minHeight: 76,
    borderRadius: 17,
    padding: 10,
    backgroundColor: "rgba(255,255,255,0.10)"
  },
  liveMetricValue: {
    color: COLORS.white,
    fontSize: 21,
    lineHeight: 24,
    fontWeight: "900"
  },
  liveMetricLabel: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 10,
    fontWeight: "900",
    marginTop: 4
  },
  liveMetricDetail: {
    color: COLORS.mint,
    fontSize: 9,
    fontWeight: "900",
    marginTop: 3
  },
  liveExerciseCard: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 94,
    borderRadius: 26,
    padding: 14,
    backgroundColor: "rgba(5,9,11,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)"
  },
  exerciseProgressHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  cueTitle: {
    color: COLORS.white,
    fontSize: 24,
    fontWeight: "900"
  },
  timerBubble: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint
  },
  timerBubbleText: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: "900"
  },
  liveProgressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.12)",
    marginTop: 12,
    overflow: "hidden"
  },
  liveProgressFill: {
    height: 8,
    borderRadius: 999,
    backgroundColor: COLORS.teal
  },
  liveRules: {
    flexDirection: "row",
    gap: 6,
    marginTop: 10
  },
  liveRulePill: {
    flexShrink: 1,
    color: "rgba(255,255,255,0.78)",
    fontSize: 10,
    fontWeight: "900",
    paddingVertical: 7,
    paddingHorizontal: 9,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.10)"
  },
  liveCoachActions: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 18,
    flexDirection: "row",
    gap: 9
  },
  livePrimaryAction: {
    flex: 1.25,
    minHeight: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.mint
  },
  liveDisabledAction: {
    opacity: 0.48
  },
  livePrimaryActionText: {
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: "900"
  },
  liveSecondaryAction: {
    flex: 0.78,
    minHeight: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)"
  },
  liveDangerAction: {
    backgroundColor: "rgba(217,67,95,0.92)"
  },
  liveSecondaryActionText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "900"
  },
  miniMetric: {
    flex: 1,
    borderRadius: 16,
    padding: 10,
    backgroundColor: "rgba(9,17,20,0.06)",
    borderWidth: 1,
    borderColor: COLORS.line
  },
  miniMetricDark: {
    backgroundColor: "rgba(255,255,255,0.10)",
    borderColor: "rgba(255,255,255,0.12)"
  },
  metricValue: {
    color: COLORS.ink,
    fontWeight: "900",
    fontSize: 18
  },
  metricLabel: {
    color: COLORS.muted,
    fontWeight: "800",
    fontSize: 10,
    marginTop: 2
  },
  insightCard: {
    flexDirection: "row",
    gap: 12,
    borderRadius: 24,
    padding: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.line,
    marginTop: 14
  },
  insightCardDark: {
    backgroundColor: "rgba(255,255,255,0.10)",
    borderColor: "rgba(255,255,255,0.14)"
  },
  insightDot: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: COLORS.teal
  },
  insightContent: {
    flex: 1
  },
  scoreRing: {
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: COLORS.mint,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 18
  },
  scoreInner: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center"
  },
  scoreRingText: {
    color: COLORS.ink,
    fontSize: 42,
    fontWeight: "900"
  },
  bottomTabs: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 14,
    minHeight: 68,
    borderRadius: 24,
    backgroundColor: "rgba(8,17,21,0.94)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    flexDirection: "row",
    padding: 8,
    gap: 4
  },
  tabButton: {
    flex: 1,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center"
  },
  tabButtonActive: {
    backgroundColor: COLORS.mint
  },
  tabText: {
    color: "#9FB0B7",
    fontSize: 11,
    fontWeight: "900"
  },
  tabTextActive: {
    color: COLORS.ink
  },
  avatarFigure: {
    position: "absolute",
    top: 26,
    width: 130,
    height: 186,
    alignSelf: "center"
  },
  avatarHead: {
    position: "absolute",
    left: 50,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.mint
  },
  avatarTorso: {
    position: "absolute",
    left: 60,
    top: 36,
    width: 11,
    height: 78,
    borderRadius: 99,
    backgroundColor: COLORS.mint
  },
  avatarLimb: {
    position: "absolute",
    width: 11,
    height: 74,
    borderRadius: 99,
    backgroundColor: COLORS.mint
  },
  avatarArmLeft: {
    left: 54,
    top: 48,
    transform: [{ rotate: "48deg" }]
  },
  avatarArmRight: {
    left: 66,
    top: 48,
    transform: [{ rotate: "-48deg" }]
  },
  avatarLegLeft: {
    left: 58,
    top: 108,
    transform: [{ rotate: "24deg" }]
  },
  avatarLegRight: {
    left: 64,
    top: 108,
    transform: [{ rotate: "-24deg" }]
  },
  silhouette: {
    width: 64,
    height: 78,
    alignItems: "center"
  },
  silhouetteHead: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.ink2
  },
  silhouetteBody: {
    position: "absolute",
    left: "50%",
    top: 30,
    height: 46,
    borderRadius: 22,
    backgroundColor: COLORS.teal
  },
  poseLayer: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 100,
    height: 380
  },
  joint: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.mint
  },
  poseLine: {
    position: "absolute",
    width: 6,
    borderRadius: 99,
    backgroundColor: COLORS.mint
  },
  poseArmLeft: {
    left: 150,
    top: 82,
    height: 105,
    transform: [{ rotate: "50deg" }]
  },
  poseArmRight: {
    left: 238,
    top: 82,
    height: 105,
    transform: [{ rotate: "-50deg" }]
  },
  poseLegLeft: {
    left: 168,
    top: 212,
    height: 130,
    transform: [{ rotate: "22deg" }]
  },
  poseLegRight: {
    left: 218,
    top: 212,
    height: 130,
    transform: [{ rotate: "-22deg" }]
  }
});
