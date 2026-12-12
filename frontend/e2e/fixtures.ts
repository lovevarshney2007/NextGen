import type { Page } from '@playwright/test';

export const candidateUser = {
  id: 'u-1',
  name: 'Test Candidate',
  email: 'candidate@college.edu',
  role: 'candidate' as const,
};

export const adminUser = {
  id: 'a-1',
  name: 'Test Admin',
  email: 'admin@college.edu',
  role: 'admin' as const,
};

/**
 * Replace Cloudflare Turnstile with a stub that "solves" the captcha
 * instantly, so tests are deterministic and need no network.
 */
export async function mockTurnstile(page: Page) {
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
        window.turnstile = {
          render: function (el, opts) {
            setTimeout(function () { opts.callback('e2e-turnstile-token'); }, 50);
            return 'e2e-widget';
          },
          reset: function () {},
          remove: function () {},
          getResponse: function () { return 'e2e-turnstile-token'; },
          isExpired: function () { return false; },
          execute: function () {},
        };
        var m = /onload=([^&]+)/.exec((document.currentScript || {}).src || '');
        if (m && typeof window[m[1]] === 'function') window[m[1]]();
      `,
    })
  );
}

/**
 * Answer every backend call with an empty success response unless a test
 * registers a more specific route afterwards (later routes take priority).
 */
export async function mockApiFallback(page: Page) {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  );
  // List endpoints the candidate dashboard reads: empty lists by default.
  await page.route(/\/api\/query\/(tests\/available|submissions\/me)/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  );
  await page.route('**/health', (route) => route.fulfill({ status: 200, body: '{}' }));
  await page.route('**/socket.io/**', (route) => route.abort());
}

/** Start the page with a stored session, as if the user had logged in before. */
export async function loginAs(page: Page, user: typeof candidateUser | typeof adminUser) {
  // Init scripts run on every navigation; only seed the session on the first
  // load so tests can still observe the app clearing it (e.g. after a 401).
  await page.addInitScript((u) => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    localStorage.setItem('token', 'e2e-jwt-token');
    localStorage.setItem('user', JSON.stringify(u));
  }, user);
}
