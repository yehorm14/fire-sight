import { useMemo, useSyncExternalStore } from 'react';
import { Icon } from '../../glass/icons';
import { minutesText, timesFor } from '../arrivals/arrivals';
import { FIRST_ONLY, basisOf } from '../arrivals/cityArrivals';
import Choice from '../Choice';
import { CITIES } from '../cities';
import HourControl from '../hour/HourControl';
import { hourLabel } from '../hour/useHour';
import LayerStatus from '../LayerStatus';
import PickCard from '../PickCard';
import { RATES } from './clock';
import { regionAt, stationsNear } from './roads';
import { clock as timeText, engineAt } from './simulation';
import './engines.css';

const BASES = {
  london: '',
  scotland: ' and corrected on six other cities, as the Scottish service publishes no times by street',
  elsewhere: ' and corrected on six other cities, but never checked against real times here',
  england: ', and set to the average times that the fire service here publishes',
};
const NAMES = { first: 'First engine', second: 'Second engine' };

export function EnginesSwitch({ engines, disabled, onBegin }) {
  return (
    <button type="button" className="city-button engines-begin" aria-pressed={engines.placing} disabled={disabled} onClick={onBegin}>
      Start a fire, and watch the engines come
    </button>
  );
}

/** For the card of a building or a street. */
export function StartHere({ place, onStart }) {
  return onStart && <button type="button" className="city-button engines-begin" onClick={() => onStart(place)}>Simulate a fire here and watch the engines come</button>;
}

function doing(result, engine, time) {
  const { state, kmh, left, road } = engineAt(result, engine, time);
  if (state === 'called') return ['The 999 call is being taken', null];
  if (state === 'crew') return [engine.crew === 'full-time' ? 'Sent, the crew gets ready' : 'Sent, the crew is on call and comes in first', `Sets off after ${timeText(engine.leaves)}`];
  if (state === 'there') return ['At the fire', `Arrived after ${timeText(engine.arrives)}`];
  const far = left < 950 ? `${Math.max(10, Math.round(left / 10) * 10)} m` : `${(left / 1000).toFixed(1)} km`;
  const where = road.name ? ` on ${road.name}` : '';
  return [Math.round(kmh) ? `${Math.round(kmh)} km/h${where}` : `Sets off${where}`, `${far} to go, there after ${timeText(engine.arrives)}`];
}

/** The hours of this kind of day at which the first engine needs least and most. Unknown where another could be first once a day crew comes or goes. */
function acrossTheDay(model, { drive, order, arrives }, day, { region, place }) {
  if (stationsNear(region, place).some(({ crew }) => crew.startsWith('day'))) return null;
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, usual: timesFor(model, order, { hour, day }, drive.way).usual }));
  hours.sort((a, b) => a.usual - b.usual);
  return hours.at(-1).usual - hours[0].usual < 10 || !arrives ? null : [hours[0], hours.at(-1)];
}

function Running({ engines, model, moment, follow, onFollow }) {
  const { result, clock, still } = engines;
  const { time, playing, rate } = useSyncExternalStore(clock.subscribe, clock.snapshot);
  const events = [...new Set([0, result.sent, ...result.engines.flatMap(({ leaves, arrives }) => [leaves, arrives])])].sort((a, b) => a - b);
  const next = () => clock.seek(events.find((event) => event > time + 0.5) ?? 0);
  const over = time >= clock.length;
  const label = still ? 'Next event' : playing ? 'Pause' : over ? 'Play again' : 'Play';
  const span = acrossTheDay(model, result.engines[0], moment.day, engines);
  return (
    <>
      <div className="engines-clock">
        <button type="button" className="city-play" aria-label={label} title={label} onClick={still ? next : playing ? clock.pause : clock.play}>
          <Icon name={still ? 'next' : playing ? 'pause' : over ? 'again' : 'play'} />
        </button>
        <p><strong>{timeText(Math.min(time, result.ends))}</strong> <span>since the 999 call</span></p>
        <input
          type="range" min={0} max={Math.round(clock.length)} value={Math.round(time)} aria-label="Time since the call" aria-valuetext={timeText(time)}
          onChange={(event) => {
            clock.pause();
            clock.seek(Number(event.target.value));
          }}
        />
      </div>
      <div className="engines-ways">
        {!still && (
          <div className="engines-rates" role="group" aria-label="Speed of the simulation">
            {RATES.map((times) => (
              <button key={times} type="button" className="city-button" aria-pressed={rate === times} onClick={() => clock.setRate(times)}>
                {times === 1 ? 'Real' : `${times}×`}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="city-button" aria-pressed={follow} onClick={() => onFollow(!follow)}>Follow</button>
      </div>
      <ol className="engines-list">
        {result.engines.map((engine, i) => (
          <li key={engine.order} data-order={engine.order}>
            <b aria-hidden="true">{i + 1}</b>
            <div>
              <h3>{NAMES[engine.order]}, {engine.station}</h3>
              {doing(result, engine, time).map((line, k) => line && <p key={k} className="engines-doing">{line}</p>)}
              <p className="city-muted engines-range">Usually {Math.max(1, Math.round(engine.low / 60))} to {minutesText(engine.high)} from the call</p>
            </div>
          </li>
        ))}
      </ol>
      {span && (
        <p className="engines-span">
          On a {moment.day} the first engine is here soonest at {hourLabel(span[0].hour)}, after {timeText(span[0].usual)}, and latest at {hourLabel(span[1].hour)}, after {timeText(span[1].usual)}.
        </p>
      )}
    </>
  );
}

/** The cities of the map that lie in one of the `regions`, each as its region under its own name, in the order of the alphabet. */
const citiesIn = (regions) => CITIES.flatMap(({ id, name, centre }) => {
  const region = regionAt({ regions }, centre);
  return region ? [{ ...region, id, name }] : [];
}).sort((a, b) => a.name.localeCompare(b.name));

/** Where the reader says where the fire is, and then watches. `reached` says whether the map shows a place it works in. `onFly` gets a region, and `onMiddle` starts a fire in the middle of the map. */
export default function EnginesCard({ engines, reached, hours, showHours, follow, onFollow, onBegin, onMiddle, onFly, model }) {
  const { status, placing, result, regions } = engines;
  const known = useMemo(() => (regions ? citiesIn(regions) : []), [regions]);
  const cities = regions && (
    <Choice id="engines-city" label="City" value="" onChange={(name) => onFly(known.find((city) => city.name === name))}>
      <option value="" disabled>Choose a city</option>
      {known.map(({ id, name }) => <option key={id} value={name}>{name}</option>)}
    </Choice>
  );
  if (placing) {
    return (
      <PickCard title="Where is the fire?" onClose={engines.place ? engines.cancel : engines.close}>
        <div className="engines-card">
          <p>Press a building or a street on the map.</p>
          <p><button type="button" className="city-button" onClick={onMiddle}>In the middle of the map</button></p>
          {cities && (
            <details open={!reached}>
              <summary>It works in {known.length} cities</summary>
              {cities}
            </details>
          )}
        </div>
      </PickCard>
    );
  }
  return (
    <PickCard title={result?.street ? `Fire on ${result.street}` : 'A simulated fire'} onClose={engines.close}>
      <div className="engines-card">
        <LayerStatus status={status} loading="Finding the way for the engines…" error={engines.error} onRetry={engines.retry} />
        {status === 'outside' && <><p>The simulation does not reach this place yet. Try another city:</p>{cities}</>}
        {status === 'nowhere' && <p>No engine can drive here. Choose a place nearer to a street.</p>}
        {result && <Running engines={engines} model={model} moment={hours} follow={follow} onFollow={onFollow} />}
        {result && engines.region.first_only && <p className="city-muted">{FIRST_ONLY}</p>}
        {result && showHours && <HourControl hours={hours} />}
        <p><button type="button" className="city-button" onClick={onBegin}>Another fire</button></p>
        {result && (
          <details className="city-more">
            <summary>A simulation. How real is it?</summary>
            <p>
              The way is the quickest on the map of the streets. The time is what engines usually need at this hour, learned from
              120,000 trips of London&apos;s fire engines{BASES[basisOf(engines.region)]}.
              The speed on each street is worked out to fit it, with braking for bends and busy junctions.
            </p>
            <p>It does not know where engines really are, today&apos;s traffic or roadworks, or which engine would be sent.</p>
          </details>
        )}
        <p className="city-muted">For learning and planning. In an emergency call 999.</p>
      </div>
    </PickCard>
  );
}
