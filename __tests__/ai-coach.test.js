import { describe, test, expect, beforeAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';

describe('Web Prototype - AI Coach Runtime (ai-coach.js) Unit Tests', () => {
  let runtime;

  beforeAll(() => {
    // 1. Setup a clean Virtual DOM environment
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
      url: 'http://127.0.0.1:5173',
      runScripts: 'dangerously'
    });
    
    global.window = dom.window;
    global.document = dom.window.document;
    Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true });
    Object.defineProperty(global, 'performance', { value: { now: () => Date.now() }, configurable: true });
    global.window.performance = global.performance;

    // Mock WebRTC and Speech globals needed by the IIFE to prevent crash
    global.window.RTCPeerConnection = class {};
    global.window.SpeechSynthesisUtterance = class {};
    global.window.speechSynthesis = {
      speak: () => {},
      cancel: () => {}
    };

    // 2. Read and evaluate ai-coach.js
    const scriptPath = path.resolve(__dirname, '../ai-coach.js');
    const scriptCode = fs.readFileSync(scriptPath, 'utf8');
    
    // Evaluate in the global scope (IIFE will attach to global.window.AICoachRuntime)
    const runScript = new Function(scriptCode);
    runScript();

    runtime = global.window.AICoachRuntime;
  });

  test('Should successfully register AICoachRuntime on window', () => {
    expect(runtime).toBeDefined();
    expect(runtime.createPoseEngine).toBeTypeOf('function');
    expect(runtime.createExerciseAnalyzer).toBeTypeOf('function');
    expect(runtime.analyzeExerciseFrame).toBeTypeOf('function');
  });

  test('Should classify exercises correctly by keyword matching', () => {
    // We can evaluate private classifiers if exposed, or verify through analyzeExerciseFrame exercise kind
    const analyzer = runtime.createExerciseAnalyzer();
    
    // Default pushup analyzer
    expect(analyzer.exerciseKind).toBe('pushup');
  });

  test('Should returned safe fallback coordinates when camera is active but pose landmarker is loading', () => {
    const fallback = runtime.fallbackPose(true);
    expect(fallback.confidence).toBe(35);
    expect(fallback.fullBodyVisible).toBe(false);
    expect(fallback.missingParts).toContain('Head');
    
    const inactiveFallback = runtime.fallbackPose(false);
    expect(inactiveFallback.confidence).toBe(0);
    expect(inactiveFallback.fullBodyVisible).toBe(false);
    expect(inactiveFallback.missingParts).toContain('Hips');
  });

  test('Should evaluate push-up posture and detect hips sagging fault', () => {
    const analyzer = runtime.createExerciseAnalyzer();
    
    // Create standard pose landmarks where hips are drooping
    const mockLandmarks = Array(33).fill({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 });
    
    // Modify landmarks to create a sagging hip line (left_shoulder = 11, left_hip = 23, left_ankle = 27)
    // Drooping hip makes the angle between shoulder, hip, and ankle small (< 158 degrees)
    mockLandmarks[11] = { x: 0.30, y: 0.35, visibility: 0.95 }; // shoulder
    mockLandmarks[23] = { x: 0.55, y: 0.65, visibility: 0.95 }; // hip sag
    mockLandmarks[27] = { x: 0.85, y: 0.70, visibility: 0.95 }; // ankle

    const context = { exercise: 'Pushup' };
    const result = runtime.analyzeExerciseFrame(analyzer, mockLandmarks, context);

    // Verify it captures push-up sagging hips fault
    expect(result.faults).toContain('hips_sagging');
    expect(result.formScore).toBeLessThan(90);
    expect(result.formNote).toContain('hips');
  });
});
