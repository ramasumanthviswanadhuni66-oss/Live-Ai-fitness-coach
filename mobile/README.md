# Live AI Fitness Coach iOS App

This folder is an iOS-targeted Expo React Native app, not a website.

## Run on iPhone with Expo Go

Fast repeat path:

1. Make sure the iPhone and laptop are on the same Wi-Fi.
2. Double-click `open-expo-offline.cmd` in this `mobile` folder.
3. Wait until the terminal says `Waiting on http://localhost:8081`.
4. Scan the QR code from the terminal with the iPhone Camera app, not from inside Expo Go.
5. Tap the Expo Go notification that appears on the iPhone.
6. Keep the terminal window open while testing. Closing it stops the app server.

If you prefer commands:

```powershell
cd mobile
npm.cmd install
set "EXPO_OFFLINE=1"
npx.cmd expo start --lan --clear
```

Then scan the Expo QR code with the iPhone Camera app.

## Run on Desktop Browser

Fast repeat path:

1. Double-click `open-expo-web.cmd` in this `mobile` folder.
2. Wait until Expo Web starts.
3. Open `http://localhost:8081` in a desktop browser.
4. Keep the terminal window open while testing. Closing it stops the web server.

If port `8081` is already used by the iPhone server, close the old Expo terminal first, then run the web launcher.

## If Expo Go Says To Upgrade

The common cause is not the iPhone app itself. It is usually an SDK/runtime mismatch between the JavaScript project and the native runtime inside Expo Go.

This project is pinned to Expo SDK 54 compatible versions so it can open in the App Store version of Expo Go during Expo's May 2026 SDK 55/56 store-transition period:

- `expo`: `~54.0.34`
- `react-native`: `0.81.4`
- `react`: `19.1.0`
- `expo-camera`: `~17.0.10`
- `expo-status-bar`: `~3.0.9`

Do not change these to `"latest"` just to clear the warning. Expo Go can only load a matching native runtime, so React Native and Expo packages must stay on the SDK line your iPhone Expo Go app supports.

If the error still appears:

```powershell
cd mobile
npm.cmd install
npm.cmd run start
```

If the phone and computer are not on the same network, use:

```powershell
cd mobile
npm.cmd run start:tunnel
```

Also close old Expo/Metro terminals before starting again, because an iPhone can accidentally connect to an older running server with stale dependencies.

## Run in an iOS Simulator

This requires macOS with Xcode installed:

```bash
cd mobile
npm install
npm run ios
```

## What is Implemented

- Native mobile welcome screen
- Deep onboarding assessment
- Safety and injury guardrails
- Body type selection
- Strength and endurance baseline tests
- AI-generated plan screen
- Daily dashboard
- Calisthenics exercise library
- Live camera coach screen with pose overlay and real-time cue simulation
- Session analytics screen

## Live Coach Engine Status

The app now has a production-shaped coaching core under `src/coach`:

- Pose frame types that can accept MoveNet or MediaPipe landmarks
- Exercise analyzers for incline push-ups, bodyweight squats, and planks
- Rep phase tracking, clean/partial rep classification, form scoring, and fault cues
- Session reporting with rep records, coach events, fault counts, and next-plan actions
- A voice bridge interface for the OpenAI Realtime coach
- Supabase-ready session row mapping

The current live screen drives this engine with demo pose frames when you press `Coach me`. The next native step is replacing those demo frames with a VisionCamera/MoveNet or native MediaPipe frame processor that calls `ingestCameraPoseFrame`.

Backend scaffolding is in `../supabase`:

- `schema.sql` for profiles, plans, sessions, sets, rep events, and coach events
- `functions/realtime-session` for minting OpenAI Realtime client secrets
- `functions/generate-plan` for AI workout plan generation
