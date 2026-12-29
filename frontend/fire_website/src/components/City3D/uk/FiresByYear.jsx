import { useState } from 'react';
import { useApiResource } from '../../../useApiResource';
import LayerStatus from '../LayerStatus';
import { COUNTED, firesByYear } from './fires';
import '../arrivals/arrivals.css';

const FAILED = 'The fires by year could not load.';
const number = (value) => value.toLocaleString('en-GB');
const named = (count, what) => `${number(count)} ${count === 1 ? what.replace('fires', 'fire') : what}`;

function Chart({ list, what, note }) {
  const [picked, setPicked] = useState(null);
  const at = picked ?? list.length - 1;
  const most = Math.max(...list.map(({ fires }) => fires));
  const { year, fires } = list[at];
  return (
    <>
      <figure className="hours-chart">
        <figcaption>Each year, {what}</figcaption>
        <p className="hours-top" aria-hidden="true">{number(most)}</p>
        <div className="hours-bars" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }} aria-hidden="true">
          {list.map((item, index) => (
            <span key={item.year} className={index === at ? 'hours-on' : undefined} onClick={() => setPicked(index)}>
              <span style={{ height: `${(item.fires / (most || 1)) * 100}%` }} />
            </span>
          ))}
        </div>
        <div className="fires-axis" aria-hidden="true"><span>{list[0].year}</span><span>{list.at(-1).year}</span></div>
      </figure>
      <input
        type="range" min={0} max={list.length - 1} value={at} aria-label="Year of the chart" aria-valuetext={`${year}, ${named(fires, what)}`}
        onChange={(event) => setPicked(Number(event.target.value))}
      />
      <p data-testid="fires-of-year"><b>{year}:</b> {named(fires, what)}.</p>
      <p className="city-muted">{note}</p>
      <details className="city-more">
        <summary>The numbers as a table</summary>
        <table className="city-wards">
          <thead><tr><th scope="col">Year</th><th scope="col">Fires</th></tr></thead>
          <tbody>{list.map((item) => <tr key={item.year}><th scope="row">{item.year}</th><td>{number(item.fires)}</td></tr>)}</tbody>
        </table>
      </details>
    </>
  );
}

/** What was really counted, year by year, in the council or the picked area. Its file is not asked for until opened. */
export default function FiresByYear({ uk }) {
  const { council, area, nation, measure } = uk;
  const [opened, setOpened] = useState(false);
  const counted = COUNTED.includes(council.nation);
  const { data, status, retry } = useApiResource(
    opened && counted ? `/data/uk-risk/history-1/${council.nation}/${council.code}.json` : null, FAILED, { external: true },
  );
  if (!counted) return null;
  return (
    <details onToggle={(event) => event.currentTarget.open && setOpened(true)}>
      <summary>Fires by year in {area?.name ?? council.name}</summary>
      <LayerStatus status={status} loading="Loading the years…" error={FAILED} onRetry={retry}>
        {data && (
          <Chart
            list={firesByYear(data, measure, area?.area)} what={nation.accuracy[measure].what}
            note={`Counted by the fire service, April to March.${area ? ' So small an area has few fires, so a jump from one year to the next is mostly chance.' : ''}`}
          />
        )}
      </LayerStatus>
    </details>
  );
}
