import { useState } from 'react';
import { useApiResource } from '../../../useApiResource';
import LayerStatus from '../LayerStatus';
import { COUNTED, firesByYear } from './fires';
import { AHEAD, councilAhead, yearAhead } from './outlook';
import { countLabel, nationName } from './ukRisk';
import '../arrivals/arrivals.css';

const FAILED = 'The years ahead could not load.';
const EXTERNAL = { external: true };
const percent = (share) => `${Math.round(share * 100)}%`;
const startOf = (year) => Number(year.slice(0, 4));

/** Counted years as a line, then the forecast as a dashed one inside the range it is likely to stay in. */
function Chart({ points, what }) {
  const now = points.findIndex(({ kind }) => kind === 'now');
  const [at, setAt] = useState(points.length - 1);
  const point = points[at];
  const [first, last] = [startOf(points[0].year), startOf(points.at(-1).year)];
  const most = Math.max(...points.map(({ high, fires }) => high ?? fires));
  const x = ({ year }) => ((startOf(year) - first) / (last - first)) * 100;
  const y = (fires) => 100 - (fires / most) * 100;
  const line = (list, value) => list.map((item) => `${x(item).toFixed(2)},${y(value(item)).toFixed(2)}`).join(' ');
  const later = points.slice(now);
  const likely = `${line(later, ({ high, fires }) => high ?? fires)} ${line([...later].reverse(), ({ low, fires }) => low ?? fires)}`;
  const range = point.kind === 'ahead' && `likely ${countLabel(point.low)} to ${countLabel(point.high)}`;
  const text = `${countLabel(point.fires)} ${what} ${point.kind === 'counted' ? 'counted' : 'expected'}${range ? `, ${range}` : ''}`;
  return (
    <>
      <figure className="hours-chart uk-ahead-chart">
        <figcaption>Each year, {what}</figcaption>
        <p className="hours-top" aria-hidden="true">{countLabel(most)}</p>
        <div className="uk-ahead-plot" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <polygon points={likely} />
            {now > 0 && <polyline points={line(points.slice(0, now), ({ fires }) => fires)} />}
            <polyline className="uk-ahead-expected" points={line(points.slice(Math.max(0, now - 1)), ({ fires }) => fires)} />
            <line x1={x(point)} x2={x(point)} y1="0" y2="100" />
          </svg>
          <i style={{ left: `${x(point)}%`, top: `${y(point.fires)}%` }} />
        </div>
        <div className="fires-axis" aria-hidden="true"><span>{points[0].year}</span><span>{points.at(-1).year}</span></div>
      </figure>
      <ul className="uk-ahead-key" aria-hidden="true">
        {now > 0 && <li><span className="uk-ahead-counted" />Counted</li>}
        <li><span className="uk-ahead-dashed" />Expected</li>
        <li><span className="uk-ahead-range" />Likely range</li>
      </ul>
      <input
        type="range" min={0} max={points.length - 1} value={at} aria-label="Year of the chart" aria-valuetext={`${point.year}, ${text}`}
        onChange={(event) => setAt(Number(event.target.value))}
      />
      <p data-testid="uk-ahead-year"><b>{point.year}:</b> {text}.</p>
      <details className="city-more">
        <summary>The numbers as a table</summary>
        <table className="city-wards">
          <thead><tr><th scope="col">Year</th><th scope="col">Fires</th><th scope="col">Likely</th></tr></thead>
          <tbody>
            {points.map(({ year, fires, low, high, kind }) => (
              <tr key={year}><th scope="row">{year}</th><td>{countLabel(fires)}</td><td>{kind === 'ahead' ? `${countLabel(low)} to ${countLabel(high)}` : '–'}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

/** How the forecasts of the past did, so many years later. Nations without fires by small area borrow England's tests. */
function Tests({ uk }) {
  const { council, measure, outlook, nation } = uk;
  const own = COUNTED.includes(council.nation);
  const tested = own ? council.nation : COUNTED[0];
  const tests = outlook.tests[tested][measure];
  return (
    <>
      <p>
        <b>Does it work?</b> Forecasts were made again as they would have looked in each year since 2010, and compared with the
        fires that followed{own ? '' : ` in ${nationName(tested)}, because ${nationName(council.nation)} publishes none by small area`}.
      </p>
      <table className="city-wards">
        <caption>Share of {nation.accuracy[measure].what} in the tenth of areas ranked riskiest. By chance it would be 10%.</caption>
        <thead><tr><th scope="col">Years later</th><th scope="col">Share</th></tr></thead>
        <tbody>
          {Object.entries(tests).map(([years, test]) => (
            <tr key={years}><th scope="row">{years}{test.tests === 1 && ' (one test only)'}</th><td>{percent(test.share_of_fires_in_top_tenth_of_areas)}</td></tr>
          ))}
        </tbody>
      </table>
      <p>
        <b>What it cannot know:</b> new homes, demolitions, new laws, or a change in how people live. Past national totals strayed that far too,
        so in 20 years the number could be less than half of what is expected, or more than twice. The years beyond {outlook.tested_to} are drawn on from the shorter tests.
      </p>
    </>
  );
}

/** The council's fires over the next 20 years, after those that were counted. Nothing is asked for until it is opened. */
export default function OutlookPanel({ uk }) {
  const { council, nation, measure, manifest, outlook } = uk;
  const [opened, setOpened] = useState(false);
  const counted = COUNTED.includes(council.nation);
  const councils = useApiResource(opened ? '/data/uk-risk/outlook-1/councils.json' : null, FAILED, EXTERNAL);
  const history = useApiResource(opened && counted ? `/data/uk-risk/history-1/${council.nation}/${council.code}.json` : null, FAILED, EXTERNAL);
  if (!outlook) return null;
  const files = counted ? [councils, history] : [councils];
  const status = ['error', 'loading'].find((state) => files.some((file) => file.status === state)) ?? 'ready';
  const points = councils.data && (history.data || !counted) && [
    ...(counted ? firesByYear(history.data, measure).map((item) => ({ ...item, kind: 'counted' })) : []),
    { year: manifest.forecast_year, fires: council[`${measure}_expected`], kind: 'now' },
    ...AHEAD.map((years) => {
      const { expected, low, high } = councilAhead(councils.data, council.code, measure, years);
      return { year: yearAhead(manifest.forecast_year, years), fires: expected, low, high, kind: 'ahead' };
    }),
  ];
  return (
    <details onToggle={(event) => event.currentTarget.open && setOpened(true)}>
      <summary>The next 20 years in {council.name}</summary>
      <LayerStatus
        status={status} loading="Loading the years…" error={FAILED}
        onRetry={() => files.filter((file) => file.status === 'error').forEach((file) => file.retry())}
      >
        {points && <Chart key={`${council.code}-${measure}`} points={points} what={nation.accuracy[measure].what} />}
        <div className="uk-trust"><Tests uk={uk} /></div>
      </LayerStatus>
    </details>
  );
}
