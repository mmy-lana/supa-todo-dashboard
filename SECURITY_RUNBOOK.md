# Security & Operations Runbook — Supa Todo Dashboard

## 1. INFRA-001 — Supabase backend provisioning (STATUS: **NOT DONE — console action required**)

The Supabase project host configured in the local/deployed environment did not
exist at audit time (`NXDOMAIN`; see `.full-review.md` INFRA-001). Provisioning
a Supabase project is a **console/account action outside this repository** and
was **not performed** during the BATCH-02 remediation run. Until the steps below
are completed by a project owner, the data plane is dead and the app cannot sign
in, read, or write todos.

### Required console steps (in order)

1. **Create the project** at <https://supabase.com/dashboard> (or repair/repoint
   to an existing one). Choose a region close to the deployment (Vercel).
2. **Collect connection values** from *Project Settings → API*:
   - Project URL (`NEXT_PUBLIC_SUPABASE_URL`)
   - `anon` public key (`NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - Never place the `service_role` key in any client-visible variable.
3. **Apply the schema**: run the contents of
   [`supabase/migrations/20261104014030_initial_schema.sql`](supabase/migrations/20261104014030_initial_schema.sql)
   in the SQL Editor (or `supabase db push` when using the CLI). This file is
   the canonical schema (materialized from `plan.md` §1.1 with `search_path`
   pinned — SEC-002).
4. **Populate environment**:
   - local: `.env.local` (gitignored) → new `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - deployment: the Vercel project's environment variables → same keys, then redeploy.
5. **Never ship a demo whose backend can silently expire** — record the project's
   owner and renewal/teardown policy alongside the deployment.

### Post-provision verification (all must pass before claiming INFRA-001 closed)

- [ ] Connectivity: `curl "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/health"` returns 200.
- [ ] Login round-trip: register → confirm email (or disabled confirmations in
      dev) → login → dashboard renders real rows → logout returns to `/login`.
- [ ] CRUD round-trip: create / toggle / edit / delete a task; create/delete a category.
- [ ] **RLS probes** (anon key, no session) — every one must fail or return empty:
  - `GET  /rest/v1/todos`      → `[]` (or 401), never other users' rows
  - `POST /rest/v1/todos`      → 401/403 (RLS `with check` denial)
  - `PATCH /rest/v1/todos?id=eq.<uuid>` → 401/403 or 0 rows affected
  - `DELETE /rest/v1/todos?id=eq.<uuid>` → 401/403 or 0 rows affected
  - Cross-user isolation: rows created by user A are invisible/immutable to user B.
- [ ] **SEC-002 regression**: `\df+ public.handle_new_user` shows
      `search_path` pinned (`set search_path = ''`), and a fresh signup still
      auto-creates its `public.profiles` row (trigger fires correctly).
- [ ] Realtime: two clients see each other's changes on `todos`/`categories`.

> **Honesty note (BATCH-02):** the data plane was **not** exercised against a
> live backend during remediation because the backend does not yet exist (this
> section's console steps are outstanding). BUG-001/SEC-002 fixes were verified
> at source/logic level and by `pnpm typecheck` + `pnpm build` only. Live
> end-to-end verification remains open with INFRA-001.

## 2. Security reporting & supported versions

Report vulnerabilities privately to the repository maintainers; do not open
public issues for exploitable defects. Only the latest deployed revision is
supported for security fixes.

## 3. Dependency/supply-chain checks

- `pnpm audit --prod` must stay free of `critical`/`high` advisories in `next`
  (BATCH-01). The remaining `zod` major-upgrade advisory is tracked for BATCH-04.
- `images.remotePatterns` in `next.config.mjs` must stay pinned to the exact
  Supabase storage host — never `hostname: '**'` (SEC-001 exploit chain).
