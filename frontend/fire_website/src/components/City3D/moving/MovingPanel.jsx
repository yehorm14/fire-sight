import LayerStatus from '../LayerStatus';
import HourControl from '../hour/HourControl';
import { crowdText } from './crowd';
import './moving.css';

const SWITCHES = [['cars', 'Moving traffic', 'Loading the traffic…'], ['people', 'People walking', 'Loading the people…']];
const NO_WALKERS = 'No people walking are simulated for this place yet.';

/** The two switches in the menu. */
export function MovingToggles({ moving }) {
  return SWITCHES.map(([kind, name, loading]) => (
    <div key={kind}>
      <label className="city-toggle">
        <input type="checkbox" checked={moving[kind].on} onChange={(event) => moving[kind].setOn(event.target.checked)} />
        {name}
      </label>
      <LayerStatus status={moving[kind].status} loading={loading} error={moving[kind].error} onRetry={moving[kind].retry} />
    </div>
  ));
}

/** What moves on the map, and that none of it is real. With `hours`, also the control for the hour; without, `moment` says which hour it is. `apart`: see painter.js. */
export function MovingKey({ moving, hours, moment = hours, apart }) {
  const loaded = [moving.cars, moving.people].every(({ status }) => status !== 'loading');
  if (loaded && !moving.far && !moving.walkersFar && !moving.here) return <p className="city-muted">{moving.cars.on ? 'Nothing is simulated for this place yet.' : NO_WALKERS}</p>;
  const walkersMissing = moving.people.on && moving.people.status === 'ready' && !moving.walkersFar && !moving.far && !moving.people.here;
  const crowd = moving.far ? 'Zoom in to see them move.' : [crowdText(moving, moment), moving.walkersFar && 'Zoom in to see people walking.', walkersMissing && NO_WALKERS].filter(Boolean).join(' ');
  return (
    <div className="city-moving">
      {hours && <HourControl hours={hours} />}
      <p className="city-moving-key">
        {moving.cars.on && <span><i className="city-moving-cars" aria-hidden="true" />Traffic</span>}
        {moving.people.on && !walkersMissing && <span><i className={apart ? 'city-moving-people city-moving-apart' : 'city-moving-people'} aria-hidden="true" />People walking</span>}
      </p>
      <p className="city-muted">
        {crowd && `${crowd} `}A simulated typical day, not live. {moving.still ? 'Standing still, as your device asks for less motion.' : 'Faster than real from high up.'}
      </p>
    </div>
  );
}
