import { useRef, useState } from 'react';
import type { Day } from 'quota-rules';
import { parseDaysCsv } from 'quota-rules';
import { downloadText, toCsv } from '../lib/csv';

type Props = {
  days: Day[];
  workRate: number;
  onWorkRate: (r: number) => void;
  onImport: (days: Day[]) => void;
  onClear: () => void;
};

const RATES = [1, 0.9, 0.8, 0.7, 0.6, 0.5];

export function DataPanel({ days, workRate, onWorkRate, onImport, onClear }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function handleFile(file: File) {
    try {
      const parsed = parseDaysCsv(await file.text());
      onImport(parsed);
      setMessage(`Imported ${parsed.length} days from ${file.name}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'That file could not be read.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <section className="panel data" aria-labelledby="data-title">
      <h2 id="data-title">Your settings and data</h2>
      <label className="field">
        <span>Activity rate</span>
        <select value={workRate} onChange={(e) => onWorkRate(Number(e.target.value))}>
          {RATES.map((r) => (
            <option key={r} value={r}>{Math.round(r * 100)}%</option>
          ))}
        </select>
      </label>
      <div className="data-actions">
        <button type="button" onClick={() => downloadText('quota-days.csv', toCsv(days))} disabled={!days.length}>
          Export days (CSV)
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>Import days (CSV)</button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
          }}
        />
        {confirming ? (
          <span className="confirm">
            Delete all {days.length} logged days?{' '}
            <button type="button" className="danger" onClick={() => { onClear(); setConfirming(false); setMessage('All days deleted.'); }}>
              Delete all
            </button>{' '}
            <button type="button" onClick={() => setConfirming(false)}>Keep them</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} disabled={!days.length}>Delete all days</button>
        )}
      </div>
      {message && <p className="hint" role="status">{message}</p>}
    </section>
  );
}
