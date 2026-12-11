import type { Day } from 'quota-rules';

export type Settings = {
  year: number;
  workRate: number; // 0.5 .. 1
};

/** Where days and settings live. LocalStore today; an Amplify (Postgres) store implements the same shape. */
export interface DayStore {
  loadDays(): Promise<Day[]>;
  saveDay(day: Day): Promise<void>;
  saveDays(days: Day[]): Promise<void>;
  removeDay(date: string): Promise<void>;
  clearDays(): Promise<void>;
  loadSettings(): Promise<Settings | null>;
  saveSettings(s: Settings): Promise<void>;
}

const DAYS_KEY = 'quota.v1.days';
const SETTINGS_KEY = 'quota.v1.settings';

/** Browser storage can be missing or throw (private mode, quota); fall back to memory. */
class SafeStorage {
  private memory = new Map<string, string>();
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return this.memory.get(key) ?? null;
    }
  }
  set(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      this.memory.set(key, value);
    }
  }
}

export class LocalStore implements DayStore {
  private storage = new SafeStorage();

  private readMap(): Record<string, Day> {
    const raw = this.storage.get(DAYS_KEY);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as Record<string, Day>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeMap(map: Record<string, Day>): void {
    this.storage.set(DAYS_KEY, JSON.stringify(map));
  }

  async loadDays(): Promise<Day[]> {
    return Object.values(this.readMap()).sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  async saveDay(day: Day): Promise<void> {
    const map = this.readMap();
    map[day.date] = day;
    this.writeMap(map);
  }

  async saveDays(days: Day[]): Promise<void> {
    const map = this.readMap();
    for (const d of days) map[d.date] = d;
    this.writeMap(map);
  }

  async removeDay(date: string): Promise<void> {
    const map = this.readMap();
    delete map[date];
    this.writeMap(map);
  }

  async clearDays(): Promise<void> {
    this.writeMap({});
  }

  async loadSettings(): Promise<Settings | null> {
    const raw = this.storage.get(SETTINGS_KEY);
    if (!raw) return null;
    try {
      const s = JSON.parse(raw) as Settings;
      return typeof s.year === 'number' && typeof s.workRate === 'number' ? s : null;
    } catch {
      return null;
    }
  }

  async saveSettings(s: Settings): Promise<void> {
    this.storage.set(SETTINGS_KEY, JSON.stringify(s));
  }
}
