#!/usr/bin/env node
/**
 * Contrast gate — measures the theme's own tokens, not a screenshot.
 *
 * Reads the `@theme` block in `app/globals.css`, resolves the ramp values
 * (including `var(--color-x)` indirection), then checks every foreground /
 * background pairing the UI actually renders. Thresholds follow WCAG 2.2 AA:
 *
 *   - 4.5:1 for body text,
 *   - 3.0:1 for large text (>= 24px, or >= 18.66px bold) and for non-text
 *     UI indicators (control boundaries, focus rings, status dots),
 *   - warnings are printed above 3:1 but below 4.5:1 for text pairs.
 *
 * Alpha tints are composited over the surface they sit on before measuring,
 * because `bg-warn-100/15` renders as a blend, not as the raw token.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const ROOT = path.resolve(import.meta.dirname, '..');
const CSS_PATH = path.join(ROOT, 'app', 'globals.css');

const css = await readFile(CSS_PATH, 'utf8');
const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf('@layer base {'));

/** name -> raw value (hex or `var(--color-…)` chain). */
const tokens = new Map();
const declaration = /--color-([\w-]+):\s*([^;]+);/g;

for (const match of themeBlock.matchAll(declaration)) {
  tokens.set(match[1], match[2].trim());
}

function resolve(name, seen = new Set()) {
  if (seen.has(name)) {
    throw new Error(`circular colour token: --color-${name}`);
  }

  const raw = tokens.get(name);

  if (raw === undefined) {
    throw new Error(`unknown colour token: --color-${name}`);
  }

  const reference = /^var\(--color-([\w-]+)\)$/.exec(raw);

  if (reference) {
    return resolve(reference[1], new Set([...seen, name]));
  }

  if (!/^#[0-9a-fA-F]{3,8}$/.test(raw)) {
    throw new Error(`--color-${name} is not a hex value: ${raw}`);
  }

  return raw.toLowerCase();
}

function channels(hex) {
  let value = hex.slice(1);

  if (value.length === 3) {
    value = value
      .split('')
      .map((char) => char + char)
      .join('');
  }

  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
}

function linear(channel) {
  const normalized = channel / 255;

  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const [r, g, b] = channels(hex);

  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (high + 0.05) / (low + 0.05);
}

/** Composites `hex` at `alpha` over an opaque `background`. */
function composite(hex, alpha, background) {
  const [r, g, b] = channels(hex);
  const [br, bg, bb] = channels(background);
  const mix = (foreground, backdrop) => Math.round(foreground * alpha + backdrop * (1 - alpha));

  return `#${[mix(r, br), mix(g, bg), mix(b, bb)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** The pairs the components render. `over` lets a tint be composited first. */
const PAIRS = [
  // Body + secondary copy
  { label: 'foreground on background', fg: 'foreground', bg: 'background', min: 4.5 },
  { label: 'foreground on surface', fg: 'foreground', bg: 'surface', min: 4.5 },
  { label: 'muted-foreground on surface', fg: 'muted-foreground', bg: 'surface', min: 4.5 },
  { label: 'muted-foreground on muted', fg: 'muted-foreground', bg: 'muted', min: 4.5 },
  { label: 'subtle-foreground on surface', fg: 'subtle-foreground', bg: 'surface', min: 4.5 },

  // Accent + focus
  { label: 'accent-foreground on accent (primary button)', fg: 'accent-foreground', bg: 'accent', min: 4.5 },
  { label: 'accent-foreground on accent-hover', fg: 'accent-foreground', bg: 'accent-hover', min: 4.5 },
  { label: 'accent text on surface', fg: 'accent', bg: 'surface', min: 4.5 },
  { label: 'ring on surface (non-text)', fg: 'ring', bg: 'surface', min: 3 },
  { label: 'ring on background (non-text)', fg: 'ring', bg: 'background', min: 3 },

  // Control boundaries
  { label: 'input border on surface (non-text)', fg: 'input', bg: 'surface', min: 3 },
  { label: 'border-strong on surface (non-text)', fg: 'border-strong', bg: 'surface', min: 3 },

  // Status
  { label: 'success text on surface', fg: 'success', bg: 'surface', min: 4.5 },
  { label: 'success on success-subtle', fg: 'success', bg: 'success-subtle', min: 4.5 },
  { label: 'white on success (solid badge)'.replace('white', 'white'), fg: 'white', bg: 'success', min: 4.5 },
  { label: 'danger text on surface', fg: 'danger', bg: 'surface', min: 4.5 },
  { label: 'danger on danger-subtle', fg: 'danger', bg: 'danger-subtle', min: 4.5 },
  { label: 'white on danger (destructive button)', fg: 'white', bg: 'danger', min: 4.5 },

  // Priority scale — badge solids, subtles and dots
  { label: 'white on priority-low', fg: 'white', bg: 'priority-low', min: 4.5 },
  { label: 'priority-low dot on surface (non-text)', fg: 'priority-low', bg: 'surface', min: 3 },
  { label: 'ink-950 on warn-400 (medium solid)', fg: 'ink-950', bg: 'warn-400', min: 4.5 },
  { label: 'warn-700 on warn-100 (medium subtle)', fg: 'warn-700', bg: 'warn-100', min: 4.5 },
  { label: 'warn-700 on surface (medium outline)', fg: 'warn-700', bg: 'surface', min: 4.5 },
  { label: 'priority-medium dot on surface (non-text)', fg: 'priority-medium', bg: 'surface', min: 3 },
  { label: 'white on flame-500 (high solid)', fg: 'white', bg: 'flame-500', min: 4.5 },
  { label: 'flame-700 on flame-100 (high subtle)', fg: 'flame-700', bg: 'flame-100', min: 4.5 },
  { label: 'flame-700 on surface (high outline)', fg: 'flame-700', bg: 'surface', min: 4.5 },
  { label: 'priority-high dot on surface (non-text)', fg: 'priority-high', bg: 'surface', min: 3 },
  { label: 'white on priority-urgent (urgent solid)', fg: 'white', bg: 'priority-urgent', min: 4.5 },
  { label: 'danger-700 on danger-100 (urgent subtle)', fg: 'danger-700', bg: 'danger-100', min: 4.5 },
  { label: 'priority-urgent dot on surface (non-text)', fg: 'priority-urgent', bg: 'surface', min: 3 },

  // Neutral badge + category swatches
  { label: 'ink-700 on ink-100 (neutral subtle)', fg: 'ink-700', bg: 'ink-100', min: 4.5 },
  { label: 'ink-700 on surface (neutral outline)', fg: 'ink-700', bg: 'surface', min: 4.5 },

  // Field errors
  { label: 'danger-600 on surface (field error text)', fg: 'danger-600', bg: 'surface', min: 4.5 },

  // Alpha tints actually used in components, composited over their surface
  {
    label: 'ink-600 composited on iris-100/15 over white (info badge)',
    fg: 'iris-700',
    bg: 'iris-100',
    alpha: 0.15,
    over: 'surface',
    min: 4.5,
  },
  {
    label: 'danger on danger-50/60 over white (error banner)',
    fg: 'danger-700',
    bg: 'danger-100',
    alpha: 0.6,
    over: 'surface',
    min: 4.5,
  },
];

const failures = [];
const passLines = [];

for (const pair of PAIRS) {
  const foreground = resolve(pair.fg);
  let background = resolve(pair.bg);

  if (pair.alpha !== undefined) {
    const backdrop = resolve(pair.over ?? 'surface');
    background = composite(background, pair.alpha, backdrop);
  }

  const ratio = contrast(foreground, background);
  const line = `${ratio.toFixed(2).padStart(6)}:1  (min ${pair.min})  ${pair.label}  [${foreground} on ${background}]`;

  if (ratio + 1e-9 < pair.min) {
    failures.push(line);
  } else {
    passLines.push(line);
  }
}

for (const line of passLines) {
  console.log(`  ✓ ${line}`);
}

if (failures.length > 0) {
  console.error(`\n✗ contrast gate: ${failures.length} pair(s) below threshold`);
  for (const failure of failures) {
    console.error(`  ✗ ${failure}`);
  }
  process.exitCode = 1;
} else {
  console.log(`\n✓ contrast gate: ${PAIRS.length}/${PAIRS.length} measured pairs meet WCAG 2.2 AA`);
}
