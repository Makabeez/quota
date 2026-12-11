const DAY = 864e5;

/** Today's date in the user's local time zone, as YYYY-MM-DD. */
export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const toTime = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);

export const addDays = (iso: string, n: number) => toIso(toTime(iso) + n * DAY);
export const weekdayOf = (iso: string) => new Date(toTime(iso)).getUTCDay(); // 0 Sun .. 6 Sat

/** Monday of the week that contains `iso`. */
export function mondayOf(iso: string): string {
  const wd = weekdayOf(iso);
  return addDays(iso, wd === 0 ? -6 : 1 - wd);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "27 November" */
export function longDate(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS.at(Number(iso.slice(5, 7)) - 1)}`;
}

/** "Mon 7" */
export function shortDay(iso: string): string {
  return `${DAYS.at(weekdayOf(iso))?.slice(0, 3)} ${Number(iso.slice(8, 10))}`;
}

/** "7–11 December" or "29 December – 2 January" */
export function weekRange(monday: string): string {
  const friday = addDays(monday, 4);
  const sameMonth = monday.slice(5, 7) === friday.slice(5, 7);
  return sameMonth
    ? `${Number(monday.slice(8, 10))}–${longDate(friday)}`
    : `${longDate(monday)} – ${longDate(friday)}`;
}

/** Number formatting: 43.5 -> "43½", 12 -> "12". */
export function days(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  if (Math.abs(frac) < 0.05) return String(whole);
  if (Math.abs(frac - 0.5) < 0.05) return whole === 0 ? '½' : `${whole}½`;
  return n.toFixed(1);
}
