// Preview sanity check: sign up one user, write a day, sign out, sign back
// in with a fresh client, confirm the day is still there, then clean the row.
// The caller deletes the user with `backend user delete --env preview`.
//
// Needs AMPLIFY_BACKEND_URL, AMPLIFY_BACKEND_PUBLISHABLE_KEY and a
// throwaway CHECK_LOGIN_PASSWORD; env vars only, nothing goes on disk.

import { createClientFromEnv } from '@aws-amplifygen3/backend-client-js';

const password = process.env.CHECK_LOGIN_PASSWORD;
if (!password) { console.error('Set CHECK_LOGIN_PASSWORD'); process.exit(1); }

const email = `sanity-${Date.now()}@example.com`;
const testDate = '2026-11-02';

function line(label, payload) {
  console.log(`\n--- ${label} ---`);
  console.log(JSON.stringify(payload, null, 2));
}

async function freshClient() {
  return createClientFromEnv();
}

// 1. Sign up + sign in.
{
  const c = await freshClient();
  const up = await c.auth.signUp.email({ email, password, name: 'sanity' });
  line('sign-up', { status: up.error ? 'ERROR' : 'OK', error: up.error });
  if (up.error) throw new Error(up.error.message);
}

// 2. Insert the day.
{
  const c = await freshClient();
  const si = await c.auth.signIn.email({ email, password });
  if (si.error) throw new Error(si.error.message);
  const ins = await c.from('days').insert({ date: testDate, kind: 'home', country: null, fraction: 1 }).select();
  line('insert day', { status: ins.status, error: ins.error, data: ins.data });
  await c.auth.signOut();
}

// 3. Sign in again on a brand-new client and read.
{
  const c = await freshClient();
  const si = await c.auth.signIn.email({ email, password });
  line('re-sign-in', { status: si.error ? 'ERROR' : 'OK', error: si.error });
  if (si.error) throw new Error(si.error.message);
  const rd = await c.from('days').select('date, kind, fraction').eq('date', testDate);
  line('read day after re-sign-in', { status: rd.status, error: rd.error, data: rd.data });
  const found = rd.data?.find((r) => r.date === testDate && r.kind === 'home');
  console.log(`\n${found ? 'OK' : 'FAIL'}: the day persisted across sign-out / sign-in.`);
  if (!found) process.exitCode = 1;
  // 4. Clean the row.
  await c.from('days').delete().eq('date', testDate);
}

console.log(`\nUser to delete: aws amplifygen3 backend user delete --env preview --email ${email} --yes`);
console.log(`::email::${email}`);
