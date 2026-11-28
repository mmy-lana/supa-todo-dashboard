#!/usr/bin/env node
/**
 * Palette gate — fails when a colour escapes the closed theme.
 *
 * `app/globals.css` starts its `@theme` block with `--color-*: initial`, which
 * deletes Tailwind's default palette. That is a build-time guarantee that a
 * deleted colour produces *nothing* rather than the stock hue, so a forgotten
 * `bg-red-500` would silently render as no background at all. This script
 * makes that failure loud: it greps the application source for stock families
 * and for raw hex literals, and exits non-zero with the offending lines.
 *
 * Allow-listed raw hex (each one justified):
 *   - `app/globals.css`   — the token definitions themselves.
 *   - `lib/types/domain.ts` — the curated category presets, which are data
 *     values persisted to Postgres, not utility classes.
 *   - `components/ui/badge.tsx` — the luminance helper for arbitrary
 *     user-supplied category colours (returns one of two literals).
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCAN_DIRS = ['app', 'components', 'lib'];
const EXTENSIONS = new Set(['.ts', '.tsx', '.css']);

/** Tailwind's shipped palette families. Any of these is an escapee. */
const STOCK_FAMILIES = [
  'slate', 'gray', 'zinc', 'neutral', 'stone',
  'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal',
  'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose',
];

const UTILITY_PREFIXES = [
  'bg', 'text', 'border', 'ring', 'from', 'via', 'to', 'fill', 'stroke',
  'shadow', 'divide', 'outline', 'decoration', 'placeholder', 'accent', 'caret',
];

const STOCK_UTILITY = new RegExp(
  `\\b(${UTILITY_PREFIXES.join('|')})-(${STOCK_FAMILIES.join('|')})-\\d{2,3}\\b`,
  'g'
);

const RAW_HEX = /#[0-9a-fA-F]{3,8}\b/g;

const HEX_ALLOWED_FILES = new Set([
  path.join('app', 'globals.css'),
  path.join('lib', 'types', 'domain.ts'),
  path.join('components', 'ui', 'badge.tsx'),
]);

async function* walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) {
      continue;
    }

    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      yield* walk(full);
    } else if (EXTENSIONS.has(path.extname(entry.name))) {
      yield full;
    }
  }
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

const violations = [];

for (const dir of SCAN_DIRS) {
  for await (const file of walk(path.join(ROOT, dir))) {
    const relative = path.relative(ROOT, file);
    const source = await readFile(file, 'utf8');

    for (const match of source.matchAll(STOCK_UTILITY)) {
      violations.push(
        `${relative}:${lineOf(source, match.index)} — stock utility "${match[0]}" (use a theme token)`
      );
    }

    if (!HEX_ALLOWED_FILES.has(relative)) {
      for (const match of source.matchAll(RAW_HEX)) {
        violations.push(
          `${relative}:${lineOf(source, match.index)} — raw colour "${match[0]}" (use a theme token)`
        );
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`✗ palette gate: ${violations.length} violation(s)`);
  for (const violation of violations) {
    console.error(`  ${violation}`);
  }
  process.exitCode = 1;
} else {
  console.log('✓ palette gate: no stock families and no stray hex in app/, components/, lib/');
}
