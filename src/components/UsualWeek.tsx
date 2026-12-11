import { useState } from 'react';
import { longDate } from '../lib/dates';

type Usual = 'office' | 'home' | 'half';
const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const OPTIONS: { id: Usual; label: string }[] = [
  { id: 'office', label: 'Office' },
  { id: 'home', label: 'Home' },
  { id: 'half', label: '½' },
];

type Props = {
  from: string;
  to: string;
  emptyCount: number; // working days in range with nothing logged
  onFill: (pattern: Usual[]) => void;
};

/** Fill the unlogged working days of the year so far with a usual week. Never overwrites. */
export function UsualWeek({ from, to, emptyCount, onFill }: Props) {
  const [pattern, setPattern] = useState<Usual[]>(['home', 'office', 'office', 'office', 'home']);
  const perWeek = pattern.reduce((n, p) => n + (p === 'home' ? 1 : p === 'half' ? 0.5 : 0), 0);

  return (
    <section className="panel usual" aria-labelledby="usual-title">
      <h2 id="usual-title">Start with your usual week</h2>
      <p className="hint">
        Nothing is logged for {emptyCount} working day{emptyCount === 1 ? '' : 's'} between {longDate(from)} and {longDate(to)}. Fill them with your usual week, then fix the exceptions (leave, trips) day by day.
      </p>
      <div className="usual-grid">
        {NAMES.map((name, i) => (
          <div key={name} className="usual-day" role="group" aria-label={name}>
            <span>{name.slice(0, 3)}</span>
            {OPTIONS.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={pattern.at(i) === o.id}
                className={`choice choice-${o.id}`}
                onClick={() => setPattern((p) => p.map((v, j) => (j === i ? o.id : v)))}
              >
                {o.label}
              </button>
            ))}
          </div>
        ))}
      </div>
      <button type="button" className="primary" onClick={() => onFill(pattern)} disabled={emptyCount === 0}>
        Fill {emptyCount} day{emptyCount === 1 ? '' : 's'} with {perWeek} home day{perWeek === 1 ? '' : 's'} a week
      </button>
    </section>
  );
}

export type { Usual };
