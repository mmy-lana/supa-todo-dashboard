import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Realtime channel behaviour (plan §3.3, Step 4.3).
 *
 * `mock-supabase.mjs` emulates the Phoenix handshake and pushes
 * `postgres_changes` frames after each REST mutation. That is not Postgres CDC,
 * but it does exercise the client's subscription, its echo-suppression and its
 * degradation banner against a real browser socket — which is exactly the part
 * of the Realtime path that can regress here without a live project
 * (INFRA-001). Labeled MOCK accordingly.
 */

const MOCK_URL = 'http://127.0.0.1:45454';
const TEST_EMAIL = 'smoke@example.com';
const TEST_PASSWORD = 'Password123!';

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(TEST_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/');
  await page.waitForSelector('li[data-todo-id]');
}

/** Password grant straight against the mock, i.e. a second client's session. */
async function accessToken(request: APIRequestContext): Promise<string> {
  const response = await request.post(`${MOCK_URL}/auth/v1/token?grant_type=password`, {
    data: { email: TEST_EMAIL, password: TEST_PASSWORD },
  });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { access_token: string };
  return body.access_token;
}

test.describe('realtime channel (MOCK)', () => {
  test('the channel subscribes without showing the degradation banner', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });

    await login(page);

    // The banner only renders when the channel reports CHANNEL_ERROR/TIMED_OUT.
    await expect(page.getByText('Live updates unavailable')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your tasks' })).toBeVisible();

    const socketFailures = consoleErrors.filter((text) => /WebSocket|realtime/i.test(text));
    expect(socketFailures, `realtime console errors: ${JSON.stringify(consoleErrors)}`).toEqual(
      []
    );
  });

  test('a row inserted by another client appears without a reload', async ({ page, request }) => {
    await login(page);
    const token = await accessToken(request);
    const title = `Realtime fixture ${Date.now()}`;

    const insert = await request.post(`${MOCK_URL}/rest/v1/todos`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      data: {
        user_id: '11111111-1111-4111-8111-111111111111',
        title,
        priority: 'medium',
        is_completed: false,
      },
    });
    expect(insert.ok()).toBe(true);

    // No navigation, no refresh: the row has to arrive through the channel.
    await expect(page.getByText(title, { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/$/);
  });
});
