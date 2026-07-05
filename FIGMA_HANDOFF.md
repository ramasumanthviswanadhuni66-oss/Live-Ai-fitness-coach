# Figma Handoff Notes

Latest Figma file created for this onboarding pass:

https://www.figma.com/design/2fz0Mds7xzNoDKayyx0U6x

Previous Figma file:

https://www.figma.com/design/uQqlGnV9QILfIZMGEdjtus

## Current Status

The latest Figma file is the active design handoff file for this prototype.

A new page named `Home Header + Support Redesign` was added to the latest Figma file with three mobile frames:

- Home dashboard - revised header
- Account drawer / profile menu
- Customer support screen

## Screens to Create

1. Welcome / personal AI coach
2. Gender selection with male and female AI profile visuals
3. Focus area multi-select, including Full body auto-select behavior
4. Main goal
5. Motivation
6. Current body shape
7. Desired body shape with six visual options
8. Age scale
9. Height scale with cm and ft/in units
10. Weight scale with kg and lb units plus BMI
11. Target weight with goal difficulty insight
12. Belly type
13. Last ideal body timing
14. Weekly workout frequency
15. Rest notifications
16. Current role
17. Recent injuries
18. Injury-aware response
19. Estimated visible change timeline
20. Fitness level
21. Activity level
22. Enjoyed activities
23. Past fitness experience
24. AI plan generated
25. Today dashboard
26. Calisthenics library
27. Live AI coach camera
28. Session analytics

## Recommended Frame Size

- Mobile frame: 393 x 852
- Corner radius: 34
- Board background: `#EEF3F6`
- Screen spacing on board: 36-48 px

## Screen Content Summary

### Welcome

- AI brand mark
- Hero: "Hello, I'm your personal AI coach."
- Copy explaining personalized planning around body, schedule, goals, safety limits, and favorite activities
- Animated coach preview card
- Metrics: live pose coach, 3 daily phases, 12-week plan
- Start my plan button

### Assessment

- Step indicator and progress rail
- Gender visual cards
- Single-select and multi-select option cards
- Full body focus behavior: selecting Full body selects Shoulder, Chest, Abs, and Leg automatically
- Body shape and belly type visual cards
- Age, height, weight, and target-weight scale controls
- BMI card on the weight step
- Target-weight difficulty feedback
- Injury feedback screen
- Estimated visible-change timeline
- Activity preference chips

### AI Plan

- Readiness score
- Best starting level
- Daily structure: warm-up, stamina/endurance, strength
- Plan length and focus

### Dashboard

- Week/day status
- Readiness score
- Today's three workout phases
- Start live AI coach button
- Bottom navigation

### Library

- Search field
- Filters: level, body part, equipment, intent
- Exercise cards with thumbnail, category tags, video, favorite, cache

### Live Coach

- Full-screen camera preview
- Pose skeleton overlay
- Top-right animated avatar
- HUD pills for phase, set, music
- Current exercise cue card
- Reps, form score, timer
- Camera, coach, and rest controls

### Analytics

- Form score ring
- Form feedback
- Fatigue feedback
- Tomorrow plan update

## Local Source

Run the prototype:

```powershell
pythonw serve.py
```

Open:

```text
http://127.0.0.1:5173
```
