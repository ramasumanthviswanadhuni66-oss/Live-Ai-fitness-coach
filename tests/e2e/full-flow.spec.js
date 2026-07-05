const { test, expect } = require('@playwright/test');

async function createAccountAndFinishOnboarding(page, username = `athlete-${Date.now()}`) {
  await page.goto('/');
  await page.click('button[data-action="show-create-account"]');
  await page.fill('input[data-key="username"]', username);
  await page.fill('input[data-key="password"]', 'strongpass1');
  await page.click('button[data-action="create-account"]');
  await expect(page.locator('.onboarding-screen')).toBeVisible();

  for (let index = 0; index < 32; index += 1) {
    const next = page.locator('button[data-action="next-step"]');
    if (!(await next.isVisible())) break;
    await next.click();
    if (await page.getByRole('button', { name: 'Open dashboard' }).isVisible()) break;
  }

  await expect(page.getByRole('button', { name: 'Open dashboard' })).toBeVisible();
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await expect(page.locator('.bottom-nav')).toBeVisible();
  return username;
}

test.describe('Live AI Fitness Coach - Full App Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
  });

  test('shows account-first welcome with login and create account actions', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toContainText("Hello, I'm your personal AI coach");
    await expect(page.locator('button[data-action="show-create-account"]')).toBeVisible();
    await expect(page.locator('.login-button')).toBeVisible();
    await expect(page.locator('.profile-nav-button')).toBeVisible();
    await expect(page.locator('.support-nav-button')).toBeVisible();
  });

  test('creates account, asks onboarding once, saves plan, logs out, and logs back into dashboard', async ({ page }) => {
    const username = await createAccountAndFinishOnboarding(page);

    await expect(page.locator('.plan-launch-button')).toContainText('View My 3-Month Workout Plan');
    await page.click('.profile-nav-button');
    await expect(page.locator('.account-sheet')).toBeVisible();
    await page.click('button[data-action="logout"]');
    await expect(page.locator('.confirm-card')).toContainText('Log out?');
    await page.click('button[data-action="confirm-logout"]');

    await expect(page.locator('.login-button')).toBeVisible();
    await page.click('.login-button');
    await page.fill('input[data-key="username"]', username);
    await page.fill('input[data-key="password"]', 'strongpass1');
    await page.click('button[data-action="login-account"]');

    await expect(page.locator('.bottom-nav')).toBeVisible();
    await expect(page.locator('.onboarding-screen')).toHaveCount(0);
    await expect(page.locator('h1.home-title')).toContainText('Your training dashboard');
  });

  test('opens workout plan page with expandable sections and full 12-week view', async ({ page }) => {
    await createAccountAndFinishOnboarding(page);
    await page.click('button[data-action="open-plan"]');

    await expect(page.locator('.plan-hero-card')).toBeVisible();
    await expect(page.locator('.plan-section-card')).toHaveCount(5);
    await page.click('button[data-action="toggle-plan-section"][data-section="Warm-up"]');
    await page.click('button[data-action="toggle-plan-section"][data-section="Warm-up"]');
    await expect(page.locator('.plan-exercise-card').first()).toBeVisible();

    await page.click('button[data-action="plan-view"][data-view="full"]');
    await expect(page.locator('.full-plan-list .plan-card')).toHaveCount(12);
  });

  test('navigates Daily and support, then adds a running activity through the list-first flow', async ({ page }) => {
    await createAccountAndFinishOnboarding(page);

    await page.click('button[data-action="tab"][data-tab="daily"]');
    await expect(page.locator('.streak-hero')).toBeVisible();
    await page.click('button[data-action="begin-add-activity"]');
    await expect(page.locator('.activity-choice-panel')).toBeVisible();
    await page.click('button[data-action="draft-activity"][data-activity="Running"]');

    const durationInput = page.locator('input[data-action="activity-draft"][data-key="duration"]');
    const distanceInput = page.locator('input[data-action="activity-draft"][data-key="distance"]');
    await expect(durationInput).toBeVisible();
    await expect(distanceInput).toBeVisible();
    await durationInput.fill('45');
    await distanceInput.fill('7.2');
    await page.click('button[data-action="save-activity"]');
    await expect(page.locator('.today-workout-card strong')).toContainText('Running');

    await page.click('.support-nav-button');
    await expect(page.locator('.support-screen')).toBeVisible();
    await expect(page.locator('.support-action-card')).toHaveCount(10);
  });
});
