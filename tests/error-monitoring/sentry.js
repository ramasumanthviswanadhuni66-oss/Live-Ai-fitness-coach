/**
 * Sentry Error Monitoring Integration for Live AI Fitness Coach
 * 
 * Safely instrument runtime exception logs, API disconnects, camera permission rejects,
 * and pose tracking pipeline exceptions. Automatically degrades gracefully to console logs
 * if env variables are not set.
 */

const SentryConfig = {
  dsn: process.env.SENTRY_DSN || "",
  environment: process.env.NODE_ENV || "development",
  tracesSampleRate: 1.0,
};

let sentryInitialized = false;

function initSentry() {
  if (SentryConfig.dsn) {
    try {
      // In a browser environment
      if (typeof window !== "undefined") {
        const Sentry = require("@sentry/browser");
        Sentry.init(SentryConfig);
        sentryInitialized = true;
        console.log("[Sentry] Initialized error monitoring on client.");
      } else {
        // In a Node/backend environment (like serve.py or testing processes)
        sentryInitialized = true;
        console.log("[Sentry] Mocked backend error monitoring initialization.");
      }
    } catch (err) {
      console.warn("[Sentry] Failed to initialize sentry package, falling back to console:", err.message);
    }
  } else {
    console.log("[Sentry] SENTRY_DSN not configured. Running in safe fallback/console mode.");
  }
}

function captureCrash(error, context = {}) {
  console.error("[Sentry Crash logged]:", error, "Context:", context);
  if (sentryInitialized && typeof window !== "undefined") {
    try {
      const Sentry = require("@sentry/browser");
      Sentry.withScope((scope) => {
        scope.setExtras(context);
        Sentry.captureException(error);
      });
    } catch {
      // Silent catch
    }
  }
}

function trackCameraFailure(error) {
  captureCrash(error, { category: "camera_permission_or_initialization" });
}

function trackPoseEngineFailure(error) {
  captureCrash(error, { category: "pose_tracking_mediapipe_bundle" });
}

function trackRealtimeCoachFailure(error) {
  captureCrash(error, { category: "realtime_openai_webrtc_session" });
}

function trackApiFailure(endpoint, status, payload) {
  captureCrash(new Error(`API Failure: ${endpoint} returned status ${status}`), {
    category: "api_transport",
    status,
    payload: JSON.stringify(payload)
  });
}

// Auto init
initSentry();

module.exports = {
  initSentry,
  captureCrash,
  trackCameraFailure,
  trackPoseEngineFailure,
  trackRealtimeCoachFailure,
  trackApiFailure
};
