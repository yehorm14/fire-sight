import ColourKey from '../../glass/ColourKey';
import ListPill from '../../glass/ListPill';
import { hourLabel } from '../hour/useHour';
import LayerStatus from '../LayerStatus';
import { BANDS, LIMITS, ORDERS, PLANS } from './arrivals';
import { reachColors } from './arrivalsLayer';
import { FIRST_ONLY } from './cityArrivals';
import './arrivals.css';

const SHOWN = LIMITS.indexOf(8);

function Choice({ label, options, chosen, onChoose, dense }) {
  if (dense) return <ListPill label={label} value={chosen} options={options} onChoose={onChoose} />;
  return (
    <div className="city-choices" role="group" aria-label={label}>
      {options.map(({ id, label: name }) => (
        <button key={id} type="button" className="city-button" aria-pressed={chosen === id} onClick={() => onChoose(id)}>{name}</button>
      ))}
    </div>
  );
}

/** Why the arrival times are switched on and none show where the map is now. */
export function ReachMissing({ arrivals: { status, far, unpublished, retry } }) {
  if (status === 'error') return <LayerStatus status={status} error="The arrival times could not load." onRetry={retry} />;
  if (unpublished && !far) return <p role="status">There are no arrival times in {unpublished}: the fire service there does not publish how its stations are staffed.</p>;
  return <p role="status">{far ? 'Zoom in to a city to see how soon fire engines arrive.' : 'There are no arrival times for this place yet.'}</p>;
}

/** In place of the ward's number while the streets show how soon an engine usually gets there. `dense` on a phone: each choice is a short list. */
export default function ReachFigure({ arrivals, nightMode, dense = false }) {
  const { shares, moment, plan, order, status, retry, city } = arrivals;
  const steps = BANDS.map((label, i) => ({ id: label, label, color: reachColors(nightMode)[i] })).reverse();
  const choices = (
    <>
      {!city?.first_only && <Choice label="Which engine" options={ORDERS} chosen={order} onChoose={arrivals.chooseOrder} dense={dense} />}
      {!city && <Choice label="Which stations" options={PLANS} chosen={plan} onChoose={arrivals.choosePlan} dense={dense} />}
    </>
  );
  return (
    <div className="city-facts reach-facts">
      {dense ? (!city?.first_only || !city) && <div className="city-card-choices">{choices}</div> : choices}
      {shares ? (
        <>
          <p className="city-figure" data-testid="reach-figure">
            <strong>{shares[SHOWN]}<small>%</small></strong>{' '}
            <span>of {city ? `the streets in ${city.area ?? city.name}` : 'streets'} usually see the {order} engine within <b>8 minutes</b> of a 999 call at {hourLabel(moment.hour)} on a {moment.day}</span>
          </p>
          <ColourKey steps={steps} label="Colours: minutes from the call" caption="minutes" />
          <div className="reach-words">
            {city && status === 'loading' && <p role="status">Loading the streets…</p>}
            {city && status === 'error' && <LayerStatus status={status} error="Some streets could not load." onRetry={retry} />}
            <p>Within 5 minutes: {shares[0]}%. Within 10: {shares[2]}%.</p>
            <p>Worked out, not recorded, with every engine at its station. Press a street to see who comes.</p>
            {city?.first_only && <p>{FIRST_ONLY}</p>}
            <p>For learning and planning. It does not know where engines are. <b>In an emergency call 999.</b></p>
          </div>
        </>
      ) : (
        <div className="reach-words">
          <LayerStatus status={status} loading="Loading the streets…" error="The arrival times could not load." onRetry={retry} />
        </div>
      )}
    </div>
  );
}
