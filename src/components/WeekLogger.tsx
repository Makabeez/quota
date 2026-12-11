import type { Day } from 'quota-rules';
import { genevaHolidays } from 'quota-rules';
import { addDays, mondayOf, shortDay, weekRange } from '../lib/dates';
import { CHOICES, choiceOf, type Choice } from '../lib/choices';

type Props = {
  monday: string;
  today: string;
  byDate: Map<string, Day>;
  onWeek: (monday: string) => void;
  onSet: (date: string, c: Choice | null) => void;
};

export function WeekLogger({ monday, today, byDate, onWeek, onSet }: Props) {
  const dates = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
  const holidays = new Set([...genevaHolidays(+monday.slice(0, 4)), ...genevaHolidays(+dates[4].slice(0, 4))]);
  const isThisWeek = mondayOf(today) === monday;

  return (
    <section className="panel week" aria-labelledby="week-title">
      <div className="week-head">
        <h2 id="week-title">Week of {weekRange(monday)}</h2>
        <div className="week-nav">
          <button type="button" onClick={() => onWeek(addDays(monday, -7))} aria-label="Previous week">‹</button>
          {!isThisWeek && (
            <button type="button" onClick={() => onWeek(mondayOf(today))}>This week</button>
          )}
          <button type="button" onClick={() => onWeek(addDays(monday, 7))} aria-label="Next week">›</button>
        </div>
      </div>

      <ol className="days">
        {dates.map((date) => {
          const current = choiceOf(byDate.get(date));
          const holiday = holidays.has(date);
          return (
            <li key={date} className={`day ${date === today ? 'is-today' : ''}`}>
              <span className="day-name">
                {shortDay(date)}
                {date > today && !holiday && <span className="day-note">planned</span>}
              </span>
              {holiday ? (
                <span className="day-holiday">Geneva public holiday</span>
              ) : (
                <div className="choices" role="group" aria-label={`Where you worked on ${shortDay(date)}`}>
                  {CHOICES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      title={c.title}
                      aria-pressed={current === c.id}
                      className={`choice choice-${c.id}`}
                      onClick={() => onSet(date, current === c.id ? null : c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
