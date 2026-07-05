import type { PoseFrame, PoseLandmark, PoseLandmarkName } from "./types";

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function landmark(frame: PoseFrame, name: PoseLandmarkName) {
  return frame.landmarks[name];
}

export function landmarkConfidence(point: PoseLandmark | undefined) {
  if (!point) return 0;
  return point.visibility ?? point.score ?? 1;
}

export function averageConfidence(frame: PoseFrame, names: PoseLandmarkName[]) {
  if (!names.length) return 0;
  const total = names.reduce((sum, name) => sum + landmarkConfidence(landmark(frame, name)), 0);
  return total / names.length;
}

export function distance(a: PoseLandmark | undefined, b: PoseLandmark | undefined) {
  if (!a || !b) return 0;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function angleDegrees(a: PoseLandmark | undefined, b: PoseLandmark | undefined, c: PoseLandmark | undefined) {
  if (!a || !b || !c) return 0;
  const ab = { x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) };
  const cb = { x: c.x - b.x, y: c.y - b.y, z: (c.z ?? 0) - (b.z ?? 0) };
  const dot = ab.x * cb.x + ab.y * cb.y + ab.z * cb.z;
  const abLength = Math.sqrt(ab.x * ab.x + ab.y * ab.y + ab.z * ab.z);
  const cbLength = Math.sqrt(cb.x * cb.x + cb.y * cb.y + cb.z * cb.z);
  if (!abLength || !cbLength) return 0;
  const cosine = clamp(dot / (abLength * cbLength), -1, 1);
  return Math.acos(cosine) * (180 / Math.PI);
}

export function averageAngles(values: number[]) {
  const valid = values.filter((value) => Number.isFinite(value) && value > 0);
  if (!valid.length) return 0;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}
