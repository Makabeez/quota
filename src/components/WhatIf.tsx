import { days } from '../lib/dates';

type Props = {
  observed: number | null; // home days a week from history, null if none
  value: number | null; // null = use observed pace
  onChange: (v: number | null) => void;
};

export function WhatIf({ observed, value, onChange }: Props) {
  const current = value ?? observed ?? 0;
  return (
    <section className="panel whatif" aria-labelledby="whatif-title">
      <h2 id="whatif-title">What if you change your rhythm?</h2>
      <label className="slider">
        <span className="slider-value">
          {days(current)} home day{current === 1 ? '' : 's'} a week from tomorrow
        </span>
        <input
          type="range"
          min={0}
          max={5}
          step={0.5}
          value={current}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-describedby="whatif-hint"
        />
      </label>
      <p id="whatif-hint" className="hint">
        {value == null
          ? observed == null
            ? 'No pace yet: log a few days or move the slider.'
            : `This is your pace over the last 8 weeks.`
          : observed == null
            ? 'Planned pace.'
            : `Your pace over the last 8 weeks is ${days(observed)}.`}
        {value != null && observed != null && (
          <>
            {' '}
            <button type="button" className="link" onClick={() => onChange(null)}>
              Use my real pace
            </button>
          </>
        )}
      </p>
    </section>
  );
}
