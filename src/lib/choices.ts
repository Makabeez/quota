import type { Day } from 'quota-rules';

export type Choice = 'office' | 'home' | 'half' | 'missionFR' | 'missionOther' | 'off';

export const CHOICES: { id: Choice; label: string; title: string }[] = [
  { id: 'office', label: 'Office', title: 'Worked in Switzerland' },
  { id: 'home', label: 'Home', title: 'Worked from home in France' },
  { id: 'half', label: '½ home', title: 'Half the day from home in France' },
  { id: 'missionFR', label: 'Trip FR', title: 'Business trip in France' },
  { id: 'missionOther', label: 'Trip abroad', title: 'Business trip in another country' },
  { id: 'off', label: 'Off', title: 'Leave, sick day or not worked' },
];

export function choiceOf(d: Day | undefined): Choice | null {
  if (!d) return null;
  if (d.kind === 'home') return d.fraction === 0.5 ? 'half' : 'home';
  if (d.kind === 'mission') return d.country === 'OTHER' ? 'missionOther' : 'missionFR';
  return d.kind;
}

export function dayFor(date: string, c: Choice): Day {
  switch (c) {
    case 'home':
      return { date, kind: 'home', fraction: 1 };
    case 'half':
      return { date, kind: 'home', fraction: 0.5 };
    case 'missionFR':
      return { date, kind: 'mission', country: 'FR', fraction: 1 };
    case 'missionOther':
      return { date, kind: 'mission', country: 'OTHER', fraction: 1 };
    default:
      return { date, kind: c, fraction: 1 };
  }
}
