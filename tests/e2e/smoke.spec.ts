import { expect, test, type Page } from '@playwright/test';

/**
 * REL-001 — Playwright smoke suite (auth redirect, CRUD, filters, XSS payload)
 * plus SEC-003 header assertions.
 *
 * Runs the production build against `mock-supabase.mjs` (the live project host
 * is unreachable — INFRA-001), so this validates client behaviour end to end
 * in a real browser against a contract-shaped backend, not the real
 * PostgREST/GoTrue contract. Labeled MOCK accordingly.
 */

const TEST_EMAIL = 'smoke@example.com';
const TEST_PASSWORD = 'Password123!';

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(TEST_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/');
}

/** Fills the quick-create composer and submits it. */
async function createTask(page: Page, title: string, description?: string): Promise<void> {
  await page.getByLabel('New task title').fill(title);
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
  if (description !== undefined) {
    await page.getByRole('button', { name: `Open details for ${title}` }).click();
    await page.getByLabel('Description').fill(description);
    await page.getByRole('button', { name: 'Save changes' }).click();
  }
}

test.describe('auth boundary', () => {
  test('unauthenticated visit to / redirects to /login', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('visiting /login while signed in redirects to the dashboard', async ({ page }) => {
    await login(page);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('CRUD round-trip (MOCK)', () => {
  test('create, complete, edit, and delete a task through the UI', async ({ page }) => {
    await login(page);

    // Create via the quick composer.
    await createTask(page, 'Smoke CRUD task');

    // Toggle complete through the row action (a visually-hidden checkbox
    // input whose styled span covers its box — force the click past the
    // actionability check; the label forwards it to the input).
    const toggle = page.getByRole('checkbox', { name: 'Mark "Smoke CRUD task" as completed' });
    await toggle.click({ force: true });
    await expect(
      page.getByRole('checkbox', { name: 'Mark "Smoke CRUD task" as active' })
    ).toBeVisible();

    // Edit through the details sheet.
    await page.getByRole('button', { name: 'Open details for Smoke CRUD task' }).click();
    await page.getByLabel('Title', { exact: true }).fill('Smoke CRUD task (edited)');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      page.getByRole('button', { name: 'Open details for Smoke CRUD task (edited)' })
    ).toBeVisible();

    // Delete through the details sheet confirm step (saving closes the sheet,
    // so re-open it for the delete flow).
    await page.getByRole('button', { name: 'Open details for Smoke CRUD task (edited)' }).click();
    await page.getByRole('button', { name: 'Delete task' }).first().click();
    await expect(page.getByText('Delete this task?')).toBeVisible();
    await page.getByRole('button', { name: 'Delete task' }).last().click();
    await expect(
      page.getByRole('button', { name: 'Open details for Smoke CRUD task (edited)' })
    ).toHaveCount(0);
  });
});

test.describe('filters (BUG-001 regression guard)', () => {
  test('non-matching search shows "No matching tasks" and Reset filters restores the list', async ({
    page,
  }) => {
    await login(page);
    await createTask(page, 'Filter fixture one');

    await page.getByLabel('Search tasks').fill('zzz-no-match');
    await expect(page.getByText('No matching tasks')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reset filters' })).toBeVisible();

    await page.getByRole('button', { name: 'Reset filters' }).click();
    await expect(page.getByText('Filter fixture one', { exact: true })).toBeVisible();
  });

  test('status filter narrows the visible list', async ({ page }) => {
    await login(page);
    await createTask(page, 'Status fixture active');
    await createTask(page, 'Status fixture completed');
    await page
      .getByRole('checkbox', { name: 'Mark "Status fixture completed" as completed' })
      .click({ force: true });

    await page
      .getByRole('group', { name: 'Filter by status' })
      .getByRole('button', { name: 'Completed' })
      .click();
    await expect(page.getByText('Status fixture completed', { exact: true })).toBeVisible();
    await expect(page.getByText('Status fixture active', { exact: true })).toHaveCount(0);

    await page
      .getByRole('group', { name: 'Filter by status' })
      .getByRole('button', { name: 'Active' })
      .click();
    await expect(page.getByText('Status fixture active', { exact: true })).toBeVisible();
    await expect(page.getByText('Status fixture completed', { exact: true })).toHaveCount(0);
  });
});

test.describe('XSS payload handling (MOCK)', () => {
  test('markup in title and description renders inert', async ({ page }) => {
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });

    await login(page);

    const payload = '<img src=x onerror="window.__xss=1">';
    await createTask(page, payload);

    // Inject the payload into the description via the details sheet too.
    await page.getByRole('button', { name: `Open details for ${payload}` }).click();
    await page.getByLabel('Description').fill('<script>window.__xss2=1</script>');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.keyboard.press('Escape');

    // The payload must render as literal text and execute nothing.
    await expect(page.getByText(payload, { exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__xss)).toBeUndefined();
    expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__xss2)).toBeUndefined();
    expect(await page.locator('img[src="x"]').count()).toBe(0);
    expect(dialogs).toEqual([]);
  });
});

test.describe('security headers (SEC-003)', () => {
  test('application responses carry the hardening headers', async ({ request }) => {
    const response = await request.get('/login');
    const headers = response.headers();

    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['permissions-policy']).toContain('camera=()');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('headers apply to authenticated responses too', async ({ page, request }) => {
    await login(page);
    const response = await request.get('/');
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
  });
});
