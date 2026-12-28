import { useContext } from 'react';
import { getForecastBand } from '../../../../forecastBands';
import { wardBands, wardFill } from '../../../Map/wardAppearance';
import { SourcesContext } from '../../credits/useSources';
import { yearLabel } from '../../fires/firesLayer';

const byName = (a, b) => a.ward_name.localeCompare(b.ward_name);
const STEP = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/** The ward's name is the menu of wards: a clear select lies over the type, which breaks at its slashes. */
function Ward({ wards, ward, wardId, onSelectWard }) {
  const parts = ward.ward_name.split(/(?<=\/)/);
  return (
    <div className="pi-ward">
      <p aria-hidden="true">{parts.map((part) => <span key={part}>{part}</span>)}</p>
      <select id="city-ward" aria-label="Ward" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
        {[...wards].sort(byName).map((item) => <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>)}
      </select>
    </div>
  );
}

/** One bar to a year, oldest at the top. The bars are one slider: an upright range input lies over them. */
function Years({ fires }) {
  const { years, counts, index, year, scale } = fires;
  const label = (item) => yearLabel(item).replace('FY ', '');
  return (
    <div className="pi-years">
      <div className="pi-bars" aria-hidden="true">
        {years.map((item, at) => (
          <p key={item.year} className={`pi-bar${item.forecast ? ' pi-striped' : ''}${at === index ? ' pi-bar-on' : ''}`}>
            <span style={{ '--size': counts[at] / scale }} />
            {(at === index || (at === 0 && index > 2)) && <b>{label(item)}</b>}
          </p>
        ))}
      </div>
      <input
        type="range"
        aria-label="Financial year"
        aria-orientation="vertical"
        min={0}
        max={years.length - 1}
        value={index}
        aria-valuetext={`${yearLabel(year)}, ${counts[index]} dwelling fires, ${year.forecast ? 'forecast' : 'observed'}`}
        onChange={(event) => fires.select(Number(event.target.value))}
        // Down is later here, as it looks. Browsers disagree on that for an upright slider.
        onKeyDown={(event) => {
          const step = STEP[event.key];
          if (!step) return;
          event.preventDefault();
          fires.select(Math.min(Math.max(index + step, 0), years.length - 1));
        }}
      />
    </div>
  );
}

/** What the map's colours mean, with the chosen ward's step standing taller. */
function Key({ year, band, nightMode }) {
  return (
    <div className="pi-key">
      <p>{year.forecast ? 'Forecast' : 'Fires'} per ward</p>
      <ul>
        {wardBands(true).filter(({ dashed }) => !dashed).map((step) => (
          <li
            key={step.id}
            className={`pi-key-${step.id}${step.id === band.id ? ' pi-key-on' : ''}${year.forecast ? ' pi-striped' : ''}`}
            style={{ '--bar': wardFill(step, nightMode) }}
          >
            {step.label.replace(' or more', '+')}
            {step.id === band.id && <span className="city-visually-hidden"> (the chosen ward)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Number, ward, years and colour key: all that the first screen says about fires. */
export default function Fires({ fires, nightMode, onSelectWard }) {
  const { ward, wards, wardId, year, index, counts, playing, reducedMotion } = fires;
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  if (!ward || !year) return <p className="pi-wait" role="status">Loading the city…</p>;
  const play = reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years';
  return (
    <>
      <p className="pi-now" data-testid="ward-figure">
        <strong>{counts[index]}</strong>{' '}
        <span>dwelling fires <span>{year.forecast ? <b>forecast for</b> : 'observed in'} {yearLabel(year)}</span></span>
      </p>
      <button type="button" className="pi-play" onClick={fires.togglePlay}>{play}</button>
      <Ward wards={wards} ward={ward} wardId={wardId} onSelectWard={onSelectWard} />
      <Years fires={fires} />
      <p className={`pi-forecast${year.forecast ? ' pi-forecast-on' : ''}`}>
        Forecast{year.forecast && <>{issued && <> issued <span>{issued}</span></>}. No uncertainty range is published.</>}
      </p>
      <Key year={year} band={getForecastBand(counts[index])} nightMode={nightMode} />
    </>
  );
}
