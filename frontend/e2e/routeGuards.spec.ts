import { test, expect } from '@playwright/test';
import { mockTurnstile, mockApiFallback, loginAs, candidateUser, adminUser } from './fixtures';

test.beforeEach(async ({ page }) => {
  await mockApiFallback(page);
  await mockTurnstile(page);
});

test.describe('Route guards', () => {
  for (const path of ['/dashboard', '/test/abc123', '/coding-test/abc123', '/admin']) {
    test(`logged-out visitor to ${path} is sent to /login`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    });
  }

  test('a candidate cannot open the admin dashboard', async ({ page }) => {
    await loginAs(page, candidateUser);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('a logged-in candidate visiting /login is sent to /dashboard', async ({ page }) => {
    await loginAs(page, candidateUser);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('a logged-in admin visiting /login is sent to /admin', async ({ page }) => {
    await loginAs(page, adminUser);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/admin$/);
  });

  test('an expired session (API returns 401) logs the user out', async ({ page }) => {
    await page.route('**/api/query/**', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Invalid token' }),
      })
    );
    await loginAs(page, candidateUser);
    await page.goto('/dashboard');

    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  });

  test('unknown routes show a not-found message', async ({ page }) => {
    await page.goto('/this-page-does-not-exist');
    await expect(page.getByText('Page Not Found')).toBeVisible();
  });
});
