import { test, expect } from '@playwright/test';
import { mockTurnstile, mockApiFallback, candidateUser, adminUser } from './fixtures';

test.beforeEach(async ({ page }) => {
  await mockApiFallback(page);
  await mockTurnstile(page);
});

test.describe('Login page', () => {
  test('renders the login form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel('Professional Email')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();
    await expect(page.getByRole('link', { name: /forgot password/i })).toBeVisible();
  });

  test('sign-in button stays disabled until the captcha is solved', async ({ page }) => {
    // Block the captcha script entirely: the user can never get a token.
    await page.route('https://challenges.cloudflare.com/**', (route) => route.abort());
    await page.goto('/login');

    const button = page.getByRole('button', { name: 'Complete Captcha Below' });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
  });

  test('shows a validation error for an email without a domain suffix', async ({ page }) => {
    let loginCalled = false;
    await page.route('**/api/auth/login', (route) => {
      loginCalled = true;
      return route.fulfill({ status: 200, body: '{}' });
    });

    await page.goto('/login');
    await page.getByLabel('Professional Email').fill('student@college');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Please use a valid email address.')).toBeVisible();
    expect(loginCalled).toBe(false);
  });

  test('shows a validation error for a password shorter than 8 characters', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Professional Email').fill('student@college.edu');
    await page.getByLabel('Password').fill('short');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Password must be at least 8 characters.')).toBeVisible();
  });

  test('shows the server error message when credentials are wrong', async ({ page }) => {
    await page.route('**/api/auth/login', (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Invalid email or password' }),
      })
    );

    await page.goto('/login');
    await page.getByLabel('Professional Email').fill('student@college.edu');
    await page.getByLabel('Password').fill('wrongpassword');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('candidate login sends the right payload and lands on the dashboard', async ({ page }) => {
    let sentBody: Record<string, unknown> | null = null;
    await page.route('**/api/auth/login', async (route) => {
      sentBody = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ token: 'jwt-123', user: candidateUser }),
      });
    });

    await page.goto('/login');
    await page.getByLabel('Professional Email').fill('  Candidate@College.EDU ');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    expect(sentBody).toEqual({
      email: 'candidate@college.edu',
      password: 'password123',
      turnstileToken: 'e2e-turnstile-token',
    });
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('jwt-123');
  });

  test('admin login lands on the admin dashboard', async ({ page }) => {
    await page.route('**/api/auth/login', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ token: 'jwt-admin', user: adminUser }),
      })
    );

    await page.goto('/login');
    await page.getByLabel('Professional Email').fill('admin@college.edu');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/admin$/);
  });
});
