import type { Day } from 'quota-rules';

/** Same format quota-rules reads: date,kind,country,fraction */
export function toCsv(days: Day[]): string {
  const rows = ['date,kind,country,fraction'];
  for (const d of [...days].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    rows.push(`${d.date},${d.kind},${d.kind === 'mission' ? (d.country ?? 'FR') : ''},${d.fraction === 0.5 ? '0.5' : ''}`);
  }
  return `${rows.join('\n')}\n`;
}

export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
