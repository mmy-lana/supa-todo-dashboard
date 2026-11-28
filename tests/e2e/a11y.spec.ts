import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';

/**
 * REL-001 — axe-core accessibility scan (WCAG 2.2 AA target), run as part of
 * the Playwright suite so CI executes it on every change.
 *
 * Gate: zero violations of ANY impact. Earlier revisions only failed on
 * `critical`/`serious`, which let `landmark-one-main` and `region` (moderate)
 * sit on the auth pages indefinitely; the auth layout now owns a `<main>` and
 * the ratchet baseline below must stay empty.
 */

interface AxeViolation {
  id: string;
  impact: string | null | undefined;
  help: string;
  nodes: { target: string[] }[];
}

/**
 * Ratchet baseline — intentionally empty. Fix the component instead of
 * adding entries here; entries (rule id + target substring) are only for
 * findings explicitly deferred with an owning batch.
 */
const KNOWN_VIOLATIONS: ReadonlyArray<{ id: string; target: string }> = [];

function isKnown(violation: AxeViolation): boolean {
  return KNOWN_VIOLATIONS.some(
    (known) =>
      known.id === violation.id &&
      violation.nodes.every((node) => node.target.some((t) => t.includes(known.target)))
  );
}

interface AxeRunResult {
  violations: {
    id: string;
    impact: string | null;
    help: string;
    nodes: { target: (string | string[])[] }[];
  }[];
}

async function scan(page: Page): Promise<AxeViolation[]> {
  await page.addScriptTag({ content: axe.source });
  return page.evaluate(async () => {
    const runner = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<AxeRunResult> } }).axe;
    const results = await runner.run(document, { resultTypes: ['violations'] });
    return results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.map((node) => ({
        target: node.target.map((entry) => (Array.isArray(entry) ? entry.join(' ') : entry)),
      })),
    }));
  });
}

function report(violations: AxeViolation[]): string {
  return violations
    .map(
      (violation) =>
        `[${violation.impact}] ${violation.id}: ${violation.help} — ` +
        violation.nodes.map((node) => node.target.join(' ')).join(' | ')
    )
    .join('\n');
}

/** Any un-fingerprinted violation blocks — impact level is not a filter. */
function blockingViolations(violations: AxeViolation[]): AxeViolation[] {
  return violations.filter((violation) => !isKnown(violation));
}

test.describe('axe-core scan', () => {
  test('login page has no axe violations', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    const violations = await scan(page);
    if (violations.length > 0) console.log(`axe (all violations):\n${report(violations)}`);
    expect(blockingViolations(violations), report(blockingViolations(violations))).toEqual([]);
  });

  test('dashboard has no axe violations', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill('smoke@example.com');
    await page.getByLabel('Password', { exact: true }).fill('Password123!');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/');

    const violations = await scan(page);
    if (violations.length > 0) console.log(`axe (all violations):\n${report(violations)}`);
    expect(blockingViolations(violations), report(blockingViolations(violations))).toEqual([]);
  });
});
