// Test D — a session that ended on the server.
//
// Why puppeteer-core is NOT a dependency: see test-b-headless.mjs.
// Install on demand with `npm install --no-save puppeteer-core`.
//
// How to run (against the local stack on 127.0.0.1:3001):
//
//   # Backend already running from `aws amplifygen3 local run`.
//   AMPLIFY_BACKEND_URL=http://localhost:3001 \
//   AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local npm run build
//   nohup ./node_modules/.bin/vite preview --port 5173 --strictPort > /tmp/preview.log 2>&1 &
//   PREVIEW=$!
//
//   CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" \
//     node scripts/test-d-headless.mjs
//
//   kill "$PREVIEW"
//
// The script prints `::email::<email>` so the caller can clean up. It
// also deletes the user itself with `aws amplifygen3 local backend user
// delete` before reloading the page.

import puppeteer from 'puppeteer-core';
import { execSync } from 'node:child_process';

const URL = process.env.TEST_D_URL ?? 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const PASSWORD = process.env.CHECK_LOGIN_PASSWORD;
if (!PASSWORD) { console.error('Set CHECK_LOGIN_PASSWORD to a throwaway password.'); process.exit(1); }

const email = `test-d-${Date.now()}@example.com`;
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

  // 1. Sign up through the real form.
  const signedUp = await page.evaluate(async ({ email, password }) => {
    const toggle = Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Create an account');
    if (toggle) toggle.click();
    await new Promise((r) => setTimeout(r, 100));
    const emailInput = document.querySelector('input[type="email"]');
    const pwInput = document.querySelector('input[type="password"]');
    if (!emailInput || !pwInput) return { ok: false };
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    set.call(emailInput, email);
    emailInput.dispatchEvent(new Event('input', { bubbles: true }));
    set.call(pwInput, password);
    pwInput.dispatchEvent(new Event('input', { bubbles: true }));
    const submit = Array.from(document.querySelectorAll('button[type="submit"]'))
      .find((b) => /Create account/i.test(b.textContent ?? ''));
    if (!submit) return { ok: false };
    submit.click();
    return { ok: true };
  }, { email, password: PASSWORD });
  console.log('\n--- sign-up via page form ---', signedUp);
  await page.waitForFunction(
    () => /Signed in as /.test(document.body.innerText),
    { timeout: 15_000 },
  );
  console.log('--- "Signed in as" appeared ---');

  // 2. Delete the user through the admin CLI, mimicking an account removed
  //    by an operator. The SDK's cached session on the page is now a dead
  //    JWT that the backend will reject.
  console.log('\n--- deleting user on the server ---');
  execSync(`aws amplifygen3 local backend user delete --email ${email} --yes`, { stdio: 'inherit' });

  // 3. Reload. The mount probe tries to load account days; the Data API
  //    answers 401 code 42501 because the SDK downgraded to anon after
  //    noticing the JWT is dead. The app falls back to guest mode and the
  //    AuthPanel shows "Your session ended. Sign in again.".
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 10_000 })
    .catch((e) => console.log('reload nav:', e.message));
  await page.waitForFunction(
    () => /Your session ended\. Sign in again\./.test(document.body.innerText),
    { timeout: 15_000 },
  );
  const after = await page.evaluate(() => document.body.innerText);
  const panelHit = /Couldn't load your days from your account/i.test(after);
  const hasEnded = /Your session ended\. Sign in again\./.test(after);
  const hasSignInForm = /Sign in to save across devices/i.test(after);
  const hasYearStrip = /home-office days left in/i.test(after);
  console.log('\n--- after reload ---');
  console.log({ panelHit, hasEnded, hasSignInForm, hasYearStrip });
  console.log(after.slice(0, 700));

  const ok = hasEnded && hasSignInForm && hasYearStrip && !panelHit;
  console.log(`\n${ok ? 'OK' : 'FAIL'}: fell back to guest mode with "Your session ended" and no error panel.`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await browser.close();
}
