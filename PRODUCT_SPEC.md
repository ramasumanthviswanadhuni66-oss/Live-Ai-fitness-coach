# Live AI Fitness Coach Product Spec

## Product Goal

Build a premium home fitness app focused on calisthenics, adaptive planning, and live AI coaching. The app should feel more like a real trainer than a workout video library: it observes the user through the camera, counts reps, corrects posture, manages rest, motivates continuously, and updates the plan after every session.

## Core User Flow

1. Welcome and value screen
2. Deep onboarding assessment
3. Optional account creation
4. AI-generated multi-week plan
5. Daily dashboard with today's session
6. Calisthenics exercise library
7. Live camera coaching session
8. Post-session analytics and next-day adjustment

## Onboarding Question Bank

### Goals and Priorities

- Primary goal: fat loss, strength, stamina, endurance, muscle tone, mobility, posture, calisthenics skill
- Secondary goals: visible abs, stronger chest, glutes, legs, shoulders, full-body conditioning
- Target timeline: 4 weeks, 8 weeks, 12 weeks, 3 months
- Motivation style: strict trainer, friendly coach, quiet focus, high-energy hype
- Preferred training time: morning, afternoon, evening, flexible

### Physical Profile

- Age
- Height
- Weight
- Sex or body-context preference if needed for plan estimates
- Body type selection with images: lean, average, athletic, curvy, higher body-fat, muscular
- Body areas of concern: belly fat, chest fat, thigh fat, arm fat, glutes, posture, weak core

### Current Level

- Self-rated level: newbie, beginner, intermediate, advanced
- Weekly workout frequency
- Average workout duration
- Can complete a full body-weight squat: yes/no
- Push-up max reps
- Squat max reps
- Plank max seconds
- Burpee max reps in 60 seconds
- Mobility issues: wrists, shoulders, hips, knees, ankles, back

### Safety and Constraints

- Current injuries or pain
- Medical restrictions
- Recent surgery
- Pregnancy or postpartum status if relevant
- Dizziness, breathing issues, or chest pain during exercise
- Exercises to avoid
- Hard stop rule: if user reports sharp pain, end session and recommend rest or professional guidance

### Environment and Equipment

- Workout location: bedroom, living room, gym, outdoor
- Available space
- Equipment: none, mat, chair, wall, resistance band, pull-up bar, dumbbells, stability ball
- Noise constraints
- Camera placement: floor, table, tripod, wall mount
- Music preference: high energy, gym beats, focus mode, no music

## Workout System

## Research-Grounded Logic Baseline

Sources used for the current prototype logic:

- WHO physical activity guidance: adults should build toward 150-300 minutes of moderate activity per week and muscle-strengthening work on 2 or more days; inactive users should start small and increase frequency, duration, and intensity gradually. Source: https://www.ncbi.nlm.nih.gov/books/NBK566046/
- ACSM bodyweight-training guidance: bodyweight work can be programmed like resistance training, usually with 8-12 reps, 2-4 sets, 2-3 minutes rest for strength work, multi-joint movement selection, and intensity adjusted by changing body position or joint angle. Source: https://journals.lww.com/acsm-healthfitness/fulltext/2018/11000/utilizing_body_weight_training_with_your_personal.11.aspx
- PAR-Q+ pre-participation screening: the app should screen pain, dizziness, breathing issues, medical restrictions, and readiness before hard exercise. Source: https://parqplus.org/
- MediaPipe Pose Landmarker: production camera coaching can use live-stream body landmarks, normalized/image coordinates, world coordinates, and 33 3D pose landmarks for posture and movement analysis. Source: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
- TensorFlow MoveNet: a lower-latency alternative can track 17 keypoints and is designed for real-time pose work on modern phones and desktops. Source: https://www.tensorflow.org/hub/tutorials/movenet

Prototype logic derived from this:

- Screen first: pain or medical flags reduce intensity, extend warm-ups, and can prevent advanced/high-intensity movements.
- Score second: push-ups, squats, plank, burpees, available time, and safety flags create readiness, strength, and stamina scores.
- Prescribe third: warm-up, stamina, and strength blocks are generated from user goals, duration, level, equipment, and safety constraints.
- Coach live: camera frames should flow through pose landmarks, joint-angle checks, range-of-motion gates, rep counting, fatigue detection, cue delivery, and plan updates.
- Progress slowly: increase reps or exercise difficulty only after two clean sessions above the form threshold, no pain, and stable tempo.

### Daily Workout Phases

- Warm-up and mobility: joint preparation, activation, light cardio, breath rhythm
- Stamina and endurance: timed intervals, low-rest circuits, tempo holds
- Strength: calisthenics progressions matched to user level

### Exercise Taxonomy

- Level: newbie, beginner, medium, advanced
- Body area: chest, abs, core, glutes, legs, upper body, lower body, full body
- Intent: warm-up, strength, stamina, endurance, mobility, skill
- Equipment: none, mat, chair, wall, band, pull-up bar, dumbbells
- Media: explainer video, animated avatar demonstration, music track, downloadable/cached mode
- User actions: favorite, cache/download, skip, swap, mark too easy, mark too hard

### Example Calisthenics Library

- Incline push-up: newbie, chest, chair
- Wall push-up: newbie, chest, wall
- Standard push-up: beginner, chest/core, none
- Pike push-up: advanced, shoulders, mat
- Squat to calf raise: newbie, legs, mat
- Reverse lunge drive: medium, lower body, none
- Hollow body hold: medium, core, mat
- Mountain climber: beginner, stamina/core, mat
- Glute bridge: newbie, glutes, mat
- Plank shoulder tap: medium, core/upper body, mat

## Live AI Coach Logic

### Session Start

1. Ask user to place phone where full body is visible.
2. Run camera calibration and body-frame confidence check.
3. Confirm safe space and start the warm-up.
4. Show a small AI avatar in the top-right performing the current exercise.
5. Keep the user's camera preview full-screen with overlays for timer, reps, cues, form score, and rest state.

### Pose and Rep Intelligence

- Detect keypoints: head, shoulders, elbows, wrists, hips, knees, ankles
- Estimate joint angles and body-line alignment
- Classify exercise currently being performed
- Count valid reps only when range-of-motion and tempo thresholds are met
- Detect partial reps and give direct correction
- Track form confidence, rep speed, depth, symmetry, and posture

### Real-Time Coaching Cues

- Push-up: keep neck neutral, brace core, lower chest more, stop hips dropping, spread fingers, elbows 30-45 degrees
- Squat: knees track over toes, chest tall, hips back, reach depth safely, distribute weight evenly
- Plank: ribs down, glutes tight, avoid sagging hips, breathe steadily
- Lunge: front knee aligned, torso upright, step length adjusted, push through front heel

### Fatigue and Adaptation

- Detect fatigue from slower rep speed, shaking, poor range, missed form threshold, or user distress
- Offer 20-30 seconds extra rest when fatigue is high
- Regress exercise if form stays poor
- Progress exercise only after repeated clean sets
- Update tomorrow's plan using session score, recovery score, and user feedback

## AI Plan Generation

### Input Signals

- Goals and priorities
- Physical profile
- Strength tests
- Endurance tests
- Pain or injury constraints
- Equipment and space
- Schedule and available time
- Motivation style
- Historical session performance

### Output

- Multi-week macro plan
- Daily session plan
- Exercise list with sets, reps, timers, rest, and progression
- Warm-up tailored to joints used that day
- Stamina and endurance block
- Strength block
- Recovery and stretching suggestions

### Progression Rules

- Increase reps when form score stays above 88 percent for two sessions
- Increase exercise difficulty when user completes all target reps with stable tempo
- Add rest if form score drops below 80 percent or rep speed falls sharply
- Swap movements when pain or restricted mobility is detected
- Re-test push-ups, squats, plank, and burpees every 2-4 weeks

## Interface Requirements

- Premium mobile-first experience
- Full-screen camera mode during live coaching
- High-contrast overlays readable during movement
- Animated avatar preview always visible during the current exercise
- Timers and rest screens integrated into the same camera mode
- Favorite/cache/download controls in the exercise library
- Body type selection with visual cards
- Dense but clean dashboard for daily plan and readiness score
- Post-session analytics with actionable next steps

## Figma Handoff Plan

### Pages

- `01 Mobile App Flow`
- `02 Product System & AI Logic`
- `03 Components & Tokens`

### Main Screens

- Welcome and value
- Goals and concerns
- Body profile and tests
- AI plan generated
- Today dashboard
- Exercise library
- Live AI coach camera
- Session analytics

### Design Tokens

- Ink: `#091114`
- Surface: `#F7FAF7`
- Deep camera surface: `#081115`
- Teal AI: `#2BD4A7`
- Energy mint: `#B8F476`
- Warm amber: `#FFB84D`
- Recovery blue: `#5C8DFF`
- Alert coral: `#FF6B7F`

### Component Set

- Primary button
- Secondary button
- Icon button
- Goal chip
- Body type card
- Metric card
- Phase row
- Exercise card
- Bottom navigation
- Camera HUD pill
- Live cue card
- Analytics insight card

## Implementation Notes

- The local prototype currently lives in `index.html`, `styles.css`, and `app.js`.
- It is served locally by `serve.py` on `http://127.0.0.1:5173`.
- Figma write attempts are currently blocked by the account's Starter-plan MCP tool-call limit.
