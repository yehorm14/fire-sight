import { hourLabel } from '../hour/useHour';
import { StartHere } from '../engines/EnginesCard';
import LayerStatus from '../LayerStatus';
import PickCard from '../PickCard';
import { ORDERS, changeText, minutesText } from './arrivals';
import { FIRST_ONLY } from './cityArrivals';
import './arrivals.css';

const range = ({ low, high }) => `usually ${Math.max(1, Math.round(low / 60))} to ${minutesText(high)}`;

function After({ answer: { now, after, changes }, stations }) {
  const altered = ORDERS.filter(({ id }) => changes[id] || now[id].station !== after[id].station);
  const reasons = [...new Set([now, after].flatMap((plan) => ORDERS.map(({ id }) => plan[id].station)))]
    .map((name) => stations.find((station) => station.name === name)).filter(({ change }) => change);
  if (!altered.length) return <p>The station changes decided in June 2026 make no real difference here.</p>;
  return (
    <>
      <p>After the station changes decided in June 2026:</p>
      <ul>
        {altered.map(({ id, label }) => (
          <li key={id}>{label} {after[id].station === now[id].station ? 'still from' : 'from'} <b>{after[id].station}</b>, {changeText(changes[id])}.</li>
        ))}
      </ul>
      {reasons.map(({ name, change }) => <p key={name} className="city-muted">{name} {change}.</p>)}
      <p className="city-muted">The true change may be smaller. When Govan lost an engine in 2023, second engines came 57 seconds later; these sums say 91.</p>
    </>
  );
}

/**
 * Who comes to one place, for a card. `place` is [lon, lat]. Nothing where the file does not reach.
 * It leads with the plan that colours the streets, and with today's while they carry no colour.
 */
export default function WhoComes({ arrivals, place }) {
  const answer = arrivals.at(place);
  if (!answer) {
    if (arrivals.status === 'ready' || arrivals.status === 'idle') return null;
    return <LayerStatus status={arrivals.status} loading="Working out who comes…" error="The arrival times could not load." onRetry={arrivals.retry} />;
  }
  const { hour, day } = arrivals.moment;
  const later = Boolean(answer.after) && arrivals.on && arrivals.plan === 'after';
  const engines = later ? answer.after : answer.now;
  return (
    <div className="reach-who">
      <h3>Who comes to a fire here{later && ', after the changes'}</h3>
      <dl>
        {ORDERS.filter(({ id }) => engines[id]).map(({ id, label }) => (
          <div key={id}>
            <dt>{label}</dt>
            <dd>{engines[id].station}, about {minutesText(engines[id].usual)}<small>{range(engines[id])}</small></dd>
          </div>
        ))}
      </dl>
      <p className="city-muted">From the 999 call, at {hourLabel(hour)} on a {day}. An engine may be out, and another comes instead.</p>
      {!engines.second && <p className="city-muted">{FIRST_ONLY}</p>}
      <details className="city-more">
        <summary>{answer.after ? 'What the changes do, and how sure' : 'How sure is this?'}</summary>
        {answer.after && <After answer={answer} stations={arrivals.data.stations} />}
        {answer.basis === 'london' && (
          <p>
            Worked out from the roads, with speeds learned from 120,000 trips of London&apos;s fire engines. On 700 home fires
            it had never seen, half of its times were within 47 seconds, and eight in ten fires fell in the range shown.
          </p>
        )}
        {answer.basis === 'england' && (
          <p>
            Nobody publishes real times by street here. These are worked out from the roads, with speeds learned from London&apos;s
            fire engines, and set so that home fires in the whole area get the average times the fire service publishes. How many engines a
            station has comes from the service too. A crew that only works by day counts as away at night. Eight in ten fires should fall in the range shown.
          </p>
        )}
        {answer.basis === 'elsewhere' && (
          <p>
            Nobody publishes real times by street here. These are worked out from the roads, with speeds learned from London&apos;s
            fire engines and tested on six other cities, but never checked against real times here. Which stations have a crew day and night
            comes from the fire service. A crew that only works by day counts as away at night.
          </p>
        )}
        {!['london', 'england', 'elsewhere'].includes(answer.basis) && (
          <p>
            Nobody publishes real times by street. These are worked out from the roads, with speeds learned from London&apos;s
            fire engines, and tested on six other cities. Eight in ten fires should fall in the range shown.
          </p>
        )}
        <p>For learning and planning. It does not know where engines are. In an emergency call 999.</p>
      </details>
    </div>
  );
}

/** A street pressed on the map or found by name. */
export function StreetCard({ arrivals, street, onStartFire, onClose }) {
  const name = street.name ?? arrivals.data?.stretches[street.id]?.name ?? arrivals.at(street.at)?.stretch.name;
  return (
    <PickCard title={name ?? 'Street without a name'} onClose={onClose}>
      <WhoComes arrivals={arrivals} place={street.at} />
      <StartHere place={street.at} onStart={onStartFire} />
    </PickCard>
  );
}
