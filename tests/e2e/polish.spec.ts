import { expect, test, type Page } from '@playwright/test';

/**
 * BATCH-04 — UI polish verification (SEO-001, UI-001, UI-002), run against
 * the production build with the Supabase mock (INFRA-010 class: the live host
 * is unreachable). Labeled MOCK like the rest of the Playwright suite.
 *
 * 1. SEO-001: `/favicon.ico` answers 200 with an `image/*` content type.
 * 2. UI-001: an injected transport failure shows friendly copy — raw engine
 *    strings ("TypeError: Failed to fetch") never reach the banner.
 * 3. UI-002: a truncated todo title carries a `title` tooltip with its full
 *    text (the details sheet remains the full-text path).
 */

const TEST_EMAIL = 'smoke@example.com';
const TEST_PASSWORD = 'Password123!';
const FRIENDLY_NETWORK_COPY =
  "We couldn't reach the server. Check your internet connection and try again.";

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(TEST_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/');
}

async function createTask(page: Page, title: string): Promise<void> {
  await page.getByLabel('New task title').fill(title);
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
}

test.describe('favicon (SEO-001)', () => {
  test('/favicon.ico serves an image', async ({ request }) => {
    const response = await request.get('/favicon.ico');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/');
  });

  test('pages declare an icon link in the head', async ({ page }) => {
    await page.goto('/login');
    const icon = page.locator('head link[rel="icon"]');
    await expect(icon.first()).toHaveAttribute('href', /icon|favicon/);
  });
});

test.describe('friendly network-error copy (UI-001, MOCK)', () => {
  test('mutation failure shows friendly copy, not raw engine strings', async ({ page }) => {
    await login(page);
    await createTask(page, 'Polish failure injection');

    // Fail only the data plane mid-session (auth endpoints keep working).
    await page.route('**/rest/v1/**', (route) => route.abort('failed'));

    const toggle = page.getByRole('checkbox', { name: 'Mark "Polish failure injection" as completed' });
    await toggle.click({ force: true });

    await expect(page.getByText(FRIENDLY_NETWORK_COPY)).toBeVisible();
    await expect(page.getByText('TypeError')).toHaveCount(0);
    await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  });
});

test.describe('truncated-title tooltip (UI-002, MOCK)', () => {
  test('a truncated title exposes its full text via the title attribute', async ({ page }) => {
    await login(page);
    const longTitle =
      'Quarterly planning session with the design guild to review the ' +
      'roadmap, the migration checklist, and every open regression item';
    await createTask(page, longTitle);

    const span = page.locator('span.truncate').filter({ hasText: longTitle.slice(0, 24) });
    await expect(span.first()).toHaveAttribute('title', longTitle);
  });
});
