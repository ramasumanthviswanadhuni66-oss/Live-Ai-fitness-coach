import { describe, expect, test } from "vitest";

import { isAppleVisionPoseProviderAvailable, normalizeIOSPoseResult } from "../pose";

describe("iOS pose provider bridge", () => {
  test("normalizes Apple Vision landmarks into app pose frames", () => {
    const frame = normalizeIOSPoseResult({
      timestampMs: 123,
      landmarks: {
        nose: { x: 0.5, y: 0.1, confidence: 0.9 },
        leftShoulder: { x: 0.35, y: 0.25, confidence: 0.8 },
        rightShoulder: { x: 0.65, y: 0.25, confidence: 0.8 }
      }
    });

    expect(frame.source).toBe("camera");
    expect(frame.landmarks.nose?.visibility).toBe(0.9);
    expect(frame.landmarks.left_shoulder?.x).toBe(0.35);
  });

  test("does not report Apple Vision as available when native module is missing", () => {
    expect(isAppleVisionPoseProviderAvailable()).toBe(false);
  });
});
