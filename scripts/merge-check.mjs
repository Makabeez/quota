// Prove the migrate-once copy: an account row at (user_id, 2026-03-02) stays
// put while a guest row at 2026-03-03 is added. Uses the same upsert call
// App.tsx's migrateGuestDays uses.
//
//   AMPLIFY_BACKEND_URL=http://localhost:3001 \
//   AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
//   CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" \
//   node scripts/merge-check.mjs

import { createClientFromEnv } from '@aws-amplifygen3/backend-client-js';

const password = process.env.CHECK_LOGIN_PASSWORD;
if (!password) { console.error('Set CHECK_LOGIN_PASSWORD'); process.exit(1); }

function line(label, payload) {
  console.log(`\n--- ${label} ---`);
  console.log(JSON.stringify(payload, null, 2));
}

const backend = createClientFromEnv();
const email = `merge-${Date.now()}@example.com`;
const up = await backend.auth.signUp.email({ email, password, name: 'merge' });
if (up.error) throw new Error(up.error.message);
const si = await backend.auth.signIn.email({ email, password });
if (si.error) throw new Error(si.error.message);

// 1. Account state before: one row for 2026-03-02 = office.
{
  const r = await backend.from('days').insert({ date: '2026-03-02', kind: 'office', country: null, fraction: 1 }).select();
  line('account seed: 2026-03-02 office', r);
}

// 2. "Guest" days a signed-in user would try to copy in. Both are home.
const guestDays = [
  { date: '2026-03-02', kind: 'home', country: null, fraction: 1 },
  { date: '2026-03-03', kind: 'home', country: null, fraction: 1 },
];
line('guest payload', guestDays);

// 3. The actual migrate call, matching App.tsx line-for-line.
{
  const r = await backend
    .from('days')
    .upsert(guestDays, { onConflict: 'user_id,date', ignoreDuplicates: true });
  line('migrate upsert (ignoreDuplicates=true)', { status: r.status, error: r.error });
}

// 4. Account state after: 03-02 must still be office; 03-03 must be home.
{
  const r = await backend
    .from('days')
    .select('date, kind, fraction')
    .in('date', ['2026-03-02', '2026-03-03'])
    .order('date', { ascending: true });
  line('account state after copy', r);
  const after = r.data ?? [];
  const march2 = after.find((d) => d.date === '2026-03-02');
  const march3 = after.find((d) => d.date === '2026-03-03');
  const ok = march2?.kind === 'office' && march3?.kind === 'home';
  console.log(`\n${ok ? 'OK' : 'FAIL'}: 03-02 stayed 'office'; 03-03 added as 'home'.`);
  if (!ok) process.exitCode = 1;
}

// 5. Clean up this user's rows, then the user itself.
await backend.from('days').delete().in('date', ['2026-03-02', '2026-03-03']);
console.log(`\nUser to delete: aws amplifygen3 local backend user delete --email ${email} --yes`);
