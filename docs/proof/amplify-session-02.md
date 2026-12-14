# Amplify session 02 — backend, sign-in, and RLS

Added a Gen 3 backend to the existing `quota` app (managed Postgres, email/password
sign-in) and verified on the local stack that row level security isolates two
test users. The web app keeps working signed-out via its existing `LocalStore`.

- AWS account: `8449****1689`
- Region: `us-east-1`
- Plan: Basic (unchanged)
- Environment targeted locally: the Dockerised stack from `aws amplifygen3 local run`
- Backend defaults: email verification **off** (default), sign-up **on**

## Files added or changed in this session

- `amplify.jsonc` — added a `backend.auth` block (`appName`, `emailAndPassword.enabled=true`)
- `migrations/20261213125523_create_days_and_settings_tables.sql` — new, the only SQL applied
- `src/lib/accountStore.ts` — new, `DayStore` on the Data API
- `src/lib/store.ts` — unchanged interface
- `package.json`, `package-lock.json` — SDKs added by `local init`
- `scripts/rls-check.mjs` — the two-user RLS test
- `amplify.local.json` — local-only state, gitignored
- `.gitignore` — `.secrets/` and `/amplify.local.json` added by `local init`
- `docs/proof/amplify-session-02.md` — this file

Nothing in `src/App.tsx` is required for guest mode, which keeps using
`LocalStore`. The sign-in UI is wired in a later step in this same session.

## Commands, in order

### 1. Scaffold the backend locally

```
aws amplifygen3 local init --type fullstack
```

Updated `amplify.jsonc` with a `backend` block, created `migrations/` and
`.secrets/`, installed `@aws-amplifygen3/backend-client-js`, `auth-js`,
`postgrest-js` and `db-js`, and added `.secrets/` and `/amplify.local.json`
to `.gitignore`. `.secrets/db_password` is the local Postgres password only;
it never ships to the cloud.

### 2. Author the schema

```
aws amplifygen3 local migration create --description "create days and settings tables"
```

Wrote `migrations/20261213125523_create_days_and_settings_tables.sql`
containing both tables, grants, RLS, policies, and a `BEFORE UPDATE` trigger
on each table that sets `updated_at = now()` on every update (the column
default only fires on INSERT, so an upsert that lands as an update would
otherwise keep a stale timestamp).

### 3. Boot the stack and apply the migration

```
aws amplifygen3 local run
```

Pulled the verified local backend image `1.2.1`
(`sha256:760a68b281f797d8b518916d68cfd2ca5e664f8bb1f0aa50ecfbd3a037a15f72`),
started the backend container `amplify_quota-867615`, Mailpit, and the Vite
dev server. Ports (all bound to `127.0.0.1` only):

| Service                      | Host port |
|------------------------------|-----------|
| Gateway (Data API + /auth)   | `3001`    |
| Postgres                     | `5432`    |
| Local console                | `54323`   |
| Mailpit SMTP / web UI        | `1025` / `8025` |
| Vite dev server              | `5173`    |

`migrations_applied: 1`. Endpoint: `http://localhost:3001`, publishable key
`hpk_v1.local`.

Confirmation that RLS is on and every policy is in place:

```
aws amplifygen3 local migration list --output json
# → applied: ["20261213125523_create_days_and_settings_tables"], pending: []

aws amplifygen3 local db query \
  "select relname, relrowsecurity from pg_class
   where relnamespace = 'public'::regnamespace and relkind = 'r'
   order by relname"
# → [{"relname":"days","relrowsecurity":"t"},{"relname":"settings","relrowsecurity":"t"}]

aws amplifygen3 local db query \
  "select tablename, policyname, cmd, roles::text
   from pg_policies where schemaname='public'
   order by tablename, policyname"
# → 4 policies on days  (DELETE / INSERT / SELECT / UPDATE, all TO {authenticated})
# → 4 policies on settings (same shape)
```

### 4. Two-user RLS test through the Data API

Ran `scripts/rls-check.mjs` against the local stack with two fresh users. The
script uses the SDK so it signs each call with the user's JWT, which is how
the Data API decides which rows RLS lets through — SQL (`local db query`)
cannot stand in for that, since it logs in as `amplify_admin` which bypasses
RLS.

```
AMPLIFY_BACKEND_URL=http://localhost:3001 \
AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
CHECK_LOGIN_PASSWORD="QuotaRLS-<random>!" \
node scripts/rls-check.mjs
```

The complete output of that run, verbatim:

```
--- signed-up users ---
{
  "a": {
    "email": "check-a-1797185302158@example.com",
    "id": "UMi3VsSTENH64BaBJ65ItRfwMMAQCiK8"
  },
  "b": {
    "email": "check-b-1797185302158@example.com",
    "id": "kotecuUMuTtijOGZR4Cy0F4m4Az7URTP"
  }
}

--- A insert ---
{
  "status": 201,
  "error": null,
  "data": [
    {
      "user_id": "UMi3VsSTENH64BaBJ65ItRfwMMAQCiK8",
      "date": "2026-07-22",
      "kind": "home",
      "country": null,
      "fraction": 1,
      "updated_at": "2026-12-13T18:08:23.679715+00:00"
    }
  ]
}

--- A select ---
{
  "status": 200,
  "error": null,
  "data": [
    {
      "date": "2026-07-22",
      "kind": "home",
      "country": null,
      "fraction": 1,
      "user_id": "UMi3VsSTENH64BaBJ65ItRfwMMAQCiK8"
    }
  ]
}

--- B select (should be empty) ---
{
  "status": 200,
  "error": null,
  "data": []
}

--- B insert owned by A (should be 409 WRITE_CONFLICT) ---
{
  "status": 409,
  "error": {
    "code": "WRITE_CONFLICT",
    "details": null,
    "hint": null,
    "message": "the write was refused: it conflicts with an existing row or a constraint, or a row-level security policy does not allow it",
    "requestId": "req-26"
  },
  "data": null
}

--- B update A row (should affect 0 rows) ---
{
  "status": 200,
  "error": null,
  "data": []
}

--- B delete A row (should affect 0 rows) ---
{
  "status": 200,
  "error": null,
  "data": []
}

--- A select after B's attempts ---
{
  "status": 200,
  "error": null,
  "data": [
    {
      "date": "2026-07-22",
      "kind": "home",
      "country": null,
      "fraction": 1,
      "user_id": "UMi3VsSTENH64BaBJ65ItRfwMMAQCiK8"
    }
  ]
}

--- anon select (should be 401 code 42501) ---
{
  "status": 401,
  "error": {
    "code": "42501",
    "details": null,
    "hint": "The current role has no SELECT privilege on public.\"days\". If this role should not reach it (private data), there is nothing to fix. Otherwise, in a migration, grant SELECT ON public.\"days\" only to the role that needs it, together with RLS policies on the underlying table for exactly the rows it may reach (a view needs security_invoker = true; a materialized view has no RLS); do not grant anon on private data.",
    "message": "permission denied for table days",
    "requestId": "req-31"
  },
  "data": null
}

--- A upsert settings ---
{
  "status": 201,
  "error": null,
  "data": [
    {
      "user_id": "UMi3VsSTENH64BaBJ65ItRfwMMAQCiK8",
      "year": 2026,
      "work_rate": 0.8,
      "updated_at": "2026-12-13T18:08:23.752998+00:00"
    }
  ]
}

--- A select settings ---
{
  "status": 200,
  "error": null,
  "data": [
    {
      "user_id": "UMi3VsSTENH64BaBJ65ItRfwMMAQCiK8",
      "year": 2026,
      "work_rate": 0.8
    }
  ]
}

--- B select settings (should be empty) ---
{
  "status": 200,
  "error": null,
  "data": []
}

--- cleanup: A delete own row ---
{
  "status": 200,
  "error": null,
  "data": [
    {
      "user_id": "UMi3VsSTENH64BaBJ65ItRfwMMAQCiK8",
      "date": "2026-07-22",
      "kind": "home",
      "country": null,
      "fraction": 1,
      "updated_at": "2026-12-13T18:08:23.679715+00:00"
    }
  ]
}

--- cleanup: A delete own settings ---
{
  "status": 204,
  "error": null,
  "data": null
}

Users to delete:
  aws amplifygen3 local backend user delete --email check-a-1797185302158@example.com --yes
  aws amplifygen3 local backend user delete --email check-b-1797185302158@example.com --yes
```

Mapping those steps to the policies they exercise:

| Step | Request                                                         | Policy that decides it            | Outcome               |
|------|-----------------------------------------------------------------|-----------------------------------|-----------------------|
| 2    | A: `GET /rest/days` with A's JWT                                | `days_select_own`                 | 1 row                 |
| 3    | B: `GET /rest/days` with B's JWT                                | `days_select_own` (filters all)   | `[]`                  |
| 4    | B: `POST /rest/days` body carries `user_id = A`                 | `days_insert_own` (WITH CHECK)    | 409 WRITE_CONFLICT    |
| 5    | B: `PATCH /rest/days?date=…` with B's JWT                       | `days_update_own` (USING)         | `[]`, 0 rows          |
| 6    | B: `DELETE /rest/days?date=…` with B's JWT                      | `days_delete_own` (USING)         | `[]`, 0 rows          |
| 8    | anon: `GET /rest/days` with only the publishable key            | GRANT (none to anon)              | 401 code `42501`      |
| 11   | B: `GET /rest/settings` with B's JWT                            | `settings_select_own`             | `[]`                  |

### 4b. Merge-once test (migrate guest days into an account)

`scripts/merge-check.mjs` exercises the exact upsert `App.tsx`'s `migrateGuestDays`
uses — `onConflict: 'user_id,date', ignoreDuplicates: true`. `ignoreDuplicates`
tells PostgREST to send `Prefer: resolution=ignore-duplicates`, so on a
conflict the existing row is kept, not updated.

Account seeded with `2026-03-02 = office`. Guest payload: `2026-03-02 = home`
and `2026-03-03 = home`. After the copy:

```
--- account state after copy ---
{
  "status": 200,
  "data": [
    { "date": "2026-03-02", "kind": "office", "fraction": 1 },
    { "date": "2026-03-03", "kind": "home",   "fraction": 1 }
  ]
}
OK: 03-02 stayed 'office'; 03-03 added as 'home'.
```

03-02 was not overwritten; 03-03 was added.

### 5. Clean up the test users

```
aws amplifygen3 local backend user delete --email check-a-1797185302158@example.com --yes
aws amplifygen3 local backend user delete --email check-b-1797185302158@example.com --yes
```

Both deleted. The `days` and `settings` tables show `count = 0` after cleanup.

## 6. UI wiring and resilience

Added `AccountStore` as the signed-in store, a sign-in / sign-up form, a
one-time copy-guest-days offer and a sign-out button, all inside the Your
settings and data panel. The app renders guest mode first and only swaps
to the account store after sign-in; it never blocks on a slow or wrong
backend.

Key changes exercised by the tests below:

- `src/lib/backend.ts` — `backendConfigured()` tries `createClient` once
  inside try/catch and caches the result. On failure it emits one
  `console.warn` and leaves sign-in disabled.
- `src/App.tsx` — mount-time probe wrapped in
  `Promise.resolve().then(() => backend().auth.getSession())`.
  `sessionLoading` clears as soon as the probe finishes; the 4 s timeout
  is a safety net for when the probe hangs. A late probe still applies
  its session unless the component has unmounted or the user has signed
  in / out by hand (`manualAuthChangeRef`).
- `src/App.tsx` — `loadFromStore` wraps the account-mode `Promise.all`
  in a 12 s race. On timeout it throws
  `"The server didn't answer in time. It may be waking up."`, which the
  load-error panel shows with Retry.
- A request counter (`loadIdRef`) in `loadFromStore` ignores stale
  results after a store swap.
- Every write runs through `withSave(label, action)`; the screen is
  updated only on success; a failure shows a Retry line. `clearAll`
  returns `Promise<boolean>` so DataPanel only shows "All days deleted."
  on true. `saveState` resets to idle whenever `session` changes.
- `mergeDays(existing, incoming)` dedupes by date in `setDay`,
  `fillUsual`, `importDays`, and `loadSample`.
- `safeLocalGet` / `safeLocalSet` wrap the migrate-offer marker so a
  disabled or full `localStorage` cannot crash the app.
- Signed-in delete prompt says "Delete all N days from your account?".

## 7. Test A — local stack stopped

Test A: guest mode loaded with the local stack stopped (no saved
output).

What was actually captured: `aws amplifygen3 local stop` reported
`backend.container: amplify_quota-867615`, `frontend.state: stopped`
(pid 39047, port 5173). `docker ps` showed both amplify containers
`Exited (0)`. No headless browser capture was saved for this run; the
browser-level behaviour of guest mode when the backend is unreachable
is covered by Test B(b) (section 8b below), which rebuilds against an
unroutable backend URL and verifies the same outcome through Puppeteer.

## 8. Test B — guest mode when the backend is slow or wrong

A headless-Chrome test (`scripts/test-b-headless.mjs`, puppeteer-core is
installed on demand and is *not* a project dependency). Two runs:

### 8a. Hang backend — 127.0.0.1:65123 (a Node net server that accepts
connections and never answers)

```
--- at ~1 s ---
{
  hasLoading: false,
  hasChecking: false,
  hasYourDays: true,
  hasSignInBlock: true,
  anyRequestPending: false,
  attemptsAt1s: []
}

--- clicked a WeekLogger Home button --- { label: 'Mon 14' }

--- at ~6 s ---
{ checkingStill: false, hasSignInBlock: true }

--- localStorage quota.v1.days ---
{"2026-12-14":{"date":"2026-12-14","kind":"home","fraction":1}}

OK (hang, case B (no request, sign-in form shown immediately)): guest
mode rendered, sign-in state resolved by ~6 s, and a guest day saved.
```

**Case-B finding:** the SDK's `getSession()` is answered from
`localStorage` without any network call to the backend during the first
second (`attemptsAt1s: []`, `anyRequestPending: false`). That is why
`hasChecking` is false: `sessionLoading` cleared instantly and the
sign-in form appeared right away. `hasChecking: true` would only hold
when the SDK had an active in-flight request to validate a stored
session; that path is exercised by Test C below. Test B(a)'s pass
criteria accept either case.

### 8b. Refused backend — http://10.255.255.1:3001 (SDK refuses plaintext to a non-loopback host)

```
--- at ~1 s ---
{ hasLoading: false, hasChecking: false, hasYourDays: true, hasSignInBlock: false }

--- clicked a WeekLogger Home button --- { label: 'Mon 14' }

--- at ~6 s ---
{ checkingStill: false, hasSignInBlock: false }

--- localStorage quota.v1.days ---
{"2026-12-14":{"date":"2026-12-14","kind":"home","fraction":1}}

--- console warnings ---
warn: [quota] Amplify backend is not configured; sign-in disabled. Invalid backendUrl: plaintext http:// to non-loopback host 10.255.255.1 would expose credentials; use https://. For an aliased local backend, pass `local: true`.

--- pageerrors ---

OK (refused): guest renders, no sign-in block, console.warn emitted, no pageerror.
```

Each run finished with the preview pid and (for 8a) the hang-server pid
killed by number. A clean `npm run build` afterwards shows neither test
URL appears in `dist/assets/*.js`.

## 9. Local RLS + merge checks (rerun after refactor)

```
aws amplifygen3 local status --output json
# → services.gateway / db / auth = healthy
#   migration 20261213125523_create_days_and_settings_tables = applied

AMPLIFY_BACKEND_URL=http://localhost:3001 \
AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
CHECK_LOGIN_PASSWORD="QuotaRLS-<random>!" \
node scripts/rls-check.mjs
# → A sees own row; B sees []; B's cross-user insert fails 409 WRITE_CONFLICT;
#   B's update and delete affect 0 rows; anon receives 401 code 42501.

AMPLIFY_BACKEND_URL=http://localhost:3001 \
AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
CHECK_LOGIN_PASSWORD="QuotaMerge-<random>!" \
node scripts/merge-check.mjs
# → OK: 03-02 stayed 'office'; 03-03 added as 'home'.
```

All three test users (`check-a-…`, `check-b-…`, `merge-…`) deleted with
`aws amplifygen3 local backend user delete --email … --yes`.

## 9b. Test C — stalled Data API against a real session

A headless-Chrome test (`scripts/test-c-headless.mjs`) run against the
local stack on 127.0.0.1:3001; the preview served from 5173 because
that origin is trusted by default (`local run` registers it). Flow:
sign up through the page's own form (fill email + password, click
Create account, wait for "Signed in as …"); turn on Puppeteer request
interception and leave every `/rest/` request paused forever; reload;
observe. Captured output:

```
--- sign-up via page form --- { ok: true }
--- "Signed in as" appeared ---

--- at ~2 s ---
{ hasLoading: true, pendingRestRequests: 2 }
… Loading your days… …

--- at ~14 s ---
{ panelHit: true, retryHit: true, errorMessageHit: true,
  buttonState: { importDisabled: true, deleteDisabled: true, rateDisabled: true } }
… Couldn't load your days from your account
  The server didn't answer in time. It may be waking up.
  Nothing has been changed on the server. Try again, or sign out to keep using guest mode.
  Retry …

--- clicked Retry --- true

--- after Retry ---
{ loadedNow: true }
… 96 home-office days left in 2026 …

OK: loading→timeout→error panel→Retry→loaded.
```

Preview pid stopped by number; test user deleted with
`aws amplifygen3 local backend user delete --email test-c-… --yes`.

## 9c. Test D — a session that ended on the server

`scripts/test-d-headless.mjs` run against the local stack on
127.0.0.1:3001; preview on 5173 (trusted origin). Flow: sign up
through the real form, wait for "Signed in as", delete the user from
the server with `aws amplifygen3 local backend user delete`, reload.
Captured outcome:

```
--- sign-up via page form --- { ok: true }
--- "Signed in as" appeared ---

--- deleting user on the server ---
✓ Deleted sign-in user test-d-…@example.com … from the local stack

OK: fell back to guest mode with "Your session ended" and no error panel.
```

Detection detail: Amplify is in cookie mode on same-host port pairs,
so the SDK's own session storage is an httpOnly cookie that
JavaScript cannot read. The app sets its own marker
`quota.v1.sessionMarker` in localStorage whenever it observes a live
session; on next load a module-scope snapshot reads that marker
before any Amplify code runs. If the marker was present and
`getSession()` returns null, the AuthPanel shows
"Your session ended. Sign in again." and no error panel is shown.
A manual sign-out clears the marker so the hint cannot appear
spuriously.

## 10. Preview check — post-refactor

Redeployed with `aws amplifygen3 deploy --env preview --region us-east-1`
after one explicit approval. Deployment id `kw0wqf8fkl`, succeeded in
14 s, no new migrations (1 already applied). The deploy's own 200
check and an independent `curl` both returned HTTP 200 on the site;
on `/health` the deploy's self-check saw 200 but an independent
`curl` seconds later returned 503 — most likely a cold start:

```
$ curl -sI https://preview-2t3u--quota.amplify.app | head -1
HTTP/2 200

$ curl -sI "$AMPLIFY_BACKEND_URL/health" | head -1
HTTP/2 503
```

The sign-up SDK calls that followed went through, so the 503 had
already cleared by the time the sanity script ran.

**`scripts/preview-sanity.mjs`** against the new deployment:
sign-up OK; insert `2026-11-02 home` returned a `201` with the row;
sign-out, sign-in on a fresh client, read returned the same row —
`OK: the day persisted across sign-out / sign-in.` The test user was
deleted with `aws amplifygen3 backend user delete --env preview`.

**Test C against the preview URL** (`scripts/test-c-headless.mjs`
with `TEST_C_URL` env var): sign-up through the real page form,
"Signed in as …" appeared, Puppeteer request interception paused all
`/rest/*` requests, reload. Observed:

- `at ~2 s`: `hasLoading: true`, `pendingRestRequests: 2` (two paused
  Data-API calls — one for `days`, one for `settings`).
- `at ~14 s`: `panelHit: true`, `retryHit: true`,
  `errorMessageHit: true` ("The server didn't answer in time. It may
  be waking up."), and every writable control reported disabled
  (`importDisabled: true, deleteDisabled: true, rateDisabled: true`).
- Interception turned off; clicking Retry loaded the account normally.
- Test user deleted with `aws amplifygen3 backend user delete
  --env preview`.

Final check: `aws amplifygen3 backend user list --env preview --output
json` returned `{ "Items": [], "Total": 0 }` — no users left on the
preview backend.


```
curl -sI https://preview-2t3u--quota.amplify.app | head -1
# → HTTP/2 200

curl -sI "$AMPLIFY_BACKEND_URL/health" | head -1
# → HTTP/2 503 once (most likely a cold start; the deploy's own check saw 200)

node scripts/preview-sanity.mjs
# → sign-up OK; insert 2026-11-02 home; sign out; sign in on a fresh
#   client; read returned the day.

aws amplifygen3 backend user delete --env preview --email sanity-…@example.com --yes
aws amplifygen3 backend user list --env preview --output json
# → { "Items": [], "Total": 0 }
```

Backend URL and publishable key for the preview environment were read
from the deployment's `EnvironmentVariables` at runtime and passed in
through shell locals; neither is written to any file in the repo.
