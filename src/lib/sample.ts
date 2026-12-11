import type { Day } from 'quota-rules';
import { workingDaysBetween } from 'quota-rules';
import { weekdayOf } from './dates';

/**
 * A simulated frontalier's year up to `until`: home on Mondays and Fridays plus every other
 * Wednesday afternoon, one week of leave in February, a few mission days. Not a real person.
 */
export function sampleYear(year: number, until: string): Day[] {
  const end = until < `${year}-12-31` ? until : `${year}-12-31`;
  if (end < `${year}-01-01`) return [];
  const leave = new Set([16, 17, 18, 19, 20].map((d) => `${year}-02-${d}`));
  const missionFR = new Set([`${year}-03-10`, `${year}-03-11`, `${year}-03-12`]);
  const missionOther = new Set([`${year}-05-05`, `${year}-05-06`]);
  const out: Day[] = [];
  let wednesdays = 0;
  for (const date of workingDaysBetween(`${year}-01-01`, end)) {
    const wd = weekdayOf(date);
    if (leave.has(date)) out.push({ date, kind: 'off', fraction: 1 });
    else if (missionFR.has(date)) out.push({ date, kind: 'mission', country: 'FR', fraction: 1 });
    else if (missionOther.has(date)) out.push({ date, kind: 'mission', country: 'OTHER', fraction: 1 });
    else if (wd === 1 || wd === 5) out.push({ date, kind: 'home', fraction: 1 });
    else if (wd === 3 && wednesdays++ % 2 === 0) out.push({ date, kind: 'home', fraction: 0.5 });
    else out.push({ date, kind: 'office', fraction: 1 });
  }
  return out;
}
