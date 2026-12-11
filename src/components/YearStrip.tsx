import type { Forecast } from 'quota-rules';
import { days, longDate } from '../lib/dates';

type Props = { forecast: Forecast; year: number };

type Cell = { used: number; projected: number }; // each 0..1

/**
 * Every allowed home-office day is a square. Squares fill as days are used, show a lighter
 * tone for days forecast at the current pace, and spill past the border line when the
 * forecast goes over 40%.
 */
export function YearStrip({ forecast, year }: Props) {
  const quota = forecast.soFar.tax.quotaDays;
  const used = forecast.soFar.days.telework;
  const projected = Math.max(used, forecast.projected.days.telework);
  const slots = Math.ceil(quota - 1e-9);

  const inside: Cell[] = [];
  for (let i = 0; i < slots; i++) {
    const cap = Math.min(1, quota - i); // last square may be partial for part-time quotas
    inside.push({ used: clamp(used - i, 0, cap), projected: clamp(projected - i, 0, cap) });
  }
  const overflowCount = Math.max(0, Math.ceil(projected - quota - 1e-9));
  const overflow: Cell[] = [];
  for (let i = 0; i < overflowCount; i++) {
    const start = quota + i;
    overflow.push({ used: clamp(used - start, 0, 1), projected: clamp(projected - start, 0, 1) });
  }

  const left = Math.max(0, quota - used);
  const crossing = forecast.crossings.tax40;
  const over = overflowCount > 0;

  return (
    <section className="strip" aria-labelledby="strip-title">
      <h1 id="strip-title" className="strip-title">
        {used > quota ? (
          <>
            <span className="strip-big">{days(used - quota)}</span> home-office days over the 40% line in {year}
          </>
        ) : (
          <>
            <span className="strip-big">{days(left)}</span> home-office days left in {year}
          </>
        )}
      </h1>
      <p className="strip-sub">
        {days(used)} used of {days(quota)} allowed (40% of {days(forecast.workingDays)} working days).
      </p>

      <div className={`strip-grid ${over ? 'is-over' : ''}`} role="img" aria-label={ariaSummary(used, quota, projected)}>
        <div className="cells">
          {inside.map((c, i) => (
            <span key={i} className="cell" style={fill(c)} />
          ))}
        </div>
        {over && (
          <>
            <div className="border-line" aria-hidden="true">
              <span>Taxed in France from here</span>
            </div>
            <div className="cells cells-over">
              {overflow.map((c, i) => (
                <span key={i} className="cell cell-over" style={fill(c)} />
              ))}
            </div>
          </>
        )}
      </div>

      <ul className="legend" aria-hidden="true">
        <li><span className="key key-used" />Used</li>
        <li><span className="key key-projected" />Forecast at your pace</li>
        <li><span className="key key-left" />Left</li>
        {over && <li><span className="key key-over" />Over the limit</li>}
      </ul>

      <p className={`forecast ${crossing && crossing !== 'already' ? 'is-warning' : ''}`} aria-live="polite">
        {forecastSentence(forecast)}
      </p>
    </section>
  );
}

function forecastSentence(f: Forecast): string {
  const c = f.crossings.tax40;
  const pace = f.pace.source === 'none' ? null : `${days(f.pace.homePerWeek)} home day${f.pace.homePerWeek === 1 ? '' : 's'} a week`;
  if (c === 'already') return 'Every home-office day this year is now taxable in France. Talk to your employer about the payroll split.';
  if (!pace) return 'Log a few weeks, or set a pace below, to see when you would reach the limit.';
  if (c) return `At ${pace}, you cross 40% on ${longDate(c)}. From that day, every home day of the year is taxable in France.`;
  const spare = f.projected.tax.quotaDays - f.projected.days.telework;
  const spareDays = Math.floor(Math.max(0, spare) * 2 + 1e-9) / 2; // whole or half days, rounded down
  return `At ${pace}, you stay under 40% this year, with ${days(spareDays)} day${spareDays === 1 ? '' : 's'} to spare.`;
}

function ariaSummary(used: number, quota: number, projected: number): string {
  return `${days(used)} of ${days(quota)} home-office days used. Forecast for the year: ${days(projected)}.`;
}

function fill(c: Cell): React.CSSProperties {
  const u = `${Math.round(c.used * 100)}%`;
  const p = `${Math.round(c.projected * 100)}%`;
  return { '--u': u, '--p': p } as React.CSSProperties;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
