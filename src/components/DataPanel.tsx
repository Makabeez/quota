import { useRef, useState } from 'react';
import type { Day } from 'quota-rules';
import { parseDaysCsv } from 'quota-rules';
import { downloadText, toCsv } from '../lib/csv';

export type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving'; label?: string }
  | { kind: 'error'; message: string; retry: () => Promise<void> };

type Props = {
  days: Day[];
  workRate: number;
  onWorkRate: (r: number) => void;
  onImport: (days: Day[]) => Promise<boolean>;
  onClear: () => Promise<boolean>;
  auth?: React.ReactNode;
  scope: 'guest' | 'account';
  disabled?: boolean;
  save: SaveState;
  onDismissSave: () => void;
};

const RATES = [1, 0.9, 0.8, 0.7, 0.6, 0.5];

export function DataPanel({ days, workRate, onWorkRate, onImport, onClear, auth, scope, disabled = false, save, onDismissSave }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function handleFile(file: File) {
    try {
      const parsed = parseDaysCsv(await file.text());
      const ok = await onImport(parsed);
      if (ok) setMessage(`Imported ${parsed.length} days from ${file.name}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'That file could not be read.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const deletePrompt = scope === 'account'
    ? `Delete all ${days.length} days from your account?`
    : `Delete all ${days.length} logged days?`;
  const writesLocked = disabled;

  return (
    <section className="panel data" aria-labelledby="data-title">
      <h2 id="data-title">Your settings and data</h2>
      {auth}
      <label className="field">
        <span>Activity rate</span>
        <select value={workRate} disabled={writesLocked} onChange={(e) => onWorkRate(Number(e.target.value))}>
          {RATES.map((r) => (
            <option key={r} value={r}>{Math.round(r * 100)}%</option>
          ))}
        </select>
      </label>
      <div className="data-actions">
        <button type="button" onClick={() => downloadText('quota-days.csv', toCsv(days))} disabled={!days.length}>
          Export days (CSV)
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} disabled={writesLocked}>Import days (CSV)</button>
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
            {deletePrompt}{' '}
            <button
              type="button"
              className="danger"
              onClick={() => {
                setConfirming(false);
                void onClear().then((ok) => { if (ok) setMessage('All days deleted.'); });
              }}
            >
              Delete all
            </button>{' '}
            <button type="button" onClick={() => setConfirming(false)}>Keep them</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} disabled={writesLocked || !days.length}>Delete all days</button>
        )}
      </div>
      {save.kind === 'saving' && (
        <p className="hint save-status" role="status">{save.label ?? 'Saving…'}</p>
      )}
      {save.kind === 'error' && (
        <p className="hint save-error" role="alert">
          Save failed: {save.message}{' '}
          <button type="button" className="link" onClick={() => void save.retry()}>Retry</button>{' '}
          <button type="button" className="link" onClick={onDismissSave}>Dismiss</button>
        </p>
      )}
      {message && <p className="hint" role="status">{message}</p>}
    </section>
  );
}
