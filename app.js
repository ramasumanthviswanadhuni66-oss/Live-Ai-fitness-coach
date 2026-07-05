const app = document.querySelector("#app");
const LOCAL_ACCOUNT_KEY = "aiFitnessCoach.localAccount";
const LOCAL_LOGOUT_KEY = "aiFitnessCoach.loggedOut";
const LIVE_SESSION_KEY = "aiFitnessCoach.liveSession";
const USER_STORE_KEY = "aiFitnessCoach.users.v2";
const ACTIVE_USER_KEY = "aiFitnessCoach.activeUser.v2";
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
const DISTANCE_ACTIVITIES = new Set(["Running", "Walking", "Cycling", "Swimming", "Jogging", "Hiking", "Rowing", "Skating", "Skiing", "Skateboarding", "Surfing", "Triathlon", "Water Skiing", "Elliptical Trainer"]);
const PACE_ACTIVITIES = new Set(["Running", "Walking", "Jogging", "Cycling", "Swimming", "Rowing"]);
const STEP_ACTIVITIES = new Set(["Walking", "Hiking", "Jogging"]);
const EFFORT_ACTIVITIES = new Set(["Football", "Basketball", "Boxing", "Cricket", "Dodgeball", "Floorball", "Handball", "Hockey", "Ice Hockey", "Rugby", "Tennis", "Volleyball", "Water Polo", "Wrestling", "Badminton"]);
const SESSION_TYPE_ACTIVITIES = new Set(["Meditation", "Yoga", "Tai Chi", "Dance", "Gymnastics", "Aerobic Gymnastics"]);

const state = {
  mode: "welcome",
  step: 0,
  tab: "home",
  account: null,
  authMode: "landing",
  authDraft: { username: "", password: "" },
  authError: "",
  accountMenu: false,
  confirmLogout: false,
  dashboardExpanded: false,
  workoutPlan: null,
  planView: "today",
  planExpandedSections: new Set(["Warm-up", "Stamina / Endurance", "Strength Training", "Core", "Cool Down"]),
  dailySelectedDate: null,
  addingActivity: false,
  activityDraft: null,
  confirmStop: false,
  liveSession: null,
  cameraOn: false,
  timer: 38,
  reps: 12,
  form: 91,
  setStatus: "Set 2 of 4",
  liveWorkout: {
    started: false,
    readyAsked: false,
    currentSectionIndex: 0,
    currentExerciseIndex: 0,
    currentRound: 1,
    exerciseTimeRemaining: 0,
    restTimeRemaining: 0,
    totalElapsed: 0,
    phase: "setup"
  },
  aiCoach: {
    status: "idle",
    message: "Realtime coach is ready to connect.",
    cue: "",
    updatedAt: null
  },
  poseInsight: {
    engine: "Pose fallback",
    confidence: 0,
    fullBodyVisible: false,
    missingParts: ["Hips", "Knees", "Feet"],
    formNote: "Move back until your full body is visible.",
    phase: "calibrating",
    cleanReps: 0,
    partialReps: 0,
    formScore: 91,
    eventType: "",
    faults: []
  },
  selected: {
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
    warmup: "Joint-care",
    autoRest: "Coach decides",
    bodyType: "Athletic",
    level: "Beginner",
    equipment: ["Mat", "Chair"],
    focus: "Calisthenics skill",
    planLength: "12 weeks",
    music: "High energy"
  },
  metrics: {
    age: 27,
    height: 176,
    weight: 74,
    targetWeight: 68,
    heightUnit: "cm",
    weightUnit: "kg",
    pushups: 14,
    squats: 32,
    plank: 55,
    burpees: 9,
    duration: 35
  },
  dailyActivities: createDemoActivities(),
  favorites: new Set(["Incline push-up"]),
  cached: new Set(["Squat to calf raise"])
};

const DEFAULT_SELECTED = JSON.parse(JSON.stringify(state.selected));
const DEFAULT_METRICS = JSON.parse(JSON.stringify(state.metrics));

let cameraStream = null;
let coachInterval = null;
let realtimeCoach = null;
let poseEngine = null;
let liveTimerInterval = null;
let lastPoseTelemetryAt = 0;
let lastPoseEventSignature = "";

const steps = [
  {
    title: "What's your gender?",
    copy: "This helps your coach estimate starting ranges and personalize body-shape visuals.",
    type: "gender"
  },
  {
    title: "What's your focus area?",
    copy: "Choose any areas you want. Select Full body to automatically include every area.",
    type: "multi",
    key: "focusAreas",
    options: ["Shoulder", "Chest", "Abs", "Leg", "Full body"],
    multi: true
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
    copy: "Pick the outcome that will keep you motivated when the workouts get difficult.",
    type: "single",
    key: "motivation",
    options: ["Look more attractive", "Gain confidence and vitality", "Relieve sedentary pain and sleep better"]
  },
  {
    title: "What's your current body shape?",
    copy: "This is only for personalization, not judgment. Choose the closest match.",
    type: "shape",
    key: "currentShape",
    options: ["Medium", "Flabby", "Skinny", "Muscular"]
  },
  {
    title: "What's your desired body shape?",
    copy: "Choose the target look you want your plan to move toward.",
    type: "desired-shape"
  },
  {
    title: "What's your age?",
    copy: "Slide to your age so the coach can set safe intensity and recovery pacing.",
    type: "age"
  },
  {
    title: "What's your height?",
    copy: "Use the scale and switch between centimeters and feet/inches anytime.",
    type: "height"
  },
  {
    title: "What's your weight?",
    copy: "Drag the scale. Your current BMI updates from your height and weight.",
    type: "weight"
  },
  {
    title: "What's your target weight?",
    copy: "The coach will estimate whether your goal looks achievable, moderate, or challenging.",
    type: "target-weight"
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
    copy: "Based on your answer, the coach will adapt warm-ups, exercise choices, and intensity.",
    type: "injury-feedback"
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
    type: "multi",
    key: "activities",
    options: [
      "At-home fitness",
      "Calisthenics",
      "Stretch",
      "Faster workout",
      "Chair exercises",
      "Running",
      "Dumbbell workout",
      "HIIT",
      "Posture workout",
      "Recovery",
      "Tabata",
      "Gym workout",
      "Bed workout",
      "Kegels",
      "Somatic",
      "Pilates",
      "Yoga",
      "Indoor walking",
      "Wall pilates"
    ],
    multi: true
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
    id: "incline-push-up",
    intent: "Strength",
    pattern: "Push",
    joints: "Shoulder-elbow-wrist line",
    safety: ["Shoulder", "Wrist"],
    name: "Incline push-up",
    level: "Newbie",
    part: "Chest",
    gear: "Chair",
    time: "2-3 x 8-12",
    rest: 90,
    impact: "Chest, triceps, core",
    note: "Keep the ribs down and lower until elbows pass 90 degrees.",
    rules: ["Shoulder, hip, and ankle stay in one line", "Elbows travel 30-45 degrees from ribs", "Rep counts only after full controlled range"],
    regression: "Wall push-up",
    progression: "Standard push-up",
    pose: "-18deg"
  },
  {
    id: "squat-calf-raise",
    intent: "Strength",
    pattern: "Squat",
    joints: "Hip-knee-ankle line",
    safety: ["Knee", "Ankle", "Lower back"],
    name: "Squat to calf raise",
    level: "Newbie",
    part: "Legs",
    gear: "Mat",
    time: "2-3 x 10-14",
    rest: 75,
    impact: "Legs, glutes, ankles",
    note: "Knees track over toes, then finish tall on the toes.",
    rules: ["Knees track over second and third toes", "Hips move back before depth", "Rep counts after safe depth and full stand"],
    regression: "Chair squat",
    progression: "Tempo squat",
    pose: "10deg"
  },
  {
    id: "hollow-body-hold",
    intent: "Core",
    pattern: "Brace",
    joints: "Ribs-pelvis position",
    safety: ["Lower back"],
    name: "Hollow body hold",
    level: "Medium",
    part: "Core",
    gear: "Mat",
    time: "3-4 x 20-30s",
    rest: 60,
    impact: "Abs, hip flexors",
    note: "Press the low back down and breathe through the hold.",
    rules: ["Low back stays close to the floor", "Ribs stay tucked", "Timer pauses when lumbar arch appears"],
    regression: "Dead bug hold",
    progression: "Hollow rocks",
    pose: "54deg"
  },
  {
    id: "pike-push-up",
    intent: "Strength",
    pattern: "Vertical push",
    joints: "Shoulder-elbow-wrist stack",
    safety: ["Shoulder", "Wrist", "Dizziness"],
    name: "Pike push-up",
    level: "Advanced",
    part: "Upper",
    gear: "Mat",
    time: "3-4 x 6-10",
    rest: 120,
    impact: "Shoulders, upper chest",
    note: "Stack hips high and move the head between the hands.",
    rules: ["Head travels between hands", "Hips stay high", "Stop if neck or dizziness symptoms appear"],
    regression: "Elevated pike hold",
    progression: "Feet-elevated pike push-up",
    pose: "-42deg"
  },
  {
    id: "reverse-lunge-drive",
    intent: "Strength",
    pattern: "Lunge",
    joints: "Hip-knee-ankle line",
    safety: ["Knee", "Ankle", "Lower back"],
    name: "Reverse lunge drive",
    level: "Medium",
    part: "Lower",
    gear: "None",
    time: "3 x 8-12/side",
    rest: 90,
    impact: "Glutes, legs, balance",
    note: "Push through the front heel and keep the torso tall.",
    rules: ["Front knee stays aligned with toes", "Back knee lowers under control", "Torso remains tall during drive"],
    regression: "Supported reverse lunge",
    progression: "Reverse lunge hop",
    pose: "26deg"
  },
  {
    id: "mountain-climber",
    intent: "Stamina",
    pattern: "Anti-extension",
    joints: "Shoulder-hip-knee rhythm",
    safety: ["Wrist", "Lower back", "Breathing issue"],
    name: "Mountain climber",
    level: "Beginner",
    part: "Core",
    gear: "Mat",
    time: "3 x 25-35s",
    rest: 45,
    impact: "Core, shoulders, cardio",
    note: "Drive knees under the torso without letting hips bounce.",
    rules: ["Shoulders stay over wrists", "Hips stay below shoulder height", "Coach slows tempo if breathing spikes"],
    regression: "Slow plank knee drive",
    progression: "Cross-body mountain climber",
    pose: "18deg"
  },
  {
    id: "glute-bridge",
    intent: "Activation",
    pattern: "Hinge",
    joints: "Ribs-hip-knee line",
    safety: ["Lower back", "Knee"],
    name: "Glute bridge",
    level: "Newbie",
    part: "Glutes",
    gear: "Mat",
    time: "2-3 x 12-15",
    rest: 60,
    impact: "Glutes, hamstrings, low-back support",
    note: "Squeeze glutes at the top without arching your lower back.",
    rules: ["Ribs stay down", "Hips reach full extension", "Knees stay hip-width"],
    regression: "Short-range bridge",
    progression: "Single-leg bridge",
    pose: "64deg"
  },
  {
    id: "plank-shoulder-tap",
    intent: "Core",
    pattern: "Anti-rotation",
    joints: "Shoulder-hip stability",
    safety: ["Wrist", "Shoulder", "Lower back"],
    name: "Plank shoulder tap",
    level: "Medium",
    part: "Upper",
    gear: "Mat",
    time: "3 x 16-24 taps",
    rest: 75,
    impact: "Core, shoulders, anti-rotation",
    note: "Tap slowly while keeping the hips quiet.",
    rules: ["Hips rotate less than the threshold", "Hands return under shoulders", "Tempo stays controlled"],
    regression: "Incline shoulder tap",
    progression: "Feet-narrow shoulder tap",
    pose: "-8deg"
  }
];

const levelRank = {
  Newbie: 0,
  Beginner: 1,
  Medium: 2,
  Advanced: 3
};

const evidenceModel = {
  aerobicWeeklyMinutes: "150-300",
  strengthDays: "2+",
  noviceRepRange: "8-12",
  typicalSets: "2-4",
  sameMuscleRecoveryHours: 48,
  posePipeline: "Camera frame -> pose landmarks -> joint angles -> rep gate -> cue -> plan update"
};

function initialsFromName(name) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "ID";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function cloneData(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeUsername(username) {
  return String(username || "").trim().toLowerCase();
}

function loadUserStore() {
  try {
    return JSON.parse(localStorage.getItem(USER_STORE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveUserStore(store) {
  localStorage.setItem(USER_STORE_KEY, JSON.stringify(store));
}

function randomSalt() {
  const bytes = new Uint8Array(16);
  const webCrypto = globalThis.crypto;
  if (webCrypto?.getRandomValues) webCrypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => (bytes[index] = Math.floor(Math.random() * 256)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

async function hashPassword(username, password, salt) {
  const source = `${normalizeUsername(username)}:${salt}:${password}`;
  const webCrypto = globalThis.crypto;
  if (webCrypto?.subtle) {
    const encoder = new TextEncoder();
    try {
      const keyMaterial = await webCrypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
      const bits = await webCrypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt: encoder.encode(`${normalizeUsername(username)}:${salt}`),
          iterations: 120000,
          hash: "SHA-256"
        },
        keyMaterial,
        256
      );
      return bufferToBase64(bits);
    } catch {
      const digest = await webCrypto.subtle.digest("SHA-256", encoder.encode(source));
      return bufferToBase64(digest);
    }
  }
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return btoa(`${salt}:${Math.abs(hash).toString(36)}`);
}

function createLocalAccount(name = "Athlete", username = name) {
  return {
    id: `user-${normalizeUsername(username)}-${Date.now()}`,
    username: normalizeUsername(username),
    name,
    initials: initialsFromName(name),
    planReady: false,
    createdAt: new Date().toISOString()
  };
}

function createUserRecord(username, salt, passwordHash) {
  const account = createLocalAccount(username, username);
  return {
    account,
    passwordSalt: salt,
    passwordHash,
    onboardingComplete: false,
    profile: cloneData(DEFAULT_SELECTED),
    metrics: cloneData(DEFAULT_METRICS),
    workoutPlan: null,
    activities: [],
    completionHistory: [],
    liveSession: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function activeUsername() {
  return normalizeUsername(state.account?.username || localStorage.getItem(ACTIVE_USER_KEY) || "");
}

function applyUserRecord(record) {
  state.account = {
    ...record.account,
    initials: record.account.initials || initialsFromName(record.account.name || record.account.username)
  };
  state.selected = cloneData(record.profile || DEFAULT_SELECTED);
  state.metrics = cloneData(record.metrics || DEFAULT_METRICS);
  state.workoutPlan = record.workoutPlan || null;
  state.dailyActivities = Array.isArray(record.activities) ? record.activities : [];
  state.liveSession = record.liveSession || loadLiveSession();
  state.authError = "";
  state.authDraft = { username: "", password: "" };
}

function currentUserSnapshot() {
  return {
    account: state.account,
    profile: cloneData(state.selected),
    metrics: cloneData(state.metrics),
    workoutPlan: state.workoutPlan,
    activities: state.dailyActivities,
    liveSession: state.liveSession,
    updatedAt: new Date().toISOString()
  };
}

function saveCurrentUserData() {
  const username = activeUsername();
  if (!username) return;
  const store = loadUserStore();
  if (!store[username]) return;
  store[username] = {
    ...store[username],
    ...currentUserSnapshot()
  };
  saveUserStore(store);
}

function saveLocalAccount(account = state.account) {
  if (!account) return;
  localStorage.setItem(LOCAL_ACCOUNT_KEY, JSON.stringify(account));
  localStorage.removeItem(LOCAL_LOGOUT_KEY);
  localStorage.setItem(ACTIVE_USER_KEY, normalizeUsername(account.username || account.name));
  saveCurrentUserData();
}

function loadLocalAccount() {
  const store = loadUserStore();
  const active = normalizeUsername(localStorage.getItem(ACTIVE_USER_KEY));
  if (active && store[active]) {
    applyUserRecord(store[active]);
    return state.account;
  }
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_ACCOUNT_KEY) || "null");
    if (!saved?.id) return null;
    return { ...saved, initials: saved.initials || initialsFromName(saved.name || "Local User") };
  } catch {
    return null;
  }
}

function hasLocalLogout() {
  return localStorage.getItem(LOCAL_LOGOUT_KEY) === "true";
}

function enterHomeForAccount(account) {
  state.account = account;
  state.mode = "main";
  state.tab = "home";
  state.step = 0;
  saveLocalAccount(account);
}

async function createAccountFromDraft() {
  const username = normalizeUsername(state.authDraft.username);
  const password = String(state.authDraft.password || "");
  if (username.length < 3 || password.length < 6) {
    state.authError = "Use a username with 3+ characters and a password with 6+ characters.";
    render();
    return;
  }
  const store = loadUserStore();
  if (store[username]) {
    state.authError = "That username already exists. Log in or choose another username.";
    render();
    return;
  }
  const salt = randomSalt();
  const passwordHash = await hashPassword(username, password, salt);
  const record = createUserRecord(username, salt, passwordHash);
  store[username] = record;
  saveUserStore(store);
  localStorage.setItem(ACTIVE_USER_KEY, username);
  applyUserRecord(record);
  state.mode = "onboarding";
  state.step = 0;
  state.authMode = "landing";
  render();
}

async function loginFromDraft() {
  const username = normalizeUsername(state.authDraft.username);
  const password = String(state.authDraft.password || "");
  const store = loadUserStore();
  const record = store[username];
  if (!record) {
    state.authError = "No account found for that username.";
    render();
    return;
  }
  const passwordHash = await hashPassword(username, password, record.passwordSalt);
  if (passwordHash !== record.passwordHash) {
    state.authError = "Password is incorrect.";
    render();
    return;
  }
  localStorage.setItem(ACTIVE_USER_KEY, username);
  applyUserRecord(record);
  if (record.onboardingComplete && record.workoutPlan) {
    enterHomeForAccount(state.account);
  } else {
    state.mode = "onboarding";
    state.step = 0;
  }
  render();
}

function completeOnboardingAndGeneratePlan() {
  state.workoutPlan = generateWorkoutPlanForUser(state.selected, state.metrics);
  const username = activeUsername();
  const store = loadUserStore();
  if (username && store[username]) {
    store[username] = {
      ...store[username],
      ...currentUserSnapshot(),
      onboardingComplete: true,
      account: { ...state.account, planReady: true },
      updatedAt: new Date().toISOString()
    };
    saveUserStore(store);
    state.account = store[username].account;
  }
  state.mode = "ready";
}

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function startOfDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, amount) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return startOfDay(next);
}

function startOfWeek(date = new Date()) {
  const index = (date.getDay() + 6) % 7;
  return addDays(startOfDay(date), -index);
}

function keyForDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateFromKey(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function weekDays(date = new Date()) {
  const start = startOfWeek(date);
  return WEEK_LABELS.map((label, index) => {
    const day = addDays(start, index);
    return { label, date: day, key: keyForDate(day) };
  });
}

function formatShortDate(key) {
  return dateFromKey(key).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatWeekRange(days) {
  return `${days[0].date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} - ${days[6].date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function relativeDateLabel(day, today = new Date()) {
  const diff = Math.round((startOfDay(day).getTime() - startOfDay(today).getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === -1) return "Yesterday";
  if (diff === -2) return "Two days ago";
  return day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function workoutFrequencyTarget() {
  if (state.selected.workoutFrequency === "Every day") return 7;
  return Number(String(state.selected.workoutFrequency).match(/\d+/)?.[0] || 4);
}

function activityCategory(name) {
  if (["Meditation", "Yoga", "Tai Chi"].includes(name)) return "Recovery";
  if (SESSION_TYPE_ACTIVITIES.has(name)) return "Mobility";
  if (["Boxing", "Fencing", "Wrestling"].includes(name)) return "Combat";
  if (EFFORT_ACTIVITIES.has(name)) return "Sport";
  if (DISTANCE_ACTIVITIES.has(name)) return "Cardio";
  return "Skill";
}

function muscleGroupsForActivity(name) {
  if (["Yoga", "Tai Chi", "Meditation"].includes(name)) return ["Mobility", "Core"];
  if (["Swimming", "Rowing", "Water Polo"].includes(name)) return ["Back", "Shoulders", "Cardio"];
  if (["Boxing", "Fencing", "Wrestling"].includes(name)) return ["Upper", "Core", "Conditioning"];
  if (["Basketball", "Football", "Rugby", "Tennis", "Badminton", "Volleyball", "Cricket", "Hockey", "Ice Hockey"].includes(name)) return ["Legs", "Core", "Agility"];
  if (["Climbing", "Rock Climbing", "Gymnastics", "Aerobic Gymnastics"].includes(name)) return ["Core", "Grip", "Shoulders"];
  if (DISTANCE_ACTIVITIES.has(name)) return ["Legs", "Cardio"];
  return ["Full body"];
}

function estimatedCalories(name, duration) {
  const rate = ["Running", "Skipping Rope", "Boxing", "Triathlon"].includes(name)
    ? 9
    : ["Cycling", "Swimming", "Rowing", "Football", "Basketball", "Rugby"].includes(name)
      ? 8
      : ["Jogging", "Hiking", "Tennis", "Badminton", "Dance", "Aerobic Gymnastics"].includes(name)
        ? 6
        : ["Walking", "Yoga", "Tai Chi", "Meditation"].includes(name)
          ? 3
          : 5;
  return Math.round(Number(duration || 0) * rate);
}

function activityFields(activity) {
  const fields = [{ key: "duration", label: "Duration", suffix: "min", type: "number" }];
  if (activity === "Meditation") return fields;
  if (DISTANCE_ACTIVITIES.has(activity)) fields.push({ key: "distance", label: "Distance", suffix: "km", type: "number" });
  if (STEP_ACTIVITIES.has(activity)) fields.push({ key: "steps", label: "Steps", type: "number" });
  if (PACE_ACTIVITIES.has(activity)) fields.push({ key: "pace", label: "Pace", placeholder: "6:20 / km", type: "text" });
  if (!["Walking", "Cycling", "Yoga", "Tai Chi"].includes(activity)) fields.push({ key: "calories", label: "Calories", suffix: "kcal", type: "number" });
  if (EFFORT_ACTIVITIES.has(activity)) fields.push({ key: "effort", label: "Effort level", placeholder: "Moderate", type: "text" });
  if (SESSION_TYPE_ACTIVITIES.has(activity)) fields.push({ key: "sessionType", label: "Session type", placeholder: activity === "Yoga" ? "Mobility flow" : "Technique", type: "text" });
  return fields;
}

function createActivityDraft(date = todayKey(), activity = "Running") {
  return {
    activity,
    date,
    duration: activity === "Meditation" ? "12" : "35",
    distance: activity === "Running" ? "5.2" : "",
    pace: activity === "Running" ? "6:25 / km" : "",
    calories: "",
    steps: "",
    startTime: "06:15",
    endTime: "06:50",
    effort: "Moderate",
    sessionType: activity === "Yoga" ? "Mobility flow" : ""
  };
}

function formatClock(value) {
  if (!value) return "";
  if (String(value).toLowerCase().includes("am") || String(value).toLowerCase().includes("pm")) return value;
  const [hourText, minute = "00"] = String(value).split(":");
  const hour = Number(hourText);
  if (!Number.isFinite(hour)) return value;
  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${minute.padStart(2, "0")} ${period}`;
}

function formatDurationClock(seconds) {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function toTimeInput(value) {
  if (!value) return "";
  const text = String(value).trim();
  if (/^\d{2}:\d{2}$/.test(text)) return text;
  const match = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return "";
  let hour = Number(match[1]);
  if (match[3].toUpperCase() === "PM" && hour < 12) hour += 12;
  if (match[3].toUpperCase() === "AM" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

function createActivityFromDraft(draft) {
  const duration = Math.max(1, Number(draft.duration) || 30);
  const calories = Number(draft.calories) || estimatedCalories(draft.activity, duration);
  const details = [
    Number(draft.distance) ? `${draft.distance} km` : "",
    Number(draft.steps) ? `${draft.steps} steps` : "",
    draft.pace ? `${draft.pace} pace` : "",
    draft.effort ? `${draft.effort} effort` : "",
    draft.sessionType ? draft.sessionType : ""
  ].filter(Boolean);
  return {
    id: `${draft.date}-${draft.activity}-${Date.now()}`,
    name: draft.activity,
    date: draft.date,
    duration,
    distance: Number(draft.distance) || null,
    pace: draft.pace,
    calories,
    steps: Number(draft.steps) || null,
    startTime: formatClock(draft.startTime || "06:15"),
    endTime: formatClock(draft.endTime || "06:50"),
    effort: draft.effort,
    sessionType: draft.sessionType,
    category: activityCategory(draft.activity),
    muscleGroups: muscleGroupsForActivity(draft.activity),
    summary: details.length ? details.join(" | ") : `${duration} minutes logged with steady effort.`
  };
}

function demoActivity(offset, name, duration, calories, startTime, endTime, extra = {}) {
  const date = keyForDate(addDays(new Date(), offset));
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
    demoActivity(0, "Running", 50, 420, "6:15 AM", "7:05 AM", { distance: 6.1, pace: "6:18 / km", summary: "Controlled aerobic run with a stronger final 10 minutes." }),
    demoActivity(-1, "Yoga", 28, 96, "7:10 AM", "7:38 AM", { sessionType: "Mobility flow", summary: "Hip mobility and core breathing after yesterday's leg fatigue." }),
    demoActivity(-2, "Cycling", 42, 310, "6:25 PM", "7:07 PM", { distance: 14.2, summary: "Moderate ride with steady cadence and low joint stress." }),
    demoActivity(-4, "Boxing", 34, 285, "6:40 PM", "7:14 PM", { effort: "High", summary: "Sharp rounds, high effort, and good conditioning load." }),
    demoActivity(-6, "Walking", 45, 170, "7:20 AM", "8:05 AM", { distance: 4.1, steps: 5600, summary: "Easy recovery walk to keep the week active." }),
    demoActivity(-8, "Swimming", 38, 300, "6:35 AM", "7:13 AM", { distance: 1.1, summary: "Upper-body endurance session with low impact." }),
    demoActivity(-10, "Basketball", 55, 430, "7:00 PM", "7:55 PM", { effort: "High", summary: "Explosive intervals, lateral movement, and high energy." }),
    demoActivity(-13, "Meditation", 14, 42, "9:25 PM", "9:39 PM", { sessionType: "Breath reset", summary: "Short recovery practice to improve sleep readiness." })
  ];
}

function countBy(items, getKey = (item) => item) {
  return items.reduce((counts, item) => {
    const key = getKey(item);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

function currentStreak(dates, today = new Date()) {
  const startOffset = dates.has(keyForDate(today)) ? 0 : -1;
  let streak = 0;
  for (let offset = startOffset; offset > -180; offset -= 1) {
    if (!dates.has(keyForDate(addDays(today, offset)))) break;
    streak += 1;
  }
  return streak;
}

function dashboardSummary() {
  const today = startOfDay(new Date());
  const key = keyForDate(today);
  const days = weekDays(today);
  const weekKeys = days.map((day) => day.key);
  const activeDates = new Set(state.dailyActivities.map((item) => item.date));
  const weekActivities = state.dailyActivities.filter((item) => weekKeys.includes(item.date));
  const monthActivities = state.dailyActivities.filter((item) => {
    const date = dateFromKey(item.date);
    return date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
  });
  const activeWeekDays = new Set(weekActivities.map((item) => item.date));
  const activeMonthDays = new Set(monthActivities.map((item) => item.date));
  const weeklyTarget = workoutFrequencyTarget();
  const dayIndex = (today.getDay() + 6) % 7;
  const missed = days.filter((day) => day.date < today && !activeWeekDays.has(day.key)).map((day) => day.label);
  const sorted = [...state.dailyActivities].sort((a, b) => dateFromKey(b.date) - dateFromKey(a.date));
  const durationByDay = days.map((day) => weekActivities.filter((item) => item.date === day.key).reduce((sum, item) => sum + item.duration, 0));
  const caloriesByDay = days.map((day) => weekActivities.filter((item) => item.date === day.key).reduce((sum, item) => sum + (item.calories || 0), 0));
  const typeBreakdown = countBy(state.dailyActivities, (item) => item.category);
  const muscleGroups = countBy(state.dailyActivities.flatMap((item) => item.muscleGroups));
  const totalDuration = state.dailyActivities.reduce((sum, item) => sum + item.duration, 0);
  const totalCalories = state.dailyActivities.reduce((sum, item) => sum + (item.calories || estimatedCalories(item.name, item.duration)), 0);
  const goalCompletion = Math.min(100, Math.round((activeWeekDays.size / weeklyTarget) * 100));
  return {
    today,
    todayKey: key,
    days,
    activeDates,
    activeWeekDays,
    weeklyTarget,
    totalWorkoutDays: new Set(state.dailyActivities.map((item) => item.date)).size,
    workoutsCompleted: state.dailyActivities.length,
    totalDuration,
    totalCalories,
    streak: currentStreak(activeDates, today),
    consistency: Math.min(100, Math.round((activeWeekDays.size / Math.max(1, dayIndex + 1)) * 100)),
    goalCompletion,
    monthlyCompletion: Math.min(100, Math.round((activeMonthDays.size / Math.max(12, weeklyTarget * 4)) * 100)),
    missed,
    durationByDay,
    caloriesByDay,
    typeBreakdown,
    muscleGroups,
    recent: sorted[0],
    todayActivities: state.dailyActivities.filter((item) => item.date === key),
    plannedWorkout: {
      name: state.selected.focus === "Lose weight" ? "Low-impact intervals" : state.selected.focus,
      time: state.dailyActivities.some((item) => item.date === key) ? "Done today" : "Tonight",
      copy: readinessScore() > 82 ? "Add technique work only if energy stays high." : "Keep the session controlled and camera-check the first set."
    },
    bestDuration: sorted.reduce((best, item) => Math.max(best, item.duration), 0),
    bestCalories: sorted.reduce((best, item) => Math.max(best, item.calories || 0), 0)
  };
}

function loadLiveSession() {
  try {
    const session = JSON.parse(localStorage.getItem(LIVE_SESSION_KEY) || "null");
    return session?.date === todayKey() ? session : null;
  } catch {
    return null;
  }
}

function saveLiveSession(session) {
  state.liveSession = session;
  if (session) localStorage.setItem(LIVE_SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(LIVE_SESSION_KEY);
  saveCurrentUserData();
}

function hasPausedLiveSession() {
  return state.liveSession?.date === todayKey() && state.liveSession.status === "paused";
}

async function startLiveSession() {
  stopLiveWorkoutTimer();
  state.liveWorkout = {
    started: false,
    readyAsked: true,
    currentSectionIndex: 0,
    currentExerciseIndex: 0,
    currentRound: 1,
    exerciseTimeRemaining: 0,
    restTimeRemaining: 0,
    totalElapsed: 0,
    phase: "setup"
  };
  state.reps = 0;
  state.form = 91;
  state.setStatus = "Camera setup";
  saveLiveSession({
    ...(state.liveSession || {}),
    date: todayKey(),
    status: "setup",
    exercise: currentExercise().name,
    reps: state.reps,
    form: state.form,
    timer: 0,
    updatedAt: new Date().toISOString()
  });
  state.mode = "main";
  state.tab = "live";
  state.confirmStop = false;
  render();

  try {
    if (!cameraStream) {
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
    state.cameraOn = true;
  } catch {
    cameraStream = null;
    state.cameraOn = false;
  }
  render();
  startAiTrainerPipeline();
}

function stopLiveWorkoutTimer() {
  if (liveTimerInterval) {
    clearInterval(liveTimerInterval);
    liveTimerInterval = null;
  }
}

function liveSetupReady() {
  return Boolean(state.cameraOn && state.poseInsight.fullBodyVisible && Number(state.poseInsight.confidence) >= 55);
}

function currentLiveSession() {
  return planCurrentContext(getWorkoutPlan()).session;
}

function currentLiveSection() {
  const session = currentLiveSession();
  return session.sections[state.liveWorkout.currentSectionIndex] || session.sections.find((section) => section.exercises?.length);
}

function currentLivePlanExercise() {
  const section = currentLiveSection();
  return section?.exercises?.[state.liveWorkout.currentExerciseIndex] || currentPlanExercise();
}

function nextLivePlanExercise() {
  const session = currentLiveSession();
  let sectionIndex = state.liveWorkout.currentSectionIndex;
  let exerciseIndex = state.liveWorkout.currentExerciseIndex + 1;
  while (sectionIndex < session.sections.length) {
    const section = session.sections[sectionIndex];
    if (section?.exercises?.[exerciseIndex]) return section.exercises[exerciseIndex];
    sectionIndex += 1;
    exerciseIndex = 0;
  }
  return null;
}

function exerciseSeconds(exercise) {
  if (!exercise) return 30;
  if (exercise.duration) return Math.max(20, Math.round(exercise.duration * 60));
  return Math.max(35, Math.round((exercise.sets || 1) * 18));
}

function startLiveWorkoutTimer() {
  if (!liveSetupReady()) {
    setAiCoachCue("Please step back and make your full body visible before we start.");
    speakLocalCue();
    render();
    return;
  }
  const exercise = currentLivePlanExercise();
  state.liveWorkout = {
    ...state.liveWorkout,
    started: true,
    phase: "exercise",
    currentRound: 1,
    exerciseTimeRemaining: exerciseSeconds(exercise),
    restTimeRemaining: 0,
    totalElapsed: 0
  };
  state.timer = state.liveWorkout.exerciseTimeRemaining;
  state.setStatus = "Round 1";
  setAiCoachCue(`Welcome back. Are you ready? Let's start with ${exercise.name}. ${exercise.coachingCues?.[0] || "Move with control."}`);
  saveLiveSession({
    ...(state.liveSession || {}),
    date: todayKey(),
    status: "active",
    exercise: exercise.name,
    phase: "exercise",
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
  sendCoachTelemetry("workout_started");
  stopLiveWorkoutTimer();
  liveTimerInterval = setInterval(liveWorkoutTick, 1000);
  render();
}

function liveWorkoutTick() {
  if (!state.liveWorkout.started) return;
  if (state.liveWorkout.phase === "rest") {
    state.liveWorkout.restTimeRemaining = Math.max(0, state.liveWorkout.restTimeRemaining - 1);
    state.timer = state.liveWorkout.restTimeRemaining;
    if (state.liveWorkout.restTimeRemaining === 0) moveToNextLiveExercise();
  } else if (state.liveWorkout.phase === "exercise") {
    state.liveWorkout.exerciseTimeRemaining = Math.max(0, state.liveWorkout.exerciseTimeRemaining - 1);
    state.liveWorkout.totalElapsed += 1;
    state.timer = state.liveWorkout.exerciseTimeRemaining;
    if (state.liveWorkout.exerciseTimeRemaining === 10) {
      setAiCoachCue("Ten seconds. Keep the line clean and finish strong.");
      speakLocalCue();
    }
    if (state.liveWorkout.exerciseTimeRemaining === 0) startLiveRest();
  }
  saveLiveSession({
    ...(state.liveSession || {}),
    date: todayKey(),
    status: state.liveWorkout.phase === "complete" ? "complete" : "active",
    exercise: currentLivePlanExercise()?.name,
    liveWorkout: state.liveWorkout,
    reps: state.reps,
    form: state.form,
    timer: state.timer,
    updatedAt: new Date().toISOString()
  });
  updateLiveTimerDom();
}

function startLiveRest() {
  const exercise = currentLivePlanExercise();
  const rest = Math.max(0, Number(exercise?.rest || 30));
  state.liveWorkout.phase = rest ? "rest" : "exercise";
  state.liveWorkout.restTimeRemaining = rest;
  state.timer = rest;
  setAiCoachCue(rest ? `Great work. Take ${rest} seconds. Next: ${nextLivePlanExercise()?.name || "finish the session"}.` : "No rest here. Move to the next drill.");
  speakLocalCue();
  if (!rest) moveToNextLiveExercise();
}

function moveToNextLiveExercise() {
  const session = currentLiveSession();
  const current = currentLivePlanExercise();
  if (current?.circuit && state.liveWorkout.currentRound < (current.rounds || 1)) {
    state.liveWorkout.currentRound += 1;
    state.liveWorkout.phase = "exercise";
    state.liveWorkout.exerciseTimeRemaining = exerciseSeconds(current);
    state.timer = state.liveWorkout.exerciseTimeRemaining;
    state.setStatus = `Round ${state.liveWorkout.currentRound} of ${current.rounds}`;
    setAiCoachCue(`Round ${state.liveWorkout.currentRound}. Same exercise: ${current.name}.`);
    speakLocalCue();
    render();
    return;
  }
  state.liveWorkout.currentRound = 1;
  let sectionIndex = state.liveWorkout.currentSectionIndex;
  let exerciseIndex = state.liveWorkout.currentExerciseIndex + 1;
  while (sectionIndex < session.sections.length) {
    if (session.sections[sectionIndex]?.exercises?.[exerciseIndex]) {
      state.liveWorkout.currentSectionIndex = sectionIndex;
      state.liveWorkout.currentExerciseIndex = exerciseIndex;
      const exercise = currentLivePlanExercise();
      state.liveWorkout.phase = "exercise";
      state.liveWorkout.exerciseTimeRemaining = exerciseSeconds(exercise);
      state.timer = state.liveWorkout.exerciseTimeRemaining;
      state.setStatus = `${session.sections[sectionIndex].name} | Round 1`;
      setAiCoachCue(`Next exercise: ${exercise.name}. ${exercise.explanation}`);
      speakLocalCue();
      render();
      return;
    }
    sectionIndex += 1;
    exerciseIndex = 0;
  }
  state.liveWorkout.phase = "complete";
  state.liveWorkout.started = false;
  state.timer = 0;
  state.setStatus = "Session complete";
  stopLiveWorkoutTimer();
  setAiCoachCue("Workout complete. Excellent work today. Cool down and log how you feel.");
  speakLocalCue();
  state.liveSession = {
    ...(state.liveSession || {}),
    date: todayKey(),
    status: "complete",
    completedAt: new Date().toISOString(),
    liveWorkout: state.liveWorkout
  };
  saveLiveSession(state.liveSession);
  saveCurrentUserData();
  render();
}

function updateLiveTimerDom() {
  if (state.tab !== "live") return;
  const timer = document.querySelector("[data-live-timer]");
  if (timer) timer.textContent = formatDurationClock(state.timer);
  const phase = document.querySelector("[data-live-phase]");
  if (phase) phase.textContent = state.liveWorkout.phase === "rest" ? "Rest" : state.liveWorkout.phase === "complete" ? "Complete" : "Exercise";
  const round = document.querySelector("[data-live-round]");
  if (round) round.textContent = String(state.liveWorkout.currentRound);
}

function pauseLiveSessionForToday() {
  stopLiveWorkoutTimer();
  realtimeCoach?.disconnect();
  poseEngine?.stop();
  window.speechSynthesis?.cancel?.();
  realtimeCoach = null;
  poseEngine = null;
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  state.cameraOn = false;
  state.aiCoach = {
    ...state.aiCoach,
    status: "idle",
    message: "Realtime coach stopped."
  };
  saveLiveSession({
    ...(state.liveSession || {}),
    date: todayKey(),
    status: "paused",
    exercise: currentExercise().name,
    reps: state.reps,
    form: state.form,
    timer: state.timer,
    pausedAt: new Date().toISOString()
  });
  state.confirmStop = false;
  state.mode = "main";
  state.tab = "home";
}

function liveCoachContext() {
  const exercise = currentExercise();
  const plan = prescription();
  const targetReps = liveRepTarget(plan);
  return {
    coachGender: state.selected.gender === "Female" ? "female" : "male",
    exercise: exercise.name,
    setStatus: state.setStatus,
    reps: state.reps,
    partialReps: state.poseInsight.partialReps || 0,
    targetReps,
    remaining: Math.max(0, targetReps - state.reps),
    form: state.form,
    timer: state.timer,
    fatigue: fatigueStatus().label,
    rule: exercise.rules[0],
    regression: exercise.regression,
    restSec: plan.restSec,
    phase: state.poseInsight.phase,
    faults: state.poseInsight.faults || [],
    pose: state.poseInsight,
    localCue: localCoachCue()
  };
}

function liveSetLabel(phase) {
  const labels = {
    calibrating: "Calibrating",
    top: "Top position",
    lowering: "Lowering",
    bottom: "Bottom range",
    rising: "Rising",
    hold: "Hold",
    rest: "Smart rest"
  };
  return labels[phase] || state.setStatus;
}

function setAiCoachStatus(status, message) {
  state.aiCoach = {
    ...state.aiCoach,
    status,
    message,
    updatedAt: new Date().toISOString()
  };
  updateLiveStatusDom();
}

function setAiCoachCue(cue) {
  state.aiCoach = {
    ...state.aiCoach,
    cue,
    updatedAt: new Date().toISOString()
  };
  updateLiveStatusDom();
}

function setPoseInsight(insight) {
  const wasSetupReady = liveSetupReady();
  const previousCleanReps = state.poseInsight.cleanReps || 0;
  const previousEvent = `${state.poseInsight.eventType || ""}:${previousCleanReps}:${state.poseInsight.partialReps || 0}`;
  state.poseInsight = {
    ...state.poseInsight,
    ...insight
  };
  if (typeof insight.cleanReps === "number") state.reps = insight.cleanReps;
  if (typeof insight.formScore === "number") state.form = insight.formScore;
  if (insight.phase) state.setStatus = liveSetLabel(insight.phase);
  if (insight.cue) {
    state.aiCoach = {
      ...state.aiCoach,
      cue: insight.cue,
      updatedAt: new Date().toISOString()
    };
  }
  const nextPartialReps = insight.partialReps ?? state.poseInsight.partialReps ?? 0;
  const currentEvent = `${insight.eventType || ""}:${insight.cleanReps ?? previousCleanReps}:${nextPartialReps}`;
  const importantEvent = insight.eventType && currentEvent !== previousEvent && currentEvent !== lastPoseEventSignature;
  const now = Date.now();
  if (importantEvent) {
    lastPoseEventSignature = currentEvent;
    sendCoachTelemetry(insight.eventType);
    saveLiveSession({
      ...(state.liveSession || {}),
      date: todayKey(),
      status: "active",
      exercise: currentExercise().name,
      reps: state.reps,
      partialReps: state.poseInsight.partialReps || 0,
      form: state.form,
      timer: state.timer,
      phase: state.poseInsight.phase,
      faults: state.poseInsight.faults || [],
      updatedAt: new Date().toISOString()
    });
  } else if (now - lastPoseTelemetryAt > 7000 && state.aiCoach.status === "live") {
    sendCoachTelemetry("pose_update");
  }
  if (importantEvent || now - lastPoseTelemetryAt > 7000) lastPoseTelemetryAt = now;
  if (state.tab === "live" && !state.liveWorkout.started && wasSetupReady !== liveSetupReady()) {
    render();
    return;
  }
  updateLiveStatusDom();
}

function updateLiveStatusDom() {
  if (state.tab !== "live") return;
  const voiceCard = document.querySelector(".trainer-voice-card p");
  if (voiceCard) voiceCard.textContent = coachCue();
  const visibilityTitle = document.querySelector(".visibility-panel h2");
  const setupReady = liveSetupReady();
  if (visibilityTitle) visibilityTitle.textContent = setupReady ? "Camera, body, and pose tracking ready" : state.cameraOn ? "Waiting for full-body pose lock" : "Camera not started";
  const visibilityCopy = document.querySelector(".visibility-panel p");
  if (visibilityCopy) {
    visibilityCopy.textContent = setupReady
      ? "I can see enough of you to begin. Confirm when you are ready and the workout timer will start."
      : state.cameraOn
        ? `I still need: ${(state.poseInsight.missingParts || []).join(", ") || "full body"}. Step into frame and keep the phone steady.`
        : "Open the camera and place the phone far enough away to show head, shoulders, hips, knees, and feet.";
  }
  const metricValues = document.querySelectorAll(".rep-dashboard article strong");
  const metricDetails = document.querySelectorAll(".rep-dashboard article small");
  const targetReps = liveRepTarget(prescription());
  if (metricValues[0]) metricValues[0].textContent = String(state.reps);
  if (metricValues[1]) metricValues[1].textContent = String(Math.max(0, targetReps - state.reps));
  if (metricValues[2]) metricValues[2].textContent = `${state.form}%`;
  if (metricDetails[2]) metricDetails[2].textContent = fatigueStatus().label;
  const tracker = document.querySelector(".body-tracker");
  if (tracker) tracker.classList.toggle("locked", Boolean(state.poseInsight.fullBodyVisible));
  const trackerLabel = document.querySelector(".tracker-label");
  if (trackerLabel) trackerLabel.textContent = state.poseInsight.fullBodyVisible ? "Full body lock" : "Calibrating frame";
  const checks = document.querySelector(".visibility-checks");
  if (checks) checks.innerHTML = setupStatusChecklist();
  const progressFill = document.querySelector(".live-progress-rail span");
  if (progressFill) progressFill.style.width = `${clamp(Math.round((state.reps / targetReps) * 100), 0, 100)}%`;
  const strip = document.querySelector(".live-intelligence-strip");
  if (strip) {
    const spans = strip.querySelectorAll("span");
    if (spans[0]) spans[0].textContent = `${state.poseInsight.engine}: ${state.poseInsight.confidence}%`;
    if (spans[1]) spans[1].textContent = `Voice: ${state.aiCoach.status}`;
    if (spans[2]) spans[2].textContent = state.setStatus;
  }
  updateLiveTimerDom();
}

async function startAiTrainerPipeline() {
  const runtime = window.__AICoachRuntimeOverride || window.AICoachRuntime;
  if (!runtime) {
    setAiCoachStatus("fallback", "AI runtime file did not load. Local coaching is active.");
    return;
  }

  const video = document.querySelector("#camera");
  if (video && cameraStream) video.srcObject = cameraStream;

  if (!poseEngine) {
    poseEngine = runtime.createPoseEngine({
      getVideo: () => document.querySelector("#camera"),
      getContext: liveCoachContext,
      onStatus: ({ value, message }) => {
        setPoseInsight({
          engine: value === "live" ? "MediaPipe Pose" : value === "loading" ? "Loading pose" : "Pose fallback",
          formNote: message
        });
      },
      onResult: setPoseInsight
    });
  }
  poseEngine.start();

  if (!realtimeCoach) {
    realtimeCoach = runtime.createRealtimeCoach({
      getContext: liveCoachContext,
      onStatus: ({ value, message }) => setAiCoachStatus(value, message),
      onCue: setAiCoachCue
    });
  }

  try {
    const connected = await realtimeCoach.connect();
    if (!connected && "speechSynthesis" in window) {
      speakLocalCue();
    }
  } catch (error) {
    setAiCoachStatus("fallback", error.message || "Realtime voice failed. Local coaching is active.");
    speakLocalCue();
  }
}

function sendCoachTelemetry(reason = "telemetry_update") {
  if (realtimeCoach?.connected) {
    realtimeCoach.sendCoachFrame(reason);
  } else {
    speakLocalCue();
  }
}

function speakLocalCue() {
  if (!("speechSynthesis" in window)) return;
  const cue = coachCue();
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(cue);
  utterance.rate = 1.02;
  utterance.pitch = state.selected.gender === "Female" ? 1.08 : 0.94;
  utterance.volume = 0.92;
  window.speechSynthesis.speak(utterance);
}

function selectedList(key) {
  const value = state.selected[key];
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function toggleSelection(key, value, multi = true) {
  const current = selectedList(key);
  if (!multi) {
    state.selected[key] = value;
    return;
  }
  if (key === "focusAreas") {
    const allAreas = ["Shoulder", "Chest", "Abs", "Leg", "Full body"];
    const coreAreas = allAreas.filter((item) => item !== "Full body");
    if (value === "Full body") {
      state.selected.focusAreas = current.includes("Full body") ? [] : allAreas;
      return;
    }
    const nextCore = current.includes(value)
      ? current.filter((item) => item !== value && item !== "Full body")
      : [...current.filter((item) => item !== "Full body"), value];
    state.selected.focusAreas = coreAreas.every((item) => nextCore.includes(item)) ? [...nextCore, "Full body"] : nextCore;
    return;
  }
  if (current.includes(value)) {
    state.selected[key] = current.filter((item) => item !== value);
  } else {
    state.selected[key] = [...current, value];
  }
}

function updateMetric(key, value) {
  state.metrics[key] = Number(value);
}

function updateRangeMetric(key, value, unitKind) {
  const numeric = Number(value);
  if (unitKind === "height" && state.metrics.heightUnit === "ft/in") {
    state.metrics[key] = Math.round(numeric * 2.54);
    return;
  }
  if (unitKind === "weight" && state.metrics.weightUnit === "lb") {
    state.metrics[key] = Math.round(numeric / 2.20462);
    return;
  }
  state.metrics[key] = numeric;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function activePainFlags() {
  return selectedList("pain").filter((item) => item !== "None");
}

function screeningStatus() {
  const flags = activePainFlags();
  const medical = flags.some((item) => ["Dizziness", "Breathing issue"].includes(item));
  const joint = flags.filter((item) => !["Dizziness", "Breathing issue"].includes(item));
  return {
    flags,
    joint,
    medical,
    label: medical ? "Clearance recommended" : joint.length ? "Joint-aware plan" : "No limits reported",
    copy: medical
      ? "Keep the preview at low intensity and show a professional-clearance prompt before hard sessions."
      : joint.length
        ? `Avoid aggressive loading for ${joint.join(", ").toLowerCase()} and extend the warm-up.`
        : "Standard camera calibration and technique guardrails are enough for this preview."
  };
}

function baselineScores() {
  const strength =
    clamp(state.metrics.pushups / 25, 0, 1) * 34 +
    clamp(state.metrics.squats / 45, 0, 1) * 22 +
    clamp(state.metrics.plank / 90, 0, 1) * 16;
  const stamina = clamp(state.metrics.burpees / 16, 0, 1) * 18 + clamp(state.metrics.duration / 45, 0, 1) * 10;
  const consistency = state.metrics.duration >= 30 ? 12 : state.metrics.duration >= 20 ? 8 : 5;
  const safetyPenalty = screeningStatus().medical ? 18 : activePainFlags().length * 5;
  return {
    strength: Math.round(strength),
    stamina: Math.round(stamina),
    consistency,
    safetyPenalty
  };
}

function readinessScore() {
  const scores = baselineScores();
  return clamp(Math.round(28 + scores.strength + scores.stamina + scores.consistency - scores.safetyPenalty), 35, 96);
}

function levelLabel() {
  const score = readinessScore();
  if (screeningStatus().medical) return "Safety-first beginner";
  if (score >= 86 && state.metrics.pushups >= 30 && state.metrics.plank >= 90) return "Advanced";
  if (score >= 78 && state.metrics.pushups >= 18) return "Intermediate";
  if (score >= 64) return "Beginner";
  return "Newbie";
}

function prescription() {
  const level = levelLabel();
  const isNew = ["Newbie", "Safety-first beginner"].includes(level);
  const minutes = clamp(state.metrics.duration, 18, 55);
  const warmupMin = screeningStatus().flags.length || state.selected.warmup !== "Standard" ? 8 : 6;
  const enduranceMin = state.selected.focus === "Stamina" || selectedList("goals").includes("Stamina") ? 14 : 10;
  const strengthMin = Math.max(8, minutes - warmupMin - enduranceMin);
  const restSec = state.selected.autoRest === "More recovery" ? 120 : isNew ? 90 : 75;
  const sets = isNew ? 2 : level === "Beginner" ? 3 : 4;
  const reps = isNew ? "8-10" : level === "Beginner" ? "8-12" : "10-15";

  return {
    level,
    minutes,
    warmupMin,
    enduranceMin,
    strengthMin,
    restSec,
    sets,
    reps,
    weeklyStrengthDays: 3,
    weeklyCardioTarget: `${evidenceModel.aerobicWeeklyMinutes} min/wk`,
    progressionGate: "2 clean sessions above 88% form, no pain, stable tempo"
  };
}

function exerciseAllowed(exercise) {
  const flags = activePainFlags();
  if (!flags.length) return true;
  if (screeningStatus().medical && (exercise.level === "Advanced" || exercise.intent === "Stamina")) return false;
  return !exercise.safety.some((flag) => flags.includes(flag) && exercise.level === "Advanced");
}

function levelAllowed(exercise) {
  const level = prescription().level;
  if (level === "Safety-first beginner") return levelRank[exercise.level] <= 1;
  const rank = level === "Intermediate" ? 2 : level === "Advanced" ? 3 : levelRank[level] ?? 1;
  return levelRank[exercise.level] <= rank;
}

function dailySession() {
  const available = exercises.filter((exercise) => exerciseAllowed(exercise) && levelAllowed(exercise));
  const stamina = available.find((exercise) => exercise.intent === "Stamina") || {
    name: "Low-impact step interval",
    note: "March, step back, and breathe through a controlled low-impact interval."
  };
  const strength = available.filter((exercise) => ["Strength", "Core", "Activation"].includes(exercise.intent)).slice(0, 4);
  return {
    warmup: ["Breath reset", "Wrist and shoulder prep", "Hip circles", "Glute bridge activation"],
    stamina,
    strength
  };
}

function workoutDaysPerWeek(profile = state.selected) {
  const requested = profile.workoutFrequency === "Every day" ? 6 : Number(String(profile.workoutFrequency).match(/\d+/)?.[0] || 5);
  return clamp(requested, 5, 6);
}

function exercisePlanItem({ name, category, duration = 0, reps = "", sets = 1, rest = 30, week = 1, explanation, cues, mistakes, level, circuit = false, rounds = 1, equipment = ["None"], muscles = ["Full body"], regression = "", progression = "" }) {
  const workload = duration || (sets * 3 + rounds * 2);
  return {
    id: `${category}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name,
    category,
    duration,
    reps,
    sets,
    rest,
    estimatedCalories: Math.max(12, Math.round(workload * (category.includes("Stamina") ? 8 : category.includes("Strength") ? 6 : 4) * (1 + week / 36))),
    explanation,
    coachingCues: cues,
    commonMistakes: mistakes,
    difficulty: level,
    circuit,
    rounds,
    equipment,
    targetMuscles: muscles,
    regression,
    progression
  };
}

function buildSessionForDay({ week, dayIndex, dayName, phase, profile, metrics, recovery = false }) {
  const level = levelLabel();
  const duration = clamp(Number(metrics.duration) || 35, 25, 55);
  const intensity = week <= 4 ? 1 : week <= 8 ? 2 : 3;
  const sets = level === "Newbie" ? 2 + Math.floor(intensity / 2) : 3 + Math.floor((week - 1) / 5);
  const baseReps = level === "Advanced" ? 14 : level === "Intermediate" ? 12 : 10;
  const reps = `${Math.max(6, baseReps + Math.floor(week / 3) - 2)}-${baseReps + Math.floor(week / 2)}`;
  const focusRotation = [
    "Push strength + core",
    "Lower body stamina",
    "Full body calisthenics",
    "Cardio endurance + mobility",
    "Upper body skill",
    "Recovery conditioning",
    "Rest and reset"
  ];
  const focus = recovery ? "Mobility and recovery" : focusRotation[dayIndex % focusRotation.length];
  const difficulty = recovery ? "Recovery" : week <= 4 ? "Foundation" : week <= 8 ? "Build" : "Performance";

  const sections = [
    {
      name: "Warm-up",
      exercises: [
        exercisePlanItem({
          name: recovery ? "Breathing reset walkout" : "Joint prep flow",
          category: "Warm-up",
          duration: 5 + (screeningStatus().flags.length ? 2 : 0),
          rest: 15,
          week,
          explanation: "Raises temperature, opens ankles, hips, shoulders, and prepares the nervous system.",
          cues: ["Move smoothly", "Breathe through the nose", "No painful range"],
          mistakes: ["Rushing", "Skipping wrists or hips"],
          level: "Easy",
          equipment: ["Mat"],
          muscles: ["Shoulders", "Hips", "Core"],
          regression: "March in place and shoulder circles",
          progression: "Add inchworms"
        })
      ]
    },
    {
      name: "Stamina / Endurance",
      exercises: [
        exercisePlanItem({
          name: recovery ? "Zone 2 walk or step-ups" : dayIndex % 2 ? "Low-impact interval ladder" : "Fast feet to mountain climber flow",
          category: "Stamina / Endurance",
          duration: recovery ? 12 : 10 + intensity * 2,
          rest: recovery ? 30 : 40,
          week,
          explanation: recovery ? "Keeps the week active without heavy fatigue." : "Builds cardio capacity before strength work while keeping form manageable.",
          cues: recovery ? ["Stay conversational", "Keep shoulders relaxed"] : ["Fast but controlled", "Breathe every rep", "Slow down if form breaks"],
          mistakes: ["Holding breath", "Letting knees collapse", "Turning it into sloppy speed"],
          level: recovery ? "Easy" : difficulty,
          circuit: !recovery,
          rounds: recovery ? 1 : 2 + Math.floor(week / 5),
          equipment: ["None"],
          muscles: ["Cardio", "Legs", "Core"],
          regression: "Marching intervals",
          progression: "Add 10 seconds per round"
        })
      ]
    },
    {
      name: "Strength Training",
      exercises: recovery
        ? [
            exercisePlanItem({
              name: "Tempo mobility squat",
              category: "Strength Training",
              reps: "6-8 slow reps",
              sets: 2,
              rest: 45,
              week,
              explanation: "Practices joint positions without high training stress.",
              cues: ["Sit back", "Knees track toes", "Stand tall"],
              mistakes: ["Bouncing", "Folding chest"],
              level: "Easy",
              equipment: ["None"],
              muscles: ["Quads", "Glutes", "Mobility"],
              regression: "Chair squat",
              progression: "Pause squat"
            })
          ]
        : [
            exercisePlanItem({
              name: "Incline push-up",
              category: "Strength Training",
              reps,
              sets,
              rest: 60 + intensity * 10,
              week,
              explanation: "Main push pattern for chest, shoulders, triceps, and braced body line.",
              cues: ["Shoulder, hip, ankle in one line", "Elbows 30-45 degrees", "Only count full controlled range"],
              mistakes: ["Hips sagging", "Hands too wide", "Half reps"],
              level: difficulty,
              circuit: dayIndex % 2 === 0,
              rounds: dayIndex % 2 === 0 ? 3 : 1,
              equipment: ["Chair"],
              muscles: ["Chest", "Triceps", "Core"],
              regression: "Wall push-up",
              progression: "Standard push-up"
            }),
            exercisePlanItem({
              name: dayIndex % 3 === 0 ? "Reverse lunge drive" : "Squat to calf raise",
              category: "Strength Training",
              reps,
              sets,
              rest: 60,
              week,
              explanation: "Develops lower-body strength, knee control, and athletic endurance.",
              cues: ["Knees track toes", "Control down", "Drive through the foot"],
              mistakes: ["Knee collapse", "Rushed depth", "Leaning too far"],
              level: difficulty,
              equipment: ["None"],
              muscles: ["Quads", "Glutes", "Calves"],
              regression: "Supported chair squat",
              progression: "Tempo squat or lunge hop"
            })
          ]
    },
    {
      name: "Core",
      exercises: [
        exercisePlanItem({
          name: dayIndex % 2 ? "Hollow body hold" : "Plank shoulder tap",
          category: "Core",
          duration: recovery ? 8 : 8 + intensity * 2,
          reps: dayIndex % 2 ? "20-35s holds" : "16-24 taps",
          sets: recovery ? 2 : sets,
          rest: 45,
          week,
          explanation: "Builds anti-extension control so push-ups, squats, and cardio stay aligned.",
          cues: ["Ribs down", "Hips quiet", "Breathe steadily"],
          mistakes: ["Arching lower back", "Rotating hips", "Holding breath"],
          level: difficulty,
          equipment: ["Mat"],
          muscles: ["Abs", "Obliques", "Shoulders"],
          regression: "Dead bug",
          progression: "Long-lever plank"
        })
      ]
    },
    {
      name: "Cool Down",
      exercises: [
        exercisePlanItem({
          name: "Mobility downshift",
          category: "Cool Down",
          duration: 5,
          rest: 10,
          week,
          explanation: "Lowers heart rate and restores hips, chest, and spine after training.",
          cues: ["Slow exhales", "No forcing stretches", "Hold relaxed positions"],
          mistakes: ["Skipping cooldown", "Stretching aggressively"],
          level: "Easy",
          equipment: ["Mat"],
          muscles: ["Hips", "Chest", "Back"],
          regression: "Breathing only",
          progression: "Add longer hip flexor hold"
        })
      ]
    }
  ];
  const estimatedCalories = sections.flatMap((section) => section.exercises).reduce((sum, item) => sum + item.estimatedCalories, 0);
  return {
    id: `week-${week}-day-${dayIndex + 1}`,
    dayIndex,
    dayName,
    focus,
    phase,
    duration,
    difficulty,
    recovery,
    completed: false,
    estimatedCalories,
    sections
  };
}

function generateWorkoutPlanForUser(profile = state.selected, metrics = state.metrics) {
  const daysPerWeek = workoutDaysPerWeek(profile);
  const phaseByWeek = (week) => (week <= 4 ? "Foundation" : week <= 8 ? "Build" : "Performance");
  const startDate = todayKey();
  const weeks = Array.from({ length: 12 }, (_, weekIndex) => {
    const week = weekIndex + 1;
    const phase = phaseByWeek(week);
    const days = WEEK_LABELS.map((dayName, dayIndex) => {
      const isRest = dayIndex >= daysPerWeek;
      const recovery = dayIndex === Math.min(daysPerWeek - 1, 5);
      return isRest
        ? {
            id: `week-${week}-day-${dayIndex + 1}`,
            dayIndex,
            dayName,
            focus: "Rest and walking",
            phase,
            duration: 20,
            difficulty: "Recovery",
            recovery: true,
            completed: false,
            estimatedCalories: 70,
            sections: [
              {
                name: "Cool Down",
                exercises: [
                  exercisePlanItem({
                    name: "Easy walk and breathing",
                    category: "Cool Down",
                    duration: 20,
                    rest: 0,
                    week,
                    explanation: "Recovery day to absorb training and keep movement consistent.",
                    cues: ["Keep it easy", "Relax shoulders"],
                    mistakes: ["Turning rest into hard cardio"],
                    level: "Easy",
                    muscles: ["Recovery"],
                    regression: "Breathing reset",
                    progression: "Longer walk"
                  })
                ]
              }
            ]
          }
        : buildSessionForDay({ week, dayIndex, dayName, phase, profile, metrics, recovery });
    });
    return {
      week,
      phase,
      focus: `${phase} calisthenics transformation`,
      overload: week <= 4 ? "Learn positions and finish clean reps." : week <= 8 ? "Add sets, density, and harder angles." : "Peak with stricter tempo and retesting.",
      days
    };
  });
  return {
    id: `plan-${Date.now()}`,
    version: 1,
    createdAt: new Date().toISOString(),
    startDate,
    durationWeeks: 12,
    daysPerWeek,
    goal: profile.mainGoal,
    level: levelLabel(),
    summary: `12-week ${profile.mainGoal.toLowerCase()} plan using calisthenics, stamina, core, mobility, and recovery logic.`,
    weeks
  };
}

function getWorkoutPlan() {
  if (!state.workoutPlan) {
    state.workoutPlan = generateWorkoutPlanForUser(state.selected, state.metrics);
    saveCurrentUserData();
  }
  return state.workoutPlan;
}

function planCurrentContext(plan = getWorkoutPlan(), date = new Date()) {
  const start = dateFromKey(plan.startDate || todayKey());
  const diffDays = Math.max(0, Math.floor((startOfDay(date).getTime() - startOfDay(start).getTime()) / 86400000));
  const weekIndex = clamp(Math.floor(diffDays / 7), 0, plan.weeks.length - 1);
  const dayIndex = (date.getDay() + 6) % 7;
  const week = plan.weeks[weekIndex];
  return {
    weekIndex,
    weekNumber: weekIndex + 1,
    dayIndex,
    dayName: WEEK_LABELS[dayIndex],
    week,
    session: week.days[dayIndex] || week.days[0]
  };
}

function currentPlanExercise() {
  const session = planCurrentContext(getWorkoutPlan()).session;
  const section = session.sections[state.liveWorkout.currentSectionIndex] || session.sections.find((item) => item.exercises?.length);
  return section?.exercises?.[state.liveWorkout.currentExerciseIndex] || session.sections.flatMap((item) => item.exercises || [])[0] || null;
}

function currentExercise() {
  const planned = state.workoutPlan ? currentPlanExercise() : null;
  if (planned?.name) return { ...exercises[0], name: planned.name, rules: planned.coachingCues || exercises[0].rules, regression: planned.regression || exercises[0].regression };
  return dailySession().strength[0] || exercises[0];
}

function fatigueStatus() {
  if (state.form < 80) return { label: "High fatigue", action: "Auto add 30s rest and regress the next set." };
  if (state.form < 87 || state.timer < 10) return { label: "Watch fatigue", action: "Slow tempo and keep rest flexible." };
  return { label: "Stable", action: "Stay on plan and progress only after the gate is met." };
}

function renderTop(theme = "dark") {
  const initials = escapeHtml(state.account?.initials || "ID");
  return `
    <div class="top-row app-header ${theme}">
      <button class="header-icon-button profile-nav-button" data-action="${state.account ? "profile" : "show-login"}" aria-label="${state.account ? "Open account menu" : "Log in"}">
        <span class="profile-avatar-icon">${state.account ? initials : ""}</span>
      </button>
      <div class="brand-mark">AI</div>
      <button class="header-icon-button support-nav-button" data-action="open-support" aria-label="Open customer support">
        <span class="support-headset-icon"><i></i><b></b></span>
      </button>
    </div>
  `;
}

function accountSheet() {
  const account = state.account || createLocalAccount();
  const summary = dashboardSummary();
  const rows = [
    ["My Profile", "account"],
    ["Edit Fitness Information", "onboarding"],
    ["My 3-Month Workout Plan", "plan"],
    ["Workout History", "daily"],
    ["Progress Tracking", "progress"],
    ["Body Measurements", "account"],
    ["Achievements / Badges", "account"],
    ["Calories & Activity Stats", "daily"],
    ["AI Coach Preferences", "live"],
    ["Voice Settings", "live"],
    ["Reminder Settings", "account"],
    ["Dark Mode", "account"],
    ["Connected Devices / Wearables", "account"],
    ["Data Backup / Restore", "account"],
    ["Settings", "account"],
    ["Notifications", "account"],
    ["Privacy", "account"],
    ["Help", "support"],
    ["About", "account"]
  ];
  return `
    <div class="account-overlay" data-action="close-account">
      <section class="account-sheet" role="dialog" aria-label="Account profile">
        <div class="sheet-handle"></div>
        <div class="account-head">
          <div class="account-avatar">${escapeHtml(account.initials || initialsFromName(account.name || "Sumanth"))}</div>
          <div>
            <span>Fitness account</span>
            <strong>${escapeHtml(account.name || "Sumanth")}</strong>
            <p>${escapeHtml(state.selected.mainGoal)} | ${escapeHtml(state.selected.fitnessLevel)} | ${summary.streak} day streak</p>
          </div>
          <button class="sheet-close" data-action="close-account" aria-label="Close">X</button>
        </div>
        <div class="account-quick-stats">
          ${summaryTile("Goal", state.selected.mainGoal)}
          ${summaryTile("Level", state.selected.fitnessLevel)}
          ${summaryTile("Week", `${summary.goalCompletion}%`)}
        </div>
        <div class="account-menu-list">
          ${rows
            .map(
              ([label, target]) => `
              <button class="account-row" data-action="account-menu-item" data-target="${target}">
                <span>${label}</span>
                <strong>${target === "plan" ? "Open" : target === "support" ? "Help" : "View"}</strong>
              </button>`
            )
            .join("")}
        </div>
        <button class="danger-button" data-action="logout">Log out</button>
      </section>
    </div>
  `;
}

function renderWelcome() {
  const isForm = state.authMode === "login" || state.authMode === "create";
  const title = state.authMode === "login" ? "Log in to your coaching plan" : "Create your coaching account";
  const copy = state.authMode === "login"
    ? "Use your saved username and password. Your onboarding answers and 3-month plan load automatically."
    : "Create a private local account first. After that, onboarding is asked once and your plan is saved.";
  return `
    <section class="screen dark">
      ${renderTop()}
      <h1 class="hero-title">${isForm ? title : "Hello, I'm your personal AI coach."}</h1>
      <p class="hero-copy">
        ${isForm ? copy : "Create an account, answer onboarding once, then train from your saved dashboard, daily tracker, 3-month plan, and live AI coach."}
      </p>
      <div class="orbital-card">
        <div class="avatar-figure">
          <span class="head"></span>
          <span class="body"></span>
          <span class="arm-l"></span>
          <span class="arm-r"></span>
          <span class="leg-l"></span>
          <span class="leg-r"></span>
        </div>
        <div class="metric-ribbon">
          <div><strong>Live</strong><span>pose coach</span></div>
          <div><strong>3x</strong><span>daily phases</span></div>
          <div><strong>12w</strong><span>plan</span></div>
        </div>
      </div>
      ${
        isForm
          ? authForm()
          : `<div class="auth-choice-grid">
              <button class="primary-button" data-action="show-create-account">Create Account</button>
              <button class="secondary-button login-button" data-action="show-login">Login</button>
            </div>`
      }
    </section>
  `;
}

function authForm() {
  const isCreate = state.authMode === "create";
  return `
    <form class="auth-form" data-action="${isCreate ? "create-account" : "login-account"}">
      <label>
        <span>Username</span>
        <input data-action="auth-input" data-key="username" value="${escapeHtml(state.authDraft.username)}" autocomplete="username" placeholder="your username" />
      </label>
      <label>
        <span>Password</span>
        <input data-action="auth-input" data-key="password" type="password" value="${escapeHtml(state.authDraft.password)}" autocomplete="${isCreate ? "new-password" : "current-password"}" placeholder="6+ characters" />
      </label>
      ${state.authError ? `<p class="auth-error">${escapeHtml(state.authError)}</p>` : ""}
      <button class="primary-button" data-action="${isCreate ? "create-account" : "login-account"}" type="submit">
        ${isCreate ? "Create Account" : "Login"}
      </button>
      <button class="secondary-button login-button" data-action="auth-back" type="button">Back</button>
    </form>
  `;
}

function singleChoiceGrid(step) {
  return `
    <div class="choice-grid">
      ${step.options.map((option) => choiceButton(step.key, option, state.selected[step.key] === option)).join("")}
    </div>
  `;
}

function multiChoiceGrid(step) {
  const selected = selectedList(step.key);
  return `
    <div class="chip-grid">
      ${step.options
        .map(
          (option) => `
        <button class="chip ${selected.includes(option) ? "selected" : ""}"
          data-action="toggle-chip"
          data-key="${step.key}"
          data-value="${option}"
          data-multi="true">
          ${option}
        </button>`
        )
        .join("")}
    </div>
  `;
}

function choiceButton(key, option, active) {
  return `
    <button class="choice-card ${active ? "selected" : ""}" data-action="select-option" data-key="${key}" data-value="${option}">
      <span>${option}</span>
    </button>
  `;
}

function genderStep() {
  return `
    <div class="gender-grid">
      ${["Male", "Female"]
        .map(
          (gender) => `
        <button class="gender-card ${state.selected.gender === gender ? "selected" : ""}"
          data-action="select-option" data-key="gender" data-value="${gender}">
          <div class="ai-person ${gender.toLowerCase()}">
            <span class="person-head"></span>
            <span class="person-torso"></span>
            <span class="person-arm left"></span>
            <span class="person-arm right"></span>
            <span class="person-leg left"></span>
            <span class="person-leg right"></span>
          </div>
          <strong>${gender}</strong>
          <small>AI generated coach profile</small>
        </button>`
        )
        .join("")}
    </div>
  `;
}

function shapeStep(step) {
  const shapeCopy = {
    Medium: "Balanced frame",
    Flabby: "Softer midsection",
    Skinny: "Narrow build",
    Muscular: "Defined build"
  };
  return `
    <div class="body-grid">
      ${step.options
        .map((shape) => shapeCard(step.key, shape, shapeCopy[shape], state.selected[step.key] === shape))
        .join("")}
    </div>
  `;
}

function desiredShapeStep() {
  const shapes = [
    ["Lean", "Slim and light", "28px"],
    ["Toned", "Firm and balanced", "34px"],
    ["Fit", "Athletic everyday", "39px"],
    ["Curvy", "Defined curves", "46px"],
    ["Muscular", "Strong shape", "50px"],
    ["Extra muscular", "Maximum definition", "56px"]
  ];
  return `
    <div class="body-grid six-grid">
      ${shapes
        .map(([shape, copy, torso]) => shapeCard("desiredShape", shape, copy, state.selected.desiredShape === shape, torso))
        .join("")}
    </div>
  `;
}

function shapeCard(key, name, copy, active, torso = "38px") {
  return `
    <button class="body-card ${active ? "selected" : ""}" data-action="select-option" data-key="${key}" data-value="${name}">
      <div class="silhouette" style="--torso:${torso}"></div>
      <span>${name}</span>
      <small>${copy}</small>
    </button>
  `;
}

function ageStep() {
  return rangeCard({
    label: "Age",
    value: state.metrics.age,
    display: `${state.metrics.age} years`,
    min: 13,
    max: 80,
    key: "age"
  });
}

function heightStep() {
  const isCm = state.metrics.heightUnit === "cm";
  const value = isCm ? state.metrics.height : Math.round(state.metrics.height / 2.54);
  return `
    ${unitToggle("heightUnit", ["cm", "ft/in"], state.metrics.heightUnit)}
    ${rangeCard({
      label: "Height",
      value,
      display: formatHeight(state.metrics.height),
      min: isCm ? 130 : 51,
      max: isCm ? 220 : 87,
      key: "height",
      unitKind: "height"
    })}
  `;
}

function weightStep() {
  const isKg = state.metrics.weightUnit === "kg";
  const value = displayWeight(state.metrics.weight);
  return `
    ${unitToggle("weightUnit", ["kg", "lb"], state.metrics.weightUnit)}
    ${rangeCard({
      label: "Current weight",
      value,
      display: `${value} ${state.metrics.weightUnit}`,
      min: isKg ? 35 : 77,
      max: isKg ? 180 : 397,
      key: "weight",
      unitKind: "weight"
    })}
    ${bmiCard()}
  `;
}

function targetWeightStep() {
  const isKg = state.metrics.weightUnit === "kg";
  const value = displayWeight(state.metrics.targetWeight);
  const insight = targetWeightInsight();
  return `
    ${unitToggle("weightUnit", ["kg", "lb"], state.metrics.weightUnit)}
    ${rangeCard({
      label: "Target weight",
      value,
      display: `${value} ${state.metrics.weightUnit}`,
      min: isKg ? 35 : 77,
      max: isKg ? 180 : 397,
      key: "targetWeight",
      unitKind: "weight"
    })}
    <div class="insight-card goal-card">
      <span class="insight-dot"></span>
      <div>
        <strong>${insight.label}</strong>
        <p class="muted">${insight.copy}</p>
      </div>
    </div>
  `;
}

function bellyStep() {
  const bellies = [
    ["Normal belly", "Balanced waist"],
    ["Chubby belly", "Softer lower belly"],
    ["Alcohol belly", "Rounder upper belly"],
    ["Stressed-out belly", "Tense and bloated"]
  ];
  return `
    <div class="body-grid">
      ${bellies
        .map(
          ([belly, copy]) => `
          <button class="body-card belly-card ${state.selected.bellyType === belly ? "selected" : ""}"
            data-action="select-option" data-key="bellyType" data-value="${belly}">
            <div class="belly-figure ${belly.toLowerCase().replaceAll(" ", "-")}"></div>
            <span>${belly}</span>
            <small>${copy}</small>
          </button>`
        )
        .join("")}
    </div>
  `;
}

function roleStep() {
  const roles = [
    "Student",
    "Full-time employee",
    "Part-time worker",
    "Freelancer",
    "Homemaker",
    "Business owner",
    "Shift worker",
    "Exploring new chances",
    "On a break",
    "Entering a new life stage",
    "Other"
  ];
  return `
    <div class="choice-grid role-grid">
      ${roles.map((role) => choiceButton("currentRole", role, state.selected.currentRole === role)).join("")}
    </div>
  `;
}

function injuriesStep() {
  const injuries = ["None", "Pins or numbness", "Shoulder", "Wrist", "Knee", "Ankle", "Lower back"];
  return `
    <div class="chip-grid">
      ${injuries
        .map(
          (injury) => `<button class="chip ${selectedList("injuries").includes(injury) ? "selected" : ""}"
            data-action="toggle-injury" data-value="${injury}">${injury}</button>`
        )
        .join("")}
    </div>
  `;
}

function injuryFeedbackStep() {
  const injuries = selectedList("injuries").filter((item) => item !== "None");
  const title = injuries.length === 0 ? "No recent injury flags" : injuries.length === 1 ? `${injuries[0]}-aware plan` : "Multi-area safety plan";
  const copy =
    injuries.length === 0
      ? "Great. The coach will still run camera calibration and stop if sharp pain appears during a set."
      : injuries.length === 1
        ? `Your warm-up will protect the ${injuries[0].toLowerCase()} area, avoid risky angles, and start with lower-impact progressions.`
        : `The coach will lower starting intensity, extend warm-ups, and avoid advanced moves that stress ${injuries.join(", ").toLowerCase()}.`;
  return `
    <div class="insight-card safety-card">
      <span class="insight-dot"></span>
      <div>
        <strong>${title}</strong>
        <p class="muted">${copy}</p>
      </div>
    </div>
    <div class="choice-grid mini-summary">
      <div class="summary-pill"><strong>Warm-up</strong><span>${injuries.length ? "Joint-care" : "Standard"}</span></div>
      <div class="summary-pill"><strong>Intensity</strong><span>${injuries.length > 1 ? "Low start" : "Adaptive"}</span></div>
      <div class="summary-pill"><strong>Rest</strong><span>${injuries.length ? "More recovery" : "Coach decides"}</span></div>
    </div>
  `;
}

function timelineStep() {
  const estimate = changeEstimate();
  return `
    <div class="timeline-card">
      <span>Expected visible change</span>
      <strong>${estimate.range}</strong>
      <p>${estimate.copy}</p>
    </div>
    <div class="readiness-breakdown">
      ${metricPill("Goal", state.selected.mainGoal)}
      ${metricPill("Frequency", state.selected.workoutFrequency)}
      ${metricPill("Level", state.selected.fitnessLevel)}
    </div>
  `;
}

function renderStepContent(step) {
  if (step.type === "gender") return genderStep();
  if (step.type === "single") return singleChoiceGrid(step);
  if (step.type === "multi") return multiChoiceGrid(step);
  if (step.type === "shape") return shapeStep(step);
  if (step.type === "desired-shape") return desiredShapeStep();
  if (step.type === "age") return ageStep();
  if (step.type === "height") return heightStep();
  if (step.type === "weight") return weightStep();
  if (step.type === "target-weight") return targetWeightStep();
  if (step.type === "belly") return bellyStep();
  if (step.type === "role") return roleStep();
  if (step.type === "injuries") return injuriesStep();
  if (step.type === "injury-feedback") return injuryFeedbackStep();
  if (step.type === "timeline") return timelineStep();
  return "";
}

function unitToggle(key, options, selected) {
  return `
    <div class="unit-toggle" role="group" aria-label="${key}">
      ${options
        .map(
          (option) => `<button class="${selected === option ? "selected" : ""}"
            data-action="unit-toggle" data-key="${key}" data-value="${option}">${option}</button>`
        )
        .join("")}
    </div>
  `;
}

function rangeCard({ label, value, display, min, max, key, unitKind = "" }) {
  return `
    <div class="range-card">
      <div class="range-head">
        <span>${label}</span>
        <strong>${display}</strong>
      </div>
      <input type="range" min="${min}" max="${max}" value="${value}"
        data-action="range-metric" data-key="${key}" data-unit-kind="${unitKind}" />
      <div class="scale-ticks"><span>${min}</span><span>${Math.round((min + max) / 2)}</span><span>${max}</span></div>
    </div>
  `;
}

function formatHeight(cm) {
  if (state.metrics.heightUnit === "cm") return `${cm} cm`;
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)}'${inches % 12}"`;
}

function displayWeight(kg) {
  return state.metrics.weightUnit === "kg" ? Math.round(kg) : Math.round(kg * 2.20462);
}

function bmiValue() {
  const heightM = state.metrics.height / 100;
  if (!heightM) return 0;
  return state.metrics.weight / (heightM * heightM);
}

function bmiCard() {
  const bmi = bmiValue();
  const label = bmi < 18.5 ? "Underweight" : bmi < 25 ? "Healthy range" : bmi < 30 ? "Overweight" : "High BMI";
  return `
    <div class="bmi-card">
      <span>Current BMI</span>
      <strong>${bmi.toFixed(1)}</strong>
      <small>${label}</small>
    </div>
  `;
}

function targetWeightInsight() {
  const diff = Math.abs(state.metrics.weight - state.metrics.targetWeight);
  if (diff < 2) {
    return {
      label: "Maintenance goal",
      copy: "Your target is very close to your current weight, so the plan will focus on body composition and consistency."
    };
  }
  if (diff <= 6) {
    return {
      label: "Achievable goal",
      copy: "This looks realistic with steady weekly workouts and recovery reminders."
    };
  }
  if (diff <= 12) {
    return {
      label: "Moderate challenge",
      copy: "This can work, but the app should pace progress over several phases instead of rushing the change."
    };
  }
  return {
    label: "Challenging goal",
    copy: "This goal needs a longer plan, careful recovery, and progress checkpoints to keep it safe."
  };
}

function changeEstimate() {
  const weightDiff = Math.abs(state.metrics.weight - state.metrics.targetWeight);
  const injuryDelay = selectedList("injuries").filter((item) => item !== "None").length * 2;
  const levelDelay = state.selected.fitnessLevel === "Beginner" ? 4 : state.selected.fitnessLevel === "Intermediate" ? 2 : 0;
  const targetDelay = ["Muscular", "Extra muscular"].includes(state.selected.desiredShape) ? 6 : 0;
  const baseWeeks = clamp(Math.round(weightDiff * 1.2 + injuryDelay + levelDelay + targetDelay), 6, 32);
  const range = `${baseWeeks}-${baseWeeks + 4} weeks`;
  return {
    range,
    copy: `With ${state.selected.workoutFrequency.toLowerCase()}, your first noticeable changes should be realistic around this window. The timeline becomes longer if pain flags appear or sleep/recovery drops.`
  };
}

function renderAssessment() {
  const step = steps[state.step];
  const progress = Math.round(((state.step + 1) / steps.length) * 100);
  const content = renderStepContent(step);

  return `
    <section class="screen light onboarding-screen">
      <div class="top-row">
        <button class="ghost-icon" data-action="back-home" aria-label="Back">BK</button>
        <span class="muted">Step ${state.step + 1} of ${steps.length}</span>
      </div>
      <div class="progress-rail"><div class="progress-fill" style="width:${progress}%"></div></div>
      <h1 class="question-title">${step.title}</h1>
      <p class="question-copy">${step.copy}</p>
      <div class="step-content">
        ${content}
      </div>
      <div class="step-actions">
        <button class="secondary-button" data-action="prev-step">Back</button>
        <button class="primary-button" data-action="next-step">${state.step === steps.length - 1 ? "Generate plan" : "Continue"}</button>
      </div>
    </section>
  `;
}

function renderPlanReady() {
  const score = readinessScore();
  const plan = prescription();
  const screen = screeningStatus();
  return `
    <section class="screen light">
      <div class="top-row">
        <div class="brand-mark">AI</div>
        <button class="ghost-icon" data-action="go-home">OK</button>
      </div>
      <p class="home-greeting">Plan generated from your answers</p>
      <h1 class="home-title">${state.selected.planLength} calisthenics plan</h1>
      <div class="readiness-card">
        <span>Readiness score</span>
        <strong>${score}</strong>
        <p>Start level: ${plan.level}. ${screen.label}. Progression unlocks after ${plan.progressionGate}.</p>
      </div>
      <div class="readiness-breakdown">
        ${metricPill("Strength", baselineScores().strength)}
        ${metricPill("Stamina", baselineScores().stamina)}
        ${metricPill("Rest", `${plan.restSec}s`)}
      </div>
      <h2 class="section-title">Daily workout structure</h2>
      <div class="phase-list">
        ${phaseRow("01", "Warm-up and mobility", "Joint prep, breath, light cardio", `${plan.warmupMin} min`)}
        ${phaseRow("02", "Stamina and endurance", "Intervals with fatigue-based rest", `${plan.enduranceMin} min`)}
        ${phaseRow("03", "Strength skill work", `${plan.sets} sets, ${plan.reps} reps, form-gated`, `${plan.strengthMin} min`)}
      </div>
      <button class="primary-button" style="margin-top:18px" data-action="go-home">Open dashboard</button>
    </section>
  `;
}

function metricPill(label, value) {
  return `
    <div class="mini-metric light-metric">
      <strong>${value}</strong>
      <span>${label}</span>
    </div>
  `;
}

function phaseRow(num, title, copy, time) {
  return `
    <div class="phase-row">
      <div class="phase-badge">${num}</div>
      <div><h3>${title}</h3><p>${copy}</p></div>
      <strong>${time}</strong>
    </div>
  `;
}

function dashboardMetric(value, label, tone = "teal") {
  return `
    <div class="dashboard-metric">
      <span class="metric-dot ${tone}"></span>
      <strong>${value}</strong>
      <small>${label}</small>
    </div>
  `;
}

function progressRing(value, label) {
  return `
    <div class="progress-ring">
      <div>
        <strong>${value}%</strong>
        <span>${label}</span>
      </div>
    </div>
  `;
}

function weekStrip(summary) {
  return `
    <div class="week-strip">
      ${summary.days
        .map((day) => {
          const active = summary.activeWeekDays.has(day.key);
          const today = summary.todayKey === day.key;
          const missed = day.date < summary.today && !active;
          return `
            <div class="week-pill ${active ? "done" : ""} ${today ? "today" : ""} ${missed ? "missed" : ""}">
              <strong>${day.label}</strong>
              <span>${active ? "Done" : missed ? "Miss" : today ? "Today" : "--"}</span>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function focusCard(title, value, copy) {
  return `
    <article class="focus-card">
      <span>${title}</span>
      <strong>${escapeHtml(value)}</strong>
      <p>${copy}</p>
    </article>
  `;
}

function miniBarChart(values, labels, unit, colorClass) {
  const max = Math.max(1, ...values);
  return `
    <div class="mini-bars">
      ${values
        .map(
          (value, index) => `
            <div class="mini-bar">
              <div class="mini-bar-track"><span class="${colorClass}" style="height:${Math.max(8, Math.round((value / max) * 86))}px"></span></div>
              <strong>${value ? `${Math.round(value)}${unit}` : "-"}</strong>
              <small>${labels[index]}</small>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function breakdownCard(title, values) {
  const entries = Object.entries(values).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const total = Math.max(1, entries.reduce((sum, [, value]) => sum + value, 0));
  return `
    <article class="analytics-card wide">
      <h3>${title}</h3>
      ${entries
        .map(
          ([label, value]) => `
            <div class="breakdown-row">
              <span>${escapeHtml(label)}</span>
              <div><b style="width:${Math.max(12, Math.round((value / total) * 100))}%"></b></div>
              <strong>${value}</strong>
            </div>
          `
        )
        .join("")}
    </article>
  `;
}

function expandedHomeDashboard(summary, score) {
  return `
    <section class="expanded-dashboard">
      <div class="section-row">
        <h2 class="section-title">Training analytics</h2>
        <span class="tag">${summary.consistency}% consistent</span>
      </div>
      <div class="analytics-grid">
        <article class="analytics-card">
          <span>Weekly consistency</span>
          <strong>${summary.consistency}%</strong>
          <p>${summary.activeWeekDays.size} active days so far. ${summary.missed.length ? `${summary.missed.join(", ")} missed.` : "No missed days this week."}</p>
        </article>
        <article class="analytics-card">
          <span>Monthly goal</span>
          <strong>${summary.monthlyCompletion}%</strong>
          <p>Progress is tied to active workout days, not random totals.</p>
        </article>
      </div>
      <article class="analytics-card wide">
        <h3>Workout history by day</h3>
        ${miniBarChart(summary.durationByDay, WEEK_LABELS, "m", "teal")}
      </article>
      <article class="analytics-card wide">
        <h3>Calories and effort trend</h3>
        ${miniBarChart(summary.caloriesByDay, WEEK_LABELS, "k", "amber")}
      </article>
      ${breakdownCard("Workout type breakdown", summary.typeBreakdown)}
      ${breakdownCard("Muscle groups trained", summary.muscleGroups)}
      <div class="analytics-grid">
        <article class="analytics-card">
          <span>Personal record</span>
          <strong>${summary.bestDuration}m</strong>
          <p>Longest session. Best calorie burn: ${summary.bestCalories} kcal.</p>
        </article>
        <article class="analytics-card">
          <span>Readiness</span>
          <strong>${score}%</strong>
          <p>The coach increases load when clean reps and recovery stay stable.</p>
        </article>
      </div>
      <article class="narrative-card">
        <h3>Coach summary</h3>
        <p>You are building a useful base: ${summary.streak} days on the current streak, ${summary.goalCompletion}% of this week's target complete, and ${Math.round(summary.totalDuration / 60)} total training hours logged. Next focus: protect consistency first, then add intensity only where form stays clean.</p>
      </article>
      <article class="analytics-card wide">
        <h3>Recent workout session details</h3>
        ${(summary.todayActivities.length ? summary.todayActivities : [summary.recent])
          .filter(Boolean)
          .map(
            (item) => `
              <div class="session-row">
                <div>
                  <strong>${escapeHtml(item.name)}</strong>
                  <span>${formatShortDate(item.date)} | ${escapeHtml(item.startTime)} - ${escapeHtml(item.endTime)}</span>
                  <p>${escapeHtml(item.summary)}</p>
                </div>
                <em>${item.duration}m</em>
              </div>
            `
          )
          .join("")}
      </article>
    </section>
  `;
}

function renderHome() {
  const score = readinessScore();
  const plan = prescription();
  const session = dailySession();
  const summary = dashboardSummary();
  const name = escapeHtml(state.account?.name || "Coach");
  const liveLabel = hasPausedLiveSession() ? "Resume live AI coach" : "Start live AI coach";
  return `
    <section class="screen light">
      ${renderTop("light")}
      <p class="home-greeting">Welcome back, ${name}</p>
      <h1 class="home-title">Your training dashboard</h1>
      <div class="dashboard-card">
        <div class="dashboard-head">
          <div>
            <span class="dash-eyebrow">This week</span>
            <h2>${summary.goalCompletion}% goal progress</h2>
          </div>
          ${progressRing(summary.goalCompletion, "weekly goal")}
        </div>
        <div class="dashboard-metric-grid">
          ${dashboardMetric(summary.totalWorkoutDays, "workout days", "mint")}
          ${dashboardMetric(summary.streak, "day streak", "amber")}
          ${dashboardMetric(summary.workoutsCompleted, "workouts", "teal")}
          ${dashboardMetric(`${Math.round(summary.totalDuration / 60)}h`, "total time", "blue")}
        </div>
        ${weekStrip(summary)}
        <div class="focus-grid">
          ${focusCard("Recently completed", summary.recent?.name || "No session yet", summary.recent ? `${formatShortDate(summary.recent.date)} | ${summary.recent.duration} min | ${summary.recent.calories || estimatedCalories(summary.recent.name, summary.recent.duration)} kcal` : "Log the first session to unlock insights.")}
          ${focusCard("Up next", summary.plannedWorkout.name, `${summary.plannedWorkout.time} | ${summary.plannedWorkout.copy}`)}
        </div>
        <div class="goal-progress">
          <div><span style="width:${summary.goalCompletion}%"></span></div>
          <small>${summary.activeWeekDays.size}/${summary.weeklyTarget} active days | ${Math.round(summary.totalCalories / 100) / 10}k kcal | monthly ${summary.monthlyCompletion}% | body ${state.metrics.weight} -> ${state.metrics.targetWeight} ${state.metrics.weightUnit}</small>
        </div>
        <button class="expand-button" data-action="toggle-dashboard">${state.dashboardExpanded ? "Collapse dashboard" : "View more analytics"}</button>
      </div>
      <button class="primary-button plan-launch-button" data-action="open-plan">View My 3-Month Workout Plan</button>
      ${state.dashboardExpanded ? expandedHomeDashboard(summary, score) : ""}
      <div class="coach-chip-row">
        <span>${plan.weeklyCardioTarget}</span>
        <span>${plan.weeklyStrengthDays} strength days</span>
        <span>${evidenceModel.noviceRepRange} rep base</span>
      </div>
      <h2 class="section-title">Today's session</h2>
      <div class="phase-list">
        ${phaseRow("WU", "Dynamic warm-up", session.warmup.slice(1).join(", "), `${plan.warmupMin}m`)}
        ${phaseRow("EN", session.stamina.name, `${session.stamina.note} Rest adapts to breath and form.`, `${plan.enduranceMin}m`)}
        ${phaseRow("ST", "Strength block", session.strength.map((item) => item.name).join(", "), `${plan.strengthMin}m`)}
      </div>
      <button class="primary-button" style="margin-top:16px" data-action="start-live">${liveLabel}</button>
      ${bottomNav()}
    </section>
  `;
}

function renderPlan() {
  const plan = getWorkoutPlan();
  const context = planCurrentContext(plan);
  const session = context.session;
  const weekRange = `${formatShortDate(keyForDate(addDays(dateFromKey(plan.startDate), context.weekIndex * 7)))} - ${formatShortDate(keyForDate(addDays(dateFromKey(plan.startDate), context.weekIndex * 7 + 6)))}`;
  const allExercises = session.sections.flatMap((section) => section.exercises || []);
  return `
    <section class="screen light">
      ${renderTop("light")}
      <p class="home-greeting">Personalized plan</p>
      <h1 class="home-title">Your 3-month workout plan</h1>
      <section class="plan-hero-card">
        <div>
          <span class="dash-eyebrow">Today first</span>
          <h2>${escapeHtml(session.focus)}</h2>
          <p>Week ${context.weekNumber} | ${context.dayName} | ${weekRange}</p>
        </div>
        ${progressRing(session.completed ? 100 : dashboardSummary().goalCompletion, "weekly")}
      </section>
      <div class="plan-summary-grid">
        ${summaryTile("Current week", `Week ${context.weekNumber}`)}
        ${summaryTile("Current day", context.dayName)}
        ${summaryTile("Duration", `${session.duration} min`)}
        ${summaryTile("Calories", `${session.estimatedCalories} kcal`)}
        ${summaryTile("Difficulty", session.difficulty)}
        ${summaryTile("Status", session.completed ? "Completed" : "Planned")}
      </div>
      <div class="plan-tab-row">
        ${planTabButton("today", "Today's workout")}
        ${planTabButton("week", "This week")}
        ${planTabButton("full", "Full 12 weeks")}
      </div>
      <article class="logic-panel plan-coach-note">
        <strong>Coach logic</strong>
        <p>${escapeHtml(plan.summary)} Progression: ${escapeHtml(context.week.overload)} Recovery is protected with lighter mobility/cardio where needed.</p>
        <div class="logic-grid">
          <span>${plan.daysPerWeek} training days/week</span>
          <span>${allExercises.length} exercises today</span>
        </div>
      </article>
      ${state.planView === "today" ? renderTodayPlanSections(session) : ""}
      ${state.planView === "week" ? renderPlanWeek(context.week) : ""}
      ${state.planView === "full" ? renderFullPlan(plan) : ""}
      ${bottomNav()}
    </section>
  `;
}

function planTabButton(view, label) {
  return `<button class="filter-chip ${state.planView === view ? "selected" : ""}" data-action="plan-view" data-view="${view}">${label}</button>`;
}

function renderTodayPlanSections(session) {
  return `
    <section class="plan-section-list">
      ${session.sections.map(planSectionCard).join("")}
    </section>
  `;
}

function planSectionCard(section) {
  const expanded = state.planExpandedSections.has(section.name);
  const minutes = section.exercises.reduce((sum, item) => sum + (item.duration || Math.max(4, item.sets * 3)), 0);
  return `
    <article class="plan-section-card">
      <button class="plan-section-head" data-action="toggle-plan-section" data-section="${section.name}">
        <span>
          <strong>${escapeHtml(section.name)}</strong>
          <em>${section.exercises.length} item${section.exercises.length === 1 ? "" : "s"} | ${minutes} min</em>
        </span>
        <b>${expanded ? "Collapse" : "Expand"}</b>
      </button>
      ${expanded ? `<div class="plan-exercise-list">${section.exercises.map(planExerciseCard).join("")}</div>` : ""}
    </article>
  `;
}

function planExerciseCard(exercise) {
  return `
    <article class="plan-exercise-card">
      <div class="plan-exercise-head">
        <div>
          <span class="dash-eyebrow">${escapeHtml(exercise.category)}</span>
          <h3>${escapeHtml(exercise.name)}</h3>
        </div>
        <strong>${exercise.duration ? `${exercise.duration}m` : `${exercise.sets} sets`}</strong>
      </div>
      <div class="exercise-detail-grid">
        ${summaryTile("Reps / time", exercise.reps || `${exercise.duration} min`)}
        ${summaryTile("Sets", String(exercise.sets))}
        ${summaryTile("Rest", `${exercise.rest}s`)}
        ${summaryTile("Calories", `${exercise.estimatedCalories} kcal`)}
        ${exercise.circuit ? summaryTile("Rounds", String(exercise.rounds)) : ""}
        ${summaryTile("Difficulty", exercise.difficulty)}
      </div>
      <p>${escapeHtml(exercise.explanation)}</p>
      <div class="tag-line">
        ${exercise.targetMuscles.map((item) => `<span class="tag">${escapeHtml(item)}</span>`).join("")}
        ${exercise.equipment.map((item) => `<span class="tag">${escapeHtml(item)}</span>`).join("")}
      </div>
      <div class="cue-grid">
        <div><span>Trainer cues</span><p>${exercise.coachingCues.map(escapeHtml).join(" | ")}</p></div>
        <div><span>Mistakes to avoid</span><p>${exercise.commonMistakes.map(escapeHtml).join(" | ")}</p></div>
        <div><span>Easier version</span><p>${escapeHtml(exercise.regression)}</p></div>
        <div><span>Harder version</span><p>${escapeHtml(exercise.progression)}</p></div>
      </div>
    </article>
  `;
}

function renderPlanWeek(week) {
  return `
    <section class="plan-week-list">
      ${week.days
        .map(
          (day) => `
            <article class="plan-day-card">
              <div>
                <span>${escapeHtml(day.dayName)} | ${escapeHtml(day.difficulty)}</span>
                <strong>${escapeHtml(day.focus)}</strong>
                <p>${day.duration} min | ${day.estimatedCalories} kcal | ${day.completed ? "Completed" : day.recovery ? "Recovery" : "Planned"}</p>
              </div>
              <b>${day.sections.flatMap((section) => section.exercises || []).length}</b>
            </article>
          `
        )
        .join("")}
    </section>
  `;
}

function renderFullPlan(plan) {
  return `
    <section class="full-plan-list">
      ${plan.weeks
        .map(
          (week) => `
            <article class="plan-card">
              <strong>Week ${week.week} | ${escapeHtml(week.phase)}</strong>
              <h3>${escapeHtml(week.focus)}</h3>
              <p>${escapeHtml(week.overload)}</p>
              <div class="tag-line">
                ${week.days.map((day) => `<span class="tag">${day.dayName}: ${escapeHtml(day.focus.split(" ")[0])}</span>`).join("")}
              </div>
            </article>
          `
        )
        .join("")}
    </section>
  `;
}

function renderLibrary() {
  const filters = ["All", "Newbie", "Beginner", "Medium", "Advanced", "Core", "Chest", "Legs", "Stamina"];
  return `
    <section class="screen light">
      <div class="library-head">
        <div>
          <p class="home-greeting">Calisthenics library</p>
          <h1 class="home-title">Practice single exercises.</h1>
        </div>
        <button class="ghost-icon">SO</button>
      </div>
      <div class="search-pill">Search exercise, body part, gear</div>
      <div class="chip-grid" style="margin-top:12px">
        ${filters.map((filter, i) => `<button class="filter-chip ${i === 0 ? "selected" : ""}">${filter}</button>`).join("")}
      </div>
      <div class="exercise-list">
        ${exercises.map(exerciseCard).join("")}
      </div>
      ${bottomNav()}
    </section>
  `;
}

function renderDaily() {
  const summary = dashboardSummary();
  if (!state.dailySelectedDate) state.dailySelectedDate = summary.todayKey;
  if (!state.activityDraft) state.activityDraft = createActivityDraft(state.dailySelectedDate);
  const now = new Date();
  const selected = state.dailySelectedDate;
  const selectedActivities = state.dailyActivities
    .filter((item) => item.date === selected)
    .sort((a, b) => String(b.startTime).localeCompare(String(a.startTime)));
  const days = weekDays(now);
  return `
    <section class="screen light">
      ${renderTop("light")}
      <section class="streak-hero">
        <span class="flame-glow"></span>
        <span class="flame-shape"><i></i></span>
        <div>
          <h1>${summary.streak} Day Streak</h1>
          <p>Workout consistency: ${summary.consistency}%</p>
        </div>
        <strong>ACTIVE</strong>
      </section>
      <section class="week-dashboard-card">
        <div class="week-card-head">
          <div>
            <span class="dash-eyebrow">${now.toLocaleDateString(undefined, { month: "long" })}</span>
            <h2>${formatWeekRange(days)}</h2>
          </div>
          <time>${now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
        </div>
        <p>${now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
        <div class="daily-week-grid">
          ${days
            .map((day) => {
              const active = summary.activeWeekDays.has(day.key);
              const today = day.key === summary.todayKey;
              const missed = day.date < summary.today && !active;
              return `
                <button class="daily-day ${active ? "done" : ""} ${today ? "today" : ""} ${missed ? "missed" : ""} ${selected === day.key ? "selected" : ""}" data-action="select-daily-date" data-date="${day.key}">
                  <span>${day.label}</span>
                  <strong>${day.date.getDate()}</strong>
                </button>
              `;
            })
            .join("")}
        </div>
        <div class="week-legend">
          <span><i style="background:var(--teal)"></i>Completed</span>
          <span><i style="background:var(--mint)"></i>Today</span>
          <span><i style="background:var(--coral)"></i>Missed</span>
        </div>
      </section>
      ${dailySummarySection(selected, selectedActivities, summary)}
      <section class="weight-card">
        <div>
          <span>Today's Weight</span>
          <input data-action="metric" data-key="weight" inputmode="decimal" value="${state.metrics.weight}" aria-label="Today's weight" />
        </div>
        <button class="weight-update-button">Update Weight</button>
      </section>
      ${activityFormSection()}
      ${bottomNav()}
    </section>
  `;
}

function dailySummarySection(selectedDate, activities, summary) {
  const primary = activities[0];
  const title = selectedDate === summary.todayKey ? "Today's activity" : `${formatShortDate(selectedDate)} activity`;
  if (!primary) {
    return `
      <section class="today-summary">
        <div class="section-row">
          <h2 class="section-title">${title}</h2>
          <span class="tag">Planned</span>
        </div>
        <article class="today-workout-card">
          <span>Workout</span>
          <strong>${escapeHtml(summary.plannedWorkout.name)}</strong>
          <p>${summary.plannedWorkout.copy}</p>
        </article>
      </section>
    `;
  }
  return `
    <section class="today-summary">
      <div class="section-row">
        <h2 class="section-title">${title}</h2>
        <span class="tag">Logged</span>
      </div>
      <article class="today-workout-card">
        <span>Workout</span>
        <strong>${escapeHtml(primary.name)}</strong>
        <p>${escapeHtml(primary.summary)}</p>
      </article>
      <div class="today-metric-grid">
        ${summaryTile("Duration", `${primary.duration} min`)}
        ${summaryTile("Calories", `${primary.calories || estimatedCalories(primary.name, primary.duration)} kcal`)}
        ${summaryTile("Started", primary.startTime)}
        ${summaryTile("Ended", primary.endTime)}
        ${summaryTile("Date", formatShortDate(primary.date))}
        ${summaryTile("Type", primary.category)}
      </div>
    </section>
  `;
}

function summaryTile(label, value) {
  return `
    <div class="summary-tile">
      <span>${label}</span>
      <strong>${escapeHtml(value)}</strong>
    </div>
  `;
}

function activityFormSection() {
  return `
    <section class="add-activity-card">
      <div>
        <h3>Add activity quickly</h3>
        <p>Open a focused logging page to backfill any workout from this week.</p>
      </div>
      <button class="primary-button" data-action="begin-add-activity">+ Add New Activity</button>
    </section>
  `;
}

function renderAddActivityPage() {
  const days = weekDays(new Date());
  const draft = state.activityDraft || createActivityDraft(state.dailySelectedDate || todayKey());
  state.activityDraft = draft;
  if (!draft.activity) return renderActivityChooserPage(draft);
  const fields = activityFields(draft.activity);
  const previewCalories = Number(draft.calories) || estimatedCalories(draft.activity, Number(draft.duration) || 30);
  const previewDate = formatShortDate(draft.date);
  return `
    <section class="screen light add-activity-screen">
      <div class="add-page-top">
        <button class="micro-button" data-action="cancel-add-activity">Back</button>
        <span>New activity</span>
      </div>
      <section class="add-activity-hero">
        <span class="dash-eyebrow">Log workout</span>
        <h1>${escapeHtml(draft.activity)}</h1>
        <p>${previewDate} | ${draft.duration || 0} min | ${previewCalories} kcal estimate</p>
      </section>
      <section class="log-section">
        <span class="form-label">Date</span>
        <div class="log-date-grid">
          ${days
            .map(
              (day) => `<button class="log-date-card ${draft.date === day.key ? "active" : ""}" data-action="draft-date" data-date="${day.key}">
                <span>${relativeDateLabel(day.date)}</span>
                <strong>${day.label}</strong>
                <em>${day.date.getDate()}</em>
              </button>`
            )
            .join("")}
        </div>
      </section>
      <section class="log-section">
        <label class="activity-picker-card">
          <span>Activity type</span>
          <button class="selected-activity-button" data-action="choose-activity">
            <strong>${escapeHtml(draft.activity)}</strong>
            <em>Change</em>
          </button>
        </label>
      </section>
      <section class="log-section">
        <div class="section-row">
          <span class="form-label">Details</span>
          <span class="tag">${activityCategory(draft.activity)}</span>
        </div>
        <div class="log-input-grid">
          ${fields.map((field) => draftInput(field, draft)).join("")}
          ${draftInput({ key: "startTime", label: "Started", type: "time", placeholder: "06:15" }, draft)}
          ${draftInput({ key: "endTime", label: "Ended", type: "time", placeholder: "06:50" }, draft)}
        </div>
      </section>
      <section class="activity-preview-card">
        <div>
          <span>Preview</span>
          <strong>${escapeHtml(draft.activity)} on ${previewDate}</strong>
          <p>${draft.duration || 0} minutes${draft.distance ? ` | ${draft.distance} km` : ""}${draft.steps ? ` | ${draft.steps} steps` : ""}${draft.pace ? ` | ${escapeHtml(draft.pace)} pace` : ""}</p>
        </div>
        <em>${previewCalories} kcal</em>
      </section>
      <div class="add-page-actions">
        <button class="secondary-button light-action" data-action="cancel-add-activity">Cancel</button>
        <button class="primary-button" data-action="save-activity">Save Activity</button>
      </div>
    </section>
  `;
}

function renderActivityChooserPage(draft) {
  return `
    <section class="screen light add-activity-screen activity-choice-screen">
      <div class="add-page-top">
        <button class="micro-button" data-action="cancel-add-activity">Back</button>
        <span>Select activity</span>
      </div>
      <section class="add-activity-hero">
        <span class="dash-eyebrow">Add activity</span>
        <h1>What did you do?</h1>
        <p>Choose one activity first. Details appear after selection.</p>
      </section>
      <section class="activity-choice-panel">
        <div class="section-row">
          <span class="form-label">Activities</span>
          <span class="tag">${ACTIVITY_OPTIONS.length} types</span>
        </div>
        <div class="activity-choice-list">
          ${ACTIVITY_OPTIONS.map((activity) => activityChoiceCard(activity, draft.date)).join("")}
        </div>
      </section>
    </section>
  `;
}

function activityChoiceCard(activity, date) {
  return `
    <button class="activity-choice-card" data-action="draft-activity" data-activity="${activity}">
      <span class="activity-choice-icon">${activityIcon(activity)}</span>
      <span class="activity-choice-copy">
        <strong>${escapeHtml(activity)}</strong>
        <em>${activityCategory(activity)} | ${formatShortDate(date)}</em>
      </span>
      <b>Choose</b>
    </button>
  `;
}

function activityIcon(activity) {
  if (["Meditation", "Yoga", "Tai Chi"].includes(activity)) return "Calm";
  if (DISTANCE_ACTIVITIES.has(activity)) return "Move";
  if (EFFORT_ACTIVITIES.has(activity)) return "Play";
  if (["Boxing", "Fencing", "Wrestling"].includes(activity)) return "Power";
  return "Fit";
}

function draftInput(field, draft) {
  if (field.key === "effort") {
    return draftSelect(field, draft, ["Easy", "Moderate", "Hard", "Max effort"]);
  }
  if (field.key === "sessionType") {
    const options = draft.activity === "Yoga"
      ? ["Mobility flow", "Strength yoga", "Recovery stretch", "Breathwork"]
      : ["Technique", "Cardio", "Recovery", "Skill practice"];
    return draftSelect(field, draft, options);
  }
  const value = field.type === "time" ? toTimeInput(draft[field.key] || field.placeholder || "") : draft[field.key] || "";
  return `
    <label class="activity-input-card">
      <span>${field.label}</span>
      <div>
        <input data-action="activity-draft" data-key="${field.key}" type="${field.type || "text"}" inputmode="${field.type === "number" ? "decimal" : "text"}" placeholder="${field.placeholder || ""}" value="${escapeHtml(value)}" />
        ${field.suffix ? `<em>${field.suffix}</em>` : ""}
      </div>
    </label>
  `;
}

function draftSelect(field, draft, options) {
  return `
    <label class="activity-input-card">
      <span>${field.label}</span>
      <div>
        <select data-action="activity-draft-select" data-key="${field.key}">
          ${options.map((option) => `<option value="${option}" ${draft[field.key] === option ? "selected" : ""}>${option}</option>`).join("")}
        </select>
      </div>
    </label>
  `;
}

function renderAccount() {
  const summary = dashboardSummary();
  const name = escapeHtml(state.account?.name || "Local Athlete");
  const weightDiff = Math.abs(Number(state.metrics.weight) - Number(state.metrics.targetWeight));
  return `
    <section class="screen light">
      ${renderTop("light")}
      <p class="home-greeting">Account</p>
      <h1 class="home-title">Your coaching profile</h1>
      <section class="account-dashboard-card">
        <div class="account-avatar-large">${escapeHtml(state.account?.initials || "ID")}</div>
        <div>
          <h2>${name}</h2>
          <p>${state.selected.mainGoal} | ${state.selected.fitnessLevel} | ${state.selected.workoutFrequency}</p>
          <div class="tag-line">
            <span class="tag">${state.selected.focus}</span>
            <span class="tag">${state.selected.planLength}</span>
          </div>
        </div>
      </section>
      <div class="analytics-grid">
        <article class="analytics-card">
          <span>Readiness</span>
          <strong>${readinessScore()}%</strong>
          <p>Used by the coach to pace today's session.</p>
        </article>
        <article class="analytics-card">
          <span>Current weight</span>
          <strong>${state.metrics.weight} ${state.metrics.weightUnit}</strong>
          <p>Target: ${state.metrics.targetWeight} ${state.metrics.weightUnit}. ${weightDiff.toFixed(0)} ${state.metrics.weightUnit} from target.</p>
        </article>
      </div>
      <article class="analytics-card wide">
        <h3>Training snapshot</h3>
        <div class="today-metric-grid">
          ${summaryTile("Workout days", String(summary.totalWorkoutDays))}
          ${summaryTile("Streak", `${summary.streak} days`)}
          ${summaryTile("Favorites", String(state.favorites.size))}
          ${summaryTile("Cached", String(state.cached.size))}
        </div>
      </article>
      <div class="account-action-grid">
        <button class="account-action-card" data-action="tab" data-tab="daily">
          <strong>Daily tracking</strong>
          <span>Log activity, weight, and current-week progress.</span>
        </button>
        <button class="account-action-card" data-action="tab" data-tab="plan">
          <strong>Adaptive plan</strong>
          <span>Review your 12-week progression map and training constraints.</span>
        </button>
        <button class="account-action-card" data-action="tab" data-tab="library">
          <strong>Exercise library</strong>
          <span>Practice single exercises, favorites, cached drills, and video entries.</span>
        </button>
        <button class="account-action-card" data-action="start-live">
          <strong>Live coach</strong>
          <span>Open camera coaching from your planned workout.</span>
        </button>
        <button class="account-action-card" data-action="tab" data-tab="progress">
          <strong>Session progress</strong>
          <span>See form, fatigue, and plan updates from the live coach.</span>
        </button>
      </div>
      ${bottomNav()}
    </section>
  `;
}

function renderSupport() {
  const quickActions = [
    ["Chat with Support", "Talk to a support specialist in-app."],
    ["Report Bug", "Send screenshots and device details."],
    ["Ask AI Fitness Assistant", "Get instant help with training, camera, or voice."],
    ["FAQ", "Fast answers for common setup questions."],
    ["Contact Us", "Email support and product help."],
    ["App Feedback", "Tell us what should improve next."],
    ["Technical Issue", "Performance, login, sync, or crashes."],
    ["Camera Issue", "Pose visibility, permission, or framing help."],
    ["Voice Issue", "Coach speech, volume, or silent mode."],
    ["Subscription / Account Issue", "Billing, account, or access support."]
  ];
  return `
    <section class="screen light support-screen">
      ${renderTop("light")}
      <p class="home-greeting">Customer support</p>
      <h1 class="home-title">How can we help?</h1>
      <section class="support-hero-card">
        <div class="support-avatar">
          <span class="support-headset-icon"><i></i><b></b></span>
        </div>
        <div>
          <span class="dash-eyebrow">AI support assistant</span>
          <h2>Fast help for coaching, camera, voice, and account issues.</h2>
        </div>
      </section>
      <div class="support-action-grid">
        ${quickActions
          .map(
            ([title, copy]) => `
              <button class="support-action-card" data-action="support-action" data-support="${escapeHtml(title)}">
                <span class="support-mini-icon"></span>
                <strong>${escapeHtml(title)}</strong>
                <p>${escapeHtml(copy)}</p>
              </button>
            `
          )
          .join("")}
      </div>
      <section class="support-options-card">
        <h2>Support options</h2>
        <div class="phase-list">
          ${phaseRow("01", "Email support", "Share account and device details for async help.", "Open")}
          ${phaseRow("02", "In-app chat", "Start a live conversation when support is online.", "Chat")}
          ${phaseRow("03", "Raise ticket", "Track camera, voice, billing, or technical issues.", "Ticket")}
          ${phaseRow("04", "Feedback form", "Send product ideas directly to the app team.", "Send")}
        </div>
      </section>
      ${bottomNav()}
    </section>
  `;
}

function exerciseCard(exercise) {
  const favorite = state.favorites.has(exercise.name);
  const cached = state.cached.has(exercise.name);
  return `
    <article class="exercise-card">
      <div class="exercise-art" style="--pose:${exercise.pose}"></div>
      <div>
        <h3>${exercise.name}</h3>
        <p>${exercise.note}</p>
        <div class="tag-line">
          <span class="tag">${exercise.level}</span>
          <span class="tag">${exercise.part}</span>
          <span class="tag">${exercise.gear}</span>
          <span class="tag">${exercise.time}</span>
          <span class="tag">${exercise.rest}s rest</span>
        </div>
        <div class="exercise-meta">
          <span>${exercise.joints}</span>
          <span>Regress: ${exercise.regression}</span>
          <span>Progress: ${exercise.progression}</span>
        </div>
        <div class="card-actions">
          <button class="toggle-action ${favorite ? "active" : ""}" data-action="favorite" data-name="${exercise.name}">Fav</button>
          <button class="toggle-action ${cached ? "active" : ""}" data-action="cache" data-name="${exercise.name}">Cache</button>
          <button class="toggle-action">Video</button>
        </div>
      </div>
    </article>
  `;
}

function renderLive() {
  const exercise = currentLivePlanExercise() || currentExercise();
  const fatigue = fatigueStatus();
  const plan = prescription();
  const coach = state.selected.gender === "Female" ? "female" : "male";
  const targetReps = planExerciseRepTarget(exercise, plan);
  const remaining = Math.max(0, targetReps - state.reps);
  const progress = clamp(Math.round((state.reps / targetReps) * 100), 0, 100);
  const pose = state.poseInsight;
  const ai = state.aiCoach;
  const currentSection = currentLiveSection()?.name || "Setup";
  const nextExercise = nextLivePlanExercise();
  const setupReady = liveSetupReady();
  const cameraCopy = state.cameraOn ? "Camera is open. Waiting for confirmed pose lock." : "Place your phone so your full body is visible";
  const timerLabel = state.liveWorkout.started || state.liveWorkout.phase === "rest" ? formatDurationClock(state.timer) : "--:--";
  return `
    <section class="screen dark live-coach-screen">
      <div class="camera-wrap live-camera-stage">
        <video id="camera" autoplay muted playsinline></video>
        <div class="camera-placeholder ${state.cameraOn ? "is-hidden" : ""}">
          <strong>${cameraCopy}</strong>
          <span>Head, shoulders, hips, knees, and feet need to stay inside the frame before the set starts.</span>
        </div>
        <div class="live-camera-tint"></div>
        ${bodyTrackingOverlay()}
      </div>

      <div class="live-topbar">
        <button class="live-back-button" data-action="stop-live" aria-label="Stop live coaching">Stop</button>
        <div>
          <span>Live AI trainer</span>
          <strong>${state.liveWorkout.started ? "Workout in progress" : setupReady ? "Ready to start" : "Camera setup"}</strong>
        </div>
      </div>

      ${coachAvatar(coach)}

      <div class="live-intelligence-strip">
        <span>${pose.engine}: ${pose.confidence}%</span>
        <span>Voice: ${ai.status}</span>
        <span>${state.liveWorkout.started ? state.setStatus : "Start gated"}</span>
        <span>${plan.restSec}s rest</span>
      </div>

      <section class="visibility-panel">
        <div>
          <span class="panel-kicker">${setupReady ? "Ready gate passed" : "Setup guidance"}</span>
          <h2>${setupReady ? "Camera, body, and pose tracking ready" : state.cameraOn ? "Waiting for full-body pose lock" : "Camera not started"}</h2>
          <p>${setupReady ? "I can see enough of you to begin. Confirm when you are ready and the workout timer will start." : state.cameraOn ? `I still need: ${pose.missingParts.join(", ") || "full body"}. Step into frame and keep the phone steady.` : "Open the camera and place the phone far enough away to show head, shoulders, hips, knees, and feet."}</p>
        </div>
        <div class="visibility-checks">
          ${setupStatusChecklist()}
        </div>
      </section>

      <section class="trainer-voice-card">
        <div class="voice-pulse" aria-hidden="true"><span></span><span></span><span></span></div>
        <div>
          <span class="panel-kicker">${ai.status === "live" ? "Coach speaking" : "Coach engine"}</span>
          <p>${coachCue()}</p>
        </div>
      </section>

      <section class="rep-dashboard">
        ${liveMetric("Clean reps", state.reps, `Target ${targetReps}`)}
        ${liveMetric("Remaining", remaining, "This set")}
        ${liveMetric("Form", `${state.form}%`, fatigue.label)}
      </section>

      <section class="exercise-progress-card">
        <div class="exercise-progress-head">
          <div>
            <span class="panel-kicker" data-live-phase>${state.liveWorkout.phase === "rest" ? "Rest" : state.liveWorkout.started ? currentSection : "Today's first exercise"}</span>
            <h2>${escapeHtml(exercise.name)}</h2>
          </div>
          <strong data-live-timer>${timerLabel}</strong>
        </div>
        <div class="live-progress-rail"><span style="width:${progress}%"></span></div>
        <div class="live-rules">
          <span>${escapeHtml((exercise.coachingCues || exercise.rules || ["Move with control"])[0])}</span>
          <span>Round <b data-live-round>${state.liveWorkout.currentRound}</b>${exercise.rounds ? ` of ${exercise.rounds}` : ""}</span>
          <span>Next: ${escapeHtml(nextExercise?.name || "Session finish")}</span>
        </div>
      </section>

      <section class="music-strip">
        <div>
          <span class="panel-kicker">Workout audio</span>
          <strong>Music ducks under coach voice</strong>
        </div>
        <div class="volume-bars" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
      </section>

      <div class="coach-footer live-actions">
        ${
          state.liveWorkout.started
            ? `<button class="primary-button" data-action="tick-coach">Coach next rep</button>`
            : state.cameraOn
              ? `<button class="primary-button" data-action="confirm-start-workout" ${setupReady ? "" : "disabled"}>${setupReady ? "I'm ready - start workout" : "Waiting for pose lock"}</button>`
              : `<button class="primary-button" data-action="start-live">Start camera setup</button>`
        }
        <button class="secondary-button" data-action="connect-ai-coach">${ai.status === "live" ? "Voice on" : "AI voice"}</button>
        <button class="secondary-button stop-button" data-action="stop-live">Stop</button>
      </div>
      ${state.confirmStop ? stopLiveDialog() : ""}
    </section>
  `;
}

function liveRepTarget(plan) {
  const matches = String(plan.reps).match(/\d+/g);
  const highRepTarget = matches ? Number(matches[matches.length - 1]) : 12;
  return Math.max(highRepTarget, state.reps + 3);
}

function planExerciseRepTarget(exercise, plan) {
  const text = exercise?.reps || plan.reps;
  const matches = String(text).match(/\d+/g);
  const highRepTarget = matches ? Number(matches[matches.length - 1]) : liveRepTarget(plan);
  return Math.max(highRepTarget, state.reps + 3, 8);
}

function liveMetric(label, value, detail) {
  return `
    <article>
      <strong>${value}</strong>
      <span>${label}</span>
      <small>${detail}</small>
    </article>
  `;
}

function visibilityChecklist() {
  const missing = new Set(state.poseInsight.missingParts || []);
  const points = ["Head", "Shoulders", "Hips", "Knees", "Feet"].map((label) => [
    label,
    state.poseInsight.fullBodyVisible || !missing.has(label) ? "ready" : "move back"
  ]);
  return points
    .map(
      ([label, status]) => `
        <span class="${status === "ready" ? "ready" : "needs-work"}">
          <i></i>${label}
        </span>
      `
    )
    .join("");
}

function setupStatusChecklist() {
  const checks = [
    ["Camera detected", state.cameraOn],
    ["User visible", state.poseInsight.confidence >= 35],
    ["Full body visible", state.poseInsight.fullBodyVisible],
    ["Pose tracking active", state.poseInsight.engine === "MediaPipe Pose" && state.poseInsight.confidence >= 55],
    ["Ready to start", liveSetupReady()]
  ];
  return checks
    .map(
      ([label, ready]) => `
        <span class="${ready ? "ready" : "needs-work"}">
          <i></i>${label}
        </span>
      `
    )
    .join("");
}

function coachAvatar(coach) {
  const label = coach === "female" ? "Female AI coach" : "Male AI coach";
  return `
    <div class="coach-avatar-panel ${coach}">
      <span class="coach-live-dot">Speaking</span>
      <div class="coach-portrait" aria-label="${label}">
        <span class="coach-hair"></span>
        <span class="coach-face">
          <i class="coach-eye left"></i>
          <i class="coach-eye right"></i>
          <i class="coach-mouth"></i>
        </span>
        <span class="coach-neck"></span>
        <span class="coach-shirt"></span>
        <span class="coach-gesture left"></span>
        <span class="coach-gesture right"></span>
      </div>
      <strong>${label}</strong>
      <span>voice + vision coach</span>
      <div class="speaking-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    </div>
  `;
}

function stopLiveDialog() {
  return `
    <div class="confirm-overlay">
      <section class="confirm-card" role="dialog" aria-label="Stop live coach session">
        <h2>Stop live coach?</h2>
        <p>Your session will pause for today. You can resume it from Home anytime before the day ends.</p>
        <div class="confirm-actions">
          <button class="secondary-button" data-action="cancel-stop-live">Keep training</button>
          <button class="danger-button" data-action="confirm-stop-live">Stop session</button>
        </div>
      </section>
    </div>
  `;
}

function logoutDialog() {
  return `
    <div class="confirm-overlay">
      <section class="confirm-card" role="dialog" aria-label="Confirm logout">
        <h2>Log out?</h2>
        <p>Your saved account, onboarding answers, workout plan, and history stay on this device. Only the active session is cleared.</p>
        <div class="confirm-actions">
          <button class="secondary-button" data-action="cancel-logout">Stay logged in</button>
          <button class="danger-button" data-action="confirm-logout">Log out</button>
        </div>
      </section>
    </div>
  `;
}

function bodyTrackingOverlay() {
  const points = [
    ["head", "50%", "8%"],
    ["shoulder-left", "32%", "25%"],
    ["shoulder-right", "68%", "25%"],
    ["hip-left", "39%", "52%"],
    ["hip-right", "61%", "52%"],
    ["knee-left", "36%", "74%"],
    ["knee-right", "64%", "74%"],
    ["foot-left", "30%", "94%"],
    ["foot-right", "70%", "94%"]
  ];
  return `
    <div class="body-tracker ${state.poseInsight.fullBodyVisible ? "locked" : "calibrating"}">
      <span class="tracker-aura"></span>
      <span class="scan-line"></span>
      <span class="body-silhouette"></span>
      ${points
        .map(([name, left, top]) => `<span class="tracker-point ${name}" style="left:${left};top:${top}"></span>`)
        .join("")}
      <span class="tracker-label">${state.poseInsight.fullBodyVisible ? "Full body lock" : "Calibrating frame"}</span>
    </div>
  `;
}

function coachCue() {
  if (state.aiCoach.cue) return state.aiCoach.cue;
  if (state.aiCoach.status === "connecting") return state.aiCoach.message;
  if (!state.cameraOn) return "Start camera setup first. I need to confirm your body position before the workout timer begins.";
  if (!liveSetupReady()) return state.poseInsight.formNote || "Step into frame and make your full body visible before we start.";
  if (!state.liveWorkout.started) return "Camera and pose tracking look ready. Press start when you are ready for today's workout.";
  if (state.liveWorkout.phase === "rest") return `Rest now. ${formatDurationClock(state.liveWorkout.restTimeRemaining)} remaining before the next exercise.`;
  if (state.liveWorkout.phase === "complete") return "Workout complete. Cool down and log your recovery.";
  return localCoachCue();
}

function localCoachCue() {
  const exercise = currentExercise();
  const fatigue = fatigueStatus();
  const rules = exercise.rules || exercise.coachingCues || ["Move with control and keep breathing steady."];
  if (screeningStatus().medical) {
    return "Safety mode: keep this low intensity. Stop the set if dizziness, chest tightness, or unusual breathing appears.";
  }
  if (state.form > 93) return `Excellent tempo. ${rules[0]}. Keep breathing steady.`;
  if (state.form > 86) return `Good work. ${rules[1] || rules[0]}. Rep count stays strict for clean technique.`;
  return `Pause. ${fatigue.action} Try the regression: ${exercise.regression}.`;
}

function renderProgress() {
  const exercise = currentExercise();
  const fatigue = fatigueStatus();
  const plan = prescription();
  return `
    <section class="screen dark progress-screen">
      ${renderTop()}
      <p class="home-greeting" style="color:rgba(255,255,255,.62)">Session complete</p>
      <h1 class="home-title" style="color:white">Your coach adjusted tomorrow.</h1>
      <div class="analysis-ring"><strong>${state.form}</strong></div>
      <div class="analysis-list">
        ${analysisCard("Form", `${exercise.name}: ${exercise.rules[0]}. Next set uses the same standard before adding difficulty.`)}
        ${analysisCard("Fatigue", `${fatigue.label}. ${fatigue.action}`)}
        ${analysisCard("Plan update", `Tomorrow stays at ${plan.level} until ${plan.progressionGate}. Hard same-muscle work gets ${evidenceModel.sameMuscleRecoveryHours}h recovery.`)}
      </div>
      ${bottomNav()}
    </section>
  `;
}

function analysisCard(title, copy) {
  return `
    <article class="analysis-card">
      <h3>${title}</h3>
      <p>${copy}</p>
    </article>
  `;
}

function bottomNav() {
  return "";
}

function appBottomNav() {
  const tabs = [
    ["home", "Home"],
    ["daily", "Daily"],
    ["account", "Account"]
  ];
  return `
    <nav class="bottom-nav">
      ${tabs
        .map(
          ([key, label]) => `<button class="nav-button ${state.tab === key || (!tabs.some(([tabKey]) => tabKey === state.tab) && key === "account") ? "active" : ""}" data-action="tab" data-tab="${key}">${label}</button>`
        )
        .join("")}
    </nav>
  `;
}

function renderMain() {
  if (state.tab === "home") return renderHome();
  if (state.tab === "daily") return renderDaily();
  if (state.tab === "addActivity") return renderAddActivityPage();
  if (state.tab === "account") return renderAccount();
  if (state.tab === "plan") return renderPlan();
  if (state.tab === "library") return renderLibrary();
  if (state.tab === "live") return renderLive();
  if (state.tab === "support") return renderSupport();
  return renderProgress();
}

function render() {
  if (state.mode === "welcome") {
    app.innerHTML = renderWelcome();
  } else if (state.mode === "onboarding") {
    app.innerHTML = renderAssessment();
  } else if (state.mode === "ready") {
    app.innerHTML = renderPlanReady();
  } else {
    app.innerHTML = renderMain();
  }
  if (state.mode === "main" && !["addActivity", "live"].includes(state.tab)) {
    app.insertAdjacentHTML("beforeend", appBottomNav());
  }
  if (state.tab === "live" && state.cameraOn && cameraStream) {
    const video = document.querySelector("#camera");
    if (video) {
      try {
        video.srcObject = cameraStream;
      } catch {
        state.aiCoach = { ...state.aiCoach, status: "fallback", message: "Camera stream preview is unavailable, but setup guidance is still active." };
      }
    }
  }
  if (state.accountMenu) {
    app.insertAdjacentHTML("beforeend", accountSheet());
  }
  if (state.confirmLogout) {
    app.insertAdjacentHTML("beforeend", logoutDialog());
  }
}

async function toggleCamera() {
  if (state.cameraOn) {
    poseEngine?.stop();
    cameraStream?.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    state.cameraOn = false;
    render();
    return;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    state.cameraOn = true;
  } catch {
    state.cameraOn = false;
  }
  render();
  if (state.cameraOn) startAiTrainerPipeline();
}

function coachTick() {
  state.timer = Math.max(0, state.timer - 7);
  state.reps += 1;
  const fatigueDrop = state.reps > 18 ? 3 : state.reps > 14 ? 2 : 1;
  const correctionBoost = state.reps % 3 === 0 ? 3 : 0;
  state.form = clamp(state.form + correctionBoost - fatigueDrop, 74, 98);
  if (state.form < 82) {
    state.setStatus = "Technique reset";
    state.timer = Math.max(state.timer, 20);
  }
  if (state.timer === 0) {
    state.timer = fatigueStatus().label === "High fatigue" ? 45 : 30;
    state.setStatus = fatigueStatus().label === "High fatigue" ? "Extra recovery" : "Smart rest";
  }
  sendCoachTelemetry("rep_update");
  render();
}

app.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  if (target.classList.contains("account-overlay") && event.target.closest(".account-sheet")) return;
  const action = target.dataset.action;
  event.preventDefault();

  if (action === "profile") {
    state.accountMenu = true;
  }
  if (action === "close-account") {
    state.accountMenu = false;
  }
  if (action === "show-login" || action === "show-create-account") {
    state.authMode = action === "show-login" ? "login" : "create";
    state.authError = "";
    state.authDraft = { username: "", password: "" };
  }
  if (action === "auth-back") {
    state.authMode = "landing";
    state.authError = "";
  }
  if (action === "create-account") {
    await createAccountFromDraft();
    return;
  }
  if (action === "login-account") {
    await loginFromDraft();
    return;
  }
  if (action === "open-support") {
    state.mode = state.account ? "main" : "welcome";
    if (state.account) state.tab = "support";
    state.accountMenu = false;
  }
  if (action === "begin") {
    state.authMode = "create";
    state.authError = "";
  }
  if (action === "local-login") {
    const account = loadLocalAccount() || createLocalAccount();
    enterHomeForAccount(account);
    saveLocalAccount(account);
    state.accountMenu = false;
  }
  if (action === "logout") {
    state.confirmLogout = true;
    state.accountMenu = false;
  }
  if (action === "cancel-logout") {
    state.confirmLogout = false;
  }
  if (action === "confirm-logout") {
    localStorage.removeItem(LOCAL_ACCOUNT_KEY);
    localStorage.removeItem(ACTIVE_USER_KEY);
    localStorage.setItem(LOCAL_LOGOUT_KEY, "true");
    saveLiveSession(null);
    stopLiveWorkoutTimer();
    cameraStream?.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    state.account = null;
    state.selected = cloneData(DEFAULT_SELECTED);
    state.metrics = cloneData(DEFAULT_METRICS);
    state.workoutPlan = null;
    state.dailyActivities = [];
    state.mode = "welcome";
    state.tab = "home";
    state.step = 0;
    state.accountMenu = false;
    state.confirmLogout = false;
    state.confirmStop = false;
    state.cameraOn = false;
    state.authMode = "landing";
    state.authDraft = { username: "", password: "" };
    state.authError = "";
  }
  if (action === "back-home") state.mode = "welcome";
  if (action === "prev-step") state.step = Math.max(0, state.step - 1);
  if (action === "next-step") {
    if (state.step < steps.length - 1) state.step += 1;
    else completeOnboardingAndGeneratePlan();
  }
  if (action === "go-home") {
    const account = state.account || createLocalAccount();
    if (!state.workoutPlan) state.workoutPlan = generateWorkoutPlanForUser(state.selected, state.metrics);
    state.account = { ...account, planReady: true };
    saveCurrentUserData();
    enterHomeForAccount(state.account);
  }
  if (action === "account-menu-item") {
    const targetTab = target.dataset.target;
    state.accountMenu = false;
    if (targetTab === "onboarding") {
      state.mode = "onboarding";
      state.step = 0;
    } else if (targetTab) {
      state.mode = "main";
      state.tab = targetTab;
      if (targetTab === "live") {
        await startLiveSession();
        return;
      }
    }
  }
  if (action === "toggle-chip") {
    toggleSelection(target.dataset.key, target.dataset.value, target.dataset.multi === "true");
    saveCurrentUserData();
  }
  if (action === "select-option") {
    state.selected[target.dataset.key] = target.dataset.value;
    if (target.dataset.key === "mainGoal") {
      state.selected.goals = [target.dataset.value];
      state.selected.focus = target.dataset.value;
    }
    if (target.dataset.key === "fitnessLevel") {
      state.selected.level = target.dataset.value;
    }
    saveCurrentUserData();
  }
  if (action === "unit-toggle") {
    state.metrics[target.dataset.key] = target.dataset.value;
    saveCurrentUserData();
  }
  if (action === "toggle-injury") {
    const value = target.dataset.value;
    if (value === "None") {
      state.selected.injuries = ["None"];
      state.selected.pain = ["None"];
    } else {
      const current = selectedList("injuries").filter((item) => item !== "None");
      state.selected.injuries = current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value];
      if (state.selected.injuries.length === 0) state.selected.injuries = ["None"];
      state.selected.pain = state.selected.injuries;
      state.selected.warmup = state.selected.injuries.includes("None") ? "Standard" : "Joint-care";
      state.selected.autoRest = state.selected.injuries.length > 1 ? "More recovery" : "Coach decides";
    }
  }
  if (action === "toggle-pain") {
    const value = target.dataset.value;
    if (value === "None") {
      state.selected.pain = ["None"];
    } else {
      const current = selectedList("pain").filter((item) => item !== "None");
      state.selected.pain = current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value];
      if (state.selected.pain.length === 0) state.selected.pain = ["None"];
    }
  }
  if (action === "select-body") state.selected.bodyType = target.dataset.value;
  if (action === "tab") {
    state.mode = "main";
    state.tab = target.dataset.tab;
    state.accountMenu = false;
    if (state.tab === "live") {
      await startLiveSession();
      return;
    }
  }
  if (action === "toggle-dashboard") {
    state.dashboardExpanded = !state.dashboardExpanded;
  }
  if (action === "open-plan") {
    state.mode = "main";
    state.tab = "plan";
    state.planView = "today";
  }
  if (action === "plan-view") {
    state.planView = target.dataset.view;
  }
  if (action === "toggle-plan-section") {
    const section = target.dataset.section;
    state.planExpandedSections.has(section) ? state.planExpandedSections.delete(section) : state.planExpandedSections.add(section);
  }
  if (action === "select-daily-date") {
    state.dailySelectedDate = target.dataset.date;
    state.activityDraft = { ...(state.activityDraft || createActivityDraft(target.dataset.date)), date: target.dataset.date };
  }
  if (action === "begin-add-activity") {
    state.addingActivity = true;
    state.activityDraft = { ...createActivityDraft(state.dailySelectedDate || todayKey()), activity: "" };
    state.tab = "addActivity";
  }
  if (action === "cancel-add-activity") {
    state.addingActivity = false;
    state.tab = "daily";
  }
  if (action === "draft-date") {
    state.activityDraft = { ...(state.activityDraft || createActivityDraft(target.dataset.date)), date: target.dataset.date };
  }
  if (action === "draft-activity") {
    const current = state.activityDraft || createActivityDraft(state.dailySelectedDate || todayKey());
    state.activityDraft = { ...createActivityDraft(current.date, target.dataset.activity), startTime: current.startTime, endTime: current.endTime };
  }
  if (action === "choose-activity") {
    const current = state.activityDraft || createActivityDraft(state.dailySelectedDate || todayKey());
    state.activityDraft = { ...current, activity: "" };
  }
  if (action === "save-activity") {
    const draft = state.activityDraft || createActivityDraft(state.dailySelectedDate || todayKey());
    const saved = createActivityFromDraft(draft);
    state.dailyActivities = [saved, ...state.dailyActivities];
    state.dailySelectedDate = saved.date;
    state.addingActivity = false;
    state.activityDraft = createActivityDraft(saved.date, saved.name);
    state.tab = "daily";
    saveCurrentUserData();
  }
  if (action === "start-live") {
    await startLiveSession();
    return;
  }
  if (action === "confirm-start-workout") {
    startLiveWorkoutTimer();
  }
  if (action === "stop-live") {
    state.confirmStop = true;
  }
  if (action === "cancel-stop-live") {
    state.confirmStop = false;
  }
  if (action === "confirm-stop-live") {
    pauseLiveSessionForToday();
  }
  if (action === "tick-coach") coachTick();
  if (action === "connect-ai-coach") {
    await startAiTrainerPipeline();
    return;
  }
  if (action === "rest") {
    state.setStatus = "Extra 30s rest";
    state.poseInsight = { ...state.poseInsight, phase: "rest" };
    state.timer = 30;
    sendCoachTelemetry("rest_started");
  }
  if (action === "favorite") {
    const name = target.dataset.name;
    state.favorites.has(name) ? state.favorites.delete(name) : state.favorites.add(name);
  }
  if (action === "cache") {
    const name = target.dataset.name;
    state.cached.has(name) ? state.cached.delete(name) : state.cached.add(name);
  }
  render();
});

app.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-action]");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.action === "create-account") await createAccountFromDraft();
  if (form.dataset.action === "login-account") await loginFromDraft();
});

app.addEventListener("input", (event) => {
  const target = event.target;
  if (target.dataset.action === "metric") {
    updateMetric(target.dataset.key, target.value);
    saveCurrentUserData();
  }
  if (target.dataset.action === "auth-input") {
    state.authDraft = {
      ...state.authDraft,
      [target.dataset.key]: target.value
    };
  }
  if (target.dataset.action === "activity-draft") {
    state.activityDraft = {
      ...(state.activityDraft || createActivityDraft(state.dailySelectedDate || todayKey())),
      [target.dataset.key]: target.value
    };
  }
  if (target.dataset.action === "range-metric") {
    updateRangeMetric(target.dataset.key, target.value, target.dataset.unitKind);
    saveCurrentUserData();
    render();
  }
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (target.dataset.action === "select-single") {
    state.selected[target.dataset.key] = target.value;
    render();
  }
  if (target.dataset.action === "draft-activity-select") {
    const current = state.activityDraft || createActivityDraft(state.dailySelectedDate || todayKey());
    state.activityDraft = { ...createActivityDraft(current.date, target.value), startTime: current.startTime, endTime: current.endTime };
    render();
  }
  if (target.dataset.action === "activity-draft-select") {
    state.activityDraft = {
      ...(state.activityDraft || createActivityDraft(state.dailySelectedDate || todayKey())),
      [target.dataset.key]: target.value
    };
    render();
  }
});

window.__AICoachTestHooks = {
  emitPose(insight) {
    setPoseInsight(insight);
  },
  forceCameraOn() {
    state.cameraOn = true;
    updateLiveStatusDom();
  },
  startWorkout() {
    startLiveWorkoutTimer();
  }
};

state.liveSession = loadLiveSession();
const savedAccount = loadLocalAccount();
if (savedAccount?.planReady || (savedAccount && state.workoutPlan)) {
  enterHomeForAccount(savedAccount);
} else if (savedAccount && !hasLocalLogout()) {
  state.mode = "onboarding";
  state.step = 0;
} else {
  state.mode = "welcome";
  state.tab = "home";
  state.step = 0;
}
render();
