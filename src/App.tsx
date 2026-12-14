import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Day, Forecast, WhatIf as WhatIfInput } from 'quota-rules';
import { forecastYear, loadRules, workingDaysBetween } from 'quota-rules';
import { LocalStore, type DayStore, type Settings } from './lib/store';
import { AccountStore, isSessionExpired } from './lib/accountStore';
import { backend, backendConfigured, markSignedIn, markSignedOut, sessionWasCached, type Session } from './lib/backend';
import { addDays, mondayOf, todayIso, weekdayOf } from './lib/dates';
import { sampleYear } from './lib/sample';
import { YearStrip } from './components/YearStrip';
import { WhatIf } from './components/WhatIf';
import { WeekLogger } from './components/WeekLogger';
import { dayFor, type Choice } from './lib/choices';
import { UsualWeek, type Usual } from './components/UsualWeek';
import { RulesPanel } from './components/RulesPanel';
import { DataPanel, type SaveState } from './components/DataPanel';
import { AuthPanel } from './components/AuthPanel';

const rules = loadRules();
const guestStore = new LocalStore();
const MIGRATE_SHOWN_PREFIX = 'quota.v1.migrateOfferShown.';
const SESSION_PROBE_TIMEOUT_MS = 4000;
const ACCOUNT_LOAD_TIMEOUT_MS = 12000;

// Guest mode must stay usable when the backend is unreachable or slow, so the
// localStorage calls for the migrate-offer marker never throw into the app.
function safeLocalGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeLocalSet(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage full or disabled */ }
}

function byDateAsc(a: Day, b: Day) {
  return a.date < b.date ? -1 : 1;
}

// Merge two day lists by date (incoming wins on collision) and sort ascending.
// Used wherever a batch is added to the current list so duplicates never pile up.
function mergeDays(existing: Day[], incoming: Day[]): Day[] {
  if (incoming.length === 0) return existing;
  const map = new Map(existing.map((d) => [d.date, d]));
  for (const d of incoming) map.set(d.date, d);
  return [...map.values()].sort(byDateAsc);
}

export default function App() {
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoading, setSessionLoading] = useState(backendConfigured());
  const [settings, setSettings] = useState<Settings>({ year: thisYear, workRate: 1 });
  const [days, setDays] = useState<Day[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [monday, setMonday] = useState(mondayOf(today));
  const [whatIf, setWhatIf] = useState<number | null>(null);
  const [migrateAvailable, setMigrateAvailable] = useState(false);
  const [migrateCount, setMigrateCount] = useState(0);
  const [accountLoadError, setAccountLoadError] = useState<string | null>(null);
  const [sessionEndedMessage, setSessionEndedMessage] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' });

  // Guard against stale async results:
  // - loadIdRef bumps on every loadFromStore call so a slow response from an
  //   earlier store (e.g. account) never lands after we have swapped to
  //   guest.
  // - manualAuthChangeRef flips the first time the user signs in or out from
  //   the UI, so a late session probe can no longer overwrite their choice.
  const loadIdRef = useRef(0);
  const manualAuthChangeRef = useRef(false);

  const store: DayStore = useMemo(() => {
    if (session && backendConfigured()) return new AccountStore(backend());
    return guestStore;
  }, [session]);
  const inAccountMode = session !== null;

  // Mount-time session probe. The backend may be unreachable — keep the
  // "Checking sign-in…" state at most 4 seconds so guest mode renders fast,
  // but let a late probe still apply its session unless the user has signed
  // in or out manually since, or the component has unmounted.
  useEffect(() => {
    if (!backendConfigured()) return;
    let alive = true;
    // "Checking sign-in…" clears as soon as the probe finishes. The 4 s
    // timeout is a safety net for when the probe hangs. A late probe still
    // applies its session, unless the component has unmounted or the user
    // has signed in / out by hand in the meantime.
    const timeoutId = setTimeout(() => {
      if (alive) setSessionLoading(false);
    }, SESSION_PROBE_TIMEOUT_MS);
    // sessionWasCached is captured at module load, before Amplify's own
    // initial session fetch can clear localStorage. If it was true but
    // getSession resolves with null, the server rejected the JWT.
    const hadCachedSession = sessionWasCached();
    // Wrap backend().auth.getSession() so even a synchronous throw lands in
    // .catch() rather than taking down the effect.
    Promise.resolve().then(() => backend().auth.getSession()).then(({ data }) => {
      if (!alive) return;
      setSessionLoading(false);
      if (manualAuthChangeRef.current) return;
      const u = data?.session?.user;
      if (u) { markSignedIn(); setSession({ user: { id: u.id, email: u.email, name: u.name } }); }
      else if (hadCachedSession) { markSignedOut(); setSessionEndedMessage('Your session ended. Sign in again.'); }
    }).catch(() => {
      if (alive) setSessionLoading(false);
    });
    return () => { alive = false; clearTimeout(timeoutId); };
  }, []);

  // Sign-in / sign-up / sign-out calls from the UI come through this wrapper
  // so a late session probe cannot override a manual change. A successful
  // sign-in also clears the "Your session ended" hint; a manual sign-out
  // clears the session marker so the next reload is clean guest mode.
  const setSessionManual = useCallback((s: Session | null) => {
    manualAuthChangeRef.current = true;
    if (s) { setSessionEndedMessage(null); markSignedIn(); }
    else { markSignedOut(); }
    setSession(s);
  }, []);

  // Load days and settings from whichever store is active now. The guest
  // store never throws (its backing SafeStorage swallows storage errors), so
  // only the account store populates `accountLoadError`. A request counter
  // ignores results from an earlier call that resolves after store swap.
  const loadFromStore = useCallback(async () => {
    const id = ++loadIdRef.current;
    setAccountLoadError(null);
    setLoaded(false);
    // Account loads get a 12 s timeout so a stalled Data API lands in the
    // error panel with Retry rather than hanging on "Loading your days…".
    // Guest loads skip the race — LocalStore is synchronous.
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const loadPromise = Promise.all([store.loadDays(), store.loadSettings()]);
      const settled = session
        ? await Promise.race([
            loadPromise,
            new Promise<never>((_, reject) => {
              timeoutId = setTimeout(
                () => reject(new Error("The server didn't answer in time. It may be waking up.")),
                ACCOUNT_LOAD_TIMEOUT_MS,
              );
            }),
          ])
        : await loadPromise;
      if (id !== loadIdRef.current) return;
      const [d, s] = settled;
      setDays(d);
      setSettings(s ?? { year: thisYear, workRate: 1 });
      setLoaded(true);
    } catch (err) {
      if (id !== loadIdRef.current) return;
      if (session && isSessionExpired(err)) {
        // The SDK downgraded to anon after a session that ended on the
        // server. Drop the session, hint at it in the AuthPanel, and let
        // the next render reload from the guest store — no error panel.
        void backend().auth.signOut().catch(() => { /* ignore */ });
        manualAuthChangeRef.current = true;
        setSessionEndedMessage('Your session ended. Sign in again.');
        markSignedOut();
        setSession(null);
        return;
      }
      const message = err instanceof Error ? err.message : 'Unknown error';
      if (session) setAccountLoadError(message);
      else { setDays([]); setSettings({ year: thisYear, workRate: 1 }); }
      setLoaded(true);
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }
  }, [store, session, thisYear]);

  useEffect(() => { void loadFromStore(); }, [loadFromStore]);

  // A pending save-error line targets the store that was active when the
  // write failed. If the user signs in or out before clicking Retry, drop
  // the error so it cannot fire against the new store.
  useEffect(() => { setSaveState({ kind: 'idle' }); }, [session]);

  // Decide whether to offer migrating the guest LocalStore into the account.
  useEffect(() => {
    if (!session) {
      setMigrateAvailable(false);
      setMigrateCount(0);
      return;
    }
    const alreadyShown = safeLocalGet(MIGRATE_SHOWN_PREFIX + session.user.id) === '1';
    if (alreadyShown) {
      setMigrateAvailable(false);
      setMigrateCount(0);
      return;
    }
    void guestStore.loadDays().then((d) => {
      setMigrateCount(d.length);
      setMigrateAvailable(d.length > 0);
    });
  }, [session]);

  const dismissMigrate = useCallback(() => {
    if (session) safeLocalSet(MIGRATE_SHOWN_PREFIX + session.user.id, '1');
    setMigrateAvailable(false);
  }, [session]);

  // Every write runs through this helper so the screen never gets ahead of
  // the database: we save first, update local state only on success, and
  // leave a visible error + Retry on failure. Retry reruns the same action
  // via a named inner function so the callback does not capture itself.
  const withSave = useCallback(
    async (label: string, action: () => Promise<void>): Promise<void> => {
      async function run(): Promise<void> {
        setSaveState({ kind: 'saving', label });
        try {
          await action();
          setSaveState({ kind: 'idle' });
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Save failed.';
          setSaveState({ kind: 'error', message, retry: run });
        }
      }
      await run();
    },
    [],
  );
  const clearSaveError = useCallback(() => setSaveState({ kind: 'idle' }), []);

  const migrateGuestDays = useCallback(async () => {
    if (!session) return;
    const guestDays = await guestStore.loadDays();
    if (guestDays.length === 0) { dismissMigrate(); return; }
    // ignoreDuplicates preserves account days already in Postgres; only new
    // dates (by (user_id, date)) are inserted.
    const { error } = await backend()
      .from('days')
      .upsert(
        guestDays.map((d) => ({
          date: d.date,
          kind: d.kind,
          country: d.country ?? null,
          fraction: d.fraction,
        })),
        { onConflict: 'user_id,date', ignoreDuplicates: true },
      );
    if (error) throw new Error(error.message);
    const refreshed = await store.loadDays();
    setDays(refreshed);
    dismissMigrate();
  }, [session, store, dismissMigrate]);

  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const { year, workRate } = settings;
  const yStart = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  const asOf = today < yStart ? addDays(yStart, -1) : today > yEnd ? yEnd : today;

  const base = useMemo(() => safeForecast(days, year, asOf, workRate, null), [days, year, asOf, workRate]);
  const shown = useMemo(() => {
    if (whatIf == null || 'error' in base) return base;
    // Keep the observed trip pace, scaled down if home + trips would exceed one day per working day.
    const perMonth = 21.7 * workRate;
    const room = Math.max(0, 1 - whatIf / 5) * perMonth;
    const fr = base.pace.missionFRPerMonth;
    const other = base.pace.missionOtherPerMonth;
    const k = fr + other > room ? room / (fr + other) : 1;
    return safeForecast(days, year, asOf, workRate, {
      homePerWeek: whatIf,
      missionFRPerMonth: fr * k,
      missionOtherPerMonth: other * k,
    });
  }, [base, days, year, asOf, workRate, whatIf]);

  const elapsed = asOf >= yStart ? workingDaysBetween(yStart, asOf) : [];
  const emptyElapsed = elapsed.filter((d) => !byDate.has(d));
  const loggedInYear = days.some((d) => d.date >= yStart && d.date <= yEnd);

  function updateSettings(next: Settings) {
    void withSave('Saving settings…', async () => {
      await store.saveSettings(next);
      setSettings(next);
    });
  }

  function setDay(date: string, c: Choice | null) {
    void withSave('Saving day…', async () => {
      if (c == null) {
        await store.removeDay(date);
        setDays((ds) => ds.filter((d) => d.date !== date));
      } else {
        const d = dayFor(date, c);
        await store.saveDay(d);
        setDays((ds) => mergeDays(ds, [d]));
      }
    });
  }

  function fillUsual(pattern: Usual[]) {
    const fresh = emptyElapsed.map((date) => {
      const p = pattern.at(weekdayOf(date) - 1) ?? 'office';
      return dayFor(date, p === 'half' ? 'half' : p);
    });
    void withSave('Filling week…', async () => {
      await store.saveDays(fresh);
      setDays((ds) => mergeDays(ds, fresh));
    });
  }

  function importDays(incoming: Day[]): Promise<boolean> {
    async function run(): Promise<boolean> {
      setSaveState({ kind: 'saving', label: 'Importing days…' });
      try {
        await store.saveDays(incoming);
        setDays((ds) => mergeDays(ds, incoming));
        setSaveState({ kind: 'idle' });
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Save failed.';
        setSaveState({ kind: 'error', message, retry: async () => { await run(); } });
        return false;
      }
    }
    return run();
  }

  function loadSample() {
    // Write sample days only for the selected year and only on dates that
    // have nothing logged. Never delete anything: in account mode, a blanket
    // clear would wipe the user's real Postgres rows for every year.
    const sample = sampleYear(year, asOf).filter((d) => !byDate.has(d.date));
    if (sample.length === 0) {
      setWhatIf(null);
      return;
    }
    void withSave('Loading sample…', async () => {
      await store.saveDays(sample);
      setDays((ds) => mergeDays(ds, sample));
      setWhatIf(null);
    });
  }

  // DataPanel awaits this and only shows "All days deleted." when it is
  // true; a failure leaves the save-error line to say why.
  function clearAll(): Promise<boolean> {
    async function run(): Promise<boolean> {
      setSaveState({ kind: 'saving', label: 'Deleting days…' });
      try {
        await store.clearDays();
        setDays([]);
        setWhatIf(null);
        setSaveState({ kind: 'idle' });
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Save failed.';
        setSaveState({ kind: 'error', message, retry: async () => { await run(); } });
        return false;
      }
    }
    return run();
  }

  // Writes are disabled while the account is still loading, so the Import
  // button can't fire mid-load, and while we are showing the load-error
  // panel, so nothing can write over real data.
  const writesDisabled = accountLoadError !== null || !loaded;

  return (
    <div className="page">
      <header className="masthead">
        <span className="wordmark">Quota</span>
        <p className="tagline">Your home-office day budget, for people who live in France and work in Geneva.</p>
        <label className="year-switch">
          <span className="visually-hidden">Year</span>
          <select
            value={year}
            disabled={writesDisabled}
            onChange={(e) => updateSettings({ ...settings, year: Number(e.target.value) })}
          >
            {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </label>
      </header>

      <main>
        {!loaded ? (
          <p className="hint">Loading your days…</p>
        ) : accountLoadError ? (
          <section className="panel error" role="alert">
            <h2>Couldn't load your days from your account</h2>
            <p>{accountLoadError}</p>
            <p className="hint">
              Nothing has been changed on the server. Try again, or sign out to keep using guest mode.
            </p>
            <button type="button" className="primary" onClick={() => void loadFromStore()}>
              Retry
            </button>
          </section>
        ) : 'error' in shown ? (
          <section className="panel error" role="alert">
            <h2>The forecast could not be computed</h2>
            <p>{shown.error}</p>
            <p>Check the days you imported, or delete them in Your settings and data, below.</p>
          </section>
        ) : (
          <>
            <YearStrip forecast={shown} year={year} />

            {!session && !loggedInYear && (
              <p className="sample-cta">
                Want to see it with data first?{' '}
                <button type="button" className="link" onClick={loadSample}>
                  Load a sample year
                </button>{' '}
                (simulated, you can delete it afterwards).
              </p>
            )}

            {emptyElapsed.length > 0 && (
              <UsualWeek from={yStart} to={asOf} emptyCount={emptyElapsed.length} onFill={fillUsual} />
            )}

            <WhatIf
              observed={'error' in base || base.pace.source === 'none' ? null : base.pace.homePerWeek}
              value={whatIf}
              onChange={setWhatIf}
            />

            <WeekLogger monday={monday} today={today} byDate={byDate} onWeek={setMonday} onSet={setDay} />

            <RulesPanel forecast={shown} rules={rules} />
          </>
        )}

        <DataPanel
          days={days}
          workRate={workRate}
          onWorkRate={(r) => updateSettings({ ...settings, workRate: r })}
          onImport={importDays}
          onClear={clearAll}
          scope={inAccountMode ? 'account' : 'guest'}
          disabled={writesDisabled}
          save={saveState}
          onDismissSave={clearSaveError}
          auth={
            backendConfigured() ? (
              <AuthPanel
                session={session}
                sessionLoading={sessionLoading}
                endedMessage={sessionEndedMessage}
                onSessionChange={setSessionManual}
                migrateAvailable={migrateAvailable}
                migrateCount={migrateCount}
                onMigrate={migrateGuestDays}
                onDismissMigrate={dismissMigrate}
              />
            ) : null
          }
        />
      </main>

      <footer className="footer">
        <p>
          Not tax advice. Quota counts days against the published thresholds; your employer reports the official rate.{' '}
          <a href="https://github.com/Makabeez/quota-rules" target="_blank" rel="noreferrer">The rules engine is open source</a>.
        </p>
      </footer>
    </div>
  );
}

function safeForecast(days: Day[], year: number, asOf: string, workRate: number, whatIf: WhatIfInput | null): Forecast | { error: string } {
  try {
    return forecastYear({ days, year, asOf, workRate, whatIf: whatIf ?? {} }, rules);
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unknown error' };
  }
}
