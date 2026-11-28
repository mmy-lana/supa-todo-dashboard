# Supa Todo Dashboard

A single-user task workspace: sign in, keep a list of tasks with priorities, categories and due
dates, and see counts update as you tick things off. Built with Next.js 15 (App Router), React 19,
Supabase (Auth, PostgreSQL with Row Level Security, Realtime) and Tailwind CSS v4.

Every performance or behaviour claim below was measured in this repository during the current
change; anything that depends on a provisioned Supabase project is labelled as such instead of
being asserted.

* **Live demo**: [https://supa-todo-dashboard.vercel.app](https://supa-todo-dashboard.vercel.app) —
  last checked on 2026-11-04: the root redirects to `/login`, and `/login` and `/register` return
  HTTP 200. Sign-in and CRUD against that deployment need its own Supabase backend (see
  `SECURITY_RUNBOOK.md`); those flows were **not** exercised there, so the demo is not evidence that
  the hosted data plane works.

---

## What it does

* **Authentication** — `@supabase/ssr` session cookies synchronised across middleware, server
  components and client components. Unauthenticated visits to `/` are redirected to `/login`;
  authenticated visits to `/login` are redirected to the dashboard.
* **Per-user isolation** — RLS policies on `profiles`, `categories` and `todos` scope every row to
  `auth.uid()`. The policies ship in `supabase/migrations/` and take effect once applied; they have
  been reviewed and exercised against the schema, not against a live deployment.
* **Tasks** — create, rename, re-prioritise, categorise, complete and delete, with optimistic
  updates and targeted rollback when the server rejects a change.
* **Filters and counts** — status, priority, category and free-text search are applied to the
  in-memory list (200 ms debounce on the search box), with counts computed from the same data.
* **Realtime** — Postgres CDC subscriptions with echo-suppression so a mutation you made yourself
  does not render twice. The subscription handshake, the CDC handler and the degradation banner are
  covered in a real browser against a mock that emulates the channel protocol; Postgres CDC itself
  was not verified against a live project.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15.5.29 (App Router, React 19) |
| Auth / DB / Realtime | Supabase (`@supabase/ssr` 0.5, `@supabase/supabase-js` 2.x) |
| Styling | Tailwind CSS v4 — CSS-first `@theme`, no `tailwind.config` |
| Validation | Zod 4 |
| Icons | lucide-react |
| Tests | Vitest (unit), Playwright + axe-core (browser) |
| Package manager | pnpm |

## Design system

The palette is closed on purpose. `app/globals.css` opens its `@theme` block with `--color-*:
initial`, which deletes Tailwind's default palette, and then declares six hand-built ramps:

| Ramp | Role | Lightest text step that clears 4.5:1 |
| --- | --- | --- |
| `ink` | every surface, border and body-text neutral (cool graphite) | `ink-500` 4.59:1 on white |
| `iris` | the single interactive accent: primary buttons, focus ring, links | `iris-500` 5.57:1 on white |
| `moss` | completion and success | `moss-600` 6.51:1 on white |
| `warn` | medium priority, caution | `warn-600` 5.92:1 on white |
| `flame` | high priority | `flame-500` 5.00:1 on white (600 → 6.82:1) |
| `danger` | urgent priority, destructive actions, validation errors | `danger-500` 7.19:1 on white |

Components use the semantic aliases (`bg-surface`, `text-muted-foreground`, `border-input`,
`ring-ring`, `bg-priority-urgent`, …) or the ramps directly; neither stock Tailwind hues nor raw hex
values are allowed in `app/`, `components/` or `lib/`. Two gates enforce that:

```bash
pnpm run verify:palette    # fails on a stock family (bg-red-500) or a stray #hex
pnpm run verify:contrast   # measures 36 token pairs against WCAG 2.2 AA thresholds
```

`verify:contrast` reads the tokens straight out of `globals.css`, resolves the `var()` chains,
composites alpha tints over the surface they sit on, then applies 4.5:1 to text and 3.0:1 to
non-text indicators (control boundaries, focus ring, priority dots). All 36 pairs pass today; the
"lightest text step" column above is a by-product of that measurement, not an estimate.

Category colours are user data: the editor offers six presets drawn from the same ramps, and `Badge`
recomputes a readable text colour for any hex a user supplies.

---

## Getting started

### Prerequisites

* Node.js 20 or newer (declared in `package.json` → `engines`)
* pnpm (`corepack enable`)
* A Supabase project

### 1. Install

```bash
git clone https://github.com/mmy-lana/supa-todo-dashboard.git
cd supa-todo-dashboard
pnpm install
```

### 2. Environment

Create `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-project-anon-key
```

Both are read at build time, so restart `pnpm dev` after changing them.

### 3. Database

Apply `supabase/migrations/20261104014030_initial_schema.sql` — with the Supabase CLI
(`supabase db push`) or by pasting it into the SQL editor. It is the only source of truth for the
schema; `plan.md` is design notes, not DDL.

The migration creates the three tables (`profiles`, `categories`, `todos`), enables RLS and writes
the per-user policies, installs four trigger functions (`handle_new_user` — `SECURITY DEFINER` with
`set search_path = ''`, `handle_updated_at`, `handle_todo_completion`, `handle_todo_auto_position`),
and adds both tables to the `supabase_realtime` publication with `replica identity full`.

### 4. Run

```bash
pnpm dev     # http://localhost:3000
```

### 5. Verify

```bash
pnpm verify              # palette + contrast + typecheck + lint + unit + e2e
```

The browser suite starts its own contract-shaped Supabase mock (`tests/e2e/mock-supabase.mjs`) and a
production build on port 4321, so it needs no credentials and no network. If Playwright's managed
Chromium is unavailable, point it at an explicit binary:

```bash
PW_CHROMIUM_EXECUTABLE=/path/to/chromium pnpm run test:e2e
```

---

## Verification (measured in this change)

| Gate | Result |
| --- | --- |
| `pnpm run verify:palette` | 0 stock-family utilities, 0 stray hex values |
| `pnpm run verify:contrast` | 36/36 token pairs meet WCAG 2.2 AA |
| `pnpm run typecheck` | 0 diagnostics |
| `pnpm run lint` | 0 errors, 0 warnings (ESLint 9 flat config) |
| `pnpm run test:unit` | 65/65 Vitest tests |
| `pnpm run test:e2e` | 16/16 Playwright tests, axe-core clean on `/login` and `/` |
| `pnpm exec next build` | 6 routes built: `/`, `/login`, `/register`, `/api/auth/callback`, `/icon.svg`, `/_not-found` |
| `pnpm audit --prod` | no known vulnerabilities |

The browser suite covers the auth boundary in both directions, a full create → complete → edit →
delete round-trip, the filtered-empty state (the regression that once showed "Could not load your
tasks" over an intact list), an XSS payload in title and description, the `title` affordance for
truncated task titles, friendly copy for transport failures, the security headers, and the Realtime
channel (subscribed without a degradation banner; a row inserted by a second client appears without
a reload).

### Known limits

* The data plane has not been exercised against a live Supabase project — RLS enforcement, triggers
  and multi-client Realtime rest on the shipped migration plus the mock's contract shape.
* The Playwright suite runs headless Chromium only; Safari, Firefox and real screen readers are not
  covered. An axe scan catches rule-level issues, not the experience of using the app.
* The 200 ms search debounce and the Realtime echo-suppression are logic- and DOM-level
  verifications, not frame-level profiling.
* `pnpm run test:e2e` needs the `ws` devDependency for the mock's Realtime endpoint; `next start`
  itself has no such dependency.

---

## Project structure

```text
supa-todo-dashboard/
├── app/
│   ├── (auth)/             # login + register, centred card, <main> landmark
│   ├── (dashboard)/        # protected workspace
│   ├── api/auth/callback/  # code-for-session exchange
│   └── globals.css         # closed @theme palette (see Design system)
├── components/             # compound / features / ui
├── lib/                    # hooks, supabase clients, domain types, pure utils
├── scripts/                # palette + contrast gates
├── supabase/migrations/    # schema, RLS, triggers, realtime publication
├── tests/unit/             # Vitest (date, env, errors, stats, filters)
├── tests/e2e/              # Playwright: smoke, polish, a11y + Supabase mock
└── middleware.ts           # edge session guard
```

## Deployment (Vercel)

1. Import the repository and set `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
2. In Supabase → **Authentication** → **URL Configuration**, set the site URL to the deployment
   origin and add `https://<your-domain>/api/auth/callback` to the redirect allow-list.
3. Apply the migration to the project backing that deployment.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | security fixes |
| < 0.1 | upgrade first |

## Security reporting

Report suspected vulnerabilities privately — please do not open a public issue.

* GitHub Security Advisories on [mmy-lana/supa-todo-dashboard](https://github.com/mmy-lana/supa-todo-dashboard)
  (**Security** → **Report a vulnerability**), or
* contact the maintainer via GitHub ([@mmy-lana](https://github.com/mmy-lana)).

`SECURITY_RUNBOOK.md` documents the response steps. `pnpm audit --prod` is clean as of this change;
the `next` pin is `15.5.29`, the first release outside three known advisories.

## License

MIT © 2026 Muhammad Maulana Yusuf — see [LICENSE](LICENSE). Dependencies keep their own licences
(all permissive: MIT / ISC / Apache-2.0).
