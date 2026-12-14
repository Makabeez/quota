// Test C — real session with the Data API stalled.
//
// Why puppeteer-core is NOT a dependency: see test-b-headless.mjs.
// Install on demand with `npm install --no-save puppeteer-core`.
//
// How to run (against the local stack on 127.0.0.1:3001):
//
//   # Backend already running from `aws amplifygen3 local run`.
//   AMPLIFY_BACKEND_URL=http://localhost:3001 \
//   AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local npm run build
//   # Use 5173 because the local backend trusts that origin by default
//   # (`local run` starts its Vite dev server there); 4173 would hit CORS.
//   nohup ./node_modules/.bin/vite preview --port 5173 --strictPort > /tmp/preview.log 2>&1 &
//   PREVIEW=$!
//
//   CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" \
//     node scripts/test-c-headless.mjs
//
//   kill "$PREVIEW"
//   aws amplifygen3 local backend user delete --email <email> --yes
//
// The script prints the email it created so the caller can delete it
// afterwards.

import puppeteer from 'puppeteer-core';

const URL = process.env.TEST_C_URL ?? 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const PASSWORD = process.env.CHECK_LOGIN_PASSWORD;
if (!PASSWORD) { console.error('Set CHECK_LOGIN_PASSWORD to a throwaway password.'); process.exit(1); }

const email = `test-c-${Date.now()}@example.com`;
console.log(`::email::${email}`);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 10_000 });

  // 2. Sign up through the page's own form so the SDK stores the session
  //    in whatever shape it really uses (cookie or localStorage). The
  //    sign-in block is inside DataPanel; the form has two fields and a
  //    toggle between "Sign in" and "Create account".
  const signedUp = await page.evaluate(async ({ email, password }) => {
    // Flip to sign-up mode.
    const toggle = Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Create an account');
    if (toggle) toggle.click();
    await new Promise((r) => setTimeout(r, 100));
    const emailInput = document.querySelector('input[type="email"]');
    const pwInput = document.querySelector('input[type="password"]');
    if (!emailInput || !pwInput) return { ok: false, reason: 'no form' };
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    nativeInputValueSetter.call(emailInput, email);
    emailInput.dispatchEvent(new Event('input', { bubbles: true }));
    nativeInputValueSetter.call(pwInput, password);
    pwInput.dispatchEvent(new Event('input', { bubbles: true }));
    const submit = Array.from(document.querySelectorAll('button[type="submit"]'))
      .find((b) => /Create account/i.test(b.textContent ?? ''));
    if (!submit) return { ok: false, reason: 'no submit button' };
    submit.click();
    return { ok: true };
  }, { email, password: PASSWORD });
  console.log('\n--- sign-up via page form ---', signedUp);

  // Wait for the "Signed in as …" line to appear.
  await page.waitForFunction(
    () => /Signed in as /.test(document.body.innerText),
    { timeout: 15_000 },
  );
  console.log('--- "Signed in as" appeared ---');

  // 3. Turn on request interception. Hold /rest/ requests (don't respond,
  //    don't abort — just leave them pending) so the account load stalls.
  //    Let /auth/ calls through so the session probe still works.
  await page.setRequestInterception(true);
  const pending = [];
  let intercepting = true;
  page.on('request', (req) => {
    const u = req.url();
    if (intercepting && u.includes('/rest/')) {
      pending.push(u);
      // Deliberately do not call continue/abort/respond — the request
      // stays paused in Chromium, which is exactly the stall we want.
      return;
    }
    req.continue().catch(() => { /* already handled */ });
  });

  // 4. Reload. The app will re-read the session, try to load account days,
  //    and that call will stall for 12 s before the timeout fires.
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 10_000 }).catch((e) => console.log('reload nav:', e.message));

  // 5. 2 s snapshot: "Loading your days…" should still be visible.
  await new Promise((r) => setTimeout(r, 2000));
  const at2s = await page.evaluate(() => document.body.innerText);
  console.log('\n--- at ~2 s ---');
  console.log({ hasLoading: /Loading your days…/i.test(at2s), pendingRestRequests: pending.length });
  console.log(at2s.slice(0, 500));

  // 6. 14 s snapshot: the 12 s account-load timeout has fired; error panel
  //    is visible, Retry button present, Import / Delete / rate select are
  //    disabled.
  await new Promise((r) => setTimeout(r, 12_000));
  const at14s = await page.evaluate(() => document.body.innerText);
  const panelHit = /Couldn't load your days from your account/i.test(at14s);
  const retryHit = /\bRetry\b/.test(at14s);
  const errorMessageHit = /didn't answer in time/i.test(at14s);
  const buttonState = await page.evaluate(() => {
    const byLabel = (label) =>
      Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
    const importBtn = byLabel('Import days (CSV)');
    const deleteBtn = byLabel('Delete all days');
    const rateSel = document.querySelector('select');
    return {
      importDisabled: importBtn?.disabled,
      deleteDisabled: deleteBtn?.disabled,
      rateDisabled: rateSel?.disabled,
    };
  });
  console.log('\n--- at ~14 s ---');
  console.log({ panelHit, retryHit, errorMessageHit, buttonState });
  console.log(at14s.slice(0, 700));

  // 7. Turn interception off, click Retry, wait for the load to finish.
  intercepting = false;
  await page.setRequestInterception(false);
  const clickedRetry = await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Retry');
    if (!btn) return false;
    btn.click();
    return true;
  });
  console.log('\n--- clicked Retry ---', clickedRetry);
  await new Promise((r) => setTimeout(r, 5000));
  const atAfter = await page.evaluate(() => document.body.innerText);
  const loadedNow = !/Couldn't load your days|Loading your days…/i.test(atAfter) && /Your settings and data/i.test(atAfter);
  console.log('\n--- after Retry ---');
  console.log({ loadedNow });
  console.log(atAfter.slice(0, 600));

  const ok = /Loading your days…/i.test(at2s) && panelHit && retryHit && errorMessageHit
    && buttonState.importDisabled && buttonState.deleteDisabled && buttonState.rateDisabled
    && loadedNow;
  console.log(`\n${ok ? 'OK' : 'FAIL'}: loading→timeout→error panel→Retry→loaded.`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await browser.close();
}
