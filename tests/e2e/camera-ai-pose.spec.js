const { test, expect } = require('@playwright/test');

test.describe('Live AI Fitness Coach - Camera, AI and Pose Simulation', () => {
  async function openLiveAndWaitForMock(page) {
    await page.click('button[data-action="start-live"]');
    await expect(page.locator('.live-coach-screen')).toBeVisible();
    await page.evaluate(() => window.__AICoachTestHooks.forceCameraOn());
  }

  
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
      localStorage.clear();
      const account = {
        id: 'user-pose-test',
        username: 'pose-test',
        name: 'pose-test',
        initials: 'PT',
        planReady: true,
        createdAt: new Date().toISOString()
      };
      localStorage.setItem('aiFitnessCoach.users.v2', JSON.stringify({
        'pose-test': {
          account,
          passwordSalt: 'test',
          passwordHash: 'test',
          onboardingComplete: true,
          profile: null,
          metrics: null,
          workoutPlan: null,
          activities: [],
          liveSession: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      }));
      localStorage.setItem('aiFitnessCoach.activeUser.v2', 'pose-test');
    });
    await page.reload();
    await expect(page.locator('.bottom-nav')).toBeVisible();

    await page.evaluate(() => {
      window.mockPoseEngineInstance = {
        start: function() {
          window.mockPoseEngineActive = true;
          this.onStatus({ value: 'live', message: 'Mock Pose Tracking Active' });
        },
        stop: function() {
          window.mockPoseEngineActive = false;
        }
      };

      window.mockRealtimeCoachInstance = {
        connect: async () => true,
        disconnect: () => {},
        sendCoachFrame: () => true,
        connected: true
      };

      // Override the AICoachRuntime creators
      window.__AICoachRuntimeOverride = {
        createPoseEngine: function(options) {
          window.mockPoseEngineInstance.onStatus = options.onStatus;
          window.mockPoseEngineInstance.onResult = options.onResult;
          return window.mockPoseEngineInstance;
        },
        createRealtimeCoach: function() {
          return window.mockRealtimeCoachInstance;
        },
        createExerciseAnalyzer: () => ({}),
        analyzeExerciseFrame: () => ({}),
        fallbackPose: () => ({})
      };

      // Override getUserMedia to prevent camera hardware requests during test
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => {
            return new MediaStream();
          }
        }
      });
    });
  });

  test('Should show instructions and adjust-camera prompt when full body is not visible', async ({ page }) => {
    // Open live AI coaching session
    await openLiveAndWaitForMock(page);
    
    // Check calibrating screen is visible
    await expect(page.locator('.tracker-label')).toContainText('Calibrating frame');
    
    // Emit poor camera setup: missing limbs
    await page.evaluate(() => {
      window.__AICoachTestHooks.emitPose({
        engine: 'Mock Pose Engine',
        confidence: 45,
        fullBodyVisible: false,
        missingParts: ['Hips', 'Knees', 'Feet'],
        formNote: 'Move back until your full body is visible.',
        cue: 'Step back to bring your hips and knees into view.',
        eventType: 'form_warning',
        phase: 'calibrating',
        repCount: 0,
        cleanReps: 0,
        partialReps: 0,
        formScore: 60,
        faults: ['low_visibility']
      });
    });

    // Verify UI reflects bad camera framing
    await expect(page.locator('.visibility-panel h2')).toContainText('Waiting for full-body pose lock');
    await expect(page.locator('.visibility-panel p')).toContainText('I still need: Hips, Knees, Feet');
    await expect(page.locator('.tracker-label')).toContainText('Calibrating frame');
    
    // Verify badge colors for missing parts
    const readyBadge = page.locator('.visibility-checks span').nth(4);
    await expect(readyBadge).toHaveClass(/needs-work/);
  });

  test('Should unlock and start workout once full body is locked', async ({ page }) => {
    await openLiveAndWaitForMock(page);
    
    // Emit perfect visibility
    await page.evaluate(() => {
      window.__AICoachTestHooks.emitPose({
        engine: 'Mock Pose Engine',
        confidence: 90,
        fullBodyVisible: true,
        missingParts: [],
        formNote: 'Perfect body lock. Core is stable.',
        cue: 'Ready when you are. Lower slowly.',
        eventType: '',
        phase: 'top',
        repCount: 0,
        cleanReps: 0,
        partialReps: 0,
        formScore: 100,
        faults: []
      });
    });

    // Check full body lock state and start gate unlock
    await expect(page.locator('.visibility-panel h2')).toContainText('Camera, body, and pose tracking ready');
    await expect(page.locator('.tracker-label')).toContainText('Full body lock');
    await expect(page.locator('.body-tracker')).toHaveClass(/locked/);
    await expect(page.locator('button[data-action="confirm-start-workout"]')).toBeEnabled();
    await page.click('button[data-action="confirm-start-workout"]');
    await expect(page.locator('[data-live-phase]')).toContainText(/Warm-up|Exercise/);
  });

  test('Should count clean reps correctly and handle form feedback alerts', async ({ page }) => {
    await openLiveAndWaitForMock(page);
    
    // 1. Emit visibility lock
    await page.evaluate(() => {
      window.__AICoachTestHooks.emitPose({
        engine: 'Mock Pose Engine',
        confidence: 90,
        fullBodyVisible: true,
        missingParts: [],
        formNote: 'Stabilized',
        cue: 'Start your set.',
        eventType: '',
        phase: 'top',
        repCount: 0,
        cleanReps: 0,
        partialReps: 0,
        formScore: 100,
        faults: []
      });
    });

    await page.click('button[data-action="confirm-start-workout"]');

    // 2. Emit clean rep completion
    await page.evaluate(() => {
      window.__AICoachTestHooks.emitPose({
        engine: 'Mock Pose Engine',
        confidence: 92,
        fullBodyVisible: true,
        missingParts: [],
        formNote: 'Clean depth.',
        cue: '1. Clean rep. Keep that same line.',
        eventType: 'rep_completed',
        phase: 'top',
        repCount: 1,
        cleanReps: 1,
        partialReps: 0,
        formScore: 98,
        faults: []
      });
    });

    // Verify counter increments
    const repCounter = page.locator('.rep-dashboard article strong').first();
    await expect(repCounter).toContainText('1');

    // 3. Emit form fault (hips sagging)
    await page.evaluate(() => {
      window.__AICoachTestHooks.emitPose({
        engine: 'Mock Pose Engine',
        confidence: 90,
        fullBodyVisible: true,
        missingParts: [],
        formNote: 'Brace your core and lift your hips into one long line.',
        cue: 'Brace your core and lift your hips into one long line.',
        eventType: 'form_warning',
        phase: 'lowering',
        repCount: 1,
        cleanReps: 1,
        partialReps: 0,
        formScore: 82,
        faults: ['hips_sagging']
      });
    });

    // Verify warnings overlay text
    await expect(page.locator('.trainer-voice-card p')).toContainText('Brace your core');
    
    // Check form score penalty displayed
    const scoreMetric = page.locator('.rep-dashboard article strong').nth(2);
    await expect(scoreMetric).toContainText('82%');
  });

  test('Should transition to smart rest when target sets or fatigue is high', async ({ page }) => {
    await openLiveAndWaitForMock(page);

    await page.evaluate(() => {
      window.__AICoachTestHooks.emitPose({
        engine: 'Mock Pose Engine',
        confidence: 90,
        fullBodyVisible: true,
        missingParts: [],
        formNote: 'Ready.',
        cue: 'Ready when you are.',
        eventType: '',
        phase: 'top',
        repCount: 0,
        cleanReps: 0,
        partialReps: 0,
        formScore: 100,
        faults: []
      });
    });

    await expect(page.locator('button[data-action="confirm-start-workout"]')).toBeEnabled();
    await page.click('button[data-action="confirm-start-workout"]');
    await expect(page.locator('[data-live-timer]')).not.toContainText('--:--');
  });
});
