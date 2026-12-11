import type { Forecast, RuleSet } from 'quota-rules';
import { days, longDate } from '../lib/dates';

type Props = { forecast: Forecast; rules: RuleSet };

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function RulesPanel({ forecast, rules }: Props) {
  const tax = forecast.projected.tax;
  const ss = forecast.projected.socialSecurity;
  const ssCross = forecast.crossings.ss25;
  const empty = forecast.pace.source === 'none' && forecast.soFar.days.telework + forecast.soFar.days.missionFR + forecast.soFar.days.missionOther === 0;

  return (
    <section className="panel rules" aria-labelledby="rules-title">
      <h2 id="rules-title">The two rules behind the numbers</h2>

      <div className="rule">
        <h3>Tax: 40% of the year</h3>
        <p>
          Home days in France and up to 10 business-trip days can add up to 40% of your working year. Within that, your whole salary stays taxed in Geneva. Above it, every home day of the year is taxed in France.
        </p>
        <p className="rule-status">
          {empty ? 'No forecast yet: log some days first.' : <>Year-end forecast: {pct(tax.reportedRate)}
          {tax.missionDaysExcess > 0 && tax.agreementApplies
            ? `, with ${days(tax.missionDaysExcess)} trip days over the cap taxed in France.`
            : '.'}</>}
        </p>
      </div>

      <div className="rule">
        <h3>Social security: 25% and 50%</h3>
        <p>
          From 25% of your time worked in France, your employer needs an A1 certificate under the Framework Agreement to keep you on Swiss social security. From 50%, you move to French social security.
        </p>
        <p className="rule-status">
          {empty ? 'No estimate yet.' : <>Year-end estimate: {pct(ss.share)}
          {forecast.crossings.ss50
            ? forecast.crossings.ss50 === 'already'
              ? ', past 50%: your social security moves to France.'
              : `, passing 50% on ${longDate(forecast.crossings.ss50)}: your social security would move to France.`
            : ssCross === 'already'
              ? ', past 25%: check that your employer has filed the A1.'
              : ssCross
                ? `, passing 25% on ${longDate(ssCross)}: your employer will need an A1.`
                : '.'}</>}
        </p>
      </div>

      <details className="sources">
        <summary>Sources, as of {longDate(rules.asOf)} {rules.asOf.slice(0, 4)}</summary>
        <ul>
          {[...rules.tax.sources, ...rules.socialSecurity.sources].map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>
            </li>
          ))}
        </ul>
      </details>
      <p className="disclaimer">{rules.disclaimer}</p>
    </section>
  );
}
