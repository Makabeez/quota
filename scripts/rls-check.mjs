// Prove per-user isolation on the `days` table:
//   A inserts a row; A sees it; B sees nothing; B cannot insert a row owned by A;
//   B's update and delete on A's row affect nothing; a signed-out call is rejected.
//
// Run against the local stack. Usage:
//   AMPLIFY_BACKEND_URL=http://localhost:3001 \
//   AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
//   CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" \
//   node scripts/rls-check.mjs
//
// The script creates two throwaway users. Delete them afterwards with
//   aws amplifygen3 local backend user delete --email <email> --yes

import { createClientFromEnv, createClient } from '@aws-amplifygen3/backend-client-js';

const password = process.env.CHECK_LOGIN_PASSWORD;
if (!password) {
  console.error('Set CHECK_LOGIN_PASSWORD to a throwaway test password.');
  process.exit(1);
}

const stamp = Date.now();

function line(label, payload) {
  console.log(`\n--- ${label} ---`);
  console.log(JSON.stringify(payload, null, 2));
}

async function user(tag) {
  const backend = createClientFromEnv();
  const email = `check-${tag}-${stamp}@example.com`;
  const up = await backend.auth.signUp.email({ email, password, name: tag });
  if (up.error) throw new Error(`signUp ${tag}: ${up.error.code} ${up.error.message}`);
  const si = await backend.auth.signIn.email({ email, password });
  if (si.error) throw new Error(`signIn ${tag}: ${si.error.code} ${si.error.message}`);
  const { data } = await backend.auth.getSession();
  return { backend, email, id: data?.session?.user?.id };
}

const a = await user('a');
const b = await user('b');
line('signed-up users', { a: { email: a.email, id: a.id }, b: { email: b.email, id: b.id } });

const testDate = `2026-07-${String(10 + (stamp % 18)).padStart(2, '0')}`;

// 1. A inserts one row with the column default filling user_id.
{
  const r = await a.backend
    .from('days')
    .insert({ date: testDate, kind: 'home', country: null, fraction: 1 })
    .select();
  line('A insert', { status: r.status, error: r.error, data: r.data });
}

// 2. A reads: should return A's row.
{
  const r = await a.backend.from('days').select('date, kind, country, fraction, user_id');
  line('A select', { status: r.status, error: r.error, data: r.data });
}

// 3. B reads: should return []. RLS filters by auth.uid().
{
  const r = await b.backend.from('days').select('date, kind, country, fraction, user_id');
  line('B select (should be empty)', { status: r.status, error: r.error, data: r.data });
}

// 4. B tries to insert a row naming A's user_id. The WITH CHECK on the
//    INSERT policy refuses it; PostgREST returns 409 WRITE_CONFLICT.
{
  const r = await b.backend
    .from('days')
    .insert({ user_id: a.id, date: `${testDate}`, kind: 'office', country: null, fraction: 1 })
    .select();
  line("B insert owned by A (should be 409 WRITE_CONFLICT)", {
    status: r.status,
    error: r.error,
    data: r.data,
  });
}

// 5. B updates A's row. The USING on the UPDATE policy hides the row, so
//    0 rows are touched and `data` is [].
{
  const r = await b.backend
    .from('days')
    .update({ kind: 'office' })
    .eq('date', testDate)
    .select();
  line('B update A row (should affect 0 rows)', { status: r.status, error: r.error, data: r.data });
}

// 6. B deletes A's row. Same filter, 0 rows affected.
{
  const r = await b.backend.from('days').delete().eq('date', testDate).select();
  line('B delete A row (should affect 0 rows)', { status: r.status, error: r.error, data: r.data });
}

// 7. A can still see its row.
{
  const r = await a.backend.from('days').select('date, kind, country, fraction, user_id');
  line("A select after B's attempts", { status: r.status, error: r.error, data: r.data });
}

// 8. A signed-out client (publishable key only, no sign-in) reaches /rest
//    but has no grant on the table — the backend answers 401 code 42501.
{
  const anon = createClientFromEnv();
  const r = await anon.from('days').select('*');
  line('anon select (should be 401 code 42501)', { status: r.status, error: r.error, data: r.data });
}

// 9. Same shape for `settings`: A saves its row, B sees nothing.
{
  const sa = await a.backend.from('settings').upsert({ year: 2026, work_rate: 0.8 }, { onConflict: 'user_id' }).select();
  line('A upsert settings', { status: sa.status, error: sa.error, data: sa.data });

  const ra = await a.backend.from('settings').select('user_id, year, work_rate');
  line('A select settings', { status: ra.status, error: ra.error, data: ra.data });

  const rb = await b.backend.from('settings').select('user_id, year, work_rate');
  line('B select settings (should be empty)', { status: rb.status, error: rb.error, data: rb.data });
}

// Clean up A's own data (the test users are deleted by the caller).
{
  const r = await a.backend.from('days').delete().eq('date', testDate).select();
  line('cleanup: A delete own row', { status: r.status, error: r.error, data: r.data });
  const r2 = await a.backend.from('settings').delete().not('user_id', 'is', null);
  line('cleanup: A delete own settings', { status: r2.status, error: r2.error, data: r2.data });
}

console.log('\nUsers to delete:');
console.log(`  aws amplifygen3 local backend user delete --email ${a.email} --yes`);
console.log(`  aws amplifygen3 local backend user delete --email ${b.email} --yes`);
