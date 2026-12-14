// Test B — guest mode stays usable when the backend is slow or wrong.
//
// Why puppeteer-core is NOT a dependency: this test is a maintenance script,
// not something end users or CI should pull. `npm install` for the app must
// stay slim. Install puppeteer-core on demand with
//
//   npm install --no-save puppeteer-core
//
// and clean up afterwards with `npm prune`.
//
// How to run:
//
//   # 1. A loopback server that accepts TCP but never answers HTTP:
//   nohup node -e "require('net').createServer(()=>{}).listen(65123,'127.0.0.1')" > /tmp/hang.log 2>&1 &
//   HANG=$!
//
//   # 2. Build the app with the test URL inlined:
//   AMPLIFY_BACKEND_URL=http://127.0.0.1:65123 \
//   AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.placeholder npm run build
//
//   # 3. Serve dist/ on 4173, record the pid:
//   nohup ./node_modules/.bin/vite preview --port 4173 --strictPort > /tmp/preview.log 2>&1 &
//   PREVIEW=$!
//
//   # 4. Run this script; the two env vars below are optional.
//   TEST_B_BACKEND_HOST=127.0.0.1 CHROME_PATH=/usr/bin/google-chrome \
//     node scripts/test-b-headless.mjs
//
//   # 5. Clean up by pid, never with pkill:
//   kill "$PREVIEW" "$HANG"

import puppeteer from 'puppeteer-core';

const URL = 'http://localhost:4173';
const HOST_TO_WATCH = process.env.TEST_B_BACKEND_HOST ?? '127.0.0.1';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage();
  const warnings = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'warning' || m.type() === 'warn') warnings.push(m.text());
  });
  page.on('requestfailed', (r) => {
    // Only log attempts to the watched backend host, to keep the output scoped.
    if (r.url().includes(HOST_TO_WATCH)) console.log('requestfailed:', r.url(), r.failure()?.errorText);
  });
  // Track requests to the watched host with pending state, so we can answer:
  // did the SDK actually hit the backend during the first second, or was
  // getSession() answered from localStorage with no network call?
  const attempts = [];
  const pendingAtHostnameLookup = new Map();
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes(HOST_TO_WATCH)) {
      const entry = { url: u, startedAt: Date.now(), pending: true };
      attempts.push(entry);
      pendingAtHostnameLookup.set(r, entry);
    }
  });
  const markSettled = (r) => {
    const entry = pendingAtHostnameLookup.get(r);
    if (entry) entry.pending = false;
  };
  page.on('requestfinished', markSettled);
  page.on('requestfailed', (r) => {
    markSettled(r);
    if (r.url().includes(HOST_TO_WATCH)) console.log('requestfailed:', r.url(), r.failure()?.errorText);
  });

  // Seed a plausible local session so the SDK's getSession tries to validate
  // it against the backend (which hangs on the test port), keeping
  // sessionLoading true until the 4 s timeout fires.
  await page.evaluateOnNewDocument(() => {
    try {
      window.localStorage.setItem(
        'backend-auth-token:session',
        JSON.stringify({
          token: 'fake.token.value',
          expiresAt: new Date(Date.now() + 1000 * 60 * 60).toISOString(),
          user: { id: 'u_fake', email: 'ghost@example.com', name: 'ghost', emailVerified: false },
          createdAt: new Date().toISOString(),
        }),
      );
    } catch { /* ignore */ }
  });

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 10_000 })
    .catch((e) => console.log('nav error (ignored):', e.message));

  // 1 s snapshot: guest mode must already be rendered. "Checking sign-in…"
  // is only visible if the SDK actually fires a request that is still
  // pending; if getSession() is answered from localStorage with no network
  // call, sessionLoading clears instantly and the sign-in form shows right
  // away. Either is correct behaviour; we record which case happened.
  await new Promise((r) => setTimeout(r, 1000));
  const at1s = await page.evaluate(() => document.body.innerText);
  const hasLoading = /Loading your days…/i.test(at1s);
  const hasChecking = /Checking sign-in…/i.test(at1s);
  const hasYourDays = /Your settings and data/i.test(at1s);
  const hasSignInBlock = /Sign in to save across devices/i.test(at1s);
  const attemptsAt1s = attempts.map((a) => ({ url: a.url, pending: a.pending, ageMs: Date.now() - a.startedAt }));
  const anyPending = attemptsAt1s.some((a) => a.pending);
  console.log('\n--- at ~1 s ---');
  console.log({ hasLoading, hasChecking, hasYourDays, hasSignInBlock, anyRequestPending: anyPending, attemptsAt1s });

  // During the wait, log one guest day on the WeekLogger. UsualWeek's Home
  // buttons only set a local pattern; the real per-day buttons live under
  // `.day .choices`.
  const clicked = await page.evaluate(() => {
    const btn = document.querySelector('.day .choices .choice-home');
    if (!btn) return null;
    const label = btn.closest('li')?.querySelector('.day-name')?.textContent?.trim() ?? '';
    btn.click();
    return { label };
  });
  console.log('\n--- clicked a WeekLogger Home button ---', clicked);

  // 6 s snapshot: the 4 s timeout has fired, so "Checking sign-in…" is gone.
  await new Promise((r) => setTimeout(r, 5000));
  const at6s = await page.evaluate(() => document.body.innerText);
  const checkingStill = /Checking sign-in…/i.test(at6s);
  console.log('\n--- at ~6 s ---');
  console.log({ checkingStill, hasSignInBlock: /Sign in to save across devices/i.test(at6s) });

  const stored = await page.evaluate(() => {
    try { return window.localStorage.getItem('quota.v1.days'); } catch { return null; }
  });
  console.log('\n--- localStorage quota.v1.days ---');
  console.log(stored);

  console.log('\n--- console warnings ---');
  warnings.forEach((w) => console.log('warn:', w));

  console.log('\n--- pageerrors ---');
  errors.forEach((e) => console.log('pageerror:', e));

  console.log('\n--- requests attempted to', HOST_TO_WATCH, '---');
  console.log(attempts);

  const mode = process.env.TEST_B_MODE ?? 'hang';
  let ok;
  if (mode === 'refused') {
    const sawWarning = warnings.some((w) => /Amplify backend is not configured/i.test(w));
    ok = !hasLoading && hasYourDays && !hasSignInBlock && errors.length === 0 && sawWarning;
    console.log(`\n${ok ? 'OK' : 'FAIL'} (refused): guest renders, no sign-in block, console.warn emitted, no pageerror.`);
  } else {
    // Two acceptable outcomes:
    //   (a) SDK fired a request that was still pending at ~1 s, and the UI
    //       showed "Checking sign-in…" while that was happening;
    //   (b) SDK answered locally with no request, so "Checking sign-in…"
    //       never showed and the sign-in form appeared right away.
    const dayParsed = stored ? JSON.parse(stored) : null;
    const savedADay = dayParsed && Object.keys(dayParsed).length >= 1;
    const commonOk = !hasLoading && hasYourDays && !checkingStill && savedADay;
    const caseA = hasChecking && anyPending;
    const caseB = !hasChecking && attemptsAt1s.length === 0 && hasSignInBlock;
    ok = commonOk && (caseA || caseB);
    const which = caseA ? 'A (pending request + "Checking sign-in…")' : caseB ? 'B (no request, sign-in form shown immediately)' : 'neither';
    console.log(`\n${ok ? 'OK' : 'FAIL'} (hang, case ${which}): guest mode rendered, sign-in state resolved by ~6 s, and a guest day saved.`);
  }
  process.exitCode = ok ? 0 : 1;
} finally {
  await browser.close();
}
