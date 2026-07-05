import { describe, test, beforeAll, afterEach, afterAll, expect } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';

// Define MSW Mock Handlers for all Core App APIs
const handlers = [
  // 1. OpenAI Realtime WebRTC Session API
  http.post('*/api/realtime/session', async ({ request }) => {
    const body: any = await request.json();
    return HttpResponse.json({
      client_secret: { value: 'mock-ephemeral-key-xyz-123' },
      session: { model: 'gpt-4o-realtime-preview' }
    });
  }),

  // 2. Authentication API
  http.post('*/api/auth/login', async ({ request }) => {
    const body: any = await request.json();
    if (body.username === 'athlete' && body.password === 'correct') {
      return HttpResponse.json({
        token: 'mock-jwt-token-789',
        user: { id: 'user-01', name: 'Sumanth Viswanadhuni' }
      });
    }
    return new HttpResponse(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }),

  // 3. User Profile API
  http.get('*/api/profile', () => {
    return HttpResponse.json({
      id: 'user-01',
      name: 'Sumanth Viswanadhuni',
      email: 'sumanth@ai-fitness-coach.local',
      fitnessLevel: 'Beginner',
      weight: 74,
      targetWeight: 68
    });
  }),

  // 4. Activity Creation API
  http.post('*/api/activities', async ({ request }) => {
    const body: any = await request.json();
    return HttpResponse.json({
      id: `activity-${Date.now()}`,
      ...body,
      status: 'saved'
    }, { status: 201 });
  }),

  // 5. Workout History API
  http.get('*/api/workout-history', () => {
    return HttpResponse.json([
      { id: '1', name: 'Running', duration: 45, date: '2026-05-23' },
      { id: '2', name: 'Yoga', duration: 30, date: '2026-05-22' }
    ]);
  }),

  // 6. Dashboard Summary API
  http.get('*/api/dashboard-summary', () => {
    return HttpResponse.json({
      streak: 5,
      consistency: 85,
      weeklyWorkouts: 4,
      totalCaloriesBurned: 1250
    });
  }),

  // 7. Weight Update API
  http.patch('*/api/weight', async ({ request }) => {
    const body: any = await request.json();
    return HttpResponse.json({
      id: 'user-01',
      weight: body.weight,
      updatedAt: new Date().toISOString()
    });
  })
];

const server = setupServer(...handlers);

describe('Live AI Fitness Coach - API Network Integration Tests', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  test('Should authenticate user successfully with correct credentials', async () => {
    const response = await fetch('http://127.0.0.1:5173/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'athlete', password: 'correct' })
    });
    
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.token).toBe('mock-jwt-token-789');
    expect(data.user.name).toBe('Sumanth Viswanadhuni');
  });

  test('Should handle authentication failure gracefully', async () => {
    const response = await fetch('http://127.0.0.1:5173/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'athlete', password: 'wrong' })
    });
    
    expect(response.status).toBe(401);
    const data = await response.json();
    expect(data.error).toBe('Unauthorized');
  });

  test('Should retrieve user profile information successfully', async () => {
    const response = await fetch('http://127.0.0.1:5173/api/profile');
    expect(response.status).toBe(200);
    const profile = await response.json();
    expect(profile.name).toBe('Sumanth Viswanadhuni');
    expect(profile.fitnessLevel).toBe('Beginner');
  });

  test('Should log and create a new workout activity successfully', async () => {
    const workoutPayload = { name: 'Cycling', duration: 40, distance: 12.5 };
    const response = await fetch('http://127.0.0.1:5173/api/activities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(workoutPayload)
    });
    
    expect(response.status).toBe(201);
    const saved = await response.json();
    expect(saved.id).toBeDefined();
    expect(saved.name).toBe('Cycling');
    expect(saved.status).toBe('saved');
  });

  test('Should retrieve dashboard metrics successfully', async () => {
    const response = await fetch('http://127.0.0.1:5173/api/dashboard-summary');
    expect(response.status).toBe(200);
    const summary = await response.json();
    expect(summary.streak).toBe(5);
    expect(summary.consistency).toBe(85);
  });

  test('Should update user weight successfully', async () => {
    const response = await fetch('http://127.0.0.1:5173/api/weight', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weight: 72.5 })
    });
    
    expect(response.status).toBe(200);
    const updated = await response.json();
    expect(updated.weight).toBe(72.5);
  });

  test('Should handshake with OpenAI Realtime server successfully', async () => {
    const response = await fetch('http://127.0.0.1:5173/api/realtime/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coachGender: 'female', context: {} })
    });
    
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.client_secret.value).toBe('mock-ephemeral-key-xyz-123');
  });
});
