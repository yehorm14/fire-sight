import LayerStatus from '../LayerStatus';
import HourControl from '../hour/HourControl';
import { crowdText } from './crowd';
import './moving.css';

const KINDS = [['cars', 'Loading the traffic…'], ['people', 'Loading the people…']];
const NO_WALKERS = 'No people walking are simulated for this place yet.';

/** One switch for both in the menu: they are scenery of a typical day, and its name says that neither is real. */
export function MovingToggle({ moving }) {
  return (
    <div>
      <label className="city-toggle">
        <input type="checkbox" checked={moving.on} onChange={(event) => moving.setOn(event.target.checked)} />
        Moving traffic and people (simulated)
      </label>
      {KINDS.map(([kind, loading]) => (
        <LayerStatus key={kind} status={moving[kind].status} loading={loading} error={moving[kind].error} onRetry={moving[kind].retry} />
      ))}
    </div>
  );
}

/** What moves on the map, and that none of it is real. With `hours`, also the control for the hour; without, `moment` says which hour it is. */
export function MovingKey({ moving, hours, moment = hours }) {
  const loaded = [moving.cars, moving.people].every(({ status }) => status !== 'loading');
  if (loaded && !moving.far && !moving.walkersFar && !moving.here) return <p className="city-muted">{moving.cars.on ? 'Nothing is simulated for this place yet.' : NO_WALKERS}</p>;
  const walkersMissing = moving.people.on && moving.people.status === 'ready' && !moving.walkersFar && !moving.far && !moving.people.here;
  const crowd = moving.far ? 'Zoom in to see them move.' : [crowdText(moving, moment), moving.walkersFar && 'Zoom in to see people walking.', walkersMissing && NO_WALKERS].filter(Boolean).join(' ');
  return (
    <div className="city-moving">
      {hours && <HourControl hours={hours} />}
      <p className="city-moving-key">
        {moving.cars.on && <span><i className="city-moving-cars" aria-hidden="true" />Traffic</span>}
        {moving.people.on && !walkersMissing && <span><i className="city-moving-people" aria-hidden="true" />People walking</span>}
      </p>
      <p className="city-muted">
        {crowd && `${crowd} `}A simulated typical day, not live. {moving.still ? 'Standing still, as your device asks for less motion.' : <span className="city-moving-pace">Faster than real from high up.</span>}
      </p>
    </div>
  );
}
