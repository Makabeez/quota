import { useEffect, useMemo, useState } from 'react';
import type { Day, Forecast, WhatIf as WhatIfInput } from 'quota-rules';
import { forecastYear, loadRules, workingDaysBetween } from 'quota-rules';
import { LocalStore, type DayStore, type Settings } from './lib/store';
import { addDays, mondayOf, todayIso, weekdayOf } from './lib/dates';
import { sampleYear } from './lib/sample';
import { YearStrip } from './components/YearStrip';
import { WhatIf } from './components/WhatIf';
import { WeekLogger } from './components/WeekLogger';
import { dayFor, type Choice } from './lib/choices';
import { UsualWeek, type Usual } from './components/UsualWeek';
import { RulesPanel } from './components/RulesPanel';
import { DataPanel } from './components/DataPanel';

const rules = loadRules();
const store: DayStore = new LocalStore();

export default function App() {
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const [settings, setSettings] = useState<Settings>({ year: thisYear, workRate: 1 });
  const [days, setDays] = useState<Day[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [monday, setMonday] = useState(mondayOf(today));
  const [whatIf, setWhatIf] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all([store.loadDays(), store.loadSettings()]).then(([d, s]) => {
      if (!alive) return;
      setDays(d);
      if (s) setSettings(s);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  function updateSettings(next: Settings) {
    setSettings(next);
    void store.saveSettings(next);
  }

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

  async function setDay(date: string, c: Choice | null) {
    if (c == null) {
      await store.removeDay(date);
      setDays((ds) => ds.filter((d) => d.date !== date));
    } else {
      const d = dayFor(date, c);
      await store.saveDay(d);
      setDays((ds) => [...ds.filter((x) => x.date !== date), d].sort(byDateAsc));
    }
  }

  async function fillUsual(pattern: Usual[]) {
    const fresh = emptyElapsed.map((date) => {
      const p = pattern.at(weekdayOf(date) - 1) ?? 'office';
      return dayFor(date, p === 'half' ? 'half' : p);
    });
    await store.saveDays(fresh);
    setDays((ds) => [...ds, ...fresh].sort(byDateAsc));
  }

  async function importDays(incoming: Day[]) {
    await store.saveDays(incoming);
    const map = new Map(days.map((d) => [d.date, d]));
    for (const d of incoming) map.set(d.date, d);
    setDays([...map.values()].sort(byDateAsc));
  }

  async function loadSample() {
    const sample = sampleYear(year, asOf);
    await store.clearDays();
    await store.saveDays(sample);
    setDays(sample);
    setWhatIf(null);
  }

  async function clearAll() {
    await store.clearDays();
    setDays([]);
    setWhatIf(null);
  }

  return (
    <div className="page">
      <header className="masthead">
        <span className="wordmark">Quota</span>
        <p className="tagline">Your home-office day budget, for people who live in France and work in Geneva.</p>
        <label className="year-switch">
          <span className="visually-hidden">Year</span>
          <select value={year} onChange={(e) => updateSettings({ ...settings, year: Number(e.target.value) })}>
            {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </label>
      </header>

      <main>
        {!loaded ? (
          <p className="hint">Loading your days…</p>
        ) : 'error' in shown ? (
          <section className="panel error" role="alert">
            <h2>The forecast could not be computed</h2>
            <p>{shown.error}</p>
            <p>Check the days you imported, or delete them in Your settings and data, below.</p>
          </section>
        ) : (
          <>
            <YearStrip forecast={shown} year={year} />

            {!loggedInYear && (
              <p className="sample-cta">
                Want to see it with data first?{' '}
                <button type="button" className="link" onClick={() => void loadSample()}>
                  Load a sample year
                </button>{' '}
                (simulated, you can delete it afterwards).
              </p>
            )}

            {emptyElapsed.length > 0 && (
              <UsualWeek from={yStart} to={asOf} emptyCount={emptyElapsed.length} onFill={(p) => void fillUsual(p)} />
            )}

            <WhatIf
              observed={'error' in base || base.pace.source === 'none' ? null : base.pace.homePerWeek}
              value={whatIf}
              onChange={setWhatIf}
            />

            <WeekLogger monday={monday} today={today} byDate={byDate} onWeek={setMonday} onSet={(d, c) => void setDay(d, c)} />

            <RulesPanel forecast={shown} rules={rules} />
          </>
        )}

        <DataPanel
          days={days}
          workRate={workRate}
          onWorkRate={(r) => updateSettings({ ...settings, workRate: r })}
          onImport={(d) => void importDays(d)}
          onClear={() => void clearAll()}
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

function byDateAsc(a: Day, b: Day) {
  return a.date < b.date ? -1 : 1;
}

function safeForecast(days: Day[], year: number, asOf: string, workRate: number, whatIf: WhatIfInput | null): Forecast | { error: string } {
  try {
    return forecastYear({ days, year, asOf, workRate, whatIf: whatIf ?? {} }, rules);
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unknown error' };
  }
}
