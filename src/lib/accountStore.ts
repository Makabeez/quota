import type { createClient } from '@aws-amplifygen3/backend-client-js';
import type { Day, DayKind } from 'quota-rules';
import type { DayStore, Settings } from './store';

type BackendClient = ReturnType<typeof createClient>;

// Row shapes returned by PostgREST. Numeric columns come back as strings over
// the wire, so fraction and work_rate must pass through Number() before use —
// the app compares `fraction === 0.5` strictly.
interface DayRow {
  date: string;
  kind: DayKind;
  country: 'FR' | 'OTHER' | null;
  fraction: number | string;
}

interface SettingsRow {
  year: number;
  work_rate: number | string;
}

// Postgres stores a missing country as NULL; the Day type uses undefined.
function toDay(row: DayRow): Day {
  const fraction = Number(row.fraction);
  return {
    date: row.date,
    kind: row.kind,
    country: row.country ?? undefined,
    fraction: fraction === 0.5 ? 0.5 : 1,
  };
}

function dayPayload(day: Day): { date: string; kind: DayKind; country: 'FR' | 'OTHER' | null; fraction: 1 | 0.5 } {
  return {
    date: day.date,
    kind: day.kind,
    country: day.country ?? null,
    fraction: day.fraction,
  };
}

/** Error thrown by AccountStore. Carries the PostgREST `code` so callers
 *  can tell an auth failure (code 42501, raised when the SDK downgraded to
 *  anon after a session that ended on the server) apart from any other
 *  load error. */
export class BackendStoreError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'BackendStoreError';
    this.code = code;
  }
}

function backendError(error: { message: string; code?: string }): BackendStoreError {
  return new BackendStoreError(error.message, error.code);
}

/** True when an AccountStore error smells like an ended server-side
 *  session: PostgREST reports code 42501 for an anonymous caller hitting
 *  a `days`/`settings` table that grants nothing to anon, which is
 *  exactly the state the SDK is in after it downgrades on a dead JWT. */
export function isSessionExpired(err: unknown): boolean {
  if (err instanceof BackendStoreError) return err.code === '42501';
  if (!(err instanceof Error)) return false;
  return /jwt|unauthorized|session[_\s]not[_\s]found/i.test(err.message);
}

/** DayStore backed by the Amplify Gen 3 Data API. Requires a signed-in user:
 *  RLS filters rows by auth.uid(), and the tables grant nothing to `anon`. */
export class AccountStore implements DayStore {
  private backend: BackendClient;

  constructor(backend: BackendClient) {
    this.backend = backend;
  }

  async loadDays(): Promise<Day[]> {
    const { data, error } = await this.backend
      .from('days')
      .select('date, kind, country, fraction')
      .order('date', { ascending: true });
    if (error) throw backendError(error);
    return (data as DayRow[] | null)?.map(toDay) ?? [];
  }

  async saveDay(day: Day): Promise<void> {
    const { error } = await this.backend
      .from('days')
      .upsert(dayPayload(day), { onConflict: 'user_id,date' });
    if (error) throw backendError(error);
  }

  async saveDays(days: Day[]): Promise<void> {
    if (days.length === 0) return;
    const { error } = await this.backend
      .from('days')
      .upsert(days.map(dayPayload), { onConflict: 'user_id,date' });
    if (error) throw backendError(error);
  }

  async removeDay(date: string): Promise<void> {
    const { error } = await this.backend.from('days').delete().eq('date', date);
    if (error) throw backendError(error);
  }

  async clearDays(): Promise<void> {
    // PostgREST refuses a bulk delete without a filter. date is non-null in
    // the schema, so a `date is not null` predicate keeps every row the
    // caller can see (RLS already limits them to their own).
    const { error } = await this.backend.from('days').delete().not('date', 'is', null);
    if (error) throw backendError(error);
  }

  async loadSettings(): Promise<Settings | null> {
    const { data, error } = await this.backend
      .from('settings')
      .select('year, work_rate')
      .maybeSingle();
    if (error) throw backendError(error);
    const row = data as SettingsRow | null;
    if (!row) return null;
    return { year: row.year, workRate: Number(row.work_rate) };
  }

  async saveSettings(s: Settings): Promise<void> {
    const { error } = await this.backend
      .from('settings')
      .upsert({ year: s.year, work_rate: s.workRate }, { onConflict: 'user_id' });
    if (error) throw backendError(error);
  }
}
