(function () {
  const REALTIME_MODEL = "gpt-realtime";
  const VOICES = {
    male: "cedar",
    female: "marin"
  };
  const MEDIAPIPE_VERSION = "0.10.18";
  const POSE_MODEL_URL =
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task";

  function compactContext(context) {
    const pose = context.pose || {};
    return {
      exercise: context.exercise,
      setStatus: context.setStatus,
      phase: context.phase,
      reps: context.reps,
      partialReps: context.partialReps,
      targetReps: context.targetReps,
      remaining: context.remaining,
      form: context.form,
      timer: context.timer,
      fatigue: context.fatigue,
      rule: context.rule,
      regression: context.regression,
      restSec: context.restSec,
      faults: context.faults || [],
      fullBodyVisible: pose.fullBodyVisible,
      missingParts: pose.missingParts || [],
      formNote: pose.formNote || context.localCue
    };
  }

  function coachPrompt(context) {
    const data = compactContext(context);
    return [
      "You are a live AI personal trainer coaching a user through a workout in real time.",
      "Speak naturally like a human trainer standing beside them.",
      "Keep each response short enough to say during movement, usually one or two sentences.",
      "Use the telemetry to correct form, count progress, manage rest, and motivate.",
      "If full body visibility is false, stop workout coaching and guide camera placement first.",
      `Current telemetry: ${JSON.stringify(data)}`
    ].join("\n");
  }

  function parseRealtimeEvent(event) {
    if (!event || typeof event !== "object") return "";
    if (event.type === "response.audio_transcript.done") return event.transcript || "";
    if (event.type === "response.output_text.done") return event.text || "";
    if (event.type === "response.text.done") return event.text || "";
    if (event.type === "conversation.item.input_audio_transcription.completed") return event.transcript || "";
    if (event.type === "error") return event.error?.message || "Realtime coach error";
    return "";
  }

  function createRealtimeCoach({ getContext, onStatus, onCue }) {
    let pc = null;
    let dc = null;
    let audioStream = null;
    let remoteAudio = null;
    let connected = false;

    function status(value, message) {
      onStatus?.({ value, message });
    }

    function sendEvent(event) {
      if (!dc || dc.readyState !== "open") return false;
      dc.send(JSON.stringify(event));
      return true;
    }

    async function connect() {
      if (connected) return true;
      if (!window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) {
        status("fallback", "Realtime voice needs WebRTC and microphone access.");
        return false;
      }

      const context = getContext();
      status("connecting", "Opening realtime coach voice...");

      const tokenResponse = await fetch("/api/realtime/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coachGender: context.coachGender,
          voice: VOICES[context.coachGender] || VOICES.male,
          context: compactContext(context)
        })
      });

      if (!tokenResponse.ok) {
        const error = await tokenResponse.json().catch(() => ({}));
        status("fallback", error.error || "Realtime session could not be created.");
        return false;
      }

      const session = await tokenResponse.json();
      const ephemeralKey = session.client_secret?.value || session.value;
      const model = session.session?.model || REALTIME_MODEL;
      if (!ephemeralKey) {
        status("fallback", "Realtime session returned no client secret.");
        return false;
      }

      pc = new RTCPeerConnection();
      remoteAudio = document.createElement("audio");
      remoteAudio.autoplay = true;
      remoteAudio.setAttribute("playsinline", "true");
      pc.ontrack = (event) => {
        remoteAudio.srcObject = event.streams[0];
      };

      audioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });
      audioStream.getAudioTracks().forEach((track) => pc.addTrack(track, audioStream));

      dc = pc.createDataChannel("oai-events");
      dc.addEventListener("open", () => {
        connected = true;
        status("live", "Realtime coach is speaking and listening.");
        sendCoachFrame("session_start");
      });
      dc.addEventListener("message", (event) => {
        try {
          const parsed = JSON.parse(event.data);
          const cue = parseRealtimeEvent(parsed);
          if (cue) onCue?.(cue);
        } catch {
          // Ignore malformed diagnostic events from the realtime stream.
        }
      });
      dc.addEventListener("close", () => {
        connected = false;
        status("fallback", "Realtime coach disconnected. Local coaching is still active.");
      });

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const sdpResponse = await fetch(`https://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`, {
        method: "POST",
        body: offer.sdp,
        headers: {
          Authorization: `Bearer ${ephemeralKey}`,
          "Content-Type": "application/sdp"
        }
      });

      if (!sdpResponse.ok) {
        throw new Error("Realtime WebRTC handshake failed.");
      }

      await pc.setRemoteDescription({
        type: "answer",
        sdp: await sdpResponse.text()
      });

      return true;
    }

    function sendCoachFrame(reason = "telemetry_update") {
      const context = getContext();
      const text = coachPrompt({ ...context, reason });
      const created = sendEvent({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text }]
        }
      });
      if (!created) return false;
      sendEvent({
        type: "response.create",
        response: {
          modalities: ["audio", "text"],
          instructions:
            "Coach immediately. If visibility is not acceptable, give camera placement instructions. Otherwise give a concise form, rep, rest, or motivation cue."
        }
      });
      return true;
    }

    function disconnect() {
      connected = false;
      dc?.close();
      pc?.close();
      audioStream?.getTracks().forEach((track) => track.stop());
      dc = null;
      pc = null;
      audioStream = null;
      remoteAudio = null;
      status("idle", "Realtime coach stopped.");
    }

    return {
      connect,
      disconnect,
      sendCoachFrame,
      get connected() {
        return connected;
      }
    };
  }

  async function loadMediaPipe() {
    if (window.__fitnessPoseVision) return window.__fitnessPoseVision;
    const vision = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`);
    window.__fitnessPoseVision = vision;
    return vision;
  }

  const LANDMARK_MAP = {
    nose: 0,
    left_shoulder: 11,
    right_shoulder: 12,
    left_elbow: 13,
    right_elbow: 14,
    left_wrist: 15,
    right_wrist: 16,
    left_hip: 23,
    right_hip: 24,
    left_knee: 25,
    right_knee: 26,
    left_ankle: 27,
    right_ankle: 28
  };

  function createExerciseAnalyzer() {
    return {
      exerciseKind: "pushup",
      phase: "calibrating",
      cleanReps: 0,
      partialReps: 0,
      repCount: 0,
      bottomReached: false,
      minPrimaryAngle: 180,
      lastPrimaryAngle: null,
      lastRepAtMs: 0,
      tempos: [],
      lastCue: ""
    };
  }

  function classifyExercise(name = "") {
    const value = name.toLowerCase();
    if (value.includes("squat") || value.includes("lunge")) return "squat";
    if (value.includes("plank") || value.includes("hold")) return "plank";
    return "pushup";
  }

  function namedPoint(landmarks, name) {
    const point = landmarks?.[LANDMARK_MAP[name]] || {};
    return {
      x: Number(point.x) || 0,
      y: Number(point.y) || 0,
      z: Number(point.z) || 0,
      visibility: point.visibility ?? point.presence ?? 0
    };
  }

  function average(values) {
    const clean = values.filter((value) => Number.isFinite(value) && value > 0);
    return clean.length ? clean.reduce((sum, value) => sum + value, 0) / clean.length : 0;
  }

  function distance(a, b) {
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function angleDegrees(a, b, c) {
    if (!a || !b || !c) return 0;
    const ab = { x: a.x - b.x, y: a.y - b.y };
    const cb = { x: c.x - b.x, y: c.y - b.y };
    const dot = ab.x * cb.x + ab.y * cb.y;
    const mag = Math.hypot(ab.x, ab.y) * Math.hypot(cb.x, cb.y);
    if (!mag) return 0;
    return Math.acos(clampNumber(dot / mag, -1, 1)) * 180 / Math.PI;
  }

  function phaseFromAngle(current, angle, previousAngle, kind) {
    const bottomThreshold = kind === "squat" ? 112 : 124;
    const topThreshold = kind === "squat" ? 158 : 154;
    if (angle > topThreshold) return "top";
    if (angle < bottomThreshold) return "bottom";
    if (previousAngle === null) return current === "calibrating" ? "top" : current;
    return angle < previousAngle ? "lowering" : "rising";
  }

  function formFaults(kind, points, confidence) {
    const faults = [];
    if (confidence < 55) faults.push({ code: "low_visibility", penalty: 20, cue: "Step back until your full body stays inside the camera frame." });

    if (kind === "pushup" || kind === "plank") {
      const bodyLine = average([
        angleDegrees(points.left_shoulder, points.left_hip, points.left_ankle),
        angleDegrees(points.right_shoulder, points.right_hip, points.right_ankle)
      ]);
      const shoulderWidth = distance(points.left_shoulder, points.right_shoulder);
      const wristWidth = distance(points.left_wrist, points.right_wrist);
      const handWidthRatio = shoulderWidth ? wristWidth / shoulderWidth : 1;
      if (bodyLine && bodyLine < 158) faults.push({ code: "hips_sagging", penalty: 12, cue: "Brace your core and lift your hips into one long line." });
      if (kind === "pushup" && handWidthRatio > 2.15) faults.push({ code: "hands_wide", penalty: 7, cue: "Bring your hands slightly closer and keep elbows around 45 degrees." });
      return { faults, bodyLine };
    }

    const torsoAngle = angleDegrees(points.left_shoulder, points.left_hip, points.left_knee);
    if (torsoAngle && torsoAngle < 72) faults.push({ code: "torso_folding", penalty: 10, cue: "Keep your chest tall and sit your hips back." });
    return { faults, bodyLine: torsoAngle };
  }

  function analyzeExerciseFrame(analyzer, landmarks, context = {}, now = performance.now()) {
    const exerciseKind = classifyExercise(context.exercise);
    if (analyzer.exerciseKind !== exerciseKind) {
      Object.assign(analyzer, createExerciseAnalyzer(), { exerciseKind });
    }

    const points = Object.fromEntries(Object.keys(LANDMARK_MAP).map((name) => [name, namedPoint(landmarks, name)]));
    const requiredNames =
      exerciseKind === "squat"
        ? ["left_shoulder", "right_shoulder", "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle"]
        : ["nose", "left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip", "left_ankle", "right_ankle"];
    const confidence = Math.round(average(requiredNames.map((name) => points[name].visibility)) * 100);
    const missingParts = visibilityMissingParts(points);
    const { faults, bodyLine } = formFaults(exerciseKind, points, confidence);

    let primaryAngle = bodyLine;
    if (exerciseKind === "pushup") {
      primaryAngle = average([
        angleDegrees(points.left_shoulder, points.left_elbow, points.left_wrist),
        angleDegrees(points.right_shoulder, points.right_elbow, points.right_wrist)
      ]);
    } else if (exerciseKind === "squat") {
      primaryAngle = average([
        angleDegrees(points.left_hip, points.left_knee, points.left_ankle),
        angleDegrees(points.right_hip, points.right_knee, points.right_ankle)
      ]);
    }

    const nextPhase = exerciseKind === "plank" ? "hold" : phaseFromAngle(analyzer.phase, primaryAngle, analyzer.lastPrimaryAngle, exerciseKind);
    analyzer.bottomReached = analyzer.bottomReached || nextPhase === "bottom";
    analyzer.minPrimaryAngle = Math.min(analyzer.minPrimaryAngle, primaryAngle || 180);

    let eventType = "";
    let cue = faults[0]?.cue || "";
    const returnedToTop = exerciseKind !== "plank" && nextPhase === "top" && !["top", "calibrating"].includes(analyzer.phase);
    const formScore = clampNumber(Math.round(100 - faults.reduce((sum, fault) => sum + fault.penalty, 0) - Math.max(0, 65 - confidence) * 0.45), 45, 100);

    if (returnedToTop) {
      const deepEnough = analyzer.bottomReached || analyzer.minPrimaryAngle <= (exerciseKind === "squat" ? 112 : 124);
      const clean = deepEnough && formScore >= 78 && confidence >= 55;
      analyzer.repCount += 1;
      analyzer.cleanReps += clean ? 1 : 0;
      analyzer.partialReps += clean ? 0 : 1;
      if (analyzer.lastRepAtMs) analyzer.tempos = [...analyzer.tempos.slice(-5), now - analyzer.lastRepAtMs];
      analyzer.lastRepAtMs = now;
      analyzer.bottomReached = false;
      analyzer.minPrimaryAngle = 180;
      eventType = clean ? "rep_completed" : "partial_rep";
      cue = clean
        ? `${analyzer.cleanReps}. Clean rep. Keep that same line.`
        : `Partial rep. ${faults[0]?.cue || "Use a deeper controlled range before standing tall."}`;
    } else if (!cue) {
      if (nextPhase === "lowering") cue = exerciseKind === "squat" ? "Control the descent. Knees track over toes." : "Lower with control. Keep your body line strong.";
      else if (nextPhase === "bottom") cue = "Good depth. Press up smoothly now.";
      else if (nextPhase === "rising") cue = "Drive up. Do not rush the last few inches.";
      else cue = exerciseKind === "plank" ? "Strong hold. Breathe slowly and keep ribs tucked." : "I am tracking your tempo and range. Start the next clean rep.";
    }

    const slowTempo =
      analyzer.tempos.length >= 3 &&
      analyzer.tempos[analyzer.tempos.length - 1] > average(analyzer.tempos.slice(0, -1)) * 1.45;
    if (slowTempo && !faults.length) {
      eventType = "fatigue_detected";
      cue = "Tempo is slowing. Take two steady breaths before the next rep.";
    }

    analyzer.phase = nextPhase;
    analyzer.lastPrimaryAngle = primaryAngle;
    analyzer.lastCue = cue;

    return {
      engine: "MediaPipe Pose",
      confidence: clampNumber(confidence, 0, 99),
      fullBodyVisible: missingParts.length === 0 && confidence >= 55,
      missingParts,
      formNote: cue,
      cue,
      eventType,
      exerciseKind,
      phase: nextPhase,
      repCount: analyzer.repCount,
      cleanReps: analyzer.cleanReps,
      partialReps: analyzer.partialReps,
      formScore,
      primaryAngle: Math.round(primaryAngle || 0),
      bodyLineAngle: Math.round(bodyLine || 0),
      faults: faults.map((fault) => fault.code)
    };
  }

  function visibilityMissingParts(points) {
    const groups = [
      ["Head", ["nose"]],
      ["Shoulders", ["left_shoulder", "right_shoulder"]],
      ["Hips", ["left_hip", "right_hip"]],
      ["Knees", ["left_knee", "right_knee"]],
      ["Feet", ["left_ankle", "right_ankle"]]
    ];
    return groups
      .filter(([, names]) => Math.min(...names.map((name) => points[name]?.visibility || 0)) < 0.48)
      .map(([label]) => label);
  }

  function summarizeLandmarks(landmarks, analyzer, context, now) {
    const point = (index) => landmarks?.[index] || {};
    const required = [
      ["Head", 0],
      ["Shoulders", 11, 12],
      ["Hips", 23, 24],
      ["Knees", 25, 26],
      ["Feet", 27, 28]
    ];
    const missingParts = required
      .filter(([, left, right]) => {
        const a = point(left);
        const b = right ? point(right) : a;
        const scoreA = a.visibility ?? a.presence ?? 0;
        const scoreB = b.visibility ?? b.presence ?? 0;
        return Math.min(scoreA, scoreB) < 0.48;
      })
      .map(([label]) => label);
    const confidence = Math.round(
      required.reduce((sum, [, left, right]) => {
        const a = point(left);
        const b = right ? point(right) : a;
        return sum + Math.max(a.visibility ?? a.presence ?? 0, b.visibility ?? b.presence ?? 0);
      }, 0) / required.length * 100
    );
    const shoulderTilt = Math.abs((point(11).y || 0) - (point(12).y || 0));
    const hipTilt = Math.abs((point(23).y || 0) - (point(24).y || 0));
    const formNote =
      shoulderTilt > 0.08
        ? "Level your shoulders before the next rep."
        : hipTilt > 0.08
          ? "Square your hips and keep the movement controlled."
          : "Body line looks steady. Keep the tempo smooth.";

    const analysis = analyzeExerciseFrame(analyzer, landmarks, context, now);
    return {
      ...analysis,
      confidence: Math.max(analysis.confidence, clampNumber(confidence, 0, 99)),
      fullBodyVisible: analysis.fullBodyVisible && missingParts.length === 0,
      missingParts: Array.from(new Set([...analysis.missingParts, ...missingParts])),
      formNote: analysis.formNote || formNote
    };
  }

  function fallbackPose(cameraOn) {
    return {
      engine: "Pose fallback",
      confidence: cameraOn ? 35 : 0,
      fullBodyVisible: false,
      missingParts: cameraOn ? ["Head", "Shoulders", "Hips", "Knees", "Feet"] : ["Hips", "Knees", "Feet"],
      formNote: cameraOn
        ? "Camera is active, but pose tracking has not confirmed your body yet. Step into frame and wait for landmark lock."
        : "Move into view so I can confirm your body position."
    };
  }

  function clampNumber(value, min, max) {
    return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  }

  function createPoseEngine({ getVideo, getContext, onStatus, onResult }) {
    let landmarker = null;
    let analyzer = createExerciseAnalyzer();
    let raf = 0;
    let running = false;
    let loadingPromise = null;
    let lastVideoTime = -1;
    let lastEmit = 0;

    function status(value, message) {
      onStatus?.({ value, message });
    }

    async function start() {
      if (running) return true;
      if (loadingPromise) return loadingPromise;
      const video = getVideo();
      if (!video) {
        status("fallback", "Camera element is not ready yet.");
        onResult?.(fallbackPose(false));
        return false;
      }

      loadingPromise = (async () => {
        try {
        status("loading", "Loading MediaPipe Pose on device...");
        const { FilesetResolver, PoseLandmarker } = await loadMediaPipe();
        const fileset = await FilesetResolver.forVisionTasks(
          `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`
        );
        landmarker = await PoseLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: POSE_MODEL_URL,
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5
        });
        running = true;
        status("live", "MediaPipe Pose is tracking your body.");
        loop();
        return true;
      } catch (error) {
        running = false;
        status("fallback", "Pose model could not load. Using camera-aware fallback.");
        onResult?.(fallbackPose(Boolean(video.srcObject)));
        return false;
      } finally {
        loadingPromise = null;
      }
      })();
      return loadingPromise;
    }

    function loop(now = performance.now()) {
      if (!running) return;
      const video = getVideo();
      if (video?.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        const result = landmarker.detectForVideo(video, now);
        if (now - lastEmit > 500) {
          const landmarks = result.landmarks?.[0];
          onResult?.(
            landmarks
              ? summarizeLandmarks(landmarks, analyzer, getContext?.() || {}, now)
              : fallbackPose(Boolean(video.srcObject))
          );
          lastEmit = now;
        }
      }
      raf = requestAnimationFrame(loop);
    }

    function stop() {
      running = false;
      cancelAnimationFrame(raf);
      landmarker?.close?.();
      landmarker = null;
      analyzer = createExerciseAnalyzer();
      status("idle", "Pose tracking stopped.");
    }

    return { start, stop };
  }

  window.AICoachRuntime = {
    createRealtimeCoach,
    createPoseEngine,
    createExerciseAnalyzer,
    analyzeExerciseFrame,
    fallbackPose
  };
})();
