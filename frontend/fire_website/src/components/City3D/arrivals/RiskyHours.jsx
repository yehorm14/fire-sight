import { useState } from 'react';
import { useApiResource } from '../../../useApiResource';
import { hourLabel } from '../hour/useHour';
import LayerStatus from '../LayerStatus';
import { hourFacts } from './riskyHours';
import './arrivals.css';

const FAILED = 'The fires by hour could not load.';
const AXIS = [0, 6, 12, 18];
const number = (value) => value.toLocaleString('en-GB');

/** One bar for each hour. `ranges` are [low, high], drawn as a thin line over the bar. */
function Bars({ title, values, ranges, top, topLabel, hour, onSelect }) {
  const height = (value) => `${(value / top) * 100}%`;
  return (
    <figure className="hours-chart">
      <figcaption>{title}</figcaption>
      <p className="hours-top" aria-hidden="true">{topLabel}</p>
      <div className="hours-bars" aria-hidden="true">
        {values.map((value, at) => (
          <span key={at} className={at === hour ? 'hours-on' : undefined} onClick={() => onSelect(at)}>
            <span style={{ height: height(value) }} />
            {ranges && <i style={{ bottom: height(ranges[at][0]), height: height(ranges[at][1] - ranges[at][0]) }} />}
          </span>
        ))}
      </div>
      <div className="hours-axis" aria-hidden="true">{AXIS.map((at) => <span key={at}>{hourLabel(at)}</span>)}</div>
    </figure>
  );
}

function Charts({ data, hours }) {
  const { hour, select } = hours;
  const facts = hourFacts(data);
  const rates = data.rate.map(([rate]) => rate);
  const [low, high] = data.rate[hour].slice(1);
  const mostFires = Math.max(...data.fires);
  return (
    <>
      <p><b>Most home fires are reported between {hourLabel(facts.busiest[0])} and {hourLabel(facts.busiest[1])}</b>: {facts.busiestShare}% of the day’s total.</p>
      <p>
        <b>The deadliest come at night.</b> From midnight to 08:00 there are {facts.nightFires}% of the fires and {facts.nightDeaths}% of
        the deaths, so a fire then is {facts.nightTimes.toFixed(1)} times as likely to kill.
      </p>
      <Bars title="Home fires" values={data.fires} top={mostFires} topLabel={number(mostFires)} hour={hour} onSelect={select} />
      <Bars
        title="Deaths in every 1,000 home fires, with the range chance allows" values={rates} ranges={data.rate.map(([, ...range]) => range)}
        top={Math.max(...data.rate.flat())} topLabel={Math.round(Math.max(...data.rate.flat()))} hour={hour} onSelect={select}
      />
      <input
        type="range" min={0} max={23} value={hour} aria-label="Hour of the chart" aria-valuetext={hourLabel(hour)}
        onChange={(event) => select(Number(event.target.value))}
      />
      <p>
        <b>{hourLabel(hour)}:</b> {number(data.fires[hour])} fires and {data.deaths[hour]} deaths in {data.years} years, or {rates[hour]} deaths
        in every 1,000 fires (likely {low} to {high}).
      </p>
      <p className="city-muted">
        All of Scotland, {data.from} to {data.to}, by when the fire service was told. No count by hour is published for Glasgow alone.
      </p>
      <details className="city-more">
        <summary>The numbers as a table</summary>
        <table className="city-wards">
          <thead><tr><th scope="col">Hour</th><th scope="col">Fires</th><th scope="col">Deaths</th><th scope="col">Per 1,000</th></tr></thead>
          <tbody>
            {data.fires.map((fires, at) => (
              <tr key={at}><th scope="row">{hourLabel(at)}</th><td>{number(fires)}</td><td>{data.deaths[at]}</td><td>{rates[at]}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

/** When home fires happen and when they kill. Closed, and its file not asked for, until opened. */
export default function RiskyHours({ hours }) {
  const [opened, setOpened] = useState(false);
  const { data, status, retry } = useApiResource(opened ? '/data/city3d/hours.json' : null, FAILED, { external: true });
  return (
    <details className="city-more" onToggle={(event) => event.currentTarget.open && setOpened(true)}>
      <summary>The riskiest hours</summary>
      <LayerStatus status={status} loading="Loading the hours…" error={FAILED} onRetry={retry}>
        {data?.fires && <Charts data={data} hours={hours} />}
      </LayerStatus>
    </details>
  );
}
